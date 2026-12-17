import type { Timestamp } from 'firebase/firestore';
import {
  addDaysYMD,
  formatDisplayDate,
  formatShortDayMonth,
  isValidHHMM,
  isValidYMD,
  timestampToDhakaYMD,
} from './dateUtils';

import type { InventoryUnit } from './inventoryEngine';

export type BazarSource = 'fund' | 'own';
export type BazarStatus = 'approved' | 'pending' | 'void' | 'rejected';
export type BazarFilter = 'all' | 'fund' | 'own' | 'mine';

export interface BazarStockLink {
  itemId: string;
  itemName: string;
  qty: number;
  unit: InventoryUnit;
}

export interface BazarReminderTimes {
  eveBeforeHHMM: string;
  morningOfHHMM: string;
}

export interface BazarSettings {
  approvalRequired: boolean;
  bookingMultiPerDay: boolean;
  reminderEnabled: boolean;
  reminderTimes: BazarReminderTimes;
}

export interface BazarEntry {
  id: string;
  date: string; // YYYY-MM-DD (Asia/Dhaka)
  memberId: string;
  amount: number;
  items: string;
  source: BazarSource;
  note: string | null;
  receiptUrl: string | null;
  status: BazarStatus;
  createdBy: string;
  createdAt?: Timestamp;
  updatedBy: string | null;
  updatedAt?: Timestamp | null;
  approvedBy: string | null;
  voidReason: string | null;
  stockLinks?: BazarStockLink[];
  stockApplied?: boolean;
}

export interface ShoppingListItem {
  id: string;
  text: string;
  quantityNote: string | null;
  sourceItemId?: string | null;
  suggestedQty?: number | null;
  done: boolean;
  addedBy: string;
  addedByName: string;
  createdAt?: Timestamp;
  doneBy: string | null;
  doneByName: string | null;
  doneAt?: Timestamp | null;
}

export interface BazarMonthSummary {
  /** Sum of APPROVED entries only */
  totalAmount: number;
  /** Sum of APPROVED entries with source === 'fund' */
  fundAmount: number;
  /** Sum of APPROVED entries with source === 'own' */
  ownAmount: number;
  approvedCount: number;
  /** Pending entries (excluded from totalAmount / fundAmount / ownAmount) */
  pendingCount: number;
  pendingAmount: number;
  voidCount: number;
  rejectedCount: number;
}

export interface BazarDateGroup {
  date: string;
  /** Sum of APPROVED entries on this date only */
  dayTotal: number;
  entries: BazarEntry[];
}

export const DEFAULT_BAZAR_SETTINGS: BazarSettings = {
  approvalRequired: false,
  bookingMultiPerDay: false,
  reminderEnabled: true,
  reminderTimes: {
    eveBeforeHHMM: '20:00',
    morningOfHHMM: '07:00',
  },
};

export const BAZAR_CONSTRAINTS = {
  AMOUNT_MAX: 10_000_000,
  ITEMS_MIN: 1,
  ITEMS_MAX: 500,
  NOTE_MAX: 300,
  VOID_REASON_MAX: 200,
  SHOPPING_TEXT_MIN: 1,
  SHOPPING_TEXT_MAX: 150,
  SHOPPING_QTY_MAX: 80,
} as const;

export const QUICK_BAZAR_ITEMS = [
  'চাল',
  'ডাল',
  'তেল',
  'ডিম',
  'মুরগি',
  'মাছ',
  'সবজি',
  'গ্যাস',
] as const;

export const QUICK_BAZAR_ITEMS_EN = [
  'Rice',
  'Lentils',
  'Oil',
  'Eggs',
  'Chicken',
  'Fish',
  'Vegetables',
  'Gas',
] as const;

export function getQuickBazarItems(lang: 'bn' | 'en' = 'bn'): readonly string[] {
  return lang === 'en' ? QUICK_BAZAR_ITEMS_EN : QUICK_BAZAR_ITEMS;
}

export const BAZAR_SOURCE_LABELS: Record<BazarSource, { full: string; short: string }> = {
  fund: { full: 'মেস ফান্ড থেকে', short: 'ফান্ড' },
  own: { full: 'নিজের পকেট থেকে', short: 'নিজের পকেট' },
};

export function getBazarSourceLabel(
  source: BazarSource,
  variant: 'full' | 'short' = 'short',
  lang: 'bn' | 'en' = 'bn'
): string {
  if (lang === 'en') {
    if (source === 'fund') return variant === 'full' ? 'From Mess Fund' : 'Fund';
    return variant === 'full' ? 'From own pocket' : 'Own pocket';
  }
  return BAZAR_SOURCE_LABELS[source][variant];
}

