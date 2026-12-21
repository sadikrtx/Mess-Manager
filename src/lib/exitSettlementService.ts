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
import { getMessMonthRange, getTodayDhakaYMD, isValidYMD } from './dateUtils';
import { normalizeBazarEntryDoc } from './bazarService';
import {
  normalizeDepositDoc,
  normalizeDepositRequestDoc,
  normalizeFixedCostDoc,
} from './financeService';
import { mealEntryKey, type MealEntry, type MealSettings } from './mealEngine';
import { normalizeMealEntryDoc } from './mealService';
import type { MonthRecord } from './monthCloseEngine';
import { normalizeMonthRecordDoc } from './monthCloseService';
import type { MessMember, MessRoom } from './messService';
import { getLivePlanLeaveContext, type PlanLeaveContext } from './planLeaveFineEngine';
import { normalizeBazarBookingDoc } from './bazarBookingService';
import type { BazarBooking } from './bazarBookingEngine';
import { fetchMemberAdvanceSnapshot } from './advanceService';
import {
  computeAdvanceTotalsFromEntries,
  type AdvanceEntry,
  type AdvanceSummary,
} from './advanceEngine';
import { queueAuditLogInBatch } from './auditService';
import { dispatchNotifications } from './notificationService';
import {
  canUndoExitSettlement,
  computeExitSettlementPreview,
  suggestToLetAvailableFrom,
  type ExitSettlementPreview,
  type ExitSettlementRecord,
  type ToLetDraftRecord,
} from './exitSettlementEngine';
import { normalizePlanLeaveFineSnapshot } from './exitSettlementServiceHelpers';
import {
  assertNoActiveMessForUser,
  closeActivePeriodForUserMess,
  fetchUserActiveMessLock,
} from './membershipPeriodService';

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return 0;
}

async function claimCodeExists(code: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'claimCodes', code));
    return snap.exists();
  } catch {
    return false;
  }
}

export function normalizeExitSettlementDoc(
  id: string,
  messId: string,
  data: Record<string, unknown>
): ExitSettlementRecord | null {
  if (typeof data.memberId !== 'string' || !data.memberId) return null;
  if (!isValidYMD(data.leaveDate as string)) return null;
  return {
    id,
    messId,
    memberId: data.memberId,
    memberUid: typeof data.memberUid === 'string' && data.memberUid ? data.memberUid : null,
    memberName: String(data.memberName ?? ''),
    joinDate: isValidYMD(data.joinDate as string)
      ? (data.joinDate as string)
      : (data.leaveDate as string),
    leaveDate: data.leaveDate as string,
    reason: typeof data.reason === 'string' && data.reason ? data.reason : null,
    monthKey: String(data.monthKey ?? ''),
    daysPresent: typeof data.daysPresent === 'number' ? data.daysPresent : 0,
    monthTotalDays: typeof data.monthTotalDays === 'number' ? data.monthTotalDays : 30,
    mealsUpToLeave: typeof data.mealsUpToLeave === 'number' ? data.mealsUpToLeave : 0,
    mealRateUpToToday: typeof data.mealRateUpToToday === 'number' ? data.mealRateUpToToday : 0,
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
    finalNetAmount: typeof data.finalNetAmount === 'number' ? data.finalNetAmount : 0,
    previousRoomId:
      typeof data.previousRoomId === 'string' && data.previousRoomId
        ? data.previousRoomId
        : null,
    previousRoomName:
      typeof data.previousRoomName === 'string' && data.previousRoomName
        ? data.previousRoomName
        : null,
    previousBed: String(data.previousBed ?? ''),
    toLetDraftId:
      typeof data.toLetDraftId === 'string' && data.toLetDraftId
        ? data.toLetDraftId
        : null,
    status: data.status === 'undone' ? 'undone' : 'confirmed',
    confirmedBy: String(data.confirmedBy ?? ''),
    confirmedByName: String(data.confirmedByName ?? ''),
    confirmedAt: (data.confirmedAt as Timestamp | null | undefined) ?? null,
    confirmedAtMs: tsToMs(data.confirmedAt),
    memberConfirmed: data.memberConfirmed === true,
    memberConfirmedBy:
      typeof data.memberConfirmedBy === 'string' && data.memberConfirmedBy
        ? data.memberConfirmedBy
        : null,
    memberConfirmedAt: (data.memberConfirmedAt as Timestamp | null | undefined) ?? null,
    undoneReason:
      typeof data.undoneReason === 'string' && data.undoneReason
        ? data.undoneReason
        : null,
    undoneBy: typeof data.undoneBy === 'string' && data.undoneBy ? data.undoneBy : null,
    undoneByName:
      typeof data.undoneByName === 'string' && data.undoneByName
        ? data.undoneByName
        : null,
    undoneAt: (data.undoneAt as Timestamp | null | undefined) ?? null,
    createdAt: (data.createdAt as Timestamp | null | undefined) ?? null,
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
  };
}

