import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { formatShortDayMonth, isValidYMD } from './dateUtils';
import { appendAuditLog } from './auditService';
import { roundTaka } from './bazarEngine';
import {
  BOOKING_CONSTRAINTS,
  buildSingleBookingDocId,
  getManualReminderCooldownRemainingMs,
  type AutoRosterPreviewItem,
  type BazarBooking,
  type BazarBookingStatus,
  type BazarBookingSwap,
  type BookingNudgeRecord,
  type BookingSwapStatus,
  type ReminderCooldownRecord,
} from './bazarBookingEngine';
import { buildMemberLookupById, type MessMember } from './messService';
import {
  getLivePlanLeaveContext,
  isOnApprovedLeave,
} from './planLeaveFineEngine';
import {
  cancelBookingReminderNotifications,
  notifyBazarBookingAssigned,
  notifyBazarBookingCancelled,
  notifyBazarSwapEvent,
  notifyManagerUnbookedNudge,
  notifyManualBazarReminder,
} from './notificationService';

export function normalizeBazarBookingDoc(
  docId: string,
  data: Record<string, unknown>
): BazarBooking {
  const rawStatus = data.status;
  const status: BazarBookingStatus =
    rawStatus === 'done' || rawStatus === 'cancelled' || rawStatus === 'booked'
      ? rawStatus
      : 'booked';

  const est =
    typeof data.estimatedAmount === 'number' &&
    Number.isFinite(data.estimatedAmount) &&
    data.estimatedAmount > 0
      ? roundTaka(data.estimatedAmount)
      : null;

  return {
    id: docId,
    date: typeof data.date === 'string' && isValidYMD(data.date) ? data.date : '',
    memberId: String(data.memberId ?? ''),
    note: typeof data.note === 'string' && data.note.trim() ? data.note.trim() : null,
    estimatedAmount: est,
    status,
    bazarEntryId:
      typeof data.bazarEntryId === 'string' && data.bazarEntryId.trim()
        ? data.bazarEntryId.trim()
        : null,
    lastSwapId:
      typeof data.lastSwapId === 'string' && data.lastSwapId.trim()
        ? data.lastSwapId.trim()
        : null,
    createdBy: String(data.createdBy ?? ''),
    createdAt: (data.createdAt as Timestamp | null | undefined) ?? null,
    updatedBy: String(data.updatedBy ?? ''),
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
    cancelledBy:
      typeof data.cancelledBy === 'string' && data.cancelledBy.trim()
        ? data.cancelledBy.trim()
        : null,
    cancelledAt: (data.cancelledAt as Timestamp | null | undefined) ?? null,
  };
}

export function normalizeBookingSwapDoc(
  docId: string,
  data: Record<string, unknown>
): BazarBookingSwap {
  const rawStatus = data.status;
  const status: BookingSwapStatus =
    rawStatus === 'accepted' ||
    rawStatus === 'rejected' ||
    rawStatus === 'cancelled' ||
    rawStatus === 'pending'
      ? rawStatus
      : 'pending';

  return {
    id: docId,
    fromBookingId: String(data.fromBookingId ?? ''),
    toBookingId: String(data.toBookingId ?? ''),
    fromMemberId: String(data.fromMemberId ?? ''),
    toMemberId: String(data.toMemberId ?? ''),
    fromDate:
      typeof data.fromDate === 'string' && isValidYMD(data.fromDate)
        ? data.fromDate
        : '',
    toDate:
      typeof data.toDate === 'string' && isValidYMD(data.toDate)
        ? data.toDate
        : '',
    status,
    createdBy: String(data.createdBy ?? ''),
    createdAt: (data.createdAt as Timestamp | null | undefined) ?? null,
    decidedBy:
      typeof data.decidedBy === 'string' && data.decidedBy.trim()
        ? data.decidedBy.trim()
        : null,
    decidedAt: (data.decidedAt as Timestamp | null | undefined) ?? null,
  };
}

export function subscribeMessBookings(
  messId: string,
  onData: (items: BazarBooking[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'messes', messId, 'bookings'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => normalizeBazarBookingDoc(d.id, d.data() as Record<string, unknown>))
        .filter((b) => Boolean(b.date));
      onData(list);
    },
    (err) => {
      console.error('Bookings listener error:', err);
      onError?.(err);
    }
  );
}

