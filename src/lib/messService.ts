import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  formatTimestampDhakaDate,
  getMessMonthKey,
  getTodayDhakaYMD,
  isValidYMD,
  timestampToDhakaYMD,
} from './dateUtils';
import type { MonthRecord } from './monthCloseEngine';
import {
  DEFAULT_MEAL_SETTINGS,
  normalizeMealSettings,
  type MealSettings,
} from './mealEngine';
import {
  DEFAULT_BAZAR_SETTINGS,
  normalizeBazarSettings,
  type BazarSettings,
} from './bazarEngine';
import {
  createDefaultDutySettings,
  normalizeDutySettings,
  type DutySettings,
} from './dutyEngine';
import {
  DEFAULT_DUE_REMINDER_SETTINGS,
  normalizeDueReminderSettings,
  type DueReminderSettings,
} from './settleUpEngine';
import {
  normalizeFinanceAlertSettings,
  normalizeFinanceAlertState,
  type FinanceAlertSettings,
  type FinanceAlertState,
} from './depositProEngine';
import {
  assertNoActiveMessForUser,
  closeActivePeriodForUserMess,
  fetchUserActiveMessLock,
  queueNewPeriodInBatch,
  syncActivePeriodRole,
} from './membershipPeriodService';

export type MessRole = 'manager' | 'member';
export type MessMemberStatus = 'active' | 'left';
export type MembershipLookupStatus = 'none' | 'active' | 'left';

export interface Mess {
  id: string;
  name: string;
  area: string;
  monthStartDay: number;
  createdBy: string;
  createdAt?: Timestamp;
  inviteCode: string;
  inviteEnabled: boolean;
  memberCount: number;
  mealSettings: MealSettings;
  bazarSettings: BazarSettings;
  dutySettings: DutySettings;
  deactivated?: boolean;
  deactivatedReason?: string | null;
  lastActivityAt?: Timestamp | null;
  managerLastActiveAt?: Timestamp | null;
  chatEnabled?: boolean;
  chatManagerOnly?: boolean;
  pollMemberCreate?: boolean;
  dueReminderSettings?: DueReminderSettings;
  /** Prompt 24: low-fund + budget-cap settings (manager) */
  financeAlertSettings?: FinanceAlertSettings;
  /** Prompt 24: once-per-crossing alert state */
  financeAlertState?: FinanceAlertState;
  /** Prompt 34: days before a pending member exit request auto-confirms (default 3) */
  exitAutoConfirmDays?: number;
  /** Prompt 35: require manager/co-manager approval for invite/QR join requests (default true) */
  joinApprovalRequired?: boolean;
  /** Prompt 34: true when the last active member leaves (data kept read-only, বন্ধ) */
  closed?: boolean;
  closedAt?: Timestamp | null;
  closedReason?: string | null;
  /** Prompt 37/43: admin-verified mess badge and reason (kept when revoked) */
  verified?: boolean;
  verifiedReason?: string | null;
  verifiedAt?: Timestamp | null;
}

export interface MessWithRole extends Mess {
  myRole: MessRole;
  myStatus: MessMemberStatus;
  myJoinDate: string;
  myLeaveDate: string | null;
  myIsHelper: boolean;
}

export interface MessMember {
  /** Firestore document ID (equals uid for app members, auto-id for offline members) */
  id: string;
  uid: string | null;
  name: string;
  mobile: string;
  photoURL?: string;
  role: MessRole;
  status: MessMemberStatus;
  isOffline: boolean;
  roomId: string | null;
  bed: string;
  /** Plain calendar date YYYY-MM-DD in Asia/Dhaka (used by future pro-rata হিসাব) */
  joinDate: string;
  /** Plain calendar date YYYY-MM-DD in Asia/Dhaka, null while active */
  leaveDate: string | null;
  joinedAt?: Timestamp;
  appJoinedAt?: Timestamp | null;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  activeClaimCode: string | null;
  claimedFromCode?: string | null;
  previousMemberId?: string | null;
  isHelper?: boolean;
  helperAssignedBy?: string | null;
  helperAssignedAt?: Timestamp | null;
  dueReminderOptOut?: boolean;
}

export interface MessRoom {
  id: string;
  name: string;
  bedCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface InvitePreview {
  code: string;
  messId: string;
  messName: string;
  area: string;
  memberCount: number;
  active: boolean;
  /** Prompt 35: public-safe preview metadata (no phone, no exact address, no uids) */
  managerName?: string | null;
  vacantSeats?: number | null;
  approvalRequired?: boolean;
}

export interface ClaimCodePreview {
  code: string;
  messId: string;
  memberId: string;
  messName: string;
  memberName: string;
  memberMobile: string;
  memberRoomId: string | null;
  memberBed: string;
  memberJoinDate: string;
  memberStatus: MessMemberStatus;
  memberLeaveDate: string | null;
  expiresAt: Timestamp;
  used: boolean;
}

// Excludes visually confusing characters: 0, O, 1, I, L
export const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_REGEX = /^[A-HJ-KM-NP-Z2-9]{6}$/;

// Validation constants synchronized verbatim with firebase-blueprint.json
export const MESS_CONSTRAINTS = {
  NAME_MIN: 1,
  NAME_MAX: 100,
  AREA_MAX: 150,
  MONTH_DAY_MIN: 1,
  MONTH_DAY_MAX: 28,
} as const;

export const MEMBER_CONSTRAINTS = {
  NAME_MIN: 1,
  NAME_MAX: 100,
  MOBILE_MAX: 30,
  BED_MAX: 30,
} as const;

export const ROOM_CONSTRAINTS = {
  NAME_MIN: 1,
  NAME_MAX: 80,
  BED_COUNT_MIN: 1,
  BED_COUNT_MAX: 20,
} as const;

export const CLAIM_CODE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function normalizeInviteCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function isValidInviteCodeFormat(code: string): boolean {
  return INVITE_CODE_REGEX.test(code);
}

export function generateInviteCode(): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 6; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return code;
}

export function buildInviteLink(code: string): string {
  const origin =
    typeof window !== 'undefined' && window.location ? window.location.origin : '';
  return `${origin}/join/${code}`;
}

export function formatJoinedDate(ts?: Timestamp): string {
  return formatTimestampDhakaDate(ts);
}

async function generateUniqueCodeInCollection(
  collectionName: 'invites' | 'claimCodes',
  excludeCode?: string
): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = generateInviteCode();
    if (excludeCode && candidate === excludeCode) continue;
    const snap = await getDoc(doc(db, collectionName, candidate));
    if (!snap.exists()) {
      return candidate;
    }
  }
  throw new Error(
    collectionName === 'invites'
      ? 'অনন্য আমন্ত্রণ কোড তৈরি করা যায়নি। আবার চেষ্টা করুন।'
      : 'অনন্য দাবির কোড তৈরি করা যায়নি। আবার চেষ্টা করুন।'
  );
}

function sanitizePhotoURL(rawUrl?: string | null): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = rawUrl.trim();
  if (trimmed.length >= 8 && trimmed.length <= 2048 && /^https:\/\/.*/.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

/**
 * Safely migrates Prompt 2 member docs (which lacked status, joinDate, roomId, bed, mobile, isOffline)
 * into complete Prompt 3 MessMember objects in memory without wiping or resetting any existing data.
 */
export function normalizeMemberDoc(
  docId: string,
  data: Record<string, unknown>
): MessMember {
  const isOffline =
    typeof data.isOffline === 'boolean' ? data.isOffline : data.uid == null;
  const uid =
    isOffline || data.uid == null ? null : String(data.uid || docId);
  const status: MessMemberStatus = data.status === 'left' ? 'left' : 'active';
  const joinedAt = data.joinedAt as Timestamp | undefined;
  const createdAt = data.createdAt as Timestamp | undefined;
  const updatedAt = data.updatedAt as Timestamp | undefined;
  const rawAppJoinedAt = data.appJoinedAt as Timestamp | null | undefined;
  const appJoinedAt = isOffline ? null : (rawAppJoinedAt ?? joinedAt ?? null);

  const rawJoinDate = typeof data.joinDate === 'string' ? data.joinDate : null;
  const joinDate = isValidYMD(rawJoinDate)
    ? rawJoinDate
    : timestampToDhakaYMD(joinedAt ?? createdAt);

  const rawLeaveDate = typeof data.leaveDate === 'string' ? data.leaveDate : null;
  const leaveDate =
    status === 'left' && isValidYMD(rawLeaveDate) ? rawLeaveDate : null;

  const rawClaimCode =
    typeof data.activeClaimCode === 'string' &&
    isValidInviteCodeFormat(data.activeClaimCode)
      ? data.activeClaimCode
      : null;

  const rawClaimedFromCode =
    !isOffline &&
    typeof data.claimedFromCode === 'string' &&
    isValidInviteCodeFormat(data.claimedFromCode)
      ? data.claimedFromCode
      : null;

  const previousMemberId =
    !isOffline &&
    typeof data.previousMemberId === 'string' &&
    data.previousMemberId.trim().length > 0
      ? data.previousMemberId.trim()
      : null;

  const isHelper =
    !isOffline &&
    status === 'active' &&
    data.role !== 'manager' &&
    data.isHelper === true;

  return {
    id: docId,
    uid,
    name: String(data.name ?? ''),
    mobile: typeof data.mobile === 'string' ? data.mobile : '',
    photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
    role: data.role === 'manager' ? 'manager' : 'member',
    status,
    isOffline,
    roomId: typeof data.roomId === 'string' && data.roomId.length > 0 ? data.roomId : null,
    bed: typeof data.bed === 'string' ? data.bed : '',
    joinDate,
    leaveDate,
    joinedAt,
    appJoinedAt,
    createdAt,
    updatedAt,
    activeClaimCode: isOffline ? rawClaimCode : null,
    claimedFromCode: rawClaimedFromCode,
    previousMemberId,
    isHelper,
    helperAssignedBy:
      isHelper && typeof data.helperAssignedBy === 'string' && data.helperAssignedBy
        ? data.helperAssignedBy
        : null,
    helperAssignedAt:
      isHelper ? ((data.helperAssignedAt as Timestamp | null | undefined) ?? null) : null,
    dueReminderOptOut: data.dueReminderOptOut === true,
  };
}

export function buildMemberAliasMap(
  members: ReadonlyArray<{ id: string; previousMemberId?: string | null }>
): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of members) {
    if (m.previousMemberId && m.previousMemberId !== m.id) {
      map.set(m.previousMemberId, m.id);
    }
  }
  return map;
}

