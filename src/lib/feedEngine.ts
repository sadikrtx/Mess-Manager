import type { Timestamp } from 'firebase/firestore';
import type { AppLanguage } from './i18n';
import type {
  ToLetFacility,
  ToLetPost,
  ToLetPreferredType,
  ToLetStatus,
} from './toLetEngine';
import { getTodayDhakaYMD, isValidYMD } from './dateUtils';

export type FeedPostType = 'general' | 'looking' | 'tips' | 'mess_report';
export type FeedPostAudience = 'public' | 'mess_only';
export type FeedReactionType = 'like' | 'love' | 'support' | 'wow' | 'sad';
export type FeedPostStatus = 'active' | 'closed' | 'hidden' | 'removed';
export type FeedTargetType = 'tolet' | 'post';
export type FeedFilterChip = 'all' | 'post' | 'seat' | 'room' | 'looking' | 'tips' | 'report';
export type FeedSortOption = 'nearby' | 'popular' | 'newest' | 'rent_asc';
export type FeedAudience = 'non_member' | 'member' | 'manager' | 'left';
export type FeedAuthorRole = 'user' | 'member' | 'manager' | 'admin';

export type AdminFeedPostKind =
  | 'product_ad'
  | 'mess_report'
  | 'announcement'
  | 'tips'
  | 'featured_mess'
  | 'poll'
  | 'notice'
  | 'offer';

export type AdminFeedTargetAudience = 'all' | 'members' | 'managers' | 'non_members';

export interface FeedSharedPostPreview {
  origType: FeedTargetType;
  origId: string;
  origAuthor: string;
  origTitle: string;
  origBody: string;
  origArea: string;
  origPhoto?: string;
}

export interface FeedMessReportMeta {
  messName?: string;
  messNumber?: string;
  area?: string;
  progressPct?: number;
  perfLabel?: string;
  goodPoints?: string;
  badPoints?: string;
  /** Compact optional JSON/flag metadata keeping reportMeta <= 8 keys for Firestore rules */
  meta?: string;
  /** Direct studio keys (used when publishing non-report admin posts, always <= 8 keys total) */
  kind?: AdminFeedPostKind | 'shared_post';
  linkUrl?: string;
  btnLabel?: string;
  badge?: string;
  messId?: string;
  options?: string[];
  endDate?: string;
  pinned?: boolean;
  scheduleAt?: string;
  aud?: AdminFeedTargetAudience;
  /** Shared post snapshot fields (<= 8 keys total with kind: 'shared_post') */
  origType?: FeedTargetType;
  origId?: string;
  origAuthor?: string;
  origTitle?: string;
  origBody?: string;
  origArea?: string;
  origPhoto?: string;
}

export interface ParsedAdminPostMeta {
  kind: AdminFeedPostKind | 'shared_post' | null;
  pinned: boolean;
  scheduleAt: string | null;
  aud: AdminFeedTargetAudience;
  messId: string | null;
  messName: string;
  messNumber: string;
  area: string;
  progressPct: number;
  perfLabel: string;
  goodPoints: string;
  badPoints: string;
  linkUrl: string;
  btnLabel: string;
  badge: string;
  options: string[];
  endDate: string | null;
  avgMealRate: number | null;
  mealRateTrend: 'up' | 'down' | 'stable' | 'none';
  transparencyPct: number | null;
  overallVerdict: 'good' | 'average' | 'needs_work';
  sharedPreview: FeedSharedPostPreview | null;
}

export const ADMIN_POST_KIND_META: Record<
  AdminFeedPostKind,
  { bn: string; en: string; descBn: string; descEn: string }
> = {
  product_ad: {
    bn: 'প্রোডাক্ট অ্যাড',
    en: 'Product Ad',
    descBn: 'স্পন্সরড পণ্য কার্ড — ক্লিকে সরাসরি পণ্যের পেজে যাবে',
    descEn: 'Sponsored card — clicks directly to product page',
  },
  mess_report: {
    bn: 'মেস রিপোর্ট',
    en: 'Mess Report',
    descBn: 'মেসের অগ্রগতি, মিল রেট ট্রেন্ড, স্বচ্ছতা ও ভালো/খারাপ দিক',
    descEn: 'Mess progress, meal rate trend, transparency & good/bad',
  },
  announcement: {
    bn: 'ঘোষণা',
    en: 'Announcement',
    descBn: 'অফিশিয়াল প্ল্যাটফর্ম ঘোষণা (পিন করা যায়)',
    descEn: 'Official platform announcement (pinnable)',
  },
  featured_mess: {
    bn: 'ফিচার্ড মেস',
    en: 'Featured Mess',
    descBn: 'সেরা স্বচ্ছ মেস হাইলাইট — ট্যাপে মেস প্রোফাইল খোলে',
    descEn: 'Spotlight a top transparent mess — opens Mess Profile',
  },
  poll: {
    bn: 'পোল / মতামত',
    en: 'Poll',
    descBn: 'ব্যবহারকারীদের মতামত নেওয়ার জন্য ২–৪ অপশনের পোল',
    descEn: 'Interactive 2–4 option poll for community feedback',
  },
  notice: {
    bn: 'নোটিশ',
    en: 'Notice',
    descBn: 'গুরুত্বপূর্ণ নিয়ম বা আপডেট নোটিশ',
    descEn: 'Important policy or platform update notice',
  },
  offer: {
    bn: 'অফার / ডিল',
    en: 'Offer',
    descBn: 'বিশেষ অফার কার্ড — ক্লিকে সরাসরি লিংকে যাবে',
    descEn: 'Special offer card with direct link CTA',
  },
  tips: {
    bn: 'টিপস',
    en: 'Tips',
    descBn: 'মেস পরিচালনা ও সাশ্রয়ী থাকার পরামর্শ',
    descEn: 'Practical mess management & living tips',
  },
};

