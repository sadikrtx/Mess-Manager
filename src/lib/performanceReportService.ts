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
  type DepositTimingPattern,
  type ManagerReferenceRecord,
  type MessPerformanceExtra,
  type MessPerformanceReport,
  type PerformanceDisputeField,
  type PerformanceDisputeRecord,
  type PerformanceDisputeStatus,
  type PerformancePrevMessItem,
  type PerformanceShareRecord,
  type PublicPerformanceBadge,
  type UserPerformanceExtra,
  type UserPerformanceMetrics,
} from './performanceReportEngine';

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function parseDepositPattern(v: unknown): DepositTimingPattern {
  return v === 'before_10' || v === 'on_time' || v === 'late' ? v : 'none';
}

function normalizeUserExtra(raw: unknown): UserPerformanceExtra | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const e = raw as Record<string, unknown>;
  const prevRaw = Array.isArray(e.prevMesses) ? e.prevMesses : [];
  const prevMesses: PerformancePrevMessItem[] = prevRaw
    .slice(0, 10)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((p) => ({
      messName: typeof p.messName === 'string' ? p.messName : 'মেস',
      area: typeof p.area === 'string' ? p.area : '',
      joinDate: typeof p.joinDate === 'string' ? p.joinDate : '',
      leaveDate: typeof p.leaveDate === 'string' ? p.leaveDate : null,
      monthsStayed: typeof p.monthsStayed === 'number' ? p.monthsStayed : 0,
      role:
        p.role === 'manager' || p.role === 'co-manager' || p.role === 'helper'
          ? p.role
          : 'member',
      status: p.status === 'left' ? 'left' : 'active',
      settlementStatus:
        p.settlementStatus === 'settled' || p.settlementStatus === 'due' || p.settlementStatus === 'unknown'
          ? p.settlementStatus
          : 'active',
      leaveReasonType: typeof p.leaveReasonType === 'string' ? p.leaveReasonType : null,
    }));

  const pvcRaw = e.prevVsCurrent && typeof e.prevVsCurrent === 'object'
    ? (e.prevVsCurrent as Record<string, unknown>)
    : null;
  const msRaw = e.mgrStats && typeof e.mgrStats === 'object'
    ? (e.mgrStats as Record<string, unknown>)
    : {};

  return {
    avgDepositDay: numOrNull(e.avgDepositDay),
    depositBefore10Pct: numOrNull(e.depositBefore10Pct),
    depositPattern: parseDepositPattern(e.depositPattern),
    advanceRefundsCompleted:
      typeof e.advanceRefundsCompleted === 'number' ? e.advanceRefundsCompleted : 0,
    bazarMissedCount: typeof e.bazarMissedCount === 'number' ? e.bazarMissedCount : 0,
    bazarAccuracyPct: numOrNull(e.bazarAccuracyPct),
    avgMealsPerMonth: numOrNull(e.avgMealsPerMonth),
    mealOffPlannedCount:
      typeof e.mealOffPlannedCount === 'number' ? e.mealOffPlannedCount : 0,
    mealOffSuddenCount:
      typeof e.mealOffSuddenCount === 'number' ? e.mealOffSuddenCount : 0,
    guestMealsHosted: typeof e.guestMealsHosted === 'number' ? e.guestMealsHosted : 0,
    leavesCount: typeof e.leavesCount === 'number' ? e.leavesCount : 0,
    bestMemberBadgesCount:
      typeof e.bestMemberBadgesCount === 'number' ? e.bestMemberBadgesCount : 0,
    prevMesses,
    prevVsCurrent: pvcRaw
      ? {
          prevDepositPct: numOrNull(pvcRaw.prevDepositPct),
          currDepositPct: numOrNull(pvcRaw.currDepositPct),
          prevMealsAvg: numOrNull(pvcRaw.prevMealsAvg),
          currMealsAvg: numOrNull(pvcRaw.currMealsAvg),
          prevMealRate: numOrNull(pvcRaw.prevMealRate),
          currMealRate: numOrNull(pvcRaw.currMealRate),
        }
      : null,
    mgrStats: {
      complaintsResolved:
        typeof msRaw.complaintsResolved === 'number' ? msRaw.complaintsResolved : 0,
      settlementsClean:
        typeof msRaw.settlementsClean === 'number' ? msRaw.settlementsClean : 0,
      closedPct: numOrNull(msRaw.closedPct),
      handoverClean:
        typeof msRaw.handoverClean === 'boolean' ? msRaw.handoverClean : null,
    },
    verified: e.verified === true,
  };
}

