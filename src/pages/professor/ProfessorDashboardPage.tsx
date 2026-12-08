import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Plus,
  QrCode,
  Search,
  UserCheck,
  Users,
} from 'lucide-react';
import { BELT_OPTIONS } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import { useScopedPolos } from '../../hooks/useScopedPolos';
import { canStaffManageStudentAttendance } from '../../lib/attendance';
import { calculateBjjCategory } from '../../lib/bjjCategory';
import { formatDateBR, getTodayDateString } from '../../lib/dates';
import type { SinglePaymentValues } from '../../schemas/payment';
import type { BeltPromotionValues, StudentFormValues } from '../../schemas/student';
import {
  subscribePoloTodayCheckInRequests,
  subscribeTodayAttendances,
} from '../../services/attendance';
import { DEFAULT_BILLING_SETTINGS, subscribeBillingSettings } from '../../services/billing';
import { createOrUpdateDirectPayment } from '../../services/payments';
import {
  createStudentByStaff,
  deleteStudent,
  getStudentByUidOrEmail,
  listDeveloperStudents,
  listStudentsByPolo,
  listStudentsWithoutPolo,
  promoteStudentBelt,
  updateStudent,
} from '../../services/students';
import {
  isStaffOnlyRole,
  listMonitorsByPolo,
  listProfessorsByPolo,
} from '../../services/users';
import type {
  Attendance,
  BillingSettings,
  Student,
  UserProfile,
  UserRole,
} from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { DirectStudentPaymentModal } from '../../components/payments/PaymentModals';
import { BeltPromotionModal } from '../../components/students/BeltPromotionModal';
import {
  CompactStudentDotLegend,
  CompactStudentMobileRow,
} from '../../components/students/CompactStudentMobileRow';
import {
  ManualAttendanceModal,
  type ManualAttendanceChangedPayload,
} from '../../components/students/ManualAttendanceModal';
import { StudentDetailModal } from '../../components/students/StudentDetailModal';
import { StudentFormModal } from '../../components/students/StudentFormModal';
import { BeltBadge } from '../../components/ui/BeltBadge';
import { EmptyState } from '../../components/ui/EmptyState';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { PaymentStatusBadge, RoleBadge, StudentStatusBadge } from '../../components/ui/StatusBadge';
import { StudentAvatar } from '../../components/ui/StudentAvatar';
import { useToast } from '../../components/ui/Toast';

type QuickFilter =
  | 'todos'
  | 'ativos'
  | 'inativos'
  | 'pagos'
  | 'nao_pagos'
  | 'equipe'
  | 'sem_polo';

