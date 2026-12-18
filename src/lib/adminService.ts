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
import { db } from './firebase';
import {
  APP_VERSION,
  isSuperAdminEmail,
  normalizeAdminEmail,
  type PlatformAdminRole,
  type PlatformStaffRole,
} from './adminConfig';
import {
  buildLast30DaysGrowth,
  isAdminSessionValid,
  isSameDhakaCalendarMonth,
  isSafeHttpsUrl,
  isValidSemver,
  isWithinLastNDays,
  type AdminSessionRecord,
  type DailyGrowthBucket,
  type PlatformAuditAction,
  type PlatformAuditTargetType,
} from './adminEngine';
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

export type AdminAccessResolution =
  | {
      allowed: true;
      role: PlatformAdminRole;
      email: string;
    }
  | {
      allowed: false;
      reasonCode: 'no_email' | 'email_unverified' | 'not_allowlisted' | 'staff_inactive';
      email: string;
      message: string;
    };

export function isAuthUserEmailVerified(user: User): boolean {
  if (user.emailVerified) return true;
  // Google sign-in accounts are always verified by Google
  return user.providerData.some((p) => p.providerId === 'google.com');
}

export async function resolveAdminAccess(
  user: User
): Promise<AdminAccessResolution> {
  const rawEmail = user.email ?? '';
  const email = normalizeAdminEmail(rawEmail);

  if (!email) {
    return {
      allowed: false,
      reasonCode: 'no_email',
      email: '',
      message: 'অনুমতি নেই।',
    };
  }

  if (!isAuthUserEmailVerified(user)) {
    return {
      allowed: false,
      reasonCode: 'email_unverified',
      email,
      message:
        'অ্যাডমিন প্যানেলে প্রবেশের আগে আপনার ইমেইল ভেরিফাই করা থাকতে হবে।',
    };
  }

  if (isSuperAdminEmail(email)) {
    return {
      allowed: true,
      role: 'super_admin',
      email,
    };
  }

  try {
    const staffRef = doc(db, 'platformAdmins', email);
    const snap = await getDoc(staffRef);
    if (!snap.exists()) {
      return {
        allowed: false,
        reasonCode: 'not_allowlisted',
        email,
        message: 'অনুমতি নেই।',
      };
    }
    const data = snap.data();
    if (data.active !== true) {
      return {
        allowed: false,
        reasonCode: 'staff_inactive',
        email,
        message: 'অনুমতি নেই। আপনার স্টাফ অ্যাক্সেস নিষ্ক্রিয় করা হয়েছে।',
      };
    }
    const staffRole: PlatformStaffRole =
      data.role === 'manager' ? 'manager' : 'support';
    return {
      allowed: true,
      role: staffRole,
      email,
    };
  } catch {
    return {
      allowed: false,
      reasonCode: 'not_allowlisted',
      email,
      message: 'অনুমতি নেই।',
    };
  }
}

export async function touchStaffLastLogin(emailLower: string): Promise<void> {
  if (isSuperAdminEmail(emailLower)) return;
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
      const role: PlatformStaffRole =
        data.role === 'manager' ? 'manager' : 'support';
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
  photoURL?: string;
  createdAtMs: number | null;
  createdYMD: string | null;
  lastActiveAtMs: number | null;
  deactivated: boolean;
  deactivatedReason: string | null;
  deactivatedBy: string | null;
  deactivatedAtMs: number | null;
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
  managerName: string;
  managerEmail: string;
  mealSettings: MealSettings;
  bazarSettings: BazarSettings;
  dutySettings: DutySettings;
}

export interface AdminDashboardData {
  totalUsers: number;
  totalMesses: number;
  activeMessesLast30d: number;
  totalMembersIncludingOffline: number;
  newUsersThisMonth: number;
  newMessesThisMonth: number;
  closedMonthsCount: number;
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
    mobile: string;
  };
  members: MessMember[];
  activeMemberCount: number;
  leftMemberCount: number;
  offlineMemberCount: number;
  roomsCount: number;
  rooms: MessRoom[];
  currentMonthRangeLabel: string;
  currentMonthKey: string;
  currentMonthHisab: HisabComputationResult;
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
  return null;
}

