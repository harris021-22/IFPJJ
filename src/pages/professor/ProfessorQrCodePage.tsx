import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarClock,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  QrCode,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useScopedPolos } from '../../hooks/useScopedPolos';
import { formatDateTimeBR, getTodayDateString } from '../../lib/dates';
import {
  approveAllPendingCheckInRequests,
  approveCheckInRequest,
  generateDailyQrCode,
  getDailyQrCode,
  rejectCheckInRequest,
  subscribePoloTodayCheckInRequests,
  subscribeTodayAttendances,
} from '../../services/attendance';
import type { Attendance, CheckInRequest, DailyQrCode } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { DailyQrDisplay } from '../../components/qr/DailyQrDisplay';
import { EmptyState } from '../../components/ui/EmptyState';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../components/ui/Toast';

export function ProfessorQrCodePage() {
  const { userProfile } = useAuth();
  const { showToast } = useToast();
  const isMonitor = userProfile?.role === 'monitor';
  const canManageSchedules = !isMonitor;
  const canApproveCheckIn = true;

  const { polos, selectedPoloId, setSelectedPoloId, selectedPolo, loadingPolos } =
    useScopedPolos(userProfile);

  const [qrCode, setQrCode] = useState<DailyQrCode | null>(null);
  const [loadingQr, setLoadingQr] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [todayAttendances, setTodayAttendances] = useState<Attendance[]>([]);
  const [checkInRequests, setCheckInRequests] = useState<CheckInRequest[]>([]);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [approvingAll, setApprovingAll] = useState(false);

  const today = getTodayDateString();

  useEffect(() => {
    if (!selectedPoloId) return;
    let active = true;
    setLoadingQr(true);

    getDailyQrCode(selectedPoloId, today)
      .then((found) => {
        if (active) setQrCode(found);
      })
      .catch(() => {
        if (active) showToast('Erro ao carregar QR Code do dia.', 'error');
      })
      .finally(() => {
        if (active) setLoadingQr(false);
      });

    const unsubAtt = subscribeTodayAttendances(
      selectedPoloId,
      today,
      (list) => setTodayAttendances(list),
      () => {
        // Silencia erro de índice se ainda estiver criando
      },
    );

    const unsubReq = subscribePoloTodayCheckInRequests(
      selectedPoloId,
      today,
      (list) => setCheckInRequests(list),
      () => {
        // Silencia erro caso regras/índice estejam propagando
      },
    );

    return () => {
      active = false;
      unsubAtt();
      unsubReq();
    };
  }, [selectedPoloId, today, showToast]);

  const pendingRequests = useMemo(
    () => checkInRequests.filter((r) => r.status === 'pendente'),
    [checkInRequests],
  );

  const rejectedRequests = useMemo(
    () => checkInRequests.filter((r) => r.status === 'recusado'),
    [checkInRequests],
  );

  const handleGenerate = async () => {
    if (!selectedPoloId || !userProfile) return;
    setGenerating(true);
    try {
      const created = await generateDailyQrCode(selectedPoloId, userProfile);
      setQrCode(created);
      showToast('QR Code diário gerado com sucesso!', 'success');
    } catch {
      showToast('Erro ao gerar QR Code.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleApproveRequest = async (req: CheckInRequest) => {
    if (!userProfile) return;
    setBusyRequestId(req.id);
    try {
      const res = await approveCheckInRequest(req, userProfile);
      showToast(
        res.alreadyCounted
          ? `Check-in de ${req.studentName} confirmado (presença já contabilizada hoje).`
          : `Presença de ${req.studentName} aprovada!`,
        'success',
      );
    } catch {
      showToast('Erro ao aprovar check-in.', 'error');
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleRejectRequest = async (req: CheckInRequest) => {
    if (!userProfile) return;
    setBusyRequestId(req.id);
    try {
      await rejectCheckInRequest(req, userProfile);
      showToast(`Check-in de ${req.studentName} recusado.`, 'info');
    } catch {
      showToast('Erro ao recusar check-in.', 'error');
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleApproveAll = async () => {
    if (!userProfile || pendingRequests.length === 0) return;
    setApprovingAll(true);
    try {
      const count = await approveAllPendingCheckInRequests(pendingRequests, userProfile);
      showToast(
        count === 1
          ? '1 presença aprovada com sucesso!'
          : `${count} presenças aprovadas com sucesso!`,
        'success',
      );
    } catch {
      showToast('Erro ao aprovar todas as presenças.', 'error');
    } finally {
      setApprovingAll(false);
    }
  };

  return (
    <AppShell
      title="Presença & QR Code"
      subtitle={
        selectedPolo
          ? `${selectedPolo.name} • Aprove check-ins da aula ou exiba o QR Code diário`
          : 'Controle de presença do polo'
      }
      polos={polos}
      selectedPoloId={selectedPoloId}
      onSelectPolo={setSelectedPoloId}
      actions={
        canManageSchedules ? (
          <Link
            to="/professor/horarios"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50"
          >
            <CalendarClock className="h-4 w-4 text-[#C81E1E]" />
            Horários de Aula
          </Link>
        ) : undefined
      }
    >
      {loadingPolos || loadingQr ? (
        <CardSkeleton rows={4} />
      ) : !selectedPolo ? (
        <EmptyState
          icon={QrCode}
          title="Nenhum polo selecionado"
          description="Você precisa estar vinculado a um polo para gerenciar a presença."
        />
      ) : (
        <div className="space-y-6">
          {/* Solicitações de Check-in aguardando aprovação */}
          {canApproveCheckIn ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                    <UserCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Check-ins Aguardando Aprovação
                    </h2>
                    <p className="text-xs text-slate-500">
                      Alunos que solicitaram presença na aula de hoje em tempo real
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`tabular-nums rounded-lg px-2.5 py-1 text-sm font-extrabold ${
                      pendingRequests.length > 0
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {pendingRequests.length} pendente{pendingRequests.length === 1 ? '' : 's'}
                  </span>
                  {pendingRequests.length > 1 ? (
                    <button
                      type="button"
                      disabled={approvingAll}
                      onClick={handleApproveAll}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      <CheckCheck className="h-4 w-4" />
                      {approvingAll ? 'Aprovando...' : 'Aprovar Todos'}
                    </button>
                  ) : null}
                </div>
              </div>

              {pendingRequests.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  Nenhuma solicitação de check-in pendente no momento.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {pendingRequests.map((req) => (
                    <li
                      key={req.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-900">
                          {req.studentName}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                          <span className="font-semibold text-slate-800">{req.scheduleTitle}</span>
                          <span className="tabular-nums inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5 text-slate-400" />
                            {req.scheduleTime}
                          </span>
                          <span className="tabular-nums text-slate-500">
                            Enviado às{' '}
                            {req.createdAt
                              ? formatDateTimeBR(req.createdAt).split(' às ')[1]
                              : 'Agora'}
                          </span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          disabled={busyRequestId === req.id || approvingAll}
                          onClick={() => handleRejectRequest(req)}
                          className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-white px-3.5 py-2 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-60 sm:flex-none"
                        >
                          <X className="h-4 w-4" />
                          Recusar
                        </button>
                        <button
                          type="button"
                          disabled={busyRequestId === req.id || approvingAll}
                          onClick={() => handleApproveRequest(req)}
                          className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60 sm:flex-none"
                        >
                          <Check className="h-4 w-4" />
                          {busyRequestId === req.id ? 'Salvando...' : 'Aprovar'}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {rejectedRequests.length > 0 ? (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <p className="mb-2 text-xs font-bold text-slate-500 uppercase">
                    Recusados hoje ({rejectedRequests.length})
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {rejectedRequests.map((req) => (
                      <span
                        key={req.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-800"
                      >
                        <X className="h-3.5 w-3.5" />
                        {req.studentName} ({req.scheduleTitle})
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          {/* QR Code Diário + Lista de Presenças Confirmadas */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
            <div className="lg:col-span-3">
              <DailyQrDisplay
                qrCode={qrCode}
                poloName={selectedPolo.name}
                generating={generating}
                onGenerate={handleGenerate}
              />
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-2">
              <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Presenças Confirmadas</h2>
                  <p className="text-xs text-slate-500">QR Code e check-ins aprovados hoje</p>
                </div>
                <span className="tabular-nums rounded-lg bg-emerald-50 px-2.5 py-1 text-sm font-extrabold text-emerald-700">
                  {todayAttendances.length}
                </span>
              </div>

              {todayAttendances.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">
                  Nenhum aluno registrou presença hoje ainda.
                </p>
              ) : (
                <ul className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                  {todayAttendances.map((att) => (
                    <li
                      key={att.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                          <span className="truncate text-sm font-semibold text-slate-900">
                            {att.studentName}
                          </span>
                        </div>
                        {att.scheduleTitle ? (
                          <p className="mt-0.5 pl-6 text-[11px] text-slate-500">
                            {att.scheduleTitle}
                            {att.scheduleTime ? ` • ${att.scheduleTime}` : ''}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            att.method === 'checkin'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {att.method === 'checkin' ? 'Check-in' : 'QR'}
                        </span>
                        <span className="tabular-nums text-[11px] text-slate-500">
                          {att.createdAt
                            ? formatDateTimeBR(att.createdAt).split(' às ')[1]
                            : 'Agora'}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
