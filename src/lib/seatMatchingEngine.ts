import { getTodayDhakaYMD, isValidYMD } from './dateUtils';
import { areaMatchesQuery, type FeedPost } from './feedEngine';
import type { AppLanguage } from './i18n';
import {
  TOLET_FACILITY_IDS,
  type ToLetFacility,
  type ToLetPost,
  type ToLetPreferredType,
  type ToLetType,
} from './toLetEngine';

export type SeatMatchPrefType = 'all' | ToLetType;

export interface SeatMatchPref {
  areas: string[];
  budgetMax: number | null;
  type: SeatMatchPrefType;
  preferredMemberType: ToLetPreferredType;
  moveInDate: string | null;
  facilities: ToLetFacility[];
  active: boolean;
  optedOut: boolean;
  quietHoursEnabled: boolean;
  quietStartHour: number;
  quietEndHour: number;
  dailyCap: number;
  updatedAtMs: number;
}

export interface SeatMatchPrefInput {
  areas: string[];
  budgetMax: number | null;
  type: SeatMatchPrefType;
  preferredMemberType: ToLetPreferredType;
  moveInDate: string | null;
  facilities: ToLetFacility[];
  active: boolean;
  optedOut: boolean;
  quietHoursEnabled: boolean;
  quietStartHour: number;
  quietEndHour: number;
  dailyCap: number;
}

export interface SeatMatchState {
  dailyYmd: string;
  dailyCount: number;
  alertedKeys: Record<string, number>;
}

export type MatchReasonKey =
  | 'area'
  | 'budget'
  | 'type'
  | 'member_type'
  | 'move_in'
  | 'facilities';

export interface MatchReason {
  key: MatchReasonKey;
  bn: string;
  en: string;
}

export interface SeatMatchResult {
  post: ToLetPost;
  score: number;
  reasons: MatchReason[];
  renewalEpoch: number;
  alertKey: string;
}

export const SEAT_MATCH_CONSTRAINTS = {
  MAX_AREAS: 8,
  AREA_MIN: 2,
  AREA_MAX: 80,
  MAX_BUDGET: 500_000,
  MIN_DAILY_CAP: 1,
  MAX_DAILY_CAP: 10,
  DEFAULT_DAILY_CAP: 3,
  DEFAULT_QUIET_START: 22,
  DEFAULT_QUIET_END: 7,
  MAX_ALERTED_KEYS: 100,
} as const;

export const DEFAULT_SEAT_MATCH_PREF: SeatMatchPrefInput = {
  areas: [],
  budgetMax: null,
  type: 'all',
  preferredMemberType: 'all',
  moveInDate: null,
  facilities: [],
  active: true,
  optedOut: false,
  quietHoursEnabled: true,
  quietStartHour: SEAT_MATCH_CONSTRAINTS.DEFAULT_QUIET_START,
  quietEndHour: SEAT_MATCH_CONSTRAINTS.DEFAULT_QUIET_END,
  dailyCap: SEAT_MATCH_CONSTRAINTS.DEFAULT_DAILY_CAP,
};

export function createEmptySeatMatchState(
  todayYMD: string = getTodayDhakaYMD()
): SeatMatchState {
  return {
    dailyYmd: todayYMD,
    dailyCount: 0,
    alertedKeys: {},
  };
}

export function sanitizeAreas(areas: ReadonlyArray<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of areas) {
    const clean = (raw || '').trim().slice(0, SEAT_MATCH_CONSTRAINTS.AREA_MAX);
    if (clean.length < SEAT_MATCH_CONSTRAINTS.AREA_MIN) continue;
    const norm = clean.toLowerCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push(clean);
    if (out.length >= SEAT_MATCH_CONSTRAINTS.MAX_AREAS) break;
  }
  return out;
}

export function sanitizeFacilities(
  facilities: ReadonlyArray<string>
): ToLetFacility[] {
  const seen = new Set<ToLetFacility>();
  const out: ToLetFacility[] = [];
  for (const f of facilities) {
    if (TOLET_FACILITY_IDS.has(f as ToLetFacility) && !seen.has(f as ToLetFacility)) {
      seen.add(f as ToLetFacility);
      out.push(f as ToLetFacility);
    }
  }
  return out;
}

