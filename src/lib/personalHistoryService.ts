import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
import { formatMonthYearLabel, getTodayDhakaYMD, isValidYMD } from './dateUtils';
import { normalizeBazarEntryDoc } from './bazarService';
import type { BazarEntry } from './bazarEngine';
import {
  normalizeDepositDoc,
  normalizeFixedCostDoc,
} from './financeService';
import type { DepositEntry, FixedCostEntry } from './financeEngine';
import { normalizeMealEntryDoc } from './mealService';
import {
  computeEntryTotalWeight,
  normalizeMealSettings,
  type MealEntry,
  type MealSettings,
} from './mealEngine';
import { normalizeMonthRecordDoc } from './monthCloseService';
import type { MonthRecord } from './monthCloseEngine';
import { normalizeExitSettlementDoc } from './exitSettlementService';
import type { ExitSettlementRecord } from './exitSettlementEngine';
import { normalizeAdvanceEntryDoc } from './advanceService';
import type { AdvanceEntry } from './advanceEngine';
import type { MembershipPeriodRecord } from './membershipPeriodEngine';
import type { MessWithRole } from './messService';
import {
  buildPersonalTimelineEntries,
  computePersonalCrossMessAnalytics,
  type PersonalCrossMessAnalytics,
  type PersonalMonthPoint,
  type PersonalTimelineEntry,
} from './personalHistoryEngine';

export interface PastMessArchiveData {
  messId: string;
  messName: string;
  area: string;
  isMessClosed: boolean;
  monthStartDay: number;
  mealSettings: MealSettings;
  joinDate: string;
  leaveDate: string;
  myMeals: MealEntry[];
  myBazar: BazarEntry[];
  myDeposits: DepositEntry[];
  myAdvanceEntries: AdvanceEntry[];
  sharedMonths: MonthRecord[];
  sharedFixedCosts: FixedCostEntry[];
  mySettlements: ExitSettlementRecord[];
  latestSettlement: ExitSettlementRecord | null;
}

function monthKeyOf(ymd: string): string {
  return isValidYMD(ymd) ? ymd.slice(0, 7) : getTodayDhakaYMD().slice(0, 7);
}

/**
 * Loads strictly bounded READ-ONLY archive data for a past mess period:
 * - Own meals / bazar / deposits with date <= leaveDate (never post-leave!)
 * - Own advanceEntries and own exitSettlements
 * - Shared closed month summaries & fixedCosts overlapping [joinDate, leaveDate]
 * Never fetches other members' private balances or chat messages.
 */
