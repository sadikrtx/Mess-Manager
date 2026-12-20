import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import { appendAuditLog } from './auditService';
import type { MembershipPeriodRecord } from './membershipPeriodEngine';
import type { MessWithRole } from './messService';
import { fetchPersonalCrossMessHistory } from './personalHistoryService';
import {
  buildPublicBadgeFromReport,
  computeMessPerformanceReport,
  computeUserPerformanceReport,
  makePerformanceShareId,
  type ManagerReferenceRecord,
  type MessPerformanceReport,
  type PerformanceDisputeField,
  type PerformanceDisputeRecord,
  type PerformanceDisputeStatus,
  type PerformanceShareRecord,
  type PublicPerformanceBadge,
  type UserPerformanceMetrics,
} from './performanceReportEngine';

function tsMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return 0;
}

function normalizeMetrics(
  userId: string,
  d: Record<string, unknown>
): UserPerformanceMetrics {
  const fb = (d.managerFeedbackSummary as Record<string, unknown>) || {};
  return {
    userId,
    userName: typeof d.userName === 'string' ? d.userName : 'ব্যবহারকারী',
    isNewUser: d.isNewUser === true,
    totalMesses: typeof d.totalMesses === 'number' ? d.totalMesses : 0,
    totalPeriods: typeof d.totalPeriods === 'number' ? d.totalPeriods : 0,
    monthsStayed: typeof d.monthsStayed === 'number' ? d.monthsStayed : 0,
    onTimeDepositMonths:
      typeof d.onTimeDepositMonths === 'number' ? d.onTimeDepositMonths : 0,
    totalDepositMonthsTracked:
      typeof d.totalDepositMonthsTracked === 'number'
        ? d.totalDepositMonthsTracked
        : 0,
    depositOnTimePct:
      typeof d.depositOnTimePct === 'number' ? d.depositOnTimePct : null,
    settledExitsCount:
      typeof d.settledExitsCount === 'number' ? d.settledExitsCount : 0,
    completedExitsCount:
      typeof d.completedExitsCount === 'number' ? d.completedExitsCount : 0,
    outstandingDueExitsCount:
      typeof d.outstandingDueExitsCount === 'number'
        ? d.outstandingDueExitsCount
        : 0,
    outstandingDueTotal:
      typeof d.outstandingDueTotal === 'number' ? d.outstandingDueTotal : 0,
    finesCount: typeof d.finesCount === 'number' ? d.finesCount : 0,
    bazarEntriesCount:
      typeof d.bazarEntriesCount === 'number' ? d.bazarEntriesCount : 0,
    dutyCompletedCount:
      typeof d.dutyCompletedCount === 'number' ? d.dutyCompletedCount : 0,
    dutyAssignedCount:
      typeof d.dutyAssignedCount === 'number' ? d.dutyAssignedCount : 0,
    dutyReliabilityPct:
      typeof d.dutyReliabilityPct === 'number' ? d.dutyReliabilityPct : null,
    complaintsRaisedCount:
      typeof d.complaintsRaisedCount === 'number' ? d.complaintsRaisedCount : 0,
    complaintsResolvedCount:
      typeof d.complaintsResolvedCount === 'number'
        ? d.complaintsResolvedCount
        : 0,
    hasManagerRecord: d.hasManagerRecord === true,
    monthsManaged: typeof d.monthsManaged === 'number' ? d.monthsManaged : 0,
    membersHandledCount:
      typeof d.membersHandledCount === 'number' ? d.membersHandledCount : 0,
    monthsClosedOnTime:
      typeof d.monthsClosedOnTime === 'number' ? d.monthsClosedOnTime : 0,
    monthsTrackedAsManager:
      typeof d.monthsTrackedAsManager === 'number' ? d.monthsTrackedAsManager : 0,
    managerFeedbackSummary: {
      ratingCount: typeof fb.ratingCount === 'number' ? fb.ratingCount : 0,
      avgRating: typeof fb.avgRating === 'number' ? fb.avgRating : null,
    },
    managerReferenceCount:
      typeof d.managerReferenceCount === 'number' ? d.managerReferenceCount : 0,
    badgeKey:
      d.badgeKey === 'trusted_member' ||
      d.badgeKey === 'verified_history' ||
      d.badgeKey === 'active_member' ||
      d.badgeKey === 'record_available'
        ? d.badgeKey
        : 'new_user',
    regeneratedAtMs: tsMs(d.regeneratedAt),
  };
}

