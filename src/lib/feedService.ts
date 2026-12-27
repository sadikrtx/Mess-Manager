import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  COMMENT_LIKE_TARGET_PREFIX,
  FEED_CONSTRAINTS,
  FEED_REACTIONS,
  TOLET_SHARE_TARGET_PREFIX,
  makeCommentLikeTargetId,
  makeFeedInterestId,
  makeFeedItemKey,
  makeToLetShareTargetId,
  type FeedAuthorRole,
  type FeedComment,
  type FeedMessReportMeta,
  type FeedPost,
  type FeedPostAudience,
  type FeedPostStatus,
  type FeedPostType,
  type FeedReactionType,
  type FeedTargetType,
  type SeatAlertPref,
  type UnifiedFeedItem,
} from './feedEngine';
import type { ToLetPreferredType } from './toLetEngine';
import { fetchPublishedToLetPostById } from './toLetService';
import { flagContentByKeywordsIfMatched } from './moderationService';

const VALID_REACTIONS = new Set<string>(FEED_REACTIONS.map((r) => r.id));

function isSafePhotoUrl(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 140000) return false;
  return trimmed.startsWith('https://') || trimmed.startsWith('data:image/');
}

function isSafeAvatarUrl(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 500) return false;
  return trimmed.startsWith('https://');
}

function normalizeReaction(val: unknown): FeedReactionType {
  if (typeof val === 'string' && VALID_REACTIONS.has(val)) {
    return val as FeedReactionType;
  }
  return 'like';
}

function normalizeReportMeta(val: unknown): FeedMessReportMeta | null {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return null;
  const raw = val as Record<string, unknown>;
  const keys = Object.keys(raw);
  if (keys.length === 0) return null;

  // Shared post snapshot (strictly <= 8 keys)
  if (raw.kind === 'shared_post' && typeof raw.origId === 'string' && raw.origId.trim()) {
    const out: FeedMessReportMeta = {
      kind: 'shared_post',
      origType: raw.origType === 'tolet' ? 'tolet' : 'post',
      origId: raw.origId.trim().slice(0, 128),
      origAuthor:
        typeof raw.origAuthor === 'string' ? raw.origAuthor.trim().slice(0, 80) : '',
      origTitle:
        typeof raw.origTitle === 'string' ? raw.origTitle.trim().slice(0, 100) : '',
      origBody:
        typeof raw.origBody === 'string' ? raw.origBody.trim().slice(0, 260) : '',
      origArea:
        typeof raw.origArea === 'string' ? raw.origArea.trim().slice(0, 60) : '',
    };
    if (typeof raw.origPhoto === 'string' && isSafeAvatarUrl(raw.origPhoto)) {
      out.origPhoto = raw.origPhoto.trim();
    }
    return out;
  }

  // Non-report Super Admin studio posts (product_ad, offer, announcement, notice, poll, featured_mess, tips)
  const adminKinds = new Set([
    'product_ad',
    'offer',
    'announcement',
    'notice',
    'poll',
    'featured_mess',
    'tips',
  ]);
  if (typeof raw.kind === 'string' && adminKinds.has(raw.kind)) {
    const out: Record<string, unknown> = { kind: raw.kind };
    const allowedKeys = [
      'linkUrl',
      'btnLabel',
      'badge',
      'messId',
      'messName',
      'area',
      'perfLabel',
      'options',
      'pinned',
      'scheduleAt',
      'aud',
      'meta',
    ];
    for (const k of allowedKeys) {
      if (Object.keys(out).length >= 8) break;
      if (raw[k] !== undefined) out[k] = raw[k];
    }
    return out as FeedMessReportMeta;
  }

  // Official mess report (always <= 8 keys including optional packed meta JSON)
  const messName = typeof raw.messName === 'string' ? raw.messName.trim() : '';
  if (!messName) return null;
  const progressRaw = typeof raw.progressPct === 'number' ? raw.progressPct : 0;
  const progressPct = Math.max(0, Math.min(100, Math.round(progressRaw)));
  const out: FeedMessReportMeta = {
    messName: messName.slice(0, 100),
    progressPct,
    perfLabel:
      typeof raw.perfLabel === 'string' ? raw.perfLabel.trim().slice(0, 60) : 'ভালো',
    goodPoints:
      typeof raw.goodPoints === 'string' ? raw.goodPoints.trim().slice(0, 400) : '',
    badPoints:
      typeof raw.badPoints === 'string' ? raw.badPoints.trim().slice(0, 400) : '',
  };
  if (typeof raw.messNumber === 'string' && raw.messNumber.trim()) {
    out.messNumber = raw.messNumber.trim().slice(0, 40);
  }
  if (typeof raw.area === 'string' && raw.area.trim()) {
    out.area = raw.area.trim().slice(0, 80);
  }
  if (typeof raw.meta === 'string' && raw.meta.trim()) {
    out.meta = raw.meta.trim().slice(0, 380);
  }
  return out;
}

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return 0;
}