export function normalizeToLetDraftDoc(
  id: string,
  messId: string,
  data: Record<string, unknown>
): ToLetDraftRecord | null {
  if (typeof data.settlementId !== 'string' || !data.settlementId) return null;
  return {
    id,
    messId,
    settlementId: data.settlementId,
    memberId: String(data.memberId ?? ''),
    memberName: String(data.memberName ?? ''),
    roomId: typeof data.roomId === 'string' && data.roomId ? data.roomId : null,
    roomName: typeof data.roomName === 'string' && data.roomName ? data.roomName : null,
    bed: String(data.bed ?? ''),
    monthlyRentEstimate:
      typeof data.monthlyRentEstimate === 'number' ? data.monthlyRentEstimate : null,
    availableFrom: isValidYMD(data.availableFrom as string)
      ? (data.availableFrom as string)
      : getTodayDhakaYMD(),
    title: String(data.title ?? ''),
    note: String(data.note ?? ''),
    status:
      data.status === 'cancelled'
        ? 'cancelled'
        : data.status === 'published'
          ? 'published'
          : 'draft',
    publishedPostId:
      typeof data.publishedPostId === 'string' && data.publishedPostId
        ? data.publishedPostId
        : null,
    createdBy: String(data.createdBy ?? ''),
    createdAt: (data.createdAt as Timestamp | null | undefined) ?? null,
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
  };
}

/**
 * Loads all open-month inputs required to preview a Member Exit Settlement accurately.
 */
