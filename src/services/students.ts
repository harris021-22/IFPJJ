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
import { getTodayDateString, isMinorFromBirthDate } from '../lib/dates';
import { db, tryCallDeleteUserPermanently } from '../lib/firebase';
import { tryCancelActiveMpSubscription } from './billing';
import { isStaffOnlyRole } from './users';
import type {
  BeltPromotionValues,
  StudentFormValues,
  StudentOnboardingValues,
} from '../schemas/student';
import type {
  ApprovalStatus,
  AthleteGender,
  BeltColor,
  BeltHistoryEntry,
  BillingMode,
  PaymentStatus,
  Student,
  StudentStatus,
  UserProfile,
  UserRole,
} from '../types/models';

function getDb() {
  if (!db) throw new Error('Firebase Firestore não inicializado.');
  return db;
}

export function mapStudent(id: string, data: Record<string, unknown>): Student {
  return {
    id,
    uid: (data.uid as string | null) ?? null,
    memberRole: (data.memberRole as UserRole | null) ?? null,
    fullName: String(data.fullName ?? ''),
    email: String(data.email ?? ''),
    phone: String(data.phone ?? ''),
    birthDate: String(data.birthDate ?? ''),
    gender:
      data.gender === 'masculino' || data.gender === 'feminino'
        ? (data.gender as AthleteGender)
        : null,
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

export async function listPendingApprovalStudents(poloId?: string): Promise<Student[]> {
  const firestore = getDb();
  if (poloId) {
    const q = query(
      collection(firestore, 'students'),
      where('poloId', '==', poloId),
      where('status', '==', 'pendente_aprovacao'),
      orderBy('fullName', 'asc'),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapStudent(d.id, d.data()));
  }
  const q = query(
    collection(firestore, 'students'),
    where('status', '==', 'pendente_aprovacao'),
  );
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => mapStudent(d.id, d.data()))
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR'));
}

export async function listStudentsWithoutPolo(): Promise<Student[]> {
  const firestore = getDb();
  const q = query(collection(firestore, 'students'), where('poloId', '==', ''));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => mapStudent(d.id, d.data()))
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR'));
}