export function validateSeatMatchPrefInput(
  input: SeatMatchPrefInput,
  lang: AppLanguage = 'bn'
): string | null {
  const bn = lang !== 'en';
  const cleanAreas = sanitizeAreas(input.areas);
  if (cleanAreas.length === 0) {
    return bn
      ? 'অন্তত একটি পছন্দের এলাকা নির্বাচন করুন।'
      : 'Select at least one preferred area.';
  }
  if (input.budgetMax !== null) {
    if (
      !Number.isFinite(input.budgetMax) ||
      input.budgetMax < 1 ||
      input.budgetMax > SEAT_MATCH_CONSTRAINTS.MAX_BUDGET
    ) {
      return bn
        ? 'সর্বোচ্চ বাজেট 1 থেকে 500,000 টাকার মধ্যে দিন।'
        : 'Max budget must be between 1 and 500,000.';
    }
  }
  if (input.moveInDate && input.moveInDate.trim() && !isValidYMD(input.moveInDate.trim())) {
    return bn ? 'সঠিক ওঠার তারিখ দিন।' : 'Enter a valid move-in date.';
  }
  if (
    !Number.isInteger(input.dailyCap) ||
    input.dailyCap < SEAT_MATCH_CONSTRAINTS.MIN_DAILY_CAP ||
    input.dailyCap > SEAT_MATCH_CONSTRAINTS.MAX_DAILY_CAP
  ) {
    return bn
      ? 'দৈনিক অ্যালার্ট সীমা 1 থেকে 10 এর মধ্যে রাখুন।'
      : 'Daily alert cap must be between 1 and 10.';
  }
  if (
    !Number.isInteger(input.quietStartHour) ||
    input.quietStartHour < 0 ||
    input.quietStartHour > 23 ||
    !Number.isInteger(input.quietEndHour) ||
    input.quietEndHour < 0 ||
    input.quietEndHour > 23
  ) {
    return bn
      ? 'নিরব সময়ের ঘণ্টা 0 থেকে 23 এর মধ্যে হতে হবে।'
      : 'Quiet hours must be between 0 and 23.';
  }
  return null;
}

/**
 * Current hour (0..23) in Asia/Dhaka timezone.
 */
export function getDhakaHour(date: Date = new Date()): number {
  try {
    const str = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      hour12: false,
    }).format(date);
    const num = Number(str);
    if (Number.isFinite(num)) return num === 24 ? 0 : num;
  } catch {
    // Fallback to UTC+6 offset
  }
  return (date.getUTCHours() + 6) % 24;
}

export function isWithinQuietHours(
  pref: Pick<SeatMatchPref, 'quietHoursEnabled' | 'quietStartHour' | 'quietEndHour'>,
  date: Date = new Date()
): boolean {
  if (!pref.quietHoursEnabled) return false;
  const start = pref.quietStartHour;
  const end = pref.quietEndHour;
  if (start === end) return false;
  const hour = getDhakaHour(date);
  // Overnight window (e.g. 22 -> 07)
  if (start > end) {
    return hour >= start || hour < end;
  }
  // Same-day window (e.g. 13 -> 15)
  return hour >= start && hour < end;
}

/**
 * Strictly excludes draft, paused, closed, filled, hidden, removed, or expired posts.
 */
export function isPostMatchEligible(
  post: ToLetPost,
  nowMs: number = Date.now()
): boolean {
  if (post.status !== 'published') return false;
  if (!Number.isFinite(post.seatsRemaining) || post.seatsRemaining < 1) return false;
  if (post.expiresAtMs > 0 && nowMs > post.expiresAtMs) return false;
  if (!post.area || !post.area.trim()) return false;
  return true;
}

function getPostLastRenewedMs(post: ToLetPost): number {
  const r = post.lastRenewedAt;
  if (r && typeof r.toMillis === 'function') return r.toMillis();
  return 0;
}

export function getPostRenewalEpoch(post: ToLetPost): number {
  const ts = getPostLastRenewedMs(post) || post.publishedAtMs || post.createdAtMs || 0;
  return ts > 0 ? Math.floor(ts / 60_000) : 0;
}

const FACILITY_SHORT_BN: Record<ToLetFacility, string> = {
  wifi: 'WiFi',
  meal_included: 'খাবারসহ',
  no_meal: 'খাবার ছাড়া',
  attached_bath: 'অ্যাটাচ বাথ',
  balcony: 'বারান্দা',
  lift: 'লিফট',
  gas: 'গ্যাস',
  water_24h: 'পানি',
};

const FACILITY_SHORT_EN: Record<ToLetFacility, string> = {
  wifi: 'WiFi',
  meal_included: 'Meals',
  no_meal: 'No meal',
  attached_bath: 'Bath',
  balcony: 'Balcony',
  lift: 'Lift',
  gas: 'Gas',
  water_24h: 'Water',
};

/**
 * Evaluates whether a single To-Let post genuinely matches a seeker's preference.
 * Returns null if not eligible, paused, opted out, own post, or fails any constraint.
 */
