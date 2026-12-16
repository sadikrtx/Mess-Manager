import type { MessMonthRange } from './dateUtils';
import {
  formatDisplayDate,
  formatShortDayMonth,
} from './dateUtils';
import {
  formatTaka,
  type BazarEntry,
} from './bazarEngine';
import {
  formatBalanceLabel,
  formatMealRate,
  roundHalfUpTaka,
  type HisabComputationResult,
  type MemberHisabRow,
} from './hisabEngine';
import { formatMealNumber } from './mealEngine';
import type {
  MonthSnapshot,
  SettlementChoice,
} from './monthCloseEngine';
import { buildMemberLookupById, type MessMember } from './messService';

export type ReportType = 'full' | 'personal' | 'bazar';

/**
 * Single shared resolver to reconstruct a HisabComputationResult from a closed
 * month's immutable MonthSnapshot.
 *
 * Used identically by HisabTabView, ReportPage, and PreviousMonthComparison so
 * open/closed numbers are guaranteed 100% identical across the entire app.
 */
export function buildFrozenHisabView(
  snapshot: MonthSnapshot,
  liveMembers: MessMember[],
  monthRange: MessMonthRange
): {
  view: HisabComputationResult;
  settlementsByMemberId: Map<string, SettlementChoice>;
} {
  const liveByAnyId = buildMemberLookupById(liveMembers);
  const settlementsByMemberId = new Map<string, SettlementChoice>();
  const rows: MemberHisabRow[] = snapshot.members.map((sm) => {
    const live = liveByAnyId.get(sm.memberId);
    const resolvedMemberId = live?.id ?? sm.memberId;
    settlementsByMemberId.set(sm.memberId, sm.settlement);
    if (resolvedMemberId !== sm.memberId) {
      settlementsByMemberId.set(resolvedMemberId, sm.settlement);
    }
    const memberObj: MessMember = live
      ? {
          ...live,
          name: sm.memberName,
          isOffline: sm.isOffline,
          status: sm.memberStatus,
        }
      : {
          id: sm.memberId,
          uid: sm.isOffline ? null : sm.memberId,
          name: sm.memberName,
          photoURL: undefined,
          mobile: '',
          role: 'member',
          status: sm.memberStatus,
          isOffline: sm.isOffline,
          roomId: null,
          bed: '',
          joinDate: '2020-01-01',
          leaveDate: null,
          activeClaimCode: null,
        };

    const isAllZero =
      sm.meals === 0 &&
      sm.mealCost === 0 &&
      sm.fixedShare === 0 &&
      (sm.fineTotal ?? 0) === 0 &&
      sm.openingBalance === 0 &&
      sm.deposits === 0 &&
      sm.ownPocketBazar === 0 &&
      sm.ownFixedPaid === 0 &&
      sm.balance === 0;

    return {
      memberId: resolvedMemberId,
      member: memberObj,
      ownMeals: sm.ownMeals,
      guestMeals: sm.guestMeals,
      totalMeals: sm.meals,
      ownMealCostRaw: sm.ownMealCost,
      guestMealCostRaw: sm.guestMealCost,
      mealCostRaw: sm.mealCost,
      ownMealCost: sm.ownMealCost,
      guestMealCost: sm.guestMealCost,
      mealCost: sm.mealCost,
      fixedShare: sm.fixedShare,
      fineTotal: sm.fineTotal ?? 0,
      leaveDays: 0,
      fixedBreakdown: sm.fixedBreakdown,
      carry: sm.openingBalance,
      totalCost: sm.totalCost,
      totalCostRaw: sm.totalCost,
      deposits: sm.deposits,
      ownBazarPaid: sm.ownPocketBazar,
      ownFixedPaid: sm.ownFixedPaid,
      totalCredit: sm.totalCredit,
      totalCreditRaw: sm.totalCredit,
      balance: sm.balance,
      balanceRaw: sm.balance,
      status: sm.balance > 0 ? 'pabe' : sm.balance < 0 ? 'dibe' : 'settled',
      isAllZero,
    };
  });

  const byMemberId = new Map<string, MemberHisabRow>();
  for (const r of rows) {
    byMemberId.set(r.memberId, r);
  }

  const hasOpeningBalances = rows.some((r) => r.carry !== 0);
  const hasNoMeals = snapshot.totalMeals <= 0 && snapshot.totalBazar > 0;
  const hasNoBazar = snapshot.totalBazar <= 0 && snapshot.totalMeals > 0;
  const isEmptyMonth =
    snapshot.totalMeals <= 0 &&
    snapshot.totalBazar <= 0 &&
    snapshot.monthDeposits <= 0 &&
    snapshot.totalFixed <= 0 &&
    !hasOpeningBalances;

  const view: HisabComputationResult = {
    monthRange,
    totalBazar: snapshot.totalBazar,
    fundBazar: snapshot.fundBazar,
    ownBazar: snapshot.ownBazar,
    totalMeals: snapshot.totalMeals,
    mealRate: snapshot.mealRate,
    monthDeposits: snapshot.monthDeposits,
    monthFixedCostsTotal: snapshot.totalFixed,
    fundBalance: snapshot.fundBalance,
    monthFundChange: snapshot.monthDeposits - snapshot.fundBazar,
    monthFinesTotal: rows.reduce((acc, r) => acc + r.fineTotal, 0),
    fundSummary: {
      totalDeposits: snapshot.monthDeposits,
      totalFundBazar: snapshot.fundBazar,
      totalFundFixedCosts: 0,
      balance: snapshot.fundBalance,
      isNegative: snapshot.fundBalance < 0,
      monthDeposits: snapshot.monthDeposits,
    },
    totalPabe: snapshot.totalPabe,
    totalDibe: snapshot.totalDibe,
    pendingBazarCount: 0,
    pendingDepositRequestCount: 0,
    draftFixedCostsCount: 0,
    hasNoMeals,
    hasNoBazar,
    isEmptyMonth,
    hasOpeningBalances,
    members: rows,
    byMemberId,
  };

  return { view, settlementsByMemberId };
}

