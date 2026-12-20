import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import { appendAuditLog } from './auditService';
import { roundTaka } from './bazarEngine';
import type {
  FixedCostPaidFrom,
  FixedCostRoomAmount,
  FixedCostShare,
  FixedCostSplitRule,
} from './financeEngine';
import {
  buildCookSalaryFixedCostNote,
  cookAttendanceDocId,
  COOK_PAYMENT_METHOD_LABELS,
  type CookAttendanceRecord,
  type CookAttendanceStatus,
  type CookDeductionRule,
  type CookPaymentKind,
  type CookPaymentMethod,
  type CookPaymentRecord,
  type CookPrivateContact,
  type CookProfile,
  type CookStatus,
} from './cookEngine';

function tsToMs(ts: unknown): number {
  if (ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return 0;
}

function mapCookDoc(
  docId: string,
  messId: string,
  raw: Record<string, unknown>
): CookProfile {
  const ruleRaw = String(raw.deductionRule ?? 'per_day_30');
  const deductionRule: CookDeductionRule =
    ruleRaw === 'none' || ruleRaw === 'per_day_month' || ruleRaw === 'fixed_per_day'
      ? ruleRaw
      : 'per_day_30';
  const status: CookStatus = raw.status === 'replaced' ? 'replaced' : 'active';
  const createdAt = (raw.createdAt as Timestamp | null | undefined) ?? null;
  const updatedAt = (raw.updatedAt as Timestamp | null | undefined) ?? null;
  return {
    id: docId,
    messId: typeof raw.messId === 'string' && raw.messId ? raw.messId : messId,
    name: String(raw.name ?? ''),
    monthlySalary: roundTaka(Number(raw.monthlySalary ?? 0)),
    joinDate: String(raw.joinDate ?? ''),
    leftDate: typeof raw.leftDate === 'string' && raw.leftDate ? raw.leftDate : null,
    weeklyOffDay:
      typeof raw.weeklyOffDay === 'number' && raw.weeklyOffDay >= 0 && raw.weeklyOffDay <= 6
        ? Math.round(raw.weeklyOffDay)
        : 5,
    deductionRule,
    fixedDailyRate: Math.max(0, Number(raw.fixedDailyRate ?? 0)),
    status,
    note: String(raw.note ?? ''),
    createdBy: String(raw.createdBy ?? ''),
    createdAt,
    createdAtMs: tsToMs(createdAt),
    updatedBy: typeof raw.updatedBy === 'string' && raw.updatedBy ? raw.updatedBy : null,
    updatedAt,
    updatedAtMs: tsToMs(updatedAt),
  };
}

function mapAttendanceDoc(
  docId: string,
  messId: string,
  raw: Record<string, unknown>
): CookAttendanceRecord {
  const statusRaw = String(raw.status ?? 'present');
  const status: CookAttendanceStatus =
    statusRaw === 'absent' || statusRaw === 'off' ? statusRaw : 'present';
  return {
    id: docId,
    messId: typeof raw.messId === 'string' && raw.messId ? raw.messId : messId,
    cookId: String(raw.cookId ?? ''),
    date: String(raw.date ?? ''),
    monthKey: String(raw.monthKey ?? ''),
    status,
    note: String(raw.note ?? ''),
    updatedBy: String(raw.updatedBy ?? ''),
    updatedAt: (raw.updatedAt as Timestamp | null | undefined) ?? null,
  };
}

function mapPaymentDoc(
  docId: string,
  messId: string,
  raw: Record<string, unknown>
): CookPaymentRecord {
  const kind: CookPaymentKind = raw.kind === 'salary' ? 'salary' : 'advance';
  const methodRaw = String(raw.method ?? 'cash');
  const method: CookPaymentMethod =
    methodRaw === 'bkash' || methodRaw === 'nagad' || methodRaw === 'bank' || methodRaw === 'other'
      ? methodRaw
      : 'cash';
  const paidRaw = String(raw.paidFrom ?? 'fund');
  const paidFrom: FixedCostPaidFrom =
    paidRaw === 'manager' || paidRaw === 'member' ? paidRaw : 'fund';
  const createdAt = (raw.createdAt as Timestamp | null | undefined) ?? null;
  const updatedAt = (raw.updatedAt as Timestamp | null | undefined) ?? null;
  return {
    id: docId,
    messId: typeof raw.messId === 'string' && raw.messId ? raw.messId : messId,
    cookId: String(raw.cookId ?? ''),
    cookName: String(raw.cookName ?? ''),
    kind,
    date: String(raw.date ?? ''),
    monthKey: String(raw.monthKey ?? ''),
    amount: roundTaka(Number(raw.amount ?? 0)),
    method,
    paidFrom,
    paidByMemberId:
      paidFrom === 'member' && typeof raw.paidByMemberId === 'string' && raw.paidByMemberId
        ? raw.paidByMemberId
        : null,
    fixedCostId:
      typeof raw.fixedCostId === 'string' && raw.fixedCostId ? raw.fixedCostId : null,
    note: String(raw.note ?? ''),
    createdBy: String(raw.createdBy ?? ''),
    createdAt,
    createdAtMs: tsToMs(createdAt),
    updatedBy: typeof raw.updatedBy === 'string' && raw.updatedBy ? raw.updatedBy : null,
    updatedAt,
    updatedAtMs: tsToMs(updatedAt),
  };
}

export function subscribeCooks(
  messId: string,
  onData: (cooks: CookProfile[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messes', messId, 'cooks'),
    orderBy('joinDate', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        mapCookDoc(d.id, messId, d.data() as Record<string, unknown>)
      );
      list.sort((a, b) => {
        if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
        if (a.joinDate !== b.joinDate) return b.joinDate.localeCompare(a.joinDate);
        return b.createdAtMs - a.createdAtMs;
      });
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

/** Manager-only subscription — Firestore rules deny regular members. */
export function subscribeCookPrivateContacts(
  messId: string,
  onData: (contacts: Map<string, CookPrivateContact>) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'messes', messId, 'cookPrivate'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const map = new Map<string, CookPrivateContact>();
      for (const d of snap.docs) {
        const raw = d.data() as Record<string, unknown>;
        map.set(d.id, {
          cookId: d.id,
          messId: typeof raw.messId === 'string' ? raw.messId : messId,
          phone: String(raw.phone ?? ''),
          updatedBy: String(raw.updatedBy ?? ''),
          updatedAt: (raw.updatedAt as Timestamp | null | undefined) ?? null,
        });
      }
      onData(map);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeCookAttendance(
  messId: string,
  onData: (records: CookAttendanceRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messes', messId, 'cookAttendance'),
    orderBy('date', 'desc'),
    limit(500)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        mapAttendanceDoc(d.id, messId, d.data() as Record<string, unknown>)
      );
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeCookPayments(
  messId: string,
  onData: (payments: CookPaymentRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messes', messId, 'cookPayments'),
    orderBy('date', 'desc'),
    limit(300)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        mapPaymentDoc(d.id, messId, d.data() as Record<string, unknown>)
      );
      list.sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return b.createdAtMs - a.createdAtMs;
      });
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function saveCookProfile(params: {
  messId: string;
  cookId?: string | null;
  replaceOldCookId?: string | null;
  replaceLeftDate?: string | null;
  actorUid: string;
  actorName: string;
  monthKey: string;
  name: string;
  phone: string;
  monthlySalary: number;
  joinDate: string;
  weeklyOffDay: number;
  deductionRule: CookDeductionRule;
  fixedDailyRate: number;
  note: string;
}): Promise<string> {
  const safeName = params.name.trim().slice(0, 80);
  const safePhone = params.phone.trim().slice(0, 24);
  const safeNote = params.note.trim().slice(0, 200);
  const safeSalary = roundTaka(params.monthlySalary);
  const safeFixedRate =
    params.deductionRule === 'fixed_per_day'
      ? Math.max(0, Math.round(params.fixedDailyRate * 100) / 100)
      : 0;

  const isEdit = Boolean(params.cookId);
  const cookRef = isEdit
    ? doc(db, 'messes', params.messId, 'cooks', params.cookId!)
    : doc(collection(db, 'messes', params.messId, 'cooks'));
  const privateRef = doc(db, 'messes', params.messId, 'cookPrivate', cookRef.id);

  const batch = writeBatch(db);

  if (params.replaceOldCookId && !isEdit) {
    const oldRef = doc(db, 'messes', params.messId, 'cooks', params.replaceOldCookId);
    batch.update(oldRef, {
      status: 'replaced',
      leftDate: params.replaceLeftDate || params.joinDate,
      updatedBy: params.actorUid,
      updatedAt: serverTimestamp(),
    });
  }

  if (!isEdit) {
    batch.set(cookRef, {
      messId: params.messId,
      name: safeName,
      monthlySalary: safeSalary,
      joinDate: params.joinDate,
      leftDate: null,
      weeklyOffDay: params.weeklyOffDay,
      deductionRule: params.deductionRule,
      fixedDailyRate: safeFixedRate,
      status: 'active',
      note: safeNote,
      createdBy: params.actorUid,
      createdAt: serverTimestamp(),
      updatedBy: null,
      updatedAt: null,
    });
  } else {
    batch.update(cookRef, {
      name: safeName,
      monthlySalary: safeSalary,
      joinDate: params.joinDate,
      weeklyOffDay: params.weeklyOffDay,
      deductionRule: params.deductionRule,
      fixedDailyRate: safeFixedRate,
      note: safeNote,
      updatedBy: params.actorUid,
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(privateRef, {
    messId: params.messId,
    cookId: cookRef.id,
    phone: safePhone,
    updatedBy: params.actorUid,
    updatedAt: serverTimestamp(),
  });

  await batch.commit();

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: (params.actorName.trim() || 'ম্যানেজার').slice(0, 100),
    actorRole: 'manager',
    type: 'settings',
    monthKey: params.monthKey,
    text: params.replaceOldCookId
      ? `বুয়া পরিবর্তন করেছেন: ${safeName} (৳${safeSalary}/মাস)`
      : isEdit
        ? `বুয়ার প্রোফাইল আপডেট করেছেন: ${safeName} (৳${safeSalary}/মাস)`
        : `নতুন বুয়া যোগ করেছেন: ${safeName} (৳${safeSalary}/মাস)`,
  });

  return cookRef.id;
}

export async function markCookAttendance(params: {
  messId: string;
  cookId: string;
  date: string;
  monthKey: string;
  status: CookAttendanceStatus;
  note?: string;
  actorUid: string;
}): Promise<void> {
  const id = cookAttendanceDocId(params.date, params.cookId);
  const ref = doc(db, 'messes', params.messId, 'cookAttendance', id);
  await setDoc(ref, {
    messId: params.messId,
    cookId: params.cookId,
    date: params.date,
    monthKey: params.monthKey,
    status: params.status,
    note: (params.note ?? '').trim().slice(0, 120),
    updatedBy: params.actorUid,
    updatedAt: serverTimestamp(),
  });
}

export async function saveCookAdvancePayment(params: {
  messId: string;
  paymentId?: string | null;
  cookId: string;
  cookName: string;
  date: string;
  monthKey: string;
  amount: number;
  method: CookPaymentMethod;
  paidFrom: FixedCostPaidFrom;
  paidByMemberId: string | null;
  note: string;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const isEdit = Boolean(params.paymentId);
  const ref = isEdit
    ? doc(db, 'messes', params.messId, 'cookPayments', params.paymentId!)
    : doc(collection(db, 'messes', params.messId, 'cookPayments'));
  const safeAmount = roundTaka(params.amount);
  const safePaidBy =
    params.paidFrom === 'member' && params.paidByMemberId ? params.paidByMemberId : null;
  const safeNote = params.note.trim().slice(0, 200);

  if (!isEdit) {
    await setDoc(ref, {
      messId: params.messId,
      cookId: params.cookId,
      cookName: params.cookName.trim().slice(0, 80),
      kind: 'advance',
      date: params.date,
      monthKey: params.monthKey,
      amount: safeAmount,
      method: params.method,
      paidFrom: params.paidFrom,
      paidByMemberId: safePaidBy,
      fixedCostId: null,
      note: safeNote,
      createdBy: params.actorUid,
      createdAt: serverTimestamp(),
      updatedBy: null,
      updatedAt: null,
    });
  } else {
    const batch = writeBatch(db);
    batch.update(ref, {
      date: params.date,
      monthKey: params.monthKey,
      amount: safeAmount,
      method: params.method,
      paidFrom: params.paidFrom,
      paidByMemberId: safePaidBy,
      note: safeNote,
      updatedBy: params.actorUid,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: (params.actorName.trim() || 'ম্যানেজার').slice(0, 100),
    actorRole: 'manager',
    type: 'fixed',
    monthKey: params.monthKey,
    text: isEdit
      ? `বুয়ার অগ্রিম আপডেট করেছেন (${params.cookName})`
      : `বুয়াকে অগ্রিম দিয়েছেন (${params.cookName})`,
    after: `৳${safeAmount} (${COOK_PAYMENT_METHOD_LABELS[params.method].bn})`,
  });
}

/**
 * Atomically writes cookPayments/{id} + fixedCosts/{id} (category: 'bua')
 * so cook salary appears ONCE ONLY in হিসাব with zero double counting.
 */
export async function saveCookSalaryWithFixedCost(params: {
  messId: string;
  paymentId?: string | null;
  cookId: string;
  cookName: string;
  date: string;
  monthKey: string;
  amount: number;
  method: CookPaymentMethod;
  paidFrom: FixedCostPaidFrom;
  paidByMemberId: string | null;
  fixedCostSplitRule: FixedCostSplitRule;
  shares: FixedCostShare[];
  roomAmounts: FixedCostRoomAmount[] | null;
  note: string;
  actorUid: string;
  actorName: string;
  existingAmount?: number | null;
}): Promise<void> {
  const isEdit = Boolean(params.paymentId);
  const payRef = isEdit
    ? doc(db, 'messes', params.messId, 'cookPayments', params.paymentId!)
    : doc(collection(db, 'messes', params.messId, 'cookPayments'));
  const fixedRef = doc(db, 'messes', params.messId, 'fixedCosts', payRef.id);

  const safeAmount = roundTaka(params.amount);
  const safePaidBy =
    params.paidFrom === 'member' && params.paidByMemberId ? params.paidByMemberId : null;
  const safeNote = params.note.trim().slice(0, 200);
  const safeCookName = params.cookName.trim().slice(0, 80);

  const fixedNote = buildCookSalaryFixedCostNote({
    cookName: safeCookName,
    monthKey: params.monthKey,
    method: params.method,
    extraNote: safeNote,
  });

  const cleanShares = params.shares.map((s) => ({
    memberId: s.memberId,
    daysPresent: Math.max(0, Math.round(s.daysPresent)),
    share: roundTaka(s.share),
  }));
  const cleanRoomAmounts =
    params.fixedCostSplitRule === 'room' && params.roomAmounts
      ? params.roomAmounts.map((r) => ({
          roomId: r.roomId,
          amount: roundTaka(r.amount),
        }))
      : null;

  const batch = writeBatch(db);

  if (!isEdit) {
    batch.set(payRef, {
      messId: params.messId,
      cookId: params.cookId,
      cookName: safeCookName,
      kind: 'salary',
      date: params.date,
      monthKey: params.monthKey,
      amount: safeAmount,
      method: params.method,
      paidFrom: params.paidFrom,
      paidByMemberId: safePaidBy,
      fixedCostId: payRef.id,
      note: safeNote,
      createdBy: params.actorUid,
      createdAt: serverTimestamp(),
      updatedBy: null,
      updatedAt: null,
    });

    batch.set(fixedRef, {
      category: 'bua',
      customName: null,
      amount: safeAmount,
      monthKey: params.monthKey,
      paidFrom: params.paidFrom,
      paidByMemberId: safePaidBy,
      splitRule: params.fixedCostSplitRule,
      shares: cleanShares,
      roomAmounts: cleanRoomAmounts,
      recurring: false,
      status: 'confirmed',
      paidDate: params.date,
      note: fixedNote,
      createdBy: params.actorUid,
      createdAt: serverTimestamp(),
      updatedBy: null,
      updatedAt: null,
      voidReason: null,
      linkedComplaintId: null,
      linkedComplaintTitle: null,
    });
  } else {
    batch.update(payRef, {
      date: params.date,
      monthKey: params.monthKey,
      amount: safeAmount,
      method: params.method,
      paidFrom: params.paidFrom,
      paidByMemberId: safePaidBy,
      note: safeNote,
      updatedBy: params.actorUid,
      updatedAt: serverTimestamp(),
    });

    batch.update(fixedRef, {
      category: 'bua',
      customName: null,
      amount: safeAmount,
      monthKey: params.monthKey,
      paidFrom: params.paidFrom,
      paidByMemberId: safePaidBy,
      splitRule: params.fixedCostSplitRule,
      shares: cleanShares,
      roomAmounts: cleanRoomAmounts,
      status: 'confirmed',
      paidDate: params.date,
      note: fixedNote,
      updatedBy: params.actorUid,
      updatedAt: serverTimestamp(),
    });
  }

  await batch.commit();

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: (params.actorName.trim() || 'ম্যানেজার').slice(0, 100),
    actorRole: 'manager',
    type: 'fixed',
    monthKey: params.monthKey,
    text: isEdit
      ? `বুয়ার বেতন আপডেট করেছেন (${safeCookName})`
      : `বুয়ার বেতন পরিশোধ ও হিসাব ভাগ করেছেন (${safeCookName})`,
    before: params.existingAmount != null ? `৳${roundTaka(params.existingAmount)}` : null,
    after: `৳${safeAmount} (${COOK_PAYMENT_METHOD_LABELS[params.method].bn})`,
  });
}
