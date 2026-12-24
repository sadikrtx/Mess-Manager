import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { appendAuditLog } from './auditService';
import { getTodayDhakaYMD } from './dateUtils';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  computeNextJoinLimitState,
  evaluateJoinRequestEligibility,
  JOIN_BLOCK_REASON_MAX,
  JOIN_REJECT_REASON_MAX,
  JOIN_REQUEST_NOTE_MAX,
  JOIN_SEAT_LABEL_MAX,
  type BlockedJoinUserRecord,
  type JoinRequestRecord,
  type JoinRequestStatus,
} from './joinProEngine';
import { assertNoActiveMessForUser, queueNewPeriodInBatch } from './membershipPeriodService';
import type { InvitePreview, Mess } from './messService';

function tsToMs(val: unknown): number {
  if (val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return 0;
}

function sanitizePhotoURL(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (trimmed.length >= 8 && trimmed.length <= 2048 && /^https:\/\/.*/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function mapJoinRequest(id: string, data: Record<string, unknown>): JoinRequestRecord {
  const statusRaw = String(data.status ?? 'pending');
  const status: JoinRequestStatus =
    statusRaw === 'approved' || statusRaw === 'rejected' || statusRaw === 'cancelled'
      ? statusRaw
      : 'pending';
  return {
    id,
    messId: String(data.messId ?? ''),
    userId: String(data.userId ?? id),
    userName: String(data.userName ?? ''),
    userPhotoURL: typeof data.userPhotoURL === 'string' ? data.userPhotoURL : null,
    note: typeof data.note === 'string' ? data.note : '',
    status,
    inviteCode:
      typeof data.inviteCode === 'string' && data.inviteCode ? data.inviteCode : null,
    sourcePostId: typeof data.sourcePostId === 'string' && data.sourcePostId ? data.sourcePostId : null,
    sourceSeatLabel:
      typeof data.sourceSeatLabel === 'string' && data.sourceSeatLabel
        ? data.sourceSeatLabel
        : null,
    decidedBy: typeof data.decidedBy === 'string' ? data.decidedBy : null,
    decidedByName: typeof data.decidedByName === 'string' ? data.decidedByName : null,
    rejectReason: typeof data.rejectReason === 'string' ? data.rejectReason : null,
    createdAtMs: tsToMs(data.createdAt),
    updatedAtMs: tsToMs(data.updatedAt),
    decidedAtMs: tsToMs(data.decidedAt),
  };
}

function mapBlockedJoinUser(id: string, data: Record<string, unknown>): BlockedJoinUserRecord {
  return {
    userId: String(data.userId ?? id),
    userName: String(data.userName ?? ''),
    reason: typeof data.reason === 'string' ? data.reason : '',
    blockedBy: String(data.blockedBy ?? ''),
    blockedByName: String(data.blockedByName ?? ''),
    createdAtMs: tsToMs(data.createdAt),
  };
}

export async function updateMessJoinApprovalRequired(params: {
  messId: string;
  inviteCode: string;
  required: boolean;
}): Promise<boolean> {
  let inviteMatches = false;
  if (params.inviteCode) {
    try {
      const invSnap = await getDoc(doc(db, 'invites', params.inviteCode));
      inviteMatches = invSnap.exists() && invSnap.data()?.messId === params.messId;
    } catch {
      inviteMatches = false;
    }
  }
  const batch = writeBatch(db);
  batch.update(doc(db, 'messes', params.messId), {
    joinApprovalRequired: params.required,
  });
  if (params.inviteCode && inviteMatches) {
    batch.update(doc(db, 'invites', params.inviteCode), {
      approvalRequired: params.required,
    });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `messes/${params.messId}`);
  }
  return params.required;
}

export async function syncInvitePublicPreview(params: {
  inviteCode: string;
  managerName?: string | null;
  vacantSeats?: number | null;
  approvalRequired?: boolean;
}): Promise<void> {
  if (!params.inviteCode) return;
  const payload: Record<string, unknown> = {};
  if (params.managerName !== undefined) {
    const cleanMgr = (params.managerName ?? '').trim().slice(0, 100);
    payload.managerName = cleanMgr || null;
  }
  if (params.vacantSeats !== undefined) {
    payload.vacantSeats =
      typeof params.vacantSeats === 'number' && Number.isFinite(params.vacantSeats) && params.vacantSeats >= 0
        ? Math.min(1000, Math.round(params.vacantSeats))
        : null;
  }
  if (typeof params.approvalRequired === 'boolean') {
    payload.approvalRequired = params.approvalRequired;
  }
  if (Object.keys(payload).length === 0) return;

  try {
    await updateDoc(doc(db, 'invites', params.inviteCode), payload);
  } catch {
    // Non-blocking preview metadata refresh
  }
}

export async function fetchMyJoinRequestForMess(
  messId: string,
  uid: string
): Promise<JoinRequestRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'messes', messId, 'joinRequests', uid));
    if (!snap.exists()) return null;
    return mapJoinRequest(snap.id, snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}

