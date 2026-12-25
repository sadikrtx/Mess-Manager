import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  Bookmark,
  Building2,
  CheckCircle2,
  ImagePlus,
  LogIn,
  MapPin,
  MessageSquare,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  UserPlus,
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
  createFeedPost,
  deleteFeedPost,
  getBlockedUserIds,
  getFollowedMessIds,
  incrementFeedPostShareCount,
  recordToLetShareInterest,
  setFeedPostStatus,
  setFeedReaction,
  subscribeCommentCountsByKey,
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
import {
  FeedGuestSignInSheet,
  type GuestSignInAction,
  type GuestSignInContext,
} from './FeedGuestSignInSheet';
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
  const { user, authReady, profile } = useAuth();
  const { selectedMess } = useMess();
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isGuest = authReady && !user;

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
  const [interestsLoaded, setInterestsLoaded] = useState(false);
  const [commentCountsLoaded, setCommentCountsLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [reactionCountsTotal, setReactionCountsTotal] = useState<Record<string, number>>({});
  const [reactionCountsByKey, setReactionCountsByKey] = useState<
    Record<string, Partial<Record<FeedReactionType, number>>>
  >({});
  const [myReactionByKey, setMyReactionByKey] = useState<Record<string, FeedReactionType>>({});
  const [commentLikeCountsById, setCommentLikeCountsById] = useState<Record<string, number>>({});
  const [myLikedCommentIds, setMyLikedCommentIds] = useState<Set<string>>(new Set());
  const [toletShareCountsById, setToletShareCountsById] = useState<Record<string, number>>({});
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
    const urlTab = searchParams.get('tab');
    const urlQ = searchParams.get('q') || '';
    const urlArea = searchParams.get('area');
    const initialChip: FeedFilterChip =
      urlTab === 'seat' || urlTab === 'looking' || urlTab === 'post' || urlTab === 'tips' || urlTab === 'report'
        ? urlTab
        : 'all';
    const saved = (() => {
      try {
        return localStorage.getItem(AREA_PREF_KEY) || '';
      } catch {
        return '';
      }
    })();
    return {
      ...DEFAULT_FEED_FILTER,
      chip: initialChip,
      search: urlQ,
      area: urlArea || saved || 'all',
    };
  });
  const [savedOnly, setSavedOnly] = useState(false);
  const [guideFocused, setGuideFocused] = useState(false);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [highlightedItemKey, setHighlightedItemKey] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_BATCH);
  const [openCommentKey, setOpenCommentKey] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // --- Modals ---
  const [guestSignInCtx, setGuestSignInCtx] = useState<GuestSignInContext | null>(null);
  const [createSheetState, setCreateSheetState] = useState<{
    open: boolean;
    initialType: FeedPostType | 'tolet';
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
  const howItWorksRef = useRef<HTMLDivElement | null>(null);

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

  // Subscribe to general / looking / tips / mess_report posts (wait for authReady so guest vs user query matches rules cleanly)
  useEffect(() => {
    if (!authReady) return;
    setFeedLoading(true);
    const unsub = subscribeFeedPosts(
      (list) => {
        setFeedPosts(list);
        setFeedLoading(false);
      },
      () => {
        setFeedLoading(false);
      },
      !currentUid
    );
    return () => unsub();
  }, [authReady, currentUid, refreshTick]);

  // Reactions / Interests / Comment Likes / Persisted To-Let Share Counts
  useEffect(() => {
    const fallbackTimer = window.setTimeout(() => setInterestsLoaded(true), 2200);
    const unsub = subscribeFeedInterests((snap) => {
      setReactionCountsTotal(snap.countsByKey);
      setReactionCountsByKey(snap.reactionCountsByKey);
      setMyReactionByKey(snap.myReactionByKey);
      setCommentLikeCountsById(snap.commentLikeCountsById);
      setMyLikedCommentIds(snap.myLikedCommentIds);
      setToletShareCountsById(snap.toletShareCountsById);
      setInterestsLoaded(true);
      window.clearTimeout(fallbackTimer);
    }, currentUid);
    return () => {
      window.clearTimeout(fallbackTimer);
      unsub();
    };
  }, [currentUid]);

  // Saved posts
  useEffect(() => {
    if (!currentUid) {
      setSavedKeys(new Set());
      setSavedOnly(false);
      return;
    }
    const unsub = subscribeMySavedPosts(currentUid, setSavedKeys);
    return () => unsub();
  }, [currentUid]);

  // Live comment counts (comments + replies)
  useEffect(() => {
    const fallbackTimer = window.setTimeout(() => setCommentCountsLoaded(true), 2200);
    const unsub = subscribeCommentCountsByKey((counts) => {
      setCommentCountsByKey(counts);
      setCommentCountsLoaded(true);
      window.clearTimeout(fallbackTimer);
    });
    return () => {
      window.clearTimeout(fallbackTimer);
      unsub();
    };
  }, [refreshTick]);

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

  // Sync URL navigation params (?tab=, ?q=, ?area=, ?guide=1) with filter state
  useEffect(() => {
    const tabParam = searchParams.get('tab');
    const qParam = searchParams.get('q');
    const areaParam = searchParams.get('area');
    const guideParam = searchParams.get('guide') === '1';

    if (guideParam) {
      setGuideFocused(true);
      window.setTimeout(() => {
        howItWorksRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 80);
    } else {
      setGuideFocused(false);
    }

    if (
      tabParam === 'all' ||
      tabParam === 'post' ||
      tabParam === 'seat' ||
      tabParam === 'looking' ||
      tabParam === 'tips' ||
      tabParam === 'report'
    ) {
      setSavedOnly(false);
      setFilter((prev) => (prev.chip === tabParam ? prev : { ...prev, chip: tabParam }));
    } else if (!tabParam && searchParams.size === 0) {
      setFilter((prev) => (prev.chip === 'all' && !prev.search ? prev : { ...prev, chip: 'all', search: '' }));
    }

    if (qParam !== null) {
      setFilter((prev) => (prev.search === qParam ? prev : { ...prev, search: qParam }));
    }
    if (areaParam) {
      setFilter((prev) => (prev.area === areaParam ? prev : { ...prev, area: areaParam }));
    }
  }, [searchParams]);

  // Handle ?post=, ?tolet=, ?item=, ?mess=, ?member=, and post-login ?action= deep links
  useEffect(() => {
    if (!authReady) return;
    const postParam = searchParams.get('post');
    const toletParam = searchParams.get('tolet');
    const itemParam = searchParams.get('item');
    const messParam = searchParams.get('mess');
    const memberParam = searchParams.get('member');
    const actionParam = searchParams.get('action') as GuestSignInAction | null;

    const needsDataForAction =
      Boolean(actionParam && (toletParam || postParam || itemParam)) &&
      (toLetLoading || feedLoading);
    if (needsDataForAction) return;

    if (postParam || toletParam || itemParam || messParam || memberParam || actionParam) {
      const next = new URLSearchParams(searchParams);
      let resolvedKey: string | null = null;

      if (toletParam) {
        resolvedKey = makeFeedItemKey('tolet', toletParam);
        next.delete('tolet');
      } else if (postParam) {
        resolvedKey = makeFeedItemKey('post', postParam);
        next.delete('post');
      } else if (itemParam) {
        resolvedKey = itemParam;
        next.delete('item');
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

      if (resolvedKey) {
        setHighlightedItemKey(resolvedKey);
        window.setTimeout(() => {
          const el = document.getElementById(`feed-card-${resolvedKey}`);
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 120);
      }

      if (actionParam) {
        next.delete('action');
        if (currentUid) {
          if (actionParam === 'comment' && resolvedKey) {
            setOpenCommentKey(resolvedKey);
          } else if (actionParam === 'post') {
            setCreateSheetState({
              open: true,
              initialType: 'general',
              openPhotoPicker: false,
              editingPost: null,
            });
          } else if (actionParam === 'alert') {
            setSeatMatchModalOpen(true);
          } else if (actionParam === 'enquire' && toletParam) {
            const matchedToLet = publicToLets.find((t) => t.id === toletParam) || ownMessToLets.find((t) => t.id === toletParam);
            if (matchedToLet) setEnquiryPost(matchedToLet);
          }
        }
      } else if (resolvedKey && !toletParam) {
        setOpenCommentKey(resolvedKey);
      }

      setSearchParams(next, { replace: true });
    }
  }, [
    authReady,
    searchParams,
    setSearchParams,
    currentUid,
    currentName,
    toLetLoading,
    feedLoading,
    publicToLets,
    ownMessToLets,
  ]);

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

  const openGuestSignIn = useCallback(
    (action: GuestSignInAction = 'post', targetItem?: UnifiedFeedItem) => {
      if (targetItem) {
        setGuestSignInCtx({
          action,
          itemKey: targetItem.key,
          postId: targetItem.kind === 'post' ? targetItem.post.id : undefined,
          toletId: targetItem.kind === 'tolet' ? targetItem.tolet.id : undefined,
          title:
            targetItem.kind === 'tolet'
              ? `${targetItem.tolet.messName} — ${targetItem.tolet.area}`
              : targetItem.post.title || targetItem.post.body.slice(0, 80),
        });
      } else {
        setGuestSignInCtx({ action });
      }
    },
    []
  );

  const handleReact = async (item: UnifiedFeedItem, reaction: FeedReactionType) => {
    if (!currentUid) {
      openGuestSignIn('like', item);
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
      openGuestSignIn('save', item);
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
    if (!currentUid) {
      setShareBumpByKey((prev) => ({
        ...prev,
        [item.key]: (prev[item.key] ?? 0) + 1,
      }));
      return;
    }
    if (item.kind === 'post') {
      await incrementFeedPostShareCount(item.post.id);
    } else {
      await recordToLetShareInterest({ uid: currentUid, toletId: item.tolet.id }).catch(() => {
        setShareBumpByKey((prev) => ({
          ...prev,
          [item.key]: (prev[item.key] ?? 0) + 1,
        }));
      });
      void trackPostEvent({
        messId: item.tolet.messId,
        postId: item.tolet.id,
        event: 'shares',
        actorUid: currentUid,
      });
    }
  };

  const handleShareToFeed = async (item: UnifiedFeedItem, caption: string) => {
    if (!currentUid) {
      openGuestSignIn('share_to_feed', item);
      return;
    }
    const origPhoto =
      item.kind === 'tolet'
        ? item.tolet.photos?.find((p) => p.startsWith('https://'))
        : item.post.photos?.find((p) => p.startsWith('https://'));

    const origAuthor = item.kind === 'tolet' ? item.tolet.messName : item.post.authorName;
    const origTitle =
      item.kind === 'tolet'
        ? `${item.tolet.messName} — ${item.tolet.area} (৳${item.tolet.monthlyRent})`
        : item.post.title || item.post.authorName;
    const origBody =
      item.kind === 'tolet'
        ? item.tolet.description || `${item.tolet.seatsRemaining} টি সিট খালি`
        : item.post.body;
    const origArea = item.kind === 'tolet' ? item.tolet.area : item.post.area || 'বাংলাদেশ';

    const reportMeta = {
      kind: 'shared_post' as const,
      origType: item.kind,
      origId: item.kind === 'tolet' ? item.tolet.id : item.post.id,
      origAuthor: origAuthor.slice(0, 80),
      origTitle: origTitle.slice(0, 100),
      origBody: origBody.slice(0, 260),
      origArea: origArea.slice(0, 60),
      ...(origPhoto ? { origPhoto } : {}),
    };

    const bodyText =
      caption.trim() ||
      bi(`${origAuthor}-এর একটি পোস্ট শেয়ার করেছেন`, `Shared a post from ${origAuthor}`);

    await createFeedPost({
      type: 'general',
      authorUid: currentUid,
      authorName: currentName,
      authorPhotoURL: currentPhotoURL,
      authorRole: currentRole,
      area: origArea || 'বাংলাদেশ',
      title: origTitle.slice(0, 100),
      body: bodyText.slice(0, 1000),
      photos: [],
      audience: 'public',
      preferredMemberType: 'all',
      reportMeta,
    });

    await handleShared(item);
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

  const handleBlockUser = (targetUid: string, targetName: string) => {
    if (!currentUid) {
      openGuestSignIn('report');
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
      setGuestSignInCtx({ action: 'enquire', postId: post.id, title: post.title });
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

  const openComposer = (initialType: FeedPostType | 'tolet' = 'general', openPhotoPicker = false) => {
    if (!currentUid) {
      openGuestSignIn('post');
      return;
    }
    if (isFeedBanned) {
      showToast(bi('আপনার পোস্ট করার অনুমতি সাময়িকভাবে বন্ধ আছে।', 'Your posting access is temporarily paused.'));
      return;
    }
    if (initialType === 'tolet' && (!isActiveManager || !selectedMess)) {
      showToast(
        bi(
          'শুধুমাত্র মেস ম্যানেজার সিট খালি পোস্ট করতে পারবেন।',
          'Only mess managers can create seat-vacant posts.'
        )
      );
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
    if (!editPost) {
      openComposer('tolet', false);
      return;
    }
    if (!currentUid) {
      openGuestSignIn('post');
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

  const isLoading =
    toLetLoading ||
    (authReady && feedLoading) ||
    !interestsLoaded ||
    !commentCountsLoaded;
  const activeEnquiries = myEnquiries.slice(0, 3);
  const avatarInitial = (currentName || 'U').trim().slice(0, 1).toUpperCase();
  const hasActiveArea = Boolean(filter.area && filter.area !== 'all');
  const guestAuthReturnUrl = useMemo(() => {
    const p = new URLSearchParams();
    if (filter.chip !== 'all') p.set('tab', filter.chip);
    if (hasActiveArea) p.set('area', filter.area);
    if (filter.search.trim()) p.set('q', filter.search.trim());
    const qs = p.toString();
    return qs ? `/app/feed?${qs}` : '/app/feed';
  }, [filter.chip, filter.area, filter.search, hasActiveArea]);

  const howItWorksSteps = [
    {
      num: '১',
      title: bi('সিট ও এলাকা খুঁজুন', 'Browse seats & areas'),
      desc: bi('ভাড়া, এলাকা ও খালি সিট দেখে পছন্দ করুন।', 'Compare rent, area, and real openings.'),
    },
    {
      num: '২',
      title: bi('মেস ও সদস্য যাচাই', 'Verify mess & profile'),
      desc: bi('আসল হিসাবের স্বচ্ছতা ও পারফরম্যান্স দেখুন।', 'Check transparency scores and real track records.'),
    },
    {
      num: '৩',
      title: bi('সরাসরি কথা বলুন', 'Message securely'),
      desc: bi('সাইন ইন করে ম্যানেজারের সাথে নিরাপদে যোগাযোগ।', 'Sign in to message mess managers directly.'),
    },
  ];

  return (
    <div className="w-full max-w-[980px] mx-auto lg:grid lg:grid-cols-[minmax(0,620px)_320px] lg:justify-center lg:gap-6 items-start">
      {/* === CENTER FEED COLUMN === */}
      <div className="w-full max-w-[620px] mx-auto lg:mx-0 space-y-3.5 pb-24 lg:pb-10">
        {/* Mobile-only Search Box + Quick Filter Sheet Trigger */}
        <div className="lg:hidden flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#788880] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={filter.search}
              onChange={(e) => setFilter((prev) => ({ ...prev, search: e.target.value }))}
              placeholder={bi('এলাকা, মেস বা পোস্ট খুঁজুন…', 'Search area, mess, or posts…')}
              className="w-full min-h-[44px] pl-10 pr-9 rounded-full bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-sm text-[#14201A] dark:text-[#EDF3EF] placeholder:text-[#788880] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
            />
            {filter.search && (
              <button
                type="button"
                onClick={() => setFilter((prev) => ({ ...prev, search: '' }))}
                aria-label={bi('খোঁজা পরিষ্কার করুন', 'Clear search')}
                className="w-9 h-9 rounded-full flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-[#788880] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setMobileFilterOpen(true)}
            aria-label={bi('এলাকা ও সাজানো ফিল্টার', 'Area and sort filters')}
            className={`min-h-[44px] px-3.5 rounded-full border text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
              hasActiveArea || filter.sortBy !== 'nearby'
                ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                : 'bg-white dark:bg-[#17211C] border-[#E3E9E4] dark:border-[#2A3830] text-[#14201A] dark:text-[#EDF3EF]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4 shrink-0" />
            <span>{hasActiveArea ? filter.area : bi('এলাকা', 'Filter')}</span>
          </button>
        </div>

        {/* Composer (Signed-in) OR Guest Hero / CTA Card (Logged-out — zero fake 'U' composer) */}
        {isGuest ? (
          <section
            ref={howItWorksRef}
            className={`rounded-2xl bg-gradient-to-br from-[#0B5D3B] via-[#094F32] to-[#063D27] text-white p-4 sm:p-5 space-y-4 shadow-soft transition-all ${
              guideFocused ? 'ring-2 ring-[#F97316] ring-offset-2 ring-offset-[#F7F8F5]' : ''
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-1">
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight leading-snug">
                  {bi('মেসে সিট খুঁজছেন?', 'Looking for a mess seat?')}
                </h1>
                <p className="text-xs sm:text-[13px] text-white/85 leading-relaxed">
                  {bi(
                    'পোস্ট করতে, লাইক-মন্তব্য দিতে বা ম্যানেজারের সাথে কথা বলতে সাইন ইন করুন।',
                    'Sign in to post seat requests, react, comment, or message mess managers.'
                  )}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={() =>
                    navigate(`/login?next=${encodeURIComponent(guestAuthReturnUrl)}`)
                  }
                  className="min-h-[44px] px-4 rounded-xl bg-white hover:bg-[#EAF4EE] text-[#0B5D3B] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <LogIn className="w-4 h-4 shrink-0" />
                  <span>{bi('সাইন ইন', 'Sign in')}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      `/login?mode=signup&next=${encodeURIComponent(guestAuthReturnUrl)}`
                    )
                  }
                  className="min-h-[44px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors shadow-sm"
                >
                  <UserPlus className="w-4 h-4 shrink-0" />
                  <span>{bi('অ্যাকাউন্ট খুলুন', 'Create account')}</span>
                </button>
              </div>
            </div>

            {/* Compact 3-Step How It Works Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              {howItWorksSteps.map((step) => (
                <div
                  key={step.num}
                  className="rounded-xl bg-white/10 backdrop-blur-sm border border-white/15 px-3 py-2.5 flex items-start gap-2.5"
                >
                  <span className="w-6 h-6 rounded-full bg-[#F97316] text-white text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                    {step.num}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-white leading-snug">
                      {step.title}
                    </p>
                    <p className="text-[11px] text-white/80 leading-snug mt-0.5">
                      {step.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {/* Quick Popular Areas inside Guest Hero */}
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              <span className="text-[11px] font-bold text-white/80 mr-1">
                {bi('জনপ্রিয় এলাকা:', 'Popular areas:')}
              </span>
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
                    className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#F97316] text-white'
                        : 'bg-white/15 hover:bg-white/25 text-white'
                    }`}
                  >
                    {area}
                  </button>
                );
              })}
            </div>
          </section>
        ) : currentUid ? (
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
                className="flex-1 min-h-[44px] px-4 rounded-full bg-[#F2F4F2] dark:bg-[#223029] hover:bg-[#E7ECE8] dark:hover:bg-[#2B3B33] text-left text-sm text-[#5B6B62] dark:text-[#A7B8AE] truncate cursor-pointer transition-colors"
              >
                {bi(
                  `${currentName.split(' ')[0]}, কী লিখতে চান?`,
                  `What's on your mind, ${currentName.split(' ')[0]}?`
                )}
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
                className="min-h-[44px] rounded-xl hover:bg-[#F2F4F2] dark:hover:bg-[#223029] text-xs font-bold text-[#405248] dark:text-[#B9C8BF] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <ImagePlus className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                <span>{bi('ছবি', 'Photo')}</span>
              </button>
              <button
                type="button"
                onClick={() => openComposer('looking', false)}
                className="min-h-[44px] rounded-xl hover:bg-[#F2F4F2] dark:hover:bg-[#223029] text-xs font-bold text-[#405248] dark:text-[#B9C8BF] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <UserSearch className="w-4 h-4 text-[#0EA5E9] shrink-0" />
                <span>{bi('সিট চাই', 'Seat needed')}</span>
              </button>
              {isActiveManager && (
                <button
                  type="button"
                  onClick={() => openToLetComposer(null)}
                  className="min-h-[44px] rounded-xl hover:bg-[#F2F4F2] dark:hover:bg-[#223029] text-xs font-bold text-[#405248] dark:text-[#B9C8BF] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Building2 className="w-4 h-4 text-[#F97316] shrink-0" />
                  <span>{bi('সিট খালি', 'Seat vacant')}</span>
                </button>
              )}
              {isPlatformAdmin && (
                <button
                  type="button"
                  onClick={() => openComposer('mess_report', false)}
                  className="min-h-[44px] rounded-xl hover:bg-[#F2F4F2] dark:hover:bg-[#223029] text-xs font-bold text-[#405248] dark:text-[#B9C8BF] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <BarChart3 className="w-4 h-4 text-[#8B5CF6] shrink-0" />
                  <span>{bi('মেস রিপোর্ট', 'Mess report')}</span>
                </button>
              )}
            </div>
          </section>
        ) : (
          <div className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] p-4 h-28 animate-pulse" />
        )}

        {/* Interactive Filter Chips (Saved hidden for logged-out guests) */}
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
                className={`shrink-0 min-h-[40px] sm:min-h-[36px] px-3.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#0B5D3B] text-white'
                    : 'bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-[#405248] dark:text-[#B9C8BF] hover:border-[#0B5D3B]/40'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
          {currentUid && (
            <button
              type="button"
              onClick={() => setSavedOnly((prev) => !prev)}
              className={`shrink-0 min-h-[40px] sm:min-h-[36px] px-3.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                savedOnly
                  ? 'bg-[#0B5D3B] text-white'
                  : 'bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-[#405248] dark:text-[#B9C8BF] hover:border-[#0B5D3B]/40'
              }`}
            >
              {bi('সেভড', 'Saved')}
            </button>
          )}
          {hasActiveArea && (
            <button
              type="button"
              onClick={() => setFilter((prev) => ({ ...prev, area: 'all' }))}
              className="shrink-0 min-h-[40px] sm:min-h-[36px] px-3 rounded-full bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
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
              {currentUid
                ? bi(
                    'ফিল্টার বদলান অথবা প্রথম পোস্টটি আপনিই শেয়ার করুন।',
                    'Try clearing filters or share the first post.'
                  )
                : bi(
                    'সব এলাকার সিট ও পোস্ট দেখতে ফিল্টার রিসেট করুন।',
                    'Reset filters to browse seats and community posts across areas.'
                  )}
            </p>
            <button
              type="button"
              onClick={() => {
                if (savedOnly || filter.chip !== 'all' || hasActiveArea || filter.search || !currentUid) {
                  setSavedOnly(false);
                  setFilter(DEFAULT_FEED_FILTER);
                } else {
                  openComposer('general', false);
                }
              }}
              className="mt-1 min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold cursor-pointer"
            >
              {savedOnly || filter.chip !== 'all' || hasActiveArea || filter.search || !currentUid
                ? bi('সব পোস্ট দেখুন', 'Show all posts')
                : bi('পোস্ট তৈরি করুন', 'Create a post')}
            </button>
          </div>
        ) : (
          <div className="space-y-3.5">
            {visibleItems.map((item, idx) => {
              const baseShares =
                item.kind === 'post'
                  ? item.post.shareCount ?? 0
                  : toletShareCountsById[item.tolet.id] ?? 0;
              const shareCount = baseShares + (shareBumpByKey[item.key] ?? 0);

              return (
                <div
                  key={item.key}
                  id={`feed-card-${item.key}`}
                  className={
                    highlightedItemKey === item.key
                      ? 'rounded-2xl ring-2 ring-[#0B5D3B] ring-offset-2 ring-offset-[#F7F8F5] transition-all'
                      : undefined
                  }
                >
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
                    commentLikeCountsById={commentLikeCountsById}
                    myLikedCommentIds={myLikedCommentIds}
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
                        openGuestSignIn('enquire', item);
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
                    onRequireSignIn={(action = 'post', targetItem = item) =>
                      openGuestSignIn(action, targetItem)
                    }
                  />

                  {/* Native Sponsored Product Ad after 2nd post (entire card clickable) */}
                  {idx === 1 && (
                    <div className="mt-3.5">
                      <CrossPromoCard
                        placement="feed"
                        viewerRole={
                          !currentUid
                            ? 'guest'
                            : isActiveMember && selectedMess?.myRole === 'manager'
                              ? 'manager'
                              : 'member'
                        }
                      />
                    </div>
                  )}
                </div>
              );
            })}

            {/* If fewer than 2 posts, still show promo slot cleanly when enabled */}
            {visibleItems.length < 2 && (
              <CrossPromoCard
                placement="feed"
                viewerRole={
                  !currentUid
                    ? 'guest'
                    : isActiveMember && selectedMess?.myRole === 'manager'
                      ? 'manager'
                      : 'member'
                }
              />
            )}

            {/* Infinite scroll sentinel & helpful end-of-feed suggestions */}
            {hasMore ? (
              <div ref={sentinelRef} className="py-4">
                <FeedCardSkeleton />
              </div>
            ) : (
              <section className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] p-5 text-center space-y-3">
                <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7]">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{bi('আপনি সব নতুন পোস্ট দেখেছেন', "You're all caught up")}</span>
                </div>
                <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                  {bi(
                    'জনপ্রিয় এলাকা ঘুরে দেখুন অথবা ফিল্টার পরিবর্তন করুন:',
                    'Explore popular areas or update your filters:'
                  )}
                </p>
                <div className="flex items-center justify-center gap-1.5 flex-wrap">
                  {FEED_POPULAR_AREAS.slice(0, 6).map((area) => (
                    <button
                      key={area}
                      type="button"
                      onClick={() => {
                        setFilter((prev) => ({ ...prev, area }));
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-[#F2F4F2] dark:bg-[#223029] hover:bg-[#EAF4EE] dark:hover:bg-[#173025] text-xs font-bold text-[#405248] dark:text-[#B9C8BF] hover:text-[#0B5D3B] cursor-pointer transition-colors"
                    >
                      {area}
                    </button>
                  ))}
                </div>
                {isGuest && (
                  <div className="pt-2 border-t border-[#E3E9E4] dark:border-[#2A3830] flex items-center justify-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/login?next=${encodeURIComponent(guestAuthReturnUrl)}`)
                      }
                      className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <LogIn className="w-4 h-4" />
                      <span>{bi('সাইন ইন করুন', 'Sign in')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          `/login?mode=signup&next=${encodeURIComponent(guestAuthReturnUrl)}`
                        )
                      }
                      className="min-h-[44px] px-4 rounded-xl bg-[#FFF7ED] dark:bg-[#2F1D10] border border-[#F97316]/35 text-[#C2410C] dark:text-[#FDBA74] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>{bi('ফ্রি অ্যাকাউন্ট খুলুন', 'Create free account')}</span>
                    </button>
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>

      {/* === COMPACT STICKY RIGHT RAIL (Desktop only — ONE Area control, NO Saved for guest) === */}
      <aside className="hidden lg:block sticky top-[calc(var(--env-bar-height)+76px)] space-y-3.5 pb-10">
        {isGuest && (
          <section className="rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white p-4 space-y-3 shadow-soft">
            <div className="space-y-1">
              <h3 className="text-sm font-extrabold">
                {bi('মেসফ্যামিলিতে যোগ দিন', 'Join MessFamily')}
              </h3>
              <p className="text-xs text-white/85 leading-relaxed">
                {bi(
                  'পছন্দের সিটে যোগাযোগ করতে, পোস্ট সেভ করতে ও সিট অ্যালার্ট পেতে সাইন ইন করুন।',
                  'Sign in to enquire about seats, save listings, and enable instant alerts.'
                )}
              </p>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() =>
                  navigate(`/login?next=${encodeURIComponent(guestAuthReturnUrl)}`)
                }
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-white hover:bg-[#EAF4EE] text-[#0B5D3B] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <LogIn className="w-4 h-4" />
                <span>{bi('সাইন ইন করুন', 'Sign in')}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  navigate(
                    `/login?mode=signup&next=${encodeURIComponent(guestAuthReturnUrl)}`
                  )
                }
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <UserPlus className="w-4 h-4" />
                <span>{bi('অ্যাকাউন্ট খুলুন', 'Create account')}</span>
              </button>
            </div>
          </section>
        )}

        {/* Single Unified Area Control Card */}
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
            className="w-full min-h-[42px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] text-xs font-semibold text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
          >
            <option value="">{bi('সব এলাকা', 'All areas')}</option>
            {TOLET_AREAS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() =>
              currentUid ? setSeatMatchModalOpen(true) : openGuestSignIn('alert')
            }
            className="w-full min-h-[42px] px-3 rounded-xl bg-[#EAF4EE] dark:bg-[#173025] hover:bg-[#D7ECE0] dark:hover:bg-[#1D3B2E] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Bell className="w-3.5 h-3.5 shrink-0" />
            <span>
              {matchPref?.areas?.length
                ? bi(`সিট অ্যালার্ট (${matchPref.areas.length})`, `Seat alerts (${matchPref.areas.length})`)
                : bi('সিট অ্যালার্ট সেট করুন', 'Set seat alerts')}
            </span>
          </button>
        </section>

        {isGuest ? (
          <section className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft p-4 space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#5B6B62] dark:text-[#A7B8AE]">
              {bi('কীভাবে কাজ করে', 'How MessFamily works')}
            </h3>
            <div className="space-y-2.5">
              {howItWorksSteps.map((step) => (
                <div key={step.num} className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] text-[11px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                    {step.num}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#14201A] dark:text-[#EDF3EF]">
                      {step.title}
                    </p>
                    <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] leading-snug">
                      {step.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <>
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

            {/* Signed-in Shortcuts Card */}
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
          </>
        )}
      </aside>

      {/* === MOBILE AREA & SORT FILTER BOTTOM SHEET === */}
      {mobileFilterOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={bi('এলাকা ও ফিল্টার', 'Area and filters')}
          onClick={() => setMobileFilterOpen(false)}
          className="lg:hidden fixed inset-0 z-50 flex items-end justify-center bg-[#14201A]/60 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-3xl bg-white dark:bg-[#17211C] border-t border-[#E3E9E4] dark:border-[#2A3830] shadow-2xl p-4 pb-safe space-y-4 max-h-[85vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
                {bi('এলাকা ও সাজানো', 'Area & Sort')}
              </h3>
              <button
                type="button"
                onClick={() => setMobileFilterOpen(false)}
                aria-label={bi('বন্ধ করুন', 'Close')}
                className="w-11 h-11 rounded-full bg-[#F2F4F2] dark:bg-[#223029] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-extrabold uppercase tracking-wide text-[#5B6B62] dark:text-[#A7B8AE]">
                {bi('এলাকা বাছুন', 'Choose area')}
              </label>
              <select
                value={filter.area === 'all' ? '' : filter.area}
                onChange={(e) =>
                  setFilter((prev) => ({ ...prev, area: e.target.value || 'all' }))
                }
                className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] text-sm font-semibold text-[#14201A] dark:text-[#EDF3EF]"
              >
                <option value="">{bi('সব এলাকা', 'All areas')}</option>
                {TOLET_AREAS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-extrabold uppercase tracking-wide text-[#5B6B62] dark:text-[#A7B8AE]">
                {bi('পোস্ট সাজান', 'Sort by')}
              </p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'nearby', label: bi('প্রাসঙ্গিক', 'Smart') },
                    { id: 'newest', label: bi('নতুন আগে', 'Newest') },
                    { id: 'rent_asc', label: bi('কম ভাড়া', 'Lowest rent') },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFilter((prev) => ({ ...prev, sortBy: opt.id }))}
                    className={`min-h-[44px] px-2.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                      filter.sortBy === opt.id
                        ? 'bg-[#0B5D3B] text-white'
                        : 'bg-[#F2F4F2] dark:bg-[#223029] text-[#405248] dark:text-[#B9C8BF]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setFilter(DEFAULT_FEED_FILTER);
                  setMobileFilterOpen(false);
                }}
                className="flex-1 min-h-[46px] rounded-xl bg-[#F2F4F2] dark:bg-[#223029] text-sm font-bold text-[#405248] dark:text-[#B9C8BF] cursor-pointer"
              >
                {bi('রিসেট', 'Reset')}
              </button>
              <button
                type="button"
                onClick={() => setMobileFilterOpen(false)}
                className="flex-1 min-h-[46px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-extrabold cursor-pointer"
              >
                {bi('দেখুন', 'Apply')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === IN-FEED GUEST SIGN-IN SHEET (Zero hard jump to /login) === */}
      <FeedGuestSignInSheet
        context={guestSignInCtx}
        filterContext={{
          tab: filter.chip,
          area: filter.area,
          q: filter.search,
        }}
        onClose={() => setGuestSignInCtx(null)}
      />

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
          canShareToFeed={Boolean(currentUid)}
          onRequireSignIn={() => {
            const target = shareItem;
            setShareItem(null);
            openGuestSignIn('share_to_feed', target ?? undefined);
          }}
          onClose={() => setShareItem(null)}
          onShared={handleShared}
          onShareToFeed={handleShareToFeed}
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
              setGuestSignInCtx({
                action: 'enquire',
                toletId: post.id,
                messId: post.messId,
                title: `${post.messName} — ${post.area}`,
              });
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