function serializeMetrics(m: UserPerformanceMetrics): Record<string, unknown> {
  return {
    userId: m.userId,
    userName: m.userName.slice(0, 100),
    isNewUser: m.isNewUser,
    totalMesses: m.totalMesses,
    totalPeriods: m.totalPeriods,
    monthsStayed: m.monthsStayed,
    onTimeDepositMonths: m.onTimeDepositMonths,
    totalDepositMonthsTracked: m.totalDepositMonthsTracked,
    depositOnTimePct: m.depositOnTimePct,
    settledExitsCount: m.settledExitsCount,
    completedExitsCount: m.completedExitsCount,
    outstandingDueExitsCount: m.outstandingDueExitsCount,
    outstandingDueTotal: m.outstandingDueTotal,
    finesCount: m.finesCount,
    bazarEntriesCount: m.bazarEntriesCount,
    dutyCompletedCount: m.dutyCompletedCount,
    dutyAssignedCount: m.dutyAssignedCount,
    dutyReliabilityPct: m.dutyReliabilityPct,
    complaintsRaisedCount: m.complaintsRaisedCount,
    complaintsResolvedCount: m.complaintsResolvedCount,
    hasManagerRecord: m.hasManagerRecord,
    monthsManaged: m.monthsManaged,
    membersHandledCount: m.membersHandledCount,
    monthsClosedOnTime: m.monthsClosedOnTime,
    monthsTrackedAsManager: m.monthsTrackedAsManager,
    managerFeedbackSummary: {
      ratingCount: m.managerFeedbackSummary.ratingCount,
      avgRating: m.managerFeedbackSummary.avgRating,
    },
    managerReferenceCount: m.managerReferenceCount,
    badgeKey: m.badgeKey,
  };
}

/**
 * Regenerates the user's automated Performance Report purely from real records
 * in Firestore (personal history, duties, bazar, complaints, manager months,
 * food rating aggregates, and previous manager references).
 * Writes performanceReports/{uid} and public badge-only performanceBadges/{uid}.
 */