export function ProfessorDashboardPage() {
  const { userProfile } = useAuth();
  const { showToast } = useToast();
  const isMonitor = userProfile?.role === 'monitor';
  const canManage = !isMonitor;

  const { polos, selectedPoloId, setSelectedPoloId, selectedPolo, loadingPolos } =
    useScopedPolos(userProfile);

  const [students, setStudents] = useState<Student[]>([]);
  const [unassignedStudents, setUnassignedStudents] = useState<Student[]>([]);
  const [teamMembers, setTeamMembers] = useState<Student[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [pendingCheckInsCount, setPendingCheckInsCount] = useState(0);
  const [todayAttendances, setTodayAttendances] = useState<Attendance[]>([]);
  const [billingSettings, setBillingSettings] = useState<BillingSettings>(
    DEFAULT_BILLING_SETTINGS,
  );

  const today = getTodayDateString();

  const [quickFilter, setQuickFilter] = useState<QuickFilter>('ativos');
  const [searchTerm, setSearchTerm] = useState('');
  const [beltFilter, setBeltFilter] = useState('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [detailStudent, setDetailStudent] = useState<Student | null>(null);
  const [promoteStudent, setPromoteStudent] = useState<Student | null>(null);
  const [payStudent, setPayStudent] = useState<Student | null>(null);
  const [manualAttendanceStudent, setManualAttendanceStudent] = useState<Student | null>(null);

  const buildTeamFallback = (
    member: Pick<UserProfile, 'uid' | 'name' | 'email' | 'role' | 'poloIds' | 'active' | 'photoUrl' | 'paymentStatus' | 'dueDay' | 'billingMode' | 'billingExempt' | 'accessValidUntil' | 'manualAccessOverrideUntil'>,
    poloId: string,
  ): Student => {
    const isExempt = member.role === 'admin' || member.role === 'developer';
    return {
      id: member.uid,
      uid: member.uid,
      memberRole: member.role,
      fullName: member.name,
      email: member.email,
      phone: '',
      birthDate: '',
      emergencyContact: '',
      poloId: member.poloIds[0] ?? poloId,
      professorId: '',
      status: member.active ? 'ativo' : 'inativo',
      approvalStatus: 'aprovado',
      currentBelt: member.role === 'professor' ? 'preta' : 'branca',
      stripes: 0,
      currentBeltDate: today,
      classesSinceLastBelt: 0,
      totalClasses: 0,
      lastCheckInDate: null,
      paymentStatus:
        isExempt || member.billingExempt
          ? 'bolsista'
          : member.paymentStatus ?? 'pendente',
      dueDay: member.dueDay ?? 5,
      billingMode: member.billingMode ?? (isExempt ? 'bolsista' : 'mp_mensal_pix'),
      billingExempt: member.billingExempt ?? isExempt,
      accessValidUntil: member.accessValidUntil ?? null,
      manualAccessOverrideUntil: member.manualAccessOverrideUntil ?? null,
      enrolledAt: today,
      deactivatedAt: null,
      photoUrl: member.photoUrl ?? null,
    };
  };

  const loadStudents = async (poloId: string) => {
    if (!poloId) {
      setStudents([]);
      setUnassignedStudents([]);
      setTeamMembers([]);
      return;
    }
    setLoadingStudents(true);
    try {
      const activePolo = polos.find((p) => p.id === poloId) ?? selectedPolo;
      const [poloList, noPoloList, professorsList, monitorsList, devStudents, selfDoc] =
        await Promise.all([
          listStudentsByPolo(poloId),
          canManage ? listStudentsWithoutPolo().catch(() => []) : Promise.resolve([]),
          listProfessorsByPolo(poloId).catch(() => []),
          listMonitorsByPolo(poloId).catch(() => []),
          canManage ? listDeveloperStudents().catch(() => []) : Promise.resolve([]),
          userProfile
            ? getStudentByUidOrEmail(userProfile.uid, userProfile.email).catch(() => null)
            : Promise.resolve(null),
        ]);

      const profIdSet = new Set(activePolo?.professorIds ?? []);
      (activePolo?.professorSummaries ?? []).forEach((s) => {
        if (s.uid) profIdSet.add(s.uid);
      });
      professorsList.forEach((p) => profIdSet.add(p.uid));

      const isPoloMember = (s: Student) =>
        (s.memberRole === 'developer' || !isStaffOnlyRole(s.memberRole)) &&
        !profIdSet.has(s.id) &&
        !(s.uid && profIdSet.has(s.uid));
      const isUnassignedStudent = (s: Student) =>
        !isStaffOnlyRole(s.memberRole) &&
        !profIdSet.has(s.id) &&
        !(s.uid && profIdSet.has(s.uid));

      setStudents(poloList.filter(isPoloMember));
      setUnassignedStudents(noPoloList.filter(isUnassignedStudent));

      const poloDocByUid = new Map<string, Student>();
      for (const s of poloList) {
        if (s.uid) poloDocByUid.set(s.uid, s);
        poloDocByUid.set(s.id, s);
      }

      const teamMap = new Map<string, Student>();
      const pushTeamMember = (member: Student, roleOverride?: UserRole) => {
        const key = member.uid || member.id;
        if (!key) return;
        teamMap.set(key, {
          ...member,
          memberRole: roleOverride ?? member.memberRole ?? 'aluno',
        });
      };

      const profEntries = await Promise.all(
        professorsList.map(async (prof) => {
          const cached = poloDocByUid.get(prof.uid);
          if (cached) return { prof, doc: cached };
          const remoteDoc = await getStudentByUidOrEmail(prof.uid, prof.email).catch(() => null);
          return { prof, doc: remoteDoc };
        }),
      );
      for (const { prof, doc: profDoc } of profEntries) {
        const mergedProf = profDoc
          ? { ...profDoc, photoUrl: profDoc.photoUrl || prof.photoUrl || null }
          : buildTeamFallback(prof, poloId);
        pushTeamMember(mergedProf, prof.role);
      }

      for (const summary of activePolo?.professorSummaries ?? []) {
        if (!summary.uid || teamMap.has(summary.uid)) continue;
        const summaryDoc =
          poloDocByUid.get(summary.uid) ??
          (await getStudentByUidOrEmail(summary.uid, undefined).catch(() => null));
        pushTeamMember(
          summaryDoc ??
            buildTeamFallback(
              {
                uid: summary.uid,
                name: summary.name,
                email: '',
                role: 'professor',
                poloIds: [poloId],
                active: true,
                photoUrl: null,
              },
              poloId,
            ),
          summaryDoc?.memberRole ?? 'professor',
        );
      }

      for (const mon of monitorsList) {
        const existingMonDoc = poloDocByUid.get(mon.uid);
        const mergedMon = existingMonDoc
          ? { ...existingMonDoc, photoUrl: existingMonDoc.photoUrl || mon.photoUrl || null }
          : buildTeamFallback(mon, poloId);
        pushTeamMember(mergedMon, 'monitor');
      }

      for (const s of poloList) {
        const uidKey = s.uid || s.id;
        if (
          uidKey &&
          !teamMap.has(uidKey) &&
          (s.memberRole === 'professor' || profIdSet.has(uidKey))
        ) {
          pushTeamMember(s, s.memberRole ?? 'professor');
        }
      }

      if (userProfile && !teamMap.has(userProfile.uid)) {
        const ownDoc = selfDoc ?? poloDocByUid.get(userProfile.uid);
        const mergedSelf = ownDoc
          ? { ...ownDoc, photoUrl: ownDoc.photoUrl || userProfile.photoUrl || null }
          : buildTeamFallback(userProfile, poloId);
        pushTeamMember(mergedSelf, userProfile.role);
      }

      if (canManage) {
        for (const dev of devStudents) {
          const devKey = dev.uid || dev.id;
          if (devKey && !teamMap.has(devKey)) {
            pushTeamMember(dev, 'developer');
          }
        }
      }

      setTeamMembers(
        Array.from(teamMap.values()).sort((a, b) =>
          a.fullName.localeCompare(b.fullName, 'pt-BR'),
        ),
      );
    } catch {
      showToast('Erro ao carregar alunos do polo.', 'error');
    } finally {
      setLoadingStudents(false);
    }
  };

  useEffect(() => {
    if (selectedPoloId) {
      loadStudents(selectedPoloId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPoloId, canManage]);

  useEffect(() => {
    const unsubBilling = subscribeBillingSettings((s) => setBillingSettings(s));
    return () => unsubBilling();
  }, []);

  const poloExemptSet = useMemo(
    () => new Set(polos.filter((p) => p.isBillingExempt).map((p) => p.id)),
    [polos],
  );
  const isSelectedPoloExempt = Boolean(selectedPolo?.isBillingExempt);
  const isMemberPoloExempt = (s: Student): boolean =>
    Boolean(isSelectedPoloExempt || (s.poloId && poloExemptSet.has(s.poloId)));

  useEffect(() => {
    if (isSelectedPoloExempt && (quickFilter === 'pagos' || quickFilter === 'nao_pagos')) {
      setQuickFilter('ativos');
    }
  }, [isSelectedPoloExempt, quickFilter]);

  useEffect(() => {
    if (!selectedPoloId) {
      setPendingCheckInsCount(0);
      setTodayAttendances([]);
      return;
    }
    const unsubReq = subscribePoloTodayCheckInRequests(
      selectedPoloId,
      today,
      (list) => setPendingCheckInsCount(list.filter((r) => r.status === 'pendente').length),
      () => setPendingCheckInsCount(0),
    );
    const unsubAtt = subscribeTodayAttendances(
      selectedPoloId,
      today,
      (list) => setTodayAttendances(list),
      () => setTodayAttendances([]),
    );
    return () => {
      unsubReq();
      unsubAtt();
    };
  }, [selectedPoloId, today]);

  const todayAttendanceMap = useMemo(
    () => new Map(todayAttendances.map((a) => [a.studentId, a])),
    [todayAttendances],
  );

  const applyStudentCounters = (updated?: Partial<Student> & { id: string }) => {
    if (!updated) {
      void loadStudents(selectedPoloId);
      return;
    }
    setStudents((prev) =>
      prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)),
    );
    setTeamMembers((prev) =>
      prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)),
    );
    setDetailStudent((prev) =>
      prev && prev.id === updated.id ? { ...prev, ...updated } : prev,
    );
  };

  const counts = useMemo(() => {
    const active = students.filter((s) => s.status === 'ativo');
    const inactive = students.filter((s) => s.status === 'inativo');
    const pendingApprovals = students.filter((s) => s.status === 'pendente_aprovacao');
    const paid = active.filter((s) => s.paymentStatus === 'pago');
    const unpaid = active.filter((s) => s.paymentStatus !== 'pago');
    return {
      all: students.length + unassignedStudents.length,
      ativos: active.length,
      inativos: inactive.length,
      pagos: paid.length,
      nao_pagos: unpaid.length,
      equipe: teamMembers.length,
      sem_polo: unassignedStudents.length,
      pendingApprovals: pendingApprovals.length,
    };
  }, [students, unassignedStudents, teamMembers]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const source =
      quickFilter === 'equipe'
        ? teamMembers
        : quickFilter === 'sem_polo'
          ? unassignedStudents
          : quickFilter === 'todos'
            ? [...unassignedStudents, ...students]
            : students;

    return source.filter((s) => {
      if (quickFilter === 'ativos' && s.status !== 'ativo') return false;
      if (quickFilter === 'inativos' && s.status !== 'inativo') return false;
      if (quickFilter === 'pagos' && (s.status !== 'ativo' || s.paymentStatus !== 'pago')) {
        return false;
      }
      if (
        quickFilter === 'nao_pagos' &&
        (s.status !== 'ativo' || s.paymentStatus === 'pago')
      ) {
        return false;
      }
      if (beltFilter !== 'all' && s.currentBelt !== beltFilter) return false;
      if (
        q &&
        !s.fullName.toLowerCase().includes(q) &&
        !s.phone.toLowerCase().includes(q) &&
        !s.email.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [students, unassignedStudents, teamMembers, quickFilter, beltFilter, searchTerm]);

  const handleFormSubmit = async (values: StudentFormValues) => {
    if (!userProfile) return;
    try {
      if (editingStudent) {
        await updateStudent(editingStudent, values);
        showToast('Aluno atualizado.', 'success');
      } else {
        await createStudentByStaff(values, userProfile.uid, userProfile.name);
        showToast('Aluno cadastrado no polo!', 'success');
      }
      await loadStudents(selectedPoloId);
    } catch {
      showToast('Erro ao salvar aluno.', 'error');
    }
  };

  const handlePromote = async (values: BeltPromotionValues) => {
    if (!promoteStudent || !userProfile) return;
    try {
      await promoteStudentBelt(promoteStudent, values, userProfile.uid, userProfile.name);
      showToast('Graduação registrada!', 'success');
      await loadStudents(selectedPoloId);
    } catch {
      showToast('Erro ao graduar aluno.', 'error');
    }
  };

  const handleDirectPayment = async (values: SinglePaymentValues) => {
    if (!payStudent) return;
    try {
      await createOrUpdateDirectPayment({
        student: payStudent,
        referenceMonth: values.referenceMonth,
        amount: values.amount,
        status: values.status,
        method: values.method,
      });
      showToast('Pagamento atualizado!', 'success');
      await loadStudents(selectedPoloId);
    } catch {
      showToast('Erro ao atualizar pagamento.', 'error');
    }
  };

  const handleDelete = async (student: Student) => {
    if (
      !window.confirm(
        `Excluir PERMANENTEMENTE "${student.fullName}" (${student.email || 'sem e-mail'}) e todos os seus dados (presenças, graduações, pagamentos, conta e e-mail)? Esta ação não pode ser desfeita.`,
      )
    ) {
      return;
    }
    try {
      const res = await deleteStudent(student);
      showToast(
        res.authDeleted
          ? 'Aluno, conta e e-mail excluídos permanentemente!'
          : 'Aluno excluído do banco de dados.',
        'success',
      );
      await loadStudents(selectedPoloId);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      showToast(msg || 'Erro ao excluir aluno.', 'error');
    }
  };

  return (
    <AppShell
      title={selectedPolo ? `Polo: ${selectedPolo.name}` : 'Painel do Polo'}
      subtitle={
        isMonitor
          ? 'Visão auxiliar do monitor — presença e acompanhamento de alunos'
          : isSelectedPoloExempt
            ? 'Acompanhe ativos, inativos, presenças e graduações do seu polo'
            : 'Acompanhe ativos, inativos, mensalidades e graduações do seu polo'
      }
      polos={polos}
      selectedPoloId={selectedPoloId}
      onSelectPolo={setSelectedPoloId}
      actions={
        <div className="flex flex-wrap gap-2">
          <Link
            to="/professor/qrcode"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2 text-sm font-bold text-white hover:bg-slate-800"
          >
            <QrCode className="h-4 w-4" />
            QR Code Hoje
          </Link>
          {canManage && selectedPoloId ? (
            <button
              type="button"
              onClick={() => {
                setEditingStudent(null);
                setFormOpen(true);
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C]"
            >
              <Plus className="h-4 w-4" />
              Novo Aluno
            </button>
          ) : null}
        </div>
      }
    >
      {loadingPolos ? (
        <CardSkeleton rows={4} />
      ) : !selectedPolo ? (
        <EmptyState
          icon={Users}
          title="Nenhum polo vinculado"
          description="Solicite ao administrador a vinculação da sua conta a pelo menos um polo da rede."
        />
      ) : (
        <div className="space-y-5">
          {/* Alerta de check-ins aguardando aprovação hoje */}
          {pendingCheckInsCount > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-950">
              <div className="flex items-center gap-2.5">
                <Clock className="h-5 w-5 text-blue-700" />
                <span>
                  <strong className="tabular-nums">{pendingCheckInsCount}</strong>{' '}
                  {pendingCheckInsCount === 1
                    ? 'aluno solicitou check-in na aula de hoje.'
                    : 'alunos solicitaram check-in na aula de hoje.'}
                </span>
              </div>
              <Link
                to="/professor/qrcode"
                className="inline-flex items-center gap-1 font-bold text-blue-900 underline"
              >
                Aprovar presenças <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : null}

          {/* Alerta de pré-cadastros pendentes */}
          {canManage && counts.pendingApprovals > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <div className="flex items-center gap-2.5">
                <UserCheck className="h-5 w-5 text-amber-700" />
                <span>
                  <strong className="tabular-nums">{counts.pendingApprovals}</strong>{' '}
                  {counts.pendingApprovals === 1
                    ? 'aluno aguarda sua aprovação.'
                    : 'alunos aguardam sua aprovação.'}
                </span>
              </div>
              <Link
                to="/professor/aprovacoes"
                className="inline-flex items-center gap-1 font-bold text-amber-900 underline"
              >
                Aprovar em 1 toque <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : null}

          {/* Alerta de alunos sem polo */}
          {canManage && counts.sem_polo > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700" />
                <span>
                  <strong>Atenção:</strong>{' '}
                  <strong className="tabular-nums">{counts.sem_polo}</strong>{' '}
                  {counts.sem_polo === 1
                    ? 'aluno está sem polo vinculado.'
                    : 'alunos estão sem polo vinculado.'}
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setQuickFilter(quickFilter === 'sem_polo' ? 'ativos' : 'sem_polo')
                }
                className="min-h-9 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
              >
                {quickFilter === 'sem_polo' ? 'Voltar aos Ativos' : 'Ver Sem Polo'}
              </button>
            </div>
          ) : null}

          {/* Contadores e Filtros Rápidos */}
          <div
            className={`grid grid-cols-2 gap-2.5 sm:grid-cols-3 ${
              isSelectedPoloExempt ? 'lg:grid-cols-5' : 'lg:grid-cols-7'
            }`}
          >
            {(
              [
                { key: 'ativos', label: 'Ativos', count: counts.ativos },
                { key: 'inativos', label: 'Inativos', count: counts.inativos },
                ...(!isSelectedPoloExempt
                  ? ([
                      { key: 'pagos', label: 'Pagaram', count: counts.pagos },
                      { key: 'nao_pagos', label: 'Não Pagaram', count: counts.nao_pagos },
                    ] as const)
                  : []),
                { key: 'equipe', label: 'Equipe', count: counts.equipe },
                ...(canManage
                  ? ([{ key: 'sem_polo', label: 'Sem Polo', count: counts.sem_polo }] as const)
                  : []),
                { key: 'todos', label: 'Todos', count: counts.all },
              ] as const
            ).map((pill) => {
              const active = quickFilter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setQuickFilter(pill.key)}
                  className={`flex min-h-14 flex-col items-start justify-center rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                    active
                      ? 'border-[#C81E1E] bg-[#C81E1E] text-white'
                      : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`text-[11px] font-semibold uppercase ${
                      active ? 'text-red-100' : 'text-slate-500'
                    }`}
                  >
                    {pill.label}
                  </span>
                  <span className="tabular-nums text-xl font-extrabold">{pill.count}</span>
                </button>
              );
            })}
          </div>

          {/* Busca + Filtro por Faixa */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="relative sm:col-span-2">
              <Search className="pointer-events-none absolute top-3.5 left-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar aluno por nome, telefone ou e-mail..."
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900"
              />
            </div>

            <select
              value={beltFilter}
              onChange={(e) => setBeltFilter(e.target.value)}
              className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-800"
            >
              <option value="all">Todas as Faixas</option>
              {BELT_OPTIONS.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>

          {/* Lista */}
          {loadingStudents ? (
            <CardSkeleton rows={5} />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={Users}
              title="Nenhum aluno neste filtro"
              description="Altere os filtros acima ou cadastre um novo aluno no polo."
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
              {!isSelectedPoloExempt && filtered.some((s) => !isMemberPoloExempt(s)) ? (
                <CompactStudentDotLegend />
              ) : null}
              <ul className="divide-y divide-slate-100 md:hidden">
                {filtered.map((s) => {
                  const missingPolo =
                    !s.poloId && (!s.memberRole || s.memberRole === 'aluno');
                  const isPresentToday =
                    todayAttendanceMap.has(s.id) || s.lastCheckInDate === today;
                  const canLaunchAttendance =
                    s.status === 'ativo' &&
                    canStaffManageStudentAttendance(userProfile, s, {
                      targetRole: s.memberRole ?? 'aluno',
                      fallbackPoloIds: selectedPoloId ? [selectedPoloId] : [],
                    });
                  return (
                    <CompactStudentMobileRow
                      key={s.id}
                      student={s}
                      billingSettings={billingSettings}
                      isPresentToday={isPresentToday}
                      showRoleBadge={quickFilter === 'equipe'}
                      hidePaymentStatus={isMemberPoloExempt(s)}
                      canLaunchAttendance={canLaunchAttendance}
                      onLaunchAttendance={() => setManualAttendanceStudent(s)}
                      onOpenDetail={() => setDetailStudent(s)}
                      primaryCustomAction={
                        canManage && missingPolo
                          ? {
                              label: 'Vincular',
                              onClick: () => {
                                setEditingStudent(s);
                                setFormOpen(true);
                              },
                              className:
                                'min-h-9 rounded-lg bg-amber-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-amber-700',
                            }
                          : null
                      }
                    />
                  );
                })}
              </ul>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                    <tr>
                      <th className="px-5 py-3">Aluno</th>
                      <th className="px-4 py-3">Graduação</th>
                      <th className="px-4 py-3">Frequência</th>
                      <th className="px-4 py-3">Status</th>
                      {!isSelectedPoloExempt ? (
                        <th className="px-4 py-3">Mensalidade</th>
                      ) : null}
                      <th className="px-5 py-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map((s) => {
                      const missingPolo = !s.poloId && (!s.memberRole || s.memberRole === 'aluno');
                      const isPresentToday =
                        todayAttendanceMap.has(s.id) || s.lastCheckInDate === today;
                      const canLaunchAttendance =
                        s.status === 'ativo' &&
                        canStaffManageStudentAttendance(userProfile, s, {
                          targetRole: s.memberRole ?? 'aluno',
                          fallbackPoloIds: selectedPoloId ? [selectedPoloId] : [],
                        });
                      return (
                        <tr
                          key={s.id}
                          className={
                            missingPolo ? 'bg-amber-50/40 hover:bg-amber-50/80' : 'hover:bg-slate-50/70'
                          }
                        >
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-3">
                              <StudentAvatar
                                name={s.fullName}
                                photoUrl={s.photoUrl}
                                size="md"
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setDetailStudent(s)}
                                    className="text-left font-bold text-slate-900 hover:text-[#C81E1E]"
                                  >
                                    {s.fullName}
                                  </button>
                                  {s.memberRole && s.memberRole !== 'aluno' ? (
                                    <RoleBadge role={s.memberRole} />
                                  ) : null}
                                </div>
                                <p className="text-xs text-slate-500">{s.phone || s.email}</p>
                                {missingPolo ? (
                                  <span className="mt-1 inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                                    <AlertTriangle className="h-3 w-3" />
                                    Atenção: Sem polo
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            <BeltBadge belt={s.currentBelt} stripes={s.stripes} compact />
                            <p className="tabular-nums mt-1 text-[11px] text-slate-500">
                              Desde {formatDateBR(s.currentBeltDate)}
                            </p>
                            {(() => {
                              const cat = calculateBjjCategory({
                                birthDate: s.birthDate,
                                weightKg: s.weightKg,
                                belt: s.currentBelt,
                                gender: s.gender,
                              });
                              return cat.status === 'complete' && cat.compactLabel ? (
                                <p className="mt-0.5 text-[11px] font-semibold text-slate-700">
                                  {cat.compactLabel}
                                </p>
                              ) : null;
                            })()}
                          </td>
                          <td className="tabular-nums px-4 py-3.5 text-xs text-slate-700">
                            <div>
                              <span className="font-bold text-slate-900">
                                {s.classesSinceLastBelt}
                              </span>{' '}
                              na faixa • {s.totalClasses} total
                            </div>
                            {isPresentToday ? (
                              <span className="mt-1 inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                                <CheckCircle2 className="h-3 w-3" />
                                Presente hoje
                              </span>
                            ) : null}
                          </td>
                          <td className="px-4 py-3.5">
                            <StudentStatusBadge status={s.status} />
                          </td>
                          {!isSelectedPoloExempt ? (
                            <td className="px-4 py-3.5">
                              {isMemberPoloExempt(s) ? (
                                <span className="text-xs font-medium text-slate-400">
                                  Polo gratuito
                                </span>
                              ) : (
                                <PaymentStatusBadge status={s.paymentStatus} />
                              )}
                            </td>
                          ) : null}
                          <td className="px-5 py-3.5 text-right">
                            <div className="flex justify-end gap-2">
                              {canManage && missingPolo ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingStudent(s);
                                    setFormOpen(true);
                                  }}
                                  className="min-h-9 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700"
                                >
                                  Vincular Polo
                                </button>
                              ) : null}
                              {canLaunchAttendance ? (
                                <button
                                  type="button"
                                  onClick={() => setManualAttendanceStudent(s)}
                                  className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-bold ${
                                    isPresentToday
                                      ? 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                      : 'bg-emerald-600 text-white hover:bg-emerald-700'
                                  }`}
                                >
                                  {isPresentToday ? 'Presença' : '+ Presença'}
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => setDetailStudent(s)}
                                className="min-h-9 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                Ver Ficha
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      <StudentFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        student={editingStudent}
        polos={polos}
        defaultPoloId={selectedPoloId}
        onSubmitValues={handleFormSubmit}
      />

      {(() => {
        const detailTargetRole = detailStudent?.memberRole ?? 'aluno';
        const isDetailSelf = Boolean(
          detailStudent &&
            userProfile &&
            (detailStudent.uid === userProfile.uid || detailStudent.id === userProfile.uid),
        );
        const isDevTarget = detailTargetRole === 'developer';
        const canManageDetailTarget =
          userProfile?.role === 'developer'
            ? true
            : userProfile?.role === 'admin'
              ? !isDevTarget
              : canManage &&
                (detailTargetRole === 'aluno' ||
                  detailTargetRole === 'monitor' ||
                  isDetailSelf);
        const canPromoteDetailTarget =
          userProfile?.role === 'developer' || userProfile?.role === 'admin'
            ? true
            : canManage &&
              (detailTargetRole === 'aluno' ||
                detailTargetRole === 'monitor' ||
                isDetailSelf ||
                isDevTarget);

        return (
          <StudentDetailModal
            open={Boolean(detailStudent)}
            onClose={() => setDetailStudent(null)}
            student={detailStudent}
            polos={polos}
            defaultPoloId={selectedPoloId}
            isPoloExempt={
              detailStudent ? isMemberPoloExempt(detailStudent) : isSelectedPoloExempt
            }
            memberRole={detailStudent?.memberRole ?? null}
            poloName={detailStudent?.poloId ? selectedPolo?.name ?? '' : 'Sem polo vinculado'}
            canManage={canManageDetailTarget}
            canManageFinance={
              userProfile?.role === 'admin' || userProfile?.role === 'developer'
            }
            canManageAttendance={canStaffManageStudentAttendance(userProfile, detailStudent, {
              targetRole: detailTargetRole,
              fallbackPoloIds: selectedPoloId ? [selectedPoloId] : [],
            })}
            onAttendanceChanged={applyStudentCounters}
            onEdit={
              canManageDetailTarget
                ? (s) => {
                    setEditingStudent(s);
                    setFormOpen(true);
                  }
                : undefined
            }
            onPromote={canPromoteDetailTarget ? (s) => setPromoteStudent(s) : undefined}
            onQuickPay={
              userProfile?.role === 'admin' || userProfile?.role === 'developer'
                ? (s) => setPayStudent(s)
                : undefined
            }
            onDelete={canManageDetailTarget && !isDetailSelf ? handleDelete : undefined}
          />
        );
      })()}

      <BeltPromotionModal
        open={Boolean(promoteStudent)}
        onClose={() => setPromoteStudent(null)}
        student={promoteStudent}
        onPromote={handlePromote}
      />

      <DirectStudentPaymentModal
        open={Boolean(payStudent)}
        onClose={() => setPayStudent(null)}
        student={payStudent}
        onConfirm={handleDirectPayment}
      />

      <ManualAttendanceModal
        open={Boolean(manualAttendanceStudent)}
        onClose={() => setManualAttendanceStudent(null)}
        student={manualAttendanceStudent}
        polos={polos}
        defaultPoloId={selectedPoloId}
        targetRole={manualAttendanceStudent?.memberRole ?? null}
        poloName={selectedPolo?.name}
        onChanged={(res: ManualAttendanceChangedPayload) => {
          applyStudentCounters({
            id: res.studentId,
            totalClasses: res.totalClasses,
            classesSinceLastBelt: res.classesSinceLastBelt,
            lastCheckInDate: res.lastCheckInDate,
          });
        }}
      />
    </AppShell>
  );
}
