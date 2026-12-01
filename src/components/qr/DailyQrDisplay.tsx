import { useState } from 'react';
import { Copy, Maximize2, Minimize2, RefreshCw } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { formatDateBR } from '../../lib/dates';
import { buildQrPayloadString } from '../../services/attendance';
import type { DailyQrCode } from '../../types/models';
import { useToast } from '../ui/Toast';

interface DailyQrDisplayProps {
  qrCode: DailyQrCode | null;
  poloName: string;
  generating: boolean;
  onGenerate: () => Promise<void>;
}

export function DailyQrDisplay({
  qrCode,
  poloName,
  generating,
  onGenerate,
}: DailyQrDisplayProps) {
  const [fullscreen, setFullscreen] = useState(false);
  const { showToast } = useToast();

  const payload = qrCode ? buildQrPayloadString(qrCode) : '';

  const handleCopyPayload = async () => {
    if (!payload) return;
    try {
      await navigator.clipboard.writeText(payload);
      showToast('Código manual copiado para a área de transferência.', 'success');
    } catch {
      showToast('Não foi possível copiar o código.', 'error');
    }
  };

  if (!qrCode) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-8 text-center">
        <p className="text-base font-bold text-slate-900">Nenhum QR Code gerado para hoje</p>
        <p className="mt-1 max-w-sm text-sm text-slate-500">
          Gere o QR Code diário do polo <strong>{poloName}</strong> para os alunos registrarem
          presença na entrada do tatame.
        </p>
        <button
          type="button"
          onClick={onGenerate}
          disabled={generating}
          className="mt-5 inline-flex min-h-12 items-center gap-2 rounded-xl bg-[#C81E1E] px-6 py-3 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${generating ? 'animate-spin' : ''}`} />
          {generating ? 'Gerando QR Code...' : 'Gerar QR Code de Hoje'}
        </button>
      </div>
    );
  }

  return (
    <div
      className={
        fullscreen
          ? 'fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0F172A] p-6 text-white'
          : 'rounded-2xl border border-slate-200 bg-white p-6'
      }
    >
      <div className="mb-4 flex w-full max-w-md items-center justify-between gap-2">
        <div>
          <p
            className={`text-xs font-semibold uppercase tracking-wide ${
              fullscreen ? 'text-slate-300' : 'text-slate-500'
            }`}
          >
            Presença Diária • {poloName}
          </p>
          <p
            className={`tabular-nums text-lg font-extrabold ${
              fullscreen ? 'text-white' : 'text-slate-900'
            }`}
          >
            {formatDateBR(qrCode.date)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setFullscreen((prev) => !prev)}
          className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
            fullscreen
              ? 'border-slate-700 bg-slate-800 text-white hover:bg-slate-700'
              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
          }`}
        >
          {fullscreen ? (
            <>
              <Minimize2 className="h-4 w-4" />
              Sair da Tela Cheia
            </>
          ) : (
            <>
              <Maximize2 className="h-4 w-4" />
              Tela Cheia
            </>
          )}
        </button>
      </div>

      <div className="mx-auto flex flex-col items-center justify-center rounded-2xl border-2 border-slate-200 bg-white p-5 shadow-xs">
        <QRCodeSVG
          value={payload}
          size={fullscreen ? 300 : 240}
          level="M"
          bgColor="#FFFFFF"
          fgColor="#0F172A"
          includeMargin
        />
      </div>

      <p
        className={`mt-4 text-center text-xs ${
          fullscreen ? 'text-slate-300' : 'text-slate-500'
        }`}
      >
        Válido apenas hoje ({formatDateBR(qrCode.date)}) para alunos ativos deste polo.
      </p>

      <div className="mt-5 flex w-full max-w-md flex-wrap justify-center gap-2.5">
        <button
          type="button"
          onClick={onGenerate}
          disabled={generating}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${generating ? 'animate-spin' : ''}`} />
          {generating ? 'Gerando...' : 'Gerar Novo Token'}
        </button>
        <button
          type="button"
          onClick={handleCopyPayload}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Copy className="h-4 w-4" />
          Copiar Código Manual
        </button>
      </div>
    </div>
  );
}
