/**
 * Single source of truth for MessFamily (মেস ফ্যামিলি) branding & owner-upload logo slot.
 *
 * Owner logo upload options:
 * 1. Set VITE_BRAND_LOGO_URL (https://... or /assets/...) at build time.
 * 2. Preview/store a temporary custom logo directly from Admin -> Growth & SEO -> Brand Logo slot
 *    (saved locally in this browser with instant preview across the app, falls back cleanly to SVG).
 */
export const BRAND_NAME_BN = 'মেস ফ্যামিলি';
export const BRAND_NAME_EN = 'MessFamily';
export const BRAND_TAGLINE_BN = 'মেসের হিসাব, ঝামেলা শেষ।';
export const BRAND_PROD_ORIGIN = 'https://messfamily.web.app';
export const BRAND_LOGO_STORAGE_KEY = 'mf_custom_brand_logo_url';

function readViteBrandLogoUrl(): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> }).env;
    const raw = metaEnv?.VITE_BRAND_LOGO_URL;
    return typeof raw === 'string' ? raw.trim() : '';
  } catch {
    return '';
  }
}

export function isAllowedBrandLogoUrl(raw: string): boolean {
  const val = raw.trim();
  if (!val) return false;
  if (val.startsWith('https://')) return true;
  if (val.startsWith('/') && !val.startsWith('//')) return true;
  if (val.startsWith('data:image/')) return val.length <= 250_000;
  return false;
}

export function getActiveBrandLogoUrl(): string {
  const envUrl = readViteBrandLogoUrl();
  if (isAllowedBrandLogoUrl(envUrl)) return envUrl;
  if (typeof window !== 'undefined') {
    try {
      const localUrl = window.localStorage.getItem(BRAND_LOGO_STORAGE_KEY) || '';
      if (isAllowedBrandLogoUrl(localUrl)) return localUrl;
    } catch {
      // Ignore storage access errors
    }
  }
  return '';
}

export function setCustomBrandLogoPreview(dataUrlOrUrl: string): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = dataUrlOrUrl.trim();
    if (!clean) {
      window.localStorage.removeItem(BRAND_LOGO_STORAGE_KEY);
    } else if (isAllowedBrandLogoUrl(clean)) {
      window.localStorage.setItem(BRAND_LOGO_STORAGE_KEY, clean);
    }
    window.dispatchEvent(new CustomEvent('mf-brand-logo-changed'));
  } catch {
    // Ignore storage quota errors
  }
}

export function getBrandDisplayName(lang: 'bn' | 'en' = 'bn'): string {
  return lang === 'en' ? BRAND_NAME_EN : BRAND_NAME_BN;
}

/**
 * Normalizes legacy stored platform broadcast sender names for display
 * without breaking Firestore rules that validate historical `senderName`.
 */
export function formatPlatformSenderName(raw?: string | null, lang: 'bn' | 'en' = 'bn'): string {
  const clean = (raw ?? '').trim();
  if (!clean || clean === 'Mess Manager টিম' || clean === 'Mess Manager') {
    return lang === 'en' ? `${BRAND_NAME_EN} Team` : `${BRAND_NAME_BN} টিম`;
  }
  return clean.replace(/Mess Manager/gi, BRAND_NAME_EN);
}
