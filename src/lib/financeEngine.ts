import type { Timestamp } from 'firebase/firestore';
import {
  addDaysYMD,
  diffDaysYMD,
  isValidMonthKey,
  isValidYMD,
} from './dateUtils';
import {
  formatTaka,
  parseTakaInput,
  roundTaka,
  type BazarEntry,
} from './bazarEngine';
import {
  buildMemberAliasMap,
  type MessMember,
  type MessRoom,
} from './messService';

export type DepositStatus = 'confirmed' | 'void';
export type DepositRequestStatus = 'pending' | 'confirmed' | 'rejected';

export type FixedCostCategory =
  | 'rent'
  | 'gas'
  | 'electricity'
  | 'wifi'
  | 'bua'
  | 'water'
  | 'garbage'
  | 'other';

export type FixedCostPaidFrom = 'fund' | 'manager' | 'member';
export type FixedCostSplitRule = 'equal' | 'room' | 'custom';
export type FixedCostStatus = 'confirmed' | 'draft' | 'void';

export interface DepositEntry {
  id: string;
  memberId: string;
  amount: number;
  date: string; // YYYY-MM-DD (Asia/Dhaka)
  method: string;
  /** Prompt 24: mobile-banking TrxID (optional, stored trimmed+uppercase) */
  trxId?: string | null;
  /** Prompt 24: manager reason when a duplicate TrxID was confirmed anyway */
  duplicateTrxReason?: string | null;
  note: string | null;
  status: DepositStatus;
  createdBy: string;
  createdAt?: Timestamp;
  updatedBy: string | null;
  updatedAt?: Timestamp | null;
  voidReason: string | null;
}

export interface DepositRequestEntry {
  id: string;
  memberId: string;
  amount: number;
  date: string; // YYYY-MM-DD (Asia/Dhaka)
  method: string;
  /** Prompt 24: mobile-banking TrxID (optional) */
  trxId?: string | null;
  note: string | null;
  status: DepositRequestStatus;
  createdBy: string;
  createdAt?: Timestamp;
  decidedBy: string | null;
  decidedAt?: Timestamp | null;
  depositId: string | null;
}

export interface FixedCostShare {
  memberId: string;
  daysPresent: number;
  share: number;
}

export interface FixedCostRoomAmount {
  roomId: string; // actual roomId or NO_ROOM_GROUP_ID
  amount: number;
}

export interface FixedCostEntry {
  id: string;
  category: FixedCostCategory;
  customName: string | null;
  amount: number;
  monthKey: string; // YYYY-MM of mess-month start
  paidFrom: FixedCostPaidFrom;
  paidByMemberId: string | null;
  splitRule: FixedCostSplitRule;
  shares: FixedCostShare[];
  roomAmounts: FixedCostRoomAmount[] | null;
  recurring: boolean;
  status: FixedCostStatus;
  paidDate: string | null;
  note: string | null;
  createdBy: string;
  createdAt?: Timestamp;
  updatedBy: string | null;
  updatedAt?: Timestamp | null;
  voidReason: string | null;
  linkedComplaintId?: string | null;
  linkedComplaintTitle?: string | null;
}

export interface FundBalanceSummary {
  /** Σ confirmed deposits (date <= selectedMonthEnd) */
  totalDeposits: number;
  /** Σ approved fund-source bazar (date <= selectedMonthEnd) */
  totalFundBazar: number;
  /** Σ confirmed fixed costs paidFrom === 'fund' (monthKey <= selectedMonthKey) */
  totalFundFixedCosts: number;
  /** totalDeposits - totalFundBazar - totalFundFixedCosts (can be negative, NEVER clamped) */
  balance: number;
  isNegative: boolean;
  /** Σ confirmed deposits within [selectedMonthStart, selectedMonthEnd] */
  monthDeposits: number;
}

export interface MemberMonthDepositRow {
  member: MessMember;
  monthTotal: number;
  depositCount: number;
}

