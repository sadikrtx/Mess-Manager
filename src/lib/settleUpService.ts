import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { formatTaka } from './bazarEngine';
import { isValidMonthKey, isValidYMD } from './dateUtils';
import { db, handleFirestoreError, OperationType } from './firebase';
import { roundHalfUpTaka } from './hisabEngine';
import type { MessMember } from './messService';
import { appendAuditLog } from './auditService';
import { notifyDueReminder, notifySettlementEvent } from './notificationService';
import {
  DEFAULT_DUE_REMINDER_TEMPLATE_BN,
  normalizeDueReminderSettings,
  renderDueReminderMessage,
  SETTLEMENT_CONSTRAINTS,
  type DueReminderChannel,
  type DueReminderLog,
  type DueReminderSettings,
  type SettlementMethod,
  type SettlementRecord,
  type SettlementStatus,
} from './settleUpEngine';

function normalizeMethod(raw: unknown): SettlementMethod {
  if (
    raw === 'cash' ||
    raw === 'bkash' ||
    raw === 'nagad' ||
    raw === 'bank' ||
    raw === 'other'
  ) {
    return raw;
  }
  return 'cash';
}

function normalizeStatus(raw: unknown): SettlementStatus {
  if (raw === 'confirmed' || raw === 'rejected' || raw === 'pending') {
    return raw;
  }
  return 'pending';
}

export function normalizeSettlementDoc(
  docId: string,
  data: Record<string, unknown>
): SettlementRecord {
  const createdAt = (data.createdAt as Timestamp | null | undefined) ?? null;
  const createdAtMs =
    createdAt && typeof createdAt.toMillis === 'function' ? createdAt.toMillis() : 0;

  return {
    id: docId,
    messId: String(data.messId ?? ''),
    monthKey: String(data.monthKey ?? ''),
    fromMemberId: String(data.fromMemberId ?? ''),
    fromMemberUid:
      typeof data.fromMemberUid === 'string' && data.fromMemberUid
        ? data.fromMemberUid
        : null,
    fromMemberName: String(data.fromMemberName ?? 'সদস্য'),
    toMemberId: String(data.toMemberId ?? 'fund'),
    toMemberUid:
      typeof data.toMemberUid === 'string' && data.toMemberUid
        ? data.toMemberUid
        : null,
    toMemberName: String(data.toMemberName ?? 'মেস ফান্ড'),
    toIsOffline: data.toIsOffline === true,
    amount:
      typeof data.amount === 'number' && Number.isFinite(data.amount)
        ? roundHalfUpTaka(data.amount)
        : 0,
    method: normalizeMethod(data.method),
    date: String(data.date ?? ''),
    note: typeof data.note === 'string' ? data.note : '',
    status: normalizeStatus(data.status),
    createdBy: String(data.createdBy ?? ''),
    createdByName: String(data.createdByName ?? 'সদস্য'),
    confirmedBy:
      typeof data.confirmedBy === 'string' && data.confirmedBy
        ? data.confirmedBy
        : null,
    confirmedByName:
      typeof data.confirmedByName === 'string' && data.confirmedByName
        ? data.confirmedByName
        : null,
    confirmedAt: (data.confirmedAt as Timestamp | null | undefined) ?? null,
    rejectedReason:
      typeof data.rejectedReason === 'string' && data.rejectedReason
        ? data.rejectedReason
        : null,
    createdAt,
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
    createdAtMs,
  };
}

export function normalizeDueReminderDoc(
  docId: string,
  data: Record<string, unknown>
): DueReminderLog {
  const sentAt = (data.sentAt as Timestamp | null | undefined) ?? null;
  const sentAtMs =
    sentAt && typeof sentAt.toMillis === 'function' ? sentAt.toMillis() : 0;
  const rawChannel = data.channel;
  const channel: DueReminderChannel =
    rawChannel === 'whatsapp' || rawChannel === 'auto' ? rawChannel : 'in_app';

  return {
    id: docId,
    messId: String(data.messId ?? ''),
    monthKey: String(data.monthKey ?? ''),
    memberId: String(data.memberId ?? ''),
    memberUid:
      typeof data.memberUid === 'string' && data.memberUid ? data.memberUid : null,
    memberName: String(data.memberName ?? 'সদস্য'),
    dueAmount:
      typeof data.dueAmount === 'number' && Number.isFinite(data.dueAmount)
        ? roundHalfUpTaka(data.dueAmount)
        : 0,
    channel,
    messageText: String(data.messageText ?? ''),
    sentBy: String(data.sentBy ?? ''),
    sentByName: String(data.sentByName ?? 'ম্যানেজার'),
    sentAt,
    sentAtMs,
  };
}

