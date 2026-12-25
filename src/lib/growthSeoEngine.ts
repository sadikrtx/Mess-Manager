import {
  AREA_DIRECTORY,
  isLivePublicPost,
  type AreaDirectoryEntry,
} from './areaDiscoveryEngine';
import type { ToLetPost } from './toLetEngine';

// ============================================================================
// SEO Settings & Area Overrides
// ============================================================================

export interface AreaSeoOverride {
  enabled: boolean;
  seoTitle: string;
  seoDescription: string;
}

export interface SeoSettings {
  siteTitle: string;
  metaDescription: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  keywords: string;
  areas: Record<string, AreaSeoOverride>;
  updatedByEmail: string | null;
  updatedAtMs: number | null;
}

export const DEFAULT_SEO_SETTINGS: SeoSettings = {
  siteTitle: 'মেস ফ্যামিলি (MessFamily) — মেসের হিসাব, ঝামেলা শেষ।',
  metaDescription:
    'বাংলাদেশের মেস সদস্যদের জন্য ফ্রি মিল, বাজার, হিসাব এবং এলাকাভিত্তিক খালি সিট ও রুম খোঁজার প্ল্যাটফর্ম।',
  ogTitle: 'মেস ফ্যামিলি (MessFamily) — মেসের সিট খুঁজুন ও সহজ হিসাব রাখুন',
  ogDescription:
    'বাজার, মিল, রুম ভাড়া আর মাস শেষের হিসাব — সব এক জায়গায়, বাংলায়।',
  ogImage: 'https://messfamily.web.app/og-image.jpg',
  keywords:
    'MessFamily, মেস ফ্যামিলি, খালি সিট, মেসের হিসাব, Gazipur mess, Dhaka mess, bachelor seat, to-let',
  areas: {},
  updatedByEmail: null,
  updatedAtMs: null,
};

function asCleanStr(raw: unknown, max: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  return raw.trim().slice(0, max);
}

export function normalizeAreaOverride(raw: unknown): AreaSeoOverride {
  if (!raw || typeof raw !== 'object') {
    return { enabled: true, seoTitle: '', seoDescription: '' };
  }
  const r = raw as Record<string, unknown>;
  return {
    enabled: r.enabled !== false,
    seoTitle: asCleanStr(r.seoTitle, 120),
    seoDescription: asCleanStr(r.seoDescription, 260),
  };
}

export function normalizeSeoSettings(raw: unknown, updatedAtMs: number | null = null): SeoSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SEO_SETTINGS, areas: {}, updatedAtMs };
  }
  const r = raw as Record<string, unknown>;
  const areasRaw = r.areas && typeof r.areas === 'object' ? (r.areas as Record<string, unknown>) : {};
  const areas: Record<string, AreaSeoOverride> = {};
  for (const entry of AREA_DIRECTORY) {
    if (entry.slug in areasRaw) {
      areas[entry.slug] = normalizeAreaOverride(areasRaw[entry.slug]);
    }
  }
  return {
    siteTitle: asCleanStr(r.siteTitle, 120, DEFAULT_SEO_SETTINGS.siteTitle) || DEFAULT_SEO_SETTINGS.siteTitle,
    metaDescription:
      asCleanStr(r.metaDescription, 260, DEFAULT_SEO_SETTINGS.metaDescription) ||
      DEFAULT_SEO_SETTINGS.metaDescription,
    ogTitle: asCleanStr(r.ogTitle, 120, DEFAULT_SEO_SETTINGS.ogTitle) || DEFAULT_SEO_SETTINGS.ogTitle,
    ogDescription:
      asCleanStr(r.ogDescription, 260, DEFAULT_SEO_SETTINGS.ogDescription) ||
      DEFAULT_SEO_SETTINGS.ogDescription,
    ogImage: asCleanStr(r.ogImage, 500),
    keywords: asCleanStr(r.keywords, 320, DEFAULT_SEO_SETTINGS.keywords),
    areas,
    updatedByEmail: typeof r.updatedByEmail === 'string' ? r.updatedByEmail : null,
    updatedAtMs,
  };
}

