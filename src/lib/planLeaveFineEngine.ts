import {
  diffDaysYMD,
  formatDisplayDate,
  getWeekdayIndex,
  isValidYMD,
  listDatesInRange,
} from './dateUtils';

/**
 * Prompt 23 — Standing meal plan + leave/away + fines (জরিমানা).
 * Pure resolve/math only; Firestore access lives in planLeaveFineService.ts.
 *
 * Resolve order for one member-day (spec):
 *   manual meal entry > approved leave > standing plan > default-ON
 * The manual/default ends of that chain stay in mealEngine.resolveMemberDayMeal;
 * this module answers "is the member on approved leave that day?" and
 * "what does the standing plan say that day?".
 *
 * Past-day protection: a plan only applies from its effectiveFrom (never past,
 * enforced on save), and a leave only applies from appliesFrom =
 * max(fromDate, the day the leave was created) — so approving/adding a leave
 * can never silently rewrite days that already passed or a closed month.
 */

export type WeekdayKey = 'sat' | 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri';

export const WEEKDAY_ORDER: readonly WeekdayKey[] = [
  'sat',
  'sun',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
];

export const WEEKDAY_LABELS: Record<WeekdayKey, { bn: string; en: string }> = {
  sat: { bn: 'শনিবার', en: 'Saturday' },
  sun: { bn: 'রবিবার', en: 'Sunday' },
  mon: { bn: 'সোমবার', en: 'Monday' },
  tue: { bn: 'মঙ্গলবার', en: 'Tuesday' },
  wed: { bn: 'বুধবার', en: 'Wednesday' },
  thu: { bn: 'বৃহস্পতিবার', en: 'Thursday' },
  fri: { bn: 'শুক্রবার', en: 'Friday' },
};

const WEEKDAY_BY_UTC_DAY: Record<number, WeekdayKey> = {
  0: 'sun',
  1: 'mon',
  2: 'tue',
  3: 'wed',
  4: 'thu',
  5: 'fri',
  6: 'sat',
};

export function weekdayKeyForYMD(ymd: string): WeekdayKey {
  return WEEKDAY_BY_UTC_DAY[getWeekdayIndex(ymd)] ?? 'sat';
}

export interface DayPlan {
  breakfast: boolean;
  lunch: boolean;
  dinner: boolean;
}

export type WeeklyPlan = Record<WeekdayKey, DayPlan>;

export type MealPlanStatus = 'active' | 'superseded' | 'pending' | 'rejected';

export interface MealPlanDoc {
  id: string;
  messId: string;
  memberId: string;
  weekly: WeeklyPlan;
  /** First day (YYYY-MM-DD, Asia/Dhaka) this plan applies; never in the past at save time. */
  effectiveFrom: string;
  status: MealPlanStatus;
  createdBy: string;
  createdByName: string;
  decidedBy: string | null;
  decidedByName: string | null;
  createdAtMs: number;
}

export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface LeaveDoc {
  id: string;
  messId: string;
  memberId: string;
  fromDate: string;
  toDate: string;
  /**
   * First day the leave actually turns meals off: max(fromDate, creation day).
   * Days before this are never rewritten (past/closed-month protection).
   */
  appliesFrom: string;
  reason: string;
  status: LeaveStatus;
  createdBy: string;
  createdByName: string;
  decidedBy: string | null;
  decidedByName: string | null;
  createdAtMs: number;
}

export type FineStatus = 'active' | 'waived';

export interface FineComment {
  id: string;
  authorUid: string;
  authorName: string;
  text: string;
  atMs: number;
  /** True when this comment is the member disputing the fine. */
  dispute: boolean;
}

export interface FineDoc {
  id: string;
  messId: string;
  memberId: string;
  amount: number;
  reason: string;
  /** YYYY-MM-DD (Asia/Dhaka); decides which mess-month's হিসাব carries the fine. */
  date: string;
  note: string;
  status: FineStatus;
  createdBy: string;
  createdByName: string;
  waivedBy: string | null;
  waivedByName: string | null;
  waiveReason: string | null;
  waivedAtMs: number | null;
  comments: FineComment[];
  createdAtMs: number;
}

