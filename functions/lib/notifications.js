const {
  BILLING_DUE_DAY,
  BILLING_GRACE_UNTIL_DAY,
  getGraceEndDate,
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
 * Define o estágio de notificação financeira para o dia do mês.
 * Prioridade: blocked > pre_block_today > pre_block_2d > overdue_start > due_day.
 */
function getPaymentNotificationStage(
  day,
  dueDay = BILLING_DUE_DAY,
  graceDay = BILLING_GRACE_UNTIL_DAY,
) {
  if (day === graceDay + 1) return 'blocked';
  if (day === graceDay) return 'pre_block_today';
  if (day === graceDay - 2) return 'pre_block_2d';
  if (day === dueDay + 1) return 'overdue_start';
  if (day === dueDay) return 'due_day';
  return null;
}

function evaluatePaymentNotificationForMember({
  uid,
  user,
  student = null,
  payment = null,
  settings = {},
  now = new Date(),
}) {
  const { day, yyyyMm } = getBrasiliaDateTimeParts(now);
  const dueDay = Number((settings && settings.dueDay) || BILLING_DUE_DAY);
  const graceDay = Number((settings && settings.graceUntilDay) || BILLING_GRACE_UNTIL_DAY);

  const stage = getPaymentNotificationStage(day, dueDay, graceDay);
  if (!stage) return null;

  if (!user || user.active !== true) return null;
  if (!isPayingRole(user.role)) return null;
  if (user.billingExempt === true || (student && student.billingExempt === true)) {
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

  const graceEnd = getGraceEndDate(yyyyMm, graceDay);
  const accessValidUntil = toDateSafeServer(
    user.accessValidUntil !== undefined && user.accessValidUntil !== null
      ? user.accessValidUntil
      : student
        ? student.accessValidUntil
        : null,
  );

  // Já quitou antecipadamente ou entrou a partir do dia 16 (acesso válido além deste mês)
  if (accessValidUntil && accessValidUntil.getTime() > graceEnd.getTime()) {
    return null;
  }

  if (stage === 'pre_block_2d' || stage === 'pre_block_today' || stage === 'blocked') {
    const manualOverrideUntil = toDateSafeServer(
      user.manualAccessOverrideUntil !== undefined && user.manualAccessOverrideUntil !== null
        ? user.manualAccessOverrideUntil
        : student
          ? student.manualAccessOverrideUntil
          : null,
    );
    const threshold = stage === 'blocked' ? now.getTime() : graceEnd.getTime();
    if (manualOverrideUntil && manualOverrideUntil.getTime() >= threshold) {
      return null;
    }
  }

  const monthLabel = formatMonthPtBr(yyyyMm);
  let title = '';
  let body = '';

  switch (stage) {
    case 'due_day':
      title = `Mensalidade vence hoje (dia ${dueDay})`;
      body = `Sua mensalidade de ${monthLabel} vence hoje. Pague via Pix ou Cartão em "Minha Mensalidade".`;
      break;
    case 'overdue_start':
      title = `Mensalidade em aberto — prazo até dia ${graceDay}`;
      body = `Sua mensalidade de ${monthLabel} venceu ontem (dia ${dueDay}). Regularize até o dia ${graceDay} para evitar o bloqueio do check-in.`;
      break;
    case 'pre_block_2d':
      title = 'Atenção: bloqueio do check-in em 2 dias';
      body = `Sua mensalidade de ${monthLabel} segue em aberto. Pague até o dia ${graceDay} para manter seu acesso liberado nos treinos.`;
      break;
    case 'pre_block_today':
      title = 'Último dia antes do bloqueio do check-in!';
      body = `Hoje (dia ${graceDay}) encerra o prazo de tolerância da mensalidade de ${monthLabel}. Regularize agora para não ser bloqueado amanhã.`;
      break;
    case 'blocked':
      if (settings && settings.blockCheckInWhenOverdue === true) {
        title = 'Check-in bloqueado por mensalidade em atraso';
        body = `O prazo de tolerância (dia ${graceDay}) encerrou. Regularize sua mensalidade de ${monthLabel} em "Minha Mensalidade" para liberar o acesso na hora.`;
      } else {
        title = `Mensalidade de ${monthLabel} em atraso`;
        body = `O prazo de tolerância (dia ${graceDay}) encerrou. Acesse "Minha Mensalidade" para regularizar seu pagamento.`;
      }
      break;
    default:
      return null;
  }

  return {
    stage,
    title,
    body,
    url: '/minha-mensalidade',
    tag: `payment-${yyyyMm}-${stage}`,
    dedupeKey: `pay_${uid}_${yyyyMm}_${stage}`,
  };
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
      url: '/aluno/checkin',
      tag: `class-${schedule.id}-before30`,
    };
  }

  return {
    title: `Hora do treino! ${schedule.title}`,
    body: `A aula das ${schedule.startTime}${poloSuffix} está começando agora. Não esqueça do check-in!`,
    url: '/aluno/checkin',
    tag: `class-${schedule.id}-start`,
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
  evaluateScheduleRemindersDue,
  buildScheduleNotificationContent,
};
