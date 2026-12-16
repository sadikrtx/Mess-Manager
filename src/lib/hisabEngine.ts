import { getTodayDhakaYMD, type MessMonthRange } from './dateUtils';
import { formatTaka, type BazarEntry } from './bazarEngine';
import {
  computeFundBalance,
  computeMemberDaysInMonth,
  findManagerMemberId,
  getFixedCostTitle,
  type DepositEntry,
  type DepositRequestEntry,
  type FixedCostCategory,
  type FixedCostEntry,
  type FundBalanceSummary,
} from './financeEngine';
import {
  computeMonthSummary,
  type MealEntry,
  type MealSettings,
} from './mealEngine';
import {
  buildOpeningBalancesMap,
  type MonthRecord,
} from './monthCloseEngine';
import { buildMemberAliasMap, type MessMember } from './messService';
import {
  fineTotalInRange,
  getLivePlanLeaveContext,
  leaveDaysInRange,
  prorataFixedShare,
  type PlanLeaveContext,
} from './planLeaveFineEngine';

export type HisabBalanceStatus = 'pabe' | 'dibe' | 'settled';

export interface MemberFixedBreakdownItem {
  costId: string;
  category: FixedCostCategory;
  title: string;
  share: number;
}

export interface MemberHisabRow {
  memberId: string;
  member: MessMember;
  /** Member's own meals (excluding guests) */
  ownMeals: number;
  /** Weighted guest meals hosted by this member */
  guestMeals: number;
  /** ownMeals + guestMeals (from Prompt 4 shared function — never double-counted) */
  totalMeals: number;
  /** Full-precision meal costs */
  ownMealCostRaw: number;
  guestMealCostRaw: number;
  mealCostRaw: number;
  /** Whole-taka rounded display meal costs (round half up) */
  ownMealCost: number;
  guestMealCost: number;
  mealCost: number;
  /** Sum of stored Prompt 6 shares[] from confirmed fixed costs in this month
      (equal-split shares reduced by leave prorata when that setting is on) */
  fixedShare: number;
  /** Prompt 23: active fines dated in this month — own line, never in rate/fund */
  fineTotal: number;
  /** Prompt 23: approved-leave days inside this month */
  leaveDays: number;
  fixedBreakdown: MemberFixedBreakdownItem[];
  /** Carry-forward due from previous month (Prompt 8); 0 when absent */
  carry: number;
  /** Confirmed deposits dated in this mess-month */
  deposits: number;
  /** Approved own-pocket bazar paid by this member in this mess-month */
  ownBazarPaid: number;
  /** Confirmed fixed costs paid from this member's pocket (member or manager) in this month */
  ownFixedPaid: number;
  /** Full-precision totals & balance */
  totalCreditRaw: number;
  totalCostRaw: number;
  balanceRaw: number;
  /** Whole-taka display totals & balance (round half up) */
  totalCredit: number;
  totalCost: number;
  balance: number;
  status: HisabBalanceStatus;
  /** True when every numeric line (meals, costs, credits, carry) is zero */
  isAllZero: boolean;
}

