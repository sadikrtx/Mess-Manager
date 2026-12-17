import type { Timestamp } from 'firebase/firestore';
import { getWeekdayIndex, isValidYMD } from './dateUtils';

export type MealSlot = 'breakfast' | 'lunch' | 'dinner';

export type WeekdayKey = 'sat' | 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri';

export interface MenuDay {
  breakfast: string;
  lunch: string;
  dinner: string;
  note: string | null;
}

export type WeeklyMenuDays = Record<WeekdayKey, MenuDay>;

export interface WeeklyMenu {
  messId: string;
  days: WeeklyMenuDays;
  updatedBy: string;
  updatedByName: string;
  updatedAt: Timestamp | null;
}

export interface SpecialMealFlags {
  breakfast: boolean;
  lunch: boolean;
  dinner: boolean;
}

export interface MenuOverride {
  id: string;
  messId: string;
  date: string;
  breakfast: string | null;
  lunch: string | null;
  dinner: string | null;
  specialFlags: SpecialMealFlags;
  note: string | null;
  linkedPollId: string | null;
  updatedBy: string;
  updatedByName: string;
  updatedAt: Timestamp | null;
}

export interface ResolvedDayMenu {
  date: string;
  weekday: WeekdayKey;
  breakfast: string;
  lunch: string;
  dinner: string;
  note: string | null;
  specialFlags: SpecialMealFlags;
  hasOverride: boolean;
  slotOverridden: Record<MealSlot, boolean>;
  linkedPollId: string | null;
}

export type FoodRatingStarKey = '1' | '2' | '3' | '4' | '5';

export interface FoodRatingComment {
  id: string;
  stars: 1 | 2 | 3 | 4 | 5;
  text: string;
  createdDate: string;
}

export interface FoodRatingAggregate {
  id: string;
  messId: string;
  date: string;
  meal: MealSlot;
  menuText: string;
  starCounts: Record<FoodRatingStarKey, number>;
  totalRatings: number;
  sumStars: number;
  average: number;
  recentComments: FoodRatingComment[];
  updatedAt: Timestamp | null;
}

