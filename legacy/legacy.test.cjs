const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

function dashboard() {
  const elements = {};
  function element() {
    return {
      children: [], textContent: '', value: '', hidden: false,
      set innerHTML(value) { this.html = value; this.children = []; },
      get innerHTML() { return this.html || ''; },
      appendChild(child) { this.children.push(child); },
      querySelectorAll() { return []; },
      setAttribute(name, value) { this[name] = value; },
      addEventListener(name, callback) { this[name] = callback; },
      focus() {}
    };
  }
  for (const id of ['unitCategoryTableBody', 'unitCategoryTableFooter', 'syntheticTableBody',
    'syntheticTableFooter', 'contractItemTableBody', 'contractItemTableFooter', 'analyticalTableBody',
    'analyticalTableFooter', 'kpiTotalRecords', 'kpiTotalValue', 'kpiCapitalValue', 'kpiCurrentValue',
    'filterCounter', 'activeFilterCount', 'toggleFilters', 'mainFilters', 'toggleSearch', 'globalSearchPanel',
    'globalSearch', ...['Unidade', 'Area', 'Status', 'Categoria', 'Contratacao'].map(key => `btnDropdown${key}`)]) {
    elements[id] = element();
  }
  elements.mainFilters.hidden = true;
  elements.globalSearchPanel.hidden = true;
  let exported;
  const context = vm.createContext({
    window: {}, Intl, console,
    document: {
      getElementById: id => elements[id] || null,
      createElement: element,
      querySelectorAll: () => [],
      addEventListener() {}
    },
    XLSX: {
      utils: {
        json_to_sheet(rows) { exported = rows; return {}; },
        book_new: () => ({}), book_append_sheet() {}
      },
      writeFile() {}
    },
    alert() { throw new Error('Unexpected empty export'); }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'script.js'), 'utf8'), context);
  return { context, elements, run: source => vm.runInContext(source, context), exported: () => exported };
}

test('ordenação tipada é estável, não modifica dados e pagina após ordenar', () => {
  const d = dashboard();
  const result = d.run(`(() => {
    const data = [{v: 10}, {v: 2}, {v: 2}, {v: null}];
    const sorted = sortedRows(data, {key:'v', type:'number', direction:'asc'});
    return [data.map(x => x.v), sorted.map(x => x.v), pageRows(sorted, {page:2, size:2})];
  })()`);
  assert.deepEqual(Array.from(result[0]), [10, 2, 2, null]);
  assert.deepEqual(Array.from(result[1]), [2, 2, 10, null]);
  assert.equal(result[2].start, 3);
  assert.equal(result[2].end, 4);
  assert.deepEqual(Array.from(result[2].rows, row => row.v), [10, null]);
  assert.equal(d.run(`pageRows([], {page: 5, size: 10}).start`), 0);
  assert.equal(d.run(`pageRows(Array(11), {page: 5, size: 10}).pages`), 2);
  assert.equal(d.run(`sortedRows([{v:'item 10'}, {v:'item 2'}], {key:'v',type:'text',direction:'asc'})[0].v`), 'item 2');
  assert.equal(d.run(`sortedRows([{v:'R$ 10,00'}, {v:'R$ 2,00'}], {key:'v',type:'money',direction:'asc'})[0].v`), 'R$ 2,00');
});

test('filtros, busca, recolhimento e reset preservam seleções e reiniciam páginas', () => {
  const d = dashboard();
  d.run(`setupFilterControls();
    window.state.rawData = [
      {Unidade:'A', 'Objeto/Sistema':'Sistema Azul', 'Valor Estimado':10},
      {Unidade:'B', 'Objeto/Sistema':'Sistema Cinza', 'Valor Estimado':20}
    ];
    window.state.filters.Unidade = ['A'];
    Object.values(TABLES).forEach(t => t.page = 3);
    applyFilters();`);
  assert.equal(d.run('window.state.filteredData.length'), 1);
  assert.equal(d.run('Object.values(TABLES).every(t => t.page === 1)'), true);
  d.elements.toggleFilters.click();
  d.elements.toggleFilters.click();
  assert.equal(d.run('window.state.filters.Unidade[0]'), 'A');
  d.elements.toggleSearch.click();
  d.elements.globalSearch.value = 'cinza';
  d.elements.globalSearch.input({ target: d.elements.globalSearch });
  d.elements.toggleSearch.click();
  assert.equal(d.run('window.state.filteredData.length'), 0);
  assert.equal(d.elements.activeFilterCount.textContent, 1);
  assert.equal(d.run('window.state.search'), 'cinza');
  d.run('resetFilters()');
  assert.equal(d.run('window.state.filteredData.length'), 2);
  assert.equal(d.elements.globalSearch.value, '');
});

