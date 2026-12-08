const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onDocumentUpdated } = require('firebase-functions/v2/firestore');
const admin = require('firebase-admin');

const {
  BILLING_DUE_DAY,
  BILLING_GRACE_UNTIL_DAY,
  getBrasiliaDateParts,
  getMonthDueDate,
  getMonthGraceEndDateString,
  isPayingRole,
} = require('./lib/billing');
const {
  INVALID_FCM_TOKEN_CODES,
  buildCancelledScheduleNotificationContent,
  buildDailyClassDayNotificationContent,
  buildScheduleNotificationContent,
  evaluatePaymentNotificationForMember,
  evaluateScheduleRemindersDue,
  getBrasiliaDateTimeParts,
  getPaymentNotificationStage,
} = require('./lib/notifications');

admin.initializeApp();

const DEVELOPER_EMAIL = 'andrew.g.h.agh@gmail.com';
const REGION = 'southamerica-east1';
const STORAGE_BUCKET_NAME =
  process.env.STORAGE_BUCKET || 'ifpjj-jiujitsu-rede.firebasestorage.app';
const MURAL_NOTICE_TTL_HOURS = 72;
const MURAL_NOTICE_TTL_MS = MURAL_NOTICE_TTL_HOURS * 60 * 60 * 1000;

function sanitizeStorageImageUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const clean = rawUrl.trim();
  if (!clean || clean.length > 1024) return null;
  return /^https:\/\/firebasestorage\.googleapis\.com\//.test(clean) ? clean : null;
}

function sanitizeStorageImagePath(rawPath) {
  if (typeof rawPath !== 'string') return null;
  const clean = rawPath.trim();
  if (!clean || clean.length > 256 || clean.includes('..')) return null;
  return /^(mural|events)\/[a-zA-Z0-9_./-]+$/.test(clean) ? clean : null;
}

function diffCalendarDays(fromYyyyMmDd, toYyyyMmDd) {
  const mFrom = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fromYyyyMmDd || ''));
  const mTo = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(toYyyyMmDd || ''));
  if (!mFrom || !mTo) return null;
  const fromMs = Date.UTC(Number(mFrom[1]), Number(mFrom[2]) - 1, Number(mFrom[3]), 12);
  const toMs = Date.UTC(Number(mTo[1]), Number(mTo[2]) - 1, Number(mTo[3]), 12);
  return Math.round((toMs - fromMs) / 86400000);
}

function formatYyyyMmDdToBr(yyyyMmDd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(yyyyMmDd || ''));
  if (!m) return String(yyyyMmDd || '');
  return `${m[3]}/${m[2]}/${m[1]}`;
}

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

/**
 * Registra uma notificação na coleção `muralNotices` para aparecer no Mural de Avisos
 * e no pop-up de entrada do app de todos os destinatários.
 */
async function saveMuralNotice(
  db,
  {
    title,
    body,
    category,
    scope,
    poloId = null,
    poloName = null,
    targetUid = null,
    targetUids = [],
    imageUrl = null,
    imagePath = null,
    url = '/',
    authorName = 'Sistema IFPJJ',
    authorUid = null,
  },
) {
  const uniqueTargetUids = [...new Set((targetUids || []).filter(Boolean))];
  const expiresAt = admin.firestore.Timestamp.fromMillis(
    Date.now() + MURAL_NOTICE_TTL_MS,
  );
  await db.collection('muralNotices').add({
    title: String(title || '').trim(),
    body: String(body || '').trim(),
    category: String(category || 'announcement'),
    scope: String(scope || 'all'),
    poloId: poloId || null,
    poloName: poloName || null,
    targetUid: targetUid || null,
    targetUids: uniqueTargetUids,
    imageUrl: sanitizeStorageImageUrl(imageUrl),
    imagePath: sanitizeStorageImagePath(imagePath),
    url: String(url || '/'),
    authorName: String(authorName || 'Sistema IFPJJ'),
    authorUid: authorUid || null,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    expiresAt,
  });
}

/**
 * CRON a cada 6 horas: remove fisicamente do Firestore avisos do mural com mais de 72h
 * (e suas imagens próprias em `mural/` no Storage), reduzindo acúmulo e tráfego.
 */
exports.cleanupExpiredMuralNoticesCron = onSchedule(
  {
    schedule: '0 */6 * * *',
    timeZone: 'America/Sao_Paulo',
    region: REGION,
    maxInstances: 1,
  },
  async () => {
    const db = admin.firestore();
    const cutoffTs = admin.firestore.Timestamp.fromMillis(
      Date.now() - MURAL_NOTICE_TTL_MS,
    );
    const expiredSnap = await db
      .collection('muralNotices')
      .where('createdAt', '<', cutoffTs)
      .limit(500)
      .get();

    if (expiredSnap.empty) return;

    const bucket = admin.storage().bucket(STORAGE_BUCKET_NAME);
    const muralImagePaths = [];
    for (const docSnap of expiredSnap.docs) {
      const data = docSnap.data() || {};
      const cleanPath = sanitizeStorageImagePath(data.imagePath);
      if (cleanPath && cleanPath.startsWith('mural/')) {
        muralImagePaths.push(cleanPath);
      }
    }

    if (muralImagePaths.length > 0) {
      await Promise.all(
        [...new Set(muralImagePaths)].map((p) =>
          bucket.file(p).delete({ ignoreNotFound: true }).catch(() => {}),
        ),
      );
    }

    for (let i = 0; i < expiredSnap.docs.length; i += 400) {
      const batch = db.batch();
      for (const docSnap of expiredSnap.docs.slice(i, i + 400)) {
        batch.delete(docSnap.ref);
      }
      await batch.commit();
    }
  },
);