export function evaluatePostMatch(
  post: ToLetPost,
  pref: SeatMatchPref | null | undefined,
  options?: { viewerUid?: string | null; nowMs?: number }
): SeatMatchResult | null {
  if (!pref || !pref.active || pref.optedOut) return null;
  const cleanAreas = sanitizeAreas(pref.areas);
  if (cleanAreas.length === 0) return null;

  const nowMs = options?.nowMs ?? Date.now();
  if (!isPostMatchEligible(post, nowMs)) return null;
  if (options?.viewerUid && post.ownerUid === options.viewerUid) return null;

  const reasons: MatchReason[] = [];
  let score = 0;

  // 1. Area (required)
  const matchedArea = cleanAreas.find((a) => areaMatchesQuery(post.area, a));
  if (!matchedArea) return null;
  reasons.push({
    key: 'area',
    bn: 'এলাকা মিলেছে',
    en: 'Area matched',
  });
  score += 40;

  // 2. Seat / room type
  if (pref.type !== 'all') {
    if (post.type !== pref.type) return null;
    reasons.push({
      key: 'type',
      bn: post.type === 'room' ? 'রুম ধরন মিলেছে' : 'সিট ধরন মিলেছে',
      en: post.type === 'room' ? 'Room type matched' : 'Seat type matched',
    });
    score += 15;
  }

  // 3. Budget max
  if (pref.budgetMax !== null && pref.budgetMax > 0) {
    if (!Number.isFinite(post.monthlyRent) || post.monthlyRent > pref.budgetMax) {
      return null;
    }
    reasons.push({
      key: 'budget',
      bn: 'বাজেটের মধ্যে',
      en: 'Within budget',
    });
    score += 20;
    // Slight bonus for extra savings
    const savingsRatio = (pref.budgetMax - post.monthlyRent) / pref.budgetMax;
    if (savingsRatio > 0) {
      score += Math.min(8, Math.round(savingsRatio * 10));
    }
  }

  // 4. Student / working preference
  if (pref.preferredMemberType !== 'all') {
    if (
      post.preferredMemberType !== 'all' &&
      post.preferredMemberType !== pref.preferredMemberType
    ) {
      return null;
    }
    reasons.push({
      key: 'member_type',
      bn:
        pref.preferredMemberType === 'student'
          ? 'ছাত্র উপযোগী'
          : 'চাকরিজীবী উপযোগী',
      en:
        pref.preferredMemberType === 'student'
          ? 'Student friendly'
          : 'Jobholder friendly',
    });
    score += 10;
  }

  // 5. Move-in date (post available on or before seeker move-in date)
  if (pref.moveInDate && isValidYMD(pref.moveInDate)) {
    if (post.availableFrom && isValidYMD(post.availableFrom)) {
      if (post.availableFrom > pref.moveInDate) return null;
      reasons.push({
        key: 'move_in',
        bn: 'ওঠার তারিখ মিলেছে',
        en: 'Move-in date fits',
      });
      score += 10;
    }
  }

  // 6. Required facilities
  const neededFacilities = sanitizeFacilities(pref.facilities);
  if (neededFacilities.length > 0) {
    const postFacSet = new Set(post.facilities);
    const allPresent = neededFacilities.every((f) => postFacSet.has(f));
    if (!allPresent) return null;
    const shortBn = neededFacilities
      .slice(0, 2)
      .map((f) => FACILITY_SHORT_BN[f])
      .join(', ');
    const shortEn = neededFacilities
      .slice(0, 2)
      .map((f) => FACILITY_SHORT_EN[f])
      .join(', ');
    const suffix = neededFacilities.length > 2 ? `+${neededFacilities.length - 2}` : '';
    reasons.push({
      key: 'facilities',
      bn: `সুবিধা মিলেছে (${shortBn}${suffix})`,
      en: `Facilities (${shortEn}${suffix})`,
    });
    score += Math.min(15, neededFacilities.length * 4);
  }

  const renewalEpoch = getPostRenewalEpoch(post);
  return {
    post,
    score,
    reasons,
    renewalEpoch,
    alertKey: `${post.id}_${renewalEpoch}`,
  };
}

export function getMatchedPostsForPref(
  posts: ReadonlyArray<ToLetPost>,
  pref: SeatMatchPref | null | undefined,
  options?: { viewerUid?: string | null; nowMs?: number }
): SeatMatchResult[] {
  if (!pref || !pref.active || pref.optedOut) return [];
  const results: SeatMatchResult[] = [];
  for (const post of posts) {
    const match = evaluatePostMatch(post, pref, options);
    if (match) results.push(match);
  }
  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aTime = getPostLastRenewedMs(a.post) || a.post.publishedAtMs || a.post.createdAtMs;
    const bTime = getPostLastRenewedMs(b.post) || b.post.publishedAtMs || b.post.createdAtMs;
    return bTime - aTime;
  });
  return results;
}

