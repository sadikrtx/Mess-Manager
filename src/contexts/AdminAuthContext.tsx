import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  browserPopupRedirectResolver,
  EmailAuthProvider,
  fetchSignInMethodsForEmail,
  getRedirectResult,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  unlink,
  updatePassword,
  type User,
} from 'firebase/auth';
import { adminAuth, createGoogleProvider } from '../lib/firebase';
import { normalizeAdminEmail } from '../lib/adminConfig';

const ADMIN_REDIRECT_PENDING_KEY = 'mm_admin_google_redirect_pending';

function markAdminRedirectPending(pending: boolean): void {
  try {
    if (pending) {
      window.sessionStorage.setItem(ADMIN_REDIRECT_PENDING_KEY, '1');
    } else {
      window.sessionStorage.removeItem(ADMIN_REDIRECT_PENDING_KEY);
    }
  } catch {
    // ignore storage restrictions
  }
}

function readAdminRedirectPending(): boolean {
  try {
    return window.sessionStorage.getItem(ADMIN_REDIRECT_PENDING_KEY) === '1';
  } catch {
    return false;
  }
}

export interface PendingAdminRedirectResult {
  user: User | null;
  error: unknown | null;
}

export interface GoogleAdminSignInResult {
  user: User | null;
  redirected: boolean;
}

interface AdminAuthContextValue {
  adminUser: User | null;
  adminAuthReady: boolean;
  hasPasswordProvider: boolean;
  hasGoogleProvider: boolean;
  pendingRedirectResult: PendingAdminRedirectResult | null;
  consumePendingRedirectResult: () => void;
  signInWithGoogleAdmin: (
    loginHint?: string,
    mode?: 'auto' | 'redirect'
  ) => Promise<GoogleAdminSignInResult>;
  signInWithEmailAdmin: (email: string, password: string) => Promise<User>;
  checkEmailProvidersAdmin: (email: string) => Promise<string[]>;
  sendResetEmailAdmin: (email: string) => Promise<void>;
  sendVerificationEmailAdmin: () => Promise<void>;
  reloadAdminUser: () => Promise<User | null>;
  setPasswordForAdmin: (newPassword: string) => Promise<void>;
  changePasswordAdmin: (currentPassword: string, newPassword: string) => Promise<void>;
  linkGoogleToAdmin: (currentPassword?: string) => Promise<void>;
  reauthenticateAdminWithGoogle: () => Promise<void>;
  reauthenticateAdminWithPassword: (currentPassword: string) => Promise<void>;
  logoutAdmin: () => Promise<void>;
}

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

function computeProviders(user: User | null) {
  const ids = user?.providerData?.map((p) => p.providerId) ?? [];
  return {
    hasPassword: ids.includes('password'),
    hasGoogle: ids.includes('google.com'),
  };
}

function shouldFallbackToRedirect(err: unknown): boolean {
  const code =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';
  return (
    code === 'auth/popup-blocked' ||
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    code === 'auth/operation-not-supported-in-this-environment'
  );
}

