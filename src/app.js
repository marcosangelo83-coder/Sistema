import './styles/main.css';
import { createFirebaseServices } from './config/firebase.js';
import { formatFieldValue, getDataset } from './config/datasets.js';
import {
  completeFirstPasswordChange,
  createAuthAccount,
  getActiveProfile,
  requestPasswordReset,
  signIn,
  signOutUser,
  validateNewPassword,
  watchSession
} from './services/auth-service.js';
import { createRecordsRepository, processBulkDemandUpdates } from './services/records-repository.js';
import { createFinancialBudgetService } from './services/financial-budget.js';
import { createAccessProfilesService } from './services/access-profiles.js';
import { validateBudgetLink } from './services/budget-link.js';
import { buildLookups, unitSiglas } from './services/lookups.js';
import {
  buildContractCatalog,
  contractItemPayload,
  contractPayload,
  findMissingRegistry
} from './services/contract-catalog.js';
import {
  BUDGET_FIELD_KEYS,
  allowedUnitNames,
  canCreateDemand,
  canManageBudget,
  canManageDemand,
  isAdministrator
} from './services/demand-permissions.js';
import { actionButton, element, updateNotice } from './components/dom.js';
import { renderLogin, renderPasswordChange, renderSetup } from './views/auth-view.js';
import { renderDashboard } from './views/dashboard-view.js';
import { renderImportPage } from './views/import-view.js';
import { listPublicDemands } from './services/public-demands.js';
import { publicDashboardRecords } from './services/public-demand-projection.js';
import { renderPublicConsultation } from './views/public-view.js';
import {
  budgetLabel,
  bulkDemandValues,
  openBulkDemandDialog,
  openDemandHistory,
  openRecordDialog,
  selectedDemandIds,
  setContractLabels,
  renderDatasetPage,
  renderFilteredRecords,
  setBudgetLabels,
  valuesFromForm
} from './views/records-view.js';
import {
  openProfileDialog,
  profileValuesFromForm,
  renderProfilesPage
} from './views/profiles-view.js';
import { renderShell } from './views/shell-view.js';
import {
  budgetFormValues,
  openBudgetDialog,
  renderBudgetPage
} from './views/budget-view.js';

const root = document.querySelector('#app');
const state = {
  auth: null,
  db: null,
  firebaseConfig: null,
  repository: null,
  financialBudget: null,
  financialData: null,
  accessProfiles: null,
  profileRecords: [],
  budgetRecords: [],
  contractRecords: [],
  contractCatalog: null,
  user: null,
  profile: null,
  page: 'dashboard',
  records: [],
  preview: [],
  message: ''
};
let publicRenderVersion = 0;
const spreadsheetPreview = import.meta.env.DEV
  && new URLSearchParams(window.location.search).get('previa') === 'planilha';
const spreadsheetPreviewNotice = 'Prévia local da planilha demandas.xlsx. Os valores podem diferir do Firebase e nenhuma alteração é gravada.';

function showNotice(message, kind = 'info') {
  state.message = message;
  updateNotice(root, message, kind);
}

