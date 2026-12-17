import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { getTodayDhakaYMD, isValidYMD } from './dateUtils';
import { queueAuditLogInBatch } from './auditService';
import { dispatchNotifications } from './notificationService';
import type { MessMember } from './messService';
import {
  canReverseAdvanceEntry,
  computeAdvanceTotalsFromEntries,
  getReversalSignedDelta,
  type AdvanceEntry,
  type AdvanceEntryType,
  type AdvanceMethod,
  type AdvanceStatus,
  type AdvanceSummary,
} from './advanceEngine';

export const ADVANCE_CONSTRAINTS = {
  AMOUNT_MIN: 1,
  AMOUNT_MAX: 10_000_000,
  TRX_MAX: 40,
  NOTE_MAX: 300,
  REASON_MIN: 2,
  REASON_MAX: 300,
} as const;

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return 0;
}

function normalizeMethod(raw: unknown): AdvanceMethod {
  if (
    raw === 'bkash' ||
    raw === 'nagad' ||
    raw === 'rocket' ||
    raw === 'bank' ||
    raw === 'other'
  ) {
    return raw;
  }
  return 'cash';
}

function normalizeStatus(raw: unknown): AdvanceStatus {
  if (raw === 'partial_refund' || raw === 'refunded') return raw;
  return 'held';
}

function normalizeEntryType(raw: unknown): AdvanceEntryType {
  if (raw === 'refund' || raw === 'reversal' || raw === 'exit_refund') {
    return raw;
  }
  return 'deposit';
}

export function normalizeAdvanceSummaryDoc(
  id: string,
  messId: string,
  data: Record<string, unknown>
): AdvanceSummary | null {
  if (typeof data.memberId !== 'string' || !data.memberId) return null;
  return {
    id,
    messId,
    memberId: data.memberId,
    memberUid: typeof data.memberUid === 'string' && data.memberUid ? data.memberUid : null,
    memberName: String(data.memberName ?? ''),
    totalHeld: typeof data.totalHeld === 'number' ? data.totalHeld : 0,
    originalAmount: typeof data.originalAmount === 'number' ? data.originalAmount : 0,
    refundedTotal: typeof data.refundedTotal === 'number' ? data.refundedTotal : 0,
    reversedTotal: typeof data.reversedTotal === 'number' ? data.reversedTotal : 0,
    status: normalizeStatus(data.status),
    method: normalizeMethod(data.method),
    trxId: typeof data.trxId === 'string' && data.trxId ? data.trxId : null,
    date: isValidYMD(data.date as string) ? (data.date as string) : getTodayDhakaYMD(),
    note: typeof data.note === 'string' && data.note ? data.note : null,
    createdBy: String(data.createdBy ?? ''),
    createdAt: (data.createdAt as Timestamp | null | undefined) ?? null,
    updatedBy: String(data.updatedBy ?? ''),
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
  };
}

export function normalizeAdvanceEntryDoc(
  id: string,
  messId: string,
  data: Record<string, unknown>
): AdvanceEntry | null {
  if (typeof data.memberId !== 'string' || !data.memberId) return null;
  return {
    id,
    messId,
    memberId: data.memberId,
    memberUid: typeof data.memberUid === 'string' && data.memberUid ? data.memberUid : null,
    type: normalizeEntryType(data.type),
    amount: typeof data.amount === 'number' ? data.amount : 0,
    signedDelta: typeof data.signedDelta === 'number' ? data.signedDelta : 0,
    date: isValidYMD(data.date as string) ? (data.date as string) : getTodayDhakaYMD(),
    method: normalizeMethod(data.method),
    trxId: typeof data.trxId === 'string' && data.trxId ? data.trxId : null,
    note: typeof data.note === 'string' && data.note ? data.note : null,
    reason: typeof data.reason === 'string' && data.reason ? data.reason : null,
    reversesEntryId:
      typeof data.reversesEntryId === 'string' && data.reversesEntryId
        ? data.reversesEntryId
        : null,
    settlementId:
      typeof data.settlementId === 'string' && data.settlementId
        ? data.settlementId
        : null,
    createdBy: String(data.createdBy ?? ''),
    createdByName: String(data.createdByName ?? ''),
    createdAt: (data.createdAt as Timestamp | null | undefined) ?? null,
    createdAtMs: tsToMs(data.createdAt),
  };
}

