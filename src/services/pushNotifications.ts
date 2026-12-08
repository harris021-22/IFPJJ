import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { deleteToken, getMessaging, getToken, isSupported } from 'firebase/messaging';
import {
  app,
  db,
  FIREBASE_VAPID_KEY,
  isFirebaseConfigured,
  isPushVapidConfigured,
} from '../lib/firebase';
import type {
  NotificationPreferences,
  PushAudienceType,
  PushBroadcast,
  PushTokenRecord,
} from '../types/models';
import { updateUserNotificationPreferences } from './users';

const PUSH_TOKEN_KEY = 'ifpjj_push_token';
const PUSH_DOC_ID_KEY = 'ifpjj_push_token_doc_id';
const PUSH_DISABLED_KEY = 'ifpjj_push_disabled';

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  payments: true,
  schedules: true,
};

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export function detectPushPlatform(): PushTokenRecord['platform'] {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent.toLowerCase();
  const isIpadTouch =
    navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1;
  if (/iphone|ipad|ipod/.test(ua) || isIpadTouch) {
    return 'ios';
  }
  if (/android/.test(ua)) {
    return 'android';
  }
  if (/windows|macintosh|linux/.test(ua)) {
    return 'desktop';
  }
  return 'web';
}

export function isIosNonStandalone(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (detectPushPlatform() !== 'ios') return false;
  const navWithStandalone = navigator as Navigator & { standalone?: boolean };
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    navWithStandalone.standalone === true;
  return !isStandalone;
}

export function getNotificationPermissionState(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function checkPushSupported(): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return false;
  }
  try {
    return await isSupported();
  } catch {
    return false;
  }
}

