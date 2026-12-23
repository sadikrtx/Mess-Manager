import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  FEED_CONSTRAINTS,
  makeFeedInterestId,
  makeFeedItemKey,
  type FeedAuthorRole,
  type FeedComment,
  type FeedPost,
  type FeedPostStatus,
  type FeedPostType,
  type FeedTargetType,
  type SeatAlertPref,
} from './feedEngine';
import type { ToLetPreferredType } from './toLetEngine';
import { flagContentByKeywordsIfMatched } from './moderationService';

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return 0;
}

function normalizeFeedPost(id: string, data: Record<string, unknown>): FeedPost {
  const type: FeedPostType = data.type === 'tips' ? 'tips' : 'looking';
  const roleRaw = data.authorRole;
  const authorRole: FeedAuthorRole =
    roleRaw === 'manager' || roleRaw === 'admin' || roleRaw === 'member'
      ? roleRaw
      : 'user';
  const statusRaw = data.status;
  const status: FeedPostStatus =
    statusRaw === 'closed' || statusRaw === 'hidden' || statusRaw === 'removed'
      ? statusRaw
      : 'active';
  const prefRaw = data.preferredMemberType;
  const preferredMemberType: ToLetPreferredType =
    prefRaw === 'student' || prefRaw === 'working' ? prefRaw : 'all';

  return {
    id,
    type,
    authorUid: typeof data.authorUid === 'string' ? data.authorUid : '',
    authorName: typeof data.authorName === 'string' ? data.authorName : 'ব্যবহারকারী',
    authorRole,
    // Strictly never expose mess badge on member looking posts even if malformed
    authorMessId:
      type === 'tips' && typeof data.authorMessId === 'string'
        ? data.authorMessId
        : null,
    authorMessName:
      type === 'tips' && typeof data.authorMessName === 'string'
        ? data.authorMessName
        : null,
    area: typeof data.area === 'string' ? data.area : '',
    title: typeof data.title === 'string' ? data.title : '',
    body: typeof data.body === 'string' ? data.body : '',
    budgetMin: typeof data.budgetMin === 'number' ? data.budgetMin : null,
    budgetMax: typeof data.budgetMax === 'number' ? data.budgetMax : null,
    moveInDate: typeof data.moveInDate === 'string' ? data.moveInDate : null,
    preferredMemberType,
    status,
    moderatedReason:
      typeof data.moderatedReason === 'string' ? data.moderatedReason : null,
    moderatedByEmail:
      typeof data.moderatedByEmail === 'string' ? data.moderatedByEmail : null,
    createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
    createdAtMs: tsToMs(data.createdAt),
    updatedAt: data.updatedAt instanceof Timestamp ? data.updatedAt : null,
    updatedAtMs: tsToMs(data.updatedAt),
  };
}

function normalizeFeedComment(
  id: string,
  data: Record<string, unknown>
): FeedComment {
  const roleRaw = data.authorRole;
  const authorRole: FeedAuthorRole =
    roleRaw === 'manager' || roleRaw === 'admin' || roleRaw === 'member'
      ? roleRaw
      : 'user';
  return {
    id,
    targetType: data.targetType === 'tolet' ? 'tolet' : 'post',
    targetId: typeof data.targetId === 'string' ? data.targetId : '',
    postOwnerUid: typeof data.postOwnerUid === 'string' ? data.postOwnerUid : '',
    parentId: typeof data.parentId === 'string' && data.parentId ? data.parentId : null,
    authorUid: typeof data.authorUid === 'string' ? data.authorUid : '',
    authorName: typeof data.authorName === 'string' ? data.authorName : 'ব্যবহারকারী',
    authorRole,
    authorMessName:
      typeof data.authorMessName === 'string' && data.authorMessName
        ? data.authorMessName
        : null,
    text: typeof data.text === 'string' ? data.text : '',
    deleted: data.deleted === true,
    hidden: data.hidden === true,
    hiddenReason:
      typeof data.hiddenReason === 'string' ? data.hiddenReason : null,
    createdAt: data.createdAt instanceof Timestamp ? data.createdAt : null,
    createdAtMs: tsToMs(data.createdAt),
    updatedAt: data.updatedAt instanceof Timestamp ? data.updatedAt : null,
    updatedAtMs: tsToMs(data.updatedAt),
  };
}

