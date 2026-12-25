import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  BadgeCheck,
  Bell,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Flag,
  Home,
  Inbox,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  QrCode,
  Search,
  Send,
  Share2,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { SeatAlertSheet } from '../components/SeatAlertSheet';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { trackGrowthEvent } from '../lib/growthSeoService';
import { ToLetEnquiryChatModal } from '../components/ToLetEnquiryChatModal';
import { MessPerformanceCard } from '../components/MessPerformanceCard';
import { getSlugForAreaName } from '../lib/areaDiscoveryEngine';
import { formatDisplayDate } from '../lib/dateUtils';
import { trackPostEvent } from '../lib/feedAnalyticsService';
import {
  applySeoMeta,
  buildToLetPostMeta,
  resetDefaultSeoMeta,
} from '../lib/seoMeta';
import {
  DEFAULT_TOLET_FILTER,
  GAZIPUR_AREAS,
  TOLET_AREAS,
  TOLET_DAILY_ENQUIRY_MAX,
  TOLET_FACILITIES,
  TOLET_PREFERRED_OPTIONS,
  filterAndSortToLetPosts,
  formatEnquiryStatusLabel,
  formatFacilityLabel,
  formatPreferredLabel,
  formatToLetTypeLabel,
  isEnquiryContactRevealed,
  type ToLetEnquiry,
  type ToLetFacility,
  type ToLetPost,
  type ToLetSearchFilter,
  type ToLetSortOption,
} from '../lib/toLetEngine';
import {
  fetchMyToLetDailyCount,
  fetchPublishedToLetPostById,
  hasUserEnquiredPost,
  submitToLetEnquiry,
  submitToLetReport,
  subscribeAllUserEnquiries,
  subscribePublishedToLetPosts,
} from '../lib/toLetService';

