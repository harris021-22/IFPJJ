import { describe, expect, it } from 'vitest';
import {
  canStaffManageStudentAttendance,
  canStaffUndoAttendanceRecord,
  computeAttendanceCountersOnAdd,
  computeAttendanceCountersOnUndo,
  formatAttendanceProvenance,
  getAttendanceMethodBadge,
  getManualAttendanceBillingWarning,
} from '../lib/attendance';
import { shiftDateString } from '../lib/dates';
import type { BillingSettings, Student, UserProfile } from '../types/models';

const billingSettings: BillingSettings = {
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
    uid: 'staff-1',
    name: 'Carlos Silva',
    email: 'carlos@ifpjj.com',
    role: 'professor',
    poloIds: ['polo-1'],
    active: true,
    ...overrides,
  };
}

function makeStudent(overrides: Partial<Student> = {}): Student {
  return {
    id: 'student-1',
    uid: 'student-uid-1',
    memberRole: 'aluno',
    fullName: 'João Pedro',
    email: 'joao@ifpjj.com',
    phone: '11999990000',
    birthDate: '1998-05-10',
    emergencyContact: 'Maria 11988880000',
    poloId: 'polo-1',
    professorId: 'staff-1',
    status: 'ativo',
    approvalStatus: 'aprovado',
    currentBelt: 'azul',
    stripes: 1,
    currentBeltDate: '2026-10-01',
    classesSinceLastBelt: 12,
    totalClasses: 40,
    lastCheckInDate: '2026-12-01',
    paymentStatus: 'pago',
    dueDay: 5,
    accessValidUntil: '2026-12-31T23:59:59.999-03:00',
    enrolledAt: '2025-01-10',
    ...overrides,
  };
}

