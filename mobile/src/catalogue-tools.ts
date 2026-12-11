type Product = {
  id: number;
  name: string;
  slug: string;
  brand?: string;
  category?: string;
  catalogueCode?: string;
  image?: string;
  images?: string[];
  price?: number;
  pricePending?: boolean;
  stock?: number;
  stockConfirmed?: boolean;
  draft?: boolean;
  archived?: boolean;
  specs?: Record<string, string>;
  features?: string[];
  variants?: { id: string; sku?: string; price?: number }[];
};
type Manager = {
  products(): Product[];
  open(id: number): Promise<boolean>;
  save(product: Product): Promise<void>;
  refresh(): Promise<void>;
};

const money = (price: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(price);
const priceText = (p: Product) => p.pricePending || !Number.isFinite(p.price) ? 'Ask for price' : money(p.price!);
const isLow = (p: Product) => !p.draft && !p.archived && p.stockConfirmed && (p.stock ?? Infinity) <= 5;
const missing = (p: Product) => [
  !(p.image || p.images?.length) && 'photo',
  !p.catalogueCode && !p.variants?.some(v => v.sku) && 'model or SKU',
  (p.pricePending || !(p.price && p.price > 0)) && 'price',
  !p.features?.length && !Object.keys(p.specs ?? {}).length && 'specifications',
].filter(Boolean);

export function createComparison() {
  const selected = new Set<number>();
  let products: Product[] = [];
  let dialog: HTMLDialogElement | undefined;
  const restoreKey = 'mmk:comparison';
  try {
    const ids = JSON.parse(sessionStorage.getItem(restoreKey) ?? '[]');
    if (Array.isArray(ids)) for (const id of ids.filter(Number.isSafeInteger).slice(0, 3)) selected.add(id);
  } catch { /* A comparison can still work for the current page. */ }

  const buttons = () => document.querySelectorAll<HTMLButtonElement>('button[data-compare]');
  const sync = () => {
    try { sessionStorage.setItem(restoreKey, JSON.stringify([...selected])); } catch { /* Ignore storage errors. */ }
    for (const button of buttons()) {
      const active = selected.has(Number(button.dataset.compare));
      button.setAttribute('aria-pressed', String(active));
      button.textContent = active ? 'Added to compare' : 'Compare';
    }
    for (const shortcut of document.querySelectorAll<HTMLButtonElement>('button[data-open-comparison]')) {
      shortcut.textContent = selected.size ? 'Compare products (' + selected.size + ')' : 'Compare products';
      if (shortcut.classList.contains('comparison-fab')) shortcut.hidden = selected.size === 0;
    }
  };
  function show() {
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.className = 'document-dialog comparison-dialog';
      dialog.setAttribute('aria-labelledby', 'comparisonTitle');
      dialog.innerHTML = '<div class="catalogue-tool-heading"><h2 id="comparisonTitle">Compare products</h2><button type="button" data-close aria-label="Close comparison">Close</button></div><div data-comparison-body></div>';
      dialog.querySelector('[data-close]')!.addEventListener('click', () => dialog?.close());
      document.body.append(dialog);
    }
    const body = dialog.querySelector<HTMLElement>('[data-comparison-body]')!;
    body.replaceChildren();
    const items = products.filter(p => selected.has(p.id));
    if (!items.length) {
      body.textContent = 'Add up to three products using Compare in the catalogue.';
    } else {
      const grid = document.createElement('div');
      grid.className = 'comparison-grid';
      grid.style.setProperty('--comparison-count', String(items.length));
      for (const product of items) {
        const card = document.createElement('article');
        const name = document.createElement('a');
        name.href = '/products/' + encodeURIComponent(product.slug);
        name.textContent = product.name;
        const heading = document.createElement('h3');
        heading.append(name);
        const list = document.createElement('dl');
        const rows = [
          ['Brand', product.brand || '—'],
          ['Model', product.catalogueCode || '—'],
          ['Price', priceText(product)],
          ['Availability', product.stockConfirmed ? ((product.stock ?? 0) > 0 ? 'In stock' : 'Out of stock') : 'Confirm stock'],
          ...Object.entries(product.specs ?? {}).filter(([, value]) => typeof value === 'string').slice(0, 10),
          ['Features', product.features?.slice(0, 4).join(' · ') || '—'],
        ];
        for (const [label, value] of rows) {
          const term = document.createElement('dt');
          const detail = document.createElement('dd');
          term.textContent = label;
          detail.textContent = value;
          list.append(term, detail);
        }
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Remove';
        remove.setAttribute('aria-label', 'Remove ' + product.name + ' from comparison');
        remove.onclick = () => { selected.delete(product.id); sync(); show(); };
        card.append(heading, list, remove);
        grid.append(card);
      }
      body.append(grid);
    }
    if (dialog && !dialog.open) dialog.showModal();
  }
  return {
    setProducts(items: Product[]) {
      products = items;
      for (const id of selected) if (!items.some(product => product.id === id)) selected.delete(id);
      sync();
    },
    sync,
    toggle(id: number, announce: (message: string) => void) {
      if (!products.some(product => product.id === id)) return;
      if (selected.has(id)) selected.delete(id);
      else if (selected.size < 3) selected.add(id);
      else { announce('Compare up to three products at a time.'); return; }
      sync();
      announce(selected.size ? selected.size + ' selected for comparison.' : 'Comparison cleared.');
    },
    show,
  };
}

