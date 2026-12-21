import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  EmailAuthProvider,
  linkWithCredential,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import { adminAuth, createGoogleProvider } from '../lib/firebase';

interface AdminAuthContextValue {
  adminUser: User | null;
  adminAuthReady: boolean;
  hasPasswordProvider: boolean;
  hasGoogleProvider: boolean;
  signInWithGoogleAdmin: (loginHint?: string) => Promise<User>;
  signInWithEmailAdmin: (email: string, password: string) => Promise<User>;
  sendResetEmailAdmin: (email: string) => Promise<void>;
  setPasswordForAdmin: (newPassword: string) => Promise<void>;
  changePasswordAdmin: (currentPassword: string, newPassword: string) => Promise<void>;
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

export const AdminAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [adminUser, setAdminUser] = useState<User | null>(null);
  const [adminAuthReady, setAdminAuthReady] = useState(false);
  const [providerFlags, setProviderFlags] = useState({ hasPassword: false, hasGoogle: false });

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(adminAuth, (user) => {
      if (!active) return;
      setAdminUser(user);
      setProviderFlags(computeProviders(user));
      setAdminAuthReady(true);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const signInWithGoogleAdmin = useCallback(async (loginHint?: string): Promise<User> => {
    const provider = createGoogleProvider(loginHint);
    const cred = await signInWithPopup(adminAuth, provider);
    setAdminUser(cred.user);
    setProviderFlags(computeProviders(cred.user));
    return cred.user;
  }, []);

  const signInWithEmailAdmin = useCallback(async (email: string, password: string): Promise<User> => {
    const cred = await signInWithEmailAndPassword(adminAuth, email.trim(), password);
    setAdminUser(cred.user);
    setProviderFlags(computeProviders(cred.user));
    return cred.user;
  }, []);

  const sendResetEmailAdmin = useCallback(async (email: string): Promise<void> => {
    await sendPasswordResetEmail(adminAuth, email.trim());
  }, []);

  const setPasswordForAdmin = useCallback(async (newPassword: string): Promise<void> => {
    const currentUser = adminAuth.currentUser;
    if (!currentUser || !currentUser.email) {
      throw new Error('No admin user email available.');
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
    const refreshed = adminAuth.currentUser;
    setAdminUser(refreshed);
    setProviderFlags(computeProviders(refreshed));
  }, []);

  const changePasswordAdmin = useCallback(
    async (currentPassword: string, newPassword: string): Promise<void> => {
      const currentUser = adminAuth.currentUser;
      if (!currentUser || !currentUser.email) {
        throw new Error('No admin user email available.');
      }
      const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
      await reauthenticateWithCredential(currentUser, credential);
      await updatePassword(currentUser, newPassword);
    },
    []
  );

  const logoutAdmin = useCallback(async (): Promise<void> => {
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
      signInWithGoogleAdmin,
      signInWithEmailAdmin,
      sendResetEmailAdmin,
      setPasswordForAdmin,
      changePasswordAdmin,
      logoutAdmin,
    }),
    [
      adminUser,
      adminAuthReady,
      providerFlags.hasPassword,
      providerFlags.hasGoogle,
      signInWithGoogleAdmin,
      signInWithEmailAdmin,
      sendResetEmailAdmin,
      setPasswordForAdmin,
      changePasswordAdmin,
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