export interface HisabComputationResult {
  monthRange: MessMonthRange;
  /** Approved bazar in selected month (fund + own-pocket) */
  totalBazar: number;
  fundBazar: number;
  ownBazar: number;
  /** Count of pending bazar entries in selected month (excluded from math) */
  pendingBazarCount: number;
  /** Count of pending deposit requests dated in selected month (excluded from math) */
  pendingDepositRequestCount: number;
  /** Total meals across all eligible members in selected month (Prompt 4 shared function) */
  totalMeals: number;
  /** Full-precision meal rate (totalBazar / totalMeals), or null when totalMeals === 0 or empty month */
  mealRate: number | null;
  /** True when month has zero approved bazar, zero confirmed deposits, and zero confirmed fixed costs */
  isEmptyMonth: boolean;
  /** True when totalMeals === 0 (and not an empty month) */
  hasNoMeals: boolean;
  /** True when totalBazar === 0 and totalMeals > 0 (and not an empty month) */
  hasNoBazar: boolean;
  /** Total confirmed deposits in this mess-month */
  monthDeposits: number;
  /** Total confirmed fixed costs in this mess-month */
  monthFixedCostsTotal: number;
  /** Count of draft fixed costs in this mess-month (excluded from math) */
  draftFixedCostsCount: number;
  /** True when at least one member has a non-zero carried-forward opening balance from previous closed month */
  hasOpeningBalances: boolean;
  /** Sorted member rows: দিবে (largest due first) → পাবে (largest first) → zero/all-zero */
  members: MemberHisabRow[];
  /** Quick lookup by memberId */
  byMemberId: Map<string, MemberHisabRow>;
  /** Sum of positive displayed balances ("মোট পাবে") */
  totalPabe: number;
  /** Sum of negative displayed balances as positive magnitude ("মোট দিবে") */
  totalDibe: number;
  /** Exact shared fund balance snapshot from Prompt 6's computeFundBalance */
  fundSummary: FundBalanceSummary;
  /** Shorthand alias for fundSummary.balance */
  fundBalance: number;
  /** Net fund change in THIS month alone: monthDeposits - fundBazar - monthFundFixedCosts */
  monthFundChange: number;
  /** Prompt 23: total active fines dated in this month (all members) */
  monthFinesTotal: number;
}

/**
 * Symmetric round-half-up to whole taka for display.
 * Positive: 2.5 -> 3, 2.49 -> 2.
 * Negative: -2.5 -> -3, -2.49 -> -2 (so দিবে ৳2.50 rounds consistently to দিবে ৳3).
 */
export function roundHalfUpTaka(value: number): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  const absRounded = Math.floor(Math.abs(value) + 0.5 + 1e-9);
  return value < 0 ? (absRounded === 0 ? 0 : -absRounded) : absRounded;
}

/**
 * Formats a meal rate to 2 decimal places with ৳ and Latin thousands separators (e.g. "৳60.00").
 * Returns "—" when rate is null/non-finite.
 */
export function formatMealRate(rate: number | null): string {
  if (rate === null || !Number.isFinite(rate)) return '—';
  const rounded = Math.round(rate * 100) / 100;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rounded);
  return `৳${formatted}`;
}

/**
 * Formats whole-taka amount using round-half-up + Latin separators (e.g. "৳3,500").
 */
export function formatWholeTaka(amount: number): string {
  return formatTaka(roundHalfUpTaka(amount));
}

/**
 * Formats a member's balance status label in Bangla ("পাবে ৳800" / "দিবে ৳700" / "হিসাব মিলেছে").
 */
export function formatBalanceLabel(
  balance: number,
  zeroLabel: 'মিলেছে' | 'হিসাব মিলেছে' | 'Settled' = 'হিসাব মিলেছে',
  lang: 'bn' | 'en' = 'bn'
): string {
  const whole = roundHalfUpTaka(balance);
  if (lang === 'en') {
    if (whole > 0) return `Will get ${formatTaka(whole)}`;
    if (whole < 0) return `Will pay ${formatTaka(Math.abs(whole))}`;
    return 'Settled';
  }
  if (whole > 0) return `পাবে ${formatTaka(whole)}`;
  if (whole < 0) return `দিবে ${formatTaka(Math.abs(whole))}`;
  return zeroLabel;
}

function readCarryForMember(
  member: MessMember,
  carryByMemberId?: ReadonlyMap<string, number> | Record<string, number>
): number {
  if (carryByMemberId) {
    const getter =
      typeof (carryByMemberId as ReadonlyMap<string, number>).get === 'function'
        ? (id: string) => (carryByMemberId as ReadonlyMap<string, number>).get(id)
        : (id: string) => (carryByMemberId as Record<string, number>)[id];

    const directVal = getter(member.id);
    if (typeof directVal === 'number' && Number.isFinite(directVal)) {
      return directVal;
    }
    if (member.previousMemberId) {
      const aliasVal = getter(member.previousMemberId);
      if (typeof aliasVal === 'number' && Number.isFinite(aliasVal)) {
        return aliasVal;
      }
    }
  }
  const dynamicMember = member as MessMember & {
    carryForward?: unknown;
    previousDue?: unknown;
  };
  if (
    typeof dynamicMember.carryForward === 'number' &&
    Number.isFinite(dynamicMember.carryForward)
  ) {
    return dynamicMember.carryForward;
  }
  if (
    typeof dynamicMember.previousDue === 'number' &&
    Number.isFinite(dynamicMember.previousDue)
  ) {
    return dynamicMember.previousDue;
  }
  return 0;
}

