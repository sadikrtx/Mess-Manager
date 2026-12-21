/**
 * Prompt 35: QR Join Pro + Printable Poster + Seat QR — Pure Engine
 * Zero Firebase / React imports so rules and UX logic can be unit-proved directly.
 */

export const DEFAULT_JOIN_APPROVAL_REQUIRED = true;
export const JOIN_REQUEST_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes
export const JOIN_REQUEST_DAILY_MAX = 3;
export const JOIN_REQUEST_NOTE_MAX = 240;
export const JOIN_REJECT_REASON_MAX = 200;
export const JOIN_BLOCK_REASON_MAX = 200;
export const JOIN_SEAT_LABEL_MAX = 80;

export type JoinRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface JoinRequestRecord {
  id: string;
  messId: string;
  userId: string;
  userName: string;
  userPhotoURL?: string | null;
  note: string;
  status: JoinRequestStatus;
  inviteCode?: string | null;
  sourcePostId: string | null;
  sourceSeatLabel: string | null;
  decidedBy: string | null;
  decidedByName: string | null;
  rejectReason: string | null;
  createdAtMs: number;
  updatedAtMs: number;
  decidedAtMs: number;
}

export interface BlockedJoinUserRecord {
  userId: string;
  userName: string;
  reason: string;
  blockedBy: string;
  blockedByName: string;
  createdAtMs: number;
}

export function buildMessInviteUrl(code: string, origin?: string): string {
  const base =
    origin ??
    (typeof window !== 'undefined' && window.location ? window.location.origin : '');
  return `${base}/join/${code.trim().toUpperCase()}`;
}

export function buildSeatQrUrl(postId: string, origin?: string): string {
  const base =
    origin ??
    (typeof window !== 'undefined' && window.location ? window.location.origin : '');
  return `${base}/find-seat/${encodeURIComponent(postId)}?qr=1`;
}

export function buildSeatJoinUrl(
  inviteCode: string,
  postId: string,
  seatLabel?: string | null,
  origin?: string
): string {
  const params = new URLSearchParams();
  params.set('post', postId);
  if (seatLabel && seatLabel.trim()) {
    params.set('seat', seatLabel.trim().slice(0, JOIN_SEAT_LABEL_MAX));
  }
  return `${buildMessInviteUrl(inviteCode, origin)}?${params.toString()}`;
}

/**
 * Computes vacant seats from configured rooms and active member count.
 * Returns `null` when no rooms are configured so the UI never displays a false 0.
 */
export function computeVacantSeatsFromRooms(
  rooms: ReadonlyArray<{ bedCount: number }>,
  activeMemberCount: number
): number | null {
  if (!Array.isArray(rooms) || rooms.length === 0) return null;
  let totalBeds = 0;
  for (const r of rooms) {
    if (typeof r.bedCount === 'number' && Number.isFinite(r.bedCount) && r.bedCount > 0) {
      totalBeds += Math.round(r.bedCount);
    }
  }
  if (totalBeds <= 0) return null;
  const active = Number.isFinite(activeMemberCount) ? Math.max(0, Math.round(activeMemberCount)) : 0;
  return Math.max(0, totalBeds - active);
}

export function formatVacantSeatsLabel(
  vacantSeats: number | null | undefined,
  lang: 'bn' | 'en'
): string | null {
  if (typeof vacantSeats !== 'number' || !Number.isFinite(vacantSeats) || vacantSeats < 0) {
    return null;
  }
  const n = Math.round(vacantSeats);
  if (n === 0) {
    return lang === 'en' ? 'No vacant seats' : 'কোনো সিট খালি নেই';
  }
  return lang === 'en' ? `${n} vacant seat${n > 1 ? 's' : ''}` : `${n}টি সিট খালি`;
}

export interface JoinRequestEligibilityInput {
  isBlocked: boolean;
  hasActiveOtherMess: boolean;
  activeMessName?: string | null;
  existingStatus?: JoinRequestStatus | null;
  dailyCount: number;
  lastRequestAtMs: number;
  nowMs: number;
  lang: 'bn' | 'en';
}

export type JoinEligibilityReason =
  | 'ok'
  | 'active_other_mess'
  | 'blocked'
  | 'pending'
  | 'cooldown'
  | 'daily_limit';

export interface JoinRequestEligibilityResult {
  allowed: boolean;
  reasonCode: JoinEligibilityReason;
  message: string | null;
  retryAfterSec: number;
}

