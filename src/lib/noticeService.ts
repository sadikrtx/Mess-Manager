import {
  arrayUnion,
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { isValidYMD } from './dateUtils';
import { appendAuditLog } from './auditService';
import {
  NOTICE_CONSTRAINTS,
  normalizeNoticeDoc,
  type Notice,
} from './noticeEngine';

export function subscribeMessNotices(
  messId: string,
  onData: (notices: Notice[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messes', messId, 'notices'),
    where('deleted', '==', false),
    limit(100)
  );

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        normalizeNoticeDoc(d.id, d.data() as Record<string, unknown>)
      );
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function createNotice(params: {
  messId: string;
  actorUid: string;
  actorName: string;
  actorRole?: 'manager' | 'member';
  title: string;
  body: string;
  pinned: boolean;
  expiresAt: string | null;
}): Promise<string> {
  const cleanTitle = params.title.trim().slice(0, NOTICE_CONSTRAINTS.TITLE_MAX);
  const cleanBody = params.body.trim().slice(0, NOTICE_CONSTRAINTS.BODY_MAX);
  const cleanExpires =
    params.expiresAt && isValidYMD(params.expiresAt.trim())
      ? params.expiresAt.trim()
      : null;

  if (!cleanTitle || !cleanBody) {
    throw new Error('নোটিশের শিরোনাম ও বিবরণ দিতে হবে।');
  }

  const ref = doc(collection(db, 'messes', params.messId, 'notices'));
  try {
    await setDoc(ref, {
      title: cleanTitle,
      body: cleanBody,
      pinned: Boolean(params.pinned),
      expiresAt: cleanExpires,
      createdBy: params.actorUid,
      createdByName: params.actorName.trim().slice(0, 100) || 'ম্যানেজার',
      createdAt: serverTimestamp(),
      updatedAt: null,
      deleted: false,
      seenBy: [],
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `messes/${params.messId}/notices/${ref.id}`);
  }

  const role = params.actorRole ?? 'manager';
  const prefix = role === 'member' ? '[সহকারী] ' : '';

  // Best-effort audit log for notice post
  await appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: role,
    type: 'notice',
    text: `${prefix}নতুন নোটিশ দিয়েছেন: "${cleanTitle}"`,
    after: params.pinned ? 'পিন করা' : null,
  });

  return ref.id;
}

export async function updateNotice(params: {
  messId: string;
  notice: Notice;
  actorUid: string;
  actorName: string;
  actorRole?: 'manager' | 'member';
  title: string;
  body: string;
  pinned: boolean;
  expiresAt: string | null;
}): Promise<void> {
  const cleanTitle = params.title.trim().slice(0, NOTICE_CONSTRAINTS.TITLE_MAX);
  const cleanBody = params.body.trim().slice(0, NOTICE_CONSTRAINTS.BODY_MAX);
  const cleanExpires =
    params.expiresAt && isValidYMD(params.expiresAt.trim())
      ? params.expiresAt.trim()
      : null;

  if (!cleanTitle || !cleanBody) {
    throw new Error('নোটিশের শিরোনাম ও বিবরণ দিতে হবে।');
  }

  const ref = doc(db, 'messes', params.messId, 'notices', params.notice.id);
  try {
    await updateDoc(ref, {
      title: cleanTitle,
      body: cleanBody,
      pinned: Boolean(params.pinned),
      expiresAt: cleanExpires,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/notices/${params.notice.id}`
    );
  }

  const role = params.actorRole ?? 'manager';
  const prefix = role === 'member' ? '[সহকারী] ' : '';

  await appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: role,
    type: 'notice',
    text: `${prefix}নোটিশ বদলিয়েছেন: "${cleanTitle}"`,
    before: params.notice.title !== cleanTitle ? params.notice.title : null,
    after: params.notice.title !== cleanTitle ? cleanTitle : null,
  });
}

export async function toggleNoticePin(params: {
  messId: string;
  notice: Notice;
  actorUid: string;
  actorName: string;
  actorRole?: 'manager' | 'member';
  pinned: boolean;
}): Promise<void> {
  const ref = doc(db, 'messes', params.messId, 'notices', params.notice.id);
  try {
    await updateDoc(ref, {
      pinned: Boolean(params.pinned),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/notices/${params.notice.id}`
    );
  }

  const role = params.actorRole ?? 'manager';
  const prefix = role === 'member' ? '[সহকারী] ' : '';

  await appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: role,
    type: 'notice',
    text: params.pinned
      ? `${prefix}নোটিশ উপরে পিন করেছেন: "${params.notice.title}"`
      : `${prefix}নোটিশের পিন সরিয়েছেন: "${params.notice.title}"`,
  });
}

export async function softDeleteNotice(params: {
  messId: string;
  notice: Notice;
  actorUid: string;
  actorName: string;
  actorRole?: 'manager' | 'member';
}): Promise<void> {
  const ref = doc(db, 'messes', params.messId, 'notices', params.notice.id);
  try {
    await updateDoc(ref, {
      deleted: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/notices/${params.notice.id}`
    );
  }

  const role = params.actorRole ?? 'manager';
  const prefix = role === 'member' ? '[সহকারী] ' : '';

  await appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: role,
    type: 'notice',
    text: `${prefix}নোটিশ মুছে দিয়েছেন: "${params.notice.title}"`,
  });
}

/**
 * Active member acknowledges a notice once ("দেখেছি ✓").
 * Deliberately NOT written to auditLog to keep ইতিহাস clean and noise-free.
 */
export async function acknowledgeNotice(params: {
  messId: string;
  noticeId: string;
  uid: string;
}): Promise<void> {
  const ref = doc(db, 'messes', params.messId, 'notices', params.noticeId);
  try {
    await updateDoc(ref, {
      seenBy: arrayUnion(params.uid),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/notices/${params.noticeId}`
    );
  }
}
