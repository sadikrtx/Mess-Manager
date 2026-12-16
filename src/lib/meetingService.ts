import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { appendAuditLog, buildAuditLogDocData } from './auditService';
import { sendPollSystemMessageToChat } from './chatService';
import { formatDisplayDate, isValidHHMM, isValidYMD } from './dateUtils';
import { createNotice } from './noticeService';
import {
  computeMeetingStartEndMs,
  formatMeetingDateTime,
  generateRecurringDatesYMD,
  getActiveAppMembers,
  getManualReminderCooldownRemainingMs,
  MEETING_CONSTRAINTS,
  shouldTriggerMeeting1dReminder,
  shouldTriggerMeeting1hReminder,
  validateMeetingLink,
  validateOptionalMapLink,
  type Meeting,
  type MeetingActionItem,
  type MeetingAgendaItem,
  type MeetingMinutes,
  type MeetingProvider,
  type MeetingRecurrence,
  type MeetingRsvpStatus,
  type MeetingScopeChoice,
  type MeetingStatus,
  type MeetingSuggestion,
  type MeetingSuggestionStatus,
  type MeetingType,
} from './meetingEngine';
import type { MessMember, MessWithRole } from './messService';
import {
  notifyMeetingCreated,
  notifyMeetingMinutesPublished,
  notifyMeetingReminder,
  notifyMeetingUpdatedOrCancelled,
} from './notificationService';

function toMillisSafe(ts: unknown): number {
  if (ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return 0;
}

function normalizeProvider(val: unknown): MeetingProvider | null {
  if (
    val === 'meet' ||
    val === 'zoom' ||
    val === 'whatsapp' ||
    val === 'teams' ||
    val === 'other'
  ) {
    return val;
  }
  return null;
}

function normalizeRsvpMap(
  raw: unknown
): Record<string, MeetingRsvpStatus> {
  const out: Record<string, MeetingRsvpStatus> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v === 'going' || v === 'not_going' || v === 'maybe') {
      out[k] = v;
    }
  }
  return out;
}

function normalizeJoinClicks(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      out[k] = Math.round(v);
    }
  }
  return out;
}

function normalizeAgendaList(raw: unknown): MeetingAgendaItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item, idx): MeetingAgendaItem | null => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const text = String(obj.text ?? '').trim();
      if (!text) return null;
      const id =
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : `ag_${idx}`;
      return {
        id,
        text,
        suggestedByUid:
          typeof obj.suggestedByUid === 'string' && obj.suggestedByUid
            ? obj.suggestedByUid
            : null,
        suggestedByName:
          typeof obj.suggestedByName === 'string' && obj.suggestedByName
            ? obj.suggestedByName
            : null,
      };
    })
    .filter((x): x is MeetingAgendaItem => x !== null);
}

function normalizeMinutes(raw: unknown): MeetingMinutes | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const decisions = Array.isArray(obj.decisions)
    ? obj.decisions
        .map((d) => String(d ?? '').trim())
        .filter((d) => d.length > 0)
    : [];
  const actions: MeetingActionItem[] = Array.isArray(obj.actions)
    ? obj.actions
        .map((item, idx): MeetingActionItem | null => {
          if (!item || typeof item !== 'object') return null;
          const a = item as Record<string, unknown>;
          const task = String(a.task ?? '').trim();
          const assigneeName = String(a.assigneeName ?? '').trim();
          if (!task || !assigneeName) return null;
          return {
            id:
              typeof a.id === 'string' && a.id.trim()
                ? a.id.trim()
                : `act_${idx}`,
            assigneeUid:
              typeof a.assigneeUid === 'string' && a.assigneeUid
                ? a.assigneeUid
                : null,
            assigneeName,
            task,
            dueDate:
              typeof a.dueDate === 'string' && isValidYMD(a.dueDate)
                ? a.dueDate
                : null,
          };
        })
        .filter((x): x is MeetingActionItem => x !== null)
    : [];

  const publishedAt = (obj.publishedAt as Timestamp | null | undefined) ?? null;
  const updatedAt = (obj.updatedAt as Timestamp | null | undefined) ?? null;

  return {
    decisions,
    actions,
    linkedPollQuestion:
      typeof obj.linkedPollQuestion === 'string' && obj.linkedPollQuestion
        ? obj.linkedPollQuestion
        : null,
    linkedPollSummary:
      typeof obj.linkedPollSummary === 'string' && obj.linkedPollSummary
        ? obj.linkedPollSummary
        : null,
    publishedAt,
    publishedAtMs: toMillisSafe(publishedAt),
    publishedBy:
      typeof obj.publishedBy === 'string' && obj.publishedBy
        ? obj.publishedBy
        : null,
    publishedByName:
      typeof obj.publishedByName === 'string' && obj.publishedByName
        ? obj.publishedByName
        : null,
    updatedAt,
    updatedAtMs: toMillisSafe(updatedAt),
    updatedBy:
      typeof obj.updatedBy === 'string' && obj.updatedBy ? obj.updatedBy : null,
  };
}

