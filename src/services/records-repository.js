import {
  collection,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch
} from 'firebase/firestore';
import { createPublicDemandProjection } from './public-demand-projection.js';
import { preserveLegacyDemandStatus } from './demand-status.js';
import { validateBudgetLink } from './budget-link.js';
import { NOT_APPLICABLE } from './contract-catalog.js';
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

export function demandFieldChanges(before = {}, after = {}) {
  const changes = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const previous = before[key] ?? null;
    const next = after[key] ?? null;
    if (JSON.stringify(previous) !== JSON.stringify(next)) {
      changes[key] = { anterior: previous, novo: next };
    }
  }
  return changes;
}

export function prepareBulkDemandFields(dataset, previous, key, value, catalog) {
  const field = dataset.fields.find((item) => item.key === key);
  if (dataset.id !== 'demandas' || !field) throw new Error('Campo de iniciativa inválido.');
  if (field.type === 'checkbox' && typeof value !== 'boolean') throw new Error('Valor booleano inválido.');
  if (field.type === 'money' && value !== null && !Number.isSafeInteger(value)) throw new Error('Valor monetário inválido.');
  if (field.type === 'number' && value !== null && !Number.isFinite(value)) throw new Error('Número inválido.');
  if (!['checkbox', 'money', 'number'].includes(field.type) && typeof value !== 'string') {
    throw new Error('Valor de campo inválido.');
  }
  if (field.required && !value) throw new Error(`Informe o campo "${field.label}".`);
  if (field.type === 'select' && value && !field.options.some(([option]) => option === value)) {
    throw new Error(`Valor inválido para "${field.label}".`);
  }
  const fields = { ...previous, [key]: value };
  if (!['DESPESA_CONTINUADA', 'PROJETO'].includes(fields.tipoDespesa)) {
    throw new Error('A iniciativa precisa ter um Tipo de Iniciativa válido.');
  }
  if (fields.exigenciaLegal === true && !String(fields.normaLegal ?? '').trim()) {
    throw new Error('Informe a norma legal na edição individual.');
  }
  if (fields.urgente === true
    && (!String(fields.prazoUrgencia ?? '').trim() || !String(fields.justificativaUrgencia ?? '').trim())) {
    throw new Error('Informe o prazo e a justificativa da urgência na edição individual.');
  }
  const linkError = validateBudgetLink(fields);
  if (linkError) throw new Error(linkError);
  if (['contratacao', 'itemContrato'].includes(key)) {
    const contract = fields.contratacao;
    const item = fields.itemContrato;
    if (contract && contract !== NOT_APPLICABLE && !catalog.contractNames.includes(contract)) {
      throw new Error('Cadastre o contrato antes de usá-lo na alteração em massa.');
    }
    if (item && !(catalog.itemsByContract[contract] ?? []).includes(item)) {
      throw new Error('O item deve pertencer ao contrato da iniciativa. Ajuste-o individualmente.');
    }
  }
  return fields;
}

export async function processBulkDemandUpdates(repository, dataset, records, key, value, userId, actorName, catalog) {
  const results = [];
  for (const record of records) {
    try {
      const changed = await repository.updateDemandField(dataset, record, key, value, userId, actorName, catalog);
      results.push({ id: record.id, status: changed ? 'updated' : 'unchanged' });
    } catch (error) {
      results.push({ id: record.id, status: 'failed', error: error instanceof Error ? error.message : String(error) });
    }
  }
  return results;
}

export function createRecordsRepository(db) {
  async function list(dataset) {
    const snapshot = await getDocs(collection(db, dataset.collection));
    return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
  }

  async function save(dataset, fields, userId, recordId = crypto.randomUUID(), unitRecords = [], actorName = '') {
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
        userId,
        dataset.id === 'demandas'
          ? { usuarioNome: actorName, alteracoes: demandFieldChanges(previous.campos, savedFields) }
          : {}
      ));
    });
    return recordId;
  }

  async function listDemandHistory(recordId) {
    const snapshot = await getDocs(query(
      collection(db, 'auditoria'),
      where('colecao', '==', 'demandas'),
      where('registroId', '==', recordId)
    ));
    return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  }

  async function updateDemandField(dataset, record, key, value, userId, actorName, catalog) {
    const recordRef = doc(db, 'demandas', record.id);
    const auditRef = doc(collection(db, 'auditoria'));
    return runTransaction(db, async (transaction) => {
      const [snapshot, profile] = await Promise.all([
        transaction.get(recordRef),
        transaction.get(doc(db, 'perfisAcesso', userId))
      ]);
      if (!profile.exists() || profile.data().ativo !== true || profile.data().perfil !== 'ADMINISTRADOR') {
        throw new Error('A alteração em massa exige perfil de administrador ativo.');
      }
      if (!snapshot.exists() || snapshot.data().ativo === false) {
        throw new Error('A iniciativa não existe ou está inativa.');
      }
      const previous = snapshot.data();
      if (Object.keys(demandFieldChanges(record.campos, previous.campos)).length) {
        throw new Error('A iniciativa foi alterada por outro usuário. Atualize a página e tente novamente.');
      }
      const fields = prepareBulkDemandFields(dataset, previous.campos, key, value, catalog);
      const changes = demandFieldChanges(previous.campos, fields);
      if (!Object.keys(changes).length) return false;
      transaction.set(recordRef, recordPayload(fields, userId, previous));
      transaction.set(doc(db, 'demandasPublicas', record.id),
        createPublicDemandProjection(record.id, fields, true, publicProjectionOptions));
      transaction.set(auditRef, auditPayload('ATUALIZAR', 'demandas', record.id, userId, {
        usuarioNome: actorName, origem: 'MASSA', alteracoes: changes
      }));
      return true;
    });
  }

  async function setActive(dataset, record, active, userId, actorName = '') {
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
        {
          ativoAnterior: current.ativo,
          ...(dataset.id === 'demandas' ? { ativoNovo: active, usuarioNome: actorName } : {})
        }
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

  return { list, save, setActive, listDemandHistory, updateDemandField, importNewRecords, previewUnitSync, synchronizeUnits };
}
