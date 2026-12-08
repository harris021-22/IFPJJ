import { useMemo, useState } from 'react';
import { Check, Copy, MapPin, User } from 'lucide-react';
import { copyTextToClipboard, sortPolosWithHomeFirst } from '../../lib/clipboard';
import type { Polo } from '../../types/models';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/Toast';

interface PoloAddressesModalProps {
  open: boolean;
  onClose: () => void;
  polos: Polo[];
  homePoloId?: string | null;
  loading?: boolean;
}

export function PoloAddressesModal({
  open,
  onClose,
  polos,
  homePoloId,
  loading = false,
}: PoloAddressesModalProps) {
  const { showToast } = useToast();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const orderedPolos = useMemo(
    () => sortPolosWithHomeFirst(polos, homePoloId),
    [polos, homePoloId],
  );

  const handleCopy = async (polo: Polo) => {
    if (!polo.address.trim()) return;
    const ok = await copyTextToClipboard(polo.address);
    if (ok) {
      setCopiedId(polo.id);
      showToast('Endereço copiado! Cole no Maps ou na Uber.', 'success');
      window.setTimeout(() => {
        setCopiedId((current) => (current === polo.id ? null : current));
      }, 2000);
    } else {
      showToast('Não foi possível copiar o endereço. Selecione e copie manualmente.', 'error');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Endereços dos Polos"
      subtitle="Copie o endereço para colar no Google Maps, Waze ou Uber"
      size="lg"
    >
      {loading ? (
        <div className="space-y-3 py-4">
          <div className="h-20 animate-pulse rounded-xl bg-slate-100" />
          <div className="h-20 animate-pulse rounded-xl bg-slate-100" />
        </div>
      ) : orderedPolos.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">
          Nenhum polo ativo encontrado no momento.
        </p>
      ) : (
        <div className="space-y-3">
          {orderedPolos.map((polo) => {
            const isHome = Boolean(homePoloId && polo.id === homePoloId);
            const hasAddress = Boolean(polo.address?.trim());
            const isCopied = copiedId === polo.id;
            const professorsLabel =
              polo.professorSummaries.length > 0
                ? polo.professorSummaries.map((p) => p.name).join(', ')
                : null;

            return (
              <div
                key={polo.id}
                className={`rounded-2xl border p-4 ${
                  isHome ? 'border-[#C81E1E]/30 bg-red-50/30' : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-extrabold text-slate-900">{polo.name}</h3>
                      {isHome ? (
                        <span className="rounded-full bg-[#C81E1E] px-2 py-0.5 text-[10px] font-bold text-white">
                          Meu Polo
                        </span>
                      ) : null}
                    </div>

                    {professorsLabel ? (
                      <p className="flex items-center gap-1.5 text-xs text-slate-500">
                        <User className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span className="truncate">Prof. {professorsLabel}</span>
                      </p>
                    ) : null}

                    <p className="flex items-start gap-1.5 pt-0.5 text-xs leading-relaxed text-slate-700">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C81E1E]" />
                      <span>{hasAddress ? polo.address : 'Endereço não cadastrado'}</span>
                    </p>
                  </div>

                  {hasAddress ? (
                    <button
                      type="button"
                      onClick={() => handleCopy(polo)}
                      className={`inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                        isCopied
                          ? 'bg-emerald-600 text-white'
                          : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Copiado!
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5 text-[#C81E1E]" />
                          Copiar endereço
                        </>
                      )}
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
