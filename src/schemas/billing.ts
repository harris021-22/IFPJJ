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
  dueDay: z.number().int().min(1).max(28),
  pixKey: z.string().trim().max(180, 'Máximo 180 caracteres.'),
  pixRecipientName: z.string().trim().max(120, 'Máximo 120 caracteres.'),
  pixBankName: z.string().trim().max(100, 'Máximo 100 caracteres.'),
  pixInstructions: z.string().trim().max(300, 'Máximo 300 caracteres.'),
});

export const cashPaymentSchema = z.object({
  referenceMonth: z.string().regex(monthRegex, 'Mês inválido (use AAAA-MM).'),
  amount: z.number().positive('Valor deve ser maior que zero.'),
  notes: z.string().trim().max(240, 'Máximo 240 caracteres.'),
});

export type PlanFormValues = z.infer<typeof planSchema>;
export type BillingSettingsFormValues = z.infer<typeof billingSettingsSchema>;
export type CashPaymentFormValues = z.infer<typeof cashPaymentSchema>;
