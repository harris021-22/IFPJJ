import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePwaInstall } from '../../contexts/PwaInstallContext';
import { useToast } from '../ui/Toast';

export function InstallPwaBanner() {
  const { canPromptNatively, isInstalled, isIos, showFirstVisitModal, promptInstall } =
    usePwaInstall();
  const { showToast } = useToast();
  const [dismissed, setDismissed] = useState(false);

  if (dismissed || isInstalled || showFirstVisitModal) return null;
  if (!canPromptNatively && !isIos) return null;

  const handleInstallClick = async () => {
    const outcome = await promptInstall();
    if (outcome === 'accepted') {
      showToast('Aplicativo instalado na tela inicial!', 'success');
    }
  };

  return (
    <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0F172A] text-white">
          <Download className="h-4 w-4" />
        </div>
        <div className="text-xs sm:text-sm">
          <p className="font-semibold text-slate-900">Instale o app IFPJJ no celular</p>
          {canPromptNatively ? (
            <p className="text-slate-500">Acesso rápido no tatame direto da tela inicial.</p>
          ) : (
            <p className="text-slate-500">
              No Safari, toque em <strong>Compartilhar</strong> e depois em{' '}
              <strong>Adicionar à Tela de Início</strong>.
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        {canPromptNatively ? (
          <button
            type="button"
            onClick={handleInstallClick}
            className="min-h-9 rounded-lg bg-[#C81E1E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#9B1C1C]"
          >
            Instalar
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          aria-label="Ocultar aviso de instalação"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
