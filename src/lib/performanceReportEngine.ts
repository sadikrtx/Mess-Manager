import type { AppLanguage } from './i18n';
import type { PersonalCrossMessAnalytics, PersonalMonthPoint, PersonalTimelineEntry } from './personalHistoryEngine';

export type PerformanceBadgeKey =
  | 'new_user'
  | 'trusted_member'
  | 'verified_history'
  | 'active_member'
  | 'record_available';

export interface UserPerformanceMetrics {
  userId: string;
  userName: string;
  isNewUser: boolean;
  totalMesses: number;
  totalPeriods: number;
  monthsStayed: number;
  /** Count of months where deposit/payment was recorded on time (within month) */
  onTimeDepositMonths: number;
  totalDepositMonthsTracked: number;
  depositOnTimePct: number | null;
  /** Count of exited periods settled with zero outstanding due */
  settledExitsCount: number;
  completedExitsCount: number;
  /** Count of exited periods with remaining unpaid due recorded in exit settlement */
  outstandingDueExitsCount: number;
  /** Total unpaid due Taka strictly from confirmed exit settlements (0 if clean) */
  outstandingDueTotal: number;
  /** Count of fines recorded across tracked months */
  finesCount: number;
  /** Count of approved bazar entries & completed duty turns */
  bazarEntriesCount: number;
  dutyCompletedCount: number;
  dutyAssignedCount: number;
  dutyReliabilityPct: number | null;
  /** Complaints raised by user & resolved count */
  complaintsRaisedCount: number;
  complaintsResolvedCount: number;
  /** Manager record (only meaningful when hasManagerRecord is true) */
  hasManagerRecord: boolean;
  monthsManaged: number;
  membersHandledCount: number;
  monthsClosedOnTime: number;
  monthsTrackedAsManager: number;
  managerFeedbackSummary: {
    ratingCount: number;
    avgRating: number | null;
  };
  /** Count of one-tap confirmations from previous mess managers */
  managerReferenceCount: number;
  badgeKey: PerformanceBadgeKey;
  regeneratedAtMs: number;
}

export interface PublicPerformanceBadge {
  userId: string;
  badgeKey: PerformanceBadgeKey;
  isNewUser: boolean;
  managerReferenceCount: number;
  updatedAtMs: number;
}

export type PerformanceShareStatus = 'active' | 'expired';

export interface PerformanceShareRecord {
  id: string; // `${messId}_${applicantUid}`
  messId: string;
  applicantUid: string;
  applicantName: string;
  requestId: string | null;
  status: PerformanceShareStatus;
  decisionReason: 'approved' | 'rejected' | 'withdrawn' | 'expired' | null;
  snapshot: UserPerformanceMetrics;
  consentedAtMs: number;
  decidedAtMs: number | null;
}

export type PerformanceDisputeStatus = 'open' | 'reviewed' | 'resolved' | 'dismissed';

export type PerformanceDisputeField =
  | 'months_stayed'
  | 'deposit_behaviour'
  | 'exit_settlement'
  | 'fines'
  | 'bazar_duty'
  | 'complaints'
  | 'manager_record'
  | 'other';

export interface PerformanceDisputeRecord {
  id: string;
  userId: string;
  userName: string;
  fieldKey: PerformanceDisputeField;
  note: string;
  status: PerformanceDisputeStatus;
  adminNote: string | null;
  reviewedByEmail: string | null;
  createdAtMs: number;
  reviewedAtMs: number | null;
}

export interface ManagerReferenceRecord {
  id: string; // periodId
  periodId: string;
  memberUid: string;
  memberName: string;
  messId: string;
  messName: string;
  managerUid: string;
  managerName: string;
  confirmedAtMs: number;
}

export interface MessPerformanceReport {
  messId: string;
  messName: string;
  area: string;
  foodRatingAvg: number | null;
  foodRatingCount: number;
  hisabClarityPct: number | null;
  closedMonthsCount: number;
  totalMonthsTracked: number;
  managerMonthsCount: number;
  activeMembersCount: number;
  completedExitsCount: number;
  badgeKey: 'verified_mess' | 'transparent_mess' | 'new_mess';
  updatedAtMs: number;
}

export const PERFORMANCE_BADGE_META: Record<
  PerformanceBadgeKey,
  { bn: string; en: string; descBn: string; descEn: string; className: string }
