import { describe, expect, it, vi } from 'vitest';
import {
  MISSING_VALUE,
  dashboardAmount,
  dashboardCategoryTotals,
  dashboardPercentage,
  estimatedAmountsByGroup,
  estimatedContribution,
  filterDashboardRecords,
  statusAmountsByGroup,
  summarizeDashboard
} from '../src/services/dashboard-report.js';
import { PRIVATE_COLUMNS } from '../src/views/dashboard-view.js';
import { normalizeDemandStatus } from '../src/services/demand-status.js';
import { getDataset } from '../src/config/datasets.js';
import { valuesFromForm } from '../src/views/records-view.js';

const records = [
  { campos: { anoOrcamento: '2026', unidade: 'A', area: 'TI', contratacao: 'Contrato 1', itemContrato: 'Item 1', statusOrcamento: 'A empenhar', categoriaEconomica: 'Despesas Correntes', valorEstimadoCentavos: 10001 } },
  { campos: { anoOrcamento: '2026', unidade: 'A', area: 'Gestão', contratacao: 'Contrato 1', itemContrato: 'Item 1', statusOrcamento: 'A empenhar', categoriaEconomica: 'Despesas de Capital', valorEstimadoCentavos: 20002 } },
  { campos: { anoOrcamento: '2025', unidade: 'B', contratacao: 'Contrato 2', statusOrcamento: 'A empenhar', categoriaEconomica: '', valorEstimadoCentavos: 30003 } }
];

