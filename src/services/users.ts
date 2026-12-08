import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BILLING_DUE_DAY,
  computeInitialAccessOnEnrollment,
  isPayingRole,
} from '../lib/billing';
import { getTodayDateString } from '../lib/dates';
import {
  createSecondaryAuthUser,
  db,
  tryCallDeleteUserPermanently,
} from '../lib/firebase';
import { tryCancelActiveMpSubscription } from './billing';
import type { CreateStaffUserValues, UpdateStaffUserValues } from '../schemas/polo';
import type {
  BeltColor,
  BillingMode,
  NotificationPreferences,
  PaymentStatus,
  Polo,
  UserProfile,
  UserRole,
} from '../types/models';

export function isStaffOnlyRole(role: UserRole | null | undefined): boolean {
  return role === 'professor' || role === 'admin' || role === 'developer';
}

function getDb() {
  if (!db) throw new Error('Firebase Firestore não inicializado.');
  return db;
}

export function mapUserProfile(uid: string, data: Record<string, unknown>): UserProfile {
  const rawPrefs = data.notificationPreferences;
  let notificationPreferences: NotificationPreferences | null = null;
  if (rawPrefs && typeof rawPrefs === 'object') {
    const prefsObj = rawPrefs as Record<string, unknown>;
    notificationPreferences = {
      payments: Boolean(prefsObj.payments ?? true),
      schedules: Boolean(prefsObj.schedules ?? true),
    };
  }

  return {
    uid,
    name: String(data.name ?? ''),
    email: String(data.email ?? ''),
    role: (data.role as UserRole) ?? 'aluno',
    poloIds: Array.isArray(data.poloIds) ? (data.poloIds as string[]) : [],
    active: Boolean(data.active ?? true),
    photoUrl: (data.photoUrl as string | null) ?? null,
    notificationPreferences,
    planId: (data.planId as string | null) ?? null,
    planName: (data.planName as string | null) ?? null,
    subscriptionId: (data.subscriptionId as string | null) ?? null,
    billingMode: (data.billingMode as BillingMode | undefined) ?? undefined,
    billingExempt:
      data.billingExempt !== undefined ? Boolean(data.billingExempt) : undefined,
    scholarshipGrantedBy: (data.scholarshipGrantedBy as string | null) ?? null,
    scholarshipReason: (data.scholarshipReason as string | null) ?? null,
    paymentStatus: (data.paymentStatus as PaymentStatus | undefined) ?? undefined,
    dueDay: data.dueDay !== undefined ? Number(data.dueDay) : BILLING_DUE_DAY,
    accessValidUntil: (data.accessValidUntil as UserProfile['accessValidUntil']) ?? null,
    manualAccessOverrideUntil:
      (data.manualAccessOverrideUntil as UserProfile['manualAccessOverrideUntil']) ?? null,
    createdAt: (data.createdAt as UserProfile['createdAt']) ?? null,
    updatedAt: (data.updatedAt as UserProfile['updatedAt']) ?? null,
  };
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const firestore = getDb();
  const snap = await getDoc(doc(firestore, 'users', uid));
  if (!snap.exists()) return null;
  return mapUserProfile(snap.id, snap.data());
}

export async function updateUserPhoto(uid: string, photoUrl: string | null): Promise<void> {
  const firestore = getDb();
  await updateDoc(doc(firestore, 'users', uid), {
    photoUrl,
    updatedAt: serverTimestamp(),
  });
}

export async function updateUserNotificationPreferences(
  uid: string,
  prefs: NotificationPreferences,
): Promise<void> {
  const firestore = getDb();
  await updateDoc(doc(firestore, 'users', uid), {
    notificationPreferences: {
      payments: prefs.payments,
      schedules: prefs.schedules,
    },
    updatedAt: serverTimestamp(),
  });
}

