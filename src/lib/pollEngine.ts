import type { Timestamp } from 'firebase/firestore';
import {
  getDhakaNowHHMM,
  getMessMonthRange,
  getTodayDhakaYMD,
  isValidHHMM,
  isValidYMD,
  parseYMDParts,
  shiftMessMonth,
} from './dateUtils';
import type { Mess, MessMember } from './messService';

export type PollType = 'general' | 'election';
export type PollStatus = 'draft' | 'open' | 'closed' | 'cancelled';
export type PollVisibility = 'live' | 'after_close';
export type PollTemplateKey =
  | 'next_manager'
  | 'special_meal'
  | 'bazar_budget'
  | 'meeting_time';

export type HandoverType = 'election' | 'election_runnerup' | 'direct';
export type HandoverStatus =
  | 'pending'
  | 'scheduled'
  | 'completed'
  | 'declined'
  | 'cancelled';

export type RoleHistoryReason = 'election' | 'direct' | 'inactivity_election';

export const POLL_CONSTRAINTS = {
  QUESTION_MAX: 200,
  OPTION_LABEL_MAX: 80,
  MIN_OPTIONS: 2,
  MAX_OPTIONS: 6,
  CANCEL_REASON_MIN: 3,
  CANCEL_REASON_MAX: 200,
  DECLINE_REASON_MAX: 200,
  INACTIVE_DAYS_THRESHOLD: 30,
  INACTIVE_ELECTION_MIN_REQUESTS: 2,
  REMINDER_COOLDOWN_MINUTES: 120,
  REMINDER_3H_WINDOW_MINUTES: 180,
} as const;

export interface PollOption {
  id: string;
  label: string;
  /** Linked active member UID when poll.type === 'election' */
  memberId: string | null;
}

export interface Poll {
  id: string;
  messId: string;
  type: PollType;
  templateKey: PollTemplateKey | null;
  question: string;
  options: PollOption[];
  optionCounts: Record<string, number>;
  /** Number of unique voters who cast a ballot */
  totalVotes: number;
  multi: boolean;
  secret: boolean;
  resultVisibility: PollVisibility;
  allowVoteChange: boolean;
  status: PollStatus;
  deadlineAt: Timestamp | null;
  deadlineAtMs: number;
  quorum: number | null;
  /** YYYY-MM-DD when a winning manager handover takes effect, or null for immediate */
  effectiveFrom: string | null;
  quorumMet: boolean | null;
  winnerOptionId: string | null;
  winnerUid: string | null;
  runnerUpUid: string | null;
  isTie: boolean;
  cancelReason: string | null;
  lastReminderAt: Timestamp | null;
  lastReminderAtMs: number;
  lastReminderBy: string | null;
  inactiveTriggered: boolean;
  createdBy: string;
  createdByName: string;
  createdAt: Timestamp | null;
  createdAtMs: number;
  closedAt: Timestamp | null;
  closedAtMs: number;
  closedBy: string | null;
  updatedAt: Timestamp | null;
  updatedAtMs: number;
}

/** Public participation receipt: reveals WHO voted, NEVER what they chose */
export interface VoteReceipt {
  uid: string;
  votedAt: Timestamp | null;
  votedAtMs: number;
  updatedAt: Timestamp | null;
  updatedAtMs: number;
}

/** Open ballot record: only written & readable when poll.secret === false */
export interface OpenVote {
  uid: string;
  voterName: string;
  optionIds: string[];
  votedAt: Timestamp | null;
  votedAtMs: number;
  updatedAt: Timestamp | null;
  updatedAtMs: number;
}

/** Secret ballot record: ONLY readable/writable by owner uid (denied to manager & super admin) */
export interface SecretBallot {
  uid: string;
  optionIds: string[];
  votedAt: Timestamp | null;
  votedAtMs: number;
  updatedAt: Timestamp | null;
  updatedAtMs: number;
}

export interface HandoverRecord {
  id: string;
  messId: string;
  type: HandoverType;
  pollId: string | null;
  fromUid: string;
  fromName: string;
  toUid: string;
  toName: string;
  effectiveFrom: string | null;
  status: HandoverStatus;
  createdBy: string;
  createdAt: Timestamp | null;
  createdAtMs: number;
  respondedAt: Timestamp | null;
  respondedAtMs: number;
  completedAt: Timestamp | null;
  completedAtMs: number;
  declinedReason: string | null;
}