/**
 * Single source of truth for Mess Manager's running হিসাব (Hisab) calculation.
 *
 * Used identically by:
 * - হিসাব tab (hero card, আমার হিসাব card, সবার হিসাব list/table, fund strip)
 * - Member detail sheet
 * - হোম live মিল রেট & আমার হিসাব lines
 *
 * Reuses:
 * - Prompt 4's `computeMonthSummary` for default-ON meals, join/leave bounds, and guest weights
 * - Prompt 6's `computeFundBalance` for cumulative fund balance (never a second formula)
 * - Prompt 6's stored `fixedCost.shares[]` snapshot (never recomputes fixed cost splits)
 */
export function computeHisab(params: {
  members: MessMember[];
  monthRange: MessMonthRange;
  mealSettings: MealSettings;
  mealEntriesByKey: ReadonlyMap<string, MealEntry>;
  /** All bazar entries up to monthRange.endDate (used for month bazar + cumulative fund balance) */
  bazarUpToMonth: BazarEntry[];
  /** All deposits up to monthRange.endDate (used for month deposits + cumulative fund balance) */
  depositsUpToMonth: DepositEntry[];
  /** All fixed costs with monthKey <= monthRange.monthKey (used for month shares + cumulative fund balance) */
  fixedCostsUpToMonth: FixedCostEntry[];
  /** Deposit requests (for pending warning count only — NEVER included in math) */
  depositRequests?: DepositRequestEntry[];
  /** Live mess months map (used to derive signed opening balances via shared getOpeningBalance) */
  monthsByKey?: ReadonlyMap<string, MonthRecord>;
  /** Optional direct override for carry-forward signed opening balances (+পাবে / −দিবে) */
  carryByMemberId?: ReadonlyMap<string, number> | Record<string, number>;
  /** Prompt 23 plan/leave/fine data; defaults to the live mess registry */
  planLeave?: PlanLeaveContext | null;
}): HisabComputationResult {
  const {
    members,
    monthRange,
    mealSettings,
    mealEntriesByKey,
    bazarUpToMonth,
    depositsUpToMonth,
    fixedCostsUpToMonth,
    depositRequests = [],
    monthsByKey,
    carryByMemberId,
    planLeave,
  } = params;
  const planLeaveCtx =
    planLeave === undefined ? getLivePlanLeaveContext() : planLeave;

  const effectiveCarryMap =
    carryByMemberId ??
    (monthsByKey
      ? buildOpeningBalancesMap(monthRange.monthKey, monthsByKey)
      : undefined);

  const { startDate, endDate, monthKey } = monthRange;
  const aliasMap = buildMemberAliasMap(members);
  const resolveMemberId = (id: string): string => aliasMap.get(id) ?? id;
  const managerMemberId = findManagerMemberId(members);

  // 1. Prompt 4 shared month meal calculation (default-ON, join/leave bounds, guests included once)
  // Open current month: count meals only up to today — future default-ON
  // days must not dilute the meal rate or project balances (Prompt 22).
  const todayYMD = getTodayDhakaYMD();
  const mealEndDate = endDate > todayYMD && startDate <= todayYMD ? todayYMD : endDate;
  const mealSummary = computeMonthSummary(
    members,
    startDate,
    mealEndDate,
    mealEntriesByKey,
    mealSettings,
    planLeaveCtx
  );
  const mealByMemberId = new Map(
    mealSummary.memberTotals.map((mt) => [mt.member.id, mt])
  );
  const totalMeals = mealSummary.totalMeals;

  // 2. Selected month bazar (approved only: fund + own-pocket both included in মোট বাজার)
  let fundBazar = 0;
  let ownBazar = 0;
  let pendingBazarCount = 0;
  const ownBazarByMemberId = new Map<string, number>();

  for (const b of bazarUpToMonth) {
    if (b.date < startDate || b.date > endDate) continue;
    if (b.status === 'pending') {
      pendingBazarCount += 1;
      continue;
    }
    if (b.status !== 'approved') continue;
    const amt = Number.isFinite(b.amount) && b.amount > 0 ? b.amount : 0;
    if (b.source === 'fund') {
      fundBazar += amt;
    } else {
      ownBazar += amt;
      const resolvedId = resolveMemberId(b.memberId);
      ownBazarByMemberId.set(
        resolvedId,
        (ownBazarByMemberId.get(resolvedId) ?? 0) + amt
      );
    }
  }
  const totalBazar = fundBazar + ownBazar;

  // 3. Selected month deposits (confirmed only) + pending deposit requests count
  let monthDeposits = 0;
  const depositsByMemberId = new Map<string, number>();

  for (const dep of depositsUpToMonth) {
    if (dep.status !== 'confirmed') continue;
    if (dep.date < startDate || dep.date > endDate) continue;
    const amt = Number.isFinite(dep.amount) && dep.amount > 0 ? dep.amount : 0;
    monthDeposits += amt;
    const resolvedId = resolveMemberId(dep.memberId);
    depositsByMemberId.set(
      resolvedId,
      (depositsByMemberId.get(resolvedId) ?? 0) + amt
    );
  }

  let pendingDepositRequestCount = 0;
  for (const req of depositRequests) {
    if (req.status !== 'pending') continue;
    if (req.date >= startDate && req.date <= endDate) {
      pendingDepositRequestCount += 1;
    }
  }

  // 4. Selected month fixed costs (confirmed only; use stored shares[] snapshot — never recompute)
  let monthFixedCostsTotal = 0;
  let monthFundFixedCosts = 0;
  let draftFixedCostsCount = 0;
  const fixedBreakdownByMemberId = new Map<string, MemberFixedBreakdownItem[]>();
  const fixedShareTotalByMemberId = new Map<string, number>();
  const ownFixedPaidByMemberId = new Map<string, number>();

  for (const fc of fixedCostsUpToMonth) {
    if (fc.monthKey !== monthKey) continue;
    if (fc.status === 'draft') {
      draftFixedCostsCount += 1;
      continue;
    }
    if (fc.status !== 'confirmed') continue;

    const amt = Number.isFinite(fc.amount) && fc.amount > 0 ? fc.amount : 0;
    monthFixedCostsTotal += amt;

    if (fc.paidFrom === 'fund') {
      monthFundFixedCosts += amt;
    } else if (fc.paidFrom === 'member') {
      if (fc.paidByMemberId) {
        const resolvedPaidBy = resolveMemberId(fc.paidByMemberId);
        ownFixedPaidByMemberId.set(
          resolvedPaidBy,
          (ownFixedPaidByMemberId.get(resolvedPaidBy) ?? 0) + amt
        );
      }
    } else if (fc.paidFrom === 'manager') {
      const creditId = fc.paidByMemberId
        ? resolveMemberId(fc.paidByMemberId)
        : managerMemberId;
      if (creditId) {
        ownFixedPaidByMemberId.set(
          creditId,
          (ownFixedPaidByMemberId.get(creditId) ?? 0) + amt
        );
      }
    }

    const title = getFixedCostTitle(fc);
    for (const s of fc.shares) {
      let shareAmt = Number.isFinite(s.share) && s.share > 0 ? s.share : 0;
      // Prompt 23: leave prorata touches ONLY equal-split shares; room/custom
      // splits are never auto-changed by leave (note shown in the UI instead).
      if (
        shareAmt > 0 &&
        fc.splitRule === 'equal' &&
        planLeaveCtx &&
        planLeaveCtx.leaveFixedCost === 'prorata'
      ) {
        const shareMember = members.find(
          (m) => resolveMemberId(s.memberId) === m.id || m.id === s.memberId
        );
        if (shareMember) {
          shareAmt = prorataFixedShare({
            share: shareAmt,
            eligibleDays: computeMemberDaysInMonth(shareMember, startDate, endDate),
            leaveDays: leaveDaysInRange(
              planLeaveCtx.leaves,
              shareMember.id,
              startDate,
              endDate,
              shareMember.previousMemberId
            ),
            setting: 'prorata',
          });
        }
      }
      if (shareAmt <= 0) continue;
      const resolvedShareMemberId = resolveMemberId(s.memberId);
      const list = fixedBreakdownByMemberId.get(resolvedShareMemberId) ?? [];
      list.push({
        costId: fc.id,
        category: fc.category,
        title,
        share: shareAmt,
      });
      fixedBreakdownByMemberId.set(resolvedShareMemberId, list);
      fixedShareTotalByMemberId.set(
        resolvedShareMemberId,
        (fixedShareTotalByMemberId.get(resolvedShareMemberId) ?? 0) + shareAmt
      );
    }
  }

  // Prompt 23: fines are their own line — added to payable only, never to
  // meal rate, bazar total or fund balance.
  const fineByMemberId = new Map<string, number>();
  let monthFinesTotal = 0;
  if (planLeaveCtx) {
    for (const member of members) {
      const total = fineTotalInRange(
        planLeaveCtx.fines,
        member.id,
        startDate,
        endDate,
        member.previousMemberId
      );
      if (total > 0) {
        fineByMemberId.set(member.id, total);
        monthFinesTotal += total;
      }
    }
  }

  // 5. Empty / zero-case classification & full-precision meal rate
  const isEmptyMonth =
    totalBazar === 0 &&
    monthDeposits === 0 &&
    monthFixedCostsTotal === 0 &&
    monthFinesTotal === 0;
  const hasNoMeals = !isEmptyMonth && totalMeals <= 0;
  const hasNoBazar = !isEmptyMonth && totalMeals > 0 && totalBazar === 0;

  // Full precision rate: null when empty month OR totalMeals === 0; 0 when no bazar; else exact ratio
  const mealRate: number | null =
    isEmptyMonth || totalMeals <= 0 ? null : totalBazar / totalMeals;

  // 6. Per-member rows
  const memberRows: MemberHisabRow[] = [];

  for (const member of members) {
    const mt = mealByMemberId.get(member.id);
    const totalMemberMeals = mt?.totalMeals ?? 0;
    const guestMeals = mt?.guestMeals ?? 0;
    const ownMeals = Math.max(
      0,
      Math.round((totalMemberMeals - guestMeals) * 100) / 100
    );

    const fixedBreakdown = fixedBreakdownByMemberId.get(member.id) ?? [];
    const fixedShare = fixedShareTotalByMemberId.get(member.id) ?? 0;
    const fineTotal = fineByMemberId.get(member.id) ?? 0;
    const memberLeaveDays = planLeaveCtx
      ? leaveDaysInRange(
          planLeaveCtx.leaves,
          member.id,
          startDate,
          endDate,
          member.previousMemberId
        )
      : 0;
    const carry = readCarryForMember(member, effectiveCarryMap);

    const deposits = depositsByMemberId.get(member.id) ?? 0;
    const ownBazarPaid = ownBazarByMemberId.get(member.id) ?? 0;
    const ownFixedPaid = ownFixedPaidByMemberId.get(member.id) ?? 0;

    const daysPresent = computeMemberDaysInMonth(member, startDate, endDate);
    const hasActivity =
      totalMemberMeals > 0 ||
      fixedShare > 0 ||
      fineTotal > 0 ||
      carry !== 0 ||
      deposits > 0 ||
      ownBazarPaid > 0 ||
      ownFixedPaid > 0;

    // Who appears: active at any point in selected month + left members with any activity + offline members
    if (daysPresent <= 0 && !hasActivity) {
      continue;
    }

    const ownMealCostRaw = mealRate !== null ? ownMeals * mealRate : 0;
    const guestMealCostRaw = mealRate !== null ? guestMeals * mealRate : 0;
    const mealCostRaw = mealRate !== null ? totalMemberMeals * mealRate : 0;

    const totalCostRaw = mealCostRaw + fixedShare + fineTotal;
    const totalCreditRaw = deposits + ownBazarPaid + ownFixedPaid;
    // Signed opening balance (+পাবে / −দিবে) carried forward from previous closed month
    const balanceRaw = totalCreditRaw - totalCostRaw + carry;

    const ownMealCost = roundHalfUpTaka(ownMealCostRaw);
    const guestMealCost = roundHalfUpTaka(guestMealCostRaw);
    const mealCost = roundHalfUpTaka(mealCostRaw);
    const totalCost = roundHalfUpTaka(totalCostRaw);
    const totalCredit = roundHalfUpTaka(totalCreditRaw);
    const balance = roundHalfUpTaka(balanceRaw);

    const status: HisabBalanceStatus =
      balance > 0 ? 'pabe' : balance < 0 ? 'dibe' : 'settled';

    const isAllZero =
      totalMemberMeals === 0 &&
      fixedShare === 0 &&
      fineTotal === 0 &&
      carry === 0 &&
      deposits === 0 &&
      ownBazarPaid === 0 &&
      ownFixedPaid === 0;

    memberRows.push({
      memberId: member.id,
      member,
      ownMeals,
      guestMeals,
      totalMeals: totalMemberMeals,
      ownMealCostRaw,
      guestMealCostRaw,
      mealCostRaw,
      ownMealCost,
      guestMealCost,
      mealCost,
      fixedShare,
      fineTotal,
      leaveDays: memberLeaveDays,
      fixedBreakdown,
      carry,
      deposits,
      ownBazarPaid,
      ownFixedPaid,
      totalCreditRaw,
      totalCostRaw,
      balanceRaw,
      totalCredit,
      totalCost,
      balance,
      status,
      isAllZero,
    });
  }

  // Sort: দিবে first (largest due first), then পাবে (largest receive first), then zero (settled before all-zero)
  memberRows.sort((a, b) => {
    const rank = (row: MemberHisabRow) => {
      if (row.balance < 0) return 0;
      if (row.balance > 0) return 1;
      return row.isAllZero ? 3 : 2;
    };
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;

    if (ra === 0) {
      // Largest due first (most negative balanceRaw first)
      if (a.balanceRaw !== b.balanceRaw) return a.balanceRaw - b.balanceRaw;
    } else if (ra === 1) {
      // Largest receive first (most positive balanceRaw first)
      if (a.balanceRaw !== b.balanceRaw) return b.balanceRaw - a.balanceRaw;
    }
    return a.member.name.localeCompare(b.member.name);
  });

  const byMemberId = new Map<string, MemberHisabRow>();
  let totalPabe = 0;
  let totalDibe = 0;

  for (const row of memberRows) {
    byMemberId.set(row.memberId, row);
    if (row.balance > 0) {
      totalPabe += row.balance;
    } else if (row.balance < 0) {
      totalDibe += Math.abs(row.balance);
    }
  }

  // 7. Exact shared fund balance from Prompt 6 (never a second formula)
  const fundSummary = computeFundBalance({
    deposits: depositsUpToMonth,
    bazarEntries: bazarUpToMonth,
    fixedCosts: fixedCostsUpToMonth,
    monthStartDate: startDate,
    monthEndDate: endDate,
    monthKey,
  });

  const monthFundChange = monthDeposits - fundBazar - monthFundFixedCosts;

  const hasOpeningBalances = memberRows.some((r) => r.carry !== 0);

  return {
    monthRange,
    totalBazar,
    fundBazar,
    ownBazar,
    pendingBazarCount,
    pendingDepositRequestCount,
    totalMeals,
    mealRate,
    isEmptyMonth,
    hasNoMeals,
    hasNoBazar,
    monthDeposits,
    monthFixedCostsTotal,
    draftFixedCostsCount,
    hasOpeningBalances,
    members: memberRows,
    byMemberId,
    totalPabe,
    totalDibe,
    fundSummary,
    fundBalance: fundSummary.balance,
    monthFundChange,
    monthFinesTotal,
  };
}
