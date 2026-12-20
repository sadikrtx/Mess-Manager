import type { Timestamp } from 'firebase/firestore';
import type { AppLanguage } from './i18n';
import {
  computeEntryTotalWeight,
  getEnabledMeals,
  isMealLockedForMember,
  resolveMemberDayMeal,
  type MealEligibleMember,
  type MealEntry,
  type MealGuests,
  type MealSettings,
  type MealType,
  type MealWeights,
} from './mealEngine';

export const BLOOD_GROUPS = [
  'A+',
  'A-',
  'B+',
  'B-',
  'AB+',
  'AB-',
  'O+',
  'O-',
] as const;

export type BloodGroup = (typeof BLOOD_GROUPS)[number] | '';

export const EMERGENCY_NUMBER_CATEGORIES = [
  'hospital',
  'ambulance',
  'police',
  'fire',
  'other',
] as const;

export type EmergencyNumberCategory = (typeof EMERGENCY_NUMBER_CATEGORIES)[number];

export interface EmergencyContact {
  uid: string;
  messId: string;
  name: string;
  relation: string;
  phone: string;
  bloodGroup: BloodGroup;
  updatedAt?: Timestamp | null;
  updatedAtMs: number;
}

export interface EmergencyContactInput {
  name: string;
  relation: string;
  phone: string;
  bloodGroup: BloodGroup;
}

export type EmergencyAlertStatus = 'active' | 'resolved';

export interface EmergencyAlert {
  id: string;
  messId: string;
  senderUid: string;
  senderName: string;
  note: string;
  status: EmergencyAlertStatus;
  createdAt?: Timestamp | null;
  createdAtMs: number;
  resolvedBy: string | null;
  resolvedByName: string | null;
  resolvedAt?: Timestamp | null;
  resolvedAtMs: number;
  resolvedNote: string;
}

export interface EmergencyNumber {
  id: string;
  messId: string;
  label: string;
  phone: string;
  category: EmergencyNumberCategory;
  note: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  createdAtMs: number;
}

export interface EmergencyNumberInput {
  label: string;
  phone: string;
  category: EmergencyNumberCategory;
  note: string;
}

export const EMERGENCY_COOLDOWN_MS = 10 * 60 * 1000;
export const EMERGENCY_NOTE_MAX = 250;
export const EMERGENCY_RESOLVED_NOTE_MAX = 200;

export const EMERGENCY_CATEGORY_LABELS: Record<
  EmergencyNumberCategory,
  { bn: string; en: string }
> = {
  hospital: { bn: 'হাসপাতাল', en: 'Hospital' },
  ambulance: { bn: 'অ্যাম্বুলেন্স', en: 'Ambulance' },
  police: { bn: 'পুলিশ', en: 'Police' },
  fire: { bn: 'ফায়ার সার্ভিস', en: 'Fire Service' },
  other: { bn: 'অন্যান্য', en: 'Other' },
};

export function sanitizeEmergencyPhone(raw: string): string {
  return raw.trim().replace(/[\s\-()]/g, '');
}

export function buildEmergencyTelHref(phone: string): string {
  const cleaned = sanitizeEmergencyPhone(phone).replace(/[^+\d]/g, '');
  return cleaned ? `tel:${cleaned}` : '';
}

export function validateEmergencyContactInput(
  input: EmergencyContactInput,
  lang: AppLanguage = 'bn'
): { ok: true; value: EmergencyContactInput } | { ok: false; error: string } {
  const name = input.name.trim();
  const relation = input.relation.trim();
  const phone = sanitizeEmergencyPhone(input.phone);
  const bloodGroup = input.bloodGroup;

  if (name.length < 2 || name.length > 80) {
    return {
      ok: false,
      error:
        lang === 'en'
          ? 'Please enter an emergency contact name (2–80 characters).'
          : 'জরুরি যোগাযোগের নাম লিখুন (২–৮০ অক্ষর)।',
    };
  }
  if (relation.length < 2 || relation.length > 40) {
    return {
      ok: false,
      error:
        lang === 'en'
          ? 'Please enter the relationship (e.g. Father, Brother, 2–40 chars).'
          : 'সম্পর্ক লিখুন (যেমন: বাবা, ভাই, ২–৪০ অক্ষর)।',
    };
  }
  const digitCount = phone.replace(/\D/g, '').length;
  if (!/^\+?\d{6,20}$/.test(phone) || digitCount < 6 || digitCount > 15) {
    return {
      ok: false,
      error:
        lang === 'en'
          ? 'Please enter a valid mobile or phone number (6–15 digits).'
          : 'সঠিক মোবাইল বা ফোন নম্বর দিন (৬–১৫ সংখ্যা)।',
    };
  }
  if (
    bloodGroup !== '' &&
    !(BLOOD_GROUPS as readonly string[]).includes(bloodGroup)
  ) {
    return {
      ok: false,
      error:
        lang === 'en'
          ? 'Please choose a valid blood group.'
          : 'সঠিক রক্তের গ্রুপ নির্বাচন করুন।',
    };
  }

  return {
    ok: true,
    value: { name, relation, phone, bloodGroup },
  };
}

