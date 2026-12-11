/* ==========================================================================
   PAINEL DE GESTÃO DE DEMANDAS - SEGES 2026
   ========================================================================== */

/* --- ⚙️ ESTADO GLOBAL DA APLICAÇÃO --- */
window.state = {
  rawData: [],
  filteredData: [],
  search: '',
  // Filtros Principais
  filters: {
    Unidade: [],
    Area: [],
    Status: [],
    Categoria: [],
    Contratacao: []
  },
  // Filtros do Cabeçalho da Tabela Analítica
  colFilters: {
    Ano: [],
    UnidadeCol: [],
    AreaCol: [],
    StatusCol: [],
    CodDemanda: [],
    Objeto: [],
    CategoriaCol: [],
    ContratacaoCol: [],
    ItemContrato: [],
    Empenho: [],
    OrdemServico: [],
    Justificativa: []
  }
};

// Mapeamento de chaves para os nomes de colunas no Excel
const FIELD_MAP = {
  Unidade: 'Unidade',
  Area: 'Área',
  Status: 'Status / Orçamento',
  Categoria: 'Categoria Econômica',
  Contratacao: 'Contratação',
  // Colunas Analíticas
  Ano: 'Ano Orçamento',
  UnidadeCol: 'Unidade',
  AreaCol: 'Área',
  StatusCol: 'Status / Orçamento',
  CodDemanda: 'Cód. Demanda (Siged / clarity)',
  Objeto: 'Objeto/Sistema',
  CategoriaCol: 'Categoria Econômica',
  ContratacaoCol: 'Contratação',
  ItemContrato: 'Item do Contrato',
  Empenho: 'Nº Empenho',
  OrdemServico: 'Ordem de Serviço',
  Justificativa: 'Justificativa'
};

const TABLES = {
  unitCategory: { body: 'unitCategoryTableBody', label: 'Resumo por Unidade', columns: [['unidade', 'text'], ['count', 'number'], ['totalUnidade', 'number']], page: 1, size: 10, sort: null, render: () => renderUnitCategoryTable() },
  synthetic: { body: 'syntheticTableBody', label: 'Tabela Sintética', columns: [['contratacao', 'text'], ['count', 'number'], ['total', 'number'], ['pct', 'number']], page: 1, size: 10, sort: null, render: () => renderSyntheticTable() },
  contractItem: { body: 'contractItemTableBody', label: 'Resumo por Contrato e Item', columns: [['contract', 'text'], ['contractItem', 'text'], ['current', 'number'], ['capital', 'number']], page: 1, size: 10, sort: null, render: () => renderContractItemTable() },
  analytical: { body: 'analyticalTableBody', label: 'Tabela Analítica', columns: [['Ano Orçamento', 'number'], ['Unidade', 'text'], ['Área', 'text'], ['Status / Orçamento', 'text'], ['Valor Estimado', 'money'], ['Cód. Demanda (Siged / clarity)', 'text'], ['Objeto/Sistema', 'text'], ['Categoria Econômica', 'text'], ['Contratação', 'text'], ['Item do Contrato', 'text'], ['Nº Empenho', 'text'], ['Ordem de Serviço', 'text'], ['Justificativa', 'text']], page: 1, size: 10, sort: null, render: () => renderAnalyticalTable() }
};

function sortedRows(rows, sort) {
  if (!sort) return rows.slice();
  const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
  return rows.slice().sort((a, b) => {
    const left = a[sort.key], right = b[sort.key];
    const leftEmpty = left === null || left === undefined || String(left).trim() === '';
    const rightEmpty = right === null || right === undefined || String(right).trim() === '';
    if (leftEmpty || rightEmpty) return leftEmpty === rightEmpty ? 0 : (leftEmpty ? 1 : -1);
    const leftNumber = sort.type === 'money' ? parseCurrency(left) : Number(left);
    const rightNumber = sort.type === 'money' ? parseCurrency(right) : Number(right);
    const numeric = sort.type === 'number' || sort.type === 'money';
    if (numeric && Number.isFinite(leftNumber) !== Number.isFinite(rightNumber)) {
      return Number.isFinite(leftNumber) ? -1 : 1;
    }
    const result = numeric && Number.isFinite(leftNumber) && Number.isFinite(rightNumber)
      ? leftNumber - rightNumber : collator.compare(String(left), String(right));
    return sort.direction === 'asc' ? result : -result;
  });
}