export async function fetchMessBookings(messId: string): Promise<BazarBooking[]> {
  const path = `messes/${messId}/bookings`;
  try {
    const snap = await getDocs(
      query(collection(db, 'messes', messId, 'bookings'), limit(500))
    );
    return snap.docs
      .map((d) => normalizeBazarBookingDoc(d.id, d.data() as Record<string, unknown>))
      .filter((b) => Boolean(b.date));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeMessBookingSwaps(
  messId: string,
  onData: (items: BazarBookingSwap[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'messes', messId, 'bookingSwaps'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => normalizeBookingSwapDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        });
      onData(list);
    },
    (err) => {
      console.error('Booking swaps listener error:', err);
      onError?.(err);
    }
  );
}

function generateMultiBookingId(dateYMD: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `bk_${dateYMD}_${rand}`;
}

export async function createOrAssignBooking(params: {
  messId: string;
  messName: string;
  date: string;
  memberId: string;
  note?: string | null;
  estimatedAmount?: number | null;
  actorUid: string;
  actorName: string;
  isManager: boolean;
  bookingMultiPerDay: boolean;
  members: readonly MessMember[];
}): Promise<{ id: string; alreadyBookedConflict?: boolean }> {
  const cleanNote = params.note?.trim()
    ? params.note.trim().slice(0, BOOKING_CONSTRAINTS.NOTE_MAX)
    : null;
  const cleanEst =
    typeof params.estimatedAmount === 'number' &&
    Number.isFinite(params.estimatedAmount) &&
    params.estimatedAmount > 0
      ? roundTaka(Math.min(BOOKING_CONSTRAINTS.EST_AMOUNT_MAX, params.estimatedAmount))
      : null;

  const targetMemberId = params.isManager ? params.memberId : params.actorUid;
  const lookup = buildMemberLookupById(params.members);
  const targetMember = lookup.get(targetMemberId);
  const targetName = targetMember?.name ?? 'সদস্য';

  // Prompt 23: warn/block booking a member who is on approved leave that day.
  const planLeaveCtx = getLivePlanLeaveContext();
  if (
    planLeaveCtx &&
    planLeaveCtx.messId === params.messId &&
    isOnApprovedLeave(
      planLeaveCtx.leaves,
      targetMemberId,
      params.date,
      targetMember?.previousMemberId
    )
  ) {
    throw new Error(
      `${targetName} ওই দিন ছুটিতে আছেন — বাজার বুকিং অন্য কাউকে দিন।`
    );
  }

  if (!params.bookingMultiPerDay) {
    const docId = buildSingleBookingDocId(params.date);
    const ref = doc(db, 'messes', params.messId, 'bookings', docId);
    const path = `messes/${params.messId}/bookings/${docId}`;

    try {
      const outcome = await runTransaction(db, async (tx) => {
        const existingSnap = await tx.get(ref);
        if (existingSnap.exists()) {
          const existingData = existingSnap.data();
          if (existingData.status !== 'cancelled') {
            return { conflict: true as const };
          }
          tx.update(ref, {
            memberId: targetMemberId,
            note: cleanNote,
            estimatedAmount: cleanEst,
            status: 'booked',
            bazarEntryId: null,
            lastSwapId: null,
            updatedBy: params.actorUid,
            updatedAt: serverTimestamp(),
            cancelledBy: null,
            cancelledAt: null,
          });
          return { conflict: false as const };
        }

        tx.set(ref, {
          date: params.date,
          memberId: targetMemberId,
          note: cleanNote,
          estimatedAmount: cleanEst,
          status: 'booked',
          bazarEntryId: null,
          lastSwapId: null,
          createdBy: params.actorUid,
          createdAt: serverTimestamp(),
          updatedBy: params.actorUid,
          updatedAt: serverTimestamp(),
          cancelledBy: null,
          cancelledAt: null,
        });
        return { conflict: false as const };
      });

      if (outcome.conflict) {
        return { id: docId, alreadyBookedConflict: true };
      }

      if (params.isManager && targetMemberId !== params.actorUid) {
        void appendAuditLog(params.messId, {
          actorUid: params.actorUid,
          actorName: params.actorName,
          actorRole: 'manager',
          type: 'bazar',
          memberId: targetMemberId,
          text: `${formatShortDayMonth(params.date, 'bn')} তারিখের বাজার বুকিং ${targetName}-কে দিয়েছেন`,
          before: null,
          after: targetName,
        });
        void notifyBazarBookingAssigned({
          messId: params.messId,
          recipientUid: targetMember?.uid,
          actorUid: params.actorUid,
          dateYMD: params.date,
          dateLabel: formatShortDayMonth(params.date, 'bn'),
          bookingId: docId,
          messName: params.messName,
        });
      }

      return { id: docId };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  } else {
    const docId = generateMultiBookingId(params.date);
    const ref = doc(db, 'messes', params.messId, 'bookings', docId);
    const path = `messes/${params.messId}/bookings/${docId}`;
    try {
      const batch = writeBatch(db);
      batch.set(ref, {
        date: params.date,
        memberId: targetMemberId,
        note: cleanNote,
        estimatedAmount: cleanEst,
        status: 'booked',
        bazarEntryId: null,
        lastSwapId: null,
        createdBy: params.actorUid,
        createdAt: serverTimestamp(),
        updatedBy: params.actorUid,
        updatedAt: serverTimestamp(),
        cancelledBy: null,
        cancelledAt: null,
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }

    if (params.isManager && targetMemberId !== params.actorUid) {
      void appendAuditLog(params.messId, {
        actorUid: params.actorUid,
        actorName: params.actorName,
        actorRole: 'manager',
        type: 'bazar',
        memberId: targetMemberId,
        text: `${formatShortDayMonth(params.date, 'bn')} তারিখের বাজার বুকিং ${targetName}-কে দিয়েছেন`,
        before: null,
        after: targetName,
      });
      void notifyBazarBookingAssigned({
        messId: params.messId,
        recipientUid: targetMember?.uid,
        actorUid: params.actorUid,
        dateYMD: params.date,
        dateLabel: formatShortDayMonth(params.date, 'bn'),
        bookingId: docId,
        messName: params.messName,
      });
    }

    return { id: docId };
  }
}

export async function updateBookingDetails(params: {
  messId: string;
  bookingId: string;
  note: string | null;
  estimatedAmount: number | null;
  actorUid: string;
}): Promise<void> {
  const cleanNote = params.note?.trim()
    ? params.note.trim().slice(0, BOOKING_CONSTRAINTS.NOTE_MAX)
    : null;
  const cleanEst =
    typeof params.estimatedAmount === 'number' &&
    Number.isFinite(params.estimatedAmount) &&
    params.estimatedAmount > 0
      ? roundTaka(Math.min(BOOKING_CONSTRAINTS.EST_AMOUNT_MAX, params.estimatedAmount))
      : null;

  const path = `messes/${params.messId}/bookings/${params.bookingId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'bookings', params.bookingId), {
      note: cleanNote,
      estimatedAmount: cleanEst,
      updatedBy: params.actorUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelBooking(params: {
  messId: string;
  messName: string;
  booking: BazarBooking;
  actorUid: string;
  actorName: string;
  isManager: boolean;
  members: readonly MessMember[];
}): Promise<void> {
  const path = `messes/${params.messId}/bookings/${params.booking.id}`;
  const lookup = buildMemberLookupById(params.members);
  const targetMember = lookup.get(params.booking.memberId);
  const targetName = targetMember?.name ?? 'সদস্য';

  try {
    await updateDoc(
      doc(db, 'messes', params.messId, 'bookings', params.booking.id),
      {
        status: 'cancelled',
        cancelledBy: params.actorUid,
        cancelledAt: serverTimestamp(),
        updatedBy: params.actorUid,
        updatedAt: serverTimestamp(),
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  // Cleanup own unread reminder docs if cancelling own booking
  if (targetMember?.uid === params.actorUid) {
    void cancelBookingReminderNotifications({
      uid: params.actorUid,
      bookingId: params.booking.id,
      dateYMD: params.booking.date,
    });
  }

  if (params.isManager) {
    void appendAuditLog(params.messId, {
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: 'manager',
      type: 'bazar',
      memberId: params.booking.memberId,
      text: `${targetName}-এর ${formatShortDayMonth(params.booking.date, 'bn')} তারিখের বাজার বুকিং বাতিল করেছেন`,
      before: 'বুক করা',
      after: 'বাতিল',
    });
    if (targetMember?.uid && targetMember.uid !== params.actorUid) {
      void notifyBazarBookingCancelled({
        messId: params.messId,
        recipientUid: targetMember.uid,
        actorUid: params.actorUid,
        dateYMD: params.booking.date,
        dateLabel: formatShortDayMonth(params.booking.date, 'bn'),
        bookingId: params.booking.id,
        messName: params.messName,
      });
    }
  }
}

/**
 * Links an actual BazarEntry to a booking (status: 'done', bazarEntryId: id).
 */
export async function markBookingDoneWithBazar(params: {
  messId: string;
  bookingId: string;
  bazarEntryId: string;
  actorUid: string;
}): Promise<void> {
  const path = `messes/${params.messId}/bookings/${params.bookingId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'bookings', params.bookingId), {
      status: 'done',
      bazarEntryId: params.bazarEntryId,
      updatedBy: params.actorUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Finds an active 'booked' booking for (memberId, date) and marks it done cleanly.
 */
export async function autoLinkBazarToMatchingBooking(params: {
  messId: string;
  date: string;
  memberId: string;
  bazarEntryId: string;
  actorUid: string;
  members: readonly MessMember[];
}): Promise<void> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'messes', params.messId, 'bookings'),
        where('date', '==', params.date),
        limit(20)
      )
    );
    if (snap.empty) return;
    const lookup = buildMemberLookupById(params.members);
    const targetMember = lookup.get(params.memberId);

    for (const d of snap.docs) {
      const bk = normalizeBazarBookingDoc(d.id, d.data() as Record<string, unknown>);
      if (bk.status !== 'booked') continue;
      const matches =
        bk.memberId === params.memberId ||
        (targetMember &&
          (bk.memberId === targetMember.id ||
            (targetMember.uid && bk.memberId === targetMember.uid) ||
            (targetMember.previousMemberId && bk.memberId === targetMember.previousMemberId)));
      if (matches) {
        await updateDoc(doc(db, 'messes', params.messId, 'bookings', bk.id), {
          status: 'done',
          bazarEntryId: params.bazarEntryId,
          updatedBy: params.actorUid,
          updatedAt: serverTimestamp(),
        });
        break;
      }
    }
  } catch (err) {
    console.debug('Auto-link booking skipped:', err);
  }
}