> = {
  new_user: {
    bn: 'নতুন ব্যবহারকারী',
    en: 'New user',
    descBn: 'নতুন ব্যবহারকারী — আগের রেকর্ড নেই',
    descEn: 'New user — no prior record yet',
    className:
      'bg-[#F1F5F2] text-[#5B6B62] border-[#E3E9E4] dark:bg-[#1C2D24] dark:text-[#9CB0A5] dark:border-[#24372D]',
  },
  trusted_member: {
    bn: 'বিশ্বস্ত সদস্য',
    en: 'Trusted member',
    descBn: 'নিয়মিত লেনদেন ও পরিষ্কার নিষ্পত্তির বাস্তব রেকর্ড',
    descEn: 'Factual record of consistent payments and clean settlements',
    className:
      'bg-[#EAF4EE] text-[#0B5D3B] border-[#0B5D3B]/30 dark:bg-[#143023] dark:text-[#6EE7B7] dark:border-[#1E4733]',
  },
  verified_history: {
    bn: 'যাচাইকৃত ইতিহাস',
    en: 'Verified history',
    descBn: 'পূর্ববর্তী ম্যানেজারের নিশ্চিতকরণ ও সংরক্ষিত রেকর্ড',
    descEn: 'Confirmed by a previous mess manager with recorded history',
    className:
      'bg-[#FFF7ED] text-[#C2410C] border-[#F97316]/35 dark:bg-[#3A2210] dark:text-[#FDBA74] dark:border-[#7C3A10]',
  },
  active_member: {
    bn: 'সক্রিয় সদস্য',
    en: 'Active member',
    descBn: 'চলমান মেসের বাস্তব হিসাব ও সদস্যপদের রেকর্ড আছে',
    descEn: 'Has active mess records on file',
    className:
      'bg-[#EAF4EE] text-[#0B5D3B] border-[#0B5D3B]/20 dark:bg-[#143023] dark:text-[#86EFAC] dark:border-[#1E4733]',
  },
  record_available: {
    bn: 'রেকর্ড সংরক্ষিত',
    en: 'Record available',
    descBn: 'পূর্ববর্তী মেসের বাস্তব রেকর্ড সংরক্ষিত আছে',
    descEn: 'Prior mess factual records are available',
    className:
      'bg-[#F1F5F2] text-[#14201A] border-[#D3DFD8] dark:bg-[#1C2D24] dark:text-[#E5ECE8] dark:border-[#24372D]',
  },
};

export const DISPUTE_FIELD_LABELS: Record<
  PerformanceDisputeField,
  { bn: string; en: string }
> = {
  months_stayed: { bn: 'অবস্থানের সময়কাল', en: 'Months stayed' },
  deposit_behaviour: { bn: 'জমা / পেমেন্ট রেকর্ড', en: 'Deposit / payment behaviour' },
  exit_settlement: { bn: 'মেস ছাড়ার নিষ্পত্তি', en: 'Exit settlement' },
  fines: { bn: 'জরিমানা সংখ্যা', en: 'Fines count' },
  bazar_duty: { bn: 'বাজার ও ডিউটি', en: 'Bazar & duty' },
  complaints: { bn: 'অভিযোগ রেকর্ড', en: 'Complaints' },
  manager_record: { bn: 'ম্যানেজার রেকর্ড', en: 'Manager record' },
  other: { bn: 'অন্যান্য', en: 'Other' },
};

export const DISPUTE_STATUS_LABELS: Record<
  PerformanceDisputeStatus,
  { bn: string; en: string; className: string }
> = {
  open: {
    bn: 'পর্যালোচনায়',
    en: 'Open',
    className: 'bg-[#FFF7ED] text-[#C2410C] border-[#F97316]/30',
  },
  reviewed: {
    bn: 'দেখা হয়েছে',
    en: 'Reviewed',
    className: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#93C5FD]/40',
  },
  resolved: {
    bn: 'সমাধান হয়েছে',
    en: 'Resolved',
    className: 'bg-[#EAF4EE] text-[#0B5D3B] border-[#0B5D3B]/30',
  },
  dismissed: {
    bn: 'প্রত্যাখ্যাত',
    en: 'Dismissed',
    className: 'bg-[#F1F5F2] text-[#5B6B62] border-[#E3E9E4]',
  },
};

export function getPerformanceBadgeLabel(
  key: PerformanceBadgeKey,
  lang: AppLanguage
): string {
  const meta = PERFORMANCE_BADGE_META[key] ?? PERFORMANCE_BADGE_META.new_user;
  return lang === 'en' ? meta.en : meta.bn;
}