export interface RoleHistoryEntry {
  id: string;
  messId: string;
  fromUid: string;
  fromName: string;
  toUid: string;
  toName: string;
  reasonType: RoleHistoryReason;
  pollId: string | null;
  effectiveFrom: string | null;
  changedBy: string;
  changedAt: Timestamp | null;
  changedAtMs: number;
}

export interface InactiveElectionRequest {
  uid: string;
  memberName: string;
  managerUid: string;
  createdAt: Timestamp | null;
  createdAtMs: number;
}

export interface PollTemplateDefinition {
  key: PollTemplateKey;
  titleBn: string;
  titleEn: string;
  type: PollType;
  questionBn: string;
  questionEn: string;
  optionsBn: string[];
  optionsEn: string[];
  defaultSecret: boolean;
  defaultMulti: boolean;
}

export const POLL_TEMPLATES: readonly PollTemplateDefinition[] = [
  {
    key: 'next_manager',
    titleBn: 'আগামী মাসের ম্যানেজার',
    titleEn: 'Next month manager',
    type: 'election',
    questionBn: 'আগামী মাসের মেস ম্যানেজার কে হবেন?',
    questionEn: 'Who should be next month’s Mess Manager?',
    optionsBn: [],
    optionsEn: [],
    defaultSecret: true,
    defaultMulti: false,
  },
  {
    key: 'special_meal',
    titleBn: 'বিশেষ খাবার',
    titleEn: 'Special meal',
    type: 'general',
    questionBn: 'এই সপ্তাহে বিশেষ খাবারে কী আয়োজন করা হবে?',
    questionEn: 'What special meal should we have this week?',
    optionsBn: ['বিরিয়ানি / পোলাও', 'গরু / খাসি ভুনা', 'ইলিশ / মাছ', 'দরকার নেই'],
    optionsEn: ['Biryani / Polao', 'Beef / Mutton Bhuna', 'Hilsa / Fish', 'Skip for now'],
    defaultSecret: false,
    defaultMulti: false,
  },
  {
    key: 'bazar_budget',
    titleBn: 'বাজার বাজেট',
    titleEn: 'Bazar budget',
    type: 'general',
    questionBn: 'দৈনিক বাজার বাজেট কেমন রাখা উচিত?',
    questionEn: 'What should our daily bazar budget be?',
    optionsBn: ['কম খরচে (বেসিক)', 'মাঝারি (বর্তমান মান)', 'ভালো মানের (একটু বেশি)'],
    optionsEn: ['Economy (basic)', 'Moderate (current standard)', 'Premium (a bit higher)'],
    defaultSecret: false,
    defaultMulti: false,
  },
  {
    key: 'meeting_time',
    titleBn: 'মিটিংয়ের সময়',
    titleEn: 'Meeting time',
    type: 'general',
    questionBn: 'মেস মিটিং কোন সময়ে করলে সবার সুবিধা হয়?',
    questionEn: 'Which time works best for the mess meeting?',
    optionsBn: ['রাত 9:00', 'রাত 10:00', 'শুক্রবার বিকেল 5:00', 'শুক্রবার রাত 9:00'],
    optionsEn: ['9:00 PM', '10:00 PM', 'Friday 5:00 PM', 'Friday 9:00 PM'],
    defaultSecret: false,
    defaultMulti: false,
  },
] as const;

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/**
 * Converts a plain Asia/Dhaka date (YYYY-MM-DD) and clock time (HH:MM, 24h)
 * into UTC epoch milliseconds (Asia/Dhaka is fixed UTC+06:00).
 */
export function dhakaDateTimeToMs(ymd: string, hhmm: string): number {
  if (!isValidYMD(ymd) || !isValidHHMM(hhmm)) return 0;
  const { year, month, day } = parseYMDParts(ymd);
  const [hourStr, minStr] = hhmm.trim().split(':');
  const hour = Number(hourStr);
  const minute = Number(minStr);
  // UTC = Dhaka - 6 hours
  return Date.UTC(year, month - 1, day, hour - 6, minute, 0, 0);
}

/**
 * Converts UTC epoch milliseconds back to Asia/Dhaka YYYY-MM-DD + HH:MM parts.
 */
export function msToDhakaDateTimeParts(ms: number): { ymd: string; hhmm: string } {
  const dt = new Date(ms);
  return {
    ymd: getTodayDhakaYMD(dt),
    hhmm: getDhakaNowHHMM(dt),
  };
}

/**
 * Formats a deadline timestamp in Asia/Dhaka with Latin digits.
 */
