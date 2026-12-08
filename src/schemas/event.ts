import { z } from 'zod';
import { isValidIsoDateString } from '../lib/dates';

export const calendarEventCategoryEnum = z.enum([
  'campeonato',
  'exame_faixa',
  'seminario',
  'confraternizacao',
  'feriado',
  'outro',
]);

const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const calendarEventSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, 'Título obrigatório (mín. 3 caracteres).')
      .max(80, 'Máximo 80 caracteres.'),
    description: z.string().trim().max(600, 'Máximo 600 caracteres.'),
    date: z
      .string()
      .trim()
      .refine((val) => isValidIsoDateString(val), {
        message: 'Informe uma data válida.',
      }),
    endDate: z
      .string()
      .trim()
      .refine((val) => !val || isValidIsoDateString(val), {
        message: 'Data final inválida.',
      }),
    startTime: z
      .string()
      .trim()
      .refine((val) => !val || timeRegex.test(val), {
        message: 'Horário inválido (use HH:mm).',
      }),
    location: z.string().trim().max(140, 'Máximo 140 caracteres.'),
    category: calendarEventCategoryEnum,
    scope: z.enum(['all', 'polo']),
    poloId: z.string().trim(),
    reminderEnabled: z.boolean(),
    reminderDaysBefore: z.array(z.number().int().min(0).max(60)),
  })
  .superRefine((data, ctx) => {
    if (data.endDate && data.endDate < data.date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endDate'],
        message: 'A data final não pode ser anterior à data de início.',
      });
    }
    if (data.scope === 'polo' && !data.poloId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['poloId'],
        message: 'Selecione o polo para eventos específicos.',
      });
    }
    if (data.reminderEnabled && data.reminderDaysBefore.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reminderDaysBefore'],
        message: 'Escolha ao menos 1 prazo para os avisos recorrentes.',
      });
    }
  });

export type CalendarEventFormValues = z.infer<typeof calendarEventSchema>;
