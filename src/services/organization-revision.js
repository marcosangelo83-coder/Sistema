import { doc, getDocFromServer, serverTimestamp } from 'firebase/firestore';

function revision(snapshot) {
  const value = snapshot.exists() ? snapshot.data().revisao : 0;
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Revisão organizacional inválida.');
  return value;
}

export function organizationRevisionRef(db) {
  return doc(db, 'configuracao', 'estruturaOrganizacional');
}

export async function readOrganizationRevision(db) {
  return revision(await getDocFromServer(organizationRevisionRef(db)));
}

export async function readOrganizationRevisionInTransaction(transaction, db) {
  return revision(await transaction.get(organizationRevisionRef(db)));
}

export function advanceOrganizationRevision(transaction, db, value, userId) {
  transaction.set(organizationRevisionRef(db), {
    revisao: value + 1,
    updatedBy: userId,
    updatedAt: serverTimestamp()
  });
}
