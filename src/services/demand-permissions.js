export function isAdministrator(profile) {
  return profile?.perfil === 'ADMINISTRADOR';
}

export function allowedUnitNames(profile) {
  return Array.isArray(profile?.unidadesPermitidas)
    ? profile.unidadesPermitidas.filter((unit) => typeof unit === 'string' && unit.trim())
    : [];
}

export function canCreateDemand(profile) {
  return isAdministrator(profile)
    || (['USUARIO', 'GESTOR', 'COORDENADOR'].includes(profile?.perfil) && allowedUnitNames(profile).length > 0);
}

export function canManageDemand(profile, record) {
  if (isAdministrator(profile)) return true;
  return Boolean(
    record
    && ['USUARIO', 'GESTOR', 'COORDENADOR'].includes(profile?.perfil)
    && allowedUnitNames(profile).includes(record.campos?.unidade)
  );
}

export const BUDGET_FIELD_KEYS = [
  'vinculoOrcamentario',
  'orcamentoId',
  'planoInterno',
  'ordemServico',
  'notaEmpenho',
  'valorEmpenhadoCentavos'
];

/** Somente ADMINISTRADOR pode definir ou alterar vínculos orçamentários. */
export function canManageBudget(profile) {
  return isAdministrator(profile);
}