export async function applyAutoRosterBookings(params: {
  messId: string;
  messName: string;
  plan: readonly AutoRosterPreviewItem[];
  bookingMultiPerDay: boolean;
  existingBookings: readonly BazarBooking[];
  members: readonly MessMember[];
  actorUid: string;
  actorName: string;
}): Promise<number> {
  if (params.plan.length === 0) return 0;

  const cancelledSingleIds = new Set(
    params.existingBookings
      .filter((b) => b.status === 'cancelled')
      .map((b) => b.id)
  );
  const lookup = buildMemberLookupById(params.members);
  const items = params.plan.slice(0, 65);
  const path = `messes/${params.messId}/bookings`;

  try {
    const batch = writeBatch(db);
    const assignedMembers = new Map<string, string[]>();

    for (const item of items) {
      const docId = params.bookingMultiPerDay
        ? generateMultiBookingId(item.date)
        : buildSingleBookingDocId(item.date);
      const ref = doc(db, 'messes', params.messId, 'bookings', docId);

      if (!params.bookingMultiPerDay && cancelledSingleIds.has(docId)) {
        batch.update(ref, {
          memberId: item.memberId,
          note: null,
          estimatedAmount: null,
          status: 'booked',
          bazarEntryId: null,
          lastSwapId: null,
          updatedBy: params.actorUid,
          updatedAt: serverTimestamp(),
          cancelledBy: null,
          cancelledAt: null,
        });
      } else {
        batch.set(ref, {
          date: item.date,
          memberId: item.memberId,
          note: null,
          estimatedAmount: null,
          status: 'booked',
          bazarEntryId: null,
          lastSwapId: null,
          createdBy: params.actorUid,
          createdAt: serverTimestamp(),
          updatedBy: params.actorUid,
          updatedAt: serverTimestamp(),
          cancelledBy: null,
          cancelledAt: null,
        });
      }

      const list = assignedMembers.get(item.memberId) ?? [];
      list.push(item.date);
      assignedMembers.set(item.memberId, list);
    }

    await batch.commit();

    void appendAuditLog(params.messId, {
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: 'manager',
      type: 'bazar',
      text: `ডিউটি রোস্টার থেকে ${items.length} দিনের বাজার বুকিং পূরণ করেছেন`,
      before: null,
      after: `${items.length} দিন`,
    });

    for (const [mId, dates] of assignedMembers.entries()) {
      const member = lookup.get(mId);
      if (member && !member.isOffline && member.uid && member.uid !== params.actorUid) {
        const firstDate = dates[0];
        void notifyBazarBookingAssigned({
          messId: params.messId,
          recipientUid: member.uid,
          actorUid: params.actorUid,
          dateYMD: firstDate,
          dateLabel:
            dates.length > 1
              ? `${formatShortDayMonth(firstDate, 'bn')} সহ ${dates.length} দিন`
              : formatShortDayMonth(firstDate, 'bn'),
          bookingId: params.bookingMultiPerDay
            ? `roster_${firstDate}`
            : buildSingleBookingDocId(firstDate),
          messName: params.messName,
        });
      }
    }

    return items.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function requestBookingSwap(params: {
  messId: string;
  fromBooking: BazarBooking;
  toBooking: BazarBooking;
  actorUid: string;
  actorName: string;
  members: readonly MessMember[];
}): Promise<string> {
  const ref = doc(collection(db, 'messes', params.messId, 'bookingSwaps'));
  const path = `messes/${params.messId}/bookingSwaps/${ref.id}`;

  const payload = {
    fromBookingId: params.fromBooking.id,
    toBookingId: params.toBooking.id,
    fromMemberId: params.fromBooking.memberId,
    toMemberId: params.toBooking.memberId,
    fromDate: params.fromBooking.date,
    toDate: params.toBooking.date,
    status: 'pending' as const,
    createdBy: params.actorUid,
    createdAt: serverTimestamp(),
    decidedBy: null,
    decidedAt: null,
  };

  try {
    const batch = writeBatch(db);
    batch.set(ref, payload);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  const lookup = buildMemberLookupById(params.members);
  const toMember = lookup.get(params.toBooking.memberId);
  void notifyBazarSwapEvent({
    messId: params.messId,
    recipientUid: toMember?.uid,
    actorUid: params.actorUid,
    actorName: params.actorName,
    event: 'requested',
    fromDate: formatShortDayMonth(params.fromBooking.date, 'bn'),
    toDate: formatShortDayMonth(params.toBooking.date, 'bn'),
    swapId: ref.id,
  });

  return ref.id;
}

export async function respondToBookingSwap(params: {
  messId: string;
  swap: BazarBookingSwap;
  decision: 'accepted' | 'rejected' | 'cancelled';
  actorUid: string;
  actorName: string;
  members: readonly MessMember[];
}): Promise<void> {
  const swapRef = doc(db, 'messes', params.messId, 'bookingSwaps', params.swap.id);
  const path = `messes/${params.messId}/bookingSwaps/${params.swap.id}`;

  try {
    const batch = writeBatch(db);
    batch.update(swapRef, {
      status: params.decision,
      decidedBy: params.actorUid,
      decidedAt: serverTimestamp(),
    });

    if (params.decision === 'accepted') {
      const fromRef = doc(db, 'messes', params.messId, 'bookings', params.swap.fromBookingId);
      const toRef = doc(db, 'messes', params.messId, 'bookings', params.swap.toBookingId);

      batch.update(fromRef, {
        memberId: params.swap.toMemberId,
        lastSwapId: params.swap.id,
        updatedBy: params.actorUid,
        updatedAt: serverTimestamp(),
      });
      batch.update(toRef, {
        memberId: params.swap.fromMemberId,
        lastSwapId: params.swap.id,
        updatedBy: params.actorUid,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  const lookup = buildMemberLookupById(params.members);
  const fromMember = lookup.get(params.swap.fromMemberId);
  const toMember = lookup.get(params.swap.toMemberId);

  if (params.decision === 'accepted' || params.decision === 'rejected') {
    void notifyBazarSwapEvent({
      messId: params.messId,
      recipientUid: fromMember?.uid,
      actorUid: params.actorUid,
      actorName: params.actorName,
      event: params.decision,
      fromDate: formatShortDayMonth(params.swap.fromDate, 'bn'),
      toDate: formatShortDayMonth(params.swap.toDate, 'bn'),
      swapId: params.swap.id,
    });
  }

  if (params.decision === 'accepted') {
    void appendAuditLog(params.messId, {
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: fromMember?.role === 'manager' ? 'manager' : 'member',
      type: 'bazar',
      text: `${fromMember?.name ?? 'সদস্য'} (${formatShortDayMonth(params.swap.fromDate, 'bn')}) ও ${toMember?.name ?? 'সদস্য'} (${formatShortDayMonth(params.swap.toDate, 'bn')}) বাজার বুকিং বদল করেছেন`,
      before: `${formatShortDayMonth(params.swap.fromDate, 'bn')} ↔ ${formatShortDayMonth(params.swap.toDate, 'bn')}`,
      after: 'বদল সম্পন্ন',
    });
  }
}

export async function getMemberReminderCooldown(
  messId: string,
  memberId: string
): Promise<ReminderCooldownRecord | null> {
  const path = `messes/${messId}/reminderCooldowns/${memberId}`;
  try {
    const snap = await getDoc(
      doc(db, 'messes', messId, 'reminderCooldowns', memberId)
    );
    if (!snap.exists()) return null;
    const data = snap.data();
    const ts = data.lastSentAt as Timestamp | undefined;
    const lastSentAtMs =
      ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
    return {
      memberId,
      lastSentBy: String(data.lastSentBy ?? ''),
      lastSentAt: ts ?? null,
      lastSentAtMs,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function sendManualBazarReminder(params: {
  messId: string;
  messName: string;
  booking: BazarBooking;
  targetMember: MessMember;
  actorUid: string;
}): Promise<{ ok: boolean; cooldownRemainingMs: number }> {
  if (params.targetMember.isOffline || !params.targetMember.uid) {
    return { ok: false, cooldownRemainingMs: 0 };
  }

  const existing = await getMemberReminderCooldown(
    params.messId,
    params.targetMember.id
  );
  const remaining = getManualReminderCooldownRemainingMs(existing?.lastSentAtMs);
  if (remaining > 0) {
    return { ok: false, cooldownRemainingMs: remaining };
  }

  const ref = doc(
    db,
    'messes',
    params.messId,
    'reminderCooldowns',
    params.targetMember.id
  );
  const path = `messes/${params.messId}/reminderCooldowns/${params.targetMember.id}`;

  try {
    const batch = writeBatch(db);
    if (existing) {
      batch.update(ref, {
        lastSentBy: params.actorUid,
        lastSentAt: serverTimestamp(),
      });
    } else {
      batch.set(ref, {
        memberId: params.targetMember.id,
        lastSentBy: params.actorUid,
        lastSentAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  await notifyManualBazarReminder({
    messId: params.messId,
    recipientUid: params.targetMember.uid,
    actorUid: params.actorUid,
    messName: params.messName,
    dateYMD: params.booking.date,
    dateLabel: formatShortDayMonth(params.booking.date, 'bn'),
    bookingId: params.booking.id,
    note: params.booking.note,
  });

  return { ok: true, cooldownRemainingMs: BOOKING_CONSTRAINTS.MANUAL_REMINDER_COOLDOWN_MS };
}

export async function getTomorrowNudgeStatus(
  messId: string,
  tomorrowYMD: string
): Promise<BookingNudgeRecord | null> {
  const path = `messes/${messId}/bookingNudges/${tomorrowYMD}`;
  try {
    const snap = await getDoc(
      doc(db, 'messes', messId, 'bookingNudges', tomorrowYMD)
    );
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      id: snap.id,
      date: String(data.date ?? tomorrowYMD),
      nudgedByUid: String(data.nudgedByUid ?? ''),
      nudgedByName: String(data.nudgedByName ?? ''),
      createdAt: (data.createdAt as Timestamp | null | undefined) ?? null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function sendUnbookedTomorrowNudge(params: {
  messId: string;
  messName: string;
  tomorrowYMD: string;
  members: MessMember[];
  actorUid: string;
  actorName: string;
}): Promise<{ sent: boolean; alreadyNudged: boolean }> {
  const existing = await getTomorrowNudgeStatus(params.messId, params.tomorrowYMD);
  if (existing) {
    return { sent: false, alreadyNudged: true };
  }

  const ref = doc(db, 'messes', params.messId, 'bookingNudges', params.tomorrowYMD);
  const path = `messes/${params.messId}/bookingNudges/${params.tomorrowYMD}`;

  try {
    const batch = writeBatch(db);
    batch.set(ref, {
      date: params.tomorrowYMD,
      nudgedByUid: params.actorUid,
      nudgedByName: params.actorName.slice(0, 100),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    // Handle concurrent creation cleanly as already nudged if permission/already-exists
    const check = await getTomorrowNudgeStatus(params.messId, params.tomorrowYMD).catch(() => null);
    if (check) {
      return { sent: false, alreadyNudged: true };
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  await notifyManagerUnbookedNudge({
    messId: params.messId,
    members: params.members,
    actorUid: params.actorUid,
    actorName: params.actorName,
    tomorrowYMD: params.tomorrowYMD,
    tomorrowLabel: formatShortDayMonth(params.tomorrowYMD, 'bn'),
    messName: params.messName,
  });

  return { sent: true, alreadyNudged: false };
}
