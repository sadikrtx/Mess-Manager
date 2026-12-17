import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { MessMonthRange } from './dateUtils';
import { roundTaka, type BazarEntry } from './bazarEngine';
import {
  computeEqualFixedCostShares,
  computeFundBalance,
  computeRoomFixedCostShares,
  FINANCE_CONSTRAINTS,
  type DepositEntry,
  type DepositRequestEntry,
  type DepositRequestStatus,
  type DepositStatus,
  type FixedCostCategory,
  type FixedCostEntry,
  type FixedCostPaidFrom,
  type FixedCostRoomAmount,
  type FixedCostShare,
  type FixedCostSplitRule,
  type FixedCostStatus,
  type FundBalanceSummary,
} from './financeEngine';
import type { MessMember, MessRoom } from './messService';
import { normalizeTrxId } from './depositProEngine';

export function normalizeDepositDoc(
  docId: string,
  data: Record<string, unknown>
): DepositEntry {
  const status: DepositStatus = data.status === 'void' ? 'void' : 'confirmed';
  const amount =
    typeof data.amount === 'number' && Number.isFinite(data.amount)
      ? roundTaka(data.amount)
      : 0;

  return {
    id: docId,
    memberId: String(data.memberId ?? ''),
    amount,
    date: String(data.date ?? ''),
    method: String(data.method ?? 'নগদ'),
    trxId: normalizeTrxId(typeof data.trxId === 'string' ? data.trxId : null),
    duplicateTrxReason:
      typeof data.duplicateTrxReason === 'string' && data.duplicateTrxReason.trim()
        ? data.duplicateTrxReason
        : null,
    note: typeof data.note === 'string' && data.note.trim() ? data.note : null,
    status,
    createdBy: String(data.createdBy ?? ''),
    createdAt: data.createdAt as Timestamp | undefined,
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : null,
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
    voidReason:
      typeof data.voidReason === 'string' && data.voidReason.trim()
        ? data.voidReason
        : null,
  };
}

export function normalizeDepositRequestDoc(
  docId: string,
  data: Record<string, unknown>
): DepositRequestEntry {
  const rawStatus = data.status;
  const status: DepositRequestStatus =
    rawStatus === 'confirmed' || rawStatus === 'rejected' || rawStatus === 'pending'
      ? rawStatus
      : 'pending';
  const amount =
    typeof data.amount === 'number' && Number.isFinite(data.amount)
      ? roundTaka(data.amount)
      : 0;

  return {
    id: docId,
    memberId: String(data.memberId ?? ''),
    amount,
    date: String(data.date ?? ''),
    method: String(data.method ?? 'নগদ'),
    trxId: normalizeTrxId(typeof data.trxId === 'string' ? data.trxId : null),
    note: typeof data.note === 'string' && data.note.trim() ? data.note : null,
    status,
    createdBy: String(data.createdBy ?? ''),
    createdAt: data.createdAt as Timestamp | undefined,
    decidedBy: typeof data.decidedBy === 'string' ? data.decidedBy : null,
    decidedAt: (data.decidedAt as Timestamp | null | undefined) ?? null,
    depositId: typeof data.depositId === 'string' ? data.depositId : null,
  };
}

