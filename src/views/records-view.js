import { actionButton, element, loadingState, updateNotice } from '../components/dom.js';
import { createCompactSearch, createFilterPanel, createTableController } from '../components/table-controls.js';
import { formatFieldValue } from '../config/datasets.js';
import { BUDGET_LINK_IDENTIFIERS } from '../services/budget-link.js';
import { NEW_OPTION, NOT_APPLICABLE } from '../services/contract-catalog.js';
import { parseMoneyToCents } from '../utils/money.js';
import { filterControl, filterOptions } from './dashboard-view.js';
import { dashboardValue } from '../services/dashboard-report.js';

let budgetLabels = new Map();

/** Define os rótulos legíveis dos registros de orçamento exibidos nas demandas. */
export function setBudgetLabels(budgetRecords) {
  budgetLabels = new Map(budgetRecords.map((record) => [record.id, budgetLabel(record)]));
}

let contractLabels = new Map();

/** Define os nomes dos contratos exibidos na tabela de itens. */
export function setContractLabels(contractRecords) {
  contractLabels = new Map(contractRecords.map((record) => [record.id, record.campos?.numeroContrato]));
}

export function budgetLabel(record) {
  const fields = record.campos ?? {};
  return [fields.tipo, fields.documento, fields.acao].filter(Boolean).join(' – ') || record.id;
}

const tableStates = new WeakMap();
const recordFilters = new WeakMap();
const bulkSelections = new WeakMap();

export function selectedDemandIds(host) {
  return [...(bulkSelections.get(host)?.ids ?? [])];
}

function fieldDisplay(field, record) {
  const value = field.type === 'select'
    ? field.options.find(([option]) => option === record.campos?.[field.key])?.[1]
    : field.type === 'budget'
      ? budgetLabels.get(record.campos?.[field.key])
      : field.type === 'contractRef'
        ? contractLabels.get(record.campos?.[field.key])
        : undefined;
  return value || formatFieldValue(field, record.campos?.[field.key]);
}

function renderTable(dataset, records, canEditRecord, state, selection) {
  const canEditAny = records.some(canEditRecord);
  const hasIdColumn = dataset.id === 'demandas';
  const actionsFirst = hasIdColumn;
  const wrapper = element('div', 'table-scroll');
  const table = element('table', 'data-table');
  const head = element('thead');
  const headingRow = element('tr');
  if (actionsFirst) headingRow.append(element('th', '', 'Ações'));
  if (hasIdColumn) headingRow.append(element('th', '', 'ID'));
  for (const field of dataset.fields) headingRow.append(element('th', '', field.label));
  headingRow.append(element('th', '', 'Situação'));
  if (canEditAny && !actionsFirst) headingRow.append(element('th', '', 'Ações'));
  head.append(headingRow);

  const body = element('tbody');
  table.append(head, body);
  const sorters = [
    ...(actionsFirst ? [null] : []),
    ...(hasIdColumn ? [(record) => record.id] : []),
    ...dataset.fields.map((field) => (record) =>
      field.type === 'money' || field.type === 'number'
        ? record.campos?.[field.key] ?? null
        : fieldDisplay(field, record)),
    (record) => record.ativo === false ? 'Inativo' : 'Ativo',
    ...(canEditAny && !actionsFirst ? [null] : [])
  ];
  const pagination = createTableController({
    table, title: dataset.label, state, sorters,
    emptyMessage: 'Nenhum registro encontrado.',
    renderRow: (record) => {
      const row = element('tr');
      const makeActions = () => {
        const actions = element('td', 'row-actions');
        if (selection && record.ativo !== false) {
          const checkbox = element('input');
          checkbox.type = 'checkbox';
          checkbox.checked = selection.ids.has(record.id);
          checkbox.setAttribute('aria-label', `Selecionar iniciativa ${record.id}`);
          checkbox.addEventListener('change', () => {
            if (checkbox.checked) selection.ids.add(record.id);
            else selection.ids.delete(record.id);
            selection.update();
          });
          actions.append(checkbox);
        }
        if (canEditRecord(record)) {
          actions.append(actionButton('Editar', 'edit-record', 'button button-small', dataset.id, record.id));
          actions.append(actionButton(
            record.ativo === false ? 'Restaurar' : 'Desativar',
            'toggle-record',
            'button button-small button-secondary',
            dataset.id,
            record.id
          ));
        }
        if (hasIdColumn) {
          actions.append(actionButton('Histórico', 'demand-history', 'button button-small button-secondary', dataset.id, record.id));
        }
        return actions;
      };
      if (actionsFirst) row.append(makeActions());
      if (hasIdColumn) row.append(element('td', 'record-id', record.id));
      for (const field of dataset.fields) {
        const className = field.type === 'money' ? 'numeric-cell'
          : dataset.id === 'demandas' && ['justificativa', 'justificativaUrgencia'].includes(field.key)
            ? 'justification-cell' : '';
        row.append(element('td', className, fieldDisplay(field, record)));
      }
      row.append(element('td', '', record.ativo === false ? 'Inativo' : 'Ativo'));
      if (canEditAny && !actionsFirst) row.append(makeActions());
      return row;
    }
  });
  pagination.setItems(records);
  wrapper.append(table);
  const container = element('div', 'table-container');
  container.append(wrapper, pagination.controls);
  return container;
}

