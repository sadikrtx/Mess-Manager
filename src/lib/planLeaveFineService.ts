import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { getTodayDhakaYMD, isValidYMD } from './dateUtils';
import { queueAuditLogInBatch } from './auditService';
import { dispatchNotifications } from './notificationService';
import type { MessMember } from './messService';
import {
  findOverlappingLeave,
  summarizeWeeklyPlan,
  WEEKDAY_ORDER,
  type DayPlan,
  type FineComment,
  type FineDoc,
  type LeaveDoc,
  type MealPlanDoc,
  type WeeklyPlan,
} from './planLeaveFineEngine';

/**
 * Prompt 23 Firestore access:
 *   messes/{messId}/mealPlans/{id}
 *   messes/{messId}/leaves/{id}
 *   messes/{messId}/fines/{id}
 * Every manager action is audit-logged (ইতিহাস) in the same batch;
 * notifications are honest in-app writes (best-effort, never faked).
 */

export interface PlanLeaveFineData {
  plans: MealPlanDoc[];
  leaves: LeaveDoc[];
  fines: FineDoc[];
  ready: boolean;
}

function tsToMs(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return 0;
}

function normalizeDayPlan(raw: unknown): DayPlan {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<
    string,
    unknown
  >;
  return {
    breakfast: obj.breakfast === true,
    lunch: obj.lunch === true,
    dinner: obj.dinner === true,
  };
}

export function normalizeWeeklyPlan(raw: unknown): WeeklyPlan {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<
    string,
    unknown
  >;
  const weekly = {} as WeeklyPlan;
  for (const key of WEEKDAY_ORDER) {
    weekly[key] = normalizeDayPlan(obj[key]);
  }
  return weekly;
}

export function normalizeMealPlanDoc(
  id: string,
  messId: string,
  data: Record<string, unknown>
): MealPlanDoc | null {
  if (typeof data.memberId !== 'string' || !data.memberId) return null;
  if (!isValidYMD(data.effectiveFrom as string)) return null;
  const status =
    data.status === 'superseded' ||
    data.status === 'pending' ||
    data.status === 'rejected'
      ? data.status
      : 'active';
  return {
    id,
    messId,
    memberId: data.memberId,
    weekly: normalizeWeeklyPlan(data.weekly),
    effectiveFrom: data.effectiveFrom as string,
    status,
    createdBy: String(data.createdBy ?? ''),
    createdByName: String(data.createdByName ?? ''),
    decidedBy: typeof data.decidedBy === 'string' ? data.decidedBy : null,
    decidedByName:
      typeof data.decidedByName === 'string' ? data.decidedByName : null,
    createdAtMs: tsToMs(data.createdAt),
  };
}

export function normalizeLeaveDoc(
  id: string,
  messId: string,
  data: Record<string, unknown>
): LeaveDoc | null {
  if (typeof data.memberId !== 'string' || !data.memberId) return null;
  if (!isValidYMD(data.fromDate as string) || !isValidYMD(data.toDate as string)) {
    return null;
  }
  const status =
    data.status === 'approved' ||
    data.status === 'rejected' ||
    data.status === 'cancelled'
      ? data.status
      : 'pending';
  return {
    id,
    messId,
    memberId: data.memberId,
    fromDate: data.fromDate as string,
    toDate: data.toDate as string,
    appliesFrom: isValidYMD(data.appliesFrom as string)
      ? (data.appliesFrom as string)
      : (data.fromDate as string),
    reason: String(data.reason ?? ''),
    status,
    createdBy: String(data.createdBy ?? ''),
    createdByName: String(data.createdByName ?? ''),
    decidedBy: typeof data.decidedBy === 'string' ? data.decidedBy : null,
    decidedByName:
      typeof data.decidedByName === 'string' ? data.decidedByName : null,
    createdAtMs: tsToMs(data.createdAt),
  };
}

