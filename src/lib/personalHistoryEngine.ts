import { diffDaysYMD, formatDisplayDate, formatMonthYearLabel } from './dateUtils';
import { formatTaka, roundTaka } from './bazarEngine';
import type { AppLanguage } from './i18n';
import type { MembershipPeriodRecord, MembershipPeriodRole } from './membershipPeriodEngine';
import type { ExitSettlementRecord } from './exitSettlementEngine';

export interface PersonalMonthPoint {
  key: string; // `${periodId}:${monthKey}`
  periodId: string;
  messId: string;
  messName: string;
  area: string;
  monthKey: string;
  label: string;
  meals: number;
  mealRate: number | null;
  mealCost: number;
  fixedShare: number;
  fines: number;
  deposits: number;
  ownBazar: number;
  totalPersonalCost: number;
  isClosed: boolean;
}

export interface PersonalTimelineEntry {
  periodId: string;
  messId: string;
  messName: string;
  area: string;
  role: MembershipPeriodRole;
  joinDate: string;
  leaveDate: string | null;
  status: 'active' | 'left';
  monthsStayed: number;
  daysStayed: number;
  isMessClosed: boolean;
  settlement: ExitSettlementRecord | null;
  settlementStatus: 'active' | 'settled' | 'due' | 'unknown';
  dueAmount: number;
  finalNetAmount: number | null;
  monthCountWithData: number;
  avgMealRate: number | null;
  totalPersonalCost: number;
  totalDeposits: number;
}

export interface PersonalMessSummary {
  messId: string;
  messName: string;
  periodsCount: number;
  monthsCount: number;
  avgMealRate: number | null;
  avgMonthlyCost: number | null;
  totalDeposits: number;
  totalPersonalCost: number;
  totalMeals: number;
}

export interface PersonalCrossMessAnalytics {
  hasAnyHistory: boolean;
  hasTrendData: boolean;
  totalPeriods: number;
  totalDistinctMesses: number;
  totalMonthsStayed: number;
  totalDeposits: number;
  totalOwnBazar: number;
  totalMeals: number;
  totalPersonalCost: number;
  avgMonthlyCost: number | null;
  avgMealRate: number | null;
  lowestMealRateMonth: PersonalMonthPoint | null;
  highestMealRateMonth: PersonalMonthPoint | null;
  mealRateTrend: PersonalMonthPoint[];
  monthlyCostTrend: PersonalMonthPoint[];
  perMessSummaries: PersonalMessSummary[];
}

export interface CrossMessMetricDelta {
  id: 'mealRate' | 'totalPersonalCost' | 'meals' | 'fixedShare' | 'deposits';
  labelBn: string;
  labelEn: string;
  valueA: number | null;
  valueB: number | null;
  textA: string;
  textB: string;
  diffTextBn: string;
  diffTextEn: string;
  pctText: string;
  direction: 'up' | 'down' | 'same';
  tone: 'good' | 'bad' | 'neutral';
}

export function computeMonthsAndDaysStayed(
  joinDate: string,
  leaveDate: string | null,
  todayYMD: string
): { daysStayed: number; monthsStayed: number } {
  const endDate = leaveDate && leaveDate >= joinDate ? leaveDate : todayYMD >= joinDate ? todayYMD : joinDate;
  const daysStayed = Math.max(1, diffDaysYMD(joinDate, endDate) + 1);
  const monthsStayed = Math.max(1, Math.round((daysStayed / 30) * 10) / 10);
  return { daysStayed, monthsStayed };
}

/**
 * Matches an exit settlement strictly to its own period (never merges rejoin periods!).
 */
function matchSettlementToPeriod(
  period: MembershipPeriodRecord,
  settlements: ReadonlyArray<ExitSettlementRecord>
): ExitSettlementRecord | null {
  if (period.status !== 'left') return null;
  const candidates = settlements.filter(
    (s) => s.messId === period.messId && s.status === 'confirmed'
  );
  if (candidates.length === 0) return null;
  // Exact leaveDate match first
  const exact = candidates.find(
    (s) =>
      s.leaveDate === period.leaveDate &&
      (!period.joinDate || !s.joinDate || s.joinDate === period.joinDate)
  );
  if (exact) return exact;
  // Fallback: leaveDate within period span
  return (
    candidates.find(
      (s) =>
        s.leaveDate >= period.joinDate &&
        (!period.leaveDate || s.leaveDate <= period.leaveDate)
    ) ?? null
  );
}

