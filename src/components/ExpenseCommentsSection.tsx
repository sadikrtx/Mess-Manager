import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CornerDownRight,
  EyeOff,
  Loader2,
  MessageSquare,
  Pencil,
  Send,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  buildExpenseCommentThreads,
  EXPENSE_COMMENT_CONSTRAINTS,
  validateExpenseCommentText,
  validateHiddenReason,
  type ExpenseComment,
  type ExpenseCommentEntryType,
} from '../lib/expenseCommentEngine';
import {
  createExpenseComment,
  editExpenseComment,
  setExpenseCommentHidden,
  setExpenseCommentResolved,
  softDeleteExpenseComment,
  subscribeExpenseComments,
} from '../lib/expenseCommentService';
import { notifyExpenseComment } from '../lib/notificationService';
import type { MessMember, MessWithRole } from '../lib/messService';
import { formatTimestampDhakaDateTime } from '../lib/dateUtils';

interface ExpenseCommentsSectionProps {
  mess: MessWithRole;
  members: MessMember[];
  actorUid: string;
  entryType: ExpenseCommentEntryType;
  entryId: string;
  entryLabel: string;
  entryCreatorUid?: string | null;
}

function formatCommentTimestamp(comment: ExpenseComment): string {
  const ts = comment.createdAt;
  if (!ts) return '';
  return formatTimestampDhakaDateTime(ts);
}

