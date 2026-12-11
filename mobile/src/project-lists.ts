export type ProjectLine = { id: number; variantId: string; qty: number };
type Project = { name: string; lines: ProjectLine[] };
type Product = { id: number; name: string; variants?: { id: string; label: string }[] };
const key = 'mmk:project-lists';
const quantity = (value: unknown) => Math.max(1, Math.min(999, Math.trunc(Number(value)) || 1));
const variants = (p: Product) => p.variants?.length ? p.variants : [{ id: 'default', label: 'Standard' }];

function restore(): Project[] {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (Array.isArray(data)) return data.filter(project => typeof project?.name === 'string' && Array.isArray(project.lines))
      .map(project => ({
        name: project.name.slice(0, 60),
        lines: project.lines.filter((line: ProjectLine) => Number.isSafeInteger(line?.id) && typeof line.variantId === 'string')
          .map((line: ProjectLine) => ({ ...line, qty: quantity(line.qty) })),
      }));
  } catch { /* Start with an empty list if storage is unavailable. */ }
  return [];
}

function button(label: string, action: () => void) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'button ghost';
  element.textContent = label;
  element.onclick = action;
  return element;
}

export function createProjectLists() {
  let projects = restore();
  let selected = 0;
  let products = new Map<number, Product>();
  let quote: ((name: string, lines: ProjectLine[]) => void) | undefined;
  let dialog: HTMLDialogElement | undefined;
  let pending: ProjectLine | undefined;

  function show(line?: ProjectLine) {
    pending = line;
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.className = 'document-dialog project-dialog';
      dialog.setAttribute('aria-labelledby', 'projectTitle');
      document.body.append(dialog);
    }
    render();
    if (!dialog.open) dialog.showModal();
  }

  function render() {
    if (!dialog) return;
    dialog.innerHTML = '<div class="catalogue-tool-heading"><h2 id="projectTitle">Project lists</h2></div><p class="hint">Save products by room or job. Lists are stored on this device.</p><p class="hint" role="status" data-project-status></p>';
    dialog.firstElementChild!.append(button('Close', () => dialog?.close()));
    const status = dialog.querySelector<HTMLElement>('[data-project-status]')!;
    const save = (next: Project[]) => {
      try { localStorage.setItem(key, JSON.stringify(next)); }
      catch { status.textContent = 'Could not save to this device. Check available storage and try again.'; return false; }
      projects = next;
      return true;
    };
    const create = document.createElement('form');
    create.className = 'project-controls';
    create.innerHTML = '<label class="field">New project name<input maxlength="60" required placeholder="e.g. Kitchen renovation"></label><button class="button ghost" type="submit">Create list</button>';
    create.onsubmit = event => {
      event.preventDefault();
      const name = create.querySelector('input')!.value.trim();
      if (!name) { status.textContent = 'Enter a project name.'; return; }
      if (projects.some(project => project.name.toLowerCase() === name.toLowerCase())) {
        status.textContent = 'A list already uses this name.';
        return;
      }
      if (save([...projects, { name, lines: [] }])) {
        selected = projects.length - 1;
        render();
      }
    };
    dialog.append(create);
    const project = projects[selected];
    if (!project) return;

    const picker = document.createElement('label');
    picker.className = 'field';
    picker.textContent = 'Saved project';
    const select = document.createElement('select');
    projects.forEach(({ name }, index) => select.add(new Option(name, String(index), false, selected === index)));
    select.onchange = () => { selected = Number(select.value); render(); };
    picker.append(select);
    dialog.append(picker);

    const update = (lines: ProjectLine[]) => save(projects.map((item, index) => index === selected ? { ...item, lines } : item));
    if (pending) {
      const entry = pending;
      const name = products.get(entry.id)?.name ?? 'Product';
      const add = button('Save ' + name + ' to this list', () => {
        const currentLines = projects[selected].lines;
        const existing = currentLines.find(item => item.id === entry.id && item.variantId === entry.variantId);
        const lines = existing
          ? currentLines.map(item => item === existing ? { ...item, qty: quantity(item.qty + entry.qty) } : item)
          : [...currentLines, entry];
        if (update(lines)) {
          pending = undefined;
          render();
          dialog!.querySelector<HTMLElement>('[role=status]')!.textContent = 'Saved to ' + project.name + '.';
        }
      });
      dialog.append(add);
    }

    const available: ProjectLine[] = [];
    for (const item of project.lines) {
      const product = products.get(item.id);
      const variant = product && variants(product).find(v => v.id === item.variantId);
      if (variant) available.push(item);
      const row = document.createElement('div');
      row.className = 'project-controls project-line';
      const name = document.createElement('strong');
      name.textContent = product ? product.name + ' · ' + (variant?.label ?? 'Selection unavailable') : 'Product unavailable · ' + item.variantId;
      const label = document.createElement('label');
      label.className = 'field';
      label.textContent = 'Quantity';
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '1';
      input.max = '999';
      input.value = String(item.qty);
      input.onchange = () => {
        const qty = quantity(input.value);
        const lines = projects[selected].lines;
        const matches = (line: ProjectLine) => line.id === item.id && line.variantId === item.variantId;
        const previous = lines.find(matches)?.qty ?? item.qty;
        input.value = String(update(lines.map(line => matches(line) ? { ...line, qty } : line)) ? qty : previous);
      };
      label.append(input);
      row.append(name, label, button('Remove', () => {
        if (update(projects[selected].lines.filter(line => line.id !== item.id || line.variantId !== item.variantId))) render();
      }));
      dialog.append(row);
    }
    if (!project.lines.length) status.textContent = 'Open a product and tap Save to project to add it here.';
    if (project.lines.length > available.length) status.textContent = 'Unavailable selections stay in the list and are skipped in the quote.';
    const actions = document.createElement('div');
    actions.className = 'project-controls';
    const openQuote = button('Open in Quick Quote Builder', () => {
      const current = projects[selected];
      dialog?.close();
      quote?.(current.name, current.lines);
    });
    openQuote.className = 'button primary';
    openQuote.disabled = !quote || !available.length;
    actions.append(openQuote, button('Delete list', () => {
      if (!window.confirm('Delete “' + project.name + '” and its products from this device?')) return;
      if (save(projects.filter((_, index) => index !== selected))) { selected = 0; render(); }
    }));
    dialog.append(actions);
  }

  return {
    setCatalogue(catalogue: Product[], openQuote: typeof quote) {
      products = new Map(catalogue.map(product => [product.id, product]));
      quote = openQuote;
      if (dialog?.open) render();
    },
    show,
  };
}
