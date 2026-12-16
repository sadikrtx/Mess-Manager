import { roundTaka, type BazarEntry } from './bazarEngine';
import {
  findNextBazarBookingForMember,
  type BazarBooking,
} from './bazarBookingEngine';
import { addDaysYMD, diffDaysYMD, listDatesInRange } from './dateUtils';
import {
  dutyForDate,
  type DutyDayResolution,
  type DutyOverride,
  type DutySettings,
} from './dutyEngine';
import type {
  DepositEntry,
  DepositRequestEntry,
  FixedCostEntry,
} from './financeEngine';
import { getFixedCostTitle } from './financeEngine';
import {
  getEnabledMeals,
  getMemberEligibilityForDate,
  mealEntryKey,
  resolveMemberDayMeal,
  type MealEntry,
  type MealSettings,
} from './mealEngine';
import type { MessMember } from './messService';

export interface TargetMemberAccessResult {
  targetMember: MessMember | null;
  viewerMember: MessMember | null;
  isManagerView: boolean;
  accessDenied: boolean;
}

/**
 * Resolves which member's dashboard may be rendered on /app/my.
 * Regular members can NEVER view another member's dashboard via URL tampering.
 */
export function resolveTargetMemberAccess(params: {
  members: readonly MessMember[];
  viewerUid: string | null | undefined;
  isActiveManager: boolean;
  requestedMemberId: string | null | undefined;
}): TargetMemberAccessResult {
  const viewerMember = params.viewerUid
    ? params.members.find((m) => m.uid === params.viewerUid) ?? null
    : null;

  const rawRequested = params.requestedMemberId?.trim() || null;
  if (!rawRequested || rawRequested === 'me') {
    return {
      targetMember: viewerMember,
      viewerMember,
      isManagerView: false,
      accessDenied: false,
    };
  }

  if (viewerMember && matchesMemberIdentity(rawRequested, viewerMember)) {
    return {
      targetMember: viewerMember,
      viewerMember,
      isManagerView: false,
      accessDenied: false,
    };
  }

  if (params.viewerUid && rawRequested === params.viewerUid) {
    return {
      targetMember: viewerMember,
      viewerMember,
      isManagerView: false,
      accessDenied: false,
    };
  }

  if (!params.isActiveManager) {
    return {
      targetMember: null,
      viewerMember,
      isManagerView: false,
      accessDenied: true,
    };
  }

  const matched =
    params.members.find((m) => matchesMemberIdentity(rawRequested, m)) ?? null;

  return {
    targetMember: matched,
    viewerMember,
    isManagerView: true,
    accessDenied: false,
  };
}

/**
 * Checks whether an entry's memberId belongs to a member (including claimed offline previousMemberId).
 */
export function matchesMemberIdentity(
  entryMemberId: string | null | undefined,
  member: Pick<MessMember, 'id' | 'uid' | 'previousMemberId'>
): boolean {
  if (!entryMemberId) return false;
  if (entryMemberId === member.id) return true;
  if (member.uid && entryMemberId === member.uid) return true;
  if (member.previousMemberId && entryMemberId === member.previousMemberId) {
    return true;
  }
  return false;
}

export interface MemberUpcomingDuty {
  dateYMD: string;
  isToday: boolean;
  done: boolean;
  resolution: DutyDayResolution;
  isBooking?: boolean;
  bookingNote?: string | null;
}

export interface MemberDutyOverview {
  bazarConfigured: boolean;
  cleaningConfigured: boolean;
  todayBazar: DutyDayResolution | null;
  todayCleaning: DutyDayResolution | null;
  nextBazar: MemberUpcomingDuty | null;
  nextCleaning: MemberUpcomingDuty | null;
}

/**
 * Uses shared pure `dutyForDate` across [todayYMD .. todayYMD + horizonDays]
 * to resolve today's and upcoming bazar/cleaning duty for a single member.
 * If active bazar bookings exist for the target member, booked dates take priority over roster guess.
 */
