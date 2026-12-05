export type PaymentNotificationStage = 'due_day' | 'overdue_start';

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
  professorName?: string;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  active: boolean;
  cancelledDates?: Record<
    string,
    {
      reason?: string | null;
      cancelledBy?: string;
      cancelledByName?: string;
      cancelledAt?: string | null;
    }
  >;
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
): PaymentNotificationStage | null;

export function evaluatePaymentNotificationForMember(params: {
  uid: string;
  user: Record<string, unknown> | null | undefined;
  student?: Record<string, unknown> | null;
  payment?: Record<string, unknown> | null;
  polo?: Record<string, unknown> | null;
  settings?: Record<string, unknown> | null;
  now?: Date;
}): EvaluatedPaymentNotification | null;

export function isScheduleCancelledOnDate(
  schedule: ScheduleReminderItem | null | undefined,
  yyyyMmDd: string,
): boolean;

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

export function buildDailyClassDayNotificationContent(params: {
  poloId: string;
  poloName?: string;
  schedules: ScheduleReminderItem[];
  date: string;
}): {
  title: string;
  body: string;
  url: string;
  tag: string;
} | null;

export function buildCancelledScheduleNotificationContent(params: {
  schedule: Pick<ScheduleReminderItem, 'id' | 'title' | 'startTime' | 'endTime' | 'professorName'>;
  poloName?: string;
  date: string;
  cancellation?: {
    reason?: string | null;
    cancelledByName?: string | null;
  } | null;
}): {
  title: string;
  body: string;
  url: string;
  tag: string;
};
