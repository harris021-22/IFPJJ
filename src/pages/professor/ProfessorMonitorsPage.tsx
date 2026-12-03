import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  FileText,
  Plus,
  Search,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useScopedPolos } from '../../hooks/useScopedPolos';
import { canStaffManageStudentAttendance } from '../../lib/attendance';
import { getTodayDateString } from '../../lib/dates';
import { listStudentsByPolo } from '../../services/students';
import {
  createMonitorAccountForPolo,
  demoteMonitorToAluno,
  isStaffOnlyRole,
  listMonitorsByPolo,
  promoteStudentToMonitor,
  toggleUserActive,
} from '../../services/users';
import type { Student, UserProfile } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { ManualAttendanceModal } from '../../components/students/ManualAttendanceModal';
import { StudentDetailModal } from '../../components/students/StudentDetailModal';
import { BeltBadge } from '../../components/ui/BeltBadge';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { StudentAvatar } from '../../components/ui/StudentAvatar';
import { useToast } from '../../components/ui/Toast';

const monitorFormSchema = z.object({
  name: z.string().trim().min(3, 'Nome deve ter pelo menos 3 caracteres.'),
  email: z.string().trim().email('Informe um e-mail válido.'),
  password: z.string().min(6, 'A senha inicial deve ter pelo menos 6 caracteres.'),
});

type MonitorFormValues = z.infer<typeof monitorFormSchema>;

