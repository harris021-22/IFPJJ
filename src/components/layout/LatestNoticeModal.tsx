import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CalendarClock,
  CalendarDays,
  CreditCard,
  Megaphone,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useMural } from '../../contexts/MuralContext';
import { usePwaInstall } from '../../contexts/PwaInstallContext';
import { formatDateTimeBR } from '../../lib/dates';
import { resolveNoticeTargetPath } from '../../services/mural';
import type { MuralNoticeCategory } from '../../types/models';
import { Modal } from '../ui/Modal';

const CATEGORY_META: Record<
  MuralNoticeCategory,
  { label: string; badgeClass: string; boxClass: string; Icon: typeof Megaphone }
> = {
  announcement: {
    label: 'Comunicado da Academia',
    badgeClass: 'bg-red-100 text-[#C81E1E]',
    boxClass: 'border-red-200 bg-red-50/60',
    Icon: Megaphone,
  },
  schedule_cancelled: {
    label: 'Aula Cancelada',
    badgeClass: 'bg-red-100 text-[#C81E1E]',
    boxClass: 'border-red-300 bg-red-50',
    Icon: AlertTriangle,
  },
  schedule_day: {
    label: 'Dia de Treino',
    badgeClass: 'bg-emerald-100 text-emerald-800',
    boxClass: 'border-emerald-200 bg-emerald-50/50',
    Icon: CalendarClock,
  },
  schedule_reminder: {
    label: 'Lembrete de Aula',
    badgeClass: 'bg-blue-100 text-blue-800',
    boxClass: 'border-blue-200 bg-blue-50/50',
    Icon: CalendarClock,
  },
  payment: {
    label: 'Mensalidade',
    badgeClass: 'bg-amber-100 text-amber-900',
    boxClass: 'border-amber-200 bg-amber-50/50',
    Icon: CreditCard,
  },
  event: {
    label: 'Evento do Calendário',
    badgeClass: 'bg-indigo-100 text-indigo-800',
    boxClass: 'border-indigo-200 bg-indigo-50/50',
    Icon: CalendarDays,
  },
};

export function LatestNoticeModal() {
  const { userProfile } = useAuth();
  const { entryPopupNotice, dismissEntryPopup } = useMural();
  const { showFirstVisitModal } = usePwaInstall();
  const navigate = useNavigate();
  const location = useLocation();

  if (!userProfile || !entryPopupNotice || showFirstVisitModal) return null;
  if (location.pathname === '/mural') return null;

  const meta = CATEGORY_META[entryPopupNotice.category] ?? CATEGORY_META.announcement;
  const Icon = meta.Icon;
  const actionPath = resolveNoticeTargetPath(entryPopupNotice.url, userProfile.role);

  return (
    <Modal
      open
      onClose={() => dismissEntryPopup(true)}
      title="Último Aviso do Mural"
      subtitle={
        entryPopupNotice.createdAt
          ? formatDateTimeBR(entryPopupNotice.createdAt)
          : 'Recente'
      }
      size="md"
    >
      <div className="space-y-4">
        <div className={`rounded-2xl border p-4 ${meta.boxClass}`}>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${meta.badgeClass}`}
            >
              <Icon className="h-3.5 w-3.5" />
              {meta.label}
            </span>
            {entryPopupNotice.poloName ? (
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                {entryPopupNotice.poloName}
              </span>
            ) : null}
          </div>

          <h3 className="mt-3 text-base font-extrabold text-slate-900">
            {entryPopupNotice.title}
          </h3>
          <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-slate-700">
            {entryPopupNotice.body}
          </p>

          {entryPopupNotice.imageUrl ? (
            <img
              src={entryPopupNotice.imageUrl}
              alt={`Foto de ${entryPopupNotice.title}`}
              className="mt-3 max-h-56 w-full rounded-xl border border-slate-200 bg-white object-cover"
            />
          ) : null}

          <p className="mt-3 text-[11px] font-medium text-slate-500">
            Por {entryPopupNotice.authorName}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={() => {
              dismissEntryPopup(true);
              navigate(`/mural?expand=${encodeURIComponent(entryPopupNotice.id)}`);
            }}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
          >
            <Bell className="h-3.5 w-3.5 text-[#C81E1E]" />
            Ver Mural Completo
          </button>

          {actionPath ? (
            <button
              type="button"
              onClick={() => {
                dismissEntryPopup(true);
                navigate(actionPath);
              }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#C81E1E]/30 bg-red-50 px-3.5 py-2 text-xs font-bold text-[#C81E1E] hover:bg-red-100"
            >
              Abrir Tela
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => dismissEntryPopup(true)}
            className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[#0F172A] px-5 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            Entendi
          </button>
        </div>
      </div>
    </Modal>
  );
}