export interface PendingJoinRequestSummary {
  messId: string;
  inviteCode: string;
  messName: string;
  area: string;
  sourceSeatLabel: string | null;
  createdAtMs: number;
}

/**
 * Lists the signed-in user's own pending join requests using users/{uid}/joinLimits
 * pointers (owner-only read) and enriches mess name/area from the public invite doc.
 */
export async function fetchMyPendingJoinRequests(
  uid: string
): Promise<PendingJoinRequestSummary[]> {
  if (!uid) return [];
  try {
    const limSnap = await getDocs(
      query(collection(db, 'users', uid, 'joinLimits'), limit(20))
    );
    if (limSnap.empty) return [];
    const results = await Promise.all(
      limSnap.docs.map(async (limDoc): Promise<PendingJoinRequestSummary | null> => {
        const messId = limDoc.id;
        try {
          const reqSnap = await getDoc(doc(db, 'messes', messId, 'joinRequests', uid));
          if (!reqSnap.exists()) return null;
          const req = mapJoinRequest(reqSnap.id, reqSnap.data() as Record<string, unknown>);
          if (req.status !== 'pending') return null;
          const inviteCode = (req.inviteCode ?? '').trim().toUpperCase();
          let messName = '';
          let area = '';
          if (/^[A-HJ-KM-NP-Z2-9]{6}$/.test(inviteCode)) {
            try {
              const invSnap = await getDoc(doc(db, 'invites', inviteCode));
              if (invSnap.exists()) {
                const invData = invSnap.data() as Record<string, unknown>;
                messName = typeof invData.messName === 'string' ? invData.messName.trim() : '';
                area = typeof invData.area === 'string' ? invData.area.trim() : '';
              }
            } catch {
              // ignore preview enrichment failure
            }
          }
          return {
            messId,
            inviteCode,
            messName,
            area,
            sourceSeatLabel: req.sourceSeatLabel,
            createdAtMs: req.updatedAtMs || req.createdAtMs,
          };
        } catch {
          return null;
        }
      })
    );
    return results
      .filter((item): item is PendingJoinRequestSummary => item !== null)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch {
    return [];
  }
}

export async function checkIsBlockedFromMess(
  messId: string,
  uid: string
): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'messes', messId, 'blockedJoinUsers', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function fetchMyJoinLimitForMess(
  uid: string,
  messId: string
): Promise<{ ymd: string | null; count: number; lastAtMs: number }> {
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'joinLimits', messId));
    if (!snap.exists()) {
      return { ymd: null, count: 0, lastAtMs: 0 };
    }
    const d = snap.data() as Record<string, unknown>;
    return {
      ymd: typeof d.ymd === 'string' ? d.ymd : null,
      count: typeof d.count === 'number' ? d.count : 0,
      lastAtMs: tsToMs(d.lastAt),
    };
  } catch {
    return { ymd: null, count: 0, lastAtMs: 0 };
  }
}

