import type { Timestamp } from 'firebase/firestore';
import type { ShoppingListItem } from './bazarEngine';

export type InventoryCategory =
  | 'rice_dal'
  | 'oil_spice'
  | 'eggs_fresh'
  | 'gas_fuel'
  | 'other';

export type InventoryUnit =
  | 'kg'
  | 'liter'
  | 'piece'
  | 'packet'
  | 'cylinder';

export interface InventoryItem {
  id: string;
  messId: string;
  name: string;
  category: InventoryCategory;
  unit: InventoryUnit;
  quantity: number;
  threshold: number;
  approxUnitPrice: number | null;
  lowAlertSent: boolean;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedBy: string;
  updatedByName: string;
  updatedAt?: Timestamp | null;
}

export interface InventoryLog {
  id: string;
  messId: string;
  itemId: string;
  itemName: string;
  direction: 'in' | 'out';
  delta: number;
  previousQty: number;
  nextQty: number;
  unit: InventoryUnit;
  reason: string | null;
  bazarEntryId: string | null;
  actorUid: string;
  actorName: string;
  createdAt?: Timestamp | null;
}

export interface BazarStockLink {
  itemId: string;
  itemName: string;
  qty: number;
  unit: InventoryUnit;
}

export interface LowStockSuggestion {
  item: InventoryItem;
  suggestedQty: number;
  alreadyInList: boolean;
}

export interface StockValueSummary {
  totalApproxValue: number;
  pricedItemsCount: number;
  unpricedItems: InventoryItem[];
  totalItemsCount: number;
}

export const INVENTORY_CONSTRAINTS = {
  NAME_MIN: 1,
  NAME_MAX: 80,
  QTY_MAX: 100_000,
  THRESHOLD_MAX: 10_000,
  UNIT_PRICE_MAX: 1_000_000,
  REASON_MAX: 200,
} as const;

export const INVENTORY_CATEGORIES: ReadonlyArray<{
  id: InventoryCategory;
  bn: string;
  en: string;
}> = [
  { id: 'rice_dal', bn: 'চাল/ডাল জাতীয়', en: 'Rice & Lentils' },
  { id: 'oil_spice', bn: 'তেল/মসলা', en: 'Oil & Spices' },
  { id: 'eggs_fresh', bn: 'ডিম/কাঁচা বাজার', en: 'Eggs & Fresh Produce' },
  { id: 'gas_fuel', bn: 'গ্যাস/জ্বালানি', en: 'Gas & Fuel' },
  { id: 'other', bn: 'অন্যান্য', en: 'Other' },
];

export const INVENTORY_UNITS: ReadonlyArray<{
  id: InventoryUnit;
  bn: string;
  en: string;
}> = [
  { id: 'kg', bn: 'কেজি', en: 'kg' },
  { id: 'liter', bn: 'লিটার', en: 'L' },
  { id: 'piece', bn: 'পিস', en: 'pcs' },
  { id: 'packet', bn: 'প্যাকেট', en: 'pkt' },
  { id: 'cylinder', bn: 'সিলিন্ডার', en: 'cyl' },
];

export interface QuickInventoryPreset {
  name: string;
  category: InventoryCategory;
  unit: InventoryUnit;
  defaultThreshold: number;
}

export const QUICK_INVENTORY_PRESETS: ReadonlyArray<QuickInventoryPreset> = [
  { name: 'চাল', category: 'rice_dal', unit: 'kg', defaultThreshold: 5 },
  { name: 'ডাল', category: 'rice_dal', unit: 'kg', defaultThreshold: 1 },
  { name: 'তেল', category: 'oil_spice', unit: 'liter', defaultThreshold: 1 },
  { name: 'ডিম', category: 'eggs_fresh', unit: 'piece', defaultThreshold: 12 },
  { name: 'আলু', category: 'eggs_fresh', unit: 'kg', defaultThreshold: 2 },
  { name: 'পেঁয়াজ', category: 'eggs_fresh', unit: 'kg', defaultThreshold: 1 },
  { name: 'রসুন', category: 'oil_spice', unit: 'kg', defaultThreshold: 0.5 },
  { name: 'লবণ', category: 'oil_spice', unit: 'packet', defaultThreshold: 1 },
  { name: 'চিনি', category: 'other', unit: 'kg', defaultThreshold: 1 },
  { name: 'গ্যাস সিলিন্ডার', category: 'gas_fuel', unit: 'cylinder', defaultThreshold: 1 },
];

export function getCategoryLabel(
  cat: InventoryCategory,
  lang: 'bn' | 'en' = 'bn'
): string {
  const found = INVENTORY_CATEGORIES.find((c) => c.id === cat);
  if (!found) return lang === 'en' ? 'Other' : 'অন্যান্য';
  return lang === 'en' ? found.en : found.bn;
}

