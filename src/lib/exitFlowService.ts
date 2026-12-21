import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { getTodayDhakaYMD, isValidYMD } from './dateUtils';
import { queueAuditLogInBatch } from './auditService';
import { dispatchNotifications } from './notificationService';
import type { AdvanceEntry, AdvanceSummary } from './advanceEngine';
import { computeAdvanceTotalsFromEntries } from './advanceEngine';
import { fetchMemberAdvanceSnapshot } from './advanceService';
import type { BazarBooking } from './bazarBookingEngine';
import {
  suggestToLetAvailableFrom,
  type ExitSettlementPreview,
} from './exitSettlementEngine';
import { loadExitSettlementContext } from './exitSettlementService';
import {
  buildAutoConfirmAtMs,
  computeExitPaymentSummary,
  DEFAULT_EXIT_AUTO_CONFIRM_DAYS,
  isExitRequestDueForAutoConfirm,
  normalizeExitAutoConfirmDays,
  type ExitRequestRecord,
  type ExitRequestStatus,
} from './exitFlowEngine';
import {
  closeActivePeriodForUserMess,
  fetchUserActiveMessLock,
} from './membershipPeriodService';
import type { MessMember, MessRoom } from './messService';
import type { MealSettings } from './mealEngine';

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return 0;
}

function normalizeExitRequestDoc(
  id: string,
  messId: string,
  data: Record<string, unknown>
): ExitRequestRecord | null {
  const memberId = typeof data.memberId === 'string' ? data.memberId : '';
  const memberUid = typeof data.memberUid === 'string' ? data.memberUid : '';
  const leaveDate = typeof data.leaveDate === 'string' ? data.leaveDate : '';
  if (!memberId || !memberUid || !isValidYMD(leaveDate)) return null;

  const statusRaw = data.status;
  const status: ExitRequestStatus =
    statusRaw === 'returned' ||
    statusRaw === 'confirmed' ||
    statusRaw === 'auto_confirmed' ||
    statusRaw === 'cancelled'
      ? statusRaw
      : 'pending';

  const finalNetAmount =
    typeof data.finalNetAmount === 'number' ? data.finalNetAmount : 0;
  const pay = computeExitPaymentSummary(finalNetAmount);

  return {
    id,
    messId,
    memberId,
    memberUid,
    memberName: String(data.memberName ?? ''),
    joinDate: isValidYMD(data.joinDate as string)
      ? (data.joinDate as string)
      : leaveDate,
    leaveDate,
    reason: typeof data.reason === 'string' && data.reason ? data.reason : null,
    monthKey: String(data.monthKey ?? ''),
    daysPresent: typeof data.daysPresent === 'number' ? data.daysPresent : 0,
    monthTotalDays: typeof data.monthTotalDays === 'number' ? data.monthTotalDays : 30,
    mealsUpToLeave: typeof data.mealsUpToLeave === 'number' ? data.mealsUpToLeave : 0,
    mealRateUpToToday:
      typeof data.mealRateUpToToday === 'number' ? data.mealRateUpToToday : 0,
    mealCost: typeof data.mealCost === 'number' ? data.mealCost : 0,
    fixedShare: typeof data.fixedShare === 'number' ? data.fixedShare : 0,
    fixedProRataNote:
      typeof data.fixedProRataNote === 'string' && data.fixedProRataNote
        ? data.fixedProRataNote
        : null,
    finesTotal: typeof data.finesTotal === 'number' ? data.finesTotal : 0,
    depositsTotal: typeof data.depositsTotal === 'number' ? data.depositsTotal : 0,
    ownBazarTotal: typeof data.ownBazarTotal === 'number' ? data.ownBazarTotal : 0,
    ownFixedPaidTotal:
      typeof data.ownFixedPaidTotal === 'number' ? data.ownFixedPaidTotal : 0,
    carryForward: typeof data.carryForward === 'number' ? data.carryForward : 0,
    monthlyNetBalance:
      typeof data.monthlyNetBalance === 'number' ? data.monthlyNetBalance : 0,
    advanceHeldBefore:
      typeof data.advanceHeldBefore === 'number' ? data.advanceHeldBefore : 0,
    advanceRefundDue:
      typeof data.advanceRefundDue === 'number' ? data.advanceRefundDue : 0,
    finalNetAmount,
    dueAmount:
      typeof data.dueAmount === 'number' ? data.dueAmount : pay.dueAmount,
    paymentStatus: data.paymentStatus === 'due' ? 'due' : pay.paymentStatus,
    previousRoomId:
      typeof data.previousRoomId === 'string' && data.previousRoomId
        ? data.previousRoomId
        : null,
    previousRoomName:
      typeof data.previousRoomName === 'string' && data.previousRoomName
        ? data.previousRoomName
        : null,
    previousBed: String(data.previousBed ?? ''),
    estimatedSeatRent:
      typeof data.estimatedSeatRent === 'number' ? data.estimatedSeatRent : null,
    status,
    autoConfirmDays: normalizeExitAutoConfirmDays(data.autoConfirmDays),
    autoConfirmAt: (data.autoConfirmAt as Timestamp | null | undefined) ?? null,
    autoConfirmAtMs: tsToMs(data.autoConfirmAt),
    managerNote:
      typeof data.managerNote === 'string' && data.managerNote
        ? data.managerNote
        : null,
    settlementId:
      typeof data.settlementId === 'string' && data.settlementId
        ? data.settlementId
        : null,
    requestedBy: String(data.requestedBy ?? memberUid),
    requestedAt: (data.requestedAt as Timestamp | null | undefined) ?? null,
    requestedAtMs: tsToMs(data.requestedAt),
    decidedBy: typeof data.decidedBy === 'string' && data.decidedBy ? data.decidedBy : null,
    decidedByName:
      typeof data.decidedByName === 'string' && data.decidedByName
        ? data.decidedByName
        : null,
    decidedAt: (data.decidedAt as Timestamp | null | undefined) ?? null,
    decidedAtMs: tsToMs(data.decidedAt),
    createdAt: (data.createdAt as Timestamp | null | undefined) ?? null,
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
  };
}