export async function submitMessJoinRequest(params: {
  invite: InvitePreview;
  uid: string;
  userName: string;
  userPhotoURL?: string | null;
  note?: string;
  sourcePostId?: string | null;
  sourceSeatLabel?: string | null;
  lang: 'bn' | 'en';
}): Promise<JoinRequestRecord> {
  const { invite, uid, lang } = params;
  const messId = invite.messId;
  const cleanInviteCode = (invite.code ?? '').trim().toUpperCase();
  if (!invite.active || !/^[A-HJ-KM-NP-Z2-9]{6}$/.test(cleanInviteCode)) {
    throw new Error(
      lang === 'en'
        ? 'A valid manager invite link or QR code is required to join.'
        : 'মেসে যোগ দিতে ম্যানেজারের সক্রিয় আমন্ত্রণ লিংক বা QR কোড প্রয়োজন।'
    );
  }

  // 1) Prompt 33/52: strictly block if user is already active in another mess (NO request created)
  await assertNoActiveMessForUser(uid, messId);

  // 2) Parallel check: blocked doc, existing request, daily/cooldown limit
  const [isBlocked, existingReq, limitState] = await Promise.all([
    checkIsBlockedFromMess(messId, uid),
    fetchMyJoinRequestForMess(messId, uid),
    fetchMyJoinLimitForMess(uid, messId),
  ]);

  const todayYmd = getTodayDhakaYMD();
  const effectiveDailyCount = limitState.ymd === todayYmd ? limitState.count : 0;

  const eligibility = evaluateJoinRequestEligibility({
    isBlocked,
    hasActiveOtherMess: false,
    existingStatus: existingReq?.status ?? null,
    dailyCount: effectiveDailyCount,
    lastRequestAtMs: limitState.lastAtMs,
    nowMs: Date.now(),
    lang,
  });

  if (!eligibility.allowed) {
    throw new Error(eligibility.message || (lang === 'en' ? 'Cannot send request.' : 'অনুরোধ পাঠানো যায়নি।'));
  }

  const cleanName = (params.userName.trim() || 'ব্যবহারকারী').slice(0, 100);
  const cleanPhotoURL = sanitizePhotoURL(params.userPhotoURL);
  const cleanNote = (params.note ?? '').trim().slice(0, JOIN_REQUEST_NOTE_MAX);
  const cleanPostId =
    params.sourcePostId && params.sourcePostId.trim() ? params.sourcePostId.trim().slice(0, 128) : null;
  const cleanSeatLabel =
    params.sourceSeatLabel && params.sourceSeatLabel.trim()
      ? params.sourceSeatLabel.trim().slice(0, JOIN_SEAT_LABEL_MAX)
      : null;

  const nextLimit = computeNextJoinLimitState({
    existingYmd: limitState.ymd,
    existingCount: limitState.count,
    todayYmd,
  });

  const batch = writeBatch(db);
  const reqRef = doc(db, 'messes', messId, 'joinRequests', uid);
  const payload: Record<string, unknown> = {
    messId,
    userId: uid,
    userName: cleanName,
    userPhotoURL: cleanPhotoURL,
    note: cleanNote,
    status: 'pending',
    inviteCode: cleanInviteCode,
    sourcePostId: cleanPostId,
    sourceSeatLabel: cleanSeatLabel,
    decidedBy: null,
    decidedByName: null,
    rejectReason: null,
    updatedAt: serverTimestamp(),
    decidedAt: null,
  };
  if (existingReq) {
    payload.createdAt = serverTimestamp();
    batch.update(reqRef, payload);
  } else {
    payload.createdAt = serverTimestamp();
    batch.set(reqRef, payload);
  }

  batch.set(doc(db, 'users', uid, 'joinLimits', messId), {
    messId,
    ymd: nextLimit.ymd,
    count: nextLimit.count,
    lastAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `messes/${messId}/joinRequests/${uid}`);
  }

  const nowMs = Date.now();
  return {
    id: uid,
    messId,
    userId: uid,
    userName: cleanName,
    userPhotoURL: cleanPhotoURL,
    note: cleanNote,
    status: 'pending',
    inviteCode: cleanInviteCode,
    sourcePostId: cleanPostId,
    sourceSeatLabel: cleanSeatLabel,
    decidedBy: null,
    decidedByName: null,
    rejectReason: null,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
    decidedAtMs: 0,
  };
}