function normalizeMessExtra(raw: unknown): MessPerformanceExtra | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const e = raw as Record<string, unknown>;
  return {
    messAgeMonths: typeof e.messAgeMonths === 'number' ? e.messAgeMonths : 0,
    avgMealRate: numOrNull(e.avgMealRate),
    prevAvgMealRate: numOrNull(e.prevAvgMealRate),
    mealRateTrend:
      e.mealRateTrend === 'up' || e.mealRateTrend === 'down' || e.mealRateTrend === 'stable'
        ? e.mealRateTrend
        : 'none',
    managerClosedPct: numOrNull(e.managerClosedPct),
    verified: e.verified === true,
    totalBeds: numOrNull(e.totalBeds),
    seatRoomHonest: typeof e.seatRoomHonest === 'boolean' ? e.seatRoomHonest : null,
  };
}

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
    ...(normalizeUserExtra(d.extra) ? { extra: normalizeUserExtra(d.extra) } : {}),
  };
}

function serializeMetrics(m: UserPerformanceMetrics): Record<string, unknown> {
  const base: Record<string, unknown> = {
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
  if (m.extra) {
    base.extra = {
      avgDepositDay: m.extra.avgDepositDay,
      depositBefore10Pct: m.extra.depositBefore10Pct,
      depositPattern: m.extra.depositPattern,
      advanceRefundsCompleted: m.extra.advanceRefundsCompleted,
      bazarMissedCount: m.extra.bazarMissedCount,
      bazarAccuracyPct: m.extra.bazarAccuracyPct,
      avgMealsPerMonth: m.extra.avgMealsPerMonth,
      mealOffPlannedCount: m.extra.mealOffPlannedCount,
      mealOffSuddenCount: m.extra.mealOffSuddenCount,
      guestMealsHosted: m.extra.guestMealsHosted,
      leavesCount: m.extra.leavesCount,
      bestMemberBadgesCount: m.extra.bestMemberBadgesCount,
      prevMesses: m.extra.prevMesses.slice(0, 10),
      prevVsCurrent: m.extra.prevVsCurrent,
      mgrStats: m.extra.mgrStats,
      verified: m.extra.verified,
    };
  }
  return base;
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

  let bazarEntriesCount = 0;
  let bazarRejectedCount = 0;
  let bazarMissedCount = 0;
  let dutyCompletedCount = 0;
  let dutyAssignedCount = 0;
  let complaintsRaisedCount = 0;
  let complaintsResolvedCount = 0;
  let managerMonthsClosedOnTime = 0;
  let managerMonthsTracked = 0;
  let managerMembersHandledCount = 0;
  let managerFoodRatingCount = 0;
  let managerFoodRatingSum = 0;
  let mgrComplaintsResolved = 0;
  let mgrSettlementsClean = 0;
  let mgrHandoverClean: boolean | null = null;
  let depositDaySum = 0;
  let depositDayCount = 0;
  let depositBefore10Count = 0;
  let advanceRefundsCompleted = 0;
  let mealOffPlannedCount = 0;
  let mealOffSuddenCount = 0;
  let guestMealsHosted = 0;
  let leavesCount = 0;
  let bestMemberBadgesCount = 0;

  const uniqueMessIds = Array.from(
    new Set([
      ...periods.map((p) => p.messId).filter(Boolean),
      ...messes.map((m) => m.id).filter(Boolean),
    ])
  );

  await Promise.all(
    uniqueMessIds.map(async (messId) => {
      const myPeriod = periods.find((p) => p.messId === messId && p.status === 'active')
        ?? periods.find((p) => p.messId === messId);
      const myMess = messes.find((m) => m.id === messId);
      const isMgr = myPeriod?.role === 'manager' || myMess?.myRole === 'manager';

      const [
        bStats,
        dStats,
        cStats,
        depStats,
        advRefunds,
        mrStats,
        lvCount,
        bmCount,
        gmCount,
      ] = await Promise.all([
        safeCount(async () => {
          const snap = await getDocs(
            query(
              collection(db, 'messes', messId, 'bazar'),
              where('memberId', '==', uid),
              limit(200)
            )
          );
          let approved = 0;
          let rejected = 0;
          for (const d of snap.docs) {
            const st = d.data().status;
            if (st === 'approved') approved++;
            else if (st === 'rejected') rejected++;
          }
          return { approved, rejected };
        }, { approved: 0, rejected: 0 }),
        safeCount(async () => {
          // Real duty collections in Mess Manager: dutyOverrides & bookings
          const [ovSnap, bkSnap] = await Promise.all([
            getDocs(query(collection(db, 'messes', messId, 'dutyOverrides'), limit(200))).catch(() => null),
            getDocs(query(collection(db, 'messes', messId, 'bookings'), limit(200))).catch(() => null),
          ]);
          let assigned = 0;
          let done = 0;
          let missed = 0;
          if (ovSnap) {
            for (const d of ovSnap.docs) {
              const data = d.data();
              if (data.assignedMemberId === uid || data.memberId === uid) {
                assigned++;
                if (data.done === true || data.status === 'done' || data.completed === true) done++;
                else if (data.status === 'missed') missed++;
              }
            }
          }
          if (bkSnap) {
            for (const d of bkSnap.docs) {
              const data = d.data();
              if (data.memberId === uid && data.status !== 'cancelled') {
                assigned++;
                if (data.status === 'completed' || data.status === 'done') done++;
                else if (data.status === 'missed') missed++;
              }
            }
          }
          return { assigned, done, missed };
        }, { assigned: 0, done: 0, missed: 0 }),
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
        safeCount(async () => {
          const snap = await getDocs(
            query(
              collection(db, 'messes', messId, 'deposits'),
              where('memberId', '==', uid),
              limit(200)
            )
          );
          let sumDays = 0;
          let count = 0;
          let before10 = 0;
          for (const d of snap.docs) {
            const data = d.data();
            if (data.status === 'void' || data.status === 'rejected' || data.voided === true) continue;
            const dateStr = typeof data.date === 'string' ? data.date : '';
            const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
            if (!m) continue;
            const day = Number(m[3]);
            if (day >= 1 && day <= 31) {
              sumDays += day;
              count++;
              if (day <= 10) before10++;
            }
          }
          return { sumDays, count, before10 };
        }, { sumDays: 0, count: 0, before10: 0 }),
        safeCount(async () => {
          const snap = await getDocs(
            query(
              collection(db, 'messes', messId, 'advanceEntries'),
              where('memberId', '==', uid),
              limit(80)
            )
          );
          return snap.docs.filter((d) => {
            const data = d.data();
            return (
              data.type === 'refund' ||
              data.type === 'exit_refund' ||
              data.kind === 'refund'
            );
          }).length;
        }, 0),
        safeCount(async () => {
          const snap = await getDocs(
            query(
              collection(db, 'messes', messId, 'mealRequests'),
              where('memberId', '==', uid),
              limit(150)
            )
          );
          let planned = 0;
          let sudden = 0;
          for (const d of snap.docs) {
            const data = d.data();
            if (data.action === 'off' || data.type === 'off' || data.status === 'approved') {
              const targetDate = typeof data.date === 'string' ? data.date : '';
              const createdMs = tsMs(data.createdAt);
              if (targetDate && createdMs > 0) {
                const targetMs = Date.parse(`${targetDate}T00:00:00+06:00`);
                if (Number.isFinite(targetMs) && targetMs - createdMs >= 12 * 3600 * 1000) {
                  planned++;
                } else {
                  sudden++;
                }
              } else {
                planned++;
              }
            }
          }
          return { planned, sudden };
        }, { planned: 0, sudden: 0 }),
        safeCount(async () => {
          const snap = await getDocs(
            query(
              collection(db, 'messes', messId, 'leaves'),
              where('memberId', '==', uid),
              limit(100)
            )
          );
          return snap.docs.filter((d) => d.data().status !== 'rejected').length;
        }, 0),
        safeCount(async () => {
          const snap = await getDocs(
            query(collection(db, 'messes', messId, 'bestMemberBadges'), limit(60))
          );
          return snap.docs.filter((d) => {
            const data = d.data();
            return data.memberId === uid || data.winnerUid === uid || data.winnerId === uid;
          }).length;
        }, 0),
        safeCount(async () => {
          const snap = await getDocs(
            query(
              collection(db, 'messes', messId, 'meals'),
              where('memberId', '==', uid),
              limit(250)
            )
          );
          let guests = 0;
          for (const d of snap.docs) {
            const data = d.data();
            const gObj =
              data.guests && typeof data.guests === 'object'
                ? (data.guests as Record<string, unknown>)
                : null;
            if (gObj) {
              const gb = typeof gObj.breakfast === 'number' && gObj.breakfast > 0 ? gObj.breakfast : 0;
              const gl = typeof gObj.lunch === 'number' && gObj.lunch > 0 ? gObj.lunch : 0;
              const gd = typeof gObj.dinner === 'number' && gObj.dinner > 0 ? gObj.dinner : 0;
              guests += gb + gl + gd;
            } else if (typeof data.guestMeals === 'number' && data.guestMeals > 0) {
              guests += data.guestMeals;
            } else if (typeof data.guest === 'number' && data.guest > 0) {
              guests += data.guest;
            }
          }
          return guests;
        }, 0),
      ]);

      bazarEntriesCount += bStats.approved;
      bazarRejectedCount += bStats.rejected;
      bazarMissedCount += dStats.missed;
      dutyAssignedCount += dStats.assigned;
      dutyCompletedCount += dStats.done;
      complaintsRaisedCount += cStats.total;
      complaintsResolvedCount += cStats.resolved;
      depositDaySum += depStats.sumDays;
      depositDayCount += depStats.count;
      depositBefore10Count += depStats.before10;
      advanceRefundsCompleted += advRefunds;
      mealOffPlannedCount += mrStats.planned;
      mealOffSuddenCount += mrStats.sudden;
      leavesCount += lvCount;
      bestMemberBadgesCount += bmCount;
      guestMealsHosted += gmCount;

      if (isMgr) {
        const [mCount, memCount, rAgg, allC, allExits] = await Promise.all([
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
              if (typeof data.sumStars === 'number' && typeof data.totalRatings === 'number') {
                sum += data.sumStars;
                count += data.totalRatings;
              } else if (typeof data.ratingSum === 'number' && typeof data.ratingCount === 'number') {
                sum += data.ratingSum;
                count += data.ratingCount;
              } else if (typeof data.average === 'number' && typeof data.count === 'number') {
                sum += data.average * data.count;
                count += data.count;
              } else if (data.starCounts && typeof data.starCounts === 'object') {
                const sc = data.starCounts as Record<string, unknown>;
                for (let s = 1; s <= 5; s++) {
                  const n = typeof sc[String(s)] === 'number' ? (sc[String(s)] as number) : 0;
                  if (n > 0) {
                    sum += s * n;
                    count += n;
                  }
                }
              }
            }
            return { sum, count };
          }, { sum: 0, count: 0 }),
          safeCount(async () => {
            const snap = await getDocs(
              query(collection(db, 'messes', messId, 'complaints'), limit(120))
            );
            return snap.docs.filter((d) => d.data().status === 'resolved').length;
          }, 0),
          safeCount(async () => {
            const snap = await getDocs(
              query(collection(db, 'messes', messId, 'exitSettlements'), limit(100))
            );
            return snap.docs.filter((d) => {
              const data = d.data();
              return data.status === 'confirmed' && (typeof data.dueAmount !== 'number' || data.dueAmount <= 0);
            }).length;
          }, 0),
        ]);

        managerMonthsTracked += mCount.total;
        managerMonthsClosedOnTime += mCount.closed;
        managerMembersHandledCount += memCount;
        managerFoodRatingSum += rAgg.sum;
        managerFoodRatingCount += rAgg.count;
        mgrComplaintsResolved += allC;
        mgrSettlementsClean += allExits;
        if (myPeriod?.status === 'left') {
          const cleanClosed = mCount.total === 0 || mCount.closed >= Math.max(0, mCount.total - 1);
          mgrHandoverClean = mgrHandoverClean === null ? cleanClosed : mgrHandoverClean && cleanClosed;
        }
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
    extraInput: {
      avgDepositDay: depositDayCount > 0 ? depositDaySum / depositDayCount : null,
      depositBefore10Pct:
        depositDayCount > 0 ? (depositBefore10Count / depositDayCount) * 100 : null,
      advanceRefundsCompleted,
      bazarMissedCount,
      bazarRejectedCount,
      mealOffPlannedCount,
      mealOffSuddenCount,
      guestMealsHosted,
      leavesCount,
      bestMemberBadgesCount,
      mgrComplaintsResolved,
      mgrSettlementsClean,
      mgrHandoverClean,
    },
  });

  // Persist automated report & public summary-only performanceBadges/{uid}
  await setDoc(doc(db, 'performanceReports', uid), {
    ...serializeMetrics(report),
    regeneratedAt: serverTimestamp(),
  }).catch((err) => {
    console.error('Save performanceReports failed:', err);
  });

  const badge = buildPublicBadgeFromReport(report);
  await setDoc(doc(db, 'performanceBadges', uid), {
    userId: badge.userId,
    userName: badge.userName ?? report.userName.slice(0, 100),
    badgeKey: badge.badgeKey,
    isNewUser: badge.isNewUser,
    managerReferenceCount: badge.managerReferenceCount,
    hasManagerRecord: badge.hasManagerRecord === true,
    verified: badge.verified === true,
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

function mapPublicBadge(uid: string, d: Record<string, unknown>): PublicPerformanceBadge {
  return {
    userId: uid,
    userName: typeof d.userName === 'string' ? d.userName : undefined,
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
    monthsStayed: typeof d.monthsStayed === 'number' ? d.monthsStayed : undefined,
    depositOnTimePct: numOrNull(d.depositOnTimePct),
    depositPattern: parseDepositPattern(d.depositPattern),
    bazarEntriesCount:
      typeof d.bazarEntriesCount === 'number' ? d.bazarEntriesCount : undefined,
    avgMealsPerMonth: numOrNull(d.avgMealsPerMonth),
    dutyReliabilityPct: numOrNull(d.dutyReliabilityPct),
    hasManagerRecord: d.hasManagerRecord === true,
    verified: d.verified === true,
    updatedAtMs: tsMs(d.updatedAt),
  };
}

export async function fetchPublicPerformanceSummary(
  uid: string
): Promise<PublicPerformanceBadge | null> {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, 'performanceBadges', uid));
    if (!snap.exists()) return null;
    return mapPublicBadge(uid, snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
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
        result[uid] = mapPublicBadge(uid, snap.data() as Record<string, unknown>);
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
      ...(normalizeMessExtra(d.extra) ? { extra: normalizeMessExtra(d.extra) } : {}),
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

  const [monthsStats, membersStats, ratingStats, exitsCount, totalBeds] = await Promise.all([
    safe(async () => {
      const snap = await getDocs(
        query(collection(db, 'messes', params.messId, 'months'), limit(60))
      );
      let closed = 0;
      const rates: Array<{ id: string; rate: number }> = [];
      for (const d of snap.docs) {
        const data = d.data();
        if (data.status === 'closed') closed++;
        const snapObj =
          data.snapshot && typeof data.snapshot === 'object'
            ? (data.snapshot as Record<string, unknown>)
            : null;
        const r =
          typeof snapObj?.mealRate === 'number' && snapObj.mealRate > 0
            ? snapObj.mealRate
            : typeof data.mealRate === 'number' && data.mealRate > 0
              ? data.mealRate
              : typeof data.finalMealRate === 'number' && data.finalMealRate > 0
                ? data.finalMealRate
                : null;
        if (r !== null) rates.push({ id: d.id, rate: r });
      }
      rates.sort((a, b) => a.id.localeCompare(b.id));
      const recent = rates.slice(-3);
      const older = rates.slice(0, Math.max(0, rates.length - 3)).slice(-3);
      const avg = (arr: typeof rates) =>
        arr.length > 0 ? Math.round(arr.reduce((s, x) => s + x.rate, 0) / arr.length) : null;
      return {
        total: snap.size,
        closed,
        avgMealRate: avg(recent),
        prevAvgMealRate: avg(older),
      };
    }, { total: 0, closed: 0, avgMealRate: null as number | null, prevAvgMealRate: null as number | null }),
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
        if (typeof data.sumStars === 'number' && typeof data.totalRatings === 'number') {
          sum += data.sumStars;
          count += data.totalRatings;
        } else if (typeof data.ratingSum === 'number' && typeof data.ratingCount === 'number') {
          sum += data.ratingSum;
          count += data.ratingCount;
        } else if (typeof data.average === 'number' && typeof data.count === 'number') {
          sum += data.average * data.count;
          count += data.count;
        } else if (data.starCounts && typeof data.starCounts === 'object') {
          const sc = data.starCounts as Record<string, unknown>;
          for (let s = 1; s <= 5; s++) {
            const n = typeof sc[String(s)] === 'number' ? (sc[String(s)] as number) : 0;
            if (n > 0) {
              sum += s * n;
              count += n;
            }
          }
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
    safe(async () => {
      const snap = await getDocs(
        query(collection(db, 'messes', params.messId, 'rooms'), limit(100))
      );
      if (snap.empty) return null;
      let beds = 0;
      for (const d of snap.docs) {
        const b = d.data().bedCount;
        if (typeof b === 'number' && b > 0) beds += Math.round(b);
      }
      return beds > 0 ? beds : null;
    }, null as number | null),
  ]);

  let mealRateTrend: MessPerformanceExtra['mealRateTrend'] = 'none';
  if (monthsStats.avgMealRate !== null && monthsStats.prevAvgMealRate !== null) {
    const diff = monthsStats.avgMealRate - monthsStats.prevAvgMealRate;
    mealRateTrend = Math.abs(diff) <= 3 ? 'stable' : diff > 0 ? 'up' : 'down';
  }

  const managerClosedPct =
    monthsStats.total > 0
      ? Math.min(100, Math.round((monthsStats.closed / monthsStats.total) * 100))
      : null;

  const extra: MessPerformanceExtra = {
    messAgeMonths: monthsStats.total,
    avgMealRate: monthsStats.avgMealRate,
    prevAvgMealRate: monthsStats.prevAvgMealRate,
    mealRateTrend,
    managerClosedPct,
    verified: monthsStats.closed >= 3 && (managerClosedPct ?? 0) >= 80,
    totalBeds,
    seatRoomHonest: totalBeds !== null ? membersStats <= totalBeds : null,
  };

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
    extra,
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
    extra,
    updatedAt: serverTimestamp(),
  });

  return report;
}
