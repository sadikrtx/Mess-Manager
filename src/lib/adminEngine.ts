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
  | 'super_admin_transfer_request'
  | 'super_admin_transfer_cancel'
  | 'super_admin_transfer_accept'
  | 'tolet_verify'
  | 'tolet_unverify'
  | 'tolet_hide'
  | 'tolet_unhide'
  | 'tolet_remove'
  | 'feed_hide'
  | 'feed_restore'
  | 'feed_remove'
  | 'feed_comment_hide'
  | 'feed_comment_restore'
  | 'feed_user_warn'
  | 'feed_user_ban'
  | 'feed_user_unban'
  | 'mess_verify'
  | 'mess_verify_revoke'
  | 'report_review'
  | 'report_dismiss'
  | 'report_bulk_resolve'
  | 'appeal_accept'
  | 'appeal_reject'
  | 'keyword_update'
  | 'email_reveal'
  | 'phone_reveal'
  | 'view_as_start'
  | 'view_as_end'
  | 'staff_role_change'
  | 'permission_matrix_save'
  | '2fa_enable'
  | '2fa_disable'
  | '2fa_backup_used'
  | '2fa_policy_change'
  | 'session_revoke'
  | 'session_revoke_all'
  | 'promo_save'
  | 'promo_toggle'
  | 'promo_delete'
  | 'promo_config_save'
  | 'support_ticket_update';

export type PlatformAuditTargetType =
  | 'auth'
  | 'mess'
  | 'user'
  | 'broadcast'
  | 'settings'
  | 'staff'
  | 'tolet'
  | 'feed'
  | 'appeal'
  | 'moderation';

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
  super_admin_transfer_request: 'সুপার অ্যাডমিন হস্তান্তর অনুরোধ',
  super_admin_transfer_cancel: 'সুপার অ্যাডমিন হস্তান্তর বাতিল',
  super_admin_transfer_accept: 'সুপার অ্যাডমিন হস্তান্তর গৃহীত',
  tolet_verify: 'সিট পোস্ট যাচাই করা হয়েছে',
  tolet_unverify: 'সিট পোস্টের যাচাই সরানো হয়েছে',
  tolet_hide: 'সিট পোস্ট লুকানো হয়েছে',
  tolet_unhide: 'সিট পোস্ট পুনরায় দেখানো হয়েছে',
  tolet_remove: 'ভুয়া সিট পোস্ট সরানো হয়েছে',
  feed_hide: 'ফিড পোস্ট লুকানো হয়েছে',
  feed_restore: 'ফিড পোস্ট ফিরিয়ে আনা হয়েছে',
  feed_remove: 'ফিড পোস্ট সরানো হয়েছে',
  feed_comment_hide: 'ফিড মন্তব্য লুকানো হয়েছে',
  feed_comment_restore: 'ফিড মন্তব্য ফিরিয়ে আনা হয়েছে',
  feed_user_warn: 'ব্যবহারকারীকে সতর্কবার্তা পাঠানো হয়েছে',
  feed_user_ban: 'ফিড থেকে ব্যবহারকারী নিষিদ্ধ করা হয়েছে',
  feed_user_unban: 'ফিড নিষেধাজ্ঞা প্রত্যাহার করা হয়েছে',
  mess_verify: 'মেস যাচাইকৃত ব্যাজ প্রদান',
  mess_verify_revoke: 'মেস যাচাইকৃত ব্যাজ বাতিল',
  report_review: 'রিপোর্ট পর্যালোচনাকৃত',
  report_dismiss: 'রিপোর্ট বাতিল করা হয়েছে',
  report_bulk_resolve: 'একসাথে একাধিক রিপোর্ট নিষ্পত্তি',
  appeal_accept: 'আপিল গ্রহণ ও কনটেন্ট ফিরিয়ে আনা হয়েছে',
  appeal_reject: 'আপিল প্রত্যাখ্যান করা হয়েছে',
  keyword_update: 'অটো-ফ্ল্যাগ কীওয়ার্ড তালিকা হালনাগাদ',
  email_reveal: 'ইউজার ইমেইল প্রদর্শন (অডিট)',
  phone_reveal: 'ইউজার ফোন প্রদর্শন (অডিট)',
  view_as_start: 'রিড-অনলি ভিউ-অ্যাজ শুরু',
  view_as_end: 'রিড-অনলি ভিউ-অ্যাজ সমাপ্ত',
  staff_role_change: 'স্টাফ রোল পরিবর্তন',
  permission_matrix_save: 'অনুমতি ম্যাট্রিক্স হালনাগাদ',
  '2fa_enable': '2FA চালু করা হয়েছে',
  '2fa_disable': '2FA বন্ধ করা হয়েছে',
  '2fa_backup_used': '2FA ব্যাকআপ কোড ব্যবহৃত',
  '2fa_policy_change': '2FA বাধ্যতামূলক নীতি পরিবর্তন',
  session_revoke: 'স্টাফ সেশন বাতিল',
  session_revoke_all: 'অন্যান্য সকল সেশন বাতিল',
  promo_save: 'ক্রস-প্রোমো সংরক্ষিত',
  promo_toggle: 'ক্রস-প্রোমো ON/OFF পরিবর্তন',
  promo_delete: 'ক্রস-প্রোমো মুছে ফেলা হয়েছে',
  promo_config_save: 'ক্রস-প্রোমো গ্লোবাল সুইচ পরিবর্তন',
  support_ticket_update: 'সাপোর্ট টিকেট হালনাগাদ',
};

