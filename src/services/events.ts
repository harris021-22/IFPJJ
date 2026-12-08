import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { getTodayDateString } from '../lib/dates';
import { db } from '../lib/firebase';
import { deleteStorageFileByPath, uploadEventImage } from '../lib/media';
import type { CalendarEventFormValues } from '../schemas/event';
import { resolveUserActivePoloIds } from './mural';
import type {
  CalendarEvent,
  CalendarEventCategory,
  Student,
  UserProfile,
} from '../types/models';

export const EVENT_CATEGORY_META: Record<
  CalendarEventCategory,
  { label: string; badgeClass: string }
> = {
  campeonato: {
    label: 'Campeonato',
    badgeClass: 'bg-red-100 text-[#C81E1E]',
  },
  exame_faixa: {
    label: 'Exame de Faixa',
    badgeClass: 'bg-amber-100 text-amber-900',
  },
  seminario: {
    label: 'Seminário / Treinão',
    badgeClass: 'bg-indigo-100 text-indigo-800',
  },
  confraternizacao: {
    label: 'Confraternização',
    badgeClass: 'bg-emerald-100 text-emerald-800',
  },
  feriado: {
    label: 'Feriado / Recesso',
    badgeClass: 'bg-slate-200 text-slate-800',
  },
  outro: {
    label: 'Evento',
    badgeClass: 'bg-blue-100 text-blue-800',
  },
};

export const REMINDER_DAY_OPTIONS: ReadonlyArray<{ days: number; label: string; shortLabel: string }> = [
  { days: 30, label: '30 dias antes', shortLabel: '30d' },
  { days: 15, label: '15 dias antes', shortLabel: '15d' },
  { days: 7, label: '7 dias antes', shortLabel: '7d' },
  { days: 3, label: '3 dias antes', shortLabel: '3d' },
  { days: 1, label: '1 dia antes', shortLabel: '1d' },
  { days: 0, label: 'No dia (08h)', shortLabel: 'No dia' },
];

const CACHE_TTL_MS = 3 * 60 * 1000;
const yearEventsCache = new Map<number, { fetchedAt: number; items: CalendarEvent[] }>();
let upcomingEventsCache: { fetchedAt: number; todayStr: string; items: CalendarEvent[] } | null =
  null;

export function clearCalendarEventsCache(): void {
  yearEventsCache.clear();
  upcomingEventsCache = null;
}

function getDb() {
  if (!db) throw new Error('Firebase Firestore não inicializado.');
  return db;
}

function mapCalendarEvent(id: string, data: Record<string, unknown>): CalendarEvent {
  const daysRaw = Array.isArray(data.reminderDaysBefore) ? data.reminderDaysBefore : [];
  const reminderDaysBefore = [...new Set(daysRaw.map((d) => Number(d)).filter((d) => Number.isInteger(d) && d >= 0))]
    .sort((a, b) => b - a);

  return {
    id,
    title: String(data.title ?? ''),
    description: String(data.description ?? ''),
    date: String(data.date ?? ''),
    endDate: (data.endDate as string | null) ?? null,
    startTime: (data.startTime as string | null) ?? null,
    location: String(data.location ?? ''),
    category: (data.category as CalendarEventCategory) ?? 'outro',
    scope: data.scope === 'polo' ? 'polo' : 'all',
    poloId: (data.poloId as string | null) ?? null,
    poloName: (data.poloName as string | null) ?? null,
    imageUrl: (data.imageUrl as string | null) ?? null,
    imagePath: (data.imagePath as string | null) ?? null,
    reminderEnabled: Boolean(data.reminderEnabled ?? false),
    reminderDaysBefore,
    createdByUid: String(data.createdByUid ?? ''),
    createdByName: String(data.createdByName ?? 'Administrador'),
    createdAt: (data.createdAt as CalendarEvent['createdAt']) ?? null,
    updatedAt: (data.updatedAt as CalendarEvent['updatedAt']) ?? null,
  };
}

/**
 * Calcula quantos dias corridos faltam de `todayStr` até `eventDate` (YYYY-MM-DD).
 * Retorna 0 para hoje, positivo para futuro e negativo para eventos passados.
 */
export function getDaysUntilEvent(
  eventDate: string,
  todayStr = getTodayDateString(),
): number | null {
  const mEvent = /^(\d{4})-(\d{2})-(\d{2})$/.exec(eventDate.trim());
  const mToday = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayStr.trim());
  if (!mEvent || !mToday) return null;
  const eventMs = Date.UTC(Number(mEvent[1]), Number(mEvent[2]) - 1, Number(mEvent[3]), 12);
  const todayMs = Date.UTC(Number(mToday[1]), Number(mToday[2]) - 1, Number(mToday[3]), 12);
  return Math.round((eventMs - todayMs) / 86_400_000);
}

export function isEventVisibleToUser(
  event: Pick<CalendarEvent, 'scope' | 'poloId'>,
  user: Pick<UserProfile, 'role' | 'poloIds' | 'active'>,
  student?: Pick<Student, 'poloId' | 'status'> | null,
): boolean {
  if (!user.active) return false;
  if (user.role === 'admin' || user.role === 'developer') return true;
  if (event.scope === 'all') return true;
  if (!event.poloId) return false;
  const userPoloIds = resolveUserActivePoloIds(user, student);
  return userPoloIds.includes(event.poloId);
}

