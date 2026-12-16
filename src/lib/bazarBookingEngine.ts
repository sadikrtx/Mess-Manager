import type { Timestamp } from 'firebase/firestore';
import {
  roundTaka,
  type BazarEntry,
  type BazarReminderTimes,
} from './bazarEngine';
import {
  addDaysYMD,
  getWeekdayIndex,
  isValidYMD,
  listDatesInRange,
  parseYMDParts,
  type MessMonthRange,
} from './dateUtils';
import {
  dutyForDate,
  type DutyOverride,
  type DutySettings,
} from './dutyEngine';
import { buildMemberLookupById, type MessMember } from './messService';
import {
  getLivePlanLeaveContext,
  isOnApprovedLeave,
} from './planLeaveFineEngine';

export type BazarBookingStatus = 'booked' | 'done' | 'cancelled';
export type BazarBookingEffectiveStatus =
  | 'booked'
  | 'done'
  | 'missed'
  | 'cancelled';

export type BookingSwapStatus =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'cancelled';

export type BookingSwapEffectiveStatus = BookingSwapStatus | 'expired';

export interface BazarBooking {
  id: string;
  date: string; // YYYY-MM-DD (Asia/Dhaka)
  memberId: string;
  note: string | null;
  estimatedAmount: number | null;
  status: BazarBookingStatus;
  bazarEntryId: string | null;
  lastSwapId?: string | null;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedBy: string;
  updatedAt?: Timestamp | null;
  cancelledBy: string | null;
  cancelledAt?: Timestamp | null;
}

export interface BazarBookingSwap {
  id: string;
  fromBookingId: string;
  toBookingId: string;
  fromMemberId: string;
  toMemberId: string;
  fromDate: string;
  toDate: string;
  status: BookingSwapStatus;
  createdBy: string;
  createdAt?: Timestamp | null;
  decidedBy: string | null;
  decidedAt?: Timestamp | null;
}

export interface BookingNudgeRecord {
  id: string; // date YYYY-MM-DD
  date: string;
  nudgedByUid: string;
  nudgedByName: string;
  createdAt?: Timestamp | null;
}

export interface ReminderCooldownRecord {
  memberId: string;
  lastSentBy: string;
  lastSentAt?: Timestamp | null;
  lastSentAtMs: number;
}

export interface ResolvedBookingItem {
  booking: BazarBooking;
  member: MessMember | null;
  effectiveStatus: BazarBookingEffectiveStatus;
  matchedBazarEntry: BazarEntry | null;
  realAmount: number | null;
}

export interface BookingCalendarCell {
  dateYMD: string | null;
  dayNumber: number | null;
  isToday: boolean;
  isPast: boolean;
  isFutureOrToday: boolean;
  bookings: ResolvedBookingItem[];
  actualEntries: BazarEntry[];
  actualDayTotal: number;
}

export interface UpcomingDayItem {
  dateYMD: string;
  isToday: boolean;
  isTomorrow: boolean;
  bookings: ResolvedBookingItem[];
}

export interface AutoRosterPreviewItem {
  date: string;
  memberId: string;
  memberName: string;
}

export interface AutoRosterFillPlan {
  items: AutoRosterPreviewItem[];
  skippedExistingCount: number;
  dutyConfigured: boolean;
}

export interface BookingReminderCandidate {
  id: string;
  kind:
    | 'eve_before'
    | 'morning_of'
    | 'manager_tomorrow'
    | 'unbooked_tomorrow';
  recipientUid: string;
  dateYMD: string;
  bookingId: string | null;
  titleKey:
    | 'bazar_reminder_eve'
    | 'bazar_reminder_morning'
    | 'bazar_reminder_manager_tomorrow'
    | 'bazar_unbooked_tomorrow';
  titleBn: string;
  bodyBn: string;
}

export const BOOKING_CONSTRAINTS = {
  NOTE_MAX: 160,
  EST_AMOUNT_MAX: 500_000,
  MANUAL_REMINDER_COOLDOWN_MS: 60 * 60 * 1000, // 1 hour
  MAX_FUTURE_DAYS: 65,
} as const;

export function buildSingleBookingDocId(dateYMD: string): string {
  return `day_${dateYMD}`;
}

export function doesIdentityMatchMember(
  id: string | null | undefined,
  member: Pick<MessMember, 'id' | 'uid' | 'previousMemberId'> | null | undefined
): boolean {
  if (!id || !member) return false;
  if (id === member.id) return true;
  if (member.uid && id === member.uid) return true;
  if (member.previousMemberId && id === member.previousMemberId) return true;
  return false;
}

