import type { Timestamp } from 'firebase/firestore';
import {
  addDaysYMD,
  diffDaysYMD,
  getMessMonthKey,
  isValidHHMM,
  isValidYMD,
  listDatesInRange,
} from './dateUtils';
import {
  computeDaySummary,
  computeEntryTotalWeight,
  getMemberEligibilityForDate,
  isMealLockedForMember,
  MAX_FUTURE_MEAL_DAYS,
  MAX_GUESTS_PER_MEAL,
  mealEntryKey,
  resolveMemberDayMeal,
  resolveMemberMealEntry,
  type DayMealSummary,
  type MealEligibleMember,
  type MealEntry,
  type MealGuests,
  type MealSettings,
  type MealType,
} from './mealEngine';
import type { MonthRecord } from './monthCloseEngine';

export type MealRequestType = 'on' | 'off' | 'guest' | 'range_on' | 'range_off';
export type MealRequestStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'expired';

export const MEAL_REQUEST_CONSTRAINTS = {
  MAX_RANGE_DAYS: 31,
  REASON_MAX: 240,
  REJECT_REASON_MAX: 200,
  EXPIRY_DAYS_AFTER_END: 2,
  SURVEY_REMINDER_COOLDOWN_MS: 2 * 60 * 60 * 1000, // 2 hours
} as const;

export interface MealRequest {
  id: string;
  memberId: string;
  memberName: string;
  requesterUid: string;
  requesterName: string;
  type: MealRequestType;
  startDate: string;
  endDate: string;
  meals: MealType[];
  guestCount: number;
  reason: string | null;
  status: MealRequestStatus;
  autoApproved: boolean;
  decidedBy: string | null;
  decidedByName: string | null;
  decidedAt: Timestamp | null;
  rejectReason: string | null;
  createdAt: Timestamp | null;
  createdAtMs: number;
}

export interface MealSurveyReply {
  memberId: string;
  breakfast: boolean;
  lunch: boolean;
  dinner: boolean;
  guests: MealGuests;
  repliedAt: Timestamp | null;
  repliedAtMs: number;
  viaRequestId: string | null;
}

export interface MealSurvey {
  /** Deterministic doc ID: YYYY-MM-DD */
  id: string;
  date: string;
  createdBy: string;
  createdByName: string;
  autoTriggered: boolean;
  createdAt: Timestamp | null;
  createdAtMs: number;
  lastReminderAt: Timestamp | null;
  lastReminderAtMs: number;
  lastReminderBy: string | null;
  replies: Record<string, MealSurveyReply>;
}

export interface MealRequestValidationResult {
  ok: boolean;
  errorBn?: string;
  errorEn?: string;
  dates: string[];
  eligibleDates: string[];
}

export function isRangeRequestType(type: MealRequestType): boolean {
  return type === 'range_on' || type === 'range_off';
}

export function getMealRequestTypeLabel(
  type: MealRequestType,
  lang: 'bn' | 'en',
  guestCount?: number
): string {
  switch (type) {
    case 'on':
      return lang === 'en' ? 'Meal ON' : 'মিল চালু';
    case 'off':
      return lang === 'en' ? 'Meal OFF' : 'মিল বন্ধ';
    case 'guest':
      return lang === 'en'
        ? `Guest (+${guestCount ?? 1})`
        : `অতিথি (+${guestCount ?? 1})`;
    case 'range_on':
      return lang === 'en' ? 'Range ON' : 'একাধিক দিন চালু';
    case 'range_off':
      return lang === 'en' ? 'Range OFF' : 'একাধিক দিন বন্ধ';
  }
}

export function getMealRequestStatusLabel(
  status: MealRequestStatus,
  lang: 'bn' | 'en'
): string {
  switch (status) {
    case 'pending':
      return lang === 'en' ? 'Pending' : 'অপেক্ষমাণ';
    case 'approved':
      return lang === 'en' ? 'Approved' : 'অনুমোদিত';
    case 'rejected':
      return lang === 'en' ? 'Rejected' : 'বাতিল';
    case 'cancelled':
      return lang === 'en' ? 'Cancelled' : 'প্রত্যাহার';
    case 'expired':
      return lang === 'en' ? 'Expired' : 'মেয়াদ শেষ';
  }
}

/**
 * Validates dates, month lock, past-date permission, member eligibility, and guest count.
 */
