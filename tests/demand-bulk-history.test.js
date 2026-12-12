import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDataset } from '../src/config/datasets.js';

const fake = vi.hoisted(() => ({ documents: new Map(), writes: [], queryDocs: [], lastQuery: null, nextId: 0 }));

vi.mock('firebase/firestore', async (importOriginal) => ({
  ...await importOriginal(),
  collection: (_db, name) => ({ path: name }),
  doc: (base, ...parts) => ({
    path: [base.path, ...parts, ...(parts.length ? [] : [`generated-${++fake.nextId}`])].filter(Boolean).join('/')
  }),
  serverTimestamp: () => 'server-time',
  where: (...args) => args,
  query: (ref, ...constraints) => ({ ref, constraints }),
  getDocs: async (request) => {
    fake.lastQuery = request;
    const docs = fake.queryDocs.filter((data) => request.constraints.every(([key, , value]) => data[key] === value));
    return { docs: docs.map((data) => ({ id: data.id, data: () => data })) };
  },
  runTransaction: async (_db, callback) => {
    const writes = [];
    const result = await callback({
      get: async (ref) => ({
        exists: () => fake.documents.has(ref.path),
        data: () => fake.documents.get(ref.path)
      }),
      set: (ref, data) => writes.push({ path: ref.path, data }),
      update: (ref, data) => writes.push({ path: ref.path, data })
    });
    fake.writes.push(...writes);
    return result;
  }
}));

import {
  createRecordsRepository, demandFieldChanges, prepareBulkDemandFields, processBulkDemandUpdates
} from '../src/services/records-repository.js';

const dataset = getDataset('demandas');
const catalog = { contractNames: ['Contrato A'], itemsByContract: { 'Contrato A': ['Item 1'] } };
const fields = {
  tipoDespesa: 'PROJETO', unidade: 'A', objetoSistema: 'Anterior',
  statusDemanda: 'PLANEJADA', urgente: false, exigenciaLegal: false
};
const record = () => ({ id: 'demanda-1', ativo: true, campos: { ...fields }, createdBy: 'criador', createdAt: 1 });
const repo = createRecordsRepository({});

beforeEach(() => {
  fake.documents.clear();
  fake.writes.length = 0;
  fake.queryDocs = [];
  fake.lastQuery = null;
  fake.documents.set('demandas/demanda-1', record());
  fake.documents.set('perfisAcesso/admin', { ativo: true, perfil: 'ADMINISTRADOR' });
});