export async function regenerateMyPerformanceReport(params: {
  uid: string;
  userName: string;
  messes: ReadonlyArray<MessWithRole>;
  periods: ReadonlyArray<MembershipPeriodRecord>;
  lang: 'bn' | 'en';
}): Promise<UserPerformanceMetrics> {
  const { uid, userName, messes, periods, lang } = params;

  const history = await fetchPersonalCrossMessHistory({
    uid,
    messes,
    periods,
    lang,
  });

  const safeCount = async <T,>(fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await fn();
    } catch {
      return fallback;
    }
  };

  // Count bazar entries, duty reliability, complaints, and manager stats across messes
  let bazarEntriesCount = 0;
  let dutyCompletedCount = 0;
  let dutyAssignedCount = 0;
  let complaintsRaisedCount = 0;
  let complaintsResolvedCount = 0;
  let managerMonthsClosedOnTime = 0;
  let managerMonthsTracked = 0;
  let managerMembersHandledCount = 0;
  let managerFoodRatingCount = 0;
  let managerFoodRatingSum = 0;

  const uniqueMessIds = Array.from(
    new Set(periods.map((p) => p.messId).filter(Boolean))
  );

  await Promise.all(
    uniqueMessIds.map(async (messId) => {
      const myPeriod = periods.find((p) => p.messId === messId && p.status === 'active')
        ?? periods.find((p) => p.messId === messId);
      const isMgr = myPeriod?.role === 'manager';

      const [bCount, dStats, cStats] = await Promise.all([
        safeCount(async () => {
          const snap = await getDocs(
            query(
              collection(db, 'messes', messId, 'bazar'),
              where('memberId', '==', uid),
              limit(200)
            )
          );
          return snap.docs.filter((d) => d.data().status === 'approved').length;
        }, 0),
        safeCount(async () => {
          const snap = await getDocs(
            query(
              collection(db, 'messes', messId, 'duties'),
              where('assignedMemberId', '==', uid),
              limit(200)
            )
          );
          let done = 0;
          for (const d of snap.docs) {
            if (d.data().status === 'done') done++;
          }
          return { assigned: snap.size, done };
        }, { assigned: 0, done: 0 }),
        safeCount(async () => {
          const snap = await getDocs(
            query(
              collection(db, 'messes', messId, 'complaints'),
              where('raisedByUid', '==', uid),
              limit(100)
            )
          );
          let resolved = 0;
          for (const d of snap.docs) {
            if (d.data().status === 'resolved') resolved++;
          }
          return { total: snap.size, resolved };
        }, { total: 0, resolved: 0 }),
      ]);

      bazarEntriesCount += bCount;
      dutyAssignedCount += dStats.assigned;
      dutyCompletedCount += dStats.done;
      complaintsRaisedCount += cStats.total;
      complaintsResolvedCount += cStats.resolved;

      if (isMgr) {
        const [mCount, memCount, rAgg] = await Promise.all([
          safeCount(async () => {
            const snap = await getDocs(
              query(collection(db, 'messes', messId, 'months'), limit(60))
            );
            let closed = 0;
            for (const d of snap.docs) {
              if (d.data().status === 'closed') closed++;
            }
            return { total: snap.size, closed };
          }, { total: 0, closed: 0 }),
          safeCount(async () => {
            const snap = await getDocs(
              query(collection(db, 'messes', messId, 'members'), limit(200))
            );
            return snap.size;
          }, 0),
          safeCount(async () => {
            const snap = await getDocs(
              query(collection(db, 'messes', messId, 'foodRatings'), limit(120))
            );
            let sum = 0;
            let count = 0;
            for (const d of snap.docs) {
              const data = d.data();
              if (typeof data.ratingSum === 'number' && typeof data.ratingCount === 'number') {
                sum += data.ratingSum;
                count += data.ratingCount;
              } else if (typeof data.average === 'number' && typeof data.count === 'number') {
                sum += data.average * data.count;
                count += data.count;
              }
            }
            return { sum, count };
          }, { sum: 0, count: 0 }),
        ]);

        managerMonthsTracked += mCount.total;
        managerMonthsClosedOnTime += mCount.closed;
        managerMembersHandledCount += memCount;
        managerFoodRatingSum += rAgg.sum;
        managerFoodRatingCount += rAgg.count;
      }
    })
  );

  const managerReferenceCount = await safeCount(async () => {
    const snap = await getDocs(
      query(
        collection(db, 'managerReferences'),
        where('memberUid', '==', uid),
        limit(50)
      )
    );
    return snap.size;
  }, 0);

  const report = computeUserPerformanceReport({
    userId: uid,
    userName,
    timeline: history.timeline,
    monthlyPoints: history.monthlyPoints,
    analytics: history.analytics,
    bazarEntriesCount,
    dutyCompletedCount,
    dutyAssignedCount,
    complaintsRaisedCount,
    complaintsResolvedCount,
    managerMonthsClosedOnTime,
    managerMonthsTracked,
    managerMembersHandledCount,
    managerFoodRatingCount,
    managerFoodRatingAvg:
      managerFoodRatingCount > 0 ? managerFoodRatingSum / managerFoodRatingCount : null,
    managerReferenceCount,
  });

  // Persist automated report & public badge-only doc (non-blocking if offline/rules reject)
  await setDoc(doc(db, 'performanceReports', uid), {
    ...serializeMetrics(report),
    regeneratedAt: serverTimestamp(),
  }).catch((err) => {
    console.error('Save performanceReports failed:', err);
  });

  const badge = buildPublicBadgeFromReport(report);
  await setDoc(doc(db, 'performanceBadges', uid), {
    userId: badge.userId,
    badgeKey: badge.badgeKey,
    isNewUser: badge.isNewUser,
    managerReferenceCount: badge.managerReferenceCount,
    updatedAt: serverTimestamp(),
  }).catch((err) => {
    console.error('Save performanceBadges failed:', err);
  });

  return report;
}