export function isValidBookingMemberIdsEqual(
  idA: string | null | undefined,
  idB: string | null | undefined,
  memberLookup: ReadonlyMap<string, MessMember>
): boolean {
  if (!idA || !idB) return false;
  if (idA === idB) return true;
  const mA = memberLookup.get(idA);
  const mB = memberLookup.get(idB);
  if (mA && mB && mA.id === mB.id) return true;
  if (mA && doesIdentityMatchMember(idB, mA)) return true;
  if (mB && doesIdentityMatchMember(idA, mB)) return true;
  return false;
}

/**
 * Matches a real (non-void, non-rejected) bazar entry to a booking.
 * Bookings NEVER alter bazar totals, meal rate, or হিসাব — only real bazar entries do.
 */
export function matchBazarEntryToBooking(
  booking: BazarBooking,
  bazarEntries: readonly BazarEntry[],
  memberLookup: ReadonlyMap<string, MessMember>
): BazarEntry | null {
  const validEntries = bazarEntries.filter(
    (e) => e.status === 'approved' || e.status === 'pending'
  );
  if (booking.bazarEntryId) {
    const byId = validEntries.find((e) => e.id === booking.bazarEntryId);
    if (byId) return byId;
  }

  // Fallback match: same date + same member (including claimed previousMemberId alias)
  const sameDate = validEntries.filter((e) => e.date === booking.date);
  const approvedMatch = sameDate.find(
    (e) =>
      e.status === 'approved' &&
      isValidBookingMemberIdsEqual(e.memberId, booking.memberId, memberLookup)
  );
  if (approvedMatch) return approvedMatch;

  return (
    sameDate.find((e) =>
      isValidBookingMemberIdsEqual(e.memberId, booking.memberId, memberLookup)
    ) ?? null
  );
}

export function resolveBookingItem(params: {
  booking: BazarBooking;
  bazarEntries: readonly BazarEntry[];
  memberLookup: ReadonlyMap<string, MessMember>;
  todayYMD: string;
}): ResolvedBookingItem {
  const { booking, bazarEntries, memberLookup, todayYMD } = params;
  const member = memberLookup.get(booking.memberId) ?? null;

  if (booking.status === 'cancelled') {
    return {
      booking,
      member,
      effectiveStatus: 'cancelled',
      matchedBazarEntry: null,
      realAmount: null,
    };
  }

  const matched = matchBazarEntryToBooking(booking, bazarEntries, memberLookup);
  if (matched) {
    return {
      booking,
      member,
      effectiveStatus: 'done',
      matchedBazarEntry: matched,
      realAmount: matched.amount,
    };
  }

  if (booking.status === 'done') {
    // Edge case: booking marked done when entry wasn't loaded in current slice yet
    return {
      booking,
      member,
      effectiveStatus: 'done',
      matchedBazarEntry: null,
      realAmount: null,
    };
  }

  if (booking.date < todayYMD) {
    return {
      booking,
      member,
      effectiveStatus: 'missed',
      matchedBazarEntry: null,
      realAmount: null,
    };
  }

  return {
    booking,
    member,
    effectiveStatus: 'booked',
    matchedBazarEntry: null,
    realAmount: null,
  };
}

/**
 * Builds calendar weeks (7 columns Sun..Sat) for the target mess-month range.
 */
