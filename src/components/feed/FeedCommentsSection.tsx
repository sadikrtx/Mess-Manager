import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CornerDownRight,
  Edit3,
  Flag,
  Loader2,
  MessageCircle,
  Send,
  Trash2,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import {
  buildCommentTree,
  FEED_CONSTRAINTS,
  validateFeedCommentInput,
  type FeedAuthorRole,
  type FeedComment,
  type FeedTargetType,
} from '../../lib/feedEngine';
import {
  createFeedComment,
  editFeedComment,
  softDeleteFeedComment,
  subscribeFeedComments,
} from '../../lib/feedService';

interface FeedCommentsSectionProps {
  targetType: FeedTargetType;
  targetId: string;
  postOwnerUid: string;
  currentUser: {
    uid: string;
    name: string;
    role: FeedAuthorRole;
    messName: string | null;
  } | null;
  onReportComment: (comment: FeedComment) => void;
  onCountChange?: (count: number) => void;
}

function formatRelTime(ms: number, lang: 'bn' | 'en'): string {
  if (!ms) return '';
  const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60000));
  if (diffMin < 1) return lang === 'en' ? 'Just now' : 'এইমাত্র';
  if (diffMin < 60) return lang === 'en' ? `${diffMin}m ago` : `${diffMin} মি. আগে`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return lang === 'en' ? `${diffHr}h ago` : `${diffHr} ঘ. আগে`;
  const diffDay = Math.floor(diffHr / 24);
  return lang === 'en' ? `${diffDay}d ago` : `${diffDay} দিন আগে`;
}