function mapUserDoc(uid: string, raw: Record<string, unknown>): AdminUserSummary {
  const createdAt = raw.createdAt instanceof Timestamp ? raw.createdAt : null;
  return {
    uid,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : 'ইউজার',
    email: typeof raw.email === 'string' ? raw.email : '',
    photoURL: typeof raw.photoURL === 'string' ? raw.photoURL : undefined,
    createdAtMs: tsToMs(raw.createdAt),
    createdYMD: createdAt ? timestampToDhakaYMD(createdAt) : null,
    lastActiveAtMs: tsToMs(raw.lastActiveAt),
    deactivated: raw.deactivated === true,
    deactivatedReason:
      typeof raw.deactivatedReason === 'string' ? raw.deactivatedReason : null,
    deactivatedBy:
      typeof raw.deactivatedBy === 'string' ? raw.deactivatedBy : null,
    deactivatedAtMs: tsToMs(raw.deactivatedAt),
  };
}

function mapMessDoc(
  id: string,
  raw: Record<string, unknown>,
  usersById: Map<string, AdminUserSummary>
): AdminMessSummary {
  const createdBy = typeof raw.createdBy === 'string' ? raw.createdBy : '';
  const creator = usersById.get(createdBy);
  const createdAt = raw.createdAt instanceof Timestamp ? raw.createdAt : null;
  const createdAtMs = tsToMs(raw.createdAt);
  const lastActivityAtMs = tsToMs(raw.lastActivityAt) ?? createdAtMs;

  return {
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
    deactivated: raw.deactivated === true,
    deactivatedReason:
      typeof raw.deactivatedReason === 'string' ? raw.deactivatedReason : null,
    deactivatedBy:
      typeof raw.deactivatedBy === 'string' ? raw.deactivatedBy : null,
    deactivatedAtMs: tsToMs(raw.deactivatedAt),
    closed: raw.closed === true,
    closedAtMs: tsToMs(raw.closedAt),
    closedReason:
      typeof raw.closedReason === 'string' ? raw.closedReason : null,
    managerName: creator?.name ?? 'ম্যানেজার',
    managerEmail: creator?.email ?? '',
    mealSettings: normalizeMealSettings(raw.mealSettings),
    bazarSettings: normalizeBazarSettings(raw.bazarSettings),
    dutySettings: normalizeDutySettings(raw.dutySettings),
  };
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
}> {
  const [usersSnap, messesSnap] = await Promise.all([
    getDocs(query(collection(db, 'users'), limit(500))),
    getDocs(query(collection(db, 'messes'), limit(500))),
  ]);

  const users = usersSnap.docs.map((d) =>
    mapUserDoc(d.id, d.data() as Record<string, unknown>)
  );
  users.sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));

  const usersById = new Map<string, AdminUserSummary>();
  for (const u of users) {
    usersById.set(u.uid, u);
  }

  const messes = messesSnap.docs.map((d) =>
    mapMessDoc(d.id, d.data() as Record<string, unknown>, usersById)
  );
  messes.sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0));

  return { users, usersById, messes };
}

/**
 * Fetches real Overview totals using bounded collection reads + Firestore
 * getCountFromServer on each mess's members & closed months subcollections.
 * Never fabricates or guesses numbers.
 */