export function filterRecords(dataset, records, query, includeInactive, selections = {}) {
  const needle = query.trim().toLocaleLowerCase('pt-BR');
  return records.filter((record) => {
    if (!includeInactive && record.ativo === false) return false;
    if (Object.entries(selections).some(([key, values]) =>
      values.size && !values.has(dashboardValue(record, key)))) return false;
    if (!needle) return true;
    return dataset.fields.some((field) =>
      String(record.campos?.[field.key] ?? '').toLocaleLowerCase('pt-BR').includes(needle)
    );
  });
}

export function renderFilteredRecords(host, dataset, records, query, includeInactive, canEditRecord) {
  const filtered = filterRecords(dataset, records, query, includeInactive, recordFilters.get(host));
  const state = tableStates.get(host) ?? {};
  state.page = 0;
  tableStates.set(host, state);
  host.replaceChildren(renderTable(dataset, filtered, canEditRecord, state, bulkSelections.get(host)));
}

/** Carrega e renderiza os cadastros sem inserir valores de origem como HTML. */
export async function renderDatasetPage(
  content,
  dataset,
  repository,
  profile,
  message,
  isCurrentPage,
  permissions
) {
  const notice = content.querySelector('[data-notice]');
  content.replaceChildren(notice);
  updateNotice(content, message);
  const heading = element('div', 'page-heading');
  const description = dataset.id === 'usuarios'
    ? 'Cadastro importado da planilha. Estes registros não criam nem alteram contas de autenticação.'
    : dataset.id === 'demandas' && profile.perfil !== 'ADMINISTRADOR'
      ? 'Você pode consultar todas as iniciativas; alterações ficam limitadas às unidades autorizadas no seu perfil.'
    : 'Cadastros persistidos no Firestore, com alteração rastreada.';
  heading.append(
    element('p', 'eyebrow', 'Cadastro'),
    element('h1', '', dataset.label),
    element('p', 'muted', description)
  );

  const toolbar = element('div', 'toolbar');
  if (dataset.id === 'demandas') toolbar.classList.add('initiative-toolbar');
  const searchControl = createCompactSearch('Buscar nos registros', 'Buscar nos registros...');
  const search = searchControl.input;
  search.dataset.action = 'search-records';
  toolbar.append(searchControl.wrapper);
  if (permissions.canCreate) {
    const label = dataset.id === 'demandas' ? 'Nova iniciativa' : 'Novo cadastro';
    toolbar.append(actionButton(label, 'new-record', 'button button-primary', dataset.id));
  }
  const inactiveLabel = element('label', 'checkbox-label', 'Mostrar inativos');
  const inactiveToggle = element('input');
  inactiveToggle.type = 'checkbox';
  inactiveToggle.dataset.action = 'show-inactive';
  inactiveLabel.prepend(inactiveToggle);
  const panel = createFilterPanel();
  panel.content.append(inactiveLabel);
  if (dataset.id !== 'demandas') {
    inactiveToggle.addEventListener('change', () => panel.setCount(inactiveToggle.checked ? 1 : 0));
  }
  toolbar.append(panel.wrapper);
  content.append(heading, toolbar);

  const loading = loadingState('Carregando registros...');
  content.append(loading);
  try {
    const records = await repository.list(dataset);
    if (!content.isConnected || !isCurrentPage()) return [];
    const tableHost = element('div', 'table-host');
    if (dataset.id === 'demandas') {
      if (permissions.canBulkEdit) {
        const button = actionButton('Alterar em massa', 'bulk-edit-demands', 'button button-secondary');
        const status = element('span', 'muted');
        status.setAttribute('aria-live', 'polite');
        const selection = {
          ids: new Set(),
          update() {
            button.disabled = selection.ids.size === 0;
            status.textContent = `${selection.ids.size} iniciativa(s) selecionada(s)`;
          }
        };
        selection.update();
        bulkSelections.set(tableHost, selection);
        toolbar.append(button, status);
      }
      const filters = dataset.fields.map(({ key, label }) => [key, label]);
      const selections = Object.fromEntries(filters.map(([key]) => [key, new Set()]));
      recordFilters.set(tableHost, selections);
      const grid = element('div', 'dashboard-filter-grid');
      grid.dataset.view = 'restricted';
      const update = () => {
        panel.setCount(Object.values(selections).filter((values) => values.size).length
          + (inactiveToggle.checked ? 1 : 0));
        renderFilteredRecords(tableHost, dataset, records, search.value, inactiveToggle.checked, permissions.canEditRecord);
      };
      for (const [key, label] of filters) {
        grid.append(filterControl(key, filterOptions(records, key), label, selections[key], update));
      }
      panel.content.prepend(grid);
      inactiveToggle.addEventListener('change', () => panel.setCount(
        Object.values(selections).filter((values) => values.size).length + (inactiveToggle.checked ? 1 : 0)
      ));
      const clear = element('button', 'button button-secondary', 'Limpar filtros');
      clear.type = 'button';
      clear.addEventListener('click', () => {
        Object.values(selections).forEach((values) => values.clear());
        for (const checkbox of grid.querySelectorAll('input[type="checkbox"]')) checkbox.checked = false;
        for (const input of grid.querySelectorAll('input[type="search"]')) {
          input.value = '';
          input.dispatchEvent(new Event('input'));
        }
        for (const summary of grid.querySelectorAll('summary')) {
          summary.textContent = 'Todos';
          const label = summary.closest('.dashboard-filter').querySelector('.filter-label').textContent;
          summary.setAttribute('aria-label', `Filtrar por ${label}: todos`);
        }
        inactiveToggle.checked = false;
        search.value = '';
        searchControl.updateLabel();
        update();
      });
      toolbar.append(clear);
    }
    renderFilteredRecords(tableHost, dataset, records, '', false, permissions.canEditRecord);
    loading.remove();
    content.append(tableHost);
    return records;
  } catch (error) {
    loading.textContent = `Não foi possível carregar os registros: ${error.message}`;
    loading.className = 'form-error';
    return [];
  }
}

