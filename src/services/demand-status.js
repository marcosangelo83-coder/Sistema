export const DEMAND_STATUS_SUGGESTIONS = [
  'Em análise', 'Aprovada', 'Em andamento', 'Empenhada', 'Cancelada', 'Suspensa', 'Entregue'
];

export const PUBLIC_STATUS_PENDING = 'Aguardando sincronização';

export function normalizeDemandStatus(value) {
  const text = String(value ?? '').trim();
  const key = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/_/g, ' ').toLocaleLowerCase('pt-BR');
  if (key === 'a empenhar' || key === 'a empenha' || key === 'aprovada' || key === 'aprovado') return 'Aprovada';
  if (key === 'em analise') return 'Em análise';
  if (key === 'em andamento') return 'Em andamento';
  if (key === 'empenhado' || key === 'empenhada') return 'Empenhada';
  if (key === 'cancelado' || key === 'cancelada') return 'Cancelada';
  if (key === 'suspenso' || key === 'suspensa') return 'Suspensa';
  if (key === 'entregue') return 'Entregue';
  return text;
}

export function preserveLegacyDemandStatus(fields, previousFields) {
  if (Object.hasOwn(fields, 'statusDemanda') || !Object.hasOwn(previousFields ?? {}, 'statusDemanda')) return fields;
  return { ...fields, statusDemanda: previousFields.statusDemanda };
}