export function normalizeFineDoc(
  id: string,
  messId: string,
  data: Record<string, unknown>
): FineDoc | null {
  if (typeof data.memberId !== 'string' || !data.memberId) return null;
  if (!isValidYMD(data.date as string)) return null;
  const amount =
    typeof data.amount === 'number' && Number.isFinite(data.amount)
      ? data.amount
      : 0;
  const rawComments = Array.isArray(data.comments) ? data.comments : [];
  const comments: FineComment[] = rawComments
    .filter((c) => c && typeof c === 'object')
    .map((c) => {
      const obj = c as Record<string, unknown>;
      return {
        id: String(obj.id ?? ''),
        authorUid: String(obj.authorUid ?? ''),
        authorName: String(obj.authorName ?? ''),
        text: String(obj.text ?? ''),
        atMs: typeof obj.atMs === 'number' ? obj.atMs : 0,
        dispute: obj.dispute === true,
      };
    })
    .filter((c) => c.text.length > 0);
  return {
    id,
    messId,
    memberId: data.memberId,
    amount,
    reason: String(data.reason ?? ''),
    date: data.date as string,
    note: String(data.note ?? ''),
    status: data.status === 'waived' ? 'waived' : 'active',
    createdBy: String(data.createdBy ?? ''),
    createdByName: String(data.createdByName ?? ''),
    waivedBy: typeof data.waivedBy === 'string' ? data.waivedBy : null,
    waivedByName:
      typeof data.waivedByName === 'string' ? data.waivedByName : null,
    waiveReason:
      typeof data.waiveReason === 'string' ? data.waiveReason : null,
    waivedAtMs: typeof data.waivedAtMs === 'number' ? data.waivedAtMs : null,
    comments,
    createdAtMs: tsToMs(data.createdAt),
  };
}

/** Live subscription to the three Prompt 23 collections of one mess. */
export function subscribePlanLeaveFine(
  messId: string,
  onData: (data: PlanLeaveFineData) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  let plans: MealPlanDoc[] = [];
  let leaves: LeaveDoc[] = [];
  let fines: FineDoc[] = [];
  const loaded = { plans: false, leaves: false, fines: false };
  let active = true;

  const emit = () => {
    if (!active) return;
    onData({
      plans,
      leaves,
      fines,
      ready: loaded.plans && loaded.leaves && loaded.fines,
    });
  };
  const handleErr = (label: string) => (err: unknown) => {
    console.error(`Plan/leave/fine listener error (${label}):`, err);
    if (active && onError) onError(err);
  };

  const unsubPlans = onSnapshot(
    query(collection(db, 'messes', messId, 'mealPlans'), limit(500)),
    (snap) => {
      plans = snap.docs
        .map((d) =>
          normalizeMealPlanDoc(d.id, messId, d.data() as Record<string, unknown>)
        )
        .filter((p): p is MealPlanDoc => p !== null);
      loaded.plans = true;
      emit();
    },
    handleErr('mealPlans')
  );
  const unsubLeaves = onSnapshot(
    query(collection(db, 'messes', messId, 'leaves'), limit(500)),
    (snap) => {
      leaves = snap.docs
        .map((d) =>
          normalizeLeaveDoc(d.id, messId, d.data() as Record<string, unknown>)
        )
        .filter((l): l is LeaveDoc => l !== null);
      loaded.leaves = true;
      emit();
    },
    handleErr('leaves')
  );
  const unsubFines = onSnapshot(
    query(collection(db, 'messes', messId, 'fines'), limit(500)),
    (snap) => {
      fines = snap.docs
        .map((d) =>
          normalizeFineDoc(d.id, messId, d.data() as Record<string, unknown>)
        )
        .filter((f): f is FineDoc => f !== null);
      loaded.fines = true;
      emit();
    },
    handleErr('fines')
  );

  return () => {
    active = false;
    unsubPlans();
    unsubLeaves();
    unsubFines();
  };
}

interface Actor {
  uid: string;
  name: string;
  isManager: boolean;
}

function managerUidOf(members: MessMember[]): string | null {
  const mgr = members.find(
    (m) => m.role === 'manager' && m.status === 'active' && !m.isOffline && m.uid
  );
  return mgr?.uid ?? null;
}

async function notify(params: {
  messId: string;
  recipientUid: string | null | undefined;
  actorUid: string;
  type: 'meal' | 'member';
  titleKey: string;
  title: string;
  body: string;
  tab: 'meal' | 'hisab';
  entryId: string;
}): Promise<void> {
  if (!params.recipientUid || params.recipientUid === params.actorUid) return;
  await dispatchNotifications([
    {
      userId: params.recipientUid,
      messId: params.messId,
      type: params.type,
      category: 'duty',
      titleKey: params.titleKey,
      title: params.title,
      body: params.body.slice(0, 380),
      link: { tab: params.tab, route: null, entryId: params.entryId, messId: params.messId },
      actorId: params.actorUid,
    },
  ]);
}

