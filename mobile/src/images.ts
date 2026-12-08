import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { fileBase64, native, nativeRequest } from './api';
import { production } from './routes';

const directory = 'mmk-catalogue-images';
const maxImages = 40;
const maxImageBytes = 2 * 1024 * 1024;
const inFlight = new Map<string, Promise<string>>();
const temporaryUrls = new Map<string, string>();

async function imageUrl(path: string, cache: boolean) {
  const remote = production + path;
  if (!native || !/^\/media\/[a-zA-Z0-9._-]+$/.test(path)) return remote;
  const temporary = temporaryUrls.get(path);
  if (temporary) return temporary;
  const options = { path: directory + '/' + path.split('/').at(-1), directory: Directory.Cache };
  let oldUri: string | undefined;
  if (cache) {
    const file = await Filesystem.stat(options).catch(() => undefined);
    if (file) {
      oldUri = Capacitor.convertFileSrc(file.uri);
      if (file.mtime > Date.now() - 7 * 86400000) return oldUri;
    }
  }
  try {
    const response = await nativeRequest(path, {}, true);
    if (response.status === 404 || response.status === 410) {
      if (oldUri) await Filesystem.deleteFile(options).catch(() => {});
      return remote;
    }
    if (!response.ok || !/^image\/(avif|webp|png|jpeg)$/i.test(response.headers.get('content-type') ?? '')) return oldUri ?? remote;
    const blob = await response.blob();
    if (blob.size > maxImageBytes || blob.size === 0) return remote;
    if (!cache) {
      const url = URL.createObjectURL(blob);
      temporaryUrls.set(path, url);
      return url;
    }
    const { uri } = await Filesystem.writeFile({ ...options, recursive: true, data: await fileBase64(blob) });
    const { files } = await Filesystem.readdir({ directory: Directory.Cache, path: directory });
    const excess = files.sort((first, second) => second.mtime - first.mtime).slice(maxImages);
    await Promise.allSettled(excess.map((file) => Filesystem.deleteFile({
      path: directory + '/' + file.name, directory: Directory.Cache,
    })));
    return Capacitor.convertFileSrc(uri);
  } catch {
    return oldUri ?? remote;
  }
}

export function installCatalogueImages(cache: boolean) {
  const images = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const image = entry.target as HTMLImageElement;
      images.unobserve(image);
      const path = image.getAttribute('src');
      if (!path?.startsWith('/media/')) continue;
      let pending = inFlight.get(path);
      if (!pending) {
        pending = imageUrl(path, cache).finally(() => inFlight.delete(path));
        inFlight.set(path, pending);
      }
      void pending.then((url) => {
        if (image.isConnected && image.getAttribute('src') === path) image.src = url;
      });
    }
  }, { rootMargin: '220px' });
  const patch = (node: ParentNode) => {
    if (node instanceof HTMLImageElement && node.getAttribute('src')?.startsWith('/media/')) images.observe(node);
    node.querySelectorAll('img[src^="/media/"]').forEach((image) => images.observe(image));
  };
  patch(document.body);
  const mutation = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes') patch(record.target as Element);
      else for (const node of record.addedNodes) if (node instanceof Element) patch(node);
    }
  });
  mutation.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
  addEventListener('pagehide', (event) => {
    if (event.persisted) return;
    mutation.disconnect();
    images.disconnect();
    temporaryUrls.forEach((url) => URL.revokeObjectURL(url));
    temporaryUrls.clear();
  });
}
