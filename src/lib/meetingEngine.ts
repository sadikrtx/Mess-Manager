import type { Timestamp } from 'firebase/firestore';
import {
  addDaysYMD,
  buildYMD,
  formatDisplayDate,
  formatTimeBangla,
  getDaysInCalendarMonth,
  isValidHHMM,
  isValidYMD,
  parseYMDParts,
} from './dateUtils';
import type { AppLanguage } from './i18n';
import type { MessMember } from './messService';
import { dhakaDateTimeToMs, msToDhakaDateTimeParts } from './pollEngine';

export type MeetingType = 'online' | 'in_person';
export type MeetingProvider = 'meet' | 'zoom' | 'whatsapp' | 'teams' | 'other';
export type MeetingRecurrence = 'none' | 'weekly' | 'monthly';
export type MeetingStatus = 'scheduled' | 'done' | 'cancelled';
export type MeetingRsvpStatus = 'going' | 'not_going' | 'maybe';
export type MeetingSuggestionStatus = 'pending' | 'approved' | 'declined';
export type MeetingScopeChoice = 'single' | 'series';

export const MEETING_CONSTRAINTS = {
  TITLE_MAX: 150,
  AGENDA_ITEM_MAX: 200,
  AGENDA_MAX_ITEMS: 20,
  PLACE_MAX: 200,
  URL_MAX: 2048,
  CANCEL_REASON_MIN: 3,
  CANCEL_REASON_MAX: 200,
  SUGGESTION_MAX: 200,
  DECLINE_NOTE_MAX: 160,
  DECISION_MAX: 260,
  DECISIONS_MAX_ITEMS: 25,
  ACTION_TASK_MAX: 220,
  ACTIONS_MAX_ITEMS: 25,
  DURATION_MIN: 15,
  DURATION_MAX: 360,
  DEFAULT_DURATION: 60,
  JOIN_EARLY_MINUTES: 15,
  REMINDER_1D_MS: 24 * 60 * 60 * 1000,
  REMINDER_1H_MS: 60 * 60 * 1000,
  MANUAL_REMINDER_COOLDOWN_MINUTES: 60,
  WEEKLY_OCCURRENCE_COUNT: 8,
  MONTHLY_OCCURRENCE_COUNT: 6,
  MAX_INVITEES: 100,
} as const;

export interface MeetingAgendaItem {
  id: string;
  text: string;
  suggestedByUid?: string | null;
  suggestedByName?: string | null;
}

export interface MeetingActionItem {
  id: string;
  assigneeUid: string | null;
  assigneeName: string;
  task: string;
  dueDate: string | null;
}

export interface MeetingMinutes {
  decisions: string[];
  actions: MeetingActionItem[];
  linkedPollQuestion: string | null;
  linkedPollSummary: string | null;
  publishedAt: Timestamp | null;
  publishedAtMs: number;
  publishedBy: string | null;
  publishedByName: string | null;
  updatedAt: Timestamp | null;
  updatedAtMs: number;
  updatedBy: string | null;
}

export interface Meeting {
  id: string;
  messId: string;
  title: string;
  date: string;
  timeHHMM: string;
  durationMinutes: number;
  startsAt: Timestamp | null;
  startsAtMs: number;
  endsAt: Timestamp | null;
  endsAtMs: number;
  type: MeetingType;
  meetingLink: string | null;
  provider: MeetingProvider | null;
  place: string | null;
  mapLink: string | null;
  agenda: MeetingAgendaItem[];
  inviteeMode: 'all' | 'selected';
  inviteeIds: string[];
  linkedPollId: string | null;
  isElectionTemplate: boolean;
  recurrence: MeetingRecurrence;
  seriesId: string | null;
  seriesIndex: number | null;
  seriesTotal: number | null;
  status: MeetingStatus;
  cancelReason: string | null;
  cancelledBy: string | null;
  cancelledAt: Timestamp | null;
  cancelledAtMs: number;
  rsvps: Record<string, MeetingRsvpStatus>;
  offlineStatuses: Record<string, MeetingRsvpStatus>;
  joinClicks: Record<string, number>;
  minutes: MeetingMinutes | null;
  lastReminderAt: Timestamp | null;
  lastReminderAtMs: number;
  lastReminderBy: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp | null;
  createdAtMs: number;
  updatedAt: Timestamp | null;
  updatedAtMs: number;
}