export function computeMemberDutyOverview(params: {
  targetMember: MessMember;
  todayYMD: string;
  dutySettings: DutySettings;
  members: MessMember[];
  overrides: DutyOverride[];
  bookings?: readonly BazarBooking[];
  bazarEntries?: readonly BazarEntry[];
  horizonDays?: number;
}): MemberDutyOverview {
  const horizon = Math.max(1, params.horizonDays ?? 30);
  if (params.targetMember.status !== 'active') {
    return {
      bazarConfigured: false,
      cleaningConfigured: false,
      todayBazar: null,
      todayCleaning: null,
      nextBazar: null,
      nextCleaning: null,
    };
  }

  const todayBazarRes = dutyForDate({
    type: 'bazar',
    dateYMD: params.todayYMD,
    dutySettings: params.dutySettings,
    members: params.members,
    overrides: params.overrides,
    todayYMD: params.todayYMD,
  });

  const cleaningEnabled = params.dutySettings.cleaning.enabled;
  const todayCleaningRes = cleaningEnabled
    ? dutyForDate({
        type: 'cleaning',
        dateYMD: params.todayYMD,
        dutySettings: params.dutySettings,
        members: params.members,
        overrides: params.overrides,
        todayYMD: params.todayYMD,
      })
    : null;

  let nextBazar: MemberUpcomingDuty | null = null;
  let nextCleaning: MemberUpcomingDuty | null = null;

  for (let offset = 0; offset <= horizon; offset++) {
    const d = addDaysYMD(params.todayYMD, offset);
    if (!nextBazar && todayBazarRes.configured) {
      const res =
        offset === 0
          ? todayBazarRes
          : dutyForDate({
              type: 'bazar',
              dateYMD: d,
              dutySettings: params.dutySettings,
              members: params.members,
              overrides: params.overrides,
              todayYMD: params.todayYMD,
            });
      if (res.memberId && matchesMemberIdentity(res.memberId, params.targetMember)) {
        nextBazar = {
          dateYMD: d,
          isToday: offset === 0,
          done: res.done,
          resolution: res,
        };
      }
    }

    if (!nextCleaning && cleaningEnabled && todayCleaningRes?.configured) {
      const res =
        offset === 0
          ? todayCleaningRes
          : dutyForDate({
              type: 'cleaning',
              dateYMD: d,
              dutySettings: params.dutySettings,
              members: params.members,
              overrides: params.overrides,
              todayYMD: params.todayYMD,
            });
      if (res.memberId && matchesMemberIdentity(res.memberId, params.targetMember)) {
        nextCleaning = {
          dateYMD: d,
          isToday: offset === 0,
          done: res.done,
          resolution: res,
        };
      }
    }

    if (
      (nextBazar || !todayBazarRes.configured) &&
      (nextCleaning || !cleaningEnabled || !todayCleaningRes?.configured)
    ) {
      break;
    }
  }

  const bookedNext = params.bookings
    ? findNextBazarBookingForMember({
        member: params.targetMember,
        bookings: params.bookings,
        bazarEntries: params.bazarEntries,
        todayYMD: params.todayYMD,
      })
    : null;

  let resolvedTodayBazar: DutyDayResolution | null =
    todayBazarRes.memberId &&
    matchesMemberIdentity(todayBazarRes.memberId, params.targetMember)
      ? todayBazarRes
      : null;

  let resolvedNextBazar: MemberUpcomingDuty | null = nextBazar;
  let bazarConfigured = todayBazarRes.configured;

  if (bookedNext) {
    bazarConfigured = true;
    const bookedResolution: DutyDayResolution = {
      date: bookedNext.booking.date,
      type: 'bazar',
      configured: true,
      beforeStart: false,
      memberId: params.targetMember.id,
      member: params.targetMember,
      allSkipped: false,
      done: bookedNext.done,
      doneBy: bookedNext.done ? params.targetMember.id : null,
      skippedMemberIds: [],
      isOverride: false,
      isSwapped: false,
      note: bookedNext.booking.note,
      eligibleParticipantIds: [],
    };
    resolvedNextBazar = {
      dateYMD: bookedNext.booking.date,
      isToday: bookedNext.booking.date === params.todayYMD,
      done: bookedNext.done,
      resolution: bookedResolution,
      isBooking: true,
      bookingNote: bookedNext.booking.note,
    };
    if (bookedNext.booking.date === params.todayYMD) {
      resolvedTodayBazar = bookedResolution;
    }
  } else {
    // Also check if targetMember has a booking specifically for today even if future was found or vice versa
    const todayExplicitBooking = params.bookings?.find(
      (b) =>
        b.status !== 'cancelled' &&
        b.date === params.todayYMD &&
        matchesMemberIdentity(b.memberId, params.targetMember)
    );
    if (todayExplicitBooking) {
      bazarConfigured = true;
      resolvedTodayBazar = {
        date: params.todayYMD,
        type: 'bazar',
        configured: true,
        beforeStart: false,
        memberId: params.targetMember.id,
        member: params.targetMember,
        allSkipped: false,
        done: todayExplicitBooking.status === 'done',
        doneBy: todayExplicitBooking.status === 'done' ? params.targetMember.id : null,
        skippedMemberIds: [],
        isOverride: false,
        isSwapped: false,
        note: todayExplicitBooking.note,
        eligibleParticipantIds: [],
      };
    }
  }

  return {
    bazarConfigured,
    cleaningConfigured: Boolean(cleaningEnabled && todayCleaningRes?.configured),
    todayBazar: resolvedTodayBazar,
    todayCleaning:
      todayCleaningRes?.memberId &&
      matchesMemberIdentity(todayCleaningRes.memberId, params.targetMember)
        ? todayCleaningRes
        : null,
    nextBazar: resolvedNextBazar,
    nextCleaning,
  };
}

