import {
  collection,
  doc,
  getDocs,
  runTransaction,
  serverTimestamp,
  writeBatch
} from 'firebase/firestore';
import { createPublicDemandProjection } from './public-demand-projection.js';
import { preserveLegacyDemandStatus } from './demand-status.js';
import { validatedUnitScope } from './unit-hierarchy.js';
import { prepareUnitSync } from './unit-sync.js';
import {
  advanceOrganizationRevision,
  readOrganizationRevision,
  readOrganizationRevisionInTransaction
} from './organization-revision.js';

const FIRESTORE_BATCH_SIZE = 240;
const publicProjectionOptions = {
  includeEconomicCategory: import.meta.env.VITE_PUBLIC_ECONOMIC_CATEGORY === 'true',
  useSpreadsheetStatus: import.meta.env.VITE_PUBLIC_SPREADSHEET_STATUS === 'true',
  includeContractSummary: import.meta.env.VITE_PUBLIC_CONTRACT_SUMMARY === 'true',
  includeCommitmentAmount: import.meta.env.VITE_PUBLIC_COMMITMENT_AMOUNT === 'true',
  includeInternalPlan: import.meta.env.VITE_PUBLIC_INTERNAL_PLAN === 'true',
  includeSpreadsheetDetails: import.meta.env.VITE_PUBLIC_SPREADSHEET_DETAILS === 'true'
};

function recordPayload(fields, userId, previous = {}) {
  return {
    schemaVersion: 1,
    campos: fields,
    ativo: previous.ativo ?? true,
    origem: previous.origem ?? { tipo: 'cadastro-manual' },
    createdBy: previous.createdBy ?? userId,
    createdAt: previous.createdAt ?? serverTimestamp(),
    updatedBy: userId,
    updatedAt: serverTimestamp()
  };
}

function auditPayload(action, collectionName, recordId, userId, details = {}) {
  return {
    acao: action,
    colecao: collectionName,
    registroId: recordId,
    usuarioId: userId,
    detalhes: details,
    createdAt: serverTimestamp()
  };
}

