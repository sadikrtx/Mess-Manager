import type { Timestamp } from 'firebase/firestore';
import {
  addDaysYMD,
  getDhakaNowHHMM,
  getTodayDhakaYMD,
  isValidHHMM,
  listDatesInRange,
} from './dateUtils';
import {
  getLivePlanLeaveContext,
  isOnApprovedLeave,
  plannedDayMeals,
  type PlanLeaveContext,
} from './planLeaveFineEngine';

export type MealType = 'breakfast' | 'lunch' | 'dinner';
export type MealWeight = 0 | 0.5 | 1 | 1.5 | 2;
export type MealMode = 'auto' | 'manual';

export const ALLOWED_MEAL_WEIGHTS: readonly MealWeight[] = [0, 0.5, 1, 1.5, 2];
export const MAX_FUTURE_MEAL_DAYS = 30;
export const MAX_GUESTS_PER_MEAL = 50;

export interface MealWeights {
  breakfast: MealWeight;
  lunch: MealWeight;
  dinner: MealWeight;
}

export interface MealCutoffs {
  /** Previous night cutoff HH:MM (Asia/Dhaka), e.g. "22:00" */
  breakfast: string;
  /** Same-day cutoff HH:MM (Asia/Dhaka), e.g. "09:00" */
  lunch: string;
  /** Same-day cutoff HH:MM (Asia/Dhaka), e.g. "16:00" */
  dinner: string;
}

export const MAX_AUTO_APPROVE_GUESTS = 10;

export interface MealSettings {
  breakfastEnabled: boolean;
  weights: MealWeights;
  cutoffs: MealCutoffs;
  /** Prompt 17: require manager approval for after-cutoff / guest / past-date requests (default ON) */
  requireApprovalForRequests: boolean;
  /** Prompt 17: auto-approve member guest meal requests up to N guests (0 = OFF by default) */
  autoApproveGuestMax: number;
  /** Prompt 17: allow members to request past-date meal edits within open months (default OFF) */
  allowPastDateRequests: boolean;
  /** Prompt 17: auto-expire pending requests 2 days after their target date (default ON) */
  autoExpireRequests: boolean;
  /** Prompt 17: auto-start daily meal survey for tomorrow at surveyAutoTimeHHMM (default OFF) */
  surveyAutoEnabled: boolean;
  /** Prompt 17: Asia/Dhaka daily trigger time HH:MM for auto-survey (default 21:00 / রাত 9:00) */
  surveyAutoTimeHHMM: string;
  /** Prompt 23: members may edit their own standing plan without approval (default ON) */
  planSelfEdit: boolean;
  /** Prompt 23: fixed-cost share on leave days — 'count' (default) or 'prorata' */
  leaveFixedCost: 'count' | 'prorata';
  /** Prompt 82/84: 'auto' (default ON unless off/leave/plan) or 'manual' (default OFF unless turned ON) */
  mealMode: MealMode;
  /** Prompt 82/84: show optional daily meal comment box for members (default ON) */
  allowMemberMealComment: boolean;
}

export interface MealGuests {
  breakfast: number;
  lunch: number;
  dinner: number;
}

export interface MealEntry {
  /** Document ID: `{date}_{memberId}` */
  id: string;
  date: string;
  memberId: string;
  breakfast: boolean;
  lunch: boolean;
  dinner: boolean;
  guests: MealGuests;
  weightsUsed: MealWeights;
  totalWeight: number;
  updatedBy: string;
  updatedAt?: Timestamp;
}

export interface MealEligibleMember {
  id: string;
  uid: string | null;
  name: string;
  photoURL?: string;
  role: 'manager' | 'member';
  status: 'active' | 'left';
  isOffline: boolean;
  joinDate: string;
  leaveDate: string | null;
  previousMemberId?: string | null;
}

export type MemberDateEligibility = 'eligible' | 'not_joined' | 'left';

