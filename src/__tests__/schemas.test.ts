import { describe, expect, it } from 'vitest';
import { loginSchema, signUpSchema } from '../schemas/auth';
import {
  billingSettingsSchema,
  cashPaymentSchema,
  manualOverrideSchema,
  planSchema,
  scholarshipSchema,
} from '../schemas/billing';
import { poloSchema, updateStaffUserSchema } from '../schemas/polo';
import { generateMonthlyPaymentsSchema, recordPaymentSchema } from '../schemas/payment';
import { parseQrPayload } from '../schemas/qr';
import { beltPromotionSchema, studentOnboardingSchema, studentSchema } from '../schemas/student';

describe('Schemas Zod — IFPJJ', () => {
  it('valida login e cadastro de aluno', () => {
    expect(
      loginSchema.safeParse({ email: 'aluno@ifpjj.com', password: 'secret12' }).success,
    ).toBe(true);
    expect(
      loginSchema.safeParse({ email: 'invalido', password: '123' }).success,
    ).toBe(false);

    expect(
      signUpSchema.safeParse({
        name: 'Carlos Gracie',
        email: 'carlos@ifpjj.com',
        password: 'password123',
        confirmPassword: 'password999',
      }).success,
    ).toBe(false);
  });

  it('valida polo, aluno e promoção de faixa', () => {
    expect(
      poloSchema.safeParse({
        name: 'Polo Centro',
        address: 'Av. Paulista, 1000 - São Paulo',
        active: true,
        professorIds: ['prof-1'],
      }).success,
    ).toBe(true);

    expect(
      updateStaffUserSchema.safeParse({
        name: 'João Promovido',
        role: 'professor',
        poloIds: ['polo-1'],
        active: true,
      }).success,
    ).toBe(true);

    expect(
      updateStaffUserSchema.safeParse({
        name: 'João Rebaixado',
        role: 'aluno',
        poloIds: [],
        active: true,
      }).success,
    ).toBe(true);

    expect(
      studentSchema.safeParse({
        fullName: 'João Pedro Silva',
        email: 'joao@ifpjj.com',
        phone: '11999999999',
        birthDate: '1998-05-12',
        emergencyContact: 'Maria 11988887777',
        poloId: 'polo-1',
        professorId: 'prof-1',
        status: 'ativo',
        currentBelt: 'azul',
        stripes: 2,
        currentBeltDate: '2025-11-10',
        paymentStatus: 'pago',
        dueDay: 10,
        enrolledAt: '2024-01-15',
      }).success,
    ).toBe(true);

    expect(
      studentOnboardingSchema.safeParse({
        fullName: 'Ana Souza',
        email: 'ana@ifpjj.com',
        phone: '11999998888',
        birthDate: '2001-03-20',
        emergencyContact: 'Pedro 11977776666',
        poloId: 'polo-1',
        professorId: 'prof-1',
        currentBelt: 'branca',
        stripes: 5, // inválido > 4
        currentBeltDate: '2026-01-10',
      }).success,
    ).toBe(false);

    expect(
      beltPromotionSchema.safeParse({
        belt: 'roxa',
        stripes: 0,
        date: '2026-11-30',
        resetClassesCounter: true,
        notes: 'Exame anual',
      }).success,
    ).toBe(true);
  });

  it('valida payload de QR Code e lançamentos financeiros', () => {
    const validQr = JSON.stringify({
      v: 1,
      poloId: 'polo-centro',
      date: '2026-11-30',
      token: 'abc123456789',
    });
    expect(parseQrPayload(validQr)).toEqual({
      v: 1,
      poloId: 'polo-centro',
      date: '2026-11-30',
      token: 'abc123456789',
    });

    expect(parseQrPayload('texto-qualquer')).toBeNull();
    expect(
      parseQrPayload(JSON.stringify({ v: 2, poloId: 'p', date: '2026-11-30', token: '12345678' })),
    ).toBeNull();

    expect(
      recordPaymentSchema.safeParse({
        amount: 180,
        method: 'pix',
        paidAtDate: '2026-11-30',
      }).success,
    ).toBe(true);

    expect(
      generateMonthlyPaymentsSchema.safeParse({
        referenceMonth: '2026-11',
        defaultAmount: 180,
      }).success,
    ).toBe(true);

    expect(
      planSchema.safeParse({
        name: 'Plano Mensal IFPJJ',
        description: 'Acesso completo',
        amount: 180,
        interval: 'monthly',
        active: true,
        isDefault: true,
        poloIds: [],
      }).success,
    ).toBe(true);

    expect(
      billingSettingsSchema.safeParse({
        environment: 'sandbox',
        gatewayConnected: false,
        blockCheckInWhenOverdue: true,
        dueDay: 5,
        graceUntilDay: 15,
        allowRecurringCard: true,
        allowMonthlyPix: true,
        allowProfessorCashAndScholarship: true,
      }).success,
    ).toBe(true);

    expect(
      cashPaymentSchema.safeParse({
        referenceMonth: '2026-12',
        amount: 180,
        notes: 'Pago em espécie',
      }).success,
    ).toBe(true);

    expect(scholarshipSchema.safeParse({ reason: 'Projeto social' }).success).toBe(true);
    expect(manualOverrideSchema.safeParse({ days: 3, reason: 'Combinado sexta' }).success).toBe(
      true,
    );
  });
});
