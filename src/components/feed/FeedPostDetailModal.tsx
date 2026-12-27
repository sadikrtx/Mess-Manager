import React, { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Building2,
  CalendarDays,
  Check,
  Copy,
  Flag,
  Globe,
  MapPin,
  MessageCircle,
  MessageSquare,
  Pin,
  Share2,
  ShieldCheck,
  ThumbsUp,
  Users,
  X,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import {
  FEED_REACTIONS,
  formatFeedRelativeTime,
  parseAdminPostMeta,
  type FeedAuthorRole,
  type FeedComment,
  type FeedPost,
  type FeedReactionType,
  type UnifiedFeedItem,
} from '../../lib/feedEngine';
import type { ToLetPost } from '../../lib/toLetEngine';
import { copyTextSafely } from '../../lib/profilePrefs';
import { AdminFeedCardBody } from './AdminFeedCardBody';
import { FeedCommentsSection } from './FeedCommentsSection';
import type { GuestSignInAction } from './FeedGuestSignInSheet';

interface FeedPostDetailModalProps {
  item: UnifiedFeedItem;
  currentUid: string | null;
  currentName: string;
  currentRole: FeedAuthorRole;
  currentMessName?: string | null;
  isActiveManager?: boolean;
  isFeedBanned?: boolean;
  reactionCount: number;
  reactionCounts?: Partial<Record<FeedReactionType, number>>;
  myReaction?: FeedReactionType | null;
  commentCount: number;
  shareCount: number;
  commentLikeCountsById?: Record<string, number>;
  myLikedCommentIds?: Set<string>;
  onReact: (item: UnifiedFeedItem, reaction: FeedReactionType) => void;
  onShare: (item: UnifiedFeedItem) => void;
  onOpenProfile: (
    uid: string,
    name: string,
    subtitle?: string | null,
    photoURL?: string | null
  ) => void;
  onOpenMessProfile: (post: ToLetPost) => void;
  onOpenMessById?: (messId: string) => void;
  onEnquire?: (post: ToLetPost) => void;
  onOfferSeat?: (post: FeedPost) => void;
  onReportItem: (item: UnifiedFeedItem) => void;
  onReportComment?: (item: UnifiedFeedItem, comment: FeedComment) => void;
  onRequireSignIn?: (action?: GuestSignInAction, targetItem?: UnifiedFeedItem) => void;
  onClose: () => void;
}

const REACTION_MAP = new Map(FEED_REACTIONS.map((r) => [r.id, r]));

export const FeedPostDetailModal: React.FC<FeedPostDetailModalProps> = ({
  item,
  currentUid,
  currentName,
  currentRole,
  currentMessName = null,
  isActiveManager = false,
  isFeedBanned = false,
  reactionCount,
  reactionCounts,
  myReaction = null,
  commentCount,
  shareCount,
  commentLikeCountsById,
  myLikedCommentIds,
  onReact,
  onShare,
  onOpenProfile,
  onOpenMessProfile,
  onOpenMessById,
  onEnquire,
  onOfferSeat,
  onReportItem,
  onReportComment,
  onRequireSignIn,
  onClose,
}) => {
  const { lang, bi } = usePreferences();
  const bn = lang !== 'en';
  const [liveCommentCount, setLiveCommentCount] = useState<number | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  useEffect(() => {
    setLiveCommentCount(null);
  }, [item.key, commentCount]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxUrl) setLightboxUrl(null);
        else onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose, lightboxUrl]);

  const isToLet = item.kind === 'tolet';
  const tolet = isToLet ? item.tolet : null;
  const post = !isToLet ? item.post : null;
  const ownerUid = tolet ? tolet.ownerUid : post!.authorUid;
  const isOwner = Boolean(currentUid && currentUid === ownerUid);

  const displayName = tolet ? tolet.messName : post!.authorName;
  const avatarUrl = !isToLet ? post!.authorPhotoURL : null;
  const initial = (displayName || 'M').trim().slice(0, 1).toUpperCase();
  const isVerified = tolet
    ? tolet.verified
    : post!.authorRole === 'admin' || post!.authorRole === 'manager';
  const timeLabel = formatFeedRelativeTime(item.createdAtMs, lang);
  const audience = post?.audience ?? 'public';
  const bodyText = tolet ? tolet.description : post!.body;
  const photos = tolet ? tolet.photos : post!.photos ?? [];

  const adminMeta = post ? parseAdminPostMeta(post) : null;
  const isSpecialAdminCard = Boolean(
    adminMeta?.kind &&
      [
        'product_ad',
        'offer',
        'featured_mess',
        'mess_report',
        'poll',
        'announcement',
        'notice',
        'shared_post',
      ].includes(adminMeta.kind)
  );
  const isAdCard = adminMeta?.kind === 'product_ad' || adminMeta?.kind === 'offer';

  const displayComments = liveCommentCount ?? commentCount;
  const activeReactionObj = myReaction ? REACTION_MAP.get(myReaction) : null;
  const topEmojis = FEED_REACTIONS.filter((r) => (reactionCounts?.[r.id] ?? 0) > 0)
    .sort((a, b) => (reactionCounts?.[b.id] ?? 0) - (reactionCounts?.[a.id] ?? 0))
    .slice(0, 3);

  const handleAuthorTap = () => {
    if (tolet) {
      onOpenMessProfile(tolet);
    } else if (post) {
      onOpenProfile(
        post.authorUid,
        post.authorName,
        post.type === 'tips' ? post.authorMessName : post.area,
        post.authorPhotoURL ?? null
      );
    }
  };

  const handleCopyLink = async () => {
    const targetUrl = tolet
      ? `${window.location.origin}/app/feed?tolet=${encodeURIComponent(tolet.id)}`
      : `${window.location.origin}/app/feed?post=${encodeURIComponent(post!.id)}`;
    await copyTextSafely(targetUrl);
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1600);
  };

  const headerTitle = tolet
    ? bi(`${tolet.messName}-এর পোস্ট`, `${tolet.messName}'s post`)
    : bi(`${post!.authorName}-এর পোস্ট`, `${post!.authorName}'s post`);

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={headerTitle}
        onClick={onClose}
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/65 backdrop-blur-[2px] p-0 sm:p-4"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full h-[100dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-[640px] sm:rounded-2xl bg-white dark:bg-[#17211C] border-0 sm:border border-[#E3E9E4] dark:border-[#2A3830] shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Sticky Top Modal Header */}
          <div className="shrink-0 px-4 py-3 border-b border-[#E3E9E4] dark:border-[#2A3830] bg-white dark:bg-[#17211C] flex items-center justify-between gap-2">
            <h2 className="text-sm sm:text-[15px] font-extrabold text-[#14201A] dark:text-[#EDF3EF] truncate">
              {headerTitle}
            </h2>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleCopyLink}
                title={bi('লিংক কপি করুন', 'Copy link')}
                aria-label={bi('লিংক কপি করুন', 'Copy link')}
                className="w-10 h-10 rounded-full hover:bg-[#F2F4F2] dark:hover:bg-[#223029] text-[#5B6B62] dark:text-[#A7B8AE] flex items-center justify-center cursor-pointer"
              >
                {copiedLink ? (
                  <Check className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
              </button>
              {!isOwner && (
                <button
                  type="button"
                  onClick={() => {
                    if (!currentUid) {
                      onRequireSignIn?.('report', item);
                      return;
                    }
                    onReportItem(item);
                  }}
                  title={bi('রিপোর্ট করুন', 'Report post')}
                  aria-label={bi('রিপোর্ট করুন', 'Report post')}
                  className="w-10 h-10 rounded-full hover:bg-[#FEF2F2] dark:hover:bg-[#311618] text-[#5B6B62] hover:text-[#DC2626] dark:text-[#A7B8AE] flex items-center justify-center cursor-pointer"
                >
                  <Flag className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label={bi('বন্ধ করুন', 'Close')}
                className="w-10 h-10 rounded-full bg-[#F2F4F2] dark:bg-[#223029] hover:bg-[#E3E9E4] dark:hover:bg-[#2D3E35] text-[#14201A] dark:text-[#EDF3EF] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Post Content + Embedded Comments */}
          <div className="flex-1 min-h-0 overflow-y-auto">
            {adminMeta?.pinned && (
              <div className="px-4 py-1.5 bg-[#EAF4EE] dark:bg-[#142D22] border-b border-[#0B5D3B]/15 flex items-center gap-1.5 text-[11px] font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7]">
                <Pin className="w-3 h-3 shrink-0" />
                <span>{bi('পিন করা পোস্ট', 'Pinned by MessFamily')}</span>
              </div>
            )}

            {/* Author Header */}
            <div className="px-4 pt-4 pb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={handleAuthorTap}
                  className="w-11 h-11 rounded-full overflow-hidden bg-[#0B5D3B] text-white font-extrabold text-sm flex items-center justify-center shrink-0 cursor-pointer"
                >
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={displayName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    initial
                  )}
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap leading-tight">
                    <button
                      type="button"
                      onClick={handleAuthorTap}
                      className="text-[15px] font-bold text-[#14201A] dark:text-[#EDF3EF] hover:underline cursor-pointer text-left"
                    >
                      {displayName}
                    </button>
                    {isVerified && (
                      <BadgeCheck className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-[#5B6B62] dark:text-[#9CB0A5] mt-0.5 tabular-nums flex-wrap">
                    {timeLabel && <span>{timeLabel}</span>}
                    <span aria-hidden="true">·</span>
                    {audience === 'mess_only' ? (
                      <Users className="w-3 h-3 shrink-0" />
                    ) : (
                      <Globe className="w-3 h-3 shrink-0" />
                    )}
                    {tolet?.area && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{tolet.area}</span>
                      </>
                    )}
                    {!tolet && post?.area && post.area !== 'বাংলাদেশ' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{post.area}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Full Post Body */}
            <div className="px-4 pb-3 space-y-3">
              {post && post.type !== 'general' && post.type !== 'mess_report' && !isAdCard && post.title && (
                <h3 className="text-base font-extrabold text-[#14201A] dark:text-[#EDF3EF] leading-snug">
                  {post.title}
                </h3>
              )}

              {!isAdCard && bodyText && (
                <p className="text-[15px] leading-relaxed text-[#14201A] dark:text-[#E7EFEA] whitespace-pre-wrap break-words">
                  {bodyText}
                </p>
              )}

              {post && isSpecialAdminCard && (
                <AdminFeedCardBody
                  post={post}
                  currentUid={currentUid}
                  onOpenMessById={onOpenMessById}
                />
              )}

              {tolet && (
                <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] p-3 flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2.5 flex-wrap text-xs text-[#405248] dark:text-[#B9C8BF] tabular-nums">
                    <span className="font-extrabold text-base text-[#0B5D3B] dark:text-[#6EE7B7]">
                      ৳{Math.round(tolet.monthlyRent).toLocaleString(lang === 'en' ? 'en-US' : 'bn-BD')}
                      <span className="text-[11px] font-normal text-[#5B6B62] dark:text-[#9CB0A5]">
                        {bi('/মাস', '/mo')}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <Building2 className="w-3.5 h-3.5" />
                      {tolet.seatsRemaining} {bi('সিট খালি', 'seats open')}
                    </span>
                    {tolet.availableFrom && (
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="w-3.5 h-3.5" />
                        {tolet.availableFrom}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenMessProfile(tolet)}
                      className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-xs font-bold text-[#14201A] dark:text-[#EDF3EF] cursor-pointer"
                    >
                      {bi('মেস প্রোফাইল', 'Mess profile')}
                    </button>
                    {!isOwner && onEnquire && (
                      <button
                        type="button"
                        onClick={() => onEnquire(tolet)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>{bi('যোগাযোগ', 'Enquire')}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {post && post.type === 'looking' && (
                <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] p-3 flex items-center justify-between gap-2 flex-wrap text-xs text-[#405248] dark:text-[#B9C8BF] tabular-nums">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    {(post.budgetMin != null || post.budgetMax != null) && (
                      <span className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                        ৳{post.budgetMin ?? 0}–{post.budgetMax ?? '∞'}
                      </span>
                    )}
                    {post.area && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" />
                        {post.area}
                      </span>
                    )}
                    {post.moveInDate && (
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="w-3.5 h-3.5" />
                        {post.moveInDate}
                      </span>
                    )}
                  </div>
                  {isActiveManager && !isOwner && post.status === 'active' && onOfferSeat && (
                    <button
                      type="button"
                      onClick={() => onOfferSeat(post)}
                      className="min-h-[38px] px-3 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>{bi('সিট অফার করুন', 'Offer seat')}</span>
                    </button>
                  )}
                </div>
              )}

              {!isAdCard && photos.length > 0 && (
                <div className="space-y-2">
                  {photos.map((url, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setLightboxUrl(url)}
                      className="block w-full overflow-hidden rounded-xl bg-[#F2F4F2] dark:bg-[#101814] cursor-zoom-in"
                    >
                      <img
                        src={url}
                        alt={displayName}
                        referrerPolicy="no-referrer"
                        className="w-full max-h-[460px] object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Consistent Counts Row */}
            <div className="px-4 py-2 flex items-center justify-between gap-2 text-xs text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums border-t border-[#E3E9E4]/60 dark:border-[#2A3830]/60">
              <div className="flex items-center gap-1.5 min-w-0">
                {reactionCount > 0 ? (
                  <>
                    <span className="inline-flex items-center -space-x-1">
                      {(topEmojis.length > 0 ? topEmojis : [FEED_REACTIONS[0]]).map((rx) => (
                        <span
                          key={rx.id}
                          className="w-[18px] h-[18px] rounded-full bg-[#F2F4F2] dark:bg-[#223029] ring-1 ring-white dark:ring-[#17211C] flex items-center justify-center text-[11px] leading-none"
                        >
                          {rx.emoji}
                        </span>
                      ))}
                    </span>
                    <span className="font-semibold">
                      {reactionCount} {bn ? 'লাইক' : reactionCount === 1 ? 'like' : 'likes'}
                    </span>
                  </>
                ) : (
                  <span>{bi('০ লাইক', '0 likes')}</span>
                )}
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span>
                  {displayComments} {bn ? 'মন্তব্য' : displayComments === 1 ? 'comment' : 'comments'}
                </span>
                <span>
                  {shareCount} {bn ? 'শেয়ার' : shareCount === 1 ? 'share' : 'shares'}
                </span>
              </div>
            </div>

            {/* 3-Button Facebook Action Bar */}
            <div className="mx-3 py-1 border-t border-[#E3E9E4] dark:border-[#2A3830] grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() => {
                  if (!currentUid) {
                    onRequireSignIn?.('like', item);
                    return;
                  }
                  onReact(item, myReaction ?? 'like');
                }}
                style={activeReactionObj ? { color: activeReactionObj.color } : undefined}
                className={`w-full min-h-[44px] rounded-xl text-[13px] font-bold inline-flex items-center justify-center gap-1.5 hover:bg-[#F2F4F2] dark:hover:bg-[#223029] transition-colors cursor-pointer ${
                  activeReactionObj ? '' : 'text-[#5B6B62] dark:text-[#A7B8AE]'
                }`}
              >
                {activeReactionObj ? (
                  <span className="text-base leading-none">{activeReactionObj.emoji}</span>
                ) : (
                  <ThumbsUp className="w-[18px] h-[18px]" />
                )}
                <span>
                  {activeReactionObj
                    ? bn
                      ? activeReactionObj.bn
                      : activeReactionObj.en
                    : bi('লাইক', 'Like')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!currentUid) {
                    onRequireSignIn?.('comment', item);
                    return;
                  }
                  setFocusSignal((s) => s + 1);
                }}
                className="w-full min-h-[44px] rounded-xl text-[13px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center justify-center gap-1.5 hover:bg-[#F2F4F2] dark:hover:bg-[#223029] transition-colors cursor-pointer"
              >
                <MessageCircle className="w-[18px] h-[18px]" />
                <span>{bi('মন্তব্য', 'Comment')}</span>
              </button>

              <button
                type="button"
                onClick={() => onShare(item)}
                className="w-full min-h-[44px] rounded-xl text-[13px] font-bold text-[#5B6B62] dark:text-[#A7B8AE] inline-flex items-center justify-center gap-1.5 hover:bg-[#F2F4F2] dark:hover:bg-[#223029] transition-colors cursor-pointer"
              >
                <Share2 className="w-[18px] h-[18px]" />
                <span>{bi('শেয়ার', 'Share')}</span>
              </button>
            </div>

            {/* Embedded Readable Comments Thread */}
            <FeedCommentsSection
              embedded
              focusInputSignal={focusSignal}
              targetType={item.kind}
              targetId={item.kind === 'tolet' ? item.tolet.id : item.post.id}
              postOwnerUid={ownerUid}
              postTitle={tolet ? tolet.messName : post?.title || displayName}
              currentUid={currentUid}
              currentName={currentName}
              currentRole={currentRole}
              currentMessName={currentMessName}
              isFeedBanned={isFeedBanned}
              commentLikeCountsById={commentLikeCountsById}
              myLikedCommentIds={myLikedCommentIds}
              onRequireSignIn={() => onRequireSignIn?.('comment', item)}
              onOpenProfile={onOpenProfile}
              onReportComment={(comment) => onReportComment?.(item, comment)}
              onCountChange={setLiveCommentCount}
            />
          </div>
        </div>
      </div>

      {lightboxUrl && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-[60] bg-black/90 p-4 flex items-center justify-center cursor-zoom-out"
        >
          <img
            src={lightboxUrl}
            alt={displayName}
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[90vh] rounded-2xl object-contain"
          />
        </div>
      )}
    </>
  );
};