export interface MeetingSuggestion {
  id: string;
  messId: string;
  meetingId: string;
  authorUid: string;
  authorName: string;
  text: string;
  status: MeetingSuggestionStatus;
  declineNote: string | null;
  decidedBy: string | null;
  decidedByName: string | null;
  createdAt: Timestamp | null;
  createdAtMs: number;
  decidedAt: Timestamp | null;
  decidedAtMs: number;
}

export interface MeetingLinkValidation {
  ok: boolean;
  normalizedUrl: string | null;
  provider: MeetingProvider | null;
  errorBn: string | null;
  errorEn: string | null;
}

export const ELECTION_MEETING_TEMPLATE_AGENDA_BN: readonly string[] = [
  'হিসাব পর্যালোচনা',
  'আগামী মাসের ম্যানেজার ভোট',
  'বাজার বাজেট',
] as const;

export const ELECTION_MEETING_TEMPLATE_AGENDA_EN: readonly string[] = [
  'Monthly Hisab review',
  'Next month manager election',
  'Bazar budget',
] as const;

export function detectMeetingProvider(hostname: string): MeetingProvider {
  const host = hostname.toLowerCase();
  if (host === 'meet.google.com' || host.endsWith('.meet.google.com')) {
    return 'meet';
  }
  if (host === 'zoom.us' || host.endsWith('.zoom.us')) {
    return 'zoom';
  }
  if (
    host === 'chat.whatsapp.com' ||
    host === 'call.whatsapp.com' ||
    host === 'wa.me' ||
    host === 'whatsapp.com' ||
    host.endsWith('.whatsapp.com')
  ) {
    return 'whatsapp';
  }
  if (
    host === 'teams.microsoft.com' ||
    host === 'teams.live.com' ||
    host.endsWith('.teams.microsoft.com')
  ) {
    return 'teams';
  }
  return 'other';
}

export function getProviderLabel(
  provider: MeetingProvider | null,
  lang: AppLanguage = 'bn'
): string {
  switch (provider) {
    case 'meet':
      return 'Google Meet';
    case 'zoom':
      return 'Zoom';
    case 'whatsapp':
      return 'WhatsApp';
    case 'teams':
      return 'Microsoft Teams';
    case 'other':
    default:
      return lang === 'en' ? 'Online link' : 'অনলাইন লিংক';
  }
}

/**
 * Strictly validates an external meeting URL (Google Meet, Zoom, WhatsApp, etc.).
 * Blocks javascript:, data:, http:// (requires https://), whitespace, and malformed hostnames.
 * Never fabricates a link.
 */
export function validateMeetingLink(raw: string): MeetingLinkValidation {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      normalizedUrl: null,
      provider: null,
      errorBn: 'অনলাইন মিটিংয়ের জন্য একটি বৈধ https:// লিংক দিন।',
      errorEn: 'Enter a valid https:// meeting link.',
    };
  }
  if (/\s/.test(trimmed)) {
    return {
      ok: false,
      normalizedUrl: null,
      provider: null,
      errorBn: 'লিংকের ভেতরে খালি জায়গা (space) রাখা যাবে না।',
      errorEn: 'Meeting link must not contain spaces.',
    };
  }
  if (trimmed.length > MEETING_CONSTRAINTS.URL_MAX) {
    return {
      ok: false,
      normalizedUrl: null,
      provider: null,
      errorBn: 'লিংকটি অনেক বড়।',
      errorEn: 'Meeting link is too long.',
    };
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) {
    return {
      ok: false,
      normalizedUrl: null,
      provider: null,
      errorBn: 'নিরাপদ নয় এমন লিংক গ্রহণযোগ্য নয়।',
      errorEn: 'Unsafe URL scheme is not allowed.',
    };
  }
  if (!lower.startsWith('https://')) {
    return {
      ok: false,
      normalizedUrl: null,
      provider: null,
      errorBn: 'মিটিং লিংক অবশ্যই https:// দিয়ে শুরু হতে হবে (যেমন https://meet.google.com/...)।',
      errorEn: 'Meeting link must start with https:// (e.g. https://meet.google.com/...).',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      normalizedUrl: null,
      provider: null,
      errorBn: 'লিংকটি সঠিক URL নয়। আবার পরীক্ষা করুন।',
      errorEn: 'Invalid URL format. Please check the link.',
    };
  }

  if (parsed.protocol !== 'https:' || !parsed.hostname || !parsed.hostname.includes('.')) {
    return {
      ok: false,
      normalizedUrl: null,
      provider: null,
      errorBn: 'সঠিক ডোমেইনসহ মিটিং লিংক দিন (যেমন meet.google.com বা zoom.us)।',
      errorEn: 'Enter a valid domain link (e.g. meet.google.com or zoom.us).',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.startsWith('127.') || host.startsWith('0.')) {
    return {
      ok: false,
      normalizedUrl: null,
      provider: null,
      errorBn: 'লোকাল লিংক নয়, আসল মিটিং লিংক দিন।',
      errorEn: 'Localhost URLs are not allowed.',
    };
  }

  return {
    ok: true,
    normalizedUrl: parsed.toString(),
    provider: detectMeetingProvider(host),
    errorBn: null,
    errorEn: null,
  };
}