export async function cancelMyJoinRequest(messId: string, uid: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'messes', messId, 'joinRequests', uid), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `messes/${messId}/joinRequests/${uid}`);
  }
}

export function subscribeMessJoinRequests(
  messId: string,
  enabled: boolean,
  onData: (items: JoinRequestRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!enabled || !messId) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, 'messes', messId, 'joinRequests'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapJoinRequest(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs));
      onData(items);
    },
    (err) => {
      console.warn('joinRequests listener error:', err);
      onError?.(err);
      onData([]);
    }
  );
}

export function subscribeBlockedJoinUsers(
  messId: string,
  enabled: boolean,
  onData: (items: BlockedJoinUserRecord[]) => void
): Unsubscribe {
  if (!enabled || !messId) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, 'messes', messId, 'blockedJoinUsers'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapBlockedJoinUser(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(items);
    },
    (err) => {
      console.warn('blockedJoinUsers listener error:', err);
      onData([]);
    }
  );
}

export async function approveJoinRequest(params: {
  mess: Mess;
  request: JoinRequestRecord;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const { mess, request, actorUid, actorName } = params;
  const targetUid = request.id.trim() || request.userId.trim();
  const todayYMD = getTodayDhakaYMD();
  const cleanPhotoURL = sanitizePhotoURL(request.userPhotoURL);

  const memberPayload: Record<string, unknown> = {
    uid: targetUid,
    name: request.userName.trim().slice(0, 100) || 'সদস্য',
    mobile: '',
    role: 'member',
    status: 'active',
    isOffline: false,
    roomId: null,
    bed: '',
    joinDate: todayYMD,
    leaveDate: null,
    joinedAt: serverTimestamp(),
    appJoinedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (cleanPhotoURL) {
    memberPayload.photoURL = cleanPhotoURL;
  }

  let inviteMatches = false;
  if (mess.inviteCode) {
    try {
      const invSnap = await getDoc(doc(db, 'invites', mess.inviteCode));
      const invData = invSnap.data();
      inviteMatches =
        invSnap.exists() &&
        invData?.messId === mess.id &&
        typeof invData?.active === 'boolean' &&
        typeof invData?.memberCount === 'number' &&
        Number.isInteger(invData.memberCount) &&
        invData.memberCount >= 0 &&
        invData.memberCount < 10000;
    } catch {
      inviteMatches = false;
    }
  }

  // Phase 1: atomic core approval batch (4 writes only, minimal cross-doc rule reads;
  // never blocked by stale users/{targetUid}.activeMessId or batch access-call caps).
  const batch = writeBatch(db);
  batch.update(doc(db, 'messes', mess.id, 'joinRequests', targetUid), {
    status: 'approved',
    decidedBy: actorUid,
    decidedByName: actorName.trim().slice(0, 100) || 'ম্যানেজার',
    rejectReason: null,
    decidedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'messes', mess.id, 'members', targetUid), memberPayload);
  batch.update(doc(db, 'messes', mess.id), {
    memberCount: increment(1),
  });
  batch.set(doc(db, 'users', targetUid, 'memberships', mess.id), {
    messId: mess.id,
    role: 'member',
    joinedAt: serverTimestamp(),
    status: 'active',
    joinDate: todayYMD,
    leaveDate: null,
  });

  try {
    await batch.commit();
  } catch (error) {
    console.error('approveJoinRequest core batch failed:', {
      messId: mess.id,
      targetUid,
      actorUid,
      requestStatus: request.status,
      memberCount: mess.memberCount,
      inviteCode: mess.inviteCode,
      error,
    });
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `messes/${mess.id}/joinRequests/${targetUid}`
    );
  }

  // Phase 2: best-effort post-commit sync so stale user/period/invite docs never roll back
  // an already-approved member (messLoader discovers active mess from users/{uid}/memberships first).
  void (async () => {
    try {
      const periodBatch = writeBatch(db);
      queueNewPeriodInBatch(periodBatch, {
        userId: targetUid,
        messId: mess.id,
        messName: mess.name,
        area: mess.area,
        role: 'member',
        joinDate: todayYMD,
        status: 'active',
      });
      await periodBatch.commit();
    } catch (err) {
      console.warn('approveJoinRequest post-commit period sync skipped:', err);
    }
  })();

  void updateDoc(doc(db, 'users', targetUid), {
    activeMessId: mess.id,
    lastMessId: mess.id,
  }).catch((err) => {
    console.warn('approveJoinRequest post-commit user pointer sync skipped:', err);
  });

  // Best-effort: keep public invite card memberCount in sync after commit
  if (mess.inviteCode && inviteMatches) {
    void updateDoc(doc(db, 'invites', mess.inviteCode), {
      memberCount: increment(1),
    }).catch(() => {});
  }

  // Best-effort: if request came from a specific Seat QR post, decrement seatsRemaining
  if (request.sourcePostId) {
    void (async () => {
      try {
        const postRef = doc(db, 'toLetPosts', request.sourcePostId as string);
        const snap = await getDoc(postRef);
        if (!snap.exists()) return;
        const p = snap.data() as Record<string, unknown>;
        if (p.messId !== mess.id || p.status !== 'published') return;
        const cur = typeof p.seatsRemaining === 'number' ? p.seatsRemaining : 0;
        if (cur < 1) return;
        const nextSeats = Math.max(0, cur - 1);
        await updateDoc(postRef, {
          seatsRemaining: nextSeats,
          status: nextSeats === 0 ? 'closed' : 'published',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking
      }
    })();
  }

  void appendAuditLog(mess.id, {
    actorUid,
    actorName,
    actorRole: 'manager',
    type: 'member',
    monthKey: null,
    memberId: request.userId,
    text: `${request.userName}-এর যোগদানের অনুরোধ অনুমোদন করেছেন${
      request.sourceSeatLabel ? ` (সিট: ${request.sourceSeatLabel})` : ''
    }`,
    before: 'অনুরোধ',
    after: 'সক্রিয় সদস্য',
  }).catch(() => {});
}

export async function rejectJoinRequest(params: {
  messId: string;
  request: JoinRequestRecord;
  reason?: string;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const cleanReason = (params.reason ?? '').trim().slice(0, JOIN_REJECT_REASON_MAX) || null;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'joinRequests', params.request.id), {
      status: 'rejected',
      decidedBy: params.actorUid,
      decidedByName: params.actorName.trim().slice(0, 100) || 'ম্যানেজার',
      rejectReason: cleanReason,
      decidedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/joinRequests/${params.request.id}`
    );
  }
}

export async function blockJoinUser(params: {
  messId: string;
  targetUid: string;
  targetName: string;
  reason?: string;
  actorUid: string;
  actorName: string;
  rejectPendingRequest?: boolean;
}): Promise<void> {
  const cleanReason = (params.reason ?? '').trim().slice(0, JOIN_BLOCK_REASON_MAX);
  const batch = writeBatch(db);
  batch.set(doc(db, 'messes', params.messId, 'blockedJoinUsers', params.targetUid), {
    userId: params.targetUid,
    userName: params.targetName.trim().slice(0, 100) || 'ব্যবহারকারী',
    reason: cleanReason,
    blockedBy: params.actorUid,
    blockedByName: params.actorName.trim().slice(0, 100) || 'ম্যানেজার',
    createdAt: serverTimestamp(),
  });
  if (params.rejectPendingRequest) {
    batch.update(doc(db, 'messes', params.messId, 'joinRequests', params.targetUid), {
      status: 'rejected',
      decidedBy: params.actorUid,
      decidedByName: params.actorName.trim().slice(0, 100) || 'ম্যানেজার',
      rejectReason: cleanReason || 'ম্যানেজার কর্তৃক ব্লক করা হয়েছে',
      decidedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `messes/${params.messId}/blockedJoinUsers/${params.targetUid}`
    );
  }
}

export async function unblockJoinUser(messId: string, targetUid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'messes', messId, 'blockedJoinUsers', targetUid));
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `messes/${messId}/blockedJoinUsers/${targetUid}`
    );
  }
}
