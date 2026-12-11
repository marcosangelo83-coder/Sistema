import { describe, expect, it } from 'vitest';
import { validateBudgetLink } from '../src/services/budget-link.js';
import { buildAccessProfile } from '../src/services/access-profiles.js';
import { deriveUnitHierarchy, unitScope } from '../src/services/unit-hierarchy.js';
import { filterBudgetRecords } from '../src/views/budget-view.js';

const unit = (unidade, unidadePai = '', ativo = true) => ({ ativo, campos: { unidade, unidadePai } });

describe('unit hierarchy', () => {
  const units = [
    unit('Diretoria'),
    unit('Coordenação A', 'Diretoria'),
    unit('Divisão A1', 'Coordenação A'),
    unit('Coordenação B', 'Diretoria'),
    unit('Divisão inativa', 'Coordenação A', false),
    unit('Outra Diretoria')
  ];

  it('includes the unit and all active descendants only', () => {
    expect(unitScope('Coordenação A', units)).toEqual(['Coordenação A', 'Divisão A1']);
    expect(unitScope('Diretoria', units)).toEqual([
      'Diretoria', 'Coordenação A', 'Coordenação B', 'Divisão A1'
    ]);
  });

  it('identifies units by sigla when present', () => {
    const bySigla = [
      { ativo: true, campos: { sigla: 'A', unidade: 'Nome A', unidadePai: '' } },
      { ativo: true, campos: { sigla: 'A-B', unidade: 'Nome B', unidadePai: 'A' } }
    ];
    expect(unitScope('A', bySigla)).toEqual(['A', 'A-B']);
  });

  it('survives cycles and unknown units', () => {
    const cyclic = [unit('X', 'Y'), unit('Y', 'X')];
    expect(unitScope('X', cyclic)).toEqual(['X', 'Y']);
    expect(unitScope('Inexistente', units)).toEqual(['Inexistente']);
    expect(unitScope('', units)).toEqual([]);
  });

  const normalizedUnit = (sigla, nivel, overrides = {}) => ({
    ativo: true,
    campos: {
      orgaoOrigem: 'Órgão A',
      unidadeOrcamentaria: 'UO 1',
      nivel,
      sigla,
      unidade: `Descrição ${sigla}`,
      unidadePai: 'valor legado',
      ...overrides
    }
  });

  it('derives immediate parents by exact sigla prefix within the same organization and budget unit', () => {
    const records = [
      normalizedUnit('A', 1),
      normalizedUnit('A-B', 2),
      normalizedUnit('A-B-C', 3),
      normalizedUnit('A', 1, { orgaoOrigem: 'Órgão B' }),
      normalizedUnit('AB', 1),
      normalizedUnit('AB-X', 2)
    ];

    const result = deriveUnitHierarchy(records);

    expect(result.map(({ campos }) => campos.unidadePai)).toEqual(['', 'A', 'A-B', '', '', 'AB']);
    expect(result).not.toBe(records);
    expect(result[0]).not.toBe(records[0]);
    expect(records[0].campos.unidadePai).toBe('valor legado');
  });

  it('rejects missing or inactive parents', () => {
    expect(() => deriveUnitHierarchy([normalizedUnit('A-B', 2)]))
      .toThrow(/Pai ausente/);
    const inactiveParent = normalizedUnit('A', 1);
    inactiveParent.ativo = false;
    expect(() => deriveUnitHierarchy([inactiveParent, normalizedUnit('A-B', 2)]))
      .toThrow(/Pai ausente/);
    expect(() => deriveUnitHierarchy([
      normalizedUnit('A', 1, { unidadeOrcamentaria: 'UO 2' }),
      normalizedUnit('A-B', 2)
    ])).toThrow(/Pai ausente/);
  });

  it('rejects duplicate siglas and invalid levels', () => {
    expect(() => deriveUnitHierarchy([
      normalizedUnit('A', 1),
      normalizedUnit('A', 1)
    ])).toThrow(/Sigla duplicada/);
    expect(() => deriveUnitHierarchy([normalizedUnit('A', 4)]))
      .toThrow(/Nível inválido/);
  });

  it('reports ambiguous active parents', () => {
    const parent = normalizedUnit('A', 1);
    const duplicateParent = normalizedUnit('A', 1, { unidadeOrcamentaria: 'UO 2' });
    duplicateParent.campos.unidadeOrcamentaria = parent.campos.unidadeOrcamentaria;
    expect(() => deriveUnitHierarchy([parent, duplicateParent, normalizedUnit('A-B', 2)]))
      .toThrow(/Pai ambíguo/);
  });
});