export function resolveTrustBadgeKey(params: {
  isNewUser: boolean;
  monthsStayed: number;
  depositOnTimePct: number | null;
  completedExitsCount: number;
  outstandingDueExitsCount: number;
  finesCount: number;
  managerReferenceCount: number;
}): PerformanceBadgeKey {
  if (params.isNewUser) return 'new_user';
  const cleanPayments =
    params.depositOnTimePct === null ? false : params.depositOnTimePct >= 80;
  const cleanExits = params.outstandingDueExitsCount === 0;

  // Factual badge rules — never subjective, never shaming
  if (
    params.monthsStayed >= 3 &&
    cleanPayments &&
    cleanExits &&
    params.finesCount === 0
  ) {
    return 'trusted_member';
  }
  if (params.managerReferenceCount > 0 && cleanExits) {
    return 'verified_history';
  }
  if (params.completedExitsCount === 0) {
    return 'active_member';
  }
  return 'record_available';
}

export function makePerformanceShareId(messId: string, applicantUid: string): string {
  return `${messId}_${applicantUid}`.slice(0, 128);
}

/**
 * Computes a strictly factual, non-subjective UserPerformanceMetrics object
 * purely from existing real records (history, settlements, bazar, duties,
 * complaints, manager closed months, food ratings, manager references).
 */
export function computeUserPerformanceReport(params: {
  userId: string;
  userName: string;
  timeline: ReadonlyArray<PersonalTimelineEntry>;
  monthlyPoints: ReadonlyArray<PersonalMonthPoint>;
  analytics: PersonalCrossMessAnalytics;
  bazarEntriesCount: number;
  dutyCompletedCount: number;
  dutyAssignedCount: number;
  complaintsRaisedCount: number;
  complaintsResolvedCount: number;
  managerMonthsClosedOnTime: number;
  managerMonthsTracked: number;
  managerMembersHandledCount: number;
  managerFoodRatingCount: number;
  managerFoodRatingAvg: number | null;
  managerReferenceCount: number;
  nowMs?: number;
}): UserPerformanceMetrics {
  const { timeline, monthlyPoints, analytics } = params;
  const isNewUser =
    timeline.length === 0 &&
    monthlyPoints.length === 0 &&
    params.bazarEntriesCount === 0 &&
    params.dutyAssignedCount === 0;

  // On-time deposit behaviour: months where user had cost or active meals and deposited/paid own bazar
  const trackedCostMonths = monthlyPoints.filter(
    (p) => p.totalPersonalCost > 0 || p.deposits > 0 || p.ownBazar > 0
  );
  const onTimeDepositMonths = trackedCostMonths.filter(
    (p) => p.deposits + p.ownBazar > 0 && p.deposits + p.ownBazar >= Math.round(p.totalPersonalCost * 0.9)
  ).length;
  const totalDepositMonthsTracked = trackedCostMonths.length;
  const depositOnTimePct =
    totalDepositMonthsTracked > 0
      ? Math.round((onTimeDepositMonths / totalDepositMonthsTracked) * 100)
      : null;

  const leftPeriods = timeline.filter((t) => t.status === 'left');
  const settledExitsCount = leftPeriods.filter(
    (t) => t.settlementStatus === 'settled'
  ).length;
  const outstandingDueExits = leftPeriods.filter(
    (t) => t.settlementStatus === 'due' && t.dueAmount > 0
  );
  const outstandingDueExitsCount = outstandingDueExits.length;
  const outstandingDueTotal = outstandingDueExits.reduce(
    (sum, t) => sum + Math.max(0, Math.round(t.dueAmount)),
    0
  );

  const finesCount = monthlyPoints.filter((p) => (p.fines ?? 0) > 0).length;

  const dutyReliabilityPct =
    params.dutyAssignedCount > 0
      ? Math.round((params.dutyCompletedCount / params.dutyAssignedCount) * 100)
      : null;

  const managerPeriods = timeline.filter((t) => t.role === 'manager');
  const hasManagerRecord = managerPeriods.length > 0;
  const monthsManaged = Math.round(
    managerPeriods.reduce((sum, p) => sum + p.monthsStayed, 0) * 10
  ) / 10;

  const badgeKey = resolveTrustBadgeKey({
    isNewUser,
    monthsStayed: analytics.totalMonthsStayed,
    depositOnTimePct,
    completedExitsCount: leftPeriods.length,
    outstandingDueExitsCount,
    finesCount,
    managerReferenceCount: params.managerReferenceCount,
  });

  return {
    userId: params.userId,
    userName: (params.userName || 'ব্যবহারকারী').trim().slice(0, 100),
    isNewUser,
    totalMesses: analytics.totalDistinctMesses,
    totalPeriods: analytics.totalPeriods,
    monthsStayed: analytics.totalMonthsStayed,
    onTimeDepositMonths,
    totalDepositMonthsTracked,
    depositOnTimePct,
    settledExitsCount,
    completedExitsCount: leftPeriods.length,
    outstandingDueExitsCount,
    outstandingDueTotal,
    finesCount,
    bazarEntriesCount: Math.max(0, Math.round(params.bazarEntriesCount)),
    dutyCompletedCount: Math.max(0, Math.round(params.dutyCompletedCount)),
    dutyAssignedCount: Math.max(0, Math.round(params.dutyAssignedCount)),
    dutyReliabilityPct,
    complaintsRaisedCount: Math.max(0, Math.round(params.complaintsRaisedCount)),
    complaintsResolvedCount: Math.max(0, Math.round(params.complaintsResolvedCount)),
    hasManagerRecord,
    monthsManaged,
    membersHandledCount: Math.max(0, Math.round(params.managerMembersHandledCount)),
    monthsClosedOnTime: Math.max(0, Math.round(params.managerMonthsClosedOnTime)),
    monthsTrackedAsManager: Math.max(0, Math.round(params.managerMonthsTracked)),
    managerFeedbackSummary: {
      ratingCount: Math.max(0, Math.round(params.managerFoodRatingCount)),
      avgRating:
        params.managerFoodRatingAvg !== null &&
        Number.isFinite(params.managerFoodRatingAvg)
          ? Math.round(params.managerFoodRatingAvg * 10) / 10
          : null,
    },
    managerReferenceCount: Math.max(0, Math.round(params.managerReferenceCount)),
    badgeKey,
    regeneratedAtMs: params.nowMs ?? Date.now(),
  };
}

