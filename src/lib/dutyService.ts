import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc as firestoreSetDoc,
  updateDoc as firestoreUpdateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { formatShortDayMonth } from './dateUtils';
import { appendAuditLog, type AuditActorRole } from './auditService';
import {
  buildDutyOverrideId,
  computeSkipOverride,
  DUTY_TYPE_LABELS,
  normalizeDutyOverrideDoc,
  type DutyDayResolution,
  type DutyOverride,
  type DutySettings,
  type DutyType,
} from './dutyEngine';

// Firestore write promises resolve only on server ack; without a timeout a
// unreachable backend hangs the save spinner forever (Prompt 22 defect 1).
const WRITE_TIMEOUT_MS = 12000;
function withWriteTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('নেটওয়ার্ক ধীর — আবার চেষ্টা করুন।')),
        WRITE_TIMEOUT_MS
      );
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}
function updateDoc(
  ref: Parameters<typeof firestoreUpdateDoc>[0],
  data: Record<string, unknown>
): Promise<void> {
  return withWriteTimeout(firestoreUpdateDoc(ref, data));
}
function setDoc(
  ref: Parameters<typeof firestoreSetDoc>[0],
  data: Record<string, unknown>
): Promise<void> {
  return withWriteTimeout(firestoreSetDoc(ref, data));
}

export function subscribeDutyOverrides(
  messId: string,
  onData: (overrides: DutyOverride[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messes', messId, 'dutyOverrides'),
    limit(300)
  );

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => normalizeDutyOverrideDoc(d.id, d.data() as Record<string, unknown>))
        .filter((o) => Boolean(o.date));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function fetchDutyOverrides(messId: string): Promise<DutyOverride[]> {
  const q = query(collection(db, 'messes', messId, 'dutyOverrides'), limit(300));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => normalizeDutyOverrideDoc(d.id, d.data() as Record<string, unknown>))
    .filter((o) => Boolean(o.date));
}

export async function updateMessDutySettings(params: {
  messId: string;
  dutySettings: DutySettings;
  actorUid: string;
  actorName: string;
  auditText: string;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'messes', params.messId), {
      dutySettings: params.dutySettings,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `messes/${params.messId}`);
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: 'manager',
    type: 'duty',
    text: params.auditText,
  });
}

export async function markDutyDoneForDate(params: {
  messId: string;
  resolution: DutyDayResolution;
  existingOverride: DutyOverride | null;
  done: boolean;
  actorUid: string;
  actorName: string;
  actorRole: AuditActorRole;
}): Promise<void> {
  if (!params.resolution.memberId) {
    throw new Error('এই দিনের জন্য কোনো ডিউটি নির্ধারিত নেই।');
  }

  const overrideId = buildDutyOverrideId(params.resolution.date, params.resolution.type);
  const ref = doc(db, 'messes', params.messId, 'dutyOverrides', overrideId);

  try {
    if (params.existingOverride) {
      await updateDoc(ref, {
        done: params.done,
        doneBy: params.done ? params.actorUid : null,
        updatedBy: params.actorUid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        date: params.resolution.date,
        type: params.resolution.type,
        memberId: params.resolution.memberId,
        skippedMemberIds: [],
        done: params.done,
        doneBy: params.done ? params.actorUid : null,
        note: null,
        updatedBy: params.actorUid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      params.existingOverride ? OperationType.UPDATE : OperationType.CREATE,
      `messes/${params.messId}/dutyOverrides/${overrideId}`
    );
  }

  const memberName = params.resolution.member?.name ?? 'সদস্য';
  const dutyLabel = DUTY_TYPE_LABELS[params.resolution.type];
  const dateLabel = formatShortDayMonth(params.resolution.date, 'bn');

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: params.actorRole,
    type: 'duty',
    memberId: params.resolution.memberId,
    text: params.done
      ? `${dateLabel}-এর ${dutyLabel} শেষ চিহ্নিত করেছেন (${memberName})`
      : `${dateLabel}-এর ${dutyLabel} শেষ চিহ্ন সরিয়েছেন (${memberName})`,
  });
}