/** Renderiza a página atual; as views verificam navegação durante leituras assíncronas. */
async function renderPage() {
  if (!state.user || !state.profile) return;
  const content = root.querySelector('#page-content');
  if (!content) return;

  if (state.page === 'dashboard') {
    await renderDashboard(
      content,
      state.repository,
      state.profile,
      state.message,
      () => state.page === 'dashboard'
    );
    return;
  }
  if (state.page === 'importacao') {
    renderImportPage(content, state.preview, state.profile, state.message);
    return;
  }
  if (state.page === 'perfis') {
    if (!isAdministrator(state.profile)) return;
    state.profileRecords = await renderProfilesPage(
      content,
      state.accessProfiles,
      state.message,
      () => state.page === 'perfis'
    );
    return;
  }
  if (state.page === 'gestao-orcamentaria') {
    if (!canManageBudget(state.profile)) return;
    state.financialData = null;
    try {
      const [demands, units] = await Promise.all([
        state.repository.list(getDataset('demandas')),
        isAdministrator(state.profile) ? state.repository.list(getDataset('unidades')) : []
      ]);
      const financialData = await renderBudgetPage(
        content,
        state.financialBudget,
        state.profile,
        demands,
        units,
        state.message,
        () => state.page === 'gestao-orcamentaria'
      );
      if (state.page === 'gestao-orcamentaria' && financialData) {
        state.financialData = { ...financialData, demands, units };
      }
    } catch (error) {
      const notice = content.querySelector('[data-notice]');
      content.replaceChildren(notice);
      showNotice(`Não foi possível carregar os dados do módulo orçamentário: ${error.message}`, 'error');
    }
    return;
  }

  const dataset = getDataset(state.page);
  if (!dataset) return;
  if (dataset.id === 'demandas') {
    try {
      const currentProfile = await getActiveProfile(state.db, state.user);
      if (!currentProfile) throw new Error('O perfil de acesso não está ativo.');
      state.profile = currentProfile;
    } catch (error) {
      showNotice(`Não foi possível atualizar o perfil de acesso: ${error.message}`, 'error');
      return;
    }
    if (canManageBudget(state.profile)) await loadBudgetRecords();
    else state.budgetRecords = [];
  }
  const inContracts = ['contratos', 'itensContrato'].includes(dataset.id);
  if (inContracts) {
    await loadContractCatalog();
    setContractLabels(state.contractRecords);
  }
  const permissions = {
    canCreate: isAdministrator(state.profile)
      || (dataset.id === 'demandas' && canCreateDemand(state.profile)),
    canEditRecord: (record) => isAdministrator(state.profile)
      || (dataset.id === 'demandas' && canManageDemand(state.profile, record)),
    canBulkEdit: dataset.id === 'demandas' && isAdministrator(state.profile),
    allowedUnits: isAdministrator(state.profile) ? null : allowedUnitNames(state.profile)
  };
  const records = await renderDatasetPage(
    content,
    dataset,
    state.repository,
    state.profile,
    state.message,
    () => state.page === dataset.id,
    permissions
  );
  if (state.page === dataset.id) state.records = records;
  if (inContracts && state.page === dataset.id) {
    const tabs = element('div', 'toolbar');
    for (const id of ['contratos', 'itensContrato']) {
      const tab = actionButton(
        getDataset(id).label,
        'navigate',
        `button ${id === dataset.id ? 'button-primary' : 'button-secondary'}`
      );
      tab.dataset.page = id;
      tabs.append(tab);
    }
    content.querySelector('.page-heading')?.before(tabs);
  }
}

/** Lista as siglas das unidades cadastradas para os campos de seleção de unidade. */
async function loadUnitSiglas() {
  try {
    return unitSiglas(await state.repository.list(getDataset('unidades')));
  } catch {
    return [];
  }
}

/** Carrega contratos e itens cadastrados para os seletores da demanda. */
async function loadContractCatalog() {
  try {
    const [contracts, items] = await Promise.all([
      state.repository.list(getDataset('contratos')),
      state.repository.list(getDataset('itensContrato'))
    ]);
    state.contractRecords = contracts;
    state.contractCatalog = buildContractCatalog(contracts, items);
  } catch {
    state.contractRecords = [];
    state.contractCatalog = buildContractCatalog();
  }
}

/** Cadastra contrato e item informados na demanda que ainda não constam do cadastro. */
async function registerMissingContracts(values) {
  const missing = findMissingRegistry(values, state.contractCatalog ?? buildContractCatalog());
  if (!missing.contract && !missing.item) return;
  const contractsDataset = getDataset('contratos');
  let contractId = state.contractCatalog?.contracts.find((item) => item.name === values.contratacao)?.id;
  if (missing.contract) {
    contractId = await state.repository.save(
      contractsDataset,
      contractPayload(missing.contract, values.unidade),
      state.user.uid
    );
  }
  if (missing.item && contractId) {
    await state.repository.save(
      getDataset('itensContrato'),
      contractItemPayload(contractId, missing.item),
      state.user.uid
    );
  }
}

/** Carrega os orçamentos para vínculo; perfis sem leitura apenas não veem a lista. */
async function loadBudgetRecords() {
  try {
    const records = await state.repository.list(getDataset('orcamentos'));
    state.budgetRecords = records.filter((record) => record.ativo !== false);
  } catch {
    state.budgetRecords = [];
  }
  setBudgetLabels(state.budgetRecords);
}

function renderAuthenticatedApp() {
  publicRenderVersion += 1;
  const content = renderShell(root, state.user, state.profile, state.page);
  if (content) void renderPage();
}

async function renderPublicApp() {
  const version = ++publicRenderVersion;
  const page = state.page;
  const content = renderShell(root, null, null, page);
  if (spreadsheetPreview) updateNotice(content, spreadsheetPreviewNotice);
  if (page === 'orcamento-restrito') {
    const heading = element('div', 'page-heading');
    heading.append(
      element('p', 'eyebrow', 'Orçamento'),
      element('h1', '', 'Consulta de orçamento'),
      element('p', 'muted', 'Os dados orçamentários estão disponíveis apenas para perfis autorizados. Use o menu Acesso restrito para entrar.')
    );
    content.append(heading);
    return;
  }
  const loading = element('p', 'muted', 'Carregando dados públicos...');
  content.append(loading);
  try {
    let records;
    if (import.meta.env.DEV && spreadsheetPreview) {
      const { listPublicSpreadsheetPreview } = await import('./services/public-spreadsheet-preview.js');
      records = await listPublicSpreadsheetPreview();
    } else {
      records = await listPublicDemands(state.db);
    }
    if (version !== publicRenderVersion || !content.isConnected) return;
    loading.remove();
    if (page === 'demandas') {
      renderPublicConsultation(content, records);
      return;
    }
    const publicRepository = {
      list: async () => publicDashboardRecords(records)
    };
    await renderDashboard(
      content,
      publicRepository,
      { perfil: 'PUBLICO' },
      spreadsheetPreview ? spreadsheetPreviewNotice : '',
      () => version === publicRenderVersion
    );
  } catch (error) {
    if (version !== publicRenderVersion || !content.isConnected) return;
    loading.className = 'form-error';
    loading.textContent = `Não foi possível carregar os dados públicos: ${error.message}`;
  }
}

