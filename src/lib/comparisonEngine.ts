import { roundTaka, type BazarEntry } from './bazarEngine';
import {
  addDaysYMD,
  diffDaysYMD,
  formatDisplayDate,
  getMessMonthRange,
  getMessMonthRangeFromKey,
  shiftMessMonth,
  type MessMonthRange,
} from './dateUtils';
import {
  computeFundBalance,
  formatSignedTaka,
  type DepositEntry,
  type FixedCostEntry,
} from './financeEngine';
import {
  computeHisab,
  formatBalanceLabel,
  roundHalfUpTaka,
  type HisabComputationResult,
  type MemberHisabRow,
} from './hisabEngine';
import { findManagerMemberId } from './financeEngine';
import {
  computeMonthSummary,
  formatMealNumber,
  type MealEntry,
  type MealSettings,
} from './mealEngine';
import type { MessMember } from './messService';
import type { MonthRecord } from './monthCloseEngine';
import {
  buildFrozenHisabView,
  formatCompactMealRate,
} from './reportEngine';
import { formatTaka } from './bazarEngine';
import {
  fineTotalInRange,
  getLivePlanLeaveContext,
  leaveDaysInRange,
} from './planLeaveFineEngine';

export type ComparisonMode = 'curr_vs_prev' | 'two_months' | 'custom_range';

export interface ComparisonPeriodSpec {
  id: 'A' | 'B';
  kind: 'month' | 'range';
  monthKey: string | null;
  startDate: string;
  endDate: string;
  label: string;
  sublabel: string;
  isClosed: boolean;
  isPartial: boolean;
}

export interface ComparisonMetricItem {
  id: 'mealRate' | 'totalBazar' | 'totalMeals' | 'totalFixed' | 'fundBalance';
  labelBn: string;
  labelEn: string;
  valueA: number | null;
  valueB: number | null;
  textA: string;
  textB: string;
  diffNumber: number | null;
  diffTextBn: string;
  diffTextEn: string;
  pctChange: number | null;
  pctText: string;
  direction: 'up' | 'down' | 'same';
  /** Meal rate up = red context; other metrics remain informative/neutral */
  tone: 'bad' | 'good' | 'neutral';
  barPctA: number;
  barPctB: number;
}

export interface MemberComparisonMetricItem {
  id: 'meals' | 'mealCost' | 'fixedShare' | 'fine' | 'deposits' | 'balance';
  labelBn: string;
  labelEn: string;
  valueA: number;
  valueB: number;
  textA: string;
  textB: string;
  diffTextBn: string;
  diffTextEn: string;
  pctText: string;
  direction: 'up' | 'down' | 'same';
  tone: 'good' | 'bad' | 'neutral';
}

export interface MemberComparisonSummary {
  memberId: string;
  memberName: string;
  hasDataInA: boolean;
  hasDataInB: boolean;
  metrics: MemberComparisonMetricItem[];
}

export interface ComparisonPeriodStats {
  spec: ComparisonPeriodSpec;
  isEmpty: boolean;
  totalBazar: number;
  fundBazar: number;
  ownBazar: number;
  totalMeals: number;
  mealRate: number | null;
  totalFixed: number;
  monthDeposits: number;
  fundBalance: number;
  members: MemberHisabRow[];
  byMemberId: Map<string, MemberHisabRow>;
}

export interface DetailedComparisonResult {
  mode: ComparisonMode;
  periodA: ComparisonPeriodStats;
  periodB: ComparisonPeriodStats;
  bothEmpty: boolean;
  messMetrics: ComparisonMetricItem[];
  reasonHintsBn: string[];
  reasonHintsEn: string[];
  memberComparison: MemberComparisonSummary | null;
}

