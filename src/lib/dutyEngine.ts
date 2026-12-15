import type { Timestamp } from 'firebase/firestore';
import { addDaysYMD, diffDaysYMD, getTodayDhakaYMD, isValidYMD } from './dateUtils';

export type DutyType = 'bazar' | 'cleaning';

export interface DutyTypeConfig {
  enabled: boolean;
  /** Ordered member IDs (active members including offline members) participating in daily rotation */
  participantIds: string[];
  /** Plain YYYY-MM-DD anchor date (Asia/Dhaka) where rotation index starts */
  startDate: string;
  /** 0-based index into participantIds on startDate */
  startIndex: number;
}

export interface DutySettings {
  bazar: DutyTypeConfig;
  cleaning: DutyTypeConfig;
}

export interface DutyOverride {
  /** Document ID format: YYYY-MM-DD_<type> */
  id: string;
  date: string;
  type: DutyType;
  /** Assigned memberId after skip/swap, or null when all participants skipped this day */
  memberId: string | null;
  /** Member IDs who skipped this date ("আজ পারব না") */
  skippedMemberIds: string[];
  done: boolean;
  doneBy: string | null;
  note: string | null;
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export interface DutyMemberRef {
  id: string;
  uid: string | null;
  name: string;
  status: 'active' | 'left';
  isOffline: boolean;
  joinDate: string;
  leaveDate: string | null;
  photoURL?: string;
  previousMemberId?: string | null;
}

export const DUTY_TYPE_LABELS: Record<DutyType, string> = {
  bazar: 'বাজার ডিউটি',
  cleaning: 'পরিষ্কার ডিউটি',
};

export function getDutyTypeLabel(
  type: DutyType,
  lang: 'bn' | 'en' = 'bn'
): string {
  if (lang === 'en') {
    return type === 'bazar' ? 'Bazar duty' : 'Cleaning duty';
  }
  return DUTY_TYPE_LABELS[type];
}

export function createDefaultDutySettings(fallbackDate?: string): DutySettings {
  const startDate =
    fallbackDate && isValidYMD(fallbackDate) ? fallbackDate : getTodayDhakaYMD();
  return {
    bazar: {
      enabled: true,
      participantIds: [],
      startDate,
      startIndex: 0,
    },
    cleaning: {
      enabled: false,
      participantIds: [],
      startDate,
      startIndex: 0,
    },
  };
}

function normalizeDutyTypeConfig(
  raw: unknown,
  defaultEnabled: boolean,
  fallbackDate: string
): DutyTypeConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      enabled: defaultEnabled,
      participantIds: [],
      startDate: fallbackDate,
      startIndex: 0,
    };
  }
  const obj = raw as Record<string, unknown>;
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : defaultEnabled;
  const rawIds = Array.isArray(obj.participantIds)
    ? obj.participantIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    : [];
  const participantIds = Array.from(new Set(rawIds)).slice(0, 100);
  const startDate =
    typeof obj.startDate === 'string' && isValidYMD(obj.startDate)
      ? obj.startDate
      : fallbackDate;
  const rawIdx = typeof obj.startIndex === 'number' && Number.isFinite(obj.startIndex)
    ? Math.max(0, Math.min(100, Math.floor(obj.startIndex)))
    : 0;

  return {
    enabled,
    participantIds,
    startDate,
    startIndex: rawIdx,
  };
}

export function normalizeDutySettings(
  raw: unknown,
  fallbackDate?: string
): DutySettings {
  const safeFallback =
    fallbackDate && isValidYMD(fallbackDate) ? fallbackDate : getTodayDhakaYMD();
  if (!raw || typeof raw !== 'object') {
    return createDefaultDutySettings(safeFallback);
  }
  const obj = raw as Record<string, unknown>;
  return {
    bazar: normalizeDutyTypeConfig(obj.bazar, true, safeFallback),
    cleaning: normalizeDutyTypeConfig(obj.cleaning, false, safeFallback),
  };
}

export function buildDutyOverrideId(dateYMD: string, type: DutyType): string {
  return `${dateYMD}_${type}`;
}