export async function fetchMyPerformanceReport(
  uid: string
): Promise<UserPerformanceMetrics | null> {
  const snap = await getDoc(doc(db, 'performanceReports', uid));
  if (!snap.exists()) return null;
  return normalizeMetrics(uid, snap.data() as Record<string, unknown>);
}

export async function fetchPerformanceBadgesForUsers(
  uids: ReadonlyArray<string>
): Promise<Record<string, PublicPerformanceBadge>> {
  const unique = Array.from(new Set(uids.filter(Boolean))).slice(0, 50);
  const result: Record<string, PublicPerformanceBadge> = {};
  await Promise.all(
    unique.map(async (uid) => {
      try {
        const snap = await getDoc(doc(db, 'performanceBadges', uid));
        if (!snap.exists()) return;
        const d = snap.data() as Record<string, unknown>;
        result[uid] = {
          userId: uid,
          badgeKey:
            d.badgeKey === 'trusted_member' ||
            d.badgeKey === 'verified_history' ||
            d.badgeKey === 'active_member' ||
            d.badgeKey === 'record_available'
              ? d.badgeKey
              : 'new_user',
          isNewUser: d.isNewUser === true,
          managerReferenceCount:
            typeof d.managerReferenceCount === 'number' ? d.managerReferenceCount : 0,
          updatedAtMs: tsMs(d.updatedAt),
        };
      } catch {
        // Ignore single-doc read errors
      }
    })
  );
  return result;
}

// --- Application Share (Consent-gated, expires immediately after accept/reject) ---

export async function sharePerformanceReportForApplication(params: {
  messId: string;
  applicantUid: string;
  applicantName: string;
  requestId?: string | null;
  messes: ReadonlyArray<MessWithRole>;
  periods: ReadonlyArray<MembershipPeriodRecord>;
  lang: 'bn' | 'en';
}): Promise<PerformanceShareRecord> {
  // Always regenerate fresh from source records before sharing
  const snapshot = await regenerateMyPerformanceReport({
    uid: params.applicantUid,
    userName: params.applicantName,
    messes: params.messes,
    periods: params.periods,
    lang: params.lang,
  });

  const shareId = makePerformanceShareId(params.messId, params.applicantUid);
  await setDoc(doc(db, 'performanceShares', shareId), {
    messId: params.messId,
    applicantUid: params.applicantUid,
    applicantName: params.applicantName.trim().slice(0, 100) || 'ব্যবহারকারী',
    requestId: params.requestId ?? null,
    status: 'active',
    decisionReason: null,
    snapshot: serializeMetrics(snapshot),
    consentedAt: serverTimestamp(),
    decidedAt: null,
  });

  return {
    id: shareId,
    messId: params.messId,
    applicantUid: params.applicantUid,
    applicantName: params.applicantName,
    requestId: params.requestId ?? null,
    status: 'active',
    decisionReason: null,
    snapshot,
    consentedAtMs: Date.now(),
    decidedAtMs: null,
  };
}