function renderRecords() {
  const dataset = getDataset(state.page);
  const host = root.querySelector('.table-host');
  if (!dataset || !host) return;
  const query = root.querySelector('[data-action="search-records"]')?.value || '';
  const includeInactive = root.querySelector('[data-action="show-inactive"]')?.checked || false;
  renderFilteredRecords(
    host,
    dataset,
    state.records,
    query,
    includeInactive,
    (record) => isAdministrator(state.profile)
      || (dataset.id === 'demandas' && canManageDemand(state.profile, record))
  );
}

async function selectWorkbooks(input) {
  try {
    const { parseWorkbookFiles } = await import('./services/spreadsheet-importer.js');
    const parsed = await parseWorkbookFiles(Array.from(input.files || []));
    const units = parsed.find((item) => item.dataset.id === 'unidades');
    if (units) units.unitPlan = await state.repository.previewUnitSync(units.records);
    state.preview = parsed;
    state.page = 'importacao';
    state.message = 'Prévia pronta. Revise as contagens antes de importar.';
    renderAuthenticatedApp();
  } catch (error) {
    showNotice(error.message, 'error');
  } finally {
    input.value = '';
  }
}

async function runImport() {
  if (state.profile?.perfil !== 'ADMINISTRADOR') {
    showNotice('Apenas ADMINISTRADOR pode importar planilhas.', 'error');
    return;
  }
  try {
    const unitItem = state.preview.find((item) => item.dataset.id === 'unidades');
    if (unitItem && !window.confirm(
      `Atualizar unidades: ${unitItem.unitPlan.inserted} inclusão(ões), ${unitItem.unitPlan.updated} atualização(ões) e ${unitItem.unitPlan.scopeUpdates.length} perfil(is) afetado(s)? Os limites financeiros existentes devem ser revisados.`
    )) return;
    const results = [];
    if (unitItem) results.push(await state.repository.synchronizeUnits(unitItem.dataset, unitItem.unitPlan, state.user.uid));
    for (const item of state.preview.filter((entry) => entry.dataset.id !== 'unidades')) {
      results.push(await state.repository.importNewRecords(item.dataset, item.records, state.user.uid));
    }
    const inserted = results.reduce((sum, result) => sum + result.imported, 0);
    const skipped = results.reduce((sum, result) => sum + result.skipped, 0);
    const updated = results.reduce((sum, result) => sum + (result.updated ?? 0), 0);
    state.preview = [];
    state.page = 'dashboard';
    state.message = `Importação concluída: ${inserted} novos registros; ${updated} unidades atualizadas; ${skipped} existentes ignorados. Revise os limites financeiros após alterações na hierarquia.`;
    renderAuthenticatedApp();
  } catch (error) {
    showNotice(`A importação foi interrompida: ${error.message}`, 'error');
  }
}