export function isAreaPageEnabled(seo: SeoSettings, slug: string): boolean {
  const ov = seo.areas[slug];
  return ov ? ov.enabled !== false : true;
}

export function getAreaOverride(seo: SeoSettings, slug: string): AreaSeoOverride {
  return seo.areas[slug] ?? { enabled: true, seoTitle: '', seoDescription: '' };
}

export function isValidSafeHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length > 500) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

// ============================================================================
// Dynamic Crawler Files (robots.txt & sitemap.xml) — STRICTLY public routes
// ============================================================================

export function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function generateRobotsTxt(origin: string, isTestEnv = false): string {
  if (isTestEnv) {
    return [
      '# [TEST] Search indexing is disabled on TEST preview builds.',
      'User-agent: *',
      'Disallow: /',
      '',
    ].join('\n');
  }
  const safeOrigin = origin.replace(/\/+$/, '');
  return [
    'User-agent: *',
    'Allow: /',
    'Allow: /areas',
    'Allow: /area/',
    'Allow: /find-seat',
    'Disallow: /app/',
    'Disallow: /app',
    'Disallow: /admin/',
    'Disallow: /admin',
    'Disallow: /join/',
    'Disallow: /login',
    'Disallow: /api/',
    '',
    `Sitemap: ${safeOrigin}/sitemap.xml`,
    '',
  ].join('\n');
}

export interface SitemapEntry {
  loc: string;
  lastmod?: string;
  changefreq: 'daily' | 'weekly';
  priority: string;
}

export function buildPublicSitemapEntries(params: {
  origin: string;
  seo: SeoSettings;
  posts: ReadonlyArray<ToLetPost>;
  nowMs?: number;
  isTestEnv?: boolean;
}): SitemapEntry[] {
  if (params.isTestEnv) return [];
  const safeOrigin = params.origin.replace(/\/+$/, '');
  const nowMs = params.nowMs ?? Date.now();
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);

  const entries: SitemapEntry[] = [
    { loc: `${safeOrigin}/`, lastmod: todayIso, changefreq: 'daily', priority: '1.0' },
    { loc: `${safeOrigin}/areas`, lastmod: todayIso, changefreq: 'daily', priority: '0.8' },
    { loc: `${safeOrigin}/find-seat`, lastmod: todayIso, changefreq: 'daily', priority: '0.9' },
  ];

  // Enabled public area pages only
  for (const area of AREA_DIRECTORY) {
    if (isAreaPageEnabled(params.seo, area.slug)) {
      entries.push({
        loc: `${safeOrigin}/area/${area.slug}`,
        lastmod: todayIso,
        changefreq: 'daily',
        priority: '0.7',
      });
    }
  }

  // Strictly live published non-expired public seat posts (NEVER private mess routes)
  for (const post of params.posts) {
    if (!isLivePublicPost(post, nowMs)) continue;
    const modMs = post.updatedAtMs || post.publishedAtMs || post.createdAtMs;
    const lastmod =
      modMs && Number.isFinite(modMs) && modMs > 0
        ? new Date(modMs).toISOString().slice(0, 10)
        : undefined;
    entries.push({
      loc: `${safeOrigin}/find-seat/${encodeURIComponent(post.id)}`,
      lastmod,
      changefreq: 'weekly',
      priority: '0.6',
    });
  }

  return entries;
}

export function generateSitemapXml(entries: ReadonlyArray<SitemapEntry>): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ];
  for (const entry of entries) {
    lines.push('  <url>');
    lines.push(`    <loc>${escapeXml(entry.loc)}</loc>`);
    if (entry.lastmod) {
      lines.push(`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`);
    }
    lines.push(`    <changefreq>${entry.changefreq}</changefreq>`);
    lines.push(`    <priority>${entry.priority}</priority>`);
    lines.push('  </url>');
  }
  lines.push('</urlset>');
  return `${lines.join('\n')}\n`;
}