export const BAZAR_STATUS_LABELS: Record<BazarStatus, string> = {
  approved: 'অনুমোদিত',
  pending: 'অপেক্ষমাণ',
  void: 'বাতিল করা হয়েছে',
  rejected: 'বাতিল করা হয়েছে',
};

export function getBazarStatusLabel(
  status: BazarStatus,
  lang: 'bn' | 'en' = 'bn'
): string {
  if (lang === 'en') {
    switch (status) {
      case 'approved':
        return 'Approved';
      case 'pending':
        return 'Pending';
      case 'void':
      case 'rejected':
        return 'Voided';
    }
  }
  return BAZAR_STATUS_LABELS[status];
}

export function roundTaka(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Formats Taka amounts using Latin digits, ৳ prefix, and comma thousand separators (e.g. "৳18,450", "৳1,250.5").
 */
export function formatTaka(amount: number): string {
  const safe = Number.isFinite(amount) ? roundTaka(amount) : 0;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(safe);
  return `৳${formatted}`;
}

/**
 * Normalizes `mess.bazarSettings` safely for existing messes created before Prompt 5.
 */
export function normalizeBazarSettings(raw?: unknown): BazarSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_BAZAR_SETTINGS,
      reminderTimes: { ...DEFAULT_BAZAR_SETTINGS.reminderTimes },
    };
  }
  const obj = raw as Record<string, unknown>;
  const rawTimes =
    obj.reminderTimes && typeof obj.reminderTimes === 'object'
      ? (obj.reminderTimes as Record<string, unknown>)
      : {};
  const eveBeforeHHMM =
    typeof rawTimes.eveBeforeHHMM === 'string' && isValidHHMM(rawTimes.eveBeforeHHMM)
      ? rawTimes.eveBeforeHHMM.trim()
      : DEFAULT_BAZAR_SETTINGS.reminderTimes.eveBeforeHHMM;
  const morningOfHHMM =
    typeof rawTimes.morningOfHHMM === 'string' && isValidHHMM(rawTimes.morningOfHHMM)
      ? rawTimes.morningOfHHMM.trim()
      : DEFAULT_BAZAR_SETTINGS.reminderTimes.morningOfHHMM;

  return {
    approvalRequired: Boolean(obj.approvalRequired),
    bookingMultiPerDay: Boolean(obj.bookingMultiPerDay),
    reminderEnabled:
      typeof obj.reminderEnabled === 'boolean'
        ? obj.reminderEnabled
        : DEFAULT_BAZAR_SETTINGS.reminderEnabled,
    reminderTimes: {
      eveBeforeHHMM,
      morningOfHHMM,
    },
  };
}

/**
 * Parses a user-entered Taka string. Allows up to 2 decimal places, must be > 0 and <= 10,000,000.
 */
export function parseTakaInput(raw: string): {
  value: number | null;
  reason?: 'empty' | 'negative' | 'decimals' | 'max' | 'invalid';
} {
  const cleaned = raw.replace(/,/g, '').replace(/৳/g, '').trim();
  if (!cleaned) {
    return { value: null, reason: 'empty' };
  }
  if (cleaned.startsWith('-')) {
    return { value: null, reason: 'negative' };
  }
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    return { value: null, reason: 'invalid' };
  }
  const parts = cleaned.split('.');
  if (parts.length === 2 && parts[1].length > 2) {
    return { value: null, reason: 'decimals' };
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) {
    return { value: null, reason: 'invalid' };
  }
  if (num > BAZAR_CONSTRAINTS.AMOUNT_MAX) {
    return { value: null, reason: 'max' };
  }
  return { value: roundTaka(num) };
}

/**
 * Sanitizes live amount input text while typing (digits + at most one dot + at most 2 decimals).
 */
export function sanitizeTakaTyping(raw: string): string {
  const stripped = raw.replace(/[^\d.]/g, '');
  const dotIdx = stripped.indexOf('.');
  if (dotIdx === -1) {
    return stripped;
  }
  const intPart = stripped.slice(0, dotIdx);
  const decPart = stripped.slice(dotIdx + 1).replace(/\./g, '').slice(0, 2);
  return `${intPart}.${decPart}`;
}

/**
 * SINGLE shared calculator for month bazar summary — used by Bazar tab summary band and Home card.
 * Only `status === 'approved'` entries count toward totalAmount, fundAmount, and ownAmount.
 * Pending, void, and rejected entries are strictly excluded from financial totals.
 */