export interface ResolvedMemberDayMeal {
  memberId: string;
  date: string;
  eligibility: MemberDateEligibility;
  breakfast: boolean;
  lunch: boolean;
  dinner: boolean;
  guests: MealGuests;
  weightsUsed: MealWeights;
  totalWeight: number;
  isDefault: boolean;
  updatedBy: string | null;
  /** Prompt 23: where this day's meals came from */
  source: 'manual' | 'leave' | 'plan' | 'default';
  /** Prompt 23: approved leave covers this day (shown as ছুটিতে) */
  onLeave: boolean;
  /** Prompt 23: manual entry differs from the standing plan / leave baseline */
  overriddenFromPlan: boolean;
}

export interface MealSlotCount {
  members: number;
  guests: number;
  total: number;
}

export interface DayMealSummary {
  date: string;
  totalMeals: number;
  counts: {
    breakfast: MealSlotCount;
    lunch: MealSlotCount;
    dinner: MealSlotCount;
  };
  totalGuests: number;
  byMemberId: Map<string, ResolvedMemberDayMeal>;
}

export interface MemberMonthMealTotal<T extends MealEligibleMember = MealEligibleMember> {
  member: T;
  totalMeals: number;
  activeDays: number;
  guestMeals: number;
}

export interface MonthMealSummary<T extends MealEligibleMember = MealEligibleMember> {
  startDate: string;
  endDate: string;
  totalMeals: number;
  memberTotals: MemberMonthMealTotal<T>[];
}

export const DEFAULT_MEAL_SETTINGS: MealSettings = {
  breakfastEnabled: true,
  weights: {
    breakfast: 0.5,
    lunch: 1,
    dinner: 1,
  },
  cutoffs: {
    breakfast: '22:00',
    lunch: '09:00',
    dinner: '16:00',
  },
  requireApprovalForRequests: true,
  autoApproveGuestMax: 0,
  allowPastDateRequests: false,
  autoExpireRequests: true,
  surveyAutoEnabled: false,
  surveyAutoTimeHHMM: '21:00',
  planSelfEdit: true,
  leaveFixedCost: 'count',
  mealMode: 'auto',
  allowMemberMealComment: true,
};

export const MEAL_LABELS: Record<MealType, { full: string; short: string }> = {
  breakfast: { full: 'সকাল', short: 'স' },
  lunch: { full: 'দুপুর', short: 'দু' },
  dinner: { full: 'রাত', short: 'রা' },
};

export function mealEntryKey(dateYMD: string, memberId: string): string {
  return `${dateYMD}_${memberId}`;
}

export function resolveMemberMealEntry(
  entriesByKey: ReadonlyMap<string, MealEntry>,
  dateYMD: string,
  member: Pick<MealEligibleMember, 'id' | 'previousMemberId'>
): MealEntry | undefined {
  const direct = entriesByKey.get(mealEntryKey(dateYMD, member.id));
  if (direct) return direct;
  if (member.previousMemberId) {
    return entriesByKey.get(mealEntryKey(dateYMD, member.previousMemberId));
  }
  return undefined;
}

export function isValidMealWeight(value: unknown): value is MealWeight {
  return (
    typeof value === 'number' &&
    (ALLOWED_MEAL_WEIGHTS as readonly number[]).includes(value)
  );
}

/**
 * Safely normalizes `mess.mealSettings`, falling back to Prompt 4/17 defaults if absent
 * (so messes created in earlier Prompts work immediately without data migration).
 */
