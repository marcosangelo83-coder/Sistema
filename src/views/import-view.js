import { actionButton, element, updateNotice } from '../components/dom.js';
import { SPREADSHEET_DATASETS } from '../config/datasets.js';

export function renderImportPage(content, preview, profile, message) {
  const notice = content.querySelector('[data-notice]');
  content.replaceChildren(notice);
  updateNotice(content, message);

  const heading = element('div', 'page-heading');
  heading.append(
    element('p', 'eyebrow', 'Migração de dados'),
    element('h1', '', 'Importar planilhas atuais'),
    element('p', 'muted', 'Selecione as quatro planilhas ou somente a planilha atual de unidades. A pré-validação ocorre no navegador.')
  );

  const warning = element('div', 'warning-card');
  warning.append(
    element('strong', '', 'Revise antes de importar'),
    element('p', '', 'Linhas vazias são ignoradas. A atualização de unidades usa a sigla para localizar registros e não remove unidades ausentes. As demais planilhas não sobrescrevem registros existentes.')
  );
  const fileLabel = element('label', 'field-label', 'Arquivos XLSX');
  const fileInput = element('input', 'field-input');
  fileInput.type = 'file';
  fileInput.accept = '.xlsx';
  fileInput.multiple = true;
  fileInput.dataset.action = 'select-workbooks';
  fileLabel.append(fileInput);
  const supported = element('ul', 'source-list');
  for (const dataset of SPREADSHEET_DATASETS) supported.append(element('li', '', dataset.sourceFile));
  content.append(heading, warning, fileLabel, supported);

  if (!preview.length) return;
  const previewCard = element('section', 'content-card');
  previewCard.append(element('h2', '', 'Prévia da importação'));
  const list = element('div', 'preview-list');
  for (const item of preview) {
    const row = element('article', 'preview-item');
    const formulaCount = item.records.reduce(
      (sum, record) => sum + Object.keys(record.sourceFormulas || {}).length,
      0
    );
    row.append(
      element('strong', '', `${item.dataset.label} — ${item.dataset.sourceFile}`),
      element(
        'p',
        '',
        `${item.records.length} linhas com dados; ${item.blankRows} vazias; ${item.incompleteRows} parciais; ${formulaCount} fórmulas sem resultado calculado.`
      )
    );
    if (item.unitPlan) {
      const plan = item.unitPlan;
      row.append(element('p', '', `${plan.inserted} áreas novas; ${plan.updated} áreas existentes; ${plan.absent} áreas ausentes preservadas; ${plan.scopeUpdates.length} perfis vinculados afetados. Revise os limites financeiros após a atualização.`));
      for (const unit of plan.units.filter((entry) => entry.changed)) {
        const label = unit.campos.sigla;
        if (!unit.previous) {
          row.append(element('p', '', `Nova área: ${label} — ${unit.campos.unidade}`));
          continue;
        }
        const changes = ['orgaoOrigem', 'unidadeOrcamentaria', 'nivel', 'unidade', 'unidadePai']
          .filter((key) => String(unit.previous.campos?.[key] ?? '') !== String(unit.campos[key] ?? ''))
          .map((key) => `${key}: ${unit.previous.campos?.[key] || '—'} → ${unit.campos[key] || '—'}`);
        row.append(element('p', '', `${label}: ${changes.join('; ')}`));
      }
      for (const { profile, scope } of plan.scopeUpdates) {
        row.append(element('p', '', `${profile.nome || profile.id}: ${(profile.unidadesPermitidas ?? []).join(', ') || 'nenhuma'} → ${scope.join(', ') || 'nenhuma'}`));
      }
    }
    list.append(row);
  }
  previewCard.append(list);
  if (profile.perfil === 'ADMINISTRADOR') {
    previewCard.append(actionButton('Importar novos registros no Firebase', 'run-import', 'button button-primary'));
  } else {
    previewCard.append(element('p', 'muted', 'Apenas ADMINISTRADOR pode importar.'));
  }
  content.append(previewCard);
}
