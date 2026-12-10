import { normalizeDemandStatus, PUBLIC_STATUS_PENDING } from './demand-status.js';

export const MISSING_VALUE = '(Não informado)';
const COMMITTED_STATUSES = new Set(['Empenhada', 'Em andamento', 'Cancelada', 'Suspensa', 'Entregue']);

export function dashboardValue(record, key) {
  const value = key === 'statusOrcamento'
    ? normalizeDemandStatus(record.campos?.[key])
    : record.campos?.[key];
  return String(value ?? '').trim() || MISSING_VALUE;
}

export function filterDashboardRecords(records, selections, columns, search, searchableKeys) {
  const needle = search.trim().toLocaleLowerCase('pt-BR');
  return records.filter((record) =>
    Object.entries(selections).every(([key, values]) =>
      values.size === 0 || values.has(dashboardValue(record, key)))
    && Object.entries(columns).every(([key, value]) =>
      !value || dashboardValue(record, key) === value)
    && (!needle || searchableKeys.some((key) =>
      dashboardValue(record, key).toLocaleLowerCase('pt-BR').includes(needle)))
  );
}

export function estimatedContribution(record) {
  const status = dashboardValue(record, 'statusOrcamento');
  if (status !== 'Aprovada' && status !== 'Cancelada') {
    if (status === 'Em análise' || COMMITTED_STATUSES.has(status)) return { state: 'excluded' };
    return { state: status === PUBLIC_STATUS_PENDING ? 'pending' : 'unclassified' };
  }
  if (status === 'Cancelada' && record.publicCommitmentPending) return { state: 'pending' };
  const amount = status === 'Aprovada' ? record.campos?.valorEstimadoCentavos : record.campos?.valorEmpenhadoCentavos;
  if (!Number.isSafeInteger(amount)) return { state: 'missing' };
  return { state: 'informed', value: BigInt(amount) * (status === 'Cancelada' ? -1n : 1n) };
}

export function dashboardAmount(record) {
  const contribution = estimatedContribution(record);
  return contribution.state === 'informed' ? contribution.value : 0n;
}

function addAmount(amounts, key, record, field) {
  if (!amounts.has(key)) amounts.set(key, { total: 0n, informed: 0, missing: 0, pending: 0, unclassified: 0 });
  const amount = amounts.get(key);
  if (field === 'unclassified') amount.unclassified += 1;
  else if (field === 'statusPending' || (field === 'valorEmpenhadoCentavos' && record.publicCommitmentPending)) amount.pending += 1;
  else if (Number.isSafeInteger(record.campos?.[field])) {
    amount.total += BigInt(record.campos[field]);
    amount.informed += 1;
  } else amount.missing += 1;
}

export function statusAmountsByGroup(records, keys) {
  const groups = new Map();
  for (const record of records) {
    const id = JSON.stringify(keys.map((key) => dashboardValue(record, key)));
    if (!groups.has(id)) groups.set(id, new Map());
    const amounts = groups.get(id);
    const status = dashboardValue(record, 'statusOrcamento');
    if (status === 'Aprovada' || status === 'Em análise') addAmount(amounts, status, record, 'valorEstimadoCentavos');
    else if (COMMITTED_STATUSES.has(status)) {
      addAmount(amounts, 'Empenhada', record, 'valorEmpenhadoCentavos');
      if (status !== 'Empenhada') addAmount(amounts, status, record, 'valorEmpenhadoCentavos');
    } else {
      addAmount(amounts, status, record, 'valorEstimadoCentavos');
      const unavailable = status === PUBLIC_STATUS_PENDING ? 'statusPending' : 'unclassified';
      for (const knownStatus of ['Em análise', 'Aprovada', ...COMMITTED_STATUSES]) {
        addAmount(amounts, knownStatus, record, unavailable);
      }
    }
  }
  return groups;
}

export function estimatedAmountsByGroup(records, keys) {
  const groups = new Map();
  for (const record of records) {
    const id = JSON.stringify(keys.map((key) => dashboardValue(record, key)));
    if (!groups.has(id)) groups.set(id, new Map());
    const contribution = estimatedContribution(record);
    if (contribution.state === 'excluded') continue;
    const amounts = groups.get(id);
    if (!amounts.has('total')) amounts.set('total', { total: 0n, informed: 0, missing: 0, pending: 0, unclassified: 0 });
    const amount = amounts.get('total');
    amount[contribution.state] += 1;
    if (contribution.state === 'informed') amount.total += contribution.value;
  }
  return groups;
}

export function economicCategory(record) {
  const category = dashboardValue(record, 'categoriaEconomica')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
  if (category === 'despesas correntes') return 'current';
  if (category === 'despesas de capital') return 'capital';
  return 'other';
}

export function summarizeDashboard(records, keys) {
  const groups = new Map();
  for (const record of records) {
    const values = keys.map((key) => dashboardValue(record, key));
    const id = JSON.stringify(values);
    if (!groups.has(id)) groups.set(id, { values, count: 0, total: 0n, current: 0n, capital: 0n, other: 0n });
    const group = groups.get(id);
    const amount = dashboardAmount(record);
    group.count += 1;
    group.total += amount;
    group[economicCategory(record)] += amount;
  }
  return [...groups.values()].sort((a, b) =>
    a.values.join('\u0000').localeCompare(b.values.join('\u0000'), 'pt-BR', { numeric: true }));
}

export function dashboardCategoryTotals(records, isPublic) {
  const unsynced = isPublic
    ? records.filter((record) => !Object.hasOwn(record.campos || {}, 'categoriaEconomica')).length
    : 0;
  const categorized = records.filter((record) => !isPublic || Object.hasOwn(record.campos || {}, 'categoriaEconomica'));
  const groups = summarizeDashboard(categorized, ['categoriaEconomica']);
  return {
    unsynced,
    categorized: categorized.length,
    capital: groups.reduce((sum, group) => sum + group.capital, 0n),
    current: groups.reduce((sum, group) => sum + group.current, 0n),
    other: groups.filter((group) => economicCategory({ campos: { categoriaEconomica: group.values[0] } }) === 'other')
  };
}

export function dashboardExpenseAmounts(records) {
  const amountsFor = (items) => estimatedAmountsByGroup(items, []).get('[]')?.get('total');
  const capital = records.filter((record) => economicCategory(record) === 'capital');
  const current = records.filter((record) => economicCategory(record) === 'current');
  return {
    capital: amountsFor(capital),
    current: amountsFor(current),
    total: amountsFor([...capital, ...current])
  };
}

export function dashboardPercentage(amount, total) {
  if (total === 0n) return '0,00%';
  const scaled = amount * 10000n;
  const denominator = total < 0n ? -total : total;
  const numerator = scaled < 0n ? -scaled : scaled;
  const absolute = (numerator + denominator / 2n) / denominator;
  const negative = absolute !== 0n && (scaled < 0n) !== (total < 0n);
  return `${negative ? '-' : ''}${absolute / 100n},${String(absolute % 100n).padStart(2, '0')}%`;
}
