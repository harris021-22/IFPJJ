import { BELT_MAP } from '../config/brand';
import type { AthleteGender, BeltColor } from '../types/models';

const WEIGHT_CLASS_NAMES = [
  'Galo',
  'Pluma',
  'Pena',
  'Leve',
  'Médio',
  'Meio-Pesado',
  'Pesado',
  'Super-Pesado',
  'Pesadíssimo',
] as const;

type WeightTableKey =
  | 'pre_mirim_1'
  | 'pre_mirim_2'
  | 'pre_mirim_3'
  | 'mirim_1'
  | 'mirim_2'
  | 'mirim_3'
  | 'infantil_1'
  | 'infantil_2'
  | 'infantil_3'
  | 'infanto_juvenil_1'
  | 'infanto_juvenil_2'
  | 'infanto_juvenil_3'
  | 'juvenil_1_masc'
  | 'juvenil_2_masc'
  | 'juvenil_fem'
  | 'adulto_masc'
  | 'adulto_fem';

/**
 * Tabela oficial FJJERJ 2026 - Com Kimono (limites máximos em kg).
 * `null` indica "SEM PESO MÁXIMO" na última categoria daquela divisão.
 */
const FJJERJ_2026_WEIGHT_TABLES: Record<WeightTableKey, ReadonlyArray<number | null>> = {
  pre_mirim_1: [12.0, 14.7, 18.0, 21.0, 24.0, 27.0, 30.0, 33.0, null],
  pre_mirim_2: [14.7, 17.9, 20.0, 24.0, 26.0, 29.0, 32.0, 35.0, null],
  pre_mirim_3: [17.9, 18.9, 22.0, 25.0, 28.0, 31.2, 34.2, 37.2, null],
  mirim_1: [18.2, 21.0, 24.0, 27.0, 30.2, 33.2, 36.2, 39.3, null],
  mirim_2: [21.0, 24.0, 27.0, 30.2, 33.2, 36.2, 39.3, 42.3, null],
  mirim_3: [24.0, 27.0, 30.2, 33.2, 36.2, 39.3, 42.3, 45.3, null],
  infantil_1: [27.0, 30.2, 33.2, 36.2, 39.3, 42.3, 45.3, 48.3, null],
  infantil_2: [30.2, 33.2, 36.2, 39.3, 42.3, 45.3, 48.3, 51.5, null],
  infantil_3: [32.2, 36.2, 40.3, 44.3, 48.3, 52.5, 56.5, 60.5, null],
  infanto_juvenil_1: [36.2, 40.3, 44.3, 48.3, 52.5, 56.5, 60.5, 65.0, null],
  infanto_juvenil_2: [40.3, 44.3, 48.3, 52.5, 56.5, 60.5, 65.0, 69.0, null],
  infanto_juvenil_3: [44.3, 48.3, 52.5, 56.5, 60.5, 65.0, 69.0, 73.0, null],
  juvenil_1_masc: [48.5, 53.5, 58.5, 64.0, 69.0, 74.0, 79.3, 84.3, null],
  juvenil_2_masc: [53.5, 58.5, 64.0, 69.0, 74.0, 79.3, 84.3, 89.3, null],
  // Juvenil Fem. e Adulto/Master Fem. terminam em Super-Pesado (sem peso máximo; sem Pesadíssimo)
  juvenil_fem: [44.3, 48.3, 52.5, 56.5, 60.5, 65.0, 69.0, null],
  adulto_masc: [57.5, 64.0, 70.0, 76.0, 82.3, 88.3, 94.3, 100.5, null],
  adulto_fem: [48.5, 53.5, 58.5, 64.0, 69.0, 74.0, 79.3, null],
};

interface AgeDivisionInfo {
  label: string;
  compactLabel: string;
  requiresGender: boolean;
  absolutoInfo: string;
  unisexTable?: WeightTableKey;
  mascTable?: WeightTableKey;
  femTable?: WeightTableKey;
}

