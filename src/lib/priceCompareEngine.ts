import type { Timestamp } from 'firebase/firestore';
import type { BazarEntry } from './bazarEngine';
import type { AppLanguage } from './i18n';

export type MarketPriceUnit = 'kg' | 'liter' | 'dozen' | 'piece' | 'pack';

export const MARKET_PRICE_STALE_DAYS = 14;

/** Area-public anonymized price record — ZERO member name, UID, phone, or mess identity. */
export interface MarketPriceEntry {
  id: string;
  area: string;
  itemName: string;
  normalizedItem: string;
  unit: MarketPriceUnit;
  price: number;
  marketName: string;
  date: string; // YYYY-MM-DD
  hidden: boolean;
  reportCount: number;
  createdAt?: Timestamp | null;
  createdAtMs: number;
}

export interface AreaPriceSummary {
  key: string;
  area: string;
  itemName: string;
  normalizedItem: string;
  unit: MarketPriceUnit;
  latestPrice: number;
  latestDate: string;
  latestMarket: string;
  avgPrice: number;
  minPrice: number;
  maxPrice: number;
  count: number;
  isStale: boolean;
  entries: MarketPriceEntry[];
}

export const MARKET_PRICE_UNITS: Record<MarketPriceUnit, { bn: string; en: string }> = {
  kg: { bn: 'কেজি', en: 'kg' },
  liter: { bn: 'লিটার', en: 'liter' },
  dozen: { bn: 'ডজন', en: 'dozen' },
  piece: { bn: 'পিস/টি', en: 'piece' },
  pack: { bn: 'প্যাকেট', en: 'pack' },
};

export function normalizeMarketItemName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 60);
}

export function diffDaysFromToday(dateYMD: string, todayYMD: string): number {
  const dp = dateYMD.split('-').map(Number);
  const tp = todayYMD.split('-').map(Number);
  if (dp.length !== 3 || tp.length !== 3) return 0;
  return Math.floor(
    (Date.UTC(tp[0], tp[1] - 1, tp[2]) - Date.UTC(dp[0], dp[1] - 1, dp[2])) / 86_400_000
  );
}

export function isPriceEntryStale(
  dateYMD: string,
  todayYMD: string,
  staleDays = MARKET_PRICE_STALE_DAYS
): boolean {
  return diffDaysFromToday(dateYMD, todayYMD) > staleDays;
}

/**
 * Extracts unique item name suggestions from the mess's real bazar entries
 * (strips quantities like "5kg", "2 লিটার", "12 পিস").
 */
export function extractBazarItemSuggestions(
  bazarEntries: ReadonlyArray<Pick<BazarEntry, 'items'>>,
  maxCount = 18
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of bazarEntries) {
    if (!entry.items) continue;
    const tokens = entry.items.split(/[,\n;/+]+/);
    for (const raw of tokens) {
      const cleaned = raw
        .replace(/\b\d+(\.\d+)?\s*(kg|g|gm|l|ltr|liter|pc|pcs|dozen|pack|কেজি|গ্রাম|লিটার|পিস|টি|ডজন|প্যাকেট)?\b/gi, '')
        .replace(/[-–—:()]+/g, ' ')
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 40);
      if (cleaned.length < 2) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(cleaned);
      if (out.length >= maxCount) return out;
    }
  }
  return out;
}

/** Groups non-hidden entries by area + normalized item + unit with latest, avg, min/max, and stale flag. */
export function aggregateAreaPrices(params: {
  entries: ReadonlyArray<MarketPriceEntry>;
  todayYMD: string;
  areaFilter?: string;
  search?: string;
}): AreaPriceSummary[] {
  const af = (params.areaFilter ?? '').trim().toLowerCase();
  const q = (params.search ?? '').trim().toLowerCase();
  const buckets = new Map<string, MarketPriceEntry[]>();

  for (const e of params.entries) {
    if (e.hidden) continue;
    if (af && e.area.trim().toLowerCase() !== af) continue;
    if (
      q &&
      !e.itemName.toLowerCase().includes(q) &&
      !e.marketName.toLowerCase().includes(q) &&
      !e.area.toLowerCase().includes(q)
    ) {
      continue;
    }
    const key = `${e.area.toLowerCase()}__${e.normalizedItem}__${e.unit}`;
    const arr = buckets.get(key) ?? [];
    arr.push(e);
    buckets.set(key, arr);
  }

  const summaries: AreaPriceSummary[] = [];
  for (const [key, list] of buckets.entries()) {
    list.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.createdAtMs - a.createdAtMs;
    });
    const latest = list[0];
    const prices = list.map((x) => x.price);
    const avgPrice = Math.round(prices.reduce((s, v) => s + v, 0) / prices.length);
    summaries.push({
      key,
      area: latest.area,
      itemName: latest.itemName,
      normalizedItem: latest.normalizedItem,
      unit: latest.unit,
      latestPrice: latest.price,
      latestDate: latest.date,
      latestMarket: latest.marketName,
      avgPrice,
      minPrice: Math.min(...prices),
      maxPrice: Math.max(...prices),
      count: list.length,
      isStale: isPriceEntryStale(latest.date, params.todayYMD),
      entries: list,
    });
  }

  summaries.sort((a, b) => {
    if (a.latestDate !== b.latestDate) return b.latestDate.localeCompare(a.latestDate);
    return a.itemName.localeCompare(b.itemName);
  });
  return summaries;
}

export function validateMarketPriceInput(params: {
  area: string;
  itemName: string;
  price: number;
  marketName: string;
  date: string;
  todayYMD: string;
  lang?: AppLanguage;
}): string | null {
  const en = params.lang === 'en';
  if (params.area.trim().length < 2 || params.area.trim().length > 60) {
    return en ? 'Enter a valid area name.' : 'সঠিক এলাকার নাম দিন।';
  }
  if (params.itemName.trim().length < 2 || params.itemName.trim().length > 60) {
    return en ? 'Enter a valid item name.' : 'সঠিক পণ্যের নাম দিন।';
  }
  const p = Number(params.price);
  if (!Number.isFinite(p) || p < 1 || p > 100_000) {
    return en ? 'Enter a valid price (৳1–৳100,000).' : 'সঠিক দাম দিন (৳1–৳100,000)।';
  }
  if (params.marketName.trim().length < 2 || params.marketName.trim().length > 80) {
    return en ? 'Enter the market name.' : 'বাজারের নাম দিন।';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.date) || params.date > params.todayYMD) {
    return en ? 'Select a valid date (not in the future).' : 'সঠিক তারিখ নির্বাচন করুন (ভবিষ্যতের নয়)।';
  }
  return null;
}

export function getFriendlyPriceError(err: unknown, lang: AppLanguage): string {
  const en = lang === 'en';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (/permission|PERMISSION_DENIED/i.test(msg)) {
    return en
      ? 'Only active mess members can submit or report market prices.'
      : 'কেবল সক্রিয় মেস সদস্যরা বাজারদর জমা বা রিপোর্ট করতে পারবেন।';
  }
  if (/network|offline|unavailable/i.test(msg)) {
    return en
      ? 'Network unavailable. Please try again when online.'
      : 'ইন্টারনেট সংযোগ পাওয়া যায়নি। অনলাইনে এসে আবার চেষ্টা করুন।';
  }
  return en
    ? 'Could not save market price. Please check your inputs.'
    : 'বাজারদর সংরক্ষণ করা যায়নি। সব তথ্য যাচাই করে আবার চেষ্টা করুন।';
}
