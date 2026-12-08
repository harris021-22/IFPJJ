import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  History,
  MapPin,
  Plus,
  QrCode,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { copyTextToClipboard, sortPolosWithHomeFirst } from '../../lib/clipboard';
import {
  canStaffUndoAttendanceRecord,
  formatAttendanceProvenance,
  getAttendanceMethodBadge,
} from '../../lib/attendance';
import { formatDateBR, getTodayDateString } from '../../lib/dates';
import {
  formatDaysOfWeek,
  formatScheduleTimeRange,
  getScheduleWindowInfo,
  getTodaySchedules,
  WEEKDAYS,
} from '../../lib/schedules';
import {
  checkStudentCheckedInToday,
  listStudentAttendances,
  performStaffQrCheckIn,
  performStaffSelfCheckIn,
  undoAttendance,
} from '../../services/attendance';
import { DEFAULT_BILLING_SETTINGS, getBillingSettings } from '../../services/billing';
import { getPolosByIds, listActivePolos } from '../../services/polos';
import { listClassSchedulesByPolo } from '../../services/schedules';
import { getStudentByUidOrEmail } from '../../services/students';
import type { Attendance, BillingSettings, ClassSchedule, Polo, Student } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { QrScanner } from '../../components/qr/QrScanner';
import { ManualAttendanceModal } from '../../components/students/ManualAttendanceModal';
import { EmptyState } from '../../components/ui/EmptyState';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../components/ui/Toast';

type CheckInTab = 'aula' | 'qr';

type ScanState =
  | { status: 'scanning' }
  | { status: 'processing' }
  | { status: 'success'; date: string }
  | { status: 'error'; message: string };