export function computeBazarSummary(entries: BazarEntry[]): BazarMonthSummary {
  let fundAmount = 0;
  let ownAmount = 0;
  let approvedCount = 0;
  let pendingCount = 0;
  let pendingAmount = 0;
  let voidCount = 0;
  let rejectedCount = 0;

  for (const entry of entries) {
    const amt = Number.isFinite(entry.amount) && entry.amount > 0 ? entry.amount : 0;
    if (entry.status === 'approved') {
      approvedCount += 1;
      if (entry.source === 'fund') {
        fundAmount = roundTaka(fundAmount + amt);
      } else {
        ownAmount = roundTaka(ownAmount + amt);
      }
    } else if (entry.status === 'pending') {
      pendingCount += 1;
      pendingAmount = roundTaka(pendingAmount + amt);
    } else if (entry.status === 'void') {
      voidCount += 1;
    } else if (entry.status === 'rejected') {
      rejectedCount += 1;
    }
  }

  return {
    totalAmount: roundTaka(fundAmount + ownAmount),
    fundAmount,
    ownAmount,
    approvedCount,
    pendingCount,
    pendingAmount,
    voidCount,
    rejectedCount,
  };
}

/**
 * Filters entries for display list only (never alters the top summary band).
 */
export function filterBazarEntries(
  entries: BazarEntry[],
  filter: BazarFilter,
  myMemberId: string | null
): BazarEntry[] {
  if (filter === 'all') return entries;
  if (filter === 'fund') return entries.filter((e) => e.source === 'fund');
  if (filter === 'own') return entries.filter((e) => e.source === 'own');
  if (filter === 'mine') {
    if (!myMemberId) return [];
    return entries.filter((e) => e.memberId === myMemberId);
  }
  return entries;
}

/**
 * Groups entries by date (`YYYY-MM-DD`, newest date first).
 * Within each date group, sorts entries by createdAt desc.
 * Each group's `dayTotal` sums ONLY `status === 'approved'` entries in that group.
 */
export function groupBazarByDate(entries: BazarEntry[]): BazarDateGroup[] {
  const byDate = new Map<string, BazarEntry[]>();
  for (const entry of entries) {
    const existing = byDate.get(entry.date);
    if (existing) {
      existing.push(entry);
    } else {
      byDate.set(entry.date, [entry]);
    }
  }

  const dates = Array.from(byDate.keys()).sort((a, b) => b.localeCompare(a));

  return dates.map((date) => {
    const list = (byDate.get(date) ?? []).slice().sort((a, b) => {
      const ta = a.createdAt?.toMillis?.() ?? 0;
      const tb = b.createdAt?.toMillis?.() ?? 0;
      if (tb !== ta) return tb - ta;
      return b.id.localeCompare(a.id);
    });

    let dayTotal = 0;
    for (const item of list) {
      if (item.status === 'approved') {
        dayTotal = roundTaka(dayTotal + item.amount);
      }
    }

    return { date, dayTotal, entries: list };
  });
}

/**
 * Formats date group heading: "আজ, 16 Dec" / "Today, 16 Dec", "গতকাল, 15 Dec" / "Yesterday, 15 Dec", or "14 Dec 2026".
 */
export function formatBazarDateGroupLabel(
  dateYMD: string,
  todayYMD: string,
  lang: 'bn' | 'en' = 'bn'
): string {
  if (dateYMD === todayYMD) {
    return `${lang === 'en' ? 'Today' : 'আজ'}, ${formatShortDayMonth(dateYMD)}`;
  }
  if (dateYMD === addDaysYMD(todayYMD, -1)) {
    return `${lang === 'en' ? 'Yesterday' : 'গতকাল'}, ${formatShortDayMonth(dateYMD)}`;
  }
  return formatDisplayDate(dateYMD);
}

/**
 * Determines whether the current user can edit a given bazar entry.
 * Mirrors Firestore rules verbatim:
 * - Left members cannot edit.
 * - Active manager can edit approved or pending entries (not void/rejected).
 * - Regular active member can edit ONLY their own entry on the same Asia/Dhaka creation day,
 *   and only while `pending` if approvalRequired is ON (or while `approved` if OFF).
 */
