import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  getDismissedSessionNoticeId,
  getMuralLastSeenMs,
  getMuralNoticeTimestampMs,
  isNoticeExpired,
  setDismissedSessionNoticeId,
  setMuralLastSeenMs,
  subscribeUserMuralNotices,
} from '../services/mural';
import type { MuralNotice } from '../types/models';
import { useAuth } from './AuthContext';

interface MuralContextValue {
  notices: MuralNotice[];
  latestNotice: MuralNotice | null;
  unreadCount: number;
  loading: boolean;
  entryPopupNotice: MuralNotice | null;
  dismissEntryPopup: (markRead?: boolean) => void;
  markAllSeen: () => void;
}

const MuralContext = createContext<MuralContextValue | null>(null);

export function MuralProvider({ children }: { children: ReactNode }) {
  const { userProfile, studentProfile } = useAuth();
  const [rawNotices, setRawNotices] = useState<MuralNotice[]>([]);
  const [loading, setLoading] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [lastSeenMs, setLastSeenMs] = useState(0);
  const [dismissedSessionId, setDismissedSessionId] = useState<string | null>(null);

  const userProfileRef = useRef(userProfile);
  const studentProfileRef = useRef(studentProfile);
  userProfileRef.current = userProfile;
  studentProfileRef.current = studentProfile;

  const userUid = userProfile?.uid ?? '';
  const userRole = userProfile?.role ?? null;
  const userActive = userProfile?.active === true;
  const userPoloIdsKey = (userProfile?.poloIds ?? []).filter(Boolean).slice().sort().join('|');
  const studentId = studentProfile?.id ?? '';
  const studentPoloId = studentProfile?.poloId ?? '';
  const studentStatus = studentProfile?.status ?? null;

  const canAccessMural =
    Boolean(userUid) &&
    userActive &&
    (userRole !== 'aluno' || studentStatus === 'ativo');

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const currentUser = userProfileRef.current;
    const currentStudent = studentProfileRef.current;
    if (!canAccessMural || !currentUser) {
      setRawNotices([]);
      setLoading(false);
      setLastSeenMs(0);
      setDismissedSessionId(null);
      return;
    }

    setLoading(true);
    setNowMs(Date.now());
    setLastSeenMs(getMuralLastSeenMs(currentUser.uid));
    setDismissedSessionId(getDismissedSessionNoticeId(currentUser.uid));

    const unsub = subscribeUserMuralNotices(
      currentUser,
      currentStudent,
      (list) => {
        setRawNotices(list);
        setLoading(false);
      },
      () => {
        setLoading(false);
      },
    );

    return () => unsub();
  }, [canAccessMural, userUid, userRole, userActive, userPoloIdsKey, studentId, studentPoloId, studentStatus]);

  const notices = useMemo(
    () => rawNotices.filter((n) => !isNoticeExpired(n, nowMs)),
    [rawNotices, nowMs],
  );

  const latestNotice = notices[0] ?? null;

  const unreadCount = useMemo(() => {
    if (!canAccessMural) return 0;
    return notices.filter((n) => {
      const ts = getMuralNoticeTimestampMs(n);
      return ts === 0 ? lastSeenMs === 0 : ts > lastSeenMs;
    }).length;
  }, [canAccessMural, notices, lastSeenMs]);

  const entryPopupNotice = useMemo(() => {
    if (!canAccessMural || !latestNotice) return null;
    if (dismissedSessionId === latestNotice.id) return null;
    return latestNotice;
  }, [canAccessMural, latestNotice, dismissedSessionId]);

  const markAllSeen = useCallback(() => {
    if (!userProfile?.uid) return;
    const newestMs = Math.max(
      Date.now(),
      ...notices.map((n) => getMuralNoticeTimestampMs(n)),
    );
    setMuralLastSeenMs(userProfile.uid, newestMs);
    setLastSeenMs(newestMs);
    if (latestNotice) {
      setDismissedSessionNoticeId(userProfile.uid, latestNotice.id);
      setDismissedSessionId(latestNotice.id);
    }
  }, [userProfile?.uid, notices, latestNotice]);

  const dismissEntryPopup = useCallback(
    (markRead = true) => {
      if (!userProfile?.uid || !latestNotice) return;
      setDismissedSessionNoticeId(userProfile.uid, latestNotice.id);
      setDismissedSessionId(latestNotice.id);
      if (markRead) {
        const ts = Math.max(Date.now(), getMuralNoticeTimestampMs(latestNotice));
        setMuralLastSeenMs(userProfile.uid, ts);
        setLastSeenMs(ts);
      }
    },
    [userProfile?.uid, latestNotice],
  );

  const value = useMemo<MuralContextValue>(
    () => ({
      notices,
      latestNotice,
      unreadCount,
      loading,
      entryPopupNotice,
      dismissEntryPopup,
      markAllSeen,
    }),
    [
      notices,
      latestNotice,
      unreadCount,
      loading,
      entryPopupNotice,
      dismissEntryPopup,
      markAllSeen,
    ],
  );

  return <MuralContext.Provider value={value}>{children}</MuralContext.Provider>;
}

export function useMural(): MuralContextValue {
  const ctx = useContext(MuralContext);
  if (!ctx) {
    throw new Error('useMural deve ser utilizado dentro de MuralProvider.');
  }
  return ctx;
}
