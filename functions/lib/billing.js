const crypto = require('node:crypto');

const BILLING_DUE_DAY = 5;
const BILLING_GRACE_UNTIL_DAY = 15;
const PAYING_ROLES = ['aluno', 'monitor', 'professor', 'developer'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Extrai ano, mês e dia no horário oficial de Brasília (UTC-03:00).
 */
function getBrasiliaDateParts(baseDate = new Date()) {
  const shifted = new Date(baseDate.getTime() - 3 * 60 * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const yyyyMm = `${year}-${pad2(month)}`;
  return {
    year,
    month,
    day,
    yyyyMm,
    yyyyMmDd: `${yyyyMm}-${pad2(day)}`,
  };
}

function getNextMonthString(yyyyMm) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(yyyyMm || ''));
  if (!match) {
    return getNextMonthString(getBrasiliaDateParts().yyyyMm);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month === 12) return `${year + 1}-01`;
  return `${year}-${pad2(month + 1)}`;
}

function getMonthDueDate(yyyyMm, dueDay = BILLING_DUE_DAY) {
  const [yStr, mStr] = yyyyMm.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const lastDay = new Date(year, month, 0).getDate();
  const clamped = Math.max(1, Math.min(dueDay, lastDay));
  return `${yStr}-${mStr}-${pad2(clamped)}`;
}

function getMonthGraceEndDateString(yyyyMm, graceUntilDay = BILLING_GRACE_UNTIL_DAY) {
  const [yStr, mStr] = yyyyMm.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const lastDay = new Date(year, month, 0).getDate();
  const clamped = Math.max(1, Math.min(graceUntilDay, lastDay));
  return `${yStr}-${mStr}-${pad2(clamped)}`;
}

function getGraceEndDate(yyyyMm, graceUntilDay = BILLING_GRACE_UNTIL_DAY) {
  const dateStr = getMonthGraceEndDateString(yyyyMm, graceUntilDay);
  return new Date(`${dateStr}T23:59:59.999-03:00`);
}

function computeAccessValidUntilForPaidMonth(paidMonth, graceUntilDay = BILLING_GRACE_UNTIL_DAY) {
  const nextMonth = getNextMonthString(paidMonth);
  return getGraceEndDate(nextMonth, graceUntilDay);
}

function computeInitialAccessOnEnrollment(
  enrollmentDate = new Date(),
  graceUntilDay = BILLING_GRACE_UNTIL_DAY,
) {
  const { day, yyyyMm } = getBrasiliaDateParts(enrollmentDate);
  if (day > graceUntilDay) {
    const nextMonth = getNextMonthString(yyyyMm);
    return {
      accessValidUntil: getGraceEndDate(nextMonth, graceUntilDay),
      firstBillingMonth: nextMonth,
      exemptCurrentMonth: true,
    };
  }
  return {
    accessValidUntil: getGraceEndDate(yyyyMm, graceUntilDay),
    firstBillingMonth: yyyyMm,
    exemptCurrentMonth: false,
  };
}

function isPayingRole(role) {
  return PAYING_ROLES.includes(role);
}

/**
 * Valida o cabeçalho `x-signature` do Mercado Pago usando HMAC-SHA256.
 * Formato esperado: `ts=<timestamp>,v1=<hex_hmac>`
 * Manifest oficial: `id:<dataId>;request-id:<xRequestId>;ts:<ts>;`
 */
function verifyMercadoPagoSignature({ xSignatureHeader, xRequestId, dataId, secret }) {
  if (!secret || !xSignatureHeader) {
    return false;
  }

  const parts = String(xSignatureHeader)
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  let ts = '';
  let v1 = '';
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const value = part.slice(eqIndex + 1).trim();
    if (key === 'ts') ts = value;
    if (key === 'v1') v1 = value;
  }

  if (!ts || !v1) {
    return false;
  }

  let manifest = '';
  if (dataId) manifest += `id:${String(dataId).toLowerCase()};`;
  if (xRequestId) manifest += `request-id:${String(xRequestId)};`;
  manifest += `ts:${ts};`;

  const expectedHex = crypto
    .createHmac('sha256', String(secret))
    .update(manifest)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  const actualBuf = Buffer.from(v1.toLowerCase(), 'utf8');
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

module.exports = {
  BILLING_DUE_DAY,
  BILLING_GRACE_UNTIL_DAY,
  PAYING_ROLES,
  getBrasiliaDateParts,
  getNextMonthString,
  getMonthDueDate,
  getMonthGraceEndDateString,
  getGraceEndDate,
  computeAccessValidUntilForPaidMonth,
  computeInitialAccessOnEnrollment,
  isPayingRole,
  verifyMercadoPagoSignature,
};
