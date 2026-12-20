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

export type CookDeductionRule =
  | 'none'
  | 'per_day_30'
  | 'per_day_month'
  | 'fixed_per_day';

export type CookStatus = 'active' | 'replaced';

export type CookAttendanceStatus = 'present' | 'absent' | 'off';

export type CookPaymentKind = 'advance' | 'salary';

export type CookPaymentMethod = 'cash' | 'bkash' | 'nagad' | 'bank' | 'other';

export type CookSplitMode = 'equal' | 'prorata' | 'room' | 'custom';

export interface CookProfile {
  id: string;
  messId: string;
  name: string;
  monthlySalary: number;
  joinDate: string; // YYYY-MM-DD
  leftDate: string | null; // YYYY-MM-DD when replaced
  weeklyOffDay: number; // 0 (Sun) .. 6 (Sat), default 5 (Fri)
  deductionRule: CookDeductionRule;
  fixedDailyRate: number;
  status: CookStatus;
  note: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  createdAtMs: number;
  updatedBy: string | null;
  updatedAt?: Timestamp | null;
  updatedAtMs: number;
}

/** Manager-only private record — NEVER readable by regular members or outsiders. */
export interface CookPrivateContact {
  cookId: string;
  messId: string;
  phone: string;
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export interface CookAttendanceRecord {
  id: string; // `${date}_${cookId}`
  messId: string;
  cookId: string;
  date: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  status: CookAttendanceStatus;
  note: string;
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export interface CookPaymentRecord {
  id: string;
  messId: string;
  cookId: string;
  cookName: string;
  kind: CookPaymentKind;
  date: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  amount: number;
  method: CookPaymentMethod;
  paidFrom: FixedCostPaidFrom;
  paidByMemberId: string | null;
  fixedCostId: string | null; // Same as id for kind === 'salary', null for kind === 'advance'
  note: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  createdAtMs: number;
  updatedBy: string | null;
  updatedAt?: Timestamp | null;
  updatedAtMs: number;
}

export const COOK_WEEKDAYS: ReadonlyArray<{
  day: number;
  bn: string;
  en: string;
  shortBn: string;
  shortEn: string;
}> = [
  { day: 0, bn: 'রবিবার', en: 'Sunday', shortBn: 'রবি', shortEn: 'Sun' },
  { day: 1, bn: 'সোমবার', en: 'Monday', shortBn: 'সোম', shortEn: 'Mon' },
  { day: 2, bn: 'মঙ্গলবার', en: 'Tuesday', shortBn: 'মঙ্গল', shortEn: 'Tue' },
  { day: 3, bn: 'বুধবার', en: 'Wednesday', shortBn: 'বুধ', shortEn: 'Wed' },
  { day: 4, bn: 'বৃহস্পতিবার', en: 'Thursday', shortBn: 'বৃহ', shortEn: 'Thu' },
  { day: 5, bn: 'শুক্রবার', en: 'Friday', shortBn: 'শুক্র', shortEn: 'Fri' },
  { day: 6, bn: 'শনিবার', en: 'Saturday', shortBn: 'শনি', shortEn: 'Sat' },
];

export const COOK_DEDUCTION_LABELS: Record<CookDeductionRule, { bn: string; en: string }> = {
  none: { bn: 'কাটা হবে না', en: 'No deduction' },
  per_day_30: { bn: 'মাসিক বেতন ÷ 30 দিন', en: 'Salary ÷ 30 days' },
  per_day_month: { bn: 'মাসিক বেতন ÷ মাসের দিন', en: 'Salary ÷ days in month' },
  fixed_per_day: { bn: 'নির্দিষ্ট দৈনিক হার (৳)', en: 'Fixed daily rate (৳)' },
};

export const COOK_PAYMENT_METHOD_LABELS: Record<CookPaymentMethod, { bn: string; en: string }> = {
  cash: { bn: 'নগদ (Cash)', en: 'Cash' },
  bkash: { bn: 'বিকাশ (bKash)', en: 'bKash' },
  nagad: { bn: 'নগদ অ্যাপ (Nagad)', en: 'Nagad' },
  bank: { bn: 'ব্যাংক ট্রান্সফার', en: 'Bank Transfer' },
  other: { bn: 'অন্যান্য', en: 'Other' },
};

export const COOK_SPLIT_LABELS: Record<CookSplitMode, { bn: string; en: string }> = {
  equal: { bn: 'সবার মধ্যে সমান', en: 'Equal (all members)' },
  prorata: { bn: 'থাকার দিন অনুযায়ী', en: 'Pro-rata (days present)' },
  room: { bn: 'রুম ভিত্তিক', en: 'By room' },
  custom: { bn: 'কাস্টম (মোট মিলতে হবে)', en: 'Custom (exact sum)' },
};

export function cookAttendanceDocId(date: string, cookId: string): string {
  return `${date}_${cookId}`;
}

export function getWeekdayName(day: number, lang: AppLanguage): string {
  const found = COOK_WEEKDAYS.find((d) => d.day === day);
  if (!found) return lang === 'en' ? 'Friday' : 'শুক্রবার';
  return lang === 'en' ? found.en : found.bn;
}

/** Deterministic UTC weekday (0=Sun..6=Sat) from YYYY-MM-DD. */
export function getYMDWeekday(ymd: string): number {
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return 0;
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay();
}

export function enumerateYMDRange(startDate: string, endDate: string): string[] {
  const out: string[] = [];
  if (!startDate || !endDate || startDate > endDate) return out;
  const sp = startDate.split('-').map(Number);
  const ep = endDate.split('-').map(Number);
  if (sp.length !== 3 || ep.length !== 3) return out;
  const cur = new Date(Date.UTC(sp[0], sp[1] - 1, sp[2]));
  const end = new Date(Date.UTC(ep[0], ep[1] - 1, ep[2]));
  let guard = 0;
  while (cur <= end && guard < 40) {
    const y = cur.getUTCFullYear();
    const m = String(cur.getUTCMonth() + 1).padStart(2, '0');
    const d = String(cur.getUTCDate()).padStart(2, '0');
    out.push(`${y}-${m}-${d}`);
    cur.setUTCDate(cur.getUTCDate() + 1);
    guard += 1;
  }
  return out;
}

export function computeCookDailyRate(params: {
  monthlySalary: number;
  deductionRule: CookDeductionRule;
  fixedDailyRate: number;
  daysInMonth: number;
}): number {
  const salary = Math.max(0, Number.isFinite(params.monthlySalary) ? params.monthlySalary : 0);
  if (params.deductionRule === 'none') return 0;
  if (params.deductionRule === 'fixed_per_day') {
    const fixed = Number.isFinite(params.fixedDailyRate) ? params.fixedDailyRate : 0;
    return Math.max(0, Math.round(fixed * 100) / 100);
  }
  if (params.deductionRule === 'per_day_month') {
    const d = Math.max(1, Math.round(params.daysInMonth));
    return Math.round((salary / d) * 100) / 100;
  }
  // 'per_day_30'
  return Math.round((salary / 30) * 100) / 100;
}

export interface CookMonthSummary {
  cookId: string;
  monthKey: string;
  daysInMonth: number;
  presentDays: number;
  absentDays: number;
  offDays: number;
  unmarkedDays: number;
  monthlySalary: number;
  dailyRate: number;
  absenceDeduction: number;
  grossPayable: number; // max(0, salary - absenceDeduction)
  totalAdvance: number;
  netPayable: number; // grossPayable - totalAdvance (may be negative on over-advance)
  totalSalaryPaid: number;
  remainingDue: number; // netPayable - totalSalaryPaid
  isEstimated: boolean;
}

export function computeCookMonthSummary(params: {
  cook: CookProfile;
  monthKey: string;
  monthStart: string;
  monthEnd: string;
  attendance: ReadonlyArray<CookAttendanceRecord>;
  payments: ReadonlyArray<CookPaymentRecord>;
  isMonthClosed: boolean;
}): CookMonthSummary {
  const dates = enumerateYMDRange(params.monthStart, params.monthEnd);
  const daysInMonth = Math.max(1, dates.length);
  const attByDate = new Map<string, CookAttendanceStatus>();
  for (const a of params.attendance) {
    if (a.cookId === params.cook.id && a.monthKey === params.monthKey) {
      attByDate.set(a.date, a.status);
    }
  }

  let presentDays = 0;
  let absentDays = 0;
  let offDays = 0;
  let unmarkedDays = 0;
  for (const d of dates) {
    const status = attByDate.get(d);
    if (status === 'present') presentDays += 1;
    else if (status === 'absent') absentDays += 1;
    else if (status === 'off') offDays += 1;
    else if (getYMDWeekday(d) === params.cook.weeklyOffDay) {
      // Weekly off day defaults to off visually without inflating absent count
      unmarkedDays += 1;
    } else {
      unmarkedDays += 1;
    }
  }

  const monthlySalary = roundTaka(Math.max(0, params.cook.monthlySalary));
  const dailyRate = computeCookDailyRate({
    monthlySalary,
    deductionRule: params.cook.deductionRule,
    fixedDailyRate: params.cook.fixedDailyRate,
    daysInMonth,
  });
  const absenceDeduction = roundTaka(absentDays * dailyRate);
  const grossPayable = Math.max(0, monthlySalary - absenceDeduction);

  let totalAdvance = 0;
  let totalSalaryPaid = 0;
  for (const p of params.payments) {
    if (p.cookId !== params.cook.id || p.monthKey !== params.monthKey) continue;
    if (p.kind === 'advance') totalAdvance += roundTaka(p.amount);
    else totalSalaryPaid += roundTaka(p.amount);
  }

  const netPayable = grossPayable - totalAdvance;
  const remainingDue = netPayable - totalSalaryPaid;

  return {
    cookId: params.cook.id,
    monthKey: params.monthKey,
    daysInMonth,
    presentDays,
    absentDays,
    offDays,
    unmarkedDays,
    monthlySalary,
    dailyRate,
    absenceDeduction,
    grossPayable,
    totalAdvance,
    netPayable,
    totalSalaryPaid,
    remainingDue,
    isEstimated: !params.isMonthClosed,
  };
}

export function validateCookProfileInput(params: {
  name: string;
  phone?: string;
  monthlySalary: number;
  joinDate: string;
  weeklyOffDay: number;
  deductionRule: CookDeductionRule;
  fixedDailyRate: number;
  lang?: AppLanguage;
}): string | null {
  const en = params.lang === 'en';
  const name = params.name.trim();
  if (name.length < 2 || name.length > 80) {
    return en
      ? 'Enter cook name (2–80 characters).'
      : 'বুয়ার নাম দিন (2–80 অক্ষর)।';
  }
  if (params.phone !== undefined) {
    const p = params.phone.trim();
    if (p.length > 24 || (p.length > 0 && p.length < 6)) {
      return en
        ? 'Enter a valid phone number or leave it blank.'
        : 'সঠিক ফোন নম্বর দিন অথবা খালি রাখুন।';
    }
  }
  const salary = Number(params.monthlySalary);
  if (!Number.isFinite(salary) || salary < 1 || salary > 1_000_000) {
    return en
      ? 'Enter a valid monthly salary (at least ৳1).'
      : 'সঠিক মাসিক বেতন দিন (কমপক্ষে ৳1)।';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.joinDate)) {
    return en ? 'Select a valid join date.' : 'সঠিক যোগদানের তারিখ নির্বাচন করুন।';
  }
  if (!Number.isInteger(params.weeklyOffDay) || params.weeklyOffDay < 0 || params.weeklyOffDay > 6) {
    return en ? 'Select a valid weekly off day.' : 'সঠিক সাপ্তাহিক ছুটির দিন নির্বাচন করুন।';
  }
  if (params.deductionRule === 'fixed_per_day') {
    const rate = Number(params.fixedDailyRate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100_000) {
      return en
        ? 'Enter a valid daily deduction rate (0 or higher).'
        : 'সঠিক দৈনিক কাটার হার দিন (0 বা তার বেশি)।';
    }
  }
  return null;
}

export interface ComputedCookSalarySplit {
  fixedCostSplitRule: FixedCostSplitRule;
  shares: FixedCostShare[];
  roomAmounts: FixedCostRoomAmount[] | null;
  error: string | null;
}

/**
 * Reuses the existing fixed-cost engine so cook salary splits into হিসাব
 * with EXACT integer Taka sum (Σ shares === amount) and zero double counting.
 */
export function computeCookSalarySplitShares(params: {
  splitMode: CookSplitMode;
  amount: number;
  members: MessMember[];
  rooms: MessRoom[];
  monthStart: string;
  monthEnd: string;
  roomAmounts?: FixedCostRoomAmount[];
  customShares?: FixedCostShare[];
  lang?: AppLanguage;
}): ComputedCookSalarySplit {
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
            ? 'No active members in this mess-month to split salary.'
            : 'এই মাসে বেতন ভাগ করার মতো কোনো সদস্য নেই।'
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
            ? 'No active members in this mess-month to split salary.'
            : 'এই মাসে বেতন ভাগ করার মতো কোনো সদস্য নেই।',
      };
    }
    const allocated = allocateProRataWholeTaka(target, uniform, managerId);
    const shares: FixedCostShare[] = allocated.map((s) => ({
      memberId: s.memberId,
      daysPresent: realDaysById.get(s.memberId) ?? 0,
      share: s.share,
    }));
    // Store as 'custom' so uniform equal split is never reinterpreted as pro-rata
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
  const customCheck = validateCustomFixedCostShares(target, shares);
  return {
    fixedCostSplitRule: 'custom',
    shares,
    roomAmounts: null,
    error: customCheck.valid ? null : customCheck.error,
  };
}

