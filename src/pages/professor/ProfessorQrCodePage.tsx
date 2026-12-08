import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CalendarClock,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Plus,
  QrCode,
  RotateCcw,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useScopedPolos } from '../../hooks/useScopedPolos';
import {
  canStaffUndoAttendanceRecord,
  formatAttendanceProvenance,
  getAttendanceMethodBadge,
} from '../../lib/attendance';
import { formatDateBR, formatDateTimeBR, getTodayDateString } from '../../lib/dates';
import {
  approveAllPendingCheckInRequests,
  approveCheckInRequest,
  generateDailyQrCode,
  getDailyQrCode,
  rejectCheckInRequest,
  subscribePoloTodayCheckInRequests,
  subscribeTodayAttendances,
  undoAttendance,
  undoCheckInRequestDecision,
} from '../../services/attendance';
import {
  listDeveloperStudents,
  listStudentsByPolo,
  getStudentByUidOrEmail,
} from '../../services/students';
import { isStaffOnlyRole, listMonitorsByPolo } from '../../services/users';
import type { Attendance, CheckInRequest, DailyQrCode, Student } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { DailyQrDisplay } from '../../components/qr/DailyQrDisplay';
import { ManualAttendanceModal } from '../../components/students/ManualAttendanceModal';
import { EmptyState } from '../../components/ui/EmptyState';
import { HubTabs } from '../../components/ui/HubTabs';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../components/ui/Toast';
import { StaffCheckInPage } from './StaffCheckInPage';

type QrHubTab = 'chamada' | 'meu-checkin';

