import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  Bookmark,
  Building2,
  CheckCircle2,
  ImagePlus,
  MapPin,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
  UserSearch,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useMess } from '../../contexts/MessContext';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import { getSafeUiErrorMessage } from '../../lib/authErrors';
import { isSuperAdminEmail } from '../../lib/adminConfig';
import { resolveAdminAccess } from '../../lib/adminService';
import { trackPostEvent } from '../../lib/feedAnalyticsService';
import {
  buildUnifiedFeedItems,
  DEFAULT_FEED_FILTER,
  FEED_POPULAR_AREAS,
  filterAndSortUnifiedFeed,
  isAdminFeedPostVisibleToViewer,
  makeFeedItemKey,
  type FeedAuthorRole,
  type FeedComment,
  type FeedFilterChip,
  type FeedFilterState,
  type FeedPost,
  type FeedPostType,
  type FeedReactionType,
  type UnifiedFeedItem,
} from '../../lib/feedEngine';
import {
  deleteFeedPost,
  fetchCommentCountsByKey,
  getBlockedUserIds,
  getFollowedMessIds,
  incrementFeedPostShareCount,
  setFeedPostStatus,
  setFeedReaction,
  subscribeFeedInterests,
  subscribeFeedPosts,
  subscribeMySavedPosts,
  toggleBlockUser,
  toggleFollowMess,
  toggleSavedFeedPost,
} from '../../lib/feedService';
import {
  TOLET_AREAS,
  type ToLetEnquiry,
  type ToLetPost,
} from '../../lib/toLetEngine';
import {
  deleteToLetPost,
  setToLetPostStatus,
  submitLookingPostEnquiry,
  subscribeAllUserEnquiries,
  subscribeMessToLetPosts,
  subscribePublishedToLetPosts,
} from '../../lib/toLetService';
import { CrossPromoCard } from '../CrossPromoCard';
import { PublicProfilePerformanceModal } from '../PublicProfilePerformanceModal';
import { ToLetEnquiryChatModal } from '../ToLetEnquiryChatModal';
import {
  FeedEnquiryModal,
  FeedReportModal,
  ToLetFeedComposerModal,
  type FeedReportTarget,
} from './FeedComposerModals';
import { FeedCreatePostSheet } from './FeedCreatePostSheet';
import { FeedPostCard } from './FeedPostCard';
import { FeedShareSheet } from './FeedShareSheet';
import { MessProfileModal } from './MessProfileModal';
import { SeatMatchPrefModal } from './SeatMatchPrefModal';
import { subscribeMySeatMatchPref } from '../../lib/seatMatchingService';
import type { SeatMatchPref } from '../../lib/seatMatchingEngine';

const AREA_PREF_KEY = 'mm_feed_area_pref';
const PAGE_BATCH = 10;

const FeedCardSkeleton: React.FC = () => (
  <div className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] p-4 space-y-3 animate-pulse">
    <div className="flex items-center gap-2.5">
      <div className="w-10 h-10 rounded-full bg-[#E3E9E4] dark:bg-[#24322B]" />
      <div className="space-y-1.5 flex-1">
        <div className="h-3.5 w-36 rounded bg-[#E3E9E4] dark:bg-[#24322B]" />
        <div className="h-2.5 w-24 rounded bg-[#EDF1EE] dark:bg-[#1E2A23]" />
      </div>
    </div>
    <div className="space-y-2">
      <div className="h-3 w-full rounded bg-[#EDF1EE] dark:bg-[#1E2A23]" />
      <div className="h-3 w-5/6 rounded bg-[#EDF1EE] dark:bg-[#1E2A23]" />
    </div>
    <div className="h-44 w-full rounded-xl bg-[#EDF1EE] dark:bg-[#1E2A23]" />
    <div className="grid grid-cols-3 gap-2 pt-1 border-t border-[#EDF1EE] dark:border-[#24322B]">
      <div className="h-9 rounded-lg bg-[#EDF1EE] dark:bg-[#1E2A23]" />
      <div className="h-9 rounded-lg bg-[#EDF1EE] dark:bg-[#1E2A23]" />
      <div className="h-9 rounded-lg bg-[#EDF1EE] dark:bg-[#1E2A23]" />
    </div>
  </div>
);