export function resolveComparisonPeriods(params: {
  mode: ComparisonMode;
  todayYMD: string;
  monthStartDay: number;
  monthKeyA?: string;
  monthKeyB?: string;
  customStartA?: string;
  customEndA?: string;
  monthsByKey?: ReadonlyMap<string, MonthRecord>;
  lang?: 'bn' | 'en';
}): { specA: ComparisonPeriodSpec; specB: ComparisonPeriodSpec } {
  const {
    mode,
    todayYMD,
    monthStartDay,
    monthKeyA,
    monthKeyB,
    customStartA,
    customEndA,
    monthsByKey,
    lang = 'bn',
  } = params;

  const currentRange = getMessMonthRange(todayYMD, monthStartDay);

  if (mode === 'custom_range' && customStartA && customEndA) {
    const startA = customStartA <= customEndA ? customStartA : customEndA;
    const endA = customStartA <= customEndA ? customEndA : customStartA;
    const days = Math.max(1, diffDaysYMD(startA, endA) + 1);
    const endB = addDaysYMD(startA, -1);
    const startB = addDaysYMD(endB, -(days - 1));
    const spanA = `${formatDisplayDate(startA, lang)} – ${formatDisplayDate(endA, lang)}`;
    const spanB = `${formatDisplayDate(startB, lang)} – ${formatDisplayDate(endB, lang)}`;

    return {
      specA: {
        id: 'A',
        kind: 'range',
        monthKey: null,
        startDate: startA,
        endDate: endA,
        label: lang === 'en' ? `Selected (${days}d)` : `নির্বাচিত (${days} দিন)`,
        sublabel: spanA,
        isClosed: false,
        isPartial: endA >= todayYMD,
      },
      specB: {
        id: 'B',
        kind: 'range',
        monthKey: null,
        startDate: startB,
        endDate: endB,
        label: lang === 'en' ? `Previous (${days}d)` : `আগের সমান (${days} দিন)`,
        sublabel: spanB,
        isClosed: false,
        isPartial: endB >= todayYMD,
      },
    };
  }

  let rangeA: MessMonthRange;
  let rangeB: MessMonthRange;

  if (mode === 'two_months' && monthKeyA && monthKeyB) {
    rangeA = getMessMonthRangeFromKey(monthKeyA, monthStartDay);
    rangeB = getMessMonthRangeFromKey(monthKeyB, monthStartDay);
  } else {
    rangeA = currentRange;
    rangeB = shiftMessMonth(currentRange.startDate, monthStartDay, -1);
  }

  const recA = monthsByKey?.get(rangeA.monthKey);
  const recB = monthsByKey?.get(rangeB.monthKey);
  const closedA = Boolean(recA && recA.status === 'closed' && recA.snapshot);
  const closedB = Boolean(recB && recB.status === 'closed' && recB.snapshot);

  return {
    specA: {
      id: 'A',
      kind: 'month',
      monthKey: rangeA.monthKey,
      startDate: rangeA.startDate,
      endDate: rangeA.endDate,
      label: rangeA.label,
      sublabel: `${formatDisplayDate(rangeA.startDate, lang)} – ${formatDisplayDate(rangeA.endDate, lang)}`,
      isClosed: closedA,
      isPartial: !closedA && rangeA.endDate >= todayYMD,
    },
    specB: {
      id: 'B',
      kind: 'month',
      monthKey: rangeB.monthKey,
      startDate: rangeB.startDate,
      endDate: rangeB.endDate,
      label: rangeB.label,
      sublabel: `${formatDisplayDate(rangeB.startDate, lang)} – ${formatDisplayDate(rangeB.endDate, lang)}`,
      isClosed: closedB,
      isPartial: !closedB && rangeB.endDate >= todayYMD,
    },
  };
}

export interface RawPeriodDataset {
  mealEntriesByKey: Map<string, MealEntry>;
  bazarEntries: BazarEntry[];
  deposits: DepositEntry[];
  fixedCosts: FixedCostEntry[];
}

