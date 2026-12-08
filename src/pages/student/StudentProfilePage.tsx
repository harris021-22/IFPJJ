import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { useForm, type FieldErrors } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Bell,
  BellOff,
  Calendar,
  Camera,
  Crop,
  Phone,
  Ruler,
  Save,
  Scale,
  Send,
  ShieldAlert,
  UserCircle,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { usePushNotifications } from '../../contexts/PushNotificationsContext';
import {
  isBase64ImageUrl,
  uploadAvatarDataUrl,
  uploadUserAvatar,
  validateAvatarFile,
  type AvatarCropRect,
} from '../../lib/avatar';
import {
  formatDateBR,
  formatDurationSince,
  isAdultFromBirthDate,
  isMinorFromBirthDate,
} from '../../lib/dates';
import {
  studentSelfProfileSchema,
  type StudentSelfProfileFormValues,
} from '../../schemas/student';
import { getStudentByUidOrEmail, updateStudentSelfProfile } from '../../services/students';
import { updateUserPhoto } from '../../services/users';
import type { AthleteGender, Student } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { CompetitionCategoryCard } from '../../components/students/CompetitionCategoryCard';
import { AvatarCropModal } from '../../components/ui/AvatarCropModal';
import { BeltBadge, BeltVisualBar } from '../../components/ui/BeltBadge';
import { RoleBadge } from '../../components/ui/StatusBadge';
import { StudentAvatar } from '../../components/ui/StudentAvatar';
import { useToast } from '../../components/ui/Toast';

