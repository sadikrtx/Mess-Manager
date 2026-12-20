import type { Timestamp } from 'firebase/firestore';
import type { AppLanguage } from './i18n';
import { roundTaka } from './bazarEngine';
import {
  allocateProRataWholeTaka,
  computeEqualFixedCostShares,
  computeMemberDaysInMonth,
  computeRoomFixedCostShares,
  findManagerMemberId,
  validateCustomFixedCostShares,
  type FixedCostPaidFrom,
  type FixedCostRoomAmount,
  type FixedCostShare,
  type FixedCostSplitRule,
} from './financeEngine';
import type { MessMember, MessRoom } from './messService';

export type UtilityMeterType = 'electricity' | 'gas' | 'water';
export type UtilityBillInputMode = 'rate' | 'total';
export type UtilitySplitMode = 'equal' | 'prorata' | 'room' | 'custom';

export const UTILITY_METER_TYPES: readonly UtilityMeterType[] = [
  'electricity',
  'gas',
  'water',
];

export const UTILITY_TYPE_META: Record<
  UtilityMeterType,
  {
    bn: string;
    en: string;
    unitBn: string;
    unitEn: string;
    fixedCategory: UtilityMeterType;
    colorHex: string;
  }
> = {
  electricity: {
    bn: 'বিদ্যুৎ',
    en: 'Electricity',
    unitBn: 'ইউনিট',
    unitEn: 'kWh',
    fixedCategory: 'electricity',
    colorHex: '#F97316',
  },
  gas: {
    bn: 'গ্যাস',
    en: 'Gas',
    unitBn: 'ইউনিট',
    unitEn: 'units',
    fixedCategory: 'gas',
    colorHex: '#0B5D3B',
  },
  water: {
    bn: 'পানি',
    en: 'Water',
    unitBn: 'ইউনিট',
    unitEn: 'units',
    fixedCategory: 'water',
    colorHex: '#0284C7',
  },
};

export const UTILITY_SPLIT_LABELS: Record<
  UtilitySplitMode,
  { bn: string; en: string; descBn: string; descEn: string }
> = {
  equal: {
    bn: 'সমান ভাগ',
    en: 'Equal',
    descBn: 'উপস্থিত সবার মধ্যে সমান ভাগ',
    descEn: 'Equal split among present members',
  },
  prorata: {
    bn: 'উপস্থিত দিন অনুযায়ী',
    en: 'Pro-rata days',
    descBn: 'যোগদান/বিদায়ের দিন অনুসারে ভাগ',
    descEn: 'Pro-rata by days present in month',
  },
  room: {
    bn: 'রুম অনুযায়ী',
    en: 'Room-wise',
    descBn: 'আগে রুমের পরিমাণ, পরে সদস্যে ভাগ',
    descEn: 'By room amount, then split inside room',
  },
  custom: {
    bn: 'কাস্টম (মোট সমান)',
    en: 'Custom exact',
    descBn: 'নিজে পরিমাণ দিন, মোট বিলের সমান হবে',
    descEn: 'Enter exact amounts summing to bill',
  },
};

export interface UtilityMeterReading {
  id: string;
  messId: string;
  type: UtilityMeterType;
  date: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  previousReading: number;
  currentReading: number;
  unitsUsed: number;
  unitRate: number;
  totalBill: number;
  inputMode: UtilityBillInputMode;
  photoUrl: string | null;
  splitMode: UtilitySplitMode;
  paidFrom: FixedCostPaidFrom;
  paidByMemberId: string | null;
  fixedCostId: string;
  note: string;
  createdBy: string;
  createdByName: string;
  createdAt?: Timestamp | null;
  createdAtMs: number;
  updatedBy: string | null;
  updatedAt?: Timestamp | null;
  updatedAtMs: number;
}

export function round2(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

export function formatUtilityNumber(val: number): string {
  const n = Number.isFinite(val) ? val : 0;
  const rounded = round2(n);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, '');
}

export function getUtilityLabel(type: UtilityMeterType, lang: AppLanguage): string {
  return lang === 'en' ? UTILITY_TYPE_META[type].en : UTILITY_TYPE_META[type].bn;
}

