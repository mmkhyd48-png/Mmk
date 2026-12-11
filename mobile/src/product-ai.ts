import { readSupplierDetails } from './supplier-details';

type Product = {
  id: number;
  name: string;
  brand?: string;
  category?: string;
  catalogueCode?: string;
  features?: string[];
  description?: string;
};
type ProductEditor = {
  products(): Product[];
  open(id: number | null): Promise<boolean>;
};

function productFacts(product: Product | undefined): Map<string, string> {
  return new Map(Object.entries({
    pName: product?.name ?? '',
    pBrand: product?.brand ?? '',
    pCategory: product?.category ?? '',
    pCode: product?.catalogueCode ?? '',
    pFeatures: product?.features?.join('\n') ?? '',
    pDescription: product?.description ?? '',
  }));
}

export function attachProductAssistant() {
  const productsButton = document.querySelector('#sidebar [data-section="products"]');
  const workspace = document.getElementById('workspaceContent');
  if (!productsButton || !workspace) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.section = 'assistant';
  button.textContent = 'Product Assistant';
  productsButton.after(button);

  const panel = document.createElement('section');
  panel.dataset.panel = 'assistant';
  panel.className = 'surface mobile-editor-tool';
  panel.hidden = true;
  panel.innerHTML = '<h2>Product Assistant</h2>' +
    '<p>Draft a description on this device. First use downloads about 181 MB.</p>' +
    '<label>Product<select data-product><option value="">New product</option></select></label>' +
    '<label>Supplier details<textarea data-supplier rows="6" maxlength="4000" ' +
    'placeholder="Product name: Desk fan&#10;Brand: MMK&#10;Category: Fans&#10;Model: DF12&#10;Features: Three speeds"></textarea></label>' +
    '<button type="button" class="secondary" data-draft>Draft description</button> ' +
    '<button type="button" class="secondary" data-cancel hidden>Cancel draft</button>' +
    '<p role="status"></p>' +
    '<label hidden>Review and correct the AI draft<textarea rows="4" maxlength="2000"></textarea></label>' +
    '<button type="button" class="primary" data-apply>Continue to product editor</button>';
  workspace.append(panel);

  const manager = () => (window as Window & { MMKProductEditor?: ProductEditor }).MMKProductEditor;
  const picker = panel.querySelector<HTMLSelectElement>('[data-product]')!;
  const supplier = panel.querySelector<HTMLTextAreaElement>('[data-supplier]')!;
  const draftButton = panel.querySelector<HTMLButtonElement>('[data-draft]')!;
  const cancel = panel.querySelector<HTMLButtonElement>('[data-cancel]')!;
  const apply = panel.querySelector<HTMLButtonElement>('[data-apply]')!;
  const review = panel.querySelector<HTMLLabelElement>('label[hidden]')!;
  const output = review.querySelector<HTMLTextAreaElement>('textarea')!;
  const status = panel.querySelector('[role="status"]')!;
  let worker: Worker | undefined;

  const stop = () => {
    worker?.terminate();
    worker = undefined;
    draftButton.disabled = apply.disabled = false;
    cancel.hidden = true;
  };

  const resetDraft = () => {
    stop();
    output.value = '';
    review.hidden = true;
    status.textContent = '';
  };

  document.addEventListener('mmk:assistant-show', () => {
    const selected = picker.value;
    const products = manager()?.products() ?? [];
    picker.replaceChildren(new Option('New product', ''), ...products.map((product) =>
      new Option([product.name, product.catalogueCode].filter(Boolean).join(' · '), String(product.id)),
    ));
    if (products.some((product) => String(product.id) === selected)) picker.value = selected;
    else if (selected) resetDraft();
  });
  document.addEventListener('mmk:assistant-hide', () => {
    if (worker) resetDraft();
  });
  picker.addEventListener('change', resetDraft);
  supplier.addEventListener('input', resetDraft);
  cancel.addEventListener('click', () => {
    resetDraft();
    status.textContent = 'Draft cancelled.';
  });

  draftButton.addEventListener('click', () => {
    resetDraft();
    const product = manager()?.products().find((item) => String(item.id) === picker.value);
    const facts = productFacts(product);
    for (const [id, value] of readSupplierDetails(supplier.value)) {
      if (!facts.get(id)) facts.set(id, value);
    }
    if (!facts.get('pName')) {
      status.textContent = 'Choose an existing product or include Product name in the supplier details.';
      return;
    }
    const labels = ['Name', 'Brand', 'Category', 'Model', 'Features', 'Existing description'];
    const prompt = [...facts.values()].flatMap((value, index) =>
      value ? [labels[index] + ': ' + value.slice(0, 240)] : [],
    ).join('\n');
    draftButton.disabled = apply.disabled = true;
    cancel.hidden = false;
    status.textContent = 'Starting the on-device assistant…';
    try {
      const current = new Worker('/product-ai-worker.js', { type: 'module' });
      worker = current;
      current.addEventListener('message', ({ data }) => {
        if (worker !== current) return;
        if (data.status) status.textContent = data.status;
        if (data.error) {
          stop();
          status.textContent = data.error;
        }
        if (data.draft) {
          stop();
          output.value = String(data.draft).slice(0, 2000);
          review.hidden = false;
          status.textContent = 'Check each claim against the product details before continuing.';
        }
      });
      current.addEventListener('error', () => {
        if (worker !== current) return;
        stop();
        status.textContent = 'The on-device assistant could not start on this device.';
      });
      current.postMessage(prompt);
    } catch {
      stop();
      status.textContent = 'The on-device assistant is unavailable on this device.';
    }
  });

  apply.addEventListener('click', async () => {
    const editor = manager();
    if (!editor) return;
    const draft = output.value.trim();
    const fields = readSupplierDetails(supplier.value);
    if (draft) fields.set('pDescription', draft);
    apply.disabled = true;
    try {
      if (!await editor.open(picker.value ? Number(picker.value) : null)) {
        status.textContent = 'The product editor could not open. Check that the product is still available.';
        return;
      }
      for (const [id, value] of fields) {
        const field = document.getElementById(id);
        if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) continue;
        if (field.value.trim() && !(id === 'pDescription' && draft)) continue;
        field.value = value.slice(0, field.maxLength);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (draft) document.querySelector<HTMLButtonElement>('#modeAdvanced')?.click();
      supplier.value = '';
      resetDraft();
    } finally {
      apply.disabled = false;
    }
  });
}