async function handleClick(event) {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const { action, dataset: datasetId, record: recordId, page } = button.dataset;

  if (action === 'navigate') {
    state.page = page;
    state.message = '';
    if (state.user && state.profile) renderAuthenticatedApp();
    else void renderPublicApp();
    return;
  }
  if (action === 'budget-new-limit') {
    if (!isAdministrator(state.profile)) return;
    try {
      const units = await state.repository.list(getDataset('unidades'));
      openBudgetDialog(root, action, null, { units });
    } catch (error) {
      showNotice(`Não foi possível carregar as unidades: ${error.message}`, 'error');
    }
    return;
  }
  if (action === 'budget-adjust') {
    if (!isAdministrator(state.profile)) return;
    const record = state.financialData?.limits.find((item) => item.id === button.dataset.limit);
    if (record) openBudgetDialog(root, action, record);
    return;
  }
  if (['budget-reserve', 'budget-convert', 'budget-commitment', 'budget-release'].includes(action)) {
    if (!canManageBudget(state.profile)) return;
    const data = state.financialData;
    if (!data) return;
    const record = action === 'budget-reserve'
      ? data.limits.find((item) => item.id === button.dataset.limit)
      : action === 'budget-convert' || action === 'budget-release'
        ? data.reservations.find((item) => item.id === button.dataset.reservation)
        : data.linkages.find((item) => item.id === button.dataset.linkage);
    if (record) openBudgetDialog(root, action, record, { limits: data.limits, demands: data.demands });
    return;
  }
  if (action === 'sign-out') {
    state.message = '';
    try {
      await signOutUser(state.auth);
      if (window.location.pathname === '/acesso-restrito') window.location.assign('/');
    } catch (error) {
      showNotice(`Não foi possível encerrar a sessão: ${error.message}`, 'error');
    }
    return;
  }
  if (action === 'forgot-password') {
    const form = button.closest('form');
    const output = form.querySelector('[role="alert"]');
    try {
      await requestPasswordReset(state.auth, form.elements.email.value);
      output.textContent = 'Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha.';
    } catch (error) {
      output.textContent = error.message;
    }
    return;
  }
  if (action === 'close-dialog') {
    button.closest('dialog')?.close();
    return;
  }
  if (action === 'demand-history') {
    const record = state.records.find((item) => item.id === recordId);
    if (state.page !== 'demandas' || !record) return;
    button.disabled = true;
    try {
      const events = await state.repository.listDemandHistory(record.id);
      if (state.page === 'demandas' && button.isConnected) {
        openDemandHistory(root, getDataset('demandas'), record, events);
      }
    } catch (error) {
      showNotice(`Não foi possível carregar o histórico: ${error.message}`, 'error');
    } finally {
      button.disabled = false;
    }
    return;
  }
  if (action === 'bulk-edit-demands') {
    if (state.page !== 'demandas' || !isAdministrator(state.profile)) return;
    const host = root.querySelector('.table-host');
    const ids = host ? selectedDemandIds(host) : [];
    const records = state.records.filter((record) => ids.includes(record.id));
    if (!ids.length || records.length !== ids.length) {
      showNotice('Selecione iniciativas válidas antes de alterar em massa.', 'error');
      return;
    }
    button.disabled = true;
    try {
      const profile = await getActiveProfile(state.db, state.user);
      if (!isAdministrator(profile)) throw new Error('A alteração em massa exige perfil de administrador ativo.');
      state.profile = profile;
      const units = unitSiglas(await state.repository.list(getDataset('unidades')));
      if (state.page !== 'demandas' || !button.isConnected) return;
      openBulkDemandDialog(root, getDataset('demandas'), records, {
        units,
        budgetOptions: state.budgetRecords.map((item) => [item.id, budgetLabel(item)])
      });
    } catch (error) {
      showNotice(`Não foi possível iniciar a alteração em massa: ${error.message}`, 'error');
    } finally {
      button.disabled = false;
    }
    return;
  }
  if (action === 'new-record' || action === 'edit-record') {
    const dataset = getDataset(datasetId);
    if (dataset.id === 'demandas') {
      try {
        const currentProfile = await getActiveProfile(state.db, state.user);
        if (!currentProfile) throw new Error('O perfil de acesso não está ativo.');
        state.profile = currentProfile;
      } catch (error) {
        showNotice(`Não foi possível atualizar o perfil de acesso: ${error.message}`, 'error');
        return;
      }
    }
    const record = action === 'edit-record'
      ? state.records.find((item) => item.id === recordId)
      : null;
    const allowed = dataset && (
      dataset.id === 'demandas'
        ? recordId
          ? canManageDemand(state.profile, record)
          : canCreateDemand(state.profile)
        : isAdministrator(state.profile)
    );
    if (!allowed || (action === 'edit-record' && !record)) {
      showNotice('Seu perfil não pode alterar esta iniciativa/unidade.', 'error');
      return;
    }
    if (['demandas', 'itensContrato'].includes(dataset.id)) await loadContractCatalog();
    let unitRecords = [];
    try {
      if (dataset.id === 'usuarios') unitRecords = await state.repository.list(getDataset('unidades'));
    } catch (error) {
      showNotice(`Não foi possível carregar as áreas: ${error.message}`, 'error');
      return;
    }
    const units = isAdministrator(state.profile) ? await loadUnitSiglas() : [];
    openRecordDialog(root, dataset, record, {
      lookups: { ...buildLookups(dataset, state.records, { budgetRecords: state.budgetRecords, units }), unitRecords },
      contractCatalog: ['demandas', 'itensContrato'].includes(dataset.id) ? state.contractCatalog : null,
      allowedUnits: isAdministrator(state.profile) ? null : allowedUnitNames(state.profile),
      budgetOptions: state.budgetRecords.map((item) => [item.id, budgetLabel(item)]),
      readOnlyKeys: dataset.id === 'demandas' && !canManageBudget(state.profile)
        ? BUDGET_FIELD_KEYS
        : dataset.id === 'unidades' ? ['unidadePai'] : []
    });
    return;
  }
  if (action === 'new-profile' || action === 'edit-profile') {
    if (!isAdministrator(state.profile)) return;
    try {
      const users = await state.repository.list(getDataset('usuarios'));
      openProfileDialog(
        root,
        action === 'edit-profile' ? state.profileRecords.find((item) => item.id === recordId) : null,
        users.filter((user) => user.ativo !== false)
      );
    } catch (error) {
      showNotice(`Não foi possível carregar os usuários: ${error.message}`, 'error');
    }
    return;
  }
  if (action === 'recalculate-scopes') {
    if (!isAdministrator(state.profile)) return;
    try {
      const units = await state.repository.list(getDataset('unidades'));
      const updated = await state.accessProfiles.recalculateScopes(units, state.user.uid);
      state.message = `Escopos recalculados: ${updated} perfil(is) atualizado(s).`;
      await renderPage();
    } catch (error) {
      showNotice(`Não foi possível recalcular os escopos: ${error.message}`, 'error');
    }
    return;
  }
  if (action === 'toggle-record') {
    const dataset = getDataset(datasetId);
    const record = state.records.find((item) => item.id === recordId);
    if (!dataset || !record) return;
    if (!(dataset.id === 'demandas'
      ? canManageDemand(state.profile, record)
      : isAdministrator(state.profile))) {
      showNotice('Seu perfil não pode alterar esta iniciativa/unidade.', 'error');
      return;
    }
    const activate = record.ativo === false;
    const prompt = !activate && dataset.id === 'usuarios' && record.campos?.perfilUid
      ? 'Desativar este usuário e suspender sua conta vinculada?'
      : activate ? 'Restaurar este cadastro?' : 'Desativar este cadastro?';
    if (!window.confirm(prompt)) return;
    try {
      if (dataset.id === 'unidades') {
        const units = await state.repository.list(dataset);
        const rows = units.filter((unit) => unit.id === record.id ? activate : unit.ativo !== false)
          .map((unit) => ({ fields: unit.campos }));
        const plan = await state.repository.previewUnitSync(rows, { id: record.id, active: activate });
        if (plan.scopeUpdates.length && !window.confirm(
          `Esta alteração atualiza ${plan.scopeUpdates.length} perfil(is). Confirma? Revise também os limites financeiros.`
        )) return;
        await state.repository.synchronizeUnits(dataset, plan, state.user.uid);
        state.message = 'Situação da área atualizada. Revise os limites financeiros.';
        await renderPage();
        return;
      }
      await state.repository.setActive(dataset, record, activate, state.user.uid, state.profile.nome ?? '');
      state.message = activate && dataset.id === 'usuarios' && record.campos?.perfilUid
        ? 'Cadastro restaurado. Reative o perfil de acesso separadamente, se necessário.'
        : activate ? 'Cadastro restaurado.' : 'Cadastro desativado.';
      await renderPage();
    } catch (error) {
      showNotice(`Não foi possível atualizar o cadastro: ${error.message}`, 'error');
    }
    return;
  }
  if (action === 'run-import') await runImport();
}