export function createRecordsRepository(db) {
  async function list(dataset) {
    const snapshot = await getDocs(collection(db, dataset.collection));
    return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
  }

  async function save(dataset, fields, userId, recordId = crypto.randomUUID(), unitRecords = []) {
    const recordRef = doc(db, dataset.collection, recordId);
    const auditRef = doc(collection(db, 'auditoria'));

    await runTransaction(db, async (transaction) => {
      const existing = await transaction.get(recordRef);
      if (recordId && existing.exists() && !existing.data().ativo) {
        throw new Error('O registro está desativado. Restaure-o antes de editar.');
      }

      const previous = existing.exists() ? existing.data() : {};
      const savedFields = dataset.id === 'demandas'
        ? preserveLegacyDemandStatus(fields, previous.campos)
        : dataset.id === 'usuarios' ? { ...previous.campos, ...fields } : fields;
      if (dataset.id === 'usuarios') {
        const matches = unitRecords.filter((record) => record.ativo !== false
          && record.campos?.sigla === fields.areaLotacao
          && record.campos?.orgaoOrigem === fields.orgaoOrigem
          && record.campos?.unidadeOrcamentaria === fields.unidadeOrcamentaria);
        if (matches.length !== 1) throw new Error('Selecione uma área ativa válida para o órgão e a unidade.');
        const uid = previous.campos?.perfilUid;
        if (uid) {
          const revision = await readOrganizationRevisionInTransaction(transaction, db);
          const profileRef = doc(db, 'perfisAcesso', uid);
          const profile = await transaction.get(profileRef);
          if (!profile.exists() || profile.data().usuarioId !== recordId) {
            throw new Error('O vínculo com a conta está inconsistente. Revise o perfil de acesso.');
          }
          if (profile.data().perfil !== 'ADMINISTRADOR') {
            const snapshots = await Promise.all(unitRecords.map((record) =>
              transaction.get(doc(db, 'unidades', record.id))
            ));
            if (snapshots.some((snapshot, index) => !snapshot.exists()
              || JSON.stringify(snapshot.data().campos) !== JSON.stringify(unitRecords[index].campos)
              || snapshot.data().ativo !== unitRecords[index].ativo)) {
              throw new Error('As áreas foram alteradas. Tente novamente.');
            }
            transaction.update(profileRef, {
              unidadeId: fields.areaLotacao,
              unidadesPermitidas: validatedUnitScope(
                fields.areaLotacao, fields.orgaoOrigem, fields.unidadeOrcamentaria, unitRecords
              ),
              updatedAt: serverTimestamp()
            });
            advanceOrganizationRevision(transaction, db, revision, userId);
          }
        }
      }
      transaction.set(recordRef, recordPayload(savedFields, userId, previous));
      if (dataset.id === 'demandas') {
        transaction.set(
          doc(db, 'demandasPublicas', recordId),
          createPublicDemandProjection(recordId, savedFields, previous.ativo ?? true, publicProjectionOptions)
        );
      }
      transaction.set(auditRef, auditPayload(
        existing.exists() ? 'ATUALIZAR' : 'CRIAR',
        dataset.collection,
        recordId,
        userId
      ));
    });
    return recordId;
  }

  async function setActive(dataset, record, active, userId) {
    const recordRef = doc(db, dataset.collection, record.id);
    const auditRef = doc(collection(db, 'auditoria'));
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(recordRef);
      if (!snapshot.exists()) throw new Error('O registro não existe mais.');
      const current = snapshot.data();
      if (dataset.id === 'usuarios' && !active && current.campos?.perfilUid) {
        const revision = await readOrganizationRevisionInTransaction(transaction, db);
        const uid = current.campos.perfilUid;
        if (uid === userId) throw new Error('Não é possível desativar o próprio cadastro de usuário.');
        const profileRef = doc(db, 'perfisAcesso', uid);
        const profile = await transaction.get(profileRef);
        if (!profile.exists() || profile.data().usuarioId !== record.id) {
          throw new Error('O vínculo com a conta está inconsistente. Revise o perfil de acesso.');
        }
        transaction.update(profileRef, { ativo: false, updatedAt: serverTimestamp() });
        advanceOrganizationRevision(transaction, db, revision, userId);
      }
      transaction.update(recordRef, {
        ativo: active,
        updatedBy: userId,
        updatedAt: serverTimestamp()
      });
      if (dataset.id === 'demandas') {
        transaction.set(
          doc(db, 'demandasPublicas', record.id),
          createPublicDemandProjection(record.id, current.campos, active, publicProjectionOptions)
        );
      }
      transaction.set(auditRef, auditPayload(
        active ? 'RESTAURAR' : 'DESATIVAR',
        dataset.collection,
        record.id,
        userId,
        { ativoAnterior: current.ativo }
      ));
    });
  }

  async function importNewRecords(dataset, records, userId) {
    const collectionRef = collection(db, dataset.collection);
    const existingSnapshot = await getDocs(collectionRef);
    const existingIds = new Set(existingSnapshot.docs.map((item) => item.id));
    const newRecords = records.filter((record) => !existingIds.has(record.id));
    let imported = 0;

    if (dataset.id === 'demandas' && existingSnapshot.size > 0) {
      const currentRecords = existingSnapshot.docs
        .map((item) => ({ id: item.id, ...item.data() }))
        .filter((record) => record.campos);
      for (let offset = 0; offset < currentRecords.length; offset += FIRESTORE_BATCH_SIZE) {
        const chunk = currentRecords.slice(offset, offset + FIRESTORE_BATCH_SIZE);
        const batch = writeBatch(db);
        for (const record of chunk) {
          batch.set(
            doc(db, 'demandasPublicas', record.id),
            createPublicDemandProjection(record.id, record.campos, record.ativo, publicProjectionOptions)
          );
        }
        const auditRef = doc(collection(db, 'auditoria'));
        batch.set(auditRef, auditPayload(
          'SINCRONIZAR_CONSULTA_PUBLICA',
          dataset.collection,
          `${dataset.id}_public_${offset + 1}`,
          userId,
          { quantidade: chunk.length }
        ));
        await batch.commit();
      }
    }

    for (let offset = 0; offset < newRecords.length; offset += FIRESTORE_BATCH_SIZE) {
      const chunk = newRecords.slice(offset, offset + FIRESTORE_BATCH_SIZE);
      const batch = writeBatch(db);
      for (const record of chunk) {
        const recordRef = doc(collectionRef, record.id);
        batch.set(recordRef, {
          ...recordPayload(record.fields, userId),
          origem: {
            tipo: 'planilha',
            arquivo: dataset.sourceFile,
            aba: dataset.sourceSheet,
            linha: record.sourceRow,
            ...(record.sourceFormulas ? { formulasOrigem: record.sourceFormulas } : {})
          }
        });
        if (dataset.id === 'demandas') {
          batch.set(
            doc(db, 'demandasPublicas', record.id),
            createPublicDemandProjection(record.id, record.fields, true, publicProjectionOptions)
          );
        }
      }
      const auditRef = doc(collection(db, 'auditoria'));
      batch.set(auditRef, auditPayload(
        'IMPORTAR_PLANILHA',
        dataset.collection,
        `${dataset.id}_${offset + 1}`,
        userId,
        { quantidade: chunk.length, arquivo: dataset.sourceFile }
      ));
      await batch.commit();
      imported += chunk.length;
    }

    return { imported, skipped: records.length - imported };
  }

  async function previewUnitSync(records, stateChange = null) {
    const revision = await readOrganizationRevision(db);
    const [units, profiles] = await Promise.all([
      getDocs(collection(db, 'unidades')),
      getDocs(collection(db, 'perfisAcesso'))
    ]);
    if (revision !== await readOrganizationRevision(db)) {
      throw new Error('A organização foi alterada durante a prévia. Tente novamente.');
    }
    const existing = units.docs.map((item) => ({ id: item.id, ...item.data() }));
    const plan = prepareUnitSync(
      records,
      existing,
      profiles.docs.map((item) => ({ id: item.id, ...item.data() })),
      stateChange
    );
    plan.revision = revision;
    if (stateChange) {
      const previous = existing.find((unit) => unit.id === stateChange.id);
      if (!previous || (previous.ativo !== false) === stateChange.active) {
        throw new Error('A situação da área foi alterada. Atualize a página.');
      }
      let entry = plan.units.find((unit) => unit.previous?.id === stateChange.id);
      if (!entry) {
        entry = { previous, campos: previous.campos, changed: true };
        plan.units.push(entry);
      }
      entry.changed = true;
      plan.stateChange = stateChange;
      plan.updated += 1;
    }
    return plan;
  }

  async function synchronizeUnits(dataset, plan, userId) {
    if (plan.inserted + plan.updated + plan.scopeUpdates.length + 2 > 500) {
      throw new Error('A atualização excede o limite de operações atômicas; procure o administrador técnico.');
    }
    const changes = plan.units.map((unit) => ({
      ...unit,
      ref: doc(db, 'unidades', unit.previous?.id ?? crypto.randomUUID())
    }));
    await runTransaction(db, async (transaction) => {
      const revision = await readOrganizationRevisionInTransaction(transaction, db);
      if (revision !== plan.revision) {
        throw new Error('A organização foi alterada após a prévia. Gere uma nova prévia.');
      }
      const currentUnits = await Promise.all(changes.map((unit) => transaction.get(unit.ref)));
      const currentProfiles = await Promise.all(plan.scopeUpdates.map(({ profile }) =>
        transaction.get(doc(db, 'perfisAcesso', profile.id))
      ));
      for (let index = 0; index < changes.length; index += 1) {
        const { previous } = changes[index];
        const current = currentUnits[index];
        if (Boolean(previous) !== current.exists()
          || (previous && (JSON.stringify(previous.campos) !== JSON.stringify(current.data().campos)
            || previous.ativo !== current.data().ativo))) {
          throw new Error('As unidades foram alteradas após a prévia. Gere uma nova prévia.');
        }
      }
      for (let index = 0; index < plan.scopeUpdates.length; index += 1) {
        const { profile } = plan.scopeUpdates[index];
        const current = currentProfiles[index];
        if (!current.exists() || JSON.stringify(profile.unidadesPermitidas) !== JSON.stringify(current.data().unidadesPermitidas)
          || profile.unidadeId !== current.data().unidadeId || profile.usuarioId !== current.data().usuarioId) {
          throw new Error('Os perfis foram alterados após a prévia. Gere uma nova prévia.');
        }
      }
      for (const change of changes.filter((item) => item.changed)) {
        const payload = recordPayload(change.campos, userId, change.previous);
        if (plan.stateChange && change.previous?.id === plan.stateChange.id) payload.ativo = plan.stateChange.active;
        if (!change.previous && change.sourceRow) payload.origem = {
          tipo: 'planilha', arquivo: dataset.sourceFile, aba: dataset.sourceSheet, linha: change.sourceRow
        };
        transaction.set(change.ref, payload);
      }
      for (const { profile, scope } of plan.scopeUpdates) {
        transaction.update(doc(db, 'perfisAcesso', profile.id), {
          unidadesPermitidas: scope,
          updatedAt: serverTimestamp()
        });
      }
      advanceOrganizationRevision(transaction, db, revision, userId);
      transaction.set(doc(collection(db, 'auditoria')), auditPayload(
        'SINCRONIZAR_UNIDADES', 'unidades', 'planilha', userId,
        { incluidos: plan.inserted, atualizados: plan.updated, perfis: plan.scopeUpdates.length }
      ));
    });
    return { imported: plan.inserted, updated: plan.updated, skipped: 0 };
  }

  return { list, save, setActive, importNewRecords, previewUnitSync, synchronizeUnits };
}