export const FEED_REACTIONS: ReadonlyArray<{
  id: FeedReactionType;
  emoji: string;
  bn: string;
  en: string;
  color: string;
}> = [
  { id: 'like', emoji: '👍', bn: 'লাইক', en: 'Like', color: '#0B5D3B' },
  { id: 'love', emoji: '❤️', bn: 'ভালোবাসা', en: 'Love', color: '#E11D48' },
  { id: 'support', emoji: '🙌', bn: 'সাপোর্ট', en: 'Support', color: '#F97316' },
  { id: 'wow', emoji: '😮', bn: 'বাহ', en: 'Wow', color: '#D97706' },
  { id: 'sad', emoji: '😢', bn: 'দুঃখিত', en: 'Sad', color: '#2563EB' },
];

export const FEED_POPULAR_AREAS: ReadonlyArray<string> = [
  'গাজীপুর চৌরাস্তা',
  'সালনা',
  'ভোগড়া',
  'বোর্ড বাজার',
  'মিরপুর',
  'উত্তরা',
];

export const FEED_CONSTRAINTS = {
  TITLE_MAX: 120,
  BODY_MAX: 1000,
  AREA_MAX: 80,
  COMMENT_MAX: 600,
  REASON_MAX: 400,
  BUDGET_MAX: 500_000,
  FEED_LIMIT: 60,
  COMMENTS_LIMIT: 120,
} as const;

export interface FeedPost {
  id: string;
  type: FeedPostType;
  authorUid: string;
  authorName: string;
  authorPhotoURL?: string | null;
  authorRole: FeedAuthorRole;
  /** Only populated on manager/admin tips or mess_report posts — NEVER on member looking posts */
  authorMessId: string | null;
  authorMessName: string | null;
  area: string;
  title: string;
  body: string;
  photos?: string[];
  audience?: FeedPostAudience;
  shareCount?: number;
  reportMeta?: FeedMessReportMeta | null;
  budgetMin: number | null;
  budgetMax: number | null;
  moveInDate: string | null;
  preferredMemberType: ToLetPreferredType;
  status: FeedPostStatus;
  moderatedReason: string | null;
  moderatedByEmail: string | null;
  createdAt?: Timestamp | null;
  createdAtMs: number;
  updatedAt?: Timestamp | null;
  updatedAtMs: number;
}

export interface FeedComment {
  id: string;
  targetType: FeedTargetType;
  targetId: string;
  postOwnerUid: string;
  parentId: string | null;
  authorUid: string;
  authorName: string;
  authorRole: FeedAuthorRole;
  authorMessName: string | null;
  text: string;
  deleted: boolean;
  hidden: boolean;
  hiddenReason: string | null;
  createdAt?: Timestamp | null;
  createdAtMs: number;
  updatedAt?: Timestamp | null;
  updatedAtMs: number;
}

export interface FeedCommentNode extends FeedComment {
  replies: FeedComment[];
}

export interface SeatAlertPref {
  id: string;
  area: string;
  type: 'all' | 'seat' | 'room';
  maxRent: number | null;
  active: boolean;
  createdAtMs: number;
}

export type UnifiedFeedItem =
  | {
      kind: 'tolet';
      key: string;
      id: string;
      area: string;
      rentValue: number;
      availableDate: string;
      createdAtMs: number;
      preferredMemberType: ToLetPreferredType;
      tolet: ToLetPost;
    }
  | {
      kind: 'post';
      key: string;
      id: string;
      area: string;
      rentValue: number;
      availableDate: string;
      createdAtMs: number;
      preferredMemberType: ToLetPreferredType;
      post: FeedPost;
    };

export interface FeedFilterState {
  chip: FeedFilterChip;
  area: string;
  search: string;
  minRent: number | null;
  maxRent: number | null;
  preferredMemberType: 'all' | ToLetPreferredType;
  sortBy: FeedSortOption;
  selectedArea: string;
}

export const DEFAULT_FEED_FILTER: FeedFilterState = {
  chip: 'all',
  area: 'all',
  search: '',
  minRent: null,
  maxRent: null,
  preferredMemberType: 'all',
  sortBy: 'nearby',
  selectedArea: '',
};

/**
 * Basic bilingual profanity word list (checked as normalized substrings/tokens).
 */
