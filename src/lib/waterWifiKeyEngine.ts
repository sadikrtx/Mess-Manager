import type { Timestamp } from 'firebase/firestore';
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
import type { AppLanguage } from './i18n';

export type WaterMotorStatus = 'on' | 'off';

export interface WaterSettings {
  messId: string;
  times: string[]; // HH:MM list, max 8
  rotationMemberIds: string[]; // active member IDs in rotation order
  rotationStartDate: string; // YYYY-MM-DD
  reminderEnabled: boolean;
  note: string;
  updatedBy: string | null;
  updatedAt?: Timestamp | null;
}

export interface WaterMotorLog {
  id: string;
  messId: string;
  date: string; // YYYY-MM-DD
  status: WaterMotorStatus;
  actorUid: string;
  actorMemberId: string;
  actorName: string;
  note: string;
  createdAt?: Timestamp | null;
  createdAtMs: number;
}

/** Active-member-only secret record — strictly denied for left members & outsiders. */
export interface WifiCredentials {
  messId: string;
  ssid: string;
  password: string;
  provider: string;
  packageInfo: string;
  monthlyBill: number;
  updatedBy: string | null;
  updatedAt?: Timestamp | null;
}

export type WifiSplitMode = 'equal' | 'prorata' | 'room' | 'custom';

export interface WifiBillRecord {
  id: string;
  messId: string;
  date: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  amount: number;
  paidFrom: FixedCostPaidFrom;
  paidByMemberId: string | null;
  splitMode: WifiSplitMode;
  fixedCostId: string; // equals id (single-count in হিসাব)
  note: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  createdAtMs: number;
  updatedBy: string | null;
  updatedAt?: Timestamp | null;
}

export type KeyType = 'main' | 'room' | 'gate' | 'other';
export type KeyStatus = 'ok' | 'lost';

export interface MessKeyRecord {
  id: string;
  messId: string;
  label: string;
  keyType: KeyType;
  roomId: string | null;
  holderMemberId: string | null;
  holderName: string;
  status: KeyStatus;
  managerNote: string;
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export type KeyHandoverStatus = 'pending' | 'confirmed' | 'cancelled';

export interface KeyHandoverRecord {
  id: string;
  messId: string;
  keyId: string;
  keyLabel: string;
  fromMemberId: string | null;
  fromName: string;
  toMemberId: string;
  toName: string;
  toUid: string | null;
  status: KeyHandoverStatus;
  note: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  createdAtMs: number;
  confirmedBy: string | null;
  confirmedAt?: Timestamp | null;
}

export const DEFAULT_WATER_SETTINGS: WaterSettings = {
  messId: '',
  times: ['06:30', '13:00', '20:30'],
  rotationMemberIds: [],
  rotationStartDate: '',
  reminderEnabled: true,
  note: '',
  updatedBy: null,
};

export const KEY_TYPE_LABELS: Record<KeyType, { bn: string; en: string }> = {
  main: { bn: 'মূল দরজা', en: 'Main Door' },
  room: { bn: 'রুমের চাবি', en: 'Room Key' },
  gate: { bn: 'গেটের চাবি', en: 'Gate Key' },
  other: { bn: 'অন্যান্য', en: 'Other' },
};

export const WIFI_SPLIT_LABELS: Record<WifiSplitMode, { bn: string; en: string }> = {
  equal: { bn: 'সবার মধ্যে সমান', en: 'Equal (all members)' },
  prorata: { bn: 'থাকার দিন অনুযায়ী', en: 'Pro-rata (days present)' },
  room: { bn: 'রুম ভিত্তিক', en: 'By room' },
  custom: { bn: 'কাস্টম (মোট মিলতে হবে)', en: 'Custom (exact sum)' },
};

const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function parseWaterTimes(raw: string): { times: string[]; error: string | null } {
  const parts = raw
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    return { times: [], error: 'কমপক্ষে একটি সময় দিন (যেমন: 06:30, 13:00, 20:30)।' };
  }
  if (parts.length > 8) {
    return { times: [], error: 'সর্বোচ্চ 8টি সময় দেওয়া যাবে।' };
  }
  const unique: string[] = [];
  for (const p of parts) {
    if (!HHMM_RE.test(p)) {
      return { times: [], error: `সঠিক 24-ঘণ্টা সময় লিখুন (HH:MM): "${p}"` };
    }
    if (!unique.includes(p)) unique.push(p);
  }
  unique.sort();
  return { times: unique, error: null };
}

function diffDaysUTC(startYMD: string, targetYMD: string): number {
  const sp = startYMD.split('-').map(Number);
  const tp = targetYMD.split('-').map(Number);
  if (sp.length !== 3 || tp.length !== 3) return 0;
  const s = Date.UTC(sp[0], sp[1] - 1, sp[2]);
  const t = Date.UTC(tp[0], tp[1] - 1, tp[2]);
  return Math.floor((t - s) / 86_400_000);
}

/** Deterministic daily duty rotation for water motor/tank schedule. */
export function getWaterDutyMemberId(
  settings: Pick<WaterSettings, 'rotationMemberIds' | 'rotationStartDate'>,
  dateYMD: string
): string | null {
  const list = settings.rotationMemberIds.filter(Boolean);
  if (list.length === 0) return null;
  if (!settings.rotationStartDate || !/^\d{4}-\d{2}-\d{2}$/.test(settings.rotationStartDate)) {
    return list[0];
  }
  const delta = diffDaysUTC(settings.rotationStartDate, dateYMD);
  const idx = ((delta % list.length) + list.length) % list.length;
  return list[idx] ?? list[0];
}

