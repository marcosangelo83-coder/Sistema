import { describe, expect, it } from 'vitest';
import { prepareUnitSync } from '../src/services/unit-sync.js';
import { validatedUnitScope } from '../src/services/unit-hierarchy.js';

const fields = (sigla, nivel) => ({
  orgaoOrigem: 'MGI',
  unidadeOrcamentaria: 'SEGES',
  nivel: String(nivel),
  sigla,
  unidade: sigla
});
const row = (sigla, nivel) => ({ fields: fields(sigla, nivel) });
const stored = (id, sigla, nivel, extra = {}) => ({ id, ativo: true, campos: { ...fields(sigla, nivel), ...extra } });

describe('sincronização das áreas', () => {
  const rows = [
    row('MGI-SEGES-CENTRAL', 1),
    row('MGI-SEGES-CENTRAL-CGGAC', 2),
    row('MGI-SEGES-CENTRAL-CGGAC-COFIN', 3),
    row('MGI-SEGES-GABINETE', 1),
    row('MGI-SEGES-CGCOM', 1)
  ];

  it('concilia pela sigla, preserva dados e recalcula apenas perfis vinculados', () => {
    const existing = [
      stored('estavel', 'MGI-SEGES-CENTRAL', 1, { observacao: 'preservar' }),
      stored('fora', 'MGI-SEGES-ANTIGA', 1)
    ];
    const profiles = [
      { id: 'vinculado', usuarioId: 'u', perfil: 'USUARIO', unidadeId: 'MGI-SEGES-CENTRAL', unidadesPermitidas: ['MGI-SEGES-CENTRAL'] },
      { id: 'legado', perfil: 'GESTOR', unidadeId: 'MGI-SEGES-CENTRAL', unidadesPermitidas: ['MGI-SEGES-CENTRAL'] }
    ];
    const plan = prepareUnitSync(rows, existing, profiles);
    expect(plan.units[0].previous.id).toBe('estavel');
    expect(plan.units[0].campos.observacao).toBe('preservar');
    expect(plan.absent).toBe(1);
    expect(plan.scopeUpdates).toHaveLength(1);
    expect(plan.scopeUpdates[0].scope).toEqual([
      'MGI-SEGES-CENTRAL', 'MGI-SEGES-CENTRAL-CGGAC', 'MGI-SEGES-CENTRAL-CGGAC-COFIN'
    ]);
  });

  it('recusa duplicatas e áreas vinculadas ausentes em vez de alterar escopos silenciosamente', () => {
    expect(() => prepareUnitSync(rows, [
      stored('a', 'MGI-SEGES-CENTRAL', 1),
      stored('b', 'MGI-SEGES-CENTRAL', 1)
    ], [])).toThrow(/mais de uma/);
    expect(() => prepareUnitSync(rows, [], [
      { id: 'p', usuarioId: 'u', perfil: 'USUARIO', unidadeId: 'MGI-SEGES-OUTRA' }
    ])).toThrow(/ausente/);
  });

  it('limita o alcance ao ramo e rejeita sigla ambígua entre órgãos', () => {
    const units = rows.map((item, index) => ({ id: String(index), ativo: true, campos: item.fields }));
    expect(validatedUnitScope('MGI-SEGES-GABINETE', 'MGI', 'SEGES', units))
      .toEqual(['MGI-SEGES-GABINETE']);
    units.push({ ativo: true, campos: { ...fields('MGI-SEGES-GABINETE', 1), orgaoOrigem: 'OUTRO' } });
    expect(() => validatedUnitScope('MGI-SEGES-GABINETE', 'MGI', 'SEGES', units)).toThrow(/não é única/);
  });
});