export interface DepositDateGroup {
  date: string;
  dayTotal: number;
  entries: DepositEntry[];
}

export interface FixedCostCategorySummary {
  category: FixedCostCategory;
  label: string;
  total: number;
  count: number;
}

export interface FixedCostsMonthSummary {
  confirmedTotal: number;
  confirmedCount: number;
  draftCount: number;
  draftTotal: number;
  voidCount: number;
  byCategory: FixedCostCategorySummary[];
}

export const NO_ROOM_GROUP_ID = '__no_room__';

export const FINANCE_CONSTRAINTS = {
  AMOUNT_MAX: 10_000_000,
  METHOD_MIN: 1,
  METHOD_MAX: 60,
  NOTE_MAX: 300,
  VOID_REASON_MAX: 200,
  CUSTOM_NAME_MAX: 80,
  TRX_ID_MAX: 40,
  DUPLICATE_TRX_REASON_MAX: 200,
} as const;

export const DEPOSIT_METHOD_CHIPS = [
  'নগদ',
  'বিকাশ',
  'নগদ (মোবাইল)',
  'রকেট',
  'ব্যাংক',
  'অন্যান্য',
] as const;

export const FIXED_COST_CATEGORIES: readonly {
  id: FixedCostCategory;
  label: string;
}[] = [
  { id: 'rent', label: 'রুম ভাড়া' },
  { id: 'gas', label: 'গ্যাস' },
  { id: 'electricity', label: 'কারেন্ট বিল' },
  { id: 'wifi', label: 'WiFi' },
  { id: 'bua', label: 'বুয়ার বেতন' },
  { id: 'water', label: 'পানি' },
  { id: 'garbage', label: 'ময়লা' },
  { id: 'other', label: 'অন্যান্য' },
] as const;

export const FIXED_COST_CATEGORY_LABELS: Record<FixedCostCategory, string> = {
  rent: 'রুম ভাড়া',
  gas: 'গ্যাস',
  electricity: 'কারেন্ট বিল',
  wifi: 'WiFi',
  bua: 'বুয়ার বেতন',
  water: 'পানি',
  garbage: 'ময়লা',
  other: 'অন্যান্য',
};

export const SPLIT_RULE_LABELS: Record<FixedCostSplitRule, { short: string; full: string }> = {
  equal: { short: 'সবার সমান', full: 'সবার সমান ভাগ' },
  room: { short: 'রুম অনুযায়ী', full: 'রুম অনুযায়ী ভাগ' },
  custom: { short: 'নিজের ভাগ', full: 'নিজে পরিমাণ বসান' },
};

export const PAID_FROM_LABELS: Record<FixedCostPaidFrom, { short: string; full: string }> = {
  fund: { short: 'ফান্ড', full: 'মেস ফান্ড থেকে' },
  manager: { short: 'ম্যানেজারের পকেট', full: 'ম্যানেজারের পকেট থেকে' },
  member: { short: 'সদস্যের পকেট', full: 'সদস্যের পকেট থেকে' },
};

export function getFixedCostCategoryLabel(
  category: FixedCostCategory,
  lang: 'bn' | 'en' = 'bn'
): string {
  if (lang === 'en') {
    switch (category) {
      case 'rent':
        return 'Room rent';
      case 'gas':
        return 'Gas';
      case 'electricity':
        return 'Electricity';
      case 'wifi':
        return 'WiFi';
      case 'bua':
        return 'Bua / Maid';
      case 'water':
        return 'Water';
      case 'garbage':
        return 'Garbage';
      case 'other':
        return 'Other';
    }
  }
  return FIXED_COST_CATEGORY_LABELS[category] ?? 'অন্যান্য';
}