/**
 * Validates optional Google Maps / location URL for in-person meetings.
 */
export function validateOptionalMapLink(raw: string): {
  ok: boolean;
  normalizedUrl: string | null;
  errorBn: string | null;
  errorEn: string | null;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, normalizedUrl: null, errorBn: null, errorEn: null };
  }
  const res = validateMeetingLink(trimmed);
  if (!res.ok) {
    return {
      ok: false,
      normalizedUrl: null,
      errorBn: 'ম্যাপ লিংক দিলে সেটি অবশ্যই বৈধ https:// লিংক হতে হবে।',
      errorEn: 'Optional map link must be a valid https:// URL.',
    };
  }
  return { ok: true, normalizedUrl: res.normalizedUrl, errorBn: null, errorEn: null };
}

/**
 * Generates occurrence YYYY-MM-DD dates for single / weekly / monthly recurring schedules.
 * Monthly recurrence clamps cleanly to month-end (e.g. Jan 31 -> Feb 28 -> Mar 31).
 */
export function generateRecurringDatesYMD(
  startYMD: string,
  recurrence: MeetingRecurrence
): string[] {
  if (!isValidYMD(startYMD)) return [];
  if (recurrence === 'none') return [startYMD];

  if (recurrence === 'weekly') {
    const out: string[] = [];
    for (let i = 0; i < MEETING_CONSTRAINTS.WEEKLY_OCCURRENCE_COUNT; i++) {
      out.push(addDaysYMD(startYMD, i * 7));
    }
    return out;
  }

  const { year, month, day } = parseYMDParts(startYMD);
  const out: string[] = [];
  for (let i = 0; i < MEETING_CONSTRAINTS.MONTHLY_OCCURRENCE_COUNT; i++) {
    const totalMonths = year * 12 + (month - 1) + i;
    const targetYear = Math.floor(totalMonths / 12);
    const targetMonth = (totalMonths % 12) + 1;
    const maxDay = getDaysInCalendarMonth(targetYear, targetMonth);
    const targetDay = Math.min(day, maxDay);
    out.push(buildYMD(targetYear, targetMonth, targetDay));
  }
  return out;
}

export function computeMeetingEndMs(startsAtMs: number, durationMinutes: number): number {
  const safeDuration = Math.min(
    MEETING_CONSTRAINTS.DURATION_MAX,
    Math.max(MEETING_CONSTRAINTS.DURATION_MIN, Math.round(durationMinutes || MEETING_CONSTRAINTS.DEFAULT_DURATION))
  );
  return startsAtMs + safeDuration * 60_000;
}

export function getMeetingEffectiveStatus(
  meeting: Pick<Meeting, 'status' | 'endsAtMs' | 'startsAtMs' | 'durationMinutes'>,
  nowMs: number = Date.now()
): MeetingStatus {
  if (meeting.status === 'cancelled') return 'cancelled';
  if (meeting.status === 'done') return 'done';
  const endMs =
    meeting.endsAtMs > 0
      ? meeting.endsAtMs
      : computeMeetingEndMs(meeting.startsAtMs, meeting.durationMinutes);
  if (endMs > 0 && nowMs > endMs) {
    return 'done';
  }
  return 'scheduled';
}

/**
 * Join CTA is active strictly from 15 minutes before startsAt until endsAt.
 */
