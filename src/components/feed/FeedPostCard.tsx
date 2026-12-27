import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BadgeCheck,
  Ban,
  Bookmark,
  BookmarkCheck,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  Copy,
  Flag,
  Flame,
  Globe,
  MapPin,
  MessageCircle,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Pin,
  Plus,
  Share2,
  ShieldCheck,
  ThumbsUp,
  Trash2,
  Users,
  XCircle,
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
import { getPostShareUrl, useEscapeKey, useModalBodyLock } from './modalUtils';

interface FeedPostCardProps {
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
  isSaved: boolean;
  isFollowedMess?: boolean;
  commentLikeCountsById?: Record<string, number>;
  myLikedCommentIds?: Set<string>;
  commentsOpen: boolean;
  onToggleComments: (itemKey: string) => void;
  onReact: (item: UnifiedFeedItem, reaction: FeedReactionType) => void;
  onToggleSave: (item: UnifiedFeedItem) => void;
  onShare: (item: UnifiedFeedItem) => void;
  onToggleFollowMess?: (messId: string) => void;
  onBlockUser?: (targetUid: string, targetName: string) => void;
  onOpenProfile: (
    uid: string,
    name: string,
    subtitle?: string | null,
    photoURL?: string | null
  ) => void;
  onOpenMessProfile: (post: ToLetPost) => void;
  onOpenMessById?: (messId: string, messName?: string, area?: string) => void;
  onOpenDetail?: (post: ToLetPost) => void;
  onOpenPostDetail?: (item: UnifiedFeedItem) => void;
  onEnquire?: (post: ToLetPost) => void;
  onOfferSeat?: (post: FeedPost) => void;
  onReportItem: (item: UnifiedFeedItem) => void;
  onReportComment?: (item: UnifiedFeedItem, comment: FeedComment) => void;
  onEditFeedPost?: (post: FeedPost) => void;
  onToggleFeedPostStatus?: (post: FeedPost) => void;
  onDeleteFeedPost?: (post: FeedPost) => void;
  onEditToLetPost?: (post: ToLetPost) => void;
  onToggleToLetStatus?: (post: ToLetPost) => void;
  onDeleteToLetPost?: (post: ToLetPost) => void;
  onRequireSignIn?: (action?: GuestSignInAction, targetItem?: UnifiedFeedItem) => void;
  showTrendingBadge?: boolean;
  onCopyLinkShared?: (item: UnifiedFeedItem) => void;
}

const REACTION_MAP = new Map(FEED_REACTIONS.map((r) => [r.id, r]));

