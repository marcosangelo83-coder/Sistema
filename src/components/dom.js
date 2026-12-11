/** Cria um nó sem interpretar conteúdo dinâmico como HTML. */
export function element(tag, className = '', text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
}

export function loadingState(message) {
  const status = element('p', 'muted', message);
  status.setAttribute('role', 'status');
  return status;
}

/** Cria botão de ação acessível a partir de identificadores internos do sistema. */
export function actionButton(label, action, className = 'button button-secondary', datasetId = '', recordId = '') {
  const button = element('button', className, label);
  button.type = 'button';
  button.dataset.action = action;
  if (datasetId) button.dataset.dataset = datasetId;
  if (recordId) button.dataset.record = recordId;
  return button;
}

export function updateNotice(container, message, kind = 'info') {
  const notice = container.querySelector('[data-notice]');
  if (!notice) return;
  notice.textContent = message;
  notice.dataset.kind = kind;
  notice.hidden = !message;
}
