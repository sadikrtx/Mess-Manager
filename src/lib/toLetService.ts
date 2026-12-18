import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { appendPlatformAudit } from './adminService';
import { getTodayDhakaYMD, isValidYMD } from './dateUtils';
import { db, handleFirestoreError, OperationType } from './firebase';
import { notifyToLetEvent } from './notificationService';
import {
  TOLET_DAILY_ENQUIRY_MAX,
  TOLET_EXPIRY_DAYS,
  TOLET_FACILITY_IDS,
  isToLetPostExpired,
  type ToLetEnquiry,
  type ToLetEnquiryMessage,
  type ToLetEnquiryStatus,
  type ToLetFacility,
  type ToLetFormInput,
  type ToLetPost,
  type ToLetPreferredType,
  type ToLetPrivateDetails,
  type ToLetReport,
  type ToLetReportStatus,
  type ToLetReportTargetType,
  type ToLetStatus,
  type ToLetType,
} from './toLetEngine';

function tsToMs(val: unknown): number {
  if (val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return 0;
}

function normalizeFacilities(raw: unknown): ToLetFacility[] {
  if (!Array.isArray(raw)) return [];
  const out: ToLetFacility[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && TOLET_FACILITY_IDS.has(item as ToLetFacility)) {
      if (!out.includes(item as ToLetFacility)) {
        out.push(item as ToLetFacility);
      }
    }
  }
  return out.slice(0, 8);
}

function normalizePhotos(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (p): p is string =>
        typeof p === 'string' &&
        p.length >= 8 &&
        p.length <= 140_000 &&
        (p.startsWith('https://') || p.startsWith('data:image/'))
    )
    .slice(0, 4);
}

function mapToLetPost(id: string, raw: Record<string, unknown>): ToLetPost {
  const type: ToLetType = raw.type === 'room' ? 'room' : 'seat';
  const prefRaw = String(raw.preferredMemberType ?? 'all');
  const preferredMemberType: ToLetPreferredType =
    prefRaw === 'working' || prefRaw === 'student' ? prefRaw : 'all';
  const statusRaw = String(raw.status ?? 'draft');
  const status: ToLetStatus =
    statusRaw === 'published' ||
    statusRaw === 'paused' ||
    statusRaw === 'closed' ||
    statusRaw === 'hidden' ||
    statusRaw === 'removed'
      ? statusRaw
      : 'draft';

  return {
    id,
    messId: String(raw.messId ?? ''),
    messName: String(raw.messName ?? ''),
    ownerUid: String(raw.ownerUid ?? ''),
    type,
    area: String(raw.area ?? ''),
    monthlyRent: typeof raw.monthlyRent === 'number' ? raw.monthlyRent : 0,
    advance: typeof raw.advance === 'number' ? raw.advance : 0,
    availableFrom: isValidYMD(raw.availableFrom as string)
      ? (raw.availableFrom as string)
      : getTodayDhakaYMD(),
    facilities: normalizeFacilities(raw.facilities),
    preferredMemberType,
    description: String(raw.description ?? ''),
    photos: normalizePhotos(raw.photos),
    seatsTotal: typeof raw.seatsTotal === 'number' ? raw.seatsTotal : 1,
    seatsRemaining: typeof raw.seatsRemaining === 'number' ? raw.seatsRemaining : 0,
    status,
    verified: raw.verified === true,
    verifiedByEmail:
      typeof raw.verifiedByEmail === 'string' ? raw.verifiedByEmail : null,
    verifiedAt: (raw.verifiedAt as Timestamp | null | undefined) ?? null,
    moderatedReason:
      typeof raw.moderatedReason === 'string' ? raw.moderatedReason : null,
    moderatedByEmail:
      typeof raw.moderatedByEmail === 'string' ? raw.moderatedByEmail : null,
    moderatedAt: (raw.moderatedAt as Timestamp | null | undefined) ?? null,
    sourceDraftId: typeof raw.sourceDraftId === 'string' ? raw.sourceDraftId : null,
    publishedAt: (raw.publishedAt as Timestamp | null | undefined) ?? null,
    publishedAtMs: tsToMs(raw.publishedAt),
    expiresAt: (raw.expiresAt as Timestamp | null | undefined) ?? null,
    expiresAtMs: tsToMs(raw.expiresAt),
    lastRenewedAt: (raw.lastRenewedAt as Timestamp | null | undefined) ?? null,
    createdAt: (raw.createdAt as Timestamp | null | undefined) ?? null,
    createdAtMs: tsToMs(raw.createdAt),
    updatedAt: (raw.updatedAt as Timestamp | null | undefined) ?? null,
    updatedAtMs: tsToMs(raw.updatedAt),
  };
}