export function getUtilityUnitLabel(type: UtilityMeterType, lang: AppLanguage): string {
  return lang === 'en' ? UTILITY_TYPE_META[type].unitEn : UTILITY_TYPE_META[type].unitBn;
}

export interface ComputedMeterMath {
  previousReading: number;
  currentReading: number;
  unitsUsed: number;
  unitRate: number;
  totalBill: number;
  inputMode: UtilityBillInputMode;
}

export function validateAndComputeMeterReading(params: {
  previousReading: number;
  currentReading: number;
  inputMode: UtilityBillInputMode;
  unitRate?: number;
  totalBill?: number;
  lang?: AppLanguage;
}): { ok: true; value: ComputedMeterMath } | { ok: false; error: string } {
  const en = params.lang === 'en';
  const prev = Number(params.previousReading);
  const curr = Number(params.currentReading);

  if (!Number.isFinite(prev) || prev < 0 || prev > 10_000_000) {
    return {
      ok: false,
      error: en
        ? 'Enter a valid previous reading (0 or higher).'
        : 'সঠিক আগের রিডিং দিন (0 বা তার বেশি)।',
    };
  }
  if (!Number.isFinite(curr) || curr < 0 || curr > 10_000_000) {
    return {
      ok: false,
      error: en
        ? 'Enter a valid current reading (0 or higher).'
        : 'সঠিক বর্তমান রিডিং দিন (0 বা তার বেশি)।',
    };
  }
  if (curr < prev) {
    return {
      ok: false,
      error: en
        ? 'Current reading cannot be less than previous reading.'
        : 'বর্তমান রিডিং আগের রিডিংয়ের চেয়ে কম হতে পারে না।',
    };
  }

  const unitsUsed = round2(curr - prev);

  if (params.inputMode === 'rate') {
    const rate = Number(params.unitRate);
    if (!Number.isFinite(rate) || rate <= 0 || rate > 100_000) {
      return {
        ok: false,
        error: en
          ? 'Enter a valid unit rate greater than 0.'
          : '0-এর বেশি সঠিক প্রতি ইউনিট দর দিন।',
      };
    }
    const totalBill = roundTaka(unitsUsed * rate);
    if (totalBill < 1) {
      return {
        ok: false,
        error: en
          ? 'Calculated total bill must be at least ৳1. Check readings or rate.'
          : 'হিসাব করা মোট বিল কমপক্ষে ৳1 হতে হবে। রিডিং বা দর যাচাই করুন।',
      };
    }
    if (totalBill > 10_000_000) {
      return {
        ok: false,
        error: en
          ? 'Total bill is too large.'
          : 'মোট বিলের পরিমাণ অতিরিক্ত বড়।',
      };
    }
    return {
      ok: true,
      value: {
        previousReading: round2(prev),
        currentReading: round2(curr),
        unitsUsed,
        unitRate: round2(rate),
        totalBill,
        inputMode: 'rate',
      },
    };
  }

  const billRaw = Number(params.totalBill);
  if (!Number.isFinite(billRaw) || billRaw < 1 || billRaw > 10_000_000) {
    return {
      ok: false,
      error: en
        ? 'Enter a valid total bill (at least ৳1).'
        : 'সঠিক মোট বিল দিন (কমপক্ষে ৳1)।',
    };
  }
  const totalBill = roundTaka(billRaw);
  const unitRate = unitsUsed > 0 ? round2(totalBill / unitsUsed) : 0;

  return {
    ok: true,
    value: {
      previousReading: round2(prev),
      currentReading: round2(curr),
      unitsUsed,
      unitRate,
      totalBill,
      inputMode: 'total',
    },
  };
}

export interface AbnormalJumpResult {
  isAbnormal: boolean;
  avgUnits: number;
  ratio: number;
  percentOver: number;
  message: string | null;
}

/**
 * Compares new unitsUsed against historical readings of the same meter type.
 * Honest: returns isAbnormal=false when there is no prior history baseline.
 */