function sortSettlementsNewestFirst(items: SettlementRecord[]): SettlementRecord[] {
  return [...items].sort((a, b) => {
    if (b.date !== a.date) return b.date.localeCompare(a.date);
    if (b.createdAtMs !== a.createdAtMs) return b.createdAtMs - a.createdAtMs;
    return b.id.localeCompare(a.id);
  });
}

export function subscribeMessSettlements(params: {
  messId: string;
  isManager: boolean;
  viewerUid: string;
  onData: (items: SettlementRecord[]) => void;
  onError?: (err: unknown) => void;
}): Unsubscribe {
  const { messId, isManager, viewerUid, onData, onError } = params;
  if (!messId || !viewerUid) {
    onData([]);
    return () => {};
  }

  if (isManager) {
    const q = query(
      collection(db, 'messes', messId, 'settlements'),
      limit(500)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) =>
          normalizeSettlementDoc(d.id, d.data() as Record<string, unknown>)
        );
        onData(sortSettlementsNewestFirst(list));
      },
      (err) => {
        console.error('Settlements listener error:', err);
        if (onError) onError(err);
      }
    );
  }

  // Regular member: run two rule-compliant scoped queries & merge
  const fromMap = new Map<string, SettlementRecord>();
  const toMap = new Map<string, SettlementRecord>();
  let active = true;

  const emitMerged = () => {
    if (!active) return;
    const merged = new Map<string, SettlementRecord>();
    for (const [k, v] of fromMap.entries()) merged.set(k, v);
    for (const [k, v] of toMap.entries()) merged.set(k, v);
    onData(sortSettlementsNewestFirst(Array.from(merged.values())));
  };

  const qFrom = query(
    collection(db, 'messes', messId, 'settlements'),
    where('fromMemberUid', '==', viewerUid),
    limit(250)
  );
  const qTo = query(
    collection(db, 'messes', messId, 'settlements'),
    where('toMemberUid', '==', viewerUid),
    limit(250)
  );

  const unsubFrom = onSnapshot(
    qFrom,
    (snap) => {
      fromMap.clear();
      for (const d of snap.docs) {
        fromMap.set(
          d.id,
          normalizeSettlementDoc(d.id, d.data() as Record<string, unknown>)
        );
      }
      emitMerged();
    },
    (err) => {
      console.error('Member outgoing settlements listener error:', err);
      if (onError) onError(err);
    }
  );

  const unsubTo = onSnapshot(
    qTo,
    (snap) => {
      toMap.clear();
      for (const d of snap.docs) {
        toMap.set(
          d.id,
          normalizeSettlementDoc(d.id, d.data() as Record<string, unknown>)
        );
      }
      emitMerged();
    },
    (err) => {
      console.error('Member incoming settlements listener error:', err);
      if (onError) onError(err);
    }
  );

  return () => {
    active = false;
    unsubFrom();
    unsubTo();
  };
}

export function subscribeDueReminderLogs(params: {
  messId: string;
  isManager: boolean;
  onData: (items: DueReminderLog[]) => void;
  onError?: (err: unknown) => void;
}): Unsubscribe {
  const { messId, isManager, onData, onError } = params;
  if (!messId || !isManager) {
    onData([]);
    return () => {};
  }

  const q = query(collection(db, 'messes', messId, 'dueReminders'), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) =>
          normalizeDueReminderDoc(d.id, d.data() as Record<string, unknown>)
        )
        .sort((a, b) => b.sentAtMs - a.sentAtMs);
      onData(list);
    },
    (err) => {
      console.error('Due reminder logs listener error:', err);
      if (onError) onError(err);
    }
  );
}

