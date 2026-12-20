import type { Timestamp } from 'firebase/firestore';
import type { BazarEntry } from './bazarEngine';
import type { BazarBooking } from './bazarBookingEngine';
import { computeMemberDaysInMonth, type DepositEntry } from './financeEngine';
import type { MessMember } from './messService';
import type { FineDoc, LeaveDoc } from './planLeaveFineEngine';

export const BEST_MEMBER_FORMULA_VERSION = 'v1';

export const BEST_MEMBER_WEIGHTS = {
  onTimeDeposit: 30,
  bazarDuty: 30,
  fines: 20,
  attendance: 20,
} as const;

export interface BestMemberScoreBreakdown {
  memberId: string;
  memberName: string;
  onTimeDepositPts: number; // 0 | 18 | 30
  bazarDutyPts: number; // 0 | 20 | 30
  finesPts: number; // 5 | 12 | 20
  attendancePts: number; // 0..20
  totalScore: number; // 0..100
  hasDepositInMonth: boolean;
  hasCompletedBazar: boolean;
  activeFinesTotal: number;
  effectiveDaysPresent: number;
  daysInMonth: number;
}

export interface BestMemberResult {
  monthKey: string;
  winners: BestMemberScoreBreakdown[];
  topScore: number;
  isTie: boolean;
  /** True only when at least one active member has real deposit/bazar activity this month. */
  hasMeaningfulActivity: boolean;
  formulaVersion: typeof BEST_MEMBER_FORMULA_VERSION;
}

export interface BestMemberBadgeRecord {
  id: string; // monthKey
  messId: string;
  monthKey: string;
  winnerMemberIds: string[];
  winnerNames: string[];
  topScore: number;
  isTie: boolean;
  formulaVersion: string;
  createdAt?: Timestamp | null;
}

function diffDaysUTC(startYMD: string, endYMD: string): number {
  const sp = startYMD.split('-').map(Number);
  const ep = endYMD.split('-').map(Number);
  if (sp.length !== 3 || ep.length !== 3) return 0;
  return Math.floor(
    (Date.UTC(ep[0], ep[1] - 1, ep[2]) - Date.UTC(sp[0], sp[1] - 1, sp[2])) / 86_400_000
  );
}

function countLeaveOverlapDays(
  leaves: ReadonlyArray<LeaveDoc>,
  memberId: string,
  monthStart: string,
  monthEnd: string
): number {
  let total = 0;
  for (const lv of leaves) {
    if (lv.memberId !== memberId) continue;
    if (lv.status !== 'approved') continue;
    const from = lv.fromDate > monthStart ? lv.fromDate : monthStart;
    const to = lv.toDate < monthEnd ? lv.toDate : monthEnd;
    if (from <= to) total += diffDaysUTC(from, to) + 1;
  }
  return total;
}

/**
 * Automated, transparent Member of the Month calculation using REAL records only.
 * - Tie = shared badge (all members tied at topScore > 0).
 * - Never exposes a worst-member shaming list (only winners returned).
 * - Never mutates হিসাব amounts.
 */
