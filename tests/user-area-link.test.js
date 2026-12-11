import { beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({ documents: new Map(), writes: [] }));

vi.mock('firebase/firestore', () => ({
  collection: (_db, name) => ({ name }),
  doc: (first, name, id) => typeof first === 'object' && first.name
    ? `${first.name}/audit`
    : `${name}/${id}`,
  serverTimestamp: () => 'timestamp',
  getDocs: vi.fn(),
  getDocFromServer: vi.fn(),
  writeBatch: vi.fn(),
  runTransaction: async (_db, callback) => callback({
    get: async (ref) => ({
      exists: () => fake.documents.has(ref),
      data: () => fake.documents.get(ref)
    }),
    set: (ref, data) => fake.writes.push({ operation: 'set', ref, data }),
    update: (ref, data) => fake.writes.push({ operation: 'update', ref, data })
  })
}));

import { createAccessProfilesService } from '../src/services/access-profiles.js';
import { createRecordsRepository } from '../src/services/records-repository.js';
import { getDataset } from '../src/config/datasets.js';

const units = [
  { id: 'a', ativo: true, campos: { orgaoOrigem: 'MGI', unidadeOrcamentaria: 'SEGES', nivel: '1', sigla: 'MGI-SEGES-CENTRAL' } },
  { id: 'b', ativo: true, campos: { orgaoOrigem: 'MGI', unidadeOrcamentaria: 'SEGES', nivel: '2', sigla: 'MGI-SEGES-CENTRAL-CGGAC' } }
];
const userFields = {
  nomeUsuario: 'Pessoa',
  orgaoOrigem: 'MGI',
  unidadeOrcamentaria: 'SEGES',
  areaLotacao: 'MGI-SEGES-CENTRAL'
};

beforeEach(() => {
  fake.documents.clear();
  fake.writes.length = 0;
  for (const unit of units) fake.documents.set(`unidades/${unit.id}`, unit);
});

describe('vínculo entre usuário, conta e área', () => {
  it('grava o vínculo e o escopo derivado na mesma transação', async () => {
    fake.documents.set('usuarios/u', { ativo: true, campos: userFields });
    await createAccessProfilesService({}).save(
      { uid: 'conta', usuarioId: 'u', nome: 'Pessoa', perfil: 'USUARIO' }, units, 'admin'
    );
    const user = fake.writes.find((write) => write.ref === 'usuarios/u');
    const profile = fake.writes.find((write) => write.ref === 'perfisAcesso/conta');
    expect(user.data['campos.perfilUid']).toBe('conta');
    expect(profile.data.usuarioId).toBe('u');
    expect(profile.data.unidadesPermitidas).toEqual(['MGI-SEGES-CENTRAL', 'MGI-SEGES-CENTRAL-CGGAC']);
    expect(fake.writes.find((write) => write.ref === 'configuracao/estruturaOrganizacional').data.revisao).toBe(1);
  });

  it('não vincula uma segunda conta ao mesmo usuário', async () => {
    fake.documents.set('usuarios/u', { ativo: true, campos: { ...userFields, perfilUid: 'outra' } });
    await expect(createAccessProfilesService({}).save(
      { uid: 'conta', usuarioId: 'u', nome: 'Pessoa', perfil: 'USUARIO' }, units, 'admin'
    )).rejects.toThrow(/outra conta/);
    expect(fake.writes).toEqual([]);
  });

  it('atualiza o escopo da conta ao mudar a área do usuário', async () => {
    fake.documents.set('usuarios/u', { ativo: true, campos: { ...userFields, perfilUid: 'conta' } });
    fake.documents.set('perfisAcesso/conta', { perfil: 'USUARIO', usuarioId: 'u' });
    await createRecordsRepository({}).save(
      getDataset('usuarios'),
      { ...userFields, areaLotacao: 'MGI-SEGES-CENTRAL-CGGAC' },
      'admin', 'u', units
    );
    const profile = fake.writes.find((write) => write.ref === 'perfisAcesso/conta');
    expect(profile.data.unidadeId).toBe('MGI-SEGES-CENTRAL-CGGAC');
    expect(profile.data.unidadesPermitidas).toEqual(['MGI-SEGES-CENTRAL-CGGAC']);
  });

  it('suspende a conta vinculada ao desativar o usuário', async () => {
    const user = { id: 'u', ativo: true, campos: { ...userFields, perfilUid: 'conta' } };
    fake.documents.set('usuarios/u', user);
    fake.documents.set('perfisAcesso/conta', { perfil: 'USUARIO', usuarioId: 'u', ativo: true });
    await createRecordsRepository({}).setActive(getDataset('usuarios'), user, false, 'admin');
    expect(fake.writes.find((write) => write.ref === 'perfisAcesso/conta').data.ativo).toBe(false);
    expect(fake.writes.find((write) => write.ref === 'usuarios/u').data.ativo).toBe(false);
  });

  it('recusa sincronização quando houve alteração organizacional após a prévia', async () => {
    fake.documents.set('configuracao/estruturaOrganizacional', { revisao: 2 });
    const plan = { units: [], scopeUpdates: [], inserted: 0, updated: 0, revision: 1 };
    await expect(createRecordsRepository({}).synchronizeUnits(getDataset('unidades'), plan, 'admin'))
      .rejects.toThrow(/após a prévia/);
    expect(fake.writes).toEqual([]);
  });
});
