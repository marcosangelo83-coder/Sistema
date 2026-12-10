import { describe, expect, it } from 'vitest';
import { createPublicDemandProjection, publicDashboardRecords, publicDemandStatus } from '../src/services/public-demand-projection.js';
import { preserveLegacyDemandStatus } from '../src/services/demand-status.js';

describe('createPublicDemandProjection', () => {
  it('publishes only the public summary fields and preserves active status', () => {
    const projection = createPublicDemandProjection('demandas_row_7', {
      anoOrcamento: '2026',
      unidade: 'Diretoria A',
      area: 'Coordenação B',
      objetoSistema: 'Atualização de sistema',
      statusDemanda: 'CONCLUIDA',
      tipoDespesa: 'PROJETO',
      valorEstimadoCentavos: 123450,
      urgente: true,
      prazoUrgencia: '2026-12-15',
      justificativa: 'Informação interna',
      normaLegal: 'Referência restrita'
    }, false);

    expect(projection).toMatchObject({
      id: 'demandas_row_7',
      ano: '2026',
      situacao: 'CONCLUIDA',
      valorEstimadoCentavos: 123450,
      urgente: true,
      ativo: false
    });

    expect(projection).not.toHaveProperty('justificativa');
    expect(projection).not.toHaveProperty('normaLegal');
    expect(projection).not.toHaveProperty('categoriaEconomica');
  });

  it('includes only the economic category when explicitly enabled', () => {
    const projection = createPublicDemandProjection('id', {
      categoriaEconomica: 'Despesas de Capital',
      justificativa: 'Interno'
    }, true, { includeEconomicCategory: true });
    expect(projection.categoriaEconomica).toBe('Despesas de Capital');
    expect(projection).not.toHaveProperty('justificativa');
    expect(createPublicDemandProjection('id', {}, true, { includeEconomicCategory: true }).categoriaEconomica).toBe('');
  });

  it('projects the spreadsheet status independently of the old situation', () => {
    const projection = createPublicDemandProjection('id', {
      statusOrcamento: 'Empenhado',
      statusDemanda: 'CANCELADA'
    }, true, { useSpreadsheetStatus: true });
    expect(projection).toMatchObject({ schemaVersion: 2, situacao: 'Empenhado' });
    expect(publicDemandStatus(projection)).toBe('Empenhada');
    expect(publicDemandStatus({ schemaVersion: 1, situacao: 'CANCELADA' })).toBe('Aguardando sincronização');
    expect(publicDemandStatus({ schemaVersion: 2, situacao: '' })).toBe('Não informada');
    expect(preserveLegacyDemandStatus({ statusOrcamento: 'Entregue' }, { statusDemanda: 'CANCELADA' }))
      .toEqual({ statusOrcamento: 'Entregue', statusDemanda: 'CANCELADA' });
  });

  it('projects contract summary fields only when enabled and preserves absent versus empty fields', () => {
    const fields = { contratacao: 'Contrato A', itemContrato: '', justificativa: 'Interno' };
    const old = createPublicDemandProjection('old', fields);
    const enabled = createPublicDemandProjection('new', fields, true, { includeContractSummary: true });
    expect(old).not.toHaveProperty('contratacao');
    expect(old).not.toHaveProperty('itemContrato');
    expect(enabled).toMatchObject({ contratacao: 'Contrato A', itemContrato: '' });
    expect(enabled).not.toHaveProperty('justificativa');
    const [oldRecord, newRecord] = publicDashboardRecords([old, enabled]);
    expect(oldRecord.campos).not.toHaveProperty('contratacao');
    expect(newRecord.campos).toMatchObject({ contratacao: 'Contrato A', itemContrato: '' });
  });

  it('publishes spreadsheet details when enabled and distinguishes pending data from empty fields', () => {
    const fields = {
      codigoDemanda: 'SIGED-123', notaEmpenho: 'NE-1', ordemServico: 'OS-1',
      justificativa: 'Descrição pública', normaLegal: 'fora da planilha'
    };
    const old = createPublicDemandProjection('old', fields);
    const projection = createPublicDemandProjection('new', fields, true, { includeSpreadsheetDetails: true });
    const empty = createPublicDemandProjection('empty', {}, true, { includeSpreadsheetDetails: true });
    expect(old).not.toHaveProperty('codigoDemanda');
    expect(projection).toMatchObject({
      codigoDemanda: 'SIGED-123', notaEmpenho: 'NE-1', ordemServico: 'OS-1',
      justificativa: 'Descrição pública'
    });
    expect(projection).not.toHaveProperty('normaLegal');
    const [oldRecord, newRecord, emptyRecord] = publicDashboardRecords([old, projection, empty]);
    expect(oldRecord.campos.codigoDemanda).toBe('Aguardando sincronização');
    expect(newRecord.campos.justificativa).toBe('Descrição pública');
    expect(emptyRecord.campos.codigoDemanda).toBe('');
  });

  it('distinguishes an unsynchronized commitment amount from an explicitly empty or zero amount', () => {
    const old = createPublicDemandProjection('old', { valorEmpenhadoCentavos: 12345 });
    const empty = createPublicDemandProjection('empty', {}, true, { includeCommitmentAmount: true });
    const zero = createPublicDemandProjection('zero', { valorEmpenhadoCentavos: 0 }, true, { includeCommitmentAmount: true });
    expect(old).not.toHaveProperty('valorEmpenhadoCentavos');
    expect(empty.valorEmpenhadoCentavos).toBeNull();
    expect(zero.valorEmpenhadoCentavos).toBe(0);
    const [oldRecord, emptyRecord, zeroRecord] = publicDashboardRecords([old, empty, zero]);
    expect(oldRecord.publicCommitmentPending).toBe(true);
    expect(emptyRecord.campos.valorEmpenhadoCentavos).toBeNull();
    expect(zeroRecord.campos.valorEmpenhadoCentavos).toBe(0);
  });

  describe('publicDashboardRecords', () => {
    it('adapts published spreadsheet fields for the shared dashboard', () => {
      expect(publicDashboardRecords([{
        id: 'publica-1',
        schemaVersion: 2,
        ano: '2026',
        unidade: 'Unidade A',
        area: 'Área A',
        situacao: 'Suspenso',
        natureza: 'PROJETO',
        urgente: true,
        prazoUrgencia: '2026-12-15',
        valorEstimadoCentavos: 123450,
        objeto: 'Objeto público',
        justificativa: 'Justificativa publicada'
      }])).toEqual([{
        id: 'publica-1',
        ativo: true,
        publicCommitmentPending: true,
        campos: {
          anoOrcamento: '2026',
          unidade: 'Unidade A',
          area: 'Área A',
          objetoSistema: 'Objeto público',
          statusOrcamento: 'Suspensa',
          tipoDespesa: 'PROJETO',
          codigoDemanda: 'Aguardando sincronização',
          notaEmpenho: 'Aguardando sincronização',
          ordemServico: 'Aguardando sincronização',
          justificativa: 'Justificativa publicada',
          planoInterno: 'Aguardando sincronização',
          urgente: true,
          prazoUrgencia: '2026-12-15',
          valorEstimadoCentavos: 123450
        }
      }]);
      expect(publicDashboardRecords([])).toEqual([]);
    });

    it('preserves the distinction between absent and empty economic categories', () => {
      const [old, synced] = publicDashboardRecords([
        { id: 'old' },
        { id: 'synced', categoriaEconomica: '' }
      ]);
      expect(old.campos).not.toHaveProperty('categoriaEconomica');
      expect(synced.campos.categoriaEconomica).toBe('');
    });

    it('only publishes internal plan when enabled and distinguishes unsynchronized from empty', () => {
      const old = createPublicDemandProjection('old', { planoInterno: 'PI 123' });
      const synced = createPublicDemandProjection('synced', { planoInterno: 'PI 123' }, true, { includeInternalPlan: true });
      const empty = createPublicDemandProjection('empty', {}, true, { includeInternalPlan: true });
      expect(old).not.toHaveProperty('planoInterno');
      expect(synced.planoInterno).toBe('PI 123');
      const [oldRecord, syncedRecord, emptyRecord] = publicDashboardRecords([old, synced, empty]);
      expect(oldRecord.campos.planoInterno).toBe('Aguardando sincronização');
      expect(syncedRecord.campos.planoInterno).toBe('PI 123');
      expect(emptyRecord.campos.planoInterno).toBe('');
    });
  });
});