export function validateEmergencyAlertNote(
  rawNote: string,
  lang: AppLanguage = 'bn'
): { ok: true; value: string } | { ok: false; error: string } {
  const note = rawNote.trim();
  if (note.length > EMERGENCY_NOTE_MAX) {
    return {
      ok: false,
      error:
        lang === 'en'
          ? `Note or location must be under ${EMERGENCY_NOTE_MAX} characters.`
          : `নোট বা অবস্থান ${EMERGENCY_NOTE_MAX} অক্ষরের মধ্যে রাখুন।`,
    };
  }
  return { ok: true, value: note };
}

export function validateEmergencyNumberInput(
  input: EmergencyNumberInput,
  lang: AppLanguage = 'bn'
): { ok: true; value: EmergencyNumberInput } | { ok: false; error: string } {
  const label = input.label.trim();
  const phone = sanitizeEmergencyPhone(input.phone);
  const note = input.note.trim();

  if (label.length < 2 || label.length > 80) {
    return {
      ok: false,
      error:
        lang === 'en'
          ? 'Please enter a hospital or service name (2–80 characters).'
          : 'হাসপাতাল বা সেবার নাম লিখুন (২–৮০ অক্ষর)।',
    };
  }
  const digitCount = phone.replace(/\D/g, '').length;
  if (!/^\+?\d{3,20}$/.test(phone) || digitCount < 3 || digitCount > 15) {
    return {
      ok: false,
      error:
        lang === 'en'
          ? 'Please enter a valid phone or helpline number (e.g. 999 or mobile).'
          : 'সঠিক ফোন বা হেল্পলাইন নম্বর দিন (যেমন: 999 বা মোবাইল)।',
    };
  }
  if (!(EMERGENCY_NUMBER_CATEGORIES as readonly string[]).includes(input.category)) {
    return {
      ok: false,
      error:
        lang === 'en' ? 'Select a valid category.' : 'সঠিক ধরন নির্বাচন করুন।',
    };
  }
  if (note.length > 160) {
    return {
      ok: false,
      error:
        lang === 'en'
          ? 'Extra note must be under 160 characters.'
          : 'অতিরিক্ত তথ্য ১৬০ অক্ষরের মধ্যে রাখুন।',
    };
  }

  return {
    ok: true,
    value: { label, phone, category: input.category, note },
  };
}

export function getCooldownRemainingSeconds(
  lastSentAtMs: number | null | undefined,
  nowMs: number = Date.now(),
  cooldownMs: number = EMERGENCY_COOLDOWN_MS
): number {
  if (!lastSentAtMs || lastSentAtMs <= 0) return 0;
  const remaining = cooldownMs - (nowMs - lastSentAtMs);
  if (remaining <= 0) return 0;
  return Math.ceil(remaining / 1000);
}

export function formatCooldownLabel(remainingSeconds: number, lang: AppLanguage): string {
  const secs = Math.max(0, Math.floor(remainingSeconds));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  const mm = m > 0 ? `${m}:` : '0:';
  const ss = String(s).padStart(2, '0');
  return lang === 'en' ? `${mm}${ss} left` : `${mm}${ss} বাকি`;
}

export function formatEmergencyChatMessage(params: {
  senderName: string;
  note: string;
}): string {
  const base = `🚨 জরুরি সাহায্য প্রয়োজন! ${params.senderName.trim()} এখন জরুরি সহায়তা চেয়েছেন।`;
  const note = params.note.trim();
  const full = note ? `${base}\nনোট/অবস্থান: ${note}` : base;
  return full.slice(0, 1900);
}

export interface SickLeaveMealPlan {
  canChange: boolean;
  reason: 'ok' | 'month_closed' | 'not_eligible' | 'all_locked' | 'already_off';
  nextBreakfast: boolean;
  nextLunch: boolean;
  nextDinner: boolean;
  guests: MealGuests;
  weightsUsed: MealWeights;
  nextTotalWeight: number;
  turnedOffMeals: MealType[];
  lockedMeals: MealType[];
}

/**
 * Computes today's meal-off update for the "আজ অসুস্থ" quick action.
 * Strictly obeys existing meal cutoffs, enabled meal settings, and closed-month locks.
 * Guests and Hisab formulas are never altered here.
 */
