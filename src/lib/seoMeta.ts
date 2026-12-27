import type { AppLanguage } from './i18n';
import type { AreaDirectoryEntry, AreaStats } from './areaDiscoveryEngine';
import { formatToLetTypeLabel, type ToLetPost } from './toLetEngine';

import type { AreaSeoOverride, SeoSettings } from './growthSeoEngine';
import { BRAND_NAME_BN, BRAND_NAME_EN, BRAND_PROD_ORIGIN } from './brand';
import { formatDocumentTitle } from './env';

export interface SeoMetaPayload {
  title: string;
  description: string;
  canonicalUrl: string;
  ogType?: 'website' | 'article';
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string | null;
  keywords?: string;
  robots?: string;
  jsonLd?: Record<string, unknown> | null;
}

const DEFAULT_TITLE = `${BRAND_NAME_BN} (${BRAND_NAME_EN}) — মেসের হিসাব, ঝামেলা শেষ।`;
const DEFAULT_DESCRIPTION =
  'মেসের বাজার, মিল, ভাড়া, জমা আর মাস-শেষের হিসাব — খালি সিট খুঁজুন, মেস চালান সহজে।';
const JSON_LD_SCRIPT_ID = 'mm-dynamic-jsonld';

function upsertMetaTag(
  selectorAttr: 'name' | 'property',
  key: string,
  content: string
): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${selectorAttr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(selectorAttr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(url: string): void {
  if (typeof document === 'undefined') return;
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', url);
}

function upsertJsonLd(data: Record<string, unknown> | null | undefined): void {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById(JSON_LD_SCRIPT_ID);
  if (!data) {
    if (existing) existing.remove();
    return;
  }
  let script = existing as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = JSON_LD_SCRIPT_ID;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  // Safe serialization — escape closing script tag sequence just in case
  script.textContent = JSON.stringify(data).replace(/</g, '\\u003c');
}

/**
 * Applies dynamic document title, meta description, OpenGraph, Twitter Card,
 * canonical URL, and optional structured data (JSON-LD).
 */
export function applySeoMeta(meta: SeoMetaPayload): void {
  if (typeof document === 'undefined') return;
  const safeTitle = meta.title.trim() || DEFAULT_TITLE;
  const safeDesc = meta.description.trim() || DEFAULT_DESCRIPTION;

  document.title = safeTitle;
  const ogTitle = meta.ogTitle?.trim() || safeTitle;
  const ogDesc = meta.ogDescription?.trim() || safeDesc;
  upsertMetaTag('name', 'description', safeDesc);
  if (meta.keywords !== undefined) {
    upsertMetaTag('name', 'keywords', meta.keywords.trim());
  }
  upsertMetaTag('property', 'og:title', ogTitle);
  upsertMetaTag('property', 'og:description', ogDesc);
  upsertMetaTag('property', 'og:type', meta.ogType || 'website');
  upsertMetaTag('property', 'og:url', meta.canonicalUrl);
  if (meta.ogImage) {
    upsertMetaTag('property', 'og:image', meta.ogImage);
    upsertMetaTag('name', 'twitter:image', meta.ogImage);
    upsertMetaTag('name', 'twitter:card', 'summary_large_image');
  } else {
    upsertMetaTag('name', 'twitter:card', 'summary');
  }
  upsertMetaTag('name', 'twitter:title', ogTitle);
  upsertMetaTag('name', 'twitter:description', ogDesc);
  if (meta.robots) {
    upsertMetaTag('name', 'robots', meta.robots);
  }
  upsertCanonical(meta.canonicalUrl);
  upsertJsonLd(meta.jsonLd ?? null);
}

export function resetDefaultSeoMeta(): void {
  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : BRAND_PROD_ORIGIN;
  applySeoMeta({
    title: formatDocumentTitle(DEFAULT_TITLE),
    description: DEFAULT_DESCRIPTION,
    canonicalUrl: `${origin}/`,
    ogType: 'website',
    ogImage: `${origin}/og-image.jpg`,
    jsonLd: null,
  });
}

function getSafePublicImage(photos: ReadonlyArray<string>): string | null {
  for (const photo of photos) {
    if (photo.startsWith('https://')) return photo;
  }
  return null;
}

/**
 * Strips potential phone numbers from free-form text before embedding in public meta/JSON-LD.
 */
function scrubPhoneDigits(text: string): string {
  return text.replace(/(?:\+?88)?01[3-9][-\s]?\d{2}[-\s]?\d{3}[-\s]?\d{3}/g, '').trim();
}

export function buildPublicHomeMeta(
  vacantSeats: number,
  postCount: number,
  origin: string,
  lang: AppLanguage,
  seoOverride?: SeoSettings | null
): SeoMetaPayload {
  const safeOrigin = origin.replace(/\/+$/, '');
  const defaultTitle =
    lang === 'en'
      ? `${BRAND_NAME_EN} — Find Vacant Mess Seats & Rooms in Bangladesh`
      : `${BRAND_NAME_BN} (${BRAND_NAME_EN}) — মেসের সিট খুঁজুন ও সহজ হিসাব রাখুন`;
  const defaultDesc =
    postCount > 0 && vacantSeats > 0
      ? lang === 'en'
        ? `${vacantSeats} real vacant mess seats across ${postCount} listings. Search by area, compare rent, and enquire securely — 100% free.`
        : `${vacantSeats}টি প্রকাশিত খালি সিট (${postCount}টি পোস্ট)। এলাকা অনুযায়ী ভাড়া দেখুন, নিরাপদে জিজ্ঞাসা পাঠান — সম্পূর্ণ ফ্রি।`
      : lang === 'en'
        ? 'Search real vacant mess seats and rooms by area in Gazipur and Bangladesh. Free meal, bazar, and account management for mess teams.'
        : 'গাজীপুর ও বাংলাদেশের এলাকা অনুযায়ী খালি মেসের সিট ও রুম খুঁজুন। মেসের মিল, বাজার ও হিসাব রাখার সম্পূর্ণ ফ্রি অ্যাপ।';

  const title = formatDocumentTitle(seoOverride?.siteTitle?.trim() || defaultTitle);
  const description = seoOverride?.metaDescription?.trim() || defaultDesc;
  const ogTitle = seoOverride?.ogTitle?.trim() || defaultTitle;
  const ogDescription = seoOverride?.ogDescription?.trim() || description;
  const ogImage =
    seoOverride?.ogImage?.trim().startsWith('https://')
      ? seoOverride.ogImage.trim()
      : `${safeOrigin}/og-image.jpg`;

  return {
    title,
    description,
    ogTitle,
    ogDescription,
    ogImage,
    keywords: seoOverride?.keywords,
    canonicalUrl: `${safeOrigin}/`,
    ogType: 'website',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: `${BRAND_NAME_EN} — ${BRAND_NAME_BN}`,
      url: `${safeOrigin}/`,
      potentialAction: {
        '@type': 'SearchAction',
        target: `${safeOrigin}/find-seat?q={search_term_string}`,
        'query-input': 'required name=search_term_string',
      },
    },
  };
}

export function buildAreaMeta(
  area: AreaDirectoryEntry,
  stats: AreaStats,
  origin: string,
  lang: AppLanguage,
  areaOverride?: AreaSeoOverride | null,
  globalSeo?: SeoSettings | null
): SeoMetaPayload {
  const safeOrigin = origin.replace(/\/+$/, '');
  const canonicalUrl = `${safeOrigin}/area/${area.slug}`;
  const name = lang === 'en' ? area.nameEn : area.nameBn;
  const city = lang === 'en' ? area.cityEn : area.cityBn;

  const defaultTitle =
    lang === 'en'
      ? `Mess Seats & Rooms in ${area.nameEn}, ${area.cityEn} — ${BRAND_NAME_EN}`
      : `${area.nameBn} মেসের খালি সিট ও রুম — ${BRAND_NAME_BN}`;

  let defaultDescription: string;
  if (stats.postCount > 0 && stats.minRent !== null && stats.maxRent !== null) {
    const rentRange =
      stats.minRent === stats.maxRent
        ? `৳${stats.minRent.toLocaleString('en-US')}`
        : `৳${stats.minRent.toLocaleString('en-US')}–৳${stats.maxRent.toLocaleString('en-US')}`;
    defaultDescription =
      lang === 'en'
        ? `${stats.vacantSeats} vacant seat${stats.vacantSeats === 1 ? '' : 's'} across ${stats.postCount} published listings in ${name} (${city}). Monthly rent range ${rentRange}. Phone and exact address stay private until manager approval.`
        : `${name} (${city}) এলাকায় ${stats.postCount}টি পোস্টে ${stats.vacantSeats}টি খালি সিট আছে। ভাড়ার পরিসর ${rentRange}/মাস। ফোন ও পূর্ণ ঠিকানা ম্যানেজার শেয়ার করলে তবেই দেখা যাবে।`;
  } else {
    defaultDescription =
      lang === 'en'
        ? `Browse real vacant mess seats and rooms in ${name}, ${city}. No fake listings — set an alert to get notified when a seat opens.`
        : `${name} (${city}) এলাকার প্রকাশিত খালি মেসের সিট ও রুম দেখুন। কোনো ভুয়া পোস্ট নেই — নতুন সিট এলে অ্যালার্ট পান।`;
  }

  const title = formatDocumentTitle(areaOverride?.seoTitle?.trim() || defaultTitle);
  const description = areaOverride?.seoDescription?.trim() || defaultDescription;
  const ogImage =
    globalSeo?.ogImage?.trim().startsWith('https://')
      ? globalSeo.ogImage.trim()
      : `${safeOrigin}/og-image.jpg`;

  return {
    title,
    description,
    ogTitle: title,
    ogDescription: description,
    ogImage,
    keywords: globalSeo?.keywords,
    canonicalUrl,
    ogType: 'website',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: `${name} Mess Seats`,
      description,
      url: canonicalUrl,
    },
  };
}

