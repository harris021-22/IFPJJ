import { z } from 'zod';

const monthRegex = /^\d{4}-\d{2}$/;

export const planSchema = z.object({
  name: z.string().trim().min(3, 'Nome do plano obrigatório (mín. 3 caracteres).').max(80),
  description: z.string().trim().max(240, 'Máximo 240 caracteres.'),
  amount: z.number().positive('Valor do plano deve ser maior que zero.').max(10000),
  interval: z.enum(['monthly', 'quarterly', 'semiannual', 'annual']),
  active: z.boolean(),
  isDefault: z.boolean(),
  poloIds: z.array(z.string()),
});

export const billingSettingsSchema = z.object({
  environment: z.enum(['sandbox', 'production']),
  gatewayConnected: z.boolean(),
  blockCheckInWhenOverdue: z.boolean(),
  dueDay: z.number().int().min(1).max(28),
  graceUntilDay: z.number().int().min(1).max(28),
  allowRecurringCard: z.boolean(),
  allowMonthlyPix: z.boolean(),
  allowProfessorCashAndScholarship: z.boolean(),
});

export const cashPaymentSchema = z.object({
  referenceMonth: z.string().regex(monthRegex, 'Mês inválido (use AAAA-MM).'),
  amount: z.number().positive('Valor deve ser maior que zero.'),
  notes: z.string().trim().max(240, 'Máximo 240 caracteres.'),
});

export const scholarshipSchema = z.object({
  reason: z.string().trim().min(3, 'Informe o motivo da bolsa (mín. 3 caracteres).').max(200),
});

export const manualOverrideSchema = z.object({
  days: z.number().int().min(1, 'Mínimo 1 dia.').max(30, 'Máximo 30 dias.'),
  reason: z.string().trim().min(3, 'Informe o motivo da liberação temporária.').max(200),
});

export type PlanFormValues = z.infer<typeof planSchema>;
export type BillingSettingsFormValues = z.infer<typeof billingSettingsSchema>;
export type CashPaymentFormValues = z.infer<typeof cashPaymentSchema>;
export type ScholarshipFormValues = z.infer<typeof scholarshipSchema>;
export type ManualOverrideFormValues = z.infer<typeof manualOverrideSchema>;