export async function fetchPastMessArchiveData(params: {
  messId: string;
  uid: string;
  fallbackJoinDate?: string;
  fallbackLeaveDate?: string;
}): Promise<PastMessArchiveData> {
  const { messId, uid } = params;

  const [messSnap, memberSnap] = await Promise.all([
    getDoc(doc(db, 'messes', messId)),
    getDoc(doc(db, 'messes', messId, 'members', uid)),
  ]);

  if (!messSnap.exists() || !memberSnap.exists()) {
    throw new Error('আর্কাইভ মেসের তথ্য পাওয়া যায়নি।');
  }

  const messData = messSnap.data();
  const memberData = memberSnap.data();
  const mealSettings = normalizeMealSettings(messData.mealSettings);
  const joinDate = isValidYMD(params.fallbackJoinDate as string)
    ? (params.fallbackJoinDate as string)
    : isValidYMD(memberData.joinDate as string)
      ? (memberData.joinDate as string)
      : getTodayDhakaYMD();
  const leaveDate = isValidYMD(params.fallbackLeaveDate as string)
    ? (params.fallbackLeaveDate as string)
    : isValidYMD(memberData.leaveDate as string)
      ? (memberData.leaveDate as string)
      : getTodayDhakaYMD();

  const joinMonth = monthKeyOf(joinDate);
  const leaveMonth = monthKeyOf(leaveDate);

  const myIds = new Set<string>([uid]);
  if (typeof memberData.previousMemberId === 'string' && memberData.previousMemberId) {
    myIds.add(memberData.previousMemberId);
  }

  const safeGet = async <T,>(fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await fn();
    } catch {
      return fallback;
    }
  };

  const [
    mealsList,
    bazarList,
    depositsList,
    advList,
    monthsList,
    fixedList,
    settlementsList,
  ] = await Promise.all([
    safeGet(async () => {
      const snap = await getDocs(
        query(
          collection(db, 'messes', messId, 'meals'),
          where('memberId', '==', uid),
          where('date', '>=', joinDate),
          where('date', '<=', leaveDate),
          limit(500)
        )
      );
      return snap.docs
        .map((d) => normalizeMealEntryDoc(d.id, d.data() as Record<string, unknown>, mealSettings))
        .filter((x): x is MealEntry => x !== null && x.date <= leaveDate)
        .sort((a, b) => b.date.localeCompare(a.date));
    }, []),
    safeGet(async () => {
      const snap = await getDocs(
        query(
          collection(db, 'messes', messId, 'bazar'),
          where('memberId', '==', uid),
          where('date', '>=', joinDate),
          where('date', '<=', leaveDate),
          limit(400)
        )
      );
      return snap.docs
        .map((d) => normalizeBazarEntryDoc(d.id, d.data() as Record<string, unknown>))
        .filter((b) => b.status === 'approved' && b.date <= leaveDate)
        .sort((a, b) => b.date.localeCompare(a.date));
    }, []),
    safeGet(async () => {
      const snap = await getDocs(
        query(
          collection(db, 'messes', messId, 'deposits'),
          where('memberId', '==', uid),
          where('date', '>=', joinDate),
          where('date', '<=', leaveDate),
          limit(400)
        )
      );
      return snap.docs
        .map((d) => normalizeDepositDoc(d.id, d.data() as Record<string, unknown>))
        .filter((dep) => dep.status === 'confirmed' && dep.date <= leaveDate)
        .sort((a, b) => b.date.localeCompare(a.date));
    }, []),
    safeGet(async () => {
      const snap = await getDocs(
        query(
          collection(db, 'messes', messId, 'advanceEntries'),
          where('memberUid', '==', uid),
          limit(100)
        )
      );
      return snap.docs
        .map((d) => normalizeAdvanceEntryDoc(d.id, messId, d.data() as Record<string, unknown>))
        .filter((a): a is AdvanceEntry => a !== null && a.date <= leaveDate)
        .sort((a, b) => b.date.localeCompare(a.date));
    }, []),
    safeGet(async () => {
      const snap = await getDocs(
        query(
          collection(db, 'messes', messId, 'months'),
          where('monthKey', '>=', joinMonth),
          where('monthKey', '<=', leaveMonth),
          limit(60)
        )
      );
      return snap.docs
        .map((d) => normalizeMonthRecordDoc(d.id, d.data() as Record<string, unknown>))
        .filter((m) => m.monthKey >= joinMonth && m.monthKey <= leaveMonth)
        .sort((a, b) => b.monthKey.localeCompare(a.monthKey));
    }, []),
    safeGet(async () => {
      const snap = await getDocs(
        query(
          collection(db, 'messes', messId, 'fixedCosts'),
          where('monthKey', '>=', joinMonth),
          where('monthKey', '<=', leaveMonth),
          limit(200)
        )
      );
      return snap.docs
        .map((d) => normalizeFixedCostDoc(d.id, d.data() as Record<string, unknown>))
        .filter(
          (fc) =>
            fc.status === 'confirmed' &&
            fc.monthKey >= joinMonth &&
            fc.monthKey <= leaveMonth
        )
        .sort((a, b) => b.monthKey.localeCompare(a.monthKey));
    }, []),
    safeGet(async () => {
      const snap = await getDocs(
        query(
          collection(db, 'messes', messId, 'exitSettlements'),
          where('memberUid', '==', uid),
          limit(30)
        )
      );
      return snap.docs
        .map((d) =>
          normalizeExitSettlementDoc(d.id, messId, d.data() as Record<string, unknown>)
        )
        .filter(
          (s): s is ExitSettlementRecord =>
            s !== null && (s.memberUid === uid || myIds.has(s.memberId))
        )
        .sort((a, b) => b.confirmedAtMs - a.confirmedAtMs);
    }, []),
  ]);

  const latestSettlement =
    settlementsList.find(
      (s) => s.status === 'confirmed' && s.leaveDate <= leaveDate
    ) ??
    settlementsList.find((s) => s.status === 'confirmed') ??
    null;

  return {
    messId,
    messName: String(messData.name ?? 'মেস'),
    area: typeof messData.area === 'string' ? messData.area : '',
    isMessClosed: messData.closed === true,
    monthStartDay:
      typeof messData.monthStartDay === 'number' ? messData.monthStartDay : 1,
    mealSettings,
    joinDate,
    leaveDate,
    myMeals: mealsList,
    myBazar: bazarList,
    myDeposits: depositsList,
    myAdvanceEntries: advList,
    sharedMonths: monthsList,
    sharedFixedCosts: fixedList,
    mySettlements: settlementsList,
    latestSettlement,
  };
}

/**
 * Loads cross-mess personal history & analytics across ALL membership periods (current + past).
 * Uses real Firestore data only; never invents values for missing periods.
 */
