import { initializeApp, getApps, deleteApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
  signOut,
  type Auth,
} from 'firebase/auth';
import { doc, getDoc, getFirestore, type Firestore } from 'firebase/firestore';
import { getFunctions, httpsCallable, type Functions } from 'firebase/functions';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim() ?? '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() ?? '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() ?? '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() ?? '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() ?? '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() ?? '',
};

const isPlaceholder = (value: string): boolean => {
  if (!value) return true;
  const lower = value.toLowerCase();
  return lower.includes('seu_') || lower.includes('your_') || lower === 'changeme';
};

export const isFirebaseConfigured =
  !isPlaceholder(firebaseConfig.apiKey) &&
  !isPlaceholder(firebaseConfig.projectId) &&
  !isPlaceholder(firebaseConfig.authDomain) &&
  !isPlaceholder(firebaseConfig.appId);

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let functions: Functions | null = null;
let googleProvider: GoogleAuthProvider | null = null;

if (isFirebaseConfigured) {
  app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  functions = getFunctions(app, 'southamerica-east1');
  googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: 'select_account' });
}

export { app, auth, db, functions, googleProvider };

/**
 * Tenta excluir o usuário via Cloud Function (Firestore + Firebase Auth).
 * Caso a Cloud Function ainda não esteja publicada (ex.: plano Spark), retorna usedCloudFunction: false
 * para permitir fallback no Firestore pelo cliente.
 */
export async function tryCallDeleteUserPermanently(params: {
  targetUid?: string | null;
  studentId?: string | null;
}): Promise<{ usedCloudFunction: boolean; authDeleted: boolean }> {
  if (!functions) {
    return { usedCloudFunction: false, authDeleted: false };
  }
  try {
    const fn = httpsCallable<
      { targetUid?: string | null; studentId?: string | null },
      { deleted: boolean; authDeleted: boolean }
    >(functions, 'deleteUserPermanently');
    const res = await fn(params);
    return {
      usedCloudFunction: true,
      authDeleted: Boolean(res.data?.authDeleted),
    };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'functions/permission-denied' || code === 'functions/unauthenticated') {
      throw err;
    }
    return { usedCloudFunction: false, authDeleted: false };
  }
}

/**
 * Cria um usuário no Firebase Auth usando uma instância secundária temporária,
 * evitando deslogar o Administrador ou Professor atualmente conectado.
 */
export async function createSecondaryAuthUser(
  email: string,
  password: string,
  displayName: string,
): Promise<string> {
  if (!isFirebaseConfigured) {
    throw new Error('Firebase não configurado.');
  }

  const secondaryAppName = `secondary-auth-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    try {
      const credential = await createUserWithEmailAndPassword(secondaryAuth, email, password);
      if (displayName.trim()) {
        await updateProfile(credential.user, { displayName: displayName.trim() });
      }
      return credential.user.uid;
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code !== 'auth/email-already-in-use') {
        throw err;
      }

      // Se o e-mail já existe no Auth mas o documento users/{uid} foi excluído do Firestore,
      // reaproveita o UID (quando a senha informada coincidir) para recriar o cadastro zerado.
      let existingUid: string;
      try {
        const signedIn = await signInWithEmailAndPassword(secondaryAuth, email, password);
        existingUid = signedIn.user.uid;
        if (displayName.trim()) {
          await updateProfile(signedIn.user, { displayName: displayName.trim() });
        }
      } catch {
        throw err;
      }

      if (db) {
        const userSnap = await getDoc(doc(db, 'users', existingUid));
        if (userSnap.exists()) {
          throw err;
        }
      }

      return existingUid;
    }
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // Ignore signOut cleanup errors
    }
    await deleteApp(secondaryApp);
  }
}
