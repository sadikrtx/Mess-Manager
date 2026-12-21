import {
  resolveEffectivePeriodRole,
  type MembershipPeriodRecord,
  type MembershipPeriodRole,
} from './membershipPeriodEngine';
import type { MessWithRole } from './messService';

export interface GroupedPastMess {
  messId: string;
  messName: string;
  periodId?: string;
  joinDate: string;
  leaveDate: string;
  role: MembershipPeriodRole;
  count: number;
}

interface StaySpan {
  joinDate: string;
  leaveDate: string;
}

function normalizeYmd(val?: string | null): string {
  const s = (val ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function isSameOrOverlappingStay(a: StaySpan, b: StaySpan): boolean {
  if (a.joinDate === b.joinDate && a.leaveDate === b.leaveDate) {
    return true;
  }
  if (a.leaveDate && b.leaveDate && a.leaveDate === b.leaveDate) {
    return true;
  }
  if (a.joinDate && b.joinDate && a.joinDate === b.joinDate) {
    return true;
  }
  if ((!a.joinDate && !a.leaveDate) || (!b.joinDate && !b.leaveDate)) {
    return true;
  }
  const aStart = a.joinDate || a.leaveDate;
  const aEnd = a.leaveDate || a.joinDate;
  const bStart = b.joinDate || b.leaveDate;
  const bEnd = b.leaveDate || b.joinDate;
  return aStart <= bEnd && bStart <= aEnd;
}

function mergeStaySpans(target: StaySpan, incoming: StaySpan): void {
  if (!target.joinDate && incoming.joinDate) target.joinDate = incoming.joinDate;
  else if (incoming.joinDate && target.joinDate && incoming.joinDate < target.joinDate) {
    target.joinDate = incoming.joinDate;
  }
  if (!target.leaveDate && incoming.leaveDate) target.leaveDate = incoming.leaveDate;
  else if (incoming.leaveDate && target.leaveDate && incoming.leaveDate > target.leaveDate) {
    target.leaveDate = incoming.leaveDate;
  }
}

/**
 * Deduplicates legacy/duplicate past membership records so a single stay is never
 * miscounted as "2 stays". Only strictly non-overlapping stays increment `count`.
 */
export function dedupePastMesses(params: {
  membershipPeriods: ReadonlyArray<MembershipPeriodRecord>;
  archivedMesses: ReadonlyArray<MessWithRole>;
  excludeMessId?: string | null;
  fallbackName?: string;
}): GroupedPastMess[] {
  const {
    membershipPeriods,
    archivedMesses,
    excludeMessId = null,
    fallbackName = 'পুরনো মেস',
  } = params;

  const archivedById = new Map<string, MessWithRole>();
  for (const m of archivedMesses) archivedById.set(m.id, m);

  const normalizeNameKey = (name: string, role: string) =>
    `name:${name.trim().toLowerCase().replace(/\s+/g, ' ')}|${role}`;

  interface Bucket {
    entry: GroupedPastMess;
    stays: StaySpan[];
  }

  const buckets = new Map<string, Bucket>();
  const messIdToKey = new Map<string, string>();

  const registerStay = (
    messId: string,
    displayName: string,
    role: MembershipPeriodRole,
    joinRaw: string | undefined | null,
    leaveRaw: string | undefined | null,
    periodId?: string,
    allowNewStayIncrement = true
  ) => {
    const span: StaySpan = {
      joinDate: normalizeYmd(joinRaw),
      leaveDate: normalizeYmd(leaveRaw),
    };
    const key = messIdToKey.get(messId) || normalizeNameKey(displayName, role);
    const existing = buckets.get(key);
    if (!existing) {
      messIdToKey.set(messId, key);
      buckets.set(key, {
        entry: {
          messId,
          messName: displayName,
          periodId,
          joinDate: span.joinDate,
          leaveDate: span.leaveDate,
          role,
          count: 1,
        },
        stays: [span],
      });
      return;
    }

    messIdToKey.set(messId, key);
    if (periodId && !existing.entry.periodId) {
      existing.entry.periodId = periodId;
    }

    const match = existing.stays.find((s) => isSameOrOverlappingStay(s, span));
    if (match) {
      mergeStaySpans(match, span);
      if (span.leaveDate && (!existing.entry.leaveDate || span.leaveDate > existing.entry.leaveDate)) {
        existing.entry.leaveDate = span.leaveDate;
        if (span.joinDate) existing.entry.joinDate = span.joinDate;
      } else if (!existing.entry.joinDate && span.joinDate) {
        existing.entry.joinDate = span.joinDate;
      }
      return;
    }

    if (allowNewStayIncrement) {
      existing.stays.push(span);
      existing.entry.count = existing.stays.length;
      if (span.leaveDate && (!existing.entry.leaveDate || span.leaveDate > existing.entry.leaveDate)) {
        existing.entry.leaveDate = span.leaveDate;
        existing.entry.joinDate = span.joinDate || existing.entry.joinDate;
      }
    }
  };

  const leftPeriods = membershipPeriods
    .filter((p) => p.status === 'left' && (!excludeMessId || p.messId !== excludeMessId))
    .sort((a, b) =>
      (b.leaveDate || b.joinDate || '').localeCompare(a.leaveDate || a.joinDate || '')
    );

  for (const period of leftPeriods) {
    const matchingArchived = archivedById.get(period.messId);
    const displayName = period.messName || matchingArchived?.name || fallbackName;
    registerStay(
      period.messId,
      displayName,
      period.role,
      period.joinDate,
      period.leaveDate,
      period.id,
      true
    );
  }

  for (const mess of archivedMesses) {
    if (excludeMessId && mess.id === excludeMessId) continue;
    if (messIdToKey.has(mess.id)) continue;
    const role = resolveEffectivePeriodRole(mess.myRole, mess.myIsHelper);
    const displayName = mess.name || fallbackName;
    registerStay(
      mess.id,
      displayName,
      role,
      mess.myJoinDate,
      mess.myLeaveDate,
      undefined,
      false
    );
  }

  return Array.from(buckets.values()).map((b) => b.entry);
}
