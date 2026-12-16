import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { formatTaka } from './bazarEngine';
import { formatMealRate, type HisabComputationResult } from './hisabEngine';
import type { FixedCostCategory } from './financeEngine';
import {
  buildMonthSnapshotFromHisab,
  canReopenMonth,
  getNextMonthKey,
  LOCKED_MONTH_TOAST,
  validateReopenReason,
  type MonthHistoryVersion,
  type MonthRecord,
  type MonthSnapshot,
  type MonthSnapshotMember,
  type SettlementChoice,
} from './monthCloseEngine';
import { queueAuditLogInBatch } from './auditService';

const monthsCache = new Map<string, Map<string, MonthRecord>>();

function normalizeSnapshotMember(raw: unknown): MonthSnapshotMember | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const memberId = String(obj.memberId ?? '');
  if (!memberId) return null;

  const rawBreakdown = Array.isArray(obj.fixedBreakdown)
    ? obj.fixedBreakdown
    : [];
  const fixedBreakdown = rawBreakdown
    .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
    .map((b) => ({
      costId: String(b.costId ?? ''),
      category: String(b.category ?? 'other') as FixedCostCategory,
      title: String(b.title ?? ''),
      share: typeof b.share === 'number' && Number.isFinite(b.share) ? b.share : 0,
    }));

  const meals = typeof obj.meals === 'number' ? obj.meals : 0;
  const guestMeals = typeof obj.guestMeals === 'number' ? obj.guestMeals : 0;
  const ownMeals =
    typeof obj.ownMeals === 'number'
      ? obj.ownMeals
      : Math.max(0, Math.round((meals - guestMeals) * 100) / 100);
  const mealCost = typeof obj.mealCost === 'number' ? obj.mealCost : 0;
  const guestMealCost =
    typeof obj.guestMealCost === 'number' ? obj.guestMealCost : 0;
  const ownMealCost =
    typeof obj.ownMealCost === 'number'
      ? obj.ownMealCost
      : Math.max(0, mealCost - guestMealCost);

  return {
    memberId,
    memberName: String(obj.memberName ?? 'সদস্য'),
    isOffline: Boolean(obj.isOffline),
    memberStatus: obj.memberStatus === 'left' ? 'left' : 'active',
    ownMeals,
    guestMeals,
    meals,
    ownMealCost,
    guestMealCost,
    mealCost,
    fixedShare: typeof obj.fixedShare === 'number' ? obj.fixedShare : 0,
    fineTotal: typeof obj.fineTotal === 'number' ? obj.fineTotal : 0,
    fixedBreakdown,
    deposits: typeof obj.deposits === 'number' ? obj.deposits : 0,
    ownPocketBazar:
      typeof obj.ownPocketBazar === 'number' ? obj.ownPocketBazar : 0,
    ownFixedPaid: typeof obj.ownFixedPaid === 'number' ? obj.ownFixedPaid : 0,
    openingBalance:
      typeof obj.openingBalance === 'number' ? obj.openingBalance : 0,
    totalCost: typeof obj.totalCost === 'number' ? obj.totalCost : 0,
    totalCredit: typeof obj.totalCredit === 'number' ? obj.totalCredit : 0,
    balance: typeof obj.balance === 'number' ? obj.balance : 0,
    settlement: obj.settlement === 'carry' ? 'carry' : 'settled',
    ...(typeof obj.settledAmount === 'number'
      ? { settledAmount: obj.settledAmount }
      : {}),
    ...(typeof obj.unsettledBalance === 'number'
      ? { unsettledBalance: obj.unsettledBalance }
      : {}),
  };
}

function normalizeSnapshot(raw: unknown): MonthSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawMembers = Array.isArray(obj.members) ? obj.members : [];
  const members = rawMembers
    .map(normalizeSnapshotMember)
    .filter((m): m is MonthSnapshotMember => m !== null);

  return {
    totalBazar: typeof obj.totalBazar === 'number' ? obj.totalBazar : 0,
    fundBazar: typeof obj.fundBazar === 'number' ? obj.fundBazar : 0,
    ownBazar: typeof obj.ownBazar === 'number' ? obj.ownBazar : 0,
    totalMeals: typeof obj.totalMeals === 'number' ? obj.totalMeals : 0,
    mealRate:
      typeof obj.mealRate === 'number' && Number.isFinite(obj.mealRate)
        ? obj.mealRate
        : null,
    totalFixed: typeof obj.totalFixed === 'number' ? obj.totalFixed : 0,
    monthDeposits:
      typeof obj.monthDeposits === 'number' ? obj.monthDeposits : 0,
    fundBalance: typeof obj.fundBalance === 'number' ? obj.fundBalance : 0,
    totalPabe: typeof obj.totalPabe === 'number' ? obj.totalPabe : 0,
    totalDibe: typeof obj.totalDibe === 'number' ? obj.totalDibe : 0,
    members,
  };
}

