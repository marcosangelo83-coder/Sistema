import {
  collection,
  doc,
  getDocs,
  getDocFromServer,
  runTransaction,
  serverTimestamp
} from 'firebase/firestore';
import { unitScope, validatedUnitScope } from './unit-hierarchy.js';
import {
  advanceOrganizationRevision,
  readOrganizationRevision,
  readOrganizationRevisionInTransaction
} from './organization-revision.js';

export const ACCESS_PROFILES = ['ADMINISTRADOR', 'USUARIO'];

/** Monta o perfil de acesso; para perfis não administradores, as unidades vêm da hierarquia. */
export function buildAccessProfile(input, unitRecords) {
  const uid = String(input.uid ?? '').trim();
  const nome = String(input.nome ?? '').trim();
  const email = String(input.email ?? '').trim();
  const perfil = input.perfil;
  const unidadeBase = String(input.unidadeBase ?? '').trim();

  if (!uid || /[/\s]/.test(uid)) throw new Error('Informe o UID da conta do Firebase Authentication.');
  if (!nome) throw new Error('Informe o nome do usuário.');
  if (![...ACCESS_PROFILES, 'GESTOR', 'COORDENADOR'].includes(perfil)) throw new Error('Perfil inválido.');
  const scoped = perfil !== 'ADMINISTRADOR';
  if (scoped && !unidadeBase) throw new Error('Informe a unidade do usuário para este perfil.');

  const usuarioId = String(input.usuarioId ?? '').trim();
  return {
    uid,
    data: {
      nome,
      email,
      perfil,
      unidadeId: scoped ? unidadeBase : null,
      unidadesPermitidas: scoped ? unitScope(unidadeBase, unitRecords) : [],
      ...(usuarioId ? { usuarioId } : {}),
      ativo: input.ativo !== false,
      precisaTrocarSenha: input.precisaTrocarSenha === true
    }
  };
}

