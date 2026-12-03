import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { auth, db, googleProvider, isFirebaseConfigured } from '../lib/firebase';
import { detachPushTokenOnLogout } from '../services/pushNotifications';
import { getStudentByUidOrEmail, mapStudent } from '../services/students';
import { ensureStudentUserProfile, mapUserProfile } from '../services/users';
import type { Student, UserProfile } from '../types/models';

interface AuthContextValue {
  user: User | null;
  userProfile: UserProfile | null;
  studentProfile: Student | null;
  loading: boolean;
  isConfigured: boolean;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpStudentWithEmail: (name: string, email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshStudentProfile: () => Promise<void>;
  setStudentProfileDirect: (student: Student | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [studentProfile, setStudentProfile] = useState<Student | null>(null);
  const [loading, setLoading] = useState<boolean>(isFirebaseConfigured);

  const loadStudentForUser = useCallback(async (uid: string, email: string | null) => {
    try {
      const student = await getStudentByUidOrEmail(uid, email);
      setStudentProfile(student);
    } catch {
      setStudentProfile(null);
    }
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth || !db) {
      setLoading(false);
      return;
    }

    let unsubUserDoc: (() => void) | null = null;
    let unsubStudentDoc: (() => void) | null = null;
    let authSessionSeq = 0;

    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      authSessionSeq += 1;
      const currentSeq = authSessionSeq;

      if (unsubUserDoc) {
        unsubUserDoc();
        unsubUserDoc = null;
      }
      if (unsubStudentDoc) {
        unsubStudentDoc();
        unsubStudentDoc = null;
      }

      if (!firebaseUser) {
        setUser(null);
        setUserProfile(null);
        setStudentProfile(null);
        setLoading(false);
        return;
      }

      setUser(firebaseUser);
      setLoading(true);

      try {
        // Garante criação do documento users/{uid} caso seja primeiro login Google ou e-mail novo
        await ensureStudentUserProfile({
          uid: firebaseUser.uid,
          name: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Usuário IFPJJ',
          email: firebaseUser.email || '',
        });

        if (currentSeq !== authSessionSeq) return;

        unsubUserDoc = onSnapshot(
          doc(db!, 'users', firebaseUser.uid),
          async (snap) => {
            if (currentSeq !== authSessionSeq) return;

            if (!snap.exists()) {
              setUserProfile(null);
              setStudentProfile(null);
              setLoading(false);
              return;
            }

            const profile = mapUserProfile(snap.id, snap.data());
            setUserProfile(profile);

            // Carrega e sincroniza a ficha do integrante para TODOS os cargos
            // (aluno, monitor, professor, admin e developer)
            if (!unsubStudentDoc) {
              try {
                const found = await getStudentByUidOrEmail(
                  firebaseUser.uid,
                  firebaseUser.email,
                );
                if (currentSeq !== authSessionSeq) return;
                setStudentProfile(found);

                const watchDocId = found?.id ?? firebaseUser.uid;
                unsubStudentDoc = onSnapshot(
                  doc(db!, 'students', watchDocId),
                  (stuSnap) => {
                    if (currentSeq !== authSessionSeq) return;
                    if (stuSnap.exists()) {
                      setStudentProfile(mapStudent(stuSnap.id, stuSnap.data()));
                    } else {
                      setStudentProfile(null);
                    }
                  },
                  () => {
                    // Ignora erro transitório na escuta da ficha
                  },
                );
              } catch {
                if (currentSeq === authSessionSeq) {
                  setStudentProfile(null);
                }
              }
            }
            setLoading(false);
          },
          () => {
            setLoading(false);
          },
        );
      } catch {
        setLoading(false);
      }
    });

    return () => {
      authSessionSeq += 1;
      unsubAuth();
      if (unsubUserDoc) unsubUserDoc();
      if (unsubStudentDoc) unsubStudentDoc();
    };
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    if (!auth) throw new Error('Firebase Auth não configurado.');
    await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  }, []);

  const signUpStudentWithEmail = useCallback(
    async (name: string, email: string, password: string) => {
      if (!auth) throw new Error('Firebase Auth não configurado.');
      const normalizedEmail = email.trim().toLowerCase();
      try {
        const cred = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
        await updateProfile(cred.user, { displayName: name.trim() });
        await ensureStudentUserProfile({
          uid: cred.user.uid,
          name: name.trim(),
          email: normalizedEmail,
        });
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code;
        if (code !== 'auth/email-already-in-use') {
          throw err;
        }

        // Se a conta antiga foi excluída do Firestore e o aluno informou a mesma senha,
        // recria o perfil do zero sem mesclar dados antigos.
        let cred;
        try {
          cred = await signInWithEmailAndPassword(auth, normalizedEmail, password);
        } catch {
          throw err;
        }

        if (db) {
          const existingSnap = await getDoc(doc(db, 'users', cred.user.uid));
          if (existingSnap.exists()) {
            await signOut(auth);
            throw err;
          }
        }

        await updateProfile(cred.user, { displayName: name.trim() });
        await ensureStudentUserProfile({
          uid: cred.user.uid,
          name: name.trim(),
          email: normalizedEmail,
        });
      }
    },
    [],
  );

  const signInWithGoogle = useCallback(async () => {
    if (!auth || !googleProvider) throw new Error('Firebase Auth não configurado.');
    await signInWithPopup(auth, googleProvider);
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    if (!auth) throw new Error('Firebase Auth não configurado.');
    await sendPasswordResetEmail(auth, email.trim().toLowerCase());
  }, []);

  const logout = useCallback(async () => {
    if (!auth) return;
    const currentUid = auth.currentUser?.uid;
    if (currentUid) {
      try {
        await detachPushTokenOnLogout(currentUid);
      } catch {
        // Ignora falha ao desvincular push no logout
      }
    }
    await signOut(auth);
  }, []);

  const refreshStudentProfile = useCallback(async () => {
    if (!user) return;
    await loadStudentForUser(user.uid, user.email);
  }, [user, loadStudentForUser]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      userProfile,
      studentProfile,
      loading,
      isConfigured: isFirebaseConfigured,
      signInWithEmail,
      signUpStudentWithEmail,
      signInWithGoogle,
      sendPasswordReset,
      logout,
      refreshStudentProfile,
      setStudentProfileDirect: setStudentProfile,
    }),
    [
      user,
      userProfile,
      studentProfile,
      loading,
      signInWithEmail,
      signUpStudentWithEmail,
      signInWithGoogle,
      sendPasswordReset,
      logout,
      refreshStudentProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser utilizado dentro de AuthProvider.');
  }
  return ctx;
}