function pageRows(rows, table) {
  const pages = Math.max(1, Math.ceil(rows.length / table.size));
  table.page = Math.min(Math.max(1, table.page), pages);
  const start = (table.page - 1) * table.size;
  return { rows: rows.slice(start, start + table.size), start: rows.length ? start + 1 : 0, end: Math.min(start + table.size, rows.length), total: rows.length, pages };
}

function tablePage(key, rows) {
  const table = TABLES[key];
  const page = pageRows(sortedRows(rows, table.sort), table);
  const controls = document.getElementById(`pagination-${key}`);
  if (controls) {
    controls.querySelector('[data-summary]').textContent = `${page.start}–${page.end} de ${page.total} | Página ${table.page} de ${page.pages}`;
    controls.querySelector('[data-prev]').disabled = table.page === 1;
    controls.querySelector('[data-next]').disabled = table.page === page.pages;
  }
  return page.rows;
}

function setupTableControls() {
  Object.entries(TABLES).forEach(([key, table]) => {
    const body = document.getElementById(table.body);
    const element = body.closest('table');
    const headers = element.querySelectorAll('thead th');
    table.columns.forEach(([column, type], index) => {
      const th = headers[index];
      const label = th.querySelector(':scope > div > span');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'legacy-sort';
      button.textContent = label ? label.textContent : th.textContent.trim();
      const title = button.textContent;
      button.setAttribute('aria-label', `Ordenar por ${button.textContent}`);
      button.dataset.sortTitle = title;
      if (label) label.replaceWith(button);
      else th.replaceChildren(button);
      const filterButton = th.querySelector('button[onclick^="toggleHeaderFilter"]');
      if (filterButton) {
        filterButton.setAttribute('aria-label', `Filtrar ${button.textContent}`);
        filterButton.setAttribute('aria-expanded', 'false');
        const filterMenu = th.querySelector('[id^="colFilter_"]');
        if (filterMenu) filterButton.setAttribute('aria-controls', filterMenu.id);
      }
      button.addEventListener('click', () => {
        const direction = table.sort && table.sort.key === column && table.sort.direction === 'asc' ? 'desc' : 'asc';
        table.sort = { key: column, type, direction };
        table.page = 1;
        headers.forEach(header => {
          header.removeAttribute('aria-sort');
          const sortButton = header.querySelector('.legacy-sort');
          if (sortButton) sortButton.textContent = sortButton.dataset.sortTitle;
        });
        th.setAttribute('aria-sort', direction === 'asc' ? 'ascending' : 'descending');
        button.textContent = `${title} ${direction === 'asc' ? '▲' : '▼'}`;
        table.render();
      });
    });
    const controls = document.createElement('nav');
    controls.id = `pagination-${key}`;
    controls.className = 'legacy-pagination';
    controls.setAttribute('aria-label', `Paginação: ${table.label}`);
    controls.innerHTML = `<label>Linhas por página <select aria-label="Linhas por página: ${table.label}"><option>10</option><option>25</option><option>50</option><option>100</option></select></label>
      <span data-summary aria-live="polite"></span><button type="button" data-prev>Anterior</button><button type="button" data-next>Próximo</button>`;
    element.parentElement.after(controls);
    controls.querySelector('select').addEventListener('change', event => {
      table.size = Number(event.target.value);
      table.page = 1;
      table.render();
    });
    controls.querySelector('[data-prev]').addEventListener('click', () => { table.page--; table.render(); });
    controls.querySelector('[data-next]').addEventListener('click', () => { table.page++; table.render(); });
    tablePage(key, []);
  });
}

function setupFilterControls() {
  [['toggleFilters', 'mainFilters'], ['toggleSearch', 'globalSearchPanel']].forEach(([buttonId, panelId]) => {
    const button = document.getElementById(buttonId);
    const panel = document.getElementById(panelId);
    button.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      button.setAttribute('aria-expanded', String(!panel.hidden));
      if (panel.hidden && panelId === 'mainFilters') closeAllDropdowns();
      if (!panel.hidden && panelId === 'globalSearchPanel') document.getElementById('globalSearch').focus();
    });
  });
  document.getElementById('globalSearch').addEventListener('input', event => {
    window.state.search = event.target.value;
    applyFilters();
  });
  Object.keys(window.state.filters).forEach(key => {
    const button = document.getElementById(`btnDropdown${key}`);
    button.setAttribute('aria-controls', `menu${key}`);
    button.setAttribute('aria-expanded', 'false');
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeAllDropdowns();
  });
}

