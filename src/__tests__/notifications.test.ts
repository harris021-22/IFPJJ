import { describe, expect, it } from 'vitest';
import {
  MURAL_NOTICE_TTL_MS,
  isNoticeExpired,
  isNoticeVisibleToUser,
  resolveNoticeTargetPath,
  sortMuralNoticesDesc,
} from '../services/mural';
import type { MuralNotice } from '../types/models';
import {
  buildCancelledScheduleNotificationContent,
  buildDailyClassDayNotificationContent,
  buildScheduleNotificationContent,
  evaluatePaymentNotificationForMember,
  evaluateScheduleRemindersDue,
  getPaymentNotificationStage,
  type ScheduleReminderItem,
} from '../../functions/lib/notifications.js';

const defaultSettings = {
  dueDay: 5,
};

function makeActiveMember(overrides: Record<string, unknown> = {}) {
  return {
    uid: 'user-1',
    user: {
      role: 'aluno',
      active: true,
      billingExempt: false,
    },
    student: {
      status: 'ativo',
      billingExempt: false,
      poloId: 'polo-1',
    },
    payment: {
      status: 'pendente',
    },
    polo: {
      isBillingExempt: false,
    },
    settings: defaultSettings,
    ...overrides,
  };
}

describe('Motor de Notificações Push — Pagamentos (Sem Bloqueio)', () => {
  it('identifica corretamente os estágios pelos dias do mês', () => {
    expect(getPaymentNotificationStage(5)).toBe('due_day');
    expect(getPaymentNotificationStage(6)).toBe('overdue_start');
    expect(getPaymentNotificationStage(1)).toBeNull();
    expect(getPaymentNotificationStage(15)).toBeNull();
    expect(getPaymentNotificationStage(16)).toBeNull();
  });

  it('gera lembretes no vencimento (dia 5) e atraso (dia 6) sem mencionar bloqueio', () => {
    const day5 = evaluatePaymentNotificationForMember({
      ...makeActiveMember(),
      now: new Date('2026-12-05T09:00:00.000-03:00'),
    });
    expect(day5?.stage).toBe('due_day');
    expect(day5?.title).toContain('vence hoje');
    expect(day5?.body).toContain('Pix');
    expect(day5?.dedupeKey).toBe('pay_user-1_2026-12_due_day');

    const day6 = evaluatePaymentNotificationForMember({
      ...makeActiveMember({ payment: { status: 'atrasado' } }),
      now: new Date('2026-12-06T09:00:00.000-03:00'),
    });
    expect(day6?.stage).toBe('overdue_start');
    expect(day6?.title).toContain('em aberto');
    expect(day6?.title.toLowerCase()).not.toContain('bloque');
    expect(day6?.body.toLowerCase()).not.toContain('bloque');
  });

  it('ignora quem já pagou, bolsistas, admins, inativos e polos isentos', () => {
    const day5 = new Date('2026-12-05T09:00:00.000-03:00');

    expect(
      evaluatePaymentNotificationForMember({
        ...makeActiveMember({ payment: { status: 'pago' } }),
        now: day5,
      }),
    ).toBeNull();

    expect(
      evaluatePaymentNotificationForMember({
        ...makeActiveMember({
          user: { role: 'aluno', active: true, billingExempt: true },
        }),
        now: day5,
      }),
    ).toBeNull();

    expect(
      evaluatePaymentNotificationForMember({
        ...makeActiveMember({
          user: { role: 'admin', active: true, billingExempt: false },
          student: null,
        }),
        now: day5,
      }),
    ).toBeNull();

    expect(
      evaluatePaymentNotificationForMember({
        ...makeActiveMember({
          student: { status: 'inativo', billingExempt: false },
        }),
        now: day5,
      }),
    ).toBeNull();

    expect(
      evaluatePaymentNotificationForMember({
        ...makeActiveMember({
          polo: { isBillingExempt: true },
        }),
        now: day5,
      }),
    ).toBeNull();
  });
});