export function openDemandHistory(root, dataset, record, events) {
  const dialog = element('dialog', 'record-dialog');
  const heading = element('div', 'dialog-heading');
  heading.append(
    element('h2', '', `Histórico da iniciativa ${record.id}`),
    actionButton('Fechar', 'close-dialog', 'button button-quiet')
  );
  const list = element('div', 'history-list');
  const display = (key, value) => {
    if (value === null || value === undefined || value === '') return 'Não informado';
    const field = dataset.fields.find((item) => item.key === key);
    if (typeof value === 'object') return JSON.stringify(value);
    return field ? fieldDisplay(field, { campos: { [key]: value } }) : String(value);
  };
  for (const event of events) {
    const item = element('section', 'history-entry');
    const date = event.createdAt?.toDate ? event.createdAt.toDate().toLocaleString('pt-BR') : 'Data indisponível';
    const actor = event.detalhes?.usuarioNome
      ? `${event.detalhes.usuarioNome} (${event.usuarioId})` : event.usuarioId;
    item.append(element('h3', '', `${event.acao} · ${date}`), element('p', 'muted', `Usuário: ${actor}`));
    const changes = event.detalhes?.alteracoes;
    if (changes && typeof changes === 'object' && Object.keys(changes).length) {
      const entries = element('ul', 'history-changes');
      for (const [key, change] of Object.entries(changes)) {
        const label = dataset.fields.find((field) => field.key === key)?.label ?? key;
        entries.append(element('li', '', `${label}: ${display(key, change.anterior)} → ${display(key, change.novo)}`));
      }
      item.append(entries);
    } else if (Object.hasOwn(event.detalhes ?? {}, 'ativoAnterior')) {
      const active = event.detalhes.ativoNovo ?? (event.acao === 'RESTAURAR');
      item.append(element('p', '', `Situação: ${event.detalhes.ativoAnterior === false ? 'Inativo' : 'Ativo'} → ${active ? 'Ativo' : 'Inativo'}`));
    } else {
      item.append(element('p', 'muted', 'Detalhes dos campos não disponíveis para este evento.'));
    }
    list.append(item);
  }
  if (!events.length) list.append(element('p', 'muted', 'Nenhum evento de histórico encontrado.'));
  dialog.append(heading, list);
  root.append(dialog);
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      dialog.close();
    }
  });
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
}

