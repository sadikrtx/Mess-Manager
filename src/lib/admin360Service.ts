import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
import { maskPhoneForDisplay, normalizeAdminEmail } from './adminConfig';
import {
  appendPlatformAudit,
  type AdminMessSummary,
  type AdminUserSummary,
} from './adminService';
import {
  evaluateMessVerificationCriteria,
  type MessVerificationChecklist,
} from './adminEngine';
import { normalizeBazarEntryDoc } from './bazarService';
import {
  addDaysYMD,
  getMessMonthRange,
  getMessMonthRangeFromKey,
  getTodayDhakaYMD,
  isValidYMD,
  timestampToDhakaYMD,
} from './dateUtils';
import {
  normalizeDepositDoc,
  normalizeDepositRequestDoc,
  normalizeFixedCostDoc,
} from './financeService';
import { computeHisab, type HisabComputationResult } from './hisabEngine';
import { normalizeMealSettings } from './mealEngine';
import { normalizeMealEntryDoc } from './mealService';
import { dedupePastMesses } from './pastMessDedupe';
import {
  resolveEffectivePeriodRole,
  type MembershipPeriodRecord,
  type MembershipPeriodRole,
} from './membershipPeriodEngine';
import type { MessMember, MessRoom, MessWithRole } from './messService';
import { normalizeMonthRecordDoc } from './monthCloseService';
import type { MonthRecord } from './monthCloseEngine';
import { normalizePollDoc } from './pollService';
import type { Poll } from './pollEngine';
import {
  normalizeFineDoc,
  normalizeLeaveDoc,
  normalizeMealPlanDoc,
} from './planLeaveFineService';
import type { PlanLeaveContext } from './planLeaveFineEngine';
import { normalizeExitSettlementDoc } from './exitSettlementService';
import { fetchMyPerformanceReport } from './performanceReportService';
import type {
  PublicPerformanceBadge,
  UserPerformanceMetrics,
} from './performanceReportEngine';
import type { BazarEntry } from './bazarEngine';
import type { MealEntry } from './mealEngine';
import type { FcmTokenRecord } from './i18n';

function tsToMs(val: unknown): number | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof (val as { toMillis?: unknown }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  if (typeof val === 'string') {
    const p = Date.parse(val);
    return Number.isFinite(p) ? p : null;
  }
  return null;
}

function mapMemberReadOnly(
  id: string,
  raw: Record<string, unknown>
): MessMember {
  const joinedTs = raw.joinedAt as Timestamp | undefined;
  const createdTs = raw.createdAt as Timestamp | undefined;
  return {
    id,
    uid: typeof raw.uid === 'string' ? raw.uid : null,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : 'সদস্য',
    mobile: '', // Privacy: always stripped in admin / view-as
    photoURL: typeof raw.photoURL === 'string' ? raw.photoURL : undefined,
    role: raw.role === 'manager' ? 'manager' : 'member',
    status: raw.status === 'left' ? 'left' : 'active',
    isOffline: raw.isOffline === true || raw.uid == null,
    isHelper: raw.isHelper === true,
    roomId: typeof raw.roomId === 'string' ? raw.roomId : null,
    bed: typeof raw.bed === 'string' ? raw.bed : '',
    joinDate:
      typeof raw.joinDate === 'string' && isValidYMD(raw.joinDate)
        ? raw.joinDate
        : timestampToDhakaYMD(joinedTs ?? createdTs),
    leaveDate:
      typeof raw.leaveDate === 'string' && isValidYMD(raw.leaveDate)
        ? raw.leaveDate
        : null,
    joinedAt: joinedTs,
    appJoinedAt: (raw.appJoinedAt as Timestamp | null | undefined) ?? null,
    createdAt: createdTs,
    updatedAt: raw.updatedAt as Timestamp | undefined,
    activeClaimCode: null,
  };
}

// ============================================================================
// User 360
// ============================================================================

export interface UserLoginLogItem {
  id: string;
  atMs: number | null;
  device: string;
  browser: string;
  platform: string;
}

export interface UserMessHistoryItem {
  key: string;
  messId: string;
  messName: string;
  area: string;
  role: MembershipPeriodRole;
  joinDate: string;
  leaveDate: string | null;
  status: 'active' | 'left';
  staysCount: number;
  settlementOutcome: 'settled' | 'dibe' | 'pabe' | 'unknown' | 'active';
  settlementAmount: number | null;
}

export interface UserActivitySummary {
  seatPosts: Array<{
    id: string;
    title: string;
    area: string;
    status: string;
    seatsRemaining: number;
    createdAtMs: number | null;
  }>;
  feedPosts: Array<{
    id: string;
    title: string;
    area: string;
    status: string;
    createdAtMs: number | null;
  }>;
  feedComments: Array<{
    id: string;
    text: string;
    hidden: boolean;
    deleted: boolean;
    createdAtMs: number | null;
  }>;
  enquiriesSent: Array<{
    id: string;
    messName: string;
    postArea: string;
    status: string;
    createdAtMs: number | null;
  }>;
  reportsFiled: Array<{
    id: string;
    targetType: string;
    reason: string;
    status: string;
    createdAtMs: number | null;
  }>;
}

export interface User360Data {
  performanceReport: UserPerformanceMetrics | null;
  publicBadge: PublicPerformanceBadge | null;
  messHistory: UserMessHistoryItem[];
  activeMess: {
    messId: string;
    messName: string;
    role: 'manager' | 'member';
  } | null;
  activity: UserActivitySummary;
  loginLogs: UserLoginLogItem[];
  fcmDevices: FcmTokenRecord[];
}