// ============================================================================
// Growth Analytics (real counters only — visits, signup, seat_view, enquiry)
// ============================================================================

export type GrowthEventType = 'visit' | 'signup_click' | 'seat_view' | 'enquiry_click';

export interface GrowthEventRecord {
  id: string;
  type: GrowthEventType;
  route: string;
  referrer: string;
  targetId: string;
  createdAtMs: number;
}

export interface ReferrerStat {
  source: string;
  count: number;
}

export interface GrowthDailyBucket {
  dateKey: string;
  label: string;
  visits: number;
  signups: number;
  seatViews: number;
  enquiries: number;
}

export interface GrowthAnalyticsSummary {
  rangeDays: 7 | 30;
  visits: number;
  signupClicks: number;
  seatViews: number;
  enquiryClicks: number;
  topReferrers: ReferrerStat[];
  dailySeries: GrowthDailyBucket[];
  hasAnyData: boolean;
}

export function extractReferrerHost(rawReferrer: string | undefined | null): string {
  if (!rawReferrer) return 'Direct';
  const trimmed = rawReferrer.trim();
  if (!trimmed) return 'Direct';
  try {
    const u = new URL(trimmed);
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    if (!host) return 'Direct';
    if (typeof window !== 'undefined' && host === window.location.hostname.replace(/^www\./i, '').toLowerCase()) {
      return 'Internal';
    }
    return host.slice(0, 80);
  } catch {
    return trimmed.slice(0, 80) || 'Direct';
  }
}

function dhakaDateKey(ms: number): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

