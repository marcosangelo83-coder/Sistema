import { element, updateNotice } from '../components/dom.js';
import { getDataset, formatFieldValue } from '../config/datasets.js';
import {
  MISSING_VALUE,
  dashboardAmount,
  dashboardCategoryTotals,
  dashboardExpenseAmounts,
  dashboardPercentage,
  dashboardValue,
  economicCategory,
  estimatedAmountsByGroup,
  filterDashboardRecords,
  statusAmountsByGroup,
  summarizeDashboard
} from '../services/dashboard-report.js';
import { formatCents } from '../utils/money.js';
import { PUBLIC_STATUS_PENDING } from '../services/demand-status.js';

export const PRIVATE_COLUMNS = [...getDataset('demandas').fields
  .filter((field) => Number.isInteger(field.sourceIndex)
    && field.key !== 'valorEmpenhadoCentavos')
  .sort((a, b) => a.sourceIndex - b.sourceIndex)
  .map((field) => [field.key, field.label]), ['tipoDespesa', 'Tipo de Iniciativa']];
const PUBLIC_COLUMNS = [
  ...PRIVATE_COLUMNS,
  ['urgente', 'Urgente'], ['prazoUrgencia', 'Prazo']
];
const COMMON_FILTERS = [
  ['anoOrcamento', 'Ano'], ['unidade', 'Unidade'], ['area', 'Área'],
  ['codigoDemanda', 'Cód. Iniciativa'],
  ['objetoSistema', 'Objeto / Sistema'], ['planoInterno', 'Plano Interno'],
  ['tipoDespesa', 'Tipo de Iniciativa']
];
const PRIVATE_FILTERS = [
  ['statusOrcamento', 'Situação / Status'], ['categoriaEconomica', 'Categoria econômica'],
  ['contratacao', 'Contratação']
];
const PUBLIC_FILTERS = [['statusOrcamento', 'Situação'], ['categoriaEconomica', 'Categoria econômica']];
const STATUS_METRICS = [
  ['Em análise', 'Em análise'],
  ['Aprovadas', 'Aprovada'],
  ['Autorizadas', null],
  ['Suspensas', 'Suspensa'],
  ['Canceladas', 'Cancelada'],
  ['Concluídas', 'Entregue']
];

const incomplete = (amount) => amount && (amount.missing || amount.pending || amount.unclassified);

function formatAmount(amount) {
  if (!amount) return formatCents(0n);
  if (!amount.informed) {
    if (amount.pending) return 'Aguardando sincronização';
    if (amount.unclassified) return 'Situação não classificada';
    if (amount.missing) return 'Valor não informado';
  }
  return `${formatCents(amount.total)}${incomplete(amount) ? ' (parcial)' : ''}`;
}

export function dashboardStatusValues(amounts, values) {
  const group = amounts.get(JSON.stringify(values));
  return STATUS_METRICS.map(([, status]) =>
    status === null ? 'Indisponível' : formatAmount(group?.get(status)));
}

function displayValue(record, key) {
  const value = record.campos?.[key];
  if (value === undefined || value === null || value === '') return MISSING_VALUE;
  const field = getDataset('demandas').fields.find((item) => item.key === key);
  if (field?.type === 'select') {
    return field.options.find(([option]) => option === value)?.[1] || String(value);
  }
  return field ? formatFieldValue(field, value) : String(value);
}

export function annualReportRows(records) {
  const keys = ['anoOrcamento', 'tipoDespesa'];
  const groups = summarizeDashboard(records, keys);
  const amounts = statusAmountsByGroup(records, keys);
  const urgentCounts = new Map();
  for (const record of records) {
    if (record.campos?.urgente !== true) continue;
    const id = JSON.stringify(keys.map((key) => dashboardValue(record, key)));
    urgentCounts.set(id, (urgentCounts.get(id) ?? 0) + 1);
  }
  return groups.map((group) => {
    const [year, type] = group.values;
    const typeLabel = type === MISSING_VALUE
      ? 'Não classificada'
      : displayValue({ campos: { tipoDespesa: type } }, 'tipoDespesa');
    return [
      year, typeLabel, String(group.count), ...dashboardStatusValues(amounts, group.values),
      String(urgentCounts.get(JSON.stringify(group.values)) ?? 0)
    ];
  });
}

