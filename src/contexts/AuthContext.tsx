import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  fetchSignInMethodsForEmail,
  linkWithCredential,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth, createGoogleProvider } from '../lib/firebase';
import { ensureUserProfile, type UserProfile } from '../lib/userProfile';
import { ensureUserReferralRecord } from '../lib/growthSeoService';
import { DEMO_MEMBERS } from '../lib/demoSeedData';
import {
  DEMO_MESS_ID,
  getDemoRole,
  isDemoMode,
  setDemoMode,
  subscribeDemoState,
  type DemoRole,
  type DemoStateSnapshot,
} from '../lib/demoState';
import { resetDemoFirestoreStore } from '../lib/demoFirestoreDb';

function buildDemoUser(role: DemoRole): User {
  const seed = DEMO_MEMBERS.find((m) => m.role === role) ?? DEMO_MEMBERS[0];
  return {
    uid: seed.uid,
    email: seed.email,
    displayName: seed.name,
    photoURL: null,
    emailVerified: true,
    isAnonymous: false,
    providerData: [],
    metadata: {},
    tenantId: null,
    phoneNumber: null,
    providerId: 'firebase',
    refreshToken: '',
    delete: async () => {},
    getIdToken: async () => 'demo-token',
    getIdTokenResult: async () => ({ token: 'demo-token' } as never),
    reload: async () => {},
    toJSON: () => ({ uid: seed.uid, email: seed.email, displayName: seed.name }),
  } as unknown as User;
}

