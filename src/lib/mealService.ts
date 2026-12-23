import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { isValidYMD, listDatesInRange } from './dateUtils';
import {
  computeEntryTotalWeight,
  getMemberEligibilityForDate,
  isMealLockedForMember,
  isValidMealWeight,
  MAX_GUESTS_PER_MEAL,
  mealEntryKey,
  normalizeMealSettings,
  resolveMemberDayMeal,
  resolveMemberMealEntry,
  type MealEligibleMember,
  type MealEntry,
  type MealGuests,
  type MealSettings,
  type MealType,
  type MealWeights,
} from './mealEngine';

function normalizeGuestNum(val: unknown): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Math.min(MAX_GUESTS_PER_MEAL, Math.max(0, Math.round(val)));
}

export function normalizeMealEntryDoc(
  docId: string,
  data: Record<string, unknown>,
  fallbackSettings: MealSettings
): MealEntry | null {
  const date = typeof data.date === 'string' && isValidYMD(data.date) ? data.date : null;
  const memberId = typeof data.memberId === 'string' && data.memberId ? data.memberId : null;
  if (!date || !memberId) return null;

  const rawGuests = (data.guests && typeof data.guests === 'object'
    ? data.guests
    : {}) as Record<string, unknown>;
  const guests: MealGuests = {
    breakfast: normalizeGuestNum(rawGuests.breakfast),
    lunch: normalizeGuestNum(rawGuests.lunch),
    dinner: normalizeGuestNum(rawGuests.dinner),
  };

  const rawWeights = (data.weightsUsed && typeof data.weightsUsed === 'object'
    ? data.weightsUsed
    : {}) as Record<string, unknown>;
  const weightsUsed: MealWeights = {
    breakfast: isValidMealWeight(rawWeights.breakfast)
      ? rawWeights.breakfast
      : fallbackSettings.weights.breakfast,
    lunch: isValidMealWeight(rawWeights.lunch)
      ? rawWeights.lunch
      : fallbackSettings.weights.lunch,
    dinner: isValidMealWeight(rawWeights.dinner)
      ? rawWeights.dinner
      : fallbackSettings.weights.dinner,
  };

  const breakfast = Boolean(data.breakfast);
  const lunch = Boolean(data.lunch);
  const dinner = Boolean(data.dinner);

  const computedWeight = computeEntryTotalWeight({
    breakfast,
    lunch,
    dinner,
    guests,
    weightsUsed,
  });

  const totalWeight =
    typeof data.totalWeight === 'number' && Number.isFinite(data.totalWeight)
      ? Math.round(data.totalWeight * 100) / 100
      : computedWeight;

  return {
    id: docId,
    date,
    memberId,
    breakfast,
    lunch,
    dinner,
    guests,
    weightsUsed,
    totalWeight,
    updatedBy: String(data.updatedBy ?? ''),
    updatedAt: data.updatedAt as Timestamp | undefined,
  };
}