/**
 * Compact meal rate formatter: omits ".00" for whole numbers ("৳60") and keeps
 * 2 decimals when fractional ("৳62.50"). Returns "—" when null.
 */
export function formatCompactMealRate(rate: number | null): string {
  if (rate === null || !Number.isFinite(rate)) return '—';
  const rounded = Math.round(rate * 100) / 100;
  const isWhole = Math.abs(rounded - Math.round(rounded)) < 0.005;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(isWhole ? Math.round(rounded) : rounded);
  return `৳${formatted}`;
}

/**
 * Formats a mess-month date range cleanly as "1 Dec – 31 Dec 2026".
 */
export function formatMonthRangeSpan(monthRange: MessMonthRange): string {
  const startYear = monthRange.startDate.slice(0, 4);
  const endYear = monthRange.endDate.slice(0, 4);
  if (startYear === endYear) {
    return `${formatShortDayMonth(monthRange.startDate)} – ${formatDisplayDate(monthRange.endDate)}`;
  }
  return `${formatDisplayDate(monthRange.startDate)} – ${formatDisplayDate(monthRange.endDate)}`;
}

/**
 * Produces a safe cross-platform filename:
 * "mess-manager-{sanitizedMessName}-{monthKey}.{ext}"
 * Falls back cleanly to "mess-manager-{monthKey}.{ext}" when mess name has no ASCII slug (e.g. pure Bangla).
 */
export function sanitizeReportFilename(params: {
  messName: string;
  monthKey: string;
  ext: 'png' | 'pdf';
  suffix?: string;
}): string {
  const { messName, monthKey, ext, suffix } = params;
  const asciiSlug = messName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

  const safeSuffix = suffix
    ? suffix
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 24)
    : '';

  const parts = ['mess-manager'];
  if (asciiSlug) parts.push(asciiSlug);
  parts.push(monthKey);
  if (safeSuffix) parts.push(safeSuffix);
  return `${parts.join('-')}.${ext}`;
}

/**
 * Exact Bangla summary text for WhatsApp / clipboard sharing of the Full Month Report.
 *
 * Format:
 * {mess name} — {month} হিসাব
 * মোট বাজার: ৳18,000 | মোট মিল: 300 | মিল রেট: ৳60
 * রহিম: দিবে ৳700
 * করিম: পাবে ৳800
 * — Mess Manager
 */
