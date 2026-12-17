import type { QueryDocumentSnapshot, Timestamp } from 'firebase/firestore';
import { isValidYMD } from './dateUtils';
import {
  WEEKDAY_ORDER,
  type DayPlan,
  type FineComment,
  type FineDoc,
  type LeaveDoc,
  type MealPlanDoc,
  type WeeklyPlan,
} from './planLeaveFineEngine';

function tsToMs(val: unknown): number {
  if (val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return 0;
}

function normalizeDayPlan(raw: unknown): DayPlan {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    breakfast: obj.breakfast === true,
    lunch: obj.lunch === true,
    dinner: obj.dinner === true,
  };
}

function normalizeWeeklyPlan(raw: unknown): WeeklyPlan {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const weekly = {} as WeeklyPlan;
  for (const key of WEEKDAY_ORDER) {
    weekly[key] = normalizeDayPlan(obj[key]);
  }
  return weekly;
}

export function normalizePlanLeaveFineSnapshot(
  messId: string,
  planDocs: QueryDocumentSnapshot[],
  leaveDocs: QueryDocumentSnapshot[],
  fineDocs: QueryDocumentSnapshot[]
): { plans: MealPlanDoc[]; leaves: LeaveDoc[]; fines: FineDoc[] } {
  const plans: MealPlanDoc[] = [];
  for (const d of planDocs) {
    const data = d.data() as Record<string, unknown>;
    if (typeof data.memberId !== 'string' || !data.memberId) continue;
    if (!isValidYMD(data.effectiveFrom as string)) continue;
    const status =
      data.status === 'superseded' ||
      data.status === 'pending' ||
      data.status === 'rejected'
        ? data.status
        : 'active';
    plans.push({
      id: d.id,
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
    });
  }

  const leaves: LeaveDoc[] = [];
  for (const d of leaveDocs) {
    const data = d.data() as Record<string, unknown>;
    if (typeof data.memberId !== 'string' || !data.memberId) continue;
    if (!isValidYMD(data.fromDate as string) || !isValidYMD(data.toDate as string)) continue;
    const status =
      data.status === 'approved' ||
      data.status === 'rejected' ||
      data.status === 'cancelled'
        ? data.status
        : 'pending';
    leaves.push({
      id: d.id,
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
    });
  }

  const fines: FineDoc[] = [];
  for (const d of fineDocs) {
    const data = d.data() as Record<string, unknown>;
    if (typeof data.memberId !== 'string' || !data.memberId) continue;
    if (!isValidYMD(data.date as string)) continue;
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
    fines.push({
      id: d.id,
      messId,
      memberId: data.memberId,
      amount: typeof data.amount === 'number' && Number.isFinite(data.amount) ? data.amount : 0,
      reason: String(data.reason ?? ''),
      date: data.date as string,
      note: String(data.note ?? ''),
      status: data.status === 'waived' ? 'waived' : 'active',
      createdBy: String(data.createdBy ?? ''),
      createdByName: String(data.createdByName ?? ''),
      waivedBy: typeof data.waivedBy === 'string' ? data.waivedBy : null,
      waivedByName: typeof data.waivedByName === 'string' ? data.waivedByName : null,
      waiveReason: typeof data.waiveReason === 'string' ? data.waiveReason : null,
      waivedAtMs: typeof data.waivedAtMs === 'number' ? data.waivedAtMs : null,
      comments,
      createdAtMs: tsToMs(data.createdAt),
    });
  }

  return { plans, leaves, fines };
}
