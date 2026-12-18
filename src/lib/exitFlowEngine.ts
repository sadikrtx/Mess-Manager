import type { Timestamp } from 'firebase/firestore';
import type { AppLanguage } from './i18n';
import { formatTaka } from './bazarEngine';
import type { MessMember } from './messService';

export const DEFAULT_EXIT_AUTO_CONFIRM_DAYS = 3;
export const EXIT_AUTO_CONFIRM_DAY_OPTIONS = [1, 2, 3, 5, 7] as const;

export type ExitRequestStatus =
  | 'pending'
  | 'returned'
  | 'confirmed'
  | 'auto_confirmed'
  | 'cancelled';

export type ExitPaymentStatus = 'settled' | 'due';

export interface ExitRequestRecord {
  id: string;
  messId: string;
  memberId: string;
  memberUid: string;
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
  dueAmount: number;
  paymentStatus: ExitPaymentStatus;
  previousRoomId: string | null;
  previousRoomName: string | null;
  previousBed: string;
  estimatedSeatRent: number | null;
  status: ExitRequestStatus;
  autoConfirmDays: number;
  autoConfirmAt?: Timestamp | null;
  autoConfirmAtMs: number;
  managerNote: string | null;
  settlementId: string | null;
  requestedBy: string;
  requestedAt?: Timestamp | null;
  requestedAtMs: number;
  decidedBy: string | null;
  decidedByName: string | null;
  decidedAt?: Timestamp | null;
  decidedAtMs: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export function normalizeExitAutoConfirmDays(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const rounded = Math.round(raw);
    if (rounded >= 1 && rounded <= 14) return rounded;
  }
  return DEFAULT_EXIT_AUTO_CONFIRM_DAYS;
}

export function computeExitPaymentSummary(finalNetAmount: number): {
  dueAmount: number;
  paymentStatus: ExitPaymentStatus;
} {
  const safe = Number.isFinite(finalNetAmount) ? Math.round(finalNetAmount) : 0;
  if (safe < 0) {
    return { dueAmount: Math.abs(safe), paymentStatus: 'due' };
  }
  return { dueAmount: 0, paymentStatus: 'settled' };
}

export function buildAutoConfirmAtMs(
  baseMs: number,
  autoConfirmDays: number
): number {
  const safeDays = normalizeExitAutoConfirmDays(autoConfirmDays);
  return baseMs + safeDays * 24 * 60 * 60 * 1000;
}

export function isExitRequestDueForAutoConfirm(
  req: Pick<ExitRequestRecord, 'status' | 'autoConfirmAtMs'>,
  nowMs: number = Date.now()
): boolean {
  return req.status === 'pending' && req.autoConfirmAtMs > 0 && nowMs >= req.autoConfirmAtMs;
}