export function getSplitRuleLabel(
  rule: FixedCostSplitRule,
  variant: 'short' | 'full' = 'short',
  lang: 'bn' | 'en' = 'bn'
): string {
  if (lang === 'en') {
    switch (rule) {
      case 'equal':
        return variant === 'full' ? 'Split equally' : 'Equal';
      case 'room':
        return variant === 'full' ? 'Split by room' : 'By room';
      case 'custom':
        return variant === 'full' ? 'Enter custom amounts' : 'Custom';
    }
  }
  return SPLIT_RULE_LABELS[rule][variant];
}

export function getPaidFromLabel(
  paidFrom: FixedCostPaidFrom,
  variant: 'short' | 'full' = 'short',
  lang: 'bn' | 'en' = 'bn'
): string {
  if (lang === 'en') {
    switch (paidFrom) {
      case 'fund':
        return variant === 'full' ? 'From Mess Fund' : 'Fund';
      case 'manager':
        return variant === 'full' ? "From Manager's pocket" : "Manager's pocket";
      case 'member':
        return variant === 'full' ? "From Member's pocket" : "Member's pocket";
    }
  }
  return PAID_FROM_LABELS[paidFrom][variant];
}

export function getDepositMethodLabel(
  method: string,
  lang: 'bn' | 'en' = 'bn'
): string {
  if (lang !== 'en') return method;
  switch (method) {
    case 'নগদ':
      return 'Cash';
    case 'বিকাশ':
      return 'bKash';
    case 'নগদ (মোবাইল)':
      return 'Nagad';
    case 'রকেট':
      return 'Rocket';
    case 'ব্যাংক':
      return 'Bank';
    case 'অন্যান্য':
      return 'Other';
    default:
      return method;
  }
}

export function getFixedCostTitle(
  cost: Pick<FixedCostEntry, 'category' | 'customName'>,
  lang: 'bn' | 'en' = 'bn'
): string {
  if (cost.category === 'other' && cost.customName?.trim()) {
    return cost.customName.trim();
  }
  return getFixedCostCategoryLabel(cost.category, lang);
}

/**
 * Formats signed Taka amounts cleanly, e.g. "-৳1,500" or "৳1,500".
 */
export function formatSignedTaka(amount: number): string {
  const safe = Number.isFinite(amount) ? roundTaka(amount) : 0;
  if (safe < 0) {
    return `-${formatTaka(Math.abs(safe))}`;
  }
  return formatTaka(safe);
}

/**
 * SINGLE shared Fund Balance calculator — used on BOTH হোম card and জমা টাকা summary band
 * so the two screens can never disagree.
 *
 * Formula:
 *   balance = Σ confirmed deposits (date <= monthEnd)
 *           − Σ approved fund-source bazar (date <= monthEnd)
 *           − Σ confirmed fixed costs paidFrom === 'fund' (monthKey <= monthKey)
 *
 * Own-pocket bazar and manager/member-paid fixed costs NEVER reduce fund balance.
 * Pending requests, draft fixed costs, pending bazar, and voided items NEVER count.
 * Negative balance is preserved honestly (NEVER clamped to zero).
 */
export function computeFundBalance(params: {
  deposits: DepositEntry[];
  bazarEntries: BazarEntry[];
  fixedCosts: FixedCostEntry[];
  monthStartDate: string;
  monthEndDate: string;
  monthKey: string;
}): FundBalanceSummary {
  let totalDeposits = 0;
  let monthDeposits = 0;

  for (const dep of params.deposits) {
    if (dep.status !== 'confirmed') continue;
    if (dep.date > params.monthEndDate) continue;
    const amt = Number.isFinite(dep.amount) && dep.amount > 0 ? dep.amount : 0;
    totalDeposits = roundTaka(totalDeposits + amt);
    if (dep.date >= params.monthStartDate && dep.date <= params.monthEndDate) {
      monthDeposits = roundTaka(monthDeposits + amt);
    }
  }

  let totalFundBazar = 0;
  for (const b of params.bazarEntries) {
    if (b.status !== 'approved') continue;
    if (b.source !== 'fund') continue;
    if (b.date > params.monthEndDate) continue;
    const amt = Number.isFinite(b.amount) && b.amount > 0 ? b.amount : 0;
    totalFundBazar = roundTaka(totalFundBazar + amt);
  }

  let totalFundFixedCosts = 0;
  for (const fc of params.fixedCosts) {
    if (fc.status !== 'confirmed') continue;
    if (fc.paidFrom !== 'fund') continue;
    if (fc.monthKey > params.monthKey) continue;
    const amt = Number.isFinite(fc.amount) && fc.amount > 0 ? fc.amount : 0;
    totalFundFixedCosts = roundTaka(totalFundFixedCosts + amt);
  }

  const balance = roundTaka(totalDeposits - totalFundBazar - totalFundFixedCosts);

  return {
    totalDeposits,
    totalFundBazar,
    totalFundFixedCosts,
    balance,
    isNegative: balance < 0,
    monthDeposits,
  };
}

