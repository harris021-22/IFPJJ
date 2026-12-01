const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');

admin.initializeApp();

const DEVELOPER_EMAIL = 'andrew.g.h.agh@gmail.com';

/**
 * Exclui permanentemente um usuário do Cloud Firestore (students, beltHistory, attendances,
 * payments, users, referências em polos) E do Firebase Authentication, liberando o e-mail
 * imediatamente para reutilização.
 */
exports.deleteUserPermanently = onCall(
  { region: 'southamerica-east1', cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Autenticação obrigatória.');
    }

    const callerUid = request.auth.uid;
    const callerEmail = (request.auth.token.email || '').toLowerCase();
    const { targetUid, studentId } = request.data || {};

    if (!targetUid && !studentId) {
      throw new HttpsError('invalid-argument', 'Informe targetUid ou studentId.');
    }

    const db = admin.firestore();
    const callerSnap = await db.collection('users').doc(callerUid).get();
    if (!callerSnap.exists || callerSnap.data().active !== true) {
      throw new HttpsError('permission-denied', 'Perfil do solicitante inativo.');
    }

    const caller = callerSnap.data();
    const isDeveloper =
      caller.role === 'developer' && callerEmail === DEVELOPER_EMAIL;
    const isAdmin = caller.role === 'admin';
    const isProfessor = caller.role === 'professor';

    if (!isDeveloper && !isAdmin && !isProfessor) {
      throw new HttpsError('permission-denied', 'Sem permissão para excluir usuários.');
    }

    // Resolve targetUid e studentDoc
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

    // Travas de segurança RBAC
    if (targetUser) {
      if (
        targetUser.role === 'developer' ||
        (targetUser.email || '').toLowerCase() === DEVELOPER_EMAIL
      ) {
        throw new HttpsError('permission-denied', 'O desenvolvedor não pode ser excluído.');
      }
      if (targetUser.role === 'admin' && !isDeveloper) {
        throw new HttpsError(
          'permission-denied',
          'Somente o desenvolvedor pode excluir um administrador.',
        );
      }
      if (isProfessor && targetUser.role !== 'aluno') {
        throw new HttpsError(
          'permission-denied',
          'Professores só podem excluir alunos.',
        );
      }
    }

    if (isProfessor && resolvedStudentDoc) {
      const sPoloId = resolvedStudentDoc.data().poloId || '';
      const profPolos = Array.isArray(caller.poloIds) ? caller.poloIds : [];
      if (sPoloId !== '' && !profPolos.includes(sPoloId)) {
        throw new HttpsError(
          'permission-denied',
          'Você só pode excluir alunos do seu polo ou sem polo.',
        );
      }
    }

    // 1. Limpar documentos do Firestore
    const refsToDelete = [];

    if (resolvedStudentDoc) {
      const sId = resolvedStudentDoc.id;
      const sData = resolvedStudentDoc.data();

      const beltSnap = await db.collection('students').doc(sId).collection('beltHistory').get();
      beltSnap.docs.forEach((d) => refsToDelete.push(d.ref));

      const attSnap = await db.collection('attendances').where('studentId', '==', sId).get();
      attSnap.docs.forEach((d) => refsToDelete.push(d.ref));

      const paySnap = await db.collection('payments').where('studentId', '==', sId).get();
      paySnap.docs.forEach((d) => refsToDelete.push(d.ref));

      refsToDelete.push(resolvedStudentDoc.ref);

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

    // Remover referências em polos se o usuário era professor ou monitor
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
      refsToDelete.push(targetUserSnap.ref);
    }

    for (let i = 0; i < refsToDelete.length; i += 400) {
      const chunk = refsToDelete.slice(i, i + 400);
      const batch = db.batch();
      for (const ref of chunk) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    // 2. Excluir definitivamente do Firebase Authentication (libera o e-mail imediatamente)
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