export async function recordSettlementPayment(params: {
  messId: string;
  monthKey: string;
  monthLabel: string;
  fromMember: MessMember;
  toTargetId: string; // memberId | 'fund'
  toMember: MessMember | null;
  amount: number;
  method: SettlementMethod;
  date: string;
  note: string;
  actorUid: string;
  actorName: string;
  isActiveManager: boolean;
  members: ReadonlyArray<MessMember>;
}): Promise<{ id: string; status: SettlementStatus }> {
  const {
    messId,
    monthKey,
    monthLabel,
    fromMember,
    toTargetId,
    toMember,
    amount,
    method,
    date,
    note,
    actorUid,
    actorName,
    isActiveManager,
    members,
  } = params;

  if (!isValidMonthKey(monthKey)) {
    throw new Error('মাসের তথ্য সঠিক নয়।');
  }
  if (!isValidYMD(date)) {
    throw new Error('তারিখ সঠিক নয়।');
  }
  const cleanAmount = roundHalfUpTaka(amount);
  if (
    !Number.isFinite(cleanAmount) ||
    cleanAmount < SETTLEMENT_CONSTRAINTS.MIN_AMOUNT ||
    cleanAmount > SETTLEMENT_CONSTRAINTS.MAX_AMOUNT
  ) {
    throw new Error('টাকার পরিমাণ ১ থেকে ৫,০০,০০০ টাকার মধ্যে দিন।');
  }
  if (fromMember.id === toTargetId) {
    throw new Error('প্রদানকারী ও গ্রহণকারী একই হতে পারে না।');
  }

  const isFund = toTargetId === 'fund';
  const toIsOffline = !isFund && Boolean(toMember?.isOffline);
  const toUid = isFund ? null : toMember?.uid ?? null;
  const toName = isFund ? 'মেস ফান্ড' : toMember?.name ?? 'সদস্য';
  const fromUid = fromMember.uid ?? null;
  const cleanActorName = actorName.trim().slice(0, 100) || 'সদস্য';
  const cleanNote = note.trim().slice(0, SETTLEMENT_CONSTRAINTS.NOTE_MAX);

  // Determine initial confirmation state strictly matching firestore.rules
  const canAutoConfirm =
    (isActiveManager && (isFund || toIsOffline)) ||
    (!isFund && toUid === actorUid);

  const status: SettlementStatus = canAutoConfirm ? 'confirmed' : 'pending';
  const ref = doc(collection(db, 'messes', messId, 'settlements'));
  const path = `messes/${messId}/settlements/${ref.id}`;

  const docPayload = {
    messId,
    monthKey,
    fromMemberId: fromMember.id,
    fromMemberUid: fromUid,
    fromMemberName: fromMember.name.trim().slice(0, 100) || 'সদস্য',
    toMemberId: toTargetId,
    toMemberUid: toUid,
    toMemberName: toName.trim().slice(0, 100) || 'সদস্য',
    toIsOffline,
    amount: cleanAmount,
    method,
    date,
    note: cleanNote,
    status,
    createdBy: actorUid,
    createdByName: cleanActorName,
    confirmedBy: canAutoConfirm ? actorUid : null,
    confirmedByName: canAutoConfirm ? cleanActorName : null,
    confirmedAt: canAutoConfirm ? serverTimestamp() : null,
    rejectedReason: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, docPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  const targetDisplay = isFund ? 'মেস ফান্ড' : toName;
  const statusTag =
    status === 'confirmed' ? 'নিশ্চিত' : 'গ্রহীতার নিশ্চিতকরণের অপেক্ষায়';
  const auditMemberId = fromUid ?? toUid ?? fromMember.id;

  void appendAuditLog(messId, {
    actorUid,
    actorName: cleanActorName,
    actorRole: isActiveManager ? 'manager' : 'member',
    type: 'settlement',
    monthKey,
    memberId: auditMemberId,
    text: `${monthLabel}: ${fromMember.name} → ${targetDisplay} ${formatTaka(cleanAmount)} (${statusTag})`,
    before: null,
    after: `${formatTaka(cleanAmount)} · ${statusTag}`,
  });

  // Notifications
  const manager = members.find(
    (m) => m.role === 'manager' && m.status === 'active' && !m.isOffline && m.uid
  );

  if (status === 'pending') {
    if (!isFund && toUid && toUid !== actorUid) {
      void notifySettlementEvent({
        messId,
        settlementId: ref.id,
        recipientUid: toUid,
        actorUid,
        titleKey: 'settlement_pending',
        body: `${fromMember.name} আপনাকে ${monthLabel} মাসের হিসাব মেটাতে ${formatTaka(cleanAmount)} পাঠিয়েছেন — নিশ্চিত করুন।`,
        monthKey,
      });
    } else if ((isFund || toIsOffline) && manager?.uid && manager.uid !== actorUid) {
      void notifySettlementEvent({
        messId,
        settlementId: ref.id,
        recipientUid: manager.uid,
        actorUid,
        titleKey: 'settlement_pending',
        body: `${fromMember.name} → ${targetDisplay}: ${formatTaka(cleanAmount)} (${monthLabel}) — অনুমোদন করুন।`,
        monthKey,
      });
    }
    if (fromUid && fromUid !== actorUid) {
      void notifySettlementEvent({
        messId,
        settlementId: ref.id,
        recipientUid: fromUid,
        actorUid,
        titleKey: 'settlement_pending',
        body: `${cleanActorName} আপনার পক্ষ থেকে ${targetDisplay}-কে ${formatTaka(cleanAmount)} পরিশোধ এন্ট্রি করেছেন।`,
        monthKey,
      });
    }
  } else {
    // Auto-confirmed: notify the other party
    if (fromUid && fromUid !== actorUid) {
      void notifySettlementEvent({
        messId,
        settlementId: ref.id,
        recipientUid: fromUid,
        actorUid,
        titleKey: 'settlement_confirmed',
        body: `${targetDisplay} ${monthLabel} মাসের ${formatTaka(cleanAmount)} পরিশোধ নিশ্চিত হয়েছে।`,
        monthKey,
      });
    }
    if (!isFund && toUid && toUid !== actorUid) {
      void notifySettlementEvent({
        messId,
        settlementId: ref.id,
        recipientUid: toUid,
        actorUid,
        titleKey: 'settlement_confirmed',
        body: `${fromMember.name} থেকে ${formatTaka(cleanAmount)} (${monthLabel}) হিসাব মেটানো হয়েছে।`,
        monthKey,
      });
    }
  }

  return { id: ref.id, status };
}

export async function decideSettlementPayment(params: {
  messId: string;
  monthLabel: string;
  settlement: SettlementRecord;
  decision: 'confirmed' | 'rejected';
  reason?: string;
  actorUid: string;
  actorName: string;
  isActiveManager: boolean;
}): Promise<void> {
  const {
    messId,
    monthLabel,
    settlement,
    decision,
    reason,
    actorUid,
    actorName,
    isActiveManager,
  } = params;

  const cleanActorName = actorName.trim().slice(0, 100) || 'সদস্য';
  const cleanReason =
    decision === 'rejected' && reason
      ? reason.trim().slice(0, SETTLEMENT_CONSTRAINTS.REASON_MAX) || null
      : null;

  const ref = doc(db, 'messes', messId, 'settlements', settlement.id);
  const path = `messes/${messId}/settlements/${settlement.id}`;

  try {
    await updateDoc(ref, {
      status: decision,
      confirmedBy: actorUid,
      confirmedByName: cleanActorName,
      confirmedAt: serverTimestamp(),
      rejectedReason: cleanReason,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  const targetDisplay =
    settlement.toMemberId === 'fund' ? 'মেস ফান্ড' : settlement.toMemberName;
  const auditMemberId =
    settlement.fromMemberUid ?? settlement.toMemberUid ?? settlement.fromMemberId;

  void appendAuditLog(messId, {
    actorUid,
    actorName: cleanActorName,
    actorRole: isActiveManager ? 'manager' : 'member',
    type: 'settlement',
    monthKey: settlement.monthKey,
    memberId: auditMemberId,
    text:
      decision === 'confirmed'
        ? `${monthLabel}: ${settlement.fromMemberName} → ${targetDisplay} ${formatTaka(settlement.amount)} নিশ্চিত করেছেন`
        : `${monthLabel}: ${settlement.fromMemberName} → ${targetDisplay} ${formatTaka(settlement.amount)} বাতিল করেছেন`,
    before: 'অপেক্ষমাণ',
    after: decision === 'confirmed' ? 'নিশ্চিত' : 'বাতিল',
  });

  if (settlement.fromMemberUid && settlement.fromMemberUid !== actorUid) {
    void notifySettlementEvent({
      messId,
      settlementId: settlement.id,
      recipientUid: settlement.fromMemberUid,
      actorUid,
      titleKey: decision === 'confirmed' ? 'settlement_confirmed' : 'settlement_rejected',
      body:
        decision === 'confirmed'
          ? `${targetDisplay}-কে ${formatTaka(settlement.amount)} (${monthLabel}) পরিশোধ নিশ্চিত হয়েছে।`
          : `${targetDisplay}-কে ${formatTaka(settlement.amount)} (${monthLabel}) পরিশোধ এন্ট্রি বাতিল হয়েছে${cleanReason ? ` (${cleanReason})` : ''}।`,
      monthKey: settlement.monthKey,
    });
  }
  if (
    settlement.toMemberUid &&
    settlement.toMemberUid !== actorUid &&
    settlement.toMemberUid !== settlement.fromMemberUid
  ) {
    void notifySettlementEvent({
      messId,
      settlementId: settlement.id,
      recipientUid: settlement.toMemberUid,
      actorUid,
      titleKey: decision === 'confirmed' ? 'settlement_confirmed' : 'settlement_rejected',
      body:
        decision === 'confirmed'
          ? `${settlement.fromMemberName} থেকে ${formatTaka(settlement.amount)} (${monthLabel}) পরিশোধ নিশ্চিত হয়েছে।`
          : `${settlement.fromMemberName}-এর ${formatTaka(settlement.amount)} (${monthLabel}) পরিশোধ এন্ট্রি বাতিল হয়েছে।`,
      monthKey: settlement.monthKey,
    });
  }
}

export async function saveDueReminderSettings(params: {
  messId: string;
  settings: DueReminderSettings;
  actorUid: string;
  actorName: string;
}): Promise<DueReminderSettings> {
  const normalized = normalizeDueReminderSettings(params.settings);
  const path = `messes/${params.messId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId), {
      dueReminderSettings: {
        autoEnabled: normalized.autoEnabled,
        daysAfterMonthEnd: normalized.daysAfterMonthEnd,
        capDays: normalized.capDays,
        paymentNumber: normalized.paymentNumber,
        templateBn:
          normalized.templateBn || DEFAULT_DUE_REMINDER_TEMPLATE_BN,
      },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName.trim().slice(0, 100) || 'ম্যানেজার',
    actorRole: 'manager',
    type: 'settings',
    text: 'বাকি রিমাইন্ডার সেটিংস হালনাগাদ করেছেন',
    before: null,
    after: normalized.autoEnabled
      ? `অটো চালু (${normalized.daysAfterMonthEnd} দিন পর, প্রতি ${normalized.capDays} দিনে)`
      : 'অটো বন্ধ',
  });

  return normalized;
}

export async function updateMemberDueReminderOptOut(params: {
  messId: string;
  memberId: string;
  optOut: boolean;
}): Promise<void> {
  const path = `messes/${params.messId}/members/${params.memberId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'members', params.memberId), {
      dueReminderOptOut: params.optOut,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function sendManualDueReminders(params: {
  messId: string;
  monthKey: string;
  targets: ReadonlyArray<{
    member: MessMember;
    dueAmount: number;
    messageText: string;
  }>;
  channel: 'in_app' | 'whatsapp';
  actorUid: string;
  actorName: string;
}): Promise<number> {
  const { messId, monthKey, targets, channel, actorUid, actorName } = params;
  const cleanActorName = actorName.trim().slice(0, 100) || 'ম্যানেজার';
  const validTargets = targets.filter(
    (item) => roundHalfUpTaka(item.dueAmount) >= 1 && item.messageText.trim().length > 0
  );
  if (validTargets.length === 0) return 0;

  const path = `messes/${messId}/dueReminders`;
  try {
    const batch = writeBatch(db);
    for (const item of validTargets) {
      const ref = doc(collection(db, 'messes', messId, 'dueReminders'));
      batch.set(ref, {
        messId,
        monthKey,
        memberId: item.member.id,
        memberUid: item.member.uid ?? null,
        memberName: item.member.name.trim().slice(0, 100) || 'সদস্য',
        dueAmount: Math.min(
          SETTLEMENT_CONSTRAINTS.MAX_AMOUNT,
          Math.max(1, roundHalfUpTaka(item.dueAmount))
        ),
        channel,
        messageText: item.messageText.trim().slice(0, 600),
        sentBy: actorUid,
        sentByName: cleanActorName,
        sentAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  if (channel === 'in_app') {
    await Promise.all(
      validTargets
        .filter(
          (item) =>
            !item.member.isOffline &&
            Boolean(item.member.uid) &&
            item.member.dueReminderOptOut !== true
        )
        .map((item) =>
          notifyDueReminder({
            messId,
            recipientUid: item.member.uid as string,
            actorUid,
            monthKey,
            body: item.messageText,
            isAuto: false,
          })
        )
    );
  }

  const names = validTargets
    .slice(0, 3)
    .map((t) => t.member.name)
    .join(', ');
  const extra = validTargets.length > 3 ? ` +${validTargets.length - 3}` : '';
  void appendAuditLog(messId, {
    actorUid,
    actorName: cleanActorName,
    actorRole: 'manager',
    type: 'settlement',
    monthKey,
    memberId: validTargets.length === 1 ? validTargets[0].member.uid ?? validTargets[0].member.id : null,
    text: `বাকি রিমাইন্ডার পাঠিয়েছেন (${channel === 'whatsapp' ? 'WhatsApp' : 'অ্যাপ'}): ${names}${extra}`,
    before: null,
    after: `${validTargets.length} জন`,
  });

  return validTargets.length;
}

export async function dispatchAutoDueRemindersOnce(params: {
  messId: string;
  messName: string;
  monthKey: string;
  monthLabel: string;
  settings: DueReminderSettings;
  targets: ReadonlyArray<{
    member: MessMember;
    dueAmount: number;
  }>;
  actorUid: string;
  actorName: string;
  todayYMD: string;
}): Promise<number> {
  const {
    messId,
    messName,
    monthKey,
    monthLabel,
    settings,
    targets,
    actorUid,
    actorName,
    todayYMD,
  } = params;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 0;
  if (!settings.autoEnabled || targets.length === 0) return 0;

  const cleanActorName = actorName.trim().slice(0, 100) || 'ম্যানেজার';
  let sentCount = 0;

  await Promise.all(
    targets.map(async (item) => {
      if (
        item.member.isOffline ||
        !item.member.uid ||
        item.member.dueReminderOptOut === true
      ) {
        return;
      }
      const dueAmt = Math.min(
        SETTLEMENT_CONSTRAINTS.MAX_AMOUNT,
        Math.max(1, roundHalfUpTaka(item.dueAmount))
      );
      const messageText = renderDueReminderMessage({
        template: settings.templateBn,
        memberName: item.member.name,
        messName,
        monthLabel,
        dueAmount: dueAmt,
        paymentNumber: settings.paymentNumber,
      });

      // Deterministic ID per member+month+date prevents duplicates if two tabs load simultaneously
      const logId = `autorem_${monthKey}_${item.member.id}_${todayYMD}`.slice(0, 120);
      try {
        await setDoc(doc(db, 'messes', messId, 'dueReminders', logId), {
          messId,
          monthKey,
          memberId: item.member.id,
          memberUid: item.member.uid,
          memberName: item.member.name.trim().slice(0, 100) || 'সদস্য',
          dueAmount: dueAmt,
          channel: 'auto',
          messageText: messageText.slice(0, 600),
          sentBy: actorUid,
          sentByName: cleanActorName,
          sentAt: serverTimestamp(),
        });
        sentCount += 1;
        await notifyDueReminder({
          messId,
          recipientUid: item.member.uid,
          actorUid,
          monthKey,
          body: messageText,
          isAuto: true,
        });
      } catch {
        // Ignore if deterministic auto-reminder doc already exists (rule blocks overwrite)
      }
    })
  );

  return sentCount;
}
