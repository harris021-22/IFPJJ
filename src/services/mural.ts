import {
  Timestamp,
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type Query,
  type Unsubscribe,
} from 'firebase/firestore';
import { toDateSafe } from '../lib/dates';
import { db } from '../lib/firebase';
import type {
  MuralNotice,
  MuralNoticeCategory,
  MuralNoticeScope,
  Student,
  UserProfile,
  UserRole,
} from '../types/models';

export const MURAL_NOTICE_TTL_HOURS = 72;
export const MURAL_NOTICE_TTL_MS = MURAL_NOTICE_TTL_HOURS * 60 * 60 * 1000;

const MURAL_LAST_SEEN_KEY = 'ifpjj_mural_last_seen_ms';
const MURAL_SESSION_DISMISSED_KEY = 'ifpjj_mural_session_dismissed_id';

function getDb() {
  if (!db) throw new Error('Firebase Firestore não inicializado.');
  return db;
}

function mapMuralNotice(id: string, data: Record<string, unknown>): MuralNotice {
  return {
    id,
    title: String(data.title ?? 'Aviso IFPJJ'),
    body: String(data.body ?? ''),
    category: (data.category as MuralNoticeCategory) ?? 'announcement',
    scope: (data.scope as MuralNoticeScope) ?? 'all',
    poloId: (data.poloId as string | null) ?? null,
    poloName: (data.poloName as string | null) ?? null,
    targetUid: (data.targetUid as string | null) ?? null,
    imageUrl: (data.imageUrl as string | null) ?? null,
    imagePath: (data.imagePath as string | null) ?? null,
    url: String(data.url ?? '/mural'),
    authorName: String(data.authorName ?? 'IFPJJ'),
    authorUid: (data.authorUid as string | null) ?? null,
    createdAt: (data.createdAt as MuralNotice['createdAt']) ?? null,
    expiresAt: (data.expiresAt as MuralNotice['expiresAt']) ?? null,
  };
}

export function getMuralNoticeTimestampMs(notice: Pick<MuralNotice, 'createdAt'>): number {
  const date = toDateSafe(notice.createdAt);
  return date ? date.getTime() : 0;
}

export function isNoticeExpired(
  notice: Pick<MuralNotice, 'createdAt' | 'expiresAt'>,
  nowMs = Date.now(),
): boolean {
  const expiresDate = toDateSafe(notice.expiresAt);
  if (expiresDate) {
    return expiresDate.getTime() <= nowMs;
  }
  const createdMs = getMuralNoticeTimestampMs(notice);
  if (createdMs === 0) return false;
  return nowMs - createdMs >= MURAL_NOTICE_TTL_MS;
}

export function sortMuralNoticesDesc(items: MuralNotice[]): MuralNotice[] {
  return [...items].sort((a, b) => {
    const diff = getMuralNoticeTimestampMs(b) - getMuralNoticeTimestampMs(a);
    if (diff !== 0) return diff;
    return b.id.localeCompare(a.id);
  });
}

export function resolveUserActivePoloIds(
  user: Pick<UserProfile, 'role' | 'poloIds'>,
  student: Pick<Student, 'poloId' | 'status'> | null | undefined,
): string[] {
  if (user.role === 'aluno') {
    return student?.status === 'ativo' && student.poloId ? [student.poloId] : [];
  }
  const set = new Set((user.poloIds || []).filter(Boolean));
  if (student?.status === 'ativo' && student.poloId) {
    set.add(student.poloId);
  }
  return Array.from(set);
}

/**
 * Regra determinística de visibilidade no Mural de Avisos (com validade de 72h):
 * - Expira automaticamente após 72 horas
 * - `all`: todo mundo ativo vê
 * - `polo`: somente quem pertence àquele polo específico (`poloId`) vê
 * - `professors`: somente professores veem
 * - `staff`: professores e monitores veem
 * - `students`: somente alunos veem
 * - `user`: somente o destinatário `targetUid` vê
 */
export function isNoticeVisibleToUser(
  notice: Pick<MuralNotice, 'scope' | 'poloId' | 'targetUid' | 'createdAt' | 'expiresAt'>,
  user: Pick<UserProfile, 'uid' | 'role' | 'poloIds' | 'active'>,
  student: Pick<Student, 'poloId' | 'status'> | null | undefined = null,
  nowMs = Date.now(),
): boolean {
  if (!user.active) return false;
  if (user.role === 'aluno' && student?.status !== 'ativo') return false;
  if (isNoticeExpired(notice, nowMs)) return false;

  switch (notice.scope) {
    case 'all':
      return true;
    case 'students':
      return user.role === 'aluno';
    case 'professors':
      return user.role === 'professor';
    case 'staff':
      return user.role === 'professor' || user.role === 'monitor';
    case 'polo': {
      if (!notice.poloId) return false;
      const userPolos = resolveUserActivePoloIds(user, student);
      return userPolos.includes(notice.poloId);
    }
    case 'polo_monitors': {
      if (!notice.poloId || user.role !== 'monitor') return false;
      const userPolos = resolveUserActivePoloIds(user, student);
      return userPolos.includes(notice.poloId);
    }
    case 'user':
      return Boolean(notice.targetUid && notice.targetUid === user.uid);
    default:
      return false;
  }
}

