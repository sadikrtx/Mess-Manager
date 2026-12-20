import type { Timestamp } from 'firebase/firestore';
import { diffDaysYMD, isValidYMD } from './dateUtils';
import {
  ALLOWED_MEAL_WEIGHTS,
  MEAL_LABELS,
  type MealType,
  type MealWeight,
} from './mealEngine';

export interface BangladeshCityOption {
  id: string;
  bn: string;
  en: string;
  apiCity: string;
  aliases: string[];
}

export const BANGLADESH_CITIES: readonly BangladeshCityOption[] = [
  {
    id: 'dhaka',
    bn: 'ঢাকা',
    en: 'Dhaka',
    apiCity: 'Dhaka',
    aliases: [
      'dhaka', 'ঢাকা', 'mirpur', 'মিরপুর', 'dhanmondi', 'ধানমন্ডি', 'uttara', 'উত্তরা',
      'banani', 'বনানী', 'gulshan', 'গুলশান', 'mohammadpur', 'মোহাম্মদপুর', 'badda', 'বাড্ডা',
      'khilgaon', 'খিলগাঁও', 'farmgate', 'ফার্মগেট', 'bashundhara', 'বসুন্ধরা', 'motijheel', 'মতিঝিল',
      'jatrabari', 'যাত্রাবাড়ী', 'rampura', 'রামপুরা', 'moghbazar', 'মগবাজার', 'wari', 'ওয়ারী',
      'shyamoli', 'শ্যামলী', 'azimpur', 'আজিমপুর', 'nilkhet', 'নীলক্ষেত', 'savar', 'সাভার',
    ],
  },
  { id: 'chattogram', bn: 'চট্টগ্রাম', en: 'Chattogram', apiCity: 'Chittagong', aliases: ['chattogram', 'chittagong', 'চট্টগ্রাম', 'ctg', 'nasirabad', 'agrabad', 'halishahar', 'pahartali'] },
  { id: 'rajshahi', bn: 'রাজশাহী', en: 'Rajshahi', apiCity: 'Rajshahi', aliases: ['rajshahi', 'রাজশাহী', 'shaheb bazar', 'boalia'] },
  { id: 'khulna', bn: 'খুলনা', en: 'Khulna', apiCity: 'Khulna', aliases: ['khulna', 'খুলনা', 'sonadanga', 'khalishpur'] },
  { id: 'sylhet', bn: 'সিলেট', en: 'Sylhet', apiCity: 'Sylhet', aliases: ['sylhet', 'সিলেট', 'zindabazar', 'amberkhana'] },
  { id: 'barishal', bn: 'বরিশাল', en: 'Barishal', apiCity: 'Barisal', aliases: ['barishal', 'barisal', 'বরিশাল'] },
  { id: 'rangpur', bn: 'রংপুর', en: 'Rangpur', apiCity: 'Rangpur', aliases: ['rangpur', 'রংপুর'] },
  { id: 'mymensingh', bn: 'ময়মনসিংহ', en: 'Mymensingh', apiCity: 'Mymensingh', aliases: ['mymensingh', 'ময়মনসিংহ'] },
  { id: 'cumilla', bn: 'কুমিল্লা', en: 'Cumilla', apiCity: 'Comilla', aliases: ['cumilla', 'comilla', 'কুমিল্লা'] },
  { id: 'gazipur', bn: 'গাজীপুর', en: 'Gazipur', apiCity: 'Gazipur', aliases: ['gazipur', 'গাজীপুর', 'tongi', 'টঙ্গী'] },
  { id: 'narayanganj', bn: 'নারায়ণগঞ্জ', en: 'Narayanganj', apiCity: 'Narayanganj', aliases: ['narayanganj', 'নারায়ণগঞ্জ'] },
  { id: 'bogura', bn: 'বগুড়া', en: 'Bogura', apiCity: 'Bogra', aliases: ['bogura', 'bogra', 'বগুড়া'] },
  { id: 'coxsbazar', bn: 'কক্সবাজার', en: "Cox's Bazar", apiCity: "Cox's Bazar", aliases: ['cox', 'কক্সবাজার'] },
  { id: 'jashore', bn: 'যশোর', en: 'Jashore', apiCity: 'Jessore', aliases: ['jashore', 'jessore', 'যশোর'] },
  { id: 'dinajpur', bn: 'দিনাজপুর', en: 'Dinajpur', apiCity: 'Dinajpur', aliases: ['dinajpur', 'দিনাজপুর'] },
  { id: 'kushtia', bn: 'কুষ্টিয়া', en: 'Kushtia', apiCity: 'Kushtia', aliases: ['kushtia', 'কুষ্টিয়া'] },
  { id: 'tangail', bn: 'টাঙ্গাইল', en: 'Tangail', apiCity: 'Tangail', aliases: ['tangail', 'টাঙ্গাইল'] },
  { id: 'faridpur', bn: 'ফরিদপুর', en: 'Faridpur', apiCity: 'Faridpur', aliases: ['faridpur', 'ফরিদপুর'] },
  { id: 'noakhali', bn: 'নোয়াখালী', en: 'Noakhali', apiCity: 'Noakhali', aliases: ['noakhali', 'নোয়াখালী'] },
  { id: 'pabna', bn: 'পাবনা', en: 'Pabna', apiCity: 'Pabna', aliases: ['pabna', 'পাবনা'] },
];

