import { actionButton, element, loadingState, updateNotice } from '../components/dom.js';
import { createCompactSearch, createFilterPanel, createTableController, formattedMoneySortValue } from '../components/table-controls.js';
import { FINANCIAL_LINK_TYPES, availableBudgetCents } from '../services/budget-ledger.js';
import { unitSiglas } from '../services/lookups.js';
import { formatCents, parseMoneyToCents } from '../utils/money.js';

const moneyField = (name, label, value = '', required = true) => {
  const control = field(name, label, 'text', value, required);
  const input = control.querySelector('input');
  input.inputMode = 'decimal';
  input.placeholder = 'Ex.: 1.234,56';
  return control;
};

function field(name, labelText, type = 'text', value = '', required = true) {
  const label = element('label', 'field-label', labelText);
  const input = element('input', 'field-input');
  input.name = name;
  input.type = type;
  input.value = value;
  input.required = required;
  input.autocomplete = 'off';
  label.append(input);
  return label;
}

function selectField(name, labelText, options, required = true) {
  const label = element('label', 'field-label', labelText);
  const select = element('select', 'field-input');
  select.name = name;
  select.required = required;
  select.append(new Option('Selecione...', ''));
  for (const [value, text] of options) select.append(new Option(text, value));
  label.append(select);
  return label;
}

function textAreaField(name, labelText, required = true) {
  const label = element('label', 'field-label', labelText);
  const input = element('textarea', 'field-input');
  input.name = name;
  input.required = required;
  label.append(input);
  return label;
}

export async function renderBudgetPage(
  content,
  service,
  profile,
  demandRecords,
  unitRecords,
  message,
  isCurrentPage
) {
  const notice = content.querySelector('[data-notice]');
  content.replaceChildren(notice);
  updateNotice(content, message);
  const heading = element('div', 'page-heading');
  heading.append(
    element('p', 'eyebrow', 'Gestão financeira'),
    element('h1', '', 'Orçamento, reservas e vinculações'),
    element(
      'p',
      'muted',
      'Limites, reservas e vinculações são registrados separadamente. Saldos derivados não são editáveis.'
    )
  );
  const toolbar = element('div', 'toolbar');
  if (profile.perfil === 'ADMINISTRADOR') {
    toolbar.append(actionButton('Novo limite orçamentário', 'budget-new-limit', 'button button-primary'));
  }
  content.append(heading, toolbar);
  const loading = loadingState('Carregando movimentações orçamentárias...');
  content.append(loading);

  try {
    const [limits, reservations, linkages, movements] = await Promise.all([
      service.listLimits(),
      service.listReservations(),
      service.listLinkages(),
      service.listMovements()
    ]);
    if (!content.isConnected || !isCurrentPage()) return null;
    const management = { limits, reservations, linkages, movements };
    const search = createCompactSearch('Buscar no orçamento', 'Buscar no orçamento...');
    const panel = createFilterPanel();
    const filterFields = element('div', 'inline-filter-fields');
    const yearLabel = element('label', 'field-label', 'Exercício');
    const year = element('select', 'field-input');
    year.append(new Option('Todos', ''));
    for (const value of [...new Set(limits.map((limit) => limit.campos?.exercicio).filter(Boolean))].sort().reverse()) {
      year.append(new Option(value, value));
    }
    yearLabel.append(year);
    const unitLabel = element('label', 'field-label', 'Unidade responsável');
    const unit = element('select', 'field-input');
    unit.append(new Option('Todas', ''));
    for (const value of [...new Set(limits.map((limit) => limit.campos?.unidadeResponsavel).filter(Boolean))].sort()) {
      unit.append(new Option(value, value));
    }
    unitLabel.append(unit);
    filterFields.append(yearLabel, unitLabel);
    panel.content.append(filterFields);
    toolbar.prepend(search.wrapper, panel.wrapper);
    const results = element('div', 'budget-results');
    content.append(results);
    const states = {};
    const update = () => {
      const selected = filterBudgetRecords(management, demandRecords, search.input.value, year.value, unit.value);
      panel.setCount(Number(Boolean(year.value)) + Number(Boolean(unit.value)));
      for (const state of Object.values(states)) state.page = 0;
      const total = (key) => selected.metricLimits.reduce(
        (sum, record) => sum + BigInt(record.campos?.[key] ?? 0), 0n
      );
      const available = selected.metricLimits.reduce(
        (sum, record) => sum + BigInt(availableBudgetCents(record.campos)), 0n
      );
      const metrics = element('section', 'metrics-grid');
      for (const [label, cents] of [
        ['Limite atualizado', total('orcamentoAtualizadoCentavos')],
        ['Reservado', total('orcamentoReservadoCentavos')],
        ['Vinculado', total('valorVinculadoCentavos')],
        ['Empenhado', total('valorEmpenhadoCentavos')],
        ['Disponível', available]
      ]) metrics.append(metric(label, formatCents(cents)));
      results.replaceChildren(metrics,
        renderBudgetReport(selected.metricLimits, states),
        renderLimits(selected.limits, profile, states),
        renderReservations(selected.reservations, demandRecords, limits, states),
        renderLinkages(selected.linkages, demandRecords, limits, states),
        renderMovements(selected.movements, limits, states));
    };
    search.input.addEventListener('input', update);
    year.addEventListener('change', update);
    unit.addEventListener('change', update);
    update();
    loading.remove();
    return management;
  } catch (error) {
    loading.textContent = `Não foi possível carregar o módulo orçamentário: ${error.message}`;
    loading.className = 'form-error';
    return null;
  }
}

