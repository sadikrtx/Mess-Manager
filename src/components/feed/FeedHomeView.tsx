import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  BadgeCheck,
  Bell,
  Bookmark,
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Flag,
  Heart,
  History,
  Home,
  MapPin,
  Megaphone,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Share2,
  SlidersHorizontal,
  Sparkles,
  UserSearch,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useMess } from '../../contexts/MessContext';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import { formatDisplayDate } from '../../lib/dateUtils';
import {
  buildUnifiedFeedItems,
  DEFAULT_FEED_FILTER,
  FEED_POPULAR_AREAS,
  filterAndSortUnifiedFeed,
  getFeedFacilityShortLabel,
  getFeedToLetStatusBadgeClass,
  getFeedToLetStatusLabel,
  makeFeedItemKey,
  partitionFeedSections,
  resolveFeedAudience,
  type FeedAuthorRole,
  type FeedComment,
  type FeedFilterChip,
  type FeedFilterState,
  type FeedPost,
  type FeedPostType,
  type FeedSortOption,
  type SeatAlertPref,
  type UnifiedFeedItem,
} from '../../lib/feedEngine';
import {
  deleteFeedPost,
  fetchCommentCountsByKey,
  fetchMySeatAlerts,
  setFeedPostStatus,
  subscribeFeedInterests,
  subscribeFeedPosts,
  subscribeMySavedPosts,
  toggleFeedInterest,
  toggleSavedFeedPost,
} from '../../lib/feedService';
import {
  formatPreferredLabel,
  formatToLetTypeLabel,
  TOLET_AREAS,
  TOLET_PREFERRED_OPTIONS,
  type ToLetPost,
  type ToLetPreferredType,
} from '../../lib/toLetEngine';
import {
  deleteToLetPost,
  pauseExpiredToLetPosts,
  renewToLetPost,
  setToLetPostStatus,
  subscribeMessToLetPosts,
  subscribeMyToLetEnquiries,
  subscribePublishedToLetPosts,
} from '../../lib/toLetService';
import { FeedCommentsSection } from './FeedCommentsSection';
import {
  FeedEnquiryModal,
  FeedPostComposerModal,
  FeedReportModal,
  SeatAlertModal,
  ToLetFeedComposerModal,
  type FeedReportTarget,
} from './FeedComposerModals';
import { FeedPostCard } from './FeedPostCard';

const AREA_PREF_KEY = 'mm_feed_area_pref';

