import type { AppLanguage } from './i18n';
import { isWithinLastNDays } from './adminEngine';
import { isToLetPostExpired, type ToLetPost } from './toLetEngine';
import { normalizeCanonicalArea } from './areaDiscoveryEngine';

export type MessLifecycleBucket =
  | 'active'       // ≤ 7d
  | 'slow'         // 8–30d
  | 'at_risk'      // 31–90d
  | 'inactive_90'  // 90d+ idle
  | 'closed'       // closed by last member leaving
  | 'deactivated'; // admin deactivated

export type UserLifecycleBucket =
  | 'active'
  | 'inactive_30d'
  | 'banned'
  | 'deactivated';

export type MessHealthFlagId =
  | 'no_bazar_14d'
  | 'fund_negative_long'
  | 'manager_inactive';

export interface MessHealthFlag {
  id: MessHealthFlagId;
  bn: string;
  en: string;
  severity: 'warn' | 'danger';
}

export type BroadcastSegment =
  | 'all'
  | 'area'
  | 'managers_only'
  | 'inactive'
  | 'single';

export interface AreaSeatStat {
  area: string;
  postCount: number;
  vacantSeats: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function getMessDaysIdle(
  lastActivityAtMs: number | null | undefined,
  createdAtMs: number | null | undefined,
  nowMs: number = Date.now()
): number | null {
  const validLast =
    lastActivityAtMs && Number.isFinite(lastActivityAtMs) ? lastActivityAtMs : null;
  const validCreated =
    createdAtMs && Number.isFinite(createdAtMs) ? createdAtMs : null;
  const ref =
    validLast && validCreated
      ? Math.max(validLast, validCreated)
      : validLast ?? validCreated ?? null;
  if (!ref || !Number.isFinite(ref)) return null;
  return Math.max(0, Math.floor((nowMs - ref) / DAY_MS));
}

/**
 * Classifies a mess into lifecycle buckets:
 * সক্রিয় ≤7d / ধীর 8–30d / বন্ধপ্রায় 31–90d / নিষ্ক্রিয় 90d+ / বন্ধ মেস / নিষ্ক্রিয়
 */
export function classifyMessStatus(
  mess: {
    deactivated?: boolean;
    closed?: boolean;
    lastActivityAtMs?: number | null;
    createdAtMs?: number | null;
  },
  nowMs: number = Date.now()
): MessLifecycleBucket {
  if (mess.deactivated) return 'deactivated';
  if (mess.closed) return 'closed';
  const days = getMessDaysIdle(mess.lastActivityAtMs, mess.createdAtMs, nowMs);
  if (days === null) return 'slow';
  if (days <= 7) return 'active';
  if (days <= 30) return 'slow';
  if (days <= 90) return 'at_risk';
  return 'inactive_90';
}

export function getMessStatusLabel(
  bucket: MessLifecycleBucket,
  lang: AppLanguage
): string {
  switch (bucket) {
    case 'active':
      return lang === 'en' ? 'Active (≤7d)' : 'সক্রিয় (≤7d)';
    case 'slow':
      return lang === 'en' ? 'Slow (8–30d)' : 'ধীর (8–30d)';
    case 'at_risk':
      return lang === 'en' ? 'At risk (31–90d)' : 'বন্ধপ্রায় (31–90d)';
    case 'inactive_90':
      return lang === 'en' ? 'Inactive (90d+)' : 'নিষ্ক্রিয় (90d+)';
    case 'closed':
      return lang === 'en' ? 'Closed' : 'বন্ধ মেস';
    case 'deactivated':
      return lang === 'en' ? 'Deactivated' : 'নিষ্ক্রিয়';
  }
}

export function getMessStatusBadgeClass(bucket: MessLifecycleBucket): string {
  switch (bucket) {
    case 'active':
      return 'bg-[#EAF4EE] text-[#0B5D3B] dark:bg-[#153024] dark:text-[#6EE7B7]';
    case 'slow':
      return 'bg-[#FFF7ED] text-[#C2410C] dark:bg-[#2F1E10] dark:text-[#FDBA74]';
    case 'at_risk':
      return 'bg-[#FEF3C7] text-[#92400E] dark:bg-[#2E2510] dark:text-[#FCD34D]';
    case 'inactive_90':
      return 'bg-[#F1F5F2] text-[#5B6B62] dark:bg-[#1D2823] dark:text-[#98ABA0]';
    case 'closed':
      return 'bg-[#EEF2F0] text-[#475569] dark:bg-[#1B2420] dark:text-[#98ABA0]';
    case 'deactivated':
      return 'bg-[#FEF2F2] text-[#DC2626] dark:bg-[#311618] dark:text-[#FCA5A5]';
  }
}

export function classifyUserStatus(
  user: {
    deactivated?: boolean;
    feedBanned?: boolean;
    lastActiveAtMs?: number | null;
    createdAtMs?: number | null;
  },
  nowMs: number = Date.now()
): UserLifecycleBucket {
  if (user.deactivated) return 'deactivated';
  if (user.feedBanned) return 'banned';
  const ref = user.lastActiveAtMs ?? user.createdAtMs ?? null;
  if (!ref) return 'inactive_30d';
  if (nowMs - ref > 30 * DAY_MS) return 'inactive_30d';
  return 'active';
}

export function getUserStatusLabel(
  bucket: UserLifecycleBucket,
  lang: AppLanguage
): string {
  switch (bucket) {
    case 'active':
      return lang === 'en' ? 'Active' : 'সক্রিয়';
    case 'inactive_30d':
      return lang === 'en' ? 'Inactive 30d+' : 'নিষ্ক্রিয় 30d+';
    case 'banned':
      return lang === 'en' ? 'Feed Banned' : 'ফিডে নিষিদ্ধ';
    case 'deactivated':
      return lang === 'en' ? 'Disabled' : 'অ্যাকাউন্ট বন্ধ';
  }
}

export function getUserStatusBadgeClass(bucket: UserLifecycleBucket): string {
  switch (bucket) {
    case 'active':
      return 'bg-[#EAF4EE] text-[#0B5D3B]';
    case 'inactive_30d':
      return 'bg-[#FEF3C7] text-[#92400E]';
    case 'banned':
      return 'bg-[#FFF7ED] text-[#C2410C]';
    case 'deactivated':
      return 'bg-[#FEF2F2] text-[#DC2626]';
  }
}

/**
 * Computes metadata-only health flags (NEVER reads ledger/hisab or chat).
 */
export function computeMessHealthFlags(
  params: {
    deactivated?: boolean;
    closed?: boolean;
    lastActivityAtMs?: number | null;
    createdAtMs?: number | null;
    managerLastActiveAtMs?: number | null;
    /** Explicit aggregate flag only if precomputed on mess metadata; otherwise null */
    negativeFundDays?: number | null;
  },
  nowMs: number = Date.now()
): MessHealthFlag[] {
  if (params.deactivated || params.closed) return [];
  const flags: MessHealthFlag[] = [];
  const messIdle = getMessDaysIdle(params.lastActivityAtMs, params.createdAtMs, nowMs);

  if (messIdle !== null && messIdle >= 14) {
    flags.push({
      id: 'no_bazar_14d',
      bn: `১৪+ দিন কোনো বাজার/কার্যক্রম নেই (${messIdle} দিন)`,
      en: `No activity / bazar 14d+ (${messIdle}d)`,
      severity: messIdle >= 30 ? 'danger' : 'warn',
    });
  }

  if (typeof params.negativeFundDays === 'number' && params.negativeFundDays >= 14) {
    flags.push({
      id: 'fund_negative_long',
      bn: `দীর্ঘদিন ফান্ড ঘাটতি (${params.negativeFundDays} দিন)`,
      en: `Fund negative long (${params.negativeFundDays}d)`,
      severity: 'danger',
    });
  }

  const mgrIdle = getMessDaysIdle(params.managerLastActiveAtMs, params.createdAtMs, nowMs);
  if (mgrIdle !== null && mgrIdle >= 14) {
    flags.push({
      id: 'manager_inactive',
      bn: `ম্যানেজার নিষ্ক্রিয় (${mgrIdle} দিন)`,
      en: `Manager inactive (${mgrIdle}d)`,
      severity: mgrIdle >= 30 ? 'danger' : 'warn',
    });
  }

  return flags;
}

export function computeUserActiveWindows(
  users: ReadonlyArray<{ lastActiveAtMs?: number | null }>,
  nowMs: number = Date.now()
): { activeToday: number; active7d: number; active30d: number } {
  let activeToday = 0;
  let active7d = 0;
  let active30d = 0;
  for (const u of users) {
    if (isWithinLastNDays(u.lastActiveAtMs, 1, nowMs)) activeToday += 1;
    if (isWithinLastNDays(u.lastActiveAtMs, 7, nowMs)) active7d += 1;
    if (isWithinLastNDays(u.lastActiveAtMs, 30, nowMs)) active30d += 1;
  }
  return { activeToday, active7d, active30d };
}

export function aggregateVacantSeatsByArea(
  posts: ReadonlyArray<Pick<ToLetPost, 'area' | 'status' | 'seatsRemaining' | 'expiresAtMs'>>,
  nowMs: number = Date.now()
): { totalPosts: number; totalVacantSeats: number; byArea: AreaSeatStat[] } {
  const map = new Map<string, { postCount: number; vacantSeats: number }>();
  let totalPosts = 0;
  let totalVacantSeats = 0;

  for (const p of posts) {
    if (p.status !== 'published') continue;
    if (!Number.isFinite(p.seatsRemaining) || p.seatsRemaining < 1) continue;
    if (isToLetPostExpired(p, nowMs)) continue;

    const area = normalizeCanonicalArea(p.area, 'bn', 'অন্যান্য');
    const seats = Math.floor(p.seatsRemaining);
    totalPosts += 1;
    totalVacantSeats += seats;

    const prev = map.get(area) ?? { postCount: 0, vacantSeats: 0 };
    prev.postCount += 1;
    prev.vacantSeats += seats;
    map.set(area, prev);
  }

  const byArea: AreaSeatStat[] = Array.from(map.entries())
    .map(([area, stats]) => ({
      area,
      postCount: stats.postCount,
      vacantSeats: stats.vacantSeats,
    }))
    .sort((a, b) => b.vacantSeats - a.vacantSeats || a.area.localeCompare(b.area));

  return { totalPosts, totalVacantSeats, byArea };
}

/**
 * Selects target messes for Prompt 39 segmented broadcasts.
 */
export function filterMessesForBroadcastSegment<
  T extends {
    id: string;
    name: string;
    area: string;
    deactivated?: boolean;
    closed?: boolean;
    lastActivityAtMs?: number | null;
    createdAtMs?: number | null;
  },
>(
  messes: ReadonlyArray<T>,
  segment: BroadcastSegment,
  options: { area?: string; singleMessId?: string; nowMs?: number } = {}
): T[] {
  const nowMs = options.nowMs ?? Date.now();
  const nonDeactivated = messes.filter((m) => !m.deactivated);

  switch (segment) {
    case 'single':
      return options.singleMessId
        ? nonDeactivated.filter((m) => m.id === options.singleMessId)
        : [];
    case 'area': {
      const target = (options.area ?? '').trim().toLowerCase();
      if (!target) return [];
      return nonDeactivated.filter((m) => m.area.trim().toLowerCase().includes(target));
    }
    case 'inactive':
      return nonDeactivated.filter((m) => {
        const b = classifyMessStatus(m, nowMs);
        return b === 'slow' || b === 'at_risk' || b === 'inactive_90';
      });
    case 'managers_only':
    case 'all':
    default:
      return nonDeactivated;
  }
}

/**
 * Formula-injection safe CSV cell escaping (for Excel/Sheets Bangla export).
 */
export function escapeCsvCell(raw: string | number | null | undefined): string {
  const str = raw == null ? '' : String(raw);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export interface MessCsvRow {
  name: string;
  area: string;
  managerName: string;
  managerEmailMasked: string;
  memberCount: number;
  createdDate: string;
  lastActivityDate: string;
  statusLabel: string;
  vacantSeats: number;
  healthFlags: string;
}

export function buildMessesCsv(rows: ReadonlyArray<MessCsvRow>): string {
  const headers = [
    'Name',
    'Area',
    'Manager',
    'Manager Email (Masked)',
    'Members',
    'Created',
    'Last Activity',
    'Status',
    'Vacant Seats',
    'Health Flags',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.name,
        r.area,
        r.managerName,
        r.managerEmailMasked,
        r.memberCount,
        r.createdDate,
        r.lastActivityDate,
        r.statusLabel,
        r.vacantSeats,
        r.healthFlags,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  // UTF-8 BOM ensures Excel opens Bangla characters cleanly
  return `\uFEFF${lines.join('\r\n')}`;
}