export const PLATFORM_AUDIT_ACTION_LABELS_EN: Record<PlatformAuditAction, string> = {
  login_success: 'Admin login',
  login_denied: 'Admin access denied',
  logout: 'Admin logout',
  mess_deactivate: 'Mess deactivated',
  mess_reactivate: 'Mess reactivated',
  manager_transfer: 'Manager transferred (Support)',
  user_deactivate: 'User account disabled',
  user_reactivate: 'User account re-enabled',
  broadcast_send: 'Broadcast sent',
  broadcast_cancel: 'Broadcast cancelled',
  app_update_save: 'App version policy updated',
  staff_add: 'Staff member added',
  staff_toggle: 'Staff status toggled',
  staff_remove: 'Staff member removed',
  super_admin_transfer_request: 'Super Admin transfer requested',
  super_admin_transfer_cancel: 'Super Admin transfer cancelled',
  super_admin_transfer_accept: 'Super Admin transfer accepted',
  tolet_verify: 'Seat post verified',
  tolet_unverify: 'Seat post verification removed',
  tolet_hide: 'Seat post hidden',
  tolet_unhide: 'Seat post restored',
  tolet_remove: 'Fake seat post removed',
  feed_hide: 'Feed post hidden',
  feed_restore: 'Feed post restored',
  feed_remove: 'Feed post removed',
  feed_comment_hide: 'Feed comment hidden',
  feed_comment_restore: 'Feed comment restored',
  feed_user_warn: 'Warning sent to user',
  feed_user_ban: 'User banned from feed',
  feed_user_unban: 'Feed ban lifted',
  mess_verify: 'Mess Verified badge granted',
  mess_verify_revoke: 'Mess Verified badge revoked',
  report_review: 'Report marked reviewed',
  report_dismiss: 'Report dismissed',
  report_bulk_resolve: 'Bulk reports resolved',
  appeal_accept: 'Appeal accepted & content restored',
  appeal_reject: 'Appeal rejected',
  keyword_update: 'Auto-flag keyword list updated',
  email_reveal: 'User email revealed (audited)',
  phone_reveal: 'User phone revealed (audited)',
  view_as_start: 'Read-only View-As started',
  view_as_end: 'Read-only View-As ended',
  staff_role_change: 'Staff role changed',
  permission_matrix_save: 'Permission matrix updated',
  '2fa_enable': '2FA enabled',
  '2fa_disable': '2FA disabled',
  '2fa_backup_used': '2FA backup code used',
  '2fa_policy_change': '2FA enforcement policy changed',
  session_revoke: 'Staff session revoked',
  session_revoke_all: 'All other sessions revoked',
  promo_save: 'Cross-promo saved',
  promo_toggle: 'Cross-promo toggled',
  promo_delete: 'Cross-promo deleted',
  promo_config_save: 'Global cross-promo switch updated',
  support_ticket_update: 'Support ticket updated',
};

