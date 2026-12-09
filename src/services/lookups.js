import { normalizeDemandStatus } from './demand-status.js';

const clean = (value) => String(value ?? '').trim();
const normalize = (value) => clean(value).toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const unique = (values) =>
  [...new Set(values.map(clean).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

// Tipo do orçamento que alimenta cada campo de documento da demanda.
const BUDGET_DOCUMENT_FIELDS = {
  notaEmpenho: 'empenho',
  ordemServico: 'ordem',
  planoInterno: 'plano'
};

export function unitSiglas(unitRecords = []) {
  return unique(unitRecords.filter((record) => record.ativo !== false).map((record) => record.campos?.sigla));
}

/** Monta as listas suspensas: valores já cadastrados em outros registros e nos cadastros de apoio. */
export function buildLookups(dataset, records = [], { budgetRecords = [], units = [] } = {}) {
  const lookups = { units };
  for (const field of dataset.fields.filter((item) => item.lookup)) {
    const values = [...(field.suggestions ?? []), ...records.map((record) => record.campos?.[field.key])];
    const budgetType = dataset.id === 'demandas' ? BUDGET_DOCUMENT_FIELDS[field.key] : null;
    if (budgetType) {
      for (const budget of budgetRecords) {
        if (normalize(budget.campos?.tipo).includes(budgetType)) values.push(budget.campos?.documento);
      }
    }
    if (dataset.id === 'demandas' && field.key === 'categoriaEconomica') {
      for (const budget of budgetRecords) values.push(budget.campos?.categoriaEconomica);
    }
    lookups[field.key] = unique(field.key === 'statusOrcamento' ? values.map(normalizeDemandStatus) : values);
  }
  return lookups;
}
