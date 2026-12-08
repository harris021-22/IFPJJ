import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import { Check, Move, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import {
  AVATAR_CROP_MAX_ZOOM,
  AVATAR_CROP_MIN_ZOOM,
  clampAvatarOffset,
  computeAvatarCropRect,
  getAvatarBaseScale,
  type AvatarCropRect,
} from '../../lib/avatar';
import { Modal } from './Modal';

interface AvatarCropModalProps {
  open: boolean;
  file: File | null;
  confirming?: boolean;
  onCancel: () => void;
  onConfirm: (crop: AvatarCropRect) => void | Promise<void>;
}

const STAGE_SIZE = 280;
const CROP_SIZE = 236;

export function AvatarCropModal({
  open,
  file,
  confirming = false,
  onCancel,
  onConfirm,
}: AvatarCropModalProps) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(AVATAR_CROP_MIN_ZOOM);
  const [offset, setOffset] = useState({ offsetX: 0, offsetY: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchDistanceRef = useRef<number | null>(null);

  useEffect(() => {
    pointersRef.current.clear();
    pinchDistanceRef.current = null;
    setZoom(AVATAR_CROP_MIN_ZOOM);
    setOffset({ offsetX: 0, offsetY: 0 });
    setNaturalSize(null);
    setLoadError(null);
    setIsDragging(false);

    if (!open || !file) {
      setImageUrl(null);
      return;
    }

    const url = URL.createObjectURL(file);
    setImageUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [open, file]);

  const applyZoom = (nextZoomRaw: number) => {
    const nextZoom = Math.min(
      AVATAR_CROP_MAX_ZOOM,
      Math.max(AVATAR_CROP_MIN_ZOOM, Number(nextZoomRaw.toFixed(3))),
    );
    setZoom(nextZoom);
    if (naturalSize) {
      setOffset((prev) =>
        clampAvatarOffset({
          naturalWidth: naturalSize.width,
          naturalHeight: naturalSize.height,
          cropSize: CROP_SIZE,
          zoom: nextZoom,
          offsetX: prev.offsetX,
          offsetY: prev.offsetY,
        }),
      );
    }
  };

  const getPinchDistance = (
    p1: { x: number; y: number },
    p2: { x: number; y: number },
  ): number => Math.hypot(p2.x - p1.x, p2.y - p1.y);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!naturalSize || confirming) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setIsDragging(true);

    if (pointersRef.current.size === 2) {
      const [first, second] = Array.from(pointersRef.current.values());
      pinchDistanceRef.current = getPinchDistance(first, second);
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!naturalSize || confirming || !pointersRef.current.has(e.pointerId)) return;

    const prevPoint = pointersRef.current.get(e.pointerId)!;
    const nextPoint = { x: e.clientX, y: e.clientY };
    pointersRef.current.set(e.pointerId, nextPoint);

    if (pointersRef.current.size === 2) {
      const [first, second] = Array.from(pointersRef.current.values());
      const nextDist = getPinchDistance(first, second);
      const prevDist = pinchDistanceRef.current;
      pinchDistanceRef.current = nextDist;
      if (prevDist && prevDist > 0) {
        const nextZoom = Math.min(
          AVATAR_CROP_MAX_ZOOM,
          Math.max(AVATAR_CROP_MIN_ZOOM, zoom * (nextDist / prevDist)),
        );
        setZoom(nextZoom);
        setOffset((prevOffset) =>
          clampAvatarOffset({
            naturalWidth: naturalSize.width,
            naturalHeight: naturalSize.height,
            cropSize: CROP_SIZE,
            zoom: nextZoom,
            offsetX: prevOffset.offsetX,
            offsetY: prevOffset.offsetY,
          }),
        );
      }
      return;
    }

    const dx = nextPoint.x - prevPoint.x;
    const dy = nextPoint.y - prevPoint.y;
    setOffset((prevOffset) =>
      clampAvatarOffset({
        naturalWidth: naturalSize.width,
        naturalHeight: naturalSize.height,
        cropSize: CROP_SIZE,
        zoom,
        offsetX: prevOffset.offsetX + dx,
        offsetY: prevOffset.offsetY + dy,
      }),
    );
  };

  const handlePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.delete(e.pointerId);
    }
    if (pointersRef.current.size < 2) {
      pinchDistanceRef.current = null;
    }
    if (pointersRef.current.size === 0) {
      setIsDragging(false);
    }
  };

  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    if (!naturalSize || confirming) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.12 : -0.12;
    applyZoom(zoom + delta);
  };

  const handleResetFraming = () => {
    setZoom(AVATAR_CROP_MIN_ZOOM);
    setOffset({ offsetX: 0, offsetY: 0 });
  };

  const handleConfirmClick = () => {
    if (!naturalSize || confirming) return;
    const crop = computeAvatarCropRect({
      naturalWidth: naturalSize.width,
      naturalHeight: naturalSize.height,
      cropSize: CROP_SIZE,
      zoom,
      offsetX: offset.offsetX,
      offsetY: offset.offsetY,
    });
    void onConfirm(crop);
  };

  const scale = naturalSize
    ? getAvatarBaseScale(naturalSize.width, naturalSize.height, CROP_SIZE) * zoom
    : 1;
  const hasAdjusted =
    zoom > AVATAR_CROP_MIN_ZOOM ||
    Math.abs(offset.offsetX) > 0.5 ||
    Math.abs(offset.offsetY) > 0.5;

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!confirming) onCancel();
      }}
      title="Ajustar Foto de Perfil"
      subtitle="Arraste a imagem e ajuste o zoom para enquadrar no círculo"
      size="md"
    >
      <div className="space-y-4">
        <div
          className="relative mx-auto overflow-hidden rounded-2xl bg-slate-950 select-none touch-none cursor-grab active:cursor-grabbing"
          style={{ width: STAGE_SIZE, height: STAGE_SIZE }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onWheel={handleWheel}
        >
          {imageUrl && !loadError ? (
            <img
              src={imageUrl}
              alt="Pré-visualização para recorte de perfil"
              draggable={false}
              onLoad={(e) => {
                setNaturalSize({
                  width: e.currentTarget.naturalWidth,
                  height: e.currentTarget.naturalHeight,
                });
              }}
              onError={() => {
                setLoadError('Não foi possível abrir esta imagem. Escolha outro arquivo.');
              }}
              className="pointer-events-none absolute top-1/2 left-1/2 select-none"
              style={
                naturalSize
                  ? {
                      width: naturalSize.width * scale,
                      height: naturalSize.height * scale,
                      maxWidth: 'none',
                      maxHeight: 'none',
                      transform: `translate(calc(-50% + ${offset.offsetX}px), calc(-50% + ${offset.offsetY}px))`,
                    }
                  : { opacity: 0 }
              }
            />
          ) : null}

          {!naturalSize && !loadError ? (
            <div className="flex h-full w-full items-center justify-center text-xs font-medium text-slate-300">
              Carregando imagem...
            </div>
          ) : null}

          {loadError ? (
            <div className="flex h-full w-full items-center justify-center p-6 text-center text-xs font-medium text-red-300">
              {loadError}
            </div>
          ) : null}

          {/* Máscara circular */}
          <div
            className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/95"
            style={{
              width: CROP_SIZE,
              height: CROP_SIZE,
              boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.68)',
            }}
          >
            <div
              className={`h-full w-full rounded-full border border-dashed transition-opacity ${
                isDragging ? 'border-white/60 opacity-100' : 'border-white/25 opacity-0'
              }`}
            />
          </div>
        </div>

        <p className="flex items-center justify-center gap-1.5 text-center text-xs text-slate-500">
          <Move className="h-3.5 w-3.5 text-slate-400" />
          Arraste a foto para enquadrar no círculo e ajuste o zoom.
        </p>

        {/* Controle de Zoom */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={!naturalSize || confirming || zoom <= AVATAR_CROP_MIN_ZOOM}
              onClick={() => applyZoom(zoom - 0.15)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              aria-label="Diminuir zoom"
            >
              <ZoomOut className="h-4 w-4" />
            </button>

            <input
              type="range"
              min={AVATAR_CROP_MIN_ZOOM}
              max={AVATAR_CROP_MAX_ZOOM}
              step={0.01}
              value={zoom}
              disabled={!naturalSize || confirming}
              onChange={(e) => applyZoom(Number(e.target.value))}
              aria-label="Zoom da foto"
              className="h-2 w-full cursor-pointer accent-[#C81E1E]"
            />

            <button
              type="button"
              disabled={!naturalSize || confirming || zoom >= AVATAR_CROP_MAX_ZOOM}
              onClick={() => applyZoom(zoom + 0.15)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              aria-label="Aumentar zoom"
            >
              <ZoomIn className="h-4 w-4" />
            </button>

            {hasAdjusted ? (
              <button
                type="button"
                disabled={confirming}
                onClick={handleResetFraming}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Centralizar
              </button>
            ) : null}
          </div>
        </div>

        {/* Rodapé */}
        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={confirming}
            onClick={onCancel}
            className="inline-flex min-h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!naturalSize || Boolean(loadError) || confirming}
            onClick={handleConfirmClick}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-[#C81E1E] px-5 py-2 text-xs font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-50"
          >
            <Check className="h-4 w-4" />
            {confirming ? 'Processando...' : 'Usar esta foto'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