function metric(label, value, detail = '') {
  const card = element('article', 'metric-card');
  if (value.endsWith(' (parcial)')) {
    value = value.slice(0, -' (parcial)'.length);
  }
  card.append(element('p', 'metric-label', label), element('p', 'metric-value', value));
  if (detail) card.append(element('p', 'metric-detail', detail));
  return card;
}

export function paginateTable(body, items, renderRow, columnCount, emptyMessage, title) {
  const pageSize = 10;
  const pageCount = Math.ceil(items.length / pageSize);
  let page = 0;
  const controls = element('nav', 'report-pagination');
  controls.setAttribute('aria-label', `Paginação: ${title}`);
  const status = element('span', 'pagination-status');
  status.setAttribute('aria-live', 'polite');
  const buttons = element('div', 'pagination-buttons');
  const previous = element('button', 'button button-secondary button-small', 'Anterior');
  const next = element('button', 'button button-secondary button-small', 'Próxima');
  previous.type = next.type = 'button';
  buttons.append(previous, next);
  controls.append(status, buttons);

  const renderPage = () => {
    const start = page * pageSize;
    const end = Math.min(start + pageSize, items.length);
    if (!items.length) {
      const row = element('tr');
      const cell = element('td', 'empty-state', emptyMessage);
      cell.colSpan = columnCount;
      row.append(cell);
      body.replaceChildren(row);
    } else {
      body.replaceChildren(...items.slice(start, end).map(renderRow));
    }
    status.textContent = `Mostrando ${start + 1}–${end} de ${items.length} · Página ${page + 1} de ${pageCount}`;
    previous.disabled = page === 0;
    next.disabled = page >= pageCount - 1;
  };
  previous.addEventListener('click', () => {
    if (page === 0) return;
    page -= 1;
    renderPage();
    if (previous.disabled) next.focus();
  });
  next.addEventListener('click', () => {
    if (page >= pageCount - 1) return;
    page += 1;
    renderPage();
    if (next.disabled) previous.focus();
  });
  renderPage();
  return pageCount > 1 ? controls : null;
}

function tableCard(title, description, headings, rows, totals, emptyMessage = 'Nenhum registro encontrado para os filtros selecionados.') {
  const card = element('section', 'content-card report-card');
  const heading = element('div', 'report-heading');
  heading.append(element('h2', '', title), element('p', 'muted', description));
  const partialValue = (value) => /^-?R\$\s*[\d.,]+ \(parcial\)$/.test(value);
  const hasPartialValues = rows.some((row) => row.some(partialValue))
    || (totals && totals.some(partialValue));
  const tableValue = (value) => {
    return partialValue(value) ? value.slice(0, -' (parcial)'.length) : value;
  };
  const wrapper = element('div', 'table-scroll');
  const table = element('table', 'data-table');
  const head = element('thead');
  const header = element('tr');
  for (const label of headings) header.append(element('th', '', label));
  head.append(header);
  const body = element('tbody');
  const pagination = paginateTable(body, rows, (values) => {
    const row = element('tr');
    for (const value of values) row.append(element('td', '', tableValue(value)));
    return row;
  }, headings.length, emptyMessage, title);
  table.append(head, body);
  if (totals) {
    const footer = element('tfoot');
    const row = element('tr');
    for (const value of totals) row.append(element('td', '', tableValue(value)));
    footer.append(row);
    table.append(footer);
  }
  if (hasPartialValues) {
    heading.append(element('p', 'muted', 'Há valores parciais nesta tabela devido a dados ausentes, não classificados ou aguardando sincronização.'));
  }
  wrapper.append(table);
  card.append(heading, wrapper);
  if (pagination) card.append(pagination);
  return card;
}

function filterOptions(records, key) {
  const options = new Map();
  const field = getDataset('demandas').fields.find((item) => item.key === key);
  if (key === 'statusOrcamento') {
    for (const value of field.suggestions) options.set(value, value);
  }
  if (key === 'tipoDespesa') {
    for (const [value, label] of field.options) options.set(value, label);
  }
  for (const record of records) {
    const value = dashboardValue(record, key);
    if (!options.has(value)) options.set(value, value === MISSING_VALUE ? value : displayValue(record, key));
  }
  return [...options].sort(([a], [b]) => a.localeCompare(b, 'pt-BR', { numeric: true }));
}

