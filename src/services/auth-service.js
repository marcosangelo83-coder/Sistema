import {
  doc,
  getDoc,
  serverTimestamp,
  updateDoc
} from 'firebase/firestore';
import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword
} from 'firebase/auth';
import { deleteApp, initializeApp } from 'firebase/app';

export const MIN_PASSWORD_LENGTH = 8;

export function watchSession(auth, callback) {
  return onAuthStateChanged(auth, callback);
}

export async function signIn(auth, email, password) {
  return signInWithEmailAndPassword(auth, email, password);
}

export async function requestPasswordReset(auth, email) {
  const address = String(email ?? '').trim();
  if (!address) throw new Error('Informe o e-mail para recuperar a senha.');
  await sendPasswordResetEmail(auth, address);
}

export function validateNewPassword(newPassword, currentPassword) {
  if (String(newPassword ?? '').length < MIN_PASSWORD_LENGTH) {
    throw new Error(`A nova senha deve ter ao menos ${MIN_PASSWORD_LENGTH} caracteres.`);
  }
  if (newPassword === currentPassword) throw new Error('A nova senha deve ser diferente da senha atual.');
}

/** Troca a senha do usuário logado e encerra a exigência de troca no perfil. */
export async function completeFirstPasswordChange(auth, db, currentPassword, newPassword) {
  validateNewPassword(newPassword, currentPassword);
  const user = auth.currentUser;
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, currentPassword));
  await updatePassword(user, newPassword);
  await updateDoc(doc(db, 'perfisAcesso', user.uid), {
    precisaTrocarSenha: false,
    updatedAt: serverTimestamp()
  });
}

/** Cria a conta no Authentication sem trocar a sessão do administrador (app secundário). */
export async function createAuthAccount(config, email, password, saveProfile, profileExists) {
  const secondary = initializeApp(config, `criacao-usuario-${Date.now()}`);
  try {
    const credential = await createUserWithEmailAndPassword(getAuth(secondary), email, password);
    try {
      await saveProfile(credential.user.uid);
    } catch (error) {
      let exists;
      try {
        exists = await profileExists(credential.user.uid);
      } catch (verificationError) {
        throw new Error(`Não foi possível confirmar o perfil da conta ${credential.user.uid}; revise-a antes de tentar novamente: ${verificationError.message}`);
      }
      if (exists) {
        throw new Error(`A conta ${credential.user.uid} foi criada, mas a confirmação do perfil falhou. Revise o cadastro: ${error.message}`);
      }
      try {
        await deleteUser(credential.user);
      } catch (cleanupError) {
        throw new Error(`O perfil não foi salvo (${error.message}) e a conta ${credential.user.uid} não pôde ser removida: ${cleanupError.message}`);
      }
      throw error;
    }
    return credential.user.uid;
  } finally {
    await deleteApp(secondary);
  }
}

export async function signOutUser(auth) {
  return signOut(auth);
}

export async function getActiveProfile(db, user) {
  const snapshot = await getDoc(doc(db, 'perfisAcesso', user.uid));
  if (!snapshot.exists()) return null;
  const profile = snapshot.data();
  return profile.ativo === true ? profile : null;
}
