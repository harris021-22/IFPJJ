import { useRef, useState, type ChangeEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { Camera } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  uploadUserAvatar,
  validateAvatarFile,
  type AvatarCropRect,
} from '../../lib/avatar';
import { updateStudentPhotoOnly } from '../../services/students';
import { updateUserPhoto } from '../../services/users';
import { AvatarCropModal } from '../ui/AvatarCropModal';
import { Modal } from '../ui/Modal';
import { StudentAvatar } from '../ui/StudentAvatar';
import { useToast } from '../ui/Toast';

const EXCLUDED_ROUTES = ['/login', '/setup', '/onboarding', '/aguardando-aprovacao'];

export function RequiredProfilePhotoModal() {
  const { user, userProfile, studentProfile, loading, refreshStudentProfile } = useAuth();
  const { pathname } = useLocation();
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [dismissedForUid, setDismissedForUid] = useState<string | null>(null);
  const [cropModalFile, setCropModalFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const dismissKey = userProfile ? `ifpjj_photo_prompt_dismissed_${userProfile.uid}` : null;
  const dismissedInSession =
    dismissedForUid === userProfile?.uid ||
    (dismissKey !== null &&
      typeof sessionStorage !== 'undefined' &&
      sessionStorage.getItem(dismissKey) === '1');

  const isExcludedRoute = EXCLUDED_ROUTES.some((route) => pathname.startsWith(route));
  const needsStudentOnboardingFirst = userProfile?.role === 'aluno' && !studentProfile;
  const hasPhoto = Boolean(
    userProfile?.photoUrl?.trim() || studentProfile?.photoUrl?.trim(),
  );

  const shouldPrompt =
    !loading &&
    Boolean(user) &&
    Boolean(userProfile) &&
    Boolean(userProfile?.active) &&
    !isExcludedRoute &&
    !needsStudentOnboardingFirst &&
    !hasPhoto &&
    !dismissedInSession;

  const handleDismissForSession = () => {
    if (!userProfile) return;
    if (dismissKey && typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(dismissKey, '1');
    }
    setDismissedForUid(userProfile.uid);
  };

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
    if (!cropModalFile || !userProfile) return;

    setUploading(true);
    try {
      const uploadedUrl = await uploadUserAvatar(userProfile.uid, cropModalFile, crop);
      await updateUserPhoto(userProfile.uid, uploadedUrl);
      if (studentProfile) {
        await updateStudentPhotoOnly(studentProfile.id, uploadedUrl);
        await refreshStudentProfile();
      }
      setCropModalFile(null);
      showToast('Foto de perfil cadastrada com sucesso!', 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao salvar sua foto de perfil.';
      showToast(msg, 'error');
    } finally {
      setUploading(false);
    }
  };

  if (!userProfile || (!shouldPrompt && !cropModalFile)) {
    return null;
  }

  return (
    <>
      <Modal
        open={shouldPrompt && !cropModalFile}
        onClose={handleDismissForSession}
        title="Adicione sua foto de perfil"
        subtitle="Ajuda a equipe e os alunos a identificar você no sistema"
        size="md"
      >
        <div className="space-y-4">
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-amber-200 bg-amber-50/40 p-5 text-center sm:flex-row sm:text-left">
            <StudentAvatar
              name={studentProfile?.fullName || userProfile.name}
              photoUrl={null}
              size="xl"
              zoomable={false}
            />
            <div className="flex-1 space-y-1.5">
              <p className="text-sm font-bold text-slate-900">
                Olá, {(studentProfile?.fullName || userProfile.name).split(' ')[0]}!
              </p>
              <p className="text-xs leading-relaxed text-slate-600">
                Sua conta ainda está sem foto de perfil. Escolha ou tire uma foto agora e ajuste
                o enquadramento no círculo — leva menos de 10 segundos.
              </p>
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={uploading}
              onClick={handleDismissForSession}
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Agora não (lembrar depois)
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#C81E1E] px-5 py-2 text-xs font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-50"
            >
              <Camera className="h-4 w-4" />
              Escolher / Tirar Foto
            </button>
          </div>
        </div>
      </Modal>

      <AvatarCropModal
        open={Boolean(cropModalFile)}
        file={cropModalFile}
        confirming={uploading}
        onCancel={() => {
          if (!uploading) setCropModalFile(null);
        }}
        onConfirm={handleConfirmCrop}
      />
    </>
  );
}