function normalizeHistoryVersion(raw: unknown): MonthHistoryVersion | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const snapshot = normalizeSnapshot(obj.snapshot);
  if (!snapshot) return null;

  return {
    version: typeof obj.version === 'number' ? obj.version : 1,
    closedAtMs: typeof obj.closedAtMs === 'number' ? obj.closedAtMs : 0,
    closedByName: String(obj.closedByName ?? 'ম্যানেজার'),
    snapshot,
    reopenedAtMs:
      typeof obj.reopenedAtMs === 'number' ? obj.reopenedAtMs : null,
    reopenReason:
      typeof obj.reopenReason === 'string' && obj.reopenReason.trim()
        ? obj.reopenReason.trim()
        : null,
  };
}

export function normalizeMonthRecordDoc(
  docId: string,
  data: Record<string, unknown>
): MonthRecord {
  const rawHistory = Array.isArray(data.history) ? data.history : [];
  const history = rawHistory
    .map(normalizeHistoryVersion)
    .filter((h): h is MonthHistoryVersion => h !== null);

  return {
    monthKey: String(data.monthKey ?? docId),
    status: data.status === 'closed' ? 'closed' : 'open',
    closedAt: (data.closedAt as Timestamp | null | undefined) ?? null,
    closedBy: typeof data.closedBy === 'string' ? data.closedBy : null,
    closedByName:
      typeof data.closedByName === 'string' ? data.closedByName : null,
    snapshot: normalizeSnapshot(data.snapshot),
    version: typeof data.version === 'number' ? data.version : 1,
    reopenReason:
      typeof data.reopenReason === 'string' && data.reopenReason.trim()
        ? data.reopenReason.trim()
        : null,
    reopenedAt: (data.reopenedAt as Timestamp | null | undefined) ?? null,
    reopenedBy: typeof data.reopenedBy === 'string' ? data.reopenedBy : null,
    history,
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
  };
}

export function getCachedMessMonths(messId: string): Map<string, MonthRecord> {
  return monthsCache.get(messId) ?? new Map();
}

/**
 * Subscribes live to /messes/{messId}/months so lock banners, carry-forward opening balances,
 * and closed snapshots update immediately across all tabs.
 */
export function subscribeMessMonths(
  messId: string,
  onData: (monthsByKey: Map<string, MonthRecord>) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const cached = monthsCache.get(messId);
  if (cached) {
    onData(new Map(cached));
  }

  const q = query(collection(db, 'messes', messId, 'months'), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const map = new Map<string, MonthRecord>();
      for (const d of snap.docs) {
        map.set(
          d.id,
          normalizeMonthRecordDoc(d.id, d.data() as Record<string, unknown>)
        );
      }
      monthsCache.set(messId, map);
      onData(new Map(map));
    },
    (err) => {
      console.error('Months listener error:', err);
      if (onError) onError(err);
    }
  );
}

/**
 * Checks whether a mess-month is currently open (app-level pre-flight guard before writes;
 * Firestore rules independently enforce the same lock on every write).
 */
export async function assertMonthOpen(
  messId: string,
  monthKey: string
): Promise<void> {
  const cached = monthsCache.get(messId)?.get(monthKey);
  if (cached?.status === 'closed') {
    throw new Error(LOCKED_MONTH_TOAST);
  }
  const snap = await getDoc(doc(db, 'messes', messId, 'months', monthKey));
  if (snap.exists() && snap.data()?.status === 'closed') {
    throw new Error(LOCKED_MONTH_TOAST);
  }
}

/**
 * Closes a mess-month atomically (creates v1 or increments to v2+ on re-close)
 * and appends a `type: 'month'` audit log entry in the same writeBatch.
 */
