import { addDaysYMD, formatShortDayMonth, getTodayDhakaYMD } from './dateUtils';
import {
  ADMIN_IDLE_TIMEOUT_MS,
  type PlatformAdminRole,
} from './adminConfig';

export type PlatformAuditAction =
  | 'login_success'
  | 'login_denied'
  | 'logout'
  | 'mess_deactivate'
  | 'mess_reactivate'
  | 'manager_transfer'
  | 'user_deactivate'
  | 'user_reactivate'
  | 'broadcast_send'
  | 'broadcast_cancel'
  | 'app_update_save'
  | 'staff_add'
  | 'staff_toggle'
  | 'staff_remove'
  | 'tolet_verify'
  | 'tolet_unverify'
  | 'tolet_hide'
  | 'tolet_unhide'
  | 'tolet_remove';

export type PlatformAuditTargetType =
  | 'auth'
  | 'mess'
  | 'user'
  | 'broadcast'
  | 'settings'
  | 'staff'
  | 'tolet';

export const PLATFORM_AUDIT_ACTION_LABELS: Record<PlatformAuditAction, string> = {
  login_success: 'অ্যাডমিন লগইন',
  login_denied: 'অ্যাডমিন প্রবেশ প্রত্যাখ্যাত',
  logout: 'অ্যাডমিন লগআউট',
  mess_deactivate: 'মেস নিষ্ক্রিয় করা হয়েছে',
  mess_reactivate: 'মেস পুনরায় সক্রিয় করা হয়েছে',
  manager_transfer: 'ম্যানেজার বদল (সাপোর্ট)',
  user_deactivate: 'ইউজার অ্যাকাউন্ট নিষ্ক্রিয়',
  user_reactivate: 'ইউজার অ্যাকাউন্ট সক্রিয়',
  broadcast_send: 'প্ল্যাটফর্ম ঘোষণা পাঠানো হয়েছে',
  broadcast_cancel: 'প্ল্যাটফর্ম ঘোষণা বাতিল করা হয়েছে',
  app_update_save: 'অ্যাপ আপডেট সেটিংস পরিবর্তন',
  staff_add: 'নতুন স্টাফ যোগ করা হয়েছে',
  staff_toggle: 'স্টাফ স্ট্যাটাস পরিবর্তন',
  staff_remove: 'স্টাফ সরানো হয়েছে',
  tolet_verify: 'সিট পোস্ট যাচাই করা হয়েছে',
  tolet_unverify: 'সিট পোস্টের যাচাই সরানো হয়েছে',
  tolet_hide: 'সিট পোস্ট লুকানো হয়েছে',
  tolet_unhide: 'সিট পোস্ট পুনরায় দেখানো হয়েছে',
  tolet_remove: 'ভুয়া সিট পোস্ট সরানো হয়েছে',
};

export interface AdminSessionRecord {
  grantedAt: number;
  lastActiveAt: number;
}

export interface DailyGrowthBucket {
  dateYMD: string;
  label: string;
  newUsers: number;
  newMesses: number;
}

export const SEMVER_REGEX = /^\d+\.\d+\.\d+$/;

export function isValidSemver(version: string): boolean {
  return SEMVER_REGEX.test(version.trim());
}

/**
 * Compares two semantic version strings ("1.0.0" vs "1.2.3").
 * Returns -1 if a < b, 0 if a == b, 1 if a > b.
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const partsA = a.trim().split('.').map((n) => Number.parseInt(n, 10) || 0);
  const partsB = b.trim().split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(partsA.length, partsB.length, 3);
  for (let i = 0; i < len; i++) {
    const va = partsA[i] ?? 0;
    const vb = partsB[i] ?? 0;
    if (va < vb) return -1;
    if (va > vb) return 1;
  }
  return 0;
}

/**
 * Returns true strictly when currentVersion is older than latestVersion.
 */