export function canEditBazarEntry(params: {
  entry: BazarEntry;
  actorUid: string | null;
  isActiveManager: boolean;
  isActiveMember: boolean;
  approvalRequired: boolean;
  todayYMD: string;
}): boolean {
  const { entry, actorUid, isActiveManager, isActiveMember, approvalRequired, todayYMD } = params;
  if (!actorUid || !isActiveMember) return false;

  if (isActiveManager) {
    return entry.status === 'approved' || entry.status === 'pending';
  }

  if (entry.createdBy !== actorUid || entry.memberId !== actorUid) {
    return false;
  }

  const createdDay = timestampToDhakaYMD(entry.createdAt);
  if (createdDay !== todayYMD) {
    return false;
  }

  return approvalRequired ? entry.status === 'pending' : entry.status === 'approved';
}

/**
 * Validates Add/Edit Bazar form inputs and returns a clean error message or null.
 */
export function validateBazarForm(params: {
  memberId: string;
  amountRaw: string;
  items: string;
  date: string;
  todayYMD: string;
  isManager: boolean;
  note?: string;
  lang?: 'bn' | 'en';
}): { error: string | null; parsedAmount: number | null } {
  const en = params.lang === 'en';
  if (!params.memberId.trim()) {
    return {
      error: en ? 'Please select who did the bazar.' : 'কে বাজার করেছেন নির্বাচন করুন।',
      parsedAmount: null,
    };
  }

  const parsed = parseTakaInput(params.amountRaw);
  if (parsed.value === null) {
    if (parsed.reason === 'decimals') {
      return {
        error: en ? 'Enter at most 2 decimal places.' : 'দশমিকের পর সর্বোচ্চ 2 সংখ্যা দিন।',
        parsedAmount: null,
      };
    }
    if (parsed.reason === 'max') {
      return {
        error: en ? 'Amount is too large.' : 'টাকার পরিমাণ খুব বেশি।',
        parsedAmount: null,
      };
    }
    return {
      error: en ? 'Please enter the amount.' : 'টাকার পরিমাণ দিন।',
      parsedAmount: null,
    };
  }

  const cleanItems = params.items.trim();
  if (!cleanItems) {
    return {
      error: en ? 'Please enter what was bought.' : 'কী কিনেছেন লিখুন।',
      parsedAmount: null,
    };
  }
  if (cleanItems.length > BAZAR_CONSTRAINTS.ITEMS_MAX) {
    return {
      error: en ? 'Item list is too long.' : 'আইটেমের তালিকা খুব লম্বা।',
      parsedAmount: null,
    };
  }

  if (!isValidYMD(params.date) || params.date > params.todayYMD) {
    return {
      error: en ? 'Future dates are not allowed.' : 'ভবিষ্যতের তারিখ দেওয়া যাবে না।',
      parsedAmount: null,
    };
  }

  if (!params.isManager) {
    const yesterdayYMD = addDaysYMD(params.todayYMD, -1);
    if (params.date !== params.todayYMD && params.date !== yesterdayYMD) {
      return {
        error: en
          ? 'Members can only add bazar entries for today or yesterday.'
          : 'সদস্যরা শুধু আজ বা গতকালের বাজার যোগ করতে পারবেন।',
        parsedAmount: null,
      };
    }
  }

  if (params.note && params.note.trim().length > BAZAR_CONSTRAINTS.NOTE_MAX) {
    return {
      error: en ? 'Keep the note within 300 characters.' : 'নোট 300 অক্ষরের মধ্যে রাখুন।',
      parsedAmount: null,
    };
  }

  return { error: null, parsedAmount: parsed.value };
}

/**
 * Appends a quick-add chip item to the existing items textarea without overwriting user text.
 */
export function appendQuickBazarItem(current: string, chip: string): string {
  const trimmed = current.trim();
  if (!trimmed) {
    return chip;
  }
  if (trimmed.endsWith(',')) {
    return `${trimmed} ${chip}`;
  }
  return `${trimmed}, ${chip}`;
}

/**
 * Sorts shopping list items: unchecked items first (newest first), checked items sunk to bottom (newest checked first).
 */
export function sortShoppingList(items: ShoppingListItem[]): ShoppingListItem[] {
  return items.slice().sort((a, b) => {
    if (a.done !== b.done) {
      return a.done ? 1 : -1;
    }
    if (a.done && b.done) {
      const da = a.doneAt?.toMillis?.() ?? 0;
      const db = b.doneAt?.toMillis?.() ?? 0;
      if (db !== da) return db - da;
    }
    const ca = a.createdAt?.toMillis?.() ?? 0;
    const cb = b.createdAt?.toMillis?.() ?? 0;
    return cb - ca;
  });
}
