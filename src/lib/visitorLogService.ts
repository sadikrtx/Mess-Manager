import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { appendAuditLog } from './auditService';
import {
  computeEntryTotalWeight,
  isMealLockedForMember,
  MAX_GUESTS_PER_MEAL,
  MEAL_LABELS,
  mealEntryKey,
  normalizeMealSettings,
  type MealGuests,
  type MealSettings,
  type MealType,
} from './mealEngine';
import { normalizeMealEntryDoc } from './mealService';
import type { MessMember, MessWithRole } from './messService';
import {
  notifyGuestMealAdded,
  notifyMealRequestSubmitted,
} from './notificationService';
import {
  VISITOR_LOG_CONSTRAINTS,
  type VisitorLogEntry,
} from './visitorLogEngine';

export function normalizeVisitorLogDoc(
  docId: string,
  messIdFallback: string,
  data: Record<string, unknown>
): VisitorLogEntry {
  const mealTypeRaw = data.guestMealType;
  const guestMealType: MealType | null =
    mealTypeRaw === 'breakfast' ||
    mealTypeRaw === 'lunch' ||
    mealTypeRaw === 'dinner'
      ? mealTypeRaw
      : null;

  return {
    id: docId,
    messId:
      typeof data.messId === 'string' && data.messId
        ? data.messId
        : messIdFallback,
    guestName: String(data.guestName ?? ''),
    hostMemberId: String(data.hostMemberId ?? ''),
    hostUid:
      typeof data.hostUid === 'string' && data.hostUid ? data.hostUid : null,
    hostName: String(data.hostName ?? 'সদস্য'),
    date: String(data.date ?? ''),
    inTime: String(data.inTime ?? '12:00'),
    outTime:
      typeof data.outTime === 'string' && data.outTime ? data.outTime : null,
    outDate:
      typeof data.outDate === 'string' && data.outDate ? data.outDate : null,
    overnight: data.overnight === true,
    note:
      typeof data.note === 'string' && data.note.trim()
        ? data.note.trim()
        : null,
    guestMealLinked: data.guestMealLinked === true,
    guestMealDate:
      typeof data.guestMealDate === 'string' && data.guestMealDate
        ? data.guestMealDate
        : null,
    guestMealType,
    guestMealEntryId:
      typeof data.guestMealEntryId === 'string' && data.guestMealEntryId
        ? data.guestMealEntryId
        : null,
    guestMealRequestId:
      typeof data.guestMealRequestId === 'string' && data.guestMealRequestId
        ? data.guestMealRequestId
        : null,
    createdBy: String(data.createdBy ?? ''),
    createdByName: String(data.createdByName ?? 'সদস্য'),
    createdAt: (data.createdAt as Timestamp | null | undefined) ?? null,
    updatedBy: String(data.updatedBy ?? ''),
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
  };
}