export async function ensureStudentUserProfile(params: {
  uid: string;
  name: string;
  email: string;
}): Promise<UserProfile> {
  const firestore = getDb();
  const ref = doc(firestore, 'users', params.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    return mapUserProfile(snap.id, snap.data());
  }

  const initial = computeInitialAccessOnEnrollment(new Date());
  const profileData = {
    name: params.name.trim() || 'Aluno IFPJJ',
    email: params.email.trim().toLowerCase(),
    role: 'aluno' as const,
    poloIds: [] as string[],
    active: true,
    billingMode: 'mp_mensal_pix' as const,
    billingExempt: false,
    paymentStatus: 'pendente' as const,
    dueDay: BILLING_DUE_DAY,
    accessValidUntil: Timestamp.fromDate(initial.accessValidUntil),
    createdAt: serverTimestamp(),
  };
  await setDoc(ref, profileData);
  return {
    uid: params.uid,
    name: profileData.name,
    email: profileData.email,
    role: 'aluno',
    poloIds: [],
    active: true,
    billingMode: 'mp_mensal_pix',
    billingExempt: false,
    paymentStatus: 'pendente',
    dueDay: BILLING_DUE_DAY,
    accessValidUntil: profileData.accessValidUntil,
    createdAt: new Date().toISOString(),
  };
}

