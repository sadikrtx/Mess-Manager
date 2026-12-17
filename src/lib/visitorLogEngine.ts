import type { Timestamp } from 'firebase/firestore';
import type { MealType } from './mealEngine';

export interface VisitorLogEntry {
  id: string;
  messId: string;
  guestName: string;
  hostMemberId: string;
  hostUid: string | null;
  hostName: string;
  date: string; // YYYY-MM-DD (Asia/Dhaka)
  inTime: string; // HH:MM (24h)
  outTime: string | null; // HH:MM or null ("এখনো আছে")
  outDate: string | null; // YYYY-MM-DD or null
  overnight: boolean;
  note: string | null;
  guestMealLinked: boolean;
  guestMealDate: string | null;
  guestMealType: MealType | null;
  guestMealEntryId: string | null;
  guestMealRequestId: string | null;
  createdBy: string;
  createdByName: string;
  createdAt?: Timestamp | null;
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export interface VisitorDateGroup {
  date: string;
  entries: VisitorLogEntry[];
}

export const VISITOR_LOG_CONSTRAINTS = {
  GUEST_NAME_MIN: 1,
  GUEST_NAME_MAX: 100,
  NOTE_MAX: 200,
} as const;

/**
 * Current guests = any entry whose `outTime` is still null (especially today's guests
 * or recent overnight stays who haven't signed out yet).
 */
export function isVisitorCurrentlyInside(entry: VisitorLogEntry): boolean {
  return !entry.outTime;
}

export function matchesVisitorSearch(
  entry: VisitorLogEntry,
  queryText: string
): boolean {
  const q = queryText.trim().toLowerCase();
  if (!q) return true;
  return (
    entry.guestName.toLowerCase().includes(q) ||
    entry.hostName.toLowerCase().includes(q) ||
    (entry.note ? entry.note.toLowerCase().includes(q) : false)
  );
}

export function groupVisitorLogsByDate(
  entries: ReadonlyArray<VisitorLogEntry>
): VisitorDateGroup[] {
  const byDate = new Map<string, VisitorLogEntry[]>();
  for (const item of entries) {
    const bucket = byDate.get(item.date);
    if (bucket) {
      bucket.push(item);
    } else {
      byDate.set(item.date, [item]);
    }
  }

  return Array.from(byDate.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, list]) => ({
      date,
      entries: [...list].sort((a, b) => {
        if (b.inTime !== a.inTime) return b.inTime.localeCompare(a.inTime);
        return (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0);
      }),
    }));
}

export function defaultMealSlotForTime(
  inTimeHHMM: string,
  breakfastEnabled: boolean
): MealType {
  const [hhStr] = inTimeHHMM.split(':');
  const hh = Number(hhStr);
  if (Number.isFinite(hh)) {
    if (breakfastEnabled && hh < 11) return 'breakfast';
    if (hh < 16) return 'lunch';
    return 'dinner';
  }
  return 'lunch';
}

export function formatHHMMDisplay(
  hhmm: string,
  lang: 'bn' | 'en' = 'bn'
): string {
  const parts = hhmm.split(':');
  if (parts.length !== 2) return hhmm;
  const h24 = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h24) || !Number.isFinite(m)) return hhmm;
  const padM = String(m).padStart(2, '0');
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  if (lang === 'en') {
    const period = h24 < 12 ? 'AM' : 'PM';
    return `${h12}:${padM} ${period}`;
  }
  const bnPeriod =
    h24 < 5
      ? 'রাত'
      : h24 < 12
        ? 'সকাল'
        : h24 < 16
          ? 'দুপুর'
          : h24 < 19
            ? 'বিকাল'
            : 'রাত';
  return `${bnPeriod} ${h12}:${padM}`;
}
