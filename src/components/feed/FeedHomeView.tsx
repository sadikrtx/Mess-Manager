import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BadgeCheck,
  BarChart3,
  Bell,
  Bookmark,
  Building2,
  Calculator,
  CheckCircle2,
  ChevronDown,
  Clock,
  Flame,
  ImagePlus,
  Lock,
  MapPin,
  MessageSquare,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  User,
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
  buildFeedSearchResults,
  buildUnifiedFeedItems,
  DEFAULT_FEED_FILTER,
  FEED_POPULAR_AREAS,
  filterAndSortUnifiedFeed,
  isAdminFeedPostVisibleToViewer,
  makeFeedItemKey,
  selectGuestTrendingItems,
  type FeedAuthorRole,
  type FeedComment,
  type FeedEngagementCounts,
  type FeedFilterChip,
  type FeedFilterState,
  type FeedPost,
  type FeedPostType,
  type FeedReactionType,
  type FeedSearchScope,
  type UnifiedFeedItem,
} from '../../lib/feedEngine';
import {
  createFeedPost,
  deleteFeedPost,
  getBlockedUserIds,
  getFollowedMessIds,
  incrementPostShareCount,
  setFeedPostStatus,
  setFeedReaction,
  subscribeCommentCountsByKey,
  subscribeFeedInterests,
  subscribeFeedPosts,
  subscribeMySavedPosts,
  subscribePostShareCounts,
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
import { FeedPostDetailModal } from './FeedPostDetailModal';
import { FeedShareSheet } from './FeedShareSheet';
import { MessProfileModal } from './MessProfileModal';
import { SeatMatchPrefModal } from './SeatMatchPrefModal';
import { getPostDetailPath, saveFeedScrollPosition } from './modalUtils';
import { subscribeMySeatMatchPref } from '../../lib/seatMatchingService';
import type { SeatMatchPref } from '../../lib/seatMatchingEngine';

const AREA_PREF_KEY = 'mm_feed_area_pref';
const RECENT_SEARCH_KEY = 'mm_feed_recent_searches';
const PAGE_BATCH = 10;

function readRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCH_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 6)
      : [];
  } catch {
    return [];
  }
}

