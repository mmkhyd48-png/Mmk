const photoTypes = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);
const photoLimit = 5 * 1024 * 1024;

export function productPhotoSearch(brand: string, model: string, name: string): URL | undefined {
  const terms = [brand.trim(), model.trim() ? '"' + model.trim().replaceAll('"', '') + '"' : '', name.trim()].filter(Boolean);
  if (!terms.length) return;
  const url = new URL('https://www.google.com/search');
  url.searchParams.set('tbm', 'isch');
  url.searchParams.set('q', terms.join(' '));
  return url;
}

async function readPhoto(value: string, signal: AbortSignal): Promise<File> {
  const url = new URL(value.trim());
  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    throw new Error('Use a direct HTTPS image link.');
  }
  const response = await fetch(url, { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal });
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '';
  const extension = photoTypes.get(type);
  if (!response.ok || !extension || !response.body) throw new Error('Use a direct JPEG, PNG or WebP image link.');
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let length = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      length += result.value.byteLength;
      if (length > photoLimit) throw new Error('Choose an image of 5 MB or smaller.');
      chunks.push(new Uint8Array(result.value));
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return new File(chunks, 'product-photo.' + extension, { type });
}

export function attachProductPhotoSearch() {
  const dialog = document.querySelector<HTMLDialogElement>('#productDialog');
  const upload = document.querySelector<HTMLInputElement>('#photoUpload');
  const drop = document.getElementById('photoDrop');
  if (!dialog || !upload || !drop) return;
  const panel = document.createElement('details');
  panel.className = 'form-details';
  panel.innerHTML = '<summary>Find a product photo online</summary>' +
    '<p>Look for a manufacturer or supplier photo you have permission to use. Check the model and colour before adding it.</p>' +
    '<button type="button" class="secondary" data-search>Search product photos</button>' +
    '<label>Direct image link<input type="url" data-url placeholder="https://…" maxlength="2048" inputmode="url"></label>' +
    '<button type="button" class="secondary" data-preview>Preview photo</button>' +
    '<p role="status"></p><img hidden alt="Photo to review" style="display:block;max-width:100%;max-height:240px;object-fit:contain">' +
    '<button type="button" class="secondary" data-add hidden>Add this photo</button>';
  drop.before(panel);

  const value = (id: string) => document.querySelector<HTMLInputElement>('#' + id)?.value ?? '';
  const image = panel.querySelector('img')!;
  const status = panel.querySelector('[role="status"]')!;
  const field = panel.querySelector<HTMLInputElement>('[data-url]')!;
  const preview = panel.querySelector<HTMLButtonElement>('[data-preview]')!;
  const add = panel.querySelector<HTMLButtonElement>('[data-add]')!;
  let selected: File | undefined;
  let imageUrl: string | undefined;
  let request: AbortController | undefined;

  const clearPreview = () => {
    request?.abort();
    request = undefined;
    selected = undefined;
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageUrl = undefined;
    image.removeAttribute('src');
    add.hidden = image.hidden = true;
    preview.disabled = false;
  };

  panel.querySelector('[data-search]')!.addEventListener('click', () => {
    const url = productPhotoSearch(value('pBrand'), value('pCode'), value('pName'));
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    else status.textContent = 'Enter a product name or model first.';
  });

  field.addEventListener('input', clearPreview);
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      preview.click();
    }
  });

  preview.addEventListener('click', async () => {
    clearPreview();
    const current = new AbortController();
    request = current;
    preview.disabled = true;
    status.textContent = 'Loading photo…';
    const timer = setTimeout(() => current.abort(), 15000);
    try {
      const file = await readPhoto(field.value, current.signal);
      if (request !== current || !dialog.open) return;
      imageUrl = URL.createObjectURL(file);
      image.src = imageUrl;
      await image.decode();
      if (request !== current || !dialog.open) return;
      image.hidden = false;
      add.hidden = false;
      selected = file;
      status.textContent = 'Check that this matches your product.';
    } catch {
      if (request !== current) return;
      clearPreview();
      status.textContent = 'Could not preview this link. Save the image in your browser and use Add photos to select it.';
    } finally {
      clearTimeout(timer);
      if (request === current) preview.disabled = false;
    }
  });

  add.addEventListener('click', () => {
    if (!selected || upload.disabled) return;
    const transfer = new DataTransfer();
    transfer.items.add(selected);
    upload.files = transfer.files;
    upload.dispatchEvent(new Event('change', { bubbles: true }));
    clearPreview();
    status.textContent = 'Check the photo upload status below before saving.';
  });

  dialog.addEventListener('close', () => {
    clearPreview();
    panel.open = false;
    field.value = '';
    status.textContent = '';
  });
}