export async function listCalendarEventsByYear(
  year: number,
  forceRefresh = false,
): Promise<CalendarEvent[]> {
  const now = Date.now();
  const cached = yearEventsCache.get(year);
  if (!forceRefresh && cached && now - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.items;
  }

  const firestore = getDb();
  const q = query(
    collection(firestore, 'calendarEvents'),
    where('date', '>=', `${year}-01-01`),
    where('date', '<=', `${year}-12-31`),
    orderBy('date', 'asc'),
  );
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => mapCalendarEvent(d.id, d.data()));
  yearEventsCache.set(year, { fetchedAt: now, items });
  return items;
}

export async function listUpcomingCalendarEvents(limitCount = 5): Promise<CalendarEvent[]> {
  const todayStr = getTodayDateString();
  const now = Date.now();
  if (
    upcomingEventsCache &&
    upcomingEventsCache.todayStr === todayStr &&
    now - upcomingEventsCache.fetchedAt < CACHE_TTL_MS &&
    upcomingEventsCache.items.length >= limitCount
  ) {
    return upcomingEventsCache.items.slice(0, limitCount);
  }

  const firestore = getDb();
  const q = query(
    collection(firestore, 'calendarEvents'),
    where('date', '>=', todayStr),
    orderBy('date', 'asc'),
    limit(limitCount),
  );
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => mapCalendarEvent(d.id, d.data()));
  upcomingEventsCache = { fetchedAt: now, todayStr, items };
  return items;
}

export async function createCalendarEvent(params: {
  values: CalendarEventFormValues;
  poloName: string | null;
  imageFile: File | null;
  actor: Pick<UserProfile, 'uid' | 'name'>;
}): Promise<CalendarEvent> {
  const firestore = getDb();
  const eventRef = doc(collection(firestore, 'calendarEvents'));

  let uploadedImage: { imageUrl: string; imagePath: string } | null = null;
  if (params.imageFile) {
    uploadedImage = await uploadEventImage(eventRef.id, params.imageFile);
  }

  const sortedDays = [...new Set(params.values.reminderDaysBefore)].sort((a, b) => b - a);
  const payload = {
    title: params.values.title.trim(),
    description: params.values.description.trim(),
    date: params.values.date,
    endDate: params.values.endDate.trim() || null,
    startTime: params.values.startTime.trim() || null,
    location: params.values.location.trim(),
    category: params.values.category,
    scope: params.values.scope,
    poloId: params.values.scope === 'polo' ? params.values.poloId : null,
    poloName: params.values.scope === 'polo' ? params.poloName : null,
    imageUrl: uploadedImage?.imageUrl ?? null,
    imagePath: uploadedImage?.imagePath ?? null,
    reminderEnabled: params.values.reminderEnabled,
    reminderDaysBefore: sortedDays,
    createdByUid: params.actor.uid,
    createdByName: params.actor.name,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await setDoc(eventRef, payload);
  clearCalendarEventsCache();
  return mapCalendarEvent(eventRef.id, payload);
}

export async function updateCalendarEvent(params: {
  previous: CalendarEvent;
  values: CalendarEventFormValues;
  poloName: string | null;
  imageFile: File | null;
  removeImage: boolean;
}): Promise<void> {
  const firestore = getDb();
  let imageUrl = params.removeImage ? null : params.previous.imageUrl ?? null;
  let imagePath = params.removeImage ? null : params.previous.imagePath ?? null;

  if (params.imageFile) {
    const uploaded = await uploadEventImage(params.previous.id, params.imageFile);
    imageUrl = uploaded.imageUrl;
    imagePath = uploaded.imagePath;
  } else if (params.removeImage && params.previous.imagePath) {
    await deleteStorageFileByPath(params.previous.imagePath);
  }

  const sortedDays = [...new Set(params.values.reminderDaysBefore)].sort((a, b) => b - a);
  await updateDoc(doc(firestore, 'calendarEvents', params.previous.id), {
    title: params.values.title.trim(),
    description: params.values.description.trim(),
    date: params.values.date,
    endDate: params.values.endDate.trim() || null,
    startTime: params.values.startTime.trim() || null,
    location: params.values.location.trim(),
    category: params.values.category,
    scope: params.values.scope,
    poloId: params.values.scope === 'polo' ? params.values.poloId : null,
    poloName: params.values.scope === 'polo' ? params.poloName : null,
    imageUrl,
    imagePath,
    reminderEnabled: params.values.reminderEnabled,
    reminderDaysBefore: sortedDays,
    updatedAt: serverTimestamp(),
  });

  clearCalendarEventsCache();
}

export async function deleteCalendarEvent(event: CalendarEvent): Promise<void> {
  const firestore = getDb();
  await deleteDoc(doc(firestore, 'calendarEvents', event.id));
  if (event.imagePath) {
    await deleteStorageFileByPath(event.imagePath);
  }
  clearCalendarEventsCache();
}
