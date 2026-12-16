import type { Timestamp } from 'firebase/firestore';
import { formatTaka } from './bazarEngine';
import {
  formatDisplayDate,
  isValidMonthKey,
  timestampToDhakaYMD,
} from './dateUtils';
import { formatSignedTaka } from './financeEngine';
import type {
  HisabComputationResult,
  MemberFixedBreakdownItem,
} from './hisabEngine';

export type MonthStatus = 'open' | 'closed';
export type SettlementChoice = 'carry' | 'settled';

export const LOCKED_MONTH_TOAST =
  'মাস বন্ধ আছে। বদলাতে হলে ম্যানেজারকে মাস খুলতে বলুন।';

export function getLockedMonthToast(lang: 'bn' | 'en' = 'bn'): string {
  return lang === 'en'
    ? 'This month is closed. Ask the manager to reopen it before making changes.'
    : LOCKED_MONTH_TOAST;
}

export const MONTH_CLOSE_CONSTRAINTS = {
  REOPEN_REASON_MIN: 3,
  REOPEN_REASON_MAX: 300,
} as const;

export interface MonthSnapshotMember {
  memberId: string;
  memberName: string;
  isOffline: boolean;
  memberStatus: 'active' | 'left';
  ownMeals: number;
  guestMeals: number;
  meals: number;
  ownMealCost: number;
  guestMealCost: number;
  mealCost: number;
  fixedShare: number;
  /** Prompt 23 fines in the closed month (absent in pre-23 snapshots) */
  fineTotal?: number;
  fixedBreakdown: MemberFixedBreakdownItem[];
  deposits: number;
  ownPocketBazar: number;
  ownFixedPaid: number;
  /** Signed opening balance from previous closed month (+পাবে, −দিবে) */
  openingBalance: number;
  totalCost: number;
  totalCredit: number;
  /** Signed final balance (+পাবে, −দিবে) */
  balance: number;
  settlement: SettlementChoice;
  /** Confirmed settlements net amount applied to this month */
  settledAmount?: number;
  /** Remaining signed balance after confirmed settlements (carried when settlement === 'carry') */
  unsettledBalance?: number;
}

export interface MonthSnapshot {
  totalBazar: number;
  fundBazar: number;
  ownBazar: number;
  totalMeals: number;
  mealRate: number | null;
  totalFixed: number;
  monthDeposits: number;
  fundBalance: number;
  totalPabe: number;
  totalDibe: number;
  members: MonthSnapshotMember[];
}

export interface MonthHistoryVersion {
  version: number;
  closedAtMs: number;
  closedByName: string;
  snapshot: MonthSnapshot;
  reopenedAtMs?: number | null;
  reopenReason?: string | null;
}

export interface MonthRecord {
  monthKey: string;
  status: MonthStatus;
  closedAt: Timestamp | null;
  closedBy: string | null;
  closedByName: string | null;
  snapshot: MonthSnapshot | null;
  version: number;
  reopenReason: string | null;
  reopenedAt: Timestamp | null;
  reopenedBy: string | null;
  history: MonthHistoryVersion[];
  updatedAt: Timestamp | null;
}

export interface PreCloseBlocker {
  id: 'pending_bazar' | 'pending_deposits' | 'draft_fixed';
  label: string;
  count: number;
  jumpTo: 'bazar' | 'deposits' | 'fixed';
}

export interface PreCloseWarning {
  id: 'no_deposit' | 'negative_fund' | 'unsettled_dues';
  label: string;
}

export interface PreCloseChecklist {
  canClose: boolean;
  emptyReason: string | null;
  blockers: PreCloseBlocker[];
  warnings: PreCloseWarning[];
}

export function getPreviousMonthKey(monthKey: string): string {
  if (!isValidMonthKey(monthKey)) return monthKey;
  const year = Number(monthKey.slice(0, 4));
  const month = Number(monthKey.slice(5, 7));
  if (month === 1) {
    return `${year - 1}-12`;
  }
  return `${year}-${String(month - 1).padStart(2, '0')}`;
}

