import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  DEFAULT_NOTIFICATION_PREFS,
  EXISTING_USER_DEFAULT_SETTINGS,
  NEW_USER_DEFAULT_SETTINGS,
  type AppLanguage,
  type AppTheme,
  type FcmTokenRecord,
  type NotificationCategory,
  type NotificationDisabledAtMap,
  type UserSettings,
} from './i18n';

export interface UserProfile {
  name: string;
  email: string;
  photoURL?: string;
  createdAt?: Timestamp;
  language: AppLanguage;
  lastMessId?: string;
  activeMessId?: string | null;
  settings?: UserSettings;
  fcmTokens?: FcmTokenRecord[];
  deactivated?: boolean;
  deactivatedReason?: string | null;
  feedBanned?: boolean;
  feedBanReason?: string | null;
  lastActiveAt?: Timestamp | null;
  phoneVerified?: boolean;
  phoneVerifiedAt?: Timestamp | null;
  phoneLast4?: string | null;
  phoneRevokedReason?: string | null;
}

// Validation constants synchronized verbatim with firebase-blueprint.json
export const PROFILE_CONSTRAINTS = {
  NAME_MIN: 1,
  NAME_MAX: 100,
  EMAIL_MIN: 3,
  EMAIL_MAX: 254,
  EMAIL_REGEX: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  PHOTO_MAX: 2048,
  PHOTO_REGEX: /^https:\/\/.*/,
  ID_REGEX: /^[a-zA-Z0-9_-]{1,128}$/,
} as const;

function sanitizeName(rawName: string | null | undefined, email: string): string {
  const trimmed = (rawName ?? '').trim();
  if (trimmed.length >= PROFILE_CONSTRAINTS.NAME_MIN) {
    return trimmed.slice(0, PROFILE_CONSTRAINTS.NAME_MAX);
  }
  const emailPrefix = email.split('@')[0]?.trim() || 'ব্যবহারকারী';
  return emailPrefix.slice(0, PROFILE_CONSTRAINTS.NAME_MAX);
}

function sanitizePhotoURL(rawUrl: string | null | undefined): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = rawUrl.trim();
  if (
    trimmed.length >= 8 &&
    trimmed.length <= PROFILE_CONSTRAINTS.PHOTO_MAX &&
    PROFILE_CONSTRAINTS.PHOTO_REGEX.test(trimmed)
  ) {
    return trimmed;
  }
  return undefined;
}

export function normalizeUserSettings(
  rawSettings: unknown,
  fallbackLanguage: AppLanguage = 'bn',
  isExistingWithoutSettings = true
): UserSettings {
  const base = isExistingWithoutSettings
    ? EXISTING_USER_DEFAULT_SETTINGS
    : NEW_USER_DEFAULT_SETTINGS;

  if (!rawSettings || typeof rawSettings !== 'object') {
    return {
      language: fallbackLanguage,
      theme: base.theme,
      notifications: { ...DEFAULT_NOTIFICATION_PREFS },
    };
  }

  const s = rawSettings as Record<string, unknown>;
  const language: AppLanguage =
    s.language === 'en' ? 'en' : s.language === 'bn' ? 'bn' : fallbackLanguage;
  const theme: AppTheme =
    s.theme === 'dark' || s.theme === 'light' || s.theme === 'system'
      ? s.theme
      : base.theme;

  const rawNotifs =
    s.notifications && typeof s.notifications === 'object'
      ? (s.notifications as Record<string, unknown>)
      : {};

  const notifications = {
    notice: rawNotifs.notice !== false,
    bazar: rawNotifs.bazar !== false,
    deposit: rawNotifs.deposit !== false,
    duty: rawNotifs.duty !== false,
    month: rawNotifs.month !== false,
  };

  const rawDisabled =
    s.notificationDisabledAt && typeof s.notificationDisabledAt === 'object'
      ? (s.notificationDisabledAt as Record<string, unknown>)
      : null;

  const notificationDisabledAt: NotificationDisabledAtMap = {};
  if (rawDisabled) {
    const keys: NotificationCategory[] = ['notice', 'bazar', 'deposit', 'duty', 'month'];
    for (const k of keys) {
      const val = rawDisabled[k];
      if (typeof val === 'number' && Number.isFinite(val)) {
        notificationDisabledAt[k] = val;
      }
    }
  }

  return {
    language,
    theme,
    notifications,
    ...(Object.keys(notificationDisabledAt).length > 0 ? { notificationDisabledAt } : {}),
  };
}

