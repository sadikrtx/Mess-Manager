import { getTodayDhakaYMD } from './dateUtils';

export type PromoPlacement = 'home' | 'feed' | 'both';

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

export function filterEligiblePromos(
  promos: readonly CrossPromoItem[],
  globalEnabled: boolean,
  placement: 'home' | 'feed',
  dismissedIds: ReadonlySet<string>,
  todayYMD: string = getTodayDhakaYMD()
): CrossPromoItem[] {
  return promos
    .filter((p) => {
      if (!isPromoActiveNow(p, globalEnabled, todayYMD)) return false;
      if (dismissedIds.has(p.id)) return false;
      return p.placement === 'both' || p.placement === placement;
    })
    .sort((a, b) => {
      if (a.order !== b.order) return a.order - b.order;
      return (a.createdAtMs ?? 0) - (b.createdAtMs ?? 0);
    });
}

/**
 * Picks at most 1 promo for the given screen, rotating by configured order.
 */
export function pickPromoForPlacement(
  promos: readonly CrossPromoItem[],
  globalEnabled: boolean,
  placement: 'home' | 'feed',
  dismissedIds: ReadonlySet<string>,
  rotationSeed: number = 0,
  todayYMD: string = getTodayDhakaYMD()
): CrossPromoItem | null {
  const eligible = filterEligiblePromos(promos, globalEnabled, placement, dismissedIds, todayYMD);
  if (eligible.length === 0) return null;
  const idx = Math.abs(Math.floor(rotationSeed)) % eligible.length;
  return eligible[idx] ?? null;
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