export function computeBestMemberOfMonth(params: {
  monthKey: string;
  monthStart: string;
  monthEnd: string;
  members: ReadonlyArray<MessMember>;
  deposits: ReadonlyArray<DepositEntry>;
  bazarEntries: ReadonlyArray<BazarEntry>;
  bookings?: ReadonlyArray<BazarBooking>;
  fines?: ReadonlyArray<FineDoc>;
  leaves?: ReadonlyArray<LeaveDoc>;
}): BestMemberResult {
  const daysInMonth = Math.max(1, diffDaysUTC(params.monthStart, params.monthEnd) + 1);
  const scores: BestMemberScoreBreakdown[] = [];
  let hasMeaningfulActivity = false;

  const activeInMonth = params.members.filter(
    (m) => computeMemberDaysInMonth(m, params.monthStart, params.monthEnd) > 0
  );

  for (const m of activeInMonth) {
    // 1. On-time Deposit (30 pts): confirmed deposit within first 10 days of mess-month
    let onTimeDepositPts = 0;
    let hasDepositInMonth = false;
    for (const d of params.deposits) {
      if (d.memberId !== m.id || d.status !== 'confirmed') continue;
      if (d.date < params.monthStart || d.date > params.monthEnd) continue;
      hasDepositInMonth = true;
      const offset = diffDaysUTC(params.monthStart, d.date);
      if (offset >= 0 && offset <= 9) {
        onTimeDepositPts = BEST_MEMBER_WEIGHTS.onTimeDeposit;
        break;
      }
      onTimeDepositPts = Math.max(onTimeDepositPts, 18);
    }

    // 2. Bazar Duty Done (30 pts): approved bazar entry or completed booking
    let bazarDutyPts = 0;
    let hasCompletedBazar = false;
    for (const b of params.bazarEntries) {
      if (b.memberId !== m.id) continue;
      if (b.date < params.monthStart || b.date > params.monthEnd) continue;
      if (b.status === 'approved') {
        bazarDutyPts = BEST_MEMBER_WEIGHTS.bazarDuty;
        hasCompletedBazar = true;
        break;
      }
      if (b.status === 'pending') {
        bazarDutyPts = Math.max(bazarDutyPts, 20);
      }
    }
    if (!hasCompletedBazar && params.bookings) {
      for (const bk of params.bookings) {
        const bkStatus = bk.status as string;
        if (bk.memberId === m.id && bk.date >= params.monthStart && bk.date <= params.monthEnd) {
          if (bkStatus === 'done' || bkStatus === 'completed') {
            bazarDutyPts = BEST_MEMBER_WEIGHTS.bazarDuty;
            hasCompletedBazar = true;
            break;
          }
        }
      }
    }

    // 3. Fines Zero / Low (20 pts): only active (non-waived) fines in month
    let activeFinesTotal = 0;
    if (params.fines) {
      for (const f of params.fines) {
        if (f.memberId !== m.id || f.status !== 'active') continue;
        if (f.date < params.monthStart || f.date > params.monthEnd) continue;
        activeFinesTotal += Number.isFinite(f.amount) && f.amount > 0 ? f.amount : 0;
      }
    }
    const finesPts =
      activeFinesTotal === 0 ? BEST_MEMBER_WEIGHTS.fines : activeFinesTotal <= 200 ? 12 : 5;

    // 4. Attendance / Presence (20 pts): days present minus approved leave days
    const memberDays = computeMemberDaysInMonth(m, params.monthStart, params.monthEnd);
    const leaveDays = params.leaves
      ? countLeaveOverlapDays(params.leaves, m.id, params.monthStart, params.monthEnd)
      : 0;
    const effectiveDaysPresent = Math.max(0, memberDays - leaveDays);
    const attendancePts = Math.min(
      BEST_MEMBER_WEIGHTS.attendance,
      Math.max(0, Math.round((BEST_MEMBER_WEIGHTS.attendance * effectiveDaysPresent) / daysInMonth))
    );

    if (hasDepositInMonth || hasCompletedBazar) {
      hasMeaningfulActivity = true;
    }

    const totalScore = onTimeDepositPts + bazarDutyPts + finesPts + attendancePts;
    scores.push({
      memberId: m.id,
      memberName: m.name,
      onTimeDepositPts,
      bazarDutyPts,
      finesPts,
      attendancePts,
      totalScore,
      hasDepositInMonth,
      hasCompletedBazar,
      activeFinesTotal,
      effectiveDaysPresent,
      daysInMonth,
    });
  }

  if (!hasMeaningfulActivity || scores.length === 0) {
    return {
      monthKey: params.monthKey,
      winners: [],
      topScore: 0,
      isTie: false,
      hasMeaningfulActivity: false,
      formulaVersion: BEST_MEMBER_FORMULA_VERSION,
    };
  }

  const topScore = Math.max(...scores.map((s) => s.totalScore));
  const winners =
    topScore > 0
      ? scores
          .filter((s) => s.totalScore === topScore)
          .sort((a, b) => a.memberName.localeCompare(b.memberName))
      : [];

  return {
    monthKey: params.monthKey,
    winners,
    topScore,
    isTie: winners.length > 1,
    hasMeaningfulActivity: true,
    formulaVersion: BEST_MEMBER_FORMULA_VERSION,
  };
}
