import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, Plus, Search, ShieldCheck, UserCheck, Users } from 'lucide-react';
import { BELT_OPTIONS } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import { calculateBjjCategory } from '../../lib/bjjCategory';
import { formatDateBR, getTodayDateString } from '../../lib/dates';
import type { BeltPromotionValues, StudentFormValues } from '../../schemas/student';
import type { SinglePaymentValues } from '../../schemas/payment';
import { createOrUpdateDirectPayment } from '../../services/payments';
import { DEFAULT_BILLING_SETTINGS, subscribeBillingSettings } from '../../services/billing';
import { listPolos } from '../../services/polos';
import {
  approveStudent,
  createStudentByStaff,
  deleteStudent,
  listAllStudents,
  promoteStudentBelt,
  restoreMemberProfileFromHistory,
  updateStudent,
} from '../../services/students';
import { isStaffOnlyRole, listAllUsers } from '../../services/users';
import type { BillingSettings, Polo, Student, UserProfile } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { DirectStudentPaymentModal } from '../../components/payments/PaymentModals';
import { BeltPromotionModal } from '../../components/students/BeltPromotionModal';
import {
  CompactStudentDotLegend,
  CompactStudentMobileRow,
} from '../../components/students/CompactStudentMobileRow';
import { ManualAttendanceModal } from '../../components/students/ManualAttendanceModal';
import { StudentDetailModal } from '../../components/students/StudentDetailModal';
import { StudentFormModal } from '../../components/students/StudentFormModal';
import { BeltBadge } from '../../components/ui/BeltBadge';
import { EmptyState } from '../../components/ui/EmptyState';
import { HubTabs } from '../../components/ui/HubTabs';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { PaymentStatusBadge, StudentStatusBadge } from '../../components/ui/StatusBadge';
import { StudentAvatar } from '../../components/ui/StudentAvatar';
import { useToast } from '../../components/ui/Toast';
import { ProfessorApprovalsPage } from '../professor/ProfessorApprovalsPage';
import { AdminProfessorsPage } from './AdminProfessorsPage';

type StudentsHubTab = 'alunos' | 'aprovacoes' | 'equipe';