/* --- 🛠️ FUNÇÕES UTILITÁRIAS --- */
function parseCurrency(val) {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  const cleanStr = val.toString().replace(/R\$\s?/g, '').replace(/\./g, '').replace(',', '.').trim();
  const parsed = parseFloat(cleanStr);
  return isNaN(parsed) ? 0 : parsed;
}

function formatBRL(valor) {
  const num = typeof valor === 'number' ? valor : parseCurrency(valor);
  return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/* --- 📥 CARREGAMENTO DE DADOS (EXCEL) --- */
async function loadExcelFromRepo() {
  const filterCounter = document.getElementById('filterCounter');
  if (filterCounter) {
    filterCounter.textContent = 'Carregando dados do Excel...';
    filterCounter.className = 'text-xs font-medium text-blue-700 bg-blue-50 px-2.5 py-1 rounded-full';
  }

  try {
    const response = await fetch('./demandas.xlsx?t=' + new Date().getTime());
    if (!response.ok) {
      throw new Error(`Arquivo 'demandas.xlsx' não encontrado (Status ${response.status}).`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const workbook = XLSX.read(arrayBuffer, { type: 'array' });
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const jsonRecords = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

    if (!jsonRecords || jsonRecords.length === 0) {
      throw new Error("A planilha 'demandas.xlsx' está vazia.");
    }

    const cleanRecords = jsonRecords.filter(row => {
      const ano = (row['Ano Orçamento'] || '').toString();
      return ano !== 'Total' && !ano.includes('Filtros aplicados');
    }).map((row, index) => {
      const cleanRow = {};
      Object.keys(row).forEach(k => {
        cleanRow[k.trim()] = row[k];
      });
      return {
        ...cleanRow,
        __id: index,
        'Valor Estimado': parseCurrency(cleanRow['Valor Estimado'])
      };
    });

    initData(cleanRecords);

  } catch (error) {
    console.error("Erro ao carregar Excel:", error);
    if (filterCounter) {
      filterCounter.textContent = 'Erro ao carregar dados do demandas.xlsx';
      filterCounter.className = 'text-xs font-semibold text-red-700 bg-red-100 px-2.5 py-1 rounded-full';
    }
  }
}

/* --- 🔄 INICIALIZAÇÃO DOS FILTROS --- */
function initData(records) {
  window.state.rawData = records;
  populateTopDropdowns();
  populateHeaderFilters();
  applyFilters();
}

function populateTopDropdowns() {
  const filterKeys = ['Unidade', 'Area', 'Status', 'Categoria', 'Contratacao'];

  filterKeys.forEach(key => {
    const fieldName = FIELD_MAP[key];
    const container = document.getElementById(`options${key}`);
    if (!container) return;

    const uniqueValues = [...new Set(window.state.rawData.map(r => {
      const v = r[fieldName];
      return (v !== undefined && v !== null && v !== '') ? v.toString().trim() : '(Não Informado)';
    }))].sort();

    container.innerHTML = uniqueValues.map(val => `
      <label class="flex items-center gap-2 px-1 py-1 hover:bg-gray-50 rounded cursor-pointer text-xs text-gray-700">
        <input type="checkbox" value="${val}" onchange="handleTopFilterChange('${key}')"
          ${window.state.filters[key].includes(val) ? 'checked' : ''}
          class="rounded text-blue-600 focus:ring-blue-500 h-3.5 w-3.5">
        <span class="truncate">${val}</span>
      </label>
    `).join('');

    updateTopFilterLabel(key);
  });
}

function populateHeaderFilters() {
  const colKeys = Object.keys(window.state.colFilters);

  colKeys.forEach(key => {
    const fieldName = FIELD_MAP[key];
    const container = document.getElementById(`colList_${key}`);
    if (!container) return;

    const uniqueValues = [...new Set(window.state.rawData.map(r => {
      const v = r[fieldName];
      return (v !== undefined && v !== null && v !== '') ? v.toString().trim() : '-';
    }))].sort();

    container.innerHTML = uniqueValues.map(val => `
      <label class="flex items-center gap-2 px-1 py-0.5 hover:bg-gray-100 rounded cursor-pointer text-xs text-gray-700">
        <input type="checkbox" value="${val}" onchange="handleColFilterChange('${key}')"
          ${window.state.colFilters[key].includes(val) ? 'checked' : ''}
          class="rounded text-blue-600 focus:ring-blue-500 h-3 w-3">
        <span class="truncate">${val}</span>
      </label>
    `).join('');
  });
}

/* --- 🎯 CONTROLE DE FILTROS --- */
function toggleDropdown(key) {
  const menu = document.getElementById(`menu${key}`);
  if (!menu) return;

  const isHidden = menu.classList.contains('hidden');
  closeAllDropdowns();
  if (isHidden) {
    menu.classList.remove('hidden');
    const button = document.getElementById(`btnDropdown${key}`);
    if (button) button.setAttribute('aria-expanded', 'true');
  }
}

function toggleHeaderFilter(key, event) {
  if (event) event.stopPropagation();
  const menu = document.getElementById(`colFilter_${key}`);
  if (!menu) return;

  const isHidden = menu.classList.contains('hidden');
  closeAllDropdowns();
  if (isHidden) {
    menu.classList.remove('hidden');
    const button = event && event.currentTarget;
    if (button) button.setAttribute('aria-expanded', 'true');
  }
}

function closeAllDropdowns() {
  document.querySelectorAll('.filter-dropdown-container [id^="menu"]').forEach(m => m.classList.add('hidden'));
  document.querySelectorAll('[id^="colFilter_"]').forEach(m => m.classList.add('hidden'));
  document.querySelectorAll('[id^="btnDropdown"], button[onclick^="toggleHeaderFilter"]').forEach(button => button.setAttribute('aria-expanded', 'false'));
}

document.addEventListener('click', (e) => {
  if (!e.target.closest('.filter-dropdown-container') && !e.target.closest('th')) {
    closeAllDropdowns();
  }
});

function filterDropdownOptions(key) {
  const searchInput = document.getElementById(`search${key}`);
  if (!searchInput) return;
  const filter = searchInput.value.toLowerCase();
  const options = document.querySelectorAll(`#options${key} label`);

  options.forEach(opt => {
    const text = opt.textContent.toLowerCase();
    opt.style.display = text.includes(filter) ? 'flex' : 'none';
  });
}

function filterColOptions(key) {
  const searchInput = document.getElementById(`colSearch_${key}`);
  if (!searchInput) return;
  const filter = searchInput.value.toLowerCase();
  const options = document.querySelectorAll(`#colList_${key} label`);

  options.forEach(opt => {
    const text = opt.textContent.toLowerCase();
    opt.style.display = text.includes(filter) ? 'flex' : 'none';
  });
}

function handleTopFilterChange(key) {
  const container = document.getElementById(`options${key}`);
  if (!container) return;

  const checked = Array.from(container.querySelectorAll('input[type="checkbox"]:checked')).map(cb => cb.value);
  window.state.filters[key] = checked;

  updateTopFilterLabel(key);
  applyFilters();
}

function updateTopFilterLabel(key) {
  const labelEl = document.getElementById(`label${key}`);
  if (!labelEl) return;

  const selected = window.state.filters[key];
  const defaultLabels = {
    Unidade: 'Todas as Unidades',
    Area: 'Todas as Áreas',
    Status: 'Todos os Status',
    Categoria: 'Todas as Categorias',
    Contratacao: 'Todas as Contratações'
  };

  if (selected.length === 0) {
    labelEl.textContent = defaultLabels[key];
  } else if (selected.length === 1) {
    labelEl.textContent = selected[0];
  } else {
    labelEl.textContent = `${selected.length} selecionados`;
  }
}

function handleColFilterChange(key) {
  const container = document.getElementById(`colList_${key}`);
  if (!container) return;

  const checked = Array.from(container.querySelectorAll('input[type="checkbox"]:checked')).map(cb => cb.value);
  window.state.colFilters[key] = checked;

  applyFilters();
}

function selectAllOptions(key) {
  const container = document.getElementById(`options${key}`);
  if (!container) return;
  container.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = true);
  handleTopFilterChange(key);
}

function deselectAllOptions(key) {
  const container = document.getElementById(`options${key}`);
  if (!container) return;
  container.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = false);
  handleTopFilterChange(key);
}

function selectAllCol(key) {
  const container = document.getElementById(`colList_${key}`);
  if (!container) return;
  container.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = true);
  handleColFilterChange(key);
}