export function validateMealRequestInput(params: {
  type: MealRequestType;
  startDate: string;
  endDate: string;
  meals: MealType[];
  guestCount: number;
  targetMember: MealEligibleMember;
  isManager: boolean;
  settings: MealSettings;
  monthStartDay: number;
  monthsByKey: ReadonlyMap<string, MonthRecord>;
  todayYMD: string;
}): MealRequestValidationResult {
  const {
    type,
    startDate,
    endDate,
    meals,
    guestCount,
    targetMember,
    isManager,
    settings,
    monthStartDay,
    monthsByKey,
    todayYMD,
  } = params;

  if (!isValidYMD(startDate)) {
    return {
      ok: false,
      errorBn: 'সঠিক তারিখ দিন।',
      errorEn: 'Enter a valid date.',
      dates: [],
      eligibleDates: [],
    };
  }

  const effectiveEnd = isRangeRequestType(type) ? endDate : startDate;
  if (!isValidYMD(effectiveEnd) || effectiveEnd < startDate) {
    return {
      ok: false,
      errorBn: 'শেষের তারিখ শুরুর তারিখের আগে হতে পারবে না।',
      errorEn: 'End date cannot be before start date.',
      dates: [],
      eligibleDates: [],
    };
  }

  if (targetMember.isOffline) {
    return {
      ok: false,
      errorBn: 'অফলাইন সদস্যের জন্য ম্যানেজার সরাসরি বোর্ড থেকে মিল বদলাবেন।',
      errorEn: 'For offline members, the manager updates meals directly on the board.',
      dates: [],
      eligibleDates: [],
    };
  }

  const maxFutureYMD = addDaysYMD(todayYMD, MAX_FUTURE_MEAL_DAYS);
  if (effectiveEnd > maxFutureYMD) {
    return {
      ok: false,
      errorBn: `সর্বোচ্চ ${MAX_FUTURE_MEAL_DAYS} দিন পরের তারিখের অনুরোধ করা যাবে।`,
      errorEn: `Requests are limited to ${MAX_FUTURE_MEAL_DAYS} days ahead.`,
      dates: [],
      eligibleDates: [],
    };
  }

  const dates = listDatesInRange(startDate, effectiveEnd);
  if (dates.length === 0 || dates.length > MEAL_REQUEST_CONSTRAINTS.MAX_RANGE_DAYS) {
    return {
      ok: false,
      errorBn: `একসাথে সর্বোচ্চ ${MEAL_REQUEST_CONSTRAINTS.MAX_RANGE_DAYS} দিনের অনুরোধ করা যাবে।`,
      errorEn: `You can request up to ${MEAL_REQUEST_CONSTRAINTS.MAX_RANGE_DAYS} days at once.`,
      dates: [],
      eligibleDates: [],
    };
  }

  const filteredMeals = meals.filter(
    (m) => m !== 'breakfast' || settings.breakfastEnabled
  );
  if (filteredMeals.length === 0) {
    return {
      ok: false,
      errorBn: 'কমপক্ষে একটি বেলা নির্বাচন করুন।',
      errorEn: 'Select at least one meal slot.',
      dates,
      eligibleDates: [],
    };
  }

  if (type === 'guest') {
    const safeGuests = Math.round(guestCount);
    if (!Number.isFinite(safeGuests) || safeGuests < 1 || safeGuests > MAX_GUESTS_PER_MEAL) {
      return {
        ok: false,
        errorBn: `অতিথি সংখ্যা 1 থেকে ${MAX_GUESTS_PER_MEAL}-এর মধ্যে হতে হবে।`,
        errorEn: `Guest count must be between 1 and ${MAX_GUESTS_PER_MEAL}.`,
        dates,
        eligibleDates: [],
      };
    }
  }

  // Closed month guard (strictly blocks both members and managers)
  for (const d of dates) {
    const mKey = getMessMonthKey(d, monthStartDay);
    const rec = monthsByKey.get(mKey);
    if (rec?.status === 'closed') {
      return {
        ok: false,
        errorBn: 'বন্ধ মাসের তারিখে মিল অনুরোধ করা যাবে না।',
        errorEn: 'Requests cannot target a closed month.',
        dates,
        eligibleDates: [],
      };
    }
  }

  // Past-date guard for non-manager members
  if (startDate < todayYMD && !isManager && !settings.allowPastDateRequests) {
    return {
      ok: false,
      errorBn: 'পেছনের তারিখে অনুরোধ করার অনুমতি বন্ধ আছে।',
      errorEn: 'Past-date requests are disabled by manager.',
      dates,
      eligibleDates: [],
    };
  }

  const eligibleDates = dates.filter(
    (d) => getMemberEligibilityForDate(targetMember, d) === 'eligible'
  );
  if (eligibleDates.length === 0) {
    return {
      ok: false,
      errorBn: 'নির্বাচিত তারিখে সদস্য মিলের জন্য সক্রিয় নন।',
      errorEn: 'Member is not eligible for meals on the selected date(s).',
      dates,
      eligibleDates: [],
    };
  }

  return {
    ok: true,
    dates,
    eligibleDates,
  };
}

