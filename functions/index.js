const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineSecret } = require('firebase-functions/params');
const admin = require('firebase-admin');

const {
  BILLING_DUE_DAY,
  BILLING_GRACE_UNTIL_DAY,
  computeAccessValidUntilForPaidMonth,
  computeInitialAccessOnEnrollment,
  getBrasiliaDateParts,
  getMonthDueDate,
  getMonthGraceEndDateString,
  getNextMonthString,
  isPayingRole,
  verifyMercadoPagoSignature,
} = require('./lib/billing');
const {
  INVALID_FCM_TOKEN_CODES,
  buildScheduleNotificationContent,
  evaluatePaymentNotificationForMember,
  evaluateScheduleRemindersDue,
  formatMonthPtBr,
  getBrasiliaDateTimeParts,
  getPaymentNotificationStage,
} = require('./lib/notifications');
const mp = require('./lib/mercadopago');

admin.initializeApp();

const DEVELOPER_EMAIL = 'andrew.g.h.agh@gmail.com';
const REGION = 'southamerica-east1';

const MP_ACCESS_TOKEN = defineSecret('MP_ACCESS_TOKEN');
const MP_WEBHOOK_SECRET = defineSecret('MP_WEBHOOK_SECRET');

async function getCallerProfile(request) {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Autenticação obrigatória.');
  }
  const db = admin.firestore();
  const uid = request.auth.uid;
  const email = (request.auth.token.email || '').toLowerCase();
  const snap = await db.collection('users').doc(uid).get();
  if (!snap.exists || snap.data().active !== true) {
    throw new HttpsError('permission-denied', 'Perfil do solicitante inativo.');
  }
  const data = snap.data();
  const isDeveloper = data.role === 'developer' && email === DEVELOPER_EMAIL;
  const isAdmin = data.role === 'admin' || isDeveloper;
  const isProfessor = data.role === 'professor';
  return { uid, email, data, isDeveloper, isAdmin, isProfessor };
}

async function resolveMemberContext(db, uid) {
  const userSnap = await db.collection('users').doc(uid).get();
  if (!userSnap.exists) {
    throw new HttpsError('not-found', 'Usuário não encontrado.');
  }
  const userData = userSnap.data();

  let studentSnap = await db.collection('students').doc(uid).get();
  if (!studentSnap.exists) {
    const q = await db.collection('students').where('uid', '==', uid).limit(1).get();
    if (!q.empty) studentSnap = q.docs[0];
  }

  return {
    uid,
    userRef: userSnap.ref,
    userData,
    studentRef: studentSnap.exists ? studentSnap.ref : null,
    studentData: studentSnap.exists ? studentSnap.data() : null,
  };
}

/**
 * Tenta registrar uma chave idempotente em notificationLogs/{logId} via create().
 * Retorna false se já existir (evita disparos duplicados no mesmo dia/estágio).
 */