function filterControl(key, values, label, selection, onChange) {
  const wrapper = element('div', 'dashboard-filter');
  wrapper.dataset.filter = key;
  const labelNode = element('span', 'filter-label', label);
  const details = element('details', 'filter-menu');
  const summary = element('summary', 'filter-trigger', 'Todos');
  summary.setAttribute('aria-label', `Filtrar por ${label}: todos`);
  const panel = element('div', 'filter-options');
  const search = element('input', 'field-input');
  search.type = 'search';
  search.placeholder = 'Buscar opções';
  search.setAttribute('aria-label', `Buscar opções de ${label}`);
  const options = element('div', 'filter-option-list');
  for (const [value, text] of values) {
    const option = element('label', 'filter-option');
    const checkbox = element('input');
    checkbox.type = 'checkbox';
    checkbox.value = value;
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) selection.add(value);
      else selection.delete(value);
      summary.textContent = selection.size ? `${selection.size} selecionado(s)` : 'Todos';
      summary.setAttribute('aria-label', `Filtrar por ${label}: ${summary.textContent}`);
      onChange();
    });
    option.append(checkbox, element('span', '', text));
    options.append(option);
  }
  search.addEventListener('input', () => {
    const needle = search.value.trim().toLocaleLowerCase('pt-BR');
    for (const option of options.children) {
      option.hidden = !option.textContent.toLocaleLowerCase('pt-BR').includes(needle);
    }
  });
  panel.append(search, options);
  details.append(summary, panel);
  wrapper.append(labelNode, details);
  return wrapper;
}

async function exportExcel(records, columns) {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Iniciativas');
  sheet.addRow(columns.map(([, label]) => label));
  for (const record of records) {
    const row = sheet.addRow(columns.map(([key]) => {
      const value = record.campos?.[key];
      const field = getDataset('demandas').fields.find((item) => item.key === key);
      return field?.type === 'money' && Number.isSafeInteger(value) && Math.abs(value) <= 999999999999999
        ? value / 100
        : displayValue(record, key);
    }));
    columns.forEach(([key], index) => {
      if (getDataset('demandas').fields.find((field) => field.key === key)?.type === 'money') {
        row.getCell(index + 1).numFmt = '"R$" #,##0.00';
      }
    });
  }
  sheet.columns.forEach((column) => { column.width = 24; });
  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  }));
  const link = element('a');
  link.href = url;
  link.download = 'iniciativas-seges.xlsx';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function renderAnalytical(host, records, optionsByKey, columns, columnFilters, update) {
  const card = element('section', 'content-card report-card');
  const heading = element('div', 'report-heading');
  const title = 'Tabela analítica (detalhamento das iniciativas)';
  heading.append(
    element('h2', '', title),
    element('p', 'muted', 'Filtros por coluna combinados com os filtros de busca.')
  );
  const wrapper = element('div', 'table-scroll analytical-scroll');
  const table = element('table', 'data-table analytical-table');
  const head = element('thead');
  const header = element('tr');
  for (const [key, label] of columns) {
    const cell = element('th');
    cell.append(element('span', '', label));
    if (getDataset('demandas').fields.find((field) => field.key === key)?.type !== 'money') {
      const select = element('select', 'column-filter');
      select.dataset.columnFilter = key;
      select.setAttribute('aria-label', `Filtrar coluna ${label}`);
      select.append(new Option('Todos', ''));
      for (const [value, text] of optionsByKey[key]) select.append(new Option(text, value));
      select.value = columnFilters[key] || '';
      select.addEventListener('change', () => {
        columnFilters[key] = select.value;
        update();
        host.querySelector(`[data-column-filter="${key}"]`)?.focus();
      });
      cell.append(select);
    }
    header.append(cell);
  }
  head.append(header);
  const body = element('tbody');
  const pagination = paginateTable(body, records, (record) => {
    const row = element('tr');
    for (const [key] of columns) row.append(element('td', '', displayValue(record, key)));
    return row;
  }, columns.length, 'Nenhum registro encontrado para os filtros selecionados.', title);
  table.append(head, body);
  wrapper.append(table);
  card.append(heading, wrapper);
  if (pagination) card.append(pagination);
  return card;
}