export function buildPublicBadgeFromReport(
  report: UserPerformanceMetrics
): PublicPerformanceBadge {
  return {
    userId: report.userId,
    badgeKey: report.badgeKey,
    isNewUser: report.isNewUser,
    managerReferenceCount: report.managerReferenceCount,
    updatedAtMs: report.regeneratedAtMs,
  };
}

/**
 * Computes an aggregate factual Mess Performance Report for seat seekers.
 * Contains zero member-private info, phone numbers, or exact addresses.
 */
export function computeMessPerformanceReport(params: {
  messId: string;
  messName: string;
  area: string;
  foodRatingSum: number;
  foodRatingCount: number;
  closedMonthsCount: number;
  totalMonthsTracked: number;
  managerMonthsCount: number;
  activeMembersCount: number;
  completedExitsCount: number;
  nowMs?: number;
}): MessPerformanceReport {
  const foodRatingAvg =
    params.foodRatingCount > 0
      ? Math.round((params.foodRatingSum / params.foodRatingCount) * 10) / 10
      : null;

  const hisabClarityPct =
    params.totalMonthsTracked > 0
      ? Math.min(
          100,
          Math.round((params.closedMonthsCount / params.totalMonthsTracked) * 100)
        )
      : null;

  let badgeKey: MessPerformanceReport['badgeKey'] = 'new_mess';
  if (params.closedMonthsCount >= 3 && (hisabClarityPct ?? 0) >= 80) {
    badgeKey = 'verified_mess';
  } else if (params.closedMonthsCount >= 1 || params.foodRatingCount >= 3) {
    badgeKey = 'transparent_mess';
  }

  return {
    messId: params.messId,
    messName: (params.messName || 'মেস').trim().slice(0, 100),
    area: (params.area || '').trim().slice(0, 80),
    foodRatingAvg,
    foodRatingCount: Math.max(0, Math.round(params.foodRatingCount)),
    hisabClarityPct,
    closedMonthsCount: Math.max(0, Math.round(params.closedMonthsCount)),
    totalMonthsTracked: Math.max(0, Math.round(params.totalMonthsTracked)),
    managerMonthsCount: Math.max(0, Math.round(params.managerMonthsCount)),
    activeMembersCount: Math.max(0, Math.round(params.activeMembersCount)),
    completedExitsCount: Math.max(0, Math.round(params.completedExitsCount)),
    badgeKey,
    updatedAtMs: params.nowMs ?? Date.now(),
  };
}

export function getMessBadgeLabel(
  badgeKey: MessPerformanceReport['badgeKey'],
  lang: AppLanguage
): string {
  if (badgeKey === 'verified_mess') {
    return lang === 'en' ? 'Transparent & consistent' : 'স্বচ্ছ ও নিয়মিত হিসাব';
  }
  if (badgeKey === 'transparent_mess') {
    return lang === 'en' ? 'Tracked records' : 'হিসাব সংরক্ষিত';
  }
  return lang === 'en' ? 'New mess — no history yet' : 'নতুন মেস — আগের রেকর্ড নেই';
}
