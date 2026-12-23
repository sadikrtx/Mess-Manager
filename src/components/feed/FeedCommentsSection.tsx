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
    const initial = (comment.authorName || 'U').trim().slice(0, 1).toUpperCase();

    return (
      <div
        key={comment.id}
        className={`flex items-start gap-2 ${isReply ? 'pl-9 sm:pl-11' : ''}`}
      >
        <span
          aria-hidden="true"
          className={`rounded-full font-bold flex items-center justify-center shrink-0 mt-0.5 ${
            isReply ? 'w-7 h-7 text-[11px]' : 'w-8 h-8 text-xs'
          } ${
            comment.authorRole === 'manager'
              ? 'bg-[#0B5D3B] text-white'
              : 'bg-[#EAF4EE] dark:bg-[#0B3D2A] text-[#0B5D3B] dark:text-[#6EE7B7]'
          }`}
        >
          {initial}
        </span>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="rounded-2xl bg-[#F2F5F3] dark:bg-[#1E2A23] px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
              <span className="font-bold text-[#14201A] dark:text-[#EDF3EF]">
                {comment.authorName}
              </span>
              {comment.authorRole === 'manager' && comment.authorMessName && (
                <>
                  <span aria-hidden="true" className="text-[#5B6B62] dark:text-[#A7B8AE]">·</span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">
                    <Building2 className="w-3 h-3 shrink-0" />
                    <span className="truncate max-w-[160px]">{comment.authorMessName}</span>
                  </span>
                </>
              )}
            </div>

            {comment.deleted ? (
              <p className="mt-1 text-xs italic text-[#5B6B62] dark:text-[#A7B8AE]">
                {bi('মন্তব্যটি মুছে ফেলা হয়েছে।', 'This comment was deleted.')}
              </p>
            ) : isEditing ? (
              <div className="mt-2 space-y-2">
                <textarea
                  rows={2}
                  maxLength={FEED_CONSTRAINTS.COMMENT_MAX}
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  className="w-full rounded-2xl border border-[#E3E9E4] dark:border-[#2A3830] bg-white dark:bg-[#17211C] px-3 py-2 text-sm text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/30"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSaveEdit(comment.id)}
                    className="min-h-[38px] px-4 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {bi('সেভ', 'Save')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(null);
                      setEditText('');
                    }}
                    className="min-h-[38px] px-3.5 rounded-xl border border-[#E3E9E4] dark:border-[#2A3830] bg-white dark:bg-[#17211C] text-xs font-semibold text-[#5B6B62] dark:text-[#A7B8AE] whitespace-nowrap cursor-pointer"
                  >
                    {bi('বাতিল', 'Cancel')}
                  </button>
                </div>
              </div>
            ) : (
              <p className="mt-1 text-[14px] leading-relaxed text-[#14201A] dark:text-[#EDF3EF] whitespace-pre-line break-words">
                {comment.text}
              </p>
            )}
          </div>

          {/* Quiet Facebook-style inline action links under bubble */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-2 text-xs">
            <span className="text-[11px] font-medium text-[#5B6B62] dark:text-[#A7B8AE] tabular-nums">
              {formatRelTime(comment.createdAtMs, lang)}
            </span>

            {!comment.deleted && !isReply && currentUser && (
              <button
                type="button"
                onClick={() => {
                  setReplyTo(replyTo?.id === comment.id ? null : comment);
                  setReplyText('');
                  setErrorMsg(null);
                }}
                className="min-h-[32px] inline-flex items-center gap-1 font-bold text-[#5B6B62] dark:text-[#A7B8AE] hover:text-[#0B5D3B] dark:hover:text-[#6EE7B7] whitespace-nowrap cursor-pointer"
              >
                <CornerDownRight className="w-3 h-3" />
                <span>{bi('উত্তর', 'Reply')}</span>
              </button>
            )}

            {!comment.deleted && currentUser && isAuthor && !isEditing && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(comment.id);
                  setEditText(comment.text);
                  setErrorMsg(null);
                }}
                className="min-h-[32px] inline-flex items-center gap-1 font-semibold text-[#5B6B62] dark:text-[#A7B8AE] hover:text-[#0B5D3B] dark:hover:text-[#6EE7B7] whitespace-nowrap cursor-pointer"
              >
                <Edit3 className="w-3 h-3" />
                <span>{bi('এডিট', 'Edit')}</span>
              </button>
            )}

            {canDelete && (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(comment.id)}
                className="min-h-[32px] inline-flex items-center gap-1 font-semibold text-[#5B6B62] dark:text-[#A7B8AE] hover:text-[#DC2626] dark:hover:text-[#F87171] whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>{bi('মুছুন', 'Delete')}</span>
              </button>
            )}

            {!comment.deleted && currentUser && !isAuthor && (
              <button
                type="button"
                onClick={() => onReportComment(comment)}
                className="min-h-[32px] inline-flex items-center gap-1 font-semibold text-[#5B6B62] dark:text-[#A7B8AE] hover:text-[#DC2626] dark:hover:text-[#F87171] whitespace-nowrap cursor-pointer"
              >
                <Flag className="w-3 h-3" />
                <span>{bi('রিপোর্ট', 'Report')}</span>
              </button>
            )}
          </div>

          {confirmDeleteId === comment.id && (
            <div className="rounded-xl bg-[#FEF2F2] dark:bg-red-950/30 border border-[#DC2626]/20 px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#DC2626] dark:text-[#F87171]">
                {bi('মন্তব্যটি মুছে ফেলবেন?', 'Delete this comment?')}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDelete(comment.id)}
                  className="min-h-[34px] px-3 rounded-lg bg-[#DC2626] text-white font-bold whitespace-nowrap cursor-pointer"
                >
                  {bi('হ্যাঁ', 'Delete')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="min-h-[34px] px-3 rounded-lg bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-[#14201A] dark:text-[#EDF3EF] font-semibold whitespace-nowrap cursor-pointer"
                >
                  {bi('না', 'Cancel')}
                </button>
              </div>
            </div>
          )}

          {replyTo?.id === comment.id && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleCreate(comment.id);
              }}
              className="pt-1 flex items-center gap-2"
            >
              <input
                type="text"
                value={replyText}
                maxLength={FEED_CONSTRAINTS.COMMENT_MAX}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={bi(
                  `${comment.authorName}-কে উত্তর লিখুন...`,
                  `Reply to ${comment.authorName}...`
                )}
                className="flex-1 min-h-[44px] rounded-full border border-[#E3E9E4] dark:border-[#2A3830] bg-white dark:bg-[#1E2A23] px-4 text-sm text-[#14201A] dark:text-[#EDF3EF] placeholder-[#5B6B62] dark:placeholder-[#7D9186] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/30"
              />
              <button
                type="submit"
                disabled={busy || !replyText.trim()}
                aria-label={bi('উত্তর পাঠান', 'Send reply')}
                className="w-11 h-11 rounded-full bg-[#0B5D3B] hover:bg-[#063D27] text-white flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-45 transition-colors"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  };

  const myInitial = (currentUser?.name || 'U').trim().slice(0, 1).toUpperCase();

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold text-[#5B6B62] dark:text-[#A7B8AE] inline-flex items-center gap-1.5 tabular-nums">
          <MessageCircle className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
          <span>
            {bi(`মন্তব্য ও আলোচনা (${visibleCount})`, `Comments (${visibleCount})`)}
          </span>
        </h4>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl bg-[#FEF2F2] dark:bg-red-950/30 border border-[#DC2626]/20 p-2.5 text-xs text-[#DC2626] dark:text-[#F87171] flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {currentUser ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleCreate(null);
          }}
          className="flex items-center gap-2"
        >
          <span
            aria-hidden="true"
            className="w-8 h-8 rounded-full bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white font-bold text-xs flex items-center justify-center shrink-0"
          >
            {myInitial}
          </span>
          <input
            type="text"
            value={newText}
            maxLength={FEED_CONSTRAINTS.COMMENT_MAX}
            onChange={(e) => setNewText(e.target.value)}
            placeholder={bi(
              'মন্তব্য লিখুন (ফোন নম্বর দেবেন না)...',
              'Write a comment (no phone numbers)...'
            )}
            className="flex-1 min-h-[44px] rounded-full border border-[#E3E9E4] dark:border-[#2A3830] bg-white dark:bg-[#1E2A23] px-4 text-sm text-[#14201A] dark:text-[#EDF3EF] placeholder-[#5B6B62] dark:placeholder-[#7D9186] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/30"
          />
          <button
            type="submit"
            disabled={busy || !newText.trim()}
            aria-label={bi('পাঠান', 'Post')}
            className="w-11 h-11 rounded-full bg-[#0B5D3B] hover:bg-[#063D27] text-white flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-45 transition-colors"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </form>
      ) : (
        <p className="text-xs text-[#5B6B62] dark:text-[#A7B8AE]">
          {bi('মন্তব্য করতে লগইন করুন।', 'Sign in to comment.')}
        </p>
      )}

      {loading ? (
        <div className="space-y-2.5 animate-pulse">
          {[0, 1].map((i) => (
            <div key={i} className="flex items-start gap-2">
              <div className="w-8 h-8 rounded-full bg-[#EAF4EE] dark:bg-[#0B3D2A] shrink-0" />
              <div className="flex-1 h-14 rounded-2xl bg-[#F2F5F3] dark:bg-[#1E2A23]" />
            </div>
          ))}
        </div>
      ) : tree.length === 0 ? (
        <p className="text-xs text-[#5B6B62] dark:text-[#A7B8AE] py-1">
          {bi('এখনো কোনো মন্তব্য নেই। প্রথম মন্তব্য করুন!', 'No comments yet. Be the first!')}
        </p>
      ) : (
        <div className="space-y-3">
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
