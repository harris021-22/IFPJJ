import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useForm, type FieldErrors } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Camera, Crop, LogOut, Send } from 'lucide-react';
import { BELT_OPTIONS, BRAND } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import {
  compressAvatarImage,
  uploadUserAvatar,
  validateAvatarFile,
  type AvatarCropRect,
} from '../../lib/avatar';
import {
  getTodayDateString,
  isAdultFromBirthDate,
  isMinorFromBirthDate,
} from '../../lib/dates';
import {
  studentOnboardingSchema,
  type StudentOnboardingValues,
} from '../../schemas/student';
import { listActivePolos } from '../../services/polos';
import { submitStudentOnboarding } from '../../services/students';
import type { Polo } from '../../types/models';
import { AvatarCropModal } from '../../components/ui/AvatarCropModal';
import { StudentAvatar } from '../../components/ui/StudentAvatar';
import { useToast } from '../../components/ui/Toast';

export function OnboardingPage() {
  const { user, userProfile, logout, setStudentProfileDirect } = useAuth();
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [polos, setPolos] = useState<Polo[]>([]);
  const [loadingPolos, setLoadingPolos] = useState(true);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [cropModalFile, setCropModalFile] = useState<File | null>(null);
  const [lastOriginalFile, setLastOriginalFile] = useState<File | null>(null);

  const today = getTodayDateString();

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<StudentOnboardingValues>({
    resolver: zodResolver(studentOnboardingSchema),
    defaultValues: {
      photoUrl: userProfile?.photoUrl ?? '',
      fullName: userProfile?.name || '',
      email: userProfile?.email || user?.email || '',
      phone: '',
      birthDate: '',
      gender: '',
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

  const watchedPhotoUrl = watch('photoUrl');
  const watchedFullName = watch('fullName');
  const watchedBirthDate = watch('birthDate');
  const isMinor = isMinorFromBirthDate(watchedBirthDate);
  const isAdult = isAdultFromBirthDate(watchedBirthDate);

  useEffect(() => {
    if (!isMinor && errors.emergencyContact) {
      clearErrors('emergencyContact');
    }
  }, [isMinor, errors.emergencyContact, clearErrors]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      validateAvatarFile(file);
      setCropModalFile(file);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Arquivo de imagem inválido.';
      showToast(msg, 'error');
    }
  };

  const handleConfirmCrop = async (crop: AvatarCropRect) => {
    if (!cropModalFile) return;

    setProcessingPhoto(true);
    try {
      const uploadedUrl = user?.uid
        ? await uploadUserAvatar(user.uid, cropModalFile, crop)
        : await compressAvatarImage(cropModalFile, crop);
      setValue('photoUrl', uploadedUrl, { shouldValidate: true });
      setLastOriginalFile(cropModalFile);
      setCropModalFile(null);
      showToast('Foto ajustada com sucesso!', 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao processar a imagem.';
      showToast(msg, 'error');
    } finally {
      setProcessingPhoto(false);
    }
  };

  const handleInvalidSubmit = (formErrors: FieldErrors<StudentOnboardingValues>) => {
    const firstError = Object.values(formErrors).find((item) => item?.message);
    showToast(
      firstError?.message
        ? String(firstError.message)
        : 'Confira os campos obrigatórios antes de enviar o pré-cadastro.',
      'error',
    );
  };

  const onSubmit = async (values: StudentOnboardingValues) => {
    if (!user) return;
    try {
      const created = await submitStudentOnboarding(user.uid, values);
      setStudentProfileDirect(created);
      showToast('Pré-cadastro enviado! Aguarde a aprovação do seu professor.', 'success');
    } catch (err: unknown) {
      console.error('Erro ao enviar pré-cadastro:', err);
      const code = (err as { code?: string })?.code ?? '';
      showToast(
        code === 'permission-denied' || code === 'firestore/permission-denied'
          ? 'Sem permissão para salvar o pré-cadastro no momento. Recarregue e tente novamente.'
          : 'Não foi possível enviar seu pré-cadastro. Tente novamente.',
        'error',
      );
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
          <form onSubmit={handleSubmit(onSubmit, handleInvalidSubmit)} className="space-y-4">
            <input type="hidden" {...register('photoUrl')} />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />

            <div
              className={`rounded-2xl border p-4 ${
                errors.photoUrl
                  ? 'border-red-300 bg-red-50/50'
                  : 'border-slate-200 bg-slate-50/80'
              }`}
            >
              <div className="flex flex-col items-center gap-4 sm:flex-row">
                <StudentAvatar
                  name={watchedFullName || userProfile?.name || 'Aluno'}
                  photoUrl={watchedPhotoUrl || null}
                  size="xl"
                />
                <div className="flex-1 text-center sm:text-left">
                  <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                    <span className="text-sm font-bold text-slate-900">Foto de Perfil *</span>
                    <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-bold text-[#C81E1E]">
                      Obrigatória
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    Envie uma foto nítida do seu rosto. Ela aparecerá no seu perfil e ajudará o
                    professor a identificar você na aprovação.
                  </p>
                  <div className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
                    <button
                      type="button"
                      disabled={processingPhoto}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
                    >
                      <Camera className="h-4 w-4" />
                      {processingPhoto
                        ? 'Processando foto...'
                        : watchedPhotoUrl
                          ? 'Trocar Foto'
                          : 'Escolher / Tirar Foto'}
                    </button>
                    {lastOriginalFile ? (
                      <button
                        type="button"
                        disabled={processingPhoto}
                        onClick={() => setCropModalFile(lastOriginalFile)}
                        className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
                      >
                        <Crop className="h-4 w-4" />
                        Ajustar enquadramento
                      </button>
                    ) : null}
                  </div>
                  {errors.photoUrl ? (
                    <p className="mt-2 text-xs font-semibold text-red-600">
                      {errors.photoUrl.message}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>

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
                  Sexo (Categoria de Competição)
                </label>
                <select
                  {...register('gender')}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900"
                >
                  <option value="">Não informar agora</option>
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
                  placeholder={
                    isMinor
                      ? 'Nome e telefone do responsável'
                      : 'Nome e telefone (opcional para maiores de 18 anos)'
                  }
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
                />
                {errors.emergencyContact ? (
                  <p className="mt-1 text-xs text-red-600">{errors.emergencyContact.message}</p>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-500">
                    {isAdult
                      ? 'Opcional para maiores de 18 anos.'
                      : 'Obrigatório apenas para menores de 18 anos.'}
                  </p>
                )}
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
              disabled={isSubmitting || processingPhoto}
              className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#C81E1E] px-5 py-3 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              {isSubmitting ? 'Enviando...' : 'Enviar para Aprovação do Professor'}
            </button>
          </form>
        )}
      </div>

      <AvatarCropModal
        open={Boolean(cropModalFile)}
        file={cropModalFile}
        confirming={processingPhoto}
        onCancel={() => setCropModalFile(null)}
        onConfirm={handleConfirmCrop}
      />
    </div>
  );
}
