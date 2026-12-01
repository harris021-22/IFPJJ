import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { BILLING_DUE_DAY, computeInitialAccessOnEnrollment } from '../lib/billing';
import { getTodayDateString } from '../lib/dates';
import { db, tryCallDeleteUserPermanently } from '../lib/firebase';
import { tryCancelActiveMpSubscription } from './billing';
import type {
  BeltPromotionValues,
  StudentFormValues,
  StudentOnboardingValues,
} from '../schemas/student';
import type {
  ApprovalStatus,
  BeltColor,
  BeltHistoryEntry,
  BillingMode,
  PaymentStatus,
  Student,
  StudentStatus,
} from '../types/models';

function getDb() {
  if (!db) throw new Error('Firebase Firestore não inicializado.');
  return db;
}

export function mapStudent(id: string, data: Record<string, unknown>): Student {
  return {
    id,
    uid: (data.uid as string | null) ?? null,
    fullName: String(data.fullName ?? ''),
    email: String(data.email ?? ''),
    phone: String(data.phone ?? ''),
    birthDate: String(data.birthDate ?? ''),
    emergencyContact: String(data.emergencyContact ?? ''),
    poloId: String(data.poloId ?? ''),
    professorId: String(data.professorId ?? ''),
    status: (data.status as StudentStatus) ?? 'ativo',
    approvalStatus: (data.approvalStatus as ApprovalStatus) ?? 'aprovado',
    currentBelt: (data.currentBelt as BeltColor) ?? 'branca',
    stripes: Number(data.stripes ?? 0),
    currentBeltDate: String(data.currentBeltDate ?? ''),
    classesSinceLastBelt: Number(data.classesSinceLastBelt ?? 0),
    totalClasses: Number(data.totalClasses ?? 0),
    lastCheckInDate: (data.lastCheckInDate as string | null) ?? null,
    paymentStatus: (data.paymentStatus as PaymentStatus) ?? 'pendente',
    dueDay: Number(data.dueDay ?? BILLING_DUE_DAY),
    planId: (data.planId as string | null) ?? null,
    planName: (data.planName as string | null) ?? null,
    subscriptionId: (data.subscriptionId as string | null) ?? null,
    billingMode: (data.billingMode as BillingMode | undefined) ?? undefined,
    billingExempt:
      data.billingExempt !== undefined ? Boolean(data.billingExempt) : undefined,
    scholarshipGrantedBy: (data.scholarshipGrantedBy as string | null) ?? null,
    scholarshipReason: (data.scholarshipReason as string | null) ?? null,
    accessValidUntil: (data.accessValidUntil as Student['accessValidUntil']) ?? null,
    manualAccessOverrideUntil:
      (data.manualAccessOverrideUntil as Student['manualAccessOverrideUntil']) ?? null,
    enrolledAt: String(data.enrolledAt ?? ''),
    deactivatedAt: (data.deactivatedAt as string | null) ?? null,
    photoUrl: (data.photoUrl as string | null) ?? null,
    weightKg:
      data.weightKg !== undefined && data.weightKg !== null ? Number(data.weightKg) : null,
    heightCm:
      data.heightCm !== undefined && data.heightCm !== null ? Number(data.heightCm) : null,
    createdAt: (data.createdAt as Student['createdAt']) ?? null,
    updatedAt: (data.updatedAt as Student['updatedAt']) ?? null,
  };
}