export async function fetchUser360Data(
  user: AdminUserSummary,
  messesById: Map<string, AdminMessSummary>
): Promise<User360Data> {
  const uid = user.uid;

  const [
    userSnap,
    perfReport,
    badgeSnap,
    periodsSnap,
    membershipsSnap,
    loginLogsSnap,
    seatPostsSnap,
    feedPostsSnap,
    feedCommentsSnap,
    enquiriesSnap,
    reportsSnap,
  ] = await Promise.all([
    getDoc(doc(db, 'users', uid)).catch(() => null),
    fetchMyPerformanceReport(uid).catch(() => null),
    getDoc(doc(db, 'performanceBadges', uid)).catch(() => null),
    getDocs(query(collection(db, 'users', uid, 'membershipPeriods'), limit(60))).catch(
      () => null
    ),
    getDocs(query(collection(db, 'users', uid, 'memberships'), limit(60))).catch(
      () => null
    ),
    getDocs(query(collection(db, 'users', uid, 'loginLogs'), limit(40))).catch(
      () => null
    ),
    getDocs(
      query(collection(db, 'toLetPosts'), where('ownerUid', '==', uid), limit(30))
    ).catch(() => null),
    getDocs(
      query(collection(db, 'feedPosts'), where('authorUid', '==', uid), limit(30))
    ).catch(() => null),
    getDocs(
      query(collection(db, 'feedComments'), where('authorUid', '==', uid), limit(30))
    ).catch(() => null),
    getDocs(
      query(
        collection(db, 'toLetEnquiries'),
        where('enquirerUid', '==', uid),
        limit(30)
      )
    ).catch(() => null),
    getDocs(
      query(collection(db, 'toLetReports'), where('reporterUid', '==', uid), limit(30))
    ).catch(() => null),
  ]);

  // Registered push devices (separate from login logs)
  const rawUser = userSnap?.exists()
    ? (userSnap.data() as Record<string, unknown>)
    : {};
  const rawTokens = Array.isArray(rawUser.fcmTokens) ? rawUser.fcmTokens : [];
  const fcmDevices: FcmTokenRecord[] = rawTokens
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
    .map((t) => {
      const updatedMs =
        typeof t.updatedAt === 'number' && Number.isFinite(t.updatedAt)
          ? t.updatedAt
          : tsToMs(t.updatedAt) ?? 0;
      const device =
        typeof t.device === 'string' && t.device.trim()
          ? t.device
          : typeof t.platform === 'string' && t.platform.trim()
            ? t.platform
            : 'web';
      return {
        token: String(t.token ?? ''),
        device,
        updatedAt: updatedMs,
      };
    })
    .filter((t) => Boolean(t.token));

  // Public badge
  let publicBadge: PublicPerformanceBadge | null = null;
  if (badgeSnap?.exists()) {
    const bd = badgeSnap.data() as Record<string, unknown>;
    publicBadge = {
      userId: uid,
      userName: typeof bd.userName === 'string' ? bd.userName : undefined,
      badgeKey:
        bd.badgeKey === 'trusted_member' ||
        bd.badgeKey === 'verified_history' ||
        bd.badgeKey === 'active_member' ||
        bd.badgeKey === 'record_available'
          ? bd.badgeKey
          : 'new_user',
      isNewUser: bd.isNewUser === true,
      managerReferenceCount:
        typeof bd.managerReferenceCount === 'number' ? bd.managerReferenceCount : 0,
      monthsStayed: typeof bd.monthsStayed === 'number' ? bd.monthsStayed : undefined,
      depositOnTimePct:
        typeof bd.depositOnTimePct === 'number' ? bd.depositOnTimePct : null,
      bazarEntriesCount:
        typeof bd.bazarEntriesCount === 'number' ? bd.bazarEntriesCount : undefined,
      dutyReliabilityPct:
        typeof bd.dutyReliabilityPct === 'number' ? bd.dutyReliabilityPct : null,
      hasManagerRecord: bd.hasManagerRecord === true,
      verified: bd.verified === true,
      updatedAtMs: tsToMs(bd.updatedAt) ?? 0,
    };
  }

  // Parse membershipPeriods & memberships
  const periods: MembershipPeriodRecord[] = [];
  if (periodsSnap) {
    for (const d of periodsSnap.docs) {
      const r = d.data() as Record<string, unknown>;
      const messId = String(r.messId ?? '');
      if (!messId) continue;
      periods.push({
        id: d.id,
        userId: uid,
        messId,
        messName:
          typeof r.messName === 'string' && r.messName.trim()
            ? r.messName
            : messesById.get(messId)?.name ?? 'মেস',
        area:
          typeof r.area === 'string' && r.area.trim()
            ? r.area
            : messesById.get(messId)?.area ?? '',
        role:
          r.role === 'manager' || r.role === 'co-manager'
            ? r.role
            : 'member',
        joinDate: typeof r.joinDate === 'string' ? r.joinDate : '',
        leaveDate: typeof r.leaveDate === 'string' ? r.leaveDate : null,
        status: r.status === 'left' ? 'left' : 'active',
        createdAtMs: tsToMs(r.createdAt) ?? 0,
        updatedAtMs: tsToMs(r.updatedAt) ?? 0,
      });
    }
  }

  const archivedMesses: MessWithRole[] = [];
  let activeMess: User360Data['activeMess'] = null;
  const activeHistoryRows: UserMessHistoryItem[] = [];

  if (membershipsSnap) {
    for (const d of membershipsSnap.docs) {
      const r = d.data() as Record<string, unknown>;
      const messId = d.id;
      const summary = messesById.get(messId);
      const messName = summary?.name ?? 'মেস';
      const area = summary?.area ?? '';
      const role = r.role === 'manager' ? 'manager' : 'member';
      const status = r.status === 'left' ? 'left' : 'active';
      const joinDate =
        typeof r.joinDate === 'string' && r.joinDate
          ? r.joinDate
          : timestampToDhakaYMD(r.joinedAt as Timestamp | undefined);
      const leaveDate = typeof r.leaveDate === 'string' ? r.leaveDate : null;

      if (status === 'active') {
        if (!activeMess || messId === user.activeMessId) {
          activeMess = { messId, messName, role };
        }
        activeHistoryRows.push({
          key: `active:${messId}`,
          messId,
          messName,
          area,
          role: resolveEffectivePeriodRole(role, false),
          joinDate,
          leaveDate: null,
          status: 'active',
          staysCount: 1,
          settlementOutcome: 'active',
          settlementAmount: null,
        });
      } else {
        archivedMesses.push({
          id: messId,
          name: messName,
          area,
          monthStartDay: summary?.monthStartDay ?? 1,
          createdBy: summary?.createdBy ?? '',
          inviteCode: '',
          inviteEnabled: false,
          memberCount: summary?.memberCount ?? 0,
          mealSettings: normalizeMealSettings(summary?.mealSettings),
          bazarSettings: summary?.bazarSettings as MessWithRole['bazarSettings'],
          dutySettings: summary?.dutySettings as MessWithRole['dutySettings'],
          myRole: role,
          myStatus: 'left',
          myJoinDate: joinDate,
          myLeaveDate: leaveDate,
          myIsHelper: false,
        });
      }
    }
  }

  // Deduplicate past messes so duplicate stay docs never show "2 stays"
  const dedupedPast = dedupePastMesses({
    membershipPeriods: periods,
    archivedMesses,
    excludeMessId: activeMess?.messId ?? null,
    fallbackName: 'পুরনো মেস',
  });

  // Lookup real confirmed exit settlements for past messes
  const settlementByMessId = new Map<
    string,
    { outcome: 'settled' | 'dibe' | 'pabe'; amount: number }
  >();
  await Promise.all(
    dedupedPast.slice(0, 15).map(async (pm) => {
      try {
        const snap = await getDocs(
          query(
            collection(db, 'messes', pm.messId, 'exitSettlements'),
            where('memberUid', '==', uid),
            limit(5)
          )
        );
        const confirmed = snap.docs
          .map((d) =>
            normalizeExitSettlementDoc(
              d.id,
              pm.messId,
              d.data() as Record<string, unknown>
            )
          )
          .filter((s) => s !== null && s.status === 'confirmed')
          .sort((a, b) => (b!.confirmedAtMs ?? 0) - (a!.confirmedAtMs ?? 0))[0];
        if (confirmed) {
          const amt = Math.round(confirmed.finalNetAmount);
          const outcome = amt > 0 ? 'pabe' : amt < 0 ? 'dibe' : 'settled';
          settlementByMessId.set(pm.messId, { outcome, amount: Math.abs(amt) });
        }
      } catch {
        // Leave outcome unknown if unreadable
      }
    })
  );

  const pastHistoryRows: UserMessHistoryItem[] = dedupedPast.map((pm) => {
    const settlement = settlementByMessId.get(pm.messId);
    const summary = messesById.get(pm.messId);
    return {
      key: `past:${pm.messId}:${pm.periodId ?? pm.leaveDate ?? pm.joinDate}`,
      messId: pm.messId,
      messName: pm.messName,
      area: summary?.area ?? '',
      role: pm.role,
      joinDate: pm.joinDate,
      leaveDate: pm.leaveDate || null,
      status: 'left',
      staysCount: pm.count,
      settlementOutcome: settlement ? settlement.outcome : 'unknown',
      settlementAmount: settlement ? settlement.amount : null,
    };
  });

  const messHistory = [...activeHistoryRows, ...pastHistoryRows];

  // Login logs (real entries only, sorted newest first)
  const loginLogs: UserLoginLogItem[] = loginLogsSnap
    ? loginLogsSnap.docs
        .map((d) => {
          const r = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            atMs: tsToMs(r.at),
            device: typeof r.device === 'string' ? r.device : 'Unknown device',
            browser: typeof r.browser === 'string' ? r.browser : 'Unknown',
            platform: typeof r.platform === 'string' ? r.platform : '',
          };
        })
        .sort((a, b) => (b.atMs ?? 0) - (a.atMs ?? 0))
    : [];

  const activity: UserActivitySummary = {
    seatPosts: seatPostsSnap
      ? seatPostsSnap.docs
          .map((d) => {
            const r = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              title: typeof r.title === 'string' ? r.title : 'সিট পোস্ট',
              area: typeof r.area === 'string' ? r.area : '',
              status: typeof r.status === 'string' ? r.status : 'draft',
              seatsRemaining:
                typeof r.seatsRemaining === 'number' ? r.seatsRemaining : 0,
              createdAtMs: tsToMs(r.createdAt),
            };
          })
          .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0))
      : [],
    feedPosts: feedPostsSnap
      ? feedPostsSnap.docs
          .map((d) => {
            const r = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              title: typeof r.title === 'string' ? r.title : 'ফিড পোস্ট',
              area: typeof r.area === 'string' ? r.area : '',
              status: typeof r.status === 'string' ? r.status : 'active',
              createdAtMs: tsToMs(r.createdAt),
            };
          })
          .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0))
      : [],
    feedComments: feedCommentsSnap
      ? feedCommentsSnap.docs
          .map((d) => {
            const r = d.data() as Record<string, unknown>;
            const txt =
              typeof r.text === 'string'
                ? r.text
                : typeof r.body === 'string'
                  ? r.body
                  : '';
            return {
              id: d.id,
              text: txt,
              hidden: r.hidden === true,
              deleted: r.deleted === true,
              createdAtMs: tsToMs(r.createdAt),
            };
          })
          .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0))
      : [],
    enquiriesSent: enquiriesSnap
      ? enquiriesSnap.docs
          .map((d) => {
            const r = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              messName: typeof r.messName === 'string' ? r.messName : 'মেস',
              postArea: typeof r.postArea === 'string' ? r.postArea : '',
              status: typeof r.status === 'string' ? r.status : 'pending',
              createdAtMs: tsToMs(r.createdAt),
            };
          })
          .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0))
      : [],
    reportsFiled: reportsSnap
      ? reportsSnap.docs
          .map((d) => {
            const r = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              targetType: typeof r.targetType === 'string' ? r.targetType : 'post',
              reason: typeof r.reason === 'string' ? r.reason : '',
              status: typeof r.status === 'string' ? r.status : 'open',
              createdAtMs: tsToMs(r.createdAt),
            };
          })
          .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0))
      : [],
  };

  return {
    performanceReport: perfReport,
    publicBadge,
    messHistory,
    activeMess,
    activity,
    loginLogs,
    fcmDevices,
  };
}