export type LeaveFixedCostSetting = 'count' | 'prorata';

export interface PlanLeaveContext {
  messId: string;
  plans: MealPlanDoc[];
  leaves: LeaveDoc[];
  fines: FineDoc[];
  leaveFixedCost: LeaveFixedCostSetting;
  /** True once the first Firestore snapshots arrived (avoid false-zero flashes). */
  ready: boolean;
}

export const EMPTY_PLAN_LEAVE_CONTEXT: PlanLeaveContext = {
  messId: '',
  plans: [],
  leaves: [],
  fines: [],
  leaveFixedCost: 'count',
  ready: false,
};

/**
 * Live registry for the currently selected mess, maintained by MessContext.
 * Meal/হিসাব engines read it when no explicit context is passed, so every
 * existing caller (হিসাব, report, comparison, settle-up, dashboard, survey)
 * resolves the same plan/leave/fine numbers without a second formula.
 * Cleared on mess switch/sign-out so one mess's data never leaks into another.
 */
let liveContext: PlanLeaveContext | null = null;

export function setLivePlanLeaveContext(ctx: PlanLeaveContext | null): void {
  liveContext = ctx;
}

export function getLivePlanLeaveContext(): PlanLeaveContext | null {
  return liveContext;
}

export function allMealsDayPlan(on: boolean): DayPlan {
  return { breakfast: on, lunch: on, dinner: on };
}

export function makeWeeklyPlan(day: DayPlan): WeeklyPlan {
  return {
    sat: { ...day },
    sun: { ...day },
    mon: { ...day },
    tue: { ...day },
    wed: { ...day },
    thu: { ...day },
    fri: { ...day },
  };
}

export type PlanPresetId = 'all' | 'lunch-dinner' | 'friday-off' | 'dinner-only';

export const PLAN_PRESETS: readonly {
  id: PlanPresetId;
  bn: string;
  en: string;
}[] = [
  { id: 'all', bn: 'সব মিল চালু', en: 'All meals on' },
  { id: 'lunch-dinner', bn: 'শুধু দুপুর+রাত', en: 'Lunch + dinner only' },
  { id: 'friday-off', bn: 'শুক্রবার বন্ধ', en: 'Friday off' },
  { id: 'dinner-only', bn: 'শুধু রাত', en: 'Dinner only' },
];

export function applyPlanPreset(preset: PlanPresetId): WeeklyPlan {
  if (preset === 'all') return makeWeeklyPlan(allMealsDayPlan(true));
  if (preset === 'lunch-dinner') {
    return makeWeeklyPlan({ breakfast: false, lunch: true, dinner: true });
  }
  if (preset === 'dinner-only') {
    return makeWeeklyPlan({ breakfast: false, lunch: false, dinner: true });
  }
  const weekly = makeWeeklyPlan(allMealsDayPlan(true));
  weekly.fri = allMealsDayPlan(false);
  return weekly;
}

/**
 * The plan in force for a member on a day: latest effectiveFrom <= date among
 * active/superseded plans (history is kept, so a superseded plan still
 * explains the days it covered). Pending/rejected requests never apply.
 */
export function planForMemberOnDate(
  plans: readonly MealPlanDoc[],
  memberId: string,
  dateYMD: string,
  previousMemberId?: string | null
): MealPlanDoc | null {
  let best: MealPlanDoc | null = null;
  for (const plan of plans) {
    if (plan.memberId !== memberId && plan.memberId !== previousMemberId) {
      continue;
    }
    if (plan.status !== 'active' && plan.status !== 'superseded') continue;
    if (!isValidYMD(plan.effectiveFrom) || plan.effectiveFrom > dateYMD) {
      continue;
    }
    if (
      !best ||
      plan.effectiveFrom > best.effectiveFrom ||
      (plan.effectiveFrom === best.effectiveFrom &&
        plan.createdAtMs > best.createdAtMs)
    ) {
      best = plan;
    }
  }
  return best;
}

