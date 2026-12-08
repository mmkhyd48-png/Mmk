import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { FileOpener } from '@capacitor-community/file-opener';
import { fileBase64, native, nativeRequest } from './api';
import { documentPath, production } from './routes';

const sharedFolder = 'mmk-shared';
const maxBytes = 25 * 1024 * 1024;

export async function pruneSharedFiles() {
  if (!native) return;
  const { files } = await Filesystem.readdir({ directory: Directory.Cache, path: sharedFolder }).catch(() => ({ files: [] }));
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  await Promise.allSettled(files.filter((file) => file.mtime < cutoff).map((file) =>
    Filesystem.rmdir({ directory: Directory.Cache, path: sharedFolder + '/' + file.name, recursive: true }),
  ));
}

async function cacheFile(blob: Blob, name: string) {
  if (blob.size > maxBytes) throw new Error('This file is too large to open. Use the website to download it.');
  const safeName = name.replace(/[^a-zA-Z0-9_.-]/g, '-').replace(/^\.+/, '').slice(-100) || 'MMK-document';
  const folder = Date.now() + '-' + Math.random().toString(36).slice(2);
  return Filesystem.writeFile({
    directory: Directory.Cache, path: sharedFolder + '/' + folder + '/' + safeName,
    data: await fileBase64(blob), recursive: true,
  });
}

export async function shareBlob(blob: Blob, name: string) {
  if (native) {
    const { uri } = await cacheFile(blob, name);
    await Share.share({ title: name, files: [uri] });
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = name;
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

async function fetchDocument(path: string): Promise<Response> {
  const response = await nativeRequest(path, {}, true);
  if (response.status === 303 && path.startsWith('/api/admin/catalogues/')) {
    const url = new URL(response.headers.get('location') || '/', production);
    if (url.origin === production && /^\/catalogues\/[a-z0-9-]+\.pdf$/.test(url.pathname)) {
      return nativeRequest(url.pathname, {}, true);
    }
  }
  return response;
}

export async function showDocument(url: URL) {
  if (!documentPath(url.pathname) || document.querySelector('.document-dialog')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'document-dialog';
  dialog.setAttribute('aria-labelledby', 'documentTitle');
  dialog.innerHTML = '<h2 id="documentTitle">Document</h2><p role="status">Fetching document…</p>' +
    '<div class="document-actions"><button data-view hidden>Open PDF</button><button data-share hidden>Share</button><button data-dismiss>Close</button></div>';
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.querySelector('[data-dismiss]')?.addEventListener('click', () => dialog.close());
  dialog.showModal();
  const status = dialog.querySelector('p')!;
  try {
    const response = await fetchDocument(url.pathname);
    if (!response.ok) throw new Error('This document is unavailable. Check your connection or sign in again.');
    if (!dialog.open) return;
    const pdf = url.pathname !== '/api/admin/export';
    const blob = await response.blob();
    if (pdf && (await blob.slice(0, 5).text()) !== '%PDF-') throw new Error('The store did not return a PDF.');
    const name = url.pathname.split('/').at(pdf && url.pathname.endsWith('/download') ? -2 : -1) || 'MMK';
    const filename = pdf ? (name.endsWith('.pdf') ? name : name + '.pdf') : 'MMK-store-backup.json';
    const uri = native ? (await cacheFile(blob, filename)).uri : undefined;
    const onAction = (selector: string, action: () => Promise<unknown>) => {
      const button = dialog.querySelector<HTMLButtonElement>(selector)!;
      button.hidden = false;
      button.addEventListener('click', async () => {
        button.disabled = true;
        try { await action(); }
        catch { status.textContent = 'Could not complete that action. Try sharing the file to another app.'; }
        finally { button.disabled = false; }
      });
    };
    dialog.querySelector('h2')!.textContent = pdf ? 'Supplier catalogue' : 'Store backup';
    const page = /^#page=([1-9][0-9]{0,3})$/.exec(url.hash)?.[1];
    status.textContent = pdf
      ? (page ? 'Product reference is on page ' + page + '.' : 'Ready to view or share.')
      : 'This file may contain customer details.';
    onAction('[data-share]', () => uri ? Share.share({ title: filename, files: [uri] }) : shareBlob(blob, filename));
    if (uri && pdf) onAction('[data-view]', () => FileOpener.open({ filePath: uri, contentType: 'application/pdf', openWithDefault: true }));
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Document unavailable.';
  }
}
