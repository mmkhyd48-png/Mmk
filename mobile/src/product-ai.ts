import { readSupplierDetails } from './supplier-details';

const productFields = [
  ['pName', 'Name'],
  ['pBrand', 'Brand'],
  ['pCategory', 'Category'],
  ['pCode', 'Model'],
  ['pFeatures', 'Features'],
  ['pDescription', 'Existing description'],
] as const;

export function attachProductAssistant() {
  const dialog = document.querySelector<HTMLDialogElement>('#productDialog');
  const description = document.querySelector<HTMLTextAreaElement>('#pDescription');
  const section = description?.closest('.adv-only');
  if (!dialog || !description || !section) return;
  const panel = document.createElement('details');
  panel.className = 'form-details mobile-editor-tool';
  panel.innerHTML = '<summary>On-device product assistant</summary>' +
    '<p>Draft a description from the product details you entered. First use downloads a model of about 181 MB. Later drafts can run offline while the model stays cached.</p>' +
    '<label>Supplier details<textarea data-supplier rows="5" maxlength="4000" ' +
    'placeholder="Product name: Desk fan&#10;Brand: MMK&#10;Category: Fans&#10;Model: DF12&#10;Features: Three speeds"></textarea></label>' +
    '<button type="button" class="secondary" data-fill>Fill fields and draft</button> ' +
    '<button type="button" class="secondary" data-draft>Draft description</button> ' +
    '<button type="button" class="secondary" data-cancel hidden>Cancel</button>' +
    '<p role="status"></p>' +
    '<label hidden>Review and correct the AI draft<textarea rows="4" maxlength="2000"></textarea></label>' +
    '<button type="button" class="secondary" data-apply hidden>Use reviewed description</button>';
  section.before(panel);

  const supplier = panel.querySelector<HTMLTextAreaElement>('[data-supplier]')!;
  const fill = panel.querySelector<HTMLButtonElement>('[data-fill]')!;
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
    draftButton.disabled = fill.disabled = false;
    cancel.hidden = true;
  };
  cancel.addEventListener('click', () => {
    stop();
    status.textContent = 'Draft cancelled.';
  });
  dialog.addEventListener('close', () => {
    stop();
    panel.open = false;
    output.value = supplier.value = '';
    review.hidden = apply.hidden = true;
    status.textContent = '';
  });

  fill.addEventListener('click', () => {
    const fields = readSupplierDetails(supplier.value);
    let filled = 0;
    for (const [id, value] of fields) {
      const field = document.getElementById(id);
      if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) || field.value.trim()) continue;
      field.value = value.slice(0, field.maxLength);
      field.dispatchEvent(new Event('input', { bubbles: true }));
      filled++;
    }
    if (!filled) {
      status.textContent = fields.size
        ? 'The matching fields already have values. You can still draft a description.'
        : 'Paste the supplier details with labels such as Product name, Brand, Category, Model or Features.';
      return;
    }
    if (!document.querySelector<HTMLInputElement>('#pName')?.value.trim()) {
      status.textContent = 'Product fields filled. Add a product name to generate a description.';
      return;
    }
    draftButton.click();
  });

  draftButton.addEventListener('click', () => {
    if (!document.querySelector<HTMLInputElement>('#pName')?.value.trim()) {
      status.textContent = 'Enter a product name before drafting.';
      return;
    }
    const facts = productFields.flatMap(([id, label]) => {
      const value = document.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('#' + id)?.value.trim();
      return value ? [label + ': ' + value.slice(0, 240)] : [];
    });
    review.hidden = apply.hidden = true;
    draftButton.disabled = fill.disabled = true;
    cancel.hidden = false;
    status.textContent = 'Starting the on-device assistant…';
    try {
      worker = new Worker('/product-ai-worker.js', { type: 'module' });
      worker.addEventListener('message', ({ data }) => {
        if (data.status) status.textContent = data.status;
        if (data.error) {
          stop();
          status.textContent = data.error;
        }
        if (data.draft && dialog.open) {
          stop();
          output.value = String(data.draft).slice(0, 2000);
          review.hidden = apply.hidden = false;
          status.textContent = 'Check every claim against the product details before using this draft.';
        }
      });
      worker.addEventListener('error', () => {
        stop();
        status.textContent = 'The on-device assistant could not start on this device.';
      });
      worker.postMessage(facts.join('\n'));
    } catch {
      stop();
      status.textContent = 'The on-device assistant is unavailable on this device.';
    }
  });

  apply.addEventListener('click', () => {
    const text = output.value.trim();
    if (!text) return;
    description.value = text;
    description.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector<HTMLButtonElement>('#modeAdvanced')?.click();
    description.focus();
    review.hidden = apply.hidden = true;
    status.textContent = 'Description updated in the editor. Save the product to keep it.';
  });
}
