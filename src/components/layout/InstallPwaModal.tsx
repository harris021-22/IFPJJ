import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  MoreVertical,
  PlusSquare,
  Share,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { BRAND } from '../../config/brand';
import { usePwaInstall } from '../../contexts/PwaInstallContext';
import { useToast } from '../ui/Toast';

export function InstallPwaModal() {
  const {
    showFirstVisitModal,
    canPromptNatively,
    isIos,
    promptInstall,
    dismissFirstVisitModal,
  } = usePwaInstall();
  const { showToast } = useToast();
  const [installing, setInstalling] = useState(false);
  const [showManualSteps, setShowManualSteps] = useState(false);

  useEffect(() => {
    if (!showFirstVisitModal) {
      setShowManualSteps(false);
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismissFirstVisitModal();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [showFirstVisitModal, dismissFirstVisitModal]);

  if (!showFirstVisitModal) return null;

  const handleInstallClick = async () => {
    if (!canPromptNatively) {
      setShowManualSteps(true);
      return;
    }

    setInstalling(true);
    try {
      const outcome = await promptInstall();
      if (outcome === 'accepted') {
        showToast('Aplicativo instalado na tela inicial!', 'success');
      } else if (outcome === 'unavailable') {
        setShowManualSteps(true);
      }
    } catch {
      setShowManualSteps(true);
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="install-pwa-title"
      aria-describedby="install-pwa-description"
      onClick={dismissFirstVisitModal}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Banner */}
        <div className="relative bg-[#0F172A] px-6 pt-6 pb-5 text-white">
          <button
            type="button"
            onClick={dismissFirstVisitModal}
            className="absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
            aria-label="Fechar aviso de instalação"
          >
            <X className="h-5 w-5" />
          </button>

          <div className="flex items-center gap-4 pr-8">
            <img
              src="/icons/logo.png"
              alt={BRAND.shortName}
              className="h-14 w-14 shrink-0 rounded-full bg-white object-contain p-0.5 shadow-md"
            />
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#C81E1E]/20 px-2.5 py-0.5 text-[11px] font-semibold text-red-300">
                <Smartphone className="h-3 w-3" />
                Instalar aplicativo
              </span>
              <h2
                id="install-pwa-title"
                className="mt-1 text-lg font-extrabold tracking-tight text-white"
              >
                Instale o {BRAND.shortName} na tela inicial
              </h2>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="space-y-4 px-6 py-5">
          <p id="install-pwa-description" className="text-sm leading-relaxed text-slate-600">
            Deseja permitir a instalação do aplicativo <strong>{BRAND.shortName}</strong> na tela
            inicial do seu dispositivo? Assim você abre direto como um app, sem ocupar espaço.
          </p>

          <ul className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs text-slate-700">
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>Acesso rápido com ícone direto na tela inicial</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>Abertura em tela cheia para check-in e QR Code no tatame</span>
            </li>
            <li className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>Instalação segura autorizada pelo seu navegador</span>
            </li>
          </ul>

          {isIos ? (
            <div className="space-y-2.5 rounded-2xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-slate-800">
              <p className="font-bold text-slate-900">Como instalar no iPhone / iPad (Safari):</p>
              <ol className="space-y-2">
                <li className="flex items-center gap-2">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0F172A] text-[11px] font-bold text-white">
                    1
                  </span>
                  <span className="flex flex-wrap items-center gap-1">
                    Toque no botão <Share className="inline h-3.5 w-3.5 text-sky-600" />{' '}
                    <strong>Compartilhar</strong> na barra do navegador.
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0F172A] text-[11px] font-bold text-white">
                    2
                  </span>
                  <span className="flex flex-wrap items-center gap-1">
                    Escolha <PlusSquare className="inline h-3.5 w-3.5 text-slate-700" />{' '}
                    <strong>Adicionar à Tela de Início</strong> e confirme em{' '}
                    <strong>Adicionar</strong>.
                  </span>
                </li>
              </ol>
            </div>
          ) : showManualSteps ? (
            <div className="space-y-2.5 rounded-2xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-slate-800">
              <p className="font-bold text-slate-900">
                Para concluir a instalação neste navegador:
              </p>
              <ol className="space-y-2">
                <li className="flex items-center gap-2">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0F172A] text-[11px] font-bold text-white">
                    1
                  </span>
                  <span className="flex flex-wrap items-center gap-1">
                    Toque no menu <MoreVertical className="inline h-3.5 w-3.5 text-slate-700" /> no
                    canto superior do navegador.
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0F172A] text-[11px] font-bold text-white">
                    2
                  </span>
                  <span>
                    Selecione <strong>Instalar aplicativo</strong> ou{' '}
                    <strong>Adicionar à tela inicial</strong> e confirme a permissão.
                  </span>
                </li>
              </ol>
            </div>
          ) : null}

          {/* Actions */}
          <div className="flex flex-col gap-2.5 pt-1 sm:flex-row-reverse">
            {isIos ? (
              <button
                type="button"
                onClick={dismissFirstVisitModal}
                className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#9B1C1C]"
              >
                Entendi
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleInstallClick}
                  disabled={installing}
                  className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#9B1C1C] disabled:opacity-60"
                >
                  <Download className="h-4 w-4" />
                  {installing ? 'Solicitando permissão...' : 'Permitir e instalar'}
                </button>
                <button
                  type="button"
                  onClick={dismissFirstVisitModal}
                  className="flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                >
                  Agora não
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