async function handleSubmit(event) {
  const form = event.target;
  if (form.matches('.bulk-demand-form')) {
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    const output = form.querySelector('[data-bulk-results]');
    const closeButtons = form.querySelectorAll('[data-action="close-dialog"]');
    const controls = form.querySelectorAll('input, select, textarea');
    const dialog = form.closest('dialog');
    output.replaceChildren();
    submit.disabled = true;
    closeButtons.forEach((button) => { button.disabled = true; });
    form.dataset.busy = 'true';
    let executed = false;
    try {
      const dataset = getDataset('demandas');
      const { key, value } = bulkDemandValues(form, dataset);
      controls.forEach((control) => { control.disabled = true; });
      const ids = JSON.parse(form.dataset.recordIds);
      if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) {
        throw new Error('A seleção de iniciativas é inválida.');
      }
      const records = ids.map((id) => state.records.find((record) => record.id === id));
      if (records.some((record) => !record)) throw new Error('A seleção mudou. Atualize a página.');
      const profile = await getActiveProfile(state.db, state.user);
      if (!isAdministrator(profile)) throw new Error('A alteração em massa exige perfil de administrador ativo.');
      state.profile = profile;
      const field = dataset.fields.find((item) => item.key === key);
      const displayedValue = value === '' || value === null ? '(vazio)'
        : field.type === 'select' ? field.options.find(([option]) => option === value)?.[1] ?? String(value)
          : formatFieldValue(field, value);
      if (!window.confirm(
        `Alterar "${field.label}" para "${displayedValue}" em ${records.length} iniciativa(s)? As alterações serão processadas individualmente.`
      )) return;
      const [contracts, items] = await Promise.all([
        state.repository.list(getDataset('contratos')),
        state.repository.list(getDataset('itensContrato'))
      ]);
      const catalog = buildContractCatalog(contracts, items);
      const results = element('ul', 'bulk-result-list');
      executed = true;
      const outcomes = await processBulkDemandUpdates(
        state.repository, dataset, records, key, value, state.user.uid, profile.nome ?? '', catalog
      );
      for (const outcome of outcomes) {
        const description = outcome.status === 'updated' ? 'alterada'
          : outcome.status === 'unchanged' ? 'sem alteração' : `falhou — ${outcome.error}`;
        results.append(element('li', '', `${outcome.id}: ${description}.`));
      }
      const updated = outcomes.filter((item) => item.status === 'updated').length;
      const unchanged = outcomes.filter((item) => item.status === 'unchanged').length;
      const failed = outcomes.filter((item) => item.status === 'failed').length;
      output.append(element('p', '', `Concluído: ${updated} alterada(s), ${unchanged} sem alteração e ${failed} falha(s).`), results);
      state.message = '';
      if (state.page === 'demandas') {
        await renderPage();
        const heading = root.querySelector('#page-content .page-heading h1');
        if (heading) {
          heading.tabIndex = -1;
          dialog.addEventListener('close', () => {
            if (heading.isConnected) heading.focus();
          }, { once: true });
        }
      }
    } catch (error) {
      output.append(element('p', 'form-error',
        `${executed ? 'O processamento ou a atualização da tela foi interrompido; verifique o histórico antes de repetir' : 'Não foi possível executar a alteração'}: ${error.message}`));
    } finally {
      delete form.dataset.busy;
      submit.disabled = executed;
      if (!executed) controls.forEach((control) => { control.disabled = false; });
      closeButtons.forEach((button) => { button.disabled = false; });
    }
    return;
  }
  if (form.matches('.finance-form')) {
    event.preventDefault();
    const action = form.dataset.financeAction;
    const submit = form.querySelector('[type="submit"]');
    const errorOutput = form.querySelector('[data-form-error]');
    submit.disabled = true;
    errorOutput.textContent = '';
    try {
      const values = budgetFormValues(form);
      if (action === 'budget-new-limit') {
        if (!isAdministrator(state.profile)) throw new Error('Apenas ADMINISTRADOR pode cadastrar limites.');
        await state.financialBudget.createLimit(
          values,
          values.valorInicial,
          state.financialData?.units ?? await state.repository.list(getDataset('unidades')),
          state.user.uid
        );
        state.message = 'Limite orçamentário cadastrado.';
      } else if (action === 'budget-adjust') {
        if (!isAdministrator(state.profile)) throw new Error('Apenas ADMINISTRADOR pode movimentar limites.');
        await state.financialBudget.adjustLimit(
          form.dataset.limit,
          values.valorMovimentacao,
          values.justificativa,
          state.user.uid
        );
        state.message = 'Movimentação do limite registrada.';
      } else if (action === 'budget-reserve') {
        if (!canManageBudget(state.profile)) throw new Error('Seu perfil não pode reservar orçamento.');
        await state.financialBudget.reserveBudget({
          limitId: form.dataset.limit,
          demandId: values.demandaId,
          amount: values.valor,
          justification: values.justificativa
        }, state.user.uid);
        state.message = 'Reserva orçamentária registrada.';
      } else if (action === 'budget-convert') {
        if (!canManageBudget(state.profile)) throw new Error('Seu perfil não pode criar vinculações financeiras.');
        await state.financialBudget.convertReservation(
          form.dataset.reservation,
          values.tipo,
          values.identificador,
          state.user.uid
        );
        state.message = 'Reserva convertida em vinculação financeira.';
      } else if (action === 'budget-commitment') {
        if (!canManageBudget(state.profile)) throw new Error('Seu perfil não pode registrar empenhos.');
        await state.financialBudget.recordCommitment(
          form.dataset.linkage,
          values.valor,
          values.identificador,
          state.user.uid
        );
        state.message = 'Empenho formal registrado.';
      } else if (action === 'budget-release') {
        if (!canManageBudget(state.profile)) throw new Error('Seu perfil não pode cancelar reservas.');
        await state.financialBudget.releaseReservation(
          form.dataset.reservation,
          values.justificativa,
          state.user.uid
        );
        state.message = 'Reserva cancelada e saldo liberado.';
      } else {
        throw new Error('Operação orçamentária desconhecida.');
      }
      form.closest('dialog').close();
      await renderPage();
    } catch (error) {
      errorOutput.textContent = error.message;
      submit.disabled = false;
    }
    return;
  }
  if (form.matches('.login-form:not(.password-change-form)')) {
    event.preventDefault();
    const data = new FormData(form);
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await signIn(state.auth, data.get('email'), data.get('password'));
    } catch (error) {
      form.querySelector('[role="alert"]').textContent = error.message;
      submit.disabled = false;
    }
    return;
  }
  if (form.matches('.password-change-form')) {
    event.preventDefault();
    const data = new FormData(form);
    const output = form.querySelector('[role="alert"]');
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      if (data.get('newPassword') !== data.get('confirmPassword')) {
        throw new Error('A confirmação não confere com a nova senha.');
      }
      await completeFirstPasswordChange(
        state.auth,
        state.db,
        data.get('currentPassword'),
        data.get('newPassword')
      );
      state.profile = { ...state.profile, precisaTrocarSenha: false };
      state.page = 'dashboard';
      state.message = 'Senha atualizada com sucesso.';
      renderAuthenticatedApp();
    } catch (error) {
      output.textContent = error.message;
      submit.disabled = false;
    }
    return;
  }
  if (form.matches('.profile-form')) {
    event.preventDefault();
    if (!isAdministrator(state.profile)) return;
    const submit = form.querySelector('[type="submit"]');
    const errorOutput = form.querySelector('[data-form-error]');
    submit.disabled = true;
    errorOutput.textContent = '';
    try {
      const units = await state.repository.list(getDataset('unidades'));
      const values = profileValuesFromForm(form);
      if (values.perfil !== 'ADMINISTRADOR' && !values.usuarioId) {
        throw new Error('Vincule o perfil a um cadastro de usuário.');
      }
      if (!String(values.uid).trim()) {
        const email = String(values.email).trim();
        if (!email) throw new Error('Informe o e-mail para criar a conta.');
        validateNewPassword(values.senhaInicial);
        await createAuthAccount(state.firebaseConfig, email, values.senhaInicial, async (uid) => {
          await state.accessProfiles.save({ ...values, uid, precisaTrocarSenha: true }, units, state.user.uid);
        }, (uid) => state.accessProfiles.existsOnServer(uid));
      } else {
        await state.accessProfiles.save(values, units, state.user.uid);
      }
      form.closest('dialog').close();
      state.message = 'Perfil de acesso salvo.';
      await renderPage();
    } catch (error) {
      errorOutput.textContent = error.message;
      submit.disabled = false;
    }
    return;
  }
  if (!form.matches('.record-form')) return;
  event.preventDefault();
  const dataset = getDataset(form.dataset.dataset);
  if (!dataset) return;
  const recordId = form.dataset.record || null;
  if (dataset.id === 'demandas') {
    try {
      const currentProfile = await getActiveProfile(state.db, state.user);
      if (!currentProfile) throw new Error('O perfil de acesso não está ativo.');
      state.profile = currentProfile;
    } catch (error) {
      form.querySelector('[data-form-error]').textContent = `Não foi possível atualizar o perfil de acesso: ${error.message}`;
      return;
    }
  }
  const currentRecord = recordId
    ? state.records.find((record) => record.id === recordId)
    : null;
  const allowed = dataset.id === 'demandas'
    ? recordId
      ? canManageDemand(state.profile, currentRecord)
      : canCreateDemand(state.profile)
    : isAdministrator(state.profile);
  if (!allowed || (recordId && !currentRecord)) {
    showNotice('Seu perfil não pode alterar esta iniciativa/unidade.', 'error');
    form.closest('dialog')?.close();
    return;
  }
  const submit = form.querySelector('[type="submit"]');
  const errorOutput = form.querySelector('[data-form-error]');
  submit.disabled = true;
  errorOutput.textContent = '';
  try {
    const values = valuesFromForm(form, dataset);
    if (dataset.id === 'demandas' && !canManageDemand(state.profile, { campos: { unidade: values.unidade } })) {
      throw new Error('A unidade escolhida está fora do seu escopo de acesso.');
    }
    if (dataset.id === 'unidades') {
      if (currentRecord && currentRecord.campos?.sigla !== values.sigla) {
        throw new Error('A sigla identifica a área e não pode ser alterada. Cadastre uma nova área.');
      }
      const currentUnits = await state.repository.list(dataset);
      if (!recordId && currentUnits.some((unit) => unit.campos?.sigla === values.sigla)) {
        throw new Error('Já existe uma área com esta sigla. Edite ou restaure o cadastro existente.');
      }
      if (currentRecord) {
        const latest = currentUnits.find((unit) => unit.id === recordId);
        if (!latest || JSON.stringify(latest.campos) !== JSON.stringify(currentRecord.campos)) {
          throw new Error('A área foi alterada. Feche o formulário e tente novamente.');
        }
      }
      const rows = currentUnits.filter((unit) => unit.ativo !== false && unit.id !== recordId)
        .map((unit) => ({ fields: unit.campos }));
      rows.push({ fields: values });
      const plan = await state.repository.previewUnitSync(rows);
      for (const unit of currentUnits) {
        const previous = plan.units.find((item) => item.previous?.id === unit.id)?.previous;
        if (unit.ativo !== false && (!previous || JSON.stringify(previous.campos) !== JSON.stringify(unit.campos))) {
          throw new Error('As áreas foram alteradas. Feche o formulário e tente novamente.');
        }
      }
      if (plan.scopeUpdates.length && !window.confirm(
        `Esta alteração atualiza o escopo de ${plan.scopeUpdates.length} perfil(is). Confirma? Revise também os limites financeiros.`
      )) {
        submit.disabled = false;
        return;
      }
      await state.repository.synchronizeUnits(dataset, plan, state.user.uid);
      form.closest('dialog').close();
      state.message = 'Área salva. Revise os limites financeiros após alterações na hierarquia.';
      await renderPage();
      return;
    }
    if (dataset.id === 'demandas' && !canManageBudget(state.profile)) {
      // Campos desabilitados não vêm do formulário; preserva o valor atual.
      for (const key of BUDGET_FIELD_KEYS) {
        values[key] = currentRecord?.campos?.[key] ?? (key === 'valorEmpenhadoCentavos' ? null : '');
      }
    }
    const linkError = dataset.id === 'demandas' ? validateBudgetLink(values) : null;
    if (linkError) throw new Error(linkError);
    if (dataset.id === 'demandas') await registerMissingContracts(values);
    const unitRecords = dataset.id === 'usuarios'
      ? await state.repository.list(getDataset('unidades'))
      : [];
    await state.repository.save(
      dataset, values, state.user.uid, recordId || undefined, unitRecords, state.profile.nome ?? ''
    );
    form.closest('dialog').close();
    state.message = 'Cadastro salvo.';
    await renderPage();
  } catch (error) {
    errorOutput.textContent = error.message;
    submit.disabled = false;
  }
}

