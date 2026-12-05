import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useToast } from '../components/ui/Toast';
import { callSendTestPushNotification, isPushVapidConfigured } from '../lib/firebase';
import {
  checkPushSupported,
  DEFAULT_NOTIFICATION_PREFERENCES,
  disablePushOnCurrentDevice,
  enablePushForUser,
  getNotificationPermissionState,
  isIosNonStandalone,
  syncExistingPushToken,
  updatePushPreferencesForUser,
  type NotificationPermissionState,
} from '../services/pushNotifications';
import type { NotificationPreferences } from '../types/models';
import { useAuth } from './AuthContext';

interface PushNotificationsContextValue {
  supported: boolean;
  vapidConfigured: boolean;
  iosRequiresInstall: boolean;
  permission: NotificationPermissionState;
  isEnabledOnDevice: boolean;
  loading: boolean;
  sendingTest: boolean;
  preferences: NotificationPreferences;
  enablePush: () => Promise<boolean>;
  disablePush: () => Promise<void>;
  updatePreferences: (next: NotificationPreferences) => Promise<void>;
  sendTestPush: () => Promise<void>;
}

const PushNotificationsContext = createContext<PushNotificationsContextValue | null>(null);

export function PushNotificationsProvider({ children }: { children: ReactNode }) {
  const { userProfile } = useAuth();
  const { showToast } = useToast();

  const [supported, setSupported] = useState(false);
  const [iosRequiresInstall, setIosRequiresInstall] = useState(false);
  const [permission, setPermission] = useState<NotificationPermissionState>(() =>
    getNotificationPermissionState(),
  );
  const [isEnabledOnDevice, setIsEnabledOnDevice] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [preferences, setPreferences] = useState<NotificationPreferences>(
    DEFAULT_NOTIFICATION_PREFERENCES,
  );

  const userPaymentsPref = userProfile?.notificationPreferences?.payments;
  const userSchedulesPref = userProfile?.notificationPreferences?.schedules;

  useEffect(() => {
    setIosRequiresInstall(isIosNonStandalone());
    void checkPushSupported().then((ok) => {
      setSupported(ok);
      setPermission(getNotificationPermissionState());
    });
  }, []);

  useEffect(() => {
    if (userPaymentsPref !== undefined || userSchedulesPref !== undefined) {
      setPreferences({
        payments: userPaymentsPref ?? true,
        schedules: userSchedulesPref ?? true,
      });
    } else {
      setPreferences(DEFAULT_NOTIFICATION_PREFERENCES);
    }
  }, [userProfile?.uid, userPaymentsPref, userSchedulesPref]);

  useEffect(() => {
    if (!userProfile?.uid) {
      setIsEnabledOnDevice(false);
      return;
    }

    const currentPermission = getNotificationPermissionState();
    setPermission(currentPermission);
    if (currentPermission !== 'granted') {
      setIsEnabledOnDevice(false);
      return;
    }

    let active = true;
    const prefsToSync: NotificationPreferences = {
      payments: userPaymentsPref ?? true,
      schedules: userSchedulesPref ?? true,
    };

    void syncExistingPushToken(userProfile.uid, prefsToSync).then((synced) => {
      if (active) {
        setIsEnabledOnDevice(synced);
      }
    });

    return () => {
      active = false;
    };
  }, [userProfile?.uid, userPaymentsPref, userSchedulesPref]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as
        | {
            type?: string;
            payload?: { title?: string; body?: string; url?: string; tag?: string };
          }
        | undefined;
      if (data?.type === 'IFPJJ_PUSH_RECEIVED' && data.payload) {
        const title = data.payload.title ?? 'IFPJJ';
        const body = data.payload.body ?? '';
        const targetUrl =
          data.payload.url &&
          data.payload.url !== '/' &&
          data.payload.url !== '/aluno' &&
          data.payload.url !== '/aluno/checkin'
            ? data.payload.url
            : '/mural?expand=latest';
        showToast(body ? `${title} — ${body}` : title, 'info', {
          actionLabel: 'Abrir Mural de Avisos',
          onClick: () => {
            window.dispatchEvent(
              new CustomEvent('ifpjj:navigate', { detail: { to: targetUrl } }),
            );
          },
        });
      }
    };

    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, [showToast]);

  const enablePush = useCallback(async (): Promise<boolean> => {
    if (!userProfile?.uid) return false;
    setLoading(true);
    try {
      const res = await enablePushForUser(userProfile.uid, preferences);
      setPermission(res.permission);
      if (res.enabled) {
        setIsEnabledOnDevice(true);
        showToast('Notificações ativadas neste dispositivo!', 'success');
        return true;
      }
      setIsEnabledOnDevice(false);
      if (res.reason) {
        showToast(res.reason, res.permission === 'denied' ? 'error' : 'info');
      }
      return false;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao ativar notificações.';
      showToast(msg, 'error');
      return false;
    } finally {
      setLoading(false);
    }
  }, [userProfile?.uid, preferences, showToast]);

  const disablePush = useCallback(async (): Promise<void> => {
    if (!userProfile?.uid) return;
    setLoading(true);
    try {
      await disablePushOnCurrentDevice(userProfile.uid);
      setIsEnabledOnDevice(false);
      showToast('Notificações desativadas neste dispositivo.', 'info');
    } catch {
      showToast('Não foi possível desativar as notificações neste dispositivo.', 'error');
    } finally {
      setLoading(false);
    }
  }, [userProfile?.uid, showToast]);

  const updatePreferences = useCallback(
    async (next: NotificationPreferences): Promise<void> => {
      if (!userProfile?.uid) return;
      const previous = preferences;
      setPreferences(next);
      try {
        await updatePushPreferencesForUser(userProfile.uid, next);
        showToast('Preferências de notificação atualizadas!', 'success');
      } catch {
        setPreferences(previous);
        showToast('Erro ao salvar preferências de notificação.', 'error');
      }
    },
    [userProfile?.uid, preferences, showToast],
  );

  const sendTestPush = useCallback(async (): Promise<void> => {
    if (!userProfile?.uid) return;
    setSendingTest(true);
    try {
      const res = await callSendTestPushNotification();
      if (res.sentCount > 0) {
        showToast('Notificação de teste enviada! Verifique sua barra de notificações.', 'success');
      } else {
        showToast(
          'Nenhum dispositivo ativo encontrado para receber o teste. Ative as notificações primeiro.',
          'info',
        );
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao enviar notificação de teste.';
      showToast(msg, 'error');
    } finally {
      setSendingTest(false);
    }
  }, [userProfile?.uid, showToast]);

  const value = useMemo<PushNotificationsContextValue>(
    () => ({
      supported,
      vapidConfigured: isPushVapidConfigured,
      iosRequiresInstall,
      permission,
      isEnabledOnDevice,
      loading,
      sendingTest,
      preferences,
      enablePush,
      disablePush,
      updatePreferences,
      sendTestPush,
    }),
    [
      supported,
      iosRequiresInstall,
      permission,
      isEnabledOnDevice,
      loading,
      sendingTest,
      preferences,
      enablePush,
      disablePush,
      updatePreferences,
      sendTestPush,
    ],
  );

  return (
    <PushNotificationsContext.Provider value={value}>
      {children}
    </PushNotificationsContext.Provider>
  );
}

export function usePushNotifications(): PushNotificationsContextValue {
  const ctx = useContext(PushNotificationsContext);
  if (!ctx) {
    throw new Error('usePushNotifications deve ser utilizado dentro de PushNotificationsProvider.');
  }
  return ctx;
}