export const FeedCommentsSection: React.FC<FeedCommentsSectionProps> = ({
  targetType,
  targetId,
  postOwnerUid,
  currentUser,
  onReportComment,
  onCountChange,
}) => {
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();

  const [comments, setComments] = useState<FeedComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [newText, setNewText] = useState('');
  const [replyTo, setReplyTo] = useState<FeedComment | null>(null);
  const [replyText, setReplyText] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const onCountChangeRef = useRef(onCountChange);
  const lastReportedCountRef = useRef<number | null>(null);

  useEffect(() => {
    onCountChangeRef.current = onCountChange;
  }, [onCountChange]);

  useEffect(() => {
    setLoading(true);
    setErrorMsg(null);
    lastReportedCountRef.current = null;
    const unsub = subscribeFeedComments(
      targetType,
      targetId,
      (list) => {
        setComments(list);
        setLoading(false);
        const visibleCount = list.filter((c) => !c.deleted && !c.hidden).length;
        if (lastReportedCountRef.current !== visibleCount) {
          lastReportedCountRef.current = visibleCount;
          onCountChangeRef.current?.(visibleCount);
        }
      },
      () => {
        setLoading(false);
      }
    );
    return () => unsub();
  }, [targetType, targetId]);

  const tree = useMemo(
    () => buildCommentTree(comments.filter((c) => !c.hidden)),
    [comments]
  );

  const visibleCount = useMemo(
    () => comments.filter((c) => !c.deleted && !c.hidden).length,
    [comments]
  );

  const handleCreate = async (parentId: string | null) => {
    if (!currentUser || busy) return;
    const text = parentId ? replyText : newText;
    const validationErr = validateFeedCommentInput(text, lang);
    if (validationErr) {
      setErrorMsg(validationErr);
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(
          () => reject(new Error('REQUEST_TIMEOUT')),
          15000
        );
        createFeedComment({
          targetType,
          targetId,
          postOwnerUid,
          parentId,
          authorUid: currentUser.uid,
          authorName: currentUser.name,
          authorRole: currentUser.role,
          authorMessName:
            currentUser.role === 'manager' ? currentUser.messName : null,
          text,
        }).then(
          () => {
            window.clearTimeout(timer);
            resolve();
          },
          (err) => {
            window.clearTimeout(timer);
            reject(err);
          }
        );
      });
      if (parentId) {
        setReplyTo(null);
        setReplyText('');
      } else {
        setNewText('');
      }
      showToast(bi('মন্তব্য যুক্ত হয়েছে', 'Comment posted'));
    } catch (err) {
      console.error('Create comment failed:', err);
      const isTimeout = err instanceof Error && err.message === 'REQUEST_TIMEOUT';
      setErrorMsg(
        isTimeout
          ? bi(
              'সার্ভার সাড়া দিতে দেরি করছে। আবার চেষ্টা করুন।',
              'Server took too long. Please try again.'
            )
          : bi(
              'মন্তব্য পাঠানো যায়নি। আবার চেষ্টা করুন।',
              'Could not post comment. Try again.'
            )
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (commentId: string) => {
    if (busy) return;
    const validationErr = validateFeedCommentInput(editText, lang);
    if (validationErr) {
      setErrorMsg(validationErr);
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await editFeedComment(commentId, editText);
      setEditingId(null);
      setEditText('');
      showToast(bi('মন্তব্য আপডেট হয়েছে', 'Comment updated'));
    } catch (err) {
      console.error('Edit comment failed:', err);
      setErrorMsg(
        bi('মন্তব্য এডিট করা যায়নি।', 'Could not update comment.')
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (commentId: string) => {
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await softDeleteFeedComment(commentId);
      setConfirmDeleteId(null);
      showToast(bi('মন্তব্য মুছে ফেলা হয়েছে', 'Comment deleted'));
    } catch (err) {
      console.error('Delete comment failed:', err);
      setErrorMsg(
        bi('মন্তব্য মুছে ফেলা যায়নি।', 'Could not delete comment.')
      );
    } finally {
      setBusy(false);
    }
  };

  const renderSingleComment = (comment: FeedComment, isReply = false) => {
    const isAuthor = Boolean(currentUser && currentUser.uid === comment.authorUid);
    const isPostOwner = Boolean(currentUser && currentUser.uid === postOwnerUid);
    const canDelete = !comment.deleted && (isAuthor || isPostOwner);
    const isEditing = editingId === comment.id;

    return (
      <div
        key={comment.id}
        className={`rounded-xl border border-[#E3E9E4] p-3 ${
          isReply ? 'bg-[#F7F8F5] ml-5 sm:ml-7' : 'bg-white'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-bold text-[#14201A]">{comment.authorName}</span>
            {comment.authorRole === 'manager' && comment.authorMessName && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[#EAF4EE] text-[#0B5D3B] px-1.5 py-0.5 text-[10px] font-bold">
                <Building2 className="w-2.5 h-2.5" />
                <span>
                  {comment.authorMessName} • {bi('ম্যানেজার', 'Manager')}
                </span>
              </span>
            )}
            <span className="text-[11px] text-[#5B6B62] tabular-nums">
              {formatRelTime(comment.createdAtMs, lang)}
            </span>
          </div>

          {!comment.deleted && currentUser && (
            <div className="flex items-center gap-1 shrink-0">
              {isAuthor && !isEditing && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(comment.id);
                    setEditText(comment.text);
                    setErrorMsg(null);
                  }}
                  aria-label={bi('এডিট', 'Edit')}
                  className="p-1 text-[#5B6B62] hover:text-[#0B5D3B] cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              )}
              {canDelete && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(comment.id)}
                  aria-label={bi('মুছুন', 'Delete')}
                  className="p-1 text-[#5B6B62] hover:text-[#DC2626] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              {!isAuthor && (
                <button
                  type="button"
                  onClick={() => onReportComment(comment)}
                  aria-label={bi('রিপোর্ট', 'Report')}
                  className="p-1 text-[#5B6B62] hover:text-[#DC2626] cursor-pointer"
                >
                  <Flag className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {comment.deleted ? (
          <p className="mt-1.5 text-xs italic text-[#5B6B62]">
            {bi('মন্তব্যটি মুছে ফেলা হয়েছে।', 'This comment was deleted.')}
          </p>
        ) : isEditing ? (
          <div className="mt-2 space-y-2">
            <textarea
              rows={2}
              maxLength={FEED_CONSTRAINTS.COMMENT_MAX}
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              className="w-full rounded-xl border border-[#E3E9E4] bg-white px-3 py-2 text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveEdit(comment.id)}
                className="px-3 py-1.5 rounded-lg bg-[#0B5D3B] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {bi('সেভ', 'Save')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setEditText('');
                }}
                className="px-3 py-1.5 rounded-lg border border-[#E3E9E4] text-xs font-semibold text-[#5B6B62] cursor-pointer"
              >
                {bi('বাতিল', 'Cancel')}
              </button>
            </div>
          </div>
        ) : (
          <p className="mt-1.5 text-sm text-[#14201A] whitespace-pre-line break-words">
            {comment.text}
          </p>
        )}

        {confirmDeleteId === comment.id && (
          <div className="mt-2 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/20 px-3 py-2 flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#DC2626]">
              {bi('মন্তব্যটি মুছে ফেলবেন?', 'Delete this comment?')}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDelete(comment.id)}
                className="px-2.5 py-1 rounded-md bg-[#DC2626] text-white font-bold cursor-pointer"
              >
                {bi('হ্যাঁ', 'Delete')}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-2.5 py-1 rounded-md bg-white border border-[#E3E9E4] text-[#14201A] font-semibold cursor-pointer"
              >
                {bi('না', 'Cancel')}
              </button>
            </div>
          </div>
        )}

        {!comment.deleted && !isReply && currentUser && (
          <div className="mt-2">
            <button
              type="button"
              onClick={() => {
                setReplyTo(replyTo?.id === comment.id ? null : comment);
                setReplyText('');
                setErrorMsg(null);
              }}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#0B5D3B] hover:underline cursor-pointer"
            >
              <CornerDownRight className="w-3.5 h-3.5" />
              <span>{bi('উত্তর দিন', 'Reply')}</span>
            </button>
          </div>
        )}

        {replyTo?.id === comment.id && (
          <div className="mt-2.5 flex items-start gap-2">
            <input
              type="text"
              value={replyText}
              maxLength={FEED_CONSTRAINTS.COMMENT_MAX}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder={bi(
                `${comment.authorName}-কে উত্তর লিখুন...`,
                `Reply to ${comment.authorName}...`
              )}
              className="flex-1 min-h-[40px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreate(comment.id)}
              className="min-h-[40px] px-3 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-bold text-[#14201A] inline-flex items-center gap-1.5 tabular-nums">
          <MessageCircle className="w-4 h-4 text-[#0B5D3B]" />
          <span>
            {bi(`মন্তব্য ও আলোচনা (${visibleCount})`, `Comments (${visibleCount})`)}
          </span>
        </h4>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-2.5 text-xs text-[#DC2626] flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {currentUser ? (
        <div className="flex items-start gap-2">
          <textarea
            rows={2}
            value={newText}
            maxLength={FEED_CONSTRAINTS.COMMENT_MAX}
            onChange={(e) => setNewText(e.target.value)}
            placeholder={bi(
              'প্রশ্ন বা মন্তব্য লিখুন (ফোন নম্বর দেবেন না)...',
              'Write a comment (no phone numbers)...'
            )}
            className="flex-1 rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3.5 py-2.5 text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
          />
          <button
            type="button"
            disabled={busy || !newText.trim()}
            onClick={() => void handleCreate(null)}
            className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span>{bi('পাঠান', 'Post')}</span>
          </button>
        </div>
      ) : (
        <p className="text-xs text-[#5B6B62]">
          {bi('মন্তব্য করতে লগইন করুন।', 'Sign in to comment.')}
        </p>
      )}

      {loading ? (
        <div className="space-y-2 animate-pulse">
          <div className="h-16 rounded-xl bg-[#F1F5F2]" />
          <div className="h-16 rounded-xl bg-[#F1F5F2]" />
        </div>
      ) : tree.length === 0 ? (
        <p className="text-xs text-[#5B6B62] py-2">
          {bi('এখনো কোনো মন্তব্য নেই। প্রথম মন্তব্য করুন!', 'No comments yet. Be the first!')}
        </p>
      ) : (
        <div className="space-y-2.5">
          {tree.map((node) => (
            <div key={node.id} className="space-y-2">
              {renderSingleComment(node, false)}
              {node.replies.map((reply) => renderSingleComment(reply, true))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
