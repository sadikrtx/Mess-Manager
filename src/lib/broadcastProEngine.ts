import type { AppLanguage } from './i18n';

export type BroadcastProSegment =
  | 'all'
  | 'area'
  | 'new_7d'
  | 'inactive_14d'
  | 'managers_only'
  | 'members_only'
  | 'verified_messes'
  | 'single';

export type BroadcastStatus = 'sent' | 'scheduled' | 'cancelled';

export interface BroadcastTemplateItem {
  id: string;
  name: string;
  title: string;
  body: string;
  segment: BroadcastProSegment;
  segmentArea?: string;
  deepLink: string;
  sendPush: boolean;
  updatedAtMs: number;
}

export interface BroadcastProDoc {
  id: string;
  title: string;
  body: string;
  expiresAt: string | null;
  targetMode: 'all' | 'single';
  segment: BroadcastProSegment;
  segmentArea: string | null;
  targetMessId: string | null;
  targetMessName: string | null;
  targetMessIds: string[];
  status: BroadcastStatus;
  scheduledForMs: number | null;
  sentAtMs: number | null;
  deepLink: string | null;
  sendPush: boolean;
  deliveredNotifCount: number;
  pushEligibleCount: number;
  isTest: boolean;
  createdByEmail: string;
  createdAtMs: number | null;
  active: boolean;
  cancelledAtMs: number | null;
  cancelledByEmail: string | null;
}

export interface BroadcastDeliveryStats {
  deliveredNotifs: number;
  readNotifs: number;
  noticeSeenCount: number;
}

export interface BroadcastMessLite {
  id: string;
  name: string;
  area: string;
  deactivated?: boolean;
  closed?: boolean;
  verified?: boolean;
  lastActivityAtMs?: number | null;
  createdAtMs?: number | null;
  memberCount?: number;
}

export interface BroadcastUserLite {
  uid: string;
  name: string;
  createdAtMs?: number | null;
  lastActiveAtMs?: number | null;
  deactivated?: boolean;
  hasPushToken?: boolean;
}

export interface BroadcastRecipientDirectory {
  /** messId -> manager UIDs in that mess */
  managerUidsByMess: Record<string, string[]>;
  /** messId -> non-manager active member UIDs in that mess */
  memberUidsByMess: Record<string, string[]>;
  /** uid -> user summary */
  usersByUid: Record<string, BroadcastUserLite>;
  /** Whether push token counts were readable */
  pushInfoLoaded: boolean;
}

export interface ResolvedBroadcastAudience {
  messes: BroadcastMessLite[];
  targetUids: string[];
  managerUids: string[];
  memberUids: string[];
  pushEligibleCount: number;
}

export const BROADCAST_DEEP_LINK_PRESETS: Array<{
  route: string;
  bn: string;
  en: string;
}> = [
  { route: '', bn: 'কোনো লিংক নেই', en: 'No deep link' },
  { route: '/app/notices', bn: 'নোটিশ বোর্ড', en: 'Notice Board' },
  { route: '/app/hisab', bn: 'হিসাব পাতা', en: 'Hisab Summary' },
  { route: '/app/meal', bn: 'মিল পাতা', en: 'Meals' },
  { route: '/app/bazar', bn: 'বাজার পাতা', en: 'Bazar' },
  { route: '/app/tolet', bn: 'সিট খুঁজুন (To-Let)', en: 'Seat Search (To-Let)' },
  { route: '/app/feed', bn: 'কমিউনিটি ফিড', en: 'Community Feed' },
  { route: '/app/profile', bn: 'প্রোফাইল ও পারফরম্যান্স', en: 'Profile & Score' },
];

