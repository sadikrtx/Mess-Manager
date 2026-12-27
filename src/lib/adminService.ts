import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { adminDb as db, db as mainDb } from './firebase';
import {
  APP_VERSION,
  getAdminRoleLabel,
  isGmailAddress,
  isHardcodedSuperAdminOwner,
  isSuperAdminEmail,
  maskEmailForDisplay,
  normalizeAdminEmail,
  normalizeStaffRole,
  SUPER_ADMIN_EMAILS,
  type PlatformAdminRole,
  type PlatformStaffRole,
} from './adminConfig';
import {
  buildLast30DaysGrowth,
  evaluateMessVerificationCriteria,
  isAdminSessionValid,
  isSameDhakaCalendarMonth,
  isSafeHttpsUrl,
  isValidSemver,
  isWithinLastNDays,
  type AdminSessionRecord,
  type DailyGrowthBucket,
  type MessVerificationChecklist,
  type PlatformAuditAction,
  type PlatformAuditTargetType,
} from './adminEngine';
import {
  aggregateVacantSeatsByArea,
  classifyMessStatus,
  computeMessHealthFlags,
  computeUserActiveWindows,
  filterMessesForBroadcastSegment,
  type AreaSeatStat,
  type BroadcastSegment,
  type MessHealthFlag,
  type MessLifecycleBucket,
} from './adminIntelligenceEngine';
import { isToLetPostExpired, type ToLetPost } from './toLetEngine';
import { notifyToLetEvent } from './notificationService';
import {
  getMessMonthRange,
  getTodayDhakaYMD,
  isValidYMD,
  timestampToDhakaYMD,
} from './dateUtils';
import {
  computeHisab,
  type HisabComputationResult,
} from './hisabEngine';
import {
  normalizeMealSettings,
  type MealEntry,
  type MealSettings,
} from './mealEngine';
import {
  normalizeBazarSettings,
  type BazarEntry,
  type BazarSettings,
} from './bazarEngine';
import {
  normalizeDutySettings,
  type DutySettings,
} from './dutyEngine';
import { normalizeMealEntryDoc } from './mealService';
import type {
  DepositEntry,
  DepositRequestEntry,
  FixedCostEntry,
  FixedCostRoomAmount,
} from './financeEngine';
import type { MonthRecord } from './monthCloseEngine';
import type { MessMember, MessRoom, MessRole } from './messService';

// ============================================================================
// Admin Session Persistence (12-hour idle timeout, isolated from /app)
// ============================================================================

function adminSessionStorageKey(uid: string): string {
  return `mm_admin_session_${uid}`;
}

