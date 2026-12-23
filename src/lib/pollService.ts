import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { appendAuditLog, buildAuditLogDocData } from './auditService';
import { sendPollSystemMessageToChat } from './chatService';
import { syncActivePeriodRole } from './membershipPeriodService';
import { getTodayDhakaYMD, isValidYMD } from './dateUtils';
import type { MessMember, MessWithRole } from './messService';
import {
  notifyHandoverDeclined,
  notifyHandoverOffer,
  notifyManagerChanged,
  notifyPollCreated,
  notifyPollDeadlineReminder,
  notifyPollResultPublished,
} from './notificationService';
import {
  computePollResults,
  getEligibleVoters,
  POLL_CONSTRAINTS,
  shouldTrigger3hReminder,
  type HandoverRecord,
  type HandoverStatus,
  type HandoverType,
  type InactiveElectionRequest,
  type OpenVote,
  type Poll,
  type PollOption,
  type PollStatus,
  type PollTemplateKey,
  type PollType,
  type PollVisibility,
  type RoleHistoryEntry,
  type RoleHistoryReason,
  type SecretBallot,
  type VoteReceipt,
} from './pollEngine';

function toMillisSafe(ts: unknown): number {
  if (ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return 0;
}

const POLL_WRITE_TIMEOUT_MS = 12000;
const POLL_RECOVERY_TIMEOUT_MS = 5000;
const POLL_TIMEOUT_ERROR_MSG = 'নেটওয়ার্ক ধীর বা সংযোগ বিচ্ছিন্ন — আবার চেষ্টা করুন।';

class PollWriteTimeoutError extends Error {
  constructor() {
    super(POLL_TIMEOUT_ERROR_MSG);
    this.name = 'PollWriteTimeoutError';
  }
}

async function runWriteWithRecovery(
  writePromise: Promise<unknown>,
  verifyCommitted?: () => Promise<boolean>
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      writePromise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new PollWriteTimeoutError()), POLL_WRITE_TIMEOUT_MS);
      }),
    ]);
  } catch (err) {
    if (err instanceof PollWriteTimeoutError) {
      if (verifyCommitted) {
        let verifyTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          const ok = await Promise.race([
            verifyCommitted(),
            new Promise<boolean>((resolve) => {
              verifyTimer = setTimeout(() => resolve(false), POLL_RECOVERY_TIMEOUT_MS);
            }),
          ]);
          if (ok) return;
        } catch {
          // Fall through to timeout error
        } finally {
          if (verifyTimer) clearTimeout(verifyTimer);
        }
      }
      throw err;
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function normalizePollDoc(
  docId: string,
  messIdFallback: string,
  raw: Record<string, unknown>
): Poll {
  const type: PollType = raw.type === 'election' ? 'election' : 'general';
  const rawStatus = String(raw.status ?? 'open');
  const status: PollStatus =
    rawStatus === 'draft' ||
    rawStatus === 'closed' ||
    rawStatus === 'cancelled'
      ? rawStatus
      : 'open';

  const rawOptions = Array.isArray(raw.options) ? raw.options : [];
  const options: PollOption[] = rawOptions
    .map((item, idx): PollOption | null => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const id =
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : `opt_${idx}`;
      const label = String(obj.label ?? '').trim();
      if (!label) return null;
      const memberId =
        typeof obj.memberId === 'string' && obj.memberId.trim()
          ? obj.memberId.trim()
          : null;
      return { id, label, memberId };
    })
    .filter((o): o is PollOption => o !== null);

  const optionCounts: Record<string, number> = {};
  const rawCounts =
    raw.optionCounts && typeof raw.optionCounts === 'object'
      ? (raw.optionCounts as Record<string, unknown>)
      : {};
  for (const opt of options) {
    const val = rawCounts[opt.id];
    optionCounts[opt.id] =
      typeof val === 'number' && Number.isFinite(val) && val > 0
        ? Math.round(val)
        : 0;
  }

  const deadlineAt = (raw.deadlineAt as Timestamp | null | undefined) ?? null;
  const lastReminderAt =
    (raw.lastReminderAt as Timestamp | null | undefined) ?? null;
  const createdAt = (raw.createdAt as Timestamp | null | undefined) ?? null;
  const closedAt = (raw.closedAt as Timestamp | null | undefined) ?? null;
  const updatedAt = (raw.updatedAt as Timestamp | null | undefined) ?? null;

  const rawTemplate = typeof raw.templateKey === 'string' ? raw.templateKey : null;
  const templateKey: PollTemplateKey | null =
    rawTemplate === 'next_manager' ||
    rawTemplate === 'special_meal' ||
    rawTemplate === 'bazar_budget' ||
    rawTemplate === 'meeting_time'
      ? rawTemplate
      : null;

  return {
    id: docId,
    messId:
      typeof raw.messId === 'string' && raw.messId ? raw.messId : messIdFallback,
    type,
    templateKey,
    question: String(raw.question ?? ''),
    options,
    optionCounts,
    totalVotes:
      typeof raw.totalVotes === 'number' && Number.isFinite(raw.totalVotes)
        ? Math.max(0, Math.round(raw.totalVotes))
        : 0,
    multi: raw.multi === true && type !== 'election',
    secret: raw.secret === true,
    resultVisibility:
      raw.resultVisibility === 'after_close' ? 'after_close' : 'live',
    allowVoteChange: raw.allowVoteChange !== false,
    status,
    deadlineAt,
    deadlineAtMs: toMillisSafe(deadlineAt),
    quorum:
      typeof raw.quorum === 'number' && Number.isFinite(raw.quorum) && raw.quorum > 0
        ? Math.round(raw.quorum)
        : null,
    effectiveFrom:
      typeof raw.effectiveFrom === 'string' && isValidYMD(raw.effectiveFrom)
        ? raw.effectiveFrom
        : null,
    quorumMet: typeof raw.quorumMet === 'boolean' ? raw.quorumMet : null,
    winnerOptionId:
      typeof raw.winnerOptionId === 'string' && raw.winnerOptionId
        ? raw.winnerOptionId
        : null,
    winnerUid:
      typeof raw.winnerUid === 'string' && raw.winnerUid ? raw.winnerUid : null,
    runnerUpUid:
      typeof raw.runnerUpUid === 'string' && raw.runnerUpUid
        ? raw.runnerUpUid
        : null,
    isTie: raw.isTie === true,
    cancelReason:
      typeof raw.cancelReason === 'string' && raw.cancelReason
        ? raw.cancelReason
        : null,
    lastReminderAt,
    lastReminderAtMs: toMillisSafe(lastReminderAt),
    lastReminderBy:
      typeof raw.lastReminderBy === 'string' && raw.lastReminderBy
        ? raw.lastReminderBy
        : null,
    inactiveTriggered: raw.inactiveTriggered === true,
    createdBy: String(raw.createdBy ?? ''),
    createdByName: String(raw.createdByName ?? 'সদস্য'),
    createdAt,
    createdAtMs: toMillisSafe(createdAt),
    closedAt,
    closedAtMs: toMillisSafe(closedAt),
    closedBy:
      typeof raw.closedBy === 'string' && raw.closedBy ? raw.closedBy : null,
    updatedAt,
    updatedAtMs: toMillisSafe(updatedAt),
  };
}

