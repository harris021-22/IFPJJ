import { useEffect, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { BELT_OPTIONS, getMaxStripesForBelt } from '../../config/brand';
import {
  getTodayDateString,
  isAdultFromBirthDate,
  isMinorFromBirthDate,
} from '../../lib/dates';
import { memberProfileSchema, studentSchema, type StudentFormValues } from '../../schemas/student';
import type { Polo, Student } from '../../types/models';
import { Modal } from '../ui/Modal';

interface StudentFormModalProps {
  open: boolean;
  onClose: () => void;
  student: Student | null;
  polos: Polo[];
  defaultPoloId?: string;
  isStaffMember?: boolean;
  memberRoleLabel?: string;
  onSubmitValues: (values: StudentFormValues) => Promise<void>;
}

export function StudentFormModal({
  open,
  onClose,
  student,
  polos,
  defaultPoloId,
  isStaffMember = false,
  memberRoleLabel,
  onSubmitValues,
}: StudentFormModalProps) {
  const today = getTodayDateString();

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<StudentFormValues>({
    resolver: zodResolver(isStaffMember ? memberProfileSchema : studentSchema),
    defaultValues: {
      fullName: '',
      email: '',
      phone: '',
      birthDate: '2000-01-01',
      gender: '',
      emergencyContact: '',
      poloId: defaultPoloId || polos[0]?.id || '',
      professorId: '',
      status: 'ativo',
      currentBelt: 'branca',
      stripes: 0,
      currentBeltDate: today,
      paymentStatus: 'pendente',
      dueDay: 5,
      enrolledAt: today,
    },
  });

  useEffect(() => {
    if (!open) return;
    if (student) {
      const hasExistingPolo = Boolean(student.poloId && polos.some((p) => p.id === student.poloId));
      const resolvedPoloId = isStaffMember
        ? (hasExistingPolo ? student.poloId : defaultPoloId || '')
        : (hasExistingPolo ? student.poloId : '') || defaultPoloId || polos[0]?.id || '';
      const resolvedPolo = polos.find((p) => p.id === resolvedPoloId);
      const validExistingProfessor =
        hasExistingPolo &&
        student.professorId &&
        resolvedPolo?.professorIds.includes(student.professorId);
      const resolvedProfessorId =
        (validExistingProfessor ? student.professorId : '') ||
        resolvedPolo?.professorSummaries[0]?.uid ||
        resolvedPolo?.professorIds[0] ||
        '';
      reset({
        fullName: student.fullName,
        email: student.email,
        phone: student.phone || '',
        birthDate: student.birthDate || '2000-01-01',
        gender: student.gender ?? '',
        emergencyContact: student.emergencyContact || '',
        poloId: resolvedPoloId,
        professorId: resolvedProfessorId,
        status: student.status,
        currentBelt: student.currentBelt,
        stripes: student.stripes,
        currentBeltDate: student.currentBeltDate || today,
        paymentStatus:
          student.paymentStatus === 'bolsista' ||
          student.paymentStatus === 'pago' ||
          student.paymentStatus === 'pendente' ||
          student.paymentStatus === 'atrasado'
            ? student.paymentStatus
            : 'pendente',
        dueDay: student.dueDay || 5,
        enrolledAt: student.enrolledAt || today,
      });
    } else {
      const initialPoloId = defaultPoloId || polos[0]?.id || '';
      const initialPolo = polos.find((p) => p.id === initialPoloId);
      reset({
        fullName: '',
        email: '',
        phone: '',
        birthDate: '2000-01-01',
        gender: '',
        emergencyContact: '',
        poloId: initialPoloId,
        professorId: initialPolo?.professorSummaries[0]?.uid ?? initialPolo?.professorIds[0] ?? '',
        status: 'ativo',
        currentBelt: 'branca',
        stripes: 0,
        currentBeltDate: today,
        paymentStatus: 'pendente',
        dueDay: 5,
        enrolledAt: today,
      });
    }
  }, [open, student, polos, defaultPoloId, reset, today]);

  const selectedPoloId = watch('poloId');
  const watchedBelt = watch('currentBelt');
  const watchedBirthDate = watch('birthDate');
  const isMinor = isMinorFromBirthDate(watchedBirthDate);
  const isAdult = isAdultFromBirthDate(watchedBirthDate);
  const maxStripes = getMaxStripesForBelt(watchedBelt);

  useEffect(() => {
    if (!isMinor && errors.emergencyContact) {
      clearErrors('emergencyContact');
    }
  }, [isMinor, errors.emergencyContact, clearErrors]);

  useEffect(() => {
    const currentStripes = watch('stripes');
    if (Number.isFinite(currentStripes) && currentStripes > maxStripes) {
      setValue('stripes', maxStripes);
    }
  }, [maxStripes, setValue, watch]);

  const selectedPolo = useMemo(
    () => polos.find((p) => p.id === selectedPoloId) ?? null,
    [polos, selectedPoloId],
  );

  const professorOptions = useMemo(() => {
    if (!selectedPolo) return [];
    if (selectedPolo.professorSummaries.length > 0) {
      return selectedPolo.professorSummaries;
    }
    return selectedPolo.professorIds.map((uid) => ({ uid, name: 'Professor' }));
  }, [selectedPolo]);

  useEffect(() => {
    if (professorOptions.length > 0) {
      const currentProf = watch('professorId');
      if (!professorOptions.some((p) => p.uid === currentProf)) {
        setValue('professorId', professorOptions[0].uid);
      }
    }
  }, [professorOptions, setValue, watch]);

  const submitForm = async (values: StudentFormValues) => {
    await onSubmitValues(values);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        isStaffMember
          ? `Ficha Completa${memberRoleLabel ? ` — ${memberRoleLabel}` : ''}`
          : student
            ? 'Editar Aluno'
            : 'Cadastrar Novo Aluno'
      }
      subtitle="Preencha os dados cadastrais, contato, faixa, graus e vínculo no polo."
      size="xl"
    >
      <form onSubmit={handleSubmit(submitForm)} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Nome Completo *
            </label>
            <input
              type="text"
              {...register('fullName')}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
              placeholder="Ex: João Pedro Silva"
            />
            {errors.fullName ? (
              <p className="mt-1 text-xs text-red-600">{errors.fullName.message}</p>
            ) : null}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">E-mail *</label>
            <input
              type="email"
              {...register('email')}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
              placeholder="aluno@email.com"
            />
            {errors.email ? (
              <p className="mt-1 text-xs text-red-600">{errors.email.message}</p>
            ) : null}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Telefone / WhatsApp *
            </label>
            <input
              type="tel"
              {...register('phone')}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
              placeholder="(11) 99999-9999"
            />
            {errors.phone ? (
              <p className="mt-1 text-xs text-red-600">{errors.phone.message}</p>
            ) : null}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Data de Nascimento *
            </label>
            <input
              type="date"
              {...register('birthDate')}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            {errors.birthDate ? (
              <p className="mt-1 text-xs text-red-600">{errors.birthDate.message}</p>
            ) : null}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Sexo (Categoria)
            </label>
            <select
              {...register('gender')}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">Não informado</option>
              <option value="masculino">Masculino</option>
              <option value="feminino">Feminino</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {isMinor
                ? 'Contato de Emergência *'
                : isAdult
                  ? 'Contato de Emergência (opcional)'
                  : 'Contato de Emergência'}
            </label>
            <input
              type="text"
              {...register('emergencyContact')}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
              placeholder={
                isMinor
                  ? 'Nome e telefone do responsável'
                  : 'Nome e telefone (opcional para >18 anos)'
              }
            />
            {errors.emergencyContact ? (
              <p className="mt-1 text-xs text-red-600">{errors.emergencyContact.message}</p>
            ) : (
              <p className="mt-1 text-[11px] text-slate-500">
                {isAdult
                  ? 'Opcional para maiores de 18 anos.'
                  : 'Obrigatório para menores de 18 anos.'}
              </p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Polo {isStaffMember ? '(opcional)' : '*'}
            </label>
            <select
              {...register('poloId')}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {isStaffMember ? <option value="">Sem polo específico / Global</option> : null}
              {polos.map((polo) => (
                <option key={polo.id} value={polo.id}>
                  {polo.name}
                </option>
              ))}
            </select>
            {errors.poloId ? (
              <p className="mt-1 text-xs text-red-600">{errors.poloId.message}</p>
            ) : null}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Professor Responsável {isStaffMember ? '(opcional)' : '*'}
            </label>
            <select
              {...register('professorId')}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {isStaffMember ? <option value="">Sem professor vinculado</option> : null}
              {professorOptions.length === 0 ? (
                <option value="">Sem professor vinculado ao polo</option>
              ) : (
                professorOptions.map((prof) => (
                  <option key={prof.uid} value={prof.uid}>
                    {prof.name}
                  </option>
                ))
              )}
            </select>
            {errors.professorId ? (
              <p className="mt-1 text-xs text-red-600">{errors.professorId.message}</p>
            ) : null}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Faixa Atual *
            </label>
            <select
              {...register('currentBelt')}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {BELT_OPTIONS.map((belt) => (
                <option key={belt.value} value={belt.value}>
                  {belt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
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
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Data da Graduação *
              </label>
              <input
                type="date"
                {...register('currentBeltDate')}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              {errors.currentBeltDate ? (
                <p className="mt-1 text-xs text-red-600">{errors.currentBeltDate.message}</p>
              ) : null}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Status da Matrícula
            </label>
            <select
              {...register('status')}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="ativo">Ativo</option>
              <option value="inativo">Inativo</option>
              <option value="pendente_aprovacao">Pendente de Aprovação</option>
            </select>
          </div>

          {!selectedPolo?.isBillingExempt ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Situação Financeira
                </label>
                <select
                  {...register('paymentStatus')}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="pago">Pago</option>
                  <option value="pendente">Pendente</option>
                  <option value="atrasado">Atrasado</option>
                  <option value="bolsista">Bolsista</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Dia Venc. (1–28)
                </label>
                <input
                  type="number"
                  min={1}
                  max={28}
                  {...register('dueDay', { valueAsNumber: true })}
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-600">
              Este polo é <strong>isento de mensalidade</strong> — sem cobranças ou status financeiro.
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Data de Matrícula
            </label>
            <input
              type="date"
              {...register('enrolledAt')}
              className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
        </div>

        <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="min-h-11 rounded-xl bg-[#C81E1E] px-5 py-2 text-sm font-semibold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
          >
            {isSubmitting ? 'Salvando...' : student ? 'Salvar Alterações' : 'Cadastrar Aluno'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