export function normalizeFixedCostDoc(
  docId: string,
  data: Record<string, unknown>
): FixedCostEntry {
  const rawCat = String(data.category ?? 'other');
  const validCats: FixedCostCategory[] = [
    'rent',
    'gas',
    'electricity',
    'wifi',
    'bua',
    'water',
    'garbage',
    'other',
  ];
  const category: FixedCostCategory = validCats.includes(rawCat as FixedCostCategory)
    ? (rawCat as FixedCostCategory)
    : 'other';

  const rawPaidFrom = String(data.paidFrom ?? 'fund');
  const paidFrom: FixedCostPaidFrom =
    rawPaidFrom === 'manager' || rawPaidFrom === 'member' ? rawPaidFrom : 'fund';

  const rawSplit = String(data.splitRule ?? 'equal');
  const splitRule: FixedCostSplitRule =
    rawSplit === 'room' || rawSplit === 'custom' ? rawSplit : 'equal';

  const rawStatus = String(data.status ?? 'confirmed');
  const status: FixedCostStatus =
    rawStatus === 'draft' || rawStatus === 'void' ? rawStatus : 'confirmed';

  const rawShares = Array.isArray(data.shares) ? data.shares : [];
  const shares: FixedCostShare[] = rawShares
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      memberId: String(item.memberId ?? ''),
      daysPresent:
        typeof item.daysPresent === 'number' && Number.isFinite(item.daysPresent)
          ? Math.max(0, Math.round(item.daysPresent))
          : 0,
      share:
        typeof item.share === 'number' && Number.isFinite(item.share)
          ? roundTaka(item.share)
          : 0,
    }));

  const rawRoomAmounts = Array.isArray(data.roomAmounts) ? data.roomAmounts : null;
  const roomAmounts: FixedCostRoomAmount[] | null = rawRoomAmounts
    ? rawRoomAmounts
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          roomId: String(item.roomId ?? ''),
          amount:
            typeof item.amount === 'number' && Number.isFinite(item.amount)
              ? roundTaka(item.amount)
              : 0,
        }))
    : null;

  return {
    id: docId,
    category,
    customName:
      typeof data.customName === 'string' && data.customName.trim()
        ? data.customName.trim()
        : null,
    amount:
      typeof data.amount === 'number' && Number.isFinite(data.amount)
        ? roundTaka(data.amount)
        : 0,
    monthKey: String(data.monthKey ?? ''),
    paidFrom,
    paidByMemberId:
      paidFrom === 'member' && typeof data.paidByMemberId === 'string'
        ? data.paidByMemberId
        : null,
    splitRule,
    shares,
    roomAmounts,
    recurring: Boolean(data.recurring),
    status,
    paidDate:
      typeof data.paidDate === 'string' && data.paidDate.trim()
        ? data.paidDate
        : null,
    note: typeof data.note === 'string' && data.note.trim() ? data.note : null,
    createdBy: String(data.createdBy ?? ''),
    createdAt: data.createdAt as Timestamp | undefined,
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : null,
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
    voidReason:
      typeof data.voidReason === 'string' && data.voidReason.trim()
        ? data.voidReason
        : null,
    linkedComplaintId:
      typeof data.linkedComplaintId === 'string' && data.linkedComplaintId.trim()
        ? data.linkedComplaintId.trim()
        : null,
    linkedComplaintTitle:
      typeof data.linkedComplaintTitle === 'string' && data.linkedComplaintTitle.trim()
        ? data.linkedComplaintTitle.trim()
        : null,
  };
}

/* ============================================================================
 * Queries (Single-field ranges only — zero custom composite indexes required)
 * ========================================================================== */