export const FeedHomeView: React.FC = () => {
  const { user, profile } = useAuth();
  const { selectedMess } = useMess();
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const isActiveMember = Boolean(
    selectedMess && selectedMess.myStatus === 'active' && !selectedMess.deactivated
  );
  const isActiveManager = Boolean(
    isActiveMember && selectedMess?.myRole === 'manager'
  );

  // Admin detection for Mess Report posting (Firestore rules strictly enforce platformMgrOrSuper())
  const [isPlatformAdmin, setIsPlatformAdmin] = useState<boolean>(() =>
    isSuperAdminEmail(user?.email)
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

  const currentUid = user?.uid ?? null;
  const currentName =
    profile?.name ||
    user?.displayName ||
    (user?.email ? user.email.split('@')[0] : bi('ব্যবহারকারী', 'User'));
  const currentPhotoURL = profile?.photoURL || user?.photoURL || null;
  const currentRole: FeedAuthorRole = isPlatformAdmin
    ? 'admin'
    : isActiveManager
    ? 'manager'
    : isActiveMember
    ? 'member'
    : 'user';
  const isFeedBanned = profile?.feedBanned === true;

  // --- Data subscriptions ---
  const [publicToLets, setPublicToLets] = useState<ToLetPost[]>([]);
  const [ownMessToLets, setOwnMessToLets] = useState<ToLetPost[]>([]);
  const [feedPosts, setFeedPosts] = useState<FeedPost[]>([]);
  const [toLetLoading, setToLetLoading] = useState(true);
  const [feedLoading, setFeedLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [reactionCountsTotal, setReactionCountsTotal] = useState<Record<string, number>>({});
  const [reactionCountsByKey, setReactionCountsByKey] = useState<
    Record<string, Partial<Record<FeedReactionType, number>>>
  >({});
  const [myReactionByKey, setMyReactionByKey] = useState<Record<string, FeedReactionType>>({});
  const [savedKeys, setSavedKeys] = useState<Set<string>>(new Set());
  const [commentCountsByKey, setCommentCountsByKey] = useState<Record<string, number>>({});
  const [shareBumpByKey, setShareBumpByKey] = useState<Record<string, number>>({});
  const [myEnquiries, setMyEnquiries] = useState<ToLetEnquiry[]>([]);
  const [matchPref, setMatchPref] = useState<SeatMatchPref | null>(null);

  // Per-user local preferences (follow mess & block user)
  const [followedMessIds, setFollowedMessIds] = useState<Set<string>>(() =>
    getFollowedMessIds(currentUid)
  );
  const [blockedUserIds, setBlockedUserIds] = useState<Set<string>>(() =>
    getBlockedUserIds(currentUid)
  );

  useEffect(() => {
    setFollowedMessIds(getFollowedMessIds(currentUid));
    setBlockedUserIds(getBlockedUserIds(currentUid));
  }, [currentUid]);

  // --- Filters & UI state ---
  const [filter, setFilter] = useState<FeedFilterState>(() => {
    const saved = (() => {
      try {
        return localStorage.getItem(AREA_PREF_KEY) || '';
      } catch {
        return '';
      }
    })();
    return {
      ...DEFAULT_FEED_FILTER,
      area: saved || 'all',
    };
  });
  const [savedOnly, setSavedOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_BATCH);
  const [openCommentKey, setOpenCommentKey] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // --- Modals ---
  const [createSheetState, setCreateSheetState] = useState<{
    open: boolean;
    initialType: FeedPostType;
    openPhotoPicker: boolean;
    editingPost: FeedPost | null;
  }>({ open: false, initialType: 'general', openPhotoPicker: false, editingPost: null });
  const [toLetComposerOpen, setToLetComposerOpen] = useState(false);
  const [editingToLet, setEditingToLet] = useState<ToLetPost | null>(null);
  const [shareItem, setShareItem] = useState<UnifiedFeedItem | null>(null);
  const [messProfilePost, setMessProfilePost] = useState<ToLetPost | null>(null);
  const [messProfileIdDirect, setMessProfileIdDirect] = useState<string | null>(null);
  const [profileModalTarget, setProfileModalTarget] = useState<{
    uid: string;
    name: string;
    subtitle?: string | null;
    photoURL?: string | null;
  } | null>(null);
  const [enquiryPost, setEnquiryPost] = useState<ToLetPost | null>(null);
  const [activeChatEnquiry, setActiveChatEnquiry] = useState<ToLetEnquiry | null>(null);
  const [reportTarget, setReportTarget] = useState<FeedReportTarget | null>(null);
  const [seatMatchModalOpen, setSeatMatchModalOpen] = useState(false);

  const sentinelRef = useRef<HTMLDivElement | null>(null);

  // Subscribe to published to-lets
  useEffect(() => {
    setToLetLoading(true);
    const unsub = subscribePublishedToLetPosts(
      (list) => {
        setPublicToLets(list);
        setToLetLoading(false);
        setLoadError(null);
      },
      () => {
        setToLetLoading(false);
        setLoadError(bi('সিট পোস্ট লোড করা যায়নি।', 'Could not load seat posts.'));
      }
    );
    return () => unsub();
  }, [refreshTick, bi]);

  // Subscribe to manager's own mess to-lets (includes paused/draft)
  useEffect(() => {
    if (!isActiveManager || !selectedMess?.id) {
      setOwnMessToLets([]);
      return;
    }
    const unsub = subscribeMessToLetPosts(
      selectedMess.id,
      true,
      (list) => setOwnMessToLets(list)
    );
    return () => unsub();
  }, [isActiveManager, selectedMess?.id]);

  // Subscribe to general / looking / tips / mess_report posts
  useEffect(() => {
    setFeedLoading(true);
    const unsub = subscribeFeedPosts(
      (list) => {
        setFeedPosts(list);
        setFeedLoading(false);
      },
      () => {
        setFeedLoading(false);
      }
    );
    return () => unsub();
  }, [refreshTick]);

  // Reactions / Interests
  useEffect(() => {
    const unsub = subscribeFeedInterests((snap) => {
      setReactionCountsTotal(snap.countsByKey);
      setReactionCountsByKey(snap.reactionCountsByKey);
      setMyReactionByKey(snap.myReactionByKey);
    }, currentUid);
    return () => unsub();
  }, [currentUid]);

  // Saved posts
  useEffect(() => {
    if (!currentUid) {
      setSavedKeys(new Set());
      return;
    }
    const unsub = subscribeMySavedPosts(currentUid, setSavedKeys);
    return () => unsub();
  }, [currentUid]);

  // Comment counts snapshot
  useEffect(() => {
    fetchCommentCountsByKey().then(setCommentCountsByKey).catch(() => {});
  }, [refreshTick, feedPosts.length, publicToLets.length]);

  // User enquiries
  useEffect(() => {
    if (!currentUid) {
      setMyEnquiries([]);
      return;
    }
    const unsub = subscribeAllUserEnquiries(currentUid, true, setMyEnquiries);
    return () => unsub();
  }, [currentUid]);

  // Seat match pref
  useEffect(() => {
    if (!currentUid) {
      setMatchPref(null);
      return;
    }
    const unsub = subscribeMySeatMatchPref(currentUid, setMatchPref);
    return () => unsub();
  }, [currentUid]);

  // Handle ?post=, ?mess=, and ?member= deep links
  useEffect(() => {
    const postParam = searchParams.get('post');
    const messParam = searchParams.get('mess');
    const memberParam = searchParams.get('member');
    if (postParam || messParam || memberParam) {
      const next = new URLSearchParams(searchParams);
      if (postParam) {
        setOpenCommentKey(makeFeedItemKey('post', postParam));
        next.delete('post');
      }
      if (messParam) {
        setMessProfileIdDirect(messParam);
        next.delete('mess');
      }
      if (memberParam) {
        setProfileModalTarget({
          uid: memberParam,
          name: memberParam === currentUid ? currentName : '',
        });
        next.delete('member');
      }
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, currentUid, currentName]);

  // Reset pagination on filter change
  useEffect(() => {
    setVisibleCount(PAGE_BATCH);
  }, [filter.chip, filter.area, filter.search, filter.sortBy, savedOnly]);

  // Persist area preference
  useEffect(() => {
    try {
      if (filter.area && filter.area !== 'all') localStorage.setItem(AREA_PREF_KEY, filter.area);
      else localStorage.removeItem(AREA_PREF_KEY);
    } catch {
      // ignore storage errors
    }
  }, [filter.area]);

  // Merge published + manager's own tolets (without duplicating)
  const mergedToLets = useMemo(() => {
    const byId = new Map<string, ToLetPost>();
    for (const p of publicToLets) byId.set(p.id, p);
    for (const p of ownMessToLets) {
      if (p.status === 'published' || p.status === 'paused' || p.status === 'closed') {
        byId.set(p.id, p);
      }
    }
    return Array.from(byId.values());
  }, [publicToLets, ownMessToLets]);

  const allItems = useMemo(() => {
    const unified = buildUnifiedFeedItems(mergedToLets, feedPosts);
    return unified.filter((item) => {
      const ownerUid = item.kind === 'tolet' ? item.tolet.ownerUid : item.post.authorUid;
      if (blockedUserIds.has(ownerUid)) return false;
      if (item.kind === 'post') {
        if (
          !isAdminFeedPostVisibleToViewer(item.post, {
            isPlatformAdmin,
            isActiveManager,
            isActiveMember,
          })
        ) {
          return false;
        }
        // Respect mess_only audience on general/tips posts
        if (item.post.audience === 'mess_only') {
          if (!isActiveMember && item.post.authorUid !== currentUid && !isPlatformAdmin) {
            return false;
          }
        }
      }
      return true;
    });
  }, [mergedToLets, feedPosts, blockedUserIds, isActiveMember, isActiveManager, currentUid, isPlatformAdmin]);

  const filteredItems = useMemo(() => {
    if (savedOnly) {
      return allItems.filter((item) => savedKeys.has(item.key));
    }
    return filterAndSortUnifiedFeed(allItems, filter);
  }, [allItems, filter, savedKeys, savedOnly]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount]
  );
  const hasMore = visibleItems.length < filteredItems.length;

  // Infinite scroll sentinel
  useEffect(() => {
    if (!hasMore || !sentinelRef.current) return;
    const node = sentinelRef.current;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleCount((prev) => prev + PAGE_BATCH);
        }
      },
      { rootMargin: '280px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, visibleItems.length]);

  const requireSignIn = useCallback(() => {
    navigate('/login?redirect=/feed');
  }, [navigate]);

  const handleReact = async (item: UnifiedFeedItem, reaction: FeedReactionType) => {
    if (!currentUid) {
      requireSignIn();
      return;
    }
    const prevReaction = myReactionByKey[item.key] ?? null;
    try {
      await setFeedReaction({
        uid: currentUid,
        targetType: item.kind,
        targetId: item.kind === 'tolet' ? item.tolet.id : item.post.id,
        reaction,
        prevReaction,
      });
      if (item.kind === 'tolet' && !prevReaction) {
        void trackPostEvent({
          messId: item.tolet.messId,
          postId: item.tolet.id,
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

  const handleToggleSave = async (item: UnifiedFeedItem) => {
    if (!currentUid) {
      requireSignIn();
      return;
    }
    const currentlySaved = savedKeys.has(item.key);
    try {
      await toggleSavedFeedPost({
        uid: currentUid,
        targetType: item.kind,
        targetId: item.kind === 'tolet' ? item.tolet.id : item.post.id,
        currentlySaved,
      });
      showToast(
        currentlySaved
          ? bi('সেভ তালিকা থেকে সরানো হয়েছে।', 'Removed from saved.')
          : bi('পোস্ট সেভ হয়েছে।', 'Post saved.')
      );
      if (item.kind === 'tolet' && !currentlySaved) {
        void trackPostEvent({
          messId: item.tolet.messId,
          postId: item.tolet.id,
          event: 'saves',
          actorUid: currentUid,
        });
      }
    } catch {
      showToast(bi('সেভ করা যায়নি।', 'Could not update saved state.'));
    }
  };

  const handleShared = async (item: UnifiedFeedItem) => {
    setShareBumpByKey((prev) => ({
      ...prev,
      [item.key]: (prev[item.key] ?? 0) + 1,
    }));
    if (item.kind === 'post') {
      await incrementFeedPostShareCount(item.post.id);
    } else if (currentUid) {
      void trackPostEvent({
        messId: item.tolet.messId,
        postId: item.tolet.id,
        event: 'shares',
        actorUid: currentUid,
      });
    }
  };

  const handleToggleFollowMess = (messId: string) => {
    if (!currentUid) {
      requireSignIn();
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

  const handleBlockUser = (targetUid: string, targetName: string) => {
    if (!currentUid) {
      requireSignIn();
      return;
    }
    const next = toggleBlockUser(currentUid, targetUid);
    setBlockedUserIds(new Set(next));
    showToast(
      bi(`${targetName}-কে ব্লক করা হয়েছে।`, `Blocked ${targetName}.`)
    );
  };

  const handleOfferSeat = async (post: FeedPost) => {
    if (!currentUid || !isActiveManager || !selectedMess) {
      requireSignIn();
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
          `${selectedMess.name}-এ সিট খালি আছে। আপনি আগ্রহী হলে কথা বলতে পারেন।`,
          `We have an open seat at ${selectedMess.name}. Let's chat if interested.`
        ),
      });
      showToast(bi('সিট অফার পাঠানো হয়েছে!', 'Seat offer sent!'));
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('অফার পাঠানো যায়নি।', 'Could not send offer.'),
          lang
        )
      );
    }
  };

  const handleReportItem = (item: UnifiedFeedItem) => {
    if (item.kind === 'tolet') {
      setReportTarget({
        targetType: 'post',
        targetId: item.tolet.id,
        postId: item.tolet.id,
        messId: item.tolet.messId,
        messName: item.tolet.messName,
        postArea: item.tolet.area,
      });
    } else {
      setReportTarget({
        targetType: item.post.type,
        targetId: item.post.id,
        postId: item.post.id,
        messId: item.post.authorMessId ?? 'feed',
        messName: item.post.authorMessName ?? item.post.title,
        postArea: item.post.area,
      });
    }
  };

  const handleReportComment = (item: UnifiedFeedItem, comment: FeedComment) => {
    setReportTarget({
      targetType: 'comment',
      targetId: comment.id,
      postId: item.kind === 'tolet' ? item.tolet.id : item.post.id,
      messId: item.kind === 'tolet' ? item.tolet.messId : 'feed',
      messName: comment.authorName,
      postArea: item.kind === 'tolet' ? item.tolet.area : item.post.area,
    });
  };

  const handleDeleteFeedPost = async (post: FeedPost) => {
    try {
      await deleteFeedPost(post.id);
      showToast(bi('পোস্ট মুছে ফেলা হয়েছে।', 'Post deleted.'));
    } catch {
      showToast(bi('পোস্ট মুছা যায়নি।', 'Could not delete post.'));
    }
  };

  const handleToggleFeedPostStatus = async (post: FeedPost) => {
    const next = post.status === 'active' ? 'closed' : 'active';
    try {
      await setFeedPostStatus(post.id, next);
      showToast(
        next === 'closed'
          ? bi('পোস্ট বন্ধ করা হয়েছে।', 'Post marked fulfilled.')
          : bi('পোস্ট আবার চালু হয়েছে।', 'Post reopened.')
      );
    } catch {
      showToast(bi('অবস্থা বদলানো যায়নি।', 'Could not update status.'));
    }
  };

  const handleToggleToLetStatus = async (post: ToLetPost) => {
    const next = post.status === 'published' ? 'paused' : 'published';
    try {
      await setToLetPostStatus({ postId: post.id, status: next });
      showToast(
        next === 'paused'
          ? bi('সিট পোস্ট পজ করা হয়েছে।', 'Seat post paused.')
          : bi('সিট পোস্ট আবার চালু হয়েছে।', 'Seat post published.')
      );
    } catch {
      showToast(bi('অবস্থা বদলানো যায়নি।', 'Could not update seat post.'));
    }
  };

  const handleDeleteToLetPost = async (post: ToLetPost) => {
    try {
      await deleteToLetPost(post.id);
      showToast(bi('সিট পোস্ট মুছে ফেলা হয়েছে।', 'Seat post deleted.'));
    } catch {
      showToast(bi('সিট পোস্ট মুছা যায়নি।', 'Could not delete seat post.'));
    }
  };

  const openComposer = (initialType: FeedPostType = 'general', openPhotoPicker = false) => {
    if (!currentUid) {
      requireSignIn();
      return;
    }
    if (isFeedBanned) {
      showToast(bi('আপনার পোস্ট করার অনুমতি সাময়িকভাবে বন্ধ আছে।', 'Your posting access is temporarily paused.'));
      return;
    }
    setCreateSheetState({
      open: true,
      initialType,
      openPhotoPicker,
      editingPost: null,
    });
  };

  const openToLetComposer = (editPost: ToLetPost | null = null) => {
    if (!currentUid) {
      requireSignIn();
      return;
    }
    if (!isActiveManager || !selectedMess) {
      showToast(
        bi(
          'শুধুমাত্র মেস ম্যানেজার সিট খালি পোস্ট করতে পারবেন।',
          'Only mess managers can create seat-vacant posts.'
        )
      );
      return;
    }
    setEditingToLet(editPost);
    setToLetComposerOpen(true);
  };

  const chips: Array<{ key: FeedFilterChip; label: string }> = [
    { key: 'all', label: bi('সব', 'All') },
    { key: 'post', label: bi('পোস্ট', 'Posts') },
    { key: 'seat', label: bi('সিট খালি', 'Seats') },
    { key: 'looking', label: bi('সিট চাই', 'Looking') },
    { key: 'tips', label: bi('টিপস', 'Tips') },
    { key: 'report', label: bi('রিপোর্ট', 'Reports') },
  ];

  const isLoading = toLetLoading && feedLoading;
  const activeEnquiries = myEnquiries.slice(0, 3);
  const avatarInitial = (currentName || 'U').trim().slice(0, 1).toUpperCase();
  const hasActiveArea = Boolean(filter.area && filter.area !== 'all');

  return (
    <div className="w-full max-w-[960px] mx-auto lg:grid lg:grid-cols-[minmax(0,590px)_290px] lg:justify-center lg:gap-6 items-start">
      {/* === CENTER 590px FEED COLUMN === */}
      <div className="w-full max-w-[590px] mx-auto lg:mx-0 space-y-3.5 pb-24 lg:pb-10">
        {/* Mobile-only Search Box (Desktop uses global shell header search — zero duplicate!) */}
        <div className="lg:hidden relative">
          <Search className="w-4 h-4 text-[#788880] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={filter.search}
            onChange={(e) => setFilter((prev) => ({ ...prev, search: e.target.value }))}
            placeholder={bi('এলাকা, মেস বা পোস্ট খুঁজুন…', 'Search area, mess, or posts…')}
            className="w-full min-h-[42px] pl-10 pr-9 rounded-full bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-sm text-[#14201A] dark:text-[#EDF3EF] placeholder:text-[#788880] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
          />
          {filter.search && (
            <button
              type="button"
              onClick={() => setFilter((prev) => ({ ...prev, search: '' }))}
              aria-label={bi('খোঁজা পরিষ্কার করুন', 'Clear search')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#788880] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Facebook-style Composer Card */}
        <section className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft p-3.5 space-y-3">
          <div className="flex items-center gap-2.5">
            {currentPhotoURL ? (
              <img
                src={currentPhotoURL}
                alt={currentName}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-full object-cover border border-[#E3E9E4] dark:border-[#2A3830] shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-[#0B5D3B] text-white text-sm font-extrabold flex items-center justify-center shrink-0">
                {avatarInitial}
              </div>
            )}
            <button
              type="button"
              onClick={() => openComposer('general', false)}
              className="flex-1 min-h-[42px] px-4 rounded-full bg-[#F2F4F2] dark:bg-[#223029] hover:bg-[#E7ECE8] dark:hover:bg-[#2B3B33] text-left text-sm text-[#5B6B62] dark:text-[#A7B8AE] truncate cursor-pointer transition-colors"
            >
              {currentUid
                ? bi(
                    `${currentName.split(' ')[0]}, কী লিখতে চান?`,
                    `What's on your mind, ${currentName.split(' ')[0]}?`
                  )
                : bi('পোস্ট করতে সাইন ইন করুন…', 'Sign in to share a post…')}
            </button>
          </div>

          <div
            className={`pt-2 border-t border-[#E3E9E4] dark:border-[#2A3830] grid gap-1 ${
              isActiveManager && isPlatformAdmin
                ? 'grid-cols-2 sm:grid-cols-4'
                : isActiveManager || isPlatformAdmin
                ? 'grid-cols-3'
                : 'grid-cols-2'
            }`}
          >
            <button
              type="button"
              onClick={() => openComposer('general', true)}
              className="min-h-[40px] rounded-xl hover:bg-[#F2F4F2] dark:hover:bg-[#223029] text-xs font-bold text-[#405248] dark:text-[#B9C8BF] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <ImagePlus className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
              <span>{bi('ছবি', 'Photo')}</span>
            </button>
            <button
              type="button"
              onClick={() => openComposer('looking', false)}
              className="min-h-[40px] rounded-xl hover:bg-[#F2F4F2] dark:hover:bg-[#223029] text-xs font-bold text-[#405248] dark:text-[#B9C8BF] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <UserSearch className="w-4 h-4 text-[#0EA5E9] shrink-0" />
              <span>{bi('সিট চাই', 'Seat needed')}</span>
            </button>
            {isActiveManager && (
              <button
                type="button"
                onClick={() => openToLetComposer(null)}
                className="min-h-[40px] rounded-xl hover:bg-[#F2F4F2] dark:hover:bg-[#223029] text-xs font-bold text-[#405248] dark:text-[#B9C8BF] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Building2 className="w-4 h-4 text-[#F97316] shrink-0" />
                <span>{bi('সিট খালি', 'Seat vacant')}</span>
              </button>
            )}
            {isPlatformAdmin && (
              <button
                type="button"
                onClick={() => openComposer('mess_report', false)}
                className="min-h-[40px] rounded-xl hover:bg-[#F2F4F2] dark:hover:bg-[#223029] text-xs font-bold text-[#405248] dark:text-[#B9C8BF] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <BarChart3 className="w-4 h-4 text-[#8B5CF6] shrink-0" />
                <span>{bi('মেস রিপোর্ট', 'Mess report')}</span>
              </button>
            )}
          </div>
        </section>

        {/* Interactive Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {chips.map((chip) => {
            const active = !savedOnly && filter.chip === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => {
                  setSavedOnly(false);
                  setFilter((prev) => ({ ...prev, chip: chip.key }));
                }}
                className={`shrink-0 min-h-[36px] px-3.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#0B5D3B] text-white'
                    : 'bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-[#405248] dark:text-[#B9C8BF] hover:border-[#0B5D3B]/40'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setSavedOnly((prev) => !prev)}
            className={`shrink-0 min-h-[36px] px-3.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
              savedOnly
                ? 'bg-[#0B5D3B] text-white'
                : 'bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-[#405248] dark:text-[#B9C8BF] hover:border-[#0B5D3B]/40'
            }`}
          >
            {bi('সেভড', 'Saved')}
          </button>
          {hasActiveArea && (
            <button
              type="button"
              onClick={() => setFilter((prev) => ({ ...prev, area: 'all' }))}
              className="shrink-0 min-h-[36px] px-3 rounded-full bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <MapPin className="w-3 h-3" />
              <span>{filter.area}</span>
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Error banner */}
        {loadError && (
          <div className="rounded-2xl bg-[#FEF2F2] dark:bg-[#311618] border border-[#DC2626]/25 px-4 py-3 text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5] flex items-center justify-between gap-2">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => setRefreshTick((t) => t + 1)}
              className="inline-flex items-center gap-1 underline cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{bi('আবার চেষ্টা', 'Retry')}</span>
            </button>
          </div>
        )}

        {/* Feed Stream */}
        {isLoading ? (
          <div className="space-y-3.5">
            <FeedCardSkeleton />
            <FeedCardSkeleton />
            <FeedCardSkeleton />
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] p-8 text-center space-y-2.5">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center">
              {savedOnly ? (
                <Bookmark className="w-5 h-5" />
              ) : (
                <Sparkles className="w-5 h-5" />
              )}
            </div>
            <h3 className="text-sm font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
              {savedOnly
                ? bi('কোনো সেভ করা পোস্ট নেই', 'No saved posts yet')
                : bi('এই ফিল্টারে কোনো পোস্ট পাওয়া যায়নি', 'No posts match this filter')}
            </h3>
            <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
              {bi(
                'ফিল্টার বদলান অথবা প্রথম পোস্টটি আপনিই শেয়ার করুন।',
                'Try clearing filters or share the first post.'
              )}
            </p>
            <button
              type="button"
              onClick={() => {
                if (savedOnly || filter.chip !== 'all' || hasActiveArea || filter.search) {
                  setSavedOnly(false);
                  setFilter(DEFAULT_FEED_FILTER);
                } else {
                  openComposer('general', false);
                }
              }}
              className="mt-1 min-h-[40px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold cursor-pointer"
            >
              {savedOnly || filter.chip !== 'all' || hasActiveArea || filter.search
                ? bi('সব পোস্ট দেখুন', 'Show all posts')
                : bi('পোস্ট তৈরি করুন', 'Create a post')}
            </button>
          </div>
        ) : (
          <div className="space-y-3.5">
            {visibleItems.map((item, idx) => {
              const baseShares = item.kind === 'post' ? item.post.shareCount ?? 0 : 0;
              const shareCount = baseShares + (shareBumpByKey[item.key] ?? 0);

              return (
                <React.Fragment key={item.key}>
                  <FeedPostCard
                    item={item}
                    currentUid={currentUid}
                    currentName={currentName}
                    currentRole={currentRole}
                    currentMessName={isActiveManager ? selectedMess?.name ?? null : null}
                    isActiveManager={isActiveManager}
                    isFeedBanned={isFeedBanned}
                    reactionCount={reactionCountsTotal[item.key] ?? 0}
                    reactionCounts={reactionCountsByKey[item.key]}
                    myReaction={myReactionByKey[item.key] ?? null}
                    commentCount={commentCountsByKey[item.key] ?? 0}
                    shareCount={shareCount}
                    isSaved={savedKeys.has(item.key)}
                    isFollowedMess={
                      item.kind === 'tolet' && followedMessIds.has(item.tolet.messId)
                    }
                    commentsOpen={openCommentKey === item.key}
                    onToggleComments={(k) =>
                      setOpenCommentKey((prev) => (prev === k ? null : k))
                    }
                    onReact={handleReact}
                    onToggleSave={handleToggleSave}
                    onShare={(target) => setShareItem(target)}
                    onToggleFollowMess={handleToggleFollowMess}
                    onBlockUser={handleBlockUser}
                    onOpenProfile={(uid, name, subtitle, photoURL) =>
                      setProfileModalTarget({ uid, name, subtitle, photoURL })
                    }
                    onOpenMessProfile={(post) => setMessProfilePost(post)}
                    onOpenMessById={(messId) => {
                      setMessProfilePost(null);
                      setMessProfileIdDirect(messId);
                    }}
                    onOpenDetail={(post) => setMessProfilePost(post)}
                    onEnquire={(post) => {
                      if (!currentUid) {
                        requireSignIn();
                        return;
                      }
                      setEnquiryPost(post);
                    }}
                    onOfferSeat={handleOfferSeat}
                    onReportItem={handleReportItem}
                    onReportComment={handleReportComment}
                    onEditFeedPost={(fp) =>
                      setCreateSheetState({
                        open: true,
                        initialType: fp.type,
                        openPhotoPicker: false,
                        editingPost: fp,
                      })
                    }
                    onToggleFeedPostStatus={handleToggleFeedPostStatus}
                    onDeleteFeedPost={handleDeleteFeedPost}
                    onEditToLetPost={(tp) => openToLetComposer(tp)}
                    onToggleToLetStatus={handleToggleToLetStatus}
                    onDeleteToLetPost={handleDeleteToLetPost}
                    onRequireSignIn={requireSignIn}
                  />

                  {/* Native Sponsored Product Ad after 2nd post (entire card clickable) */}
                  {idx === 1 && <CrossPromoCard placement="feed" />}
                </React.Fragment>
              );
            })}

            {/* If fewer than 2 posts, still show promo slot cleanly when enabled */}
            {visibleItems.length < 2 && <CrossPromoCard placement="feed" />}

            {/* Infinite scroll sentinel & end-of-feed state */}
            {hasMore ? (
              <div ref={sentinelRef} className="py-4">
                <FeedCardSkeleton />
              </div>
            ) : (
              <div className="py-6 text-center space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{bi('আপনি সব নতুন পোস্ট দেখেছেন', "You're all caught up")}</span>
                </div>
                <p className="text-[11px] text-[#788880]">
                  {bi('নতুন আপডেট এলে এখানে দেখা যাবে।', 'Check back later for new updates.')}
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* === COMPACT STICKY RIGHT RAIL (Desktop only — NO duplicate search!) === */}
      <aside className="hidden lg:block sticky top-[calc(var(--env-bar-height)+76px)] space-y-3.5 pb-10">
        {/* Compact Area & Alerts Card */}
        <section className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#5B6B62] dark:text-[#A7B8AE]">
              {bi('এলাকা ফিল্টার', 'Filter by area')}
            </h3>
            {hasActiveArea && (
              <button
                type="button"
                onClick={() => setFilter((prev) => ({ ...prev, area: 'all' }))}
                className="text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline cursor-pointer"
              >
                {bi('রিসেট', 'Reset')}
              </button>
            )}
          </div>

          <select
            value={filter.area === 'all' ? '' : filter.area}
            onChange={(e) => setFilter((prev) => ({ ...prev, area: e.target.value || 'all' }))}
            aria-label={bi('এলাকা বাছুন', 'Select area')}
            className="w-full min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] text-xs font-semibold text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
          >
            <option value="">{bi('সব এলাকা', 'All areas')}</option>
            {TOLET_AREAS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap gap-1.5">
            {FEED_POPULAR_AREAS.slice(0, 6).map((area) => {
              const active = filter.area === area;
              return (
                <button
                  key={area}
                  type="button"
                  onClick={() =>
                    setFilter((prev) => ({
                      ...prev,
                      area: prev.area === area ? 'all' : area,
                    }))
                  }
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-[#F2F4F2] dark:bg-[#223029] text-[#405248] dark:text-[#B9C8BF] hover:bg-[#E3E9E4] dark:hover:bg-[#2D3E35]'
                  }`}
                >
                  {area}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => (currentUid ? setSeatMatchModalOpen(true) : requireSignIn())}
            className="w-full min-h-[40px] px-3 rounded-xl bg-[#EAF4EE] dark:bg-[#173025] hover:bg-[#D7ECE0] dark:hover:bg-[#1D3B2E] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Bell className="w-3.5 h-3.5 shrink-0" />
            <span>
              {matchPref?.areas?.length
                ? bi(`সিট অ্যালার্ট (${matchPref.areas.length})`, `Seat alerts (${matchPref.areas.length})`)
                : bi('সিট অ্যালার্ট সেট করুন', 'Set seat alerts')}
            </span>
          </button>
        </section>

        {/* Compact Active Enquiries Card */}
        {activeEnquiries.length > 0 && (
          <section className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft p-4 space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#5B6B62] dark:text-[#A7B8AE]">
              {bi('সাম্প্রতিক জিজ্ঞাসা', 'Recent enquiries')}
            </h3>
            <div className="space-y-1.5">
              {activeEnquiries.map((enq) => (
                <button
                  key={enq.id}
                  type="button"
                  onClick={() => setActiveChatEnquiry(enq)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F7F8F5] dark:bg-[#101814] hover:bg-[#EAF4EE] dark:hover:bg-[#173025] text-left flex items-center justify-between gap-2 cursor-pointer transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#14201A] dark:text-[#EDF3EF] truncate">
                      {enq.messName}
                    </p>
                    <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] truncate">
                      {enq.postArea}
                    </p>
                  </div>
                  <MessageSquare className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Compact Shortcuts Card */}
        <section className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft p-4 space-y-2">
          {isActiveManager && (
            <button
              type="button"
              onClick={() => openToLetComposer(null)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>{bi('সিট খালি পোস্ট করুন', 'Post vacant seat')}</span>
            </button>
          )}
          {isPlatformAdmin && (
            <button
              type="button"
              onClick={() => openComposer('mess_report', false)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-[#F2F4F2] dark:bg-[#223029] hover:bg-[#E3E9E4] dark:hover:bg-[#2D3E35] text-[#14201A] dark:text-[#EDF3EF] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <BarChart3 className="w-3.5 h-3.5 text-[#8B5CF6]" />
              <span>{bi('মেস রিপোর্ট পোস্ট করুন', 'Post mess report')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setSavedOnly(true)}
            className="w-full min-h-[40px] px-3 rounded-xl hover:bg-[#F2F4F2] dark:hover:bg-[#223029] text-[#405248] dark:text-[#B9C8BF] text-xs font-bold inline-flex items-center justify-between cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Bookmark className="w-3.5 h-3.5" />
              <span>{bi('সেভ করা পোস্ট', 'Saved posts')}</span>
            </span>
            <span className="tabular-nums text-[#788880]">{savedKeys.size}</span>
          </button>
        </section>
      </aside>

      {/* === MODALS === */}
      {createSheetState.open && currentUid && (
        <FeedCreatePostSheet
          initialType={createSheetState.initialType}
          openPhotoPickerOnMount={createSheetState.openPhotoPicker}
          editingPost={createSheetState.editingPost}
          authorUid={currentUid}
          authorName={currentName}
          authorPhotoURL={currentPhotoURL}
          authorRole={currentRole}
          isActiveManager={isActiveManager}
          isPlatformAdmin={isPlatformAdmin}
          activeMessId={isActiveManager ? selectedMess?.id ?? null : null}
          activeMessName={isActiveManager ? selectedMess?.name ?? null : null}
          defaultArea={hasActiveArea ? filter.area : ''}
          onClose={() =>
            setCreateSheetState({
              open: false,
              initialType: 'general',
              openPhotoPicker: false,
              editingPost: null,
            })
          }
          onSaved={(msg) => showToast(msg)}
          onOpenToLetComposer={() => openToLetComposer(null)}
        />
      )}

      {toLetComposerOpen && isActiveManager && selectedMess && currentUid && (
        <ToLetFeedComposerModal
          open={toLetComposerOpen}
          editingPost={editingToLet}
          existingPosts={ownMessToLets}
          messId={selectedMess.id}
          messName={selectedMess.name}
          messArea={selectedMess.area || (hasActiveArea ? filter.area : '') || 'ঢাকা'}
          ownerUid={currentUid}
          onClose={() => {
            setToLetComposerOpen(false);
            setEditingToLet(null);
          }}
          onSaved={() => {
            setToLetComposerOpen(false);
            setEditingToLet(null);
            showToast(bi('সিট পোস্ট প্রকাশ হয়েছে!', 'Seat post saved!'));
          }}
        />
      )}

      {shareItem && (
        <FeedShareSheet
          item={shareItem}
          onClose={() => setShareItem(null)}
          onShared={handleShared}
        />
      )}

      {(messProfilePost || messProfileIdDirect) && (
        <MessProfileModal
          post={messProfilePost}
          messId={messProfilePost?.messId || messProfileIdDirect || undefined}
          messToLetPosts={mergedToLets}
          messFeedPosts={feedPosts}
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
          onEnquire={(post) => {
            if (!currentUid) {
              requireSignIn();
              return;
            }
            setEnquiryPost(post);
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
          memberPosts={feedPosts}
          onClose={() => setProfileModalTarget(null)}
        />
      )}

      {enquiryPost && currentUid && (
        <FeedEnquiryModal
          post={enquiryPost}
          uid={currentUid}
          userName={currentName}
          onClose={() => setEnquiryPost(null)}
          onSent={(postId) => {
            if (enquiryPost.messId) {
              void trackPostEvent({
                messId: enquiryPost.messId,
                postId,
                event: 'enquiries',
                actorUid: currentUid,
              });
            }
          }}
        />
      )}

      {activeChatEnquiry && currentUid && (
        <ToLetEnquiryChatModal
          enquiry={activeChatEnquiry}
          viewerUid={currentUid}
          viewerName={currentName}
          viewerPhotoURL={currentPhotoURL}
          isManagerViewer={activeChatEnquiry.managerUid === currentUid}
          onClose={() => setActiveChatEnquiry(null)}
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

      {seatMatchModalOpen && currentUid && (
        <SeatMatchPrefModal
          open={seatMatchModalOpen}
          uid={currentUid}
          lang={lang}
          pref={matchPref}
          onClose={() => setSeatMatchModalOpen(false)}
          onSaved={() => {
            setSeatMatchModalOpen(false);
            showToast(bi('সিট অ্যালার্ট আপডেট হয়েছে!', 'Seat alerts updated!'));
          }}
        />
      )}
    </div>
  );
};