function normalizeVoteReceiptDoc(
  docId: string,
  raw: Record<string, unknown>
): VoteReceipt {
  const votedAt = (raw.votedAt as Timestamp | null | undefined) ?? null;
  const updatedAt = (raw.updatedAt as Timestamp | null | undefined) ?? null;
  return {
    uid: typeof raw.uid === 'string' && raw.uid ? raw.uid : docId,
    votedAt,
    votedAtMs: toMillisSafe(votedAt),
    updatedAt,
    updatedAtMs: toMillisSafe(updatedAt),
  };
}

function normalizeOpenVoteDoc(
  docId: string,
  raw: Record<string, unknown>
): OpenVote {
  const votedAt = (raw.votedAt as Timestamp | null | undefined) ?? null;
  const updatedAt = (raw.updatedAt as Timestamp | null | undefined) ?? null;
  return {
    uid: typeof raw.uid === 'string' && raw.uid ? raw.uid : docId,
    voterName: String(raw.voterName ?? 'সদস্য'),
    optionIds: Array.isArray(raw.optionIds)
      ? raw.optionIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : [],
    votedAt,
    votedAtMs: toMillisSafe(votedAt),
    updatedAt,
    updatedAtMs: toMillisSafe(updatedAt),
  };
}

function normalizeSecretBallotDoc(
  docId: string,
  raw: Record<string, unknown>
): SecretBallot {
  const votedAt = (raw.votedAt as Timestamp | null | undefined) ?? null;
  const updatedAt = (raw.updatedAt as Timestamp | null | undefined) ?? null;
  return {
    uid: typeof raw.uid === 'string' && raw.uid ? raw.uid : docId,
    optionIds: Array.isArray(raw.optionIds)
      ? raw.optionIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : [],
    votedAt,
    votedAtMs: toMillisSafe(votedAt),
    updatedAt,
    updatedAtMs: toMillisSafe(updatedAt),
  };
}

export function normalizeHandoverDoc(
  docId: string,
  messIdFallback: string,
  raw: Record<string, unknown>
): HandoverRecord {
  const rawType = String(raw.type ?? 'direct');
  const type: HandoverType =
    rawType === 'election' || rawType === 'election_runnerup'
      ? rawType
      : 'direct';
  const rawStatus = String(raw.status ?? 'pending');
  const status: HandoverStatus =
    rawStatus === 'scheduled' ||
    rawStatus === 'completed' ||
    rawStatus === 'declined' ||
    rawStatus === 'cancelled'
      ? rawStatus
      : 'pending';

  const createdAt = (raw.createdAt as Timestamp | null | undefined) ?? null;
  const respondedAt = (raw.respondedAt as Timestamp | null | undefined) ?? null;
  const completedAt = (raw.completedAt as Timestamp | null | undefined) ?? null;

  return {
    id: docId,
    messId:
      typeof raw.messId === 'string' && raw.messId ? raw.messId : messIdFallback,
    type,
    pollId:
      typeof raw.pollId === 'string' && raw.pollId ? raw.pollId : null,
    fromUid: String(raw.fromUid ?? ''),
    fromName: String(raw.fromName ?? 'ম্যানেজার'),
    toUid: String(raw.toUid ?? ''),
    toName: String(raw.toName ?? 'সদস্য'),
    effectiveFrom:
      typeof raw.effectiveFrom === 'string' && isValidYMD(raw.effectiveFrom)
        ? raw.effectiveFrom
        : null,
    status,
    createdBy: String(raw.createdBy ?? ''),
    createdAt,
    createdAtMs: toMillisSafe(createdAt),
    respondedAt,
    respondedAtMs: toMillisSafe(respondedAt),
    completedAt,
    completedAtMs: toMillisSafe(completedAt),
    declinedReason:
      typeof raw.declinedReason === 'string' && raw.declinedReason
        ? raw.declinedReason
        : null,
  };
}

function normalizeRoleHistoryDoc(
  docId: string,
  messIdFallback: string,
  raw: Record<string, unknown>
): RoleHistoryEntry {
  const rawReason = String(raw.reasonType ?? 'direct');
  const reasonType: RoleHistoryReason =
    rawReason === 'election' || rawReason === 'inactivity_election'
      ? rawReason
      : 'direct';
  const changedAt = (raw.changedAt as Timestamp | null | undefined) ?? null;
  return {
    id: docId,
    messId:
      typeof raw.messId === 'string' && raw.messId ? raw.messId : messIdFallback,
    fromUid: String(raw.fromUid ?? ''),
    fromName: String(raw.fromName ?? 'ম্যানেজার'),
    toUid: String(raw.toUid ?? ''),
    toName: String(raw.toName ?? 'সদস্য'),
    reasonType,
    pollId: typeof raw.pollId === 'string' && raw.pollId ? raw.pollId : null,
    effectiveFrom:
      typeof raw.effectiveFrom === 'string' && isValidYMD(raw.effectiveFrom)
        ? raw.effectiveFrom
        : null,
    changedBy: String(raw.changedBy ?? ''),
    changedAt,
    changedAtMs: toMillisSafe(changedAt),
  };
}

export function subscribeMessPolls(params: {
  messId: string;
  onData: (polls: Poll[]) => void;
  onError?: (err: unknown) => void;
}): Unsubscribe {
  const q = query(
    collection(db, 'messes', params.messId, 'polls'),
    orderBy('createdAt', 'desc'),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        normalizePollDoc(d.id, params.messId, d.data() as Record<string, unknown>)
      );
      params.onData(list);
    },
    (err) => {
      if (params.onError) params.onError(err);
    }
  );
}

export function subscribePollVoteReceipts(params: {
  messId: string;
  pollId: string;
  onData: (receipts: VoteReceipt[]) => void;
}): Unsubscribe {
  const q = query(
    collection(db, 'messes', params.messId, 'polls', params.pollId, 'voteReceipts'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      params.onData(
        snap.docs.map((d) =>
          normalizeVoteReceiptDoc(d.id, d.data() as Record<string, unknown>)
        )
      );
    },
    () => {
      params.onData([]);
    }
  );
}

export function subscribePollOpenVotes(params: {
  messId: string;
  pollId: string;
  isSecret: boolean;
  onData: (votes: OpenVote[]) => void;
}): Unsubscribe {
  // Secret ballots NEVER query or expose voter -> option mappings
  if (params.isSecret) {
    params.onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'messes', params.messId, 'polls', params.pollId, 'openVotes'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      params.onData(
        snap.docs.map((d) =>
          normalizeOpenVoteDoc(d.id, d.data() as Record<string, unknown>)
        )
      );
    },
    () => {
      params.onData([]);
    }
  );
}

