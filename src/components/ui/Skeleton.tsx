export function CardSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="h-4 w-1/3 animate-pulse rounded bg-slate-200" />
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="h-11 w-full animate-pulse rounded-lg bg-slate-100" />
      ))}
    </div>
  );
}

export function KpiGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white p-4">
          <div className="h-3 w-24 rounded bg-slate-200" />
          <div className="mt-3 h-7 w-16 rounded bg-slate-200" />
        </div>
      ))}
    </div>
  );
}