export function subscribeVisitorLogs(
  messId: string,
  onData: (entries: VisitorLogEntry[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `messes/${messId}/visitorLogs`;
  const q = query(collection(db, 'messes', messId, 'visitorLogs'), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) =>
          normalizeVisitorLogDoc(
            d.id,
            messId,
            d.data() as Record<string, unknown>
          )
        )
        .sort((a, b) => {
          if (b.date !== a.date) return b.date.localeCompare(a.date);
          if (b.inTime !== a.inTime) return b.inTime.localeCompare(a.inTime);
          return (
            (b.createdAt?.toMillis?.() ?? Date.now()) -
            (a.createdAt?.toMillis?.() ?? Date.now())
          );
        });
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function addVisitorEntry(params: {
  messId: string;
  guestName: string;
  hostMember: MessMember;
  date: string;
  inTime: string;
  outTime?: string | null;
  outDate?: string | null;
  overnight: boolean;
  note?: string | null;
  actorUid: string;
  actorName: string;
  actorRole: 'manager' | 'member';
}): Promise<VisitorLogEntry> {
  const ref = doc(collection(db, 'messes', params.messId, 'visitorLogs'));
  const cleanGuest = params.guestName
    .trim()
    .slice(0, VISITOR_LOG_CONSTRAINTS.GUEST_NAME_MAX);
  const cleanNote = params.note?.trim()
    ? params.note.trim().slice(0, VISITOR_LOG_CONSTRAINTS.NOTE_MAX)
    : null;
  const cleanOutTime = params.outTime?.trim() || null;
  const cleanOutDate = cleanOutTime
    ? params.outDate?.trim() || params.date
    : null;
  const hostUid =
    params.hostMember.isOffline || !params.hostMember.uid
      ? null
      : params.hostMember.uid;

  const payload = {
    messId: params.messId,
    guestName: cleanGuest,
    hostMemberId: params.hostMember.id,
    hostUid,
    hostName: params.hostMember.name.trim().slice(0, 100) || 'সদস্য',
    date: params.date,
    inTime: params.inTime,
    outTime: cleanOutTime,
    outDate: cleanOutDate,
    overnight: Boolean(params.overnight),
    note: cleanNote,
    guestMealLinked: false,
    guestMealDate: null,
    guestMealType: null,
    guestMealEntryId: null,
    guestMealRequestId: null,
    createdBy: params.actorUid,
    createdByName: params.actorName.trim().slice(0, 100) || 'সদস্য',
    createdAt: serverTimestamp(),
    updatedBy: params.actorUid,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${params.messId}/visitorLogs/${ref.id}`
    );
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: payload.createdByName,
    actorRole: params.actorRole,
    type: 'visitor',
    memberId: hostUid,
    text: `অতিথি এন্ট্রি: ${cleanGuest} (আমন্ত্রণকারী: ${payload.hostName}${params.overnight ? ' · রাতে থাকবেন' : ''})`,
    after: `${params.date} ${params.inTime}`,
  });

  return {
    id: ref.id,
    ...payload,
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  };
}

export async function updateVisitorEntry(params: {
  messId: string;
  entry: VisitorLogEntry;
  guestName: string;
  hostMember: MessMember;
  date: string;
  inTime: string;
  outTime: string | null;
  outDate: string | null;
  overnight: boolean;
  note: string | null;
  actorUid: string;
  actorName: string;
  actorRole: 'manager' | 'member';
}): Promise<void> {
  const cleanGuest = params.guestName
    .trim()
    .slice(0, VISITOR_LOG_CONSTRAINTS.GUEST_NAME_MAX);
  const cleanNote = params.note?.trim()
    ? params.note.trim().slice(0, VISITOR_LOG_CONSTRAINTS.NOTE_MAX)
    : null;
  const cleanOutTime = params.outTime?.trim() || null;
  const cleanOutDate = cleanOutTime
    ? params.outDate?.trim() || params.date
    : null;
  const hostUid =
    params.hostMember.isOffline || !params.hostMember.uid
      ? null
      : params.hostMember.uid;

  const path = `messes/${params.messId}/visitorLogs/${params.entry.id}`;
  try {
    await updateDoc(
      doc(db, 'messes', params.messId, 'visitorLogs', params.entry.id),
      {
        guestName: cleanGuest,
        hostMemberId: params.hostMember.id,
        hostUid,
        hostName: params.hostMember.name.trim().slice(0, 100) || 'সদস্য',
        date: params.date,
        inTime: params.inTime,
        outTime: cleanOutTime,
        outDate: cleanOutDate,
        overnight: Boolean(params.overnight),
        note: cleanNote,
        updatedBy: params.actorUid,
        updatedAt: serverTimestamp(),
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: params.actorRole,
    type: 'visitor',
    memberId: hostUid,
    text: `অতিথি তথ্য আপডেট: ${cleanGuest}`,
    after: cleanOutTime ? `বের: ${cleanOutTime}` : 'এখনো আছে',
  });
}

export async function markVisitorOut(params: {
  messId: string;
  entry: VisitorLogEntry;
  outTime: string;
  outDate: string;
  actorUid: string;
  actorName: string;
  actorRole: 'manager' | 'member';
}): Promise<void> {
  const path = `messes/${params.messId}/visitorLogs/${params.entry.id}`;
  try {
    await updateDoc(
      doc(db, 'messes', params.messId, 'visitorLogs', params.entry.id),
      {
        outTime: params.outTime,
        outDate: params.outDate,
        updatedBy: params.actorUid,
        updatedAt: serverTimestamp(),
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: params.actorRole,
    type: 'visitor',
    memberId: params.entry.hostUid,
    text: `অতিথি বিদায় চিহ্নিত: ${params.entry.guestName}`,
    before: 'এখনো আছে',
    after: `${params.outDate} ${params.outTime}`,
  });
}

export function canDirectWriteVisitorGuestMeal(params: {
  mess: MessWithRole;
  isManagerOrHelper: boolean;
  dateYMD: string;
  meal: MealType;
  currentSlotGuests?: number;
}): boolean {
  if (params.isManagerOrHelper) return true;
  const settings: MealSettings = normalizeMealSettings(params.mess.mealSettings);
  if (params.meal === 'breakfast' && !settings.breakfastEnabled) return false;
  if (!settings.requireApprovalForRequests) return true;
  if (!isMealLockedForMember(params.meal, params.dateYMD, settings)) return true;
  const nextCount = (params.currentSlotGuests ?? 0) + 1;
  return settings.autoApproveGuestMax >= nextCount;
}

export interface LinkGuestMealResult {
  mode: 'direct_meal' | 'meal_request' | 'already_linked';
  mealEntryId: string | null;
  requestId: string | null;
}

/**
 * Idempotently links a +1 guest meal to the host member on `dateYMD` for `meal`
 * inside a Firestore transaction. Retry / reload / duplicate submit checks
 * `visitorLog.guestMealLinked === true` on the server so it can NEVER double-add.
 */
export async function linkGuestMealFromVisitor(params: {
  mess: MessWithRole;
  entry: VisitorLogEntry;
  dateYMD: string;
  meal: MealType;
  isManagerOrHelper: boolean;
  defaultBaseline?: {
    breakfast: boolean;
    lunch: boolean;
    dinner: boolean;
  };
  members: ReadonlyArray<MessMember>;
  actorUid: string;
  actorName: string;
  actorRole: 'manager' | 'member';
}): Promise<LinkGuestMealResult> {
  const settings = normalizeMealSettings(params.mess.mealSettings);
  const mealEntryId = mealEntryKey(params.dateYMD, params.entry.hostMemberId);
  const visitorRef = doc(
    db,
    'messes',
    params.mess.id,
    'visitorLogs',
    params.entry.id
  );
  const mealRef = doc(db, 'messes', params.mess.id, 'meals', mealEntryId);

  let outcome: LinkGuestMealResult = {
    mode: 'already_linked',
    mealEntryId: null,
    requestId: null,
  };

  try {
    await runTransaction(db, async (tx) => {
      const visitorSnap = await tx.get(visitorRef);
      if (!visitorSnap.exists()) {
        throw new Error('visitor-not-found');
      }
      const vData = visitorSnap.data() as Record<string, unknown>;
      if (vData.guestMealLinked === true) {
        outcome = {
          mode: 'already_linked',
          mealEntryId:
            typeof vData.guestMealEntryId === 'string'
              ? vData.guestMealEntryId
              : null,
          requestId:
            typeof vData.guestMealRequestId === 'string'
              ? vData.guestMealRequestId
              : null,
        };
        return;
      }

      const mealSnap = await tx.get(mealRef);
      const existingMeal = mealSnap.exists()
        ? normalizeMealEntryDoc(
            mealSnap.id,
            mealSnap.data() as Record<string, unknown>,
            settings
          )
        : null;

      const currentSlotCount = existingMeal
        ? existingMeal.guests[params.meal]
        : 0;
      const directAllowed = canDirectWriteVisitorGuestMeal({
        mess: params.mess,
        isManagerOrHelper: params.isManagerOrHelper,
        dateYMD: params.dateYMD,
        meal: params.meal,
        currentSlotGuests: currentSlotCount,
      });

      if (directAllowed) {
        const weightsUsed = existingMeal
          ? { ...existingMeal.weightsUsed }
          : { ...settings.weights };
        const breakfast = existingMeal
          ? existingMeal.breakfast
          : settings.breakfastEnabled
            ? (params.defaultBaseline?.breakfast ?? true)
            : false;
        const lunch = existingMeal
          ? existingMeal.lunch
          : (params.defaultBaseline?.lunch ?? true);
        const dinner = existingMeal
          ? existingMeal.dinner
          : (params.defaultBaseline?.dinner ?? true);
        const prevGuests: MealGuests = existingMeal
          ? { ...existingMeal.guests }
          : { breakfast: 0, lunch: 0, dinner: 0 };

        const nextGuests: MealGuests = {
          breakfast:
            params.meal === 'breakfast' && settings.breakfastEnabled
              ? Math.min(MAX_GUESTS_PER_MEAL, prevGuests.breakfast + 1)
              : settings.breakfastEnabled
                ? prevGuests.breakfast
                : 0,
          lunch:
            params.meal === 'lunch'
              ? Math.min(MAX_GUESTS_PER_MEAL, prevGuests.lunch + 1)
              : prevGuests.lunch,
          dinner:
            params.meal === 'dinner'
              ? Math.min(MAX_GUESTS_PER_MEAL, prevGuests.dinner + 1)
              : prevGuests.dinner,
        };

        const totalWeight = computeEntryTotalWeight({
          breakfast,
          lunch,
          dinner,
          guests: nextGuests,
          weightsUsed,
        });

        tx.set(mealRef, {
          date: params.dateYMD,
          memberId: params.entry.hostMemberId,
          breakfast,
          lunch,
          dinner,
          guests: nextGuests,
          weightsUsed,
          totalWeight,
          updatedBy: params.actorUid,
          updatedAt: serverTimestamp(),
        });

        tx.update(visitorRef, {
          guestMealLinked: true,
          guestMealDate: params.dateYMD,
          guestMealType: params.meal,
          guestMealEntryId: mealEntryId,
          guestMealRequestId: null,
          updatedBy: params.actorUid,
          updatedAt: serverTimestamp(),
        });

        outcome = {
          mode: 'direct_meal',
          mealEntryId,
          requestId: null,
        };
      } else {
        const reqRef = doc(
          collection(db, 'messes', params.mess.id, 'mealRequests')
        );
        tx.set(reqRef, {
          memberId: params.entry.hostMemberId,
          memberName: params.entry.hostName.trim().slice(0, 100) || 'সদস্য',
          requesterUid: params.actorUid,
          requesterName: params.actorName.trim().slice(0, 100) || 'সদস্য',
          type: 'guest',
          startDate: params.dateYMD,
          endDate: params.dateYMD,
          meals: [params.meal],
          guestCount: 1,
          reason: `অতিথি: ${params.entry.guestName.slice(0, 80)}`,
          status: 'pending',
          autoApproved: false,
          decidedBy: null,
          decidedByName: null,
          decidedAt: null,
          rejectReason: null,
          createdAt: serverTimestamp(),
        });

        tx.update(visitorRef, {
          guestMealLinked: true,
          guestMealDate: params.dateYMD,
          guestMealType: params.meal,
          guestMealEntryId: null,
          guestMealRequestId: reqRef.id,
          updatedBy: params.actorUid,
          updatedAt: serverTimestamp(),
        });

        outcome = {
          mode: 'meal_request',
          mealEntryId: null,
          requestId: reqRef.id,
        };
      }
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `messes/${params.mess.id}/visitorLogs/${params.entry.id}`
    );
  }

  if (outcome.mode === 'already_linked') {
    return outcome;
  }

  const mealLabel = MEAL_LABELS[params.meal].full;
  if (outcome.mode === 'direct_meal') {
    void notifyGuestMealAdded({
      messId: params.mess.id,
      recipientUid: params.entry.hostUid,
      actorUid: params.actorUid,
      dateYMD: params.dateYMD,
      guestCount: 1,
    });
    void appendAuditLog(params.mess.id, {
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: params.actorRole,
      type: 'visitor',
      memberId: params.entry.hostUid,
      text: `অতিথি মিল যোগ: ${params.entry.guestName} → ${params.entry.hostName} (${params.dateYMD} · ${mealLabel})`,
      after: '+1 গেস্ট মিল',
    });
  } else if (outcome.mode === 'meal_request' && outcome.requestId) {
    void notifyMealRequestSubmitted({
      messId: params.mess.id,
      members: [...params.members],
      actorUid: params.actorUid,
      actorName: params.actorName,
      targetMemberName: params.entry.hostName,
      summaryText: `অতিথি (${params.entry.guestName}) · ${params.dateYMD} ${mealLabel} +1 গেস্ট মিল`,
      requestId: outcome.requestId,
    });
    void appendAuditLog(params.mess.id, {
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: params.actorRole,
      type: 'visitor',
      memberId: params.entry.hostUid,
      text: `অতিথি মিল অনুরোধ পাঠানো হয়েছে: ${params.entry.guestName} (${params.dateYMD} · ${mealLabel})`,
      after: 'অনুমোদন বাকি',
    });
  }

  return outcome;
}