export async function updateMessExitAutoConfirmDays(
  messId: string,
  days: number
): Promise<number> {
  const safeDays = normalizeExitAutoConfirmDays(days);
  try {
    await updateDoc(doc(db, 'messes', messId), {
      exitAutoConfirmDays: safeDays,
    });
    return safeDays;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `messes/${messId}`);
  }
}

export async function createMemberExitRequest(params: {
  messId: string;
  messName: string;
  member: MessMember;
  uid: string;
  preview: ExitSettlementPreview;
  reason?: string;
  autoConfirmDays?: number;
  managerUid?: string | null;
}): Promise<string> {
  if (params.member.status === 'left') {
    throw new Error('আপনি ইতিমধ্যেই এই মেস ছেড়ে গেছেন।');
  }
  const safeDays = normalizeExitAutoConfirmDays(
    params.autoConfirmDays ?? DEFAULT_EXIT_AUTO_CONFIRM_DAYS
  );
  const autoConfirmAt = Timestamp.fromMillis(
    buildAutoConfirmAtMs(Date.now(), safeDays)
  );
  const cleanReason = (params.reason ?? '').trim().slice(0, 300) || null;
  const pay = computeExitPaymentSummary(params.preview.finalNetAmount);

  const reqRef = doc(collection(db, 'messes', params.messId, 'exitRequests'));
  const batch = writeBatch(db);

  batch.set(reqRef, {
    messId: params.messId,
    memberId: params.member.id,
    memberUid: params.uid,
    memberName: params.member.name.slice(0, 100),
    joinDate: params.member.joinDate,
    leaveDate: params.preview.leaveDate,
    reason: cleanReason,
    monthKey: params.preview.monthRange.monthKey,
    daysPresent: params.preview.daysPresent,
    monthTotalDays: params.preview.monthTotalDays,
    mealsUpToLeave: params.preview.mealsUpToLeave,
    mealRateUpToToday: params.preview.mealRateUpToToday ?? 0,
    mealCost: params.preview.mealCost,
    fixedShare: params.preview.fixedShare,
    fixedProRataNote: params.preview.fixedProRataNote,
    finesTotal: params.preview.finesTotal,
    depositsTotal: params.preview.depositsTotal,
    ownBazarTotal: params.preview.ownBazarTotal,
    ownFixedPaidTotal: params.preview.ownFixedPaidTotal,
    carryForward: params.preview.carryForward,
    monthlyNetBalance: params.preview.monthlyNetBalance,
    advanceHeldBefore: params.preview.advanceHeldBefore,
    advanceRefundDue: params.preview.advanceRefundDue,
    finalNetAmount: params.preview.finalNetAmount,
    dueAmount: pay.dueAmount,
    paymentStatus: pay.paymentStatus,
    previousRoomId: params.preview.previousRoomId,
    previousRoomName: params.preview.previousRoomName,
    previousBed: params.preview.previousBed,
    estimatedSeatRent: params.preview.estimatedSeatRent,
    status: 'pending',
    autoConfirmDays: safeDays,
    autoConfirmAt,
    managerNote: null,
    settlementId: null,
    requestedBy: params.uid,
    requestedAt: serverTimestamp(),
    decidedBy: null,
    decidedByName: null,
    decidedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const netLabel =
    params.preview.finalNetAmount >= 0
      ? `ফেরত ৳${Math.round(params.preview.finalNetAmount)}`
      : `বাকি ৳${Math.abs(Math.round(params.preview.finalNetAmount))}`;

  queueAuditLogInBatch(batch, params.messId, {
    actorUid: params.uid,
    actorName: params.member.name,
    actorRole: params.member.role === 'manager' ? 'manager' : 'member',
    type: 'member',
    monthKey: params.preview.monthRange.monthKey,
    memberId: params.member.id,
    text: `${params.member.name} মেস ছাড়ার অনুরোধ পাঠিয়েছেন (${params.preview.leaveDate}) — ${netLabel}।`,
    after: `exitRequest=${reqRef.id}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${params.messId}/exitRequests/${reqRef.id}`
    );
  }

  if (params.managerUid && params.managerUid !== params.uid) {
    void dispatchNotifications([
      {
        userId: params.managerUid,
        messId: params.messId,
        type: 'member',
        category: 'month',
        titleKey: 'exit_requested',
        title: `${params.member.name} মেস ছাড়ার অনুরোধ করেছেন`,
        body: `তারিখ: ${params.preview.leaveDate} • ${netLabel}। ${safeDays} দিনের মধ্যে সিদ্ধান্ত না নিলে স্বয়ংক্রিয়ভাবে নিশ্চিত হবে।`,
        link: {
          tab: 'more',
          route: `/app/members?mess=${params.messId}`,
          messId: params.messId,
        },
        actorId: params.uid,
      },
    ]);
  }

  return reqRef.id;
}

export async function resubmitReturnedExitRequest(params: {
  messId: string;
  requestId: string;
  member: MessMember;
  uid: string;
  preview: ExitSettlementPreview;
  reason?: string;
  autoConfirmDays?: number;
  managerUid?: string | null;
}): Promise<void> {
  const safeDays = normalizeExitAutoConfirmDays(
    params.autoConfirmDays ?? DEFAULT_EXIT_AUTO_CONFIRM_DAYS
  );
  const autoConfirmAt = Timestamp.fromMillis(
    buildAutoConfirmAtMs(Date.now(), safeDays)
  );
  const cleanReason = (params.reason ?? '').trim().slice(0, 300) || null;
  const pay = computeExitPaymentSummary(params.preview.finalNetAmount);

  try {
    await updateDoc(doc(db, 'messes', params.messId, 'exitRequests', params.requestId), {
      leaveDate: params.preview.leaveDate,
      reason: cleanReason,
      monthKey: params.preview.monthRange.monthKey,
      daysPresent: params.preview.daysPresent,
      monthTotalDays: params.preview.monthTotalDays,
      mealsUpToLeave: params.preview.mealsUpToLeave,
      mealRateUpToToday: params.preview.mealRateUpToToday ?? 0,
      mealCost: params.preview.mealCost,
      fixedShare: params.preview.fixedShare,
      fixedProRataNote: params.preview.fixedProRataNote,
      finesTotal: params.preview.finesTotal,
      depositsTotal: params.preview.depositsTotal,
      ownBazarTotal: params.preview.ownBazarTotal,
      ownFixedPaidTotal: params.preview.ownFixedPaidTotal,
      carryForward: params.preview.carryForward,
      monthlyNetBalance: params.preview.monthlyNetBalance,
      advanceHeldBefore: params.preview.advanceHeldBefore,
      advanceRefundDue: params.preview.advanceRefundDue,
      finalNetAmount: params.preview.finalNetAmount,
      dueAmount: pay.dueAmount,
      paymentStatus: pay.paymentStatus,
      previousRoomId: params.preview.previousRoomId,
      previousRoomName: params.preview.previousRoomName,
      previousBed: params.preview.previousBed,
      estimatedSeatRent: params.preview.estimatedSeatRent,
      status: 'pending',
      autoConfirmDays: safeDays,
      autoConfirmAt,
      managerNote: null,
      requestedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/exitRequests/${params.requestId}`
    );
  }

  if (params.managerUid && params.managerUid !== params.uid) {
    void dispatchNotifications([
      {
        userId: params.managerUid,
        messId: params.messId,
        type: 'member',
        category: 'month',
        titleKey: 'exit_requested',
        title: `${params.member.name} সংশোধিত বিদায় অনুরোধ পাঠিয়েছেন`,
        body: `নতুন তারিখ: ${params.preview.leaveDate}`,
        link: {
          tab: 'more',
          route: `/app/members?mess=${params.messId}`,
          messId: params.messId,
        },
        actorId: params.uid,
      },
    ]);
  }
}

export async function cancelMemberExitRequest(params: {
  messId: string;
  requestId: string;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'exitRequests', params.requestId), {
      status: 'cancelled',
      decidedBy: params.actorUid,
      decidedByName: params.actorName.slice(0, 100),
      decidedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/exitRequests/${params.requestId}`
    );
  }
}

export async function returnExitRequestWithReason(params: {
  messId: string;
  request: ExitRequestRecord;
  reason: string;
  managerUid: string;
  managerName: string;
}): Promise<void> {
  const cleanNote = params.reason.trim().slice(0, 300);
  if (cleanNote.length < 2) {
    throw new Error('ফেরত পাঠানোর কারণ বাংলায় লিখুন।');
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'messes', params.messId, 'exitRequests', params.request.id), {
    status: 'returned',
    managerNote: cleanNote,
    decidedBy: params.managerUid,
    decidedByName: params.managerName.slice(0, 100),
    decidedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  queueAuditLogInBatch(batch, params.messId, {
    actorUid: params.managerUid,
    actorName: params.managerName,
    actorRole: 'manager',
    type: 'member',
    monthKey: params.request.monthKey,
    memberId: params.request.memberId,
    text: `${params.request.memberName}-এর বিদায় অনুরোধ সংশোধনের জন্য ফেরত পাঠানো হয়েছে — ${cleanNote}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/exitRequests/${params.request.id}`
    );
  }

  void dispatchNotifications([
    {
      userId: params.request.memberUid,
      messId: params.messId,
      type: 'member',
      category: 'month',
      titleKey: 'exit_returned',
      title: 'আপনার বিদায় অনুরোধ ফেরত পাঠানো হয়েছে',
      body: `কারণ: ${cleanNote}। তারিখ ঠিক করে আবার পাঠাতে পারবেন।`,
      link: {
        tab: 'more',
        route: `/app/more?mess=${params.messId}`,
        messId: params.messId,
      },
      actorId: params.managerUid,
    },
  ]);
}

async function commitExitExecutionBatch(params: {
  messId: string;
  messName: string;
  inviteCode: string;
  member: MessMember;
  preview: ExitSettlementPreview;
  reason: string | null;
  advanceSummary: AdvanceSummary | null;
  advanceEntries: AdvanceEntry[];
  futureBookings: BazarBooking[];
  actorUid: string;
  actorName: string;
  requestToClose?: {
    id: string;
    nextStatus: 'confirmed' | 'auto_confirmed';
  };
  isLastActiveMember: boolean;
}): Promise<string> {
  const cleanLeaveDate = params.preview.leaveDate;
  const memberUid = params.member.uid ?? null;
  const isAuto = params.requestToClose?.nextStatus === 'auto_confirmed';
  const isSelfActor = memberUid === params.actorUid;

  let shouldClearLock = false;
  if (!params.member.isOffline && memberUid) {
    try {
      const lock = await fetchUserActiveMessLock(memberUid);
      shouldClearLock = lock.activeMessId === params.messId;
    } catch {
      shouldClearLock = false;
    }
  }

  const settlementRef = doc(collection(db, 'messes', params.messId, 'exitSettlements'));
  const toLetRef = doc(collection(db, 'messes', params.messId, 'toLetDrafts'));
  const batch = writeBatch(db);

  // 1. Mark member left & free seat/room
  batch.update(doc(db, 'messes', params.messId, 'members', params.member.id), {
    status: 'left',
    leaveDate: cleanLeaveDate,
    roomId: null,
    bed: '',
    joinDate: params.member.joinDate,
    isOffline: params.member.isOffline,
    isHelper: false,
    helperAssignedBy: null,
    helperAssignedAt: null,
    updatedAt: serverTimestamp(),
  });

  // 2. Update mess memberCount (and mark mess বন্ধ if last active member left!)
  if (params.isLastActiveMember) {
    batch.update(doc(db, 'messes', params.messId), {
      memberCount: increment(-1),
      inviteEnabled: false,
      closed: true,
      closedAt: serverTimestamp(),
      closedReason: 'last_member_left',
    });
  } else {
    batch.update(doc(db, 'messes', params.messId), {
      memberCount: increment(-1),
    });
  }

  if (params.inviteCode) {
    batch.update(doc(db, 'invites', params.inviteCode), {
      memberCount: increment(-1),
    });
  }

  // 3. Update user membership pointer + release one-active-mess lock
  if (!params.member.isOffline && memberUid) {
    batch.update(doc(db, 'users', memberUid, 'memberships', params.messId), {
      status: 'left',
      leaveDate: cleanLeaveDate,
    });
    if (shouldClearLock) {
      batch.update(doc(db, 'users', memberUid), {
        activeMessId: null,
      });
    }
  }

  // 4. Cancel future bazar bookings (only manager/self permissions allow)
  if (!isSelfActor || params.isLastActiveMember) {
    for (const bk of params.futureBookings) {
      if (bk.status !== 'booked' || bk.date <= cleanLeaveDate) continue;
      batch.update(doc(db, 'messes', params.messId, 'bookings', bk.id), {
        status: 'cancelled',
        cancelledBy: params.actorUid,
        cancelledAt: serverTimestamp(),
        updatedBy: params.actorUid,
        updatedAt: serverTimestamp(),
      });
    }
  }

  // 5. Write Exit Settlement snapshot (unpaid due never traps member!)
  batch.set(settlementRef, {
    messId: params.messId,
    memberId: params.member.id,
    memberUid,
    memberName: params.member.name.slice(0, 100),
    joinDate: params.member.joinDate,
    leaveDate: cleanLeaveDate,
    reason: params.reason,
    monthKey: params.preview.monthRange.monthKey,
    daysPresent: params.preview.daysPresent,
    monthTotalDays: params.preview.monthTotalDays,
    mealsUpToLeave: params.preview.mealsUpToLeave,
    mealRateUpToToday: params.preview.mealRateUpToToday ?? 0,
    mealCost: params.preview.mealCost,
    fixedShare: params.preview.fixedShare,
    fixedProRataNote: params.preview.fixedProRataNote,
    finesTotal: params.preview.finesTotal,
    depositsTotal: params.preview.depositsTotal,
    ownBazarTotal: params.preview.ownBazarTotal,
    ownFixedPaidTotal: params.preview.ownFixedPaidTotal,
    carryForward: params.preview.carryForward,
    monthlyNetBalance: params.preview.monthlyNetBalance,
    advanceHeldBefore: params.preview.advanceHeldBefore,
    advanceRefundDue: params.preview.advanceRefundDue,
    finalNetAmount: params.preview.finalNetAmount,
    previousRoomId: params.preview.previousRoomId,
    previousRoomName: params.preview.previousRoomName,
    previousBed: params.preview.previousBed,
    toLetDraftId: !isSelfActor ? toLetRef.id : null,
    exitRequestId: params.requestToClose?.id ?? null,
    status: 'confirmed',
    confirmedBy: params.actorUid,
    confirmedByName: params.actorName.slice(0, 100),
    confirmedAt: serverTimestamp(),
    memberConfirmed: isSelfActor,
    memberConfirmedBy: isSelfActor ? params.actorUid : null,
    memberConfirmedAt: isSelfActor ? serverTimestamp() : null,
    undoneReason: null,
    undoneBy: null,
    undoneByName: null,
    undoneAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 6. Settle advance held -> 0 if manager confirming (or last member manager)
  if (
    (!isSelfActor || params.member.role === 'manager') &&
    params.advanceSummary &&
    params.preview.advanceRefundDue > 0
  ) {
    const exitRefundRef = doc(collection(db, 'messes', params.messId, 'advanceEntries'));
    const refundAmt = params.preview.advanceRefundDue;
    const syntheticExitEntry: AdvanceEntry = {
      id: exitRefundRef.id,
      messId: params.messId,
      memberId: params.advanceSummary.memberId,
      memberUid,
      type: 'exit_refund',
      amount: refundAmt,
      signedDelta: -refundAmt,
      date: cleanLeaveDate,
      method: 'cash',
      trxId: null,
      note: 'মেস ছাড়ার চূড়ান্ত হিসাবের সাথে ফেরত',
      reason: params.reason,
      reversesEntryId: null,
      settlementId: settlementRef.id,
      createdBy: params.actorUid,
      createdByName: params.actorName,
      createdAtMs: Date.now(),
    };
    const nextAdvTotals = computeAdvanceTotalsFromEntries([
      ...params.advanceEntries,
      syntheticExitEntry,
    ]);

    batch.set(exitRefundRef, {
      messId: params.messId,
      memberId: params.advanceSummary.memberId,
      memberUid,
      type: 'exit_refund',
      amount: refundAmt,
      signedDelta: -refundAmt,
      date: cleanLeaveDate,
      method: 'cash',
      trxId: null,
      note: 'মেস ছাড়ার চূড়ান্ত হিসাবের সাথে ফেরত',
      reason: params.reason,
      reversesEntryId: null,
      settlementId: settlementRef.id,
      createdBy: params.actorUid,
      createdByName: params.actorName.slice(0, 100),
      createdAt: serverTimestamp(),
    });

    batch.update(
      doc(db, 'messes', params.messId, 'advances', params.advanceSummary.id),
      {
        memberUid,
        memberName: params.member.name.slice(0, 100),
        totalHeld: nextAdvTotals.totalHeld,
        originalAmount: nextAdvTotals.originalAmount,
        refundedTotal: nextAdvTotals.refundedTotal,
        reversedTotal: nextAdvTotals.reversedTotal,
        status: nextAdvTotals.status,
        updatedBy: params.actorUid,
        updatedAt: serverTimestamp(),
      }
    );
  }

  // 7. Auto-create unpublished To-Let draft when manager confirms exit
  if (!isSelfActor && !params.isLastActiveMember) {
    const seatDesc = params.preview.previousRoomName
      ? params.preview.previousBed
        ? `${params.preview.previousRoomName} · বেড ${params.preview.previousBed}`
        : params.preview.previousRoomName
      : 'খালি সিট';
    const availDate = suggestToLetAvailableFrom(
      cleanLeaveDate,
      params.preview.monthRange.endDate
    );
    batch.set(toLetRef, {
      messId: params.messId,
      settlementId: settlementRef.id,
      memberId: params.member.id,
      memberName: params.member.name.slice(0, 100),
      roomId: params.preview.previousRoomId,
      roomName: params.preview.previousRoomName,
      bed: params.preview.previousBed ?? '',
      monthlyRentEstimate: params.preview.estimatedSeatRent,
      availableFrom: availDate,
      title: `${params.messName}: ${seatDesc} খালি আছে (খসড়া)`.slice(0, 160),
      note: `${params.member.name} মেস ছাড়ার পর সিটটি খালি হয়েছে। প্রকাশের আগে তথ্য যাচাই করে নিন।`,
      status: 'draft',
      createdBy: params.actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 8. Close the exitRequest doc if driven by a member exit request
  if (params.requestToClose) {
    batch.update(
      doc(db, 'messes', params.messId, 'exitRequests', params.requestToClose.id),
      {
        status: params.requestToClose.nextStatus,
        settlementId: settlementRef.id,
        decidedBy: params.actorUid,
        decidedByName: isAuto
          ? 'স্বয়ংক্রিয় নিশ্চিতকরণ'
          : params.actorName.slice(0, 100),
        decidedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }
    );
  }

  // 9. Audit log
  const netTxt =
    params.preview.finalNetAmount >= 0
      ? `ফেরত পাবে ৳${Math.round(params.preview.finalNetAmount)}`
      : `বাকি আছে ৳${Math.abs(Math.round(params.preview.finalNetAmount))}`;
  queueAuditLogInBatch(batch, params.messId, {
    actorUid: params.actorUid,
    actorName: isAuto ? 'সিস্টেম (Auto-confirm)' : params.actorName,
    actorRole: params.member.role === 'manager' || !isSelfActor ? 'manager' : 'member',
    type: 'member',
    monthKey: params.preview.monthRange.monthKey,
    memberId: params.member.id,
    text: params.isLastActiveMember
      ? `${params.member.name} (শেষ সদস্য) মেস ছেড়েছেন (${cleanLeaveDate}) — মেস বন্ধ (আর্কাইভ) করা হয়েছে, ${netTxt}।`
      : isAuto
        ? `${params.member.name}-এর বিদায় অনুরোধ সময়সীমা শেষে স্বয়ংক্রিয়ভাবে নিশ্চিত হয়েছে (${cleanLeaveDate}) — ${netTxt}।`
        : `${params.member.name}-এর বিদায় অনুরোধ নিশ্চিত হয়েছে (${cleanLeaveDate}) — ${netTxt}।`,
    after: `leaveDate=${cleanLeaveDate}${params.isLastActiveMember ? ',closed=true' : ''}`,
  });

  await batch.commit();

  if (!params.member.isOffline && memberUid) {
    await closeActivePeriodForUserMess({
      userId: memberUid,
      messId: params.messId,
      leaveDate: cleanLeaveDate,
    });
  }

  return settlementRef.id;
}

export async function confirmExitRequestByManager(params: {
  messId: string;
  messName: string;
  inviteCode: string;
  request: ExitRequestRecord;
  members: MessMember[];
  rooms: MessRoom[];
  monthStartDay: number;
  mealSettings: MealSettings;
  managerUid: string;
  managerName: string;
}): Promise<string> {
  const member = params.members.find((m) => m.id === params.request.memberId);
  if (!member) {
    throw new Error('সদস্যটি মেসে পাওয়া যায়নি।');
  }
  const activeCount = params.members.filter((m) => m.status === 'active').length;
  const ctx = await loadExitSettlementContext({
    messId: params.messId,
    member,
    members: params.members,
    rooms: params.rooms,
    monthStartDay: params.monthStartDay,
    mealSettings: params.mealSettings,
    leaveDate: params.request.leaveDate,
  });

  const settlementId = await commitExitExecutionBatch({
    messId: params.messId,
    messName: params.messName,
    inviteCode: params.inviteCode,
    member,
    preview: ctx.preview,
    reason: params.request.reason,
    advanceSummary: ctx.advanceSummary,
    advanceEntries: ctx.advanceEntries,
    futureBookings: ctx.futureBookings,
    actorUid: params.managerUid,
    actorName: params.managerName,
    requestToClose: { id: params.request.id, nextStatus: 'confirmed' },
    isLastActiveMember: activeCount <= 1,
  });

  const netTxt =
    ctx.preview.finalNetAmount >= 0
      ? `ফেরত পাবে ৳${Math.round(ctx.preview.finalNetAmount)}`
      : `বাকি আছে ৳${Math.abs(Math.round(ctx.preview.finalNetAmount))}`;

  void dispatchNotifications([
    {
      userId: params.request.memberUid,
      messId: params.messId,
      type: 'member',
      category: 'month',
      titleKey: 'exit_confirmed',
      title: 'আপনার বিদায় অনুরোধ নিশ্চিত হয়েছে',
      body: `${params.messName} (${params.request.leaveDate}) — ${netTxt}। আর্কাইভ থেকে সব তথ্য দেখতে পারবেন।`,
      link: {
        tab: 'more',
        route: `/app/archive/${params.messId}`,
        messId: params.messId,
      },
      actorId: params.managerUid,
    },
  ]);

  return settlementId;
}

export async function confirmLastMemberSelfExit(params: {
  messId: string;
  messName: string;
  inviteCode: string;
  member: MessMember;
  members: MessMember[];
  rooms: MessRoom[];
  monthStartDay: number;
  mealSettings: MealSettings;
  leaveDate: string;
  reason?: string;
}): Promise<string> {
  const activeMembers = params.members.filter((m) => m.status === 'active');
  if (activeMembers.length > 1) {
    throw new Error('অন্যান্য সক্রিয় সদস্য আছেন। আগে দায়িত্ব হস্তান্তর বা অনুরোধ পাঠান।');
  }
  const ctx = await loadExitSettlementContext({
    messId: params.messId,
    member: params.member,
    members: params.members,
    rooms: params.rooms,
    monthStartDay: params.monthStartDay,
    mealSettings: params.mealSettings,
    leaveDate: params.leaveDate,
  });

  return commitExitExecutionBatch({
    messId: params.messId,
    messName: params.messName,
    inviteCode: params.inviteCode,
    member: params.member,
    preview: ctx.preview,
    reason: (params.reason ?? '').trim().slice(0, 300) || null,
    advanceSummary: ctx.advanceSummary,
    advanceEntries: ctx.advanceEntries,
    futureBookings: ctx.futureBookings,
    actorUid: params.member.uid ?? params.member.id,
    actorName: params.member.name,
    isLastActiveMember: true,
  });
}

/**
 * Checks pending exitRequests and auto-confirms any whose autoConfirmAt deadline has passed.
 * Firestore rules strictly validate `request.time >= exc().autoConfirmAt` so it cannot run early.
 */
export async function processDueExitAutoConfirms(params: {
  messId: string;
  messName: string;
  inviteCode: string;
  requests: ReadonlyArray<ExitRequestRecord>;
  members: MessMember[];
  rooms: MessRoom[];
  monthStartDay: number;
  mealSettings: MealSettings;
  actorUid: string;
  actorName: string;
  managerUid?: string | null;
}): Promise<number> {
  const nowMs = Date.now();
  const due = params.requests.filter((r) => isExitRequestDueForAutoConfirm(r, nowMs));
  let processed = 0;

  for (const req of due) {
    const member = params.members.find((m) => m.id === req.memberId);
    if (!member || member.status !== 'active') continue;
    try {
      const activeCount = params.members.filter((m) => m.status === 'active').length;
      const ctx = await loadExitSettlementContext({
        messId: params.messId,
        member,
        members: params.members,
        rooms: params.rooms,
        monthStartDay: params.monthStartDay,
        mealSettings: params.mealSettings,
        leaveDate: req.leaveDate,
      });

      await commitExitExecutionBatch({
        messId: params.messId,
        messName: params.messName,
        inviteCode: params.inviteCode,
        member,
        preview: ctx.preview,
        reason: req.reason,
        advanceSummary: ctx.advanceSummary,
        advanceEntries: ctx.advanceEntries,
        futureBookings: ctx.futureBookings,
        actorUid: params.actorUid,
        actorName: params.actorName,
        requestToClose: { id: req.id, nextStatus: 'auto_confirmed' },
        isLastActiveMember: activeCount <= 1,
      });

      const netTxt =
        ctx.preview.finalNetAmount >= 0
          ? `ফেরত পাবে ৳${Math.round(ctx.preview.finalNetAmount)}`
          : `বাকি আছে ৳${Math.abs(Math.round(ctx.preview.finalNetAmount))}`;

      const targets = [
        {
          userId: req.memberUid,
          messId: params.messId,
          type: 'member' as const,
          category: 'month' as const,
          titleKey: 'exit_auto_confirmed',
          title: 'আপনার বিদায় স্বয়ংক্রিয়ভাবে নিশ্চিত হয়েছে',
          body: `${params.messName} (${req.leaveDate}) — ${netTxt}।`,
          link: {
            tab: 'more' as const,
            route: `/app/archive/${params.messId}`,
            messId: params.messId,
          },
          actorId: params.actorUid,
        },
      ];
      if (params.managerUid && params.managerUid !== req.memberUid) {
        targets.push({
          userId: params.managerUid,
          messId: params.messId,
          type: 'member' as const,
          category: 'month' as const,
          titleKey: 'exit_auto_confirmed',
          title: `${req.memberName}-এর বিদায় স্বয়ংক্রিয়ভাবে নিশ্চিত হয়েছে`,
          body: `নির্ধারিত ${req.autoConfirmDays} দিন পেরিয়ে যাওয়ায় বিদায় সম্পন্ন হয়েছে (${netTxt})।`,
          link: {
            tab: 'more' as const,
            route: `/app/members?mess=${params.messId}`,
            messId: params.messId,
          },
          actorId: params.actorUid,
        });
      }
      void dispatchNotifications(targets);
      processed += 1;
    } catch (err) {
      console.warn('Auto-confirm exit skipped (may not be due on server yet):', err);
    }
  }
  return processed;
}

export function subscribeMessExitRequests(params: {
  messId: string;
  isManager: boolean;
  viewerUid: string;
  onData: (items: ExitRequestRecord[]) => void;
}): Unsubscribe {
  const { messId, isManager, viewerUid, onData } = params;
  const q = isManager
    ? query(collection(db, 'messes', messId, 'exitRequests'), limit(50))
    : query(
        collection(db, 'messes', messId, 'exitRequests'),
        where('memberUid', '==', viewerUid),
        limit(20)
      );

  return onSnapshot(
    q,
    (snap) => {
      const items: ExitRequestRecord[] = [];
      for (const d of snap.docs) {
        const norm = normalizeExitRequestDoc(d.id, messId, d.data());
        if (norm) items.push(norm);
      }
      items.sort((a, b) => b.requestedAtMs - a.requestedAtMs);
      onData(items);
    },
    (err) => {
      console.warn('Could not subscribe exitRequests:', err);
      onData([]);
    }
  );
}

export async function fetchMessExitRequestsOnce(params: {
  messId: string;
  viewerUid: string;
  isManager: boolean;
}): Promise<ExitRequestRecord[]> {
  try {
    const q = params.isManager
      ? query(collection(db, 'messes', params.messId, 'exitRequests'), limit(50))
      : query(
          collection(db, 'messes', params.messId, 'exitRequests'),
          where('memberUid', '==', params.viewerUid),
          limit(20)
        );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => normalizeExitRequestDoc(d.id, params.messId, d.data()))
      .filter((x): x is ExitRequestRecord => x !== null)
      .sort((a, b) => b.requestedAtMs - a.requestedAtMs);
  } catch {
    return [];
  }
}

export async function verifyMessClosedStatus(messId: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'messes', messId));
    return snap.exists() && snap.data().closed === true;
  } catch {
    return false;
  }
}

export function getDefaultExitLeaveDate(joinDate: string): string {
  const today = getTodayDhakaYMD();
  return today < joinDate ? joinDate : today;
}
