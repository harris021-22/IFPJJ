import { describe, expect, it } from 'vitest';
import {
  formatDaysOfWeek,
  getScheduleWindowInfo,
  getTodaySchedules,
} from '../lib/schedules';
import { classScheduleSchema } from '../schemas/schedule';
import type { ClassSchedule } from '../types/models';

describe('classScheduleSchema', () => {
  it('aceita um horário válido com múltiplos dias', () => {
    const res = classScheduleSchema.safeParse({
      title: 'Jiu-Jitsu Adulto',
      daysOfWeek: [1, 3, 5],
      startTime: '19:00',
      endTime: '20:30',
      active: true,
    });
    expect(res.success).toBe(true);
  });

  it('rejeita quando horário de término é anterior ou igual ao início', () => {
    const res = classScheduleSchema.safeParse({
      title: 'Treino No-Gi',
      daysOfWeek: [2, 4],
      startTime: '20:00',
      endTime: '19:30',
      active: true,
    });
    expect(res.success).toBe(false);
  });

  it('rejeita quando nenhum dia da semana é selecionado', () => {
    const res = classScheduleSchema.safeParse({
      title: 'Kids',
      daysOfWeek: [],
      startTime: '17:00',
      endTime: '18:00',
      active: true,
    });
    expect(res.success).toBe(false);
  });
});

describe('schedules helpers', () => {
  it('formata dias da semana ordenados em português', () => {
    expect(formatDaysOfWeek([5, 1, 3, 1])).toBe('Seg, Qua, Sex');
  });

  it('calcula corretamente a janela de check-in (upcoming, open, ended)', () => {
    const schedule = { startTime: '19:00', endTime: '20:30' };

    const before = new Date(2026, 11, 1, 18, 0); // 18:00 (abre 18:30)
    expect(getScheduleWindowInfo(schedule, before)).toEqual({
      state: 'upcoming',
      opensAt: '18:30',
      closesAt: '21:00',
    });

    const during = new Date(2026, 11, 1, 18, 45); // 18:45 (aberto)
    expect(getScheduleWindowInfo(schedule, during).state).toBe('open');

    const after = new Date(2026, 11, 1, 21, 5); // 21:05 (encerrado após 21:00)
    expect(getScheduleWindowInfo(schedule, after).state).toBe('ended');
  });

  it('filtra e ordena apenas as aulas ativas do dia atual', () => {
    // 2026-12-01 é terça-feira (day = 2)
    const tuesday = new Date(2026, 11, 1, 12, 0);
    const schedules: ClassSchedule[] = [
      {
        id: '1',
        poloId: 'p1',
        professorId: 'prof1',
        professorName: 'Mestre',
        title: 'Noite',
        daysOfWeek: [2, 4],
        startTime: '19:00',
        endTime: '20:30',
        active: true,
      },
      {
        id: '2',
        poloId: 'p1',
        professorId: 'prof1',
        professorName: 'Mestre',
        title: 'Manhã',
        daysOfWeek: [2],
        startTime: '07:00',
        endTime: '08:30',
        active: true,
      },
      {
        id: '3',
        poloId: 'p1',
        professorId: 'prof1',
        professorName: 'Mestre',
        title: 'Pausada',
        daysOfWeek: [2],
        startTime: '10:00',
        endTime: '11:00',
        active: false,
      },
      {
        id: '4',
        poloId: 'p1',
        professorId: 'prof1',
        professorName: 'Mestre',
        title: 'Quarta',
        daysOfWeek: [3],
        startTime: '19:00',
        endTime: '20:30',
        active: true,
      },
    ];

    const todayList = getTodaySchedules(schedules, tuesday);
    expect(todayList.map((s) => s.id)).toEqual(['2', '1']);
  });
});
