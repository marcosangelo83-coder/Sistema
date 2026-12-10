import { normalizeDemandStatus, PUBLIC_STATUS_PENDING } from './demand-status.js';

function publicText(value) {
  return typeof value === 'string' ? value : '';
}

export function createPublicDemandProjection(
  id, fields = {}, ativo = true,
  { includeEconomicCategory = false, useSpreadsheetStatus = false, includeContractSummary = false,
    includeCommitmentAmount = false, includeInternalPlan = false, includeSpreadsheetDetails = false } = {}
) {
  const amount = fields.valorEstimadoCentavos;
  return {
    schemaVersion: useSpreadsheetStatus ? 2 : 1,
    id,
    ano: publicText(fields.anoOrcamento),
    unidade: publicText(fields.unidade),
    area: publicText(fields.area),
    objeto: publicText(fields.objetoSistema),
    situacao: useSpreadsheetStatus
      ? publicText(fields.statusOrcamento)
      : publicText(fields.statusDemanda) || 'NAO_INFORMADA',
    natureza: publicText(fields.tipoDespesa),
    ...(includeEconomicCategory ? { categoriaEconomica: publicText(fields.categoriaEconomica) } : {}),
    ...(includeContractSummary ? {
      contratacao: publicText(fields.contratacao),
      itemContrato: publicText(fields.itemContrato)
    } : {}),
    ...(includeInternalPlan ? { planoInterno: publicText(fields.planoInterno) } : {}),
    ...(includeSpreadsheetDetails ? {
      codigoDemanda: publicText(fields.codigoDemanda),
      notaEmpenho: publicText(fields.notaEmpenho),
      ordemServico: publicText(fields.ordemServico),
      justificativa: publicText(fields.justificativa)
    } : {}),
    valorEstimadoCentavos: Number.isSafeInteger(amount) ? amount : null,
    ...(includeCommitmentAmount ? {
      valorEmpenhadoCentavos: Number.isSafeInteger(fields.valorEmpenhadoCentavos) ? fields.valorEmpenhadoCentavos : null
    } : {}),
    urgente: fields.urgente === true,
    prazoUrgencia: publicText(fields.prazoUrgencia),
    ativo: ativo === true
  };
}

export function publicDemandStatus(record) {
  if (record.schemaVersion !== 2) return PUBLIC_STATUS_PENDING;
  return normalizeDemandStatus(record.situacao) || 'Não informada';
}

export function publicDashboardRecords(records) {
  return records.map((record) => ({
    id: record.id,
    ativo: true,
    ...(!Object.hasOwn(record, 'valorEmpenhadoCentavos') ? { publicCommitmentPending: true } : {}),
    campos: {
      anoOrcamento: record.ano,
      unidade: record.unidade,
      area: record.area,
      objetoSistema: record.objeto,
      statusOrcamento: publicDemandStatus(record),
      tipoDespesa: record.natureza,
      codigoDemanda: Object.hasOwn(record, 'codigoDemanda') ? record.codigoDemanda : PUBLIC_STATUS_PENDING,
      notaEmpenho: Object.hasOwn(record, 'notaEmpenho') ? record.notaEmpenho : PUBLIC_STATUS_PENDING,
      ordemServico: Object.hasOwn(record, 'ordemServico') ? record.ordemServico : PUBLIC_STATUS_PENDING,
      justificativa: Object.hasOwn(record, 'justificativa') ? record.justificativa : PUBLIC_STATUS_PENDING,
      planoInterno: Object.hasOwn(record, 'planoInterno') ? record.planoInterno : PUBLIC_STATUS_PENDING,
      ...(Object.hasOwn(record, 'categoriaEconomica') ? { categoriaEconomica: record.categoriaEconomica } : {}),
      ...(Object.hasOwn(record, 'contratacao') ? { contratacao: record.contratacao } : {}),
      ...(Object.hasOwn(record, 'itemContrato') ? { itemContrato: record.itemContrato } : {}),
      urgente: record.urgente,
      prazoUrgencia: record.prazoUrgencia,
      valorEstimadoCentavos: record.valorEstimadoCentavos,
      ...(Object.hasOwn(record, 'valorEmpenhadoCentavos') ? { valorEmpenhadoCentavos: record.valorEmpenhadoCentavos } : {})
    }
  }));
}
