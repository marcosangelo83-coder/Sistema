/** Retorna a unidade informada e todas as subordinadas (identificadas pela sigla), ignorando cadastros inativos e ciclos. */
export function unitScope(rootUnit, unitRecords) {
  const root = String(rootUnit ?? '').trim();
  if (!root) return [];

  const childrenByParent = new Map();
  for (const record of unitRecords) {
    if (record.ativo === false) continue;
    const name = String(record.campos?.sigla || record.campos?.unidade || '').trim();
    const parent = String(record.campos?.unidadePai ?? '').trim();
    if (!name || !parent) continue;
    if (!childrenByParent.has(parent)) childrenByParent.set(parent, []);
    childrenByParent.get(parent).push(name);
  }

  const scope = [root];
  const seen = new Set(scope);
  for (let index = 0; index < scope.length; index += 1) {
    for (const child of childrenByParent.get(scope[index]) ?? []) {
      if (seen.has(child)) continue;
      seen.add(child);
      scope.push(child);
    }
  }
  return scope;
}

/** Deriva unidadePai a partir da sigla e valida a hierarquia de unidades. */
export function deriveUnitHierarchy(unitRecords) {
  if (!Array.isArray(unitRecords)) {
    throw new TypeError('Os registros de unidades devem ser informados em uma lista.');
  }

  const entries = unitRecords.map((record, index) => {
    const campos = record?.campos ?? {};
    return {
      record,
      campos,
      index,
      orgaoOrigem: String(campos.orgaoOrigem ?? '').trim(),
      unidadeOrcamentaria: String(campos.unidadeOrcamentaria ?? '').trim(),
      sigla: String(campos.sigla ?? '').trim(),
      nivel: Number(campos.nivel),
      active: record?.ativo !== false
    };
  });
  const errors = [];
  const byIdentity = new Map();
  const derivedParents = new Map();

  for (const entry of entries) {
    if (!entry.record || typeof entry.record !== 'object') {
      errors.push(`Registro ${entry.index + 1} inválido.`);
      continue;
    }

    if (!Number.isInteger(entry.nivel) || entry.nivel < 1 || entry.nivel > 3) {
      errors.push(`Nível inválido no registro ${entry.index + 1}: ${entry.campos.nivel ?? ''}.`);
    }
    if (!entry.sigla) {
      errors.push(`Sigla ausente no registro ${entry.index + 1}.`);
    }
    if (!entry.orgaoOrigem || !entry.unidadeOrcamentaria) {
      errors.push(`Órgão de origem ou unidade orçamentária ausente no registro ${entry.index + 1}.`);
    }

    const identity = JSON.stringify([
      entry.orgaoOrigem,
      entry.unidadeOrcamentaria,
      entry.sigla
    ]);
    if (!byIdentity.has(identity)) byIdentity.set(identity, []);
    byIdentity.get(identity).push(entry);
  }

  for (const duplicates of byIdentity.values()) {
    if (duplicates.length > 1) {
      const { orgaoOrigem, unidadeOrcamentaria, sigla } = duplicates[0];
      errors.push(
        `Sigla duplicada "${sigla}" no órgão "${orgaoOrigem}" e unidade orçamentária "${unidadeOrcamentaria}".`
      );
    }
  }

  for (const entry of entries) {
    if (!Number.isInteger(entry.nivel) || entry.nivel < 1 || entry.nivel > 3) continue;

    if (entry.nivel === 1) {
      derivedParents.set(entry.index, '');
      continue;
    }

    const separator = entry.sigla.lastIndexOf('-');
    const parentSigla = separator > 0 && separator < entry.sigla.length - 1
      ? entry.sigla.slice(0, separator)
      : '';
    const parents = entries.filter((candidate) =>
      candidate.active
      && candidate.orgaoOrigem === entry.orgaoOrigem
      && candidate.unidadeOrcamentaria === entry.unidadeOrcamentaria
      && candidate.nivel === entry.nivel - 1
      && candidate.sigla === parentSigla
    );

    if (!parentSigla || parents.length === 0) {
      errors.push(`Pai ausente para a unidade "${entry.sigla}" (registro ${entry.index + 1}).`);
    } else if (parents.length > 1) {
      errors.push(`Pai ambíguo para a unidade "${entry.sigla}" (registro ${entry.index + 1}).`);
    } else {
      derivedParents.set(entry.index, parents[0].sigla);
    }
  }

  if (errors.length) {
    throw new Error(`Inconsistências na hierarquia de unidades: ${errors.join(' ')}`);
  }

  return entries.map(({ record, campos, index }) => ({
    ...record,
    campos: { ...campos, unidadePai: derivedParents.get(index) }
  }));
}

export function validatedUnitScope(area, orgao, unidade, unitRecords) {
  const active = unitRecords.filter((record) => record.ativo !== false);
  const group = active.filter((record) => record.campos?.orgaoOrigem === orgao
    && record.campos?.unidadeOrcamentaria === unidade);
  if (group.filter((record) => record.campos?.sigla === area).length !== 1) {
    throw new Error('A área selecionada não é única e ativa no órgão e na unidade.');
  }
  if (group.some((record) => !String(record.campos?.sigla ?? '').startsWith(`${orgao}-${unidade}-`))) {
    throw new Error('Há siglas incompatíveis com o órgão e a unidade.');
  }
  const hierarchy = deriveUnitHierarchy(group);
  const scope = unitScope(area, hierarchy);
  for (const sigla of scope) {
    if (active.filter((record) => record.campos?.sigla === sigla).length !== 1) {
      throw new Error(`A sigla "${sigla}" não é única entre as áreas ativas.`);
    }
  }
  return scope;
}