function renderReports(metricsHost, host, records, optionsByKey, isPublic, columns, columnFilters, update) {
  const units = summarizeDashboard(records, ['unidade']);
  const reportHeadings = STATUS_METRICS.map(([label]) => label);
  const estimateFor = (items) => estimatedAmountsByGroup(items, []).get('[]')?.get('total');
  const unitAmounts = statusAmountsByGroup(records, ['unidade']);
  const totalAmounts = statusAmountsByGroup(records, []);
  const objectGroups = summarizeDashboard(records, ['objetoSistema']);
  const objectAmounts = statusAmountsByGroup(records, ['objetoSistema']);
  const priorityMetrics = element('section', 'metrics-grid metrics-grid-priority');
  const otherMetrics = element('section', 'metrics-grid metrics-grid-secondary');
  const statusDetails = {
    Autorizadas: 'O cálculo por vínculos orçamentários ainda não está disponível.',
    Concluídas: 'Situação: Entregue'
  };
  const statusTotals = dashboardStatusValues(totalAmounts, []);
  STATUS_METRICS.forEach(([label], index) => {
    otherMetrics.append(metric(`Iniciativas ${label.toLocaleLowerCase('pt-BR')}`, statusTotals[index], statusDetails[label]));
  });
  const categories = dashboardCategoryTotals(records, isPublic);
  const detail = categories.unsynced ? `Total parcial: ${categories.unsynced} registro(s) aguardam sincronização da categoria.` : '';
  const categorized = records.filter((record) => !isPublic || Object.hasOwn(record.campos ?? {}, 'categoriaEconomica'));
  const expenses = dashboardExpenseAmounts(categorized);
  const totalFor = (key) => {
    if (!categories.categorized && categories.unsynced) return 'Aguardando sincronização';
    const unavailableComponent = key === 'total' && [expenses.capital, expenses.current]
      .find((amount) => amount && !amount.informed && incomplete(amount));
    return formatAmount(unavailableComponent || expenses[key]);
  };
  priorityMetrics.append(
    metric('Total', totalFor('total'), detail),
    metric('Despesas de capital', totalFor('capital'), detail),
    metric('Despesas correntes', totalFor('current'), detail),
    metric('Total de registros', String(records.length))
  );
  for (const group of categories.other) otherMetrics.append(metric(group.values[0],
    formatAmount(estimateFor(categorized.filter((record) => dashboardValue(record, 'categoriaEconomica') === group.values[0]))), detail));
  metricsHost.replaceChildren(priorityMetrics, otherMetrics);
  if (records.some((record) => ['Empenhada', 'Em andamento'].includes(dashboardValue(record, 'statusOrcamento')))) {
    metricsHost.append(element('p', 'muted',
      'Situações históricas Empenhada e Em andamento não são contabilizadas como autorizações enquanto o cálculo estiver indisponível.'));
  }
  host.replaceChildren(
    tableCard('Relatório anual de iniciativas', 'Iniciativas agrupadas por ano e tipo. Valores ausentes são sinalizados.',
      ['Ano', 'Tipo de iniciativa', 'Qtd. iniciativas', ...reportHeadings, 'Urgentes'],
      annualReportRows(records),
      ['Total geral', '', String(records.length), ...dashboardStatusValues(totalAmounts, []),
        String(records.filter((record) => record.campos?.urgente === true).length)]),
    tableCard('Resumo por unidade', 'Valores ausentes são sinalizados.',
      ['Unidade', 'Qtd. iniciativas', ...reportHeadings],
      units.map((group) => [group.values[0], String(group.count), ...dashboardStatusValues(unitAmounts, group.values)]),
      ['Total geral', String(records.length), ...dashboardStatusValues(totalAmounts, [])]),
    tableCard('Tabela sintética (resumo por Objeto / Sistema)', 'Iniciativas e valores agrupados por objeto ou sistema.',
      ['Objeto / Sistema', 'Qtd. iniciativas', ...reportHeadings],
      objectGroups.map((group) => [group.values[0], String(group.count), ...dashboardStatusValues(objectAmounts, group.values)]),
      ['Total geral', String(records.length), ...dashboardStatusValues(totalAmounts, [])])
  );
  const contractRecords = isPublic ? records.filter((record) =>
    Object.hasOwn(record.campos ?? {}, 'contratacao') && Object.hasOwn(record.campos ?? {}, 'itemContrato')) : records;
  const pendingContracts = records.length - contractRecords.length;
  const contractDescription = pendingContracts
    ? `Total parcial: ${pendingContracts} registro(s) aguardam sincronização da contratação.`
    : 'Valores ausentes são sinalizados.';
  const emptyContracts = pendingContracts && !contractRecords.length
    ? 'Dados de contratação aguardam sincronização.'
    : 'Nenhum registro encontrado para os filtros selecionados.';
  const contracts = summarizeDashboard(contractRecords, ['contratacao']);
  const items = summarizeDashboard(contractRecords, ['contratacao', 'itemContrato']);
  const contractTotal = contractRecords.reduce((sum, record) => sum + dashboardAmount(record), 0n);
  const contractAmounts = statusAmountsByGroup(contractRecords, ['contratacao']);
  const itemAmounts = statusAmountsByGroup(contractRecords, ['contratacao', 'itemContrato']);
  const contractTotalAmounts = statusAmountsByGroup(contractRecords, []);
  const contractEstimates = estimatedAmountsByGroup(contractRecords, ['contratacao']);
  const contractEstimate = estimateFor(contractRecords);
  const missingCategoryGroups = new Set(contractRecords
    .filter((record) => isPublic && !Object.hasOwn(record.campos ?? {}, 'categoriaEconomica'))
    .map((record) => JSON.stringify(['contratacao', 'itemContrato'].map((key) => dashboardValue(record, key)))));
  const categoryValues = (group) => missingCategoryGroups.has(JSON.stringify(group.values))
    ? Array(3).fill(PUBLIC_STATUS_PENDING)
    : ['current', 'capital', 'other'].map((key) => formatAmount(estimateFor(contractRecords.filter((record) =>
      dashboardValue(record, 'contratacao') === group.values[0]
      && dashboardValue(record, 'itemContrato') === group.values[1]
      && economicCategory(record) === key))));
  const categoryTotals = missingCategoryGroups.size
    ? Array(3).fill(PUBLIC_STATUS_PENDING)
    : ['current', 'capital', 'other'].map((key) => formatAmount(estimateFor(contractRecords.filter((record) => economicCategory(record) === key))));
  const hasContractTotals = !pendingContracts || contractRecords.length > 0;
  host.append(
    tableCard('Tabela sintética (resumo por contratação)', contractDescription,
      ['Contratação', 'Qtd. iniciativas', ...reportHeadings, '% do total'],
      contracts.map((group) => [group.values[0], String(group.count), ...dashboardStatusValues(contractAmounts, group.values),
        incomplete(contractEstimate) || incomplete(contractEstimates.get(JSON.stringify(group.values))?.get('total'))
          ? 'Indisponível' : dashboardPercentage(group.total, contractTotal)]),
      hasContractTotals ? ['Total sintético (visível)', String(contractRecords.length),
        ...dashboardStatusValues(contractTotalAmounts, []),
        incomplete(contractEstimate) ? 'Indisponível' : dashboardPercentage(contractTotal, contractTotal)] : null, emptyContracts),
    tableCard('Resumo por contrato e item do contrato', `${contractDescription} Valores por categoria econômica.`,
      ['Contrato', 'Item do contrato', 'Qtd. iniciativas', ...reportHeadings,
        'Despesas correntes', 'Despesas de capital', 'Outras / não informadas'],
      items.map((group) => [...group.values, String(group.count), ...dashboardStatusValues(itemAmounts, group.values),
        ...categoryValues(group)]),
      hasContractTotals ? ['Total geral', '', String(contractRecords.length),
        ...dashboardStatusValues(contractTotalAmounts, []), ...categoryTotals] : null,
      emptyContracts)
  );
  host.append(renderAnalytical(host, records, optionsByKey, columns, columnFilters, update));
}

