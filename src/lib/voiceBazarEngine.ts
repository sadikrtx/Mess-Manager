import { addDaysYMD } from './dateUtils';
import type { BazarSource } from './bazarEngine';

export interface VoiceBazarMemberHint {
  id: string;
  name: string;
}

export interface ParsedVoiceBazarDraft {
  rawTranscript: string;
  amount: number | null;
  items: string;
  source: BazarSource | null;
  date: string;
  memberId: string | null;
  memberName: string | null;
  parsedFields: Array<'amount' | 'items' | 'source' | 'date' | 'member'>;
  missingFields: Array<'amount' | 'items' | 'source'>;
}

const BANGLA_DIGIT_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function normalizeBanglaDigits(input: string): string {
  return input.replace(/[০-৯]/g, (ch) => BANGLA_DIGIT_MAP[ch] ?? ch);
}

const OWN_SOURCE_PATTERNS: RegExp[] = [
  /নিজের\s*পকেট(?:ে|ের|থেকে)?/gi,
  /নিজ\s*পকেট(?:ে|ের|থেকে)?/gi,
  /নিজের\s*টাকা(?:য়|য়|র|থেকে)?/gi,
  /নিজ\s*টাকা(?:য়|য়|র|থেকে)?/gi,
  /নিজে\s*(?:দিয়েছি|দিয়েছি|দিলাম|দিসি)/gi,
  /পকেট\s*(?:থেকে|ের)/gi,
  /\bown\s*(?:pocket|money)?\b/gi,
  /\bmy\s*(?:pocket|money)\b/gi,
];

const FUND_SOURCE_PATTERNS: RegExp[] = [
  /মেসের\s*টাকা(?:য়|য়|র|থেকে)?/gi,
  /মেস\s*ফান্ড(?:ে|ের|থেকে)?/gi,
  /ফান্ড(?:ে|ের|থেকে)\s*(?:টাকা|দিয়ে|দিয়ে)?/gi,
  /মেসের\s*ফান্ড(?:ে|ের|থেকে)?/gi,
  /ম্যানেজারের\s*টাকা(?:য়|য়|র|থেকে)?/gi,
  /\bmess\s*fund\b/gi,
  /\bfund\b/gi,
];

const YESTERDAY_PATTERNS: RegExp[] = [
  /গত\s*কাল(?:কে)?/gi,
  /গতকাল(?:কে)?/gi,
  /\byesterday\b/gi,
];

const DAY_BEFORE_PATTERNS: RegExp[] = [
  /গত\s*পরশু/gi,
  /পরশু\s*দিন/gi,
  /পরশু/gi,
  /\bday\s*before\s*yesterday\b/gi,
];