export async function loadExitSettlementContext(params: {
  messId: string;
  member: MessMember;
  members: MessMember[];
  rooms: MessRoom[];
  monthStartDay: number;
  mealSettings: MealSettings;
  leaveDate: string;
}): Promise<{
  preview: ExitSettlementPreview;
  advanceSummary: AdvanceSummary | null;
  advanceEntries: AdvanceEntry[];
  futureBookings: BazarBooking[];
  isTargetMonthClosed: boolean;
}> {
  const cleanLeave = isValidYMD(params.leaveDate)
    ? params.leaveDate
    : getTodayDhakaYMD();
  const monthRange = getMessMonthRange(cleanLeave, params.monthStartDay);

  const [
    mealsSnap,
    bazarSnap,
    depositsSnap,
    fixedSnap,
    requestsSnap,
    monthsSnap,
    plansSnap,
    leavesSnap,
    finesSnap,
    bookingsSnap,
    advSnap,
  ] = await Promise.all([
    getDocs(
      query(
        collection(db, 'messes', params.messId, 'meals'),
        where('date', '>=', monthRange.startDate),
        where('date', '<=', monthRange.endDate),
        limit(2000)
      )
    ),
    getDocs(
      query(
        collection(db, 'messes', params.messId, 'bazar'),
        where('date', '<=', monthRange.endDate),
        limit(1500)
      )
    ),
    getDocs(
      query(
        collection(db, 'messes', params.messId, 'deposits'),
        where('date', '<=', monthRange.endDate),
        limit(1500)
      )
    ),
    getDocs(
      query(
        collection(db, 'messes', params.messId, 'fixedCosts'),
        where('monthKey', '<=', monthRange.monthKey),
        limit(600)
      )
    ),
    getDocs(query(collection(db, 'messes', params.messId, 'depositRequests'), limit(200))),
    getDocs(query(collection(db, 'messes', params.messId, 'months'), limit(60))),
    getDocs(query(collection(db, 'messes', params.messId, 'mealPlans'), limit(200))),
    getDocs(query(collection(db, 'messes', params.messId, 'leaves'), limit(200))),
    getDocs(query(collection(db, 'messes', params.messId, 'fines'), limit(200))),
    getDocs(
      query(
        collection(db, 'messes', params.messId, 'bookings'),
        where('date', '>', cleanLeave),
        limit(100)
      )
    ),
    fetchMemberAdvanceSnapshot(params.messId, params.member),
  ]);

  const mealEntriesByKey = new Map<string, MealEntry>();
  for (const d of mealsSnap.docs) {
    const norm = normalizeMealEntryDoc(
      d.id,
      d.data() as Record<string, unknown>,
      params.mealSettings
    );
    if (norm) {
      mealEntriesByKey.set(mealEntryKey(norm.date, norm.memberId), norm);
    }
  }

  const bazarUpToMonth = bazarSnap.docs.map((d) =>
    normalizeBazarEntryDoc(d.id, d.data() as Record<string, unknown>)
  );
  const depositsUpToMonth = depositsSnap.docs.map((d) =>
    normalizeDepositDoc(d.id, d.data() as Record<string, unknown>)
  );
  const fixedCostsUpToMonth = fixedSnap.docs.map((d) =>
    normalizeFixedCostDoc(d.id, d.data() as Record<string, unknown>)
  );
  const depositRequests = requestsSnap.docs.map((d) =>
    normalizeDepositRequestDoc(d.id, d.data() as Record<string, unknown>)
  );

  const monthsByKey = new Map<string, MonthRecord>();
  for (const d of monthsSnap.docs) {
    monthsByKey.set(
      d.id,
      normalizeMonthRecordDoc(d.id, d.data() as Record<string, unknown>)
    );
  }
  const isTargetMonthClosed = monthsByKey.get(monthRange.monthKey)?.status === 'closed';

  const plf = normalizePlanLeaveFineSnapshot(
    params.messId,
    plansSnap.docs,
    leavesSnap.docs,
    finesSnap.docs
  );
  const liveCtx = getLivePlanLeaveContext();
  const planLeaveCtx: PlanLeaveContext = {
    messId: params.messId,
    plans: plf.plans,
    leaves: plf.leaves,
    fines: plf.fines,
    leaveFixedCost:
      liveCtx?.messId === params.messId ? liveCtx.leaveFixedCost : 'count',
    ready: true,
  };

  const memberIds = new Set<string>([params.member.id]);
  if (params.member.previousMemberId) memberIds.add(params.member.previousMemberId);

  const futureBookings = bookingsSnap.docs
    .map((d) => normalizeBazarBookingDoc(d.id, d.data() as Record<string, unknown>))
    .filter(
      (b) =>
        b.status === 'booked' &&
        b.date > cleanLeave &&
        memberIds.has(b.memberId)
    );

  const advTotals = computeAdvanceTotalsFromEntries(advSnap.entries);
  const advanceHeld = advSnap.summary ? advSnap.summary.totalHeld : advTotals.totalHeld;

  const preview = computeExitSettlementPreview({
    member: params.member,
    members: params.members,
    rooms: params.rooms,
    leaveDate: cleanLeave,
    monthStartDay: params.monthStartDay,
    mealSettings: params.mealSettings,
    mealEntriesByKey,
    bazarUpToMonth,
    depositsUpToMonth,
    fixedCostsUpToMonth,
    depositRequests,
    monthsByKey,
    planLeaveCtx,
    advanceHeld,
    cancelledBookingsCount: futureBookings.length,
  });

  return {
    preview,
    advanceSummary: advSnap.summary,
    advanceEntries: advSnap.entries,
    futureBookings,
    isTargetMonthClosed,
  };
}

