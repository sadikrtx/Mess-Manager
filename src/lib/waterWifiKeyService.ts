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
  updateDoc,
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
  buildWifiFixedCostNote,
  DEFAULT_WATER_SETTINGS,
  type KeyHandoverRecord,
  type KeyHandoverStatus,
  type KeyStatus,
  type KeyType,
  type MessKeyRecord,
  type WaterMotorLog,
  type WaterMotorStatus,
  type WaterSettings,
  type WifiBillRecord,
  type WifiCredentials,
  type WifiSplitMode,
} from './waterWifiKeyEngine';

function tsToMs(ts: unknown): number {
  if (ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return 0;
}

// ===== WATER =====

export function subscribeWaterSettings(
  messId: string,
  onData: (settings: WaterSettings) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const ref = doc(db, 'messes', messId, 'waterSettings', 'config');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData({ ...DEFAULT_WATER_SETTINGS, messId });
        return;
      }
      const raw = snap.data() as Record<string, unknown>;
      onData({
        messId,
        times: Array.isArray(raw.times) ? raw.times.map(String) : ['06:30', '13:00', '20:30'],
        rotationMemberIds: Array.isArray(raw.rotationMemberIds)
          ? raw.rotationMemberIds.map(String)
          : [],
        rotationStartDate: String(raw.rotationStartDate ?? ''),
        reminderEnabled: raw.reminderEnabled !== false,
        note: String(raw.note ?? ''),
        updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : null,
        updatedAt: (raw.updatedAt as Timestamp | null | undefined) ?? null,
      });
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function saveWaterSettings(params: {
  messId: string;
  times: string[];
  rotationMemberIds: string[];
  rotationStartDate: string;
  reminderEnabled: boolean;
  note: string;
  actorUid: string;
}): Promise<void> {
  const ref = doc(db, 'messes', params.messId, 'waterSettings', 'config');
  await setDoc(ref, {
    messId: params.messId,
    times: params.times.slice(0, 8),
    rotationMemberIds: params.rotationMemberIds.slice(0, 60),
    rotationStartDate: params.rotationStartDate,
    reminderEnabled: params.reminderEnabled,
    note: params.note.trim().slice(0, 200),
    updatedBy: params.actorUid,
    updatedAt: serverTimestamp(),
  });
}

export function subscribeWaterLogs(
  messId: string,
  onData: (logs: WaterMotorLog[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messes', messId, 'waterLogs'),
    orderBy('createdAt', 'desc'),
    limit(80)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        const createdAt = (raw.createdAt as Timestamp | null | undefined) ?? null;
        return {
          id: d.id,
          messId,
          date: String(raw.date ?? ''),
          status: (raw.status === 'on' ? 'on' : 'off') as WaterMotorStatus,
          actorUid: String(raw.actorUid ?? ''),
          actorMemberId: String(raw.actorMemberId ?? ''),
          actorName: String(raw.actorName ?? ''),
          note: String(raw.note ?? ''),
          createdAt,
          createdAtMs: tsToMs(createdAt),
        };
      });
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function logWaterMotorStatus(params: {
  messId: string;
  date: string;
  status: WaterMotorStatus;
  actorUid: string;
  actorMemberId: string;
  actorName: string;
  note?: string;
}): Promise<void> {
  const ref = doc(collection(db, 'messes', params.messId, 'waterLogs'));
  await setDoc(ref, {
    messId: params.messId,
    date: params.date,
    status: params.status,
    actorUid: params.actorUid,
    actorMemberId: params.actorMemberId,
    actorName: (params.actorName.trim() || 'সদস্য').slice(0, 80),
    note: (params.note ?? '').trim().slice(0, 160),
    createdAt: serverTimestamp(),
  });
}

export async function sendWaterDutyReminderNotification(params: {
  messId: string;
  messName: string;
  recipientUid: string;
  actorUid: string;
  date: string;
  timeText: string;
}): Promise<void> {
  const id = `water_${params.messId}_${params.date}_${params.recipientUid}`.slice(0, 120);
  await setDoc(doc(db, 'notifications', id), {
    userId: params.recipientUid,
    messId: params.messId,
    type: 'duty',
    category: 'duty',
    titleKey: 'duty_tomorrow_cleaning',
    title: 'পানির মোটর ডিউটি রিমাইন্ডার',
    body: `${params.messName} · সময়: ${params.timeText} (${params.date})`,
    link: {
      tab: 'more',
      route: `/app/water-wifi-keys?mess=${params.messId}&tab=water`,
      entryId: null,
      messId: params.messId,
    },
    read: false,
    createdAt: serverTimestamp(),
    actorId: params.actorUid,
  });
}

// ===== WIFI (ACTIVE MEMBERS ONLY — LEFT & OUTSIDERS DENIED BY RULES) =====

export function subscribeWifiCredentials(
  messId: string,
  onData: (creds: WifiCredentials | null) => void,
  onDenied?: (err: unknown) => void
): Unsubscribe {
  const ref = doc(db, 'messes', messId, 'wifiCredentials', 'config');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const raw = snap.data() as Record<string, unknown>;
      onData({
        messId,
        ssid: String(raw.ssid ?? ''),
        password: String(raw.password ?? ''),
        provider: String(raw.provider ?? ''),
        packageInfo: String(raw.packageInfo ?? ''),
        monthlyBill: roundTaka(Number(raw.monthlyBill ?? 0)),
        updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : null,
        updatedAt: (raw.updatedAt as Timestamp | null | undefined) ?? null,
      });
    },
    (err) => {
      if (onDenied) onDenied(err);
    }
  );
}