export function buildBookingCalendarWeeks(params: {
  monthRange: MessMonthRange;
  bookings: readonly BazarBooking[];
  bazarEntries: readonly BazarEntry[];
  members: readonly MessMember[];
  todayYMD: string;
}): BookingCalendarCell[][] {
  const memberLookup = buildMemberLookupById(params.members);
  const dates = listDatesInRange(
    params.monthRange.startDate,
    params.monthRange.endDate
  );
  if (dates.length === 0) return [];

  const bookingsByDate = new Map<string, ResolvedBookingItem[]>();
  for (const b of params.bookings) {
    if (
      b.date < params.monthRange.startDate ||
      b.date > params.monthRange.endDate ||
      b.status === 'cancelled'
    ) {
      continue;
    }
    const resolved = resolveBookingItem({
      booking: b,
      bazarEntries: params.bazarEntries,
      memberLookup,
      todayYMD: params.todayYMD,
    });
    const list = bookingsByDate.get(b.date) ?? [];
    list.push(resolved);
    bookingsByDate.set(b.date, list);
  }

  const entriesByDate = new Map<string, BazarEntry[]>();
  for (const entry of params.bazarEntries) {
    if (
      entry.status === 'void' ||
      entry.status === 'rejected' ||
      entry.date < params.monthRange.startDate ||
      entry.date > params.monthRange.endDate
    ) {
      continue;
    }
    const list = entriesByDate.get(entry.date) ?? [];
    list.push(entry);
    entriesByDate.set(entry.date, list);
  }

  const firstWeekday = getWeekdayIndex(dates[0]);
  const flatCells: BookingCalendarCell[] = [];

  for (let i = 0; i < firstWeekday; i++) {
    flatCells.push({
      dateYMD: null,
      dayNumber: null,
      isToday: false,
      isPast: false,
      isFutureOrToday: false,
      bookings: [],
      actualEntries: [],
      actualDayTotal: 0,
    });
  }

  for (const dateYMD of dates) {
    const dayBookings = (bookingsByDate.get(dateYMD) ?? []).slice().sort((a, b) => {
      const ta = a.booking.createdAt?.toMillis?.() ?? 0;
      const tb = b.booking.createdAt?.toMillis?.() ?? 0;
      if (ta !== tb) return ta - tb;
      return a.booking.id.localeCompare(b.booking.id);
    });
    const actualEntries = entriesByDate.get(dateYMD) ?? [];
    let actualDayTotal = 0;
    for (const e of actualEntries) {
      if (e.status === 'approved') {
        actualDayTotal = roundTaka(actualDayTotal + e.amount);
      }
    }

    flatCells.push({
      dateYMD,
      dayNumber: parseYMDParts(dateYMD).day,
      isToday: dateYMD === params.todayYMD,
      isPast: dateYMD < params.todayYMD,
      isFutureOrToday: dateYMD >= params.todayYMD,
      bookings: dayBookings,
      actualEntries,
      actualDayTotal,
    });
  }

  while (flatCells.length % 7 !== 0) {
    flatCells.push({
      dateYMD: null,
      dayNumber: null,
      isToday: false,
      isPast: false,
      isFutureOrToday: false,
      bookings: [],
      actualEntries: [],
      actualDayTotal: 0,
    });
  }

  const weeks: BookingCalendarCell[][] = [];
  for (let i = 0; i < flatCells.length; i += 7) {
    weeks.push(flatCells.slice(i, i + 7));
  }
  return weeks;
}

export function buildUpcoming7Days(params: {
  todayYMD: string;
  bookings: readonly BazarBooking[];
  bazarEntries: readonly BazarEntry[];
  members: readonly MessMember[];
}): UpcomingDayItem[] {
  const memberLookup = buildMemberLookupById(params.members);
  const tomorrowYMD = addDaysYMD(params.todayYMD, 1);
  const endYMD = addDaysYMD(params.todayYMD, 6);
  const dates = listDatesInRange(params.todayYMD, endYMD);

  const byDate = new Map<string, ResolvedBookingItem[]>();
  for (const b of params.bookings) {
    if (b.status === 'cancelled' || b.date < params.todayYMD || b.date > endYMD) {
      continue;
    }
    const list = byDate.get(b.date) ?? [];
    list.push(
      resolveBookingItem({
        booking: b,
        bazarEntries: params.bazarEntries,
        memberLookup,
        todayYMD: params.todayYMD,
      })
    );
    byDate.set(b.date, list);
  }

  return dates.map((dateYMD) => ({
    dateYMD,
    isToday: dateYMD === params.todayYMD,
    isTomorrow: dateYMD === tomorrowYMD,
    bookings: byDate.get(dateYMD) ?? [],
  }));
}

export function buildRecentActualBazar(
  bazarEntries: readonly BazarEntry[],
  limitCount = 12
): BazarEntry[] {
  return bazarEntries
    .filter((e) => e.status === 'approved' || e.status === 'pending')
    .slice()
    .sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      const ta = a.createdAt?.toMillis?.() ?? 0;
      const tb = b.createdAt?.toMillis?.() ?? 0;
      if (tb !== ta) return tb - ta;
      return b.id.localeCompare(a.id);
    })
    .slice(0, limitCount);
}

/**
 * Computes auto-roster fill preview from Duty Roster (Prompt 10) for empty dates >= todayYMD.
 * - Never overwrites dates that already have any active booking.
 * - Automatically skips left / unavailable members.
 */
