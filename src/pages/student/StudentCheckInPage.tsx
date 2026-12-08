import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  MapPin,
  QrCode,
  RotateCcw,
  Send,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { copyTextToClipboard, sortPolosWithHomeFirst } from '../../lib/clipboard';
import { formatDateBR, getTodayDateString } from '../../lib/dates';
import {
  formatDaysOfWeek,
  formatScheduleTimeRange,
  getScheduleWindowInfo,
  getTodaySchedules,
  WEEKDAYS,
} from '../../lib/schedules';
import {
  cancelPendingCheckInRequest,
  performQrCheckIn,
  submitStudentCheckInRequest,
  subscribeStudentTodayAttendance,
  subscribeStudentTodayCheckInRequest,
} from '../../services/attendance';
import { DEFAULT_BILLING_SETTINGS, getBillingSettings } from '../../services/billing';
import { listActivePolos } from '../../services/polos';
import { listClassSchedulesByPolo } from '../../services/schedules';
import type {
  Attendance,
  BillingSettings,
  CheckInRequest,
  ClassSchedule,
  Polo,
} from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { QrScanner } from '../../components/qr/QrScanner';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../components/ui/Toast';

type CheckInTab = 'aula' | 'qr';

type ScanState =
  | { status: 'scanning' }
  | { status: 'processing' }
  | { status: 'success'; date: string; poloName?: string | null; isVisitor?: boolean }
  | { status: 'error'; message: string };