/**
 * Per-member deposit collection summary for a mess-month.
 * Lists all active members (plus any left member who actually deposited in that month),
 * flagging active members with 0 deposit so manager can immediately see "জমা দেননি".
 */
export function computeMemberMonthDeposits(params: {
  members: MessMember[];
  deposits: DepositEntry[];
  monthStartDate: string;
  monthEndDate: string;
}): MemberMonthDepositRow[] {
  const aliasMap = buildMemberAliasMap(params.members);
  const byMember = new Map<string, { total: number; count: number }>();

  for (const dep of params.deposits) {
    if (dep.status !== 'confirmed') continue;
    if (dep.date < params.monthStartDate || dep.date > params.monthEndDate) continue;
    const resolvedMemberId = aliasMap.get(dep.memberId) ?? dep.memberId;
    const prev = byMember.get(resolvedMemberId) ?? { total: 0, count: 0 };
    byMember.set(resolvedMemberId, {
      total: roundTaka(prev.total + dep.amount),
      count: prev.count + 1,
    });
  }

  const rows: MemberMonthDepositRow[] = [];
  for (const member of params.members) {
    const rec = byMember.get(member.id);
    if (member.status === 'active' || (rec && rec.count > 0)) {
      rows.push({
        member,
        monthTotal: rec?.total ?? 0,
        depositCount: rec?.count ?? 0,
      });
    }
  }

  // Sort: unpaid active members or alphabetical? Keep consistent with member list (manager -> members), or unpaid visible clearly
  return rows;
}

/**
 * Groups deposits within a month by date (newest first).
 * `dayTotal` sums ONLY confirmed deposits on that date.
 */
export function groupDepositsByDate(entries: DepositEntry[]): DepositDateGroup[] {
  const byDate = new Map<string, DepositEntry[]>();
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
      if (item.status === 'confirmed') {
        dayTotal = roundTaka(dayTotal + item.amount);
      }
    }

    return { date, dayTotal, entries: list };
  });
}

/* ============================================================================
 * Fixed Cost Split Engine (Equal Pro-Rata, Room Pro-Rata, Custom)
 * ========================================================================== */

/**
 * Computes inclusive days a member was present during [monthStart, monthEnd]
 * using Prompt 3's `joinDate` and `leaveDate`.
 * Example: month 2026-12-01..2026-12-30 (30 days), joined 2026-12-16 -> 15 days.
 */
export function computeMemberDaysInMonth(
  member: Pick<MessMember, 'joinDate' | 'leaveDate'>,
  monthStart: string,
  monthEnd: string
): number {
  const effectiveStart =
    member.joinDate && member.joinDate > monthStart ? member.joinDate : monthStart;
  const effectiveEnd =
    member.leaveDate && member.leaveDate < monthEnd ? member.leaveDate : monthEnd;

  if (effectiveStart > effectiveEnd) {
    return 0;
  }
  return diffDaysYMD(effectiveStart, effectiveEnd) + 1;
}

/**
 * Finds the active manager's memberId from a member list (for rounding remainder absorption).
 */
