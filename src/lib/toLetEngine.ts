import type { Timestamp } from 'firebase/firestore';
import type { ToLetDraftRecord } from './exitSettlementEngine';
import type { AppLanguage } from './i18n';
import { getTodayDhakaYMD, isValidYMD } from './dateUtils';

export type ToLetType = 'seat' | 'room';

export type ToLetFacility =
  | 'wifi'
  | 'meal_included'
  | 'no_meal'
  | 'attached_bath'
  | 'balcony'
  | 'lift'
  | 'gas'
  | 'water_24h';

export type ToLetPreferredType = 'working' | 'student' | 'all';

export type ToLetStatus =
  | 'draft'
  | 'published'
  | 'paused'
  | 'closed'
  | 'hidden'
  | 'removed';

export type ToLetEnquiryStatus = 'pending' | 'accepted' | 'declined' | 'withdrawn';
export type ToLetEnquiryTargetType = 'tolet' | 'looking';
export type ToLetEnquiryPostType = ToLetType | 'looking';
export type ToLetJoinOfferStatus = 'none' | 'offered' | 'requested' | 'joined';
export type ToLetReportTargetType =
  | 'post'
  | 'enquiry'
  | 'looking'
  | 'tips'
  | 'comment'
  | 'user'
  | 'mess';
export type ToLetReportStatus = 'open' | 'reviewed' | 'dismissed';
export type ToLetSortOption = 'newest' | 'rent_asc' | 'rent_desc' | 'available_soon';

export const TOLET_EXPIRY_DAYS = 30;
export const TOLET_DAILY_ENQUIRY_MAX = 5;
export const TOLET_MAX_PHOTOS = 4;
export const TOLET_MAX_PHOTO_CHARS = 95_000;
export const TOLET_EDIT_WINDOW_MS = 15 * 60 * 1000;

export const GAZIPUR_AREAS: ReadonlyArray<string> = [
  'চৌরাস্তা',
  'সালনা',
  'বোর্ড বাজার',
  'মাওনা',
  'রাজেন্দ্রপুর',
  'ভোগড়া',
];

export const OTHER_AREAS: ReadonlyArray<string> = [
  'মিরপুর',
  'উত্তরা',
  'ধানমন্ডি',
  'মোহাম্মদপুর',
  'বাড্ডা',
  'বনশ্রী',
  'ফার্মগেট',
  'রামপুরা',
  'খিলগাঁও',
  'বসুন্ধরা',
];

export const TOLET_AREAS: ReadonlyArray<string> = [
  ...GAZIPUR_AREAS,
  ...OTHER_AREAS,
];

export interface ToLetFacilityMeta {
  id: ToLetFacility;
  bn: string;
  en: string;
}

export const TOLET_FACILITIES: ReadonlyArray<ToLetFacilityMeta> = [
  { id: 'wifi', bn: 'WiFi', en: 'WiFi' },
  { id: 'meal_included', bn: 'খাবারসহ', en: 'Meals included' },
  { id: 'no_meal', bn: 'খাবার ছাড়া', en: 'Without meals' },
  { id: 'attached_bath', bn: 'অ্যাটাচ বাথ', en: 'Attached bath' },
  { id: 'balcony', bn: 'বারান্দা', en: 'Balcony' },
  { id: 'lift', bn: 'লিফট', en: 'Lift' },
  { id: 'gas', bn: 'গ্যাস', en: 'Gas' },
  { id: 'water_24h', bn: '২৪ ঘণ্টা পানি', en: '24h Water' },
];

export const TOLET_FACILITY_IDS: ReadonlySet<ToLetFacility> = new Set(
  TOLET_FACILITIES.map((f) => f.id)
);

export const TOLET_PREFERRED_OPTIONS: ReadonlyArray<{
  id: ToLetPreferredType;
  bn: string;
  en: string;
}> = [
  { id: 'all', bn: 'সবার জন্য', en: 'All' },
  { id: 'working', bn: 'চাকরিজীবী', en: 'Working' },
  { id: 'student', bn: 'ছাত্র', en: 'Student' },
];

