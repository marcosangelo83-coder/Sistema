import { actionButton, element, loadingState, updateNotice } from '../components/dom.js';
import { createCompactSearch, createFilterPanel, createTableController } from '../components/table-controls.js';
import { ACCESS_PROFILES } from '../services/access-profiles.js';

function profileControl(labelText, name, value = '', type = 'text', options = []) {
  const label = element('label', 'field-label', labelText);
  let input;
  if (type === 'usuario') {
    input = element('select', 'field-input');
    input.append(new Option('Selecione...', ''));
    for (const user of options) {
      input.append(new Option(`${user.campos?.nomeUsuario || user.id} — ${user.campos?.areaLotacao || 'área não definida'}`, user.id));
    }
    if (value && !options.some((user) => user.id === value)) input.append(new Option(`${value} (não disponível)`, value));
    input.value = value;
  } else if (type === 'perfil') {
    input = element('select', 'field-input');
    for (const profile of ACCESS_PROFILES) input.append(new Option(profile, profile));
    input.value = value === 'ADMINISTRADOR' ? value : 'USUARIO';
  } else if (type === 'checkbox') {
    input = element('input');
    input.type = 'checkbox';
    input.checked = value !== false;
    label.classList.add('checkbox-field-label');
  } else {
    input = element('input', 'field-input');
    input.type = type;
    input.value = value;
    input.autocomplete = 'off';
  }
  input.name = name;
  label.append(input);
  return label;
}

export function openProfileDialog(root, profile = null, userOptions = []) {
  const dialog = element('dialog', 'record-dialog');
  const form = element('form', 'profile-form');
  const header = element('div', 'dialog-heading');
  header.append(
    element('h2', '', profile ? 'Editar perfil de acesso' : 'Novo perfil de acesso'),
    actionButton('Fechar', 'close-dialog', 'button button-quiet')
  );
  const fields = element('div', 'form-grid');
  const uidLabel = profileControl(
    profile ? 'UID da conta (Firebase Authentication)' : 'UID de conta existente (opcional)',
    'uid',
    profile?.id ?? ''
  );
  if (profile) uidLabel.querySelector('input').readOnly = true;
  fields.append(
    uidLabel,
    profileControl('Nome', 'nome', profile?.nome ?? ''),
    profileControl('E-mail', 'email', profile?.email ?? '', 'email'),
    ...(profile ? [] : [profileControl('Senha inicial (sem UID; trocada no primeiro acesso)', 'senhaInicial', '', 'password')]),
    profileControl('Perfil', 'perfil', profile?.perfil, 'perfil'),
    profileControl('Cadastro do usuário', 'usuarioId', profile?.usuarioId ?? '', 'usuario', userOptions),
    profileControl('Perfil ativo', 'ativo', profile?.ativo, 'checkbox')
  );
  const hint = element(
    'p',
    'muted',
    'O usuário vinculado define a área e as áreas subordinadas autorizadas. Perfis antigos permanecem válidos até a revisão.'
  );
  const error = element('p', 'form-error');
  error.dataset.formError = '';
  const footer = element('div', 'dialog-actions');
  const submit = element('button', 'button button-primary', 'Salvar');
  submit.type = 'submit';
  footer.append(actionButton('Cancelar', 'close-dialog', 'button button-secondary'), submit);
  form.append(header, fields, hint, error, footer);
  dialog.append(form);
  root.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
}

export function profileValuesFromForm(form) {
  const data = new FormData(form);
  return {
    uid: data.get('uid'),
    nome: data.get('nome'),
    email: data.get('email'),
    senhaInicial: data.get('senhaInicial') ?? '',
    perfil: data.get('perfil'),
    usuarioId: data.get('usuarioId'),
    ativo: data.has('ativo')
  };
}