export function openBulkDemandDialog(root, dataset, records, { units, budgetOptions }) {
  const dialog = element('dialog', 'record-dialog');
  const form = element('form', 'bulk-demand-form');
  form.dataset.recordIds = JSON.stringify(records.map((record) => record.id));
  const heading = element('div', 'dialog-heading');
  heading.append(element('h2', '', 'Alterar iniciativas em massa'),
    actionButton('Fechar', 'close-dialog', 'button button-quiet'));
  const summary = element('p', 'muted', `${records.length} iniciativa(s) selecionada(s), inclusive fora da página ou dos filtros atuais.`);
  const fieldLabel = element('label', 'field-label', 'Campo a alterar');
  const fieldSelect = element('select', 'field-input');
  fieldSelect.name = 'field';
  fieldSelect.required = true;
  fieldSelect.append(new Option('Selecione...', ''));
  for (const field of dataset.fields) fieldSelect.append(new Option(field.label, field.key));
  fieldLabel.append(fieldSelect);
  const valueHost = element('div');
  fieldSelect.addEventListener('change', () => {
    const field = dataset.fields.find((item) => item.key === fieldSelect.value);
    if (!field) {
      valueHost.replaceChildren();
      return;
    }
    let control;
    if (field.type === 'checkbox') {
      control = element('label', 'field-label', 'Novo valor');
      const select = element('select', 'field-input');
      select.name = 'value';
      select.required = true;
      select.append(new Option('Selecione...', ''), new Option('Sim', 'true'), new Option('Não', 'false'));
      control.append(select);
    } else {
      const inputField = ['contract', 'contractItem'].includes(field.type)
        ? { ...field, type: 'text', label: 'Novo valor' }
        : { ...field, label: 'Novo valor' };
      control = createFieldControl(inputField, '', null, budgetOptions, null, { units });
      control.querySelector('input, select, textarea').name = 'value';
    }
    valueHost.replaceChildren(control);
  });
  const note = element('p', 'muted',
    'Um campo será alterado por vez. Valores vazios limpam campos opcionais. Contratos e itens devem estar cadastrados; dependências inválidas serão informadas por iniciativa.');
  const output = element('div', 'bulk-results');
  output.dataset.bulkResults = '';
  output.setAttribute('role', 'status');
  const footer = element('div', 'dialog-actions');
  const submit = element('button', 'button button-primary', 'Aplicar alteração');
  submit.type = 'submit';
  footer.append(actionButton('Fechar', 'close-dialog', 'button button-secondary'), submit);
  form.append(heading, summary, fieldLabel, valueHost, note, output, footer);
  dialog.append(form);
  root.append(dialog);
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (form.dataset.busy !== 'true') dialog.close();
    }
  });
  dialog.addEventListener('cancel', (event) => {
    if (form.dataset.busy === 'true') event.preventDefault();
  });
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
}

export function bulkDemandValues(form, dataset) {
  const data = new FormData(form);
  const field = dataset.fields.find((item) => item.key === data.get('field'));
  if (!field) throw new Error('Selecione um campo válido.');
  const input = String(data.get('value') ?? '').trim();
  if (field.type === 'checkbox') {
    if (!['true', 'false'].includes(input)) throw new Error('Selecione Sim ou Não.');
    return { key: field.key, value: input === 'true' };
  }
  if (field.required && !input) throw new Error(`Informe o campo "${field.label}".`);
  if (field.type === 'money') return { key: field.key, value: parseMoneyToCents(input) };
  if (field.type === 'number') {
    const value = input ? Number(input) : null;
    if (value !== null && !Number.isFinite(value)) throw new Error('Informe um número válido.');
    return { key: field.key, value };
  }
  return { key: field.key, value: input };
}