export function getUnitLabel(
  unit: InventoryUnit,
  lang: 'bn' | 'en' = 'bn'
): string {
  const found = INVENTORY_UNITS.find((u) => u.id === unit);
  if (!found) return unit;
  return lang === 'en' ? found.en : found.bn;
}

export function roundQty(val: number): number {
  return Math.round(val * 100) / 100;
}

export function formatQty(qty: number): string {
  if (!Number.isFinite(qty) || qty < 0) return '0';
  const rounded = roundQty(qty);
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(rounded);
}

export function isLowStock(item: Pick<InventoryItem, 'quantity' | 'threshold'>): boolean {
  return item.quantity <= item.threshold;
}

export function computeSuggestedRestockQty(
  item: Pick<InventoryItem, 'quantity' | 'threshold'>
): number {
  const target = roundQty(item.threshold * 2 - item.quantity);
  return Math.max(1, target);
}

export function buildLowStockSuggestions(
  items: ReadonlyArray<InventoryItem>,
  shoppingList: ReadonlyArray<ShoppingListItem>
): LowStockSuggestion[] {
  const openNames = new Set(
    shoppingList
      .filter((s) => !s.done)
      .map((s) => s.text.trim().toLowerCase())
  );
  const openSourceIds = new Set(
    shoppingList
      .filter((s) => !s.done && s.sourceItemId)
      .map((s) => s.sourceItemId as string)
  );

  return items
    .filter((item) => isLowStock(item))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((item) => ({
      item,
      suggestedQty: computeSuggestedRestockQty(item),
      alreadyInList:
        openSourceIds.has(item.id) ||
        openNames.has(item.name.trim().toLowerCase()),
    }));
}

/**
 * Computes manager-only approximate kitchen stock value.
 * Items without a positive unit price are listed under unpricedItems ("দাম দেওয়া হয়নি")
 * and excluded from totalApproxValue (never guessed or invented).
 * Strictly non-financial: never affects Hisab meal rate or settlement totals.
 */
export function computeStockValueSummary(
  items: ReadonlyArray<InventoryItem>
): StockValueSummary {
  let totalApproxValue = 0;
  let pricedItemsCount = 0;
  const unpricedItems: InventoryItem[] = [];

  for (const item of items) {
    if (
      item.approxUnitPrice != null &&
      Number.isFinite(item.approxUnitPrice) &&
      item.approxUnitPrice > 0
    ) {
      pricedItemsCount += 1;
      totalApproxValue =
        Math.round((totalApproxValue + item.quantity * item.approxUnitPrice) * 100) /
        100;
    } else {
      unpricedItems.push(item);
    }
  }

  return {
    totalApproxValue,
    pricedItemsCount,
    unpricedItems,
    totalItemsCount: items.length,
  };
}

export function formatShoppingListWhatsAppText(params: {
  messName: string;
  items: ReadonlyArray<ShoppingListItem>;
  lang?: 'bn' | 'en';
}): string {
  const { messName, items, lang = 'bn' } = params;
  const unchecked = items.filter((i) => !i.done);
  const target = unchecked.length > 0 ? unchecked : items;

  const header =
    lang === 'en'
      ? `Shopping List — ${messName}`
      : `বাজার তালিকা — ${messName}`;

  if (target.length === 0) {
    return header;
  }

  const lines = target.map((item) => {
    const qty = item.quantityNote?.trim();
    return qty ? `• ${item.text} — ${qty}` : `• ${item.text}`;
  });

  const footer =
    lang === 'en'
      ? 'Shared from Mess Manager'
      : 'Mess Manager থেকে পাঠানো হয়েছে';

  return `${header}\n\n${lines.join('\n')}\n\n${footer}`;
}

export function buildBazarItemsSummaryFromShopping(
  items: ReadonlyArray<ShoppingListItem>
): string {
  const parts = items
    .map((item) => {
      const qty = item.quantityNote?.trim();
      return qty ? `${item.text} (${qty})` : item.text;
    })
    .filter(Boolean);
  return parts.join(', ').slice(0, 500);
}

export function getLowStockDismissKey(
  uid: string,
  messId: string,
  todayYMD: string
): string {
  return `mm_low_stock_dismiss_${uid}_${messId}_${todayYMD}`;
}

export function isLowStockBannerDismissedToday(
  uid: string | null | undefined,
  messId: string | null | undefined,
  todayYMD: string
): boolean {
  if (!uid || !messId) return false;
  try {
    return localStorage.getItem(getLowStockDismissKey(uid, messId, todayYMD)) === '1';
  } catch {
    return false;
  }
}

export function dismissLowStockBannerToday(
  uid: string | null | undefined,
  messId: string | null | undefined,
  todayYMD: string
): void {
  if (!uid || !messId) return;
  try {
    localStorage.setItem(getLowStockDismissKey(uid, messId, todayYMD), '1');
  } catch {
    // ignore storage failures
  }
}
