import { getTodayDhakaYMD } from './dateUtils';

export type PromoPlacement = 'home' | 'feed' | 'both';
export type PromoAudience = 'all' | 'managers' | 'members' | 'guests';
export type PromoVariant = 'none' | 'A' | 'B';
export type PromoViewerRole = 'guest' | 'manager' | 'member';

export interface ParsedPromoMeta {
  baseUrl: string;
  hasUtm: boolean;
  utmCampaign: string;
  variant: PromoVariant;
  audience: PromoAudience;
}

export interface CrossPromoItem {
  id: string;
  title: string;
  subtitle: string;
  buttonLabel: string;
  linkUrl: string;
  imageUrl: string;
  active: boolean;
  order: number;
  placement: PromoPlacement;
  startDate: string | null; // YYYY-MM-DD optional
  endDate: string | null; // YYYY-MM-DD optional
  viewCount: number;
  clickCount: number;
  createdByEmail: string;
  createdAtMs: number | null;
  updatedAtMs: number | null;
}

export interface CrossPromoConfig {
  enabled: boolean;
  updatedByEmail: string | null;
  updatedAtMs: number | null;
}

export const DEFAULT_PROMO_CONFIG: CrossPromoConfig = {
  enabled: true,
  updatedByEmail: null,
  updatedAtMs: null,
};

/**
 * Allows only safe http:// or https:// URLs (blocks javascript:, data:, vbscript:, etc.).
 */
export function isSafePromoUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function slugifyPromoCampaign(title: string): string {
  const ascii = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  return ascii || 'own_product';
}

/**
 * Parses standard UTM metadata embedded in linkUrl without adding extra Firestore fields.
 */
export function parsePromoMetaFromUrl(rawUrl: string): ParsedPromoMeta {
  if (!isSafePromoUrl(rawUrl)) {
    return {
      baseUrl: rawUrl.trim(),
      hasUtm: false,
      utmCampaign: '',
      variant: 'none',
      audience: 'all',
    };
  }
  try {
    const u = new URL(rawUrl.trim());
    const utmSource = u.searchParams.get('utm_source') || '';
    const utmMedium = u.searchParams.get('utm_medium') || '';
    const utmCampaign = u.searchParams.get('utm_campaign') || '';
    const utmContent = (u.searchParams.get('utm_content') || '').toLowerCase();
    const utmTerm = (u.searchParams.get('utm_term') || '').toLowerCase();
    const hasUtm = Boolean(utmSource || utmMedium || utmCampaign);

    const variant: PromoVariant =
      utmContent === 'var_a' || utmContent === 'variant_a' || utmContent === 'a'
        ? 'A'
        : utmContent === 'var_b' || utmContent === 'variant_b' || utmContent === 'b'
          ? 'B'
          : 'none';

    const audience: PromoAudience =
      utmTerm === 'managers' || utmTerm === 'members' || utmTerm === 'guests'
        ? utmTerm
        : 'all';

    u.searchParams.delete('utm_source');
    u.searchParams.delete('utm_medium');
    u.searchParams.delete('utm_campaign');
    u.searchParams.delete('utm_content');
    u.searchParams.delete('utm_term');

    return {
      baseUrl: u.toString(),
      hasUtm,
      utmCampaign,
      variant,
      audience,
    };
  } catch {
    return {
      baseUrl: rawUrl.trim(),
      hasUtm: false,
      utmCampaign: '',
      variant: 'none',
      audience: 'all',
    };
  }
}

/**
 * Builds the final safe destination URL with standard UTM parameters for tracking,
 * A/B variant attribution (utm_content), and audience targeting (utm_term).
 */
export function buildPromoUrlWithUtm(params: {
  baseUrl: string;
  autoUtm: boolean;
  title: string;
  campaign?: string;
  variant: PromoVariant;
  audience: PromoAudience;
}): string {
  const clean = params.baseUrl.trim();
  if (!isSafePromoUrl(clean)) return clean;
  try {
    const u = new URL(clean);
    if (!params.autoUtm && params.variant === 'none' && params.audience === 'all') {
      u.searchParams.delete('utm_source');
      u.searchParams.delete('utm_medium');
      u.searchParams.delete('utm_campaign');
      u.searchParams.delete('utm_content');
      u.searchParams.delete('utm_term');
      return u.toString();
    }

    if (params.autoUtm) {
      u.searchParams.set('utm_source', 'messfamily');
      u.searchParams.set('utm_medium', 'cross_promo');
      const slug = slugifyPromoCampaign(params.campaign?.trim() || params.title);
      u.searchParams.set('utm_campaign', slug);
    }
    if (params.variant === 'A') u.searchParams.set('utm_content', 'var_a');
    else if (params.variant === 'B') u.searchParams.set('utm_content', 'var_b');
    else u.searchParams.delete('utm_content');

    if (params.audience !== 'all') u.searchParams.set('utm_term', params.audience);
    else u.searchParams.delete('utm_term');

    return u.toString();
  } catch {
    return clean;
  }
}

