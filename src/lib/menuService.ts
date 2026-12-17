import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { appendAuditLog } from './auditService';
import { getTodayDhakaYMD, isValidYMD } from './dateUtils';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  buildFoodRatingId,
  createEmptyStarCounts,
  MENU_CONSTRAINTS,
  normalizeWeeklyMenuDays,
  type FoodRatingAggregate,
  type FoodRatingBallot,
  type FoodRatingComment,
  type FoodRatingStarKey,
  type MealSlot,
  type MenuOverride,
  type SpecialMealFlags,
  type WeeklyMenu,
  type WeeklyMenuDays,
} from './menuEngine';
import type { MessMember } from './messService';
import { notifyMenuUpdated, notifySpecialMealScheduled } from './notificationService';

function normalizeWeeklyMenuDoc(
  messId: string,
  data: Record<string, unknown>
): WeeklyMenu {
  const daysRaw =
    data.days && typeof data.days === 'object'
      ? (data.days as Record<string, Record<string, unknown>>)
      : null;
  return {
    messId,
    days: normalizeWeeklyMenuDays(daysRaw),
    updatedBy: String(data.updatedBy ?? ''),
    updatedByName: String(data.updatedByName ?? ''),
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
  };
}

function normalizeMenuOverrideDoc(
  docId: string,
  data: Record<string, unknown>
): MenuOverride {
  const sfRaw =
    data.specialFlags && typeof data.specialFlags === 'object'
      ? (data.specialFlags as Record<string, unknown>)
      : {};
  const cleanOptStr = (v: unknown, max: number) => {
    if (typeof v !== 'string') return null;
    const t = v.trim().slice(0, max);
    return t.length > 0 ? t : null;
  };
  return {
    id: docId,
    messId: String(data.messId ?? ''),
    date: String(data.date ?? docId),
    breakfast: cleanOptStr(data.breakfast, MENU_CONSTRAINTS.DISH_MAX),
    lunch: cleanOptStr(data.lunch, MENU_CONSTRAINTS.DISH_MAX),
    dinner: cleanOptStr(data.dinner, MENU_CONSTRAINTS.DISH_MAX),
    specialFlags: {
      breakfast: sfRaw.breakfast === true,
      lunch: sfRaw.lunch === true,
      dinner: sfRaw.dinner === true,
    },
    note: cleanOptStr(data.note, MENU_CONSTRAINTS.NOTE_MAX),
    linkedPollId:
      typeof data.linkedPollId === 'string' && data.linkedPollId.trim()
        ? data.linkedPollId.trim()
        : null,
    updatedBy: String(data.updatedBy ?? ''),
    updatedByName: String(data.updatedByName ?? ''),
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
  };
}

function normalizeFoodRatingAggregateDoc(
  docId: string,
  data: Record<string, unknown>
): FoodRatingAggregate {
  const scRaw =
    data.starCounts && typeof data.starCounts === 'object'
      ? (data.starCounts as Record<string, unknown>)
      : {};
  const starCounts = createEmptyStarCounts();
  (['1', '2', '3', '4', '5'] as FoodRatingStarKey[]).forEach((k) => {
    const val = Number(scRaw[k] ?? 0);
    starCounts[k] = Number.isFinite(val) && val >= 0 ? Math.round(val) : 0;
  });

  const totalRatings = Math.max(0, Math.round(Number(data.totalRatings ?? 0)));
  const sumStars = Math.max(0, Math.round(Number(data.sumStars ?? 0)));
  const mealRaw = String(data.meal ?? 'lunch');
  const meal: MealSlot =
    mealRaw === 'breakfast' || mealRaw === 'dinner' ? mealRaw : 'lunch';

  const recentRaw = Array.isArray(data.recentComments) ? data.recentComments : [];
  const recentComments: FoodRatingComment[] = recentRaw
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .map((c) => {
      const s = Math.min(5, Math.max(1, Math.round(Number(c.stars ?? 5)))) as
        | 1
        | 2
        | 3
        | 4
        | 5;
      return {
        id: String(c.id ?? ''),
        stars: s,
        text: String(c.text ?? '').trim(),
        createdDate: String(c.createdDate ?? ''),
      };
    })
    .filter((c) => c.id.length > 0 && c.text.length > 0 && isValidYMD(c.createdDate));

  return {
    id: docId,
    messId: String(data.messId ?? ''),
    date: String(data.date ?? ''),
    meal,
    menuText: String(data.menuText ?? ''),
    starCounts,
    totalRatings,
    sumStars,
    average: totalRatings > 0 ? Number((sumStars / totalRatings).toFixed(2)) : 0,
    recentComments,
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
  };
}

