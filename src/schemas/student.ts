import { z } from 'zod';
import { getMaxStripesForBelt } from '../config/brand';

export const beltEnum = z.enum([
  'branca',
  'cinza',
  'amarela',
  'laranja',
  'verde',
  'azul',
  'roxa',
  'marrom',
  'preta',
]);

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const baseStudentFields = {
  fullName: z.string().trim().min(3, 'Nome completo obrigatório (mín. 3 caracteres).'),
  email: z.string().trim().email('E-mail inválido.'),
  phone: z.string().trim().min(8, 'Informe um telefone/WhatsApp válido.'),
  birthDate: z.string().regex(dateRegex, 'Data de nascimento inválida.'),
  emergencyContact: z.string().trim().min(5, 'Informe um contato de emergência.'),
  poloId: z.string().min(1, 'Selecione o polo.'),
  professorId: z.string().min(1, 'Selecione o professor responsável.'),
  status: z.enum(['ativo', 'inativo', 'pendente_aprovacao']),
  currentBelt: beltEnum,
  stripes: z.number().int().min(0, 'Mínimo 0 graus.').max(10, 'Máximo 10 graus.'),
  currentBeltDate: z.string().regex(dateRegex, 'Informe a data da graduação atual.'),
  paymentStatus: z.enum(['pago', 'pendente', 'atrasado', 'bolsista']),
  dueDay: z.number().int().min(1, 'Dia mínimo 1.').max(28, 'Use um dia entre 1 e 28.'),
  enrolledAt: z.string().regex(dateRegex, 'Data de matrícula inválida.'),
};

function refineStripesForBelt(
  belt: z.infer<typeof beltEnum>,
  stripes: number,
  ctx: z.RefinementCtx,
) {
  const max = getMaxStripesForBelt(belt);
  if (stripes > max) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['stripes'],
      message: `Esta faixa permite no máximo ${max} graus.`,
    });
  }
}

export const studentSchema = z
  .object(baseStudentFields)
  .superRefine((data, ctx) => refineStripesForBelt(data.currentBelt, data.stripes, ctx));

/**
 * Schema para ficha completa de integrantes da equipe (Professor, Monitor, Admin, Desenvolvedor),
 * onde poloId e professorId podem ser opcionais (ex.: Admin/Dev sem polo ou único professor do polo).
 */
export const memberProfileSchema = z
  .object({
    ...baseStudentFields,
    poloId: z.string(),
    professorId: z.string(),
  })
  .superRefine((data, ctx) => refineStripesForBelt(data.currentBelt, data.stripes, ctx));

export const studentOnboardingSchema = z
  .object({
    fullName: z.string().trim().min(3, 'Nome completo obrigatório (mín. 3 caracteres).'),
    email: z.string().trim().email('E-mail inválido.'),
    phone: z.string().trim().min(8, 'Informe um telefone/WhatsApp válido.'),
    birthDate: z.string().regex(dateRegex, 'Data de nascimento inválida.'),
    emergencyContact: z.string().trim().min(5, 'Informe um contato de emergência.'),
    poloId: z.string().min(1, 'Selecione o polo de treino.'),
    professorId: z.string().min(1, 'Selecione seu professor.'),
    currentBelt: beltEnum,
    stripes: z.number().int().min(0, 'Mínimo 0 graus.').max(10, 'Máximo 10 graus.'),
    currentBeltDate: z.string().regex(dateRegex, 'Informe a data em que pegou a faixa atual.'),
  })
  .superRefine((data, ctx) => refineStripesForBelt(data.currentBelt, data.stripes, ctx));

export const beltPromotionSchema = z
  .object({
    belt: beltEnum,
    stripes: z.number().int().min(0, 'Mínimo 0 graus.').max(10, 'Máximo 10 graus.'),
    date: z.string().regex(dateRegex, 'Informe a data da graduação.'),
    resetClassesCounter: z.boolean(),
    notes: z.string().trim().max(240, 'Máximo 240 caracteres.').optional(),
  })
  .superRefine((data, ctx) => refineStripesForBelt(data.belt, data.stripes, ctx));

export const studentSelfProfileSchema = z.object({
  phone: z.string().trim().max(40, 'Máximo 40 caracteres.'),
  birthDate: z
    .string()
    .trim()
    .refine((val) => !val || dateRegex.test(val), { message: 'Data de nascimento inválida.' }),
  emergencyContact: z.string().trim().max(120, 'Máximo 120 caracteres.'),
  weightKg: z
    .string()
    .trim()
    .refine(
      (val) => {
        if (!val) return true;
        const num = Number(val.replace(',', '.'));
        return Number.isFinite(num) && num >= 15 && num <= 300;
      },
      { message: 'Informe um peso entre 15 e 300 kg.' },
    ),
  heightCm: z
    .string()
    .trim()
    .refine(
      (val) => {
        if (!val) return true;
        const num = Number(val.replace(',', '.'));
        return Number.isFinite(num) && num >= 80 && num <= 250;
      },
      { message: 'Informe uma altura entre 80 e 250 cm.' },
    ),
});

export type StudentFormValues = z.infer<typeof studentSchema>;
export type MemberProfileFormValues = z.infer<typeof memberProfileSchema>;
export type StudentOnboardingValues = z.infer<typeof studentOnboardingSchema>;
export type BeltPromotionValues = z.infer<typeof beltPromotionSchema>;
export type StudentSelfProfileFormValues = z.infer<typeof studentSelfProfileSchema>;
