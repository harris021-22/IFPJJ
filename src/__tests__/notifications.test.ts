import { describe, expect, it } from 'vitest';
import {
  buildScheduleNotificationContent,
  evaluatePaymentNotificationForMember,
  evaluateScheduleRemindersDue,
  getPaymentNotificationStage,
  type ScheduleReminderItem,
} from '../../functions/lib/notifications.js';

const defaultSettings = {
  dueDay: 5,
  graceUntilDay: 15,
  blockCheckInWhenOverdue: true,
};

function makeActiveMember(overrides: Record<string, unknown> = {}) {
  return {
    uid: 'user-1',
    user: {
      role: 'aluno',
      active: true,
      billingExempt: false,
      accessValidUntil: '2026-12-15T23:59:59.999-03:00',
    },
    student: {
      status: 'ativo',
      billingExempt: false,
      poloId: 'polo-1',
      accessValidUntil: '2026-12-15T23:59:59.999-03:00',
    },
    payment: {
      status: 'pendente',
    },
    settings: defaultSettings,
    ...overrides,
  };
}

describe('Motor de Notificações Push — Pagamentos e Bloqueio', () => {
  it('identifica corretamente os estágios pelos dias do mês', () => {
    expect(getPaymentNotificationStage(5)).toBe('due_day');
    expect(getPaymentNotificationStage(6)).toBe('overdue_start');
    expect(getPaymentNotificationStage(13)).toBe('pre_block_2d');
    expect(getPaymentNotificationStage(15)).toBe('pre_block_today');
    expect(getPaymentNotificationStage(16)).toBe('blocked');
    expect(getPaymentNotificationStage(1)).toBeNull();
    expect(getPaymentNotificationStage(10)).toBeNull();
    expect(getPaymentNotificationStage(20)).toBeNull();
  });

  it('gera notificações de vencimento, carência, pré-bloqueio e bloqueio nos dias esperados', () => {
    const day5 = evaluatePaymentNotificationForMember({
      ...makeActiveMember(),
      now: new Date('2026-12-05T09:00:00.000-03:00'),
    });
    expect(day5?.stage).toBe('due_day');
    expect(day5?.title).toContain('vence hoje');
    expect(day5?.dedupeKey).toBe('pay_user-1_2026-12_due_day');

    const day6 = evaluatePaymentNotificationForMember({
      ...makeActiveMember({ payment: { status: 'atrasado' } }),
      now: new Date('2026-12-06T09:00:00.000-03:00'),
    });
    expect(day6?.stage).toBe('overdue_start');
    expect(day6?.title).toContain('dia 15');

    const day13 = evaluatePaymentNotificationForMember({
      ...makeActiveMember({ payment: { status: 'atrasado' } }),
      now: new Date('2026-12-13T09:00:00.000-03:00'),
    });
    expect(day13?.stage).toBe('pre_block_2d');
    expect(day13?.title).toContain('2 dias');

    const day15 = evaluatePaymentNotificationForMember({
      ...makeActiveMember({ payment: { status: 'atrasado' } }),
      now: new Date('2026-12-15T09:00:00.000-03:00'),
    });
    expect(day15?.stage).toBe('pre_block_today');
    expect(day15?.title).toContain('Último dia');

    const day16Blocked = evaluatePaymentNotificationForMember({
      ...makeActiveMember({ payment: { status: 'atrasado' } }),
      now: new Date('2026-12-16T09:00:00.000-03:00'),
    });
    expect(day16Blocked?.stage).toBe('blocked');
    expect(day16Blocked?.title).toContain('bloqueado');

    const day16NoBlock = evaluatePaymentNotificationForMember({
      ...makeActiveMember({
        payment: { status: 'atrasado' },
        settings: { ...defaultSettings, blockCheckInWhenOverdue: false },
      }),
      now: new Date('2026-12-16T09:00:00.000-03:00'),
    });
    expect(day16NoBlock?.stage).toBe('blocked');
    expect(day16NoBlock?.title).not.toContain('bloqueado');
  });

  it('não dispara fora dos dias de ciclo (dia 3, dia 10, dia 20)', () => {
    for (const dayStr of ['2026-12-03', '2026-12-10', '2026-12-20']) {
      const res = evaluatePaymentNotificationForMember({
        ...makeActiveMember(),
        now: new Date(`${dayStr}T09:00:00.000-03:00`),
      });
      expect(res).toBeNull();
    }
  });

  it('ignora quem já pagou, bolsistas, admins, alunos inativos, matrículas dia 16+ e overrides', () => {
    const day15 = new Date('2026-12-15T09:00:00.000-03:00');
    const day16 = new Date('2026-12-16T09:00:00.000-03:00');

    expect(
      evaluatePaymentNotificationForMember({
        ...makeActiveMember({ payment: { status: 'pago' } }),
        now: day15,
      }),
    ).toBeNull();

    expect(
      evaluatePaymentNotificationForMember({
        ...makeActiveMember({
          user: { role: 'aluno', active: true, billingExempt: true },
        }),
        now: day15,
      }),
    ).toBeNull();

    expect(
      evaluatePaymentNotificationForMember({
        ...makeActiveMember({
          user: { role: 'admin', active: true, billingExempt: false },
          student: null,
        }),
        now: day15,
      }),
    ).toBeNull();

    expect(
      evaluatePaymentNotificationForMember({
        ...makeActiveMember({
          student: { status: 'inativo', billingExempt: false },
        }),
        now: day15,
      }),
    ).toBeNull();

    expect(
      evaluatePaymentNotificationForMember({
        ...makeActiveMember({
          student: { status: 'pendente_aprovacao', billingExempt: false },
        }),
        now: day15,
      }),
    ).toBeNull();

    // Matrícula dia 16+ ou pagamento antecipado (acesso válido até janeiro)
    expect(
      evaluatePaymentNotificationForMember({
        ...makeActiveMember({
          user: {
            role: 'aluno',
            active: true,
            billingExempt: false,
            accessValidUntil: '2027-01-15T23:59:59.999-03:00',
          },
          payment: null,
        }),
        now: day15,
      }),
    ).toBeNull();

    // Override administrativo ativo cobre o bloqueio
    expect(
      evaluatePaymentNotificationForMember({
        ...makeActiveMember({
          user: {
            role: 'aluno',
            active: true,
            billingExempt: false,
            accessValidUntil: '2026-12-15T23:59:59.999-03:00',
            manualAccessOverrideUntil: '2026-12-20T23:59:59.999-03:00',
          },
        }),
        now: day16,
      }),
    ).toBeNull();
  });
});

