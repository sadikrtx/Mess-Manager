import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useAuth } from './AuthContext';
import {
  bi as translateBi,
  DEFAULT_NOTIFICATION_PREFS,
  EXISTING_USER_DEFAULT_SETTINGS,
  t as translateKey,
  type AppLanguage,
  type AppTheme,
  type NotificationCategory,
  type ResolvedTheme,
  type TranslationKey,
  type UserNotificationPrefs,
  type UserSettings,
} from '../lib/i18n';
import {
  normalizeUserSettings,
  updateUserSettingsDoc,
} from '../lib/userProfile';

const ACTIVE_THEME_KEY = 'mm_active_theme';
const ACTIVE_LANG_KEY = 'mm_active_lang';

function userPrefsStorageKey(uid: string): string {
  return `mm_user_prefs_${uid}`;
}

function readLocalUserPrefs(uid: string): UserSettings | null {
  try {
    const raw = localStorage.getItem(userPrefsStorageKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return normalizeUserSettings(parsed, parsed?.language === 'en' ? 'en' : 'bn', true);
  } catch {
    return null;
  }
}

function writeLocalUserPrefs(uid: string, settings: UserSettings) {
  try {
    localStorage.setItem(userPrefsStorageKey(uid), JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

function writeActiveDeviceMirror(theme: AppTheme, lang: AppLanguage) {
  try {
    localStorage.setItem(ACTIVE_THEME_KEY, theme);
    localStorage.setItem(ACTIVE_LANG_KEY, lang);
  } catch {
    // Ignore storage errors
  }
}

function readInitialDeviceSettings(): UserSettings {
  try {
    const savedTheme = localStorage.getItem(ACTIVE_THEME_KEY);
    const savedLang = localStorage.getItem(ACTIVE_LANG_KEY);
    const theme: AppTheme =
      savedTheme === 'dark' || savedTheme === 'light' || savedTheme === 'system'
        ? savedTheme
        : 'light';
    const language: AppLanguage = savedLang === 'en' ? 'en' : 'bn';
    return {
      language,
      theme,
      notifications: { ...DEFAULT_NOTIFICATION_PREFS },
    };
  } catch {
    return { ...EXISTING_USER_DEFAULT_SETTINGS };
  }
}

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveEffectiveTheme(
  theme: AppTheme,
  systemPrefersDark: boolean
): ResolvedTheme {
  if (theme === 'dark') return 'dark';
  if (theme === 'light') return 'light';
  return systemPrefersDark ? 'dark' : 'light';
}

function applyThemeToDom(resolved: ResolvedTheme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (resolved === 'dark') {
    root.classList.add('dark');
    root.style.colorScheme = 'dark';
  } else {
    root.classList.remove('dark');
    root.style.colorScheme = 'light';
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', resolved === 'dark' ? '#0E1512' : '#0B5D3B');
  }
}

function applyLanguageToDom(lang: AppLanguage) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
}

interface PreferencesContextValue {
  settings: UserSettings;
  lang: AppLanguage;
  theme: AppTheme;
  resolvedTheme: ResolvedTheme;
  notifications: UserNotificationPrefs;
  setLanguage: (lang: AppLanguage) => Promise<void>;
  setTheme: (theme: AppTheme) => Promise<void>;
  setNotificationToggle: (category: NotificationCategory, enabled: boolean) => Promise<void>;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  bi: (bn: string, en: string) => string;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export const PreferencesProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, profile, authReady, profileLoaded } = useAuth();
  const [settings, setSettings] = useState<UserSettings>(() =>
    readInitialDeviceSettings()
  );
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    getSystemPrefersDark()
  );

  // Listen to OS color scheme changes live
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Load per-user preferences when switching / signing in as a user
  useEffect(() => {
    if (!authReady) return;

    if (!user) {
      // Signed out: keep current device preference (never flash)
      return;
    }

    // Immediate local cache lookup for this specific uid before Firestore profile finishes
    const localPrefs = readLocalUserPrefs(user.uid);
    if (profileLoaded && profile?.settings) {
      const merged = normalizeUserSettings(profile.settings, profile.language, true);
      setSettings(merged);
      writeLocalUserPrefs(user.uid, merged);
      writeActiveDeviceMirror(merged.theme, merged.language);
    } else if (localPrefs) {
      setSettings(localPrefs);
      writeActiveDeviceMirror(localPrefs.theme, localPrefs.language);
    } else if (profileLoaded) {
      // Existing user with no saved settings yet -> keep light + bn so look never changes
      const fallback = normalizeUserSettings(undefined, profile?.language ?? 'bn', true);
      setSettings(fallback);
      writeLocalUserPrefs(user.uid, fallback);
      writeActiveDeviceMirror(fallback.theme, fallback.language);
    }
  }, [authReady, user?.uid, profileLoaded, profile?.settings, profile?.language]);

  const resolvedTheme = useMemo(
    () => resolveEffectiveTheme(settings.theme, systemDark),
    [settings.theme, systemDark]
  );

  // Apply theme & language instantaneously to DOM without reload
  useEffect(() => {
    applyThemeToDom(resolvedTheme);
  }, [resolvedTheme]);

  useEffect(() => {
    applyLanguageToDom(settings.language);
  }, [settings.language]);

  const persistNext = useCallback(
    async (next: UserSettings) => {
      setSettings(next);
      writeActiveDeviceMirror(next.theme, next.language);
      if (user?.uid) {
        writeLocalUserPrefs(user.uid, next);
        try {
          await updateUserSettingsDoc(user.uid, next);
        } catch (err) {
          console.error('Failed to persist user settings to Firestore:', err);
        }
      }
    },
    [user?.uid]
  );

  const setLanguage = useCallback(
    async (nextLang: AppLanguage) => {
      if (nextLang === settings.language) return;
      const next: UserSettings = { ...settings, language: nextLang };
      await persistNext(next);
    },
    [settings, persistNext]
  );

  const setTheme = useCallback(
    async (nextTheme: AppTheme) => {
      if (nextTheme === settings.theme) return;
      const next: UserSettings = { ...settings, theme: nextTheme };
      await persistNext(next);
    },
    [settings, persistNext]
  );

  const setNotificationToggle = useCallback(
    async (category: NotificationCategory, enabled: boolean) => {
      if (settings.notifications[category] === enabled) return;
      const nextDisabledAt = { ...(settings.notificationDisabledAt ?? {}) };
      if (!enabled) {
        nextDisabledAt[category] = Date.now();
      } else {
        delete nextDisabledAt[category];
      }
      const next: UserSettings = {
        ...settings,
        notifications: {
          ...settings.notifications,
          [category]: enabled,
        },
        notificationDisabledAt: nextDisabledAt,
      };
      await persistNext(next);
    },
    [settings, persistNext]
  );

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) =>
      translateKey(key, settings.language, vars),
    [settings.language]
  );

  const bi = useCallback(
    (bn: string, en: string) => translateBi(settings.language, bn, en),
    [settings.language]
  );

  const value = useMemo<PreferencesContextValue>(
    () => ({
      settings,
      lang: settings.language,
      theme: settings.theme,
      resolvedTheme,
      notifications: settings.notifications,
      setLanguage,
      setTheme,
      setNotificationToggle,
      t,
      bi,
    }),
    [
      settings,
      resolvedTheme,
      setLanguage,
      setTheme,
      setNotificationToggle,
      t,
      bi,
    ]
  );

  return (
    <PreferencesContext.Provider value={value}>
      {children}
    </PreferencesContext.Provider>
  );
};

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error('usePreferences must be used inside PreferencesProvider');
  }
  return ctx;
}
