import { useState } from 'react';
import { Bell, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { usePushNotifications } from '../../contexts/PushNotificationsContext';

export function PushNotificationBanner() {
  const { userProfile } = useAuth();
  const {
    supported,
    vapidConfigured,
    iosRequiresInstall,
    permission,
    isEnabledOnDevice,
    loading,
    enablePush,
  } = usePushNotifications();
  const [dismissed, setDismissed] = useState(false);

  if (!userProfile || dismissed) return null;
  if (!vapidConfigured || isEnabledOnDevice) return null;
  if (permission !== 'default') return null;
  if (!supported && !iosRequiresInstall) return null;

  return (
    <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0F172A] text-white">
          <Bell className="h-4 w-4" />
        </div>
        <div className="text-xs sm:text-sm">
          <p className="font-semibold text-slate-900">Ative as notificações push</p>
          {iosRequiresInstall ? (
            <p className="text-slate-500">
              No iPhone/iPad, adicione o app à Tela de Início para receber avisos de dias de aula,
              aulas canceladas e comunicados da academia.
            </p>
          ) : (
            <p className="text-slate-500">
              Receba avisos nos dias de treino, aulas canceladas, vencimentos e comunicados da
              academia.
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        {!iosRequiresInstall ? (
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              void enablePush();
            }}
            className="min-h-9 rounded-lg bg-[#C81E1E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
          >
            {loading ? 'Ativando...' : 'Ativar'}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          aria-label="Ocultar aviso de notificações"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