export function normalizeDutyOverrideDoc(
  docId: string,
  data: Record<string, unknown>
): DutyOverride {
  const type: DutyType = data.type === 'cleaning' ? 'cleaning' : 'bazar';
  const date = typeof data.date === 'string' && isValidYMD(data.date) ? data.date : '';
  const memberId =
    typeof data.memberId === 'string' && data.memberId.trim().length > 0
      ? data.memberId.trim()
      : null;
  const skippedMemberIds = Array.isArray(data.skippedMemberIds)
    ? Array.from(
        new Set(
          data.skippedMemberIds.filter(
            (v): v is string => typeof v === 'string' && v.trim().length > 0
          )
        )
      )
    : [];

  return {
    id: docId,
    date,
    type,
    memberId,
    skippedMemberIds,
    done: Boolean(data.done),
    doneBy:
      typeof data.doneBy === 'string' && data.doneBy.trim().length > 0
        ? data.doneBy.trim()
        : null,
    note:
      typeof data.note === 'string' && data.note.trim().length > 0
        ? data.note.trim()
        : null,
    updatedBy: String(data.updatedBy ?? ''),
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
  };
}

/**
 * Returns the ordered participant IDs eligible for `dateYMD`.
 * - Active members are always eligible.
 * - Members who left the mess are automatically excluded for today and future dates (`dateYMD >= todayYMD`)
 *   and for dates strictly after their `leaveDate`, while remaining included for historical past dates
 *   (`dateYMD < todayYMD && (leaveDate == null || dateYMD <= leaveDate)`) so past days never rewrite.
 */
export function getEffectiveParticipantsForDate(
  participantIds: string[],
  membersById: Map<string, DutyMemberRef>,
  dateYMD: string,
  todayYMD: string
): string[] {
  const result: string[] = [];
  for (const id of participantIds) {
    const member = membersById.get(id);
    if (!member) continue;
    if (member.status === 'active') {
      result.push(id);
      continue;
    }
    // Left member: excluded from today/future; preserved on past days on or before leaveDate
    if (dateYMD < todayYMD && (!member.leaveDate || dateYMD <= member.leaveDate)) {
      result.push(id);
    }
  }
  return result;
}

export interface DutyDayResolution {
  date: string;
  type: DutyType;
  /** True when this duty type is enabled AND has at least one eligible participant */
  configured: boolean;
  /** True when date is before config.startDate and no override exists */
  beforeStart: boolean;
  /** Assigned member ID, or null when unconfigured / beforeStart / allSkipped */
  memberId: string | null;
  member: DutyMemberRef | null;
  /** True when every eligible participant skipped this date ("আজ ডিউটির কেউ নেই") */
  allSkipped: boolean;
  done: boolean;
  doneBy: string | null;
  skippedMemberIds: string[];
  isOverride: boolean;
  isSwapped: boolean;
  note: string | null;
  /** Active participants eligible on this date (for UI actions) */
  eligibleParticipantIds: string[];
}

/**
 * SINGLE shared deterministic duty resolver used by BOTH হোম dashboard and `/app/duty`.
 *
 * Skip & Rotation Semantics (exact):
 * - Base daily rotation assigns `participantIds[(startIndex + (date - startDate) + cumulativeSkipShift) % N]`.
 * - When a member taps "আজ পারব না" (skip), a `dutyOverrides/{date}_{type}` document records
 *   `skippedMemberIds: [...prev, skippedId]` and `memberId: nextAvailableParticipantId` (or `null` if everyone skipped).
 * - For every subsequent day (`date > skipDate`), `cumulativeSkipShift` adds `override.skippedMemberIds.length`
 *   (whenever a substitute covered that day, i.e. `override.memberId !== null`), so tomorrow automatically
 *   continues right after the substitute — nobody gets assigned two days in a row.
 * - If ALL participants skip a day (`override.memberId === null`), that day shows "আজ ডিউটির কেউ নেই"
 *   and adds 0 shift to following days.
 * - Swapping two days sets explicit `memberId` overrides with `skippedMemberIds: []` (or preserves prior skips
 *   if any), changing ONLY those two days without shifting subsequent days.
 * - Resetting rotation updates `startDate` (and `startIndex`), cleanly ignoring older overrides prior to `startDate`.
 */