export function findManagerMemberId(members: MessMember[]): string | null {
  const activeManager = members.find(
    (m) => m.role === 'manager' && m.status === 'active'
  );
  if (activeManager) return activeManager.id;
  const anyManager = members.find((m) => m.role === 'manager');
  return anyManager?.id ?? null;
}

/**
 * Internal helper: allocates `amount` proportionally across participants by `daysPresent`,
 * rounding shares to whole taka and assigning any rounding remainder to `remainderRecipientId`
 * (typically the manager; falls back to the first participant if manager isn't in the group)
 * so Σ shares === amount EXACTLY.
 */
export function allocateProRataWholeTaka(
  amount: number,
  participants: { memberId: string; daysPresent: number }[],
  remainderRecipientId: string | null
): FixedCostShare[] {
  if (participants.length === 0) return [];
  const cleanAmount = roundTaka(amount);
  const totalDays = participants.reduce((acc, p) => acc + p.daysPresent, 0);

  if (cleanAmount <= 0 || totalDays <= 0) {
    return participants.map((p) => ({
      memberId: p.memberId,
      daysPresent: p.daysPresent,
      share: 0,
    }));
  }

  const shares: FixedCostShare[] = participants.map((p) => ({
    memberId: p.memberId,
    daysPresent: p.daysPresent,
    share: Math.round((cleanAmount * p.daysPresent) / totalDays),
  }));

  const currentSum = shares.reduce((acc, s) => acc + s.share, 0);
  const remainder = roundTaka(cleanAmount - currentSum);

  if (remainder !== 0) {
    let targetIdx = remainderRecipientId
      ? shares.findIndex((s) => s.memberId === remainderRecipientId)
      : -1;
    if (targetIdx === -1) {
      targetIdx = 0;
    }
    const candidate = roundTaka(shares[targetIdx].share + remainder);
    if (candidate >= 0) {
      shares[targetIdx].share = candidate;
    } else {
      // Fallback: absorb from largest share so nobody gets negative
      let maxIdx = 0;
      for (let i = 1; i < shares.length; i++) {
        if (shares[i].share > shares[maxIdx].share) maxIdx = i;
      }
      shares[maxIdx].share = roundTaka(shares[maxIdx].share + remainder);
    }
  }

  return shares;
}

/**
 * Split Rule 1: "সবার সমান ভাগ" — equal among all members present in the mess-month,
 * pro-rata by `daysPresent` (join/leave dates). Whole-taka rounded; remainder assigned to manager.
 */
export function computeEqualFixedCostShares(params: {
  amount: number;
  members: MessMember[];
  monthStart: string;
  monthEnd: string;
  managerMemberId?: string | null;
}): FixedCostShare[] {
  const participants = params.members
    .map((m) => ({
      memberId: m.id,
      daysPresent: computeMemberDaysInMonth(m, params.monthStart, params.monthEnd),
    }))
    .filter((p) => p.daysPresent > 0);

  const managerId =
    params.managerMemberId !== undefined
      ? params.managerMemberId
      : findManagerMemberId(params.members);

  return allocateProRataWholeTaka(params.amount, participants, managerId);
}

export interface RoomGroupInfo {
  roomId: string;
  label: string;
  isNoRoomGroup: boolean;
  occupants: { member: MessMember; daysPresent: number }[];
}

/**
 * Builds room groups for the mess-month (all mess rooms + a synthetic "রুম নেই" group
 * whenever any present member has no assigned room — never silently dropping anyone).
 */
