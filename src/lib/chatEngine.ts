import type { Timestamp } from 'firebase/firestore';
import {
  addDaysYMD,
  formatDisplayDate,
  formatTimeBangla,
  getDhakaNowHHMM,
  getTodayDhakaYMD,
  timestampToDhakaYMD,
} from './dateUtils';
import type { AppLanguage } from './i18n';
import type { MessMember } from './messService';

export const CHAT_CONSTRAINTS = {
  TEXT_MAX: 2000,
  SENDER_NAME_MAX: 100,
  REPLY_SNIPPET_MAX: 120,
  MAX_MENTIONS: 20,
  MAX_PINNED: 3,
  PAGE_SIZE: 50,
  EDIT_WINDOW_MS: 15 * 60 * 1000,
} as const;

export interface ChatReplyPreview {
  senderName: string;
  textSnippet: string;
}

export interface ChatMessage {
  id: string;
  messId: string;
  senderId: string;
  senderName: string;
  text: string;
  imageUrl: string | null;
  replyToId: string | null;
  replyPreview: ChatReplyPreview | null;
  mentions: string[];
  pinned: boolean;
  pinnedBy: string | null;
  pinnedAt?: Timestamp | null;
  pinnedAtMs: number;
  editedAt?: Timestamp | null;
  editedAtMs: number;
  deleted: boolean;
  deletedBy: string | null;
  deletedAt?: Timestamp | null;
  deletedAtMs: number;
  createdAt?: Timestamp | null;
  createdAtMs: number;
}

export interface ChatReadCursor {
  memberId: string;
  messId: string;
  uid: string;
  lastReadAt?: Timestamp | null;
  lastReadAtMs: number;
  lastReadMessageId: string | null;
}

export interface ChatUnreadSummary {
  ready: boolean;
  unreadCount: number;
  hasMoreThanLimit: boolean;
  firstUnreadMessageId: string | null;
  lastReadAtMs: number;
}

export interface MentionCandidate {
  uid: string;
  memberId: string;
  name: string;
  photoURL?: string;
  role: 'manager' | 'member';
}

export interface MessChatSettings {
  chatEnabled: boolean;
  chatManagerOnly: boolean;
}

export function normalizeMessChatSettings(raw?: {
  chatEnabled?: unknown;
  chatManagerOnly?: unknown;
}): MessChatSettings {
  return {
    chatEnabled: raw?.chatEnabled !== false,
    chatManagerOnly: raw?.chatManagerOnly === true,
  };
}

