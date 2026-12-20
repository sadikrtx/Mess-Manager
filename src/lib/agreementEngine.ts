import type { Timestamp } from 'firebase/firestore';
import type { AppLanguage } from './i18n';
import type { MealSettings } from './mealEngine';
import { formatDisplayDate, isValidYMD } from './dateUtils';

export type AgreementStatus =
  | 'draft'
  | 'awaiting_member'
  | 'awaiting_manager'
  | 'confirmed'
  | 'superseded';

export interface DigitalAgreement {
  id: string;
  messId: string;
  messName: string;
  memberId: string;
  memberUid: string | null;
  memberName: string;
  managerUid: string;
  managerName: string;
  version: number;
  previousAgreementId: string | null;
  status: AgreementStatus;
  monthlyRent: number;
  seatLabel: string;
  advanceAmount: number;
  mealSystem: string;
  rulesText: string;
  noticePeriodDays: number;
  effectiveFrom: string;
  changeNote: string | null;
  managerConfirmed: boolean;
  managerConfirmedBy: string | null;
  managerConfirmedAt?: Timestamp | null;
  managerConfirmedAtMs?: number | null;
  memberConfirmed: boolean;
  memberConfirmedBy: string | null;
  memberConfirmedAt?: Timestamp | null;
  memberConfirmedAtMs?: number | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
  createdAtMs?: number | null;
  updatedAtMs?: number | null;
}

export interface AgreementDraftInput {
  monthlyRent: number | string;
  seatLabel: string;
  advanceAmount: number | string;
  mealSystem: string;
  rulesText: string;
  noticePeriodDays: number | string;
  effectiveFrom: string;
  changeNote?: string;
}

export interface ValidatedAgreementDraft {
  monthlyRent: number;
  seatLabel: string;
  advanceAmount: number;
  mealSystem: string;
  rulesText: string;
  noticePeriodDays: number;
  effectiveFrom: string;
  changeNote: string | null;
}

export const AGREEMENT_CONSTRAINTS = {
  RENT_MAX: 1000000,
  ADVANCE_MAX: 10000000,
  SEAT_LABEL_MAX: 100,
  MEAL_SYSTEM_MAX: 300,
  RULES_MAX: 1500,
  NOTICE_DAYS_MIN: 0,
  NOTICE_DAYS_MAX: 90,
  CHANGE_NOTE_MAX: 300,
} as const;

export function buildAgreementDocId(memberId: string, version: number): string {
  const safeVersion = Math.max(1, Math.floor(version));
  return `${memberId}_v${safeVersion}`;
}

export function buildDefaultMealSystemText(
  mealSettings: MealSettings | undefined,
  lang: AppLanguage
): string {
  const bn = lang === 'bn';
  if (!mealSettings) {
    return bn
      ? 'সকাল, দুপুর ও রাতের মিল (মিল রেট অনুযায়ী মাস শেষে হিসাব)।'
      : 'Breakfast, lunch & dinner (settled monthly by meal rate).';
  }
  const w = mealSettings.weights ?? { breakfast: 0.5, lunch: 1, dinner: 1 };
  const c = mealSettings.cutoffs ?? {
    breakfast: '07:00',
    lunch: '11:00',
    dinner: '17:00',
  };
  const bText = mealSettings.breakfastEnabled
    ? bn
      ? `সকাল (${w.breakfast}, কাট-অফ ${c.breakfast})`
      : `Breakfast (${w.breakfast}, cutoff ${c.breakfast})`
    : bn
      ? 'সকাল বন্ধ'
      : 'Breakfast off';
  const lText = bn
    ? `দুপুর (${w.lunch}, কাট-অফ ${c.lunch})`
    : `Lunch (${w.lunch}, cutoff ${c.lunch})`;
  const dText = bn
    ? `রাত (${w.dinner}, কাট-অফ ${c.dinner})`
    : `Dinner (${w.dinner}, cutoff ${c.dinner})`;
  return bn
    ? `${bText}, ${lText}, ${dText} — মাসিক মিল রেট = মোট বাজার ÷ মোট মিল।`
    : `${bText}, ${lText}, ${dText} — Monthly meal rate = total bazar ÷ total meals.`;
}

export function buildDefaultRulesText(lang: AppLanguage): string {
  if (lang === 'bn') {
    return [
      '১. নির্ধারিত তারিখের মধ্যে ভাড়া ও মিলের অগ্রিম জমা দিতে হবে।',
      '২. বাজার ডিউটি ও পরিষ্কার-পরিচ্ছন্নতার রুটিন মেনে চলতে হবে।',
      '৩. অতিথি আসার আগে ম্যানেজারকে জানাতে হবে ও গেস্ট মিল এন্ট্রি করতে হবে।',
      '৪. মেস ছাড়তে চাইলে নির্ধারিত নোটিশ পিরিয়ড মেনে লিখিত অনুরোধ করতে হবে।',
    ].join('\n');
  }
  return [
    '1. Rent and meal deposits must be paid on time each month.',
    '2. Follow the shared bazar duty and cleaning schedule.',
    '3. Inform the manager before bringing guests and log guest meals.',
    '4. Submit a written exit request respecting the notice period before leaving.',
  ].join('\n');
}

