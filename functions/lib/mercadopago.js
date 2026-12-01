const crypto = require('node:crypto');

const MP_API_BASE = 'https://api.mercadopago.com';

async function mpRequest({ accessToken, method = 'GET', path, body, idempotencyKey }) {
  if (!accessToken) {
    throw new Error('MP_ACCESS_TOKEN não configurado.');
  }

  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };

  if (idempotencyKey) {
    headers['X-Idempotency-Key'] = idempotencyKey;
  }

  const response = await fetch(`${MP_API_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });

  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }

  if (!response.ok) {
    const errMsg =
      (json && (json.message || json.error || json.cause?.[0]?.description)) ||
      `Erro Mercado Pago HTTP ${response.status}`;
    const err = new Error(errMsg);
    err.statusCode = response.status;
    err.mpBody = json;
    throw err;
  }

  return json;
}

async function getConnectedAccountInfo(accessToken) {
  return mpRequest({
    accessToken,
    method: 'GET',
    path: '/users/me',
  });
}

async function createPreapproval({
  accessToken,
  reason,
  externalReference,
  payerEmail,
  amount,
  frequency = 1,
  frequencyType = 'months',
  billingDay = 5,
  startDateIso,
  backUrl,
}) {
  const autoRecurring = {
    frequency,
    frequency_type: frequencyType,
    billing_day: billingDay,
    billing_day_proportional: false,
    transaction_amount: Number(amount),
    currency_id: 'BRL',
  };

  if (startDateIso) {
    autoRecurring.start_date = startDateIso;
  }

  return mpRequest({
    accessToken,
    method: 'POST',
    path: '/preapproval',
    idempotencyKey: `sub-${externalReference}-${crypto.randomUUID()}`,
    body: {
      reason,
      external_reference: externalReference,
      payer_email: payerEmail,
      auto_recurring: autoRecurring,
      back_url: backUrl,
      status: 'pending',
    },
  });
}

async function getPreapproval(accessToken, preapprovalId) {
  return mpRequest({
    accessToken,
    method: 'GET',
    path: `/preapproval/${encodeURIComponent(preapprovalId)}`,
  });
}

async function cancelPreapproval(accessToken, preapprovalId) {
  return mpRequest({
    accessToken,
    method: 'PUT',
    path: `/preapproval/${encodeURIComponent(preapprovalId)}`,
    body: { status: 'cancelled' },
  });
}

async function updatePreapprovalAmount(accessToken, preapprovalId, newAmount) {
  return mpRequest({
    accessToken,
    method: 'PUT',
    path: `/preapproval/${encodeURIComponent(preapprovalId)}`,
    body: {
      auto_recurring: {
        transaction_amount: Number(newAmount),
        currency_id: 'BRL',
      },
    },
  });
}

async function createPixPayment({
  accessToken,
  amount,
  description,
  externalReference,
  payerEmail,
  payerName,
  notificationUrl,
  expirationMinutes = 60 * 24,
}) {
  const [firstName, ...rest] = String(payerName || 'Aluno IFPJJ').trim().split(/\s+/);
  const lastName = rest.join(' ') || 'IFPJJ';
  const expiresAt = new Date(Date.now() + expirationMinutes * 60 * 1000).toISOString();

  const payload = {
    transaction_amount: Number(amount),
    description,
    payment_method_id: 'pix',
    external_reference: externalReference,
    date_of_expiration: expiresAt,
    payer: {
      email: payerEmail,
      first_name: firstName,
      last_name: lastName,
    },
  };

  if (notificationUrl) {
    payload.notification_url = notificationUrl;
  }

  return mpRequest({
    accessToken,
    method: 'POST',
    path: '/v1/payments',
    idempotencyKey: `pix-${externalReference}-${Date.now()}`,
    body: payload,
  });
}

async function getPayment(accessToken, paymentId) {
  return mpRequest({
    accessToken,
    method: 'GET',
    path: `/v1/payments/${encodeURIComponent(paymentId)}`,
  });
}

function extractFeeAndNetAmount(mpPayment) {
  const gross = Number(mpPayment?.transaction_amount ?? 0);
  const feeDetails = Array.isArray(mpPayment?.fee_details) ? mpPayment.fee_details : [];
  const feeAmount = feeDetails.reduce((acc, item) => acc + Number(item?.amount ?? 0), 0);
  const netFromDetails = mpPayment?.transaction_details?.net_received_amount;
  const netAmount =
    netFromDetails !== undefined && netFromDetails !== null
      ? Number(netFromDetails)
      : Math.max(0, Number((gross - feeAmount).toFixed(2)));
  return {
    grossAmount: gross,
    feeAmount: Number(feeAmount.toFixed(2)),
    netAmount: Number(netAmount.toFixed(2)),
  };
}

module.exports = {
  mpRequest,
  getConnectedAccountInfo,
  createPreapproval,
  getPreapproval,
  cancelPreapproval,
  updatePreapprovalAmount,
  createPixPayment,
  getPayment,
  extractFeeAndNetAmount,
};