export function getPlatformAuditActionLabel(
  action: PlatformAuditAction,
  lang: 'bn' | 'en' = 'bn'
): string {
  return lang === 'en'
    ? PLATFORM_AUDIT_ACTION_LABELS_EN[action] || action
    : PLATFORM_AUDIT_ACTION_LABELS[action] || action;
}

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
  return role === 'super_admin' || role === 'admin';
}

export function canPerformModerationAction(role: PlatformAdminRole): boolean {
  return role === 'super_admin' || role === 'admin' || role === 'moderator';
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

export interface RepeatOffenderSummary {
  byTargetId: Record<string, number>;
  byMessId: Record<string, number>;
  repeatTargetIds: Set<string>;
  repeatMessIds: Set<string>;
}

/**
 * Counts report history by targetId and messId and flags repeat offenders (>= 2 reports).
 */
export function computeRepeatOffenderFlags(
  reports: ReadonlyArray<{ targetId: string; messId: string }>
): RepeatOffenderSummary {
  const byTargetId: Record<string, number> = {};
  const byMessId: Record<string, number> = {};

  for (const rep of reports) {
    if (rep.targetId) {
      byTargetId[rep.targetId] = (byTargetId[rep.targetId] ?? 0) + 1;
    }
    if (rep.messId && rep.messId !== 'feed') {
      byMessId[rep.messId] = (byMessId[rep.messId] ?? 0) + 1;
    }
  }

  const repeatTargetIds = new Set<string>();
  for (const [id, cnt] of Object.entries(byTargetId)) {
    if (cnt >= 2) repeatTargetIds.add(id);
  }
  const repeatMessIds = new Set<string>();
  for (const [id, cnt] of Object.entries(byMessId)) {
    if (cnt >= 2) repeatMessIds.add(id);
  }

  return { byTargetId, byMessId, repeatTargetIds, repeatMessIds };
}

export interface MessVerificationChecklist {
  eligible: boolean;
  isActive: boolean;
  hasMinMembers: boolean;
  hasMinAgeDays: boolean;
  ageDays: number | null;
  hasRecentHisabActivity: boolean;
}

/**
 * Evaluates explicit criteria before admin may manually grant a Mess Verified badge:
 * active (not deactivated/closed), 3+ members, 7+ days old, and recent activity.
 * Never auto-grants and never involves payment.
 */
export function evaluateMessVerificationCriteria(params: {
  deactivated: boolean;
  closed?: boolean;
  memberCount: number;
  createdAtMs?: number | null;
  hasMealsActivity: boolean;
  hasBazarActivity: boolean;
  nowMs?: number;
}): MessVerificationChecklist {
  const now = params.nowMs ?? Date.now();
  const isActive = !params.deactivated && !params.closed;
  const hasMinMembers = params.memberCount >= 3;
  const ageDays =
    params.createdAtMs && Number.isFinite(params.createdAtMs)
      ? Math.max(0, Math.floor((now - params.createdAtMs) / (24 * 60 * 60 * 1000)))
      : null;
  const hasMinAgeDays = ageDays !== null && ageDays >= 7;
  const hasRecentHisabActivity = params.hasMealsActivity || params.hasBazarActivity;
  return {
    eligible:
      isActive && hasMinMembers && hasMinAgeDays && hasRecentHisabActivity,
    isActive,
    hasMinMembers,
    hasMinAgeDays,
    ageDays,
    hasRecentHisabActivity,
  };
}

