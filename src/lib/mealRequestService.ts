import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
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
import {
  formatShortDayMonth,
  getMessMonthKey,
  isValidYMD,
} from './dateUtils';
import { queueAuditLogInBatch } from './auditService';
import {
  getMemberEligibilityForDate,
  MAX_GUESTS_PER_MEAL,
  MEAL_LABELS,
  mealEntryKey,
  resolveMemberDayMeal,
  type MealEntry,
  type MealGuests,
  type MealSettings,
  type MealType,
} from './mealEngine';
import { fetchMealsForRange, saveMealEntry } from './mealService';
import {
  buildMealEntriesForApprovedRequest,
  evaluateMealRequestApprovalPolicy,
  evaluateSurveyReplyCutoffMode,
  getMealRequestTypeLabel,
  getSurveyReminderCooldownRemainingMs,
  isMealRequestExpiredByAge,
  isRangeRequestType,
  MEAL_REQUEST_CONSTRAINTS,
  validateMealRequestInput,
  type MealRequest,
  type MealRequestStatus,
  type MealRequestType,
  type MealSurvey,
  type MealSurveyReply,
} from './mealRequestEngine';
import type { MessMember } from './messService';
import type { MonthRecord } from './monthCloseEngine';
import {
  cancelSurveyReminderNotifications,
  notifyMealRequestDecision,
  notifyMealRequestExpired,
  notifyMealRequestSubmitted,
  notifyMealSurveyReminder,
  notifyMealSurveyStarted,
} from './notificationService';

function normalizeRequestType(val: unknown): MealRequestType {
  if (
    val === 'on' ||
    val === 'off' ||
    val === 'guest' ||
    val === 'range_on' ||
    val === 'range_off'
  ) {
    return val;
  }
  return 'on';
}

function normalizeRequestStatus(val: unknown): MealRequestStatus {
  if (
    val === 'pending' ||
    val === 'approved' ||
    val === 'rejected' ||
    val === 'cancelled' ||
    val === 'expired'
  ) {
    return val;
  }
  return 'pending';
}

function normalizeMealsList(val: unknown): MealType[] {
  if (!Array.isArray(val)) return [];
  const valid: MealType[] = [];
  for (const item of val) {
    if (
      (item === 'breakfast' || item === 'lunch' || item === 'dinner') &&
      !valid.includes(item)
    ) {
      valid.push(item);
    }
  }
  return valid;
}

function clampGuestCount(val: unknown): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Math.min(MAX_GUESTS_PER_MEAL, Math.max(0, Math.round(val)));
}

export function normalizeMealRequestDoc(
  docId: string,
  data: Record<string, unknown>
): MealRequest {
  const createdAt = (data.createdAt as Timestamp | null | undefined) ?? null;
  const createdAtMs =
    createdAt && typeof createdAt.toMillis === 'function' ? createdAt.toMillis() : 0;

  return {
    id: docId,
    memberId: String(data.memberId ?? ''),
    memberName: String(data.memberName ?? ''),
    requesterUid: String(data.requesterUid ?? ''),
    requesterName: String(data.requesterName ?? ''),
    type: normalizeRequestType(data.type),
    startDate: typeof data.startDate === 'string' && isValidYMD(data.startDate) ? data.startDate : '',
    endDate: typeof data.endDate === 'string' && isValidYMD(data.endDate) ? data.endDate : '',
    meals: normalizeMealsList(data.meals),
    guestCount: clampGuestCount(data.guestCount),
    reason: typeof data.reason === 'string' && data.reason.trim() ? data.reason.trim() : null,
    status: normalizeRequestStatus(data.status),
    autoApproved: data.autoApproved === true,
    decidedBy: typeof data.decidedBy === 'string' && data.decidedBy ? data.decidedBy : null,
    decidedByName:
      typeof data.decidedByName === 'string' && data.decidedByName ? data.decidedByName : null,
    decidedAt: (data.decidedAt as Timestamp | null | undefined) ?? null,
    rejectReason:
      typeof data.rejectReason === 'string' && data.rejectReason.trim()
        ? data.rejectReason.trim()
        : null,
    createdAt,
    createdAtMs,
  };
}

function normalizeSurveyReply(uid: string, raw: unknown): MealSurveyReply | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const rawGuests =
    d.guests && typeof d.guests === 'object' ? (d.guests as Record<string, unknown>) : {};
  const repliedAt = (d.repliedAt as Timestamp | null | undefined) ?? null;
  const repliedAtMs =
    repliedAt && typeof repliedAt.toMillis === 'function' ? repliedAt.toMillis() : 0;

  return {
    memberId: typeof d.memberId === 'string' && d.memberId ? d.memberId : uid,
    breakfast: Boolean(d.breakfast),
    lunch: Boolean(d.lunch),
    dinner: Boolean(d.dinner),
    guests: {
      breakfast: clampGuestCount(rawGuests.breakfast),
      lunch: clampGuestCount(rawGuests.lunch),
      dinner: clampGuestCount(rawGuests.dinner),
    },
    repliedAt,
    repliedAtMs,
    viaRequestId:
      typeof d.viaRequestId === 'string' && d.viaRequestId ? d.viaRequestId : null,
  };
}