async function buildTokenDocId(uid: string, token: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const encoded = new TextEncoder().encode(token);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 32);
      return `${uid}_${hex}`;
    } catch {
      // Fallback determinístico abaixo
    }
  }
  let hash = 2166136261;
  for (let i = 0; i < token.length; i += 1) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${uid}_${(hash >>> 0).toString(16)}_${token.length}`;
}

async function getActiveServiceWorkerRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing && (existing.active || existing.waiting || existing.installing)) {
    if (existing.active) return existing;
  }

  const readyWithTimeout = Promise.race<ServiceWorkerRegistration>([
    navigator.serviceWorker.ready,
    new Promise<ServiceWorkerRegistration>((_, reject) => {
      window.setTimeout(() => {
        reject(
          new Error(
            'O Service Worker do PWA ainda não está ativo neste ambiente. Use a versão de produção ou preview para testar notificações push.',
          ),
        );
      }, 8000);
    }),
  ]);

  return readyWithTimeout;
}

async function persistPushToken(
  uid: string,
  token: string,
  prefs: NotificationPreferences,
): Promise<string> {
  if (!db) throw new Error('Firebase Firestore não inicializado.');

  const docId = await buildTokenDocId(uid, token);
  const previousDocId = window.localStorage.getItem(PUSH_DOC_ID_KEY);
  if (previousDocId && previousDocId !== docId) {
    await deleteDoc(doc(db, 'pushTokens', previousDocId)).catch(() => undefined);
  }

  await setDoc(
    doc(db, 'pushTokens', docId),
    {
      uid,
      token,
      platform: detectPushPlatform(),
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 240) : '',
      enabled: true,
      notifyPayments: prefs.payments,
      notifySchedules: prefs.schedules,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  window.localStorage.setItem(PUSH_TOKEN_KEY, token);
  window.localStorage.setItem(PUSH_DOC_ID_KEY, docId);
  window.localStorage.removeItem(PUSH_DISABLED_KEY);
  return docId;
}

export async function enablePushForUser(
  uid: string,
  prefs: NotificationPreferences,
): Promise<{
  enabled: boolean;
  permission: NotificationPermissionState;
  reason?: string;
}> {
  const supported = await checkPushSupported();
  if (!supported) {
    return {
      enabled: false,
      permission: getNotificationPermissionState(),
      reason: isIosNonStandalone()
        ? 'No iPhone/iPad, instale o app na Tela de Início antes de ativar as notificações.'
        : 'Este navegador não suporta notificações Web Push.',
    };
  }

  if (!isFirebaseConfigured || !app || !db) {
    return {
      enabled: false,
      permission: getNotificationPermissionState(),
      reason: 'Firebase ainda não configurado neste ambiente.',
    };
  }

  if (!isPushVapidConfigured) {
    return {
      enabled: false,
      permission: getNotificationPermissionState(),
      reason: 'Chave Web Push (VITE_FIREBASE_VAPID_KEY) ainda não configurada.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      enabled: false,
      permission,
      reason:
        permission === 'denied'
          ? 'As notificações foram bloqueadas no navegador. Libere nas configurações do site.'
          : 'Permissão de notificação não concedida.',
    };
  }

  const registration = await getActiveServiceWorkerRegistration();
  const messaging = getMessaging(app);
  const token = await getToken(messaging, {
    vapidKey: FIREBASE_VAPID_KEY,
    serviceWorkerRegistration: registration,
  });

  if (!token) {
    return {
      enabled: false,
      permission,
      reason: 'Não foi possível gerar o token de notificação para este dispositivo.',
    };
  }

  await persistPushToken(uid, token, prefs);
  await updateUserNotificationPreferences(uid, prefs);

  return { enabled: true, permission };
}

export async function syncExistingPushToken(
  uid: string,
  prefs: NotificationPreferences,
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (getNotificationPermissionState() !== 'granted') return false;
  if (window.localStorage.getItem(PUSH_DISABLED_KEY) === '1') return false;
  if (!isFirebaseConfigured || !isPushVapidConfigured || !app || !db) return false;

  const supported = await checkPushSupported();
  if (!supported) return false;

  try {
    const registration = await getActiveServiceWorkerRegistration();
    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey: FIREBASE_VAPID_KEY,
      serviceWorkerRegistration: registration,
    });
    if (!token) return false;
    await persistPushToken(uid, token, prefs);
    return true;
  } catch {
    return false;
  }
}

export async function updatePushPreferencesForUser(
  uid: string,
  prefs: NotificationPreferences,
): Promise<void> {
  if (!db) throw new Error('Firebase Firestore não inicializado.');

  await updateUserNotificationPreferences(uid, prefs);

  const tokensSnap = await getDocs(
    query(collection(db, 'pushTokens'), where('uid', '==', uid)),
  );
  if (tokensSnap.empty) return;

  const batch = writeBatch(db);
  for (const tokenDoc of tokensSnap.docs) {
    batch.update(tokenDoc.ref, {
      notifyPayments: prefs.payments,
      notifySchedules: prefs.schedules,
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

export async function disablePushOnCurrentDevice(uid: string): Promise<void> {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(PUSH_DISABLED_KEY, '1');

  const storedDocId = window.localStorage.getItem(PUSH_DOC_ID_KEY);
  const storedToken = window.localStorage.getItem(PUSH_TOKEN_KEY);

  if (db) {
    if (storedDocId) {
      await deleteDoc(doc(db, 'pushTokens', storedDocId)).catch(() => undefined);
    }
    if (storedToken) {
      const computedDocId = await buildTokenDocId(uid, storedToken);
      if (computedDocId !== storedDocId) {
        await deleteDoc(doc(db, 'pushTokens', computedDocId)).catch(() => undefined);
      }
    }
  }

  if (app && (await checkPushSupported())) {
    try {
      const messaging = getMessaging(app);
      await deleteToken(messaging);
    } catch {
      // Ignora erro ao revogar token no navegador
    }
  }

  window.localStorage.removeItem(PUSH_TOKEN_KEY);
  window.localStorage.removeItem(PUSH_DOC_ID_KEY);
}

export async function detachPushTokenOnLogout(uid: string): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const storedDocId = window.localStorage.getItem(PUSH_DOC_ID_KEY);
    const storedToken = window.localStorage.getItem(PUSH_TOKEN_KEY);
    if (db) {
      if (storedDocId) {
        await deleteDoc(doc(db, 'pushTokens', storedDocId)).catch(() => undefined);
      }
      if (storedToken) {
        const computedDocId = await buildTokenDocId(uid, storedToken);
        if (computedDocId !== storedDocId) {
          await deleteDoc(doc(db, 'pushTokens', computedDocId)).catch(() => undefined);
        }
      }
    }
    window.localStorage.removeItem(PUSH_TOKEN_KEY);
    window.localStorage.removeItem(PUSH_DOC_ID_KEY);
  } catch {
    // Nunca impede o logout
  }
}

function mapPushBroadcast(id: string, data: Record<string, unknown>): PushBroadcast {
  return {
    id,
    title: String(data.title ?? ''),
    body: String(data.body ?? ''),
    audienceType: (data.audienceType as PushAudienceType) ?? 'all',
    audienceLabel: String(data.audienceLabel ?? 'Todos os membros ativos'),
    poloId: (data.poloId as string | null) ?? null,
    poloName: (data.poloName as string | null) ?? null,
    imageUrl: (data.imageUrl as string | null) ?? null,
    url: String(data.url ?? '/mural'),
    sentByUid: String(data.sentByUid ?? ''),
    sentByName: String(data.sentByName ?? 'Administrador'),
    targetUsersCount: Number(data.targetUsersCount ?? 0),
    tokenCount: Number(data.tokenCount ?? 0),
    sentCount: Number(data.sentCount ?? 0),
    failedCount: Number(data.failedCount ?? 0),
    createdAt: (data.createdAt as PushBroadcast['createdAt']) ?? null,
  };
}

export async function listPushBroadcasts(maxItems = 30): Promise<PushBroadcast[]> {
  if (!db) return [];
  const q = query(
    collection(db, 'pushBroadcasts'),
    orderBy('createdAt', 'desc'),
    limit(maxItems),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => mapPushBroadcast(d.id, d.data()));
}

export async function listMyPushBroadcasts(
  senderUid: string,
  maxItems = 30,
): Promise<PushBroadcast[]> {
  if (!db || !senderUid) return [];
  const q = query(
    collection(db, 'pushBroadcasts'),
    where('sentByUid', '==', senderUid),
    orderBy('createdAt', 'desc'),
    limit(maxItems),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => mapPushBroadcast(d.id, d.data()));
}

export async function getActivePushSubscriptionsStats(): Promise<{
  devicesCount: number;
  usersCount: number;
}> {
  if (!db) return { devicesCount: 0, usersCount: 0 };
  const snap = await getDocs(
    query(collection(db, 'pushTokens'), where('enabled', '==', true)),
  );
  const uidSet = new Set<string>();
  snap.docs.forEach((d) => {
    const uid = d.data().uid;
    if (typeof uid === 'string' && uid) uidSet.add(uid);
  });
  return {
    devicesCount: snap.size,
    usersCount: uidSet.size,
  };
}