export function formatFullReportTextSummary(params: {
  messName: string;
  monthLabel: string;
  hisab: HisabComputationResult;
  lang?: 'bn' | 'en';
}): string {
  const { messName, monthLabel, hisab, lang = 'bn' } = params;
  const en = lang === 'en';
  const rateText = hisab.hasNoMeals
    ? '—'
    : hisab.hasNoBazar
      ? '৳0'
      : formatCompactMealRate(hisab.mealRate);

  const lines: string[] = [
    en ? `${messName} — ${monthLabel} Hisab` : `${messName} — ${monthLabel} হিসাব`,
    en
      ? `Total Bazar: ${formatTaka(hisab.totalBazar)} | Total meals: ${formatMealNumber(hisab.totalMeals)} | Meal rate: ${rateText}`
      : `মোট বাজার: ${formatTaka(hisab.totalBazar)} | মোট মিল: ${formatMealNumber(hisab.totalMeals)} | মিল রেট: ${rateText}`,
  ];

  for (const row of hisab.members) {
    lines.push(
      `${row.member.name}: ${formatBalanceLabel(row.balance, en ? 'Settled' : 'মিলেছে', lang)}`
    );
  }

  lines.push('— Mess Manager');
  return lines.join('\n');
}

/**
 * Summary text for WhatsApp / clipboard sharing of a Personal Report.
 */
export function formatPersonalReportTextSummary(params: {
  messName: string;
  monthLabel: string;
  row: MemberHisabRow;
  mealRate: number | null;
  hasNoBazar: boolean;
  lang?: 'bn' | 'en';
}): string {
  const { messName, monthLabel, row, mealRate, hasNoBazar, lang = 'bn' } = params;
  const en = lang === 'en';
  const rateText = hasNoBazar ? '৳0' : formatCompactMealRate(mealRate);
  const lines: string[] = [
    en
      ? `${messName} — ${monthLabel} Personal Hisab`
      : `${messName} — ${monthLabel} ব্যক্তিগত হিসাব`,
    en ? `Member: ${row.member.name}` : `সদস্য: ${row.member.name}`,
    en
      ? `Total meals: ${formatMealNumber(row.totalMeals)} (Rate ${rateText}) | Meal cost: ${formatTaka(row.mealCost)}`
      : `মোট মিল: ${formatMealNumber(row.totalMeals)} (রেট ${rateText}) | মিল খরচ: ${formatTaka(row.mealCost)}`,
  ];
  if (row.fixedShare > 0) {
    lines.push(
      en
        ? `Fixed cost share: ${formatTaka(row.fixedShare)}`
        : `ফিক্সড খরচ ভাগ: ${formatTaka(row.fixedShare)}`
    );
  }
  if (row.fineTotal > 0) {
    lines.push(
      en
        ? `Fine: ${formatTaka(row.fineTotal)}`
        : `জরিমানা: ${formatTaka(row.fineTotal)}`
    );
  }
  lines.push(
    en
      ? `Total deposit & credit: ${formatTaka(row.totalCredit)}`
      : `মোট জমা ও পরিশোধ: ${formatTaka(row.totalCredit)}`
  );
  if (row.carry !== 0) {
    lines.push(
      en
        ? `Previous month balance: ${row.carry > 0 ? `Will get ${formatTaka(row.carry)}` : `Will pay ${formatTaka(Math.abs(row.carry))}`}`
        : `আগের মাসের বাকি: ${row.carry > 0 ? `পাবে ${formatTaka(row.carry)}` : `দিবে ${formatTaka(Math.abs(row.carry))}`}`
    );
  }
  lines.push(
    en
      ? `Final balance: ${formatBalanceLabel(row.balance, 'Settled', 'en')}`
      : `শেষ হিসাব: ${formatBalanceLabel(row.balance, 'হিসাব মিলেছে', 'bn')}`
  );
  lines.push('— Mess Manager');
  return lines.join('\n');
}

export interface BazarReportDateGroup {
  date: string;
  entries: BazarEntry[];
  dayTotal: number;
  fundTotal: number;
  ownTotal: number;
}

export interface BazarReportData {
  groups: BazarReportDateGroup[];
  entryCount: number;
  totalAmount: number;
  fundTotal: number;
  ownTotal: number;
}

/**
 * Builds the approved bazar list grouped by date (chronological ascending) for a mess-month.
 */