export function computeSickLeaveMealPlan(params: {
  member: MealEligibleMember;
  existingEntry: MealEntry | null;
  settings: MealSettings;
  todayYMD: string;
  nowHHMM?: string;
  isMonthClosed: boolean;
  isManager?: boolean;
}): SickLeaveMealPlan {
  const resolved = resolveMemberDayMeal(
    params.member,
    params.todayYMD,
    params.existingEntry ?? undefined,
    params.settings
  );

  const weightsUsed: MealWeights = resolved.isDefault
    ? { ...params.settings.weights }
    : { ...resolved.weightsUsed };

  const baseGuests: MealGuests = {
    breakfast: params.settings.breakfastEnabled ? resolved.guests.breakfast : 0,
    lunch: resolved.guests.lunch,
    dinner: resolved.guests.dinner,
  };

  if (params.isMonthClosed) {
    return {
      canChange: false,
      reason: 'month_closed',
      nextBreakfast: resolved.breakfast,
      nextLunch: resolved.lunch,
      nextDinner: resolved.dinner,
      guests: baseGuests,
      weightsUsed,
      nextTotalWeight: resolved.totalWeight,
      turnedOffMeals: [],
      lockedMeals: [],
    };
  }

  if (resolved.eligibility !== 'eligible') {
    return {
      canChange: false,
      reason: 'not_eligible',
      nextBreakfast: resolved.breakfast,
      nextLunch: resolved.lunch,
      nextDinner: resolved.dinner,
      guests: baseGuests,
      weightsUsed,
      nextTotalWeight: resolved.totalWeight,
      turnedOffMeals: [],
      lockedMeals: [],
    };
  }

  const enabled = getEnabledMeals(params.settings);
  const lockedMeals: MealType[] = [];
  const turnedOffMeals: MealType[] = [];

  let nextBreakfast = params.settings.breakfastEnabled ? resolved.breakfast : false;
  let nextLunch = resolved.lunch;
  let nextDinner = resolved.dinner;

  for (const meal of enabled) {
    const locked =
      !params.isManager &&
      isMealLockedForMember(meal, params.todayYMD, params.settings, {
        todayYMD: params.todayYMD,
        nowHHMM: params.nowHHMM,
      });

    if (locked) {
      lockedMeals.push(meal);
      continue;
    }

    if (meal === 'breakfast' && nextBreakfast) {
      nextBreakfast = false;
      turnedOffMeals.push('breakfast');
    } else if (meal === 'lunch' && nextLunch) {
      nextLunch = false;
      turnedOffMeals.push('lunch');
    } else if (meal === 'dinner' && nextDinner) {
      nextDinner = false;
      turnedOffMeals.push('dinner');
    }
  }

  const nextTotalWeight = computeEntryTotalWeight({
    breakfast: nextBreakfast,
    lunch: nextLunch,
    dinner: nextDinner,
    guests: baseGuests,
    weightsUsed,
  });

  if (turnedOffMeals.length > 0) {
    return {
      canChange: true,
      reason: 'ok',
      nextBreakfast,
      nextLunch,
      nextDinner,
      guests: baseGuests,
      weightsUsed,
      nextTotalWeight,
      turnedOffMeals,
      lockedMeals,
    };
  }

  if (lockedMeals.length === enabled.length) {
    return {
      canChange: false,
      reason: 'all_locked',
      nextBreakfast,
      nextLunch,
      nextDinner,
      guests: baseGuests,
      weightsUsed,
      nextTotalWeight,
      turnedOffMeals: [],
      lockedMeals,
    };
  }

  return {
    canChange: false,
    reason: 'already_off',
    nextBreakfast,
    nextLunch,
    nextDinner,
    guests: baseGuests,
    weightsUsed,
    nextTotalWeight,
    turnedOffMeals: [],
    lockedMeals,
  };
}

export function getFriendlyEmergencyError(err: unknown, lang: AppLanguage): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  const msg =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message ?? '')
      : '';

  if (msg.includes('COOLDOWN_ACTIVE')) {
    return lang === 'en'
      ? 'An emergency alert was sent recently. Please wait 10 minutes before sending another.'
      : 'সম্প্রতি একটি জরুরি সতর্কবার্তা পাঠানো হয়েছে। অনুগ্রহ করে ১০ মিনিট পর আবার চেষ্টা করুন।';
  }
  if (code.includes('permission-denied') || msg.includes('permission-denied')) {
    return lang === 'en'
      ? 'You do not have permission for this action (or the 10-minute anti-spam limit is active).'
      : 'এই কাজের অনুমতি নেই (অথবা ১০ মিনিটের স্প্যাম সুরক্ষা সীমা চালু আছে)।';
  }
  if (code.includes('unavailable') || msg.includes('offline')) {
    return lang === 'en'
      ? 'No internet connection right now. Please try again when online.'
      : 'এই মুহূর্তে ইন্টারনেট সংযোগ নেই। অনলাইনে এসে আবার চেষ্টা করুন।';
  }
  return lang === 'en'
    ? 'Could not complete this request. Please try again.'
    : 'কাজটি সম্পন্ন করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।';
}