export async function closeMonth(params: {
  messId: string;
  monthKey: string;
  monthLabel: string;
  managerUid: string;
  managerName: string;
  hisab: HisabComputationResult;
  settlementsByMemberId: Record<string, SettlementChoice>;
  defaultSettlement: SettlementChoice;
  existingRecord: MonthRecord | null;
  remainingByMemberId?: ReadonlyMap<string, number>;
}): Promise<number> {
  const {
    messId,
    monthKey,
    monthLabel,
    managerUid,
    managerName,
    hisab,
    settlementsByMemberId,
    defaultSettlement,
    existingRecord,
    remainingByMemberId,
  } = params;

  if (hisab.isEmptyMonth) {
    throw new Error('এই মাসে কোনো হিসাব নেই।');
  }
  if (existingRecord?.status === 'closed') {
    throw new Error('এই মাস আগেই বন্ধ করা হয়েছে।');
  }

  const snapshot = buildMonthSnapshotFromHisab(
    hisab,
    settlementsByMemberId,
    defaultSettlement,
    remainingByMemberId
  );
  const nextVersion = existingRecord ? existingRecord.version + 1 : 1;
  const cleanName = managerName.trim().slice(0, 100) || 'ম্যানেজার';

  const newHistoryEntry: MonthHistoryVersion = {
    version: nextVersion,
    closedAtMs: Date.now(),
    closedByName: cleanName,
    snapshot,
    reopenedAtMs: null,
    reopenReason: null,
  };

  const nextHistory = existingRecord
    ? [...existingRecord.history, newHistoryEntry]
    : [newHistoryEntry];

  const monthRef = doc(db, 'messes', messId, 'months', monthKey);
  const path = `messes/${messId}/months/${monthKey}`;

  try {
    const batch = writeBatch(db);
    if (!existingRecord) {
      batch.set(monthRef, {
        monthKey,
        status: 'closed',
        closedAt: serverTimestamp(),
        closedBy: managerUid,
        closedByName: cleanName,
        snapshot,
        version: 1,
        reopenReason: null,
        reopenedAt: null,
        reopenedBy: null,
        history: nextHistory,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(monthRef, {
        status: 'closed',
        closedAt: serverTimestamp(),
        closedBy: managerUid,
        closedByName: cleanName,
        snapshot,
        version: nextVersion,
        reopenReason: null,
        reopenedAt: null,
        reopenedBy: null,
        history: nextHistory,
        updatedAt: serverTimestamp(),
      });
    }

    const rateText =
      hisab.mealRate === null ? '—' : formatMealRate(hisab.mealRate);
    const versionSuffix = nextVersion > 1 ? ` (সংস্করণ v${nextVersion})` : '';
    queueAuditLogInBatch(batch, messId, {
      actorUid: managerUid,
      actorName: cleanName,
      actorRole: 'manager',
      type: 'month',
      monthKey,
      memberId: null,
      text: `${monthLabel} মাস বন্ধ করেছেন${versionSuffix} — মোট বাজার ${formatTaka(hisab.totalBazar)}, মিল রেট ${rateText}`,
      before: 'খোলা',
      after: `বন্ধ (v${nextVersion})`,
    });

    await batch.commit();
    return nextVersion;
  } catch (error) {
    handleFirestoreError(
      error,
      existingRecord ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

/**
 * Reopens a closed month atomically with a written reason and reverse-order check,
 * preserving the superseded snapshot inside `history[]` and recording an audit entry.
 */
export async function reopenMonth(params: {
  messId: string;
  monthKey: string;
  monthLabel: string;
  managerUid: string;
  managerName: string;
  reason: string;
  existingRecord: MonthRecord;
  monthsByKey: ReadonlyMap<string, MonthRecord>;
}): Promise<void> {
  const {
    messId,
    monthKey,
    monthLabel,
    managerUid,
    managerName,
    reason,
    existingRecord,
    monthsByKey,
  } = params;

  const reasonErr = validateReopenReason(reason);
  if (reasonErr) {
    throw new Error(reasonErr);
  }

  const guard = canReopenMonth(monthKey, monthsByKey);
  if (!guard.allowed) {
    throw new Error(guard.error ?? 'আগের মাস খুলতে হলে পরের বন্ধ মাস আগে খুলুন।');
  }

  // Also verify next month directly from server if not in map
  const nextKey = getNextMonthKey(monthKey);
  if (!monthsByKey.has(nextKey)) {
    const nextSnap = await getDoc(doc(db, 'messes', messId, 'months', nextKey));
    if (nextSnap.exists() && nextSnap.data()?.status === 'closed') {
      throw new Error('আগের মাস খুলতে হলে পরের বন্ধ মাস আগে খুলুন।');
    }
  }

  const trimmedReason = reason.trim();
  const cleanName = managerName.trim().slice(0, 100) || 'ম্যানেজার';

  const updatedHistory = existingRecord.history.map((item, idx) =>
    idx === existingRecord.history.length - 1
      ? {
          ...item,
          reopenedAtMs: Date.now(),
          reopenReason: trimmedReason,
        }
      : item
  );

  const monthRef = doc(db, 'messes', messId, 'months', monthKey);
  const path = `messes/${messId}/months/${monthKey}`;

  try {
    const batch = writeBatch(db);
    batch.update(monthRef, {
      status: 'open',
      reopenReason: trimmedReason,
      reopenedBy: managerUid,
      reopenedAt: serverTimestamp(),
      history: updatedHistory,
      updatedAt: serverTimestamp(),
    });

    queueAuditLogInBatch(batch, messId, {
      actorUid: managerUid,
      actorName: cleanName,
      actorRole: 'manager',
      type: 'month',
      monthKey,
      memberId: null,
      text: `${monthLabel} মাস আবার খুলেছেন — কারণ: ${trimmedReason}`,
      before: `বন্ধ (v${existingRecord.version})`,
      after: 'খোলা',
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