export function ProfessorQrCodePage() {
  const { userProfile } = useAuth();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: QrHubTab =
    searchParams.get('tab') === 'meu-checkin' ? 'meu-checkin' : 'chamada';
  const isGlobalManager =
    userProfile?.role === 'admin' || userProfile?.role === 'developer';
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
  const [poloStudents, setPoloStudents] = useState<Student[]>([]);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [undoingAttendanceId, setUndoingAttendanceId] = useState<string | null>(null);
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

    Promise.all([
      listStudentsByPolo(selectedPoloId),
      !isMonitor ? listMonitorsByPolo(selectedPoloId).catch(() => []) : Promise.resolve([]),
      !isMonitor ? listDeveloperStudents().catch(() => []) : Promise.resolve([]),
      userProfile
        ? getStudentByUidOrEmail(userProfile.uid, userProfile.email).catch(() => null)
        : Promise.resolve(null),
    ])
      .then(([list, monitorsList, devStudents, selfDoc]) => {
        if (!active) return;
        const map = new Map<string, Student>();
        for (const s of list) {
          if (s.memberRole === 'developer' || !isStaffOnlyRole(s.memberRole)) {
            map.set(s.uid || s.id, s);
          }
        }
        if (userProfile) {
          const selfKey = selfDoc?.uid || selfDoc?.id || userProfile.uid;
          map.set(
            selfKey,
            selfDoc
              ? { ...selfDoc, memberRole: selfDoc.memberRole ?? userProfile.role }
              : {
                  id: userProfile.uid,
                  uid: userProfile.uid,
                  memberRole: userProfile.role,
                  fullName: userProfile.name,
                  email: userProfile.email,
                  phone: '',
                  birthDate: '',
                  emergencyContact: '',
                  poloId: selectedPoloId,
                  professorId: '',
                  status: userProfile.active ? 'ativo' : 'inativo',
                  approvalStatus: 'aprovado',
                  currentBelt: userProfile.role === 'professor' ? 'preta' : 'branca',
                  stripes: 0,
                  currentBeltDate: today,
                  classesSinceLastBelt: 0,
                  totalClasses: 0,
                  lastCheckInDate: null,
                  paymentStatus:
                    userProfile.role === 'admin' ||
                    userProfile.role === 'developer' ||
                    userProfile.billingExempt
                      ? 'bolsista'
                      : userProfile.paymentStatus ?? 'pendente',
                  dueDay: userProfile.dueDay ?? 5,
                  billingExempt: Boolean(userProfile.billingExempt),
                  enrolledAt: today,
                  deactivatedAt: null,
                  photoUrl: userProfile.photoUrl ?? null,
                },
          );
        }
        if (!isMonitor) {
          for (const mon of monitorsList) {
            if (!map.has(mon.uid)) {
              map.set(mon.uid, {
                id: mon.uid,
                uid: mon.uid,
                memberRole: 'monitor',
                fullName: mon.name,
                email: mon.email,
                phone: '',
                birthDate: '',
                emergencyContact: '',
                poloId: selectedPoloId,
                professorId: userProfile?.uid ?? '',
                status: mon.active ? 'ativo' : 'inativo',
                approvalStatus: 'aprovado',
                currentBelt: 'branca',
                stripes: 0,
                currentBeltDate: today,
                classesSinceLastBelt: 0,
                totalClasses: 0,
                lastCheckInDate: null,
                paymentStatus: mon.paymentStatus ?? 'pendente',
                dueDay: mon.dueDay ?? 5,
                billingExempt: Boolean(mon.billingExempt),
                enrolledAt: today,
                deactivatedAt: null,
                photoUrl: mon.photoUrl ?? null,
              });
            }
          }
          for (const dev of devStudents) {
            map.set(dev.uid || dev.id, { ...dev, memberRole: 'developer' });
          }
        }
        setPoloStudents(Array.from(map.values()));
      })
      .catch(() => {
        if (active) setPoloStudents([]);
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

  const handleUndoRejectedRequest = async (req: CheckInRequest) => {
    setBusyRequestId(req.id);
    try {
      await undoCheckInRequestDecision(req);
      showToast(`Check-in de ${req.studentName} voltou para pendente.`, 'info');
    } catch {
      showToast('Erro ao desfazer recusa do check-in.', 'error');
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleUndoAttendance = async (att: Attendance) => {
    if (!userProfile) return;
    if (
      !window.confirm(
        `Desfazer a presença de ${att.studentName} em ${formatDateBR(att.date)}? A aula será descontada da contagem.`,
      )
    ) {
      return;
    }
    setUndoingAttendanceId(att.id);
    try {
      await undoAttendance({ attendance: att, actor: userProfile });
      showToast(`Presença de ${att.studentName} desfeita.`, 'info');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao desfazer presença.';
      showToast(msg, 'error');
    } finally {
      setUndoingAttendanceId(null);
    }
  };

  const handleTabChange = (nextTab: QrHubTab) => {
    setSearchParams(nextTab === 'chamada' ? {} : { tab: nextTab }, { replace: true });
  };

  return (
    <AppShell
      title="Presença & Check-in"
      subtitle={
        activeTab === 'meu-checkin'
          ? 'Registre seu próprio treino com aprovação automática'
          : selectedPolo
            ? `${selectedPolo.name} • Aprove check-ins da aula ou exiba o QR Code diário`
            : 'Controle de presença do polo'
      }
      polos={activeTab === 'chamada' ? polos : undefined}
      selectedPoloId={activeTab === 'chamada' ? selectedPoloId : undefined}
      onSelectPolo={activeTab === 'chamada' ? setSelectedPoloId : undefined}
      actions={
        activeTab === 'chamada' && canManageSchedules ? (
          <Link
            to={isGlobalManager ? '/admin/polos?tab=horarios' : '/professor/horarios'}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50"
          >
            <CalendarClock className="h-4 w-4 text-[#C81E1E]" />
            Horários de Aula
          </Link>
        ) : undefined
      }
    >
      <HubTabs
        tabs={[
          {
            id: 'chamada',
            label: 'Chamada & QR Code',
            icon: QrCode,
            badge: pendingRequests.length,
          },
          { id: 'meu-checkin', label: 'Meu Check-in', icon: CheckCircle2 },
        ]}
        activeTab={activeTab}
        onChange={handleTabChange}
      />

      {activeTab === 'meu-checkin' ? (
        <StaffCheckInPage embedded />
      ) : (
        <>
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
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-sm font-bold text-slate-900">
                            {req.studentName}
                          </p>
                          {req.isVisitor ? (
                            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                              Visitante{req.homePoloName ? ` · ${req.homePoloName}` : ''}
                            </span>
                          ) : null}
                        </div>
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
                      <div
                        key={req.id}
                        className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-800"
                      >
                        <X className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {req.studentName} ({req.scheduleTitle})
                          {req.reviewedByName ? ` • Recusado por ${req.reviewedByName}` : ''}
                        </span>
                        <button
                          type="button"
                          disabled={busyRequestId === req.id || approvingAll}
                          onClick={() => handleUndoRejectedRequest(req)}
                          className="inline-flex items-center gap-1 rounded border border-red-300 bg-white px-1.5 py-0.5 text-[11px] font-bold text-red-700 hover:bg-red-100 disabled:opacity-60"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Desfazer
                        </button>
                      </div>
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
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Presenças Confirmadas</h2>
                  <p className="text-xs text-slate-500">
                    QR Code, check-ins e lançamentos manuais hoje
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setManualModalOpen(true)}
                    className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-[#0F172A] px-2.5 py-1 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Presença Manual
                  </button>
                  <span className="tabular-nums rounded-lg bg-emerald-50 px-2.5 py-1 text-sm font-extrabold text-emerald-700">
                    {todayAttendances.length}
                  </span>
                </div>
              </div>

              {todayAttendances.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">
                  Nenhum aluno registrou presença hoje ainda.
                </p>
              ) : (
                <ul className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                  {todayAttendances.map((att) => {
                    const badge = getAttendanceMethodBadge(att);
                    const provenance = formatAttendanceProvenance(att);
                    const canUndo = canStaffUndoAttendanceRecord(userProfile, att);
                    return (
                      <li
                        key={att.id}
                        className="flex items-start justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                            <span className="truncate text-sm font-semibold text-slate-900">
                              {att.studentName}
                            </span>
                            {att.isVisitor ? (
                              <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                                Visitante
                              </span>
                            ) : null}
                          </div>
                          {att.scheduleTitle ? (
                            <p className="mt-0.5 pl-6 text-[11px] font-medium text-slate-600">
                              {att.scheduleTitle}
                              {att.scheduleTime ? ` • ${att.scheduleTime}` : ''}
                            </p>
                          ) : null}
                          <p className="mt-0.5 pl-6 text-[11px] text-slate-500">
                            {provenance.compactSummary}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                            {badge.isRetroactive ? (
                              <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                                Retroativa
                              </span>
                            ) : null}
                            <span className="tabular-nums text-[11px] text-slate-500">
                              {att.createdAt
                                ? formatDateTimeBR(att.createdAt).split(' às ')[1]
                                : 'Agora'}
                            </span>
                          </div>
                          {canUndo ? (
                            <button
                              type="button"
                              disabled={undoingAttendanceId === att.id}
                              onClick={() => handleUndoAttendance(att)}
                              className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-0.5 text-[11px] font-bold text-red-700 hover:bg-red-50 disabled:opacity-60"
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
            </div>
          </div>
        </div>
      )}

      <ManualAttendanceModal
        open={manualModalOpen}
        onClose={() => setManualModalOpen(false)}
        students={poloStudents}
        polos={polos}
        defaultPoloId={selectedPoloId}
        poloName={selectedPolo?.name}
        onChanged={(res) => {
          setPoloStudents((prev) =>
            prev.map((item) =>
              item.id === res.studentId
                ? {
                    ...item,
                    totalClasses: res.totalClasses,
                    classesSinceLastBelt: res.classesSinceLastBelt,
                    lastCheckInDate: res.lastCheckInDate,
                  }
                : item,
            ),
          );
        }}
      />
        </>
      )}
    </AppShell>
  );
}