async function claimNotificationLog(db, logId, metadata = {}) {
  try {
    await db
      .collection('notificationLogs')
      .doc(logId)
      .create({
        ...metadata,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    return true;
  } catch (err) {
    if (err && (err.code === 6 || err.code === 'already-exists')) {
      return false;
    }
    throw err;
  }
}

/**
 * Envia notificação Web Push (FCM) para uma lista de UIDs respeitando preferências por categoria
 * e removendo automaticamente tokens inválidos/expirados da coleção pushTokens.
 */
async function sendPushToUids(db, { uids, category, title, body, url = '/', tag = 'ifpjj' }) {
  const uniqueUids = [...new Set((uids || []).filter(Boolean))];
  if (uniqueUids.length === 0) {
    return { sentCount: 0, failedCount: 0, removedTokens: 0, tokenCount: 0 };
  }

  const tokenDocs = [];
  for (let i = 0; i < uniqueUids.length; i += 30) {
    const chunk = uniqueUids.slice(i, i + 30);
    const snap = await db
      .collection('pushTokens')
      .where('uid', 'in', chunk)
      .where('enabled', '==', true)
      .get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data();
      if (!data.token) continue;
      if (category === 'payment' && data.notifyPayments === false) continue;
      if (category === 'schedule' && data.notifySchedules === false) continue;
      tokenDocs.push({ ref: docSnap.ref, token: data.token });
    }
  }

  if (tokenDocs.length === 0) {
    return { sentCount: 0, failedCount: 0, removedTokens: 0, tokenCount: 0 };
  }

  const dedupedDocs = [];
  const seenTokens = new Set();
  for (const item of tokenDocs) {
    if (!seenTokens.has(item.token)) {
      seenTokens.add(item.token);
      dedupedDocs.push(item);
    }
  }

  let sentCount = 0;
  let failedCount = 0;
  const invalidRefs = [];
  const messaging = admin.messaging();

  for (let i = 0; i < dedupedDocs.length; i += 500) {
    const batchDocs = dedupedDocs.slice(i, i + 500);
    const tokens = batchDocs.map((d) => d.token);
    const response = await messaging.sendEachForMulticast({
      tokens,
      notification: { title, body },
      data: {
        title: String(title),
        body: String(body),
        url: String(url),
        category: String(category),
        tag: String(tag),
      },
      webpush: {
        headers: {
          Urgency: category === 'payment' ? 'high' : 'normal',
          TTL: '3600',
        },
        notification: {
          title,
          body,
          icon: '/icons/icon-192x192.png',
          badge: '/icons/icon-192x192.png',
          tag,
          renotify: true,
          requireInteraction: category === 'payment',
          data: { url, category },
        },
        fcmOptions: {
          link: url,
        },
      },
    });

    sentCount += response.successCount;
    failedCount += response.failureCount;

    response.responses.forEach((res, idx) => {
      if (!res.success && res.error && INVALID_FCM_TOKEN_CODES.has(res.error.code)) {
        invalidRefs.push(batchDocs[idx].ref);
      }
    });
  }

  if (invalidRefs.length > 0) {
    for (let i = 0; i < invalidRefs.length; i += 400) {
      const batch = db.batch();
      for (const ref of invalidRefs.slice(i, i + 400)) {
        batch.delete(ref);
      }
      await batch.commit();
    }
  }

  return {
    sentCount,
    failedCount,
    removedTokens: invalidRefs.length,
    tokenCount: dedupedDocs.length,
  };
}

/**
 * Exclui permanentemente um usuário do Cloud Firestore (students, beltHistory, attendances,
 * payments, subscriptions, users, referências em polos), cancela assinatura MP se ativa,
 * E exclui do Firebase Authentication.
 */
exports.deleteUserPermanently = onCall(
  { region: REGION, cors: true, maxInstances: 10, secrets: [MP_ACCESS_TOKEN] },
  async (request) => {
    const callerInfo = await getCallerProfile(request);
    const { targetUid, studentId } = request.data || {};

    if (!targetUid && !studentId) {
      throw new HttpsError('invalid-argument', 'Informe targetUid ou studentId.');
    }

    if (!callerInfo.isDeveloper && !callerInfo.isAdmin && !callerInfo.isProfessor) {
      throw new HttpsError('permission-denied', 'Sem permissão para excluir usuários.');
    }

    const db = admin.firestore();
    const caller = callerInfo.data;

    let resolvedStudentDoc = null;
    if (studentId) {
      const sSnap = await db.collection('students').doc(studentId).get();
      if (sSnap.exists) resolvedStudentDoc = sSnap;
    }

    const resolvedUid =
      targetUid ||
      (resolvedStudentDoc && resolvedStudentDoc.data().uid) ||
      (resolvedStudentDoc ? resolvedStudentDoc.id : null);

    if (!resolvedStudentDoc && resolvedUid) {
      const byId = await db.collection('students').doc(resolvedUid).get();
      if (byId.exists) {
        resolvedStudentDoc = byId;
      } else {
        const byUid = await db
          .collection('students')
          .where('uid', '==', resolvedUid)
          .limit(1)
          .get();
        if (!byUid.empty) resolvedStudentDoc = byUid.docs[0];
      }
    }

    const targetUserSnap = resolvedUid
      ? await db.collection('users').doc(resolvedUid).get()
      : null;
    const targetUser =
      targetUserSnap && targetUserSnap.exists ? targetUserSnap.data() : null;

    if (targetUser) {
      if (
        targetUser.role === 'developer' ||
        (targetUser.email || '').toLowerCase() === DEVELOPER_EMAIL
      ) {
        throw new HttpsError('permission-denied', 'O desenvolvedor não pode ser excluído.');
      }
      if (targetUser.role === 'admin' && !callerInfo.isDeveloper) {
        throw new HttpsError(
          'permission-denied',
          'Somente o desenvolvedor pode excluir um administrador.',
        );
      }
      if (callerInfo.isProfessor && targetUser.role !== 'aluno') {
        throw new HttpsError(
          'permission-denied',
          'Professores só podem excluir alunos.',
        );
      }
    }

    if (callerInfo.isProfessor && resolvedStudentDoc) {
      const sPoloId = resolvedStudentDoc.data().poloId || '';
      const profPolos = Array.isArray(caller.poloIds) ? caller.poloIds : [];
      if (sPoloId !== '' && !profPolos.includes(sPoloId)) {
        throw new HttpsError(
          'permission-denied',
          'Você só pode excluir alunos do seu polo ou sem polo.',
        );
      }
    }

    // Cancelar assinatura no Mercado Pago (best-effort) antes de apagar registros
    const subCandidateId = resolvedUid || (resolvedStudentDoc ? resolvedStudentDoc.id : null);
    if (subCandidateId) {
      try {
        const subSnap = await db.collection('subscriptions').doc(subCandidateId).get();
        const mpToken = MP_ACCESS_TOKEN.value();
        if (subSnap.exists && subSnap.data().mpPreapprovalId && mpToken) {
          await mp.cancelPreapproval(mpToken, subSnap.data().mpPreapprovalId);
        }
      } catch (err) {
        console.warn('Falha ao cancelar preapproval no MP durante exclusão:', err.message);
      }
    }

    const refsToDelete = [];
    const seenPaths = new Set();
    const pushRef = (ref) => {
      if (ref && !seenPaths.has(ref.path)) {
        seenPaths.add(ref.path);
        refsToDelete.push(ref);
      }
    };

    if (resolvedStudentDoc) {
      const sId = resolvedStudentDoc.id;
      const sData = resolvedStudentDoc.data();

      const beltSnap = await db.collection('students').doc(sId).collection('beltHistory').get();
      beltSnap.docs.forEach((d) => pushRef(d.ref));

      const attSnap = await db.collection('attendances').where('studentId', '==', sId).get();
      attSnap.docs.forEach((d) => pushRef(d.ref));

      const reqSnap = await db.collection('checkInRequests').where('studentId', '==', sId).get();
      reqSnap.docs.forEach((d) => pushRef(d.ref));

      const paySnap = await db.collection('payments').where('studentId', '==', sId).get();
      paySnap.docs.forEach((d) => pushRef(d.ref));

      pushRef(resolvedStudentDoc.ref);

      if (sData.status === 'ativo' && sData.poloId) {
        const poloRef = db.collection('polos').doc(sData.poloId);
        const poloSnap = await poloRef.get();
        if (poloSnap.exists) {
          await poloRef.update({
            activeStudentsCount: admin.firestore.FieldValue.increment(-1),
          });
        }
      }
    }

    if (resolvedUid) {
      const payByPayer = await db.collection('payments').where('payerUid', '==', resolvedUid).get();
      payByPayer.docs.forEach((d) => pushRef(d.ref));

      const pushTokensSnap = await db
        .collection('pushTokens')
        .where('uid', '==', resolvedUid)
        .get();
      pushTokensSnap.docs.forEach((d) => pushRef(d.ref));

      const subDoc = await db.collection('subscriptions').doc(resolvedUid).get();
      if (subDoc.exists) pushRef(subDoc.ref);
    }

    if (resolvedUid && targetUser && Array.isArray(targetUser.poloIds) && targetUser.poloIds.length > 0) {
      for (const poloId of targetUser.poloIds) {
        const poloRef = db.collection('polos').doc(poloId);
        const poloSnap = await poloRef.get();
        if (!poloSnap.exists) continue;
        const pData = poloSnap.data();
        const summaries = Array.isArray(pData.professorSummaries)
          ? pData.professorSummaries.filter((s) => s.uid !== resolvedUid)
          : [];
        await poloRef.update({
          professorIds: admin.firestore.FieldValue.arrayRemove(resolvedUid),
          monitorIds: admin.firestore.FieldValue.arrayRemove(resolvedUid),
          professorSummaries: summaries,
        });
      }
    }

    if (targetUserSnap && targetUserSnap.exists) {
      pushRef(targetUserSnap.ref);
    }

    for (let i = 0; i < refsToDelete.length; i += 400) {
      const chunk = refsToDelete.slice(i, i + 400);
      const batch = db.batch();
      for (const ref of chunk) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    let authDeleted = false;
    if (resolvedUid) {
      try {
        await admin.auth().deleteUser(resolvedUid);
        authDeleted = true;
      } catch (err) {
        if (err && err.code === 'auth/user-not-found') {
          authDeleted = true;
        } else {
          throw new HttpsError('internal', 'Erro ao excluir conta do Firebase Auth.');
        }
      }
    }

    return { deleted: true, authDeleted };
  },
);

/**
 * Verifica se MP_ACCESS_TOKEN e MP_WEBHOOK_SECRET estão configurados e válidos.
 */
exports.checkMercadoPagoStatus = onCall(
  { region: REGION, cors: true, maxInstances: 5, secrets: [MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET] },
  async (request) => {
    const caller = await getCallerProfile(request);
    if (!caller.isAdmin) {
      throw new HttpsError('permission-denied', 'Acesso restrito ao Administrador.');
    }

    const accessToken = MP_ACCESS_TOKEN.value();
    const webhookSecret = MP_WEBHOOK_SECRET.value();
    const hasAccessToken = Boolean(accessToken);
    const hasWebhookSecret = Boolean(webhookSecret);

    if (!hasAccessToken) {
      return {
        connected: false,
        hasAccessToken,
        hasWebhookSecret,
        error: 'Segredo MP_ACCESS_TOKEN ainda não configurado no Firebase Secret Manager.',
      };
    }

    try {
      const me = await mp.getConnectedAccountInfo(accessToken);
      return {
        connected: true,
        hasAccessToken,
        hasWebhookSecret,
        accountEmail: me.email || null,
        accountId: me.id || null,
        liveMode: !String(accessToken).startsWith('TEST-'),
      };
    } catch (err) {
      return {
        connected: false,
        hasAccessToken,
        hasWebhookSecret,
        error: err.message || 'Falha ao consultar conta Mercado Pago.',
      };
    }
  },
);

/**
 * Cria assinatura recorrente no cartão (Preapproval) com cobrança todo dia 5.
 * Se o membro entrou a partir do dia 16, o start_date é agendado para o mês seguinte.
 */
exports.createCardSubscription = onCall(
  { region: REGION, cors: true, maxInstances: 10, secrets: [MP_ACCESS_TOKEN] },
  async (request) => {
    const caller = await getCallerProfile(request);
    if (!isPayingRole(caller.data.role)) {
      throw new HttpsError('failed-precondition', 'Conta de Administrador é isenta.');
    }

    const accessToken = MP_ACCESS_TOKEN.value();
    if (!accessToken) {
      throw new HttpsError(
        'failed-precondition',
        'Gateway Mercado Pago ainda não conectado pelo Administrador.',
      );
    }

    const db = admin.firestore();
    const { planId, backUrl } = request.data || {};
    if (!planId) {
      throw new HttpsError('invalid-argument', 'Informe o plano desejado.');
    }

    const [planSnap, settingsSnap, member] = await Promise.all([
      db.collection('plans').doc(planId).get(),
      db.collection('billingSettings').doc('default').get(),
      resolveMemberContext(db, caller.uid),
    ]);

    if (!planSnap.exists || planSnap.data().active !== true) {
      throw new HttpsError('not-found', 'Plano não encontrado ou inativo.');
    }

    const settings = settingsSnap.exists ? settingsSnap.data() : {};
    if (settings.allowRecurringCard === false) {
      throw new HttpsError('failed-precondition', 'Assinatura via cartão desabilitada.');
    }

    const plan = planSnap.data();
    const dueDay = Number(settings.dueDay || BILLING_DUE_DAY);
    const graceDay = Number(settings.graceUntilDay || BILLING_GRACE_UNTIL_DAY);
    const { yyyyMm, day } = getBrasiliaDateParts();

    let startDateIso;
    if (day > graceDay && !member.userData.accessValidUntil) {
      const nextMonth = getNextMonthString(yyyyMm);
      startDateIso = `${getMonthDueDate(nextMonth, dueDay)}T09:00:00.000-03:00`;
    }

    const poloId =
      (member.studentData && member.studentData.poloId) ||
      (Array.isArray(member.userData.poloIds) && member.userData.poloIds[0]) ||
      'matriz';

    const preapproval = await mp.createPreapproval({
      accessToken,
      reason: `${plan.name} — IFPJJ`,
      externalReference: `${caller.uid}__${planSnap.id}`,
      payerEmail: member.userData.email || caller.email,
      amount: Number(plan.amount),
      frequency: Number(plan.frequency || 1),
      frequencyType: 'months',
      billingDay: dueDay,
      startDateIso,
      backUrl: backUrl || 'https://ifpjj-jiujitsu-rede.web.app/minha-mensalidade',
    });

    const subPayload = {
      payerKey: caller.uid,
      payerUid: caller.uid,
      studentId: member.studentRef ? member.studentRef.id : null,
      payerRole: member.userData.role,
      payerName: (member.studentData && member.studentData.fullName) || member.userData.name,
      poloId,
      planId: planSnap.id,
      planNameSnapshot: plan.name,
      amount: Number(plan.amount),
      billingMode: 'mp_recorrente',
      status: 'aguardando_adesao',
      dueDay,
      mpPreapprovalId: preapproval.id,
      mpInitPoint: preapproval.init_point || null,
      mpPayerEmail: member.userData.email || caller.email,
      failedAttempts: 0,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };

    const batch = db.batch();
    batch.set(db.collection('subscriptions').doc(caller.uid), subPayload, { merge: true });
    batch.update(member.userRef, {
      planId: planSnap.id,
      planName: plan.name,
      subscriptionId: caller.uid,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    if (member.studentRef) {
      batch.update(member.studentRef, {
        planId: planSnap.id,
        planName: plan.name,
        subscriptionId: caller.uid,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();

    return {
      preapprovalId: preapproval.id,
      initPoint: preapproval.init_point,
      status: preapproval.status,
    };
  },
);

/**
 * Gera Pix instantâneo no Mercado Pago para o mês de referência informado
 * (reaproveita QR Code ainda válido se já gerado para a mesma fatura e valor).
 */
exports.createPixPayment = onCall(
  { region: REGION, cors: true, maxInstances: 15, secrets: [MP_ACCESS_TOKEN] },
  async (request) => {
    const caller = await getCallerProfile(request);
    if (!isPayingRole(caller.data.role)) {
      throw new HttpsError('failed-precondition', 'Conta de Administrador é isenta.');
    }

    const accessToken = MP_ACCESS_TOKEN.value();
    if (!accessToken) {
      throw new HttpsError(
        'failed-precondition',
        'Gateway Mercado Pago ainda não conectado pelo Administrador.',
      );
    }

    const db = admin.firestore();
    const { planId, referenceMonth } = request.data || {};
    const targetMonth = referenceMonth || getBrasiliaDateParts().yyyyMm;
    if (!/^\d{4}-\d{2}$/.test(targetMonth)) {
      throw new HttpsError('invalid-argument', 'Mês de referência inválido.');
    }

    const [settingsSnap, member] = await Promise.all([
      db.collection('billingSettings').doc('default').get(),
      resolveMemberContext(db, caller.uid),
    ]);

    const settings = settingsSnap.exists ? settingsSnap.data() : {};
    if (settings.allowMonthlyPix === false) {
      throw new HttpsError('failed-precondition', 'Pagamento via Pix desabilitado.');
    }

    const resolvedPlanId = planId || member.userData.planId || settings.defaultPlanId;
    if (!resolvedPlanId) {
      throw new HttpsError('failed-precondition', 'Nenhum plano padrão configurado.');
    }

    const planSnap = await db.collection('plans').doc(resolvedPlanId).get();
    if (!planSnap.exists) {
      throw new HttpsError('not-found', 'Plano não encontrado.');
    }
    const plan = planSnap.data();

    const paymentId = `${caller.uid}_${targetMonth}`;
    const paymentRef = db.collection('payments').doc(paymentId);
    const existingPaySnap = await paymentRef.get();

    if (existingPaySnap.exists) {
      const existing = existingPaySnap.data();
      if (existing.status === 'pago') {
        throw new HttpsError('already-exists', 'Esta mensalidade já está paga!');
      }
      const expDate =
        existing.pixExpiresAt && typeof existing.pixExpiresAt.toDate === 'function'
          ? existing.pixExpiresAt.toDate()
          : null;
      if (
        existing.pixCopyPaste &&
        existing.pixQrCodeBase64 &&
        expDate &&
        expDate.getTime() > Date.now() + 60_000 &&
        Number(existing.amount) === Number(plan.amount)
      ) {
        return {
          paymentId,
          mpPaymentId: existing.mpPaymentId,
          qrCodeBase64: existing.pixQrCodeBase64,
          copyPaste: existing.pixCopyPaste,
          expiresAtIso: expDate.toISOString(),
          status: existing.status,
          reused: true,
        };
      }
    }

    const poloId =
      (member.studentData && member.studentData.poloId) ||
      (Array.isArray(member.userData.poloIds) && member.userData.poloIds[0]) ||
      'matriz';
    const payerName =
      (member.studentData && member.studentData.fullName) || member.userData.name;
    const dueDay = Number(settings.dueDay || BILLING_DUE_DAY);
    const graceDay = Number(settings.graceUntilDay || BILLING_GRACE_UNTIL_DAY);

    const projectId = process.env.GCLOUD_PROJECT || 'ifpjj-jiujitsu-rede';
    const notificationUrl = `https://${REGION}-${projectId}.cloudfunctions.net/mercadoPagoWebhook`;

    const mpPix = await mp.createPixPayment({
      accessToken,
      amount: Number(plan.amount),
      description: `${plan.name} (${targetMonth}) — IFPJJ`,
      externalReference: `${caller.uid}__${targetMonth}__${planSnap.id}`,
      payerEmail: member.userData.email || caller.email,
      payerName,
      notificationUrl,
    });

    const txData = (mpPix.point_of_interaction && mpPix.point_of_interaction.transaction_data) || {};
    const expiresAtIso = mpPix.date_of_expiration || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    await paymentRef.set(
      {
        studentId: member.studentRef ? member.studentRef.id : caller.uid,
        studentUid: caller.uid,
        studentName: payerName,
        payerKey: caller.uid,
        payerUid: caller.uid,
        payerRole: member.userData.role,
        poloId,
        referenceMonth: targetMonth,
        amount: Number(plan.amount),
        dueDate: getMonthDueDate(targetMonth, dueDay),
        graceEndDate: getMonthGraceEndDateString(targetMonth, graceDay),
        paidAt: null,
        status: existingPaySnap.exists ? existingPaySnap.data().status : 'pendente',
        method: 'pix',
        source: 'mercadopago_pix',
        planId: planSnap.id,
        planNameSnapshot: plan.name,
        mpPaymentId: String(mpPix.id),
        mpStatus: mpPix.status || 'pending',
        mpStatusDetail: mpPix.status_detail || null,
        pixQrCodeBase64: txData.qr_code_base64 || null,
        pixCopyPaste: txData.qr_code || null,
        pixExpiresAt: admin.firestore.Timestamp.fromDate(new Date(expiresAtIso)),
        checkoutUrl: txData.ticket_url || null,
        cashSettlementStatus: 'nao_aplicavel',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    return {
      paymentId,
      mpPaymentId: String(mpPix.id),
      qrCodeBase64: txData.qr_code_base64 || '',
      copyPaste: txData.qr_code || '',
      expiresAtIso,
      status: mpPix.status || 'pending',
      reused: false,
    };
  },
);

/**
 * Cancela assinatura recorrente no Mercado Pago (próprio membro, Admin/Dev ou Professor do polo).
 */
exports.cancelMemberSubscription = onCall(
  { region: REGION, cors: true, maxInstances: 10, secrets: [MP_ACCESS_TOKEN] },
  async (request) => {
    const caller = await getCallerProfile(request);
    const { targetUid, reason } = request.data || {};
    const uidToCancel = targetUid || caller.uid;

    const db = admin.firestore();
    const targetSnap = await db.collection('users').doc(uidToCancel).get();
    const targetData = targetSnap.exists ? targetSnap.data() : null;

    if (uidToCancel !== caller.uid && !caller.isAdmin) {
      if (!caller.isProfessor || !targetData) {
        throw new HttpsError('permission-denied', 'Sem permissão para cancelar assinatura.');
      }
      if (targetData.role !== 'aluno' && targetData.role !== 'monitor') {
        throw new HttpsError(
          'permission-denied',
          'Professores só podem cancelar assinaturas de alunos ou monitores do seu polo.',
        );
      }
      const callerPolos = Array.isArray(caller.data.poloIds) ? caller.data.poloIds : [];
      const targetPolos = Array.isArray(targetData.poloIds) ? targetData.poloIds : [];
      const sharesPolo = targetPolos.some((p) => callerPolos.includes(p));
      if (!sharesPolo) {
        throw new HttpsError('permission-denied', 'Membro fora do seu polo.');
      }
    }

    const subRef = db.collection('subscriptions').doc(uidToCancel);
    const subSnap = await subRef.get();
    if (!subSnap.exists) {
      return { cancelled: false, mpCancelled: false };
    }

    const sub = subSnap.data();
    let mpCancelled = false;
    const accessToken = MP_ACCESS_TOKEN.value();
    if (sub.mpPreapprovalId && accessToken) {
      try {
        await mp.cancelPreapproval(accessToken, sub.mpPreapprovalId);
        mpCancelled = true;
      } catch (err) {
        console.warn('Erro ao cancelar assinatura no Mercado Pago:', err.message);
      }
    }

    await subRef.update({
      status: 'cancelada',
      billingMode: 'mp_mensal_pix',
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    await db.collection('auditLogs').add({
      action: 'subscription_cancelled',
      actorUid: caller.uid,
      actorName: caller.data.name,
      actorRole: caller.data.role,
      targetUid: uidToCancel,
      targetName: (targetData && targetData.name) || sub.payerName || null,
      reason: reason || null,
      details: { mpPreapprovalId: sub.mpPreapprovalId || null, mpCancelled },
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return { cancelled: true, mpCancelled };
  },
);

async function applyMercadoPagoPaymentUpdate(db, mpPayment) {
  const mpPaymentId = String(mpPayment.id);
  const extRef = String(mpPayment.external_reference || '');
  const parts = extRef.split('__');
  const payerUidFromRef = parts[0] || null;
  const monthFromRef = parts[1] && /^\d{4}-\d{2}$/.test(parts[1]) ? parts[1] : null;
  const planIdFromRef = parts[2] || null;

  let paymentRef = null;
  let paymentSnap = null;

  const byMpId = await db
    .collection('payments')
    .where('mpPaymentId', '==', mpPaymentId)
    .limit(1)
    .get();

  if (!byMpId.empty) {
    paymentSnap = byMpId.docs[0];
    paymentRef = paymentSnap.ref;
  } else if (payerUidFromRef && monthFromRef) {
    paymentRef = db.collection('payments').doc(`${payerUidFromRef}_${monthFromRef}`);
    paymentSnap = await paymentRef.get();
  } else if (payerUidFromRef) {
    const fallbackMonth = getBrasiliaDateParts().yyyyMm;
    paymentRef = db.collection('payments').doc(`${payerUidFromRef}_${fallbackMonth}`);
    paymentSnap = await paymentRef.get();
  }

  if (!paymentRef) return { handled: false, reason: 'no_reference' };

  const payerUid =
    (paymentSnap && paymentSnap.exists && (paymentSnap.data().payerUid || paymentSnap.data().studentUid)) ||
    payerUidFromRef;
  const referenceMonth =
    (paymentSnap && paymentSnap.exists && paymentSnap.data().referenceMonth) ||
    monthFromRef ||
    getBrasiliaDateParts().yyyyMm;

  const settingsSnap = await db.collection('billingSettings').doc('default').get();
  const graceDay =
    (settingsSnap.exists && Number(settingsSnap.data().graceUntilDay)) || BILLING_GRACE_UNTIL_DAY;

  const mpStatus = String(mpPayment.status || '');
  const { grossAmount, feeAmount, netAmount } = mp.extractFeeAndNetAmount(mpPayment);
  const method =
    mpPayment.payment_method_id === 'pix'
      ? 'pix'
      : mpPayment.payment_method_id === 'account_money'
        ? 'saldo_mp'
        : 'cartao';
  const source = method === 'pix' ? 'mercadopago_pix' : 'mercadopago_recorrente';

  const member = payerUid ? await resolveMemberContext(db, payerUid).catch(() => null) : null;
  const eventKey = `payment_${mpPaymentId}_${mpStatus}`;
  let appliedStatus = null;

  await db.runTransaction(async (tx) => {
    const eventRef = db.collection('webhookEvents').doc(eventKey);
    const eventSnap = await tx.get(eventRef);
    if (eventSnap.exists) return;

    tx.set(eventRef, {
      mpPaymentId,
      mpStatus,
      processedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    if (mpStatus === 'approved') {
      appliedStatus = 'approved';
      const accessDate = computeAccessValidUntilForPaidMonth(referenceMonth, graceDay);
      const accessTs = admin.firestore.Timestamp.fromDate(accessDate);
      const todayStr = getBrasiliaDateParts().yyyyMmDd;

      const basePaymentUpdate = {
        status: 'pago',
        paidAt: todayStr,
        method,
        source,
        mpPaymentId,
        mpStatus,
        mpStatusDetail: mpPayment.status_detail || null,
        mpFeeAmount: feeAmount,
        netAmount,
        amount: grossAmount || (paymentSnap && paymentSnap.exists ? paymentSnap.data().amount : 0),
        confirmedBy: 'webhook_mp',
        cashSettlementStatus: 'nao_aplicavel',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };

      if (paymentSnap && paymentSnap.exists) {
        tx.update(paymentRef, basePaymentUpdate);
      } else if (member) {
        const poloId =
          (member.studentData && member.studentData.poloId) ||
          (Array.isArray(member.userData.poloIds) && member.userData.poloIds[0]) ||
          'matriz';
        tx.set(paymentRef, {
          ...basePaymentUpdate,
          studentId: member.studentRef ? member.studentRef.id : member.uid,
          studentUid: member.uid,
          studentName: (member.studentData && member.studentData.fullName) || member.userData.name,
          payerKey: member.uid,
          payerUid: member.uid,
          payerRole: member.userData.role,
          poloId,
          referenceMonth,
          dueDate: getMonthDueDate(referenceMonth, BILLING_DUE_DAY),
          graceEndDate: getMonthGraceEndDateString(referenceMonth, graceDay),
          planId: planIdFromRef || member.userData.planId || null,
        });
      }

      if (member) {
        const memberUpdates = {
          paymentStatus: 'pago',
          billingMode: method === 'pix' ? 'mp_mensal_pix' : 'mp_recorrente',
          accessValidUntil: accessTs,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        };
        tx.update(member.userRef, memberUpdates);
        if (member.studentRef) {
          tx.update(member.studentRef, memberUpdates);
        }
      }
    } else if (mpStatus === 'refunded' || mpStatus === 'charged_back') {
      appliedStatus = mpStatus;
      if (paymentSnap && paymentSnap.exists) {
        tx.update(paymentRef, {
          status: 'estornado',
          mpPaymentId,
          mpStatus,
          mpStatusDetail: mpPayment.status_detail || null,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
      if (member) {
        const revokeTs = admin.firestore.Timestamp.fromDate(new Date(Date.now() - 1000));
        tx.update(member.userRef, {
          paymentStatus: 'estornado',
          accessValidUntil: revokeTs,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        if (member.studentRef) {
          tx.update(member.studentRef, {
            paymentStatus: 'estornado',
            accessValidUntil: revokeTs,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }
      }
    } else if (paymentSnap && paymentSnap.exists) {
      tx.update(paymentRef, {
        mpPaymentId,
        mpStatus,
        mpStatusDetail: mpPayment.status_detail || null,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
  });

  if (member && appliedStatus === 'approved') {
    try {
      await sendPushToUids(db, {
        uids: [member.uid],
        category: 'payment',
        title: 'Pagamento confirmado!',
        body: `Sua mensalidade de ${formatMonthPtBr(referenceMonth)} foi confirmada. Bom treino no tatame!`,
        url: '/minha-mensalidade',
        tag: `payment-confirmed-${referenceMonth}`,
      });
    } catch (err) {
      console.warn('Falha ao enviar push de confirmação de pagamento:', err.message);
    }
  } else if (member && (appliedStatus === 'refunded' || appliedStatus === 'charged_back')) {
    try {
      await sendPushToUids(db, {
        uids: [member.uid],
        category: 'payment',
        title: 'Mensalidade estornada — acesso suspenso',
        body: `O pagamento de ${formatMonthPtBr(referenceMonth)} foi estornado. Acesse "Minha Mensalidade" para regularizar.`,
        url: '/minha-mensalidade',
        tag: `payment-refunded-${referenceMonth}`,
      });
    } catch (err) {
      console.warn('Falha ao enviar push de estorno:', err.message);
    }
  }

  return { handled: true, mpPaymentId, mpStatus };
}

/**
 * Webhook HTTP oficial do Mercado Pago.
 * Valida HMAC-SHA256 (`x-signature`), consulta o recurso oficial na API do MP e aplica transação idempotente.
 */
exports.mercadoPagoWebhook = onRequest(
  {
    region: REGION,
    maxInstances: 10,
    secrets: [MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET],
  },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).send('Method Not Allowed');
      return;
    }

    const secret = MP_WEBHOOK_SECRET.value();
    const accessToken = MP_ACCESS_TOKEN.value();
    if (!secret || !accessToken) {
      res.status(503).json({ error: 'Mercado Pago secrets not configured' });
      return;
    }

    const dataId =
      (req.body && req.body.data && req.body.data.id) ||
      req.query['data.id'] ||
      req.query.id ||
      '';

    const valid = verifyMercadoPagoSignature({
      xSignatureHeader: req.headers['x-signature'],
      xRequestId: req.headers['x-request-id'],
      dataId,
      secret,
    });

    if (!valid) {
      res.status(401).json({ error: 'Invalid signature' });
      return;
    }

    const eventType = String((req.body && req.body.type) || req.query.topic || '');
    const db = admin.firestore();

    try {
      if (eventType === 'payment' && dataId) {
        const mpPayment = await mp.getPayment(accessToken, dataId);
        const result = await applyMercadoPagoPaymentUpdate(db, mpPayment);
        res.status(200).json({ ok: true, ...result });
        return;
      }

      if (
        (eventType === 'subscription_preapproval' || eventType === 'preapproval') &&
        dataId
      ) {
        const pre = await mp.getPreapproval(accessToken, dataId);
        const payerUid = String(pre.external_reference || '').split('__')[0];
        if (payerUid) {
          const statusMap = {
            authorized: 'ativa',
            paused: 'pausada',
            cancelled: 'cancelada',
            pending: 'aguardando_adesao',
          };
          await db
            .collection('subscriptions')
            .doc(payerUid)
            .set(
              {
                status: statusMap[pre.status] || 'aguardando_adesao',
                mpPreapprovalId: pre.id,
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              },
              { merge: true },
            );
        }
        res.status(200).json({ ok: true, preapprovalStatus: pre.status });
        return;
      }

      res.status(200).json({ ok: true, ignored: true, eventType });
    } catch (err) {
      console.error('Erro no webhook Mercado Pago:', err);
      res.status(500).json({ error: 'Webhook processing error' });
    }
  },
);

/**
 * CRON diário às 00:05 BRT:
 * - No dia 1º: arquiva mensalidades anteriores em aberto como `dispensado_inativo`
 *   e gera as faturas do novo mês para todos os pagantes ativos (exceto entradas dia 16+).
 * - A partir do dia 6: marca faturas `pendente` vencidas como `atrasado`.
 */
exports.dailyBillingCron = onSchedule(
  {
    schedule: '5 0 * * *',
    timeZone: 'America/Sao_Paulo',
    region: REGION,
    maxInstances: 1,
  },
  async () => {
    const db = admin.firestore();
    const { yyyyMm, yyyyMmDd, day } = getBrasiliaDateParts();
    const settingsSnap = await db.collection('billingSettings').doc('default').get();
    const settings = settingsSnap.exists ? settingsSnap.data() : {};
    const dueDay = Number(settings.dueDay || BILLING_DUE_DAY);
    const graceDay = Number(settings.graceUntilDay || BILLING_GRACE_UNTIL_DAY);

    if (day === 1) {
      // 1. Arquivar faturas de meses anteriores em aberto (membro parado não acumula dívida)
      const staleSnap = await db
        .collection('payments')
        .where('status', 'in', ['pendente', 'atrasado'])
        .get();

      const staleDocs = staleSnap.docs.filter((d) => (d.data().referenceMonth || '') < yyyyMm);
      for (let i = 0; i < staleDocs.length; i += 350) {
        const batch = db.batch();
        for (const docSnap of staleDocs.slice(i, i + 350)) {
          batch.update(docSnap.ref, {
            status: 'dispensado_inativo',
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }
        await batch.commit();
      }

      // 2. Gerar faturas do mês atual para todos os pagantes ativos
      const [plansSnap, usersSnap, studentsSnap, monthPaysSnap] = await Promise.all([
        db.collection('plans').get(),
        db.collection('users').where('active', '==', true).get(),
        db.collection('students').where('status', '==', 'ativo').get(),
        db.collection('payments').where('referenceMonth', '==', yyyyMm).get(),
      ]);

      const plans = plansSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const defaultPlan = plans.find((p) => p.isDefault) || plans[0];
      if (defaultPlan) {
        const planMap = new Map(plans.map((p) => [p.id, p]));
        const existingIds = new Set(monthPaysSnap.docs.map((d) => d.id));
        const studentByUid = new Map();
        for (const sDoc of studentsSnap.docs) {
          const s = sDoc.data();
          if (s.uid) studentByUid.set(s.uid, { id: sDoc.id, ...s });
          studentByUid.set(sDoc.id, { id: sDoc.id, ...s });
        }

        let batch = db.batch();
        let ops = 0;
        const commitIfNeeded = async () => {
          if (ops >= 350) {
            await batch.commit();
            batch = db.batch();
            ops = 0;
          }
        };

        for (const uDoc of usersSnap.docs) {
          const u = uDoc.data();
          if (!isPayingRole(u.role) || u.billingExempt === true) continue;
          const payId = `${uDoc.id}_${yyyyMm}`;
          if (existingIds.has(payId)) continue;

          const linked = studentByUid.get(uDoc.id);
          const chosenPlan = (u.planId && planMap.get(u.planId)) || defaultPlan;
          const poloId = (linked && linked.poloId) || (u.poloIds && u.poloIds[0]) || 'matriz';

          batch.set(db.collection('payments').doc(payId), {
            studentId: linked ? linked.id : uDoc.id,
            studentUid: uDoc.id,
            studentName: (linked && linked.fullName) || u.name,
            payerKey: uDoc.id,
            payerUid: uDoc.id,
            payerRole: u.role,
            poloId,
            referenceMonth: yyyyMm,
            amount: Number(chosenPlan.amount),
            dueDate: getMonthDueDate(yyyyMm, dueDay),
            graceEndDate: getMonthGraceEndDateString(yyyyMm, graceDay),
            paidAt: null,
            status: 'pendente',
            method: null,
            source: 'mercadopago_pix',
            planId: chosenPlan.id,
            planNameSnapshot: chosenPlan.name,
            cashSettlementStatus: 'nao_aplicavel',
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
          batch.update(uDoc.ref, {
            paymentStatus: 'pendente',
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
          if (linked) {
            batch.update(db.collection('students').doc(linked.id), {
              paymentStatus: 'pendente',
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          }
          ops += 3;
          await commitIfNeeded();
        }
        if (ops > 0) await batch.commit();
      }
    }

    // Marcar pendentes vencidas como atrasado
    const pendingSnap = await db
      .collection('payments')
      .where('referenceMonth', '==', yyyyMm)
      .where('status', '==', 'pendente')
      .get();

    const overdueDocs = pendingSnap.docs.filter((d) => (d.data().dueDate || '') < yyyyMmDd);
    for (let i = 0; i < overdueDocs.length; i += 100) {
      const batch = db.batch();
      for (const pDoc of overdueDocs.slice(i, i + 100)) {
        const p = pDoc.data();
        batch.update(pDoc.ref, {
          status: 'atrasado',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        if (p.payerUid) {
          const uSnap = await db.collection('users').doc(p.payerUid).get();
          if (uSnap.exists) {
            batch.update(uSnap.ref, {
              paymentStatus: 'atrasado',
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          }
        }
        if (p.studentId) {
          const sSnap = await db.collection('students').doc(p.studentId).get();
          if (sSnap.exists) {
            batch.update(sSnap.ref, {
              paymentStatus: 'atrasado',
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            });
          }
        }
      }
      await batch.commit();
    }
  },
);

/**
 * CRON de backup a cada 6h para reconciliar pagamentos Pix/Cartão pendentes no Mercado Pago
 * caso algum webhook tenha sido perdido por instabilidade de rede.
 */
exports.reconcilePendingPaymentsCron = onSchedule(
  {
    schedule: '0 */6 * * *',
    timeZone: 'America/Sao_Paulo',
    region: REGION,
    maxInstances: 1,
    secrets: [MP_ACCESS_TOKEN],
  },
  async () => {
    const accessToken = MP_ACCESS_TOKEN.value();
    if (!accessToken) return;

    const db = admin.firestore();
    const { yyyyMm } = getBrasiliaDateParts();
    const snap = await db
      .collection('payments')
      .where('referenceMonth', '==', yyyyMm)
      .where('status', 'in', ['pendente', 'atrasado'])
      .get();

    for (const docSnap of snap.docs) {
      const data = docSnap.data();
      if (!data.mpPaymentId) continue;
      try {
        const mpPayment = await mp.getPayment(accessToken, data.mpPaymentId);
        if (mpPayment && mpPayment.status && mpPayment.status !== data.mpStatus) {
          await applyMercadoPagoPaymentUpdate(db, mpPayment);
        }
      } catch (err) {
        console.warn(`Reconciliação falhou para ${docSnap.id}:`, err.message);
      }
    }
  },
);

/**
 * CRON diário às 09:00 BRT para notificações push de pagamento e bloqueio:
 * - Dia do vencimento (dia 5): lembrete de pagamento
 * - Início da carência (dia 6): mensalidade em aberto
 * - Pré-bloqueio (dia 13 e dia 15): alerta antes de bloquear
 * - Bloqueio (dia 16): aviso de acesso bloqueado (ou mensalidade em atraso)
 */
exports.paymentNotificationsCron = onSchedule(
  {
    schedule: '0 9 * * *',
    timeZone: 'America/Sao_Paulo',
    region: REGION,
    maxInstances: 1,
  },
  async () => {
    const db = admin.firestore();
    const now = new Date();
    const { day, yyyyMm, yyyyMmDd } = getBrasiliaDateTimeParts(now);

    const settingsSnap = await db.collection('billingSettings').doc('default').get();
    const settings = settingsSnap.exists ? settingsSnap.data() : {};
    const dueDay = Number(settings.dueDay || BILLING_DUE_DAY);
    const graceDay = Number(settings.graceUntilDay || BILLING_GRACE_UNTIL_DAY);

    const stage = getPaymentNotificationStage(day, dueDay, graceDay);
    if (!stage) return;

    const [usersSnap, studentsSnap, paymentsSnap] = await Promise.all([
      db.collection('users').where('active', '==', true).get(),
      db.collection('students').get(),
      db.collection('payments').where('referenceMonth', '==', yyyyMm).get(),
    ]);

    const studentByUid = new Map();
    for (const sDoc of studentsSnap.docs) {
      const sData = { id: sDoc.id, ...sDoc.data() };
      studentByUid.set(sDoc.id, sData);
      if (sData.uid) {
        studentByUid.set(sData.uid, sData);
      }
    }

    const paymentByUid = new Map();
    for (const pDoc of paymentsSnap.docs) {
      const pData = pDoc.data();
      if (pData.payerUid) paymentByUid.set(pData.payerUid, pData);
      if (pData.studentUid && !paymentByUid.has(pData.studentUid)) {
        paymentByUid.set(pData.studentUid, pData);
      }
      if (pData.studentId && !paymentByUid.has(pData.studentId)) {
        paymentByUid.set(pData.studentId, pData);
      }
    }

    for (const uDoc of usersSnap.docs) {
      const uid = uDoc.id;
      const user = uDoc.data();
      const student = studentByUid.get(uid) || null;
      const payment = paymentByUid.get(uid) || null;

      const notification = evaluatePaymentNotificationForMember({
        uid,
        user,
        student,
        payment,
        settings,
        now,
      });

      if (!notification) continue;

      const claimed = await claimNotificationLog(db, notification.dedupeKey, {
        type: 'payment',
        uid,
        stage: notification.stage,
        referenceMonth: yyyyMm,
        date: yyyyMmDd,
      });
      if (!claimed) continue;

      try {
        await sendPushToUids(db, {
          uids: [uid],
          category: 'payment',
          title: notification.title,
          body: notification.body,
          url: notification.url,
          tag: notification.tag,
        });
      } catch (err) {
        console.warn(`Falha ao enviar push financeiro para ${uid}:`, err.message);
      }
    }
  },
);

/**
 * CRON a cada 5 minutos para avisar alunos cadastrados no polo nos horários de treino:
 * - 30 minutos antes do início da aula (abertura da janela de check-in)
 * - No início da aula (apenas para quem ainda não fez check-in no dia)
 */
exports.classScheduleNotificationsCron = onSchedule(
  {
    schedule: '*/5 * * * *',
    timeZone: 'America/Sao_Paulo',
    region: REGION,
    maxInstances: 1,
  },
  async () => {
    const db = admin.firestore();
    const now = new Date();
    const { dayOfWeek, yyyyMmDd } = getBrasiliaDateTimeParts(now);

    const schedulesSnap = await db
      .collection('classSchedules')
      .where('active', '==', true)
      .where('daysOfWeek', 'array-contains', dayOfWeek)
      .get();

    if (schedulesSnap.empty) return;

    const schedules = schedulesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const reminders = evaluateScheduleRemindersDue({
      schedules,
      now,
      leadMinutes: 30,
      windowMinutes: 10,
    });

    if (reminders.length === 0) return;

    const poloNameCache = new Map();
    const activeStudentsCache = new Map();
    const checkedInCache = new Map();

    for (const reminder of reminders) {
      const { schedule, stage, dedupeKey } = reminder;
      const poloId = schedule.poloId;
      if (!poloId) continue;

      const claimed = await claimNotificationLog(db, dedupeKey, {
        type: 'schedule',
        scheduleId: schedule.id,
        poloId,
        stage,
        date: yyyyMmDd,
      });
      if (!claimed) continue;

      if (!poloNameCache.has(poloId)) {
        const poloSnap = await db.collection('polos').doc(poloId).get();
        poloNameCache.set(poloId, poloSnap.exists ? String(poloSnap.data().name || '') : '');
      }
      const poloName = poloNameCache.get(poloId) || '';

      if (!activeStudentsCache.has(poloId)) {
        const studentsSnap = await db
          .collection('students')
          .where('poloId', '==', poloId)
          .where('status', '==', 'ativo')
          .get();
        activeStudentsCache.set(poloId, studentsSnap.docs);
      }
      const studentDocs = activeStudentsCache.get(poloId) || [];
      if (studentDocs.length === 0) continue;

      let checkedInUids = null;
      if (stage === 'at_start') {
        if (!checkedInCache.has(poloId)) {
          const attSnap = await db
            .collection('attendances')
            .where('poloId', '==', poloId)
            .where('date', '==', yyyyMmDd)
            .get();
          const set = new Set();
          for (const aDoc of attSnap.docs) {
            const a = aDoc.data();
            if (a.studentUid) set.add(a.studentUid);
            if (a.studentId) set.add(a.studentId);
          }
          checkedInCache.set(poloId, set);
        }
        checkedInUids = checkedInCache.get(poloId);
      }

      const targetUids = [];
      for (const sDoc of studentDocs) {
        const s = sDoc.data();
        const uid = s.uid || sDoc.id;
        if (!uid) continue;
        if (checkedInUids && (checkedInUids.has(uid) || checkedInUids.has(sDoc.id))) {
          continue;
        }
        targetUids.push(uid);
      }

      if (targetUids.length === 0) continue;

      const content = buildScheduleNotificationContent({
        schedule,
        poloName,
        stage,
      });

      try {
        await sendPushToUids(db, {
          uids: targetUids,
          category: 'schedule',
          title: content.title,
          body: content.body,
          url: content.url,
          tag: content.tag,
        });
      } catch (err) {
        console.warn(
          `Falha ao enviar push de horário (${schedule.id} / ${stage}):`,
          err.message,
        );
      }
    }
  },
);

/**
 * Envia uma notificação push de teste para os dispositivos habilitados do usuário autenticado.
 */
exports.sendTestPushNotification = onCall(
  { region: REGION, cors: true, maxInstances: 5 },
  async (request) => {
    const caller = await getCallerProfile(request);
    const db = admin.firestore();
    const result = await sendPushToUids(db, {
      uids: [caller.uid],
      category: 'test',
      title: 'Notificações IFPJJ ativas!',
      body: 'Você receberá avisos de mensalidade, bloqueio e horários de treino do seu polo.',
      url: '/perfil',
      tag: `ifpjj-test-${Date.now()}`,
    });

    return {
      sentCount: result.sentCount,
      tokenCount: result.tokenCount,
    };
  },
);