export function planAutoRosterFill(params: {
  startDate: string;
  endDate: string;
  todayYMD: string;
  dutySettings: DutySettings;
  members: MessMember[];
  overrides: DutyOverride[];
  existingBookings: readonly BazarBooking[];
}): AutoRosterFillPlan {
  const effectiveStart =
    params.startDate < params.todayYMD ? params.todayYMD : params.startDate;
  if (!isValidYMD(effectiveStart) || !isValidYMD(params.endDate) || effectiveStart > params.endDate) {
    return {
      items: [],
      skippedExistingCount: 0,
      dutyConfigured: params.dutySettings.bazar.enabled && params.dutySettings.bazar.participantIds.length > 0,
    };
  }

  const bookedDates = new Set(
    params.existingBookings
      .filter((b) => b.status !== 'cancelled')
      .map((b) => b.date)
  );

  const dates = listDatesInRange(effectiveStart, params.endDate);
  const items: AutoRosterPreviewItem[] = [];
  let skippedExistingCount = 0;
  let dutyConfigured = false;

  for (const dateYMD of dates) {
    if (bookedDates.has(dateYMD)) {
      skippedExistingCount += 1;
      continue;
    }
    const res = dutyForDate({
      type: 'bazar',
      dateYMD,
      dutySettings: params.dutySettings,
      members: params.members,
      overrides: params.overrides,
      todayYMD: params.todayYMD,
    });
    if (res.configured) {
      dutyConfigured = true;
    }
    // Prompt 23: auto-roster skips a member on approved leave that day
    // (the day stays unbooked for the manager to assign — never silently
    // booked to someone on leave).
    const planLeaveCtx = getLivePlanLeaveContext();
    const memberOnLeave =
      res.member && planLeaveCtx
        ? isOnApprovedLeave(
            planLeaveCtx.leaves,
            res.member.id,
            dateYMD,
            res.member.previousMemberId
          )
        : false;
    if (
      res.configured &&
      res.member &&
      res.member.status === 'active' &&
      !memberOnLeave
    ) {
      items.push({
        date: dateYMD,
        memberId: res.member.id,
        memberName: res.member.name,
      });
    }
  }

  return {
    items,
    skippedExistingCount,
    dutyConfigured,
  };
}

export function getEffectiveSwapStatus(
  swap: Pick<BazarBookingSwap, 'status' | 'fromDate' | 'toDate'>,
  todayYMD: string
): BookingSwapEffectiveStatus {
  if (
    swap.status === 'pending' &&
    (swap.fromDate < todayYMD || swap.toDate < todayYMD)
  ) {
    return 'expired';
  }
  return swap.status;
}

/**
 * Finds the next active bazar booking (>= todayYMD) for a member.
 * Used by MyDashboardPage so booked bazar takes priority over duty roster estimate.
 */
export function findNextBazarBookingForMember(params: {
  member: Pick<MessMember, 'id' | 'uid' | 'previousMemberId' | 'status'>;
  bookings: readonly BazarBooking[];
  bazarEntries?: readonly BazarEntry[];
  todayYMD: string;
}): { booking: BazarBooking; done: boolean } | null {
  if (params.member.status !== 'active') return null;

  const upcoming = params.bookings
    .filter(
      (b) =>
        b.status !== 'cancelled' &&
        b.date >= params.todayYMD &&
        doesIdentityMatchMember(b.memberId, params.member)
    )
    .sort((a, b) => a.date.localeCompare(b.date));

  if (upcoming.length === 0) return null;

  const entries = params.bazarEntries ?? [];
  for (const bk of upcoming) {
    const hasRealEntry =
      bk.status === 'done' ||
      entries.some(
        (e) =>
          (e.status === 'approved' || e.status === 'pending') &&
          ((bk.bazarEntryId && e.id === bk.bazarEntryId) ||
            (e.date === bk.date && doesIdentityMatchMember(e.memberId, params.member)))
      );
    // If today's booking is done, prefer showing next future booking if one exists; otherwise return today's done booking
    if (hasRealEntry && bk.date === params.todayYMD) {
      const nextFuture = upcoming.find((other) => other.date > params.todayYMD);
      if (nextFuture) {
        return { booking: nextFuture, done: nextFuture.status === 'done' };
      }
      return { booking: bk, done: true };
    }
    return { booking: bk, done: hasRealEntry };
  }

  return null;
}

export function getManualReminderCooldownRemainingMs(
  lastSentAtMs: number | null | undefined,
  nowMs: number = Date.now()
): number {
  if (!lastSentAtMs || lastSentAtMs <= 0) return 0;
  const elapsed = nowMs - lastSentAtMs;
  if (elapsed >= BOOKING_CONSTRAINTS.MANUAL_REMINDER_COOLDOWN_MS) return 0;
  return BOOKING_CONSTRAINTS.MANUAL_REMINDER_COOLDOWN_MS - elapsed;
}

/**
 * Pure evaluator producing idempotent in-app bazar booking reminders for the active viewer.
 */