export function formatPollDeadlineDhaka(
  deadlineMs: number,
  lang: 'bn' | 'en' = 'bn'
): string {
  if (!deadlineMs || !Number.isFinite(deadlineMs)) return '';
  const { ymd, hhmm } = msToDhakaDateTimeParts(deadlineMs);
  const { month, day } = parseYMDParts(ymd);
  const [hourStr, minStr] = hhmm.split(':');
  const hour24 = Number(hourStr);
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const monthLabel = SHORT_MONTHS[month - 1];

  if (lang === 'en') {
    const suffix = hour24 >= 12 ? 'PM' : 'AM';
    return `${day} ${monthLabel}, ${hour12}:${minStr} ${suffix}`;
  }

  let period = 'রাত';
  if (hour24 >= 5 && hour24 < 12) period = 'সকাল';
  else if (hour24 >= 12 && hour24 < 15) period = 'দুপুর';
  else if (hour24 >= 15 && hour24 < 18) period = 'বিকেল';
  else if (hour24 >= 18 && hour24 < 20) period = 'সন্ধ্যা';

  return `${day} ${monthLabel}, ${period} ${hour12}:${minStr}`;
}

export function formatCountdownDhaka(
  deadlineMs: number,
  nowMs: number = Date.now(),
  lang: 'bn' | 'en' = 'bn'
): string {
  const diffMs = deadlineMs - nowMs;
  if (diffMs <= 0) {
    return lang === 'en' ? 'Ended' : 'সময় শেষ';
  }
  const totalMins = Math.max(1, Math.ceil(diffMs / 60000));
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;

  if (days > 0) {
    return lang === 'en'
      ? `${days}d ${hours}h left`
      : `${days} দিন ${hours} ঘণ্টা বাকি`;
  }
  if (hours > 0) {
    return lang === 'en'
      ? `${hours}h ${mins}m left`
      : `${hours} ঘণ্টা ${mins} মি. বাকি`;
  }
  return lang === 'en' ? `${mins}m left` : `${mins} মিনিট বাকি`;
}

/**
 * Returns the effective lifecycle status of a poll (treating open polls past deadline as closed).
 */
export function getPollEffectiveStatus(
  poll: Pick<Poll, 'status' | 'deadlineAtMs'>,
  nowMs: number = Date.now()
): PollStatus {
  if (poll.status === 'open' && poll.deadlineAtMs > 0 && nowMs >= poll.deadlineAtMs) {
    return 'closed';
  }
  return poll.status;
}

/**
 * Active non-offline app members who are eligible to vote, be helper, or run in election.
 */
export function getEligibleVoters(members: ReadonlyArray<MessMember>): MessMember[] {
  return members.filter(
    (m) => m.status === 'active' && !m.isOffline && Boolean(m.uid)
  );
}

export function canMemberVote(params: {
  poll: Pick<Poll, 'status' | 'deadlineAtMs' | 'allowVoteChange'>;
  member: Pick<MessMember, 'status' | 'isOffline' | 'uid'> | null | undefined;
  hasVoted: boolean;
  nowMs?: number;
}): {
  allowed: boolean;
  reason?:
    | 'left'
    | 'offline'
    | 'draft'
    | 'cancelled'
    | 'closed'
    | 'already_voted';
} {
  const { poll, member, hasVoted, nowMs = Date.now() } = params;
  if (!member || member.status !== 'active') {
    return { allowed: false, reason: 'left' };
  }
  if (member.isOffline || !member.uid) {
    return { allowed: false, reason: 'offline' };
  }
  const effective = getPollEffectiveStatus(poll, nowMs);
  if (effective === 'draft') {
    return { allowed: false, reason: 'draft' };
  }
  if (effective === 'cancelled') {
    return { allowed: false, reason: 'cancelled' };
  }
  if (effective === 'closed') {
    return { allowed: false, reason: 'closed' };
  }
  if (hasVoted && !poll.allowVoteChange) {
    return { allowed: false, reason: 'already_voted' };
  }
  return { allowed: true };
}

export function canViewPollResults(params: {
  poll: Pick<Poll, 'status' | 'deadlineAtMs' | 'resultVisibility'>;
  nowMs?: number;
}): boolean {
  const { poll, nowMs = Date.now() } = params;
  const effective = getPollEffectiveStatus(poll, nowMs);
  if (effective === 'draft' || effective === 'cancelled') {
    return false;
  }
  if (effective === 'closed') {
    return true;
  }
  return poll.resultVisibility === 'live';
}

export interface PollResultRow {
  optionId: string;
  label: string;
  memberId: string | null;
  count: number;
  percentage: number;
  isLeader: boolean;
  isWinner: boolean;
}

