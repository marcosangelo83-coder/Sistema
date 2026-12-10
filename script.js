/* ==========================================================================
   PAINEL DE GESTÃO DE DEMANDAS - SEGES 2026
   ========================================================================== */

/* --- ⚙️ ESTADO GLOBAL DA APLICAÇÃO --- */
window.state = {
  rawData: [],
  filteredData: [],
  // Filtros Principais
  filters: {
    Unidade: [],
    Area: [],
    Status: [],
    Categoria: [],
    Contratacao: [],
    CodDemanda: []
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

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

let demandWorkbook = null;
let demandSheetName = '';
let demandRows = new Map();
let hasUndownloadedChanges = false;

function getSheetColumns(worksheet) {
  if (!worksheet || !worksheet['!ref']) throw new Error('A planilha está vazia.');
  const range = XLSX.utils.decode_range(worksheet['!ref']);
  const columns = new Map();
  for (let col = range.s.c; col <= range.e.c; col++) {
    const cell = worksheet[XLSX.utils.encode_cell({ r: range.s.r, c: col })];
    const name = cell && cell.v != null ? String(cell.v).trim() : '';
    if (!name) continue;
    if (columns.has(name) || ['__id', '__proto__', 'constructor', 'prototype'].includes(name)) {
      throw new Error(`Cabeçalho duplicado ou inválido: ${name}.`);
    }
    columns.set(name, col);
  }
  return { columns, headerRow: range.s.r, lastRow: range.e.r };
}

function cleanDemandRow(row) {
  const cleanRow = {};
  Object.keys(row).forEach(key => {
    cleanRow[key.trim()] = row[key];
  });
  return cleanRow;
}

function isDemandRow(row) {
  const ano = String(row['Ano Orçamento'] || '');
  return ano !== 'Total' && !ano.includes('Filtros aplicados');
}

function demandKey(row) {
  return JSON.stringify(['Unidade', 'Objeto/Sistema', 'Cód. Demanda (Siged / clarity)']
    .map(field => String(row[field] ?? '').trim().toLocaleLowerCase('pt-BR')));
}

/* --- 📥 CARREGAMENTO DE DADOS (EXCEL) --- */
async function loadExcelFromRepo() {
  const filterCounter = document.getElementById('filterCounter');
  if (filterCounter) {
    filterCounter.textContent = 'Carregando dados do Excel...';
    filterCounter.className = 'text-xs font-medium text-amber-600 bg-amber-50 px-2.5 py-1 rounded-full';
  }

  try {
    const response = await fetch('./demandas.xlsx?t=' + new Date().getTime());
    if (!response.ok) {
      throw new Error(`Arquivo 'demandas.xlsx' não encontrado (Status ${response.status}).`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const workbook = XLSX.read(arrayBuffer, { type: 'array', cellStyles: true });
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    getSheetColumns(worksheet);
    const jsonRecords = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

    if (!jsonRecords || jsonRecords.length === 0) {
      throw new Error("A planilha 'demandas.xlsx' está vazia.");
    }

    const rows = new Map();
    const cleanRecords = jsonRecords.filter(row => isDemandRow(cleanDemandRow(row))).map((row, index) => {
      const cleanRow = cleanDemandRow(row);
      rows.set(index, row.__rowNum__);
      return {
        ...cleanRow,
        __id: index,
        'Valor Estimado': parseCurrency(cleanRow['Valor Estimado'])
      };
    });

    demandWorkbook = workbook;
    demandSheetName = sheetName;
    demandRows = rows;
    initData(cleanRecords);

  } catch (error) {
    console.error("Erro ao carregar Excel:", error);
    if (filterCounter) {
      filterCounter.textContent = 'Erro ao carregar dados do demandas.xlsx';
      filterCounter.className = 'text-xs font-semibold text-red-700 bg-red-100 px-2.5 py-1 rounded-full';
    }
  }
}

async function importDemandas(input) {
  const file = input.files[0];
  if (!file) return;
  input.value = '';
  if (!demandWorkbook) {
    alert('Aguarde o carregamento da planilha de demandas antes de importar.');
    return;
  }

  try {
    const importedWorkbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const importedSheet = importedWorkbook.Sheets[importedWorkbook.SheetNames[0]];
    const importedColumns = getSheetColumns(importedSheet).columns;
    const required = ['Unidade', 'Objeto/Sistema', 'Cód. Demanda (Siged / clarity)', 'Valor Estimado'];
    const missing = required.filter(field => !importedColumns.has(field));
    if (missing.length) throw new Error(`Colunas obrigatórias ausentes: ${missing.join(', ')}.`);

    const importedRows = XLSX.utils.sheet_to_json(importedSheet, { defval: '' })
      .map(row => ({ values: cleanDemandRow(row), rowNumber: row.__rowNum__ + 1 }))
      .filter(row => isDemandRow(row.values));
    if (!importedRows.length) throw new Error('A planilha selecionada não contém demandas.');

    importedRows.forEach(({ values, rowNumber }) => {
      if (Object.keys(values).some(field => !importedColumns.has(field))) {
        throw new Error('A planilha selecionada contém dados em uma coluna sem cabeçalho.');
      }
      if (!String(values['Unidade'] ?? '').trim() || !String(values['Objeto/Sistema'] ?? '').trim()) {
        throw new Error(`Informe Unidade e Objeto/Sistema na linha ${rowNumber}.`);
      }
      const value = values['Valor Estimado'];
      const text = String(value ?? '').replace(/R\$\s*/g, '').trim();
      if ((typeof value === 'number' && !Number.isFinite(value)) ||
          (typeof value !== 'number' && !/^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/.test(text))) {
        throw new Error(`Valor Estimado inválido na linha ${rowNumber}.`);
      }
      values['Valor Estimado'] = parseCurrency(value);
    });

    const records = window.state.rawData.map(row => ({ ...row }));
    const rows = new Map(demandRows);
    const existing = new Map();
    records.forEach((row, index) => {
      const key = demandKey(row);
      if (existing.has(key)) throw new Error('A planilha atual contém demandas com a mesma Unidade, Objeto/Sistema e código. Resolva a duplicidade antes de importar.');
      existing.set(key, index);
    });

    const sheet = { ...demandWorkbook.Sheets[demandSheetName] };
    const { columns, headerRow, lastRow } = getSheetColumns(sheet);
    let nextRow = lastRow + 1;
    let nextId = records.reduce((max, row) => Math.max(max, row.__id), -1) + 1;
    let added = 0;
    let updated = 0;
    let skipped = 0;

    importedRows.forEach(({ values }) => {
      const key = demandKey(values);
      let index = existing.get(key);
      if (index !== undefined) {
        const previous = records[index];
        const identity = `Unidade: ${values['Unidade']}\nObjeto/Sistema: ${values['Objeto/Sistema']}\nCódigo: ${values['Cód. Demanda (Siged / clarity)'] || '(não informado)'}`;
        const changedValue = previous['Valor Estimado'] !== values['Valor Estimado'];
        const question = changedValue
          ? `O valor estimado é diferente.\nAtual: ${formatBRL(previous['Valor Estimado'])}\nImportado: ${formatBRL(values['Valor Estimado'])}\n\nDeseja atualizar a demanda com os dados importados?`
          : 'A demanda já existe com o mesmo valor estimado. Deseja substituí-la pelos dados importados?';
        if (!confirm(`${identity}\n\n${question}`)) {
          skipped++;
          return;
        }
        records[index] = { ...previous, ...values };
        updated++;
      } else {
        index = records.length;
        const id = nextId++;
        records.push({ ...values, __id: id });
        rows.set(id, nextRow++);
        existing.set(key, index);
        added++;
      }

      const rowNumber = rows.get(records[index].__id);
      Object.entries(values).forEach(([field, value]) => {
        if (!columns.has(field)) {
          const col = columns.size ? Math.max(...columns.values()) + 1 : 0;
          columns.set(field, col);
          XLSX.utils.sheet_add_aoa(sheet, [[field]], { origin: { r: headerRow, c: col } });
        }
        XLSX.utils.sheet_add_aoa(sheet, [[value]], { origin: { r: rowNumber, c: columns.get(field) } });
      });
    });

    if (added || updated) {
      demandWorkbook.Sheets[demandSheetName] = sheet;
      demandRows = rows;
      hasUndownloadedChanges = true;
      initData(records);
    }
    alert(`Importação concluída: ${added} demanda(s) adicionada(s), ${updated} atualizada(s) e ${skipped} mantida(s) sem alteração.\n\nBaixe a planilha atualizada e publique-a manualmente no GitHub.`);
  } catch (error) {
    console.error('Erro ao importar demandas:', error);
    alert(`Não foi possível importar a planilha: ${error.message}`);
  }
}

function downloadDemandas() {
  if (!demandWorkbook) {
    alert('A planilha de demandas ainda não foi carregada.');
    return;
  }
  try {
    XLSX.writeFile(demandWorkbook, 'demandas.xlsx', { cellStyles: true });
    hasUndownloadedChanges = false;
    alert('Envie o arquivo demandas.xlsx baixado ao repositório Relatorio-Copia no GitHub para publicar as alterações.');
  } catch (error) {
    console.error('Erro ao baixar demandas:', error);
    alert(`Não foi possível baixar a planilha: ${error.message}`);
  }
}

window.addEventListener('beforeunload', event => {
  if (hasUndownloadedChanges) {
    event.preventDefault();
    event.returnValue = '';
  }
});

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
        <input type="checkbox" value="${escapeHTML(val)}" onchange="handleTopFilterChange('${key}')"
          ${window.state.filters[key].includes(val) ? 'checked' : ''}
          class="rounded text-blue-600 focus:ring-blue-500 h-3.5 w-3.5">
        <span class="truncate">${escapeHTML(val)}</span>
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
        <input type="checkbox" value="${escapeHTML(val)}" onchange="handleColFilterChange('${key}')"
          ${window.state.colFilters[key].includes(val) ? 'checked' : ''}
          class="rounded text-blue-600 focus:ring-blue-500 h-3 w-3">
        <span class="truncate">${escapeHTML(val)}</span>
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
  }
}

function closeAllDropdowns() {
  document.querySelectorAll('.filter-dropdown-container [id^="menu"]').forEach(m => m.classList.add('hidden'));
  document.querySelectorAll('[id^="colFilter_"]').forEach(m => m.classList.add('hidden'));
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

function handleDemandCodeFilterChange() {
  const searchInput = document.getElementById('searchCodDemanda');
  if (!searchInput) return;

  window.state.filters.CodDemanda = [...new Set(
    searchInput.value.split(/[,;\n]+/).map(code => code.trim()).filter(Boolean)
  )];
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
  window.state.filteredData = window.state.rawData.filter(row => {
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

  updateFilterCounter();
  notifyStateChange();
}

function updateFilterCounter() {
  const filterCounter = document.getElementById('filterCounter');
  if (!filterCounter) return;

  const activeTopCount = Object.values(window.state.filters).filter(a => a.length > 0).length;
  const activeColCount = Object.values(window.state.colFilters).filter(a => a.length > 0).length;
  const totalActive = activeTopCount + activeColCount;

  if (totalActive === 0) {
    filterCounter.textContent = `Mostrando todos os ${window.state.filteredData.length} registros`;
    filterCounter.className = "text-xs font-medium text-gray-500 bg-gray-100 px-2.5 py-1 rounded-full";
  } else {
    filterCounter.textContent = `${totalActive} filtro(s) ativo(s) | ${window.state.filteredData.length} registro(s)`;
    filterCounter.className = "text-xs font-semibold text-blue-700 bg-blue-100 px-2.5 py-1 rounded-full";
  }
}

function resetFilters() {
  Object.keys(window.state.filters).forEach(k => {
    window.state.filters[k] = [];
    const container = document.getElementById(`options${k}`);
    if (container) container.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = false);
    updateTopFilterLabel(k);
  });
  const demandCodeSearch = document.getElementById('searchCodDemanda');
  if (demandCodeSearch) demandCodeSearch.value = '';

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
  renderObjectSummaryTable();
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
    tbody.innerHTML = `<tr><td colspan="3" class="px-4 py-8 text-center text-gray-400">Nenhum dado disponível para os filtros selecionados.</td></tr>`;
    return;
  }

  const grouped = Object.create(null);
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

  Object.keys(grouped).sort().forEach(unidade => {
    const { count, totalUnidade } = grouped[unidade];

    const tr = document.createElement('tr');
    tr.className = "hover:bg-gray-50 border-b border-gray-100 transition-colors text-xs";

    tr.innerHTML = `
      <td class="px-4 py-2.5 font-medium text-gray-800">${escapeHTML(unidade)}</td>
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

function renderObjectSummaryTable() {
  const tbody = document.getElementById('objectSummaryTableBody');
  const tfoot = document.getElementById('objectSummaryTableFooter');
  if (!tbody || !tfoot) return;

  tbody.innerHTML = '';
  tfoot.innerHTML = '';

  const data = window.state.filteredData;
  if (data.length === 0) {
    tbody.innerHTML = `<tr><td colspan="3" class="px-4 py-8 text-center text-gray-400">Nenhum dado disponível para os filtros selecionados.</td></tr>`;
    return;
  }

  const units = new Map();
  let grandTotal = 0;
  data.forEach(item => {
    const unit = String(item['Unidade'] ?? '').trim() || '(Não Informado)';
    const object = String(item['Objeto/Sistema'] ?? '').trim() || '(Não Informado)';
    const value = item['Valor Estimado'] || 0;
    if (!units.has(unit)) units.set(unit, new Map());
    const objects = units.get(unit);
    objects.set(object, (objects.get(object) || 0) + value);
    grandTotal += value;
  });

  [...units.entries()].sort(([a], [b]) => a.localeCompare(b, 'pt-BR')).forEach(([unit, objects]) => {
    [...objects.entries()].sort(([a], [b]) => a.localeCompare(b, 'pt-BR')).forEach(([object, total]) => {
      const tr = document.createElement('tr');
      tr.className = 'hover:bg-gray-50 border-b border-gray-100 transition-colors text-xs';

      [unit, object, formatBRL(total)].forEach((value, cellIndex) => {
        const td = document.createElement('td');
        td.className = cellIndex === 2
          ? 'px-4 py-2.5 text-right font-semibold text-gray-900'
          : 'px-4 py-2.5 font-medium text-gray-800';
        td.textContent = value;
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });

    const subtotal = [...objects.values()].reduce((sum, value) => sum + value, 0);
    const subtotalRow = document.createElement('tr');
    subtotalRow.className = 'bg-slate-50 border-t border-gray-200 text-xs';
    const label = document.createElement('td');
    label.colSpan = 2;
    label.className = 'px-4 py-2.5 font-bold text-gray-800';
    label.textContent = `SUBTOTAL - ${unit}`;
    const amount = document.createElement('td');
    amount.className = 'px-4 py-2.5 text-right font-bold text-blue-700';
    amount.textContent = formatBRL(subtotal);
    subtotalRow.appendChild(label);
    subtotalRow.appendChild(amount);
    tbody.appendChild(subtotalRow);
  });

  tfoot.innerHTML = `
    <tr>
      <td colspan="2" class="px-4 py-3 font-bold text-gray-800">TOTAL GERAL:</td>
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
    tbody.innerHTML = `<tr><td colspan="4" class="px-4 py-8 text-center text-gray-400">Nenhum dado disponível para os filtros selecionados.</td></tr>`;
    return;
  }

  const grandTotal = data.reduce((sum, item) => sum + (item['Valor Estimado'] || 0), 0);

  // Agrupamento por Contratação
  const grouped = Object.create(null);

  data.forEach(item => {
    const contratacao = (item['Contratação'] && item['Contratação'].toString().trim()) ? item['Contratação'].toString().trim() : '(Não Informado)';

    if (!grouped[contratacao]) grouped[contratacao] = { count: 0, total: 0 };

    grouped[contratacao].count += 1;
    grouped[contratacao].total += (item['Valor Estimado'] || 0);
  });

  Object.keys(grouped).sort().forEach(contratacao => {
    const row = grouped[contratacao];
    const pct = grandTotal > 0 ? (row.total / grandTotal) * 100 : 0;

    const tr = document.createElement('tr');
    tr.className = "hover:bg-gray-50 border-b border-gray-100 transition-colors text-xs";

    tr.innerHTML = `
      <td class="px-4 py-2.5 font-medium text-gray-800">${escapeHTML(contratacao)}</td>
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

  [...grouped.values()]
    .sort((a, b) => a.contract.localeCompare(b.contract) || a.contractItem.localeCompare(b.contractItem))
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
    tbody.innerHTML = `<tr><td colspan="13" class="px-4 py-8 text-center text-gray-400">Nenhum registro encontrado para os filtros aplicados.</td></tr>`;
    return;
  }

  data.forEach(row => {
    const tr = document.createElement('tr');
    tr.className = "hover:bg-blue-50/50 transition-colors border-b border-gray-100 text-xs";

    const statusBadgeClass = row['Status / Orçamento'] === 'A empenhar' ? 'bg-emerald-100 text-emerald-800' :
                             row['Status / Orçamento'] === 'Em elaboração' ? 'bg-amber-100 text-amber-800' :
                             'bg-gray-100 text-gray-600';

    tr.innerHTML = `
      <td class="px-3 py-2.5">${escapeHTML(row['Ano Orçamento'] || '-')}</td>
      <td class="px-3 py-2.5 font-semibold text-gray-800">${escapeHTML(row['Unidade'] || '-')}</td>
      <td class="px-3 py-2.5">${escapeHTML(row['Área'] || '-')}</td>
      <td class="px-3 py-2.5">
        <span class="inline-block px-2 py-0.5 text-[11px] rounded-full font-medium ${statusBadgeClass}">
          ${escapeHTML(row['Status / Orçamento'] || 'Não definido')}
        </span>
      </td>
      <td class="px-3 py-2.5 text-right font-semibold text-gray-900">${formatBRL(row['Valor Estimado'])}</td>
      <td class="px-3 py-2.5 font-mono text-gray-500">${escapeHTML(row['Cód. Demanda (Siged / clarity)'] || '-')}</td>
      <td class="px-3 py-2.5 text-gray-800 font-medium">${escapeHTML(row['Objeto/Sistema'] || '-')}</td>
      <td class="px-3 py-2.5">${escapeHTML(row['Categoria Econômica'] || '-')}</td>
      <td class="px-3 py-2.5 text-gray-700">${escapeHTML(row['Contratação'] || '-')}</td>
      <td class="px-3 py-2.5 text-gray-500">${escapeHTML(row['Item do Contrato'] || '-')}</td>
      <td class="px-3 py-2.5 text-gray-700 font-mono">${escapeHTML(row['Nº Empenho'] || '-')}</td>
      <td class="px-3 py-2.5 text-gray-700">${escapeHTML(row['Ordem de Serviço'] || '-')}</td>
      <td class="px-3 py-2.5 text-gray-600 max-w-xs truncate" title="${escapeHTML(row['Justificativa'] || '')}">${escapeHTML(row['Justificativa'] || '-')}</td>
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

  const exportData = window.state.filteredData.map(row => {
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
window.handleDemandCodeFilterChange = handleDemandCodeFilterChange;
window.handleColFilterChange = handleColFilterChange;
window.selectAllOptions = selectAllOptions;
window.deselectAllOptions = deselectAllOptions;
window.selectAllCol = selectAllCol;
window.deselectAllCol = deselectAllCol;
window.resetFilters = resetFilters;
window.exportToExcel = exportToExcel;
window.importDemandas = importDemandas;
window.downloadDemandas = downloadDemandas;

/* --- 🚀 INICIALIZAÇÃO --- */
document.addEventListener('DOMContentLoaded', () => {
  loadExcelFromRepo();
});