export function detectAbnormalJump(params: {
  type: UtilityMeterType;
  unitsUsed: number;
  history: ReadonlyArray<UtilityMeterReading>;
  excludeId?: string | null;
  lang?: AppLanguage;
}): AbnormalJumpResult {
  const en = params.lang === 'en';
  const relevant = params.history.filter(
    (r) =>
      r.type === params.type &&
      r.id !== params.excludeId &&
      Number.isFinite(r.unitsUsed) &&
      r.unitsUsed > 0
  );

  if (relevant.length === 0 || params.unitsUsed <= 0) {
    return {
      isAbnormal: false,
      avgUnits: 0,
      ratio: 0,
      percentOver: 0,
      message: null,
    };
  }

  const avgUnits = round2(
    relevant.reduce((acc, r) => acc + r.unitsUsed, 0) / relevant.length
  );
  if (avgUnits <= 0) {
    return {
      isAbnormal: false,
      avgUnits: 0,
      ratio: 0,
      percentOver: 0,
      message: null,
    };
  }

  const ratio = round2(params.unitsUsed / avgUnits);
  const diff = round2(params.unitsUsed - avgUnits);
  const minDiff = params.type === 'electricity' ? 25 : 5;

  if (ratio >= 1.6 && diff >= minDiff) {
    const percentOver = Math.round((ratio - 1) * 100);
    const unitText = getUtilityUnitLabel(params.type, en ? 'en' : 'bn');
    return {
      isAbnormal: true,
      avgUnits,
      ratio,
      percentOver,
      message: en
        ? `Unusual spike: ${formatUtilityNumber(params.unitsUsed)} ${unitText} is ${percentOver}% higher than average (${formatUtilityNumber(avgUnits)} ${unitText}). Please double-check the reading before saving.`
        : `অস্বাভাবিক বৃদ্ধি: ${formatUtilityNumber(params.unitsUsed)} ${unitText} গড় ব্যবহারের (${formatUtilityNumber(avgUnits)} ${unitText}) চেয়ে ${percentOver}% বেশি। সংরক্ষণের আগে রিডিং পুনরায় যাচাই করুন।`,
    };
  }

  return {
    isAbnormal: false,
    avgUnits,
    ratio,
    percentOver: 0,
    message: null,
  };
}

export function getLatestReadingForType(
  history: ReadonlyArray<UtilityMeterReading>,
  type: UtilityMeterType,
  excludeId?: string | null
): UtilityMeterReading | null {
  const matches = history
    .filter((r) => r.type === type && r.id !== excludeId)
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.createdAtMs - a.createdAtMs;
    });
  return matches[0] ?? null;
}

export interface ComputedUtilitySplit {
  /** Maps onto existing fixedCosts.splitRule for single-count Hisab compatibility */
  fixedCostSplitRule: FixedCostSplitRule;
  shares: FixedCostShare[];
  roomAmounts: FixedCostRoomAmount[] | null;
  error: string | null;
}

/**
 * Splits a utility bill into exact integer Taka shares using the existing fixed-cost engine.
 * Guarantees Σ shares === totalBill whenever error === null.
 */