export const BROADCAST_SEGMENT_OPTIONS: Array<{
  id: BroadcastProSegment;
  bn: string;
  en: string;
  hintBn: string;
  hintEn: string;
}> = [
  {
    id: 'all',
    bn: 'সবাই',
    en: 'All',
    hintBn: 'সব সক্রিয় মেস ও ব্যবহারকারী',
    hintEn: 'All active messes & users',
  },
  {
    id: 'area',
    bn: 'এলাকা',
    en: 'By Area',
    hintBn: 'নির্বাচিত এলাকার মেস',
    hintEn: 'Messes in chosen area',
  },
  {
    id: 'new_7d',
    bn: 'নতুন ৭ দিন',
    en: 'New 7d',
    hintBn: 'গত ৭ দিনে তৈরি মেস/অ্যাকাউন্ট',
    hintEn: 'Joined within last 7 days',
  },
  {
    id: 'inactive_14d',
    bn: 'নিষ্ক্রিয় ১৪+ দিন',
    en: 'Inactive 14d+',
    hintBn: '১৪+ দিন কোনো অ্যাক্টিভিটি নেই',
    hintEn: 'No activity for 14+ days',
  },
  {
    id: 'managers_only',
    bn: 'শুধু ম্যানেজার',
    en: 'Managers Only',
    hintBn: 'সক্রিয় মেসের ম্যানেজাররা',
    hintEn: 'Active mess managers',
  },
  {
    id: 'members_only',
    bn: 'শুধু সদস্য',
    en: 'Members Only',
    hintBn: 'ম্যানেজার বাদে সাধারণ সদস্যরা',
    hintEn: 'Non-manager members only',
  },
  {
    id: 'verified_messes',
    bn: 'যাচাইকৃত মেস',
    en: 'Verified Messes',
    hintBn: 'শুধু Verified ব্যাজপ্রাপ্ত মেস',
    hintEn: 'Only verified messes',
  },
  {
    id: 'single',
    bn: 'নির্দিষ্ট মেস',
    en: 'Single Mess',
    hintBn: 'একটি নির্বাচিত মেস',
    hintEn: 'One specific mess',
  },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

export function normalizeBroadcastDeepLink(raw: string): string | null {
  const clean = raw.trim();
  if (!clean) return null;
  if (!clean.startsWith('/app')) return null;
  if (clean.includes('://') || clean.startsWith('//')) return null;
  return clean.slice(0, 120);
}

export function formatBroadcastSegmentLabel(
  segment: BroadcastProSegment,
  area: string | null | undefined,
  messName: string | null | undefined,
  lang: AppLanguage
): string {
  const bn = lang !== 'en';
  switch (segment) {
    case 'all':
      return bn ? 'সকল সক্রিয়' : 'All active';
    case 'area':
      return area?.trim()
        ? bn
          ? `এলাকা: ${area.trim()}`
          : `Area: ${area.trim()}`
        : bn
          ? 'এলাকাভিত্তিক'
          : 'By area';
    case 'new_7d':
      return bn ? 'নতুন (৭ দিন)' : 'New 7d';
    case 'inactive_14d':
      return bn ? 'নিষ্ক্রিয় (১৪+ দিন)' : 'Inactive 14d+';
    case 'managers_only':
      return bn ? 'শুধু ম্যানেজার' : 'Managers only';
    case 'members_only':
      return bn ? 'শুধু সদস্য' : 'Members only';
    case 'verified_messes':
      return bn ? 'যাচাইকৃত মেস' : 'Verified messes';
    case 'single':
      return messName?.trim() || (bn ? 'নির্দিষ্ট মেস' : 'Single mess');
    default:
      return bn ? 'সকল সক্রিয়' : 'All active';
  }
}

export function formatDhakaDateTime(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return '—';
  }
}

/**
 * Converts a Dhaka (UTC+6) YYYY-MM-DD + HH:MM pair into UTC epoch ms.
 */
export function dhakaDateTimeToMs(dateYMD: string, timeHHMM: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateYMD)) return null;
  if (!/^\d{2}:\d{2}$/.test(timeHHMM)) return null;
  const [y, m, d] = dateYMD.split('-').map(Number);
  const [hh, mm] = timeHHMM.split(':').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31 || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  const utcMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0) - DHAKA_OFFSET_MS;
  return Number.isFinite(utcMs) ? utcMs : null;
}

/**
 * Returns default Asia/Dhaka date/time inputs offset by `addMinutes`.
 */