export function buildPersonalTimelineEntries(params: {
  periods: ReadonlyArray<MembershipPeriodRecord>;
  settlements: ReadonlyArray<ExitSettlementRecord>;
  monthlyPoints: ReadonlyArray<PersonalMonthPoint>;
  closedMessIds: ReadonlySet<string>;
  todayYMD: string;
}): PersonalTimelineEntry[] {
  const { periods, settlements, monthlyPoints, closedMessIds, todayYMD } = params;

  // Chronological newest-first, strictly keeping every period separate (rejoin = new row)
  const ordered = [...periods].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
    if (a.joinDate !== b.joinDate) return b.joinDate.localeCompare(a.joinDate);
    return b.createdAtMs - a.createdAtMs;
  });

  return ordered.map((period) => {
    const { daysStayed, monthsStayed } = computeMonthsAndDaysStayed(
      period.joinDate,
      period.leaveDate,
      todayYMD
    );
    const settlement = matchSettlementToPeriod(period, settlements);
    const pPoints = monthlyPoints.filter((pt) => pt.periodId === period.id);
    const totalPersonalCost = roundTaka(
      pPoints.reduce((s, p) => s + p.totalPersonalCost, 0)
    );
    const totalDeposits = roundTaka(pPoints.reduce((s, p) => s + p.deposits, 0));
    const ratePoints = pPoints.filter((p) => p.mealRate !== null && p.mealRate > 0);
    const avgMealRate =
      ratePoints.length > 0
        ? Math.round(
            (ratePoints.reduce((s, p) => s + (p.mealRate ?? 0), 0) / ratePoints.length) *
              100
          ) / 100
        : null;

    let settlementStatus: PersonalTimelineEntry['settlementStatus'] = 'active';
    let dueAmount = 0;
    let finalNetAmount: number | null = null;
    if (period.status === 'left') {
      if (settlement) {
        finalNetAmount = settlement.finalNetAmount;
        if (settlement.finalNetAmount < 0) {
          settlementStatus = 'due';
          dueAmount = Math.abs(Math.round(settlement.finalNetAmount));
        } else {
          settlementStatus = 'settled';
        }
      } else {
        settlementStatus = 'unknown';
      }
    }

    return {
      periodId: period.id,
      messId: period.messId,
      messName: period.messName || 'মেস',
      area: period.area || '',
      role: period.role,
      joinDate: period.joinDate,
      leaveDate: period.leaveDate,
      status: period.status,
      monthsStayed,
      daysStayed,
      isMessClosed: closedMessIds.has(period.messId),
      settlement,
      settlementStatus,
      dueAmount,
      finalNetAmount,
      monthCountWithData: pPoints.length,
      avgMealRate,
      totalPersonalCost,
      totalDeposits,
    };
  });
}

