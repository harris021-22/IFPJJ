import { Link } from 'react-router-dom';
import { AlertTriangle, CreditCard, Lock, ShieldCheck } from 'lucide-react';
import type { CheckInAccessEvaluation } from '../../lib/billing';
import { formatDateBR } from '../../lib/dates';

interface CheckInAccessBannerProps {
  evaluation: CheckInAccessEvaluation;
  compact?: boolean;
}

export function CheckInAccessBanner({ evaluation, compact = false }: CheckInAccessBannerProps) {
  if (evaluation.allowed && !evaluation.inGracePeriod) {
    return null;
  }

  if (evaluation.inGracePeriod) {
    return (
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-200/80 text-amber-900">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-extrabold">
              Mensalidade em período de carência
              {evaluation.graceEndsAt ? ` (até ${formatDateBR(evaluation.graceEndsAt)})` : ''}
            </p>
            <p className="mt-0.5 text-xs text-amber-900">{evaluation.message}</p>
          </div>
        </div>
        <Link
          to="/minha-mensalidade"
          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-900 px-4 py-2 text-xs font-bold text-white hover:bg-amber-950"
        >
          <CreditCard className="h-4 w-4" />
          Pagar Agora
        </Link>
      </div>
    );
  }

  if (compact) {
    return (
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-red-300 bg-red-50 p-4 text-red-950 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-200 text-[#C81E1E]">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-extrabold">Check-in bloqueado por mensalidade em aberto</p>
            <p className="mt-0.5 text-xs text-red-900">{evaluation.message}</p>
          </div>
        </div>
        <Link
          to="/minha-mensalidade"
          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#C81E1E] px-4 py-2 text-xs font-bold text-white hover:bg-[#9B1C1C]"
        >
          <CreditCard className="h-4 w-4" />
          Regularizar no App
        </Link>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center shadow-2xs">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-100 text-[#C81E1E]">
        <Lock className="h-7 w-7" />
      </div>
      <h2 className="mt-3 text-lg font-extrabold text-red-950">
        Check-in temporariamente bloqueado
      </h2>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-red-900">{evaluation.message}</p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
        <Link
          to="/minha-mensalidade"
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#C81E1E] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#9B1C1C]"
        >
          <CreditCard className="h-4 w-4" />
          Pagar via Pix ou Cartão
        </Link>
      </div>
      <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-red-800">
        <ShieldCheck className="h-3.5 w-3.5" />
        Pagamentos via Pix ou dinheiro liberam seu check-in automaticamente em segundos.
      </p>
    </div>
  );
}