function normalizeFcmTokens(raw: unknown): FcmTokenRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: FcmTokenRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.token === 'string' && r.token.length >= 10) {
      out.push({
        token: r.token.slice(0, 512),
        device: typeof r.device === 'string' && r.device ? r.device.slice(0, 120) : 'Web',
        updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
      });
    }
  }
  return out.slice(0, 10);
}

/**
 * Fetches users/{uid} if it exists; creates it on first successful login only.
 * Never overwrites an existing profile's saved fields on later logins.
 * Existing users without settings default to light theme so their current look never changes unexpectedly.
 * New users created now default to system theme + Bangla language.
 */
export async function ensureUserProfile(
  user: User,
  preferredName?: string
): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);

  let existingSnap;
  try {
    existingSnap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (existingSnap.exists()) {
    const data = existingSnap.data();
    const rawLang: AppLanguage = data.language === 'en' ? 'en' : 'bn';
    const settings = normalizeUserSettings(data.settings, rawLang, true);
    return {
      name:
        typeof data.name === 'string' && data.name.trim()
          ? data.name
          : sanitizeName(user.displayName, user.email ?? ''),
      email: typeof data.email === 'string' ? data.email : (user.email ?? ''),
      photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
      createdAt: data.createdAt as Timestamp | undefined,
      language: settings.language,
      lastMessId:
        typeof data.lastMessId === 'string' && PROFILE_CONSTRAINTS.ID_REGEX.test(data.lastMessId)
          ? data.lastMessId
          : undefined,
      activeMessId:
        typeof data.activeMessId === 'string' && PROFILE_CONSTRAINTS.ID_REGEX.test(data.activeMessId)
          ? data.activeMessId
          : data.activeMessId === null
            ? null
            : undefined,
      settings,
      fcmTokens: normalizeFcmTokens(data.fcmTokens),
      deactivated: data.deactivated === true,
      deactivatedReason:
        typeof data.deactivatedReason === 'string' ? data.deactivatedReason : null,
      feedBanned: data.feedBanned === true,
      feedBanReason:
        typeof data.feedBanReason === 'string' ? data.feedBanReason : null,
      lastActiveAt: (data.lastActiveAt as Timestamp | null | undefined) ?? null,
      phoneVerified: data.phoneVerified === true,
      phoneVerifiedAt: (data.phoneVerifiedAt as Timestamp | null | undefined) ?? null,
      phoneLast4: typeof data.phoneLast4 === 'string' ? data.phoneLast4.slice(-4) : null,
      phoneRevokedReason:
        typeof data.phoneRevokedReason === 'string' ? data.phoneRevokedReason : null,
    };
  }

  const email = (user.email ?? '').trim();
  if (
    email.length < PROFILE_CONSTRAINTS.EMAIL_MIN ||
    email.length > PROFILE_CONSTRAINTS.EMAIL_MAX ||
    !PROFILE_CONSTRAINTS.EMAIL_REGEX.test(email)
  ) {
    throw new Error('Invalid account email.');
  }

  const name = sanitizeName(preferredName || user.displayName, email);
  const photoURL = sanitizePhotoURL(user.photoURL);
  const initialSettings: UserSettings = {
    language: NEW_USER_DEFAULT_SETTINGS.language,
    theme: NEW_USER_DEFAULT_SETTINGS.theme,
    notifications: { ...DEFAULT_NOTIFICATION_PREFS },
  };

  const payload: Record<string, unknown> = {
    name,
    email,
    createdAt: serverTimestamp(),
    language: initialSettings.language,
    settings: initialSettings,
  };

  if (photoURL) {
    payload.photoURL = photoURL;
  }

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    name,
    email,
    photoURL,
    language: initialSettings.language,
    settings: initialSettings,
    fcmTokens: [],
  };
}

/**
 * Updates only lastMessId on users/{uid}, preserving all other profile fields untouched.
 */