export function validateAgreementDraftInput(
  input: AgreementDraftInput,
  lang: AppLanguage
):
  | { ok: true; value: ValidatedAgreementDraft }
  | { ok: false; error: string } {
  const bn = lang === 'bn';
  const rentRaw = Number(input.monthlyRent);
  if (
    !Number.isFinite(rentRaw) ||
    rentRaw < 0 ||
    rentRaw > AGREEMENT_CONSTRAINTS.RENT_MAX
  ) {
    return {
      ok: false,
      error: bn
        ? 'সঠিক মাসিক ভাড়া লিখুন (0 থেকে 1,000,000 ৳)।'
        : 'Enter a valid monthly rent (0 to 1,000,000).',
    };
  }

  const advRaw = Number(input.advanceAmount);
  if (
    !Number.isFinite(advRaw) ||
    advRaw < 0 ||
    advRaw > AGREEMENT_CONSTRAINTS.ADVANCE_MAX
  ) {
    return {
      ok: false,
      error: bn
        ? 'সঠিক অগ্রিম/জামানতের পরিমাণ লিখুন।'
        : 'Enter a valid advance amount.',
    };
  }

  const noticeRaw = Number(input.noticePeriodDays);
  if (
    !Number.isInteger(noticeRaw) ||
    noticeRaw < AGREEMENT_CONSTRAINTS.NOTICE_DAYS_MIN ||
    noticeRaw > AGREEMENT_CONSTRAINTS.NOTICE_DAYS_MAX
  ) {
    return {
      ok: false,
      error: bn
        ? 'নোটিশ পিরিয়ড 0 থেকে 90 দিনের মধ্যে হতে হবে।'
        : 'Notice period must be between 0 and 90 days.',
    };
  }

  const seatLabel = input.seatLabel.trim().slice(0, AGREEMENT_CONSTRAINTS.SEAT_LABEL_MAX);
  const mealSystem = input.mealSystem.trim().slice(0, AGREEMENT_CONSTRAINTS.MEAL_SYSTEM_MAX);
  if (!mealSystem) {
    return {
      ok: false,
      error: bn
        ? 'মিল সিস্টেমের বিবরণ লিখুন।'
        : 'Enter meal system details.',
    };
  }

  const rulesText = input.rulesText.trim().slice(0, AGREEMENT_CONSTRAINTS.RULES_MAX);
  if (rulesText.length < 3) {
    return {
      ok: false,
      error: bn
        ? 'মেসের নিয়মাবলি কমপক্ষে ৩ অক্ষরে লিখুন।'
        : 'Enter mess rules (at least 3 characters).',
    };
  }

  const effectiveFrom = input.effectiveFrom.trim();
  if (!isValidYMD(effectiveFrom)) {
    return {
      ok: false,
      error: bn
        ? 'সঠিক কার্যকর তারিখ নির্বাচন করুন।'
        : 'Pick a valid effective date.',
    };
  }

  const rawNote = (input.changeNote ?? '').trim();
  const changeNote = rawNote
    ? rawNote.slice(0, AGREEMENT_CONSTRAINTS.CHANGE_NOTE_MAX)
    : null;

  return {
    ok: true,
    value: {
      monthlyRent: Math.round(rentRaw * 100) / 100,
      seatLabel,
      advanceAmount: Math.round(advRaw * 100) / 100,
      mealSystem,
      rulesText,
      noticePeriodDays: noticeRaw,
      effectiveFrom,
      changeNote,
    },
  };
}

export function computeAgreementStatusAfterConfirm(
  managerConfirmed: boolean,
  memberConfirmed: boolean
): AgreementStatus {
  if (managerConfirmed && memberConfirmed) return 'confirmed';
  if (managerConfirmed && !memberConfirmed) return 'awaiting_member';
  if (!managerConfirmed && memberConfirmed) return 'awaiting_manager';
  return 'draft';
}

export function splitAgreementVersions(agreements: DigitalAgreement[]): {
  latest: DigitalAgreement | null;
  history: DigitalAgreement[];
} {
  if (agreements.length === 0) return { latest: null, history: [] };
  const sorted = [...agreements].sort((a, b) => b.version - a.version);
  return {
    latest: sorted[0] ?? null,
    history: sorted.slice(1),
  };
}

