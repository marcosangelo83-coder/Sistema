import {
  collection,
  doc,
  getDocs,
  runTransaction,
  serverTimestamp
} from 'firebase/firestore';
import { unitScope } from './unit-hierarchy.js';
import {
  applyBudgetChange,
  convertReservationTotals,
  initialBudgetTotals,
  recordCommitmentTotals,
  releaseReservationTotals,
  reserveBudgetTotals,
  validateBudgetLimit
} from './budget-ledger.js';

const LIMITS = 'limitesOrcamentarios';
const RESERVATIONS = 'reservasOrcamentarias';
const LINKAGES = 'vinculacoesFinanceiras';
const MOVEMENTS = 'movimentacoesOrcamentarias';
const LINK_TYPES = new Set(['PI', 'ORDEM_SERVICO', 'EMPENHO']);

export function createFinancialBudgetService(db) {
  async function list(collectionName) {
    const snapshot = await getDocs(collection(db, collectionName));
    return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
  }

  function listLimits() {
    return list(LIMITS);
  }

  function listReservations() {
    return list(RESERVATIONS);
  }

  function listLinkages() {
    return list(LINKAGES);
  }

  function listMovements() {
    return list(MOVEMENTS);
  }

  async function createLimit(input, amount, unitRecords, userId) {
    const fields = validateBudgetLimit(input);
    const knownUnit = unitRecords.some((record) =>
      record.ativo !== false
      && String(record.campos?.sigla || record.campos?.unidade || '').trim() === fields.unidadeResponsavel
    );
    if (!knownUnit) throw new Error('A unidade responsável não existe na hierarquia ativa.');
    const authorizedUnits = unitScope(fields.unidadeResponsavel, unitRecords);
    const totals = initialBudgetTotals(amount);
    const limitRef = doc(collection(db, LIMITS));
    const movementRef = doc(collection(db, MOVEMENTS));
    const zeroTotals = {
      orcamentoAtualizadoCentavos: 0,
      orcamentoReservadoCentavos: 0,
      valorVinculadoCentavos: 0,
      valorEmpenhadoCentavos: 0
    };

    await runTransaction(db, async (transaction) => {
      transaction.set(limitRef, {
        schemaVersion: 1,
        campos: {
          ...fields,
          situacao: 'ATIVO',
          unidadesAtendidas: authorizedUnits,
          ...totals
        },
        ativo: true,
        ultimoMovimentoId: movementRef.id,
        createdBy: userId,
        createdAt: serverTimestamp(),
        updatedBy: userId,
        updatedAt: serverTimestamp()
      });
      writeMovement(transaction, movementRef, {
        acao: 'LIMITE_CRIADO',
        limiteId: limitRef.id,
        usuarioId: userId,
        justificativa: fields.observacoes,
        valorCentavos: amount,
        totaisAntes: zeroTotals,
        totaisDepois: totals
      });
    });
    return limitRef.id;
  }

  async function adjustLimit(limitId, delta, justification, userId) {
    const limitRef = doc(db, LIMITS, limitId);
    const movementRef = doc(collection(db, MOVEMENTS));
    const reason = requiredText(justification, 'Informe a justificativa da movimentação.');
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(limitRef);
      if (!snapshot.exists() || snapshot.data().ativo === false) {
        throw new Error('O limite orçamentário não existe ou está inativo.');
      }
      const current = snapshot.data();
      const before = current.campos;
      const after = applyBudgetChange(before, delta);
      transaction.update(limitRef, {
        campos: { ...before, ...after },
        ultimoMovimentoId: movementRef.id,
        updatedBy: userId,
        updatedAt: serverTimestamp()
      });
      writeMovement(transaction, movementRef, {
        acao: 'LIMITE_AJUSTADO',
        limiteId,
        usuarioId: userId,
        justificativa: reason,
        valorCentavos: delta,
        totaisAntes: totalsOf(before),
        totaisDepois: after
      });
    });
  }

  async function reserveBudget({ limitId, demandId, amount, justification }, userId) {
    const limitRef = doc(db, LIMITS, limitId);
    const demandRef = doc(db, 'demandas', demandId);
    const reservationRef = doc(collection(db, RESERVATIONS));
    const movementRef = doc(collection(db, MOVEMENTS));
    const reason = requiredText(justification, 'Informe a justificativa da reserva.');

    await runTransaction(db, async (transaction) => {
      const [limitSnapshot, demandSnapshot] = await Promise.all([
        transaction.get(limitRef),
        transaction.get(demandRef)
      ]);
      if (!limitSnapshot.exists() || limitSnapshot.data().ativo === false) {
        throw new Error('O limite orçamentário não existe ou está inativo.');
      }
      if (!demandSnapshot.exists() || demandSnapshot.data().ativo === false) {
        throw new Error('A iniciativa não existe ou está inativa.');
      }
      const limit = limitSnapshot.data();
      const demand = demandSnapshot.data();
      const demandUnit = String(demand.campos?.unidade ?? '').trim();
      if (!demandUnit || !limit.campos?.unidadesAtendidas?.includes(demandUnit)) {
        throw new Error('A unidade da iniciativa não pertence à hierarquia atendida por este limite.');
      }
      const before = limit.campos;
      const after = reserveBudgetTotals(before, amount);
      transaction.update(limitRef, {
        campos: { ...before, ...after },
        ultimoMovimentoId: movementRef.id,
        updatedBy: userId,
        updatedAt: serverTimestamp()
      });
      transaction.set(reservationRef, {
        schemaVersion: 1,
        campos: {
          limiteId,
          demandaId: demandId,
          unidadeDemanda: demandUnit,
          valorCentavos: amount,
          situacao: 'RESERVADA',
          justificativa: reason
        },
        ativo: true,
        createdBy: userId,
        createdAt: serverTimestamp(),
        updatedBy: userId,
        updatedAt: serverTimestamp()
      });
      writeMovement(transaction, movementRef, {
        acao: 'RESERVA_CRIADA',
        limiteId,
        reservaId: reservationRef.id,
        usuarioId: userId,
        justificativa: reason,
        valorCentavos: amount,
        totaisAntes: totalsOf(before),
        totaisDepois: after
      });
    });
    return reservationRef.id;
  }

  async function convertReservation(reservationId, type, reference, userId) {
    if (!LINK_TYPES.has(type)) throw new Error('Tipo de vinculação financeira inválido.');
    const identifier = requiredText(reference, 'Informe o identificador da vinculação.');
    const reservationRef = doc(db, RESERVATIONS, reservationId);
    const linkageRef = doc(collection(db, LINKAGES));
    const movementRef = doc(collection(db, MOVEMENTS));

    await runTransaction(db, async (transaction) => {
      const reservationSnapshot = await transaction.get(reservationRef);
      if (!reservationSnapshot.exists()) throw new Error('A reserva não existe.');
      const reservation = reservationSnapshot.data();
      if (reservation.campos?.situacao !== 'RESERVADA') {
        throw new Error('Somente reservas em aberto podem ser convertidas.');
      }
      const limitRef = doc(db, LIMITS, reservation.campos.limiteId);
      const limitSnapshot = await transaction.get(limitRef);
      if (!limitSnapshot.exists() || limitSnapshot.data().ativo === false) {
        throw new Error('O limite orçamentário não existe ou está inativo.');
      }
      const limit = limitSnapshot.data();
      const before = limit.campos;
      const amount = reservation.campos.valorCentavos;
      const after = convertReservationTotals(before, amount, type);
      transaction.update(limitRef, {
        campos: { ...before, ...after },
        ultimoMovimentoId: movementRef.id,
        updatedBy: userId,
        updatedAt: serverTimestamp()
      });
      transaction.update(reservationRef, {
        campos: {
          ...reservation.campos,
          situacao: 'VINCULADA',
          vinculacaoId: linkageRef.id,
          updatedAt: serverTimestamp()
        },
        updatedBy: userId,
        updatedAt: serverTimestamp()
      });
      transaction.set(linkageRef, {
        schemaVersion: 1,
        campos: {
          limiteId: reservation.campos.limiteId,
          reservaId: reservationId,
          demandaId: reservation.campos.demandaId,
          unidadeDemanda: reservation.campos.unidadeDemanda,
          tipo: type,
          identificador: identifier,
          valorCentavos: amount,
          valorEmpenhadoCentavos: type === 'EMPENHO' ? amount : 0,
          empenhos: type === 'EMPENHO'
            ? [{ identificador, valorCentavos: amount }]
            : [],
          situacao: 'ATIVA'
        },
        ativo: true,
        createdBy: userId,
        createdAt: serverTimestamp(),
        updatedBy: userId,
        updatedAt: serverTimestamp()
      });
      writeMovement(transaction, movementRef, {
        acao: 'RESERVA_CONVERTIDA',
        limiteId: reservation.campos.limiteId,
        reservaId: reservationId,
        vinculacaoId: linkageRef.id,
        usuarioId: userId,
        justificativa: `Conversão para ${type}: ${identifier}`,
        valorCentavos: amount,
        totaisAntes: totalsOf(before),
        totaisDepois: after
      });
    });
    return linkageRef.id;
  }

  async function recordCommitment(linkageId, amount, identifier, userId) {
    const empenhoId = requiredText(identifier, 'Informe o identificador do empenho.');
    const linkageRef = doc(db, LINKAGES, linkageId);
    const movementRef = doc(collection(db, MOVEMENTS));

    await runTransaction(db, async (transaction) => {
      const linkageSnapshot = await transaction.get(linkageRef);
      if (!linkageSnapshot.exists() || linkageSnapshot.data().ativo === false) {
        throw new Error('A vinculação financeira não existe ou está inativa.');
      }
      const linkage = linkageSnapshot.data();
      const limitRef = doc(db, LIMITS, linkage.campos.limiteId);
      const limitSnapshot = await transaction.get(limitRef);
      if (!limitSnapshot.exists() || limitSnapshot.data().ativo === false) {
        throw new Error('O limite orçamentário não existe ou está inativo.');
      }
      const before = limitSnapshot.data().campos;
      const committedOnLink = linkage.campos.valorEmpenhadoCentavos ?? 0;
      const remaining = linkage.campos.valorCentavos - committedOnLink;
      const after = recordCommitmentTotals(before, amount, remaining);
      const empenhos = [
        ...(Array.isArray(linkage.campos.empenhos) ? linkage.campos.empenhos : []),
        { identificador: empenhoId, valorCentavos: amount }
      ];
      transaction.update(limitRef, {
        campos: { ...before, ...after },
        ultimoMovimentoId: movementRef.id,
        updatedBy: userId,
        updatedAt: serverTimestamp()
      });
      transaction.update(linkageRef, {
        campos: {
          ...linkage.campos,
          empenhos,
          valorEmpenhadoCentavos: committedOnLink + amount
        },
        updatedBy: userId,
        updatedAt: serverTimestamp()
      });
      writeMovement(transaction, movementRef, {
        acao: 'EMPENHO_REGISTRADO',
        limiteId: linkage.campos.limiteId,
        vinculacaoId: linkageId,
        usuarioId: userId,
        justificativa: `Empenho registrado: ${empenhoId}`,
        valorCentavos: amount,
        totaisAntes: totalsOf(before),
        totaisDepois: after
      });
    });
  }

  async function releaseReservation(reservationId, justification, userId) {
    const reason = requiredText(justification, 'Informe a justificativa do cancelamento.');
    const reservationRef = doc(db, RESERVATIONS, reservationId);
    const movementRef = doc(collection(db, MOVEMENTS));
    await runTransaction(db, async (transaction) => {
      const reservationSnapshot = await transaction.get(reservationRef);
      if (!reservationSnapshot.exists()) throw new Error('A reserva não existe.');
      const reservation = reservationSnapshot.data();
      if (reservation.campos?.situacao !== 'RESERVADA') {
        throw new Error('Somente reservas em aberto podem ser canceladas.');
      }
      const limitRef = doc(db, LIMITS, reservation.campos.limiteId);
      const limitSnapshot = await transaction.get(limitRef);
      if (!limitSnapshot.exists()) throw new Error('O limite orçamentário não existe.');
      const before = limitSnapshot.data().campos;
      const amount = reservation.campos.valorCentavos;
      const after = releaseReservationTotals(before, amount);
      transaction.update(limitRef, {
        campos: { ...before, ...after },
        ultimoMovimentoId: movementRef.id,
        updatedBy: userId,
        updatedAt: serverTimestamp()
      });
      transaction.update(reservationRef, {
        campos: { ...reservation.campos, situacao: 'CANCELADA' },
        updatedBy: userId,
        updatedAt: serverTimestamp()
      });
      writeMovement(transaction, movementRef, {
        acao: 'RESERVA_CANCELADA',
        limiteId: reservation.campos.limiteId,
        reservaId: reservationId,
        usuarioId: userId,
        justificativa: reason,
        valorCentavos: amount,
        totaisAntes: totalsOf(before),
        totaisDepois: after
      });
    });
  }

  return {
    listLimits,
    listReservations,
    listLinkages,
    listMovements,
    createLimit,
    adjustLimit,
    reserveBudget,
    convertReservation,
    recordCommitment,
    releaseReservation
  };
}

function writeMovement(transaction, movementRef, fields) {
  transaction.set(movementRef, {
    ...fields,
    reservaId: fields.reservaId ?? null,
    vinculacaoId: fields.vinculacaoId ?? null,
    schemaVersion: 1,
    createdAt: serverTimestamp()
  });
}

function totalsOf(fields) {
  return {
    orcamentoAtualizadoCentavos: fields.orcamentoAtualizadoCentavos ?? 0,
    orcamentoReservadoCentavos: fields.orcamentoReservadoCentavos ?? 0,
    valorVinculadoCentavos: fields.valorVinculadoCentavos ?? 0,
    valorEmpenhadoCentavos: fields.valorEmpenhadoCentavos ?? 0
  };
}

function requiredText(value, message) {
  const text = String(value ?? '').trim();
  if (!text) throw new Error(message);
  return text;
}