export async function listUsersByRole(role: UserRole): Promise<UserProfile[]> {
  const firestore = getDb();
  const q = query(collection(firestore, 'users'), where('role', '==', role));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => mapUserProfile(d.id, d.data()))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export async function listAllUsers(): Promise<UserProfile[]> {
  const firestore = getDb();
  const q = query(collection(firestore, 'users'), orderBy('name', 'asc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => mapUserProfile(d.id, d.data()));
}

export async function listMonitorsByPolo(poloId: string): Promise<UserProfile[]> {
  const firestore = getDb();
  // Lê os UIDs via polos/{poloId}.monitorIds e busca cada perfil por getUserProfile (allow get),
  // evitando a limitação do query-planner do Firestore com hasAny() em list queries de users.
  const poloSnap = await getDoc(doc(firestore, 'polos', poloId));
  const monitorIds =
    poloSnap.exists() && Array.isArray(poloSnap.data().monitorIds)
      ? (poloSnap.data().monitorIds as string[])
      : [];

  if (monitorIds.length === 0) {
    return [];
  }

  const profiles = await Promise.all(
    monitorIds.map((uid) => getUserProfile(uid).catch(() => null)),
  );

  return profiles
    .filter(
      (profile): profile is UserProfile =>
        profile !== null && profile.role === 'monitor' && profile.poloIds.includes(poloId),
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export async function listProfessorsByPolo(poloId: string): Promise<UserProfile[]> {
  const firestore = getDb();
  const poloSnap = await getDoc(doc(firestore, 'polos', poloId));
  if (!poloSnap.exists()) return [];

  const poloData = poloSnap.data();
  const rawProfIds = Array.isArray(poloData.professorIds)
    ? (poloData.professorIds as string[])
    : [];
  const rawSummaries = Array.isArray(poloData.professorSummaries)
    ? (poloData.professorSummaries as Array<{ uid?: string; name?: string }>)
    : [];

  const uidSet = new Set<string>();
  rawProfIds.forEach((uid) => {
    if (typeof uid === 'string' && uid) uidSet.add(uid);
  });
  rawSummaries.forEach((s) => {
    if (s && typeof s.uid === 'string' && s.uid) uidSet.add(s.uid);
  });

  if (uidSet.size === 0) {
    return [];
  }

  const profiles = await Promise.all(
    Array.from(uidSet).map((uid) => getUserProfile(uid).catch(() => null)),
  );

  return profiles
    .filter(
      (profile): profile is UserProfile =>
        profile !== null &&
        profile.active &&
        (profile.role === 'professor' ||
          profile.role === 'admin' ||
          profile.role === 'developer') &&
        profile.poloIds.includes(poloId),
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/**
 * Cria uma conta de Professor, Admin ou Developer no Auth (via app secundário)
 * e grava em users/{uid} + sincroniza polos selecionados.
 */
export async function createStaffAccount(
  values: CreateStaffUserValues,
  allPolos: Polo[],
  profileExtras?: {
    phone?: string;
    currentBelt?: BeltColor;
    stripes?: number;
  },
): Promise<string> {
  const firestore = getDb();
  const newUid = await createSecondaryAuthUser(
    values.email.trim().toLowerCase(),
    values.password,
    values.name,
  );

  const batch = writeBatch(firestore);
  const paying = isPayingRole(values.role);
  const initial = computeInitialAccessOnEnrollment(new Date());
  batch.set(doc(firestore, 'users', newUid), {
    name: values.name.trim(),
    email: values.email.trim().toLowerCase(),
    role: values.role,
    poloIds: values.poloIds,
    active: values.active,
    billingMode: paying ? 'mp_mensal_pix' : 'bolsista',
    billingExempt: !paying,
    paymentStatus: paying ? 'pendente' : 'isento',
    dueDay: BILLING_DUE_DAY,
    accessValidUntil: paying ? Timestamp.fromDate(initial.accessValidUntil) : null,
    createdAt: serverTimestamp(),
  });

  if (values.role === 'professor' || values.role === 'admin') {
    for (const poloId of values.poloIds) {
      const polo = allPolos.find((p) => p.id === poloId);
      if (polo) {
        const nextSummaries = [
          ...polo.professorSummaries.filter((s) => s.uid !== newUid),
          { uid: newUid, name: values.name.trim() },
        ];
        batch.update(doc(firestore, 'polos', poloId), {
          professorIds: arrayUnion(newUid),
          professorSummaries: nextSummaries,
        });
      }
    }
  } else if (values.role === 'monitor') {
    for (const poloId of values.poloIds) {
      batch.update(doc(firestore, 'polos', poloId), {
        monitorIds: arrayUnion(newUid),
      });
    }
  }

  await batch.commit();

  // Garante criação imediata da ficha completa (faixa, grau, contato) para todo integrante
  await ensureMemberRecord({
    uid: newUid,
    fullName: values.name.trim(),
    email: values.email.trim().toLowerCase(),
    role: values.role,
    previousRole: values.role,
    poloId: values.poloIds[0] ?? '',
    professorId: '',
    defaultBelt: profileExtras?.currentBelt ?? (values.role === 'professor' ? 'preta' : 'branca'),
    defaultStripes: profileExtras?.stripes ?? 0,
    phone: profileExtras?.phone ?? '',
  });

  return newUid;
}

/**
 * Atualiza usuário (inclusive promoção/rebaixamento entre aluno, monitor, professor, admin, developer)
 * e sincroniza referências de professorIds/professorSummaries e monitorIds nos polos.
 */
export async function updateStaffAccount(
  targetUser: UserProfile,
  values: UpdateStaffUserValues,
  allPolos: Polo[],
  options?: {
    demoteStudentPoloId?: string;
    demoteStudentProfessorId?: string;
  },
): Promise<void> {
  const firestore = getDb();
  const batch = writeBatch(firestore);
  const trimmedName = values.name.trim();
  const normalizedPoloIds =
    values.role === 'professor' || values.role === 'monitor' || values.role === 'admin'
      ? values.poloIds
      : [];

  batch.update(doc(firestore, 'users', targetUser.uid), {
    name: trimmedName,
    role: values.role,
    poloIds: normalizedPoloIds,
    active: values.active,
  });

  const prevProfPolos =
    targetUser.role === 'professor' || targetUser.role === 'admin' ? targetUser.poloIds : [];
  const nextProfPolos =
    values.role === 'professor' || values.role === 'admin' ? normalizedPoloIds : [];
  const prevMonitorPolos = targetUser.role === 'monitor' ? targetUser.poloIds : [];
  const nextMonitorPolos = values.role === 'monitor' ? normalizedPoloIds : [];

  const affectedPoloIds = new Set([
    ...prevProfPolos,
    ...nextProfPolos,
    ...prevMonitorPolos,
    ...nextMonitorPolos,
  ]);

  for (const poloId of affectedPoloIds) {
    const polo = allPolos.find((p) => p.id === poloId);
    if (!polo) continue;

    const updates: Record<string, unknown> = {};
    const wasProf = prevProfPolos.includes(poloId);
    const isProf = nextProfPolos.includes(poloId);
    const wasMon = prevMonitorPolos.includes(poloId);
    const isMon = nextMonitorPolos.includes(poloId);

    if (isProf && (!wasProf || trimmedName !== targetUser.name)) {
      updates.professorIds = arrayUnion(targetUser.uid);
      updates.professorSummaries = [
        ...polo.professorSummaries.filter((s) => s.uid !== targetUser.uid),
        { uid: targetUser.uid, name: trimmedName },
      ];
    } else if (wasProf && !isProf) {
      updates.professorIds = arrayRemove(targetUser.uid);
      updates.professorSummaries = polo.professorSummaries.filter(
        (s) => s.uid !== targetUser.uid,
      );
    }

    if (isMon && !wasMon) {
      updates.monitorIds = arrayUnion(targetUser.uid);
    } else if (wasMon && !isMon) {
      updates.monitorIds = arrayRemove(targetUser.uid);
    }

    if (Object.keys(updates).length > 0) {
      batch.update(doc(firestore, 'polos', poloId), updates);
    }
  }

  await batch.commit();

  // PRESERVA 100% da ficha (faixa, graus, telefone, contato, histórico, aulas) ao promover ou rebaixar.
  // Nunca exclui students/{uid}; apenas sincroniza memberRole, nome e polo se alterado.
  const targetPoloId =
    values.role === 'aluno'
      ? options?.demoteStudentPoloId ?? ''
      : normalizedPoloIds[0] ?? '';

  await ensureMemberRecord({
    uid: targetUser.uid,
    fullName: trimmedName,
    email: targetUser.email,
    role: values.role,
    previousRole: targetUser.role,
    poloId: targetPoloId,
    professorId: options?.demoteStudentProfessorId ?? '',
    photoUrl: targetUser.photoUrl ?? null,
  });
}

async function ensureMemberRecord(params: {
  uid: string;
  fullName: string;
  email: string;
  role: UserRole;
  previousRole: UserRole;
  poloId?: string;
  professorId?: string;
  defaultBelt?: BeltColor;
  defaultStripes?: number;
  phone?: string;
  photoUrl?: string | null;
}): Promise<void> {
  const firestore = getDb();
  const targetPoloId = params.poloId ?? '';
  const targetProfessorId = params.professorId ?? '';

  const directRef = doc(firestore, 'students', params.uid);
  const directSnap = await getDoc(directRef);
  let existingDocId: string | null = directSnap.exists() ? directSnap.id : null;
  let existingData = directSnap.exists() ? directSnap.data() : null;

  if (!existingDocId) {
    const byUidSnap = await getDocs(
      query(collection(firestore, 'students'), where('uid', '==', params.uid)),
    );
    if (!byUidSnap.empty) {
      existingDocId = byUidSnap.docs[0].id;
      existingData = byUidSnap.docs[0].data();
    }
  }

  const wasStaffOnly = isStaffOnlyRole(params.previousRole);
  const isNowStaffOnly = isStaffOnlyRole(params.role);
  const batch = writeBatch(firestore);

  if (existingDocId && existingData) {
    const prevPoloId = String(existingData.poloId ?? '');
    const nextPoloId = targetPoloId || prevPoloId;
    const updates: Record<string, unknown> = {
      fullName: params.fullName,
      memberRole: params.role,
      updatedAt: serverTimestamp(),
    };
    if (!existingData.photoUrl && params.photoUrl) {
      updates.photoUrl = params.photoUrl;
    }
    if (nextPoloId !== prevPoloId) {
      updates.poloId = nextPoloId;
    }
    if (targetProfessorId) {
      updates.professorId = targetProfessorId;
    }
    batch.update(doc(firestore, 'students', existingDocId), updates);

    // Mantém activeStudentsCount coerente (apenas aluno e monitor contam como alunos do polo)
    if (existingData.status === 'ativo') {
      if (!wasStaffOnly && isNowStaffOnly && prevPoloId) {
        const prevPoloSnap = await getDoc(doc(firestore, 'polos', prevPoloId));
        if (prevPoloSnap.exists()) {
          batch.update(doc(firestore, 'polos', prevPoloId), {
            activeStudentsCount: increment(-1),
          });
        }
      } else if (wasStaffOnly && !isNowStaffOnly && nextPoloId) {
        const nextPoloSnap = await getDoc(doc(firestore, 'polos', nextPoloId));
        if (nextPoloSnap.exists()) {
          batch.update(doc(firestore, 'polos', nextPoloId), {
            activeStudentsCount: increment(1),
          });
        }
      } else if (!wasStaffOnly && !isNowStaffOnly && nextPoloId !== prevPoloId) {
        if (prevPoloId) {
          const prevPoloSnap = await getDoc(doc(firestore, 'polos', prevPoloId));
          if (prevPoloSnap.exists()) {
            batch.update(doc(firestore, 'polos', prevPoloId), {
              activeStudentsCount: increment(-1),
            });
          }
        }
        if (nextPoloId) {
          const nextPoloSnap = await getDoc(doc(firestore, 'polos', nextPoloId));
          if (nextPoloSnap.exists()) {
            batch.update(doc(firestore, 'polos', nextPoloId), {
              activeStudentsCount: increment(1),
            });
          }
        }
      }
    }

    await batch.commit();
    return;
  }

  // Cria ficha inicial apenas se o integrante ainda não tiver documento em students
  const today = getTodayDateString();
  const initialBelt: BeltColor =
    params.defaultBelt ??
    (params.role === 'professor' || params.previousRole === 'professor' ? 'preta' : 'branca');
  const initialStripes = params.defaultStripes ?? 0;
  const paying = isPayingRole(params.role);
  const initialAccess = computeInitialAccessOnEnrollment(new Date());

  batch.set(directRef, {
    uid: params.uid,
    memberRole: params.role,
    fullName: params.fullName,
    email: params.email.trim().toLowerCase(),
    phone: params.phone?.trim() ?? '',
    birthDate: '2000-01-01',
    emergencyContact: '',
    poloId: targetPoloId,
    professorId: targetProfessorId,
    status: 'ativo',
    approvalStatus: 'aprovado',
    currentBelt: initialBelt,
    stripes: initialStripes,
    currentBeltDate: today,
    classesSinceLastBelt: 0,
    totalClasses: 0,
    lastCheckInDate: null,
    paymentStatus: paying ? 'pendente' : 'isento',
    billingMode: paying ? 'mp_mensal_pix' : 'bolsista',
    billingExempt: !paying,
    accessValidUntil: paying ? Timestamp.fromDate(initialAccess.accessValidUntil) : null,
    dueDay: BILLING_DUE_DAY,
    enrolledAt: today,
    deactivatedAt: null,
    photoUrl: params.photoUrl ?? null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (!isNowStaffOnly && targetPoloId) {
    const poloSnap = await getDoc(doc(firestore, 'polos', targetPoloId));
    if (poloSnap.exists()) {
      batch.update(doc(firestore, 'polos', targetPoloId), {
        activeStudentsCount: increment(1),
      });
    }
  }

  await batch.commit();
}

export async function deleteAlunoUserDoc(uid: string): Promise<void> {
  const firestore = getDb();
  const ref = doc(firestore, 'users', uid);
  const snap = await getDoc(ref);
  if (snap.exists() && snap.data().role === 'aluno') {
    await deleteDoc(ref);
  }
}

/**
 * Exclui permanentemente um usuário da equipe (professor/monitor/admin):
 * tenta primeiro via Cloud Function (Firestore + Firebase Auth) e faz fallback no Firestore.
 */
export async function deleteStaffUserPermanently(
  targetUser: UserProfile,
  allPolos: Polo[],
): Promise<{ authDeleted: boolean }> {
  const cfResult = await tryCallDeleteUserPermanently({
    targetUid: targetUser.uid,
    studentId: targetUser.uid,
    email: targetUser.email,
  });
  if (cfResult.usedCloudFunction) {
    return { authDeleted: cfResult.authDeleted };
  }

  const firestore = getDb();
  const batch = writeBatch(firestore);

  for (const poloId of targetUser.poloIds) {
    const polo = allPolos.find((p) => p.id === poloId);
    if (!polo) continue;
    batch.update(doc(firestore, 'polos', poloId), {
      professorIds: arrayRemove(targetUser.uid),
      monitorIds: arrayRemove(targetUser.uid),
      professorSummaries: polo.professorSummaries.filter((s) => s.uid !== targetUser.uid),
    });
  }

  const studentRef = doc(firestore, 'students', targetUser.uid);
  const studentSnap = await getDoc(studentRef);
  if (studentSnap.exists()) {
    batch.delete(studentRef);
  }

  batch.delete(doc(firestore, 'users', targetUser.uid));
  await batch.commit();
  return { authDeleted: false };
}

/**
 * Promove um aluno já cadastrado (com conta users/{uid}) para monitor de um polo.
 */
export async function promoteStudentToMonitor(
  studentUid: string,
  poloId: string,
): Promise<void> {
  const firestore = getDb();
  const batch = writeBatch(firestore);

  batch.update(doc(firestore, 'users', studentUid), {
    role: 'monitor',
    poloIds: [poloId],
    active: true,
  });

  batch.update(doc(firestore, 'polos', poloId), {
    monitorIds: arrayUnion(studentUid),
  });

  await batch.commit();

  const stuRef = doc(firestore, 'students', studentUid);
  const stuSnap = await getDoc(stuRef);
  if (stuSnap.exists()) {
    await updateDoc(stuRef, { memberRole: 'monitor', updatedAt: serverTimestamp() });
  }
}

/**
 * Rebaixa um monitor de um polo (remove do polo; se não tiver outros polos, volta a ser aluno).
 */
export async function demoteMonitorToAluno(
  monitor: UserProfile,
  poloId: string,
): Promise<void> {
  const firestore = getDb();
  const batch = writeBatch(firestore);
  const remainingPolos = monitor.poloIds.filter((id) => id !== poloId);

  if (remainingPolos.length === 0) {
    batch.update(doc(firestore, 'users', monitor.uid), {
      role: 'aluno',
      poloIds: [],
      active: true,
    });
  } else {
    batch.update(doc(firestore, 'users', monitor.uid), {
      role: 'monitor',
      poloIds: remainingPolos,
      active: monitor.active,
    });
  }

  batch.update(doc(firestore, 'polos', poloId), {
    monitorIds: arrayRemove(monitor.uid),
  });

  await batch.commit();

  await ensureMemberRecord({
    uid: monitor.uid,
    fullName: monitor.name,
    email: monitor.email,
    role: remainingPolos.length === 0 ? 'aluno' : 'monitor',
    previousRole: 'monitor',
    poloId: remainingPolos[0] ?? poloId,
    photoUrl: monitor.photoUrl ?? null,
  });
}

export async function createMonitorAccountForPolo(params: {
  name: string;
  email: string;
  password: string;
  poloId: string;
}): Promise<string> {
  const firestore = getDb();
  const newUid = await createSecondaryAuthUser(
    params.email.trim().toLowerCase(),
    params.password,
    params.name,
  );

  const batch = writeBatch(firestore);
  const initial = computeInitialAccessOnEnrollment(new Date());
  batch.set(doc(firestore, 'users', newUid), {
    name: params.name.trim(),
    email: params.email.trim().toLowerCase(),
    role: 'monitor',
    poloIds: [params.poloId],
    active: true,
    billingMode: 'mp_mensal_pix',
    billingExempt: false,
    paymentStatus: 'pendente',
    dueDay: BILLING_DUE_DAY,
    accessValidUntil: Timestamp.fromDate(initial.accessValidUntil),
    createdAt: serverTimestamp(),
  });
  batch.update(doc(firestore, 'polos', params.poloId), {
    monitorIds: arrayUnion(newUid),
  });

  await batch.commit();

  await ensureMemberRecord({
    uid: newUid,
    fullName: params.name.trim(),
    email: params.email.trim().toLowerCase(),
    role: 'monitor',
    previousRole: 'monitor',
    poloId: params.poloId,
  });

  return newUid;
}

export async function toggleUserActive(uid: string, active: boolean): Promise<void> {
  const firestore = getDb();
  if (!active) {
    await tryCancelActiveMpSubscription(uid, 'Conta desativada no sistema IFPJJ.');
  }
  await updateDoc(doc(firestore, 'users', uid), { active, updatedAt: serverTimestamp() });
}