export function normalizeMeetingDoc(
  docId: string,
  messIdFallback: string,
  raw: Record<string, unknown>
): Meeting {
  const type: MeetingType = raw.type === 'in_person' ? 'in_person' : 'online';
  const rawStatus = String(raw.status ?? 'scheduled');
  const status: MeetingStatus =
    rawStatus === 'done' || rawStatus === 'cancelled' ? rawStatus : 'scheduled';
  const rawRecurrence = String(raw.recurrence ?? 'none');
  const recurrence: MeetingRecurrence =
    rawRecurrence === 'weekly' || rawRecurrence === 'monthly'
      ? rawRecurrence
      : 'none';

  const startsAt = (raw.startsAt as Timestamp | null | undefined) ?? null;
  const endsAt = (raw.endsAt as Timestamp | null | undefined) ?? null;
  const cancelledAt = (raw.cancelledAt as Timestamp | null | undefined) ?? null;
  const lastReminderAt =
    (raw.lastReminderAt as Timestamp | null | undefined) ?? null;
  const createdAt = (raw.createdAt as Timestamp | null | undefined) ?? null;
  const updatedAt = (raw.updatedAt as Timestamp | null | undefined) ?? null;

  const inviteeIds = Array.isArray(raw.inviteeIds)
    ? raw.inviteeIds
        .map((id) => String(id ?? '').trim())
        .filter((id) => id.length > 0)
    : [];

  return {
    id: docId,
    messId:
      typeof raw.messId === 'string' && raw.messId ? raw.messId : messIdFallback,
    title: String(raw.title ?? ''),
    date: typeof raw.date === 'string' && isValidYMD(raw.date) ? raw.date : '',
    timeHHMM:
      typeof raw.timeHHMM === 'string' && isValidHHMM(raw.timeHHMM)
        ? raw.timeHHMM
        : '21:00',
    durationMinutes:
      typeof raw.durationMinutes === 'number' &&
      Number.isFinite(raw.durationMinutes)
        ? Math.max(
            MEETING_CONSTRAINTS.DURATION_MIN,
            Math.min(MEETING_CONSTRAINTS.DURATION_MAX, Math.round(raw.durationMinutes))
          )
        : MEETING_CONSTRAINTS.DEFAULT_DURATION,
    startsAt,
    startsAtMs: toMillisSafe(startsAt),
    endsAt,
    endsAtMs: toMillisSafe(endsAt),
    type,
    meetingLink:
      typeof raw.meetingLink === 'string' && raw.meetingLink
        ? raw.meetingLink
        : null,
    provider: normalizeProvider(raw.provider),
    place: typeof raw.place === 'string' && raw.place ? raw.place : null,
    mapLink: typeof raw.mapLink === 'string' && raw.mapLink ? raw.mapLink : null,
    agenda: normalizeAgendaList(raw.agenda),
    inviteeMode: raw.inviteeMode === 'selected' ? 'selected' : 'all',
    inviteeIds,
    linkedPollId:
      typeof raw.linkedPollId === 'string' && raw.linkedPollId
        ? raw.linkedPollId
        : null,
    isElectionTemplate: raw.isElectionTemplate === true,
    recurrence,
    seriesId:
      typeof raw.seriesId === 'string' && raw.seriesId ? raw.seriesId : null,
    seriesIndex:
      typeof raw.seriesIndex === 'number' && Number.isFinite(raw.seriesIndex)
        ? raw.seriesIndex
        : null,
    seriesTotal:
      typeof raw.seriesTotal === 'number' && Number.isFinite(raw.seriesTotal)
        ? raw.seriesTotal
        : null,
    status,
    cancelReason:
      typeof raw.cancelReason === 'string' && raw.cancelReason
        ? raw.cancelReason
        : null,
    cancelledBy:
      typeof raw.cancelledBy === 'string' && raw.cancelledBy
        ? raw.cancelledBy
        : null,
    cancelledAt,
    cancelledAtMs: toMillisSafe(cancelledAt),
    rsvps: normalizeRsvpMap(raw.rsvps),
    offlineStatuses: normalizeRsvpMap(raw.offlineStatuses),
    joinClicks: normalizeJoinClicks(raw.joinClicks),
    minutes: normalizeMinutes(raw.minutes),
    lastReminderAt,
    lastReminderAtMs: toMillisSafe(lastReminderAt),
    lastReminderBy:
      typeof raw.lastReminderBy === 'string' && raw.lastReminderBy
        ? raw.lastReminderBy
        : null,
    createdBy: String(raw.createdBy ?? ''),
    createdByName: String(raw.createdByName ?? 'ম্যানেজার'),
    createdAt,
    createdAtMs: toMillisSafe(createdAt),
    updatedAt,
    updatedAtMs: toMillisSafe(updatedAt),
  };
}

function normalizeSuggestionDoc(
  docId: string,
  messIdFallback: string,
  meetingIdFallback: string,
  raw: Record<string, unknown>
): MeetingSuggestion {
  const rawStatus = String(raw.status ?? 'pending');
  const status: MeetingSuggestionStatus =
    rawStatus === 'approved' || rawStatus === 'declined'
      ? rawStatus
      : 'pending';
  const createdAt = (raw.createdAt as Timestamp | null | undefined) ?? null;
  const decidedAt = (raw.decidedAt as Timestamp | null | undefined) ?? null;

  return {
    id: docId,
    messId:
      typeof raw.messId === 'string' && raw.messId ? raw.messId : messIdFallback,
    meetingId:
      typeof raw.meetingId === 'string' && raw.meetingId
        ? raw.meetingId
        : meetingIdFallback,
    authorUid: String(raw.authorUid ?? ''),
    authorName: String(raw.authorName ?? 'সদস্য'),
    text: String(raw.text ?? ''),
    status,
    declineNote:
      typeof raw.declineNote === 'string' && raw.declineNote
        ? raw.declineNote
        : null,
    decidedBy:
      typeof raw.decidedBy === 'string' && raw.decidedBy ? raw.decidedBy : null,
    decidedByName:
      typeof raw.decidedByName === 'string' && raw.decidedByName
        ? raw.decidedByName
        : null,
    createdAt,
    createdAtMs: toMillisSafe(createdAt),
    decidedAt,
    decidedAtMs: toMillisSafe(decidedAt),
  };
}

