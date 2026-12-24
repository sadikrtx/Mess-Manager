import type { Timestamp } from 'firebase/firestore';
import { isValidYMD } from './dateUtils';

export interface Notice {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  /** Optional plain YYYY-MM-DD expiry date (Asia/Dhaka). Expired once todayYMD > expiresAt. */
  expiresAt: string | null;
  source: 'mess' | 'platform';
  senderName: string | null;
  broadcastId: string | null;
  createdBy: string;
  createdByName: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
  deleted: boolean;
  /** UIDs of active members who tapped "দেখেছি ✓" */
  seenBy: string[];
}

export interface NoticeMemberRef {
  id: string;
  uid: string | null;
  name: string;
  status: 'active' | 'left';
  isOffline: boolean;
  photoURL?: string;
}

export const NOTICE_CONSTRAINTS = {
  TITLE_MIN: 1,
  TITLE_MAX: 150,
  BODY_MIN: 1,
  BODY_MAX: 2000,
} as const;

export function normalizeNoticeDoc(
  docId: string,
  data: Record<string, unknown>
): Notice {
  const rawExpires = typeof data.expiresAt === 'string' ? data.expiresAt.trim() : null;
  const expiresAt = rawExpires && isValidYMD(rawExpires) ? rawExpires : null;
  const rawSeenBy = Array.isArray(data.seenBy)
    ? data.seenBy.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    : [];

  const source = data.source === 'platform' ? 'platform' : 'mess';
  const senderName =
    typeof data.senderName === 'string' && data.senderName.trim()
      ? data.senderName.trim()
      : source === 'platform'
        ? 'মেস ফ্যামিলি টিম'
        : null;
  const broadcastId =
    typeof data.broadcastId === 'string' && data.broadcastId.trim()
      ? data.broadcastId.trim()
      : null;

  return {
    id: docId,
    title: String(data.title ?? '').trim(),
    body: String(data.body ?? '').trim(),
    pinned: Boolean(data.pinned),
    expiresAt,
    source,
    senderName,
    broadcastId,
    createdBy: String(data.createdBy ?? ''),
    createdByName:
      senderName ?? String(data.createdByName ?? 'ম্যানেজার'),
    createdAt: (data.createdAt as Timestamp | null | undefined) ?? null,
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
    deleted: Boolean(data.deleted),
    seenBy: Array.from(new Set(rawSeenBy)),
  };
}

/**
 * A notice is expired when it has an expiresAt YYYY-MM-DD date strictly before todayYMD (Asia/Dhaka).
 * On the expiry date itself it remains visible until midnight Dhaka time.
 */
export function isNoticeExpired(notice: Notice, todayYMD: string): boolean {
  if (!notice.expiresAt || !isValidYMD(notice.expiresAt)) return false;
  return todayYMD > notice.expiresAt;
}

function getNoticeCreatedMs(notice: Notice): number {
  if (notice.createdAt && typeof notice.createdAt.toMillis === 'function') {
    return notice.createdAt.toMillis();
  }
  return 0;
}

/**
 * Partitions non-deleted notices into `active` and `expired`,
 * sorting active notices with pinned first, then newest first.
 */
export function partitionAndSortNotices(
  notices: Notice[],
  todayYMD: string
): { active: Notice[]; expired: Notice[] } {
  const active: Notice[] = [];
  const expired: Notice[] = [];

  for (const notice of notices) {
    if (notice.deleted) continue;
    if (isNoticeExpired(notice, todayYMD)) {
      expired.push(notice);
    } else {
      active.push(notice);
    }
  }

  active.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    const diff = getNoticeCreatedMs(b) - getNoticeCreatedMs(a);
    if (diff !== 0) return diff;
    return b.id.localeCompare(a.id);
  });

  expired.sort((a, b) => {
    const diff = getNoticeCreatedMs(b) - getNoticeCreatedMs(a);
    if (diff !== 0) return diff;
    return b.id.localeCompare(a.id);
  });

  return { active, expired };
}

/**
 * Picks the single preview notice for হোম dashboard:
 * latest pinned active notice if any, otherwise latest active notice.
 */
export function getLatestHomeNotice(notices: Notice[], todayYMD: string): Notice | null {
  const { active } = partitionAndSortNotices(notices, todayYMD);
  return active.length > 0 ? active[0] : null;
}

export interface NoticeSeenStats {
  seenMembers: NoticeMemberRef[];
  unseenMembers: NoticeMemberRef[];
  seenCount: number;
  totalEligible: number;
  offlineCount: number;
}

/**
 * Computes who saw and who has not yet seen a notice across all active mess members.
 * Offline members cannot tap "দেখেছি", so they count in totalEligible and unseenMembers
 * with offlineCount surfaced for transparent UI display.
 */
export function computeNoticeSeenStats(
  notice: Notice,
  members: NoticeMemberRef[]
): NoticeSeenStats {
  const seenSet = new Set(notice.seenBy);
  const seenKeys = new Set<string>();
  const eligible: NoticeMemberRef[] = [];
  let offlineCount = 0;

  for (const m of members) {
    if (m.status !== 'active') continue;
    const isAppLinked = !m.isOffline && typeof m.uid === 'string' && m.uid.length > 0;
    const key = isAppLinked ? `uid:${m.uid}` : `id:${m.id}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    eligible.push(m);
    if (!isAppLinked) offlineCount += 1;
  }

  const seenMembers: NoticeMemberRef[] = [];
  const unseenMembers: NoticeMemberRef[] = [];

  for (const m of eligible) {
    if (!m.isOffline && m.uid && seenSet.has(m.uid)) {
      seenMembers.push(m);
    } else {
      unseenMembers.push(m);
    }
  }

  return {
    seenMembers,
    unseenMembers,
    seenCount: seenMembers.length,
    totalEligible: eligible.length,
    offlineCount,
  };
}