/**
 * Determines whether a meal request can auto-approve immediately or stays `pending`
 * for manager approval.
 */
export function evaluateMealRequestApprovalPolicy(params: {
  type: MealRequestType;
  startDate: string;
  endDate: string;
  meals: MealType[];
  guestCount: number;
  targetMemberId: string;
  requesterMemberId: string;
  isManager: boolean;
  settings: MealSettings;
  clock: { todayYMD: string; nowHHMM: string };
}): {
  autoApprove: boolean;
  reason: 'manager' | 'relaxed_guest' | 'approval_off' | 'before_cutoff' | 'needs_manager';
} {
  const {
    type,
    startDate,
    endDate,
    meals,
    guestCount,
    targetMemberId,
    requesterMemberId,
    isManager,
    settings,
    clock,
  } = params;

  if (isManager) {
    return { autoApprove: true, reason: 'manager' };
  }

  const isForSelf = targetMemberId === requesterMemberId;
  if (!isForSelf) {
    // Request on behalf of another member ALWAYS requires manager approval
    return { autoApprove: false, reason: 'needs_manager' };
  }

  // Manager explicitly turned OFF "সব অনুরোধে অনুমোদন"
  if (!settings.requireApprovalForRequests) {
    return { autoApprove: true, reason: 'approval_off' };
  }

  // Relaxed guest auto-approve rule (guestCount <= autoApproveGuestMax on today/future date)
  if (
    type === 'guest' &&
    settings.autoApproveGuestMax > 0 &&
    guestCount >= 1 &&
    guestCount <= settings.autoApproveGuestMax &&
    startDate >= clock.todayYMD
  ) {
    return { autoApprove: true, reason: 'relaxed_guest' };
  }

  // Before-cutoff single/range non-guest self edit if all selected meals & dates are unlocked
  if (type === 'on' || type === 'off' || type === 'range_on' || type === 'range_off') {
    const dates = listDatesInRange(startDate, isRangeRequestType(type) ? endDate : startDate);
    const allUnlocked =
      dates.length > 0 &&
      dates.every((d) =>
        meals.every((meal) => !isMealLockedForMember(meal, d, settings, clock))
      );
    if (allUnlocked) {
      return { autoApprove: true, reason: 'before_cutoff' };
    }
  }

  return { autoApprove: false, reason: 'needs_manager' };
}

/**
 * Pure computation of MealEntry documents to write when a MealRequest is approved.
 * Leaves non-selected `বেলা` untouched on every affected date and preserves existing weights/formula.
 */
