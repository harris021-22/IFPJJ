import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, ArrowUpCircle, ArrowUpDown, Lock, Plus, Search, ShieldCheck, Trash2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  createStaffUserSchema,
  updateStaffUserSchema,
  type CreateStaffUserValues,
  type UpdateStaffUserValues,
} from '../../schemas/polo';
import { cleanupOrphanPoloIds, listPolos } from '../../services/polos';
import { listAllStudents } from '../../services/students';
import {
  createStaffAccount,
  deleteStaffUserPermanently,
  listAllUsers,
  toggleUserActive,
  updateStaffAccount,
} from '../../services/users';
import type { Polo, Student, UserProfile, UserRole } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { BeltBadge } from '../../components/ui/BeltBadge';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { RoleBadge } from '../../components/ui/StatusBadge';
import { StudentAvatar } from '../../components/ui/StudentAvatar';
import { useToast } from '../../components/ui/Toast';

type StaffFilter = 'todos' | 'professor' | 'monitor' | 'gestao';
type PromotableRole = 'monitor' | 'professor' | 'admin';

export function AdminProfessorsPage() {
  const { userProfile } = useAuth();
  const { showToast } = useToast();
  const isDev = userProfile?.role === 'developer';

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [polos, setPolos] = useState<Polo[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [staffFilter, setStaffFilter] = useState<StaffFilter>('todos');
  const [searchTerm, setSearchTerm] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [demoteStudentPoloId, setDemoteStudentPoloId] = useState('');

  // Estado do modal "Promover Aluno"
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStudentUser, setSelectedStudentUser] = useState<UserProfile | null>(null);
  const [promoteRole, setPromoteRole] = useState<PromotableRole>('monitor');
  const [promotePoloIds, setPromotePoloIds] = useState<string[]>([]);
  const [promoting, setPromoting] = useState(false);

  const createForm = useForm<CreateStaffUserValues>({
    resolver: zodResolver(createStaffUserSchema),
    defaultValues: {
      name: '',
      email: '',
      password: '',
      role: 'professor',
      poloIds: [],
      active: true,
    },
  });

  const editForm = useForm<UpdateStaffUserValues>({
    resolver: zodResolver(updateStaffUserSchema),
    defaultValues: {
      name: '',
      role: 'professor',
      poloIds: [],
      active: true,
    },
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [polosData, usersData, studentsData] = await Promise.all([
        listPolos(),
        listAllUsers(),
        listAllStudents(),
      ]);
      const cleanedUsers = await cleanupOrphanPoloIds(usersData, polosData, isDev).catch(
        () => usersData,
      );
      setPolos(polosData);
      setUsers(cleanedUsers);
      setStudents(studentsData);
    } catch {
      showToast('Erro ao carregar usuários e equipe.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const poloNameMap = useMemo(() => new Map(polos.map((p) => [p.id, p.name])), [polos]);

  const studentByUid = useMemo(() => {
    const map = new Map<string, Student>();
    for (const s of students) {
      if (s.uid) map.set(s.uid, s);
      map.set(s.id, s);
    }
    return map;
  }, [students]);

  // Tabela principal exibe APENAS quem possui cargo (developer, admin, professor, monitor)
  const staffUsers = useMemo(
    () => users.filter((u) => u.role !== 'aluno'),
    [users],
  );

  // Alunos disponíveis para promoção no modal "Promover Aluno"
  const alunoUsers = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (u.role !== 'aluno') return false;
      if (q && !u.name.toLowerCase().includes(q) && !u.email.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [users, studentSearch]);

  const counts = useMemo(() => {
    return {
      todos: staffUsers.length,
      professor: staffUsers.filter((u) => u.role === 'professor').length,
      monitor: staffUsers.filter((u) => u.role === 'monitor').length,
      gestao: staffUsers.filter((u) => u.role === 'admin' || u.role === 'developer').length,
    };
  }, [staffUsers]);

  const filteredStaff = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return staffUsers.filter((u) => {
      if (staffFilter === 'professor' && u.role !== 'professor') return false;
      if (staffFilter === 'monitor' && u.role !== 'monitor') return false;
      if (staffFilter === 'gestao' && u.role !== 'admin' && u.role !== 'developer') return false;
      if (q && !u.name.toLowerCase().includes(q) && !u.email.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [staffUsers, staffFilter, searchTerm]);

  const canEditTarget = (target: UserProfile): boolean => {
    // Desenvolvedor é fixo e imutável — ninguém edita ou troca
    if (target.role === 'developer') return false;
    // Somente o Desenvolvedor pode editar/trocar o Administrador
    if (target.role === 'admin') return isDev;
    // Admin e Desenvolvedor podem editar/promover/rebaixar Professores e Monitores
    return true;
  };

  const handleCreate = async (values: CreateStaffUserValues) => {
    if (
      (values.role === 'professor' || values.role === 'monitor') &&
      values.poloIds.length === 0
    ) {
      showToast('Selecione pelo menos um polo para Professor ou Monitor.', 'error');
      return;
    }

    try {
      await createStaffAccount(values, polos);
      showToast('Conta criada e vinculada com sucesso.', 'success');
      setCreateOpen(false);
      createForm.reset({
        name: '',
        email: '',
        password: '',
        role: 'professor',
        poloIds: [],
        active: true,
      });
      await loadData();
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/email-already-in-use') {
        showToast('Este e-mail já está em uso no Firebase Auth.', 'error');
      } else {
        showToast('Erro ao cadastrar usuário da equipe.', 'error');
      }
    }
  };

  const openPromoteModal = () => {
    setStudentSearch('');
    setSelectedStudentUser(null);
    setPromoteRole('monitor');
    setPromotePoloIds([]);
    setPromoteOpen(true);
  };

  const handleSelectStudentToPromote = (u: UserProfile) => {
    setSelectedStudentUser(u);
    const linked = studentByUid.get(u.uid);
    setPromotePoloIds(linked?.poloId ? [linked.poloId] : []);
  };

  const handleConfirmPromote = async () => {
    if (!selectedStudentUser) return;
    if (
      (promoteRole === 'monitor' || promoteRole === 'professor') &&
      promotePoloIds.length === 0
    ) {
      showToast('Selecione pelo menos um polo para Monitor ou Professor.', 'error');
      return;
    }

    setPromoting(true);
    try {
      await updateStaffAccount(
        selectedStudentUser,
        {
          name: selectedStudentUser.name,
          role: promoteRole,
          poloIds: promotePoloIds,
          active: true,
        },
        polos,
      );
      showToast(`${selectedStudentUser.name} promovido com sucesso!`, 'success');
      setPromoteOpen(false);
      setSelectedStudentUser(null);
      await loadData();
    } catch {
      showToast('Não foi possível promover este aluno.', 'error');
    } finally {
      setPromoting(false);
    }
  };

  const openEdit = (target: UserProfile) => {
    if (!canEditTarget(target)) return;
    setEditingUser(target);
    const validTargetPolos = target.poloIds.filter((pid) => poloNameMap.has(pid));
    const linkedStudent = studentByUid.get(target.uid);
    const defaultStudentPolo =
      (linkedStudent?.poloId && poloNameMap.has(linkedStudent.poloId)
        ? linkedStudent.poloId
        : '') ||
      validTargetPolos[0] ||
      polos[0]?.id ||
      '';
    setDemoteStudentPoloId(defaultStudentPolo);
    editForm.reset({
      name: target.name,
      role: target.role === 'developer' ? 'admin' : target.role,
      poloIds: validTargetPolos,
      active: target.active,
    });
  };

  const otherProfessors = useMemo(() => {
    if (!editingUser) return [];
    return users.filter(
      (u) => u.role === 'professor' && u.active && u.uid !== editingUser.uid,
    );
  }, [users, editingUser]);

  const isDemotingProfessor =
    editingUser?.role === 'professor' &&
    (editForm.watch('role') === 'aluno' || editForm.watch('role') === 'monitor');

  const blockedLastProfessorDemotion = isDemotingProfessor && otherProfessors.length === 0;

  const handleEdit = async (values: UpdateStaffUserValues) => {
    if (!editingUser) return;

    const demotingProf =
      editingUser.role === 'professor' &&
      (values.role === 'aluno' || values.role === 'monitor');

    if (demotingProf && otherProfessors.length === 0) {
      showToast(
        'Não é possível rebaixar este professor porque não há outro professor cadastrado.',
        'error',
      );
      return;
    }

    if (
      (values.role === 'professor' || values.role === 'monitor') &&
      values.poloIds.length === 0
    ) {
      showToast('Selecione pelo menos um polo para Monitor ou Professor.', 'error');
      return;
    }

    if (editingUser.role === 'professor' && values.role === 'aluno' && !demoteStudentPoloId) {
      showToast('Escolha um polo obrigatório para o professor rebaixado a aluno.', 'error');
      return;
    }

    try {
      const resolvedStudentPoloId =
        values.role === 'aluno' ? demoteStudentPoloId : values.poloIds[0] ?? '';
      const targetPolo = polos.find((p) => p.id === resolvedStudentPoloId);
      const responsibleProfId =
        targetPolo?.professorIds.find((pid) => pid !== editingUser.uid) ??
        otherProfessors[0]?.uid ??
        '';

      await updateStaffAccount(
        editingUser,
        values,
        polos,
        editingUser.role === 'professor' &&
          (values.role === 'aluno' || values.role === 'monitor')
          ? {
              demoteStudentPoloId: resolvedStudentPoloId,
              demoteStudentProfessorId: responsibleProfId,
            }
          : undefined,
      );
      showToast('Cargo e vínculos atualizados com sucesso.', 'success');
      setEditingUser(null);
      await loadData();
    } catch {
      showToast('Erro ao atualizar cargo do usuário.', 'error');
    }
  };

  const handleToggleActive = async (target: UserProfile) => {
    if (!canEditTarget(target)) return;
    try {
      await toggleUserActive(target.uid, !target.active);
      showToast(target.active ? 'Acesso desativado.' : 'Acesso reativado.', 'success');
      await loadData();
    } catch {
      showToast('Erro ao alterar status do usuário.', 'error');
    }
  };

  const handleDeleteStaff = async (target: UserProfile) => {
    if (!canEditTarget(target)) return;
    if (
      target.role === 'professor' &&
      users.filter((u) => u.role === 'professor' && u.active && u.uid !== target.uid).length === 0
    ) {
      showToast(
        'Não é possível excluir o único professor ativo da rede. Cadastre outro professor antes.',
        'error',
      );
      return;
    }
    if (
      !window.confirm(
        `Excluir PERMANENTEMENTE "${target.name}" (${target.email})? Esta ação não pode ser desfeita.`,
      )
    ) {
      return;
    }
    try {
      await deleteStaffUserPermanently(target, polos);
      showToast('Usuário excluído permanentemente.', 'success');
      await loadData();
    } catch {
      showToast('Erro ao excluir usuário.', 'error');
    }
  };

  const togglePoloSelection = (
    current: string[],
    poloId: string,
    setter: (next: string[]) => void,
  ) => {
    if (current.includes(poloId)) {
      setter(current.filter((id) => id !== poloId));
    } else {
      setter([...current, poloId]);
    }
  };

  const watchedCreateRole = createForm.watch('role');
  const watchedEditRole = editForm.watch('role') as UserRole;
  const editShowsPolos =
    watchedEditRole === 'professor' ||
    watchedEditRole === 'monitor' ||
    watchedEditRole === 'admin';
  const createShowsPolos =
    watchedCreateRole === 'professor' ||
    watchedCreateRole === 'monitor' ||
    watchedCreateRole === 'admin';

  return (
    <AppShell
      title="Usuários & Cargos"
      subtitle="Equipe da rede (Desenvolvedor, Administrador, Professores e Monitores). Promova alunos cadastrados ou gerencie cargos."
      actions={
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={openPromoteModal}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C]"
          >
            <ArrowUpCircle className="h-4 w-4" />
            Promover Aluno
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-4 w-4" />
            Criar Conta Direta
          </button>
        </div>
      }
    >
      {/* Filtros rápidos da equipe */}
      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {(
          [
            { key: 'todos', label: 'Toda Equipe', count: counts.todos },
            { key: 'professor', label: 'Professores', count: counts.professor },
            { key: 'monitor', label: 'Monitores', count: counts.monitor },
            { key: 'gestao', label: 'Admin & Dev', count: counts.gestao },
          ] as const
        ).map((tab) => {
          const active = staffFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStaffFilter(tab.key)}
              className={`flex min-h-14 flex-col items-start justify-center rounded-xl border px-3.5 py-2 text-left transition-colors ${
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
                {tab.label}
              </span>
              <span className="tabular-nums text-xl font-extrabold">{tab.count}</span>
            </button>
          );
        })}
      </div>

      {/* Busca */}
      <div className="relative mb-5">
        <Search className="pointer-events-none absolute top-3.5 left-3.5 h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Buscar professor, monitor, administrador ou desenvolvedor..."
          className="min-h-11 w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-10 text-sm text-slate-900"
        />
      </div>

      {loading ? (
        <CardSkeleton rows={4} />
      ) : filteredStaff.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="Nenhum integrante encontrado neste filtro"
          description="Clique em 'Promover Aluno' para promover um aluno já cadastrado ou em 'Criar Conta Direta'."
          action={
            <button
              type="button"
              onClick={openPromoteModal}
              className="min-h-11 rounded-xl bg-[#C81E1E] px-5 py-2.5 text-sm font-bold text-white"
            >
              Promover Aluno
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-5 py-3">Nome / E-mail</th>
                  <th className="px-4 py-3">Cargo</th>
                  <th className="px-4 py-3">Polos Vinculados</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStaff.map((member) => {
                  const editable = canEditTarget(member);
                  return (
                    <tr key={member.uid} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <StudentAvatar
                            name={member.name}
                            photoUrl={member.photoUrl}
                            size="md"
                          />
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900">{member.name}</p>
                            <p className="text-xs text-slate-500">{member.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <RoleBadge role={member.role} />
                      </td>
                      <td className="px-4 py-3.5">
                        {member.poloIds.length === 0 ? (
                          <span className="text-xs text-slate-500">
                            {member.role === 'admin' || member.role === 'developer'
                              ? 'Acesso global'
                              : 'Sem polo'}
                          </span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1">
                            {member.role === 'admin' ? (
                              <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                                Global + Prof.
                              </span>
                            ) : null}
                            {member.poloIds.map((pid) => (
                              <span
                                key={pid}
                                className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700"
                              >
                                {poloNameMap.get(pid) ?? pid}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          disabled={!editable}
                          onClick={() => handleToggleActive(member)}
                          className={`rounded-md border px-2.5 py-1 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${
                            member.active
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-slate-300 bg-slate-100 text-slate-600'
                          }`}
                        >
                          {member.active ? 'Ativo' : 'Desativado'}
                        </button>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {editable ? (
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => openEdit(member)}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <ArrowUpDown className="h-3.5 w-3.5 text-[#C81E1E]" />
                              Alterar Cargo
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteStaff(member)}
                              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                              title="Excluir usuário permanentemente"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400">
                            <Lock className="h-3.5 w-3.5" />
                            {member.role === 'developer' ? 'Fixo' : 'Somente Dev'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Promover Aluno */}
      <Modal
        open={promoteOpen}
        onClose={() => setPromoteOpen(false)}
        title="Promover Aluno"
        subtitle={
          isDev
            ? 'Escolha um aluno cadastrado e promova para Monitor, Professor ou Administrador.'
            : 'Escolha um aluno cadastrado e promova para Monitor ou Professor.'
        }
        size="lg"
      >
        <div className="space-y-4">
          {!selectedStudentUser ? (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute top-3.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Buscar aluno cadastrado por nome ou e-mail..."
                  className="min-h-11 w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-sm text-slate-900"
                />
              </div>

              {alunoUsers.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-center text-sm text-slate-600">
                  Nenhum aluno com conta encontrada neste filtro.
                </div>
              ) : (
                <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                  {alunoUsers.map((u) => {
                    const linked = studentByUid.get(u.uid);
                    return (
                      <div
                        key={u.uid}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3"
                      >
                        <div>
                          <p className="text-sm font-bold text-slate-900">{u.name}</p>
                          <p className="text-xs text-slate-500">{u.email}</p>
                          {linked ? (
                            <div className="mt-1.5 flex flex-wrap items-center gap-2">
                              <BeltBadge
                                belt={linked.currentBelt}
                                stripes={linked.stripes}
                                compact
                              />
                              <span className="text-xs text-slate-500">
                                {poloNameMap.get(linked.poloId) ?? ''}
                              </span>
                            </div>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectStudentToPromote(u)}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#C81E1E] px-4 py-2 text-xs font-bold text-white hover:bg-[#9B1C1C]"
                        >
                          <ArrowUpCircle className="h-4 w-4" />
                          Selecionar
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                <div>
                  <p className="text-sm font-bold text-slate-900">{selectedStudentUser.name}</p>
                  <p className="text-xs text-slate-500">{selectedStudentUser.email}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedStudentUser(null)}
                  className="text-xs font-semibold text-[#C81E1E] hover:underline"
                >
                  Trocar aluno
                </button>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Novo Cargo *
                </label>
                <select
                  value={promoteRole}
                  onChange={(e) => setPromoteRole(e.target.value as PromotableRole)}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900"
                >
                  <option value="monitor">Monitor</option>
                  <option value="professor">Professor Faixa Preta</option>
                  {isDev ? <option value="admin">Administrador</option> : null}
                </select>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-slate-700">
                  {promoteRole === 'admin'
                    ? 'Polos como Professor (opcional — Admin já tem acesso global)'
                    : 'Polos Vinculados *'}
                </p>
                <div className="max-h-44 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-3">
                  {polos.length === 0 ? (
                    <p className="text-xs text-slate-500">Nenhum polo cadastrado.</p>
                  ) : (
                    polos.map((p) => (
                      <label
                        key={p.id}
                        className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1 hover:bg-slate-50"
                      >
                        <span className="text-sm text-slate-800">{p.name}</span>
                        <input
                          type="checkbox"
                          checked={promotePoloIds.includes(p.id)}
                          onChange={() =>
                            togglePoloSelection(promotePoloIds, p.id, setPromotePoloIds)
                          }
                          className="h-4 w-4 accent-[#C81E1E]"
                        />
                      </label>
                    ))
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setPromoteOpen(false)}
                  className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={promoting}
                  onClick={handleConfirmPromote}
                  className="min-h-11 rounded-xl bg-[#C81E1E] px-5 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
                >
                  {promoting ? 'Promovendo...' : 'Confirmar Promoção'}
                </button>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Modal Criar Conta Direta */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Criar Conta Direta de Equipe"
        subtitle="Cria um login novo diretamente sem precisar promover um aluno existente."
        size="md"
      >
        <form onSubmit={createForm.handleSubmit(handleCreate)} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Nome Completo *
            </label>
            <input
              type="text"
              {...createForm.register('name')}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            {createForm.formState.errors.name ? (
              <p className="mt-1 text-xs text-red-600">
                {createForm.formState.errors.name.message}
              </p>
            ) : null}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">E-mail *</label>
            <input
              type="email"
              {...createForm.register('email')}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            {createForm.formState.errors.email ? (
              <p className="mt-1 text-xs text-red-600">
                {createForm.formState.errors.email.message}
              </p>
            ) : null}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Senha Inicial *
            </label>
            <input
              type="password"
              {...createForm.register('password')}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            {createForm.formState.errors.password ? (
              <p className="mt-1 text-xs text-red-600">
                {createForm.formState.errors.password.message}
              </p>
            ) : null}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Cargo</label>
            <select
              {...createForm.register('role')}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="professor">Professor Faixa Preta</option>
              <option value="monitor">Monitor</option>
              {isDev ? <option value="admin">Administrador</option> : null}
            </select>
          </div>

          {createShowsPolos ? (
            <div>
              <p className="mb-2 text-xs font-semibold text-slate-700">
                {watchedCreateRole === 'admin'
                  ? 'Polos como Professor (opcional — Admin já tem acesso global)'
                  : 'Polos Vinculados *'}
              </p>
              <div className="max-h-40 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-3">
                {polos.map((p) => {
                  const current = createForm.watch('poloIds');
                  return (
                    <label
                      key={p.id}
                      className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1 hover:bg-slate-50"
                    >
                      <span className="text-sm text-slate-800">{p.name}</span>
                      <input
                        type="checkbox"
                        checked={current.includes(p.id)}
                        onChange={() =>
                          togglePoloSelection(current, p.id, (next) =>
                            createForm.setValue('poloIds', next),
                          )
                        }
                        className="h-4 w-4 accent-[#C81E1E]"
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={createForm.formState.isSubmitting}
              className="min-h-11 rounded-xl bg-[#C81E1E] px-5 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
            >
              {createForm.formState.isSubmitting ? 'Criando...' : 'Criar Acesso'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Alterar / Rebaixar Cargo */}
      <Modal
        open={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title="Alterar ou Rebaixar Cargo"
        subtitle={editingUser?.email}
        size="md"
      >
        <form onSubmit={editForm.handleSubmit(handleEdit)} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Nome *</label>
            <input
              type="text"
              {...editForm.register('name')}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Cargo / Nível de Acesso *
            </label>
            <select
              {...editForm.register('role')}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900"
            >
              <option value="aluno">Aluno (Rebaixar)</option>
              <option value="monitor">Monitor</option>
              <option value="professor">Professor Faixa Preta</option>
              {isDev ? <option value="admin">Administrador</option> : null}
            </select>
            <p className="mt-1 text-xs text-slate-500">
              {isDev
                ? 'Apenas o Desenvolvedor pode definir ou alterar o cargo de Administrador.'
                : 'Como Administrador, você pode alterar cargos entre Aluno, Monitor e Professor.'}
            </p>
          </div>

          {blockedLastProfessorDemotion ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#C81E1E]" />
              <span>
                <strong>Rebaixamento bloqueado:</strong> não é possível rebaixar este professor
                porque não há outro professor ativo cadastrado na rede. Cadastre ou promova outro
                professor antes.
              </span>
            </div>
          ) : null}

          {editShowsPolos ? (
            <div>
              <p className="mb-2 text-xs font-semibold text-slate-700">
                {watchedEditRole === 'admin'
                  ? 'Polos como Professor (opcional — Admin já tem acesso global)'
                  : 'Polos Vinculados (obrigatório para Monitor/Professor)'}
              </p>
              <div className="max-h-40 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-3">
                {polos.length === 0 ? (
                  <p className="text-xs text-slate-500">Nenhum polo cadastrado.</p>
                ) : (
                  polos.map((p) => {
                    const current = editForm.watch('poloIds');
                    return (
                      <label
                        key={p.id}
                        className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1 hover:bg-slate-50"
                      >
                        <span className="text-sm text-slate-800">{p.name}</span>
                        <input
                          type="checkbox"
                          checked={current.includes(p.id)}
                          onChange={() =>
                            togglePoloSelection(current, p.id, (next) =>
                              editForm.setValue('poloIds', next),
                            )
                          }
                          className="h-4 w-4 accent-[#C81E1E]"
                        />
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          ) : editingUser?.role === 'professor' && watchedEditRole === 'aluno' ? (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Polo do Aluno (obrigatório ao rebaixar professor) *
              </label>
              <select
                value={demoteStudentPoloId}
                onChange={(e) => setDemoteStudentPoloId(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Selecione um polo...</option>
                {polos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-500">
                O ex-professor será movido para a lista de alunos já vinculado ao polo escolhido.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              {watchedEditRole === 'aluno'
                ? 'Ao rebaixar para Aluno, o usuário sai da equipe e os vínculos com os polos são removidos.'
                : 'O Administrador tem acesso global a todos os polos e dados da rede.'}
            </div>
          )}

          <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
            <input
              type="checkbox"
              {...editForm.register('active')}
              className="h-4 w-4 accent-[#C81E1E]"
            />
            Usuário ativo
          </label>

          <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setEditingUser(null)}
              className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={
                editForm.formState.isSubmitting ||
                blockedLastProfessorDemotion ||
                (editingUser?.role === 'professor' &&
                  watchedEditRole === 'aluno' &&
                  !demoteStudentPoloId)
              }
              className="min-h-11 rounded-xl bg-[#C81E1E] px-5 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Salvar Alterações
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
