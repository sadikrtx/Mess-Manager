import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import type { MessMonthRange } from './dateUtils';
import type { BazarEntry } from './bazarEngine';
import { normalizeBazarEntryDoc } from './bazarService';
import type {
  DepositEntry,
  DepositRequestEntry,
  FixedCostEntry,
} from './financeEngine';
import {
  normalizeDepositDoc,
  normalizeDepositRequestDoc,
  normalizeFixedCostDoc,
} from './financeService';
import {
  mealEntryKey,
  type MealEntry,
  type MealSettings,
} from './mealEngine';
import { normalizeMealEntryDoc } from './mealService';

export interface HisabRawSnapshot {
  mealEntriesByKey: Map<string, MealEntry>;
  bazarUpToMonth: BazarEntry[];
  depositsUpToMonth: DepositEntry[];
  fixedCostsUpToMonth: FixedCostEntry[];
  depositRequests: DepositRequestEntry[];
  /** True once all 5 listeners have emitted at least one snapshot */
  ready: boolean;
  /** Epoch ms when this snapshot was last synced from server / cached */
  savedAtMs?: number;
  /** True when hydrated purely from offline localStorage fallback */
  fromOfflineCache?: boolean;
}

const hisabCache = new Map<string, HisabRawSnapshot>();
const OFFLINE_HISAB_PREFIX = 'mm_hisab_cache_v1_';

function makeCacheKey(messId: string, monthRange: MessMonthRange): string {
  return `${messId}::${monthRange.monthKey}::${monthRange.startDate}::${monthRange.endDate}`;
}

function makeOfflineStorageKey(messId: string, monthRange: MessMonthRange): string {
  return `${OFFLINE_HISAB_PREFIX}${messId}_${monthRange.monthKey}`;
}

interface SerializedHisabCache {
  savedAtMs: number;
  startDate: string;
  endDate: string;
  meals: [string, MealEntry][];
  bazar: BazarEntry[];
  deposits: DepositEntry[];
  fixedCosts: FixedCostEntry[];
  depositRequests: DepositRequestEntry[];
}

function stripTimestamps<T>(obj: T): T {
  // Drop Firestore Timestamp objects cleanly so JSON round-tripping stays small & safe
  return JSON.parse(
    JSON.stringify(obj, (_key, value) => {
      if (value && typeof value === 'object' && 'seconds' in value && 'nanoseconds' in value) {
        return undefined;
      }
      return value;
    })
  ) as T;
}