export function createAccessProfilesService(db) {
  async function list() {
    const snapshot = await getDocs(collection(db, 'perfisAcesso'));
    return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
  }

  async function existsOnServer(uid) {
    return (await getDocFromServer(doc(db, 'perfisAcesso', uid))).exists();
  }

  function stageSave(batch, uid, data, createdAt, adminId, action) {
    batch.set(doc(db, 'perfisAcesso', uid), {
      ...data,
      createdAt: createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    batch.set(doc(collection(db, 'auditoria')), {
      acao: action,
      colecao: 'perfisAcesso',
      registroId: uid,
      usuarioId: adminId,
      detalhes: { perfil: data.perfil },
      createdAt: serverTimestamp()
    });
  }

  async function save(input, unitRecords, adminId) {
    const usuarioId = String(input.usuarioId ?? '').trim();
    if (!usuarioId && input.perfil !== 'ADMINISTRADOR') {
      throw new Error('Vincule o perfil a um cadastro de usuário.');
    }
    const uid = String(input.uid ?? '').trim();
    if (!uid || /[/\s]/.test(uid)) throw new Error('Informe o UID da conta do Firebase Authentication.');
    const profileRef = doc(db, 'perfisAcesso', uid);
    await runTransaction(db, async (transaction) => {
      const revision = await readOrganizationRevisionInTransaction(transaction, db);
      const existing = await transaction.get(profileRef);
      const previousId = existing.exists() ? existing.data().usuarioId : '';
      const userRef = usuarioId ? doc(db, 'usuarios', usuarioId) : null;
      const previousRef = previousId && previousId !== usuarioId ? doc(db, 'usuarios', previousId) : null;
      const user = userRef ? await transaction.get(userRef) : null;
      const previous = previousRef ? await transaction.get(previousRef) : null;
      let unidadeBase = '';
      let verifiedScope = null;
      if (userRef) {
        if (!user.exists() || user.data().ativo === false) throw new Error('O cadastro de usuário não existe ou está inativo.');
        const fields = user.data().campos ?? {};
        if (fields.perfilUid && fields.perfilUid !== uid) throw new Error('Este usuário já está vinculado a outra conta.');
        const matching = unitRecords.filter((record) => record.ativo !== false
          && record.campos?.sigla === fields.areaLotacao
          && record.campos?.orgaoOrigem === fields.orgaoOrigem
          && record.campos?.unidadeOrcamentaria === fields.unidadeOrcamentaria);
        if (matching.length !== 1) throw new Error('A área do usuário não corresponde a uma área ativa única.');
        unidadeBase = fields.areaLotacao;
        const unitSnapshots = await Promise.all(unitRecords.map((record) =>
          transaction.get(doc(db, 'unidades', record.id))
        ));
        if (unitSnapshots.some((snapshot, index) => !snapshot.exists()
          || JSON.stringify(snapshot.data().campos) !== JSON.stringify(unitRecords[index].campos)
          || snapshot.data().ativo !== unitRecords[index].ativo)) {
          throw new Error('As áreas foram alteradas. Tente novamente.');
        }
        verifiedScope = validatedUnitScope(unidadeBase, fields.orgaoOrigem, fields.unidadeOrcamentaria, unitRecords);
      }
      const { data } = buildAccessProfile({ ...input, unidadeBase, usuarioId }, unitRecords);
      if (verifiedScope && data.perfil !== 'ADMINISTRADOR') data.unidadesPermitidas = verifiedScope;
      if (existing.exists()) data.precisaTrocarSenha = existing.data().precisaTrocarSenha === true;
      if (userRef) transaction.update(userRef, {
        'campos.perfilUid': uid, updatedBy: adminId, updatedAt: serverTimestamp()
      });
      if (previousRef && previous.exists() && previous.data().campos?.perfilUid === uid) {
        transaction.update(previousRef, {
          'campos.perfilUid': '', updatedBy: adminId, updatedAt: serverTimestamp()
        });
      }
      stageSave(transaction, uid, data,
        existing.exists() ? existing.data().createdAt : serverTimestamp(),
        adminId, existing.exists() ? 'ATUALIZAR_PERFIL' : 'CRIAR_PERFIL');
      advanceOrganizationRevision(transaction, db, revision, adminId);
    });
    return uid;
  }

  /** Recalcula unidadesPermitidas após alterações na hierarquia, preservando os demais campos. */
  async function recalculateScopes(unitRecords, adminId) {
    const revision = await readOrganizationRevision(db);
    const profiles = await list();
    const updates = [];
    for (const profile of profiles) {
      if (profile.perfil === 'ADMINISTRADOR' || !profile.unidadeId || profile.id === adminId) continue;
      let scope;
      if (profile.usuarioId) {
        const roots = unitRecords.filter((record) => record.ativo !== false && record.campos?.sigla === profile.unidadeId);
        if (roots.length !== 1) throw new Error(`Área inválida para o perfil ${profile.id}.`);
        scope = validatedUnitScope(profile.unidadeId, roots[0].campos.orgaoOrigem, roots[0].campos.unidadeOrcamentaria, unitRecords);
      } else {
        scope = unitScope(profile.unidadeId, unitRecords);
      }
      const current = Array.isArray(profile.unidadesPermitidas) ? profile.unidadesPermitidas : [];
      if (scope.length === current.length && scope.every((unit) => current.includes(unit))) continue;
      updates.push({ profile, scope });
    }
    if (updates.length > 249) throw new Error('Há perfis demais para recalcular em uma operação atômica.');
    if (!updates.length) return 0;
    await runTransaction(db, async (transaction) => {
      const currentRevision = await readOrganizationRevisionInTransaction(transaction, db);
      if (currentRevision !== revision) throw new Error('A organização foi alterada. Tente recalcular novamente.');
      const snapshots = await Promise.all(unitRecords.map((record) =>
        transaction.get(doc(db, 'unidades', record.id))
      ));
      if (snapshots.some((snapshot, index) => !snapshot.exists()
        || JSON.stringify(snapshot.data().campos) !== JSON.stringify(unitRecords[index].campos)
        || snapshot.data().ativo !== unitRecords[index].ativo)) {
        throw new Error('As áreas foram alteradas. Tente recalcular novamente.');
      }
      for (const { profile, scope } of updates) {
        transaction.update(doc(db, 'perfisAcesso', profile.id), {
          unidadesPermitidas: scope,
          updatedAt: serverTimestamp()
        });
        transaction.set(doc(collection(db, 'auditoria')), {
          acao: 'RECALCULAR_ESCOPO',
          colecao: 'perfisAcesso',
          registroId: profile.id,
          usuarioId: adminId,
          detalhes: { perfil: profile.perfil },
          createdAt: serverTimestamp()
        });
      }
      advanceOrganizationRevision(transaction, db, revision, adminId);
    });
    return updates.length;
  }

  return { list, save, recalculateScopes, existsOnServer };
}