function getMemberLookupIds(member: Pick<MessMember, 'id' | 'uid' | 'previousMemberId'>): string[] {
  const ids = new Set<string>([member.id]);
  if (member.uid) ids.add(member.uid);
  if (member.previousMemberId) ids.add(member.previousMemberId);
  return Array.from(ids);
}

/**
 * Rule-safe live subscription to a member's Advance summary + append-only ledger.
 * Only subscribes when viewer is active Manager or the member themselves.
 */
export function subscribeMemberAdvanceLedger(params: {
  messId: string;
  member: Pick<MessMember, 'id' | 'uid' | 'previousMemberId'>;
  isManager: boolean;
  viewerUid: string;
  onData: (state: {
    summary: AdvanceSummary | null;
    entries: AdvanceEntry[];
    ready: boolean;
  }) => void;
}): Unsubscribe {
  const { messId, member, isManager, viewerUid, onData } = params;
  const isSelf = Boolean(member.uid && member.uid === viewerUid);
  if (!isManager && !isSelf) {
    onData({ summary: null, entries: [], ready: true });
    return () => {};
  }

  let summariesMap = new Map<string, AdvanceSummary>();
  let entriesByQuery = new Map<string, AdvanceEntry[]>();
  let summaryReady = false;
  let entriesReady = false;

  const emit = () => {
    if (!summaryReady || !entriesReady) return;
    const allEntries: AdvanceEntry[] = [];
    const seen = new Set<string>();
    for (const list of entriesByQuery.values()) {
      for (const item of list) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          allEntries.push(item);
        }
      }
    }
    allEntries.sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      return b.createdAtMs - a.createdAtMs;
    });

    const summary =
      summariesMap.get(member.id) ??
      (member.previousMemberId ? summariesMap.get(member.previousMemberId) : undefined) ??
      Array.from(summariesMap.values())[0] ??
      null;

    onData({ summary, entries: allEntries, ready: true });
  };

  const unsubs: Unsubscribe[] = [];
  const memberIds = getMemberLookupIds(member);

  if (isManager) {
    const qSum = query(
      collection(db, 'messes', messId, 'advances'),
      where('memberId', 'in', memberIds.slice(0, 10)),
      limit(10)
    );
    unsubs.push(
      onSnapshot(
        qSum,
        (snap) => {
          summariesMap = new Map();
          for (const d of snap.docs) {
            const norm = normalizeAdvanceSummaryDoc(d.id, messId, d.data());
            if (norm) summariesMap.set(d.id, norm);
          }
          summaryReady = true;
          emit();
        },
        () => {
          summaryReady = true;
          emit();
        }
      )
    );

    const qEnt = query(
      collection(db, 'messes', messId, 'advanceEntries'),
      where('memberId', 'in', memberIds.slice(0, 10)),
      limit(300)
    );
    unsubs.push(
      onSnapshot(
        qEnt,
        (snap) => {
          const list: AdvanceEntry[] = [];
          for (const d of snap.docs) {
            const norm = normalizeAdvanceEntryDoc(d.id, messId, d.data());
            if (norm) list.push(norm);
          }
          entriesByQuery.set('mgr', list);
          entriesReady = true;
          emit();
        },
        () => {
          entriesReady = true;
          emit();
        }
      )
    );
  } else {
    // Self read: rule-compliant queries by memberUid (and previousMemberId if claimed offline)
    let pendingSums = member.previousMemberId ? 2 : 1;
    let pendingEnts = member.previousMemberId ? 2 : 1;
    const sumBuckets = new Map<string, AdvanceSummary[]>();

    const rebuildSum = () => {
      summariesMap = new Map();
      for (const list of sumBuckets.values()) {
        for (const s of list) summariesMap.set(s.id, s);
      }
      if (pendingSums <= 0) summaryReady = true;
      emit();
    };

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'messes', messId, 'advances'),
          where('memberUid', '==', viewerUid),
          limit(5)
        ),
        (snap) => {
          const list: AdvanceSummary[] = [];
          for (const d of snap.docs) {
            const norm = normalizeAdvanceSummaryDoc(d.id, messId, d.data());
            if (norm) list.push(norm);
          }
          sumBuckets.set('uid', list);
          pendingSums = Math.max(0, pendingSums - 1);
          rebuildSum();
        },
        () => {
          pendingSums = Math.max(0, pendingSums - 1);
          rebuildSum();
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'messes', messId, 'advanceEntries'),
          where('memberUid', '==', viewerUid),
          limit(300)
        ),
        (snap) => {
          const list: AdvanceEntry[] = [];
          for (const d of snap.docs) {
            const norm = normalizeAdvanceEntryDoc(d.id, messId, d.data());
            if (norm) list.push(norm);
          }
          entriesByQuery.set('uid', list);
          pendingEnts = Math.max(0, pendingEnts - 1);
          if (pendingEnts <= 0) entriesReady = true;
          emit();
        },
        () => {
          pendingEnts = Math.max(0, pendingEnts - 1);
          if (pendingEnts <= 0) entriesReady = true;
          emit();
        }
      )
    );

    if (member.previousMemberId) {
      const prevId = member.previousMemberId;
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'messes', messId, 'advances'),
            where('memberId', '==', prevId),
            limit(5)
          ),
          (snap) => {
            const list: AdvanceSummary[] = [];
            for (const d of snap.docs) {
              const norm = normalizeAdvanceSummaryDoc(d.id, messId, d.data());
              if (norm) list.push(norm);
            }
            sumBuckets.set('prev', list);
            pendingSums = Math.max(0, pendingSums - 1);
            rebuildSum();
          },
          () => {
            pendingSums = Math.max(0, pendingSums - 1);
            rebuildSum();
          }
        )
      );

      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'messes', messId, 'advanceEntries'),
            where('memberId', '==', prevId),
            limit(300)
          ),
          (snap) => {
            const list: AdvanceEntry[] = [];
            for (const d of snap.docs) {
              const norm = normalizeAdvanceEntryDoc(d.id, messId, d.data());
              if (norm) list.push(norm);
            }
            entriesByQuery.set('prev', list);
            pendingEnts = Math.max(0, pendingEnts - 1);
            if (pendingEnts <= 0) entriesReady = true;
            emit();
          },
          () => {
            pendingEnts = Math.max(0, pendingEnts - 1);
            if (pendingEnts <= 0) entriesReady = true;
            emit();
          }
        )
      );
    }
  }

  return () => {
    for (const u of unsubs) u();
  };
}