describe('alteração em massa e histórico de iniciativas', () => {
  it('audita os valores anteriores e novos na edição individual', async () => {
    const id = await repo.save(dataset, { ...fields, objetoSistema: 'Novo' }, 'admin', 'demanda-1', [], 'Maria');
    expect(id).toBe('demanda-1');
    const audit = fake.writes.find(({ path }) => path.startsWith('auditoria/')).data;
    expect(audit.usuarioId).toBe('admin');
    expect(audit.detalhes).toEqual({
      usuarioNome: 'Maria', alteracoes: { objetoSistema: { anterior: 'Anterior', novo: 'Novo' } }
    });
    expect(fake.writes.map(({ path }) => path)).toContain('demandasPublicas/demanda-1');
  });

  it('altera somente o campo escolhido, mantendo a projeção e a auditoria na transação', async () => {
    expect(await repo.updateDemandField(dataset, record(), 'objetoSistema', 'Novo', 'admin', 'Maria', catalog)).toBe(true);
    const demand = fake.writes.find(({ path }) => path === 'demandas/demanda-1').data;
    expect(demand.campos).toEqual({ ...fields, objetoSistema: 'Novo' });
    expect(fake.writes.find(({ path }) => path === 'demandasPublicas/demanda-1').data.objeto).toBe('Novo');
    expect(fake.writes.find(({ path }) => path.startsWith('auditoria/')).data.detalhes).toEqual({
      usuarioNome: 'Maria', origem: 'MASSA',
      alteracoes: { objetoSistema: { anterior: 'Anterior', novo: 'Novo' } }
    });
  });

  it('recusa registros modificados por outra pessoa e perfis que deixaram de ser administradores', async () => {
    fake.documents.set('demandas/demanda-1', { ...record(), campos: { ...fields, unidade: 'B' } });
    await expect(repo.updateDemandField(dataset, record(), 'objetoSistema', 'Novo', 'admin', 'Maria', catalog))
      .rejects.toThrow('alterada por outro usuário');
    fake.documents.set('demandas/demanda-1', record());
    fake.documents.set('perfisAcesso/admin', { ativo: true, perfil: 'GESTOR' });
    await expect(repo.updateDemandField(dataset, record(), 'objetoSistema', 'Novo', 'admin', 'Maria', catalog))
      .rejects.toThrow('administrador ativo');
    expect(fake.writes).toEqual([]);
  });

  it('não grava quando o valor é igual e rejeita registros inativos', async () => {
    expect(await repo.updateDemandField(dataset, record(), 'objetoSistema', 'Anterior', 'admin', 'Maria', catalog)).toBe(false);
    fake.documents.set('demandas/demanda-1', { ...record(), ativo: false });
    await expect(repo.updateDemandField(dataset, record(), 'objetoSistema', 'Novo', 'admin', 'Maria', catalog))
      .rejects.toThrow('inativa');
    expect(fake.writes).toEqual([]);
  });

  it('registra a mudança de situação com a identificação do usuário', async () => {
    await repo.setActive(dataset, record(), false, 'admin', 'Maria');
    const audit = fake.writes.find(({ path }) => path.startsWith('auditoria/')).data;
    expect(audit.acao).toBe('DESATIVAR');
    expect(audit.usuarioId).toBe('admin');
    expect(audit.detalhes).toEqual({ ativoAnterior: true, ativoNovo: false, usuarioNome: 'Maria' });
  });

  it('mantém regras de campos dependentes e de contratos', () => {
    expect(() => prepareBulkDemandFields(dataset, fields, 'urgente', true, catalog)).toThrow('prazo e a justificativa');
    expect(() => prepareBulkDemandFields(dataset, fields, 'exigenciaLegal', true, catalog)).toThrow('norma legal');
    expect(() => prepareBulkDemandFields(dataset, fields, 'vinculoOrcamentario', 'PI', catalog)).toThrow('Plano Interno');
    expect(() => prepareBulkDemandFields(dataset, fields, 'contratacao', 'Desconhecido', catalog)).toThrow('Cadastre o contrato');
    expect(() => prepareBulkDemandFields(dataset, fields, 'tipoDespesa', 'OUTRO', catalog)).toThrow('inválido');
    expect(demandFieldChanges({ campo: 'antes' }, { campo: 'depois' })).toEqual({
      campo: { anterior: 'antes', novo: 'depois' }
    });
  });

  it('consulta somente eventos de demandas e exibe apenas a iniciativa selecionada por data', async () => {
    const timestamp = (n) => ({ toMillis: () => n });
    fake.queryDocs = [
      { id: 'old', colecao: 'demandas', registroId: 'demanda-1', createdAt: timestamp(1) },
      { id: 'other', colecao: 'demandas', registroId: 'demanda-2', createdAt: timestamp(3) },
      { id: 'new', colecao: 'demandas', registroId: 'demanda-1', createdAt: timestamp(2) }
    ];
    expect((await repo.listDemandHistory('demanda-1')).map(({ id }) => id)).toEqual(['new', 'old']);
    expect(fake.lastQuery.constraints).toEqual([
      ['colecao', '==', 'demandas'], ['registroId', '==', 'demanda-1']
    ]);
  });

  it('continua após uma falha e informa o resultado de cada iniciativa', async () => {
    const repository = { updateDemandField: vi.fn()
      .mockResolvedValueOnce(true)
      .mockRejectedValueOnce(new Error('conflito'))
      .mockResolvedValueOnce(false) };
    const records = [{ id: '1' }, { id: '2' }, { id: '3' }];
    expect(await processBulkDemandUpdates(repository, dataset, records, 'unidade', 'A', 'admin', 'Maria', catalog))
      .toEqual([
        { id: '1', status: 'updated' },
        { id: '2', status: 'failed', error: 'conflito' },
        { id: '3', status: 'unchanged' }
      ]);
    expect(repository.updateDemandField).toHaveBeenCalledTimes(3);
  });
});