/**
 * Tenta registrar uma chave idempotente em notificationLogs/{logId} via create().
 * Retorna false se já existir (evita disparos duplicados).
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
async function sendPushToUids(
  db,
  {
    uids,
    category,
    title,
    body,
    imageUrl = null,
    url = '/',
    tag = 'ifpjj',
    highPriority = false,
  },
) {
  const cleanImageUrl = sanitizeStorageImageUrl(imageUrl);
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

  const urgent = highPriority || category === 'payment' || category === 'announcement';
  let sentCount = 0;
  let failedCount = 0;
  const invalidRefs = [];
  const messaging = admin.messaging();

  for (let i = 0; i < dedupedDocs.length; i += 500) {
    const batchDocs = dedupedDocs.slice(i, i + 500);
    const tokens = batchDocs.map((d) => d.token);
    const response = await messaging.sendEachForMulticast({
      tokens,
      notification: {
        title,
        body,
        ...(cleanImageUrl ? { imageUrl: cleanImageUrl } : {}),
      },
      data: {
        title: String(title),
        body: String(body),
        url: String(url),
        category: String(category),
        tag: String(tag),
        ...(cleanImageUrl ? { imageUrl: cleanImageUrl } : {}),
      },
      webpush: {
        headers: {
          Urgency: urgent ? 'high' : 'normal',
          TTL: '3600',
        },
        notification: {
          title,
          body,
          icon: '/icons/icon-192x192.png',
          badge: '/icons/icon-192x192.png',
          ...(cleanImageUrl ? { image: cleanImageUrl } : {}),
          tag,
          renotify: true,
          requireInteraction: urgent,
          data: {
            url,
            category,
            ...(cleanImageUrl ? { imageUrl: cleanImageUrl } : {}),
          },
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
 * Exclui permanentemente um usuário (e todos os seus registros) do Cloud Firestore
 * e do Firebase Authentication — buscando por UID, studentId e e-mail para liberar
 * inclusive o e-mail para um eventual novo cadastro sem deixar conta em standby.
 */