export function getPromoMeta(promo: Pick<CrossPromoItem, 'linkUrl'>): ParsedPromoMeta {
  return parsePromoMetaFromUrl(promo.linkUrl);
}

export function matchesPromoAudience(
  audience: PromoAudience,
  viewerRole: PromoViewerRole = 'member'
): boolean {
  if (audience === 'all') return true;
  if (audience === 'managers') return viewerRole === 'manager';
  if (audience === 'members') return viewerRole === 'member';
  if (audience === 'guests') return viewerRole === 'guest';
  return true;
}

export function isPromoActiveNow(
  promo: CrossPromoItem,
  globalEnabled: boolean,
  todayYMD: string = getTodayDhakaYMD()
): boolean {
  if (!globalEnabled || !promo.active) return false;
  if (!promo.title.trim() || !isSafePromoUrl(promo.linkUrl)) return false;
  if (promo.startDate && /^\d{4}-\d{2}-\d{2}$/.test(promo.startDate) && todayYMD < promo.startDate) {
    return false;
  }
  if (promo.endDate && /^\d{4}-\d{2}-\d{2}$/.test(promo.endDate) && todayYMD > promo.endDate) {
    return false;
  }
  return true;
}

export function isPromoScheduledFuture(
  promo: CrossPromoItem,
  todayYMD: string = getTodayDhakaYMD()
): boolean {
  return Boolean(
    promo.active &&
      promo.startDate &&
      /^\d{4}-\d{2}-\d{2}$/.test(promo.startDate) &&
      todayYMD < promo.startDate
  );
}

export function isPromoExpired(
  promo: CrossPromoItem,
  todayYMD: string = getTodayDhakaYMD()
): boolean {
  return Boolean(
    promo.endDate &&
      /^\d{4}-\d{2}-\d{2}$/.test(promo.endDate) &&
      todayYMD > promo.endDate
  );
}

export function filterEligiblePromos(
  promos: readonly CrossPromoItem[],
  globalEnabled: boolean,
  placement: 'home' | 'feed',
  dismissedIds: ReadonlySet<string>,
  todayYMD: string = getTodayDhakaYMD(),
  viewerRole: PromoViewerRole = 'member'
): CrossPromoItem[] {
  return promos
    .filter((p) => {
      if (!isPromoActiveNow(p, globalEnabled, todayYMD)) return false;
      if (dismissedIds.has(p.id)) return false;
      if (p.placement !== 'both' && p.placement !== placement) return false;
      const meta = getPromoMeta(p);
      return matchesPromoAudience(meta.audience, viewerRole);
    })
    .sort((a, b) => {
      if (a.order !== b.order) return a.order - b.order;
      return (a.createdAtMs ?? 0) - (b.createdAtMs ?? 0);
    });
}

/**
 * Picks at most 1 promo for the given screen, supporting audience filtering and
 * deterministic A/B variant selection (split 50/50 when A and B share a campaign).
 */
export function pickPromoForPlacement(
  promos: readonly CrossPromoItem[],
  globalEnabled: boolean,
  placement: 'home' | 'feed',
  dismissedIds: ReadonlySet<string>,
  rotationSeed: number = 0,
  todayYMD: string = getTodayDhakaYMD(),
  viewerRole: PromoViewerRole = 'member'
): CrossPromoItem | null {
  const eligible = filterEligiblePromos(
    promos,
    globalEnabled,
    placement,
    dismissedIds,
    todayYMD,
    viewerRole
  );
  if (eligible.length === 0) return null;
  const idx = Math.abs(Math.floor(rotationSeed)) % eligible.length;
  return eligible[idx] ?? null;
}

export interface PromoAbComparison {
  campaign: string;
  variantA: CrossPromoItem;
  variantB: CrossPromoItem;
  ctrA: number;
  ctrB: number;
  winner: 'A' | 'B' | 'tie';
}

