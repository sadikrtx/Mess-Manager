import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEscapeKey, useModalBodyLock } from './modalUtils';
import {
  BadgeCheck,
  BedDouble,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Image as ImageIcon,
  Layers,
  Lock,
  MapPin,
  MessageSquare,
  Plus,
  Share2,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import type { FeedPost } from '../../lib/feedEngine';
import { formatFeedRelativeTime } from '../../lib/feedEngine';
import {
  getMessBadgeLabel,
  type MessPerformanceReport,
} from '../../lib/performanceReportEngine';
import { fetchMessPerformanceReport } from '../../lib/performanceReportService';
import { buildMessProfileShareUrl, copyTextSafely } from '../../lib/profilePrefs';
import type { ToLetPost } from '../../lib/toLetEngine';
import { PerformanceScoreRing } from '../PerformanceScoreRing';

type MessProfileTab = 'overview' | 'posts' | 'photos' | 'members';

interface MessProfileModalProps {
  /** Featured post when opened from a manager seat-vacant card; optional when opened via ?mess= deep link */
  post?: ToLetPost | null;
  messId?: string;
  messName?: string;
  messArea?: string;
  /** All published/own to-let posts for this mess (from feed state — zero extra Firestore reads) */
  messToLetPosts?: ReadonlyArray<ToLetPost>;
  /** All public feed posts linked to this mess (e.g. admin mess_report or tips) */
  messFeedPosts?: ReadonlyArray<FeedPost>;
  isFollowed: boolean;
  onToggleFollow: (messId: string) => void;
  onClose: () => void;
  onEnquire?: (post: ToLetPost) => void;
  isOwner?: boolean;
}

export const MessProfileModal: React.FC<MessProfileModalProps> = ({
  post = null,
  messId: messIdProp,
  messName: messNameProp,
  messArea: messAreaProp,
  messToLetPosts = [],
  messFeedPosts = [],
  isFollowed,
  onToggleFollow,
  onClose,
  onEnquire,
  isOwner = false,
}) => {
  const { lang, bi } = usePreferences();

  const resolvedMessId = post?.messId || messIdProp || '';
  const [activeTab, setActiveTab] = useState<MessProfileTab>('overview');
  const [report, setReport] = useState<MessPerformanceReport | null>(null);
  const [loadingReport, setLoadingReport] = useState(true);
  const [copiedShare, setCopiedShare] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  useModalBodyLock(true);
  useEscapeKey(true, () => {
    if (lightboxUrl) setLightboxUrl(null);
    else onClose();
  });

  useEffect(() => {
    if (!resolvedMessId) {
      setLoadingReport(false);
      return;
    }
    let active = true;
    setLoadingReport(true);
    fetchMessPerformanceReport(resolvedMessId)
      .then((res) => {
        if (active) setReport(res);
      })
      .catch(() => {
        if (active) setReport(null);
      })
      .finally(() => {
        if (active) setLoadingReport(false);
      });
    return () => {
      active = false;
    };
  }, [resolvedMessId]);

  // Deduplicated seat posts for this mess
  const seatPosts = useMemo(() => {
    const map = new Map<string, ToLetPost>();
    if (post && post.messId === resolvedMessId) map.set(post.id, post);
    for (const p of messToLetPosts) {
      if (p.messId === resolvedMessId) map.set(p.id, p);
    }
    return Array.from(map.values()).sort(
      (a, b) => (b.publishedAtMs || b.createdAtMs || 0) - (a.publishedAtMs || a.createdAtMs || 0)
    );
  }, [post, messToLetPosts, resolvedMessId]);

  const messManagerUids = useMemo(() => {
    const uids = new Set<string>();
    if (post?.ownerUid) uids.add(post.ownerUid);
    for (const sp of seatPosts) {
      if (sp.ownerUid) uids.add(sp.ownerUid);
    }
    return uids;
  }, [post?.ownerUid, seatPosts]);

  const relatedFeedPosts = useMemo(() => {
    const targetName = (report?.messName || messNameProp || post?.messName || '')
      .trim()
      .toLowerCase();
    return messFeedPosts
      .filter(
        (fp) =>
          (fp.authorMessId && fp.authorMessId === resolvedMessId) ||
          (fp.authorUid &&
            messManagerUids.has(fp.authorUid) &&
            (fp.type === 'general' || fp.type === 'tips')) ||
          (fp.reportMeta?.messId && fp.reportMeta.messId === resolvedMessId) ||
          (fp.reportMeta?.messName &&
            targetName &&
            fp.reportMeta.messName.trim().toLowerCase() === targetName)
      )
      .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
  }, [messFeedPosts, resolvedMessId, messManagerUids, report?.messName, messNameProp, post?.messName]);

  // Aggregate unique photos from mess seat & feed posts
  const allPhotos = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const sp of seatPosts) {
      for (const ph of sp.photos || []) {
        if (ph && !seen.has(ph)) {
          seen.add(ph);
          out.push(ph);
        }
      }
    }
    for (const fp of relatedFeedPosts) {
      for (const ph of fp.photos || []) {
        if (ph && !seen.has(ph)) {
          seen.add(ph);
          out.push(ph);
        }
      }
    }
    return out;
  }, [seatPosts, relatedFeedPosts]);

  const displayName =
    report?.messName || post?.messName || messNameProp || bi('মেস প্রোফাইল', 'Mess Profile');
  const displayArea =
    report?.area || post?.area || messAreaProp || bi('এলাকা অনির্ধারিত', 'Area not specified');
  const initial = (displayName || 'M').trim().slice(0, 1).toUpperCase();
  const isVerified = Boolean(post?.verified || report?.extra?.verified || report?.badgeKey === 'verified_mess');
  const coverPhoto = allPhotos[0] || null;
  const primarySeatPost =
    post || seatPosts.find((p) => p.status === 'published' && p.seatsRemaining > 0) || seatPosts[0] || null;

  const totalOpenSeats = seatPosts.reduce(
    (sum, p) => (p.status === 'published' ? sum + Math.max(0, p.seatsRemaining || 0) : sum),
    0
  );
  const extra = report?.extra;
  const hasRealReport = Boolean(
    report &&
      (report.closedMonthsCount > 0 ||
        report.foodRatingCount > 0 ||
        report.totalMonthsTracked > 0 ||
        report.activeMembersCount > 0)
  );

  const totalPostsCount = seatPosts.length + relatedFeedPosts.length;
  const computedClarityPct: number | null =
    report?.hisabClarityPct != null
      ? Math.round(report.hisabClarityPct)
      : report && report.totalMonthsTracked > 0
      ? Math.round((report.closedMonthsCount / report.totalMonthsTracked) * 100)
      : hasRealReport
      ? 0
      : null;
  const formatTaka = (n: number) =>
    `৳${Math.round(n).toLocaleString(lang === 'en' ? 'en-US' : 'bn-BD')}`;
  const formatMealRate = (n: number | null | undefined) => {
    if (n == null || !Number.isFinite(n) || n === 0) return '৳0.00';
    return `৳${n.toLocaleString(lang === 'en' ? 'en-US' : 'bn-BD', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  const handleShareProfile = async () => {
    const url = buildMessProfileShareUrl(resolvedMessId);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${displayName} — MessFamily`,
          text: bi(
            `${displayName} (${displayArea}) — মেস প্রোফাইল ও পারফরম্যান্স রিপোর্ট দেখুন`,
            `View ${displayName} (${displayArea}) mess profile & performance report`
          ),
          url,
        });
        return;
      } catch {
        // User cancelled or share API blocked — fall back to copy
      }
    }
    const ok = await copyTextSafely(url);
    if (ok) {
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 2000);
    }
  };

  const tabs: Array<{ id: MessProfileTab; label: string; count?: number }> = [
    { id: 'overview', label: bi('ওভারভিউ', 'Overview') },
    { id: 'posts', label: bi('পোস্ট', 'Posts'), count: totalPostsCount },
    { id: 'photos', label: bi('ছবি', 'Photos'), count: allPhotos.length },
    { id: 'members', label: bi('সদস্য', 'Members'), count: report?.activeMembersCount },
  ];

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={displayName}
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-[#14201A]/65 backdrop-blur-[2px] p-0 sm:p-4 pt-[calc(var(--env-bar-height)+3.75rem)] sm:pt-[calc(var(--env-bar-height)+4.5rem)]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[600px] max-h-[calc(100dvh-var(--env-bar-height)-4rem)] sm:max-h-[calc(100dvh-var(--env-bar-height)-5.5rem)] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-2xl overflow-hidden flex flex-col pb-safe sm:pb-0"
      >
        {/* Scrollable whole profile container for true Facebook-style feel */}
        <div className="overflow-y-auto flex-1">
          {/* === COVER BANNER (Compact cover, zero empty header band) === */}
          <div className="relative h-20 sm:h-24 bg-gradient-to-br from-[#0B5D3B] via-[#094D31] to-[#042B1B] overflow-hidden">
            {coverPhoto && (
              <img
                src={coverPhoto}
                alt=""
                className="w-full h-full object-cover opacity-40"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#042B1B]/80 via-[#063D27]/30 to-transparent" />
            <div
              className="absolute inset-0 opacity-[0.09]"
              style={{
                backgroundImage:
                  'radial-gradient(circle at 1px 1px, #ffffff 1px, transparent 0)',
                backgroundSize: '18px 18px',
              }}
            />
            <div className="absolute top-2.5 left-3 inline-flex items-center gap-1.5 rounded-lg bg-black/35 backdrop-blur-sm border border-white/20 px-2.5 py-1 text-[11px] font-bold text-white">
              <Building2 className="w-3.5 h-3.5 text-[#FDBA74]" />
              <span>{bi('মেস প্রোফাইল', 'Mess Profile')}</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={bi('বন্ধ করুন', 'Close')}
              className="absolute top-2 right-2.5 w-11 h-11 rounded-full bg-black/40 hover:bg-black/60 backdrop-blur-sm border border-white/20 flex items-center justify-center cursor-pointer transition-colors"
            >
              <X className="w-4 h-4 text-white" />
            </button>
          </div>

          {/* === AVATAR + IDENTITY HEADER === */}
          <div className="px-4 sm:px-5 pb-3 relative">
            <div className="flex items-end justify-between gap-2.5 -mt-9 sm:-mt-10 mb-2.5">
              <div className="w-[72px] h-[72px] sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] border-4 border-white dark:border-[#131F19] shadow-lg flex items-center justify-center text-white text-2xl sm:text-3xl font-extrabold shrink-0">
                {initial}
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleShareProfile}
                  aria-label={copiedShare ? bi('কপি হয়েছে', 'Copied') : bi('শেয়ার', 'Share')}
                  className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#F2F4F2] dark:bg-[#1F2E26] hover:bg-[#E3E9E4] dark:hover:bg-[#2A3D33] text-[#14201A] dark:text-[#EDF3EF] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  {copiedShare ? (
                    <Check className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                  ) : (
                    <Share2 className="w-4 h-4" />
                  )}
                  <span className="hidden sm:inline">
                    {copiedShare ? bi('কপি হয়েছে', 'Copied') : bi('শেয়ার', 'Share')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleFollow(resolvedMessId)}
                  className={`min-h-[44px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    isFollowed
                      ? 'bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] border border-[#0B5D3B]/25'
                      : 'bg-[#F97316] hover:bg-[#EA580C] text-white'
                  }`}
                >
                  {isFollowed ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  <span>{isFollowed ? bi('ফলো করছেন', 'Following') : bi('ফলো করুন', 'Follow')}</span>
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="text-lg sm:text-xl font-extrabold text-[#14201A] dark:text-[#F0F5F2] tracking-tight">
                  {displayName}
                </h2>
                {isVerified && (
                  <BadgeCheck
                    className="w-5 h-5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0"
                    aria-label={bi('যাচাইকৃত মেস', 'Verified mess')}
                  />
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                <span className="inline-flex items-center gap-1 font-medium">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span>{displayArea}</span>
                </span>
                <span>·</span>
                <span className="inline-flex items-center gap-1 font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {report
                      ? getMessBadgeLabel(report.badgeKey, lang)
                      : bi('নতুন মেস', 'New mess')}
                  </span>
                </span>
              </div>

              <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] pt-0.5 leading-relaxed">
                {bi(
                  'ম্যানেজার পরিচালিত মেস — আসল মাসিক হিসাব, খাবারের মান ও সিট প্রাপ্যতার সমষ্টিগত পাবলিক ওভারভিউ।',
                  'Manager-run mess — aggregate public overview of monthly accounts, meals, and open seats.'
                )}
              </p>
            </div>

            {/* === KEY KPI STRIP (4 Metrics) === */}
            <div className="grid grid-cols-4 gap-2 mt-3.5 tabular-nums">
              <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] px-2 py-2.5 text-center">
                <div className="text-sm sm:text-base font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                  {loadingReport ? '…' : report ? report.activeMembersCount : 0}
                </div>
                <div className="text-[10px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] truncate">
                  {bi('সদস্য', 'Members')}
                </div>
              </div>

              <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] px-2 py-2.5 text-center">
                <div className="text-sm sm:text-base font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                  {loadingReport ? '…' : formatMealRate(extra?.avgMealRate)}
                </div>
                <div className="text-[10px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] truncate">
                  {bi('মিল রেট', 'Meal rate')}
                </div>
              </div>

              <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] px-2 py-2.5 text-center">
                <div className="text-sm sm:text-base font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7]">
                  {loadingReport
                    ? '…'
                    : computedClarityPct != null
                    ? `${computedClarityPct}%`
                    : '0%'}
                </div>
                <div className="text-[10px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] truncate">
                  {bi('স্বচ্ছতা', 'Clarity')}
                </div>
              </div>

              <div className="rounded-xl bg-[#FFF7ED] dark:bg-[#2F1D11] border border-[#F97316]/25 px-2 py-2.5 text-center">
                <div className="text-sm sm:text-base font-extrabold text-[#EA580C] dark:text-[#FDBA74]">
                  {totalOpenSeats}
                </div>
                <div className="text-[10px] font-semibold text-[#C2410C] dark:text-[#FDBA74] truncate">
                  {bi('খালি সিট', 'Open seats')}
                </div>
              </div>
            </div>

            {/* Primary CTA */}
            {!isOwner && primarySeatPost && onEnquire && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEnquire(primarySeatPost);
                }}
                className="w-full mt-3 min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <MessageSquare className="w-4 h-4" />
                <span>{bi('সিট সম্পর্কে যোগাযোগ করুন', 'Send seat enquiry')}</span>
              </button>
            )}
          </div>

          {/* === STICKY SEGMENTED TABS === */}
          <div className="sticky top-0 z-10 bg-white dark:bg-[#131F19] border-y border-[#E3E9E4] dark:border-[#24372D] px-2 flex items-center gap-1 overflow-x-auto">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 min-w-fit min-h-[44px] px-3 text-xs sm:text-[13px] font-bold inline-flex items-center justify-center gap-1.5 border-b-2 cursor-pointer transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[#0B5D3B] text-[#0B5D3B] dark:border-[#6EE7B7] dark:text-[#6EE7B7]'
                      : 'border-transparent text-[#5B6B62] dark:text-[#9CB0A5] hover:text-[#14201A] dark:hover:text-[#F0F5F2]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && tab.count > 0 && (
                    <span className="text-[11px] font-semibold opacity-75 tabular-nums">
                      ({tab.count})
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* === TAB CONTENT === */}
          <div className="p-4 sm:p-5 space-y-4">
            {activeTab === 'overview' && (
              <>
                {loadingReport ? (
                  <div className="space-y-3 animate-pulse">
                    <div className="h-24 rounded-2xl bg-[#EEF2EF] dark:bg-[#1C2D24]" />
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="h-20 rounded-2xl bg-[#EEF2EF] dark:bg-[#1C2D24]" />
                      <div className="h-20 rounded-2xl bg-[#EEF2EF] dark:bg-[#1C2D24]" />
                    </div>
                  </div>
                ) : hasRealReport && report ? (
                  <>
                    {/* Transparency Score Hero */}
                    <div className="rounded-2xl bg-gradient-to-br from-[#F7F8F5] to-[#EAF4EE]/65 dark:from-[#0E1813] dark:to-[#13261D] border border-[#E3E9E4] dark:border-[#24372D] p-4 flex items-center gap-4">
                      <PerformanceScoreRing
                        value={report.hisabClarityPct}
                        size={86}
                        strokeWidth={8}
                        label={bi('স্বচ্ছতা', 'Clarity')}
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-sm font-extrabold text-[#14201A] dark:text-[#F0F5F2] flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                          <span>{bi('হিসাব স্বচ্ছতা ও ম্যানেজার রিপোর্ট', 'Transparency & manager report')}</span>
                        </div>
                        <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums leading-relaxed">
                          {bi(
                            `${report.closedMonthsCount}/${report.totalMonthsTracked} মাস সময়মতো হিসাব বন্ধ হয়েছে · ${report.completedExitsCount} টি প্রস্থান পরিষ্কারভাবে নিষ্পত্তি।`,
                            `${report.closedMonthsCount}/${report.totalMonthsTracked} months closed on time · ${report.completedExitsCount} exits settled cleanly.`
                          )}
                        </p>
                      </div>
                    </div>

                    {/* Detailed Metric Breakdown */}
                    <div className="grid grid-cols-2 gap-2.5 tabular-nums">
                      <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-1">
                        <div className="text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                          {extra?.mealRateTrend === 'down' ? (
                            <TrendingDown className="w-3.5 h-3.5 text-[#0B5D3B]" />
                          ) : (
                            <TrendingUp className="w-3.5 h-3.5 text-[#F97316]" />
                          )}
                          <span>{bi('গড় মিল রেট', 'Avg meal rate')}</span>
                        </div>
                        <div className="text-lg font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                          {formatMealRate(extra?.avgMealRate)}
                        </div>
                        <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                          {extra?.mealRateTrend === 'down'
                            ? bi('আগের তুলনায় কম', 'Lower than previous')
                            : extra?.mealRateTrend === 'up'
                            ? bi('আগের তুলনায় বেশি', 'Higher than previous')
                            : extra?.mealRateTrend === 'stable'
                            ? bi('স্থিতিশীল রেট', 'Stable rate')
                            : bi('সংরক্ষিত হিসাব', 'Tracked record')}
                        </div>
                      </div>

                      <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-1">
                        <div className="text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                          <Utensils className="w-3.5 h-3.5 text-[#F97316]" />
                          <span>{bi('খাবার রেটিং', 'Food rating')}</span>
                        </div>
                        <div className="text-lg font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                          {report.foodRatingAvg != null ? `${report.foodRatingAvg}/5` : '—'}
                        </div>
                        <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                          {bi(`${report.foodRatingCount} টি মতামত`, `${report.foodRatingCount} ratings`)}
                        </div>
                      </div>

                      <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-1">
                        <div className="text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                          <span>{bi('মেসের বয়স ও ম্যানেজার', 'Mess age & manager')}</span>
                        </div>
                        <div className="text-lg font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                          {extra?.messAgeMonths ?? report.totalMonthsTracked} {bi('মাস', 'mo')}
                        </div>
                        <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                          {bi(
                            `${report.managerMonthsCount} মাস ম্যানেজার রেকর্ড`,
                            `${report.managerMonthsCount} mo manager record`
                          )}
                        </div>
                      </div>

                      <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-1">
                        <div className="text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                          <BedDouble className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                          <span>{bi('ধারণক্ষমতা স্বচ্ছতা', 'Capacity honesty')}</span>
                        </div>
                        <div className="text-lg font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                          {extra?.totalBeds != null
                            ? `${report.activeMembersCount}/${extra.totalBeds}`
                            : `${report.activeMembersCount}`}
                        </div>
                        <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                          {extra?.seatRoomHonest === true
                            ? bi('ধারণক্ষমতার মধ্যে', 'Within capacity')
                            : extra?.seatRoomHonest === false
                            ? bi('পূর্ণ / অতিরিক্ত', 'At/over capacity')
                            : bi('সক্রিয় সদস্য সংখ্যা', 'Active members')}
                        </div>
                      </div>
                    </div>

                    {/* Visual Progress Bars */}
                    <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-4 space-y-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#405248] dark:text-[#B9C8BF]">
                            {bi('সময়মতো মাসিক হিসাব বন্ধ', 'On-time month closing')}
                          </span>
                          <span className="font-extrabold text-[#14201A] dark:text-[#F0F5F2] tabular-nums">
                            {report.totalMonthsTracked > 0
                              ? `${Math.round((report.closedMonthsCount / report.totalMonthsTracked) * 100)}%`
                              : '—'}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#E3E9E4] dark:bg-[#24372D] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#0B5D3B] transition-all duration-500"
                            style={{
                              width: `${
                                report.totalMonthsTracked > 0
                                  ? Math.min(100, Math.round((report.closedMonthsCount / report.totalMonthsTracked) * 100))
                                  : 0
                              }%`,
                            }}
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#405248] dark:text-[#B9C8BF]">
                            {bi('খাবার মান সূচক', 'Food quality score')}
                          </span>
                          <span className="font-extrabold text-[#14201A] dark:text-[#F0F5F2] tabular-nums">
                            {report.foodRatingAvg != null
                              ? `${Math.round((report.foodRatingAvg / 5) * 100)}%`
                              : '—'}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#E3E9E4] dark:bg-[#24372D] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#F97316] transition-all duration-500"
                            style={{
                              width: `${
                                report.foodRatingAvg != null
                                  ? Math.min(100, Math.round((report.foodRatingAvg / 5) * 100))
                                  : 0
                              }%`,
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-5 text-center space-y-1.5">
                    <ShieldCheck className="w-7 h-7 mx-auto text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    <p className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                      {bi('নতুন মেস — পাবলিক রিপোর্ট তৈরি হচ্ছে', 'New mess — report building up')}
                    </p>
                    <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                      {bi(
                        'মাসিক হিসাব বন্ধ ও খাবারের মতামত যুক্ত হলে মেসের স্বচ্ছতা রিপোর্ট এখানে দেখাবে।',
                        'Transparency score and meal rate metrics appear once months close and ratings arrive.'
                      )}
                    </p>
                  </div>
                )}

                {/* Featured Open Seat Quick Summary */}
                {primarySeatPost && (
                  <div className="rounded-2xl bg-[#FFF7ED]/75 dark:bg-[#281A10] border border-[#F97316]/25 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold uppercase tracking-wide text-[#C2410C] dark:text-[#FDBA74]">
                        {bi('বর্তমান খালি সিট / রুম', 'Current opening')}
                      </span>
                      <span className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2] tabular-nums">
                        {formatTaka(primarySeatPost.monthlyRent)}/{bi('মাস', 'mo')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-[#5B6B62] dark:text-[#C4B5A7] tabular-nums">
                      <span>
                        {primarySeatPost.type === 'room' ? bi('রুম', 'Room') : bi('সিট', 'Seat')} ·{' '}
                        {bi(
                          `${primarySeatPost.seatsRemaining} টি খালি`,
                          `${primarySeatPost.seatsRemaining} open`
                        )}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        <span>{primarySeatPost.availableFrom || '—'}</span>
                      </span>
                    </div>
                  </div>
                )}
              </>
            )}

            {activeTab === 'posts' && (
              <div className="space-y-3">
                {seatPosts.length === 0 && relatedFeedPosts.length === 0 ? (
                  <div className="py-10 text-center space-y-1.5">
                    <Layers className="w-7 h-7 mx-auto text-[#8A9B91]" />
                    <p className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                      {bi('এখনো কোনো পাবলিক পোস্ট নেই', 'No public posts yet')}
                    </p>
                  </div>
                ) : (
                  <>
                    {seatPosts.map((sp) => (
                      <div
                        key={sp.id}
                        className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                              {sp.type === 'room' ? bi('রুম খালি', 'Room vacant') : bi('সিট খালি', 'Seat vacant')} ·{' '}
                              {formatTaka(sp.monthlyRent)}/{bi('মাস', 'mo')}
                            </p>
                            <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums mt-0.5">
                              {bi(`${sp.seatsRemaining} টি খালি`, `${sp.seatsRemaining} open`)} ·{' '}
                              {sp.area} · {formatFeedRelativeTime(sp.publishedAtMs || sp.createdAtMs, lang)}
                            </p>
                          </div>
                          {!isOwner && onEnquire && sp.status === 'published' && sp.seatsRemaining > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onEnquire(sp);
                              }}
                              className="min-h-[34px] px-3 rounded-lg bg-[#0B5D3B] text-white text-[11px] font-bold shrink-0 cursor-pointer"
                            >
                              {bi('যোগাযোগ', 'Enquire')}
                            </button>
                          )}
                        </div>
                        {sp.description && (
                          <p className="text-xs text-[#2D3E35] dark:text-[#CFDAD3] line-clamp-2 leading-relaxed">
                            {sp.description}
                          </p>
                        )}
                        {sp.photos && sp.photos.length > 0 && (
                          <img
                            src={sp.photos[0]}
                            alt=""
                            onClick={() => setLightboxUrl(sp.photos[0])}
                            className="w-full h-36 object-cover rounded-xl cursor-pointer"
                          />
                        )}
                      </div>
                    ))}

                    {relatedFeedPosts.map((fp) => (
                      <div
                        key={fp.id}
                        className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
                          <span className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                            {fp.type === 'mess_report'
                              ? bi('মেস রিপোর্ট', 'Mess report')
                              : bi('পোস্ট', 'Post')}
                          </span>
                          <span>{formatFeedRelativeTime(fp.createdAtMs, lang)}</span>
                        </div>
                        {fp.title && (
                          <p className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                            {fp.title}
                          </p>
                        )}
                        <p className="text-xs text-[#2D3E35] dark:text-[#CFDAD3] line-clamp-3 leading-relaxed">
                          {fp.body}
                        </p>
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}

            {activeTab === 'photos' && (
              <div>
                {allPhotos.length === 0 ? (
                  <div className="py-10 text-center space-y-1.5">
                    <ImageIcon className="w-7 h-7 mx-auto text-[#8A9B91]" />
                    <p className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                      {bi('কোনো ছবি নেই', 'No photos yet')}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {allPhotos.map((url, idx) => (
                      <button
                        key={`${url.slice(0, 24)}-${idx}`}
                        type="button"
                        onClick={() => setLightboxUrl(url)}
                        className="aspect-square rounded-xl overflow-hidden bg-[#EEF2EF] dark:bg-[#1C2D24] cursor-pointer"
                      >
                        <img src={url} alt="" className="w-full h-full object-cover hover:scale-105 transition-transform duration-200" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'members' && (
              <div className="space-y-3">
                <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-4 space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
                      <Users className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-[#14201A] dark:text-[#F0F5F2] tabular-nums">
                        {report
                          ? bi(`${report.activeMembersCount} জন সক্রিয় সদস্য`, `${report.activeMembersCount} active members`)
                          : bi('সদস্য সংখ্যা আপডেট হচ্ছে', 'Member count updating')}
                      </p>
                      <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                        {extra?.totalBeds != null
                          ? bi(
                              `মোট ধারণক্ষমতা ${extra.totalBeds} সিট`,
                              `Total capacity ${extra.totalBeds} beds`
                            )
                          : bi('ম্যানেজার পরিচালিত মেস', 'Manager-run mess')}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs tabular-nums">
                    <div className="rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-3">
                      <p className="text-[#5B6B62] dark:text-[#9CB0A5]">
                        {bi('সম্পন্ন প্রস্থান', 'Clean exits')}
                      </p>
                      <p className="text-base font-extrabold text-[#14201A] dark:text-[#F0F5F2] mt-0.5">
                        {report?.completedExitsCount ?? 0}
                      </p>
                    </div>
                    <div className="rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-3">
                      <p className="text-[#5B6B62] dark:text-[#9CB0A5]">
                        {bi('ম্যানেজার ট্র্যাক', 'Manager track')}
                      </p>
                      <p className="text-base font-extrabold text-[#14201A] dark:text-[#F0F5F2] mt-0.5">
                        {report?.managerMonthsCount ?? 0} {bi('মাস', 'mo')}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl bg-[#EAF4EE]/70 dark:bg-[#143023]/60 border border-[#0B5D3B]/20 p-3 text-[11px] text-[#0B5D3B] dark:text-[#A7F3D0] flex items-start gap-2">
                  <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    {bi(
                      'সদস্যদের নাম, ফোন নম্বর, ব্যক্তিগত ঠিকানা বা লেনদেনের তথ্য গোপনীয়তার জন্য কখনো পাবলিক প্রোফাইলে দেখানো হয় না।',
                      'Individual member names, phone numbers, addresses, and ledger transactions are never shown publicly.'
                    )}
                  </span>
                </div>
              </div>
            )}

            {/* Privacy Footer */}
            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3 text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] flex items-start gap-2">
              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>
                {bi(
                  'কেবল সমষ্টিগত আসল মেস রেকর্ড দেখানো হয়েছে। exact ঠিকানা ও ফোন নম্বর শুধু যোগাযোগের পর শেয়ার হয়।',
                  'Only aggregate factual mess metrics are public. Exact address and phone are shared only after enquiry.'
                )}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Fullscreen Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[95] bg-black/90 flex items-center justify-center p-4"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxUrl(null);
          }}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-[calc(var(--env-bar-height)+0.75rem)] right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
            aria-label={bi('বন্ধ করুন', 'Close')}
          >
            <X className="w-5 h-5 text-white" />
          </button>
          <img
            src={lightboxUrl}
            alt=""
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88vh] rounded-2xl object-contain"
          />
        </div>
      )}
    </div>,
    document.body
  );
};