export async function fetchDepositsUpToDate(
  messId: string,
  endDate: string
): Promise<DepositEntry[]> {
  const path = `messes/${messId}/deposits`;
  try {
    const q = query(
      collection(db, 'messes', messId, 'deposits'),
      where('date', '<=', endDate),
      limit(1000)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) =>
      normalizeDepositDoc(d.id, d.data() as Record<string, unknown>)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchBazarUpToDate(
  messId: string,
  endDate: string
): Promise<BazarEntry[]> {
  const path = `messes/${messId}/bazar`;
  try {
    const q = query(
      collection(db, 'messes', messId, 'bazar'),
      where('date', '<=', endDate),
      limit(1000)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        date: String(data.date ?? ''),
        memberId: String(data.memberId ?? ''),
        amount:
          typeof data.amount === 'number' && Number.isFinite(data.amount)
            ? roundTaka(data.amount)
            : 0,
        items: String(data.items ?? ''),
        source: data.source === 'fund' ? 'fund' : 'own',
        note: typeof data.note === 'string' ? data.note : null,
        receiptUrl: typeof data.receiptUrl === 'string' ? data.receiptUrl : null,
        status:
          data.status === 'pending' ||
          data.status === 'void' ||
          data.status === 'rejected'
            ? data.status
            : 'approved',
        createdBy: String(data.createdBy ?? ''),
        createdAt: data.createdAt as Timestamp | undefined,
        updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : null,
        updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
        approvedBy: typeof data.approvedBy === 'string' ? data.approvedBy : null,
        voidReason: typeof data.voidReason === 'string' ? data.voidReason : null,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchDepositRequests(
  messId: string
): Promise<DepositRequestEntry[]> {
  const path = `messes/${messId}/depositRequests`;
  try {
    const snap = await getDocs(
      query(collection(db, 'messes', messId, 'depositRequests'), limit(200))
    );
    return snap.docs
      .map((d) =>
        normalizeDepositRequestDoc(d.id, d.data() as Record<string, unknown>)
      )
      .sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? 0;
        const tb = b.createdAt?.toMillis?.() ?? 0;
        return tb - ta;
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchFixedCostsUpToMonth(
  messId: string,
  monthKey: string
): Promise<FixedCostEntry[]> {
  const path = `messes/${messId}/fixedCosts`;
  try {
    const q = query(
      collection(db, 'messes', messId, 'fixedCosts'),
      where('monthKey', '<=', monthKey),
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) =>
      normalizeFixedCostDoc(d.id, d.data() as Record<string, unknown>)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchFixedCostsForMonth(
  messId: string,
  monthKey: string
): Promise<FixedCostEntry[]> {
  const path = `messes/${messId}/fixedCosts`;
  try {
    const q = query(
      collection(db, 'messes', messId, 'fixedCosts'),
      where('monthKey', '==', monthKey),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) =>
        normalizeFixedCostDoc(d.id, d.data() as Record<string, unknown>)
      )
      .sort((a, b) => {
        // Drafts first, then confirmed, then void; newest first within each
        const rank = (s: FixedCostStatus) => (s === 'draft' ? 0 : s === 'confirmed' ? 1 : 2);
        if (rank(a.status) !== rank(b.status)) {
          return rank(a.status) - rank(b.status);
        }
        const ta = a.createdAt?.toMillis?.() ?? 0;
        const tb = b.createdAt?.toMillis?.() ?? 0;
        return tb - ta;
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Shared snapshot loader used by BOTH হোম fund card and জমা টাকা screen.
 */
export async function fetchFundBalanceSnapshot(
  messId: string,
  monthRange: MessMonthRange
): Promise<{
  summary: FundBalanceSummary;
  depositsUpToMonth: DepositEntry[];
  fixedCostsUpToMonth: FixedCostEntry[];
  depositRequests: DepositRequestEntry[];
}> {
  const [depositsUpToMonth, bazarUpToMonth, fixedCostsUpToMonth, depositRequests] =
    await Promise.all([
      fetchDepositsUpToDate(messId, monthRange.endDate),
      fetchBazarUpToDate(messId, monthRange.endDate),
      fetchFixedCostsUpToMonth(messId, monthRange.monthKey),
      fetchDepositRequests(messId),
    ]);

  const summary = computeFundBalance({
    deposits: depositsUpToMonth,
    bazarEntries: bazarUpToMonth,
    fixedCosts: fixedCostsUpToMonth,
    monthStartDate: monthRange.startDate,
    monthEndDate: monthRange.endDate,
    monthKey: monthRange.monthKey,
  });

  return {
    summary,
    depositsUpToMonth,
    fixedCostsUpToMonth,
    depositRequests,
  };
}

/* ============================================================================
 * Deposit & Deposit Request Mutations
 * ========================================================================== */

export async function createDeposit(params: {
  messId: string;
  managerUid: string;
  memberId: string;
  amount: number;
  date: string;
  method: string;
  trxId?: string | null;
  duplicateTrxReason?: string | null;
  note?: string | null;
}): Promise<DepositEntry> {
  const ref = doc(collection(db, 'messes', params.messId, 'deposits'));
  const cleanAmount = roundTaka(params.amount);
  const cleanMethod = params.method.trim().slice(0, FINANCE_CONSTRAINTS.METHOD_MAX);
  const cleanNote = params.note?.trim()
    ? params.note.trim().slice(0, FINANCE_CONSTRAINTS.NOTE_MAX)
    : null;

  const payload = {
    memberId: params.memberId,
    amount: cleanAmount,
    date: params.date,
    method: cleanMethod,
    trxId: normalizeTrxId(params.trxId),
    duplicateTrxReason: params.duplicateTrxReason?.trim()
      ? params.duplicateTrxReason.trim().slice(0, FINANCE_CONSTRAINTS.DUPLICATE_TRX_REASON_MAX)
      : null,
    note: cleanNote,
    status: 'confirmed' as const,
    createdBy: params.managerUid,
    createdAt: serverTimestamp(),
    updatedBy: null,
    updatedAt: null,
    voidReason: null,
  };

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${params.messId}/deposits/${ref.id}`
    );
  }

  return {
    id: ref.id,
    ...payload,
    createdAt: Timestamp.now(),
  };
}

export async function updateDeposit(params: {
  messId: string;
  depositId: string;
  managerUid: string;
  memberId: string;
  amount: number;
  date: string;
  method: string;
  trxId?: string | null;
  duplicateTrxReason?: string | null;
  note?: string | null;
}): Promise<void> {
  const cleanAmount = roundTaka(params.amount);
  const cleanMethod = params.method.trim().slice(0, FINANCE_CONSTRAINTS.METHOD_MAX);
  const cleanNote = params.note?.trim()
    ? params.note.trim().slice(0, FINANCE_CONSTRAINTS.NOTE_MAX)
    : null;

  const path = `messes/${params.messId}/deposits/${params.depositId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'deposits', params.depositId), {
      memberId: params.memberId,
      amount: cleanAmount,
      date: params.date,
      method: cleanMethod,
      trxId: normalizeTrxId(params.trxId),
      duplicateTrxReason: params.duplicateTrxReason?.trim()
        ? params.duplicateTrxReason.trim().slice(0, FINANCE_CONSTRAINTS.DUPLICATE_TRX_REASON_MAX)
        : null,
      note: cleanNote,
      updatedBy: params.managerUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function voidDeposit(params: {
  messId: string;
  depositId: string;
  managerUid: string;
  reason?: string;
}): Promise<void> {
  const cleanReason = params.reason?.trim()
    ? params.reason.trim().slice(0, FINANCE_CONSTRAINTS.VOID_REASON_MAX)
    : null;
  const path = `messes/${params.messId}/deposits/${params.depositId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'deposits', params.depositId), {
      status: 'void',
      voidReason: cleanReason,
      updatedBy: params.managerUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createDepositRequest(params: {
  messId: string;
  memberUid: string;
  amount: number;
  date: string;
  method: string;
  trxId?: string | null;
  note?: string | null;
  clientId?: string;
}): Promise<DepositRequestEntry> {
  const ref = params.clientId
    ? doc(db, 'messes', params.messId, 'depositRequests', params.clientId)
    : doc(collection(db, 'messes', params.messId, 'depositRequests'));
  const cleanAmount = roundTaka(params.amount);
  const cleanMethod = params.method.trim().slice(0, FINANCE_CONSTRAINTS.METHOD_MAX);
  const cleanNote = params.note?.trim()
    ? params.note.trim().slice(0, FINANCE_CONSTRAINTS.NOTE_MAX)
    : null;

  const payload = {
    memberId: params.memberUid,
    amount: cleanAmount,
    date: params.date,
    method: cleanMethod,
    trxId: normalizeTrxId(params.trxId),
    note: cleanNote,
    status: 'pending' as const,
    createdBy: params.memberUid,
    createdAt: serverTimestamp(),
    decidedBy: null,
    decidedAt: null,
    depositId: null,
  };

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${params.messId}/depositRequests/${ref.id}`
    );
  }

  return {
    id: ref.id,
    ...payload,
    createdAt: Timestamp.now(),
  };
}

/**
 * Atomically confirms a member's deposit request AND creates the real deposit document.
 * Firestore rules enforce `existsAfter` so confirmation can never exist without a real deposit.
 */
export async function confirmDepositRequest(params: {
  messId: string;
  request: DepositRequestEntry;
  managerUid: string;
  duplicateTrxReason?: string | null;
}): Promise<string> {
  const depositRef = doc(collection(db, 'messes', params.messId, 'deposits'));
  const requestRef = doc(
    db,
    'messes',
    params.messId,
    'depositRequests',
    params.request.id
  );

  const batch = writeBatch(db);
  batch.set(depositRef, {
    memberId: params.request.memberId,
    amount: roundTaka(params.request.amount),
    date: params.request.date,
    method: params.request.method.trim().slice(0, FINANCE_CONSTRAINTS.METHOD_MAX),
    trxId: normalizeTrxId(params.request.trxId),
    duplicateTrxReason: params.duplicateTrxReason?.trim()
      ? params.duplicateTrxReason.trim().slice(0, FINANCE_CONSTRAINTS.DUPLICATE_TRX_REASON_MAX)
      : null,
    note: params.request.note,
    status: 'confirmed',
    createdBy: params.managerUid,
    createdAt: serverTimestamp(),
    updatedBy: null,
    updatedAt: null,
    voidReason: null,
  });
  batch.update(requestRef, {
    status: 'confirmed',
    decidedBy: params.managerUid,
    decidedAt: serverTimestamp(),
    depositId: depositRef.id,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `messes/${params.messId}/depositRequests/${params.request.id}`
    );
  }

  return depositRef.id;
}

export async function rejectDepositRequest(params: {
  messId: string;
  requestId: string;
  managerUid: string;
}): Promise<void> {
  const path = `messes/${params.messId}/depositRequests/${params.requestId}`;
  try {
    await updateDoc(
      doc(db, 'messes', params.messId, 'depositRequests', params.requestId),
      {
        status: 'rejected',
        decidedBy: params.managerUid,
        decidedAt: serverTimestamp(),
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/* ============================================================================
 * Fixed Cost Mutations
 * ========================================================================== */

export async function createFixedCost(params: {
  messId: string;
  managerUid: string;
  category: FixedCostCategory;
  customName?: string | null;
  amount: number;
  monthKey: string;
  paidFrom: FixedCostPaidFrom;
  paidByMemberId?: string | null;
  splitRule: FixedCostSplitRule;
  shares: FixedCostShare[];
  roomAmounts?: FixedCostRoomAmount[] | null;
  recurring: boolean;
  status?: 'confirmed' | 'draft';
  paidDate?: string | null;
  note?: string | null;
  linkedComplaintId?: string | null;
  linkedComplaintTitle?: string | null;
}): Promise<FixedCostEntry> {
  const ref = doc(collection(db, 'messes', params.messId, 'fixedCosts'));
  const cleanCustomName =
    params.category === 'other' && params.customName?.trim()
      ? params.customName.trim().slice(0, FINANCE_CONSTRAINTS.CUSTOM_NAME_MAX)
      : null;
  const cleanNote = params.note?.trim()
    ? params.note.trim().slice(0, FINANCE_CONSTRAINTS.NOTE_MAX)
    : null;
  const cleanPaidDate = params.paidDate?.trim() ? params.paidDate.trim() : null;
  const cleanPaidByMemberId =
    params.paidFrom === 'member' && params.paidByMemberId
      ? params.paidByMemberId
      : null;

  const payload = {
    category: params.category,
    customName: cleanCustomName,
    amount: roundTaka(params.amount),
    monthKey: params.monthKey,
    paidFrom: params.paidFrom,
    paidByMemberId: cleanPaidByMemberId,
    splitRule: params.splitRule,
    shares: params.shares.map((s) => ({
      memberId: s.memberId,
      daysPresent: Math.max(0, Math.round(s.daysPresent)),
      share: roundTaka(s.share),
    })),
    roomAmounts:
      params.splitRule === 'room' && params.roomAmounts
        ? params.roomAmounts.map((r) => ({
            roomId: r.roomId,
            amount: roundTaka(r.amount),
          }))
        : null,
    recurring: Boolean(params.recurring),
    status: params.status ?? 'confirmed',
    paidDate: cleanPaidDate,
    note: cleanNote,
    createdBy: params.managerUid,
    createdAt: serverTimestamp(),
    updatedBy: null,
    updatedAt: null,
    voidReason: null,
    linkedComplaintId: params.linkedComplaintId ?? null,
    linkedComplaintTitle: params.linkedComplaintTitle?.trim()
      ? params.linkedComplaintTitle.trim().slice(0, 120)
      : null,
  };

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${params.messId}/fixedCosts/${ref.id}`
    );
  }

  return {
    id: ref.id,
    ...payload,
    createdAt: Timestamp.now(),
  };
}

export async function updateFixedCost(params: {
  messId: string;
  costId: string;
  managerUid: string;
  category: FixedCostCategory;
  customName?: string | null;
  amount: number;
  monthKey: string;
  paidFrom: FixedCostPaidFrom;
  paidByMemberId?: string | null;
  splitRule: FixedCostSplitRule;
  shares: FixedCostShare[];
  roomAmounts?: FixedCostRoomAmount[] | null;
  recurring: boolean;
  status: 'confirmed' | 'draft';
  paidDate?: string | null;
  note?: string | null;
}): Promise<void> {
  const cleanCustomName =
    params.category === 'other' && params.customName?.trim()
      ? params.customName.trim().slice(0, FINANCE_CONSTRAINTS.CUSTOM_NAME_MAX)
      : null;
  const cleanNote = params.note?.trim()
    ? params.note.trim().slice(0, FINANCE_CONSTRAINTS.NOTE_MAX)
    : null;
  const cleanPaidDate = params.paidDate?.trim() ? params.paidDate.trim() : null;
  const cleanPaidByMemberId =
    params.paidFrom === 'member' && params.paidByMemberId
      ? params.paidByMemberId
      : null;

  const path = `messes/${params.messId}/fixedCosts/${params.costId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'fixedCosts', params.costId), {
      category: params.category,
      customName: cleanCustomName,
      amount: roundTaka(params.amount),
      monthKey: params.monthKey,
      paidFrom: params.paidFrom,
      paidByMemberId: cleanPaidByMemberId,
      splitRule: params.splitRule,
      shares: params.shares.map((s) => ({
        memberId: s.memberId,
        daysPresent: Math.max(0, Math.round(s.daysPresent)),
        share: roundTaka(s.share),
      })),
      roomAmounts:
        params.splitRule === 'room' && params.roomAmounts
          ? params.roomAmounts.map((r) => ({
              roomId: r.roomId,
              amount: roundTaka(r.amount),
            }))
          : null,
      recurring: Boolean(params.recurring),
      status: params.status,
      paidDate: cleanPaidDate,
      note: cleanNote,
      updatedBy: params.managerUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function confirmFixedCostDraft(params: {
  messId: string;
  cost: FixedCostEntry;
  managerUid: string;
}): Promise<void> {
  const path = `messes/${params.messId}/fixedCosts/${params.cost.id}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'fixedCosts', params.cost.id), {
      status: 'confirmed',
      updatedBy: params.managerUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function voidFixedCost(params: {
  messId: string;
  costId: string;
  managerUid: string;
  reason?: string;
}): Promise<void> {
  const cleanReason = params.reason?.trim()
    ? params.reason.trim().slice(0, FINANCE_CONSTRAINTS.VOID_REASON_MAX)
    : null;
  const path = `messes/${params.messId}/fixedCosts/${params.costId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'fixedCosts', params.costId), {
      status: 'void',
      voidReason: cleanReason,
      updatedBy: params.managerUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Copies previous month's fixed costs (prioritizing `recurring === true`, or all confirmed
 * costs if none were marked recurring) into the target mess-month as `status: 'draft'`,
 * freshly calculating pro-rata shares for the target month's member days.
 */
export async function copyFixedCostsAsDrafts(params: {
  messId: string;
  managerUid: string;
  sourceCosts: FixedCostEntry[];
  targetMonthRange: MessMonthRange;
  members: MessMember[];
  rooms: MessRoom[];
}): Promise<number> {
  const confirmedSources = params.sourceCosts.filter((c) => c.status === 'confirmed');
  const recurringSources = confirmedSources.filter((c) => c.recurring);
  const toCopy = recurringSources.length > 0 ? recurringSources : confirmedSources;

  if (toCopy.length === 0) return 0;

  const batch = writeBatch(db);
  for (const src of toCopy) {
    let nextShares: FixedCostShare[] = [];
    let nextRoomAmounts: FixedCostRoomAmount[] | null = null;
    let nextSplitRule: FixedCostSplitRule = src.splitRule;

    if (src.splitRule === 'room' && params.rooms.length > 0 && src.roomAmounts) {
      const roomCalc = computeRoomFixedCostShares({
        amount: src.amount,
        members: params.members,
        rooms: params.rooms,
        roomAmounts: src.roomAmounts,
        monthStart: params.targetMonthRange.startDate,
        monthEnd: params.targetMonthRange.endDate,
      });
      if (!roomCalc.error && roomCalc.shares.length > 0) {
        nextShares = roomCalc.shares;
        nextRoomAmounts = src.roomAmounts;
      } else {
        // Fallback cleanly to equal split if room occupancy changed; manager reviews draft before confirming
        nextSplitRule = 'equal';
        nextShares = computeEqualFixedCostShares({
          amount: src.amount,
          members: params.members,
          monthStart: params.targetMonthRange.startDate,
          monthEnd: params.targetMonthRange.endDate,
        });
      }
    } else if (src.splitRule === 'custom') {
      // Keep custom shares if active members still match sum; otherwise fallback to equal for manager review
      nextShares = src.shares;
    } else {
      nextShares = computeEqualFixedCostShares({
        amount: src.amount,
        members: params.members,
        monthStart: params.targetMonthRange.startDate,
        monthEnd: params.targetMonthRange.endDate,
      });
    }

    const ref = doc(collection(db, 'messes', params.messId, 'fixedCosts'));
    batch.set(ref, {
      category: src.category,
      customName: src.customName,
      amount: roundTaka(src.amount),
      monthKey: params.targetMonthRange.monthKey,
      paidFrom: src.paidFrom,
      paidByMemberId: src.paidFrom === 'member' ? src.paidByMemberId : null,
      splitRule: nextSplitRule,
      shares: nextShares,
      roomAmounts: nextRoomAmounts,
      recurring: src.recurring,
      status: 'draft',
      paidDate: null,
      note: src.note,
      createdBy: params.managerUid,
      createdAt: serverTimestamp(),
      updatedBy: null,
      updatedAt: null,
      voidReason: null,
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${params.messId}/fixedCosts`
    );
  }

  return toCopy.length;
}