export function subscribeFeedPosts(
  onData: (posts: FeedPost[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'feedPosts'),
    orderBy('createdAt', 'desc'),
    limit(FEED_CONSTRAINTS.FEED_LIMIT)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        normalizeFeedPost(d.id, d.data() as Record<string, unknown>)
      );
      onData(list);
    },
    (err) => {
      console.error('subscribeFeedPosts error:', err);
      onError?.(err);
    }
  );
}

/**
 * Creates a 'looking' (any signed-in user) or 'tips' (manager/admin) feed post.
 * PRIVACY: Never calls notificationService or notifies any mess manager when
 * an active member publishes a 'looking' post.
 */
export async function createFeedPost(params: {
  type: FeedPostType;
  authorUid: string;
  authorName: string;
  authorRole: FeedAuthorRole;
  authorMessId?: string | null;
  authorMessName?: string | null;
  area: string;
  title: string;
  body: string;
  budgetMin?: number | null;
  budgetMax?: number | null;
  moveInDate?: string | null;
  preferredMemberType: ToLetPreferredType;
}): Promise<string> {
  const isTips = params.type === 'tips';
  const payload = {
    type: params.type,
    authorUid: params.authorUid,
    authorName: params.authorName.trim().slice(0, 100) || 'ব্যবহারকারী',
    authorRole: isTips ? params.authorRole : params.authorRole === 'admin' ? 'admin' : 'user',
    // Strictly null out mess identity on looking posts to guarantee privacy
    authorMessId: isTips ? params.authorMessId ?? null : null,
    authorMessName: isTips ? (params.authorMessName ?? '').trim().slice(0, 100) || null : null,
    area: params.area.trim().slice(0, FEED_CONSTRAINTS.AREA_MAX),
    title: params.title.trim().slice(0, FEED_CONSTRAINTS.TITLE_MAX),
    body: params.body.trim().slice(0, FEED_CONSTRAINTS.BODY_MAX),
    budgetMin:
      !isTips && typeof params.budgetMin === 'number' && params.budgetMin >= 0
        ? Math.round(params.budgetMin)
        : null,
    budgetMax:
      !isTips && typeof params.budgetMax === 'number' && params.budgetMax >= 0
        ? Math.round(params.budgetMax)
        : null,
    moveInDate: !isTips && params.moveInDate ? params.moveInDate.trim() : null,
    preferredMemberType: params.preferredMemberType,
    status: 'active',
    moderatedReason: null,
    moderatedByEmail: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const ref = await addDoc(collection(db, 'feedPosts'), payload);
  void flagContentByKeywordsIfMatched({
    text: `${payload.title} ${payload.body} ${payload.area}`,
    targetType: params.type,
    targetId: ref.id,
    postId: ref.id,
    messId: payload.authorMessId || 'feed',
    messName: payload.authorMessName || payload.title,
    postArea: payload.area,
    authorUid: payload.authorUid,
    authorName: payload.authorName,
  });
  return ref.id;
}

export async function updateFeedPost(params: {
  postId: string;
  area: string;
  title: string;
  body: string;
  budgetMin?: number | null;
  budgetMax?: number | null;
  moveInDate?: string | null;
  preferredMemberType: ToLetPreferredType;
  type: FeedPostType;
}): Promise<void> {
  const isTips = params.type === 'tips';
  await updateDoc(doc(db, 'feedPosts', params.postId), {
    area: params.area.trim().slice(0, FEED_CONSTRAINTS.AREA_MAX),
    title: params.title.trim().slice(0, FEED_CONSTRAINTS.TITLE_MAX),
    body: params.body.trim().slice(0, FEED_CONSTRAINTS.BODY_MAX),
    budgetMin:
      !isTips && typeof params.budgetMin === 'number' && params.budgetMin >= 0
        ? Math.round(params.budgetMin)
        : null,
    budgetMax:
      !isTips && typeof params.budgetMax === 'number' && params.budgetMax >= 0
        ? Math.round(params.budgetMax)
        : null,
    moveInDate: !isTips && params.moveInDate ? params.moveInDate.trim() : null,
    preferredMemberType: params.preferredMemberType,
    updatedAt: serverTimestamp(),
  });
}

export async function setFeedPostStatus(
  postId: string,
  status: 'active' | 'closed'
): Promise<void> {
  await updateDoc(doc(db, 'feedPosts', postId), {
    status,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteFeedPost(postId: string): Promise<void> {
  await deleteDoc(doc(db, 'feedPosts', postId));
}

// --- Threaded Comments ---

export function subscribeFeedComments(
  targetType: FeedTargetType,
  targetId: string,
  onData: (comments: FeedComment[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'feedComments'),
    where('targetType', '==', targetType),
    where('targetId', '==', targetId),
    limit(FEED_CONSTRAINTS.COMMENTS_LIMIT)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        normalizeFeedComment(d.id, d.data() as Record<string, unknown>)
      );
      onData(list);
    },
    (err) => {
      console.error('subscribeFeedComments error:', err);
      onError?.(err);
    }
  );
}

export async function createFeedComment(params: {
  targetType: FeedTargetType;
  targetId: string;
  postOwnerUid: string;
  parentId?: string | null;
  authorUid: string;
  authorName: string;
  authorRole: FeedAuthorRole;
  authorMessName?: string | null;
  text: string;
}): Promise<string> {
  const cleanText = params.text.trim().slice(0, FEED_CONSTRAINTS.COMMENT_MAX);
  const ref = await addDoc(collection(db, 'feedComments'), {
    targetType: params.targetType,
    targetId: params.targetId,
    postOwnerUid: params.postOwnerUid,
    parentId: params.parentId || null,
    authorUid: params.authorUid,
    authorName: params.authorName.trim().slice(0, 100) || 'ব্যবহারকারী',
    authorRole: params.authorRole,
    authorMessName: params.authorMessName
      ? params.authorMessName.trim().slice(0, 100)
      : null,
    text: cleanText,
    deleted: false,
    hidden: false,
    hiddenReason: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  void flagContentByKeywordsIfMatched({
    text: cleanText,
    targetType: 'comment',
    targetId: ref.id,
    postId: params.targetId,
    messId: 'feed',
    messName: params.authorMessName || 'মন্তব্য',
    postArea: 'বাংলাদেশ',
    authorUid: params.authorUid,
    authorName: params.authorName.trim() || 'ব্যবহারকারী',
  });
  return ref.id;
}

export async function editFeedComment(commentId: string, text: string): Promise<void> {
  await updateDoc(doc(db, 'feedComments', commentId), {
    text: text.trim().slice(0, FEED_CONSTRAINTS.COMMENT_MAX),
    updatedAt: serverTimestamp(),
  });
}

export async function softDeleteFeedComment(commentId: string): Promise<void> {
  await updateDoc(doc(db, 'feedComments', commentId), {
    deleted: true,
    text: '',
    updatedAt: serverTimestamp(),
  });
}

export async function fetchCommentCountsByKey(): Promise<Record<string, number>> {
  try {
    const snap = await getDocs(
      query(collection(db, 'feedComments'), limit(500))
    );
    const counts: Record<string, number> = {};
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      if (data.deleted === true || data.hidden === true) continue;
      const tType: FeedTargetType = data.targetType === 'tolet' ? 'tolet' : 'post';
      const tId = typeof data.targetId === 'string' ? data.targetId : '';
      if (!tId) continue;
      const key = makeFeedItemKey(tType, tId);
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  } catch {
    return {};
  }
}

// --- Interests (আগ্রহী) ---

export function subscribeFeedInterests(
  onData: (data: { countsByKey: Record<string, number>; myKeys: Set<string> }) => void,
  uid?: string | null
): Unsubscribe {
  const q = query(collection(db, 'feedInterests'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const countsByKey: Record<string, number> = {};
      const myKeys = new Set<string>();
      for (const d of snap.docs) {
        const data = d.data() as Record<string, unknown>;
        const tType: FeedTargetType = data.targetType === 'tolet' ? 'tolet' : 'post';
        const tId = typeof data.targetId === 'string' ? data.targetId : '';
        if (!tId) continue;
        const key = makeFeedItemKey(tType, tId);
        countsByKey[key] = (countsByKey[key] ?? 0) + 1;
        if (uid && data.userId === uid) {
          myKeys.add(key);
        }
      }
      onData({ countsByKey, myKeys });
    },
    () => {
      onData({ countsByKey: {}, myKeys: new Set() });
    }
  );
}

export async function toggleFeedInterest(params: {
  uid: string;
  targetType: FeedTargetType;
  targetId: string;
  currentlyInterested: boolean;
}): Promise<void> {
  const id = makeFeedInterestId(params.uid, params.targetType, params.targetId);
  const ref = doc(db, 'feedInterests', id);
  if (params.currentlyInterested) {
    await deleteDoc(ref);
  } else {
    await setDoc(ref, {
      userId: params.uid,
      targetType: params.targetType,
      targetId: params.targetId,
      createdAt: serverTimestamp(),
    });
  }
}

// --- Saved / Bookmarked Posts ---

export function subscribeMySavedPosts(
  uid: string,
  onData: (savedKeys: Set<string>) => void
): Unsubscribe {
  const q = query(collection(db, 'users', uid, 'savedPosts'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const keys = new Set<string>();
      for (const d of snap.docs) {
        keys.add(d.id);
      }
      onData(keys);
    },
    () => {
      onData(new Set());
    }
  );
}

export async function toggleSavedFeedPost(params: {
  uid: string;
  targetType: FeedTargetType;
  targetId: string;
  currentlySaved: boolean;
}): Promise<void> {
  const key = makeFeedItemKey(params.targetType, params.targetId);
  const ref = doc(db, 'users', params.uid, 'savedPosts', key);
  if (params.currentlySaved) {
    await deleteDoc(ref);
  } else {
    await setDoc(ref, {
      targetType: params.targetType,
      targetId: params.targetId,
      savedAt: serverTimestamp(),
    });
  }
}

// --- Seat Alerts ---

export async function fetchMySeatAlerts(uid: string): Promise<SeatAlertPref[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'seatAlerts'), limit(20))
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        area: typeof data.area === 'string' ? data.area : '',
        type:
          data.type === 'seat' || data.type === 'room' ? data.type : 'all',
        maxRent: typeof data.maxRent === 'number' ? data.maxRent : null,
        active: data.active !== false,
        createdAtMs: tsToMs(data.createdAt),
      };
    });
  } catch {
    return [];
  }
}