export function buildPeriodStats(params: {
  spec: ComparisonPeriodSpec;
  monthStartDay: number;
  members: MessMember[];
  mealSettings: MealSettings;
  monthsByKey: ReadonlyMap<string, MonthRecord>;
  dataset: RawPeriodDataset;
}): ComparisonPeriodStats {
  const { spec, monthStartDay, members, mealSettings, monthsByKey, dataset } = params;

  if (spec.kind === 'month' && spec.monthKey) {
    const monthRange = getMessMonthRangeFromKey(spec.monthKey, monthStartDay);
    const rec = monthsByKey.get(spec.monthKey);
    let view: HisabComputationResult;

    if (rec && rec.status === 'closed' && rec.snapshot) {
      view = buildFrozenHisabView(rec.snapshot, members, monthRange).view;
    } else {
      view = computeHisab({
        members,
        monthRange,
        mealSettings,
        mealEntriesByKey: dataset.mealEntriesByKey,
        bazarUpToMonth: dataset.bazarEntries,
        depositsUpToMonth: dataset.deposits,
        fixedCostsUpToMonth: dataset.fixedCosts,
        depositRequests: [],
        monthsByKey,
      });
    }

    return {
      spec,
      isEmpty: view.isEmptyMonth,
      totalBazar: view.totalBazar,
      fundBazar: view.fundBazar,
      ownBazar: view.ownBazar,
      totalMeals: view.totalMeals,
      mealRate: view.mealRate,
      totalFixed: view.monthFixedCostsTotal,
      monthDeposits: view.monthDeposits,
      fundBalance: view.fundBalance,
      members: view.members,
      byMemberId: view.byMemberId,
    };
  }

  // Custom date range [startDate, endDate]
  const mealSummary = computeMonthSummary(
    members,
    spec.startDate,
    spec.endDate,
    dataset.mealEntriesByKey,
    mealSettings
  );
  const mealByMember = new Map(
    mealSummary.memberTotals.map((mt) => [mt.member.id, mt])
  );
  const managerMemberId = findManagerMemberId(members);

  let totalBazar = 0;
  let fundBazar = 0;
  let ownBazar = 0;
  const ownBazarByMember = new Map<string, number>();

  for (const b of dataset.bazarEntries) {
    if (b.status !== 'approved') continue;
    if (b.date < spec.startDate || b.date > spec.endDate) continue;
    totalBazar = roundTaka(totalBazar + b.amount);
    if (b.source === 'fund') {
      fundBazar = roundTaka(fundBazar + b.amount);
    } else {
      ownBazar = roundTaka(ownBazar + b.amount);
      ownBazarByMember.set(
        b.memberId,
        roundTaka((ownBazarByMember.get(b.memberId) ?? 0) + b.amount)
      );
    }
  }

  let monthDeposits = 0;
  const depositsByMember = new Map<string, number>();
  for (const d of dataset.deposits) {
    if (d.status !== 'confirmed') continue;
    if (d.date < spec.startDate || d.date > spec.endDate) continue;
    monthDeposits = roundTaka(monthDeposits + d.amount);
    depositsByMember.set(
      d.memberId,
      roundTaka((depositsByMember.get(d.memberId) ?? 0) + d.amount)
    );
  }

  // Fixed costs occurring inside [startDate, endDate] (by paidDate when present, else month start anchor)
  let totalFixed = 0;
  const fixedShareByMember = new Map<string, number>();
  const ownFixedByMember = new Map<string, number>();

  for (const fc of dataset.fixedCosts) {
    if (fc.status !== 'confirmed') continue;
    const fcRange = getMessMonthRangeFromKey(fc.monthKey, monthStartDay);
    const effectiveDate = fc.paidDate ?? fcRange.startDate;
    if (effectiveDate < spec.startDate || effectiveDate > spec.endDate) continue;
    totalFixed = roundTaka(totalFixed + fc.amount);

    for (const s of fc.shares) {
      fixedShareByMember.set(
        s.memberId,
        roundTaka((fixedShareByMember.get(s.memberId) ?? 0) + s.share)
      );
    }
    if (fc.paidFrom === 'member' && fc.paidByMemberId) {
      ownFixedByMember.set(
        fc.paidByMemberId,
        roundTaka((ownFixedByMember.get(fc.paidByMemberId) ?? 0) + fc.amount)
      );
    } else if (fc.paidFrom === 'manager') {
      const creditId = fc.paidByMemberId ?? managerMemberId;
      if (creditId) {
        ownFixedByMember.set(
          creditId,
          roundTaka((ownFixedByMember.get(creditId) ?? 0) + fc.amount)
        );
      }
    }
  }

  const endMonthKey = getMessMonthRange(spec.endDate, monthStartDay).monthKey;
  const fundSummary = computeFundBalance({
    deposits: dataset.deposits,
    bazarEntries: dataset.bazarEntries,
    fixedCosts: dataset.fixedCosts,
    monthStartDate: spec.startDate,
    monthEndDate: spec.endDate,
    monthKey: endMonthKey,
  });

  const totalMeals = mealSummary.totalMeals;
  const mealRate = totalMeals > 0 ? totalBazar / totalMeals : null;

  const rows: MemberHisabRow[] = members.map((member) => {
    const mStat = mealByMember.get(member.id);
    const guestMeals = mStat?.guestMeals ?? 0;
    const memberMeals = mStat?.totalMeals ?? 0;
    const ownMeals = Math.max(0, memberMeals - guestMeals);

    const ownMealCostRaw = mealRate !== null ? ownMeals * mealRate : 0;
    const guestMealCostRaw = mealRate !== null ? guestMeals * mealRate : 0;
    const mealCostRaw = ownMealCostRaw + guestMealCostRaw;
    const ownMealCost = roundHalfUpTaka(ownMealCostRaw);
    const guestMealCost = roundHalfUpTaka(guestMealCostRaw);
    const mealCost = roundHalfUpTaka(mealCostRaw);

    const fixedShare = fixedShareByMember.get(member.id) ?? 0;
    const planLeaveCtx = getLivePlanLeaveContext();
    const fineTotal = planLeaveCtx
      ? fineTotalInRange(
          planLeaveCtx.fines,
          member.id,
          spec.startDate,
          spec.endDate,
          member.previousMemberId
        )
      : 0;
    const memberLeaveDays = planLeaveCtx
      ? leaveDaysInRange(
          planLeaveCtx.leaves,
          member.id,
          spec.startDate,
          spec.endDate,
          member.previousMemberId
        )
      : 0;
    const deposits = depositsByMember.get(member.id) ?? 0;
    const ownBazarPaid = ownBazarByMember.get(member.id) ?? 0;
    const ownFixedPaid = ownFixedByMember.get(member.id) ?? 0;

    const totalCostRaw = mealCostRaw + fixedShare + fineTotal;
    const totalCost = roundHalfUpTaka(totalCostRaw);
    const totalCredit = roundHalfUpTaka(deposits + ownBazarPaid + ownFixedPaid);
    const balanceRaw = totalCredit - totalCostRaw;
    const balance = roundHalfUpTaka(balanceRaw);

    return {
      memberId: member.id,
      member,
      ownMeals,
      guestMeals,
      totalMeals: memberMeals,
      ownMealCostRaw,
      guestMealCostRaw,
      mealCostRaw,
      ownMealCost,
      guestMealCost,
      mealCost,
      fixedShare,
      fineTotal,
      leaveDays: memberLeaveDays,
      fixedBreakdown: [],
      carry: 0,
      totalCost,
      totalCostRaw,
      deposits,
      ownBazarPaid,
      ownFixedPaid,
      totalCredit,
      totalCreditRaw: totalCredit,
      balance,
      balanceRaw,
      status: balance > 0 ? 'pabe' : balance < 0 ? 'dibe' : 'settled',
      isAllZero:
        memberMeals === 0 &&
        mealCost === 0 &&
        fixedShare === 0 &&
        fineTotal === 0 &&
        deposits === 0 &&
        ownBazarPaid === 0 &&
        ownFixedPaid === 0,
    };
  });

  const byMemberId = new Map<string, MemberHisabRow>();
  for (const r of rows) {
    byMemberId.set(r.memberId, r);
  }

  const isEmpty =
    totalMeals <= 0 && totalBazar <= 0 && monthDeposits <= 0 && totalFixed <= 0;

  return {
    spec,
    isEmpty,
    totalBazar,
    fundBazar,
    ownBazar,
    totalMeals,
    mealRate,
    totalFixed,
    monthDeposits,
    fundBalance: fundSummary.balance,
    members: rows,
    byMemberId,
  };
}