export function buildMemberLookupById<
  T extends { id: string; previousMemberId?: string | null }
>(members: ReadonlyArray<T>): Map<string, T> {
  const map = new Map<string, T>();
  for (const m of members) {
    if (m.previousMemberId && m.previousMemberId !== m.id && !map.has(m.previousMemberId)) {
      map.set(m.previousMemberId, m);
    }
  }
  for (const m of members) {
    map.set(m.id, m);
  }
  return map;
}

export class MessOperationTimeoutError extends Error {
  readonly code = 'operation-timeout';
  constructor(message = 'Operation timed out') {
    super(message);
    this.name = 'MessOperationTimeoutError';
  }
}

export function isMessTimeoutError(err: unknown): boolean {
  return (
    err instanceof MessOperationTimeoutError ||
    (typeof err === 'object' &&
      err !== null &&
      (err as { code?: unknown }).code === 'operation-timeout')
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new MessOperationTimeoutError(`${label} timed out after ${ms}ms`));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

const inFlightCreateMessByUid = new Map<string, Promise<MessWithRole>>();

export async function createMess(params: {
  uid: string;
  userName: string;
  userPhotoURL?: string;
  messName: string;
  area?: string;
  monthStartDay: number;
}): Promise<MessWithRole> {
  const existing = inFlightCreateMessByUid.get(params.uid);
  if (existing) {
    return existing;
  }

  const run = (async (): Promise<MessWithRole> => {
    const cleanName = params.messName.trim().slice(0, MESS_CONSTRAINTS.NAME_MAX);
    const cleanArea = (params.area ?? '').trim().slice(0, MESS_CONSTRAINTS.AREA_MAX);
    const startDay = Math.min(
      MESS_CONSTRAINTS.MONTH_DAY_MAX,
      Math.max(MESS_CONSTRAINTS.MONTH_DAY_MIN, Math.round(params.monthStartDay))
    );
    const cleanUserName = (params.userName.trim() || 'ব্যবহারকারী').slice(
      0,
      MEMBER_CONSTRAINTS.NAME_MAX
    );
    const cleanPhotoURL = sanitizePhotoURL(params.userPhotoURL);
    const todayYMD = getTodayDhakaYMD();

    // Prompt 33: enforce one-active-mess rule before creating a new mess
    await withTimeout(assertNoActiveMessForUser(params.uid), 6000, 'check-active-mess');

    const inviteCode = await withTimeout(
      generateUniqueCodeInCollection('invites'),
      6000,
      'generate-invite-code'
    );
    const messRef = doc(collection(db, 'messes'));
    const messId = messRef.id;

    const memberPayload: Record<string, unknown> = {
      uid: params.uid,
      name: cleanUserName,
      mobile: '',
      role: 'manager',
      status: 'active',
      isOffline: false,
      roomId: null,
      bed: '',
      joinDate: todayYMD,
      leaveDate: null,
      joinedAt: serverTimestamp(),
      appJoinedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanPhotoURL) {
      memberPayload.photoURL = cleanPhotoURL;
    }

    const batch = writeBatch(db);
    batch.set(messRef, {
      name: cleanName,
      area: cleanArea,
      monthStartDay: startDay,
      createdBy: params.uid,
      createdAt: serverTimestamp(),
      inviteCode,
      inviteEnabled: true,
      memberCount: 1,
      joinApprovalRequired: true,
    });
    batch.set(doc(db, 'messes', messId, 'members', params.uid), memberPayload);
    batch.set(doc(db, 'invites', inviteCode), {
      messId,
      messName: cleanName,
      area: cleanArea,
      memberCount: 1,
      active: true,
      managerName: cleanUserName,
      vacantSeats: null,
      approvalRequired: true,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'users', params.uid, 'memberships', messId), {
      messId,
      role: 'manager',
      joinedAt: serverTimestamp(),
      status: 'active',
      joinDate: todayYMD,
      leaveDate: null,
    });
    queueNewPeriodInBatch(batch, {
      userId: params.uid,
      messId,
      messName: cleanName,
      area: cleanArea,
      role: 'manager',
      joinDate: todayYMD,
      status: 'active',
    });
    batch.update(doc(db, 'users', params.uid), {
      lastMessId: messId,
      activeMessId: messId,
    });

    try {
      await withTimeout(batch.commit(), 12000, 'create-mess-commit');
    } catch (error) {
      if (isMessTimeoutError(error)) {
        // Recover cleanly if server actually committed the mess right as the timer fired
        try {
          const recoveredList = await withTimeout(
            fetchUserMesses(params.uid, [messId]),
            6000,
            'recover-created-mess'
          );
          const createdOrActive =
            recoveredList.find((m) => m.id === messId) ??
            recoveredList.find((m) => m.myStatus === 'active' && m.name === cleanName);
          if (createdOrActive) {
            return createdOrActive;
          }
        } catch {
          // Fall through and throw the original timeout error
        }
        throw error;
      }
      handleFirestoreError(error, OperationType.CREATE, `messes/${messId}`);
    }

    // Best-effort: seed active non-expired global platform broadcasts onto the new mess's notice board
    void (async () => {
      try {
        const bSnap = await getDocs(
          query(
            collection(db, 'platformBroadcasts'),
            where('active', '==', true),
            where('targetMode', '==', 'all'),
            limit(20)
          )
        );
        if (bSnap.empty) return;
        for (const bDoc of bSnap.docs) {
          const bData = bDoc.data();
          const expiresAt =
            typeof bData.expiresAt === 'string' && isValidYMD(bData.expiresAt)
              ? bData.expiresAt
              : null;
          if (expiresAt && todayYMD > expiresAt) continue;
          const noticeId = `pb_${bDoc.id}`;
          await setDoc(doc(db, 'messes', messId, 'notices', noticeId), {
            title: String(bData.title ?? ''),
            body: String(bData.body ?? ''),
            pinned: true,
            expiresAt,
            source: 'platform',
            senderName: 'Mess Manager টিম',
            broadcastId: bDoc.id,
            createdBy: params.uid,
            createdByName: 'Mess Manager টিম',
            createdAt: serverTimestamp(),
            updatedAt: null,
            deleted: false,
            seenBy: [],
          }).catch(() => {});
        }
      } catch {
        // non-critical broadcast seeding
      }
    })();

    return {
      id: messId,
      name: cleanName,
      area: cleanArea,
      monthStartDay: startDay,
      createdBy: params.uid,
      inviteCode,
      inviteEnabled: true,
      memberCount: 1,
      mealSettings: normalizeMealSettings(DEFAULT_MEAL_SETTINGS),
      bazarSettings: normalizeBazarSettings(DEFAULT_BAZAR_SETTINGS),
      dutySettings: createDefaultDutySettings(todayYMD),
      deactivated: false,
      deactivatedReason: null,
      chatEnabled: true,
      chatManagerOnly: false,
      pollMemberCreate: false,
      dueReminderSettings: { ...DEFAULT_DUE_REMINDER_SETTINGS },
      joinApprovalRequired: true,
      myRole: 'manager',
      myStatus: 'active',
      myJoinDate: todayYMD,
      myLeaveDate: null,
      myIsHelper: false,
    };
  })();

  inFlightCreateMessByUid.set(params.uid, run);
  try {
    return await run;
  } finally {
    if (inFlightCreateMessByUid.get(params.uid) === run) {
      inFlightCreateMessByUid.delete(params.uid);
    }
  }
}

export async function lookupInviteByCode(rawCode: string): Promise<InvitePreview | null> {
  const code = normalizeInviteCode(rawCode);
  if (!isValidInviteCodeFormat(code)) {
    return null;
  }

  const path = `invites/${code}`;
  try {
    const snap = await getDoc(doc(db, 'invites', code));
    if (!snap.exists()) {
      return null;
    }
    const data = snap.data();
    return {
      code,
      messId: String(data.messId ?? ''),
      messName: String(data.messName ?? ''),
      area: typeof data.area === 'string' ? data.area : '',
      memberCount: typeof data.memberCount === 'number' ? data.memberCount : 1,
      active: Boolean(data.active),
      managerName:
        typeof data.managerName === 'string' && data.managerName.trim()
          ? data.managerName.trim()
          : null,
      vacantSeats:
        typeof data.vacantSeats === 'number' && Number.isFinite(data.vacantSeats) && data.vacantSeats >= 0
          ? Math.round(data.vacantSeats)
          : null,
      approvalRequired:
        typeof data.approvalRequired === 'boolean' ? data.approvalRequired : true,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getMyMembershipStatus(
  messId: string,
  uid: string
): Promise<MembershipLookupStatus> {
  try {
    const snap = await getDoc(doc(db, 'messes', messId, 'members', uid));
    if (!snap.exists()) {
      return 'none';
    }
    const data = snap.data();
    return data.status === 'left' ? 'left' : 'active';
  } catch {
    return 'none';
  }
}

export async function checkIsAlreadyMember(messId: string, uid: string): Promise<boolean> {
  const status = await getMyMembershipStatus(messId, uid);
  return status !== 'none';
}

export async function joinMessByInvite(params: {
  code: string;
  messId: string;
  uid: string;
  userName: string;
  userPhotoURL?: string;
}): Promise<MessWithRole | null> {
  const cleanUserName = (params.userName.trim() || 'ব্যবহারকারী').slice(
    0,
    MEMBER_CONSTRAINTS.NAME_MAX
  );
  const cleanPhotoURL = sanitizePhotoURL(params.userPhotoURL);
  const todayYMD = getTodayDhakaYMD();

  // Prompt 33: enforce one-active-mess rule before joining via invite
  await withTimeout(
    assertNoActiveMessForUser(params.uid, params.messId),
    12000,
    'check-active-mess-before-join'
  );

  let messName = 'মেস';
  let messArea = '';
  let messRawData: Record<string, unknown> | null = null;
  try {
    const mSnap = await withTimeout(
      getDoc(doc(db, 'messes', params.messId)),
      8000,
      'read-mess-for-join'
    );
    if (mSnap.exists()) {
      messRawData = mSnap.data() as Record<string, unknown>;
      messName = String(messRawData.name ?? 'মেস').trim() || 'মেস';
      messArea = typeof messRawData.area === 'string' ? messRawData.area : '';
    }
  } catch {
    // fallback if invite preview already provided messId
  }

  const memberPayload: Record<string, unknown> = {
    uid: params.uid,
    name: cleanUserName,
    mobile: '',
    role: 'member',
    status: 'active',
    isOffline: false,
    roomId: null,
    bed: '',
    joinDate: todayYMD,
    leaveDate: null,
    joinedAt: serverTimestamp(),
    appJoinedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (cleanPhotoURL) {
    memberPayload.photoURL = cleanPhotoURL;
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'messes', params.messId, 'members', params.uid), memberPayload);
  batch.update(doc(db, 'messes', params.messId), {
    memberCount: increment(1),
  });
  batch.update(doc(db, 'invites', params.code), {
    memberCount: increment(1),
  });
  batch.set(doc(db, 'users', params.uid, 'memberships', params.messId), {
    messId: params.messId,
    role: 'member',
    joinedAt: serverTimestamp(),
    status: 'active',
    joinDate: todayYMD,
    leaveDate: null,
  });
  queueNewPeriodInBatch(batch, {
    userId: params.uid,
    messId: params.messId,
    messName,
    area: messArea,
    role: 'member',
    joinDate: todayYMD,
    status: 'active',
  });
  batch.update(doc(db, 'users', params.uid), {
    lastMessId: params.messId,
    activeMessId: params.messId,
  });

  // Auto-decrement (and auto-close at 0) an active To-Let post for this mess
  try {
    const postSnap = await getDocs(
      query(
        collection(db, 'toLetPosts'),
        where('messId', '==', params.messId),
        where('status', '==', 'published'),
        limit(5)
      )
    );
    const activePostDoc = postSnap.docs.find((d) => {
      const rem = d.data().seatsRemaining;
      return typeof rem === 'number' && rem >= 1;
    });
    if (activePostDoc) {
      const currentSeats = activePostDoc.data().seatsRemaining as number;
      const nextSeats = Math.max(0, currentSeats - 1);
      batch.update(activePostDoc.ref, {
        seatsRemaining: nextSeats,
        status: nextSeats === 0 ? 'closed' : 'published',
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-blocking: never prevent joining a mess if To-Let query fails
  }

  try {
    await withTimeout(batch.commit(), 15000, 'join-mess-commit');
  } catch (error) {
    if (isMessTimeoutError(error)) {
      try {
        const memCheck = await withTimeout(
          getDoc(doc(db, 'messes', params.messId, 'members', params.uid)),
          6000,
          'verify-join-member'
        );
        if (!memCheck.exists()) {
          throw error;
        }
      } catch {
        throw error;
      }
    } else {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `messes/${params.messId}/members/${params.uid}`
      );
    }
  }

  // Return normalized joined mess so caller can update MessContext immediately
  try {
    const list = await withTimeout(
      fetchUserMesses(params.uid, [params.messId]),
      8000,
      'fetch-joined-mess'
    );
    const found = list.find((m) => m.id === params.messId);
    if (found) return found;
  } catch {
    // Fallback below if raw data was fetched before commit
  }

  if (messRawData) {
    return {
      id: params.messId,
      name: messName,
      area: messArea,
      monthStartDay: typeof messRawData.monthStartDay === 'number' ? messRawData.monthStartDay : 1,
      createdBy: String(messRawData.createdBy ?? ''),
      createdAt: messRawData.createdAt as Timestamp | undefined,
      inviteCode: String(messRawData.inviteCode ?? params.code),
      inviteEnabled: messRawData.inviteEnabled !== false,
      memberCount:
        (typeof messRawData.memberCount === 'number' ? messRawData.memberCount : 1) + 1,
      mealSettings: normalizeMealSettings(messRawData.mealSettings),
      bazarSettings: normalizeBazarSettings(messRawData.bazarSettings),
      dutySettings: normalizeDutySettings(messRawData.dutySettings),
      deactivated: messRawData.deactivated === true,
      deactivatedReason:
        typeof messRawData.deactivatedReason === 'string'
          ? messRawData.deactivatedReason
          : null,
      chatEnabled: messRawData.chatEnabled !== false,
      chatManagerOnly: messRawData.chatManagerOnly === true,
      pollMemberCreate: messRawData.pollMemberCreate === true,
      dueReminderSettings: normalizeDueReminderSettings(messRawData.dueReminderSettings),
      financeAlertSettings: normalizeFinanceAlertSettings(messRawData.financeAlertSettings),
      financeAlertState: normalizeFinanceAlertState(messRawData.financeAlertState),
      joinApprovalRequired: messRawData.joinApprovalRequired !== false,
      myRole: 'member',
      myStatus: 'active',
      myJoinDate: todayYMD,
      myLeaveDate: null,
      myIsHelper: false,
    };
  }
  return null;
}

export async function fetchUserMesses(
  uid: string,
  fallbackMessIds: ReadonlyArray<string | null | undefined> = []
): Promise<MessWithRole[]> {
  // [mess-loader] v2 server-first: persistent IndexedDB cache can serve a
  // stale/empty membership list after archive writes, which trapped users
  // on the load-error screen. Critical loader reads go to the server
  // first and only fall back to cache when the server is unreachable.
  const membershipsPath = `users/${uid}/memberships`;
  const membershipIdSet = new Set<string>();
  let listError: unknown = null;
  let membershipsCount = 0;
  let periodsCount = 0;
  let userPtrCount = 0;
  const errCode = (e: unknown) =>
    (e as { code?: string })?.code ?? String(e);

  const SERVER_READ_TIMEOUT_MS = 8000;
  const withTimeout = <T,>(promise: Promise<T>, label: string): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        const err = new Error(`Timeout: ${label}`) as Error & { code?: string };
        err.code = 'timeout';
        reject(err);
      }, SERVER_READ_TIMEOUT_MS);
      promise.then(
        (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        (e) => {
          clearTimeout(timer);
          reject(e);
        }
      );
    });

  const collectIds = (docs: ReadonlyArray<{ id: string; data: () => Record<string, unknown> }>) => {
    let found = 0;
    for (const d of docs) {
      if (d.id) {
        membershipIdSet.add(d.id);
        found += 1;
      }
      const docMessId = d.data()?.messId;
      if (typeof docMessId === 'string' && docMessId.trim()) {
        membershipIdSet.add(docMessId.trim());
      }
    }
    return found;
  };

  console.info('[mess-loader] start uid=', uid, 'fallbackIds=', fallbackMessIds.filter(Boolean).length);

  try {
    const snap = await withTimeout(
      getDocsFromServer(query(collection(db, 'users', uid, 'memberships'), limit(50))),
      'memberships-server'
    );
    membershipsCount = collectIds(snap.docs);
    console.info('[mess-loader] memberships (server)=', membershipsCount);
  } catch (error) {
    console.warn('[mess-loader] memberships list (server) failed, trying cache:', errCode(error));
    try {
      const snap = await getDocs(
        query(collection(db, 'users', uid, 'memberships'), limit(50))
      );
      membershipsCount = collectIds(snap.docs);
      console.info('[mess-loader] memberships (cache)=', membershipsCount);
    } catch (cacheError) {
      listError = cacheError;
      console.error('[mess-loader] memberships list (cache) failed:', errCode(cacheError), cacheError);
    }
  }

  // Discovery fallbacks: membershipPeriods + the user doc pointers (server-first, cache fallback).
  // Tolerates legacy accounts whose memberships pointer docs are missing
  // or were archived by a partially-completed primary-mess switch.
  try {
    const periodsSnap = await withTimeout(
      getDocsFromServer(query(collection(db, 'users', uid, 'membershipPeriods'), limit(100))),
      'periods-server'
    );
    for (const d of periodsSnap.docs) {
      const mid = d.data()?.messId;
      if (typeof mid === 'string' && mid.trim()) {
        membershipIdSet.add(mid.trim());
        periodsCount += 1;
      }
    }
    console.info('[mess-loader] membershipPeriods (server)=', periodsCount);
  } catch (error) {
    console.warn('[mess-loader] membershipPeriods (server) failed, trying cache:', errCode(error));
    try {
      const periodsSnap = await getDocs(
        query(collection(db, 'users', uid, 'membershipPeriods'), limit(100))
      );
      for (const d of periodsSnap.docs) {
        const mid = d.data()?.messId;
        if (typeof mid === 'string' && mid.trim()) {
          membershipIdSet.add(mid.trim());
          periodsCount += 1;
        }
      }
      console.info('[mess-loader] membershipPeriods (cache)=', periodsCount);
    } catch (cacheError) {
      console.warn('[mess-loader] membershipPeriods (cache) failed:', errCode(cacheError));
    }
  }

  const collectUserDocPointers = (data: Record<string, unknown>) => {
    for (const key of ['activeMessId', 'lastMessId']) {
      const v = data[key];
      if (typeof v === 'string' && v.trim()) {
        membershipIdSet.add(v.trim());
        userPtrCount += 1;
      }
    }
  };

  try {
    const userSnap = await withTimeout(
      getDocFromServer(doc(db, 'users', uid)),
      'user-doc-server'
    );
    if (userSnap.exists()) {
      collectUserDocPointers(userSnap.data() as Record<string, unknown>);
    }
    console.info('[mess-loader] userDoc pointers (server)=', userPtrCount);
  } catch (error) {
    console.warn('[mess-loader] user doc (server) failed, trying cache:', errCode(error));
    try {
      const userSnap = await getDoc(doc(db, 'users', uid));
      if (userSnap.exists()) {
        collectUserDocPointers(userSnap.data() as Record<string, unknown>);
      }
      console.info('[mess-loader] userDoc pointers (cache)=', userPtrCount);
    } catch (cacheError) {
      console.warn('[mess-loader] user doc (cache) failed:', errCode(cacheError));
    }
  }

  const candidateIds = new Set<string>(membershipIdSet);
  for (const rawId of fallbackMessIds) {
    if (typeof rawId === 'string' && rawId.trim()) {
      candidateIds.add(rawId.trim());
    }
  }

  console.info('[mess-loader] candidates=', candidateIds.size, Array.from(candidateIds));

  if (candidateIds.size === 0) {
    if (listError) {
      handleFirestoreError(listError, OperationType.LIST, membershipsPath);
    }
    return [];
  }

  let readErrors = 0;
  const readDocServerFirst = async (ref: ReturnType<typeof doc>) => {
    try {
      return await withTimeout(getDocFromServer(ref), ref.path);
    } catch (error) {
      console.warn('[mess-loader] server read failed, trying cache:', ref.path, errCode(error));
      return getDoc(ref);
    }
  };
  const results = await Promise.all(
    Array.from(candidateIds).map(async (messId): Promise<MessWithRole | null> => {
      try {
        const [messSnap, memberSnap] = await Promise.all([
          readDocServerFirst(doc(db, 'messes', messId)),
          readDocServerFirst(doc(db, 'messes', messId, 'members', uid)),
        ]);

        if (!messSnap.exists() || !memberSnap.exists()) {
          console.warn(
            '[mess-loader] candidate skipped (missing doc):',
            messId,
            'messExists=', messSnap.exists(),
            'memberExists=', memberSnap.exists()
          );
          return null;
        }

        const data = messSnap.data();
        const normalizedMember = normalizeMemberDoc(
          memberSnap.id,
          memberSnap.data() as Record<string, unknown>
        );

        // Self-heal missing membership pointer doc if user is genuinely a member
        if (!membershipIdSet.has(messId)) {
          void setDoc(doc(db, 'users', uid, 'memberships', messId), {
            messId,
            role: normalizedMember.role,
            joinedAt: serverTimestamp(),
            status: normalizedMember.status,
            joinDate: normalizedMember.joinDate || getTodayDhakaYMD(),
            leaveDate: normalizedMember.leaveDate ?? null,
          }).catch((err) => {
            console.warn('[mess-loader] pointer self-heal failed:', messId, errCode(err));
          });
        }

        return {
          id: messSnap.id,
          name: String(data.name ?? ''),
          area: typeof data.area === 'string' ? data.area : '',
          monthStartDay: typeof data.monthStartDay === 'number' ? data.monthStartDay : 1,
          createdBy: String(data.createdBy ?? ''),
          createdAt: data.createdAt as Timestamp | undefined,
          inviteCode: String(data.inviteCode ?? ''),
          inviteEnabled: Boolean(data.inviteEnabled),
          memberCount: typeof data.memberCount === 'number' ? data.memberCount : 1,
          mealSettings: normalizeMealSettings(data.mealSettings),
          bazarSettings: normalizeBazarSettings(data.bazarSettings),
          dutySettings: normalizeDutySettings(data.dutySettings),
          deactivated: data.deactivated === true,
          deactivatedReason:
            typeof data.deactivatedReason === 'string'
              ? data.deactivatedReason
              : null,
          lastActivityAt:
            (data.lastActivityAt as Timestamp | null | undefined) ?? null,
          managerLastActiveAt:
            (data.managerLastActiveAt as Timestamp | null | undefined) ?? null,
          chatEnabled: data.chatEnabled !== false,
          chatManagerOnly: data.chatManagerOnly === true,
          pollMemberCreate: data.pollMemberCreate === true,
          dueReminderSettings: normalizeDueReminderSettings(data.dueReminderSettings),
          financeAlertSettings: normalizeFinanceAlertSettings(data.financeAlertSettings),
          financeAlertState: normalizeFinanceAlertState(data.financeAlertState),
          exitAutoConfirmDays:
            typeof data.exitAutoConfirmDays === 'number' &&
            data.exitAutoConfirmDays >= 1 &&
            data.exitAutoConfirmDays <= 14
              ? Math.round(data.exitAutoConfirmDays)
              : 3,
          joinApprovalRequired: data.joinApprovalRequired !== false,
          closed: data.closed === true,
          closedAt: (data.closedAt as Timestamp | null | undefined) ?? null,
          closedReason:
            typeof data.closedReason === 'string' ? data.closedReason : null,
          verified: data.verified === true,
          verifiedReason:
            typeof data.verifiedReason === 'string' ? data.verifiedReason : null,
          verifiedAt: (data.verifiedAt as Timestamp | null | undefined) ?? null,
          myRole: normalizedMember.role,
          myStatus: normalizedMember.status,
          myJoinDate: normalizedMember.joinDate,
          myLeaveDate: normalizedMember.leaveDate,
          myIsHelper: Boolean(normalizedMember.isHelper),
        };
      } catch (err) {
        readErrors += 1;
        console.error('[mess-loader] candidate read failed:', messId, errCode(err), err);
        return null;
      }
    })
  );

  const valid = results
    .filter((item): item is MessWithRole => item !== null)
    .sort((a, b) => {
      if (a.myStatus !== b.myStatus) {
        return a.myStatus === 'active' ? -1 : 1;
      }
      const ta = a.createdAt?.toMillis?.() ?? 0;
      const tb = b.createdAt?.toMillis?.() ?? 0;
      return tb - ta;
    });

  console.info(
    '[mess-loader] done: candidates=', candidateIds.size,
    'valid=', valid.length,
    'readErrors=', readErrors,
    'listError=', listError ? errCode(listError) : null
  );

  // Only surface the load-error screen when reads actually errored and
  // nothing valid was found. Candidates that simply no longer exist
  // (archived duplicates) must not trap the user: return empty so
  // onboarding / join recovery is reachable.
  if (valid.length === 0 && readErrors > 0 && readErrors >= candidateIds.size) {
    handleFirestoreError(
      listError ?? new Error('Failed to load memberships'),
      OperationType.LIST,
      membershipsPath
    );
  }

  return valid;
}

export async function fetchMessMembers(messId: string): Promise<MessMember[]> {
  const path = `messes/${messId}/members`;
  try {
    const snap = await getDocs(
      query(collection(db, 'messes', messId, 'members'), limit(200))
    );
    const list: MessMember[] = snap.docs.map((d) =>
      normalizeMemberDoc(d.id, d.data() as Record<string, unknown>)
    );

    // Best-effort fallback for any legacy claimed members created before `previousMemberId` existed
    const needsClaimLookup = list.filter(
      (m) => !m.isOffline && m.claimedFromCode && !m.previousMemberId
    );
    if (needsClaimLookup.length > 0) {
      await Promise.all(
        needsClaimLookup.map(async (member) => {
          try {
            if (!member.claimedFromCode) return;
            const claimSnap = await getDoc(doc(db, 'claimCodes', member.claimedFromCode));
            if (claimSnap.exists()) {
              const oldId = claimSnap.data()?.memberId;
              if (typeof oldId === 'string' && oldId.trim() && oldId !== member.id) {
                member.previousMemberId = oldId.trim();
              }
            }
          } catch {
            // Non-critical lookup fallback
          }
        })
      );
    }

    // Order: Active Manager -> Active Members (by joinDate asc, then name) -> Left Members (by leaveDate desc)
    return list.sort((a, b) => {
      if (a.status !== b.status) {
        return a.status === 'active' ? -1 : 1;
      }
      if (a.status === 'active') {
        if (a.role !== b.role) {
          return a.role === 'manager' ? -1 : 1;
        }
        if (a.joinDate !== b.joinDate) {
          return a.joinDate.localeCompare(b.joinDate);
        }
        return a.name.localeCompare(b.name);
      }
      const la = a.leaveDate ?? '';
      const lb = b.leaveDate ?? '';
      if (la !== lb) {
        return lb.localeCompare(la);
      }
      return a.name.localeCompare(b.name);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateMessInfo(params: {
  messId: string;
  inviteCode: string;
  name: string;
  area: string;
}): Promise<{ name: string; area: string }> {
  const cleanName = params.name.trim().slice(0, MESS_CONSTRAINTS.NAME_MAX);
  const cleanArea = params.area.trim().slice(0, MESS_CONSTRAINTS.AREA_MAX);

  const batch = writeBatch(db);
  batch.update(doc(db, 'messes', params.messId), {
    name: cleanName,
    area: cleanArea,
  });
  batch.update(doc(db, 'invites', params.inviteCode), {
    messName: cleanName,
    area: cleanArea,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `messes/${params.messId}`);
  }

  return { name: cleanName, area: cleanArea };
}

export async function toggleMessInvite(params: {
  messId: string;
  inviteCode: string;
  enabled: boolean;
}): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'messes', params.messId), {
    inviteEnabled: params.enabled,
  });
  batch.update(doc(db, 'invites', params.inviteCode), {
    active: params.enabled,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `messes/${params.messId}`);
  }
}

export async function regenerateMessInviteCode(
  mess: Mess,
  previewMeta?: { managerName?: string | null; vacantSeats?: number | null }
): Promise<string> {
  const newCode = await generateUniqueCodeInCollection('invites', mess.inviteCode);
  const inviteDoc: Record<string, unknown> = {
    messId: mess.id,
    messName: mess.name,
    area: mess.area,
    memberCount: mess.memberCount,
    active: mess.inviteEnabled,
    approvalRequired: mess.joinApprovalRequired !== false,
    createdAt: serverTimestamp(),
  };
  if (previewMeta?.managerName && previewMeta.managerName.trim()) {
    inviteDoc.managerName = previewMeta.managerName.trim().slice(0, 100);
  }
  if (
    typeof previewMeta?.vacantSeats === 'number' &&
    Number.isFinite(previewMeta.vacantSeats) &&
    previewMeta.vacantSeats >= 0
  ) {
    inviteDoc.vacantSeats = Math.min(1000, Math.round(previewMeta.vacantSeats));
  }

  const batch = writeBatch(db);
  batch.delete(doc(db, 'invites', mess.inviteCode));
  batch.set(doc(db, 'invites', newCode), inviteDoc);
  batch.update(doc(db, 'messes', mess.id), {
    inviteCode: newCode,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `messes/${mess.id}`);
  }

  return newCode;
}

/* ============================================================================
 * Prompt 3: Offline Members, Member Edit, Status (Leave / Reactivate)
 * ========================================================================== */

async function claimCodeExists(code: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'claimCodes', code));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function addOfflineMember(params: {
  messId: string;
  inviteCode: string;
  name: string;
  mobile?: string;
  roomId?: string | null;
  bed?: string;
  joinDate: string;
}): Promise<string> {
  const cleanName = params.name.trim().slice(0, MEMBER_CONSTRAINTS.NAME_MAX);
  const cleanMobile = (params.mobile ?? '').trim().slice(0, MEMBER_CONSTRAINTS.MOBILE_MAX);
  const cleanRoomId = params.roomId && params.roomId.trim() ? params.roomId.trim() : null;
  const cleanBed = cleanRoomId
    ? (params.bed ?? '').trim().slice(0, MEMBER_CONSTRAINTS.BED_MAX)
    : (params.bed ?? '').trim().slice(0, MEMBER_CONSTRAINTS.BED_MAX);
  const cleanJoinDate = isValidYMD(params.joinDate)
    ? params.joinDate
    : getTodayDhakaYMD();

  const memberRef = doc(collection(db, 'messes', params.messId, 'members'));

  const batch = writeBatch(db);
  batch.set(memberRef, {
    uid: null,
    name: cleanName,
    mobile: cleanMobile,
    role: 'member',
    status: 'active',
    isOffline: true,
    roomId: cleanRoomId,
    bed: cleanBed,
    joinDate: cleanJoinDate,
    leaveDate: null,
    appJoinedAt: null,
    activeClaimCode: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'messes', params.messId), {
    memberCount: increment(1),
  });
  batch.update(doc(db, 'invites', params.inviteCode), {
    memberCount: increment(1),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${params.messId}/members/${memberRef.id}`
    );
  }

  return memberRef.id;
}

export async function updateMemberByManager(params: {
  messId: string;
  member: MessMember;
  name: string;
  mobile: string;
  roomId: string | null;
  bed: string;
  joinDate: string;
}): Promise<void> {
  const cleanName = params.name.trim().slice(0, MEMBER_CONSTRAINTS.NAME_MAX);
  const cleanMobile = params.mobile.trim().slice(0, MEMBER_CONSTRAINTS.MOBILE_MAX);
  const cleanRoomId = params.roomId && params.roomId.trim() ? params.roomId.trim() : null;
  const cleanBed = params.bed.trim().slice(0, MEMBER_CONSTRAINTS.BED_MAX);
  const cleanJoinDate = isValidYMD(params.joinDate)
    ? params.joinDate
    : params.member.joinDate;

  const hasClaim =
    params.member.isOffline &&
    params.member.activeClaimCode &&
    (await claimCodeExists(params.member.activeClaimCode));

  const batch = writeBatch(db);
  batch.update(doc(db, 'messes', params.messId, 'members', params.member.id), {
    name: cleanName,
    mobile: cleanMobile,
    roomId: cleanRoomId,
    bed: cleanBed,
    joinDate: cleanJoinDate,
    status: params.member.status,
    isOffline: params.member.isOffline,
    leaveDate: params.member.leaveDate,
    updatedAt: serverTimestamp(),
  });

  if (hasClaim && params.member.activeClaimCode) {
    batch.update(doc(db, 'claimCodes', params.member.activeClaimCode), {
      memberName: cleanName,
      memberMobile: cleanMobile,
      memberRoomId: cleanRoomId,
      memberBed: cleanBed,
      memberJoinDate: cleanJoinDate,
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/members/${params.member.id}`
    );
  }
}

export async function updateOwnMobile(params: {
  messId: string;
  uid: string;
  mobile: string;
}): Promise<void> {
  const cleanMobile = params.mobile.trim().slice(0, MEMBER_CONSTRAINTS.MOBILE_MAX);
  const batch = writeBatch(db);
  batch.update(doc(db, 'messes', params.messId, 'members', params.uid), {
    mobile: cleanMobile,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/members/${params.uid}`
    );
  }
}

export async function markMemberLeft(params: {
  messId: string;
  inviteCode: string;
  member: MessMember;
  leaveDate: string;
}): Promise<void> {
  if (params.member.role === 'manager') {
    throw new Error('ম্যানেজারকে বিদায়ী সদস্য হিসেবে চিহ্নিত করা যাবে না।');
  }
  const cleanLeaveDate = isValidYMD(params.leaveDate)
    ? params.leaveDate
    : getTodayDhakaYMD();

  const hasClaim =
    params.member.isOffline &&
    params.member.activeClaimCode &&
    (await claimCodeExists(params.member.activeClaimCode));

  const memberUid = !params.member.isOffline ? params.member.uid : null;
  let shouldClearLock = false;
  if (memberUid) {
    try {
      const lock = await fetchUserActiveMessLock(memberUid);
      shouldClearLock = lock.activeMessId === params.messId;
    } catch {
      shouldClearLock = false;
    }
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'messes', params.messId, 'members', params.member.id), {
    status: 'left',
    leaveDate: cleanLeaveDate,
    joinDate: params.member.joinDate,
    isOffline: params.member.isOffline,
    isHelper: false,
    helperAssignedBy: null,
    helperAssignedAt: null,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'messes', params.messId), {
    memberCount: increment(-1),
  });
  batch.update(doc(db, 'invites', params.inviteCode), {
    memberCount: increment(-1),
  });
  if (memberUid) {
    batch.update(doc(db, 'users', memberUid, 'memberships', params.messId), {
      status: 'left',
      leaveDate: cleanLeaveDate,
    });
    if (shouldClearLock) {
      batch.update(doc(db, 'users', memberUid), {
        activeMessId: null,
      });
    }
  }

  if (hasClaim && params.member.activeClaimCode) {
    batch.update(doc(db, 'claimCodes', params.member.activeClaimCode), {
      memberStatus: 'left',
      memberLeaveDate: cleanLeaveDate,
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/members/${params.member.id}`
    );
  }

  if (memberUid) {
    void closeActivePeriodForUserMess({
      userId: memberUid,
      messId: params.messId,
      leaveDate: cleanLeaveDate,
    });
  }
}

export async function reactivateMember(params: {
  messId: string;
  inviteCode: string;
  member: MessMember;
}): Promise<void> {
  const memberUid = !params.member.isOffline ? params.member.uid : null;
  if (memberUid) {
    await assertNoActiveMessForUser(memberUid, params.messId);
  }

  const todayYMD = getTodayDhakaYMD();
  const hasClaim =
    params.member.isOffline &&
    params.member.activeClaimCode &&
    (await claimCodeExists(params.member.activeClaimCode));

  const batch = writeBatch(db);
  batch.update(doc(db, 'messes', params.messId, 'members', params.member.id), {
    status: 'active',
    leaveDate: null,
    joinDate: params.member.joinDate,
    isOffline: params.member.isOffline,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'messes', params.messId), {
    memberCount: increment(1),
  });
  batch.update(doc(db, 'invites', params.inviteCode), {
    memberCount: increment(1),
  });

  if (memberUid) {
    let messName = 'মেস';
    let messArea = '';
    try {
      const mSnap = await getDoc(doc(db, 'messes', params.messId));
      if (mSnap.exists()) {
        messName = String(mSnap.data().name ?? 'মেস').trim() || 'মেস';
        messArea = typeof mSnap.data().area === 'string' ? mSnap.data().area : '';
      }
    } catch {
      // fallback
    }
    // Rejoining creates a NEW active period while preserving prior left period history
    queueNewPeriodInBatch(batch, {
      userId: memberUid,
      messId: params.messId,
      messName,
      area: messArea,
      role: params.member.role === 'manager' ? 'manager' : 'member',
      joinDate: todayYMD,
      status: 'active',
    });
  }

  if (hasClaim && params.member.activeClaimCode) {
    batch.update(doc(db, 'claimCodes', params.member.activeClaimCode), {
      memberStatus: 'active',
      memberLeaveDate: null,
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/members/${params.member.id}`
    );
  }
}

/* ============================================================================
 * Prompt 3: Rooms / Beds Management
 * ========================================================================== */

export async function fetchMessRooms(messId: string): Promise<MessRoom[]> {
  const path = `messes/${messId}/rooms`;
  try {
    const snap = await getDocs(
      query(collection(db, 'messes', messId, 'rooms'), limit(100))
    );
    const rooms: MessRoom[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name ?? ''),
        bedCount:
          typeof data.bedCount === 'number'
            ? Math.min(
                ROOM_CONSTRAINTS.BED_COUNT_MAX,
                Math.max(ROOM_CONSTRAINTS.BED_COUNT_MIN, Math.round(data.bedCount))
              )
            : 1,
        createdAt: data.createdAt as Timestamp | undefined,
        updatedAt: data.updatedAt as Timestamp | undefined,
      };
    });

    return rooms.sort((a, b) => {
      const ta = a.createdAt?.toMillis?.() ?? 0;
      const tb = b.createdAt?.toMillis?.() ?? 0;
      if (ta !== tb) return ta - tb;
      return a.name.localeCompare(b.name);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createRoom(params: {
  messId: string;
  name: string;
  bedCount: number;
}): Promise<string> {
  const cleanName = params.name.trim().slice(0, ROOM_CONSTRAINTS.NAME_MAX);
  const cleanBedCount = Math.min(
    ROOM_CONSTRAINTS.BED_COUNT_MAX,
    Math.max(ROOM_CONSTRAINTS.BED_COUNT_MIN, Math.round(params.bedCount))
  );
  const roomRef = doc(collection(db, 'messes', params.messId, 'rooms'));
  const batch = writeBatch(db);
  batch.set(roomRef, {
    name: cleanName,
    bedCount: cleanBedCount,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${params.messId}/rooms/${roomRef.id}`
    );
  }

  return roomRef.id;
}

export async function updateRoom(params: {
  messId: string;
  roomId: string;
  name: string;
  bedCount: number;
}): Promise<void> {
  const cleanName = params.name.trim().slice(0, ROOM_CONSTRAINTS.NAME_MAX);
  const cleanBedCount = Math.min(
    ROOM_CONSTRAINTS.BED_COUNT_MAX,
    Math.max(ROOM_CONSTRAINTS.BED_COUNT_MIN, Math.round(params.bedCount))
  );

  const batch = writeBatch(db);
  batch.update(doc(db, 'messes', params.messId, 'rooms', params.roomId), {
    name: cleanName,
    bedCount: cleanBedCount,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/rooms/${params.roomId}`
    );
  }
}

export async function deleteRoom(params: {
  messId: string;
  roomId: string;
  assignedMembers: MessMember[];
}): Promise<void> {
  // Check which assigned offline members currently have live claimCodes to keep in sync
  const claimSyncCodes: string[] = [];
  for (const m of params.assignedMembers) {
    if (m.isOffline && m.activeClaimCode) {
      const exists = await claimCodeExists(m.activeClaimCode);
      if (exists) {
        claimSyncCodes.push(m.activeClaimCode);
      }
    }
  }

  const batch = writeBatch(db);
  batch.delete(doc(db, 'messes', params.messId, 'rooms', params.roomId));

  for (const member of params.assignedMembers) {
    batch.update(doc(db, 'messes', params.messId, 'members', member.id), {
      roomId: null,
      bed: '',
      updatedAt: serverTimestamp(),
    });
  }

  for (const code of claimSyncCodes) {
    batch.update(doc(db, 'claimCodes', code), {
      memberRoomId: null,
      memberBed: '',
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `messes/${params.messId}/rooms/${params.roomId}`
    );
  }
}

/* ============================================================================
 * Prompt 3: Offline Member Claim Codes (One-Time, 7-Day Expiry)
 * ========================================================================== */

export function isClaimCodeUsable(claim: ClaimCodePreview): boolean {
  if (claim.used) return false;
  if (!claim.expiresAt || typeof claim.expiresAt.toMillis !== 'function') return false;
  return claim.expiresAt.toMillis() > Date.now();
}

export async function lookupClaimCode(rawCode: string): Promise<ClaimCodePreview | null> {
  const code = normalizeInviteCode(rawCode);
  if (!isValidInviteCodeFormat(code)) {
    return null;
  }

  const path = `claimCodes/${code}`;
  try {
    const snap = await getDoc(doc(db, 'claimCodes', code));
    if (!snap.exists()) {
      return null;
    }
    const data = snap.data();
    return {
      code,
      messId: String(data.messId ?? ''),
      memberId: String(data.memberId ?? ''),
      messName: String(data.messName ?? ''),
      memberName: String(data.memberName ?? ''),
      memberMobile: typeof data.memberMobile === 'string' ? data.memberMobile : '',
      memberRoomId:
        typeof data.memberRoomId === 'string' && data.memberRoomId.length > 0
          ? data.memberRoomId
          : null,
      memberBed: typeof data.memberBed === 'string' ? data.memberBed : '',
      memberJoinDate: isValidYMD(data.memberJoinDate)
        ? data.memberJoinDate
        : getTodayDhakaYMD(),
      memberStatus: data.memberStatus === 'left' ? 'left' : 'active',
      memberLeaveDate:
        data.memberStatus === 'left' && isValidYMD(data.memberLeaveDate)
          ? data.memberLeaveDate
          : null,
      expiresAt: data.expiresAt as Timestamp,
      used: Boolean(data.used),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createOrRegenerateClaimCode(params: {
  messId: string;
  messName: string;
  managerUid: string;
  member: MessMember;
}): Promise<ClaimCodePreview> {
  if (!params.member.isOffline || params.member.uid !== null) {
    throw new Error('শুধুমাত্র অফলাইন সদস্যের জন্য দাবির কোড তৈরি করা যাবে।');
  }

  const oldCode = params.member.activeClaimCode;
  const oldExists = oldCode ? await claimCodeExists(oldCode) : false;
  const newCode = await generateUniqueCodeInCollection(
    'claimCodes',
    oldCode ?? undefined
  );
  const expiresAt = Timestamp.fromMillis(Date.now() + CLAIM_CODE_TTL_MS);

  const batch = writeBatch(db);
  if (oldCode && oldExists) {
    batch.delete(doc(db, 'claimCodes', oldCode));
  }
  batch.set(doc(db, 'claimCodes', newCode), {
    messId: params.messId,
    memberId: params.member.id,
    messName: params.messName,
    memberName: params.member.name,
    memberMobile: params.member.mobile,
    memberRoomId: params.member.roomId,
    memberBed: params.member.bed,
    memberJoinDate: params.member.joinDate,
    memberStatus: params.member.status,
    memberLeaveDate: params.member.leaveDate,
    expiresAt,
    used: false,
    createdBy: params.managerUid,
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, 'messes', params.messId, 'members', params.member.id), {
    activeClaimCode: newCode,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `claimCodes/${newCode}`);
  }

  return {
    code: newCode,
    messId: params.messId,
    memberId: params.member.id,
    messName: params.messName,
    memberName: params.member.name,
    memberMobile: params.member.mobile,
    memberRoomId: params.member.roomId,
    memberBed: params.member.bed,
    memberJoinDate: params.member.joinDate,
    memberStatus: params.member.status,
    memberLeaveDate: params.member.leaveDate,
    expiresAt,
    used: false,
  };
}

export async function cancelClaimCode(params: {
  messId: string;
  memberId: string;
  code: string;
}): Promise<void> {
  const exists = await claimCodeExists(params.code);
  const batch = writeBatch(db);
  if (exists) {
    batch.delete(doc(db, 'claimCodes', params.code));
  }
  batch.update(doc(db, 'messes', params.messId, 'members', params.memberId), {
    activeClaimCode: null,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `claimCodes/${params.code}`);
  }
}

export async function claimOfflineMember(params: {
  claim: ClaimCodePreview;
  uid: string;
  userPhotoURL?: string;
}): Promise<void> {
  const { claim, uid } = params;
  const cleanPhotoURL = sanitizePhotoURL(params.userPhotoURL);

  // Prompt 33: offline member claim obeys one-active-mess rule at claim time
  if (claim.memberStatus === 'active') {
    await assertNoActiveMessForUser(uid, claim.messId);
  }

  const migratedMemberPayload: Record<string, unknown> = {
    uid,
    name: claim.memberName,
    mobile: claim.memberMobile,
    role: 'member',
    status: claim.memberStatus,
    isOffline: false,
    roomId: claim.memberRoomId,
    bed: claim.memberBed,
    joinDate: claim.memberJoinDate,
    leaveDate: claim.memberLeaveDate,
    joinedAt: serverTimestamp(),
    appJoinedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    claimedFromCode: claim.code,
    previousMemberId: claim.memberId,
  };
  if (cleanPhotoURL) {
    migratedMemberPayload.photoURL = cleanPhotoURL;
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'messes', claim.messId, 'members', uid), migratedMemberPayload);
  batch.delete(doc(db, 'messes', claim.messId, 'members', claim.memberId));
  batch.update(doc(db, 'claimCodes', claim.code), {
    used: true,
  });
  batch.set(doc(db, 'users', uid, 'memberships', claim.messId), {
    messId: claim.messId,
    role: 'member',
    joinedAt: serverTimestamp(),
    status: claim.memberStatus,
    joinDate: claim.memberJoinDate,
    leaveDate: claim.memberLeaveDate ?? null,
  });
  queueNewPeriodInBatch(batch, {
    userId: uid,
    messId: claim.messId,
    messName: claim.messName,
    role: 'member',
    joinDate: claim.memberJoinDate,
    leaveDate: claim.memberLeaveDate ?? null,
    status: claim.memberStatus === 'left' ? 'left' : 'active',
  });
  batch.update(
    doc(db, 'users', uid),
    claim.memberStatus === 'active'
      ? { lastMessId: claim.messId, activeMessId: claim.messId }
      : { lastMessId: claim.messId }
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `messes/${claim.messId}/members/${uid}`
    );
  }
}

/**
 * Manager-only background reconciliation:
 * After an offline member claims an app account, re-points any open-month child records
 * (`bazar`, `deposits`, `fixedCosts`, `meals`, `dutySettings`, `dutyOverrides`) from
 * `previousMemberId` -> current `member.id`. Closed month snapshots are never modified.
 */
export async function reconcileClaimedMemberOpenRecords(params: {
  messId: string;
  monthStartDay: number;
  members: MessMember[];
  monthsByKey: ReadonlyMap<string, MonthRecord>;
  dutySettings: DutySettings;
  managerUid: string;
}): Promise<boolean> {
  const aliasMap = buildMemberAliasMap(params.members);
  if (aliasMap.size === 0) return false;

  const memberById = new Map(params.members.map((m) => [m.id, m]));
  const isMonthOpen = (mk: string): boolean =>
    params.monthsByKey.get(mk)?.status !== 'closed';
  const resolveId = (id: string): string => aliasMap.get(id) ?? id;

  type PendingOp =
    | { kind: 'update'; ref: ReturnType<typeof doc>; data: Record<string, unknown> }
    | { kind: 'set'; ref: ReturnType<typeof doc>; data: Record<string, unknown> }
    | { kind: 'delete'; ref: ReturnType<typeof doc> };

  const ops: PendingOp[] = [];

  try {
    const [bazarSnap, depositsSnap, fixedSnap, mealsSnap, dutyOverridesSnap, advancesSnap, exitSnap] =
      await Promise.all([
        getDocs(query(collection(db, 'messes', params.messId, 'bazar'), limit(1000))),
        getDocs(query(collection(db, 'messes', params.messId, 'deposits'), limit(1000))),
        getDocs(query(collection(db, 'messes', params.messId, 'fixedCosts'), limit(500))),
        getDocs(query(collection(db, 'messes', params.messId, 'meals'), limit(5000))),
        getDocs(query(collection(db, 'messes', params.messId, 'dutyOverrides'), limit(300))),
        getDocs(query(collection(db, 'messes', params.messId, 'advances'), limit(300))),
        getDocs(query(collection(db, 'messes', params.messId, 'exitSettlements'), limit(300))),
      ]);

    // 1. Open-month approved/pending bazar entries
    for (const d of bazarSnap.docs) {
      const data = d.data();
      const status = data.status;
      if (status !== 'approved' && status !== 'pending') continue;
      const oldMemberId = typeof data.memberId === 'string' ? data.memberId : '';
      const dateYMD = typeof data.date === 'string' ? data.date : '';
      const targetId = aliasMap.get(oldMemberId);
      if (!targetId || !isValidYMD(dateYMD)) continue;
      if (!isMonthOpen(getMessMonthKey(dateYMD, params.monthStartDay))) continue;

      ops.push({
        kind: 'update',
        ref: d.ref,
        data: {
          memberId: targetId,
          updatedBy: params.managerUid,
          updatedAt: serverTimestamp(),
        },
      });
    }

    // 2. Open-month confirmed deposits
    for (const d of depositsSnap.docs) {
      const data = d.data();
      if (data.status !== 'confirmed') continue;
      const oldMemberId = typeof data.memberId === 'string' ? data.memberId : '';
      const dateYMD = typeof data.date === 'string' ? data.date : '';
      const targetId = aliasMap.get(oldMemberId);
      if (!targetId || !isValidYMD(dateYMD)) continue;
      if (!isMonthOpen(getMessMonthKey(dateYMD, params.monthStartDay))) continue;

      ops.push({
        kind: 'update',
        ref: d.ref,
        data: {
          memberId: targetId,
          updatedBy: params.managerUid,
          updatedAt: serverTimestamp(),
        },
      });
    }

    // 3. Open-month confirmed/draft fixed costs (paidByMemberId & shares[])
    for (const d of fixedSnap.docs) {
      const data = d.data();
      const status = data.status;
      if (status !== 'confirmed' && status !== 'draft') continue;
      const monthKey = typeof data.monthKey === 'string' ? data.monthKey : '';
      if (!monthKey || !isMonthOpen(monthKey)) continue;

      const oldPaidBy =
        data.paidFrom === 'member' && typeof data.paidByMemberId === 'string'
          ? data.paidByMemberId
          : null;
      const nextPaidBy = oldPaidBy ? resolveId(oldPaidBy) : null;
      const paidByChanged = Boolean(oldPaidBy && nextPaidBy && nextPaidBy !== oldPaidBy);

      const rawShares = Array.isArray(data.shares) ? data.shares : [];
      let sharesChanged = false;
      const nextSharesMap = new Map<
        string,
        { memberId: string; daysPresent: number; share: number }
      >();

      for (const s of rawShares) {
        if (!s || typeof s !== 'object') continue;
        const item = s as Record<string, unknown>;
        const rawMid = typeof item.memberId === 'string' ? item.memberId : '';
        if (!rawMid) continue;
        const mappedMid = resolveId(rawMid);
        if (mappedMid !== rawMid) sharesChanged = true;
        const daysPresent =
          typeof item.daysPresent === 'number' && Number.isFinite(item.daysPresent)
            ? Math.max(0, Math.round(item.daysPresent))
            : 0;
        const share =
          typeof item.share === 'number' && Number.isFinite(item.share)
            ? Math.round(item.share)
            : 0;

        const prev = nextSharesMap.get(mappedMid);
        if (prev) {
          prev.daysPresent = Math.max(prev.daysPresent, daysPresent);
          prev.share += share;
        } else {
          nextSharesMap.set(mappedMid, {
            memberId: mappedMid,
            daysPresent,
            share,
          });
        }
      }

      if (paidByChanged || sharesChanged) {
        ops.push({
          kind: 'update',
          ref: d.ref,
          data: {
            paidByMemberId: nextPaidBy,
            shares: Array.from(nextSharesMap.values()),
            updatedBy: params.managerUid,
            updatedAt: serverTimestamp(),
          },
        });
      }
    }

    // 4. Open-month meal overrides ({date}_{oldId} -> {date}_{uid})
    const existingMealDocIds = new Set(mealsSnap.docs.map((d) => d.id));
    for (const d of mealsSnap.docs) {
      const data = d.data();
      const oldMemberId = typeof data.memberId === 'string' ? data.memberId : '';
      const dateYMD = typeof data.date === 'string' ? data.date : '';
      const targetId = aliasMap.get(oldMemberId);
      if (!targetId || !isValidYMD(dateYMD)) continue;
      if (!isMonthOpen(getMessMonthKey(dateYMD, params.monthStartDay))) continue;

      const targetMember = memberById.get(targetId);
      if (!targetMember) continue;
      if (targetMember.joinDate && dateYMD < targetMember.joinDate) continue;
      if (targetMember.status === 'left' && (!targetMember.leaveDate || dateYMD > targetMember.leaveDate)) {
        continue;
      }

      const newDocId = `${dateYMD}_${targetId}`;
      if (!existingMealDocIds.has(newDocId)) {
        existingMealDocIds.add(newDocId);
        ops.push({
          kind: 'set',
          ref: doc(db, 'messes', params.messId, 'meals', newDocId),
          data: {
            date: dateYMD,
            memberId: targetId,
            breakfast: Boolean(data.breakfast),
            lunch: Boolean(data.lunch),
            dinner: Boolean(data.dinner),
            guests: data.guests ?? { breakfast: 0, lunch: 0, dinner: 0 },
            weightsUsed: data.weightsUsed ?? { breakfast: 0.5, lunch: 1, dinner: 1 },
            totalWeight: typeof data.totalWeight === 'number' ? data.totalWeight : 0,
            updatedBy: params.managerUid,
            updatedAt: serverTimestamp(),
          },
        });
      }
      ops.push({ kind: 'delete', ref: d.ref });
    }

    // 5. Mess dutySettings participantIds
    const remapUnique = (ids: string[]): { next: string[]; changed: boolean } => {
      let changed = false;
      const seen = new Set<string>();
      const next: string[] = [];
      for (const id of ids) {
        const mapped = resolveId(id);
        if (mapped !== id) changed = true;
        if (!seen.has(mapped)) {
          seen.add(mapped);
          next.push(mapped);
        }
      }
      return { next, changed };
    };
    const nextBazarIds = remapUnique(params.dutySettings.bazar.participantIds);
    const nextCleaningIds = remapUnique(params.dutySettings.cleaning.participantIds);
    if (nextBazarIds.changed || nextCleaningIds.changed) {
      ops.push({
        kind: 'update',
        ref: doc(db, 'messes', params.messId),
        data: {
          dutySettings: {
            bazar: {
              ...params.dutySettings.bazar,
              participantIds: nextBazarIds.next,
            },
            cleaning: {
              ...params.dutySettings.cleaning,
              participantIds: nextCleaningIds.next,
            },
          },
        },
      });
    }

    // 6. Duty overrides
    for (const d of dutyOverridesSnap.docs) {
      const data = d.data();
      const oldMemberId = typeof data.memberId === 'string' ? data.memberId : null;
      const nextMemberId = oldMemberId ? resolveId(oldMemberId) : null;
      const oldDoneBy = typeof data.doneBy === 'string' ? data.doneBy : null;
      const nextDoneBy = oldDoneBy ? resolveId(oldDoneBy) : null;
      const rawSkipped = Array.isArray(data.skippedMemberIds)
        ? data.skippedMemberIds.filter((v): v is string => typeof v === 'string')
        : [];
      const remappedSkipped = remapUnique(rawSkipped);

      if (
        nextMemberId !== oldMemberId ||
        nextDoneBy !== oldDoneBy ||
        remappedSkipped.changed
      ) {
        ops.push({
          kind: 'update',
          ref: d.ref,
          data: {
            memberId: nextMemberId,
            doneBy: nextDoneBy,
            skippedMemberIds: remappedSkipped.next,
            updatedBy: params.managerUid,
            updatedAt: serverTimestamp(),
          },
        });
      }
    }

    // 7. Advances & Exit Settlements (bind memberUid for claimed offline member access)
    for (const d of advancesSnap.docs) {
      const data = d.data();
      const oldMemberId = typeof data.memberId === 'string' ? data.memberId : '';
      const targetId = aliasMap.get(oldMemberId);
      if (!targetId) continue;
      const targetMember = memberById.get(targetId);
      if (!targetMember?.uid || data.memberUid === targetMember.uid) continue;
      ops.push({
        kind: 'update',
        ref: d.ref,
        data: {
          memberUid: targetMember.uid,
          updatedBy: params.managerUid,
          updatedAt: serverTimestamp(),
        },
      });
    }

    for (const d of exitSnap.docs) {
      const data = d.data();
      const oldMemberId = typeof data.memberId === 'string' ? data.memberId : '';
      const targetId = aliasMap.get(oldMemberId);
      if (!targetId) continue;
      const targetMember = memberById.get(targetId);
      if (!targetMember?.uid || data.memberUid === targetMember.uid) continue;
      ops.push({
        kind: 'update',
        ref: d.ref,
        data: {
          memberUid: targetMember.uid,
          updatedAt: serverTimestamp(),
        },
      });
    }

    if (ops.length === 0) return false;

    const CHUNK = 400;
    for (let i = 0; i < ops.length; i += CHUNK) {
      const slice = ops.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const op of slice) {
        if (op.kind === 'update') batch.update(op.ref, op.data);
        else if (op.kind === 'set') batch.set(op.ref, op.data);
        else batch.delete(op.ref);
      }
      await batch.commit();
    }
    return true;
  } catch {
    return false;
  }
}

const lastActivityTouchedByMess = new Map<string, number>();
const MESS_ACTIVITY_THROTTLE_MS = 5 * 60 * 1000;

/**
 * Best-effort throttled heartbeat updating messes/{messId}.lastActivityAt
 * (and managerLastActiveAt when the active manager is online).
 */
export async function touchMessLastActivity(
  messId: string,
  isActiveManager = false
): Promise<void> {
  if (!messId) return;
  const now = Date.now();
  const key = isActiveManager ? `${messId}:mgr` : messId;
  const prev = lastActivityTouchedByMess.get(key) ?? 0;
  if (now - prev < MESS_ACTIVITY_THROTTLE_MS) return;
  lastActivityTouchedByMess.set(key, now);
  try {
    const payload: Record<string, unknown> = {
      lastActivityAt: serverTimestamp(),
    };
    if (isActiveManager) {
      payload.managerLastActiveAt = serverTimestamp();
    }
    await updateDoc(doc(db, 'messes', messId), payload);
  } catch {
    // non-critical heartbeat (e.g., if mess is deactivated or user left)
  }
}

export async function updateMessChatSettings(params: {
  messId: string;
  chatEnabled: boolean;
  chatManagerOnly: boolean;
}): Promise<void> {
  const path = `messes/${params.messId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId), {
      chatEnabled: params.chatEnabled,
      chatManagerOnly: params.chatManagerOnly,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateMessPollSettings(params: {
  messId: string;
  pollMemberCreate: boolean;
}): Promise<void> {
  const path = `messes/${params.messId}`;
  const messRef = doc(db, 'messes', params.messId);
  try {
    await withTimeout(
      updateDoc(messRef, {
        pollMemberCreate: params.pollMemberCreate,
      }),
      12000,
      'update-poll-settings'
    );
  } catch (error) {
    if (isMessTimeoutError(error)) {
      try {
        const snap = await withTimeout(
          getDocFromServer(messRef),
          5000,
          'verify-poll-settings'
        );
        if (snap.exists() && snap.data()?.pollMemberCreate === params.pollMemberCreate) {
          return;
        }
      } catch {
        // fall through
      }
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function assignMessHelper(params: {
  messId: string;
  member: MessMember;
  managerUid: string;
}): Promise<void> {
  if (params.member.isOffline || !params.member.uid) {
    throw new Error('অফলাইন সদস্যকে সহ-ম্যানেজার করা যাবে না।');
  }
  if (params.member.status !== 'active' || params.member.role === 'manager') {
    throw new Error('কেবল সক্রিয় অ্যাপ সদস্যকে সহ-ম্যানেজার করা যাবে।');
  }
  const path = `messes/${params.messId}/members/${params.member.id}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'members', params.member.id), {
      isHelper: true,
      helperAssignedBy: params.managerUid,
      helperAssignedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (params.member.uid) {
      void syncActivePeriodRole({
        userId: params.member.uid,
        messId: params.messId,
        role: 'co-manager',
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeMessHelper(params: {
  messId: string;
  memberId: string;
}): Promise<void> {
  const path = `messes/${params.messId}/members/${params.memberId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'members', params.memberId), {
      isHelper: false,
      helperAssignedBy: null,
      helperAssignedAt: null,
      updatedAt: serverTimestamp(),
    });
    void syncActivePeriodRole({
      userId: params.memberId,
      messId: params.messId,
      role: 'member',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}