export function isMeetingInJoinWindow(
  meeting: Pick<Meeting, 'status' | 'startsAtMs' | 'endsAtMs' | 'durationMinutes'>,
  nowMs: number = Date.now()
): boolean {
  if (meeting.status === 'cancelled' || meeting.status === 'done') return false;
  if (meeting.startsAtMs <= 0) return false;
  const endMs =
    meeting.endsAtMs > 0
      ? meeting.endsAtMs
      : computeMeetingEndMs(meeting.startsAtMs, meeting.durationMinutes);
  const openMs = meeting.startsAtMs - MEETING_CONSTRAINTS.JOIN_EARLY_MINUTES * 60_000;
  return nowMs >= openMs && nowMs <= endMs;
}

export function isMeetingBeforeStart(
  meeting: Pick<Meeting, 'status' | 'startsAtMs'>,
  nowMs: number = Date.now()
): boolean {
  if (meeting.status !== 'scheduled') return false;
  return meeting.startsAtMs > nowMs;
}

export function shouldTriggerMeeting1dReminder(
  meeting: Pick<Meeting, 'status' | 'startsAtMs'>,
  nowMs: number = Date.now()
): boolean {
  if (meeting.status !== 'scheduled' || meeting.startsAtMs <= 0) return false;
  const diff = meeting.startsAtMs - nowMs;
  return (
    diff > MEETING_CONSTRAINTS.REMINDER_1H_MS &&
    diff <= MEETING_CONSTRAINTS.REMINDER_1D_MS
  );
}

export function shouldTriggerMeeting1hReminder(
  meeting: Pick<Meeting, 'status' | 'startsAtMs'>,
  nowMs: number = Date.now()
): boolean {
  if (meeting.status !== 'scheduled' || meeting.startsAtMs <= 0) return false;
  const diff = meeting.startsAtMs - nowMs;
  return diff > 0 && diff <= MEETING_CONSTRAINTS.REMINDER_1H_MS;
}

export function getManualReminderCooldownRemainingMs(
  meeting: Pick<Meeting, 'lastReminderAtMs'>,
  nowMs: number = Date.now()
): number {
  if (!meeting.lastReminderAtMs) return 0;
  const cooldownMs = MEETING_CONSTRAINTS.MANUAL_REMINDER_COOLDOWN_MINUTES * 60_000;
  return Math.max(0, meeting.lastReminderAtMs + cooldownMs - nowMs);
}

export function formatMeetingTimeLabel(
  hhmm: string,
  lang: AppLanguage = 'bn'
): string {
  if (!isValidHHMM(hhmm)) return hhmm;
  if (lang === 'bn') return formatTimeBangla(hhmm);
  const [hStr, mStr] = hhmm.split(':');
  const h24 = Number(hStr);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  return `${h12}:${mStr} ${suffix}`;
}

export function formatMeetingDateTime(
  meeting: Pick<Meeting, 'date' | 'timeHHMM' | 'startsAtMs'>,
  lang: AppLanguage = 'bn'
): string {
  if (isValidYMD(meeting.date) && isValidHHMM(meeting.timeHHMM)) {
    return `${formatDisplayDate(meeting.date, lang)} · ${formatMeetingTimeLabel(meeting.timeHHMM, lang)}`;
  }
  if (meeting.startsAtMs > 0) {
    const parts = msToDhakaDateTimeParts(meeting.startsAtMs);
    return `${formatDisplayDate(parts.ymd, lang)} · ${formatMeetingTimeLabel(parts.hhmm, lang)}`;
  }
  return '';
}

export function formatMeetingCountdown(
  startsAtMs: number,
  endsAtMs: number,
  nowMs: number = Date.now(),
  lang: AppLanguage = 'bn'
): string {
  if (startsAtMs <= 0) return '';
  if (nowMs >= startsAtMs && nowMs <= endsAtMs) {
    return lang === 'en' ? 'Live now' : 'এখন চলছে';
  }
  const openMs = startsAtMs - MEETING_CONSTRAINTS.JOIN_EARLY_MINUTES * 60_000;
  if (nowMs >= openMs && nowMs < startsAtMs) {
    const mins = Math.max(1, Math.ceil((startsAtMs - nowMs) / 60_000));
    return lang === 'en' ? `Starts in ${mins}m` : `${mins} মিনিটে শুরু`;
  }
  if (nowMs > endsAtMs) {
    return lang === 'en' ? 'Ended' : 'শেষ হয়েছে';
  }
  const diffMin = Math.max(1, Math.floor((startsAtMs - nowMs) / 60_000));
  const days = Math.floor(diffMin / (60 * 24));
  const hours = Math.floor((diffMin % (60 * 24)) / 60);
  const mins = diffMin % 60;
  if (days >= 1) {
    return lang === 'en'
      ? `In ${days}d ${hours}h`
      : `${days} দিন ${hours} ঘণ্টা বাকি`;
  }
  if (hours >= 1) {
    return lang === 'en'
      ? `In ${hours}h ${mins}m`
      : `${hours} ঘণ্টা ${mins} মিনিট বাকি`;
  }
  return lang === 'en' ? `In ${mins}m` : `${mins} মিনিট বাকি`;
}