export function StudentProfilePage() {
  const { userProfile, studentProfile, isPoloBillingExempt, refreshStudentProfile } = useAuth();
  const {
    supported: pushSupported,
    vapidConfigured,
    iosRequiresInstall,
    permission: pushPermission,
    isEnabledOnDevice,
    loading: pushLoading,
    sendingTest,
    preferences: pushPreferences,
    enablePush,
    disablePush,
    updatePreferences,
    sendTestPush,
  } = usePushNotifications();
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [linkedStudent, setLinkedStudent] = useState<Student | null>(studentProfile);
  const [photoUrl, setPhotoUrl] = useState<string | null>(
    studentProfile?.photoUrl ?? userProfile?.photoUrl ?? null,
  );
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [cropModalFile, setCropModalFile] = useState<File | null>(null);
  const [lastOriginalFile, setLastOriginalFile] = useState<File | null>(null);
  const [savingStaffPhoto, setSavingStaffPhoto] = useState(false);
  const [staffPhotoError, setStaffPhotoError] = useState<string | null>(null);

  const activeStudent = studentProfile ?? linkedStudent;

  // Para monitor/professor/admin que também possua cadastro de aluno, tenta vincular para sincronizar foto/medidas
  useEffect(() => {
    if (!userProfile) return;
    if (studentProfile) {
      setLinkedStudent(studentProfile);
      return;
    }
    let active = true;
    getStudentByUidOrEmail(userProfile.uid, userProfile.email)
      .then((found) => {
        if (active) setLinkedStudent(found);
      })
      .catch(() => {
        if (active) setLinkedStudent(null);
      });
    return () => {
      active = false;
    };
  }, [userProfile?.uid, userProfile?.email, studentProfile]);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<StudentSelfProfileFormValues>({
    resolver: zodResolver(studentSelfProfileSchema),
    defaultValues: {
      photoUrl: activeStudent?.photoUrl ?? userProfile?.photoUrl ?? '',
      phone: activeStudent?.phone ?? '',
      birthDate: activeStudent?.birthDate ?? '',
      gender: activeStudent?.gender ?? '',
      emergencyContact: activeStudent?.emergencyContact ?? '',
      weightKg:
        activeStudent?.weightKg !== null && activeStudent?.weightKg !== undefined
          ? String(activeStudent.weightKg)
          : '',
      heightCm:
        activeStudent?.heightCm !== null && activeStudent?.heightCm !== undefined
          ? String(activeStudent.heightCm)
          : '',
    },
  });

  useEffect(() => {
    const resolvedPhoto = activeStudent?.photoUrl ?? userProfile?.photoUrl ?? null;
    setPhotoUrl(resolvedPhoto);
    if (resolvedPhoto) {
      setStaffPhotoError(null);
    }
    if (activeStudent) {
      reset({
        photoUrl: resolvedPhoto ?? '',
        phone: activeStudent.phone ?? '',
        birthDate: activeStudent.birthDate ?? '',
        gender: activeStudent.gender ?? '',
        emergencyContact: activeStudent.emergencyContact ?? '',
        weightKg:
          activeStudent.weightKg !== null && activeStudent.weightKg !== undefined
            ? String(activeStudent.weightKg)
            : '',
        heightCm:
          activeStudent.heightCm !== null && activeStudent.heightCm !== undefined
            ? String(activeStudent.heightCm)
            : '',
      });
    }
  }, [
    userProfile?.uid,
    userProfile?.photoUrl,
    activeStudent?.id,
    activeStudent?.photoUrl,
    activeStudent?.phone,
    activeStudent?.birthDate,
    activeStudent?.gender,
    activeStudent?.emergencyContact,
    activeStudent?.weightKg,
    activeStudent?.heightCm,
    reset,
  ]);

  const watchedBirthDate = watch('birthDate');
  const watchedGender = watch('gender');
  const isMinor = isMinorFromBirthDate(watchedBirthDate);
  const isAdult = isAdultFromBirthDate(watchedBirthDate);

  useEffect(() => {
    if (!isMinor && errors.emergencyContact) {
      clearErrors('emergencyContact');
    }
  }, [isMinor, errors.emergencyContact, clearErrors]);

  if (!userProfile) return null;

  const displayName = activeStudent?.fullName || userProfile.name;

  const watchedWeight = Number(watch('weightKg').replace(',', '.'));
  const watchedHeight = Number(watch('heightCm').replace(',', '.'));
  const bmi =
    Number.isFinite(watchedWeight) &&
    Number.isFinite(watchedHeight) &&
    watchedWeight > 0 &&
    watchedHeight > 0
      ? watchedWeight / Math.pow(watchedHeight / 100, 2)
      : null;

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
      const uploadedUrl = await uploadUserAvatar(userProfile.uid, cropModalFile, crop);
      setPhotoUrl(uploadedUrl);
      setValue('photoUrl', uploadedUrl, { shouldValidate: true });
      setStaffPhotoError(null);
      setLastOriginalFile(cropModalFile);
      setCropModalFile(null);
      showToast('Foto ajustada! Clique em "Salvar" para confirmar.', 'info');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao processar a imagem.';
      showToast(msg, 'error');
    } finally {
      setProcessingPhoto(false);
    }
  };

  const formatProfileSaveError = (err: unknown, fallback: string): string => {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'permission-denied' || code === 'firestore/permission-denied') {
      return 'Sem permissão para atualizar este perfil no momento. Recarregue a página e tente novamente.';
    }
    if (err instanceof Error && err.message) {
      return err.message;
    }
    return fallback;
  };

  const handleInvalidSubmit = (formErrors: FieldErrors<StudentSelfProfileFormValues>) => {
    const firstError = Object.values(formErrors).find((item) => item?.message);
    showToast(
      firstError?.message
        ? String(firstError.message)
        : 'Confira os campos obrigatórios antes de salvar o perfil.',
      'error',
    );
  };

  const handleSaveStudentAndUser = async (values: StudentSelfProfileFormValues) => {
    let resolvedPhotoToSave = photoUrl?.trim() || values.photoUrl.trim();
    if (!resolvedPhotoToSave) {
      showToast('Escolha uma foto de perfil obrigatória para continuar.', 'error');
      return;
    }

    const weightNumber = values.weightKg.trim()
      ? Number(Number(values.weightKg.replace(',', '.')).toFixed(1))
      : null;
    const heightNumber = values.heightCm.trim()
      ? Math.round(Number(values.heightCm.replace(',', '.')))
      : null;
    const trimmedPhone = values.phone.trim();
    const trimmedBirthDate = values.birthDate.trim();
    const resolvedGender: AthleteGender | null =
      values.gender === 'masculino' || values.gender === 'feminino' ? values.gender : null;
    const trimmedEmergency = values.emergencyContact.trim();

    try {
      if (isBase64ImageUrl(resolvedPhotoToSave)) {
        try {
          resolvedPhotoToSave = await uploadAvatarDataUrl(
            userProfile.uid,
            resolvedPhotoToSave,
          );
          setPhotoUrl(resolvedPhotoToSave);
          setValue('photoUrl', resolvedPhotoToSave);
        } catch (uploadErr: unknown) {
          console.warn('Falha ao migrar avatar Base64 para Storage:', uploadErr);
          // Mantém Data URL caso o upload falhe de forma transitória
        }
      }
      await updateUserPhoto(userProfile.uid, resolvedPhotoToSave);
      if (activeStudent) {
        await updateStudentSelfProfile(activeStudent.id, {
          photoUrl: resolvedPhotoToSave,
          weightKg: weightNumber,
          heightCm: heightNumber,
          phone: trimmedPhone,
          birthDate: trimmedBirthDate,
          gender: resolvedGender,
          emergencyContact: trimmedEmergency,
        });
        if (studentProfile) {
          await refreshStudentProfile();
        } else {
          setLinkedStudent((prev) =>
            prev
              ? {
                  ...prev,
                  photoUrl: resolvedPhotoToSave,
                  weightKg: weightNumber,
                  heightCm: heightNumber,
                  phone: trimmedPhone,
                  birthDate: trimmedBirthDate,
                  gender: resolvedGender,
                  emergencyContact: trimmedEmergency,
                }
              : prev,
          );
        }
      }
      showToast('Perfil atualizado com sucesso!', 'success');
    } catch (err: unknown) {
      console.error('Erro ao salvar perfil com foto:', err);
      showToast(
        formatProfileSaveError(err, 'Erro ao salvar seu perfil. Tente novamente.'),
        'error',
      );
    }
  };

  const handleSaveStaffPhotoOnly = async () => {
    let resolvedPhotoToSave = photoUrl?.trim() ?? '';
    if (!resolvedPhotoToSave) {
      setStaffPhotoError('A foto de perfil é obrigatória.');
      showToast('Escolha uma foto de perfil obrigatória para salvar.', 'error');
      return;
    }
    setSavingStaffPhoto(true);
    try {
      if (isBase64ImageUrl(resolvedPhotoToSave)) {
        try {
          resolvedPhotoToSave = await uploadAvatarDataUrl(
            userProfile.uid,
            resolvedPhotoToSave,
          );
          setPhotoUrl(resolvedPhotoToSave);
        } catch (uploadErr: unknown) {
          console.warn('Falha ao migrar avatar Base64 para Storage:', uploadErr);
          // Mantém Data URL caso o upload falhe de forma transitória
        }
      }
      await updateUserPhoto(userProfile.uid, resolvedPhotoToSave);
      setStaffPhotoError(null);
      showToast('Foto de perfil atualizada com sucesso!', 'success');
    } catch (err: unknown) {
      console.error('Erro ao salvar foto de perfil:', err);
      showToast(
        formatProfileSaveError(err, 'Erro ao salvar foto de perfil. Tente novamente.'),
        'error',
      );
    } finally {
      setSavingStaffPhoto(false);
    }
  };

  const photoErrorMessage = activeStudent ? errors.photoUrl?.message : staffPhotoError;

  const photoSection = (
    <section
      className={`rounded-2xl border bg-white p-5 shadow-2xs sm:p-6 ${
        photoErrorMessage
          ? 'border-red-300 bg-red-50/40'
          : !photoUrl
            ? 'border-amber-300 bg-amber-50/30'
            : 'border-slate-200'
      }`}
    >
      <div className="flex flex-col items-center gap-5 sm:flex-row">
        <StudentAvatar name={displayName} photoUrl={photoUrl} size="xl" />

        <div className="flex-1 text-center sm:text-left">
          <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            <h2 className="text-base font-bold text-slate-900">Foto de Perfil *</h2>
            <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-bold text-[#C81E1E]">
              Obrigatória
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            Sua foto é obrigatória e aparece no menu e nas listas do sistema para facilitar a
            identificação pela equipe e pelos alunos.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="mt-4 flex flex-wrap justify-center gap-2.5 sm:justify-start">
            <button
              type="button"
              disabled={processingPhoto}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
            >
              <Camera className="h-4 w-4" />
              {processingPhoto
                ? 'Processando foto...'
                : photoUrl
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

            {!activeStudent ? (
              <button
                type="button"
                disabled={savingStaffPhoto || processingPhoto}
                onClick={handleSaveStaffPhotoOnly}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#9B1C1C] disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                {savingStaffPhoto ? 'Salvando...' : 'Salvar Foto'}
              </button>
            ) : null}
          </div>

          {photoErrorMessage ? (
            <p className="mt-2.5 text-xs font-semibold text-[#C81E1E]">{photoErrorMessage}</p>
          ) : !photoUrl ? (
            <p className="mt-2.5 text-xs font-medium text-amber-800">
              Envie uma foto sua para completar seu perfil.
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );

  return (
    <AppShell
      title="Meu Perfil"
      subtitle={
        activeStudent
          ? 'Foto, contato, graduação, peso e altura'
          : 'Gerencie sua foto de perfil e visualize os dados da sua conta'
      }
    >
      <div className="mx-auto max-w-2xl space-y-5">
        {activeStudent ? (
          <>
            {/* Graduação & Frequência */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900">Minha Graduação</h2>
                <div className="flex flex-wrap items-center gap-2">
                  <RoleBadge role={userProfile.role} />
                  <BeltBadge
                    belt={activeStudent.currentBelt}
                    stripes={activeStudent.stripes}
                    compact
                  />
                </div>
              </div>
              <BeltVisualBar
                belt={activeStudent.currentBelt}
                stripes={activeStudent.stripes}
              />
              <div className="mt-4 grid grid-cols-3 gap-2.5">
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-[11px] font-semibold text-slate-500 uppercase">
                    Última Graduação
                  </p>
                  <p className="tabular-nums mt-1 text-xs font-bold text-slate-900 sm:text-sm">
                    {activeStudent.currentBeltDate
                      ? formatDateBR(activeStudent.currentBeltDate)
                      : '—'}
                  </p>
                  {activeStudent.currentBeltDate ? (
                    <p className="text-[11px] text-slate-500">
                      {formatDurationSince(activeStudent.currentBeltDate)}
                    </p>
                  ) : null}
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-[11px] font-semibold text-slate-500 uppercase">
                    Aulas na Faixa
                  </p>
                  <p className="tabular-nums mt-1 text-lg font-extrabold text-slate-900">
                    {activeStudent.classesSinceLastBelt}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-[11px] font-semibold text-slate-500 uppercase">
                    Total de Aulas
                  </p>
                  <p className="tabular-nums mt-1 text-lg font-extrabold text-slate-900">
                    {activeStudent.totalClasses}
                  </p>
                </div>
              </div>
            </section>

            <form
              onSubmit={handleSubmit(handleSaveStudentAndUser, handleInvalidSubmit)}
              className="space-y-5"
            >
              <input type="hidden" {...register('photoUrl')} />
              {photoSection}

              {/* Contato e Dados Pessoais */}
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6">
                <div className="mb-4 flex items-center gap-2">
                  <UserCircle className="h-5 w-5 text-[#C81E1E]" />
                  <h2 className="text-base font-bold text-slate-900">
                    Contato e Medidas Corporais
                  </h2>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="phone"
                      className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700"
                    >
                      <Phone className="h-3.5 w-3.5 text-slate-500" />
                      Telefone / WhatsApp
                    </label>
                    <input
                      id="phone"
                      type="text"
                      placeholder="(11) 99999-0000"
                      {...register('phone')}
                      className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400"
                    />
                    {errors.phone ? (
                      <p className="mt-1 text-xs font-medium text-[#C81E1E]">
                        {errors.phone.message}
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <label
                      htmlFor="birthDate"
                      className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700"
                    >
                      <Calendar className="h-3.5 w-3.5 text-slate-500" />
                      Data de Nascimento
                    </label>
                    <input
                      id="birthDate"
                      type="date"
                      {...register('birthDate')}
                      className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900"
                    />
                    {errors.birthDate ? (
                      <p className="mt-1 text-xs font-medium text-[#C81E1E]">
                        {errors.birthDate.message}
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <label
                      htmlFor="gender"
                      className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700"
                    >
                      <UserCircle className="h-3.5 w-3.5 text-slate-500" />
                      Sexo (Categoria de Competição)
                    </label>
                    <select
                      id="gender"
                      {...register('gender')}
                      className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900"
                    >
                      <option value="">Não informado</option>
                      <option value="masculino">Masculino</option>
                      <option value="feminino">Feminino</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="emergencyContact"
                      className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700"
                    >
                      <ShieldAlert className="h-3.5 w-3.5 text-slate-500" />
                      {isMinor
                        ? 'Contato de Emergência *'
                        : isAdult
                          ? 'Contato de Emergência (opcional)'
                          : 'Contato de Emergência'}
                    </label>
                    <input
                      id="emergencyContact"
                      type="text"
                      placeholder={
                        isMinor
                          ? 'Nome e telefone de um familiar ou responsável'
                          : 'Nome e telefone (opcional para maiores de 18 anos)'
                      }
                      {...register('emergencyContact')}
                      className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400"
                    />
                    {errors.emergencyContact ? (
                      <p className="mt-1 text-xs font-medium text-[#C81E1E]">
                        {errors.emergencyContact.message}
                      </p>
                    ) : (
                      <p className="mt-1 text-[11px] text-slate-500">
                        {isAdult
                          ? 'Opcional para maiores de 18 anos.'
                          : 'Obrigatório apenas para menores de 18 anos.'}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="weightKg"
                      className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700"
                    >
                      <Scale className="h-3.5 w-3.5 text-slate-500" />
                      Peso (kg)
                    </label>
                    <input
                      id="weightKg"
                      type="text"
                      inputMode="decimal"
                      placeholder="Ex.: 75.5"
                      {...register('weightKg')}
                      className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400"
                    />
                    {errors.weightKg ? (
                      <p className="mt-1 text-xs font-medium text-[#C81E1E]">
                        {errors.weightKg.message}
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <label
                      htmlFor="heightCm"
                      className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700"
                    >
                      <Ruler className="h-3.5 w-3.5 text-slate-500" />
                      Altura (cm)
                    </label>
                    <input
                      id="heightCm"
                      type="text"
                      inputMode="numeric"
                      placeholder="Ex.: 175"
                      {...register('heightCm')}
                      className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400"
                    />
                    {errors.heightCm ? (
                      <p className="mt-1 text-xs font-medium text-[#C81E1E]">
                        {errors.heightCm.message}
                      </p>
                    ) : null}
                  </div>
                </div>

                {bmi !== null && Number.isFinite(bmi) ? (
                  <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                    IMC estimado:{' '}
                    <strong className="tabular-nums text-slate-900">{bmi.toFixed(1)}</strong>{' '}
                    (informativo para acompanhamento de categoria de peso).
                  </div>
                ) : null}

                <div className="mt-4">
                  <CompetitionCategoryCard
                    birthDate={watchedBirthDate}
                    weightKg={
                      Number.isFinite(watchedWeight) && watchedWeight > 0 ? watchedWeight : null
                    }
                    belt={activeStudent.currentBelt}
                    gender={
                      watchedGender === 'masculino' || watchedGender === 'feminino'
                        ? watchedGender
                        : null
                    }
                    audience="student"
                  />
                </div>

                <div className="mt-5 flex justify-end">
                  <button
                    type="submit"
                    disabled={isSubmitting || processingPhoto}
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#C81E1E] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#9B1C1C] disabled:opacity-60 sm:w-auto"
                  >
                    <Save className="h-4 w-4" />
                    {isSubmitting ? 'Salvando...' : 'Salvar Perfil'}
                  </button>
                </div>
              </section>
            </form>
          </>
        ) : (
          <>
            {photoSection}
            <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <p className="font-semibold">Ficha de graduação e contato ainda não preenchida</p>
              <p className="mt-1 leading-relaxed">
                {userProfile.role === 'admin' || userProfile.role === 'developer'
                  ? 'Acesse Alunos & Equipe → Equipe & Cargos e clique em "Preencher ficha" no seu nome para cadastrar faixa, graus e telefone.'
                  : 'Solicite ao administrador ou professor que preencha sua ficha completa (faixa, graus e contato) em Equipe & Cargos.'}
              </p>
              {userProfile.role === 'admin' || userProfile.role === 'developer' ? (
                <Link
                  to="/admin/alunos?tab=equipe"
                  className="mt-2.5 inline-flex items-center rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-800"
                >
                  Ir para Equipe & Cargos
                </Link>
              ) : null}
            </section>
          </>
        )}

        {/* Notificações Push */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-5 w-5 text-[#C81E1E]" />
              <div>
                <h2 className="text-base font-bold text-slate-900">Notificações Push</h2>
                <p className="text-xs text-slate-500">
                  {isPoloBillingExempt
                    ? 'Avisos de dias de treino, aulas canceladas e comunicados'
                    : 'Avisos de dias de treino, aulas canceladas, mensalidades e comunicados'}
                </p>
              </div>
            </div>

            {isEnabledOnDevice ? (
              <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                Ativadas neste dispositivo
              </span>
            ) : pushPermission === 'denied' ? (
              <span className="inline-flex items-center rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-bold text-red-800">
                Bloqueadas no navegador
              </span>
            ) : iosRequiresInstall ? (
              <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                Instale na Tela de Início (iOS)
              </span>
            ) : !vapidConfigured ? (
              <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                Chave VAPID pendente
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                Desativadas
              </span>
            )}
          </div>

          {pushPermission === 'denied' ? (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              As notificações estão bloqueadas nas permissões do seu navegador. Clique no ícone de
              cadeado/configurações ao lado do endereço do site e libere <strong>Notificações</strong>.
            </div>
          ) : iosRequiresInstall ? (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              No iPhone/iPad (iOS 16.4+), toque em <strong>Compartilhar</strong> e depois em{' '}
              <strong>Adicionar à Tela de Início</strong>. Abra o app instalado para ativar os avisos
              push.
            </div>
          ) : !vapidConfigured ? (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              A variável <code className="font-mono font-semibold">VITE_FIREBASE_VAPID_KEY</code> ainda
              não foi configurada pelo administrador no ambiente.
            </div>
          ) : !pushSupported ? (
            <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
              Este navegador não suporta notificações Web Push.
            </div>
          ) : null}

          <div className="space-y-2.5">
            {!isPoloBillingExempt ? (
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
                <input
                  type="checkbox"
                  checked={pushPreferences.payments}
                  onChange={(e) => {
                    void updatePreferences({
                      ...pushPreferences,
                      payments: e.target.checked,
                    });
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#C81E1E]"
                />
                <div>
                  <p className="text-sm font-semibold text-slate-900">Pagamentos e vencimentos</p>
                  <p className="text-xs text-slate-500">
                    Lembretes no dia do vencimento (dia 5) e acompanhamento de mensalidades.
                  </p>
                </div>
              </label>
            ) : null}

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
              <input
                type="checkbox"
                checked={pushPreferences.schedules}
                onChange={(e) => {
                  void updatePreferences({
                    ...pushPreferences,
                    schedules: e.target.checked,
                  });
                }}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#C81E1E]"
              />
              <div>
                <p className="text-sm font-semibold text-slate-900">Horários e avisos de aula</p>
                <p className="text-xs text-slate-500">
                  Lembretes nos dias de aula, 30 min antes do início e aviso imediato se alguma aula
                  for cancelada.
                </p>
              </div>
            </label>
          </div>

          <div className="mt-4 flex flex-wrap gap-2.5">
            {isEnabledOnDevice ? (
              <>
                <button
                  type="button"
                  disabled={pushLoading || sendingTest}
                  onClick={() => {
                    void sendTestPush();
                  }}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sendingTest ? 'Enviando...' : 'Testar notificação'}
                </button>
                <button
                  type="button"
                  disabled={pushLoading}
                  onClick={() => {
                    void disablePush();
                  }}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
                >
                  <BellOff className="h-3.5 w-3.5" />
                  {pushLoading ? 'Desativando...' : 'Desativar neste dispositivo'}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={
                  pushLoading ||
                  !pushSupported ||
                  !vapidConfigured ||
                  iosRequiresInstall ||
                  pushPermission === 'denied'
                }
                onClick={() => {
                  void enablePush();
                }}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#9B1C1C] disabled:opacity-50"
              >
                <Bell className="h-4 w-4" />
                {pushLoading ? 'Ativando...' : 'Ativar Notificações'}
              </button>
            )}
          </div>
        </section>

        {/* Resumo somente leitura */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              {activeStudent ? 'Dados da Ficha' : 'Dados da Conta'}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <RoleBadge role={userProfile.role} />
              {activeStudent ? (
                <BeltBadge belt={activeStudent.currentBelt} stripes={activeStudent.stripes} compact />
              ) : null}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2.5 text-xs text-slate-600 sm:grid-cols-2">
            <p>
              <strong>Nome:</strong> {displayName}
            </p>
            <p className="truncate">
              <strong>E-mail:</strong> {userProfile.email}
            </p>
            {activeStudent ? (
              <>
                <p>
                  <strong>Telefone:</strong> {activeStudent.phone || 'Não informado'}
                </p>
                <p>
                  <strong>Cadastro em:</strong>{' '}
                  {activeStudent.enrolledAt ? formatDateBR(activeStudent.enrolledAt) : '—'}
                </p>
              </>
            ) : null}
          </div>
        </section>
      </div>

      <AvatarCropModal
        open={Boolean(cropModalFile)}
        file={cropModalFile}
        confirming={processingPhoto}
        onCancel={() => setCropModalFile(null)}
        onConfirm={handleConfirmCrop}
      />
    </AppShell>
  );
}