export interface FoodRatingBallot {
  uid: string;
  stars: 1 | 2 | 3 | 4 | 5;
  comment: string | null;
  commentId: string | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export const MENU_CONSTRAINTS = {
  DISH_MAX: 160,
  NOTE_MAX: 200,
  COMMENT_MAX: 200,
  MAX_RECENT_COMMENTS: 30,
} as const;

export const WEEKDAY_ORDER: WeekdayKey[] = [
  'sat',
  'sun',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
];

const JS_DAY_TO_WEEKDAY_KEY: WeekdayKey[] = [
  'sun',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
];

export const WEEKDAY_LABELS: Record<
  WeekdayKey,
  { bn: string; shortBn: string; en: string; shortEn: string }
> = {
  sat: { bn: 'শনিবার', shortBn: 'শনি', en: 'Saturday', shortEn: 'Sat' },
  sun: { bn: 'রবিবার', shortBn: 'রবি', en: 'Sunday', shortEn: 'Sun' },
  mon: { bn: 'সোমবার', shortBn: 'সোম', en: 'Monday', shortEn: 'Mon' },
  tue: { bn: 'মঙ্গলবার', shortBn: 'মঙ্গল', en: 'Tuesday', shortEn: 'Tue' },
  wed: { bn: 'বুধবার', shortBn: 'বুধ', en: 'Wednesday', shortEn: 'Wed' },
  thu: { bn: 'বৃহস্পতিবার', shortBn: 'বৃহ', en: 'Thursday', shortEn: 'Thu' },
  fri: { bn: 'শুক্রবার', shortBn: 'শুক্র', en: 'Friday', shortEn: 'Fri' },
};

export const MEAL_SLOT_LABELS: Record<MealSlot, { bn: string; en: string }> = {
  breakfast: { bn: 'সকাল', en: 'Breakfast' },
  lunch: { bn: 'দুপুর', en: 'Lunch' },
  dinner: { bn: 'রাত', en: 'Dinner' },
};

export function dateToWeekdayKey(dateYMD: string): WeekdayKey {
  if (!isValidYMD(dateYMD)) return 'sat';
  const idx = getWeekdayIndex(dateYMD);
  return JS_DAY_TO_WEEKDAY_KEY[idx] ?? 'sat';
}

export function buildEmptyMenuDay(): MenuDay {
  return {
    breakfast: '',
    lunch: '',
    dinner: '',
    note: null,
  };
}

export function buildEmptyWeeklyMenuDays(): WeeklyMenuDays {
  return {
    sat: buildEmptyMenuDay(),
    sun: buildEmptyMenuDay(),
    mon: buildEmptyMenuDay(),
    tue: buildEmptyMenuDay(),
    wed: buildEmptyMenuDay(),
    thu: buildEmptyMenuDay(),
    fri: buildEmptyMenuDay(),
  };
}

export function getStarterWeeklyMenuPreset(): WeeklyMenuDays {
  return {
    sat: {
      breakfast: 'রুটি ও ডাল ভাজি',
      lunch: 'ভাত, ডাল ও রুই মাছ ভুনা',
      dinner: 'ভাত ও ডিম ভুনা',
      note: null,
    },
    sun: {
      breakfast: 'ভুনা খিচুড়ি ও ডিম ভাজি',
      lunch: 'ভাত, ডাল ও দেশি মুরগি',
      dinner: 'ভাত ও আলু ভর্তা, ডাল',
      note: null,
    },
    mon: {
      breakfast: 'পরোটা ও সবজি',
      lunch: 'ভাত, ডাল ও তেলাপিয়া মাছ',
      dinner: 'ভাত ও সবজি ভাজি, ডিম',
      note: null,
    },
    tue: {
      breakfast: 'রুটি ও ডিম অমলেট',
      lunch: 'ভাত, ডাল ও মুরগির ঝোল',
      dinner: 'ভাত ও ছোট মাছ ভাজি',
      note: null,
    },
    wed: {
      breakfast: 'খিচুড়ি ও আচার',
      lunch: 'ভাত, ডাল ও পাঙ্গাস মাছ',
      dinner: 'ভাত, শাক ও ডিম কারি',
      note: null,
    },
    thu: {
      breakfast: 'পরোটা ও ডাল ভুনা',
      lunch: 'ভাত, ডাল ও সোনালি মুরগি',
      dinner: 'ভাত ও ভর্তা, ডিম ভুনা',
      note: null,
    },
    fri: {
      breakfast: 'সাদা খিচুড়ি ও ডিম',
      lunch: 'পোলাও ও খাসির/গরুর মাংস বা রোস্ট',
      dinner: 'ভাত, সবজি ও ডাল',
      note: 'জুমার দিনের স্পেশাল দুপুর',
    },
  };
}

export function normalizeMenuDay(raw?: Partial<MenuDay> | null): MenuDay {
  const cleanStr = (v: unknown, max: number) =>
    typeof v === 'string' ? v.trim().slice(0, max) : '';
  const cleanNote = (v: unknown) => {
    if (typeof v !== 'string') return null;
    const trimmed = v.trim().slice(0, MENU_CONSTRAINTS.NOTE_MAX);
    return trimmed.length > 0 ? trimmed : null;
  };
  return {
    breakfast: cleanStr(raw?.breakfast, MENU_CONSTRAINTS.DISH_MAX),
    lunch: cleanStr(raw?.lunch, MENU_CONSTRAINTS.DISH_MAX),
    dinner: cleanStr(raw?.dinner, MENU_CONSTRAINTS.DISH_MAX),
    note: cleanNote(raw?.note),
  };
}

export function normalizeWeeklyMenuDays(
  raw?: Partial<Record<WeekdayKey, Partial<MenuDay>>> | null
): WeeklyMenuDays {
  return {
    sat: normalizeMenuDay(raw?.sat),
    sun: normalizeMenuDay(raw?.sun),
    mon: normalizeMenuDay(raw?.mon),
    tue: normalizeMenuDay(raw?.tue),
    wed: normalizeMenuDay(raw?.wed),
    thu: normalizeMenuDay(raw?.thu),
    fri: normalizeMenuDay(raw?.fri),
  };
}

export function hasAnyMenuContent(days?: WeeklyMenuDays | null): boolean {
  if (!days) return false;
  return WEEKDAY_ORDER.some((key) => {
    const d = days[key];
    return Boolean(
      d?.breakfast?.trim() || d?.lunch?.trim() || d?.dinner?.trim() || d?.note?.trim()
    );
  });
}

export function resolveDayMenu(
  dateYMD: string,
  weeklyMenu: WeeklyMenu | null,
  override: MenuOverride | null
): ResolvedDayMenu {
  const weekday = dateToWeekdayKey(dateYMD);
  const baseDay = weeklyMenu?.days?.[weekday] ?? buildEmptyMenuDay();

  const ovBreakfast =
    override && typeof override.breakfast === 'string' && override.breakfast.trim().length > 0
      ? override.breakfast.trim()
      : null;
  const ovLunch =
    override && typeof override.lunch === 'string' && override.lunch.trim().length > 0
      ? override.lunch.trim()
      : null;
  const ovDinner =
    override && typeof override.dinner === 'string' && override.dinner.trim().length > 0
      ? override.dinner.trim()
      : null;

  const specialFlags: SpecialMealFlags = {
    breakfast: Boolean(override?.specialFlags?.breakfast),
    lunch: Boolean(override?.specialFlags?.lunch),
    dinner: Boolean(override?.specialFlags?.dinner),
  };

  const hasOverride = Boolean(
    override &&
      (ovBreakfast !== null ||
        ovLunch !== null ||
        ovDinner !== null ||
        Boolean(override.note) ||
        specialFlags.breakfast ||
        specialFlags.lunch ||
        specialFlags.dinner ||
        Boolean(override.linkedPollId))
  );

  return {
    date: dateYMD,
    weekday,
    breakfast: ovBreakfast ?? baseDay.breakfast,
    lunch: ovLunch ?? baseDay.lunch,
    dinner: ovDinner ?? baseDay.dinner,
    note: override?.note ?? baseDay.note ?? null,
    specialFlags,
    hasOverride,
    slotOverridden: {
      breakfast: ovBreakfast !== null || specialFlags.breakfast,
      lunch: ovLunch !== null || specialFlags.lunch,
      dinner: ovDinner !== null || specialFlags.dinner,
    },
    linkedPollId: override?.linkedPollId ?? null,
  };
}

export function buildFoodRatingId(dateYMD: string, meal: MealSlot): string {
  return `${dateYMD}_${meal}`;
}

export function createEmptyStarCounts(): Record<FoodRatingStarKey, number> {
  return { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
}

export interface DishRatingSummary {
  menuText: string;
  meal: MealSlot;
  count: number;
  sumStars: number;
  average: number;
}

export interface AnonymousCommentFeedItem extends FoodRatingComment {
  date: string;
  meal: MealSlot;
  menuText: string;
}

export interface MenuRatingAnalytics {
  totalRatings: number;
  overallAverage: number;
  distribution: Record<FoodRatingStarKey, number>;
  mealBreakdown: Record<MealSlot, { count: number; average: number }>;
  topDishes: DishRatingSummary[];
  lowDishes: DishRatingSummary[];
  recentComments: AnonymousCommentFeedItem[];
}

export function computeMenuAnalytics(
  ratings: ReadonlyArray<FoodRatingAggregate>,
  breakfastEnabled: boolean
): MenuRatingAnalytics {
  const distribution = createEmptyStarCounts();
  const mealAcc: Record<MealSlot, { count: number; sum: number }> = {
    breakfast: { count: 0, sum: 0 },
    lunch: { count: 0, sum: 0 },
    dinner: { count: 0, sum: 0 },
  };
  const dishMap = new Map<
    string,
    { menuText: string; meal: MealSlot; count: number; sumStars: number }
  >();
  const comments: AnonymousCommentFeedItem[] = [];

  let totalRatings = 0;
  let sumStars = 0;

  for (const r of ratings) {
    if (!breakfastEnabled && r.meal === 'breakfast') continue;
    if (r.totalRatings <= 0) continue;

    totalRatings += r.totalRatings;
    sumStars += r.sumStars;

    (['1', '2', '3', '4', '5'] as FoodRatingStarKey[]).forEach((k) => {
      distribution[k] += r.starCounts[k] ?? 0;
    });

    mealAcc[r.meal].count += r.totalRatings;
    mealAcc[r.meal].sum += r.sumStars;

    const dishText = r.menuText.trim();
    if (dishText) {
      const key = `${r.meal}::${dishText.toLowerCase()}`;
      const prev = dishMap.get(key);
      if (prev) {
        prev.count += r.totalRatings;
        prev.sumStars += r.sumStars;
      } else {
        dishMap.set(key, {
          menuText: dishText,
          meal: r.meal,
          count: r.totalRatings,
          sumStars: r.sumStars,
        });
      }
    }

    for (const c of r.recentComments) {
      comments.push({
        ...c,
        date: r.date,
        meal: r.meal,
        menuText: dishText,
      });
    }
  }

  const dishes: DishRatingSummary[] = Array.from(dishMap.values()).map((d) => ({
    ...d,
    average: d.count > 0 ? Number((d.sumStars / d.count).toFixed(2)) : 0,
  }));

  const topDishes = [...dishes]
    .sort((a, b) => {
      if (b.average !== a.average) return b.average - a.average;
      return b.count - a.count;
    })
    .slice(0, 5);

  const lowDishes = [...dishes]
    .filter((d) => d.average < 4.0)
    .sort((a, b) => {
      if (a.average !== b.average) return a.average - b.average;
      return b.count - a.count;
    })
    .slice(0, 5);

  comments.sort((a, b) => b.createdDate.localeCompare(a.createdDate));

  return {
    totalRatings,
    overallAverage: totalRatings > 0 ? Number((sumStars / totalRatings).toFixed(2)) : 0,
    distribution,
    mealBreakdown: {
      breakfast: {
        count: mealAcc.breakfast.count,
        average:
          mealAcc.breakfast.count > 0
            ? Number((mealAcc.breakfast.sum / mealAcc.breakfast.count).toFixed(2))
            : 0,
      },
      lunch: {
        count: mealAcc.lunch.count,
        average:
          mealAcc.lunch.count > 0
            ? Number((mealAcc.lunch.sum / mealAcc.lunch.count).toFixed(2))
            : 0,
      },
      dinner: {
        count: mealAcc.dinner.count,
        average:
          mealAcc.dinner.count > 0
            ? Number((mealAcc.dinner.sum / mealAcc.dinner.count).toFixed(2))
            : 0,
      },
    },
    topDishes,
    lowDishes,
    recentComments: comments.slice(0, 40),
  };
}