export async function updateUserLastMessId(
  uid: string,
  messId: string | null
): Promise<void> {
  if (messId !== null && !PROFILE_CONSTRAINTS.ID_REGEX.test(messId)) {
    return;
  }
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), { lastMessId: messId });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Updates only the display name on users/{uid}, matching Firestore rules.
 */
export async function updateUserDisplayName(
  uid: string,
  name: string
): Promise<string> {
  const clean = name.trim().slice(0, PROFILE_CONSTRAINTS.NAME_MAX);
  if (clean.length < PROFILE_CONSTRAINTS.NAME_MIN) {
    throw new Error('Name cannot be empty');
  }
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), { name: clean });
    return clean;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    return clean;
  }
}

/**
 * Updates per-user settings on users/{uid} ONLY — never touches any mess document.
 */
export async function updateUserSettingsDoc(
  uid: string,
  settings: UserSettings
): Promise<void> {
  const path = `users/${uid}`;
  const cleanPayload: UserSettings = {
    language: settings.language === 'en' ? 'en' : 'bn',
    theme:
      settings.theme === 'dark' || settings.theme === 'light' || settings.theme === 'system'
        ? settings.theme
        : 'light',
    notifications: {
      notice: settings.notifications.notice !== false,
      bazar: settings.notifications.bazar !== false,
      deposit: settings.notifications.deposit !== false,
      duty: settings.notifications.duty !== false,
      month: settings.notifications.month !== false,
    },
    ...(settings.notificationDisabledAt &&
    Object.keys(settings.notificationDisabledAt).length > 0
      ? { notificationDisabledAt: settings.notificationDisabledAt }
      : {}),
  };

  try {
    await updateDoc(doc(db, 'users', uid), {
      language: cleanPayload.language,
      settings: cleanPayload,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Persists an FCM token record on users/{uid}.fcmTokens (deduplicated, max 10 devices).
 */
export async function saveUserFcmToken(
  uid: string,
  existingTokens: FcmTokenRecord[],
  record: FcmTokenRecord
): Promise<FcmTokenRecord[]> {
  const cleanToken = record.token.trim().slice(0, 512);
  if (cleanToken.length < 10) return existingTokens;
  const filtered = existingTokens.filter((t) => t.token !== cleanToken);
  const next = [
    {
      token: cleanToken,
      device: record.device.trim().slice(0, 120) || 'Web',
      updatedAt: Date.now(),
    },
    ...filtered,
  ].slice(0, 10);

  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), { fcmTokens: next });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return next;
}

const lastActiveTouchedUids = new Set<string>();

function parseClientDeviceInfo(): {
  device: string;
  browser: string;
  platform: string;
  userAgent: string;
} {
  if (typeof navigator === 'undefined') {
    return { device: 'Unknown', browser: 'Unknown', platform: 'Web', userAgent: '' };
  }
  const ua = (navigator.userAgent || '').slice(0, 250);
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'Browser';
  const device = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Macintosh|Mac OS/.test(ua)
          ? 'Mac'
          : /Windows/.test(ua)
            ? 'Windows PC'
            : /Linux/.test(ua)
              ? 'Linux'
              : 'Web Device';
  const platform = /Mobi|Android|iPhone/i.test(ua) ? 'Mobile Web' : 'Desktop Web';
  return { device, browser, platform, userAgent: ua };
}

/**
 * Best-effort session heartbeat updating users/{uid}.lastActiveAt and appending
 * a real device/browser entry to users/{uid}/loginLogs once per browser session.
 */
export async function touchUserLastActive(uid: string): Promise<void> {
  if (!uid || lastActiveTouchedUids.has(uid)) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  lastActiveTouchedUids.add(uid);
  try {
    await updateDoc(doc(db, 'users', uid), { lastActiveAt: serverTimestamp() });
  } catch {
    // non-critical heartbeat
  }
  try {
    const info = parseClientDeviceInfo();
    await addDoc(collection(db, 'users', uid, 'loginLogs'), {
      at: serverTimestamp(),
      device: info.device,
      browser: info.browser,
      platform: info.platform,
      userAgent: info.userAgent,
    });
  } catch {
    // non-critical login log (never blocks normal user login)
  }
}
