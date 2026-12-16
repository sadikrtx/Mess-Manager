import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { normalizeBazarEntryDoc } from './bazarService';
import type { ComparisonPeriodSpec, RawPeriodDataset } from './comparisonEngine';
import { getMessMonthRange } from './dateUtils';
import { db, handleFirestoreError, OperationType } from './firebase';
import { normalizeDepositDoc, normalizeFixedCostDoc } from './financeService';
import { mealEntryKey, type MealEntry, type MealSettings } from './mealEngine';
import { fetchMealsForRange } from './mealService';
import type { MonthRecord } from './monthCloseEngine';

function isClosedSnapshotSpec(
  spec: ComparisonPeriodSpec,
  monthsByKey: ReadonlyMap<string, MonthRecord>
): boolean {
  if (spec.kind !== 'month' || !spec.monthKey) return false;
  const rec = monthsByKey.get(spec.monthKey);
  return Boolean(rec && rec.status === 'closed' && rec.snapshot);
}

/**
 * Loads raw datasets required for computing Period A & Period B comparisons.
 * - Skips live meal/ledger queries automatically when both periods are closed snapshots.
 * - Uses single-field range queries only (zero composite Firestore indexes required).
 */
export async function fetchComparisonDataset(params: {
  messId: string;
  specA: ComparisonPeriodSpec;
  specB: ComparisonPeriodSpec;
  monthStartDay: number;
  mealSettings: MealSettings;
  monthsByKey: ReadonlyMap<string, MonthRecord>;
}): Promise<RawPeriodDataset> {
  const { messId, specA, specB, monthStartDay, mealSettings, monthsByKey } = params;

  const closedA = isClosedSnapshotSpec(specA, monthsByKey);
  const closedB = isClosedSnapshotSpec(specB, monthsByKey);

  if (closedA && closedB) {
    return {
      mealEntriesByKey: new Map<string, MealEntry>(),
      bazarEntries: [],
      deposits: [],
      fixedCosts: [],
    };
  }

  const maxEndDate = specA.endDate >= specB.endDate ? specA.endDate : specB.endDate;
  const maxEndMonthKey = getMessMonthRange(maxEndDate, monthStartDay).monthKey;
  const candidateMonthKeys = [maxEndMonthKey];
  if (specA.monthKey) candidateMonthKeys.push(specA.monthKey);
  if (specB.monthKey) candidateMonthKeys.push(specB.monthKey);
  candidateMonthKeys.sort();
  const maxMonthKey = candidateMonthKeys[candidateMonthKeys.length - 1];

  try {
    const mealPromises: Promise<MealEntry[]>[] = [];
    if (!closedA) {
      mealPromises.push(
        fetchMealsForRange(messId, specA.startDate, specA.endDate, mealSettings)
      );
    }
    const sameSpan =
      specA.startDate === specB.startDate && specA.endDate === specB.endDate;
    if (!closedB && (!sameSpan || closedA)) {
      mealPromises.push(
        fetchMealsForRange(messId, specB.startDate, specB.endDate, mealSettings)
      );
    }

    const bazarQ = query(
      collection(db, 'messes', messId, 'bazar'),
      where('date', '<=', maxEndDate),
      limit(2500)
    );
    const depositsQ = query(
      collection(db, 'messes', messId, 'deposits'),
      where('date', '<=', maxEndDate),
      limit(2500)
    );
    const fixedQ = query(
      collection(db, 'messes', messId, 'fixedCosts'),
      where('monthKey', '<=', maxMonthKey),
      limit(1000)
    );

    const [mealLists, bazarSnap, depositSnap, fixedSnap] = await Promise.all([
      Promise.all(mealPromises),
      getDocs(bazarQ),
      getDocs(depositsQ),
      getDocs(fixedQ),
    ]);

    const mealEntriesByKey = new Map<string, MealEntry>();
    for (const list of mealLists) {
      for (const entry of list) {
        mealEntriesByKey.set(mealEntryKey(entry.date, entry.memberId), entry);
      }
    }

    const bazarEntries = bazarSnap.docs.map((d) =>
      normalizeBazarEntryDoc(d.id, d.data() as Record<string, unknown>)
    );
    const deposits = depositSnap.docs.map((d) =>
      normalizeDepositDoc(d.id, d.data() as Record<string, unknown>)
    );
    const fixedCosts = fixedSnap.docs.map((d) =>
      normalizeFixedCostDoc(d.id, d.data() as Record<string, unknown>)
    );

    return {
      mealEntriesByKey,
      bazarEntries,
      deposits,
      fixedCosts,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `messes/${messId}/comparison`);
  }
}