function createFieldControl(
  field,
  value = '',
  allowedUnits = null,
  budgetOptions = [],
  catalog = null,
  lookups = {}
) {
  if (field.key === 'statusOrcamento') value = formatFieldValue(field, value);
  const label = element('label', 'field-label', field.label);
  let input;
  const listOptions = field.type === 'unit'
    ? allowedUnits ?? lookups.units
    : field.lookup
      ? lookups[field.key]
      : null;
  if (listOptions) {
    input = element('select', 'field-input');
    input.append(new Option('Selecione...', ''));
    const known = listOptions.includes(value) || !value ? listOptions : [...listOptions, value];
    for (const option of known) input.append(new Option(option, option));
    if (field.lookup) input.append(new Option('Outro (digitar novo)…', NEW_OPTION));
    input.value = value ?? '';
  } else if (field.type === 'checkbox') {
    input = element('input');
    input.type = 'checkbox';
    input.checked = value === true;
  } else if (field.type === 'contractRef') {
    input = element('select', 'field-input');
    input.append(new Option('Selecione...', ''));
    for (const contract of catalog?.contracts ?? []) input.append(new Option(contract.name, contract.id));
    input.value = value ?? '';
    input.required = true;
  } else if (field.type === 'contract' || field.type === 'contractItem') {
    input = element('select', 'field-input');
    if (field.type === 'contract') {
      const names = catalog?.contractNames ?? [];
      input.append(new Option('Selecione...', ''), new Option(NOT_APPLICABLE, NOT_APPLICABLE));
      for (const name of names) if (name !== NOT_APPLICABLE) input.append(new Option(name, name));
      if (value && value !== NOT_APPLICABLE && !names.includes(value)) input.append(new Option(value, value));
      input.append(new Option('Cadastrar novo contrato…', NEW_OPTION));
      input.value = value ?? '';
    }
  } else if (field.type === 'select' || field.type === 'budget') {
    input = element('select', 'field-input');
    const options = field.type === 'budget' ? budgetOptions : field.options;
    input.append(new Option(field.type === 'budget' ? 'Sem recurso vinculado' : 'Selecione...', ''));
    for (const [optionValue, labelText] of options) {
      input.append(new Option(labelText, optionValue));
    }
    input.value = value ?? '';
  } else {
    input = field.type === 'textarea' ? element('textarea', 'field-input') : element('input', 'field-input');
    if (field.type !== 'textarea') {
      input.type = field.type === 'money' || field.type === 'unit' ? 'text' : field.type;
    }
    input.autocomplete = 'off';
    if (field.type === 'money') {
      input.inputMode = 'decimal';
      input.placeholder = 'Ex.: 1.234,56';
      input.value = value === null || value === '' ? '' : formatFieldValue(field, value);
    } else {
      input.value = value ?? '';
    }
  }
  input.name = field.key;
  if (field.required) input.required = true;
  if (field.type === 'checkbox') label.classList.add('checkbox-field-label');
  label.append(input);
  return label;
}

function setupContractFields(form, record, catalog) {
  const contractSelect = form.elements.namedItem('contratacao');
  const itemSelect = form.elements.namedItem('itemContrato');
  if (!contractSelect || !itemSelect) return;
  const newControl = (text, name) => {
    const label = element('label', 'field-label', text);
    const input = element('input', 'field-input');
    input.name = name;
    input.autocomplete = 'off';
    label.append(input);
    return label;
  };
  const newContract = newControl('Identificação do novo contrato (nº, ano, fornecedor)', 'contratacaoNovo');
  const newItem = newControl('Descrição do novo item do contrato', 'itemContratoNovo');
  contractSelect.closest('label').after(newContract);
  itemSelect.closest('label').after(newItem);

  const fillItems = (selected) => {
    const items = catalog.itemsByContract[contractSelect.value] ?? [];
    itemSelect.replaceChildren(new Option('Selecione...', ''));
    for (const item of items) itemSelect.append(new Option(item, item));
    if (selected && !items.includes(selected)) itemSelect.append(new Option(selected, selected));
    itemSelect.append(new Option('Cadastrar novo item…', NEW_OPTION));
    itemSelect.value = selected ?? '';
  };
  const sync = () => {
    const needsContract = contractSelect.value === NEW_OPTION;
    const needsItem = itemSelect.value === NEW_OPTION;
    newContract.hidden = !needsContract;
    newItem.hidden = !needsItem;
    newContract.querySelector('input').required = needsContract;
    newItem.querySelector('input').required = needsItem;
  };
  contractSelect.addEventListener('change', () => {
    fillItems('');
    sync();
  });
  itemSelect.addEventListener('change', sync);
  fillItems(record?.campos?.itemContrato ?? '');
  sync();
}