export function getNextMonthKey(monthKey: string): string {
  if (!isValidMonthKey(monthKey)) return monthKey;
  const year = Number(monthKey.slice(0, 4));
  const month = Number(monthKey.slice(5, 7));
  if (month === 12) {
    return `${year + 1}-01`;
  }
  return `${year}-${String(month + 1).padStart(2, '0')}`;
}

/**
 * Single shared function to derive a member's opening balance for `monthKey`
 * from the previous month's closed snapshot (`settlement === 'carry'` only).
 *
 * Returns signed whole taka:
 * - positive (+৳800) = আগের মাসের পাবে
 * - negative (−৳700) = আগের মাসের দিবে
 * - 0 when previous month is not closed, reopened, or member was settled in cash.
 */
export function getOpeningBalance(
  memberId: string,
  monthKey: string,
  monthsByKey: ReadonlyMap<string, MonthRecord>
): number {
  const prevKey = getPreviousMonthKey(monthKey);
  const prevRecord = monthsByKey.get(prevKey);
  if (!prevRecord || prevRecord.status !== 'closed' || !prevRecord.snapshot) {
    return 0;
  }
  const found = prevRecord.snapshot.members.find((m) => m.memberId === memberId);
  if (!found || found.settlement !== 'carry') {
    return 0;
  }
  const effectiveBalance =
    typeof found.unsettledBalance === 'number' && Number.isFinite(found.unsettledBalance)
      ? found.unsettledBalance
      : found.balance;
  return Number.isFinite(effectiveBalance) ? effectiveBalance : 0;
}

/**
 * Builds a Map<memberId, signedOpeningBalance> for `monthKey` using `getOpeningBalance`.
 * If the previous month is open or reopened, returns an empty map automatically.
 */
export function buildOpeningBalancesMap(
  monthKey: string,
  monthsByKey: ReadonlyMap<string, MonthRecord>
): Map<string, number> {
  const result = new Map<string, number>();
  const prevKey = getPreviousMonthKey(monthKey);
  const prevRecord = monthsByKey.get(prevKey);
  if (!prevRecord || prevRecord.status !== 'closed' || !prevRecord.snapshot) {
    return result;
  }
  for (const m of prevRecord.snapshot.members) {
    const bal = getOpeningBalance(m.memberId, monthKey, monthsByKey);
    if (bal !== 0) {
      result.set(m.memberId, bal);
    }
  }
  return result;
}

/**
 * Evaluates pre-close checklist honestly from the live HisabComputationResult.
 * Blockers require resolution or explicit manager override; warnings never block.
 */
