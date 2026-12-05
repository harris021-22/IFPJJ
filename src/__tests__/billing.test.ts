import { describe, expect, it } from 'vitest';
import {
  computeAccessValidUntilForPaidMonth,
  computeInitialAccessOnEnrollment,
  evaluateMemberCheckInAccess,
  getBrasiliaDateParts,
  getGraceEndDate,
} from '../lib/billing';
import type { BillingSettings, UserProfile } from '../types/models';

const blockingSettings: BillingSettings = {
  id: 'default',
  gateway: 'mercadopago',
  gatewayConnected: true,
  environment: 'production',
  defaultPlanId: 'plan-1',
  dueDay: 5,
  graceUntilDay: 15,
  invoiceGenerationDay: 1,
  blockCheckInWhenOverdue: true,
  allowRecurringCard: true,
  allowMonthlyPix: true,
  allowProfessorCashAndScholarship: true,
};

function makeUser(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: 'user-1',
    name: 'Membro Teste',
    email: 'membro@ifpjj.com',
    role: 'aluno',
    poloIds: ['polo-1'],
    active: true,
    dueDay: 5,
    billingExempt: false,
    paymentStatus: 'pendente',
    ...overrides,
  };
}

describe('Motor de Cobrança e Calendário (Dia 5 / Dia 15 / Dia 16) — IFPJJ', () => {
  it('calcula partes de data corretamente no fuso de Brasília (UTC-03:00)', () => {
    const utcMoment = new Date('2026-12-16T02:30:00.000Z'); // 23:30 de 15/12 em Brasília
    const parts = getBrasiliaDateParts(utcMoment);
    expect(parts.yyyyMmDd).toBe('2026-12-15');
    expect(parts.day).toBe(15);
  });

  it('aplica regra de entrada: dia 10/15 paga mês atual; dia 16/20 isenta mês atual e cobra próximo mês', () => {
    const day10 = new Date('2026-12-10T14:00:00.000-03:00');
    const res10 = computeInitialAccessOnEnrollment(day10);
    expect(res10.exemptCurrentMonth).toBe(false);
    expect(res10.firstBillingMonth).toBe('2026-12');
    expect(getBrasiliaDateParts(res10.accessValidUntil).yyyyMmDd).toBe('2026-12-15');

    const day15 = new Date('2026-12-15T20:00:00.000-03:00');
    const res15 = computeInitialAccessOnEnrollment(day15);
    expect(res15.exemptCurrentMonth).toBe(false);
    expect(res15.firstBillingMonth).toBe('2026-12');

    const day16 = new Date('2026-12-16T00:05:00.000-03:00');
    const res16 = computeInitialAccessOnEnrollment(day16);
    expect(res16.exemptCurrentMonth).toBe(true);
    expect(res16.firstBillingMonth).toBe('2027-01');
    expect(getBrasiliaDateParts(res16.accessValidUntil).yyyyMmDd).toBe('2027-01-15');

    const day20 = new Date('2026-12-20T18:00:00.000-03:00');
    const res20 = computeInitialAccessOnEnrollment(day20);
    expect(res20.exemptCurrentMonth).toBe(true);
    expect(res20.firstBillingMonth).toBe('2027-01');
    expect(getBrasiliaDateParts(res20.accessValidUntil).yyyyMmDd).toBe('2027-01-15');
  });

  it('avança accessValidUntil para o dia 15 do mês seguinte ao pagar (inclusive virada de ano)', () => {
    const until = computeAccessValidUntilForPaidMonth('2026-12');
    expect(getBrasiliaDateParts(until).yyyyMmDd).toBe('2027-01-15');
    expect(until.toISOString()).toBe('2027-01-16T02:59:59.999Z');
  });

  it('nunca bloqueia o check-in por inadimplência ou prazo de 15 dias para cargos pagantes', () => {
    const decGraceEnd = getGraceEndDate('2026-12').toISOString();

    for (const role of ['aluno', 'monitor', 'professor', 'developer'] as const) {
      const user = makeUser({
        role,
        paymentStatus: 'atrasado',
        accessValidUntil: decGraceEnd,
      });

      const onDay10 = evaluateMemberCheckInAccess({
        userProfile: user,
        billingSettings: blockingSettings,
        now: new Date('2026-12-10T19:00:00.000-03:00'),
      });
      expect(onDay10.allowed).toBe(true);
      expect(onDay10.state).toBe('liberado');
      expect(onDay10.inGracePeriod).toBe(false);

      const onDay16Start = evaluateMemberCheckInAccess({
        userProfile: user,
        billingSettings: blockingSettings,
        now: new Date('2026-12-16T00:00:00.000-03:00'),
      });
      expect(onDay16Start.allowed).toBe(true);
      expect(onDay16Start.state).toBe('liberado');
    }
  });

  it('identifica Administrador e Bolsista como isentos e libera membros sem bloqueio', () => {
    const adminUser = makeUser({ role: 'admin', accessValidUntil: null });
    const adminEval = evaluateMemberCheckInAccess({
      userProfile: adminUser,
      billingSettings: blockingSettings,
      now: new Date('2026-12-20T10:00:00.000-03:00'),
    });
    expect(adminEval.allowed).toBe(true);
    expect(adminEval.state).toBe('isento');

    const scholarUser = makeUser({ role: 'aluno', billingExempt: true, accessValidUntil: null });
    const scholarEval = evaluateMemberCheckInAccess({
      userProfile: scholarUser,
      billingSettings: blockingSettings,
      now: new Date('2026-12-20T10:00:00.000-03:00'),
    });
    expect(scholarEval.allowed).toBe(true);
    expect(scholarEval.state).toBe('isento');

    const overdueUser = makeUser({
      role: 'professor',
      paymentStatus: 'atrasado',
      accessValidUntil: '2026-11-15T23:59:59.999-03:00',
    });
    const overdueRes = evaluateMemberCheckInAccess({
      userProfile: overdueUser,
      billingSettings: blockingSettings,
      now: new Date('2026-12-20T10:00:00.000-03:00'),
    });
    expect(overdueRes.allowed).toBe(true);
    expect(overdueRes.state).toBe('liberado');
  });
});