function setupUserOrganization(form, records, current) {
  const active = records.filter((record) => record.ativo !== false && record.campos?.sigla);
  const orgao = form.elements.namedItem('orgaoOrigem');
  const unidade = form.elements.namedItem('unidadeOrcamentaria');
  const area = form.elements.namedItem('areaLotacao');
  const level = element('span', 'muted');
  level.setAttribute('aria-live', 'polite');
  area.closest('label').append(level);
  const updateLevel = () => {
    const match = active.find((record) => record.campos.orgaoOrigem === orgao.value
      && record.campos.unidadeOrcamentaria === unidade.value && record.campos.sigla === area.value);
    level.textContent = match ? `Nível da área: ${match.campos.nivel}` : '';
  };
  const unique = (values) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const fill = (control, options, value) => {
    control.replaceChildren(new Option('Selecione...', ''));
    for (const option of options) control.append(new Option(option, option));
    if (value && !options.includes(value)) control.append(new Option(`${value} (não disponível)`, value));
    control.value = value || '';
    control.required = true;
  };
  const update = (selectedOrg, selectedUnit, selectedArea) => {
    fill(orgao, unique(active.map((record) => record.campos.orgaoOrigem)), selectedOrg);
    const byOrg = active.filter((record) => record.campos.orgaoOrigem === orgao.value);
    fill(unidade, unique(byOrg.map((record) => record.campos.unidadeOrcamentaria)), selectedUnit);
    const byUnit = byOrg.filter((record) => record.campos.unidadeOrcamentaria === unidade.value);
    fill(area, unique(byUnit.map((record) => record.campos.sigla)), selectedArea);
    updateLevel();
  };
  orgao.addEventListener('change', () => update(orgao.value, '', ''));
  unidade.addEventListener('change', () => update(orgao.value, unidade.value, ''));
  area.addEventListener('change', updateLevel);
  update(current?.orgaoOrigem, current?.unidadeOrcamentaria, current?.areaLotacao);
}