/**
 * Atomically confirms Member Exit Settlement:
 * - Blocks manager self-exit
 * - Updates member status -> left, leaveDate, frees room/bed, strips helper
 * - Cancels member's future bazar bookings (> leaveDate)
 * - Creates itemized exitSettlements/{id}
 * - Settles held advance to 0 via append-only exit_refund entry (when held > 0)
 * - Auto-creates DRAFT-only To-let card in toLetDrafts/{id} (never published)
 * - Appends auditLog + sends in-app notification
 */
export async function confirmMemberExitSettlement(params: {
  messId: string;
  messName: string;
  inviteCode: string;
  member: MessMember;
  preview: ExitSettlementPreview;
  reason?: string | null;
  advanceSummary: AdvanceSummary | null;
  advanceEntries: AdvanceEntry[];
  futureBookings: BazarBooking[];
  managerUid: string;
  managerName: string;
}): Promise<string> {
  if (params.member.role === 'manager' || params.member.id === params.managerUid) {
    throw new Error('ম্যানেজার নিজে দায়িত্ব হস্তান্তর ছাড়া মেস ছাড়তে পারবেন না।');
  }
  if (params.member.status === 'left') {
    throw new Error('এই সদস্য ইতিমধ্যেই মেস ছেড়ে গেছেন।');
  }

  const cleanLeaveDate = params.preview.leaveDate;
  const cleanReason = (params.reason ?? '').trim().slice(0, 300) || null;
  const memberUid = params.member.uid ?? null;

  const hasClaim =
    params.member.isOffline &&
    params.member.activeClaimCode &&
    (await claimCodeExists(params.member.activeClaimCode));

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

  const realBatch = writeBatch(db);

  realBatch.update(doc(db, 'messes', params.messId, 'members', params.member.id), {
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

  realBatch.update(doc(db, 'messes', params.messId), {
    memberCount: increment(-1),
  });
  realBatch.update(doc(db, 'invites', params.inviteCode), {
    memberCount: increment(-1),
  });

  if (!params.member.isOffline && memberUid) {
    realBatch.update(doc(db, 'users', memberUid, 'memberships', params.messId), {
      status: 'left',
      leaveDate: cleanLeaveDate,
    });
    if (shouldClearLock) {
      realBatch.update(doc(db, 'users', memberUid), {
        activeMessId: null,
      });
    }
  }

  if (hasClaim && params.member.activeClaimCode) {
    realBatch.update(doc(db, 'claimCodes', params.member.activeClaimCode), {
      memberStatus: 'left',
      memberLeaveDate: cleanLeaveDate,
      memberRoomId: null,
      memberBed: '',
    });
  }

  // 3. Cancel future bazar bookings strictly after leaveDate
  for (const bk of params.futureBookings) {
    if (bk.status !== 'booked' || bk.date <= cleanLeaveDate) continue;
    realBatch.update(doc(db, 'messes', params.messId, 'bookings', bk.id), {
      status: 'cancelled',
      cancelledBy: params.managerUid,
      cancelledAt: serverTimestamp(),
      updatedBy: params.managerUid,
      updatedAt: serverTimestamp(),
    });
  }

  // 4. Create Exit Settlement snapshot
  realBatch.set(settlementRef, {
    messId: params.messId,
    memberId: params.member.id,
    memberUid,
    memberName: params.member.name.slice(0, 100),
    joinDate: params.member.joinDate,
    leaveDate: cleanLeaveDate,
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
    previousRoomId: params.preview.previousRoomId,
    previousRoomName: params.preview.previousRoomName,
    previousBed: params.preview.previousBed,
    toLetDraftId: toLetRef.id,
    status: 'confirmed',
    confirmedBy: params.managerUid,
    confirmedByName: params.managerName.slice(0, 100),
    confirmedAt: serverTimestamp(),
    memberConfirmed: false,
    memberConfirmedBy: null,
    memberConfirmedAt: null,
    undoneReason: null,
    undoneBy: null,
    undoneByName: null,
    undoneAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 5. Append exit_refund advance entry if advance held > 0
  if (params.advanceSummary && params.preview.advanceRefundDue > 0) {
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
      reason: cleanReason,
      reversesEntryId: null,
      settlementId: settlementRef.id,
      createdBy: params.managerUid,
      createdByName: params.managerName,
      createdAtMs: Date.now(),
    };
    const nextAdvTotals = computeAdvanceTotalsFromEntries([
      ...params.advanceEntries,
      syntheticExitEntry,
    ]);

    realBatch.set(exitRefundRef, {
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
      reason: cleanReason,
      reversesEntryId: null,
      settlementId: settlementRef.id,
      createdBy: params.managerUid,
      createdByName: params.managerName.slice(0, 100),
      createdAt: serverTimestamp(),
    });

    realBatch.update(
      doc(db, 'messes', params.messId, 'advances', params.advanceSummary.id),
      {
        memberUid,
        memberName: params.member.name.slice(0, 100),
        totalHeld: nextAdvTotals.totalHeld,
        originalAmount: nextAdvTotals.originalAmount,
        refundedTotal: nextAdvTotals.refundedTotal,
        reversedTotal: nextAdvTotals.reversedTotal,
        status: nextAdvTotals.status,
        updatedBy: params.managerUid,
        updatedAt: serverTimestamp(),
      }
    );
  }

  // 6. Auto-create DRAFT To-let card (status === 'draft' only; never auto-published)
  const seatDesc = params.preview.previousRoomName
    ? params.preview.previousBed
      ? `${params.preview.previousRoomName} · বেড ${params.preview.previousBed}`
      : params.preview.previousRoomName
    : 'খালি সিট';
  const availDate = suggestToLetAvailableFrom(
    cleanLeaveDate,
    params.preview.monthRange.endDate
  );

  realBatch.set(toLetRef, {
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
    createdBy: params.managerUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 7. Audit log
  const netTxt =
    params.preview.finalNetAmount >= 0
      ? `ফেরত পাবে ৳${params.preview.finalNetAmount}`
      : `দিতে হবে ৳${Math.abs(params.preview.finalNetAmount)}`;
  queueAuditLogInBatch(realBatch, params.messId, {
    actorUid: params.managerUid,
    actorName: params.managerName,
    actorRole: 'manager',
    type: 'member',
    monthKey: params.preview.monthRange.monthKey,
    memberId: params.member.id,
    text: `${params.member.name} মেস ছেড়েছেন (${cleanLeaveDate}) — ${netTxt}।`,
    after: `leaveDate=${cleanLeaveDate}`,
  });

  try {
    await realBatch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `messes/${params.messId}/exitSettlements/${settlementRef.id}`
    );
  }

  if (!params.member.isOffline && memberUid) {
    void closeActivePeriodForUserMess({
      userId: memberUid,
      messId: params.messId,
      leaveDate: cleanLeaveDate,
    });
  }

  if (memberUid && memberUid !== params.managerUid) {
    void dispatchNotifications([
      {
        userId: memberUid,
        messId: params.messId,
        type: 'member',
        category: 'month',
        titleKey: 'exit_settled',
        title: 'মেস ছাড়ার চূড়ান্ত হিসাব তৈরি হয়েছে',
        body: `${params.messName}-এ আপনার মেস ছাড়ার হিসাব (${cleanLeaveDate}) তৈরি হয়েছে: ${netTxt}।`,
        link: {
          tab: 'more',
          route: `/app/my?mess=${params.messId}`,
          messId: params.messId,
        },
        actorId: params.managerUid,
      },
    ]);
  }

  return settlementRef.id;
}

/**
 * Undoes a confirmed Exit Settlement within 7 days with mandatory written reason.
 * Restores active status, previous room/bed (if room still exists), and held advance balance.
 */
export async function undoMemberExitSettlement(params: {
  messId: string;
  inviteCode: string;
  member: MessMember;
  settlement: ExitSettlementRecord;
  rooms: MessRoom[];
  reason: string;
  managerUid: string;
  managerName: string;
}): Promise<void> {
  const cleanReason = params.reason.trim().slice(0, 300);
  if (cleanReason.length < 2) {
    throw new Error('প্রস্থান বাতিলের কারণ লিখুন।');
  }
  const undoCheck = canUndoExitSettlement(params.settlement);
  if (!undoCheck.allowed) {
    throw new Error('৭ দিনের সময়সীমা পার হয়ে গেছে, তাই প্রস্থান বাতিল করা যাবে না।');
  }

  if (!params.member.isOffline && params.member.uid) {
    await assertNoActiveMessForUser(params.member.uid, params.messId);
  }

  const prevRoomExists = Boolean(
    params.settlement.previousRoomId &&
      params.rooms.some((r) => r.id === params.settlement.previousRoomId)
  );
  const restoredRoomId = prevRoomExists ? params.settlement.previousRoomId : null;
  const restoredBed = prevRoomExists ? params.settlement.previousBed : '';

  const [hasClaim, advSnap] = await Promise.all([
    params.member.isOffline && params.member.activeClaimCode
      ? claimCodeExists(params.member.activeClaimCode)
      : Promise.resolve(false),
    fetchMemberAdvanceSnapshot(params.messId, params.member),
  ]);

  let draftExists = false;
  if (params.settlement.toLetDraftId) {
    try {
      const dSnap = await getDoc(
        doc(db, 'messes', params.messId, 'toLetDrafts', params.settlement.toLetDraftId)
      );
      draftExists = dSnap.exists();
    } catch {
      draftExists = false;
    }
  }

  const batch = writeBatch(db);

  batch.update(
    doc(db, 'messes', params.messId, 'exitSettlements', params.settlement.id),
    {
      status: 'undone',
      undoneReason: cleanReason,
      undoneBy: params.managerUid,
      undoneByName: params.managerName.slice(0, 100),
      undoneAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }
  );

  batch.update(doc(db, 'messes', params.messId, 'members', params.member.id), {
    status: 'active',
    leaveDate: null,
    roomId: restoredRoomId,
    bed: restoredBed,
    joinDate: params.member.joinDate,
    isOffline: params.member.isOffline,
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'messes', params.messId), {
    memberCount: increment(1),
  });
  batch.update(doc(db, 'invites', params.inviteCode), {
    memberCount: increment(1),
  });

  if (hasClaim && params.member.activeClaimCode) {
    batch.update(doc(db, 'claimCodes', params.member.activeClaimCode), {
      memberStatus: 'active',
      memberLeaveDate: null,
      memberRoomId: restoredRoomId,
      memberBed: restoredBed,
    });
  }

  if (draftExists && params.settlement.toLetDraftId) {
    batch.update(
      doc(db, 'messes', params.messId, 'toLetDrafts', params.settlement.toLetDraftId),
      {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      }
    );
  }

  // Restore advance balance if exit settlement refunded it
  if (params.settlement.advanceRefundDue > 0 && advSnap.summary) {
    const exitRefundEntry = advSnap.entries.find(
      (e) => e.type === 'exit_refund' && e.settlementId === params.settlement.id
    );
    if (exitRefundEntry) {
      const revRef = doc(collection(db, 'messes', params.messId, 'advanceEntries'));
      const syntheticRev: AdvanceEntry = {
        id: revRef.id,
        messId: params.messId,
        memberId: advSnap.summary.memberId,
        memberUid: params.member.uid ?? null,
        type: 'reversal',
        amount: exitRefundEntry.amount,
        signedDelta: exitRefundEntry.amount,
        date: getTodayDhakaYMD(),
        method: exitRefundEntry.method,
        trxId: null,
        note: 'প্রস্থান হিসাব বাতিল হওয়ায় জামানত পুনরুদ্ধার',
        reason: cleanReason,
        reversesEntryId: exitRefundEntry.id,
        settlementId: params.settlement.id,
        createdBy: params.managerUid,
        createdByName: params.managerName,
        createdAtMs: Date.now(),
      };
      const restoredTotals = computeAdvanceTotalsFromEntries([
        ...advSnap.entries,
        syntheticRev,
      ]);

      batch.set(revRef, {
        messId: params.messId,
        memberId: advSnap.summary.memberId,
        memberUid: params.member.uid ?? null,
        type: 'reversal',
        amount: exitRefundEntry.amount,
        signedDelta: exitRefundEntry.amount,
        date: getTodayDhakaYMD(),
        method: exitRefundEntry.method,
        trxId: null,
        note: 'প্রস্থান হিসাব বাতিল হওয়ায় জামানত পুনরুদ্ধার',
        reason: cleanReason,
        reversesEntryId: exitRefundEntry.id,
        settlementId: params.settlement.id,
        createdBy: params.managerUid,
        createdByName: params.managerName.slice(0, 100),
        createdAt: serverTimestamp(),
      });

      batch.update(doc(db, 'messes', params.messId, 'advances', advSnap.summary.id), {
        memberUid: params.member.uid ?? null,
        totalHeld: restoredTotals.totalHeld,
        originalAmount: restoredTotals.originalAmount,
        refundedTotal: restoredTotals.refundedTotal,
        reversedTotal: restoredTotals.reversedTotal,
        status: restoredTotals.status,
        updatedBy: params.managerUid,
        updatedAt: serverTimestamp(),
      });
    }
  }

  queueAuditLogInBatch(batch, params.messId, {
    actorUid: params.managerUid,
    actorName: params.managerName,
    actorRole: 'manager',
    type: 'member',
    monthKey: params.settlement.monthKey,
    memberId: params.member.id,
    text: `${params.member.name}-এর মেস ছাড়া বাতিল (Undo) করা হয়েছে — ${cleanReason}`,
    before: 'left',
    after: 'active',
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/exitSettlements/${params.settlement.id}`
    );
  }

  if (params.member.uid && params.member.uid !== params.managerUid) {
    void dispatchNotifications([
      {
        userId: params.member.uid,
        messId: params.messId,
        type: 'member',
        category: 'month',
        titleKey: 'exit_undone',
        title: 'মেস ছাড়ার হিসাব বাতিল করা হয়েছে',
        body: `আপনার মেস ছাড়ার হিসাব বাতিল করে সদস্যপদ পুনরায় সক্রিয় করা হয়েছে। কারণ: ${cleanReason}`,
        link: {
          tab: 'more',
          route: `/app/my?mess=${params.messId}`,
          messId: params.messId,
        },
        actorId: params.managerUid,
      },
    ]);
  }
}

/**
 * Optional member confirmation sign-off ("সদস্য নিশ্চিত করেছেন") — never blocks manager exit.
 */
export async function signOffExitSettlement(params: {
  messId: string;
  settlementId: string;
  memberUid: string;
}): Promise<void> {
  const path = `messes/${params.messId}/exitSettlements/${params.settlementId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'exitSettlements', params.settlementId), {
      memberConfirmed: true,
      memberConfirmedBy: params.memberUid,
      memberConfirmedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeMemberExitSettlements(params: {
  messId: string;
  member: Pick<MessMember, 'id' | 'uid' | 'previousMemberId'>;
  isManager: boolean;
  viewerUid: string;
  onData: (items: ExitSettlementRecord[]) => void;
}): Unsubscribe {
  const { messId, member, isManager, viewerUid, onData } = params;
  const isSelf = Boolean(member.uid && member.uid === viewerUid);
  if (!isManager && !isSelf) {
    onData([]);
    return () => {};
  }

  const buckets = new Map<string, ExitSettlementRecord[]>();
  const emit = () => {
    const merged = new Map<string, ExitSettlementRecord>();
    for (const list of buckets.values()) {
      for (const s of list) merged.set(s.id, s);
    }
    const items = Array.from(merged.values()).sort(
      (a, b) => b.confirmedAtMs - a.confirmedAtMs
    );
    onData(items);
  };

  const unsubs: Unsubscribe[] = [];
  if (isManager) {
    const ids = Array.from(
      new Set([member.id, ...(member.previousMemberId ? [member.previousMemberId] : [])])
    ).slice(0, 10);
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'messes', messId, 'exitSettlements'),
          where('memberId', 'in', ids),
          limit(30)
        ),
        (snap) => {
          const list: ExitSettlementRecord[] = [];
          for (const d of snap.docs) {
            const norm = normalizeExitSettlementDoc(d.id, messId, d.data());
            if (norm) list.push(norm);
          }
          buckets.set('mgr', list);
          emit();
        },
        () => emit()
      )
    );
  } else {
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'messes', messId, 'exitSettlements'),
          where('memberUid', '==', viewerUid),
          limit(30)
        ),
        (snap) => {
          const list: ExitSettlementRecord[] = [];
          for (const d of snap.docs) {
            const norm = normalizeExitSettlementDoc(d.id, messId, d.data());
            if (norm) list.push(norm);
          }
          buckets.set('uid', list);
          emit();
        },
        () => emit()
      )
    );
    if (member.previousMemberId) {
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'messes', messId, 'exitSettlements'),
            where('memberId', '==', member.previousMemberId),
            limit(30)
          ),
          (snap) => {
            const list: ExitSettlementRecord[] = [];
            for (const d of snap.docs) {
              const norm = normalizeExitSettlementDoc(d.id, messId, d.data());
              if (norm) list.push(norm);
            }
            buckets.set('prev', list);
            emit();
          },
          () => emit()
        )
      );
    }
  }

  return () => {
    for (const u of unsubs) u();
  };
}

