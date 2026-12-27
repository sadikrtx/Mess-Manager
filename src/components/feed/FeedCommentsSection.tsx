import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEscapeKey, useModalBodyLock } from './modalUtils';
import {
  BadgeCheck,
  Building2,
  CornerDownRight,
  Flag,
  Loader2,
  LogIn,
  Pencil,
  Send,
  Shield,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import {
  FEED_CONSTRAINTS,
  buildCommentTree,
  formatFeedRelativeTime,
  type FeedAuthorRole,
  type FeedComment,
  type FeedTargetType,
} from '../../lib/feedEngine';
import {
  createFeedComment,
  editFeedComment,
  softDeleteFeedComment,
  subscribeFeedComments,
  toggleCommentLike,
} from '../../lib/feedService';

interface FeedCommentsSectionProps {
  targetType: FeedTargetType;
  targetId: string;
  postOwnerUid: string;
  postTitle?: string;
  currentUid: string | null;
  currentName: string;
  currentRole: FeedAuthorRole;
  currentMessName?: string | null;
  isFeedBanned?: boolean;
  commentLikeCountsById?: Record<string, number>;
  myLikedCommentIds?: Set<string>;
  onRequireSignIn?: () => void;
  onOpenProfile?: (uid: string, name: string, subtitle?: string | null) => void;
  onReportComment?: (comment: FeedComment) => void;
  onCountChange?: (count: number) => void;
  onClose?: () => void;
  embedded?: boolean;
  focusInputSignal?: number;
}

export const FeedCommentsSection: React.FC<FeedCommentsSectionProps> = ({
  targetType,
  targetId,
  postOwnerUid,
  postTitle,
  currentUid,
  currentName,
  currentRole,
  currentMessName = null,
  isFeedBanned = false,
  commentLikeCountsById = {},
  myLikedCommentIds,
  onRequireSignIn,
  onOpenProfile,
  onReportComment,
  onCountChange,
  onClose,
  embedded = false,
  focusInputSignal = 0,
}) => {
  const { lang, bi } = usePreferences();
  const bn = lang !== 'en';
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [comments, setComments] = useState<FeedComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<FeedComment | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [likingIds, setLikingIds] = useState<Record<string, boolean>>({});
  const [optimisticLikes, setOptimisticLikes] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    const unsub = subscribeFeedComments(
      targetType,
      targetId,
      (list) => {
        setComments(list);
        setLoading(false);
        const visibleCount = list.filter((c) => !c.deleted && !c.hidden).length;
        onCountChange?.(visibleCount);
      },
      () => {
        setLoading(false);
      }
    );
    return () => unsub();
  }, [targetType, targetId, onCountChange]);

  useModalBodyLock(!embedded);
  useEscapeKey(!embedded, () => onClose?.());

  useEffect(() => {
    if (focusInputSignal > 0 && currentUid) {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [focusInputSignal, currentUid]);

  const threads = useMemo(() => buildCommentTree(comments), [comments]);
  const totalVisibleCount = useMemo(
    () => comments.filter((c) => !c.deleted && !c.hidden).length,
    [comments]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUid) {
      onRequireSignIn?.();
      return;
    }
    if (isFeedBanned) {
      setError(
        bi(
          'আপনার মন্তব্য করার অনুমতি সাময়িকভাবে বন্ধ আছে।',
          'Your commenting access is temporarily paused.'
        )
      );
      return;
    }
    const clean = text.trim();
    if (!clean) return;
    setSubmitting(true);
    setError('');
    try {
      await createFeedComment({
        targetType,
        targetId,
        postOwnerUid,
        parentId: replyTo ? replyTo.parentId || replyTo.id : null,
        authorUid: currentUid,
        authorName: currentName,
        authorRole: currentRole,
        authorMessName: currentMessName,
        text: clean,
      });
      setText('');
      setReplyTo(null);
    } catch (err) {
      console.error('createFeedComment error:', err);
      setError(bi('মন্তব্য পাঠানো যায়নি।', 'Could not post comment.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleCommentLike = async (commentId: string) => {
    if (!currentUid) {
      onRequireSignIn?.();
      return;
    }
    if (likingIds[commentId]) return;
    const serverLiked = Boolean(myLikedCommentIds?.has(commentId));
    const currentLiked =
      optimisticLikes[commentId] !== undefined ? optimisticLikes[commentId] : serverLiked;
    const nextLiked = !currentLiked;

    setLikingIds((prev) => ({ ...prev, [commentId]: true }));
    setOptimisticLikes((prev) => ({ ...prev, [commentId]: nextLiked }));
    try {
      await toggleCommentLike({
        uid: currentUid,
        commentId,
        currentlyLiked: currentLiked,
      });
    } catch {
      setOptimisticLikes((prev) => ({ ...prev, [commentId]: currentLiked }));
      setError(bi('লাইক আপডেট করা যায়নি।', 'Could not update like.'));
    } finally {
      setLikingIds((prev) => {
        const next = { ...prev };
        delete next[commentId];
        return next;
      });
      setOptimisticLikes((prev) => {
        const next = { ...prev };
        delete next[commentId];
        return next;
      });
    }
  };

  const handleSaveEdit = async (commentId: string) => {
    const clean = editText.trim();
    if (!clean) return;
    setSubmitting(true);
    try {
      await editFeedComment(commentId, clean);
      setEditingId(null);
      setEditText('');
    } catch {
      setError(bi('আপডেট করা যায়নি।', 'Could not update comment.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (commentId: string) => {
    try {
      await softDeleteFeedComment(commentId);
    } catch {
      setError(bi('মুছে ফেলা যায়নি।', 'Could not delete comment.'));
    }
  };

  const renderComment = (comment: FeedComment, isReply = false) => {
    const initial = (comment.authorName || 'U').trim().slice(0, 1).toUpperCase();
    const isAuthor = currentUid === comment.authorUid;
    const isPostOwner = currentUid === postOwnerUid;
    const canDelete = !comment.deleted && !comment.hidden && (isAuthor || isPostOwner);
    const canEdit = !comment.deleted && !comment.hidden && isAuthor;
    const isEditing = editingId === comment.id;
    const timeLabel = formatFeedRelativeTime(comment.createdAtMs, lang);

    const serverLiked = Boolean(myLikedCommentIds?.has(comment.id));
    const isLiked =
      optimisticLikes[comment.id] !== undefined ? optimisticLikes[comment.id] : serverLiked;
    const serverCount = commentLikeCountsById[comment.id] ?? 0;
    const displayLikeCount = Math.max(
      0,
      serverCount +
        (optimisticLikes[comment.id] === undefined
          ? 0
          : optimisticLikes[comment.id] === serverLiked
          ? 0
          : optimisticLikes[comment.id]
          ? 1
          : -1)
    );

    return (
      <div
        key={comment.id}
        className={`flex items-start gap-2.5 ${isReply ? 'ml-9 mt-2.5' : ''}`}
      >
        <button
          type="button"
          onClick={() => {
            if (!comment.deleted) {
              onOpenProfile?.(comment.authorUid, comment.authorName, comment.authorMessName);
            }
          }}
          className={`${
            isReply ? 'w-7 h-7 text-[11px]' : 'w-9 h-9 text-xs'
          } rounded-full bg-[#EAF4EE] dark:bg-[#1E3328] text-[#0B5D3B] dark:text-[#6EE7B7] font-bold flex items-center justify-center shrink-0 mt-0.5 cursor-pointer`}
        >
          {initial}
        </button>

        <div className="min-w-0 flex-1">
          {comment.deleted ? (
            <div className="inline-block rounded-2xl bg-[#F2F4F2] dark:bg-[#202B25] px-3 py-1.5 text-xs italic text-[#788880]">
              {bi('এই মন্তব্যটি মুছে ফেলা হয়েছে।', 'This comment was deleted.')}
            </div>
          ) : comment.hidden ? (
            <div className="inline-block rounded-2xl bg-[#FEF2F2] dark:bg-[#311618] px-3 py-1.5 text-xs italic text-[#B91C1C] dark:text-[#FCA5A5]">
              {bi('মডারেশনের কারণে মন্তব্যটি লুকানো হয়েছে।', 'Comment hidden by moderation.')}
            </div>
          ) : isEditing ? (
            <div className="space-y-1.5">
              <textarea
                rows={2}
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                maxLength={FEED_CONSTRAINTS.COMMENT_MAX}
                className="w-full px-3 py-2 rounded-2xl bg-white dark:bg-[#101814] border border-[#0B5D3B] text-xs text-[#14201A] dark:text-[#EDF3EF] focus:outline-none"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSaveEdit(comment.id)}
                  className="px-3 py-1 rounded-lg bg-[#0B5D3B] text-white text-[11px] font-bold cursor-pointer"
                >
                  {bi('সংরক্ষণ', 'Save')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    setEditText('');
                  }}
                  className="px-3 py-1 rounded-lg bg-[#E3E9E4] dark:bg-[#24322B] text-[#14201A] dark:text-[#EDF3EF] text-[11px] font-semibold cursor-pointer"
                >
                  {bi('বাতিল', 'Cancel')}
                </button>
              </div>
            </div>
          ) : (
            <div className="inline-block max-w-full rounded-2xl bg-[#F2F4F2] dark:bg-[#202B25] px-3.5 py-2">
              <div className="flex items-center gap-1 flex-wrap">
                <button
                  type="button"
                  onClick={() =>
                    onOpenProfile?.(
                      comment.authorUid,
                      comment.authorName,
                      comment.authorMessName
                    )
                  }
                  className="text-xs font-bold text-[#14201A] dark:text-[#EDF3EF] hover:underline cursor-pointer"
                >
                  {comment.authorName}
                </button>
                {comment.authorRole === 'admin' && (
                  <Shield className="w-3 h-3 text-[#F97316] shrink-0" />
                )}
                {comment.authorRole === 'manager' && (
                  <BadgeCheck className="w-3 h-3 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                )}
                {comment.authorMessName && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                    <Building2 className="w-2.5 h-2.5" />
                    <span>{comment.authorMessName}</span>
                  </span>
                )}
              </div>
              <p className="text-[13.5px] text-[#14201A] dark:text-[#E7EFEA] leading-snug whitespace-pre-wrap break-words mt-0.5">
                {comment.text}
              </p>
            </div>
          )}

          {!comment.deleted && !comment.hidden && !isEditing && (
            <div className="flex items-center gap-3 px-2 mt-1 text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] flex-wrap">
              {timeLabel && <span className="tabular-nums font-normal">{timeLabel}</span>}

              <button
                type="button"
                disabled={Boolean(likingIds[comment.id])}
                onClick={() => handleToggleCommentLike(comment.id)}
                className={`inline-flex items-center gap-1 hover:underline cursor-pointer tabular-nums transition-colors ${
                  isLiked
                    ? 'text-[#0B5D3B] dark:text-[#6EE7B7] font-extrabold'
                    : 'hover:text-[#0B5D3B] dark:hover:text-[#6EE7B7]'
                }`}
              >
                <ThumbsUp className={`w-3 h-3 ${isLiked ? 'fill-current' : ''}`} />
                <span>{bi('লাইক', 'Like')}</span>
                {displayLikeCount > 0 && <span>({displayLikeCount})</span>}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!currentUid) {
                    onRequireSignIn?.();
                    return;
                  }
                  setReplyTo(comment);
                  window.setTimeout(() => inputRef.current?.focus(), 60);
                }}
                className="hover:text-[#0B5D3B] dark:hover:text-[#6EE7B7] hover:underline cursor-pointer inline-flex items-center gap-0.5 min-h-[28px]"
              >
                {isReply && <CornerDownRight className="w-3 h-3" />}
                <span>{bi('রিপ্লাই', 'Reply')}</span>
              </button>

              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(comment.id);
                    setEditText(comment.text);
                  }}
                  className="hover:text-[#0B5D3B] dark:hover:text-[#6EE7B7] hover:underline cursor-pointer inline-flex items-center gap-0.5"
                >
                  <Pencil className="w-2.5 h-2.5" />
                  <span>{bi('এডিট', 'Edit')}</span>
                </button>
              )}

              {canDelete && (
                <button
                  type="button"
                  onClick={() => handleDelete(comment.id)}
                  className="hover:text-[#DC2626] hover:underline cursor-pointer inline-flex items-center gap-0.5"
                >
                  <Trash2 className="w-2.5 h-2.5" />
                  <span>{bi('মুছুন', 'Delete')}</span>
                </button>
              )}

              {currentUid && !isAuthor && onReportComment && (
                <button
                  type="button"
                  onClick={() => onReportComment(comment)}
                  className="hover:text-[#DC2626] hover:underline cursor-pointer inline-flex items-center gap-0.5"
                >
                  <Flag className="w-2.5 h-2.5" />
                  <span>{bi('রিপোর্ট', 'Report')}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const threadContent = (
    <>
      {loading ? (
        <div className="py-8 flex items-center justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
        </div>
      ) : threads.length === 0 ? (
        <div className="py-8 text-center space-y-1">
          <p className="text-sm font-bold text-[#14201A] dark:text-[#EDF3EF]">
            {bi('এখনো কোনো মন্তব্য নেই', 'No comments yet')}
          </p>
          <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
            {bi('প্রথম মন্তব্যটি আপনিই করুন।', 'Be the first to share your thoughts.')}
          </p>
        </div>
      ) : (
        threads.map((node) => (
          <div key={node.id}>
            {renderComment(node, false)}
            {node.replies.map((reply) => renderComment(reply, true))}
          </div>
        ))
      )}
    </>
  );

  const composerContent = (
    <>
      {replyTo && (
        <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] bg-[#EAF4EE] dark:bg-[#193024] rounded-lg px-2.5 py-1.5">
          <span className="truncate">
            {bi(
              `${replyTo.authorName}-কে রিপ্লাই দিচ্ছেন`,
              `Replying to ${replyTo.authorName}`
            )}
          </span>
          <button
            type="button"
            onClick={() => setReplyTo(null)}
            className="p-0.5 cursor-pointer"
            aria-label={bi('বাতিল', 'Cancel reply')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {error && (
        <p className="text-[11px] text-[#DC2626] dark:text-[#FCA5A5] mb-1.5 font-medium">
          {error}
        </p>
      )}

      {currentUid ? (
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-full bg-[#0B5D3B] text-white text-xs font-bold flex items-center justify-center shrink-0">
            {(currentName || 'U').trim().slice(0, 1).toUpperCase()}
          </div>
          <input
            ref={inputRef}
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={FEED_CONSTRAINTS.COMMENT_MAX}
            placeholder={
              replyTo
                ? bi('রিপ্লাই লিখুন…', 'Write a reply…')
                : bn
                ? 'একটি মন্তব্য লিখুন…'
                : 'Write a comment…'
            }
            className="flex-1 min-w-0 min-h-[44px] px-4 rounded-full bg-[#F2F4F2] dark:bg-[#202B25] text-[13.5px] text-[#14201A] dark:text-[#EDF3EF] placeholder:text-[#788880] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
          />
          <button
            type="submit"
            disabled={submitting || !text.trim()}
            aria-label={bi('মন্তব্য পাঠান', 'Send comment')}
            className="w-11 h-11 rounded-full bg-[#0B5D3B] hover:bg-[#063D27] disabled:opacity-40 text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
          </button>
        </form>
      ) : (
        <div className="flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => onRequireSignIn?.()}
            className="flex-1 min-w-0 min-h-[44px] px-4 rounded-full bg-[#F2F4F2] dark:bg-[#202B25] hover:bg-[#E7ECE8] dark:hover:bg-[#293830] text-left text-xs sm:text-[13px] font-medium text-[#5B6B62] dark:text-[#9CB0A5] truncate cursor-pointer transition-colors"
          >
            {bi('মন্তব্য লিখতে সাইন ইন করুন…', 'Sign in to write a comment…')}
          </button>
          <button
            type="button"
            onClick={() => onRequireSignIn?.()}
            className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>{bi('সাইন ইন', 'Sign in')}</span>
          </button>
        </div>
      )}
    </>
  );

  if (embedded) {
    return (
      <div className="border-t border-[#E3E9E4] dark:border-[#2A3830]">
        <div className="px-4 pt-3 pb-1 flex items-center justify-between gap-2">
          <h4 className="text-xs font-extrabold text-[#14201A] dark:text-[#EDF3EF] tabular-nums">
            {bi(
              `মন্তব্যসমূহ (${totalVisibleCount})`,
              `Comments (${totalVisibleCount})`
            )}
          </h4>
          {!currentUid && totalVisibleCount > 0 && (
            <span className="text-[11px] font-medium text-[#5B6B62] dark:text-[#9CB0A5]">
              {bi('সব মন্তব্য পড়ুন', 'Readable without login')}
            </span>
          )}
        </div>
        <div className="px-4 py-3 space-y-3.5 bg-[#FAFBF9] dark:bg-[#141D18]">
          {threadContent}
        </div>
        <div className="px-4 py-3 border-t border-[#E3E9E4] dark:border-[#2A3830] bg-white dark:bg-[#17211C]">
          {composerContent}
        </div>
      </div>
    );
  }

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={bi('মন্তব্যসমূহ', 'Comments')}
      className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center bg-[#14201A]/65 backdrop-blur-[2px] p-0 sm:p-4 pt-[calc(var(--env-bar-height)+3.75rem)] sm:pt-[calc(var(--env-bar-height)+4.5rem)]"
      onClick={() => onClose?.()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full h-[calc(100dvh-var(--env-bar-height)-3.75rem)] sm:h-auto sm:max-h-[calc(100dvh-var(--env-bar-height)-5.5rem)] sm:max-w-[580px] rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#17211C] border-0 sm:border border-[#E3E9E4] dark:border-[#2A3830] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 px-4 py-3 border-b border-[#E3E9E4] dark:border-[#2A3830] flex items-center justify-between gap-2 bg-white dark:bg-[#17211C]">
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-[#14201A] dark:text-[#EDF3EF] truncate tabular-nums">
              {bi(
                `মন্তব্য (${totalVisibleCount}) · রিপ্লাইসহ`,
                `Comments (${totalVisibleCount}) · incl. replies`
              )}
            </h3>
            {postTitle && (
              <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] truncate mt-0.5">
                {postTitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onClose?.()}
            aria-label={bi('বন্ধ করুন', 'Close')}
            className="w-10 h-10 rounded-full bg-[#F2F4F2] dark:bg-[#223029] hover:bg-[#E3E9E4] dark:hover:bg-[#2D3E35] flex items-center justify-center text-[#14201A] dark:text-[#EDF3EF] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Thread */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5 space-y-3.5 bg-[#FAFBF9] dark:bg-[#141D18]">
          {threadContent}
        </div>

        {/* Pinned Sticky Composer at Bottom */}
        <div className="shrink-0 px-4 py-3 border-t border-[#E3E9E4] dark:border-[#2A3830] bg-white dark:bg-[#17211C] pb-safe sm:pb-3">
          {composerContent}
        </div>
      </div>
    </div>,
    document.body
  );
};