export function buildRoomGroupsForMonth(params: {
  members: MessMember[];
  rooms: MessRoom[];
  monthStart: string;
  monthEnd: string;
  lang?: 'bn' | 'en';
}): RoomGroupInfo[] {
  const validRoomIds = new Set(params.rooms.map((r) => r.id));
  const byRoom = new Map<string, { member: MessMember; daysPresent: number }[]>();

  for (const room of params.rooms) {
    byRoom.set(room.id, []);
  }
  const unassigned: { member: MessMember; daysPresent: number }[] = [];

  for (const member of params.members) {
    const daysPresent = computeMemberDaysInMonth(
      member,
      params.monthStart,
      params.monthEnd
    );
    if (daysPresent <= 0) continue;

    if (member.roomId && validRoomIds.has(member.roomId)) {
      byRoom.get(member.roomId)!.push({ member, daysPresent });
    } else {
      unassigned.push({ member, daysPresent });
    }
  }

  const groups: RoomGroupInfo[] = params.rooms.map((room) => ({
    roomId: room.id,
    label: room.name,
    isNoRoomGroup: false,
    occupants: byRoom.get(room.id) ?? [],
  }));

  if (unassigned.length > 0) {
    groups.push({
      roomId: NO_ROOM_GROUP_ID,
      label: params.lang === 'en' ? 'No room' : 'রুম নেই',
      isNoRoomGroup: true,
      occupants: unassigned,
    });
  }

  return groups;
}

/**
 * Split Rule 2: "রুম অনুযায়ী ভাগ" — split by room first using `roomAmounts`, then within each room
 * pro-rata by `daysPresent`. Rounding remainder goes to manager if in that room, else room's first occupant,
 * guaranteeing Σ shares === totalAmount when roomAmounts sum to totalAmount.
 */
export function computeRoomFixedCostShares(params: {
  amount: number;
  members: MessMember[];
  rooms: MessRoom[];
  roomAmounts: FixedCostRoomAmount[];
  monthStart: string;
  monthEnd: string;
  managerMemberId?: string | null;
  lang?: 'bn' | 'en';
}): { shares: FixedCostShare[]; error: string | null } {
  const en = params.lang === 'en';
  const groups = buildRoomGroupsForMonth({
    members: params.members,
    rooms: params.rooms,
    monthStart: params.monthStart,
    monthEnd: params.monthEnd,
    lang: params.lang,
  });

  const amountByRoomId = new Map<string, number>();
  for (const ra of params.roomAmounts) {
    const val = Number.isFinite(ra.amount) && ra.amount >= 0 ? roundTaka(ra.amount) : 0;
    amountByRoomId.set(ra.roomId, val);
  }

  const roomSum = roundTaka(
    groups.reduce((acc, g) => acc + (amountByRoomId.get(g.roomId) ?? 0), 0)
  );
  const target = roundTaka(params.amount);
  const diff = roundTaka(roomSum - target);

  const managerId =
    params.managerMemberId !== undefined
      ? params.managerMemberId
      : findManagerMemberId(params.members);

  const allShares: FixedCostShare[] = [];

  for (const group of groups) {
    const roomAmt = amountByRoomId.get(group.roomId) ?? 0;
    if (roomAmt > 0 && group.occupants.length === 0) {
      return {
        shares: [],
        error: en
          ? `"${group.label}" has no members this month — enter 0 or add members.`
          : `"${group.label}"-এ এই মাসে কোনো সদস্য নেই — পরিমাণ 0 দিন বা সদস্য যোগ করুন।`,
      };
    }

    if (group.occupants.length === 0) continue;

    const roomShares = allocateProRataWholeTaka(
      roomAmt,
      group.occupants.map((o) => ({
        memberId: o.member.id,
        daysPresent: o.daysPresent,
      })),
      managerId
    );
    allShares.push(...roomShares);
  }

  if (diff !== 0) {
    const absLabel = formatTaka(Math.abs(diff));
    return {
      shares: allShares,
      error: en
        ? `Room total mismatch: ${absLabel} ${diff < 0 ? 'short' : 'extra'}`
        : `রুমের মোট মিলছে না: ${absLabel} ${diff < 0 ? 'কম' : 'বেশি'}`,
    };
  }

  return { shares: allShares, error: null };
}

/**
 * Split Rule 3: "নিজে পরিমাণ বসান" — validates custom shares sum EXACTLY to cost amount.
 */