export function buildBazarReportData(
  bazarEntries: BazarEntry[],
  monthRange: MessMonthRange
): BazarReportData {
  const approved = bazarEntries
    .filter(
      (b) =>
        b.status === 'approved' &&
        b.date >= monthRange.startDate &&
        b.date <= monthRange.endDate
    )
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      const ta = a.createdAt?.toMillis?.() ?? 0;
      const tb = b.createdAt?.toMillis?.() ?? 0;
      return ta - tb;
    });

  const byDate = new Map<string, BazarReportDateGroup>();
  let totalAmount = 0;
  let fundTotal = 0;
  let ownTotal = 0;

  for (const entry of approved) {
    totalAmount += entry.amount;
    if (entry.source === 'fund') {
      fundTotal += entry.amount;
    } else {
      ownTotal += entry.amount;
    }

    const existing = byDate.get(entry.date);
    if (existing) {
      existing.entries.push(entry);
      existing.dayTotal += entry.amount;
      if (entry.source === 'fund') existing.fundTotal += entry.amount;
      else existing.ownTotal += entry.amount;
    } else {
      byDate.set(entry.date, {
        date: entry.date,
        entries: [entry],
        dayTotal: entry.amount,
        fundTotal: entry.source === 'fund' ? entry.amount : 0,
        ownTotal: entry.source === 'own' ? entry.amount : 0,
      });
    }
  }

  return {
    groups: Array.from(byDate.values()),
    entryCount: approved.length,
    totalAmount,
    fundTotal,
    ownTotal,
  };
}

export function formatBazarReportTextSummary(params: {
  messName: string;
  monthLabel: string;
  data: BazarReportData;
  lang?: 'bn' | 'en';
}): string {
  const { messName, monthLabel, data, lang = 'bn' } = params;
  const en = lang === 'en';
  const lines: string[] = [
    en ? `${messName} — ${monthLabel} Bazar Report` : `${messName} — ${monthLabel} বাজার রিপোর্ট`,
    en
      ? `Total Bazar: ${formatTaka(data.totalAmount)} (${data.entryCount} entries)`
      : `মোট বাজার: ${formatTaka(data.totalAmount)} (${data.entryCount}টি এন্ট্রি)`,
    en
      ? `From Fund: ${formatTaka(data.fundTotal)} | Own pocket: ${formatTaka(data.ownTotal)}`
      : `ফান্ড থেকে: ${formatTaka(data.fundTotal)} | নিজের পকেট: ${formatTaka(data.ownTotal)}`,
    '— Mess Manager',
  ];
  return lines.join('\n');
}

/**
 * Splits member rows into clean A4 PDF pages:
 * - <= 15 members: guaranteed single page.
 * - > 15 members: page 1 holds 12 rows (with full header + summary block),
 *   continuation pages hold 18 rows each (with compact repeating header).
 */
export function paginateMembersForPdf(
  members: MemberHisabRow[],
  singlePageMax = 15,
  firstPageMulti = 12,
  contPageMax = 18
): MemberHisabRow[][] {
  if (members.length <= singlePageMax) {
    return [members];
  }
  const pages: MemberHisabRow[][] = [];
  pages.push(members.slice(0, firstPageMulti));
  let offset = firstPageMulti;
  while (offset < members.length) {
    pages.push(members.slice(offset, offset + contPageMax));
    offset += contPageMax;
  }
  return pages;
}

export interface BazarFlatRow {
  date: string;
  isFirstOfDate: boolean;
  dayTotal: number;
  entry: BazarEntry;
}

export function paginateBazarForPdf(
  groups: BazarReportDateGroup[],
  singlePageMax = 18,
  firstPageMulti = 14,
  contPageMax = 20
): BazarFlatRow[][] {
  const flat: BazarFlatRow[] = [];
  for (const g of groups) {
    g.entries.forEach((entry, idx) => {
      flat.push({
        date: g.date,
        isFirstOfDate: idx === 0,
        dayTotal: g.dayTotal,
        entry,
      });
    });
  }
  if (flat.length <= singlePageMax) {
    return [flat];
  }
  const pages: BazarFlatRow[][] = [];
  pages.push(flat.slice(0, firstPageMulti));
  let offset = firstPageMulti;
  while (offset < flat.length) {
    pages.push(flat.slice(offset, offset + contPageMax));
    offset += contPageMax;
  }
  return pages;
}

export type ComparisonDirection = 'up' | 'down' | 'same';
export type ComparisonTone = 'good' | 'bad' | 'neutral';

