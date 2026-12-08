import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CalendarClock,
  CalendarDays,
  CreditCard,
  Maximize2,
  Megaphone,
  Minimize2,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useMural } from '../../contexts/MuralContext';
import { formatDateTimeBR } from '../../lib/dates';
import { resolveNoticeTargetPath } from '../../services/mural';
import type { MuralNoticeCategory, MuralNoticeScope } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { CalendarEventsSection } from '../../components/events/CalendarEventsSection';
import { EmptyState } from '../../components/ui/EmptyState';
import { HubTabs } from '../../components/ui/HubTabs';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { AdminMessagesPage } from '../admin/AdminMessagesPage';

type FilterTab = 'all' | 'announcement' | 'event' | 'schedules' | 'payment';
type MuralHubTab = 'mural' | 'calendario' | 'enviar';

const CATEGORY_CONFIG: Record<
  MuralNoticeCategory,
  { label: string; badgeClass: string; borderClass: string; Icon: typeof Bell }
> = {
  announcement: {
    label: 'Comunicado',
    badgeClass: 'bg-red-100 text-[#C81E1E]',
    borderClass: 'border-slate-200 bg-white',
    Icon: Megaphone,
  },
  schedule_cancelled: {
    label: 'Aula Cancelada',
    badgeClass: 'bg-red-100 text-[#C81E1E]',
    borderClass: 'border-red-200 bg-red-50/40',
    Icon: AlertTriangle,
  },
  schedule_day: {
    label: 'Dia de Treino',
    badgeClass: 'bg-emerald-100 text-emerald-800',
    borderClass: 'border-slate-200 bg-white',
    Icon: CalendarClock,
  },
  schedule_reminder: {
    label: 'Lembrete de Aula',
    badgeClass: 'bg-blue-100 text-blue-800',
    borderClass: 'border-slate-200 bg-white',
    Icon: CalendarClock,
  },
  payment: {
    label: 'Mensalidade',
    badgeClass: 'bg-amber-100 text-amber-900',
    borderClass: 'border-slate-200 bg-white',
    Icon: CreditCard,
  },
  event: {
    label: 'Evento',
    badgeClass: 'bg-indigo-100 text-indigo-800',
    borderClass: 'border-indigo-200 bg-white',
    Icon: CalendarDays,
  },
};

function getAudienceTagLabel(scope: MuralNoticeScope, poloName?: string | null): string | null {
  switch (scope) {
    case 'all':
      return 'Aviso Geral';
    case 'students':
      return 'Somente Alunos';
    case 'professors':
      return 'Somente Professores';
    case 'staff':
      return 'Professores e Monitores';
    case 'polo':
      return poloName ? `Só Polo ${poloName}` : 'Só do Polo';
    case 'polo_monitors':
      return poloName ? `Só Monitores • ${poloName}` : 'Só Meus Monitores';
    case 'user':
      return 'Pessoal';
    default:
      return null;
  }
}