type Change = { product: Product; next: Product };
function stockCsv(csv: string, products: Product[]): Change[] {
  const lines = csv.trim().replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim());
  if (lines.shift()?.toLowerCase().replace(/\s/g, '') !== 'sku,price,stock' || !lines.length || lines.length > 20) {
    throw Error('Use the header SKU,Price,Stock and include 1–20 product rows.');
  }
  const seen = new Set<number>();
  return lines.map((line, index) => {
    const [sku, price, stock, extra] = line.split(',').map(field => field.trim().replace(/^"|"$/g, ''));
    const label = 'Row ' + (index + 2) + ': ';
    if (!sku || stock === undefined || extra !== undefined || (!price && !stock)) throw Error(label + 'enter a SKU and a price or quantity.');
    const code = sku.toUpperCase();
    const matches = products.filter(p => !p.archived && (
      p.catalogueCode?.trim().toUpperCase() === code ||
      p.variants?.some(v => [v.sku, v.id].some(value => value?.trim().toUpperCase() === code))
    ));
    if (matches.length !== 1) throw Error(label + 'SKU must match exactly one product.');
    const product = matches[0];
    if (seen.has(product.id)) throw Error(label + 'include each product only once.');
    seen.add(product.id);
    if (price && ((product.variants?.length ?? 0) > 1 || !/^\d+(\.\d{1,2})?$/.test(price) || Number(price) < 1 || Number(price) > 1000000)) {
      throw Error(label + 'enter a price from ₹1 to ₹10,00,000 for a single-variant product.');
    }
    if (stock && (!/^\d+$/.test(stock) || Number(stock) > 10000)) throw Error(label + 'stock must be a whole number from 0 to 10,000.');
    const next = { ...product };
    if (price) {
      next.price = Number(price);
      if (next.variants?.length === 1) next.variants = [{ ...next.variants[0], price: next.price }];
    }
    if (stock) {
      next.stock = Number(stock);
      next.stockConfirmed = true;
    }
    return { product, next };
  });
}