export function getAdminSession(uid: string): AdminSessionRecord | null {
  try {
    const raw = window.localStorage.getItem(adminSessionStorageKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AdminSessionRecord>;
    if (
      typeof parsed.grantedAt === 'number' &&
      typeof parsed.lastActiveAt === 'number'
    ) {
      return {
        grantedAt: parsed.grantedAt,
        lastActiveAt: parsed.lastActiveAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function startAdminSession(uid: string): AdminSessionRecord {
  const now = Date.now();
  const record: AdminSessionRecord = { grantedAt: now, lastActiveAt: now };
  try {
    window.localStorage.setItem(
      adminSessionStorageKey(uid),
      JSON.stringify(record)
    );
  } catch {
    // ignore storage quota errors
  }
  return record;
}

export function touchAdminSession(uid: string): void {
  const existing = getAdminSession(uid);
  const now = Date.now();
  const next: AdminSessionRecord = existing
    ? { grantedAt: existing.grantedAt, lastActiveAt: now }
    : { grantedAt: now, lastActiveAt: now };
  try {
    window.localStorage.setItem(
      adminSessionStorageKey(uid),
      JSON.stringify(next)
    );
  } catch {
    // ignore
  }
}

export function clearAdminSession(uid?: string | null): void {
  try {
    if (uid) {
      window.localStorage.removeItem(adminSessionStorageKey(uid));
      return;
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('mm_admin_session_')) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

export function hasValidAdminSession(uid: string): boolean {
  return isAdminSessionValid(getAdminSession(uid));
}

// ============================================================================
// Admin Identity & Allowlist Verification
// ============================================================================

export interface SuperAdminConfigState {
  activeEmail: string;
  previousEmail: string | null;
  transferredAtMs: number | null;
  pendingTargetEmail: string | null;
  pendingRequestedBy: string | null;
  pendingRequestedAtMs: number | null;
  pendingExpiresAtMs: number | null;
  updatedByEmail: string;
  updatedAtMs: number | null;
}

export type AdminDenialReasonCode =
  | 'no_email'
  | 'email_unverified'
  | 'not_allowlisted'
  | 'staff_inactive'
  | 'transferred_out'
  | 'pending_super_admin_transfer'
  | 'firestore_unavailable';

export type AdminAccessResolution =
  | {
      allowed: true;
      role: PlatformAdminRole;
      email: string;
    }
  | {
      allowed: false;
      reasonCode: AdminDenialReasonCode;
      email: string;
      message: string;
      transferredToEmail?: string | null;
      pendingTransfer?: {
        requestedBy: string;
        expiresAtMs: number;
      };
    };

export function getAdminDenialDetails(
  reasonCode: AdminDenialReasonCode,
  email: string,
  lang: 'bn' | 'en',
  transferredToEmail?: string | null
): { title: string; message: string } {
  const safeEmail = email || (lang === 'bn' ? 'এই অ্যাকাউন্ট' : 'This account');
  switch (reasonCode) {
    case 'no_email':
      return lang === 'bn'
        ? {
            title: 'অনুমতি নেই — কোনো ইমেইল নেই',
            message: 'এই অ্যাকাউন্টে কোনো ইমেইল ঠিকানা পাওয়া যায়নি।',
          }
        : {
            title: 'Access Denied — No email found',
            message: 'No email address was found on this account.',
          };
    case 'email_unverified':
      return lang === 'bn'
        ? {
            title: 'অনুমতি নেই — ইমেইল ভেরিফাই করা নেই',
            message: `${safeEmail} ঠিকানাটি এখনো ভেরিফাই করা হয়নি। অ্যাডমিন প্যানেলে প্রবেশের আগে ইমেইল ভেরিফাই করুন।`,
          }
        : {
            title: 'Access Denied — Email unverified',
            message: `The email ${safeEmail} is not verified yet. Please verify your email before accessing the admin portal.`,
          };
    case 'pending_super_admin_transfer':
      return lang === 'bn'
        ? {
            title: 'সুপার অ্যাডমিন হস্তান্তর অপেক্ষমাণ',
            message:
              'আপনার নামে একটি সুপার অ্যাডমিন হস্তান্তর অপেক্ষমাণ আছে। নিচের ভেরিফিকেশন কোড দিয়ে নিশ্চিত করুন।',
          }
        : {
            title: 'Pending Super Admin Transfer',
            message:
              'A Super Admin transfer is pending for your email. Enter the 6-digit verification code below to confirm.',
          };
    case 'transferred_out': {
      const targetDisplay = transferredToEmail
        ? maskEmailForDisplay(transferredToEmail)
        : lang === 'bn'
          ? 'অন্য ঠিকানায়'
          : 'another address';
      return lang === 'bn'
        ? {
            title: 'অনুমতি নেই — অ্যাক্সেস হস্তান্তরিত',
            message: `সুপার অ্যাডমিন অ্যাক্সেস ${targetDisplay}-এ হস্তান্তর করা হয়েছে।`,
          }
        : {
            title: 'Access Denied — Access transferred',
            message: `Super Admin access has been transferred to ${targetDisplay}.`,
          };
    }
    case 'staff_inactive':
      return lang === 'bn'
        ? {
            title: 'অনুমতি নেই — অ্যাডমিন অ্যাক্সেস নিষ্ক্রিয়',
            message: `${safeEmail}-এর স্টাফ অ্যাডমিন অ্যাক্সেস বর্তমানে নিষ্ক্রিয় করা আছে।`,
          }
        : {
            title: 'Access Denied — Staff access inactive',
            message: `Staff admin access for ${safeEmail} is currently disabled.`,
          };
    case 'firestore_unavailable':
      return lang === 'bn'
        ? {
            title: 'সংযোগ ব্যর্থ — সার্ভার পাওয়া যাচ্ছে না',
            message:
              'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।',
          }
        : {
            title: 'Connection Failed — Server unavailable',
            message:
              'Could not reach the server to verify admin access. Check your internet connection and try again.',
          };
    case 'not_allowlisted':
    default:
      return lang === 'bn'
        ? {
            title: 'অনুমতি নেই — অনুমোদিত তালিকায় নেই',
            message: `${safeEmail} অনুমোদিত অ্যাডমিন তালিকায় নেই। শুধু অনুমোদিত অ্যাডমিন অ্যাকাউন্ট দিয়ে প্রবেশ করা যাবে।`,
          }
        : {
            title: 'Access Denied — Not allowlisted',
            message: `${safeEmail} is not on the authorized admin allowlist. Sign in with an authorized admin account.`,
          };
  }
}

export function isAuthUserEmailVerified(user: User): boolean {
  if (user.emailVerified) return true;
  // Google sign-in accounts are always verified by Google
  return user.providerData.some((p) => p.providerId === 'google.com');
}

function getFirestoreErrorCode(err: unknown): string {
  if (
    err &&
    typeof err === 'object' &&
    'code' in err &&
    typeof (err as { code?: unknown }).code === 'string'
  ) {
    return (err as { code: string }).code;
  }
  return '';
}

export async function fetchSuperAdminConfig(): Promise<SuperAdminConfigState | null> {
  try {
    const snap = await getDocFromServer(doc(db, 'platformSettings', 'superAdminConfig'));
    if (!snap.exists()) return null;
    const raw = snap.data();
    const activeEmail = normalizeAdminEmail(
      typeof raw.activeEmail === 'string' ? raw.activeEmail : ''
    );
    if (!activeEmail) return null;
    const tsMs = (v: unknown): number | null =>
      v instanceof Timestamp ? v.toMillis() : null;
    return {
      activeEmail,
      previousEmail:
        typeof raw.previousEmail === 'string' && raw.previousEmail
          ? normalizeAdminEmail(raw.previousEmail)
          : null,
      transferredAtMs: tsMs(raw.transferredAt),
      pendingTargetEmail:
        typeof raw.pendingTargetEmail === 'string' && raw.pendingTargetEmail
          ? normalizeAdminEmail(raw.pendingTargetEmail)
          : null,
      pendingRequestedBy:
        typeof raw.pendingRequestedBy === 'string' && raw.pendingRequestedBy
          ? normalizeAdminEmail(raw.pendingRequestedBy)
          : null,
      pendingRequestedAtMs: tsMs(raw.pendingRequestedAt),
      pendingExpiresAtMs: tsMs(raw.pendingExpiresAt),
      updatedByEmail: normalizeAdminEmail(
        typeof raw.updatedByEmail === 'string' ? raw.updatedByEmail : ''
      ),
      updatedAtMs: tsMs(raw.updatedAt),
    };
  } catch {
    return null;
  }
}

export type SuperAdminBootstrapResult =
  | { ok: true; created: boolean }
  | { ok: false; code: string; error: unknown };

/**
 * Bootstraps `platformSettings/superAdminConfig` on the first Super Admin sign-in
 * in a fresh environment (e.g. production) so the admin record exists and links
 * cleanly — never creates a member or mess record.
 * Never swallows errors silently: returns the exact Firestore error code on failure.
 */
export async function ensureSuperAdminConfigBootstrap(
  emailRaw: string
): Promise<SuperAdminBootstrapResult> {
  const email = normalizeAdminEmail(emailRaw);
  if (!email || (!isHardcodedSuperAdminOwner(email) && !isSuperAdminEmail(email))) {
    return { ok: true, created: false };
  }
  try {
    const cfgRef = doc(db, 'platformSettings', 'superAdminConfig');
    const existing = await getDocFromServer(cfgRef);
    if (existing.exists()) {
      const data = existing.data() as Record<string, unknown>;
      const rawActive = typeof data.activeEmail === 'string' ? data.activeEmail : '';
      const hasTransfer = data.transferredAt != null;
      const needsHeal =
        isHardcodedSuperAdminOwner(email)
          ? rawActive !== email || hasTransfer
          : !hasTransfer && rawActive !== email;
      if (!needsHeal) {
        return { ok: true, created: false };
      }
      await setDoc(cfgRef, {
        activeEmail: email,
        previousEmail: typeof data.previousEmail === 'string' ? normalizeAdminEmail(data.previousEmail) : null,
        transferredAt: null,
        pendingTargetEmail:
          typeof data.pendingTargetEmail === 'string' ? normalizeAdminEmail(data.pendingTargetEmail) : null,
        pendingRequestedBy:
          typeof data.pendingRequestedBy === 'string' ? normalizeAdminEmail(data.pendingRequestedBy) : null,
        pendingRequestedAt: data.pendingRequestedAt ?? null,
        pendingExpiresAt: data.pendingExpiresAt ?? null,
        verificationProofHash: null,
        updatedByEmail: email,
        updatedAt: serverTimestamp(),
      });
      return { ok: true, created: false };
    }
    await setDoc(cfgRef, {
      activeEmail: email,
      previousEmail: null,
      transferredAt: null,
      pendingTargetEmail: null,
      pendingRequestedBy: null,
      pendingRequestedAt: null,
      pendingExpiresAt: null,
      verificationProofHash: null,
      updatedByEmail: email,
      updatedAt: serverTimestamp(),
    });
    return { ok: true, created: true };
  } catch (err) {
    const code = getFirestoreErrorCode(err) || 'firestore-bootstrap-failed';
    return { ok: false, code, error: err };
  }
}

export async function resolveAdminAccess(
  user: User,
  lang: 'bn' | 'en' = 'bn'
): Promise<AdminAccessResolution> {
  const rawEmail = user.email ?? '';
  const email = normalizeAdminEmail(rawEmail);

  if (!email) {
    return {
      allowed: false,
      reasonCode: 'no_email',
      email: '',
      message: getAdminDenialDetails('no_email', '', lang).message,
    };
  }

  // Hardcoded Super Admin owner: never require email_verified or an existing admin doc,
  // and never allow env vars or a stale/corrupt config doc to lock out the owner.
  if (isHardcodedSuperAdminOwner(email)) {
    return {
      allowed: true,
      role: 'super_admin',
      email,
    };
  }

  if (!isAuthUserEmailVerified(user)) {
    return {
      allowed: false,
      reasonCode: 'email_unverified',
      email,
      message: getAdminDenialDetails('email_unverified', email, lang).message,
    };
  }

  const supConfig = await fetchSuperAdminConfig();
  const activeSuperEmail = supConfig?.activeEmail || null;

  if (activeSuperEmail ? email === activeSuperEmail : isSuperAdminEmail(email)) {
    return {
      allowed: true,
      role: 'super_admin',
      email,
    };
  }

  if (
    supConfig?.pendingTargetEmail &&
    supConfig.pendingTargetEmail === email &&
    supConfig.pendingExpiresAtMs &&
    supConfig.pendingExpiresAtMs > Date.now()
  ) {
    return {
      allowed: false,
      reasonCode: 'pending_super_admin_transfer',
      email,
      message: getAdminDenialDetails('pending_super_admin_transfer', email, lang).message,
      pendingTransfer: {
        requestedBy: supConfig.pendingRequestedBy || activeSuperEmail || SUPER_ADMIN_EMAILS[0],
        expiresAtMs: supConfig.pendingExpiresAtMs,
      },
    };
  }

  try {
    const staffRef = doc(db, 'platformAdmins', email);
    const snap = await getDoc(staffRef);
    if (!snap.exists()) {
      if (activeSuperEmail && isSuperAdminEmail(email)) {
        return {
          allowed: false,
          reasonCode: 'transferred_out',
          email,
          transferredToEmail: activeSuperEmail,
          message: getAdminDenialDetails('transferred_out', email, lang, activeSuperEmail).message,
        };
      }
      return {
        allowed: false,
        reasonCode: 'not_allowlisted',
        email,
        message: getAdminDenialDetails('not_allowlisted', email, lang).message,
      };
    }
    const data = snap.data();
    if (data.active !== true) {
      return {
        allowed: false,
        reasonCode: 'staff_inactive',
        email,
        message: getAdminDenialDetails('staff_inactive', email, lang).message,
      };
    }
    const staffRole: PlatformStaffRole = normalizeStaffRole(data.role);
    return {
      allowed: true,
      role: staffRole,
      email,
    };
  } catch (err) {
    const code = getFirestoreErrorCode(err);
    if (code === 'unavailable' || code === 'deadline-exceeded') {
      return {
        allowed: false,
        reasonCode: 'firestore_unavailable',
        email,
        message: getAdminDenialDetails('firestore_unavailable', email, lang).message,
      };
    }
    return {
      allowed: false,
      reasonCode: 'not_allowlisted',
      email,
      message: getAdminDenialDetails('not_allowlisted', email, lang).message,
    };
  }
}

export async function touchStaffLastLogin(
  emailLower: string,
  role?: PlatformAdminRole
): Promise<void> {
  if (role === 'super_admin' || isSuperAdminEmail(emailLower)) return;
  try {
    await updateDoc(doc(db, 'platformAdmins', emailLower), {
      lastLoginAt: serverTimestamp(),
    });
  } catch {
    // best effort
  }
}

/**
 * Live listener on a staff member's own platformAdmins/{email} doc so access
 * revocation takes effect immediately in open tabs as well as on next Firestore request.
 */
export function subscribeMyStaffRecord(
  emailLower: string,
  onRevoked: () => void,
  onRoleChanged?: (role: PlatformStaffRole) => void
): Unsubscribe {
  const ref = doc(db, 'platformAdmins', emailLower);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onRevoked();
        return;
      }
      const data = snap.data();
      if (data.active !== true) {
        onRevoked();
        return;
      }
      const role: PlatformStaffRole = normalizeStaffRole(data.role);
      onRoleChanged?.(role);
    },
    () => {
      onRevoked();
    }
  );
}

// ============================================================================
// Platform Audit Logging (Append-only)
// ============================================================================

export async function appendPlatformAudit(params: {
  actorEmail: string;
  action: PlatformAuditAction;
  targetType: PlatformAuditTargetType;
  targetId?: string | null;
  reason?: string | null;
  details?: string | null;
}): Promise<void> {
  const actorEmail = normalizeAdminEmail(params.actorEmail);
  if (!actorEmail) return;
  try {
    const auditRef = doc(collection(db, 'platformAudit'));
    await setDoc(auditRef, {
      at: serverTimestamp(),
      actorEmail,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId ? params.targetId.slice(0, 254) : null,
      reason: params.reason ? params.reason.trim().slice(0, 300) : null,
      details: params.details ? params.details.trim().slice(0, 500) : null,
    });
  } catch {
    // best-effort audit write (rules enforce strict validation)
  }
}

// ============================================================================
// Data Models for Admin Views
// ============================================================================

export interface AdminUserSummary {
  uid: string;
  name: string;
  email: string;
  phone?: string;
  photoURL?: string;
  createdAtMs: number | null;
  createdYMD: string | null;
  lastActiveAtMs: number | null;
  deactivated: boolean;
  deactivatedReason: string | null;
  deactivatedBy: string | null;
  deactivatedAtMs: number | null;
  feedBanned?: boolean;
  feedBanReason?: string | null;
  phoneVerified?: boolean;
  activeMessId?: string | null;
  currentMessName?: string | null;
  currentMessRole?: MessRole | null;
  messesLivedCount?: number | null;
}

export interface AdminUserMembershipItem {
  messId: string;
  messName: string;
  messArea: string;
  messDeactivated: boolean;
  role: MessRole;
  joinedAtMs: number | null;
}

export interface AdminMessSummary {
  id: string;
  name: string;
  area: string;
  monthStartDay: number;
  createdBy: string;
  createdAtMs: number | null;
  createdYMD: string | null;
  lastActivityAtMs: number | null;
  memberCount: number;
  deactivated: boolean;
  deactivatedReason: string | null;
  deactivatedBy: string | null;
  deactivatedAtMs: number | null;
  closed?: boolean;
  closedAtMs?: number | null;
  closedReason?: string | null;
  verified?: boolean;
  verifiedReason?: string | null;
  managerName: string;
  managerEmail: string;
  managerLastActiveAtMs?: number | null;
  vacantSeats?: number;
  activityStatus?: MessLifecycleBucket;
  healthFlags?: MessHealthFlag[];
  mealSettings: MealSettings;
  bazarSettings: BazarSettings;
  dutySettings: DutySettings;
}

export interface AdminMessStatusCounts {
  active: number;
  slow: number;
  atRisk: number;
  inactive90: number;
  closed: number;
  deactivated: number;
}

export interface AdminDashboardData {
  totalUsers: number;
  totalMesses: number;
  activeToday: number;
  active7d: number;
  active30d: number;
  activeMessesLast30d: number;
  activeMesses7d: number;
  messStatusCounts: AdminMessStatusCounts;
  totalMembersIncludingOffline: number;
  newUsersThisMonth: number;
  newMessesThisMonth: number;
  feedPostsCount: number | null;
  toLetPostsCount: number | null;
  enquiriesAggregateCount: number | null;
  vacantSeatsTotal: number;
  vacantSeatsByArea: AreaSeatStat[];
  closedMonthsCount: number | null;
  growth30d: {
    buckets: DailyGrowthBucket[];
    maxUsers: number;
    maxMesses: number;
    totalUsers30d: number;
    totalMesses30d: number;
  };
  recentMesses: AdminMessSummary[];
  recentUsers: AdminUserSummary[];
  firestoreConnected: boolean;
  loadedAtMs: number;
}

export interface AdminMessDetail {
  mess: AdminMessSummary;
  manager: {
    uid: string | null;
    name: string;
    email: string;
    mobile: string; // Always masked or empty — never raw phone
  };
  members: MessMember[];
  activeMemberCount: number;
  leftMemberCount: number;
  offlineMemberCount: number;
  roomsCount: number;
  rooms: MessRoom[];
  vacantSeats: number;
  publishedPostCount: number;
  enquiriesAggregate: number | null;
  healthFlags: MessHealthFlag[];
  currentMonthRangeLabel: string;
  currentMonthKey: string;
  /** Strictly null in Prompt 39 — admin never reads member হিসাব/meals/bazar/deposits */
  currentMonthHisab: HisabComputationResult | null;
  closedMonths: Array<{
    monthKey: string;
    version: number;
    closedAtMs: number | null;
    closedByName: string;
    totalBazar: number;
    totalMeals: number;
    mealRate: number | null;
  }>;
}

export interface AdminSystemInfo {
  appVersion: string;
  environment: string;
  firestoreConnected: boolean;
  pwaInstalls: number | null;
  openReportsCount: number | null;
  totalReportsCount: number | null;
  storageUsedBytes: number | null;
  storageQuotaBytes: number | null;
  checkedAtMs: number;
}

export interface PlatformStaffMember {
  email: string;
  role: PlatformStaffRole;
  active: boolean;
  addedBy: string;
  addedAtMs: number | null;
  lastLoginAtMs: number | null;
}

export interface PlatformAuditItem {
  id: string;
  atMs: number | null;
  actorEmail: string;
  action: PlatformAuditAction;
  targetType: PlatformAuditTargetType;
  targetId: string | null;
  reason: string | null;
  details: string | null;
}

export interface AppUpdateSettingsDoc {
  latestVersion: string;
  message: string;
  forceUpdate: boolean;
  link: string;
  updatedByEmail: string;
  updatedAtMs: number | null;
}

export interface PlatformBroadcastDoc {
  id: string;
  title: string;
  body: string;
  expiresAt: string | null;
  targetMode: 'all' | 'single';
  targetMessId: string | null;
  targetMessName: string | null;
  targetMessIds: string[];
  createdByEmail: string;
  createdAtMs: number | null;
  active: boolean;
  cancelledAtMs: number | null;
  cancelledByEmail: string | null;
  seenTotal?: number;
}

function tsToMs(val: unknown): number | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof (val as { toMillis?: unknown }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return val;
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof val === 'object') {
    const rec = val as { seconds?: unknown; _seconds?: unknown };
    const secs =
      typeof rec.seconds === 'number'
        ? rec.seconds
        : typeof rec._seconds === 'number'
          ? rec._seconds
          : null;
    if (secs !== null && Number.isFinite(secs)) {
      return secs * 1000;
    }
  }
  return null;
}

const adminLastActiveTouchMap = new Map<string, number>();

/**
 * Updates `users/{uid}.lastActiveAt` when the admin already has an existing app user doc.
 * Strictly NEVER auto-creates a user or mess document.
 */
export async function touchAdminLinkedUserLastActive(uid: string): Promise<void> {
  if (!uid) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const now = Date.now();
  const prev = adminLastActiveTouchMap.get(uid) ?? 0;
  if (now - prev < 5 * 60 * 1000) return;
  adminLastActiveTouchMap.set(uid, now);
  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) return;
    await updateDoc(userRef, { lastActiveAt: serverTimestamp() });
  } catch {
    adminLastActiveTouchMap.delete(uid);
  }
}

function mapUserDoc(uid: string, raw: Record<string, unknown>): AdminUserSummary {
  const createdAtMs = tsToMs(raw.createdAt);
  const createdAt =
    raw.createdAt instanceof Timestamp
      ? raw.createdAt
      : createdAtMs
        ? Timestamp.fromMillis(createdAtMs)
        : null;
  return {
    uid,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : 'ইউজার',
    email: typeof raw.email === 'string' ? raw.email : '',
    phone:
      typeof raw.phone === 'string'
        ? raw.phone
        : typeof raw.mobile === 'string'
          ? raw.mobile
          : '',
    photoURL: typeof raw.photoURL === 'string' ? raw.photoURL : undefined,
    createdAtMs,
    createdYMD: createdAt ? timestampToDhakaYMD(createdAt) : null,
    lastActiveAtMs: tsToMs(raw.lastActiveAt),
    deactivated: raw.deactivated === true,
    deactivatedReason:
      typeof raw.deactivatedReason === 'string' ? raw.deactivatedReason : null,
    deactivatedBy:
      typeof raw.deactivatedBy === 'string' ? raw.deactivatedBy : null,
    deactivatedAtMs: tsToMs(raw.deactivatedAt),
    feedBanned: raw.feedBanned === true,
    feedBanReason:
      typeof raw.feedBanReason === 'string' ? raw.feedBanReason : null,
    phoneVerified: raw.phoneVerified === true,
    activeMessId:
      typeof raw.activeMessId === 'string'
        ? raw.activeMessId
        : typeof raw.lastMessId === 'string'
          ? raw.lastMessId
          : null,
  };
}

function mapMessDoc(
  id: string,
  raw: Record<string, unknown>,
  usersById: Map<string, AdminUserSummary>
): AdminMessSummary {
  const createdBy = typeof raw.createdBy === 'string' ? raw.createdBy : '';
  const creator = usersById.get(createdBy);
  const createdAtMs = tsToMs(raw.createdAt);
  const createdAt =
    raw.createdAt instanceof Timestamp
      ? raw.createdAt
      : createdAtMs
        ? Timestamp.fromMillis(createdAtMs)
        : null;
  const rawLastActivityMs = tsToMs(raw.lastActivityAt);
  const rawManagerActiveMs = tsToMs(raw.managerLastActiveAt);
  const lastActivityAtMs =
    rawLastActivityMs && createdAtMs
      ? Math.max(rawLastActivityMs, createdAtMs)
      : rawLastActivityMs ?? createdAtMs;
  const deactivated = raw.deactivated === true;
  const closed = raw.closed === true;
  const managerLastActiveAtMs =
    rawManagerActiveMs && creator?.lastActiveAtMs
      ? Math.max(rawManagerActiveMs, creator.lastActiveAtMs)
      : creator?.lastActiveAtMs ?? rawManagerActiveMs ?? null;
  const negativeFundDays =
    typeof raw.negativeFundDays === 'number' ? raw.negativeFundDays : null;

  const summary: AdminMessSummary = {
    id,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : 'মেস',
    area: typeof raw.area === 'string' ? raw.area : '',
    monthStartDay:
      typeof raw.monthStartDay === 'number' &&
      raw.monthStartDay >= 1 &&
      raw.monthStartDay <= 28
        ? raw.monthStartDay
        : 1,
    createdBy,
    createdAtMs,
    createdYMD: createdAt ? timestampToDhakaYMD(createdAt) : null,
    lastActivityAtMs,
    memberCount: typeof raw.memberCount === 'number' ? raw.memberCount : 1,
    deactivated,
    deactivatedReason:
      typeof raw.deactivatedReason === 'string' ? raw.deactivatedReason : null,
    deactivatedBy:
      typeof raw.deactivatedBy === 'string' ? raw.deactivatedBy : null,
    deactivatedAtMs: tsToMs(raw.deactivatedAt),
    closed,
    closedAtMs: tsToMs(raw.closedAt),
    closedReason:
      typeof raw.closedReason === 'string' ? raw.closedReason : null,
    verified: raw.verified === true,
    verifiedReason:
      typeof raw.verifiedReason === 'string' ? raw.verifiedReason : null,
    managerName: creator?.name ?? 'ম্যানেজার',
    managerEmail: creator?.email ?? '',
    managerLastActiveAtMs,
    vacantSeats: 0,
    activityStatus: classifyMessStatus({
      deactivated,
      closed,
      lastActivityAtMs,
      createdAtMs,
    }),
    healthFlags: computeMessHealthFlags({
      deactivated,
      closed,
      lastActivityAtMs,
      createdAtMs,
      managerLastActiveAtMs,
      negativeFundDays,
    }),
    mealSettings: normalizeMealSettings(raw.mealSettings),
    bazarSettings: normalizeBazarSettings(raw.bazarSettings),
    dutySettings: normalizeDutySettings(raw.dutySettings),
  };
  return summary;
}

function mapMemberDoc(id: string, raw: Record<string, unknown>): MessMember {
  return {
    id,
    uid: typeof raw.uid === 'string' ? raw.uid : null,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : 'সদস্য',
    mobile: typeof raw.mobile === 'string' ? raw.mobile : '',
    photoURL: typeof raw.photoURL === 'string' ? raw.photoURL : undefined,
    role: raw.role === 'manager' ? 'manager' : 'member',
    status: raw.status === 'left' ? 'left' : 'active',
    isOffline: raw.isOffline === true || raw.uid == null,
    roomId: typeof raw.roomId === 'string' ? raw.roomId : null,
    bed: typeof raw.bed === 'string' ? raw.bed : '',
    joinDate:
      typeof raw.joinDate === 'string' && isValidYMD(raw.joinDate)
        ? raw.joinDate
        : timestampToDhakaYMD(
            (raw.joinedAt as Timestamp | undefined) ??
              (raw.createdAt as Timestamp | undefined)
          ),
    leaveDate:
      typeof raw.leaveDate === 'string' && isValidYMD(raw.leaveDate)
        ? raw.leaveDate
        : null,
    joinedAt: raw.joinedAt as Timestamp | undefined,
    appJoinedAt: (raw.appJoinedAt as Timestamp | null | undefined) ?? null,
    createdAt: raw.createdAt as Timestamp | undefined,
    updatedAt: raw.updatedAt as Timestamp | undefined,
    activeClaimCode:
      typeof raw.activeClaimCode === 'string' ? raw.activeClaimCode : null,
  };
}

// ============================================================================
// Live Connectivity Check & Dashboard Data
// ============================================================================

export async function checkFirestoreConnectivity(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'platformSettings', 'appUpdate'));
    return true;
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    // Only return true if server responded; unavailable/failed-precondition means offline
    if (code === 'permission-denied') return false;
    return false;
  }
}

