import type { ClassSchedule } from '../types/models';

export const WEEKDAYS = [
  { value: 0, short: 'Dom', full: 'Domingo' },
  { value: 1, short: 'Seg', full: 'Segunda-feira' },
  { value: 2, short: 'Ter', full: 'Terça-feira' },
  { value: 3, short: 'Qua', full: 'Quarta-feira' },
  { value: 4, short: 'Qui', full: 'Quinta-feira' },
  { value: 5, short: 'Sex', full: 'Sexta-feira' },
  { value: 6, short: 'Sáb', full: 'Sábado' },
] as const;

/** Janela padrão de tolerância (minutos antes do início e depois do término). */
export const CHECKIN_EARLY_MINUTES = 30;
export const CHECKIN_LATE_MINUTES = 30;

export function timeToMinutes(hhmm: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!match) return 0;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, totalMinutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatDaysOfWeek(days: number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  return sorted
    .map((d) => WEEKDAYS.find((w) => w.value === d)?.short ?? '')
    .filter(Boolean)
    .join(', ');
}

export function formatScheduleTimeRange(schedule: Pick<ClassSchedule, 'startTime' | 'endTime'>): string {
  return `${schedule.startTime} - ${schedule.endTime}`;
}

export type ScheduleWindowState = 'open' | 'upcoming' | 'ended';

export interface ScheduleWindowInfo {
  state: ScheduleWindowState;
  opensAt: string;
  closesAt: string;
}

/**
 * Avalia se uma aula do dia atual está dentro da janela de check-in
 * (30 min antes do início até 30 min após o término).
 */
export function getScheduleWindowInfo(
  schedule: Pick<ClassSchedule, 'startTime' | 'endTime'>,
  now = new Date(),
  earlyMinutes = CHECKIN_EARLY_MINUTES,
  lateMinutes = CHECKIN_LATE_MINUTES,
): ScheduleWindowInfo {
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const startMin = timeToMinutes(schedule.startTime);
  const endMin = timeToMinutes(schedule.endTime);

  const openMin = Math.max(0, startMin - earlyMinutes);
  const closeMin = Math.min(23 * 60 + 59, endMin + lateMinutes);

  const opensAt = minutesToTime(openMin);
  const closesAt = minutesToTime(closeMin);

  if (nowMinutes < openMin) {
    return { state: 'upcoming', opensAt, closesAt };
  }
  if (nowMinutes > closeMin) {
    return { state: 'ended', opensAt, closesAt };
  }
  return { state: 'open', opensAt, closesAt };
}

export function getTodaySchedules(
  schedules: ClassSchedule[],
  now = new Date(),
): ClassSchedule[] {
  const day = now.getDay();
  return schedules
    .filter((s) => s.active && s.daysOfWeek.includes(day))
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}