export async function listAllStudents(): Promise<Student[]> {
  const firestore = getDb();
  const q = query(collection(firestore, 'students'), orderBy('fullName', 'asc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => mapStudent(d.id, d.data()));
}

export async function listStudentsByPolo(poloId: string): Promise<Student[]> {
  const firestore = getDb();
  const q = query(
    collection(firestore, 'students'),
    where('poloId', '==', poloId),
    orderBy('fullName', 'asc'),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => mapStudent(d.id, d.data()));
}

export async function listStudentsWithoutPolo(): Promise<Student[]> {
  const firestore = getDb();
  const q = query(collection(firestore, 'students'), where('poloId', '==', ''));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => mapStudent(d.id, d.data()))
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR'));
}

export async function getStudentByUidOrEmail(
  uid: string,
  email: string | null | undefined,
): Promise<Student | null> {
  const firestore = getDb();

  // 1. Checa documento direto com ID == uid (autocadastro)
  const directSnap = await getDoc(doc(firestore, 'students', uid));
  if (directSnap.exists()) {
    return mapStudent(directSnap.id, directSnap.data());
  }

  // 2. Busca por campo uid == uid
  const byUidQuery = query(collection(firestore, 'students'), where('uid', '==', uid));
  const byUidSnap = await getDocs(byUidQuery);
  if (!byUidSnap.empty) {
    const first = byUidSnap.docs[0];
    return mapStudent(first.id, first.data());
  }

  // 3. Tenta localizar pré-cadastro feito pelo professor com o mesmo e-mail (uid == null)
  const normalizedEmail = email?.trim().toLowerCase();
  if (normalizedEmail) {
    const byEmailQuery = query(
      collection(firestore, 'students'),
      where('email', '==', normalizedEmail),
      where('uid', '==', null),
    );
    const byEmailSnap = await getDocs(byEmailQuery);
    if (!byEmailSnap.empty) {
      const targetDoc = byEmailSnap.docs[0];
      await updateDoc(doc(firestore, 'students', targetDoc.id), {
        uid,
        updatedAt: serverTimestamp(),
      });
      return mapStudent(targetDoc.id, { ...targetDoc.data(), uid });
    }
  }

  return null;
}

export async function createStudentByStaff(
  values: StudentFormValues,
  awardedByUid: string,
  awardedByName: string,
): Promise<string> {
  const firestore = getDb();
  const studentRef = doc(collection(firestore, 'students'));
  const historyRef = doc(collection(firestore, 'students', studentRef.id, 'beltHistory'));
  const batch = writeBatch(firestore);

  const isActive = values.status === 'ativo';
  const approvalStatus: ApprovalStatus =
    values.status === 'pendente_aprovacao' ? 'pendente' : 'aprovado';
  const initial = computeInitialAccessOnEnrollment(new Date());
  const isBolsista = values.paymentStatus === 'bolsista';

  batch.set(studentRef, {
    uid: null,
    fullName: values.fullName.trim(),
    email: values.email.trim().toLowerCase(),
    phone: values.phone.trim(),
    birthDate: values.birthDate,
    emergencyContact: values.emergencyContact.trim(),
    poloId: values.poloId,
    professorId: values.professorId,
    status: values.status,
    approvalStatus,
    currentBelt: values.currentBelt,
    stripes: values.stripes,
    currentBeltDate: values.currentBeltDate,
    classesSinceLastBelt: 0,
    totalClasses: 0,
    lastCheckInDate: null,
    paymentStatus: values.paymentStatus,
    dueDay: values.dueDay || BILLING_DUE_DAY,
    billingMode: isBolsista ? 'bolsista' : 'mp_mensal_pix',
    billingExempt: isBolsista,
    accessValidUntil: isBolsista ? null : Timestamp.fromDate(initial.accessValidUntil),
    enrolledAt: values.enrolledAt,
    deactivatedAt: values.status === 'inativo' ? getTodayDateString() : null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(historyRef, {
    belt: values.currentBelt,
    stripes: values.stripes,
    date: values.currentBeltDate,
    awardedBy: awardedByUid,
    awardedByName,
    notes: 'Graduação registrada no cadastro do aluno',
  });

  if (isActive) {
    batch.update(doc(firestore, 'polos', values.poloId), {
      activeStudentsCount: increment(1),
    });
  }

  await batch.commit();
  return studentRef.id;
}

export async function submitStudentOnboarding(
  uid: string,
  values: StudentOnboardingValues,
): Promise<Student> {
  const firestore = getDb();
  const today = getTodayDateString();
  const studentRef = doc(firestore, 'students', uid);
  const historyRef = doc(collection(firestore, 'students', uid, 'beltHistory'));
  const batch = writeBatch(firestore);

  const initial = computeInitialAccessOnEnrollment(new Date());
  const payload = {
    uid,
    fullName: values.fullName.trim(),
    email: values.email.trim().toLowerCase(),
    phone: values.phone.trim(),
    birthDate: values.birthDate,
    emergencyContact: values.emergencyContact.trim(),
    poloId: values.poloId,
    professorId: values.professorId,
    status: 'pendente_aprovacao' as const,
    approvalStatus: 'pendente' as const,
    currentBelt: values.currentBelt,
    stripes: values.stripes,
    currentBeltDate: values.currentBeltDate,
    classesSinceLastBelt: 0,
    totalClasses: 0,
    lastCheckInDate: null,
    paymentStatus: 'pendente' as const,
    dueDay: BILLING_DUE_DAY,
    billingMode: 'mp_mensal_pix' as const,
    billingExempt: false,
    accessValidUntil: Timestamp.fromDate(initial.accessValidUntil),
    enrolledAt: today,
    deactivatedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(studentRef, payload);
  batch.set(historyRef, {
    belt: values.currentBelt,
    stripes: values.stripes,
    date: values.currentBeltDate,
    awardedBy: uid,
    awardedByName: values.fullName.trim(),
    notes: 'Graduação informada no pré-cadastro',
  });

  await batch.commit();
  return mapStudent(uid, payload);
}

export async function updateStudent(
  previous: Student,
  values: StudentFormValues,
): Promise<void> {
  const firestore = getDb();
  const batch = writeBatch(firestore);
  const today = getTodayDateString();

  let deactivatedAt = previous.deactivatedAt ?? null;
  if (previous.status !== 'inativo' && values.status === 'inativo') {
    deactivatedAt = today;
    const cancelTargetUid = previous.uid ?? previous.id;
    if (cancelTargetUid) {
      await tryCancelActiveMpSubscription(cancelTargetUid, 'Aluno marcado como inativo.');
    }
  } else if (values.status === 'ativo') {
    deactivatedAt = null;
  }

  const approvalStatus: ApprovalStatus =
    values.status === 'pendente_aprovacao' ? 'pendente' : 'aprovado';

  const studentRef = doc(firestore, 'students', previous.id);
  const existingSnap = await getDoc(studentRef);

  if (existingSnap.exists()) {
    batch.update(studentRef, {
      fullName: values.fullName.trim(),
      email: values.email.trim().toLowerCase(),
      phone: values.phone.trim(),
      birthDate: values.birthDate,
      emergencyContact: values.emergencyContact.trim(),
      poloId: values.poloId,
      professorId: values.professorId,
      status: values.status,
      approvalStatus,
      currentBelt: values.currentBelt,
      stripes: values.stripes,
      currentBeltDate: values.currentBeltDate,
      paymentStatus: values.paymentStatus,
      dueDay: values.dueDay,
      enrolledAt: values.enrolledAt,
      deactivatedAt,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(studentRef, {
      uid: previous.uid ?? previous.id,
      fullName: values.fullName.trim(),
      email: values.email.trim().toLowerCase(),
      phone: values.phone.trim(),
      birthDate: values.birthDate,
      emergencyContact: values.emergencyContact.trim(),
      poloId: values.poloId,
      professorId: values.professorId,
      status: values.status,
      approvalStatus,
      currentBelt: values.currentBelt,
      stripes: values.stripes,
      currentBeltDate: values.currentBeltDate,
      classesSinceLastBelt: 0,
      totalClasses: 0,
      lastCheckInDate: null,
      paymentStatus: values.paymentStatus,
      dueDay: values.dueDay,
      enrolledAt: values.enrolledAt,
      deactivatedAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const wasActive = previous.status === 'ativo';
  const willBeActive = values.status === 'ativo';
  const poloChanged = previous.poloId !== values.poloId;

  if (poloChanged) {
    if (wasActive && previous.poloId) {
      const prevPoloRef = doc(firestore, 'polos', previous.poloId);
      const prevPoloSnap = await getDoc(prevPoloRef);
      if (prevPoloSnap.exists()) {
        batch.update(prevPoloRef, {
          activeStudentsCount: increment(-1),
        });
      }
    }
    if (willBeActive && values.poloId) {
      const nextPoloRef = doc(firestore, 'polos', values.poloId);
      const nextPoloSnap = await getDoc(nextPoloRef);
      if (nextPoloSnap.exists()) {
        batch.update(nextPoloRef, {
          activeStudentsCount: increment(1),
        });
      }
    }
  } else if (wasActive !== willBeActive && values.poloId) {
    const poloRef = doc(firestore, 'polos', values.poloId);
    const poloSnap = await getDoc(poloRef);
    if (poloSnap.exists()) {
      batch.update(poloRef, {
        activeStudentsCount: increment(willBeActive ? 1 : -1),
      });
    }
  }

  await batch.commit();
}

export async function updateStudentSelfProfile(
  studentId: string,
  payload: {
    photoUrl: string | null;
    weightKg: number | null;
    heightCm: number | null;
  },
): Promise<void> {
  const firestore = getDb();
  await updateDoc(doc(firestore, 'students', studentId), {
    photoUrl: payload.photoUrl,
    weightKg: payload.weightKg,
    heightCm: payload.heightCm,
    updatedAt: serverTimestamp(),
  });
}

export async function approveStudent(student: Student): Promise<void> {
  const firestore = getDb();
  const batch = writeBatch(firestore);
  const today = getTodayDateString();
  const initial = computeInitialAccessOnEnrollment(new Date());
  const accessTs = student.accessValidUntil ?? Timestamp.fromDate(initial.accessValidUntil);

  batch.update(doc(firestore, 'students', student.id), {
    status: 'ativo',
    approvalStatus: 'aprovado',
    enrolledAt: today,
    dueDay: student.dueDay || BILLING_DUE_DAY,
    billingMode: student.billingMode ?? 'mp_mensal_pix',
    billingExempt: Boolean(student.billingExempt ?? false),
    accessValidUntil: accessTs,
    deactivatedAt: null,
    updatedAt: serverTimestamp(),
  });

  if (student.uid) {
    const userRef = doc(firestore, 'users', student.uid);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      batch.update(userRef, {
        dueDay: student.dueDay || BILLING_DUE_DAY,
        billingMode: student.billingMode ?? 'mp_mensal_pix',
        billingExempt: Boolean(student.billingExempt ?? false),
        accessValidUntil: accessTs,
        updatedAt: serverTimestamp(),
      });
    }
  }

  if (student.status !== 'ativo' && student.poloId) {
    const poloRef = doc(firestore, 'polos', student.poloId);
    const poloSnap = await getDoc(poloRef);
    if (poloSnap.exists()) {
      batch.update(poloRef, {
        activeStudentsCount: increment(1),
      });
    }
  }

  await batch.commit();
}

export async function rejectStudent(student: Student): Promise<void> {
  const firestore = getDb();
  const batch = writeBatch(firestore);
  const today = getTodayDateString();

  batch.update(doc(firestore, 'students', student.id), {
    status: 'inativo',
    approvalStatus: 'recusado',
    deactivatedAt: today,
    updatedAt: serverTimestamp(),
  });

  if (student.status === 'ativo' && student.poloId) {
    const poloRef = doc(firestore, 'polos', student.poloId);
    const poloSnap = await getDoc(poloRef);
    if (poloSnap.exists()) {
      batch.update(poloRef, {
        activeStudentsCount: increment(-1),
      });
    }
  }

  await batch.commit();
}

/**
 * Exclui PERMANENTEMENTE o aluno: tenta primeiro via Cloud Function (Firestore + Firebase Auth)
 * e faz fallback para exclusão completa em cascata no Firestore caso Functions não esteja ativo.
 */
export async function deleteStudent(student: Student): Promise<{ authDeleted: boolean }> {
  const cfResult = await tryCallDeleteUserPermanently({
    targetUid: student.uid ?? student.id,
    studentId: student.id,
  });
  if (cfResult.usedCloudFunction) {
    return { authDeleted: cfResult.authDeleted };
  }

  const firestore = getDb();
  const refsToDelete: Array<ReturnType<typeof doc>> = [];

  // 1. Subcoleção beltHistory
  try {
    const beltSnap = await getDocs(
      collection(firestore, 'students', student.id, 'beltHistory'),
    );
    beltSnap.docs.forEach((d) => refsToDelete.push(d.ref));
  } catch {
    // Continua limpeza mesmo se subcoleção não existir
  }

  // 2. Presenças (attendances) vinculadas ao aluno
  try {
    const attConstraints = [where('studentId', '==', student.id)];
    if (student.poloId) {
      attConstraints.unshift(where('poloId', '==', student.poloId));
    }
    const attSnap = await getDocs(query(collection(firestore, 'attendances'), ...attConstraints));
    attSnap.docs.forEach((d) => refsToDelete.push(d.ref));
  } catch {
    // Ignora se não houver presenças ou sem polo
  }

  // 2b. Solicitações de check-in (checkInRequests) vinculadas ao aluno
  try {
    const reqConstraints = [where('studentId', '==', student.id)];
    if (student.poloId) {
      reqConstraints.unshift(where('poloId', '==', student.poloId));
    }
    const reqSnap = await getDocs(
      query(collection(firestore, 'checkInRequests'), ...reqConstraints),
    );
    reqSnap.docs.forEach((d) => refsToDelete.push(d.ref));
  } catch {
    // Ignora se não houver solicitações de check-in
  }

  // 3. Pagamentos (payments) vinculados ao aluno
  try {
    const payConstraints = [where('studentId', '==', student.id)];
    if (student.poloId) {
      payConstraints.unshift(where('poloId', '==', student.poloId));
    }
    const paySnap = await getDocs(query(collection(firestore, 'payments'), ...payConstraints));
    paySnap.docs.forEach((d) => refsToDelete.push(d.ref));
  } catch {
    // Ignora se não houver pagamentos ou sem polo
  }

  // 4. Documento principal students/{id}
  const studentRef = doc(firestore, 'students', student.id);
  const studentSnap = await getDoc(studentRef);
  if (studentSnap.exists()) {
    refsToDelete.push(studentRef);
  }

  // 5. Documento users/{uid} (apenas se role == 'aluno')
  const candidateUid = student.uid || student.id;
  if (candidateUid) {
    try {
      const userRef = doc(firestore, 'users', candidateUid);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists() && userSnap.data().role === 'aluno') {
        refsToDelete.push(userRef);
      }
    } catch {
      // Ignora caso não exista ou não seja aluno
    }
  }

  let poloExistsForDecrement = false;
  if (student.status === 'ativo' && student.poloId && studentSnap.exists()) {
    try {
      const poloSnap = await getDoc(doc(firestore, 'polos', student.poloId));
      poloExistsForDecrement = poloSnap.exists();
    } catch {
      poloExistsForDecrement = false;
    }
  }

  // Executa exclusões em lotes seguros (máx 400 ops por batch)
  for (let i = 0; i < refsToDelete.length; i += 400) {
    const chunk = refsToDelete.slice(i, i + 400);
    const batch = writeBatch(firestore);
    for (const ref of chunk) {
      batch.delete(ref);
    }
    if (i === 0 && poloExistsForDecrement) {
      batch.update(doc(firestore, 'polos', student.poloId), {
        activeStudentsCount: increment(-1),
      });
    }
    await batch.commit();
  }

  return { authDeleted: false };
}

export async function listBeltHistory(studentId: string): Promise<BeltHistoryEntry[]> {
  const firestore = getDb();
  const q = query(
    collection(firestore, 'students', studentId, 'beltHistory'),
    orderBy('date', 'desc'),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      belt: (data.belt as BeltColor) ?? 'branca',
      stripes: Number(data.stripes ?? 0),
      date: String(data.date ?? ''),
      awardedBy: String(data.awardedBy ?? ''),
      awardedByName: data.awardedByName ? String(data.awardedByName) : undefined,
      notes: data.notes ? String(data.notes) : undefined,
    };
  });
}

export async function promoteStudentBelt(
  student: Student,
  values: BeltPromotionValues,
  awardedByUid: string,
  awardedByName: string,
): Promise<void> {
  const firestore = getDb();
  const batch = writeBatch(firestore);

  const studentRef = doc(firestore, 'students', student.id);
  const historyRef = doc(collection(firestore, 'students', student.id, 'beltHistory'));

  batch.update(studentRef, {
    currentBelt: values.belt,
    stripes: values.stripes,
    currentBeltDate: values.date,
    classesSinceLastBelt: values.resetClassesCounter ? 0 : student.classesSinceLastBelt,
    updatedAt: serverTimestamp(),
  });

  batch.set(historyRef, {
    belt: values.belt,
    stripes: values.stripes,
    date: values.date,
    awardedBy: awardedByUid,
    awardedByName,
    notes: values.notes?.trim() || null,
  });

  await batch.commit();
}
