import { element } from './dom.js';

let controlId = 0;
const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

export function compareTableValues(left, right) {
  if (typeof left === 'bigint' && typeof right === 'bigint') return left < right ? -1 : left > right ? 1 : 0;
  if (typeof left === 'number' && typeof right === 'number') return left - right;
  if (left instanceof Date && right instanceof Date) return left.getTime() - right.getTime();
  return collator.compare(String(left), String(right));
}

export function sortedTableRows(rows, sorter, direction = 'asc') {
  if (!sorter) return [...rows];
  return rows.map((row, index) => ({ row, index, value: sorter(row) }))
    .sort((left, right) => {
      const leftMissing = left.value === null || left.value === undefined || left.value === '';
      const rightMissing = right.value === null || right.value === undefined || right.value === '';
      if (leftMissing !== rightMissing) return leftMissing ? 1 : -1;
      if (leftMissing) return left.index - right.index;
      const compared = compareTableValues(left.value, right.value);
      return (direction === 'desc' ? -compared : compared) || left.index - right.index;
    }).map(({ row }) => row);
}

export function formattedMoneySortValue(value) {
  const match = String(value ?? '').match(/^\s*(-?)R\$\s*([\d.]+),(\d{2})(?:\s|$)/);
  if (!match) return null;
  const cents = BigInt(match[2].replace(/\./g, '')) * 100n + BigInt(match[3]);
  return match[1] ? -cents : cents;
}

export function createTableController({ table, title, renderRow, emptyMessage, sorters = [], onOrderChange, state = {} }) {
  const body = table.querySelector('tbody');
  const headers = [...table.querySelectorAll('thead th')];
  const controls = element('nav', 'report-pagination');
  controls.setAttribute('aria-label', `Paginação: ${title}`);
  const status = element('span', 'pagination-status');
  status.setAttribute('aria-live', 'polite');
  const pageSizeLabel = element('label', 'pagination-size', 'Registros por página ');
  const pageSizeSelect = element('select', 'field-input');
  pageSizeSelect.setAttribute('aria-label', `Registros por página: ${title}`);
  for (const size of [10, 25, 50, 100]) pageSizeSelect.append(new Option(String(size), String(size)));
  pageSizeLabel.append(pageSizeSelect);
  const buttons = element('div', 'pagination-buttons');
  const previous = element('button', 'button button-secondary button-small', 'Anterior');
  const next = element('button', 'button button-secondary button-small', 'Próxima');
  previous.type = next.type = 'button';
  buttons.append(previous, next);
  controls.append(status, pageSizeLabel, buttons);
  let items = [];
  state.page ??= 0;
  state.size ??= 10;
  state.sortIndex ??= -1;
  state.direction ??= 'asc';
  pageSizeSelect.value = String(state.size);
  let sorted = [];
  const sortButtons = [];

  const render = () => {
    sorted = sortedTableRows(items, sorters[state.sortIndex], state.direction);
    const pageCount = Math.ceil(sorted.length / state.size);
    state.page = Math.max(0, Math.min(state.page, Math.max(0, pageCount - 1)));
    const start = state.page * state.size;
    if (sorted.length) {
      body.replaceChildren(...sorted.slice(start, start + state.size).map(renderRow));
      status.textContent = `Mostrando ${start + 1}–${Math.min(start + state.size, sorted.length)} de ${sorted.length} · Página ${state.page + 1} de ${pageCount}`;
    } else {
      const row = element('tr');
      const cell = element('td', 'empty-state', emptyMessage);
      cell.colSpan = headers.length;
      row.append(cell);
      body.replaceChildren(row);
      status.textContent = 'Nenhum registro encontrado';
    }
    previous.disabled = state.page === 0;
    next.disabled = state.page >= pageCount - 1;
    headers.forEach((header, index) => {
      if (sorters[index]) {
        const active = index === state.sortIndex;
        header.setAttribute('aria-sort', active ? (state.direction === 'asc' ? 'ascending' : 'descending') : 'none');
        sortButtons[index].textContent = active ? (state.direction === 'asc' ? '↑' : '↓') : '↕';
      }
    });
    onOrderChange?.(sorted);
  };
  headers.forEach((header, index) => {
    if (!sorters[index]) return;
    const button = element('button', 'table-sort', '↕');
    button.type = 'button';
    const label = header.querySelector('span')?.textContent ?? header.textContent;
    button.setAttribute('aria-label', `Ordenar por ${label.trim()}`);
    button.addEventListener('click', () => {
      state.direction = state.sortIndex === index && state.direction === 'asc' ? 'desc' : 'asc';
      state.sortIndex = index;
      state.page = 0;
      render();
    });
    sortButtons[index] = button;
    header.append(button);
  });
  previous.addEventListener('click', () => {
    if (state.page > 0) { state.page -= 1; render(); if (previous.disabled) next.focus(); }
  });
  next.addEventListener('click', () => {
    if ((state.page + 1) * state.size < sorted.length) { state.page += 1; render(); if (next.disabled) previous.focus(); }
  });
  pageSizeSelect.addEventListener('change', () => {
    state.size = Number(pageSizeSelect.value);
    state.page = 0;
    render();
  });
  return {
    controls,
    setItems(nextItems, resetPage = false) { items = nextItems; if (resetPage) state.page = 0; render(); },
    getSortedItems() { return [...sorted]; }
  };
}

export function createFilterPanel(title = 'Filtros') {
  const wrapper = element('section', 'filter-panel');
  const button = element('button', 'button button-secondary filter-panel-toggle', title);
  button.type = 'button';
  const content = element('div', 'filter-panel-content');
  content.id = `filter-panel-${++controlId}`;
  content.hidden = true;
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', content.id);
  button.addEventListener('click', () => {
    content.hidden = !content.hidden;
    button.setAttribute('aria-expanded', String(!content.hidden));
  });
  wrapper.append(button, content);
  return {
    wrapper, button, content,
    setCount(count) { button.textContent = count ? `${title} (${count})` : title; }
  };
}

export function createCompactSearch(label, placeholder) {
  const wrapper = element('div', 'compact-search');
  const button = element('button', 'button button-secondary compact-search-toggle', 'Buscar');
  const input = element('input', 'field-input compact-search-input');
  button.type = 'button';
  input.type = 'search';
  input.id = `compact-search-${++controlId}`;
  input.placeholder = placeholder;
  input.setAttribute('aria-label', label);
  input.hidden = true;
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', input.id);
  const updateLabel = () => {
    button.textContent = input.value ? `Buscar: ${input.value}` : 'Buscar';
  };
  button.addEventListener('click', () => {
    input.hidden = !input.hidden;
    button.setAttribute('aria-expanded', String(!input.hidden));
    if (!input.hidden) input.focus();
  });
  input.addEventListener('input', updateLabel);
  wrapper.append(button, input);
  return { wrapper, button, input, updateLabel };
}