export async function fetchPersonalCrossMessHistory(params: {
  uid: string;
  messes: ReadonlyArray<MessWithRole>;
  periods: ReadonlyArray<MembershipPeriodRecord>;
  lang?: 'bn' | 'en';
}): Promise<{
  timeline: PersonalTimelineEntry[];
  monthlyPoints: PersonalMonthPoint[];
  analytics: PersonalCrossMessAnalytics;
}> {
  const { uid, messes, periods, lang = 'bn' } = params;
  const todayYMD = getTodayDhakaYMD();

  // Merge any mess missing from membershipPeriods so active/newly-approved messes
  // and current-month live meals/deposits are never dropped when older periods exist.
  const effectivePeriods: MembershipPeriodRecord[] = [...periods];
  for (const m of messes) {
    const hasMatchingPeriod = effectivePeriods.some(
      (p) => p.messId === m.id && (m.myStatus !== 'active' || p.status === 'active')
    );
    if (!hasMatchingPeriod) {
      effectivePeriods.push({
        id: `legacy_${m.id}_${m.myJoinDate || 'start'}`,
        userId: uid,
        messId: m.id,
        messName: m.name,
        area: m.area,
        role: m.myRole === 'manager' ? 'manager' : m.myIsHelper ? 'co-manager' : 'member',
        joinDate: m.myJoinDate || todayYMD,
        leaveDate: m.myStatus === 'left' ? m.myLeaveDate || todayYMD : null,
        status: m.myStatus,
        createdAtMs: 0,
        updatedAtMs: 0,
      });
    }
  }

  const distinctMessIds = Array.from(new Set(effectivePeriods.map((p) => p.messId)));
  const closedMessIds = new Set<string>(
    messes.filter((m) => m.closed === true).map((m) => m.id)
  );

  const allSettlements: ExitSettlementRecord[] = [];
  const monthlyPoints: PersonalMonthPoint[] = [];

  await Promise.all(
    distinctMessIds.map(async (messId) => {
      const messPeriods = effectivePeriods.filter((p) => p.messId === messId);
      const messMeta = messes.find((m) => m.id === messId);
      let mealSettings = messMeta?.mealSettings ?? normalizeMealSettings(null);

      try {
        const mSnap = await getDoc(doc(db, 'messes', messId));
        if (mSnap.exists()) {
          if (mSnap.data().closed === true) closedMessIds.add(messId);
          mealSettings = normalizeMealSettings(mSnap.data().mealSettings);
        }
      } catch {
        // Ignore
      }

      // Own settlements
      try {
        const sSnap = await getDocs(
          query(
            collection(db, 'messes', messId, 'exitSettlements'),
            where('memberUid', '==', uid),
            limit(20)
          )
        );
        for (const d of sSnap.docs) {
          const norm = normalizeExitSettlementDoc(
            d.id,
            messId,
            d.data() as Record<string, unknown>
          );
          if (norm) allSettlements.push(norm);
        }
      } catch {
        // Ignore
      }

      const currentMonthStart = `${todayYMD.slice(0, 7)}-01`;

      // Per-period monthly aggregation (never merges separate rejoin periods!)
      for (const period of messPeriods) {
        const endDate = period.leaveDate ?? todayYMD;
        // For active periods, always cover at least the start of the current month
        // so real current-month meals/deposits added earlier in the month are counted.
        const queryStartDate =
          period.status === 'active' && period.joinDate > currentMonthStart
            ? currentMonthStart
            : period.joinDate;
        const joinMonth = monthKeyOf(queryStartDate);
        const endMonth = monthKeyOf(endDate);

        const bucketByMonth = new Map<
          string,
          {
            meals: number;
            mealRate: number | null;
            mealCost: number;
            fixedShare: number;
            fines: number;
            deposits: number;
            ownBazar: number;
            isClosed: boolean;
          }
        >();

        const ensureBucket = (mk: string) => {
          let b = bucketByMonth.get(mk);
          if (!b) {
            b = {
              meals: 0,
              mealRate: null,
              mealCost: 0,
              fixedShare: 0,
              fines: 0,
              deposits: 0,
              ownBazar: 0,
              isClosed: false,
            };
            bucketByMonth.set(mk, b);
          }
          return b;
        };

        // 1. Own meals inside [queryStartDate, endDate]
        try {
          const mealsSnap = await getDocs(
            query(
              collection(db, 'messes', messId, 'meals'),
              where('memberId', '==', uid),
              where('date', '>=', queryStartDate),
              where('date', '<=', endDate),
              limit(600)
            )
          );
          for (const d of mealsSnap.docs) {
            const norm = normalizeMealEntryDoc(
              d.id,
              d.data() as Record<string, unknown>,
              mealSettings
            );
            if (!norm || norm.date > endDate) continue;
            const mk = norm.date.slice(0, 7);
            const b = ensureBucket(mk);
            b.meals += computeEntryTotalWeight(norm);
          }
        } catch {
          // Ignore
        }

        // 2. Own deposits inside [queryStartDate, endDate]
        try {
          const depSnap = await getDocs(
            query(
              collection(db, 'messes', messId, 'deposits'),
              where('memberId', '==', uid),
              where('date', '>=', queryStartDate),
              where('date', '<=', endDate),
              limit(400)
            )
          );
          for (const d of depSnap.docs) {
            const dep = normalizeDepositDoc(d.id, d.data() as Record<string, unknown>);
            if (dep.status !== 'confirmed' || dep.date > endDate) continue;
            const mk = dep.date.slice(0, 7);
            ensureBucket(mk).deposits += dep.amount;
          }
        } catch {
          // Ignore
        }

        // 3. Own bazar inside [queryStartDate, endDate]
        try {
          const bazSnap = await getDocs(
            query(
              collection(db, 'messes', messId, 'bazar'),
              where('memberId', '==', uid),
              where('date', '>=', queryStartDate),
              where('date', '<=', endDate),
              limit(400)
            )
          );
          for (const d of bazSnap.docs) {
            const bz = normalizeBazarEntryDoc(d.id, d.data() as Record<string, unknown>);
            if (bz.status !== 'approved' || bz.date > endDate) continue;
            if (bz.source === 'own') {
              ensureBucket(bz.date.slice(0, 7)).ownBazar += bz.amount;
            }
          }
        } catch {
          // Ignore
        }

        // 4. Shared closed month snapshots (exact match for own frozen numbers!)
        try {
          const monthsSnap = await getDocs(
            query(
              collection(db, 'messes', messId, 'months'),
              where('monthKey', '>=', joinMonth),
              where('monthKey', '<=', endMonth),
              limit(60)
            )
          );
          for (const d of monthsSnap.docs) {
            const rec = normalizeMonthRecordDoc(d.id, d.data() as Record<string, unknown>);
            if (rec.status !== 'closed' || !rec.snapshot) continue;
            const b = ensureBucket(rec.monthKey);
            b.isClosed = true;
            b.mealRate = rec.snapshot.mealRate;
            const myRow = rec.snapshot.members.find((row) => row.memberId === uid);
            if (myRow) {
              b.meals = myRow.meals;
              b.mealCost = Math.round(myRow.mealCost);
              b.fixedShare = Math.round(myRow.fixedShare);
              b.fines = Math.round(myRow.fineTotal ?? 0);
              b.deposits = Math.round(myRow.deposits);
              b.ownBazar = Math.round(myRow.ownPocketBazar);
            }
          }
        } catch {
          // Ignore
        }

        // Also pull matching settlement slip values for exit month if not closed yet
        const matchedSettlement = allSettlements.find(
          (s) =>
            s.messId === messId &&
            s.status === 'confirmed' &&
            s.leaveDate === period.leaveDate
        );
        if (matchedSettlement && matchedSettlement.monthKey) {
          const b = ensureBucket(matchedSettlement.monthKey);
          if (!b.isClosed) {
            b.mealRate = matchedSettlement.mealRateUpToToday || b.mealRate;
            b.meals = matchedSettlement.mealsUpToLeave;
            b.mealCost = Math.round(matchedSettlement.mealCost);
            b.fixedShare = Math.round(matchedSettlement.fixedShare);
            b.fines = Math.round(matchedSettlement.finesTotal);
          }
        }

        for (const [monthKey, b] of bucketByMonth.entries()) {
          const totalPersonalCost = Math.round(b.mealCost + b.fixedShare + b.fines);
          monthlyPoints.push({
            key: `${period.id}:${monthKey}`,
            periodId: period.id,
            messId,
            messName: period.messName || messMeta?.name || 'মেস',
            area: period.area || messMeta?.area || '',
            monthKey,
            label: formatMonthYearLabel(monthKey, lang),
            meals: Math.round(b.meals * 100) / 100,
            mealRate: b.mealRate,
            mealCost: Math.round(b.mealCost),
            fixedShare: Math.round(b.fixedShare),
            fines: Math.round(b.fines),
            deposits: Math.round(b.deposits),
            ownBazar: Math.round(b.ownBazar),
            totalPersonalCost,
            isClosed: b.isClosed,
          });
        }
      }
    })
  );

  const timeline = buildPersonalTimelineEntries({
    periods: effectivePeriods,
    settlements: allSettlements,
    monthlyPoints,
    closedMessIds,
    todayYMD,
  });

  const analytics = computePersonalCrossMessAnalytics({
    timeline,
    monthlyPoints,
  });

  return { timeline, monthlyPoints, analytics };
}