root.addEventListener('click', (event) => void handleClick(event));
root.addEventListener('click', (event) => {
  for (const dropdown of root.querySelectorAll('details[open]')) {
    if (!dropdown.contains(event.target)) dropdown.open = false;
  }
});
root.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const dropdown = event.target.closest('details[open]');
  if (dropdown) {
    dropdown.open = false;
    dropdown.querySelector('summary')?.focus();
  }
});
root.addEventListener('submit', (event) => void handleSubmit(event));
root.addEventListener('input', (event) => {
  if (event.target.matches('[data-action="search-records"]')) renderRecords();
});
root.addEventListener('change', (event) => {
  if (event.target.matches('[data-action="select-workbooks"]')) {
    void selectWorkbooks(event.target);
  } else if (event.target.matches('[data-action="show-inactive"]')) {
    renderRecords();
  }
});

async function start() {
  const path = window.location.pathname.replace(/\/$/, '');
  if (import.meta.env.DEV && spreadsheetPreview && (path === '' || path === '/consulta-publica')) {
    if (path === '/consulta-publica') state.page = 'demandas';
    await renderPublicApp();
    return;
  }
  let services;
  try {
    services = createFirebaseServices();
  } catch (error) {
    renderSetup(root, error);
    return;
  }

  const { app, auth, db } = services;
  state.auth = auth;
  state.db = db;
  state.firebaseConfig = app.options;
  state.repository = createRecordsRepository(db);
  state.financialBudget = createFinancialBudgetService(db);
  state.accessProfiles = createAccessProfilesService(db);
  if (path === '/consulta-publica') {
    state.page = 'demandas';
    await renderPublicApp();
    return;
  }
  watchSession(auth, async (user) => {
    publicRenderVersion += 1;
    state.user = user;
    state.profile = null;
    state.financialData = null;
    if (!user) {
      if (path === '/acesso-restrito' || state.message) renderLogin(root, state.message);
      else {
        state.page = 'dashboard';
        void renderPublicApp();
      }
      return;
    }
    try {
      state.profile = await getActiveProfile(db, user);
      if (!state.profile) throw new Error('Esta conta não possui um perfil ativo no sistema.');
      if (state.profile.precisaTrocarSenha === true) {
        renderPasswordChange(root, user.email);
        return;
      }
      state.page = 'dashboard';
      state.message = '';
      renderAuthenticatedApp();
    } catch (error) {
      state.message = error.message;
      renderLogin(root, error.message);
      try {
        await signOutUser(auth);
      } catch (signOutError) {
        state.message = `${error.message} Não foi possível encerrar a sessão: ${signOutError.message}`;
        renderLogin(root, state.message);
      }
    }
  });
}

void start();
