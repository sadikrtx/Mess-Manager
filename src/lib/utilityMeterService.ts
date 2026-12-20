import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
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
  buildUtilityFixedCostNote,
  formatUtilityNumber,
  getUtilityLabel,
  round2,
  type UtilityBillInputMode,
  type UtilityMeterReading,
  type UtilityMeterType,
  type UtilitySplitMode,
} from './utilityMeterEngine';

function tsToMs(ts: unknown): number {
  if (ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return 0;
}

function mapMeterDoc(
  docId: string,
  messId: string,
  raw: Record<string, unknown>
): UtilityMeterReading {
  const typeRaw = String(raw.type ?? 'electricity');
  const type: UtilityMeterType =
    typeRaw === 'gas' || typeRaw === 'water' ? typeRaw : 'electricity';
  const modeRaw = String(raw.inputMode ?? 'rate');
  const inputMode: UtilityBillInputMode = modeRaw === 'total' ? 'total' : 'rate';
  const splitRaw = String(raw.splitMode ?? 'equal');
  const splitMode: UtilitySplitMode =
    splitRaw === 'prorata' || splitRaw === 'room' || splitRaw === 'custom'
      ? splitRaw
      : 'equal';
  const paidRaw = String(raw.paidFrom ?? 'fund');
  const paidFrom: FixedCostPaidFrom =
    paidRaw === 'manager' || paidRaw === 'member' ? paidRaw : 'fund';

  const createdAt = (raw.createdAt as Timestamp | null | undefined) ?? null;
  const updatedAt = (raw.updatedAt as Timestamp | null | undefined) ?? null;

  return {
    id: docId,
    messId: typeof raw.messId === 'string' && raw.messId ? raw.messId : messId,
    type,
    date: String(raw.date ?? ''),
    monthKey: String(raw.monthKey ?? ''),
    previousReading: round2(Number(raw.previousReading ?? 0)),
    currentReading: round2(Number(raw.currentReading ?? 0)),
    unitsUsed: round2(Number(raw.unitsUsed ?? 0)),
    unitRate: round2(Number(raw.unitRate ?? 0)),
    totalBill: roundTaka(Number(raw.totalBill ?? 0)),
    inputMode,
    photoUrl:
      typeof raw.photoUrl === 'string' && raw.photoUrl.startsWith('https://')
        ? raw.photoUrl
        : null,
    splitMode,
    paidFrom,
    paidByMemberId:
      paidFrom === 'member' && typeof raw.paidByMemberId === 'string' && raw.paidByMemberId
        ? raw.paidByMemberId
        : null,
    fixedCostId:
      typeof raw.fixedCostId === 'string' && raw.fixedCostId ? raw.fixedCostId : docId,
    note: String(raw.note ?? ''),
    createdBy: String(raw.createdBy ?? ''),
    createdByName: String(raw.createdByName ?? 'ম্যানেজার'),
    createdAt,
    createdAtMs: tsToMs(createdAt),
    updatedBy: typeof raw.updatedBy === 'string' && raw.updatedBy ? raw.updatedBy : null,
    updatedAt,
    updatedAtMs: tsToMs(updatedAt),
  };
}

export function subscribeUtilityMeterReadings(
  messId: string,
  onData: (readings: UtilityMeterReading[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messes', messId, 'utilityMeters'),
    orderBy('date', 'desc'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        mapMeterDoc(d.id, messId, d.data() as Record<string, unknown>)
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

/**
 * Generates a fresh Firestore doc ID shared between utilityMeters/{id} and fixedCosts/{id}
 * so photo upload can store under that ID and Hisab sees exactly ONE fixedCost entry.
 */
export function allocateUtilityMeterId(messId: string): string {
  return doc(collection(db, 'messes', messId, 'utilityMeters')).id;
}

export async function saveUtilityMeterReadingWithFixedCost(params: {
  messId: string;
  meterId: string;
  isEdit: boolean;
  existing?: UtilityMeterReading | null;
  actorUid: string;
  actorName: string;
  isManager: boolean;
  type: UtilityMeterType;
  date: string;
  monthKey: string;
  previousReading: number;
  currentReading: number;
  unitsUsed: number;
  unitRate: number;
  totalBill: number;
  inputMode: UtilityBillInputMode;
  photoUrl: string | null;
  splitMode: UtilitySplitMode;
  fixedCostSplitRule: FixedCostSplitRule;
  shares: FixedCostShare[];
  roomAmounts: FixedCostRoomAmount[] | null;
  paidFrom: FixedCostPaidFrom;
  paidByMemberId: string | null;
  note: string;
}): Promise<void> {
  const safeName = (params.actorName.trim() || 'ম্যানেজার').slice(0, 100);
  const safeNote = params.note.trim().slice(0, 200);
  const safePaidByMemberId =
    params.paidFrom === 'member' && params.paidByMemberId ? params.paidByMemberId : null;

  const meterRef = doc(db, 'messes', params.messId, 'utilityMeters', params.meterId);
  const fixedRef = doc(db, 'messes', params.messId, 'fixedCosts', params.meterId);

  const fixedNote = buildUtilityFixedCostNote({
    type: params.type,
    previousReading: params.previousReading,
    currentReading: params.currentReading,
    unitsUsed: params.unitsUsed,
    unitRate: params.unitRate,
    splitMode: params.splitMode,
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

  if (!params.isEdit) {
    batch.set(meterRef, {
      messId: params.messId,
      type: params.type,
      date: params.date,
      monthKey: params.monthKey,
      previousReading: round2(params.previousReading),
      currentReading: round2(params.currentReading),
      unitsUsed: round2(params.unitsUsed),
      unitRate: round2(params.unitRate),
      totalBill: roundTaka(params.totalBill),
      inputMode: params.inputMode,
      photoUrl: params.photoUrl ?? null,
      splitMode: params.splitMode,
      paidFrom: params.paidFrom,
      paidByMemberId: safePaidByMemberId,
      fixedCostId: params.meterId,
      note: safeNote,
      createdBy: params.actorUid,
      createdByName: safeName,
      createdAt: serverTimestamp(),
      updatedBy: null,
      updatedAt: null,
    });

    batch.set(fixedRef, {
      category: params.type,
      customName: null,
      amount: roundTaka(params.totalBill),
      monthKey: params.monthKey,
      paidFrom: params.paidFrom,
      paidByMemberId: safePaidByMemberId,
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
    batch.update(meterRef, {
      type: params.type,
      date: params.date,
      monthKey: params.monthKey,
      previousReading: round2(params.previousReading),
      currentReading: round2(params.currentReading),
      unitsUsed: round2(params.unitsUsed),
      unitRate: round2(params.unitRate),
      totalBill: roundTaka(params.totalBill),
      inputMode: params.inputMode,
      photoUrl: params.photoUrl ?? null,
      splitMode: params.splitMode,
      paidFrom: params.paidFrom,
      paidByMemberId: safePaidByMemberId,
      note: safeNote,
      updatedBy: params.actorUid,
      updatedAt: serverTimestamp(),
    });

    batch.update(fixedRef, {
      category: params.type,
      customName: null,
      amount: roundTaka(params.totalBill),
      monthKey: params.monthKey,
      paidFrom: params.paidFrom,
      paidByMemberId: safePaidByMemberId,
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

  const prefix = params.isManager ? '' : '[সহকারী] ';
  const typeBn = getUtilityLabel(params.type, 'bn');
  const afterSummary = `${typeBn}: ${formatUtilityNumber(params.previousReading)}→${formatUtilityNumber(params.currentReading)} (${formatUtilityNumber(params.unitsUsed)} ইউনিট) = ৳${roundTaka(params.totalBill)}`;
  const beforeSummary = params.existing
    ? `${getUtilityLabel(params.existing.type, 'bn')}: ${formatUtilityNumber(params.existing.previousReading)}→${formatUtilityNumber(params.existing.currentReading)} (${formatUtilityNumber(params.existing.unitsUsed)} ইউনিট) = ৳${params.existing.totalBill}`
    : null;

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: safeName,
    actorRole: params.isManager ? 'manager' : 'member',
    type: 'fixed',
    monthKey: params.monthKey,
    text: params.isEdit
      ? `${prefix}${typeBn} মিটার বিল আপডেট করেছেন`
      : `${prefix}${typeBn} মিটার বিল যোগ করেছেন`,
    before: beforeSummary,
    after: afterSummary,
  });
}
