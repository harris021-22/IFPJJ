import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ZoomIn } from 'lucide-react';
import { getInitials } from '../../lib/avatar';

interface StudentAvatarProps {
  name: string;
  photoUrl?: string | null;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  zoomable?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<StudentAvatarProps['size']>, string> = {
  sm: 'h-8 w-8 text-[11px]',
  md: 'h-10 w-10 text-xs',
  lg: 'h-14 w-14 text-base',
  xl: 'h-24 w-24 text-2xl',
};

export function StudentAvatar({
  name,
  photoUrl,
  size = 'md',
  zoomable = true,
  className = '',
}: StudentAvatarProps) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const sizeClass = SIZE_CLASSES[size];

  useEffect(() => {
    if (!lightboxOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxOpen]);

  if (photoUrl) {
    if (!zoomable) {
      return (
        <img
          src={photoUrl}
          alt={`Foto de ${name}`}
          className={`${sizeClass} shrink-0 rounded-full border border-slate-200 bg-slate-100 object-cover ${className}`}
          loading="lazy"
        />
      );
    }

    return (
      <>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxOpen(true);
          }}
          title={`Ampliar foto de ${name}`}
          aria-label={`Ampliar foto de ${name}`}
          className={`${sizeClass} group relative shrink-0 cursor-zoom-in overflow-hidden rounded-full border border-slate-200 bg-slate-100 transition-transform hover:scale-105 hover:ring-2 hover:ring-[#C81E1E]/60 focus-visible:ring-2 focus-visible:ring-[#C81E1E] ${className}`}
        >
          <img
            src={photoUrl}
            alt={`Foto de ${name}`}
            className="h-full w-full object-cover"
            loading="lazy"
          />
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-950/35 opacity-0 transition-opacity group-hover:opacity-100">
            <ZoomIn className="h-4 w-4 text-white" />
          </span>
        </button>

        {lightboxOpen && typeof document !== 'undefined'
          ? createPortal(
              <div
                className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-[2px]"
                role="dialog"
                aria-modal="true"
                aria-label={`Foto ampliada de ${name}`}
                onClick={() => setLightboxOpen(false)}
              >
                <div
                  className="relative w-full max-w-sm overflow-hidden rounded-3xl border border-slate-700/60 bg-slate-900 shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3 text-white">
                    <p className="truncate text-sm font-bold">{name}</p>
                    <button
                      type="button"
                      onClick={() => setLightboxOpen(false)}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
                      aria-label="Fechar foto ampliada"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                  <div className="bg-slate-950 p-3">
                    <img
                      src={photoUrl}
                      alt={`Foto ampliada de ${name}`}
                      className="aspect-square w-full rounded-2xl object-cover"
                    />
                  </div>
                </div>
              </div>,
              document.body,
            )
          : null}
      </>
    );
  }

  return (
    <div
      aria-label={`Avatar de ${name}`}
      className={`${sizeClass} flex shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-100 font-extrabold text-slate-700 ${className}`}
    >
      {getInitials(name)}
    </div>
  );
}
