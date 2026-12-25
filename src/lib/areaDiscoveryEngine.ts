import { getTodayDhakaYMD } from './dateUtils';
import type { AppLanguage } from './i18n';
import {
  isToLetPostExpired,
  type ToLetFacility,
  type ToLetPost,
  type ToLetPreferredType,
  type ToLetType,
} from './toLetEngine';

export type DiscoverySortOption = 'nearest' | 'newest' | 'rent_asc';

export interface AreaDirectoryEntry {
  slug: string;
  nameBn: string;
  nameEn: string;
  cityBn: string;
  cityEn: string;
  isGazipur: boolean;
  isPopular: boolean;
  /** Lowercase/Bangla match keywords so variants like "চৌরাস্তা" and "গাজীপুর চৌরাস্তা" resolve cleanly */
  matchTokens: ReadonlyArray<string>;
}

/**
 * Gazipur-first area catalog matching existing TOLET_AREAS names.
 */
export const AREA_DIRECTORY: ReadonlyArray<AreaDirectoryEntry> = [
  {
    slug: 'gazipur-chowrasta',
    nameBn: 'গাজীপুর চৌরাস্তা',
    nameEn: 'Gazipur Chowrasta',
    cityBn: 'গাজীপুর',
    cityEn: 'Gazipur',
    isGazipur: true,
    isPopular: true,
    matchTokens: ['চৌরাস্তা', 'গাজীপুর চৌরাস্তা', 'chowrasta', 'gazipur chowrasta', 'chourasta'],
  },
  {
    slug: 'salna',
    nameBn: 'সালনা',
    nameEn: 'Salna',
    cityBn: 'গাজীপুর',
    cityEn: 'Gazipur',
    isGazipur: true,
    isPopular: true,
    matchTokens: ['সালনা', 'salna'],
  },
  {
    slug: 'bhogra',
    nameBn: 'ভোগড়া',
    nameEn: 'Bhogra',
    cityBn: 'গাজীপুর',
    cityEn: 'Gazipur',
    isGazipur: true,
    isPopular: true,
    matchTokens: ['ভোগড়া', 'ভোগড়া', 'bhogra', 'bogra'],
  },
  {
    slug: 'mawna',
    nameBn: 'মাওনা',
    nameEn: 'Mawna',
    cityBn: 'গাজীপুর',
    cityEn: 'Gazipur',
    isGazipur: true,
    isPopular: true,
    matchTokens: ['মাওনা', 'mawna', 'maona'],
  },
  {
    slug: 'board-bazar',
    nameBn: 'বোর্ড বাজার',
    nameEn: 'Board Bazar',
    cityBn: 'গাজীপুর',
    cityEn: 'Gazipur',
    isGazipur: true,
    isPopular: false,
    matchTokens: ['বোর্ড বাজার', 'বোর্ডবাজার', 'board bazar', 'boardbazar'],
  },
  {
    slug: 'rajendrapur',
    nameBn: 'রাজেন্দ্রপুর',
    nameEn: 'Rajendrapur',
    cityBn: 'গাজীপুর',
    cityEn: 'Gazipur',
    isGazipur: true,
    isPopular: false,
    matchTokens: ['রাজেন্দ্রপুর', 'rajendrapur'],
  },
  {
    slug: 'joydebpur',
    nameBn: 'জয়দেবপুর',
    nameEn: 'Joydebpur',
    cityBn: 'গাজীপুর',
    cityEn: 'Gazipur',
    isGazipur: true,
    isPopular: false,
    matchTokens: ['জয়দেবপুর', 'জয়দেবপুর', 'joydebpur', 'joydevpur'],
  },
  {
    slug: 'konabari',
    nameBn: 'কোনাবাড়ি',
    nameEn: 'Konabari',
    cityBn: 'গাজীপুর',
    cityEn: 'Gazipur',
    isGazipur: true,
    isPopular: false,
    matchTokens: ['কোনাবাড়ি', 'কোনাবাড়ি', 'konabari'],
  },
  {
    slug: 'tongi',
    nameBn: 'টঙ্গী',
    nameEn: 'Tongi',
    cityBn: 'গাজীপুর',
    cityEn: 'Gazipur',
    isGazipur: true,
    isPopular: false,
    matchTokens: ['টঙ্গী', 'tongi'],
  },
  {
    slug: 'mirpur',
    nameBn: 'মিরপুর',
    nameEn: 'Mirpur',
    cityBn: 'ঢাকা',
    cityEn: 'Dhaka',
    isGazipur: false,
    isPopular: false,
    matchTokens: ['মিরপুর', 'mirpur'],
  },
  {
    slug: 'uttara',
    nameBn: 'উত্তরা',
    nameEn: 'Uttara',
    cityBn: 'ঢাকা',
    cityEn: 'Dhaka',
    isGazipur: false,
    isPopular: false,
    matchTokens: ['উত্তরা', 'uttara'],
  },
  {
    slug: 'dhanmondi',
    nameBn: 'ধানমন্ডি',
    nameEn: 'Dhanmondi',
    cityBn: 'ঢাকা',
    cityEn: 'Dhaka',
    isGazipur: false,
    isPopular: false,
    matchTokens: ['ধানমন্ডি', 'dhanmondi'],
  },
  {
    slug: 'mohammadpur',
    nameBn: 'মোহাম্মদপুর',
    nameEn: 'Mohammadpur',
    cityBn: 'ঢাকা',
    cityEn: 'Dhaka',
    isGazipur: false,
    isPopular: false,
    matchTokens: ['মোহাম্মদপুর', 'mohammadpur'],
  },
  {
    slug: 'badda',
    nameBn: 'বাড্ডা',
    nameEn: 'Badda',
    cityBn: 'ঢাকা',
    cityEn: 'Dhaka',
    isGazipur: false,
    isPopular: false,
    matchTokens: ['বাড্ডা', 'badda'],
  },
  {
    slug: 'farmgate',
    nameBn: 'ফার্মগেট',
    nameEn: 'Farmgate',
    cityBn: 'ঢাকা',
    cityEn: 'Dhaka',
    isGazipur: false,
    isPopular: false,
    matchTokens: ['ফার্মগেট', 'farmgate'],
  },
  {
    slug: 'bashundhara',
    nameBn: 'বসুন্ধরা',
    nameEn: 'Bashundhara',
    cityBn: 'ঢাকা',
    cityEn: 'Dhaka',
    isGazipur: false,
    isPopular: false,
    matchTokens: ['বসুন্ধরা', 'bashundhara'],
  },
];