export function getAgreementStatusLabel(
  status: AgreementStatus,
  lang: AppLanguage
): string {
  const bn = lang === 'bn';
  switch (status) {
    case 'confirmed':
      return bn ? 'উভয়পক্ষ নিশ্চিত' : 'Confirmed by both';
    case 'awaiting_member':
      return bn ? 'সদস্যের নিশ্চিতকরণ বাকি' : 'Awaiting member confirmation';
    case 'awaiting_manager':
      return bn ? 'ম্যানেজারের নিশ্চিতকরণ বাকি' : 'Awaiting manager confirmation';
    case 'superseded':
      return bn ? 'পুরনো ভার্সন (সংরক্ষিত)' : 'Superseded (archived)';
    case 'draft':
    default:
      return bn ? 'খসড়া' : 'Draft';
  }
}

export function formatAgreementTimestamp(
  ms: number | null | undefined,
  lang: AppLanguage
): string {
  if (!ms || !Number.isFinite(ms)) {
    return lang === 'bn' ? 'অপেক্ষমাণ' : 'Pending';
  }
  try {
    return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

export function buildAgreementShareText(
  agreement: DigitalAgreement,
  lang: AppLanguage
): string {
  const bn = lang === 'bn';
  const effective = formatDisplayDate(agreement.effectiveFrom, lang);
  const mgrTime = formatAgreementTimestamp(agreement.managerConfirmedAtMs, lang);
  const memTime = formatAgreementTimestamp(agreement.memberConfirmedAtMs, lang);

  if (bn) {
    return [
      `মেস ডিজিটাল চুক্তিপত্র — ভার্সন v${agreement.version}`,
      `মেস: ${agreement.messName}`,
      `সদস্য: ${agreement.memberName}`,
      `ম্যানেজার: ${agreement.managerName}`,
      `অবস্থা: ${getAgreementStatusLabel(agreement.status, 'bn')}`,
      `কার্যকর তারিখ: ${effective}`,
      `সিট/রুম: ${agreement.seatLabel || 'নির্ধারিত নয়'}`,
      `মাসিক ভাড়া: ৳${agreement.monthlyRent.toLocaleString('en-US')}`,
      `অগ্রিম জামানত: ৳${agreement.advanceAmount.toLocaleString('en-US')}`,
      `নোটিশ পিরিয়ড: ${agreement.noticePeriodDays} দিন`,
      `মিল সিস্টেম: ${agreement.mealSystem}`,
      `নিয়মাবলি:\n${agreement.rulesText}`,
      agreement.changeNote ? `পরিবর্তনের নোট: ${agreement.changeNote}` : null,
      `ম্যানেজার নিশ্চিতকরণ: ${agreement.managerConfirmed ? `হ্যাঁ (${mgrTime})` : 'অপেক্ষমাণ'}`,
      `সদস্য নিশ্চিতকরণ: ${agreement.memberConfirmed ? `হ্যাঁ (${memTime})` : 'অপেক্ষমাণ'}`,
      'দ্রষ্টব্য: এই চুক্তিপত্র কোনো হিসাবের পরিমাণ স্বয়ংক্রিয়ভাবে পরিবর্তন করে না।',
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    `Mess Digital Agreement — Version v${agreement.version}`,
    `Mess: ${agreement.messName}`,
    `Member: ${agreement.memberName}`,
    `Manager: ${agreement.managerName}`,
    `Status: ${getAgreementStatusLabel(agreement.status, 'en')}`,
    `Effective from: ${effective}`,
    `Seat/Room: ${agreement.seatLabel || 'Not specified'}`,
    `Monthly rent: ৳${agreement.monthlyRent.toLocaleString('en-US')}`,
    `Advance deposit: ৳${agreement.advanceAmount.toLocaleString('en-US')}`,
    `Notice period: ${agreement.noticePeriodDays} days`,
    `Meal system: ${agreement.mealSystem}`,
    `Rules:\n${agreement.rulesText}`,
    agreement.changeNote ? `Change note: ${agreement.changeNote}` : null,
    `Manager confirmation: ${agreement.managerConfirmed ? `Yes (${mgrTime})` : 'Pending'}`,
    `Member confirmation: ${agreement.memberConfirmed ? `Yes (${memTime})` : 'Pending'}`,
    'Note: This agreement never changes hisab amounts automatically.',
  ]
    .filter(Boolean)
    .join('\n');
}

export function getFriendlyAgreementError(
  err: unknown,
  lang: AppLanguage
): string {
  const bn = lang === 'bn';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (/permission|PERMISSION_DENIED/i.test(msg)) {
    return bn
      ? 'এই চুক্তিপত্র দেখার বা পরিবর্তনের অনুমতি আপনার নেই।'
      : 'You do not have permission to view or update this agreement.';
  }
  if (/offline|network|unavailable/i.test(msg)) {
    return bn
      ? 'ইন্টারনেট সংযোগ নেই। অনলাইনে এসে আবার চেষ্টা করুন।'
      : 'No internet connection. Try again when online.';
  }
  return bn
    ? 'চুক্তিপত্র সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।'
    : 'Could not save the agreement. Please try again.';
}
