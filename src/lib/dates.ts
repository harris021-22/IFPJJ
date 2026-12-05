import type { Timestamp } from 'firebase/firestore';
import type { PaymentStatus } from '../types/models';

const MONTH_NAMES_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Retorna a data local atual no formato YYYY-MM-DD.
 */
export function getTodayDateString(baseDate = new Date()): string {
  const year = baseDate.getFullYear();
  const month = pad2(baseDate.getMonth() + 1);
  const day = pad2(baseDate.getDate());
  return `${year}-${month}-${day}`;
}

/**
 * Desloca uma data YYYY-MM-DD em `deltaDays` dias e retorna no formato YYYY-MM-DD.
 */
export function shiftDateString(dateStr: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) {
    const fallback = new Date();
    fallback.setDate(fallback.getDate() + deltaDays);
    return getTodayDateString(fallback);
  }
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  d.setDate(d.getDate() + deltaDays);
  return getTodayDateString(d);
}

export function getYesterdayDateString(baseDate = new Date()): string {
  return shiftDateString(getTodayDateString(baseDate), -1);
}

/**
 * Retorna o mês de referência atual no formato YYYY-MM.
 */
export function getCurrentMonthString(baseDate = new Date()): string {
  const year = baseDate.getFullYear();
  const month = pad2(baseDate.getMonth() + 1);
  return `${year}-${month}`;
}

/**
 * Retorna um Date representando o fim do dia atual (23:59:59.999) no fuso local.
 */
export function getEndOfTodayDate(baseDate = new Date()): Date {
  return new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate(),
    23,
    59,
    59,
    999,
  );
}

/**
 * Calcula a data de vencimento YYYY-MM-DD para um mês YYYY-MM e dia do mês.
 */
export function buildDueDate(referenceMonth: string, dueDay: number): string {
  const [yStr, mStr] = referenceMonth.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const lastDayOfMonth = new Date(year, month, 0).getDate();
  const clampedDay = Math.max(1, Math.min(dueDay, lastDayOfMonth));
  return `${yStr}-${mStr}-${pad2(clampedDay)}`;
}

/**
 * Verifica se uma cobrança não paga já venceu em relação a uma data YYYY-MM-DD.
 */
export function isPaymentOverdue(
  dueDate: string,
  status: PaymentStatus,
  todayStr = getTodayDateString(),
): boolean {
  if (status === 'pago') return false;
  return dueDate < todayStr;
}

/**
 * Converte Timestamp do Firestore ou string ISO/YYYY-MM-DD em Date local seguro.
 */
export function toDateSafe(value: Timestamp | string | Date | null | undefined): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [y, m, d] = value.split('-').map(Number);
      return new Date(y, m - 1, d);
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function') {
    return value.toDate();
  }
  return null;
}

export function formatDateBR(value: Timestamp | string | Date | null | undefined): string {
  const date = toDateSafe(value);
  if (!date) return '—';
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}`;
}

export function formatDateTimeBR(value: Timestamp | string | Date | null | undefined): string {
  const date = toDateSafe(value);
  if (!date) return '—';
  return `${formatDateBR(date)} às ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatMonthBR(yyyyMm: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(yyyyMm);
  if (!match) return yyyyMm;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const label = MONTH_NAMES_PT[monthIdx] ?? match[2];
  return `${label}/${year}`;
}

/**
 * Retorna texto legível de tempo decorrido desde uma data YYYY-MM-DD (ex: "1 ano e 4 meses").
 */
export function formatDurationSince(dateStr: string, referenceDate = new Date()): string {
  const start = toDateSafe(dateStr);
  if (!start) return '—';

  const end = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
  );
  if (start > end) return 'Hoje';

  let months =
    (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth());
  if (end.getDate() < start.getDate()) {
    months -= 1;
  }

  if (months <= 0) {
    const diffDays = Math.max(
      0,
      Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)),
    );
    if (diffDays === 0) return 'Hoje';
    return diffDays === 1 ? '1 dia' : `${diffDays} dias`;
  }

  const years = Math.floor(months / 12);
  const remMonths = months % 12;

  if (years === 0) {
    return remMonths === 1 ? '1 mês' : `${remMonths} meses`;
  }
  const yearPart = years === 1 ? '1 ano' : `${years} anos`;
  if (remMonths === 0) return yearPart;
  const monthPart = remMonths === 1 ? '1 mês' : `${remMonths} meses`;
  return `${yearPart} e ${monthPart}`;
}

/**
 * Verifica se uma string YYYY-MM-DD representa uma data de calendário válida.
 */
export function isValidIsoDateString(dateStr: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  return (
    parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
  );
}

/**
 * Calcula a idade em anos completos a partir de uma data YYYY-MM-DD.
 * Retorna null se a data for vazia, inválida ou futura.
 */
export function getAgeFromBirthDate(
  birthDate: string | null | undefined,
  referenceDate = new Date(),
): number | null {
  if (!birthDate || !isValidIsoDateString(birthDate)) return null;
  const [year, month, day] = birthDate.trim().split('-').map(Number);
  if (year < 1900) return null;

  const refYear = referenceDate.getFullYear();
  const refMonth = referenceDate.getMonth() + 1;
  const refDay = referenceDate.getDate();

  let age = refYear - year;
  if (refMonth < month || (refMonth === month && refDay < day)) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

/**
 * Retorna true quando a pessoa tem 18 anos ou mais.
 */
export function isAdultFromBirthDate(
  birthDate: string | null | undefined,
  referenceDate = new Date(),
): boolean {
  const age = getAgeFromBirthDate(birthDate, referenceDate);
  return age !== null && age >= 18;
}

/**
 * Retorna true quando a pessoa tem menos de 18 anos (menor de idade).
 */
export function isMinorFromBirthDate(
  birthDate: string | null | undefined,
  referenceDate = new Date(),
): boolean {
  const age = getAgeFromBirthDate(birthDate, referenceDate);
  return age !== null && age < 18;
}

/**
 * Gera lista ordenada de meses YYYY-MM nos últimos N meses (incluindo o atual).
 */
export function getMonthRange(monthsCount: number, endDate = new Date()): string[] {
  const count = Math.max(1, monthsCount);
  const result: string[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const d = new Date(endDate.getFullYear(), endDate.getMonth() - offset, 1);
    result.push(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}`);
  }
  return result;
}