export function buildMealEntriesForApprovedRequest(params: {
  request: Pick<
    MealRequest,
    'memberId' | 'type' | 'startDate' | 'endDate' | 'meals' | 'guestCount'
  >;
  targetMember: MealEligibleMember;
  settings: MealSettings;
  existingEntriesByKey: ReadonlyMap<string, MealEntry>;
  actorUid: string;
  monthStartDay: number;
  monthsByKey: ReadonlyMap<string, MonthRecord>;
}): MealEntry[] {
  const {
    request,
    targetMember,
    settings,
    existingEntriesByKey,
    actorUid,
    monthStartDay,
    monthsByKey,
  } = params;

  const effectiveEnd = isRangeRequestType(request.type)
    ? request.endDate
    : request.startDate;
  const dates = listDatesInRange(request.startDate, effectiveEnd);
  const selectedSet = new Set<MealType>(request.meals);
  const entriesToWrite: MealEntry[] = [];

  for (const dateYMD of dates) {
    if (getMemberEligibilityForDate(targetMember, dateYMD) !== 'eligible') {
      continue;
    }
    const monthKey = getMessMonthKey(dateYMD, monthStartDay);
    if (monthsByKey.get(monthKey)?.status === 'closed') {
      continue;
    }

    const existing = resolveMemberMealEntry(existingEntriesByKey, dateYMD, targetMember);
    const current = resolveMemberDayMeal(targetMember, dateYMD, existing, settings);

    let nextBreakfast = settings.breakfastEnabled ? current.breakfast : false;
    let nextLunch = current.lunch;
    let nextDinner = current.dinner;
    const nextGuests: MealGuests = {
      breakfast: settings.breakfastEnabled ? current.guests.breakfast : 0,
      lunch: current.guests.lunch,
      dinner: current.guests.dinner,
    };

    if (request.type === 'on' || request.type === 'range_on') {
      if (settings.breakfastEnabled && selectedSet.has('breakfast')) nextBreakfast = true;
      if (selectedSet.has('lunch')) nextLunch = true;
      if (selectedSet.has('dinner')) nextDinner = true;
    } else if (request.type === 'off' || request.type === 'range_off') {
      if (settings.breakfastEnabled && selectedSet.has('breakfast')) nextBreakfast = false;
      if (selectedSet.has('lunch')) nextLunch = false;
      if (selectedSet.has('dinner')) nextDinner = false;
    } else if (request.type === 'guest') {
      const addCount = Math.max(0, Math.round(request.guestCount));
      if (settings.breakfastEnabled && selectedSet.has('breakfast')) {
        nextGuests.breakfast = Math.min(
          MAX_GUESTS_PER_MEAL,
          nextGuests.breakfast + addCount
        );
      }
      if (selectedSet.has('lunch')) {
        nextGuests.lunch = Math.min(MAX_GUESTS_PER_MEAL, nextGuests.lunch + addCount);
      }
      if (selectedSet.has('dinner')) {
        nextGuests.dinner = Math.min(MAX_GUESTS_PER_MEAL, nextGuests.dinner + addCount);
      }
    }

    const weightsUsed = { ...settings.weights };
    const totalWeight = computeEntryTotalWeight({
      breakfast: nextBreakfast,
      lunch: nextLunch,
      dinner: nextDinner,
      guests: nextGuests,
      weightsUsed,
    });

    entriesToWrite.push({
      id: mealEntryKey(dateYMD, targetMember.id),
      date: dateYMD,
      memberId: targetMember.id,
      breakfast: nextBreakfast,
      lunch: nextLunch,
      dinner: nextDinner,
      guests: nextGuests,
      weightsUsed,
      totalWeight,
      updatedBy: actorUid,
    });
  }

  return entriesToWrite;
}

/**
 * Checks whether a pending MealRequest has passed its target end date by >= 2 days
 * and should be marked 'expired' ("মেয়াদ শেষ").
 */
export function isMealRequestExpiredByAge(
  req: Pick<MealRequest, 'status' | 'endDate' | 'startDate'>,
  todayYMD: string,
  autoExpireEnabled: boolean
): boolean {
  if (!autoExpireEnabled || req.status !== 'pending') return false;
  const anchor = isValidYMD(req.endDate) ? req.endDate : req.startDate;
  if (!isValidYMD(anchor)) return false;
  return diffDaysYMD(anchor, todayYMD) >= MEAL_REQUEST_CONSTRAINTS.EXPIRY_DAYS_AFTER_END;
}

export interface OfflineSurveyMemberSummary<
  T extends MealEligibleMember = MealEligibleMember,
> {
  member: T;
  breakfast: boolean;
  lunch: boolean;
  dinner: boolean;
  guests: MealGuests;
  totalWeight: number;
}

export interface SurveyBoardSummary<
  T extends MealEligibleMember = MealEligibleMember,
> {
  surveyDate: string;
  repliedCount: number;
  totalAppMembers: number;
  replyRatePercent: number;
  repliedMembers: {
    member: T;
    reply: MealSurveyReply;
  }[];
  notRepliedMembers: T[];
  offlineMembers: OfflineSurveyMemberSummary<T>[];
  /** Matches Meal Board exact counts (includes replied members, untouched defaults, and offline members) */
  daySummary: DayMealSummary;
}

/**
 * Computes live Daily Meal Survey summary:
 * - Only active eligible app members count toward replied vs not-replied.
 * - Offline members are calculated from meal board / defaults and kept strictly out of not-replied.
 */