function resolveAgeDivision(ageByYear: number): AgeDivisionInfo {
  if (ageByYear <= 4) {
    return {
      label: 'Pré-Mirim 1',
      compactLabel: 'Pré-Mirim 1',
      requiresGender: false,
      absolutoInfo: 'Não há absoluto nesta categoria.',
      unisexTable: 'pre_mirim_1',
    };
  }
  if (ageByYear === 5) {
    return {
      label: 'Pré-Mirim 2',
      compactLabel: 'Pré-Mirim 2',
      requiresGender: false,
      absolutoInfo: 'Não há absoluto nesta categoria.',
      unisexTable: 'pre_mirim_2',
    };
  }
  if (ageByYear === 6) {
    return {
      label: 'Pré-Mirim 3',
      compactLabel: 'Pré-Mirim 3',
      requiresGender: false,
      absolutoInfo: 'Não há absoluto nesta categoria.',
      unisexTable: 'pre_mirim_3',
    };
  }
  if (ageByYear === 7) {
    return {
      label: 'Mirim 1',
      compactLabel: 'Mirim 1',
      requiresGender: false,
      absolutoInfo: 'Não há absoluto nesta categoria.',
      unisexTable: 'mirim_1',
    };
  }
  if (ageByYear === 8) {
    return {
      label: 'Mirim 2',
      compactLabel: 'Mirim 2',
      requiresGender: false,
      absolutoInfo: 'Não há absoluto nesta categoria.',
      unisexTable: 'mirim_2',
    };
  }
  if (ageByYear === 9) {
    return {
      label: 'Mirim 3',
      compactLabel: 'Mirim 3',
      requiresGender: false,
      absolutoInfo: 'Não há absoluto nesta categoria.',
      unisexTable: 'mirim_3',
    };
  }
  if (ageByYear === 10) {
    return {
      label: 'Infantil 1',
      compactLabel: 'Infantil 1',
      requiresGender: false,
      absolutoInfo: 'Não há absoluto nesta categoria.',
      unisexTable: 'infantil_1',
    };
  }
  if (ageByYear === 11) {
    return {
      label: 'Infantil 2',
      compactLabel: 'Infantil 2',
      requiresGender: false,
      absolutoInfo: 'Não há absoluto nesta categoria.',
      unisexTable: 'infantil_2',
    };
  }
  if (ageByYear === 12) {
    return {
      label: 'Infantil 3',
      compactLabel: 'Infantil 3',
      requiresGender: false,
      absolutoInfo: 'Não há absoluto nesta categoria.',
      unisexTable: 'infantil_3',
    };
  }
  if (ageByYear === 13) {
    return {
      label: 'Infanto-Juvenil 1',
      compactLabel: 'Inf.-Juv. 1',
      requiresGender: false,
      absolutoInfo: 'Não há absoluto nesta categoria.',
      unisexTable: 'infanto_juvenil_1',
    };
  }
  if (ageByYear === 14) {
    return {
      label: 'Infanto-Juvenil 2',
      compactLabel: 'Inf.-Juv. 2',
      requiresGender: false,
      absolutoInfo: 'Não há absoluto nesta categoria.',
      unisexTable: 'infanto_juvenil_2',
    };
  }
  if (ageByYear === 15) {
    return {
      label: 'Infanto-Juvenil 3',
      compactLabel: 'Inf.-Juv. 3',
      requiresGender: false,
      absolutoInfo: 'Não há absoluto nesta categoria.',
      unisexTable: 'infanto_juvenil_3',
    };
  }
  if (ageByYear === 16) {
    return {
      label: 'Juvenil 1',
      compactLabel: 'Juvenil 1',
      requiresGender: true,
      absolutoInfo: 'Absoluto: confira as regras do campeonato.',
      mascTable: 'juvenil_1_masc',
      femTable: 'juvenil_fem',
    };
  }
  if (ageByYear === 17) {
    return {
      label: 'Juvenil 2',
      compactLabel: 'Juvenil 2',
      requiresGender: true,
      absolutoInfo: 'Absoluto: confira as regras do campeonato.',
      mascTable: 'juvenil_2_masc',
      femTable: 'juvenil_fem',
    };
  }

  let masterLabel = 'Adulto';
  if (ageByYear >= 56) {
    masterLabel = 'Master 6';
  } else if (ageByYear >= 51) {
    masterLabel = 'Master 5';
  } else if (ageByYear >= 46) {
    masterLabel = 'Master 4';
  } else if (ageByYear >= 41) {
    masterLabel = 'Master 3';
  } else if (ageByYear >= 36) {
    masterLabel = 'Master 2';
  } else if (ageByYear >= 30) {
    masterLabel = 'Master 1';
  }

  return {
    label: masterLabel,
    compactLabel: masterLabel,
    requiresGender: true,
    absolutoInfo: 'Absoluto: peso livre.',
    mascTable: 'adulto_masc',
    femTable: 'adulto_fem',
  };
}

function lookupWeightClass(
  tableKey: WeightTableKey,
  weightKg: number,
): { weightClassName: string; maxWeightKg: number | null } {
  const limits = FJJERJ_2026_WEIGHT_TABLES[tableKey];
  for (let i = 0; i < limits.length; i += 1) {
    const maxWeight = limits[i];
    if (maxWeight === null || weightKg <= maxWeight) {
      return {
        weightClassName: WEIGHT_CLASS_NAMES[i] ?? 'Pesadíssimo',
        maxWeightKg: maxWeight,
      };
    }
  }
  return {
    weightClassName: WEIGHT_CLASS_NAMES[limits.length - 1] ?? 'Pesadíssimo',
    maxWeightKg: null,
  };
}