export interface MemberBazarAndDepositStats {
  approvedBazarTotal: number;
  approvedBazarCount: number;
  pendingBazarCount: number;
  monthDepositTotal: number;
  lastConfirmedDeposit: DepositEntry | null;
  pendingDepositRequests: DepositRequestEntry[];
  recentDecidedRequests: DepositRequestEntry[];
}

export function computeMemberBazarAndDepositStats(params: {
  targetMember: MessMember;
  monthStartDate: string;
  monthEndDate: string;
  bazarUpToMonth: readonly BazarEntry[];
  depositsUpToMonth: readonly DepositEntry[];
  depositRequests: readonly DepositRequestEntry[];
}): MemberBazarAndDepositStats {
  let approvedBazarTotal = 0;
  let approvedBazarCount = 0;
  let pendingBazarCount = 0;

  for (const b of params.bazarUpToMonth) {
    if (b.date < params.monthStartDate || b.date > params.monthEndDate) continue;
    if (!matchesMemberIdentity(b.memberId, params.targetMember)) continue;
    if (b.status === 'approved') {
      approvedBazarTotal = roundTaka(approvedBazarTotal + b.amount);
      approvedBazarCount += 1;
    } else if (b.status === 'pending') {
      pendingBazarCount += 1;
    }
  }

  let monthDepositTotal = 0;
  const confirmedDeposits: DepositEntry[] = [];
  for (const d of params.depositsUpToMonth) {
    if (d.status !== 'confirmed') continue;
    if (!matchesMemberIdentity(d.memberId, params.targetMember)) continue;
    confirmedDeposits.push(d);
    if (d.date >= params.monthStartDate && d.date <= params.monthEndDate) {
      monthDepositTotal = roundTaka(monthDepositTotal + d.amount);
    }
  }

  confirmedDeposits.sort((a, b) => {
    if (b.date !== a.date) return b.date.localeCompare(a.date);
    return (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0);
  });

  const memberRequests = params.depositRequests.filter((r) =>
    matchesMemberIdentity(r.memberId, params.targetMember)
  );

  const pendingDepositRequests = memberRequests
    .filter((r) => r.status === 'pending')
    .sort((a, b) => b.date.localeCompare(a.date));

  const recentDecidedRequests = memberRequests
    .filter((r) => r.status === 'confirmed' || r.status === 'rejected')
    .sort((a, b) => {
      const ta = a.decidedAt?.toMillis?.() ?? a.createdAt?.toMillis?.() ?? 0;
      const tb = b.decidedAt?.toMillis?.() ?? b.createdAt?.toMillis?.() ?? 0;
      return tb - ta;
    })
    .slice(0, 3);

  return {
    approvedBazarTotal,
    approvedBazarCount,
    pendingBazarCount,
    monthDepositTotal,
    lastConfirmedDeposit: confirmedDeposits[0] ?? null,
    pendingDepositRequests,
    recentDecidedRequests,
  };
}

