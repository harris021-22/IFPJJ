import { useEffect, useMemo, useState } from 'react';
import { Building2, Check, Trash2, UserCheck, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useScopedPolos } from '../../hooks/useScopedPolos';
import { formatDateBR, isAdultFromBirthDate } from '../../lib/dates';
import {
  approveStudent,
  deleteStudent,
  listAllStudents,
  listStudentsByPolo,
  rejectStudent,
} from '../../services/students';
import type { Student } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { BeltBadge } from '../../components/ui/BeltBadge';
import { EmptyState } from '../../components/ui/EmptyState';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { StudentAvatar } from '../../components/ui/StudentAvatar';
import { useToast } from '../../components/ui/Toast';

export function ProfessorApprovalsPage({
  embedded = false,
  onChanged,
}: {
  embedded?: boolean;
  onChanged?: () => void;
} = {}) {
  const { userProfile } = useAuth();
  const { showToast } = useToast();
  const isGlobalManager = userProfile?.role === 'admin' || userProfile?.role === 'developer';

  const { polos, selectedPoloId, setSelectedPoloId, selectedPolo, loadingPolos } =
    useScopedPolos(userProfile);

  const [adminPoloFilter, setAdminPoloFilter] = useState<string>('all');
  const [pendingStudents, setPendingStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const poloNameMap = useMemo(() => new Map(polos.map((p) => [p.id, p.name])), [polos]);

  const loadPending = async () => {
    if (!isGlobalManager && !selectedPoloId) return;
    setLoading(true);
    try {
      const all = isGlobalManager
        ? await listAllStudents()
        : await listStudentsByPolo(selectedPoloId);
      setPendingStudents(all.filter((s) => s.status === 'pendente_aprovacao'));
    } catch {
      showToast('Erro ao carregar pré-cadastros.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isGlobalManager || selectedPoloId) {
      loadPending();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGlobalManager, selectedPoloId]);

  const visiblePending = useMemo(() => {
    if (!isGlobalManager || adminPoloFilter === 'all') return pendingStudents;
    return pendingStudents.filter((s) => s.poloId === adminPoloFilter);
  }, [isGlobalManager, adminPoloFilter, pendingStudents]);

  const handleApprove = async (student: Student) => {
    setBusyId(student.id);
    try {
      await approveStudent(student);
      showToast(`${student.fullName} aprovado e ativado no polo!`, 'success');
      await loadPending();
      onChanged?.();
    } catch {
      showToast('Erro ao aprovar aluno.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (student: Student) => {
    if (!window.confirm(`Recusar o pré-cadastro de ${student.fullName}?`)) return;
    setBusyId(student.id);
    try {
      await rejectStudent(student);
      showToast(`Pré-cadastro de ${student.fullName} recusado.`, 'info');
      await loadPending();
      onChanged?.();
    } catch {
      showToast('Erro ao recusar pré-cadastro.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePermanent = async (student: Student) => {
    if (
      !window.confirm(
        `Excluir PERMANENTEMENTE o aluno "${student.fullName}" (${student.email})? Todos os dados, o acesso e o e-mail cadastrado serão apagados definitivamente.`,
      )
    ) {
      return;
    }
    setBusyId(student.id);
    try {
      const res = await deleteStudent(student);
      showToast(
        res.authDeleted
          ? 'Aluno e e-mail excluídos permanentemente.'
          : 'Ficha removida do banco de dados.',
        'success',
      );
      await loadPending();
      onChanged?.();
    } catch {
      showToast('Erro ao excluir aluno permanentemente.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const poloFilterControl =
    isGlobalManager && polos.length > 0 ? (
      <select
        value={adminPoloFilter}
        onChange={(e) => setAdminPoloFilter(e.target.value)}
        className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800"
        aria-label="Filtrar por polo"
      >
        <option value="all">Todos os Polos ({pendingStudents.length})</option>
        {polos.map((polo) => (
          <option key={polo.id} value={polo.id}>
            {polo.name}
          </option>
        ))}
      </select>
    ) : null;

  const content = loadingPolos || loading ? (
    <CardSkeleton rows={3} />
  ) : visiblePending.length === 0 ? (
    <EmptyState
      icon={UserCheck}
      title="Nenhum pré-cadastro pendente"
      description={
        isGlobalManager && adminPoloFilter === 'all'
          ? 'Quando um aluno novo se cadastrar pelo aplicativo em qualquer polo da rede, ele aparecerá aqui para aprovação imediata.'
          : 'Quando um aluno novo se cadastrar pelo aplicativo escolhendo este polo, ele aparecerá aqui para aprovação imediata.'
      }
    />
  ) : (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {visiblePending.map((s) => (
        <div
          key={s.id}
          className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs"
        >
          <div>
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-start gap-3">
                <StudentAvatar name={s.fullName} photoUrl={s.photoUrl} size="md" />
                <div className="min-w-0">
                  <h2 className="truncate text-base font-bold text-slate-900">{s.fullName}</h2>
                  <p className="truncate text-xs text-slate-500">{s.email}</p>
                  {isGlobalManager ? (
                    <span className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                      <Building2 className="h-3 w-3 text-[#C81E1E]" />
                      {poloNameMap.get(s.poloId) ?? (s.poloId || 'Sem polo')}
                    </span>
                  ) : null}
                </div>
              </div>
              <BeltBadge belt={s.currentBelt} stripes={s.stripes} compact />
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
              <div>
                <span className="block text-[11px] font-semibold text-slate-500">
                  Telefone
                </span>
                {s.phone}
              </div>
              <div>
                <span className="block text-[11px] font-semibold text-slate-500">
                  Data da Faixa
                </span>
                {formatDateBR(s.currentBeltDate)}
              </div>
              <div className="col-span-2">
                <span className="block text-[11px] font-semibold text-slate-500">
                  Contato de Emergência
                </span>
                {s.emergencyContact ||
                  (isAdultFromBirthDate(s.birthDate)
                    ? 'Opcional (maior de 18 anos)'
                    : 'Não informado')}
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={busyId === s.id}
              onClick={() => handleDeletePermanent(s)}
              className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border border-red-300 bg-white px-2.5 py-2 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-60"
              title="Excluir aluno e e-mail permanentemente"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Excluir
            </button>
            <button
              type="button"
              disabled={busyId === s.id}
              onClick={() => handleReject(s)}
              className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
            >
              <X className="h-3.5 w-3.5" />
              Recusar
            </button>
            <button
              type="button"
              disabled={busyId === s.id}
              onClick={() => handleApprove(s)}
              className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <Check className="h-3.5 w-3.5" />
              {busyId === s.id ? '...' : 'Aprovar'}
            </button>
          </div>
        </div>
      ))}
    </div>
  );

  if (embedded) {
    return (
      <div className="space-y-5">
        {poloFilterControl ? (
          <div className="flex justify-end">{poloFilterControl}</div>
        ) : null}
        {content}
      </div>
    );
  }

  return (
    <AppShell
      title="Aprovação de Alunos"
      subtitle={
        isGlobalManager
          ? adminPoloFilter === 'all'
            ? 'Pré-cadastros pendentes em todos os polos da rede'
            : `Pré-cadastros pendentes em ${poloNameMap.get(adminPoloFilter) ?? 'Polo'}`
          : selectedPolo
            ? `Pré-cadastros pendentes em ${selectedPolo.name}`
            : 'Aprove novos alunos em um toque'
      }
      polos={isGlobalManager ? undefined : polos}
      selectedPoloId={isGlobalManager ? undefined : selectedPoloId}
      onSelectPolo={isGlobalManager ? undefined : setSelectedPoloId}
      actions={poloFilterControl ?? undefined}
    >
      {content}
    </AppShell>
  );
}
