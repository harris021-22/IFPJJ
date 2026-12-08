import {
  addDoc,
  arrayRemove,
  collection,
  doc,
  documentId,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { PoloFormValues } from '../schemas/polo';
import type { Polo, ProfessorSummary, UserProfile } from '../types/models';

function getDb() {
  if (!db) throw new Error('Firebase Firestore não inicializado.');
  return db;
}

function mapPolo(id: string, data: Record<string, unknown>): Polo {
  return {
    id,
    name: String(data.name ?? ''),
    address: String(data.address ?? ''),
    notes: (data.notes as string | null) ?? null,
    isBillingExempt: Boolean(data.isBillingExempt ?? false),
    monthlyFee:
      data.monthlyFee !== undefined && data.monthlyFee !== null
        ? Number(data.monthlyFee)
        : null,
    active: Boolean(data.active ?? true),
    professorIds: Array.isArray(data.professorIds) ? (data.professorIds as string[]) : [],
    professorSummaries: Array.isArray(data.professorSummaries)
      ? (data.professorSummaries as ProfessorSummary[])
      : [],
    monitorIds: Array.isArray(data.monitorIds) ? (data.monitorIds as string[]) : [],
    activeStudentsCount: Number(data.activeStudentsCount ?? 0),
    createdAt: (data.createdAt as Polo['createdAt']) ?? null,
  };
}

const ACTIVE_POLOS_CACHE_TTL_MS = 5 * 60 * 1000;
let activePolosCache: { fetchedAt: number; items: Polo[] } | null = null;

export function clearActivePolosCache(): void {
  activePolosCache = null;
}

export async function listPolos(): Promise<Polo[]> {
  const firestore = getDb();
  const q = query(collection(firestore, 'polos'), orderBy('name', 'asc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => mapPolo(d.id, d.data()));
}

export async function listActivePolos(forceRefresh = false): Promise<Polo[]> {
  if (
    !forceRefresh &&
    activePolosCache &&
    Date.now() - activePolosCache.fetchedAt < ACTIVE_POLOS_CACHE_TTL_MS
  ) {
    return activePolosCache.items;
  }
  const firestore = getDb();
  const q = query(
    collection(firestore, 'polos'),
    where('active', '==', true),
    orderBy('name', 'asc'),
  );
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => mapPolo(d.id, d.data()));
  activePolosCache = { fetchedAt: Date.now(), items };
  return items;
}

export async function getPolosByIds(ids: string[]): Promise<Polo[]> {
  if (ids.length === 0) return [];
  const firestore = getDb();
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 10) {
    chunks.push(ids.slice(i, i + 10));
  }
  const results: Polo[] = [];
  for (const chunk of chunks) {
    const q = query(collection(firestore, 'polos'), where(documentId(), 'in', chunk));
    const snap = await getDocs(q);
    results.push(...snap.docs.map((d) => mapPolo(d.id, d.data())));
  }
  return results.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

function buildProfessorSummaries(
  professorIds: string[],
  professors: UserProfile[],
): ProfessorSummary[] {
  const map = new Map(professors.map((p) => [p.uid, p.name]));
  return professorIds.map((uid) => ({
    uid,
    name: map.get(uid) ?? 'Professor',
  }));
}

export async function createPolo(
  values: PoloFormValues,
  allProfessors: UserProfile[],
): Promise<string> {
  const firestore = getDb();
  const professorSummaries = buildProfessorSummaries(values.professorIds, allProfessors);
  const isBillingExempt = Boolean(values.isBillingExempt ?? false);
  const monthlyFee = isBillingExempt
    ? 0
    : typeof values.monthlyFee === 'number' && Number.isFinite(values.monthlyFee)
      ? values.monthlyFee
      : null;

  const docRef = await addDoc(collection(firestore, 'polos'), {
    name: values.name,
    address: values.address,
    notes: values.notes?.trim() || null,
    isBillingExempt,
    monthlyFee,
    active: values.active,
    professorIds: values.professorIds,
    professorSummaries,
    monitorIds: [],
    activeStudentsCount: 0,
    createdAt: serverTimestamp(),
  });

  // Garante vínculo bidirecional no poloIds dos professores selecionados
  if (values.professorIds.length > 0) {
    const batch = writeBatch(firestore);
    for (const profId of values.professorIds) {
      const prof = allProfessors.find((p) => p.uid === profId);
      if (prof && !prof.poloIds.includes(docRef.id)) {
        batch.update(doc(firestore, 'users', profId), {
          poloIds: [...prof.poloIds, docRef.id],
        });
      }
    }
    await batch.commit();
  }

  clearActivePolosCache();
  return docRef.id;
}

export async function updatePolo(
  poloId: string,
  values: PoloFormValues,
  allProfessors: UserProfile[],
  previousProfessorIds: string[],
): Promise<void> {
  const firestore = getDb();
  const professorSummaries = buildProfessorSummaries(values.professorIds, allProfessors);
  const isBillingExempt = Boolean(values.isBillingExempt ?? false);
  const monthlyFee = isBillingExempt
    ? 0
    : typeof values.monthlyFee === 'number' && Number.isFinite(values.monthlyFee)
      ? values.monthlyFee
      : null;

  await updateDoc(doc(firestore, 'polos', poloId), {
    name: values.name,
    address: values.address,
    notes: values.notes?.trim() || null,
    isBillingExempt,
    monthlyFee,
    active: values.active,
    professorIds: values.professorIds,
    professorSummaries,
  });

  const added = values.professorIds.filter((id) => !previousProfessorIds.includes(id));
  const removed = previousProfessorIds.filter((id) => !values.professorIds.includes(id));

  if (added.length > 0 || removed.length > 0) {
    const batch = writeBatch(firestore);
    for (const profId of added) {
      const prof = allProfessors.find((p) => p.uid === profId);
      if (prof && !prof.poloIds.includes(poloId)) {
        batch.update(doc(firestore, 'users', profId), {
          poloIds: [...prof.poloIds, poloId],
        });
      }
    }
    for (const profId of removed) {
      const prof = allProfessors.find((p) => p.uid === profId);
      if (prof && prof.poloIds.includes(poloId)) {
        batch.update(doc(firestore, 'users', profId), {
          poloIds: prof.poloIds.filter((id) => id !== poloId),
        });
      }
    }
    await batch.commit();
  }
  clearActivePolosCache();
}

export async function deletePolo(poloId: string): Promise<void> {
  const firestore = getDb();

  // Localiza todos os usuários (professores, monitores, etc.) vinculados a este polo
  const usersSnap = await getDocs(
    query(collection(firestore, 'users'), where('poloIds', 'array-contains', poloId)),
  );

  // Localiza alunos vinculados a este polo para limpar a referência órfã
  const studentsSnap = await getDocs(
    query(collection(firestore, 'students'), where('poloId', '==', poloId)),
  );

  // Localiza horários de aula vinculados a este polo
  const schedulesSnap = await getDocs(
    query(collection(firestore, 'classSchedules'), where('poloId', '==', poloId)),
  );

  const batch = writeBatch(firestore);

  for (const userDoc of usersSnap.docs) {
    batch.update(userDoc.ref, {
      poloIds: arrayRemove(poloId),
    });
  }

  for (const studentDoc of studentsSnap.docs) {
    batch.update(studentDoc.ref, {
      poloId: '',
      professorId: '',
      updatedAt: serverTimestamp(),
    });
  }

  for (const scheduleDoc of schedulesSnap.docs) {
    batch.delete(scheduleDoc.ref);
  }

  batch.delete(doc(firestore, 'polos', poloId));
  await batch.commit();
  clearActivePolosCache();
}

/**
 * Remove automaticamente IDs de polos que já foram excluídos do cadastro de usuários.
 */
export async function cleanupOrphanPoloIds(
  users: UserProfile[],
  validPolos: Polo[],
  canEditAdmins: boolean,
): Promise<UserProfile[]> {
  const validSet = new Set(validPolos.map((p) => p.id));
  const firestore = getDb();
  const batch = writeBatch(firestore);
  let hasUpdates = false;

  const cleanedUsers = users.map((user) => {
    if (!user.poloIds || user.poloIds.length === 0) return user;
    const filtered = user.poloIds.filter((pid) => validSet.has(pid));
    if (filtered.length === user.poloIds.length) return user;

    const canUpdateDoc =
      user.role !== 'developer' && (canEditAdmins || user.role !== 'admin');
    if (canUpdateDoc) {
      batch.update(doc(firestore, 'users', user.uid), { poloIds: filtered });
      hasUpdates = true;
    }

    return { ...user, poloIds: filtered };
  });

  if (hasUpdates) {
    await batch.commit();
  }

  return cleanedUsers;
}