export const ToLetSearchPage: React.FC = () => {
  const { postId: routePostId } = useParams<{ postId?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const fromSeatQr = searchParams.get('qr') === '1';

  const [posts, setPosts] = useState<ToLetPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [filter, setFilter] = useState<ToLetSearchFilter>(() => {
    const rawMaxRent = Number(searchParams.get('maxRent'));
    return {
      ...DEFAULT_TOLET_FILTER,
      queryText: searchParams.get('q') ?? '',
      maxRent: Number.isFinite(rawMaxRent) && rawMaxRent > 0 ? rawMaxRent : null,
    };
  });
  const [showFilters, setShowFilters] = useState(false);
  const [showAlertSheet, setShowAlertSheet] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const bnRef = useRef(bn);
  bnRef.current = bn;

  const [selectedPost, setSelectedPost] = useState<ToLetPost | null>(null);
  const [detailPhotoIdx, setDetailPhotoIdx] = useState(0);
  const [detailNotFound, setDetailNotFound] = useState(false);

  const [myEnquiries, setMyEnquiries] = useState<ToLetEnquiry[]>([]);
  const [showMyEnquiries, setShowMyEnquiries] = useState(
    searchParams.get('enquiries') === '1'
  );
  const [activeChatEnquiry, setActiveChatEnquiry] = useState<ToLetEnquiry | null>(null);

  // Enquiry form inside detail modal
  const [dailyCount, setDailyCount] = useState(0);
  const [alreadyEnquired, setAlreadyEnquired] = useState(false);
  const [enqMessage, setEnqMessage] = useState('');
  const [enqBusy, setEnqBusy] = useState(false);
  const [enqError, setEnqError] = useState<string | null>(null);
  const [enqSuccess, setEnqSuccess] = useState<string | null>(null);

  // Report modal
  const [reportTarget, setReportTarget] = useState<{
    targetType: 'post' | 'enquiry' | 'mess';
    targetId: string;
    postId: string;
    messId: string;
    messName: string;
    postArea: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);

  // Live public feed (works WITHOUT login)
  useEffect(() => {
    setLoading(true);
    setLoadError(null);
    const unsub = subscribePublishedToLetPosts(
      (list) => {
        setPosts(list);
        setLoading(false);
        setLoadError(null);
      },
      () => {
        setLoading(false);
        setLoadError(
          bnRef.current
            ? 'এই মুহূর্তে খালি সিটের তালিকা লোড করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।'
            : 'Could not load listings right now. Check your connection and try again.'
        );
      }
    );
    return () => unsub();
  }, [reloadNonce]);

  // Dynamic SEO for shareable /find-seat/:postId route (strictly NO phone or exact address)
  useEffect(() => {
    if (!selectedPost) {
      resetDefaultSeoMeta();
      return;
    }
    const origin =
      typeof window !== 'undefined' && window.location.origin
        ? window.location.origin
        : 'https://messfamily.web.app';
    applySeoMeta(buildToLetPostMeta(selectedPost, origin, lang));
    return () => {
      resetDefaultSeoMeta();
    };
  }, [selectedPost, lang]);

  // Load route post if directly opened (/find-seat/:postId)
  useEffect(() => {
    if (!routePostId) {
      setSelectedPost(null);
      setDetailNotFound(false);
      return;
    }
    const found = posts.find((p) => p.id === routePostId);
    if (found) {
      setSelectedPost(found);
      setDetailNotFound(false);
      setDetailPhotoIdx(0);
      return;
    }
    let cancelled = false;
    fetchPublishedToLetPostById(routePostId).then((fetched) => {
      if (cancelled) return;
      if (fetched) {
        setSelectedPost(fetched);
        setDetailNotFound(false);
        setDetailPhotoIdx(0);
      } else if (!loading) {
        setDetailNotFound(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [routePostId, posts, loading]);

  // My enquiries listener when signed in (covers both tolet and looking threads)
  useEffect(() => {
    if (!user?.uid) {
      setMyEnquiries([]);
      setDailyCount(0);
      return;
    }
    const unsub = subscribeAllUserEnquiries(user.uid, true, setMyEnquiries);
    fetchMyToLetDailyCount(user.uid).then(setDailyCount);
    return () => unsub();
  }, [user?.uid]);

  // Track real post view (public anonymous growth event + member session event)
  useEffect(() => {
    if (!selectedPost) return;
    void trackGrowthEvent({
      type: 'seat_view',
      route: `/find-seat/${selectedPost.id}`,
      targetId: selectedPost.id,
    });
    if (!user?.uid) return;
    void trackPostEvent({
      messId: selectedPost.messId,
      postId: selectedPost.id,
      event: 'views',
      actorUid: user.uid,
    });
  }, [selectedPost?.id, selectedPost?.messId, user?.uid]);

  // Sync duplicate check when viewing a post detail
  useEffect(() => {
    setEnqError(null);
    setEnqSuccess(null);
    if (!selectedPost || !user?.uid) {
      setAlreadyEnquired(false);
      return;
    }
    const localMatch = myEnquiries.some((e) => e.postId === selectedPost.id);
    if (localMatch) {
      setAlreadyEnquired(true);
      return;
    }
    hasUserEnquiredPost(user.uid, selectedPost.id).then(setAlreadyEnquired);
  }, [selectedPost, user?.uid, myEnquiries]);

  const filteredPosts = useMemo(
    () => filterAndSortToLetPosts(posts, filter),
    [posts, filter]
  );

  const toggleFacility = (id: ToLetFacility) => {
    setFilter((prev) => ({
      ...prev,
      facilities: prev.facilities.includes(id)
        ? prev.facilities.filter((f) => f !== id)
        : [...prev.facilities, id],
    }));
  };

  const resetFilters = () => setFilter(DEFAULT_TOLET_FILTER);

  const openDetail = (post: ToLetPost) => {
    setSelectedPost(post);
    setDetailPhotoIdx(0);
    setShareCopied(false);
    setEnqMessage('');
    setEnqError(null);
    setEnqSuccess(null);
    navigate(`/find-seat/${post.id}`);
  };

  const closeDetail = () => {
    setSelectedPost(null);
    setDetailNotFound(false);
    setShareCopied(false);
    navigate('/find-seat');
  };

  const handleSharePost = async (post: ToLetPost) => {
    const shareUrl = `${window.location.origin}/find-seat/${post.id}`;
    const title = `${post.messName} — ${post.area} (৳${post.monthlyRent.toLocaleString('en-US')}/${bn ? 'মাস' : 'mo'})`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title, url: shareUrl });
      } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
        setShareCopied(true);
        setTimeout(() => setShareCopied(false), 2500);
      }
      if (user?.uid) {
        void trackPostEvent({
          messId: post.messId,
          postId: post.id,
          event: 'shares',
          actorUid: user.uid,
        });
      }
    } catch {
      // User dismissed share sheet or clipboard unavailable
    }
  };

  const handleOpenAlertSheet = () => {
    if (!user) {
      navigate(`/login?redirect=${encodeURIComponent(routePostId ? `/find-seat/${routePostId}` : '/find-seat')}`);
      return;
    }
    setShowAlertSheet(true);
  };

  const handleSubmitEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPost) return;
    void trackGrowthEvent({
      type: 'enquiry_click',
      route: `/find-seat/${selectedPost.id}`,
      targetId: selectedPost.id,
    });
    if (!user) {
      navigate(`/login?redirect=/find-seat/${selectedPost.id}`);
      return;
    }
    setEnqBusy(true);
    setEnqError(null);
    setEnqSuccess(null);
    try {
      await submitToLetEnquiry({
        post: selectedPost,
        enquirerUid: user.uid,
        enquirerName: profile?.name || user.displayName || 'ব্যবহারকারী',
        message: enqMessage,
      });
      setEnqSuccess(
        bn
          ? 'জিজ্ঞাসা পাঠানো হয়েছে। ম্যানেজার গ্রহণ করলে ১:১ চ্যাট চালু হবে; ঠিকানা/নম্বর শেয়ার করলে তবেই দেখা যাবে।'
          : 'Enquiry sent. 1:1 chat unlocks on acceptance; address/phone stay hidden until manager shares them.'
      );
      setEnqMessage('');
      setAlreadyEnquired(true);
      setDailyCount((c) => c + 1);
    } catch (err) {
      setEnqError(
        err instanceof Error
          ? err.message
          : bn
            ? 'জিজ্ঞাসা পাঠানো যায়নি।'
            : 'Could not send enquiry.'
      );
    } finally {
      setEnqBusy(false);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget) return;
    if (!user) {
      navigate(`/login?redirect=/find-seat/${reportTarget.postId}`);
      return;
    }
    setReportBusy(true);
    setReportFeedback(null);
    try {
      await submitToLetReport({
        ...reportTarget,
        reason: reportReason,
        reporterUid: user.uid,
        reporterName: profile?.name || user.displayName || 'ব্যবহারকারী',
      });
      setReportFeedback(
        bn
          ? 'রিপোর্ট জমা হয়েছে। আমাদের টিম যাচাই করবে।'
          : 'Report submitted. Our team will review it.'
      );
      setReportReason('');
      setTimeout(() => {
        setReportTarget(null);
        setReportFeedback(null);
      }, 1100);
    } catch (err) {
      setReportFeedback(
        err instanceof Error
          ? err.message
          : bn
            ? 'রিপোর্ট জমা দেওয়া যায়নি।'
            : 'Could not submit report.'
      );
    } finally {
      setReportBusy(false);
    }
  };

  const activeFilterCount =
    (filter.area !== 'all' ? 1 : 0) +
    (filter.type !== 'all' ? 1 : 0) +
    (filter.maxRent !== null ? 1 : 0) +
    (filter.preferredMemberType !== 'all' ? 1 : 0) +
    filter.facilities.length;

  const collapseControlsOnMobile =
    !loading && filteredPosts.length === 0 && !showFilters;

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] overflow-x-hidden bg-[#F7F8F5] text-gray-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-[var(--env-bar-height)] z-30 border-b border-emerald-900/10 bg-[#0B5D3B] text-white shadow-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              to={user ? '/app' : '/'}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition hover:bg-white/15"
              aria-label={bn ? 'পিছনে যান' : 'Back'}
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold leading-tight sm:text-lg">
                {bn ? 'সিট খুঁজুন' : 'Find a Seat'}
              </h1>
              <p className="truncate text-[11px] text-emerald-100">
                {bn
                  ? 'ফ্রি মেস সিট ও রুম মার্কেটপ্লেস'
                  : 'Free mess seat & room listings'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleOpenAlertSheet}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/15 px-3 text-xs font-semibold text-white transition hover:bg-white/25 cursor-pointer"
              aria-label={bn ? 'সার্চ অ্যালার্ট' : 'Seat Alerts'}
            >
              <Bell className="h-4 w-4 text-[#F97316]" />
              <span className="hidden sm:inline">{bn ? 'অ্যালার্ট' : 'Alerts'}</span>
            </button>
            {user ? (
              <button
                type="button"
                onClick={() => {
                  setShowMyEnquiries(true);
                  const next = new URLSearchParams(searchParams);
                  next.set('enquiries', '1');
                  setSearchParams(next, { replace: true });
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/15 px-3 text-xs font-semibold text-white transition hover:bg-white/25"
              >
                <Inbox className="h-4 w-4" />
                <span className="hidden sm:inline">
                  {bn ? 'আমার জিজ্ঞাসা' : 'My Enquiries'}
                </span>
                {myEnquiries.length > 0 && (
                  <span className="rounded-full bg-[#F97316] px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {myEnquiries.length}
                  </span>
                )}
              </button>
            ) : (
              <Link
                to={`/login?redirect=${encodeURIComponent(routePostId ? `/find-seat/${routePostId}` : '/find-seat')}`}
                className="inline-flex min-h-[40px] items-center rounded-xl bg-[#F97316] px-3.5 text-xs font-bold text-white shadow-sm transition hover:bg-orange-600"
              >
                {bn ? 'লগইন' : 'Login'}
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-16 pt-4 sm:px-6">
        {/* Search & Quick Filter Bar (collapses to one 'ফিল্টার' button on mobile when zero results) */}
        <section className="rounded-2xl bg-white p-3 shadow-sm dark:bg-slate-900 sm:p-4">
          {collapseControlsOnMobile && (
            <div className="flex items-center justify-between gap-2 sm:hidden">
              <button
                type="button"
                onClick={() => setShowFilters(true)}
                className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-semibold transition cursor-pointer ${
                  activeFilterCount > 0
                    ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                    : 'border-gray-200 bg-[#F7F8F5] text-gray-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
                <span>{bn ? 'ফিল্টার' : 'Filters'}</span>
                {activeFilterCount > 0 && (
                  <span className="rounded-full bg-[#F97316] px-1.5 text-[11px] font-bold text-white tabular-nums">
                    {activeFilterCount}
                  </span>
                )}
              </button>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="min-h-[44px] shrink-0 rounded-xl px-3 text-xs font-bold text-[#F97316] hover:bg-orange-50 dark:hover:bg-orange-950/40 cursor-pointer"
                >
                  {bn ? 'রিসেট' : 'Reset'}
                </button>
              )}
            </div>
          )}

          <div
            className={`${collapseControlsOnMobile ? 'hidden sm:flex' : 'flex'} flex-col gap-2.5 sm:flex-row sm:items-center`}
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={filter.queryText}
                onChange={(e) =>
                  setFilter((prev) => ({ ...prev, queryText: e.target.value }))
                }
                placeholder={
                  bn
                    ? 'এলাকা বা মেসের নাম লিখুন (যেমন: চৌরাস্তা, সালনা)...'
                    : 'Search area or mess name...'
                }
                className="min-h-[44px] w-full rounded-xl border border-gray-200 bg-[#F7F8F5] pl-9 pr-3 text-sm focus:border-[#0B5D3B] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                value={filter.sortBy}
                onChange={(e) =>
                  setFilter((prev) => ({
                    ...prev,
                    sortBy: e.target.value as ToLetSortOption,
                  }))
                }
                className="min-h-[44px] flex-1 rounded-xl border border-gray-200 bg-[#F7F8F5] px-2.5 text-xs font-medium focus:border-[#0B5D3B] focus:outline-none dark:border-slate-700 dark:bg-slate-800 sm:flex-none"
                aria-label={bn ? 'সাজান' : 'Sort'}
              >
                <option value="newest">{bn ? 'নতুন আগে' : 'Newest'}</option>
                <option value="rent_asc">{bn ? 'কম ভাড়া আগে' : 'Lowest rent'}</option>
                <option value="rent_desc">{bn ? 'বেশি ভাড়া আগে' : 'Highest rent'}</option>
                <option value="available_soon">
                  {bn ? 'আগে খালি হবে' : 'Available soon'}
                </option>
              </select>

              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                  showFilters || activeFilterCount > 0
                    ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                    : 'border-gray-200 bg-[#F7F8F5] text-gray-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
                <span>{bn ? 'ফিল্টার' : 'Filters'}</span>
                {activeFilterCount > 0 && (
                  <span className="rounded-full bg-[#F97316] px-1.5 text-[10px] font-bold text-white">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Gazipur Area Quick Chips */}
          <div
            className={`${collapseControlsOnMobile ? 'hidden sm:flex' : 'flex'} mt-3 gap-1.5 overflow-x-auto pb-1`}
          >
            <button
              type="button"
              onClick={() => setFilter((prev) => ({ ...prev, area: 'all' }))}
              className={`min-h-[36px] shrink-0 rounded-xl border px-3 text-xs font-semibold transition ${
                filter.area === 'all'
                  ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                  : 'border-gray-200 bg-[#F7F8F5] text-gray-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              {bn ? 'সব এলাকা' : 'All Areas'}
            </button>
            {GAZIPUR_AREAS.map((area) => (
              <button
                key={area}
                type="button"
                onClick={() =>
                  setFilter((prev) => ({
                    ...prev,
                    area: prev.area === area ? 'all' : area,
                  }))
                }
                className={`min-h-[36px] shrink-0 rounded-xl border px-3 text-xs font-semibold transition ${
                  filter.area === area
                    ? 'border-[#F97316] bg-[#F97316] text-white'
                    : 'border-gray-200 bg-[#F7F8F5] text-gray-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                {area}
              </button>
            ))}
          </div>

          {/* Expandable Full Filters */}
          {showFilters && (
            <div className="mt-3 space-y-3 border-t border-gray-100 pt-3 dark:border-slate-800">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {/* Area dropdown */}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-slate-300">
                    {bn ? 'এলাকা' : 'Area'}
                  </label>
                  <select
                    value={filter.area}
                    onChange={(e) =>
                      setFilter((prev) => ({ ...prev, area: e.target.value }))
                    }
                    className="min-h-[44px] w-full rounded-xl border border-gray-200 bg-[#F7F8F5] px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="all">{bn ? 'সব এলাকা' : 'All Areas'}</option>
                    {TOLET_AREAS.map((area) => (
                      <option key={area} value={area}>
                        {area}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Type */}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-slate-300">
                    {bn ? 'ধরন' : 'Type'}
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['all', 'seat', 'room'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setFilter((prev) => ({ ...prev, type: t }))}
                        className={`min-h-[44px] rounded-xl border text-xs font-semibold transition ${
                          filter.type === t
                            ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                            : 'border-gray-200 bg-[#F7F8F5] text-gray-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {t === 'all'
                          ? bn
                            ? 'সব'
                            : 'All'
                          : formatToLetTypeLabel(t, lang)}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Preferred Member Type */}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-slate-300">
                    {bn ? 'কাদের জন্য' : 'Preferred for'}
                  </label>
                  <select
                    value={filter.preferredMemberType}
                    onChange={(e) =>
                      setFilter((prev) => ({
                        ...prev,
                        preferredMemberType: e.target.value as
                          | 'all'
                          | 'working'
                          | 'student',
                      }))
                    }
                    className="min-h-[44px] w-full rounded-xl border border-gray-200 bg-[#F7F8F5] px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
                  >
                    {TOLET_PREFERRED_OPTIONS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {bn ? p.bn : p.en}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Rent range slider */}
              <div>
                <div className="mb-1 flex items-center justify-between text-xs font-semibold text-gray-600 dark:text-slate-300">
                  <span>{bn ? 'সর্বোচ্চ মাসিক ভাড়া' : 'Max monthly rent'}</span>
                  <span className="text-[#0B5D3B] dark:text-emerald-400">
                    {filter.maxRent !== null
                      ? `৳${filter.maxRent.toLocaleString('en-US')}`
                      : bn
                        ? 'যেকোনো ভাড়া'
                        : 'Any'}
                  </span>
                </div>
                <input
                  type="range"
                  min={1500}
                  max={25000}
                  step={500}
                  value={filter.maxRent ?? 25000}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setFilter((prev) => ({
                      ...prev,
                      maxRent: v >= 25000 ? null : v,
                    }));
                  }}
                  className="h-2 w-full cursor-pointer accent-[#0B5D3B]"
                />
              </div>

              {/* Facilities multi-select */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-gray-600 dark:text-slate-300">
                  {bn ? 'সুবিধাসমূহ' : 'Facilities'}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {TOLET_FACILITIES.map((f) => {
                    const active = filter.facilities.includes(f.id);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => toggleFacility(f.id)}
                        className={`min-h-[38px] rounded-xl border px-3 text-xs font-medium transition ${
                          active
                            ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                            : 'border-gray-200 bg-[#F7F8F5] text-gray-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {bn ? f.bn : f.en}
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeFilterCount > 0 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="min-h-[38px] rounded-xl px-3 text-xs font-semibold text-[#F97316] hover:bg-orange-50 dark:hover:bg-orange-950/40"
                  >
                    {bn ? 'সব ফিল্টার মুছুন' : 'Reset filters'}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {loadError && (
          <div
            role="alert"
            className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300"
          >
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="min-h-[34px] rounded-xl bg-red-700 px-3 text-xs font-bold text-white cursor-pointer"
            >
              {bn ? 'আবার চেষ্টা করুন' : 'Retry'}
            </button>
          </div>
        )}

        {/* Results header */}
        <div className="mt-4 flex items-center justify-between px-1">
          <p className="text-xs font-semibold text-gray-600 dark:text-slate-400">
            {loading
              ? bn
                ? 'লোড হচ্ছে…'
                : 'Loading…'
              : bn
                ? `${filteredPosts.length}টি খালি সিট/রুম পাওয়া গেছে`
                : `${filteredPosts.length} vacant seat/room listing${filteredPosts.length === 1 ? '' : 's'}`}
          </p>
          <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
            {bn ? 'সম্পূর্ণ ফ্রি • কোনো বিজ্ঞাপন নেই' : '100% Free • No ads'}
          </span>
        </div>

        {/* Listings Grid */}
        {loading ? (
          <div className="mt-3 flex items-center justify-center gap-2 rounded-2xl border border-gray-200 bg-white px-6 py-12 text-sm font-semibold text-gray-600 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin text-[#0B5D3B]" />
            <span>{bn ? 'লোড হচ্ছে…' : 'Loading…'}</span>
          </div>
        ) : loadError && filteredPosts.length === 0 ? null : filteredPosts.length === 0 ? (
          <div className="mt-6 rounded-3xl border border-dashed border-gray-300 bg-white px-6 py-12 text-center shadow-sm dark:border-slate-700 dark:bg-slate-900">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-[#0B5D3B] dark:bg-emerald-950/60 dark:text-emerald-400">
              <Home className="h-7 w-7" />
            </div>
            <h2 className="text-base font-bold text-gray-900 dark:text-white">
              {bn
                ? 'এই মুহূর্তে কোনো খালি সিট/রুম পাওয়া যায়নি'
                : 'No vacant seats or rooms found right now'}
            </h2>
            <p className="mx-auto mt-1.5 max-w-sm text-xs text-gray-500 dark:text-slate-400">
              {bn
                ? 'আমাদের এখানে কোনো ভুয়া বা ডেমো পোস্ট দেখানো হয় না। অন্য এলাকা বা ফিল্টার দিয়ে চেষ্টা করুন।'
                : 'We never show fake or demo listings. Try another area or adjust your filters.'}
            </p>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-[#0B5D3B] px-5 text-sm font-semibold text-white hover:bg-[#063D27]"
              >
                {bn ? 'সব পোস্ট দেখুন' : 'Show all listings'}
              </button>
            )}
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredPosts.map((post) => (
              <article
                key={post.id}
                onClick={() => openDetail(post)}
                className="group cursor-pointer overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
              >
                {/* Photo */}
                <div className="relative h-44 w-full overflow-hidden bg-emerald-950/10 dark:bg-slate-800">
                  {post.photos.length > 0 ? (
                    <img
                      src={post.photos[0]}
                      alt={`${post.area} ${post.type}`}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#0B5D3B]/10 to-orange-100/60 text-[#0B5D3B] dark:from-emerald-950 dark:to-slate-900 dark:text-emerald-300">
                      <Home className="h-9 w-9 opacity-60" />
                      <span className="mt-1 text-xs font-medium opacity-70">
                        {bn ? 'ছবি দেওয়া হয়নি' : 'No photo uploaded'}
                      </span>
                    </div>
                  )}

                  {/* Type & Verified badges */}
                  <div className="absolute left-2.5 top-2.5 flex flex-wrap items-center gap-1.5">
                    <span className="rounded-lg bg-[#063D27]/90 px-2 py-1 text-[11px] font-bold text-white backdrop-blur-sm">
                      {formatToLetTypeLabel(post.type, lang)}
                    </span>
                    {post.verified && (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2 py-1 text-[11px] font-bold text-white shadow">
                        <BadgeCheck className="h-3.5 w-3.5" />
                        {bn ? 'যাচাইকৃত' : 'Verified'}
                      </span>
                    )}
                  </div>

                  {/* Seats remaining badge */}
                  <span className="absolute bottom-2.5 right-2.5 rounded-lg bg-[#F97316] px-2 py-0.5 text-[11px] font-bold text-white shadow">
                    {bn
                      ? `${post.seatsRemaining}টি খালি`
                      : `${post.seatsRemaining} left`}
                  </span>
                </div>

                {/* Card Body */}
                <div className="p-3.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-xl font-extrabold text-[#0B5D3B] dark:text-emerald-400">
                      ৳{post.monthlyRent.toLocaleString('en-US')}
                      <span className="ml-0.5 text-xs font-medium text-gray-500 dark:text-slate-400">
                        /{bn ? 'মাস' : 'mo'}
                      </span>
                    </p>
                    {post.advance > 0 && (
                      <span className="text-[11px] text-gray-500 dark:text-slate-400">
                        {bn ? 'অগ্রিম' : 'Adv'} ৳{post.advance.toLocaleString('en-US')}
                      </span>
                    )}
                  </div>

                  <h3 className="mt-1 truncate text-sm font-bold text-gray-900 dark:text-white">
                    {post.messName}
                  </h3>

                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600 dark:text-slate-300">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-[#F97316]" />
                      {post.area}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5 text-gray-400" />
                      {formatDisplayDate(post.availableFrom, lang)}
                    </span>
                  </div>

                  {post.facilities.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1">
                      {post.facilities.slice(0, 3).map((fid) => (
                        <span
                          key={fid}
                          className="rounded-lg bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-[#0B5D3B] dark:bg-emerald-950/60 dark:text-emerald-300"
                        >
                          {formatFacilityLabel(fid, lang)}
                        </span>
                      ))}
                      {post.facilities.length > 3 && (
                        <span className="rounded-lg bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:bg-slate-800 dark:text-slate-300">
                          +{post.facilities.length - 3}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      {/* Post Detail Modal / View */}
      {(selectedPost || detailNotFound) && (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-[#F7F8F5] shadow-2xl dark:bg-slate-950 sm:rounded-3xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="truncate text-sm font-bold text-gray-900 dark:text-white">
                {selectedPost ? selectedPost.messName : bn ? 'পোস্ট পাওয়া যায়নি' : 'Post not found'}
              </h2>
              <div className="flex items-center gap-1">
                {selectedPost && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleSharePost(selectedPost)}
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-xl px-2.5 text-xs font-semibold text-[#0B5D3B] hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {shareCopied ? (
                        <Check className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <Share2 className="h-4 w-4" />
                      )}
                      <span className="hidden sm:inline">
                        {shareCopied
                          ? bn
                            ? 'কপি হয়েছে'
                            : 'Copied'
                          : bn
                            ? 'শেয়ার'
                            : 'Share'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReportTarget({
                          targetType: 'post',
                          targetId: selectedPost.id,
                          postId: selectedPost.id,
                          messId: selectedPost.messId,
                          messName: selectedPost.messName,
                          postArea: selectedPost.area,
                        });
                        setReportReason('');
                        setReportFeedback(null);
                      }}
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-xl px-2.5 text-xs font-semibold text-gray-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                    >
                      <Flag className="h-4 w-4 text-red-500" />
                      <span className="hidden sm:inline">{bn ? 'পোস্ট রিপোর্ট' : 'Report'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReportTarget({
                          targetType: 'mess',
                          targetId: selectedPost.messId,
                          postId: selectedPost.id,
                          messId: selectedPost.messId,
                          messName: selectedPost.messName,
                          postArea: selectedPost.area,
                        });
                        setReportReason('');
                        setReportFeedback(null);
                      }}
                      className="hidden sm:inline-flex min-h-[44px] items-center gap-1 rounded-xl px-2.5 text-xs font-semibold text-gray-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                    >
                      <Flag className="h-4 w-4 text-amber-500" />
                      <span>{bn ? 'মেস রিপোর্ট' : 'Report Mess'}</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={closeDetail}
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-gray-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800"
                  aria-label={bn ? 'বন্ধ করুন' : 'Close'}
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {detailNotFound && !selectedPost ? (
              <div className="p-6 sm:p-8 text-center space-y-4">
                <div className="mx-auto w-14 h-14 rounded-2xl bg-orange-50 text-[#F97316] flex items-center justify-center dark:bg-orange-950/60">
                  <QrCode className="h-7 w-7" />
                </div>
                <div>
                  <p className="text-lg font-extrabold text-gray-900 dark:text-white">
                    {bn ? 'সিটটি আর খালি নেই' : 'This seat is no longer available'}
                  </p>
                  <p className="mt-1 text-xs sm:text-sm text-gray-500 dark:text-slate-400">
                    {bn
                      ? 'এই সিটটি ইতিমধ্যে পূর্ণ, বন্ধ বা মেয়াদোত্তীর্ণ হয়েছে। নিচে কাছাকাছি খালি সিটগুলো দেখুন।'
                      : 'This listing has been filled, paused, or expired. Browse similar vacant seats below.'}
                  </p>
                </div>

                {posts.length > 0 && (
                  <div className="text-left space-y-2 pt-2">
                    <p className="text-xs font-bold text-gray-600 dark:text-slate-300">
                      {bn ? 'অনুরূপ খালি সিট' : 'Similar available seats'}
                    </p>
                    <div className="space-y-2">
                      {posts.slice(0, 3).map((sim) => (
                        <button
                          key={sim.id}
                          type="button"
                          onClick={() => openDetail(sim)}
                          className="w-full rounded-xl border border-gray-200 bg-white p-3 text-left flex items-center justify-between gap-3 hover:border-[#0B5D3B]/50 dark:border-slate-800 dark:bg-slate-900 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-gray-900 dark:text-white truncate">
                              {sim.messName}
                            </p>
                            <p className="text-xs text-gray-500 dark:text-slate-400 truncate">
                              {formatToLetTypeLabel(sim.type, lang)} · {sim.area}
                            </p>
                          </div>
                          <span className="text-sm font-extrabold text-[#0B5D3B] dark:text-emerald-400 shrink-0 tabular-nums">
                            ৳{sim.monthlyRent.toLocaleString('en-US')}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={closeDetail}
                  className="mt-2 min-h-[44px] w-full sm:w-auto rounded-xl bg-[#0B5D3B] px-6 text-sm font-semibold text-white cursor-pointer"
                >
                  {bn ? 'সব খালি সিট দেখুন' : 'Browse all available seats'}
                </button>
              </div>
            ) : selectedPost ? (
              <div className="space-y-4 p-4">
                {/* Photo carousel */}
                {selectedPost.photos.length > 0 && (
                  <div className="relative overflow-hidden rounded-2xl bg-black/5">
                    <img
                      src={selectedPost.photos[detailPhotoIdx] || selectedPost.photos[0]}
                      alt={selectedPost.messName}
                      className="h-60 w-full object-cover sm:h-72"
                    />
                    {selectedPost.photos.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setDetailPhotoIdx(
                              (i) => (i - 1 + selectedPost.photos.length) % selectedPost.photos.length
                            )
                          }
                          className="absolute left-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white"
                          aria-label={bn ? 'আগের ছবি' : 'Prev'}
                        >
                          <ChevronLeft className="h-5 w-5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDetailPhotoIdx((i) => (i + 1) % selectedPost.photos.length)
                          }
                          className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white"
                          aria-label={bn ? 'পরের ছবি' : 'Next'}
                        >
                          <ChevronRight className="h-5 w-5" />
                        </button>
                        <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1.5 rounded-full bg-black/40 px-2.5 py-1">
                          {selectedPost.photos.map((_, idx) => (
                            <span
                              key={idx}
                              className={`h-1.5 w-1.5 rounded-full ${
                                idx === detailPhotoIdx ? 'bg-white' : 'bg-white/40'
                              }`}
                            />
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Price & Highlights */}
                <div className="rounded-2xl bg-white p-4 shadow-sm dark:bg-slate-900">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-2xl font-extrabold text-[#0B5D3B] dark:text-emerald-400">
                        ৳{selectedPost.monthlyRent.toLocaleString('en-US')}
                        <span className="ml-1 text-sm font-medium text-gray-500 dark:text-slate-400">
                          /{bn ? 'মাস' : 'month'}
                        </span>
                      </p>
                      <p className="mt-0.5 text-xs text-gray-600 dark:text-slate-300">
                        {bn ? 'অগ্রিম জামানত:' : 'Advance:'}{' '}
                        <strong>৳{selectedPost.advance.toLocaleString('en-US')}</strong>
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {fromSeatQr && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#FFF7ED] px-2.5 py-1 text-xs font-bold text-[#C2410C] dark:bg-orange-950/60 dark:text-orange-300">
                          <QrCode className="h-3.5 w-3.5" />
                          {bn ? 'সিট QR' : 'Seat QR'}
                        </span>
                      )}
                      <span className="rounded-lg bg-[#0B5D3B] px-2.5 py-1 text-xs font-bold text-white">
                        {formatToLetTypeLabel(selectedPost.type, lang)}
                      </span>
                      {selectedPost.verified && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                          <BadgeCheck className="h-3.5 w-3.5" />
                          {bn ? 'যাচাইকৃত' : 'Verified'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-gray-700 dark:text-slate-300 sm:grid-cols-3">
                    {getSlugForAreaName(selectedPost.area) ? (
                      <Link
                        to={`/area/${getSlugForAreaName(selectedPost.area)}`}
                        className="flex items-center gap-1.5 rounded-xl bg-[#F7F8F5] px-2.5 py-2 hover:bg-emerald-50 dark:bg-slate-800 dark:hover:bg-slate-700"
                      >
                        <MapPin className="h-4 w-4 text-[#F97316]" />
                        <span className="truncate underline decoration-dotted">
                          {selectedPost.area}
                        </span>
                      </Link>
                    ) : (
                      <div className="flex items-center gap-1.5 rounded-xl bg-[#F7F8F5] px-2.5 py-2 dark:bg-slate-800">
                        <MapPin className="h-4 w-4 text-[#F97316]" />
                        <span className="truncate">{selectedPost.area}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-1.5 rounded-xl bg-[#F7F8F5] px-2.5 py-2 dark:bg-slate-800">
                      <Calendar className="h-4 w-4 text-[#0B5D3B] dark:text-emerald-400" />
                      <span>{formatDisplayDate(selectedPost.availableFrom, lang)}</span>
                    </div>
                    <div className="flex items-center gap-1.5 rounded-xl bg-[#F7F8F5] px-2.5 py-2 dark:bg-slate-800">
                      <Users className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                      <span>
                        {bn
                          ? `${selectedPost.seatsRemaining}/${selectedPost.seatsTotal} খালি`
                          : `${selectedPost.seatsRemaining}/${selectedPost.seatsTotal} left`}
                      </span>
                    </div>
                  </div>

                  <p className="mt-3 text-xs font-semibold text-gray-600 dark:text-slate-400">
                    {bn ? 'কাদের জন্য:' : 'Preferred:'}{' '}
                    <span className="text-gray-900 dark:text-white">
                      {formatPreferredLabel(selectedPost.preferredMemberType, lang)}
                    </span>
                  </p>

                  {selectedPost.facilities.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {selectedPost.facilities.map((fid) => (
                        <span
                          key={fid}
                          className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-medium text-[#0B5D3B] dark:bg-emerald-950/60 dark:text-emerald-300"
                        >
                          {formatFacilityLabel(fid, lang)}
                        </span>
                      ))}
                    </div>
                  )}

                  {selectedPost.description && (
                    <div className="mt-3 border-t border-gray-100 pt-3 dark:border-slate-800">
                      <p className="mb-1 text-xs font-semibold text-gray-500 dark:text-slate-400">
                        {bn ? 'বিস্তারিত বিবরণ' : 'Description'}
                      </p>
                      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-800 dark:text-slate-200">
                        {selectedPost.description}
                      </p>
                    </div>
                  )}

                  <div className="mt-3">
                    <MessPerformanceCard
                      messId={selectedPost.messId}
                      messName={selectedPost.messName}
                    />
                  </div>

                  <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[11px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                    {bn
                      ? 'গোপনীয়তা সুরক্ষা: পূর্ণ ঠিকানা ও ফোন নম্বর কেবল ম্যানেজার আপনার জিজ্ঞাসা গ্রহণ করার পরেই দেখানো হবে।'
                      : 'Privacy protection: Exact address and phone number are revealed only after the manager accepts your enquiry.'}
                  </p>
                </div>

                {/* Enquiry Box */}
                <div className="rounded-2xl bg-white p-4 shadow-sm dark:bg-slate-900">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                      {bn ? 'জিজ্ঞাসা করুন' : 'Send Enquiry'}
                    </h3>
                    {user && (
                      <span className="text-[11px] text-gray-500 dark:text-slate-400">
                        {bn
                          ? `আজকে ${dailyCount}/${TOLET_DAILY_ENQUIRY_MAX}টি পাঠানো হয়েছে`
                          : `${dailyCount}/${TOLET_DAILY_ENQUIRY_MAX} sent today`}
                      </span>
                    )}
                  </div>

                  {!user ? (
                    <div className="space-y-2.5 text-center">
                      <p className="text-xs text-gray-600 dark:text-slate-300">
                        {bn
                          ? 'জিজ্ঞাসা পাঠাতে ও চ্যাট করতে অনুগ্রহ করে লগইন করুন।'
                          : 'Please log in to send an enquiry and chat with the manager.'}
                      </p>
                      <Link
                        to={`/login?redirect=${encodeURIComponent(
                          `/find-seat/${selectedPost.id}${fromSeatQr ? '?qr=1' : ''}`
                        )}`}
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0B5D3B] px-4 text-sm font-bold text-white hover:bg-[#063D27]"
                      >
                        <Send className="h-4 w-4" />
                        {bn ? 'লগইন করে জিজ্ঞাসা করুন' : 'Login to Enquire'}
                      </Link>
                    </div>
                  ) : user.uid === selectedPost.ownerUid ? (
                    <p className="text-xs text-gray-500 dark:text-slate-400">
                      {bn
                        ? 'এটি আপনার নিজের মেসের পোস্ট।'
                        : 'This is your own mess listing.'}
                    </p>
                  ) : alreadyEnquired ? (
                    <div className="space-y-2.5">
                      <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        {bn
                          ? 'আপনি এই পোস্টে ইতিমধ্যে জিজ্ঞাসা পাঠিয়েছেন।'
                          : 'You have already sent an enquiry for this listing.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          const existing = myEnquiries.find(
                            (e) => e.postId === selectedPost.id
                          );
                          if (existing && existing.status === 'accepted') {
                            setActiveChatEnquiry(existing);
                          } else {
                            setShowMyEnquiries(true);
                          }
                        }}
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0B5D3B] px-4 text-sm font-semibold text-white"
                      >
                        <MessageCircle className="h-4 w-4" />
                        {bn ? 'আমার জিজ্ঞাসার অবস্থা দেখুন' : 'View Enquiry Status'}
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleSubmitEnquiry} className="space-y-3">
                      <textarea
                        value={enqMessage}
                        onChange={(e) => setEnqMessage(e.target.value)}
                        rows={3}
                        maxLength={500}
                        required
                        placeholder={
                          bn
                            ? 'নিজের পরিচয় (পেশা/কলেজ), কবে উঠতে চান এবং কোনো প্রশ্ন লিখুন...'
                            : 'Introduce yourself, move-in date, and any questions...'
                        }
                        className="w-full rounded-xl border border-gray-200 bg-[#F7F8F5] px-3 py-2.5 text-sm focus:border-[#0B5D3B] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                      />
                      {enqError && (
                        <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/60 dark:text-red-300">
                          {enqError}
                        </p>
                      )}
                      {enqSuccess && (
                        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                          {enqSuccess}
                        </p>
                      )}
                      <button
                        type="submit"
                        disabled={
                          enqBusy ||
                          !enqMessage.trim() ||
                          dailyCount >= TOLET_DAILY_ENQUIRY_MAX
                        }
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#F97316] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-orange-600 disabled:opacity-50"
                      >
                        <Send className="h-4 w-4" />
                        {enqBusy
                          ? bn
                            ? 'পাঠানো হচ্ছে...'
                            : 'Sending...'
                          : bn
                            ? 'জিজ্ঞাসা পাঠান'
                            : 'Send Enquiry'}
                      </button>
                    </form>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* My Enquiries Drawer */}
      {showMyEnquiries && user && (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-[#F7F8F5] shadow-2xl dark:bg-slate-950 sm:rounded-3xl">
            <div className="flex items-center justify-between bg-[#0B5D3B] px-4 py-3 text-white">
              <h2 className="text-base font-bold">
                {bn ? 'আমার জিজ্ঞাসাসমূহ' : 'My Enquiries'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowMyEnquiries(false);
                  const next = new URLSearchParams(searchParams);
                  next.delete('enquiries');
                  setSearchParams(next, { replace: true });
                }}
                className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-white/15"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {myEnquiries.length === 0 ? (
                <p className="py-10 text-center text-sm text-gray-500 dark:text-slate-400">
                  {bn
                    ? 'আপনি এখনো কোনো সিট/রুমে জিজ্ঞাসা পাঠাননি।'
                    : 'You have not sent any enquiries yet.'}
                </p>
              ) : (
                myEnquiries.map((enq) => {
                  const isMgrSide = enq.managerUid === user?.uid;
                  const unread = isMgrSide ? enq.unreadByManager : enq.unreadBySeeker;
                  const revealed = isEnquiryContactRevealed(enq);
                  const statusCls =
                    enq.status === 'accepted'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : enq.status === 'declined'
                        ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300'
                        : enq.status === 'withdrawn'
                          ? 'bg-gray-100 text-gray-700 border-gray-200 dark:bg-slate-800 dark:text-slate-300'
                          : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300';
                  return (
                    <div
                      key={enq.id}
                      className="rounded-2xl border border-gray-100 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-bold text-gray-900 dark:text-white">
                            {isMgrSide ? enq.enquirerName : enq.messName}
                          </h3>
                          <p className="text-xs text-gray-500 dark:text-slate-400">
                            {enq.postArea} · {formatToLetTypeLabel(enq.postType, lang)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {unread > 0 && (
                            <span className="rounded-md bg-[#F97316] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">
                              {unread}
                            </span>
                          )}
                          <span
                            className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold ${statusCls}`}
                          >
                            {formatEnquiryStatusLabel(enq.status, lang)}
                          </span>
                        </div>
                      </div>

                      <p className="mt-2 whitespace-pre-wrap break-words text-xs text-gray-700 dark:text-slate-300">
                        {enq.message}
                      </p>

                      {revealed && (
                        <div className="mt-2.5 space-y-1.5 rounded-xl bg-emerald-50 p-2.5 text-xs dark:bg-emerald-950/40">
                          {enq.revealedAddress && (
                            <p className="flex items-start gap-1.5 text-emerald-950 dark:text-emerald-100">
                              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0B5D3B]" />
                              <span>{enq.revealedAddress}</span>
                            </p>
                          )}
                          {enq.revealedPhone && (
                            <a
                              href={`tel:${enq.revealedPhone}`}
                              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#0B5D3B] px-3 text-xs font-semibold text-white"
                            >
                              <Phone className="h-3.5 w-3.5" />
                              {enq.revealedPhone}
                            </a>
                          )}
                        </div>
                      )}

                      <div className="mt-2.5 flex justify-end">
                        <button
                          type="button"
                          onClick={() => setActiveChatEnquiry(enq)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#F97316] px-3 text-xs font-semibold text-white"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          {bn ? 'থ্রেড খুলুন' : 'Open Thread'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSubmitReport}
            className="w-full max-w-md space-y-3 rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gray-900 dark:text-white">
                {bn ? 'অভিযোগ / রিপোর্ট করুন' : 'Report Listing'}
              </h3>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-gray-600 dark:text-slate-300">
              {reportTarget.messName} ({reportTarget.postArea})
            </p>
            <textarea
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              rows={3}
              minLength={3}
              maxLength={400}
              required
              placeholder={
                bn
                  ? 'কেন রিপোর্ট করছেন লিখুন (যেমন: ভুয়া পোস্ট, ভুল ভাড়া, স্প্যাম)...'
                  : 'Explain why you are reporting (fake listing, wrong rent, spam)...'
              }
              className="w-full rounded-xl border border-gray-200 bg-[#F7F8F5] px-3 py-2.5 text-sm focus:border-red-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
            />
            {reportFeedback && (
              <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                {reportFeedback}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="min-h-[44px] rounded-xl border border-gray-200 px-4 text-xs font-semibold text-gray-700 dark:border-slate-700 dark:text-slate-200"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={reportBusy || reportReason.trim().length < 3}
                className="min-h-[44px] rounded-xl bg-red-600 px-4 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {reportBusy
                  ? bn
                    ? 'পাঠানো হচ্ছে...'
                    : 'Submitting...'
                  : bn
                    ? 'রিপোর্ট পাঠান'
                    : 'Submit Report'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 1:1 Chat Modal */}
      {activeChatEnquiry && user && (
        <ToLetEnquiryChatModal
          enquiry={activeChatEnquiry}
          viewerUid={user.uid}
          viewerName={profile?.name || user.displayName || 'ব্যবহারকারী'}
          isManagerViewer={false}
          onClose={() => setActiveChatEnquiry(null)}
          onReport={(enq) => {
            setReportTarget({
              targetType: 'enquiry',
              targetId: enq.id,
              postId: enq.postId,
              messId: enq.messId,
              messName: enq.messName,
              postArea: enq.postArea,
            });
            setReportReason('');
            setReportFeedback(null);
          }}
        />
      )}
      {showAlertSheet && user && (
        <SeatAlertSheet
          uid={user.uid}
          lang={lang}
          defaultArea={
            selectedPost?.area ||
            (filter.area !== 'all' ? filter.area : '') ||
            'চৌরাস্তা'
          }
          defaultType={filter.type}
          defaultMaxRent={filter.maxRent}
          onClose={() => setShowAlertSheet(false)}
        />
      )}
    </div>
  );
};