function normalizeFeedPost(id: string, data: Record<string, unknown>): FeedPost {
  const typeRaw = data.type;
  const type: FeedPostType =
    typeRaw === 'tips' ||
    typeRaw === 'general' ||
    typeRaw === 'mess_report' ||
    typeRaw === 'looking'
      ? typeRaw
      : 'looking';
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
  const audience: FeedPostAudience =
    data.audience === 'mess_only' ? 'mess_only' : 'public';
  const photos = Array.isArray(data.photos)
    ? data.photos.filter(isSafePhotoUrl).slice(0, 4)
    : [];
  const allowMessBadge = type === 'tips' || type === 'mess_report';

  return {
    id,
    type,
    authorUid: typeof data.authorUid === 'string' ? data.authorUid : '',
    authorName: typeof data.authorName === 'string' ? data.authorName : 'ব্যবহারকারী',
    authorPhotoURL: isSafeAvatarUrl(data.authorPhotoURL) ? data.authorPhotoURL : null,
    authorRole,
    // Strictly never expose mess badge on member looking/general posts even if malformed
    authorMessId:
      allowMessBadge && typeof data.authorMessId === 'string'
        ? data.authorMessId
        : null,
    authorMessName:
      allowMessBadge && typeof data.authorMessName === 'string'
        ? data.authorMessName
        : null,
    area: typeof data.area === 'string' ? data.area : '',
    title: typeof data.title === 'string' ? data.title : '',
    body: typeof data.body === 'string' ? data.body : '',
    photos,
    audience,
    budgetMin: typeof data.budgetMin === 'number' ? data.budgetMin : null,
    budgetMax: typeof data.budgetMax === 'number' ? data.budgetMax : null,
    moveInDate: typeof data.moveInDate === 'string' ? data.moveInDate : null,
    preferredMemberType,
    shareCount:
      typeof data.shareCount === 'number' && Number.isFinite(data.shareCount)
        ? Math.max(0, Math.round(data.shareCount))
        : 0,
    reportMeta: normalizeReportMeta(data.reportMeta),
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
  onError?: (err: unknown) => void,
  publicOnly = false
): Unsubscribe {
  const q = publicOnly
    ? query(
        collection(db, 'feedPosts'),
        where('audience', '==', 'public'),
        limit(FEED_CONSTRAINTS.FEED_LIMIT)
      )
    : query(
        collection(db, 'feedPosts'),
        orderBy('createdAt', 'desc'),
        limit(FEED_CONSTRAINTS.FEED_LIMIT)
      );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => normalizeFeedPost(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      onData(list);
    },
    (err) => {
      console.error('subscribeFeedPosts error:', err);
      onError?.(err);
    }
  );
}

/**
 * Creates a 'general' (any signed-in user), 'looking' (any signed-in user),
 * 'tips' (manager/admin), or 'mess_report' (super admin / platform manager) post.
 * PRIVACY: Never calls notificationService or notifies any mess manager when
 * an active member publishes a 'looking' or 'general' post.
 */
