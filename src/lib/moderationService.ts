import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { adminDb, db } from './firebase';
import {
  matchModerationKeywords,
  normalizeModerationKeywords,
  type ModerationAppeal,
  type ModerationAppealStatus,
  type ModerationAppealTargetType,
  type ModerationKeywordsConfig,
} from './moderationEngine';
import { appendPlatformAudit } from './adminService';
import type { ToLetReportTargetType } from './toLetEngine';

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return 0;
}

function mapAppeal(id: string, raw: Record<string, unknown>): ModerationAppeal {
  const statusRaw = String(raw.status ?? 'pending');
  const status: ModerationAppealStatus =
    statusRaw === 'accepted' || statusRaw === 'rejected' ? statusRaw : 'pending';
  const ttRaw = String(raw.targetType ?? 'feed_post');
  const targetType: ModerationAppealTargetType =
    ttRaw === 'tolet_post' ||
    ttRaw === 'feed_post' ||
    ttRaw === 'feed_comment' ||
    ttRaw === 'feed_ban' ||
    ttRaw === 'account'
      ? ttRaw
      : 'feed_post';
  return {
    id,
    userId: String(raw.userId ?? ''),
    userName: String(raw.userName ?? 'ব্যবহারকারী'),
    targetType,
    targetId: String(raw.targetId ?? ''),
    targetLabel: String(raw.targetLabel ?? ''),
    originalReason: String(raw.originalReason ?? ''),
    message: String(raw.message ?? ''),
    status,
    adminNote: typeof raw.adminNote === 'string' ? raw.adminNote : null,
    reviewedByEmail:
      typeof raw.reviewedByEmail === 'string' ? raw.reviewedByEmail : null,
    reviewedAtMs: tsToMs(raw.reviewedAt),
    createdAtMs: tsToMs(raw.createdAt),
    updatedAtMs: tsToMs(raw.updatedAt),
  };
}

export async function fetchModerationKeywords(): Promise<ModerationKeywordsConfig> {
  try {
    const snap = await getDoc(doc(db, 'moderationSettings', 'keywords'));
    if (!snap.exists()) {
      return { keywords: [], updatedByEmail: null, updatedAtMs: 0 };
    }
    const raw = snap.data() as Record<string, unknown>;
    const list = Array.isArray(raw.keywords)
      ? normalizeModerationKeywords(
          raw.keywords.filter((k): k is string => typeof k === 'string')
        )
      : [];
    return {
      keywords: list,
      updatedByEmail:
        typeof raw.updatedByEmail === 'string' ? raw.updatedByEmail : null,
      updatedAtMs: tsToMs(raw.updatedAt),
    };
  } catch {
    return { keywords: [], updatedByEmail: null, updatedAtMs: 0 };
  }
}

export async function saveModerationKeywords(params: {
  keywords: readonly string[];
  adminEmail: string;
}): Promise<ModerationKeywordsConfig> {
  const emailLower = params.adminEmail.trim().toLowerCase();
  const cleanList = normalizeModerationKeywords(params.keywords);
  await setDoc(doc(adminDb, 'moderationSettings', 'keywords'), {
    keywords: cleanList,
    updatedByEmail: emailLower,
    updatedAt: serverTimestamp(),
  });
  await appendPlatformAudit({
    actorEmail: emailLower,
    action: 'keyword_update',
    targetType: 'moderation',
    targetId: 'keywords',
    details: `${cleanList.length} auto-flag keyword(s) saved`,
  });
  return {
    keywords: cleanList,
    updatedByEmail: emailLower,
    updatedAtMs: Date.now(),
  };
}

/**
 * Unified user-side report writer for users, messes, seat posts, feed posts, and comments.
 */