export async function fetchActivePerformanceShareForManager(
  messId: string,
  applicantUid: string
): Promise<PerformanceShareRecord | null> {
  const shareId = makePerformanceShareId(messId, applicantUid);
  try {
    const snap = await getDoc(doc(db, 'performanceShares', shareId));
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, unknown>;
    if (d.status !== 'active') return null;
    const rawSnap = (d.snapshot as Record<string, unknown>) || {};
    return {
      id: snap.id,
      messId: typeof d.messId === 'string' ? d.messId : messId,
      applicantUid: typeof d.applicantUid === 'string' ? d.applicantUid : applicantUid,
      applicantName: typeof d.applicantName === 'string' ? d.applicantName : '',
      requestId: typeof d.requestId === 'string' ? d.requestId : null,
      status: 'active',
      decisionReason: null,
      snapshot: normalizeMetrics(applicantUid, rawSnap),
      consentedAtMs: tsMs(d.consentedAt),
      decidedAtMs: tsMs(d.decidedAt) || null,
    };
  } catch {
    return null;
  }
}

export async function expirePerformanceShareOnDecision(params: {
  messId: string;
  applicantUid: string;
  decision: 'approved' | 'rejected' | 'withdrawn' | 'expired';
}): Promise<void> {
  const shareId = makePerformanceShareId(params.messId, params.applicantUid);
  try {
    const ref = doc(db, 'performanceShares', shareId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    if (snap.data().status !== 'active') return;
    await updateDoc(ref, {
      status: 'expired',
      decisionReason: params.decision,
      decidedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking if share did not exist or already expired
  }
}

// --- Disputes (User -> Admin; source record unchanged until fixed) ---

export async function submitPerformanceDispute(params: {
  userId: string;
  userName: string;
  fieldKey: PerformanceDisputeField;
  note: string;
}): Promise<string> {
  const cleanNote = params.note.trim().slice(0, 600);
  if (cleanNote.length < 5) {
    throw new Error('অন্তত ৫ অক্ষরের ব্যাখ্যা লিখুন।');
  }
  const ref = await addDoc(collection(db, 'performanceDisputes'), {
    userId: params.userId,
    userName: params.userName.trim().slice(0, 100) || 'ব্যবহারকারী',
    fieldKey: params.fieldKey,
    note: cleanNote,
    status: 'open',
    adminNote: null,
    reviewedByEmail: null,
    createdAt: serverTimestamp(),
    reviewedAt: null,
  });
  return ref.id;
}

export function subscribeMyPerformanceDisputes(
  userId: string,
  onData: (items: PerformanceDisputeRecord[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'performanceDisputes'),
    where('userId', '==', userId),
    limit(20)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: PerformanceDisputeRecord[] = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            userId: typeof data.userId === 'string' ? data.userId : userId,
            userName: typeof data.userName === 'string' ? data.userName : '',
            fieldKey: (data.fieldKey as PerformanceDisputeField) || 'other',
            note: typeof data.note === 'string' ? data.note : '',
            status: (data.status as PerformanceDisputeStatus) || 'open',
            adminNote: typeof data.adminNote === 'string' ? data.adminNote : null,
            reviewedByEmail:
              typeof data.reviewedByEmail === 'string' ? data.reviewedByEmail : null,
            createdAtMs: tsMs(data.createdAt),
            reviewedAtMs: tsMs(data.reviewedAt) || null,
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    () => {
      onData([]);
    }
  );
}

export async function fetchPerformanceDisputesForAdmin(): Promise<PerformanceDisputeRecord[]> {
  const snap = await getDocs(query(collection(db, 'performanceDisputes'), limit(100)));
  return snap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        userId: typeof data.userId === 'string' ? data.userId : '',
        userName: typeof data.userName === 'string' ? data.userName : '',
        fieldKey: (data.fieldKey as PerformanceDisputeField) || 'other',
        note: typeof data.note === 'string' ? data.note : '',
        status: (data.status as PerformanceDisputeStatus) || 'open',
        adminNote: typeof data.adminNote === 'string' ? data.adminNote : null,
        reviewedByEmail:
          typeof data.reviewedByEmail === 'string' ? data.reviewedByEmail : null,
        createdAtMs: tsMs(data.createdAt),
        reviewedAtMs: tsMs(data.reviewedAt) || null,
      };
    })
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function adminUpdatePerformanceDispute(params: {
  disputeId: string;
  status: 'reviewed' | 'resolved' | 'dismissed';
  adminNote: string;
  actorEmail: string;
}): Promise<void> {
  await updateDoc(doc(db, 'performanceDisputes', params.disputeId), {
    status: params.status,
    adminNote: params.adminNote.trim().slice(0, 400) || null,
    reviewedByEmail: params.actorEmail.trim().toLowerCase(),
    reviewedAt: serverTimestamp(),
  });
}

// --- Previous Manager One-Tap Reference Confirmation ---

export async function confirmPreviousMemberReference(params: {
  periodId: string;
  memberUid: string;
  memberName: string;
  messId: string;
  messName: string;
  managerUid: string;
  managerName: string;
}): Promise<void> {
  const ref = doc(db, 'managerReferences', params.periodId);
  await setDoc(ref, {
    periodId: params.periodId,
    memberUid: params.memberUid,
    memberName: params.memberName.trim().slice(0, 100) || 'সদস্য',
    messId: params.messId,
    messName: params.messName.trim().slice(0, 100) || 'মেস',
    managerUid: params.managerUid,
    managerName: params.managerName.trim().slice(0, 100) || 'ম্যানেজার',
    confirmedAt: serverTimestamp(),
  });

  void appendAuditLog(params.messId, {
    actorUid: params.managerUid,
    actorName: params.managerName,
    actorRole: 'manager',
    type: 'member',
    memberId: params.memberUid,
    text: `${params.memberName}-এর পূর্ববর্তী সদস্যপদ নিশ্চিত (রেফারেন্স) করেছেন`,
    after: 'নিশ্চিত',
  }).catch(() => {});
}

export async function fetchMessManagerReferences(
  messId: string
): Promise<ManagerReferenceRecord[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'managerReferences'),
        where('messId', '==', messId),
        limit(100)
      )
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        periodId: typeof data.periodId === 'string' ? data.periodId : d.id,
        memberUid: typeof data.memberUid === 'string' ? data.memberUid : '',
        memberName: typeof data.memberName === 'string' ? data.memberName : '',
        messId: typeof data.messId === 'string' ? data.messId : messId,
        messName: typeof data.messName === 'string' ? data.messName : '',
        managerUid: typeof data.managerUid === 'string' ? data.managerUid : '',
        managerName: typeof data.managerName === 'string' ? data.managerName : '',
        confirmedAtMs: tsMs(data.confirmedAt),
      };
    });
  } catch {
    return [];
  }
}