describe('Motor de Notificações Push — Horários de Treino do Polo', () => {
  const sampleSchedules: ScheduleReminderItem[] = [
    {
      id: 'sch-adulto',
      poloId: 'polo-1',
      title: 'Jiu-Jitsu Adulto',
      daysOfWeek: [1, 3, 5], // Seg, Qua, Sex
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
      daysOfWeek: [3], // Quarta-feira
      startTime: '21:30',
      endTime: '22:30',
      active: true,
    },
  ];

  it('dispara before_30m exatamente 30 min antes e dentro da janela de 10 min', () => {
    // 2026-12-02 é quarta-feira (dayOfWeek = 3)
    const at1830 = evaluateScheduleRemindersDue({
      schedules: sampleSchedules,
      now: new Date('2026-12-02T18:30:00.000-03:00'),
    });
    expect(at1830).toHaveLength(1);
    expect(at1830[0].stage).toBe('before_30m');
    expect(at1830[0].schedule.id).toBe('sch-adulto');
    expect(at1830[0].dedupeKey).toBe('class_sch-adulto_2026-12-02_before_30m');

    const at1839 = evaluateScheduleRemindersDue({
      schedules: sampleSchedules,
      now: new Date('2026-12-02T18:39:00.000-03:00'),
    });
    expect(at1839).toHaveLength(1);
    expect(at1839[0].stage).toBe('before_30m');

    const at1825 = evaluateScheduleRemindersDue({
      schedules: sampleSchedules,
      now: new Date('2026-12-02T18:25:00.000-03:00'),
    });
    expect(at1825).toHaveLength(0);

    const at1840 = evaluateScheduleRemindersDue({
      schedules: sampleSchedules,
      now: new Date('2026-12-02T18:40:00.000-03:00'),
    });
    expect(at1840).toHaveLength(0);
  });

  it('dispara at_start no início da aula e ignora dias diferentes ou horários pausados', () => {
    const at1900 = evaluateScheduleRemindersDue({
      schedules: sampleSchedules,
      now: new Date('2026-12-02T19:00:00.000-03:00'),
    });
    expect(at1900).toHaveLength(1);
    expect(at1900[0].stage).toBe('at_start');
    expect(at1900[0].schedule.id).toBe('sch-adulto');

    // Quinta-feira (2026-12-03) não tem aulas cadastradas
    const thursday = evaluateScheduleRemindersDue({
      schedules: sampleSchedules,
      now: new Date('2026-12-03T19:00:00.000-03:00'),
    });
    expect(thursday).toHaveLength(0);
  });

  it('trata corretamente virada de dia UTC em relação ao fuso de Brasília', () => {
    // 2026-12-03T00:30:00.000Z corresponde a quarta-feira 2026-12-02 às 21:30 BRT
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
    expect(content.url).toBe('/aluno/checkin');
  });
});