export function dutyForDate(params: {
  type: DutyType;
  dateYMD: string;
  dutySettings: DutySettings;
  members: DutyMemberRef[];
  overrides: DutyOverride[];
  todayYMD?: string;
}): DutyDayResolution {
  const { type, dateYMD, dutySettings, members, overrides } = params;
  const todayYMD =
    params.todayYMD && isValidYMD(params.todayYMD)
      ? params.todayYMD
      : getTodayDhakaYMD();

  const config = dutySettings[type];
  const aliasMap = new Map<string, string>();
  const membersById = new Map<string, DutyMemberRef>();
  for (const m of members) {
    membersById.set(m.id, m);
    if (m.previousMemberId && m.previousMemberId !== m.id) {
      aliasMap.set(m.previousMemberId, m.id);
    }
  }
  const resolveId = (id: string): string => aliasMap.get(id) ?? id;

  const remappedParticipantIds: string[] = [];
  const seenParticipant = new Set<string>();
  for (const pid of config.participantIds) {
    const resolved = resolveId(pid);
    if (!seenParticipant.has(resolved)) {
      seenParticipant.add(resolved);
      remappedParticipantIds.push(resolved);
    }
  }

  const eligibleParticipantIds = getEffectiveParticipantsForDate(
    remappedParticipantIds,
    membersById,
    dateYMD,
    todayYMD
  );

  if (!config.enabled || eligibleParticipantIds.length === 0) {
    return {
      date: dateYMD,
      type,
      configured: false,
      beforeStart: false,
      memberId: null,
      member: null,
      allSkipped: false,
      done: false,
      doneBy: null,
      skippedMemberIds: [],
      isOverride: false,
      isSwapped: false,
      note: null,
      eligibleParticipantIds,
    };
  }

  const overridesForType = overrides.filter((o) => o.type === type);
  const overrideForDate = overridesForType.find((o) => o.date === dateYMD) ?? null;

  // Compute rotation fallback index for this date
  const computeRotationMemberId = (): string | null => {
    if (dateYMD < config.startDate) {
      return null;
    }
    const delta = diffDaysYMD(config.startDate, dateYMD);
    let cumulativeSkipShift = 0;
    for (const ov of overridesForType) {
      if (
        ov.date >= config.startDate &&
        ov.date < dateYMD &&
        ov.memberId !== null &&
        ov.skippedMemberIds.length > 0
      ) {
        cumulativeSkipShift += ov.skippedMemberIds.length;
      }
    }
    const n = eligibleParticipantIds.length;
    const safeStart = ((config.startIndex % n) + n) % n;
    const idx = ((safeStart + delta + cumulativeSkipShift) % n + n) % n;
    return eligibleParticipantIds[idx] ?? null;
  };

  if (overrideForDate) {
    // Everyone skipped this day
    if (overrideForDate.memberId === null) {
      return {
        date: dateYMD,
        type,
        configured: true,
        beforeStart: false,
        memberId: null,
        member: null,
        allSkipped: true,
        done: false,
        doneBy: null,
        skippedMemberIds: overrideForDate.skippedMemberIds,
        isOverride: true,
        isSwapped: false,
        note: overrideForDate.note,
        eligibleParticipantIds,
      };
    }

    const mappedOverrideMemberId = resolveId(overrideForDate.memberId);
    const mappedSkippedIds = Array.from(
      new Set(overrideForDate.skippedMemberIds.map((id) => resolveId(id)))
    );
    const mappedDoneBy = overrideForDate.doneBy
      ? resolveId(overrideForDate.doneBy)
      : null;

    const assignedMember = membersById.get(mappedOverrideMemberId) ?? null;
    const isStillEligible =
      assignedMember !== null &&
      (dateYMD < todayYMD
        ? assignedMember.status === 'active' ||
          !assignedMember.leaveDate ||
          dateYMD <= assignedMember.leaveDate
        : assignedMember.status === 'active');

    if (isStillEligible && assignedMember) {
      const isSwapped = Boolean(
        overrideForDate.note && overrideForDate.note.startsWith('বদল:')
      );
      return {
        date: dateYMD,
        type,
        configured: true,
        beforeStart: false,
        memberId: assignedMember.id,
        member: assignedMember,
        allSkipped: false,
        done: overrideForDate.done,
        doneBy: mappedDoneBy,
        skippedMemberIds: mappedSkippedIds,
        isOverride: true,
        isSwapped,
        note: overrideForDate.note,
        eligibleParticipantIds,
      };
    }

    // Override pointed to a member who subsequently left before/on this future day: fall back cleanly
    const fallbackId = computeRotationMemberId();
    const fallbackMember = fallbackId ? (membersById.get(fallbackId) ?? null) : null;
    return {
      date: dateYMD,
      type,
      configured: true,
      beforeStart: fallbackId === null,
      memberId: fallbackId,
      member: fallbackMember,
      allSkipped: false,
      done: false,
      doneBy: null,
      skippedMemberIds: overrideForDate.skippedMemberIds,
      isOverride: false,
      isSwapped: false,
      note: null,
      eligibleParticipantIds,
    };
  }

  if (dateYMD < config.startDate) {
    return {
      date: dateYMD,
      type,
      configured: true,
      beforeStart: true,
      memberId: null,
      member: null,
      allSkipped: false,
      done: false,
      doneBy: null,
      skippedMemberIds: [],
      isOverride: false,
      isSwapped: false,
      note: null,
      eligibleParticipantIds,
    };
  }

  const assignedId = computeRotationMemberId();
  const assignedMember = assignedId ? (membersById.get(assignedId) ?? null) : null;

  return {
    date: dateYMD,
    type,
    configured: true,
    beforeStart: false,
    memberId: assignedId,
    member: assignedMember,
    allSkipped: false,
    done: false,
    doneBy: null,
    skippedMemberIds: [],
    isOverride: false,
    isSwapped: false,
    note: null,
    eligibleParticipantIds,
  };
}

