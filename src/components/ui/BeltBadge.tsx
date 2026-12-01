import { BELT_MAP } from '../../config/brand';
import type { BeltColor } from '../../types/models';

interface BeltBadgeProps {
  belt: BeltColor;
  stripes: number;
  compact?: boolean;
}

export function BeltBadge({ belt, stripes, compact = false }: BeltBadgeProps) {
  const meta = BELT_MAP[belt] ?? BELT_MAP.branca;
  const clampedStripes = Math.max(0, Math.min(meta.maxStripes, stripes));

  return (
    <div
      className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 font-semibold ${
        compact ? 'text-xs' : 'text-sm'
      }`}
      style={{
        backgroundColor: meta.bgHex,
        color: meta.textHex,
        borderColor: meta.borderHex,
      }}
    >
      <span>{meta.label}</span>
      <span
        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5"
        style={{ backgroundColor: meta.tipHex }}
        title={`${clampedStripes} ${clampedStripes === 1 ? 'grau' : 'graus'}`}
      >
        {clampedStripes === 0 ? (
          <span className="text-[10px] font-medium text-slate-300">0°</span>
        ) : (
          Array.from({ length: clampedStripes }).map((_, idx) => (
            <span
              key={idx}
              className="inline-block h-3 w-1 rounded-[1px] bg-white"
              aria-hidden="true"
            />
          ))
        )}
      </span>
    </div>
  );
}

interface BeltVisualBarProps {
  belt: BeltColor;
  stripes: number;
}

export function BeltVisualBar({ belt, stripes }: BeltVisualBarProps) {
  const meta = BELT_MAP[belt] ?? BELT_MAP.branca;
  const clampedStripes = Math.max(0, Math.min(meta.maxStripes, stripes));

  return (
    <div className="w-full">
      <div
        className="relative flex h-9 w-full items-center justify-end overflow-hidden rounded-lg border shadow-inner"
        style={{
          backgroundColor: meta.bgHex,
          borderColor: meta.borderHex,
        }}
      >
        {/* Costura horizontal */}
        <div
          className="pointer-events-none absolute inset-x-0 top-2 h-px opacity-25"
          style={{ backgroundColor: meta.textHex }}
        />
        <div
          className="pointer-events-none absolute inset-x-0 bottom-2 h-px opacity-25"
          style={{ backgroundColor: meta.textHex }}
        />
        {/* Ponta da faixa (graus) */}
        <div
          className="relative z-10 flex h-full min-w-24 items-center justify-center gap-1.5 px-3"
          style={{ backgroundColor: meta.tipHex }}
        >
          {clampedStripes === 0 ? (
            <span className="text-xs font-medium text-slate-300">Sem graus</span>
          ) : (
            Array.from({ length: clampedStripes }).map((_, idx) => (
              <span
                key={idx}
                className={`h-6 rounded-[2px] bg-white shadow-xs ${
                  clampedStripes > 6 ? 'w-1.5' : 'w-2'
                }`}
                aria-hidden="true"
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
}