export function subscribeWeeklyMenu(
  messId: string,
  onData: (menu: WeeklyMenu | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `messes/${messId}/menu/weekly`;
  const ref = doc(db, 'messes', messId, 'menu', 'weekly');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(normalizeWeeklyMenuDoc(messId, snap.data() as Record<string, unknown>));
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeMenuOverrides(
  messId: string,
  onData: (overrides: MenuOverride[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `messes/${messId}/menuOverrides`;
  const q = query(
    collection(db, 'messes', messId, 'menuOverrides'),
    orderBy('date', 'desc'),
    limit(90)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) =>
          normalizeMenuOverrideDoc(d.id, d.data() as Record<string, unknown>)
        )
      );
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeFoodRatings(
  messId: string,
  onData: (ratings: FoodRatingAggregate[]) => void,
  onError?: (err: unknown) => void,
  limitCount = 120
): Unsubscribe {
  const path = `messes/${messId}/foodRatings`;
  const q = query(
    collection(db, 'messes', messId, 'foodRatings'),
    orderBy('date', 'desc'),
    limit(limitCount)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) =>
          normalizeFoodRatingAggregateDoc(d.id, d.data() as Record<string, unknown>)
        )
      );
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function saveWeeklyMenu(params: {
  messId: string;
  messName: string;
  days: WeeklyMenuDays;
  actorUid: string;
  actorName: string;
  isManager: boolean;
  members: ReadonlyArray<MessMember>;
  notifyMembers?: boolean;
}): Promise<void> {
  const normalizedDays = normalizeWeeklyMenuDays(params.days);
  const path = `messes/${params.messId}/menu/weekly`;
  const ref = doc(db, 'messes', params.messId, 'menu', 'weekly');

  try {
    await setDoc(ref, {
      messId: params.messId,
      days: normalizedDays,
      updatedBy: params.actorUid,
      updatedByName: params.actorName.trim().slice(0, 100) || 'ম্যানেজার',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: params.isManager ? 'manager' : 'member',
    type: 'menu',
    text: 'সাপ্তাহিক মেনু আপডেট করা হয়েছে',
  });

  if (params.notifyMembers) {
    void notifyMenuUpdated({
      messId: params.messId,
      messName: params.messName,
      actorUid: params.actorUid,
      members: params.members,
    });
  }
}

export async function saveMenuOverride(params: {
  messId: string;
  messName: string;
  date: string;
  breakfast?: string | null;
  lunch?: string | null;
  dinner?: string | null;
  specialFlags: SpecialMealFlags;
  note?: string | null;
  linkedPollId?: string | null;
  actorUid: string;
  actorName: string;
  isManager: boolean;
  members: ReadonlyArray<MessMember>;
  notifySpecial?: boolean;
  preserveOtherSlots?: boolean;
}): Promise<void> {
  if (!isValidYMD(params.date)) {
    throw new Error('Invalid date');
  }

  const cleanStr = (val: string | null | undefined, max: number) => {
    if (!val) return null;
    const t = val.trim().slice(0, max);
    return t.length > 0 ? t : null;
  };

  const path = `messes/${params.messId}/menuOverrides/${params.date}`;
  const ref = doc(db, 'messes', params.messId, 'menuOverrides', params.date);

  let existing: MenuOverride | null = null;
  if (params.preserveOtherSlots) {
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        existing = normalizeMenuOverrideDoc(
          snap.id,
          snap.data() as Record<string, unknown>
        );
      }
    } catch {
      existing = null;
    }
  }

  const breakfast =
    params.breakfast !== undefined
      ? cleanStr(params.breakfast, MENU_CONSTRAINTS.DISH_MAX)
      : (existing?.breakfast ?? null);
  const lunch =
    params.lunch !== undefined
      ? cleanStr(params.lunch, MENU_CONSTRAINTS.DISH_MAX)
      : (existing?.lunch ?? null);
  const dinner =
    params.dinner !== undefined
      ? cleanStr(params.dinner, MENU_CONSTRAINTS.DISH_MAX)
      : (existing?.dinner ?? null);
  const note =
    params.note !== undefined
      ? cleanStr(params.note, MENU_CONSTRAINTS.NOTE_MAX)
      : (existing?.note ?? null);
  const linkedPollId =
    params.linkedPollId !== undefined
      ? cleanStr(params.linkedPollId, 128)
      : (existing?.linkedPollId ?? null);

  const mergedFlags: SpecialMealFlags = {
    breakfast:
      params.breakfast !== undefined
        ? Boolean(params.specialFlags.breakfast)
        : Boolean(existing?.specialFlags.breakfast || params.specialFlags.breakfast),
    lunch:
      params.lunch !== undefined
        ? Boolean(params.specialFlags.lunch)
        : Boolean(existing?.specialFlags.lunch || params.specialFlags.lunch),
    dinner:
      params.dinner !== undefined
        ? Boolean(params.specialFlags.dinner)
        : Boolean(existing?.specialFlags.dinner || params.specialFlags.dinner),
  };

  const hasSpecial =
    mergedFlags.breakfast || mergedFlags.lunch || mergedFlags.dinner;

  if (!breakfast && !lunch && !dinner && !note && !hasSpecial && !linkedPollId) {
    await clearMenuOverride({
      messId: params.messId,
      date: params.date,
      actorUid: params.actorUid,
      actorName: params.actorName,
      isManager: params.isManager,
    });
    return;
  }

  try {
    await setDoc(ref, {
      messId: params.messId,
      date: params.date,
      breakfast,
      lunch,
      dinner,
      specialFlags: mergedFlags,
      note,
      linkedPollId,
      updatedBy: params.actorUid,
      updatedByName: params.actorName.trim().slice(0, 100) || 'ম্যানেজার',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  const summaryParts = [breakfast, lunch, dinner].filter(Boolean);
  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: params.isManager ? 'manager' : 'member',
    type: 'menu',
    text: hasSpecial
      ? `${params.date} তারিখে বিশেষ খাবার ও মেনু পরিবর্তন সেট হয়েছে`
      : `${params.date} তারিখের মেনু পরিবর্তন করা হয়েছে`,
    after: summaryParts.join(' · ').slice(0, 300) || null,
  });

  if (params.notifySpecial && hasSpecial) {
    const specialDish =
      (params.specialFlags.lunch && lunch) ||
      (params.specialFlags.dinner && dinner) ||
      (params.specialFlags.breakfast && breakfast) ||
      summaryParts[0] ||
      'বিশেষ খাবার';
    void notifySpecialMealScheduled({
      messId: params.messId,
      messName: params.messName,
      date: params.date,
      dishSummary: specialDish,
      actorUid: params.actorUid,
      members: params.members,
    });
  }
}

export async function clearMenuOverride(params: {
  messId: string;
  date: string;
  actorUid: string;
  actorName: string;
  isManager: boolean;
}): Promise<void> {
  if (!isValidYMD(params.date)) return;
  const path = `messes/${params.messId}/menuOverrides/${params.date}`;
  const ref = doc(db, 'messes', params.messId, 'menuOverrides', params.date);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: params.isManager ? 'manager' : 'member',
    type: 'menu',
    text: `${params.date} তারিখের মেনু পরিবর্তন সরানো হয়েছে`,
  });
}