function deselectAllCol(key) {
  const container = document.getElementById(`colList_${key}`);
  if (!container) return;
  container.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = false);
  handleColFilterChange(key);
}

/* --- 🔍 FILTRAGEM DE DADOS --- */
function applyFilters() {
  const search = window.state.search.trim().toLocaleLowerCase('pt-BR');
  window.state.filteredData = window.state.rawData.filter(row => {
    if (search && !TABLES.analytical.columns.some(([field]) =>
      String(row[field] ?? '').toLocaleLowerCase('pt-BR').includes(search)
    )) return false;
    const matchTop = Object.keys(window.state.filters).every(key => {
      const selected = window.state.filters[key];
      if (!selected || selected.length === 0) return true;
      const fieldName = FIELD_MAP[key];
      const val = (row[fieldName] !== undefined && row[fieldName] !== null && row[fieldName] !== '')
        ? row[fieldName].toString().trim()
        : '(Não Informado)';
      return selected.includes(val);
    });

    if (!matchTop) return false;

    const matchCol = Object.keys(window.state.colFilters).every(key => {
      const selected = window.state.colFilters[key];
      if (!selected || selected.length === 0) return true;
      const fieldName = FIELD_MAP[key];
      const val = (row[fieldName] !== undefined && row[fieldName] !== null && row[fieldName] !== '')
        ? row[fieldName].toString().trim()
        : '-';
      return selected.includes(val);
    });

    return matchCol;
  });

  Object.values(TABLES).forEach(table => { table.page = 1; });
  updateFilterCounter();
  notifyStateChange();
}