/**
 * Saves a standing plan. Member self-edit OFF -> stored as a pending
 * plan-change request for the manager; otherwise active immediately and the
 * member's previous active plan becomes superseded (history kept).
 */
export async function saveMealPlan(params: {
  messId: string;
  member: MessMember;
  members: MessMember[];
  weekly: WeeklyPlan;
  effectiveFrom: string;
  actor: Actor;
  selfEditAllowed: boolean;
  existingPlans: MealPlanDoc[];
}): Promise<'active' | 'pending'> {
  const today = getTodayDhakaYMD();
  if (!isValidYMD(params.effectiveFrom) || params.effectiveFrom < today) {
    throw new Error('কার্যকর তারিখ আজ বা ভবিষ্যতের হতে হবে — আগের দিন বদলানো যাবে না।');
  }
  const isSelf = params.member.uid === params.actor.uid;
  if (!params.actor.isManager && !isSelf) {
    throw new Error('অন্য সদস্যের প্ল্যান বদলানো যাবে না।');
  }
  const needsApproval = isSelf && !params.actor.isManager && !params.selfEditAllowed;
  // Own plan always starts tomorrow or later, manager or not — today's
  // meals are cutoff-locked and must never be rewritten by a plan change.
  if (isSelf && params.effectiveFrom <= today) {
    throw new Error('নিজের প্ল্যান আগামীকাল থেকে কার্যকর হবে — আজকের মিল বদলাতে মিল ট্যাব ব্যবহার করুন।');
  }
  const status = needsApproval ? 'pending' : 'active';
  // Regression guard (Prompt 4 cutoff × Prompt 23 plan): a member's own
  // immediately-active plan must start tomorrow or later — effective today
  // would rewrite today's already-cutoff meals. Manager-set plans and
  // pending requests (manager decides) may still start today.
  if (status === 'active' && !params.actor.isManager && params.effectiveFrom <= today) {
    throw new Error('নিজের প্ল্যান আগামীকাল থেকে কার্যকর হবে — আজকের মিল বদলাতে মিল ট্যাব ব্যবহার করুন।');
  }

  const batch = writeBatch(db);
  const ref = doc(collection(db, 'messes', params.messId, 'mealPlans'));
  batch.set(ref, {
    messId: params.messId,
    memberId: params.member.id,
    weekly: params.weekly,
    effectiveFrom: params.effectiveFrom,
    status,
    createdBy: params.actor.uid,
    createdByName: params.actor.name,
    decidedBy: null,
    decidedByName: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  if (status === 'active') {
    for (const old of params.existingPlans) {
      if (old.memberId !== params.member.id || old.status !== 'active') continue;
      // Member actor: only future-dated plans may be superseded directly
      // (rules enforce this too). A currently-effective plan stays 'active'
      // in storage; planForMemberOnDate picks the newer effectiveFrom from
      // its start date, so past/today meals never change.
      if (!params.actor.isManager && old.effectiveFrom <= today) continue;
      batch.update(doc(db, 'messes', params.messId, 'mealPlans', old.id), {
        status: 'superseded',
        updatedAt: serverTimestamp(),
      });
    }
  }
  queueAuditLogInBatch(batch, params.messId, {
    actorUid: params.actor.uid,
    actorName: params.actor.name,
    actorRole: params.actor.isManager ? 'manager' : 'member',
    type: 'meal',
    memberId: params.member.id,
    text: needsApproval
      ? `${params.member.name} নিয়মিত মিল প্ল্যান বদলের অনুরোধ করেছেন (${params.effectiveFrom} থেকে: ${summarizeWeeklyPlan(params.weekly)})`
      : `${params.member.name}-এর নিয়মিত মিল প্ল্যান সেট করা হয়েছে (${params.effectiveFrom} থেকে: ${summarizeWeeklyPlan(params.weekly)})`,
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `messes/${params.messId}/mealPlans`);
    throw error;
  }

  if (needsApproval) {
    await notify({
      messId: params.messId,
      recipientUid: managerUidOf(params.members),
      actorUid: params.actor.uid,
      type: 'meal',
      titleKey: 'plan_change_request',
      title: 'প্ল্যান বদলের অনুরোধ',
      body: `${params.member.name} নিয়মিত মিল প্ল্যান বদলাতে চান: ${summarizeWeeklyPlan(params.weekly)} (${params.effectiveFrom} থেকে)`,
      tab: 'meal',
      entryId: ref.id,
    });
  } else if (!isSelf) {
    await notify({
      messId: params.messId,
      recipientUid: params.member.uid,
      actorUid: params.actor.uid,
      type: 'meal',
      titleKey: 'plan_updated',
      title: 'আপনার নিয়মিত মিল প্ল্যান বদলেছে',
      body: `${params.effectiveFrom} থেকে: ${summarizeWeeklyPlan(params.weekly)}`,
      tab: 'meal',
      entryId: ref.id,
    });
  }
  return status;
}

export async function decideMealPlan(params: {
  messId: string;
  plan: MealPlanDoc;
  member: MessMember | null;
  approve: boolean;
  actor: Actor;
  existingPlans: MealPlanDoc[];
}): Promise<void> {
  if (!params.actor.isManager) throw new Error('শুধু ম্যানেজার সিদ্ধান্ত দিতে পারেন।');
  if (params.plan.status !== 'pending') throw new Error('এই অনুরোধটি আর অপেক্ষমাণ নেই।');
  const batch = writeBatch(db);
  batch.update(doc(db, 'messes', params.messId, 'mealPlans', params.plan.id), {
    status: params.approve ? 'active' : 'rejected',
    decidedBy: params.actor.uid,
    decidedByName: params.actor.name,
    updatedAt: serverTimestamp(),
  });
  if (params.approve) {
    for (const old of params.existingPlans) {
      if (
        old.memberId === params.plan.memberId &&
        old.status === 'active' &&
        old.id !== params.plan.id
      ) {
        batch.update(doc(db, 'messes', params.messId, 'mealPlans', old.id), {
          status: 'superseded',
          updatedAt: serverTimestamp(),
        });
      }
    }
  }
  queueAuditLogInBatch(batch, params.messId, {
    actorUid: params.actor.uid,
    actorName: params.actor.name,
    actorRole: 'manager',
    type: 'meal',
    memberId: params.plan.memberId,
    text: `${params.member?.name ?? 'সদস্য'}-এর প্ল্যান বদলের অনুরোধ ${params.approve ? 'অনুমোদিত' : 'বাতিল'} হয়েছে`,
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `messes/${params.messId}/mealPlans/${params.plan.id}`);
    throw error;
  }
  await notify({
    messId: params.messId,
    recipientUid: params.member?.uid,
    actorUid: params.actor.uid,
    type: 'meal',
    titleKey: params.approve ? 'plan_approved' : 'plan_rejected',
    title: params.approve ? 'প্ল্যান বদল অনুমোদিত হয়েছে' : 'প্ল্যান বদল বাতিল হয়েছে',
    body: `${params.plan.effectiveFrom} থেকে: ${summarizeWeeklyPlan(params.plan.weekly)}`,
    tab: 'meal',
    entryId: params.plan.id,
  });
}

/**
 * Creates a leave. Member -> pending request; manager-added -> approved.
 * appliesFrom = max(fromDate, today): past days are never rewritten.
 */
export async function saveLeave(params: {
  messId: string;
  member: MessMember;
  members: MessMember[];
  fromDate: string;
  toDate: string;
  reason: string;
  actor: Actor;
  existingLeaves: LeaveDoc[];
}): Promise<'approved' | 'pending'> {
  const today = getTodayDhakaYMD();
  if (!isValidYMD(params.fromDate) || !isValidYMD(params.toDate) || params.toDate < params.fromDate) {
    throw new Error('ছুটির তারিখ ঠিক করুন।');
  }
  const isSelf = params.member.uid === params.actor.uid;
  if (!params.actor.isManager && !isSelf) {
    throw new Error('অন্য সদস্যের ছুটি দেওয়া যাবে না।');
  }
  if (!params.actor.isManager && params.fromDate < today) {
    throw new Error('ছুটি আজ বা ভবিষ্যৎ থেকে শুরু হতে হবে।');
  }
  const overlap = findOverlappingLeave(
    params.existingLeaves,
    params.member.id,
    params.fromDate,
    params.toDate
  );
  if (overlap) {
    throw new Error(`এই সময়ে আগেই ছুটি আছে (${overlap.fromDate} – ${overlap.toDate})।`);
  }
  const status = params.actor.isManager ? 'approved' : 'pending';
  const appliesFrom = params.fromDate > today ? params.fromDate : today;

  const batch = writeBatch(db);
  const ref = doc(collection(db, 'messes', params.messId, 'leaves'));
  batch.set(ref, {
    messId: params.messId,
    memberId: params.member.id,
    fromDate: params.fromDate,
    toDate: params.toDate,
    appliesFrom,
    reason: params.reason.trim().slice(0, 300),
    status,
    createdBy: params.actor.uid,
    createdByName: params.actor.name,
    decidedBy: params.actor.isManager ? params.actor.uid : null,
    decidedByName: params.actor.isManager ? params.actor.name : null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  queueAuditLogInBatch(batch, params.messId, {
    actorUid: params.actor.uid,
    actorName: params.actor.name,
    actorRole: params.actor.isManager ? 'manager' : 'member',
    type: 'meal',
    memberId: params.member.id,
    text:
      status === 'approved'
        ? `${params.member.name}-এর ছুটি যোগ করা হয়েছে (${params.fromDate} – ${params.toDate})`
        : `${params.member.name} ছুটির অনুরোধ করেছেন (${params.fromDate} – ${params.toDate})`,
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `messes/${params.messId}/leaves`);
    throw error;
  }

  if (status === 'pending') {
    await notify({
      messId: params.messId,
      recipientUid: managerUidOf(params.members),
      actorUid: params.actor.uid,
      type: 'meal',
      titleKey: 'leave_request',
      title: 'ছুটির অনুরোধ',
      body: `${params.member.name} ${params.fromDate} – ${params.toDate} ছুটি চান${params.reason.trim() ? `: ${params.reason.trim()}` : ''}`,
      tab: 'meal',
      entryId: ref.id,
    });
  } else if (!isSelf) {
    await notify({
      messId: params.messId,
      recipientUid: params.member.uid,
      actorUid: params.actor.uid,
      type: 'meal',
      titleKey: 'leave_approved',
      title: 'আপনার ছুটি যোগ করা হয়েছে',
      body: `${params.fromDate} – ${params.toDate} ছুটিতে থাকবেন, মিল বন্ধ থাকবে।`,
      tab: 'meal',
      entryId: ref.id,
    });
  }
  return status;
}

export async function decideLeave(params: {
  messId: string;
  leave: LeaveDoc;
  member: MessMember | null;
  approve: boolean;
  actor: Actor;
}): Promise<void> {
  if (!params.actor.isManager) throw new Error('শুধু ম্যানেজার সিদ্ধান্ত দিতে পারেন।');
  if (params.leave.status !== 'pending') throw new Error('এই ছুটির অনুরোধ আর অপেক্ষমাণ নেই।');
  const batch = writeBatch(db);
  batch.update(doc(db, 'messes', params.messId, 'leaves', params.leave.id), {
    status: params.approve ? 'approved' : 'rejected',
    decidedBy: params.actor.uid,
    decidedByName: params.actor.name,
    updatedAt: serverTimestamp(),
  });
  queueAuditLogInBatch(batch, params.messId, {
    actorUid: params.actor.uid,
    actorName: params.actor.name,
    actorRole: 'manager',
    type: 'meal',
    memberId: params.leave.memberId,
    text: `${params.member?.name ?? 'সদস্য'}-এর ছুটি (${params.leave.fromDate} – ${params.leave.toDate}) ${params.approve ? 'অনুমোদিত' : 'বাতিল'} হয়েছে`,
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `messes/${params.messId}/leaves/${params.leave.id}`);
    throw error;
  }
  await notify({
    messId: params.messId,
    recipientUid: params.member?.uid,
    actorUid: params.actor.uid,
    type: 'meal',
    titleKey: params.approve ? 'leave_approved' : 'leave_rejected',
    title: params.approve ? 'ছুটি অনুমোদিত হয়েছে' : 'ছুটি বাতিল হয়েছে',
    body: `${params.leave.fromDate} – ${params.leave.toDate}`,
    tab: 'meal',
    entryId: params.leave.id,
  });
}

/** Cancel a future/ongoing leave (member own, or manager). Past days stay as recorded. */
export async function cancelLeave(params: {
  messId: string;
  leave: LeaveDoc;
  member: MessMember | null;
  actor: Actor;
}): Promise<void> {
  const isSelf = params.member?.uid === params.actor.uid;
  if (!params.actor.isManager && !isSelf) {
    throw new Error('অন্য সদস্যের ছুটি বাতিল করা যাবে না।');
  }
  if (params.leave.status === 'cancelled' || params.leave.status === 'rejected') {
    throw new Error('এই ছুটি আগেই বন্ধ আছে।');
  }
  const today = getTodayDhakaYMD();
  if (!params.actor.isManager && params.leave.toDate < today) {
    throw new Error('শেষ হয়ে যাওয়া ছুটি বদলানো যাবে না।');
  }
  const batch = writeBatch(db);
  batch.update(doc(db, 'messes', params.messId, 'leaves', params.leave.id), {
    status: 'cancelled',
    decidedBy: params.actor.uid,
    decidedByName: params.actor.name,
    updatedAt: serverTimestamp(),
  });
  queueAuditLogInBatch(batch, params.messId, {
    actorUid: params.actor.uid,
    actorName: params.actor.name,
    actorRole: params.actor.isManager ? 'manager' : 'member',
    type: 'meal',
    memberId: params.leave.memberId,
    text: `${params.member?.name ?? 'সদস্য'}-এর ছুটি (${params.leave.fromDate} – ${params.leave.toDate}) বাতিল করা হয়েছে`,
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `messes/${params.messId}/leaves/${params.leave.id}`);
    throw error;
  }
  await notify({
    messId: params.messId,
    recipientUid: params.actor.isManager ? params.member?.uid : null,
    actorUid: params.actor.uid,
    type: 'meal',
    titleKey: 'leave_cancelled',
    title: 'ছুটি বাতিল হয়েছে',
    body: `${params.leave.fromDate} – ${params.leave.toDate}`,
    tab: 'meal',
    entryId: params.leave.id,
  });
}

/** Manager adds a fine; member is notified immediately with amount + reason. */
export async function addFine(params: {
  messId: string;
  member: MessMember;
  amount: number;
  reason: string;
  date: string;
  note: string;
  actor: Actor;
}): Promise<string> {
  if (!params.actor.isManager) throw new Error('শুধু ম্যানেজার জরিমানা যোগ করতে পারেন।');
  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    throw new Error('জরিমানার পরিমাণ ০-এর বেশি হতে হবে।');
  }
  if (!params.reason.trim()) throw new Error('জরিমানার কারণ লিখুন।');
  if (!isValidYMD(params.date)) throw new Error('তারিখ ঠিক করুন।');
  const amount = Math.round(params.amount);

  const batch = writeBatch(db);
  const ref = doc(collection(db, 'messes', params.messId, 'fines'));
  batch.set(ref, {
    messId: params.messId,
    memberId: params.member.id,
    amount,
    reason: params.reason.trim().slice(0, 200),
    date: params.date,
    note: params.note.trim().slice(0, 300),
    status: 'active',
    createdBy: params.actor.uid,
    createdByName: params.actor.name,
    waivedBy: null,
    waivedByName: null,
    waiveReason: null,
    waivedAtMs: null,
    comments: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  queueAuditLogInBatch(batch, params.messId, {
    actorUid: params.actor.uid,
    actorName: params.actor.name,
    actorRole: 'manager',
    type: 'member',
    memberId: params.member.id,
    text: `${params.member.name}-কে ৳${amount} জরিমানা করা হয়েছে: ${params.reason.trim()}`,
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `messes/${params.messId}/fines`);
    throw error;
  }
  await notify({
    messId: params.messId,
    recipientUid: params.member.uid,
    actorUid: params.actor.uid,
    type: 'member',
    titleKey: 'fine_added',
    title: 'জরিমানা যোগ হয়েছে',
    body: `৳${amount} — ${params.reason.trim()}`,
    tab: 'hisab',
    entryId: ref.id,
  });
  return ref.id;
}

export async function waiveFine(params: {
  messId: string;
  fine: FineDoc;
  member: MessMember | null;
  waiveReason: string;
  actor: Actor;
}): Promise<void> {
  if (!params.actor.isManager) throw new Error('শুধু ম্যানেজার জরিমানা মাফ করতে পারেন।');
  if (params.fine.status === 'waived') throw new Error('এই জরিমানা আগেই মাফ করা হয়েছে।');
  if (!params.waiveReason.trim()) throw new Error('মাফের কারণ লিখুন।');
  const batch = writeBatch(db);
  batch.update(doc(db, 'messes', params.messId, 'fines', params.fine.id), {
    status: 'waived',
    waivedBy: params.actor.uid,
    waivedByName: params.actor.name,
    waiveReason: params.waiveReason.trim().slice(0, 300),
    waivedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
  queueAuditLogInBatch(batch, params.messId, {
    actorUid: params.actor.uid,
    actorName: params.actor.name,
    actorRole: 'manager',
    type: 'member',
    memberId: params.fine.memberId,
    text: `${params.member?.name ?? 'সদস্য'}-এর ৳${params.fine.amount} জরিমানা মাফ করা হয়েছে: ${params.waiveReason.trim()}`,
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `messes/${params.messId}/fines/${params.fine.id}`);
    throw error;
  }
  await notify({
    messId: params.messId,
    recipientUid: params.member?.uid,
    actorUid: params.actor.uid,
    type: 'member',
    titleKey: 'fine_waived',
    title: 'জরিমানা মাফ করা হয়েছে',
    body: `৳${params.fine.amount} — ${params.waiveReason.trim()}`,
    tab: 'hisab',
    entryId: params.fine.id,
  });
}

/** Manager edits amount/reason (audit-logged; closed-month guard is in rules + UI). */
export async function editFine(params: {
  messId: string;
  fine: FineDoc;
  member: MessMember | null;
  amount: number;
  reason: string;
  actor: Actor;
}): Promise<void> {
  if (!params.actor.isManager) throw new Error('শুধু ম্যানেজার জরিমানা বদলাতে পারেন।');
  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    throw new Error('জরিমানার পরিমাণ ০-এর বেশি হতে হবে।');
  }
  if (!params.reason.trim()) throw new Error('জরিমানার কারণ লিখুন।');
  const amount = Math.round(params.amount);
  const batch = writeBatch(db);
  batch.update(doc(db, 'messes', params.messId, 'fines', params.fine.id), {
    amount,
    reason: params.reason.trim().slice(0, 200),
    updatedAt: serverTimestamp(),
  });
  queueAuditLogInBatch(batch, params.messId, {
    actorUid: params.actor.uid,
    actorName: params.actor.name,
    actorRole: 'manager',
    type: 'member',
    memberId: params.fine.memberId,
    text: `${params.member?.name ?? 'সদস্য'}-এর জরিমানা বদলানো হয়েছে`,
    before: `৳${params.fine.amount} — ${params.fine.reason}`,
    after: `৳${amount} — ${params.reason.trim()}`,
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `messes/${params.messId}/fines/${params.fine.id}`);
    throw error;
  }
}

/** Member dispute / manager reply thread on a fine. Never changes the amount. */
export async function commentOnFine(params: {
  messId: string;
  fine: FineDoc;
  member: MessMember | null;
  members: MessMember[];
  text: string;
  dispute: boolean;
  actor: Actor;
}): Promise<void> {
  const isSelf = params.member?.uid === params.actor.uid;
  if (!params.actor.isManager && !isSelf) {
    throw new Error('অন্য সদস্যের জরিমানায় মন্তব্য করা যাবে না।');
  }
  if (!params.text.trim()) throw new Error('মন্তব্য লিখুন।');
  const comment: FineComment = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    authorUid: params.actor.uid,
    authorName: params.actor.name,
    text: params.text.trim().slice(0, 500),
    atMs: Date.now(),
    dispute: params.dispute && isSelf && !params.actor.isManager,
  };
  await updateDoc(doc(db, 'messes', params.messId, 'fines', params.fine.id), {
    comments: [...params.fine.comments, comment].slice(-50),
    updatedAt: serverTimestamp(),
  });
  await notify({
    messId: params.messId,
    recipientUid: params.actor.isManager
      ? params.member?.uid
      : managerUidOf(params.members),
    actorUid: params.actor.uid,
    type: 'member',
    titleKey: comment.dispute ? 'fine_dispute' : 'fine_comment',
    title: comment.dispute ? 'জরিমানা নিয়ে আপত্তি' : 'জরিমানায় মন্তব্য',
    body: `${params.actor.name}: ${comment.text}`,
    tab: 'hisab',
    entryId: params.fine.id,
  });
}