export async function fetchMealsForDate(
  messId: string,
  dateYMD: string,
  fallbackSettings: MealSettings
): Promise<MealEntry[]> {
  const path = `messes/${messId}/meals`;
  try {
    const q = query(
      collection(db, 'messes', messId, 'meals'),
      where('date', '==', dateYMD),
      limit(250)
    );
    const snap = await getDocs(q);
    const entries: MealEntry[] = [];
    for (const d of snap.docs) {
      const normalized = normalizeMealEntryDoc(
        d.id,
        d.data() as Record<string, unknown>,
        fallbackSettings
      );
      if (normalized) entries.push(normalized);
    }
    return entries;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchMealsForRange(
  messId: string,
  startDate: string,
  endDate: string,
  fallbackSettings: MealSettings
): Promise<MealEntry[]> {
  const path = `messes/${messId}/meals`;
  try {
    const q = query(
      collection(db, 'messes', messId, 'meals'),
      where('date', '>=', startDate),
      where('date', '<=', endDate),
      limit(5000)
    );
    const snap = await getDocs(q);
    const entries: MealEntry[] = [];
    for (const d of snap.docs) {
      const normalized = normalizeMealEntryDoc(
        d.id,
        d.data() as Record<string, unknown>,
        fallbackSettings
      );
      if (normalized) entries.push(normalized);
    }
    return entries;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveMealEntry(params: {
  messId: string;
  date: string;
  memberId: string;
  breakfast: boolean;
  lunch: boolean;
  dinner: boolean;
  guests: MealGuests;
  settings: MealSettings;
  actorUid: string;
}): Promise<MealEntry> {
  const entryId = mealEntryKey(params.date, params.memberId);
  const safeBreakfast = params.settings.breakfastEnabled ? Boolean(params.breakfast) : false;
  const safeGuests: MealGuests = {
    breakfast: params.settings.breakfastEnabled
      ? normalizeGuestNum(params.guests.breakfast)
      : 0,
    lunch: normalizeGuestNum(params.guests.lunch),
    dinner: normalizeGuestNum(params.guests.dinner),
  };
  const weightsUsed: MealWeights = { ...params.settings.weights };
  const totalWeight = computeEntryTotalWeight({
    breakfast: safeBreakfast,
    lunch: Boolean(params.lunch),
    dinner: Boolean(params.dinner),
    guests: safeGuests,
    weightsUsed,
  });

  const payload = {
    date: params.date,
    memberId: params.memberId,
    breakfast: safeBreakfast,
    lunch: Boolean(params.lunch),
    dinner: Boolean(params.dinner),
    guests: safeGuests,
    weightsUsed,
    totalWeight,
    updatedBy: params.actorUid,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'messes', params.messId, 'meals', entryId), payload);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `messes/${params.messId}/meals/${entryId}`
    );
  }

  return {
    id: entryId,
    date: params.date,
    memberId: params.memberId,
    breakfast: safeBreakfast,
    lunch: Boolean(params.lunch),
    dinner: Boolean(params.dinner),
    guests: safeGuests,
    weightsUsed,
    totalWeight,
    updatedBy: params.actorUid,
  };
}

export async function deleteMealEntry(
  messId: string,
  dateYMD: string,
  memberId: string
): Promise<void> {
  const entryId = mealEntryKey(dateYMD, memberId);
  try {
    await deleteDoc(doc(db, 'messes', messId, 'meals', entryId));
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `messes/${messId}/meals/${entryId}`
    );
  }
}

export interface RangeChangePlan {
  targetDates: string[];
  entriesToWrite: MealEntry[];
}

/**
 * Pure planner for range on/off so the confirmation dialog shows the exact count of days
 * that will actually be updated (respecting join/leave bounds and member cutoffs).
 */
export function buildMealRangePlan(params: {
  member: MealEligibleMember;
  fromDate: string;
  toDate: string;
  selectedMeals: Record<MealType, boolean>;
  turnOn: boolean;
  isManager: boolean;
  settings: MealSettings;
  existingEntries: ReadonlyMap<string, MealEntry>;
  actorUid: string;
  clock?: { todayYMD?: string; nowHHMM?: string };
}): RangeChangePlan {
  const dates = listDatesInRange(params.fromDate, params.toDate);
  const targetDates: string[] = [];
  const entriesToWrite: MealEntry[] = [];

  for (const dateYMD of dates) {
    if (getMemberEligibilityForDate(params.member, dateYMD) !== 'eligible') {
      continue;
    }

    const existing = resolveMemberMealEntry(params.existingEntries, dateYMD, params.member);
    const current = resolveMemberDayMeal(params.member, dateYMD, existing, params.settings);

    const canTouchBreakfast =
      params.settings.breakfastEnabled &&
      params.selectedMeals.breakfast &&
      (params.isManager ||
        !isMealLockedForMember('breakfast', dateYMD, params.settings, params.clock));
    const canTouchLunch =
      params.selectedMeals.lunch &&
      (params.isManager ||
        !isMealLockedForMember('lunch', dateYMD, params.settings, params.clock));
    const canTouchDinner =
      params.selectedMeals.dinner &&
      (params.isManager ||
        !isMealLockedForMember('dinner', dateYMD, params.settings, params.clock));

    if (!canTouchBreakfast && !canTouchLunch && !canTouchDinner) {
      continue;
    }

    const nextBreakfast = params.settings.breakfastEnabled
      ? canTouchBreakfast
        ? params.turnOn
        : current.breakfast
      : false;
    const nextLunch = canTouchLunch ? params.turnOn : current.lunch;
    const nextDinner = canTouchDinner ? params.turnOn : current.dinner;
    const nextGuests: MealGuests = {
      breakfast: params.settings.breakfastEnabled ? current.guests.breakfast : 0,
      lunch: current.guests.lunch,
      dinner: current.guests.dinner,
    };

    const weightsUsed: MealWeights = { ...params.settings.weights };
    const totalWeight = computeEntryTotalWeight({
      breakfast: nextBreakfast,
      lunch: nextLunch,
      dinner: nextDinner,
      guests: nextGuests,
      weightsUsed,
    });

    targetDates.push(dateYMD);
    entriesToWrite.push({
      id: mealEntryKey(dateYMD, params.member.id),
      date: dateYMD,
      memberId: params.member.id,
      breakfast: nextBreakfast,
      lunch: nextLunch,
      dinner: nextDinner,
      guests: nextGuests,
      weightsUsed,
      totalWeight,
      updatedBy: params.actorUid,
    });
  }

  return { targetDates, entriesToWrite };
}