function mapToLetEnquiry(id: string, raw: Record<string, unknown>): ToLetEnquiry {
  const statusRaw = String(raw.status ?? 'pending');
  const status: ToLetEnquiryStatus =
    statusRaw === 'accepted' || statusRaw === 'declined' ? statusRaw : 'pending';
  return {
    id,
    postId: String(raw.postId ?? ''),
    messId: String(raw.messId ?? ''),
    messName: String(raw.messName ?? ''),
    postArea: String(raw.postArea ?? ''),
    postType: raw.postType === 'room' ? 'room' : 'seat',
    postOwnerUid: String(raw.postOwnerUid ?? ''),
    enquirerUid: String(raw.enquirerUid ?? ''),
    enquirerName: String(raw.enquirerName ?? ''),
    enquirerPhone: typeof raw.enquirerPhone === 'string' ? raw.enquirerPhone : null,
    message: String(raw.message ?? ''),
    status,
    revealedAddress:
      typeof raw.revealedAddress === 'string' ? raw.revealedAddress : null,
    revealedPhone: typeof raw.revealedPhone === 'string' ? raw.revealedPhone : null,
    decidedBy: typeof raw.decidedBy === 'string' ? raw.decidedBy : null,
    decidedAt: (raw.decidedAt as Timestamp | null | undefined) ?? null,
    decidedAtMs: tsToMs(raw.decidedAt),
    lastMessageText:
      typeof raw.lastMessageText === 'string' ? raw.lastMessageText : null,
    lastMessageAt: (raw.lastMessageAt as Timestamp | null | undefined) ?? null,
    lastMessageAtMs: tsToMs(raw.lastMessageAt),
    lastMessageSenderUid:
      typeof raw.lastMessageSenderUid === 'string' ? raw.lastMessageSenderUid : null,
    createdAt: (raw.createdAt as Timestamp | null | undefined) ?? null,
    createdAtMs: tsToMs(raw.createdAt),
    updatedAt: (raw.updatedAt as Timestamp | null | undefined) ?? null,
    updatedAtMs: tsToMs(raw.updatedAt),
  };
}

function mapToLetMessage(
  id: string,
  raw: Record<string, unknown>
): ToLetEnquiryMessage {
  return {
    id,
    enquiryId: String(raw.enquiryId ?? ''),
    senderId: String(raw.senderId ?? ''),
    senderName: String(raw.senderName ?? ''),
    text: String(raw.text ?? ''),
    deleted: raw.deleted === true,
    editedAt: (raw.editedAt as Timestamp | null | undefined) ?? null,
    editedAtMs: tsToMs(raw.editedAt),
    deletedBy: typeof raw.deletedBy === 'string' ? raw.deletedBy : null,
    deletedAt: (raw.deletedAt as Timestamp | null | undefined) ?? null,
    deletedAtMs: tsToMs(raw.deletedAt),
    createdAt: (raw.createdAt as Timestamp | null | undefined) ?? null,
    createdAtMs: tsToMs(raw.createdAt),
  };
}

function mapToLetReport(id: string, raw: Record<string, unknown>): ToLetReport {
  const statusRaw = String(raw.status ?? 'open');
  const status: ToLetReportStatus =
    statusRaw === 'reviewed' || statusRaw === 'dismissed' ? statusRaw : 'open';
  const targetTypeRaw = String(raw.targetType ?? 'post');
  const targetType: ToLetReportTargetType =
    targetTypeRaw === 'enquiry' ||
    targetTypeRaw === 'looking' ||
    targetTypeRaw === 'tips' ||
    targetTypeRaw === 'comment'
      ? targetTypeRaw
      : 'post';
  return {
    id,
    targetType,
    targetId: String(raw.targetId ?? ''),
    postId: String(raw.postId ?? ''),
    messId: String(raw.messId ?? ''),
    messName: String(raw.messName ?? ''),
    postArea: String(raw.postArea ?? ''),
    reason: String(raw.reason ?? ''),
    reporterUid: String(raw.reporterUid ?? ''),
    reporterName: String(raw.reporterName ?? ''),
    status,
    reviewedByEmail:
      typeof raw.reviewedByEmail === 'string' ? raw.reviewedByEmail : null,
    reviewedAt: (raw.reviewedAt as Timestamp | null | undefined) ?? null,
    reviewedAtMs: tsToMs(raw.reviewedAt),
    createdAt: (raw.createdAt as Timestamp | null | undefined) ?? null,
    createdAtMs: tsToMs(raw.createdAt),
  };
}