test('controles das tabelas alteram tamanho, página e ordenação independentemente', () => {
  const d = dashboard();
  const document = d.context.document;
  const originalCreate = document.createElement;
  const originalGet = document.getElementById;
  const controlsById = {};
  const tables = d.run('TABLES');
  for (const [key, table] of Object.entries(tables)) {
    const headers = table.columns.map((_, index) => {
      const th = {
        textContent: `Coluna ${index}`, attrs: {},
        querySelector(selector) { return selector === '.legacy-sort' ? this.button : null; },
        replaceChildren(button) { this.button = button; },
        setAttribute(name, value) { this.attrs[name] = value; },
        removeAttribute(name) { delete this.attrs[name]; }
      };
      return th;
    });
    const tableElement = { querySelectorAll: () => headers, parentElement: { after(controls) { controlsById[controls.id] = controls; } } };
    d.elements[table.body].closest = () => tableElement;
    table.headers = headers;
  }
  document.createElement = tag => {
    const el = originalCreate(tag);
    el.dataset = {};
    if (tag === 'nav') {
      const parts = { select: originalCreate('select'), '[data-summary]': originalCreate('span'),
        '[data-prev]': originalCreate('button'), '[data-next]': originalCreate('button') };
      el.querySelector = selector => parts[selector];
      el.parts = parts;
    }
    return el;
  };
  document.getElementById = id => controlsById[id] || originalGet(id);
  d.run(`window.state.filteredData = Array.from({length: 30}, (_, i) =>
    ({Unidade:'U'+i, 'Valor Estimado':i, 'Contratação':'C'+i, 'Item do Contrato':'I'+i}));
    setupTableControls(); notifyStateChange();`);
  const controls = controlsById['pagination-analytical'];
  assert.match(controls.parts['[data-summary]'].textContent, /1–10 de 30/);
  controls.parts['[data-next]'].click();
  assert.match(controls.parts['[data-summary]'].textContent, /11–20 de 30/);
  assert.equal(tables.synthetic.page, 1);
  controls.parts.select.change({ target: { value: '25' } });
  assert.equal(tables.analytical.page, 1);
  assert.match(controls.parts['[data-summary]'].textContent, /1–25 de 30/);
  tables.analytical.headers[4].button.click();
  assert.equal(tables.analytical.headers[4].attrs['aria-sort'], 'ascending');
  tables.analytical.headers[4].button.click();
  assert.equal(tables.analytical.headers[4].attrs['aria-sort'], 'descending');
  assert.match(d.elements.analyticalTableBody.children[0].innerHTML, /29,00/);
});

test('quatro tabelas paginam sem alterar totais e Excel exporta todos os filtrados na ordem analítica', () => {
  const d = dashboard();
  d.run(`window.state.rawData = Array.from({length: 12}, (_, i) => ({
    __id: i, Unidade:'Unidade ' + i, 'Contratação':'Contrato ' + i,
    'Item do Contrato':'Item ' + i, 'Categoria Econômica':'Despesas Correntes',
    'Ano Orçamento':2026, 'Valor Estimado':i + 1
  }));
  applyFilters();
  TABLES.analytical.sort = {key:'Valor Estimado', type:'number', direction:'desc'};
  renderAnalyticalTable();
  exportToExcel();`);
  for (const id of ['unitCategoryTableBody', 'syntheticTableBody', 'contractItemTableBody', 'analyticalTableBody']) {
    assert.equal(d.elements[id].children.length, 10, id);
  }
  assert.equal(d.elements.kpiTotalRecords.textContent, 12);
  assert.match(d.elements.analyticalTableFooter.innerHTML, /12 ITENS/);
  assert.match(d.elements.analyticalTableFooter.innerHTML, /78,00/);
  assert.match(d.elements.unitCategoryTableFooter.innerHTML, /78,00/);
  assert.match(d.elements.syntheticTableFooter.innerHTML, /78,00/);
  assert.match(d.elements.contractItemTableFooter.innerHTML, /78,00/);
  assert.equal(d.exported().length, 12);
  assert.equal(d.exported()[0]['Valor Estimado'], 12);
  assert.equal(d.exported()[11]['Valor Estimado'], 1);
  assert.equal('__id' in d.exported()[0], false);
  assert.equal(d.run(`window.state.rawData[0]['Valor Estimado']`), 1);
  d.run(`TABLES.analytical.page = 2; renderAnalyticalTable()`);
  assert.equal(d.elements.analyticalTableBody.children.length, 2);
  assert.match(d.elements.analyticalTableFooter.innerHTML, /78,00/);
  d.run(`window.state.search = 'unidade 1'; applyFilters();
    TABLES.analytical.size = 1; TABLES.analytical.page = 2;
    renderAnalyticalTable(); exportToExcel();`);
  assert.equal(d.elements.analyticalTableBody.children.length, 1);
  assert.equal(d.exported().length, 3);
  assert.deepEqual(Array.from(d.exported(), row => row['Valor Estimado']), [12, 11, 2]);
  assert.match(d.elements.analyticalTableFooter.innerHTML, /25,00/);
});
