import type {
  BillingSettings,
  PayingRole,
  Student,
  UserProfile,
  UserRole,
} from '../types/models';
import { toDateSafe } from './dates';

export const BILLING_DUE_DAY = 5;
export const BILLING_GRACE_UNTIL_DAY = 15;
export const PAYING_ROLES: PayingRole[] = ['aluno', 'monitor', 'professor', 'developer'];

export interface BrasiliaDateParts {
  year: number;
  month: number;
  day: number;
  yyyyMm: string;
  yyyyMmDd: string;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Extrai ano, mês e dia no fuso oficial de Brasília (America/Sao_Paulo, UTC-03:00),
 * independente do fuso do navegador ou do servidor.
 */
export function getBrasiliaDateParts(baseDate = new Date()): BrasiliaDateParts {
  const shifted = new Date(baseDate.getTime() - 3 * 60 * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const yyyyMm = `${year}-${pad2(month)}`;
  return {
    year,
    month,
    day,
    yyyyMm,
    yyyyMmDd: `${yyyyMm}-${pad2(day)}`,
  };
}

export function getNextMonthString(yyyyMm: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(yyyyMm);
  if (!match) {
    const parts = getBrasiliaDateParts();
    return getNextMonthString(parts.yyyyMm);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month === 12) {
    return `${year + 1}-01`;
  }
  return `${year}-${pad2(month + 1)}`;
}

export function getMonthDueDate(yyyyMm: string, dueDay = BILLING_DUE_DAY): string {
  const [yStr, mStr] = yyyyMm.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const lastDay = new Date(year, month, 0).getDate();
  const clamped = Math.max(1, Math.min(dueDay, lastDay));
  return `${yStr}-${mStr}-${pad2(clamped)}`;
}

export function getMonthGraceEndDateString(
  yyyyMm: string,
  graceUntilDay = BILLING_GRACE_UNTIL_DAY,
): string {
  const [yStr, mStr] = yyyyMm.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const lastDay = new Date(year, month, 0).getDate();
  const clamped = Math.max(1, Math.min(graceUntilDay, lastDay));
  return `${yStr}-${mStr}-${pad2(clamped)}`;
}

/**
 * Retorna um Date representando 23:59:59.999 BRT (UTC-03:00) do dia limite de carência
 * de um determinado mês (YYYY-MM).
 */
export function getGraceEndDate(
  yyyyMm: string,
  graceUntilDay = BILLING_GRACE_UNTIL_DAY,
): Date {
  const dateStr = getMonthGraceEndDateString(yyyyMm, graceUntilDay);
  return new Date(`${dateStr}T23:59:59.999-03:00`);
}

/**
 * Ao quitar a mensalidade do mês `paidMonth`, libera acesso até o dia 15 do mês seguinte
 * às 23:59:59.999 BRT (dia 16 às 00:00:00 BRT bloqueia automaticamente se não renovar).
 */
export function computeAccessValidUntilForPaidMonth(
  paidMonth: string,
  graceUntilDay = BILLING_GRACE_UNTIL_DAY,
): Date {
  const nextMonth = getNextMonthString(paidMonth);
  return getGraceEndDate(nextMonth, graceUntilDay);
}

/**
 * Regra de entrada na rede IFPJJ:
 * - Entrada entre dia 01 e dia 15: paga o mês corrente (vencimento dia 5), acesso inicial até dia 15 deste mês.
 * - Entrada a partir do dia 16 (ex.: dia 20): NÃO paga o mês corrente; acesso liberado até dia 15 do mês seguinte,
 *   e a 1ª cobrança vence no dia 5 do mês seguinte.
 */
export function computeInitialAccessOnEnrollment(
  enrollmentDate = new Date(),
  graceUntilDay = BILLING_GRACE_UNTIL_DAY,
): {
  accessValidUntil: Date;
  firstBillingMonth: string;
  exemptCurrentMonth: boolean;
} {
  const { day, yyyyMm } = getBrasiliaDateParts(enrollmentDate);
  if (day > graceUntilDay) {
    const nextMonth = getNextMonthString(yyyyMm);
    return {
      accessValidUntil: getGraceEndDate(nextMonth, graceUntilDay),
      firstBillingMonth: nextMonth,
      exemptCurrentMonth: true,
    };
  }
  return {
    accessValidUntil: getGraceEndDate(yyyyMm, graceUntilDay),
    firstBillingMonth: yyyyMm,
    exemptCurrentMonth: false,
  };
}

export function isPayingRole(role: UserRole): role is PayingRole {
  return role !== 'admin';
}

export type CheckInAccessState =
  | 'liberado'
  | 'carencia'
  | 'bloqueado'
  | 'isento'
  | 'override_admin';

export interface CheckInAccessEvaluation {
  allowed: boolean;
  state: CheckInAccessState;
  inGracePeriod: boolean;
  graceEndsAt: Date | null;
  accessValidUntil: Date | null;
  message: string;
}

export function evaluateMemberCheckInAccess(params: {
  userProfile?: UserProfile | null;
  studentProfile?: Student | null;
  billingSettings?: BillingSettings | null;
  now?: Date;
}): CheckInAccessEvaluation {
  const now = params.now ?? new Date();
  const user = params.userProfile ?? null;
  const student = params.studentProfile ?? null;
  const settings = params.billingSettings ?? null;

  if (user && !isPayingRole(user.role)) {
    return {
      allowed: true,
      state: 'isento',
      inGracePeriod: false,
      graceEndsAt: null,
      accessValidUntil: null,
      message: 'Administrador isento de mensalidade.',
    };
  }

  if (settings && settings.blockCheckInWhenOverdue === false) {
    return {
      allowed: true,
      state: 'liberado',
      inGracePeriod: false,
      graceEndsAt: null,
      accessValidUntil: null,
      message: 'Check-in liberado pela configuração da academia.',
    };
  }

  const isExempt = Boolean(user?.billingExempt || student?.billingExempt);
  if (isExempt) {
    return {
      allowed: true,
      state: 'isento',
      inGracePeriod: false,
      graceEndsAt: null,
      accessValidUntil: null,
      message: 'Acesso liberado (Bolsista / Isento).',
    };
  }

  const overrideUntil = toDateSafe(
    user?.manualAccessOverrideUntil ?? student?.manualAccessOverrideUntil ?? null,
  );
  if (overrideUntil && now <= overrideUntil) {
    return {
      allowed: true,
      state: 'override_admin',
      inGracePeriod: false,
      graceEndsAt: overrideUntil,
      accessValidUntil: overrideUntil,
      message: 'Acesso liberado temporariamente pela administração.',
    };
  }

  const accessValidUntil = toDateSafe(
    user?.accessValidUntil ?? student?.accessValidUntil ?? null,
  );

  if (!accessValidUntil) {
    return {
      allowed: false,
      state: 'bloqueado',
      inGracePeriod: false,
      graceEndsAt: null,
      accessValidUntil: null,
      message:
        'Sua mensalidade ainda não foi regularizada. Acesse "Minha Mensalidade" para pagar via Pix ou Cartão e liberar o check-in na hora.',
    };
  }

  if (now > accessValidUntil) {
    return {
      allowed: false,
      state: 'bloqueado',
      inGracePeriod: false,
      graceEndsAt: accessValidUntil,
      accessValidUntil,
      message:
        'Prazo de tolerância (dia 15) encerrado. Regularize sua mensalidade em "Minha Mensalidade" para liberar o check-in automaticamente.',
    };
  }

  const { day, yyyyMm } = getBrasiliaDateParts(now);
  const dueDay = settings?.dueDay ?? BILLING_DUE_DAY;
  const graceDay = settings?.graceUntilDay ?? BILLING_GRACE_UNTIL_DAY;
  const paymentStatus = user?.paymentStatus ?? student?.paymentStatus ?? 'pendente';
  const sameMonthGraceEnd = getGraceEndDate(yyyyMm, graceDay);

  // Carência: entre o dia 6 e o dia 15 quando o pagamento do mês corrente ainda não consta como pago
  // e o accessValidUntil expira no dia 15 deste mês.
  const inGraceWindow =
    day > dueDay &&
    day <= graceDay &&
    paymentStatus !== 'pago' &&
    Math.abs(accessValidUntil.getTime() - sameMonthGraceEnd.getTime()) <= 24 * 60 * 60 * 1000;

  if (inGraceWindow) {
    return {
      allowed: true,
      state: 'carencia',
      inGracePeriod: true,
      graceEndsAt: accessValidUntil,
      accessValidUntil,
      message: `Mensalidade vencida no dia ${dueDay}. Você pode treinar até o dia ${graceDay}; após essa data o check-in será bloqueado automaticamente.`,
    };
  }

  return {
    allowed: true,
    state: 'liberado',
    inGracePeriod: false,
    graceEndsAt: accessValidUntil,
    accessValidUntil,
    message: 'Mensalidade em dia. Bom treino!',
  };
}
