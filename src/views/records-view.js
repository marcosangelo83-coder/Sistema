import { actionButton, element, loadingState, updateNotice } from '../components/dom.js';
import { createCompactSearch, createFilterPanel, createTableController } from '../components/table-controls.js';
import { formatFieldValue } from '../config/datasets.js';
import { BUDGET_LINK_IDENTIFIERS } from '../services/budget-link.js';
import { NEW_OPTION, NOT_APPLICABLE } from '../services/contract-catalog.js';
import { parseMoneyToCents } from '../utils/money.js';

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

function renderTable(dataset, records, canEditRecord, state) {
  const canEditAny = records.some(canEditRecord);
  const hasIdColumn = dataset.id === 'demandas';
  const wrapper = element('div', 'table-scroll');
  const table = element('table', 'data-table');
  const head = element('thead');
  const headingRow = element('tr');
  if (hasIdColumn) headingRow.append(element('th', '', 'ID'));
  for (const field of dataset.fields) headingRow.append(element('th', '', field.label));
  headingRow.append(element('th', '', 'Situação'));
  if (canEditAny) headingRow.append(element('th', '', 'Ações'));
  head.append(headingRow);

  const body = element('tbody');
  table.append(head, body);
  const sorters = [
    ...(hasIdColumn ? [(record) => record.id] : []),
    ...dataset.fields.map((field) => (record) =>
      field.type === 'money' || field.type === 'number'
        ? record.campos?.[field.key] ?? null
        : fieldDisplay(field, record)),
    (record) => record.ativo === false ? 'Inativo' : 'Ativo',
    ...(canEditAny ? [null] : [])
  ];
  const pagination = createTableController({
    table, title: dataset.label, state, sorters,
    emptyMessage: 'Nenhum registro encontrado.',
    renderRow: (record) => {
      const row = element('tr');
      if (hasIdColumn) row.append(element('td', 'record-id', record.id));
      for (const field of dataset.fields) {
        const cell = element('td', field.type === 'money' ? 'numeric-cell' : '', fieldDisplay(field, record));
        row.append(cell);
      }
      row.append(element('td', '', record.ativo === false ? 'Inativo' : 'Ativo'));
      if (canEditAny) {
        const actions = element('td', 'row-actions');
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
        row.append(actions);
      }
      return row;
    }
  });
  pagination.setItems(records);
  wrapper.append(table);
  const container = element('div', 'table-container');
  container.append(wrapper, pagination.controls);
  return container;
}

export function renderFilteredRecords(host, dataset, records, query, includeInactive, canEditRecord) {
  const needle = query.trim().toLocaleLowerCase('pt-BR');
  const filtered = records.filter((record) => {
    if (!includeInactive && record.ativo === false) return false;
    if (!needle) return true;
    return dataset.fields.some((field) =>
      String(record.campos?.[field.key] ?? '').toLocaleLowerCase('pt-BR').includes(needle)
    );
  });
  const state = tableStates.get(host) ?? {};
  state.page = 0;
  tableStates.set(host, state);
  host.replaceChildren(renderTable(dataset, filtered, canEditRecord, state));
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
  inactiveToggle.addEventListener('change', () => panel.setCount(inactiveToggle.checked ? 1 : 0));
  toolbar.append(panel.wrapper);
  content.append(heading, toolbar);

  const loading = loadingState('Carregando registros...');
  content.append(loading);
  try {
    const records = await repository.list(dataset);
    if (!content.isConnected || !isCurrentPage()) return [];
    const tableHost = element('div', 'table-host');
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