// ============================================================================
// Mess 360 (with real read-only computeHisab)
// ============================================================================

export interface Mess360ComplaintItem {
  id: string;
  title: string;
  category: string;
  status: string;
  createdByName: string;
  isAnonymous: boolean;
  createdAtMs: number | null;
}

export interface Mess360HisabHealth {
  monthKey: string;
  monthLabel: string;
  mealRate: number | null;
  totalBazar: number;
  totalMeals: number;
  fundBalance: number;
  monthDeposits: number;
  monthFixedCostsTotal: number;
  openDuesTotal: number; // totalDibe
  totalPabe: number;
  closedMonthsTotal: number;
  monthsClosedOnTime: number;
  result: HisabComputationResult;
}

export interface Mess360Data {
  mess: AdminMessSummary;
  manager: {
    uid: string | null;
    name: string;
    email: string;
  };
  members: MessMember[];
  activeOnlineCount: number;
  activeOfflineCount: number;
  activeTotalCount: number;
  leftCount: number;
  totalMemberDocsCount: number;
  rooms: MessRoom[];
  vacantSeats: number;
  seatPosts: Array<{
    id: string;
    title: string;
    area: string;
    status: string;
    seatsRemaining: number;
    monthlyRent: number;
    createdAtMs: number | null;
  }>;
  enquiriesCount: number | null;
  complaints: Mess360ComplaintItem[];
  reportsCount: number;
  verificationChecklist: MessVerificationChecklist;
  hisabHealth: Mess360HisabHealth | null;
  hisabError: boolean;
  recentMealCount: number;
  recentBazarCount: number;
}

