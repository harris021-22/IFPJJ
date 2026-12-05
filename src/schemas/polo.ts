import { z } from 'zod';

export const poloSchema = z.object({
  name: z.string().trim().min(3, 'Nome do polo deve ter pelo menos 3 caracteres.'),
  address: z.string().trim().min(5, 'Informe o endereço completo do polo.'),
  notes: z.string().trim().max(500, 'Máximo de 500 caracteres.').optional(),
  isBillingExempt: z.boolean().optional(),
  monthlyFee: z
    .number()
    .min(0, 'O valor não pode ser negativo.')
    .max(10000, 'Valor inválido.')
    .nullable()
    .optional(),
  active: z.boolean(),
  professorIds: z.array(z.string()),
});

export const createStaffUserSchema = z.object({
  name: z.string().trim().min(3, 'Informe o nome completo.'),
  email: z.string().trim().email('Informe um e-mail válido.'),
  password: z.string().min(6, 'A senha inicial deve ter pelo menos 6 caracteres.'),
  role: z.enum(['admin', 'professor', 'monitor']),
  poloIds: z.array(z.string()),
  active: z.boolean(),
});

export const updateStaffUserSchema = z.object({
  name: z.string().trim().min(3, 'Informe o nome completo.'),
  role: z.enum(['admin', 'professor', 'monitor', 'aluno']),
  poloIds: z.array(z.string()),
  active: z.boolean(),
});

export type PoloFormValues = z.infer<typeof poloSchema>;
export type CreateStaffUserValues = z.infer<typeof createStaffUserSchema>;
export type UpdateStaffUserValues = z.infer<typeof updateStaffUserSchema>;