export async function fetchMyManagerReferences(
  memberUid: string
): Promise<ManagerReferenceRecord[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'managerReferences'),
        where('memberUid', '==', memberUid),
        limit(50)
      )
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        periodId: typeof data.periodId === 'string' ? data.periodId : d.id,
        memberUid: typeof data.memberUid === 'string' ? data.memberUid : memberUid,
        memberName: typeof data.memberName === 'string' ? data.memberName : '',
        messId: typeof data.messId === 'string' ? data.messId : '',
        messName: typeof data.messName === 'string' ? data.messName : '',
        managerUid: typeof data.managerUid === 'string' ? data.managerUid : '',
        managerName: typeof data.managerName === 'string' ? data.managerName : '',
        confirmedAtMs: tsMs(data.confirmedAt),
      };
    });
  } catch {
    return [];
  }
}

// --- Public Mess Performance Report (Aggregate Only) ---

export async function fetchMessPerformanceReport(
  messId: string
): Promise<MessPerformanceReport | null> {
  try {
    const snap = await getDoc(doc(db, 'messPerformanceReports', messId));
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, unknown>;
    return {
      messId,
      messName: typeof d.messName === 'string' ? d.messName : 'মেস',
      area: typeof d.area === 'string' ? d.area : '',
      foodRatingAvg: typeof d.foodRatingAvg === 'number' ? d.foodRatingAvg : null,
      foodRatingCount: typeof d.foodRatingCount === 'number' ? d.foodRatingCount : 0,
      hisabClarityPct:
        typeof d.hisabClarityPct === 'number' ? d.hisabClarityPct : null,
      closedMonthsCount:
        typeof d.closedMonthsCount === 'number' ? d.closedMonthsCount : 0,
      totalMonthsTracked:
        typeof d.totalMonthsTracked === 'number' ? d.totalMonthsTracked : 0,
      managerMonthsCount:
        typeof d.managerMonthsCount === 'number' ? d.managerMonthsCount : 0,
      activeMembersCount:
        typeof d.activeMembersCount === 'number' ? d.activeMembersCount : 0,
      completedExitsCount:
        typeof d.completedExitsCount === 'number' ? d.completedExitsCount : 0,
      badgeKey:
        d.badgeKey === 'verified_mess' || d.badgeKey === 'transparent_mess'
          ? d.badgeKey
          : 'new_mess',
      updatedAtMs: tsMs(d.updatedAt),
    };
  } catch {
    return null;
  }
}

