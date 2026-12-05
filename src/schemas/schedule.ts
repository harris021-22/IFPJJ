import { z } from 'zod';

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

export const classScheduleSchema = z
  .object({
    title: z.string().trim().min(2, 'Informe o nome da turma ou aula (mín. 2 caracteres).'),
    professorId: z.string().optional(),
    daysOfWeek: z
      .array(z.number().int().min(0).max(6))
      .min(1, 'Selecione pelo menos um dia da semana.'),
    startTime: z.string().regex(timeRegex, 'Horário de início inválido (HH:mm).'),
    endTime: z.string().regex(timeRegex, 'Horário de término inválido (HH:mm).'),
    active: z.boolean(),
  })
  .refine((data) => data.endTime > data.startTime, {
    message: 'O horário de término deve ser posterior ao início.',
    path: ['endTime'],
  });

export type ClassScheduleFormValues = z.infer<typeof classScheduleSchema>;