export function computePreCloseChecklist(
  hisab: HisabComputationResult,
  lang: 'bn' | 'en' = 'bn',
  unsettledDues?: { count: number; totalAmount: number }
): PreCloseChecklist {
  const en = lang === 'en';
  if (hisab.isEmptyMonth) {
    return {
      canClose: false,
      emptyReason: en ? 'No Hisab entries in this month.' : 'এই মাসে কোনো হিসাব নেই।',
      blockers: [],
      warnings: [],
    };
  }

  const blockers: PreCloseBlocker[] = [];
  if (hisab.pendingBazarCount > 0) {
    blockers.push({
      id: 'pending_bazar',
      label: en
        ? `${hisab.pendingBazarCount} bazar entries waiting for approval`
        : `${hisab.pendingBazarCount}টি বাজার অনুমোদনের অপেক্ষায়`,
      count: hisab.pendingBazarCount,
      jumpTo: 'bazar',
    });
  }
  if (hisab.pendingDepositRequestCount > 0) {
    blockers.push({
      id: 'pending_deposits',
      label: en
        ? `${hisab.pendingDepositRequestCount} deposit requests pending`
        : `${hisab.pendingDepositRequestCount}টি জমার অনুরোধ অপেক্ষায়`,
      count: hisab.pendingDepositRequestCount,
      jumpTo: 'deposits',
    });
  }
  if (hisab.draftFixedCostsCount > 0) {
    blockers.push({
      id: 'draft_fixed',
      label: en
        ? `${hisab.draftFixedCostsCount} draft fixed costs not confirmed yet`
        : `${hisab.draftFixedCostsCount}টি খসড়া ফিক্সড খরচ এখনো নিশ্চিত করা হয়নি`,
      count: hisab.draftFixedCostsCount,
      jumpTo: 'fixed',
    });
  }

  const warnings: PreCloseWarning[] = [];
  const noDepositCount = hisab.members.filter(
    (row) => row.member.status === 'active' && row.deposits <= 0
  ).length;
  if (noDepositCount > 0) {
    warnings.push({
      id: 'no_deposit',
      label: en
        ? `${noDepositCount} active member${noDepositCount > 1 ? 's have' : ' has'} no deposit this month`
        : `${noDepositCount} জন সদস্য এই মাসে কোনো জমা দেননি`,
    });
  }
  if (hisab.fundSummary.isNegative) {
    warnings.push({
      id: 'negative_fund',
      label: en
        ? `Mess fund is negative (${formatSignedTaka(hisab.fundBalance)})`
        : `মেস ফান্ডে টাকা কম আছে (${formatSignedTaka(hisab.fundBalance)})`,
    });
  }
  if (unsettledDues && unsettledDues.count > 0 && unsettledDues.totalAmount > 0) {
    warnings.push({
      id: 'unsettled_dues',
      label: en
        ? `${unsettledDues.count} member${unsettledDues.count > 1 ? 's have' : ' has'} unsettled dues (${formatTaka(unsettledDues.totalAmount)})`
        : `${unsettledDues.count} জনের বাকি এখনো পরিশোধ হয়নি (${formatTaka(unsettledDues.totalAmount)})`,
    });
  }

  return {
    canClose: true,
    emptyReason: null,
    blockers,
    warnings,
  };
}

/**
 * Freezes the exact numbers computed by `computeHisab` into an immutable MonthSnapshot.
 * Closing a month MUST produce numbers 100% identical to the open হিসাব tab.
 */
export function buildMonthSnapshotFromHisab(
  hisab: HisabComputationResult,
  settlementsByMemberId: Record<string, SettlementChoice>,
  defaultSettlement: SettlementChoice = 'carry',
  remainingByMemberId?: ReadonlyMap<string, number>
): MonthSnapshot {
  const members: MonthSnapshotMember[] = hisab.members.map((row) => {
    const remaining = remainingByMemberId?.get(row.memberId) ?? row.balance;
    const settledAmt = row.balance - remaining;
    return {
      memberId: row.memberId,
      memberName: row.member.name,
      isOffline: row.member.isOffline,
      memberStatus: row.member.status,
      ownMeals: row.ownMeals,
      guestMeals: row.guestMeals,
      meals: row.totalMeals,
      ownMealCost: row.ownMealCost,
      guestMealCost: row.guestMealCost,
      mealCost: row.mealCost,
      fixedShare: row.fixedShare,
      fineTotal: row.fineTotal,
      fixedBreakdown: row.fixedBreakdown.map((b) => ({
        costId: b.costId,
        category: b.category,
        title: b.title,
        share: b.share,
      })),
      deposits: row.deposits,
      ownPocketBazar: row.ownBazarPaid,
      ownFixedPaid: row.ownFixedPaid,
      openingBalance: row.carry,
      totalCost: row.totalCost,
      totalCredit: row.totalCredit,
      balance: row.balance,
      settlement:
        remaining === 0
          ? 'settled'
          : settlementsByMemberId[row.memberId] ?? defaultSettlement,
      ...(settledAmt !== 0
        ? {
            settledAmount: settledAmt,
            unsettledBalance: remaining,
          }
        : {}),
    };
  });

  return {
    totalBazar: hisab.totalBazar,
    fundBazar: hisab.fundBazar,
    ownBazar: hisab.ownBazar,
    totalMeals: hisab.totalMeals,
    mealRate: hisab.mealRate,
    totalFixed: hisab.monthFixedCostsTotal,
    monthDeposits: hisab.monthDeposits,
    fundBalance: hisab.fundBalance,
    totalPabe: hisab.totalPabe,
    totalDibe: hisab.totalDibe,
    members,
  };
}