function updateFilterCounter() {
  const filterCounter = document.getElementById('filterCounter');
  if (!filterCounter) return;

  const activeTopCount = Object.values(window.state.filters).filter(a => a.length > 0).length;
  const activeCount = document.getElementById('activeFilterCount');
  if (activeCount) activeCount.textContent = activeTopCount;
  filterCounter.textContent = `${window.state.filteredData.length} registro(s) encontrado(s)`;
  filterCounter.className = "text-xs font-medium text-gray-500 bg-gray-100 px-2.5 py-1 rounded-full";
}

function resetFilters() {
  window.state.search = '';
  const search = document.getElementById('globalSearch');
  if (search) search.value = '';
  Object.keys(window.state.filters).forEach(k => {
    window.state.filters[k] = [];
    const container = document.getElementById(`options${k}`);
    if (container) container.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = false);
    updateTopFilterLabel(k);
  });

  Object.keys(window.state.colFilters).forEach(k => {
    window.state.colFilters[k] = [];
    const container = document.getElementById(`colList_${k}`);
    if (container) container.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = false);
  });

  applyFilters();
}

/* --- 📊 RENDERIZAÇÃO DAS TABELAS E KPIS --- */
function notifyStateChange() {
  renderKPIs();
  renderUnitCategoryTable();
  renderSyntheticTable();
  renderContractItemTable();
  renderAnalyticalTable();
}