export const FeedPostCard: React.FC<FeedPostCardProps> = ({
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
  isSaved,
  isFollowedMess = false,
  commentLikeCountsById,
  myLikedCommentIds,
  commentsOpen,
  onToggleComments,
  onReact,
  onToggleSave,
  onShare,
  onToggleFollowMess,
  onBlockUser,
  onOpenProfile,
  onOpenMessProfile,
  onOpenMessById,
  onOpenDetail,
  onOpenPostDetail,
  onEnquire,
  onOfferSeat,
  onReportItem,
  onReportComment,
  onEditFeedPost,
  onToggleFeedPostStatus,
  onDeleteFeedPost,
  onEditToLetPost,
  onToggleToLetStatus,
  onDeleteToLetPost,
  onRequireSignIn,
  showTrendingBadge = false,
  onCopyLinkShared,
}) => {
  const { lang, bi } = usePreferences();
  const bn = lang !== 'en';

  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedMenuLink, setCopiedMenuLink] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [localCommentCount, setLocalCommentCount] = useState<number | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  useModalBodyLock(Boolean(lightboxUrl));
  useEscapeKey(Boolean(lightboxUrl), () => setLightboxUrl(null));

  const menuRef = useRef<HTMLDivElement | null>(null);
  const pickerTimerRef = useRef<number | null>(null);
  const longPressRef = useRef<number | null>(null);

  useEffect(() => {
    setLocalCommentCount(null);
  }, [commentCount]);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [menuOpen]);

  useEffect(() => {
    return () => {
      if (pickerTimerRef.current) window.clearTimeout(pickerTimerRef.current);
      if (longPressRef.current) window.clearTimeout(longPressRef.current);
    };
  }, []);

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
  const shouldClamp = bodyText.length > 210 && !expanded;

  const displayComments = localCommentCount ?? commentCount;
  const activeReactionObj = myReaction ? REACTION_MAP.get(myReaction) : null;

  // Pick top 2-3 reaction emojis with count > 0
  const topEmojis = FEED_REACTIONS.filter((r) => (reactionCounts?.[r.id] ?? 0) > 0)
    .sort((a, b) => (reactionCounts?.[b.id] ?? 0) - (reactionCounts?.[a.id] ?? 0))
    .slice(0, 3);

  const handleHeaderTap = () => {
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

  const handleLikeHoverStart = () => {
    if (pickerTimerRef.current) window.clearTimeout(pickerTimerRef.current);
    pickerTimerRef.current = window.setTimeout(() => setPickerOpen(true), 280);
  };

  const handleLikeHoverEnd = () => {
    if (pickerTimerRef.current) window.clearTimeout(pickerTimerRef.current);
    pickerTimerRef.current = window.setTimeout(() => setPickerOpen(false), 180);
  };

  const handleTouchStartLike = () => {
    if (longPressRef.current) window.clearTimeout(longPressRef.current);
    longPressRef.current = window.setTimeout(() => setPickerOpen(true), 420);
  };

  const handleTouchEndLike = () => {
    if (longPressRef.current) window.clearTimeout(longPressRef.current);
  };

  const renderPhotoGrid = () => {
    if (!photos || photos.length === 0) return null;
    if (photos.length === 1) {
      return (
        <button
          type="button"
          onClick={() => setLightboxUrl(photos[0])}
          className="block w-full overflow-hidden rounded-xl bg-[#F2F4F2] dark:bg-[#101814] cursor-pointer"
        >
          <img
            src={photos[0]}
            alt={displayName}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-full max-h-[420px] object-cover hover:scale-[1.01] transition-transform"
          />
        </button>
      );
    }
    if (photos.length === 2) {
      return (
        <div className="grid grid-cols-2 gap-1 rounded-xl overflow-hidden">
          {photos.map((url, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setLightboxUrl(url)}
              className="block h-56 overflow-hidden bg-[#F2F4F2] dark:bg-[#101814] cursor-pointer"
            >
              <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      );
    }
    if (photos.length === 3) {
      return (
        <div className="grid grid-cols-2 gap-1 rounded-xl overflow-hidden h-64">
          <button
            type="button"
            onClick={() => setLightboxUrl(photos[0])}
            className="block h-full overflow-hidden bg-[#F2F4F2] dark:bg-[#101814] cursor-pointer"
          >
            <img src={photos[0]} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
          </button>
          <div className="grid grid-rows-2 gap-1 h-full">
            {photos.slice(1, 3).map((url, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setLightboxUrl(url)}
                className="block h-full overflow-hidden bg-[#F2F4F2] dark:bg-[#101814] cursor-pointer"
              >
                <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        </div>
      );
    }
    return (
      <div className="grid grid-cols-2 gap-1 rounded-xl overflow-hidden">
        {photos.slice(0, 4).map((url, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => setLightboxUrl(url)}
            className="relative block h-44 overflow-hidden bg-[#F2F4F2] dark:bg-[#101814] cursor-pointer"
          >
            <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
            {idx === 3 && photos.length > 4 && (
              <div className="absolute inset-0 bg-black/55 text-white text-lg font-extrabold flex items-center justify-center tabular-nums">
                +{photos.length - 4}
              </div>
            )}
          </button>
        ))}
      </div>
    );
  };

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

  return (
    <>
      <article className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft overflow-visible">
        {/* Pinned Admin Banner */}
        {adminMeta?.pinned && (
          <div className="px-4 py-1.5 bg-[#EAF4EE] dark:bg-[#142D22] border-b border-[#0B5D3B]/15 rounded-t-2xl flex items-center gap-1.5 text-[11px] font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7]">
            <Pin className="w-3 h-3 shrink-0" />
            <span>{bi('পিন করা পোস্ট', 'Pinned by MessFamily')}</span>
          </div>
        )}
        {/* Header */}
        <header className="px-4 pt-3.5 pb-2.5 flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleHeaderTap}
              className="w-10 h-10 rounded-full overflow-hidden bg-[#0B5D3B] text-white font-extrabold text-sm flex items-center justify-center shrink-0 cursor-pointer hover:opacity-95 transition-opacity"
              aria-label={displayName}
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
                  onClick={handleHeaderTap}
                  className="text-[14.5px] font-bold text-[#14201A] dark:text-[#EDF3EF] hover:underline truncate max-w-[200px] sm:max-w-[260px] cursor-pointer text-left"
                >
                  {displayName}
                </button>
                {isVerified && (
                  <BadgeCheck className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                )}
                {showTrendingBadge && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FFF7ED] dark:bg-[#2F1D10] border border-[#F97316]/30 px-1.5 py-0.5 text-[10.5px] font-extrabold text-[#C2410C] dark:text-[#FDBA74] leading-none whitespace-nowrap">
                    <Flame className="w-2.5 h-2.5 shrink-0" />
                    <span>{bi('জনপ্রিয়', 'Trending')}</span>
                  </span>
                )}
                {tolet && (
                  <span className="text-[11px] font-semibold text-[#C2410C] dark:text-[#FDBA74]">
                    · {bi('সিট খালি', 'Seat vacant')}
                  </span>
                )}
                {post?.type === 'looking' && (
                  <span className="text-[11px] font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">
                    · {bi('সিট চাই', 'Looking')}
                  </span>
                )}
                {post?.type === 'mess_report' && (
                  <span className="text-[11px] font-semibold text-[#0369A1] dark:text-[#7DD3FC]">
                    · {bi('মেস রিপোর্ট', 'Report')}
                  </span>
                )}
                {!tolet && adminMeta?.kind === 'shared_post' && (
                  <span className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                    · {bi('শেয়ার করেছেন', 'Shared a post')}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 text-xs text-[#5B6B62] dark:text-[#9CB0A5] mt-0.5 tabular-nums">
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
                    <span className="truncate max-w-[140px]">{tolet.area}</span>
                  </>
                )}
                {!tolet && post?.area && post.area !== 'বাংলাদেশ' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate max-w-[140px]">{post.area}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* ··· Overflow Menu */}
          <div className="relative shrink-0" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label={bi('আরও অপশন', 'More options')}
              className="-mr-2 w-11 h-11 sm:w-9 sm:h-9 rounded-full hover:bg-[#F2F4F2] dark:hover:bg-[#223029] text-[#5B6B62] dark:text-[#A7B8AE] flex items-center justify-center cursor-pointer transition-colors"
            >
              <MoreHorizontal className="w-5 h-5" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-11 z-30 w-52 rounded-xl bg-white dark:bg-[#1E2A23] border border-[#E3E9E4] dark:border-[#2E3F35] shadow-xl py-1.5 text-[13px]">
                {!currentUid ? (
                  <>
                    <button
                      type="button"
                      onClick={async () => {
                        await copyTextSafely(getPostShareUrl(item));
                        onCopyLinkShared?.(item);
                        setCopiedMenuLink(true);
                        window.setTimeout(() => {
                          setCopiedMenuLink(false);
                          setMenuOpen(false);
                        }, 900);
                      }}
                      className="w-full min-h-[44px] px-3.5 py-2 flex items-center gap-2.5 text-left text-[#14201A] dark:text-[#EDF3EF] hover:bg-[#F2F4F2] dark:hover:bg-[#27362E] cursor-pointer"
                    >
                      {copiedMenuLink ? (
                        <Check className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                      ) : (
                        <Copy className="w-4 h-4 text-[#5B6B62] dark:text-[#A7B8AE]" />
                      )}
                      <span className="font-semibold">
                        {copiedMenuLink
                          ? bi('লিংক কপি হয়েছে!', 'Link copied!')
                          : bi('লিংক কপি করুন', 'Copy link')}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onShare(item);
                      }}
                      className="w-full min-h-[44px] px-3.5 py-2 flex items-center gap-2.5 text-left text-[#14201A] dark:text-[#EDF3EF] hover:bg-[#F2F4F2] dark:hover:bg-[#27362E] cursor-pointer"
                    >
                      <Share2 className="w-4 h-4 text-[#5B6B62] dark:text-[#A7B8AE]" />
                      <span className="font-semibold">{bi('শেয়ার করুন', 'Share')}</span>
                    </button>
                    {onOpenPostDetail && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenPostDetail(item);
                        }}
                        className="w-full min-h-[44px] px-3.5 py-2 flex items-center gap-2.5 text-left text-[#14201A] dark:text-[#EDF3EF] hover:bg-[#F2F4F2] dark:hover:bg-[#27362E] cursor-pointer"
                      >
                        <MessageCircle className="w-4 h-4 text-[#5B6B62] dark:text-[#A7B8AE]" />
                        <span className="font-semibold">{bi('পুরো পোস্ট ও মন্তব্য', 'View full post')}</span>
                      </button>
                    )}
                    <div className="my-1 border-t border-[#E3E9E4] dark:border-[#2E3F35]" />
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onRequireSignIn?.('report', item);
                      }}
                      className="w-full min-h-[44px] px-3.5 py-2 flex items-center gap-2.5 text-left text-[#DC2626] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#311618] cursor-pointer"
                    >
                      <Flag className="w-4 h-4" />
                      <span className="font-semibold">{bi('রিপোর্ট করুন', 'Report post')}</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onToggleSave(item);
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[#14201A] dark:text-[#EDF3EF] hover:bg-[#F2F4F2] dark:hover:bg-[#27362E] cursor-pointer"
                    >
                      {isSaved ? (
                        <BookmarkCheck className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                      ) : (
                        <Bookmark className="w-4 h-4 text-[#5B6B62] dark:text-[#A7B8AE]" />
                      )}
                      <span className="font-semibold">
                        {isSaved ? bi('সেভ সরান', 'Unsave post') : bi('পোস্ট সেভ করুন', 'Save post')}
                      </span>
                    </button>

                    {tolet && onToggleFollowMess && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onToggleFollowMess(tolet.messId);
                        }}
                        className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[#14201A] dark:text-[#EDF3EF] hover:bg-[#F2F4F2] dark:hover:bg-[#27362E] cursor-pointer"
                      >
                        {isFollowedMess ? (
                          <Check className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                        ) : (
                          <Plus className="w-4 h-4 text-[#5B6B62] dark:text-[#A7B8AE]" />
                        )}
                        <span className="font-semibold">
                          {isFollowedMess
                            ? bi('আনফলো মেস', 'Unfollow mess')
                            : bi('মেস ফলো করুন', 'Follow mess')}
                        </span>
                      </button>
                    )}

                    {isOwner && tolet && (
                      <>
                        <div className="my-1 border-t border-[#E3E9E4] dark:border-[#2E3F35]" />
                        {onEditToLetPost && (
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              onEditToLetPost(tolet);
                            }}
                            className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[#14201A] dark:text-[#EDF3EF] hover:bg-[#F2F4F2] dark:hover:bg-[#27362E] cursor-pointer"
                          >
                            <Pencil className="w-4 h-4 text-[#5B6B62]" />
                            <span className="font-semibold">{bi('এডিট করুন', 'Edit post')}</span>
                          </button>
                        )}
                        {onToggleToLetStatus && (
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              onToggleToLetStatus(tolet);
                            }}
                            className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[#14201A] dark:text-[#EDF3EF] hover:bg-[#F2F4F2] dark:hover:bg-[#27362E] cursor-pointer"
                          >
                            <CheckCircle2 className="w-4 h-4 text-[#0B5D3B]" />
                            <span className="font-semibold">
                              {tolet.status === 'published'
                                ? bi('পজ / বন্ধ করুন', 'Pause / close')
                                : bi('আবার চালু করুন', 'Publish again')}
                            </span>
                          </button>
                        )}
                        {onDeleteToLetPost && (
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              onDeleteToLetPost(tolet);
                            }}
                            className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[#DC2626] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#311618] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span className="font-semibold">{bi('মুছে ফেলুন', 'Delete post')}</span>
                          </button>
                        )}
                      </>
                    )}

                    {isOwner && post && (
                      <>
                        <div className="my-1 border-t border-[#E3E9E4] dark:border-[#2E3F35]" />
                        {onEditFeedPost && (
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              onEditFeedPost(post);
                            }}
                            className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[#14201A] dark:text-[#EDF3EF] hover:bg-[#F2F4F2] dark:hover:bg-[#27362E] cursor-pointer"
                          >
                            <Pencil className="w-4 h-4 text-[#5B6B62]" />
                            <span className="font-semibold">{bi('এডিট করুন', 'Edit post')}</span>
                          </button>
                        )}
                        {onToggleFeedPostStatus && post.type === 'looking' && (
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              onToggleFeedPostStatus(post);
                            }}
                            className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[#14201A] dark:text-[#EDF3EF] hover:bg-[#F2F4F2] dark:hover:bg-[#27362E] cursor-pointer"
                          >
                            {post.status === 'active' ? (
                              <XCircle className="w-4 h-4 text-[#5B6B62]" />
                            ) : (
                              <CheckCircle2 className="w-4 h-4 text-[#0B5D3B]" />
                            )}
                            <span className="font-semibold">
                              {post.status === 'active'
                                ? bi('সিট পেয়েছি / বন্ধ করুন', 'Mark fulfilled')
                                : bi('আবার চালু করুন', 'Reopen')}
                            </span>
                          </button>
                        )}
                        {onDeleteFeedPost && (
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              onDeleteFeedPost(post);
                            }}
                            className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[#DC2626] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#311618] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span className="font-semibold">{bi('মুছে ফেলুন', 'Delete post')}</span>
                          </button>
                        )}
                      </>
                    )}

                    {!isOwner && (
                      <>
                        <div className="my-1 border-t border-[#E3E9E4] dark:border-[#2E3F35]" />
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onReportItem(item);
                          }}
                          className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[#DC2626] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#311618] cursor-pointer"
                        >
                          <Flag className="w-4 h-4" />
                          <span className="font-semibold">{bi('রিপোর্ট করুন', 'Report post')}</span>
                        </button>
                        {onBlockUser && (
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              onBlockUser(ownerUid, displayName);
                            }}
                            className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[#5B6B62] dark:text-[#A7B8AE] hover:bg-[#F2F4F2] dark:hover:bg-[#27362E] cursor-pointer"
                          >
                            <Ban className="w-4 h-4" />
                            <span className="font-semibold">{bi('ব্লক করুন', 'Block user')}</span>
                          </button>
                        )}
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Body */}
        <div className="px-4 pb-3 space-y-2.5">
          {/* Concise title for looking / tips / announcement (product_ad/offer/mess_report render inside card) */}
          {post && post.type !== 'general' && post.type !== 'mess_report' && !isAdCard && post.title && (
            <h3
              onClick={() => onOpenPostDetail?.(item)}
              className={`text-[15px] font-bold text-[#14201A] dark:text-[#EDF3EF] leading-snug ${
                onOpenPostDetail ? 'cursor-pointer hover:text-[#0B5D3B] dark:hover:text-[#6EE7B7] transition-colors' : ''
              }`}
            >
              {post.title}
            </h3>
          )}

          {/* Post copy (product_ad/offer render copy inside clickable card so entire card links directly) */}
          {!isAdCard && bodyText && (
            <div className="text-[14.5px] leading-relaxed text-[#14201A] dark:text-[#E7EFEA] whitespace-pre-wrap break-words">
              <p
                onClick={() => onOpenPostDetail?.(item)}
                className={`${shouldClamp ? 'line-clamp-4' : ''} ${
                  onOpenPostDetail ? 'cursor-pointer' : ''
                }`}
              >
                {bodyText}
              </p>
              <div className="flex items-center gap-3 mt-1">
                {bodyText.length > 210 && (
                  <button
                    type="button"
                    onClick={() => setExpanded((prev) => !prev)}
                    className="text-xs font-bold text-[#5B6B62] dark:text-[#9CB0A5] hover:underline cursor-pointer"
                  >
                    {expanded
                      ? bi('সংক্ষিপ্ত দেখুন', 'See less')
                      : bi('আরও দেখুন', 'See more')}
                  </button>
                )}
                {onOpenPostDetail && (
                  <button
                    type="button"
                    onClick={() => onOpenPostDetail(item)}
                    className="text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline cursor-pointer"
                  >
                    {bi('বিস্তারিত দেখুন', 'Open post')}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Structured Super Admin Cards (product_ad, offer, mess_report, featured_mess, poll, announcement, notice) */}
          {post && isSpecialAdminCard && (
            <AdminFeedCardBody
              post={post}
              currentUid={currentUid}
              onOpenMessById={onOpenMessById}
            />
          )}

          {/* Compact single-line meta summary for seat-vacant or seat-needed */}
          {tolet && (
            <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5 text-xs text-[#405248] dark:text-[#B9C8BF] tabular-nums">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-extrabold text-[15px] text-[#0B5D3B] dark:text-[#6EE7B7]">
                  ৳{Math.round(tolet.monthlyRent).toLocaleString(lang === 'en' ? 'en-US' : 'bn-BD')}
                  <span className="text-[11px] font-normal text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('/মাস', '/mo')}
                  </span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-semibold">
                  <Building2 className="w-3.5 h-3.5" />
                  {tolet.seatsRemaining}{' '}
                  {bi('খালি', 'open')}
                </span>
                {tolet.availableFrom && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays className="w-3.5 h-3.5" />
                      {tolet.availableFrom}
                    </span>
                  </>
                )}
              </div>

              {!isOwner && onEnquire && (
                <button
                  type="button"
                  onClick={() => onEnquire(tolet)}
                  className="min-h-[44px] sm:min-h-[36px] px-3 rounded-xl bg-[#EAF4EE] dark:bg-[#173025] hover:bg-[#D7ECE0] text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                  <span>{bi('যোগাযোগ', 'Enquire')}</span>
                </button>
              )}
            </div>
          )}

          {post && post.type === 'looking' && (
            <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5 text-xs text-[#405248] dark:text-[#B9C8BF] tabular-nums">
              <div className="flex items-center gap-2 flex-wrap">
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
                {post.status === 'closed' && (
                  <span className="font-bold text-[#5B6B62]">
                    · {bi('সিট পেয়েছেন', 'Fulfilled')}
                  </span>
                )}
              </div>

              {isActiveManager && !isOwner && post.status === 'active' && onOfferSeat && (
                <button
                  type="button"
                  onClick={() => onOfferSeat(post)}
                  className="text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{bi('সিট অফার করুন', 'Offer seat')}</span>
                </button>
              )}
            </div>
          )}

          {/* Photo grid (skip for product_ad/offer where image is embedded in clickable card) */}
          {!isAdCard && photos.length > 0 && <div className="pt-0.5">{renderPhotoGrid()}</div>}
        </div>

        {/* Single-line Counts Row (always visible so Like/Comment/Share counts match modal 1:1) */}
        <div className="px-4 pb-2 flex items-center justify-between gap-2 text-xs text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums">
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
            <button
              type="button"
              onClick={() =>
                onOpenPostDetail ? onOpenPostDetail(item) : onToggleComments(item.key)
              }
              className="hover:underline cursor-pointer"
              title={bi('মূল মন্তব্য ও রিপ্লাইসহ মোট সংখ্যা', 'Total comments including replies')}
            >
              {displayComments}{' '}
              {bn
                ? 'মন্তব্য'
                : displayComments === 1
                ? 'comment'
                : 'comments'}
            </button>
            <span>
              {shareCount} {bn ? 'শেয়ার' : shareCount === 1 ? 'share' : 'shares'}
            </span>
          </div>
        </div>

        {/* Strictly 3-Button Facebook Action Bar: Like / Comment / Share */}
        <div className="mx-3 py-1 border-t border-[#E3E9E4] dark:border-[#2A3830] grid grid-cols-3 gap-1">
          <div
            className="relative"
            onMouseEnter={handleLikeHoverStart}
            onMouseLeave={handleLikeHoverEnd}
          >
            {pickerOpen && (
              <div
                onMouseEnter={() => {
                  if (pickerTimerRef.current) window.clearTimeout(pickerTimerRef.current);
                }}
                onMouseLeave={handleLikeHoverEnd}
                className="absolute bottom-full left-0 mb-1.5 z-30 flex items-center gap-1 rounded-full bg-white dark:bg-[#1E2A23] border border-[#E3E9E4] dark:border-[#2E3F35] shadow-xl px-2 py-1"
              >
                {FEED_REACTIONS.map((rx) => (
                  <button
                    key={rx.id}
                    type="button"
                    aria-label={bn ? rx.bn : rx.en}
                    title={bn ? rx.bn : rx.en}
                    onClick={() => {
                      setPickerOpen(false);
                      if (!currentUid) {
                        onRequireSignIn?.('like', item);
                        return;
                      }
                      onReact(item, rx.id);
                    }}
                    className="w-9 h-9 rounded-full hover:bg-[#F2F4F2] dark:hover:bg-[#2A3A31] hover:scale-125 transition-transform text-xl flex items-center justify-center cursor-pointer"
                  >
                    {rx.emoji}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onTouchStart={handleTouchStartLike}
              onTouchEnd={handleTouchEndLike}
              onClick={() => {
                if (!currentUid) {
                  onRequireSignIn?.('like', item);
                  return;
                }
                onReact(item, myReaction ?? 'like');
              }}
              style={activeReactionObj ? { color: activeReactionObj.color } : undefined}
              className={`w-full min-h-[44px] rounded-xl text-[13px] font-bold inline-flex items-center justify-center gap-1.5 hover:bg-[#F2F4F2] dark:hover:bg-[#223029] transition-colors cursor-pointer ${
                activeReactionObj
                  ? ''
                  : 'text-[#5B6B62] dark:text-[#A7B8AE]'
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
          </div>

          <button
            type="button"
            onClick={() =>
              onOpenPostDetail ? onOpenPostDetail(item) : onToggleComments(item.key)
            }
            className={`w-full min-h-[44px] rounded-xl text-[13px] font-bold inline-flex items-center justify-center gap-1.5 hover:bg-[#F2F4F2] dark:hover:bg-[#223029] transition-colors cursor-pointer ${
              commentsOpen
                ? 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                : 'text-[#5B6B62] dark:text-[#A7B8AE]'
            }`}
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

        {/* Responsive Comments Thread Modal (full-screen sheet on mobile, modal on desktop) */}
        {commentsOpen && (
          <FeedCommentsSection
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
            onCountChange={setLocalCommentCount}
            onClose={() => onToggleComments(item.key)}
          />
        )}
      </article>

      {/* Lightweight Fullscreen Photo Lightbox */}
      {lightboxUrl &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            onClick={() => setLightboxUrl(null)}
            className="fixed inset-0 z-[95] bg-black/88 p-4 flex items-center justify-center cursor-zoom-out"
          >
            <img
              src={lightboxUrl}
              alt={displayName}
              className="max-w-full max-h-[90vh] rounded-2xl object-contain"
            />
          </div>,
          document.body
        )}
    </>
  );
};