export function computePersonalCrossMessAnalytics(params: {
  timeline: ReadonlyArray<PersonalTimelineEntry>;
  monthlyPoints: ReadonlyArray<PersonalMonthPoint>;
}): PersonalCrossMessAnalytics {
  const { timeline, monthlyPoints } = params;
  const chronological = [...monthlyPoints].sort((a, b) =>
    a.monthKey !== b.monthKey
      ? a.monthKey.localeCompare(b.monthKey)
      : a.messName.localeCompare(b.messName)
  );

  const distinctMessIds = new Set(timeline.map((t) => t.messId));
  const totalMonthsStayed =
    Math.round(timeline.reduce((s, t) => s + t.monthsStayed, 0) * 10) / 10;

  const totalDeposits = roundTaka(chronological.reduce((s, p) => s + p.deposits, 0));
  const totalOwnBazar = roundTaka(chronological.reduce((s, p) => s + p.ownBazar, 0));
  const totalMeals = Math.round(chronological.reduce((s, p) => s + p.meals, 0) * 100) / 100;
  const totalPersonalCost = roundTaka(
    chronological.reduce((s, p) => s + p.totalPersonalCost, 0)
  );

  const ratePoints = chronological.filter((p) => p.mealRate !== null && p.mealRate > 0);
  const avgMealRate =
    ratePoints.length > 0
      ? Math.round(
          (ratePoints.reduce((s, p) => s + (p.mealRate ?? 0), 0) / ratePoints.length) * 100
        ) / 100
      : null;

  const costPoints = chronological.filter((p) => p.totalPersonalCost > 0);
  const avgMonthlyCost =
    costPoints.length > 0
      ? roundTaka(costPoints.reduce((s, p) => s + p.totalPersonalCost, 0) / costPoints.length)
      : null;

  let lowestMealRateMonth: PersonalMonthPoint | null = null;
  let highestMealRateMonth: PersonalMonthPoint | null = null;
  for (const pt of ratePoints) {
    if (!lowestMealRateMonth || (pt.mealRate ?? 0) < (lowestMealRateMonth.mealRate ?? 0)) {
      lowestMealRateMonth = pt;
    }
    if (!highestMealRateMonth || (pt.mealRate ?? 0) > (highestMealRateMonth.mealRate ?? 0)) {
      highestMealRateMonth = pt;
    }
  }

  const byMess = new Map<string, PersonalMessSummary>();
  for (const t of timeline) {
    const existing = byMess.get(t.messId) ?? {
      messId: t.messId,
      messName: t.messName,
      periodsCount: 0,
      monthsCount: 0,
      avgMealRate: null,
      avgMonthlyCost: null,
      totalDeposits: 0,
      totalPersonalCost: 0,
      totalMeals: 0,
    };
    existing.periodsCount += 1;
    byMess.set(t.messId, existing);
  }
  for (const [mid, summary] of byMess.entries()) {
    const mPts = chronological.filter((p) => p.messId === mid);
    summary.monthsCount = mPts.length;
    summary.totalDeposits = roundTaka(mPts.reduce((s, p) => s + p.deposits, 0));
    summary.totalPersonalCost = roundTaka(
      mPts.reduce((s, p) => s + p.totalPersonalCost, 0)
    );
    summary.totalMeals = Math.round(mPts.reduce((s, p) => s + p.meals, 0) * 100) / 100;
    const mRates = mPts.filter((p) => p.mealRate !== null && p.mealRate > 0);
    summary.avgMealRate =
      mRates.length > 0
        ? Math.round(
            (mRates.reduce((s, p) => s + (p.mealRate ?? 0), 0) / mRates.length) * 100
          ) / 100
        : null;
    const mCosts = mPts.filter((p) => p.totalPersonalCost > 0);
    summary.avgMonthlyCost =
      mCosts.length > 0
        ? roundTaka(mCosts.reduce((s, p) => s + p.totalPersonalCost, 0) / mCosts.length)
        : null;
  }

  return {
    hasAnyHistory: timeline.length > 0,
    hasTrendData: chronological.length >= 2,
    totalPeriods: timeline.length,
    totalDistinctMesses: distinctMessIds.size,
    totalMonthsStayed,
    totalDeposits,
    totalOwnBazar,
    totalMeals,
    totalPersonalCost,
    avgMonthlyCost,
    avgMealRate,
    lowestMealRateMonth,
    highestMealRateMonth,
    mealRateTrend: ratePoints,
    monthlyCostTrend: chronological,
    perMessSummaries: Array.from(byMess.values()),
  };
}