/**
 * Builds public SEO + OG + JSON-LD for a shareable /find-seat/:postId listing.
 * STRICT PRIVACY: never includes phone number, exact address, or ownerUid.
 */
export function buildToLetPostMeta(
  post: ToLetPost,
  origin: string,
  lang: AppLanguage
): SeoMetaPayload {
  const safeOrigin = origin.replace(/\/+$/, '');
  const canonicalUrl = `${safeOrigin}/find-seat/${encodeURIComponent(post.id)}`;
  const typeLabel = formatToLetTypeLabel(post.type, lang);
  const rentStr = `৳${post.monthlyRent.toLocaleString('en-US')}`;
  const cleanMess = scrubPhoneDigits(post.messName);
  const cleanArea = scrubPhoneDigits(post.area);

  const title = formatDocumentTitle(
    lang === 'en'
      ? `${typeLabel} in ${cleanArea} — ${rentStr}/mo | ${cleanMess}`
      : `${cleanArea} — ${typeLabel} ${rentStr}/মাস | ${cleanMess}`
  );

  const rawDesc = scrubPhoneDigits(post.description || '').slice(0, 120);
  const summaryParts =
    lang === 'en'
      ? [
          `${post.seatsRemaining} vacant ${post.type}`,
          `${rentStr}/mo`,
          `Available ${post.availableFrom}`,
          'No phone or exact address public',
        ]
      : [
          `${post.seatsRemaining}টি খালি ${typeLabel}`,
          `${rentStr}/মাস`,
          `খালি: ${post.availableFrom}`,
          'ফোন ও পূর্ণ ঠিকানা গোপন থাকে',
        ];
  const description = rawDesc
    ? `${summaryParts.join(' · ')}. ${rawDesc}`
    : `${summaryParts.join(' · ')}.`;

  const ogImage = getSafePublicImage(post.photos);

  return {
    title,
    description,
    canonicalUrl,
    ogType: 'article',
    ogImage,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'Offer',
      name: `${cleanMess} — ${typeLabel} (${cleanArea})`,
      description,
      url: canonicalUrl,
      price: post.monthlyRent,
      priceCurrency: 'BDT',
      availability:
        post.seatsRemaining > 0 && post.status === 'published'
          ? 'https://schema.org/InStock'
          : 'https://schema.org/OutOfStock',
      availableAtOrFrom: {
        '@type': 'Place',
        address: {
          '@type': 'PostalAddress',
          addressLocality: cleanArea,
          addressCountry: 'BD',
        },
      },
      ...(ogImage ? { image: ogImage } : {}),
    },
  };
}