export interface PollComputedResult {
  totalBallots: number;
  totalOptionSelections: number;
  eligibleCount: number;
  turnoutPct: number;
  quorumRequired: number | null;
  quorumMet: boolean;
  topCount: number;
  isTie: boolean;
  tiedOptionIds: string[];
  winnerOptionId: string | null;
  winnerUid: string | null;
  runnerUpOptionId: string | null;
  runnerUpUid: string | null;
  rows: PollResultRow[];
}

/**
 * Pure poll tallying & winner/tie/quorum computation.
 */
export function computePollResults(params: {
  poll: Pick<Poll, 'type' | 'options' | 'optionCounts' | 'totalVotes' | 'quorum'>;
  eligibleCount: number;
}): PollComputedResult {
  const { poll, eligibleCount } = params;
  const totalBallots = Math.max(0, Math.round(poll.totalVotes || 0));

  const rawRows = poll.options.map((opt) => {
    const rawCount = poll.optionCounts[opt.id];
    const count =
      typeof rawCount === 'number' && Number.isFinite(rawCount) && rawCount > 0
        ? Math.round(rawCount)
        : 0;
    return {
      optionId: opt.id,
      label: opt.label,
      memberId: opt.memberId ?? null,
      count,
    };
  });

  const totalOptionSelections = rawRows.reduce((acc, r) => acc + r.count, 0);
  const topCount = rawRows.reduce((max, r) => (r.count > max ? r.count : max), 0);

  const leaderRows =
    topCount > 0 ? rawRows.filter((r) => r.count === topCount) : [];
  const isTie = leaderRows.length > 1;
  const tiedOptionIds = isTie ? leaderRows.map((r) => r.optionId) : [];

  const quorumRequired =
    poll.type === 'election'
      ? Math.max(
          1,
          poll.quorum && poll.quorum > 0
            ? Math.round(poll.quorum)
            : Math.ceil(Math.max(1, eligibleCount) / 2)
        )
      : null;

  const quorumMet =
    quorumRequired === null ? true : totalBallots >= quorumRequired;

  const hasUniqueWinner = !isTie && leaderRows.length === 1 && topCount > 0;
  const winnerRow = hasUniqueWinner ? leaderRows[0] : null;
  const winnerOptionId =
    winnerRow && (poll.type !== 'election' || quorumMet)
      ? winnerRow.optionId
      : null;
  const winnerUid =
    winnerOptionId && winnerRow ? winnerRow.memberId : null;

  // Runner-up for manager election fallback if winner declines
  let runnerUpOptionId: string | null = null;
  let runnerUpUid: string | null = null;
  if (winnerRow) {
    const remaining = rawRows
      .filter((r) => r.optionId !== winnerRow.optionId && r.count > 0)
      .sort((a, b) => b.count - a.count);
    if (remaining.length > 0) {
      const secondCount = remaining[0].count;
      const secondTied = remaining.filter((r) => r.count === secondCount);
      if (secondTied.length === 1) {
        runnerUpOptionId = secondTied[0].optionId;
        runnerUpUid = secondTied[0].memberId;
      }
    }
  }

  const pctDenominator = totalBallots > 0 ? totalBallots : totalOptionSelections;
  const rows: PollResultRow[] = rawRows.map((r) => ({
    ...r,
    percentage:
      pctDenominator > 0 ? Math.round((r.count / pctDenominator) * 100) : 0,
    isLeader: topCount > 0 && r.count === topCount,
    isWinner: winnerOptionId !== null && r.optionId === winnerOptionId,
  }));

  const safeTurnoutDenom =
    eligibleCount > 0 ? Math.max(eligibleCount, totalBallots) : totalBallots;
  const turnoutPct =
    safeTurnoutDenom > 0
      ? Math.min(100, Math.round((totalBallots / safeTurnoutDenom) * 100))
      : 0;

  return {
    totalBallots,
    totalOptionSelections,
    eligibleCount,
    turnoutPct,
    quorumRequired,
    quorumMet,
    topCount,
    isTie,
    tiedOptionIds,
    winnerOptionId,
    winnerUid,
    runnerUpOptionId,
    runnerUpUid,
    rows,
  };
}

/**
 * Defense-in-depth projection: secret polls NEVER expose individual voter choices.
 */
export function sanitizeOpenVotesForDisplay(
  poll: Pick<Poll, 'secret'>,
  openVotes: ReadonlyArray<OpenVote>
): OpenVote[] {
  if (poll.secret) {
    return [];
  }
  return [...openVotes];
}

