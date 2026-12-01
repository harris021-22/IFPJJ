import {
  addDoc,
  collection,
  deleteDoc,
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
import type { ClassSchedule, UserProfile } from '../types/models';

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
  professor: UserProfile,
): Promise<string> {
  const firestore = getDb();
  const sortedDays = [...new Set(values.daysOfWeek)].sort((a, b) => a - b);
  const ref = await addDoc(collection(firestore, 'classSchedules'), {
    poloId,
    professorId: professor.uid,
    professorName: professor.name,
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
): Promise<void> {
  const firestore = getDb();
  const sortedDays = [...new Set(values.daysOfWeek)].sort((a, b) => a - b);
  await updateDoc(doc(firestore, 'classSchedules', scheduleId), {
    title: values.title.trim(),
    daysOfWeek: sortedDays,
    startTime: values.startTime,
    endTime: values.endTime,
    active: values.active,
    updatedAt: serverTimestamp(),
  });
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