export async function saveWifiCredentials(params: {
  messId: string;
  ssid: string;
  password: string;
  provider: string;
  packageInfo: string;
  monthlyBill: number;
  actorUid: string;
}): Promise<void> {
  const ref = doc(db, 'messes', params.messId, 'wifiCredentials', 'config');
  await setDoc(ref, {
    messId: params.messId,
    ssid: params.ssid.trim().slice(0, 80),
    password: params.password.slice(0, 120),
    provider: params.provider.trim().slice(0, 80),
    packageInfo: params.packageInfo.trim().slice(0, 120),
    monthlyBill: roundTaka(Math.max(0, params.monthlyBill)),
    updatedBy: params.actorUid,
    updatedAt: serverTimestamp(),
  });
}

export function subscribeWifiBills(
  messId: string,
  onData: (bills: WifiBillRecord[]) => void,
  onDenied?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messes', messId, 'wifiBills'),
    orderBy('date', 'desc'),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        const splitRaw = String(raw.splitMode ?? 'equal');
        const splitMode: WifiSplitMode =
          splitRaw === 'prorata' || splitRaw === 'room' || splitRaw === 'custom'
            ? splitRaw
            : 'equal';
        const paidRaw = String(raw.paidFrom ?? 'fund');
        const paidFrom: FixedCostPaidFrom =
          paidRaw === 'manager' || paidRaw === 'member' ? paidRaw : 'fund';
        const createdAt = (raw.createdAt as Timestamp | null | undefined) ?? null;
        return {
          id: d.id,
          messId,
          date: String(raw.date ?? ''),
          monthKey: String(raw.monthKey ?? ''),
          amount: roundTaka(Number(raw.amount ?? 0)),
          paidFrom,
          paidByMemberId:
            paidFrom === 'member' && typeof raw.paidByMemberId === 'string' && raw.paidByMemberId
              ? raw.paidByMemberId
              : null,
          splitMode,
          fixedCostId: typeof raw.fixedCostId === 'string' && raw.fixedCostId ? raw.fixedCostId : d.id,
          note: String(raw.note ?? ''),
          createdBy: String(raw.createdBy ?? ''),
          createdAt,
          createdAtMs: tsToMs(createdAt),
          updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : null,
          updatedAt: (raw.updatedAt as Timestamp | null | undefined) ?? null,
        };
      });
      onData(list);
    },
    (err) => {
      if (onDenied) onDenied(err);
    }
  );
}

