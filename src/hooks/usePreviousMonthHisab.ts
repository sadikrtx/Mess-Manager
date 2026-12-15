import { useEffect, useMemo, useState } from 'react';
import { shiftMessMonth, type MessMonthRange } from '../lib/dateUtils';
import { computeHisab, type HisabComputationResult } from '../lib/hisabEngine';
import type { HisabRawSnapshot } from '../lib/hisabService';
import { mealEntryKey, type MealEntry } from '../lib/mealEngine';
import { fetchMealsForRange } from '../lib/mealService';
import type { MessMember, MessWithRole } from '../lib/messService';
import type { MonthRecord } from '../lib/monthCloseEngine';
import { buildFrozenHisabView } from '../lib/reportEngine';

const prevMealsCache = new Map<string, Map<string, MealEntry>>();

export interface PreviousMonthHisabState {
  prevRange: MessMonthRange;
  prevHisab: HisabComputationResult | null;
  prevIsClosed: boolean;
  loading: boolean;
}

/**
 * Shared hook to resolve the previous mess-month's হিসাব for comparison cards:
 * - Closed previous month: resolves instantly from its immutable MonthSnapshot (0 extra reads).
 * - Open previous month: fetches only that month's meal entries (cached) and runs the
 *   exact same `computeHisab` using `rawSnapshot`'s already-loaded cumulative bazar/deposits/fixedCosts.
 */
export function usePreviousMonthHisab(params: {
  mess: MessWithRole | null;
  monthRange: MessMonthRange;
  members: MessMember[];
  rawSnapshot: HisabRawSnapshot | null;
  monthsByKey: ReadonlyMap<string, MonthRecord>;
}): PreviousMonthHisabState {
  const { mess, monthRange, members, rawSnapshot, monthsByKey } = params;
  const messId = mess?.id ?? '';
  const monthStartDay = mess?.monthStartDay ?? 1;

  const prevRange = useMemo(
    () => shiftMessMonth(monthRange.startDate, monthStartDay, -1),
    [monthRange.startDate, monthStartDay]
  );

  const prevRecord = monthsByKey.get(prevRange.monthKey) ?? null;
  const prevIsClosed = Boolean(
    mess && prevRecord && prevRecord.status === 'closed' && prevRecord.snapshot
  );

  const cacheKey = `${messId}::${prevRange.monthKey}::${prevRange.startDate}::${prevRange.endDate}`;
  const [prevMeals, setPrevMeals] = useState<Map<string, MealEntry> | null>(() =>
    prevMealsCache.get(cacheKey) ?? null
  );
  const [loading, setLoading] = useState(false);

  // Check quickly whether open previous month has any financial activity in rawSnapshot
  const hasPrevFinancialData = useMemo(() => {
    if (prevIsClosed || !rawSnapshot) return false;
    const hasBazar = rawSnapshot.bazarUpToMonth.some(
      (b) =>
        b.status === 'approved' &&
        b.date >= prevRange.startDate &&
        b.date <= prevRange.endDate
    );
    if (hasBazar) return true;
    const hasDeposit = rawSnapshot.depositsUpToMonth.some(
      (d) =>
        d.status === 'confirmed' &&
        d.date >= prevRange.startDate &&
        d.date <= prevRange.endDate
    );
    if (hasDeposit) return true;
    const hasFixed = rawSnapshot.fixedCostsUpToMonth.some(
      (f) => f.status === 'confirmed' && f.monthKey === prevRange.monthKey
    );
    return hasFixed;
  }, [
    prevIsClosed,
    rawSnapshot,
    prevRange.startDate,
    prevRange.endDate,
    prevRange.monthKey,
  ]);

  useEffect(() => {
    if (!mess || prevIsClosed) {
      setLoading(false);
      return;
    }
    if (!hasPrevFinancialData) {
      setLoading(false);
      return;
    }

    const cached = prevMealsCache.get(cacheKey);
    if (cached) {
      setPrevMeals(cached);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    fetchMealsForRange(mess.id, prevRange.startDate, prevRange.endDate, mess.mealSettings)
      .then((list) => {
        if (!active) return;
        const map = new Map<string, MealEntry>();
        for (const item of list) {
          map.set(mealEntryKey(item.date, item.memberId), item);
        }
        prevMealsCache.set(cacheKey, map);
        setPrevMeals(map);
      })
      .catch((err) => {
        console.warn('Could not load previous month meals for comparison:', err);
        if (active) setPrevMeals(new Map());
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    mess,
    prevIsClosed,
    hasPrevFinancialData,
    cacheKey,
    prevRange.startDate,
    prevRange.endDate,
  ]);

  const prevHisab = useMemo<HisabComputationResult | null>(() => {
    if (!mess) return null;
    if (prevIsClosed && prevRecord?.snapshot) {
      return buildFrozenHisabView(prevRecord.snapshot, members, prevRange).view;
    }
    if (!rawSnapshot || !rawSnapshot.ready || !hasPrevFinancialData) {
      return null;
    }
    if (!prevMeals) {
      return null;
    }
    return computeHisab({
      members,
      monthRange: prevRange,
      mealSettings: mess.mealSettings,
      mealEntriesByKey: prevMeals,
      bazarUpToMonth: rawSnapshot.bazarUpToMonth,
      depositsUpToMonth: rawSnapshot.depositsUpToMonth,
      fixedCostsUpToMonth: rawSnapshot.fixedCostsUpToMonth,
      depositRequests: [],
      monthsByKey,
    });
  }, [
    mess,
    prevIsClosed,
    prevRecord,
    members,
    prevRange,
    rawSnapshot,
    hasPrevFinancialData,
    prevMeals,
    monthsByKey,
  ]);

  return {
    prevRange,
    prevHisab,
    prevIsClosed,
    loading,
  };
}