export function computeMeetingStartEndMs(
  dateYMD: string,
  timeHHMM: string,
  durationMinutes: number
): { startsAtMs: number; endsAtMs: number } {
  const startsAtMs = dhakaDateTimeToMs(dateYMD, timeHHMM);
  const endsAtMs = computeMeetingEndMs(startsAtMs, durationMinutes);
  return { startsAtMs, endsAtMs };
}

export function canViewMeeting(
  meeting: Pick<Meeting, 'inviteeIds'>,
  viewerUid: string | null | undefined,
  isActiveManager: boolean
): boolean {
  if (!viewerUid) return false;
  if (isActiveManager) return true;
  return meeting.inviteeIds.includes(viewerUid);
}

export interface MeetingRsvpSummary {
  goingMembers: MessMember[];
  notGoingMembers: MessMember[];
  maybeMembers: MessMember[];
  pendingMembers: MessMember[];
  offlineMembers: Array<{
    member: MessMember;
    verbalStatus: MeetingRsvpStatus | null;
  }>;
  joinClickCount: number;
}

export function computeMeetingRsvpSummary(
  meeting: Pick<Meeting, 'inviteeIds' | 'rsvps' | 'offlineStatuses' | 'joinClicks'>,
  members: ReadonlyArray<MessMember>
): MeetingRsvpSummary {
  const memberById = new Map<string, MessMember>();
  const offlineActive: MessMember[] = [];
  for (const m of members) {
    if (m.status !== 'active') continue;
    memberById.set(m.id, m);
    if (m.isOffline || !m.uid) {
      offlineActive.push(m);
    }
  }

  const goingMembers: MessMember[] = [];
  const notGoingMembers: MessMember[] = [];
  const maybeMembers: MessMember[] = [];
  const pendingMembers: MessMember[] = [];

  for (const uid of meeting.inviteeIds) {
    const member = memberById.get(uid);
    if (!member || member.isOffline || !member.uid) continue;
    const status = meeting.rsvps[uid];
    if (status === 'going') goingMembers.push(member);
    else if (status === 'not_going') notGoingMembers.push(member);
    else if (status === 'maybe') maybeMembers.push(member);
    else pendingMembers.push(member);
  }

  const offlineMembers = offlineActive.map((m) => ({
    member: m,
    verbalStatus: meeting.offlineStatuses[m.id] ?? null,
  }));

  const joinClickCount = Object.keys(meeting.joinClicks).filter((uid) =>
    meeting.inviteeIds.includes(uid) || memberById.has(uid)
  ).length;

  return {
    goingMembers,
    notGoingMembers,
    maybeMembers,
    pendingMembers,
    offlineMembers,
    joinClickCount,
  };
}

export function getActiveAppMembers(
  members: ReadonlyArray<MessMember>
): MessMember[] {
  return members.filter((m) => m.status === 'active' && !m.isOffline && Boolean(m.uid));
}

export function isMeetingEditableOccurrence(
  meeting: Pick<Meeting, 'status' | 'endsAtMs' | 'startsAtMs' | 'durationMinutes'>,
  nowMs: number = Date.now()
): boolean {
  return getMeetingEffectiveStatus(meeting, nowMs) === 'scheduled';
}

export function matchesMeetingSearch(
  meeting: Pick<Meeting, 'title' | 'date' | 'place'>,
  rawQuery: string,
  lang: AppLanguage = 'bn'
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const formattedDate = formatDisplayDate(meeting.date, lang).toLowerCase();
  return (
    meeting.title.toLowerCase().includes(q) ||
    meeting.date.toLowerCase().includes(q) ||
    formattedDate.includes(q) ||
    (meeting.place ? meeting.place.toLowerCase().includes(q) : false)
  );
}
