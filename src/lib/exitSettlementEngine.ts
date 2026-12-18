import type { Timestamp } from 'firebase/firestore';
import {
  addDaysYMD,
  diffDaysYMD,
  formatDisplayDate,
  formatMonthYearLabel,
  getMessMonthRange,
  getTodayDhakaYMD,
  isValidYMD,
  type MessMonthRange,
} from './dateUtils';
import { roundTaka, formatTaka, type BazarEntry } from './bazarEngine';
import {
  computeMemberDaysInMonth,
  type DepositEntry,
  type DepositRequestEntry,
  type FixedCostEntry,
} from './financeEngine';
import { computeHisab } from './hisabEngine';
import {
  computeMonthSummary,
  type MealEntry,
  type MealSettings,
} from './mealEngine';
import type { MonthRecord } from './monthCloseEngine';
import type { MessMember, MessRoom } from './messService';
import type { PlanLeaveContext } from './planLeaveFineEngine';
import type { AppLanguage } from './i18n';

export const EXIT_UNDO_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export interface ExitSettlementRecord {
  id: string;
  messId: string;
  memberId: string;
  memberUid: string | null;
  memberName: string;
  joinDate: string;
  leaveDate: string;
  reason: string | null;
  monthKey: string;
  daysPresent: number;
  monthTotalDays: number;
  mealsUpToLeave: number;
  mealRateUpToToday: number;
  mealCost: number;
  fixedShare: number;
  fixedProRataNote: string | null;
  finesTotal: number;
  depositsTotal: number;
  ownBazarTotal: number;
  ownFixedPaidTotal: number;
  carryForward: number;
  monthlyNetBalance: number;
  advanceHeldBefore: number;
  advanceRefundDue: number;
  finalNetAmount: number;
  previousRoomId: string | null;
  previousRoomName: string | null;
  previousBed: string;
  toLetDraftId: string | null;
  status: 'confirmed' | 'undone';
  confirmedBy: string;
  confirmedByName: string;
  confirmedAt?: Timestamp | null;
  confirmedAtMs: number;
  memberConfirmed: boolean;
  memberConfirmedBy: string | null;
  memberConfirmedAt?: Timestamp | null;
  undoneReason: string | null;
  undoneBy: string | null;
  undoneByName: string | null;
  undoneAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ToLetDraftRecord {
  id: string;
  messId: string;
  settlementId: string;
  memberId: string;
  memberName: string;
  roomId: string | null;
  roomName: string | null;
  bed: string;
  monthlyRentEstimate: number | null;
  availableFrom: string;
  title: string;
  note: string;
  status: 'draft' | 'published' | 'cancelled';
  publishedPostId?: string | null;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ExitSettlementPreview {
  memberId: string;
  memberName: string;
  joinDate: string;
  leaveDate: string;
  monthRange: MessMonthRange;
  daysPresent: number;
  monthTotalDays: number;
  mealsUpToLeave: number;
  mealRateUpToToday: number | null;
  mealCost: number;
  fixedShare: number;
  fixedProRataNote: string | null;
  finesTotal: number;
  depositsTotal: number;
  ownBazarTotal: number;
  ownFixedPaidTotal: number;
  carryForward: number;
  /** Signed monthly net balance (+পাবে / -দিবে) reconciling with Hisab */
  monthlyNetBalance: number;
  advanceHeldBefore: number;
  advanceRefundDue: number;
  /** Final net = monthlyNetBalance + advanceRefundDue (+ফেরত পাবে / -দিতে হবে) */
  finalNetAmount: number;
  previousRoomId: string | null;
  previousRoomName: string | null;
  previousBed: string;
  estimatedSeatRent: number | null;
  cancelledBookingsCount: number;
}

function roundHalfUpTaka(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return val >= 0 ? Math.floor(val + 0.5) : -Math.floor(Math.abs(val) + 0.5);
}

export function canUndoExitSettlement(
  settlement: Pick<ExitSettlementRecord, 'status' | 'confirmedAtMs'>,
  nowMs: number = Date.now()
): { allowed: boolean; daysLeft: number } {
  if (settlement.status !== 'confirmed' || !settlement.confirmedAtMs) {
    return { allowed: false, daysLeft: 0 };
  }
  const elapsed = Math.max(0, nowMs - settlement.confirmedAtMs);
  if (elapsed > EXIT_UNDO_WINDOW_MS) {
    return { allowed: false, daysLeft: 0 };
  }
  const msLeft = EXIT_UNDO_WINDOW_MS - elapsed;
  const daysLeft = Math.max(1, Math.ceil(msLeft / (24 * 60 * 60 * 1000)));
  return { allowed: true, daysLeft };
}

/**
 * Estimates seat monthly rent from confirmed fixed costs tagged `rent` in the mess (manager helper for To-let draft).
 */
export function estimateMonthlySeatRent(
  fixedCosts: FixedCostEntry[],
  monthKey: string,
  activeMemberCount: number
): number | null {
  const rentItems = fixedCosts.filter(
    (fc) =>
      fc.status === 'confirmed' &&
      fc.monthKey === monthKey &&
      fc.category === 'rent' &&
      fc.amount > 0
  );
  if (rentItems.length === 0) return null;
  const totalRent = rentItems.reduce((sum, fc) => sum + fc.amount, 0);
  const divisor = Math.max(1, activeMemberCount);
  return roundTaka(totalRent / divisor);
}

/**
 * Pure Exit Settlement Calculator.
 * Reconciles exact meal, fixed cost, fine, deposit, own bazar/fixed credit, carry-forward,
 * and advance held (strictly separated on its own line before final net sum).
 */
export function computeExitSettlementPreview(params: {
  member: MessMember;
  members: MessMember[];
  rooms: MessRoom[];
  leaveDate: string;
  monthStartDay: number;
  mealSettings: MealSettings;
  mealEntriesByKey: ReadonlyMap<string, MealEntry>;
  bazarUpToMonth: BazarEntry[];
  depositsUpToMonth: DepositEntry[];
  fixedCostsUpToMonth: FixedCostEntry[];
  depositRequests: DepositRequestEntry[];
  monthsByKey: ReadonlyMap<string, MonthRecord>;
  planLeaveCtx: PlanLeaveContext;
  advanceHeld: number;
  cancelledBookingsCount?: number;
  todayYMD?: string;
}): ExitSettlementPreview {
  const todayYMD = params.todayYMD ?? getTodayDhakaYMD();
  const cleanLeaveDate = isValidYMD(params.leaveDate) ? params.leaveDate : todayYMD;
  const monthRange = getMessMonthRange(cleanLeaveDate, params.monthStartDay);

  const simulatedMembers = params.members.map((m) =>
    m.id === params.member.id
      ? {
          ...m,
          status: 'left' as const,
          leaveDate: cleanLeaveDate,
        }
      : m
  );
  const simulatedMember =
    simulatedMembers.find((m) => m.id === params.member.id) ?? {
      ...params.member,
      status: 'left' as const,
      leaveDate: cleanLeaveDate,
    };

  const hisab = computeHisab({
    monthRange,
    members: simulatedMembers,
    mealSettings: params.mealSettings,
    mealEntriesByKey: params.mealEntriesByKey,
    bazarUpToMonth: params.bazarUpToMonth,
    depositsUpToMonth: params.depositsUpToMonth,
    fixedCostsUpToMonth: params.fixedCostsUpToMonth,
    depositRequests: params.depositRequests,
    monthsByKey: params.monthsByKey,
    planLeave: params.planLeaveCtx,
  });

  const hisabRow = hisab.byMemberId.get(params.member.id);
  const mealRateUpToToday = hisab.mealRate;

  // Count meals up to cleanLeaveDate inside this mess-month:
  // When leaveDate <= todayYMD, computeHisab's totalMeals is already exact.
  // When leaveDate > todayYMD (within running month), include scheduled meals up to leaveDate.
  let mealsUpToLeave = hisabRow?.totalMeals ?? 0;
  let mealCostRaw = hisabRow?.mealCostRaw ?? 0;
  if (cleanLeaveDate > todayYMD) {
    const endUpToLeave =
      cleanLeaveDate < monthRange.endDate ? cleanLeaveDate : monthRange.endDate;
    const summaryUpToLeave = computeMonthSummary(
      simulatedMembers,
      monthRange.startDate,
      endUpToLeave,
      params.mealEntriesByKey,
      params.mealSettings,
      params.planLeaveCtx
    );
    const mStats = summaryUpToLeave.memberTotals.find(
      (row) => row.member.id === params.member.id
    );
    if (mStats) {
      mealsUpToLeave = mStats.totalMeals;
      mealCostRaw = mealRateUpToToday !== null ? mealsUpToLeave * mealRateUpToToday : 0;
    }
  }

  const mealCost = roundHalfUpTaka(mealCostRaw);
  const fixedShare = hisabRow?.fixedShare ?? 0;
  const finesTotal = hisabRow?.fineTotal ?? 0;
  const depositsTotal = hisabRow?.deposits ?? 0;
  const ownBazarTotal = hisabRow?.ownBazarPaid ?? 0;
  const ownFixedPaidTotal = hisabRow?.ownFixedPaid ?? 0;
  const carryForward = hisabRow?.carry ?? 0;

  const daysPresent = computeMemberDaysInMonth(
    simulatedMember,
    monthRange.startDate,
    monthRange.endDate
  );
  const monthTotalDays = Math.max(
    1,
    diffDaysYMD(monthRange.startDate, monthRange.endDate) + 1
  );

  const fixedProRataNote =
    fixedShare > 0 && cleanLeaveDate < monthRange.endDate
      ? `উপস্থিতি: ${daysPresent}/${monthTotalDays} দিন (মাসের ফিক্সড হিসাব অনুযায়ী)`
      : null;

  const totalCostRaw = mealCostRaw + fixedShare + finesTotal;
  const totalCreditRaw = depositsTotal + ownBazarTotal + ownFixedPaidTotal;
  const monthlyNetBalanceRaw = totalCreditRaw - totalCostRaw + carryForward;
  const monthlyNetBalance = roundHalfUpTaka(monthlyNetBalanceRaw);

  const advanceHeldBefore = Math.max(0, Math.round(params.advanceHeld));
  const advanceRefundDue = advanceHeldBefore;
  const finalNetAmount = monthlyNetBalance + advanceRefundDue;

  const prevRoom = params.member.roomId
    ? params.rooms.find((r) => r.id === params.member.roomId) ?? null
    : null;

  const activeCount = params.members.filter((m) => m.status === 'active').length;
  const estimatedSeatRent = estimateMonthlySeatRent(
    params.fixedCostsUpToMonth,
    monthRange.monthKey,
    activeCount
  );

  return {
    memberId: params.member.id,
    memberName: params.member.name,
    joinDate: params.member.joinDate,
    leaveDate: cleanLeaveDate,
    monthRange,
    daysPresent,
    monthTotalDays,
    mealsUpToLeave,
    mealRateUpToToday,
    mealCost,
    fixedShare,
    fixedProRataNote,
    finesTotal,
    depositsTotal,
    ownBazarTotal,
    ownFixedPaidTotal,
    carryForward,
    monthlyNetBalance,
    advanceHeldBefore,
    advanceRefundDue,
    finalNetAmount,
    previousRoomId: params.member.roomId,
    previousRoomName: prevRoom?.name ?? null,
    previousBed: params.member.bed ?? '',
    estimatedSeatRent,
    cancelledBookingsCount: params.cancelledBookingsCount ?? 0,
  };
}

export function formatExitSettlementWhatsAppText(params: {
  settlement: Pick<
    ExitSettlementRecord,
    | 'memberName'
    | 'joinDate'
    | 'leaveDate'
    | 'monthKey'
    | 'daysPresent'
    | 'monthTotalDays'
    | 'mealsUpToLeave'
    | 'mealRateUpToToday'
    | 'mealCost'
    | 'fixedShare'
    | 'finesTotal'
    | 'depositsTotal'
    | 'ownBazarTotal'
    | 'ownFixedPaidTotal'
    | 'carryForward'
    | 'monthlyNetBalance'
    | 'advanceHeldBefore'
    | 'advanceRefundDue'
    | 'finalNetAmount'
    | 'status'
  >;
  messName: string;
  lang?: AppLanguage;
}): string {
  const { settlement: s, messName, lang = 'bn' } = params;
  const monthLabel = formatMonthYearLabel(s.monthKey, lang);
  const netLine =
    s.finalNetAmount >= 0
      ? lang === 'en'
        ? `Net refund due: ${formatTaka(s.finalNetAmount)}`
        : `চূড়ান্ত ফেরত পাবে: ${formatTaka(s.finalNetAmount)}`
      : lang === 'en'
        ? `Net payable by member: ${formatTaka(Math.abs(s.finalNetAmount))}`
        : `চূড়ান্ত দিতে হবে: ${formatTaka(Math.abs(s.finalNetAmount))}`;

  if (lang === 'en') {
    const lines = [
      `*${messName} — Exit Settlement Slip*`,
      `Member: ${s.memberName}`,
      `Period: ${formatDisplayDate(s.joinDate)} → ${formatDisplayDate(s.leaveDate)} (${monthLabel})`,
      `Present: ${s.daysPresent}/${s.monthTotalDays} days`,
      `--- Monthly Hisab ---`,
      `Meals (${s.mealsUpToLeave} × ৳${s.mealRateUpToToday.toFixed(2)} today's rate): ${formatTaka(s.mealCost)}`,
      `Fixed share: ${formatTaka(s.fixedShare)}`,
      `Fines: ${formatTaka(s.finesTotal)}`,
      `Deposits + Own Bazar/Fixed: ${formatTaka(s.depositsTotal + s.ownBazarTotal + s.ownFixedPaidTotal)}`,
      ...(s.carryForward !== 0 ? [`Carry-forward: ${formatTaka(s.carryForward)}`] : []),
      `Monthly net: ${s.monthlyNetBalance >= 0 ? 'Receives' : 'Owes'} ${formatTaka(Math.abs(s.monthlyNetBalance))}`,
      `--- Security Deposit (Outside Hisab) ---`,
      `Advance refund: ${formatTaka(s.advanceRefundDue)}`,
      `*${netLine}*`,
    ];
    return lines.join('\n');
  }

  const lines = [
    `*${messName} — মেস ছাড়ার চূড়ান্ত হিসাব*`,
    `সদস্য: ${s.memberName}`,
    `সময়কাল: ${formatDisplayDate(s.joinDate)} → ${formatDisplayDate(s.leaveDate)} (${monthLabel})`,
    `উপস্থিতি: ${s.daysPresent}/${s.monthTotalDays} দিন`,
    `--- মাসের হিসাব ---`,
    `মিল (${s.mealsUpToLeave} × ৳${s.mealRateUpToToday.toFixed(2)} আজ পর্যন্ত রেট): ${formatTaka(s.mealCost)}`,
    `ফিক্সড খরচ: ${formatTaka(s.fixedShare)}`,
    `জরিমানা: ${formatTaka(s.finesTotal)}`,
    `জমা + নিজ পকেট খরচ: ${formatTaka(s.depositsTotal + s.ownBazarTotal + s.ownFixedPaidTotal)}`,
    ...(s.carryForward !== 0
      ? [`পূর্বের জের: ${s.carryForward >= 0 ? '+' : '-'}${formatTaka(Math.abs(s.carryForward))}`]
      : []),
    `মাসের নিট: ${s.monthlyNetBalance >= 0 ? 'পাবে' : 'দিবে'} ${formatTaka(Math.abs(s.monthlyNetBalance))}`,
    `--- অগ্রিম জামানত (হিসাবের বাইরে) ---`,
    `অগ্রিম ফেরত: ${formatTaka(s.advanceRefundDue)}`,
    `*${netLine}*`,
  ];
  return lines.join('\n');
}

export function suggestToLetAvailableFrom(leaveDate: string, monthEnd: string): string {
  const next = addDaysYMD(leaveDate, 1);
  if (isValidYMD(monthEnd) && next > monthEnd) return leaveDate;
  return next;
}