export const TOLET_STATUS_META: Record<
  ToLetStatus,
  { bn: string; en: string; badgeClass: string }
> = {
  draft: {
    bn: 'খসড়া',
    en: 'Draft',
    badgeClass:
      'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
  published: {
    bn: 'প্রকাশিত',
    en: 'Published',
    badgeClass:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  },
  paused: {
    bn: 'স্থগিত',
    en: 'Paused',
    badgeClass:
      'bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800',
  },
  closed: {
    bn: 'পূর্ণ / বন্ধ',
    en: 'Closed',
    badgeClass:
      'bg-gray-100 text-gray-700 border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700',
  },
  hidden: {
    bn: 'অ্যাডমিন লুকিয়েছেন',
    en: 'Hidden by admin',
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  },
  removed: {
    bn: 'সরানো হয়েছে',
    en: 'Removed',
    badgeClass:
      'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
  },
};

export interface ToLetPost {
  id: string;
  messId: string;
  messName: string;
  ownerUid: string;
  type: ToLetType;
  area: string;
  monthlyRent: number;
  advance: number;
  availableFrom: string;
  facilities: ToLetFacility[];
  preferredMemberType: ToLetPreferredType;
  description: string;
  photos: string[];
  seatsTotal: number;
  seatsRemaining: number;
  status: ToLetStatus;
  verified: boolean;
  verifiedByEmail: string | null;
  verifiedAt?: Timestamp | null;
  moderatedReason: string | null;
  moderatedByEmail: string | null;
  moderatedAt?: Timestamp | null;
  sourceDraftId: string | null;
  publishedAt?: Timestamp | null;
  publishedAtMs: number;
  expiresAt?: Timestamp | null;
  expiresAtMs: number;
  lastRenewedAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  createdAtMs: number;
  updatedAt?: Timestamp | null;
  updatedAtMs: number;
}

export interface ToLetPrivateDetails {
  postId: string;
  messId: string;
  ownerUid: string;
  exactAddress: string;
  phone: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ToLetEnquiry {
  id: string;
  targetType: ToLetEnquiryTargetType;
  postId: string;
  postTitle: string | null;
  messId: string;
  messName: string;
  postArea: string;
  postType: ToLetEnquiryPostType;
  postOwnerUid: string;
  enquirerUid: string;
  seekerUid: string;
  managerUid: string;
  enquirerName: string;
  enquirerPhone: string | null;
  message: string;
  status: ToLetEnquiryStatus;
  contactShared: boolean;
  contactSharedAt?: Timestamp | null;
  contactSharedAtMs: number;
  revealedAddress: string | null;
  revealedPhone: string | null;
  decisionReason: string | null;
  joinOfferStatus: ToLetJoinOfferStatus;
  joinOfferInviteCode: string | null;
  blockedByManager: boolean;
  unreadByManager: number;
  unreadBySeeker: number;
  decidedBy: string | null;
  decidedAt?: Timestamp | null;
  decidedAtMs: number;
  lastMessageText: string | null;
  lastMessageAt?: Timestamp | null;
  lastMessageAtMs: number;
  lastMessageSenderUid: string | null;
  createdAt?: Timestamp | null;
  createdAtMs: number;
  updatedAt?: Timestamp | null;
  updatedAtMs: number;
}

export interface ToLetEnquiryMessage {
  id: string;
  enquiryId: string;
  senderId: string;
  senderName: string;
  text: string;
  deleted: boolean;
  editedAt?: Timestamp | null;
  editedAtMs: number;
  deletedBy: string | null;
  deletedAt?: Timestamp | null;
  deletedAtMs: number;
  createdAt?: Timestamp | null;
  createdAtMs: number;
}

export interface ToLetReport {
  id: string;
  targetType: ToLetReportTargetType;
  targetId: string;
  postId: string;
  messId: string;
  messName: string;
  postArea: string;
  reason: string;
  reporterUid: string;
  reporterName: string;
  status: ToLetReportStatus;
  reviewedByEmail: string | null;
  reviewedAt?: Timestamp | null;
  reviewedAtMs: number;
  autoFlagged?: boolean;
  matchedKeywords?: string[];
  resolutionAction?: string | null;
  resolutionNote?: string | null;
  resolvedAtMs?: number;
  createdAt?: Timestamp | null;
  createdAtMs: number;
}

export interface ToLetSearchFilter {
  area: string;
  type: 'all' | ToLetType;
  maxRent: number | null;
  minRent: number | null;
  facilities: ToLetFacility[];
  preferredMemberType: 'all' | ToLetPreferredType;
  sortBy: ToLetSortOption;
  queryText: string;
}

export interface ToLetFormInput {
  type: ToLetType;
  area: string;
  monthlyRent: number;
  advance: number;
  availableFrom: string;
  facilities: ToLetFacility[];
  preferredMemberType: ToLetPreferredType;
  description: string;
  photos: string[];
  seatsTotal: number;
  seatsRemaining: number;
  exactAddress: string;
  phone: string;
  sourceDraftId?: string | null;
}

export const DEFAULT_TOLET_FILTER: ToLetSearchFilter = {
  area: 'all',
  type: 'all',
  maxRent: null,
  minRent: null,
  facilities: [],
  preferredMemberType: 'all',
  sortBy: 'newest',
  queryText: '',
};

export function formatFacilityLabel(
  id: ToLetFacility,
  lang: AppLanguage
): string {
  const meta = TOLET_FACILITIES.find((f) => f.id === id);
  if (!meta) return id;
  return lang === 'en' ? meta.en : meta.bn;
}

export function formatPreferredLabel(
  pref: ToLetPreferredType,
  lang: AppLanguage
): string {
  const meta = TOLET_PREFERRED_OPTIONS.find((p) => p.id === pref);
  if (!meta) return pref;
  return lang === 'en' ? meta.en : meta.bn;
}

export function formatToLetTypeLabel(type: ToLetEnquiryPostType, lang: AppLanguage): string {
  if (type === 'room') return lang === 'en' ? 'Room' : 'রুম';
  if (type === 'looking') return lang === 'en' ? 'Looking' : 'সিট খুঁজছি';
  return lang === 'en' ? 'Seat' : 'সিট';
}

export function formatEnquiryStatusLabel(
  status: ToLetEnquiryStatus,
  lang: AppLanguage
): string {
  if (status === 'accepted') return lang === 'en' ? 'Active' : 'চালু';
  if (status === 'declined') return lang === 'en' ? 'Closed' : 'বন্ধ / প্রত্যাখ্যাত';
  if (status === 'withdrawn') return lang === 'en' ? 'Withdrawn' : 'প্রত্যাহৃত';
  return lang === 'en' ? 'Pending' : 'অপেক্ষমান';
}

/**
 * Contact details (address/phone) are strictly visible ONLY after explicit manager share inside thread.
 */
export function isEnquiryContactRevealed(
  enquiry: Pick<ToLetEnquiry, 'status' | 'contactShared' | 'revealedAddress' | 'revealedPhone'>
): boolean {
  return (
    enquiry.status === 'accepted' &&
    enquiry.contactShared === true &&
    Boolean(enquiry.revealedAddress || enquiry.revealedPhone)
  );
}

/**
 * Detects potential duplicate active/draft To-Let posts for the same mess before publishing.
 */
export function findPotentialDuplicateToLet(
  existingPosts: ReadonlyArray<ToLetPost>,
  candidate: Pick<ToLetFormInput, 'type' | 'area' | 'monthlyRent' | 'availableFrom'>,
  excludePostId?: string | null
): ToLetPost | null {
  const normArea = candidate.area.trim().toLowerCase();
  if (!normArea || !Number.isFinite(candidate.monthlyRent) || candidate.monthlyRent <= 0) {
    return null;
  }
  for (const post of existingPosts) {
    if (excludePostId && post.id === excludePostId) continue;
    if (post.status !== 'published' && post.status !== 'paused' && post.status !== 'draft') {
      continue;
    }
    if (post.type !== candidate.type) continue;
    if (post.area.trim().toLowerCase() !== normArea) continue;
    const rentDiffRatio = Math.abs(post.monthlyRent - candidate.monthlyRent) / Math.max(1, post.monthlyRent);
    if (rentDiffRatio <= 0.1 || post.availableFrom === candidate.availableFrom) {
      return post;
    }
  }
  return null;
}

export function formatToLetStatusLabel(
  status: ToLetStatus,
  lang: AppLanguage
): string {
  const meta = TOLET_STATUS_META[status];
  return lang === 'en' ? meta.en : meta.bn;
}

/**
 * Checks whether a published post has exceeded its 30-day listing lifetime.
 */
export function isToLetPostExpired(
  post: Pick<ToLetPost, 'status' | 'expiresAtMs'>,
  nowMs: number = Date.now()
): boolean {
  if (post.status !== 'published') return false;
  if (!post.expiresAtMs || post.expiresAtMs <= 0) return false;
  return nowMs > post.expiresAtMs;
}

/**
 * Remaining whole days until auto-pause (0 if expired/unpublished).
 */
export function getToLetDaysRemaining(
  post: Pick<ToLetPost, 'status' | 'expiresAtMs'>,
  nowMs: number = Date.now()
): number {
  if (post.status !== 'published' || !post.expiresAtMs) return 0;
  const diff = post.expiresAtMs - nowMs;
  if (diff <= 0) return 0;
  return Math.ceil(diff / (24 * 60 * 60 * 1000));
}

/**
 * Checks if a user still has daily enquiry quota left.
 */
export function canSubmitDailyEnquiry(currentCount: number): boolean {
  const safeCount = Number.isFinite(currentCount) ? Math.max(0, currentCount) : 0;
  return safeCount < TOLET_DAILY_ENQUIRY_MAX;
}

/**
 * Filters & sorts public To-Let posts strictly excluding expired, non-published, or zero-seat listings.
 */
export function filterAndSortToLetPosts(
  posts: ReadonlyArray<ToLetPost>,
  filter: ToLetSearchFilter,
  nowMs: number = Date.now()
): ToLetPost[] {
  const areaClean = filter.area.trim().toLowerCase();
  const textClean = filter.queryText.trim().toLowerCase();

  const filtered = posts.filter((post) => {
    if (post.status !== 'published') return false;
    if (post.seatsRemaining < 1) return false;
    if (isToLetPostExpired(post, nowMs)) return false;

    if (filter.type !== 'all' && post.type !== filter.type) return false;

    if (areaClean && areaClean !== 'all') {
      if (!post.area.toLowerCase().includes(areaClean)) return false;
    }

    if (filter.minRent !== null && Number.isFinite(filter.minRent)) {
      if (post.monthlyRent < filter.minRent) return false;
    }
    if (filter.maxRent !== null && Number.isFinite(filter.maxRent)) {
      if (post.monthlyRent > filter.maxRent) return false;
    }

    if (
      filter.preferredMemberType !== 'all' &&
      post.preferredMemberType !== 'all' &&
      post.preferredMemberType !== filter.preferredMemberType
    ) {
      return false;
    }

    if (filter.facilities.length > 0) {
      const set = new Set(post.facilities);
      for (const req of filter.facilities) {
        if (!set.has(req)) return false;
      }
    }

    if (textClean) {
      const hay = `${post.area} ${post.messName} ${post.description}`.toLowerCase();
      if (!hay.includes(textClean)) return false;
    }

    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (filter.sortBy) {
      case 'rent_asc':
        return a.monthlyRent - b.monthlyRent || b.publishedAtMs - a.publishedAtMs;
      case 'rent_desc':
        return b.monthlyRent - a.monthlyRent || b.publishedAtMs - a.publishedAtMs;
      case 'available_soon':
        return a.availableFrom.localeCompare(b.availableFrom) || a.monthlyRent - b.monthlyRent;
      case 'newest':
      default:
        return (
          (b.publishedAtMs || b.updatedAtMs || b.createdAtMs) -
          (a.publishedAtMs || a.updatedAtMs || a.createdAtMs)
        );
    }
  });
  return sorted;
}

/**
 * Computes next seatsRemaining and status when a new member joins the mess.
 */
export function computeAutoDecrementAfterJoin(post: {
  status: ToLetStatus;
  seatsRemaining: number;
}): { seatsRemaining: number; status: 'published' | 'closed' } | null {
  if (post.status !== 'published' || post.seatsRemaining < 1) return null;
  const nextSeats = Math.max(0, post.seatsRemaining - 1);
  return {
    seatsRemaining: nextSeats,
    status: nextSeats === 0 ? 'closed' : 'published',
  };
}

/**
 * Builds form prefill values from a Prompt 28 exit settlement To-Let draft.
 */
export function buildToLetDraftPrefill(
  draft: ToLetDraftRecord,
  messArea?: string
): Partial<ToLetFormInput> {
  const parts: string[] = [];
  if (draft.title.trim()) parts.push(draft.title.trim());
  if (draft.roomName) parts.push(`রুম: ${draft.roomName}`);
  if (draft.bed) parts.push(`সিট: ${draft.bed}`);
  if (draft.note.trim()) parts.push(draft.note.trim());

  return {
    type: 'seat',
    area: messArea?.trim() || '',
    monthlyRent:
      typeof draft.monthlyRentEstimate === 'number' && draft.monthlyRentEstimate > 0
        ? Math.round(draft.monthlyRentEstimate)
        : 0,
    advance: 0,
    availableFrom: isValidYMD(draft.availableFrom)
      ? draft.availableFrom
      : getTodayDhakaYMD(),
    facilities: [],
    preferredMemberType: 'all',
    description: parts.join('\n').slice(0, 1000),
    seatsTotal: 1,
    seatsRemaining: 1,
    sourceDraftId: draft.id,
  };
}

/**
 * Validates form input matching Firestore security rules before submission.
 */
export function validateToLetForm(
  input: ToLetFormInput,
  lang: AppLanguage = 'bn',
  options?: { isDraft?: boolean }
): string | null {
  const t = (bn: string, en: string) => (lang === 'en' ? en : bn);
  const isDraft = options?.isDraft === true;
  const area = input.area.trim();
  if (!area || area.length > 80) {
    return t('এলাকার নাম লিখুন (সর্বোচ্চ ৮০ অক্ষর)', 'Enter area name (max 80 chars)');
  }
  if (
    !Number.isFinite(input.monthlyRent) ||
    (isDraft ? input.monthlyRent < 0 : input.monthlyRent <= 0) ||
    input.monthlyRent > 500_000
  ) {
    return t('সঠিক মাসিক ভাড়া লিখুন (৳১ - ৳৫,০০,০০০)', 'Enter a valid monthly rent (৳1 - ৳500,000)');
  }
  if (!Number.isFinite(input.advance) || input.advance < 0 || input.advance > 1_000_000) {
    return t('অগ্রিমের পরিমাণ ০ বা তার বেশি হতে হবে', 'Advance must be 0 or greater');
  }
  if (!isValidYMD(input.availableFrom)) {
    return t('সঠিক খালি হওয়ার তারিখ দিন', 'Enter a valid available-from date');
  }
  if (input.description.trim().length > 1000) {
    return t('বিবরণ ১০০০ অক্ষরের মধ্যে রাখুন', 'Keep description within 1000 characters');
  }
  if (!Number.isInteger(input.seatsTotal) || input.seatsTotal < 1 || input.seatsTotal > 20) {
    return t('মোট সিট ১ থেকে ২০-এর মধ্যে হতে হবে', 'Total seats must be between 1 and 20');
  }
  if (
    !Number.isInteger(input.seatsRemaining) ||
    input.seatsRemaining < 0 ||
    input.seatsRemaining > input.seatsTotal
  ) {
    return t('খালি সিট মোট সিটের বেশি হতে পারবে না', 'Remaining seats cannot exceed total seats');
  }
  if (input.photos.length > TOLET_MAX_PHOTOS) {
    return t('সর্বোচ্চ ৪টি ছবি আপলোড করা যাবে', 'You can upload up to 4 photos');
  }
  for (const photo of input.photos) {
    if (
      typeof photo !== 'string' ||
      photo.length < 8 ||
      photo.length > 140_000 ||
      !(photo.startsWith('https://') || photo.startsWith('data:image/'))
    ) {
      return t('একটি ছবি সমর্থিত নয় বা আকার বড়', 'One photo is unsupported or too large');
    }
  }
  const exactAddr = input.exactAddress.trim();
  if (
    exactAddr.length > 300 ||
    (!isDraft && exactAddr.length < 3)
  ) {
    return t(
      'সঠিক ঠিকানা লিখুন (কমপক্ষে ৩ অক্ষর) — এটি শুধু অনুমোদিত ব্যক্তিকেই দেখানো হবে',
      'Enter exact address (min 3 chars) — only revealed after accept'
    );
  }
  const phone = input.phone.trim();
  if (
    phone.length > 30 ||
    (!isDraft && phone.length < 6)
  ) {
    return t(
      'যোগাযোগের ফোন নম্বর লিখুন (কমপক্ষে ৬ অক্ষর)',
      'Enter a valid contact phone number (min 6 chars)'
    );
  }
  return null;
}

/**
 * Compresses an uploaded image file on a client canvas to JPEG data URI well under Firestore doc limits.
 */
export async function compressToLetPhoto(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('শুধু ছবির ফাইল (JPG/PNG/WebP) নির্বাচন করুন।');
  }
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('ছবি পড়া যায়নি।'));
      el.src = bitmapUrl;
    });

    const maxDims = [900, 760, 640, 520];
    const qualities = [0.76, 0.66, 0.56, 0.46];

    for (let i = 0; i < maxDims.length; i++) {
      const maxDim = maxDims[i];
      const quality = qualities[i];
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('ক্যানভাস তৈরি করা যায়নি।');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= TOLET_MAX_PHOTO_CHARS) {
        return dataUrl;
      }
    }

    throw new Error('ছবির আকার অনেক বড়। অপেক্ষাকৃত ছোট ছবি দিন।');
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