export async function getMySecretBallot(params: {
  messId: string;
  pollId: string;
  uid: string;
}): Promise<SecretBallot | null> {
  try {
    const snap = await getDoc(
      doc(db, 'messes', params.messId, 'polls', params.pollId, 'secretBallots', params.uid)
    );
    if (!snap.exists()) return null;
    return normalizeSecretBallotDoc(
      snap.id,
      snap.data() as Record<string, unknown>
    );
  } catch {
    return null;
  }
}

export function subscribeActiveHandover(params: {
  messId: string;
  onData: (handover: HandoverRecord | null) => void;
}): Unsubscribe {
  return onSnapshot(
    doc(db, 'messes', params.messId, 'handovers', 'active'),
    (snap) => {
      if (!snap.exists()) {
        params.onData(null);
        return;
      }
      params.onData(
        normalizeHandoverDoc(
          snap.id,
          params.messId,
          snap.data() as Record<string, unknown>
        )
      );
    },
    () => {
      params.onData(null);
    }
  );
}

export function subscribeRoleHistory(params: {
  messId: string;
  onData: (entries: RoleHistoryEntry[]) => void;
}): Unsubscribe {
  const q = query(
    collection(db, 'messes', params.messId, 'roleHistory'),
    orderBy('changedAt', 'desc'),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      params.onData(
        snap.docs.map((d) =>
          normalizeRoleHistoryDoc(
            d.id,
            params.messId,
            d.data() as Record<string, unknown>
          )
        )
      );
    },
    () => {
      params.onData([]);
    }
  );
}

export function subscribeInactiveRequests(params: {
  messId: string;
  onData: (requests: InactiveElectionRequest[]) => void;
}): Unsubscribe {
  const q = query(
    collection(db, 'messes', params.messId, 'inactiveRequests'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      params.onData(
        snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const createdAt = (data.createdAt as Timestamp | null | undefined) ?? null;
          return {
            uid: typeof data.uid === 'string' && data.uid ? data.uid : d.id,
            memberName: String(data.memberName ?? 'সদস্য'),
            managerUid: String(data.managerUid ?? ''),
            createdAt,
            createdAtMs: toMillisSafe(createdAt),
          };
        })
      );
    },
    () => {
      params.onData([]);
    }
  );
}

export async function createPoll(params: {
  messId: string;
  messName: string;
  type: PollType;
  templateKey?: PollTemplateKey | null;
  question: string;
  options: Array<{ label: string; memberId?: string | null }>;
  multi: boolean;
  secret: boolean;
  resultVisibility: PollVisibility;
  allowVoteChange: boolean;
  publishNow: boolean;
  deadlineAtMs: number;
  quorum?: number | null;
  effectiveFrom?: string | null;
  inactiveTriggered?: boolean;
  actorUid: string;
  actorName: string;
  isManager: boolean;
  members: ReadonlyArray<MessMember>;
}): Promise<string> {
  const cleanQuestion = params.question.trim().slice(0, POLL_CONSTRAINTS.QUESTION_MAX);
  if (!cleanQuestion) {
    throw new Error('ভোটের প্রশ্ন লিখুন।');
  }
  const cleanOptions: PollOption[] = params.options
    .map((o, idx) => ({
      id: `opt_${idx}`,
      label: o.label.trim().slice(0, POLL_CONSTRAINTS.OPTION_LABEL_MAX),
      memberId:
        params.type === 'election' && typeof o.memberId === 'string' && o.memberId
          ? o.memberId
          : null,
    }))
    .filter((o) => o.label.length > 0);

  if (
    cleanOptions.length < POLL_CONSTRAINTS.MIN_OPTIONS ||
    cleanOptions.length > POLL_CONSTRAINTS.MAX_OPTIONS
  ) {
    throw new Error('২ থেকে ৬টি অপশন দিন।');
  }
  if (params.type === 'election') {
    const uniqueMemberIds = new Set(
      cleanOptions.map((o) => o.memberId).filter(Boolean)
    );
    if (uniqueMemberIds.size < 2 || uniqueMemberIds.size !== cleanOptions.length) {
      throw new Error('নির্বাচনে অন্তত ২ জন আলাদা সক্রিয় অ্যাপ সদস্য নির্বাচন করুন।');
    }
  }
  if (!params.deadlineAtMs || params.deadlineAtMs <= Date.now() + 60000) {
    throw new Error('ভোটের শেষ সময় ভবিষ্যতের কোনো সময় দিন।');
  }

  const eligibleCount = getEligibleVoters(params.members).length;
  const resolvedQuorum =
    params.type === 'election'
      ? Math.max(
          1,
          Math.min(
            Math.max(1, eligibleCount),
            Math.round(params.quorum ?? Math.ceil(Math.max(1, eligibleCount) / 2))
          )
        )
      : null;

  const cleanEffectiveFrom =
    params.type === 'election' &&
    params.effectiveFrom &&
    isValidYMD(params.effectiveFrom) &&
    params.effectiveFrom >= getTodayDhakaYMD()
      ? params.effectiveFrom
      : null;

  const status: PollStatus =
    params.isManager && !params.publishNow ? 'draft' : 'open';

  const optionCounts: Record<string, number> = {};
  for (const opt of cleanOptions) {
    optionCounts[opt.id] = 0;
  }

  const pollRef = doc(collection(db, 'messes', params.messId, 'polls'));
  const path = `messes/${params.messId}/polls/${pollRef.id}`;
  const cleanActorName = params.actorName.trim().slice(0, 100) || 'সদস্য';

  try {
    await runWriteWithRecovery(
      setDoc(pollRef, {
        messId: params.messId,
        type: params.type,
        templateKey: params.templateKey ?? null,
        question: cleanQuestion,
        options: cleanOptions,
        optionCounts,
        totalVotes: 0,
        multi: params.type === 'election' ? false : Boolean(params.multi),
        secret: Boolean(params.secret),
        resultVisibility: params.resultVisibility,
        allowVoteChange: Boolean(params.allowVoteChange),
        status,
        deadlineAt: Timestamp.fromMillis(params.deadlineAtMs),
        quorum: resolvedQuorum,
        effectiveFrom: cleanEffectiveFrom,
        quorumMet: null,
        winnerOptionId: null,
        winnerUid: null,
        runnerUpUid: null,
        isTie: false,
        cancelReason: null,
        lastReminderAt: null,
        lastReminderBy: null,
        inactiveTriggered: Boolean(params.inactiveTriggered),
        createdBy: params.actorUid,
        createdByName: cleanActorName,
        createdAt: serverTimestamp(),
        closedAt: null,
        closedBy: null,
        updatedAt: serverTimestamp(),
      }),
      async () => {
        const snap = await getDocFromServer(pollRef);
        return snap.exists();
      }
    );
  } catch (error) {
    if (error instanceof PollWriteTimeoutError) throw error;
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: cleanActorName,
    actorRole: params.isManager ? 'manager' : 'member',
    type: 'poll',
    text:
      params.type === 'election'
        ? `ম্যানেজার নির্বাচন শুরু করেছেন: ${cleanQuestion}`
        : `নতুন ভোট তৈরি করেছেন: ${cleanQuestion}`,
    before: null,
    after: status === 'draft' ? 'খসড়া' : 'চলছে',
  });

  if (status === 'open') {
    void notifyPollCreated({
      messId: params.messId,
      messName: params.messName,
      pollId: pollRef.id,
      question: cleanQuestion,
      isElection: params.type === 'election',
      actorUid: params.actorUid,
      members: params.members,
    });
  }

  return pollRef.id;
}