export function isAppUpdateAvailable(
  currentVersion: string,
  latestVersion: string
): boolean {
  if (!isValidSemver(currentVersion) || !isValidSemver(latestVersion)) {
    return false;
  }
  return compareSemver(currentVersion, latestVersion) < 0;
}

/**
 * Validates that an optional external update URL uses https:// only.
 */
export function isSafeHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Verifies an admin session has not exceeded the 12-hour idle timeout.
 */
export function isAdminSessionValid(
  session: AdminSessionRecord | null,
  nowMs: number = Date.now(),
  idleTimeoutMs: number = ADMIN_IDLE_TIMEOUT_MS
): boolean {
  if (!session) return false;
  if (
    !Number.isFinite(session.grantedAt) ||
    !Number.isFinite(session.lastActiveAt)
  ) {
    return false;
  }
  if (session.lastActiveAt > nowMs + 60_000) return false;
  return nowMs - session.lastActiveAt <= idleTimeoutMs;
}

export function canPerformManagerAdminAction(role: PlatformAdminRole): boolean {
  return role === 'super_admin' || role === 'manager';
}

export function canManageStaff(role: PlatformAdminRole): boolean {
  return role === 'super_admin';
}

export function isWithinLastNDays(
  tsMs: number | null | undefined,
  days: number,
  nowMs: number = Date.now()
): boolean {
  if (!tsMs || !Number.isFinite(tsMs)) return false;
  return nowMs - tsMs <= days * 24 * 60 * 60 * 1000 && tsMs <= nowMs + 60_000;
}

export function isSameDhakaCalendarMonth(
  dateYMD: string | null | undefined,
  todayYMD: string = getTodayDhakaYMD()
): boolean {
  if (!dateYMD || dateYMD.length < 7 || todayYMD.length < 7) return false;
  return dateYMD.slice(0, 7) === todayYMD.slice(0, 7);
}

/**
 * Builds an exact 30-day growth timeline (oldest to newest ending on todayYMD)
 * for plain-div bar charts in the Super Admin dashboard.
 */
export function buildLast30DaysGrowth(
  userCreatedYMDs: ReadonlyArray<string | null | undefined>,
  messCreatedYMDs: ReadonlyArray<string | null | undefined>,
  todayYMD: string = getTodayDhakaYMD()
): {
  buckets: DailyGrowthBucket[];
  maxUsers: number;
  maxMesses: number;
  totalUsers30d: number;
  totalMesses30d: number;
} {
  const startYMD = addDaysYMD(todayYMD, -29);
  const byDate = new Map<string, DailyGrowthBucket>();
  const buckets: DailyGrowthBucket[] = [];

  for (let i = 0; i < 30; i++) {
    const dateYMD = addDaysYMD(startYMD, i);
    const bucket: DailyGrowthBucket = {
      dateYMD,
      label: formatShortDayMonth(dateYMD),
      newUsers: 0,
      newMesses: 0,
    };
    byDate.set(dateYMD, bucket);
    buckets.push(bucket);
  }

  let totalUsers30d = 0;
  for (const ymd of userCreatedYMDs) {
    if (!ymd) continue;
    const bucket = byDate.get(ymd);
    if (bucket) {
      bucket.newUsers += 1;
      totalUsers30d += 1;
    }
  }

  let totalMesses30d = 0;
  for (const ymd of messCreatedYMDs) {
    if (!ymd) continue;
    const bucket = byDate.get(ymd);
    if (bucket) {
      bucket.newMesses += 1;
      totalMesses30d += 1;
    }
  }

  let maxUsers = 0;
  let maxMesses = 0;
  for (const b of buckets) {
    if (b.newUsers > maxUsers) maxUsers = b.newUsers;
    if (b.newMesses > maxMesses) maxMesses = b.newMesses;
  }

  return {
    buckets,
    maxUsers,
    maxMesses,
    totalUsers30d,
    totalMesses30d,
  };
}