export function getRemainingAutoConfirmLabel(
  autoConfirmAtMs: number,
  lang: AppLanguage,
  nowMs: number = Date.now()
): string {
  const diff = Math.max(0, autoConfirmAtMs - nowMs);
  if (diff === 0) {
    return lang === 'en' ? 'Auto-confirming now' : 'এখনই স্বয়ংক্রিয়ভাবে নিশ্চিত হচ্ছে';
  }
  const totalMinutes = Math.ceil(diff / (60 * 1000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;

  if (days >= 1) {
    return lang === 'en'
      ? `Auto-confirms in ${days}d ${hours}h`
      : `${days} দিন ${hours} ঘণ্টা পর স্বয়ংক্রিয়ভাবে নিশ্চিত হবে`;
  }
  if (hours >= 1) {
    return lang === 'en'
      ? `Auto-confirms in ${hours}h ${mins}m`
      : `${hours} ঘণ্টা ${mins} মিনিট পর স্বয়ংক্রিয়ভাবে নিশ্চিত হবে`;
  }
  return lang === 'en'
    ? `Auto-confirms in ${mins}m`
    : `${mins} মিনিট পর স্বয়ংক্রিয়ভাবে নিশ্চিত হবে`;
}

export function formatDueStatusBadgeText(
  finalNetAmount: number,
  lang: AppLanguage
): { text: string; isDue: boolean } {
  const { dueAmount, paymentStatus } = computeExitPaymentSummary(finalNetAmount);
  if (paymentStatus === 'due' && dueAmount > 0) {
    return {
      text:
        lang === 'en'
          ? `Due ${formatTaka(dueAmount)}`
          : `বাকি আছে ${formatTaka(dueAmount)}`,
      isDue: true,
    };
  }
  return {
    text: lang === 'en' ? 'Settled' : 'পরিশোধিত',
    isDue: false,
  };
}

export interface ExitEligibility {
  allowed: boolean;
  reasonCode: 'ok' | 'already_left' | 'manager_handover_required' | 'closes_mess';
  closesMess: boolean;
  messageBn: string;
  messageEn: string;
}

/**
 * Checks whether the signed-in member may start a self-exit right now:
 * - Already left -> blocked
 * - Manager with other active members -> blocked until handover (Prompt 33)
 * - Last active member (even if manager) -> allowed, marks mess closed (বন্ধ) without deleting data
 */
export function evaluateMemberExitEligibility(params: {
  member: Pick<MessMember, 'role' | 'status'> | null;
  activeMembersCount: number;
}): ExitEligibility {
  if (!params.member) {
    return {
      allowed: false,
      reasonCode: 'already_left',
      closesMess: false,
      messageBn: 'সদস্যপদ পাওয়া যায়নি।',
      messageEn: 'Membership record not found.',
    };
  }
  if (params.member.status === 'left') {
    return {
      allowed: false,
      reasonCode: 'already_left',
      closesMess: false,
      messageBn: 'আপনি ইতিমধ্যেই এই মেস থেকে বিদায় নিয়েছেন।',
      messageEn: 'You have already left this mess.',
    };
  }
  if (params.activeMembersCount <= 1) {
    return {
      allowed: true,
      reasonCode: 'closes_mess',
      closesMess: true,
      messageBn:
        'আপনি এই মেসের শেষ সক্রিয় সদস্য। আপনি বিদায় নিলে মেসটি "বন্ধ" অবস্থায় সংরক্ষিত থাকবে—কোনো তথ্য মুছে যাবে না।',
      messageEn:
        'You are the last active member. Leaving will mark this mess as Closed (archived) with all data preserved.',
    };
  }
  if (params.member.role === 'manager') {
    return {
      allowed: false,
      reasonCode: 'manager_handover_required',
      closesMess: false,
      messageBn:
        'মেস ছাড়ার আগে অন্য একজন সদস্যকে ম্যানেজারের দায়িত্ব হস্তান্তর করুন।',
      messageEn:
        'Hand over the manager role to another active member before leaving this mess.',
    };
  }
  return {
    allowed: true,
    reasonCode: 'ok',
    closesMess: false,
    messageBn: '',
    messageEn: '',
  };
}

export function getExitRequestStatusLabel(
  status: ExitRequestStatus,
  lang: AppLanguage
): string {
  if (lang === 'en') {
    switch (status) {
      case 'pending':
        return 'Pending manager review';
      case 'returned':
        return 'Sent back';
      case 'confirmed':
        return 'Confirmed';
      case 'auto_confirmed':
        return 'Auto-confirmed';
      case 'cancelled':
        return 'Cancelled';
    }
  }
  switch (status) {
    case 'pending':
      return 'ম্যানেজারের অনুমোদনের অপেক্ষায়';
    case 'returned':
      return 'সংশোধনের জন্য ফেরত পাঠানো হয়েছে';
    case 'confirmed':
      return 'নিশ্চিত হয়েছে';
    case 'auto_confirmed':
      return 'স্বয়ংক্রিয়ভাবে নিশ্চিত হয়েছে';
    case 'cancelled':
      return 'বাতিল হয়েছে';
  }
}