export async function publishDraftPoll(params: {
  messId: string;
  messName: string;
  poll: Poll;
  actorUid: string;
  actorName: string;
  members: ReadonlyArray<MessMember>;
}): Promise<void> {
  const path = `messes/${params.messId}/polls/${params.poll.id}`;
  const pollDocRef = doc(db, 'messes', params.messId, 'polls', params.poll.id);
  try {
    await runWriteWithRecovery(
      updateDoc(pollDocRef, {
        status: 'open',
        updatedAt: serverTimestamp(),
      }),
      async () => {
        const snap = await getDocFromServer(pollDocRef);
        return snap.exists() && snap.data()?.status === 'open';
      }
    );
  } catch (error) {
    if (error instanceof PollWriteTimeoutError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: 'manager',
    type: 'poll',
    text: `খসড়া ভোট চালু করেছেন: ${params.poll.question}`,
    before: 'খসড়া',
    after: 'চলছে',
  });

  void notifyPollCreated({
    messId: params.messId,
    messName: params.messName,
    pollId: params.poll.id,
    question: params.poll.question,
    isElection: params.poll.type === 'election',
    actorUid: params.actorUid,
    members: params.members,
  });
}

export async function castOrChangeVote(params: {
  messId: string;
  poll: Poll;
  voterUid: string;
  voterName: string;
  optionIds: string[];
}): Promise<void> {
  const validOptionIds = new Set(params.poll.options.map((o) => o.id));
  const cleanOptionIds = Array.from(new Set(params.optionIds)).filter((id) =>
    validOptionIds.has(id)
  );
  if (cleanOptionIds.length === 0) {
    throw new Error('অন্তত একটি অপশন বাছাই করুন।');
  }
  if (!params.poll.multi && cleanOptionIds.length > 1) {
    throw new Error('এখানে কেবল একটি অপশন বাছাই করা যাবে।');
  }

  const pollRef = doc(db, 'messes', params.messId, 'polls', params.poll.id);
  const receiptRef = doc(
    db,
    'messes',
    params.messId,
    'polls',
    params.poll.id,
    'voteReceipts',
    params.voterUid
  );
  const ballotRef = doc(
    db,
    'messes',
    params.messId,
    'polls',
    params.poll.id,
    params.poll.secret ? 'secretBallots' : 'openVotes',
    params.voterUid
  );
  const cleanVoterName = params.voterName.trim().slice(0, 100) || 'সদস্য';

  try {
    await runWriteWithRecovery(
      runTransaction(db, async (tx) => {
        const [pollSnap, receiptSnap, ballotSnap] = await Promise.all([
          tx.get(pollRef),
          tx.get(receiptRef),
          tx.get(ballotRef),
        ]);

        if (!pollSnap.exists()) {
          throw new Error('ভোটটি খুঁজে পাওয়া যায়নি।');
        }
        const latest = normalizePollDoc(
          pollSnap.id,
          params.messId,
          pollSnap.data() as Record<string, unknown>
        );
        if (latest.status !== 'open') {
          throw new Error('এই ভোটটি এখন খোলা নেই।');
        }
        if (latest.deadlineAtMs > 0 && Date.now() >= latest.deadlineAtMs) {
          throw new Error('ভোটের সময় শেষ হয়ে গেছে।');
        }

        const alreadyVoted = receiptSnap.exists();
        if (alreadyVoted && !latest.allowVoteChange) {
          throw new Error('এই ভোটে মত বদলানো যাবে না।');
        }

        const nextCounts: Record<string, number> = { ...latest.optionCounts };
        let nextTotalVotes = latest.totalVotes;

        if (alreadyVoted && ballotSnap.exists()) {
          const prevRaw = ballotSnap.data();
          const prevIds = Array.isArray(prevRaw.optionIds)
            ? prevRaw.optionIds.filter((x): x is string => typeof x === 'string')
            : [];
          for (const oldId of prevIds) {
            if (typeof nextCounts[oldId] === 'number' && nextCounts[oldId] > 0) {
              nextCounts[oldId] -= 1;
            }
          }
        } else if (!alreadyVoted) {
          nextTotalVotes += 1;
        }

        for (const optId of cleanOptionIds) {
          nextCounts[optId] = (nextCounts[optId] ?? 0) + 1;
        }

        const existingVotedAt =
          receiptSnap.exists() && receiptSnap.data()?.votedAt
            ? receiptSnap.data().votedAt
            : serverTimestamp();

        tx.set(receiptRef, {
          uid: params.voterUid,
          votedAt: existingVotedAt,
          updatedAt: serverTimestamp(),
        });

        if (latest.secret) {
          tx.set(ballotRef, {
            uid: params.voterUid,
            optionIds: cleanOptionIds,
            votedAt: existingVotedAt,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(ballotRef, {
            uid: params.voterUid,
            voterName: cleanVoterName,
            optionIds: cleanOptionIds,
            votedAt: existingVotedAt,
            updatedAt: serverTimestamp(),
          });
        }

        tx.update(pollRef, {
          optionCounts: nextCounts,
          totalVotes: nextTotalVotes,
          updatedAt: serverTimestamp(),
        });
      }),
      async () => {
        const ballotSnap = await getDocFromServer(ballotRef);
        if (!ballotSnap.exists()) return false;
        const saved = Array.isArray(ballotSnap.data()?.optionIds)
          ? (ballotSnap.data().optionIds as string[])
          : [];
        return (
          saved.length === cleanOptionIds.length &&
          cleanOptionIds.every((id) => saved.includes(id))
        );
      }
    );
  } catch (error) {
    if (error instanceof PollWriteTimeoutError) throw error;
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/polls/${params.poll.id}`
    );
  }
}

export async function closePoll(params: {
  messId: string;
  messName: string;
  poll: Poll;
  members: ReadonlyArray<MessMember>;
  actorUid: string;
  actorName: string;
  isManager: boolean;
  isLazyAutoClose?: boolean;
}): Promise<void> {
  const eligibleCount = getEligibleVoters(params.members).length;
  const computed = computePollResults({
    poll: params.poll,
    eligibleCount,
  });

  const path = `messes/${params.messId}/polls/${params.poll.id}`;
  const pollDocRef = doc(db, 'messes', params.messId, 'polls', params.poll.id);
  try {
    await runWriteWithRecovery(
      updateDoc(pollDocRef, {
        status: 'closed',
        quorumMet: params.poll.type === 'election' ? computed.quorumMet : null,
        winnerOptionId: computed.winnerOptionId,
        winnerUid: computed.winnerUid,
        runnerUpUid: computed.runnerUpUid,
        isTie: computed.isTie,
        closedAt: serverTimestamp(),
        closedBy: params.actorUid,
        updatedAt: serverTimestamp(),
      }),
      async () => {
        const snap = await getDocFromServer(pollDocRef);
        return snap.exists() && snap.data()?.status === 'closed';
      }
    );
  } catch (error) {
    if (error instanceof PollWriteTimeoutError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  let resultSummary = 'ভোট শেষ হয়েছে';
  if (computed.totalBallots === 0) {
    resultSummary = 'কোনো ভোট পড়েনি';
  } else if (computed.isTie) {
    resultSummary = 'সমান ভোট হয়েছে';
  } else if (params.poll.type === 'election' && !computed.quorumMet) {
    resultSummary = 'ন্যূনতম ভোট (কোরাম) পূর্ণ হয়নি';
  } else if (computed.winnerOptionId) {
    const winLabel =
      params.poll.options.find((o) => o.id === computed.winnerOptionId)?.label ?? '';
    resultSummary = `ফলাফল: ${winLabel}`;
  }

  void notifyPollResultPublished({
    messId: params.messId,
    messName: params.messName,
    pollId: params.poll.id,
    question: params.poll.question,
    resultSummary,
    actorUid: params.actorUid,
    members: params.members,
  });

  const currentManager = params.members.find(
    (m) => m.status === 'active' && m.role === 'manager' && m.uid
  );
  if (
    params.poll.type === 'election' &&
    !computed.isTie &&
    computed.quorumMet &&
    computed.winnerUid &&
    computed.winnerUid !== currentManager?.uid
  ) {
    void notifyHandoverOffer({
      messId: params.messId,
      messName: params.messName,
      toUid: computed.winnerUid,
      actorUid: params.actorUid,
      kind: 'election',
      effectiveFrom: params.poll.effectiveFrom,
    });
  }

  if (!params.isLazyAutoClose && params.isManager) {
    void appendAuditLog(params.messId, {
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: 'manager',
      type: 'poll',
      text: `ভোট বন্ধ করেছেন: ${params.poll.question}`,
      before: 'চলছে',
      after: resultSummary,
    });
  }
}

export async function extendPollDeadline(params: {
  messId: string;
  poll: Poll;
  newDeadlineAtMs: number;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  if (params.newDeadlineAtMs <= Date.now() + 60000) {
    throw new Error('নতুন সময় ভবিষ্যতের হতে হবে।');
  }
  const path = `messes/${params.messId}/polls/${params.poll.id}`;
  const pollDocRef = doc(db, 'messes', params.messId, 'polls', params.poll.id);
  try {
    await runWriteWithRecovery(
      updateDoc(pollDocRef, {
        status: 'open',
        deadlineAt: Timestamp.fromMillis(params.newDeadlineAtMs),
        quorumMet: null,
        winnerOptionId: null,
        winnerUid: null,
        runnerUpUid: null,
        isTie: false,
        closedAt: null,
        closedBy: null,
        updatedAt: serverTimestamp(),
      }),
      async () => {
        const snap = await getDocFromServer(pollDocRef);
        return (
          snap.exists() &&
          snap.data()?.status === 'open' &&
          toMillisSafe(snap.data()?.deadlineAt) === params.newDeadlineAtMs
        );
      }
    );
  } catch (error) {
    if (error instanceof PollWriteTimeoutError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: 'manager',
    type: 'poll',
    text: `ভোটের মেয়াদ বাড়িয়েছেন: ${params.poll.question}`,
    before: params.poll.status === 'closed' ? 'শেষ' : 'চলছে',
    after: 'মেয়াদ বাড়ানো হয়েছে',
  });
}

export async function cancelPollWithReason(params: {
  messId: string;
  poll: Poll;
  reason: string;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const cleanReason = params.reason.trim().slice(0, POLL_CONSTRAINTS.CANCEL_REASON_MAX);
  if (cleanReason.length < POLL_CONSTRAINTS.CANCEL_REASON_MIN) {
    throw new Error('বাতিলের কারণ অন্তত ৩ অক্ষরে লিখুন।');
  }
  const path = `messes/${params.messId}/polls/${params.poll.id}`;
  const pollDocRef = doc(db, 'messes', params.messId, 'polls', params.poll.id);
  try {
    await runWriteWithRecovery(
      updateDoc(pollDocRef, {
        status: 'cancelled',
        cancelReason: cleanReason,
        closedAt: serverTimestamp(),
        closedBy: params.actorUid,
        updatedAt: serverTimestamp(),
      }),
      async () => {
        const snap = await getDocFromServer(pollDocRef);
        return snap.exists() && snap.data()?.status === 'cancelled';
      }
    );
  } catch (error) {
    if (error instanceof PollWriteTimeoutError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: 'manager',
    type: 'poll',
    text: `ভোট বাতিল করেছেন: ${params.poll.question} (${cleanReason})`,
    before: params.poll.status,
    after: 'বাতিল',
  });
}

export async function deletePollBeforeVotes(params: {
  messId: string;
  poll: Poll;
  actorUid: string;
  actorName: string;
  isManager: boolean;
}): Promise<void> {
  if (params.poll.totalVotes > 0) {
    throw new Error('ভোট পড়ার পর মুছে ফেলা যাবে না — কারণসহ বাতিল করুন।');
  }
  const path = `messes/${params.messId}/polls/${params.poll.id}`;
  const pollDocRef = doc(db, 'messes', params.messId, 'polls', params.poll.id);
  try {
    await runWriteWithRecovery(
      deleteDoc(pollDocRef),
      async () => {
        const snap = await getDocFromServer(pollDocRef);
        return !snap.exists();
      }
    );
  } catch (error) {
    if (error instanceof PollWriteTimeoutError) throw error;
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: params.isManager ? 'manager' : 'member',
    type: 'poll',
    text: `শূন্য-ভোটের পোল মুছেছেন: ${params.poll.question}`,
    before: params.poll.question,
    after: 'মুছে ফেলা হয়েছে',
  });
}

export async function sendManualPollReminder(params: {
  messId: string;
  messName: string;
  poll: Poll;
  nonVoterUids: string[];
  actorUid: string;
  actorName: string;
}): Promise<void> {
  if (params.nonVoterUids.length === 0) return;
  if (
    params.poll.lastReminderAtMs &&
    Date.now() - params.poll.lastReminderAtMs <
      POLL_CONSTRAINTS.REMINDER_COOLDOWN_MINUTES * 60000
  ) {
    throw new Error('প্রতি ২ ঘণ্টায় একবার রিমাইন্ডার পাঠানো যাবে।');
  }
  const path = `messes/${params.messId}/polls/${params.poll.id}`;
  const pollDocRef = doc(db, 'messes', params.messId, 'polls', params.poll.id);
  try {
    await runWriteWithRecovery(
      updateDoc(pollDocRef, {
        lastReminderAt: serverTimestamp(),
        lastReminderBy: params.actorUid,
        updatedAt: serverTimestamp(),
      }),
      async () => {
        const snap = await getDocFromServer(pollDocRef);
        return snap.exists() && snap.data()?.lastReminderBy === params.actorUid;
      }
    );
  } catch (error) {
    if (error instanceof PollWriteTimeoutError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  void notifyPollDeadlineReminder({
    messId: params.messId,
    messName: params.messName,
    pollId: params.poll.id,
    question: params.poll.question,
    nonVoterUids: params.nonVoterUids,
    actorUid: params.actorUid,
    deterministicAuto3h: false,
  });
}

export async function ensureAuto3hPollReminders(params: {
  messId: string;
  messName: string;
  poll: Poll;
  nonVoterUids: string[];
  actorUid: string;
}): Promise<void> {
  if (params.nonVoterUids.length === 0) return;
  if (!shouldTrigger3hReminder(params.poll, Date.now())) return;

  try {
    await updateDoc(doc(db, 'messes', params.messId, 'polls', params.poll.id), {
      lastReminderAt: serverTimestamp(),
      lastReminderBy: params.actorUid,
      updatedAt: serverTimestamp(),
    });
  } catch {
    return;
  }

  await notifyPollDeadlineReminder({
    messId: params.messId,
    messName: params.messName,
    pollId: params.poll.id,
    question: params.poll.question,
    nonVoterUids: params.nonVoterUids,
    actorUid: params.actorUid,
    deterministicAuto3h: true,
  });
}

export async function requestInactiveManagerElection(params: {
  messId: string;
  messName: string;
  members: ReadonlyArray<MessMember>;
  existingRequests: ReadonlyArray<InactiveElectionRequest>;
  existingPolls: ReadonlyArray<Poll>;
  actorUid: string;
  actorName: string;
}): Promise<{ electionCreated: boolean; requestCount: number }> {
  const manager = params.members.find(
    (m) => m.status === 'active' && m.role === 'manager'
  );
  if (!manager || !manager.uid) {
    throw new Error('বর্তমান ম্যানেজার খুঁজে পাওয়া যায়নি।');
  }
  const cleanName = params.actorName.trim().slice(0, 100) || 'সদস্য';

  const reqRef = doc(
    db,
    'messes',
    params.messId,
    'inactiveRequests',
    params.actorUid
  );
  try {
    await runWriteWithRecovery(
      setDoc(reqRef, {
        uid: params.actorUid,
        memberName: cleanName,
        managerUid: manager.uid,
        createdAt: serverTimestamp(),
      }),
      async () => {
        const snap = await getDocFromServer(reqRef);
        return snap.exists();
      }
    );
  } catch (error) {
    if (error instanceof PollWriteTimeoutError) throw error;
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${params.messId}/inactiveRequests/${params.actorUid}`
    );
  }

  const eligible = getEligibleVoters(params.members);
  const activeNonMgrUids = new Set(
    eligible.filter((m) => m.uid && m.uid !== manager.uid).map((m) => m.uid as string)
  );
  const currentReqUids = new Set(
    params.existingRequests
      .filter((r) => r.managerUid === manager.uid && activeNonMgrUids.has(r.uid))
      .map((r) => r.uid)
  );
  currentReqUids.add(params.actorUid);

  const openInactiveElectionExists = params.existingPolls.some(
    (p) =>
      p.type === 'election' &&
      p.inactiveTriggered &&
      p.status === 'open' &&
      p.deadlineAtMs > Date.now()
  );

  if (
    !openInactiveElectionExists &&
    currentReqUids.size >= POLL_CONSTRAINTS.INACTIVE_ELECTION_MIN_REQUESTS &&
    eligible.length >= 2
  ) {
    const deadlineAtMs = Date.now() + 48 * 3600_000;
    await createPoll({
      messId: params.messId,
      messName: params.messName,
      type: 'election',
      templateKey: 'next_manager',
      question: 'ম্যানেজার ৩০ দিন নিষ্ক্রিয় — নতুন মেস ম্যানেজার নির্বাচন',
      options: eligible.map((m) => ({
        label: m.name,
        memberId: m.uid as string,
      })),
      multi: false,
      secret: true,
      resultVisibility: 'live',
      allowVoteChange: true,
      publishNow: true,
      deadlineAtMs,
      quorum: Math.ceil(eligible.length / 2),
      effectiveFrom: null,
      inactiveTriggered: true,
      actorUid: params.actorUid,
      actorName: cleanName,
      isManager: false,
      members: params.members,
    });
    return { electionCreated: true, requestCount: currentReqUids.size };
  }

  return { electionCreated: false, requestCount: currentReqUids.size };
}

/* ============================================================================
 * Manager Handover & Atomic Role Swap
 * ========================================================================== */

async function commitAtomicManagerSwap(params: {
  messId: string;
  messName: string;
  members: ReadonlyArray<MessMember>;
  type: HandoverType;
  pollId: string | null;
  fromUid: string;
  fromName: string;
  toUid: string;
  toName: string;
  effectiveFrom: string | null;
  reasonType: RoleHistoryReason;
  createdBy: string;
  actorUid: string;
  actorName: string;
  actorWasManager: boolean;
  existingCreatedAt?: Timestamp | null;
  existingRespondedAt?: Timestamp | null;
}): Promise<void> {
  const batch = writeBatch(db);
  const handoverRef = doc(db, 'messes', params.messId, 'handovers', 'active');

  batch.set(handoverRef, {
    messId: params.messId,
    type: params.type,
    pollId: params.pollId,
    fromUid: params.fromUid,
    fromName: params.fromName,
    toUid: params.toUid,
    toName: params.toName,
    effectiveFrom: params.effectiveFrom,
    status: 'completed',
    createdBy: params.createdBy,
    createdAt: params.existingCreatedAt ?? serverTimestamp(),
    respondedAt: params.existingRespondedAt ?? serverTimestamp(),
    completedAt: serverTimestamp(),
    declinedReason: null,
  });

  batch.update(doc(db, 'messes', params.messId, 'members', params.toUid), {
    role: 'manager',
    isHelper: false,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'messes', params.messId, 'members', params.fromUid), {
    role: 'member',
    isHelper: false,
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'users', params.toUid, 'memberships', params.messId), {
    role: 'manager',
  });
  batch.update(doc(db, 'users', params.fromUid, 'memberships', params.messId), {
    role: 'member',
  });

  const historyRef = doc(collection(db, 'messes', params.messId, 'roleHistory'));
  batch.set(historyRef, {
    messId: params.messId,
    fromUid: params.fromUid,
    fromName: params.fromName,
    toUid: params.toUid,
    toName: params.toName,
    reasonType: params.reasonType,
    pollId: params.pollId,
    effectiveFrom: params.effectiveFrom,
    changedBy: params.actorUid,
    changedAt: serverTimestamp(),
  });

  const auditRef = doc(collection(db, 'messes', params.messId, 'auditLog'));
  batch.set(
    auditRef,
    buildAuditLogDocData({
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: params.actorWasManager ? 'manager' : 'member',
      type: 'member',
      memberId: params.toUid,
      text: `ম্যানেজার দায়িত্ব হস্তান্তর: ${params.fromName} → ${params.toName}`,
      before: params.fromName,
      after: params.toName,
    })
  );

  try {
    await runWriteWithRecovery(
      batch.commit(),
      async () => {
        const snap = await getDocFromServer(handoverRef);
        return (
          snap.exists() &&
          snap.data()?.status === 'completed' &&
          snap.data()?.toUid === params.toUid
        );
      }
    );
  } catch (error) {
    if (error instanceof PollWriteTimeoutError) throw error;
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `messes/${params.messId}/handovers/active`
    );
  }

  void syncActivePeriodRole({
    userId: params.toUid,
    messId: params.messId,
    role: 'manager',
  });
  void syncActivePeriodRole({
    userId: params.fromUid,
    messId: params.messId,
    role: 'member',
  });

  void notifyManagerChanged({
    messId: params.messId,
    messName: params.messName,
    newManagerUid: params.toUid,
    newManagerName: params.toName,
    actorUid: params.actorUid,
    members: params.members,
  });

  void sendPollSystemMessageToChat({
    messId: params.messId,
    senderId: params.actorUid,
    senderName: params.actorName,
    text: `ম্যানেজার পরিবর্তন: ${params.fromName}-এর কাছ থেকে ${params.toName} মেস ম্যানেজারের দায়িত্ব গ্রহণ করেছেন।`,
  });
}

