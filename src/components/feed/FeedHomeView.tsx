import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  ImagePlus,
  MapPin,
  Megaphone,
  MessageCircle,
  Plus,
  QrCode,
  RefreshCw,
  Scale,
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
import { getSafeUiErrorMessage } from '../../lib/authErrors';
import { trackPostEvent } from '../../lib/feedAnalyticsService';
import {
  ModerationAppealModal,
  type ModerationAppealTarget,
} from '../ModerationAppealModal';
import type { ModerationAppeal } from '../../lib/moderationEngine';
import { fetchMyModerationAppeals } from '../../lib/moderationService';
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
  formatEnquiryStatusLabel,
  formatPreferredLabel,
  formatToLetTypeLabel,
  TOLET_AREAS,
  TOLET_PREFERRED_OPTIONS,
  type ToLetEnquiry,
  type ToLetPost,
  type ToLetPreferredType,
} from '../../lib/toLetEngine';
import {
  deleteToLetPost,
  pauseExpiredToLetPosts,
  renewToLetPost,
  setToLetPostStatus,
  submitLookingPostEnquiry,
  subscribeAllUserEnquiries,
  subscribeMessToLetPosts,
  subscribePublishedToLetPosts,
} from '../../lib/toLetService';
import { ToLetEnquiryChatModal } from '../ToLetEnquiryChatModal';
import { MessPerformanceCard } from '../MessPerformanceCard';
import { PublicProfilePerformanceModal } from '../PublicProfilePerformanceModal';
import { FeedCommentsSection } from './FeedCommentsSection';
import {
  FeedEnquiryModal,
  FeedPostComposerModal,
  FeedReportModal,
  ToLetFeedComposerModal,
  type FeedReportTarget,
} from './FeedComposerModals';
import {
  BellOff,
  Pause,
  Play,
} from 'lucide-react';
import {
  getFriendlyMatchError,
  getMatchedPostsForPref,
  type SeatMatchPref,
} from '../../lib/seatMatchingEngine';
import {
  setSeatMatchOptOut,
  setSeatMatchPaused,
  subscribeMySeatMatchPref,
  syncSeekerMatchesAndAlerts,
} from '../../lib/seatMatchingService';
import { SeatMatchPrefModal } from './SeatMatchPrefModal';
import { FeedPostCard } from './FeedPostCard';
import { CrossPromoCard } from '../CrossPromoCard';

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
  const [toLetError, setToLetError] = useState<string | null>(null);
  const [postsError, setPostsError] = useState<string | null>(null);
  const loadError = toLetError || postsError;

  const [savedKeys, setSavedKeys] = useState<Set<string>>(new Set());
  const [interestCounts, setInterestCounts] = useState<Record<string, number>>({});
  const [myInterestKeys, setMyInterestKeys] = useState<Set<string>>(new Set());
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [myEnquiredPostIds, setMyEnquiredPostIds] = useState<Set<string>>(new Set());
  const [seatAlerts, setSeatAlerts] = useState<SeatAlertPref[]>([]);
  const [matchPref, setMatchPref] = useState<SeatMatchPref | null>(null);
  const [matchToggleBusy, setMatchToggleBusy] = useState(false);
  const [profileModalTarget, setProfileModalTarget] = useState<{
    userId: string;
    userName: string;
    subtitle?: string | null;
  } | null>(null);
  const lastMatchSyncSigRef = React.useRef<string>('');

  // Filter & Sort state
  const [filter, setFilter] = useState<FeedFilterState>(() => ({
    ...DEFAULT_FEED_FILTER,
    selectedArea: savedArea,
  }));
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [areaQuickOpen, setAreaQuickOpen] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [minRentInput, setMinRentInput] = useState('');
  const [maxRentInput, setMaxRentInput] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(8);
  const [refreshing, setRefreshing] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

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
  const [lookingOutreachPost, setLookingOutreachPost] = useState<FeedPost | null>(null);
  const [lookingOutreachMsg, setLookingOutreachMsg] = useState('');
  const [lookingOutreachBusy, setLookingOutreachBusy] = useState(false);
  const [myEnquiries, setMyEnquiries] = useState<ToLetEnquiry[]>([]);
  const [showEnquiryInbox, setShowEnquiryInbox] = useState(false);
  const [activeChatEnquiry, setActiveChatEnquiry] = useState<ToLetEnquiry | null>(null);
  const [reportTarget, setReportTarget] = useState<FeedReportTarget | null>(null);
  const [myAppeals, setMyAppeals] = useState<ModerationAppeal[]>([]);
  const [appealTarget, setAppealTarget] = useState<ModerationAppealTarget | null>(null);
  const isFeedBanned = profile?.feedBanned === true;

  // Subscriptions
  useEffect(() => {
    setToLetLoading(true);
    const unsub = subscribePublishedToLetPosts(
      (list) => {
        setPublicToLets(list);
        setToLetError(null);
        setToLetLoading(false);
      },
      () => {
        setToLetLoading(false);
        setToLetError(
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
    if (!user?.uid) {
      setFeedPosts([]);
      setPostsError(null);
      setPostsLoading(false);
      return;
    }
    setPostsLoading(true);
    const unsub = subscribeFeedPosts(
      (list) => {
        setFeedPosts(list);
        setPostsError(null);
        setPostsLoading(false);
      },
      () => {
        setPostsLoading(false);
        setPostsError(
          bi('ফিড পোস্ট লোড করা যায়নি।', 'Could not load feed posts.')
        );
      }
    );
    return () => unsub();
  }, [user?.uid, bi]);

  useEffect(() => {
    fetchCommentCountsByKey().then(setCommentCounts).catch(() => {});
  }, []);

  useEffect(() => {
    if (!user?.uid) {
      setMyAppeals([]);
      return;
    }
    void fetchMyModerationAppeals(user.uid).then(setMyAppeals);
  }, [user?.uid]);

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
      setMyEnquiries([]);
      setSeatAlerts([]);
      setMatchPref(null);
      return;
    }
    const u1 = subscribeMySavedPosts(user.uid, setSavedKeys);
    const u2 = subscribeAllUserEnquiries(user.uid, true, (list) => {
      setMyEnquiries(list);
      setMyEnquiredPostIds(new Set(list.filter((e) => e.targetType !== 'looking').map((e) => e.postId)));
    });
    const u3 = subscribeMySeatMatchPref(user.uid, setMatchPref);
    fetchMySeatAlerts(user.uid).then(setSeatAlerts).catch(() => {});
    return () => {
      u1();
      u2();
      u3();
    };
  }, [user?.uid]);

  const totalUnreadEnquiries = useMemo(() => {
    if (!user?.uid) return 0;
    return myEnquiries.reduce((sum, e) => {
      const unread = e.managerUid === user.uid ? e.unreadByManager : e.unreadBySeeker;
      return sum + (unread > 0 ? unread : 0);
    }, 0);
  }, [myEnquiries, user?.uid]);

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

  // Genuine matched posts for seeker's private preference (never fake, excludes expired/filled)
  const matchedResults = useMemo(() => {
    if (!user?.uid || !matchPref || !matchPref.active || matchPref.optedOut) return [];
    return getMatchedPostsForPref(publicToLets, matchPref, { viewerUid: user.uid });
  }, [user?.uid, matchPref, publicToLets]);

  // Sync anonymous manager match counts + capped/quiet-hour in-app alerts
  useEffect(() => {
    if (!user?.uid || toLetLoading) return;
    if (!matchPref && publicToLets.length === 0) return;
    const prefSig = matchPref
      ? `${matchPref.updatedAtMs}:${matchPref.active ? 1 : 0}:${matchPref.optedOut ? 1 : 0}:${matchPref.areas.join(',')}:${matchPref.budgetMax ?? ''}:${matchPref.type}:${matchPref.preferredMemberType}:${matchPref.moveInDate ?? ''}:${matchPref.facilities.join(',')}`
      : 'none';
    const postSig = matchedResults.map((m) => m.alertKey).join('|');
    const sig = `${user.uid}::${prefSig}::${postSig}`;
    if (lastMatchSyncSigRef.current === sig) return;
    lastMatchSyncSigRef.current = sig;

    const timer = window.setTimeout(() => {
      void syncSeekerMatchesAndAlerts({
        uid: user.uid,
        pref: matchPref,
        posts: publicToLets,
        lang: lang === 'en' ? 'en' : 'bn',
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [user?.uid, matchPref, matchedResults, publicToLets, toLetLoading, lang]);

  const handleQuickPauseMatch = async () => {
    if (!user?.uid || !matchPref || matchToggleBusy) return;
    setMatchToggleBusy(true);
    try {
      const nextPaused = matchPref.active && !matchPref.optedOut;
      await setSeatMatchPaused(user.uid, nextPaused);
      showToast(
        nextPaused
          ? bi('ম্যাচিং অ্যালার্ট পজ করা হয়েছে', 'Matching alerts paused')
          : bi('ম্যাচিং অ্যালার্ট চালু করা হয়েছে', 'Matching alerts resumed')
      );
    } catch (err) {
      showToast(getFriendlyMatchError(err, lang), 'error');
    } finally {
      setMatchToggleBusy(false);
    }
  };

  const handleQuickOptOutMatch = async () => {
    if (!user?.uid || !matchPref || matchToggleBusy) return;
    setMatchToggleBusy(true);
    try {
      const nextOptOut = !matchPref.optedOut;
      await setSeatMatchOptOut(user.uid, nextOptOut);
      showToast(
        nextOptOut
          ? bi('অ্যালার্ট থেকে অপ্ট-আউট করা হয়েছে', 'Opted out of alerts')
          : bi('অ্যালার্ট পুনরায় চালু হয়েছে', 'Alerts re-enabled')
      );
    } catch (err) {
      showToast(getFriendlyMatchError(err, lang), 'error');
    } finally {
      setMatchToggleBusy(false);
    }
  };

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
      if (!currentlySaved && item.kind === 'tolet') {
        void trackPostEvent({
          messId: item.tolet.messId,
          postId: item.id,
          event: 'saves',
          actorUid: user.uid,
        });
      }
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
      if (!currentlyInterested && item.kind === 'tolet') {
        void trackPostEvent({
          messId: item.tolet.messId,
          postId: item.id,
          event: 'interests',
          actorUid: user.uid,
        });
      }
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

    if (item.kind === 'tolet' && user?.uid) {
      void trackPostEvent({
        messId: item.tolet.messId,
        postId: item.id,
        event: 'shares',
        actorUid: user.uid,
      });
    }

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
    if (item.kind === 'tolet' && user?.uid) {
      void trackPostEvent({
        messId: item.tolet.messId,
        postId: item.id,
        event: 'views',
        actorUid: user.uid,
      });
    }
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

  useEffect(() => {
    if (!detailItem && !showEnquiryInbox && !lookingOutreachPost) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (lookingOutreachPost) {
        setLookingOutreachPost(null);
      } else if (showEnquiryInbox) {
        setShowEnquiryInbox(false);
      } else if (detailItem) {
        closeItemDetail();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const openLookingComposer = () => {
    if (!user) {
      navigate('/login');
      return;
    }
    if (isFeedBanned) {
      showToast(bi('ফিডে পোস্ট করার অনুমতি সাময়িকভাবে বন্ধ আছে।', 'Feed posting is restricted.'), 'error');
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
    if (isFeedBanned) {
      showToast(bi('ফিডে পোস্ট করার অনুমতি সাময়িকভাবে বন্ধ আছে।', 'Feed posting is restricted.'), 'error');
      return;
    }
    setEditingFeedPost(null);
    setPostComposerInitialType('tips');
    setPostComposerOpen(true);
  };

  const openToLetComposer = (postToEdit: ToLetPost | null = null) => {
    if (!user || !selectedMess || !isActiveManager) return;
    if (isFeedBanned) {
      showToast(bi('ফিডে পোস্ট করার অনুমতি সাময়িকভাবে বন্ধ আছে।', 'Feed posting is restricted.'), 'error');
      return;
    }
    setEditingToLet(postToEdit);
    setToLetComposerOpen(true);
  };

  const handleSubmitLookingOutreach = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedMess || !isActiveManager || !lookingOutreachPost) return;
    const msg = lookingOutreachMsg.trim();
    if (!msg) return;
    setLookingOutreachBusy(true);
    try {
      const id = await submitLookingPostEnquiry({
        postId: lookingOutreachPost.id,
        postTitle: lookingOutreachPost.title,
        postArea: lookingOutreachPost.area,
        seekerUid: lookingOutreachPost.authorUid,
        seekerName: lookingOutreachPost.authorName,
        messId: selectedMess.id,
        messName: selectedMess.name,
        managerUid: user.uid,
        managerName: myDisplayName,
        message: msg,
      });
      setLookingOutreachPost(null);
      setLookingOutreachMsg('');
      const match = myEnquiries.find((x) => x.id === id);
      if (match) setActiveChatEnquiry(match);
      showToast(bi('১:১ চ্যাট চালু হয়েছে!', '1:1 chat opened!'));
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('যোগাযোগ করা যায়নি। আবার চেষ্টা করুন।', 'Could not start chat. Please try again.'),
          lang
        ),
        'error'
      );
    } finally {
      setLookingOutreachBusy(false);
    }
  };

  useEffect(() => {
    setVisibleLimit(8);
  }, [filter, savedOnly]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || loading || visibleLimit >= filteredItems.length) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleLimit((prev) => prev + 8);
        }
      },
      { rootMargin: '220px' }
    );
    obs.observe(node);
    return () => obs.disconnect();
  }, [loading, visibleLimit, filteredItems.length]);

  const handleManualRefresh = () => {
    if (refreshing) return;
    setRefreshing(true);
    setVisibleLimit(8);
    window.setTimeout(() => {
      setRefreshing(false);
      showToast(bi('ফিড আপডেট হয়েছে', 'Feed refreshed'));
    }, 550);
  };

  const commentUser = user
    ? {
        uid: user.uid,
        name: myDisplayName,
        role: commentAuthorRole,
        messName: isActiveManager ? selectedMess?.name ?? null : null,
      }
    : null;

  const visibleFeedItems = useMemo(
    () => filteredItems.slice(0, visibleLimit),
    [filteredItems, visibleLimit]
  );

  const renderCard = (item: UnifiedFeedItem, compact = false) => (
    <FeedPostCard
      key={`${compact ? 'sec_' : ''}${item.key}`}
      item={item}
      currentUid={user?.uid}
      commentUser={commentUser}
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
      onCommentCountChange={(key, cnt) =>
        setCommentCounts((prev) => (prev[key] === cnt ? prev : { ...prev, [key]: cnt }))
      }
      onReportComment={(it, comment) => {
        if (!user) {
          navigate('/login');
          return;
        }
        setReportTarget({
          targetType: 'comment',
          targetId: comment.id,
          postId: it.id,
          messId:
            it.kind === 'tolet'
              ? it.tolet.messId
              : it.post.authorMessId || 'feed',
          messName:
            it.kind === 'tolet'
              ? it.tolet.messName
              : it.post.authorMessName || bi('ফিড', 'Feed'),
          postArea: it.area,
        });
      }}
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
                messName: it.post.authorMessName || bi('ফিড', 'Feed'),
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
              if (isFeedBanned) {
                showToast(bi('ফিডে এনকোয়ারি পাঠানো সাময়িকভাবে বন্ধ আছে।', 'Enquiries are restricted.'), 'error');
                return;
              }
              setEnquiryPost(post);
            }
          : undefined
      }
      onEnquireLooking={
        item.kind === 'post' && item.post.type === 'looking' && isActiveManager
          ? (post) => {
              if (isFeedBanned) {
                showToast(bi('ফিডে যোগাযোগ সাময়িকভাবে বন্ধ আছে।', 'Feed outreach is restricted.'), 'error');
                return;
              }
              setLookingOutreachMsg(
                bi(
                  `আসসালামু আলাইকুম, আমাদের ${selectedMess?.name ?? 'মেস'}-এ সিট খালি আছে। আপনি আগ্রহী হলে কথা বলতে পারি।`,
                  `Hello, we have a vacant seat at ${selectedMess?.name ?? 'our mess'}. Let us know if interested.`
                )
              );
              setLookingOutreachPost(post);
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
      onOpenProfile={(target) => setProfileModalTarget(target)}
    />
  );

  const userInitial = (myDisplayName || 'U').trim().slice(0, 1).toUpperCase();
  const myFirstName = myDisplayName.trim().split(/\s+/)[0] || myDisplayName;

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_350px] lg:gap-6 lg:items-start space-y-4 lg:space-y-0">
      {/* Center Facebook-style Feed Column */}
      <div className="space-y-4 min-w-0 w-full">
        {/* 1. Facebook-style Composer Card */}
        <section className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft p-4 space-y-3">
          <div className="flex items-center gap-2.5">
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={myDisplayName}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-full object-cover border border-[#E3E9E4] dark:border-[#2A3830] shrink-0"
              />
            ) : (
              <span className="w-11 h-11 rounded-full bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white font-bold text-[15px] flex items-center justify-center shrink-0">
                {userInitial}
              </span>
            )}
            <button
              type="button"
              onClick={() => (isActiveManager ? openToLetComposer(null) : openLookingComposer())}
              className="flex-1 min-h-[44px] rounded-full bg-[#F2F5F3] dark:bg-[#1E2A23] hover:bg-[#EAF4EE] dark:hover:bg-[#0B3D2A] border border-transparent hover:border-[#0B5D3B]/20 px-4 text-left text-[15px] text-[#5B6B62] dark:text-[#A7B8AE] transition-colors cursor-pointer truncate"
            >
              {bi(`কী ভাবছো, ${myFirstName}?`, `What's on your mind, ${myFirstName}?`)}
            </button>
            <button
              type="button"
              onClick={handleManualRefresh}
              aria-label={bi('রিফ্রেশ করুন', 'Refresh feed')}
              className="w-11 h-11 rounded-full bg-[#F2F5F3] dark:bg-[#1E2A23] hover:bg-[#EAF4EE] dark:hover:bg-[#0B3D2A] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="pt-2 border-t border-[#E3E9E4] dark:border-[#2A3830] grid grid-cols-3 gap-1">
            {isActiveManager ? (
              <>
                <button
                  type="button"
                  onClick={() => openToLetComposer(null)}
                  className="min-h-[44px] px-2 rounded-xl hover:bg-[#EAF4EE] dark:hover:bg-[#0B3D2A] text-xs sm:text-[13px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4 shrink-0" />
                  <span className="truncate">{bi('সিট খালি', 'Seat post')}</span>
                </button>
                <button
                  type="button"
                  onClick={openLookingComposer}
                  className="min-h-[44px] px-2 rounded-xl hover:bg-[#FFF7ED] dark:hover:bg-orange-500/15 text-xs sm:text-[13px] font-bold text-[#C2410C] dark:text-[#FDBA74] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                >
                  <UserSearch className="w-4 h-4 shrink-0" />
                  <span className="truncate">{bi('সিট খুঁজছি', 'Looking')}</span>
                </button>
                <button
                  type="button"
                  onClick={openTipsComposer}
                  className="min-h-[44px] px-2 rounded-xl hover:bg-[#F2F5F3] dark:hover:bg-[#1E2A23] text-xs sm:text-[13px] font-bold text-[#14201A] dark:text-[#EDF3EF] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                >
                  <Megaphone className="w-4 h-4 text-[#F97316] shrink-0" />
                  <span className="truncate">{bi('টিপস', 'Tips')}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={openLookingComposer}
                  className="min-h-[44px] px-2 rounded-xl bg-[#FFF7ED] dark:bg-orange-500/15 hover:bg-[#FFEDD5] text-xs sm:text-[13px] font-bold text-[#C2410C] dark:text-[#FDBA74] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                >
                  <UserSearch className="w-4 h-4 shrink-0" />
                  <span className="truncate">{bi('সিট খুঁজছি', 'Looking')}</span>
                </button>
                <button
                  type="button"
                  onClick={openTipsComposer}
                  className="min-h-[44px] px-2 rounded-xl hover:bg-[#F2F5F3] dark:hover:bg-[#1E2A23] text-xs sm:text-[13px] font-bold text-[#14201A] dark:text-[#EDF3EF] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                >
                  <Megaphone className="w-4 h-4 text-[#F97316] shrink-0" />
                  <span className="truncate">{bi('টিপস', 'Tips')}</span>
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
                  className="min-h-[44px] px-2 rounded-xl hover:bg-[#EAF4EE] dark:hover:bg-[#0B3D2A] text-xs sm:text-[13px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
                >
                  <Bell className="w-4 h-4 shrink-0" />
                  <span className="truncate">{bi('অ্যালার্ট', 'Alerts')}</span>
                </button>
              </>
            )}
          </div>
        </section>

        {/* 2. Sticky Scrollable Filter Chips Bar */}
        <div className="sticky top-[calc(var(--env-bar-height)+56px)] sm:top-[calc(var(--env-bar-height)+64px)] z-30 -mx-3.5 px-3.5 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 py-2 bg-[#F7F8F5]/95 dark:bg-[#0E1512]/95 backdrop-blur-md border-b border-[#E3E9E4]/70 dark:border-[#2A3830]/80">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar scroll-fade-x pr-6 lg:pr-0">
            {(
              [
                { id: 'all', bn: 'সব', en: 'All' },
                { id: 'seat', bn: 'সিট খালি', en: 'Seats' },
                { id: 'looking', bn: 'সিট খুঁজছি', en: 'Looking' },
                { id: 'tips', bn: 'টিপস', en: 'Tips' },
                { id: 'room', bn: 'রুম খালি', en: 'Rooms' },
              ] as { id: FeedFilterChip; bn: string; en: string }[]
            ).map((chip) => {
              const active = filter.chip === chip.id && !savedOnly;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => {
                    setSavedOnly(false);
                    setFilter((prev) => ({ ...prev, chip: chip.id }));
                  }}
                  className={`min-h-[44px] px-4 rounded-xl text-xs sm:text-[13px] font-bold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0B5D3B] text-white border-[#0B5D3B] shadow-sm'
                      : 'bg-white dark:bg-[#17211C] text-[#14201A] dark:text-[#EDF3EF] border-[#E3E9E4] dark:border-[#2A3830] hover:bg-[#EAF4EE] dark:hover:bg-[#0B3D2A]'
                  }`}
                >
                  {lang === 'en' ? chip.en : chip.bn}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setAreaQuickOpen((prev) => !prev)}
              className={`min-h-[44px] px-3.5 rounded-xl text-xs sm:text-[13px] font-bold border inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                areaQuickOpen || filter.area !== 'all'
                  ? 'bg-[#FFF7ED] dark:bg-orange-500/15 text-[#C2410C] dark:text-[#FDBA74] border-[#F97316]/35'
                  : 'bg-white dark:bg-[#17211C] text-[#14201A] dark:text-[#EDF3EF] border-[#E3E9E4] dark:border-[#2A3830] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2A23]'
              }`}
            >
              <MapPin className="w-3.5 h-3.5 shrink-0" />
              <span className="max-w-[120px] truncate">
                {filter.area !== 'all' ? filter.area : bi('এলাকা', 'Area')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSavedOnly((prev) => !prev)}
              className={`min-h-[44px] px-3.5 rounded-xl text-xs sm:text-[13px] font-bold border inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                savedOnly
                  ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                  : 'bg-white dark:bg-[#17211C] text-[#5B6B62] dark:text-[#A7B8AE] border-[#E3E9E4] dark:border-[#2A3830] hover:bg-[#F2F5F3] dark:hover:bg-[#1E2A23]'
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 shrink-0 ${savedOnly ? 'fill-current' : ''}`} />
              <span>{bi('সেভড', 'Saved')}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowFiltersPanel((prev) => !prev)}
              className={`lg:hidden min-h-[44px] px-3.5 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                showFiltersPanel
                  ? 'bg-[#14201A] text-white border-[#14201A]'
                  : 'bg-white dark:bg-[#17211C] text-[#14201A] dark:text-[#EDF3EF] border-[#E3E9E4] dark:border-[#2A3830]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>{bi('ফিল্টার', 'Filters')}</span>
            </button>
          </div>
        </div>

        {/* Inline Quick Area Selector when tapping "এলাকা" chip */}
        {areaQuickOpen && (
          <section className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#14201A] dark:text-[#EDF3EF]">
                {bi('এলাকা বাছাই করুন', 'Choose an area')}
              </span>
              <button
                type="button"
                onClick={() => setAreaQuickOpen(false)}
                aria-label={bi('বন্ধ করুন', 'Close')}
                className="w-8 h-8 rounded-full hover:bg-[#F2F5F3] dark:hover:bg-[#1E2A23] text-[#5B6B62] dark:text-[#A7B8AE] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setFilter((prev) => ({ ...prev, area: 'all' }));
                  setAreaQuickOpen(false);
                }}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-bold border whitespace-nowrap cursor-pointer ${
                  filter.area === 'all'
                    ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                    : 'bg-[#F7F8F5] dark:bg-[#1E2A23] text-[#14201A] dark:text-[#EDF3EF] border-[#E3E9E4] dark:border-[#2A3830]'
                }`}
              >
                {bi('সব এলাকা', 'All areas')}
              </button>
              {FEED_POPULAR_AREAS.map((areaName) => {
                const active = filter.area === areaName;
                return (
                  <button
                    key={areaName}
                    type="button"
                    onClick={() => {
                      setFilter((prev) => ({ ...prev, area: areaName }));
                      if (!savedArea) handleSelectPreferredArea(areaName);
                      setAreaQuickOpen(false);
                    }}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-bold border whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                        : 'bg-[#F7F8F5] dark:bg-[#1E2A23] text-[#14201A] dark:text-[#EDF3EF] border-[#E3E9E4] dark:border-[#2A3830] hover:border-[#0B5D3B]/40'
                    }`}
                  >
                    {areaName}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Mobile Search & Expandable Filters */}
        <section className="space-y-2.5 lg:hidden">
          <div className="relative">
            <Search className="w-4 h-4 text-[#5B6B62] dark:text-[#A7B8AE] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={filter.search}
              onChange={(e) =>
                setFilter((prev) => ({ ...prev, search: e.target.value }))
              }
              placeholder={bi('এলাকা, মেস বা পোস্ট খুঁজুন...', 'Search area, mess, or post...')}
              className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-[#14201A] dark:text-[#EDF3EF] placeholder-[#5B6B62] dark:placeholder-[#7D9186] text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/30"
            />
          </div>

          {showFiltersPanel && (
            <div className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#5B6B62] dark:text-[#A7B8AE] mb-1">
                    {bi('এলাকা', 'Area')}
                  </label>
                  <select
                    value={filter.area}
                    onChange={(e) => setFilter((prev) => ({ ...prev, area: e.target.value }))}
                    className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#2A3830] bg-[#F7F8F5] dark:bg-[#1E2A23] px-3 text-xs font-semibold text-[#14201A] dark:text-[#EDF3EF]"
                  >
                    <option value="all">{bi('সব এলাকা', 'All areas')}</option>
                    {Array.from(new Set([...FEED_POPULAR_AREAS, ...TOLET_AREAS])).map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5B6B62] dark:text-[#A7B8AE] mb-1">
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
                    className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#2A3830] bg-[#F7F8F5] dark:bg-[#1E2A23] px-3 text-xs font-semibold text-[#14201A] dark:text-[#EDF3EF]"
                  >
                    {TOLET_PREFERRED_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {lang === 'en' ? opt.en : opt.bn}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5B6B62] dark:text-[#A7B8AE] mb-1">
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
                    className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#2A3830] bg-[#F7F8F5] dark:bg-[#1E2A23] px-3 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5B6B62] dark:text-[#A7B8AE] mb-1">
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
                    className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#2A3830] bg-[#F7F8F5] dark:bg-[#1E2A23] px-3 text-xs tabular-nums"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                {user && (
                  <button
                    type="button"
                    onClick={() => setShowEnquiryInbox(true)}
                    className="min-h-[40px] px-3 rounded-xl bg-[#EAF4EE] dark:bg-[#0B3D2A] text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    <span>{bi('এনকোয়ারি ইনবক্স', 'Enquiry inbox')}</span>
                    {totalUnreadEnquiries > 0 && (
                      <span className="rounded-md bg-[#F97316] px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                        {totalUnreadEnquiries}
                      </span>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="min-h-[40px] px-2 text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline whitespace-nowrap cursor-pointer ml-auto"
                >
                  {bi('সব ফিল্টার রিসেট', 'Reset filters')}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Audience Context Card (compact) */}
        {!messesLoading && audience === 'manager' && selectedMess && (
          <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#0B5D3B]/25 dark:border-[#24372D] shadow-soft p-3.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] dark:bg-[#332215] text-[#F97316] flex items-center justify-center shrink-0">
                <Building2 className="w-4.5 h-4.5" />
              </span>
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-[#C2410C] dark:text-[#FDBA74]">
                  {bi('ম্যানেজার প্যানেল', 'Manager workspace')}
                </div>
                <div className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2] truncate">
                  {selectedMess.name}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Link
                to={`/app/to-let?tab=enquiries`}
                className="min-h-[34px] px-3 rounded-xl bg-[#FFF7ED] dark:bg-[#332215] text-[#C2410C] dark:text-[#FDBA74] border border-[#F97316]/30 text-xs font-bold inline-flex items-center gap-1"
              >
                <span>{bi('এনকোয়ারি', 'Enquiries')}</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
              <Link
                to={`/app`}
                className="min-h-[34px] px-3 rounded-xl bg-[#EAF4EE] dark:bg-[#1C3A2C] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1"
              >
                <span>{bi('মেস হোম', 'Home')}</span>
              </Link>
            </div>
          </section>
        )}

        {!messesLoading && audience === 'member' && selectedMess && (
          <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#0B5D3B]/25 dark:border-[#24372D] shadow-soft p-3.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] dark:bg-[#1C3A2C] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
                <Building2 className="w-4.5 h-4.5" />
              </span>
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                  {bi('আপনার সক্রিয় মেস', 'Your active mess')}
                </div>
                <div className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2] truncate">
                  {selectedMess.name}
                  {selectedMess.area ? ` • ${selectedMess.area}` : ''}
                </div>
              </div>
            </div>
            <Link
              to={`/app`}
              className="min-h-[34px] px-3 rounded-xl bg-[#EAF4EE] dark:bg-[#1C3A2C] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
            >
              <Home className="w-3.5 h-3.5" />
              <span>{bi('হিসাব ও মিল', 'Mess home')}</span>
            </Link>
          </section>
        )}

        {!messesLoading && audience === 'left' && (
          <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft p-3.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <History className="w-5 h-5 text-[#0B5D3B] shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                  {bi('নতুন মেস খুঁজছেন?', 'Looking for a new mess?')}
                </div>
                <div className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                  {bi('পূর্বের মেসের আর্কাইভ ইতিহাস হিসেবে সংরক্ষিত।', 'Past mess archives stay read-only.')}
                </div>
              </div>
            </div>
            <Link
              to="/app/my-history"
              className="min-h-[34px] px-3 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] text-xs font-bold inline-flex items-center gap-1"
            >
              <span>{bi('আমার ইতিহাস', 'My History')}</span>
            </Link>
          </section>
        )}

        {!messesLoading && audience === 'non_member' && (
          <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft p-3.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0">
              <div className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                {bi('মেস শুরু করবেন বা কোড দিয়ে যোগ দেবেন?', 'Start or join a mess?')}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Link
                to="/app/join"
                className="min-h-[34px] px-3 rounded-xl border border-[#0B5D3B] text-[#0B5D3B] text-xs font-bold inline-flex items-center gap-1"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>{bi('যোগ দিন', 'Join')}</span>
              </Link>
              <Link
                to="/app/create-mess"
                className="min-h-[34px] px-3 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{bi('মেস তৈরি', 'Create')}</span>
              </Link>
            </div>
          </section>
        )}

        {loadError && (
          <div
            role="alert"
            className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/20 p-4 text-sm text-[#DC2626] flex items-center gap-2"
          >
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{loadError}</span>
          </div>
        )}

        {/* Author's own hidden/removed feed posts with Appeal button */}
        {user?.uid &&
          (() => {
            const myModPosts = feedPosts.filter(
              (fp) =>
                fp.authorUid === user.uid &&
                (fp.status === 'hidden' || fp.status === 'removed')
            );
            if (myModPosts.length === 0) return null;
            return (
              <section className="rounded-2xl bg-[#FFFBEB] dark:bg-[#2B2110] border border-[#F59E0B]/35 p-4 space-y-2.5">
                <p className="text-xs font-bold text-[#92400E] dark:text-[#FCD34D]">
                  {bi(
                    `মডারেশনকৃত আপনার পোস্ট (${myModPosts.length})`,
                    `Your moderated posts (${myModPosts.length})`
                  )}
                </p>
                <div className="space-y-2">
                  {myModPosts.map((mp) => {
                    const existing = myAppeals.find(
                      (a) =>
                        a.targetType === 'feed_post' && a.targetId === mp.id
                    );
                    return (
                      <div
                        key={mp.id}
                        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                            {mp.title} ·{' '}
                            {mp.status === 'hidden'
                              ? bi('লুকানো', 'Hidden')
                              : bi('সরানো', 'Removed')}
                          </p>
                          {mp.moderatedReason && (
                            <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                              {bi('কারণ:', 'Reason:')} {mp.moderatedReason}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setAppealTarget({
                              targetType: 'feed_post',
                              targetId: mp.id,
                              targetLabel: mp.title,
                              originalReason: mp.moderatedReason || '',
                            })
                          }
                          className="min-h-[38px] px-3 rounded-lg bg-[#0B5D3B] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0"
                        >
                          <Scale className="w-3.5 h-3.5" />
                          <span>
                            {existing?.status === 'pending'
                              ? bi('আপিল পর্যালোচনায়', 'Appeal pending')
                              : bi('আপিল করুন', 'Appeal')}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })()}

        {/* Skeleton Cards (matches redesigned FeedPostCard) */}
        {loading ? (
          <div className="space-y-4">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft overflow-hidden animate-pulse"
              >
                <div className="px-4 pt-4 pb-2.5 flex items-center gap-3">
                  <div className="w-11 h-11 rounded-full bg-[#EAF4EE] dark:bg-[#0B3D2A] shrink-0" />
                  <div className="space-y-2 flex-1">
                    <div className="h-3.5 w-40 rounded-md bg-[#F1F5F2] dark:bg-[#1E2A23]" />
                    <div className="h-2.5 w-28 rounded-md bg-[#F1F5F2] dark:bg-[#1E2A23]" />
                  </div>
                </div>
                <div className="px-4 pb-3 space-y-2">
                  <div className="h-3.5 w-full rounded-md bg-[#F1F5F2] dark:bg-[#1E2A23]" />
                  <div className="h-3.5 w-3/4 rounded-md bg-[#F1F5F2] dark:bg-[#1E2A23]" />
                  <div className="flex gap-2 pt-1">
                    <div className="h-7 w-24 rounded-xl bg-[#EAF4EE] dark:bg-[#0B3D2A]" />
                    <div className="h-7 w-20 rounded-xl bg-[#F1F5F2] dark:bg-[#1E2A23]" />
                    <div className="h-7 w-24 rounded-xl bg-[#F1F5F2] dark:bg-[#1E2A23]" />
                  </div>
                </div>
                <div className="px-4 pb-3">
                  <div className="aspect-[16/10] w-full rounded-2xl bg-[#EAF4EE] dark:bg-[#0B3D2A]/70" />
                </div>
                <div className="px-4 pb-3 pt-1.5 border-t border-[#E3E9E4] dark:border-[#2A3830] grid grid-cols-4 gap-1.5">
                  <div className="h-10 rounded-xl bg-[#F1F5F2] dark:bg-[#1E2A23]" />
                  <div className="h-10 rounded-xl bg-[#F1F5F2] dark:bg-[#1E2A23]" />
                  <div className="h-10 rounded-xl bg-[#F1F5F2] dark:bg-[#1E2A23]" />
                  <div className="h-10 rounded-xl bg-[#F1F5F2] dark:bg-[#1E2A23]" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredItems.length === 0 ? (
          <section className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft p-6 sm:p-7 text-center space-y-3.5">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#EAF4EE] dark:bg-[#0B3D2A] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center">
              <Sparkles className="w-7 h-7" />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h2 className="text-lg sm:text-xl font-bold text-[#14201A] dark:text-[#EDF3EF]">
                {bi('এখনো কোনো ম্যাচিং পোস্ট নেই', 'No matching posts yet')}
              </h2>
              <p className="text-sm text-[#5B6B62] dark:text-[#A7B8AE] leading-relaxed">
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
                className="min-h-[44px] px-5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-sm inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <UserSearch className="w-4 h-4 shrink-0" />
                <span>{bi('সিট খুঁজছি পোস্ট দিন', 'Post looking for seat')}</span>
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
                className="min-h-[44px] px-5 rounded-xl bg-[#EAF4EE] dark:bg-[#0B3D2A] text-[#0B5D3B] dark:text-[#6EE7B7] font-bold text-sm inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Bell className="w-4 h-4 shrink-0" />
                <span>{bi('সিট অ্যালার্ট', 'Set alert')}</span>
              </button>
              {!isDefaultBrowse && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#2A3830] text-sm font-bold text-[#5B6B62] dark:text-[#A7B8AE] whitespace-nowrap cursor-pointer"
                >
                  {bi('সব পোস্ট দেখুন', 'Show all posts')}
                </button>
              )}
            </div>
          </section>
        ) : (
          <div className="space-y-5">
            {/* Curated Section: আপনার জন্য মিলেছে */}
            {isDefaultBrowse && user && matchPref && (
              <section className="space-y-3 rounded-2xl border border-[#0B5D3B]/25 bg-[#EAF4EE]/45 p-3.5 sm:p-4 dark:border-emerald-800/60 dark:bg-emerald-950/25">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Sparkles className="h-4.5 w-4.5 shrink-0 text-[#F97316]" />
                    <h2 className="truncate text-base font-extrabold text-[#14201A] dark:text-white">
                      {bi('আপনার জন্য মিলেছে', 'Matched for you')}
                      {matchPref.active && !matchPref.optedOut && (
                        <span className="ml-1.5 text-xs font-bold tabular-nums text-[#0B5D3B] dark:text-emerald-400">
                          ({matchedResults.length})
                        </span>
                      )}
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!matchPref.optedOut && (
                      <button
                        type="button"
                        disabled={matchToggleBusy}
                        onClick={() => void handleQuickPauseMatch()}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-[#E3E9E4] bg-white px-2.5 text-[11px] font-bold text-[#14201A] dark:border-slate-700 dark:bg-slate-800 dark:text-white cursor-pointer disabled:opacity-50"
                      >
                        {matchPref.active ? (
                          <>
                            <Pause className="h-3 w-3 text-[#F97316]" />
                            <span>{bi('পজ', 'Pause')}</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3 w-3 text-[#0B5D3B]" />
                            <span>{bi('চালু', 'Resume')}</span>
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={matchToggleBusy}
                      onClick={() => void handleQuickOptOutMatch()}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-[#E3E9E4] bg-white px-2.5 text-[11px] font-bold text-[#5B6B62] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer disabled:opacity-50"
                    >
                      <BellOff className="h-3 w-3" />
                      <span>
                        {matchPref.optedOut ? bi('আবার চালু', 'Re-enable') : bi('অপ্ট-আউট', 'Opt out')}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAlertModalOpen(true)}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-[#0B5D3B] px-2.5 text-[11px] font-bold text-white cursor-pointer"
                    >
                      <span>{bi('এডিট', 'Edit')}</span>
                    </button>
                  </div>
                </div>

                {matchPref.optedOut ? (
                  <p className="rounded-xl bg-white/80 px-3 py-2 text-xs text-[#5B6B62] dark:bg-slate-900/70 dark:text-slate-300">
                    {bi('আপনি সিট ম্যাচিং অ্যালার্ট বন্ধ রেখেছেন।', 'Seat matching alerts are opted out.')}
                  </p>
                ) : !matchPref.active ? (
                  <p className="rounded-xl bg-white/80 px-3 py-2 text-xs text-[#5B6B62] dark:bg-slate-900/70 dark:text-slate-300">
                    {bi('ম্যাচিং সাময়িক বন্ধ আছে।', 'Matching is paused.')}
                  </p>
                ) : matchedResults.length === 0 ? (
                  <p className="rounded-xl bg-white/80 px-3 py-2 text-xs text-[#5B6B62] dark:bg-slate-900/70 dark:text-slate-300">
                    {bi('এই মুহূর্তে মিল থাকা খালি সিট নেই।', 'No open seats currently match your preference.')}
                  </p>
                ) : (
                  <div className="space-y-4">
                    {matchedResults.slice(0, 4).map((m) => {
                      const feedItem: UnifiedFeedItem = {
                        kind: 'tolet',
                        key: makeFeedItemKey('tolet', m.post.id),
                        id: m.post.id,
                        area: m.post.area,
                        rentValue: m.post.monthlyRent,
                        availableDate: m.post.availableFrom,
                        createdAtMs:
                          m.post.publishedAtMs || m.post.createdAtMs || m.post.updatedAtMs,
                        preferredMemberType: m.post.preferredMemberType,
                        tolet: m.post,
                      };
                      return (
                        <div key={`match_${m.post.id}`} className="space-y-1.5">
                          <div className="flex flex-wrap gap-1 px-0.5">
                            {m.reasons.map((r) => (
                              <span
                                key={r.key}
                                className="inline-flex items-center rounded-md bg-white px-2 py-0.5 text-[10px] font-bold text-[#0B5D3B] border border-[#0B5D3B]/20 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800"
                              >
                                {lang === 'en' ? r.en : r.bn}
                              </span>
                            ))}
                          </div>
                          {renderCard(feedItem, true)}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* Main Single-Column Facebook Stream with Infinite Scroll */}
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <h2 className="text-base font-extrabold text-[#14201A] dark:text-[#F0F5F2] tabular-nums">
                  {isDefaultBrowse
                    ? bi('নতুন পোস্ট', 'Latest posts')
                    : bi(`ফলাফল (${filteredItems.length})`, `Results (${filteredItems.length})`)}
                </h2>
                <span className="text-xs font-semibold text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums">
                  {bi(`দেখানো হচ্ছে ${visibleFeedItems.length}/${filteredItems.length}`, `${visibleFeedItems.length}/${filteredItems.length}`)}
                </span>
              </div>

              <div className="space-y-4">
                {visibleFeedItems.map((item, idx) => (
                  <React.Fragment key={item.key}>
                    {renderCard(item, false)}
                    {idx === 1 && <CrossPromoCard placement="feed" />}
                  </React.Fragment>
                ))}
                {visibleFeedItems.length < 2 && <CrossPromoCard placement="feed" />}
              </div>

              {/* Infinite scroll sentinel */}
              {visibleLimit < filteredItems.length && (
                <div ref={sentinelRef} className="pt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((prev) => prev + 8)}
                    className="min-h-[44px] px-6 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-sm font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:bg-[#EAF4EE] dark:hover:bg-[#0B3D2A] transition-colors cursor-pointer"
                  >
                    {bi('আরও পোস্ট দেখুন', 'Load more posts')}
                  </button>
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* Desktop Sticky Right Rail: Search, Filters, Popular Areas, Alerts, Inbox */}
      <aside className="hidden lg:flex lg:flex-col gap-3 sticky top-[calc(var(--env-bar-height)+80px)] lg:self-start lg:max-h-[calc(100dvh-var(--env-bar-height)-96px)] lg:overflow-y-auto no-scrollbar pb-2">
        <div className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft p-4 space-y-3.5">
          <div className="relative">
            <Search className="w-4 h-4 text-[#5B6B62] dark:text-[#A7B8AE] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={filter.search}
              onChange={(e) =>
                setFilter((prev) => ({ ...prev, search: e.target.value }))
              }
              placeholder={bi('এলাকা, মেস বা পোস্ট খুঁজুন...', 'Search area, mess, or post...')}
              className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-[#E3E9E4] dark:border-[#2A3830] bg-[#F7F8F5] dark:bg-[#1E2A23] text-sm text-[#14201A] dark:text-[#EDF3EF] placeholder-[#5B6B62] dark:placeholder-[#7D9186] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/30"
            />
          </div>

          <div className="flex items-center justify-between pt-0.5">
            <h2 className="text-sm font-bold text-[#14201A] dark:text-[#EDF3EF] inline-flex items-center gap-1.5">
              <SlidersHorizontal className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>{bi('ফিল্টার ও সাজান', 'Filters & Sort')}</span>
            </h2>
            {!isDefaultBrowse && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="text-xs font-bold text-[#F97316] hover:underline whitespace-nowrap cursor-pointer"
              >
                {bi('রিসেট', 'Reset')}
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#5B6B62] dark:text-[#A7B8AE]">
              {bi('সাজান', 'Sort by')}
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'nearby', bn: 'কাছের', en: 'Nearby' },
                  { id: 'newest', bn: 'নতুন', en: 'Newest' },
                  { id: 'rent_asc', bn: 'ভাড়া কম', en: 'Low' },
                ] as { id: FeedSortOption; bn: string; en: string }[]
              ).map((s) => {
                const active = filter.sortBy === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setFilter((prev) => ({ ...prev, sortBy: s.id }))}
                    className={`min-h-[40px] px-2 rounded-xl text-xs font-bold border whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#EAF4EE] dark:bg-[#0B3D2A] text-[#0B5D3B] dark:text-[#6EE7B7] border-[#0B5D3B]/35'
                        : 'bg-[#F7F8F5] dark:bg-[#1E2A23] text-[#5B6B62] dark:text-[#A7B8AE] border-[#E3E9E4] dark:border-[#2A3830]'
                    }`}
                  >
                    {lang === 'en' ? s.en : s.bn}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#5B6B62] dark:text-[#A7B8AE]">
              {bi('এলাকা', 'Area')}
            </label>
            <select
              value={filter.area}
              onChange={(e) => setFilter((prev) => ({ ...prev, area: e.target.value }))}
              className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#2A3830] bg-[#F7F8F5] dark:bg-[#1E2A23] px-3 text-xs font-semibold text-[#14201A] dark:text-[#EDF3EF]"
            >
              <option value="all">{bi('সব এলাকা', 'All areas')}</option>
              {Array.from(new Set([...FEED_POPULAR_AREAS, ...TOLET_AREAS])).map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-[#5B6B62] dark:text-[#A7B8AE] mb-1">
                {bi('সর্বনিম্ন ভাড়া', 'Min rent')}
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
                className="w-full min-h-[42px] rounded-xl border border-[#E3E9E4] dark:border-[#2A3830] bg-[#F7F8F5] dark:bg-[#1E2A23] px-3 text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B6B62] dark:text-[#A7B8AE] mb-1">
                {bi('সর্বোচ্চ ভাড়া', 'Max rent')}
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
                className="w-full min-h-[42px] rounded-xl border border-[#E3E9E4] dark:border-[#2A3830] bg-[#F7F8F5] dark:bg-[#1E2A23] px-3 text-xs tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5B6B62] dark:text-[#A7B8AE] mb-1">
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
              className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#2A3830] bg-[#F7F8F5] dark:bg-[#1E2A23] px-3 text-xs font-semibold text-[#14201A] dark:text-[#EDF3EF]"
            >
              {TOLET_PREFERRED_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {lang === 'en' ? opt.en : opt.bn}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Popular Areas Quick Chips */}
        <div className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft p-4 space-y-2.5">
          <h3 className="text-xs font-bold text-[#14201A] dark:text-[#EDF3EF]">
            {bi('জনপ্রিয় এলাকা', 'Popular areas')}
          </h3>
          <div className="flex flex-wrap gap-1.5">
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
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold border whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                      : 'bg-[#F7F8F5] dark:bg-[#1E2A23] text-[#14201A] dark:text-[#EDF3EF] border-[#E3E9E4] dark:border-[#2A3830] hover:border-[#0B5D3B]/40'
                  }`}
                >
                  {areaName}
                </button>
              );
            })}
          </div>
        </div>

        {/* Seat Alert & Enquiry Inbox Card */}
        <div className="rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white p-4 space-y-3 shadow-soft">
          <div className="space-y-1">
            <h3 className="text-sm font-bold">
              {bi('সিট অ্যালার্ট ও ম্যাচিং', 'Seat Alerts & Matching')}
            </h3>
            <p className="text-xs text-white/85 leading-relaxed">
              {bi(
                'পছন্দের এলাকা ও বাজেট সেট করুন — নতুন খালি সিট এলেই জানতে পারবেন।',
                'Save your preferred area and budget to catch matching seats fast.'
              )}
            </p>
          </div>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                if (!user) {
                  navigate('/login');
                  return;
                }
                setAlertModalOpen(true);
              }}
              className="w-full min-h-[44px] rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <Bell className="w-4 h-4 shrink-0" />
              <span>
                {bi('অ্যালার্ট সেট করুন', 'Manage alerts')}
                {matchedResults.length > 0 ? ` (${matchedResults.length})` : ''}
              </span>
            </button>
            {user && (
              <button
                type="button"
                onClick={() => setShowEnquiryInbox(true)}
                className="w-full min-h-[44px] rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>{bi('এনকোয়ারি ইনবক্স', 'Enquiry inbox')}</span>
                {totalUnreadEnquiries > 0 && (
                  <span className="rounded-md bg-[#F97316] px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                    {totalUnreadEnquiries}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* 5. Post Detail Modal + Threaded Comments */}
      {detailItem && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/55 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={closeItemDetail}
        >
          <div
            className="w-full sm:max-w-[680px] max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky modal top */}
            <div className="sticky top-0 z-10 bg-white/95 dark:bg-[#17211C]/95 backdrop-blur-sm border-b border-[#E3E9E4] dark:border-[#2A3830] px-5 py-3 flex items-center justify-between gap-3">
              <span className="text-sm font-bold text-[#14201A] dark:text-[#EDF3EF] truncate">
                {detailItem.kind === 'tolet'
                  ? detailItem.tolet.messName
                  : detailItem.post.title}
              </span>
              <button
                type="button"
                onClick={closeItemDetail}
                aria-label={bi('বন্ধ করুন', 'Close')}
                className="w-11 h-11 -mr-2 rounded-full bg-[#F7F8F5] dark:bg-[#1E2A23] text-[#5B6B62] dark:text-[#A7B8AE] flex items-center justify-center shrink-0 cursor-pointer"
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

                    <MessPerformanceCard
                      messId={detailItem.tolet.messId}
                      messName={detailItem.tolet.messName}
                    />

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
                    {detailItem.post.authorUid ? (
                      <button
                        type="button"
                        onClick={() =>
                          setProfileModalTarget({
                            userId: detailItem.post.authorUid,
                            userName: detailItem.post.authorName,
                            subtitle: detailItem.post.area || null,
                          })
                        }
                        className="text-xs font-bold text-[#0B5D3B] hover:underline cursor-pointer"
                      >
                        • {detailItem.post.authorName}
                      </button>
                    ) : (
                      <span className="text-xs font-semibold text-[#5B6B62]">
                        • {detailItem.post.authorName}
                      </span>
                    )}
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
                    setCommentCounts((prev) =>
                      prev[detailItem.key] === cnt
                        ? prev
                        : { ...prev, [detailItem.key]: cnt }
                    )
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
                          : detailItem.post.authorMessName || bi('ফিড', 'Feed'),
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
            onSaved={(_postId, savedType) => {
              setFilter((prev) => ({
                ...prev,
                chip: prev.chip === 'all' || prev.chip === savedType ? prev.chip : 'all',
              }));
              setSavedOnly(false);
            }}
          />

          {selectedMess && isActiveManager && (
            <ToLetFeedComposerModal
              open={toLetComposerOpen}
              editingPost={editingToLet}
              existingPosts={ownMessToLets}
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

          <SeatMatchPrefModal
            open={alertModalOpen}
            uid={user.uid}
            lang={lang}
            initialArea={savedArea || filter.area}
            pref={matchPref}
            legacyAlerts={seatAlerts}
            onClose={() => setAlertModalOpen(false)}
            onLegacyChanged={() => {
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

          {/* Manager outreach modal for looking-for-seat post */}
          {lookingOutreachPost && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/50 p-0 sm:p-4"
              onClick={() => setLookingOutreachPost(null)}
            >
              <form
                onSubmit={(e) => void handleSubmitLookingOutreach(e)}
                onClick={(e) => e.stopPropagation()}
                className="w-full sm:max-w-[440px] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E3E9E4] p-5 space-y-3 shadow-xl"
              >
                <h3 className="text-base font-bold text-[#14201A]">
                  {bi('প্রার্থীর সাথে ১:১ যোগাযোগ', 'Contact seeker privately')}
                </h3>
                <p className="text-xs text-[#5B6B62]">
                  {lookingOutreachPost.authorName} • {lookingOutreachPost.area}
                </p>
                <textarea
                  rows={3}
                  value={lookingOutreachMsg}
                  maxLength={500}
                  onChange={(e) => setLookingOutreachMsg(e.target.value)}
                  className="w-full rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 py-2 text-sm"
                />
                <p className="text-[11px] text-[#5B6B62]">
                  {bi(
                    'নিরাপত্তা নোট: চ্যাটের ভেতরে আপনি "ঠিকানা/নম্বর শেয়ার করুন" না চাপা পর্যন্ত মেসের ঠিকানা ও ফোন গোপন থাকবে।',
                    'Privacy: exact address & phone stay hidden until you explicitly share them inside the thread.'
                  )}
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setLookingOutreachPost(null)}
                    className="min-h-[42px] px-4 rounded-xl border border-[#E3E9E4] text-xs font-bold text-[#5B6B62]"
                  >
                    {bi('বাতিল', 'Cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={lookingOutreachBusy || !lookingOutreachMsg.trim()}
                    className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold disabled:opacity-50"
                  >
                    {bi('চ্যাট শুরু করুন', 'Start 1:1 chat')}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Enquiry Inbox Drawer */}
          {showEnquiryInbox && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/55 backdrop-blur-[2px] p-0 sm:p-4"
              onClick={() => setShowEnquiryInbox(false)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="flex max-h-[85vh] w-full sm:max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-[#F7F8F5] dark:bg-[#0E1512] border border-[#E3E9E4] dark:border-[#2A3830] shadow-2xl"
              >
                <div className="flex items-center justify-between bg-[#0B5D3B] px-4 py-2.5 text-white">
                  <h2 className="text-base font-bold">
                    {bi('এনকোয়ারি চ্যাট ইনবক্স', 'Enquiry Chat Inbox')}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowEnquiryInbox(false)}
                    aria-label={bi('বন্ধ করুন', 'Close')}
                    className="w-11 h-11 -mr-2 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                  {myEnquiries.length === 0 ? (
                    <p className="py-10 text-center text-sm text-[#5B6B62] dark:text-[#A7B8AE]">
                      {bi('এখনো কোনো ১:১ এনকোয়ারি থ্রেড নেই।', 'No enquiry threads yet.')}
                    </p>
                  ) : (
                    myEnquiries.map((enq) => {
                      const isMgrSide = enq.managerUid === user.uid;
                      const unread = isMgrSide ? enq.unreadByManager : enq.unreadBySeeker;
                      return (
                        <button
                          key={enq.id}
                          type="button"
                          onClick={() => {
                            setShowEnquiryInbox(false);
                            setActiveChatEnquiry(enq);
                          }}
                          className="w-full text-left rounded-2xl border border-[#E3E9E4] dark:border-[#2A3830] bg-white dark:bg-[#17211C] p-3.5 shadow-sm hover:border-[#0B5D3B] transition cursor-pointer"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold text-[#14201A] dark:text-[#EDF3EF]">
                                {isMgrSide ? enq.enquirerName : enq.messName}
                              </p>
                              <p className="text-xs text-[#5B6B62] dark:text-[#A7B8AE]">
                                {enq.postArea} · {formatToLetTypeLabel(enq.postType, lang)}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {unread > 0 && (
                                <span className="rounded-md bg-[#F97316] px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                                  {unread}
                                </span>
                              )}
                              <span className="rounded-md bg-[#EAF4EE] dark:bg-[#0B3D2A] text-[#0B5D3B] dark:text-[#6EE7B7] px-2 py-0.5 text-[10px] font-bold whitespace-nowrap">
                                {formatEnquiryStatusLabel(enq.status, lang)}
                              </span>
                            </div>
                          </div>
                          <p className="mt-1.5 truncate text-xs text-[#5B6B62] dark:text-[#A7B8AE]">
                            {enq.lastMessageText || enq.message}
                          </p>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {activeChatEnquiry && (
            <ToLetEnquiryChatModal
              enquiry={activeChatEnquiry}
              viewerUid={user.uid}
              viewerName={myDisplayName}
              viewerPhotoURL={user.photoURL}
              isManagerViewer={activeChatEnquiry.managerUid === user.uid}
              managerInviteCode={
                activeChatEnquiry.messId === selectedMess?.id
                  ? selectedMess?.inviteCode ?? null
                  : null
              }
              onClose={() => setActiveChatEnquiry(null)}
            />
          )}
        </>
      )}

      {/* Feed Ban Notice Banner */}
      {isFeedBanned && user?.uid && (
        <div className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-6 left-4 right-4 z-40 rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-[#2E1517] p-3 text-xs font-semibold text-red-800 dark:text-red-200 shadow-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {bi(
                `ফিডে আপনার পোস্ট, মন্তব্য ও এনকোয়ারি সাময়িকভাবে বন্ধ আছে${profile?.feedBanReason ? ` (কারণ: ${profile.feedBanReason})` : ''}। আপনার মেসের হিসাব সম্পূর্ণ স্বাভাবিকভাবে চলবে।`,
                `Your feed posting, commenting, and enquiries are restricted${profile?.feedBanReason ? ` (${profile.feedBanReason})` : ''}. Your mess accounts remain unaffected.`
              )}
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              setAppealTarget({
                targetType: 'feed_ban',
                targetId: user.uid,
                targetLabel: myDisplayName,
                originalReason: profile?.feedBanReason || '',
              })
            }
            className="min-h-[38px] px-3 rounded-lg bg-[#DC2626] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0"
          >
            <Scale className="w-3.5 h-3.5" />
            <span>{bi('আপিল করুন', 'Appeal')}</span>
          </button>
        </div>
      )}
      {/* Public Profile Performance Summary Modal (Prompt 53/56: summary badge ONLY on public feed) */}
      {profileModalTarget && (
        <PublicProfilePerformanceModal
          userId={profileModalTarget.userId}
          userName={profileModalTarget.userName}
          subtitle={profileModalTarget.subtitle}
          mode="public"
          onClose={() => setProfileModalTarget(null)}
        />
      )}
      {user?.uid && (
        <ModerationAppealModal
          target={appealTarget}
          userId={user.uid}
          userName={myDisplayName}
          existingAppeal={
            appealTarget
              ? myAppeals.find(
                  (a) =>
                    a.targetType === appealTarget.targetType &&
                    a.targetId === appealTarget.targetId
                ) ?? null
              : null
          }
          onClose={() => setAppealTarget(null)}
          onSubmitted={() => {
            void fetchMyModerationAppeals(user.uid).then(setMyAppeals);
          }}
        />
      )}
    </div>
  );
};