export async function createFeedPost(params: {
  type: FeedPostType;
  authorUid: string;
  authorName: string;
  authorPhotoURL?: string | null;
  authorRole: FeedAuthorRole;
  authorMessId?: string | null;
  authorMessName?: string | null;
  area: string;
  title: string;
  body: string;
  photos?: string[];
  audience?: FeedPostAudience;
  budgetMin?: number | null;
  budgetMax?: number | null;
  moveInDate?: string | null;
  preferredMemberType?: ToLetPreferredType;
  reportMeta?: FeedMessReportMeta | null;
}): Promise<string> {
  const isTipsOrReport = params.type === 'tips' || params.type === 'mess_report';
  const isLooking = params.type === 'looking';
  const cleanPhotos = (params.photos ?? []).filter(isSafePhotoUrl).slice(0, 4);
  const cleanAvatar = isSafeAvatarUrl(params.authorPhotoURL)
    ? params.authorPhotoURL
    : null;
  const cleanArea =
    params.area.trim().slice(0, FEED_CONSTRAINTS.AREA_MAX) || 'বাংলাদেশ';
  const cleanTitle =
    params.title.trim().slice(0, FEED_CONSTRAINTS.TITLE_MAX) ||
    params.body.trim().slice(0, 60) ||
    'পোস্ট';
  const cleanBody =
    params.body.trim().slice(0, FEED_CONSTRAINTS.BODY_MAX) || cleanTitle;

  const payload = {
    type: params.type,
    authorUid: params.authorUid,
    authorName: params.authorName.trim().slice(0, 100) || 'ব্যবহারকারী',
    authorPhotoURL: cleanAvatar,
    authorRole: isTipsOrReport
      ? params.authorRole
      : params.authorRole === 'admin'
      ? 'admin'
      : 'user',
    // Strictly null out mess identity on looking/general posts to guarantee privacy
    authorMessId: isTipsOrReport ? params.authorMessId ?? null : null,
    authorMessName: isTipsOrReport
      ? (params.authorMessName ?? '').trim().slice(0, 100) || null
      : null,
    area: cleanArea,
    title: cleanTitle,
    body: cleanBody,
    photos: cleanPhotos,
    audience: params.audience === 'mess_only' ? 'mess_only' : 'public',
    budgetMin:
      isLooking && typeof params.budgetMin === 'number' && params.budgetMin >= 0
        ? Math.round(params.budgetMin)
        : null,
    budgetMax:
      isLooking && typeof params.budgetMax === 'number' && params.budgetMax >= 0
        ? Math.round(params.budgetMax)
        : null,
    moveInDate: isLooking && params.moveInDate ? params.moveInDate.trim() : null,
    preferredMemberType: params.preferredMemberType ?? 'all',
    shareCount: 0,
    reportMeta: normalizeReportMeta(params.reportMeta),
    status: 'active',
    moderatedReason: null,
    moderatedByEmail: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const ref = await addDoc(collection(db, 'feedPosts'), payload);
  void flagContentByKeywordsIfMatched({
    text: `${payload.title} ${payload.body} ${payload.area}`,
    targetType:
      params.type === 'general' || params.type === 'mess_report'
        ? 'tips'
        : params.type,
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
  photos?: string[];
  audience?: FeedPostAudience;
  budgetMin?: number | null;
  budgetMax?: number | null;
  moveInDate?: string | null;
  preferredMemberType: ToLetPreferredType;
  reportMeta?: FeedMessReportMeta | null;
  type: FeedPostType;
}): Promise<void> {
  const isLooking = params.type === 'looking';
  const cleanPhotos = (params.photos ?? []).filter(isSafePhotoUrl).slice(0, 4);
  const cleanArea =
    params.area.trim().slice(0, FEED_CONSTRAINTS.AREA_MAX) || 'বাংলাদেশ';
  const cleanTitle =
    params.title.trim().slice(0, FEED_CONSTRAINTS.TITLE_MAX) ||
    params.body.trim().slice(0, 60) ||
    'পোস্ট';
  const cleanBody =
    params.body.trim().slice(0, FEED_CONSTRAINTS.BODY_MAX) || cleanTitle;

  await updateDoc(doc(db, 'feedPosts', params.postId), {
    area: cleanArea,
    title: cleanTitle,
    body: cleanBody,
    photos: cleanPhotos,
    audience: params.audience === 'mess_only' ? 'mess_only' : 'public',
    budgetMin:
      isLooking && typeof params.budgetMin === 'number' && params.budgetMin >= 0
        ? Math.round(params.budgetMin)
        : null,
    budgetMax:
      isLooking && typeof params.budgetMax === 'number' && params.budgetMax >= 0
        ? Math.round(params.budgetMax)
        : null,
    moveInDate: isLooking && params.moveInDate ? params.moveInDate.trim() : null,
    preferredMemberType: params.preferredMemberType,
    reportMeta: normalizeReportMeta(params.reportMeta),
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

export async function incrementFeedPostShareCount(postId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'feedPosts', postId), {
      shareCount: increment(1),
    });
  } catch (err) {
    console.warn('incrementFeedPostShareCount failed:', err);
  }
}

export function subscribePostShareCounts(
  onData: (countsByKey: Record<string, number>) => void
): Unsubscribe {
  const q = query(collection(db, 'postShareCounts'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const counts: Record<string, number> = {};
      for (const d of snap.docs) {
        const data = d.data() as Record<string, unknown>;
        const raw = data.count;
        if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
          counts[d.id] = Math.round(raw);
        }
      }
      onData(counts);
    },
    () => {
      // Keep last known counts on transient error
    }
  );
}

export function subscribeSinglePostShareCount(
  targetType: FeedTargetType,
  targetId: string,
  onData: (count: number) => void
): Unsubscribe {
  const itemKey = makeFeedItemKey(targetType, targetId);
  return onSnapshot(
    doc(db, 'postShareCounts', itemKey),
    (snap) => {
      if (!snap.exists()) {
        onData(0);
        return;
      }
      const raw = (snap.data() as Record<string, unknown>).count;
      onData(typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0);
    },
    () => {
      // ignore transient error
    }
  );
}

/**
 * Persists a +1 share count increment for BOTH logged-out guests and signed-in users
 * in the dedicated public `postShareCounts/{targetType}_{targetId}` collection.
 */
export async function incrementPostShareCount(
  targetType: FeedTargetType,
  targetId: string
): Promise<boolean> {
  const cleanId = targetId.trim().slice(0, 128);
  if (!cleanId) return false;
  const itemKey = makeFeedItemKey(targetType, cleanId);
  const ref = doc(db, 'postShareCounts', itemKey);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) {
        tx.set(ref, { count: 1, targetType, targetId: cleanId });
      } else {
        const prev = Number((snap.data() as Record<string, unknown>).count ?? 0);
        const safePrev = Number.isFinite(prev) && prev >= 0 ? Math.round(prev) : 0;
        tx.update(ref, { count: safePrev + 1 });
      }
    });
    return true;
  } catch (err) {
    console.warn('incrementPostShareCount failed:', err);
    return false;
  }
}

