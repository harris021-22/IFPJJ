export type PaymentNotificationStage =
  | 'due_day'
  | 'overdue_start'
  | 'pre_block_2d'
  | 'pre_block_today'
  | 'blocked';

export type ScheduleNotificationStage = 'before_30m' | 'at_start';

export interface BrasiliaDateTimeParts {
  year: number;
  month: number;
  day: number;
  dayOfWeek: number;
  hours: number;
  minutes: number;
  totalMinutes: number;
  yyyyMm: string;
  yyyyMmDd: string;
}

export interface EvaluatedPaymentNotification {
  stage: PaymentNotificationStage;
  title: string;
  body: string;
  url: string;
  tag: string;
  dedupeKey: string;
}

export interface ScheduleReminderItem {
  id: string;
  poloId: string;
  title: string;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  active: boolean;
}

export interface EvaluatedScheduleReminder {
  schedule: ScheduleReminderItem;
  stage: ScheduleNotificationStage;
  dedupeKey: string;
}

export const INVALID_FCM_TOKEN_CODES: Set<string>;

export function getBrasiliaDateTimeParts(baseDate?: Date): BrasiliaDateTimeParts;
export function formatMonthPtBr(yyyyMm: string): string;
export function parseTimeToMinutes(hhmm: string): number | null;
export function toDateSafeServer(value: unknown): Date | null;

export function getPaymentNotificationStage(
  day: number,
  dueDay?: number,
  graceDay?: number,
): PaymentNotificationStage | null;

export function evaluatePaymentNotificationForMember(params: {
  uid: string;
  user: Record<string, unknown> | null | undefined;
  student?: Record<string, unknown> | null;
  payment?: Record<string, unknown> | null;
  settings?: Record<string, unknown> | null;
  now?: Date;
}): EvaluatedPaymentNotification | null;

export function evaluateScheduleRemindersDue(params: {
  schedules: ScheduleReminderItem[];
  now?: Date;
  leadMinutes?: number;
  windowMinutes?: number;
}): EvaluatedScheduleReminder[];

export function buildScheduleNotificationContent(params: {
  schedule: Pick<ScheduleReminderItem, 'id' | 'title' | 'startTime' | 'endTime'>;
  poloName?: string;
  stage: ScheduleNotificationStage;
}): {
  title: string;
  body: string;
  url: string;
  tag: string;
};
