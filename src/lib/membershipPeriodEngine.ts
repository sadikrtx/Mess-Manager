import type { AppLanguage } from './i18n';
import type { MessRole, MessWithRole } from './messService';

export type MembershipPeriodRole = 'member' | 'manager' | 'co-manager';
export type MembershipPeriodStatus = 'active' | 'left';

export interface MembershipPeriodRecord {
  id: string;
  userId: string;
  messId: string;
  messName: string;
  area: string;
  role: MembershipPeriodRole;
  joinDate: string;
  leaveDate: string | null;
  status: MembershipPeriodStatus;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LegacyMembershipClassification {
  mode: 'none' | 'single' | 'multiple';
  activeMesses: MessWithRole[];
  archivedMesses: MessWithRole[];
}

export class OneActiveMessError extends Error {
  readonly code = 'one-active-mess';
  readonly activeMessId: string;
  readonly activeMessName: string;

  constructor(activeMessId: string, activeMessName: string) {
    super(getOneActiveMessBlockMessage(activeMessName, 'bn'));
    this.name = 'OneActiveMessError';
    this.activeMessId = activeMessId;
    this.activeMessName = activeMessName;
  }
}

export function isOneActiveMessError(err: unknown): err is OneActiveMessError {
  return (
    err instanceof OneActiveMessError ||
    (typeof err === 'object' &&
      err !== null &&
      (err as { code?: unknown }).code === 'one-active-mess' &&
      typeof (err as { activeMessId?: unknown }).activeMessId === 'string')
  );
}

/**
 * Exact Bangla/English message required by Prompt 33 when an active user tries
 * to create, join, or claim another mess.
 */
export function getOneActiveMessBlockMessage(
  activeMessName: string,
  lang: AppLanguage
): string {
  const safeName = activeMessName.trim() || (lang === 'bn' ? 'বর্তমান মেস' : 'your current mess');
  if (lang === 'en') {
    return `You are currently a member of ${safeName}. Leave your current mess before joining another one.`;
  }
  return `আপনি এখন ${safeName}-এর সদস্য। অন্য মেসে যোগ দিতে আগে বর্তমান মেস থেকে বিদায় নিন।`;
}

export function resolveEffectivePeriodRole(
  role: MessRole,
  isHelper?: boolean
): MembershipPeriodRole {
  if (role === 'manager') return 'manager';
  if (isHelper) return 'co-manager';
  return 'member';
}

export function getMembershipRoleLabel(
  role: MembershipPeriodRole,
  lang: AppLanguage
): string {
  if (lang === 'en') {
    if (role === 'manager') return 'Manager';
    if (role === 'co-manager') return 'Co-manager';
    return 'Member';
  }
  if (role === 'manager') return 'ম্যানেজার';
  if (role === 'co-manager') return 'সহ-ম্যানেজার';
  return 'সদস্য';
}

export function classifyLegacyMemberships(
  messes: ReadonlyArray<MessWithRole>
): LegacyMembershipClassification {
  const activeMesses = messes.filter(
    (m) => m.myStatus === 'active' && !m.closed && !m.deactivated
  );
  const archivedMesses = messes.filter(
    (m) => m.myStatus === 'left' || m.closed === true
  );
  const mode =
    activeMesses.length === 0
      ? 'none'
      : activeMesses.length === 1
        ? 'single'
        : 'multiple';
  return { mode, activeMesses, archivedMesses };
}

/**
 * Checks whether a legacy multi-mess user is allowed to archive a non-primary mess.
 * Managers of multi-member messes MUST hand over manager role first so no mess
 * ever silently becomes manager-less.
 */
export function canArchiveMessDuringPrimarySelection(mess: MessWithRole): boolean {
  if (mess.myStatus !== 'active') return true;
  if (mess.myRole !== 'manager') return true;
  return (mess.memberCount ?? 1) <= 1;
}

export function sortMembershipPeriods(
  periods: ReadonlyArray<MembershipPeriodRecord>
): MembershipPeriodRecord[] {
  return [...periods].sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'active' ? -1 : 1;
    }
    if (a.joinDate !== b.joinDate) {
      return b.joinDate.localeCompare(a.joinDate);
    }
    return b.createdAtMs - a.createdAtMs;
  });
}

export function buildMembershipPeriodId(
  messId: string,
  joinDate: string,
  nonce: string
): string {
  const cleanMess = messId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'm';
  const cleanDate = joinDate.replace(/[^0-9]/g, '').slice(0, 8) || '00000000';
  const cleanNonce = nonce.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'p';
  return `p_${cleanMess}_${cleanDate}_${cleanNonce}`.slice(0, 128);
}

/**
 * Pure simulation helper used for testing/verification:
 * Rejoining the same mess creates a brand-new active period and leaves all prior left periods intact.
 */
export function appendRejoinPeriod(
  existing: ReadonlyArray<MembershipPeriodRecord>,
  next: MembershipPeriodRecord
): MembershipPeriodRecord[] {
  const hasOtherActive = existing.some((p) => p.status === 'active');
  if (hasOtherActive) {
    const active = existing.find((p) => p.status === 'active')!;
    throw new OneActiveMessError(active.messId, active.messName);
  }
  return sortMembershipPeriods([...existing, next]);
}

export interface PrimaryMessPickerGroup {
  key: string;
  representative: MessWithRole;
  messes: MessWithRole[];
  duplicateCount: number;
}

/**
 * Deduplicates by mess ID and collapses identical duplicate single-member messes
 * (e.g. created by earlier hanging create-mess attempts) so the picker shows
 * each mess once while keeping all underlying IDs for safe archival.
 */
export function groupPrimaryPickerMesses(
  messes: ReadonlyArray<MessWithRole>
): PrimaryMessPickerGroup[] {
  const seenIds = new Set<string>();
  const unique: MessWithRole[] = [];
  for (const m of messes) {
    if (!m?.id || seenIds.has(m.id)) continue;
    seenIds.add(m.id);
    unique.push(m);
  }

  const groupsByKey = new Map<string, PrimaryMessPickerGroup>();
  const ordered: PrimaryMessPickerGroup[] = [];

  for (const m of unique) {
    const isSingleMember = (m.memberCount ?? 0) <= 1;
    const normName = (m.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
    // Duplicate empty messes from repeated create attempts can have
    // different join dates or blank/slightly different areas; collapse by name + role.
    const key = isSingleMember
      ? `dup:${normName}|${m.myRole}`
      : `id:${m.id}`;

    const existing = groupsByKey.get(key);
    if (existing) {
      existing.messes.push(m);
      existing.duplicateCount = existing.messes.length;
    } else {
      const group: PrimaryMessPickerGroup = {
        key,
        representative: m,
        messes: [m],
        duplicateCount: 1,
      };
      groupsByKey.set(key, group);
      ordered.push(group);
    }
  }

  return ordered;
}

