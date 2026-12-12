import { describe, expect, it } from 'vitest';
import { getDataset } from '../src/config/datasets.js';
import { filterRecords } from '../src/views/records-view.js';

describe('filtros do cadastro de iniciativas', () => {
  const dataset = getDataset('demandas');
  const records = [
    { id: '1', campos: { unidade: 'Alpha', objetoSistema: 'Sistema X', urgente: true } },
    { id: '2', campos: { unidade: 'Beta', objetoSistema: 'Sistema X', urgente: false } },
    { id: '3', ativo: false, campos: { unidade: 'Alpha', objetoSistema: 'Sistema Y', urgente: true } }
  ];

  it('combina busca, múltiplas seleções e visibilidade de inativos', () => {
    const selections = { unidade: new Set(['Alpha']), urgente: new Set(['true']) };
    expect(filterRecords(dataset, records, 'sistema', false, selections).map(({ id }) => id)).toEqual(['1']);
    expect(filterRecords(dataset, records, 'sistema', true, selections).map(({ id }) => id)).toEqual(['1', '3']);
    expect(filterRecords(dataset, records, 'sistema y', true, selections).map(({ id }) => id)).toEqual(['3']);
  });

  it('mantém a busca anterior e não restringe filtros sem seleção', () => {
    expect(filterRecords(dataset, records, 'SISTEMA X', false, { unidade: new Set() })
      .map(({ id }) => id)).toEqual(['1', '2']);
  });
});