export async function fetchMess360Data(
  messInput: AdminMessSummary,
  usersById: Map<string, AdminUserSummary>
): Promise<Mess360Data> {
  const messId = messInput.id;
  const todayYMD = getTodayDhakaYMD();

  const [
    messDocSnap,
    membersSnap,
    roomsSnap,
    mealsSnap,
    mealPlansSnap,
    leavesSnap,
    finesSnap,
    bazarSnap,
    depositsSnap,
    depositReqsSnap,
    fixedCostsSnap,
    monthsSnap,
    postsSnap,
    statsSnap,
    complaintsSnap,
    reportsSnap,
  ] = await Promise.all([
    getDoc(doc(db, 'messes', messId)).catch(() => null),
    getDocs(collection(db, 'messes', messId, 'members')),
    getDocs(collection(db, 'messes', messId, 'rooms')).catch(() => null),
    getDocs(query(collection(db, 'messes', messId, 'meals'), limit(1500))).catch(
      () => null
    ),
    getDocs(query(collection(db, 'messes', messId, 'mealPlans'), limit(300))).catch(
      () => null
    ),
    getDocs(query(collection(db, 'messes', messId, 'leaves'), limit(300))).catch(
      () => null
    ),
    getDocs(query(collection(db, 'messes', messId, 'fines'), limit(300))).catch(
      () => null
    ),
    getDocs(query(collection(db, 'messes', messId, 'bazar'), limit(800))).catch(
      () => null
    ),
    getDocs(query(collection(db, 'messes', messId, 'deposits'), limit(800))).catch(
      () => null
    ),
    getDocs(
      query(collection(db, 'messes', messId, 'depositRequests'), limit(300))
    ).catch(() => null),
    getDocs(query(collection(db, 'messes', messId, 'fixedCosts'), limit(400))).catch(
      () => null
    ),
    getDocs(query(collection(db, 'messes', messId, 'months'), limit(60))).catch(
      () => null
    ),
    getDocs(
      query(collection(db, 'toLetPosts'), where('messId', '==', messId), limit(40))
    ).catch(() => null),
    getDocs(
      query(collection(db, 'messes', messId, 'toLetStats'), limit(40))
    ).catch(() => null),
    getDocs(
      query(collection(db, 'messes', messId, 'complaints'), limit(40))
    ).catch(() => null),
    getDocs(
      query(collection(db, 'toLetReports'), where('messId', '==', messId), limit(40))
    ).catch(() => null),
  ]);

  const rawMess = messDocSnap?.exists()
    ? (messDocSnap.data() as Record<string, unknown>)
    : {};
  const mealSettings = normalizeMealSettings(
    rawMess.mealSettings ?? messInput.mealSettings
  );
  const monthStartDay =
    typeof rawMess.monthStartDay === 'number' &&
    rawMess.monthStartDay >= 1 &&
    rawMess.monthStartDay <= 28
      ? rawMess.monthStartDay
      : messInput.monthStartDay;
  const leaveFixedCost =
    rawMess.leaveFixedCost === 'prorata' ? 'prorata' : 'count';

  const members = membersSnap.docs
    .map((d) => mapMemberReadOnly(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => {
      const rank = (m: typeof a) => {
        if (m.status === 'active' && m.role === 'manager') return 0;
        if (m.status === 'active' && !(m.isOffline || !m.uid)) return 1;
        if (m.status === 'active') return 2;
        return 3;
      };
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    });

  let activeOnlineCount = 0;
  let activeOfflineCount = 0;
  let leftCount = 0;
  for (const m of members) {
    if (m.status === 'left') {
      leftCount += 1;
    } else if (m.isOffline || !m.uid) {
      activeOfflineCount += 1;
    } else {
      activeOnlineCount += 1;
    }
  }
  const activeTotalCount = activeOnlineCount + activeOfflineCount;
  const totalMemberDocsCount = members.length;

  const managerMember = members.find(
    (m) => m.role === 'manager' && m.status === 'active'
  );
  const managerUser = managerMember?.uid
    ? usersById.get(managerMember.uid)
    : undefined;

  const rooms: MessRoom[] = roomsSnap
    ? roomsSnap.docs.map((d) => {
        const r = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          name: typeof r.name === 'string' ? r.name : 'রুম',
          bedCount: typeof r.bedCount === 'number' ? r.bedCount : 1,
          createdAt: r.createdAt as Timestamp | undefined,
          updatedAt: r.updatedAt as Timestamp | undefined,
        };
      })
    : [];

  // Seat posts & vacant seats
  const seatPosts = postsSnap
    ? postsSnap.docs
        .map((d) => {
          const r = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            title: typeof r.title === 'string' ? r.title : 'সিট পোস্ট',
            area: typeof r.area === 'string' ? r.area : '',
            status: typeof r.status === 'string' ? r.status : 'draft',
            seatsRemaining:
              typeof r.seatsRemaining === 'number'
                ? Math.max(0, Math.floor(r.seatsRemaining))
                : 0,
            monthlyRent:
              typeof r.monthlyRent === 'number' ? r.monthlyRent : 0,
            createdAtMs: tsToMs(r.createdAt),
            expiresAtMs: tsToMs(r.expiresAt) ?? 0,
          };
        })
        .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0))
    : [];

  const nowMs = Date.now();
  const vacantSeats = seatPosts.reduce((sum, p) => {
    if (
      p.status === 'published' &&
      p.seatsRemaining >= 1 &&
      (p.expiresAtMs === 0 || p.expiresAtMs > nowMs)
    ) {
      return sum + p.seatsRemaining;
    }
    return sum;
  }, 0);

  // Enquiries aggregate
  let enquiriesCount: number | null = null;
  if (statsSnap) {
    enquiriesCount = 0;
    for (const d of statsSnap.docs) {
      const r = d.data() as Record<string, unknown>;
      if (typeof r.enquiries === 'number' && Number.isFinite(r.enquiries)) {
        enquiriesCount += r.enquiries;
      }
    }
  }

  // Complaints
  const complaints: Mess360ComplaintItem[] = complaintsSnap
    ? complaintsSnap.docs
        .map((d) => {
          const r = d.data() as Record<string, unknown>;
          const isAnonymous = r.isAnonymous === true || r.anonymous === true;
          return {
            id: d.id,
            title:
              typeof r.title === 'string'
                ? r.title
                : typeof r.subject === 'string'
                  ? r.subject
                  : 'অভিযোগ',
            category: typeof r.category === 'string' ? r.category : 'general',
            status: typeof r.status === 'string' ? r.status : 'open',
            createdByName: isAnonymous
              ? 'বেনামী সদস্য'
              : typeof r.createdByName === 'string'
                ? r.createdByName
                : 'সদস্য',
            isAnonymous,
            createdAtMs: tsToMs(r.createdAt),
          };
        })
        .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0))
    : [];

  // Normalize ledger docs for real computeHisab()
  let hisabHealth: Mess360HisabHealth | null = null;
  let hisabError = false;
  let recentMealCount = 0;
  let recentBazarCount = 0;

  const hasMealsActivity = Boolean(mealsSnap && !mealsSnap.empty);
  const hasBazarActivity = Boolean(bazarSnap && !bazarSnap.empty);

  try {
    const monthRange = getMessMonthRange(todayYMD, monthStartDay);
    const mealEntriesByKey = new Map<string, MealEntry>();
    if (mealsSnap) {
      for (const d of mealsSnap.docs) {
        const entry = normalizeMealEntryDoc(
          d.id,
          d.data() as Record<string, unknown>,
          mealSettings
        );
        if (!entry) continue;
        mealEntriesByKey.set(`${entry.date}_${entry.memberId}`, entry);
        if (entry.date >= monthRange.startDate && entry.date <= monthRange.endDate) {
          recentMealCount += 1;
        }
      }
    }

    const bazarUpToMonth = bazarSnap
      ? bazarSnap.docs
          .map((d) =>
            normalizeBazarEntryDoc(d.id, d.data() as Record<string, unknown>)
          )
          .filter((b) => b.date <= monthRange.endDate)
      : [];
    recentBazarCount = bazarUpToMonth.filter(
      (b) => b.date >= monthRange.startDate && b.date <= monthRange.endDate && b.status === 'approved'
    ).length;

    const depositsUpToMonth = depositsSnap
      ? depositsSnap.docs
          .map((d) =>
            normalizeDepositDoc(d.id, d.data() as Record<string, unknown>)
          )
          .filter((dep) => dep.date <= monthRange.endDate)
      : [];

    const depositRequests = depositReqsSnap
      ? depositReqsSnap.docs.map((d) =>
          normalizeDepositRequestDoc(d.id, d.data() as Record<string, unknown>)
        )
      : [];

    const fixedCostsUpToMonth = fixedCostsSnap
      ? fixedCostsSnap.docs
          .map((d) =>
            normalizeFixedCostDoc(d.id, d.data() as Record<string, unknown>)
          )
          .filter((fc) => fc.monthKey <= monthRange.monthKey)
      : [];

    const monthsByKey = new Map<string, MonthRecord>();
    let closedMonthsTotal = 0;
    let monthsClosedOnTime = 0;
    if (monthsSnap) {
      for (const d of monthsSnap.docs) {
        const rec = normalizeMonthRecordDoc(
          d.id,
          d.data() as Record<string, unknown>
        );
        monthsByKey.set(rec.monthKey, rec);
        if (rec.status === 'closed') {
          closedMonthsTotal += 1;
          const closedMs = tsToMs(rec.closedAt);
          if (closedMs && rec.monthKey) {
            const range = getMessMonthRangeFromKey(rec.monthKey, monthStartDay);
            const deadlineYMD = addDaysYMD(range.endDate, 10);
            const closedYMD = timestampToDhakaYMD(Timestamp.fromMillis(closedMs));
            if (closedYMD <= deadlineYMD) {
              monthsClosedOnTime += 1;
            }
          }
        }
      }
    }

    const planLeave: PlanLeaveContext = {
      messId,
      ready: true,
      plans: mealPlansSnap
        ? mealPlansSnap.docs
            .map((d) =>
              normalizeMealPlanDoc(
                d.id,
                messId,
                d.data() as Record<string, unknown>
              )
            )
            .filter((p): p is NonNullable<typeof p> => p !== null)
        : [],
      leaves: leavesSnap
        ? leavesSnap.docs
            .map((d) =>
              normalizeLeaveDoc(d.id, messId, d.data() as Record<string, unknown>)
            )
            .filter((l): l is NonNullable<typeof l> => l !== null)
        : [],
      fines: finesSnap
        ? finesSnap.docs
            .map((d) =>
              normalizeFineDoc(d.id, messId, d.data() as Record<string, unknown>)
            )
            .filter((f): f is NonNullable<typeof f> => f !== null)
        : [],
      leaveFixedCost,
    };

    const result = computeHisab({
      members,
      monthRange,
      mealSettings,
      mealEntriesByKey,
      bazarUpToMonth,
      depositsUpToMonth,
      fixedCostsUpToMonth,
      depositRequests,
      monthsByKey,
      planLeave,
    });

    hisabHealth = {
      monthKey: monthRange.monthKey,
      monthLabel: monthRange.label,
      mealRate: result.mealRate,
      totalBazar: result.totalBazar,
      totalMeals: result.totalMeals,
      fundBalance: result.fundBalance,
      monthDeposits: result.monthDeposits,
      monthFixedCostsTotal: result.monthFixedCostsTotal,
      openDuesTotal: result.totalDibe,
      totalPabe: result.totalPabe,
      closedMonthsTotal,
      monthsClosedOnTime,
      result,
    };
  } catch (err) {
    console.error('Mess360 computeHisab failed:', err);
    hisabError = true;
  }

  const verified = rawMess.verified === true;
  const verifiedReason =
    typeof rawMess.verifiedReason === 'string'
      ? rawMess.verifiedReason
      : messInput.verifiedReason;

  const verificationChecklist = evaluateMessVerificationCriteria({
    deactivated: rawMess.deactivated === true || messInput.deactivated,
    closed: rawMess.closed === true || messInput.closed,
    memberCount: activeTotalCount,
    createdAtMs: messInput.createdAtMs,
    hasMealsActivity,
    hasBazarActivity,
  });

  return {
    mess: {
      ...messInput,
      verified,
      verifiedReason,
      memberCount: totalMemberDocsCount,
      vacantSeats,
      managerName: managerMember?.name ?? messInput.managerName,
      managerEmail: managerUser?.email ?? messInput.managerEmail,
    },
    manager: {
      uid: managerMember?.uid ?? null,
      name: managerMember?.name ?? messInput.managerName,
      email: managerUser?.email ?? messInput.managerEmail,
    },
    members,
    activeOnlineCount,
    activeOfflineCount,
    activeTotalCount,
    leftCount,
    totalMemberDocsCount,
    rooms,
    vacantSeats,
    seatPosts: seatPosts.map(({ expiresAtMs: _e, ...rest }) => rest),
    enquiriesCount,
    complaints,
    reportsCount: reportsSnap ? reportsSnap.size : 0,
    verificationChecklist,
    hisabHealth,
    hisabError,
    recentMealCount,
    recentBazarCount,
  };
}

