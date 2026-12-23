import {
  collection,
  doc,
  getDoc,
  getDocs,
  getDocsFromServer,
  increment,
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
import { trackPostEvent } from './feedAnalyticsService';
import { adminDb, db, handleFirestoreError, OperationType } from './firebase';
import { checkIsBlockedFromMess } from './joinProService';
import { notifyToLetEvent } from './notificationService';
import {
  TOLET_DAILY_ENQUIRY_MAX,
  TOLET_EXPIRY_DAYS,
  TOLET_FACILITY_IDS,
  isToLetPostExpired,
  type ToLetEnquiry,
  type ToLetEnquiryMessage,
  type ToLetEnquiryPostType,
  type ToLetEnquiryStatus,
  type ToLetEnquiryTargetType,
  type ToLetFacility,
  type ToLetFormInput,
  type ToLetJoinOfferStatus,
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
    statusRaw === 'accepted' || statusRaw === 'declined' || statusRaw === 'withdrawn'
      ? statusRaw
      : 'pending';
  const targetType: ToLetEnquiryTargetType =
    raw.targetType === 'looking' ? 'looking' : 'tolet';
  const postTypeRaw = String(raw.postType ?? (targetType === 'looking' ? 'looking' : 'seat'));
  const postType: ToLetEnquiryPostType =
    postTypeRaw === 'room' || postTypeRaw === 'looking' ? postTypeRaw : 'seat';
  const joinOfferRaw = String(raw.joinOfferStatus ?? 'none');
  const joinOfferStatus: ToLetJoinOfferStatus =
    joinOfferRaw === 'offered' || joinOfferRaw === 'requested' || joinOfferRaw === 'joined'
      ? joinOfferRaw
      : 'none';
  const enquirerUid = String(raw.enquirerUid ?? '');
  const postOwnerUid = String(raw.postOwnerUid ?? '');
  const seekerUid =
    typeof raw.seekerUid === 'string' && raw.seekerUid
      ? raw.seekerUid
      : targetType === 'looking'
        ? postOwnerUid
        : enquirerUid;
  const managerUid =
    typeof raw.managerUid === 'string' && raw.managerUid
      ? raw.managerUid
      : targetType === 'looking'
        ? enquirerUid
        : postOwnerUid;

  // Backward compatibility: legacy accepted threads without explicit contactShared flag stay false until shared
  const contactShared = raw.contactShared === true;
  const unreadByManager =
    typeof raw.unreadByManager === 'number' && Number.isFinite(raw.unreadByManager)
      ? Math.max(0, Math.round(raw.unreadByManager))
      : 0;
  const unreadBySeeker =
    typeof raw.unreadBySeeker === 'number' && Number.isFinite(raw.unreadBySeeker)
      ? Math.max(0, Math.round(raw.unreadBySeeker))
      : 0;

  return {
    id,
    targetType,
    postId: String(raw.postId ?? ''),
    postTitle: typeof raw.postTitle === 'string' ? raw.postTitle : null,
    messId: String(raw.messId ?? ''),
    messName: String(raw.messName ?? ''),
    postArea: String(raw.postArea ?? ''),
    postType,
    postOwnerUid,
    enquirerUid,
    seekerUid,
    managerUid,
    enquirerName: String(raw.enquirerName ?? ''),
    enquirerPhone: null, // Strictly hidden per Prompt 37 privacy rule
    message: String(raw.message ?? ''),
    status,
    contactShared,
    contactSharedAt: (raw.contactSharedAt as Timestamp | null | undefined) ?? null,
    contactSharedAtMs: tsToMs(raw.contactSharedAt),
    revealedAddress:
      contactShared && typeof raw.revealedAddress === 'string' ? raw.revealedAddress : null,
    revealedPhone:
      contactShared && typeof raw.revealedPhone === 'string' ? raw.revealedPhone : null,
    decisionReason: typeof raw.decisionReason === 'string' ? raw.decisionReason : null,
    joinOfferStatus,
    joinOfferInviteCode:
      typeof raw.joinOfferInviteCode === 'string' ? raw.joinOfferInviteCode : null,
    blockedByManager: raw.blockedByManager === true,
    unreadByManager,
    unreadBySeeker,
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
    targetTypeRaw === 'comment' ||
    targetTypeRaw === 'user' ||
    targetTypeRaw === 'mess'
      ? targetTypeRaw
      : 'post';
  const matchedKeywords = Array.isArray(raw.matchedKeywords)
    ? raw.matchedKeywords
        .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
        .slice(0, 10)
    : [];
  const resolvedMs = tsToMs(raw.resolvedAt) || tsToMs(raw.reviewedAt);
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
    autoFlagged: raw.autoFlagged === true,
    matchedKeywords,
    resolutionAction:
      typeof raw.resolutionAction === 'string' ? raw.resolutionAction : null,
    resolutionNote:
      typeof raw.resolutionNote === 'string' ? raw.resolutionNote : null,
    resolvedAtMs: resolvedMs || 0,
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

function buildPublicToLetList(
  docs: ReadonlyArray<{ id: string; data: () => Record<string, unknown> }>
): ToLetPost[] {
  const nowMs = Date.now();
  const list = docs
    .map((d) => mapToLetPost(d.id, d.data()))
    .filter((p) => p.seatsRemaining >= 1 && !isToLetPostExpired(p, nowMs));
  list.sort(
    (a, b) =>
      (b.publishedAtMs || b.updatedAtMs) - (a.publishedAtMs || a.updatedAtMs)
  );
  return list;
}

export function subscribePublishedToLetPosts(
  onData: (posts: ToLetPost[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'toLetPosts'),
    where('status', '==', 'published'),
    limit(150)
  );

  let disposed = false;
  let serverConfirmed = false;
  let hasEmittedData = false;
  let lastError: unknown = null;

  const emitList = (list: ToLetPost[], fromServer: boolean) => {
    if (disposed) return;
    if (fromServer) {
      serverConfirmed = true;
      lastError = null;
    }
    hasEmittedData = true;
    onData(list);
  };

  // Authoritative server read first so multi-tab cache timing never returns stale empty lists on reload
  getDocsFromServer(q)
    .then((snap) => {
      if (disposed) return;
      emitList(
        buildPublicToLetList(snap.docs as ReadonlyArray<{ id: string; data: () => Record<string, unknown> }>),
        true
      );
    })
    .catch((err) => {
      if (disposed) return;
      lastError = err;
      // Only fall back to default getDocs if server fetch failed (e.g. offline)
      getDocs(q)
        .then((snap) => {
          if (disposed || serverConfirmed) return;
          const list = buildPublicToLetList(
            snap.docs as ReadonlyArray<{ id: string; data: () => Record<string, unknown> }>
          );
          if (list.length > 0) {
            emitList(list, false);
          } else if (onError) {
            onError(err);
          }
        })
        .catch(() => {
          if (!disposed && !serverConfirmed && !hasEmittedData && onError) {
            onError(err);
          }
        });
    });

  const unsub = onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      if (disposed) return;
      const fromCache = snap.metadata.fromCache;
      const list = buildPublicToLetList(
        snap.docs as ReadonlyArray<{ id: string; data: () => Record<string, unknown> }>
      );

      // Ignore empty cache-only snapshots before server confirms zero — prevents cards flashing/vanishing on reload
      if (fromCache && list.length === 0 && !serverConfirmed) {
        return;
      }

      // Do not overwrite confirmed server results with an empty cache snapshot
      if (fromCache && serverConfirmed && list.length === 0) {
        return;
      }

      emitList(list, !fromCache);
    },
    (err) => {
      console.error('Public toLetPosts listener error:', err);
      if (disposed) return;
      lastError = err;
      // Never wipe already-loaded listings on a transient listener error
      if (!serverConfirmed && !hasEmittedData && onError) {
        onError(lastError);
      }
    }
  );

  return () => {
    disposed = true;
    unsub();
  };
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

    let shouldUpdatePriv = params.hasExistingPrivate;
    try {
      const privSnap = await getDoc(privRef);
      shouldUpdatePriv = privSnap.exists();
    } catch {
      // Fallback to caller hint when private doc is absent for legacy/draft posts
    }

    if (shouldUpdatePriv) {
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
    const postRef = doc(db, 'toLetPosts', postId);
    const batch = writeBatch(db);
    batch.delete(postRef);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
    throw error;
  }
  try {
    const privRef = doc(db, 'toLetPrivate', postId);
    const privSnap = await getDoc(privRef);
    if (privSnap.exists()) {
      const cleanupBatch = writeBatch(db);
      cleanupBatch.delete(privRef);
      await cleanupBatch.commit();
    }
  } catch {
    // Non-blocking: private contact doc may already be absent for older drafts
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
  message: string;
}): Promise<string> {
  const { post, enquirerUid } = params;
  if (enquirerUid === post.ownerUid) {
    throw new Error('নিজের পোস্টে জিজ্ঞাসা পাঠানো যাবে না।');
  }

  const isBlocked = await checkIsBlockedFromMess(post.messId, enquirerUid);
  if (isBlocked) {
    throw new Error('এই মেসটি আপনাকে ব্লক করেছে। নতুন জিজ্ঞাসা পাঠানো যাবে না।');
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
  const cleanMessage = params.message.trim().slice(0, 500);
  if (!cleanMessage) {
    throw new Error('আপনার বার্তা লিখুন।');
  }

  const path = `toLetEnquiries/${enquiryRef.id}`;
  try {
    const batch = writeBatch(db);
    batch.set(enquiryRef, {
      targetType: 'tolet',
      postId: post.id,
      postTitle: null,
      messId: post.messId,
      messName: post.messName.slice(0, 100),
      postArea: post.area.slice(0, 80),
      postType: post.type,
      postOwnerUid: post.ownerUid,
      enquirerUid,
      seekerUid: enquirerUid,
      managerUid: post.ownerUid,
      enquirerName: params.enquirerName.trim().slice(0, 100) || 'ব্যবহারকারী',
      enquirerPhone: null,
      message: cleanMessage,
      status: 'pending',
      contactShared: false,
      contactSharedAt: null,
      revealedAddress: null,
      revealedPhone: null,
      decisionReason: null,
      joinOfferStatus: 'none',
      joinOfferInviteCode: null,
      blockedByManager: false,
      unreadByManager: 1,
      unreadBySeeker: 0,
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

    void trackPostEvent({
      messId: post.messId,
      postId: post.id,
      event: 'enquiries',
      actorUid: enquirerUid,
    });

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

export async function submitLookingPostEnquiry(params: {
  postId: string;
  postTitle: string;
  postArea: string;
  seekerUid: string;
  seekerName: string;
  messId: string;
  messName: string;
  managerUid: string;
  managerName: string;
  message: string;
}): Promise<string> {
  if (!params.messId || !params.managerUid) {
    throw new Error('যোগাযোগ করতে আপনার একটি সক্রিয় মেসের ম্যানেজার হতে হবে।');
  }
  if (params.managerUid === params.seekerUid) {
    throw new Error('নিজের পোস্টে জিজ্ঞাসা পাঠানো যাবে না।');
  }
  const cleanMessage = params.message.trim().slice(0, 500);
  if (!cleanMessage) {
    throw new Error('আপনার বার্তা লিখুন।');
  }

  // Return existing thread if manager already contacted this looking post
  try {
    const existingSnap = await getDocs(
      query(
        collection(db, 'toLetEnquiries'),
        where('enquirerUid', '==', params.managerUid),
        limit(50)
      )
    );
    const match = existingSnap.docs.find((d) => {
      const r = d.data() as Record<string, unknown>;
      return r.postId === params.postId && r.targetType === 'looking' && r.status !== 'withdrawn';
    });
    if (match) {
      return match.id;
    }
  } catch {
    // Proceed to create
  }

  const enquiryRef = doc(collection(db, 'toLetEnquiries'));
  const path = `toLetEnquiries/${enquiryRef.id}`;
  try {
    await setDoc(enquiryRef, {
      targetType: 'looking',
      postId: params.postId,
      postTitle: params.postTitle.trim().slice(0, 120) || 'সিট খুঁজছি',
      messId: params.messId,
      messName: params.messName.trim().slice(0, 100) || 'মেস',
      postArea: params.postArea.trim().slice(0, 80) || 'এলাকা',
      postType: 'looking',
      postOwnerUid: params.seekerUid,
      enquirerUid: params.managerUid,
      seekerUid: params.seekerUid,
      managerUid: params.managerUid,
      enquirerName: params.seekerName.trim().slice(0, 100) || 'সদস্য',
      enquirerPhone: null,
      message: cleanMessage,
      status: 'accepted',
      contactShared: false,
      contactSharedAt: null,
      revealedAddress: null,
      revealedPhone: null,
      decisionReason: null,
      joinOfferStatus: 'none',
      joinOfferInviteCode: null,
      blockedByManager: false,
      unreadByManager: 0,
      unreadBySeeker: 1,
      decidedBy: params.managerUid,
      decidedAt: serverTimestamp(),
      lastMessageText: cleanMessage.slice(0, 200),
      lastMessageAt: serverTimestamp(),
      lastMessageSenderUid: params.managerUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await notifyToLetEvent({
      recipientUid: params.seekerUid,
      actorUid: params.managerUid,
      messId: params.messId,
      titleKey: 'tolet_enquiry_new',
      body: `${params.messName} (${params.managerName}) আপনার সিট খোঁজার পোস্টে যোগাযোগ করেছেন।`,
      entryId: enquiryRef.id,
      route: `/app/feed`,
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

/**
 * Subscribes to ALL 1:1 enquiry threads where viewer is either enquirer or post owner (covers both tolet and looking).
 */
export function subscribeAllUserEnquiries(
  uid: string,
  enabled: boolean,
  onData: (enquiries: ToLetEnquiry[]) => void
): Unsubscribe {
  if (!enabled || !uid) {
    onData([]);
    return () => {};
  }
  let asEnquirer: ToLetEnquiry[] = [];
  let asOwner: ToLetEnquiry[] = [];

  const emitMerged = () => {
    const map = new Map<string, ToLetEnquiry>();
    for (const item of asEnquirer) map.set(item.id, item);
    for (const item of asOwner) map.set(item.id, item);
    const merged = Array.from(map.values()).sort(
      (a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs)
    );
    onData(merged);
  };

  const unsub1 = onSnapshot(
    query(collection(db, 'toLetEnquiries'), where('enquirerUid', '==', uid), limit(100)),
    (snap) => {
      asEnquirer = snap.docs.map((d) =>
        mapToLetEnquiry(d.id, d.data() as Record<string, unknown>)
      );
      emitMerged();
    },
    (err) => {
      console.warn('Enquiries as enquirer listener error:', err);
    }
  );
  const unsub2 = onSnapshot(
    query(collection(db, 'toLetEnquiries'), where('postOwnerUid', '==', uid), limit(100)),
    (snap) => {
      asOwner = snap.docs.map((d) =>
        mapToLetEnquiry(d.id, d.data() as Record<string, unknown>)
      );
      emitMerged();
    },
    (err) => {
      console.warn('Enquiries as postOwner listener error:', err);
    }
  );

  return () => {
    unsub1();
    unsub2();
  };
}

/**
 * Accepts enquiry and unlocks 1:1 chat ONLY — does NOT auto-reveal address or phone.
 */
export async function acceptToLetEnquiry(params: {
  enquiry: ToLetEnquiry;
  managerUid: string;
}): Promise<void> {
  const path = `toLetEnquiries/${params.enquiry.id}`;
  try {
    await updateDoc(doc(db, 'toLetEnquiries', params.enquiry.id), {
      status: 'accepted',
      contactShared: false,
      revealedAddress: null,
      revealedPhone: null,
      decidedBy: params.managerUid,
      decidedAt: serverTimestamp(),
      unreadBySeeker: increment(1),
      updatedAt: serverTimestamp(),
    });
    await notifyToLetEvent({
      recipientUid: params.enquiry.seekerUid || params.enquiry.enquirerUid,
      actorUid: params.managerUid,
      messId: params.enquiry.messId,
      titleKey: 'tolet_enquiry_accepted',
      body: `${params.enquiry.messName} (${params.enquiry.postArea}) আপনার জিজ্ঞাসা গ্রহণ করেছে। এখন ১:১ চ্যাটে কথা বলতে পারবেন।`,
      entryId: params.enquiry.id,
      route: `/find-seat/${params.enquiry.postId}?enquiries=1`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

/**
 * Explicitly shares mess address and phone ONLY when manager taps "ঠিকানা/নম্বর শেয়ার করুন" inside thread.
 */
export async function shareToLetEnquiryContact(params: {
  enquiry: ToLetEnquiry;
  managerUid: string;
  manualAddress?: string;
  manualPhone?: string;
}): Promise<{ address: string; phone: string }> {
  const path = `toLetEnquiries/${params.enquiry.id}`;
  let address = (params.manualAddress ?? '').trim();
  let phone = (params.manualPhone ?? '').trim();

  if ((!address || !phone) && params.enquiry.targetType !== 'looking') {
    const priv = await fetchToLetPrivateDetails(params.enquiry.postId);
    if (priv) {
      if (!address) address = priv.exactAddress.trim();
      if (!phone) phone = priv.phone.trim();
    }
  }

  if (address.length < 3 || phone.length < 6) {
    throw new Error('শেয়ার করার জন্য সঠিক ঠিকানা (কমপক্ষে ৩ অক্ষর) ও ফোন নম্বর (কমপক্ষে ৬ অক্ষর) দিন।');
  }

  try {
    await updateDoc(doc(db, 'toLetEnquiries', params.enquiry.id), {
      contactShared: true,
      contactSharedAt: serverTimestamp(),
      revealedAddress: address.slice(0, 300),
      revealedPhone: phone.slice(0, 30),
      unreadBySeeker: increment(1),
      updatedAt: serverTimestamp(),
    });
    await notifyToLetEvent({
      recipientUid: params.enquiry.seekerUid || params.enquiry.enquirerUid,
      actorUid: params.managerUid,
      messId: params.enquiry.messId,
      titleKey: 'tolet_contact_shared',
      body: `${params.enquiry.messName} (${params.enquiry.postArea}) আপনার সাথে ঠিকানা ও ফোন নম্বর শেয়ার করেছে।`,
      entryId: params.enquiry.id,
      route:
        params.enquiry.targetType === 'looking'
          ? `/app/feed`
          : `/find-seat/${params.enquiry.postId}?enquiries=1`,
    });
    return { address: address.slice(0, 300), phone: phone.slice(0, 30) };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

/**
 * Manager offers join permission from thread using the mess's active invite code (Prompt 33/35 rules).
 */
export async function offerJoinFromEnquiry(params: {
  enquiry: ToLetEnquiry;
  managerUid: string;
  inviteCode?: string | null;
}): Promise<string> {
  let code = (params.inviteCode ?? '').trim().toUpperCase();
  if (!code) {
    const messSnap = await getDoc(doc(db, 'messes', params.enquiry.messId));
    if (messSnap.exists()) {
      code = String(messSnap.data().inviteCode ?? '').trim().toUpperCase();
    }
  }
  if (!code) {
    throw new Error('মেসের ইনভাইট কোড পাওয়া যায়নি। সেটিংস থেকে কোড তৈরি করুন।');
  }
  const path = `toLetEnquiries/${params.enquiry.id}`;
  try {
    await updateDoc(doc(db, 'toLetEnquiries', params.enquiry.id), {
      joinOfferStatus: 'offered',
      joinOfferInviteCode: code.slice(0, 20),
      unreadBySeeker: increment(1),
      updatedAt: serverTimestamp(),
    });
    await notifyToLetEvent({
      recipientUid: params.enquiry.seekerUid || params.enquiry.enquirerUid,
      actorUid: params.managerUid,
      messId: params.enquiry.messId,
      titleKey: 'tolet_join_offered',
      body: `${params.enquiry.messName} আপনাকে মেসে যোগদানের আমন্ত্রণ কোড পাঠিয়েছে।`,
      entryId: params.enquiry.id,
      route: `/app/feed`,
    });
    return code;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

export async function markEnquiryJoinRequested(enquiryId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'toLetEnquiries', enquiryId), {
      joinOfferStatus: 'requested',
      unreadByManager: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking sync after join request created
  }
}

export async function declineToLetEnquiry(params: {
  enquiry: ToLetEnquiry;
  managerUid: string;
  reason?: string;
}): Promise<void> {
  const cleanReason = (params.reason ?? '').trim().slice(0, 300);
  if (cleanReason.length < 3) {
    throw new Error('বন্ধ বা প্রত্যাখ্যানের কারণ কমপক্ষে ৩ অক্ষরে লিখুন।');
  }
  const path = `toLetEnquiries/${params.enquiry.id}`;
  try {
    await updateDoc(doc(db, 'toLetEnquiries', params.enquiry.id), {
      status: 'declined',
      decisionReason: cleanReason,
      contactShared: false,
      revealedAddress: null,
      revealedPhone: null,
      decidedBy: params.managerUid,
      decidedAt: serverTimestamp(),
      unreadBySeeker: increment(1),
      updatedAt: serverTimestamp(),
    });
    await notifyToLetEvent({
      recipientUid: params.enquiry.seekerUid || params.enquiry.enquirerUid,
      actorUid: params.managerUid,
      messId: params.enquiry.messId,
      titleKey: 'tolet_enquiry_declined',
      body: `${params.enquiry.messName} (${params.enquiry.postArea}) জিজ্ঞাসাটি বন্ধ করেছে। কারণ: ${cleanReason}`,
      entryId: params.enquiry.id,
      route: params.enquiry.targetType === 'looking' ? `/app/feed` : `/find-seat`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

export async function blockUserFromEnquiry(params: {
  enquiry: ToLetEnquiry;
  managerUid: string;
  managerName: string;
  reason: string;
}): Promise<void> {
  const cleanReason = params.reason.trim().slice(0, 200);
  if (cleanReason.length < 3) {
    throw new Error('ব্লক করার কারণ কমপক্ষে ৩ অক্ষরে লিখুন।');
  }
  const seekerUid = params.enquiry.seekerUid || params.enquiry.enquirerUid;
  const seekerName = params.enquiry.enquirerName || 'ব্যবহারকারী';
  const batch = writeBatch(db);
  batch.set(doc(db, 'messes', params.enquiry.messId, 'blockedJoinUsers', seekerUid), {
    userId: seekerUid,
    userName: seekerName.slice(0, 100),
    reason: cleanReason,
    blockedBy: params.managerUid,
    blockedByName: params.managerName.trim().slice(0, 100) || 'ম্যানেজার',
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, 'toLetEnquiries', params.enquiry.id), {
    status: 'declined',
    blockedByManager: true,
    decisionReason: cleanReason,
    contactShared: false,
    revealedAddress: null,
    revealedPhone: null,
    decidedBy: params.managerUid,
    decidedAt: serverTimestamp(),
    unreadBySeeker: increment(1),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
    await notifyToLetEvent({
      recipientUid: seekerUid,
      actorUid: params.managerUid,
      messId: params.enquiry.messId,
      titleKey: 'tolet_enquiry_declined',
      body: `${params.enquiry.messName} আপনাকে এই মেসে যোগাযোগ থেকে ব্লক করেছে। কারণ: ${cleanReason}`,
      entryId: params.enquiry.id,
      route: `/app/feed`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `toLetEnquiries/${params.enquiry.id}`);
    throw error;
  }
}

export async function withdrawToLetEnquiry(params: {
  enquiry: ToLetEnquiry;
  seekerUid: string;
}): Promise<void> {
  const path = `toLetEnquiries/${params.enquiry.id}`;
  try {
    await updateDoc(doc(db, 'toLetEnquiries', params.enquiry.id), {
      status: 'withdrawn',
      contactShared: false,
      revealedAddress: null,
      revealedPhone: null,
      unreadByManager: increment(1),
      updatedAt: serverTimestamp(),
    });
    await notifyToLetEvent({
      recipientUid: params.enquiry.managerUid || params.enquiry.postOwnerUid,
      actorUid: params.seekerUid,
      messId: params.enquiry.messId,
      titleKey: 'tolet_enquiry_withdrawn',
      body: `${params.enquiry.enquirerName || 'একজন প্রার্থী'} (${params.enquiry.postArea}) জিজ্ঞাসাটি প্রত্যাহার করেছেন।`,
      entryId: params.enquiry.id,
      route: `/app/to-let?mess=${params.enquiry.messId}&tab=enquiries`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

export async function markToLetEnquiryRead(params: {
  enquiryId: string;
  isManagerViewer: boolean;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'toLetEnquiries', params.enquiryId), {
      [params.isManagerViewer ? 'unreadByManager' : 'unreadBySeeker']: 0,
    });
  } catch {
    // Non-blocking badge clear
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
      [params.isManagerSender ? 'unreadBySeeker' : 'unreadByManager']: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    const recipientUid = params.isManagerSender
      ? params.enquiry.seekerUid || params.enquiry.enquirerUid
      : params.enquiry.managerUid || params.enquiry.postOwnerUid;

    if (recipientUid && recipientUid !== params.senderUid) {
      await notifyToLetEvent({
        recipientUid,
        actorUid: params.senderUid,
        messId: params.enquiry.messId,
        titleKey: 'tolet_enquiry_reply',
        body: `${params.senderName.trim() || params.enquiry.messName}: "${cleanText.slice(0, 90)}"`,
        entryId: params.enquiry.id,
        route: params.isManagerSender
          ? params.enquiry.targetType === 'looking'
            ? `/app/feed`
            : `/find-seat/${params.enquiry.postId}?enquiries=1`
          : `/app/to-let?mess=${params.enquiry.messId}&tab=enquiries&enquiry=${params.enquiry.id}`,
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
    const snap = await getDocs(query(collection(adminDb, 'toLetPosts'), limit(200)));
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
    const snap = await getDocs(query(collection(adminDb, 'toLetReports'), limit(200)));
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
    await updateDoc(doc(adminDb, 'toLetPosts', params.post.id), {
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
    await updateDoc(doc(adminDb, 'toLetPosts', params.post.id), {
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
    await updateDoc(doc(adminDb, 'toLetPosts', params.post.id), {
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
    await updateDoc(doc(adminDb, 'toLetReports', params.reportId), {
      status: params.status,
      reviewedByEmail: emailLower,
      reviewedAt: serverTimestamp(),
    });
    await appendPlatformAudit({
      actorEmail: emailLower,
      action: params.status === 'reviewed' ? 'report_review' : 'report_dismiss',
      targetType: 'feed',
      targetId: params.reportId,
      details: params.status,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}