describe('Motor de Notificações Push — Dias de Aula e Aulas Canceladas', () => {
  const sampleSchedules: ScheduleReminderItem[] = [
    {
      id: 'sch-adulto',
      poloId: 'polo-1',
      title: 'Jiu-Jitsu Adulto',
      professorName: 'Prof. Carlos',
      daysOfWeek: [1, 3, 5],
      startTime: '19:00',
      endTime: '20:30',
      active: true,
    },
    {
      id: 'sch-pausado',
      poloId: 'polo-1',
      title: 'Treino Pausado',
      daysOfWeek: [1, 3, 5],
      startTime: '19:00',
      endTime: '20:30',
      active: false,
    },
    {
      id: 'sch-noturno',
      poloId: 'polo-1',
      title: 'No-Gi Noite',
      daysOfWeek: [3],
      startTime: '21:30',
      endTime: '22:30',
      active: true,
    },
  ];

  it('dispara before_30m e at_start, mas ignora aulas canceladas na data de hoje', () => {
    const at1830 = evaluateScheduleRemindersDue({
      schedules: sampleSchedules,
      now: new Date('2026-12-02T18:30:00.000-03:00'),
    });
    expect(at1830).toHaveLength(1);
    expect(at1830[0].stage).toBe('before_30m');
    expect(at1830[0].schedule.id).toBe('sch-adulto');

    const cancelledToday: ScheduleReminderItem[] = sampleSchedules.map((s) =>
      s.id === 'sch-adulto'
        ? {
            ...s,
            cancelledDates: {
              '2026-12-02': {
                reason: 'Manutenção no tatame',
                cancelledBy: 'prof-1',
                cancelledByName: 'Prof. Carlos',
              },
            },
          }
        : s,
    );

    const skippedAt1830 = evaluateScheduleRemindersDue({
      schedules: cancelledToday,
      now: new Date('2026-12-02T18:30:00.000-03:00'),
    });
    expect(skippedAt1830).toHaveLength(0);

    const skippedAt1900 = evaluateScheduleRemindersDue({
      schedules: cancelledToday,
      now: new Date('2026-12-02T19:00:00.000-03:00'),
    });
    expect(skippedAt1900).toHaveLength(0);
  });

  it('gera resumo matinal de dia de aula e ignora aulas canceladas no dia', () => {
    const summary = buildDailyClassDayNotificationContent({
      poloId: 'polo-1',
      poloName: 'Polo Centro',
      schedules: sampleSchedules.filter((s) => s.active),
      date: '2026-12-02',
    });
    expect(summary?.title).toContain('Polo Centro');
    expect(summary?.body).toContain('Jiu-Jitsu Adulto (19:00)');
    expect(summary?.body).toContain('No-Gi Noite (21:30)');
    expect(summary?.url).toBe('/mural');

    const onlyCancelled = buildDailyClassDayNotificationContent({
      poloId: 'polo-1',
      poloName: 'Polo Centro',
      schedules: [
        {
          ...sampleSchedules[0],
          cancelledDates: {
            '2026-12-02': { cancelledByName: 'Prof. Carlos' },
          },
        },
      ],
      date: '2026-12-02',
    });
    expect(onlyCancelled).toBeNull();
  });

  it('gera conteúdo de notificação imediata para aula cancelada', () => {
    const msg = buildCancelledScheduleNotificationContent({
      schedule: sampleSchedules[0],
      poloName: 'Polo Centro',
      date: '2026-12-02',
      cancellation: {
        cancelledByName: 'Prof. Carlos',
        reason: 'Feriado local',
      },
    });
    expect(msg.title).toContain('Aula cancelada hoje');
    expect(msg.title).toContain('Jiu-Jitsu Adulto');
    expect(msg.body).toContain('Prof. Carlos');
    expect(msg.body).toContain('Feriado local');
    expect(msg.url).toBe('/mural');
  });

  it('trata corretamente virada de dia UTC em relação ao fuso de Brasília', () => {
    const lateBrt = evaluateScheduleRemindersDue({
      schedules: sampleSchedules,
      now: new Date('2026-12-03T00:30:00.000Z'),
    });
    expect(lateBrt).toHaveLength(1);
    expect(lateBrt[0].schedule.id).toBe('sch-noturno');
    expect(lateBrt[0].stage).toBe('at_start');
    expect(lateBrt[0].dedupeKey).toBe('class_sch-noturno_2026-12-02_at_start');

    const content = buildScheduleNotificationContent({
      schedule: lateBrt[0].schedule,
      poloName: 'Polo Centro',
      stage: 'at_start',
    });
    expect(content.title).toContain('No-Gi Noite');
    expect(content.body).toContain('Polo Centro');
    expect(content.url).toBe('/mural');
  });

  it('ordena avisos do mural do mais recente para o mais antigo e adapta rotas por cargo', () => {
    const older: MuralNotice = {
      id: 'n1',
      title: 'Aviso Antigo',
      body: 'Corpo 1',
      category: 'announcement',
      scope: 'all',
      url: '/',
      authorName: 'Admin',
      createdAt: '2026-12-01T10:00:00.000Z',
    };
    const newer: MuralNotice = {
      id: 'n2',
      title: 'Aviso Recente',
      body: 'Corpo 2',
      category: 'schedule_cancelled',
      scope: 'polo',
      url: '/mural',
      authorName: 'Prof. Carlos',
      createdAt: '2026-12-05T15:00:00.000Z',
    };

    const sorted = sortMuralNoticesDesc([older, newer]);
    expect(sorted.map((n) => n.id)).toEqual(['n2', 'n1']);

    expect(resolveNoticeTargetPath('/aluno/checkin', 'aluno')).toBeNull();
    expect(resolveNoticeTargetPath('/aluno/checkin', 'professor')).toBeNull();
    expect(resolveNoticeTargetPath('/aluno', 'aluno')).toBeNull();
    expect(resolveNoticeTargetPath('/minha-mensalidade', 'admin')).toBe('/admin/financeiro');
    expect(resolveNoticeTargetPath('/', 'aluno')).toBeNull();
    expect(resolveNoticeTargetPath('/mural', 'aluno')).toBeNull();
  });

  it('isola visibilidade do Mural por polo, cargo e público-alvo', () => {
    const alunoPoloA = { uid: 'u-a1', role: 'aluno' as const, poloIds: [], active: true };
    const stuPoloA = { poloId: 'polo-a', status: 'ativo' as const };
    const alunoPoloB = { uid: 'u-b1', role: 'aluno' as const, poloIds: [], active: true };
    const stuPoloB = { poloId: 'polo-b', status: 'ativo' as const };
    const profPoloA = { uid: 'p-a', role: 'professor' as const, poloIds: ['polo-a'], active: true };
    const monitorPoloA = { uid: 'm-a', role: 'monitor' as const, poloIds: ['polo-a'], active: true };
    const adminSemPolo = { uid: 'adm', role: 'admin' as const, poloIds: [], active: true };

    const noticeAll = { scope: 'all' as const, poloId: null, targetUid: null };
    const noticePoloA = { scope: 'polo' as const, poloId: 'polo-a', targetUid: null };
    const noticeStudents = { scope: 'students' as const, poloId: null, targetUid: null };
    const noticeProfessors = { scope: 'professors' as const, poloId: null, targetUid: null };
    const noticeStaff = { scope: 'staff' as const, poloId: null, targetUid: null };
    const noticePoloMonitorsA = {
      scope: 'polo_monitors' as const,
      poloId: 'polo-a',
      targetUid: null,
    };
    const monitorPoloB = { uid: 'm-b', role: 'monitor' as const, poloIds: ['polo-b'], active: true };
    const noticeUser = { scope: 'user' as const, poloId: 'polo-a', targetUid: 'u-a1' };

    expect(isNoticeVisibleToUser(noticeAll, alunoPoloA, stuPoloA)).toBe(true);
    expect(isNoticeVisibleToUser(noticeAll, alunoPoloB, stuPoloB)).toBe(true);
    expect(isNoticeVisibleToUser(noticeAll, profPoloA)).toBe(true);
    expect(isNoticeVisibleToUser(noticeAll, adminSemPolo)).toBe(true);

    expect(isNoticeVisibleToUser(noticePoloA, alunoPoloA, stuPoloA)).toBe(true);
    expect(isNoticeVisibleToUser(noticePoloA, profPoloA)).toBe(true);
    expect(isNoticeVisibleToUser(noticePoloA, monitorPoloA)).toBe(true);
    expect(isNoticeVisibleToUser(noticePoloA, alunoPoloB, stuPoloB)).toBe(false);
    expect(isNoticeVisibleToUser(noticePoloA, adminSemPolo)).toBe(false);

    expect(isNoticeVisibleToUser(noticeStudents, alunoPoloA, stuPoloA)).toBe(true);
    expect(isNoticeVisibleToUser(noticeStudents, profPoloA)).toBe(false);
    expect(isNoticeVisibleToUser(noticeStudents, monitorPoloA)).toBe(false);
    expect(isNoticeVisibleToUser(noticeStudents, adminSemPolo)).toBe(false);

    expect(isNoticeVisibleToUser(noticeProfessors, profPoloA)).toBe(true);
    expect(isNoticeVisibleToUser(noticeProfessors, monitorPoloA)).toBe(false);
    expect(isNoticeVisibleToUser(noticeProfessors, alunoPoloA, stuPoloA)).toBe(false);
    expect(isNoticeVisibleToUser(noticeProfessors, adminSemPolo)).toBe(false);

    expect(isNoticeVisibleToUser(noticeStaff, profPoloA)).toBe(true);
    expect(isNoticeVisibleToUser(noticeStaff, monitorPoloA)).toBe(true);
    expect(isNoticeVisibleToUser(noticeStaff, alunoPoloA, stuPoloA)).toBe(false);

    expect(isNoticeVisibleToUser(noticePoloMonitorsA, monitorPoloA)).toBe(true);
    expect(isNoticeVisibleToUser(noticePoloMonitorsA, monitorPoloB)).toBe(false);
    expect(isNoticeVisibleToUser(noticePoloMonitorsA, alunoPoloA, stuPoloA)).toBe(false);
    expect(isNoticeVisibleToUser(noticePoloMonitorsA, profPoloA)).toBe(false);

    expect(isNoticeVisibleToUser(noticeUser, alunoPoloA, stuPoloA)).toBe(true);
    expect(isNoticeVisibleToUser(noticeUser, profPoloA)).toBe(false);
    expect(isNoticeVisibleToUser(noticeUser, alunoPoloB, stuPoloB)).toBe(false);
  });

  it('expira avisos automaticamente após 72 horas', () => {
    const nowMs = Date.parse('2026-12-05T16:00:00.000Z');
    const within72h = {
      scope: 'all' as const,
      poloId: null,
      targetUid: null,
      createdAt: new Date(nowMs - (MURAL_NOTICE_TTL_MS - 60_000)).toISOString(),
    };
    const expired72h = {
      scope: 'all' as const,
      poloId: null,
      targetUid: null,
      createdAt: new Date(nowMs - (MURAL_NOTICE_TTL_MS + 60_000)).toISOString(),
    };

    const user = { uid: 'u1', role: 'aluno' as const, poloIds: [], active: true };
    const stu = { poloId: 'p1', status: 'ativo' as const };

    expect(isNoticeExpired(within72h, nowMs)).toBe(false);
    expect(isNoticeExpired(expired72h, nowMs)).toBe(true);
    expect(isNoticeVisibleToUser(within72h, user, stu, nowMs)).toBe(true);
    expect(isNoticeVisibleToUser(expired72h, user, stu, nowMs)).toBe(false);
  });
});