/**
 * Fetches a single public feed item by raw ID (checks feedPosts first, then published toLetPosts)
 * so direct navigation and reloads on `/post/:postId` always resolve cleanly.
 */
export async function fetchSingleFeedItemById(postId: string): Promise<UnifiedFeedItem | null> {
  const cleanId = postId.trim();
  if (!cleanId) return null;

  try {
    const postSnap = await getDoc(doc(db, 'feedPosts', cleanId));
    if (postSnap.exists()) {
      const p = normalizeFeedPost(postSnap.id, postSnap.data() as Record<string, unknown>);
      if (p.status !== 'removed' && p.status !== 'hidden') {
        return {
          kind: 'post',
          key: makeFeedItemKey('post', p.id),
          id: p.id,
          area: p.area,
          rentValue: p.budgetMax ?? p.budgetMin ?? 0,
          availableDate: p.moveInDate ?? '',
          createdAtMs: p.createdAtMs || p.updatedAtMs,
          preferredMemberType: p.preferredMemberType,
          post: p,
        };
      }
    }
  } catch {
    // Fall through to toLetPosts lookup (e.g. if feedPosts doc is mess_only for guests)
  }

  try {
    const t = await fetchPublishedToLetPostById(cleanId);
    if (t && t.status !== 'removed' && t.status !== 'hidden') {
      return {
        kind: 'tolet',
        key: makeFeedItemKey('tolet', t.id),
        id: t.id,
        area: t.area,
        rentValue: t.monthlyRent,
        availableDate: t.availableFrom,
        createdAtMs: t.publishedAtMs || t.createdAtMs || t.updatedAtMs,
        preferredMemberType: t.preferredMemberType,
        tolet: t,
      };
    }
  } catch {
    // not found
  }

  return null;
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

/**
 * Live listener for comment + reply counts across visible feed posts.
 * Counts strictly non-deleted, non-hidden comments & replies so card counts always match the modal header.
 */
export function subscribeCommentCountsByKey(
  onData: (countsByKey: Record<string, number>) => void
): Unsubscribe {
  const q = query(collection(db, 'feedComments'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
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
      onData(counts);
    },
    () => {
      // Keep last known counts on transient error
    }
  );
}

// --- Reactions / Interests / Comment Likes / ToLet Persisted Shares ---

export interface FeedInterestsSnapshot {
  countsByKey: Record<string, number>;
  myKeys: Set<string>;
  myReactionByKey: Record<string, FeedReactionType>;
  reactionCountsByKey: Record<string, Partial<Record<FeedReactionType, number>>>;
  commentLikeCountsById: Record<string, number>;
  myLikedCommentIds: Set<string>;
  toletShareCountsById: Record<string, number>;
}

export function subscribeFeedInterests(
  onData: (data: FeedInterestsSnapshot) => void,
  uid?: string | null
): Unsubscribe {
  const q = query(collection(db, 'feedInterests'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const countsByKey: Record<string, number> = {};
      const myKeys = new Set<string>();
      const myReactionByKey: Record<string, FeedReactionType> = {};
      const reactionCountsByKey: Record<
        string,
        Partial<Record<FeedReactionType, number>>
      > = {};
      const commentLikeCountsById: Record<string, number> = {};
      const myLikedCommentIds = new Set<string>();
      const toletShareCountsById: Record<string, number> = {};

      for (const d of snap.docs) {
        const data = d.data() as Record<string, unknown>;
        const tType: FeedTargetType = data.targetType === 'tolet' ? 'tolet' : 'post';
        const tId = typeof data.targetId === 'string' ? data.targetId : '';
        if (!tId) continue;

        // Namespaced comment & reply likes (do not pollute post reaction counts)
        if (tType === 'post' && tId.startsWith(COMMENT_LIKE_TARGET_PREFIX)) {
          const commentId = tId.slice(COMMENT_LIKE_TARGET_PREFIX.length);
          if (commentId) {
            commentLikeCountsById[commentId] = (commentLikeCountsById[commentId] ?? 0) + 1;
            if (uid && data.userId === uid) {
              myLikedCommentIds.add(commentId);
            }
          }
          continue;
        }

        // Namespaced persisted to-let share events (zero rules edits needed)
        if (tType === 'tolet' && tId.startsWith(TOLET_SHARE_TARGET_PREFIX)) {
          const rest = tId.slice(TOLET_SHARE_TARGET_PREFIX.length);
          const sepIdx = rest.lastIndexOf('_');
          const toletId = sepIdx > 0 ? rest.slice(0, sepIdx) : rest;
          if (toletId) {
            toletShareCountsById[toletId] = (toletShareCountsById[toletId] ?? 0) + 1;
          }
          continue;
        }

        const key = makeFeedItemKey(tType, tId);
        const rx = normalizeReaction(data.reaction);
        countsByKey[key] = (countsByKey[key] ?? 0) + 1;
        if (!reactionCountsByKey[key]) reactionCountsByKey[key] = {};
        reactionCountsByKey[key][rx] = (reactionCountsByKey[key][rx] ?? 0) + 1;
        if (uid && data.userId === uid) {
          myKeys.add(key);
          myReactionByKey[key] = rx;
        }
      }
      onData({
        countsByKey,
        myKeys,
        myReactionByKey,
        reactionCountsByKey,
        commentLikeCountsById,
        myLikedCommentIds,
        toletShareCountsById,
      });
    },
    () => {
      onData({
        countsByKey: {},
        myKeys: new Set(),
        myReactionByKey: {},
        reactionCountsByKey: {},
        commentLikeCountsById: {},
        myLikedCommentIds: new Set(),
        toletShareCountsById: {},
      });
    }
  );
}

export async function toggleCommentLike(params: {
  uid: string;
  commentId: string;
  currentlyLiked: boolean;
}): Promise<void> {
  const targetId = makeCommentLikeTargetId(params.commentId);
  const id = makeFeedInterestId(params.uid, 'post', targetId);
  const ref = doc(db, 'feedInterests', id);
  if (params.currentlyLiked) {
    await deleteDoc(ref);
  } else {
    await setDoc(ref, {
      userId: params.uid,
      targetType: 'post',
      targetId,
      reaction: 'like',
      createdAt: serverTimestamp(),
    });
  }
}

export async function recordToLetShareInterest(params: {
  uid: string;
  toletId: string;
}): Promise<void> {
  const targetId = makeToLetShareTargetId(params.toletId);
  const id = makeFeedInterestId(params.uid, 'tolet', targetId);
  await setDoc(doc(db, 'feedInterests', id), {
    userId: params.uid,
    targetType: 'tolet',
    targetId,
    reaction: 'like',
    createdAt: serverTimestamp(),
  });
}

export async function setFeedReaction(params: {
  uid: string;
  targetType: FeedTargetType;
  targetId: string;
  reaction: FeedReactionType;
  prevReaction?: FeedReactionType | null;
}): Promise<void> {
  const id = makeFeedInterestId(params.uid, params.targetType, params.targetId);
  const ref = doc(db, 'feedInterests', id);
  if (params.prevReaction === params.reaction) {
    await deleteDoc(ref);
  } else if (params.prevReaction) {
    await updateDoc(ref, { reaction: params.reaction });
  } else {
    await setDoc(ref, {
      userId: params.uid,
      targetType: params.targetType,
      targetId: params.targetId,
      reaction: params.reaction,
      createdAt: serverTimestamp(),
    });
  }
}

export async function toggleFeedInterest(params: {
  uid: string;
  targetType: FeedTargetType;
  targetId: string;
  currentlyInterested: boolean;
}): Promise<void> {
  await setFeedReaction({
    uid: params.uid,
    targetType: params.targetType,
    targetId: params.targetId,
    reaction: 'like',
    prevReaction: params.currentlyInterested ? 'like' : null,
  });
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
  targetType: 'post' | 'looking' | 'tips' | 'general' | 'mess_report' | 'comment';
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

// --- Local per-user Follow Mess & Block User preferences ---

function readUidList(storageKey: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : [];
  } catch {
    return [];
  }
}

function writeUidList(storageKey: string, items: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(Array.from(new Set(items))));
  } catch {
    // ignore storage quota errors
  }
}

export function getFollowedMessIds(uid: string | null | undefined): Set<string> {
  if (!uid) return new Set();
  return new Set(readUidList(`mf_followed_messes_${uid}`));
}

export function toggleFollowMess(uid: string, messId: string): Set<string> {
  const key = `mf_followed_messes_${uid}`;
  const set = new Set(readUidList(key));
  if (set.has(messId)) set.delete(messId);
  else set.add(messId);
  writeUidList(key, Array.from(set));
  return set;
}

export function getBlockedUserIds(uid: string | null | undefined): Set<string> {
  if (!uid) return new Set();
  return new Set(readUidList(`mf_blocked_users_${uid}`));
}

export function toggleBlockUser(uid: string, targetUid: string): Set<string> {
  const key = `mf_blocked_users_${uid}`;
  const set = new Set(readUidList(key));
  if (set.has(targetUid)) set.delete(targetUid);
  else set.add(targetUid);
  writeUidList(key, Array.from(set));
  return set;
}
