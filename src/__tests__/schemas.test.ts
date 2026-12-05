import { describe, expect, it } from 'vitest';
import { loginSchema, signUpSchema } from '../schemas/auth';
import {
  billingSettingsSchema,
  cashPaymentSchema,
  planSchema,
} from '../schemas/billing';
import { poloSchema, updateStaffUserSchema } from '../schemas/polo';
import { classScheduleSchema } from '../schemas/schedule';
import { generateMonthlyPaymentsSchema, recordPaymentSchema } from '../schemas/payment';
import { parseQrPayload } from '../schemas/qr';
import {
  beltPromotionSchema,
  memberProfileSchema,
  studentOnboardingSchema,
  studentSchema,
  studentSelfProfileSchema,
} from '../schemas/student';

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
        notes: 'Entrada pela lateral, tatame no 2º andar.',
        isBillingExempt: false,
        monthlyFee: 150,
        active: true,
        professorIds: ['prof-1'],
      }).success,
    ).toBe(true);

    expect(
      poloSchema.safeParse({
        name: 'Polo Projeto Social',
        address: 'Rua das Flores, 50',
        isBillingExempt: true,
        monthlyFee: null,
        active: true,
        professorIds: [],
      }).success,
    ).toBe(true);

    expect(
      poloSchema.safeParse({
        name: 'Polo Inválido',
        address: 'Rua Teste, 100',
        isBillingExempt: false,
        monthlyFee: -20,
        active: true,
        professorIds: [],
      }).success,
    ).toBe(false);

    expect(
      classScheduleSchema.safeParse({
        title: 'Jiu-Jitsu Adulto',
        professorId: 'prof-1',
        daysOfWeek: [1, 3, 5],
        startTime: '19:00',
        endTime: '20:30',
        active: true,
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
        emergencyContact: '', // opcional para > 18 anos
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

    // Menor de 18 anos continua exigindo contato de emergência
    expect(
      studentSchema.safeParse({
        fullName: 'Lucas Kids Silva',
        email: 'lucas@ifpjj.com',
        phone: '11999999999',
        birthDate: '2016-05-12',
        emergencyContact: '',
        poloId: 'polo-1',
        professorId: 'prof-1',
        status: 'ativo',
        currentBelt: 'cinza',
        stripes: 1,
        currentBeltDate: '2025-11-10',
        paymentStatus: 'pago',
        dueDay: 10,
        enrolledAt: '2024-01-15',
      }).success,
    ).toBe(false);

    // Pré-cadastro exige foto obrigatória e permite contato de emergência vazio para >= 18 anos
    expect(
      studentOnboardingSchema.safeParse({
        photoUrl: '',
        fullName: 'Ana Souza',
        email: 'ana@ifpjj.com',
        phone: '11999998888',
        birthDate: '2001-03-20',
        emergencyContact: '',
        poloId: 'polo-1',
        professorId: 'prof-1',
        currentBelt: 'branca',
        stripes: 0,
        currentBeltDate: '2026-01-10',
      }).success,
    ).toBe(false);

    expect(
      studentOnboardingSchema.safeParse({
        photoUrl: 'data:image/jpeg;base64,/9j/4AAQ',
        fullName: 'Ana Souza',
        email: 'ana@ifpjj.com',
        phone: '11999998888',
        birthDate: '2001-03-20',
        emergencyContact: '',
        poloId: 'polo-1',
        professorId: 'prof-1',
        currentBelt: 'branca',
        stripes: 0,
        currentBeltDate: '2026-01-10',
      }).success,
    ).toBe(true);

    expect(
      studentOnboardingSchema.safeParse({
        photoUrl: 'data:image/jpeg;base64,/9j/4AAQ',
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

    // Menor de 18 anos no pré-cadastro exige contato de emergência
    expect(
      studentOnboardingSchema.safeParse({
        photoUrl: 'data:image/jpeg;base64,/9j/4AAQ',
        fullName: 'Menor Teste',
        email: 'menor@ifpjj.com',
        phone: '11999998888',
        birthDate: '2014-03-20',
        emergencyContact: '',
        poloId: 'polo-1',
        professorId: 'prof-1',
        currentBelt: 'amarela',
        stripes: 1,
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

    // Faixa preta aceita até 10 graus (ex.: Professor Clayton faixa preta 5º/6º grau)
    expect(
      beltPromotionSchema.safeParse({
        belt: 'preta',
        stripes: 5,
        date: '2026-11-30',
        resetClassesCounter: false,
        notes: '5º grau na faixa preta',
      }).success,
    ).toBe(true);

    // Faixas coloridas continuam limitadas a 4 graus
    expect(
      beltPromotionSchema.safeParse({
        belt: 'marrom',
        stripes: 5,
        date: '2026-11-30',
        resetClassesCounter: false,
        notes: '',
      }).success,
    ).toBe(false);

    // Ficha completa para equipe (professor, monitor, admin, developer) sem polo/professor obrigatório
    expect(
      memberProfileSchema.safeParse({
        fullName: 'Professor Clayton',
        email: 'clayton@ifpjj.com',
        phone: '11999990000',
        birthDate: '1982-04-10',
        emergencyContact: 'Esposa 11988880000',
        poloId: '',
        professorId: '',
        status: 'ativo',
        currentBelt: 'preta',
        stripes: 6,
        currentBeltDate: '2020-01-01',
        paymentStatus: 'bolsista',
        dueDay: 5,
        enrolledAt: '2015-01-01',
      }).success,
    ).toBe(true);

    expect(
      studentSelfProfileSchema.safeParse({
        photoUrl: '',
        phone: '(11) 98765-4321',
        birthDate: '1992-07-15',
        emergencyContact: '',
        weightKg: '82.5',
        heightCm: '178',
      }).success,
    ).toBe(false);

    expect(
      studentSelfProfileSchema.safeParse({
        photoUrl: 'data:image/jpeg;base64,/9j/4AAQ',
        phone: '(11) 98765-4321',
        birthDate: '1992-07-15',
        emergencyContact: '',
        weightKg: '82.5',
        heightCm: '178',
      }).success,
    ).toBe(true);

    expect(
      studentSelfProfileSchema.safeParse({
        photoUrl: 'data:image/jpeg;base64,/9j/4AAQ',
        phone: '(11) 98765-4321',
        birthDate: '2015-07-15',
        emergencyContact: '',
        weightKg: '48',
        heightCm: '150',
      }).success,
    ).toBe(false);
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
        dueDay: 5,
        pixKey: 'financeiro@ifpjj.com.br',
        pixRecipientName: 'IFPJJ Academia',
        pixBankName: 'Banco do Brasil',
        pixInstructions: 'Enviar nome completo na observação',
      }).success,
    ).toBe(true);

    expect(
      cashPaymentSchema.safeParse({
        referenceMonth: '2026-12',
        amount: 180,
        notes: 'Pago em espécie',
      }).success,
    ).toBe(true);
  });
});