/**
 * Reverse-order reopen guard: month A cannot be reopened while month B (next month) is closed.
 */
export function canReopenMonth(
  monthKey: string,
  monthsByKey: ReadonlyMap<string, MonthRecord>,
  lang: 'bn' | 'en' = 'bn'
): { allowed: boolean; error: string | null } {
  const nextKey = getNextMonthKey(monthKey);
  const nextRecord = monthsByKey.get(nextKey);
  if (nextRecord && nextRecord.status === 'closed') {
    return {
      allowed: false,
      error:
        lang === 'en'
          ? 'Reopen the later closed month first before reopening this month.'
          : 'আগের মাস খুলতে হলে পরের বন্ধ মাস আগে খুলুন।',
    };
  }
  return { allowed: true, error: null };
}

/**
 * Validates the written reason required when reopening a closed month.
 */
export function validateReopenReason(
  raw: string,
  lang: 'bn' | 'en' = 'bn'
): string | null {
  const trimmed = raw.trim();
  if (trimmed.length < MONTH_CLOSE_CONSTRAINTS.REOPEN_REASON_MIN) {
    return lang === 'en'
      ? 'Please enter a reason to reopen (min 3 characters).'
      : 'মাস খোলার কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।';
  }
  if (trimmed.length > MONTH_CLOSE_CONSTRAINTS.REOPEN_REASON_MAX) {
    return lang === 'en'
      ? `Keep the reason within ${MONTH_CLOSE_CONSTRAINTS.REOPEN_REASON_MAX} characters.`
      : `কারণ সর্বোচ্চ ${MONTH_CLOSE_CONSTRAINTS.REOPEN_REASON_MAX} অক্ষরের মধ্যে লিখুন।`;
  }
  return null;
}

/**
 * Formats the lock banner text for a closed month:
 * "এই মাস বন্ধ করা হয়েছে (15 Dec 2026, রহিম)" / "This month is closed (15 Dec 2026, রহিম)"
 */
export function formatClosedMonthBanner(
  record: MonthRecord,
  lang: 'bn' | 'en' = 'bn'
): string {
  const dateYMD = record.closedAt ? timestampToDhakaYMD(record.closedAt) : '';
  const dateLabel = dateYMD ? formatDisplayDate(dateYMD) : '';
  const by = record.closedByName?.trim() || (lang === 'en' ? 'Manager' : 'ম্যানেজার');
  const prefix = lang === 'en' ? 'This month is closed' : 'এই মাস বন্ধ করা হয়েছে';
  if (dateLabel) {
    return `${prefix} (${dateLabel}, ${by})`;
  }
  return `${prefix} (${by})`;
}

/**
 * Formats a signed opening balance label for Member Detail Sheet & Hisab:
 * +800 -> "+৳800 (পাবে)" / "+৳800 (Will get)"
 * -700 -> "−৳700 (দিবে)" / "−৳700 (Will pay)"
 */
export function formatOpeningBalanceTag(
  openingBalance: number,
  lang: 'bn' | 'en' = 'bn'
): string {
  if (openingBalance > 0) {
    return `+${formatTaka(openingBalance)} (${lang === 'en' ? 'Will get' : 'পাবে'})`;
  }
  if (openingBalance < 0) {
    return `−${formatTaka(Math.abs(openingBalance))} (${lang === 'en' ? 'Will pay' : 'দিবে'})`;
  }
  return '৳0';
}