export function StudentCheckInPage() {
  const { user, userProfile, studentProfile, refreshStudentProfile } = useAuth();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<CheckInTab>('aula');
  const [scanState, setScanState] = useState<ScanState>({ status: 'scanning' });
  const [billingSettings, setBillingSettings] = useState<BillingSettings>(DEFAULT_BILLING_SETTINGS);
  const [polos, setPolos] = useState<Polo[]>([]);
  const [selectedPoloId, setSelectedPoloId] = useState<string>(studentProfile?.poloId ?? '');
  const [copiedAddress, setCopiedAddress] = useState(false);
  const [schedules, setSchedules] = useState<ClassSchedule[]>([]);
  const [loadingSchedules, setLoadingSchedules] = useState(true);
  const [todayRequest, setTodayRequest] = useState<CheckInRequest | null>(null);
  const [todayAttendance, setTodayAttendance] = useState<Attendance | null>(null);
  const [attendanceLoaded, setAttendanceLoaded] = useState(false);
  const [cancelingRequest, setCancelingRequest] = useState(false);
  const [submittingScheduleId, setSubmittingScheduleId] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const refreshedDateRef = useRef<string | null>(null);
  const lastCheckInDateRef = useRef<string | null>(studentProfile?.lastCheckInDate ?? null);
  lastCheckInDateRef.current = studentProfile?.lastCheckInDate ?? null;

  const today = getTodayDateString(now);
  const alreadyCheckedIn = attendanceLoaded
    ? Boolean(todayAttendance) || todayRequest?.status === 'aprovado'
    : studentProfile?.lastCheckInDate === today || todayRequest?.status === 'aprovado';

  // Atualiza o relógio a cada 30s para abrir/fechar janelas de aula automaticamente
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (studentProfile?.poloId) {
      setSelectedPoloId((prev) => prev || studentProfile.poloId);
    }
  }, [studentProfile?.poloId]);

  // Carrega lista de polos ativos (cacheada) + configurações de cobrança + escuta do check-in de hoje
  useEffect(() => {
    if (!studentProfile?.id) {
      setLoadingSchedules(false);
      return;
    }

    let active = true;
    const currentStudentId = studentProfile.id;

    Promise.all([
      listActivePolos().catch(() => []),
      getBillingSettings().catch(() => DEFAULT_BILLING_SETTINGS),
    ]).then(([polosList, settings]) => {
      if (!active) return;
      const ordered = sortPolosWithHomeFirst(polosList, studentProfile.poloId);
      setPolos(ordered);
      setBillingSettings(settings);
      setSelectedPoloId((prev) => prev || studentProfile.poloId || ordered[0]?.id || '');
    });

    const unsubRequest = subscribeStudentTodayCheckInRequest(
      currentStudentId,
      today,
      (req) => {
        if (!active) return;
        setTodayRequest(req);
        if (
          req?.status === 'aprovado' &&
          lastCheckInDateRef.current !== today &&
          refreshedDateRef.current !== today
        ) {
          refreshedDateRef.current = today;
          void refreshStudentProfile();
        }
      },
      () => {
        // Silencia erro transitório
      },
    );

    const unsubAttendance = subscribeStudentTodayAttendance(
      currentStudentId,
      today,
      (att) => {
        if (!active) return;
        setTodayAttendance(att);
        setAttendanceLoaded(true);
        const shouldRefreshAdded = Boolean(att) && lastCheckInDateRef.current !== today;
        const shouldRefreshRemoved = !att && lastCheckInDateRef.current === today;
        if ((shouldRefreshAdded || shouldRefreshRemoved) && refreshedDateRef.current !== `${today}_${Boolean(att)}`) {
          refreshedDateRef.current = `${today}_${Boolean(att)}`;
          void refreshStudentProfile();
        }
      },
      () => {
        if (active) setAttendanceLoaded(true);
      },
    );

    return () => {
      active = false;
      unsubRequest();
      unsubAttendance();
    };
  }, [studentProfile?.id, today, refreshStudentProfile]);

  // Carrega os horários de aula do polo selecionado (próprio ou visitante)
  useEffect(() => {
    if (!selectedPoloId) {
      setSchedules([]);
      setLoadingSchedules(false);
      return;
    }
    let active = true;
    setLoadingSchedules(true);
    listClassSchedulesByPolo(selectedPoloId)
      .then((list) => {
        if (active) setSchedules(list.filter((s) => s.active));
      })
      .catch(() => {
        if (active) setSchedules([]);
      })
      .finally(() => {
        if (active) setLoadingSchedules(false);
      });
    return () => {
      active = false;
    };
  }, [selectedPoloId]);

  const homePolo = useMemo(
    () => polos.find((p) => p.id === studentProfile?.poloId) ?? null,
    [polos, studentProfile?.poloId],
  );
  const selectedPolo = useMemo(
    () => polos.find((p) => p.id === selectedPoloId) ?? homePolo ?? null,
    [polos, selectedPoloId, homePolo],
  );
  const isVisitingOtherPolo = Boolean(
    studentProfile?.poloId && selectedPoloId && selectedPoloId !== studentProfile.poloId,
  );

  const handleCopyAddress = async () => {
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

  const todaySchedules = useMemo(() => getTodaySchedules(schedules, now), [schedules, now]);
  const todayWeekdayName = WEEKDAYS.find((w) => w.value === now.getDay())?.full ?? '';

  const handleRequestClassCheckIn = async (schedule: ClassSchedule) => {
    if (!user || !studentProfile) return;
    setSubmittingScheduleId(schedule.id);
    try {
      await submitStudentCheckInRequest({
        student: studentProfile,
        userUid: user.uid,
        schedule,
        userProfile,
        billingSettings,
        poloName: selectedPolo?.name ?? null,
        homePoloName: homePolo?.name ?? null,
      });
      showToast(
        isVisitingOtherPolo
          ? `Check-in de visitante enviado para o professor de ${selectedPolo?.name ?? 'outro polo'}!`
          : 'Check-in enviado para aprovação do professor!',
        'success',
      );
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Não foi possível enviar o check-in. Tente novamente.';
      showToast(message, 'error');
    } finally {
      setSubmittingScheduleId(null);
    }
  };

  const handleCancelPendingRequest = async () => {
    if (!todayRequest || todayRequest.status !== 'pendente') return;
    setCancelingRequest(true);
    try {
      await cancelPendingCheckInRequest(todayRequest.id);
      showToast('Solicitação de check-in desfeita.', 'info');
    } catch {
      showToast('Não foi possível desfazer a solicitação.', 'error');
    } finally {
      setCancelingRequest(false);
    }
  };

  const handleScanSuccess = useCallback(
    async (rawQrText: string) => {
      if (!user || !studentProfile) return;
      setScanState({ status: 'processing' });
      try {
        const result = await performQrCheckIn({
          student: studentProfile,
          userUid: user.uid,
          rawQrText,
          userProfile,
          billingSettings,
          homePoloName: homePolo?.name ?? null,
        });
        await refreshStudentProfile();
        setScanState({
          status: 'success',
          date: result.date,
          poloName: result.poloName,
          isVisitor: result.isVisitor,
        });
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : 'Não foi possível validar o QR Code. Tente novamente.';
        setScanState({ status: 'error', message });
      }
    },
    [user, userProfile, studentProfile, billingSettings, homePolo?.name, refreshStudentProfile],
  );

  if (!studentProfile) return null;

  return (
    <AppShell
      title="Check-in no Tatame"
      subtitle="Escolha entre enviar check-in na aula para aprovação ou ler o QR Code diário."
      actions={
        <Link
          to="/aluno"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar
        </Link>
      }
    >
      <div className="mx-auto max-w-xl space-y-5">
        {/* Seletor de Polo do Treino + Endereço para Maps / Uber */}
        {polos.length > 0 ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="h-4.5 w-4.5 shrink-0 text-[#C81E1E]" />
                <div>
                  <label
                    htmlFor="checkin-polo-select"
                    className="block text-xs font-extrabold text-slate-900 uppercase tracking-wide"
                  >
                    Polo do Treino
                  </label>
                  <p className="text-[11px] text-slate-500">
                    Treinando fora hoje? Troque o polo para ver horários ou copiar o endereço.
                  </p>
                </div>
              </div>

              <select
                id="checkin-polo-select"
                value={selectedPoloId}
                onChange={(e) => {
                  setCopiedAddress(false);
                  setSelectedPoloId(e.target.value);
                }}
                className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-slate-800 sm:max-w-[230px]"
              >
                {polos.map((polo) => (
                  <option key={polo.id} value={polo.id}>
                    {polo.id === studentProfile.poloId ? `${polo.name} (Meu polo)` : polo.name}
                  </option>
                ))}
              </select>
            </div>

            {isVisitingOtherPolo ? (
              <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-900">
                <strong>Visita a outro polo:</strong> sua solicitação irá para aprovação do professor
                de <strong>{selectedPolo?.name}</strong> (ou escaneie o QR Code presencial).
              </div>
            ) : null}

            {selectedPolo?.address?.trim() ? (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5">
                <p className="flex min-w-0 flex-1 items-start gap-1.5 text-xs text-slate-700">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C81E1E]" />
                  <span>{selectedPolo.address}</span>
                </p>
                <button
                  type="button"
                  onClick={handleCopyAddress}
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
          </section>
        ) : null}

        {alreadyCheckedIn && scanState.status !== 'success' ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <h2 className="mt-3 text-lg font-extrabold text-emerald-900">
              Presença de hoje confirmada!
            </h2>
            <p className="mt-1 text-sm text-emerald-800">
              {todayRequest?.status === 'aprovado'
                ? `Seu check-in${
                    todayRequest.isVisitor && todayRequest.poloName
                      ? ` como visitante em ${todayRequest.poloName}`
                      : ''
                  } na aula "${todayRequest.scheduleTitle}" (${todayRequest.scheduleTime}) foi aprovado pelo professor em ${formatDateBR(today)}.`
                : `Você já realizou seu check-in${
                    todayAttendance?.isVisitor && todayAttendance?.poloName
                      ? ` como visitante em ${todayAttendance.poloName}`
                      : ''
                  } em ${formatDateBR(today)}.`}
            </p>
            <Link
              to="/aluno"
              className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-800"
            >
              Voltar para o Início
            </Link>
          </div>
        ) : scanState.status === 'success' ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <h2 className="mt-3 text-lg font-extrabold text-emerald-900">Check-in Confirmado!</h2>
            <p className="mt-1 text-sm text-emerald-800">
              Presença registrada via QR Code em {formatDateBR(scanState.date)}
              {scanState.isVisitor && scanState.poloName
                ? ` (visitante em ${scanState.poloName})`
                : ''}
              . Seu contador de aulas foi atualizado automaticamente.
            </p>
            <Link
              to="/aluno"
              className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-800"
            >
              Ver Minha Graduação
            </Link>
          </div>
        ) : (
          <>
            {/* Seletor das duas opções de check-in */}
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
                {todayRequest?.status === 'pendente' ? (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center">
                    <Clock className="mx-auto h-11 w-11 text-amber-600" />
                    <h2 className="mt-3 text-lg font-extrabold text-amber-950">
                      Check-in enviado! Aguardando aprovação
                    </h2>
                    <p className="mt-1.5 text-sm text-amber-900">
                      Você solicitou presença
                      {todayRequest.isVisitor && todayRequest.poloName
                        ? ` como visitante em ${todayRequest.poloName}`
                        : ''}{' '}
                      na aula <strong>{todayRequest.scheduleTitle}</strong> (
                      {todayRequest.scheduleTime}). Assim que o professor aprovar, sua frequência
                      será atualizada automaticamente.
                    </p>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        disabled={cancelingRequest}
                        onClick={handleCancelPendingRequest}
                        className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-60"
                      >
                        <RotateCcw className="h-4 w-4" />
                        {cancelingRequest ? 'Desfazendo...' : 'Desfazer solicitação'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('qr')}
                        className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-amber-300 bg-white px-4 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
                      >
                        <QrCode className="h-4 w-4" />
                        Ou confirmar na hora via QR Code
                      </button>
                    </div>
                  </div>
                ) : todayRequest?.status === 'recusado' ? (
                  <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
                    <XCircle className="mx-auto h-11 w-11 text-[#C81E1E]" />
                    <h2 className="mt-3 text-lg font-extrabold text-red-900">
                      Check-in recusado pelo professor
                    </h2>
                    <p className="mt-1.5 text-sm text-red-800">
                      Sua solicitação para a aula <strong>{todayRequest.scheduleTitle}</strong> (
                      {todayRequest.scheduleTime}) não foi aprovada. Se você está no tatame, fale
                      com o professor ou leia o QR Code diário.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('qr')}
                      className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0F172A] px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
                    >
                      <QrCode className="h-4 w-4" />
                      Usar QR Code
                    </button>
                  </div>
                ) : loadingSchedules ? (
                  <CardSkeleton rows={3} />
                ) : (
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
                    <div className="mb-4 flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <h2 className="text-base font-bold text-slate-900">
                          Aulas de Hoje ({todayWeekdayName})
                        </h2>
                        <p className="text-xs text-slate-500">
                          {formatDateBR(today)} • Liberado 30 min antes até 30 min após a aula
                        </p>
                      </div>
                    </div>

                    {todaySchedules.length === 0 ? (
                      <div className="rounded-xl border border-slate-100 bg-slate-50 p-5 text-center">
                        <p className="text-sm font-semibold text-slate-800">
                          {schedules.length === 0
                            ? 'Seu professor ainda não cadastrou os horários de aula deste polo.'
                            : `Nenhuma aula programada para ${todayWeekdayName.toLowerCase()}.`}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Se houver treino hoje, você ainda pode registrar sua presença lendo o QR
                          Code do professor.
                        </p>
                        <button
                          type="button"
                          onClick={() => setActiveTab('qr')}
                          className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                        >
                          <QrCode className="h-4 w-4" />
                          Ir para o QR Code
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {todaySchedules.map((sch) => {
                          const cancellation = sch.cancelledDates?.[today] ?? null;
                          const win = getScheduleWindowInfo(sch, now);
                          const isOpen = win.state === 'open' && !cancellation;
                          const isBusy = submittingScheduleId === sch.id;

                          return (
                            <div
                              key={sch.id}
                              className={`flex flex-col justify-between gap-3 rounded-xl border p-4 sm:flex-row sm:items-center ${
                                cancellation
                                  ? 'border-red-200 bg-red-50/70'
                                  : isOpen
                                    ? 'border-emerald-200 bg-emerald-50/40'
                                    : 'border-slate-200 bg-slate-50/70'
                              }`}
                            >
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="text-sm font-extrabold text-slate-900">
                                    {sch.title}
                                  </h3>
                                  {cancellation ? (
                                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-[#C81E1E]">
                                      Cancelada hoje
                                    </span>
                                  ) : (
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
                                        ? 'Aberta agora'
                                        : win.state === 'upcoming'
                                          ? `Abre às ${win.opensAt}`
                                          : 'Encerrada'}
                                    </span>
                                  )}
                                </div>
                                <p className="tabular-nums mt-1 flex items-center gap-1.5 text-sm font-bold text-slate-700">
                                  <Clock className="h-3.5 w-3.5 text-[#C81E1E]" />
                                  {formatScheduleTimeRange(sch)}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500">
                                  Prof. {sch.professorName}
                                </p>
                                {cancellation ? (
                                  <p className="mt-1 text-xs font-semibold text-red-800">
                                    Cancelada por {cancellation.cancelledByName}
                                    {cancellation.reason ? ` • Motivo: ${cancellation.reason}` : ''}
                                  </p>
                                ) : null}
                              </div>

                              <button
                                type="button"
                                disabled={!isOpen || Boolean(submittingScheduleId)}
                                onClick={() => handleRequestClassCheckIn(sch)}
                                className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
                                  isOpen
                                    ? 'bg-[#C81E1E] text-white hover:bg-[#9B1C1C] disabled:opacity-60'
                                    : 'cursor-not-allowed border border-slate-200 bg-white text-slate-400'
                                }`}
                              >
                                <Send className="h-4 w-4" />
                                {cancellation
                                  ? 'Aula Cancelada'
                                  : isBusy
                                    ? 'Enviando...'
                                    : win.state === 'open'
                                      ? 'Fazer Check-in'
                                      : win.state === 'upcoming'
                                        ? 'Aguardando horário'
                                        : 'Encerrada'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Grade semanal completa do polo */}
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
      </div>
    </AppShell>
  );
}