/**
 * Live listener respecting Firestore invitee-visibility rules:
 * - Active manager reads all mess meetings (bounded at 120).
 * - Invited member queries ONLY where inviteeIds array-contains viewerUid.
 */
export function subscribeMessMeetings(
  messId: string,
  viewerUid: string,
  isManager: boolean,
  onData: (meetings: Meeting[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `messes/${messId}/meetings`;
  const q = isManager
    ? query(collection(db, 'messes', messId, 'meetings'), limit(120))
    : query(
        collection(db, 'messes', messId, 'meetings'),
        where('inviteeIds', 'array-contains', viewerUid),
        limit(120)
      );

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) =>
          normalizeMeetingDoc(d.id, messId, d.data() as Record<string, unknown>)
        )
        .sort((a, b) => b.startsAtMs - a.startsAtMs);
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
      else console.error(`Meetings listener (${path}) error:`, err);
    }
  );
}

export function subscribeMeetingSuggestions(
  messId: string,
  meetingId: string,
  onData: (items: MeetingSuggestion[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messes', messId, 'meetings', meetingId, 'suggestions'),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) =>
          normalizeSuggestionDoc(
            d.id,
            messId,
            meetingId,
            d.data() as Record<string, unknown>
          )
        )
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export interface CreateMeetingScheduleInput {
  mess: MessWithRole;
  members: ReadonlyArray<MessMember>;
  actorUid: string;
  actorName: string;
  title: string;
  date: string;
  timeHHMM: string;
  durationMinutes: number;
  type: MeetingType;
  meetingLink?: string;
  place?: string;
  mapLink?: string;
  agendaTexts: string[];
  inviteeMode: 'all' | 'selected';
  selectedInviteeIds: string[];
  linkedPollId?: string | null;
  isElectionTemplate: boolean;
  recurrence: MeetingRecurrence;
  shareToChat: boolean;
}

function buildSanitizedAgenda(texts: string[]): MeetingAgendaItem[] {
  return texts
    .map((t) => t.trim().slice(0, MEETING_CONSTRAINTS.AGENDA_ITEM_MAX))
    .filter((t) => t.length > 0)
    .slice(0, MEETING_CONSTRAINTS.AGENDA_MAX_ITEMS)
    .map((text, idx) => ({
      id: `ag_${Date.now().toString(36)}_${idx}`,
      text,
      suggestedByUid: null,
      suggestedByName: null,
    }));
}

function resolveInviteeIds(
  inviteeMode: 'all' | 'selected',
  selectedInviteeIds: string[],
  members: ReadonlyArray<MessMember>,
  actorUid: string
): string[] {
  const activeUids = getActiveAppMembers(members).map((m) => m.uid as string);
  const activeSet = new Set(activeUids);
  if (inviteeMode === 'all') {
    const out = activeUids.includes(actorUid)
      ? activeUids
      : [actorUid, ...activeUids];
    return Array.from(new Set(out)).slice(0, MEETING_CONSTRAINTS.MAX_INVITEES);
  }
  const filtered = selectedInviteeIds.filter((uid) => activeSet.has(uid));
  if (!filtered.includes(actorUid)) {
    filtered.unshift(actorUid);
  }
  return Array.from(new Set(filtered)).slice(0, MEETING_CONSTRAINTS.MAX_INVITEES);
}

export async function createMeetingSchedule(
  input: CreateMeetingScheduleInput
): Promise<string> {
  const cleanTitle = input.title.trim().slice(0, MEETING_CONSTRAINTS.TITLE_MAX);
  if (!cleanTitle) {
    throw new Error('মিটিংয়ের শিরোনাম দিন।');
  }
  if (!isValidYMD(input.date) || !isValidHHMM(input.timeHHMM)) {
    throw new Error('সঠিক তারিখ ও সময় দিন।');
  }

  const duration = Math.min(
    MEETING_CONSTRAINTS.DURATION_MAX,
    Math.max(
      MEETING_CONSTRAINTS.DURATION_MIN,
      Math.round(input.durationMinutes || MEETING_CONSTRAINTS.DEFAULT_DURATION)
    )
  );

  let validatedLink: string | null = null;
  let validatedProvider: MeetingProvider | null = null;
  let cleanPlace: string | null = null;
  let validatedMapLink: string | null = null;

  if (input.type === 'online') {
    const linkCheck = validateMeetingLink(input.meetingLink ?? '');
    if (!linkCheck.ok || !linkCheck.normalizedUrl || !linkCheck.provider) {
      throw new Error(
        linkCheck.errorBn || 'বৈধ https:// মিটিং লিংক দিন।'
      );
    }
    validatedLink = linkCheck.normalizedUrl;
    validatedProvider = linkCheck.provider;
  } else {
    cleanPlace = (input.place ?? '')
      .trim()
      .slice(0, MEETING_CONSTRAINTS.PLACE_MAX);
    if (!cleanPlace) {
      throw new Error('সরাসরি মিটিংয়ের স্থান/রুম লিখুন।');
    }
    const mapCheck = validateOptionalMapLink(input.mapLink ?? '');
    if (!mapCheck.ok) {
      throw new Error(
        mapCheck.errorBn || 'ম্যাপ লিংক দিলে বৈধ https:// লিংক দিন।'
      );
    }
    validatedMapLink = mapCheck.normalizedUrl;
  }

  const inviteeIds = resolveInviteeIds(
    input.inviteeMode,
    input.selectedInviteeIds,
    input.members,
    input.actorUid
  );
  if (inviteeIds.length === 0) {
    throw new Error('কমপক্ষে একজন আমন্ত্রিত সদস্য নির্বাচন করুন।');
  }

  const dates = generateRecurringDatesYMD(input.date, input.recurrence);
  if (dates.length === 0) {
    throw new Error('সঠিক তারিখ নির্ধারণ করা যায়নি।');
  }

  const agenda = buildSanitizedAgenda(input.agendaTexts);
  const cleanActorName = input.actorName.trim().slice(0, 100) || 'ম্যানেজার';
  const seriesId =
    dates.length > 1
      ? `ser_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
      : null;

  const batch = writeBatch(db);
  const firstRef = doc(collection(db, 'messes', input.mess.id, 'meetings'));

  dates.forEach((occDate, idx) => {
    const ref =
      idx === 0
        ? firstRef
        : doc(collection(db, 'messes', input.mess.id, 'meetings'));
    const { startsAtMs, endsAtMs } = computeMeetingStartEndMs(
      occDate,
      input.timeHHMM,
      duration
    );
    if (startsAtMs <= 0 || endsAtMs <= startsAtMs) {
      throw new Error('মিটিংয়ের সময়সীমা সঠিক নয়।');
    }
    batch.set(ref, {
      messId: input.mess.id,
      title: cleanTitle,
      date: occDate,
      timeHHMM: input.timeHHMM,
      durationMinutes: duration,
      startsAt: Timestamp.fromMillis(startsAtMs),
      endsAt: Timestamp.fromMillis(endsAtMs),
      type: input.type,
      meetingLink: validatedLink,
      provider: validatedProvider,
      place: cleanPlace,
      mapLink: validatedMapLink,
      agenda,
      inviteeMode: input.inviteeMode,
      inviteeIds,
      linkedPollId: input.linkedPollId || null,
      isElectionTemplate: Boolean(input.isElectionTemplate),
      recurrence: input.recurrence,
      seriesId,
      seriesIndex: seriesId ? idx + 1 : null,
      seriesTotal: seriesId ? dates.length : null,
      status: 'scheduled',
      cancelReason: null,
      cancelledBy: null,
      cancelledAt: null,
      rsvps: {},
      offlineStatuses: {},
      joinClicks: {},
      minutes: null,
      lastReminderAt: null,
      lastReminderBy: null,
      createdBy: input.actorUid,
      createdByName: cleanActorName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  // Safe audit log entry (omits raw link/location when restricted to selected invitees)
  const dateLabel = `${formatDisplayDate(input.date)} · ${input.timeHHMM}`;
  const auditRef = doc(collection(db, 'messes', input.mess.id, 'auditLog'));
  batch.set(
    auditRef,
    buildAuditLogDocData({
      actorUid: input.actorUid,
      actorName: cleanActorName,
      actorRole: 'manager',
      type: 'meeting',
      text:
        dates.length > 1
          ? `নতুন ধারাবাহিক মিটিং নির্ধারণ করেছেন: "${cleanTitle}" (${dates.length}টি)`
          : `নতুন মিটিং নির্ধারণ করেছেন: "${cleanTitle}"`,
      after: dateLabel,
    })
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${input.mess.id}/meetings/${firstRef.id}`
    );
  }

  const firstDisplayDate = formatMeetingDateTime(
    { date: input.date, timeHHMM: input.timeHHMM, startsAtMs: 0 },
    'bn'
  );

  // Best-effort invitee notifications (never leaks to non-invitees)
  void notifyMeetingCreated({
    messId: input.mess.id,
    messName: input.mess.name,
    meetingId: firstRef.id,
    title: cleanTitle,
    dateTimeLabel: firstDisplayDate,
    recurringCount: dates.length > 1 ? dates.length : undefined,
    actorUid: input.actorUid,
    inviteeIds,
    members: input.members,
  });

  // Only post general chat announcement when invited all members (no invitee-only privacy leak in group chat)
  if (input.shareToChat && input.inviteeMode === 'all') {
    const typeText =
      input.type === 'online' ? 'অনলাইন মিটিং' : `সরাসরি মিটিং (${cleanPlace})`;
    const repeatText =
      dates.length > 1 ? ` · মোট ${dates.length}টি ধারাবাহিক মিটিং` : '';
    const chatText = `নতুন মিটিং: ${cleanTitle}\nসময়: ${firstDisplayDate} · ${typeText}${repeatText}\nযোগ দিতে ও বিস্তারিত দেখতে: /app/meetings?mess=${input.mess.id}&meeting=${firstRef.id}`;
    void sendPollSystemMessageToChat({
      messId: input.mess.id,
      senderId: input.actorUid,
      senderName: cleanActorName,
      text: chatText,
    });
  }

  return firstRef.id;
}