export function evaluateBookingReminders(params: {
  messId: string;
  messName: string;
  todayYMD: string;
  nowHHMM: string;
  reminderEnabled: boolean;
  reminderTimes: BazarReminderTimes;
  bookings: readonly BazarBooking[];
  bazarEntries?: readonly BazarEntry[];
  members: readonly MessMember[];
  viewerUid: string;
  isManager: boolean;
}): BookingReminderCandidate[] {
  if (!params.reminderEnabled || !params.viewerUid) return [];

  const tomorrowYMD = addDaysYMD(params.todayYMD, 1);
  const memberLookup = buildMemberLookupById(params.members);
  const bazarEntries = params.bazarEntries ?? [];
  const results: BookingReminderCandidate[] = [];

  const activeTomorrowBookings = params.bookings.filter(
    (b) => b.status === 'booked' && b.date === tomorrowYMD
  );
  const activeTodayBookings = params.bookings.filter(
    (b) => b.status === 'booked' && b.date === params.todayYMD
  );

  // 1. Evening before (for tomorrow's bookings & manager alerts)
  if (params.nowHHMM >= params.reminderTimes.eveBeforeHHMM) {
    for (const bk of activeTomorrowBookings) {
      const m = memberLookup.get(bk.memberId);
      if (m && !m.isOffline && m.status === 'active' && m.uid === params.viewerUid) {
        const noteText = bk.note ? ` (${bk.note})` : '';
        results.push({
          id: `bkrem_${bk.id}_eve_${tomorrowYMD}`.slice(0, 120),
          kind: 'eve_before',
          recipientUid: m.uid,
          dateYMD: tomorrowYMD,
          bookingId: bk.id,
          titleKey: 'bazar_reminder_eve',
          titleBn: 'আগামীকাল আপনার বাজার',
          bodyBn: `${params.messName} · আগামীকাল (${tomorrowYMD}) আপনার বাজার বুকিং আছে${noteText}।`,
        });
      }
    }

    if (params.isManager) {
      if (activeTomorrowBookings.length > 0) {
        const names = Array.from(
          new Set(
            activeTomorrowBookings
              .map((b) => memberLookup.get(b.memberId)?.name)
              .filter((n): n is string => Boolean(n))
          )
        );
        results.push({
          id: `bkrmgr_${params.messId}_${tomorrowYMD}`.slice(0, 120),
          kind: 'manager_tomorrow',
          recipientUid: params.viewerUid,
          dateYMD: tomorrowYMD,
          bookingId: activeTomorrowBookings[0]?.id ?? null,
          titleKey: 'bazar_reminder_manager_tomorrow',
          titleBn: 'আগামীকালের বাজার বুকিং',
          bodyBn: `${params.messName} · আগামীকাল (${tomorrowYMD}) বাজার করবেন: ${names.join(', ') || 'সদস্য'}।`,
        });
      } else {
        results.push({
          id: `bkunbk_${params.messId}_${tomorrowYMD}`.slice(0, 120),
          kind: 'unbooked_tomorrow',
          recipientUid: params.viewerUid,
          dateYMD: tomorrowYMD,
          bookingId: null,
          titleKey: 'bazar_unbooked_tomorrow',
          titleBn: 'আগামীকালের বাজার খালি',
          bodyBn: `${params.messName} · আগামীকাল (${tomorrowYMD}) এখনো কেউ বাজার বুক করেননি।`,
        });
      }
    }
  }

  // 2. Morning of (for today's bookings not yet fulfilled by a real bazar entry)
  if (params.nowHHMM >= params.reminderTimes.morningOfHHMM) {
    for (const bk of activeTodayBookings) {
      const m = memberLookup.get(bk.memberId);
      if (!m || m.isOffline || m.status !== 'active' || m.uid !== params.viewerUid) {
        continue;
      }
      const alreadyAdded = bazarEntries.some(
        (e) =>
          (e.status === 'approved' || e.status === 'pending') &&
          ((bk.bazarEntryId && e.id === bk.bazarEntryId) ||
            (e.date === params.todayYMD && doesIdentityMatchMember(e.memberId, m)))
      );
      if (alreadyAdded) continue;

      const noteText = bk.note ? ` (${bk.note})` : '';
      results.push({
        id: `bkrem_${bk.id}_morn_${params.todayYMD}`.slice(0, 120),
        kind: 'morning_of',
        recipientUid: m.uid,
        dateYMD: params.todayYMD,
        bookingId: bk.id,
        titleKey: 'bazar_reminder_morning',
        titleBn: 'আজ আপনার বাজার',
        bodyBn: `${params.messName} · আজ (${params.todayYMD}) আপনার বাজার বুকিং আছে${noteText}।`,
      });
    }
  }

  return results;
}