function formatPctChange(
  prev: number | null,
  curr: number | null,
  lang: 'bn' | 'en' = 'bn'
): { pct: number | null; text: string } {
  if (prev === null || curr === null) {
    return { pct: null, text: '—' };
  }
  if (Math.abs(prev) < 0.005) {
    if (Math.abs(curr) < 0.005) return { pct: 0, text: '0%' };
    return { pct: null, text: lang === 'en' ? 'New' : 'নতুন' };
  }
  const pct = Math.round(((curr - prev) / Math.abs(prev)) * 100);
  if (pct === 0) return { pct: 0, text: '0%' };
  return { pct, text: `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%` };
}

function calcBars(a: number, b: number): { barPctA: number; barPctB: number } {
  const maxVal = Math.max(Math.abs(a), Math.abs(b), 0);
  if (maxVal <= 0) return { barPctA: 0, barPctB: 0 };
  const barPctA = Math.abs(a) > 0 ? Math.max(6, Math.round((Math.abs(a) / maxVal) * 100)) : 0;
  const barPctB = Math.abs(b) > 0 ? Math.max(6, Math.round((Math.abs(b) / maxVal) * 100)) : 0;
  return { barPctA, barPctB };
}

/**
 * Deterministic computed hints derived strictly from real period totals (zero AI/guessing).
 */