export function normalizeMealSurveyDoc(
  docId: string,
  data: Record<string, unknown>
): MealSurvey {
  const createdAt = (data.createdAt as Timestamp | null | undefined) ?? null;
  const createdAtMs =
    createdAt && typeof createdAt.toMillis === 'function' ? createdAt.toMillis() : 0;
  const lastReminderAt = (data.lastReminderAt as Timestamp | null | undefined) ?? null;
  const lastReminderAtMs =
    lastReminderAt && typeof lastReminderAt.toMillis === 'function'
      ? lastReminderAt.toMillis()
      : 0;

  const rawReplies =
    data.replies && typeof data.replies === 'object'
      ? (data.replies as Record<string, unknown>)
      : {};
  const replies: Record<string, MealSurveyReply> = {};
  for (const [uid, val] of Object.entries(rawReplies)) {
    const parsed = normalizeSurveyReply(uid, val);
    if (parsed) replies[uid] = parsed;
  }

  return {
    id: docId,
    date: typeof data.date === 'string' && isValidYMD(data.date) ? data.date : docId,
    createdBy: String(data.createdBy ?? ''),
    createdByName: String(data.createdByName ?? ''),
    autoTriggered: data.autoTriggered === true,
    createdAt,
    createdAtMs,
    lastReminderAt,
    lastReminderAtMs,
    lastReminderBy:
      typeof data.lastReminderBy === 'string' && data.lastReminderBy
        ? data.lastReminderBy
        : null,
    replies,
  };
}

export function subscribeMessMealRequests(
  messId: string,
  onData: (items: MealRequest[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messes', messId, 'mealRequests'),
    orderBy('createdAt', 'desc'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => normalizeMealRequestDoc(d.id, d.data() as Record<string, unknown>))
        .filter((r) => Boolean(r.startDate));
      onData(list);
    },
    (err) => {
      console.error('MealRequests listener error:', err);
      onError?.(err);
    }
  );
}