export function currentPlanForMember(
  plans: readonly MealPlanDoc[],
  memberId: string,
  todayYMD: string,
  previousMemberId?: string | null
): MealPlanDoc | null {
  return planForMemberOnDate(plans, memberId, todayYMD, previousMemberId);
}

/** Standing-plan meals for one day, or null when no plan covers that day. */
export function plannedDayMeals(
  plans: readonly MealPlanDoc[],
  memberId: string,
  dateYMD: string,
  previousMemberId?: string | null
): DayPlan | null {
  const plan = planForMemberOnDate(plans, memberId, dateYMD, previousMemberId);
  if (!plan) return null;
  return plan.weekly[weekdayKeyForYMD(dateYMD)] ?? null;
}

export function approvedLeaveOnDate(
  leaves: readonly LeaveDoc[],
  memberId: string,
  dateYMD: string,
  previousMemberId?: string | null
): LeaveDoc | null {
  for (const leave of leaves) {
    if (leave.memberId !== memberId && leave.memberId !== previousMemberId) {
      continue;
    }
    if (leave.status !== 'approved') continue;
    const start =
      leave.appliesFrom && leave.appliesFrom > leave.fromDate
        ? leave.appliesFrom
        : leave.fromDate;
    if (dateYMD >= start && dateYMD <= leave.toDate) return leave;
  }
  return null;
}

export function isOnApprovedLeave(
  leaves: readonly LeaveDoc[],
  memberId: string,
  dateYMD: string,
  previousMemberId?: string | null
): boolean {
  return approvedLeaveOnDate(leaves, memberId, dateYMD, previousMemberId) !== null;
}

/** Approved-leave days of a member inside [startDate, endDate] (appliesFrom respected). */
export function leaveDaysInRange(
  leaves: readonly LeaveDoc[],
  memberId: string,
  startDate: string,
  endDate: string,
  previousMemberId?: string | null
): number {
  const days = new Set<string>();
  for (const leave of leaves) {
    if (leave.memberId !== memberId && leave.memberId !== previousMemberId) {
      continue;
    }
    if (leave.status !== 'approved') continue;
    const start =
      leave.appliesFrom && leave.appliesFrom > leave.fromDate
        ? leave.appliesFrom
        : leave.fromDate;
    const from = start > startDate ? start : startDate;
    const to = leave.toDate < endDate ? leave.toDate : endDate;
    if (from > to) continue;
    for (const d of listDatesInRange(from, to)) days.add(d);
  }
  return days.size;
}

/** Overlap check for a new/edited leave against the member's other live leaves. */
export function findOverlappingLeave(
  leaves: readonly LeaveDoc[],
  memberId: string,
  fromDate: string,
  toDate: string,
  excludeLeaveId?: string | null
): LeaveDoc | null {
  for (const leave of leaves) {
    if (leave.memberId !== memberId) continue;
    if (excludeLeaveId && leave.id === excludeLeaveId) continue;
    if (leave.status !== 'pending' && leave.status !== 'approved') continue;
    if (fromDate <= leave.toDate && toDate >= leave.fromDate) return leave;
  }
  return null;
}

/**
 * Leave fixed-cost relief for ONE equal-split share (setting 'prorata').
 * Worked check: share ৳1,500, 30 eligible days, 5 leave days
 *   -> 1,500 × 25/30 = ৳1,250. Setting 'count' -> unchanged ৳1,500.
 * Room/custom splits never pass through here.
 */
export function prorataFixedShare(params: {
  share: number;
  eligibleDays: number;
  leaveDays: number;
  setting: LeaveFixedCostSetting;
}): number {
  const { share, eligibleDays, leaveDays, setting } = params;
  if (setting !== 'prorata' || share <= 0 || eligibleDays <= 0 || leaveDays <= 0) {
    return share;
  }
  const presentDays = Math.max(0, eligibleDays - Math.min(leaveDays, eligibleDays));
  return Math.round(((share * presentDays) / eligibleDays) * 100) / 100;
}

