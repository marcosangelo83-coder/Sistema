import { DATASETS } from '../config/datasets.js';
import { actionButton, element } from '../components/dom.js';
import { canManageBudget } from '../services/demand-permissions.js';

function menu(label, items, page) {
  const dropdown = element('details', 'nav-menu');
  const active = items.some((item) => page === item.id || item.also?.includes(page));
  const summary = element('summary', `nav-menu-trigger${active ? ' is-active' : ''}`, label);
  const list = element('div', 'nav-menu-list');
  for (const item of items) {
    if (item.href) {
      const link = element('a', 'nav-button', item.label);
      link.href = item.href;
      if (item.external) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
      list.append(link);
      continue;
    }
    const button = actionButton(
      item.label,
      'navigate',
      `nav-button${page === item.id || item.also?.includes(page) ? ' is-active' : ''}`
    );
    button.dataset.page = item.id;
    if (page === item.id || item.also?.includes(page)) button.setAttribute('aria-current', 'page');
    list.append(button);
  }
  dropdown.append(summary, list);
  return dropdown;
}

export function renderShell(root, user, profile, page) {
  root.replaceChildren();
  const isPublic = !user || !profile;
  const isAdministrator = profile?.perfil === 'ADMINISTRADOR';
  const shell = element('div', 'app-shell');
  const header = element('header', 'app-header');
  const identity = element('div', 'brand');
  identity.append(
    element('span', 'brand-mark', 'SEGES'),
    element('div', '', 'Painel de Gestão de Iniciativas - SEGES')
  );
  const account = element('details', 'account-menu');
  account.append(element('summary', 'account-trigger', isPublic ? 'Acesso restrito' : (profile.nome || user.email)));
  const accountOptions = element('div', 'account-menu-list');
  if (isPublic) {
    const login = element('a', 'nav-button', 'Entrar');
    login.href = '/acesso-restrito';
    accountOptions.append(login);
  } else {
    accountOptions.append(
      element('span', 'account-role', profile.perfil || 'PERFIL NÃO DEFINIDO'),
      actionButton('Sair', 'sign-out', 'nav-button')
    );
  }
  account.append(accountOptions);
  header.append(identity, account);

  const navigation = element('nav', 'top-navigation');
  navigation.setAttribute('aria-label', 'Navegação principal');
  const initiativeItems = [
    { id: 'dashboard', label: 'Visão geral' },
    { id: 'demandas', label: 'Iniciativas' },
    ...(isAdministrator
      ? DATASETS
        .filter((dataset) => !['demandas', 'orcamentos', 'itensContrato'].includes(dataset.id))
        .map((dataset) => dataset.id === 'contratos'
          ? { id: 'contratos', label: 'Contratos e itens', also: ['itensContrato'] }
          : { id: dataset.id, label: dataset.label })
      : []),
    ...(isAdministrator ? [{ id: 'perfis', label: 'Perfis de acesso' }, { id: 'importacao', label: 'Importar planilhas' }] : []),
    ...(!isPublic && import.meta.env.DEV ? [{ href: '/legacy/index.html', label: 'Abrir painel legado', external: true }] : [])
  ];
  navigation.append(menu('Iniciativas', initiativeItems, page));
  if (isPublic || canManageBudget(profile)) {
    const budgetItems = isPublic
      ? [{ id: 'orcamento-restrito', label: 'Consulta de orçamento' }]
      : [
        { id: 'gestao-orcamentaria', label: 'Gestão orçamentária' },
        ...(isAdministrator ? [{ id: 'orcamentos', label: 'Orçamentos de origem (planilha)' }] : [])
      ];
    navigation.append(menu('Orçamento', budgetItems, page));
  }
  if (!isPublic) {
    const publicLink = element('a', 'top-link', 'Consulta pública');
    publicLink.href = '/consulta-publica';
    navigation.append(publicLink);
  } else {
    navigation.append(element('span', 'view-mode', 'Consulta pública · somente leitura'));
  }

  const content = element('section', 'page-content');
  content.id = 'page-content';
  const notice = element('div', 'notice');
  notice.dataset.notice = '';
  notice.setAttribute('role', 'status');
  notice.hidden = true;
  content.append(notice);
  shell.append(header, navigation, content);
  root.append(shell);
  return content;
}