export function normalizeMealSettings(raw?: unknown): MealSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      breakfastEnabled: DEFAULT_MEAL_SETTINGS.breakfastEnabled,
      weights: { ...DEFAULT_MEAL_SETTINGS.weights },
      cutoffs: { ...DEFAULT_MEAL_SETTINGS.cutoffs },
      requireApprovalForRequests: DEFAULT_MEAL_SETTINGS.requireApprovalForRequests,
      autoApproveGuestMax: DEFAULT_MEAL_SETTINGS.autoApproveGuestMax,
      allowPastDateRequests: DEFAULT_MEAL_SETTINGS.allowPastDateRequests,
      autoExpireRequests: DEFAULT_MEAL_SETTINGS.autoExpireRequests,
      surveyAutoEnabled: DEFAULT_MEAL_SETTINGS.surveyAutoEnabled,
      surveyAutoTimeHHMM: DEFAULT_MEAL_SETTINGS.surveyAutoTimeHHMM,
      planSelfEdit: DEFAULT_MEAL_SETTINGS.planSelfEdit,
      leaveFixedCost: DEFAULT_MEAL_SETTINGS.leaveFixedCost,
      mealMode: DEFAULT_MEAL_SETTINGS.mealMode,
      allowMemberMealComment: DEFAULT_MEAL_SETTINGS.allowMemberMealComment,
    };
  }

  const obj = raw as Record<string, unknown>;
  const rawWeights = (obj.weights && typeof obj.weights === 'object'
    ? obj.weights
    : {}) as Record<string, unknown>;
  const rawCutoffs = (obj.cutoffs && typeof obj.cutoffs === 'object'
    ? obj.cutoffs
    : {}) as Record<string, unknown>;

  const rawGuestMax =
    typeof obj.autoApproveGuestMax === 'number' &&
    Number.isFinite(obj.autoApproveGuestMax)
      ? Math.min(MAX_AUTO_APPROVE_GUESTS, Math.max(0, Math.round(obj.autoApproveGuestMax)))
      : DEFAULT_MEAL_SETTINGS.autoApproveGuestMax;

  return {
    breakfastEnabled:
      typeof obj.breakfastEnabled === 'boolean'
        ? obj.breakfastEnabled
        : DEFAULT_MEAL_SETTINGS.breakfastEnabled,
    weights: {
      breakfast: isValidMealWeight(rawWeights.breakfast)
        ? rawWeights.breakfast
        : DEFAULT_MEAL_SETTINGS.weights.breakfast,
      lunch: isValidMealWeight(rawWeights.lunch)
        ? rawWeights.lunch
        : DEFAULT_MEAL_SETTINGS.weights.lunch,
      dinner: isValidMealWeight(rawWeights.dinner)
        ? rawWeights.dinner
        : DEFAULT_MEAL_SETTINGS.weights.dinner,
    },
    cutoffs: {
      breakfast: isValidHHMM(rawCutoffs.breakfast as string)
        ? (rawCutoffs.breakfast as string)
        : DEFAULT_MEAL_SETTINGS.cutoffs.breakfast,
      lunch: isValidHHMM(rawCutoffs.lunch as string)
        ? (rawCutoffs.lunch as string)
        : DEFAULT_MEAL_SETTINGS.cutoffs.lunch,
      dinner: isValidHHMM(rawCutoffs.dinner as string)
        ? (rawCutoffs.dinner as string)
        : DEFAULT_MEAL_SETTINGS.cutoffs.dinner,
    },
    requireApprovalForRequests:
      typeof obj.requireApprovalForRequests === 'boolean'
        ? obj.requireApprovalForRequests
        : DEFAULT_MEAL_SETTINGS.requireApprovalForRequests,
    autoApproveGuestMax: rawGuestMax,
    allowPastDateRequests:
      typeof obj.allowPastDateRequests === 'boolean'
        ? obj.allowPastDateRequests
        : DEFAULT_MEAL_SETTINGS.allowPastDateRequests,
    autoExpireRequests:
      typeof obj.autoExpireRequests === 'boolean'
        ? obj.autoExpireRequests
        : DEFAULT_MEAL_SETTINGS.autoExpireRequests,
    surveyAutoEnabled:
      typeof obj.surveyAutoEnabled === 'boolean'
        ? obj.surveyAutoEnabled
        : DEFAULT_MEAL_SETTINGS.surveyAutoEnabled,
    surveyAutoTimeHHMM: isValidHHMM(obj.surveyAutoTimeHHMM as string)
      ? (obj.surveyAutoTimeHHMM as string)
      : DEFAULT_MEAL_SETTINGS.surveyAutoTimeHHMM,
    planSelfEdit:
      typeof obj.planSelfEdit === 'boolean'
        ? obj.planSelfEdit
        : DEFAULT_MEAL_SETTINGS.planSelfEdit,
    leaveFixedCost:
      obj.leaveFixedCost === 'prorata' || obj.leaveFixedCost === 'count'
        ? obj.leaveFixedCost
        : DEFAULT_MEAL_SETTINGS.leaveFixedCost,
    mealMode:
      obj.mealMode === 'manual' || obj.mealMode === 'auto'
        ? obj.mealMode
        : DEFAULT_MEAL_SETTINGS.mealMode,
    allowMemberMealComment:
      typeof obj.allowMemberMealComment === 'boolean'
        ? obj.allowMemberMealComment
        : DEFAULT_MEAL_SETTINGS.allowMemberMealComment,
  };
}

