import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, Keyboard } from 'lucide-react';

interface QrScannerProps {
  onScanSuccess: (decodedText: string) => Promise<void>;
  disabled?: boolean;
}

export function QrScanner({ onScanSuccess, disabled = false }: QrScannerProps) {
  const reactId = useId().replace(/:/g, '');
  const containerId = `ifpjj-qr-reader-${reactId}`;
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const handlingRef = useRef(false);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [manualText, setManualText] = useState('');

  useEffect(() => {
    if (disabled) return;
    let mounted = true;
    const html5Qr = new Html5Qrcode(containerId, { verbose: false });
    scannerRef.current = html5Qr;

    const startScanner = async () => {
      try {
        await html5Qr.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: { width: 240, height: 240 },
            aspectRatio: 1,
          },
          async (decodedText) => {
            if (handlingRef.current) return;
            handlingRef.current = true;
            try {
              if (html5Qr.isScanning) {
                await html5Qr.stop();
              }
            } catch {
              // ignore stop error
            }
            try {
              await onScanSuccess(decodedText);
            } finally {
              handlingRef.current = false;
            }
          },
          () => {
            // Frame scan error (no QR in frame yet) — ignore silently
          },
        );
        if (mounted) {
          setCameraReady(true);
          setCameraError(null);
        }
      } catch {
        if (mounted) {
          setCameraReady(false);
          setCameraError(
            'Não foi possível acessar a câmera. Verifique as permissões do navegador ou use o código manual.',
          );
        }
      }
    };

    startScanner();

    return () => {
      mounted = false;
      const instance = scannerRef.current;
      scannerRef.current = null;
      if (instance) {
        (async () => {
          try {
            if (instance.isScanning) {
              await instance.stop();
            }
            await instance.clear();
          } catch {
            // ignore cleanup errors
          }
        })();
      }
    };
  }, [containerId, disabled, onScanSuccess]);

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!manualText.trim()) return;
    await onScanSuccess(manualText.trim());
  };

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-[#0F172A] p-3">
        <div
          id={containerId}
          className="mx-auto min-h-[280px] w-full max-w-sm overflow-hidden rounded-xl bg-slate-900"
        />
        {!cameraReady && !cameraError ? (
          <div className="mt-3 flex items-center justify-center gap-2 text-xs font-medium text-slate-300">
            <Camera className="h-4 w-4 animate-pulse" />
            Iniciando câmera traseira...
          </div>
        ) : null}
        {cameraError ? (
          <div className="mt-3 rounded-xl border border-amber-400/40 bg-amber-950/60 p-3 text-center text-xs text-amber-200">
            {cameraError}
          </div>
        ) : null}
      </div>

      <div className="flex justify-center">
        <button
          type="button"
          onClick={() => setShowManual((prev) => !prev)}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Keyboard className="h-4 w-4" />
          {showManual ? 'Ocultar entrada manual' : 'Digitar ou colar código manualmente'}
        </button>
      </div>

      {showManual ? (
        <form
          onSubmit={handleManualSubmit}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
        >
          <label className="block text-xs font-semibold text-slate-700">
            Código do QR do Dia
          </label>
          <input
            type="text"
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            placeholder='{"v":1,"poloId":"...","date":"...","token":"..."}'
            className="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900"
          />
          <button
            type="submit"
            disabled={disabled || !manualText.trim()}
            className="min-h-11 w-full rounded-xl bg-[#C81E1E] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
          >
            Validar Check-in
          </button>
        </form>
      ) : null}
    </div>
  );
}