export function AdminStudentsPage() {
  const { userProfile } = useAuth();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const activeTab: StudentsHubTab =
    rawTab === 'aprovacoes' ? 'aprovacoes' : rawTab === 'equipe' ? 'equipe' : 'alunos';

  const [students, setStudents] = useState<Student[]>([]);
  const [polos, setPolos] = useState<Polo[]>([]);
  const [professors, setProfessors] = useState<UserProfile[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [billingSettings, setBillingSettings] = useState<BillingSettings>(
    DEFAULT_BILLING_SETTINGS,
  );
  const [loading, setLoading] = useState(true);
  const [restoringHistory, setRestoringHistory] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [poloFilter, setPoloFilter] = useState('all');
  const [professorFilter, setProfessorFilter] = useState('all');
  const [beltFilter, setBeltFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [visibleLimit, setVisibleLimit] = useState(60);
  const needsStudentsReloadRef = useRef(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [detailStudent, setDetailStudent] = useState<Student | null>(null);
  const [promoteStudent, setPromoteStudent] = useState<Student | null>(null);
  const [payStudent, setPayStudent] = useState<Student | null>(null);
  const [manualAttendanceStudent, setManualAttendanceStudent] = useState<Student | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [studentDocs, p, usersList] = await Promise.all([
        listAllStudents(),
        listPolos(),
        listAllUsers(),
      ]);

      const profs = usersList.filter((u) => u.role === 'professor');
      const admins = usersList.filter((u) => u.role === 'admin');
      const devs = usersList.filter((u) => u.role === 'developer');

      const userByUid = new Map(usersList.map((u) => [u.uid, u]));
      const userByEmail = new Map(
        usersList
          .filter((u) => Boolean(u.email))
          .map((u) => [u.email.toLowerCase(), u]),
      );

      const teachableUsers = [...profs, ...admins].sort((a, b) =>
        a.name.localeCompare(b.name, 'pt-BR'),
      );
      const staffOnlyUidSet = new Set([...profs, ...admins, ...devs].map((u) => u.uid));
      const nonStaffStudentDocs = studentDocs
        .filter(
          (s) =>
            !isStaffOnlyRole(s.memberRole) &&
            !staffOnlyUidSet.has(s.id) &&
            !(s.uid && staffOnlyUidSet.has(s.uid)),
        )
        .map((s) => {
          const matchedUser =
            (s.uid ? userByUid.get(s.uid) : undefined) ??
            userByUid.get(s.id) ??
            (s.email ? userByEmail.get(s.email.toLowerCase()) : undefined);
          return {
            ...s,
            photoUrl: s.photoUrl || matchedUser?.photoUrl || null,
          };
        });

      // Contas com pré-cadastro incompleto (que saíram antes de concluir o /onboarding)
      // não possuem ficha em `students` e não devem poluir a lista de alunos.
      const merged = [...nonStaffStudentDocs].sort((a, b) =>
        a.fullName.localeCompare(b.fullName, 'pt-BR'),
      );

      setStudents(merged);
      setPolos(p);
      setProfessors(teachableUsers);
      setAllUsers(usersList);
    } catch {
      showToast('Erro ao carregar alunos da rede.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const unsubBilling = subscribeBillingSettings((s) => setBillingSettings(s));
    return () => unsubBilling();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const today = getTodayDateString();

  const poloMap = useMemo(() => new Map(polos.map((p) => [p.id, p.name])), [polos]);
  const poloObjMap = useMemo(() => new Map(polos.map((p) => [p.id, p])), [polos]);
  const profMap = useMemo(() => new Map(professors.map((p) => [p.uid, p.name])), [professors]);

  const hasValidPolo = (s: Student) => Boolean(s.poloId && poloMap.has(s.poloId));
  const isStudentPoloExempt = (s: Student) =>
    Boolean(s.poloId && poloObjMap.get(s.poloId)?.isBillingExempt);
  const selectedFilterPoloExempt = Boolean(
    poloFilter !== 'all' &&
      poloFilter !== 'sem_polo' &&
      poloObjMap.get(poloFilter)?.isBillingExempt,
  );

  useEffect(() => {
    if (selectedFilterPoloExempt && paymentFilter !== 'all') {
      setPaymentFilter('all');
    }
  }, [selectedFilterPoloExempt, paymentFilter]);

  const withoutPoloCount = useMemo(
    () => students.filter((s) => !hasValidPolo(s)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [students, poloMap],
  );

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return students.filter((s) => {
      if (q && !s.fullName.toLowerCase().includes(q) && !s.email.toLowerCase().includes(q)) {
        return false;
      }
      if (poloFilter === 'sem_polo') {
        if (hasValidPolo(s)) return false;
      } else if (poloFilter !== 'all' && s.poloId !== poloFilter) {
        return false;
      }
      if (professorFilter !== 'all' && s.professorId !== professorFilter) return false;
      if (beltFilter !== 'all' && s.currentBelt !== beltFilter) return false;
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (paymentFilter !== 'all' && s.paymentStatus !== paymentFilter) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students, searchTerm, poloFilter, professorFilter, beltFilter, statusFilter, paymentFilter, poloMap]);

  useEffect(() => {
    setVisibleLimit(60);
  }, [searchTerm, poloFilter, professorFilter, beltFilter, statusFilter, paymentFilter]);

  const visibleStudents = useMemo(
    () => filtered.slice(0, visibleLimit),
    [filtered, visibleLimit],
  );

  const showPaymentColumns =
    !selectedFilterPoloExempt && filtered.some((s) => !isStudentPoloExempt(s));

  const handleFormSubmit = async (values: StudentFormValues) => {
    if (!userProfile) return;
    try {
      if (editingStudent) {
        await updateStudent(editingStudent, values);
        showToast('Aluno atualizado.', 'success');
      } else {
        await createStudentByStaff(values, userProfile.uid, userProfile.name);
        showToast('Aluno cadastrado com sucesso.', 'success');
      }
      await loadData();
    } catch {
      showToast('Erro ao salvar dados do aluno.', 'error');
    }
  };

  const handlePromote = async (values: BeltPromotionValues) => {
    if (!promoteStudent || !userProfile) return;
    try {
      await promoteStudentBelt(promoteStudent, values, userProfile.uid, userProfile.name);
      showToast('Graduação registrada com sucesso.', 'success');
      await loadData();
    } catch {
      showToast('Erro ao registrar graduação.', 'error');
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
      showToast('Lançamento financeiro atualizado.', 'success');
      await loadData();
    } catch {
      showToast('Erro ao atualizar pagamento.', 'error');
    }
  };

  const handleDelete = async (student: Student) => {
    if (
      !window.confirm(
        `Excluir PERMANENTEMENTE o aluno "${student.fullName}" (${student.email || 'sem e-mail'}) e todos os seus registros (presenças, graduações, pagamentos, conta e e-mail)? Esta ação não pode ser desfeita.`,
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
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      showToast(msg || 'Erro ao excluir aluno.', 'error');
    }
  };

  const handleApprove = async (student: Student) => {
    try {
      await approveStudent(student);
      showToast(`${student.fullName} aprovado e ativado!`, 'success');
      await loadData();
    } catch {
      showToast('Erro ao aprovar aluno.', 'error');
    }
  };

  const handleRestoreHistory = async (student: Student) => {
    const matchedUser =
      allUsers.find((u) => u.uid === student.uid || u.uid === student.id) ??
      allUsers.find(
        (u) => u.email.trim().toLowerCase() === student.email.trim().toLowerCase(),
      );

    const targetUser: UserProfile = matchedUser ?? {
      uid: student.uid ?? student.id,
      name: student.fullName,
      email: student.email,
      role: student.memberRole ?? 'aluno',
      poloIds: student.poloId ? [student.poloId] : [],
      active: student.status === 'ativo',
      photoUrl: student.photoUrl ?? null,
    };

    setRestoringHistory(true);
    try {
      const result = await restoreMemberProfileFromHistory({
        targetUser,
        existingStudent: student,
      });
      await loadData();

      if (result.recoveredItems.length > 0) {
        showToast(
          `Restaurado do Firestore: ${result.recoveredItems.join(', ')}.`,
          'success',
        );
      } else {
        showToast(
          'Varredura concluída: nenhum dado anterior extra foi encontrado no Firestore.',
          'info',
        );
      }

      if (result.missingFields.length > 0) {
        setDetailStudent(null);
        setEditingStudent(result.student);
        setFormOpen(true);
        showToast(
          `Complete na ficha: ${result.missingFields.join(', ')}.`,
          'info',
        );
      } else {
        setDetailStudent(result.student);
      }
    } catch {
      showToast('Erro ao restaurar histórico no Firestore.', 'error');
    } finally {
      setRestoringHistory(false);
    }
  };

  const pendingApprovalsCount = useMemo(
    () => students.filter((s) => s.status === 'pendente_aprovacao').length,
    [students],
  );

  const handleTabChange = (nextTab: StudentsHubTab) => {
    if (nextTab === 'alunos' && activeTab !== 'alunos' && needsStudentsReloadRef.current) {
      needsStudentsReloadRef.current = false;
      void loadData();
    }
    setSearchParams(nextTab === 'alunos' ? {} : { tab: nextTab }, { replace: true });
  };

  return (
    <AppShell
      title="Alunos & Equipe"
      subtitle={
        activeTab === 'aprovacoes'
          ? 'Pré-cadastros de alunos aguardando aprovação na rede'
          : activeTab === 'equipe'
            ? 'Desenvolvedor, administradores, professores e monitores'
            : `${filtered.length} exibidos de ${students.length} cadastros totais`
      }
      actions={
        activeTab === 'alunos' ? (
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
        ) : undefined
      }
    >
      <HubTabs
        tabs={[
          { id: 'alunos', label: 'Todos os Alunos', icon: Users },
          {
            id: 'aprovacoes',
            label: 'Aprovações',
            icon: UserCheck,
            badge: pendingApprovalsCount,
          },
          { id: 'equipe', label: 'Equipe & Cargos', icon: ShieldCheck },
        ]}
        activeTab={activeTab}
        onChange={handleTabChange}
      />

      {activeTab === 'aprovacoes' ? (
        <ProfessorApprovalsPage
          embedded
          onChanged={() => {
            needsStudentsReloadRef.current = true;
            void loadData();
          }}
        />
      ) : activeTab === 'equipe' ? (
        <AdminProfessorsPage embedded />
      ) : (
        <>
      {/* Alerta de alunos sem polo */}
      {withoutPoloCount > 0 ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700" />
            <span>
              <strong>Atenção:</strong>{' '}
              <strong className="tabular-nums">{withoutPoloCount}</strong>{' '}
              {withoutPoloCount === 1
                ? 'aluno está sem polo vinculado.'
                : 'alunos estão sem polo vinculado.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setPoloFilter(poloFilter === 'sem_polo' ? 'all' : 'sem_polo')}
            className="min-h-9 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
          >
            {poloFilter === 'sem_polo' ? 'Mostrar Todos' : 'Filtrar Sem Polo'}
          </button>
        </div>
      ) : null}

      {/* Filtros */}
      <div className="mb-5 grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute top-3.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar nome ou e-mail..."
            className="min-h-11 w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-sm text-slate-900"
          />
        </div>

        <select
          value={poloFilter}
          onChange={(e) => setPoloFilter(e.target.value)}
          className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-800"
        >
          <option value="all">Todos os Polos</option>
          <option value="sem_polo">⚠ Sem Polo ({withoutPoloCount})</option>
          {polos.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <select
          value={professorFilter}
          onChange={(e) => setProfessorFilter(e.target.value)}
          className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-800"
        >
          <option value="all">Todos Professores</option>
          {professors.map((prof) => (
            <option key={prof.uid} value={prof.uid}>
              {prof.name}
            </option>
          ))}
        </select>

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

        <div className="grid grid-cols-2 gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-11 rounded-xl border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-800"
          >
            <option value="all">Status: Todos</option>
            <option value="ativo">Ativos</option>
            <option value="inativo">Inativos</option>
            <option value="pendente_aprovacao">Pendentes</option>
          </select>

          {!selectedFilterPoloExempt ? (
            <select
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
              className="min-h-11 rounded-xl border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-800"
            >
              <option value="all">Pgto: Todos</option>
              <option value="pago">Pago</option>
              <option value="pendente">Pendente</option>
              <option value="atrasado">Atrasado</option>
              <option value="bolsista">Bolsista</option>
            </select>
          ) : null}
        </div>
      </div>

      {loading ? (
        <CardSkeleton rows={5} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Users}
          title="Nenhum aluno encontrado"
          description="Ajuste os filtros de busca ou cadastre um novo aluno na rede."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
          {showPaymentColumns ? <CompactStudentDotLegend /> : null}
          <ul className="divide-y divide-slate-100 md:hidden">
            {visibleStudents.map((s) => {
              const missingPolo = !hasValidPolo(s);
              const isPresentToday = s.lastCheckInDate === today;
              const canLaunchAttendance = hasValidPolo(s) && s.status === 'ativo';
              return (
                <CompactStudentMobileRow
                  key={s.id}
                  student={s}
                  billingSettings={billingSettings}
                  isPresentToday={isPresentToday}
                  hidePaymentStatus={isStudentPoloExempt(s)}
                  canLaunchAttendance={canLaunchAttendance}
                  onLaunchAttendance={() => setManualAttendanceStudent(s)}
                  onOpenDetail={() => setDetailStudent(s)}
                  primaryCustomAction={
                    s.status === 'pendente_aprovacao'
                      ? {
                          label: 'Aprovar',
                          onClick: () => handleApprove(s),
                        }
                      : missingPolo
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
                  <th className="px-4 py-3">Polo / Professor</th>
                  <th className="px-4 py-3">Graduação</th>
                  <th className="px-4 py-3">Status</th>
                  {showPaymentColumns ? <th className="px-4 py-3">Financeiro</th> : null}
                  <th className="px-5 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleStudents.map((s) => {
                  const missingPolo = !hasValidPolo(s);
                  return (
                    <tr
                      key={s.id}
                      className={missingPolo ? 'bg-amber-50/40 hover:bg-amber-50/80' : 'hover:bg-slate-50/70'}
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <StudentAvatar name={s.fullName} photoUrl={s.photoUrl} size="md" />
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => setDetailStudent(s)}
                              className="text-left font-bold text-slate-900 hover:text-[#C81E1E]"
                            >
                              {s.fullName}
                            </button>
                            <p className="text-xs text-slate-500">{s.phone || s.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        {missingPolo ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            Atenção: Sem polo
                          </span>
                        ) : (
                          <>
                            <p className="font-medium text-slate-800">
                              {poloMap.get(s.poloId)}
                            </p>
                            <p className="text-xs text-slate-500">
                              {profMap.get(s.professorId) ?? 'Professor'}
                            </p>
                          </>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <BeltBadge belt={s.currentBelt} stripes={s.stripes} compact />
                        <p className="tabular-nums mt-1 text-[11px] text-slate-500">
                          Desde {formatDateBR(s.currentBeltDate)} • {s.totalClasses} aulas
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
                      <td className="px-4 py-3.5">
                        <StudentStatusBadge status={s.status} />
                      </td>
                      {showPaymentColumns ? (
                        <td className="px-4 py-3.5">
                          {isStudentPoloExempt(s) ? (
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
                          {missingPolo ? (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingStudent(s);
                                setFormOpen(true);
                              }}
                              className="min-h-8 rounded-lg bg-amber-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-amber-700"
                            >
                              Vincular Polo
                            </button>
                          ) : null}
                          {s.status === 'pendente_aprovacao' ? (
                            <button
                              type="button"
                              onClick={() => handleApprove(s)}
                              className="min-h-8 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700"
                            >
                              Aprovar
                            </button>
                          ) : null}
                          {hasValidPolo(s) && s.status === 'ativo' ? (
                            <button
                              type="button"
                              onClick={() => setManualAttendanceStudent(s)}
                              className="min-h-8 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700"
                            >
                              + Presença
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => setDetailStudent(s)}
                            className="min-h-8 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            Ficha
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filtered.length > visibleLimit ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-600">
              <span>
                Mostrando <strong className="tabular-nums">{visibleStudents.length}</strong> de{' '}
                <strong className="tabular-nums">{filtered.length}</strong> alunos
              </span>
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + 60)}
                className="min-h-9 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
              >
                Mostrar mais alunos ({filtered.length - visibleLimit} restantes)
              </button>
            </div>
          ) : null}
        </div>
      )}

      <StudentFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        student={editingStudent}
        polos={polos}
        onSubmitValues={handleFormSubmit}
      />

      <StudentDetailModal
        open={Boolean(detailStudent)}
        onClose={() => setDetailStudent(null)}
        student={detailStudent}
        polos={polos}
        isPoloExempt={detailStudent ? isStudentPoloExempt(detailStudent) : false}
        poloName={
          detailStudent && hasValidPolo(detailStudent)
            ? poloMap.get(detailStudent.poloId) ?? 'Polo'
            : 'Sem polo vinculado'
        }
        canManage
        canManageFinance
        canManageAttendance={Boolean(detailStudent && hasValidPolo(detailStudent))}
        onAttendanceChanged={() => {
          void loadData();
        }}
        onEdit={(s) => {
          setEditingStudent(s);
          setFormOpen(true);
        }}
        onPromote={(s) => setPromoteStudent(s)}
        onQuickPay={(s) => setPayStudent(s)}
        onRestoreHistory={handleRestoreHistory}
        restoringHistory={restoringHistory}
        onDelete={handleDelete}
      />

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
        poloName={
          manualAttendanceStudent && hasValidPolo(manualAttendanceStudent)
            ? poloMap.get(manualAttendanceStudent.poloId) ?? 'Polo'
            : undefined
        }
        onChanged={() => {
          void loadData();
        }}
      />
        </>
      )}
    </AppShell>
  );
}