export interface UpdateMeetingScheduleInput {
  mess: MessWithRole;
  members: ReadonlyArray<MessMember>;
  meeting: Meeting;
  allMeetings: ReadonlyArray<Meeting>;
  scope: MeetingScopeChoice;
  actorUid: string;
  actorName: string;
  title: string;
  date: string;
  timeHHMM: string;
  durationMinutes: number;
  type: MeetingType;
  meetingLink?: string;
  place?: string;
  mapLink?: string;
  agendaTexts: string[];
  inviteeMode: 'all' | 'selected';
  selectedInviteeIds: string[];
  linkedPollId?: string | null;
  isElectionTemplate: boolean;
}

export async function updateMeetingSchedule(
  input: UpdateMeetingScheduleInput
): Promise<number> {
  const cleanTitle = input.title.trim().slice(0, MEETING_CONSTRAINTS.TITLE_MAX);
  if (!cleanTitle) throw new Error('মিটিংয়ের শিরোনাম দিন।');
  if (!isValidYMD(input.date) || !isValidHHMM(input.timeHHMM)) {
    throw new Error('সঠিক তারিখ ও সময় দিন।');
  }

  const duration = Math.min(
    MEETING_CONSTRAINTS.DURATION_MAX,
    Math.max(
      MEETING_CONSTRAINTS.DURATION_MIN,
      Math.round(input.durationMinutes || MEETING_CONSTRAINTS.DEFAULT_DURATION)
    )
  );

  let validatedLink: string | null = null;
  let validatedProvider: MeetingProvider | null = null;
  let cleanPlace: string | null = null;
  let validatedMapLink: string | null = null;

  if (input.type === 'online') {
    const linkCheck = validateMeetingLink(input.meetingLink ?? '');
    if (!linkCheck.ok || !linkCheck.normalizedUrl || !linkCheck.provider) {
      throw new Error(linkCheck.errorBn || 'বৈধ https:// মিটিং লিংক দিন।');
    }
    validatedLink = linkCheck.normalizedUrl;
    validatedProvider = linkCheck.provider;
  } else {
    cleanPlace = (input.place ?? '')
      .trim()
      .slice(0, MEETING_CONSTRAINTS.PLACE_MAX);
    if (!cleanPlace) throw new Error('সরাসরি মিটিংয়ের স্থান লিখুন।');
    const mapCheck = validateOptionalMapLink(input.mapLink ?? '');
    if (!mapCheck.ok) {
      throw new Error(mapCheck.errorBn || 'বৈধ ম্যাপ লিংক দিন।');
    }
    validatedMapLink = mapCheck.normalizedUrl;
  }

  const inviteeIds = resolveInviteeIds(
    input.inviteeMode,
    input.selectedInviteeIds,
    input.members,
    input.actorUid
  );
  const agenda = buildSanitizedAgenda(input.agendaTexts);
  const cleanActorName = input.actorName.trim().slice(0, 100) || 'ম্যানেজার';

  const targets: Meeting[] =
    input.scope === 'series' && input.meeting.seriesId
      ? input.allMeetings.filter(
          (m) =>
            m.seriesId === input.meeting.seriesId &&
            m.status === 'scheduled' &&
            m.date >= input.meeting.date
        )
      : [input.meeting];

  const batch = writeBatch(db);

  for (const target of targets) {
    const targetDate = target.id === input.meeting.id ? input.date : target.date;
    const { startsAtMs, endsAtMs } = computeMeetingStartEndMs(
      targetDate,
      input.timeHHMM,
      duration
    );
    const ref = doc(db, 'messes', input.mess.id, 'meetings', target.id);
    batch.update(ref, {
      title: cleanTitle,
      date: targetDate,
      timeHHMM: input.timeHHMM,
      durationMinutes: duration,
      startsAt: Timestamp.fromMillis(startsAtMs),
      endsAt: Timestamp.fromMillis(endsAtMs),
      type: input.type,
      meetingLink: validatedLink,
      provider: validatedProvider,
      place: cleanPlace,
      mapLink: validatedMapLink,
      agenda,
      inviteeMode: input.inviteeMode,
      inviteeIds,
      linkedPollId: input.linkedPollId || null,
      isElectionTemplate: Boolean(input.isElectionTemplate),
      updatedAt: serverTimestamp(),
    });
  }

  const beforeLabel = `${formatDisplayDate(input.meeting.date)} · ${input.meeting.timeHHMM}`;
  const afterLabel = `${formatDisplayDate(input.date)} · ${input.timeHHMM}`;
  const auditRef = doc(collection(db, 'messes', input.mess.id, 'auditLog'));
  batch.set(
    auditRef,
    buildAuditLogDocData({
      actorUid: input.actorUid,
      actorName: cleanActorName,
      actorRole: 'manager',
      type: 'meeting',
      text:
        targets.length > 1
          ? `মিটিং সিরিজ পরিবর্তন করেছেন: "${cleanTitle}" (${targets.length}টি)`
          : `মিটিং পরিবর্তন করেছেন: "${cleanTitle}"`,
      before: beforeLabel,
      after: afterLabel,
    })
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${input.mess.id}/meetings/${input.meeting.id}`
    );
  }

  const displayDate = formatMeetingDateTime(
    { date: input.date, timeHHMM: input.timeHHMM, startsAtMs: 0 },
    'bn'
  );
  void notifyMeetingUpdatedOrCancelled({
    messId: input.mess.id,
    messName: input.mess.name,
    meetingId: input.meeting.id,
    title: cleanTitle,
    dateTimeLabel: displayDate,
    kind: 'updated',
    seriesCount: targets.length > 1 ? targets.length : undefined,
    actorUid: input.actorUid,
    inviteeIds,
    members: input.members,
  });

  return targets.length;
}

export async function cancelMeetingWithReason(params: {
  mess: MessWithRole;
  members: ReadonlyArray<MessMember>;
  meeting: Meeting;
  allMeetings: ReadonlyArray<Meeting>;
  scope: MeetingScopeChoice;
  reason: string;
  actorUid: string;
  actorName: string;
}): Promise<number> {
  const cleanReason = params.reason
    .trim()
    .slice(0, MEETING_CONSTRAINTS.CANCEL_REASON_MAX);
  if (cleanReason.length < MEETING_CONSTRAINTS.CANCEL_REASON_MIN) {
    throw new Error('বাতিলের কারণ কমপক্ষে ৩ অক্ষরে লিখুন।');
  }

  const targets: Meeting[] =
    params.scope === 'series' && params.meeting.seriesId
      ? params.allMeetings.filter(
          (m) =>
            m.seriesId === params.meeting.seriesId &&
            m.status === 'scheduled' &&
            m.date >= params.meeting.date
        )
      : [params.meeting];

  const batch = writeBatch(db);
  for (const target of targets) {
    batch.update(doc(db, 'messes', params.mess.id, 'meetings', target.id), {
      status: 'cancelled',
      cancelReason: cleanReason,
      cancelledBy: params.actorUid,
      cancelledAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const auditRef = doc(collection(db, 'messes', params.mess.id, 'auditLog'));
  batch.set(
    auditRef,
    buildAuditLogDocData({
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: 'manager',
      type: 'meeting',
      text:
        targets.length > 1
          ? `মিটিং সিরিজ বাতিল করেছেন: "${params.meeting.title}" (${targets.length}টি)`
          : `মিটিং বাতিল করেছেন: "${params.meeting.title}"`,
      before: 'নির্ধারিত',
      after: `বাতিল (${cleanReason})`,
    })
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.mess.id}/meetings/${params.meeting.id}`
    );
  }

  void notifyMeetingUpdatedOrCancelled({
    messId: params.mess.id,
    messName: params.mess.name,
    meetingId: params.meeting.id,
    title: params.meeting.title,
    dateTimeLabel: formatMeetingDateTime(params.meeting, 'bn'),
    kind: 'cancelled',
    reason: cleanReason,
    seriesCount: targets.length > 1 ? targets.length : undefined,
    actorUid: params.actorUid,
    inviteeIds: params.meeting.inviteeIds,
    members: params.members,
  });

  return targets.length;
}