describe('relatórios da visão geral', () => {
  it('inclui as 15 colunas da planilha e a classificação na tabela analítica restrita', () => {
    expect(PRIVATE_COLUMNS.map(([key]) => key)).toEqual([
      'anoOrcamento', 'unidade', 'area', 'statusOrcamento', 'valorEstimadoCentavos',
      'codigoDemanda', 'objetoSistema', 'categoriaEconomica', 'contratacao', 'itemContrato',
      'notaEmpenho', 'valorEmpenhadoCentavos', 'ordemServico', 'planoInterno', 'justificativa', 'tipoDespesa'
    ]);
  });

  it('combina seleção múltipla, filtros de coluna e busca, inclusive valores não informados', () => {
    const selections = { unidade: new Set(['A', 'B']), area: new Set(['TI', MISSING_VALUE]) };
    expect(filterDashboardRecords(records, selections, { anoOrcamento: '2026' }, 'contrato 1', ['contratacao']))
      .toEqual([records[0]]);
    expect(filterDashboardRecords(records, selections, {}, '', ['unidade'])).toEqual([records[0], records[2]]);
    expect(filterDashboardRecords(records, { unidade: new Set() }, {}, '', ['unidade'])).toHaveLength(3);
  });

  it('exige uma classificação válida ao salvar o cadastro sem alterar a importação legada', () => {
    const dataset = getDataset('demandas');
    const type = dataset.fields.find((field) => field.key === 'tipoDespesa');
    expect(type.required).toBe(true);
    vi.stubGlobal('FormData', class {
      constructor(form) { this.form = form; }
      get(key) { return this.form[key] ?? null; }
      has(key) { return Object.hasOwn(this.form, key); }
    });
    try {
      expect(() => valuesFromForm({}, dataset)).toThrow('Selecione o Tipo de Iniciativa');
      expect(() => valuesFromForm({ tipoDespesa: 'OUTRO' }, dataset)).toThrow('Selecione o Tipo de Iniciativa');
      expect(valuesFromForm({ tipoDespesa: 'PROJETO' }, dataset).tipoDespesa).toBe('PROJETO');
      expect(valuesFromForm({ tipoDespesa: 'DESPESA_CONTINUADA' }, dataset).tipoDespesa).toBe('DESPESA_CONTINUADA');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('agrupa variantes do status da planilha sem usar a situação antiga', () => {
    const items = [
      { campos: { statusOrcamento: 'Empenhado', statusDemanda: 'CANCELADA' } },
      { campos: { statusOrcamento: 'Empenhada', statusDemanda: 'SUSPENSA' } },
      { campos: { statusOrcamento: 'Cancelado', statusDemanda: 'CONCLUIDA' } }
    ];
    expect(filterDashboardRecords(items, { statusOrcamento: new Set(['Empenhada']) }, {}, '', ['statusOrcamento']))
      .toEqual(items.slice(0, 2));
    expect(summarizeDashboard(items, ['statusOrcamento']).map((item) => [item.values[0], item.count]))
      .toEqual([['Cancelada', 1], ['Empenhada', 2]]);
  });

  it('conserva status históricos e normaliza as variantes conhecidas', () => {
    expect(['A empenha', 'A empenhar', 'aprovado', 'EM_ANALISE', 'em andamento', 'Empenhado', 'Cancelado', 'Suspenso', 'Entregue', 'Em elaboração']
      .map(normalizeDemandStatus)).toEqual([
      'Aprovada', 'Aprovada', 'Aprovada', 'Em análise', 'Em andamento', 'Empenhada', 'Cancelada', 'Suspensa', 'Entregue', 'Em elaboração'
    ]);
  });

  it('calcula os desdobramentos do empenhado e subtrai o cancelado do aprovado', () => {
    const items = [
      { campos: { unidade: 'A', statusOrcamento: 'A empenhar', valorEstimadoCentavos: 10001 } },
      { campos: { unidade: 'A', statusOrcamento: 'Empenhado', valorEstimadoCentavos: 99999, valorEmpenhadoCentavos: 20002 } },
      { campos: { unidade: 'A', statusOrcamento: 'Em andamento', valorEmpenhadoCentavos: 30003 } },
      { campos: { unidade: 'A', statusOrcamento: 'Cancelada', valorEmpenhadoCentavos: 40004 } },
      { campos: { unidade: 'A', statusOrcamento: 'Suspenso', valorEmpenhadoCentavos: 50005 } },
      { campos: { unidade: 'A', statusOrcamento: 'Entregue', valorEmpenhadoCentavos: 60006 } },
      { campos: { unidade: 'B', statusOrcamento: 'A empenhar', valorEstimadoCentavos: 80000 } }
    ];
    const filtered = filterDashboardRecords(items, { unidade: new Set(['A']) }, {}, '', []);
    const amounts = statusAmountsByGroup(filtered, ['unidade']).get('["A"]');
    expect(amounts.get('Aprovada').total).toBe(10001n);
    expect(amounts.get('Empenhada').total).toBe(200020n);
    expect(amounts.get('Em andamento').total).toBe(30003n);
    expect(amounts.get('Cancelada').total).toBe(40004n);
    expect(amounts.get('Suspensa').total).toBe(50005n);
    expect(amounts.get('Entregue').total).toBe(60006n);
    expect(estimatedAmountsByGroup(filtered, ['unidade']).get('["A"]').get('total').total).toBe(-30003n);
    expect(summarizeDashboard(filtered, ['unidade'])[0].total).toBe(-30003n);
  });

  it('agrupa valores antigos como aprovados e apresenta análise sem incluí-la no total aprovado', () => {
    const items = [
      { campos: { statusOrcamento: 'A empenha', valorEstimadoCentavos: 10000 } },
      { campos: { statusOrcamento: 'A empenhar', valorEstimadoCentavos: 20000 } },
      { campos: { statusOrcamento: 'Aprovada', valorEstimadoCentavos: 30000 } },
      { campos: { statusOrcamento: 'Em análise', valorEstimadoCentavos: 40000 } }
    ];
    expect(filterDashboardRecords(items, { statusOrcamento: new Set(['Aprovada']) }, {}, '', []))
      .toEqual(items.slice(0, 3));
    const totals = statusAmountsByGroup(items, []).get('[]');
    expect(totals.get('Aprovada').total).toBe(60000n);
    expect(totals.get('Em análise').total).toBe(40000n);
    expect(estimatedAmountsByGroup(items, []).get('[]').get('total').total).toBe(60000n);
    expect(summarizeDashboard(items, [])[0].total).toBe(60000n);
    expect(estimatedAmountsByGroup([items[3]], []).get('[]').has('total')).toBe(false);
  });

  it('soma valores em análise após filtros e sinaliza valores ausentes e situações pendentes', () => {
    const items = [
      { campos: { unidade: 'A', statusOrcamento: 'Em análise', valorEstimadoCentavos: 12345 } },
      { campos: { unidade: 'A', statusOrcamento: 'EM_ANALISE' } },
      { campos: { unidade: 'A', statusOrcamento: 'Aguardando sincronização' } },
      { campos: { unidade: 'B', statusOrcamento: 'Em análise', valorEstimadoCentavos: 50000 } }
    ];
    const filtered = filterDashboardRecords(items, { unidade: new Set(['A']) }, {}, '', []);
    expect(statusAmountsByGroup(filtered, []).get('[]').get('Em análise')).toEqual({
      total: 12345n, informed: 1, missing: 1, pending: 1, unclassified: 0
    });
  });

  it('sinaliza cancelamentos sem valor, sincronização pendente e situações não classificadas', () => {
    const records = [
      { campos: { statusOrcamento: 'Empenhada', valorEmpenhadoCentavos: null } },
      { campos: { statusOrcamento: 'Em andamento', valorEmpenhadoCentavos: 0 } },
      { publicCommitmentPending: true, campos: { statusOrcamento: 'Entregue' } },
      { campos: { statusOrcamento: 'Em elaboração', valorEstimadoCentavos: 12345 } },
      { campos: { statusOrcamento: 'Aguardando sincronização', valorEstimadoCentavos: 55555 } },
      { campos: { statusOrcamento: 'Cancelada' } }
    ];
    const amount = estimatedAmountsByGroup(records, []).get('[]').get('total');
    expect(amount).toEqual({ total: 0n, informed: 0, missing: 1, pending: 1, unclassified: 1 });
    const committed = statusAmountsByGroup(records, []).get('[]').get('Empenhada');
    expect(committed).toEqual({ total: 0n, informed: 1, missing: 2, pending: 2, unclassified: 1 });
  });

  it('aplica a subtração por grupo e filtro, preservando zero, negativos e valores cancelados pendentes', () => {
    const items = [
      { campos: { unidade: 'A', statusOrcamento: 'Aprovada', valorEstimadoCentavos: 10001 } },
      { campos: { unidade: 'A', statusOrcamento: 'Cancelada', valorEstimadoCentavos: 99999, valorEmpenhadoCentavos: 2500 } },
      { campos: { unidade: 'A', statusOrcamento: 'Cancelada', valorEmpenhadoCentavos: 0 } },
      { publicCommitmentPending: true, campos: { unidade: 'A', statusOrcamento: 'Cancelada' } },
      { campos: { unidade: 'B', statusOrcamento: 'Cancelada', valorEmpenhadoCentavos: 5000 } },
      { campos: { unidade: 'A', statusOrcamento: 'Entregue', valorEmpenhadoCentavos: 70000 } }
    ];
    const groups = estimatedAmountsByGroup(items, ['unidade']);
    expect(groups.get('["A"]').get('total')).toEqual({ total: 7501n, informed: 3, missing: 0, pending: 1, unclassified: 0 });
    expect(groups.get('["B"]').get('total').total).toBe(-5000n);
    expect(summarizeDashboard(items, ['unidade']).map((group) => group.total)).toEqual([7501n, -5000n]);
    const cancelled = filterDashboardRecords(items, { statusOrcamento: new Set(['Cancelada']) }, {}, '', []);
    expect(estimatedAmountsByGroup(cancelled, []).get('[]').get('total').total).toBe(-7500n);
    expect(dashboardAmount(items[5])).toBe(0n);
  });

  it('identifica a parcela de cada demanda e distingue dados ausentes de não sincronizados', () => {
    expect(estimatedContribution({ campos: { statusOrcamento: 'A empenhar', valorEstimadoCentavos: 12345 } }))
      .toEqual({ state: 'informed', value: 12345n });
    expect(estimatedContribution({ campos: { statusOrcamento: 'Cancelada', valorEmpenhadoCentavos: 6789 } }))
      .toEqual({ state: 'informed', value: -6789n });
    expect(estimatedContribution({ campos: { statusOrcamento: 'Cancelada', valorEmpenhadoCentavos: 0 } }))
      .toEqual({ state: 'informed', value: 0n });
    expect(estimatedContribution({ campos: { statusOrcamento: 'Cancelada' } })).toEqual({ state: 'missing' });
    expect(estimatedContribution({ publicCommitmentPending: true, campos: { statusOrcamento: 'Cancelada' } }))
      .toEqual({ state: 'pending' });
    expect(estimatedContribution({ campos: { statusOrcamento: 'Em andamento', valorEmpenhadoCentavos: 10 } }))
      .toEqual({ state: 'excluded' });
    expect(estimatedContribution({ campos: { statusOrcamento: 'Aguardando sincronização' } }))
      .toEqual({ state: 'pending' });
    expect(estimatedContribution({ campos: { statusOrcamento: 'Outro' } })).toEqual({ state: 'unclassified' });
  });

  it('combina filtros de objeto, plano e tipo e resume apenas os registros selecionados', () => {
    const items = [
      { campos: { objetoSistema: 'Sistema A', planoInterno: 'PI 1', tipoDespesa: 'PROJETO', statusOrcamento: 'A empenhar', valorEstimadoCentavos: 10000 } },
      { campos: { objetoSistema: 'Sistema A', planoInterno: 'PI 2', tipoDespesa: 'DESPESA_CONTINUADA', statusOrcamento: 'Empenhada', valorEmpenhadoCentavos: 30000 } },
      { campos: { objetoSistema: 'Sistema B', planoInterno: 'PI 1', tipoDespesa: 'PROJETO', statusOrcamento: 'Entregue', valorEmpenhadoCentavos: 50000 } }
    ];
    const filtered = filterDashboardRecords(items, {
      planoInterno: new Set(['PI 1']), tipoDespesa: new Set(['PROJETO']),
      objetoSistema: new Set(['Sistema A'])
    }, {}, '', []);
    expect(summarizeDashboard(filtered, ['objetoSistema'])).toEqual([
      { values: ['Sistema A'], count: 1, total: 10000n, current: 0n, capital: 0n, other: 10000n }
    ]);
  });

  it('totaliza em centavos por contrato e item sem perder categorias não informadas', () => {
    const groups = summarizeDashboard(records, ['contratacao', 'itemContrato']);
    expect(groups).toEqual([
      { values: ['Contrato 1', 'Item 1'], count: 2, total: 30003n, current: 10001n, capital: 20002n, other: 0n },
      { values: ['Contrato 2', MISSING_VALUE], count: 1, total: 30003n, current: 0n, capital: 0n, other: 30003n }
    ]);
    expect(dashboardPercentage(10001n, 30003n)).toBe('33,33%');
    expect(dashboardPercentage(0n, 0n)).toBe('0,00%');
    expect(dashboardPercentage(-5000n, -7500n)).toBe('66,67%');
    expect(dashboardPercentage(-5000n, 10000n)).toBe('-50,00%');
  });

  it('separa categorias públicas sincronizadas das antigas e contabiliza categorias adicionais', () => {
    const publicRecords = [
      ...records,
      { campos: { statusOrcamento: 'A empenhar', valorEstimadoCentavos: 40000 } },
      { campos: { statusOrcamento: 'A empenhar', categoriaEconomica: 'Outra categoria', valorEstimadoCentavos: 50000 } }
    ];
    const totals = dashboardCategoryTotals(publicRecords, true);
    expect(totals.unsynced).toBe(1);
    expect(totals.capital).toBe(20002n);
    expect(totals.current).toBe(10001n);
    expect(totals.other.map((group) => [group.values[0], group.total])).toEqual([
      [MISSING_VALUE, 30003n], ['Outra categoria', 50000n]
    ]);
  });
});