export const POPULAR_PUBLIC_AREAS: ReadonlyArray<AreaDirectoryEntry> =
  AREA_DIRECTORY.filter((a) => a.isPopular);

export const GAZIPUR_DIRECTORY_AREAS: ReadonlyArray<AreaDirectoryEntry> =
  AREA_DIRECTORY.filter((a) => a.isGazipur);

export interface AreaStats {
  postCount: number;
  vacantSeats: number;
  minRent: number | null;
  maxRent: number | null;
}

export interface AreaDiscoveryFilter {
  type: 'all' | ToLetType;
  minRent: number | null;
  maxRent: number | null;
  preferredMemberType: 'all' | ToLetPreferredType;
  facilities: ToLetFacility[];
  sortBy: DiscoverySortOption;
}

export const DEFAULT_AREA_FILTER: AreaDiscoveryFilter = {
  type: 'all',
  minRent: null,
  maxRent: null,
  preferredMemberType: 'all',
  facilities: [],
  sortBy: 'nearest',
};

export interface PublicHomeSections {
  totalVacantSeats: number;
  totalPublishedPosts: number;
  nearbySeats: ToLetPost[];
  newPosts: ToLetPost[];
  soonAvailable: ToLetPost[];
}

function normalizeText(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function getAreaLabel(area: AreaDirectoryEntry, lang: AppLanguage): string {
  return lang === 'en' ? area.nameEn : area.nameBn;
}

export function getAreaBySlug(slug: string | undefined | null): AreaDirectoryEntry | null {
  if (!slug) return null;
  const clean = normalizeText(slug);
  return AREA_DIRECTORY.find((entry) => entry.slug === clean) ?? null;
}

export function getAreaByQuery(rawQuery: string): AreaDirectoryEntry | null {
  const norm = normalizeText(rawQuery);
  if (!norm) return null;
  const exactSlug = AREA_DIRECTORY.find((a) => a.slug === norm);
  if (exactSlug) return exactSlug;

  for (const entry of AREA_DIRECTORY) {
    if (normalizeText(entry.nameBn) === norm || normalizeText(entry.nameEn) === norm) {
      return entry;
    }
    if (entry.matchTokens.some((tok) => normalizeText(tok) === norm)) {
      return entry;
    }
  }
  for (const entry of AREA_DIRECTORY) {
    if (
      entry.matchTokens.some((tok) => {
        const nt = normalizeText(tok);
        return norm.includes(nt) || (norm.length >= 3 && nt.includes(norm));
      })
    ) {
      return entry;
    }
  }
  return null;
}

export function getSlugForAreaName(areaName: string): string | null {
  return getAreaByQuery(areaName)?.slug ?? null;
}

/**
 * Canonicalizes variant area names (e.g. "salna", "Salna", "সালনা", "gazipur", "গাজীপুর")
 * so admin analytics, area filters, and reports never split counts across duplicates.
 */
export function normalizeCanonicalArea(
  rawArea: string | null | undefined,
  lang: AppLanguage = 'bn',
  fallback = lang === 'en' ? 'Unspecified' : 'উল্লেখ নেই'
): string {
  const cleaned = typeof rawArea === 'string' ? rawArea.trim().replace(/\s+/g, ' ') : '';
  if (!cleaned) return fallback;
  const lower = cleaned.toLowerCase();
  if (lower === 'অন্যান্য' || lower === 'other' || lower === 'unspecified' || lower === 'উল্লেখ নেই') {
    return fallback;
  }
  const matched = getAreaByQuery(cleaned);
  if (matched) return getAreaLabel(matched, lang);
  // Common city-wide variants not tied to a single sub-area entry
  if (lower === 'gazipur' || lower === 'গাজীপুর' || lower === 'gazipur sadar' || lower === 'গাজীপুর সদর') {
    return lang === 'en' ? 'Gazipur' : 'গাজীপুর';
  }
  if (lower === 'dhaka' || lower === 'ঢাকা') {
    return lang === 'en' ? 'Dhaka' : 'ঢাকা';
  }
  return cleaned;
}

/** Compact deterministic ID suffix to distinguish duplicate mess names. */
export function formatMessShortId(messId: string | null | undefined): string {
  if (!messId) return '';
  const clean = messId.trim();
  if (!clean) return '';
  return `#${clean.slice(-6).toUpperCase()}`;
}

export function matchesAreaEntry(postArea: string, entry: AreaDirectoryEntry): boolean {
  const norm = normalizeText(postArea);
  if (!norm) return false;
  return entry.matchTokens.some((tok) => norm.includes(normalizeText(tok)));
}

export function isLivePublicPost(post: ToLetPost, nowMs: number = Date.now()): boolean {
  return (
    post.status === 'published' &&
    Number.isFinite(post.seatsRemaining) &&
    post.seatsRemaining >= 1 &&
    !isToLetPostExpired(post, nowMs)
  );
}

/**
 * Returns only live published posts matching an area slug/entry.
 */
export function filterPostsByArea(
  posts: ReadonlyArray<ToLetPost>,
  entry: AreaDirectoryEntry,
  nowMs: number = Date.now()
): ToLetPost[] {
  return posts.filter((p) => isLivePublicPost(p, nowMs) && matchesAreaEntry(p.area, entry));
}

/**
 * Computes strictly real counts & rent range from live published posts.
 * Returns null minRent/maxRent when postCount === 0 (never fake zeros).
 */
export function computeAreaStats(
  posts: ReadonlyArray<ToLetPost>,
  nowMs: number = Date.now()
): AreaStats {
  const live = posts.filter((p) => isLivePublicPost(p, nowMs));
  if (live.length === 0) {
    return {
      postCount: 0,
      vacantSeats: 0,
      minRent: null,
      maxRent: null,
    };
  }
  let vacantSeats = 0;
  let minRent = Infinity;
  let maxRent = -Infinity;
  for (const post of live) {
    vacantSeats += Math.max(0, Math.floor(post.seatsRemaining));
    if (Number.isFinite(post.monthlyRent) && post.monthlyRent > 0) {
      if (post.monthlyRent < minRent) minRent = post.monthlyRent;
      if (post.monthlyRent > maxRent) maxRent = post.monthlyRent;
    }
  }
  return {
    postCount: live.length,
    vacantSeats,
    minRent: Number.isFinite(minRent) ? minRent : null,
    maxRent: Number.isFinite(maxRent) ? maxRent : null,
  };
}

/**
 * Filters & sorts live area posts for /area/:slug.
 */
export function filterAndSortAreaPosts(
  areaPosts: ReadonlyArray<ToLetPost>,
  filter: AreaDiscoveryFilter,
  areaEntry: AreaDirectoryEntry,
  nowMs: number = Date.now()
): ToLetPost[] {
  const filtered = areaPosts.filter((post) => {
    if (!isLivePublicPost(post, nowMs)) return false;
    if (!matchesAreaEntry(post.area, areaEntry)) return false;
    if (filter.type !== 'all' && post.type !== filter.type) return false;
    if (filter.minRent !== null && Number.isFinite(filter.minRent) && post.monthlyRent < filter.minRent) {
      return false;
    }
    if (filter.maxRent !== null && Number.isFinite(filter.maxRent) && post.monthlyRent > filter.maxRent) {
      return false;
    }
    if (
      filter.preferredMemberType !== 'all' &&
      post.preferredMemberType !== 'all' &&
      post.preferredMemberType !== filter.preferredMemberType
    ) {
      return false;
    }
    if (filter.facilities.length > 0) {
      const fset = new Set(post.facilities);
      for (const req of filter.facilities) {
        if (!fset.has(req)) return false;
      }
    }
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (filter.sortBy === 'rent_asc') {
      return a.monthlyRent - b.monthlyRent || (b.publishedAtMs || b.updatedAtMs) - (a.publishedAtMs || a.updatedAtMs);
    }
    if (filter.sortBy === 'nearest') {
      // Exact area-name match first, then verified, then newest
      const aExact = normalizeText(a.area) === normalizeText(areaEntry.nameBn) ||
        areaEntry.matchTokens.some((t) => normalizeText(a.area) === normalizeText(t))
        ? 1
        : 0;
      const bExact = normalizeText(b.area) === normalizeText(areaEntry.nameBn) ||
        areaEntry.matchTokens.some((t) => normalizeText(b.area) === normalizeText(t))
        ? 1
        : 0;
      if (aExact !== bExact) return bExact - aExact;
      if (a.verified !== b.verified) return a.verified ? -1 : 1;
    }
    return (b.publishedAtMs || b.updatedAtMs || b.createdAtMs) - (a.publishedAtMs || a.updatedAtMs || a.createdAtMs);
  });

  return sorted;
}

/**
 * Partitions real published posts into the 3 Public Home sections.
 * Never fabricates fallback listings.
 */
export function partitionPublicHomeSections(
  posts: ReadonlyArray<ToLetPost>,
  selectedAreaSlug: string | null,
  nowMs: number = Date.now(),
  todayYmd: string = getTodayDhakaYMD()
): PublicHomeSections {
  const live = posts.filter((p) => isLivePublicPost(p, nowMs));
  const stats = computeAreaStats(live, nowMs);

  const byNewest = [...live].sort(
    (a, b) =>
      (b.publishedAtMs || b.updatedAtMs || b.createdAtMs) -
      (a.publishedAtMs || a.updatedAtMs || a.createdAtMs)
  );

  const entry = getAreaBySlug(selectedAreaSlug);
  const nearbySeats = entry
    ? byNewest.filter((p) => matchesAreaEntry(p.area, entry)).slice(0, 6)
    : byNewest.slice(0, 6);

  const soonAvailable = [...live]
    .filter((p) => p.availableFrom >= todayYmd)
    .sort(
      (a, b) =>
        a.availableFrom.localeCompare(b.availableFrom) ||
        a.monthlyRent - b.monthlyRent
    )
    .slice(0, 6);

  return {
    totalVacantSeats: stats.vacantSeats,
    totalPublishedPosts: stats.postCount,
    nearbySeats,
    newPosts: byNewest.slice(0, 6),
    soonAvailable,
  };
}

/**
 * Counts real published vacant seats per popular area for chip counters.
 */
export function countVacantSeatsByAreaSlug(
  posts: ReadonlyArray<ToLetPost>,
  nowMs: number = Date.now()
): Record<string, number> {
  const counts: Record<string, number> = {};
  const live = posts.filter((p) => isLivePublicPost(p, nowMs));
  for (const entry of AREA_DIRECTORY) {
    let sum = 0;
    for (const post of live) {
      if (matchesAreaEntry(post.area, entry)) {
        sum += Math.max(0, Math.floor(post.seatsRemaining));
      }
    }
    counts[entry.slug] = sum;
  }
  return counts;
}