export function inferCityFromMessArea(area: string | undefined | null): {
  city: BangladeshCityOption;
  matched: boolean;
} {
  const clean = (area ?? '').trim().toLowerCase();
  if (clean) {
    for (const c of BANGLADESH_CITIES) {
      if (c.aliases.some((alias) => clean.includes(alias.toLowerCase()))) {
        return { city: c, matched: true };
      }
    }
  }
  return { city: BANGLADESH_CITIES[0], matched: false };
}

export type PrayerName = 'Fajr' | 'Sunrise' | 'Dhuhr' | 'Asr' | 'Maghrib' | 'Isha';

export const PRAYER_LABELS: Record<PrayerName, { bn: string; en: string }> = {
  Fajr: { bn: 'ফজর', en: 'Fajr' },
  Sunrise: { bn: 'সূর্যোদয়', en: 'Sunrise' },
  Dhuhr: { bn: 'যোহর', en: 'Dhuhr' },
  Asr: { bn: 'আসর', en: 'Asr' },
  Maghrib: { bn: 'মাগরিব', en: 'Maghrib' },
  Isha: { bn: 'এশা', en: 'Isha' },
};

export interface PrayerTimesSnapshot {
  cityId: string;
  cityBn: string;
  cityEn: string;
  dateYMD: string;
  source: string;
  methodLabel: string;
  timings: Record<PrayerName, string>;
  fetchedAtMs: number;
}

export type PrayerFetchResult =
  | { ok: true; data: PrayerTimesSnapshot }
  | { ok: false; errorBn: string; errorEn: string };

