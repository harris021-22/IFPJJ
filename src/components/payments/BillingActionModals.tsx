import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { BRAND } from '../../config/brand';
import { getBrasiliaDateParts } from '../../lib/billing';
import {
  cashPaymentSchema,
  manualOverrideSchema,
  planSchema,
  scholarshipSchema,
  type CashPaymentFormValues,
  type ManualOverrideFormValues,
  type PlanFormValues,
  type ScholarshipFormValues,
} from '../../schemas/billing';
import type { Plan, Polo } from '../../types/models';
import { Modal } from '../ui/Modal';

interface PlanFormModalProps {
  open: boolean;
  onClose: () => void;
  plan: Plan | null;
  polos: Polo[];
  onSave: (values: PlanFormValues) => Promise<void>;
}

export function PlanFormModal({ open, onClose, plan, polos, onSave }: PlanFormModalProps) {
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PlanFormValues>({
    resolver: zodResolver(planSchema),
    defaultValues: {
      name: BRAND.defaultPlanName,
      description: '',
      amount: BRAND.defaultMonthlyFee,
      interval: 'monthly',
      active: true,
      isDefault: false,
      poloIds: [],
    },
  });

  useEffect(() => {
    if (!open) return;
    if (plan) {
      reset({
        name: plan.name,
        description: plan.description,
        amount: plan.amount,
        interval: plan.interval,
        active: plan.active,
        isDefault: plan.isDefault,
        poloIds: plan.poloIds ?? [],
      });
    } else {
      reset({
        name: '',
        description: '',
        amount: BRAND.defaultMonthlyFee,
        interval: 'monthly',
        active: true,
        isDefault: false,
        poloIds: [],
      });
    }
  }, [open, plan, reset]);

  const selectedPolos = watch('poloIds') ?? [];
  const togglePolo = (id: string) => {
    if (selectedPolos.includes(id)) {
      setValue(
        'poloIds',
        selectedPolos.filter((p) => p !== id),
      );
    } else {
      setValue('poloIds', [...selectedPolos, id]);
    }
  };

  const submit = async (values: PlanFormValues) => {
    await onSave(values);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={plan ? 'Editar Plano' : 'Criar Novo Plano'}
      subtitle="Defina o valor e ciclo da mensalidade (aplicável a toda a rede ou polos específicos)."
      size="lg"
    >
      <form onSubmit={handleSubmit(submit)} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Nome do Plano *
            </label>
            <input
              type="text"
              {...register('name')}
              placeholder="Ex: Plano Mensal IFPJJ"
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            {errors.name ? <p className="mt-1 text-xs text-red-600">{errors.name.message}</p> : null}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Valor (R$) *</label>
            <input
              type="number"
              step="0.01"
              {...register('amount', { valueAsNumber: true })}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            {errors.amount ? (
              <p className="mt-1 text-xs text-red-600">{errors.amount.message}</p>
            ) : null}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Periodicidade</label>
            <select
              {...register('interval')}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="monthly">Mensal</option>
              <option value="quarterly">Trimestral</option>
              <option value="semiannual">Semestral</option>
              <option value="annual">Anual</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">Descrição</label>
            <input
              type="text"
              {...register('description')}
              placeholder="Ex: Acesso livre aos treinos do polo com vencimento dia 5"
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
        </div>

        {polos.length > 0 ? (
          <div>
            <p className="mb-1.5 text-xs font-semibold text-slate-700">
              Restringir a polos específicos (deixe todos desmarcados para valer em toda a rede)
            </p>
            <div className="flex flex-wrap gap-2">
              {polos.map((p) => {
                const checked = selectedPolos.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => togglePolo(p.id)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      checked
                        ? 'border-[#C81E1E] bg-red-50 text-[#C81E1E]'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {p.name}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap gap-4 pt-1">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800">
            <input type="checkbox" {...register('active')} className="h-4 w-4 rounded" />
            Plano ativo para novas assinaturas
          </label>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800">
            <input type="checkbox" {...register('isDefault')} className="h-4 w-4 rounded" />
            Definir como plano padrão da academia
          </label>
        </div>

        <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="min-h-11 rounded-xl bg-[#C81E1E] px-5 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
          >
            {isSubmitting ? 'Salvando...' : plan ? 'Salvar Plano' : 'Criar Plano'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface CashPaymentModalProps {
  open: boolean;
  onClose: () => void;
  memberName: string;
  defaultAmount: number;
  defaultMonth?: string;
  isProfessorActor: boolean;
  onConfirm: (values: CashPaymentFormValues) => Promise<void>;
}

export function CashPaymentModal({
  open,
  onClose,
  memberName,
  defaultAmount,
  defaultMonth,
  isProfessorActor,
  onConfirm,
}: CashPaymentModalProps) {
  const currentMonth = defaultMonth || getBrasiliaDateParts().yyyyMm;
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CashPaymentFormValues>({
    resolver: zodResolver(cashPaymentSchema),
    defaultValues: { referenceMonth: currentMonth, amount: defaultAmount, notes: '' },
  });

  useEffect(() => {
    if (open) {
      reset({
        referenceMonth: defaultMonth || getBrasiliaDateParts().yyyyMm,
        amount: defaultAmount || BRAND.defaultMonthlyFee,
        notes: '',
      });
    }
  }, [open, defaultAmount, defaultMonth, reset]);

  const submit = async (values: CashPaymentFormValues) => {
    await onConfirm(values);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Registrar Pagamento em Dinheiro"
      subtitle={memberName}
      size="md"
    >
      <form onSubmit={handleSubmit(submit)} className="space-y-4">
        {isProfessorActor ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
            Esta baixa libera o check-in do aluno na hora e registra o valor como{' '}
            <strong>pendente de repasse em dinheiro</strong> para conferência do Administrador.
          </p>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Mês de Referência *
            </label>
            <input
              type="month"
              {...register('referenceMonth')}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            {errors.referenceMonth ? (
              <p className="mt-1 text-xs text-red-600">{errors.referenceMonth.message}</p>
            ) : null}
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Valor Recebido (R$) *
            </label>
            <input
              type="number"
              step="0.01"
              {...register('amount', { valueAsNumber: true })}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            {errors.amount ? (
              <p className="mt-1 text-xs text-red-600">{errors.amount.message}</p>
            ) : null}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Observação</label>
          <input
            type="text"
            {...register('notes')}
            placeholder="Ex: Pago em espécie após o treino"
            className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
          />
        </div>

        <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="min-h-11 rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {isSubmitting ? 'Salvando...' : 'Confirmar Dinheiro'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface ScholarshipModalProps {
  open: boolean;
  onClose: () => void;
  memberName: string;
  onConfirm: (values: ScholarshipFormValues) => Promise<void>;
}

export function ScholarshipModal({
  open,
  onClose,
  memberName,
  onConfirm,
}: ScholarshipModalProps) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ScholarshipFormValues>({
    resolver: zodResolver(scholarshipSchema),
    defaultValues: { reason: '' },
  });

  useEffect(() => {
    if (open) reset({ reason: '' });
  }, [open, reset]);

  const submit = async (values: ScholarshipFormValues) => {
    await onConfirm(values);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Conceder Bolsa (Isenção)"
      subtitle={memberName}
      size="md"
    >
      <form onSubmit={handleSubmit(submit)} className="space-y-4">
        <p className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
          Membros bolsistas têm check-in liberado automaticamente e não recebem cobrança mensal. Se
          houver assinatura recorrente no cartão, ela será cancelada automaticamente.
        </p>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Motivo da Bolsa *
          </label>
          <input
            type="text"
            {...register('reason')}
            placeholder="Ex: Atleta bolsista / Projeto social / Auxiliar"
            className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
          />
          {errors.reason ? <p className="mt-1 text-xs text-red-600">{errors.reason.message}</p> : null}
        </div>
        <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="min-h-11 rounded-xl bg-blue-600 px-5 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {isSubmitting ? 'Salvando...' : 'Confirmar Bolsista'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface ManualOverrideModalProps {
  open: boolean;
  onClose: () => void;
  memberName: string;
  onConfirm: (values: ManualOverrideFormValues) => Promise<void>;
}

export function ManualOverrideModal({
  open,
  onClose,
  memberName,
  onConfirm,
}: ManualOverrideModalProps) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ManualOverrideFormValues>({
    resolver: zodResolver(manualOverrideSchema),
    defaultValues: { days: 2, reason: '' },
  });

  useEffect(() => {
    if (open) reset({ days: 2, reason: '' });
  }, [open, reset]);

  const submit = async (values: ManualOverrideFormValues) => {
    await onConfirm(values);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Liberação Temporária de Check-in"
      subtitle={memberName}
      size="md"
    >
      <form onSubmit={handleSubmit(submit)} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Dias liberados (1 a 30) *
          </label>
          <input
            type="number"
            min={1}
            max={30}
            {...register('days', { valueAsNumber: true })}
            className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
          />
          {errors.days ? <p className="mt-1 text-xs text-red-600">{errors.days.message}</p> : null}
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Motivo *</label>
          <input
            type="text"
            {...register('reason')}
            placeholder="Ex: Combinado pagamento na sexta-feira"
            className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
          />
          {errors.reason ? <p className="mt-1 text-xs text-red-600">{errors.reason.message}</p> : null}
        </div>
        <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="min-h-11 rounded-xl bg-[#0F172A] px-5 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {isSubmitting ? 'Liberando...' : 'Liberar Temporariamente'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