export async function fetchAllAdminUsersAndMesses(): Promise<{
  users: AdminUserSummary[];
  usersById: Map<string, AdminUserSummary>;
  messes: AdminMessSummary[];
  publishedPosts: Array<Pick<ToLetPost, 'id' | 'messId' | 'area' | 'status' | 'seatsRemaining' | 'expiresAtMs'>>;
}> {
  const [usersSnap, messesSnap, postsSnap] = await Promise.all([
    getDocs(query(collection(db, 'users'), limit(500))),
    getDocs(query(collection(db, 'messes'), limit(500))),
    getDocs(
      query(
        collection(db, 'toLetPosts'),
        where('status', '==', 'published'),
        limit(300)
      )
    ).catch(() => null),
  ]);

  const users = usersSnap.docs.map((d) =>
    mapUserDoc(d.id, d.data() as Record<string, unknown>)
  );
  users.sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));

  const usersById = new Map<string, AdminUserSummary>();
  for (const u of users) {
    usersById.set(u.uid, u);
  }

  const nowMs = Date.now();
  const vacantByMess = new Map<string, number>();
  const publishedPosts: Array<
    Pick<ToLetPost, 'id' | 'messId' | 'area' | 'status' | 'seatsRemaining' | 'expiresAtMs'>
  > = [];

  if (postsSnap) {
    for (const d of postsSnap.docs) {
      const r = d.data() as Record<string, unknown>;
      const expMs = tsToMs(r.expiresAt) ?? 0;
      const seats = typeof r.seatsRemaining === 'number' ? Math.max(0, Math.floor(r.seatsRemaining)) : 0;
      const messId = String(r.messId ?? '');
      const item = {
        id: d.id,
        messId,
        area: String(r.area ?? ''),
        status: 'published' as const,
        seatsRemaining: seats,
        expiresAtMs: expMs,
      };
      publishedPosts.push(item);
      if (messId && seats >= 1 && !isToLetPostExpired(item, nowMs)) {
        vacantByMess.set(messId, (vacantByMess.get(messId) ?? 0) + seats);
      }
    }
  }

  const messes = messesSnap.docs.map((d) => {
    const m = mapMessDoc(d.id, d.data() as Record<string, unknown>, usersById);
    m.vacantSeats = vacantByMess.get(m.id) ?? 0;
    return m;
  });
  messes.sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));

  const messesById = new Map<string, AdminMessSummary>();
  for (const m of messes) messesById.set(m.id, m);

  for (const u of users) {
    if (u.activeMessId && messesById.has(u.activeMessId)) {
      const m = messesById.get(u.activeMessId)!;
      u.currentMessName = m.name;
      u.currentMessRole = m.createdBy === u.uid ? 'manager' : 'member';
    }
  }

  return { users, usersById, messes, publishedPosts };
}