export async function skipDutyForDate(params: {
  messId: string;
  resolution: DutyDayResolution;
  existingOverride: DutyOverride | null;
  membersById: Map<string, { name: string }>;
  actorUid: string;
  actorName: string;
  actorRole: AuditActorRole;
}): Promise<{ nextMemberId: string | null }> {
  if (!params.resolution.memberId) {
    throw new Error('এই দিনে স্কিপ করার মতো কোনো ডিউটি নেই।');
  }

  const { nextMemberId, skippedMemberIds } = computeSkipOverride(params.resolution);
  const overrideId = buildDutyOverrideId(params.resolution.date, params.resolution.type);
  const ref = doc(db, 'messes', params.messId, 'dutyOverrides', overrideId);

  const skippedName =
    params.resolution.member?.name ??
    params.membersById.get(params.resolution.memberId)?.name ??
    'সদস্য';
  const nextName = nextMemberId
    ? (params.membersById.get(nextMemberId)?.name ?? 'পরের সদস্য')
    : 'কেউ নেই';

  const note = nextMemberId
    ? `${skippedName} পারবেন না, তাই ${nextName}-এর কাছে গেছে`
    : 'সবার স্কিপ — আজ ডিউটির কেউ নেই';

  try {
    if (params.existingOverride) {
      await updateDoc(ref, {
        memberId: nextMemberId,
        skippedMemberIds,
        done: false,
        doneBy: null,
        note: note.slice(0, 200),
        updatedBy: params.actorUid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        date: params.resolution.date,
        type: params.resolution.type,
        memberId: nextMemberId,
        skippedMemberIds,
        done: false,
        doneBy: null,
        note: note.slice(0, 200),
        updatedBy: params.actorUid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      params.existingOverride ? OperationType.UPDATE : OperationType.CREATE,
      `messes/${params.messId}/dutyOverrides/${overrideId}`
    );
  }

  const dutyLabel = DUTY_TYPE_LABELS[params.resolution.type];
  const dateLabel = formatShortDayMonth(params.resolution.date, 'bn');

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: params.actorRole,
    type: 'duty',
    memberId: params.resolution.memberId,
    text: nextMemberId
      ? `${dateLabel}-এর ${dutyLabel} স্কিপ করেছেন (${skippedName} → ${nextName})`
      : `${dateLabel}-এর ${dutyLabel} স্কিপ করেছেন — আজ ডিউটির কেউ নেই`,
    before: skippedName,
    after: nextName,
  });

  return { nextMemberId };
}

export async function swapDutyDays(params: {
  messId: string;
  type: DutyType;
  dayA: DutyDayResolution;
  dayB: DutyDayResolution;
  overrideA: DutyOverride | null;
  overrideB: DutyOverride | null;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  if (!params.dayA.memberId || !params.dayB.memberId) {
    throw new Error('দুই দিনেই ডিউটি নির্ধারিত থাকতে হবে।');
  }
  if (params.dayA.date === params.dayB.date) {
    throw new Error('দুটি আলাদা দিন বেছে নিন।');
  }

  const idA = buildDutyOverrideId(params.dayA.date, params.type);
  const idB = buildDutyOverrideId(params.dayB.date, params.type);
  const refA = doc(db, 'messes', params.messId, 'dutyOverrides', idA);
  const refB = doc(db, 'messes', params.messId, 'dutyOverrides', idB);

  const labelA = formatShortDayMonth(params.dayA.date, 'bn');
  const labelB = formatShortDayMonth(params.dayB.date, 'bn');
  const nameA = params.dayA.member?.name ?? 'সদস্য';
  const nameB = params.dayB.member?.name ?? 'সদস্য';

  const batch = writeBatch(db);
  batch.set(refA, {
    date: params.dayA.date,
    type: params.type,
    memberId: params.dayB.memberId,
    skippedMemberIds: params.overrideA?.skippedMemberIds ?? [],
    done: false,
    doneBy: null,
    note: `বদল: ${labelB}-এর সাথে`.slice(0, 200),
    updatedBy: params.actorUid,
    updatedAt: serverTimestamp(),
  });
  batch.set(refB, {
    date: params.dayB.date,
    type: params.type,
    memberId: params.dayA.memberId,
    skippedMemberIds: params.overrideB?.skippedMemberIds ?? [],
    done: false,
    doneBy: null,
    note: `বদল: ${labelA}-এর সাথে`.slice(0, 200),
    updatedBy: params.actorUid,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `messes/${params.messId}/dutyOverrides`
    );
  }

  const dutyLabel = DUTY_TYPE_LABELS[params.type];
  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: 'manager',
    type: 'duty',
    text: `${dutyLabel} বদল করেছেন: ${labelA} (${nameA}) ↔ ${labelB} (${nameB})`,
    before: `${labelA}: ${nameA}, ${labelB}: ${nameB}`,
    after: `${labelA}: ${nameB}, ${labelB}: ${nameA}`,
  });
}