export async function createDirectTransferOffer(params: {
  messId: string;
  messName: string;
  fromMember: MessMember;
  toMember: MessMember;
  effectiveFrom: string | null;
  type?: 'direct' | 'election_runnerup';
  pollId?: string | null;
}): Promise<void> {
  if (!params.fromMember.uid || !params.toMember.uid || params.toMember.isOffline) {
    throw new Error('কেবল সক্রিয় অ্যাপ সদস্যকে ম্যানেজার করা যাবে।');
  }
  if (params.toMember.status !== 'active' || params.toMember.uid === params.fromMember.uid) {
    throw new Error('অন্য একজন সক্রিয় সদস্য নির্বাচন করুন।');
  }
  const cleanEffective =
    params.effectiveFrom &&
    isValidYMD(params.effectiveFrom) &&
    params.effectiveFrom > getTodayDhakaYMD()
      ? params.effectiveFrom
      : null;

  const handoverType: HandoverType = params.type ?? 'direct';
  const ref = doc(db, 'messes', params.messId, 'handovers', 'active');
  try {
    await runWriteWithRecovery(
      setDoc(ref, {
        messId: params.messId,
        type: handoverType,
        pollId: params.pollId ?? null,
        fromUid: params.fromMember.uid,
        fromName: params.fromMember.name,
        toUid: params.toMember.uid,
        toName: params.toMember.name,
        effectiveFrom: cleanEffective,
        status: 'pending',
        createdBy: params.fromMember.uid,
        createdAt: serverTimestamp(),
        respondedAt: null,
        completedAt: null,
        declinedReason: null,
      }),
      async () => {
        const snap = await getDocFromServer(ref);
        return (
          snap.exists() &&
          snap.data()?.status === 'pending' &&
          snap.data()?.toUid === params.toMember.uid
        );
      }
    );
  } catch (error) {
    if (error instanceof PollWriteTimeoutError) throw error;
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `messes/${params.messId}/handovers/active`
    );
  }

  void appendAuditLog(params.messId, {
    actorUid: params.fromMember.uid,
    actorName: params.fromMember.name,
    actorRole: 'manager',
    type: 'member',
    memberId: params.toMember.uid,
    text:
      handoverType === 'election_runnerup'
        ? `নির্বাচনের দ্বিতীয় সর্বাধিক ভোটপ্রাপ্ত ${params.toMember.name}-কে ম্যানেজার হওয়ার আমন্ত্রণ দিয়েছেন`
        : `${params.toMember.name}-কে ম্যানেজার দায়িত্ব হস্তান্তরের অনুরোধ পাঠিয়েছেন`,
    before: params.fromMember.name,
    after: params.toMember.name,
  });

  void notifyHandoverOffer({
    messId: params.messId,
    messName: params.messName,
    toUid: params.toMember.uid,
    actorUid: params.fromMember.uid,
    kind: handoverType === 'election_runnerup' ? 'runnerup' : 'direct',
    effectiveFrom: cleanEffective,
  });
}

