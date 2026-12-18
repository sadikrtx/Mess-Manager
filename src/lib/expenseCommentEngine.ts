import type { Timestamp } from 'firebase/firestore';

export type ExpenseCommentEntryType = 'bazar' | 'deposit' | 'fixed';

export interface ExpenseComment {
  id: string;
  messId: string;
  entryType: ExpenseCommentEntryType;
  entryId: string;
  parentId: string | null;
  text: string;
  authorUid: string;
  authorName: string;
  resolved: boolean;
  resolvedBy: string | null;
  resolvedAt: Timestamp | null;
  hidden: boolean;
  hiddenReason: string | null;
  hiddenBy: string | null;
  hiddenAt: Timestamp | null;
  deleted: boolean;
  editedAt: Timestamp | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export const EXPENSE_COMMENT_CONSTRAINTS = {
  TEXT_MAX: 1000,
  HIDDEN_REASON_MIN: 3,
  HIDDEN_REASON_MAX: 200,
} as const;

export function validateExpenseCommentText(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) {
    return 'মন্তব্য লিখুন।';
  }
  if (trimmed.length > EXPENSE_COMMENT_CONSTRAINTS.TEXT_MAX) {
    return `মন্তব্য সর্বোচ্চ ${EXPENSE_COMMENT_CONSTRAINTS.TEXT_MAX} অক্ষরের হতে হবে।`;
  }
  return null;
}

export function validateHiddenReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (trimmed.length < EXPENSE_COMMENT_CONSTRAINTS.HIDDEN_REASON_MIN) {
    return 'লুকানোর কারণ কমপক্ষে ৩ অক্ষরের হতে হবে।';
  }
  if (trimmed.length > EXPENSE_COMMENT_CONSTRAINTS.HIDDEN_REASON_MAX) {
    return `কারণ সর্বোচ্চ ${EXPENSE_COMMENT_CONSTRAINTS.HIDDEN_REASON_MAX} অক্ষরের হতে হবে।`;
  }
  return null;
}

export interface ExpenseCommentThreadNode {
  comment: ExpenseComment;
  replies: ExpenseComment[];
}

function getCommentMillis(c: ExpenseComment): number {
  const ts = c.createdAt;
  if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
  return 0;
}

/**
 * Pure helper ordering top-level comments chronologically and nesting direct replies beneath them.
 * Orphan replies (whose parent was not loaded) are shown at root level so nothing is lost.
 */
export function buildExpenseCommentThreads(
  comments: ReadonlyArray<ExpenseComment>
): ExpenseCommentThreadNode[] {
  const sorted = [...comments].sort((a, b) => getCommentMillis(a) - getCommentMillis(b));
  const byId = new Map<string, ExpenseComment>();
  for (const c of sorted) {
    byId.set(c.id, c);
  }

  const repliesByParent = new Map<string, ExpenseComment[]>();
  const roots: ExpenseComment[] = [];

  for (const c of sorted) {
    if (c.parentId && byId.has(c.parentId)) {
      const list = repliesByParent.get(c.parentId) ?? [];
      list.push(c);
      repliesByParent.set(c.parentId, list);
    } else {
      roots.push(c);
    }
  }

  return roots.map((root) => ({
    comment: root,
    replies: repliesByParent.get(root.id) ?? [],
  }));
}