export const AdminAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [adminUser, setAdminUser] = useState<User | null>(null);
  const [adminAuthReady, setAdminAuthReady] = useState(false);
  const [providerFlags, setProviderFlags] = useState({ hasPassword: false, hasGoogle: false });
  const [pendingRedirectResult, setPendingRedirectResult] =
    useState<PendingAdminRedirectResult | null>(null);

  const consumePendingRedirectResult = useCallback(() => {
    setPendingRedirectResult(null);
  }, []);

  useEffect(() => {
    let active = true;
    let initialSettled = false;

    const applyUser = (user: User | null) => {
      if (!active) return;
      if (!user && (!initialSettled || adminAuth.currentUser)) {
        return;
      }
      setAdminUser(user);
      setProviderFlags(computeProviders(user));
      setAdminAuthReady(true);
    };

    const unsubscribe = onAuthStateChanged(adminAuth, (user) => {
      if (user) {
        initialSettled = true;
      }
      applyUser(user);
    });

    const finalizeRedirectAndState = async () => {
      const hadPendingRedirect = readAdminRedirectPending();
      let redirectUser: User | null = null;
      let redirectError: unknown | null = null;

      try {
        const res = await getRedirectResult(adminAuth, browserPopupRedirectResolver);
        if (res?.user) {
          redirectUser = res.user;
        }
      } catch (err) {
        redirectError = err;
      } finally {
        if (hadPendingRedirect || redirectUser || redirectError) {
          markAdminRedirectPending(false);
        }
      }

      if (typeof adminAuth.authStateReady === 'function') {
        try {
          await adminAuth.authStateReady();
        } catch {
          // ignore
        }
      }

      initialSettled = true;
      if (!active) return;

      const resolvedUser = redirectUser ?? adminAuth.currentUser ?? null;
      applyUser(resolvedUser);

      if (redirectError) {
        setPendingRedirectResult({ user: null, error: redirectError });
      } else if (redirectUser || (hadPendingRedirect && resolvedUser)) {
        setPendingRedirectResult({ user: resolvedUser, error: null });
      }
    };

    void finalizeRedirectAndState();

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const signInWithGoogleAdmin = useCallback(
    async (
      loginHint?: string,
      mode: 'auto' | 'redirect' = 'auto'
    ): Promise<GoogleAdminSignInResult> => {
      const provider = createGoogleProvider(loginHint);
      if (!adminAuth) {
        const cfgErr = new Error('Firebase Auth is not initialized.');
        (cfgErr as { code?: string }).code = 'firebase/config-missing';
        throw cfgErr;
      }
      if (mode === 'redirect') {
        markAdminRedirectPending(true);
        try {
          await signInWithRedirect(adminAuth, provider, browserPopupRedirectResolver);
          return { user: null, redirected: true };
        } catch (err) {
          markAdminRedirectPending(false);
          throw err;
        }
      }

      try {
        const cred = await signInWithPopup(adminAuth, provider, browserPopupRedirectResolver);
        setAdminUser(cred.user);
        setProviderFlags(computeProviders(cred.user));
        return { user: cred.user, redirected: false };
      } catch (err) {
        if (shouldFallbackToRedirect(err)) {
          markAdminRedirectPending(true);
          try {
            await signInWithRedirect(adminAuth, provider, browserPopupRedirectResolver);
            return { user: null, redirected: true };
          } catch (redirectErr) {
            markAdminRedirectPending(false);
            throw redirectErr;
          }
        }
        throw err;
      }
    },
    []
  );

  const signInWithEmailAdmin = useCallback(async (email: string, password: string): Promise<User> => {
    const cred = await signInWithEmailAndPassword(adminAuth, email.trim(), password);
    setAdminUser(cred.user);
    setProviderFlags(computeProviders(cred.user));
    return cred.user;
  }, []);

  const checkEmailProvidersAdmin = useCallback(async (email: string): Promise<string[]> => {
    try {
      return await fetchSignInMethodsForEmail(adminAuth, email.trim());
    } catch {
      return [];
    }
  }, []);

  const sendResetEmailAdmin = useCallback(async (email: string): Promise<void> => {
    await sendPasswordResetEmail(adminAuth, email.trim());
  }, []);

  const sendVerificationEmailAdmin = useCallback(async (): Promise<void> => {
    const currentUser = adminAuth.currentUser;
    if (!currentUser) {
      throw new Error('কোনো অ্যাডমিন অ্যাকাউন্ট সাইন ইন করা নেই।');
    }
    await sendEmailVerification(currentUser);
  }, []);

  const reloadAdminUser = useCallback(async (): Promise<User | null> => {
    const currentUser = adminAuth.currentUser;
    if (!currentUser) return null;
    await currentUser.reload();
    const refreshed = adminAuth.currentUser;
    setAdminUser(refreshed);
    setProviderFlags(computeProviders(refreshed));
    return refreshed;
  }, []);

  const setPasswordForAdmin = useCallback(async (newPassword: string): Promise<void> => {
    const currentUser = adminAuth.currentUser;
    if (!currentUser || !currentUser.email) {
      throw new Error('অ্যাডমিন ইমেইল পাওয়া যায়নি।');
    }
    const credential = EmailAuthProvider.credential(currentUser.email, newPassword);
    try {
      await linkWithCredential(currentUser, credential);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'auth/requires-recent-login') {
        await reauthenticateWithPopup(
          currentUser,
          createGoogleProvider(currentUser.email),
          browserPopupRedirectResolver
        );
        await linkWithCredential(currentUser, credential);
      } else {
        throw error;
      }
    }
    await currentUser.reload();
    const refreshed = adminAuth.currentUser;
    setAdminUser(refreshed);
    setProviderFlags(computeProviders(refreshed));
  }, []);

  const changePasswordAdmin = useCallback(
    async (currentPassword: string, newPassword: string): Promise<void> => {
      const currentUser = adminAuth.currentUser;
      if (!currentUser || !currentUser.email) {
        throw new Error('অ্যাডমিন ইমেইল পাওয়া যায়নি।');
      }
      const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
      await reauthenticateWithCredential(currentUser, credential);
      await updatePassword(currentUser, newPassword);
    },
    []
  );

  const linkGoogleToAdmin = useCallback(async (currentPassword?: string): Promise<void> => {
    const currentUser = adminAuth.currentUser;
    if (!currentUser || !currentUser.email) {
      throw new Error('অ্যাডমিন ইমেইল পাওয়া যায়নি।');
    }
    const expectedEmail = normalizeAdminEmail(currentUser.email);
    const provider = createGoogleProvider(currentUser.email);

    let linkedUser: User;
    try {
      const res = await linkWithPopup(currentUser, provider, browserPopupRedirectResolver);
      linkedUser = res.user;
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'auth/requires-recent-login' && currentPassword) {
        const cred = EmailAuthProvider.credential(currentUser.email, currentPassword);
        await reauthenticateWithCredential(currentUser, cred);
        const res = await linkWithPopup(currentUser, provider, browserPopupRedirectResolver);
        linkedUser = res.user;
      } else {
        throw error;
      }
    }

    const googleEntry = linkedUser.providerData.find((p) => p.providerId === 'google.com');
    const googleEmail = normalizeAdminEmail(googleEntry?.email);
    if (googleEmail && googleEmail !== expectedEmail) {
      try {
        await unlink(linkedUser, 'google.com');
      } catch {
        // best-effort rollback on mismatch
      }
      await linkedUser.reload();
      setAdminUser(adminAuth.currentUser);
      setProviderFlags(computeProviders(adminAuth.currentUser));
      throw new Error(
        `আপনার অ্যাডমিন ইমেইল (${currentUser.email}) এর সাথে মিলে এমন Google অ্যাকাউন্ট বেছে নিন।`
      );
    }

    await linkedUser.reload();
    const refreshed = adminAuth.currentUser;
    setAdminUser(refreshed);
    setProviderFlags(computeProviders(refreshed));
  }, []);

  const reauthenticateAdminWithGoogle = useCallback(async (): Promise<void> => {
    const currentUser = adminAuth.currentUser;
    if (!currentUser || !currentUser.email) {
      throw new Error('অ্যাডমিন অ্যাকাউন্ট পাওয়া যায়নি।');
    }
    await reauthenticateWithPopup(
      currentUser,
      createGoogleProvider(currentUser.email),
      browserPopupRedirectResolver
    );
  }, []);

  const reauthenticateAdminWithPassword = useCallback(
    async (currentPassword: string): Promise<void> => {
      const currentUser = adminAuth.currentUser;
      if (!currentUser || !currentUser.email) {
        throw new Error('অ্যাডমিন অ্যাকাউন্ট পাওয়া যায়নি।');
      }
      const cred = EmailAuthProvider.credential(currentUser.email, currentPassword);
      await reauthenticateWithCredential(currentUser, cred);
    },
    []
  );

  const logoutAdmin = useCallback(async (): Promise<void> => {
    markAdminRedirectPending(false);
    await signOut(adminAuth);
    setAdminUser(null);
    setProviderFlags({ hasPassword: false, hasGoogle: false });
  }, []);

  const value = useMemo<AdminAuthContextValue>(
    () => ({
      adminUser,
      adminAuthReady,
      hasPasswordProvider: providerFlags.hasPassword,
      hasGoogleProvider: providerFlags.hasGoogle,
      pendingRedirectResult,
      consumePendingRedirectResult,
      signInWithGoogleAdmin,
      signInWithEmailAdmin,
      checkEmailProvidersAdmin,
      sendResetEmailAdmin,
      sendVerificationEmailAdmin,
      reloadAdminUser,
      setPasswordForAdmin,
      changePasswordAdmin,
      linkGoogleToAdmin,
      reauthenticateAdminWithGoogle,
      reauthenticateAdminWithPassword,
      logoutAdmin,
    }),
    [
      adminUser,
      adminAuthReady,
      providerFlags.hasPassword,
      providerFlags.hasGoogle,
      pendingRedirectResult,
      consumePendingRedirectResult,
      signInWithGoogleAdmin,
      signInWithEmailAdmin,
      checkEmailProvidersAdmin,
      sendResetEmailAdmin,
      sendVerificationEmailAdmin,
      reloadAdminUser,
      setPasswordForAdmin,
      changePasswordAdmin,
      linkGoogleToAdmin,
      reauthenticateAdminWithGoogle,
      reauthenticateAdminWithPassword,
      logoutAdmin,
    ]
  );

  return <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>;
};

export function useAdminAuth(): AdminAuthContextValue {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) {
    throw new Error('useAdminAuth must be used inside AdminAuthProvider');
  }
  return ctx;
}

export function useOptionalAdminAuth(): AdminAuthContextValue | null {
  return useContext(AdminAuthContext);
}