export async function respondToElectionWin(params: {
  mess: MessWithRole;
  poll: Poll;
  members: ReadonlyArray<MessMember>;
  accept: boolean;
  declinedReason?: string;
  actorUid: string;
  actorName: string;
}): Promise<'completed' | 'scheduled' | 'declined'> {
  const manager = params.members.find(
    (m) => m.status === 'active' && m.role === 'manager' && m.uid
  );
  if (!manager || !manager.uid) {
    throw new Error('বর্তমান ম্যানেজার খুঁজে পাওয়া যায়নি।');
  }
  const todayYMD = getTodayDhakaYMD();

  const handoverRef = doc(db, 'messes', params.mess.id, 'handovers', 'active');

  if (!params.accept) {
    const cleanReason = (params.declinedReason ?? '').trim().slice(0, 200) || null;
    try {
      await runWriteWithRecovery(
        setDoc(handoverRef, {
          messId: params.mess.id,
          type: 'election',
          pollId: params.poll.id,
          fromUid: manager.uid,
          fromName: manager.name,
          toUid: params.actorUid,
          toName: params.actorName,
          effectiveFrom: params.poll.effectiveFrom,
          status: 'declined',
          createdBy: params.actorUid,
          createdAt: serverTimestamp(),
          respondedAt: serverTimestamp(),
          completedAt: null,
          declinedReason: cleanReason,
        }),
        async () => {
          const snap = await getDocFromServer(handoverRef);
          return (
            snap.exists() &&
            snap.data()?.status === 'declined' &&
            snap.data()?.pollId === params.poll.id
          );
        }
      );
    } catch (error) {
      if (error instanceof PollWriteTimeoutError) throw error;
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `messes/${params.mess.id}/handovers/active`
      );
    }

    void notifyHandoverDeclined({
      messId: params.mess.id,
      messName: params.mess.name,
      managerUid: manager.uid,
      declinerUid: params.actorUid,
      declinerName: params.actorName,
    });
    return 'declined';
  }

  const reasonType: RoleHistoryReason = params.poll.inactiveTriggered
    ? 'inactivity_election'
    : 'election';

  if (params.poll.effectiveFrom && params.poll.effectiveFrom > todayYMD) {
    try {
      await runWriteWithRecovery(
        setDoc(handoverRef, {
          messId: params.mess.id,
          type: 'election',
          pollId: params.poll.id,
          fromUid: manager.uid,
          fromName: manager.name,
          toUid: params.actorUid,
          toName: params.actorName,
          effectiveFrom: params.poll.effectiveFrom,
          status: 'scheduled',
          createdBy: params.actorUid,
          createdAt: serverTimestamp(),
          respondedAt: serverTimestamp(),
          completedAt: null,
          declinedReason: null,
        }),
        async () => {
          const snap = await getDocFromServer(handoverRef);
          return (
            snap.exists() &&
            snap.data()?.status === 'scheduled' &&
            snap.data()?.pollId === params.poll.id
          );
        }
      );
    } catch (error) {
      if (error instanceof PollWriteTimeoutError) throw error;
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `messes/${params.mess.id}/handovers/active`
      );
    }
    return 'scheduled';
  }

  await commitAtomicManagerSwap({
    messId: params.mess.id,
    messName: params.mess.name,
    members: params.members,
    type: 'election',
    pollId: params.poll.id,
    fromUid: manager.uid,
    fromName: manager.name,
    toUid: params.actorUid,
    toName: params.actorName,
    effectiveFrom: params.poll.effectiveFrom,
    reasonType,
    createdBy: params.actorUid,
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorWasManager: manager.uid === params.actorUid,
  });

  return 'completed';
}