/**
 * Fetches real Overview totals using ONLY metadata & aggregate counts.
 * NEVER reads private chat, হিসাব details, phones, or exact addresses.
 */
export async function fetchAdminDashboardData(): Promise<AdminDashboardData> {
  const nowMs = Date.now();
  const todayYMD = getTodayDhakaYMD();

  const [{ users, messes, publishedPosts }, firestoreConnected, feedPostsCount] =
    await Promise.all([
      fetchAllAdminUsersAndMesses(),
      checkFirestoreConnectivity(),
      getCountFromServer(collection(db, 'feedPosts'))
        .then((s) => s.data().count)
        .catch(() => null),
    ]);

  // Real member counts + aggregate toLetStats enquiries count (NO ledger docs, NO private chat!)
  let totalMembersIncludingOffline = 0;
  let enquiriesSum = 0;
  let enquiriesReadable = false;

  const perMessCounts = await Promise.all(
    messes.slice(0, 120).map(async (m) => {
      let memberCount = m.memberCount;
      let enqCount = 0;
      let readStats = false;
      try {
        const membersCountSnap = await getCountFromServer(
          collection(db, 'messes', m.id, 'members')
        );
        memberCount = membersCountSnap.data().count;
      } catch {
        memberCount = m.memberCount;
      }
      try {
        const statsSnap = await getDocs(
          query(collection(db, 'messes', m.id, 'toLetStats'), limit(20))
        );
        readStats = true;
        statsSnap.docs.forEach((docSnap) => {
          const r = docSnap.data() as Record<string, unknown>;
          if (typeof r.enquiries === 'number' && Number.isFinite(r.enquiries)) {
            enqCount += r.enquiries;
          }
        });
      } catch {
        // leave null/uncounted if inaccessible
      }
      return { memberCount, enqCount, readStats };
    })
  );

  for (const c of perMessCounts) {
    totalMembersIncludingOffline += c.memberCount;
    if (c.readStats) {
      enquiriesReadable = true;
      enquiriesSum += c.enqCount;
    }
  }
  // Include fallback member counts beyond the first 120 messes so Dashboard matches Analytics
  for (const extraMess of messes.slice(120)) {
    totalMembersIncludingOffline += extraMess.memberCount;
  }

  const activeWindows = computeUserActiveWindows(users, nowMs);
  const vacantAgg = aggregateVacantSeatsByArea(publishedPosts, nowMs);

  const messStatusCounts: AdminMessStatusCounts = {
    active: 0,
    slow: 0,
    atRisk: 0,
    inactive90: 0,
    closed: 0,
    deactivated: 0,
  };
  for (const m of messes) {
    const bucket = m.activityStatus ?? classifyMessStatus(m, nowMs);
    if (bucket === 'active') messStatusCounts.active += 1;
    else if (bucket === 'slow') messStatusCounts.slow += 1;
    else if (bucket === 'at_risk') messStatusCounts.atRisk += 1;
    else if (bucket === 'inactive_90') messStatusCounts.inactive90 += 1;
    else if (bucket === 'closed') messStatusCounts.closed += 1;
    else if (bucket === 'deactivated') messStatusCounts.deactivated += 1;
  }

  // Strictly match Messes tab (Active <=7d + Slow 8-30d; excludes closed & deactivated messes)
  const activeMesses7d = messStatusCounts.active;
  const activeMessesLast30d = messStatusCounts.active + messStatusCounts.slow;

  const newUsersThisMonth = users.filter((u) =>
    isSameDhakaCalendarMonth(u.createdYMD, todayYMD)
  ).length;

  const newMessesThisMonth = messes.filter((m) =>
    isSameDhakaCalendarMonth(m.createdYMD, todayYMD)
  ).length;

  const growth30d = buildLast30DaysGrowth(
    users.map((u) => u.createdYMD),
    messes.map((m) => m.createdYMD),
    todayYMD
  );

  return {
    totalUsers: users.length,
    totalMesses: messes.length,
    activeToday: activeWindows.activeToday,
    active7d: activeWindows.active7d,
    active30d: activeWindows.active30d,
    activeMessesLast30d,
    activeMesses7d,
    messStatusCounts,
    totalMembersIncludingOffline,
    newUsersThisMonth,
    newMessesThisMonth,
    feedPostsCount,
    toLetPostsCount: vacantAgg.totalPosts,
    enquiriesAggregateCount: enquiriesReadable ? enquiriesSum : null,
    vacantSeatsTotal: vacantAgg.totalVacantSeats,
    vacantSeatsByArea: vacantAgg.byArea,
    closedMonthsCount: null, // Privacy rule: admin never reads member months/ledger
    growth30d,
    recentMesses: messes.slice(0, 6),
    recentUsers: users.slice(0, 6),
    firestoreConnected,
    loadedAtMs: nowMs,
  };
}

// ============================================================================
// Tab 2: Messes — Read-only Detail, Deactivate/Reactivate, Manager Transfer
// ============================================================================

/**
 * STRICT PRIVACY: Fetches ONLY metadata + aggregate counts for a mess.
 * NEVER reads meals, bazar, deposits, depositRequests, fixedCosts, months,
 * private chat, phone numbers, or exact address.
 */
export async function fetchAdminMessDetail(
  mess: AdminMessSummary,
  usersById: Map<string, AdminUserSummary>
): Promise<AdminMessDetail> {
  const todayYMD = getTodayDhakaYMD();
  const currentRange = getMessMonthRange(todayYMD, mess.monthStartDay);

  const [membersSnap, roomsSnap, postsSnap, statsSnap] = await Promise.all([
    getDocs(collection(db, 'messes', mess.id, 'members')),
    getDocs(collection(db, 'messes', mess.id, 'rooms')).catch(() => null),
    getDocs(
      query(
        collection(db, 'toLetPosts'),
        where('messId', '==', mess.id),
        where('status', '==', 'published'),
        limit(30)
      )
    ).catch(() => null),
    getDocs(
      query(collection(db, 'messes', mess.id, 'toLetStats'), limit(30))
    ).catch(() => null),
  ]);

  // Strip phone/mobile fields so admin never inspects personal contact numbers
  const members = membersSnap.docs.map((d) => {
    const m = mapMemberDoc(d.id, d.data() as Record<string, unknown>);
    m.mobile = '';
    return m;
  });

  const rooms: MessRoom[] = roomsSnap
    ? roomsSnap.docs.map((d) => {
        const raw = d.data();
        return {
          id: d.id,
          name: typeof raw.name === 'string' ? raw.name : 'রুম',
          bedCount: typeof raw.bedCount === 'number' ? raw.bedCount : 1,
          createdAt: raw.createdAt as Timestamp | undefined,
          updatedAt: raw.updatedAt as Timestamp | undefined,
        };
      })
    : [];

  let vacantSeats = 0;
  let publishedPostCount = 0;
  if (postsSnap) {
    const nowMs = Date.now();
    for (const d of postsSnap.docs) {
      const r = d.data() as Record<string, unknown>;
      const seats = typeof r.seatsRemaining === 'number' ? Math.max(0, Math.floor(r.seatsRemaining)) : 0;
      const expMs = tsToMs(r.expiresAt) ?? 0;
      if (seats >= 1 && !isToLetPostExpired({ status: 'published', expiresAtMs: expMs }, nowMs)) {
        publishedPostCount += 1;
        vacantSeats += seats;
      }
    }
  }

  let enquiriesAggregate: number | null = null;
  if (statsSnap) {
    enquiriesAggregate = 0;
    for (const d of statsSnap.docs) {
      const r = d.data() as Record<string, unknown>;
      if (typeof r.enquiries === 'number' && Number.isFinite(r.enquiries)) {
        enquiriesAggregate += r.enquiries;
      }
    }
  }

  const managerMember = members.find(
    (m) => m.role === 'manager' && m.status === 'active'
  );
  const managerUser = managerMember?.uid
    ? usersById.get(managerMember.uid)
    : undefined;

  const activeMemberCount = members.filter((m) => m.status === 'active').length;
  const leftMemberCount = members.filter((m) => m.status === 'left').length;
  const offlineMemberCount = members.filter((m) => m.isOffline).length;

  const healthFlags = computeMessHealthFlags({
    deactivated: mess.deactivated,
    closed: mess.closed,
    lastActivityAtMs: mess.lastActivityAtMs,
    createdAtMs: mess.createdAtMs,
    managerLastActiveAtMs: managerUser?.lastActiveAtMs ?? mess.managerLastActiveAtMs ?? null,
  });

  return {
    mess: {
      ...mess,
      managerName: managerMember?.name ?? mess.managerName,
      managerEmail: managerUser?.email ?? mess.managerEmail,
      vacantSeats,
      healthFlags,
    },
    manager: {
      uid: managerMember?.uid ?? null,
      name: managerMember?.name ?? mess.managerName,
      email: managerUser?.email ?? mess.managerEmail,
      mobile: '', // Privacy rule: phone numbers never displayed in admin
    },
    members,
    activeMemberCount,
    leftMemberCount,
    offlineMemberCount,
    roomsCount: rooms.length,
    rooms,
    vacantSeats,
    publishedPostCount,
    enquiriesAggregate,
    healthFlags,
    currentMonthRangeLabel: currentRange.label,
    currentMonthKey: currentRange.monthKey,
    currentMonthHisab: null,
    closedMonths: [],
  };
}