export async function refreshMessPerformanceReport(params: {
  messId: string;
  messName: string;
  area: string;
}): Promise<MessPerformanceReport> {
  const safe = async <T,>(fn: () => Promise<T>, fb: T): Promise<T> => {
    try {
      return await fn();
    } catch {
      return fb;
    }
  };

  const [monthsStats, membersStats, ratingStats, exitsCount] = await Promise.all([
    safe(async () => {
      const snap = await getDocs(
        query(collection(db, 'messes', params.messId, 'months'), limit(60))
      );
      let closed = 0;
      for (const d of snap.docs) {
        if (d.data().status === 'closed') closed++;
      }
      return { total: snap.size, closed };
    }, { total: 0, closed: 0 }),
    safe(async () => {
      const snap = await getDocs(
        query(collection(db, 'messes', params.messId, 'members'), limit(200))
      );
      let active = 0;
      for (const d of snap.docs) {
        if (d.data().status === 'active') active++;
      }
      return active;
    }, 0),
    safe(async () => {
      const snap = await getDocs(
        query(collection(db, 'messes', params.messId, 'foodRatings'), limit(120))
      );
      let sum = 0;
      let count = 0;
      for (const d of snap.docs) {
        const data = d.data();
        if (typeof data.ratingSum === 'number' && typeof data.ratingCount === 'number') {
          sum += data.ratingSum;
          count += data.ratingCount;
        } else if (typeof data.average === 'number' && typeof data.count === 'number') {
          sum += data.average * data.count;
          count += data.count;
        }
      }
      return { sum, count };
    }, { sum: 0, count: 0 }),
    safe(async () => {
      const snap = await getDocs(
        query(collection(db, 'messes', params.messId, 'exitSettlements'), limit(100))
      );
      return snap.docs.filter((d) => d.data().status === 'confirmed').length;
    }, 0),
  ]);

  const report = computeMessPerformanceReport({
    messId: params.messId,
    messName: params.messName,
    area: params.area,
    foodRatingSum: ratingStats.sum,
    foodRatingCount: ratingStats.count,
    closedMonthsCount: monthsStats.closed,
    totalMonthsTracked: monthsStats.total,
    managerMonthsCount: monthsStats.total,
    activeMembersCount: membersStats,
    completedExitsCount: exitsCount,
  });

  await setDoc(doc(db, 'messPerformanceReports', params.messId), {
    messId: report.messId,
    messName: report.messName,
    area: report.area,
    foodRatingAvg: report.foodRatingAvg,
    foodRatingCount: report.foodRatingCount,
    hisabClarityPct: report.hisabClarityPct,
    closedMonthsCount: report.closedMonthsCount,
    totalMonthsTracked: report.totalMonthsTracked,
    managerMonthsCount: report.managerMonthsCount,
    activeMembersCount: report.activeMembersCount,
    completedExitsCount: report.completedExitsCount,
    badgeKey: report.badgeKey,
    updatedAt: serverTimestamp(),
  });

  return report;
}