export async function respondToPendingHandover(params: {
  mess: MessWithRole;
  handover: HandoverRecord;
  members: ReadonlyArray<MessMember>;
  accept: boolean;
  declinedReason?: string;
  actorUid: string;
  actorName: string;
}): Promise<'completed' | 'scheduled' | 'declined'> {
  if (params.handover.toUid !== params.actorUid) {
    throw new Error('এই অনুরোধটি আপনার জন্য নয়।');
  }
  const todayYMD = getTodayDhakaYMD();

  const handoverRef = doc(db, 'messes', params.mess.id, 'handovers', 'active');

  if (!params.accept) {
    const cleanReason = (params.declinedReason ?? '').trim().slice(0, 200) || null;
    try {
      await runWriteWithRecovery(
        updateDoc(handoverRef, {
          status: 'declined',
          respondedAt: serverTimestamp(),
          declinedReason: cleanReason,
        }),
        async () => {
          const snap = await getDocFromServer(handoverRef);
          return snap.exists() && snap.data()?.status === 'declined';
        }
      );
    } catch (error) {
      if (error instanceof PollWriteTimeoutError) throw error;
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `messes/${params.mess.id}/handovers/active`
      );
    }
    void notifyHandoverDeclined({
      messId: params.mess.id,
      messName: params.mess.name,
      managerUid: params.handover.fromUid,
      declinerUid: params.actorUid,
      declinerName: params.actorName,
    });
    return 'declined';
  }

  if (params.handover.effectiveFrom && params.handover.effectiveFrom > todayYMD) {
    try {
      await runWriteWithRecovery(
        updateDoc(handoverRef, {
          status: 'scheduled',
          respondedAt: serverTimestamp(),
        }),
        async () => {
          const snap = await getDocFromServer(handoverRef);
          return snap.exists() && snap.data()?.status === 'scheduled';
        }
      );
    } catch (error) {
      if (error instanceof PollWriteTimeoutError) throw error;
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `messes/${params.mess.id}/handovers/active`
      );
    }
    return 'scheduled';
  }

  await commitAtomicManagerSwap({
    messId: params.mess.id,
    messName: params.mess.name,
    members: params.members,
    type: params.handover.type,
    pollId: params.handover.pollId,
    fromUid: params.handover.fromUid,
    fromName: params.handover.fromName,
    toUid: params.handover.toUid,
    toName: params.handover.toName,
    effectiveFrom: params.handover.effectiveFrom,
    reasonType: params.handover.type === 'direct' ? 'direct' : 'election',
    createdBy: params.handover.createdBy,
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorWasManager: false,
    existingCreatedAt: params.handover.createdAt,
    existingRespondedAt: params.handover.respondedAt,
  });

  return 'completed';
}