describe('Presença Manual, Retroativa, Desfazer e Transparência — IFPJJ', () => {
  it('valida permissões de presença por cargo e polo (professor, monitor, admin e developer)', () => {
    const studentPolo1 = makeStudent({ id: 'stu-1', uid: 'stu-uid-1', poloId: 'polo-1' });
    const studentSemPolo = makeStudent({ id: 'stu-2', poloId: '' });

    const admin = makeUser({ uid: 'adm-1', role: 'admin', poloIds: [] });
    const developer = makeUser({ uid: 'dev-1', role: 'developer', poloIds: [] });
    const profPolo1 = makeUser({ uid: 'prof-1', role: 'professor', poloIds: ['polo-1'] });
    const profPolo2 = makeUser({ uid: 'prof-2', role: 'professor', poloIds: ['polo-2'] });
    const monitorPolo1 = makeUser({ uid: 'mon-1', role: 'monitor', poloIds: ['polo-1'] });
    const monitorOwnCard = makeStudent({ id: 'mon-1', uid: 'mon-1', poloId: 'polo-1' });

    expect(canStaffManageStudentAttendance(admin, studentPolo1)).toBe(true);
    expect(canStaffManageStudentAttendance(developer, studentPolo1)).toBe(true);
    expect(canStaffManageStudentAttendance(profPolo1, studentPolo1)).toBe(true);
    expect(canStaffManageStudentAttendance(profPolo2, studentPolo1)).toBe(false);
    expect(canStaffManageStudentAttendance(monitorPolo1, studentPolo1)).toBe(true);
    expect(canStaffManageStudentAttendance(monitorPolo1, monitorOwnCard)).toBe(false);
    expect(canStaffManageStudentAttendance(admin, studentSemPolo)).toBe(false);

    expect(
      canStaffUndoAttendanceRecord(monitorPolo1, {
        studentId: 'mon-1',
        studentUid: 'mon-1',
        poloId: 'polo-1',
      }),
    ).toBe(false);
    expect(
      canStaffUndoAttendanceRecord(monitorPolo1, {
        studentId: 'stu-1',
        studentUid: 'stu-uid-1',
        poloId: 'polo-1',
      }),
    ).toBe(true);
  });

  it('gera alertas de mensalidade corretamente (em dia, bolsista, atrasado, bloqueado, carência e pendente)', () => {
    const beforeDueDate = new Date('2026-12-03T12:00:00.000-03:00');
    const graceDate = new Date('2026-12-10T12:00:00.000-03:00');
    const afterGraceDate = new Date('2026-12-18T12:00:00.000-03:00');

    expect(
      getManualAttendanceBillingWarning({
        student: makeStudent({ paymentStatus: 'pago' }),
        billingSettings,
        now: beforeDueDate,
      }).hasWarning,
    ).toBe(false);

    expect(
      getManualAttendanceBillingWarning({
        student: makeStudent({ paymentStatus: 'bolsista', billingExempt: true }),
        billingSettings,
        now: afterGraceDate,
      }).hasWarning,
    ).toBe(false);

    const overdueStatus = getManualAttendanceBillingWarning({
      student: makeStudent({
        paymentStatus: 'atrasado',
        accessValidUntil: '2026-12-15T23:59:59.999-03:00',
      }),
      billingSettings,
      now: beforeDueDate,
    });
    expect(overdueStatus.hasWarning).toBe(true);
    expect(overdueStatus.isOverdue).toBe(true);
    expect(overdueStatus.title).toContain('atraso');

    const blocked = getManualAttendanceBillingWarning({
      student: makeStudent({
        paymentStatus: 'pendente',
        accessValidUntil: '2026-12-15T23:59:59.999-03:00',
      }),
      billingSettings,
      now: afterGraceDate,
    });
    expect(blocked.hasWarning).toBe(true);
    expect(blocked.isOverdue).toBe(true);

    const inGrace = getManualAttendanceBillingWarning({
      student: makeStudent({
        paymentStatus: 'pendente',
        accessValidUntil: '2026-12-15T23:59:59.999-03:00',
      }),
      billingSettings,
      now: graceDate,
    });
    expect(inGrace.hasWarning).toBe(true);
    expect(inGrace.isOverdue).toBe(true);

    const pendingBeforeDue = getManualAttendanceBillingWarning({
      student: makeStudent({
        paymentStatus: 'pendente',
        dueDay: 5,
        accessValidUntil: '2026-12-15T23:59:59.999-03:00',
      }),
      billingSettings,
      now: beforeDueDate,
    });
    expect(pendingBeforeDue.hasWarning).toBe(true);
    expect(pendingBeforeDue.isOverdue).toBe(false);
  });

  it('calcula contadores ao adicionar e desfazer presenças atuais e retroativas sem ficar negativo', () => {
    // Presença normal em data mais recente
    const addedToday = computeAttendanceCountersOnAdd({
      totalClasses: 40,
      classesSinceLastBelt: 12,
      lastCheckInDate: '2026-12-01',
      currentBeltDate: '2026-10-01',
      attendanceDate: '2026-12-03',
    });
    expect(addedToday).toEqual({
      totalClasses: 41,
      classesSinceLastBelt: 13,
      lastCheckInDate: '2026-12-03',
    });

    // Presença retroativa anterior a lastCheckInDate não regride lastCheckInDate
    const addedRetroRecent = computeAttendanceCountersOnAdd({
      totalClasses: 41,
      classesSinceLastBelt: 13,
      lastCheckInDate: '2026-12-03',
      currentBeltDate: '2026-10-01',
      attendanceDate: '2026-11-20',
    });
    expect(addedRetroRecent).toEqual({
      totalClasses: 42,
      classesSinceLastBelt: 14,
      lastCheckInDate: '2026-12-03',
    });

    // Presença retroativa anterior à faixa atual soma apenas no totalClasses
    const addedBeforeBelt = computeAttendanceCountersOnAdd({
      totalClasses: 42,
      classesSinceLastBelt: 14,
      lastCheckInDate: '2026-12-03',
      currentBeltDate: '2026-10-01',
      attendanceDate: '2026-09-15',
    });
    expect(addedBeforeBelt).toEqual({
      totalClasses: 43,
      classesSinceLastBelt: 14,
      lastCheckInDate: '2026-12-03',
    });

    // Desfazer a presença mais recente atualiza lastCheckInDate para a próxima data restante
    const undoneLatest = computeAttendanceCountersOnUndo({
      totalClasses: 43,
      classesSinceLastBelt: 14,
      lastCheckInDate: '2026-12-03',
      currentBeltDate: '2026-10-01',
      removedDate: '2026-12-03',
      remainingDatesDesc: ['2026-12-03', '2026-12-01', '2026-11-20'],
    });
    expect(undoneLatest).toEqual({
      totalClasses: 42,
      classesSinceLastBelt: 13,
      lastCheckInDate: '2026-12-01',
    });

    // Desfazer com contadores zerados nunca fica negativo
    const undoneZero = computeAttendanceCountersOnUndo({
      totalClasses: 0,
      classesSinceLastBelt: 0,
      lastCheckInDate: '2026-12-03',
      currentBeltDate: '2026-10-01',
      removedDate: '2026-12-03',
      remainingDatesDesc: ['2026-12-03'],
    });
    expect(undoneZero).toEqual({
      totalClasses: 0,
      classesSinceLastBelt: 0,
      lastCheckInDate: null,
    });
  });

  it('formata badges e histórico transparente para qr, checkin, manual, retroativa e legados', () => {
    const manualBadge = getAttendanceMethodBadge({
      method: 'manual',
      isRetroactive: true,
      qrToken: '',
    });
    expect(manualBadge.label).toBe('Manual');
    expect(manualBadge.isRetroactive).toBe(true);

    const qrBadge = getAttendanceMethodBadge({
      method: undefined,
      isRetroactive: false,
      qrToken: 'tok123',
    });
    expect(qrBadge.label).toBe('QR Code');

    const manualProv = formatAttendanceProvenance({
      method: 'manual',
      studentName: 'João Pedro',
      checkedInByName: 'Carlos Silva',
      checkedInByRole: 'professor',
      approvedByName: 'Carlos Silva',
      approvedByRole: 'professor',
      qrToken: '',
    });
    expect(manualProv.compactSummary).toBe('Lançado por Prof. Carlos Silva');

    const checkinProv = formatAttendanceProvenance({
      method: 'checkin',
      studentName: 'João Pedro',
      checkedInByName: 'João Pedro',
      checkedInByRole: 'aluno',
      approvedByName: 'Ana Souza',
      approvedByRole: 'monitor',
      qrToken: '',
    });
    expect(checkinProv.checkInText).toBe('Check-in: João Pedro');
    expect(checkinProv.approvalText).toBe('Aprovado por Monitor(a) Ana Souza');

    const selfCheckinProv = formatAttendanceProvenance({
      method: 'checkin',
      studentName: 'Carlos Silva',
      checkedInByName: 'Carlos Silva',
      approvedByName: 'Carlos Silva (Autoaprovado)',
      qrToken: '',
    });
    expect(selfCheckinProv.approvalText).toBe('Autoaprovado');

    const legacyQrProv = formatAttendanceProvenance({
      method: undefined,
      studentName: 'João Pedro',
      qrToken: 'legacy-token',
    });
    expect(legacyQrProv.compactSummary).toBe('QR Code: João Pedro');

    expect(shiftDateString('2026-12-01', -1)).toBe('2026-11-30');
  });
});