export function validateCustomFixedCostShares(
  totalAmount: number,
  shares: FixedCostShare[],
  lang: 'bn' | 'en' = 'bn'
): { valid: boolean; sum: number; diff: number; error: string | null } {
  const en = lang === 'en';
  let sum = 0;
  for (const s of shares) {
    if (!Number.isFinite(s.share) || s.share < 0) {
      return {
        valid: false,
        sum: 0,
        diff: -totalAmount,
        error: en
          ? 'Member shares cannot be negative.'
          : 'সদস্যের ভাগে ঋণাত্মক সংখ্যা দেওয়া যাবে না।',
      };
    }
    sum = roundTaka(sum + s.share);
  }
  const target = roundTaka(totalAmount);
  const diff = roundTaka(sum - target);

  if (diff !== 0) {
    const absLabel = formatTaka(Math.abs(diff));
    return {
      valid: false,
      sum,
      diff,
      error: en
        ? `Total mismatch: ${absLabel} ${diff < 0 ? 'short' : 'extra'}`
        : `মোট মিলছে না: ${absLabel} ${diff < 0 ? 'কম' : 'বেশি'}`,
    };
  }

  return { valid: true, sum, diff: 0, error: null };
}

/**
 * Computes month summary for Fixed Costs screen.
 * Drafts and voided costs are strictly excluded from `confirmedTotal` and `byCategory`.
 */
export function computeFixedCostsMonthSummary(
  costs: FixedCostEntry[],
  lang: 'bn' | 'en' = 'bn'
): FixedCostsMonthSummary {
  let confirmedTotal = 0;
  let confirmedCount = 0;
  let draftCount = 0;
  let draftTotal = 0;
  let voidCount = 0;

  const catTotals = new Map<FixedCostCategory, { total: number; count: number }>();

  for (const c of costs) {
    const amt = Number.isFinite(c.amount) && c.amount > 0 ? c.amount : 0;
    if (c.status === 'confirmed') {
      confirmedTotal = roundTaka(confirmedTotal + amt);
      confirmedCount += 1;
      const prev = catTotals.get(c.category) ?? { total: 0, count: 0 };
      catTotals.set(c.category, {
        total: roundTaka(prev.total + amt),
        count: prev.count + 1,
      });
    } else if (c.status === 'draft') {
      draftCount += 1;
      draftTotal = roundTaka(draftTotal + amt);
    } else if (c.status === 'void') {
      voidCount += 1;
    }
  }

  const byCategory: FixedCostCategorySummary[] = FIXED_COST_CATEGORIES.filter((cat) =>
    catTotals.has(cat.id)
  ).map((cat) => {
    const rec = catTotals.get(cat.id)!;
    return {
      category: cat.id,
      label: getFixedCostCategoryLabel(cat.id, lang),
      total: rec.total,
      count: rec.count,
    };
  });

  return {
    confirmedTotal,
    confirmedCount,
    draftCount,
    draftTotal,
    voidCount,
    byCategory,
  };
}

/* ============================================================================
 * Form Validators (Bangla & English Errors)
 * ========================================================================== */