export function buildComputedComparisonHints(
  periodA: ComparisonPeriodStats,
  periodB: ComparisonPeriodStats
): { bn: string[]; en: string[] } {
  if (periodA.isEmpty || periodB.isEmpty) {
    return { bn: [], en: [] };
  }

  const hintsBn: string[] = [];
  const hintsEn: string[] = [];

  const rateA = periodA.mealRate;
  const rateB = periodB.mealRate;
  const bazarDiff = roundHalfUpTaka(periodA.totalBazar - periodB.totalBazar);
  const mealsDiff = Math.round((periodA.totalMeals - periodB.totalMeals) * 100) / 100;
  const fixedDiff = roundHalfUpTaka(periodA.totalFixed - periodB.totalFixed);

  if (rateA !== null && rateB !== null) {
    const rateDiff = Math.round((rateA - rateB) * 100) / 100;
    if (rateDiff > 0.05) {
      if (bazarDiff > 0 && mealsDiff < -0.05) {
        hintsBn.push(
          `বাজার বেড়েছে ${formatTaka(bazarDiff)}, মিল কমেছে ${formatMealNumber(Math.abs(mealsDiff))}টি — তাই মিল রেট বেড়েছে।`
        );
        hintsEn.push(
          `Bazar rose by ${formatTaka(bazarDiff)} while meals dropped by ${formatMealNumber(Math.abs(mealsDiff))} — so meal rate went up.`
        );
      } else if (bazarDiff > 0 && mealsDiff >= 0) {
        hintsBn.push(
          `মোট মিল ${formatMealNumber(mealsDiff)}টি বাড়লেও বাজার বেড়েছে ${formatTaka(bazarDiff)} — তাই মিল রেট বেড়েছে।`
        );
        hintsEn.push(
          `Even with ${formatMealNumber(mealsDiff)} more meals, bazar increased by ${formatTaka(bazarDiff)} — pushing meal rate higher.`
        );
      } else if (bazarDiff <= 0 && mealsDiff < -0.05) {
        hintsBn.push(
          `মোট মিল ${formatMealNumber(Math.abs(mealsDiff))}টি কমায় মাথাপিছু মিল রেট বেড়েছে।`
        );
        hintsEn.push(
          `Because total meals dropped by ${formatMealNumber(Math.abs(mealsDiff))}, meal rate increased.`
        );
      }
    } else if (rateDiff < -0.05) {
      if (bazarDiff < 0 && mealsDiff > 0.05) {
        hintsBn.push(
          `বাজার কমেছে ${formatTaka(Math.abs(bazarDiff))} এবং মিল বেড়েছে ${formatMealNumber(mealsDiff)}টি — তাই মিল রেট কমেছে।`
        );
        hintsEn.push(
          `Bazar dropped by ${formatTaka(Math.abs(bazarDiff))} and meals rose by ${formatMealNumber(mealsDiff)} — lowering the meal rate.`
        );
      } else if (bazarDiff < 0) {
        hintsBn.push(
          `মোট বাজার ${formatTaka(Math.abs(bazarDiff))} কমায় মিল রেট কমেছে।`
        );
        hintsEn.push(
          `Lower bazar spending (${formatTaka(Math.abs(bazarDiff))} less) reduced the meal rate.`
        );
      } else if (mealsDiff > 0.05) {
        hintsBn.push(
          `মিল ${formatMealNumber(mealsDiff)}টি বাড়ায় খরচ ভাগ হয়ে মিল রেট কমেছে।`
        );
        hintsEn.push(
          `${formatMealNumber(mealsDiff)} additional meals spread costs out and lowered the meal rate.`
        );
      }
    } else {
      hintsBn.push('মিল রেট প্রায় অপরিবর্তিত রয়েছে।');
      hintsEn.push('Meal rate remained almost unchanged.');
    }
  }

  if (Math.abs(fixedDiff) >= 100) {
    if (fixedDiff > 0) {
      hintsBn.push(`ফিক্সড খরচ আগের চেয়ে ${formatTaka(fixedDiff)} বেড়েছে।`);
      hintsEn.push(`Fixed costs increased by ${formatTaka(fixedDiff)}.`);
    } else {
      hintsBn.push(`ফিক্সড খরচ আগের চেয়ে ${formatTaka(Math.abs(fixedDiff))} কমেছে।`);
      hintsEn.push(`Fixed costs decreased by ${formatTaka(Math.abs(fixedDiff))}.`);
    }
  }

  if (periodA.fundBalance < 0) {
    hintsBn.push(
      `মেস ফান্ডে ঘাটতি আছে (${formatSignedTaka(periodA.fundBalance)})।`
    );
    hintsEn.push(
      `Mess fund currently has a shortfall (${formatSignedTaka(periodA.fundBalance)}).`
    );
  }

  return { bn: hintsBn, en: hintsEn };
}