export function subscribeUserMuralNotices(
  user: UserProfile,
  student: Student | null,
  onChange: (notices: MuralNotice[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const firestore = getDb();
  const activePoloIds = resolveUserActivePoloIds(user, student);
  // Filtro de 72h direto na consulta para economizar tráfego e leituras no Firestore
  const cutoffTimestamp = Timestamp.fromMillis(Date.now() - MURAL_NOTICE_TTL_MS);

  const buckets = new Map<string, MuralNotice[]>();
  const publish = () => {
    const nowMs = Date.now();
    const merged = new Map<string, MuralNotice>();
    for (const list of buckets.values()) {
      for (const item of list) {
        if (isNoticeVisibleToUser(item, user, student, nowMs)) {
          merged.set(item.id, item);
        }
      }
    }
    onChange(sortMuralNoticesDesc(Array.from(merged.values())).slice(0, 40));
  };

  const queries: Array<{ key: string; q: Query }> = [
    {
      key: 'all',
      q: query(
        collection(firestore, 'muralNotices'),
        where('scope', '==', 'all'),
        where('createdAt', '>=', cutoffTimestamp),
        orderBy('createdAt', 'desc'),
        limit(20),
      ),
    },
    {
      key: 'user',
      q: query(
        collection(firestore, 'muralNotices'),
        where('scope', '==', 'user'),
        where('targetUid', '==', user.uid),
        where('createdAt', '>=', cutoffTimestamp),
        orderBy('createdAt', 'desc'),
        limit(10),
      ),
    },
  ];

  if (user.role === 'aluno') {
    queries.push({
      key: 'students',
      q: query(
        collection(firestore, 'muralNotices'),
        where('scope', '==', 'students'),
        where('createdAt', '>=', cutoffTimestamp),
        orderBy('createdAt', 'desc'),
        limit(20),
      ),
    });
  } else if (user.role === 'professor') {
    queries.push(
      {
        key: 'professors',
        q: query(
          collection(firestore, 'muralNotices'),
          where('scope', '==', 'professors'),
          where('createdAt', '>=', cutoffTimestamp),
          orderBy('createdAt', 'desc'),
          limit(20),
        ),
      },
      {
        key: 'staff',
        q: query(
          collection(firestore, 'muralNotices'),
          where('scope', '==', 'staff'),
          where('createdAt', '>=', cutoffTimestamp),
          orderBy('createdAt', 'desc'),
          limit(20),
        ),
      },
    );
  } else if (user.role === 'monitor') {
    queries.push({
      key: 'staff',
      q: query(
        collection(firestore, 'muralNotices'),
        where('scope', '==', 'staff'),
        where('createdAt', '>=', cutoffTimestamp),
        orderBy('createdAt', 'desc'),
        limit(20),
      ),
    });
  }

  if (activePoloIds.length > 0) {
    const canQueryByPoloId =
      user.role !== 'aluno' || (Boolean(student) && student!.id === user.uid);

    if (canQueryByPoloId) {
      for (const poloId of activePoloIds) {
        queries.push({
          key: `polo_${poloId}`,
          q: query(
            collection(firestore, 'muralNotices'),
            where('scope', '==', 'polo'),
            where('poloId', '==', poloId),
            where('createdAt', '>=', cutoffTimestamp),
            orderBy('createdAt', 'desc'),
            limit(20),
          ),
        });
        if (user.role === 'monitor') {
          queries.push({
            key: `polo_monitors_${poloId}`,
            q: query(
              collection(firestore, 'muralNotices'),
              where('scope', '==', 'polo_monitors'),
              where('poloId', '==', poloId),
              where('createdAt', '>=', cutoffTimestamp),
              orderBy('createdAt', 'desc'),
              limit(20),
            ),
          });
        }
      }
    } else {
      queries.push({
        key: 'polo_targeted',
        q: query(
          collection(firestore, 'muralNotices'),
          where('targetUids', 'array-contains', user.uid),
          where('createdAt', '>=', cutoffTimestamp),
          orderBy('createdAt', 'desc'),
          limit(20),
        ),
      });
    }
  }

  const unsubs = queries.map(({ key, q }) =>
    onSnapshot(
      q,
      (snap) => {
        buckets.set(
          key,
          snap.docs.map((d) => mapMuralNotice(d.id, d.data())),
        );
        publish();
      },
      (err) => {
        if (onError) onError(err);
      },
    ),
  );

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}

export function getMuralLastSeenMs(uid: string): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(`${MURAL_LAST_SEEN_KEY}_${uid}`);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function setMuralLastSeenMs(uid: string, timestampMs: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${MURAL_LAST_SEEN_KEY}_${uid}`, String(timestampMs));
  } catch {
    // Ignora falha de storage
  }
}

export function getDismissedSessionNoticeId(uid: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(`${MURAL_SESSION_DISMISSED_KEY}_${uid}`);
  } catch {
    return null;
  }
}

export function setDismissedSessionNoticeId(uid: string, noticeId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(`${MURAL_SESSION_DISMISSED_KEY}_${uid}`, noticeId);
  } catch {
    // Ignora falha de storage
  }
}

export function resolveNoticeTargetPath(rawUrl: string | undefined, role: UserRole): string | null {
  if (
    !rawUrl ||
    rawUrl === '/' ||
    rawUrl === '/mural' ||
    rawUrl === '/aluno' ||
    rawUrl === '/aluno/checkin'
  ) {
    return null;
  }
  if (role !== 'aluno' && rawUrl.startsWith('/aluno')) {
    return '/professor/horarios';
  }
  if (role === 'admin' && rawUrl === '/minha-mensalidade') {
    return '/admin/financeiro';
  }
  return rawUrl;
}