export async function setMessDeactivated(params: {
  messId: string;
  messName: string;
  deactivated: boolean;
  reason: string;
  actorEmail: string;
}): Promise<void> {
  const trimmedReason = params.reason.trim();
  if (params.deactivated && trimmedReason.length < 3) {
    throw new Error('নিষ্ক্রিয় করার কারণ কমপক্ষে ৩ অক্ষরের হতে হবে।');
  }

  const actorEmail = normalizeAdminEmail(params.actorEmail);
  await updateDoc(doc(db, 'messes', params.messId), {
    deactivated: params.deactivated,
    deactivatedReason: params.deactivated ? trimmedReason.slice(0, 300) : null,
    deactivatedAt: params.deactivated ? serverTimestamp() : null,
    deactivatedBy: actorEmail,
  });

  await appendPlatformAudit({
    actorEmail,
    action: params.deactivated ? 'mess_deactivate' : 'mess_reactivate',
    targetType: 'mess',
    targetId: params.messId,
    reason: trimmedReason || null,
    details: params.deactivated
      ? `মেস নিষ্ক্রিয়: ${params.messName}`
      : `মেস সক্রিয়: ${params.messName}`,
  });
}

/**
 * Support manager transfer: atomically promotes an existing active app member
 * to manager and demotes the previous manager to member.
 * Recorded in BOTH the mess's auditLog and platformAudit.
 */