export function computeDetailedComparison(params: {
  mode: ComparisonMode;
  periodA: ComparisonPeriodStats;
  periodB: ComparisonPeriodStats;
  selectedMember?: MessMember | null;
  lang?: 'bn' | 'en';
}): DetailedComparisonResult {
  const { mode, periodA, periodB, selectedMember, lang = 'bn' } = params;

  const messMetrics: ComparisonMetricItem[] = [];

  // 1. Meal Rate
  const rateA = periodA.mealRate;
  const rateB = periodB.mealRate;
  const rateDiff =
    rateA !== null && rateB !== null ? Math.round((rateA - rateB) * 100) / 100 : null;
  const rateDir: 'up' | 'down' | 'same' =
    rateDiff === null ? 'same' : rateDiff > 0.005 ? 'up' : rateDiff < -0.005 ? 'down' : 'same';
  const ratePct = formatPctChange(rateB, rateA, lang);
  const rateBars = calcBars(rateA ?? 0, rateB ?? 0);
  messMetrics.push({
    id: 'mealRate',
    labelBn: 'মিল রেট',
    labelEn: 'Meal rate',
    valueA: rateA ?? 0,
    valueB: rateB ?? 0,
    textA:
      rateA === null
        ? periodA.totalMeals === 0
          ? '৳0'
          : '—'
        : formatCompactMealRate(rateA),
    textB:
      rateB === null
        ? periodB.totalMeals === 0
          ? '৳0'
          : '—'
        : formatCompactMealRate(rateB),
    diffNumber: rateDiff,
    diffTextBn:
      rateDiff === null
        ? rateA === null && rateB === null
          ? 'মিল নেই'
          : rateA !== null
            ? 'নতুন'
            : 'মিল নেই'
        : rateDir === 'same'
          ? 'সমান'
          : `${rateDir === 'up' ? '▲' : '▼'} ${formatCompactMealRate(Math.abs(rateDiff))}`,
    diffTextEn:
      rateDiff === null
        ? rateA === null && rateB === null
          ? 'No meals'
          : rateA !== null
            ? 'New'
            : 'No meals'
        : rateDir === 'same'
          ? 'Same'
          : `${rateDir === 'up' ? '▲' : '▼'} ${formatCompactMealRate(Math.abs(rateDiff))}`,
    pctChange: ratePct.pct,
    pctText: ratePct.text,
    direction: rateDir,
    tone: rateDir === 'up' ? 'bad' : rateDir === 'down' ? 'good' : 'neutral',
    ...rateBars,
  });

  // 2. Total Bazar
  const bazarDiff = roundHalfUpTaka(periodA.totalBazar - periodB.totalBazar);
  const bazarDir: 'up' | 'down' | 'same' =
    bazarDiff > 0 ? 'up' : bazarDiff < 0 ? 'down' : 'same';
  const bazarPct = formatPctChange(periodB.totalBazar, periodA.totalBazar, lang);
  const bazarBars = calcBars(periodA.totalBazar, periodB.totalBazar);
  messMetrics.push({
    id: 'totalBazar',
    labelBn: 'মোট বাজার',
    labelEn: 'Total Bazar',
    valueA: periodA.totalBazar,
    valueB: periodB.totalBazar,
    textA: formatTaka(periodA.totalBazar),
    textB: formatTaka(periodB.totalBazar),
    diffNumber: bazarDiff,
    diffTextBn:
      bazarDir === 'same'
        ? 'সমান'
        : `${bazarDir === 'up' ? '▲' : '▼'} ${formatTaka(Math.abs(bazarDiff))}`,
    diffTextEn:
      bazarDir === 'same'
        ? 'Same'
        : `${bazarDir === 'up' ? '▲' : '▼'} ${formatTaka(Math.abs(bazarDiff))}`,
    pctChange: bazarPct.pct,
    pctText: bazarPct.text,
    direction: bazarDir,
    tone: 'neutral',
    ...bazarBars,
  });

  // 3. Total Meals
  const mealsDiff = Math.round((periodA.totalMeals - periodB.totalMeals) * 100) / 100;
  const mealsDir: 'up' | 'down' | 'same' =
    mealsDiff > 0.005 ? 'up' : mealsDiff < -0.005 ? 'down' : 'same';
  const mealsPct = formatPctChange(periodB.totalMeals, periodA.totalMeals, lang);
  const mealsBars = calcBars(periodA.totalMeals, periodB.totalMeals);
  messMetrics.push({
    id: 'totalMeals',
    labelBn: 'মোট মিল',
    labelEn: 'Total meals',
    valueA: periodA.totalMeals,
    valueB: periodB.totalMeals,
    textA: formatMealNumber(periodA.totalMeals),
    textB: formatMealNumber(periodB.totalMeals),
    diffNumber: mealsDiff,
    diffTextBn:
      mealsDir === 'same'
        ? 'সমান'
        : `${mealsDir === 'up' ? '▲' : '▼'} ${formatMealNumber(Math.abs(mealsDiff))}`,
    diffTextEn:
      mealsDir === 'same'
        ? 'Same'
        : `${mealsDir === 'up' ? '▲' : '▼'} ${formatMealNumber(Math.abs(mealsDiff))}`,
    pctChange: mealsPct.pct,
    pctText: mealsPct.text,
    direction: mealsDir,
    tone: 'neutral',
    ...mealsBars,
  });

  // 4. Fixed Costs
  const fixedDiff = roundHalfUpTaka(periodA.totalFixed - periodB.totalFixed);
  const fixedDir: 'up' | 'down' | 'same' =
    fixedDiff > 0 ? 'up' : fixedDiff < 0 ? 'down' : 'same';
  const fixedPct = formatPctChange(periodB.totalFixed, periodA.totalFixed, lang);
  const fixedBars = calcBars(periodA.totalFixed, periodB.totalFixed);
  messMetrics.push({
    id: 'totalFixed',
    labelBn: 'ফিক্সড খরচ',
    labelEn: 'Fixed costs',
    valueA: periodA.totalFixed,
    valueB: periodB.totalFixed,
    textA: formatTaka(periodA.totalFixed),
    textB: formatTaka(periodB.totalFixed),
    diffNumber: fixedDiff,
    diffTextBn:
      fixedDir === 'same'
        ? 'সমান'
        : `${fixedDir === 'up' ? '▲' : '▼'} ${formatTaka(Math.abs(fixedDiff))}`,
    diffTextEn:
      fixedDir === 'same'
        ? 'Same'
        : `${fixedDir === 'up' ? '▲' : '▼'} ${formatTaka(Math.abs(fixedDiff))}`,
    pctChange: fixedPct.pct,
    pctText: fixedPct.text,
    direction: fixedDir,
    tone: 'neutral',
    ...fixedBars,
  });

  // 5. Fund Balance
  const fundDiff = roundHalfUpTaka(periodA.fundBalance - periodB.fundBalance);
  const fundDir: 'up' | 'down' | 'same' =
    fundDiff > 0 ? 'up' : fundDiff < 0 ? 'down' : 'same';
  const fundPct = formatPctChange(periodB.fundBalance, periodA.fundBalance, lang);
  const fundBars = calcBars(periodA.fundBalance, periodB.fundBalance);
  messMetrics.push({
    id: 'fundBalance',
    labelBn: 'মেস ফান্ড',
    labelEn: 'Mess Fund',
    valueA: periodA.fundBalance,
    valueB: periodB.fundBalance,
    textA: formatSignedTaka(periodA.fundBalance),
    textB: formatSignedTaka(periodB.fundBalance),
    diffNumber: fundDiff,
    diffTextBn:
      fundDir === 'same'
        ? 'সমান'
        : `${fundDir === 'up' ? '▲' : '▼'} ${formatTaka(Math.abs(fundDiff))}`,
    diffTextEn:
      fundDir === 'same'
        ? 'Same'
        : `${fundDir === 'up' ? '▲' : '▼'} ${formatTaka(Math.abs(fundDiff))}`,
    pctChange: fundPct.pct,
    pctText: fundPct.text,
    direction: fundDir,
    tone: periodA.fundBalance < 0 ? 'bad' : fundDir === 'up' ? 'good' : 'neutral',
    ...fundBars,
  });

  // Member Comparison
  let memberComparison: MemberComparisonSummary | null = null;
  if (selectedMember) {
    const findRow = (stats: ComparisonPeriodStats): MemberHisabRow | null =>
      stats.byMemberId.get(selectedMember.id) ??
      (selectedMember.previousMemberId
        ? stats.byMemberId.get(selectedMember.previousMemberId) ?? null
        : null);

    const rowA = findRow(periodA);
    const rowB = findRow(periodB);

    const mMealsA = rowA?.totalMeals ?? 0;
    const mMealsB = rowB?.totalMeals ?? 0;
    const mMealCostA = rowA?.mealCost ?? 0;
    const mMealCostB = rowB?.mealCost ?? 0;
    const mFixedA = rowA?.fixedShare ?? 0;
    const mFixedB = rowB?.fixedShare ?? 0;
    const mFineA = rowA?.fineTotal ?? 0;
    const mFineB = rowB?.fineTotal ?? 0;
    const mDepA = rowA?.deposits ?? 0;
    const mDepB = rowB?.deposits ?? 0;
    const mBalA = rowA?.balance ?? 0;
    const mBalB = rowB?.balance ?? 0;

    const buildRow = (
      id: MemberComparisonMetricItem['id'],
      labelBn: string,
      labelEn: string,
      a: number,
      b: number,
      fmt: (n: number) => string,
      diffFmt: (abs: number) => string,
      toneResolver: (dir: 'up' | 'down' | 'same', valA: number) => 'good' | 'bad' | 'neutral'
    ): MemberComparisonMetricItem => {
      const diff = Math.round((a - b) * 100) / 100;
      const dir: 'up' | 'down' | 'same' =
        diff > 0.005 ? 'up' : diff < -0.005 ? 'down' : 'same';
      const pct = formatPctChange(b, a, lang);
      return {
        id,
        labelBn,
        labelEn,
        valueA: a,
        valueB: b,
        textA: fmt(a),
        textB: fmt(b),
        diffTextBn:
          dir === 'same' ? 'সমান' : `${dir === 'up' ? '▲' : '▼'} ${diffFmt(Math.abs(diff))}`,
        diffTextEn:
          dir === 'same' ? 'Same' : `${dir === 'up' ? '▲' : '▼'} ${diffFmt(Math.abs(diff))}`,
        pctText: pct.text,
        direction: dir,
        tone: toneResolver(dir, a),
      };
    };

    memberComparison = {
      memberId: selectedMember.id,
      memberName: selectedMember.name,
      hasDataInA: Boolean(rowA && !rowA.isAllZero),
      hasDataInB: Boolean(rowB && !rowB.isAllZero),
      metrics: [
        buildRow(
          'meals',
          'মিল',
          'Meals',
          mMealsA,
          mMealsB,
          formatMealNumber,
          formatMealNumber,
          () => 'neutral'
        ),
        buildRow(
          'mealCost',
          'মিল খরচ',
          'Meal cost',
          mMealCostA,
          mMealCostB,
          formatTaka,
          formatTaka,
          () => 'neutral'
        ),
        buildRow(
          'fixedShare',
          'ফিক্সড ভাগ',
          'Fixed share',
          mFixedA,
          mFixedB,
          formatTaka,
          formatTaka,
          () => 'neutral'
        ),
        buildRow(
          'fine',
          'জরিমানা',
          'Fine',
          mFineA,
          mFineB,
          formatTaka,
          formatTaka,
          () => 'neutral'
        ),
        buildRow(
          'deposits',
          'জমা',
          'Deposits',
          mDepA,
          mDepB,
          formatTaka,
          formatTaka,
          () => 'neutral'
        ),
        {
          id: 'balance',
          labelBn: 'পাবে / দিবে',
          labelEn: 'Balance',
          valueA: mBalA,
          valueB: mBalB,
          textA: formatBalanceLabel(mBalA, lang === 'en' ? 'Settled' : 'মিলেছে', lang),
          textB: formatBalanceLabel(mBalB, lang === 'en' ? 'Settled' : 'মিলেছে', lang),
          diffTextBn:
            mBalA - mBalB === 0
              ? 'সমান'
              : `${mBalA > mBalB ? '▲' : '▼'} ${formatTaka(Math.abs(roundHalfUpTaka(mBalA - mBalB)))}`,
          diffTextEn:
            mBalA - mBalB === 0
              ? 'Same'
              : `${mBalA > mBalB ? '▲' : '▼'} ${formatTaka(Math.abs(roundHalfUpTaka(mBalA - mBalB)))}`,
          pctText: formatPctChange(mBalB, mBalA, lang).text,
          direction: mBalA > mBalB ? 'up' : mBalA < mBalB ? 'down' : 'same',
          tone: mBalA > 0 ? 'good' : mBalA < 0 ? 'bad' : 'neutral',
        },
      ],
    };
  }

  const hints = buildComputedComparisonHints(periodA, periodB);

  return {
    mode,
    periodA,
    periodB,
    bothEmpty: periodA.isEmpty && periodB.isEmpty,
    messMetrics,
    reasonHintsBn: hints.bn,
    reasonHintsEn: hints.en,
    memberComparison,
  };
}

