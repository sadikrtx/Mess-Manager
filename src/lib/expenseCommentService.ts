import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  EXPENSE_COMMENT_CONSTRAINTS,
  type ExpenseComment,
  type ExpenseCommentEntryType,
} from './expenseCommentEngine';

function mapCommentDoc(
  id: string,
  data: Record<string, unknown>
): ExpenseComment {
  const entryTypeRaw = data.entryType;
  const entryType: ExpenseCommentEntryType =
    entryTypeRaw === 'deposit' || entryTypeRaw === 'fixed' ? entryTypeRaw : 'bazar';

  return {
    id,
    messId: String(data.messId ?? ''),
    entryType,
    entryId: String(data.entryId ?? ''),
    parentId: typeof data.parentId === 'string' && data.parentId.trim() ? data.parentId : null,
    text: String(data.text ?? ''),
    authorUid: String(data.authorUid ?? ''),
    authorName: String(data.authorName ?? ''),
    resolved: data.resolved === true,
    resolvedBy: typeof data.resolvedBy === 'string' ? data.resolvedBy : null,
    resolvedAt: (data.resolvedAt as Timestamp | null | undefined) ?? null,
    hidden: data.hidden === true,
    hiddenReason:
      typeof data.hiddenReason === 'string' && data.hiddenReason.trim()
        ? data.hiddenReason
        : null,
    hiddenBy: typeof data.hiddenBy === 'string' ? data.hiddenBy : null,
    hiddenAt: (data.hiddenAt as Timestamp | null | undefined) ?? null,
    deleted: data.deleted === true,
    editedAt: (data.editedAt as Timestamp | null | undefined) ?? null,
    createdAt: (data.createdAt as Timestamp | null | undefined) ?? null,
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
  };
}

/**
 * Subscribes to comments for a single bazar/deposit/fixed-cost entry.
 * Uses single-field equality on `entryId` (no composite index required), filtering `entryType` client-side.
 */
export function subscribeExpenseComments(
  messId: string,
  entryType: ExpenseCommentEntryType,
  entryId: string,
  onData: (comments: ExpenseComment[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `messes/${messId}/expenseComments`;
  const q = query(
    collection(db, 'messes', messId, 'expenseComments'),
    where('entryId', '==', entryId),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapCommentDoc(d.id, d.data() as Record<string, unknown>))
        .filter((c) => c.entryType === entryType);
      onData(items);
    },
    (err) => {
      if (onError) {
        onError(err);
      } else {
        console.error(`Expense comments listener error (${path}):`, err);
      }
      onData([]);
    }
  );
}

export async function createExpenseComment(params: {
  messId: string;
  entryType: ExpenseCommentEntryType;
  entryId: string;
  parentId?: string | null;
  text: string;
  authorUid: string;
  authorName: string;
}): Promise<ExpenseComment> {
  const ref = doc(collection(db, 'messes', params.messId, 'expenseComments'));
  const cleanText = params.text.trim().slice(0, EXPENSE_COMMENT_CONSTRAINTS.TEXT_MAX);
  const cleanName = (params.authorName.trim() || 'সদস্য').slice(0, 100);
  const cleanParentId = params.parentId?.trim() ? params.parentId.trim() : null;
  const path = `messes/${params.messId}/expenseComments/${ref.id}`;

  try {
    await setDoc(ref, {
      messId: params.messId,
      entryType: params.entryType,
      entryId: params.entryId,
      parentId: cleanParentId,
      text: cleanText,
      authorUid: params.authorUid,
      authorName: cleanName,
      resolved: false,
      resolvedBy: null,
      resolvedAt: null,
      hidden: false,
      hiddenReason: null,
      hiddenBy: null,
      hiddenAt: null,
      deleted: false,
      editedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    id: ref.id,
    messId: params.messId,
    entryType: params.entryType,
    entryId: params.entryId,
    parentId: cleanParentId,
    text: cleanText,
    authorUid: params.authorUid,
    authorName: cleanName,
    resolved: false,
    resolvedBy: null,
    resolvedAt: null,
    hidden: false,
    hiddenReason: null,
    hiddenBy: null,
    hiddenAt: null,
    deleted: false,
    editedAt: null,
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  };
}

export async function editExpenseComment(params: {
  messId: string;
  commentId: string;
  text: string;
}): Promise<void> {
  const cleanText = params.text.trim().slice(0, EXPENSE_COMMENT_CONSTRAINTS.TEXT_MAX);
  const path = `messes/${params.messId}/expenseComments/${params.commentId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'expenseComments', params.commentId), {
      text: cleanText,
      editedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function softDeleteExpenseComment(params: {
  messId: string;
  commentId: string;
}): Promise<void> {
  const path = `messes/${params.messId}/expenseComments/${params.commentId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'expenseComments', params.commentId), {
      deleted: true,
      text: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setExpenseCommentResolved(params: {
  messId: string;
  commentId: string;
  resolved: boolean;
  actorUid: string;
}): Promise<void> {
  const path = `messes/${params.messId}/expenseComments/${params.commentId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'expenseComments', params.commentId), {
      resolved: params.resolved,
      resolvedBy: params.resolved ? params.actorUid : null,
      resolvedAt: params.resolved ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setExpenseCommentHidden(params: {
  messId: string;
  commentId: string;
  hidden: boolean;
  reason?: string;
  actorUid: string;
}): Promise<void> {
  const path = `messes/${params.messId}/expenseComments/${params.commentId}`;
  const cleanReason = params.reason?.trim().slice(0, EXPENSE_COMMENT_CONSTRAINTS.HIDDEN_REASON_MAX) ?? '';
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'expenseComments', params.commentId), {
      hidden: params.hidden,
      hiddenReason: params.hidden ? cleanReason : null,
      hiddenBy: params.hidden ? params.actorUid : null,
      hiddenAt: params.hidden ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