// ============================================================================
// Audited Sensitive Reveals + Direct User Notice
// ============================================================================

export async function recordAdminContactReveal(params: {
  actorEmail: string;
  targetUid: string;
  targetName: string;
  field: 'email' | 'phone';
  reason?: string;
}): Promise<void> {
  await appendPlatformAudit({
    actorEmail: normalizeAdminEmail(params.actorEmail),
    action: params.field === 'email' ? 'email_reveal' : 'phone_reveal',
    targetType: 'user',
    targetId: params.targetUid,
    reason: params.reason?.trim() || 'Support verification',
    details: `${params.targetName} (${params.field} revealed)`,
  });
}

export async function sendAdminDirectUserNotice(params: {
  actorUid: string;
  actorEmail: string;
  targetUid: string;
  targetName: string;
  targetMessId?: string | null;
  title: string;
  body: string;
}): Promise<void> {
  const cleanTitle = params.title.trim().slice(0, 160);
  const cleanBody = params.body.trim().slice(0, 400);
  if (cleanTitle.length < 2) {
    throw new Error('শিরোনাম লিখুন।');
  }
  if (cleanBody.length < 3) {
    throw new Error('বার্তা লিখুন।');
  }
  if (params.targetUid === params.actorUid) {
    throw new Error('নিজের অ্যাকাউন্টে ডিরেক্ট ব্রডকাস্ট পাঠানো যায় না।');
  }

  const notifRef = doc(collection(db, 'notifications'));
  await setDoc(notifRef, {
    userId: params.targetUid,
    messId: params.targetMessId ?? null,
    type: 'notice',
    category: 'notice',
    titleKey: 'admin_direct_notice',
    title: cleanTitle,
    body: cleanBody,
    link: {
      tab: 'home',
      route: '/app',
      entryId: null,
      messId: params.targetMessId ?? null,
    },
    read: false,
    actorId: params.actorUid,
    createdAt: serverTimestamp(),
  });

  await appendPlatformAudit({
    actorEmail: normalizeAdminEmail(params.actorEmail),
    action: 'broadcast_send',
    targetType: 'user',
    targetId: params.targetUid,
    reason: cleanTitle,
    details: `${params.targetName} — ${cleanBody.slice(0, 120)}`,
  });
}