export function StaffCheckInPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { userProfile } = useAuth();
  const { showToast } = useToast();

  const [polos, setPolos] = useState<Polo[]>([]);
  const [selectedPoloId, setSelectedPoloId] = useState<string>('');
  const [loadingPolos, setLoadingPolos] = useState(true);
  const [copiedAddress, setCopiedAddress] = useState(false);

  const userPoloIdsKey = (userProfile?.poloIds ?? []).join(',');
  useEffect(() => {
    if (!userProfile) return;
    let active = true;
    setLoadingPolos(true);
    Promise.all([
      listActivePolos().catch(() => []),
      userProfile.poloIds.length > 0 ? getPolosByIds(userProfile.poloIds).catch(() => []) : Promise.resolve([]),
    ])
      .then(([activeList, ownPolos]) => {
        if (!active) return;
        const map = new Map<string, Polo>();
        for (const p of activeList) map.set(p.id, p);
        for (const p of ownPolos) {
          if (!map.has(p.id)) map.set(p.id, p);
        }
        const merged = sortPolosWithHomeFirst(
          Array.from(map.values()),
          userProfile.poloIds[0] ?? null,
        );
        setPolos(merged);
        if (merged.length > 0) {
          setSelectedPoloId((prev) =>
            prev && merged.some((p) => p.id === prev) ? prev : merged[0].id,
          );
        }
      })
      .finally(() => {
        if (active) setLoadingPolos(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userProfile?.uid, userPoloIdsKey]);

  const selectedPolo = polos.find((p) => p.id === selectedPoloId) ?? null;

  const [activeTab, setActiveTab] = useState<CheckInTab>('aula');
  const [scanState, setScanState] = useState<ScanState>({ status: 'scanning' });
  const [billingSettings, setBillingSettings] = useState<BillingSettings>(DEFAULT_BILLING_SETTINGS);
  const [schedules, setSchedules] = useState<ClassSchedule[]>([]);
  const [loadingSchedules, setLoadingSchedules] = useState(true);
  const [linkedStudent, setLinkedStudent] = useState<Student | null>(null);
  const [checkedInToday, setCheckedInToday] = useState(false);
  const [recentAttendances, setRecentAttendances] = useState<Attendance[]>([]);
  const [loadingPersonal, setLoadingPersonal] = useState(true);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [undoingAttendanceId, setUndoingAttendanceId] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  const today = getTodayDateString(now);
  const poloNameMap = useMemo(() => new Map(polos.map((p) => [p.id, p.name])), [polos]);

  useEffect(() => {
    let active = true;
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    getBillingSettings()
      .then((s) => {
        if (active) setBillingSettings(s);
      })
      .catch(() => {
        // Mantém fallback padrão
      });
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const loadPersonalStatus = useCallback(async () => {
    if (!userProfile) return;
    setLoadingPersonal(true);
    try {
      let foundStudent: Student | null = null;
      try {
        foundStudent = await getStudentByUidOrEmail(userProfile.uid, userProfile.email);
      } catch {
        foundStudent = null;
      }
      setLinkedStudent(foundStudent);

      const targetId = foundStudent?.id ?? userProfile.uid;
      const [isTodayDone, history] = await Promise.all([
        checkStudentCheckedInToday(targetId, today).catch(() => false),
        listStudentAttendances(targetId, 30, { studentUid: userProfile.uid }).catch(() => []),
      ]);

      setCheckedInToday(isTodayDone || history.some((a) => a.date === today));
      setRecentAttendances(history);
    } finally {
      setLoadingPersonal(false);
    }
  }, [userProfile, today]);

  useEffect(() => {
    void loadPersonalStatus();
  }, [loadPersonalStatus]);

  useEffect(() => {
    if (!selectedPoloId) {
      setLoadingSchedules(false);
      return;
    }

    let active = true;
    setLoadingSchedules(true);
    listClassSchedulesByPolo(selectedPoloId)
      .then((list) => {
        if (!active) return;
        setSchedules(list.filter((s) => s.active));
      })
      .catch(() => {
        // Silencia falha transitória
      })
      .finally(() => {
        if (active) setLoadingSchedules(false);
      });

    return () => {
      active = false;
    };
  }, [selectedPoloId]);

  const todaySchedules = useMemo(() => getTodaySchedules(schedules, now), [schedules, now]);
  const todayWeekdayName = WEEKDAYS.find((w) => w.value === now.getDay())?.full ?? '';

  const handleInstantCheckIn = async (schedule: ClassSchedule | null) => {
    if (!userProfile || !selectedPoloId) return;
    const key = schedule ? schedule.id : 'free-training';
    setSubmittingId(key);
    try {
      await performStaffSelfCheckIn({
        user: userProfile,
        poloId: selectedPoloId,
        poloName: selectedPolo?.name ?? null,
        schedule,
        linkedStudent,
        billingSettings,
      });
      showToast('Check-in registrado e aprovado automaticamente!', 'success');
      await loadPersonalStatus();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Não foi possível registrar seu check-in.';
      showToast(message, 'error');
    } finally {
      setSubmittingId(null);
    }
  };

  const handleScanSuccess = useCallback(
    async (rawQrText: string) => {
      if (!userProfile) return;
      setScanState({ status: 'processing' });
      try {
        const result = await performStaffQrCheckIn({
          user: userProfile,
          rawQrText,
          linkedStudent,
          billingSettings,
        });
        setScanState({ status: 'success', date: result.date });
        showToast('Check-in via QR Code aprovado automaticamente!', 'success');
        await loadPersonalStatus();
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : 'Não foi possível validar o QR Code. Tente novamente.';
        setScanState({ status: 'error', message });
      }
    },
    [userProfile, linkedStudent, billingSettings, loadPersonalStatus, showToast],
  );

  if (!userProfile) return null;

  const todayAttendance = recentAttendances.find((a) => a.date === today) ?? null;

  const selfStudentProfile: Student = useMemo(() => {
    if (linkedStudent) {
      return {
        ...linkedStudent,
        memberRole: linkedStudent.memberRole ?? userProfile.role,
      };
    }
    const isExempt = userProfile.role === 'admin' || userProfile.role === 'developer';
    return {
      id: userProfile.uid,
      uid: userProfile.uid,
      memberRole: userProfile.role,
      fullName: userProfile.name,
      email: userProfile.email,
      phone: '',
      birthDate: '',
      emergencyContact: '',
      poloId: selectedPoloId || userProfile.poloIds[0] || '',
      professorId: '',
      status: userProfile.active ? 'ativo' : 'inativo',
      approvalStatus: 'aprovado',
      currentBelt: userProfile.role === 'professor' ? 'preta' : 'branca',
      stripes: 0,
      currentBeltDate: today,
      classesSinceLastBelt: recentAttendances.length,
      totalClasses: recentAttendances.length,
      lastCheckInDate: recentAttendances[0]?.date ?? null,
      paymentStatus:
        isExempt || userProfile.billingExempt
          ? 'bolsista'
          : userProfile.paymentStatus ?? 'pendente',
      dueDay: userProfile.dueDay ?? 5,
      billingMode: userProfile.billingMode ?? (isExempt ? 'bolsista' : 'mp_mensal_pix'),
      billingExempt: userProfile.billingExempt ?? isExempt,
      accessValidUntil: userProfile.accessValidUntil ?? null,
      manualAccessOverrideUntil: userProfile.manualAccessOverrideUntil ?? null,
      enrolledAt: today,
      deactivatedAt: null,
      photoUrl: userProfile.photoUrl ?? null,
    };
  }, [linkedStudent, userProfile, selectedPoloId, today, recentAttendances]);

  const handleUndoSelfAttendance = async (att: Attendance) => {
    if (
      !window.confirm(
        `Desfazer seu treino registrado em ${formatDateBR(att.date)}? A aula será descontada da sua contagem.`,
      )
    ) {
      return;
    }
    setUndoingAttendanceId(att.id);
    try {
      await undoAttendance({
        attendance: att,
        actor: userProfile,
        targetRole: userProfile.role,
      });
      setScanState({ status: 'scanning' });
      showToast(`Presença de ${formatDateBR(att.date)} desfeita.`, 'info');
      await loadPersonalStatus();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Não foi possível desfazer a presença.';
      showToast(message, 'error');
    } finally {
      setUndoingAttendanceId(null);
    }
  };

  const handleCopyPoloAddress = async () => {
    const address = selectedPolo?.address?.trim();
    if (!address) return;
    const ok = await copyTextToClipboard(address);
    if (ok) {
      setCopiedAddress(true);
      showToast('Endereço copiado! Cole no Maps ou na Uber.', 'success');
      window.setTimeout(() => setCopiedAddress(false), 2000);
    } else {
      showToast('Não foi possível copiar o endereço.', 'error');
    }
  };

  const content = (
    <div className="mx-auto max-w-2xl space-y-5">
        {selectedPolo?.address?.trim() ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
            <p className="flex min-w-0 flex-1 items-start gap-2 text-xs text-slate-700">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#C81E1E]" />
              <span>
                <strong className="text-slate-900">{selectedPolo.name}:</strong>{' '}
                {selectedPolo.address}
              </span>
            </p>
            <button
              type="button"
              onClick={handleCopyPoloAddress}
              className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                copiedAddress
                  ? 'bg-emerald-600 text-white'
                  : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
              }`}
            >
              {copiedAddress ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Copiado!
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[#C81E1E]" />
                  Copiar endereço
                </>
              )}
            </button>
          </div>
        ) : null}

        {/* Selo de aprovação automática */}
        <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 sm:text-sm">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <p className="font-bold text-emerald-950">Aprovação automática ativa</p>
            <p className="text-emerald-800">
              Como membro da equipe, seu check-in é confirmado imediatamente sem precisar de
              aprovação manual.
            </p>
          </div>
        </div>

        {loadingPolos || loadingPersonal ? (
          <CardSkeleton rows={3} />
        ) : !selectedPolo ? (
          <EmptyState
            icon={CalendarClock}
            title="Nenhum polo disponível"
            description="Você precisa estar vinculado a pelo menos um polo para registrar seu treino."
          />
        ) : checkedInToday || scanState.status === 'success' ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <h2 className="mt-3 text-lg font-extrabold text-emerald-900">
              Treino de hoje confirmado!
            </h2>
            <p className="mt-1 text-sm text-emerald-800">
              {todayAttendance?.scheduleTitle
                ? `Presença aprovada automaticamente em "${todayAttendance.scheduleTitle}"${
                    todayAttendance.scheduleTime ? ` (${todayAttendance.scheduleTime})` : ''
                  } no dia ${formatDateBR(today)}.`
                : `Seu check-in de hoje (${formatDateBR(today)}) foi aprovado automaticamente.`}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {todayAttendance &&
              canStaffUndoAttendanceRecord(userProfile, todayAttendance, {
                targetRole: userProfile.role,
              }) ? (
                <button
                  type="button"
                  disabled={undoingAttendanceId === todayAttendance.id}
                  onClick={() => handleUndoSelfAttendance(todayAttendance)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-red-200 bg-white px-4 py-2 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-60"
                >
                  <RotateCcw className="h-4 w-4" />
                  {undoingAttendanceId === todayAttendance.id
                    ? 'Desfazendo...'
                    : 'Desfazer presença de hoje'}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setManualModalOpen(true)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-4 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
              >
                <Plus className="h-4 w-4" />
                Lançar outra data
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Alternador Aula / QR */}
            <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xs">
              <button
                type="button"
                onClick={() => setActiveTab('aula')}
                className={`flex min-h-12 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-bold transition-colors ${
                  activeTab === 'aula'
                    ? 'bg-[#C81E1E] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <CalendarClock className="h-4.5 w-4.5 shrink-0" />
                <span>Check-in na Aula</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('qr')}
                className={`flex min-h-12 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-bold transition-colors ${
                  activeTab === 'qr'
                    ? 'bg-[#0F172A] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <QrCode className="h-4.5 w-4.5 shrink-0" />
                <span>Ler QR Code</span>
              </button>
            </div>

            {activeTab === 'aula' ? (
              <div className="space-y-4">
                {loadingSchedules ? (
                  <CardSkeleton rows={3} />
                ) : (
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <h2 className="text-base font-bold text-slate-900">
                          Aulas de Hoje ({todayWeekdayName})
                        </h2>
                        <p className="text-xs text-slate-500">
                          {formatDateBR(today)} • {selectedPolo.name}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(submittingId)}
                        onClick={() => handleInstantCheckIn(null)}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                      >
                        <Sparkles className="h-4 w-4 text-[#C81E1E]" />
                        {submittingId === 'free-training'
                          ? 'Registrando...'
                          : 'Treino Livre Hoje'}
                      </button>
                    </div>

                    {todaySchedules.length === 0 ? (
                      <div className="rounded-xl border border-slate-100 bg-slate-50 p-5 text-center">
                        <p className="text-sm font-semibold text-slate-800">
                          {schedules.length === 0
                            ? 'Nenhum horário cadastrado neste polo ainda.'
                            : `Nenhuma aula na grade para ${todayWeekdayName.toLowerCase()}.`}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Você pode registrar seu treino diretamente com aprovação automática.
                        </p>
                        <button
                          type="button"
                          disabled={Boolean(submittingId)}
                          onClick={() => handleInstantCheckIn(null)}
                          className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C81E1E] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          {submittingId === 'free-training'
                            ? 'Confirmando...'
                            : 'Fazer Check-in Agora'}
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {todaySchedules.map((sch) => {
                          const win = getScheduleWindowInfo(sch, now);
                          const isBusy = submittingId === sch.id;

                          return (
                            <div
                              key={sch.id}
                              className={`flex flex-col justify-between gap-3 rounded-xl border p-4 sm:flex-row sm:items-center ${
                                win.state === 'open'
                                  ? 'border-emerald-200 bg-emerald-50/40'
                                  : 'border-slate-200 bg-slate-50/70'
                              }`}
                            >
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="text-sm font-extrabold text-slate-900">
                                    {sch.title}
                                  </h3>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                      win.state === 'open'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : win.state === 'upcoming'
                                          ? 'bg-amber-100 text-amber-800'
                                          : 'bg-slate-200 text-slate-600'
                                    }`}
                                  >
                                    {win.state === 'open'
                                      ? 'Em andamento'
                                      : win.state === 'upcoming'
                                        ? `Início ${sch.startTime}`
                                        : 'Encerrada'}
                                  </span>
                                </div>
                                <p className="tabular-nums mt-1 flex items-center gap-1.5 text-sm font-bold text-slate-700">
                                  <Clock className="h-3.5 w-3.5 text-[#C81E1E]" />
                                  {formatScheduleTimeRange(sch)}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500">
                                  Prof. {sch.professorName}
                                </p>
                              </div>

                              <button
                                type="button"
                                disabled={Boolean(submittingId)}
                                onClick={() => handleInstantCheckIn(sch)}
                                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-[#9B1C1C] disabled:opacity-60"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                                {isBusy ? 'Confirmando...' : 'Fazer Check-in'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {schedules.length > 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
                    <h3 className="text-sm font-bold text-slate-900">Grade Semanal do Polo</h3>
                    <div className="mt-3 space-y-2">
                      {schedules.map((sch) => (
                        <div
                          key={sch.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs"
                        >
                          <div>
                            <p className="font-bold text-slate-900">{sch.title}</p>
                            <p className="text-slate-500">{formatDaysOfWeek(sch.daysOfWeek)}</p>
                          </div>
                          <span className="tabular-nums rounded-lg bg-white px-2.5 py-1 font-bold text-slate-800 shadow-2xs">
                            {formatScheduleTimeRange(sch)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : scanState.status === 'error' ? (
              <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
                <XCircle className="mx-auto h-12 w-12 text-[#C81E1E]" />
                <h2 className="mt-3 text-lg font-extrabold text-red-900">
                  Não foi possível registrar
                </h2>
                <p className="mt-1 text-sm text-red-800">{scanState.message}</p>
                <button
                  type="button"
                  onClick={() => setScanState({ status: 'scanning' })}
                  className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C81E1E] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#9B1C1C]"
                >
                  <RotateCcw className="h-4 w-4" />
                  Escanear Novamente
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {scanState.status === 'processing' ? (
                  <div className="rounded-xl border border-slate-200 bg-white p-4 text-center text-sm font-semibold text-slate-700">
                    Validando QR Code de hoje...
                  </div>
                ) : null}
                <QrScanner
                  onScanSuccess={handleScanSuccess}
                  disabled={scanState.status === 'processing'}
                />
              </div>
            )}
          </>
        )}

        {/* Histórico pessoal de treinos */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <History className="h-4.5 w-4.5 text-[#C81E1E]" />
              <h2 className="text-base font-bold text-slate-900">Meus Últimos Treinos</h2>
            </div>
            <span className="tabular-nums rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-extrabold text-slate-700">
              {recentAttendances.length} registro{recentAttendances.length === 1 ? '' : 's'}
            </span>
          </div>

          {recentAttendances.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              Você ainda não registrou nenhum check-in de treino.
            </p>
          ) : (
            <ul className="space-y-2">
              {recentAttendances.slice(0, 12).map((att) => {
                const badge = getAttendanceMethodBadge(att);
                const provenance = formatAttendanceProvenance(att);
                const canUndo = canStaffUndoAttendanceRecord(userProfile, att, {
                  targetRole: userProfile.role,
                });
                return (
                  <li
                    key={att.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate font-bold text-slate-900">
                          {att.scheduleTitle || 'Treino Registrado'}
                        </p>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        {badge.isRetroactive ? (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                            Retroativa
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-slate-500">
                        {poloNameMap.get(att.poloId) ?? 'Polo'}
                        {att.scheduleTime ? ` • ${att.scheduleTime}` : ''}
                        {` • ${provenance.compactSummary}`}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="tabular-nums rounded-lg bg-emerald-50 px-2.5 py-1 font-bold text-emerald-700">
                        {formatDateBR(att.date)}
                      </span>
                      {canUndo ? (
                        <button
                          type="button"
                          disabled={undoingAttendanceId === att.id}
                          onClick={() => handleUndoSelfAttendance(att)}
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-bold text-red-700 hover:bg-red-50 disabled:opacity-60"
                        >
                          <RotateCcw className="h-3 w-3" />
                          {undoingAttendanceId === att.id ? '...' : 'Desfazer'}
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
  );

  const manualModal = (
      <ManualAttendanceModal
        open={manualModalOpen}
        onClose={() => setManualModalOpen(false)}
        student={selfStudentProfile}
        polos={polos}
        defaultPoloId={selectedPoloId}
        targetRole={userProfile.role}
        poloName={selectedPolo?.name}
        onChanged={() => {
          void loadPersonalStatus();
        }}
      />
  );

  if (embedded) {
    return (
      <div className="space-y-5">
        {polos.length > 0 ? (
          <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-2.5">
            {polos.length > 1 ? (
              <select
                value={selectedPoloId}
                onChange={(e) => {
                  setCopiedAddress(false);
                  setSelectedPoloId(e.target.value);
                }}
                className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800"
                aria-label="Selecionar polo"
              >
                {polos.map((polo) => (
                  <option key={polo.id} value={polo.id}>
                    {userProfile.poloIds.includes(polo.id)
                      ? `${polo.name} (Meu polo)`
                      : polo.name}
                  </option>
                ))}
              </select>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => setManualModalOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2 text-sm font-bold text-white hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              Presença Manual / Retroativa
            </button>
          </div>
        ) : null}
        {content}
        {manualModal}
      </div>
    );
  }

  return (
    <AppShell
      title="Meu Check-in de Treino"
      subtitle={
        selectedPolo
          ? `${selectedPolo.name} • Seu check-in é aprovado automaticamente`
          : 'Registre sua presença nos treinos com aprovação automática'
      }
      polos={polos}
      selectedPoloId={selectedPoloId}
      onSelectPolo={setSelectedPoloId}
      actions={
        polos.length > 0 ? (
          <button
            type="button"
            onClick={() => setManualModalOpen(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2 text-sm font-bold text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            + Presença Manual / Retroativa
          </button>
        ) : undefined
      }
    >
      {content}
      {manualModal}
    </AppShell>
  );
}