export function subscribeMessToLetDrafts(
  messId: string,
  enabled: boolean,
  onData: (drafts: ToLetDraftRecord[]) => void
): Unsubscribe {
  if (!enabled) {
    onData([]);
    return () => {};
  }
  return onSnapshot(
    query(collection(db, 'messes', messId, 'toLetDrafts'), limit(50)),
    (snap) => {
      const list: ToLetDraftRecord[] = [];
      for (const d of snap.docs) {
        const norm = normalizeToLetDraftDoc(d.id, messId, d.data());
        if (norm && (norm.status === 'draft' || norm.status === 'published')) {
          list.push(norm);
        }
      }
      list.sort((a, b) => b.availableFrom.localeCompare(a.availableFrom));
      onData(list);
    },
    () => onData([])
  );
}

export async function updateToLetDraft(params: {
  messId: string;
  draftId: string;
  title: string;
  note: string;
  monthlyRentEstimate: number | null;
  availableFrom: string;
  status?: 'draft' | 'published' | 'cancelled';
  publishedPostId?: string | null;
}): Promise<void> {
  const path = `messes/${params.messId}/toLetDrafts/${params.draftId}`;
  try {
    const payload: Record<string, unknown> = {
      title: params.title.trim().slice(0, 160),
      note: params.note.trim().slice(0, 500),
      monthlyRentEstimate: params.monthlyRentEstimate,
      availableFrom: isValidYMD(params.availableFrom)
        ? params.availableFrom
        : getTodayDhakaYMD(),
      status:
        params.status === 'cancelled'
          ? 'cancelled'
          : params.status === 'published'
            ? 'published'
            : 'draft',
      updatedAt: serverTimestamp(),
    };
    if (params.publishedPostId !== undefined) {
      payload.publishedPostId = params.publishedPostId;
    }
    await updateDoc(
      doc(db, 'messes', params.messId, 'toLetDrafts', params.draftId),
      payload
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