export async function fetchMyFoodRatingBallot(
  messId: string,
  dateYMD: string,
  meal: MealSlot,
  uid: string
): Promise<FoodRatingBallot | null> {
  if (!isValidYMD(dateYMD) || !uid) return null;
  const ratingId = buildFoodRatingId(dateYMD, meal);
  const path = `messes/${messId}/foodRatings/${ratingId}/ballots/${uid}`;
  try {
    const snap = await getDoc(
      doc(db, 'messes', messId, 'foodRatings', ratingId, 'ballots', uid)
    );
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, unknown>;
    const stars = Math.min(5, Math.max(1, Math.round(Number(d.stars ?? 5)))) as
      | 1
      | 2
      | 3
      | 4
      | 5;
    return {
      uid: String(d.uid ?? uid),
      stars,
      comment:
        typeof d.comment === 'string' && d.comment.trim() ? d.comment.trim() : null,
      commentId:
        typeof d.commentId === 'string' && d.commentId.trim()
          ? d.commentId.trim()
          : null,
      createdAt: (d.createdAt as Timestamp | null | undefined) ?? null,
      updatedAt: (d.updatedAt as Timestamp | null | undefined) ?? null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

function generateAnonymousCommentId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `c_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Atomically records or updates a strictly anonymous food rating.
 * Never attaches uid or voterName to aggregate starCounts or recentComments.
 */
export async function submitFoodRating(params: {
  messId: string;
  date: string;
  meal: MealSlot;
  menuText: string;
  stars: 1 | 2 | 3 | 4 | 5;
  comment?: string;
  actorUid: string;
}): Promise<void> {
  const todayYMD = getTodayDhakaYMD();
  if (!isValidYMD(params.date) || params.date > todayYMD) {
    throw new Error('Cannot rate future meals');
  }
  const safeStars = Math.min(5, Math.max(1, Math.round(params.stars))) as
    | 1
    | 2
    | 3
    | 4
    | 5;
  const trimmedComment = (params.comment ?? '')
    .trim()
    .slice(0, MENU_CONSTRAINTS.COMMENT_MAX);
  const ratingId = buildFoodRatingId(params.date, params.meal);
  const path = `messes/${params.messId}/foodRatings/${ratingId}`;

  const aggRef = doc(db, 'messes', params.messId, 'foodRatings', ratingId);
  const ballotRef = doc(
    db,
    'messes',
    params.messId,
    'foodRatings',
    ratingId,
    'ballots',
    params.actorUid
  );

  try {
    await runTransaction(db, async (tx) => {
      const [aggSnap, ballotSnap] = await Promise.all([
        tx.get(aggRef),
        tx.get(ballotRef),
      ]);

      const starCounts = createEmptyStarCounts();
      let existingComments: FoodRatingComment[] = [];

      if (aggSnap.exists()) {
        const prevAgg = normalizeFoodRatingAggregateDoc(
          aggSnap.id,
          aggSnap.data() as Record<string, unknown>
        );
        (['1', '2', '3', '4', '5'] as FoodRatingStarKey[]).forEach((k) => {
          starCounts[k] = prevAgg.starCounts[k];
        });
        existingComments = [...prevAgg.recentComments];
      }

      let prevCommentId: string | null = null;
      let prevCreatedAt: Timestamp | null = null;

      if (ballotSnap.exists()) {
        const prevBallot = ballotSnap.data() as Record<string, unknown>;
        const oldStar = Math.min(
          5,
          Math.max(1, Math.round(Number(prevBallot.stars ?? safeStars)))
        ) as 1 | 2 | 3 | 4 | 5;
        const oldKey = String(oldStar) as FoodRatingStarKey;
        starCounts[oldKey] = Math.max(0, starCounts[oldKey] - 1);
        prevCommentId =
          typeof prevBallot.commentId === 'string' && prevBallot.commentId.trim()
            ? prevBallot.commentId.trim()
            : null;
        prevCreatedAt =
          (prevBallot.createdAt as Timestamp | null | undefined) ?? null;
      }

      const newKey = String(safeStars) as FoodRatingStarKey;
      starCounts[newKey] = starCounts[newKey] + 1;

      const totalRatings =
        starCounts['1'] +
        starCounts['2'] +
        starCounts['3'] +
        starCounts['4'] +
        starCounts['5'];
      const sumStars =
        starCounts['1'] * 1 +
        starCounts['2'] * 2 +
        starCounts['3'] * 3 +
        starCounts['4'] * 4 +
        starCounts['5'] * 5;

      // Remove this voter's prior anonymous comment if any (matched by opaque commentId only)
      const filteredComments = prevCommentId
        ? existingComments.filter((c) => c.id !== prevCommentId)
        : existingComments;

      let nextCommentId: string | null = null;
      let nextComments = filteredComments;
      if (trimmedComment.length > 0) {
        nextCommentId = prevCommentId ?? generateAnonymousCommentId();
        const newEntry: FoodRatingComment = {
          id: nextCommentId,
          stars: safeStars,
          text: trimmedComment,
          createdDate: todayYMD,
        };
        nextComments = [newEntry, ...filteredComments].slice(
          0,
          MENU_CONSTRAINTS.MAX_RECENT_COMMENTS
        );
      }

      const menuText = params.menuText.trim().slice(0, MENU_CONSTRAINTS.DISH_MAX);

      tx.set(aggRef, {
        messId: params.messId,
        date: params.date,
        meal: params.meal,
        menuText,
        starCounts,
        totalRatings,
        sumStars,
        recentComments: nextComments,
        updatedAt: serverTimestamp(),
      });

      tx.set(ballotRef, {
        uid: params.actorUid,
        stars: safeStars,
        comment: trimmedComment.length > 0 ? trimmedComment : null,
        commentId: nextCommentId,
        createdAt: prevCreatedAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