// ============================================================================
// Read-Only View-As Support Mode (server-enforced write lock)
// ============================================================================

export async function startViewAsSession(params: {
  actorUid: string;
  actorEmail: string;
  messId: string;
  messName: string;
  role: 'member' | 'manager';
  targetUid?: string | null;
  targetName?: string | null;
}): Promise<void> {
  const expiresAt = Timestamp.fromMillis(Date.now() + 30 * 60 * 1000);
  await setDoc(doc(db, 'platformViewAs', params.actorUid), {
    messId: params.messId,
    role: params.role,
    targetUid: params.targetUid ?? null,
    targetName: params.targetName ? params.targetName.slice(0, 100) : null,
    startedAt: serverTimestamp(),
    expiresAt,
  });

  await appendPlatformAudit({
    actorEmail: normalizeAdminEmail(params.actorEmail),
    action: 'view_as_start',
    targetType: 'mess',
    targetId: params.messId,
    details: `View-As ${params.role} · ${params.targetName || params.messName}`,
  });
}

export async function endViewAsSession(params: {
  actorUid: string;
  actorEmail: string;
  messId: string;
  role: 'member' | 'manager';
  targetName?: string | null;
}): Promise<void> {
  try {
    await deleteDoc(doc(db, 'platformViewAs', params.actorUid));
  } catch {
    // Best effort if already deleted/expired
  }
  await appendPlatformAudit({
    actorEmail: normalizeAdminEmail(params.actorEmail),
    action: 'view_as_end',
    targetType: 'mess',
    targetId: params.messId,
    details: `View-As ended (${params.role}) · ${params.targetName || params.messId}`,
  });
}