export function evaluateJoinRequestEligibility(
  input: JoinRequestEligibilityInput
): JoinRequestEligibilityResult {
  const {
    isBlocked,
    hasActiveOtherMess,
    activeMessName,
    existingStatus,
    dailyCount,
    lastRequestAtMs,
    nowMs,
    lang,
  } = input;

  if (hasActiveOtherMess) {
    const messLabel = (activeMessName ?? '').trim() || (lang === 'en' ? 'another mess' : 'অন্য মেস');
    return {
      allowed: false,
      reasonCode: 'active_other_mess',
      message:
        lang === 'en'
          ? `You are currently a member of ${messLabel}. Leave your current mess first to join another.`
          : `আপনি এখন ${messLabel}-এর সদস্য। অন্য মেসে যোগ দিতে আগে বর্তমান মেস থেকে বিদায় নিন।`,
      retryAfterSec: 0,
    };
  }

  if (isBlocked) {
    return {
      allowed: false,
      reasonCode: 'blocked',
      message:
        lang === 'en'
          ? 'The manager has blocked join requests from your account for this mess.'
          : 'এই মেসে আপনার অ্যাকাউন্ট থেকে যোগদানের অনুরোধ ম্যানেজার ব্লক করেছেন।',
      retryAfterSec: 0,
    };
  }

  if (existingStatus === 'pending') {
    return {
      allowed: false,
      reasonCode: 'pending',
      message:
        lang === 'en'
          ? 'Request sent, waiting for manager approval.'
          : 'অনুরোধ পাঠানো হয়েছে, ম্যানেজারের অনুমোদনের অপেক্ষায়',
      retryAfterSec: 0,
    };
  }

  if (dailyCount >= JOIN_REQUEST_DAILY_MAX) {
    return {
      allowed: false,
      reasonCode: 'daily_limit',
      message:
        lang === 'en'
          ? `Daily limit reached (${JOIN_REQUEST_DAILY_MAX} requests/day). Please try again tomorrow.`
          : `আজকের অনুরোধের সীমা শেষ (দিনে সর্বোচ্চ ${JOIN_REQUEST_DAILY_MAX} বার)। আগামীকাল আবার চেষ্টা করুন।`,
      retryAfterSec: 0,
    };
  }

  if (lastRequestAtMs > 0 && nowMs - lastRequestAtMs < JOIN_REQUEST_COOLDOWN_MS) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((JOIN_REQUEST_COOLDOWN_MS - (nowMs - lastRequestAtMs)) / 1000)
    );
    const mins = Math.max(1, Math.ceil(retryAfterSec / 60));
    return {
      allowed: false,
      reasonCode: 'cooldown',
      message:
        lang === 'en'
          ? `Please wait about ${mins} minute(s) before sending another request.`
          : `আবার অনুরোধ পাঠাতে অনুগ্রহ করে প্রায় ${mins} মিনিট অপেক্ষা করুন।`,
      retryAfterSec,
    };
  }

  return {
    allowed: true,
    reasonCode: 'ok',
    message: null,
    retryAfterSec: 0,
  };
}

export function computeNextJoinLimitState(params: {
  existingYmd: string | null;
  existingCount: number;
  todayYmd: string;
}): { ymd: string; count: number } {
  if (params.existingYmd === params.todayYmd && params.existingCount > 0) {
    return {
      ymd: params.todayYmd,
      count: Math.min(JOIN_REQUEST_DAILY_MAX, params.existingCount + 1),
    };
  }
  return {
    ymd: params.todayYmd,
    count: 1,
  };
}

export function getJoinRequestStatusLabel(
  status: JoinRequestStatus,
  lang: 'bn' | 'en'
): string {
  switch (status) {
    case 'pending':
      return lang === 'en' ? 'Pending approval' : 'অনুমোদনের অপেক্ষায়';
    case 'approved':
      return lang === 'en' ? 'Approved' : 'অনুমোদিত';
    case 'rejected':
      return lang === 'en' ? 'Rejected' : 'প্রত্যাখ্যাত';
    case 'cancelled':
      return lang === 'en' ? 'Cancelled' : 'বাতিল';
  }
}

export function sanitizePosterPhone(raw: string): string {
  return raw.replace(/[^\d+\s-]/g, '').trim().slice(0, 24);
}