function persistOfflineHisabSnapshot(
  messId: string,
  monthRange: MessMonthRange,
  snap: HisabRawSnapshot
): void {
  if (typeof window === 'undefined' || !snap.ready) return;
  try {
    const payload: SerializedHisabCache = {
      savedAtMs: snap.savedAtMs ?? Date.now(),
      startDate: monthRange.startDate,
      endDate: monthRange.endDate,
      meals: stripTimestamps(Array.from(snap.mealEntriesByKey.entries())),
      bazar: stripTimestamps(snap.bazarUpToMonth),
      deposits: stripTimestamps(snap.depositsUpToMonth),
      fixedCosts: stripTimestamps(snap.fixedCostsUpToMonth),
      depositRequests: stripTimestamps(snap.depositRequests),
    };
    localStorage.setItem(
      makeOfflineStorageKey(messId, monthRange),
      JSON.stringify(payload)
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadOfflineHisabSnapshot(
  messId: string,
  monthRange: MessMonthRange
): HisabRawSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(makeOfflineStorageKey(messId, monthRange));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SerializedHisabCache;
    if (!parsed || !Array.isArray(parsed.meals) || !Array.isArray(parsed.bazar)) {
      return null;
    }
    return {
      mealEntriesByKey: new Map(parsed.meals),
      bazarUpToMonth: parsed.bazar,
      depositsUpToMonth: Array.isArray(parsed.deposits) ? parsed.deposits : [],
      fixedCostsUpToMonth: Array.isArray(parsed.fixedCosts) ? parsed.fixedCosts : [],
      depositRequests: Array.isArray(parsed.depositRequests) ? parsed.depositRequests : [],
      ready: true,
      savedAtMs: typeof parsed.savedAtMs === 'number' ? parsed.savedAtMs : undefined,
      fromOfflineCache: true,
    };
  } catch {
    return null;
  }
}

export function getCachedHisabSnapshot(
  messId: string,
  monthRange: MessMonthRange
): HisabRawSnapshot | null {
  const mem = hisabCache.get(makeCacheKey(messId, monthRange));
  if (mem) return mem;
  const persisted = loadOfflineHisabSnapshot(messId, monthRange);
  if (persisted) {
    hisabCache.set(makeCacheKey(messId, monthRange), persisted);
  }
  return persisted;
}

/**
 * Subscribes in real time (Firestore onSnapshot) to all 5 collections needed for
 * a mess-month's হিসাব & shared fund balance:
 * 1. meals in [startDate, endDate]
 * 2. bazar with date <= endDate (gives both month bazar & cumulative fund bazar)
 * 3. deposits with date <= endDate (gives both month deposits & cumulative fund deposits)
 * 4. fixedCosts with monthKey <= monthKey (gives both month shares & cumulative fund fixed costs)
 * 5. depositRequests (for pending warning badges)
 *
 * Uses single-field range queries only — zero custom composite Firestore indexes required.
 * Caches latest snapshot per (messId, monthKey) for instant tab switches and updates live
 * whenever any bazar, deposit, fixed cost, or meal document changes.
 */
export function subscribeHisabMonthData(params: {
  messId: string;
  monthRange: MessMonthRange;
  mealSettings: MealSettings;
  onData: (snapshot: HisabRawSnapshot) => void;
  onError?: (error: unknown) => void;
}): Unsubscribe {
  const { messId, monthRange, mealSettings, onData, onError } = params;
  const cacheKey = makeCacheKey(messId, monthRange);
  const cached = hisabCache.get(cacheKey);

  let mealEntriesByKey: Map<string, MealEntry> = cached
    ? new Map(cached.mealEntriesByKey)
    : new Map();
  let bazarUpToMonth: BazarEntry[] = cached ? cached.bazarUpToMonth : [];
  let depositsUpToMonth: DepositEntry[] = cached ? cached.depositsUpToMonth : [];
  let fixedCostsUpToMonth: FixedCostEntry[] = cached
    ? cached.fixedCostsUpToMonth
    : [];
  let depositRequests: DepositRequestEntry[] = cached
    ? cached.depositRequests
    : [];

  const loaded = {
    meals: Boolean(cached),
    bazar: Boolean(cached),
    deposits: Boolean(cached),
    fixedCosts: Boolean(cached),
    requests: Boolean(cached),
  };

  let active = true;

  const emit = () => {
    if (!active) return;
    const ready =
      loaded.meals &&
      loaded.bazar &&
      loaded.deposits &&
      loaded.fixedCosts &&
      loaded.requests;

    const fromServer =
      loaded.meals &&
      loaded.bazar &&
      loaded.deposits &&
      loaded.fixedCosts &&
      loaded.requests;

    const nowMs = Date.now();
    const snap: HisabRawSnapshot = {
      mealEntriesByKey,
      bazarUpToMonth,
      depositsUpToMonth,
      fixedCostsUpToMonth,
      depositRequests,
      ready,
      savedAtMs: ready ? nowMs : cached?.savedAtMs,
      fromOfflineCache: false,
    };

    if (fromServer) {
      hisabCache.set(cacheKey, snap);
      if (typeof navigator === 'undefined' || navigator.onLine) {
        persistOfflineHisabSnapshot(messId, monthRange, snap);
      }
    }
    // Never emit partial first-load data: views would render false ৳0 rows.
    // Cached snapshots may emit immediately; live updates emit when ready.
    if (ready || cached) {
      onData(snap);
    }
  };

  // Emit cached data immediately so switching tabs renders in <10ms
  if (cached) {
    emit();
  }

  const handleErr = (label: string) => (err: unknown) => {
    console.error(`Hisab live listener error (${label}):`, err);
    if (active && onError) {
      onError(err);
    }
  };

  // 1. Meals in selected month
  const mealsQ = query(
    collection(db, 'messes', messId, 'meals'),
    where('date', '>=', monthRange.startDate),
    where('date', '<=', monthRange.endDate),
    limit(2000)
  );
  const unsubMeals = onSnapshot(
    mealsQ,
    (snap) => {
      const nextMap = new Map<string, MealEntry>();
      for (const d of snap.docs) {
        const normalized = normalizeMealEntryDoc(
          d.id,
          d.data() as Record<string, unknown>,
          mealSettings
        );
        if (normalized) {
          nextMap.set(mealEntryKey(normalized.date, normalized.memberId), normalized);
        }
      }
      mealEntriesByKey = nextMap;
      loaded.meals = true;
      emit();
    },
    handleErr('meals')
  );

  // 2. Bazar up to monthEnd
  const bazarQ = query(
    collection(db, 'messes', messId, 'bazar'),
    where('date', '<=', monthRange.endDate),
    limit(1500)
  );
  const unsubBazar = onSnapshot(
    bazarQ,
    (snap) => {
      bazarUpToMonth = snap.docs.map((d) =>
        normalizeBazarEntryDoc(d.id, d.data() as Record<string, unknown>)
      );
      loaded.bazar = true;
      emit();
    },
    handleErr('bazar')
  );

  // 3. Deposits up to monthEnd
  const depositsQ = query(
    collection(db, 'messes', messId, 'deposits'),
    where('date', '<=', monthRange.endDate),
    limit(1500)
  );
  const unsubDeposits = onSnapshot(
    depositsQ,
    (snap) => {
      depositsUpToMonth = snap.docs.map((d) =>
        normalizeDepositDoc(d.id, d.data() as Record<string, unknown>)
      );
      loaded.deposits = true;
      emit();
    },
    handleErr('deposits')
  );

  // 4. Fixed costs up to monthKey
  const fixedQ = query(
    collection(db, 'messes', messId, 'fixedCosts'),
    where('monthKey', '<=', monthRange.monthKey),
    limit(600)
  );
  const unsubFixed = onSnapshot(
    fixedQ,
    (snap) => {
      fixedCostsUpToMonth = snap.docs.map((d) =>
        normalizeFixedCostDoc(d.id, d.data() as Record<string, unknown>)
      );
      loaded.fixedCosts = true;
      emit();
    },
    handleErr('fixedCosts')
  );

  // 5. Deposit requests (for pending warnings)
  const requestsQ = query(
    collection(db, 'messes', messId, 'depositRequests'),
    limit(200)
  );
  const unsubRequests = onSnapshot(
    requestsQ,
    (snap) => {
      depositRequests = snap.docs.map((d) =>
        normalizeDepositRequestDoc(d.id, d.data() as Record<string, unknown>)
      );
      loaded.requests = true;
      emit();
    },
    handleErr('depositRequests')
  );

  return () => {
    active = false;
    unsubMeals();
    unsubBazar();
    unsubDeposits();
    unsubFixed();
    unsubRequests();
  };
}