function buildRangeDeltaMetric(params: {
  id: CrossMessMetricDelta['id'];
  labelBn: string;
  labelEn: string;
  valueA: number | null;
  valueB: number | null;
  format: (v: number) => string;
  higherIsBad?: boolean;
}): CrossMessMetricDelta {
  const { id, labelBn, labelEn, valueA, valueB, format, higherIsBad = false } = params;
  const textA = valueA === null ? '—' : format(valueA);
  const textB = valueB === null ? '—' : format(valueB);

  if (valueA === null || valueB === null) {
    return {
      id,
      labelBn,
      labelEn,
      valueA,
      valueB,
      textA,
      textB,
      diffTextBn: '—',
      diffTextEn: '—',
      pctText: '',
      direction: 'same',
      tone: 'neutral',
    };
  }

  const diff = Math.round((valueA - valueB) * 100) / 100;
  if (Math.abs(diff) < 0.01) {
    return {
      id,
      labelBn,
      labelEn,
      valueA,
      valueB,
      textA,
      textB,
      diffTextBn: 'সমান',
      diffTextEn: 'Same',
      pctText: '0%',
      direction: 'same',
      tone: 'neutral',
    };
  }

  const up = diff > 0;
  const absDiff = Math.abs(diff);
  const pct =
    valueB !== 0 ? `${up ? '+' : '-'}${Math.round((absDiff / Math.abs(valueB)) * 100)}%` : '';
  const sign = up ? '+' : '-';
  const formattedAbs = format(absDiff);

  return {
    id,
    labelBn,
    labelEn,
    valueA,
    valueB,
    textA,
    textB,
    diffTextBn: `${sign}${formattedAbs}`,
    diffTextEn: `${sign}${formattedAbs}`,
    pctText: pct,
    direction: up ? 'up' : 'down',
    tone: higherIsBad ? (up ? 'bad' : 'good') : 'neutral',
  };
}

/**
 * Compares two personal periods/months (same mess or across different messes),
 * reusing the exact comparison semantics from Prompt 21.
 */