export function buildPromoAbComparisons(
  promos: readonly CrossPromoItem[]
): PromoAbComparison[] {
  const byCampaign = new Map<string, { A?: CrossPromoItem; B?: CrossPromoItem }>();
  for (const p of promos) {
    const meta = getPromoMeta(p);
    if (meta.variant !== 'A' && meta.variant !== 'B') continue;
    const key = meta.utmCampaign || slugifyPromoCampaign(p.title);
    const entry = byCampaign.get(key) ?? {};
    if (meta.variant === 'A' && !entry.A) entry.A = p;
    if (meta.variant === 'B' && !entry.B) entry.B = p;
    byCampaign.set(key, entry);
  }
  const out: PromoAbComparison[] = [];
  for (const [campaign, pair] of byCampaign.entries()) {
    if (!pair.A || !pair.B) continue;
    const ctrA = pair.A.viewCount > 0 ? (pair.A.clickCount / pair.A.viewCount) * 100 : 0;
    const ctrB = pair.B.viewCount > 0 ? (pair.B.clickCount / pair.B.viewCount) * 100 : 0;
    const winner: 'A' | 'B' | 'tie' =
      pair.A.viewCount + pair.B.viewCount < 5
        ? 'tie'
        : Math.abs(ctrA - ctrB) < 0.05
          ? 'tie'
          : ctrA > ctrB
            ? 'A'
            : 'B';
    out.push({ campaign, variantA: pair.A, variantB: pair.B, ctrA, ctrB, winner });
  }
  return out;
}

// Per-user dismiss persistence (localStorage, strictly scoped to uid or 'anon')
const DISMISS_PREFIX = 'mm_promo_dismissed_v1:';
const ROTATE_PREFIX = 'mm_promo_rotate_v1:';

export function getDismissedPromoIds(uid?: string | null): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(`${DISMISS_PREFIX}${uid || 'anon'}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

export function dismissPromoForUser(promoId: string, uid?: string | null): Set<string> {
  const set = getDismissedPromoIds(uid);
  set.add(promoId);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        `${DISMISS_PREFIX}${uid || 'anon'}`,
        JSON.stringify(Array.from(set).slice(-100))
      );
    } catch {
      // ignore storage quota errors
    }
  }
  return set;
}

/**
 * Advances and returns the rotation seed for a placement so consecutive visits rotate by order.
 */
export function nextPromoRotationSeed(placement: 'home' | 'feed'): number {
  if (typeof window === 'undefined') return 0;
  const key = `${ROTATE_PREFIX}${placement}`;
  try {
    const prev = Number.parseInt(window.sessionStorage.getItem(key) || '-1', 10);
    const next = Number.isFinite(prev) && prev >= 0 ? prev + 1 : 0;
    window.sessionStorage.setItem(key, String(next));
    return next;
  } catch {
    return 0;
  }
}

export function computeCtrPercent(clicks: number, views: number): string {
  if (!views || views <= 0) return '0%';
  return `${((clicks / views) * 100).toFixed(1)}%`;
}

// ============================================================================
// Client-side owner image upload compression (never generated, stored compact)
// ============================================================================

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_RAW_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB
const MAX_DATA_URL_CHARS = 280_000; // ~210 KB binary -> safe inside Firestore doc

export async function compressPromoImageToDataUrl(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error('শুধু JPG, PNG বা WebP ছবি আপলোড করুন।');
  }
  if (file.size > MAX_RAW_UPLOAD_BYTES) {
    throw new Error('ছবির আকার সর্বোচ্চ ৮ MB হতে পারবে।');
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('এই ব্রাউজারে ছবি প্রক্রিয়াকরণ সমর্থিত নয়।');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('ছবিটি পড়া যায়নি। অন্য একটি ছবি দিন।'));
      el.src = objectUrl;
    });

    const maxEdge = 800;
    const srcW = img.naturalWidth || img.width || 1;
    const srcH = img.naturalHeight || img.height || 1;
    const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
    let width = Math.max(1, Math.round(srcW * scale));
    let height = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('ছবি কম্প্রেস করা যায়নি।');

    let dataUrl = '';
    const qualities = [0.78, 0.65, 0.52, 0.4];
    for (let pass = 0; pass < 2; pass++) {
      canvas.width = width;
      canvas.height = height;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      for (const q of qualities) {
        dataUrl = canvas.toDataURL('image/jpeg', q);
        if (dataUrl.length <= MAX_DATA_URL_CHARS) {
          return dataUrl;
        }
      }
      width = Math.max(320, Math.round(width * 0.72));
      height = Math.max(200, Math.round(height * 0.72));
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
