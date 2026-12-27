import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  CalendarDays,
  Check,
  Copy,
  Flag,
  Flame,
  Globe,
  Loader2,
  Lock,
  LogIn,
  MapPin,
  MessageCircle,
  MessageSquare,
  Pin,
  Share2,
  ShieldCheck,
  ThumbsUp,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { DevelopedByXadik } from '../components/DevelopedByXadik';
import { NotificationBell } from '../components/NotificationCentre';
import { PublicProfilePerformanceModal } from '../components/PublicProfilePerformanceModal';
import { AdminFeedCardBody } from '../components/feed/AdminFeedCardBody';
import {
  FeedEnquiryModal,
  FeedReportModal,
  type FeedReportTarget,
} from '../components/feed/FeedComposerModals';
import { FeedCommentsSection } from '../components/feed/FeedCommentsSection';
import {
  FeedGuestSignInSheet,
  type GuestSignInAction,
  type GuestSignInContext,
} from '../components/feed/FeedGuestSignInSheet';
import { FeedShareSheet } from '../components/feed/FeedShareSheet';
import { MessProfileModal } from '../components/feed/MessProfileModal';
import {
  getPostShareUrl,
  useEscapeKey,
  useModalBodyLock,
} from '../components/feed/modalUtils';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { isSuperAdminEmail } from '../lib/adminConfig';
import { resolveAdminAccess } from '../lib/adminService';
import { getSafeUiErrorMessage } from '../lib/authErrors';
import { trackPostEvent } from '../lib/feedAnalyticsService';
import {
  FEED_REACTIONS,
  GUEST_TRENDING_MIN_SCORE,
  computeFeedEngagementScore,
  formatFeedRelativeTime,
  parseAdminPostMeta,
  type FeedAuthorRole,
  type FeedComment,
  type FeedPost,
  type FeedReactionType,
  type UnifiedFeedItem,
} from '../lib/feedEngine';
import {
  createFeedPost,
  fetchSingleFeedItemById,
  getFollowedMessIds,
  incrementPostShareCount,
  setFeedReaction,
  subscribeCommentCountsByKey,
  subscribeFeedInterests,
  subscribeFeedPosts,
  subscribeSinglePostShareCount,
  toggleFollowMess,
} from '../lib/feedService';
import { copyTextSafely } from '../lib/profilePrefs';
import type { ToLetPost } from '../lib/toLetEngine';
import { submitLookingPostEnquiry, subscribePublishedToLetPosts } from '../lib/toLetService';

const REACTION_MAP = new Map(FEED_REACTIONS.map((r) => [r.id, r]));