export interface ComparisonMetricRow {
  id: 'mealRate' | 'totalBazar' | 'totalMeals' | 'totalFixed';
  label: string;
  currentValue: number;
  previousValue: number;
  currentText: string;
  previousText: string;
  diffText: string;
  direction: ComparisonDirection;
  tone: ComparisonTone;
  currentBarPct: number;
  previousBarPct: number;
}

export interface MyBalanceComparison {
  currentBalance: number;
  previousBalance: number;
  currentLabel: string;
  previousLabel: string;
  diff: number;
}

export interface MonthComparisonResult {
  prevMonthLabel: string;
  prevIsClosed: boolean;
  metrics: ComparisonMetricRow[];
  myBalance: MyBalanceComparison | null;
}

function calcBarPcts(current: number, previous: number): { cur: number; prev: number } {
  const maxVal = Math.max(Math.abs(current), Math.abs(previous), 0);
  if (maxVal <= 0) return { cur: 0, prev: 0 };
  const cur = current > 0 ? Math.max(4, Math.round((current / maxVal) * 100)) : 0;
  const prev = previous > 0 ? Math.max(4, Math.round((previous / maxVal) * 100)) : 0;
  return { cur, prev };
}

/**
 * Computes previous-month comparison metrics cleanly from two HisabComputationResult objects.
 * Returns null if previous month has no data (hides card cleanly, no fake zeros).
 */