export function openBudgetDialog(root, action, record, { limits = [], demands = [], units = [] } = {}) {
  const dialog = element('dialog', 'record-dialog');
  const form = element('form', 'finance-form');
  form.dataset.financeAction = action;
  const titleByAction = {
    'budget-new-limit': 'Cadastrar limite orçamentário',
    'budget-adjust': 'Movimentar limite orçamentário',
    'budget-reserve': 'Reservar orçamento para iniciativa',
    'budget-convert': 'Converter reserva em vinculação',
    'budget-commitment': 'Registrar empenho formal',
    'budget-release': 'Cancelar reserva'
  };
  const header = element('div', 'dialog-heading');
  header.append(
    element('h2', '', titleByAction[action] ?? 'Movimentação orçamentária'),
    actionButton('Fechar', 'close-dialog', 'button button-quiet')
  );
  const controls = element('div', 'form-grid');
  if (action === 'budget-new-limit') {
    const unitOptions = unitSiglas(units).map((unit) => [unit, unit]);
    controls.append(
      field('exercicio', 'Exercício', 'number'),
      selectField('unidadeResponsavel', 'Unidade responsável pelo limite', unitOptions),
      field('acao', 'Ação orçamentária'),
      field('pt', 'Programa de Trabalho (PT)'),
      field('ptres', 'PTRES'),
      field('fonteRecursos', 'Fonte de recursos'),
      field('po', 'Plano Orçamentário (PO)'),
      field('categoriaEconomica', 'Categoria econômica'),
      moneyField('valorInicial', 'Orçamento atualizado inicial'),
      textAreaField('observacoes', 'Justificativa e observações')
    );
    form.elements.exercicio.min = '1000';
    form.elements.exercicio.max = '9999';
    form.elements.exercicio.step = '1';
  } else if (action === 'budget-adjust') {
    form.dataset.limit = record.id;
    controls.append(
      moneyField('valorMovimentacao', 'Movimentação (use valor negativo para redução)'),
      textAreaField('justificativa', 'Justificativa')
    );
  } else if (action === 'budget-reserve') {
    form.dataset.limit = record.id;
    const eligible = demands
      .filter((demand) => demand.ativo !== false
        && record.campos?.unidadesAtendidas?.includes(demand.campos?.unidade))
      .map((demand) => [
        demand.id,
        `${demand.id} — ${demand.campos?.unidade ?? ''} — ${demand.campos?.objetoSistema ?? ''}`
      ]);
    controls.append(
      selectField('demandaId', 'Iniciativa', eligible),
      moneyField('valor', 'Valor da reserva'),
      textAreaField('justificativa', 'Justificativa')
    );
    if (!eligible.length) {
      controls.prepend(element('p', 'form-error', 'Não há iniciativas ativas na hierarquia deste limite.'));
    }
  } else if (action === 'budget-convert') {
    form.dataset.reservation = record.id;
    controls.append(
      selectField('tipo', 'Tipo de vinculação', FINANCIAL_LINK_TYPES),
      field('identificador', 'Número / identificador')
    );
  } else if (action === 'budget-commitment') {
    form.dataset.linkage = record.id;
    controls.append(
      field('identificador', 'Número da Nota de Empenho'),
      moneyField('valor', 'Valor a empenhar')
    );
  } else if (action === 'budget-release') {
    form.dataset.reservation = record.id;
    controls.append(textAreaField('justificativa', 'Motivo do cancelamento'));
  }
  const error = element('p', 'form-error');
  error.dataset.formError = '';
  const footer = element('div', 'dialog-actions');
  const submit = element('button', 'button button-primary', 'Confirmar');
  submit.type = 'submit';
  submit.disabled = action === 'budget-reserve' && !demands.some((demand) =>
    demand.ativo !== false
    && record.campos?.unidadesAtendidas?.includes(demand.campos?.unidade)
  );
  footer.append(actionButton('Cancelar', 'close-dialog', 'button button-secondary'), submit);
  form.append(header, controls, error, footer);
  dialog.append(form);
  root.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
}