export async function fetchPendingMealRequests(messId: string): Promise<MealRequest[]> {
  const path = `messes/${messId}/mealRequests`;
  try {
    const q = query(
      collection(db, 'messes', messId, 'mealRequests'),
      where('status', '==', 'pending'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => normalizeMealRequestDoc(d.id, d.data() as Record<string, unknown>))
      .filter((r) => Boolean(r.startDate));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeMessSurveys(
  messId: string,
  onData: (items: MealSurvey[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'messes', messId, 'surveys'), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => normalizeMealSurveyDoc(d.id, d.data() as Record<string, unknown>))
        .filter((s) => isValidYMD(s.date))
        .sort((a, b) => b.date.localeCompare(a.date));
      onData(list);
    },
    (err) => {
      console.error('MealSurveys listener error:', err);
      onError?.(err);
    }
  );
}

export async function fetchMealSurveyByDate(
  messId: string,
  dateYMD: string
): Promise<MealSurvey | null> {
  const path = `messes/${messId}/surveys/${dateYMD}`;
  try {
    const snap = await getDoc(doc(db, 'messes', messId, 'surveys', dateYMD));
    if (!snap.exists()) return null;
    return normalizeMealSurveyDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

function buildRequestSummaryText(params: {
  type: MealRequestType;
  startDate: string;
  endDate: string;
  meals: MealType[];
  guestCount: number;
}): string {
  const slotsLabel = params.meals.map((m) => MEAL_LABELS[m].full).join('/');
  const datePart = isRangeRequestType(params.type)
    ? `${formatShortDayMonth(params.startDate, 'bn')}–${formatShortDayMonth(params.endDate, 'bn')}`
    : formatShortDayMonth(params.startDate, 'bn');
  const typeLabel = getMealRequestTypeLabel(params.type, 'bn', params.guestCount);
  return `${datePart} · ${slotsLabel} (${typeLabel})`;
}

export async function submitMealRequest(params: {
  messId: string;
  type: MealRequestType;
  startDate: string;
  endDate: string;
  meals: MealType[];
  guestCount: number;
  reason: string | null;
  targetMember: MessMember;
  requesterMemberId: string;
  requesterUid: string;
  requesterName: string;
  isManager: boolean;
  actorRole?: 'manager' | 'member';
  members: MessMember[];
  settings: MealSettings;
  monthStartDay: number;
  monthsByKey: ReadonlyMap<string, MonthRecord>;
  clock: { todayYMD: string; nowHHMM: string };
}): Promise<{
  request: MealRequest;
  writtenEntries: MealEntry[];
  autoApproved: boolean;
}> {
  const effectiveEnd = isRangeRequestType(params.type) ? params.endDate : params.startDate;
  const cleanMeals = params.meals.filter(
    (m) => m !== 'breakfast' || params.settings.breakfastEnabled
  );
  const cleanGuestCount =
    params.type === 'guest'
      ? Math.min(MAX_GUESTS_PER_MEAL, Math.max(1, Math.round(params.guestCount)))
      : 0;
  const cleanReason = params.reason?.trim()
    ? params.reason.trim().slice(0, MEAL_REQUEST_CONSTRAINTS.REASON_MAX)
    : null;

  const validation = validateMealRequestInput({
    type: params.type,
    startDate: params.startDate,
    endDate: effectiveEnd,
    meals: cleanMeals,
    guestCount: cleanGuestCount,
    targetMember: params.targetMember,
    isManager: params.isManager,
    settings: params.settings,
    monthStartDay: params.monthStartDay,
    monthsByKey: params.monthsByKey,
    todayYMD: params.clock.todayYMD,
  });

  if (!validation.ok) {
    throw new Error(validation.errorBn ?? 'অনুরোধ তথ্য সঠিক নয়।');
  }

  const policy = evaluateMealRequestApprovalPolicy({
    type: params.type,
    startDate: params.startDate,
    endDate: effectiveEnd,
    meals: cleanMeals,
    guestCount: cleanGuestCount,
    targetMemberId: params.targetMember.id,
    requesterMemberId: params.requesterMemberId,
    isManager: params.isManager,
    settings: params.settings,
    clock: params.clock,
  });

  const reqRef = doc(collection(db, 'messes', params.messId, 'mealRequests'));
  const summaryText = buildRequestSummaryText({
    type: params.type,
    startDate: params.startDate,
    endDate: effectiveEnd,
    meals: cleanMeals,
    guestCount: cleanGuestCount,
  });

  if (policy.autoApprove) {
    const existingList = await fetchMealsForRange(
      params.messId,
      params.startDate,
      effectiveEnd,
      params.settings
    );
    const existingMap = new Map<string, MealEntry>();
    for (const item of existingList) {
      existingMap.set(mealEntryKey(item.date, item.memberId), item);
    }

    const entriesToWrite = buildMealEntriesForApprovedRequest({
      request: {
        memberId: params.targetMember.id,
        type: params.type,
        startDate: params.startDate,
        endDate: effectiveEnd,
        meals: cleanMeals,
        guestCount: cleanGuestCount,
      },
      targetMember: params.targetMember,
      settings: params.settings,
      existingEntriesByKey: existingMap,
      actorUid: params.requesterUid,
      monthStartDay: params.monthStartDay,
      monthsByKey: params.monthsByKey,
    });

    if (entriesToWrite.length === 0) {
      throw new Error('নির্বাচিত তারিখে কোনো কার্যকর মিল পরিবর্তন পাওয়া যায়নি।');
    }

    const batch = writeBatch(db);
    for (const entry of entriesToWrite) {
      batch.set(doc(db, 'messes', params.messId, 'meals', entry.id), {
        date: entry.date,
        memberId: entry.memberId,
        breakfast: entry.breakfast,
        lunch: entry.lunch,
        dinner: entry.dinner,
        guests: entry.guests,
        weightsUsed: entry.weightsUsed,
        totalWeight: entry.totalWeight,
        updatedBy: params.requesterUid,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(reqRef, {
      memberId: params.targetMember.id,
      memberName: params.targetMember.name,
      requesterUid: params.requesterUid,
      requesterName: params.requesterName,
      type: params.type,
      startDate: params.startDate,
      endDate: effectiveEnd,
      meals: cleanMeals,
      guestCount: cleanGuestCount,
      reason: cleanReason,
      status: 'approved',
      autoApproved: true,
      decidedBy: params.requesterUid,
      decidedByName: params.requesterName,
      decidedAt: serverTimestamp(),
      rejectReason: null,
      createdAt: serverTimestamp(),
    });

    const resolvedActorRole = params.actorRole ?? (params.isManager ? 'manager' : 'member');
    const helperPrefix =
      params.isManager && resolvedActorRole === 'member' ? '[সহকারী] ' : '';
    queueAuditLogInBatch(batch, params.messId, {
      actorUid: params.requesterUid,
      actorName: params.requesterName,
      actorRole: resolvedActorRole,
      type: 'meal',
      monthKey: getMessMonthKey(params.startDate, params.monthStartDay),
      memberId: params.targetMember.id,
      text: `${helperPrefix}${params.targetMember.name}-এর মিল অনুরোধ স্বয়ংক্রিয়ভাবে অনুমোদিত হয়েছে: ${summaryText} (অনুরোধকারী: ${params.requesterName})`,
      before: null,
      after: summaryText,
    });

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `messes/${params.messId}/mealRequests/${reqRef.id}`
      );
    }

    if (
      params.targetMember.uid &&
      params.targetMember.uid !== params.requesterUid &&
      !params.targetMember.isOffline
    ) {
      void notifyMealRequestDecision({
        messId: params.messId,
        recipientUids: [params.targetMember.uid],
        actorUid: params.requesterUid,
        approved: true,
        summaryText,
        requestId: reqRef.id,
      });
    }

    const request: MealRequest = {
      id: reqRef.id,
      memberId: params.targetMember.id,
      memberName: params.targetMember.name,
      requesterUid: params.requesterUid,
      requesterName: params.requesterName,
      type: params.type,
      startDate: params.startDate,
      endDate: effectiveEnd,
      meals: cleanMeals,
      guestCount: cleanGuestCount,
      reason: cleanReason,
      status: 'approved',
      autoApproved: true,
      decidedBy: params.requesterUid,
      decidedByName: params.requesterName,
      decidedAt: null,
      rejectReason: null,
      createdAt: null,
      createdAtMs: Date.now(),
    };

    return { request, writtenEntries: entriesToWrite, autoApproved: true };
  }

  // Pending manager approval path
  const batch = writeBatch(db);
  batch.set(reqRef, {
    memberId: params.targetMember.id,
    memberName: params.targetMember.name,
    requesterUid: params.requesterUid,
    requesterName: params.requesterName,
    type: params.type,
    startDate: params.startDate,
    endDate: effectiveEnd,
    meals: cleanMeals,
    guestCount: cleanGuestCount,
    reason: cleanReason,
    status: 'pending',
    autoApproved: false,
    decidedBy: null,
    decidedByName: null,
    decidedAt: null,
    rejectReason: null,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${params.messId}/mealRequests/${reqRef.id}`
    );
  }

  void notifyMealRequestSubmitted({
    messId: params.messId,
    members: params.members,
    actorUid: params.requesterUid,
    actorName: params.requesterName,
    targetMemberName: params.targetMember.name,
    summaryText,
    requestId: reqRef.id,
  });

  const request: MealRequest = {
    id: reqRef.id,
    memberId: params.targetMember.id,
    memberName: params.targetMember.name,
    requesterUid: params.requesterUid,
    requesterName: params.requesterName,
    type: params.type,
    startDate: params.startDate,
    endDate: effectiveEnd,
    meals: cleanMeals,
    guestCount: cleanGuestCount,
    reason: cleanReason,
    status: 'pending',
    autoApproved: false,
    decidedBy: null,
    decidedByName: null,
    decidedAt: null,
    rejectReason: null,
    createdAt: null,
    createdAtMs: Date.now(),
  };

  return { request, writtenEntries: [], autoApproved: false };
}

export async function cancelMealRequest(params: {
  messId: string;
  requestId: string;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const path = `messes/${params.messId}/mealRequests/${params.requestId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'mealRequests', params.requestId), {
      status: 'cancelled',
      decidedBy: params.actorUid,
      decidedByName: params.actorName,
      decidedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rejectMealRequest(params: {
  messId: string;
  request: MealRequest;
  rejectReason: string | null;
  actorUid: string;
  actorName: string;
  actorRole?: 'manager' | 'member';
  monthStartDay: number;
}): Promise<void> {
  const cleanReject = params.rejectReason?.trim()
    ? params.rejectReason.trim().slice(0, MEAL_REQUEST_CONSTRAINTS.REJECT_REASON_MAX)
    : null;
  const summaryText = buildRequestSummaryText({
    type: params.request.type,
    startDate: params.request.startDate,
    endDate: params.request.endDate,
    meals: params.request.meals,
    guestCount: params.request.guestCount,
  });

  const batch = writeBatch(db);
  batch.update(doc(db, 'messes', params.messId, 'mealRequests', params.request.id), {
    status: 'rejected',
    decidedBy: params.actorUid,
    decidedByName: params.actorName,
    decidedAt: serverTimestamp(),
    rejectReason: cleanReject,
  });

  const role = params.actorRole ?? 'manager';
  const helperPrefix = role === 'member' ? '[সহকারী] ' : '';

  queueAuditLogInBatch(batch, params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: role,
    type: 'meal',
    monthKey: getMessMonthKey(params.request.startDate, params.monthStartDay),
    memberId: params.request.memberId,
    text: `${helperPrefix}${params.request.memberName}-এর মিল অনুরোধ বাতিল করেছেন ${role === 'member' ? 'সহ-ম্যানেজার' : 'ম্যানেজার'} ${params.actorName}: ${summaryText} (অনুরোধকারী: ${params.request.requesterName})`,
    before: 'অপেক্ষমাণ',
    after: cleanReject ? `বাতিল (${cleanReject})` : 'বাতিল',
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/mealRequests/${params.request.id}`
    );
  }

  const recipientUids = Array.from(
    new Set([params.request.memberId, params.request.requesterUid])
  );
  void notifyMealRequestDecision({
    messId: params.messId,
    recipientUids,
    actorUid: params.actorUid,
    approved: false,
    summaryText: cleanReject ? `${summaryText} — ${cleanReject}` : summaryText,
    requestId: params.request.id,
  });
}

export async function approveMealRequestsBatch(params: {
  messId: string;
  requests: MealRequest[];
  membersById: ReadonlyMap<string, MessMember>;
  settings: MealSettings;
  monthStartDay: number;
  monthsByKey: ReadonlyMap<string, MonthRecord>;
  actorUid: string;
  actorName: string;
  actorRole?: 'manager' | 'member';
}): Promise<{ approvedCount: number; writtenEntries: MealEntry[] }> {
  const pendingReqs = params.requests.filter((r) => r.status === 'pending');
  if (pendingReqs.length === 0) {
    return { approvedCount: 0, writtenEntries: [] };
  }

  let minDate = pendingReqs[0].startDate;
  let maxDate = pendingReqs[0].endDate;
  for (const r of pendingReqs) {
    if (r.startDate < minDate) minDate = r.startDate;
    if (r.endDate > maxDate) maxDate = r.endDate;
  }

  const existingList = await fetchMealsForRange(
    params.messId,
    minDate,
    maxDate,
    params.settings
  );
  const workingEntries = new Map<string, MealEntry>();
  for (const e of existingList) {
    workingEntries.set(mealEntryKey(e.date, e.memberId), e);
  }

  interface PreparedApproval {
    req: MealRequest;
    targetMember: MessMember;
    entries: MealEntry[];
    summaryText: string;
  }

  const prepared: PreparedApproval[] = [];
  for (const req of pendingReqs) {
    const targetMember = params.membersById.get(req.memberId);
    if (!targetMember) continue;

    const entries = buildMealEntriesForApprovedRequest({
      request: req,
      targetMember,
      settings: params.settings,
      existingEntriesByKey: workingEntries,
      actorUid: params.actorUid,
      monthStartDay: params.monthStartDay,
      monthsByKey: params.monthsByKey,
    });

    if (entries.length === 0) continue;

    // Update workingEntries so chained requests for the same member/date stack cleanly
    for (const written of entries) {
      workingEntries.set(mealEntryKey(written.date, written.memberId), written);
    }

    prepared.push({
      req,
      targetMember,
      entries,
      summaryText: buildRequestSummaryText({
        type: req.type,
        startDate: req.startDate,
        endDate: req.endDate,
        meals: req.meals,
        guestCount: req.guestCount,
      }),
    });
  }

  if (prepared.length === 0) {
    throw new Error('অনুমোদনের উপযোগী কোনো খোলা মাসের এন্ট্রি পাওয়া যায়নি।');
  }

  // Commit atomically (chunking strictly per full request under 440 ops if very large)
  const MAX_BATCH_OPS = 440;
  let currentBatch = writeBatch(db);
  let currentOps = 0;

  const commitBatch = async (b: ReturnType<typeof writeBatch>) => {
    try {
      await b.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `messes/${params.messId}/mealRequests`);
    }
  };

  const allWrittenEntries: MealEntry[] = [];
  const summaryByMemberUid = new Map<
    string,
    { count: number; latestSummary: string; latestReqId: string }
  >();

  for (const item of prepared) {
    const neededOps = item.entries.length + 2; // meals + mealRequest + auditLog
    if (currentOps > 0 && currentOps + neededOps > MAX_BATCH_OPS) {
      await commitBatch(currentBatch);
      currentBatch = writeBatch(db);
      currentOps = 0;
    }

    for (const entry of item.entries) {
      currentBatch.set(doc(db, 'messes', params.messId, 'meals', entry.id), {
        date: entry.date,
        memberId: entry.memberId,
        breakfast: entry.breakfast,
        lunch: entry.lunch,
        dinner: entry.dinner,
        guests: entry.guests,
        weightsUsed: entry.weightsUsed,
        totalWeight: entry.totalWeight,
        updatedBy: params.actorUid,
        updatedAt: serverTimestamp(),
      });
      allWrittenEntries.push(entry);
    }

    currentBatch.update(
      doc(db, 'messes', params.messId, 'mealRequests', item.req.id),
      {
        status: 'approved',
        decidedBy: params.actorUid,
        decidedByName: params.actorName,
        decidedAt: serverTimestamp(),
        rejectReason: null,
      }
    );

    const approveRole = params.actorRole ?? 'manager';
    const approvePrefix = approveRole === 'member' ? '[সহকারী] ' : '';
    queueAuditLogInBatch(currentBatch, params.messId, {
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: approveRole,
      type: 'meal',
      monthKey: getMessMonthKey(item.req.startDate, params.monthStartDay),
      memberId: item.req.memberId,
      text: `${approvePrefix}${item.targetMember.name}-এর মিল অনুরোধ অনুমোদন করেছেন ${approveRole === 'member' ? 'সহ-ম্যানেজার' : 'ম্যানেজার'} ${params.actorName}: ${item.summaryText} (অনুরোধকারী: ${item.req.requesterName})`,
      before: 'অপেক্ষমাণ',
      after: `অনুমোদিত (${item.summaryText})`,
    });

    currentOps += neededOps;

    const recipients = new Set<string>();
    if (item.targetMember.uid && !item.targetMember.isOffline) {
      recipients.add(item.targetMember.uid);
    }
    if (item.req.requesterUid) {
      recipients.add(item.req.requesterUid);
    }
    for (const rUid of recipients) {
      if (rUid === params.actorUid) continue;
      const prev = summaryByMemberUid.get(rUid);
      summaryByMemberUid.set(rUid, {
        count: (prev?.count ?? 0) + 1,
        latestSummary: item.summaryText,
        latestReqId: item.req.id,
      });
    }
  }

  if (currentOps > 0) {
    await commitBatch(currentBatch);
  }

  // Send 1 summary notification per affected member
  await Promise.all(
    Array.from(summaryByMemberUid.entries()).map(([recipientUid, info]) => {
      const body =
        info.count === 1
          ? info.latestSummary
          : `${info.count}টি মিল অনুরোধ অনুমোদিত হয়েছে (সর্বশেষ: ${info.latestSummary})`;
      return notifyMealRequestDecision({
        messId: params.messId,
        recipientUids: [recipientUid],
        actorUid: params.actorUid,
        approved: true,
        summaryText: body,
        requestId: info.latestReqId,
      });
    })
  );

  return { approvedCount: prepared.length, writtenEntries: allWrittenEntries };
}

export async function expireStaleMealRequests(params: {
  messId: string;
  requests: MealRequest[];
  autoExpireEnabled: boolean;
  todayYMD: string;
  actorUid: string;
}): Promise<number> {
  if (!params.autoExpireEnabled) return 0;
  const stale = params.requests.filter((r) =>
    isMealRequestExpiredByAge(r, params.todayYMD, params.autoExpireEnabled)
  );
  if (stale.length === 0) return 0;

  const chunk = stale.slice(0, 200);
  const batch = writeBatch(db);
  for (const r of chunk) {
    batch.update(doc(db, 'messes', params.messId, 'mealRequests', r.id), {
      status: 'expired',
      decidedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    console.warn('Auto-expire meal requests skipped:', error);
    return 0;
  }

  await Promise.all(
    chunk.map((r) =>
      notifyMealRequestExpired({
        messId: params.messId,
        recipientUid: r.requesterUid || r.memberId,
        actorUid: params.actorUid,
        summaryText: buildRequestSummaryText({
          type: r.type,
          startDate: r.startDate,
          endDate: r.endDate,
          meals: r.meals,
          guestCount: r.guestCount,
        }),
        requestId: r.id,
      })
    )
  );

  return chunk.length;
}

export async function startMealSurvey(params: {
  messId: string;
  messName: string;
  dateYMD: string;
  autoTriggered: boolean;
  actorUid: string;
  actorName: string;
  members: MessMember[];
}): Promise<{ survey: MealSurvey; alreadyExisted: boolean }> {
  const ref = doc(db, 'messes', params.messId, 'surveys', params.dateYMD);
  let alreadyExisted = false;
  let existingData: Record<string, unknown> | null = null;

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists()) {
        alreadyExisted = true;
        existingData = snap.data() as Record<string, unknown>;
        return;
      }
      tx.set(ref, {
        date: params.dateYMD,
        createdBy: params.actorUid,
        createdByName: params.actorName,
        autoTriggered: params.autoTriggered,
        createdAt: serverTimestamp(),
        lastReminderAt: null,
        lastReminderBy: null,
        replies: {},
      });
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${params.messId}/surveys/${params.dateYMD}`
    );
  }

  if (!alreadyExisted) {
    void notifyMealSurveyStarted({
      messId: params.messId,
      messName: params.messName,
      dateYMD: params.dateYMD,
      dateLabel: formatShortDayMonth(params.dateYMD, 'bn'),
      members: params.members,
      actorUid: params.actorUid,
      autoTriggered: params.autoTriggered,
    });
  }

  if (existingData) {
    return {
      survey: normalizeMealSurveyDoc(params.dateYMD, existingData),
      alreadyExisted: true,
    };
  }

  return {
    survey: {
      id: params.dateYMD,
      date: params.dateYMD,
      createdBy: params.actorUid,
      createdByName: params.actorName,
      autoTriggered: params.autoTriggered,
      createdAt: null,
      createdAtMs: Date.now(),
      lastReminderAt: null,
      lastReminderAtMs: 0,
      lastReminderBy: null,
      replies: {},
    },
    alreadyExisted: false,
  };
}

export async function submitMealSurveyReply(params: {
  messId: string;
  surveyDate: string;
  targetMember: MessMember;
  breakfast: boolean;
  lunch: boolean;
  dinner: boolean;
  guests: MealGuests;
  settings: MealSettings;
  monthStartDay: number;
  monthsByKey: ReadonlyMap<string, MonthRecord>;
  existingEntry: MealEntry | undefined;
  actorUid: string;
  actorName: string;
  members: MessMember[];
  isManager: boolean;
  clock: { todayYMD: string; nowHHMM: string };
}): Promise<{
  viaRequestId: string | null;
  autoApproved: boolean;
  savedEntry: MealEntry | null;
}> {
  const monthKey = getMessMonthKey(params.surveyDate, params.monthStartDay);
  if (params.monthsByKey.get(monthKey)?.status === 'closed') {
    throw new Error('বন্ধ মাসের জন্য মিল জরিপে উত্তর দেওয়া যাবে না।');
  }

  if (getMemberEligibilityForDate(params.targetMember, params.surveyDate) !== 'eligible') {
    throw new Error('এই তারিখে আপনি মিলের জন্য সক্রিয় নন।');
  }

  const safeBreakfast = params.settings.breakfastEnabled ? Boolean(params.breakfast) : false;
  const safeLunch = Boolean(params.lunch);
  const safeDinner = Boolean(params.dinner);
  const safeGuests: MealGuests = {
    breakfast: params.settings.breakfastEnabled ? clampGuestCount(params.guests.breakfast) : 0,
    lunch: clampGuestCount(params.guests.lunch),
    dinner: clampGuestCount(params.guests.dinner),
  };

  const cutoffInfo = evaluateSurveyReplyCutoffMode({
    surveyDate: params.surveyDate,
    settings: params.settings,
    clock: params.clock,
  });

  const canWriteDirect = params.isManager || cutoffInfo.directAllowed;
  const surveyRef = doc(db, 'messes', params.messId, 'surveys', params.surveyDate);

  if (canWriteDirect) {
    const saved = await saveMealEntry({
      messId: params.messId,
      date: params.surveyDate,
      memberId: params.targetMember.id,
      breakfast: safeBreakfast,
      lunch: safeLunch,
      dinner: safeDinner,
      guests: safeGuests,
      settings: params.settings,
      actorUid: params.actorUid,
    });

    try {
      await updateDoc(surveyRef, {
        [`replies.${params.actorUid}`]: {
          memberId: params.targetMember.id,
          breakfast: safeBreakfast,
          lunch: safeLunch,
          dinner: safeDinner,
          guests: safeGuests,
          repliedAt: serverTimestamp(),
          viaRequestId: null,
        },
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `messes/${params.messId}/surveys/${params.surveyDate}`
      );
    }

    void cancelSurveyReminderNotifications({
      messId: params.messId,
      dateYMD: params.surveyDate,
      uid: params.actorUid,
    });

    return { viaRequestId: null, autoApproved: true, savedEntry: saved };
  }

  // After cutoff for regular member: compare with current resolved state
  const current = resolveMemberDayMeal(
    params.targetMember,
    params.surveyDate,
    params.existingEntry,
    params.settings
  );

  const turnedOnSlots: MealType[] = [];
  const turnedOffSlots: MealType[] = [];
  const guestDeltaSlots: { meal: MealType; delta: number }[] = [];

  const checkSlot = (meal: MealType, nextOn: boolean, nextGuests: number) => {
    if (nextOn !== current[meal]) {
      if (nextOn) turnedOnSlots.push(meal);
      else turnedOffSlots.push(meal);
    }
    const delta = nextGuests - current.guests[meal];
    if (delta > 0) {
      guestDeltaSlots.push({ meal, delta });
    }
  };

  if (params.settings.breakfastEnabled) {
    checkSlot('breakfast', safeBreakfast, safeGuests.breakfast);
  }
  checkSlot('lunch', safeLunch, safeGuests.lunch);
  checkSlot('dinner', safeDinner, safeGuests.dinner);

  const createdReqIds: string[] = [];
  let anyAutoApproved = true;

  if (turnedOnSlots.length > 0) {
    const res = await submitMealRequest({
      messId: params.messId,
      type: 'on',
      startDate: params.surveyDate,
      endDate: params.surveyDate,
      meals: turnedOnSlots,
      guestCount: 0,
      reason: 'দৈনিক মিল জরিপের উত্তর (সময় শেষে)',
      targetMember: params.targetMember,
      requesterMemberId: params.targetMember.id,
      requesterUid: params.actorUid,
      requesterName: params.actorName,
      isManager: false,
      members: params.members,
      settings: params.settings,
      monthStartDay: params.monthStartDay,
      monthsByKey: params.monthsByKey,
      clock: params.clock,
    });
    createdReqIds.push(res.request.id);
    if (!res.autoApproved) anyAutoApproved = false;
  }

  if (turnedOffSlots.length > 0) {
    const res = await submitMealRequest({
      messId: params.messId,
      type: 'off',
      startDate: params.surveyDate,
      endDate: params.surveyDate,
      meals: turnedOffSlots,
      guestCount: 0,
      reason: 'দৈনিক মিল জরিপের উত্তর (সময় শেষে)',
      targetMember: params.targetMember,
      requesterMemberId: params.targetMember.id,
      requesterUid: params.actorUid,
      requesterName: params.actorName,
      isManager: false,
      members: params.members,
      settings: params.settings,
      monthStartDay: params.monthStartDay,
      monthsByKey: params.monthsByKey,
      clock: params.clock,
    });
    createdReqIds.push(res.request.id);
    if (!res.autoApproved) anyAutoApproved = false;
  }

  for (const g of guestDeltaSlots) {
    const res = await submitMealRequest({
      messId: params.messId,
      type: 'guest',
      startDate: params.surveyDate,
      endDate: params.surveyDate,
      meals: [g.meal],
      guestCount: g.delta,
      reason: 'দৈনিক মিল জরিপের অতিথি মিল',
      targetMember: params.targetMember,
      requesterMemberId: params.targetMember.id,
      requesterUid: params.actorUid,
      requesterName: params.actorName,
      isManager: false,
      members: params.members,
      settings: params.settings,
      monthStartDay: params.monthStartDay,
      monthsByKey: params.monthsByKey,
      clock: params.clock,
    });
    createdReqIds.push(res.request.id);
    if (!res.autoApproved) anyAutoApproved = false;
  }

  const primaryRequestId = createdReqIds[0] ?? null;
  try {
    await updateDoc(surveyRef, {
      [`replies.${params.actorUid}`]: {
        memberId: params.targetMember.id,
        breakfast: safeBreakfast,
        lunch: safeLunch,
        dinner: safeDinner,
        guests: safeGuests,
        repliedAt: serverTimestamp(),
        viaRequestId: anyAutoApproved ? null : primaryRequestId,
      },
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/surveys/${params.surveyDate}`
    );
  }

  void cancelSurveyReminderNotifications({
    messId: params.messId,
    dateYMD: params.surveyDate,
    uid: params.actorUid,
  });

  return {
    viaRequestId: anyAutoApproved ? null : primaryRequestId,
    autoApproved: anyAutoApproved || createdReqIds.length === 0,
    savedEntry: null,
  };
}

export async function sendMealSurveyReminder(params: {
  messId: string;
  messName: string;
  survey: MealSurvey;
  notRepliedMembers: MessMember[];
  actorUid: string;
}): Promise<number> {
  const remaining = getSurveyReminderCooldownRemainingMs(params.survey.lastReminderAtMs);
  if (remaining > 0) {
    const mins = Math.ceil(remaining / 60000);
    throw new Error(`আবার মনে করিয়ে দিতে আরও ${mins} মিনিট অপেক্ষা করুন।`);
  }
  if (params.notRepliedMembers.length === 0) {
    return 0;
  }

  const surveyRef = doc(db, 'messes', params.messId, 'surveys', params.survey.id);
  try {
    await updateDoc(surveyRef, {
      lastReminderAt: serverTimestamp(),
      lastReminderBy: params.actorUid,
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/surveys/${params.survey.id}`
    );
  }

  await notifyMealSurveyReminder({
    messId: params.messId,
    messName: params.messName,
    dateYMD: params.survey.date,
    dateLabel: formatShortDayMonth(params.survey.date, 'bn'),
    notRepliedMembers: params.notRepliedMembers,
    actorUid: params.actorUid,
  });

  return params.notRepliedMembers.length;
}