const PROFANITY_TERMS: ReadonlyArray<string> = [
  'fuck',
  'fucking',
  'shit',
  'bitch',
  'bastard',
  'asshole',
  'motherfucker',
  'dick',
  'pussy',
  'slut',
  'whore',
  'চুদ',
  'মাগি',
  'খানকি',
  'মাদারচোদ',
  'বাইঞ্চোদ',
  'বাল',
  'হারামি',
  'কুত্তা',
  'শুওর',
  'গালি',
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function findProfanity(text: string): string | null {
  const normalized = (text || '').toLowerCase();
  if (!normalized.trim()) return null;
  for (const term of PROFANITY_TERMS) {
    // Use word boundaries for ASCII terms so innocent words are not falsely flagged
    if (/^[a-z]+$/.test(term)) {
      const re = new RegExp(`\\b${escapeRegex(term)}\\b`, 'i');
      if (re.test(normalized)) return term;
    } else if (normalized.includes(term)) {
      return term;
    }
  }
  return null;
}

export function containsProfanity(text: string): boolean {
  return findProfanity(text) !== null;
}

export function maskProfanity(text: string): string {
  let out = text || '';
  for (const term of PROFANITY_TERMS) {
    if (/^[a-z]+$/.test(term)) {
      const re = new RegExp(`\\b${escapeRegex(term)}\\b`, 'gi');
      out = out.replace(re, '***');
    } else if (out.includes(term)) {
      out = out.split(term).join('***');
    }
  }
  return out;
}

const BN_DIGIT_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

function normalizeDigits(text: string): string {
  return (text || '').replace(/[০-৯]/g, (ch) => BN_DIGIT_MAP[ch] ?? ch);
}

/**
 * Detects Bangladesh phone numbers in Bangla or English digits so users never
 * leak public contact numbers in feed posts or comments.
 */
export function containsPublicPhoneNumber(text: string): boolean {
  const digitsNormalized = normalizeDigits(text).replace(/[\s\-()]/g, '');
  return /(?:\+?88)?01[3-9]\d{8}/.test(digitsNormalized);
}

export function resolveFeedAudience(params: {
  hasActiveMess: boolean;
  isActiveManager: boolean;
  hasArchivedMess: boolean;
}): FeedAudience {
  if (params.isActiveManager) return 'manager';
  if (params.hasActiveMess) return 'member';
  if (params.hasArchivedMess) return 'left';
  return 'non_member';
}

export function getFeedToLetStatusLabel(
  status: ToLetStatus,
  lang: AppLanguage
): string {
  if (status === 'published') return lang === 'en' ? 'Available' : 'খালি';
  if (status === 'paused') return lang === 'en' ? 'Booked' : 'বুক হয়েছে';
  if (status === 'closed') return lang === 'en' ? 'Filled' : 'ভরে গেছে';
  if (status === 'hidden') return lang === 'en' ? 'Hidden' : 'লুকানো';
  if (status === 'removed') return lang === 'en' ? 'Removed' : 'সরানো হয়েছে';
  return lang === 'en' ? 'Draft' : 'খসড়া';
}

export function getFeedToLetStatusBadgeClass(status: ToLetStatus): string {
  if (status === 'published') {
    return 'bg-[#EAF4EE] text-[#0B5D3B] border-[#0B5D3B]/20 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800';
  }
  if (status === 'paused') {
    return 'bg-[#FFF7ED] text-[#C2410C] border-[#F97316]/30 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800';
  }
  return 'bg-gray-100 text-gray-700 border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700';
}

export function getFeedFacilityShortLabel(
  facility: ToLetFacility,
  lang: AppLanguage
): string {
  switch (facility) {
    case 'wifi':
      return 'WiFi';
    case 'attached_bath':
      return lang === 'en' ? 'Bath' : 'বাথ';
    case 'gas':
      return lang === 'en' ? 'Gas' : 'গ্যাস';
    case 'meal_included':
      return lang === 'en' ? 'Meal' : 'খাবার';
    case 'no_meal':
      return lang === 'en' ? 'No meal' : 'খাবার ছাড়া';
    case 'balcony':
      return lang === 'en' ? 'Balcony' : 'বারান্দা';
    case 'lift':
      return lang === 'en' ? 'Lift' : 'লিফট';
    case 'water_24h':
      return lang === 'en' ? 'Water' : 'পানি';
    default:
      return facility;
  }
}

export function makeFeedItemKey(targetType: FeedTargetType, targetId: string): string {
  return `${targetType}_${targetId}`;
}

export function makeFeedInterestId(
  uid: string,
  targetType: FeedTargetType,
  targetId: string
): string {
  return `${uid}_${targetType}_${targetId}`.slice(0, 128);
}

export const COMMENT_LIKE_TARGET_PREFIX = 'cl_';
export const TOLET_SHARE_TARGET_PREFIX = 'sh_';

export function makeCommentLikeTargetId(commentId: string): string {
  return `${COMMENT_LIKE_TARGET_PREFIX}${commentId}`.slice(0, 128);
}

export function makeToLetShareTargetId(toletId: string): string {
  const nonce = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  return `${TOLET_SHARE_TARGET_PREFIX}${toletId}_${nonce}`.slice(0, 128);
}

export function buildUnifiedFeedItems(
  toLetPosts: ReadonlyArray<ToLetPost>,
  feedPosts: ReadonlyArray<FeedPost>,
  options?: { includeOwnNonPublishedToLetUid?: string | null; nowMs?: number }
): UnifiedFeedItem[] {
  const nowMs = options?.nowMs ?? Date.now();
  const viewerUid = options?.includeOwnNonPublishedToLetUid ?? null;
  const items: UnifiedFeedItem[] = [];

  for (const t of toLetPosts) {
    const isOwn = Boolean(viewerUid && t.ownerUid === viewerUid);
    const isExpired = t.status === 'published' && t.expiresAtMs > 0 && nowMs > t.expiresAtMs;
    if (!isOwn) {
      if (t.status !== 'published' || t.seatsRemaining < 1 || isExpired) continue;
    } else if (t.status === 'removed' || t.status === 'hidden') {
      continue;
    }
    items.push({
      kind: 'tolet',
      key: makeFeedItemKey('tolet', t.id),
      id: t.id,
      area: t.area,
      rentValue: t.monthlyRent,
      availableDate: t.availableFrom,
      createdAtMs: t.publishedAtMs || t.createdAtMs || t.updatedAtMs,
      preferredMemberType: t.preferredMemberType,
      tolet: t,
    });
  }

  for (const p of feedPosts) {
    if (p.status === 'hidden' || p.status === 'removed') continue;
    if (p.status === 'closed' && (!viewerUid || p.authorUid !== viewerUid)) continue;
    items.push({
      kind: 'post',
      key: makeFeedItemKey('post', p.id),
      id: p.id,
      area: p.area,
      rentValue: p.budgetMax ?? p.budgetMin ?? 0,
      availableDate: p.moveInDate ?? '',
      createdAtMs: p.createdAtMs || p.updatedAtMs,
      preferredMemberType: p.preferredMemberType,
      post: p,
    });
  }

  return items;
}

export function areaMatchesQuery(itemArea: string, targetArea: string): boolean {
  const cleanTarget = targetArea.trim().toLowerCase();
  if (!cleanTarget || cleanTarget === 'all') return true;
  const cleanItem = (itemArea || '').trim().toLowerCase();
  if (!cleanItem) return false;
  if (cleanItem.includes(cleanTarget) || cleanTarget.includes(cleanItem)) return true;
  // Support "গাজীপুর চৌরাস্তা" matching "চৌরাস্তা"
  const tokens = cleanTarget.split(/\s+/).filter((t) => t.length >= 3);
  return tokens.some((tok) => cleanItem.includes(tok));
}

export interface FeedEngagementCounts {
  reactions: number;
  comments: number;
  shares: number;
}

export interface FeedItemScoreInfo {
  score: number;
  isPinned: boolean;
  isFeatured: boolean;
  isOfficial: boolean;
  reactions: number;
  comments: number;
  shares: number;
}

export function computeFeedEngagementScore(
  item: UnifiedFeedItem,
  counts?: Partial<FeedEngagementCounts> | null
): FeedItemScoreInfo {
  const reactions = Math.max(0, Math.round(counts?.reactions ?? 0));
  const comments = Math.max(0, Math.round(counts?.comments ?? 0));
  const shares = Math.max(0, Math.round(counts?.shares ?? 0));
  const meta = item.kind === 'post' ? parseAdminPostMeta(item.post) : null;
  const isPinned = Boolean(meta?.pinned);
  const isFeatured = Boolean(meta?.kind === 'featured_mess');
  const isOfficial = Boolean(
    meta?.kind &&
      ['announcement', 'notice', 'mess_report', 'product_ad', 'offer'].includes(meta.kind)
  );
  const score = reactions * 2 + comments * 3 + shares * 3;
  return { score, isPinned, isFeatured, isOfficial, reactions, comments, shares };
}

export function filterAndSortUnifiedFeed(
  items: ReadonlyArray<UnifiedFeedItem>,
  filter: FeedFilterState,
  engagementByKey?: Record<string, Partial<FeedEngagementCounts>>
): UnifiedFeedItem[] {
  const searchClean = filter.search.trim().toLowerCase();
  const areaClean = filter.area.trim();
  const preferredArea = filter.selectedArea.trim();

  const filtered = items.filter((item) => {
    // Chip filter
    if (filter.chip === 'seat') {
      if (item.kind !== 'tolet' || item.tolet.type !== 'seat') return false;
    } else if (filter.chip === 'room') {
      if (item.kind !== 'tolet' || item.tolet.type !== 'room') return false;
    } else if (filter.chip === 'post') {
      if (item.kind !== 'post' || item.post.type !== 'general') return false;
    } else if (filter.chip === 'looking') {
      if (item.kind !== 'post' || item.post.type !== 'looking') return false;
    } else if (filter.chip === 'tips') {
      if (item.kind !== 'post' || item.post.type !== 'tips') return false;
    } else if (filter.chip === 'report') {
      if (item.kind !== 'post' || item.post.type !== 'mess_report') return false;
    }

    // Area filter
    if (areaClean && areaClean !== 'all' && !areaMatchesQuery(item.area, areaClean)) {
      return false;
    }

    // Rent range filter (applies to to-let and looking posts with budget; keeps general/tips/reports out when rent range active)
    const rentRangeActive =
      (filter.minRent !== null && Number.isFinite(filter.minRent)) ||
      (filter.maxRent !== null && Number.isFinite(filter.maxRent));
    if (rentRangeActive) {
      if (item.kind === 'post' && item.post.type !== 'looking') return false;
      if (filter.minRent !== null && Number.isFinite(filter.minRent) && item.rentValue < filter.minRent) {
        return false;
      }
      if (filter.maxRent !== null && Number.isFinite(filter.maxRent) && item.rentValue > filter.maxRent) {
        return false;
      }
    }

    // Student / working preference filter
    if (
      filter.preferredMemberType !== 'all' &&
      item.preferredMemberType !== 'all' &&
      item.preferredMemberType !== filter.preferredMemberType
    ) {
      return false;
    }

    // Text search across area, title, description, messName, authorName
    if (searchClean) {
      const hay =
        item.kind === 'tolet'
          ? `${item.tolet.area} ${item.tolet.messName} ${item.tolet.description}`.toLowerCase()
          : `${item.post.area} ${item.post.title} ${item.post.body} ${item.post.authorName} ${item.post.authorMessName ?? ''}`.toLowerCase();
      if (!hay.includes(searchClean)) return false;
    }

    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    const aPin = a.kind === 'post' && parseAdminPostMeta(a.post).pinned ? 1 : 0;
    const bPin = b.kind === 'post' && parseAdminPostMeta(b.post).pinned ? 1 : 0;
    if (aPin !== bPin) return bPin - aPin;

    if (filter.sortBy === 'popular') {
      const aInfo = computeFeedEngagementScore(a, engagementByKey?.[a.key]);
      const bInfo = computeFeedEngagementScore(b, engagementByKey?.[b.key]);
      if (aInfo.score !== bInfo.score) return bInfo.score - aInfo.score;
      const aBoost = (aInfo.isFeatured ? 2 : 0) + (aInfo.isOfficial ? 1 : 0);
      const bBoost = (bInfo.isFeatured ? 2 : 0) + (bInfo.isOfficial ? 1 : 0);
      if (aBoost !== bBoost) return bBoost - aBoost;
      return b.createdAtMs - a.createdAtMs;
    }
    if (filter.sortBy === 'rent_asc') {
      const aRent = a.rentValue > 0 ? a.rentValue : Number.MAX_SAFE_INTEGER;
      const bRent = b.rentValue > 0 ? b.rentValue : Number.MAX_SAFE_INTEGER;
      return aRent - bRent || b.createdAtMs - a.createdAtMs;
    }
    if (filter.sortBy === 'nearby' && preferredArea) {
      const aMatch = areaMatchesQuery(a.area, preferredArea) ? 1 : 0;
      const bMatch = areaMatchesQuery(b.area, preferredArea) ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
    }
    return b.createdAtMs - a.createdAtMs;
  });
  return sorted;
}

export interface GuestTrendingResult {
  items: UnifiedFeedItem[];
  hiddenCount: number;
  totalCount: number;
}

/**
 * Selects only trending/popular public posts for logged-out guests:
 * pinned, featured, official posts, or items with real engagement (likes/comments/shares).
 * Remaining posts are withheld until sign-in.
 */
export function selectGuestTrendingItems(
  items: ReadonlyArray<UnifiedFeedItem>,
  engagementByKey: Record<string, Partial<FeedEngagementCounts>>,
  options?: { maxCount?: number; minFallback?: number }
): GuestTrendingResult {
  const maxCount = options?.maxCount ?? 12;
  const minFallback = options?.minFallback ?? 6;
  const totalCount = items.length;
  if (totalCount === 0) {
    return { items: [], hiddenCount: 0, totalCount: 0 };
  }

  const scored = items.map((item) => ({
    item,
    info: computeFeedEngagementScore(item, engagementByKey[item.key]),
  }));

  // Rank strictly by pinned -> featured -> real engagement score -> official -> newest
  const ranked = [...scored].sort((a, b) => {
    if (a.info.isPinned !== b.info.isPinned) return a.info.isPinned ? -1 : 1;
    if (a.info.isFeatured !== b.info.isFeatured) return a.info.isFeatured ? -1 : 1;
    if (a.info.score !== b.info.score) return b.info.score - a.info.score;
    if (a.info.isOfficial !== b.info.isOfficial) return a.info.isOfficial ? -1 : 1;
    return b.item.createdAtMs - a.item.createdAtMs;
  });

  // Strict trending pool: pinned, featured, official, or real engagement > 0
  const strictPool = ranked.filter(
    (entry) =>
      entry.info.isPinned ||
      entry.info.isFeatured ||
      entry.info.isOfficial ||
      entry.info.score > 0
  );

  // Never show 100% of a large backlog to logged-out guests
  const softCap =
    totalCount > 10 ? Math.min(maxCount, Math.max(minFallback, Math.floor(totalCount * 0.6))) : maxCount;

  let selected: UnifiedFeedItem[];
  if (strictPool.length >= minFallback || strictPool.length === totalCount) {
    selected = strictPool.slice(0, softCap).map((e) => e.item);
  } else {
    // Small fresh feed safety: pick varied post types so the guest feed isn't empty
    const usedKeys = new Set(strictPool.map((e) => e.item.key));
    const chosen = strictPool.map((e) => e.item);
    const seenBuckets = new Set<string>();
    const remainder = ranked.filter((e) => !usedKeys.has(e.item.key));
    const targetSize = Math.min(
      softCap,
      totalCount > minFallback ? minFallback : totalCount
    );

    // First pass: one per post type for rich variety
    for (const entry of remainder) {
      if (chosen.length >= targetSize) break;
      const bucket =
        entry.item.kind === 'tolet'
          ? `tolet_${entry.item.tolet.type}`
          : entry.item.post.type;
      if (seenBuckets.has(bucket)) continue;
      seenBuckets.add(bucket);
      chosen.push(entry.item);
      usedKeys.add(entry.item.key);
    }

    // Second pass: top remaining newest items
    for (const entry of remainder) {
      if (chosen.length >= targetSize) break;
      if (usedKeys.has(entry.item.key)) continue;
      chosen.push(entry.item);
      usedKeys.add(entry.item.key);
    }
    selected = chosen;
  }

  return {
    items: selected,
    hiddenCount: Math.max(0, totalCount - selected.length),
    totalCount,
  };
}

export type FeedSearchScope = 'all' | 'posts' | 'messes' | 'areas' | 'people';

export interface FeedSearchMessHit {
  messId: string;
  messName: string;
  area: string;
  verified: boolean;
  openSeats: number;
  monthlyRent: number;
  sampleToLet: ToLetPost | null;
}

export interface FeedSearchAreaHit {
  area: string;
  postCount: number;
  openSeats: number;
}

export interface FeedSearchPersonHit {
  uid: string;
  name: string;
  photoURL: string | null;
  role: FeedAuthorRole;
  messName: string | null;
  postCount: number;
}

export interface CategorizedFeedSearchResults {
  posts: UnifiedFeedItem[];
  messes: FeedSearchMessHit[];
  areas: FeedSearchAreaHit[];
  people: FeedSearchPersonHit[];
}

export function buildFeedSearchResults(
  items: ReadonlyArray<UnifiedFeedItem>,
  query: string,
  engagementByKey: Record<string, Partial<FeedEngagementCounts>>,
  sortMode: 'popular' | 'recent' = 'popular'
): CategorizedFeedSearchResults {
  const q = query.trim().toLowerCase();

  const sortItems = (list: ReadonlyArray<UnifiedFeedItem>) =>
    [...list].sort((a, b) => {
      if (sortMode === 'popular') {
        const aScore = computeFeedEngagementScore(a, engagementByKey[a.key]).score;
        const bScore = computeFeedEngagementScore(b, engagementByKey[b.key]).score;
        if (aScore !== bScore) return bScore - aScore;
      }
      return b.createdAtMs - a.createdAtMs;
    });

  // Posts
  const matchingPosts = q
    ? items.filter((item) => {
        const hay =
          item.kind === 'tolet'
            ? `${item.tolet.messName} ${item.tolet.area} ${item.tolet.description}`.toLowerCase()
            : `${item.post.title} ${item.post.body} ${item.post.area} ${item.post.authorName} ${item.post.authorMessName ?? ''}`.toLowerCase();
        return hay.includes(q);
      })
    : items;

  // Messes
  const messMap = new Map<string, FeedSearchMessHit>();
  for (const item of items) {
    if (item.kind === 'tolet') {
      const m = item.tolet;
      if (!m.messId || !m.messName) continue;
      const existing = messMap.get(m.messId);
      if (existing) {
        existing.openSeats += Math.max(0, m.seatsRemaining || 0);
        if (m.verified) existing.verified = true;
        if (m.monthlyRent > 0 && (existing.monthlyRent === 0 || m.monthlyRent < existing.monthlyRent)) {
          existing.monthlyRent = m.monthlyRent;
        }
      } else {
        messMap.set(m.messId, {
          messId: m.messId,
          messName: m.messName,
          area: m.area || '',
          verified: Boolean(m.verified),
          openSeats: Math.max(0, m.seatsRemaining || 0),
          monthlyRent: m.monthlyRent || 0,
          sampleToLet: m,
        });
      }
    } else if (item.post.authorMessId && item.post.authorMessName) {
      if (!messMap.has(item.post.authorMessId)) {
        messMap.set(item.post.authorMessId, {
          messId: item.post.authorMessId,
          messName: item.post.authorMessName,
          area: item.post.area || '',
          verified: item.post.authorRole === 'admin' || item.post.authorRole === 'manager',
          openSeats: 0,
          monthlyRent: 0,
          sampleToLet: null,
        });
      }
    }
  }
  const matchingMesses = Array.from(messMap.values()).filter((m) =>
    !q ? true : `${m.messName} ${m.area}`.toLowerCase().includes(q)
  );
  matchingMesses.sort((a, b) => {
    if (a.verified !== b.verified) return a.verified ? -1 : 1;
    if (a.openSeats !== b.openSeats) return b.openSeats - a.openSeats;
    return a.messName.localeCompare(b.messName);
  });

  // Areas
  const areaMap = new Map<string, FeedSearchAreaHit>();
  for (const item of items) {
    const cleanArea = (item.area || '').trim();
    if (!cleanArea || cleanArea === 'বাংলাদেশ') continue;
    const key = cleanArea.toLowerCase();
    const existing = areaMap.get(key);
    const open = item.kind === 'tolet' ? Math.max(0, item.tolet.seatsRemaining || 0) : 0;
    if (existing) {
      existing.postCount += 1;
      existing.openSeats += open;
    } else {
      areaMap.set(key, { area: cleanArea, postCount: 1, openSeats: open });
    }
  }
  const matchingAreas = Array.from(areaMap.values()).filter((a) =>
    !q ? true : a.area.toLowerCase().includes(q)
  );
  matchingAreas.sort((a, b) => b.openSeats - a.openSeats || b.postCount - a.postCount);

  // People
  const peopleMap = new Map<string, FeedSearchPersonHit>();
  for (const item of items) {
    if (item.kind !== 'post') continue;
    const p = item.post;
    if (!p.authorUid || !p.authorName) continue;
    const existing = peopleMap.get(p.authorUid);
    if (existing) {
      existing.postCount += 1;
      if (!existing.photoURL && p.authorPhotoURL) existing.photoURL = p.authorPhotoURL;
    } else {
      peopleMap.set(p.authorUid, {
        uid: p.authorUid,
        name: p.authorName,
        photoURL: p.authorPhotoURL ?? null,
        role: p.authorRole,
        messName: p.authorMessName ?? null,
        postCount: 1,
      });
    }
  }
  const matchingPeople = Array.from(peopleMap.values()).filter((person) =>
    !q ? true : `${person.name} ${person.messName ?? ''}`.toLowerCase().includes(q)
  );
  matchingPeople.sort((a, b) => b.postCount - a.postCount || a.name.localeCompare(b.name));

  return {
    posts: sortItems(matchingPosts).slice(0, 6),
    messes: matchingMesses.slice(0, 5),
    areas: matchingAreas.slice(0, 6),
    people: matchingPeople.slice(0, 5),
  };
}

export interface FeedSections {
  nearbySeats: UnifiedFeedItem[];
  newestPosts: UnifiedFeedItem[];
  soonAvailable: UnifiedFeedItem[];
}

/**
 * Splits filtered feed items into the three curated home sections without duplicating empty placeholders.
 */
export function partitionFeedSections(
  items: ReadonlyArray<UnifiedFeedItem>,
  selectedArea: string,
  todayYMD: string = getTodayDhakaYMD()
): FeedSections {
  const nearbySeats = selectedArea.trim()
    ? items
        .filter(
          (i) =>
            i.kind === 'tolet' &&
            i.tolet.status === 'published' &&
            areaMatchesQuery(i.area, selectedArea)
        )
        .slice(0, 4)
    : [];

  const soonAvailable = [...items]
    .filter(
      (i) =>
        i.kind === 'tolet' &&
        i.tolet.status === 'published' &&
        isValidYMD(i.availableDate) &&
        i.availableDate >= todayYMD
    )
    .sort((a, b) => a.availableDate.localeCompare(b.availableDate))
    .slice(0, 4);

  const newestPosts = [...items].slice(0, 30);

  return {
    nearbySeats,
    newestPosts,
    soonAvailable,
  };
}

export function buildCommentTree(
  comments: ReadonlyArray<FeedComment>
): FeedCommentNode[] {
  const sorted = [...comments].sort((a, b) => a.createdAtMs - b.createdAtMs);
  const byId = new Map<string, FeedCommentNode>();
  const roots: FeedCommentNode[] = [];

  for (const c of sorted) {
    byId.set(c.id, { ...c, replies: [] });
  }
  for (const c of sorted) {
    const node = byId.get(c.id)!;
    if (c.parentId && byId.has(c.parentId)) {
      byId.get(c.parentId)!.replies.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

export function validateFeedPostInput(
  input: {
    type: FeedPostType;
    area: string;
    title: string;
    body: string;
    budgetMin?: number | null;
    budgetMax?: number | null;
    moveInDate?: string | null;
  },
  lang: AppLanguage = 'bn'
): string | null {
  const t = (bn: string, en: string) => (lang === 'en' ? en : bn);
  const area = input.area.trim();
  const title = input.title.trim();
  const body = input.body.trim();

  if (area.length < 2 || area.length > FEED_CONSTRAINTS.AREA_MAX) {
    return t('সঠিক এলাকার নাম লিখুন।', 'Enter a valid area name.');
  }
  if (title.length < 2 || title.length > FEED_CONSTRAINTS.TITLE_MAX) {
    return t(
      `শিরোনাম ২ থেকে ${FEED_CONSTRAINTS.TITLE_MAX} অক্ষরের মধ্যে রাখুন।`,
      `Title must be between 2 and ${FEED_CONSTRAINTS.TITLE_MAX} characters.`
    );
  }
  if (body.length < 2 || body.length > 1200) {
    return t(
      'বিবরণ ২ থেকে ১২০০ অক্ষরের মধ্যে রাখুন।',
      'Details must be between 2 and 1200 characters.'
    );
  }
  if (containsProfanity(title) || containsProfanity(body)) {
    return t(
      'অনুগ্রহ করে শালীন ভাষা ব্যবহার করুন। আপত্তিকর শব্দ থাকায় পোস্ট করা যায়নি।',
      'Please use respectful language. Offensive words are not allowed.'
    );
  }
  if (containsPublicPhoneNumber(title) || containsPublicPhoneNumber(body)) {
    return t(
      'পোস্টে সরাসরি ফোন নম্বর দেওয়া যাবে না। যোগাযোগের জন্য এনকোয়ারি বাটন ব্যবহার করুন।',
      'Public phone numbers are not allowed in posts. Use enquiry requests to connect.'
    );
  }
  if (input.type === 'looking') {
    if (
      input.budgetMax !== null &&
      input.budgetMax !== undefined &&
      (!Number.isFinite(input.budgetMax) ||
        input.budgetMax < 0 ||
        input.budgetMax > FEED_CONSTRAINTS.BUDGET_MAX)
    ) {
      return t('সঠিক বাজেট লিখুন।', 'Enter a valid budget.');
    }
    if (
      input.moveInDate &&
      input.moveInDate.trim() &&
      !isValidYMD(input.moveInDate.trim())
    ) {
      return t('সঠিক তারিখ দিন।', 'Enter a valid date.');
    }
  }
  return null;
}

export function validateFeedCommentInput(
  text: string,
  lang: AppLanguage = 'bn'
): string | null {
  const t = (bn: string, en: string) => (lang === 'en' ? en : bn);
  const clean = text.trim();
  if (!clean) return t('মন্তব্য লিখুন।', 'Write a comment.');
  if (clean.length > FEED_CONSTRAINTS.COMMENT_MAX) {
    return t(
      `মন্তব্য সর্বোচ্চ ${FEED_CONSTRAINTS.COMMENT_MAX} অক্ষরের মধ্যে রাখুন।`,
      `Comment must be at most ${FEED_CONSTRAINTS.COMMENT_MAX} characters.`
    );
  }
  if (containsProfanity(clean)) {
    return t(
      'অনুগ্রহ করে শালীন ভাষা ব্যবহার করুন। আপত্তিকর শব্দ থাকায় মন্তব্য পাঠানো যায়নি।',
      'Please use respectful language. Offensive words are blocked.'
    );
  }
  if (containsPublicPhoneNumber(clean)) {
    return t(
      'মন্তব্যে সরাসরি ফোন নম্বর দেওয়া যাবে না। এনকোয়ারির মাধ্যমে যোগাযোগ করুন।',
      'Phone numbers cannot be posted in public comments.'
    );
  }
  return null;
}

export function formatFeedRelativeTime(
  ms: number,
  lang: AppLanguage = 'bn'
): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  const en = lang === 'en';
  if (diffSec < 45) return en ? 'Just now' : 'এইমাত্র';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return en ? `${diffMin}m` : `${diffMin} মি.`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return en ? `${diffHr}h` : `${diffHr} ঘ.`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return en ? `${diffDay}d` : `${diffDay} দিন`;
  try {
    return new Date(ms).toLocaleDateString(en ? 'en-GB' : 'bn-BD', {
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return '';
  }
}

export function parseAdminPostMeta(post: FeedPost | null | undefined): ParsedAdminPostMeta {
  const empty: ParsedAdminPostMeta = {
    kind: post?.type === 'mess_report' ? 'mess_report' : null,
    pinned: false,
    scheduleAt: null,
    aud: 'all',
    messId: post?.authorMessId ?? null,
    messName: '',
    messNumber: '',
    area: '',
    progressPct: 0,
    perfLabel: '',
    goodPoints: '',
    badPoints: '',
    linkUrl: '',
    btnLabel: '',
    badge: '',
    options: [],
    endDate: null,
    avgMealRate: null,
    mealRateTrend: 'none',
    transparencyPct: null,
    overallVerdict: 'average',
    sharedPreview: null,
  };
  if (!post?.reportMeta || typeof post.reportMeta !== 'object') return empty;

  const rm = post.reportMeta as Record<string, unknown>;
  let packed: Record<string, unknown> = {};
  if (typeof rm.meta === 'string' && rm.meta.trim().startsWith('{')) {
    try {
      packed = JSON.parse(rm.meta) as Record<string, unknown>;
    } catch {
      packed = {};
    }
  }

  const rawKind = (rm.kind ?? packed.kind) as string | undefined;
  const validKinds: ReadonlyArray<AdminFeedPostKind | 'shared_post'> = [
    'product_ad',
    'mess_report',
    'announcement',
    'tips',
    'featured_mess',
    'poll',
    'notice',
    'offer',
    'shared_post',
  ];
  const kind: AdminFeedPostKind | 'shared_post' | null = validKinds.includes(
    rawKind as AdminFeedPostKind | 'shared_post'
  )
    ? (rawKind as AdminFeedPostKind | 'shared_post')
    : post.type === 'mess_report'
    ? 'mess_report'
    : null;

  const rawAud = (rm.aud ?? packed.aud) as string | undefined;
  const aud: AdminFeedTargetAudience =
    rawAud === 'members' || rawAud === 'managers' || rawAud === 'non_members'
      ? rawAud
      : 'all';

  const progressRaw = typeof rm.progressPct === 'number' ? rm.progressPct : 0;
  const progressPct = Math.max(0, Math.min(100, Math.round(progressRaw)));
  const transparencyRaw =
    typeof packed.transparencyPct === 'number' && Number.isFinite(packed.transparencyPct)
      ? Math.max(0, Math.min(100, Math.round(packed.transparencyPct)))
      : null;
  const mealRateRaw =
    typeof packed.avgMealRate === 'number' && Number.isFinite(packed.avgMealRate)
      ? packed.avgMealRate
      : null;
  const trendRaw = packed.mealRateTrend;
  const mealRateTrend: 'up' | 'down' | 'stable' | 'none' =
    trendRaw === 'up' || trendRaw === 'down' || trendRaw === 'stable' ? trendRaw : 'none';
  const overallVerdict: 'good' | 'average' | 'needs_work' =
    progressPct >= 75 ? 'good' : progressPct >= 50 ? 'average' : 'needs_work';

  const scheduleCandidate = (rm.scheduleAt ?? packed.scheduleAt) as string | undefined;
  const scheduleAt =
    typeof scheduleCandidate === 'string' && isValidYMD(scheduleCandidate)
      ? scheduleCandidate
      : null;

  const opts = Array.isArray(rm.options)
    ? rm.options.filter((x): x is string => typeof x === 'string' && Boolean(x.trim())).slice(0, 4)
    : [];

  const endDateCandidate = (rm.endDate ?? packed.endDate) as string | undefined;
  const endDate =
    typeof endDateCandidate === 'string' && isValidYMD(endDateCandidate)
      ? endDateCandidate
      : null;

  const sharedPreview: FeedSharedPostPreview | null =
    kind === 'shared_post' && typeof rm.origId === 'string' && rm.origId.trim()
      ? {
          origType: rm.origType === 'tolet' ? 'tolet' : 'post',
          origId: rm.origId.trim(),
          origAuthor: typeof rm.origAuthor === 'string' ? rm.origAuthor : '',
          origTitle: typeof rm.origTitle === 'string' ? rm.origTitle : '',
          origBody: typeof rm.origBody === 'string' ? rm.origBody : '',
          origArea: typeof rm.origArea === 'string' ? rm.origArea : '',
          origPhoto:
            typeof rm.origPhoto === 'string' &&
            (rm.origPhoto.startsWith('https://') || rm.origPhoto.startsWith('data:image/'))
              ? rm.origPhoto
              : undefined,
        }
      : null;

  return {
    kind,
    pinned: rm.pinned === true || packed.pinned === true,
    scheduleAt,
    aud,
    messId:
      (typeof rm.messId === 'string' && rm.messId) ||
      (typeof packed.messId === 'string' && packed.messId) ||
      post.authorMessId ||
      null,
    messName: typeof rm.messName === 'string' ? rm.messName : '',
    messNumber: typeof rm.messNumber === 'string' ? rm.messNumber : '',
    area: typeof rm.area === 'string' ? rm.area : post.area || '',
    progressPct,
    perfLabel: typeof rm.perfLabel === 'string' ? rm.perfLabel : '',
    goodPoints: typeof rm.goodPoints === 'string' ? rm.goodPoints : '',
    badPoints: typeof rm.badPoints === 'string' ? rm.badPoints : '',
    linkUrl: typeof rm.linkUrl === 'string' ? rm.linkUrl : '',
    btnLabel: typeof rm.btnLabel === 'string' ? rm.btnLabel : '',
    badge: typeof rm.badge === 'string' ? rm.badge : '',
    options: opts,
    endDate,
    avgMealRate: mealRateRaw,
    mealRateTrend,
    transparencyPct: transparencyRaw,
    overallVerdict,
    sharedPreview,
  };
}

export function isAdminFeedPostVisibleToViewer(
  post: FeedPost,
  viewer: {
    isPlatformAdmin: boolean;
    isActiveManager: boolean;
    isActiveMember: boolean;
  },
  todayYMD: string = getTodayDhakaYMD()
): boolean {
  if (viewer.isPlatformAdmin) return true;
  if (post.status !== 'active') return false;
  const meta = parseAdminPostMeta(post);
  if (meta.scheduleAt && meta.scheduleAt > todayYMD) return false;
  if (meta.aud === 'all') return true;
  if (meta.aud === 'managers') return viewer.isActiveManager;
  if (meta.aud === 'members') return viewer.isActiveMember || viewer.isActiveManager;
  if (meta.aud === 'non_members') return !viewer.isActiveMember && !viewer.isActiveManager;
  return true;
}