export function budgetFormValues(form) {
  const data = new FormData(form);
  const values = Object.fromEntries(data.entries());
  for (const key of ['valorInicial', 'valorMovimentacao', 'valor']) {
    if (Object.hasOwn(values, key)) {
      values[key] = parseMoneyToCents(values[key]);
    }
  }
  return values;
}

function metric(label, value) {
  const card = element('article', 'metric-card');
  card.append(
    element('p', 'metric-label', label),
    element('p', 'metric-value', value)
  );
  return card;
}

export function filterBudgetRecords(management, demands, search, year, unit) {
  const { limits, reservations, linkages, movements } = management;
  const limitById = new Map(limits.map((limit) => [limit.id, limit]));
  const demandNames = new Map(demands.map((demand) => [
    demand.id, `${demand.campos?.unidade ?? ''} — ${demand.campos?.objetoSistema ?? demand.id}`
  ]));
  const needle = search.trim().toLocaleLowerCase('pt-BR');
  const matches = (values) => !needle || values.some((value) =>
    String(value ?? '').toLocaleLowerCase('pt-BR').includes(needle));
  const permitted = (limit) => (!year && !unit) || Boolean(limit
    && (!year || String(limit.campos?.exercicio ?? '') === year)
    && (!unit || limit.campos?.unidadeResponsavel === unit));
  const namedLimit = (id) => {
    const limit = limitById.get(id);
    return limit ? limitLabel(limit) : id;
  };
  const eligibleLimits = limits.filter((record) => record.ativo !== false && permitted(record));
  const selectedLimits = eligibleLimits.filter((record) => {
    const fields = record.campos ?? {};
    return matches([
      fields.exercicio, fields.unidadeResponsavel, `${fields.acao ?? ''} / ${fields.ptres ?? ''}`,
      `${fields.fonteRecursos ?? ''} / ${fields.po ?? ''}`, formatCents(fields.orcamentoAtualizadoCentavos),
      formatCents(fields.orcamentoReservadoCentavos), formatCents(fields.valorVinculadoCentavos),
      formatCents(fields.valorEmpenhadoCentavos), formatCents(availableBudgetCents(fields)),
      fields.situacao ?? 'ATIVO'
    ]);
  });
  const selectedReservations = reservations.filter((record) => {
    const fields = record.campos ?? {};
    return permitted(limitById.get(fields.limiteId)) && matches([
      namedLimit(fields.limiteId), demandNames.get(fields.demandaId) ?? fields.demandaId,
      formatCents(fields.valorCentavos), fields.situacao, fields.justificativa
    ]);
  });
  const selectedLinkages = linkages.filter((record) => {
    const fields = record.campos ?? {};
    return permitted(limitById.get(fields.limiteId)) && matches([
      namedLimit(fields.limiteId), demandNames.get(fields.demandaId) ?? fields.demandaId,
      linkTypeLabel(fields.tipo), fields.identificador, formatCents(fields.valorCentavos),
      formatCents(fields.valorEmpenhadoCentavos)
    ]);
  });
  const selectedMovements = movements.filter((record) => {
    const created = record.createdAt?.toDate?.();
    return permitted(limitById.get(record.limiteId)) && matches([
      created ? created.toLocaleString('pt-BR') : '—', namedLimit(record.limiteId),
      movementLabel(record.acao), formatCents(record.valorCentavos), record.justificativa, record.usuarioId
    ]);
  });
  const metricLimits = [...selectedLimits];
  if (needle) {
    const associatedIds = new Set([
      ...selectedReservations.map((record) => record.campos?.limiteId),
      ...selectedLinkages.map((record) => record.campos?.limiteId),
      ...selectedMovements.map((record) => record.limiteId)
    ]);
    const matchingIds = new Set(selectedLimits.map((record) => record.id));
    for (const limit of eligibleLimits) {
      if (associatedIds.has(limit.id) && !matchingIds.has(limit.id)) metricLimits.push(limit);
    }
  }
  return {
    limits: selectedLimits, metricLimits, reservations: selectedReservations,
    linkages: selectedLinkages, movements: selectedMovements
  };
}