export async function submitModerationReport(params: {
  targetType: ToLetReportTargetType;
  targetId: string;
  postId?: string;
  messId?: string | null;
  messName?: string | null;
  postArea?: string | null;
  reason: string;
  reporterUid: string;
  reporterName: string;
  autoFlagged?: boolean;
  matchedKeywords?: string[];
}): Promise<string> {
  const cleanReason = params.reason.trim().slice(0, 400);
  if (cleanReason.length < 3) {
    throw new Error('রিপোর্টের কারণ কমপক্ষে ৩ অক্ষরে লিখুন।');
  }
  const ref = doc(collection(db, 'toLetReports'));
  await setDoc(ref, {
    targetType: params.targetType,
    targetId: params.targetId,
    postId: params.postId || params.targetId,
    messId: params.messId || 'feed',
    messName: (params.messName || 'প্ল্যাটফর্ম').trim().slice(0, 100),
    postArea: (params.postArea || 'বাংলাদেশ').trim().slice(0, 80),
    reason: cleanReason,
    reporterUid: params.reporterUid,
    reporterName: params.reporterName.trim().slice(0, 100) || 'ব্যবহারকারী',
    status: 'open',
    reviewedByEmail: null,
    reviewedAt: null,
    autoFlagged: params.autoFlagged === true,
    matchedKeywords: Array.isArray(params.matchedKeywords)
      ? normalizeModerationKeywords(params.matchedKeywords).slice(0, 10)
      : [],
    resolutionAction: null,
    resolutionNote: null,
    resolvedAt: null,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

/**
 * Non-blocking auto-flag hook called after creating a post or comment.
 * STRICTLY adds an open auto-flagged entry in the Moderation Queue — NEVER auto-deletes.
 */
export async function flagContentByKeywordsIfMatched(params: {
  text: string;
  targetType: 'post' | 'looking' | 'tips' | 'comment';
  targetId: string;
  postId: string;
  messId?: string | null;
  messName?: string | null;
  postArea?: string | null;
  authorUid: string;
  authorName: string;
}): Promise<string[]> {
  try {
    const cfg = await fetchModerationKeywords();
    if (cfg.keywords.length === 0) return [];
    const hits = matchModerationKeywords(params.text, cfg.keywords);
    if (hits.length === 0) return [];
    await submitModerationReport({
      targetType: params.targetType,
      targetId: params.targetId,
      postId: params.postId,
      messId: params.messId || 'feed',
      messName: params.messName || 'ফিড',
      postArea: params.postArea || 'বাংলাদেশ',
      reason: `স্বয়ংক্রিয় কীওয়ার্ড ফ্ল্যাগ: ${hits.join(', ')}`.slice(0, 400),
      reporterUid: params.authorUid,
      reporterName: `অটো-ফ্ল্যাগ (${params.authorName.slice(0, 40)})`,
      autoFlagged: true,
      matchedKeywords: hits,
    });
    return hits;
  } catch {
    // Non-blocking: flagging failure must never stop a user post/comment
    return [];
  }
}

export async function adminResolveReportWithDetails(params: {
  reportId: string;
  status: 'reviewed' | 'dismissed';
  action: string;
  note: string;
  adminEmail: string;
}): Promise<void> {
  const emailLower = params.adminEmail.trim().toLowerCase();
  const cleanNote = params.note.trim().slice(0, 400);
  await updateDoc(doc(adminDb, 'toLetReports', params.reportId), {
    status: params.status,
    reviewedByEmail: emailLower,
    reviewedAt: serverTimestamp(),
    resolutionAction: params.action.slice(0, 40),
    resolutionNote: cleanNote || null,
    resolvedAt: serverTimestamp(),
  });
  await appendPlatformAudit({
    actorEmail: emailLower,
    action: params.status === 'reviewed' ? 'report_review' : 'report_dismiss',
    targetType: 'moderation',
    targetId: params.reportId,
    reason: cleanNote || null,
    details: params.action,
  });
}

export async function adminBulkResolveReports(params: {
  reportIds: readonly string[];
  status: 'reviewed' | 'dismissed';
  action: string;
  note: string;
  adminEmail: string;
}): Promise<void> {
  const emailLower = params.adminEmail.trim().toLowerCase();
  const cleanNote = params.note.trim().slice(0, 400);
  const ids = Array.from(new Set(params.reportIds.filter(Boolean)));
  if (ids.length === 0) return;

  await Promise.all(
    ids.map((reportId) =>
      updateDoc(doc(adminDb, 'toLetReports', reportId), {
        status: params.status,
        reviewedByEmail: emailLower,
        reviewedAt: serverTimestamp(),
        resolutionAction: params.action.slice(0, 40),
        resolutionNote: cleanNote || null,
        resolvedAt: serverTimestamp(),
      })
    )
  );
  await appendPlatformAudit({
    actorEmail: emailLower,
    action: 'report_bulk_resolve',
    targetType: 'moderation',
    targetId: ids.slice(0, 5).join(','),
    reason: cleanNote || null,
    details: `${ids.length} report(s) marked ${params.status} (${params.action})`,
  });
}

// --- Appeals ---

export async function submitModerationAppeal(params: {
  userId: string;
  userName: string;
  targetType: ModerationAppealTargetType;
  targetId: string;
  targetLabel: string;
  originalReason: string;
  message: string;
}): Promise<string> {
  const cleanMsg = params.message.trim().slice(0, 500);
  if (cleanMsg.length < 5) {
    throw new Error('আপিলের ব্যাখ্যা কমপক্ষে ৫ অক্ষরে লিখুন।');
  }
  const ref = await addDoc(collection(db, 'moderationAppeals'), {
    userId: params.userId,
    userName: params.userName.trim().slice(0, 100) || 'ব্যবহারকারী',
    targetType: params.targetType,
    targetId: params.targetId,
    targetLabel: params.targetLabel.trim().slice(0, 140),
    originalReason: params.originalReason.trim().slice(0, 300),
    message: cleanMsg,
    status: 'pending',
    adminNote: null,
    reviewedByEmail: null,
    reviewedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function fetchMyModerationAppeals(
  userId: string
): Promise<ModerationAppeal[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'moderationAppeals'),
        where('userId', '==', userId),
        limit(40)
      )
    );
    return snap.docs
      .map((d) => mapAppeal(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch {
    return [];
  }
}

export async function fetchAllAppealsForAdmin(): Promise<ModerationAppeal[]> {
  try {
    const snap = await getDocs(
      query(collection(adminDb, 'moderationAppeals'), limit(200))
    );
    return snap.docs
      .map((d) => mapAppeal(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch {
    return [];
  }
}

export async function adminDecideModerationAppeal(params: {
  appeal: ModerationAppeal;
  decision: 'accepted' | 'rejected';
  adminNote: string;
  adminEmail: string;
}): Promise<void> {
  const emailLower = params.adminEmail.trim().toLowerCase();
  const cleanNote = params.adminNote.trim().slice(0, 400);
  if (cleanNote.length < 3) {
    throw new Error('সিদ্ধান্তের নোট কমপক্ষে ৩ অক্ষরে লিখুন।');
  }

  // If accepted, automatically restore the underlying content / lift restriction
  if (params.decision === 'accepted') {
    const { targetType, targetId } = params.appeal;
    if (targetType === 'tolet_post') {
      await updateDoc(doc(adminDb, 'toLetPosts', targetId), {
        status: 'published',
        moderatedReason: null,
        moderatedByEmail: emailLower,
        moderatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (targetType === 'feed_post') {
      await updateDoc(doc(adminDb, 'feedPosts', targetId), {
        status: 'active',
        moderatedReason: null,
        moderatedByEmail: emailLower,
        moderatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (targetType === 'feed_comment') {
      await updateDoc(doc(adminDb, 'feedComments', targetId), {
        hidden: false,
        hiddenReason: null,
        moderatedReason: null,
        moderatedByEmail: emailLower,
        moderatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (targetType === 'feed_ban') {
      await updateDoc(doc(adminDb, 'users', targetId), {
        feedBanned: false,
        feedBanReason: null,
        feedBannedAt: null,
        feedBannedBy: null,
      });
    } else if (targetType === 'account') {
      await updateDoc(doc(adminDb, 'users', targetId), {
        deactivated: false,
        deactivatedReason: null,
        deactivatedAt: null,
      });
    }
  }

  await updateDoc(doc(adminDb, 'moderationAppeals', params.appeal.id), {
    status: params.decision,
    adminNote: cleanNote,
    reviewedByEmail: emailLower,
    reviewedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await appendPlatformAudit({
    actorEmail: emailLower,
    action: params.decision === 'accepted' ? 'appeal_accept' : 'appeal_reject',
    targetType: 'appeal',
    targetId: params.appeal.id,
    reason: cleanNote,
    details: `${params.appeal.targetType}:${params.appeal.targetId} (${params.appeal.userName})`,
  });
}