export type MemberTimelineKind = 'deposit' | 'bazar' | 'fixed' | 'meal';

export interface MemberTimelineItem {
  id: string;
  dateYMD: string;
  kind: MemberTimelineKind;
  titleBn: string;
  titleEn: string;
  subtitleBn: string;
  subtitleEn: string;
  amount: number | null;
  amountKind: 'credit' | 'debit' | 'neutral';
  statusTagBn?: string;
  statusTagEn?: string;
  statusTone?: 'green' | 'amber' | 'red' | 'neutral';
  sortOrder: number;
}

export function buildMemberMonthTimeline(params: {
  targetMember: MessMember;
  monthKey: string;
  monthStartDate: string;
  monthEndDate: string;
  todayYMD: string;
  mealSettings: MealSettings;
  mealEntriesByKey: ReadonlyMap<string, MealEntry>;
  bazarUpToMonth: readonly BazarEntry[];
  depositsUpToMonth: readonly DepositEntry[];
  fixedCostsUpToMonth: readonly FixedCostEntry[];
}): MemberTimelineItem[] {
  const items: MemberTimelineItem[] = [];

  // 1. Deposits in this month
  for (const dep of params.depositsUpToMonth) {
    if (dep.status !== 'confirmed') continue;
    if (dep.date < params.monthStartDate || dep.date > params.monthEndDate) continue;
    if (!matchesMemberIdentity(dep.memberId, params.targetMember)) continue;

    items.push({
      id: `dep_${dep.id}`,
      dateYMD: dep.date,
      kind: 'deposit',
      titleBn: 'জমা টাকা',
      titleEn: 'Deposit',
      subtitleBn: dep.method,
      subtitleEn: dep.method,
      amount: dep.amount,
      amountKind: 'credit',
      sortOrder: dep.createdAt?.toMillis?.() ?? 3,
    });
  }

  // 2. Bazar entries in this month (approved or pending)
  for (const baz of params.bazarUpToMonth) {
    if (baz.status === 'void' || baz.status === 'rejected') continue;
    if (baz.date < params.monthStartDate || baz.date > params.monthEndDate) continue;
    if (!matchesMemberIdentity(baz.memberId, params.targetMember)) continue;

    const isPending = baz.status === 'pending';
    const isOwn = baz.source === 'own';
    items.push({
      id: `baz_${baz.id}`,
      dateYMD: baz.date,
      kind: 'bazar',
      titleBn: baz.items || 'বাজার',
      titleEn: baz.items || 'Bazar',
      subtitleBn: isOwn ? 'নিজ পকেট' : 'ফান্ড থেকে',
      subtitleEn: isOwn ? 'Own pocket' : 'From fund',
      amount: baz.amount,
      amountKind: isOwn && !isPending ? 'credit' : 'neutral',
      statusTagBn: isPending ? 'অপেক্ষমাণ' : undefined,
      statusTagEn: isPending ? 'Pending' : undefined,
      statusTone: isPending ? 'amber' : 'neutral',
      sortOrder: baz.createdAt?.toMillis?.() ?? 2,
    });
  }

  // 3. Confirmed fixed cost shares in this month (> 0)
  for (const fc of params.fixedCostsUpToMonth) {
    if (fc.status !== 'confirmed' || fc.monthKey !== params.monthKey) continue;
    const shareObj = fc.shares.find((s) =>
      matchesMemberIdentity(s.memberId, params.targetMember)
    );
    if (!shareObj || !(shareObj.share > 0)) continue;

    const title = getFixedCostTitle(fc);
    const dateYMD = fc.paidDate && fc.paidDate >= params.monthStartDate && fc.paidDate <= params.monthEndDate
      ? fc.paidDate
      : params.monthStartDate;

    items.push({
      id: `fc_${fc.id}`,
      dateYMD,
      kind: 'fixed',
      titleBn: title,
      titleEn: title,
      subtitleBn: 'ফিক্সড খরচ ভাগ',
      subtitleEn: 'Fixed cost share',
      amount: shareObj.share,
      amountKind: 'debit',
      sortOrder: fc.createdAt?.toMillis?.() ?? 1,
    });
  }

  // 4. Meal dates in month (only dates with explicit saved entry where OFF meals or guests exist)
  const capEnd =
    params.monthEndDate < params.todayYMD ? params.monthEndDate : params.todayYMD;
  if (capEnd >= params.monthStartDate) {
    const enabled = getEnabledMeals(params.mealSettings);
    const dates = listDatesInRange(params.monthStartDate, capEnd);
    for (const d of dates) {
      if (getMemberEligibilityForDate(params.targetMember, d) !== 'eligible') {
        continue;
      }
      const keyPrimary = mealEntryKey(d, params.targetMember.id);
      const keyPrev = params.targetMember.previousMemberId
        ? mealEntryKey(d, params.targetMember.previousMemberId)
        : null;
      const entry =
        params.mealEntriesByKey.get(keyPrimary) ??
        (keyPrev ? params.mealEntriesByKey.get(keyPrev) : undefined);
      if (!entry) continue;

      const resolved = resolveMemberDayMeal(
        params.targetMember,
        d,
        entry,
        params.mealSettings
      );
      const offLabelsBn: string[] = [];
      const offLabelsEn: string[] = [];
      let guestCount = 0;

      for (const m of enabled) {
        if (!resolved[m]) {
          offLabelsBn.push(
            m === 'breakfast' ? 'সকাল' : m === 'lunch' ? 'দুপুর' : 'রাত'
          );
          offLabelsEn.push(
            m === 'breakfast' ? 'Breakfast' : m === 'lunch' ? 'Lunch' : 'Dinner'
          );
        }
        guestCount += resolved.guests[m];
      }

      if (offLabelsBn.length === 0 && guestCount === 0) {
        continue;
      }

      const partsBn: string[] = [];
      const partsEn: string[] = [];
      if (offLabelsBn.length > 0) {
        partsBn.push(`${offLabelsBn.join(', ')} বন্ধ`);
        partsEn.push(`${offLabelsEn.join(', ')} off`);
      }
      if (guestCount > 0) {
        partsBn.push(`+${guestCount} গেস্ট`);
        partsEn.push(`+${guestCount} guest`);
      }

      items.push({
        id: `meal_${d}`,
        dateYMD: d,
        kind: 'meal',
        titleBn: 'মিল আপডেট',
        titleEn: 'Meal update',
        subtitleBn: partsBn.join(' · '),
        subtitleEn: partsEn.join(' · '),
        amount: null,
        amountKind: 'neutral',
        statusTagBn: `${resolved.totalWeight} মিল`,
        statusTagEn: `${resolved.totalWeight} meals`,
        statusTone: guestCount > 0 ? 'amber' : 'neutral',
        sortOrder: 0,
      });
    }
  }

  items.sort((a, b) => {
    if (b.dateYMD !== a.dateYMD) return b.dateYMD.localeCompare(a.dateYMD);
    return b.sortOrder - a.sortOrder;
  });

  return items;
}

/**
 * Helper to avoid unused import errors and verify simple day deltas.
 */
export function daysSinceYMD(fromYMD: string, toYMD: string): number {
  return Math.max(0, diffDaysYMD(fromYMD, toYMD));
}