/** Active (non-waived) fines of a member dated inside [startDate, endDate]. */
export function finesInRange(
  fines: readonly FineDoc[],
  memberId: string,
  startDate: string,
  endDate: string,
  previousMemberId?: string | null
): FineDoc[] {
  return fines.filter(
    (f) =>
      (f.memberId === memberId || f.memberId === previousMemberId) &&
      f.status === 'active' &&
      f.date >= startDate &&
      f.date <= endDate
  );
}

export function fineTotalInRange(
  fines: readonly FineDoc[],
  memberId: string,
  startDate: string,
  endDate: string,
  previousMemberId?: string | null
): number {
  return finesInRange(fines, memberId, startDate, endDate, previousMemberId).reduce(
    (acc, f) => acc + (Number.isFinite(f.amount) && f.amount > 0 ? f.amount : 0),
    0
  );
}

function dayPlanSummary(day: DayPlan, lang: 'bn' | 'en'): string {
  const parts: string[] = [];
  if (day.breakfast) parts.push(lang === 'en' ? 'Breakfast' : 'সকাল');
  if (day.lunch) parts.push(lang === 'en' ? 'Lunch' : 'দুপুর');
  if (day.dinner) parts.push(lang === 'en' ? 'Dinner' : 'রাত');
  if (parts.length === 0) return lang === 'en' ? 'off' : 'বন্ধ';
  if (parts.length === 3) return lang === 'en' ? 'all meals' : 'সব মিল';
  return parts.join('+');
}

/**
 * One-line human summary, e.g. "দুপুর+রাত, শুক্রবার বন্ধ" or
 * "সব মিল চালু" — used in the save confirmation and on the dashboard.
 */
export function summarizeWeeklyPlan(
  weekly: WeeklyPlan,
  lang: 'bn' | 'en' = 'bn'
): string {
  const groups = new Map<string, WeekdayKey[]>();
  for (const key of WEEKDAY_ORDER) {
    const label = dayPlanSummary(weekly[key], lang);
    const list = groups.get(label) ?? [];
    list.push(key);
    groups.set(label, list);
  }
  if (groups.size === 1) {
    const only = [...groups.keys()][0];
    return only === (lang === 'en' ? 'all meals' : 'সব মিল')
      ? lang === 'en'
        ? 'All meals on'
        : 'সব মিল চালু'
      : only;
  }
  // Majority pattern first, then the exceptions by weekday name.
  const sorted = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
  const [mainLabel, ...rest] = sorted;
  const pieces = [mainLabel[0]];
  for (const [label, days] of rest) {
    const dayNames = days
      .map((d) => WEEKDAY_LABELS[d][lang])
      .join(lang === 'en' ? ', ' : ', ');
    pieces.push(
      label === (lang === 'en' ? 'off' : 'বন্ধ')
        ? lang === 'en'
          ? `${dayNames} off`
          : `${dayNames} বন্ধ`
        : `${dayNames}: ${label}`
    );
  }
  return pieces.join(', ');
}

export function summarizePlanWithDate(
  weekly: WeeklyPlan,
  effectiveFrom: string,
  lang: 'bn' | 'en' = 'bn'
): string {
  const dateText = formatDisplayDate(effectiveFrom, lang);
  const summary = summarizeWeeklyPlan(weekly, lang);
  return lang === 'en'
    ? `From ${dateText}: ${summary}`
    : `${dateText} থেকে: ${summary}`;
}

export function leaveDayCount(fromDate: string, toDate: string): number {
  if (!isValidYMD(fromDate) || !isValidYMD(toDate) || toDate < fromDate) return 0;
  return diffDaysYMD(fromDate, toDate) + 1;
}