export function comparePersonalRangeSlices(params: {
  pointsA: ReadonlyArray<PersonalMonthPoint>;
  pointsB: ReadonlyArray<PersonalMonthPoint>;
}): CrossMessMetricDelta[] {
  const agg = (pts: ReadonlyArray<PersonalMonthPoint>) => {
    if (pts.length === 0) {
      return {
        mealRate: null as number | null,
        totalPersonalCost: null as number | null,
        meals: null as number | null,
        fixedShare: null as number | null,
        deposits: null as number | null,
      };
    }
    const rPts = pts.filter((p) => p.mealRate !== null && p.mealRate > 0);
    return {
      mealRate:
        rPts.length > 0
          ? Math.round(
              (rPts.reduce((s, p) => s + (p.mealRate ?? 0), 0) / rPts.length) * 100
            ) / 100
          : null,
      totalPersonalCost: roundTaka(pts.reduce((s, p) => s + p.totalPersonalCost, 0)),
      meals: Math.round(pts.reduce((s, p) => s + p.meals, 0) * 100) / 100,
      fixedShare: roundTaka(pts.reduce((s, p) => s + p.fixedShare, 0)),
      deposits: roundTaka(pts.reduce((s, p) => s + p.deposits, 0)),
    };
  };

  const a = agg(params.pointsA);
  const b = agg(params.pointsB);

  return [
    buildRangeDeltaMetric({
      id: 'mealRate',
      labelBn: 'গড় মিল রেট',
      labelEn: 'Avg Meal Rate',
      valueA: a.mealRate,
      valueB: b.mealRate,
      format: (v) => `৳${v.toFixed(2)}`,
      higherIsBad: true,
    }),
    buildRangeDeltaMetric({
      id: 'totalPersonalCost',
      labelBn: 'ব্যক্তিগত খরচ',
      labelEn: 'Personal Cost',
      valueA: a.totalPersonalCost,
      valueB: b.totalPersonalCost,
      format: (v) => formatTaka(v),
      higherIsBad: true,
    }),
    buildRangeDeltaMetric({
      id: 'meals',
      labelBn: 'মোট মিল',
      labelEn: 'Total Meals',
      valueA: a.meals,
      valueB: b.meals,
      format: (v) => String(v),
    }),
    buildRangeDeltaMetric({
      id: 'fixedShare',
      labelBn: 'ফিক্সড খরচ',
      labelEn: 'Fixed Share',
      valueA: a.fixedShare,
      valueB: b.fixedShare,
      format: (v) => formatTaka(v),
      higherIsBad: true,
    }),
    buildRangeDeltaMetric({
      id: 'deposits',
      labelBn: 'মোট জমা',
      labelEn: 'Deposits',
      valueA: a.deposits,
      valueB: b.deposits,
      format: (v) => formatTaka(v),
    }),
  ];
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (s.includes('"') || s.includes(',') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildPersonalHistoryCsv(params: {
  userName: string;
  timeline: ReadonlyArray<PersonalTimelineEntry>;
  monthlyPoints: ReadonlyArray<PersonalMonthPoint>;
  analytics: PersonalCrossMessAnalytics;
  lang: AppLanguage;
}): string {
  const { userName, timeline, monthlyPoints, analytics, lang } = params;
  const en = lang === 'en';
  const rows: string[] = [];

  rows.push(
    escapeCsvCell(en ? `Personal Mess History — ${userName}` : `আমার মেস ইতিহাস — ${userName}`)
  );
  rows.push('');

  // Section 1: Membership Periods Timeline
  rows.push(
    (en
      ? ['Mess', 'Area', 'Role', 'Join Date', 'Leave Date', 'Months', 'Status', 'Settlement']
      : ['মেস', 'এলাকা', 'ভূমিকা', 'যোগদান', 'বিদায়', 'মাস', 'অবস্থা', 'নিষ্পত্তি']
    )
      .map(escapeCsvCell)
      .join(',')
  );

  for (const item of timeline) {
    const settlementText =
      item.settlementStatus === 'active'
        ? en
          ? 'Active'
          : 'বর্তমান'
        : item.settlementStatus === 'due'
          ? en
            ? `Due ৳${item.dueAmount}`
            : `বাকি ৳${item.dueAmount}`
          : item.settlementStatus === 'settled'
            ? en
              ? 'Settled'
              : 'পরিশোধিত'
            : en
              ? 'No slip'
              : 'স্লিপ নেই';
    rows.push(
      [
        item.messName,
        item.area,
        item.role,
        formatDisplayDate(item.joinDate, lang),
        item.leaveDate ? formatDisplayDate(item.leaveDate, lang) : en ? 'Present' : 'বর্তমান',
        item.monthsStayed,
        item.status === 'active' ? (en ? 'Active' : 'সক্রিয়') : en ? 'Left' : 'আর্কাইভ',
        settlementText,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  rows.push('');

  // Section 2: Monthly Own Records
  rows.push(
    (en
      ? [
          'Month',
          'Mess',
          'Meals',
          'Meal Rate',
          'Meal Cost',
          'Fixed Share',
          'Fines',
          'Total Cost',
          'Deposits',
          'Own Bazar',
        ]
      : [
          'মাস',
          'মেস',
          'মিল',
          'মিল রেট',
          'মিল খরচ',
          'ফিক্সড খরচ',
          'জরিমানা',
          'মোট খরচ',
          'জমা',
          'নিজ পকেট বাজার',
        ]
    )
      .map(escapeCsvCell)
      .join(',')
  );

  const sortedPts = [...monthlyPoints].sort((a, b) => a.monthKey.localeCompare(b.monthKey));
  for (const p of sortedPts) {
    rows.push(
      [
        formatMonthYearLabel(p.monthKey, lang),
        p.messName,
        p.meals,
        p.mealRate !== null ? p.mealRate.toFixed(2) : '',
        p.mealCost,
        p.fixedShare,
        p.fines,
        p.totalPersonalCost,
        p.deposits,
        p.ownBazar,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  rows.push('');
  rows.push(
    [
      en ? 'Total Deposits' : 'মোট জমা',
      analytics.totalDeposits,
      en ? 'Total Personal Cost' : 'মোট খরচ',
      analytics.totalPersonalCost,
      en ? 'Avg Monthly Cost' : 'গড় মাসিক খরচ',
      analytics.avgMonthlyCost ?? '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  // UTF-8 BOM for proper Bangla rendering in Excel/Sheets
  return `\uFEFF${rows.join('\n')}`;
}