export function validateDepositForm(params: {
  memberId: string;
  amountRaw: string;
  date: string;
  method: string;
  todayYMD: string;
  note?: string;
  lang?: 'bn' | 'en';
}): { error: string | null; parsedAmount: number | null } {
  const en = params.lang === 'en';
  if (!params.memberId.trim()) {
    return {
      error: en ? 'Please select which member deposited.' : 'কোন সদস্য জমা দিয়েছেন নির্বাচন করুন।',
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

  if (!isValidYMD(params.date) || params.date > params.todayYMD) {
    return {
      error: en ? 'Future dates are not allowed.' : 'ভবিষ্যতের তারিখ দেওয়া যাবে না।',
      parsedAmount: null,
    };
  }

  const cleanMethod = params.method.trim();
  if (!cleanMethod) {
    return {
      error: en ? 'Please select payment method.' : 'টাকা দেওয়ার মাধ্যম নির্বাচন করুন।',
      parsedAmount: null,
    };
  }
  if (cleanMethod.length > FINANCE_CONSTRAINTS.METHOD_MAX) {
    return {
      error: en ? 'Method name is too long.' : 'মাধ্যমের নাম খুব লম্বা।',
      parsedAmount: null,
    };
  }

  if (params.note && params.note.trim().length > FINANCE_CONSTRAINTS.NOTE_MAX) {
    return {
      error: en ? 'Keep the note within 300 characters.' : 'নোট 300 অক্ষরের মধ্যে রাখুন।',
      parsedAmount: null,
    };
  }

  return { error: null, parsedAmount: parsed.value };
}

export function validateDepositRequestForm(params: {
  amountRaw: string;
  date: string;
  method: string;
  todayYMD: string;
  note?: string;
  lang?: 'bn' | 'en';
}): { error: string | null; parsedAmount: number | null } {
  const en = params.lang === 'en';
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

  const yesterdayYMD = addDaysYMD(params.todayYMD, -1);
  if (!isValidYMD(params.date) || params.date > params.todayYMD) {
    return {
      error: en ? 'Future dates are not allowed.' : 'ভবিষ্যতের তারিখ দেওয়া যাবে না।',
      parsedAmount: null,
    };
  }
  if (params.date !== params.todayYMD && params.date !== yesterdayYMD) {
    return {
      error: en
        ? 'Deposit request date must be today or yesterday.'
        : 'জমা জানানোর তারিখ শুধু আজ বা গতকাল হতে পারে।',
      parsedAmount: null,
    };
  }

  const cleanMethod = params.method.trim();
  if (!cleanMethod) {
    return {
      error: en ? 'Please select payment method.' : 'টাকা দেওয়ার মাধ্যম নির্বাচন করুন।',
      parsedAmount: null,
    };
  }

  if (params.note && params.note.trim().length > FINANCE_CONSTRAINTS.NOTE_MAX) {
    return {
      error: en ? 'Keep the note within 300 characters.' : 'নোট 300 অক্ষরের মধ্যে রাখুন।',
      parsedAmount: null,
    };
  }

  return { error: null, parsedAmount: parsed.value };
}

export function validateFixedCostMeta(params: {
  category: FixedCostCategory;
  customName: string;
  amountRaw: string;
  monthKey: string;
  paidFrom: FixedCostPaidFrom;
  paidByMemberId: string | null;
  paidDate: string;
  todayYMD: string;
  note?: string;
  lang?: 'bn' | 'en';
}): { error: string | null; parsedAmount: number | null } {
  const en = params.lang === 'en';
  if (params.category === 'other' && !params.customName.trim()) {
    return {
      error: en ? 'Please enter expense name.' : 'খরচের নাম লিখুন।',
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

  if (!isValidMonthKey(params.monthKey)) {
    return {
      error: en ? 'Please select a valid month.' : 'সঠিক মাস নির্বাচন করুন।',
      parsedAmount: null,
    };
  }

  if (params.paidFrom === 'member' && !params.paidByMemberId?.trim()) {
    return {
      error: en ? 'Please select which member paid.' : 'কোন সদস্য টাকা দিয়েছেন নির্বাচন করুন।',
      parsedAmount: null,
    };
  }

  if (params.paidDate.trim()) {
    if (!isValidYMD(params.paidDate) || params.paidDate > params.todayYMD) {
      return {
        error: en ? 'Future dates are not allowed.' : 'ভবিষ্যতের তারিখ দেওয়া যাবে না।',
        parsedAmount: null,
      };
    }
  }

  if (params.note && params.note.trim().length > FINANCE_CONSTRAINTS.NOTE_MAX) {
    return {
      error: en ? 'Keep the note within 300 characters.' : 'নোট 300 অক্ষরের মধ্যে রাখুন।',
      parsedAmount: null,
    };
  }

  return { error: null, parsedAmount: parsed.value };
}