export function formatComparisonShareText(params: {
  messName: string;
  comparison: DetailedComparisonResult;
  lang: 'bn' | 'en';
  includeMember?: boolean;
}): string {
  const { messName, comparison, lang, includeMember = false } = params;
  const en = lang === 'en';
  const lines: string[] = [
    en
      ? `${messName} — Comparison (${comparison.periodA.spec.label} vs ${comparison.periodB.spec.label})`
      : `${messName} — হিসাবের তুলনা (${comparison.periodA.spec.label} বনাম ${comparison.periodB.spec.label})`,
  ];

  for (const m of comparison.messMetrics) {
    const label = en ? m.labelEn : m.labelBn;
    const diff = en ? m.diffTextEn : m.diffTextBn;
    const pct = m.pctText !== '—' ? ` (${m.pctText})` : '';
    lines.push(`${label}: ${m.textA} (${en ? 'Prev' : 'আগে'}: ${m.textB}, ${diff}${pct})`);
  }

  const hints = en ? comparison.reasonHintsEn : comparison.reasonHintsBn;
  if (hints.length > 0) {
    lines.push(`${en ? 'Based on Hisab' : 'হিসাব অনুযায়ী'}: ${hints[0]}`);
  }

  if (includeMember && comparison.memberComparison) {
    lines.push('');
    lines.push(
      `${en ? 'Member' : 'সদস্য'}: ${comparison.memberComparison.memberName}`
    );
    for (const mm of comparison.memberComparison.metrics) {
      const label = en ? mm.labelEn : mm.labelBn;
      lines.push(`${label}: ${mm.textA} (${en ? 'Prev' : 'আগে'}: ${mm.textB})`);
    }
  }

  lines.push('— Mess Manager');
  return lines.join('\n');
}