export async function renderProfilesPage(content, service, message, isCurrentPage) {
  const notice = content.querySelector('[data-notice]');
  content.replaceChildren(notice);
  updateNotice(content, message);
  const heading = element('div', 'page-heading');
  heading.append(
    element('p', 'eyebrow', 'Administração'),
    element('h1', '', 'Perfis de acesso'),
    element(
      'p',
      'muted',
      'Defina o perfil e a unidade de cada conta. A conta deve existir antes no Firebase Authentication.'
    )
  );
  const toolbar = element('div', 'toolbar');
  toolbar.append(
    actionButton('Novo perfil', 'new-profile', 'button button-primary'),
    actionButton('Recalcular escopos pela hierarquia', 'recalculate-scopes', 'button button-secondary')
  );
  content.append(heading, toolbar);

  const loading = loadingState('Carregando perfis...');
  content.append(loading);
  try {
    const profiles = await service.list();
    if (!content.isConnected || !isCurrentPage()) return [];
    const search = createCompactSearch('Buscar perfis de acesso', 'Buscar perfis...');
    const panel = createFilterPanel();
    const filterFields = element('div', 'inline-filter-fields');
    const profileLabel = element('label', 'field-label', 'Perfil');
    const profileSelect = element('select', 'field-input');
    profileSelect.append(new Option('Todos', ''));
    for (const value of [...new Set(profiles.map((profile) => profile.perfil).filter(Boolean))].sort()) {
      profileSelect.append(new Option(value, value));
    }
    profileLabel.append(profileSelect);
    const activeLabel = element('label', 'field-label', 'Situação');
    const activeSelect = element('select', 'field-input');
    activeSelect.append(new Option('Todas', ''), new Option('Ativo', 'ATIVO'), new Option('Inativo', 'INATIVO'));
    activeLabel.append(activeSelect);
    filterFields.append(profileLabel, activeLabel);
    panel.content.append(filterFields);
    toolbar.prepend(search.wrapper, panel.wrapper);
    const wrapper = element('div', 'table-scroll');
    const table = element('table', 'data-table');
    const head = element('thead');
    const headRow = element('tr');
    for (const title of ['Nome', 'E-mail', 'Perfil', 'Unidade', 'Unidades permitidas', 'Situação', 'Ações']) {
      headRow.append(element('th', '', title));
    }
    head.append(headRow);
    const body = element('tbody');
    table.append(head, body);
    const pagination = createTableController({
      table, title: 'Perfis de acesso', emptyMessage: 'Nenhum perfil encontrado.',
      sorters: [
        (profile) => profile.nome ?? '',
        (profile) => profile.email ?? '',
        (profile) => profile.perfil ?? '',
        (profile) => profile.unidadeId ?? '',
        (profile) => (profile.unidadesPermitidas ?? []).join('; '),
        (profile) => profile.ativo === true ? 'Ativo' : 'Inativo',
        null
      ],
      renderRow: (profile) => {
        const row = element('tr');
        row.append(
          element('td', '', profile.nome ?? ''),
          element('td', '', profile.email ?? ''),
          element('td', '', profile.perfil ?? ''),
          element('td', '', profile.unidadeId ?? ''),
          element('td', '', (profile.unidadesPermitidas ?? []).join('; ')),
          element('td', '', profile.ativo === true ? 'Ativo' : 'Inativo')
        );
        const actions = element('td', 'row-actions');
        const edit = actionButton('Editar', 'edit-profile', 'button button-small');
        edit.dataset.record = profile.id;
        actions.append(edit);
        row.append(actions);
        return row;
      }
    });
    wrapper.append(table);
    content.append(wrapper, pagination.controls);
    const update = () => {
      const needle = search.input.value.trim().toLocaleLowerCase('pt-BR');
      const filtered = profiles.filter((profile) =>
        (!profileSelect.value || profile.perfil === profileSelect.value)
        && (!activeSelect.value || (profile.ativo === true) === (activeSelect.value === 'ATIVO'))
        && (!needle || [profile.nome, profile.email, profile.perfil, profile.unidadeId,
          ...(profile.unidadesPermitidas ?? [])].some((value) =>
          String(value ?? '').toLocaleLowerCase('pt-BR').includes(needle))));
      panel.setCount(Number(Boolean(profileSelect.value)) + Number(Boolean(activeSelect.value)));
      pagination.setItems(filtered, true);
    };
    search.input.addEventListener('input', update);
    profileSelect.addEventListener('change', update);
    activeSelect.addEventListener('change', update);
    update();
    loading.remove();
    return profiles;
  } catch (error) {
    loading.textContent = `Não foi possível carregar os perfis: ${error.message}`;
    loading.className = 'form-error';
    return [];
  }
}