/**
 * Computes the next substitute and updated `skippedMemberIds` when the currently assigned
 * person skips `resolution.date` ("আজ পারব না").
 * Returns `nextMemberId: null` if every eligible participant has skipped this date.
 */
export function computeSkipOverride(resolution: DutyDayResolution): {
  nextMemberId: string | null;
  skippedMemberIds: string[];
} {
  const pool = resolution.eligibleParticipantIds;
  if (!resolution.memberId || pool.length === 0) {
    return {
      nextMemberId: null,
      skippedMemberIds: resolution.skippedMemberIds,
    };
  }

  const nextSkipped = Array.from(
    new Set([...resolution.skippedMemberIds, resolution.memberId])
  );
  const skippedSet = new Set(nextSkipped);

  const currentIdx = pool.indexOf(resolution.memberId);
  const startPos = currentIdx >= 0 ? currentIdx : 0;

  let nextMemberId: string | null = null;
  for (let offset = 1; offset < pool.length; offset++) {
    const candidate = pool[(startPos + offset) % pool.length];
    if (!skippedSet.has(candidate)) {
      nextMemberId = candidate;
      break;
    }
  }

  return {
    nextMemberId,
    skippedMemberIds: nextSkipped,
  };
}

/**
 * Resolves `count` consecutive calendar days starting at `startYMD` (inclusive).
 */
export function computeUpcomingDutyDays(params: {
  type: DutyType;
  startYMD: string;
  count: number;
  dutySettings: DutySettings;
  members: DutyMemberRef[];
  overrides: DutyOverride[];
  todayYMD?: string;
}): DutyDayResolution[] {
  const days: DutyDayResolution[] = [];
  for (let i = 0; i < params.count; i++) {
    const dateYMD = addDaysYMD(params.startYMD, i);
    days.push(
      dutyForDate({
        type: params.type,
        dateYMD,
        dutySettings: params.dutySettings,
        members: params.members,
        overrides: params.overrides,
        todayYMD: params.todayYMD,
      })
    );
  }
  return days;
}