/**
 * Manager-only live subscription across ALL members' advances in the mess.
 */
export function subscribeMessAdvances(
  messId: string,
  enabled: boolean,
  onData: (items: AdvanceSummary[]) => void
): Unsubscribe {
  if (!enabled) {
    onData([]);
    return () => {};
  }
  return onSnapshot(
    query(collection(db, 'messes', messId, 'advances'), limit(300)),
    (snap) => {
      const list: AdvanceSummary[] = [];
      for (const d of snap.docs) {
        const norm = normalizeAdvanceSummaryDoc(d.id, messId, d.data());
        if (norm) list.push(norm);
      }
      list.sort((a, b) => b.totalHeld - a.totalHeld || a.memberName.localeCompare(b.memberName));
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

/**
 * Fetches a single member's advance summary + ledger once (for Exit Settlement calculation).
 */
export async function fetchMemberAdvanceSnapshot(
  messId: string,
  member: Pick<MessMember, 'id' | 'uid' | 'previousMemberId'>
): Promise<{ summary: AdvanceSummary | null; entries: AdvanceEntry[] }> {
  const memberIds = getMemberLookupIds(member).slice(0, 10);
  try {
    const [sumSnap, entSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'messes', messId, 'advances'),
          where('memberId', 'in', memberIds),
          limit(10)
        )
      ),
      getDocs(
        query(
          collection(db, 'messes', messId, 'advanceEntries'),
          where('memberId', 'in', memberIds),
          limit(300)
        )
      ),
    ]);
    const summaries: AdvanceSummary[] = [];
    for (const d of sumSnap.docs) {
      const norm = normalizeAdvanceSummaryDoc(d.id, messId, d.data());
      if (norm) summaries.push(norm);
    }
    const entries: AdvanceEntry[] = [];
    for (const d of entSnap.docs) {
      const norm = normalizeAdvanceEntryDoc(d.id, messId, d.data());
      if (norm) entries.push(norm);
    }
    entries.sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      return b.createdAtMs - a.createdAtMs;
    });
    const summary =
      summaries.find((s) => s.id === member.id) ?? summaries[0] ?? null;
    return { summary, entries };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `messes/${messId}/advances`);
  }
}

function sanitizeTrxId(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim().slice(0, ADVANCE_CONSTRAINTS.TRX_MAX);
  return trimmed.length > 0 ? trimmed : null;
}

