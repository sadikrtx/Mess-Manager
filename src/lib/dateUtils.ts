import type { Timestamp } from 'firebase/firestore';

export const DHAKA_TIMEZONE = 'Asia/Dhaka';

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const BANGLA_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
] as const;

function monthName(month1Based: number, lang?: 'bn' | 'en'): string {
  return lang === 'en'
    ? SHORT_MONTHS[month1Based - 1]
    : BANGLA_MONTHS[month1Based - 1];
}

const BANGLA_WEEKDAYS = [
  'রবিবার',
  'সোমবার',
  'মঙ্গলবার',
  'বুধবার',
  'বৃহস্পতিবার',
  'শুক্রবার',
  'শনিবার',
] as const;

const BANGLA_WEEKDAYS_SHORT = [
  'রবি',
  'সোম',
  'মঙ্গল',
  'বুধ',
  'বৃহ',
  'শুক্র',
  'শনি',
] as const;

const YMD_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const HHMM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * Validates that a string is a real YYYY-MM-DD calendar date (e.g. rejects 2026-02-30).
 */
export function isValidYMD(value?: string | null): value is string {
  if (!value || typeof value !== 'string') return false;
  const match = YMD_PATTERN.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export function isValidHHMM(value?: string | null): value is string {
  if (!value || typeof value !== 'string') return false;
  return HHMM_PATTERN.test(value.trim());
}

/**
 * Returns today's plain calendar date string (YYYY-MM-DD) in Asia/Dhaka timezone.
 * Never depends on the user's browser timezone offset.
 */
export function getTodayDhakaYMD(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: DHAKA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Returns current 24-hour "HH:MM" clock time in Asia/Dhaka timezone.
 */
export function getDhakaNowHHMM(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: DHAKA_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const rawHour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const hour = rawHour === '24' ? '00' : rawHour;
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour}:${minute}`;
}

/**
 * Converts a Firestore Timestamp (or Date) into a plain YYYY-MM-DD date in Asia/Dhaka.
 */
export function timestampToDhakaYMD(ts?: Timestamp | Date | null): string {
  if (!ts) {
    return getTodayDhakaYMD();
  }
  const dateObj =
    ts instanceof Date
      ? ts
      : typeof (ts as Timestamp).toDate === 'function'
        ? (ts as Timestamp).toDate()
        : null;
  if (!dateObj || Number.isNaN(dateObj.getTime())) {
    return getTodayDhakaYMD();
  }
  return getTodayDhakaYMD(dateObj);
}

/**
 * Pure calendar arithmetic on YYYY-MM-DD using UTC midnight (immune to browser timezone/DST).
 */
export function parseYMDParts(ymd: string): { year: number; month: number; day: number } {
  const [y, m, d] = ymd.split('-').map(Number);
  return { year: y, month: m, day: d };
}

export function buildYMD(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function addDaysYMD(ymd: string, deltaDays: number): string {
  const { year, month, day } = parseYMDParts(ymd);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return buildYMD(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function diffDaysYMD(startYMD: string, endYMD: string): number {
  const a = parseYMDParts(startYMD);
  const b = parseYMDParts(endYMD);
  const msA = Date.UTC(a.year, a.month - 1, a.day);
  const msB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((msB - msA) / 86400000);
}

export function listDatesInRange(startYMD: string, endYMD: string): string[] {
  if (!isValidYMD(startYMD) || !isValidYMD(endYMD) || startYMD > endYMD) {
    return [];
  }
  const total = diffDaysYMD(startYMD, endYMD);
  const dates: string[] = [];
  for (let i = 0; i <= total; i++) {
    dates.push(addDaysYMD(startYMD, i));
  }
  return dates;
}

export function getWeekdayIndex(ymd: string): number {
  const { year, month, day } = parseYMDParts(ymd);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function getBanglaWeekday(ymd: string): string {
  if (!isValidYMD(ymd)) return '';
  return BANGLA_WEEKDAYS[getWeekdayIndex(ymd)];
}

export function getBanglaWeekdayShort(ymd: string): string {
  if (!isValidYMD(ymd)) return '';
  return BANGLA_WEEKDAYS_SHORT[getWeekdayIndex(ymd)];
}

/**
 * Formats a plain YYYY-MM-DD string as "15 Dec 2026" without UTC Date parsing shift.
 */
export function formatDisplayDate(ymd?: string | null, lang?: 'bn' | 'en'): string {
  if (!isValidYMD(ymd)) return '';
  const { year, month, day } = parseYMDParts(ymd);
  return `${day} ${monthName(month, lang)} ${year}`;
}

/**
 * Formats a plain YYYY-MM-DD string as "মঙ্গলবার, 16 Dec 2026".
 */
export function formatDateHeaderBangla(ymd?: string | null): string {
  if (!isValidYMD(ymd)) return '';
  return `${getBanglaWeekday(ymd)}, ${formatDisplayDate(ymd)}`;
}

/**
 * Formats a plain YYYY-MM-DD string as "16 Dec".
 */
export function formatShortDayMonth(ymd?: string | null, lang?: 'bn' | 'en'): string {
  if (!isValidYMD(ymd)) return '';
  const { month, day } = parseYMDParts(ymd);
  return `${day} ${monthName(month, lang)}`;
}

/**
 * Formats "HH:MM" into a natural Bangla + Latin 12-hour label (e.g. "রাত 10:00", "সকাল 9:00", "বিকেল 4:00").
 */
export function formatTimeBangla(hhmm: string): string {
  if (!isValidHHMM(hhmm)) return hhmm;
  const [hourStr, minStr] = hhmm.split(':');
  const hour24 = Number(hourStr);
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;

  let period = 'সকাল';
  if (hour24 >= 0 && hour24 < 5) {
    period = 'রাত';
  } else if (hour24 >= 5 && hour24 < 12) {
    period = 'সকাল';
  } else if (hour24 >= 12 && hour24 < 15) {
    period = 'দুপুর';
  } else if (hour24 >= 15 && hour24 < 18) {
    period = 'বিকেল';
  } else if (hour24 >= 18 && hour24 < 20) {
    period = 'সন্ধ্যা';
  } else {
    period = 'রাত';
  }

  return `${period} ${hour12}:${minStr}`;
}

/**
 * Formats a Firestore Timestamp in Asia/Dhaka as "15 Dec 2026".
 */
export function formatTimestampDhakaDate(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') {
    return '';
  }
  return formatDisplayDate(timestampToDhakaYMD(ts));
}

/**
 * Formats a Firestore Timestamp in Asia/Dhaka as "15 Dec, বিকেল 4:30" (or "15 Dec, 4:30 PM" in English).
 */
export function formatTimestampDhakaDateTime(
  ts?: Timestamp | null,
  lang: 'bn' | 'en' = 'bn'
): string {
  if (!ts || typeof ts.toDate !== 'function') {
    return '';
  }
  const dateObj = ts.toDate();
  if (Number.isNaN(dateObj.getTime())) {
    return '';
  }
  const ymd = getTodayDhakaYMD(dateObj);
  const hhmm = getDhakaNowHHMM(dateObj);
  if (lang === 'en') {
    const [hourStr, minStr] = hhmm.split(':');
    const hour24 = Number(hourStr);
    const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
    const suffix = hour24 >= 12 ? 'PM' : 'AM';
    return `${formatShortDayMonth(ymd)}, ${hour12}:${minStr} ${suffix}`;
  }
  return `${formatShortDayMonth(ymd)}, ${formatTimeBangla(hhmm)}`;
}

/**
 * Returns true if the given YYYY-MM-DD date is strictly after today in Asia/Dhaka.
 */
export function isFutureDhakaDate(ymd: string, todayYMD?: string): boolean {
  if (!isValidYMD(ymd)) return false;
  const refToday = todayYMD && isValidYMD(todayYMD) ? todayYMD : getTodayDhakaYMD();
  return ymd > refToday;
}

/**
 * Returns true if plain date `a` is strictly before plain date `b`.
 */
export function isBeforeYMD(a: string, b: string): boolean {
  if (!isValidYMD(a) || !isValidYMD(b)) return false;
  return a < b;
}

export interface MessMonthRange {
  /** YYYY-MM of the mess-month start date — shared across meal, bazar, deposits, fixed costs */
  monthKey: string;
  startDate: string;
  endDate: string;
  label: string;
}

const MONTH_KEY_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isValidMonthKey(value?: string | null): value is string {
  if (!value || typeof value !== 'string') return false;
  return MONTH_KEY_PATTERN.test(value.trim());
}

function addMonthsToYearMonth(
  year: number,
  month: number,
  deltaMonths: number
): { year: number; month: number } {
  const total = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(total / 12);
  const nextMonth = ((total % 12) + 12) % 12 + 1;
  return { year: nextYear, month: nextMonth };
}

/**
 * Computes the mess-month boundary containing `anchorYMD` using the mess's `monthStartDay` (1..28).
 * - If monthStartDay === 1: exact calendar month (e.g. 2026-12-01 .. 2026-12-31, monthKey "2026-12", label "Dec 2026").
 * - If monthStartDay === 5 and anchor is 2026-12-16: 2026-12-05 .. 2027-01-04, monthKey "2026-12".
 * - If monthStartDay === 5 and anchor is 2026-12-03: 2026-11-05 .. 2026-12-04, monthKey "2026-11".
 */
export function getMessMonthRange(
  anchorYMD: string,
  monthStartDay: number
): MessMonthRange {
  const safeStartDay = Math.min(28, Math.max(1, Math.round(monthStartDay || 1)));
  const { year, month, day } = parseYMDParts(anchorYMD);

  const startYM =
    day >= safeStartDay
      ? { year, month }
      : addMonthsToYearMonth(year, month, -1);

  const nextStartYM = addMonthsToYearMonth(startYM.year, startYM.month, 1);

  const startDate = buildYMD(startYM.year, startYM.month, safeStartDay);
  const nextStartDate = buildYMD(nextStartYM.year, nextStartYM.month, safeStartDay);
  const endDate = addDaysYMD(nextStartDate, -1);
  const monthKey = `${startYM.year}-${pad2(startYM.month)}`;

  let label: string;
  if (safeStartDay === 1) {
    label = `${monthName(startYM.month)} ${startYM.year}`;
  } else {
    const endParts = parseYMDParts(endDate);
    if (startYM.year === endParts.year) {
      label = `${safeStartDay} ${monthName(startYM.month)} – ${endParts.day} ${monthName(endParts.month)} ${endParts.year}`;
    } else {
      label = `${safeStartDay} ${monthName(startYM.month)} ${startYM.year} – ${endParts.day} ${monthName(endParts.month)} ${endParts.year}`;
    }
  }

  return { monthKey, startDate, endDate, label };
}

/**
 * Shared mess-month key ("YYYY-MM") used by meal, bazar, deposits, and fixed costs.
 */
export function getMessMonthKey(anchorYMD: string, monthStartDay: number): string {
  return getMessMonthRange(anchorYMD, monthStartDay).monthKey;
}

/**
 * Reconstructs a full MessMonthRange from a stored `monthKey` ("YYYY-MM") and `monthStartDay`.
 */
export function getMessMonthRangeFromKey(
  monthKey: string,
  monthStartDay: number
): MessMonthRange {
  const safeStartDay = Math.min(28, Math.max(1, Math.round(monthStartDay || 1)));
  const match = MONTH_KEY_PATTERN.exec(monthKey);
  if (!match) {
    return getMessMonthRange(getTodayDhakaYMD(), safeStartDay);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  return getMessMonthRange(buildYMD(year, month, safeStartDay), safeStartDay);
}

/**
 * Moves to the previous or next mess-month given a current mess-month `startDate` and `monthStartDay`.
 */
export function shiftMessMonth(
  currentStartDate: string,
  monthStartDay: number,
  deltaMonths: number
): MessMonthRange {
  const safeStartDay = Math.min(28, Math.max(1, Math.round(monthStartDay || 1)));
  const { year, month } = parseYMDParts(currentStartDate);
  const shifted = addMonthsToYearMonth(year, month, deltaMonths);
  const nextAnchor = buildYMD(shifted.year, shifted.month, safeStartDay);
  return getMessMonthRange(nextAnchor, safeStartDay);
}

export function getMonthLabelShort(
  year: number,
  month1Based: number,
  lang?: 'bn' | 'en'
): string {
  return `${monthName(month1Based, lang)} ${year}`;
}

export function formatMonthYearLabel(
  monthKey?: string | null,
  lang?: 'bn' | 'en'
): string {
  if (!monthKey || typeof monthKey !== 'string') return '';
  const match = MONTH_KEY_PATTERN.exec(monthKey.trim());
  if (!match) return monthKey;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return getMonthLabelShort(year, month, lang);
}

export function getDaysInCalendarMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}