export async function createSeatAlert(params: {
  uid: string;
  area: string;
  type: 'all' | 'seat' | 'room';
  maxRent: number | null;
}): Promise<string> {
  const ref = await addDoc(collection(db, 'users', params.uid, 'seatAlerts'), {
    area: params.area.trim().slice(0, FEED_CONSTRAINTS.AREA_MAX),
    type: params.type,
    maxRent:
      typeof params.maxRent === 'number' && params.maxRent > 0
        ? Math.round(params.maxRent)
        : null,
    active: true,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function deleteSeatAlert(uid: string, alertId: string): Promise<void> {
  await deleteDoc(doc(db, 'users', uid, 'seatAlerts', alertId));
}

// --- Feed Report (reuses toLetReports collection) ---

export async function submitFeedReport(params: {
  targetType: 'post' | 'looking' | 'tips' | 'comment';
  targetId: string;
  postId: string;
  messId?: string | null;
  messName?: string | null;
  postArea?: string | null;
  reason: string;
  reporterUid: string;
  reporterName: string;
}): Promise<void> {
  await addDoc(collection(db, 'toLetReports'), {
    targetType: params.targetType,
    targetId: params.targetId,
    postId: params.postId,
    messId: params.messId || 'feed',
    messName: (params.messName || 'ফিড').trim().slice(0, 100),
    postArea: (params.postArea || 'বাংলাদেশ').trim().slice(0, 80),
    reason: params.reason.trim().slice(0, FEED_CONSTRAINTS.REASON_MAX),
    reporterUid: params.reporterUid,
    reporterName: params.reporterName.trim().slice(0, 100) || 'ব্যবহারকারী',
    status: 'open',
    reviewedByEmail: null,
    reviewedAt: null,
    createdAt: serverTimestamp(),
  });
}