function renderLimits(limits, profile, states) {
  const card = section('Limites orçamentários', 'Controla o valor atualizado e os saldos calculados.');
  const table = tableWithHeaders([
    'Exercício', 'Unidade responsável', 'Ação / PTRES', 'Fonte / PO', 'Atualizado',
    'Reservado', 'Vinculado', 'Empenhado', 'Disponível', 'Situação', 'Ações'
  ]);
  const rows = [];
  for (const record of limits) {
    const fields = record.campos ?? {};
    const row = element('tr');
    for (const value of [
      fields.exercicio,
      fields.unidadeResponsavel,
      `${fields.acao ?? ''} / ${fields.ptres ?? ''}`,
      `${fields.fonteRecursos ?? ''} / ${fields.po ?? ''}`,
      formatCents(fields.orcamentoAtualizadoCentavos),
      formatCents(fields.orcamentoReservadoCentavos),
      formatCents(fields.valorVinculadoCentavos),
      formatCents(fields.valorEmpenhadoCentavos),
      formatCents(availableBudgetCents(fields)),
      fields.situacao ?? 'ATIVO'
    ]) row.append(element('td', '', value ?? ''));
    const actions = element('td', 'row-actions');
    if (profile.perfil === 'ADMINISTRADOR') {
      actions.append(recordAction('Movimentar', 'budget-adjust', 'limit', record.id));
    }
    actions.append(recordAction('Nova reserva', 'budget-reserve', 'limit', record.id));
    row.append(actions);
    rows.push(row);
  }
  appendPaged(card, table, rows, states, 'Limites orçamentários', 'Nenhum limite encontrado.', [4, 5, 6, 7, 8], 10);
  return card;
}

