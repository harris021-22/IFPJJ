import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  BellRing,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  ImagePlus,
  MapPin,
  Megaphone,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { formatDateBR, getTodayDateString } from '../../lib/dates';
import { callSendCustomPushAnnouncement } from '../../lib/firebase';
import { isSupportedImageFile } from '../../lib/media';
import { calendarEventSchema, type CalendarEventFormValues } from '../../schemas/event';
import {
  createCalendarEvent,
  deleteCalendarEvent,
  EVENT_CATEGORY_META,
  getDaysUntilEvent,
  isEventVisibleToUser,
  listCalendarEventsByYear,
  REMINDER_DAY_OPTIONS,
  updateCalendarEvent,
} from '../../services/events';
import { listPolos } from '../../services/polos';
import type { CalendarEvent, CalendarEventCategory, Polo } from '../../types/models';
import { EmptyState } from '../ui/EmptyState';
import { Modal } from '../ui/Modal';
import { CardSkeleton } from '../ui/Skeleton';
import { useToast } from '../ui/Toast';

const MONTH_OPTIONS = [
  { value: 'all', label: 'Todos os meses' },
  { value: '01', label: 'Janeiro' },
  { value: '02', label: 'Fevereiro' },
  { value: '03', label: 'Março' },
  { value: '04', label: 'Abril' },
  { value: '05', label: 'Maio' },
  { value: '06', label: 'Junho' },
  { value: '07', label: 'Julho' },
  { value: '08', label: 'Agosto' },
  { value: '09', label: 'Setembro' },
  { value: '10', label: 'Outubro' },
  { value: '11', label: 'Novembro' },
  { value: '12', label: 'Dezembro' },
] as const;

const MONTH_NAMES_FULL = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const MONTH_NAMES_SHORT = [
  'JAN',
  'FEV',
  'MAR',
  'ABR',
  'MAI',
  'JUN',
  'JUL',
  'AGO',
  'SET',
  'OUT',
  'NOV',
  'DEZ',
];

function formatMonthGroupHeading(yyyyMm: string): string {
  const [year, month] = yyyyMm.split('-');
  const idx = Number(month) - 1;
  return `${MONTH_NAMES_FULL[idx] ?? month} de ${year}`;
}

