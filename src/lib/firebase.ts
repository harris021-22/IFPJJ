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
import { getStorage, type FirebaseStorage } from 'firebase/storage';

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

export const FIREBASE_VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY?.trim() ?? '';
export const isPushVapidConfigured = !isPlaceholder(FIREBASE_VAPID_KEY);

export const isFirebaseConfigured =
  !isPlaceholder(firebaseConfig.apiKey) &&
  !isPlaceholder(firebaseConfig.projectId) &&
  !isPlaceholder(firebaseConfig.authDomain) &&
  !isPlaceholder(firebaseConfig.appId);

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let storage: FirebaseStorage | null = null;
let functions: Functions | null = null;
let googleProvider: GoogleAuthProvider | null = null;

if (isFirebaseConfigured) {
  app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  storage = firebaseConfig.storageBucket ? getStorage(app) : null;
  functions = getFunctions(app, 'southamerica-east1');
  googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: 'select_account' });
}

export { app, auth, db, storage, functions, googleProvider };

/**
 * Tenta excluir o usuário via Cloud Function (Firestore + Firebase Auth).
 * Caso a Cloud Function ainda não esteja publicada (ex.: plano Spark), retorna usedCloudFunction: false
 * para permitir fallback no Firestore pelo cliente.
 */
export async function tryCallDeleteUserPermanently(params: {
  targetUid?: string | null;
  studentId?: string | null;
  email?: string | null;
}): Promise<{ usedCloudFunction: boolean; authDeleted: boolean }> {
  if (!functions) {
    return { usedCloudFunction: false, authDeleted: false };
  }
  try {
    const fn = httpsCallable<
      { targetUid?: string | null; studentId?: string | null; email?: string | null },
      { deleted: boolean; authDeleted: boolean }
    >(functions, 'deleteUserPermanently');
    const res = await fn(params);
    return {
      usedCloudFunction: true,
      authDeleted: Boolean(res.data?.authDeleted),
    };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'functions/not-found' || code === 'functions/unimplemented') {
      return { usedCloudFunction: false, authDeleted: false };
    }
    throw err;
  }
}

export interface CallableAvailabilityError {
  available: boolean;
  message?: string;
}

function mapCallableErrorMessage(err: unknown, fallbackMessage: string): string {
  const code = (err as { code?: string })?.code ?? '';
  const msg = (err as { message?: string })?.message ?? '';
  if (
    code === 'functions/not-found' ||
    code === 'functions/unavailable' ||
    code === 'functions/unimplemented' ||
    msg.toLowerCase().includes('cors') ||
    msg.toLowerCase().includes('network')
  ) {
    return 'Integração Mercado Pago / Cloud Functions (plano Blaze) ainda não publicada neste ambiente. Procure o Administrador ou Professor para pagamento em dinheiro.';
  }
  if (code === 'functions/failed-precondition') {
    return msg || 'Gateway Mercado Pago ainda não configurado pelo Administrador.';
  }
  return msg || fallbackMessage;
}

export async function callCreateCardSubscription(params: {
  planId: string;
  referenceMonth?: string;
}): Promise<{ preapprovalId: string; initPoint: string; status: string }> {
  if (!functions) {
    throw new Error('Firebase Functions não inicializado.');
  }
  try {
    const fn = httpsCallable<
      { planId: string; referenceMonth?: string },
      { preapprovalId: string; initPoint: string; status: string }
    >(functions, 'createCardSubscription');
    const res = await fn(params);
    return res.data;
  } catch (err: unknown) {
    throw new Error(mapCallableErrorMessage(err, 'Não foi possível iniciar a assinatura no cartão.'));
  }
}

export async function callCreatePixPayment(params: {
  planId: string;
  referenceMonth: string;
}): Promise<{
  paymentId: string;
  mpPaymentId: string;
  qrCodeBase64: string;
  copyPaste: string;
  expiresAtIso: string | null;
  status: string;
  reused?: boolean;
}> {
  if (!functions) {
    throw new Error('Firebase Functions não inicializado.');
  }
  try {
    const fn = httpsCallable<
      { planId: string; referenceMonth: string },
      {
        paymentId: string;
        mpPaymentId: string;
        qrCodeBase64: string;
        copyPaste: string;
        expiresAtIso: string | null;
        status: string;
        reused?: boolean;
      }
    >(functions, 'createPixPayment');
    const res = await fn(params);
    return res.data;
  } catch (err: unknown) {
    throw new Error(mapCallableErrorMessage(err, 'Não foi possível gerar o Pix no Mercado Pago.'));
  }
}