function buildExpiryTimestamp(days: number = TOLET_EXPIRY_DAYS): Timestamp {
  return Timestamp.fromMillis(Date.now() + days * 24 * 60 * 60 * 1000);
}

// ============================================================================
// Public Browse Reads (NO login required)
// ============================================================================

export function subscribePublishedToLetPosts(
  onData: (posts: ToLetPost[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'toLetPosts'),
    where('status', '==', 'published'),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const nowMs = Date.now();
      const list = snap.docs
        .map((d) => mapToLetPost(d.id, d.data() as Record<string, unknown>))
        .filter((p) => p.seatsRemaining >= 1 && !isToLetPostExpired(p, nowMs));
      list.sort(
        (a, b) =>
          (b.publishedAtMs || b.updatedAtMs) - (a.publishedAtMs || a.updatedAtMs)
      );
      onData(list);
    },
    (err) => {
      console.error('Public toLetPosts listener error:', err);
      if (onError) onError(err);
      onData([]);
    }
  );
}

export async function fetchPublishedToLetPostById(
  postId: string
): Promise<ToLetPost | null> {
  const path = `toLetPosts/${postId}`;
  try {
    const snap = await getDoc(doc(db, 'toLetPosts', postId));
    if (!snap.exists()) return null;
    const post = mapToLetPost(snap.id, snap.data() as Record<string, unknown>);
    if (post.status !== 'published' || post.seatsRemaining < 1 || isToLetPostExpired(post)) {
      return null;
    }
    return post;
  } catch (error) {
    // Public user might hit permission denied if post is paused/draft/removed
    console.warn(`Could not read public post ${path}:`, error);
    return null;
  }
}

// ============================================================================
// Manager CRUD & Auto-Pause / Renew
// ============================================================================

export function subscribeMessToLetPosts(
  messId: string,
  enabled: boolean,
  onData: (posts: ToLetPost[]) => void
): Unsubscribe {
  if (!enabled || !messId) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'toLetPosts'),
    where('messId', '==', messId),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapToLetPost(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs));
      onData(list);
    },
    (err) => {
      console.error('Mess toLetPosts listener error:', err);
      onData([]);
    }
  );
}