export function openRecordDialog(
  root,
  dataset,
  record = null,
  { allowedUnits = null, budgetOptions = [], readOnlyKeys = [], contractCatalog = null, lookups = {} } = {}
) {
  const dialog = element('dialog', 'record-dialog');
  const form = element('form', 'record-form');
  form.dataset.dataset = dataset.id;
  form.dataset.record = record?.id || '';
  const header = element('div', 'dialog-heading');
  header.append(
    element('h2', '', record ? 'Editar cadastro' : 'Novo cadastro'),
    actionButton('Fechar', 'close-dialog', 'button button-quiet')
  );
  const fields = element('div', 'form-grid');
  for (const field of dataset.fields) {
    const control = createFieldControl(
      field,
      record?.campos?.[field.key],
      allowedUnits,
      budgetOptions,
      contractCatalog,
      lookups
    );
    fields.append(control);
    if (dataset.id === 'usuarios' && ['orgaoOrigem', 'unidadeOrcamentaria', 'areaLotacao'].includes(field.key)) {
      const input = control.querySelector('input');
      const select = element('select', 'field-input');
      select.name = input.name;
      input.replaceWith(select);
    }
    if (field.lookup && lookups[field.key]) {
      const typed = element('label', 'field-label', `${field.label} (novo valor)`);
      const typedInput = element('input', 'field-input');
      typedInput.name = `${field.key}Novo`;
      typedInput.autocomplete = 'off';
      typed.append(typedInput);
      typed.hidden = true;
      typed.dataset.newFor = field.key;
      fields.append(typed);
    }
  }
  const error = element('p', 'form-error');
  error.dataset.formError = '';
  const footer = element('div', 'dialog-actions');
  footer.append(
    actionButton('Cancelar', 'close-dialog', 'button button-secondary'),
    element('button', 'button button-primary', 'Salvar')
  );
  footer.lastElementChild.type = 'submit';
  form.append(header, fields, error, footer);
  if (dataset.id === 'usuarios') setupUserOrganization(form, lookups.unitRecords ?? [], record?.campos);
  if (dataset.id === 'demandas' && contractCatalog) setupContractFields(form, record, contractCatalog);
  for (const key of readOnlyKeys) {
    const control = form.elements.namedItem(key);
    if (control) control.disabled = true;
  }
  const updateConditionalFields = () => {
    for (const typed of form.querySelectorAll('[data-new-for]')) {
      const isNew = form.elements.namedItem(typed.dataset.newFor)?.value === NEW_OPTION;
      typed.hidden = !isNew;
      typed.querySelector('input').required = isNew;
    }
    const legal = form.elements.namedItem('exigenciaLegal');
    const urgent = form.elements.namedItem('urgente');
    const normLabel = form.elements.namedItem('normaLegal')?.closest('label');
    const deadlineLabel = form.elements.namedItem('prazoUrgencia')?.closest('label');
    const reasonLabel = form.elements.namedItem('justificativaUrgencia')?.closest('label');
    if (normLabel) normLabel.hidden = !legal?.checked;
    if (deadlineLabel) deadlineLabel.hidden = !urgent?.checked;
    if (reasonLabel) reasonLabel.hidden = !urgent?.checked;
    const normInput = form.elements.namedItem('normaLegal');
    const deadlineInput = form.elements.namedItem('prazoUrgencia');
    const reasonInput = form.elements.namedItem('justificativaUrgencia');
    if (normInput) normInput.required = Boolean(legal?.checked);
    if (deadlineInput) deadlineInput.required = Boolean(urgent?.checked);
    if (reasonInput) reasonInput.required = Boolean(urgent?.checked);
    const linkType = form.elements.namedItem('vinculoOrcamentario')?.value;
    for (const [type, [key]] of Object.entries(BUDGET_LINK_IDENTIFIERS)) {
      const identifierInput = form.elements.namedItem(key);
      if (identifierInput) identifierInput.required = linkType === type;
    }
  };
  form.addEventListener('change', updateConditionalFields);
  updateConditionalFields();
  dialog.append(form);
  root.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
}

export function valuesFromForm(form, dataset) {
  const data = new FormData(form);
  const fields = {};
  const legalRequired = data.has('exigenciaLegal');
  const urgent = data.has('urgente');
  for (const field of dataset.fields) {
    if (field.type === 'checkbox') {
      fields[field.key] = data.has(field.key);
      continue;
    }
    if (field.key === 'normaLegal' && !legalRequired) {
      fields[field.key] = '';
      continue;
    }
    if (['prazoUrgencia', 'justificativaUrgencia'].includes(field.key) && !urgent) {
      fields[field.key] = '';
      continue;
    }
    let value = String(data.get(field.key) ?? '').trim();
    if (field.lookup && value === NEW_OPTION) {
      value = String(data.get(`${field.key}Novo`) ?? '').trim();
      if (!value) throw new Error(`Informe o novo valor de "${field.label}".`);
    }
    if (field.type === 'money') fields[field.key] = parseMoneyToCents(value);
    else if (field.type === 'number') fields[field.key] = value ? Number(value) : null;
    else fields[field.key] = value;
  }
  if (dataset.id === 'demandas') {
    if (!['DESPESA_CONTINUADA', 'PROJETO'].includes(fields.tipoDespesa)) {
      throw new Error('Selecione o Tipo de Iniciativa: Despesa continuada ou Projeto.');
    }
    for (const [key, newKey] of [['contratacao', 'contratacaoNovo'], ['itemContrato', 'itemContratoNovo']]) {
      if (data.get(key) !== NEW_OPTION) continue;
      const typed = String(data.get(newKey) ?? '').trim();
      if (!typed) throw new Error('Informe a identificação do novo contrato ou item.');
      fields[key] = typed;
    }
  }
  return fields;
}