export function getEnabledMeals(settings: MealSettings): MealType[] {
  return settings.breakfastEnabled
    ? ['breakfast', 'lunch', 'dinner']
    : ['lunch', 'dinner'];
}

export function formatMealNumber(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

/**
 * Checks whether a member is eligible for meals on `dateYMD` based on joinDate and leaveDate.
 * - Before joinDate -> 'not_joined' (0 meals, cannot toggle)
 * - After leaveDate (when left) -> 'left' (0 meals, cannot toggle)
 * - Otherwise -> 'eligible'
 */
export function getMemberEligibilityForDate(
  member: Pick<MealEligibleMember, 'joinDate' | 'leaveDate' | 'status'>,
  dateYMD: string
): MemberDateEligibility {
  if (member.joinDate && dateYMD < member.joinDate) {
    return 'not_joined';
  }
  if (member.status === 'left') {
    if (!member.leaveDate || dateYMD > member.leaveDate) {
      return 'left';
    }
  }
  return 'eligible';
}

/**
 * Determines whether a regular (non-manager) member is locked from editing `mealType` on `dateYMD`
 * according to Asia/Dhaka time, cutoff rules, and the 30-day future window.
 */
export function isMealLockedForMember(
  mealType: MealType,
  dateYMD: string,
  settings: MealSettings,
  clock?: { todayYMD?: string; nowHHMM?: string }
): boolean {
  const todayYMD = clock?.todayYMD ?? getTodayDhakaYMD();
  const tomorrowYMD = addDaysYMD(todayYMD, 1);
  const maxFutureYMD = addDaysYMD(todayYMD, MAX_FUTURE_MEAL_DAYS);
  const nowHHMM = clock?.nowHHMM ?? getDhakaNowHHMM();

  if (dateYMD < todayYMD || dateYMD > maxFutureYMD) {
    return true;
  }

  if (mealType === 'breakfast') {
    // Breakfast cutoff is on the previous night
    if (dateYMD <= todayYMD) {
      return true;
    }
    if (dateYMD === tomorrowYMD) {
      return nowHHMM >= settings.cutoffs.breakfast;
    }
    return false;
  }

  if (mealType === 'lunch') {
    if (dateYMD === todayYMD) {
      return nowHHMM >= settings.cutoffs.lunch;
    }
    return false;
  }

  // dinner
  if (dateYMD === todayYMD) {
    return nowHHMM >= settings.cutoffs.dinner;
  }
  return false;
}

export function getMemberDateWindowStatus(
  dateYMD: string,
  clock?: { todayYMD?: string }
): 'past' | 'in_window' | 'beyond_future' {
  const todayYMD = clock?.todayYMD ?? getTodayDhakaYMD();
  const maxFutureYMD = addDaysYMD(todayYMD, MAX_FUTURE_MEAL_DAYS);
  if (dateYMD < todayYMD) return 'past';
  if (dateYMD > maxFutureYMD) return 'beyond_future';
  return 'in_window';
}

/**
 * Exact meal weight formula (shared by save payload, day summary, month summary, and Home).
 * All weights are exact halves (0, 0.5, 1, 1.5, 2), so binary floating point is exact.
 */
export function computeEntryTotalWeight(state: {
  breakfast: boolean;
  lunch: boolean;
  dinner: boolean;
  guests: MealGuests;
  weightsUsed: MealWeights;
}): number {
  const raw =
    (state.breakfast ? state.weightsUsed.breakfast : 0) +
    (state.lunch ? state.weightsUsed.lunch : 0) +
    (state.dinner ? state.weightsUsed.dinner : 0) +
    state.guests.breakfast * state.weightsUsed.breakfast +
    state.guests.lunch * state.weightsUsed.lunch +
    state.guests.dinner * state.weightsUsed.dinner;
  return Math.round(raw * 100) / 100;
}

/**
 * Resolves a single member's meal state & exact totalWeight for one date.
 * Prompt 23 resolve order: manual entry > approved leave > standing plan >
 * default-ON. Untouched (no doc) days follow the standing plan when one
 * covers the date, turn fully off on approved leave, and otherwise keep the
 * original default-ON behaviour. Saved docs keep stored flags/weights so
 * past history never shifts silently; a manual day that differs from the
 * plan/leave baseline is flagged overriddenFromPlan ("প্ল্যান থেকে বদলানো").
 */
export function resolveMemberDayMeal(
  member: MealEligibleMember,
  dateYMD: string,
  entry: MealEntry | undefined,
  settings: MealSettings,
  planLeave?: PlanLeaveContext | null
): ResolvedMemberDayMeal {
  const ctx = planLeave === undefined ? getLivePlanLeaveContext() : planLeave;
  const eligibility = getMemberEligibilityForDate(member, dateYMD);
  if (eligibility !== 'eligible') {
    return {
      memberId: member.id,
      date: dateYMD,
      eligibility,
      breakfast: false,
      lunch: false,
      dinner: false,
      guests: { breakfast: 0, lunch: 0, dinner: 0 },
      weightsUsed: { ...settings.weights },
      totalWeight: 0,
      isDefault: true,
      updatedBy: null,
      source: 'default',
      onLeave: false,
      overriddenFromPlan: false,
    };
  }

  const onLeave = ctx
    ? isOnApprovedLeave(ctx.leaves, member.id, dateYMD, member.previousMemberId)
    : false;
  const planned = ctx
    ? plannedDayMeals(ctx.plans, member.id, dateYMD, member.previousMemberId)
    : null;
  // Baseline the manual day is compared against (leave wins over plan).
  const baseline = onLeave
    ? { breakfast: false, lunch: false, dinner: false }
    : planned;

  if (entry) {
    return {
      memberId: member.id,
      date: dateYMD,
      eligibility: 'eligible',
      breakfast: entry.breakfast,
      lunch: entry.lunch,
      dinner: entry.dinner,
      guests: { ...entry.guests },
      weightsUsed: { ...entry.weightsUsed },
      totalWeight: entry.totalWeight,
      isDefault: false,
      updatedBy: entry.updatedBy,
      source: 'manual',
      onLeave,
      overriddenFromPlan: baseline
        ? entry.breakfast !== (baseline.breakfast && settings.breakfastEnabled) ||
          entry.lunch !== baseline.lunch ||
          entry.dinner !== baseline.dinner
        : false,
    };
  }

  if (onLeave) {
    return {
      memberId: member.id,
      date: dateYMD,
      eligibility: 'eligible',
      breakfast: false,
      lunch: false,
      dinner: false,
      guests: { breakfast: 0, lunch: 0, dinner: 0 },
      weightsUsed: { ...settings.weights },
      totalWeight: 0,
      isDefault: true,
      updatedBy: null,
      source: 'leave',
      onLeave: true,
      overriddenFromPlan: false,
    };
  }

  if (planned) {
    const planState = {
      breakfast: planned.breakfast && settings.breakfastEnabled,
      lunch: planned.lunch,
      dinner: planned.dinner,
      guests: { breakfast: 0, lunch: 0, dinner: 0 },
      weightsUsed: { ...settings.weights },
    };
    return {
      memberId: member.id,
      date: dateYMD,
      eligibility: 'eligible',
      ...planState,
      totalWeight: computeEntryTotalWeight(planState),
      isDefault: true,
      updatedBy: null,
      source: 'plan',
      onLeave: false,
      overriddenFromPlan: false,
    };
  }

  // Default state: 'auto' => ON, 'manual' => OFF when no document/leave/standing plan exists
  const defaultOn = settings.mealMode !== 'manual';
  const defaultState = {
    breakfast: defaultOn && settings.breakfastEnabled,
    lunch: defaultOn,
    dinner: defaultOn,
    guests: { breakfast: 0, lunch: 0, dinner: 0 },
    weightsUsed: { ...settings.weights },
  };

  return {
    memberId: member.id,
    date: dateYMD,
    eligibility: 'eligible',
    ...defaultState,
    totalWeight: computeEntryTotalWeight(defaultState),
    isDefault: true,
    updatedBy: null,
    source: 'default',
    onLeave: false,
    overriddenFromPlan: false,
  };
}

/**
 * Single source of truth for a day's meal board, cook counts, and total meals.
 */
export function computeDaySummary(
  members: MealEligibleMember[],
  dateYMD: string,
  entriesByKey: ReadonlyMap<string, MealEntry>,
  settings: MealSettings,
  planLeave?: PlanLeaveContext | null
): DayMealSummary {
  const byMemberId = new Map<string, ResolvedMemberDayMeal>();
  let totalMeals = 0;
  let totalGuests = 0;

  const counts = {
    breakfast: { members: 0, guests: 0, total: 0 },
    lunch: { members: 0, guests: 0, total: 0 },
    dinner: { members: 0, guests: 0, total: 0 },
  };

  for (const member of members) {
    const entry = resolveMemberMealEntry(entriesByKey, dateYMD, member);
    const resolved = resolveMemberDayMeal(member, dateYMD, entry, settings, planLeave);
    byMemberId.set(member.id, resolved);

    if (resolved.eligibility !== 'eligible') continue;

    totalMeals += resolved.totalWeight;

    if (settings.breakfastEnabled) {
      if (resolved.breakfast) counts.breakfast.members += 1;
      counts.breakfast.guests += resolved.guests.breakfast;
      counts.breakfast.total = counts.breakfast.members + counts.breakfast.guests;
      totalGuests += resolved.guests.breakfast;
    }

    if (resolved.lunch) counts.lunch.members += 1;
    counts.lunch.guests += resolved.guests.lunch;
    counts.lunch.total = counts.lunch.members + counts.lunch.guests;
    totalGuests += resolved.guests.lunch;

    if (resolved.dinner) counts.dinner.members += 1;
    counts.dinner.guests += resolved.guests.dinner;
    counts.dinner.total = counts.dinner.members + counts.dinner.guests;
    totalGuests += resolved.guests.dinner;
  }

  return {
    date: dateYMD,
    totalMeals: Math.round(totalMeals * 100) / 100,
    counts,
    totalGuests,
    byMemberId,
  };
}

/**
 * Single source of truth for a mess-month's totals (per-member and mess total),
 * applying default-ON on untouched eligible days and preserving stored weights on saved docs.
 */
export function computeMonthSummary<T extends MealEligibleMember>(
  members: T[],
  startDate: string,
  endDate: string,
  entriesByKey: ReadonlyMap<string, MealEntry>,
  settings: MealSettings,
  planLeave?: PlanLeaveContext | null
): MonthMealSummary<T> {
  const dates = listDatesInRange(startDate, endDate);
  let messTotal = 0;

  const memberTotals: MemberMonthMealTotal<T>[] = members.map((member) => {
    let memberTotal = 0;
    let activeDays = 0;
    let guestMeals = 0;

    for (const dateYMD of dates) {
      const entry = resolveMemberMealEntry(entriesByKey, dateYMD, member);
      const resolved = resolveMemberDayMeal(member, dateYMD, entry, settings, planLeave);
      if (resolved.eligibility !== 'eligible') continue;

      activeDays += 1;
      memberTotal += resolved.totalWeight;
      guestMeals +=
        resolved.guests.breakfast * resolved.weightsUsed.breakfast +
        resolved.guests.lunch * resolved.weightsUsed.lunch +
        resolved.guests.dinner * resolved.weightsUsed.dinner;
    }

    const roundedTotal = Math.round(memberTotal * 100) / 100;
    const roundedGuest = Math.round(guestMeals * 100) / 100;
    messTotal += roundedTotal;

    return {
      member,
      totalMeals: roundedTotal,
      activeDays,
      guestMeals: roundedGuest,
    };
  });

  // Sort high to low by totalMeals, then alphabetically by name
  memberTotals.sort((a, b) => {
    if (b.totalMeals !== a.totalMeals) {
      return b.totalMeals - a.totalMeals;
    }
    return a.member.name.localeCompare(b.member.name);
  });

  return {
    startDate,
    endDate,
    totalMeals: Math.round(messTotal * 100) / 100,
    memberTotals,
  };
}