export function computeUtilitySplitShares(params: {
  splitMode: UtilitySplitMode;
  totalBill: number;
  members: MessMember[];
  rooms: MessRoom[];
  monthStart: string;
  monthEnd: string;
  roomAmounts?: FixedCostRoomAmount[];
  customShares?: FixedCostShare[];
  lang?: AppLanguage;
}): ComputedUtilitySplit {
  const lang = params.lang ?? 'bn';
  const target = roundTaka(params.totalBill);
  const managerId = findManagerMemberId(params.members);

  if (params.splitMode === 'prorata') {
    const shares = computeEqualFixedCostShares({
      amount: target,
      members: params.members,
      monthStart: params.monthStart,
      monthEnd: params.monthEnd,
      managerMemberId: managerId,
    });
    if (shares.length === 0) {
      return {
        fixedCostSplitRule: 'equal',
        shares: [],
        roomAmounts: null,
        error:
          lang === 'en'
            ? 'No active members in this mess-month to split the bill.'
            : 'এই মাসে বিল ভাগ করার মতো কোনো সদস্য নেই।',
      };
    }
    return {
      fixedCostSplitRule: 'equal',
      shares,
      roomAmounts: null,
      error: null,
    };
  }

  if (params.splitMode === 'equal') {
    const realDaysById = new Map<string, number>();
    const uniformParticipants: { memberId: string; daysPresent: number }[] = [];
    for (const m of params.members) {
      const realDays = computeMemberDaysInMonth(m, params.monthStart, params.monthEnd);
      if (realDays > 0) {
        realDaysById.set(m.id, realDays);
        uniformParticipants.push({ memberId: m.id, daysPresent: 1 });
      }
    }
    if (uniformParticipants.length === 0) {
      return {
        fixedCostSplitRule: 'custom',
        shares: [],
        roomAmounts: null,
        error:
          lang === 'en'
            ? 'No active members in this mess-month to split the bill.'
            : 'এই মাসে বিল ভাগ করার মতো কোনো সদস্য নেই।',
      };
    }
    const allocated = allocateProRataWholeTaka(target, uniformParticipants, managerId);
    const shares: FixedCostShare[] = allocated.map((s) => ({
      memberId: s.memberId,
      daysPresent: realDaysById.get(s.memberId) ?? 0,
      share: s.share,
    }));
    // Store as 'custom' in fixedCosts so exact equal shares are never misread as pro-rata
    return {
      fixedCostSplitRule: 'custom',
      shares,
      roomAmounts: null,
      error: null,
    };
  }

  if (params.splitMode === 'room') {
    const roomRes = computeRoomFixedCostShares({
      amount: target,
      members: params.members,
      rooms: params.rooms,
      roomAmounts: params.roomAmounts ?? [],
      monthStart: params.monthStart,
      monthEnd: params.monthEnd,
      managerMemberId: managerId,
      lang,
    });
    return {
      fixedCostSplitRule: 'room',
      shares: roomRes.shares,
      roomAmounts: (params.roomAmounts ?? []).map((r) => ({
        roomId: r.roomId,
        amount: roundTaka(r.amount),
      })),
      error: roomRes.error,
    };
  }

  // custom exact-sum
  const custom = params.customShares ?? [];
  const check = validateCustomFixedCostShares(target, custom, lang);
  return {
    fixedCostSplitRule: 'custom',
    shares: custom.map((s) => ({
      memberId: s.memberId,
      daysPresent: Math.max(0, Math.round(s.daysPresent)),
      share: roundTaka(s.share),
    })),
    roomAmounts: null,
    error: check.valid ? null : check.error,
  };
}

export function buildUtilityFixedCostNote(params: {
  type: UtilityMeterType;
  previousReading: number;
  currentReading: number;
  unitsUsed: number;
  unitRate: number;
  splitMode: UtilitySplitMode;
  extraNote?: string;
}): string {
  const label = UTILITY_TYPE_META[params.type].bn;
  const split = UTILITY_SPLIT_LABELS[params.splitMode].bn;
  const base = `মিটার (${label}): ${formatUtilityNumber(params.previousReading)}→${formatUtilityNumber(params.currentReading)} (${formatUtilityNumber(params.unitsUsed)} ইউনিট @ ৳${formatUtilityNumber(params.unitRate)}) · ${split}`;
  const extra = (params.extraNote ?? '').trim();
  return (extra ? `${base} — ${extra}` : base).slice(0, 295);
}

export function getFriendlyUtilityError(err: unknown, lang: AppLanguage): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  const msg =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message ?? '')
      : '';

  if (code.includes('permission-denied') || msg.includes('permission-denied')) {
    return lang === 'en'
      ? 'Only the manager or co-manager can save meter bills in an open month.'
      : 'শুধুমাত্র ম্যানেজার বা সহ-ম্যানেজার খোলা মাসের মিটার বিল সংরক্ষণ করতে পারবেন।';
  }
  if (code.includes('unavailable') || msg.includes('offline')) {
    return lang === 'en'
      ? 'No internet connection right now. Please try again when online.'
      : 'এই মুহূর্তে ইন্টারনেট সংযোগ নেই। অনলাইনে এসে আবার চেষ্টা করুন।';
  }
  return lang === 'en'
    ? 'Could not save the meter bill. Please try again.'
    : 'মিটার বিল সংরক্ষণ করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।';
}