export async function listDeveloperStudents(): Promise<Student[]> {
  const firestore = getDb();
  const q = query(collection(firestore, 'students'), where('memberRole', '==', 'developer'));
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
      try {
        await updateDoc(doc(firestore, 'students', targetDoc.id), {
          uid,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Se o cargo atual não tiver permissão para vincular pré-cadastro automaticamente, apenas lê a ficha
      }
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
    memberRole: 'aluno' as const,
    fullName: values.fullName.trim(),
    email: values.email.trim().toLowerCase(),
    phone: values.phone.trim(),
    birthDate: values.birthDate,
    gender:
      values.gender === 'masculino' || values.gender === 'feminino' ? values.gender : null,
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
  const normalizedPhotoUrl = values.photoUrl.trim() || null;
  const payload = {
    uid,
    memberRole: 'aluno' as const,
    fullName: values.fullName.trim(),
    email: values.email.trim().toLowerCase(),
    phone: values.phone.trim(),
    birthDate: values.birthDate,
    gender:
      values.gender === 'masculino' || values.gender === 'feminino' ? values.gender : null,
    emergencyContact: values.emergencyContact.trim(),
    photoUrl: normalizedPhotoUrl,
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

  if (normalizedPhotoUrl) {
    batch.update(doc(firestore, 'users', uid), {
      photoUrl: normalizedPhotoUrl,
      updatedAt: serverTimestamp(),
    });
  }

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
  const effectiveRole: UserRole = previous.memberRole ?? 'aluno';
  const countsAsPoloStudent = !isStaffOnlyRole(effectiveRole);

  const studentRef = doc(firestore, 'students', previous.id);
  const existingSnap = await getDoc(studentRef);

  if (existingSnap.exists()) {
    batch.update(studentRef, {
      memberRole: effectiveRole,
      fullName: values.fullName.trim(),
      email: values.email.trim().toLowerCase(),
      phone: values.phone.trim(),
      birthDate: values.birthDate,
      gender:
        values.gender === 'masculino' || values.gender === 'feminino' ? values.gender : null,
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
      memberRole: effectiveRole,
      fullName: values.fullName.trim(),
      email: values.email.trim().toLowerCase(),
      phone: values.phone.trim(),
      birthDate: values.birthDate,
      gender:
        values.gender === 'masculino' || values.gender === 'feminino' ? values.gender : null,
      emergencyContact: values.emergencyContact.trim(),
      poloId: values.poloId,
      professorId: values.professorId,
      status: values.status,
      approvalStatus,
      currentBelt: values.currentBelt,
      stripes: values.stripes,
      currentBeltDate: values.currentBeltDate,
      classesSinceLastBelt: previous.classesSinceLastBelt ?? 0,
      totalClasses: previous.totalClasses ?? 0,
      lastCheckInDate: previous.lastCheckInDate ?? null,
      photoUrl: previous.photoUrl ?? null,
      weightKg: previous.weightKg ?? null,
      heightCm: previous.heightCm ?? null,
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

  if (countsAsPoloStudent) {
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
  }

  await batch.commit();
}

export async function updateStudentPhotoOnly(
  studentId: string,
  photoUrl: string | null,
): Promise<void> {
  const firestore = getDb();
  await updateDoc(doc(firestore, 'students', studentId), {
    photoUrl,
    updatedAt: serverTimestamp(),
  });
}

export async function updateStudentSelfProfile(
  studentId: string,
  payload: {
    photoUrl: string | null;
    weightKg: number | null;
    heightCm: number | null;
    phone?: string;
    birthDate?: string;
    gender?: AthleteGender | null;
    emergencyContact?: string;
  },
): Promise<void> {
  const firestore = getDb();
  const updateData: Record<string, unknown> = {
    photoUrl: payload.photoUrl,
    weightKg: payload.weightKg,
    heightCm: payload.heightCm,
    updatedAt: serverTimestamp(),
  };
  if (payload.phone !== undefined) {
    updateData.phone = payload.phone.trim();
  }
  if (payload.birthDate !== undefined) {
    updateData.birthDate = payload.birthDate.trim();
  }
  if (payload.gender !== undefined) {
    updateData.gender = payload.gender;
  }
  if (payload.emergencyContact !== undefined) {
    updateData.emergencyContact = payload.emergencyContact.trim();
  }
  await updateDoc(doc(firestore, 'students', studentId), updateData);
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
    targetUid: student.uid ?? null,
    studentId: student.id,
    email: student.email || null,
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
  if (
    !isStaffOnlyRole(student.memberRole) &&
    student.status === 'ativo' &&
    student.poloId &&
    studentSnap.exists()
  ) {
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
  const today = getTodayDateString();

  const studentRef = doc(firestore, 'students', student.id);
  const existingSnap = await getDoc(studentRef);
  const historyRef = doc(collection(firestore, 'students', student.id, 'beltHistory'));

  if (existingSnap.exists()) {
    batch.update(studentRef, {
      currentBelt: values.belt,
      stripes: values.stripes,
      currentBeltDate: values.date,
      classesSinceLastBelt: values.resetClassesCounter ? 0 : student.classesSinceLastBelt,
      updatedAt: serverTimestamp(),
    });
  } else {
    const effectiveRole: UserRole = student.memberRole ?? 'aluno';
    const isExemptStaff = effectiveRole === 'admin' || effectiveRole === 'developer';
    batch.set(studentRef, {
      uid: student.uid ?? student.id,
      memberRole: effectiveRole,
      fullName: student.fullName.trim(),
      email: student.email.trim().toLowerCase(),
      phone: student.phone.trim(),
      birthDate: student.birthDate || '',
      emergencyContact: student.emergencyContact.trim(),
      poloId: student.poloId || '',
      professorId: student.professorId || '',
      status: student.status || 'ativo',
      approvalStatus: student.approvalStatus || 'aprovado',
      currentBelt: values.belt,
      stripes: values.stripes,
      currentBeltDate: values.date,
      classesSinceLastBelt: values.resetClassesCounter ? 0 : student.classesSinceLastBelt,
      totalClasses: student.totalClasses ?? 0,
      lastCheckInDate: student.lastCheckInDate ?? null,
      paymentStatus: isExemptStaff ? 'bolsista' : student.paymentStatus || 'pendente',
      dueDay: student.dueDay || BILLING_DUE_DAY,
      billingMode: student.billingMode ?? (isExemptStaff ? 'bolsista' : 'mp_mensal_pix'),
      billingExempt: student.billingExempt ?? isExemptStaff,
      enrolledAt: student.enrolledAt || today,
      deactivatedAt: student.deactivatedAt ?? null,
      photoUrl: student.photoUrl ?? null,
      weightKg: student.weightKg ?? null,
      heightCm: student.heightCm ?? null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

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

export async function upsertMemberProfile(params: {
  targetUser: UserProfile;
  existingStudent: Student | null;
  values: StudentFormValues;
  awardedByUid: string;
  awardedByName: string;
}): Promise<Student> {
  const firestore = getDb();
  const today = getTodayDateString();
  const docId = params.existingStudent?.id ?? params.targetUser.uid;
  const studentRef = doc(firestore, 'students', docId);
  const existingSnap = await getDoc(studentRef);
  const batch = writeBatch(firestore);

  const isStaff = isStaffOnlyRole(params.targetUser.role);
  const isAlwaysExemptAdmin = params.targetUser.role === 'admin';
  const approvalStatus: ApprovalStatus =
    params.values.status === 'pendente_aprovacao' ? 'pendente' : 'aprovado';

  let deactivatedAt = params.existingStudent?.deactivatedAt ?? null;
  if (params.existingStudent?.status !== 'inativo' && params.values.status === 'inativo') {
    deactivatedAt = today;
  } else if (params.values.status === 'ativo') {
    deactivatedAt = null;
  }

  const normalizedEmail = (params.values.email || params.targetUser.email).trim().toLowerCase();
  const resolvedPoloId = params.values.poloId || '';
  const resolvedProfessorId = params.values.professorId || '';

  if (existingSnap.exists()) {
    const existingPhoto =
      (existingSnap.data().photoUrl as string | null | undefined) ??
      params.existingStudent?.photoUrl ??
      null;
    const resolvedFallbackPhoto = !existingPhoto ? params.targetUser.photoUrl ?? null : null;
    batch.update(studentRef, {
      uid: params.targetUser.uid,
      memberRole: params.targetUser.role,
      fullName: params.values.fullName.trim(),
      email: normalizedEmail,
      phone: params.values.phone.trim(),
      birthDate: params.values.birthDate,
      gender:
        params.values.gender === 'masculino' || params.values.gender === 'feminino'
          ? params.values.gender
          : null,
      emergencyContact: params.values.emergencyContact.trim(),
      poloId: resolvedPoloId,
      professorId: resolvedProfessorId,
      status: params.values.status,
      approvalStatus,
      currentBelt: params.values.currentBelt,
      stripes: params.values.stripes,
      currentBeltDate: params.values.currentBeltDate,
      paymentStatus: params.values.paymentStatus,
      dueDay: params.values.dueDay || BILLING_DUE_DAY,
      enrolledAt: params.values.enrolledAt || today,
      deactivatedAt,
      ...(resolvedFallbackPhoto ? { photoUrl: resolvedFallbackPhoto } : {}),
      updatedAt: serverTimestamp(),
    });

    if (!isStaff && params.existingStudent) {
      const wasActive = params.existingStudent.status === 'ativo';
      const willBeActive = params.values.status === 'ativo';
      const poloChanged = params.existingStudent.poloId !== resolvedPoloId;

      if (poloChanged) {
        if (wasActive && params.existingStudent.poloId) {
          const prevPoloRef = doc(firestore, 'polos', params.existingStudent.poloId);
          const prevPoloSnap = await getDoc(prevPoloRef);
          if (prevPoloSnap.exists()) {
            batch.update(prevPoloRef, { activeStudentsCount: increment(-1) });
          }
        }
        if (willBeActive && resolvedPoloId) {
          const nextPoloRef = doc(firestore, 'polos', resolvedPoloId);
          const nextPoloSnap = await getDoc(nextPoloRef);
          if (nextPoloSnap.exists()) {
            batch.update(nextPoloRef, { activeStudentsCount: increment(1) });
          }
        }
      } else if (wasActive !== willBeActive && resolvedPoloId) {
        const poloRef = doc(firestore, 'polos', resolvedPoloId);
        const poloSnap = await getDoc(poloRef);
        if (poloSnap.exists()) {
          batch.update(poloRef, {
            activeStudentsCount: increment(willBeActive ? 1 : -1),
          });
        }
      }
    }
  } else {
    const initial = computeInitialAccessOnEnrollment(new Date());
    const isBolsista =
      isAlwaysExemptAdmin ||
      params.values.paymentStatus === 'bolsista' ||
      Boolean(params.targetUser.billingExempt);
    const accessValidUntil =
      params.targetUser.accessValidUntil ??
      (isBolsista ? null : Timestamp.fromDate(initial.accessValidUntil));

    batch.set(studentRef, {
      uid: params.targetUser.uid,
      memberRole: params.targetUser.role,
      fullName: params.values.fullName.trim(),
      email: normalizedEmail,
      phone: params.values.phone.trim(),
      birthDate: params.values.birthDate,
      gender:
        params.values.gender === 'masculino' || params.values.gender === 'feminino'
          ? params.values.gender
          : null,
      emergencyContact: params.values.emergencyContact.trim(),
      poloId: resolvedPoloId,
      professorId: resolvedProfessorId,
      status: params.values.status,
      approvalStatus,
      currentBelt: params.values.currentBelt,
      stripes: params.values.stripes,
      currentBeltDate: params.values.currentBeltDate,
      classesSinceLastBelt: params.existingStudent?.classesSinceLastBelt ?? 0,
      totalClasses: params.existingStudent?.totalClasses ?? 0,
      lastCheckInDate: params.existingStudent?.lastCheckInDate ?? null,
      paymentStatus: isBolsista ? 'bolsista' : params.values.paymentStatus,
      dueDay: params.values.dueDay || params.targetUser.dueDay || BILLING_DUE_DAY,
      billingMode:
        params.targetUser.billingMode ?? (isBolsista ? 'bolsista' : 'mp_mensal_pix'),
      billingExempt: isBolsista,
      accessValidUntil,
      enrolledAt: params.values.enrolledAt || today,
      deactivatedAt,
      photoUrl: params.existingStudent?.photoUrl ?? params.targetUser.photoUrl ?? null,
      weightKg: params.existingStudent?.weightKg ?? null,
      heightCm: params.existingStudent?.heightCm ?? null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const existingHistorySnap = await getDocs(
      collection(firestore, 'students', docId, 'beltHistory'),
    );
    if (existingHistorySnap.empty) {
      const historyRef = doc(collection(firestore, 'students', docId, 'beltHistory'));
      batch.set(historyRef, {
        belt: params.values.currentBelt,
        stripes: params.values.stripes,
        date: params.values.currentBeltDate,
        awardedBy: params.awardedByUid,
        awardedByName: params.awardedByName,
        notes: 'Graduação registrada na ficha do integrante',
      });
    }

    if (!isStaff && params.values.status === 'ativo' && resolvedPoloId) {
      const poloRef = doc(firestore, 'polos', resolvedPoloId);
      const poloSnap = await getDoc(poloRef);
      if (poloSnap.exists()) {
        batch.update(poloRef, { activeStudentsCount: increment(1) });
      }
    }
  }

  await batch.commit();

  const updatedSnap = await getDoc(studentRef);
  if (updatedSnap.exists()) {
    return mapStudent(updatedSnap.id, updatedSnap.data());
  }
  return mapStudent(docId, {
    uid: params.targetUser.uid,
    memberRole: params.targetUser.role,
    fullName: params.values.fullName.trim(),
    email: normalizedEmail,
    phone: params.values.phone.trim(),
    birthDate: params.values.birthDate,
    emergencyContact: params.values.emergencyContact.trim(),
    poloId: resolvedPoloId,
    professorId: resolvedProfessorId,
    status: params.values.status,
    approvalStatus,
    currentBelt: params.values.currentBelt,
    stripes: params.values.stripes,
    currentBeltDate: params.values.currentBeltDate,
    paymentStatus: params.values.paymentStatus,
    dueDay: params.values.dueDay || BILLING_DUE_DAY,
    enrolledAt: params.values.enrolledAt || today,
    deactivatedAt,
  });
}

export interface RestoreMemberHistoryResult {
  student: Student;
  recoveredItems: string[];
  missingFields: string[];
}

function timestampToIsoDate(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    return value.slice(0, 10);
  }
  if (value instanceof Timestamp) {
    return value.toDate().toISOString().slice(0, 10);
  }
  if (typeof (value as { toDate?: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString().slice(0, 10);
  }
  return null;
}

/**
 * Varre o Firestore em busca de histórico remanescente de um integrante
 * (beltHistory em subcoleções órfãs ou atuais, presenças, pagamentos, solicitações,
 * documentos duplicados por e-mail/uid e users/{uid}) e reconstrói a ficha sem
 * sobrescrever dados válidos já preenchidos manualmente.
 */
export async function restoreMemberProfileFromHistory(params: {
  targetUser: UserProfile;
  existingStudent: Student | null;
}): Promise<RestoreMemberHistoryResult> {
  const firestore = getDb();
  const today = getTodayDateString();
  const targetUid = params.targetUser.uid;
  const normalizedEmail = params.targetUser.email.trim().toLowerCase();
  const activeDocId = params.existingStudent?.id ?? targetUid;

  const candidateDocIds = new Set<string>([activeDocId, targetUid]);
  const secondaryStudents: Student[] = [];

  // 1. Procura fichas associadas ao mesmo uid ou e-mail
  try {
    const byUidSnap = await getDocs(
      query(collection(firestore, 'students'), where('uid', '==', targetUid)),
    );
    byUidSnap.docs.forEach((d) => {
      candidateDocIds.add(d.id);
      if (d.id !== activeDocId) {
        secondaryStudents.push(mapStudent(d.id, d.data()));
      }
    });
  } catch {
    // Segue com as demais fontes
  }

  if (normalizedEmail) {
    try {
      const byEmailSnap = await getDocs(
        query(collection(firestore, 'students'), where('email', '==', normalizedEmail)),
      );
      byEmailSnap.docs.forEach((d) => {
        candidateDocIds.add(d.id);
        if (d.id !== activeDocId && !secondaryStudents.some((s) => s.id === d.id)) {
          secondaryStudents.push(mapStudent(d.id, d.data()));
        }
      });
    } catch {
      // Segue com as demais fontes
    }
  }

  // 2. Varre presenças, pagamentos e solicitações por studentUid / payerUid para descobrir IDs históricos
  const attendanceMap = new Map<
    string,
    { date: string; poloId: string; studentId: string }
  >();
  const paymentRecords: Array<{
    referenceMonth: string;
    status: PaymentStatus;
    poloId: string;
    studentId: string;
  }> = [];

  const collectAttendances = async (field: 'studentUid' | 'studentId', val: string) => {
    try {
      const snap = await getDocs(
        query(collection(firestore, 'attendances'), where(field, '==', val)),
      );
      snap.docs.forEach((d) => {
        const data = d.data();
        const attDate = String(data.date ?? '');
        const attPoloId = String(data.poloId ?? '');
        const attStudentId = String(data.studentId ?? '');
        if (attStudentId) candidateDocIds.add(attStudentId);
        if (attDate) {
          attendanceMap.set(d.id, {
            date: attDate,
            poloId: attPoloId,
            studentId: attStudentId,
          });
        }
      });
    } catch {
      // Ignora consulta sem permissão/resultado
    }
  };

  const collectPayments = async (
    field: 'studentUid' | 'payerUid' | 'studentId',
    val: string,
  ) => {
    try {
      const snap = await getDocs(
        query(collection(firestore, 'payments'), where(field, '==', val)),
      );
      snap.docs.forEach((d) => {
        const data = d.data();
        const payStudentId = String(data.studentId ?? '');
        if (payStudentId) candidateDocIds.add(payStudentId);
        paymentRecords.push({
          referenceMonth: String(data.referenceMonth ?? ''),
          status: (data.status as PaymentStatus) ?? 'pendente',
          poloId: String(data.poloId ?? ''),
          studentId: payStudentId,
        });
      });
    } catch {
      // Ignora consulta sem permissão/resultado
    }
  };

  await collectAttendances('studentUid', targetUid);
  await collectPayments('studentUid', targetUid);
  await collectPayments('payerUid', targetUid);

  try {
    const reqSnap = await getDocs(
      query(collection(firestore, 'checkInRequests'), where('studentUid', '==', targetUid)),
    );
    reqSnap.docs.forEach((d) => {
      const reqStudentId = String(d.data().studentId ?? '');
      if (reqStudentId) candidateDocIds.add(reqStudentId);
    });
  } catch {
    // Ignora se não houver solicitações
  }

  // Consulta também por cada studentId descoberto (ex: documento antigo antes de ser excluído)
  for (const candId of Array.from(candidateDocIds)) {
    await collectAttendances('studentId', candId);
    await collectPayments('studentId', candId);
  }

  // 3. Coleta subcoleção beltHistory de TODOS os IDs candidatos (inclusive subcoleções órfãs!)
  const activeHistoryKeys = new Set<string>();
  const allBeltHistory: Array<BeltHistoryEntry & { sourceDocId: string }> = [];

  for (const candId of Array.from(candidateDocIds)) {
    try {
      const histSnap = await getDocs(
        query(
          collection(firestore, 'students', candId, 'beltHistory'),
          orderBy('date', 'desc'),
        ),
      );
      histSnap.docs.forEach((d) => {
        const data = d.data();
        const entry: BeltHistoryEntry & { sourceDocId: string } = {
          id: d.id,
          belt: (data.belt as BeltColor) ?? 'branca',
          stripes: Number(data.stripes ?? 0),
          date: String(data.date ?? ''),
          awardedBy: String(data.awardedBy ?? ''),
          awardedByName: data.awardedByName ? String(data.awardedByName) : undefined,
          notes: data.notes ? String(data.notes) : undefined,
          sourceDocId: candId,
        };
        const dedupeKey = `${entry.belt}|${entry.stripes}|${entry.date}`;
        if (candId === activeDocId) {
          activeHistoryKeys.add(dedupeKey);
        }
        allBeltHistory.push(entry);
      });
    } catch {
      // Subcoleção inexistente ou sem acesso
    }
  }

  // Ordena histórico consolidado do mais recente para o mais antigo (desempatando pela ordem da faixa)
  const beltRank: Record<BeltColor, number> = {
    branca: 0,
    cinza: 1,
    amarela: 2,
    laranja: 3,
    verde: 4,
    azul: 5,
    roxa: 6,
    marrom: 7,
    preta: 8,
  };
  allBeltHistory.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    if (beltRank[a.belt] !== beltRank[b.belt]) return beltRank[b.belt] - beltRank[a.belt];
    return b.stripes - a.stripes;
  });

  // 4. Lê o documento mais atualizado de users/{uid}
  let freshUser: UserProfile = params.targetUser;
  try {
    const userSnap = await getDoc(doc(firestore, 'users', targetUid));
    if (userSnap.exists()) {
      const u = userSnap.data();
      freshUser = {
        ...params.targetUser,
        name: String(u.name ?? params.targetUser.name),
        email: String(u.email ?? params.targetUser.email),
        photoUrl: (u.photoUrl as string | null) ?? params.targetUser.photoUrl ?? null,
        poloIds: Array.isArray(u.poloIds) ? (u.poloIds as string[]) : params.targetUser.poloIds,
        createdAt: (u.createdAt as UserProfile['createdAt']) ?? params.targetUser.createdAt,
        paymentStatus: (u.paymentStatus as PaymentStatus | undefined) ?? params.targetUser.paymentStatus,
        billingMode: (u.billingMode as BillingMode | undefined) ?? params.targetUser.billingMode,
        billingExempt:
          u.billingExempt !== undefined ? Boolean(u.billingExempt) : params.targetUser.billingExempt,
        accessValidUntil:
          (u.accessValidUntil as UserProfile['accessValidUntil']) ??
          params.targetUser.accessValidUntil,
      };
    }
  } catch {
    // Usa targetUser recebido
  }

  const base = params.existingStudent;
  const pickSecondary = <K extends keyof Student>(
    key: K,
    predicate: (val: Student[K]) => boolean,
  ): Student[K] | undefined => {
    for (const sec of secondaryStudents) {
      if (predicate(sec[key])) return sec[key];
    }
    return undefined;
  };

  const recoveredItems: string[] = [];

  // Contato e dados cadastrais de eventual ficha duplicada
  const existingPhone = base?.phone?.trim() || '';
  const recoveredPhone =
    existingPhone ||
    pickSecondary('phone', (v) => Boolean(v && v.trim()))?.trim() ||
    '';
  if (!existingPhone && recoveredPhone) {
    recoveredItems.push('telefone de contato');
  }

  const isPlaceholderBirthDate = (d: string | undefined) => !d || d === '2000-01-01';
  const existingBirth = base?.birthDate || '';
  const recoveredBirth = !isPlaceholderBirthDate(existingBirth)
    ? existingBirth
    : pickSecondary('birthDate', (v) => !isPlaceholderBirthDate(v)) || existingBirth || '';
  if (isPlaceholderBirthDate(existingBirth) && !isPlaceholderBirthDate(recoveredBirth)) {
    recoveredItems.push('data de nascimento');
  }

  const existingEmergency = base?.emergencyContact?.trim() || '';
  const recoveredEmergency =
    existingEmergency ||
    pickSecondary('emergencyContact', (v) => Boolean(v && v.trim()))?.trim() ||
    '';
  if (!existingEmergency && recoveredEmergency) {
    recoveredItems.push('contato de emergência');
  }

  const recoveredWeight =
    base?.weightKg ?? pickSecondary('weightKg', (v) => v !== null && v !== undefined) ?? null;
  const recoveredHeight =
    base?.heightCm ?? pickSecondary('heightCm', (v) => v !== null && v !== undefined) ?? null;
  if (base?.weightKg == null && recoveredWeight != null) recoveredItems.push('peso');
  if (base?.heightCm == null && recoveredHeight != null) recoveredItems.push('altura');

  const recoveredPhoto =
    base?.photoUrl ||
    freshUser.photoUrl ||
    pickSecondary('photoUrl', (v) => Boolean(v)) ||
    null;
  if (!base?.photoUrl && recoveredPhoto) {
    recoveredItems.push('foto de perfil');
  }

  // Graduação mais recente via beltHistory ou ficha secundária
  const latestHistory = allBeltHistory[0] ?? null;
  let resolvedBelt: BeltColor = base?.currentBelt ?? 'branca';
  let resolvedStripes: number = base?.stripes ?? 0;
  let resolvedBeltDate: string = base?.currentBeltDate || today;

  if (latestHistory) {
    const historyIsHigherOrMoreComplete =
      !base ||
      beltRank[latestHistory.belt] > beltRank[resolvedBelt] ||
      (latestHistory.belt === resolvedBelt && latestHistory.stripes > resolvedStripes) ||
      (latestHistory.belt === resolvedBelt &&
        latestHistory.stripes === resolvedStripes &&
        latestHistory.date &&
        latestHistory.date !== resolvedBeltDate);

    if (historyIsHigherOrMoreComplete) {
      resolvedBelt = latestHistory.belt;
      resolvedStripes = latestHistory.stripes;
      resolvedBeltDate = latestHistory.date || resolvedBeltDate;
      recoveredItems.push(
        `graduação (${latestHistory.belt} · ${latestHistory.stripes} grau(s))`,
      );
    }
  } else {
    const secBelt = secondaryStudents.find(
      (s) => beltRank[s.currentBelt] > beltRank[resolvedBelt] || s.stripes > resolvedStripes,
    );
    if (secBelt) {
      resolvedBelt = secBelt.currentBelt;
      resolvedStripes = secBelt.stripes;
      resolvedBeltDate = secBelt.currentBeltDate || resolvedBeltDate;
      recoveredItems.push(`graduação (${secBelt.currentBelt} · ${secBelt.stripes} grau(s))`);
    }
  }

  // Frequência via attendances
  const allAttendances = Array.from(attendanceMap.values()).sort((a, b) =>
    b.date.localeCompare(a.date),
  );
  const totalFromAttendances = allAttendances.length;
  const classesSinceBeltFromAttendances = resolvedBeltDate
    ? allAttendances.filter((a) => a.date >= resolvedBeltDate).length
    : totalFromAttendances;
  const latestCheckIn = allAttendances[0]?.date ?? base?.lastCheckInDate ?? null;

  const resolvedTotalClasses = Math.max(base?.totalClasses ?? 0, totalFromAttendances);
  const resolvedClassesSinceBelt = Math.max(
    base?.classesSinceLastBelt ?? 0,
    classesSinceBeltFromAttendances,
  );
  if (totalFromAttendances > (base?.totalClasses ?? 0)) {
    recoveredItems.push(`${totalFromAttendances} presença(s) registrada(s)`);
  }

  // Polo via ficha atual, user.poloIds, presenças ou pagamentos
  const resolvedPoloId =
    base?.poloId ||
    freshUser.poloIds[0] ||
    allAttendances.find((a) => a.poloId)?.poloId ||
    paymentRecords.find((p) => p.poloId)?.poloId ||
    pickSecondary('poloId', (v) => Boolean(v)) ||
    '';
  if (!base?.poloId && resolvedPoloId) {
    recoveredItems.push('polo vinculado');
  }

  const resolvedProfessorId =
    base?.professorId || pickSecondary('professorId', (v) => Boolean(v)) || '';

  // Data de matrícula (menor data encontrada entre createdAt, presenças, beltHistory e ficha)
  const dateCandidates = [
    base?.enrolledAt,
    timestampToIsoDate(freshUser.createdAt),
    allAttendances[allAttendances.length - 1]?.date,
    allBeltHistory[allBeltHistory.length - 1]?.date,
    pickSecondary('enrolledAt', (v) => Boolean(v)),
  ].filter((d): d is string => Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d)));
  dateCandidates.sort();
  const resolvedEnrolledAt = dateCandidates[0] || today;
  if (base?.enrolledAt && resolvedEnrolledAt < base.enrolledAt) {
    recoveredItems.push(`data de matrícula (${resolvedEnrolledAt})`);
  }

  // Status de pagamento
  paymentRecords.sort((a, b) => b.referenceMonth.localeCompare(a.referenceMonth));
  const isExemptRole = freshUser.role === 'admin' || freshUser.role === 'developer';
  const resolvedPaymentStatus: PaymentStatus =
    isExemptRole || freshUser.billingExempt
      ? 'bolsista'
      : base?.paymentStatus && base.paymentStatus !== 'pendente'
        ? base.paymentStatus
        : paymentRecords[0]?.status || freshUser.paymentStatus || 'pendente';

  // Persiste ficha restaurada + copia eventuais entradas órfãs de beltHistory para a ficha ativa
  const studentRef = doc(firestore, 'students', activeDocId);
  const existingSnap = await getDoc(studentRef);
  const batch = writeBatch(firestore);

  const restoredFields = {
    uid: targetUid,
    memberRole: freshUser.role,
    fullName: (base?.fullName || freshUser.name).trim(),
    email: normalizedEmail,
    phone: recoveredPhone,
    birthDate: recoveredBirth,
    emergencyContact: recoveredEmergency,
    poloId: resolvedPoloId,
    professorId: resolvedProfessorId,
    status: base?.status ?? ('ativo' as const),
    approvalStatus: base?.approvalStatus ?? ('aprovado' as const),
    currentBelt: resolvedBelt,
    stripes: resolvedStripes,
    currentBeltDate: resolvedBeltDate,
    classesSinceLastBelt: resolvedClassesSinceBelt,
    totalClasses: resolvedTotalClasses,
    lastCheckInDate: latestCheckIn,
    paymentStatus: resolvedPaymentStatus,
    dueDay: base?.dueDay || freshUser.dueDay || BILLING_DUE_DAY,
    billingMode:
      base?.billingMode ??
      freshUser.billingMode ??
      (isExemptRole ? 'bolsista' : 'mp_mensal_pix'),
    billingExempt: base?.billingExempt ?? freshUser.billingExempt ?? isExemptRole,
    accessValidUntil: base?.accessValidUntil ?? freshUser.accessValidUntil ?? null,
    enrolledAt: resolvedEnrolledAt,
    deactivatedAt: base?.deactivatedAt ?? null,
    photoUrl: recoveredPhoto,
    weightKg: recoveredWeight,
    heightCm: recoveredHeight,
    updatedAt: serverTimestamp(),
  };

  if (existingSnap.exists()) {
    batch.update(studentRef, restoredFields);
  } else {
    batch.set(studentRef, {
      ...restoredFields,
      createdAt: serverTimestamp(),
    });
  }

  let copiedHistoryCount = 0;
  for (const entry of allBeltHistory) {
    if (entry.sourceDocId === activeDocId) continue;
    const dedupeKey = `${entry.belt}|${entry.stripes}|${entry.date}`;
    if (activeHistoryKeys.has(dedupeKey)) continue;
    activeHistoryKeys.add(dedupeKey);
    copiedHistoryCount += 1;
    const newHistRef = doc(collection(firestore, 'students', activeDocId, 'beltHistory'));
    batch.set(newHistRef, {
      belt: entry.belt,
      stripes: entry.stripes,
      date: entry.date,
      awardedBy: entry.awardedBy || targetUid,
      awardedByName: entry.awardedByName || 'Histórico restaurado',
      notes: entry.notes || 'Graduação recuperada do histórico anterior',
    });
  }
  if (copiedHistoryCount > 0) {
    recoveredItems.push(`${copiedHistoryCount} registro(s) de histórico de graduação`);
  }

  await batch.commit();

  const missingFields: string[] = [];
  if (!recoveredPhone) missingFields.push('Telefone / WhatsApp');
  if (isPlaceholderBirthDate(recoveredBirth)) missingFields.push('Data de nascimento');
  if (!recoveredEmergency && isMinorFromBirthDate(recoveredBirth)) {
    missingFields.push('Contato de emergência');
  }
  if (!recoveredPhoto) missingFields.push('Foto de perfil');

  const finalSnap = await getDoc(studentRef);
  const finalStudent = finalSnap.exists()
    ? mapStudent(finalSnap.id, finalSnap.data())
    : mapStudent(activeDocId, restoredFields);

  return {
    student: finalStudent,
    recoveredItems,
    missingFields,
  };
}