export async function fetchToLetPrivateDetails(
  postId: string
): Promise<ToLetPrivateDetails | null> {
  const path = `toLetPrivate/${postId}`;
  try {
    const snap = await getDoc(doc(db, 'toLetPrivate', postId));
    if (!snap.exists()) return null;
    const raw = snap.data() as Record<string, unknown>;
    return {
      postId: snap.id,
      messId: String(raw.messId ?? ''),
      ownerUid: String(raw.ownerUid ?? ''),
      exactAddress: String(raw.exactAddress ?? ''),
      phone: String(raw.phone ?? ''),
      createdAt: (raw.createdAt as Timestamp | null | undefined) ?? null,
      updatedAt: (raw.updatedAt as Timestamp | null | undefined) ?? null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
    return null;
  }
}

export async function createToLetPost(params: {
  messId: string;
  messName: string;
  ownerUid: string;
  form: ToLetFormInput;
  publishNow: boolean;
}): Promise<string> {
  const postRef = doc(collection(db, 'toLetPosts'));
  const privRef = doc(db, 'toLetPrivate', postRef.id);
  const path = `toLetPosts/${postRef.id}`;
  const status: ToLetStatus = params.publishNow ? 'published' : 'draft';
  const seatsTotal = Math.max(1, Math.min(20, Math.round(params.form.seatsTotal)));
  const seatsRemaining = params.publishNow
    ? Math.max(1, Math.min(seatsTotal, Math.round(params.form.seatsRemaining || seatsTotal)))
    : Math.max(0, Math.min(seatsTotal, Math.round(params.form.seatsRemaining)));

  try {
    const batch = writeBatch(db);
    batch.set(postRef, {
      messId: params.messId,
      messName: params.messName.trim().slice(0, 100) || 'মেস',
      ownerUid: params.ownerUid,
      type: params.form.type,
      area: params.form.area.trim().slice(0, 80),
      monthlyRent: Math.round(params.form.monthlyRent),
      advance: Math.max(0, Math.round(params.form.advance)),
      availableFrom: params.form.availableFrom,
      facilities: normalizeFacilities(params.form.facilities),
      preferredMemberType: params.form.preferredMemberType,
      description: params.form.description.trim().slice(0, 1000),
      photos: normalizePhotos(params.form.photos),
      seatsTotal,
      seatsRemaining,
      status,
      verified: false,
      verifiedByEmail: null,
      verifiedAt: null,
      moderatedReason: null,
      moderatedByEmail: null,
      moderatedAt: null,
      sourceDraftId: params.form.sourceDraftId ?? null,
      publishedAt: params.publishNow ? serverTimestamp() : null,
      expiresAt: params.publishNow ? buildExpiryTimestamp() : null,
      lastRenewedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(privRef, {
      messId: params.messId,
      ownerUid: params.ownerUid,
      exactAddress: params.form.exactAddress.trim().slice(0, 300),
      phone: params.form.phone.trim().slice(0, 30),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    if (params.form.sourceDraftId && params.publishNow) {
      try {
        await updateDoc(
          doc(db, 'messes', params.messId, 'toLetDrafts', params.form.sourceDraftId),
          {
            status: 'published',
            publishedPostId: postRef.id,
            updatedAt: serverTimestamp(),
          }
        );
      } catch {
        // Non-blocking: draft status badge sync
      }
    }

    return postRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
    throw error;
  }
}

export async function updateToLetPost(params: {
  postId: string;
  messId: string;
  messName: string;
  ownerUid: string;
  form: ToLetFormInput;
  nextStatus: 'draft' | 'published' | 'paused' | 'closed';
  hasExistingPrivate: boolean;
}): Promise<void> {
  const postRef = doc(db, 'toLetPosts', params.postId);
  const privRef = doc(db, 'toLetPrivate', params.postId);
  const path = `toLetPosts/${params.postId}`;
  const seatsTotal = Math.max(1, Math.min(20, Math.round(params.form.seatsTotal)));
  let seatsRemaining = Math.max(0, Math.min(seatsTotal, Math.round(params.form.seatsRemaining)));
  if (params.nextStatus === 'published' && seatsRemaining < 1) {
    seatsRemaining = 1;
  }

  try {
    const batch = writeBatch(db);
    const updatePayload: Record<string, unknown> = {
      messName: params.messName.trim().slice(0, 100) || 'মেস',
      type: params.form.type,
      area: params.form.area.trim().slice(0, 80),
      monthlyRent: Math.round(params.form.monthlyRent),
      advance: Math.max(0, Math.round(params.form.advance)),
      availableFrom: params.form.availableFrom,
      facilities: normalizeFacilities(params.form.facilities),
      preferredMemberType: params.form.preferredMemberType,
      description: params.form.description.trim().slice(0, 1000),
      photos: normalizePhotos(params.form.photos),
      seatsTotal,
      seatsRemaining,
      status: params.nextStatus,
      sourceDraftId: params.form.sourceDraftId ?? null,
      updatedAt: serverTimestamp(),
    };
    if (params.nextStatus === 'published') {
      updatePayload.publishedAt = serverTimestamp();
      updatePayload.expiresAt = buildExpiryTimestamp();
    }
    batch.update(postRef, updatePayload);

    if (params.hasExistingPrivate) {
      batch.update(privRef, {
        exactAddress: params.form.exactAddress.trim().slice(0, 300),
        phone: params.form.phone.trim().slice(0, 30),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(privRef, {
        messId: params.messId,
        ownerUid: params.ownerUid,
        exactAddress: params.form.exactAddress.trim().slice(0, 300),
        phone: params.form.phone.trim().slice(0, 30),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

export async function setToLetPostStatus(params: {
  postId: string;
  status: 'published' | 'paused' | 'closed';
  seatsRemaining?: number;
}): Promise<void> {
  const path = `toLetPosts/${params.postId}`;
  try {
    const payload: Record<string, unknown> = {
      status: params.status,
      updatedAt: serverTimestamp(),
    };
    if (typeof params.seatsRemaining === 'number') {
      payload.seatsRemaining = Math.max(0, Math.round(params.seatsRemaining));
    }
    if (params.status === 'published') {
      payload.publishedAt = serverTimestamp();
      payload.expiresAt = buildExpiryTimestamp();
      payload.lastRenewedAt = serverTimestamp();
    }
    await updateDoc(doc(db, 'toLetPosts', params.postId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

export async function renewToLetPost(postId: string): Promise<void> {
  const path = `toLetPosts/${postId}`;
  try {
    await updateDoc(doc(db, 'toLetPosts', postId), {
      status: 'published',
      publishedAt: serverTimestamp(),
      expiresAt: buildExpiryTimestamp(),
      lastRenewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

export async function deleteToLetPost(postId: string): Promise<void> {
  const path = `toLetPosts/${postId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'toLetPosts', postId));
    batch.delete(doc(db, 'toLetPrivate', postId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
    throw error;
  }
}

/**
 * Auto-pauses any published posts past 30 days and notifies the manager with 1-tap renew link.
 */
export async function pauseExpiredToLetPosts(params: {
  posts: ReadonlyArray<ToLetPost>;
  actorUid: string;
}): Promise<number> {
  const nowMs = Date.now();
  const expired = params.posts.filter((p) => isToLetPostExpired(p, nowMs));
  if (expired.length === 0) return 0;

  let pausedCount = 0;
  for (const post of expired) {
    try {
      await updateDoc(doc(db, 'toLetPosts', post.id), {
        status: 'paused',
        updatedAt: serverTimestamp(),
      });
      pausedCount += 1;
      await notifyToLetEvent({
        recipientUid: params.actorUid,
        actorUid: params.actorUid,
        messId: post.messId,
        titleKey: 'tolet_expired_paused',
        body: `${post.area} এলাকার ${post.type === 'room' ? 'রুম' : 'সিট'} পোস্টটির ৩০ দিনের মেয়াদ শেষ হওয়ায় স্থগিত করা হয়েছে। ১ ট্যাপে নবায়ন করুন।`,
        entryId: post.id,
        route: `/app/to-let?mess=${post.messId}`,
        allowSelf: true,
      });
    } catch (err) {
      console.warn('Auto-pause expired post skipped:', err);
    }
  }
  return pausedCount;
}

// ============================================================================
// Enquiries & Anti-Spam Atomic Submit
// ============================================================================

export async function fetchMyToLetDailyCount(uid: string): Promise<number> {
  const today = getTodayDhakaYMD();
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'toLetDailyLimits', today));
    if (!snap.exists()) return 0;
    const count = snap.data().count;
    return typeof count === 'number' && Number.isFinite(count) ? count : 0;
  } catch {
    return 0;
  }
}

export async function hasUserEnquiredPost(
  uid: string,
  postId: string
): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'toLetEnquiryGuards', postId));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function submitToLetEnquiry(params: {
  post: ToLetPost;
  enquirerUid: string;
  enquirerName: string;
  enquirerPhone?: string;
  message: string;
}): Promise<string> {
  const { post, enquirerUid } = params;
  if (enquirerUid === post.ownerUid) {
    throw new Error('নিজের পোস্টে জিজ্ঞাসা পাঠানো যাবে না।');
  }

  const already = await hasUserEnquiredPost(enquirerUid, post.id);
  if (already) {
    throw new Error('আপনি এই পোস্টে আগেই একটি জিজ্ঞাসা পাঠিয়েছেন।');
  }

  const today = getTodayDhakaYMD();
  const limitRef = doc(db, 'users', enquirerUid, 'toLetDailyLimits', today);
  const limitSnap = await getDoc(limitRef);
  const currentCount =
    limitSnap.exists() && typeof limitSnap.data().count === 'number'
      ? (limitSnap.data().count as number)
      : 0;
  if (currentCount >= TOLET_DAILY_ENQUIRY_MAX) {
    throw new Error(
      `আজকের সর্বোচ্চ ${TOLET_DAILY_ENQUIRY_MAX}টি জিজ্ঞাসার সীমা শেষ হয়েছে। আগামীকাল আবার চেষ্টা করুন।`
    );
  }

  const enquiryRef = doc(collection(db, 'toLetEnquiries'));
  const guardRef = doc(db, 'users', enquirerUid, 'toLetEnquiryGuards', post.id);
  const cleanPhone = params.enquirerPhone?.trim().slice(0, 30) || null;
  const cleanMessage = params.message.trim().slice(0, 500);
  if (!cleanMessage) {
    throw new Error('আপনার বার্তা লিখুন।');
  }

  const path = `toLetEnquiries/${enquiryRef.id}`;
  try {
    const batch = writeBatch(db);
    batch.set(enquiryRef, {
      postId: post.id,
      messId: post.messId,
      messName: post.messName.slice(0, 100),
      postArea: post.area.slice(0, 80),
      postType: post.type,
      postOwnerUid: post.ownerUid,
      enquirerUid,
      enquirerName: params.enquirerName.trim().slice(0, 100) || 'ব্যবহারকারী',
      enquirerPhone: cleanPhone,
      message: cleanMessage,
      status: 'pending',
      revealedAddress: null,
      revealedPhone: null,
      decidedBy: null,
      decidedAt: null,
      lastMessageText: null,
      lastMessageAt: null,
      lastMessageSenderUid: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(guardRef, {
      postId: post.id,
      enquiryId: enquiryRef.id,
      createdAt: serverTimestamp(),
    });
    if (limitSnap.exists()) {
      batch.update(limitRef, {
        ymd: today,
        count: currentCount + 1,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(limitRef, {
        ymd: today,
        count: 1,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    await notifyToLetEvent({
      recipientUid: post.ownerUid,
      actorUid: enquirerUid,
      messId: post.messId,
      titleKey: 'tolet_enquiry_new',
      body: `${params.enquirerName.trim() || 'একজন ব্যবহারকারী'} ${post.area} এলাকার ${post.type === 'room' ? 'রুম' : 'সিট'} সম্পর্কে জিজ্ঞাসা করেছেন।`,
      entryId: enquiryRef.id,
      route: `/app/to-let?mess=${post.messId}&tab=enquiries&enquiry=${enquiryRef.id}`,
    });

    return enquiryRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
    throw error;
  }
}

export function subscribeMessToLetEnquiries(
  messId: string,
  enabled: boolean,
  onData: (enquiries: ToLetEnquiry[]) => void
): Unsubscribe {
  if (!enabled || !messId) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'toLetEnquiries'),
    where('messId', '==', messId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapToLetEnquiry(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs));
      onData(list);
    },
    (err) => {
      console.error('Mess toLetEnquiries listener error:', err);
      onData([]);
    }
  );
}

export function subscribeMyToLetEnquiries(
  uid: string,
  enabled: boolean,
  onData: (enquiries: ToLetEnquiry[]) => void
): Unsubscribe {
  if (!enabled || !uid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'toLetEnquiries'),
    where('enquirerUid', '==', uid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapToLetEnquiry(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs));
      onData(list);
    },
    (err) => {
      console.error('My toLetEnquiries listener error:', err);
      onData([]);
    }
  );
}

export async function acceptToLetEnquiry(params: {
  enquiry: ToLetEnquiry;
  managerUid: string;
}): Promise<void> {
  const path = `toLetEnquiries/${params.enquiry.id}`;
  const priv = await fetchToLetPrivateDetails(params.enquiry.postId);
  if (!priv || !priv.exactAddress.trim() || !priv.phone.trim()) {
    throw new Error('পোস্টের ঠিকানা ও ফোন নম্বর পাওয়া যায়নি। আগে পোস্ট সম্পাদনা করুন।');
  }
  try {
    await updateDoc(doc(db, 'toLetEnquiries', params.enquiry.id), {
      status: 'accepted',
      revealedAddress: priv.exactAddress.trim().slice(0, 300),
      revealedPhone: priv.phone.trim().slice(0, 30),
      decidedBy: params.managerUid,
      decidedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await notifyToLetEvent({
      recipientUid: params.enquiry.enquirerUid,
      actorUid: params.managerUid,
      messId: params.enquiry.messId,
      titleKey: 'tolet_enquiry_accepted',
      body: `${params.enquiry.messName} (${params.enquiry.postArea}) আপনার জিজ্ঞাসা গ্রহণ করেছে। এখন ঠিকানা, ফোন ও ১:১ চ্যাট চালু হয়েছে।`,
      entryId: params.enquiry.id,
      route: `/find-seat/${params.enquiry.postId}?enquiries=1`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

export async function declineToLetEnquiry(params: {
  enquiry: ToLetEnquiry;
  managerUid: string;
}): Promise<void> {
  const path = `toLetEnquiries/${params.enquiry.id}`;
  try {
    await updateDoc(doc(db, 'toLetEnquiries', params.enquiry.id), {
      status: 'declined',
      revealedAddress: null,
      revealedPhone: null,
      decidedBy: params.managerUid,
      decidedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await notifyToLetEvent({
      recipientUid: params.enquiry.enquirerUid,
      actorUid: params.managerUid,
      messId: params.enquiry.messId,
      titleKey: 'tolet_enquiry_declined',
      body: `${params.enquiry.postArea} এলাকার সিট/রুম পোস্টে আপনার জিজ্ঞাসাটি গ্রহণ করা হয়নি।`,
      entryId: params.enquiry.id,
      route: `/find-seat`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

// ============================================================================
// Post-Accept 1:1 Chat Messages
// ============================================================================

export function subscribeToLetEnquiryMessages(
  enquiryId: string,
  enabled: boolean,
  onData: (messages: ToLetEnquiryMessage[]) => void
): Unsubscribe {
  if (!enabled || !enquiryId) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'toLetEnquiries', enquiryId, 'messages'),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapToLetMessage(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0) || a.id.localeCompare(b.id));
      onData(list);
    },
    (err) => {
      console.error('To-Let chat messages error:', err);
      onData([]);
    }
  );
}

export async function sendToLetEnquiryMessage(params: {
  enquiry: ToLetEnquiry;
  senderUid: string;
  senderName: string;
  text: string;
  isManagerSender: boolean;
}): Promise<void> {
  const cleanText = params.text.trim().slice(0, 2000);
  if (!cleanText) return;
  const msgRef = doc(collection(db, 'toLetEnquiries', params.enquiry.id, 'messages'));
  const enqRef = doc(db, 'toLetEnquiries', params.enquiry.id);
  const path = `toLetEnquiries/${params.enquiry.id}/messages/${msgRef.id}`;

  try {
    const batch = writeBatch(db);
    batch.set(msgRef, {
      enquiryId: params.enquiry.id,
      senderId: params.senderUid,
      senderName: params.senderName.trim().slice(0, 100) || 'ব্যবহারকারী',
      text: cleanText,
      deleted: false,
      editedAt: null,
      deletedBy: null,
      deletedAt: null,
      createdAt: serverTimestamp(),
    });
    batch.update(enqRef, {
      lastMessageText: cleanText.slice(0, 200),
      lastMessageAt: serverTimestamp(),
      lastMessageSenderUid: params.senderUid,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    if (params.isManagerSender) {
      await notifyToLetEvent({
        recipientUid: params.enquiry.enquirerUid,
        actorUid: params.senderUid,
        messId: params.enquiry.messId,
        titleKey: 'tolet_enquiry_reply',
        body: `${params.enquiry.messName}: "${cleanText.slice(0, 90)}"`,
        entryId: params.enquiry.id,
        route: `/find-seat/${params.enquiry.postId}?enquiries=1`,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
    throw error;
  }
}

export async function editToLetEnquiryMessage(params: {
  enquiryId: string;
  messageId: string;
  text: string;
}): Promise<void> {
  const cleanText = params.text.trim().slice(0, 2000);
  if (!cleanText) return;
  const path = `toLetEnquiries/${params.enquiryId}/messages/${params.messageId}`;
  try {
    await updateDoc(doc(db, 'toLetEnquiries', params.enquiryId, 'messages', params.messageId), {
      text: cleanText,
      editedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

export async function deleteToLetEnquiryMessage(params: {
  enquiryId: string;
  messageId: string;
  actorUid: string;
}): Promise<void> {
  const path = `toLetEnquiries/${params.enquiryId}/messages/${params.messageId}`;
  try {
    await updateDoc(doc(db, 'toLetEnquiries', params.enquiryId, 'messages', params.messageId), {
      deleted: true,
      deletedBy: params.actorUid,
      deletedAt: serverTimestamp(),
      text: '',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

// ============================================================================
// Reporting & Super Admin Moderation (ZERO PII accessed)
// ============================================================================

export async function submitToLetReport(params: {
  targetType: ToLetReportTargetType;
  targetId: string;
  postId: string;
  messId: string;
  messName: string;
  postArea: string;
  reason: string;
  reporterUid: string;
  reporterName: string;
}): Promise<void> {
  const cleanReason = params.reason.trim().slice(0, 400);
  if (cleanReason.length < 3) {
    throw new Error('রিপোর্টের কারণ কমপক্ষে ৩ অক্ষরে লিখুন।');
  }
  const ref = doc(collection(db, 'toLetReports'));
  const path = `toLetReports/${ref.id}`;
  try {
    await setDoc(ref, {
      targetType: params.targetType,
      targetId: params.targetId,
      postId: params.postId,
      messId: params.messId,
      messName: params.messName.slice(0, 100),
      postArea: params.postArea.slice(0, 80),
      reason: cleanReason,
      reporterUid: params.reporterUid,
      reporterName: params.reporterName.trim().slice(0, 100) || 'ব্যবহারকারী',
      status: 'open',
      reviewedByEmail: null,
      reviewedAt: null,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
    throw error;
  }
}

export async function fetchAllToLetPostsForAdmin(): Promise<ToLetPost[]> {
  try {
    const snap = await getDocs(query(collection(db, 'toLetPosts'), limit(200)));
    return snap.docs
      .map((d) => mapToLetPost(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'toLetPosts');
    return [];
  }
}

export async function fetchToLetReportsForAdmin(): Promise<ToLetReport[]> {
  try {
    const snap = await getDocs(query(collection(db, 'toLetReports'), limit(200)));
    return snap.docs
      .map((d) => mapToLetReport(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'toLetReports');
    return [];
  }
}

export async function adminToggleToLetVerified(params: {
  post: ToLetPost;
  verified: boolean;
  adminEmail: string;
}): Promise<void> {
  const emailLower = params.adminEmail.trim().toLowerCase();
  const path = `toLetPosts/${params.post.id}`;
  try {
    await updateDoc(doc(db, 'toLetPosts', params.post.id), {
      verified: params.verified,
      verifiedByEmail: emailLower,
      verifiedAt: params.verified ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });
    await appendPlatformAudit({
      actorEmail: emailLower,
      action: params.verified ? 'tolet_verify' : 'tolet_unverify',
      targetType: 'tolet',
      targetId: params.post.id,
      details: `${params.post.messName} (${params.post.area})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

export async function adminSetToLetHidden(params: {
  post: ToLetPost;
  hidden: boolean;
  reason: string;
  adminEmail: string;
  adminUid: string;
}): Promise<void> {
  const emailLower = params.adminEmail.trim().toLowerCase();
  const cleanReason = params.reason.trim().slice(0, 300);
  if (params.hidden && cleanReason.length < 3) {
    throw new Error('লুকানোর কারণ কমপক্ষে ৩ অক্ষরে লিখুন।');
  }
  const nextStatus: ToLetStatus = params.hidden ? 'hidden' : 'published';
  const path = `toLetPosts/${params.post.id}`;
  try {
    await updateDoc(doc(db, 'toLetPosts', params.post.id), {
      status: nextStatus,
      moderatedReason: params.hidden ? cleanReason : null,
      moderatedByEmail: emailLower,
      moderatedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await appendPlatformAudit({
      actorEmail: emailLower,
      action: params.hidden ? 'tolet_hide' : 'tolet_unhide',
      targetType: 'tolet',
      targetId: params.post.id,
      reason: params.hidden ? cleanReason : null,
      details: `${params.post.messName} (${params.post.area})`,
    });
    if (params.hidden && params.post.ownerUid !== params.adminUid) {
      await notifyToLetEvent({
        recipientUid: params.post.ownerUid,
        actorUid: params.adminUid,
        messId: params.post.messId,
        titleKey: 'tolet_post_hidden_admin',
        body: `${params.post.area} এলাকার পোস্টটি অ্যাডমিন লুকিয়েছেন। কারণ: ${cleanReason}`,
        entryId: params.post.id,
        route: `/app/to-let?mess=${params.post.messId}`,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

export async function adminRemoveToLetPost(params: {
  post: ToLetPost;
  reason: string;
  adminEmail: string;
  adminUid: string;
}): Promise<void> {
  const emailLower = params.adminEmail.trim().toLowerCase();
  const cleanReason = params.reason.trim().slice(0, 300);
  if (cleanReason.length < 3) {
    throw new Error('সরানোর কারণ কমপক্ষে ৩ অক্ষরে লিখুন।');
  }
  const path = `toLetPosts/${params.post.id}`;
  try {
    await updateDoc(doc(db, 'toLetPosts', params.post.id), {
      status: 'removed',
      moderatedReason: cleanReason,
      moderatedByEmail: emailLower,
      moderatedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await appendPlatformAudit({
      actorEmail: emailLower,
      action: 'tolet_remove',
      targetType: 'tolet',
      targetId: params.post.id,
      reason: cleanReason,
      details: `${params.post.messName} (${params.post.area})`,
    });
    if (params.post.ownerUid !== params.adminUid) {
      await notifyToLetEvent({
        recipientUid: params.post.ownerUid,
        actorUid: params.adminUid,
        messId: params.post.messId,
        titleKey: 'tolet_post_removed_admin',
        body: `${params.post.area} এলাকার পোস্টটি সরানো হয়েছে। কারণ: ${cleanReason}`,
        entryId: params.post.id,
        route: `/app/to-let?mess=${params.post.messId}`,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

export async function adminUpdateReportStatus(params: {
  reportId: string;
  status: 'reviewed' | 'dismissed';
  adminEmail: string;
}): Promise<void> {
  const emailLower = params.adminEmail.trim().toLowerCase();
  const path = `toLetReports/${params.reportId}`;
  try {
    await updateDoc(doc(db, 'toLetReports', params.reportId), {
      status: params.status,
      reviewedByEmail: emailLower,
      reviewedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}