export type AlertEligibilityBlock =
  | 'paused'
  | 'opted_out'
  | 'already_alerted'
  | 'quiet_hours'
  | 'daily_cap';

export function canSendMatchAlertNow(
  pref: SeatMatchPref,
  state: SeatMatchState,
  alertKey: string,
  todayYMD: string = getTodayDhakaYMD(),
  nowDate: Date = new Date()
): { ok: true } | { ok: false; reason: AlertEligibilityBlock } {
  if (pref.optedOut) return { ok: false, reason: 'opted_out' };
  if (!pref.active) return { ok: false, reason: 'paused' };
  if (state.alertedKeys[alertKey]) return { ok: false, reason: 'already_alerted' };
  const usedToday = state.dailyYmd === todayYMD ? state.dailyCount : 0;
  if (usedToday >= pref.dailyCap) return { ok: false, reason: 'daily_cap' };
  if (isWithinQuietHours(pref, nowDate)) return { ok: false, reason: 'quiet_hours' };
  return { ok: true };
}

export function trimAlertedKeys(
  alertedKeys: Record<string, number>,
  maxEntries: number = SEAT_MATCH_CONSTRAINTS.MAX_ALERTED_KEYS
): Record<string, number> {
  const entries = Object.entries(alertedKeys).filter(
    ([, v]) => typeof v === 'number' && Number.isFinite(v)
  );
  if (entries.length <= maxEntries) return alertedKeys;
  entries.sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(entries.slice(0, maxEntries));
}

export function buildMatchAlertBody(
  match: SeatMatchResult,
  lang: AppLanguage = 'bn'
): string {
  const bn = lang !== 'en';
  const typeLabel =
    match.post.type === 'room'
      ? bn
        ? 'রুম খালি'
        : 'Room available'
      : bn
        ? 'সিট খালি'
        : 'Seat available';
  const reasonsText = match.reasons
    .slice(0, 3)
    .map((r) => (bn ? r.bn : r.en))
    .join(', ');
  return `${match.post.area} · ${typeLabel} · ৳${match.post.monthlyRent.toLocaleString('en-US')} — ${reasonsText}`.slice(
    0,
    380
  );
}

/**
 * Returns active 'looking' feed posts matching the manager's mess or active post areas.
 * Never returns fake suggestions, hidden/removed/closed posts, or the manager's own posts.
 */
export function getSuggestedLookingPostsForManager(
  feedPosts: ReadonlyArray<FeedPost>,
  managerAreas: ReadonlyArray<string>,
  options?: { managerUid?: string | null; limit?: number }
): FeedPost[] {
  const cleanAreas = sanitizeAreas(managerAreas);
  if (cleanAreas.length === 0) return [];
  const cap = options?.limit ?? 8;
  return feedPosts
    .filter((p) => {
      if (p.type !== 'looking') return false;
      if (p.status !== 'active') return false;
      if (options?.managerUid && p.authorUid === options.managerUid) return false;
      return cleanAreas.some((a) => areaMatchesQuery(p.area, a));
    })
    .sort((a, b) => (b.createdAtMs || b.updatedAtMs) - (a.createdAtMs || a.updatedAtMs))
    .slice(0, cap);
}

export function getFriendlyMatchError(err: unknown, lang: AppLanguage = 'bn'): string {
  const bn = lang !== 'en';
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (code === 'permission-denied' || code === 'PERMISSION_DENIED') {
    return bn
      ? 'অনুমতির কারণে এই কাজটি সম্পন্ন করা যায়নি। পুনরায় লগইন করে চেষ্টা করুন।'
      : 'Permission denied. Please sign in again and retry.';
  }
  if (code === 'timeout' || code === 'deadline-exceeded' || msg.includes('timed out')) {
    return bn
      ? 'সংরক্ষণে বেশি সময় লাগছে। নেটওয়ার্ক সংযোগ দেখে আবার চেষ্টা করুন।'
      : 'Saving took too long. Please check your connection and try again.';
  }
  if (code === 'unavailable' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return bn
      ? 'ইন্টারনেট সংযোগ নেই। সংযোগ ফিরে এলে আবার চেষ্টা করুন।'
      : 'You appear to be offline. Please try again when connected.';
  }
  if (msg.includes('INTERNAL ASSERTION FAILED')) {
    return bn
      ? 'ডাটা সিঙ্ক সাময়িকভাবে আটকে গেছে। পেজটি রিলোড করে আবার চেষ্টা করুন।'
      : 'Data sync paused temporarily. Please reload the page and try again.';
  }
  return bn
    ? 'ম্যাচিং পছন্দ সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।'
    : 'Could not save matching preferences. Please try again.';
}
