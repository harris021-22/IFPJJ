import { Info, Trophy } from 'lucide-react';
import { calculateBjjCategory, formatKgBR } from '../../lib/bjjCategory';
import type { AthleteGender, BeltColor } from '../../types/models';

interface CompetitionCategoryCardProps {
  birthDate?: string | null;
  weightKg?: number | null;
  belt?: BeltColor | null;
  gender?: AthleteGender | null;
  audience?: 'student' | 'staff';
}

export function CompetitionCategoryCard({
  birthDate,
  weightKg,
  belt,
  gender,
  audience = 'student',
}: CompetitionCategoryCardProps) {
  const result = calculateBjjCategory({
    birthDate,
    weightKg,
    belt,
    gender,
  });

  if (result.status === 'complete') {
    const hasTightMargin =
      result.marginToLimitKg !== null && result.marginToLimitKg <= 2.0;

    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#C81E1E]/10 text-[#C81E1E]">
              <Trophy className="h-4 w-4" />
            </div>
            <div>
              <p className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
                Categoria FJJERJ • Com Kimono
              </p>
              <p className="text-sm font-extrabold text-slate-900">
                {result.ageDivisionLabel}
                {result.genderLabel ? ` ${result.genderLabel}` : ''} • {result.weightClassName}
              </p>
            </div>
          </div>

          <span className="tabular-nums rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-800">
            {result.maxWeightKg !== null
              ? `Até ${formatKgBR(result.maxWeightKg)}`
              : 'Sem peso máximo'}
          </span>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-600">
          {result.beltLabel ? (
            <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-slate-800">
              {result.beltLabel}
            </span>
          ) : null}
          {result.ageByYear !== null ? (
            <span className="tabular-nums rounded-md border border-slate-200 bg-white px-2 py-0.5 text-slate-700">
              Idade no ano: {result.ageByYear} anos
            </span>
          ) : null}
          {result.absolutoInfo ? (
            <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-slate-600">
              {result.absolutoInfo}
            </span>
          ) : null}
        </div>

        {audience === 'student' &&
        weightKg &&
        result.marginToLimitKg !== null ? (
          <p
            className={`mt-2.5 flex items-start gap-1.5 text-[11px] leading-relaxed ${
              hasTightMargin ? 'font-medium text-amber-800' : 'text-slate-600'
            }`}
          >
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Seu peso ({formatKgBR(weightKg)}) está{' '}
              <strong className="tabular-nums">{formatKgBR(result.marginToLimitKg)}</strong> abaixo
              do limite da categoria. Lembre-se de considerar o peso do kimono (~1,5 a 2 kg) na
              pesagem.
            </span>
          </p>
        ) : null}
      </div>
    );
  }

  if (result.status === 'needs_gender') {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-700" />
          <p className="text-xs font-extrabold text-amber-950 uppercase tracking-wide">
            Categoria FJJERJ ({result.ageDivisionLabel}
            {result.beltLabel ? ` • ${result.beltLabel}` : ''})
          </p>
        </div>

        <p className="mt-1.5 text-xs text-amber-900">
          {audience === 'student'
            ? 'Selecione seu sexo (Masculino ou Feminino) acima para definir sua categoria exata:'
            : 'Sexo ainda não informado na ficha do aluno. Prévia pela tabela:'}
        </p>

        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {result.masculinoPreview ? (
            <div className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs">
              <p className="font-bold text-slate-900">
                Masculino: {result.masculinoPreview.weightClassName}
              </p>
              <p className="tabular-nums text-[11px] text-slate-500">
                {result.masculinoPreview.maxWeightKg !== null
                  ? `Até ${formatKgBR(result.masculinoPreview.maxWeightKg)} (Com Kimono)`
                  : 'Sem peso máximo (Com Kimono)'}
              </p>
            </div>
          ) : null}
          {result.femininoPreview ? (
            <div className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-xs">
              <p className="font-bold text-slate-900">
                Feminino: {result.femininoPreview.weightClassName}
              </p>
              <p className="tabular-nums text-[11px] text-slate-500">
                {result.femininoPreview.maxWeightKg !== null
                  ? `Até ${formatKgBR(result.femininoPreview.maxWeightKg)} (Com Kimono)`
                  : 'Sem peso máximo (Com Kimono)'}
              </p>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-4">
      <div className="flex items-center gap-2">
        <Trophy className="h-4 w-4 text-slate-400" />
        <p className="text-xs font-bold text-slate-700">
          Categoria de Competição (FJJERJ Com Kimono)
        </p>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        {result.ageDivisionLabel ? (
          <>
            Divisão atual:{' '}
            <strong className="text-slate-800">
              {result.ageDivisionLabel}
              {result.beltLabel ? ` • ${result.beltLabel}` : ''}
            </strong>
            .{' '}
          </>
        ) : null}
        {audience === 'student'
          ? `Informe ${result.missingFields.join(' e ')} para calcular automaticamente sua categoria de peso.`
          : `Falta informar ${result.missingFields.join(' e ')} na ficha para calcular a categoria de peso.`}
      </p>
    </div>
  );
}