function extractBirthYear(birthDate: string | null | undefined): number | null {
  if (!birthDate) return null;
  const match = /^(\d{4})-\d{2}-\d{2}$/.exec(birthDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  if (!Number.isInteger(year) || year < 1900 || year > 2100) return null;
  return year;
}

export function formatKgBR(value: number): string {
  return `${value.toLocaleString('pt-BR', {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 1,
    maximumFractionDigits: 1,
  })} kg`;
}

export interface WeightClassPreview {
  weightClassName: string;
  maxWeightKg: number | null;
}

export interface BjjCategoryResult {
  status: 'complete' | 'needs_gender' | 'incomplete';
  ageByYear: number | null;
  ageDivisionLabel: string | null;
  genderLabel: string | null;
  beltLabel: string | null;
  weightClassName: string | null;
  maxWeightKg: number | null;
  marginToLimitKg: number | null;
  absolutoInfo: string | null;
  fullLabel: string | null;
  compactLabel: string | null;
  masculinoPreview?: WeightClassPreview;
  femininoPreview?: WeightClassPreview;
  missingFields: string[];
}

/**
 * Calcula a categoria oficial de competição (FJJERJ Com Kimono) com base no
 * ano de nascimento (anoAtual - anoNascimento), peso em kg, faixa e sexo.
 */
export function calculateBjjCategory(params: {
  birthDate?: string | null;
  weightKg?: number | null;
  belt?: BeltColor | null;
  gender?: AthleteGender | null;
  referenceYear?: number;
}): BjjCategoryResult {
  const refYear = params.referenceYear ?? new Date().getFullYear();
  const birthYear = extractBirthYear(params.birthDate);
  const beltLabel = params.belt ? BELT_MAP[params.belt]?.label ?? null : null;
  const hasWeight =
    typeof params.weightKg === 'number' &&
    Number.isFinite(params.weightKg) &&
    params.weightKg > 0;
  const weightKg = hasWeight ? Number(params.weightKg) : null;

  const missingFields: string[] = [];
  if (birthYear === null) {
    missingFields.push('data de nascimento');
  }
  if (weightKg === null) {
    missingFields.push('peso (kg)');
  }

  if (birthYear === null) {
    return {
      status: 'incomplete',
      ageByYear: null,
      ageDivisionLabel: null,
      genderLabel: null,
      beltLabel,
      weightClassName: null,
      maxWeightKg: null,
      marginToLimitKg: null,
      absolutoInfo: null,
      fullLabel: null,
      compactLabel: null,
      missingFields,
    };
  }

  const ageByYear = Math.max(0, refYear - birthYear);
  const division = resolveAgeDivision(ageByYear);

  if (weightKg === null) {
    return {
      status: 'incomplete',
      ageByYear,
      ageDivisionLabel: division.label,
      genderLabel:
        division.requiresGender && params.gender
          ? params.gender === 'masculino'
            ? 'Masculino'
            : 'Feminino'
          : null,
      beltLabel,
      weightClassName: null,
      maxWeightKg: null,
      marginToLimitKg: null,
      absolutoInfo: division.absolutoInfo,
      fullLabel: null,
      compactLabel: null,
      missingFields,
    };
  }

  if (division.requiresGender && !params.gender) {
    const mascPreview = division.mascTable
      ? lookupWeightClass(division.mascTable, weightKg)
      : undefined;
    const femPreview = division.femTable
      ? lookupWeightClass(division.femTable, weightKg)
      : undefined;

    return {
      status: 'needs_gender',
      ageByYear,
      ageDivisionLabel: division.label,
      genderLabel: null,
      beltLabel,
      weightClassName: null,
      maxWeightKg: null,
      marginToLimitKg: null,
      absolutoInfo: division.absolutoInfo,
      fullLabel: null,
      compactLabel: null,
      masculinoPreview: mascPreview,
      femininoPreview: femPreview,
      missingFields: ['sexo (Masculino/Feminino)'],
    };
  }

  const resolvedTable: WeightTableKey = division.requiresGender
    ? params.gender === 'feminino'
      ? division.femTable!
      : division.mascTable!
    : division.unisexTable!;

  const { weightClassName, maxWeightKg } = lookupWeightClass(resolvedTable, weightKg);
  const marginToLimitKg =
    maxWeightKg !== null ? Number((maxWeightKg - weightKg).toFixed(1)) : null;
  const genderLabel = division.requiresGender
    ? params.gender === 'feminino'
      ? 'Feminino'
      : 'Masculino'
    : null;
  const compactGender = division.requiresGender
    ? params.gender === 'feminino'
      ? 'Fem.'
      : 'Masc.'
    : null;

  const divisionWithGender = genderLabel ? `${division.label} ${genderLabel}` : division.label;
  const fullParts = [divisionWithGender];
  if (beltLabel) fullParts.push(beltLabel);
  fullParts.push(weightClassName);

  const compactPrefix = compactGender
    ? `${division.compactLabel} ${compactGender}`
    : division.compactLabel;

  return {
    status: 'complete',
    ageByYear,
    ageDivisionLabel: division.label,
    genderLabel,
    beltLabel,
    weightClassName,
    maxWeightKg,
    marginToLimitKg,
    absolutoInfo: division.absolutoInfo,
    fullLabel: fullParts.join(' • '),
    compactLabel: `${compactPrefix} • ${weightClassName}`,
    missingFields: [],
  };
}