/* 1. RESUMO POR UNIDADE (Sem Categoria Econômica) */
function renderUnitCategoryTable() {
  const tbody = document.getElementById('unitCategoryTableBody');
  const tfoot = document.getElementById('unitCategoryTableFooter');
  if (!tbody || !tfoot) return;

  tbody.innerHTML = '';
  tfoot.innerHTML = '';

  const data = window.state.filteredData;
  if (!data || data.length === 0) {
    tablePage('unitCategory', []);
    tbody.innerHTML = `<tr><td colspan="3" class="px-4 py-8 text-center text-gray-400">Nenhum dado disponível para os filtros selecionados.</td></tr>`;
    return;
  }

  const grouped = {};
  let grandTotal = 0;
  let grandCount = 0;

  data.forEach(item => {
    const unidade = (item['Unidade'] && item['Unidade'].toString().trim()) ? item['Unidade'].toString().trim() : '(Não Informado)';
    const valor = item['Valor Estimado'] || 0;

    if (!grouped[unidade]) grouped[unidade] = { count: 0, totalUnidade: 0 };

    grouped[unidade].count += 1;
    grouped[unidade].totalUnidade += valor;
    grandTotal += valor;
    grandCount += 1;
  });

  const rows = Object.keys(grouped).sort().map(unidade => ({ unidade, ...grouped[unidade] }));
  tablePage('unitCategory', rows).forEach(({ unidade, count, totalUnidade }) => {

    const tr = document.createElement('tr');
    tr.className = "hover:bg-gray-50 border-b border-gray-100 transition-colors text-xs";

    tr.innerHTML = `
      <td class="px-4 py-2.5 font-medium text-gray-800">${unidade}</td>
      <td class="px-4 py-2.5 text-center font-medium">${count}</td>
      <td class="px-4 py-2.5 text-right font-semibold text-gray-900">${formatBRL(totalUnidade)}</td>
    `;
    tbody.appendChild(tr);
  });

  tfoot.innerHTML = `
    <tr>
      <td class="px-4 py-3 font-bold text-gray-800">TOTAL GERAL:</td>
      <td class="px-4 py-3 text-center font-bold text-blue-700">${grandCount}</td>
      <td class="px-4 py-3 text-right font-bold text-blue-700">${formatBRL(grandTotal)}</td>
    </tr>
  `;
}

/* KPIS */
function renderKPIs() {
  const data = window.state.filteredData;
  const totalRecords = data.length;

  const totalValue = data.reduce((acc, row) => acc + (row['Valor Estimado'] || 0), 0);
  const capitalValue = data
    .filter(row => row['Categoria Econômica'] === 'Despesas de Capital')
    .reduce((acc, row) => acc + (row['Valor Estimado'] || 0), 0);
  const currentValue = data
    .filter(row => row['Categoria Econômica'] === 'Despesas Correntes')
    .reduce((acc, row) => acc + (row['Valor Estimado'] || 0), 0);

  const totalRecEl = document.getElementById('kpiTotalRecords');
  const totalValEl = document.getElementById('kpiTotalValue');
  const capValEl = document.getElementById('kpiCapitalValue');
  const curValEl = document.getElementById('kpiCurrentValue');

  if (totalRecEl) totalRecEl.textContent = totalRecords;
  if (totalValEl) totalValEl.textContent = formatBRL(totalValue);
  if (capValEl) capValEl.textContent = formatBRL(capitalValue);
  if (curValEl) curValEl.textContent = formatBRL(currentValue);
}

/* 2. TABELA SINTÉTICA (Apenas por Contratação) */
function renderSyntheticTable() {
  const tbody = document.getElementById('syntheticTableBody');
  const tfoot = document.getElementById('syntheticTableFooter');
  if (!tbody || !tfoot) return;

  tbody.innerHTML = '';
  tfoot.innerHTML = '';

  const data = window.state.filteredData;
  if (data.length === 0) {
    tablePage('synthetic', []);
    tbody.innerHTML = `<tr><td colspan="4" class="px-4 py-8 text-center text-gray-400">Nenhum dado disponível para os filtros selecionados.</td></tr>`;
    return;
  }

  const grandTotal = data.reduce((sum, item) => sum + (item['Valor Estimado'] || 0), 0);

  // Agrupamento por Contratação
  const grouped = {};

  data.forEach(item => {
    const contratacao = (item['Contratação'] && item['Contratação'].toString().trim()) ? item['Contratação'].toString().trim() : '(Não Informado)';

    if (!grouped[contratacao]) grouped[contratacao] = { count: 0, total: 0 };

    grouped[contratacao].count += 1;
    grouped[contratacao].total += (item['Valor Estimado'] || 0);
  });

  const rows = Object.keys(grouped).sort().map(contratacao => {
    const row = grouped[contratacao];
    return { contratacao, ...row, pct: grandTotal > 0 ? (row.total / grandTotal) * 100 : 0 };
  });
  tablePage('synthetic', rows).forEach(row => {
    const { contratacao, pct } = row;

    const tr = document.createElement('tr');
    tr.className = "hover:bg-gray-50 border-b border-gray-100 transition-colors text-xs";

    tr.innerHTML = `
      <td class="px-4 py-2.5 font-medium text-gray-800">${contratacao}</td>
      <td class="px-4 py-2.5 text-center font-medium">${row.count}</td>
      <td class="px-4 py-2.5 text-right font-semibold text-gray-900">${formatBRL(row.total)}</td>
      <td class="px-4 py-2.5 text-right text-xs font-semibold text-gray-500">${pct.toFixed(2)}%</td>
    `;
    tbody.appendChild(tr);
  });

  tfoot.innerHTML = `
    <tr>
      <td class="px-4 py-3 font-bold text-gray-800">TOTAL SINTÉTICO (Visível):</td>
      <td class="px-4 py-3 text-center font-bold text-blue-700">${data.length}</td>
      <td class="px-4 py-3 text-right font-bold text-blue-700">${formatBRL(grandTotal)}</td>
      <td class="px-4 py-3 text-right font-bold text-blue-700">100,00%</td>
    </tr>
  `;
}

