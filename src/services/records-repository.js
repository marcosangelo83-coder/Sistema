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

  async function save(dataset, fields, userId, recordId = crypto.randomUUID()) {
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
        : fields;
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

  return { list, save, setActive, importNewRecords };
}
