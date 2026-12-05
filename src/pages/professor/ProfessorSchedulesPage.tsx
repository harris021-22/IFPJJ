import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import {
  Ban,
  CalendarClock,
  Clock,
  Info,
  Pencil,
  Plus,
  Power,
  QrCode,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { ROLE_LABELS } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import { useScopedPolos } from '../../hooks/useScopedPolos';
import { formatDateBR, getTodayDateString } from '../../lib/dates';
import { formatDaysOfWeek, formatScheduleTimeRange, WEEKDAYS } from '../../lib/schedules';
import { classScheduleSchema, type ClassScheduleFormValues } from '../../schemas/schedule';
import {
  cancelClassScheduleForDate,
  createClassSchedule,
  deleteClassSchedule,
  restoreClassScheduleForDate,
  subscribeClassSchedulesByPolo,
  toggleClassScheduleActive,
  updateClassSchedule,
} from '../../services/schedules';
import { listUsersByRole } from '../../services/users';
import type { ClassSchedule, UserProfile } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../components/ui/Toast';

export function ProfessorSchedulesPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { userProfile } = useAuth();
  const { showToast } = useToast();
  const { polos, selectedPoloId, setSelectedPoloId, selectedPolo, loadingPolos } =
    useScopedPolos(userProfile);

  const [schedules, setSchedules] = useState<ClassSchedule[]>([]);
  const [staffTeachers, setStaffTeachers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ClassSchedule | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancellingSchedule, setCancellingSchedule] = useState<ClassSchedule | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const today = getTodayDateString();
  const todayWeekday = new Date().getDay();

  const isGlobalManager =
    userProfile?.role === 'admin' || userProfile?.role === 'developer';

  useEffect(() => {
    if (!isGlobalManager) return;
    let active = true;
    Promise.all([
      listUsersByRole('professor').catch(() => []),
      listUsersByRole('admin').catch(() => []),
    ]).then(([profs, admins]) => {
      if (!active) return;
      setStaffTeachers([...profs, ...admins].filter((u) => u.active));
    });
    return () => {
      active = false;
    };
  }, [isGlobalManager]);

  const responsibleOptions = useMemo(() => {
    const map = new Map<string, { uid: string; name: string; badge: string }>();
    const poloProfIds = new Set(selectedPolo?.professorIds ?? []);

    if (selectedPolo?.professorSummaries) {
      for (const p of selectedPolo.professorSummaries) {
        map.set(p.uid, {
          uid: p.uid,
          name: p.name,
          badge: 'Vinculado ao polo',
        });
      }
    }

    for (const u of staffTeachers) {
      if (map.has(u.uid)) continue;
      map.set(u.uid, {
        uid: u.uid,
        name: u.name,
        badge: poloProfIds.has(u.uid) ? 'Vinculado ao polo' : ROLE_LABELS[u.role],
      });
    }

    if (userProfile && !map.has(userProfile.uid)) {
      map.set(userProfile.uid, {
        uid: userProfile.uid,
        name: userProfile.name,
        badge: ROLE_LABELS[userProfile.role],
      });
    }

    return Array.from(map.values()).sort((a, b) => {
      const aLinked = poloProfIds.has(a.uid) ? 0 : 1;
      const bLinked = poloProfIds.has(b.uid) ? 0 : 1;
      if (aLinked !== bLinked) return aLinked - bLinked;
      return a.name.localeCompare(b.name, 'pt-BR');
    });
  }, [selectedPolo, staffTeachers, userProfile]);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<ClassScheduleFormValues>({
    resolver: zodResolver(classScheduleSchema),
    defaultValues: {
      title: 'Jiu-Jitsu Adulto',
      professorId: '',
      daysOfWeek: [1, 3, 5],
      startTime: '19:00',
      endTime: '20:30',
      active: true,
    },
  });

  const selectedDays = watch('daysOfWeek');

  useEffect(() => {
    if (!selectedPoloId) {
      setSchedules([]);
      return;
    }
    setLoading(true);
    const unsub = subscribeClassSchedulesByPolo(
      selectedPoloId,
      (list) => {
        setSchedules(list);
        setLoading(false);
      },
      () => {
        setLoading(false);
        showToast('Erro ao carregar horários de aula.', 'error');
      },
    );
    return () => unsub();
  }, [selectedPoloId, showToast]);

  const openCreateModal = () => {
    setEditing(null);
    const defaultProfId =
      selectedPolo?.professorSummaries[0]?.uid ??
      responsibleOptions[0]?.uid ??
      userProfile?.uid ??
      '';
    reset({
      title: 'Jiu-Jitsu Adulto',
      professorId: defaultProfId,
      daysOfWeek: [1, 3, 5],
      startTime: '19:00',
      endTime: '20:30',
      active: true,
    });
    setModalOpen(true);
  };

  const openEditModal = (schedule: ClassSchedule) => {
    setEditing(schedule);
    reset({
      title: schedule.title,
      professorId: schedule.professorId,
      daysOfWeek: schedule.daysOfWeek,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      active: schedule.active,
    });
    setModalOpen(true);
  };

  const toggleDay = (dayValue: number) => {
    const current = selectedDays ?? [];
    const next = current.includes(dayValue)
      ? current.filter((d) => d !== dayValue)
      : [...current, dayValue].sort((a, b) => a - b);
    setValue('daysOfWeek', next, { shouldValidate: true });
  };

  const onSubmit = async (values: ClassScheduleFormValues) => {
    if (!selectedPoloId || !userProfile) return;
    try {
      const chosenOption = isGlobalManager
        ? responsibleOptions.find((opt) => opt.uid === values.professorId)
        : null;
      const responsibleProfessor = chosenOption
        ? { uid: chosenOption.uid, name: chosenOption.name }
        : editing
          ? { uid: editing.professorId || userProfile.uid, name: editing.professorName || userProfile.name }
          : { uid: userProfile.uid, name: userProfile.name };

      if (editing) {
        await updateClassSchedule(
          editing.id,
          values,
          isGlobalManager ? responsibleProfessor : null,
        );
        showToast('Horário de aula atualizado!', 'success');
      } else {
        await createClassSchedule(selectedPoloId, values, responsibleProfessor);
        showToast('Horário de aula cadastrado!', 'success');
      }
      setModalOpen(false);
    } catch {
      showToast('Erro ao salvar horário de aula.', 'error');
    }
  };

  const handleToggleActive = async (schedule: ClassSchedule) => {
    setBusyId(schedule.id);
    try {
      await toggleClassScheduleActive(schedule.id, !schedule.active);
      showToast(
        schedule.active ? 'Horário pausado para check-in.' : 'Horário reativado para check-in!',
        'info',
      );
    } catch {
      showToast('Erro ao alterar status do horário.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (schedule: ClassSchedule) => {
    if (!window.confirm(`Excluir o horário "${schedule.title}" (${formatScheduleTimeRange(schedule)})?`)) {
      return;
    }
    setBusyId(schedule.id);
    try {
      await deleteClassSchedule(schedule.id);
      showToast('Horário excluído.', 'info');
    } catch {
      showToast('Erro ao excluir horário.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmCancelToday = async () => {
    if (!cancellingSchedule || !userProfile) return;
    setBusyId(cancellingSchedule.id);
    try {
      await cancelClassScheduleForDate(
        cancellingSchedule.id,
        today,
        userProfile,
        cancelReason,
      );
      showToast(
        'Aula de hoje cancelada! Os alunos do polo serão notificados por push e no aplicativo.',
        'info',
      );
      setCancellingSchedule(null);
      setCancelReason('');
    } catch {
      showToast('Erro ao cancelar a aula de hoje.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRestoreToday = async (schedule: ClassSchedule) => {
    setBusyId(schedule.id);
    try {
      await restoreClassScheduleForDate(schedule.id, today);
      showToast('Aula de hoje reativada!', 'success');
    } catch {
      showToast('Erro ao reativar a aula de hoje.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const content = loadingPolos || loading ? (
    <CardSkeleton rows={4} />
  ) : !selectedPolo ? (
    <EmptyState
      icon={CalendarClock}
      title="Nenhum polo selecionado"
      description="Você precisa estar vinculado a um polo para cadastrar horários de aula."
    />
  ) : (
    <div className="space-y-5">
          {!isGlobalManager ? (
            <div className="flex items-start gap-3 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-xs text-blue-950 sm:text-sm">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
              <p>
                Os horários fixos de aula são cadastrados e alterados somente pelo{' '}
                <strong>Administrador</strong>. Quando precisar, você pode{' '}
                <strong>cancelar a aula de hoje</strong> para notificar os alunos no aplicativo.
              </p>
            </div>
          ) : null}

          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600 shadow-2xs">
            <strong className="text-slate-900">Como funciona o Check-in na Aula:</strong> os alunos
            do polo visualizam os horários cadastrados abaixo e podem enviar uma solicitação de
            check-in a partir de <strong>30 minutos antes do início</strong> até{' '}
            <strong>30 minutos após o término</strong> da aula. Os alunos cadastrados no polo com
            notificações ativas também recebem lembrete automático <strong>30 minutos antes</strong>{' '}
            e no <strong>início</strong> de cada aula ativa. Você aprova ou recusa cada presença na
            tela{' '}
            <Link to="/professor/qrcode" className="font-bold text-[#C81E1E] underline">
              Presença & QR
            </Link>
            .
          </div>

          {schedules.length === 0 ? (
            <EmptyState
              icon={CalendarClock}
              title="Nenhum horário de aula cadastrado"
              description={
                isGlobalManager
                  ? 'Cadastre os dias da semana e horários das aulas para liberar o check-in dos alunos deste polo.'
                  : 'Solicite ao Administrador o cadastro dos horários de aula deste polo.'
              }
              action={
                isGlobalManager ? (
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C81E1E] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#9B1C1C]"
                  >
                    <Plus className="h-4 w-4" />
                    Cadastrar Primeiro Horário
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {schedules.map((sch) => {
                const isTodayClass = sch.active && sch.daysOfWeek.includes(todayWeekday);
                const todayCancellation = sch.cancelledDates?.[today] ?? null;

                return (
                  <div
                    key={sch.id}
                    className={`flex flex-col justify-between rounded-2xl border p-5 shadow-2xs transition-colors ${
                      todayCancellation
                        ? 'border-red-200 bg-red-50/40'
                        : sch.active
                          ? 'border-slate-200 bg-white'
                          : 'border-slate-200 bg-slate-50/70 opacity-80'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h2 className="text-base font-bold text-slate-900">{sch.title}</h2>
                          <p className="mt-0.5 text-xs text-slate-500">Prof. {sch.professorName}</p>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          {todayCancellation ? (
                            <span className="inline-flex items-center rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-bold text-[#C81E1E]">
                              Cancelada hoje ({formatDateBR(today)})
                            </span>
                          ) : (
                            <span
                              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                sch.active
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-200 text-slate-600'
                              }`}
                            >
                              {sch.active ? 'Ativo' : 'Pausado'}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-4 flex items-center gap-2 text-sm font-extrabold text-slate-900">
                        <Clock className="h-4 w-4 text-[#C81E1E]" />
                        <span className="tabular-nums">{formatScheduleTimeRange(sch)}</span>
                      </div>

                      {todayCancellation ? (
                        <div className="mt-2.5 rounded-xl border border-red-200 bg-white/90 px-3 py-2 text-xs text-red-900">
                          <p className="font-bold">
                            Aula cancelada por {todayCancellation.cancelledByName}
                          </p>
                          {todayCancellation.reason ? (
                            <p className="mt-0.5 text-red-800">
                              Motivo: {todayCancellation.reason}
                            </p>
                          ) : null}
                        </div>
                      ) : null}

                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {WEEKDAYS.map((day) => {
                          const included = sch.daysOfWeek.includes(day.value);
                          return (
                            <span
                              key={day.value}
                              className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                                included
                                  ? 'bg-[#0F172A] text-white'
                                  : 'bg-slate-100 text-slate-400'
                              }`}
                            >
                              {day.short}
                            </span>
                          );
                        })}
                      </div>
                      <p className="mt-2 text-xs text-slate-500">
                        Dias: {formatDaysOfWeek(sch.daysOfWeek)}
                      </p>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                      {isTodayClass ? (
                        todayCancellation ? (
                          <button
                            type="button"
                            disabled={busyId === sch.id}
                            onClick={() => void handleRestoreToday(sch)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Reativar Aula de Hoje
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyId === sch.id}
                            onClick={() => {
                              setCancelReason('');
                              setCancellingSchedule(sch);
                            }}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-60"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Cancelar Aula de Hoje
                          </button>
                        )
                      ) : null}

                      {isGlobalManager ? (
                        <>
                          <button
                            type="button"
                            disabled={busyId === sch.id}
                            onClick={() => handleToggleActive(sch)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                          >
                            <Power className="h-3.5 w-3.5" />
                            {sch.active ? 'Pausar' : 'Ativar'}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === sch.id}
                            onClick={() => openEditModal(sch)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Editar
                          </button>
                          <button
                            type="button"
                            disabled={busyId === sch.id}
                            onClick={() => handleDelete(sch)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Excluir
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
  );

  const modals = (
    <>
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar Horário de Aula' : 'Novo Horário de Aula'}
        subtitle={selectedPolo ? `Polo: ${selectedPolo.name}` : undefined}
        size="md"
      >
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-700 uppercase">
              Nome da Turma / Aula
            </label>
            <input
              type="text"
              {...register('title')}
              placeholder="Ex: Jiu-Jitsu Adulto, Kids, No-Gi, Treino Livre..."
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900"
            />
            {errors.title ? (
              <p className="mt-1 text-xs font-semibold text-red-600">{errors.title.message}</p>
            ) : null}
          </div>

          {isGlobalManager ? (
            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700 uppercase">
                Professor Responsável pela Aula
              </label>
              <select
                {...register('professorId')}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-900"
              >
                {editing &&
                editing.professorId &&
                !responsibleOptions.some((o) => o.uid === editing.professorId) ? (
                  <option value={editing.professorId}>{editing.professorName}</option>
                ) : null}
                {responsibleOptions.map((opt) => (
                  <option key={opt.uid} value={opt.uid}>
                    {opt.name} ({opt.badge})
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-700 uppercase">
              Dias da Semana
            </label>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
              {WEEKDAYS.map((day) => {
                const active = (selectedDays ?? []).includes(day.value);
                return (
                  <button
                    key={day.value}
                    type="button"
                    onClick={() => toggleDay(day.value)}
                    className={`min-h-11 rounded-xl border text-xs font-bold transition-colors ${
                      active
                        ? 'border-[#C81E1E] bg-[#C81E1E] text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {day.short}
                  </button>
                );
              })}
            </div>
            {errors.daysOfWeek ? (
              <p className="mt-1 text-xs font-semibold text-red-600">{errors.daysOfWeek.message}</p>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700 uppercase">
                Horário de Início
              </label>
              <input
                type="time"
                {...register('startTime')}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900"
              />
              {errors.startTime ? (
                <p className="mt-1 text-xs font-semibold text-red-600">
                  {errors.startTime.message}
                </p>
              ) : null}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700 uppercase">
                Horário de Término
              </label>
              <input
                type="time"
                {...register('endTime')}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900"
              />
              {errors.endTime ? (
                <p className="mt-1 text-xs font-semibold text-red-600">{errors.endTime.message}</p>
              ) : null}
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
            <input
              type="checkbox"
              {...register('active')}
              className="h-4 w-4 rounded border-slate-300 text-[#C81E1E]"
            />
            <span className="text-sm font-semibold text-slate-800">
              Horário ativo para check-in dos alunos
            </span>
          </label>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-11 rounded-xl bg-[#C81E1E] px-5 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
            >
              {isSubmitting ? 'Salvando...' : editing ? 'Salvar Alterações' : 'Cadastrar Horário'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(cancellingSchedule)}
        onClose={() => {
          setCancellingSchedule(null);
          setCancelReason('');
        }}
        title="Cancelar Aula de Hoje"
        subtitle={
          cancellingSchedule
            ? `${cancellingSchedule.title} (${formatScheduleTimeRange(cancellingSchedule)}) • ${formatDateBR(today)}`
            : undefined
        }
        size="md"
      >
        <div className="space-y-4">
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
            Ao confirmar, os alunos deste polo verão um aviso destacado no aplicativo informando que
            a aula de hoje foi cancelada, e o check-in nesta aula ficará suspenso por hoje.
          </p>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-700 uppercase">
              Motivo do cancelamento (opcional)
            </label>
            <input
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              maxLength={140}
              placeholder="Ex: Feriado, manutenção no tatame, imprevisto..."
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => {
                setCancellingSchedule(null);
                setCancelReason('');
              }}
              className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Voltar
            </button>
            <button
              type="button"
              disabled={Boolean(cancellingSchedule && busyId === cancellingSchedule.id)}
              onClick={() => void handleConfirmCancelToday()}
              className="min-h-11 rounded-xl bg-[#C81E1E] px-5 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
            >
              {cancellingSchedule && busyId === cancellingSchedule.id
                ? 'Cancelando...'
                : 'Confirmar Cancelamento'}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );

  if (embedded) {
    return (
      <div className="space-y-5">
        {polos.length > 1 || (selectedPoloId && isGlobalManager) ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {polos.length > 1 ? (
              <select
                value={selectedPoloId}
                onChange={(e) => setSelectedPoloId(e.target.value)}
                className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800"
                aria-label="Selecionar polo"
              >
                {polos.map((polo) => (
                  <option key={polo.id} value={polo.id}>
                    {polo.name}
                  </option>
                ))}
              </select>
            ) : null}
            {selectedPoloId && isGlobalManager ? (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C]"
              >
                <Plus className="h-4 w-4" />
                Novo Horário
              </button>
            ) : null}
          </div>
        ) : null}
        {content}
        {modals}
      </div>
    );
  }

  return (
    <AppShell
      title="Horários de Aula"
      subtitle={
        selectedPolo
          ? `${selectedPolo.name} • Cadastre os dias e horários para o check-in dos alunos`
          : 'Gerencie os dias e horários das aulas do polo'
      }
      polos={polos}
      selectedPoloId={selectedPoloId}
      onSelectPolo={setSelectedPoloId}
      actions={
        <div className="flex flex-wrap gap-2">
          <Link
            to="/professor/qrcode"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50"
          >
            <QrCode className="h-4 w-4" />
            Presença & QR
          </Link>
          {selectedPoloId && isGlobalManager ? (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C]"
            >
              <Plus className="h-4 w-4" />
              Novo Horário
            </button>
          ) : null}
        </div>
      }
    >
      {content}
      {modals}
    </AppShell>
  );
}