export function computeSurveySummary<T extends MealEligibleMember>(params: {
  surveyDate: string;
  replies: Readonly<Record<string, MealSurveyReply>>;
  members: T[];
  entriesByKey: ReadonlyMap<string, MealEntry>;
  mealSettings: MealSettings;
}): SurveyBoardSummary<T> {
  const { surveyDate, replies, members, entriesByKey, mealSettings } = params;

  const daySummary = computeDaySummary(
    members,
    surveyDate,
    entriesByKey,
    mealSettings
  );

  const repliedMembers: SurveyBoardSummary<T>['repliedMembers'] = [];
  const notRepliedMembers: T[] = [];
  const offlineMembers: OfflineSurveyMemberSummary<T>[] = [];

  for (const m of members) {
    if (m.status !== 'active') continue;
    if (getMemberEligibilityForDate(m, surveyDate) !== 'eligible') continue;

    if (m.isOffline || !m.uid) {
      const resolved = daySummary.byMemberId.get(m.id);
      offlineMembers.push({
        member: m,
        breakfast: resolved ? resolved.breakfast : mealSettings.breakfastEnabled,
        lunch: resolved ? resolved.lunch : true,
        dinner: resolved ? resolved.dinner : true,
        guests: resolved ? resolved.guests : { breakfast: 0, lunch: 0, dinner: 0 },
        totalWeight: resolved ? resolved.totalWeight : 0,
      });
      continue;
    }

    const reply = replies[m.uid] ?? replies[m.id];
    if (reply) {
      repliedMembers.push({ member: m, reply });
    } else {
      notRepliedMembers.push(m);
    }
  }

  repliedMembers.sort((a, b) => a.member.name.localeCompare(b.member.name));
  notRepliedMembers.sort((a, b) => a.name.localeCompare(b.name));
  offlineMembers.sort((a, b) => a.member.name.localeCompare(b.member.name));

  const totalAppMembers = repliedMembers.length + notRepliedMembers.length;
  const replyRatePercent =
    totalAppMembers > 0
      ? Math.round((repliedMembers.length / totalAppMembers) * 100)
      : 0;

  return {
    surveyDate,
    repliedCount: repliedMembers.length,
    totalAppMembers,
    replyRatePercent,
    repliedMembers,
    notRepliedMembers,
    offlineMembers,
    daySummary,
  };
}

/**
 * Checks if a survey reply can update `meals/{date}_{memberId}` directly (all enabled slots unlocked)
 * OR must go through a MealRequest (any changed/requested slot or day is past cutoff).
 */
export function evaluateSurveyReplyCutoffMode(params: {
  surveyDate: string;
  settings: MealSettings;
  clock: { todayYMD: string; nowHHMM: string };
}): {
  directAllowed: boolean;
  lockedMeals: MealType[];
} {
  const { surveyDate, settings, clock } = params;
  const enabled: MealType[] = settings.breakfastEnabled
    ? ['breakfast', 'lunch', 'dinner']
    : ['lunch', 'dinner'];
  const lockedMeals = enabled.filter((meal) =>
    isMealLockedForMember(meal, surveyDate, settings, clock)
  );
  return {
    directAllowed: lockedMeals.length === 0,
    lockedMeals,
  };
}

/**
 * Returns remaining cooldown milliseconds for the 2-hour survey reminder lock.
 */
export function getSurveyReminderCooldownRemainingMs(
  lastReminderAtMs: number | null | undefined,
  nowMs: number = Date.now()
): number {
  if (!lastReminderAtMs || lastReminderAtMs <= 0) return 0;
  const elapsed = nowMs - lastReminderAtMs;
  if (elapsed >= MEAL_REQUEST_CONSTRAINTS.SURVEY_REMINDER_COOLDOWN_MS) return 0;
  return MEAL_REQUEST_CONSTRAINTS.SURVEY_REMINDER_COOLDOWN_MS - elapsed;
}

/**
 * Determines whether the daily auto-survey should fire right now for tomorrow's date.
 */
export function shouldTriggerAutoDailySurvey(params: {
  settings: MealSettings;
  todayYMD: string;
  nowHHMM: string;
  existingSurveys: ReadonlyArray<Pick<MealSurvey, 'date'>>;
  monthStartDay: number;
  monthsByKey: ReadonlyMap<string, MonthRecord>;
}): { shouldTrigger: boolean; targetDateYMD: string } {
  const targetDateYMD = addDaysYMD(params.todayYMD, 1);
  if (!params.settings.surveyAutoEnabled) {
    return { shouldTrigger: false, targetDateYMD };
  }
  if (!isValidHHMM(params.settings.surveyAutoTimeHHMM)) {
    return { shouldTrigger: false, targetDateYMD };
  }
  if (params.nowHHMM < params.settings.surveyAutoTimeHHMM) {
    return { shouldTrigger: false, targetDateYMD };
  }
  const monthKey = getMessMonthKey(targetDateYMD, params.monthStartDay);
  if (params.monthsByKey.get(monthKey)?.status === 'closed') {
    return { shouldTrigger: false, targetDateYMD };
  }
  const alreadyExists = params.existingSurveys.some((s) => s.date === targetDateYMD);
  return { shouldTrigger: !alreadyExists, targetDateYMD };
}
