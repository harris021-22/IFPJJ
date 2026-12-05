const {
  BILLING_DUE_DAY,
  isPayingRole,
} = require('./billing');

const INVALID_FCM_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/mismatched-credential',
]);

const PT_BR_MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Extrai data, dia da semana e hora no fuso horário oficial de Brasília (UTC-03:00).
 */
function getBrasiliaDateTimeParts(baseDate = new Date()) {
  const shifted = new Date(baseDate.getTime() - 3 * 60 * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const dayOfWeek = shifted.getUTCDay();
  const hours = shifted.getUTCHours();
  const minutes = shifted.getUTCMinutes();
  const yyyyMm = `${year}-${pad2(month)}`;
  return {
    year,
    month,
    day,
    dayOfWeek,
    hours,
    minutes,
    totalMinutes: hours * 60 + minutes,
    yyyyMm,
    yyyyMmDd: `${yyyyMm}-${pad2(day)}`,
  };
}

function formatMonthPtBr(yyyyMm) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(yyyyMm || ''));
  if (!match) return String(yyyyMm || '');
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const monthName = PT_BR_MONTHS[monthIdx];
  if (!monthName) return String(yyyyMm);
  return `${monthName}/${year}`;
}

function parseTimeToMinutes(hhmm) {
  const match = /^(\d{2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function toDateSafeServer(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'object' && typeof value.toDate === 'function') {
    const d = value.toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/**
 * Define o estágio de lembrete financeiro (sem bloqueio de 15 dias):
 * - `due_day`: no dia do vencimento
 * - `overdue_start`: no dia seguinte ao vencimento caso siga pendente/atrasado
 */
function getPaymentNotificationStage(day, dueDay = BILLING_DUE_DAY) {
  if (day === dueDay + 1) return 'overdue_start';
  if (day === dueDay) return 'due_day';
  return null;
}

function evaluatePaymentNotificationForMember({
  uid,
  user,
  student = null,
  payment = null,
  polo = null,
  settings = {},
  now = new Date(),
}) {
  const { day, yyyyMm } = getBrasiliaDateTimeParts(now);
  const dueDay = Number((settings && settings.dueDay) || BILLING_DUE_DAY);

  const stage = getPaymentNotificationStage(day, dueDay);
  if (!stage) return null;

  if (!user || user.active !== true) return null;
  if (!isPayingRole(user.role)) return null;
  if (
    user.billingExempt === true ||
    (student && student.billingExempt === true) ||
    (polo && polo.isBillingExempt === true)
  ) {
    return null;
  }

  if (user.role === 'aluno' && student && student.status !== 'ativo') {
    return null;
  }

  if (
    payment &&
    ['pago', 'bolsista', 'isento', 'dispensado_inativo', 'cancelado'].includes(
      payment.status,
    )
  ) {
    return null;
  }

  const monthLabel = formatMonthPtBr(yyyyMm);
  let title = '';
  let body = '';

  switch (stage) {
    case 'due_day':
      title = `Mensalidade vence hoje (dia ${dueDay})`;
      body = `Sua mensalidade de ${monthLabel} vence hoje. Copie a chave Pix e avise o Administrador em "Minha Mensalidade".`;
      break;
    case 'overdue_start':
      title = `Mensalidade de ${monthLabel} em aberto`;
      body = `Sua mensalidade de ${monthLabel} venceu ontem (dia ${dueDay}). Acesse "Minha Mensalidade" para pagar via Pix.`;
      break;
    default:
      return null;
  }

  return {
    stage,
    title,
    body,
    url: '/mural',
    tag: `payment-${yyyyMm}-${stage}`,
    dedupeKey: `pay_${uid}_${yyyyMm}_${stage}`,
  };
}

function isScheduleCancelledOnDate(schedule, yyyyMmDd) {
  return Boolean(
    schedule &&
      schedule.cancelledDates &&
      typeof schedule.cancelledDates === 'object' &&
      schedule.cancelledDates[yyyyMmDd],
  );
}

function evaluateScheduleRemindersDue({
  schedules = [],
  now = new Date(),
  leadMinutes = 30,
  windowMinutes = 10,
}) {
  const { dayOfWeek, totalMinutes, yyyyMmDd } = getBrasiliaDateTimeParts(now);
  const due = [];

  for (const schedule of schedules) {
    if (!schedule || schedule.active !== true) continue;
    if (!Array.isArray(schedule.daysOfWeek) || !schedule.daysOfWeek.includes(dayOfWeek)) {
      continue;
    }
    if (isScheduleCancelledOnDate(schedule, yyyyMmDd)) {
      continue;
    }

    const startMin = parseTimeToMinutes(schedule.startTime);
    if (startMin === null) continue;

    const beforeTarget = Math.max(0, startMin - leadMinutes);
    if (
      beforeTarget < startMin &&
      totalMinutes >= beforeTarget &&
      totalMinutes < beforeTarget + windowMinutes
    ) {
      due.push({
        schedule,
        stage: 'before_30m',
        dedupeKey: `class_${schedule.id}_${yyyyMmDd}_before_30m`,
      });
    }

    if (totalMinutes >= startMin && totalMinutes < startMin + windowMinutes) {
      due.push({
        schedule,
        stage: 'at_start',
        dedupeKey: `class_${schedule.id}_${yyyyMmDd}_at_start`,
      });
    }
  }

  return due;
}

function buildScheduleNotificationContent({ schedule, poloName = '', stage }) {
  const poloSuffix = poloName ? ` (${poloName})` : '';
  if (stage === 'before_30m') {
    return {
      title: `Treino em 30 min: ${schedule.title}`,
      body: `${schedule.startTime}–${schedule.endTime}${poloSuffix}. O check-in já está aberto no app!`,
      url: '/mural',
      tag: `class-${schedule.id}-before30`,
    };
  }

  return {
    title: `Hora do treino! ${schedule.title}`,
    body: `A aula das ${schedule.startTime}${poloSuffix} está começando agora. Não esqueça do check-in!`,
    url: '/mural',
    tag: `class-${schedule.id}-start`,
  };
}

function buildDailyClassDayNotificationContent({
  poloId,
  poloName = '',
  schedules = [],
  date,
}) {
  const activeSchedules = schedules
    .filter((s) => s && s.active === true && !isScheduleCancelledOnDate(s, date))
    .sort((a, b) => String(a.startTime || '').localeCompare(String(b.startTime || '')));

  if (activeSchedules.length === 0) return null;

  const summary = activeSchedules
    .map((s) => `${s.title} (${s.startTime})`)
    .join(', ');

  return {
    title: poloName ? `Hoje tem treino — ${poloName}` : 'Hoje é dia de aula!',
    body: `Aulas de hoje: ${summary}. Confira seus horários e faça check-in no app!`,
    url: '/mural',
    tag: `class-day-${poloId}-${date}`,
  };
}

function buildCancelledScheduleNotificationContent({
  schedule,
  poloName = '',
  date,
  cancellation = {},
}) {
  const poloSuffix = poloName ? ` (${poloName})` : '';
  const cancelledBy = cancellation.cancelledByName || schedule.professorName || 'Professor';
  const reasonSuffix = cancellation.reason ? ` Motivo: ${cancellation.reason}` : '';

  return {
    title: `Aula cancelada hoje: ${schedule.title}`,
    body: `A aula das ${schedule.startTime}–${schedule.endTime}${poloSuffix} foi cancelada por ${cancelledBy}.${reasonSuffix}`,
    url: '/mural',
    tag: `class-cancelled-${schedule.id}-${date}`,
  };
}

module.exports = {
  INVALID_FCM_TOKEN_CODES,
  getBrasiliaDateTimeParts,
  formatMonthPtBr,
  parseTimeToMinutes,
  toDateSafeServer,
  getPaymentNotificationStage,
  evaluatePaymentNotificationForMember,
  isScheduleCancelledOnDate,
  evaluateScheduleRemindersDue,
  buildScheduleNotificationContent,
  buildDailyClassDayNotificationContent,
  buildCancelledScheduleNotificationContent,
};