export function MuralPage() {
  const { userProfile, isPoloBillingExempt } = useAuth();
  const { notices, unreadCount, loading, markAllSeen } = useMural();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filter, setFilter] = useState<FilterTab>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ title: string; url: string } | null>(null);

  const expandParam = searchParams.get('expand');

  useEffect(() => {
    if (!loading) {
      markAllSeen();
    }
  }, [loading, notices.length, markAllSeen]);

  useEffect(() => {
    if (!expandParam || loading || notices.length === 0) return;

    if (expandParam === 'latest') {
      setExpandedId(notices[0].id);
    } else if (notices.some((n) => n.id === expandParam)) {
      setExpandedId(expandParam);
    }

    const next = new URLSearchParams(searchParams);
    next.delete('expand');
    setSearchParams(next, { replace: true });
  }, [expandParam, loading, notices, searchParams, setSearchParams]);

  const filteredNotices = useMemo(() => {
    if (filter === 'all') return notices;
    if (filter === 'announcement') {
      return notices.filter((n) => n.category === 'announcement');
    }
    if (filter === 'event') {
      return notices.filter((n) => n.category === 'event');
    }
    if (filter === 'schedules') {
      return notices.filter(
        (n) =>
          n.category === 'schedule_cancelled' ||
          n.category === 'schedule_day' ||
          n.category === 'schedule_reminder',
      );
    }
    return notices.filter((n) => n.category === 'payment');
  }, [notices, filter]);

  if (!userProfile) return null;

  const canComposeNotices =
    userProfile.role === 'admin' ||
    userProfile.role === 'developer' ||
    userProfile.role === 'professor';

  const rawTab = searchParams.get('tab');
  const activeSection: MuralHubTab =
    canComposeNotices && rawTab === 'enviar'
      ? 'enviar'
      : rawTab === 'calendario'
        ? 'calendario'
        : 'mural';

  const handleSectionChange = (nextTab: MuralHubTab) => {
    setSearchParams(nextTab === 'mural' ? {} : { tab: nextTab }, { replace: true });
  };

  const toggleExpand = (noticeId: string) => {
    setExpandedId((prev) => (prev === noticeId ? null : noticeId));
  };

  return (
    <AppShell
      title={canComposeNotices ? 'Mural, Eventos & Avisos' : 'Mural & Calendário'}
      subtitle={
        activeSection === 'enviar'
          ? 'Publique comunicados com foto no mural e envie notificações push direcionadas'
          : activeSection === 'calendario'
            ? 'Eventos do ano, campeonatos, exames de faixa e programação oficial da rede'
            : 'Comunicados, dias de treino e cancelamentos (cada aviso permanece no mural por 72h)'
      }
      actions={
        canComposeNotices && activeSection === 'mural' ? (
          <button
            type="button"
            onClick={() => handleSectionChange('enviar')}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C]"
          >
            <Megaphone className="h-4 w-4" />
            Criar Novo Aviso
          </button>
        ) : undefined
      }
    >
      <HubTabs
        tabs={[
          {
            id: 'mural',
            label: 'Mural de Avisos',
            icon: Bell,
            badge: unreadCount,
          },
          {
            id: 'calendario',
            label: 'Calendário de Eventos',
            icon: CalendarDays,
          },
          ...(canComposeNotices
            ? [
                {
                  id: 'enviar' as const,
                  label: 'Enviar Aviso',
                  icon: Megaphone,
                },
              ]
            : []),
        ]}
        activeTab={activeSection}
        onChange={handleSectionChange}
      />

      {activeSection === 'enviar' ? (
        <AdminMessagesPage embedded />
      ) : activeSection === 'calendario' ? (
        <CalendarEventsSection />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'all', label: `Todos (${notices.length})` },
                { id: 'announcement', label: 'Comunicados' },
                { id: 'event', label: 'Eventos' },
                { id: 'schedules', label: 'Aulas e Cancelamentos' },
                ...(!isPoloBillingExempt
                  ? ([{ id: 'payment', label: 'Mensalidade' }] as const)
                  : []),
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`min-h-9 rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                  filter === item.id
                    ? 'border-[#C81E1E] bg-[#C81E1E] text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

        {loading ? (
          <CardSkeleton rows={4} />
        ) : filteredNotices.length === 0 ? (
          <EmptyState
            icon={Bell}
            title="Nenhum aviso neste filtro"
            description="Quando houver comunicados da academia, lembretes de treino ou avisos de aula cancelada, eles aparecerão aqui."
          />
        ) : (
          <div className="space-y-3.5">
            {filteredNotices.map((notice, index) => {
              const cfg = CATEGORY_CONFIG[notice.category] ?? CATEGORY_CONFIG.announcement;
              const Icon = cfg.Icon;
              const targetPath = resolveNoticeTargetPath(notice.url, userProfile.role);
              const isNewest = index === 0 && filter === 'all';
              const isExpanded = expandedId === notice.id;
              const audienceTag = getAudienceTagLabel(notice.scope, notice.poloName);

              return (
                <article
                  key={notice.id}
                  role="button"
                  tabIndex={0}
                  aria-expanded={isExpanded}
                  onClick={() => toggleExpand(notice.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleExpand(notice.id);
                    }
                  }}
                  className={`cursor-pointer select-text transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C81E1E] ${
                    isExpanded
                      ? 'rounded-3xl border-2 border-[#C81E1E]/60 bg-white p-6 shadow-xl ring-4 ring-[#C81E1E]/10 sm:p-8'
                      : `rounded-2xl border p-4 shadow-2xs hover:border-slate-300 hover:shadow-sm sm:p-5 ${cfg.borderClass} ${
                          isNewest ? 'ring-1 ring-[#C81E1E]/30' : ''
                        }`
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full font-bold ${cfg.badgeClass} ${
                          isExpanded ? 'px-3 py-1 text-xs' : 'px-2.5 py-0.5 text-[11px]'
                        }`}
                      >
                        <Icon className={isExpanded ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
                        {cfg.label}
                      </span>
                      {isNewest ? (
                        <span className="rounded-full bg-[#0F172A] px-2.5 py-0.5 text-[10px] font-bold text-white uppercase">
                          Mais recente
                        </span>
                      ) : null}
                      {audienceTag ? (
                        <span
                          className={`rounded-full bg-slate-100 font-semibold text-slate-700 ${
                            isExpanded ? 'px-3 py-1 text-xs' : 'px-2.5 py-0.5 text-[11px]'
                          }`}
                        >
                          {audienceTag}
                        </span>
                      ) : notice.poloName ? (
                        <span
                          className={`rounded-full bg-slate-100 font-semibold text-slate-700 ${
                            isExpanded ? 'px-3 py-1 text-xs' : 'px-2.5 py-0.5 text-[11px]'
                          }`}
                        >
                          {notice.poloName}
                        </span>
                      ) : null}
                    </div>
                    <span
                      className={`tabular-nums font-medium ${
                        isExpanded ? 'text-xs font-semibold text-slate-600' : 'text-[11px] text-slate-500'
                      }`}
                    >
                      {formatDateTimeBR(notice.createdAt)}
                    </span>
                  </div>

                  <h2
                    className={
                      isExpanded
                        ? 'mt-4 text-xl leading-snug font-black text-slate-950 sm:text-2xl'
                        : 'mt-2.5 text-base font-extrabold text-slate-900'
                    }
                  >
                    {notice.title}
                  </h2>

                  <p
                    className={
                      isExpanded
                        ? 'mt-3 whitespace-pre-line rounded-2xl border border-slate-100 bg-slate-50/80 p-4 text-base leading-relaxed text-slate-800 sm:p-5 sm:text-lg sm:leading-8'
                        : 'mt-1 line-clamp-2 whitespace-pre-line text-sm leading-relaxed text-slate-600'
                    }
                  >
                    {notice.body}
                  </p>

                  {notice.imageUrl ? (
                    <div className="mt-3">
                      <img
                        src={notice.imageUrl}
                        alt={`Foto do aviso ${notice.title}`}
                        loading="lazy"
                        onClick={
                          isExpanded
                            ? (e) => {
                                e.stopPropagation();
                                setLightboxImage({ title: notice.title, url: notice.imageUrl! });
                              }
                            : undefined
                        }
                        className={
                          isExpanded
                            ? 'max-h-[460px] w-full cursor-zoom-in rounded-2xl border border-slate-200 bg-slate-100 object-contain'
                            : 'max-h-44 w-full rounded-xl border border-slate-200 bg-slate-100 object-cover'
                        }
                      />
                    </div>
                  ) : null}

                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 ${
                      isExpanded ? 'mt-5 pt-4 text-xs sm:text-sm text-slate-600' : 'mt-3 pt-2.5 text-xs text-slate-500'
                    }`}
                  >
                    <span>
                      Por <strong className="font-semibold text-slate-700">{notice.authorName}</strong>
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      {targetPath ? (
                        <Link
                          to={targetPath}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[#C81E1E]/30 bg-red-50 px-3 py-1.5 text-xs font-bold text-[#C81E1E] hover:bg-red-100"
                        >
                          Acessar
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      ) : null}

                      <span
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-bold transition-colors ${
                          isExpanded
                            ? 'bg-[#0F172A] text-white text-xs'
                            : 'bg-slate-100 text-slate-700 text-[11px]'
                        }`}
                      >
                        {isExpanded ? (
                          <>
                            <Minimize2 className="h-3.5 w-3.5" />
                            Recolher
                          </>
                        ) : (
                          <>
                            <Maximize2 className="h-3 w-3 text-[#C81E1E]" />
                            Ampliar para ler
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        </div>
      )}

      {lightboxImage ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Foto ampliada: ${lightboxImage.title}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-[2px]"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="relative w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3 text-white">
              <p className="truncate text-sm font-bold">{lightboxImage.title}</p>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white"
                aria-label="Fechar foto"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="bg-slate-950 p-3">
              <img
                src={lightboxImage.url}
                alt={lightboxImage.title}
                className="max-h-[75vh] w-full rounded-xl object-contain"
              />
            </div>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
