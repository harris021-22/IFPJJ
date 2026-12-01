import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { LogOut, Send } from 'lucide-react';
import { BELT_OPTIONS, BRAND } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import { getTodayDateString } from '../../lib/dates';
import {
  studentOnboardingSchema,
  type StudentOnboardingValues,
} from '../../schemas/student';
import { listActivePolos } from '../../services/polos';
import { submitStudentOnboarding } from '../../services/students';
import type { Polo } from '../../types/models';
import { useToast } from '../../components/ui/Toast';

export function OnboardingPage() {
  const { user, userProfile, logout, setStudentProfileDirect } = useAuth();
  const { showToast } = useToast();
  const [polos, setPolos] = useState<Polo[]>([]);
  const [loadingPolos, setLoadingPolos] = useState(true);

  const today = getTodayDateString();

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<StudentOnboardingValues>({
    resolver: zodResolver(studentOnboardingSchema),
    defaultValues: {
      fullName: userProfile?.name || '',
      email: userProfile?.email || user?.email || '',
      phone: '',
      birthDate: '2000-01-01',
      emergencyContact: '',
      poloId: '',
      professorId: '',
      currentBelt: 'branca',
      stripes: 0,
      currentBeltDate: today,
    },
  });

  useEffect(() => {
    let active = true;
    listActivePolos()
      .then((list) => {
        if (!active) return;
        setPolos(list);
        if (list.length > 0) {
          setValue('poloId', list[0].id);
          const firstProf =
            list[0].professorSummaries[0]?.uid ?? list[0].professorIds[0] ?? '';
          setValue('professorId', firstProf);
        }
      })
      .catch(() => {
        if (active) showToast('Erro ao carregar lista de polos.', 'error');
      })
      .finally(() => {
        if (active) setLoadingPolos(false);
      });

    return () => {
      active = false;
    };
  }, [setValue, showToast]);

  const selectedPoloId = watch('poloId');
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

  const onSubmit = async (values: StudentOnboardingValues) => {
    if (!user) return;
    try {
      const created = await submitStudentOnboarding(user.uid, values);
      setStudentProfileDirect(created);
      showToast('Pré-cadastro enviado! Aguarde a aprovação do seu professor.', 'success');
    } catch {
      showToast('Não foi possível enviar seu pré-cadastro. Tente novamente.', 'error');
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] px-4 py-8">
      <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6 flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <img
              src="/icons/logo.png"
              alt={BRAND.shortName}
              className="h-12 w-12 rounded-full bg-white object-contain shadow-xs"
            />
            <div>
              <h1 className="text-xl font-extrabold text-slate-900">
                Ficha de Pré-Cadastro do Aluno
              </h1>
              <p className="text-xs text-slate-500">
                Escolha sua academia/polo e professor para liberar seu check-in no tatame.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => logout()}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sair
          </button>
        </div>

        {loadingPolos ? (
          <p className="py-8 text-center text-sm text-slate-500">Carregando academias...</p>
        ) : polos.length === 0 ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            Nenhum polo ativo foi cadastrado ainda pela administração. Procure seu professor ou
            tente novamente mais tarde.
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nome Completo *
                </label>
                <input
                  type="text"
                  {...register('fullName')}
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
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
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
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
                  placeholder="(11) 99999-9999"
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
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
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
                />
                {errors.birthDate ? (
                  <p className="mt-1 text-xs text-red-600">{errors.birthDate.message}</p>
                ) : null}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Contato de Emergência *
                </label>
                <input
                  type="text"
                  {...register('emergencyContact')}
                  placeholder="Nome e telefone"
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
                />
                {errors.emergencyContact ? (
                  <p className="mt-1 text-xs text-red-600">{errors.emergencyContact.message}</p>
                ) : null}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Polo / Academia *
                </label>
                <select
                  {...register('poloId')}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900"
                >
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
                  Professor Responsável *
                </label>
                <select
                  {...register('professorId')}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900"
                >
                  {professorOptions.map((prof) => (
                    <option key={prof.uid} value={prof.uid}>
                      {prof.name}
                    </option>
                  ))}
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
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900"
                >
                  {BELT_OPTIONS.map((b) => (
                    <option key={b.value} value={b.value}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Graus (0–4)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={4}
                    {...register('stripes', { valueAsNumber: true })}
                    className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Data da Graduação *
                  </label>
                  <input
                    type="date"
                    {...register('currentBeltDate')}
                    className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#C81E1E] px-5 py-3 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              {isSubmitting ? 'Enviando...' : 'Enviar para Aprovação do Professor'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