export async function callCancelMemberSubscription(params: {
  targetUid: string;
  reason?: string;
}): Promise<{ cancelled: boolean; mpCancelled: boolean }> {
  if (!functions) {
    return { cancelled: false, mpCancelled: false };
  }
  try {
    const fn = httpsCallable<
      { targetUid: string; reason?: string },
      { cancelled: boolean; mpCancelled: boolean }
    >(functions, 'cancelMemberSubscription');
    const res = await fn(params);
    return res.data;
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'functions/permission-denied' || code === 'functions/unauthenticated') {
      throw err;
    }
    return { cancelled: false, mpCancelled: false };
  }
}

export async function callCheckMercadoPagoStatus(): Promise<{
  connected: boolean;
  hasAccessToken: boolean;
  hasWebhookSecret: boolean;
  accountEmail?: string | null;
  accountId?: string | number | null;
  liveMode?: boolean;
  error?: string;
}> {
  if (!functions) {
    return {
      connected: false,
      hasAccessToken: false,
      hasWebhookSecret: false,
      error: 'Firebase Functions não inicializado.',
    };
  }
  try {
    const fn = httpsCallable<
      Record<string, never>,
      {
        connected: boolean;
        hasAccessToken: boolean;
        hasWebhookSecret: boolean;
        accountEmail?: string | null;
        accountId?: string | number | null;
        liveMode?: boolean;
        error?: string;
      }
    >(functions, 'checkMercadoPagoStatus');
    const res = await fn({});
    return res.data;
  } catch (err: unknown) {
    return {
      connected: false,
      hasAccessToken: false,
      hasWebhookSecret: false,
      error: mapCallableErrorMessage(err, 'Backend Cloud Functions ainda não publicado.'),
    };
  }
}

export async function callSendTestPushNotification(): Promise<{
  sentCount: number;
  tokenCount: number;
}> {
  if (!functions) {
    throw new Error('Firebase Functions não inicializado.');
  }
  try {
    const fn = httpsCallable<
      Record<string, never>,
      { sentCount: number; tokenCount: number }
    >(functions, 'sendTestPushNotification');
    const res = await fn({});
    return res.data;
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code ?? '';
    const msg = (err as { message?: string })?.message ?? '';
    if (
      code === 'functions/not-found' ||
      code === 'functions/unavailable' ||
      code === 'functions/unimplemented' ||
      msg.toLowerCase().includes('cors') ||
      msg.toLowerCase().includes('network')
    ) {
      throw new Error(
        'Cloud Function de notificações ainda não publicada no Firebase (plano Blaze). Consulte o SETUP_DEPLOY.md.',
      );
    }
    throw new Error(msg || 'Não foi possível enviar a notificação de teste.');
  }
}

export async function callSendCustomPushAnnouncement(params: {
  title: string;
  body: string;
  audienceType: 'all' | 'students' | 'professors' | 'staff' | 'polo' | 'polo_monitors';
  poloId?: string | null;
  imageUrl?: string | null;
  imagePath?: string | null;
  category?: 'announcement' | 'event';
  url?: string;
}): Promise<{
  broadcastId: string;
  targetUsersCount: number;
  tokenCount: number;
  sentCount: number;
  failedCount: number;
}> {
  if (!functions) {
    throw new Error('Firebase Functions não inicializado.');
  }
  try {
    const fn = httpsCallable<
      {
        title: string;
        body: string;
        audienceType: 'all' | 'students' | 'professors' | 'staff' | 'polo' | 'polo_monitors';
        poloId?: string | null;
        imageUrl?: string | null;
        imagePath?: string | null;
        category?: 'announcement' | 'event';
        url?: string;
      },
      {
        broadcastId: string;
        targetUsersCount: number;
        tokenCount: number;
        sentCount: number;
        failedCount: number;
      }
    >(functions, 'sendCustomPushAnnouncement');
    const res = await fn(params);
    return res.data;
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code ?? '';
    const msg = (err as { message?: string })?.message ?? '';
    if (
      code === 'functions/not-found' ||
      code === 'functions/unavailable' ||
      code === 'functions/unimplemented' ||
      msg.toLowerCase().includes('cors') ||
      msg.toLowerCase().includes('network')
    ) {
      throw new Error(
        'Cloud Function de envio de avisos ainda não publicada no Firebase.',
      );
    }
    throw new Error(msg || 'Não foi possível enviar o aviso.');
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