export async function finalizeScheduledHandover(params: {
  mess: MessWithRole;
  handover: HandoverRecord;
  members: ReadonlyArray<MessMember>;
  actorUid: string;
  actorName: string;
}): Promise<boolean> {
  if (params.handover.status !== 'scheduled') return false;
  const todayYMD = getTodayDhakaYMD();
  if (params.handover.effectiveFrom && todayYMD < params.handover.effectiveFrom) {
    return false;
  }

  const targetActive = params.members.some(
    (m) => m.uid === params.handover.toUid && m.status === 'active' && !m.isOffline
  );
  if (!targetActive) {
    return false;
  }

  await commitAtomicManagerSwap({
    messId: params.mess.id,
    messName: params.mess.name,
    members: params.members,
    type: params.handover.type,
    pollId: params.handover.pollId,
    fromUid: params.handover.fromUid,
    fromName: params.handover.fromName,
    toUid: params.handover.toUid,
    toName: params.handover.toName,
    effectiveFrom: params.handover.effectiveFrom,
    reasonType: params.handover.type === 'direct' ? 'direct' : 'election',
    createdBy: params.handover.createdBy,
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorWasManager: params.handover.fromUid === params.actorUid,
    existingCreatedAt: params.handover.createdAt,
    existingRespondedAt: params.handover.respondedAt,
  });

  return true;
}

export async function cancelHandoverOffer(params: {
  messId: string;
  actorUid: string;
}): Promise<void> {
  const handoverRef = doc(db, 'messes', params.messId, 'handovers', 'active');
  try {
    await runWriteWithRecovery(
      updateDoc(handoverRef, {
        status: 'cancelled',
        respondedAt: serverTimestamp(),
      }),
      async () => {
        const snap = await getDocFromServer(handoverRef);
        return snap.exists() && snap.data()?.status === 'cancelled';
      }
    );
  } catch (error) {
    if (error instanceof PollWriteTimeoutError) throw error;
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/handovers/active`
    );
  }
}
