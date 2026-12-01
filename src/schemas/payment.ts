import { z } from 'zod';

const monthRegex = /^\d{4}-\d{2}$/;
const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const recordPaymentSchema = z.object({
  amount: z.number().positive('Valor deve ser maior que zero.'),
  method: z.enum(['pix', 'cartao', 'dinheiro', 'saldo_mp']),
  paidAtDate: z.string().regex(dateRegex, 'Data de pagamento inválida.'),
});

export const generateMonthlyPaymentsSchema = z.object({
  referenceMonth: z.string().regex(monthRegex, 'Mês inválido (use AAAA-MM).'),
  defaultAmount: z.number().positive('Valor da mensalidade deve ser maior que zero.'),
});

export const singlePaymentSchema = z.object({
  referenceMonth: z.string().regex(monthRegex, 'Mês inválido (use AAAA-MM).'),
  amount: z.number().positive('Valor deve ser maior que zero.'),
  status: z.enum(['pago', 'pendente', 'atrasado', 'bolsista']),
  method: z.enum(['pix', 'cartao', 'dinheiro', 'saldo_mp']).optional(),
});

export type RecordPaymentValues = z.infer<typeof recordPaymentSchema>;
export type GenerateMonthlyPaymentsValues = z.infer<typeof generateMonthlyPaymentsSchema>;
export type SinglePaymentValues = z.infer<typeof singlePaymentSchema>;