export const ExpenseCommentsSection: React.FC<ExpenseCommentsSectionProps> = ({
  mess,
  members,
  actorUid,
  entryType,
  entryId,
  entryLabel,
  entryCreatorUid,
}) => {
  const { user, profile } = useAuth();
  const { bi } = usePreferences();
  const { showToast } = useToast();

  const isActiveMember = mess.myStatus === 'active';
  const isManager = mess.myRole === 'manager' && isActiveMember;
  const isMgrOrHelper = isManager || (isActiveMember && mess.myIsHelper);

  const myMember = useMemo(
    () => members.find((m) => m.uid === actorUid) ?? null,
    [members, actorUid]
  );
  const actorName =
    profile?.name ||
    user?.displayName ||
    myMember?.name ||
    bi('সদস্য', 'Member');

  const [comments, setComments] = useState<ExpenseComment[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [newText, setNewText] = useState<string>('');
  const [replyTarget, setReplyTarget] = useState<ExpenseComment | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [hidingId, setHidingId] = useState<string | null>(null);
  const [hideReason, setHideReason] = useState<string>('');
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setErrorMsg(null);
    setReplyTarget(null);
    setEditingId(null);
    setConfirmDeleteId(null);
    setHidingId(null);
    setHideReason('');

    const unsub = subscribeExpenseComments(
      mess.id,
      entryType,
      entryId,
      (list) => {
        setComments(list);
        setLoading(false);
      },
      () => {
        setLoading(false);
        setErrorMsg(
          bi(
            'মন্তব্যগুলো লোড করা যায়নি।',
            'Could not load comments.'
          )
        );
      }
    );
    return () => unsub();
  }, [mess.id, entryType, entryId, bi]);

  const threads = useMemo(
    () => buildExpenseCommentThreads(comments),
    [comments]
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isActiveMember || submitting) return;
    const err = validateExpenseCommentText(newText);
    if (err) {
      setErrorMsg(err);
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const parentId = replyTarget ? replyTarget.parentId ?? replyTarget.id : null;
      await createExpenseComment({
        messId: mess.id,
        entryType,
        entryId,
        parentId,
        text: newText,
        authorUid: actorUid,
        authorName: actorName,
      });

      void notifyExpenseComment({
        messId: mess.id,
        members,
        entryType,
        entryId,
        entryLabel,
        entryCreatorUid,
        parentAuthorUid: replyTarget?.authorUid ?? null,
        actorUid,
        actorName,
        commentPreview: newText.trim(),
      });

      setNewText('');
      setReplyTarget(null);
      showToast(bi('মন্তব্য যোগ হয়েছে ✓', 'Comment posted ✓'));
    } catch {
      setErrorMsg(
        bi(
          'মন্তব্য সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।',
          'Could not post comment. Please try again.'
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (comment: ExpenseComment) => {
    const err = validateExpenseCommentText(editText);
    if (err) {
      setErrorMsg(err);
      return;
    }
    setBusyId(comment.id);
    setErrorMsg(null);
    try {
      await editExpenseComment({
        messId: mess.id,
        commentId: comment.id,
        text: editText,
      });
      setEditingId(null);
      setEditText('');
      showToast(bi('মন্তব্য আপডেট হয়েছে ✓', 'Comment updated ✓'));
    } catch {
      setErrorMsg(bi('মন্তব্য আপডেট করা যায়নি।', 'Could not update comment.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (comment: ExpenseComment) => {
    setBusyId(comment.id);
    setErrorMsg(null);
    try {
      await softDeleteExpenseComment({
        messId: mess.id,
        commentId: comment.id,
      });
      setConfirmDeleteId(null);
      showToast(bi('মন্তব্য মুছে ফেলা হয়েছে', 'Comment deleted'));
    } catch {
      setErrorMsg(bi('মন্তব্য মুছে ফেলা যায়নি।', 'Could not delete comment.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleResolved = async (comment: ExpenseComment) => {
    if (!isMgrOrHelper) return;
    setBusyId(comment.id);
    setErrorMsg(null);
    try {
      await setExpenseCommentResolved({
        messId: mess.id,
        commentId: comment.id,
        resolved: !comment.resolved,
        actorUid,
      });
    } catch {
      setErrorMsg(bi('অবস্থা বদলানো যায়নি।', 'Could not update status.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleHideSubmit = async (comment: ExpenseComment) => {
    if (!isManager) return;
    const err = validateHiddenReason(hideReason);
    if (err) {
      setErrorMsg(err);
      return;
    }
    setBusyId(comment.id);
    setErrorMsg(null);
    try {
      await setExpenseCommentHidden({
        messId: mess.id,
        commentId: comment.id,
        hidden: true,
        reason: hideReason,
        actorUid,
      });
      setHidingId(null);
      setHideReason('');
      showToast(bi('মন্তব্য লুকানো হয়েছে', 'Comment hidden'));
    } catch {
      setErrorMsg(bi('মন্তব্য লুকানো যায়নি।', 'Could not hide comment.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleUnhide = async (comment: ExpenseComment) => {
    if (!isManager) return;
    setBusyId(comment.id);
    setErrorMsg(null);
    try {
      await setExpenseCommentHidden({
        messId: mess.id,
        commentId: comment.id,
        hidden: false,
        actorUid,
      });
      showToast(bi('মন্তব্য আবার দেখানো হচ্ছে', 'Comment restored'));
    } catch {
      setErrorMsg(bi('মন্তব্য ফিরিয়ে আনা যায়নি।', 'Could not restore comment.'));
    } finally {
      setBusyId(null);
    }
  };

  const renderComment = (comment: ExpenseComment, isReply: boolean) => {
    const isAuthor = comment.authorUid === actorUid;
    const isBusy = busyId === comment.id;
    const isEditing = editingId === comment.id;
    const isConfirmingDelete = confirmDeleteId === comment.id;
    const isHiding = hidingId === comment.id;
    const timeLabel = formatCommentTimestamp(comment);

    return (
      <div
        key={comment.id}
        className={`${
          isReply ? 'ml-6 pl-3 border-l-2 border-[#E3E9E4]' : ''
        } rounded-xl bg-white border border-[#E3E9E4] p-3 space-y-2`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-[#14201A] truncate max-w-[160px]">
                {comment.authorName}
              </span>
              {timeLabel && (
                <span className="text-[11px] font-medium text-[#5B6B62] tabular-nums">
                  {timeLabel}
                </span>
              )}
              {comment.editedAt && !comment.deleted && (
                <span className="text-[10px] font-semibold text-[#5B6B62]">
                  {bi('(সম্পাদিত)', '(edited)')}
                </span>
              )}
            </div>
          </div>

          {comment.resolved && !comment.deleted && (
            <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2 py-0.5 text-[10px] font-bold inline-flex items-center gap-1 shrink-0">
              <CheckCircle2 className="w-3 h-3" />
              <span>{bi('সমাধান হয়েছে', 'Resolved')}</span>
            </span>
          )}
        </div>

        {/* Body */}
        {comment.deleted ? (
          <p className="text-xs italic text-[#5B6B62]">
            {bi('লেখক এই মন্তব্যটি মুছে ফেলেছেন।', 'This comment was deleted by the author.')}
          </p>
        ) : comment.hidden ? (
          <div className="rounded-lg bg-[#FFFBEB] border border-[#D97706]/30 px-2.5 py-2 text-xs text-[#92400E] space-y-1">
            <div className="font-bold flex items-center gap-1.5">
              <EyeOff className="w-3.5 h-3.5 shrink-0" />
              <span>
                {bi('ম্যানেজার এই মন্তব্যটি লুকিয়েছেন', 'Hidden by manager')}
              </span>
            </div>
            {comment.hiddenReason && (
              <div className="text-[11px]">
                {bi('কারণ: ', 'Reason: ')}
                {comment.hiddenReason}
              </div>
            )}
          </div>
        ) : isEditing ? (
          <div className="space-y-2">
            <textarea
              rows={2}
              maxLength={EXPENSE_COMMENT_CONSTRAINTS.TEXT_MAX}
              value={editText}
              disabled={isBusy}
              onChange={(e) => setEditText(e.target.value)}
              className="w-full p-2.5 rounded-lg bg-[#F7F8F5] border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B] resize-none"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleSaveEdit(comment)}
                className="min-h-[36px] px-3 rounded-lg bg-[#0B5D3B] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{bi('সংরক্ষণ', 'Save')}</span>
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setEditingId(null);
                  setEditText('');
                }}
                className="min-h-[36px] px-3 rounded-lg border border-[#E3E9E4] bg-white text-xs font-semibold text-[#5B6B62] cursor-pointer"
              >
                {bi('বাতিল', 'Cancel')}
              </button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-[#14201A] whitespace-pre-wrap break-words">
            {comment.text}
          </p>
        )}

        {/* Inline delete confirm */}
        {isConfirmingDelete && (
          <div className="rounded-lg bg-[#FEF2F2] border border-[#DC2626]/25 p-2.5 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#DC2626]">
              {bi('মন্তব্যটি মুছে ফেলবেন?', 'Delete this comment?')}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleDelete(comment)}
                className="min-h-[32px] px-2.5 rounded-lg bg-[#DC2626] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {bi('মুছুন', 'Delete')}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setConfirmDeleteId(null)}
                className="min-h-[32px] px-2.5 rounded-lg bg-white border border-[#E3E9E4] text-xs font-semibold text-[#5B6B62] cursor-pointer"
              >
                {bi('না', 'No')}
              </button>
            </div>
          </div>
        )}

        {/* Inline hide with reason */}
        {isHiding && (
          <div className="rounded-lg bg-[#FFFBEB] border border-[#D97706]/30 p-2.5 space-y-2">
            <input
              type="text"
              maxLength={EXPENSE_COMMENT_CONSTRAINTS.HIDDEN_REASON_MAX}
              placeholder={bi('লুকানোর কারণ লিখুন (কমপক্ষে ৩ অক্ষর)', 'Reason to hide (min 3 chars)')}
              value={hideReason}
              disabled={isBusy}
              onChange={(e) => setHideReason(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-lg bg-white border border-[#E3E9E4] text-xs text-[#14201A] focus:outline-none focus:border-[#D97706]"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleHideSubmit(comment)}
                className="min-h-[34px] px-3 rounded-lg bg-[#D97706] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {bi('লুকান', 'Hide')}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setHidingId(null);
                  setHideReason('');
                }}
                className="min-h-[34px] px-3 rounded-lg bg-white border border-[#E3E9E4] text-xs font-semibold text-[#5B6B62] cursor-pointer"
              >
                {bi('বাতিল', 'Cancel')}
              </button>
            </div>
          </div>
        )}

        {/* Actions */}
        {isActiveMember && !comment.deleted && !isEditing && !isConfirmingDelete && !isHiding && (
          <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px] font-bold">
            {!comment.hidden && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setReplyTarget(comment)}
                className="text-[#0B5D3B] hover:underline inline-flex items-center gap-1 cursor-pointer min-h-[28px]"
              >
                <CornerDownRight className="w-3.5 h-3.5" />
                <span>{bi('উত্তর দিন', 'Reply')}</span>
              </button>
            )}

            {isAuthor && !comment.hidden && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setEditingId(comment.id);
                  setEditText(comment.text);
                }}
                className="text-[#5B6B62] hover:text-[#14201A] inline-flex items-center gap-1 cursor-pointer min-h-[28px]"
              >
                <Pencil className="w-3 h-3" />
                <span>{bi('সম্পাদনা', 'Edit')}</span>
              </button>
            )}

            {isAuthor && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setConfirmDeleteId(comment.id)}
                className="text-[#DC2626] hover:underline inline-flex items-center gap-1 cursor-pointer min-h-[28px]"
              >
                <Trash2 className="w-3 h-3" />
                <span>{bi('মুছুন', 'Delete')}</span>
              </button>
            )}

            {isMgrOrHelper && !isReply && !comment.hidden && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleToggleResolved(comment)}
                className="text-[#0B5D3B] hover:underline inline-flex items-center gap-1 cursor-pointer min-h-[28px]"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {comment.resolved
                    ? bi('আবার খুলুন', 'Reopen')
                    : bi('সমাধান হয়েছে', 'Mark resolved')}
                </span>
              </button>
            )}

            {isManager && !comment.hidden && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setHidingId(comment.id);
                  setHideReason('');
                }}
                className="text-[#B45309] hover:underline inline-flex items-center gap-1 cursor-pointer min-h-[28px]"
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>{bi('লুকান', 'Hide')}</span>
              </button>
            )}

            {isManager && comment.hidden && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleUnhide(comment)}
                className="text-[#0B5D3B] hover:underline inline-flex items-center gap-1 cursor-pointer min-h-[28px]"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>{bi('আবার দেখান', 'Restore')}</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquare className="w-4 h-4 text-[#0B5D3B] shrink-0" />
          <h4 className="text-sm font-bold text-[#14201A]">
            {bi('প্রশ্ন ও মন্তব্য', 'Comments & questions')}
          </h4>
          {comments.length > 0 && (
            <span className="text-xs font-bold text-[#5B6B62] tabular-nums">
              ({comments.length})
            </span>
          )}
        </div>
      </div>

      <p className="text-[11px] font-medium text-[#5B6B62]">
        {bi(
          'মন্তব্যে কখনো হিসাব বা তারিখ বদলায় না। সংশোধনের জন্য সম্পাদনা বাটন ব্যবহার করুন।',
          'Comments never change amounts or dates. Use Edit for corrections.'
        )}
      </p>

      {errorMsg && (
        <div className="rounded-lg bg-[#FEF2F2] border border-[#DC2626]/20 px-3 py-2 text-xs font-medium text-[#DC2626]">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-[#5B6B62] py-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>{bi('মন্তব্য লোড হচ্ছে...', 'Loading comments...')}</span>
        </div>
      ) : threads.length === 0 ? (
        <p className="text-xs text-[#5B6B62] py-1">
          {bi(
            'এখনো কোনো মন্তব্য নেই। কোনো প্রশ্ন থাকলে নিচে লিখুন।',
            'No comments yet. Ask a question below if needed.'
          )}
        </p>
      ) : (
        <div className="space-y-2.5">
          {threads.map((node) => (
            <div key={node.comment.id} className="space-y-2">
              {renderComment(node.comment, false)}
              {node.replies.map((reply) => renderComment(reply, true))}
            </div>
          ))}
        </div>
      )}

      {isActiveMember && (
        <form onSubmit={handleCreate} className="space-y-2 pt-1">
          {replyTarget && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-[#EAF4EE] px-2.5 py-1.5 text-xs font-semibold text-[#063D27]">
              <span className="truncate">
                {bi(`${replyTarget.authorName}-কে উত্তর দিচ্ছেন`, `Replying to ${replyTarget.authorName}`)}
              </span>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                className="text-xs font-bold text-[#0B5D3B] hover:underline shrink-0 cursor-pointer"
              >
                {bi('বাতিল', 'Cancel')}
              </button>
            </div>
          )}

          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              maxLength={EXPENSE_COMMENT_CONSTRAINTS.TEXT_MAX}
              placeholder={bi('প্রশ্ন বা মন্তব্য লিখুন...', 'Write a question or comment...')}
              value={newText}
              disabled={submitting}
              onChange={(e) => {
                setNewText(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              className="flex-1 p-2.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] placeholder:text-[#5B6B62]/65 focus:outline-none focus:border-[#0B5D3B] resize-none"
            />
            <button
              type="submit"
              disabled={submitting || !newText.trim()}
              aria-label={bi('মন্তব্য পাঠান', 'Send comment')}
              className="w-11 h-11 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