/**
 * Strips any accidental private fields before exposing a post object to UI.
 */
export function sanitizePublicToLetPost(post: ToLetPost): ToLetPost {
  return {
    id: post.id,
    messId: post.messId,
    messName: post.messName,
    ownerUid: post.ownerUid,
    type: post.type,
    area: post.area,
    monthlyRent: post.monthlyRent,
    advance: post.advance,
    availableFrom: post.availableFrom,
    facilities: [...post.facilities],
    preferredMemberType: post.preferredMemberType,
    description: post.description,
    photos: [...post.photos],
    seatsTotal: post.seatsTotal,
    seatsRemaining: post.seatsRemaining,
    status: post.status,
    verified: post.verified,
    verifiedByEmail: post.verifiedByEmail,
    verifiedAt: post.verifiedAt ?? null,
    moderatedReason: post.moderatedReason,
    moderatedByEmail: post.moderatedByEmail,
    moderatedAt: post.moderatedAt ?? null,
    sourceDraftId: post.sourceDraftId,
    publishedAt: post.publishedAt ?? null,
    publishedAtMs: post.publishedAtMs,
    expiresAt: post.expiresAt ?? null,
    expiresAtMs: post.expiresAtMs,
    lastRenewedAt: post.lastRenewedAt ?? null,
    createdAt: post.createdAt ?? null,
    createdAtMs: post.createdAtMs,
    updatedAt: post.updatedAt ?? null,
    updatedAtMs: post.updatedAtMs,
  };
}