function saveRecentSearch(term: string): string[] {
  const clean = term.trim();
  if (!clean) return readRecentSearches();
  const prev = readRecentSearches().filter((s) => s.toLowerCase() !== clean.toLowerCase());
  const next = [clean, ...prev].slice(0, 6);
  try {
    localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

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
  const location = useLocation();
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
  const [postShareCountsByKey, setPostShareCountsByKey] = useState<Record<string, number>>({});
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
  const [detailItemKey, setDetailItemKey] = useState<string | null>(null);

  // Sticky Facebook-style search dropdown state
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchScope, setSearchScope] = useState<FeedSearchScope>('all');
  const [searchSort, setSearchSort] = useState<'popular' | 'recent'>('popular');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => readRecentSearches());
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!searchFocused) return;
    const onDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSearchFocused(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [searchFocused]);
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

  // Live persisted share counts (guest + signed-in)
  useEffect(() => {
    return subscribePostShareCounts(setPostShareCountsByKey);
  }, [refreshTick]);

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
            setDetailItemKey(resolvedKey);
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
        } else if (resolvedKey) {
          setDetailItemKey(resolvedKey);
        }
      } else if (resolvedKey && !toletParam) {
        setDetailItemKey(resolvedKey);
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

  const engagementByKey = useMemo<Record<string, FeedEngagementCounts>>(() => {
    const map: Record<string, FeedEngagementCounts> = {};
    for (const item of allItems) {
      const legacyShares =
        item.kind === 'post'
          ? item.post.shareCount ?? 0
          : toletShareCountsById[item.tolet.id] ?? 0;
      map[item.key] = {
        reactions: reactionCountsTotal[item.key] ?? 0,
        comments: commentCountsByKey[item.key] ?? 0,
        shares:
          legacyShares +
          (postShareCountsByKey[item.key] ?? 0) +
          (shareBumpByKey[item.key] ?? 0),
      };
    }
    return map;
  }, [
    allItems,
    reactionCountsTotal,
    commentCountsByKey,
    toletShareCountsById,
    postShareCountsByKey,
    shareBumpByKey,
  ]);

  const hasActiveGuestFilter = Boolean(
    filter.chip !== 'all' ||
      (filter.area && filter.area !== 'all') ||
      filter.search.trim().length > 0
  );

  // Guests on the default feed see ONLY real trending/popular/viral posts (zero padding)
  const guestTrending = useMemo(() => {
    if (!isGuest || hasActiveGuestFilter || savedOnly) return null;
    return selectGuestTrendingItems(allItems, engagementByKey, {
      maxCount: 20,
    });
  }, [isGuest, hasActiveGuestFilter, savedOnly, allItems, engagementByKey]);

  const filteredItems = useMemo(() => {
    if (savedOnly) {
      return allItems.filter((item) => savedKeys.has(item.key));
    }
    if (guestTrending) {
      return guestTrending.items;
    }
    return filterAndSortUnifiedFeed(allItems, filter, engagementByKey);
  }, [allItems, filter, savedKeys, savedOnly, guestTrending, engagementByKey]);

  const searchResults = useMemo(
    () => buildFeedSearchResults(allItems, filter.search, engagementByKey, searchSort),
    [allItems, filter.search, engagementByKey, searchSort]
  );

  const detailItem = useMemo(
    () => (detailItemKey ? allItems.find((i) => i.key === detailItemKey) ?? null : null),
    [allItems, detailItemKey]
  );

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

  const openPostPage = useCallback(
    (target: UnifiedFeedItem) => {
      saveFeedScrollPosition(`${location.pathname}${location.search || ''}`);
      navigate(getPostDetailPath(target));
    },
    [location.pathname, location.search, navigate]
  );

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
    const rawId = item.kind === 'tolet' ? item.tolet.id : item.post.id;
    const ok = await incrementPostShareCount(item.kind, rawId);
    if (!ok) {
      setShareBumpByKey((prev) => ({
        ...prev,
        [item.key]: (prev[item.key] ?? 0) + 1,
      }));
    }
    if (item.kind === 'tolet' && currentUid) {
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
    if (!currentUid) {
      openGuestSignIn('report', item);
      return;
    }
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
      <div className={`w-full max-w-[620px] mx-auto lg:mx-0 space-y-3.5 ${isGuest ? 'pb-4 lg:pb-6' : 'pb-24 lg:pb-10'}`}>
        {/* Unified Sticky Search Bar (mobile + desktop — zero overlap with header or dropdown) */}
        <div
          ref={searchBoxRef}
          className="sticky top-[calc(var(--env-bar-height)+3.5rem)] sm:top-[calc(var(--env-bar-height)+4rem)] z-30 -mx-3 px-3 sm:-mx-2 sm:px-2 py-2 bg-[#F4F7F4]/70 dark:bg-[#0D1411]/70 backdrop-blur-xl border-b border-white/60 dark:border-white/10"
        >
          <div className="flex items-center gap-2 relative">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#0B5D3B]/70 dark:text-[#6EE7B7]/80 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={filter.search}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setFilter((prev) => ({ ...prev, search: e.target.value }));
                  setSearchFocused(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (filter.search.trim()) {
                      setRecentSearches(saveRecentSearch(filter.search));
                    }
                    setSearchFocused(false);
                  }
                }}
                placeholder={bi(
                  'পোস্ট, মেস, এলাকা বা মানুষ খুঁজুন…',
                  'Search posts, messes, areas, or people…'
                )}
                aria-label={bi('পোস্ট, মেস, এলাকা বা মানুষ খুঁজুন', 'Search posts, messes, areas, or people')}
                className="w-full min-h-[44px] pl-10 pr-9 rounded-full bg-white/80 dark:bg-[#17211C]/80 backdrop-blur-xl border border-white/90 dark:border-white/15 text-sm text-[#14201A] dark:text-[#EDF3EF] placeholder:text-[#687970] dark:placeholder:text-[#8CA095] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/40 shadow-[0_4px_18px_rgba(11,93,59,0.06)]"
              />
              {filter.search && (
                <button
                  type="button"
                  onClick={() => setFilter((prev) => ({ ...prev, search: '' }))}
                  aria-label={bi('খোঁজা পরিষ্কার করুন', 'Clear search')}
                  className="w-9 h-9 rounded-full flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-[#788880] hover:text-[#14201A] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMobileFilterOpen(true)}
              aria-label={bi('এলাকা ও সাজানো ফিল্টার', 'Area and sort filters')}
              className={`lg:hidden min-h-[44px] px-3 rounded-full border text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors backdrop-blur-xl ${
                hasActiveArea || filter.sortBy !== 'nearby'
                  ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                  : 'bg-white/80 dark:bg-[#17211C]/80 border-white/90 dark:border-white/15 text-[#14201A] dark:text-[#EDF3EF] shadow-[0_4px_14px_rgba(11,93,59,0.05)]'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4 shrink-0" />
              <span className="max-w-[68px] truncate">
                {hasActiveArea ? filter.area : bi('ফিল্টার', 'Filter')}
              </span>
            </button>

            {/* Facebook-style Search Results Dropdown positioned cleanly BELOW the search bar */}
            {searchFocused && (
              <div
                role="listbox"
                aria-label={bi('খোঁজার ফলাফল', 'Search results')}
                className="absolute left-0 right-0 top-full mt-2 z-50 rounded-2xl bg-white dark:bg-[#13201A] border border-[#DCE5DF] dark:border-[#2A3C33] shadow-2xl overflow-hidden max-h-[70vh] flex flex-col"
              >
                {/* Entity Scope Tabs + Sort Toggle */}
                <div className="shrink-0 px-3 pt-2.5 pb-2 border-b border-[#E3E9E4] dark:border-[#2A3830] space-y-2 bg-[#F7F8F5] dark:bg-[#101A15]">
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                    {(
                      [
                        { id: 'all', label: bi('সব', 'All') },
                        { id: 'posts', label: bi('পোস্ট', 'Posts') },
                        { id: 'messes', label: bi('মেস', 'Messes') },
                        { id: 'areas', label: bi('এলাকা', 'Areas') },
                        { id: 'people', label: bi('মানুষ', 'People') },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setSearchScope(tab.id)}
                        className={`min-h-[34px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          searchScope === tab.id
                            ? 'bg-[#0B5D3B] text-white'
                            : 'bg-white dark:bg-[#1E2A23] text-[#405248] dark:text-[#B9C8BF] border border-[#E3E9E4] dark:border-[#2A3830]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                      {filter.search.trim()
                        ? bi(`"${filter.search.trim()}"-এর ফলাফল`, `Results for "${filter.search.trim()}"`)
                        : bi('জনপ্রিয় ও সাম্প্রতিক খোঁজ', 'Popular & recent')}
                    </span>
                    <div className="inline-flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSearchSort('popular')}
                        className={`px-2 py-1 rounded-md font-bold inline-flex items-center gap-1 cursor-pointer ${
                          searchSort === 'popular'
                            ? 'bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7]'
                            : 'text-[#5B6B62] dark:text-[#9CB0A5]'
                        }`}
                      >
                        <Flame className="w-3 h-3" />
                        <span>{bi('জনপ্রিয়', 'Popular')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSearchSort('recent')}
                        className={`px-2 py-1 rounded-md font-bold inline-flex items-center gap-1 cursor-pointer ${
                          searchSort === 'recent'
                            ? 'bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7]'
                            : 'text-[#5B6B62] dark:text-[#9CB0A5]'
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        <span>{bi('সাম্প্রতিক', 'Recent')}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Dropdown Body */}
                <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-2.5">
                  {!filter.search.trim() && recentSearches.length > 0 && (
                    <div>
                      <div className="px-2 pb-1 flex items-center justify-between text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5]">
                        <span>{bi('সাম্প্রতিক খোঁজ', 'Recent searches')}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setRecentSearches([]);
                            try {
                              localStorage.removeItem(RECENT_SEARCH_KEY);
                            } catch {
                              // ignore
                            }
                          }}
                          className="text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline cursor-pointer"
                        >
                          {bi('মুছুন', 'Clear')}
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap px-2">
                        {recentSearches.map((term) => (
                          <button
                            key={term}
                            type="button"
                            onClick={() => {
                              setFilter((prev) => ({ ...prev, search: term }));
                              setSearchFocused(false);
                            }}
                            className="min-h-[32px] px-2.5 rounded-lg bg-[#F2F4F2] dark:bg-[#223029] text-xs font-semibold text-[#14201A] dark:text-[#EDF3EF] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Clock className="w-3 h-3 text-[#788880]" />
                            <span>{term}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Areas */}
                  {(searchScope === 'all' || searchScope === 'areas') &&
                    searchResults.areas.length > 0 && (
                      <div>
                        <p className="px-2 pb-1 text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5]">
                          {bi('এলাকা', 'Areas')}
                        </p>
                        <div className="space-y-0.5">
                          {searchResults.areas.slice(0, searchScope === 'areas' ? 6 : 3).map((hit) => (
                            <button
                              key={hit.area}
                              type="button"
                              onClick={() => {
                                setFilter((prev) => ({ ...prev, area: hit.area, search: '' }));
                                setRecentSearches(saveRecentSearch(hit.area));
                                setSearchFocused(false);
                              }}
                              className="w-full px-2.5 py-2 rounded-xl hover:bg-[#F2F4F2] dark:hover:bg-[#223029] flex items-center justify-between gap-2 text-left cursor-pointer"
                            >
                              <span className="flex items-center gap-2.5 min-w-0">
                                <span className="w-8 h-8 rounded-full bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
                                  <MapPin className="w-4 h-4" />
                                </span>
                                <span className="text-xs font-bold text-[#14201A] dark:text-[#EDF3EF] truncate">
                                  {hit.area}
                                </span>
                              </span>
                              <span className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums whitespace-nowrap shrink-0">
                                {hit.openSeats > 0
                                  ? bi(`${hit.openSeats} সিট খালি`, `${hit.openSeats} open`)
                                  : bi(`${hit.postCount} পোস্ট`, `${hit.postCount} posts`)}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* Messes */}
                  {(searchScope === 'all' || searchScope === 'messes') &&
                    searchResults.messes.length > 0 && (
                      <div>
                        <p className="px-2 pb-1 text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5]">
                          {bi('মেস', 'Messes')}
                        </p>
                        <div className="space-y-0.5">
                          {searchResults.messes.slice(0, searchScope === 'messes' ? 5 : 3).map((hit) => (
                            <button
                              key={hit.messId}
                              type="button"
                              onClick={() => {
                                if (filter.search.trim()) {
                                  setRecentSearches(saveRecentSearch(filter.search));
                                }
                                setSearchFocused(false);
                                if (hit.sampleToLet) {
                                  setMessProfilePost(hit.sampleToLet);
                                } else {
                                  setMessProfilePost(null);
                                  setMessProfileIdDirect(hit.messId);
                                }
                              }}
                              className="w-full px-2.5 py-2 rounded-xl hover:bg-[#F2F4F2] dark:hover:bg-[#223029] flex items-center justify-between gap-2 text-left cursor-pointer"
                            >
                              <span className="flex items-center gap-2.5 min-w-0">
                                <span className="w-8 h-8 rounded-full bg-[#FFF7ED] dark:bg-[#2F1D10] text-[#F97316] flex items-center justify-center shrink-0">
                                  <Building2 className="w-4 h-4" />
                                </span>
                                <span className="min-w-0">
                                  <span className="flex items-center gap-1 text-xs font-bold text-[#14201A] dark:text-[#EDF3EF] truncate">
                                    <span className="truncate">{hit.messName}</span>
                                    {hit.verified && (
                                      <BadgeCheck className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                                    )}
                                  </span>
                                  {hit.area && (
                                    <span className="block text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] truncate">
                                      {hit.area}
                                    </span>
                                  )}
                                </span>
                              </span>
                              {hit.openSeats > 0 && (
                                <span className="text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums whitespace-nowrap shrink-0">
                                  {bi(`${hit.openSeats} খালি`, `${hit.openSeats} open`)}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* People */}
                  {(searchScope === 'all' || searchScope === 'people') &&
                    searchResults.people.length > 0 && (
                      <div>
                        <p className="px-2 pb-1 text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5]">
                          {bi('মানুষ', 'People')}
                        </p>
                        <div className="space-y-0.5">
                          {searchResults.people.slice(0, searchScope === 'people' ? 5 : 3).map((person) => (
                            <button
                              key={person.uid}
                              type="button"
                              onClick={() => {
                                if (filter.search.trim()) {
                                  setRecentSearches(saveRecentSearch(filter.search));
                                }
                                setSearchFocused(false);
                                setProfileModalTarget({
                                  uid: person.uid,
                                  name: person.name,
                                  subtitle: person.messName,
                                  photoURL: person.photoURL,
                                });
                              }}
                              className="w-full px-2.5 py-2 rounded-xl hover:bg-[#F2F4F2] dark:hover:bg-[#223029] flex items-center justify-between gap-2 text-left cursor-pointer"
                            >
                              <span className="flex items-center gap-2.5 min-w-0">
                                {person.photoURL ? (
                                  <img
                                    src={person.photoURL}
                                    alt={person.name}
                                    referrerPolicy="no-referrer"
                                    className="w-8 h-8 rounded-full object-cover shrink-0"
                                  />
                                ) : (
                                  <span className="w-8 h-8 rounded-full bg-[#EFF6FF] dark:bg-[#172538] text-[#1D4ED8] dark:text-[#93C5FD] flex items-center justify-center shrink-0">
                                    <User className="w-4 h-4" />
                                  </span>
                                )}
                                <span className="min-w-0">
                                  <span className="block text-xs font-bold text-[#14201A] dark:text-[#EDF3EF] truncate">
                                    {person.name}
                                  </span>
                                  {person.messName && (
                                    <span className="block text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] truncate">
                                      {person.messName}
                                    </span>
                                  )}
                                </span>
                              </span>
                              <span className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums shrink-0">
                                {bi(`${person.postCount} পোস্ট`, `${person.postCount} posts`)}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* Posts */}
                  {(searchScope === 'all' || searchScope === 'posts') &&
                    searchResults.posts.length > 0 && (
                      <div>
                        <p className="px-2 pb-1 text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5]">
                          {bi('পোস্ট', 'Posts')}
                        </p>
                        <div className="space-y-0.5">
                          {searchResults.posts.slice(0, searchScope === 'posts' ? 6 : 4).map((hit) => {
                            const title =
                              hit.kind === 'tolet'
                                ? `${hit.tolet.messName} — ${hit.tolet.area}`
                                : hit.post.title || hit.post.body.slice(0, 60);
                            const eng = engagementByKey[hit.key];
                            return (
                              <button
                                key={hit.key}
                                type="button"
                                onClick={() => {
                                  if (filter.search.trim()) {
                                    setRecentSearches(saveRecentSearch(filter.search));
                                  }
                                  setSearchFocused(false);
                                  openPostPage(hit);
                                }}
                                className="w-full px-2.5 py-2 rounded-xl hover:bg-[#F2F4F2] dark:hover:bg-[#223029] flex items-center justify-between gap-2 text-left cursor-pointer"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-bold text-[#14201A] dark:text-[#EDF3EF] truncate">
                                    {title}
                                  </p>
                                  <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] truncate">
                                    {hit.kind === 'tolet'
                                      ? bi(`সিট খালি · ৳${hit.tolet.monthlyRent}`, `Seat · ৳${hit.tolet.monthlyRent}`)
                                      : `${hit.post.authorName}${hit.area && hit.area !== 'বাংলাদেশ' ? ` · ${hit.area}` : ''}`}
                                  </p>
                                </div>
                                {eng && (eng.reactions > 0 || eng.comments > 0) && (
                                  <span className="text-[10.5px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums whitespace-nowrap shrink-0">
                                    {eng.reactions} · {eng.comments}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                  {searchResults.posts.length === 0 &&
                    searchResults.messes.length === 0 &&
                    searchResults.areas.length === 0 &&
                    searchResults.people.length === 0 && (
                      <div className="py-6 text-center text-xs font-medium text-[#5B6B62] dark:text-[#9CB0A5]">
                        {bi('কোনো মিল পাওয়া যায়নি — অন্য শব্দে খুঁজুন।', 'No matching results found.')}
                      </div>
                    )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Composer (Signed-in) OR Calm Glassy Guest Intro Strip (Zero repetitive auth buttons) */}
        {isGuest ? (
          <section
            ref={howItWorksRef}
            className={`rounded-2xl bg-white/75 dark:bg-[#17211C]/75 backdrop-blur-xl border border-white/85 dark:border-white/10 shadow-[0_8px_32px_rgba(11,93,59,0.06)] px-4 py-3.5 transition-all ${
              guideFocused ? 'ring-2 ring-[#F97316]/70 ring-offset-2 ring-offset-[#F4F7F4]' : ''
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <div className="min-w-0 flex items-start gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FFF7ED] to-[#FFEDD5] dark:from-[#332013] dark:to-[#24160C] text-[#EA580C] dark:text-[#FDBA74] border border-[#F97316]/20 flex items-center justify-center shrink-0 mt-0.5">
                  <Flame className="w-4 h-4" />
                </span>
                <div className="min-w-0 space-y-0.5">
                  <h1 className="text-sm sm:text-base font-extrabold text-[#14201A] dark:text-[#EDF3EF] leading-snug">
                    {guestTrending
                      ? bi('জনপ্রিয় পোস্ট ও মেস সিট', 'Trending posts & mess seats')
                      : bi('পাবলিক মেস ফিড', 'Public mess feed')}
                  </h1>
                  <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] leading-relaxed">
                    {bi(
                      'পোস্টে ক্লিক করে বিস্তারিত ও সব মন্তব্য পড়ুন — নম্বর ও পূর্ণ ঠিকানা গোপন থাকে।',
                      'Tap any post to read full details and comments — contacts stay private.'
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const el = document.getElementById('about-messfamily');
                  el?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="self-start sm:self-center shrink-0 min-h-[38px] px-3.5 rounded-xl bg-[#EAF4EE]/90 dark:bg-[#173025]/90 hover:bg-[#D7ECE0] dark:hover:bg-[#1E3D2F] text-[#0B5D3B] dark:text-[#6EE7B7] border border-[#0B5D3B]/15 text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
              >
                <span>{bi('মেস ও ফিচার দেখুন', 'Explore features')}</span>
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
            {guideFocused && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3 pt-3 border-t border-[#E3E9E4]/80 dark:border-white/10">
                {howItWorksSteps.map((step) => (
                  <div
                    key={step.num}
                    className="rounded-xl bg-[#F4F7F4]/85 dark:bg-[#101814]/70 border border-white/70 dark:border-white/5 px-3 py-2 flex items-start gap-2"
                  >
                    <span className="w-5 h-5 rounded-full bg-[#0B5D3B] text-white text-[11px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                      {step.num}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#14201A] dark:text-[#EDF3EF] leading-snug">{step.title}</p>
                      <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] leading-snug">{step.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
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
                className={`shrink-0 min-h-[40px] sm:min-h-[36px] px-3.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer transition-all backdrop-blur-md ${
                  active
                    ? 'bg-[#0B5D3B] text-white shadow-[0_4px_12px_rgba(11,93,59,0.22)]'
                    : 'bg-white/75 dark:bg-[#17211C]/75 border border-white/85 dark:border-white/10 text-[#405248] dark:text-[#B9C8BF] hover:bg-white dark:hover:bg-[#1D2B24] hover:border-[#0B5D3B]/35'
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
          <div className="rounded-2xl bg-white/80 dark:bg-[#17211C]/80 backdrop-blur-xl border border-white/85 dark:border-white/10 p-8 text-center space-y-2.5">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#FFF7ED] dark:bg-[#2F1D10] text-[#EA580C] dark:text-[#FDBA74] border border-[#F97316]/20 flex items-center justify-center">
              {savedOnly ? (
                <Bookmark className="w-5 h-5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              ) : guestTrending ? (
                <Flame className="w-5 h-5" />
              ) : (
                <Sparkles className="w-5 h-5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              )}
            </div>
            <h3 className="text-sm font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
              {savedOnly
                ? bi('কোনো সেভ করা পোস্ট নেই', 'No saved posts yet')
                : guestTrending
                ? bi('এখনও কোনো জনপ্রিয় পোস্ট নেই', 'No trending posts right now')
                : bi('এই ফিল্টারে কোনো পোস্ট পাওয়া যায়নি', 'No posts match this filter')}
            </h3>
            <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] max-w-sm mx-auto leading-relaxed">
              {guestTrending
                ? bi(
                    'সাইন-আউট অবস্থায় শুধুমাত্র জনপ্রিয় ও পিন করা পোস্ট দেখানো হয়। সব পোস্ট দেখতে সাইন ইন করুন অথবা খালি সিট খুঁজুন।',
                    'Only trending and pinned posts appear before login. Sign in to view all posts or browse open seats.'
                  )
                : currentUid
                ? bi(
                    'ফিল্টার বদলান অথবা প্রথম পোস্টটি আপনিই শেয়ার করুন।',
                    'Try clearing filters or share the first post.'
                  )
                : bi(
                    'সব এলাকার সিট ও পোস্ট দেখতে ফিল্টার রিসেট করুন।',
                    'Reset filters to browse seats and community posts across areas.'
                  )}
            </p>
            <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
              {guestTrending ? (
                <>
                  <button
                    type="button"
                    onClick={() => setFilter((prev) => ({ ...prev, chip: 'seat' }))}
                    className="min-h-[42px] px-4 rounded-xl bg-white dark:bg-[#173025] border border-[#0B5D3B]/25 text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold cursor-pointer"
                  >
                    {bi('সব খালি সিট দেখুন', 'Browse all open seats')}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/login?next=${encodeURIComponent(guestAuthReturnUrl)}`)}
                    className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold cursor-pointer"
                  >
                    {bi('সব পোস্ট দেখতে সাইন ইন', 'Sign in for all posts')}
                  </button>
                </>
              ) : (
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
                  className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold cursor-pointer"
                >
                  {savedOnly || filter.chip !== 'all' || hasActiveArea || filter.search || !currentUid
                    ? bi('সব পোস্ট দেখুন', 'Show all posts')
                    : bi('পোস্ট তৈরি করুন', 'Create a post')}
                </button>
              )}
            </div>

            {/* When zero posts pass the trending threshold, surface real open seat listings */}
            {guestTrending && (() => {
              const openSeats = allItems
                .filter((i): i is Extract<UnifiedFeedItem, { kind: 'tolet' }> => i.kind === 'tolet')
                .slice(0, 3);
              if (openSeats.length === 0) return null;
              return (
                <div className="pt-4 mt-4 border-t border-[#E3E9E4] dark:border-white/10 text-left space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7]">
                      {bi('সাম্প্রতিক খালি সিট ও রুম', 'Available seats & rooms')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setFilter((prev) => ({ ...prev, chip: 'seat' }))}
                      className="text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline cursor-pointer"
                    >
                      {bi('সব দেখুন', 'View all')}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                    {openSeats.map((seatItem) => {
                      const tp = seatItem.tolet;
                      return (
                        <button
                          key={seatItem.key}
                          type="button"
                          onClick={() => openPostPage(seatItem)}
                          className="w-full text-left rounded-xl bg-[#F7F8F5] dark:bg-[#101A15] hover:bg-[#EAF4EE] dark:hover:bg-[#173025] border border-[#E3E9E4] dark:border-[#24372E] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-[#14201A] dark:text-[#EDF3EF] truncate">
                              {tp.messName}
                            </p>
                            <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] truncate">
                              {tp.area} · {tp.type === 'seat' ? bi('সিট খালি', 'Seat vacant') : bi('রুম খালি', 'Room vacant')}
                            </p>
                          </div>
                          <span className="shrink-0 text-xs font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                            ৳{Number(seatItem.rentValue || 0).toLocaleString('en-US')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>
        ) : (
          <div className="space-y-3.5">
            {visibleItems.map((item, idx) => {
              const legacyShares =
                item.kind === 'post'
                  ? item.post.shareCount ?? 0
                  : toletShareCountsById[item.tolet.id] ?? 0;
              const shareCount =
                legacyShares +
                (postShareCountsByKey[item.key] ?? 0) +
                (shareBumpByKey[item.key] ?? 0);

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
                    onOpenPostDetail={openPostPage}
                    showTrendingBadge={Boolean(guestTrending)}
                    onCopyLinkShared={(target) => void handleShared(target)}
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
              <section className="rounded-2xl bg-white/75 dark:bg-[#17211C]/75 backdrop-blur-xl border border-white/85 dark:border-white/10 shadow-[0_8px_32px_rgba(11,93,59,0.06)] p-5 text-center space-y-3">
                {isGuest && guestTrending ? (
                  <>
                    <div className="w-10 h-10 mx-auto rounded-2xl bg-[#FFF7ED] dark:bg-[#2F1D10] text-[#EA580C] dark:text-[#FDBA74] border border-[#F97316]/20 flex items-center justify-center">
                      {visibleItems.length < 3 ? (
                        <Flame className="w-4 h-4" />
                      ) : (
                        <Lock className="w-4 h-4" />
                      )}
                    </div>
                    <h3 className="text-sm font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
                      {guestTrending.hiddenCount > 0
                        ? bi(
                            `জনপ্রিয় পোস্ট এখানেই শেষ — আরও ${guestTrending.hiddenCount}টি পোস্ট আছে`,
                            `Trending posts end here — ${guestTrending.hiddenCount} more posts inside`
                          )
                        : bi('জনপ্রিয় পোস্ট এখানেই শেষ', 'End of trending posts')}
                    </h3>
                    <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] max-w-sm mx-auto leading-relaxed">
                      {visibleItems.length < 3
                        ? bi(
                            'আরও জনপ্রিয় ও ট্রেন্ডিং পোস্ট আসছে। সব সাধারণ পোস্ট দেখতে সাইন ইন করুন।',
                            'More trending posts are coming soon. Sign in to view all regular posts.'
                          )
                        : bi(
                            'সাইন-আউট অবস্থায় শুধুমাত্র জনপ্রিয় ও পিন করা পোস্ট দেখানো হয়।',
                            'Only trending and pinned posts are shown to guests.'
                          )}
                    </p>
                  </>
                ) : (
                  <>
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
                  </>
                )}
                <div className="flex items-center justify-center gap-1.5 flex-wrap">
                  {FEED_POPULAR_AREAS.slice(0, 6).map((area) => (
                    <button
                      key={area}
                      type="button"
                      onClick={() => {
                        setFilter((prev) => ({ ...prev, area }));
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-white/80 dark:bg-[#223029]/80 border border-white/80 dark:border-white/10 hover:bg-[#EAF4EE] dark:hover:bg-[#173025] text-xs font-bold text-[#405248] dark:text-[#B9C8BF] hover:text-[#0B5D3B] cursor-pointer transition-colors"
                    >
                      {area}
                    </button>
                  ))}
                </div>
                {isGuest && (
                  <div className="pt-2 border-t border-[#E3E9E4]/70 dark:border-white/10">
                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/login?next=${encodeURIComponent(guestAuthReturnUrl)}`)
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline cursor-pointer min-h-[36px]"
                    >
                      <span>
                        {guestTrending && guestTrending.hiddenCount > 0
                          ? bi(
                              `বাকি ${guestTrending.hiddenCount}টি পোস্ট দেখতে প্রবেশ করুন`,
                              `Enter to view ${guestTrending.hiddenCount} more posts`
                            )
                          : bi('সব পোস্ট দেখতে প্রবেশ করুন', 'Enter to view all posts')}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>

      {/* === COMPACT STICKY RIGHT RAIL (Desktop only — Glassy helpful widgets, NO repetitive auth card) === */}
      <aside className="hidden lg:block sticky top-[calc(var(--env-bar-height)+76px)] space-y-3.5 pb-10">
        {/* Single Unified Area Control Card */}
        <section className="rounded-2xl bg-white/75 dark:bg-[#17211C]/75 backdrop-blur-xl border border-white/85 dark:border-white/10 shadow-[0_8px_32px_rgba(11,93,59,0.06)] p-4 space-y-3">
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
            className="w-full min-h-[42px] px-3 rounded-xl bg-white/80 dark:bg-[#101814]/80 border border-[#DCE5DF] dark:border-white/10 text-xs font-semibold text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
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
            className="w-full min-h-[42px] px-3 rounded-xl bg-[#EAF4EE]/90 dark:bg-[#173025]/90 hover:bg-[#D7ECE0] dark:hover:bg-[#1D3B2E] text-[#0B5D3B] dark:text-[#6EE7B7] border border-[#0B5D3B]/15 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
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
          <>
            {/* Glassy Illustrative Meal Rate Card */}
            <section className="rounded-2xl bg-gradient-to-br from-[#0B5D3B]/92 to-[#063D27]/95 backdrop-blur-xl border border-white/20 shadow-[0_12px_32px_rgba(6,61,39,0.22)] text-white p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold inline-flex items-center gap-1.5">
                  <Calculator className="w-3.5 h-3.5 text-[#FDBA74] shrink-0" />
                  <span>{bi('এক নজরে হিসাব', 'Sample monthly math')}</span>
                </h3>
                <span className="text-[10px] font-bold text-emerald-100/90 bg-white/12 px-2 py-0.5 rounded-full">
                  {bi('উদাহরণ', 'Example')}
                </span>
              </div>
              <div className="rounded-xl bg-white/12 border border-white/15 p-3 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-emerald-50/90 tabular-nums">
                  <span>{bi('মোট বাজার', 'Total bazar')}</span>
                  <span className="font-bold">৳১৮,০০০</span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-emerald-50/90 tabular-nums">
                  <span>{bi('মোট মিল', 'Total meals')}</span>
                  <span className="font-bold">৩০০</span>
                </div>
                <div className="pt-1.5 border-t border-white/15 flex items-center justify-between text-xs tabular-nums">
                  <span className="font-bold">{bi('মিল রেট', 'Meal rate')}</span>
                  <span className="font-extrabold text-[#FDBA74]">৳৬০ / মিল</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] tabular-nums">
                <div className="rounded-xl bg-[#F97316]/20 border border-[#F97316]/30 px-2.5 py-2">
                  <p className="text-emerald-50/80">{bi('রহিম দেবে', 'Rahim pays')}</p>
                  <p className="font-extrabold text-[#FED7AA]">৳৭০০</p>
                </div>
                <div className="rounded-xl bg-white/12 border border-white/15 px-2.5 py-2">
                  <p className="text-emerald-50/80">{bi('করিম পাবে', 'Karim gets')}</p>
                  <p className="font-extrabold text-emerald-200">৳৮০০</p>
                </div>
              </div>
            </section>

            {/* Glassy How It Works Card */}
            <section className="rounded-2xl bg-white/75 dark:bg-[#17211C]/75 backdrop-blur-xl border border-white/85 dark:border-white/10 shadow-[0_8px_32px_rgba(11,93,59,0.06)] p-4 space-y-3">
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
              <button
                type="button"
                onClick={() => {
                  const el = document.getElementById('about-messfamily');
                  el?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="w-full min-h-[38px] px-3 rounded-xl bg-white/80 dark:bg-[#101814]/80 hover:bg-[#EAF4EE] dark:hover:bg-[#173025] border border-[#DCE5DF] dark:border-white/10 text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] cursor-pointer transition-colors"
              >
                {bi('মেস ও সব ফিচার সম্পর্কে জানুন ↓', 'Explore MessFamily features ↓')}
              </button>
            </section>
          </>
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
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { id: 'nearby', label: bi('প্রাসঙ্গিক', 'Smart') },
                    { id: 'popular', label: bi('জনপ্রিয়', 'Popular') },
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

      {detailItem && (
        <FeedPostDetailModal
          item={detailItem}
          currentUid={currentUid}
          currentName={currentName}
          currentRole={currentRole}
          currentMessName={isActiveManager ? selectedMess?.name ?? null : null}
          isActiveManager={isActiveManager}
          isFeedBanned={isFeedBanned}
          reactionCount={reactionCountsTotal[detailItem.key] ?? 0}
          reactionCounts={reactionCountsByKey[detailItem.key]}
          myReaction={myReactionByKey[detailItem.key] ?? null}
          commentCount={commentCountsByKey[detailItem.key] ?? 0}
          shareCount={
            (detailItem.kind === 'post'
              ? detailItem.post.shareCount ?? 0
              : toletShareCountsById[detailItem.tolet.id] ?? 0) +
            (postShareCountsByKey[detailItem.key] ?? 0) +
            (shareBumpByKey[detailItem.key] ?? 0)
          }
          commentLikeCountsById={commentLikeCountsById}
          myLikedCommentIds={myLikedCommentIds}
          onReact={handleReact}
          onShare={(target) => setShareItem(target)}
          onOpenProfile={(uid, name, subtitle, photoURL) =>
            setProfileModalTarget({ uid, name, subtitle, photoURL })
          }
          onOpenMessProfile={(post) => setMessProfilePost(post)}
          onOpenMessById={(messId) => {
            setMessProfilePost(null);
            setMessProfileIdDirect(messId);
          }}
          onEnquire={(post) => {
            if (!currentUid) {
              openGuestSignIn('enquire', detailItem);
              return;
            }
            setEnquiryPost(post);
          }}
          onOfferSeat={handleOfferSeat}
          onReportItem={handleReportItem}
          onReportComment={handleReportComment}
          onRequireSignIn={(action = 'post', targetItem = detailItem) =>
            openGuestSignIn(action, targetItem)
          }
          onClose={() => setDetailItemKey(null)}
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