export interface ViewAsNoticeItem {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  createdByName: string;
  createdAtMs: number | null;
}

export interface ViewAsMessSnapshot {
  messName: string;
  area: string;
  monthStartDay: number;
  verified: boolean;
  closed: boolean;
  deactivated: boolean;
  members: Array<MessMember & { maskedPhone: string }>;
  rooms: MessRoom[];
  hisab: HisabComputationResult | null;
  hisabError: boolean;
  recentMeals: MealEntry[];
  recentBazar: BazarEntry[];
  notices: ViewAsNoticeItem[];
  polls: Poll[];
  complaints: Mess360ComplaintItem[];
}

export async function fetchViewAsMessSnapshot(
  messId: string,
  lang: 'bn' | 'en'
): Promise<ViewAsMessSnapshot> {
  const todayYMD = getTodayDhakaYMD();

  const [
    messSnap,
    membersSnap,
    roomsSnap,
    mealsSnap,
    mealPlansSnap,
    leavesSnap,
    finesSnap,
    bazarSnap,
    depositsSnap,
    depositReqsSnap,
    fixedCostsSnap,
    monthsSnap,
    noticesSnap,
    pollsSnap,
    complaintsSnap,
  ] = await Promise.all([
    getDoc(doc(db, 'messes', messId)),
    getDocs(collection(db, 'messes', messId, 'members')),
    getDocs(collection(db, 'messes', messId, 'rooms')).catch(() => null),
    getDocs(query(collection(db, 'messes', messId, 'meals'), limit(1500))).catch(
      () => null
    ),
    getDocs(query(collection(db, 'messes', messId, 'mealPlans'), limit(300))).catch(
      () => null
    ),
    getDocs(query(collection(db, 'messes', messId, 'leaves'), limit(300))).catch(
      () => null
    ),
    getDocs(query(collection(db, 'messes', messId, 'fines'), limit(300))).catch(
      () => null
    ),
    getDocs(query(collection(db, 'messes', messId, 'bazar'), limit(800))).catch(
      () => null
    ),
    getDocs(query(collection(db, 'messes', messId, 'deposits'), limit(800))).catch(
      () => null
    ),
    getDocs(
      query(collection(db, 'messes', messId, 'depositRequests'), limit(300))
    ).catch(() => null),
    getDocs(query(collection(db, 'messes', messId, 'fixedCosts'), limit(400))).catch(
      () => null
    ),
    getDocs(query(collection(db, 'messes', messId, 'months'), limit(60))).catch(
      () => null
    ),
    getDocs(query(collection(db, 'messes', messId, 'notices'), limit(30))).catch(
      () => null
    ),
    getDocs(query(collection(db, 'messes', messId, 'polls'), limit(30))).catch(
      () => null
    ),
    getDocs(
      query(collection(db, 'messes', messId, 'complaints'), limit(30))
    ).catch(() => null),
  ]);

  if (!messSnap.exists()) {
    throw new Error(lang === 'en' ? 'Mess not found.' : 'মেস পাওয়া যায়নি।');
  }

  const rawMess = messSnap.data() as Record<string, unknown>;
  const mealSettings = normalizeMealSettings(rawMess.mealSettings);
  const monthStartDay =
    typeof rawMess.monthStartDay === 'number' &&
    rawMess.monthStartDay >= 1 &&
    rawMess.monthStartDay <= 28
      ? rawMess.monthStartDay
      : 1;
  const leaveFixedCost =
    rawMess.leaveFixedCost === 'prorata' ? 'prorata' : 'count';

  // Mask every phone strictly in View-As
  const membersWithMaskedPhone = membersSnap.docs.map((d) => {
    const raw = d.data() as Record<string, unknown>;
    const clean = mapMemberReadOnly(d.id, raw);
    const rawPhone = typeof raw.mobile === 'string' ? raw.mobile : '';
    return {
      ...clean,
      maskedPhone: rawPhone ? maskPhoneForDisplay(rawPhone, lang) : '—',
    };
  });

  const membersPlain: MessMember[] = membersWithMaskedPhone.map(
    ({ maskedPhone: _m, ...rest }) => rest
  );

  const rooms: MessRoom[] = roomsSnap
    ? roomsSnap.docs.map((d) => {
        const r = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          name: typeof r.name === 'string' ? r.name : 'রুম',
          bedCount: typeof r.bedCount === 'number' ? r.bedCount : 1,
        };
      })
    : [];

  const allMeals: MealEntry[] = mealsSnap
    ? mealsSnap.docs
        .map((d) =>
          normalizeMealEntryDoc(
            d.id,
            d.data() as Record<string, unknown>,
            mealSettings
          )
        )
        .filter((e): e is MealEntry => e !== null)
    : [];

  const allBazar: BazarEntry[] = bazarSnap
    ? bazarSnap.docs.map((d) =>
        normalizeBazarEntryDoc(d.id, d.data() as Record<string, unknown>)
      )
    : [];

  let hisab: HisabComputationResult | null = null;
  let hisabError = false;
  try {
    const monthRange = getMessMonthRange(todayYMD, monthStartDay);
    const mealEntriesByKey = new Map<string, MealEntry>();
    for (const m of allMeals) {
      mealEntriesByKey.set(`${m.date}_${m.memberId}`, m);
    }

    const deposits = depositsSnap
      ? depositsSnap.docs
          .map((d) =>
            normalizeDepositDoc(d.id, d.data() as Record<string, unknown>)
          )
          .filter((dep) => dep.date <= monthRange.endDate)
      : [];
    const depositRequests = depositReqsSnap
      ? depositReqsSnap.docs.map((d) =>
          normalizeDepositRequestDoc(d.id, d.data() as Record<string, unknown>)
        )
      : [];
    const fixedCosts = fixedCostsSnap
      ? fixedCostsSnap.docs
          .map((d) =>
            normalizeFixedCostDoc(d.id, d.data() as Record<string, unknown>)
          )
          .filter((fc) => fc.monthKey <= monthRange.monthKey)
      : [];
    const monthsByKey = new Map<string, MonthRecord>();
    if (monthsSnap) {
      for (const d of monthsSnap.docs) {
        const rec = normalizeMonthRecordDoc(
          d.id,
          d.data() as Record<string, unknown>
        );
        monthsByKey.set(rec.monthKey, rec);
      }
    }

    const planLeave: PlanLeaveContext = {
      messId,
      ready: true,
      plans: mealPlansSnap
        ? mealPlansSnap.docs
            .map((d) =>
              normalizeMealPlanDoc(
                d.id,
                messId,
                d.data() as Record<string, unknown>
              )
            )
            .filter((p): p is NonNullable<typeof p> => p !== null)
        : [],
      leaves: leavesSnap
        ? leavesSnap.docs
            .map((d) =>
              normalizeLeaveDoc(d.id, messId, d.data() as Record<string, unknown>)
            )
            .filter((l): l is NonNullable<typeof l> => l !== null)
        : [],
      fines: finesSnap
        ? finesSnap.docs
            .map((d) =>
              normalizeFineDoc(d.id, messId, d.data() as Record<string, unknown>)
            )
            .filter((f): f is NonNullable<typeof f> => f !== null)
        : [],
      leaveFixedCost,
    };

    hisab = computeHisab({
      members: membersPlain,
      monthRange,
      mealSettings,
      mealEntriesByKey,
      bazarUpToMonth: allBazar.filter((b) => b.date <= monthRange.endDate),
      depositsUpToMonth: deposits,
      fixedCostsUpToMonth: fixedCosts,
      depositRequests,
      monthsByKey,
      planLeave,
    });
  } catch (err) {
    console.error('ViewAs computeHisab failed:', err);
    hisabError = true;
  }

  const recentMeals = [...allMeals]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 20);
  const recentBazar = [...allBazar]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 20);

  const notices: ViewAsNoticeItem[] = noticesSnap
    ? noticesSnap.docs
        .map((d) => {
          const r = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            title: typeof r.title === 'string' ? r.title : 'নোটিশ',
            body: typeof r.body === 'string' ? r.body : '',
            pinned: r.pinned === true,
            createdByName:
              typeof r.createdByName === 'string' ? r.createdByName : 'ম্যানেজার',
            createdAtMs: tsToMs(r.createdAt),
          };
        })
        .sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0);
        })
    : [];

  const polls: Poll[] = pollsSnap
    ? pollsSnap.docs
        .map((d) =>
          normalizePollDoc(d.id, messId, d.data() as Record<string, unknown>)
        )
        .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0))
    : [];

  const complaints: Mess360ComplaintItem[] = complaintsSnap
    ? complaintsSnap.docs
        .map((d) => {
          const r = d.data() as Record<string, unknown>;
          const isAnonymous = r.isAnonymous === true || r.anonymous === true;
          return {
            id: d.id,
            title:
              typeof r.title === 'string'
                ? r.title
                : typeof r.subject === 'string'
                  ? r.subject
                  : 'অভিযোগ',
            category: typeof r.category === 'string' ? r.category : 'general',
            status: typeof r.status === 'string' ? r.status : 'open',
            createdByName: isAnonymous
              ? 'বেনামী সদস্য'
              : typeof r.createdByName === 'string'
                ? r.createdByName
                : 'সদস্য',
            isAnonymous,
            createdAtMs: tsToMs(r.createdAt),
          };
        })
        .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0))
    : [];

  return {
    messName: typeof rawMess.name === 'string' && rawMess.name.trim() ? rawMess.name : 'মেস',
    area: typeof rawMess.area === 'string' ? rawMess.area : '',
    monthStartDay,
    verified: rawMess.verified === true,
    closed: rawMess.closed === true,
    deactivated: rawMess.deactivated === true,
    members: membersWithMaskedPhone,
    rooms,
    hisab,
    hisabError,
    recentMeals,
    recentBazar,
    notices,
    polls,
    complaints,
  };
}
