import type {
  BeltColor,
  BillingMode,
  CashSettlementStatus,
  PaymentMethod,
  PlanInterval,
  UserRole,
} from '../types/models';
import { getBrasiliaDateParts } from '../lib/billing';

export const BRAND = {
  shortName: 'IFPJJ',
  fullName: 'IFPJJ — Rede de Jiu-Jitsu',
  tagline: 'Gestão de Polos, Tatame e Graduações',
  defaultMonthlyFee: 180,
  defaultDueDay: 5,
  defaultGraceUntilDay: 15,
  defaultPlanName: 'Plano Mensal IFPJJ',
} as const;

export interface BeltMeta {
  value: BeltColor;
  label: string;
  bgHex: string;
  textHex: string;
  borderHex: string;
  tipHex: string;
  maxStripes: number;
}

export const BELT_OPTIONS: BeltMeta[] = [
  {
    value: 'branca',
    label: 'Faixa Branca',
    bgHex: '#F8FAFC',
    textHex: '#0F172A',
    borderHex: '#CBD5E1',
    tipHex: '#0F172A',
    maxStripes: 4,
  },
  {
    value: 'cinza',
    label: 'Faixa Cinza',
    bgHex: '#94A3B8',
    textHex: '#FFFFFF',
    borderHex: '#64748B',
    tipHex: '#0F172A',
    maxStripes: 4,
  },
  {
    value: 'amarela',
    label: 'Faixa Amarela',
    bgHex: '#FACC15',
    textHex: '#0F172A',
    borderHex: '#CA8A04',
    tipHex: '#0F172A',
    maxStripes: 4,
  },
  {
    value: 'laranja',
    label: 'Faixa Laranja',
    bgHex: '#F97316',
    textHex: '#FFFFFF',
    borderHex: '#C2410C',
    tipHex: '#0F172A',
    maxStripes: 4,
  },
  {
    value: 'verde',
    label: 'Faixa Verde',
    bgHex: '#16A34A',
    textHex: '#FFFFFF',
    borderHex: '#15803D',
    tipHex: '#0F172A',
    maxStripes: 4,
  },
  {
    value: 'azul',
    label: 'Faixa Azul',
    bgHex: '#1D4ED8',
    textHex: '#FFFFFF',
    borderHex: '#1E40AF',
    tipHex: '#0F172A',
    maxStripes: 4,
  },
  {
    value: 'roxa',
    label: 'Faixa Roxa',
    bgHex: '#7E22CE',
    textHex: '#FFFFFF',
    borderHex: '#6B21A8',
    tipHex: '#0F172A',
    maxStripes: 4,
  },
  {
    value: 'marrom',
    label: 'Faixa Marrom',
    bgHex: '#78350F',
    textHex: '#FFFFFF',
    borderHex: '#451A03',
    tipHex: '#0F172A',
    maxStripes: 4,
  },
  {
    value: 'preta',
    label: 'Faixa Preta',
    bgHex: '#0F172A',
    textHex: '#FFFFFF',
    borderHex: '#020617',
    tipHex: '#C81E1E',
    maxStripes: 10,
  },
];

export const BELT_MAP: Record<BeltColor, BeltMeta> = BELT_OPTIONS.reduce(
  (acc, item) => {
    acc[item.value] = item;
    return acc;
  },
  {} as Record<BeltColor, BeltMeta>,
);

export function getMaxStripesForBelt(belt: BeltColor): number {
  return BELT_MAP[belt]?.maxStripes ?? 4;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  developer: 'Desenvolvedor',
  admin: 'Administrador',
  professor: 'Professor',
  monitor: 'Monitor',
  aluno: 'Aluno',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  pix: 'Pix',
  cartao: 'Cartão',
  dinheiro: 'Dinheiro',
  saldo_mp: 'Saldo MP',
};

export const BILLING_MODE_LABELS: Record<BillingMode, string> = {
  mp_recorrente: 'Cartão Recorrente (MP)',
  mp_mensal_pix: 'Pix Mensal (MP)',
  dinheiro: 'Dinheiro (Presencial)',
  bolsista: 'Bolsista (Isento)',
};

export const PLAN_INTERVAL_LABELS: Record<PlanInterval, string> = {
  monthly: 'Mensal',
  quarterly: 'Trimestral',
  semiannual: 'Semestral',
  annual: 'Anual',
};

export const CASH_SETTLEMENT_LABELS: Record<CashSettlementStatus, string> = {
  nao_aplicavel: 'Não aplicável',
  pendente_repasse: 'Pendente de repasse',
  repassado_admin: 'Repassado ao Admin',
};

export const HOLIDAY_LOGO_END_DATE = '2027-01-05';

/**
 * Retorna a logo temática de fim de ano até 05/01/2027 (horário de Brasília)
 * e volta automaticamente para a logo original a partir de 06/01/2027.
 */
export function getHeaderLogoSrc(baseDate = new Date()): string {
  const { yyyyMmDd } = getBrasiliaDateParts(baseDate);
  return yyyyMmDd <= HOLIDAY_LOGO_END_DATE ? '/icons/logo-natal.jpg' : '/icons/logo.png';
}
