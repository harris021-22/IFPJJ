import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { BRAND } from '../../config/brand';
import { getCurrentMonthString, getTodayDateString } from '../../lib/dates';
import {
  generateMonthlyPaymentsSchema,
  recordPaymentSchema,
  singlePaymentSchema,
  type GenerateMonthlyPaymentsValues,
  type RecordPaymentValues,
  type SinglePaymentValues,
} from '../../schemas/payment';
import type { Payment, Student } from '../../types/models';
import { Modal } from '../ui/Modal';

interface RecordPaymentModalProps {
  open: boolean;
  onClose: () => void;
  payment: Payment | null;
  onConfirm: (values: RecordPaymentValues) => Promise<void>;
}

export function RecordPaymentModal({
  open,
  onClose,
  payment,
  onConfirm,
}: RecordPaymentModalProps) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<RecordPaymentValues>({
    resolver: zodResolver(recordPaymentSchema),
    defaultValues: {
      amount: BRAND.defaultMonthlyFee,
      method: 'pix',
      paidAtDate: getTodayDateString(),
    },
  });

  useEffect(() => {
    if (!open || !payment) return;
    reset({
      amount: payment.amount || BRAND.defaultMonthlyFee,
      method: payment.method ?? 'pix',
      paidAtDate: payment.paidAt || getTodayDateString(),
    });
  }, [open, payment, reset]);

  if (!payment) return null;

  const submitForm = async (values: RecordPaymentValues) => {
    await onConfirm(values);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Registrar Pagamento"
      subtitle={`${payment.studentName} • Referência ${payment.referenceMonth}`}
      size="md"
    >
      <form onSubmit={handleSubmit(submitForm)} className="space-y-4">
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
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Forma de Pagamento *
          </label>
          <select
            {...register('method')}
            className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="pix">Pix</option>
            <option value="cartao">Cartão</option>
            <option value="dinheiro">Dinheiro</option>
            <option value="saldo_mp">Saldo MP</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Data do Pagamento *
          </label>
          <input
            type="date"
            {...register('paidAtDate')}
            className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
          />
          {errors.paidAtDate ? (
            <p className="mt-1 text-xs text-red-600">{errors.paidAtDate.message}</p>
          ) : null}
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
            className="min-h-11 rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {isSubmitting ? 'Confirmando...' : 'Confirmar Recebimento'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface GeneratePaymentsModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (values: GenerateMonthlyPaymentsValues) => Promise<void>;
}

export function GeneratePaymentsModal({
  open,
  onClose,
  onConfirm,
}: GeneratePaymentsModalProps) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<GenerateMonthlyPaymentsValues>({
    resolver: zodResolver(generateMonthlyPaymentsSchema),
    defaultValues: {
      referenceMonth: getCurrentMonthString(),
      defaultAmount: BRAND.defaultMonthlyFee,
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        referenceMonth: getCurrentMonthString(),
        defaultAmount: BRAND.defaultMonthlyFee,
      });
    }
  }, [open, reset]);

  const submitForm = async (values: GenerateMonthlyPaymentsValues) => {
    await onConfirm(values);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Gerar Mensalidades do Mês"
      subtitle="Cria cobranças para os alunos ativos que ainda não possuem lançamento no mês."
      size="md"
    >
      <form onSubmit={handleSubmit(submitForm)} className="space-y-4">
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
            Valor Padrão da Mensalidade (R$) *
          </label>
          <input
            type="number"
            step="0.01"
            {...register('defaultAmount', { valueAsNumber: true })}
            className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
          />
          {errors.defaultAmount ? (
            <p className="mt-1 text-xs text-red-600">{errors.defaultAmount.message}</p>
          ) : null}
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
            className="min-h-11 rounded-xl bg-[#C81E1E] px-5 py-2 text-sm font-semibold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
          >
            {isSubmitting ? 'Gerando...' : 'Gerar Cobranças'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface DirectStudentPaymentModalProps {
  open: boolean;
  onClose: () => void;
  student: Student | null;
  onConfirm: (values: SinglePaymentValues) => Promise<void>;
}

export function DirectStudentPaymentModal({
  open,
  onClose,
  student,
  onConfirm,
}: DirectStudentPaymentModalProps) {
  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<SinglePaymentValues>({
    resolver: zodResolver(singlePaymentSchema),
    defaultValues: {
      referenceMonth: getCurrentMonthString(),
      amount: BRAND.defaultMonthlyFee,
      status: 'pago',
      method: 'pix',
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        referenceMonth: getCurrentMonthString(),
        amount: BRAND.defaultMonthlyFee,
        status: 'pago',
        method: 'pix',
      });
    }
  }, [open, reset]);

  if (!student) return null;

  const statusVal = watch('status');

  const submitForm = async (values: SinglePaymentValues) => {
    await onConfirm(values);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Lançar Pagamento do Aluno"
      subtitle={student.fullName}
      size="md"
    >
      <form onSubmit={handleSubmit(submitForm)} className="space-y-4">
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
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Status</label>
            <select
              {...register('status')}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="pago">Pago</option>
              <option value="pendente">Pendente</option>
              <option value="atrasado">Atrasado</option>
              <option value="bolsista">Bolsista</option>
            </select>
          </div>
          {statusVal === 'pago' ? (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Forma de Pagamento
              </label>
              <select
                {...register('method')}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="pix">Pix</option>
                <option value="cartao">Cartão</option>
                <option value="dinheiro">Dinheiro</option>
                <option value="saldo_mp">Saldo MP</option>
              </select>
            </div>
          ) : null}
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
            className="min-h-11 rounded-xl bg-[#C81E1E] px-5 py-2 text-sm font-semibold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
          >
            {isSubmitting ? 'Salvando...' : 'Salvar Lançamento'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
