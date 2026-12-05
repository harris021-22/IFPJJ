import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import type { ClassScheduleFormValues } from '../schemas/schedule';
import type { ClassSchedule, ClassScheduleCancellation, UserProfile } from '../types/models';

function getDb() {
  if (!db) throw new Error('Firebase Firestore não inicializado.');
  return db;
}

function mapSchedule(id: string, data: Record<string, unknown>): ClassSchedule {
  const days = Array.isArray(data.daysOfWeek)
    ? (data.daysOfWeek as unknown[])
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
        .sort((a, b) => a - b)
    : [];

  const rawCancelled =
    data.cancelledDates && typeof data.cancelledDates === 'object'
      ? (data.cancelledDates as Record<string, unknown>)
      : {};
  const cancelledDates: Record<string, ClassScheduleCancellation> = {};
  for (const [dateKey, val] of Object.entries(rawCancelled)) {
    if (!val || typeof val !== 'object') continue;
    const item = val as Record<string, unknown>;
    cancelledDates[dateKey] = {
      reason: (item.reason as string | null) ?? null,
      cancelledBy: String(item.cancelledBy ?? ''),
      cancelledByName: String(item.cancelledByName ?? 'Professor'),
      cancelledAt: (item.cancelledAt as string | null) ?? null,
    };
  }

  return {
    id,
    poloId: String(data.poloId ?? ''),
    professorId: String(data.professorId ?? ''),
    professorName: String(data.professorName ?? 'Professor'),
    title: String(data.title ?? 'Aula de Jiu-Jitsu'),
    daysOfWeek: days,
    startTime: String(data.startTime ?? '19:00'),
    endTime: String(data.endTime ?? '20:30'),
    active: Boolean(data.active ?? true),
    cancelledDates,
    createdAt: (data.createdAt as ClassSchedule['createdAt']) ?? null,
    updatedAt: (data.updatedAt as ClassSchedule['updatedAt']) ?? null,
  };
}

function sortSchedules(items: ClassSchedule[]): ClassSchedule[] {
  return [...items].sort((a, b) => {
    const startCmp = a.startTime.localeCompare(b.startTime);
    if (startCmp !== 0) return startCmp;
    return a.title.localeCompare(b.title, 'pt-BR');
  });
}

export async function listClassSchedulesByPolo(poloId: string): Promise<ClassSchedule[]> {
  if (!poloId) return [];
  const firestore = getDb();
  const q = query(collection(firestore, 'classSchedules'), where('poloId', '==', poloId));
  const snap = await getDocs(q);
  return sortSchedules(snap.docs.map((d) => mapSchedule(d.id, d.data())));
}

export function subscribeClassSchedulesByPolo(
  poloId: string,
  onChange: (items: ClassSchedule[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const firestore = getDb();
  const q = query(collection(firestore, 'classSchedules'), where('poloId', '==', poloId));
  return onSnapshot(
    q,
    (snap) => {
      onChange(sortSchedules(snap.docs.map((d) => mapSchedule(d.id, d.data()))));
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

export async function createClassSchedule(
  poloId: string,
  values: ClassScheduleFormValues,
  responsibleProfessor: { uid: string; name: string },
): Promise<string> {
  const firestore = getDb();
  const sortedDays = [...new Set(values.daysOfWeek)].sort((a, b) => a - b);
  const ref = await addDoc(collection(firestore, 'classSchedules'), {
    poloId,
    professorId: responsibleProfessor.uid,
    professorName: responsibleProfessor.name,
    title: values.title.trim(),
    daysOfWeek: sortedDays,
    startTime: values.startTime,
    endTime: values.endTime,
    active: values.active,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateClassSchedule(
  scheduleId: string,
  values: ClassScheduleFormValues,
  responsibleProfessor?: { uid: string; name: string } | null,
): Promise<void> {
  const firestore = getDb();
  const sortedDays = [...new Set(values.daysOfWeek)].sort((a, b) => a - b);
  const payload: Record<string, unknown> = {
    title: values.title.trim(),
    daysOfWeek: sortedDays,
    startTime: values.startTime,
    endTime: values.endTime,
    active: values.active,
    updatedAt: serverTimestamp(),
  };
  if (responsibleProfessor) {
    payload.professorId = responsibleProfessor.uid;
    payload.professorName = responsibleProfessor.name;
  }
  await updateDoc(doc(firestore, 'classSchedules', scheduleId), payload);
}

export async function toggleClassScheduleActive(
  scheduleId: string,
  active: boolean,
): Promise<void> {
  const firestore = getDb();
  await updateDoc(doc(firestore, 'classSchedules', scheduleId), {
    active,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteClassSchedule(scheduleId: string): Promise<void> {
  const firestore = getDb();
  await deleteDoc(doc(firestore, 'classSchedules', scheduleId));
}

export async function cancelClassScheduleForDate(
  scheduleId: string,
  date: string,
  actor: Pick<UserProfile, 'uid' | 'name'>,
  reason?: string,
): Promise<void> {
  const firestore = getDb();
  const payload: ClassScheduleCancellation = {
    reason: reason?.trim() || null,
    cancelledBy: actor.uid,
    cancelledByName: actor.name,
    cancelledAt: new Date().toISOString(),
  };
  await updateDoc(doc(firestore, 'classSchedules', scheduleId), {
    [`cancelledDates.${date}`]: payload,
    updatedAt: serverTimestamp(),
  });
}

export async function restoreClassScheduleForDate(
  scheduleId: string,
  date: string,
): Promise<void> {
  const firestore = getDb();
  await updateDoc(doc(firestore, 'classSchedules', scheduleId), {
    [`cancelledDates.${date}`]: deleteField(),
    updatedAt: serverTimestamp(),
  });
}