export async function submitMeetingRsvp(params: {
  messId: string;
  meeting: Meeting;
  uid: string;
  status: MeetingRsvpStatus;
}): Promise<void> {
  const ref = doc(db, 'messes', params.messId, 'meetings', params.meeting.id);
  const nextRsvps = {
    ...params.meeting.rsvps,
    [params.uid]: params.status,
  };
  try {
    await updateDoc(ref, {
      rsvps: nextRsvps,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/meetings/${params.meeting.id}`
    );
  }
}

export async function updateOfflineMemberMeetingStatus(params: {
  messId: string;
  meeting: Meeting;
  memberId: string;
  status: MeetingRsvpStatus | null;
}): Promise<void> {
  const ref = doc(db, 'messes', params.messId, 'meetings', params.meeting.id);
  const nextOffline = { ...params.meeting.offlineStatuses };
  if (params.status === null) {
    delete nextOffline[params.memberId];
  } else {
    nextOffline[params.memberId] = params.status;
  }
  try {
    await updateDoc(ref, {
      offlineStatuses: nextOffline,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/meetings/${params.meeting.id}`
    );
  }
}

export async function recordMeetingJoinClick(params: {
  messId: string;
  meeting: Meeting;
  uid: string;
}): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const ref = doc(db, 'messes', params.messId, 'meetings', params.meeting.id);
  const nextClicks = {
    ...params.meeting.joinClicks,
    [params.uid]: Date.now(),
  };
  try {
    await updateDoc(ref, {
      joinClicks: nextClicks,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    // Non-blocking: opening external link should never fail if timestamp boundary just shifted
    console.warn('Join click record failed:', err);
  }
}

export async function markMeetingDone(params: {
  messId: string;
  meeting: Meeting;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const ref = doc(db, 'messes', params.messId, 'meetings', params.meeting.id);
  try {
    await updateDoc(ref, {
      status: 'done',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/meetings/${params.meeting.id}`
    );
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: 'manager',
    type: 'meeting',
    text: `মিটিং সম্পন্ন হিসেবে চিহ্নিত করেছেন: "${params.meeting.title}"`,
    after: 'সম্পন্ন',
  });
}

export async function sendManualMeetingReminder(params: {
  mess: MessWithRole;
  members: ReadonlyArray<MessMember>;
  meeting: Meeting;
  actorUid: string;
}): Promise<void> {
  const remMs = getManualReminderCooldownRemainingMs(params.meeting);
  if (remMs > 0) {
    const mins = Math.ceil(remMs / 60_000);
    throw new Error(`আবার রিমাইন্ডার পাঠাতে ${mins} মিনিট অপেক্ষা করুন।`);
  }

  const ref = doc(db, 'messes', params.mess.id, 'meetings', params.meeting.id);
  try {
    await updateDoc(ref, {
      lastReminderAt: serverTimestamp(),
      lastReminderBy: params.actorUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.mess.id}/meetings/${params.meeting.id}`
    );
  }

  await notifyMeetingReminder({
    messId: params.mess.id,
    messName: params.mess.name,
    meetingId: params.meeting.id,
    title: params.meeting.title,
    dateTimeLabel: formatMeetingDateTime(params.meeting, 'bn'),
    kind: 'manual',
    actorUid: params.actorUid,
    inviteeIds: params.meeting.inviteeIds,
    members: params.members,
  });
}

const sessionReminderGuard = new Set<string>();

/**
 * Deterministic client-side trigger for 1-day (24h) and 1-hour (1h) meeting reminders.
 * Uses deterministic notification doc IDs (`mtg1d_...` / `mtg1h_...`) so rules prevent duplicates.
 */
export async function ensureAutoMeetingReminders(params: {
  mess: MessWithRole;
  members: ReadonlyArray<MessMember>;
  meetings: ReadonlyArray<Meeting>;
  actorUid: string;
}): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const nowMs = Date.now();
  for (const m of params.meetings) {
    if (m.status !== 'scheduled') continue;
    if (shouldTriggerMeeting1dReminder(m, nowMs)) {
      const key = `1d_${m.id}`;
      if (!sessionReminderGuard.has(key)) {
        sessionReminderGuard.add(key);
        void notifyMeetingReminder({
          messId: params.mess.id,
          messName: params.mess.name,
          meetingId: m.id,
          title: m.title,
          dateTimeLabel: formatMeetingDateTime(m, 'bn'),
          kind: '1d',
          actorUid: params.actorUid,
          inviteeIds: m.inviteeIds,
          members: params.members,
        });
      }
    }
    if (shouldTriggerMeeting1hReminder(m, nowMs)) {
      const key = `1h_${m.id}`;
      if (!sessionReminderGuard.has(key)) {
        sessionReminderGuard.add(key);
        void notifyMeetingReminder({
          messId: params.mess.id,
          messName: params.mess.name,
          meetingId: m.id,
          title: m.title,
          dateTimeLabel: formatMeetingDateTime(m, 'bn'),
          kind: '1h',
          actorUid: params.actorUid,
          inviteeIds: m.inviteeIds,
          members: params.members,
        });
      }
    }
  }
}

export async function submitAgendaSuggestion(params: {
  messId: string;
  meetingId: string;
  authorUid: string;
  authorName: string;
  text: string;
}): Promise<string> {
  const cleanText = params.text
    .trim()
    .slice(0, MEETING_CONSTRAINTS.SUGGESTION_MAX);
  if (!cleanText) {
    throw new Error('প্রস্তাবিত এজেন্ডা লিখুন।');
  }
  const ref = doc(
    collection(db, 'messes', params.messId, 'meetings', params.meetingId, 'suggestions')
  );
  try {
    await setDoc(ref, {
      messId: params.messId,
      meetingId: params.meetingId,
      authorUid: params.authorUid,
      authorName: params.authorName.trim().slice(0, 100) || 'সদস্য',
      text: cleanText,
      status: 'pending',
      declineNote: null,
      decidedBy: null,
      decidedByName: null,
      createdAt: serverTimestamp(),
      decidedAt: null,
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${params.messId}/meetings/${params.meetingId}/suggestions/${ref.id}`
    );
  }
  return ref.id;
}

export async function decideAgendaSuggestion(params: {
  messId: string;
  meetingId: string;
  suggestion: MeetingSuggestion;
  approve: boolean;
  declineNote?: string;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const meetingRef = doc(db, 'messes', params.messId, 'meetings', params.meetingId);
  const sugRef = doc(
    db,
    'messes',
    params.messId,
    'meetings',
    params.meetingId,
    'suggestions',
    params.suggestion.id
  );
  const cleanNote = params.declineNote
    ? params.declineNote.trim().slice(0, MEETING_CONSTRAINTS.DECLINE_NOTE_MAX)
    : null;
  const cleanActorName = params.actorName.trim().slice(0, 100) || 'ম্যানেজার';

  try {
    await runTransaction(db, async (tx) => {
      const mtgSnap = await tx.get(meetingRef);
      const sugSnap = await tx.get(sugRef);
      if (!mtgSnap.exists() || !sugSnap.exists()) {
        throw new Error('মিটিং বা প্রস্তাবটি পাওয়া যায়নি।');
      }
      const sugData = sugSnap.data();
      if (sugData.status !== 'pending') {
        throw new Error('এই প্রস্তাবের সিদ্ধান্ত আগেই নেওয়া হয়েছে।');
      }
      const mtgData = mtgSnap.data();
      if (mtgData.status === 'cancelled') {
        throw new Error('বাতিল হওয়া মিটিংয়ে এজেন্ডা যোগ করা যাবে না।');
      }

      tx.update(sugRef, {
        status: params.approve ? 'approved' : 'declined',
        declineNote: params.approve ? null : cleanNote || null,
        decidedBy: params.actorUid,
        decidedByName: cleanActorName,
        decidedAt: serverTimestamp(),
      });

      if (params.approve) {
        const existingAgenda = normalizeAgendaList(mtgData.agenda);
        if (existingAgenda.length >= MEETING_CONSTRAINTS.AGENDA_MAX_ITEMS) {
          throw new Error('এজেন্ডায় সর্বোচ্চ ২০টি বিষয় রাখা যায়।');
        }
        const nextAgenda: MeetingAgendaItem[] = [
          ...existingAgenda,
          {
            id: `ag_sug_${params.suggestion.id.slice(0, 24)}`,
            text: params.suggestion.text.slice(0, MEETING_CONSTRAINTS.AGENDA_ITEM_MAX),
            suggestedByUid: params.suggestion.authorUid,
            suggestedByName: params.suggestion.authorName,
          },
        ];
        tx.update(meetingRef, {
          agenda: nextAgenda,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    if (error instanceof Error && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/meetings/${params.meetingId}/suggestions/${params.suggestion.id}`
    );
  }
}

export async function publishOrUpdateMeetingMinutes(params: {
  mess: MessWithRole;
  members: ReadonlyArray<MessMember>;
  meeting: Meeting;
  decisions: string[];
  actions: MeetingActionItem[];
  linkedPollQuestion: string | null;
  linkedPollSummary: string | null;
  actorUid: string;
  actorName: string;
  publishNow: boolean;
}): Promise<void> {
  const cleanDecisions = params.decisions
    .map((d) => d.trim().slice(0, MEETING_CONSTRAINTS.DECISION_MAX))
    .filter((d) => d.length > 0)
    .slice(0, MEETING_CONSTRAINTS.DECISIONS_MAX_ITEMS);

  const cleanActions: MeetingActionItem[] = params.actions
    .map((a, idx) => ({
      id: a.id || `act_${Date.now().toString(36)}_${idx}`,
      assigneeUid: a.assigneeUid || null,
      assigneeName: a.assigneeName.trim().slice(0, 100),
      task: a.task.trim().slice(0, MEETING_CONSTRAINTS.ACTION_TASK_MAX),
      dueDate: a.dueDate && isValidYMD(a.dueDate) ? a.dueDate : null,
    }))
    .filter((a) => a.task.length > 0 && a.assigneeName.length > 0)
    .slice(0, MEETING_CONSTRAINTS.ACTIONS_MAX_ITEMS);

  if (params.publishNow && cleanDecisions.length === 0 && cleanActions.length === 0) {
    throw new Error('প্রকাশ করার আগে কমপক্ষে একটি সিদ্ধান্ত বা করণীয় লিখুন।');
  }

  const cleanActorName = params.actorName.trim().slice(0, 100) || 'ম্যানেজার';
  const wasAlreadyPublished = Boolean(params.meeting.minutes?.publishedAt);
  const shouldPublish = params.publishNow || wasAlreadyPublished;

  const minutesPayload: Record<string, unknown> = {
    decisions: cleanDecisions,
    actions: cleanActions,
    linkedPollQuestion: params.linkedPollQuestion
      ? params.linkedPollQuestion.slice(0, 200)
      : null,
    linkedPollSummary: params.linkedPollSummary
      ? params.linkedPollSummary.slice(0, 400)
      : null,
    publishedAt: wasAlreadyPublished
      ? params.meeting.minutes?.publishedAt ?? serverTimestamp()
      : shouldPublish
        ? serverTimestamp()
        : null,
    publishedBy: wasAlreadyPublished
      ? params.meeting.minutes?.publishedBy ?? params.actorUid
      : shouldPublish
        ? params.actorUid
        : null,
    publishedByName: wasAlreadyPublished
      ? params.meeting.minutes?.publishedByName ?? cleanActorName
      : shouldPublish
        ? cleanActorName
        : null,
    updatedAt: serverTimestamp(),
    updatedBy: params.actorUid,
  };

  const nextStatus: MeetingStatus =
    shouldPublish && params.meeting.status === 'scheduled'
      ? 'done'
      : params.meeting.status;

  const ref = doc(db, 'messes', params.mess.id, 'meetings', params.meeting.id);
  try {
    await updateDoc(ref, {
      minutes: minutesPayload,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.mess.id}/meetings/${params.meeting.id}`
    );
  }

  // Always record audit log for published minutes creation or post-publish edits
  if (wasAlreadyPublished) {
    const prevSummary = `${params.meeting.minutes?.decisions.length ?? 0} সিদ্ধান্ত, ${params.meeting.minutes?.actions.length ?? 0} করণীয়`;
    const nextSummary = `${cleanDecisions.length} সিদ্ধান্ত, ${cleanActions.length} করণীয়`;
    void appendAuditLog(params.mess.id, {
      actorUid: params.actorUid,
      actorName: cleanActorName,
      actorRole: 'manager',
      type: 'meeting',
      text: `প্রকাশিত মিটিংয়ের সিদ্ধান্ত এডিট করেছেন: "${params.meeting.title}"`,
      before: prevSummary,
      after: nextSummary,
    });
  } else if (shouldPublish) {
    void appendAuditLog(params.mess.id, {
      actorUid: params.actorUid,
      actorName: cleanActorName,
      actorRole: 'manager',
      type: 'meeting',
      text: `মিটিংয়ের সিদ্ধান্ত প্রকাশ করেছেন: "${params.meeting.title}"`,
      after: `${cleanDecisions.length} সিদ্ধান্ত, ${cleanActions.length} করণীয়`,
    });
  }

  // First-time publish: Notice + Chat + Invitee notifications
  if (!wasAlreadyPublished && shouldPublish) {
    const noticeLines: string[] = [];
    if (cleanDecisions.length > 0) {
      noticeLines.push('সিদ্ধান্তসমূহ:');
      cleanDecisions.forEach((d, idx) => noticeLines.push(`${idx + 1}. ${d}`));
    }
    if (cleanActions.length > 0) {
      noticeLines.push('');
      noticeLines.push('করণীয়:');
      cleanActions.forEach((a, idx) => {
        const duePart = a.dueDate ? ` (${formatDisplayDate(a.dueDate)})` : '';
        noticeLines.push(`${idx + 1}. ${a.assigneeName}: ${a.task}${duePart}`);
      });
    }
    if (params.linkedPollSummary) {
      noticeLines.push('');
      noticeLines.push(`সংযুক্ত ভোট: ${params.linkedPollSummary}`);
    }

    // Notice board is mess-wide — only auto-post to Notice & Chat when meeting invited all members
    // so invitee-only private meetings never leak minutes to non-invitees!
    if (params.meeting.inviteeMode === 'all') {
      void createNotice({
        messId: params.mess.id,
        actorUid: params.actorUid,
        actorName: cleanActorName,
        actorRole: 'manager',
        title: `মিটিংয়ের সিদ্ধান্ত: ${params.meeting.title}`.slice(0, 140),
        body: noticeLines.join('\n').slice(0, 1900),
        pinned: false,
        expiresAt: null,
      }).catch(() => {});

      const chatText = `মিটিংয়ের সিদ্ধান্ত প্রকাশিত: ${params.meeting.title}\n${noticeLines
        .slice(0, 5)
        .join('\n')}\nবিস্তারিত দেখুন ও আলোচনা করুন: /app/meetings?mess=${params.mess.id}&meeting=${params.meeting.id}`;
      void sendPollSystemMessageToChat({
        messId: params.mess.id,
        senderId: params.actorUid,
        senderName: cleanActorName,
        text: chatText,
      });
    }

    void notifyMeetingMinutesPublished({
      messId: params.mess.id,
      messName: params.mess.name,
      meetingId: params.meeting.id,
      title: params.meeting.title,
      decisionCount: cleanDecisions.length,
      actionCount: cleanActions.length,
      actorUid: params.actorUid,
      inviteeIds: params.meeting.inviteeIds,
      members: params.members,
    });
  }
}