export async function commitMealRangePlan(
  messId: string,
  entriesToWrite: MealEntry[]
): Promise<void> {
  if (entriesToWrite.length === 0) return;

  const CHUNK_SIZE = 400;
  for (let i = 0; i < entriesToWrite.length; i += CHUNK_SIZE) {
    const chunk = entriesToWrite.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const entry of chunk) {
      batch.set(doc(db, 'messes', messId, 'meals', entry.id), {
        date: entry.date,
        memberId: entry.memberId,
        breakfast: entry.breakfast,
        lunch: entry.lunch,
        dinner: entry.dinner,
        guests: entry.guests,
        weightsUsed: entry.weightsUsed,
        totalWeight: entry.totalWeight,
        updatedBy: entry.updatedBy,
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `messes/${messId}/meals`);
    }
  }
}

export async function updateMessMealSettings(
  messId: string,
  rawSettings: MealSettings
): Promise<MealSettings> {
  const clean = normalizeMealSettings(rawSettings);
  const batch = writeBatch(db);
  batch.update(doc(db, 'messes', messId), {
    mealSettings: clean,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `messes/${messId}`);
  }

  return clean;
}

export interface MealComment {
  id: string;
  date: string;
  memberId: string;
  note: string;
  updatedBy: string;
  updatedAt?: Timestamp;
}

export async function fetchMealCommentsForDate(
  messId: string,
  dateYMD: string
): Promise<MealComment[]> {
  if (!isValidYMD(dateYMD)) return [];
  const q = query(
    collection(db, 'messes', messId, 'mealComments'),
    where('date', '==', dateYMD),
    limit(150)
  );
  try {
    const snap = await getDocs(q);
    const out: MealComment[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      const memberId = typeof data.memberId === 'string' ? data.memberId : '';
      const note = typeof data.note === 'string' ? data.note : '';
      const updatedBy = typeof data.updatedBy === 'string' ? data.updatedBy : '';
      if (!memberId || !note.trim()) return;
      out.push({
        id: docSnap.id,
        date: dateYMD,
        memberId,
        note: note.trim(),
        updatedBy,
        updatedAt: data.updatedAt as Timestamp | undefined,
      });
    });
    return out;
  } catch (error) {
    console.warn('Could not load meal comments:', error);
    return [];
  }
}

export async function saveMealComment(
  messId: string,
  params: {
    dateYMD: string;
    memberId: string;
    note: string;
    actorUid: string;
  }
): Promise<void> {
  const cleanNote = params.note.trim().slice(0, 240);
  const docRef = doc(
    db,
    'messes',
    messId,
    'mealComments',
    mealEntryKey(params.dateYMD, params.memberId)
  );
  try {
    await setDoc(docRef, {
      date: params.dateYMD,
      memberId: params.memberId,
      note: cleanNote,
      updatedBy: params.actorUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `messes/${messId}/mealComments/${mealEntryKey(params.dateYMD, params.memberId)}`
    );
  }
}