function renderBudgetReport(limits, states) {
  const card = section('Relatório consolidado', 'Totais por exercício e unidade responsável.');
  const table = tableWithHeaders([
    'Exercício', 'Unidade', 'Limites', 'Atualizado', 'Reservado',
    'Vinculado', 'Empenhado', 'Disponível'
  ]);
  const rows = [];
  const summaries = new Map();
  for (const limit of limits) {
    const fields = limit.campos ?? {};
    const key = `${fields.exercicio ?? ''}\u0000${fields.unidadeResponsavel ?? ''}`;
    const summary = summaries.get(key) ?? {
      exercicio: fields.exercicio ?? '',
      unidade: fields.unidadeResponsavel ?? '',
      count: 0,
      atualizado: 0n,
      reservado: 0n,
      vinculado: 0n,
      empenhado: 0n,
      disponivel: 0n
    };
    summary.count += 1;
    summary.atualizado += BigInt(fields.orcamentoAtualizadoCentavos ?? 0);
    summary.reservado += BigInt(fields.orcamentoReservadoCentavos ?? 0);
    summary.vinculado += BigInt(fields.valorVinculadoCentavos ?? 0);
    summary.empenhado += BigInt(fields.valorEmpenhadoCentavos ?? 0);
    summary.disponivel += BigInt(availableBudgetCents(fields));
    summaries.set(key, summary);
  }
  const ordered = [...summaries.values()].sort((left, right) =>
    right.exercicio.localeCompare(left.exercicio, 'pt-BR')
    || left.unidade.localeCompare(right.unidade, 'pt-BR')
  );
  for (const summary of ordered) {
    const row = element('tr');
    for (const value of [
      summary.exercicio,
      summary.unidade,
      String(summary.count),
      formatCents(summary.atualizado),
      formatCents(summary.reservado),
      formatCents(summary.vinculado),
      formatCents(summary.empenhado),
      formatCents(summary.disponivel)
    ]) row.append(element('td', '', value));
    rows.push(row);
  }
  appendPaged(card, table, rows, states, 'Relatório consolidado', 'Não há dados para consolidar.', [3, 4, 5, 6, 7]);
  return card;
}

function renderReservations(reservations, demands, limits, states) {
  const demandNames = new Map(demands.map((demand) => [
    demand.id,
    `${demand.campos?.unidade ?? ''} — ${demand.campos?.objetoSistema ?? demand.id}`
  ]));
  const limitNames = new Map(limits.map((limit) => [limit.id, limitLabel(limit)]));
  const card = section('Reservas', 'Valores separados do saldo disponível até conversão ou cancelamento.');
  const table = tableWithHeaders(['Limite', 'Iniciativa', 'Valor', 'Situação', 'Justificativa', 'Ações']);
  const rows = [];
  for (const record of [...reservations].sort(byCreatedDescending)) {
    const fields = record.campos ?? {};
    const row = element('tr');
    for (const value of [
      limitNames.get(fields.limiteId) ?? fields.limiteId,
      demandNames.get(fields.demandaId) ?? fields.demandaId,
      formatCents(fields.valorCentavos),
      fields.situacao,
      fields.justificativa
    ]) row.append(element('td', '', value ?? ''));
    const actions = element('td', 'row-actions');
    if (fields.situacao === 'RESERVADA') {
      actions.append(recordAction('Vincular', 'budget-convert', 'reservation', record.id));
      actions.append(recordAction('Cancelar', 'budget-release', 'reservation', record.id));
    }
    row.append(actions);
    rows.push(row);
  }
  appendPaged(card, table, rows, states, 'Reservas', 'Nenhuma reserva encontrada.', [2], 5);
  return card;
}

function renderLinkages(linkages, demands, limits, states) {
  const demandNames = new Map(demands.map((demand) => [
    demand.id,
    `${demand.campos?.unidade ?? ''} — ${demand.campos?.objetoSistema ?? demand.id}`
  ]));
  const limitNames = new Map(limits.map((limit) => [limit.id, limitLabel(limit)]));
  const card = section('Vinculações e empenhos', 'O empenho formal é registrado separadamente da PI ou Ordem de Serviço.');
  const table = tableWithHeaders([
    'Limite', 'Iniciativa', 'Tipo', 'Identificador', 'Vinculado', 'Empenhado', 'Ações'
  ]);
  const rows = [];
  for (const record of [...linkages].sort(byCreatedDescending)) {
    const fields = record.campos ?? {};
    const row = element('tr');
    for (const value of [
      limitNames.get(fields.limiteId) ?? fields.limiteId,
      demandNames.get(fields.demandaId) ?? fields.demandaId,
      linkTypeLabel(fields.tipo),
      fields.identificador,
      formatCents(fields.valorCentavos),
      formatCents(fields.valorEmpenhadoCentavos)
    ]) row.append(element('td', '', value ?? ''));
    const actions = element('td', 'row-actions');
    if (record.ativo !== false
      && fields.tipo !== 'EMPENHO'
      && fields.valorEmpenhadoCentavos < fields.valorCentavos) {
      actions.append(recordAction('Registrar empenho', 'budget-commitment', 'linkage', record.id));
    }
    row.append(actions);
    rows.push(row);
  }
  appendPaged(card, table, rows, states, 'Vinculações e empenhos', 'Nenhuma vinculação financeira encontrada.', [4, 5], 6);
  return card;
}