export function CalendarEventsSection() {
  const { userProfile, studentProfile } = useAuth();
  const { showToast } = useToast();

  const isAdminOrDev =
    userProfile?.role === 'admin' || userProfile?.role === 'developer';

  const currentYear = new Date().getFullYear();
  const todayStr = getTodayDateString();

  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | CalendarEventCategory>('all');
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [polos, setPolos] = useState<Polo[]>([]);
  const [loading, setLoading] = useState(true);
  const [notifyingEventId, setNotifyingEventId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ title: string; url: string } | null>(null);

  // Modal de criação/edição (somente Admin/Dev)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [pendingImageFile, setPendingImageFile] = useState<File | null>(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const [removeExistingImage, setRemoveExistingImage] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CalendarEventFormValues>({
    resolver: zodResolver(calendarEventSchema),
    defaultValues: {
      title: '',
      description: '',
      date: todayStr,
      endDate: '',
      startTime: '',
      location: '',
      category: 'campeonato',
      scope: 'all',
      poloId: '',
      reminderEnabled: true,
      reminderDaysBefore: [30, 7, 1, 0],
    },
  });

  const loadEvents = useCallback(
    async (forceRefresh = false) => {
      setLoading(true);
      try {
        const list = await listCalendarEventsByYear(selectedYear, forceRefresh);
        setEvents(list);
      } catch {
        showToast('Erro ao carregar calendário de eventos.', 'error');
      } finally {
        setLoading(false);
      }
    },
    [selectedYear, showToast],
  );

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    if (!isAdminOrDev) return;
    let active = true;
    listPolos()
      .then((list) => {
        if (active) setPolos(list);
      })
      .catch(() => {
        if (active) setPolos([]);
      });
    return () => {
      active = false;
    };
  }, [isAdminOrDev]);

  useEffect(() => {
    return () => {
      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
      }
    };
  }, [previewObjectUrl]);

  const clearPendingImageState = () => {
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
    }
    setPendingImageFile(null);
    setPreviewObjectUrl(null);
    setRemoveExistingImage(false);
  };

  const openCreateModal = () => {
    clearPendingImageState();
    setEditingEvent(null);
    reset({
      title: '',
      description: '',
      date:
        selectedYear === currentYear ? todayStr : `${selectedYear}-01-15`,
      endDate: '',
      startTime: '',
      location: '',
      category: 'campeonato',
      scope: 'all',
      poloId: polos[0]?.id ?? '',
      reminderEnabled: true,
      reminderDaysBefore: [30, 7, 1, 0],
    });
    setModalOpen(true);
  };

  const openEditModal = (ev: CalendarEvent) => {
    clearPendingImageState();
    setEditingEvent(ev);
    reset({
      title: ev.title,
      description: ev.description,
      date: ev.date,
      endDate: ev.endDate ?? '',
      startTime: ev.startTime ?? '',
      location: ev.location,
      category: ev.category,
      scope: ev.scope,
      poloId: ev.poloId ?? polos[0]?.id ?? '',
      reminderEnabled: ev.reminderEnabled,
      reminderDaysBefore:
        ev.reminderDaysBefore.length > 0 ? ev.reminderDaysBefore : [7, 1, 0],
    });
    setModalOpen(true);
  };

  const handleCloseModal = () => {
    clearPendingImageState();
    setModalOpen(false);
  };

  const handleEventPhotoSelect = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isSupportedImageFile(file)) {
      showToast('Selecione uma imagem válida (JPG, PNG ou WebP).', 'error');
      return;
    }
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
    }
    setPendingImageFile(file);
    setPreviewObjectUrl(URL.createObjectURL(file));
    setRemoveExistingImage(false);
  };

  const handleRemoveModalPhoto = () => {
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
    }
    setPendingImageFile(null);
    setPreviewObjectUrl(null);
    setRemoveExistingImage(true);
  };

  const watchedScope = watch('scope');
  const watchedReminderEnabled = watch('reminderEnabled');
  const watchedReminderDays = watch('reminderDaysBefore');

  const toggleReminderDay = (days: number) => {
    const exists = watchedReminderDays.includes(days);
    const next = exists
      ? watchedReminderDays.filter((d) => d !== days)
      : [...watchedReminderDays, days].sort((a, b) => b - a);
    setValue('reminderDaysBefore', next, { shouldValidate: true });
  };

  const onSubmitEvent = async (values: CalendarEventFormValues) => {
    if (!userProfile || !isAdminOrDev) return;
    const poloName =
      values.scope === 'polo'
        ? polos.find((p) => p.id === values.poloId)?.name ?? null
        : null;

    try {
      if (editingEvent) {
        await updateCalendarEvent({
          previous: editingEvent,
          values,
          poloName,
          imageFile: pendingImageFile,
          removeImage: removeExistingImage,
        });
        showToast('Evento atualizado no calendário!', 'success');
      } else {
        await createCalendarEvent({
          values,
          poloName,
          imageFile: pendingImageFile,
          actor: userProfile,
        });
        showToast('Evento criado no calendário anual!', 'success');
      }
      handleCloseModal();
      const targetYear = Number(values.date.slice(0, 4));
      if (Number.isFinite(targetYear) && targetYear !== selectedYear) {
        setSelectedYear(targetYear);
      } else {
        await loadEvents(true);
      }
    } catch (err: unknown) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao salvar evento.',
        'error',
      );
    }
  };

  const handleDeleteEvent = async (ev: CalendarEvent) => {
    if (!isAdminOrDev) return;
    if (!window.confirm(`Excluir o evento "${ev.title}" (${formatDateBR(ev.date)})?`)) {
      return;
    }
    try {
      await deleteCalendarEvent(ev);
      showToast('Evento excluído do calendário.', 'success');
      await loadEvents(true);
    } catch {
      showToast('Erro ao excluir evento.', 'error');
    }
  };

  const handleNotifyEventNow = async (ev: CalendarEvent) => {
    if (!isAdminOrDev) return;
    const audienceDesc =
      ev.scope === 'polo' && ev.poloName
        ? `os alunos e equipe do polo ${ev.poloName}`
        : 'todos os membros ativos da rede';

    if (
      !window.confirm(
        `Enviar comunicado agora (Mural + Push) sobre "${ev.title}" para ${audienceDesc}?`,
      )
    ) {
      return;
    }

    setNotifyingEventId(ev.id);
    try {
      const daysUntil = getDaysUntilEvent(ev.date, todayStr);
      const prefix =
        daysUntil === 0
          ? 'É hoje'
          : daysUntil === 1
            ? 'Amanhã'
            : daysUntil !== null && daysUntil > 1
              ? `Em ${daysUntil} dias`
              : 'Evento';
      const title = `${prefix}: ${ev.title}`.slice(0, 80);
      const parts = [formatDateBR(ev.date)];
      if (ev.startTime) parts.push(`às ${ev.startTime}`);
      if (ev.location) parts.push(ev.location);
      if (ev.description) parts.push(ev.description);
      const body = parts.join(' • ').slice(0, 240);

      const res = await callSendCustomPushAnnouncement({
        title,
        body,
        audienceType: ev.scope === 'polo' && ev.poloId ? 'polo' : 'all',
        poloId: ev.scope === 'polo' ? ev.poloId ?? null : null,
        imageUrl: ev.imageUrl ?? null,
        category: 'event',
        url: '/mural?tab=calendario',
      });
      showToast(
        res.sentCount > 0
          ? `Evento anunciado no Mural e enviado para ${res.sentCount} dispositivo(s)!`
          : `Evento publicado no Mural para ${res.targetUsersCount} membro(s)!`,
        'success',
      );
    } catch (err: unknown) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao enviar aviso do evento.',
        'error',
      );
    } finally {
      setNotifyingEventId(null);
    }
  };

  const visibleEvents = useMemo(() => {
    if (!userProfile) return [];
    return events.filter((ev) => {
      if (!isEventVisibleToUser(ev, userProfile, studentProfile)) return false;
      if (monthFilter !== 'all' && ev.date.slice(5, 7) !== monthFilter) return false;
      if (categoryFilter !== 'all' && ev.category !== categoryFilter) return false;
      return true;
    });
  }, [events, userProfile, studentProfile, monthFilter, categoryFilter]);

  const groupedByMonth = useMemo(() => {
    const groups = new Map<string, CalendarEvent[]>();
    for (const ev of visibleEvents) {
      const monthKey = ev.date.slice(0, 7);
      const arr = groups.get(monthKey) ?? [];
      arr.push(ev);
      groups.set(monthKey, arr);
    }
    return Array.from(groups.entries());
  }, [visibleEvents]);

  const activeModalImagePreview =
    previewObjectUrl ?? (!removeExistingImage ? editingEvent?.imageUrl ?? null : null);

  if (!userProfile) return null;

  return (
    <div className="space-y-5">
      {/* Barra de ano, filtros e criação (Admin/Dev) */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center rounded-xl border border-slate-300 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => setSelectedYear((y) => y - 1)}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-white"
              aria-label="Ano anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="tabular-nums px-3 text-sm font-extrabold text-slate-900">
              {selectedYear}
            </span>
            <button
              type="button"
              onClick={() => setSelectedYear((y) => y + 1)}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-white"
              aria-label="Próximo ano"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 sm:text-sm"
            aria-label="Filtrar por mês"
          >
            {MONTH_OPTIONS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as 'all' | CalendarEventCategory)
            }
            className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 sm:text-sm"
            aria-label="Filtrar por categoria"
          >
            <option value="all">Todas as categorias</option>
            {Object.entries(EVENT_CATEGORY_META).map(([key, meta]) => (
              <option key={key} value={key}>
                {meta.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadEvents(true)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Atualizar
          </button>

          {isAdminOrDev ? (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2 text-xs font-bold text-white hover:bg-[#9B1C1C] sm:text-sm"
            >
              <Plus className="h-4 w-4" />
              Novo Evento
            </button>
          ) : null}
        </div>
      </div>

      {loading ? (
        <CardSkeleton rows={3} />
      ) : groupedByMonth.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title={`Nenhum evento encontrado em ${selectedYear}`}
          description={
            isAdminOrDev
              ? 'Cadastre campeonatos, exames de faixa, seminários e feriados do ano para os alunos acompanharem.'
              : 'Quando a administração publicar os eventos do ano, eles aparecerão organizados aqui por mês.'
          }
          action={
            isAdminOrDev ? (
              <button
                type="button"
                onClick={openCreateModal}
                className="min-h-11 rounded-xl bg-[#C81E1E] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#9B1C1C]"
              >
                + Cadastrar Primeiro Evento
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-6">
          {groupedByMonth.map(([monthKey, monthEvents]) => (
            <section key={monthKey} className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <h2 className="text-sm font-extrabold tracking-wide text-slate-900 uppercase">
                  {formatMonthGroupHeading(monthKey)}
                </h2>
                <span className="tabular-nums text-xs font-semibold text-slate-500">
                  {monthEvents.length} evento(s)
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {monthEvents.map((ev) => {
                  const cat = EVENT_CATEGORY_META[ev.category] ?? EVENT_CATEGORY_META.outro;
                  const daysUntil = getDaysUntilEvent(ev.date, todayStr);
                  const monthIndex = Number(ev.date.slice(5, 7)) - 1;
                  const dayStr = ev.date.slice(8, 10);
                  const monthShort = MONTH_NAMES_SHORT[monthIndex] ?? '';
                  const isPast = daysUntil !== null && daysUntil < 0;

                  const countdownLabel =
                    daysUntil === null
                      ? null
                      : daysUntil < 0
                        ? 'Encerrado'
                        : daysUntil === 0
                          ? 'É hoje!'
                          : daysUntil === 1
                            ? 'Amanhã'
                            : `Faltam ${daysUntil} dias`;

                  return (
                    <article
                      key={ev.id}
                      className={`flex flex-col justify-between overflow-hidden rounded-2xl border bg-white shadow-2xs ${
                        isPast ? 'border-slate-200 opacity-80' : 'border-slate-200'
                      }`}
                    >
                      {ev.imageUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxImage({ title: ev.title, url: ev.imageUrl! })
                          }
                          className="group relative block w-full overflow-hidden bg-slate-100 text-left"
                          title="Clique para ampliar a imagem do evento"
                        >
                          <img
                            src={ev.imageUrl}
                            alt={`Banner de ${ev.title}`}
                            loading="lazy"
                            className="h-44 w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                          />
                        </button>
                      ) : null}

                      <div className="flex flex-1 flex-col justify-between p-4 sm:p-5">
                        <div>
                          <div className="flex items-start gap-3.5">
                            <div className="flex w-14 shrink-0 flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 py-2 text-center">
                              <span className="text-[10px] font-extrabold text-[#C81E1E]">
                                {monthShort}
                              </span>
                              <span className="tabular-nums text-xl leading-tight font-black text-slate-900">
                                {dayStr}
                              </span>
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${cat.badgeClass}`}
                                >
                                  {cat.label}
                                </span>
                                {countdownLabel ? (
                                  <span
                                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                      isPast
                                        ? 'bg-slate-100 text-slate-500'
                                        : daysUntil === 0
                                          ? 'bg-[#C81E1E] text-white'
                                          : 'bg-emerald-50 text-emerald-800'
                                    }`}
                                  >
                                    {countdownLabel}
                                  </span>
                                ) : null}
                                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                                  {ev.scope === 'polo' && ev.poloName
                                    ? `Polo ${ev.poloName}`
                                    : 'Toda a Rede'}
                                </span>
                              </div>

                              <h3 className="mt-2 text-base font-extrabold text-slate-900">
                                {ev.title}
                              </h3>

                              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                                <span className="inline-flex items-center gap-1">
                                  <CalendarDays className="h-3.5 w-3.5 text-slate-400" />
                                  {ev.endDate && ev.endDate !== ev.date
                                    ? `${formatDateBR(ev.date)} até ${formatDateBR(ev.endDate)}`
                                    : formatDateBR(ev.date)}
                                </span>
                                {ev.startTime ? (
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                                    {ev.startTime}
                                  </span>
                                ) : null}
                                {ev.location ? (
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="h-3.5 w-3.5 text-slate-400" />
                                    {ev.location}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </div>

                          {ev.description ? (
                            <p className="mt-3 whitespace-pre-line rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700">
                              {ev.description}
                            </p>
                          ) : null}
                        </div>

                        {isAdminOrDev ? (
                          <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-3">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                              <BellRing className="h-3.5 w-3.5 text-[#C81E1E]" />
                              {ev.reminderEnabled && ev.reminderDaysBefore.length > 0 ? (
                                <span>
                                  <strong>Avisos automáticos (08h):</strong>{' '}
                                  {ev.reminderDaysBefore
                                    .map((d) => (d === 0 ? 'no dia' : `${d}d antes`))
                                    .join(', ')}
                                </span>
                              ) : (
                                <span className="text-slate-400">
                                  Avisos automáticos desativados
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center justify-end gap-2">
                              <button
                                type="button"
                                disabled={notifyingEventId === ev.id}
                                onClick={() => void handleNotifyEventNow(ev)}
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#0F172A] px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                              >
                                <Megaphone className="h-3.5 w-3.5" />
                                {notifyingEventId === ev.id ? 'Enviando...' : 'Avisar Agora'}
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(ev)}
                                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Editar
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteEvent(ev)}
                                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Excluir
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Modal Criar/Editar Evento (Admin e Desenvolvedor) */}
      <Modal
        open={modalOpen}
        onClose={handleCloseModal}
        title={editingEvent ? 'Editar Evento do Calendário' : 'Novo Evento no Calendário'}
        subtitle="Configure foto, detalhes e avisos recorrentes automáticos para os alunos."
        size="lg"
      >
        <form onSubmit={handleSubmit(onSubmitEvent)} className="space-y-4">
          {/* Upload Foto do Evento */}
          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-700 uppercase">
              Foto / Banner do Evento (opcional)
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleEventPhotoSelect}
              className="hidden"
            />
            {activeModalImagePreview ? (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <img
                  src={activeModalImagePreview}
                  alt="Prévia do banner do evento"
                  className="max-h-52 w-full rounded-lg object-cover"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    Trocar Foto
                  </button>
                  <button
                    type="button"
                    onClick={handleRemoveModalPhoto}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remover Foto
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700 hover:border-slate-400 hover:bg-slate-100"
              >
                <ImagePlus className="h-4 w-4 text-[#C81E1E]" />
                Escolher Foto / Banner
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nome do Evento *
              </label>
              <input
                type="text"
                {...register('title')}
                placeholder="Ex: Copa IFPJJ 2026 / Exame de Faixa Anual"
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
              />
              {errors.title ? (
                <p className="mt-1 text-xs text-red-600">{errors.title.message}</p>
              ) : null}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Categoria *
              </label>
              <select
                {...register('category')}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
              >
                {Object.entries(EVENT_CATEGORY_META).map(([key, meta]) => (
                  <option key={key} value={key}>
                    {meta.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Público do Evento *
              </label>
              <select
                {...register('scope')}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
              >
                <option value="all">Toda a Rede (todos os polos)</option>
                <option value="polo">Somente um Polo específico</option>
              </select>
            </div>

            {watchedScope === 'polo' ? (
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Polo do Evento *
                </label>
                <select
                  {...register('poloId')}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
                >
                  <option value="">Selecione o polo...</option>
                  {polos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                {errors.poloId ? (
                  <p className="mt-1 text-xs text-red-600">{errors.poloId.message}</p>
                ) : null}
              </div>
            ) : null}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Data de Início *
              </label>
              <input
                type="date"
                {...register('date')}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
              />
              {errors.date ? (
                <p className="mt-1 text-xs text-red-600">{errors.date.message}</p>
              ) : null}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Data de Término (opcional)
              </label>
              <input
                type="date"
                {...register('endDate')}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
              />
              {errors.endDate ? (
                <p className="mt-1 text-xs text-red-600">{errors.endDate.message}</p>
              ) : null}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Horário (opcional)
              </label>
              <input
                type="time"
                {...register('startTime')}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
              />
              {errors.startTime ? (
                <p className="mt-1 text-xs text-red-600">{errors.startTime.message}</p>
              ) : null}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Local (opcional)
              </label>
              <input
                type="text"
                {...register('location')}
                placeholder="Ex: Ginásio Municipal / Matriz"
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Descrição / Orientações (opcional)
              </label>
              <textarea
                rows={3}
                {...register('description')}
                placeholder="Informações sobre inscrição, pesagem, kimono, valores ou horários..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
              />
            </div>
          </div>

          {/* Avisos Recorrentes */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                {...register('reminderEnabled')}
                className="mt-0.5 h-4 w-4 accent-[#C81E1E]"
              />
              <div>
                <p className="text-sm font-bold text-slate-900">
                  Enviar avisos recorrentes para os alunos antes do evento
                </p>
                <p className="text-xs text-slate-600">
                  Nos dias marcados abaixo, o sistema publica no Mural e envia notificação push às
                  08h automaticamente (1x por prazo, sem repetir).
                </p>
              </div>
            </label>

            {watchedReminderEnabled ? (
              <div className="mt-3">
                <div className="flex flex-wrap gap-2">
                  {REMINDER_DAY_OPTIONS.map((opt) => {
                    const selected = watchedReminderDays.includes(opt.days);
                    return (
                      <button
                        key={opt.days}
                        type="button"
                        onClick={() => toggleReminderDay(opt.days)}
                        className={`min-h-9 rounded-full border px-3 py-1 text-xs font-bold transition-colors ${
                          selected
                            ? 'border-[#C81E1E] bg-[#C81E1E] text-white'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                {errors.reminderDaysBefore ? (
                  <p className="mt-2 text-xs text-red-600">
                    {errors.reminderDaysBefore.message}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={handleCloseModal}
              className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-11 rounded-xl bg-[#C81E1E] px-5 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
            >
              {isSubmitting
                ? 'Salvando...'
                : editingEvent
                  ? 'Salvar Alterações'
                  : 'Cadastrar Evento'}
            </button>
          </div>
        </form>
      </Modal>

      {lightboxImage ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Banner ampliado: ${lightboxImage.title}`}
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
                aria-label="Fechar imagem"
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
    </div>
  );
}