exports.deleteUserPermanently = onCall(
  { region: REGION, cors: true, maxInstances: 10 },
  async (request) => {
    const callerInfo = await getCallerProfile(request);
    const { targetUid, studentId, email } = request.data || {};
    const rawEmail = typeof email === 'string' ? email.trim() : '';
    const normalizedEmail = rawEmail.toLowerCase();

    if (!targetUid && !studentId && !normalizedEmail) {
      throw new HttpsError('invalid-argument', 'Informe targetUid, studentId ou email.');
    }

    if (!callerInfo.isDeveloper && !callerInfo.isAdmin && !callerInfo.isProfessor) {
      throw new HttpsError('permission-denied', 'Sem permissão para excluir usuários.');
    }

    const db = admin.firestore();
    const caller = callerInfo.data;

    const studentDocsMap = new Map();
    const userDocsMap = new Map();
    const uidSet = new Set();
    const emailSet = new Set();

    const trackStudentDoc = (snap) => {
      if (!snap || !snap.exists) return;
      studentDocsMap.set(snap.id, snap);
      const data = snap.data() || {};
      if (data.uid) uidSet.add(String(data.uid));
      const em = String(data.email || '').trim().toLowerCase();
      if (em) emailSet.add(em);
    };

    const trackUserDoc = (snap) => {
      if (!snap || !snap.exists) return;
      userDocsMap.set(snap.id, snap);
      uidSet.add(snap.id);
      const data = snap.data() || {};
      const em = String(data.email || '').trim().toLowerCase();
      if (em) emailSet.add(em);
    };

    if (normalizedEmail) {
      emailSet.add(normalizedEmail);
    }

    if (studentId) {
      const sSnap = await db.collection('students').doc(String(studentId)).get();
      trackStudentDoc(sSnap);
      const uByStudentId = await db.collection('users').doc(String(studentId)).get();
      trackUserDoc(uByStudentId);
    }

    if (targetUid) {
      const cleanUid = String(targetUid);
      uidSet.add(cleanUid);
      const [uSnap, sByDocSnap, sByUidSnap] = await Promise.all([
        db.collection('users').doc(cleanUid).get(),
        db.collection('students').doc(cleanUid).get(),
        db.collection('students').where('uid', '==', cleanUid).get(),
      ]);
      trackUserDoc(uSnap);
      trackStudentDoc(sByDocSnap);
      sByUidSnap.docs.forEach(trackStudentDoc);
    }

    // Busca em Firestore e no Firebase Auth por qualquer e-mail associado (mesmo em pré-cadastro ou conta separada)
    const authUidsToDelete = new Set();
    const inspectedEmails = new Set();
    const emailQueue = Array.from(emailSet);

    while (emailQueue.length > 0) {
      const em = emailQueue.shift();
      if (!em || inspectedEmails.has(em)) continue;
      inspectedEmails.add(em);

      const [usersByEmail, studentsByEmail] = await Promise.all([
        db.collection('users').where('email', '==', em).get(),
        db.collection('students').where('email', '==', em).get(),
      ]);

      usersByEmail.docs.forEach((d) => {
        const beforeCount = emailSet.size;
        trackUserDoc(d);
        if (emailSet.size > beforeCount) {
          for (const candidate of emailSet) {
            if (!inspectedEmails.has(candidate)) emailQueue.push(candidate);
          }
        }
      });

      studentsByEmail.docs.forEach((d) => {
        const beforeCount = emailSet.size;
        trackStudentDoc(d);
        if (emailSet.size > beforeCount) {
          for (const candidate of emailSet) {
            if (!inspectedEmails.has(candidate)) emailQueue.push(candidate);
          }
        }
      });

      try {
        const authRecord = await admin.auth().getUserByEmail(em);
        if (authRecord && authRecord.uid) {
          authUidsToDelete.add(authRecord.uid);
          uidSet.add(authRecord.uid);
        }
      } catch (err) {
        if (!err || err.code !== 'auth/user-not-found') {
          throw new HttpsError(
            'internal',
            'Erro ao localizar e-mail da conta no Firebase Auth.',
          );
        }
      }
    }

    // Garante que qualquer UID encontrado pelo Auth também carregue eventuais docs vinculados em users/students
    for (const uid of Array.from(uidSet)) {
      if (!userDocsMap.has(uid)) {
        const uSnap = await db.collection('users').doc(uid).get();
        trackUserDoc(uSnap);
      }
      if (!studentDocsMap.has(uid)) {
        const sSnap = await db.collection('students').doc(uid).get();
        trackStudentDoc(sSnap);
      }
      const sByUidSnap = await db.collection('students').where('uid', '==', uid).get();
      sByUidSnap.docs.forEach(trackStudentDoc);

      if (!authUidsToDelete.has(uid)) {
        try {
          const authRecord = await admin.auth().getUser(uid);
          if (authRecord && authRecord.uid) {
            authUidsToDelete.add(authRecord.uid);
          }
        } catch (err) {
          if (!err || err.code !== 'auth/user-not-found') {
            throw new HttpsError('internal', 'Erro ao verificar usuário no Firebase Auth.');
          }
        }
      }
    }

    // Verificações de hierarquia e permissão antes de qualquer exclusão
    for (const uSnap of userDocsMap.values()) {
      const targetUser = uSnap.data() || {};
      if (
        targetUser.role === 'developer' ||
        String(targetUser.email || '').trim().toLowerCase() === DEVELOPER_EMAIL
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

    for (const em of inspectedEmails) {
      if (em === DEVELOPER_EMAIL) {
        throw new HttpsError('permission-denied', 'O desenvolvedor não pode ser excluído.');
      }
    }

    if (callerInfo.isProfessor) {
      const profPolos = Array.isArray(caller.poloIds) ? caller.poloIds : [];
      for (const sSnap of studentDocsMap.values()) {
        const sData = sSnap.data() || {};
        if (sData.memberRole && sData.memberRole !== 'aluno') {
          throw new HttpsError(
            'permission-denied',
            'Professores só podem excluir alunos.',
          );
        }
        const sPoloId = sData.poloId || '';
        if (sPoloId !== '' && !profPolos.includes(sPoloId)) {
          throw new HttpsError(
            'permission-denied',
            'Você só pode excluir alunos do seu polo ou sem polo.',
          );
        }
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

    const poloStudentDecrements = new Map();

    for (const [sId, sSnap] of studentDocsMap.entries()) {
      const sData = sSnap.data() || {};
      const [beltSnap, attSnap, reqSnap, paySnap] = await Promise.all([
        db.collection('students').doc(sId).collection('beltHistory').get(),
        db.collection('attendances').where('studentId', '==', sId).get(),
        db.collection('checkInRequests').where('studentId', '==', sId).get(),
        db.collection('payments').where('studentId', '==', sId).get(),
      ]);
      beltSnap.docs.forEach((d) => pushRef(d.ref));
      attSnap.docs.forEach((d) => pushRef(d.ref));
      reqSnap.docs.forEach((d) => pushRef(d.ref));
      paySnap.docs.forEach((d) => pushRef(d.ref));
      pushRef(sSnap.ref);

      const isStaffOnlyMember = ['professor', 'admin', 'developer'].includes(sData.memberRole);
      if (sData.status === 'ativo' && !isStaffOnlyMember && sData.poloId) {
        poloStudentDecrements.set(
          sData.poloId,
          (poloStudentDecrements.get(sData.poloId) || 0) + 1,
        );
      }
    }

    for (const [poloId, decrementBy] of poloStudentDecrements.entries()) {
      const poloRef = db.collection('polos').doc(poloId);
      const poloSnap = await poloRef.get();
      if (poloSnap.exists) {
        const currentCount = Number(poloSnap.data().activeStudentsCount || 0);
        await poloRef.update({
          activeStudentsCount: Math.max(0, currentCount - decrementBy),
        });
      }
    }

    for (const uid of uidSet) {
      const [
        attByUid,
        reqByUid,
        payByStudentUid,
        payByPayer,
        pushTokensSnap,
        muralUserNotices,
        subDoc,
      ] = await Promise.all([
        db.collection('attendances').where('studentId', '==', uid).get(),
        db.collection('checkInRequests').where('studentId', '==', uid).get(),
        db.collection('payments').where('studentId', '==', uid).get(),
        db.collection('payments').where('payerUid', '==', uid).get(),
        db.collection('pushTokens').where('uid', '==', uid).get(),
        db.collection('muralNotices').where('targetUid', '==', uid).get(),
        db.collection('subscriptions').doc(uid).get(),
      ]);

      attByUid.docs.forEach((d) => pushRef(d.ref));
      reqByUid.docs.forEach((d) => pushRef(d.ref));
      payByStudentUid.docs.forEach((d) => pushRef(d.ref));
      payByPayer.docs.forEach((d) => pushRef(d.ref));
      pushTokensSnap.docs.forEach((d) => pushRef(d.ref));
      muralUserNotices.docs.forEach((d) => pushRef(d.ref));
      if (subDoc.exists) pushRef(subDoc.ref);

      const uSnap = userDocsMap.get(uid);
      if (uSnap && uSnap.exists) {
        const targetUser = uSnap.data() || {};
        if (Array.isArray(targetUser.poloIds) && targetUser.poloIds.length > 0) {
          for (const poloId of targetUser.poloIds) {
            const poloRef = db.collection('polos').doc(poloId);
            const poloSnap = await poloRef.get();
            if (!poloSnap.exists) continue;
            const pData = poloSnap.data() || {};
            const summaries = Array.isArray(pData.professorSummaries)
              ? pData.professorSummaries.filter((s) => s.uid !== uid)
              : [];
            await poloRef.update({
              professorIds: admin.firestore.FieldValue.arrayRemove(uid),
              monitorIds: admin.firestore.FieldValue.arrayRemove(uid),
              professorSummaries: summaries,
            });
          }
        }
        pushRef(uSnap.ref);
      }
    }

    for (let i = 0; i < refsToDelete.length; i += 400) {
      const chunk = refsToDelete.slice(i, i + 400);
      const batch = db.batch();
      for (const ref of chunk) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    for (const authUid of authUidsToDelete) {
      try {
        await admin
          .storage()
          .bucket(STORAGE_BUCKET_NAME)
          .file(`avatars/${authUid}/profile.jpg`)
          .delete({ ignoreNotFound: true });
      } catch {
        // Ignora caso o arquivo ou bucket ainda não exista
      }
      try {
        await admin.auth().revokeRefreshTokens(authUid).catch(() => {});
        await admin.auth().deleteUser(authUid);
      } catch (err) {
        if (!err || err.code !== 'auth/user-not-found') {
          throw new HttpsError(
            'internal',
            'Erro ao excluir conta e e-mail do Firebase Auth.',
          );
        }
      }
    }

    return { deleted: true, authDeleted: true };
  },
);

/**
 * CRON diário às 00:05 BRT:
 * - No dia 1º: arquiva mensalidades anteriores em aberto como `dispensado_inativo`
 *   e gera as faturas do novo mês para pagantes ativos, respeitando polos isentos e valores por polo.
 * - A partir do dia seguinte ao vencimento: marca faturas `pendente` como `atrasado`.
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

    if (day === 1) {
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

      const [plansSnap, polosSnap, usersSnap, studentsSnap, monthPaysSnap] = await Promise.all([
        db.collection('plans').get(),
        db.collection('polos').get(),
        db.collection('users').where('active', '==', true).get(),
        db.collection('students').where('status', '==', 'ativo').get(),
        db.collection('payments').where('referenceMonth', '==', yyyyMm).get(),
      ]);

      const plans = plansSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const poloById = new Map(polosSnap.docs.map((d) => [d.id, d.data()]));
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
          if (linked && linked.billingExempt === true) continue;

          const poloId = (linked && linked.poloId) || (u.poloIds && u.poloIds[0]) || 'matriz';
          const polo = poloById.get(poloId);
          if (polo && polo.isBillingExempt === true) continue;

          const chosenPlan = (u.planId && planMap.get(u.planId)) || defaultPlan;
          const amount =
            polo && Number(polo.monthlyFee) > 0
              ? Number(polo.monthlyFee)
              : Number(chosenPlan.amount);

          batch.set(db.collection('payments').doc(payId), {
            studentId: linked ? linked.id : uDoc.id,
            studentUid: uDoc.id,
            studentName: (linked && linked.fullName) || u.name,
            payerKey: uDoc.id,
            payerUid: uDoc.id,
            payerRole: u.role,
            poloId,
            referenceMonth: yyyyMm,
            amount,
            dueDate: getMonthDueDate(yyyyMm, dueDay),
            graceEndDate: getMonthGraceEndDateString(yyyyMm, BILLING_GRACE_UNTIL_DAY),
            paidAt: null,
            status: 'pendente',
            method: null,
            source: 'manual',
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
 * CRON diário às 09:00 BRT para lembrete de pagamento (vencimento no dia e no dia seguinte, sem bloqueio).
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

    const stage = getPaymentNotificationStage(day, dueDay);
    if (!stage) return;

    const [usersSnap, studentsSnap, paymentsSnap, polosSnap] = await Promise.all([
      db.collection('users').where('active', '==', true).get(),
      db.collection('students').get(),
      db.collection('payments').where('referenceMonth', '==', yyyyMm).get(),
      db.collection('polos').get(),
    ]);

    const poloById = new Map(polosSnap.docs.map((d) => [d.id, d.data()]));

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
      const poloId =
        (student && student.poloId) || (Array.isArray(user.poloIds) && user.poloIds[0]) || '';
      const polo = poloId ? poloById.get(poloId) || null : null;

      const notification = evaluatePaymentNotificationForMember({
        uid,
        user,
        student,
        payment,
        polo,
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
        await Promise.all([
          saveMuralNotice(db, {
            title: notification.title,
            body: notification.body,
            category: 'payment',
            scope: 'user',
            poloId: poloId || null,
            poloName: polo && polo.name ? String(polo.name) : null,
            targetUid: uid,
            targetUids: [uid],
            url: notification.url,
            authorName: 'Financeiro IFPJJ',
          }),
          sendPushToUids(db, {
            uids: [uid],
            category: 'payment',
            title: notification.title,
            body: notification.body,
            url: notification.url,
            tag: notification.tag,
          }),
        ]);
      } catch (err) {
        console.warn(`Falha ao enviar push financeiro para ${uid}:`, err.message);
      }
    }
  },
);

/**
 * CRON matinal diário às 07:00 BRT para avisar alunos quando for dia de aula no seu polo
 * (ignora aulas que já estiverem canceladas para a data de hoje).
 */
exports.dailyClassDayNotificationsCron = onSchedule(
  {
    schedule: '0 7 * * *',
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

    const byPolo = new Map();
    for (const docSnap of schedulesSnap.docs) {
      const sch = { id: docSnap.id, ...docSnap.data() };
      if (!sch.poloId) continue;
      if (sch.cancelledDates && sch.cancelledDates[yyyyMmDd]) continue;
      if (!byPolo.has(sch.poloId)) {
        byPolo.set(sch.poloId, []);
      }
      byPolo.get(sch.poloId).push(sch);
    }

    for (const [poloId, poloSchedules] of byPolo.entries()) {
      const logKey = `classday_${poloId}_${yyyyMmDd}`;
      const claimed = await claimNotificationLog(db, logKey, {
        type: 'schedule_day',
        poloId,
        date: yyyyMmDd,
      });
      if (!claimed) continue;

      const [poloSnap, studentsSnap, staffSnap] = await Promise.all([
        db.collection('polos').doc(poloId).get(),
        db
          .collection('students')
          .where('poloId', '==', poloId)
          .where('status', '==', 'ativo')
          .get(),
        db.collection('users').where('active', '==', true).get(),
      ]);

      if (studentsSnap.empty) continue;
      const poloName = poloSnap.exists ? String(poloSnap.data().name || '') : '';
      const content = buildDailyClassDayNotificationContent({
        poloId,
        poloName,
        schedules: poloSchedules,
        date: yyyyMmDd,
      });
      if (!content) continue;

      const studentUids = studentsSnap.docs
        .map((sDoc) => sDoc.data().uid || sDoc.id)
        .filter(Boolean);

      if (studentUids.length === 0) continue;

      const muralTargetSet = new Set(studentUids);
      staffSnap.docs.forEach((uDoc) => {
        const polosArr = Array.isArray(uDoc.data().poloIds) ? uDoc.data().poloIds : [];
        if (polosArr.includes(poloId)) {
          muralTargetSet.add(uDoc.id);
        }
      });

      try {
        await Promise.all([
          saveMuralNotice(db, {
            title: content.title,
            body: content.body,
            category: 'schedule_day',
            scope: 'polo',
            poloId,
            poloName: poloName || null,
            targetUids: Array.from(muralTargetSet),
            url: content.url,
            authorName: poloName ? `Horários • ${poloName}` : 'Horários IFPJJ',
          }),
          sendPushToUids(db, {
            uids: studentUids,
            category: 'schedule',
            title: content.title,
            body: content.body,
            url: content.url,
            tag: content.tag,
          }),
        ]);
      } catch (err) {
        console.warn(`Falha ao enviar push matinal de dia de aula (${poloId}):`, err.message);
      }
    }
  },
);

/**
 * CRON a cada 5 minutos para avisar alunos cadastrados no polo nos horários de treino:
 * - 30 minutos antes do início da aula (abertura da janela de check-in)
 * - No início da aula (apenas para quem ainda não fez check-in no dia)
 * Ignora aulas canceladas para a data de hoje (`cancelledDates[yyyyMmDd]`).
 */
exports.classScheduleNotificationsCron = onSchedule(
  {
    schedule: '*/10 6-22 * * *',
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
      windowMinutes: 15,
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
        await Promise.all([
          saveMuralNotice(db, {
            title: content.title,
            body: content.body,
            category: 'schedule_reminder',
            scope: 'polo',
            poloId,
            poloName: poloName || null,
            targetUids,
            url: content.url,
            authorName: schedule.professorName || 'Horários IFPJJ',
          }),
          sendPushToUids(db, {
            uids: targetUids,
            category: 'schedule',
            title: content.title,
            body: content.body,
            url: content.url,
            tag: content.tag,
          }),
        ]);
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
 * Trigger Firestore: sempre que uma aula do dia for cancelada em `classSchedules/{scheduleId}`,
 * envia notificação push imediata aos alunos ativos do polo.
 */
exports.onClassScheduleCancelled = onDocumentUpdated(
  {
    document: 'classSchedules/{scheduleId}',
    region: REGION,
  },
  async (event) => {
    if (!event.data) return;

    const before = event.data.before.data() || {};
    const after = event.data.after.data() || {};
    const poloId = after.poloId;
    if (!poloId) return;

    const beforeCancelled =
      before.cancelledDates && typeof before.cancelledDates === 'object'
        ? before.cancelledDates
        : {};
    const afterCancelled =
      after.cancelledDates && typeof after.cancelledDates === 'object'
        ? after.cancelledDates
        : {};

    const { yyyyMmDd } = getBrasiliaDateTimeParts(new Date());
    const newlyCancelledDates = Object.keys(afterCancelled).filter(
      (dateKey) => !beforeCancelled[dateKey] && dateKey >= yyyyMmDd,
    );

    if (newlyCancelledDates.length === 0) return;

    const db = admin.firestore();
    const claimed = await claimNotificationLog(db, `cancel_evt_${event.id}`, {
      type: 'schedule_cancelled',
      scheduleId: event.params.scheduleId,
      poloId,
      dates: newlyCancelledDates,
    });
    if (!claimed) return;

    const [poloSnap, studentsSnap, staffSnap] = await Promise.all([
      db.collection('polos').doc(poloId).get(),
      db
        .collection('students')
        .where('poloId', '==', poloId)
        .where('status', '==', 'ativo')
        .get(),
      db.collection('users').where('active', '==', true).get(),
    ]);

    const poloName = poloSnap.exists ? String(poloSnap.data().name || '') : '';
    const pushTargetUids = studentsSnap.docs
      .map((sDoc) => sDoc.data().uid || sDoc.id)
      .filter(Boolean);

    const muralTargetSet = new Set(pushTargetUids);
    staffSnap.docs.forEach((uDoc) => {
      const polosArr = Array.isArray(uDoc.data().poloIds) ? uDoc.data().poloIds : [];
      if (polosArr.includes(poloId)) {
        muralTargetSet.add(uDoc.id);
      }
    });
    const muralTargetUids = Array.from(muralTargetSet);

    if (muralTargetUids.length === 0 && pushTargetUids.length === 0) return;

    for (const dateKey of newlyCancelledDates) {
      const cancellation = afterCancelled[dateKey] || {};
      const content = buildCancelledScheduleNotificationContent({
        schedule: { id: event.params.scheduleId, ...after },
        poloName,
        date: dateKey,
        cancellation,
      });

      try {
        await Promise.all([
          saveMuralNotice(db, {
            title: content.title,
            body: content.body,
            category: 'schedule_cancelled',
            scope: 'polo',
            poloId,
            poloName: poloName || null,
            targetUids: muralTargetUids,
            url: content.url,
            authorName:
              cancellation.cancelledByName || after.professorName || 'Professor',
            authorUid: cancellation.cancelledBy || null,
          }),
          pushTargetUids.length > 0
            ? sendPushToUids(db, {
                uids: pushTargetUids,
                category: 'schedule',
                title: content.title,
                body: content.body,
                url: content.url,
                tag: content.tag,
                highPriority: true,
              })
            : Promise.resolve(),
        ]);
      } catch (err) {
        console.warn(
          `Falha ao enviar push de cancelamento (${event.params.scheduleId} / ${dateKey}):`,
          err.message,
        );
      }
    }
  },
);

/**
 * Permite que Administrador/Desenvolvedor enviem avisos globais ou segmentados e que
 * Professores enviem avisos apenas para o seu próprio polo ou para os próprios monitores.
 */
exports.sendCustomPushAnnouncement = onCall(
  { region: REGION, cors: true, maxInstances: 10 },
  async (request) => {
    const caller = await getCallerProfile(request);
    if (!caller.isAdmin && !caller.isProfessor) {
      throw new HttpsError(
        'permission-denied',
        'Somente Administrador, Desenvolvedor ou Professor pode enviar avisos.',
      );
    }

    const {
      title,
      body,
      audienceType = 'all',
      poloId = null,
      imageUrl = null,
      imagePath = null,
      category = 'announcement',
      url = '/mural',
    } = request.data || {};

    const cleanImageUrl = sanitizeStorageImageUrl(imageUrl);
    const cleanImagePath = sanitizeStorageImagePath(imagePath);
    const safeCategory = category === 'event' && caller.isAdmin ? 'event' : 'announcement';
    const muralImagePath =
      cleanImagePath && cleanImagePath.startsWith('mural/') ? cleanImagePath : null;

    const cleanTitle = String(title || '').trim();
    const cleanBody = String(body || '').trim();

    if (cleanTitle.length < 3 || cleanTitle.length > 80) {
      throw new HttpsError('invalid-argument', 'Título deve ter entre 3 e 80 caracteres.');
    }
    if (cleanBody.length < 3 || cleanBody.length > 240) {
      throw new HttpsError('invalid-argument', 'Mensagem deve ter entre 3 e 240 caracteres.');
    }
    if (
      !['all', 'students', 'professors', 'polo', 'polo_monitors', 'staff'].includes(
        audienceType,
      )
    ) {
      throw new HttpsError('invalid-argument', 'Público-alvo inválido.');
    }

    const callerPoloIds = Array.isArray(caller.data.poloIds)
      ? caller.data.poloIds.filter(Boolean).map(String)
      : [];

    if (caller.isProfessor) {
      if (!['polo', 'polo_monitors'].includes(audienceType)) {
        throw new HttpsError(
          'permission-denied',
          'Professores só podem enviar avisos para o próprio polo ou para os próprios monitores.',
        );
      }
      if (callerPoloIds.length === 0) {
        throw new HttpsError(
          'failed-precondition',
          'Você não possui nenhum polo vinculado para enviar avisos.',
        );
      }
      if (audienceType === 'polo' && (!poloId || !callerPoloIds.includes(String(poloId)))) {
        throw new HttpsError(
          'permission-denied',
          'Você só pode enviar avisos para os polos em que é professor.',
        );
      }
      if (
        audienceType === 'polo_monitors' &&
        poloId &&
        !callerPoloIds.includes(String(poloId))
      ) {
        throw new HttpsError(
          'permission-denied',
          'Você só pode enviar avisos para os monitores dos seus próprios polos.',
        );
      }
    }

    const rawUrl = typeof url === 'string' && url.startsWith('/') ? url : '/mural';
    const safeUrl =
      rawUrl === '/' || rawUrl === '/aluno' || rawUrl === '/aluno/checkin'
        ? '/mural'
        : rawUrl;
    const db = admin.firestore();

    let poloName = null;
    const targetMonitorPoloIds = [];
    const poloNameById = new Map();

    if (audienceType === 'polo') {
      if (!poloId) {
        throw new HttpsError('invalid-argument', 'Selecione o polo de destino.');
      }
      const poloSnap = await db.collection('polos').doc(String(poloId)).get();
      if (!poloSnap.exists) {
        throw new HttpsError('not-found', 'Polo selecionado não encontrado.');
      }
      poloName = String(poloSnap.data().name || poloId);
      poloNameById.set(String(poloId), poloName);
    } else if (audienceType === 'polo_monitors') {
      if (poloId) {
        targetMonitorPoloIds.push(String(poloId));
      } else if (caller.isProfessor) {
        targetMonitorPoloIds.push(...callerPoloIds);
      } else {
        throw new HttpsError('invalid-argument', 'Selecione o polo dos monitores.');
      }

      const poloSnaps = await Promise.all(
        targetMonitorPoloIds.map((id) => db.collection('polos').doc(id).get()),
      );
      for (const snap of poloSnaps) {
        if (!snap.exists) {
          throw new HttpsError('not-found', 'Polo selecionado não encontrado.');
        }
        poloNameById.set(snap.id, String(snap.data().name || snap.id));
      }
      poloName =
        targetMonitorPoloIds.length === 1
          ? poloNameById.get(targetMonitorPoloIds[0]) || null
          : caller.isProfessor
            ? 'Todos os meus polos'
            : null;
    }

    const uidSet = new Set();
    const monitorUidsByPolo = new Map();
    if (
      audienceType === 'all' ||
      audienceType === 'students' ||
      audienceType === 'professors' ||
      audienceType === 'staff'
    ) {
      const usersSnap = await db.collection('users').where('active', '==', true).get();
      let activeStudentUids = null;
      if (audienceType === 'students') {
        const studentsSnap = await db.collection('students').get();
        activeStudentUids = new Set();
        const nonActiveUids = new Set();
        studentsSnap.docs.forEach((sd) => {
          const sData = sd.data() || {};
          const sUid = sData.uid || sd.id;
          if (sData.status === 'ativo') {
            if (sUid) activeStudentUids.add(sUid);
          } else if (sUid) {
            nonActiveUids.add(sUid);
          }
        });
        for (const nu of nonActiveUids) {
          if (!activeStudentUids.has(nu)) {
            activeStudentUids.delete(nu);
          }
        }
      }

      for (const d of usersSnap.docs) {
        const u = d.data();
        if (audienceType === 'all') {
          uidSet.add(d.id);
        } else if (audienceType === 'students' && u.role === 'aluno') {
          if (!activeStudentUids || activeStudentUids.has(d.id)) {
            uidSet.add(d.id);
          }
        } else if (audienceType === 'professors' && u.role === 'professor') {
          uidSet.add(d.id);
        } else if (
          audienceType === 'staff' &&
          (u.role === 'professor' || u.role === 'monitor')
        ) {
          uidSet.add(d.id);
        }
      }
    } else if (audienceType === 'polo') {
      const targetPoloId = String(poloId);
      const [studentsSnap, usersSnap] = await Promise.all([
        db
          .collection('students')
          .where('poloId', '==', targetPoloId)
          .where('status', '==', 'ativo')
          .get(),
        db.collection('users').where('active', '==', true).get(),
      ]);
      const usersById = new Map(usersSnap.docs.map((d) => [d.id, d.data() || {}]));
      studentsSnap.docs.forEach((d) => {
        const sData = d.data() || {};
        const uid = sData.uid || d.id;
        if (!uid) return;
        const memberRole = sData.memberRole || (usersById.get(uid) && usersById.get(uid).role);
        if (memberRole === 'professor' || memberRole === 'admin') {
          return;
        }
        uidSet.add(uid);
      });
      usersSnap.docs.forEach((d) => {
        const poloIds = Array.isArray(d.data().poloIds) ? d.data().poloIds : [];
        if (poloIds.includes(targetPoloId)) {
          uidSet.add(d.id);
        }
      });
    } else if (audienceType === 'polo_monitors') {
      const targetSet = new Set(targetMonitorPoloIds);
      const monitorsSnap = await db
        .collection('users')
        .where('active', '==', true)
        .where('role', '==', 'monitor')
        .get();
      monitorsSnap.docs.forEach((d) => {
        const poloIds = Array.isArray(d.data().poloIds) ? d.data().poloIds : [];
        const matchedPolos = poloIds.filter((p) => targetSet.has(String(p)));
        if (matchedPolos.length > 0) {
          uidSet.add(d.id);
          for (const matchedPoloId of matchedPolos) {
            if (!monitorUidsByPolo.has(matchedPoloId)) {
              monitorUidsByPolo.set(matchedPoloId, []);
            }
            monitorUidsByPolo.get(matchedPoloId).push(d.id);
          }
        }
      });
    }

    const targetUids = Array.from(uidSet);
    const pushResult = await sendPushToUids(db, {
      uids: targetUids,
      category: 'announcement',
      title: cleanTitle,
      body: cleanBody,
      imageUrl: cleanImageUrl,
      url: safeUrl,
      tag: `ifpjj-broadcast-${Date.now()}`,
      highPriority: true,
    });

    const audienceLabels = {
      all: 'Todos os membros ativos',
      students: 'Somente alunos',
      professors: 'Somente professores',
      staff: 'Professores e monitores',
      polo: poloName ? `Polo ${poloName}` : 'Polo específico',
      polo_monitors: poloName ? `Monitores • ${poloName}` : 'Meus monitores',
    };

    const authorName =
      caller.data.name ||
      caller.email ||
      (caller.isProfessor ? 'Professor' : 'Administrador');

    const muralWrites =
      audienceType === 'polo_monitors'
        ? targetMonitorPoloIds.map((pId) =>
            saveMuralNotice(db, {
              title: cleanTitle,
              body: cleanBody,
              category: safeCategory,
              scope: 'polo_monitors',
              poloId: pId,
              poloName: poloNameById.get(pId) || poloName,
              targetUids: monitorUidsByPolo.get(pId) || [],
              imageUrl: cleanImageUrl,
              imagePath: muralImagePath,
              url: safeUrl,
              authorName,
              authorUid: caller.uid,
            }),
          )
        : [
            saveMuralNotice(db, {
              title: cleanTitle,
              body: cleanBody,
              category: safeCategory,
              scope: audienceType,
              poloId: audienceType === 'polo' ? String(poloId) : null,
              poloName,
              targetUids: audienceType === 'polo' ? targetUids : [],
              imageUrl: cleanImageUrl,
              imagePath: muralImagePath,
              url: safeUrl,
              authorName,
              authorUid: caller.uid,
            }),
          ];

    const [broadcastRef] = await Promise.all([
      db.collection('pushBroadcasts').add({
        title: cleanTitle,
        body: cleanBody,
        audienceType,
        audienceLabel: audienceLabels[audienceType],
        poloId:
          audienceType === 'polo' || (audienceType === 'polo_monitors' && poloId)
            ? String(poloId)
            : null,
        poloName,
        imageUrl: cleanImageUrl,
        url: safeUrl,
        sentByUid: caller.uid,
        sentByName: authorName,
        targetUsersCount: targetUids.length,
        tokenCount: pushResult.tokenCount,
        sentCount: pushResult.sentCount,
        failedCount: pushResult.failedCount,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      }),
      ...muralWrites,
    ]);

    return {
      broadcastId: broadcastRef.id,
      targetUsersCount: targetUids.length,
      tokenCount: pushResult.tokenCount,
      sentCount: pushResult.sentCount,
      failedCount: pushResult.failedCount,
    };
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
      body: 'Você receberá avisos de dias de treino, aulas canceladas e comunicados da academia.',
      url: '/mural',
      tag: `ifpjj-test-${Date.now()}`,
    });

    return {
      sentCount: result.sentCount,
      tokenCount: result.tokenCount,
    };
  },
);

/**
 * CRON diário às 08:00 BRT: envia lembretes recorrentes automáticos para eventos futuros
 * do Calendário configurados pelo Administrador/Desenvolvedor.
 */
exports.eventRemindersCron = onSchedule(
  {
    schedule: '0 8 * * *',
    timeZone: 'America/Sao_Paulo',
    region: REGION,
    maxInstances: 1,
  },
  async () => {
    const db = admin.firestore();
    const { yyyyMmDd } = getBrasiliaDateTimeParts(new Date());

    const eventsSnap = await db
      .collection('calendarEvents')
      .where('date', '>=', yyyyMmDd)
      .get();

    if (eventsSnap.empty) return;

    const matchingReminders = [];
    for (const evDoc of eventsSnap.docs) {
      const ev = { id: evDoc.id, ...evDoc.data() };
      if (!ev.reminderEnabled || !Array.isArray(ev.reminderDaysBefore)) continue;
      const daysUntil = diffCalendarDays(yyyyMmDd, ev.date);
      if (daysUntil === null || daysUntil < 0) continue;
      const normalizedDays = ev.reminderDaysBefore
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n));
      if (!normalizedDays.includes(daysUntil)) continue;
      matchingReminders.push({ event: ev, daysUntil });
    }

    if (matchingReminders.length === 0) return;

    let allActiveUserIds = null;
    const poloAudienceCache = new Map();

    const getAllActiveUserIds = async () => {
      if (allActiveUserIds) return allActiveUserIds;
      const snap = await db.collection('users').where('active', '==', true).get();
      allActiveUserIds = snap.docs.map((d) => d.id);
      return allActiveUserIds;
    };

    const getPoloTargetUids = async (targetPoloId) => {
      if (poloAudienceCache.has(targetPoloId)) {
        return poloAudienceCache.get(targetPoloId);
      }
      const [studentsSnap, staffSnap] = await Promise.all([
        db
          .collection('students')
          .where('poloId', '==', targetPoloId)
          .where('status', '==', 'ativo')
          .get(),
        db
          .collection('users')
          .where('active', '==', true)
          .where('poloIds', 'array-contains', targetPoloId)
          .get(),
      ]);
      const uidSet = new Set();
      studentsSnap.docs.forEach((d) => {
        const s = d.data() || {};
        const uid = s.uid || d.id;
        if (uid) uidSet.add(uid);
      });
      staffSnap.docs.forEach((d) => {
        uidSet.add(d.id);
      });
      const list = Array.from(uidSet);
      poloAudienceCache.set(targetPoloId, list);
      return list;
    };

    for (const { event: ev, daysUntil } of matchingReminders) {
      const dedupeKey = `event_${ev.id}_${daysUntil}d_${yyyyMmDd}`;
      const claimed = await claimNotificationLog(db, dedupeKey, {
        type: 'event',
        eventId: ev.id,
        daysUntil,
        date: yyyyMmDd,
      });
      if (!claimed) continue;

      const isPoloScoped = ev.scope === 'polo' && Boolean(ev.poloId);
      const targetUids = isPoloScoped
        ? await getPoloTargetUids(String(ev.poloId))
        : await getAllActiveUserIds();
      if (targetUids.length === 0) continue;

      const dateBr = formatYyyyMmDdToBr(ev.date);
      const rawTitle =
        daysUntil === 0
          ? `É hoje: ${ev.title}`
          : daysUntil === 1
            ? `Amanhã: ${ev.title}`
            : `Faltam ${daysUntil} dias: ${ev.title}`;
      const cleanTitle = String(rawTitle).trim().slice(0, 80);

      const parts = [dateBr];
      if (ev.startTime) parts.push(`às ${ev.startTime}`);
      if (ev.location) parts.push(String(ev.location).trim());
      if (ev.description) parts.push(String(ev.description).trim());
      const cleanBody = parts.join(' • ').slice(0, 240);
      const cleanImageUrl = sanitizeStorageImageUrl(ev.imageUrl);

      await Promise.all([
        sendPushToUids(db, {
          uids: targetUids,
          category: 'announcement',
          title: cleanTitle,
          body: cleanBody,
          imageUrl: cleanImageUrl,
          url: '/mural?tab=calendario',
          tag: `ifpjj-event-${ev.id}-${daysUntil}`,
          highPriority: daysUntil <= 1,
        }),
        saveMuralNotice(db, {
          title: cleanTitle,
          body: cleanBody,
          category: 'event',
          scope: isPoloScoped ? 'polo' : 'all',
          poloId: isPoloScoped ? String(ev.poloId) : null,
          poloName: isPoloScoped ? ev.poloName || null : null,
          targetUids: isPoloScoped ? targetUids : [],
          imageUrl: cleanImageUrl,
          imagePath: null,
          url: '/mural?tab=calendario',
          authorName: 'Calendário IFPJJ',
          authorUid: ev.createdByUid || null,
        }),
      ]);
    }
  },
);