/** Atomically writes wifiBills/{id} + fixedCosts/{id} (category: 'wifi') — counted once only in হিসাব. */
export async function saveWifiBillWithFixedCost(params: {
  messId: string;
  billId?: string | null;
  date: string;
  monthKey: string;
  amount: number;
  provider?: string;
  paidFrom: FixedCostPaidFrom;
  paidByMemberId: string | null;
  splitMode: WifiSplitMode;
  fixedCostSplitRule: FixedCostSplitRule;
  shares: FixedCostShare[];
  roomAmounts: FixedCostRoomAmount[] | null;
  note: string;
  actorUid: string;
  actorName: string;
  existingAmount?: number | null;
}): Promise<void> {
  const isEdit = Boolean(params.billId);
  const billRef = isEdit
    ? doc(db, 'messes', params.messId, 'wifiBills', params.billId!)
    : doc(collection(db, 'messes', params.messId, 'wifiBills'));
  const fixedRef = doc(db, 'messes', params.messId, 'fixedCosts', billRef.id);
  const safeAmount = roundTaka(params.amount);
  const safePaidBy =
    params.paidFrom === 'member' && params.paidByMemberId ? params.paidByMemberId : null;
  const safeNote = params.note.trim().slice(0, 200);
  const fixedNote = buildWifiFixedCostNote({
    monthKey: params.monthKey,
    provider: params.provider,
    extraNote: safeNote,
  });

  const cleanShares = params.shares.map((s) => ({
    memberId: s.memberId,
    daysPresent: Math.max(0, Math.round(s.daysPresent)),
    share: roundTaka(s.share),
  }));
  const cleanRoomAmounts =
    params.fixedCostSplitRule === 'room' && params.roomAmounts
      ? params.roomAmounts.map((r) => ({ roomId: r.roomId, amount: roundTaka(r.amount) }))
      : null;

  const batch = writeBatch(db);
  if (!isEdit) {
    batch.set(billRef, {
      messId: params.messId,
      date: params.date,
      monthKey: params.monthKey,
      amount: safeAmount,
      paidFrom: params.paidFrom,
      paidByMemberId: safePaidBy,
      splitMode: params.splitMode,
      fixedCostId: billRef.id,
      note: safeNote,
      createdBy: params.actorUid,
      createdAt: serverTimestamp(),
      updatedBy: null,
      updatedAt: null,
    });
    batch.set(fixedRef, {
      category: 'wifi',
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
    batch.update(billRef, {
      date: params.date,
      monthKey: params.monthKey,
      amount: safeAmount,
      paidFrom: params.paidFrom,
      paidByMemberId: safePaidBy,
      splitMode: params.splitMode,
      note: safeNote,
      updatedBy: params.actorUid,
      updatedAt: serverTimestamp(),
    });
    batch.update(fixedRef, {
      category: 'wifi',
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
    text: isEdit ? 'WiFi বিল আপডেট করেছেন' : 'WiFi বিল যোগ ও হিসাব ভাগ করেছেন',
    before: params.existingAmount != null ? `৳${roundTaka(params.existingAmount)}` : null,
    after: `৳${safeAmount}`,
  });
}

// ===== KEY REGISTER (ACTIVE MEMBERS ONLY) =====

export function subscribeMessKeys(
  messId: string,
  onData: (keys: MessKeyRecord[]) => void,
  onDenied?: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'messes', messId, 'keys'), limit(80));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        const tRaw = String(raw.keyType ?? 'other');
        const keyType: KeyType =
          tRaw === 'main' || tRaw === 'room' || tRaw === 'gate' ? tRaw : 'other';
        return {
          id: d.id,
          messId,
          label: String(raw.label ?? ''),
          keyType,
          roomId: typeof raw.roomId === 'string' && raw.roomId ? raw.roomId : null,
          holderMemberId:
            typeof raw.holderMemberId === 'string' && raw.holderMemberId ? raw.holderMemberId : null,
          holderName: String(raw.holderName ?? ''),
          status: (raw.status === 'lost' ? 'lost' : 'ok') as KeyStatus,
          managerNote: String(raw.managerNote ?? ''),
          updatedBy: String(raw.updatedBy ?? ''),
          updatedAt: (raw.updatedAt as Timestamp | null | undefined) ?? null,
        };
      });
      list.sort((a, b) => a.label.localeCompare(b.label));
      onData(list);
    },
    (err) => {
      if (onDenied) onDenied(err);
    }
  );
}

export async function saveMessKey(params: {
  messId: string;
  keyId?: string | null;
  label: string;
  keyType: KeyType;
  roomId: string | null;
  holderMemberId: string | null;
  holderName: string;
  status: KeyStatus;
  managerNote: string;
  actorUid: string;
}): Promise<void> {
  const ref = params.keyId
    ? doc(db, 'messes', params.messId, 'keys', params.keyId)
    : doc(collection(db, 'messes', params.messId, 'keys'));
  await setDoc(ref, {
    messId: params.messId,
    label: params.label.trim().slice(0, 80),
    keyType: params.keyType,
    roomId: params.roomId || null,
    holderMemberId: params.holderMemberId || null,
    holderName: params.holderName.trim().slice(0, 80),
    status: params.status,
    managerNote: params.managerNote.trim().slice(0, 200),
    updatedBy: params.actorUid,
    updatedAt: serverTimestamp(),
  });
}