function renderMovements(movements, limits, states) {
  const limitNames = new Map(limits.map((limit) => [limit.id, limitLabel(limit)]));
  const card = section('Histórico de movimentações', 'Registro append-only das alterações de limite, reservas e vinculações.');
  const table = tableWithHeaders([
    'Data', 'Limite', 'Movimentação', 'Valor', 'Justificativa', 'Usuário'
  ]);
  const rows = [];
  const ordered = [...movements].sort(byCreatedDescending);
  for (const record of ordered) {
    const row = element('tr');
    const createdAt = record.createdAt?.toDate?.();
    row.dataset.sortDate = createdAt ? String(createdAt.getTime()) : '';
    for (const value of [
      createdAt ? createdAt.toLocaleString('pt-BR') : '—',
      limitNames.get(record.limiteId) ?? record.limiteId,
      movementLabel(record.acao),
      formatCents(record.valorCentavos),
      record.justificativa,
      record.usuarioId
    ]) row.append(element('td', '', value ?? ''));
    rows.push(row);
  }
  appendPaged(card, table, rows, states, 'Histórico de movimentações', 'Nenhuma movimentação encontrada.', [3], -1, 0);
  return card;
}

function section(title, description) {
  const card = element('section', 'content-card');
  card.append(element('h2', '', title), element('p', 'muted', description));
  return card;
}

function tableWithHeaders(headers) {
  const wrapper = element('div', 'table-scroll');
  const table = element('table', 'data-table');
  const head = element('thead');
  const row = element('tr');
  for (const title of headers) row.append(element('th', '', title));
  head.append(row);
  table.append(head, element('tbody'));
  wrapper.append(table);
  return wrapper;
}

function appendPaged(card, wrapper, rows, states, title, emptyMessage, moneyColumns, actionColumn = -1, dateColumn = -1) {
  const table = wrapper.querySelector('table');
  const headers = [...table.querySelectorAll('thead th')];
  const sorters = headers.map((_, index) => {
    if (index === actionColumn) return null;
    return (row) => {
      const value = row.children[index].textContent;
      if (moneyColumns.includes(index)) return formattedMoneySortValue(value);
      if (index === dateColumn) return row.dataset.sortDate ? Number(row.dataset.sortDate) : null;
      if (title === 'Relatório consolidado' && index === 2) return Number(value);
      return value;
    };
  });
  for (const row of rows) {
    for (const index of moneyColumns) row.children[index].classList.add('numeric-cell');
  }
  const state = states[title] ??= {};
  const pagination = createTableController({ table, title, state, sorters, emptyMessage, renderRow: (row) => row });
  pagination.setItems(rows);
  card.append(wrapper, pagination.controls);
}

function recordAction(label, action, key, id) {
  const button = actionButton(label, action, 'button button-small');
  button.dataset[key] = id;
  return button;
}

function limitLabel(record) {
  return `${record.campos?.exercicio ?? ''} — ${record.campos?.unidadeResponsavel ?? ''} — ${record.campos?.acao ?? ''}`;
}

function linkTypeLabel(type) {
  return FINANCIAL_LINK_TYPES.find(([value]) => value === type)?.[1] ?? type ?? '';
}

function movementLabel(action) {
  return ({
    LIMITE_CRIADO: 'Cadastro do limite',
    LIMITE_AJUSTADO: 'Ajuste de limite',
    RESERVA_CRIADA: 'Criação de reserva',
    RESERVA_CONVERTIDA: 'Conversão em vinculação',
    RESERVA_CANCELADA: 'Cancelamento de reserva',
    EMPENHO_REGISTRADO: 'Registro de empenho'
  })[action] ?? action ?? '';
}

function byCreatedDescending(left, right) {
  const leftTime = left.createdAt?.toMillis?.() ?? 0;
  const rightTime = right.createdAt?.toMillis?.() ?? 0;
  return rightTime - leftTime;
}