export function ProfessorMonitorsPage() {
  const { userProfile } = useAuth();
  const { showToast } = useToast();
  const { polos, selectedPoloId, setSelectedPoloId, selectedPolo, loadingPolos } =
    useScopedPolos(userProfile);

  const [monitors, setMonitors] = useState<UserProfile[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [promoteModalOpen, setPromoteModalOpen] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [detailMonitor, setDetailMonitor] = useState<{
    user: UserProfile;
    student: Student;
  } | null>(null);
  const [attendanceMonitor, setAttendanceMonitor] = useState<{
    user: UserProfile;
    student: Student;
  } | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<MonitorFormValues>({
    resolver: zodResolver(monitorFormSchema),
    defaultValues: { name: '', email: '', password: '' },
  });

  const loadData = async (poloId: string) => {
    if (!poloId) return;
    setLoading(true);
    try {
      const [monitorsList, studentsList] = await Promise.all([
        listMonitorsByPolo(poloId),
        listStudentsByPolo(poloId),
      ]);
      setMonitors(monitorsList);
      setStudents(studentsList);
    } catch {
      showToast('Erro ao carregar monitores e alunos do polo.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedPoloId) loadData(selectedPoloId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPoloId]);

  const monitorUidSet = useMemo(() => new Set(monitors.map((m) => m.uid)), [monitors]);
  const studentByUid = useMemo(() => {
    const map = new Map<string, Student>();
    for (const s of students) {
      if (s.uid) map.set(s.uid, s);
      map.set(s.id, s);
    }
    return map;
  }, [students]);

  const buildMonitorStudent = (monitor: UserProfile): Student => {
    const existing = studentByUid.get(monitor.uid);
    if (existing) {
      return {
        ...existing,
        memberRole: 'monitor',
        photoUrl: existing.photoUrl ?? monitor.photoUrl ?? null,
      };
    }
    const today = getTodayDateString();
    return {
      id: monitor.uid,
      uid: monitor.uid,
      memberRole: 'monitor',
      fullName: monitor.name,
      email: monitor.email,
      phone: '',
      birthDate: '',
      emergencyContact: '',
      poloId: selectedPoloId || monitor.poloIds[0] || '',
      professorId: userProfile?.uid ?? '',
      status: monitor.active ? 'ativo' : 'inativo',
      approvalStatus: 'aprovado',
      currentBelt: 'branca',
      stripes: 0,
      currentBeltDate: today,
      classesSinceLastBelt: 0,
      totalClasses: 0,
      lastCheckInDate: null,
      paymentStatus: monitor.paymentStatus ?? 'pendente',
      dueDay: monitor.dueDay ?? 5,
      billingMode: monitor.billingMode ?? 'mp_mensal_pix',
      billingExempt: Boolean(monitor.billingExempt),
      enrolledAt: today,
      deactivatedAt: null,
      photoUrl: monitor.photoUrl ?? null,
    };
  };

  const eligibleStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return students.filter((s) => {
      if (s.status !== 'ativo' || !s.uid) return false;
      if (isStaffOnlyRole(s.memberRole)) return false;
      if (monitorUidSet.has(s.uid)) return false;
      if (q && !s.fullName.toLowerCase().includes(q) && !s.email.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [students, monitorUidSet, studentSearch]);

  const handleCreate = async (values: MonitorFormValues) => {
    if (!selectedPoloId) return;
    try {
      await createMonitorAccountForPolo({
        name: values.name,
        email: values.email,
        password: values.password,
        poloId: selectedPoloId,
      });
      showToast('Monitor cadastrado com sucesso!', 'success');
      setCreateModalOpen(false);
      reset();
      await loadData(selectedPoloId);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/email-already-in-use') {
        showToast('Este e-mail já está em uso.', 'error');
      } else {
        showToast('Erro ao cadastrar monitor.', 'error');
      }
    }
  };

  const handlePromoteStudent = async (student: Student) => {
    if (!student.uid || !selectedPoloId) return;
    setBusyUid(student.uid);
    try {
      await promoteStudentToMonitor(student.uid, selectedPoloId);
      showToast(`${student.fullName} promovido a Monitor do polo!`, 'success');
      await loadData(selectedPoloId);
    } catch {
      showToast('Não foi possível promover este aluno a Monitor.', 'error');
    } finally {
      setBusyUid(null);
    }
  };

  const handleDemoteMonitor = async (monitor: UserProfile) => {
    if (!selectedPoloId) return;
    if (
      !window.confirm(
        `Rebaixar ${monitor.name} de Monitor de volta para Aluno neste polo?`,
      )
    ) {
      return;
    }
    setBusyUid(monitor.uid);
    try {
      await demoteMonitorToAluno(monitor, selectedPoloId);
      showToast(`${monitor.name} voltou para o perfil de Aluno.`, 'info');
      await loadData(selectedPoloId);
    } catch {
      showToast('Erro ao rebaixar monitor.', 'error');
    } finally {
      setBusyUid(null);
    }
  };

  const handleToggle = async (monitor: UserProfile) => {
    try {
      await toggleUserActive(monitor.uid, !monitor.active);
      showToast(monitor.active ? 'Monitor desativado.' : 'Monitor reativado.', 'success');
      await loadData(selectedPoloId);
    } catch {
      showToast('Erro ao atualizar status do monitor.', 'error');
    }
  };

  return (
    <AppShell
      title="Monitores do Polo"
      subtitle={
        selectedPolo
          ? `Promova alunos de ${selectedPolo.name} a monitores ou gerencie responsáveis auxiliares`
          : 'Gerencie os monitores auxiliares'
      }
      polos={polos}
      selectedPoloId={selectedPoloId}
      onSelectPolo={setSelectedPoloId}
      actions={
        selectedPoloId ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setPromoteModalOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C]"
            >
              <ArrowUpCircle className="h-4 w-4" />
              Promover Aluno
            </button>
            <button
              type="button"
              onClick={() => setCreateModalOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-4 w-4" />
              Criar Conta Direta
            </button>
          </div>
        ) : null
      }
    >
      {loadingPolos || loading ? (
        <CardSkeleton rows={3} />
      ) : monitors.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="Nenhum monitor cadastrado neste polo"
          description="Você pode promover qualquer aluno ativo deste polo a Monitor em um toque, sem precisar criar uma conta nova."
          action={
            <div className="flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setPromoteModalOpen(true)}
                className="min-h-11 rounded-xl bg-[#C81E1E] px-5 py-2.5 text-sm font-bold text-white"
              >
                Promover Aluno do Polo
              </button>
              <button
                type="button"
                onClick={() => setCreateModalOpen(true)}
                className="min-h-11 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700"
              >
                Criar Conta Direta
              </button>
            </div>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-5 py-3">Monitor</th>
                  <th className="px-4 py-3">Graduação</th>
                  <th className="px-4 py-3">Permissões</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {monitors.map((m) => {
                  const linked = studentByUid.get(m.uid);
                  const monitorStudent = buildMonitorStudent(m);
                  const canMarkAttendance =
                    m.active &&
                    canStaffManageStudentAttendance(userProfile, monitorStudent, {
                      targetRole: 'monitor',
                      fallbackPoloIds: selectedPoloId ? [selectedPoloId] : [],
                    });
                  return (
                    <tr key={m.uid}>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <StudentAvatar
                            name={m.name}
                            photoUrl={linked?.photoUrl ?? m.photoUrl}
                            size="md"
                          />
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900">{m.name}</p>
                            <p className="text-xs text-slate-500">{m.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        {linked ? (
                          <BeltBadge belt={linked.currentBelt} stripes={linked.stripes} compact />
                        ) : (
                          <span className="text-xs text-slate-400">Sem ficha</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600">
                        QR Code, aprovar check-ins e presença de alunos do polo
                      </td>
                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => handleToggle(m)}
                          className={`rounded-md border px-3 py-1.5 text-xs font-semibold ${
                            m.active
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-slate-300 bg-slate-100 text-slate-600'
                          }`}
                        >
                          {m.active ? 'Ativo' : 'Desativado'}
                        </button>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="flex flex-wrap justify-end gap-2">
                          {canMarkAttendance ? (
                            <button
                              type="button"
                              onClick={() =>
                                setAttendanceMonitor({ user: m, student: monitorStudent })
                              }
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                            >
                              <UserCheck className="h-3.5 w-3.5" />
                              + Presença
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() =>
                              setDetailMonitor({ user: m, student: monitorStudent })
                            }
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <FileText className="h-3.5 w-3.5 text-slate-500" />
                            Ficha
                          </button>
                          <button
                            type="button"
                            disabled={busyUid === m.uid}
                            onClick={() => handleDemoteMonitor(m)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
                          >
                            <ArrowDownCircle className="h-3.5 w-3.5" />
                            Rebaixar p/ Aluno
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

      {/* Modal Promover Aluno do Polo */}
      <Modal
        open={promoteModalOpen}
        onClose={() => setPromoteModalOpen(false)}
        title="Promover Aluno a Monitor"
        subtitle={
          selectedPolo
            ? `Escolha um aluno ativo com conta vinculada em ${selectedPolo.name}`
            : undefined
        }
        size="lg"
      >
        <div className="space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-3.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={studentSearch}
              onChange={(e) => setStudentSearch(e.target.value)}
              placeholder="Buscar aluno por nome ou e-mail..."
              className="min-h-11 w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-sm text-slate-900"
            />
          </div>

          {eligibleStudents.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-center text-sm text-slate-600">
              Nenhum aluno elegível encontrado. Apenas alunos <strong>ativos</strong> que já
              criaram conta/entraram no aplicativo podem ser promovidos a Monitor.
            </div>
          ) : (
            <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {eligibleStudents.map((student) => (
                <div
                  key={student.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">{student.fullName}</p>
                    <p className="text-xs text-slate-500">{student.email}</p>
                    <div className="mt-1.5">
                      <BeltBadge belt={student.currentBelt} stripes={student.stripes} compact />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyUid === student.uid}
                    onClick={() => handlePromoteStudent(student)}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#C81E1E] px-4 py-2 text-xs font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
                  >
                    <ArrowUpCircle className="h-4 w-4" />
                    {busyUid === student.uid ? 'Promovendo...' : 'Promover a Monitor'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>

      {/* Modal Criar Conta Direta */}
      <Modal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title="Criar Conta Direta de Monitor"
        subtitle={selectedPolo ? `Polo: ${selectedPolo.name}` : undefined}
        size="md"
      >
        <form onSubmit={handleSubmit(handleCreate)} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Nome Completo *
            </label>
            <input
              type="text"
              {...register('name')}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            {errors.name ? <p className="mt-1 text-xs text-red-600">{errors.name.message}</p> : null}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">E-mail *</label>
            <input
              type="email"
              {...register('email')}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            {errors.email ? (
              <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>
            ) : null}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Senha Inicial *
            </label>
            <input
              type="password"
              {...register('password')}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            {errors.password ? (
              <p className="mt-1 text-xs text-red-600">{errors.password.message}</p>
            ) : null}
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setCreateModalOpen(false)}
              className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-11 rounded-xl bg-[#C81E1E] px-5 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
            >
              {isSubmitting ? 'Cadastrando...' : 'Criar Monitor'}
            </button>
          </div>
        </form>
      </Modal>

      <StudentDetailModal
        open={Boolean(detailMonitor)}
        onClose={() => setDetailMonitor(null)}
        student={detailMonitor?.student ?? null}
        polos={polos}
        defaultPoloId={selectedPoloId}
        memberRole="monitor"
        poloName={selectedPolo?.name ?? 'Polo'}
        canManage={false}
        canManageFinance={false}
        canManageAttendance={Boolean(
          detailMonitor &&
            detailMonitor.user.active &&
            canStaffManageStudentAttendance(userProfile, detailMonitor.student, {
              targetRole: 'monitor',
              fallbackPoloIds: selectedPoloId ? [selectedPoloId] : [],
            }),
        )}
        onAttendanceChanged={() => {
          void loadData(selectedPoloId);
        }}
      />

      <ManualAttendanceModal
        open={Boolean(attendanceMonitor)}
        onClose={() => setAttendanceMonitor(null)}
        student={attendanceMonitor?.student ?? null}
        polos={polos}
        defaultPoloId={selectedPoloId}
        targetRole="monitor"
        poloName={selectedPolo?.name}
        onChanged={() => {
          void loadData(selectedPoloId);
        }}
      />
    </AppShell>
  );
}