export async function reportKeyLost(params: {
  messId: string;
  keyId: string;
  actorUid: string;
}): Promise<void> {
  await updateDoc(doc(db, 'messes', params.messId, 'keys', params.keyId), {
    status: 'lost',
    updatedBy: params.actorUid,
    updatedAt: serverTimestamp(),
  });
}

export function subscribeKeyHandovers(
  messId: string,
  onData: (items: KeyHandoverRecord[]) => void,
  onDenied?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messes', messId, 'keyHandovers'),
    orderBy('createdAt', 'desc'),
    limit(120)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        const sRaw = String(raw.status ?? 'pending');
        const status: KeyHandoverStatus =
          sRaw === 'confirmed' || sRaw === 'cancelled' ? sRaw : 'pending';
        const createdAt = (raw.createdAt as Timestamp | null | undefined) ?? null;
        return {
          id: d.id,
          messId,
          keyId: String(raw.keyId ?? ''),
          keyLabel: String(raw.keyLabel ?? ''),
          fromMemberId:
            typeof raw.fromMemberId === 'string' && raw.fromMemberId ? raw.fromMemberId : null,
          fromName: String(raw.fromName ?? ''),
          toMemberId: String(raw.toMemberId ?? ''),
          toName: String(raw.toName ?? ''),
          toUid: typeof raw.toUid === 'string' && raw.toUid ? raw.toUid : null,
          status,
          note: String(raw.note ?? ''),
          createdBy: String(raw.createdBy ?? ''),
          createdAt,
          createdAtMs: tsToMs(createdAt),
          confirmedBy: typeof raw.confirmedBy === 'string' ? raw.confirmedBy : null,
          confirmedAt: (raw.confirmedAt as Timestamp | null | undefined) ?? null,
        };
      });
      onData(list);
    },
    (err) => {
      if (onDenied) onDenied(err);
    }
  );
}

export async function createKeyHandover(params: {
  messId: string;
  keyId: string;
  keyLabel: string;
  fromMemberId: string | null;
  fromName: string;
  toMemberId: string;
  toName: string;
  toUid: string | null;
  note: string;
  actorUid: string;
}): Promise<void> {
  const ref = doc(collection(db, 'messes', params.messId, 'keyHandovers'));
  await setDoc(ref, {
    messId: params.messId,
    keyId: params.keyId,
    keyLabel: params.keyLabel.trim().slice(0, 80),
    fromMemberId: params.fromMemberId || null,
    fromName: params.fromName.trim().slice(0, 80),
    toMemberId: params.toMemberId,
    toName: params.toName.trim().slice(0, 80),
    toUid: params.toUid || null,
    status: 'pending',
    note: params.note.trim().slice(0, 160),
    createdBy: params.actorUid,
    createdAt: serverTimestamp(),
    confirmedBy: null,
    confirmedAt: null,
  });
}

export async function confirmKeyHandover(params: {
  messId: string;
  handover: KeyHandoverRecord;
  actorUid: string;
}): Promise<void> {
  const batch = writeBatch(db);
  const hRef = doc(db, 'messes', params.messId, 'keyHandovers', params.handover.id);
  const kRef = doc(db, 'messes', params.messId, 'keys', params.handover.keyId);
  batch.update(hRef, {
    status: 'confirmed',
    confirmedBy: params.actorUid,
    confirmedAt: serverTimestamp(),
  });
  batch.update(kRef, {
    holderMemberId: params.handover.toMemberId,
    holderName: params.handover.toName.slice(0, 80),
    status: 'ok',
    updatedBy: params.actorUid,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function cancelKeyHandover(params: {
  messId: string;
  handoverId: string;
  actorUid: string;
}): Promise<void> {
  await updateDoc(doc(db, 'messes', params.messId, 'keyHandovers', params.handoverId), {
    status: 'cancelled',
    confirmedBy: params.actorUid,
    confirmedAt: serverTimestamp(),
  });
}