export function computeMonthComparison(params: {
  currentHisab: HisabComputationResult;
  previousHisab: HisabComputationResult | null;
  prevMonthLabel: string;
  prevIsClosed: boolean;
  myMemberId?: string | null;
  myPreviousMemberId?: string | null;
  lang?: 'bn' | 'en';
}): MonthComparisonResult | null {
  const {
    currentHisab,
    previousHisab,
    prevMonthLabel,
    prevIsClosed,
    myMemberId,
    myPreviousMemberId,
    lang = 'bn',
  } = params;
  const en = lang === 'en';
  const sameText = en ? 'Same' : 'সমান';

  if (!previousHisab || previousHisab.isEmptyMonth) {
    return null;
  }

  const metrics: ComparisonMetricRow[] = [];

  // 1. মিল রেট (rate up = red/bad, rate down = green/good)
  const curRate = currentHisab.mealRate ?? 0;
  const prevRate = previousHisab.mealRate ?? 0;
  const rateDiff = Math.round((curRate - prevRate) * 100) / 100;
  const rateDir: ComparisonDirection =
    rateDiff > 0.005 ? 'up' : rateDiff < -0.005 ? 'down' : 'same';
  const rateTone: ComparisonTone =
    rateDir === 'up' ? 'bad' : rateDir === 'down' ? 'good' : 'neutral';
  const rateBars = calcBarPcts(curRate, prevRate);

  metrics.push({
    id: 'mealRate',
    label: en ? 'Meal rate' : 'মিল রেট',
    currentValue: curRate,
    previousValue: prevRate,
    currentText:
      currentHisab.mealRate === null ? '—' : formatCompactMealRate(currentHisab.mealRate),
    previousText:
      previousHisab.mealRate === null ? '—' : formatCompactMealRate(previousHisab.mealRate),
    diffText:
      currentHisab.mealRate === null || previousHisab.mealRate === null
        ? '—'
        : rateDir === 'same'
          ? sameText
          : `${rateDir === 'up' ? '▲' : '▼'} ${formatCompactMealRate(Math.abs(rateDiff))}`,
    direction: rateDir,
    tone: rateTone,
    currentBarPct: rateBars.cur,
    previousBarPct: rateBars.prev,
  });

  // 2. মোট বাজার
  const bazarDiff = roundHalfUpTaka(currentHisab.totalBazar - previousHisab.totalBazar);
  const bazarDir: ComparisonDirection =
    bazarDiff > 0 ? 'up' : bazarDiff < 0 ? 'down' : 'same';
  const bazarBars = calcBarPcts(currentHisab.totalBazar, previousHisab.totalBazar);
  metrics.push({
    id: 'totalBazar',
    label: en ? 'Total Bazar' : 'মোট বাজার',
    currentValue: currentHisab.totalBazar,
    previousValue: previousHisab.totalBazar,
    currentText: formatTaka(currentHisab.totalBazar),
    previousText: formatTaka(previousHisab.totalBazar),
    diffText:
      bazarDir === 'same'
        ? sameText
        : `${bazarDir === 'up' ? '▲' : '▼'} ${formatTaka(Math.abs(bazarDiff))}`,
    direction: bazarDir,
    tone: bazarDir === 'up' ? 'bad' : bazarDir === 'down' ? 'good' : 'neutral',
    currentBarPct: bazarBars.cur,
    previousBarPct: bazarBars.prev,
  });

  // 3. মোট মিল (neutral direction)
  const mealsDiff =
    Math.round((currentHisab.totalMeals - previousHisab.totalMeals) * 100) / 100;
  const mealsDir: ComparisonDirection =
    mealsDiff > 0.005 ? 'up' : mealsDiff < -0.005 ? 'down' : 'same';
  const mealsBars = calcBarPcts(currentHisab.totalMeals, previousHisab.totalMeals);
  metrics.push({
    id: 'totalMeals',
    label: en ? 'Total meals' : 'মোট মিল',
    currentValue: currentHisab.totalMeals,
    previousValue: previousHisab.totalMeals,
    currentText: formatMealNumber(currentHisab.totalMeals),
    previousText: formatMealNumber(previousHisab.totalMeals),
    diffText:
      mealsDir === 'same'
        ? sameText
        : `${mealsDir === 'up' ? '▲' : '▼'} ${formatMealNumber(Math.abs(mealsDiff))}`,
    direction: mealsDir,
    tone: 'neutral',
    currentBarPct: mealsBars.cur,
    previousBarPct: mealsBars.prev,
  });

  // 4. ফিক্সড খরচ
  const fixedDiff = roundHalfUpTaka(
    currentHisab.monthFixedCostsTotal - previousHisab.monthFixedCostsTotal
  );
  const fixedDir: ComparisonDirection =
    fixedDiff > 0 ? 'up' : fixedDiff < 0 ? 'down' : 'same';
  const fixedBars = calcBarPcts(
    currentHisab.monthFixedCostsTotal,
    previousHisab.monthFixedCostsTotal
  );
  metrics.push({
    id: 'totalFixed',
    label: en ? 'Fixed costs' : 'ফিক্সড খরচ',
    currentValue: currentHisab.monthFixedCostsTotal,
    previousValue: previousHisab.monthFixedCostsTotal,
    currentText: formatTaka(currentHisab.monthFixedCostsTotal),
    previousText: formatTaka(previousHisab.monthFixedCostsTotal),
    diffText:
      fixedDir === 'same'
        ? sameText
        : `${fixedDir === 'up' ? '▲' : '▼'} ${formatTaka(Math.abs(fixedDiff))}`,
    direction: fixedDir,
    tone: fixedDir === 'up' ? 'bad' : fixedDir === 'down' ? 'good' : 'neutral',
    currentBarPct: fixedBars.cur,
    previousBarPct: fixedBars.prev,
  });

  // Optional personal balance comparison for member view
  let myBalance: MyBalanceComparison | null = null;
  if (myMemberId) {
    const curRow =
      currentHisab.byMemberId.get(myMemberId) ??
      (myPreviousMemberId ? currentHisab.byMemberId.get(myPreviousMemberId) : undefined);
    const prevRow =
      previousHisab.byMemberId.get(myMemberId) ??
      (myPreviousMemberId ? previousHisab.byMemberId.get(myPreviousMemberId) : undefined);
    if (curRow || prevRow) {
      const cb = curRow?.balance ?? 0;
      const pb = prevRow?.balance ?? 0;
      myBalance = {
        currentBalance: cb,
        previousBalance: pb,
        currentLabel: formatBalanceLabel(cb, en ? 'Settled' : 'হিসাব মিলেছে', lang),
        previousLabel: formatBalanceLabel(pb, en ? 'Settled' : 'হিসাব মিলেছে', lang),
        diff: roundHalfUpTaka(cb - pb),
      };
    }
  }

  return {
    prevMonthLabel,
    prevIsClosed,
    metrics,
    myBalance,
  };
}

/**
 * Helper to format meal rate consistently with Hisab tab inside visual report cards.
 */
export function formatReportMealRateDisplay(
  hisab: HisabComputationResult
): string {
  if (hisab.hasNoMeals) return '—';
  if (hisab.hasNoBazar) return '৳0';
  return formatMealRate(hisab.mealRate);
}