export function getDefaultDhakaScheduleInputs(addMinutes = 60): {
  dateYMD: string;
  timeHHMM: string;
} {
  const shifted = new Date(Date.now() + addMinutes * 60_000 + DHAKA_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return { dateYMD: `${y}-${m}-${d}`, timeHHMM: `${hh}:${mm}` };
}

function getEffectiveLastActiveMs(
  lastActiveAtMs: number | null | undefined,
  createdAtMs: number | null | undefined
): number | null {
  const l = lastActiveAtMs && Number.isFinite(lastActiveAtMs) ? lastActiveAtMs : null;
  const c = createdAtMs && Number.isFinite(createdAtMs) ? createdAtMs : null;
  if (l && c) return Math.max(l, c);
  return l ?? c ?? null;
}

/**
 * Pure audience resolver yielding exact matching messes AND unique real user UIDs.
 */
export function resolveBroadcastRecipients(params: {
  messes: ReadonlyArray<BroadcastMessLite>;
  directory: BroadcastRecipientDirectory;
  segment: BroadcastProSegment;
  area?: string;
  singleMessId?: string;
  nowMs?: number;
}): ResolvedBroadcastAudience {
  const nowMs = params.nowMs ?? Date.now();
  const activeMesses = params.messes.filter((m) => !m.deactivated && !m.closed);

  let matchedMesses: BroadcastMessLite[] = activeMesses;
  switch (params.segment) {
    case 'single':
      matchedMesses = params.singleMessId
        ? activeMesses.filter((m) => m.id === params.singleMessId)
        : [];
      break;
    case 'area': {
      const target = (params.area ?? '').trim().toLowerCase();
      matchedMesses = target
        ? activeMesses.filter((m) => m.area.trim().toLowerCase().includes(target))
        : [];
      break;
    }
    case 'new_7d':
      matchedMesses = activeMesses.filter(
        (m) => Boolean(m.createdAtMs && nowMs - m.createdAtMs <= 7 * DAY_MS)
      );
      break;
    case 'inactive_14d':
      matchedMesses = activeMesses.filter((m) => {
        const ref = getEffectiveLastActiveMs(m.lastActivityAtMs, m.createdAtMs);
        return Boolean(ref && nowMs - ref >= 14 * DAY_MS);
      });
      break;
    case 'verified_messes':
      matchedMesses = activeMesses.filter((m) => m.verified === true);
      break;
    case 'managers_only':
    case 'members_only':
    case 'all':
    default:
      matchedMesses = activeMesses;
      break;
  }

  const managerSet = new Set<string>();
  const memberSet = new Set<string>();
  for (const mess of matchedMesses) {
    for (const uid of params.directory.managerUidsByMess[mess.id] ?? []) {
      const u = params.directory.usersByUid[uid];
      if (!u?.deactivated) managerSet.add(uid);
    }
    for (const uid of params.directory.memberUidsByMess[mess.id] ?? []) {
      const u = params.directory.usersByUid[uid];
      if (!u?.deactivated) memberSet.add(uid);
    }
  }

  // Also include standalone non-deactivated users matching user-level segments
  let targetSet = new Set<string>();
  if (params.segment === 'managers_only') {
    targetSet = new Set(managerSet);
  } else if (params.segment === 'members_only') {
    for (const uid of memberSet) {
      if (!managerSet.has(uid)) targetSet.add(uid);
    }
  } else if (params.segment === 'new_7d') {
    for (const uid of [...managerSet, ...memberSet]) targetSet.add(uid);
    for (const u of Object.values(params.directory.usersByUid)) {
      if (!u.deactivated && u.createdAtMs && nowMs - u.createdAtMs <= 7 * DAY_MS) {
        targetSet.add(u.uid);
      }
    }
  } else if (params.segment === 'inactive_14d') {
    for (const uid of [...managerSet, ...memberSet]) targetSet.add(uid);
    for (const u of Object.values(params.directory.usersByUid)) {
      const ref = getEffectiveLastActiveMs(u.lastActiveAtMs, u.createdAtMs);
      if (!u.deactivated && ref && nowMs - ref >= 14 * DAY_MS) {
        targetSet.add(u.uid);
      }
    }
  } else if (params.segment === 'all') {
    for (const uid of [...managerSet, ...memberSet]) targetSet.add(uid);
    for (const u of Object.values(params.directory.usersByUid)) {
      if (!u.deactivated) targetSet.add(u.uid);
    }
  } else {
    for (const uid of [...managerSet, ...memberSet]) targetSet.add(uid);
  }

  const targetUids = Array.from(targetSet);
  let pushEligibleCount = 0;
  for (const uid of targetUids) {
    if (params.directory.usersByUid[uid]?.hasPushToken) {
      pushEligibleCount += 1;
    }
  }

  return {
    messes: matchedMesses,
    targetUids,
    managerUids: Array.from(managerSet).filter((uid) => targetSet.has(uid)),
    memberUids: Array.from(memberSet).filter(
      (uid) => targetSet.has(uid) && (params.segment !== 'members_only' || !managerSet.has(uid))
    ),
    pushEligibleCount,
  };
}
