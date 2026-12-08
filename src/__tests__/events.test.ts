import { describe, expect, it } from 'vitest';
import { calendarEventSchema } from '../schemas/event';
import { getDaysUntilEvent, isEventVisibleToUser } from '../services/events';

describe('Calendário de Eventos — IFPJJ', () => {
  it('calcula corretamente os dias restantes até o evento', () => {
    expect(getDaysUntilEvent('2026-12-05', '2026-12-05')).toBe(0);
    expect(getDaysUntilEvent('2026-12-06', '2026-12-05')).toBe(1);
    expect(getDaysUntilEvent('2026-12-12', '2026-12-05')).toBe(7);
    expect(getDaysUntilEvent('2026-12-01', '2026-12-05')).toBe(-4);
    expect(getDaysUntilEvent('invalid', '2026-12-05')).toBeNull();
  });

  it('isola visibilidade de eventos por rede e polo', () => {
    const admin = { role: 'admin' as const, poloIds: [], active: true };
    const studentPoloA = { role: 'aluno' as const, poloIds: [], active: true };
    const stuDocA = { poloId: 'polo-a', status: 'ativo' as const };
    const stuDocB = { poloId: 'polo-b', status: 'ativo' as const };

    const networkEvent = { scope: 'all' as const, poloId: null };
    const poloAEvent = { scope: 'polo' as const, poloId: 'polo-a' };

    expect(isEventVisibleToUser(networkEvent, studentPoloA, stuDocA)).toBe(true);
    expect(isEventVisibleToUser(poloAEvent, studentPoloA, stuDocA)).toBe(true);
    expect(isEventVisibleToUser(poloAEvent, studentPoloA, stuDocB)).toBe(false);
    expect(isEventVisibleToUser(poloAEvent, admin, null)).toBe(true);
  });

  it('valida evento com lembretes recorrentes e regras de polo/data', () => {
    expect(
      calendarEventSchema.safeParse({
        title: 'Copa IFPJJ 2026',
        description: 'Campeonato oficial de fim de ano',
        date: '2026-12-20',
        endDate: '2026-12-21',
        startTime: '09:00',
        location: 'Ginásio Central',
        category: 'campeonato',
        scope: 'all',
        poloId: '',
        reminderEnabled: true,
        reminderDaysBefore: [30, 7, 1, 0],
      }).success,
    ).toBe(true);

    // Lembretes habilitados sem nenhum prazo selecionado -> inválido
    expect(
      calendarEventSchema.safeParse({
        title: 'Exame de Faixa',
        description: '',
        date: '2026-12-20',
        endDate: '',
        startTime: '',
        location: '',
        category: 'exame_faixa',
        scope: 'all',
        poloId: '',
        reminderEnabled: true,
        reminderDaysBefore: [],
      }).success,
    ).toBe(false);

    // Evento de polo sem poloId -> inválido
    expect(
      calendarEventSchema.safeParse({
        title: 'Treinão do Polo',
        description: '',
        date: '2026-12-20',
        endDate: '',
        startTime: '',
        location: '',
        category: 'seminario',
        scope: 'polo',
        poloId: '',
        reminderEnabled: false,
        reminderDaysBefore: [],
      }).success,
    ).toBe(false);

    // Data final anterior ao início -> inválido
    expect(
      calendarEventSchema.safeParse({
        title: 'Seminário',
        description: '',
        date: '2026-12-20',
        endDate: '2026-12-19',
        startTime: '',
        location: '',
        category: 'seminario',
        scope: 'all',
        poloId: '',
        reminderEnabled: false,
        reminderDaysBefore: [],
      }).success,
    ).toBe(false);
  });
});
