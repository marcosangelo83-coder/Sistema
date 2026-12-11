import { deriveUnitHierarchy, unitScope } from './unit-hierarchy.js';

export function prepareUnitSync(imported, existing, profiles, stateChange = null) {
  const parsed = deriveUnitHierarchy(imported.map((record) => ({
    id: record.id,
    ativo: true,
    campos: record.fields
  })));
  const existingBySigla = new Map();
  for (const record of existing) {
    const sigla = String(record.campos?.sigla ?? '').trim();
    if (!sigla) continue;
    if (existingBySigla.has(sigla)) throw new Error(`Há mais de uma área cadastrada com a sigla "${sigla}".`);
    existingBySigla.set(sigla, record);
  }
  const seen = new Set();
  const units = parsed.map((record, index) => {
    const { sigla, orgaoOrigem, unidadeOrcamentaria } = record.campos;
    if (seen.has(sigla)) throw new Error(`A sigla "${sigla}" está duplicada na planilha.`);
    seen.add(sigla);
    if (!sigla.startsWith(`${orgaoOrigem}-${unidadeOrcamentaria}-`)) {
      throw new Error(`A sigla "${sigla}" não corresponde ao órgão e à unidade orçamentária.`);
    }
    const previous = existingBySigla.get(sigla);
    if (previous && (previous.campos?.orgaoOrigem !== orgaoOrigem
      || previous.campos?.unidadeOrcamentaria !== unidadeOrcamentaria)) {
      throw new Error(`A sigla "${sigla}" já pertence a outro órgão ou unidade orçamentária.`);
    }
    const campos = { ...previous?.campos, ...record.campos };
    const changed = !previous || ['orgaoOrigem', 'unidadeOrcamentaria', 'nivel', 'sigla', 'unidade', 'unidadePai']
      .some((key) => String(previous.campos?.[key] ?? '') !== String(campos[key] ?? ''));
    return { previous, sourceRow: imported[index].sourceRow, campos, changed };
  });
  const bySigla = new Map(units.map((unit) => [unit.campos.sigla, unit]));
  const resulting = units.map(({ previous, campos }) => ({
    ativo: stateChange && previous?.id === stateChange.id ? stateChange.active : (previous?.ativo ?? true),
    campos
  }));
  const scopeUpdates = [];
  for (const profile of profiles) {
    if (!profile.usuarioId || profile.perfil === 'ADMINISTRADOR') continue;
    const root = bySigla.get(profile.unidadeId);
    if (!root || (root.previous?.ativo === false
      && !(root.previous.id === stateChange?.id && stateChange.active))) {
      throw new Error(`A área "${profile.unidadeId}" do perfil ${profile.id} está ausente ou inativa na planilha.`);
    }
    const scope = unitScope(profile.unidadeId, resulting);
    const current = Array.isArray(profile.unidadesPermitidas) ? profile.unidadesPermitidas : [];
    if (scope.length !== current.length || scope.some((item) => !current.includes(item))) {
      scopeUpdates.push({ profile, scope });
    }
  }
  return {
    units,
    scopeUpdates,
    inserted: units.filter((unit) => !unit.previous).length,
    updated: units.filter((unit) => unit.previous && unit.changed).length,
    absent: existing.filter((record) => record.campos?.sigla && !seen.has(record.campos.sigla)).length
  };
}
