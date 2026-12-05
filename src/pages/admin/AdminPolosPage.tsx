import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Building2, CalendarClock, MapPin, Pencil, Plus, Trash2, Users, Wallet } from 'lucide-react';
import { formatBRL } from '../../lib/currency';
import { poloSchema, type PoloFormValues } from '../../schemas/polo';
import { createPolo, deletePolo, listPolos, updatePolo } from '../../services/polos';
import { listUsersByRole } from '../../services/users';
import type { Polo, UserProfile } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { HubTabs } from '../../components/ui/HubTabs';
import { Modal } from '../../components/ui/Modal';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../components/ui/Toast';
import { ProfessorSchedulesPage } from '../professor/ProfessorSchedulesPage';

type PolosHubTab = 'polos' | 'horarios';

export function AdminPolosPage() {
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: PolosHubTab =
    searchParams.get('tab') === 'horarios' ? 'horarios' : 'polos';
  const [polos, setPolos] = useState<Polo[]>([]);
  const [professors, setProfessors] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPolo, setEditingPolo] = useState<Polo | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PoloFormValues>({
    resolver: zodResolver(poloSchema),
    defaultValues: {
      name: '',
      address: '',
      notes: '',
      isBillingExempt: false,
      monthlyFee: null,
      active: true,
      professorIds: [],
    },
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [polosData, profsData, adminsData] = await Promise.all([
        listPolos(),
        listUsersByRole('professor'),
        listUsersByRole('admin'),
      ]);
      const mergedTeachers = [...profsData, ...adminsData].sort((a, b) =>
        a.name.localeCompare(b.name, 'pt-BR'),
      );
      setPolos(polosData);
      setProfessors(mergedTeachers);
    } catch {
      showToast('Erro ao carregar polos.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openCreate = () => {
    setEditingPolo(null);
    reset({
      name: '',
      address: '',
      notes: '',
      isBillingExempt: false,
      monthlyFee: null,
      active: true,
      professorIds: [],
    });
    setModalOpen(true);
  };

  const openEdit = (polo: Polo) => {
    setEditingPolo(polo);
    reset({
      name: polo.name,
      address: polo.address,
      notes: polo.notes ?? '',
      isBillingExempt: Boolean(polo.isBillingExempt),
      monthlyFee:
        polo.monthlyFee !== undefined && polo.monthlyFee !== null && !polo.isBillingExempt
          ? polo.monthlyFee
          : null,
      active: polo.active,
      professorIds: polo.professorIds,
    });
    setModalOpen(true);
  };

  const selectedProfIds = watch('professorIds');
  const isBillingExempt = Boolean(watch('isBillingExempt'));

  const toggleProfessor = (uid: string) => {
    if (selectedProfIds.includes(uid)) {
      setValue(
        'professorIds',
        selectedProfIds.filter((id) => id !== uid),
      );
    } else {
      setValue('professorIds', [...selectedProfIds, uid]);
    }
  };

  const onSubmit = async (values: PoloFormValues) => {
    try {
      if (editingPolo) {
        await updatePolo(editingPolo.id, values, professors, editingPolo.professorIds);
        showToast('Polo atualizado com sucesso.', 'success');
      } else {
        await createPolo(values, professors);
        showToast('Polo cadastrado com sucesso.', 'success');
      }
      setModalOpen(false);
      await loadData();
    } catch {
      showToast('Erro ao salvar polo.', 'error');
    }
  };

  const handleDelete = async (polo: Polo) => {
    if (!window.confirm(`Deseja realmente excluir o polo "${polo.name}"?`)) return;
    try {
      await deletePolo(polo.id);
      showToast('Polo removido.', 'success');
      await loadData();
    } catch {
      showToast('Não foi possível excluir o polo.', 'error');
    }
  };

  const handleTabChange = (nextTab: PolosHubTab) => {
    setSearchParams(nextTab === 'polos' ? {} : { tab: nextTab }, { replace: true });
  };

  return (
    <AppShell
      title="Polos & Horários"
      subtitle={
        activeTab === 'horarios'
          ? 'Cadastre e gerencie os dias e horários das aulas por polo'
          : 'Cadastre academias e vincule os professores responsáveis'
      }
      actions={
        activeTab === 'polos' ? (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C]"
          >
            <Plus className="h-4 w-4" />
            Novo Polo
          </button>
        ) : undefined
      }
    >
      <HubTabs
        tabs={[
          { id: 'polos', label: 'Polos', icon: Building2 },
          { id: 'horarios', label: 'Horários de Aula', icon: CalendarClock },
        ]}
        activeTab={activeTab}
        onChange={handleTabChange}
      />

      {activeTab === 'horarios' ? (
        <ProfessorSchedulesPage embedded />
      ) : loading ? (
        <CardSkeleton rows={4} />
      ) : polos.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="Nenhum polo cadastrado"
          description="Crie o primeiro polo da rede para vincular professores e matricular alunos."
          action={
            <button
              type="button"
              onClick={openCreate}
              className="min-h-11 rounded-xl bg-[#C81E1E] px-5 py-2.5 text-sm font-bold text-white"
            >
              Criar Primeiro Polo
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {polos.map((polo) => (
            <div
              key={polo.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900">{polo.name}</h2>
                  <span
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                      polo.active
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-slate-300 bg-slate-100 text-slate-600'
                    }`}
                  >
                    {polo.active ? 'Ativo' : 'Inativo'}
                  </span>
                </div>

                <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-600">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>{polo.address}</span>
                </p>

                {polo.notes ? (
                  <div className="mt-2.5 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    <span className="font-semibold text-slate-700">Obs.: </span>
                    <span className="whitespace-pre-line">{polo.notes}</span>
                  </div>
                ) : null}

                <div className="mt-4 flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-700">
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="h-4 w-4 text-slate-400" />
                    <span className="tabular-nums">{polo.activeStudentsCount} alunos ativos</span>
                  </span>
                  {polo.isBillingExempt ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-blue-700">
                      <Wallet className="h-3 w-3" />
                      Isento de mensalidade
                    </span>
                  ) : polo.monthlyFee !== undefined &&
                    polo.monthlyFee !== null &&
                    polo.monthlyFee > 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                      <Wallet className="h-3 w-3" />
                      Mensalidade: {formatBRL(polo.monthlyFee)}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                      <Wallet className="h-3 w-3 text-slate-400" />
                      Mensalidade: Plano padrão
                    </span>
                  )}
                </div>

                <div className="mt-3">
                  <p className="text-[11px] font-semibold text-slate-500 uppercase">
                    Professores Responsáveis
                  </p>
                  {polo.professorSummaries.length === 0 ? (
                    <p className="mt-1 text-xs text-amber-700">Nenhum professor vinculado</p>
                  ) : (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {polo.professorSummaries.map((prof) => (
                        <span
                          key={prof.uid}
                          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-800"
                        >
                          {prof.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => openEdit(polo)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(polo)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Excluir
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingPolo ? 'Editar Polo' : 'Cadastrar Novo Polo'}
        size="md"
      >
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Nome do Polo *
            </label>
            <input
              type="text"
              {...register('name')}
              placeholder="Ex: Matriz Centro"
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            {errors.name ? <p className="mt-1 text-xs text-red-600">{errors.name.message}</p> : null}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Endereço *</label>
            <input
              type="text"
              {...register('address')}
              placeholder="Rua, número, bairro, cidade"
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            {errors.address ? (
              <p className="mt-1 text-xs text-red-600">{errors.address.message}</p>
            ) : null}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Observações (opcional)
            </label>
            <textarea
              rows={2}
              {...register('notes')}
              placeholder="Ex: Horário do tatame, ponto de referência, contato local..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            {errors.notes ? (
              <p className="mt-1 text-xs text-red-600">{errors.notes.message}</p>
            ) : null}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
            <p className="text-xs font-bold text-slate-700 uppercase">Mensalidade do Polo</p>
            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={isBillingExempt}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setValue('isBillingExempt', checked, { shouldValidate: true });
                  if (checked) {
                    setValue('monthlyFee', null, { shouldValidate: true });
                  }
                }}
                className="h-4 w-4 accent-[#C81E1E]"
              />
              Polo isento de mensalidade (gratuito / projeto social)
            </label>

            {isBillingExempt ? (
              <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
                Os alunos vinculados a este polo serão considerados isentos automaticamente na
                geração de mensalidades e no pagamento.
              </p>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Valor da Mensalidade do Polo (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  {...register('monthlyFee', {
                    setValueAs: (v) =>
                      v === '' || v === null || v === undefined ? null : Number(v),
                  })}
                  placeholder="Deixe vazio para usar o plano padrão da academia"
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
                {errors.monthlyFee ? (
                  <p className="mt-1 text-xs text-red-600">{errors.monthlyFee.message}</p>
                ) : null}
              </div>
            )}
          </div>

          <label className="flex items-center gap-2.5 text-sm font-medium text-slate-800">
            <input type="checkbox" {...register('active')} className="h-4 w-4 accent-[#C81E1E]" />
            Polo ativo na rede
          </label>

          <div>
            <p className="mb-2 text-xs font-semibold text-slate-700">
              Professores Vinculados
            </p>
            {professors.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                Cadastre professores na aba "Usuários & Cargos" para vinculá-los aqui.
              </p>
            ) : (
              <div className="max-h-44 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-3">
                {professors.map((prof) => (
                  <label
                    key={prof.uid}
                    className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 hover:bg-slate-50"
                  >
                    <span className="text-sm font-medium text-slate-800">
                      {prof.name}
                      {prof.role === 'admin' ? (
                        <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 uppercase">
                          Admin
                        </span>
                      ) : null}
                    </span>
                    <input
                      type="checkbox"
                      checked={selectedProfIds.includes(prof.uid)}
                      onChange={() => toggleProfessor(prof.uid)}
                      className="h-4 w-4 accent-[#C81E1E]"
                    />
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-11 rounded-xl bg-[#C81E1E] px-5 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
            >
              {isSubmitting ? 'Salvando...' : editingPolo ? 'Salvar Polo' : 'Criar Polo'}
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