export function sortChatMessagesAsc(messages: ReadonlyArray<ChatMessage>): ChatMessage[] {
  return [...messages].sort((a, b) => {
    const ta = a.createdAtMs || 0;
    const tb = b.createdAtMs || 0;
    if (ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });
}

export function mergeChatMessagesAsc(
  older: ReadonlyArray<ChatMessage>,
  latest: ReadonlyArray<ChatMessage>
): ChatMessage[] {
  const map = new Map<string, ChatMessage>();
  for (const m of older) map.set(m.id, m);
  for (const m of latest) map.set(m.id, m);
  return sortChatMessagesAsc(Array.from(map.values()));
}

export function getActivePinnedMessages(
  messages: ReadonlyArray<ChatMessage>
): ChatMessage[] {
  return messages
    .filter((m) => m.pinned && !m.deleted)
    .sort((a, b) => {
      const pa = a.pinnedAtMs || a.createdAtMs || 0;
      const pb = b.pinnedAtMs || b.createdAtMs || 0;
      if (pa !== pb) return pa - pb;
      return a.id.localeCompare(b.id);
    });
}

export function canEditChatMessage(
  msg: Pick<ChatMessage, 'deleted' | 'senderId' | 'createdAtMs' | 'text'>,
  actorUid: string,
  nowMs: number = Date.now()
): boolean {
  if (!actorUid || msg.deleted) return false;
  if (msg.senderId !== actorUid) return false;
  if (!msg.text.trim()) return false;
  if (!msg.createdAtMs || msg.createdAtMs <= 0) return false;
  const elapsed = nowMs - msg.createdAtMs;
  return elapsed >= 0 && elapsed <= CHAT_CONSTRAINTS.EDIT_WINDOW_MS;
}

export function canDeleteChatMessage(
  msg: Pick<ChatMessage, 'deleted' | 'senderId'>,
  actorUid: string,
  isActiveManager: boolean
): boolean {
  if (!actorUid || msg.deleted) return false;
  return isActiveManager || msg.senderId === actorUid;
}

export function canSendChatMessage(params: {
  isActiveMember: boolean;
  isActiveManager: boolean;
  messDeactivated?: boolean;
  chatEnabled: boolean;
  chatManagerOnly: boolean;
}): boolean {
  if (!params.isActiveMember || params.messDeactivated) return false;
  if (!params.chatEnabled) return false;
  if (params.chatManagerOnly && !params.isActiveManager) return false;
  return true;
}

export function buildReplySnippet(msg: Pick<ChatMessage, 'deleted' | 'text' | 'imageUrl'>): string {
  if (msg.deleted) return 'মুছে ফেলা মেসেজ';
  const clean = msg.text.replace(/\s+/g, ' ').trim();
  if (!clean && msg.imageUrl) return '[ছবি]';
  if (clean.length <= CHAT_CONSTRAINTS.REPLY_SNIPPET_MAX) return clean;
  return `${clean.slice(0, CHAT_CONSTRAINTS.REPLY_SNIPPET_MAX - 1)}…`;
}

export function getMentionableMembers(
  members: ReadonlyArray<MessMember>,
  excludeUid?: string
): MentionCandidate[] {
  return members
    .filter(
      (m) =>
        m.status === 'active' &&
        !m.isOffline &&
        Boolean(m.uid) &&
        m.uid !== excludeUid
    )
    .map((m) => ({
      uid: m.uid as string,
      memberId: m.id,
      name: m.name,
      photoURL: m.photoURL,
      role: m.role,
    }));
}

export function extractMentionedUids(
  text: string,
  candidates: ReadonlyArray<MentionCandidate>,
  selectedDraftMentions: ReadonlyArray<{ uid: string; name: string }> = []
): string[] {
  if (!text.trim()) return [];
  const lowerText = text.toLowerCase();
  const matched = new Set<string>();

  for (const picked of selectedDraftMentions) {
    const cleanName = picked.name.trim().toLowerCase();
    if (cleanName && lowerText.includes(`@${cleanName}`)) {
      matched.add(picked.uid);
    }
  }

  for (const c of candidates) {
    const cleanName = c.name.trim().toLowerCase();
    if (cleanName && lowerText.includes(`@${cleanName}`)) {
      matched.add(c.uid);
    }
  }

  return Array.from(matched).slice(0, CHAT_CONSTRAINTS.MAX_MENTIONS);
}

/**
 * Computes unread message count + first unread message ID from the latest 50 messages
 * and the member's `lastReadAtMs` cursor.
 * - Ignores deleted messages and messages sent by the viewer themselves.
 * - Messages still waiting on local serverTimestamp resolution (createdAtMs === 0) are ignored.
 */
export function computeChatUnreadSummary(params: {
  messages: ReadonlyArray<ChatMessage>;
  lastReadAtMs: number;
  lastReadMessageId?: string | null;
  viewerUid: string;
}): Omit<ChatUnreadSummary, 'ready'> {
  const { messages, lastReadAtMs, lastReadMessageId, viewerUid } = params;
  const sorted = sortChatMessagesAsc(messages);
  let unreadCount = 0;
  let firstUnreadMessageId: string | null = null;

  for (const m of sorted) {
    if (m.deleted) continue;
    if (m.senderId === viewerUid) continue;
    if (lastReadMessageId && m.id === lastReadMessageId) continue;
    if (m.createdAtMs <= 0) continue;
    if (m.createdAtMs > lastReadAtMs) {
      unreadCount += 1;
      if (!firstUnreadMessageId) {
        firstUnreadMessageId = m.id;
      }
    }
  }

  return {
    unreadCount,
    hasMoreThanLimit: unreadCount >= CHAT_CONSTRAINTS.PAGE_SIZE,
    firstUnreadMessageId,
    lastReadAtMs,
  };
}

/**
 * Counts how many other ACTIVE APP members (excluding sender and offline members)
 * have a chat read cursor at or after the message's creation timestamp (or matching ID).
 */
export function computeMessageSeenStats(params: {
  message: Pick<ChatMessage, 'id' | 'senderId' | 'createdAtMs' | 'deleted'>;
  reads: ReadonlyArray<ChatReadCursor>;
  members: ReadonlyArray<MessMember>;
}): { seenCount: number; seenMembers: MessMember[] } {
  const { message, reads, members } = params;
  if (message.deleted || message.createdAtMs <= 0) {
    return { seenCount: 0, seenMembers: [] };
  }

  const activeAppMemberByUid = new Map<string, MessMember>();
  for (const m of members) {
    if (m.status === 'active' && !m.isOffline && m.uid && m.uid !== message.senderId) {
      activeAppMemberByUid.set(m.uid, m);
    }
  }

  const seenMembers: MessMember[] = [];
  const seenUids = new Set<string>();

  for (const r of reads) {
    const uid = r.uid || r.memberId;
    const member = activeAppMemberByUid.get(uid);
    if (!member || seenUids.has(uid)) continue;

    const readReachedMessage =
      (r.lastReadAtMs > 0 && r.lastReadAtMs >= message.createdAtMs) ||
      r.lastReadMessageId === message.id;

    if (readReachedMessage) {
      seenUids.add(uid);
      seenMembers.push(member);
    }
  }

  return {
    seenCount: seenMembers.length,
    seenMembers,
  };
}

export function formatChatDayLabel(
  ymd: string,
  lang: AppLanguage,
  todayYMD: string = getTodayDhakaYMD()
): string {
  const yesterdayYMD = addDaysYMD(todayYMD, -1);
  if (ymd === todayYMD) {
    return lang === 'en' ? 'Today' : 'আজ';
  }
  if (ymd === yesterdayYMD) {
    return lang === 'en' ? 'Yesterday' : 'গতকাল';
  }
  return formatDisplayDate(ymd, lang);
}

export function formatChatMessageTime(
  ms: number,
  lang: AppLanguage
): string {
  if (!ms || ms <= 0) {
    return lang === 'en' ? 'Sending...' : 'পাঠানো হচ্ছে...';
  }
  const dt = new Date(ms);
  const hhmm = getDhakaNowHHMM(dt);
  if (lang === 'en') {
    const [hStr, mStr] = hhmm.split(':');
    const h24 = Number(hStr);
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    const suffix = h24 >= 12 ? 'PM' : 'AM';
    return `${h12}:${mStr} ${suffix}`;
  }
  return formatTimeBangla(hhmm);
}

export function getChatMessageDhakaYMD(
  msg: Pick<ChatMessage, 'createdAt' | 'createdAtMs'>,
  todayYMD: string = getTodayDhakaYMD()
): string {
  if (msg.createdAt) {
    return timestampToDhakaYMD(msg.createdAt);
  }
  if (msg.createdAtMs > 0) {
    return timestampToDhakaYMD(new Date(msg.createdAtMs));
  }
  return todayYMD;
}

export function getActiveChatAppMembersCount(
  members: ReadonlyArray<MessMember>
): number {
  return members.filter(
    (m) => m.status === 'active' && !m.isOffline && Boolean(m.uid)
  ).length;
}