export function attachCatalogueTools() {
  const productsButton = document.querySelector('#sidebar [data-section="products"]');
  const workspace = document.getElementById('workspaceContent');
  if (!productsButton || !workspace) return;
  const nav = document.createElement('button');
  nav.type = 'button';
  nav.dataset.section = 'catalogue-tools';
  nav.textContent = 'Catalogue tools';
  productsButton.after(nav);
  const panel = document.createElement('section');
  panel.dataset.panel = 'catalogue-tools';
  panel.className = 'catalogue-tools';
  panel.hidden = true;
  panel.innerHTML = '<div class="surface"><h2>Bulk price and stock updates</h2>' +
    '<p>Upload a CSV or paste rows. Use a product SKU and leave the price or stock blank to keep its current value.</p>' +
    '<label>CSV file<input type="file" accept=".csv,text/csv" data-csv-file></label>' +
    '<label>CSV rows<textarea data-csv rows="5" maxlength="12000" placeholder="SKU,Price,Stock&#10;DF12,1200,8"></textarea></label>' +
    '<button type="button" class="secondary" data-preview-csv>Preview changes</button> ' +
    '<button type="button" class="primary" data-save-csv hidden>Apply updates</button>' +
    '<div data-changes></div><p role="status"></p></div>' +
    '<div class="surface"><h2>Low stock</h2><p>Stock-confirmed listings with five units or fewer.</p><ul data-low-stock></ul></div>' +
    '<div class="surface"><h2>Listing checklist</h2><ul data-checklist></ul></div>';
  workspace.append(panel);

  const manager = () => (window as Window & { MMKProductEditor?: Manager }).MMKProductEditor;
  const input = panel.querySelector<HTMLTextAreaElement>('[data-csv]')!;
  const fileInput = panel.querySelector<HTMLInputElement>('[data-csv-file]')!;
  const preview = panel.querySelector<HTMLButtonElement>('[data-preview-csv]')!;
  const save = panel.querySelector<HTMLButtonElement>('[data-save-csv]')!;
  const list = panel.querySelector<HTMLElement>('[data-changes]')!;
  const status = panel.querySelector<HTMLElement>('[role="status"]')!;
  let pending: Change[] = [];

  function reset() { pending = []; save.hidden = true; list.replaceChildren(); status.textContent = ''; }
  function renderLists() {
    const products = manager()?.products() ?? [];
    const inventories = products.filter(isLow).map(p => ({ p, summary: String(p.stock) + ' units' }));
    const checklist = products.filter(p => !p.archived && missing(p).length)
      .map(p => ({ p, summary: 'Missing ' + missing(p).join(', ') }));
    const groups = [['[data-low-stock]', inventories], ['[data-checklist]', checklist]] as const;
    for (const [selector, entries] of groups) {
      const target = panel.querySelector(selector)!;
      target.replaceChildren();
      if (!entries.length) {
        const item = document.createElement('li');
        item.textContent = selector === '[data-low-stock]' ? 'No confirmed low-stock listings.' : 'All checked listings are complete.';
        target.append(item);
      }
      for (const { p, summary } of entries) {
        const row = document.createElement('li');
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'text-button';
        edit.textContent = p.name;
        edit.onclick = () => { void manager()?.open(p.id); };
        row.append(edit, ' · ' + summary);
        target.append(row);
      }
    }
  }
  document.addEventListener('mmk:catalogue-tools-show', renderLists);
  input.addEventListener('input', reset);
  fileInput.addEventListener('change', async () => {
    reset();
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    if (file.size > 12000) { status.textContent = 'Choose a CSV of 12 KB or less.'; return; }
    input.value = await file.text();
  });
  preview.onclick = () => {
    reset();
    try {
      pending = stockCsv(input.value, manager()?.products() ?? []);
      const entries = document.createElement('ul');
      for (const { product, next } of pending) {
        const item = document.createElement('li');
        const price = next.price !== product.price ? ' · Price ' + priceText(product) + ' to ' + money(next.price!) : '';
        const stock = next.stock !== product.stock || next.stockConfirmed !== product.stockConfirmed ? ' · Stock ' + (product.stockConfirmed ? product.stock : 'unconfirmed') + ' to ' + next.stock : '';
        item.textContent = product.name + (price || stock ? price + stock : ' · No change');
        entries.append(item);
      }
      list.append(entries);
      save.hidden = false;
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Could not read CSV.';
    }
  };
  save.onclick = async () => {
    const editor = manager();
    if (!editor || !pending.length) return;
    save.disabled = input.disabled = fileInput.disabled = preview.disabled = true;
    const failures: string[] = [];
    let saved = 0;
    try {
      for (const { product, next } of pending) {
        if (product.price === next.price && product.stock === next.stock && product.stockConfirmed === next.stockConfirmed) continue;
        try { await editor.save(next); saved++; }
        catch (error) { failures.push(product.name + ': ' + (error instanceof Error ? error.message : 'Save failed.')); }
      }
      try { await editor.refresh(); renderLists(); }
      catch { failures.push('Could not refresh the catalogue. Reopen Store Manager before trying again.'); }
      reset();
      status.textContent = saved + ' product updates saved.' + (failures.length ? ' ' + failures.join(' ') : '');
    } finally {
      save.disabled = input.disabled = fileInput.disabled = preview.disabled = false;
    }
  };
}