export const PostDetailPage: React.FC = () => {
  const { postId = '' } = useParams<{ postId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, authReady } = useAuth();
  const { selectedMess } = useMess();
  const { lang, setLanguage, bi } = usePreferences();
  const { showToast } = useToast();
  const bn = lang !== 'en';

  const currentUid = user?.uid ?? null;
  const isGuest = authReady && !user;
  const isActiveMember = Boolean(selectedMess && selectedMess.myStatus === 'active');
  const isActiveManager = Boolean(isActiveMember && selectedMess?.myRole === 'manager');
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(() =>
    isSuperAdminEmail(user?.email ?? null)
  );

  useEffect(() => {
    let active = true;
    if (!user) {
      setIsPlatformAdmin(false);
      return;
    }
    if (isSuperAdminEmail(user.email)) {
      setIsPlatformAdmin(true);
      return;
    }
    resolveAdminAccess(user)
      .then((res) => {
        if (!active) return;
        setIsPlatformAdmin(
          res.allowed &&
            (res.role === 'super_admin' || res.role === 'admin' || res.role === 'moderator')
        );
      })
      .catch(() => {
        if (active) setIsPlatformAdmin(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const currentRole: FeedAuthorRole = isPlatformAdmin
    ? 'admin'
    : isActiveManager
    ? 'manager'
    : isActiveMember
    ? 'member'
    : 'user';
  const currentName = user?.displayName || (bn ? 'ব্যবহারকারী' : 'Member');
  const currentPhotoURL = user?.photoURL ?? null;

  const [item, setItem] = useState<UnifiedFeedItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  // Live engagement counts (shared source of truth with feed cards)
  const [reactionCountsTotal, setReactionCountsTotal] = useState<Record<string, number>>({});
  const [reactionCountsByKey, setReactionCountsByKey] = useState<
    Record<string, Partial<Record<FeedReactionType, number>>>
  >({});
  const [myReactionByKey, setMyReactionByKey] = useState<Record<string, FeedReactionType>>({});
  const [commentLikeCountsById, setCommentLikeCountsById] = useState<Record<string, number>>({});
  const [myLikedCommentIds, setMyLikedCommentIds] = useState<Set<string>>(new Set());
  const [toletShareCountsById, setToletShareCountsById] = useState<Record<string, number>>({});
  const [commentCountsByKey, setCommentCountsByKey] = useState<Record<string, number>>({});
  const [liveCommentCount, setLiveCommentCount] = useState<number | null>(null);
  const [persistedShareDelta, setPersistedShareDelta] = useState(0);
  const [localShareBump, setLocalShareBump] = useState(0);

  // Context lists for profile modals
  const [allToLets, setAllToLets] = useState<ToLetPost[]>([]);
  const [allFeedPosts, setAllFeedPosts] = useState<FeedPost[]>([]);
  const [followedMessIds, setFollowedMessIds] = useState<Set<string>>(() =>
    getFollowedMessIds(currentUid)
  );

  // UI state
  const [copiedLink, setCopiedLink] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [guestSignInCtx, setGuestSignInCtx] = useState<GuestSignInContext | null>(null);
  const [messProfilePost, setMessProfilePost] = useState<ToLetPost | null>(null);
  const [messProfileIdDirect, setMessProfileIdDirect] = useState<string | null>(null);
  const [profileModalTarget, setProfileModalTarget] = useState<{
    uid: string;
    name: string;
    subtitle?: string | null;
    photoURL?: string | null;
  } | null>(null);
  const [enquiryPost, setEnquiryPost] = useState<ToLetPost | null>(null);
  const [reportTarget, setReportTarget] = useState<FeedReportTarget | null>(null);

  useModalBodyLock(Boolean(lightboxUrl));
  useEscapeKey(Boolean(lightboxUrl), () => setLightboxUrl(null));

  useEffect(() => {
    setFollowedMessIds(getFollowedMessIds(currentUid));
  }, [currentUid]);

  // Fetch post directly so reloads & shared links work reliably
  useEffect(() => {
    if (!authReady) return;
    let active = true;
    setLoading(true);
    setNotFound(false);
    setLiveCommentCount(null);
    setLocalShareBump(0);

    fetchSingleFeedItemById(postId)
      .then((found) => {
        if (!active) return;
        if (!found) {
          setItem(null);
          setNotFound(true);
        } else {
          setItem(found);
          setNotFound(false);
        }
      })
      .catch(() => {
        if (active) {
          setItem(null);
          setNotFound(true);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [postId, authReady, currentUid]);

  // Live reactions & comment likes
  useEffect(() => {
    const unsub = subscribeFeedInterests((snap) => {
      setReactionCountsTotal(snap.countsByKey);
      setReactionCountsByKey(snap.reactionCountsByKey);
      setMyReactionByKey(snap.myReactionByKey);
      setCommentLikeCountsById(snap.commentLikeCountsById);
      setMyLikedCommentIds(snap.myLikedCommentIds);
      setToletShareCountsById(snap.toletShareCountsById);
    }, currentUid);
    return () => unsub();
  }, [currentUid]);

  // Live comment counts
  useEffect(() => {
    return subscribeCommentCountsByKey(setCommentCountsByKey);
  }, []);

  // Live persisted share count for this exact post
  useEffect(() => {
    if (!item) return;
    const rawId = item.kind === 'tolet' ? item.tolet.id : item.post.id;
    return subscribeSinglePostShareCount(item.kind, rawId, setPersistedShareDelta);
  }, [item]);

  // Optional background lists so author profile modals show all posts by that mess/member
  useEffect(() => {
    if (!authReady) return;
    const unsubToLets = subscribePublishedToLetPosts(setAllToLets);
    const unsubPosts = subscribeFeedPosts(setAllFeedPosts, undefined, !currentUid);
    return () => {
      unsubToLets();
      unsubPosts();
    };
  }, [authReady, currentUid]);

  // Post-login ?action=comment focus
  useEffect(() => {
    if (!authReady || !currentUid || !item) return;
    const actionParam = searchParams.get('action');
    if (!actionParam) return;
    if (actionParam === 'comment') {
      setFocusSignal((s) => s + 1);
    } else if (actionParam === 'enquire' && item.kind === 'tolet') {
      setEnquiryPost(item.tolet);
    }
    const next = new URLSearchParams(searchParams);
    next.delete('action');
    setSearchParams(next, { replace: true });
  }, [authReady, currentUid, item, searchParams, setSearchParams]);

  const openGuestSignIn = useCallback(
    (action: GuestSignInAction = 'post', targetItem?: UnifiedFeedItem | null) => {
      const t = targetItem ?? item;
      if (t) {
        setGuestSignInCtx({
          action,
          itemKey: t.key,
          postId: t.kind === 'post' ? t.post.id : undefined,
          toletId: t.kind === 'tolet' ? t.tolet.id : undefined,
          title:
            t.kind === 'tolet'
              ? `${t.tolet.messName} — ${t.tolet.area}`
              : t.post.title || t.post.body.slice(0, 80),
        });
      } else {
        setGuestSignInCtx({ action });
      }
    },
    [item]
  );

  const handleBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/');
    }
  };

  const handleReact = async (target: UnifiedFeedItem, reaction: FeedReactionType) => {
    if (!currentUid) {
      openGuestSignIn('like', target);
      return;
    }
    const prevReaction = myReactionByKey[target.key] ?? null;
    try {
      await setFeedReaction({
        uid: currentUid,
        targetType: target.kind,
        targetId: target.kind === 'tolet' ? target.tolet.id : target.post.id,
        reaction,
        prevReaction,
      });
      if (target.kind === 'tolet' && !prevReaction) {
        void trackPostEvent({
          messId: target.tolet.messId,
          postId: target.tolet.id,
          event: 'interests',
          actorUid: currentUid,
        });
      }
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('রিয়্যাকশন দেওয়া যায়নি।', 'Could not update reaction.'),
          lang
        )
      );
    }
  };

  const handleShared = async (target: UnifiedFeedItem) => {
    const rawId = target.kind === 'tolet' ? target.tolet.id : target.post.id;
    const ok = await incrementPostShareCount(target.kind, rawId);
    if (!ok) {
      setLocalShareBump((c) => c + 1);
    }
    if (target.kind === 'tolet' && currentUid) {
      void trackPostEvent({
        messId: target.tolet.messId,
        postId: target.tolet.id,
        event: 'shares',
        actorUid: currentUid,
      });
    }
  };

  const handleShareToFeed = async (target: UnifiedFeedItem, caption: string) => {
    if (!currentUid) {
      openGuestSignIn('share_to_feed', target);
      return;
    }
    const origPhoto =
      target.kind === 'tolet'
        ? target.tolet.photos?.find((p) => p.startsWith('https://'))
        : target.post.photos?.find((p) => p.startsWith('https://'));
    const origAuthor = target.kind === 'tolet' ? target.tolet.messName : target.post.authorName;
    const origTitle =
      target.kind === 'tolet'
        ? `${target.tolet.messName} — ${target.tolet.area} (৳${target.tolet.monthlyRent})`
        : target.post.title || target.post.authorName;
    const origBody =
      target.kind === 'tolet'
        ? target.tolet.description || `${target.tolet.seatsRemaining} টি সিট খালি`
        : target.post.body;
    const origArea = target.kind === 'tolet' ? target.tolet.area : target.post.area || 'বাংলাদেশ';

    await createFeedPost({
      type: 'general',
      authorUid: currentUid,
      authorName: currentName,
      authorPhotoURL: currentPhotoURL,
      authorRole: currentRole,
      area: origArea,
      title: origTitle.slice(0, 100),
      body: (
        caption.trim() ||
        bi(`${origAuthor}-এর একটি পোস্ট শেয়ার করেছেন`, `Shared a post from ${origAuthor}`)
      ).slice(0, 1000),
      photos: [],
      audience: 'public',
      preferredMemberType: 'all',
      reportMeta: {
        kind: 'shared_post',
        origType: target.kind,
        origId: target.kind === 'tolet' ? target.tolet.id : target.post.id,
        origAuthor: origAuthor.slice(0, 80),
        origTitle: origTitle.slice(0, 100),
        origBody: origBody.slice(0, 260),
        origArea: origArea.slice(0, 60),
        ...(origPhoto ? { origPhoto } : {}),
      },
    });
    await handleShared(target);
    showToast(bi('ফিডে শেয়ার করা হয়েছে!', 'Shared to your feed!'));
  };

  const handleToggleFollowMess = (messId: string) => {
    if (!currentUid) {
      setGuestSignInCtx({ action: 'follow', messId });
      return;
    }
    const next = toggleFollowMess(currentUid, messId);
    setFollowedMessIds(new Set(next));
    showToast(
      next.has(messId)
        ? bi('মেস ফলো করছেন।', 'Following mess.')
        : bi('মেস আনফলো করা হয়েছে।', 'Unfollowed mess.')
    );
  };

  const handleOfferSeat = async (post: FeedPost) => {
    if (!currentUid || !isActiveManager || !selectedMess) {
      openGuestSignIn('enquire', item);
      return;
    }
    try {
      await submitLookingPostEnquiry({
        postId: post.id,
        postTitle: post.title,
        postArea: post.area,
        seekerUid: post.authorUid,
        seekerName: post.authorName,
        messId: selectedMess.id,
        messName: selectedMess.name,
        managerUid: currentUid,
        managerName: currentName,
        message: bi(
          `আমাদের "${selectedMess.name}"-এ সিট খালি আছে। আগ্রহী হলে যোগাযোগ করুন।`,
          `We have open seat(s) at ${selectedMess.name}. Feel free to chat!`
        ),
      });
      showToast(bi('সিট অফার পাঠানো হয়েছে!', 'Seat offer sent!'));
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('অফার পাঠানো যায়নি।', 'Could not send seat offer.'),
          lang
        )
      );
    }
  };

  const handleReportItem = (target: UnifiedFeedItem) => {
    if (!currentUid) {
      openGuestSignIn('report', target);
      return;
    }
    if (target.kind === 'tolet') {
      setReportTarget({
        targetType: 'post',
        targetId: target.tolet.id,
        postId: target.tolet.id,
        messId: target.tolet.messId,
        messName: target.tolet.messName,
        postArea: target.tolet.area,
      });
    } else {
      setReportTarget({
        targetType: target.post.type,
        targetId: target.post.id,
        postId: target.post.id,
        messId: 'feed',
        messName: target.post.authorName,
        postArea: target.post.area || 'বাংলাদেশ',
      });
    }
  };

  const handleReportComment = (target: UnifiedFeedItem, comment: FeedComment) => {
    if (!currentUid) {
      openGuestSignIn('report', target);
      return;
    }
    setReportTarget({
      targetType: 'comment',
      targetId: comment.id,
      postId: target.kind === 'tolet' ? target.tolet.id : target.post.id,
      messId: target.kind === 'tolet' ? target.tolet.messId : 'feed',
      messName: comment.authorName,
      postArea: target.area || 'বাংলাদেশ',
    });
  };

  const isToLet = item?.kind === 'tolet';
  const tolet = isToLet && item ? item.tolet : null;
  const post = !isToLet && item ? item.post : null;

  const reactionCount = item ? reactionCountsTotal[item.key] ?? 0 : 0;
  const reactionCounts = item ? reactionCountsByKey[item.key] : undefined;
  const myReaction = item ? myReactionByKey[item.key] ?? null : null;
  const baseCommentCount = item ? commentCountsByKey[item.key] ?? 0 : 0;
  const displayComments = liveCommentCount ?? baseCommentCount;
  const baseLegacyShares = item
    ? item.kind === 'post'
      ? item.post.shareCount ?? 0
      : toletShareCountsById[item.tolet.id] ?? 0
    : 0;
  const shareCount = baseLegacyShares + persistedShareDelta + localShareBump;

  const scoreInfo = useMemo(
    () =>
      item
        ? computeFeedEngagementScore(item, {
            reactions: reactionCount,
            comments: displayComments,
            shares: shareCount,
          })
        : null,
    [item, reactionCount, displayComments, shareCount]
  );
  const showTrendingBadge = Boolean(
    scoreInfo &&
      (scoreInfo.isPinned ||
        scoreInfo.isFeatured ||
        scoreInfo.score >= GUEST_TRENDING_MIN_SCORE)
  );

  const currentReturnUrl = `/post/${encodeURIComponent(postId)}`;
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
  const isMessOnlyBlocked = Boolean(
    post && post.audience === 'mess_only' && !isActiveMember && post.authorUid !== currentUid && !isPlatformAdmin
  );

  const ownerUid = tolet ? tolet.ownerUid : post?.authorUid ?? '';
  const isOwner = Boolean(currentUid && ownerUid && currentUid === ownerUid);
  const displayName = tolet ? tolet.messName : post?.authorName ?? '';
  const avatarUrl = !isToLet ? post?.authorPhotoURL ?? null : null;
  const initial = (displayName || 'M').trim().slice(0, 1).toUpperCase();
  const isVerified = tolet
    ? tolet.verified
    : Boolean(post && (post.authorRole === 'admin' || post.authorRole === 'manager'));
  const timeLabel = item ? formatFeedRelativeTime(item.createdAtMs, lang) : '';
  const bodyText = tolet ? tolet.description : post?.body ?? '';
  const photos = tolet ? tolet.photos : post?.photos ?? [];
  const activeReactionObj = myReaction ? REACTION_MAP.get(myReaction) : null;
  const topEmojis = FEED_REACTIONS.filter((r) => (reactionCounts?.[r.id] ?? 0) > 0)
    .sort((a, b) => (reactionCounts?.[b.id] ?? 0) - (reactionCounts?.[a.id] ?? 0))
    .slice(0, 3);

  const handleAuthorTap = () => {
    if (tolet) {
      setMessProfilePost(tolet);
    } else if (post) {
      setProfileModalTarget({
        uid: post.authorUid,
        name: post.authorName,
        subtitle: post.type === 'tips' ? post.authorMessName : post.area,
        photoURL: post.authorPhotoURL ?? null,
      });
    }
  };

  const handleCopyLink = async () => {
    if (!item) return;
    await copyTextSafely(getPostShareUrl(item));
    setCopiedLink(true);
    void handleShared(item);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  return (
    <div className="relative overflow-x-clip min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F3F7F4] dark:bg-[#0D1411] text-[#14201A] dark:text-[#EDF3EF] flex flex-col">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(ellipse_65%_50%_at_10%_0%,rgba(11,93,59,0.12),transparent_60%),radial-gradient(ellipse_55%_45%_at_92%_8%,rgba(249,115,22,0.09),transparent_55%)]"
      />

      {/* Sticky Top Header */}
      <header className="sticky top-[var(--env-bar-height)] z-40 h-14 sm:h-16 bg-white/78 dark:bg-[#131F19]/78 backdrop-blur-xl border-b border-white/75 dark:border-white/10 shadow-[0_2px_18px_rgba(11,93,59,0.05)]">
        <div className="h-full max-w-[920px] mx-auto px-2.5 sm:px-5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0">
            <button
              type="button"
              onClick={handleBack}
              aria-label={bi('ফিরে যান', 'Back')}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/75 dark:bg-[#1B2B23]/80 border border-[#E3E9E4] dark:border-white/10 hover:bg-[#EAF4EE] dark:hover:bg-[#1C3A2C] text-[#14201A] dark:text-[#F0F5F2] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <Link to={isGuest ? '/' : '/app/feed'} className="shrink-0 flex items-center">
              <BrandLogo size="sm" />
            </Link>
          </div>

          {isGuest ? (
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void setLanguage(bn ? 'en' : 'bn')}
                className="min-h-[34px] sm:min-h-[38px] px-2 sm:px-2.5 rounded-xl border border-[#DCE5DF] dark:border-white/15 bg-white/75 dark:bg-[#1B2B23]/75 text-[11px] font-bold text-[#14201A] dark:text-[#EDF3EF] whitespace-nowrap cursor-pointer"
                aria-label={bn ? 'Switch to English' : 'বাংলায় পরিবর্তন করুন'}
              >
                {bn ? 'EN' : 'বাংলা'}
              </button>
              <button
                type="button"
                onClick={() =>
                  navigate(`/login?next=${encodeURIComponent(currentReturnUrl)}`)
                }
                className="min-h-[34px] sm:min-h-[38px] px-2 sm:px-3.5 rounded-xl border border-[#0B5D3B]/30 bg-white/85 dark:bg-[#173025]/85 text-[#0B5D3B] dark:text-[#6EE7B7] text-[11px] sm:text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 hidden sm:inline" />
                <span>{bi('সাইন ইন', 'Sign in')}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  navigate(`/login?mode=signup&next=${encodeURIComponent(currentReturnUrl)}`)
                }
                className="min-h-[34px] sm:min-h-[38px] px-2 sm:px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-[11px] sm:text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap shrink-0 shadow-[0_4px_12px_rgba(11,93,59,0.2)] cursor-pointer"
              >
                <UserPlus className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 hidden sm:inline" />
                <span>{bi('অ্যাকাউন্ট খুলুন', 'Sign up')}</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 shrink-0">
              <NotificationBell />
            </div>
          )}
        </div>
      </header>

      <main className="relative z-10 flex-1 w-full max-w-[700px] mx-auto px-3 sm:px-5 pt-4 sm:pt-6 pb-10">
        {loading ? (
          <div className="rounded-2xl bg-white/80 dark:bg-[#17211C]/80 backdrop-blur-xl border border-white/85 dark:border-white/10 p-10 flex flex-col items-center justify-center gap-2.5">
            <Loader2 className="w-6 h-6 animate-spin text-[#0B5D3B]" />
            <p className="text-xs font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
              {bi('পোস্ট লোড হচ্ছে…', 'Loading post…')}
            </p>
          </div>
        ) : notFound || !item ? (
          <div className="rounded-2xl bg-white/80 dark:bg-[#17211C]/80 backdrop-blur-xl border border-white/85 dark:border-white/10 p-8 text-center space-y-3">
            <h1 className="text-base font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
              {bi('পোস্টটি পাওয়া যায়নি', 'Post not found')}
            </h1>
            <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
              {bi(
                'পোস্টটি মুছে ফেলা হতে পারে অথবা এটি দেখার জন্য সাইন ইন প্রয়োজন হতে পারে।',
                'This post may have been removed or may require signing in to view.'
              )}
            </p>
            <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
              <button
                type="button"
                onClick={handleBack}
                className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold cursor-pointer"
              >
                {bi('ফিডে ফিরে যান', 'Back to feed')}
              </button>
              {isGuest && (
                <button
                  type="button"
                  onClick={() => navigate(`/login?next=${encodeURIComponent(currentReturnUrl)}`)}
                  className="min-h-[42px] px-4 rounded-xl border border-[#0B5D3B]/30 text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold cursor-pointer"
                >
                  {bi('সাইন ইন', 'Sign in')}
                </button>
              )}
            </div>
          </div>
        ) : isMessOnlyBlocked ? (
          <div className="rounded-2xl bg-white/80 dark:bg-[#17211C]/80 backdrop-blur-xl border border-white/85 dark:border-white/10 p-8 text-center space-y-3">
            <div className="w-11 h-11 mx-auto rounded-2xl bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <h1 className="text-base font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
              {bi('এটি শুধুমাত্র মেস সদস্যদের পোস্ট', 'Members-only post')}
            </h1>
            <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
              {bi(
                'এই পোস্টটি দেখতে আপনার অ্যাকাউন্টে সাইন ইন করুন।',
                'Sign in with your MessFamily account to view this post.'
              )}
            </p>
            <button
              type="button"
              onClick={() => navigate(`/login?next=${encodeURIComponent(currentReturnUrl)}`)}
              className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-extrabold cursor-pointer"
            >
              {bi('সাইন ইন করুন', 'Sign in')}
            </button>
          </div>
        ) : (
          <article className="rounded-2xl bg-white/88 dark:bg-[#17211C]/90 backdrop-blur-xl border border-white/90 dark:border-white/10 shadow-[0_12px_40px_rgba(11,93,59,0.08)] overflow-hidden">
            {adminMeta?.pinned && (
              <div className="px-4 py-1.5 bg-[#EAF4EE] dark:bg-[#142D22] border-b border-[#0B5D3B]/15 flex items-center gap-1.5 text-[11px] font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7]">
                <Pin className="w-3 h-3 shrink-0" />
                <span>{bi('পিন করা পোস্ট', 'Pinned by MessFamily')}</span>
              </div>
            )}

            {/* Author Header */}
            <header className="px-4 pt-4 pb-3 flex items-start justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={handleAuthorTap}
                  className="w-11 h-11 rounded-full overflow-hidden bg-[#0B5D3B] text-white font-extrabold text-sm flex items-center justify-center shrink-0 cursor-pointer"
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
                      onClick={handleAuthorTap}
                      className="text-[15px] font-bold text-[#14201A] dark:text-[#EDF3EF] hover:underline cursor-pointer text-left"
                    >
                      {displayName}
                    </button>
                    {isVerified && (
                      <BadgeCheck className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                    )}
                    {showTrendingBadge && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FFF7ED] dark:bg-[#2F1D10] border border-[#F97316]/30 px-1.5 py-0.5 text-[10.5px] font-extrabold text-[#C2410C] dark:text-[#FDBA74] leading-none whitespace-nowrap">
                        <Flame className="w-2.5 h-2.5" />
                        {bi('জনপ্রিয়', 'Trending')}
                      </span>
                    )}
                    {tolet && (
                      <span className="inline-flex items-center rounded-full bg-[#FFF7ED] dark:bg-[#2F1D10] px-1.5 py-0.5 text-[10.5px] font-bold text-[#C2410C] dark:text-[#FDBA74] leading-none whitespace-nowrap">
                        {bi('সিট খালি', 'Seat vacant')}
                      </span>
                    )}
                    {post?.type === 'looking' && (
                      <span className="text-[11px] font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">
                        · {bi('সিট চাই', 'Looking')}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-[#5B6B62] dark:text-[#9CB0A5] mt-0.5 tabular-nums flex-wrap">
                    {timeLabel && <span>{timeLabel}</span>}
                    <span aria-hidden="true">·</span>
                    {post?.audience === 'mess_only' ? (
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
                    onClick={() => handleReportItem(item)}
                    title={bi('রিপোর্ট করুন', 'Report post')}
                    aria-label={bi('রিপোর্ট করুন', 'Report post')}
                    className="w-10 h-10 rounded-full hover:bg-[#FEF2F2] dark:hover:bg-[#311618] text-[#5B6B62] hover:text-[#DC2626] dark:text-[#A7B8AE] flex items-center justify-center cursor-pointer"
                  >
                    <Flag className="w-4 h-4" />
                  </button>
                )}
              </div>
            </header>

            {/* Full Post Body */}
            <div className="px-4 pb-3 space-y-3">
              {post && post.type !== 'general' && post.type !== 'mess_report' && !isAdCard && post.title && (
                <h1 className="text-lg font-extrabold text-[#14201A] dark:text-[#EDF3EF] leading-snug">
                  {post.title}
                </h1>
              )}

              {!isAdCard && bodyText && (
                <p className="text-[15.5px] leading-relaxed text-[#14201A] dark:text-[#E7EFEA] whitespace-pre-wrap break-words">
                  {bodyText}
                </p>
              )}

              {post && isSpecialAdminCard && (
                <AdminFeedCardBody
                  post={post}
                  currentUid={currentUid}
                  onOpenMessById={(messId) => {
                    setMessProfilePost(null);
                    setMessProfileIdDirect(messId);
                  }}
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
                      onClick={() => setMessProfilePost(tolet)}
                      className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-xs font-bold text-[#14201A] dark:text-[#EDF3EF] cursor-pointer"
                    >
                      {bi('মেস প্রোফাইল', 'Mess profile')}
                    </button>
                    {!isOwner && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!currentUid) {
                            openGuestSignIn('enquire', item);
                            return;
                          }
                          setEnquiryPost(tolet);
                        }}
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
                  {isActiveManager && !isOwner && post.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => void handleOfferSeat(post)}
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
                        className="w-full max-h-[520px] object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Live Counts Row */}
            <div className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums border-t border-[#E3E9E4]/60 dark:border-[#2A3830]/60">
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
                    openGuestSignIn('like', item);
                    return;
                  }
                  void handleReact(item, myReaction ?? 'like');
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
                    openGuestSignIn('comment', item);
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
                onClick={() => setShareOpen(true)}
                className="w-full min-h-[44px] rounded-xl text-[13px] font-bold text-[#5B6B62] dark:text-[#A7B8AE] inline-flex items-center justify-center gap-1.5 hover:bg-[#F2F4F2] dark:hover:bg-[#223029] transition-colors cursor-pointer"
              >
                <Share2 className="w-[18px] h-[18px]" />
                <span>{bi('শেয়ার', 'Share')}</span>
              </button>
            </div>

            {/* Embedded Full Comments Thread */}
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
              currentMessName={isActiveManager ? selectedMess?.name ?? null : null}
              commentLikeCountsById={commentLikeCountsById}
              myLikedCommentIds={myLikedCommentIds}
              onRequireSignIn={() => openGuestSignIn('comment', item)}
              onOpenProfile={(uid, name, subtitle) =>
                setProfileModalTarget({ uid, name, subtitle })
              }
              onReportComment={(comment) => handleReportComment(item, comment)}
              onCountChange={setLiveCommentCount}
            />
          </article>
        )}
      </main>

      <footer className="relative z-10 py-6 text-center text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
        <DevelopedByXadik />
      </footer>

      {/* Portaled Modals (guaranteed stacking above header & TEST banner) */}
      <FeedGuestSignInSheet
        context={guestSignInCtx}
        onClose={() => setGuestSignInCtx(null)}
      />

      {shareOpen && item && (
        <FeedShareSheet
          item={item}
          canShareToFeed={Boolean(currentUid)}
          onRequireSignIn={() => {
            setShareOpen(false);
            openGuestSignIn('share_to_feed', item);
          }}
          onClose={() => setShareOpen(false)}
          onShared={handleShared}
          onShareToFeed={handleShareToFeed}
        />
      )}

      {(messProfilePost || messProfileIdDirect) && (
        <MessProfileModal
          post={messProfilePost}
          messId={messProfilePost?.messId || messProfileIdDirect || undefined}
          messToLetPosts={allToLets}
          messFeedPosts={allFeedPosts}
          isFollowed={followedMessIds.has(
            messProfilePost?.messId || messProfileIdDirect || ''
          )}
          onToggleFollow={handleToggleFollowMess}
          isOwner={Boolean(
            currentUid &&
              (messProfilePost?.ownerUid === currentUid ||
                (isActiveManager &&
                  selectedMess?.id === (messProfilePost?.messId || messProfileIdDirect)))
          )}
          onEnquire={(tp) => {
            if (!currentUid) {
              setGuestSignInCtx({
                action: 'enquire',
                toletId: tp.id,
                messId: tp.messId,
                title: `${tp.messName} — ${tp.area}`,
              });
              return;
            }
            setEnquiryPost(tp);
          }}
          onClose={() => {
            setMessProfilePost(null);
            setMessProfileIdDirect(null);
          }}
        />
      )}

      {profileModalTarget && (
        <PublicProfilePerformanceModal
          userId={profileModalTarget.uid}
          userName={profileModalTarget.name}
          userPhotoURL={
            profileModalTarget.photoURL ??
            (currentUid === profileModalTarget.uid ? currentPhotoURL : null)
          }
          subtitle={profileModalTarget.subtitle}
          mode={currentUid === profileModalTarget.uid ? 'self' : 'public'}
          memberPosts={allFeedPosts}
          onClose={() => setProfileModalTarget(null)}
        />
      )}

      {enquiryPost && currentUid && (
        <FeedEnquiryModal
          post={enquiryPost}
          uid={currentUid}
          userName={currentName}
          onClose={() => setEnquiryPost(null)}
          onSent={(pid) => {
            if (enquiryPost.messId) {
              void trackPostEvent({
                messId: enquiryPost.messId,
                postId: pid,
                event: 'enquiries',
                actorUid: currentUid,
              });
            }
          }}
        />
      )}

      {reportTarget && currentUid && (
        <FeedReportModal
          target={reportTarget}
          uid={currentUid}
          userName={currentName}
          onClose={() => setReportTarget(null)}
        />
      )}

      {lightboxUrl &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            onClick={() => setLightboxUrl(null)}
            className="fixed inset-0 z-[95] bg-black/90 p-4 flex items-center justify-center cursor-zoom-out"
          >
            <button
              type="button"
              onClick={() => setLightboxUrl(null)}
              aria-label={bi('বন্ধ করুন', 'Close')}
              className="absolute top-[calc(var(--env-bar-height)+0.75rem)] right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5 text-white" />
            </button>
            <img
              src={lightboxUrl}
              alt={displayName}
              referrerPolicy="no-referrer"
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[88vh] rounded-2xl object-contain"
            />
          </div>,
          document.body
        )}
    </div>
  );
};