export function buildCookSalaryFixedCostNote(params: {
  cookName: string;
  monthKey: string;
  method: CookPaymentMethod;
  extraNote?: string;
}): string {
  const base = `বুয়ার বেতন (${params.cookName}, ${params.monthKey}, ${COOK_PAYMENT_METHOD_LABELS[params.method].bn})`;
  const extra = (params.extraNote ?? '').trim();
  const combined = extra ? `${base} — ${extra}` : base;
  return combined.slice(0, 200);
}

export function getFriendlyCookError(err: unknown, lang: AppLanguage): string {
  const en = lang === 'en';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (/permission|PERMISSION_DENIED/i.test(msg)) {
    return en
      ? 'Permission denied. Only the mess manager can update cook records and salary.'
      : 'অনুমতি নেই। বুয়ার তথ্য, হাজিরা ও বেতন কেবল মেস ম্যানেজার পরিবর্তন করতে পারবেন।';
  }
  if (/network|offline|unavailable/i.test(msg)) {
    return en
      ? 'Network unavailable. Please try again when online.'
      : 'ইন্টারনেট সংযোগ পাওয়া যায়নি। অনলাইনে এসে আবার চেষ্টা করুন।';
  }
  return en
    ? 'Could not save cook record. Please check all inputs and try again.'
    : 'বুয়ার তথ্য সংরক্ষণ করা যায়নি। সব তথ্য যাচাই করে আবার চেষ্টা করুন।';
}