export function getNextWaterScheduleTime(times: string[], nowHHMM: string): string | null {
  const valid = times.filter((t) => HHMM_RE.test(t)).sort();
  if (valid.length === 0) return null;
  const upcoming = valid.find((t) => t >= nowHHMM);
  return upcoming ?? valid[0];
}

/**
 * Reuses the existing fixed-cost engine so WiFi bill splits into হিসাব
 * with EXACT integer Taka sum (Σ shares === amount) and zero double counting.
 */
export function computeWifiSplitShares(params: {
  splitMode: WifiSplitMode;
  amount: number;
  members: MessMember[];
  rooms: MessRoom[];
  monthStart: string;
  monthEnd: string;
  roomAmounts?: FixedCostRoomAmount[];
  customShares?: FixedCostShare[];
  lang?: AppLanguage;
}): {
  fixedCostSplitRule: FixedCostSplitRule;
  shares: FixedCostShare[];
  roomAmounts: FixedCostRoomAmount[] | null;
  error: string | null;
} {
  const lang = params.lang ?? 'bn';
  const target = roundTaka(params.amount);
  const managerId = findManagerMemberId(params.members);

  if (params.splitMode === 'prorata') {
    const shares = computeEqualFixedCostShares({
      amount: target,
      members: params.members,
      monthStart: params.monthStart,
      monthEnd: params.monthEnd,
      managerMemberId: managerId,
    });
    return {
      fixedCostSplitRule: 'equal',
      shares,
      roomAmounts: null,
      error:
        shares.length === 0
          ? lang === 'en'
            ? 'No active members in this mess-month to split WiFi bill.'
            : 'এই মাসে WiFi বিল ভাগ করার মতো কোনো সদস্য নেই।'
          : null,
    };
  }

  if (params.splitMode === 'equal') {
    const realDaysById = new Map<string, number>();
    const uniform: { memberId: string; daysPresent: number }[] = [];
    for (const m of params.members) {
      const days = computeMemberDaysInMonth(m, params.monthStart, params.monthEnd);
      if (days <= 0) continue;
      realDaysById.set(m.id, days);
      uniform.push({ memberId: m.id, daysPresent: 1 });
    }
    if (uniform.length === 0) {
      return {
        fixedCostSplitRule: 'custom',
        shares: [],
        roomAmounts: null,
        error:
          lang === 'en'
            ? 'No active members in this mess-month to split WiFi bill.'
            : 'এই মাসে WiFi বিল ভাগ করার মতো কোনো সদস্য নেই।',
      };
    }
    const allocated = allocateProRataWholeTaka(target, uniform, managerId);
    const shares: FixedCostShare[] = allocated.map((s) => ({
      memberId: s.memberId,
      daysPresent: realDaysById.get(s.memberId) ?? 0,
      share: s.share,
    }));
    return {
      fixedCostSplitRule: 'custom',
      shares,
      roomAmounts: null,
      error: null,
    };
  }

  if (params.splitMode === 'room') {
    const result = computeRoomFixedCostShares({
      amount: target,
      roomAmounts: params.roomAmounts ?? [],
      members: params.members,
      rooms: params.rooms,
      monthStart: params.monthStart,
      monthEnd: params.monthEnd,
      managerMemberId: managerId,
    });
    if (result.error) {
      return {
        fixedCostSplitRule: 'room',
        shares: [],
        roomAmounts: params.roomAmounts ?? [],
        error: result.error,
      };
    }
    return {
      fixedCostSplitRule: 'room',
      shares: result.shares,
      roomAmounts: (params.roomAmounts ?? []).map((r) => ({
        roomId: r.roomId,
        amount: roundTaka(r.amount),
      })),
      error: null,
    };
  }

  const shares = (params.customShares ?? []).map((s) => ({
    memberId: s.memberId,
    daysPresent: Math.max(0, Math.round(s.daysPresent)),
    share: roundTaka(s.share),
  }));
  const check = validateCustomFixedCostShares(target, shares);
  return {
    fixedCostSplitRule: 'custom',
    shares,
    roomAmounts: null,
    error: check.valid ? null : check.error,
  };
}

export function buildWifiFixedCostNote(params: {
  monthKey: string;
  provider?: string;
  extraNote?: string;
}): string {
  const base = params.provider?.trim()
    ? `WiFi বিল (${params.provider.trim()}, ${params.monthKey})`
    : `WiFi বিল (${params.monthKey})`;
  const extra = (params.extraNote ?? '').trim();
  return (extra ? `${base} — ${extra}` : base).slice(0, 200);
}

export function getFriendlyOperationsError(err: unknown, lang: AppLanguage): string {
  const en = lang === 'en';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (/permission|PERMISSION_DENIED/i.test(msg)) {
    return en
      ? 'Permission denied. Active mess membership is required (only manager can edit settings).'
      : 'অনুমতি নেই। এই তথ্যের জন্য সক্রিয় মেস সদস্যপদ প্রয়োজন (সেটিংস কেবল ম্যানেজার পরিবর্তন করবেন)।';
  }
  if (/network|offline|unavailable/i.test(msg)) {
    return en
      ? 'Network unavailable. Please try again when online.'
      : 'ইন্টারনেট সংযোগ পাওয়া যায়নি। অনলাইনে এসে আবার চেষ্টা করুন।';
  }
  return en
    ? 'Could not save changes. Please verify your inputs and try again.'
    : 'তথ্য সংরক্ষণ করা যায়নি। সব তথ্য যাচাই করে আবার চেষ্টা করুন।';
}
