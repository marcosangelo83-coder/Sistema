import { describe, expect, it } from 'vitest';
import {
  allowedUnitNames,
  canCreateDemand,
  canManageBudget,
  canManageDemand
} from '../src/services/demand-permissions.js';

describe('demand permissions', () => {
  const record = { campos: { unidade: 'Diretoria Alfa' } };

  it('lets an administrator manage all demand units', () => {
    expect(canCreateDemand({ perfil: 'ADMINISTRADOR' })).toBe(true);
    expect(canManageDemand({ perfil: 'ADMINISTRADOR' }, record)).toBe(true);
  });

  it('limits scoped profiles to their provisioned unit names', () => {
    const profile = {
      perfil: 'COORDENADOR',
      unidadesPermitidas: ['Diretoria Alfa', 'Coordenação Beta']
    };
    expect(allowedUnitNames(profile)).toHaveLength(2);
    expect(canCreateDemand(profile)).toBe(true);
    expect(canManageDemand(profile, record)).toBe(true);
    expect(canManageDemand(profile, { campos: { unidade: 'Unidade Externa' } })).toBe(false);
  });

  it('keeps profiles without an explicit unit scope read-only', () => {
    expect(canCreateDemand({ perfil: 'GESTOR' })).toBe(false);
    expect(canManageDemand({ perfil: 'GESTOR' }, record)).toBe(false);
  });

  it('uses the organizational scope for users and reserves budget operations to administrators', () => {
    const user = { perfil: 'USUARIO', unidadesPermitidas: ['Diretoria Alfa'] };
    expect(canManageDemand(user, record)).toBe(true);
    expect(canManageDemand(user, { campos: { unidade: 'Outra' } })).toBe(false);
    expect(canManageBudget(user)).toBe(false);
    expect(canManageBudget({ perfil: 'GESTOR' })).toBe(false);
    expect(canManageBudget({ perfil: 'ADMINISTRADOR' })).toBe(true);
  });
});