export async function renderDashboard(content, repository, profile, message, isCurrentPage) {
  const notice = content.querySelector('[data-notice]');
  content.replaceChildren(notice);
  updateNotice(content, message);
  const isPublic = profile.perfil === 'PUBLICO';
  const heading = element('div', 'page-heading dashboard-heading');
  const title = element('div');
  title.append(
    element('p', 'eyebrow', isPublic ? 'Iniciativas · consulta pública' : 'Iniciativas · Painel SEGES'),
    element('h1', '', 'Painel de Gestão de Iniciativas - SEGES'),
    element('p', 'muted', 'Visão sintética e analítica das iniciativas e dos valores estimados.')
  );
  const actions = element('div', 'dashboard-actions');
  const clear = element('button', 'button button-secondary', 'Limpar filtros');
  const exportButton = element('button', 'button button-primary', 'Exportar Excel');
  clear.type = exportButton.type = 'button';
  actions.append(clear, exportButton);
  heading.append(title, actions);
  content.append(heading);
  const loading = element('p', 'muted', 'Consultando as iniciativas...');
  content.append(loading);
  try {
    const loaded = await repository.list(getDataset('demandas'));
    if (!content.isConnected || !isCurrentPage()) return;
    const records = loaded.filter((record) => record.ativo !== false);
    const columns = isPublic ? PUBLIC_COLUMNS : PRIVATE_COLUMNS;
    const filters = [...COMMON_FILTERS, ...(isPublic ? PUBLIC_FILTERS : PRIVATE_FILTERS)];
    const keys = new Set([...columns, ...filters].map(([key]) => key));
    const optionsByKey = Object.fromEntries([...keys].map((key) => [key, filterOptions(records, key)]));
    const selections = Object.fromEntries(filters.map(([key]) => [key, new Set()]));
    const columnFilters = {};
    let visible = records;
    const filtersCard = element('section', 'content-card dashboard-filters');
    const filterHeader = element('div', 'report-heading');
    const counter = element('p', 'muted');
    filterHeader.append(element('h2', '', 'Filtros de busca e seleção'), counter);
    const search = element('input', 'field-input dashboard-search');
    search.type = 'search';
    search.placeholder = 'Buscar nas colunas do relatório';
    search.setAttribute('aria-label', 'Buscar no relatório');
    const filterGrid = element('div', 'dashboard-filter-grid');
    filterGrid.dataset.view = isPublic ? 'public' : 'restricted';
    const metricsSection = element('section', 'dashboard-metrics-section');
    metricsSection.append(element('h2', '', 'Visão sintética e analítica das iniciativas e dos valores estimados'));
    const metricsHost = element('div', 'dashboard-metrics');
    metricsSection.append(metricsHost);
    const reports = element('div', 'dashboard-reports');
    const update = () => {
      visible = filterDashboardRecords(records, selections, columnFilters, search.value, columns.map(([key]) => key));
      counter.textContent = `Mostrando ${visible.length} de ${records.length} registro(s)`;
      exportButton.disabled = visible.length === 0;
      renderReports(metricsHost, reports, visible, optionsByKey, isPublic, columns, columnFilters, update);
    };
    for (const [key, label] of filters) {
      filterGrid.append(filterControl(key, optionsByKey[key], label, selections[key], update));
    }
    search.addEventListener('input', update);
    clear.addEventListener('click', () => {
      for (const selection of Object.values(selections)) selection.clear();
      for (const key of Object.keys(columnFilters)) delete columnFilters[key];
      search.value = '';
      for (const checkbox of filterGrid.querySelectorAll('input[type="checkbox"]')) checkbox.checked = false;
      for (const input of filterGrid.querySelectorAll('input[type="search"]')) {
        input.value = '';
        input.dispatchEvent(new Event('input'));
      }
      for (const summary of filterGrid.querySelectorAll('summary')) {
        summary.textContent = 'Todos';
        const label = summary.closest('.dashboard-filter').querySelector('.filter-label').textContent;
        summary.setAttribute('aria-label', `Filtrar por ${label}: todos`);
      }
      update();
    });
    exportButton.addEventListener('click', async () => {
      exportButton.disabled = true;
      try {
        await exportExcel(visible, columns);
      } catch (error) {
        updateNotice(content, `Não foi possível exportar o relatório: ${error.message}`, 'error');
      } finally {
        if (content.isConnected) exportButton.disabled = visible.length === 0;
      }
    });
    filtersCard.append(filterHeader, search, filterGrid);
    loading.remove();
    content.append(filtersCard, metricsSection, reports);
    update();
  } catch (error) {
    loading.textContent = `Não foi possível carregar o painel: ${error.message}`;
    loading.className = 'form-error';
  }
}