function buildDemoProfile(role: DemoRole): UserProfile {
  const seed = DEMO_MEMBERS.find((m) => m.role === role) ?? DEMO_MEMBERS[0];
  return {
    name: seed.name,
    email: seed.email,
    language: 'bn',
    activeMessId: DEMO_MESS_ID,
    lastMessId: DEMO_MESS_ID,
  };
}

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  profileLoaded: boolean;
  hasPasswordProvider: boolean;
  hasGoogleProvider: boolean;
  signInWithGoogle: (loginHint?: string) => Promise<User>;
  signInWithEmail: (email: string, password: string) => Promise<User>;
  signUpWithEmail: (name: string, email: string, password: string) => Promise<User>;
  sendResetEmail: (email: string) => Promise<void>;
  checkEmailProviders: (email: string) => Promise<string[]>;
  setPasswordForGoogleUser: (newPassword: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  updateLocalLastMessId: (messId: string | undefined) => void;
  updateLocalActiveMessId: (messId: string | null | undefined) => void;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function computeProviders(user: User | null) {
  const ids = user?.providerData?.map((p) => p.providerId) ?? [];
  return {
    hasPassword: ids.includes('password'),
    hasGoogle: ids.includes('google.com'),
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [providerFlags, setProviderFlags] = useState({ hasPassword: false, hasGoogle: false });
  const [demoState, setDemoState] = useState<DemoStateSnapshot>(() => ({
    active: isDemoMode(),
    role: getDemoRole(),
  }));
  const pendingSignupNameRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    setDemoState({ active: isDemoMode(), role: getDemoRole() });
    return subscribeDemoState((snap) => setDemoState(snap));
  }, []);

  useEffect(() => {
    let active = true;
    let initialSettled = false;

    const handleUser = async (firebaseUser: User | null) => {
      if (!active) return;

      // Never drop an active session on a premature/transient null event
      if (!firebaseUser && (!initialSettled || auth.currentUser)) {
        return;
      }

      setUser(firebaseUser);
      setProviderFlags(computeProviders(firebaseUser));

      if (!firebaseUser) {
        if (typeof window !== 'undefined' && !isDemoMode()) {
          const currentPath = `${window.location.pathname}${window.location.search}`;
          if (currentPath.startsWith('/app') || currentPath.startsWith('/join/')) {
            try {
              sessionStorage.setItem('mm_post_login_redirect', currentPath);
            } catch {
              // Ignore storage restriction
            }
          }
        }
        setProfile(null);
        setProfileLoaded(true);
        setAuthReady(true);
        return;
      }

      setProfileLoaded(false);
      // Immediately unlock authReady so navigation doesn't hang on slow connections;
      // populate Firestore profile right behind it.
      setAuthReady(true);

      try {
        const preferred = pendingSignupNameRef.current;
        const loadedProfile = await ensureUserProfile(firebaseUser, preferred);
        void ensureUserReferralRecord(firebaseUser.uid);
        if (active) {
          setProfile(loadedProfile);
          setProfileLoaded(true);
        }
      } catch (err) {
        console.error('Failed to sync user profile:', err);
        if (active) {
          setProfile({
            name:
              pendingSignupNameRef.current ||
              firebaseUser.displayName ||
              firebaseUser.email?.split('@')[0] ||
              'ব্যবহারকারী',
            email: firebaseUser.email ?? '',
            photoURL: firebaseUser.photoURL ?? undefined,
            language: 'bn',
          });
          setProfileLoaded(true);
        }
      }
    };

    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (firebaseUser) {
        initialSettled = true;
      }
      void handleUser(firebaseUser);
    });

    if (typeof auth.authStateReady === 'function') {
      void auth
        .authStateReady()
        .then(() => {
          initialSettled = true;
          if (!active) return;
          if (!auth.currentUser) {
            void handleUser(null);
          }
        })
        .catch(() => {
          initialSettled = true;
          if (active && !auth.currentUser) {
            void handleUser(null);
          }
        });
    } else {
      initialSettled = true;
    }

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const updateLocalLastMessId = useCallback((messId: string | undefined) => {
    setProfile((prev) => (prev ? { ...prev, lastMessId: messId } : prev));
  }, []);

  const updateLocalActiveMessId = useCallback((messId: string | null | undefined) => {
    setProfile((prev) => (prev ? { ...prev, activeMessId: messId ?? undefined } : prev));
  }, []);

  const refreshProfile = useCallback(async () => {
    const current = auth?.currentUser;
    if (!current) return;
    try {
      const loaded = await ensureUserProfile(current);
      setProfile(loaded);
      setProfileLoaded(true);
      setProviderFlags(computeProviders(current));
    } catch {
      // Keep existing profile on transient error
    }
  }, []);

  const signInWithGoogle = useCallback(async (loginHint?: string): Promise<User> => {
    const provider = createGoogleProvider(loginHint);
    const cred = await signInWithPopup(auth, provider);
    const loadedProfile = await ensureUserProfile(cred.user);
    setUser(cred.user);
    setProfile(loadedProfile);
    setProfileLoaded(true);
    setProviderFlags(computeProviders(cred.user));
    return cred.user;
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string): Promise<User> => {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    const loadedProfile = await ensureUserProfile(cred.user);
    setUser(cred.user);
    setProfile(loadedProfile);
    setProfileLoaded(true);
    setProviderFlags(computeProviders(cred.user));
    return cred.user;
  }, []);

  const signUpWithEmail = useCallback(
    async (name: string, email: string, password: string): Promise<User> => {
      const cleanName = name.trim();
      pendingSignupNameRef.current = cleanName;
      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (cleanName) {
          await updateProfile(cred.user, { displayName: cleanName });
        }
        const loadedProfile = await ensureUserProfile(cred.user, cleanName);
        setUser(cred.user);
        setProfile(loadedProfile);
        setProfileLoaded(true);
        setProviderFlags(computeProviders(cred.user));
        return cred.user;
      } finally {
        pendingSignupNameRef.current = undefined;
      }
    },
    []
  );

  const sendResetEmail = useCallback(async (email: string): Promise<void> => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const checkEmailProviders = useCallback(async (email: string): Promise<string[]> => {
    try {
      return await fetchSignInMethodsForEmail(auth, email.trim());
    } catch {
      return [];
    }
  }, []);

  const setPasswordForGoogleUser = useCallback(async (newPassword: string): Promise<void> => {
    const currentUser = auth.currentUser;
    if (!currentUser || !currentUser.email) {
      throw new Error('No authenticated user email available.');
    }
    const credential = EmailAuthProvider.credential(currentUser.email, newPassword);
    try {
      await linkWithCredential(currentUser, credential);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'auth/requires-recent-login') {
        await reauthenticateWithPopup(currentUser, createGoogleProvider(currentUser.email));
        await linkWithCredential(currentUser, credential);
      } else {
        throw error;
      }
    }
    await currentUser.reload();
    const refreshed = auth.currentUser;
    setUser(refreshed);
    setProviderFlags(computeProviders(refreshed));
  }, []);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<void> => {
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.email) {
        throw new Error('No authenticated user email available.');
      }
      const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
      await reauthenticateWithCredential(currentUser, credential);
      await updatePassword(currentUser, newPassword);
    },
    []
  );

  const logout = useCallback(async (): Promise<void> => {
    if (isDemoMode()) {
      setDemoMode(false);
      resetDemoFirestoreStore();
      return;
    }
    await signOut(auth);
    setProfile(null);
    setProviderFlags({ hasPassword: false, hasGoogle: false });
  }, []);

  const demoUser = useMemo(
    () => (demoState.active ? buildDemoUser(demoState.role) : null),
    [demoState.active, demoState.role]
  );
  const demoProfile = useMemo(
    () => (demoState.active ? buildDemoProfile(demoState.role) : null),
    [demoState.active, demoState.role]
  );

  const effectiveUser = demoState.active ? demoUser : user;
  const effectiveProfile = demoState.active ? demoProfile : profile;
  const effectiveAuthReady = demoState.active ? true : authReady;
  const effectiveProfileLoaded = demoState.active ? true : profileLoaded;
  const effectiveHasPassword = demoState.active ? false : providerFlags.hasPassword;
  const effectiveHasGoogle = demoState.active ? false : providerFlags.hasGoogle;

  const value = useMemo<AuthContextValue>(
    () => ({
      user: effectiveUser,
      profile: effectiveProfile,
      authReady: effectiveAuthReady,
      profileLoaded: effectiveProfileLoaded,
      hasPasswordProvider: effectiveHasPassword,
      hasGoogleProvider: effectiveHasGoogle,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      sendResetEmail,
      checkEmailProviders,
      setPasswordForGoogleUser,
      changePassword,
      updateLocalLastMessId,
      updateLocalActiveMessId,
      refreshProfile,
      logout,
    }),
    [
      effectiveUser,
      effectiveProfile,
      effectiveAuthReady,
      effectiveProfileLoaded,
      effectiveHasPassword,
      effectiveHasGoogle,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      sendResetEmail,
      checkEmailProviders,
      setPasswordForGoogleUser,
      changePassword,
      updateLocalLastMessId,
      updateLocalActiveMessId,
      refreshProfile,
      logout,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