export function canDeletePoll(
  poll: Pick<Poll, 'totalVotes' | 'createdBy'>,
  viewerUid: string,
  isActiveManager: boolean
): boolean {
  if (poll.totalVotes > 0) return false;
  return isActiveManager || poll.createdBy === viewerUid;
}

export function canCreatePoll(params: {
  member: Pick<MessMember, 'status' | 'isOffline' | 'role'> | null | undefined;
  mess: Pick<Mess, 'pollMemberCreate'>;
}): boolean {
  const { member, mess } = params;
  if (!member || member.status !== 'active' || member.isOffline) return false;
  if (member.role === 'manager') return true;
  return mess.pollMemberCreate === true;
}

export function getManagerLastActiveMs(mess: {
  managerLastActiveAt?: Timestamp | null;
  lastActivityAt?: Timestamp | null;
  createdAt?: Timestamp | null;
}): number {
  const fromManager = mess.managerLastActiveAt?.toMillis?.() ?? 0;
  if (fromManager > 0) return fromManager;
  const fromActivity = mess.lastActivityAt?.toMillis?.() ?? 0;
  if (fromActivity > 0) return fromActivity;
  const fromCreated = mess.createdAt?.toMillis?.() ?? 0;
  return fromCreated;
}

export function isManagerInactive30Days(
  mess: {
    managerLastActiveAt?: Timestamp | null;
    lastActivityAt?: Timestamp | null;
    createdAt?: Timestamp | null;
  },
  nowMs: number = Date.now()
): { inactive: boolean; daysInactive: number; lastActiveMs: number } {
  const lastActiveMs = getManagerLastActiveMs(mess);
  if (!lastActiveMs || lastActiveMs <= 0) {
    return { inactive: false, daysInactive: 0, lastActiveMs: 0 };
  }
  const diffMs = Math.max(0, nowMs - lastActiveMs);
  const daysInactive = Math.floor(diffMs / 86400000);
  return {
    inactive: daysInactive >= POLL_CONSTRAINTS.INACTIVE_DAYS_THRESHOLD,
    daysInactive,
    lastActiveMs,
  };
}

export function shouldTrigger3hReminder(
  poll: Pick<Poll, 'status' | 'deadlineAtMs' | 'lastReminderAtMs'>,
  nowMs: number = Date.now()
): boolean {
  if (poll.status !== 'open') return false;
  if (!poll.deadlineAtMs || poll.deadlineAtMs <= nowMs) return false;
  const remainingMs = poll.deadlineAtMs - nowMs;
  if (remainingMs > POLL_CONSTRAINTS.REMINDER_3H_WINDOW_MINUTES * 60000) {
    return false;
  }
  if (
    poll.lastReminderAtMs &&
    nowMs - poll.lastReminderAtMs < POLL_CONSTRAINTS.REMINDER_COOLDOWN_MINUTES * 60000
  ) {
    return false;
  }
  return true;
}

/**
 * Computes the start YYYY-MM-DD of the next mess month in Asia/Dhaka.
 */
export function findNextMessMonthStartYMD(
  monthStartDay: number,
  todayYMD: string = getTodayDhakaYMD()
): string {
  const safeStartDay = Math.min(28, Math.max(1, Math.round(monthStartDay || 1)));
  const current = getMessMonthRange(todayYMD, safeStartDay);
  const next = shiftMessMonth(current.startDate, safeStartDay, 1);
  return next.startDate;
}

/**
 * Helper capability boundary (Prompt 19):
 * Helper CAN manage bazar, deposits, meals, meal requests, surveys, and notices.
 * Helper CANNOT manage members, rooms, fixed costs, month lock, settings, or transfer manager.
 */
export type HelperCapability =
  | 'bazar'
  | 'deposit'
  | 'meal'
  | 'notice'
  | 'members_admin'
  | 'rooms'
  | 'fixed_cost'
  | 'month_lock'
  | 'mess_settings'
  | 'manager_transfer';

export function canMemberPerformCapability(
  member: Pick<MessMember, 'status' | 'isOffline' | 'role' | 'isHelper'> | null | undefined,
  capability: HelperCapability
): boolean {
  if (!member || member.status !== 'active') return false;
  if (member.role === 'manager') return true;
  if (member.isOffline || !member.isHelper) return false;
  return (
    capability === 'bazar' ||
    capability === 'deposit' ||
    capability === 'meal' ||
    capability === 'notice'
  );
}