const TODAY_PATTERNS: RegExp[] = [
  /আজকে/gi,
  /আজ/gi,
  /\btoday\b/gi,
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripMatches(text: string, patterns: RegExp[]): { text: string; matched: boolean } {
  let out = text;
  let matched = false;
  for (const re of patterns) {
    const fresh = new RegExp(re.source, re.flags);
    if (fresh.test(out)) {
      matched = true;
      out = out.replace(fresh, ' ');
    }
  }
  return { text: out, matched };
}

/**
 * Pure parser for Bangla/English voice bazar transcripts.
 * Examples:
 * - "আজ 650 টাকার সবজি নিজের পকেট" -> amount 650, items "সবজি", source "own", date todayYMD
 * - "গতকাল ১২০০ টাকা চাল ডাল মেসের টাকা" -> amount 1200, items "চাল ডাল", source "fund", date todayYMD - 1
 *
 * CRITICAL: Never guesses an amount. If no clear currency/number amount is spoken,
 * `amount` stays `null` for manual fill.
 */
export function parseVoiceBazarTranscript(
  rawTranscript: string,
  members: ReadonlyArray<VoiceBazarMemberHint>,
  todayYMD: string
): ParsedVoiceBazarDraft {
  const original = rawTranscript.trim();
  const normalized = normalizeBanglaDigits(original);
  let working = ` ${normalized} `;

  const parsedFields: ParsedVoiceBazarDraft['parsedFields'] = [];

  // 1. Date extraction (explicit YYYY-MM-DD, পরশু, গতকাল, আজ)
  let date = todayYMD;
  const isoMatch = working.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch && isoMatch[1] <= todayYMD) {
    date = isoMatch[1];
    working = working.replace(isoMatch[0], ' ');
    parsedFields.push('date');
  } else {
    const dbRes = stripMatches(working, DAY_BEFORE_PATTERNS);
    if (dbRes.matched) {
      date = addDaysYMD(todayYMD, -2);
      working = dbRes.text;
      parsedFields.push('date');
    } else {
      const yRes = stripMatches(working, YESTERDAY_PATTERNS);
      if (yRes.matched) {
        date = addDaysYMD(todayYMD, -1);
        working = yRes.text;
        parsedFields.push('date');
      } else {
        const tRes = stripMatches(working, TODAY_PATTERNS);
        if (tRes.matched) {
          date = todayYMD;
          working = tRes.text;
          parsedFields.push('date');
        }
      }
    }
  }

  // 2. Source extraction ("নিজের পকেট" vs "মেসের টাকা")
  let source: BazarSource | null = null;
  const ownRes = stripMatches(working, OWN_SOURCE_PATTERNS);
  const fundRes = stripMatches(working, FUND_SOURCE_PATTERNS);
  if (ownRes.matched && !fundRes.matched) {
    source = 'own';
    working = ownRes.text;
    parsedFields.push('source');
  } else if (fundRes.matched && !ownRes.matched) {
    source = 'fund';
    working = fundRes.text;
    parsedFields.push('source');
  } else if (ownRes.matched && fundRes.matched) {
    // Ambiguous: strip neither or leave blank for manual choice
    source = null;
  }

  // 3. Amount extraction (prefer number paired with টাকা/taka/tk/৳; else single standalone numeric token)
  let amount: number | null = null;
  const currencyAfterRe = /(\d+(?:,\d{3})*(?:\.\d{1,2})?)\s*(?:টাকার|টাকা|টাকায়|টাকায়|taka|tk|৳|bdt)\b/i;
  const currencyBeforeRe = /(?:৳|tk|taka|bdt)\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/i;
  const afterMatch = working.match(currencyAfterRe);
  const beforeMatch = !afterMatch ? working.match(currencyBeforeRe) : null;

  if (afterMatch) {
    const val = Number(afterMatch[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val > 0 && val <= 10_000_000) {
      amount = Math.round(val * 100) / 100;
      working = working.replace(afterMatch[0], ' ');
      parsedFields.push('amount');
    }
  } else if (beforeMatch) {
    const val = Number(beforeMatch[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val > 0 && val <= 10_000_000) {
      amount = Math.round(val * 100) / 100;
      working = working.replace(beforeMatch[0], ' ');
      parsedFields.push('amount');
    }
  } else {
    // Fallback only if there is a single clear positive number token >= 10 (avoid guessing quantities like "2 kg").
    const standaloneMatches = Array.from(
      working.matchAll(/(?:^|[\s,])(\d+(?:,\d{3})*(?:\.\d{1,2})?)(?=$|[\s,])/g)
    );
    const plausible = standaloneMatches
      .map((m) => ({ raw: m[1], val: Number(m[1].replace(/,/g, '')) }))
      .filter((x) => Number.isFinite(x.val) && x.val >= 10 && x.val <= 10_000_000);
    if (plausible.length === 1) {
      amount = Math.round(plausible[0].val * 100) / 100;
      working = working.replace(plausible[0].raw, ' ');
      parsedFields.push('amount');
    }
  }

  // 4. Member extraction (longest name match first)
  let memberId: string | null = null;
  let memberName: string | null = null;
  const sortedMembers = [...members]
    .filter((m) => m.name.trim().length >= 2)
    .sort((a, b) => b.name.trim().length - a.name.trim().length);

  const lowerWorking = working.toLowerCase();
  for (const m of sortedMembers) {
    const cleanName = m.name.trim();
    const lowerName = cleanName.toLowerCase();
    // Try full name first
    if (lowerWorking.includes(lowerName)) {
      memberId = m.id;
      memberName = cleanName;
      working = working.replace(new RegExp(escapeRegex(cleanName), 'i'), ' ');
      parsedFields.push('member');
      break;
    }
    // Try first token only if unique across members and length >= 3
    const firstToken = cleanName.split(/\s+/)[0] ?? '';
    if (firstToken.length >= 3) {
      const lowerFirst = firstToken.toLowerCase();
      const collisionCount = sortedMembers.filter((other) =>
        (other.name.trim().split(/\s+/)[0] ?? '').toLowerCase() === lowerFirst
      ).length;
      if (collisionCount === 1 && lowerWorking.includes(lowerFirst)) {
        memberId = m.id;
        memberName = cleanName;
        working = working.replace(new RegExp(escapeRegex(firstToken), 'i'), ' ');
        parsedFields.push('member');
        break;
      }
    }
  }

  // 5. Clean remaining text as items (keep user item names untouched, only strip filler words)
  const items = working
    .replace(/\b(?:er|r|theke|diye|korsi|korchi|kinlam|kinechi|bazar)\b/gi, ' ')
    .replace(/(?:বাজার\s*করেছি|বাজার\s*করলাম|কিনেছি|কিনলাম|দিয়েছি|দিয়েছি|দিলাম|থেকে|এর|টাকার|টাকা|খরচ|বাজার)/g, ' ')
    .replace(/^[,\s।;:\-]+|[,\s।;:\-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 500);

  if (items) {
    parsedFields.push('items');
  }

  const missingFields: ParsedVoiceBazarDraft['missingFields'] = [];
  if (amount === null) missingFields.push('amount');
  if (!items) missingFields.push('items');
  if (source === null) missingFields.push('source');

  return {
    rawTranscript: original,
    amount,
    items,
    source,
    date,
    memberId,
    memberName,
    parsedFields,
    missingFields,
  };
}
