import { element } from '../components/dom.js';
import { DEMAND_STATUS_SUGGESTIONS } from '../services/demand-status.js';
import { publicDemandStatus } from '../services/public-demand-projection.js';
import { formatCents } from '../utils/money.js';

export function csvCell(value) {
  const text = String(value ?? '');
  const safe = /^\s*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

function filteredRecords(records, search, year, status) {
  const needle = search.trim().toLocaleLowerCase('pt-BR');
  return records.filter((record) =>
    (!year || record.ano === year)
    && (!status || publicDemandStatus(record) === status)
    && (!needle || [
      record.id,
      record.unidade,
      record.area,
      record.objeto
    ].some((value) => String(value ?? '').toLocaleLowerCase('pt-BR').includes(needle)))
  );
}

function renderResults(host, records) {
  const wrapper = element('div', 'table-scroll');
  const table = element('table', 'data-table');
  const head = element('thead');
  const heading = element('tr');
  for (const label of ['ID', 'Ano', 'Unidade', 'Área', 'Iniciativa', 'Situação', 'Tipo de Iniciativa', 'Valor estimado', 'Urgente', 'Prazo']) {
    heading.append(element('th', '', label));
  }
  head.append(heading);
  const body = element('tbody');
  if (!records.length) {
    const row = element('tr');
    const empty = element('td', 'empty-state', 'Nenhuma iniciativa encontrada.');
    empty.colSpan = 10;
    row.append(empty);
    body.append(row);
  }
  for (const record of records) {
    const row = element('tr');
    const status = publicDemandStatus(record);
    const values = [
      record.id,
      record.ano,
      record.unidade,
      record.area,
      record.objeto,
      status,
      record.natureza === 'PROJETO'
        ? 'Projeto'
        : record.natureza === 'DESPESA_CONTINUADA'
          ? 'Despesa continuada'
          : '',
      formatCents(record.valorEstimadoCentavos),
      record.urgente ? 'Sim' : 'Não',
      record.prazoUrgencia
    ];
    for (const value of values) row.append(element('td', '', value ?? ''));
    body.append(row);
  }
  table.append(head, body);
  wrapper.append(table);
  host.replaceChildren(wrapper);
}

function downloadCsv(records) {
  const headings = [
    'ID',
    'Ano',
    'Unidade',
    'Área',
    'Iniciativa',
    'Situação',
    'Tipo de Iniciativa',
    'Valor estimado',
    'Urgente',
    'Prazo'
  ];
  const rows = records.map((record) => [
    record.id,
    record.ano,
    record.unidade,
    record.area,
    record.objeto,
    publicDemandStatus(record),
    record.natureza === 'PROJETO'
      ? 'Projeto'
      : record.natureza === 'DESPESA_CONTINUADA'
        ? 'Despesa continuada'
        : '',
    formatCents(record.valorEstimadoCentavos),
    record.urgente ? 'Sim' : 'Não',
    record.prazoUrgencia
  ]);
  const csv = [headings, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n');
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = element('a');
  link.href = url;
  link.download = 'iniciativas-seges.csv';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function renderPublicConsultation(root, records) {
  const notice = root.querySelector('[data-notice]');
  root.replaceChildren(notice);
  const heading = element('div', 'page-heading');
  heading.append(
    element('p', 'eyebrow', 'Acesso aberto · somente leitura'),
    element('h1', '', 'Consulta pública de iniciativas'),
    element('p', 'muted', 'Consulte e exporte o resumo público das iniciativas. A visão geral apresenta o detalhamento da planilha.')
  );

  const toolbar = element('section', 'public-toolbar');
  const search = element('input', 'field-input search-input');
  search.type = 'search';
  search.placeholder = 'Buscar ID, unidade, área ou objeto';
  search.setAttribute('aria-label', 'Buscar iniciativas públicas');
  const yearSelect = element('select', 'field-input filter-input');
  yearSelect.setAttribute('aria-label', 'Filtrar por ano');
  yearSelect.append(new Option('Todos os anos', ''));
  const years = [...new Set(records.map((record) => record.ano).filter(Boolean))]
    .sort((a, b) => b.localeCompare(a, 'pt-BR', { numeric: true }));
  for (const year of years) yearSelect.append(new Option(year, year));

  const statusSelect = element('select', 'field-input filter-input');
  statusSelect.setAttribute('aria-label', 'Filtrar por situação');
  statusSelect.append(new Option('Todas as situações', ''));
  const statuses = [...new Set([...DEMAND_STATUS_SUGGESTIONS, ...records.map(publicDemandStatus)])]
    .sort((a, b) => a.localeCompare(b, 'pt-BR'));
  for (const status of statuses) statusSelect.append(new Option(status, status));
  const exportButton = element('button', 'button button-primary', 'Exportar CSV');
  exportButton.type = 'button';
  toolbar.append(search, yearSelect, statusSelect, exportButton);

  const resultCount = element('p', 'muted');
  const resultHost = element('div', 'table-host');
  const publicNotice = element('p', 'muted public-notice', 'Dados publicados para consulta; alterações e cadastros não estão disponíveis nesta página.');
  root.append(heading, toolbar, resultCount, resultHost, publicNotice);

  const update = () => {
    const visible = filteredRecords(records, search.value, yearSelect.value, statusSelect.value);
    resultCount.textContent = `${visible.length} iniciativa(s)`;
    renderResults(resultHost, visible);
    exportButton.disabled = visible.length === 0;
  };
  search.addEventListener('input', update);
  yearSelect.addEventListener('change', update);
  statusSelect.addEventListener('change', update);
  exportButton.addEventListener('click', () => {
    const visible = filteredRecords(records, search.value, yearSelect.value, statusSelect.value);
    if (visible.length) downloadCsv(visible);
  });
  update();
}
