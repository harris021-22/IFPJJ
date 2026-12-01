import { BELT_OPTIONS } from '../config/brand';
import type { Payment, Polo, Student } from '../types/models';
import { formatMonthBR } from './dates';

export interface MonthlyMovementPoint {
  month: string;
  label: string;
  entries: number;
  exits: number;
  net: number;
  activeSnapshot: number;
}

export interface BeltDistributionPoint {
  belt: string;
  label: string;
  count: number;
  bgHex: string;
}

export interface PoloBreakdownRow {
  poloId: string;
  poloName: string;
  active: boolean;
  totalActiveStudents: number;
  totalInactiveStudents: number;
  pendingApprovals: number;
  paidCount: number;
  unpaidCount: number;
  monthlyRevenuePaid: number;
  monthlyRevenuePending: number;
}

function monthFromIso(dateStr: string | null | undefined): string | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const match = /^(\d{4}-\d{2})/.exec(dateStr.trim());
  return match ? match[1] : null;
}

/**
 * Calcula entradas vs. saídas mensais para os meses fornecidos (ex: últimos 6/12 meses).
 * Permite filtrar por um poloId específico ou considerar toda a rede.
 */
export function computeMonthlyMovement(
  students: Student[],
  months: string[],
  poloIdFilter?: string,
): MonthlyMovementPoint[] {
  const scoped = poloIdFilter
    ? students.filter((s) => s.poloId === poloIdFilter)
    : students;

  const approvedStudents = scoped.filter((s) => s.approvalStatus !== 'recusado');

  return months.map((month) => {
    let entries = 0;
    let exits = 0;
    let activeSnapshot = 0;

    for (const s of approvedStudents) {
      const enrolledMonth = monthFromIso(s.enrolledAt);
      const deactivatedMonth = monthFromIso(s.deactivatedAt);

      if (s.status !== 'pendente_aprovacao' && enrolledMonth === month) {
        entries += 1;
      }
      if (deactivatedMonth === month) {
        exits += 1;
      }

      if (
        s.status !== 'pendente_aprovacao' &&
        enrolledMonth &&
        enrolledMonth <= month &&
        (!deactivatedMonth || deactivatedMonth > month)
      ) {
        activeSnapshot += 1;
      }
    }

    return {
      month,
      label: formatMonthBR(month),
      entries,
      exits,
      net: entries - exits,
      activeSnapshot,
    };
  });
}

export function computeBeltDistribution(
  students: Student[],
  poloIdFilter?: string,
): BeltDistributionPoint[] {
  const scoped = students.filter(
    (s) => s.status === 'ativo' && (!poloIdFilter || s.poloId === poloIdFilter),
  );

  return BELT_OPTIONS.map((belt) => ({
    belt: belt.value,
    label: belt.label.replace('Faixa ', ''),
    count: scoped.filter((s) => s.currentBelt === belt.value).length,
    bgHex: belt.bgHex,
  })).filter((item) => item.count > 0);
}

export function computePoloBreakdown(
  polos: Polo[],
  students: Student[],
  payments: Payment[],
  referenceMonth?: string,
): PoloBreakdownRow[] {
  return polos.map((polo) => {
    const poloStudents = students.filter((s) => s.poloId === polo.id);
    const activeStudents = poloStudents.filter((s) => s.status === 'ativo');
    const inactiveStudents = poloStudents.filter((s) => s.status === 'inativo');
    const pendingApprovals = poloStudents.filter((s) => s.status === 'pendente_aprovacao');

    const paidCount = activeStudents.filter((s) => s.paymentStatus === 'pago').length;
    const unpaidCount = activeStudents.filter((s) => s.paymentStatus !== 'pago').length;

    const scopedPayments = payments.filter(
      (p) => p.poloId === polo.id && (!referenceMonth || p.referenceMonth === referenceMonth),
    );

    const monthlyRevenuePaid = scopedPayments
      .filter((p) => p.status === 'pago')
      .reduce((acc, p) => acc + p.amount, 0);

    const monthlyRevenuePending = scopedPayments
      .filter((p) => p.status !== 'pago')
      .reduce((acc, p) => acc + p.amount, 0);

    return {
      poloId: polo.id,
      poloName: polo.name,
      active: polo.active,
      totalActiveStudents: activeStudents.length,
      totalInactiveStudents: inactiveStudents.length,
      pendingApprovals: pendingApprovals.length,
      paidCount,
      unpaidCount,
      monthlyRevenuePaid,
      monthlyRevenuePending,
    };
  });
}