/* 3. RESUMO POR CONTRATO, ITEM E CATEGORIA ECONÔMICA */
function renderContractItemTable() {
  const tbody = document.getElementById('contractItemTableBody');
  const tfoot = document.getElementById('contractItemTableFooter');
  if (!tbody || !tfoot) return;

  tbody.innerHTML = '';
  tfoot.innerHTML = '';

  const data = window.state.filteredData;
  if (data.length === 0) {
    tablePage('contractItem', []);
    tbody.innerHTML = `<tr><td colspan="4" class="px-4 py-8 text-center text-gray-400">Nenhum dado disponível para os filtros selecionados.</td></tr>`;
    return;
  }

  const grouped = new Map();
  let totalCurrent = 0;
  let totalCapital = 0;

  data.forEach(item => {
    const contract = (item['Contratação'] && item['Contratação'].toString().trim())
      ? item['Contratação'].toString().trim()
      : '(Não Informado)';
    const contractItem = (item['Item do Contrato'] && item['Item do Contrato'].toString().trim())
      ? item['Item do Contrato'].toString().trim()
      : '(Não Informado)';
    const key = JSON.stringify([contract, contractItem]);

    if (!grouped.has(key)) {
      grouped.set(key, { contract, contractItem, current: 0, capital: 0 });
    }

    const row = grouped.get(key);
    const value = item['Valor Estimado'] || 0;
    if (item['Categoria Econômica'] === 'Despesas Correntes') {
      row.current += value;
      totalCurrent += value;
    } else if (item['Categoria Econômica'] === 'Despesas de Capital') {
      row.capital += value;
      totalCapital += value;
    }
  });

  const rows = [...grouped.values()]
    .sort((a, b) => a.contract.localeCompare(b.contract) || a.contractItem.localeCompare(b.contractItem));
  tablePage('contractItem', rows)
    .forEach(row => {
      const tr = document.createElement('tr');
      tr.className = 'hover:bg-gray-50 border-b border-gray-100 transition-colors text-xs';

      [row.contract, row.contractItem, formatBRL(row.current), formatBRL(row.capital)].forEach((value, index) => {
        const td = document.createElement('td');
        td.className = index < 2
          ? 'px-4 py-2.5 font-medium text-gray-800'
          : 'px-4 py-2.5 text-right font-semibold text-gray-900';
        td.textContent = value;
        tr.appendChild(td);
      });

      tbody.appendChild(tr);
    });

  tfoot.innerHTML = `
    <tr>
      <td colspan="2" class="px-4 py-3 font-bold text-gray-800">TOTAL GERAL:</td>
      <td class="px-4 py-3 text-right font-bold text-blue-700">${formatBRL(totalCurrent)}</td>
      <td class="px-4 py-3 text-right font-bold text-blue-700">${formatBRL(totalCapital)}</td>
    </tr>
  `;
}