describe('budget link validation', () => {
  it('requires the identifier matching the link type', () => {
    expect(validateBudgetLink({})).toBeNull();
    expect(validateBudgetLink({ vinculoOrcamentario: 'PI' })).toMatch(/Plano Interno/);
    expect(validateBudgetLink({ vinculoOrcamentario: 'PI', planoInterno: 'PI123' })).toBeNull();
    expect(validateBudgetLink({ vinculoOrcamentario: 'EMPENHO', ordemServico: 'OS1' })).toMatch(/Empenho/);
    expect(validateBudgetLink({ vinculoOrcamentario: 'X' })).toMatch(/inválido/);
  });
});

describe('filtros da visão orçamentária', () => {
  const limits = [
    { id: 'a', campos: { exercicio: '2026', unidadeResponsavel: 'SEGES', acao: 'A', orcamentoAtualizadoCentavos: 10000 } },
    { id: 'b', campos: { exercicio: '2025', unidadeResponsavel: 'OUTRA', acao: 'B', orcamentoAtualizadoCentavos: 20000 } }
  ];
  const reservations = [
    { id: 'r1', campos: { limiteId: 'a', demandaId: 'd', justificativa: 'Computadores' } },
    { id: 'r2', campos: { limiteId: 'a', justificativa: 'Computadores' } },
    { id: 'r3', campos: { limiteId: 'ausente', justificativa: 'Computadores' } }
  ];
  const management = { limits, reservations, linkages: [], movements: [] };

  it('mantém registros sem limite quando não há filtros', () => {
    const result = filterBudgetRecords(management, [], '', '', '');
    expect(result.limits).toEqual(limits);
    expect(result.metricLimits).toEqual(limits);
    expect(result.reservations).toEqual(reservations);
  });

  it('associa resultados ao limite uma única vez para os indicadores e respeita os filtros comuns', () => {
    const result = filterBudgetRecords(management, [], 'computadores', '2026', 'SEGES');
    expect(result.limits).toEqual([]);
    expect(result.metricLimits).toEqual([limits[0]]);
    expect(result.reservations).toEqual(reservations.slice(0, 2));
    const otherYear = filterBudgetRecords(management, [], 'computadores', '2025', '');
    expect(otherYear.metricLimits).toEqual([]);
    expect(otherYear.reservations).toEqual([]);
  });
});

describe('access profile construction', () => {
  const units = [unit('Diretoria'), unit('Coordenação A', 'Diretoria')];

  it('derives permitted units from the hierarchy for scoped profiles', () => {
    const { uid, data } = buildAccessProfile(
      { uid: 'abc', nome: 'Ana', perfil: 'GESTOR', unidadeBase: 'Diretoria' },
      units
    );
    expect(uid).toBe('abc');
    expect(data.unidadesPermitidas).toEqual(['Diretoria', 'Coordenação A']);
    expect(data.ativo).toBe(true);
  });

  it('keeps administrators unscoped and rejects incomplete scoped profiles', () => {
    const admin = buildAccessProfile({ uid: 'a', nome: 'Admin', perfil: 'ADMINISTRADOR' }, units);
    expect(admin.data.unidadesPermitidas).toEqual([]);
    expect(() => buildAccessProfile({ uid: 'a', nome: 'X', perfil: 'COORDENADOR' }, units))
      .toThrow(/unidade/);
    expect(() => buildAccessProfile({ uid: 'a', nome: 'X', perfil: 'OUTRO' }, units))
      .toThrow(/Perfil/);
  });
});