export async function fetchAdminDashboardData(): Promise<AdminDashboardData> {
  const nowMs = Date.now();
  const todayYMD = getTodayDhakaYMD();

  const [{ users, messes }, firestoreConnected] = await Promise.all([
    fetchAllAdminUsersAndMesses(),
    checkFirestoreConnectivity(),
  ]);

  // Real total members (including offline & left) + real closed months count via server aggregation
  let totalMembersIncludingOffline = 0;
  let closedMonthsCount = 0;

  const perMessCounts = await Promise.all(
    messes.map(async (m) => {
      try {
        const [membersCountSnap, closedMonthsSnap] = await Promise.all([
          getCountFromServer(collection(db, 'messes', m.id, 'members')),
          getCountFromServer(
            query(
              collection(db, 'messes', m.id, 'months'),
              where('status', '==', 'closed')
            )
          ),
        ]);
        return {
          members: membersCountSnap.data().count,
          closedMonths: closedMonthsSnap.data().count,
        };
      } catch {
        return {
          members: m.memberCount,
          closedMonths: 0,
        };
      }
    })
  );

  for (const c of perMessCounts) {
    totalMembersIncludingOffline += c.members;
    closedMonthsCount += c.closedMonths;
  }

  const activeMessesLast30d = messes.filter(
    (m) => !m.deactivated && isWithinLastNDays(m.lastActivityAtMs, 30, nowMs)
  ).length;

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
    activeMessesLast30d,
    totalMembersIncludingOffline,
    newUsersThisMonth,
    newMessesThisMonth,
    closedMonthsCount,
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

export async function fetchAdminMessDetail(
  mess: AdminMessSummary,
  usersById: Map<string, AdminUserSummary>
): Promise<AdminMessDetail> {
  const todayYMD = getTodayDhakaYMD();
  const currentRange = getMessMonthRange(todayYMD, mess.monthStartDay);

  const [
    membersSnap,
    roomsSnap,
    mealsSnap,
    bazarSnap,
    depositsSnap,
    depositReqsSnap,
    fixedCostsSnap,
    monthsSnap,
  ] = await Promise.all([
    getDocs(collection(db, 'messes', mess.id, 'members')),
    getDocs(collection(db, 'messes', mess.id, 'rooms')),
    getDocs(
      query(
        collection(db, 'messes', mess.id, 'meals'),
        where('date', '>=', currentRange.startDate),
        where('date', '<=', currentRange.endDate)
      )
    ),
    getDocs(
      query(
        collection(db, 'messes', mess.id, 'bazar'),
        where('date', '<=', currentRange.endDate)
      )
    ),
    getDocs(
      query(
        collection(db, 'messes', mess.id, 'deposits'),
        where('date', '<=', currentRange.endDate)
      )
    ),
    getDocs(collection(db, 'messes', mess.id, 'depositRequests')),
    getDocs(
      query(
        collection(db, 'messes', mess.id, 'fixedCosts'),
        where('monthKey', '<=', currentRange.monthKey)
      )
    ),
    getDocs(collection(db, 'messes', mess.id, 'months')),
  ]);

  const members = membersSnap.docs.map((d) =>
    mapMemberDoc(d.id, d.data() as Record<string, unknown>)
  );

  const rooms: MessRoom[] = roomsSnap.docs.map((d) => {
    const raw = d.data();
    return {
      id: d.id,
      name: typeof raw.name === 'string' ? raw.name : 'রুম',
      bedCount: typeof raw.bedCount === 'number' ? raw.bedCount : 1,
      createdAt: raw.createdAt as Timestamp | undefined,
      updatedAt: raw.updatedAt as Timestamp | undefined,
    };
  });

  const mealEntriesByKey = new Map<string, MealEntry>();
  for (const d of mealsSnap.docs) {
    const normalized = normalizeMealEntryDoc(
      d.id,
      d.data() as Record<string, unknown>,
      mess.mealSettings
    );
    if (!normalized) continue;
    mealEntriesByKey.set(`${normalized.date}_${normalized.memberId}`, normalized);
  }

  const bazarUpToMonth: BazarEntry[] = bazarSnap.docs.map((d) => {
    const raw = d.data();
    return {
      id: d.id,
      date: String(raw.date ?? ''),
      memberId: String(raw.memberId ?? ''),
      amount: typeof raw.amount === 'number' ? raw.amount : 0,
      items: String(raw.items ?? ''),
      source: raw.source === 'own' ? 'own' : 'fund',
      note: typeof raw.note === 'string' ? raw.note : '',
      receiptUrl: typeof raw.receiptUrl === 'string' ? raw.receiptUrl : null,
      status:
        raw.status === 'pending' ||
        raw.status === 'rejected' ||
        raw.status === 'void'
          ? raw.status
          : 'approved',
      voidReason: typeof raw.voidReason === 'string' ? raw.voidReason : null,
      approvedBy: typeof raw.approvedBy === 'string' ? raw.approvedBy : null,
      createdBy: String(raw.createdBy ?? ''),
      createdAt: raw.createdAt as Timestamp | undefined,
      updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : null,
      updatedAt: raw.updatedAt as Timestamp | undefined,
    };
  });

  const depositsUpToMonth: DepositEntry[] = depositsSnap.docs.map((d) => {
    const raw = d.data();
    return {
      id: d.id,
      memberId: String(raw.memberId ?? ''),
      amount: typeof raw.amount === 'number' ? raw.amount : 0,
      date: String(raw.date ?? ''),
      method:
        raw.method === 'bkash' || raw.method === 'nagad' || raw.method === 'bank'
          ? raw.method
          : 'cash',
      note: typeof raw.note === 'string' ? raw.note : '',
      status: raw.status === 'void' ? 'void' : 'confirmed',
      voidReason: typeof raw.voidReason === 'string' ? raw.voidReason : null,
      createdBy: String(raw.createdBy ?? ''),
      createdAt: raw.createdAt as Timestamp | undefined,
      updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : null,
      updatedAt: raw.updatedAt as Timestamp | undefined,
    };
  });

  const depositRequests: DepositRequestEntry[] = depositReqsSnap.docs.map((d) => {
    const raw = d.data();
    return {
      id: d.id,
      memberId: String(raw.memberId ?? ''),
      amount: typeof raw.amount === 'number' ? raw.amount : 0,
      date: String(raw.date ?? ''),
      method:
        raw.method === 'bkash' || raw.method === 'nagad' || raw.method === 'bank'
          ? raw.method
          : 'cash',
      note: typeof raw.note === 'string' ? raw.note : '',
      status:
        raw.status === 'confirmed' || raw.status === 'rejected'
          ? raw.status
          : 'pending',
      createdBy: String(raw.createdBy ?? ''),
      createdAt: raw.createdAt as Timestamp | undefined,
      decidedBy: typeof raw.decidedBy === 'string' ? raw.decidedBy : null,
      decidedAt: raw.decidedAt as Timestamp | undefined,
      depositId: typeof raw.depositId === 'string' ? raw.depositId : null,
    };
  });

  const fixedCostsUpToMonth: FixedCostEntry[] = fixedCostsSnap.docs.map((d) => {
    const raw = d.data();
    return {
      id: d.id,
      category: (raw.category ?? 'other') as FixedCostEntry['category'],
      customName: typeof raw.customName === 'string' ? raw.customName : null,
      amount: typeof raw.amount === 'number' ? raw.amount : 0,
      monthKey: String(raw.monthKey ?? ''),
      paidFrom:
        raw.paidFrom === 'member' || raw.paidFrom === 'manager'
          ? raw.paidFrom
          : 'fund',
      paidByMemberId:
        typeof raw.paidByMemberId === 'string' ? raw.paidByMemberId : null,
      splitRule: (raw.splitRule ?? 'equal') as FixedCostEntry['splitRule'],
      shares: Array.isArray(raw.shares) ? raw.shares : [],
      roomAmounts: Array.isArray(raw.roomAmounts)
        ? (raw.roomAmounts as FixedCostRoomAmount[])
        : null,
      recurring: raw.recurring === true,
      status:
        raw.status === 'draft' || raw.status === 'void'
          ? raw.status
          : 'confirmed',
      voidReason: typeof raw.voidReason === 'string' ? raw.voidReason : null,
      paidDate: typeof raw.paidDate === 'string' ? raw.paidDate : null,
      note: typeof raw.note === 'string' ? raw.note : null,
      createdBy: String(raw.createdBy ?? ''),
      createdAt: raw.createdAt as Timestamp | undefined,
      updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : null,
      updatedAt: raw.updatedAt as Timestamp | undefined,
    };
  });

  const monthsByKey = new Map<string, MonthRecord>();
  const closedMonths: AdminMessDetail['closedMonths'] = [];
  for (const d of monthsSnap.docs) {
    const raw = d.data();
    const record = {
      monthKey: String(raw.monthKey ?? d.id),
      status: raw.status === 'closed' ? 'closed' : 'open',
      version: typeof raw.version === 'number' ? raw.version : 1,
      closedAt: raw.closedAt as Timestamp | undefined,
      closedBy: typeof raw.closedBy === 'string' ? raw.closedBy : null,
      closedByName:
        typeof raw.closedByName === 'string' ? raw.closedByName : null,
      snapshot: (raw.snapshot ?? null) as MonthRecord['snapshot'],
      reopenReason:
        typeof raw.reopenReason === 'string' ? raw.reopenReason : null,
      reopenedAt: raw.reopenedAt as Timestamp | undefined,
      reopenedBy: typeof raw.reopenedBy === 'string' ? raw.reopenedBy : null,
      history: Array.isArray(raw.history) ? raw.history : [],
      updatedAt: raw.updatedAt as Timestamp | undefined,
    } as MonthRecord;
    monthsByKey.set(record.monthKey, record);

    if (record.status === 'closed' && record.snapshot) {
      closedMonths.push({
        monthKey: record.monthKey,
        version: record.version,
        closedAtMs: tsToMs(record.closedAt),
        closedByName: record.closedByName ?? 'ম্যানেজার',
        totalBazar: record.snapshot.totalBazar,
        totalMeals: record.snapshot.totalMeals,
        mealRate: record.snapshot.mealRate,
      });
    }
  }
  closedMonths.sort((a, b) => b.monthKey.localeCompare(a.monthKey));

  const currentMonthHisab = computeHisab({
    members,
    monthRange: currentRange,
    mealSettings: mess.mealSettings,
    mealEntriesByKey,
    bazarUpToMonth,
    depositsUpToMonth,
    fixedCostsUpToMonth,
    depositRequests,
    monthsByKey,
  });

  const managerMember = members.find(
    (m) => m.role === 'manager' && m.status === 'active'
  );
  const managerUser = managerMember?.uid
    ? usersById.get(managerMember.uid)
    : undefined;

  const activeMemberCount = members.filter((m) => m.status === 'active').length;
  const leftMemberCount = members.filter((m) => m.status === 'left').length;
  const offlineMemberCount = members.filter((m) => m.isOffline).length;

  return {
    mess: {
      ...mess,
      managerName: managerMember?.name ?? mess.managerName,
      managerEmail: managerUser?.email ?? mess.managerEmail,
    },
    manager: {
      uid: managerMember?.uid ?? null,
      name: managerMember?.name ?? mess.managerName,
      email: managerUser?.email ?? mess.managerEmail,
      mobile: managerMember?.mobile ?? '',
    },
    members,
    activeMemberCount,
    leftMemberCount,
    offlineMemberCount,
    roomsCount: rooms.length,
    rooms,
    currentMonthRangeLabel: currentRange.label,
    currentMonthKey: currentRange.monthKey,
    currentMonthHisab,
    closedMonths,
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
    actorName: 'Mess Manager সাপোর্ট',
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
  targetMess?: AdminMessSummary | null;
  allMesses: AdminMessSummary[];
  actorUid: string;
  actorEmail: string;
}): Promise<string> {
  const title = params.title.trim();
  const body = params.body.trim();
  if (!title || title.length > 150) {
    throw new Error('শিরোনাম ১ থেকে ১৫০ অক্ষরের মধ্যে হতে হবে।');
  }
  if (!body || body.length > 2000) {
    throw new Error('ঘোষণার বিবরণ ১ থেকে ২০০০ অক্ষরের মধ্যে হতে হবে।');
  }
  const expiresAt =
    params.expiresAt && isValidYMD(params.expiresAt) ? params.expiresAt : null;

  const targetMessIds =
    params.targetMode === 'single'
      ? params.targetMess
        ? [params.targetMess.id]
        : []
      : params.allMesses.filter((m) => !m.deactivated).map((m) => m.id);

  if (params.targetMode === 'single' && targetMessIds.length === 0) {
    throw new Error('একটি মেস নির্বাচন করুন।');
  }

  const actorEmail = normalizeAdminEmail(params.actorEmail);
  const broadcastRef = doc(collection(db, 'platformBroadcasts'));
  const broadcastId = broadcastRef.id;
  const noticeId = `pb_${broadcastId}`;

  await setDoc(broadcastRef, {
    title,
    body,
    expiresAt,
    targetMode: params.targetMode,
    targetMessId:
      params.targetMode === 'single' ? (params.targetMess?.id ?? null) : null,
    targetMessName:
      params.targetMode === 'single' ? (params.targetMess?.name ?? null) : null,
    targetMessIds: targetMessIds.slice(0, 500),
    createdByEmail: actorEmail,
    createdAt: serverTimestamp(),
    active: true,
    cancelledAt: null,
    cancelledByEmail: null,
  });

  // Deliver to target messes' notice boards in chunks of 400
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
        senderName: 'Mess Manager টিম',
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
  }

  await appendPlatformAudit({
    actorEmail,
    action: 'broadcast_send',
    targetType: 'broadcast',
    targetId: broadcastId,
    details:
      params.targetMode === 'all'
        ? `সকল মেসে ঘোষণা (${targetMessIds.length}টি): ${title}`
        : `একক মেসে ঘোষণা (${params.targetMess?.name ?? ''}): ${title}`,
  });

  return broadcastId;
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

export async function fetchAppUpdateSettings(): Promise<AppUpdateSettingsDoc | null> {
  const snap = await getDoc(doc(db, 'platformSettings', 'appUpdate'));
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
      role: raw.role === 'manager' ? 'manager' : 'support',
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
  if (isSuperAdminEmail(email)) {
    throw new Error('এই ইমেইলটি ইতিমধ্যেই সুপার অ্যাডমিন তালিকায় আছে।');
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
    details: `রোল: ${params.role === 'manager' ? 'ব্যবস্থাপক' : 'সহায়ক'}`,
  });
}

export async function togglePlatformStaffActive(params: {
  email: string;
  active: boolean;
  actorEmail: string;
}): Promise<void> {
  const email = normalizeAdminEmail(params.email);
  const actorEmail = normalizeAdminEmail(params.actorEmail);
  await updateDoc(doc(db, 'platformAdmins', email), {
    active: params.active,
  });

  await appendPlatformAudit({
    actorEmail,
    action: 'staff_toggle',
    targetType: 'staff',
    targetId: email,
    details: params.active ? 'স্টাফ সক্রিয় করা হয়েছে' : 'স্টাফ নিষ্ক্রিয় করা হয়েছে',
  });
}

export async function removePlatformStaff(params: {
  email: string;
  actorEmail: string;
}): Promise<void> {
  const email = normalizeAdminEmail(params.email);
  const actorEmail = normalizeAdminEmail(params.actorEmail);
  await deleteDoc(doc(db, 'platformAdmins', email));

  await appendPlatformAudit({
    actorEmail,
    action: 'staff_remove',
    targetType: 'staff',
    targetId: email,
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