function sanitizeNote(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim().slice(0, ADVANCE_CONSTRAINTS.NOTE_MAX);
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Resolves the canonical target memberId stored on an existing AdvanceSummary (if offline-migrated).
 */
export function resolveSummaryTargetId(
  existingSummary: AdvanceSummary | null,
  member: Pick<MessMember, 'id'>
): string {
  return existingSummary?.id || member.id;
}

/**
 * Records a new Advance/Security Deposit (initial or top-up).
 * Appends an immutable entry to `advanceEntries` and updates `advances/{targetId}`.
 */
export async function addAdvanceDeposit(params: {
  messId: string;
  member: MessMember;
  existingSummary: AdvanceSummary | null;
  existingEntries: AdvanceEntry[];
  amount: number;
  date: string;
  method: AdvanceMethod;
  trxId?: string | null;
  note?: string | null;
  managerUid: string;
  managerName: string;
}): Promise<void> {
  const amount = Math.round(params.amount);
  if (!Number.isFinite(amount) || amount < ADVANCE_CONSTRAINTS.AMOUNT_MIN || amount > ADVANCE_CONSTRAINTS.AMOUNT_MAX) {
    throw new Error('অগ্রিম জামানতের পরিমাণ সঠিক নয়।');
  }
  const cleanDate = isValidYMD(params.date) ? params.date : getTodayDhakaYMD();
  const cleanTrxId = sanitizeTrxId(params.trxId);
  const cleanNote = sanitizeNote(params.note);
  const targetMemberId = resolveSummaryTargetId(params.existingSummary, params.member);
  const memberUid = params.member.uid ?? null;

  const entryRef = doc(collection(db, 'messes', params.messId, 'advanceEntries'));
  const syntheticEntry: AdvanceEntry = {
    id: entryRef.id,
    messId: params.messId,
    memberId: targetMemberId,
    memberUid,
    type: 'deposit',
    amount,
    signedDelta: amount,
    date: cleanDate,
    method: params.method,
    trxId: cleanTrxId,
    note: cleanNote,
    reason: null,
    reversesEntryId: null,
    settlementId: null,
    createdBy: params.managerUid,
    createdByName: params.managerName,
    createdAtMs: Date.now(),
  };

  const nextTotals = computeAdvanceTotalsFromEntries([
    ...params.existingEntries,
    syntheticEntry,
  ]);

  const batch = writeBatch(db);
  batch.set(entryRef, {
    messId: params.messId,
    memberId: targetMemberId,
    memberUid,
    type: 'deposit',
    amount,
    signedDelta: amount,
    date: cleanDate,
    method: params.method,
    trxId: cleanTrxId,
    note: cleanNote,
    reason: null,
    reversesEntryId: null,
    settlementId: null,
    createdBy: params.managerUid,
    createdByName: params.managerName.slice(0, 100),
    createdAt: serverTimestamp(),
  });

  const sumRef = doc(db, 'messes', params.messId, 'advances', targetMemberId);
  if (!params.existingSummary) {
    batch.set(sumRef, {
      messId: params.messId,
      memberId: targetMemberId,
      memberUid,
      memberName: params.member.name.slice(0, 100),
      totalHeld: nextTotals.totalHeld,
      originalAmount: nextTotals.originalAmount,
      refundedTotal: nextTotals.refundedTotal,
      reversedTotal: nextTotals.reversedTotal,
      status: nextTotals.status,
      method: params.method,
      trxId: cleanTrxId,
      date: cleanDate,
      note: cleanNote,
      createdBy: params.managerUid,
      createdAt: serverTimestamp(),
      updatedBy: params.managerUid,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(sumRef, {
      memberUid,
      memberName: params.member.name.slice(0, 100),
      totalHeld: nextTotals.totalHeld,
      originalAmount: nextTotals.originalAmount,
      refundedTotal: nextTotals.refundedTotal,
      reversedTotal: nextTotals.reversedTotal,
      status: nextTotals.status,
      method: params.method,
      trxId: cleanTrxId,
      date: cleanDate,
      note: cleanNote,
      updatedBy: params.managerUid,
      updatedAt: serverTimestamp(),
    });
  }

  queueAuditLogInBatch(batch, params.messId, {
    actorUid: params.managerUid,
    actorName: params.managerName,
    actorRole: 'manager',
    type: 'member',
    memberId: params.member.id,
    text: `${params.member.name}-এর অগ্রিম জামানত ৳${amount} যোগ করা হয়েছে (হিসাবের বাইরে)।`,
    before: params.existingSummary ? `৳${params.existingSummary.totalHeld}` : null,
    after: `৳${nextTotals.totalHeld}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `messes/${params.messId}/advances/${targetMemberId}`
    );
  }

  if (memberUid && memberUid !== params.managerUid) {
    void dispatchNotifications([
      {
        userId: memberUid,
        messId: params.messId,
        type: 'member',
        category: 'deposit',
        titleKey: 'advance_recorded',
        title: 'অগ্রিম জামানত যুক্ত হয়েছে',
        body: `আপনার অগ্রিম জামানত ৳${amount} লিপিবদ্ধ হয়েছে (মোট জমা: ৳${nextTotals.totalHeld})।`,
        link: {
          tab: 'more',
          route: `/app/members/${params.member.id}?mess=${params.messId}`,
          messId: params.messId,
        },
        actorId: params.managerUid,
      },
    ]);
  }
}

/**
 * Records a partial or full manual refund against a member's held Advance.
 * Appends an immutable `'refund'` entry to `advanceEntries` and updates summary.
 */
export async function recordAdvanceRefund(params: {
  messId: string;
  member: MessMember;
  existingSummary: AdvanceSummary;
  existingEntries: AdvanceEntry[];
  amount: number;
  date: string;
  method: AdvanceMethod;
  trxId?: string | null;
  note?: string | null;
  managerUid: string;
  managerName: string;
}): Promise<void> {
  const amount = Math.round(params.amount);
  const currentHeld = params.existingSummary.totalHeld;
  if (!Number.isFinite(amount) || amount < 1 || amount > currentHeld) {
    throw new Error(`ফেরতের পরিমাণ ১ থেকে ৳${currentHeld} টাকার মধ্যে হতে হবে।`);
  }
  const cleanDate = isValidYMD(params.date) ? params.date : getTodayDhakaYMD();
  const cleanTrxId = sanitizeTrxId(params.trxId);
  const cleanNote = sanitizeNote(params.note);
  const targetMemberId = params.existingSummary.memberId;
  const memberUid = params.member.uid ?? null;

  const entryRef = doc(collection(db, 'messes', params.messId, 'advanceEntries'));
  const syntheticEntry: AdvanceEntry = {
    id: entryRef.id,
    messId: params.messId,
    memberId: targetMemberId,
    memberUid,
    type: 'refund',
    amount,
    signedDelta: -amount,
    date: cleanDate,
    method: params.method,
    trxId: cleanTrxId,
    note: cleanNote,
    reason: null,
    reversesEntryId: null,
    settlementId: null,
    createdBy: params.managerUid,
    createdByName: params.managerName,
    createdAtMs: Date.now(),
  };

  const nextTotals = computeAdvanceTotalsFromEntries([
    ...params.existingEntries,
    syntheticEntry,
  ]);

  const batch = writeBatch(db);
  batch.set(entryRef, {
    messId: params.messId,
    memberId: targetMemberId,
    memberUid,
    type: 'refund',
    amount,
    signedDelta: -amount,
    date: cleanDate,
    method: params.method,
    trxId: cleanTrxId,
    note: cleanNote,
    reason: null,
    reversesEntryId: null,
    settlementId: null,
    createdBy: params.managerUid,
    createdByName: params.managerName.slice(0, 100),
    createdAt: serverTimestamp(),
  });

  batch.update(doc(db, 'messes', params.messId, 'advances', params.existingSummary.id), {
    memberUid,
    memberName: params.member.name.slice(0, 100),
    totalHeld: nextTotals.totalHeld,
    originalAmount: nextTotals.originalAmount,
    refundedTotal: nextTotals.refundedTotal,
    reversedTotal: nextTotals.reversedTotal,
    status: nextTotals.status,
    updatedBy: params.managerUid,
    updatedAt: serverTimestamp(),
  });

  queueAuditLogInBatch(batch, params.messId, {
    actorUid: params.managerUid,
    actorName: params.managerName,
    actorRole: 'manager',
    type: 'member',
    memberId: params.member.id,
    text: `${params.member.name}-এর অগ্রিম জামানত থেকে ৳${amount} ফেরত দেওয়া হয়েছে।`,
    before: `৳${currentHeld}`,
    after: `৳${nextTotals.totalHeld}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/advances/${params.existingSummary.id}`
    );
  }

  if (memberUid && memberUid !== params.managerUid) {
    void dispatchNotifications([
      {
        userId: memberUid,
        messId: params.messId,
        type: 'member',
        category: 'deposit',
        titleKey: 'advance_refunded',
        title: 'অগ্রিম জামানত ফেরত দেওয়া হয়েছে',
        body: `আপনার অগ্রিম জামানত থেকে ৳${amount} ফেরত দেওয়া হয়েছে (অবশিষ্ট: ৳${nextTotals.totalHeld})।`,
        link: {
          tab: 'more',
          route: `/app/members/${params.member.id}?mess=${params.messId}`,
          messId: params.messId,
        },
        actorId: params.managerUid,
      },
    ]);
  }
}

/**
 * Append-only reversal of a past deposit or refund entry with mandatory written reason.
 * Never edits or deletes the historical entry.
 */
export async function reverseAdvanceEntry(params: {
  messId: string;
  member: MessMember;
  existingSummary: AdvanceSummary;
  existingEntries: AdvanceEntry[];
  targetEntry: AdvanceEntry;
  reason: string;
  managerUid: string;
  managerName: string;
}): Promise<void> {
  const cleanReason = params.reason.trim().slice(0, ADVANCE_CONSTRAINTS.REASON_MAX);
  if (cleanReason.length < ADVANCE_CONSTRAINTS.REASON_MIN) {
    throw new Error('রিভার্সাল করার কারণ লিখুন।');
  }
  const currentTotals = computeAdvanceTotalsFromEntries(params.existingEntries);
  const check = canReverseAdvanceEntry(
    params.targetEntry,
    currentTotals.totalHeld,
    currentTotals.reversedEntryIds
  );
  if (!check.ok) {
    throw new Error(check.reasonBn || 'এই এন্ট্রিটি রিভার্স করা যাবে না।');
  }

  const delta = getReversalSignedDelta(params.targetEntry);
  const today = getTodayDhakaYMD();
  const targetMemberId = params.existingSummary.memberId;
  const memberUid = params.member.uid ?? null;

  const entryRef = doc(collection(db, 'messes', params.messId, 'advanceEntries'));
  const syntheticEntry: AdvanceEntry = {
    id: entryRef.id,
    messId: params.messId,
    memberId: targetMemberId,
    memberUid,
    type: 'reversal',
    amount: params.targetEntry.amount,
    signedDelta: delta,
    date: today,
    method: params.targetEntry.method,
    trxId: null,
    note: null,
    reason: cleanReason,
    reversesEntryId: params.targetEntry.id,
    settlementId: null,
    createdBy: params.managerUid,
    createdByName: params.managerName,
    createdAtMs: Date.now(),
  };

  const nextTotals = computeAdvanceTotalsFromEntries([
    ...params.existingEntries,
    syntheticEntry,
  ]);

  const batch = writeBatch(db);
  batch.set(entryRef, {
    messId: params.messId,
    memberId: targetMemberId,
    memberUid,
    type: 'reversal',
    amount: params.targetEntry.amount,
    signedDelta: delta,
    date: today,
    method: params.targetEntry.method,
    trxId: null,
    note: null,
    reason: cleanReason,
    reversesEntryId: params.targetEntry.id,
    settlementId: null,
    createdBy: params.managerUid,
    createdByName: params.managerName.slice(0, 100),
    createdAt: serverTimestamp(),
  });

  batch.update(doc(db, 'messes', params.messId, 'advances', params.existingSummary.id), {
    memberUid,
    memberName: params.member.name.slice(0, 100),
    totalHeld: nextTotals.totalHeld,
    originalAmount: nextTotals.originalAmount,
    refundedTotal: nextTotals.refundedTotal,
    reversedTotal: nextTotals.reversedTotal,
    status: nextTotals.status,
    updatedBy: params.managerUid,
    updatedAt: serverTimestamp(),
  });

  queueAuditLogInBatch(batch, params.messId, {
    actorUid: params.managerUid,
    actorName: params.managerName,
    actorRole: 'manager',
    type: 'member',
    memberId: params.member.id,
    text: `${params.member.name}-এর অগ্রিম এন্ট্রি রিভার্স করা হয়েছে (৳${params.targetEntry.amount}) — ${cleanReason}`,
    before: `৳${currentTotals.totalHeld}`,
    after: `৳${nextTotals.totalHeld}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/advances/${params.existingSummary.id}`
    );
  }
}