/* 4. TABELA ANALÍTICA (Com a coluna Justificativa acrescentada) */
function renderAnalyticalTable() {
  const tbody = document.getElementById('analyticalTableBody');
  const tfoot = document.getElementById('analyticalTableFooter');
  if (!tbody || !tfoot) return;

  tbody.innerHTML = '';
  tfoot.innerHTML = '';

  const data = window.state.filteredData;
  if (data.length === 0) {
    tablePage('analytical', []);
    tbody.innerHTML = `<tr><td colspan="13" class="px-4 py-8 text-center text-gray-400">Nenhum registro encontrado para os filtros aplicados.</td></tr>`;
    return;
  }

  tablePage('analytical', data).forEach(row => {
    const tr = document.createElement('tr');
    tr.className = "hover:bg-blue-50/50 transition-colors border-b border-gray-100 text-xs";

    const statusBadgeClass = row['Status / Orçamento'] === 'A empenhar' ? 'bg-blue-100 text-blue-800' :
                             row['Status / Orçamento'] === 'Em elaboração' ? 'bg-slate-200 text-slate-800' :
                             'bg-gray-100 text-gray-600';

    tr.innerHTML = `
      <td class="px-3 py-2.5">${row['Ano Orçamento'] || '-'}</td>
      <td class="px-3 py-2.5 font-semibold text-gray-800">${row['Unidade'] || '-'}</td>
      <td class="px-3 py-2.5">${row['Área'] || '-'}</td>
      <td class="px-3 py-2.5">
        <span class="inline-block px-2 py-0.5 text-[11px] rounded-full font-medium ${statusBadgeClass}">
          ${row['Status / Orçamento'] || 'Não definido'}
        </span>
      </td>
      <td class="px-3 py-2.5 text-right font-semibold text-gray-900">${formatBRL(row['Valor Estimado'])}</td>
      <td class="px-3 py-2.5 font-mono text-gray-500">${row['Cód. Demanda (Siged / clarity)'] || '-'}</td>
      <td class="px-3 py-2.5 text-gray-800 font-medium">${row['Objeto/Sistema'] || '-'}</td>
      <td class="px-3 py-2.5">${row['Categoria Econômica'] || '-'}</td>
      <td class="px-3 py-2.5 text-gray-700">${row['Contratação'] || '-'}</td>
      <td class="px-3 py-2.5 text-gray-500">${row['Item do Contrato'] || '-'}</td>
      <td class="px-3 py-2.5 text-gray-700 font-mono">${row['Nº Empenho'] || '-'}</td>
      <td class="px-3 py-2.5 text-gray-700">${row['Ordem de Serviço'] || '-'}</td>
      <td class="px-3 py-2.5 text-gray-600 max-w-xs truncate" title="${row['Justificativa'] || ''}">${row['Justificativa'] || '-'}</td>
    `;
    tbody.appendChild(tr);
  });

  const totalVal = data.reduce((sum, item) => sum + (item['Valor Estimado'] || 0), 0);

  tfoot.innerHTML = `
    <tr>
      <td colspan="4" class="px-3 py-3 text-right font-bold text-gray-800">TOTAL ANALÍTICO (${data.length} ITENS):</td>
      <td class="px-3 py-3 text-right font-bold text-blue-700 text-xs">${formatBRL(totalVal)}</td>
      <td colspan="8" class="px-3 py-3"></td>
    </tr>
  `;
}

/* --- 📤 EXPORTAÇÃO EXCEL --- */
function exportToExcel() {
  if (!window.state.filteredData || window.state.filteredData.length === 0) {
    alert("Não há dados visíveis para exportar.");
    return;
  }

  const exportData = sortedRows(window.state.filteredData, TABLES.analytical.sort).map(row => {
    const cleanRow = { ...row };
    delete cleanRow.__id;
    return cleanRow;
  });

  const worksheet = XLSX.utils.json_to_sheet(exportData);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Demandas Analíticas");

  const dataSufixo = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(workbook, `Demandas_SEGES_2026_${dataSufixo}.xlsx`);
}

// Vinculação Global
window.toggleDropdown = toggleDropdown;
window.toggleHeaderFilter = toggleHeaderFilter;
window.filterDropdownOptions = filterDropdownOptions;
window.filterColOptions = filterColOptions;
window.handleTopFilterChange = handleTopFilterChange;
window.handleColFilterChange = handleColFilterChange;
window.selectAllOptions = selectAllOptions;
window.deselectAllOptions = deselectAllOptions;
window.selectAllCol = selectAllCol;
window.deselectAllCol = deselectAllCol;
window.resetFilters = resetFilters;
window.exportToExcel = exportToExcel;

/* --- 🚀 INICIALIZAÇÃO --- */
document.addEventListener('DOMContentLoaded', () => {
  setupFilterControls();
  setupTableControls();
  loadExcelFromRepo();
});