export function aggregateGrowthEvents(
  events: ReadonlyArray<GrowthEventRecord>,
  rangeDays: 7 | 30,
  nowMs: number = Date.now()
): GrowthAnalyticsSummary {
  const cutoffMs = nowMs - rangeDays * 86_400_000;
  const bucketMap = new Map<string, GrowthDailyBucket>();

  for (let i = rangeDays - 1; i >= 0; i -= 1) {
    const dayMs = nowMs - i * 86_400_000;
    const key = dhakaDateKey(dayMs);
    const label = key.slice(5); // MM-DD
    bucketMap.set(key, {
      dateKey: key,
      label,
      visits: 0,
      signups: 0,
      seatViews: 0,
      enquiries: 0,
    });
  }

  let visits = 0;
  let signupClicks = 0;
  let seatViews = 0;
  let enquiryClicks = 0;
  const refCounts = new Map<string, number>();

  for (const ev of events) {
    if (!ev.createdAtMs || ev.createdAtMs < cutoffMs) continue;
    const key = dhakaDateKey(ev.createdAtMs);
    const bucket = bucketMap.get(key);

    if (ev.type === 'visit') {
      visits += 1;
      if (bucket) bucket.visits += 1;
    } else if (ev.type === 'signup_click') {
      signupClicks += 1;
      if (bucket) bucket.signups += 1;
    } else if (ev.type === 'seat_view') {
      seatViews += 1;
      if (bucket) bucket.seatViews += 1;
    } else if (ev.type === 'enquiry_click') {
      enquiryClicks += 1;
      if (bucket) bucket.enquiries += 1;
    }

    const ref = ev.referrer?.trim();
    if (ref && ref !== 'Internal') {
      refCounts.set(ref, (refCounts.get(ref) ?? 0) + 1);
    }
  }

  const topReferrers: ReferrerStat[] = Array.from(refCounts.entries())
    .map(([source, count]) => ({ source, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const hasAnyData = visits + signupClicks + seatViews + enquiryClicks > 0;

  return {
    rangeDays,
    visits,
    signupClicks,
    seatViews,
    enquiryClicks,
    topReferrers,
    dailySeries: Array.from(bucketMap.values()),
    hasAnyData,
  };
}

// ============================================================================
// Referral Code Derivation (deterministic, zero PII, zero reward promise)
// ============================================================================

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function deriveReferralCode(uid: string): string {
  const clean = (uid || '').trim();
  if (!clean) return '';
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i * 31;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const combined = `${Math.abs(h1 >>> 0).toString(36)}${Math.abs(h2 >>> 0).toString(36)}`.toUpperCase();
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    const charCode = combined.charCodeAt(i % combined.length) || 65;
    code += REF_ALPHABET[charCode % REF_ALPHABET.length];
  }
  return `MM${code}`;
}

export function normalizeReferralCodeInput(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const clean = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^MM[A-Z2-9]{6}$/.test(clean)) return null;
  return clean;
}

export interface ReferralRecord {
  userId: string;
  code: string;
  referrerUid: string | null;
  referrerCode: string | null;
  createdAtMs: number;
}

// ============================================================================
// Verified Mess Program Eligibility (strict active + contact + recent activity)
// ============================================================================

export const RECENT_ACTIVITY_WINDOW_DAYS = 30;

export interface GrowthVerifyEligibility {
  eligible: boolean;
  isActiveMess: boolean;
  hasManagerVerifiedContact: boolean;
  hasRecentActivity: boolean;
  lastActivityDaysAgo: number | null;
  contactLabelBn: string;
  contactLabelEn: string;
  blockingReasonsBn: string[];
  blockingReasonsEn: string[];
}

export function evaluateGrowthVerifyEligibility(params: {
  deactivated?: boolean;
  closed?: boolean;
  managerPhoneVerified?: boolean;
  managerEmail?: string | null;
  managerHasEmailVerified?: boolean;
  lastActivityMs?: number | null;
  hasAnyEntries?: boolean;
  nowMs?: number;
}): GrowthVerifyEligibility {
  const nowMs = params.nowMs ?? Date.now();
  const isActiveMess = params.deactivated !== true && params.closed !== true;
  const hasVerifiedPhone = params.managerPhoneVerified === true;
  const hasEmail = Boolean(params.managerEmail && params.managerEmail.includes('@'));
  // Trust explicit phoneVerified OR real manager email on file (clearly labeled)
  const hasManagerVerifiedContact =
    hasVerifiedPhone || (params.managerHasEmailVerified !== false && hasEmail);

  let lastActivityDaysAgo: number | null = null;
  if (params.lastActivityMs && Number.isFinite(params.lastActivityMs) && params.lastActivityMs > 0) {
    lastActivityDaysAgo = Math.max(0, Math.floor((nowMs - params.lastActivityMs) / 86_400_000));
  }
  const hasRecentActivity =
    lastActivityDaysAgo !== null
      ? lastActivityDaysAgo <= RECENT_ACTIVITY_WINDOW_DAYS
      : Boolean(params.hasAnyEntries);

  const blockingReasonsBn: string[] = [];
  const blockingReasonsEn: string[] = [];

  if (!isActiveMess) {
    blockingReasonsBn.push('মেসটি সক্রিয় নয় (বন্ধ বা নিষ্ক্রিয় করা আছে)');
    blockingReasonsEn.push('Mess is not active (closed or deactivated)');
  }
  if (!hasManagerVerifiedContact) {
    blockingReasonsBn.push('ম্যানেজারের যাচাইকৃত ফোন বা ইমেইল যোগাযোগ নেই');
    blockingReasonsEn.push('Manager does not have a verified phone or email contact');
  }
  if (!hasRecentActivity) {
    blockingReasonsBn.push(
      lastActivityDaysAgo !== null
        ? `সাম্প্রতিক ৩০ দিনে কোনো কার্যক্রম নেই (${lastActivityDaysAgo} দিন আগে)`
        : 'কোনো সাম্প্রতিক মিল/বাজার কার্যক্রম নেই'
    );
    blockingReasonsEn.push(
      lastActivityDaysAgo !== null
        ? `No recent activity in the last 30 days (${lastActivityDaysAgo}d ago)`
        : 'No recent meal/bazar activity found'
    );
  }

  const contactLabelBn = hasVerifiedPhone
    ? 'ফোন যাচাইকৃত'
    : hasEmail
      ? 'ইমেইল সংযুক্ত'
      : 'যোগাযোগ যাচাই নেই';
  const contactLabelEn = hasVerifiedPhone
    ? 'Phone verified'
    : hasEmail
      ? 'Email on file'
      : 'Unverified contact';

  return {
    eligible: isActiveMess && hasManagerVerifiedContact && hasRecentActivity,
    isActiveMess,
    hasManagerVerifiedContact,
    hasRecentActivity,
    lastActivityDaysAgo,
    contactLabelBn,
    contactLabelEn,
    blockingReasonsBn,
    blockingReasonsEn,
  };
}

// ============================================================================
// To-Let Quality Score (0–100 from real post fields only)
// ============================================================================

export interface ToLetQualityBreakdown {
  score: number;
  grade: 'high' | 'medium' | 'low';
  photoScore: number; // max 25
  rentScore: number; // max 20
  areaScore: number; // max 15
  facilitiesScore: number; // max 20
  descriptionScore: number; // max 20
  missingBn: string[];
  missingEn: string[];
}

export function scoreToLetQuality(post: ToLetPost): ToLetQualityBreakdown {
  const validPhotos = (post.photos || []).filter(
    (p) => typeof p === 'string' && p.startsWith('https://')
  ).length;
  const photoScore = validPhotos >= 2 ? 25 : validPhotos === 1 ? 18 : 0;

  const rentScore =
    Number.isFinite(post.monthlyRent) && post.monthlyRent >= 500 && post.monthlyRent <= 200_000
      ? 20
      : 0;

  const areaClean = (post.area || '').trim();
  const areaScore = areaClean.length >= 2 ? 15 : 0;

  const facCount = Array.isArray(post.facilities) ? post.facilities.length : 0;
  const facilitiesScore =
    facCount >= 4 ? 20 : facCount === 3 ? 15 : facCount === 2 ? 10 : facCount === 1 ? 5 : 0;

  const descLen = (post.description || '').trim().length;
  const descriptionScore =
    descLen >= 100 ? 20 : descLen >= 50 ? 14 : descLen >= 20 ? 8 : descLen > 0 ? 4 : 0;

  const score = photoScore + rentScore + areaScore + facilitiesScore + descriptionScore;
  const grade: 'high' | 'medium' | 'low' =
    score >= 80 ? 'high' : score >= 60 ? 'medium' : 'low';

  const missingBn: string[] = [];
  const missingEn: string[] = [];

  if (validPhotos === 0) {
    missingBn.push('কোনো ছবি নেই');
    missingEn.push('No photo');
  } else if (validPhotos === 1) {
    missingBn.push('আরও ছবি দিলে ভালো');
    missingEn.push('Add 1+ more photo');
  }
  if (rentScore === 0) {
    missingBn.push('সঠিক ভাড়া নেই');
    missingEn.push('Invalid/missing rent');
  }
  if (areaScore === 0) {
    missingBn.push('এলাকা উল্লেখ নেই');
    missingEn.push('Area missing');
  }
  if (facCount < 2) {
    missingBn.push('সুবিধাসমূহ কম (<২)');
    missingEn.push('Few facilities (<2)');
  }
  if (descLen < 50) {
    missingBn.push('বিবরণ খুব ছোট (<৫০ অক্ষর)');
    missingEn.push('Short description (<50 chars)');
  }

  return {
    score,
    grade,
    photoScore,
    rentScore,
    areaScore,
    facilitiesScore,
    descriptionScore,
    missingBn,
    missingEn,
  };
}

export function getAreaDirectoryMatch(area: AreaDirectoryEntry, rawAreaText: string): boolean {
  const norm = rawAreaText.trim().toLowerCase();
  if (!norm) return false;
  return area.matchTokens.some((tok) => norm.includes(tok.trim().toLowerCase()));
}