function extractHHMM(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const m = raw.match(/(\d{2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return `${m[1]}:${m[2]}`;
}

/**
 * Fetches live prayer times from Aladhan API (University of Islamic Sciences, Karachi; Hanafi school).
 * Honest contract: NEVER returns fake/placeholder timings if unavailable or offline.
 */
export async function fetchPrayerTimesForCity(
  city: BangladeshCityOption,
  dateYMD: string,
  timeoutMs = 8000
): Promise<PrayerFetchResult> {
  if (!isValidYMD(dateYMD)) {
    return {
      ok: false,
      errorBn: 'সঠিক তারিখ পাওয়া যায়নি।',
      errorEn: 'Invalid date.',
    };
  }
  const [y, m, d] = dateYMD.split('-');
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `https://api.aladhan.com/v1/timingsByCity/${d}-${m}-${y}?city=${encodeURIComponent(
      city.apiCity
    )}&country=Bangladesh&method=1&school=1`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      return {
        ok: false,
        errorBn: `নামাজের সময় এখন পাওয়া যায়নি (সার্ভার স্ট্যাটাস ${res.status})।`,
        errorEn: `Prayer times unavailable right now (HTTP ${res.status}).`,
      };
    }
    const json = (await res.json()) as {
      code?: number;
      data?: { timings?: Record<string, unknown> };
    };
    const rawTimings = json?.data?.timings;
    if (json?.code !== 200 || !rawTimings) {
      return {
        ok: false,
        errorBn: 'এই এলাকার নামাজের সময়সূচি সার্ভার থেকে পাওয়া যায়নি।',
        errorEn: 'Prayer schedule unavailable from source for this city.',
      };
    }
    const parsed: Partial<Record<PrayerName, string>> = {};
    const required: PrayerName[] = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
    for (const k of required) {
      const hhmm = extractHHMM(rawTimings[k]);
      if (!hhmm) {
        return {
          ok: false,
          errorBn: 'সার্ভার থেকে অসম্পূর্ণ নামাজের সময় এসেছে।',
          errorEn: 'Incomplete prayer times received from source.',
        };
      }
      parsed[k] = hhmm;
    }
    return {
      ok: true,
      data: {
        cityId: city.id,
        cityBn: city.bn,
        cityEn: city.en,
        dateYMD,
        source: 'Aladhan API',
        methodLabel: 'Karachi (Hanafi)',
        timings: parsed as Record<PrayerName, string>,
        fetchedAtMs: Date.now(),
      },
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      errorBn: isAbort
        ? 'নামাজের সময় লোড হতে বেশি সময় লেগেছে। ইন্টারনেট যাচাই করে আবার চেষ্টা করুন।'
        : 'নামাজের সময় এখন লোড করা যায়নি (অফলাইন বা নেটওয়ার্ক সমস্যা)।',
      errorEn: isAbort
        ? 'Prayer times request timed out. Check connection and retry.'
        : 'Could not load prayer times right now (offline or network issue).',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export function getNextPrayer(
  timings: Record<PrayerName, string>,
  nowHHMM: string
): { name: PrayerName; time: string; isTomorrow: boolean } {
  const order: PrayerName[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
  for (const name of order) {
    if (timings[name] > nowHHMM) {
      return { name, time: timings[name], isTomorrow: false };
    }
  }
  return { name: 'Fajr', time: timings.Fajr, isTomorrow: true };
}

export interface PrayerReminderPrefs {
  enabled: boolean;
  cityId: string;
  prayers: PrayerName[];
}

const REMINDER_STORAGE_KEY = 'mess_manager_prayer_reminders_v1';

export const DEFAULT_PRAYER_REMINDER_PREFS: PrayerReminderPrefs = {
  enabled: false,
  cityId: 'dhaka',
  prayers: ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'],
};

export function loadPrayerReminderPrefs(): PrayerReminderPrefs {
  try {
    const raw = window.localStorage.getItem(REMINDER_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PRAYER_REMINDER_PREFS };
    const parsed = JSON.parse(raw) as Partial<PrayerReminderPrefs>;
    const validPrayers = Array.isArray(parsed.prayers)
      ? parsed.prayers.filter((p): p is PrayerName =>
          ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'].includes(p)
        )
      : [...DEFAULT_PRAYER_REMINDER_PREFS.prayers];
    const cityExists = BANGLADESH_CITIES.some((c) => c.id === parsed.cityId);
    return {
      enabled: Boolean(parsed.enabled),
      cityId: cityExists && parsed.cityId ? parsed.cityId : 'dhaka',
      prayers: validPrayers.length > 0 ? validPrayers : ['Fajr', 'Maghrib'],
    };
  } catch {
    return { ...DEFAULT_PRAYER_REMINDER_PREFS };
  }
}

export function savePrayerReminderPrefs(prefs: PrayerReminderPrefs): void {
  try {
    window.localStorage.setItem(REMINDER_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota/private-mode storage failure
  }
}

/* ------------------------------------------------------------------ */
/* Bangladesh Public Holidays + Eid Dates (moon-dependent = সম্ভাব্য)  */
/* ------------------------------------------------------------------ */

export interface HolidayEntry {
  id: string;
  date: string;
  titleBn: string;
  titleEn: string;
  category: 'govt' | 'islamic';
  moonDependent: boolean;
}

export interface HolidayYearResult {
  year: number;
  holidays: HolidayEntry[];
  isPartialYear: boolean;
}

const FIXED_BD_HOLIDAYS: ReadonlyArray<{
  mmdd: string;
  slug: string;
  titleBn: string;
  titleEn: string;
}> = [
  { mmdd: '02-21', slug: 'language-day', titleBn: 'শহীদ দিবস ও আন্তর্জাতিক মাতৃভাষা দিবস', titleEn: 'Language Martyrs Day' },
  { mmdd: '03-26', slug: 'independence-day', titleBn: 'স্বাধীনতা ও জাতীয় দিবস', titleEn: 'Independence Day' },
  { mmdd: '04-14', slug: 'pohela-boishakh', titleBn: 'পহেলা বৈশাখ (বাংলা নববর্ষ)', titleEn: 'Pohela Boishakh (Bengali New Year)' },
  { mmdd: '05-01', slug: 'may-day', titleBn: 'মে দিবস (আন্তর্জাতিক শ্রমিক দিবস)', titleEn: 'May Day' },
  { mmdd: '12-16', slug: 'victory-day', titleBn: 'বিজয় দিবস', titleEn: 'Victory Day' },
  { mmdd: '12-25', slug: 'christmas', titleBn: 'যীশু খ্রীষ্টের জন্মদিন (বড়দিন)', titleEn: 'Christmas Day' },
];

const CURATED_ISLAMIC_AND_LUNAR_BD: Record<
  number,
  ReadonlyArray<{ date: string; slug: string; titleBn: string; titleEn: string; category: 'govt' | 'islamic'; moonDependent: boolean }>
> = {
  2025: [
    { date: '2025-02-15', slug: 'shab-e-barat', titleBn: 'শব-ই-বরাত', titleEn: 'Shab-e-Barat', category: 'islamic', moonDependent: true },
    { date: '2025-03-02', slug: 'ramadan-start', titleBn: 'পবিত্র রমজান শুরু', titleEn: 'Ramadan Begins', category: 'islamic', moonDependent: true },
    { date: '2025-03-27', slug: 'shab-e-qadr', titleBn: 'শব-ই-কদর', titleEn: 'Shab-e-Qadr', category: 'islamic', moonDependent: true },
    { date: '2025-03-31', slug: 'eid-ul-fitr', titleBn: 'ঈদুল ফিতর', titleEn: 'Eid-ul-Fitr', category: 'islamic', moonDependent: true },
    { date: '2025-05-11', slug: 'buddha-purnima', titleBn: 'বুদ্ধ পূর্ণিমা', titleEn: 'Buddha Purnima', category: 'govt', moonDependent: true },
    { date: '2025-06-07', slug: 'eid-ul-adha', titleBn: 'ঈদুল আযহা', titleEn: 'Eid-ul-Adha', category: 'islamic', moonDependent: true },
    { date: '2025-07-06', slug: 'ashura', titleBn: 'পবিত্র আশুরা', titleEn: 'Ashura', category: 'islamic', moonDependent: true },
    { date: '2025-08-16', slug: 'janmashtami', titleBn: 'জন্মাষ্টমী', titleEn: 'Janmashtami', category: 'govt', moonDependent: false },
    { date: '2025-09-06', slug: 'miladunnabi', titleBn: 'ঈদ-ই-মিলাদুন্নবী', titleEn: 'Eid-e-Miladunnabi', category: 'islamic', moonDependent: true },
    { date: '2025-10-02', slug: 'durga-puja', titleBn: 'বিজয়া দশমী (দুর্গাপূজা)', titleEn: 'Bijoya Dashami (Durga Puja)', category: 'govt', moonDependent: false },
  ],
  2026: [
    { date: '2026-02-04', slug: 'shab-e-barat', titleBn: 'শব-ই-বরাত', titleEn: 'Shab-e-Barat', category: 'islamic', moonDependent: true },
    { date: '2026-02-19', slug: 'ramadan-start', titleBn: 'পবিত্র রমজান শুরু', titleEn: 'Ramadan Begins', category: 'islamic', moonDependent: true },
    { date: '2026-03-17', slug: 'shab-e-qadr', titleBn: 'শব-ই-কদর', titleEn: 'Shab-e-Qadr', category: 'islamic', moonDependent: true },
    { date: '2026-03-21', slug: 'eid-ul-fitr', titleBn: 'ঈদুল ফিতর', titleEn: 'Eid-ul-Fitr', category: 'islamic', moonDependent: true },
    { date: '2026-05-01', slug: 'buddha-purnima', titleBn: 'বুদ্ধ পূর্ণিমা', titleEn: 'Buddha Purnima', category: 'govt', moonDependent: true },
    { date: '2026-05-28', slug: 'eid-ul-adha', titleBn: 'ঈদুল আযহা', titleEn: 'Eid-ul-Adha', category: 'islamic', moonDependent: true },
    { date: '2026-06-26', slug: 'ashura', titleBn: 'পবিত্র আশুরা', titleEn: 'Ashura', category: 'islamic', moonDependent: true },
    { date: '2026-08-26', slug: 'miladunnabi', titleBn: 'ঈদ-ই-মিলাদুন্নবী', titleEn: 'Eid-e-Miladunnabi', category: 'islamic', moonDependent: true },
    { date: '2026-09-04', slug: 'janmashtami', titleBn: 'জন্মাষ্টমী', titleEn: 'Janmashtami', category: 'govt', moonDependent: false },
    { date: '2026-10-21', slug: 'durga-puja', titleBn: 'বিজয়া দশমী (দুর্গাপূজা)', titleEn: 'Bijoya Dashami (Durga Puja)', category: 'govt', moonDependent: false },
  ],
  2027: [
    { date: '2027-01-24', slug: 'shab-e-barat', titleBn: 'শব-ই-বরাত', titleEn: 'Shab-e-Barat', category: 'islamic', moonDependent: true },
    { date: '2027-02-08', slug: 'ramadan-start', titleBn: 'পবিত্র রমজান শুরু', titleEn: 'Ramadan Begins', category: 'islamic', moonDependent: true },
    { date: '2027-03-06', slug: 'shab-e-qadr', titleBn: 'শব-ই-কদর', titleEn: 'Shab-e-Qadr', category: 'islamic', moonDependent: true },
    { date: '2027-03-10', slug: 'eid-ul-fitr', titleBn: 'ঈদুল ফিতর', titleEn: 'Eid-ul-Fitr', category: 'islamic', moonDependent: true },
    { date: '2027-05-17', slug: 'eid-ul-adha', titleBn: 'ঈদুল আযহা', titleEn: 'Eid-ul-Adha', category: 'islamic', moonDependent: true },
    { date: '2027-05-20', slug: 'buddha-purnima', titleBn: 'বুদ্ধ পূর্ণিমা', titleEn: 'Buddha Purnima', category: 'govt', moonDependent: true },
    { date: '2027-06-15', slug: 'ashura', titleBn: 'পবিত্র আশুরা', titleEn: 'Ashura', category: 'islamic', moonDependent: true },
    { date: '2027-08-15', slug: 'miladunnabi', titleBn: 'ঈদ-ই-মিলাদুন্নবী', titleEn: 'Eid-e-Miladunnabi', category: 'islamic', moonDependent: true },
    { date: '2027-08-25', slug: 'janmashtami', titleBn: 'জন্মাষ্টমী', titleEn: 'Janmashtami', category: 'govt', moonDependent: false },
    { date: '2027-10-10', slug: 'durga-puja', titleBn: 'বিজয়া দশমী (দুর্গাপূজা)', titleEn: 'Bijoya Dashami (Durga Puja)', category: 'govt', moonDependent: false },
  ],
};

export function getBangladeshHolidaysForYear(year: number): HolidayYearResult {
  const fixed: HolidayEntry[] = FIXED_BD_HOLIDAYS.map((h) => ({
    id: `${year}-${h.slug}`,
    date: `${year}-${h.mmdd}`,
    titleBn: h.titleBn,
    titleEn: h.titleEn,
    category: 'govt',
    moonDependent: false,
  }));
  const lunar = CURATED_ISLAMIC_AND_LUNAR_BD[year];
  const merged: HolidayEntry[] = lunar
    ? [
        ...fixed,
        ...lunar.map((h) => ({
          id: `${year}-${h.slug}`,
          date: h.date,
          titleBn: h.titleBn,
          titleEn: h.titleEn,
          category: h.category,
          moonDependent: h.moonDependent,
        })),
      ]
    : fixed;

  merged.sort((a, b) => a.date.localeCompare(b.date));
  return {
    year,
    holidays: merged,
    isPartialYear: !lunar,
  };
}

/* ------------------------------------------------------------------ */
/* Mess Closures (holiday meal-off + bazar/duty skip)                  */
/* ------------------------------------------------------------------ */

export interface MessClosure {
  id: string;
  messId: string;
  title: string;
  startDate: string;
  endDate: string;
  skipBazarDuty: boolean;
  createdBy: string;
  createdByName: string;
  createdAt?: Timestamp | null;
}

export function isDateInClosure(
  dateYMD: string,
  closures: ReadonlyArray<MessClosure>
): MessClosure | null {
  for (const c of closures) {
    if (dateYMD >= c.startDate && dateYMD <= c.endDate) return c;
  }
  return null;
}

export function validateMessClosureInput(params: {
  title: string;
  startDate: string;
  endDate: string;
}): string | null {
  const cleanTitle = params.title.trim();
  if (cleanTitle.length < 2 || cleanTitle.length > 80) {
    return 'ছুটির নাম 2 থেকে 80 অক্ষরের মধ্যে দিন।';
  }
  if (!isValidYMD(params.startDate) || !isValidYMD(params.endDate)) {
    return 'শুরু ও শেষের সঠিক তারিখ নির্বাচন করুন।';
  }
  if (params.endDate < params.startDate) {
    return 'শেষের তারিখ শুরুর তারিখের আগে হতে পারবে না।';
  }
  const span = diffDaysYMD(params.startDate, params.endDate) + 1;
  if (span > 31) {
    return 'একবারে সর্বোচ্চ 31 দিনের ছুটি যোগ করা যাবে।';
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Optional Ramadan Mode (slot rename + manager weights, no হিসাব Δ)  */
/* ------------------------------------------------------------------ */

export interface RamadanSettings {
  enabled: boolean;
  startDate: string | null;
  endDate: string | null;
  sehriLabelBn: string;
  iftarLabelBn: string;
  dinnerLabelBn: string;
  weights: {
    breakfast: MealWeight;
    lunch: MealWeight;
    dinner: MealWeight;
  };
}

export const DEFAULT_RAMADAN_SETTINGS: RamadanSettings = {
  enabled: false,
  startDate: null,
  endDate: null,
  sehriLabelBn: 'সেহরি',
  iftarLabelBn: 'ইফতার',
  dinnerLabelBn: 'রাত',
  weights: {
    breakfast: 1,
    lunch: 1,
    dinner: 1,
  },
};

function sanitizeWeight(val: unknown): MealWeight {
  return typeof val === 'number' &&
    (ALLOWED_MEAL_WEIGHTS as readonly number[]).includes(val)
    ? (val as MealWeight)
    : 1;
}

export function normalizeRamadanSettings(raw: unknown): RamadanSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_RAMADAN_SETTINGS,
      weights: { ...DEFAULT_RAMADAN_SETTINGS.weights },
    };
  }
  const o = raw as Record<string, unknown>;
  const w = (o.weights && typeof o.weights === 'object' ? o.weights : {}) as Record<
    string,
    unknown
  >;
  const startDate =
    typeof o.startDate === 'string' && isValidYMD(o.startDate) ? o.startDate : null;
  const endDate =
    typeof o.endDate === 'string' && isValidYMD(o.endDate) ? o.endDate : null;
  const sehriLabelBn =
    typeof o.sehriLabelBn === 'string' && o.sehriLabelBn.trim()
      ? o.sehriLabelBn.trim().slice(0, 24)
      : 'সেহরি';
  const iftarLabelBn =
    typeof o.iftarLabelBn === 'string' && o.iftarLabelBn.trim()
      ? o.iftarLabelBn.trim().slice(0, 24)
      : 'ইফতার';
  const dinnerLabelBn =
    typeof o.dinnerLabelBn === 'string' && o.dinnerLabelBn.trim()
      ? o.dinnerLabelBn.trim().slice(0, 24)
      : 'রাত';

  return {
    enabled: Boolean(o.enabled),
    startDate,
    endDate,
    sehriLabelBn,
    iftarLabelBn,
    dinnerLabelBn,
    weights: {
      breakfast: sanitizeWeight(w.breakfast),
      lunch: sanitizeWeight(w.lunch),
      dinner: sanitizeWeight(w.dinner),
    },
  };
}

export function isRamadanActiveForDate(
  settings: RamadanSettings | null | undefined,
  dateYMD: string
): boolean {
  if (!settings?.enabled) return false;
  if (settings.startDate && dateYMD < settings.startDate) return false;
  if (settings.endDate && dateYMD > settings.endDate) return false;
  return true;
}

export function getCalendarMealSlotLabel(
  meal: MealType,
  ramadan: RamadanSettings | null | undefined,
  dateYMD: string,
  lang: 'bn' | 'en'
): { full: string; short: string } {
  if (isRamadanActiveForDate(ramadan, dateYMD) && ramadan) {
    if (meal === 'breakfast') {
      return lang === 'en'
        ? { full: 'Sehri', short: 'S' }
        : { full: ramadan.sehriLabelBn || 'সেহরি', short: 'সে' };
    }
    if (meal === 'lunch') {
      return lang === 'en'
        ? { full: 'Iftar', short: 'I' }
        : { full: ramadan.iftarLabelBn || 'ইফতার', short: 'ই' };
    }
    return lang === 'en'
      ? { full: 'Dinner', short: 'D' }
      : { full: ramadan.dinnerLabelBn || 'রাত', short: 'রা' };
  }
  if (lang === 'en') {
    return meal === 'breakfast'
      ? { full: 'Breakfast', short: 'B' }
      : meal === 'lunch'
        ? { full: 'Lunch', short: 'L' }
        : { full: 'Dinner', short: 'D' };
  }
  return MEAL_LABELS[meal];
}

export function getFriendlyCalendarError(err: unknown, fallback: string): string {
  const code = (err as { code?: string })?.code ?? '';
  if (code === 'permission-denied') {
    return 'এই কাজটি করার অনুমতি নেই। শুধুমাত্র সক্রিয় ম্যানেজার পরিবর্তন করতে পারবেন।';
  }
  if (code === 'unavailable') {
    return 'ইন্টারনেট সংযোগ পাওয়া যায়নি। আবার চেষ্টা করুন।';
  }
  const msg = err instanceof Error ? err.message : '';
  return msg || fallback;
}