export async function transferMessManager(params: {
  messId: string;
  messName: string;
  oldManager: MessMember;
  newManager: MessMember;
  reason: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const trimmedReason = params.reason.trim();
  if (trimmedReason.length < 3) {
    throw new Error('ম্যানেজার বদলের কারণ কমপক্ষে ৩ অক্ষরের হতে হবে।');
  }
  if (!params.oldManager.uid || !params.newManager.uid) {
    throw new Error('শুধু সক্রিয় অ্যাপ সদস্যকেই ম্যানেজার করা যাবে।');
  }
  if (params.oldManager.id === params.newManager.id) {
    throw new Error('নতুন ম্যানেজার বর্তমান ম্যানেজারের চেয়ে আলাদা হতে হবে।');
  }
  if (params.newManager.isOffline || params.newManager.status !== 'active') {
    throw new Error('শুধু সক্রিয় অ্যাপ সদস্যকেই ম্যানেজার করা যাবে।');
  }

  const actorEmail = normalizeAdminEmail(params.actorEmail);
  const batch = writeBatch(db);

  batch.update(
    doc(db, 'messes', params.messId, 'members', params.oldManager.id),
    {
      role: 'member',
      updatedAt: serverTimestamp(),
    }
  );
  batch.update(
    doc(db, 'messes', params.messId, 'members', params.newManager.id),
    {
      role: 'manager',
      updatedAt: serverTimestamp(),
    }
  );
  batch.update(
    doc(db, 'users', params.oldManager.uid, 'memberships', params.messId),
    {
      role: 'member',
    }
  );
  batch.update(
    doc(db, 'users', params.newManager.uid, 'memberships', params.messId),
    {
      role: 'manager',
    }
  );

  const messAuditRef = doc(collection(db, 'messes', params.messId, 'auditLog'));
  batch.set(messAuditRef, {
    at: serverTimestamp(),
    actorUid: params.actorUid,
    actorName: 'MessFamily সাপোর্ট',
    actorRole: 'admin',
    type: 'member',
    monthKey: null,
    memberId: params.newManager.id,
    text: `সাপোর্ট টিম ম্যানেজার পরিবর্তন করেছে: ${params.oldManager.name} → ${params.newManager.name} (কারণ: ${trimmedReason})`,
    before: params.oldManager.name,
    after: params.newManager.name,
  });

  await batch.commit();

  await appendPlatformAudit({
    actorEmail,
    action: 'manager_transfer',
    targetType: 'mess',
    targetId: params.messId,
    reason: trimmedReason,
    details: `${params.messName}: ${params.oldManager.name} → ${params.newManager.name}`,
  });
}

// ============================================================================
// Tab 3: Users — Detail & Deactivate/Reactivate
// ============================================================================

export async function fetchAdminUserMemberships(
  uid: string,
  messesById: Map<string, AdminMessSummary>
): Promise<AdminUserMembershipItem[]> {
  const snap = await getDocs(collection(db, 'users', uid, 'memberships'));
  const items: AdminUserMembershipItem[] = snap.docs.map((d) => {
    const raw = d.data();
    const messId = typeof raw.messId === 'string' ? raw.messId : d.id;
    const mess = messesById.get(messId);
    return {
      messId,
      messName: mess?.name ?? messId,
      messArea: mess?.area ?? '',
      messDeactivated: mess?.deactivated ?? false,
      role: raw.role === 'manager' ? 'manager' : 'member',
      joinedAtMs: tsToMs(raw.joinedAt),
    };
  });
  items.sort((a, b) => (b.joinedAtMs ?? 0) - (a.joinedAtMs ?? 0));
  return items;
}

export async function setUserDeactivated(params: {
  targetUser: AdminUserSummary;
  deactivated: boolean;
  reason: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  if (params.targetUser.uid === params.actorUid) {
    throw new Error('নিজের অ্যাকাউন্ট নিষ্ক্রিয় করা যাবে না।');
  }
  if (isSuperAdminEmail(params.targetUser.email)) {
    throw new Error('সুপার অ্যাডমিন অ্যাকাউন্ট নিষ্ক্রিয় করা যাবে না।');
  }
  const trimmedReason = params.reason.trim();
  if (params.deactivated && trimmedReason.length < 3) {
    throw new Error('নিষ্ক্রিয় করার কারণ কমপক্ষে ৩ অক্ষরের হতে হবে।');
  }

  const actorEmail = normalizeAdminEmail(params.actorEmail);
  await updateDoc(doc(db, 'users', params.targetUser.uid), {
    deactivated: params.deactivated,
    deactivatedReason: params.deactivated ? trimmedReason.slice(0, 300) : null,
    deactivatedAt: params.deactivated ? serverTimestamp() : null,
    deactivatedBy: actorEmail,
  });

  await appendPlatformAudit({
    actorEmail,
    action: params.deactivated ? 'user_deactivate' : 'user_reactivate',
    targetType: 'user',
    targetId: params.targetUser.uid,
    reason: trimmedReason || null,
    details: `${params.targetUser.name} (${params.targetUser.email})`,
  });
}

// ============================================================================
// Tab 4: Broadcast Notices (Platform -> Mess Notices)
// ============================================================================

export async function fetchPlatformBroadcasts(): Promise<PlatformBroadcastDoc[]> {
  const snap = await getDocs(
    query(
      collection(db, 'platformBroadcasts'),
      orderBy('createdAt', 'desc'),
      limit(100)
    )
  );
  return snap.docs.map((d) => {
    const raw = d.data();
    return {
      id: d.id,
      title: String(raw.title ?? ''),
      body: String(raw.body ?? ''),
      expiresAt:
        typeof raw.expiresAt === 'string' && isValidYMD(raw.expiresAt)
          ? raw.expiresAt
          : null,
      targetMode: raw.targetMode === 'single' ? 'single' : 'all',
      targetMessId:
        typeof raw.targetMessId === 'string' ? raw.targetMessId : null,
      targetMessName:
        typeof raw.targetMessName === 'string' ? raw.targetMessName : null,
      targetMessIds: Array.isArray(raw.targetMessIds)
        ? raw.targetMessIds.filter((x): x is string => typeof x === 'string')
        : [],
      createdByEmail: String(raw.createdByEmail ?? ''),
      createdAtMs: tsToMs(raw.createdAt),
      active: raw.active === true,
      cancelledAtMs: tsToMs(raw.cancelledAt),
      cancelledByEmail:
        typeof raw.cancelledByEmail === 'string' ? raw.cancelledByEmail : null,
    };
  });
}

export async function fetchBroadcastSeenCount(
  broadcast: PlatformBroadcastDoc
): Promise<number> {
  if (broadcast.targetMessIds.length === 0) return 0;
  const noticeId = `pb_${broadcast.id}`;
  const counts = await Promise.all(
    broadcast.targetMessIds.slice(0, 100).map(async (messId) => {
      try {
        const snap = await getDoc(
          doc(db, 'messes', messId, 'notices', noticeId)
        );
        if (!snap.exists()) return 0;
        const seenBy = snap.data().seenBy;
        return Array.isArray(seenBy) ? seenBy.length : 0;
      } catch {
        return 0;
      }
    })
  );
  return counts.reduce((sum, n) => sum + n, 0);
}

export async function sendPlatformBroadcast(params: {
  title: string;
  body: string;
  expiresAt: string | null;
  targetMode: 'all' | 'single';
  segment?: BroadcastSegment;
  segmentArea?: string;
  targetMess?: AdminMessSummary | null;
  allMesses: AdminMessSummary[];
  actorUid: string;
  actorEmail: string;
}): Promise<{ broadcastId: string; deliveredCount: number }> {
  const segment: BroadcastSegment =
    params.segment ?? (params.targetMode === 'single' ? 'single' : 'all');
  const rawTitle = params.title.trim();
  const title =
    segment === 'managers_only' && !rawTitle.startsWith('[ম্যানেজার]')
      ? `[ম্যানেজার] ${rawTitle}`.slice(0, 150)
      : rawTitle;
  const body = params.body.trim();
  if (!title || title.length > 150) {
    throw new Error('শিরোনাম ১ থেকে ১৫০ অক্ষরের মধ্যে হতে হবে।');
  }
  if (!body || body.length > 2000) {
    throw new Error('ঘোষণার বিবরণ ১ থেকে ২০০০ অক্ষরের মধ্যে হতে হবে।');
  }
  const expiresAt =
    params.expiresAt && isValidYMD(params.expiresAt) ? params.expiresAt : null;

  const targetedMesses = filterMessesForBroadcastSegment(params.allMesses, segment, {
    area: params.segmentArea,
    singleMessId: params.targetMess?.id,
  });
  const targetMessIds = targetedMesses.map((m) => m.id).slice(0, 500);

  if (targetMessIds.length === 0) {
    throw new Error('এই সেগমেন্টে কোনো সক্রিয় মেস পাওয়া যায়নি।');
  }

  const ruleTargetMode: 'all' | 'single' = segment === 'all' ? 'all' : 'single';
  const segmentLabel =
    segment === 'all'
      ? null
      : segment === 'area'
        ? `এলাকা: ${(params.segmentArea ?? '').trim()}`
        : segment === 'managers_only'
          ? 'শুধু ম্যানেজার'
          : segment === 'inactive'
            ? 'ধীর/বন্ধপ্রায় মেস (8d+)'
            : params.targetMess?.name ?? 'নির্দিষ্ট মেস';

  const actorEmail = normalizeAdminEmail(params.actorEmail);
  const broadcastRef = doc(collection(db, 'platformBroadcasts'));
  const broadcastId = broadcastRef.id;
  const noticeId = `pb_${broadcastId}`;

  await setDoc(broadcastRef, {
    title,
    body,
    expiresAt,
    targetMode: ruleTargetMode,
    targetMessId:
      segment === 'single' ? (params.targetMess?.id ?? null) : null,
    targetMessName: segmentLabel ? segmentLabel.slice(0, 150) : null,
    targetMessIds,
    createdByEmail: actorEmail,
    createdAt: serverTimestamp(),
    active: true,
    cancelledAt: null,
    cancelledByEmail: null,
  });

  // Deliver to target messes' notice boards in chunks of 400
  let deliveredCount = 0;
  for (let i = 0; i < targetMessIds.length; i += 400) {
    const chunk = targetMessIds.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const messId of chunk) {
      batch.set(doc(db, 'messes', messId, 'notices', noticeId), {
        title,
        body,
        pinned: true,
        expiresAt,
        source: 'platform',
        senderName:
          segment === 'managers_only'
            ? 'Mess Manager টিম (ম্যানেজার)'
            : 'Mess Manager টিম',
        broadcastId,
        createdBy: params.actorUid,
        createdByName: 'Mess Manager টিম',
        createdAt: serverTimestamp(),
        updatedAt: null,
        deleted: false,
        seenBy: [],
      });
    }
    await batch.commit();
    deliveredCount += chunk.length;
  }

  await appendPlatformAudit({
    actorEmail,
    action: 'broadcast_send',
    targetType: 'broadcast',
    targetId: broadcastId,
    details: `${segmentLabel ?? 'সকল মেস'} (${deliveredCount}টি): ${title}`,
  });

  return { broadcastId, deliveredCount };
}

export async function cancelPlatformBroadcast(params: {
  broadcast: PlatformBroadcastDoc;
  allMessIds: string[];
  actorEmail: string;
}): Promise<void> {
  const actorEmail = normalizeAdminEmail(params.actorEmail);
  await updateDoc(doc(db, 'platformBroadcasts', params.broadcast.id), {
    active: false,
    cancelledAt: serverTimestamp(),
    cancelledByEmail: actorEmail,
  });

  // Hide on every target mess (and any newly created messes for 'all' broadcasts)
  const messIdSet = new Set<string>(params.broadcast.targetMessIds);
  if (params.broadcast.targetMode === 'all') {
    for (const id of params.allMessIds) messIdSet.add(id);
  }
  const noticeId = `pb_${params.broadcast.id}`;

  await Promise.all(
    Array.from(messIdSet).map(async (messId) => {
      try {
        const ref = doc(db, 'messes', messId, 'notices', noticeId);
        const snap = await getDoc(ref);
        if (snap.exists() && snap.data().deleted !== true) {
          await updateDoc(ref, {
            deleted: true,
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // ignore if mess didn't have this broadcast doc
      }
    })
  );

  await appendPlatformAudit({
    actorEmail,
    action: 'broadcast_cancel',
    targetType: 'broadcast',
    targetId: params.broadcast.id,
    details: `ঘোষণা বাতিল: ${params.broadcast.title}`,
  });
}

// ============================================================================
// Tab 5: App Update Settings
// ============================================================================

export async function fetchAppUpdateSettings(
  source: 'main' | 'admin' = 'main'
): Promise<AppUpdateSettingsDoc | null> {
  const targetDb = source === 'admin' ? db : mainDb;
  const snap = await getDoc(doc(targetDb, 'platformSettings', 'appUpdate'));
  if (!snap.exists()) return null;
  const raw = snap.data();
  return {
    latestVersion:
      typeof raw.latestVersion === 'string' && raw.latestVersion.trim()
        ? raw.latestVersion.trim()
        : APP_VERSION,
    message: typeof raw.message === 'string' ? raw.message : '',
    forceUpdate: raw.forceUpdate === true,
    link: typeof raw.link === 'string' ? raw.link : '',
    updatedByEmail:
      typeof raw.updatedByEmail === 'string' ? raw.updatedByEmail : '',
    updatedAtMs: tsToMs(raw.updatedAt),
  };
}

export async function saveAppUpdateSettings(params: {
  latestVersion: string;
  message: string;
  forceUpdate: boolean;
  link: string;
  actorEmail: string;
}): Promise<void> {
  const latestVersion = params.latestVersion.trim();
  if (!isValidSemver(latestVersion)) {
    throw new Error('ভার্সন নম্বর সঠিক নয় (যেমন: 1.1.0)।');
  }
  const message = params.message.trim();
  if (message.length > 500) {
    throw new Error('বার্তা ৫০০ অক্ষরের মধ্যে হতে হবে।');
  }
  const link = params.link.trim();
  if (link && !isSafeHttpsUrl(link)) {
    throw new Error('লিংক অবশ্যই https:// দিয়ে শুরু হতে হবে।');
  }

  const actorEmail = normalizeAdminEmail(params.actorEmail);
  await setDoc(doc(db, 'platformSettings', 'appUpdate'), {
    latestVersion,
    message,
    forceUpdate: params.forceUpdate,
    link: link || null,
    updatedByEmail: actorEmail,
    updatedAt: serverTimestamp(),
  });

  await appendPlatformAudit({
    actorEmail,
    action: 'app_update_save',
    targetType: 'settings',
    targetId: 'appUpdate',
    details: `ভার্সন ${latestVersion}, বাধ্যতামূলক: ${params.forceUpdate ? 'হ্যাঁ' : 'না'}`,
  });
}

// ============================================================================
// Tab 6: Staff & Security (Super Admin ONLY)
// ============================================================================

export async function fetchPlatformStaff(): Promise<PlatformStaffMember[]> {
  const snap = await getDocs(collection(db, 'platformAdmins'));
  const staff: PlatformStaffMember[] = snap.docs.map((d) => {
    const raw = d.data();
    return {
      email: d.id,
      role: normalizeStaffRole(raw.role),
      active: raw.active === true,
      addedBy: typeof raw.addedBy === 'string' ? raw.addedBy : '',
      addedAtMs: tsToMs(raw.addedAt),
      lastLoginAtMs: tsToMs(raw.lastLoginAt),
    };
  });
  staff.sort((a, b) => (b.addedAtMs ?? 0) - (a.addedAtMs ?? 0));
  return staff;
}

export async function addPlatformStaff(params: {
  email: string;
  role: PlatformStaffRole;
  actorEmail: string;
}): Promise<void> {
  const email = normalizeAdminEmail(params.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('সঠিক ইমেইল ঠিকানা লিখুন।');
  }
  const supConfig = await fetchSuperAdminConfig();
  const activeSuperEmail = supConfig?.activeEmail || null;
  if (
    isHardcodedSuperAdminOwner(email) ||
    (activeSuperEmail ? email === activeSuperEmail : isSuperAdminEmail(email))
  ) {
    throw new Error('এই ইমেইলটি ইতিমধ্যেই সুপার অ্যাডমিন হিসেবে সক্রিয় আছে।');
  }
  const actorEmail = normalizeAdminEmail(params.actorEmail);
  const ref = doc(db, 'platformAdmins', email);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    throw new Error('এই ইমেইলটি ইতিমধ্যেই স্টাফ তালিকায় আছে।');
  }

  await setDoc(ref, {
    email,
    role: params.role,
    active: true,
    addedBy: actorEmail,
    addedAt: serverTimestamp(),
    lastLoginAt: null,
  });

  await appendPlatformAudit({
    actorEmail,
    action: 'staff_add',
    targetType: 'staff',
    targetId: email,
    details: `রোল: ${getAdminRoleLabel(params.role, 'bn')}`,
  });
}

// ============================================================================
// Verified Super Admin Transfer (UID & member/mess data unchanged)
// ============================================================================

async function sha256Hex(input: string): Promise<string> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw new Error('এই ব্রাউজারে নিরাপদ ক্রিপ্টো ভেরিফিকেশন সমর্থিত নয়।');
  }
  const encoded = new TextEncoder().encode(input);
  const digest = await window.crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateTransferVerificationCode(): string {
  const bytes = new Uint32Array(1);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    bytes[0] = Math.floor(Math.random() * 1_000_000);
  }
  return String((bytes[0] % 900_000) + 100_000);
}

export async function initiateSuperAdminTransfer(params: {
  currentEmail: string;
  targetEmail: string;
}): Promise<{
  verificationCode: string;
  targetEmail: string;
  expiresAtMs: number;
}> {
  const currentEmail = normalizeAdminEmail(params.currentEmail);
  const targetEmail = normalizeAdminEmail(params.targetEmail);

  if (!isGmailAddress(targetEmail)) {
    throw new Error('নতুন সুপার অ্যাডমিনের জন্য সঠিক Gmail (@gmail.com) ঠিকানা লিখুন।');
  }
  if (targetEmail === currentEmail) {
    throw new Error('বর্তমান এবং নতুন সুপার অ্যাডমিন ইমেইল আলাদা হতে হবে।');
  }

  const verificationCode = generateTransferVerificationCode();
  const codeHash = await sha256Hex(`${targetEmail}:${verificationCode}`);
  const expiresAtMs = Date.now() + 24 * 60 * 60 * 1000;
  const expiresTs = Timestamp.fromMillis(expiresAtMs);

  const existing = await fetchSuperAdminConfig();
  const cfgRef = doc(db, 'platformSettings', 'superAdminConfig');
  const secRef = doc(db, 'platformSettings', 'superAdminTransferSecret');

  const batch = writeBatch(db);
  batch.set(cfgRef, {
    activeEmail: currentEmail,
    previousEmail: existing?.previousEmail ?? null,
    transferredAt: existing?.transferredAtMs
      ? Timestamp.fromMillis(existing.transferredAtMs)
      : null,
    pendingTargetEmail: targetEmail,
    pendingRequestedBy: currentEmail,
    pendingRequestedAt: serverTimestamp(),
    pendingExpiresAt: expiresTs,
    verificationProofHash: null,
    updatedByEmail: currentEmail,
    updatedAt: serverTimestamp(),
  });
  batch.set(secRef, {
    targetEmail,
    codeHash,
    requestedBy: currentEmail,
    expiresAt: expiresTs,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();

  await appendPlatformAudit({
    actorEmail: currentEmail,
    action: 'super_admin_transfer_request',
    targetType: 'staff',
    targetId: targetEmail,
    details: `${currentEmail} → ${targetEmail} হস্তান্তর কোড তৈরি হয়েছে`,
  });

  return { verificationCode, targetEmail, expiresAtMs };
}

export async function cancelSuperAdminTransfer(actorEmail: string): Promise<void> {
  const email = normalizeAdminEmail(actorEmail);
  const existing = await fetchSuperAdminConfig();
  const cfgRef = doc(db, 'platformSettings', 'superAdminConfig');
  const secRef = doc(db, 'platformSettings', 'superAdminTransferSecret');

  const batch = writeBatch(db);
  batch.set(cfgRef, {
    activeEmail: existing?.activeEmail || email,
    previousEmail: existing?.previousEmail ?? null,
    transferredAt: existing?.transferredAtMs
      ? Timestamp.fromMillis(existing.transferredAtMs)
      : null,
    pendingTargetEmail: null,
    pendingRequestedBy: null,
    pendingRequestedAt: null,
    pendingExpiresAt: null,
    verificationProofHash: null,
    updatedByEmail: email,
    updatedAt: serverTimestamp(),
  });
  batch.delete(secRef);
  await batch.commit();

  await appendPlatformAudit({
    actorEmail: email,
    action: 'super_admin_transfer_cancel',
    targetType: 'staff',
    targetId: existing?.pendingTargetEmail ?? null,
    details: 'সুপার অ্যাডমিন হস্তান্তর অনুরোধ বাতিল করা হয়েছে',
  });
}

export async function acceptSuperAdminTransfer(params: {
  targetEmail: string;
  verificationCode: string;
}): Promise<void> {
  const targetEmail = normalizeAdminEmail(params.targetEmail);
  const cleanCode = params.verificationCode.trim().replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    throw new Error('৬ অঙ্কের সঠিক ভেরিফিকেশন কোড লিখুন।');
  }

  const existing = await fetchSuperAdminConfig();
  if (!existing || existing.pendingTargetEmail !== targetEmail) {
    throw new Error('এই Gmail-এর নামে কোনো সক্রিয় সুপার অ্যাডমিন হস্তান্তর অনুরোধ নেই।');
  }
  if (!existing.pendingExpiresAtMs || existing.pendingExpiresAtMs <= Date.now()) {
    throw new Error('ভেরিফিকেশন কোডের মেয়াদ শেষ হয়েছে। বর্তমান সুপার অ্যাডমিনের কাছ থেকে নতুন কোড নিন।');
  }

  const verificationProofHash = await sha256Hex(`${targetEmail}:${cleanCode}`);
  const cfgRef = doc(db, 'platformSettings', 'superAdminConfig');

  try {
    await updateDoc(cfgRef, {
      activeEmail: targetEmail,
      previousEmail: existing.activeEmail,
      transferredAt: serverTimestamp(),
      pendingTargetEmail: null,
      pendingRequestedBy: null,
      pendingRequestedAt: null,
      pendingExpiresAt: null,
      verificationProofHash,
      updatedByEmail: targetEmail,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    const code = getFirestoreErrorCode(err);
    if (code === 'permission-denied') {
      throw new Error('ভেরিফিকেশন কোড মেলেনি বা মেয়াদ শেষ হয়েছে।');
    }
    throw err;
  }

  // Clean up one-time secret after becoming Super Admin (best-effort)
  try {
    await deleteDoc(doc(db, 'platformSettings', 'superAdminTransferSecret'));
  } catch {
    // ignore non-fatal cleanup failure
  }

  await appendPlatformAudit({
    actorEmail: targetEmail,
    action: 'super_admin_transfer_accept',
    targetType: 'staff',
    targetId: targetEmail,
    details: `${existing.activeEmail} → ${targetEmail} (UID ও মেস ডেটা অপরিবর্তিত)`,
  });
}

export async function togglePlatformStaffActive(params: {
  email: string;
  active: boolean;
  actorEmail: string;
  reason?: string;
}): Promise<void> {
  const email = normalizeAdminEmail(params.email);
  const actorEmail = normalizeAdminEmail(params.actorEmail);
  if (email === actorEmail) {
    throw new Error('কেউ নিজেকে নিষ্ক্রিয় বা স্থগিত করতে পারবেন না।');
  }
  await updateDoc(doc(db, 'platformAdmins', email), {
    active: params.active,
  });

  await appendPlatformAudit({
    actorEmail,
    action: 'staff_toggle',
    targetType: 'staff',
    targetId: email,
    reason: params.reason?.trim() || null,
    details: params.active ? 'স্টাফ সক্রিয় করা হয়েছে' : 'স্টাফ নিষ্ক্রিয় করা হয়েছে',
  });
}

export async function removePlatformStaff(params: {
  email: string;
  actorEmail: string;
  reason?: string;
}): Promise<void> {
  const email = normalizeAdminEmail(params.email);
  const actorEmail = normalizeAdminEmail(params.actorEmail);
  if (email === actorEmail) {
    throw new Error('কেউ নিজেকে স্টাফ তালিকা থেকে সরাতে পারবেন না।');
  }
  await deleteDoc(doc(db, 'platformAdmins', email));

  await appendPlatformAudit({
    actorEmail,
    action: 'staff_remove',
    targetType: 'staff',
    targetId: email,
    reason: params.reason?.trim() || null,
    details: 'স্টাফ তালিকা থেকে সরানো হয়েছে',
  });
}

export async function fetchPlatformAuditLogs(
  maxCount: number = 100
): Promise<PlatformAuditItem[]> {
  const snap = await getDocs(
    query(
      collection(db, 'platformAudit'),
      orderBy('at', 'desc'),
      limit(Math.min(300, Math.max(10, maxCount)))
    )
  );
  return snap.docs.map((d) => {
    const raw = d.data();
    return {
      id: d.id,
      atMs: tsToMs(raw.at),
      actorEmail: String(raw.actorEmail ?? ''),
      action: (raw.action ?? 'login_success') as PlatformAuditAction,
      targetType: (raw.targetType ?? 'auth') as PlatformAuditTargetType,
      targetId: typeof raw.targetId === 'string' ? raw.targetId : null,
      reason: typeof raw.reason === 'string' ? raw.reason : null,
      details: typeof raw.details === 'string' ? raw.details : null,
    };
  });
}

// ============================================================================
// Prompt 37: Feed Moderation, Warn/Ban, & Mess Verification (ZERO PII/ledger read)
// ============================================================================

export interface AdminFeedPostItem {
  id: string;
  type: 'looking' | 'tips';
  authorUid: string;
  authorName: string;
  authorMessId: string | null;
  authorMessName: string | null;
  area: string;
  title: string;
  body: string;
  status: string;
  moderatedReason: string | null;
  createdAtMs: number;
}

export interface AdminFeedCommentItem {
  id: string;
  targetType: 'post' | 'tolet';
  targetId: string;
  targetKey: string;
  authorUid: string;
  authorName: string;
  text: string;
  deleted: boolean;
  hidden: boolean;
  moderatedReason: string | null;
  createdAtMs: number;
}

export async function fetchAllFeedPostsForAdmin(): Promise<AdminFeedPostItem[]> {
  const snap = await getDocs(query(collection(db, 'feedPosts'), limit(200)));
  return snap.docs
    .map((d) => {
      const r = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        type: r.type === 'tips' ? 'tips' : 'looking',
        authorUid: String(r.authorUid ?? ''),
        authorName: String(r.authorName ?? ''),
        authorMessId: typeof r.authorMessId === 'string' ? r.authorMessId : null,
        authorMessName: typeof r.authorMessName === 'string' ? r.authorMessName : null,
        area: String(r.area ?? ''),
        title: String(r.title ?? ''),
        body: String(r.body ?? ''),
        status: String(r.status ?? 'active'),
        moderatedReason: typeof r.moderatedReason === 'string' ? r.moderatedReason : null,
        createdAtMs: tsToMs(r.createdAt) ?? 0,
      } as AdminFeedPostItem;
    })
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function fetchAllFeedCommentsForAdmin(): Promise<AdminFeedCommentItem[]> {
  const snap = await getDocs(query(collection(db, 'feedComments'), limit(200)));
  return snap.docs
    .map((d) => {
      const r = d.data() as Record<string, unknown>;
      const rawKey = typeof r.targetKey === 'string' ? r.targetKey : '';
      const keyParts = rawKey.includes(':') ? rawKey.split(':') : null;
      const targetType: 'post' | 'tolet' =
        r.targetType === 'tolet' || keyParts?.[0] === 'tolet' ? 'tolet' : 'post';
      const targetId =
        typeof r.targetId === 'string' && r.targetId.trim()
          ? r.targetId.trim()
          : keyParts && keyParts[1]
            ? keyParts[1].trim()
            : '';
      const rawText =
        typeof r.text === 'string'
          ? r.text
          : typeof r.body === 'string'
            ? r.body
            : typeof r.comment === 'string'
              ? r.comment
              : '';
      return {
        id: d.id,
        targetType,
        targetId,
        targetKey: rawKey || (targetId ? `${targetType}:${targetId}` : ''),
        authorUid: String(r.authorUid ?? ''),
        authorName: String(r.authorName ?? ''),
        text: rawText,
        deleted: r.deleted === true,
        hidden: r.hidden === true,
        moderatedReason: typeof r.moderatedReason === 'string' ? r.moderatedReason : null,
        createdAtMs: tsToMs(r.createdAt) ?? 0,
      };
    })
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function adminModerateFeedPost(params: {
  post: AdminFeedPostItem;
  mode: 'hide' | 'remove' | 'restore';
  reason: string;
  adminEmail: string;
  adminUid: string;
}): Promise<void> {
  const emailLower = normalizeAdminEmail(params.adminEmail);
  const cleanReason = params.reason.trim().slice(0, 300);
  if (params.mode !== 'restore' && cleanReason.length < 3) {
    throw new Error('মডারেশনের কারণ কমপক্ষে ৩ অক্ষরে লিখুন।');
  }
  const nextStatus =
    params.mode === 'hide' ? 'hidden' : params.mode === 'remove' ? 'removed' : 'active';
  await updateDoc(doc(db, 'feedPosts', params.post.id), {
    status: nextStatus,
    moderatedReason: params.mode === 'restore' ? null : cleanReason,
    moderatedByEmail: emailLower,
    moderatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await appendPlatformAudit({
    actorEmail: emailLower,
    action:
      params.mode === 'hide'
        ? 'feed_hide'
        : params.mode === 'remove'
          ? 'feed_remove'
          : 'feed_restore',
    targetType: 'feed',
    targetId: params.post.id,
    reason: params.mode === 'restore' ? null : cleanReason,
    details: `${params.post.title} (${params.post.area})`,
  });
  if (params.mode !== 'restore' && params.post.authorUid && params.post.authorUid !== params.adminUid) {
    await notifyToLetEvent({
      recipientUid: params.post.authorUid,
      actorUid: params.adminUid,
      messId: null,
      titleKey: params.mode === 'hide' ? 'feed_post_hidden_admin' : 'feed_post_removed_admin',
      body: `"${params.post.title.slice(0, 60)}" পোস্টটি ${params.mode === 'hide' ? 'লুকানো' : 'সরানো'} হয়েছে। কারণ: ${cleanReason}`,
      entryId: params.post.id,
      route: '/app/feed',
    });
  }
}

export async function adminModerateFeedComment(params: {
  comment: AdminFeedCommentItem;
  hidden: boolean;
  reason: string;
  adminEmail: string;
}): Promise<void> {
  const emailLower = normalizeAdminEmail(params.adminEmail);
  const cleanReason = params.reason.trim().slice(0, 300);
  if (params.hidden && cleanReason.length < 3) {
    throw new Error('মন্তব্য লুকানোর কারণ কমপক্ষে ৩ অক্ষরে লিখুন।');
  }
  await updateDoc(doc(db, 'feedComments', params.comment.id), {
    hidden: params.hidden,
    moderatedReason: params.hidden ? cleanReason : null,
    moderatedByEmail: emailLower,
    moderatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await appendPlatformAudit({
    actorEmail: emailLower,
    action: params.hidden ? 'feed_comment_hide' : 'feed_comment_restore',
    targetType: 'feed',
    targetId: params.comment.id,
    reason: params.hidden ? cleanReason : null,
    details: params.comment.authorName,
  });
}

export async function adminWarnFeedUser(params: {
  targetUid: string;
  targetName: string;
  reason: string;
  adminEmail: string;
  adminUid: string;
}): Promise<void> {
  const emailLower = normalizeAdminEmail(params.adminEmail);
  const cleanReason = params.reason.trim().slice(0, 300);
  if (cleanReason.length < 3) {
    throw new Error('সতর্কবার্তার কারণ কমপক্ষে ৩ অক্ষরে লিখুন।');
  }
  await appendPlatformAudit({
    actorEmail: emailLower,
    action: 'feed_user_warn',
    targetType: 'user',
    targetId: params.targetUid,
    reason: cleanReason,
    details: params.targetName,
  });
  if (params.targetUid !== params.adminUid) {
    await notifyToLetEvent({
      recipientUid: params.targetUid,
      actorUid: params.adminUid,
      messId: null,
      titleKey: 'feed_warning',
      body: `ফিড নীতিমালা সতর্কবার্তা: ${cleanReason}`,
      entryId: params.targetUid,
      route: '/app/feed',
    });
  }
}

export async function adminSetFeedBanUser(params: {
  targetUid: string;
  targetName: string;
  banned: boolean;
  reason: string;
  adminEmail: string;
  adminUid: string;
}): Promise<void> {
  const emailLower = normalizeAdminEmail(params.adminEmail);
  const cleanReason = params.reason.trim().slice(0, 300);
  if (params.banned && cleanReason.length < 3) {
    throw new Error('নিষিদ্ধ করার কারণ কমপক্ষে ৩ অক্ষরে লিখুন।');
  }
  await updateDoc(doc(db, 'users', params.targetUid), {
    feedBanned: params.banned,
    feedBanReason: params.banned ? cleanReason : null,
    feedBannedAt: params.banned ? serverTimestamp() : null,
    feedBannedBy: params.banned ? emailLower : null,
  });
  await appendPlatformAudit({
    actorEmail: emailLower,
    action: params.banned ? 'feed_user_ban' : 'feed_user_unban',
    targetType: 'user',
    targetId: params.targetUid,
    reason: params.banned ? cleanReason : null,
    details: params.targetName,
  });
  if (params.targetUid !== params.adminUid) {
    await notifyToLetEvent({
      recipientUid: params.targetUid,
      actorUid: params.adminUid,
      messId: null,
      titleKey: params.banned ? 'feed_user_banned' : 'feed_user_unbanned',
      body: params.banned
        ? `ফিডে আপনার পোস্ট/মন্তব্য সাময়িকভাবে বন্ধ করা হয়েছে। কারণ: ${cleanReason}। আপনার মেসের হিসাব স্বাভাবিক থাকবে।`
        : 'ফিডে আপনার প্রবেশাধিকার পুনরায় চালু করা হয়েছে।',
      entryId: params.targetUid,
      route: '/app/feed',
    });
  }
}

/**
 * Checks verification eligibility safely using metadata ONLY (ZERO ledger/hisab docs read).
 */
export async function fetchMessVerificationCriteria(mess: {
  id: string;
  deactivated: boolean;
  closed?: boolean;
  memberCount: number;
  createdAtMs?: number | null;
  lastActivityAtMs?: number | null;
}): Promise<MessVerificationChecklist> {
  const recentActive = isWithinLastNDays(
    mess.lastActivityAtMs ?? mess.createdAtMs,
    30
  );
  return evaluateMessVerificationCriteria({
    deactivated: mess.deactivated,
    closed: mess.closed,
    memberCount: mess.memberCount,
    createdAtMs: mess.createdAtMs,
    hasMealsActivity: recentActive,
    hasBazarActivity: recentActive,
  });
}

/**
 * Fetches real system diagnostics; returns null honestly where browser/backend data is unavailable.
 */
export async function fetchAdminSystemInfo(envLabel: string): Promise<AdminSystemInfo> {
  const [firestoreConnected, openReportsCount, totalReportsCount] = await Promise.all([
    checkFirestoreConnectivity(),
    getCountFromServer(
      query(collection(db, 'toLetReports'), where('status', '==', 'open'))
    )
      .then((s) => s.data().count)
      .catch(() => null),
    getCountFromServer(collection(db, 'toLetReports'))
      .then((s) => s.data().count)
      .catch(() => null),
  ]);

  let storageUsedBytes: number | null = null;
  let storageQuotaBytes: number | null = null;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') storageUsedBytes = est.usage;
      if (typeof est.quota === 'number') storageQuotaBytes = est.quota;
    }
  } catch {
    storageUsedBytes = null;
    storageQuotaBytes = null;
  }

  return {
    appVersion: APP_VERSION,
    environment: envLabel,
    firestoreConnected,
    pwaInstalls: null, // No backend install-telemetry store exists — show honestly as "তথ্য নেই"
    openReportsCount,
    totalReportsCount,
    storageUsedBytes,
    storageQuotaBytes,
    checkedAtMs: Date.now(),
  };
}

export async function adminToggleMessVerified(params: {
  mess: Pick<AdminMessSummary, 'id' | 'name' | 'area'>;
  verified: boolean;
  reason: string;
  adminEmail: string;
  eligibilityCheck?: { eligible: boolean; blockingReasonsBn: string[] };
}): Promise<void> {
  if (params.verified && params.eligibilityCheck && !params.eligibilityCheck.eligible) {
    const why = params.eligibilityCheck.blockingReasonsBn.join(' · ');
    throw new Error(
      why || 'যোগ্যতা পূরণ না হওয়ায় এই মেসটি যাচাইকৃত করা যাবে না।'
    );
  }
  const emailLower = normalizeAdminEmail(params.adminEmail);
  const cleanReason = params.reason.trim().slice(0, 300);
  if (cleanReason.length < 3) {
    throw new Error('কারণ কমপক্ষে ৩ অক্ষরে লিখুন।');
  }

  await updateDoc(doc(db, 'messes', params.mess.id), {
    verified: params.verified,
    verifiedReason: cleanReason,
    verifiedAt: serverTimestamp(),
    verifiedByEmail: emailLower,
  });

  // Sync verified badge to mess's active/published toLetPosts best-effort
  try {
    const postsSnap = await getDocs(
      query(collection(db, 'toLetPosts'), where('messId', '==', params.mess.id), limit(50))
    );
    const batch = writeBatch(db);
    postsSnap.docs.forEach((d) => {
      batch.update(d.ref, {
        verified: params.verified,
        verifiedByEmail: emailLower,
        verifiedAt: params.verified ? serverTimestamp() : null,
        updatedAt: serverTimestamp(),
      });
    });
    if (!postsSnap.empty) await batch.commit();
  } catch {
    // Non-blocking sync
  }

  await appendPlatformAudit({
    actorEmail: emailLower,
    action: params.verified ? 'mess_verify' : 'mess_verify_revoke',
    targetType: 'mess',
    targetId: params.mess.id,
    reason: cleanReason,
    details: `${params.mess.name} (${params.mess.area})`,
  });
}

