import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { BELT_OPTIONS, getMaxStripesForBelt } from '../../config/brand';
import { getTodayDateString } from '../../lib/dates';
import { beltPromotionSchema, type BeltPromotionValues } from '../../schemas/student';
import type { Student } from '../../types/models';
import { Modal } from '../ui/Modal';

interface BeltPromotionModalProps {
  open: boolean;
  onClose: () => void;
  student: Student | null;
  onPromote: (values: BeltPromotionValues) => Promise<void>;
}

export function BeltPromotionModal({
  open,
  onClose,
  student,
  onPromote,
}: BeltPromotionModalProps) {
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<BeltPromotionValues>({
    resolver: zodResolver(beltPromotionSchema),
    defaultValues: {
      belt: 'branca',
      stripes: 0,
      date: getTodayDateString(),
      resetClassesCounter: false,
      notes: '',
    },
  });

  useEffect(() => {
    if (!open || !student) return;
    const maxForBelt = getMaxStripesForBelt(student.currentBelt);
    reset({
      belt: student.currentBelt,
      stripes: Math.min(maxForBelt, student.stripes + 1),
      date: getTodayDateString(),
      resetClassesCounter: false,
      notes: '',
    });
  }, [open, student, reset]);

  const watchedBelt = watch('belt');
  const maxStripes = getMaxStripesForBelt(watchedBelt);

  useEffect(() => {
    const currentStripes = watch('stripes');
    if (Number.isFinite(currentStripes) && currentStripes > maxStripes) {
      setValue('stripes', maxStripes);
    }
  }, [maxStripes, setValue, watch]);

  if (!student) return null;

  const submitForm = async (values: BeltPromotionValues) => {
    await onPromote(values);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Registrar Graduação"
      subtitle={`Integrante: ${student.fullName}`}
      size="md"
    >
      <form onSubmit={handleSubmit(submitForm)} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Nova Faixa</label>
            <select
              {...register('belt')}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {BELT_OPTIONS.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Graus (0 a {maxStripes})
            </label>
            <input
              type="number"
              min={0}
              max={maxStripes}
              {...register('stripes', { valueAsNumber: true })}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            {errors.stripes ? (
              <p className="mt-1 text-xs text-red-600">{errors.stripes.message}</p>
            ) : null}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Data Exata da Graduação *
          </label>
          <input
            type="date"
            {...register('date')}
            className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
          />
          {errors.date ? <p className="mt-1 text-xs text-red-600">{errors.date.message}</p> : null}
        </div>

        <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
          <input
            type="checkbox"
            {...register('resetClassesCounter')}
            className="mt-0.5 h-4 w-4 accent-[#C81E1E]"
          />
          <span>
            <strong className="block font-semibold text-slate-900">
              Zerar contador de aulas na faixa
            </strong>
            Marque esta opção quando houver troca de faixa (ex.: Branca para Azul).
          </span>
        </label>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Observações (opcional)
          </label>
          <textarea
            rows={2}
            {...register('notes')}
            placeholder="Ex.: Exame de faixa de fim de ano"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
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
            className="min-h-11 rounded-xl bg-[#C81E1E] px-5 py-2 text-sm font-semibold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
          >
            {isSubmitting ? 'Registrando...' : 'Confirmar Graduação'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