export const FeedHomeView: React.FC = () => {
  const { user, profile } = useAuth();
  const {
    selectedMess,
    archivedMesses,
    messesLoading,
  } = useMess();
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
  const hasArchivedMess = archivedMesses.length > 0 || selectedMess?.myStatus === 'left';

  const audience = useMemo(
    () =>
      resolveFeedAudience({
        hasActiveMess: isActiveMember,
        isActiveManager,
        hasArchivedMess,
      }),
    [isActiveMember, isActiveManager, hasArchivedMess]
  );

  const [savedArea, setSavedArea] = useState<string>(() => {
    try {
      return localStorage.getItem(AREA_PREF_KEY) || '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    if (!savedArea && selectedMess?.area) {
      setSavedArea(selectedMess.area);
    }
  }, [selectedMess?.area, savedArea]);

  const handleSelectPreferredArea = (nextArea: string) => {
    setSavedArea(nextArea);
    setFilter((prev) => ({
      ...prev,
      selectedArea: nextArea,
    }));
    try {
      if (nextArea) localStorage.setItem(AREA_PREF_KEY, nextArea);
      else localStorage.removeItem(AREA_PREF_KEY);
    } catch {
      // ignore storage errors
    }
  };

  // Data state
  const [publicToLets, setPublicToLets] = useState<ToLetPost[]>([]);
  const [ownMessToLets, setOwnMessToLets] = useState<ToLetPost[]>([]);
  const [feedPosts, setFeedPosts] = useState<FeedPost[]>([]);
  const [toLetLoading, setToLetLoading] = useState(true);
  const [postsLoading, setPostsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [savedKeys, setSavedKeys] = useState<Set<string>>(new Set());
  const [interestCounts, setInterestCounts] = useState<Record<string, number>>({});
  const [myInterestKeys, setMyInterestKeys] = useState<Set<string>>(new Set());
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [myEnquiredPostIds, setMyEnquiredPostIds] = useState<Set<string>>(new Set());
  const [seatAlerts, setSeatAlerts] = useState<SeatAlertPref[]>([]);

  // Filter & Sort state
  const [filter, setFilter] = useState<FeedFilterState>(() => ({
    ...DEFAULT_FEED_FILTER,
    selectedArea: savedArea,
  }));
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [minRentInput, setMinRentInput] = useState('');
  const [maxRentInput, setMaxRentInput] = useState('');

  // Modal state
  const [detailItem, setDetailItem] = useState<UnifiedFeedItem | null>(null);
  const [detailPhotoIdx, setDetailPhotoIdx] = useState(0);

  const [postComposerOpen, setPostComposerOpen] = useState(false);
  const [postComposerInitialType, setPostComposerInitialType] =
    useState<FeedPostType>('looking');
  const [editingFeedPost, setEditingFeedPost] = useState<FeedPost | null>(null);

  const [toLetComposerOpen, setToLetComposerOpen] = useState(false);
  const [editingToLet, setEditingToLet] = useState<ToLetPost | null>(null);

  const [alertModalOpen, setAlertModalOpen] = useState(false);
  const [enquiryPost, setEnquiryPost] = useState<ToLetPost | null>(null);
  const [reportTarget, setReportTarget] = useState<FeedReportTarget | null>(null);

  // Subscriptions
  useEffect(() => {
    setToLetLoading(true);
    const unsub = subscribePublishedToLetPosts(
      (list) => {
        setPublicToLets(list);
        setToLetLoading(false);
      },
      () => {
        setToLetLoading(false);
        setLoadError(
          bi('টু-লেট তালিকা লোড করতে সমস্যা হয়েছে।', 'Could not load To-Let listings.')
        );
      }
    );
    return () => unsub();
  }, [bi]);

  useEffect(() => {
    if (!isActiveManager || !selectedMess?.id) {
      setOwnMessToLets([]);
      return;
    }
    const unsub = subscribeMessToLetPosts(selectedMess.id, true, (list) => {
      setOwnMessToLets(list);
      if (user?.uid && list.length > 0) {
        void pauseExpiredToLetPosts({ posts: list, actorUid: user.uid });
      }
    });
    return () => unsub();
  }, [isActiveManager, selectedMess?.id, user?.uid]);

  useEffect(() => {
    setPostsLoading(true);
    const unsub = subscribeFeedPosts(
      (list) => {
        setFeedPosts(list);
        setPostsLoading(false);
      },
      () => {
        setPostsLoading(false);
        setLoadError(
          bi('ফিড পোস্ট লোড করা যায়নি।', 'Could not load feed posts.')
        );
      }
    );
    return () => unsub();
  }, [bi]);

  useEffect(() => {
    fetchCommentCountsByKey().then(setCommentCounts).catch(() => {});
  }, []);

  useEffect(() => {
    const unsub = subscribeFeedInterests(
      ({ countsByKey, myKeys }) => {
        setInterestCounts(countsByKey);
        setMyInterestKeys(myKeys);
      },
      user?.uid
    );
    return () => unsub();
  }, [user?.uid]);

  useEffect(() => {
    if (!user?.uid) {
      setSavedKeys(new Set());
      setMyEnquiredPostIds(new Set());
      setSeatAlerts([]);
      return;
    }
    const u1 = subscribeMySavedPosts(user.uid, setSavedKeys);
    const u2 = subscribeMyToLetEnquiries(user.uid, true, (list) => {
      setMyEnquiredPostIds(new Set(list.map((e) => e.postId)));
    });
    fetchMySeatAlerts(user.uid).then(setSeatAlerts).catch(() => {});
    return () => {
      u1();
      u2();
    };
  }, [user?.uid]);

  // Merge own mess To-Let posts + public To-Let posts without duplicates
  const mergedToLets = useMemo(() => {
    const map = new Map<string, ToLetPost>();
    for (const p of publicToLets) map.set(p.id, p);
    for (const p of ownMessToLets) map.set(p.id, p);
    return Array.from(map.values());
  }, [publicToLets, ownMessToLets]);

  const unifiedItems = useMemo(
    () =>
      buildUnifiedFeedItems(mergedToLets, feedPosts, {
        includeOwnNonPublishedToLetUid: user?.uid ?? null,
      }),
    [mergedToLets, feedPosts, user?.uid]
  );

  // Sync ?item=<key> deep-link modal
  const paramItemKey = searchParams.get('item');
  useEffect(() => {
    if (!paramItemKey || unifiedItems.length === 0) return;
    const match = unifiedItems.find((i) => i.key === paramItemKey);
    if (match) {
      setDetailItem(match);
      setDetailPhotoIdx(0);
    }
  }, [paramItemKey, unifiedItems]);

  // Keep detailItem fresh when underlying item updates
  useEffect(() => {
    if (!detailItem) return;
    const updated = unifiedItems.find((i) => i.key === detailItem.key);
    if (updated) setDetailItem(updated);
  }, [unifiedItems, detailItem?.key]);

  const filteredItems = useMemo(() => {
    const list = filterAndSortUnifiedFeed(unifiedItems, {
      ...filter,
      selectedArea: savedArea,
    });
    if (savedOnly) {
      return list.filter((i) => savedKeys.has(i.key));
    }
    return list;
  }, [unifiedItems, filter, savedArea, savedOnly, savedKeys]);

  const sections = useMemo(
    () => partitionFeedSections(filteredItems, savedArea),
    [filteredItems, savedArea]
  );

  const isDefaultBrowse =
    filter.chip === 'all' &&
    filter.area === 'all' &&
    !filter.search.trim() &&
    filter.minRent === null &&
    filter.maxRent === null &&
    filter.preferredMemberType === 'all' &&
    !savedOnly;

  const myDisplayName =
    profile?.name ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    bi('বন্ধু', 'Friend');

  const commentAuthorRole: FeedAuthorRole = isActiveManager
    ? 'manager'
    : isActiveMember
      ? 'member'
      : 'user';

  const loading = toLetLoading && postsLoading;

  const applyRentFilter = (minStr: string, maxStr: string) => {
    const minVal = minStr.trim() ? Number(minStr) : null;
    const maxVal = maxStr.trim() ? Number(maxStr) : null;
    setFilter((prev) => ({
      ...prev,
      minRent: minVal !== null && Number.isFinite(minVal) ? minVal : null,
      maxRent: maxVal !== null && Number.isFinite(maxVal) ? maxVal : null,
    }));
  };

  const resetAllFilters = () => {
    setFilter({
      ...DEFAULT_FEED_FILTER,
      selectedArea: savedArea,
    });
    setMinRentInput('');
    setMaxRentInput('');
    setSavedOnly(false);
  };

  // Handlers
  const handleToggleSave = async (item: UnifiedFeedItem) => {
    if (!user?.uid) {
      navigate('/login');
      return;
    }
    const currentlySaved = savedKeys.has(item.key);
    try {
      await toggleSavedFeedPost({
        uid: user.uid,
        targetType: item.kind === 'tolet' ? 'tolet' : 'post',
        targetId: item.id,
        currentlySaved,
      });
      showToast(
        currentlySaved
          ? bi('সেভ তালিকা থেকে সরানো হয়েছে', 'Removed from saved')
          : bi('পোস্ট সেভ হয়েছে', 'Saved')
      );
    } catch {
      showToast(bi('সেভ করা যায়নি। আবার চেষ্টা করুন।', 'Could not save.'), 'error');
    }
  };

  const handleToggleInterest = async (item: UnifiedFeedItem) => {
    if (!user?.uid) {
      navigate('/login');
      return;
    }
    const currentlyInterested = myInterestKeys.has(item.key);
    try {
      await toggleFeedInterest({
        uid: user.uid,
        targetType: item.kind === 'tolet' ? 'tolet' : 'post',
        targetId: item.id,
        currentlyInterested,
      });
    } catch {
      showToast(bi('আপডেট করা যায়নি।', 'Could not update interest.'), 'error');
    }
  };

  const handleShare = async (item: UnifiedFeedItem) => {
    const sharePath =
      item.kind === 'tolet'
        ? `/find-seat/${item.id}`
        : `/app/feed?item=${encodeURIComponent(item.key)}`;
    const fullUrl = `${window.location.origin}${sharePath}`;
    const title =
      item.kind === 'tolet'
        ? `${item.tolet.messName} (${item.tolet.area}) — ৳${item.tolet.monthlyRent}`
        : item.post.title;

    try {
      if (navigator.share) {
        await navigator.share({ title, url: fullUrl });
        return;
      }
    } catch {
      // Fallback to clipboard copy if user cancels or share fails
    }

    try {
      await navigator.clipboard.writeText(fullUrl);
      showToast(bi('লিংক কপি হয়েছে', 'Link copied'));
    } catch {
      showToast(bi('লিংক কপি করা যায়নি', 'Could not copy link'), 'error');
    }
  };

  const handleChangeToLetStatus = async (
    post: ToLetPost,
    status: 'published' | 'paused' | 'closed'
  ) => {
    try {
      await setToLetPostStatus({
        postId: post.id,
        status,
        seatsRemaining:
          status === 'closed'
            ? 0
            : status === 'published' && post.seatsRemaining < 1
              ? 1
              : undefined,
      });
      showToast(
        `${bi('স্ট্যাটাস আপডেট:', 'Status updated:')} ${getFeedToLetStatusLabel(status, lang)}`
      );
    } catch {
      showToast(bi('স্ট্যাটাস পরিবর্তন করা যায়নি।', 'Could not update status.'), 'error');
    }
  };

  const handleRenewToLet = async (post: ToLetPost) => {
    try {
      await renewToLetPost(post.id);
      showToast(bi('পোস্ট ৩০ দিনের জন্য নবায়ন হয়েছে', 'Renewed for 30 days'));
    } catch {
      showToast(bi('নবায়ন করা যায়নি।', 'Could not renew post.'), 'error');
    }
  };

  const handleDeleteToLet = async (post: ToLetPost) => {
    try {
      await deleteToLetPost(post.id);
      if (detailItem?.key === makeFeedItemKey('tolet', post.id)) {
        setDetailItem(null);
      }
      showToast(bi('টু-লেট পোস্ট মুছে ফেলা হয়েছে', 'To-Let deleted'));
    } catch {
      showToast(bi('মুছে ফেলা যায়নি।', 'Could not delete post.'), 'error');
    }
  };

  const handleToggleFeedPostStatus = async (post: FeedPost) => {
    const next = post.status === 'active' ? 'closed' : 'active';
    try {
      await setFeedPostStatus(post.id, next);
      showToast(
        next === 'closed'
          ? bi('পোস্ট বন্ধ করা হয়েছে', 'Post closed')
          : bi('পোস্ট আবার চালু হয়েছে', 'Post reopened')
      );
    } catch {
      showToast(bi('স্ট্যাটাস আপডেট করা যায়নি।', 'Could not update status.'), 'error');
    }
  };

  const handleDeleteFeedPost = async (post: FeedPost) => {
    try {
      await deleteFeedPost(post.id);
      if (detailItem?.key === makeFeedItemKey('post', post.id)) {
        setDetailItem(null);
      }
      showToast(bi('পোস্ট মুছে ফেলা হয়েছে', 'Post deleted'));
    } catch {
      showToast(bi('মুছে ফেলা যায়নি।', 'Could not delete post.'), 'error');
    }
  };

  const openItemDetail = (item: UnifiedFeedItem) => {
    setDetailItem(item);
    setDetailPhotoIdx(0);
    const next = new URLSearchParams(searchParams);
    next.set('item', item.key);
    setSearchParams(next, { replace: true });
  };

  const closeItemDetail = () => {
    setDetailItem(null);
    if (searchParams.has('item')) {
      const next = new URLSearchParams(searchParams);
      next.delete('item');
      setSearchParams(next, { replace: true });
    }
  };

  const openLookingComposer = () => {
    if (!user) {
      navigate('/login');
      return;
    }
    setEditingFeedPost(null);
    setPostComposerInitialType('looking');
    setPostComposerOpen(true);
  };

  const openTipsComposer = () => {
    if (!user) {
      navigate('/login');
      return;
    }
    setEditingFeedPost(null);
    setPostComposerInitialType('tips');
    setPostComposerOpen(true);
  };

  const openToLetComposer = (postToEdit: ToLetPost | null = null) => {
    if (!user || !selectedMess || !isActiveManager) return;
    setEditingToLet(postToEdit);
    setToLetComposerOpen(true);
  };

  const renderCard = (item: UnifiedFeedItem, compact = false) => (
    <FeedPostCard
      key={`${compact ? 'sec_' : ''}${item.key}`}
      item={item}
      currentUid={user?.uid}
      saved={savedKeys.has(item.key)}
      interested={myInterestKeys.has(item.key)}
      interestCount={interestCounts[item.key] ?? 0}
      commentCount={commentCounts[item.key] ?? 0}
      alreadyEnquired={
        item.kind === 'tolet' ? myEnquiredPostIds.has(item.id) : false
      }
      compact={compact}
      onOpenDetail={openItemDetail}
      onToggleSave={(it) => void handleToggleSave(it)}
      onToggleInterest={(it) => void handleToggleInterest(it)}
      onShare={(it) => void handleShare(it)}
      onReport={(it) => {
        if (!user) {
          navigate('/login');
          return;
        }
        setReportTarget(
          it.kind === 'tolet'
            ? {
                targetType: 'post',
                targetId: it.id,
                postId: it.id,
                messId: it.tolet.messId,
                messName: it.tolet.messName,
                postArea: it.area,
              }
            : {
                targetType: it.post.type,
                targetId: it.id,
                postId: it.id,
                messId: it.post.authorMessId || 'feed',
                messName: it.post.authorMessName || 'ফিড',
                postArea: it.area,
              }
        );
      }}
      onEnquire={
        item.kind === 'tolet'
          ? (post) => {
              if (!user) {
                navigate('/login');
                return;
              }
              setEnquiryPost(post);
            }
          : undefined
      }
      onEditToLet={isActiveManager ? (post) => openToLetComposer(post) : undefined}
      onChangeToLetStatus={
        isActiveManager
          ? (post, st) => void handleChangeToLetStatus(post, st)
          : undefined
      }
      onRenewToLet={isActiveManager ? (post) => void handleRenewToLet(post) : undefined}
      onDeleteToLet={isActiveManager ? (post) => void handleDeleteToLet(post) : undefined}
      onEditFeedPost={(post) => {
        setEditingFeedPost(post);
        setPostComposerInitialType(post.type);
        setPostComposerOpen(true);
      }}
      onToggleFeedPostStatus={(post) => void handleToggleFeedPostStatus(post)}
      onDeleteFeedPost={(post) => void handleDeleteFeedPost(post)}
    />
  );

  return (
    <div className="space-y-5">
      {/* 1. Rich Smart Feed Header (Greeting + Area Selector + Big Search + Popular Area Chips) */}
      <section className="rounded-3xl bg-gradient-to-br from-[#0B5D3B] via-[#094D31] to-[#063D27] text-white p-5 sm:p-6 shadow-soft space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white/80">
              {bi(`স্বাগতম, ${myDisplayName}`, `Welcome, ${myDisplayName}`)}
            </p>
            <h1 className="mt-0.5 text-xl sm:text-2xl font-extrabold tracking-tight">
              {bi('মেস ফিড ও সিট মার্কেট', 'Mess Feed & Seat Finder')}
            </h1>
          </div>

          {/* Area Selector Pill */}
          <div className="flex items-center gap-2">
            <label className="sr-only" htmlFor="feed-preferred-area">
              {bi('আপনার এলাকা', 'Your area')}
            </label>
            <div className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 border border-white/25 px-3 py-2 text-xs font-bold">
              <MapPin className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
              <select
                id="feed-preferred-area"
                value={savedArea}
                onChange={(e) => handleSelectPreferredArea(e.target.value)}
                className="bg-transparent text-white font-bold focus:outline-none cursor-pointer [&>option]:text-[#14201A]"
              >
                <option value="">{bi('এলাকা বাছুন', 'Select area')}</option>
                {Array.from(new Set([...FEED_POPULAR_AREAS, ...TOLET_AREAS])).map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Big Search Input */}
        <div className="relative">
          <Search className="w-4.5 h-4.5 text-[#5B6B62] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={filter.search}
            onChange={(e) =>
              setFilter((prev) => ({ ...prev, search: e.target.value }))
            }
            placeholder={bi('এলাকা / মেস খুঁজুন...', 'Search area or mess...')}
            className="w-full min-h-[48px] pl-10 pr-4 rounded-2xl bg-white text-[#14201A] placeholder-[#5B6B62] text-sm sm:text-base font-medium shadow-sm focus:outline-none focus:ring-2 focus:ring-[#F97316]"
          />
        </div>

        {/* Popular Area Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          <span className="text-[11px] font-bold text-white/75 shrink-0 mr-1">
            {bi('জনপ্রিয়:', 'Popular:')}
          </span>
          {FEED_POPULAR_AREAS.map((areaName) => {
            const active = filter.area === areaName;
            return (
              <button
                key={areaName}
                type="button"
                onClick={() => {
                  const nextArea = active ? 'all' : areaName;
                  setFilter((prev) => ({ ...prev, area: nextArea }));
                  if (!active && !savedArea) handleSelectPreferredArea(areaName);
                }}
                className={`min-h-[32px] px-3 rounded-xl text-xs font-bold whitespace-nowrap border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#F97316] text-white border-[#F97316]'
                    : 'bg-white/15 hover:bg-white/25 text-white border-white/20'
                }`}
              >
                {areaName}
              </button>
            );
          })}
        </div>

        {/* Quick Create Action Strip */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={openLookingComposer}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            <UserSearch className="w-4 h-4" />
            <span>{bi('সিট খুঁজছি পোস্ট দিন', 'Post looking for seat')}</span>
          </button>

          {isActiveManager && (
            <>
              <button
                type="button"
                onClick={() => openToLetComposer(null)}
                className="min-h-[40px] px-3.5 rounded-xl bg-white text-[#0B5D3B] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{bi('সিট/রুম খালি পোস্ট', 'Post vacant seat')}</span>
              </button>

              <button
                type="button"
                onClick={openTipsComposer}
                className="min-h-[40px] px-3.5 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Megaphone className="w-4 h-4" />
                <span>{bi('নোটিশ/টিপস', 'Notice / Tips')}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              if (!user) {
                navigate('/login');
                return;
              }
              setAlertModalOpen(true);
            }}
            className="min-h-[40px] px-3 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer tabular-nums"
          >
            <Bell className="w-3.5 h-3.5" />
            <span>
              {bi('অ্যালার্ট', 'Alerts')}
              {seatAlerts.length > 0 ? ` (${seatAlerts.length})` : ''}
            </span>
          </button>
        </div>
      </section>

      {/* 2. Audience Context Card (Pinned Mess for Member/Manager OR Archive for Left User OR Join/Create for Non-member) */}
      {!messesLoading && audience === 'member' && selectedMess && (
        <section className="rounded-2xl bg-white border border-[#0B5D3B]/25 shadow-soft p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[#0B5D3B]">
                {bi('আপনার সক্রিয় মেস (পিন করা)', 'Your active mess (pinned)')}
              </div>
              <div className="text-sm sm:text-base font-bold text-[#14201A] truncate">
                {selectedMess.name}
                {selectedMess.area ? ` • ${selectedMess.area}` : ''}
              </div>
            </div>
          </div>
          <Link
            to={`/app?mess=${selectedMess.id}`}
            className="min-h-[38px] px-3.5 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
          >
            <Home className="w-3.5 h-3.5" />
            <span>{bi('হিসাব ও মিল', 'Mess home')}</span>
          </Link>
        </section>
      )}

      {!messesLoading && audience === 'manager' && selectedMess && (
        <section className="rounded-2xl bg-white border border-[#0B5D3B]/25 shadow-soft p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[#C2410C]">
                {bi('ম্যানেজার প্যানেল (পিন করা)', 'Manager workspace (pinned)')}
              </div>
              <div className="text-sm sm:text-base font-bold text-[#14201A] truncate">
                {selectedMess.name}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to={`/app/to-let?mess=${selectedMess.id}&tab=enquiries`}
              className="min-h-[38px] px-3 rounded-xl bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30 text-xs font-bold inline-flex items-center gap-1"
            >
              <span>{bi('এনকোয়ারি ইনবক্স', 'Enquiries')}</span>
              <ExternalLink className="w-3 h-3" />
            </Link>
            <Link
              to={`/app?mess=${selectedMess.id}`}
              className="min-h-[38px] px-3 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] text-xs font-bold inline-flex items-center gap-1"
            >
              <span>{bi('মেস হোম', 'Home')}</span>
            </Link>
          </div>
        </section>
      )}

      {!messesLoading && audience === 'left' && (
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
              <History className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-bold text-[#14201A]">
                {bi('নতুন মেস খুঁজছেন?', 'Looking for a new mess?')}
              </div>
              <div className="text-xs text-[#5B6B62]">
                {bi(
                  'পূর্বের মেসের আর্কাইভ ও আমার ইতিহাস যেকোনো সময় দেখতে পারবেন।',
                  'Your past mess archives & history remain accessible anytime.'
                )}
              </div>
            </div>
          </div>
          <Link
            to="/app/my-history"
            className="min-h-[38px] px-3.5 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] text-xs font-bold inline-flex items-center gap-1.5"
          >
            <History className="w-3.5 h-3.5" />
            <span>{bi('আমার ইতিহাস', 'My History')}</span>
          </Link>
        </section>
      )}

      {!messesLoading && audience === 'non_member' && (
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#14201A]">
              {bi('নিজের মেস চালু করবেন বা কোড দিয়ে যোগ দেবেন?', 'Starting or joining a mess?')}
            </div>
            <div className="text-xs text-[#5B6B62]">
              {bi('মিল, বাজার ও হিসাব আলাদা রাখতে মেস তৈরি করুন বা ইনভাইট কোড দিন।', 'Create a mess or join via invite code anytime.')}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/app/join"
              className="min-h-[38px] px-3 rounded-xl border border-[#0B5D3B] text-[#0B5D3B] text-xs font-bold inline-flex items-center gap-1"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>{bi('যোগ দিন', 'Join')}</span>
            </Link>
            <Link
              to="/app/create-mess"
              className="min-h-[38px] px-3 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{bi('মেস তৈরি', 'Create')}</span>
            </Link>
          </div>
        </section>
      )}

      {/* 3. Filter Chips + Sort + Expandable Filters Bar */}
      <section className="space-y-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {(
            [
              { id: 'all', bn: 'সব', en: 'All' },
              { id: 'seat', bn: 'সিট খালি', en: 'Seats' },
              { id: 'room', bn: 'রুম খালি', en: 'Rooms' },
              { id: 'looking', bn: 'সিট খুঁজছি', en: 'Looking' },
              { id: 'tips', bn: 'টিপস', en: 'Tips' },
            ] as { id: FeedFilterChip; bn: string; en: string }[]
          ).map((chip) => {
            const active = filter.chip === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() =>
                  setFilter((prev) => ({ ...prev, chip: chip.id }))
                }
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                    : 'bg-white text-[#14201A] border-[#E3E9E4] hover:bg-[#F7F8F5]'
                }`}
              >
                {lang === 'en' ? chip.en : chip.bn}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                { id: 'nearby', bn: 'কাছের', en: 'Nearby' },
                { id: 'newest', bn: 'নতুন', en: 'Newest' },
                { id: 'rent_asc', bn: 'ভাড়া কম', en: 'Lowest rent' },
              ] as { id: FeedSortOption; bn: string; en: string }[]
            ).map((s) => {
              const active = filter.sortBy === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() =>
                    setFilter((prev) => ({ ...prev, sortBy: s.id }))
                  }
                  className={`min-h-[34px] px-3 rounded-xl text-xs font-bold border cursor-pointer ${
                    active
                      ? 'bg-[#EAF4EE] text-[#0B5D3B] border-[#0B5D3B]/35'
                      : 'bg-white text-[#5B6B62] border-[#E3E9E4]'
                  }`}
                >
                  {lang === 'en' ? s.en : s.bn}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setSavedOnly((prev) => !prev)}
              className={`min-h-[34px] px-3 rounded-xl text-xs font-bold border inline-flex items-center gap-1 cursor-pointer ${
                savedOnly
                  ? 'bg-[#FFF7ED] text-[#C2410C] border-[#F97316]/35'
                  : 'bg-white text-[#5B6B62] border-[#E3E9E4]'
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 ${savedOnly ? 'fill-current' : ''}`} />
              <span>{bi('সেভড', 'Saved')}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowFiltersPanel((prev) => !prev)}
            className={`min-h-[34px] px-3 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer ${
              showFiltersPanel
                ? 'bg-[#14201A] text-white border-[#14201A]'
                : 'bg-white text-[#14201A] border-[#E3E9E4]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{bi('ফিল্টার', 'Filters')}</span>
          </button>
        </div>

        {/* Expandable Advanced Filter Panel */}
        {showFiltersPanel && (
          <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                  {bi('এলাকা', 'Area')}
                </label>
                <select
                  value={filter.area}
                  onChange={(e) =>
                    setFilter((prev) => ({ ...prev, area: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-xs font-semibold"
                >
                  <option value="all">{bi('সব এলাকা', 'All areas')}</option>
                  {Array.from(new Set([...FEED_POPULAR_AREAS, ...TOLET_AREAS])).map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                  {bi('সর্বনিম্ন ভাড়া (৳)', 'Min rent (৳)')}
                </label>
                <input
                  type="number"
                  min={0}
                  value={minRentInput}
                  onChange={(e) => {
                    setMinRentInput(e.target.value);
                    applyRentFilter(e.target.value, maxRentInput);
                  }}
                  placeholder="2000"
                  className="w-full min-h-[40px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-xs tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                  {bi('সর্বোচ্চ ভাড়া (৳)', 'Max rent (৳)')}
                </label>
                <input
                  type="number"
                  min={0}
                  value={maxRentInput}
                  onChange={(e) => {
                    setMaxRentInput(e.target.value);
                    applyRentFilter(minRentInput, e.target.value);
                  }}
                  placeholder="6000"
                  className="w-full min-h-[40px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-xs tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                  {bi('পছন্দ', 'Resident type')}
                </label>
                <select
                  value={filter.preferredMemberType}
                  onChange={(e) =>
                    setFilter((prev) => ({
                      ...prev,
                      preferredMemberType: e.target.value as 'all' | ToLetPreferredType,
                    }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-xs font-semibold"
                >
                  {TOLET_PREFERRED_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {lang === 'en' ? opt.en : opt.bn}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={resetAllFilters}
                className="text-xs font-bold text-[#0B5D3B] hover:underline cursor-pointer"
              >
                {bi('সব ফিল্টার রিসেট করুন', 'Reset all filters')}
              </button>
            </div>
          </div>
        )}
      </section>

      {loadError && (
        <div
          role="alert"
          className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/20 p-4 text-sm text-[#DC2626] flex items-center gap-2"
        >
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* 4. Skeleton Loading / Feed Sections / Honest Empty State */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="rounded-2xl bg-white border border-[#E3E9E4] overflow-hidden animate-pulse"
            >
              <div className="aspect-[16/10] w-full bg-[#EAF4EE]" />
              <div className="p-5 space-y-3">
                <div className="h-6 w-32 rounded-lg bg-[#F1F5F2]" />
                <div className="h-4 w-48 rounded-lg bg-[#F1F5F2]" />
                <div className="h-10 w-full rounded-xl bg-[#F1F5F2]" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <section className="rounded-3xl bg-white border border-[#E3E9E4] shadow-soft p-7 sm:p-10 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center">
            <Sparkles className="w-7 h-7" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-lg sm:text-xl font-bold text-[#14201A]">
              {bi('এখনো কোনো ম্যাচিং পোস্ট নেই', 'No matching posts yet')}
            </h2>
            <p className="text-sm text-[#5B6B62]">
              {bi(
                'নিজের প্রয়োজনীয় এলাকা ও বাজেট দিয়ে সিট খুঁজছি পোস্ট দিন অথবা অ্যালার্ট চালু রাখুন।',
                'Post what seat you are looking for or set a seat alert to get notified.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={openLookingComposer}
              className="min-h-[44px] px-5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
            >
              <UserSearch className="w-4 h-4" />
              <span>{bi('সিট খুঁজছি post দিন', 'Post looking for seat')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (!user) {
                  navigate('/login');
                  return;
                }
                setAlertModalOpen(true);
              }}
              className="min-h-[44px] px-5 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              <span>{bi('সিট অ্যালার্ট সেট করুন', 'Set seat alert')}</span>
            </button>
            {!isDefaultBrowse && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] text-sm font-bold text-[#5B6B62] cursor-pointer"
              >
                {bi('সব পোস্ট দেখুন', 'Show all posts')}
              </button>
            )}
          </div>
        </section>
      ) : (
        <div className="space-y-6">
          {/* Curated Section 1: আপনার এলাকায় খালি সিট */}
          {isDefaultBrowse && savedArea && sections.nearbySeats.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base sm:text-lg font-extrabold text-[#14201A] flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-[#F97316]" />
                  <span>
                    {bi(
                      `আপনার এলাকায় খালি সিট (${savedArea})`,
                      `Open seats near ${savedArea}`
                    )}
                  </span>
                </h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {sections.nearbySeats.map((item) => renderCard(item, true))}
              </div>
            </section>
          )}

          {/* Curated Section 2: শীঘ্রই খালি হবে */}
          {isDefaultBrowse && sections.soonAvailable.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-base sm:text-lg font-extrabold text-[#14201A] flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-[#0B5D3B]" />
                <span>{bi('শীঘ্রই খালি হবে', 'Available soon')}</span>
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {sections.soonAvailable.map((item) => renderCard(item, true))}
              </div>
            </section>
          )}

          {/* Main Section: নতুন post / Filtered results */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base sm:text-lg font-extrabold text-[#14201A] tabular-nums">
                {isDefaultBrowse
                  ? bi('নতুন post', 'Latest posts')
                  : bi(`ফলাফল (${filteredItems.length})`, `Results (${filteredItems.length})`)}
              </h2>
              <span className="text-xs font-semibold text-[#5B6B62] tabular-nums">
                {bi(`মোট ${filteredItems.length} টি`, `${filteredItems.length} items`)}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredItems.map((item) => renderCard(item, false))}
            </div>
          </section>
        </div>
      )}

      {/* 5. Post Detail Modal + Threaded Comments */}
      {detailItem && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/55 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={closeItemDetail}
        >
          <div
            className="w-full sm:max-w-[680px] max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white border border-[#E3E9E4] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky modal top */}
            <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-sm border-b border-[#E3E9E4] px-5 py-3.5 flex items-center justify-between gap-3">
              <span className="text-sm font-bold text-[#14201A] truncate">
                {detailItem.kind === 'tolet'
                  ? detailItem.tolet.messName
                  : detailItem.post.title}
              </span>
              <button
                type="button"
                onClick={closeItemDetail}
                aria-label={bi('বন্ধ করুন', 'Close')}
                className="w-9 h-9 rounded-xl bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-5">
              {detailItem.kind === 'tolet' ? (
                <>
                  {/* Photos */}
                  {detailItem.tolet.photos.length > 0 && (
                    <div className="relative aspect-[16/10] w-full rounded-2xl overflow-hidden bg-[#EAF4EE]">
                      <img
                        src={
                          detailItem.tolet.photos[
                            Math.min(detailPhotoIdx, detailItem.tolet.photos.length - 1)
                          ]
                        }
                        alt={detailItem.tolet.messName}
                        className="w-full h-full object-cover"
                      />
                      {detailItem.tolet.photos.length > 1 && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setDetailPhotoIdx(
                                (p) =>
                                  (p - 1 + detailItem.tolet.photos.length) %
                                  detailItem.tolet.photos.length
                              )
                            }
                            className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center cursor-pointer"
                          >
                            <ChevronLeft className="w-5 h-5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDetailPhotoIdx(
                                (p) => (p + 1) % detailItem.tolet.photos.length
                              )
                            }
                            className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center cursor-pointer"
                          >
                            <ChevronRight className="w-5 h-5" />
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {/* Details */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg bg-[#14201A] text-white px-2.5 py-1 text-xs font-bold">
                        {formatToLetTypeLabel(detailItem.tolet.type, lang)}
                      </span>
                      <span
                        className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${getFeedToLetStatusBadgeClass(
                          detailItem.tolet.status
                        )}`}
                      >
                        {getFeedToLetStatusLabel(detailItem.tolet.status, lang)}
                      </span>
                      {detailItem.tolet.verified && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#0B5D3B] text-white px-2.5 py-1 text-xs font-bold">
                          <BadgeCheck className="w-3.5 h-3.5" />
                          <span>{bi('যাচাইকৃত', 'Verified')}</span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <span className="text-2xl font-extrabold text-[#0B5D3B] tabular-nums">
                          ৳{detailItem.tolet.monthlyRent.toLocaleString('en-US')}
                        </span>
                        <span className="text-sm text-[#5B6B62]"> / {bi('মাস', 'month')}</span>
                        {detailItem.tolet.advance > 0 && (
                          <span className="ml-2 text-xs text-[#5B6B62] tabular-nums">
                            ({bi('অগ্রিম:', 'Advance:')} ৳{detailItem.tolet.advance.toLocaleString('en-US')})
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-bold text-[#0B5D3B] bg-[#EAF4EE] px-3 py-1 rounded-lg tabular-nums">
                        {bi(
                          `${detailItem.tolet.seatsRemaining}/${detailItem.tolet.seatsTotal} সিট খালি`,
                          `${detailItem.tolet.seatsRemaining}/${detailItem.tolet.seatsTotal} open`
                        )}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-[#5B6B62]">
                      <span className="inline-flex items-center gap-1 text-[#14201A]">
                        <MapPin className="w-3.5 h-3.5 text-[#F97316]" />
                        {detailItem.tolet.area}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Calendar className="w-3.5 h-3.5 text-[#0B5D3B]" />
                        {bi('উপলব্ধ:', 'Available:')}{' '}
                        {formatDisplayDate(detailItem.tolet.availableFrom, lang)}
                      </span>
                      <span>
                        • {formatPreferredLabel(detailItem.tolet.preferredMemberType, lang)}
                      </span>
                    </div>

                    {detailItem.tolet.description && (
                      <p className="text-sm text-[#14201A] leading-relaxed whitespace-pre-line">
                        {detailItem.tolet.description}
                      </p>
                    )}

                    {detailItem.tolet.facilities.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {detailItem.tolet.facilities.map((f) => (
                          <span
                            key={f}
                            className="rounded-lg bg-[#F7F8F5] border border-[#E3E9E4] px-2.5 py-1 text-xs font-semibold text-[#14201A]"
                          >
                            {getFeedFacilityShortLabel(f, lang)}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="rounded-xl bg-[#FFF7ED] border border-[#F97316]/25 p-3 text-xs font-medium text-[#C2410C]">
                      {bi(
                        'সুরক্ষা: ম্যানেজারের ফোন নম্বর ও সঠিক বাসার ঠিকানা এখানে লুকানো থাকে — এনকোয়ারি অনুমোদন হলে আনলক হয়।',
                        'Privacy: Phone number & exact address are hidden — unlocked once manager accepts your enquiry.'
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {(!user || detailItem.tolet.ownerUid !== user.uid) &&
                        detailItem.tolet.status === 'published' && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!user) {
                                navigate('/login');
                                return;
                              }
                              setEnquiryPost(detailItem.tolet);
                            }}
                            className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Send className="w-4 h-4" />
                            <span>
                              {myEnquiredPostIds.has(detailItem.id)
                                ? bi('জিজ্ঞাসা পাঠানো হয়েছে', 'Enquired')
                                : bi('এনকোয়ারি পাঠান', 'Send enquiry')}
                            </span>
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => void handleToggleInterest(detailItem)}
                        className="min-h-[42px] px-3.5 rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer tabular-nums"
                      >
                        <Heart
                          className={`w-4 h-4 ${
                            myInterestKeys.has(detailItem.key)
                              ? 'fill-current text-[#F97316]'
                              : ''
                          }`}
                        />
                        <span>
                          {bi('আগ্রহী', 'Interested')} ({interestCounts[detailItem.key] ?? 0})
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleShare(detailItem)}
                        className="min-h-[42px] px-3.5 rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Share2 className="w-4 h-4" />
                        <span>{bi('শেয়ার', 'Share')}</span>
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                        detailItem.post.type === 'looking'
                          ? 'bg-[#FFF7ED] text-[#C2410C]'
                          : 'bg-[#EAF4EE] text-[#0B5D3B]'
                      }`}
                    >
                      {detailItem.post.type === 'looking'
                        ? bi('সিট খুঁজছি', 'Looking for seat')
                        : bi('মেস নোটিশ ও টিপস', 'Mess notice & tips')}
                    </span>
                    <span className="text-xs font-semibold text-[#5B6B62]">
                      • {detailItem.post.authorName}
                    </span>
                    {detailItem.post.type === 'tips' && detailItem.post.authorMessName && (
                      <span className="rounded-md bg-[#EAF4EE] text-[#0B5D3B] px-2 py-0.5 text-[11px] font-bold">
                        {detailItem.post.authorMessName}
                      </span>
                    )}
                  </div>
                  <h3 className="text-lg font-bold text-[#14201A]">
                    {detailItem.post.title}
                  </h3>
                  <p className="text-sm text-[#14201A] leading-relaxed whitespace-pre-line">
                    {detailItem.post.body}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#5B6B62]">
                    <span className="inline-flex items-center gap-1 font-semibold text-[#14201A]">
                      <MapPin className="w-3.5 h-3.5 text-[#F97316]" />
                      {detailItem.post.area}
                    </span>
                    {detailItem.post.moveInDate && (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-[#0B5D3B]" />
                        {formatDisplayDate(detailItem.post.moveInDate, lang)}
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className="border-t border-[#E3E9E4] pt-4">
                <FeedCommentsSection
                  targetType={detailItem.kind === 'tolet' ? 'tolet' : 'post'}
                  targetId={detailItem.id}
                  postOwnerUid={
                    detailItem.kind === 'tolet'
                      ? detailItem.tolet.ownerUid
                      : detailItem.post.authorUid
                  }
                  currentUser={
                    user
                      ? {
                          uid: user.uid,
                          name: myDisplayName,
                          role: commentAuthorRole,
                          messName: isActiveManager ? selectedMess?.name ?? null : null,
                        }
                      : null
                  }
                  onCountChange={(cnt) =>
                    setCommentCounts((prev) => ({
                      ...prev,
                      [detailItem.key]: cnt,
                    }))
                  }
                  onReportComment={(comment: FeedComment) => {
                    if (!user) {
                      navigate('/login');
                      return;
                    }
                    setReportTarget({
                      targetType: 'comment',
                      targetId: comment.id,
                      postId: detailItem.id,
                      messId:
                        detailItem.kind === 'tolet'
                          ? detailItem.tolet.messId
                          : detailItem.post.authorMessId || 'feed',
                      messName:
                        detailItem.kind === 'tolet'
                          ? detailItem.tolet.messName
                          : detailItem.post.authorMessName || 'ফিড',
                      postArea: detailItem.area,
                    });
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 6. Composer, Alert, Enquiry & Report Modals */}
      {user && (
        <>
          <FeedPostComposerModal
            open={postComposerOpen}
            initialType={postComposerInitialType}
            editingPost={editingFeedPost}
            authorUid={user.uid}
            authorName={myDisplayName}
            authorRole={commentAuthorRole}
            isActiveMember={isActiveMember}
            activeMessId={selectedMess?.id ?? null}
            activeMessName={selectedMess?.name ?? null}
            canPostTips={isActiveManager}
            onClose={() => {
              setPostComposerOpen(false);
              setEditingFeedPost(null);
            }}
            onSaved={() => {}}
          />

          {selectedMess && isActiveManager && (
            <ToLetFeedComposerModal
              open={toLetComposerOpen}
              editingPost={editingToLet}
              messId={selectedMess.id}
              messName={selectedMess.name}
              messArea={selectedMess.area || ''}
              ownerUid={user.uid}
              onClose={() => {
                setToLetComposerOpen(false);
                setEditingToLet(null);
              }}
              onSaved={() => {}}
            />
          )}

          <SeatAlertModal
            open={alertModalOpen}
            uid={user.uid}
            initialArea={savedArea || filter.area}
            alerts={seatAlerts}
            onClose={() => setAlertModalOpen(false)}
            onChanged={() => {
              fetchMySeatAlerts(user.uid).then(setSeatAlerts).catch(() => {});
            }}
          />

          <FeedEnquiryModal
            post={enquiryPost}
            uid={user.uid}
            userName={myDisplayName}
            onClose={() => setEnquiryPost(null)}
            onSent={(postId) => {
              setMyEnquiredPostIds((prev) => new Set([...prev, postId]));
            }}
          />

          <FeedReportModal
            target={reportTarget}
            uid={user.uid}
            userName={myDisplayName}
            onClose={() => setReportTarget(null)}
          />
        </>
      )}
    </div>
  );
};
