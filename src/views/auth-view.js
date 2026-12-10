import { element } from '../components/dom.js';

export function renderSetup(root, error) {
  root.replaceChildren();
  const panel = element('section', 'setup-panel');
  panel.append(
    element('p', 'eyebrow', 'Configuração inicial'),
    element('h1', '', 'Painel de Gestão de Iniciativas - SEGES'),
    element('p', 'setup-error', error.message),
    element('p', '', 'Crie um arquivo .env.local a partir de .env.example e configure os dados do seu projeto Firebase.'),
    element('p', 'muted', 'Nenhuma planilha ou dado pessoal é enviado até a configuração e a autenticação serem concluídas.')
  );
  root.append(panel);
}

export function renderLogin(root, message = '') {
  root.replaceChildren();
  const panel = element('section', 'login-panel');
  const form = element('form', 'login-form');
  const title = element('div', 'login-heading');
  title.append(
    element('p', 'eyebrow', 'Acesso institucional'),
    element('h1', '', 'Painel de Gestão de Iniciativas - SEGES'),
    element('p', 'muted', 'Entre com uma conta Firebase provisionada pela administração.')
  );

  const emailLabel = element('label', 'field-label', 'E-mail');
  const email = element('input', 'field-input');
  email.type = 'email';
  email.name = 'email';
  email.autocomplete = 'username';
  email.required = true;
  emailLabel.append(email);

  const passwordLabel = element('label', 'field-label', 'Senha');
  const password = element('input', 'field-input');
  password.type = 'password';
  password.name = 'password';
  password.autocomplete = 'current-password';
  password.required = true;
  passwordLabel.append(password);

  const error = element('p', 'form-error', message);
  error.setAttribute('role', 'alert');
  const submit = element('button', 'button button-primary', 'Entrar');
  submit.type = 'submit';
  const forgot = element('button', 'button button-quiet', 'Esqueci a senha');
  forgot.type = 'button';
  forgot.dataset.action = 'forgot-password';
  form.append(emailLabel, passwordLabel, error, submit, forgot);
  panel.append(title, form);
  const publicLink = element('a', 'public-access-link', 'Acessar consulta pública de iniciativas');
  publicLink.href = '/';
  root.append(panel);
  root.append(publicLink);
}

export function renderPasswordChange(root, email, message = '') {
  root.replaceChildren();
  const panel = element('section', 'login-panel');
  const form = element('form', 'login-form password-change-form');
  const title = element('div', 'login-heading');
  title.append(
    element('p', 'eyebrow', 'Primeiro acesso'),
    element('h1', '', 'Defina sua nova senha'),
    element('p', 'muted', `Conta ${email}. Por segurança, a senha inicial deve ser trocada antes de continuar.`)
  );
  const fieldsData = [
    ['Senha atual (inicial)', 'currentPassword', 'current-password'],
    ['Nova senha (mínimo 8 caracteres)', 'newPassword', 'new-password'],
    ['Confirmar nova senha', 'confirmPassword', 'new-password']
  ];
  const labels = fieldsData.map(([text, name, autocomplete]) => {
    const label = element('label', 'field-label', text);
    const input = element('input', 'field-input');
    input.type = 'password';
    input.name = name;
    input.autocomplete = autocomplete;
    input.required = true;
    label.append(input);
    return label;
  });
  const error = element('p', 'form-error', message);
  error.setAttribute('role', 'alert');
  const submit = element('button', 'button button-primary', 'Salvar nova senha');
  submit.type = 'submit';
  const cancel = element('button', 'button button-quiet', 'Sair');
  cancel.type = 'button';
  cancel.dataset.action = 'sign-out';
  form.append(...labels, error, submit, cancel);
  panel.append(title, form);
  root.append(panel);
}
