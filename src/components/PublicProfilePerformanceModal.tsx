import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useEscapeKey, useModalBodyLock } from './feed/modalUtils';
import {
  Award,
  BadgeCheck,
  Building2,
  CalendarClock,
  Check,
  ChevronRight,
  Clock,
  Edit3,
  Eye,
  EyeOff,
  Flag,
  History,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  MapPin,
  Share2,
  ShieldCheck,
  ShoppingBasket,
  Sparkles,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { formatFeedRelativeTime, type FeedPost } from '../lib/feedEngine';
import {
  getDepositPatternLabel,
  getTrustFormulaLines,
  type PublicPerformanceBadge,
  type UserPerformanceMetrics,
} from '../lib/performanceReportEngine';
import {
  fetchMyPerformanceReport,
  fetchPublicPerformanceSummary,
} from '../lib/performanceReportService';
import {
  buildMemberProfileShareUrl,
  computeCompositeTrustScore,
  copyTextSafely,
  loadMemberProfileCustom,
  PROFILE_COVER_GRADIENTS,
  saveMemberProfileCustom,
  type MemberProfileCustomization,
  type ProfileCoverTheme,
} from '../lib/profilePrefs';
import { updateUserDisplayName } from '../lib/userProfile';
import { ModerationReportModal } from './ModerationReportModal';
import { PerformanceBadgeChip } from './PerformanceReportCard';
import { PerformanceScoreRing } from './PerformanceScoreRing';

type MemberProfileTab = 'overview' | 'posts' | 'photos' | 'history';

interface PublicProfilePerformanceModalProps {
  userId: string;
  userName: string;
  userPhotoURL?: string | null;
  subtitle?: string | null;
  mode?: 'self' | 'public';
  /** Optional public posts authored by this user (passed from feed — zero extra reads) */
  memberPosts?: ReadonlyArray<FeedPost>;
  /** Callback when self updates their display name */
  onNameUpdated?: (newName: string) => void;
  onClose: () => void;
}

export const PublicProfilePerformanceModal: React.FC<
  PublicProfilePerformanceModalProps
> = ({
  userId,
  userName,
  userPhotoURL = null,
  subtitle,
  mode,
  memberPosts = [],
  onNameUpdated,
  onClose,
}) => {
  const { user } = useAuth();
  const { lang, bi } = usePreferences();
  const navigate = useNavigate();

  const isSelf =
    mode === 'self' || (mode !== 'public' && Boolean(user && user.uid === userId));

  const [activeTab, setActiveTab] = useState<MemberProfileTab>('overview');
  const [summary, setSummary] = useState<PublicPerformanceBadge | null>(null);
  const [selfReport, setSelfReport] = useState<UserPerformanceMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [reportOpen, setReportOpen] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [showFormula, setShowFormula] = useState(false);

  useModalBodyLock(true);
  useEscapeKey(true, () => {
    if (lightboxUrl) setLightboxUrl(null);
    else if (reportOpen) setReportOpen(false);
    else onClose();
  });

  // Self customization & privacy controls
  const [custom, setCustom] = useState<MemberProfileCustomization>(() =>
    loadMemberProfileCustom(userId)
  );
  const [editOpen, setEditOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [draftName, setDraftName] = useState(userName);
  const [draftBio, setDraftBio] = useState(custom.bio);
  const [draftArea, setDraftArea] = useState(custom.area);
  const [draftCover, setDraftCover] = useState<ProfileCoverTheme>(custom.coverTheme);
  const [savingEdit, setSavingEdit] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [displayNameOverride, setDisplayNameOverride] = useState<string | null>(null);

  useEffect(() => {
    const loaded = loadMemberProfileCustom(userId);
    setCustom(loaded);
    setDraftBio(loaded.bio);
    setDraftArea(loaded.area);
    setDraftCover(loaded.coverTheme);
    setDraftName(userName);
    setDisplayNameOverride(null);
  }, [userId, userName]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const badgePromise = fetchPublicPerformanceSummary(userId);
    const reportPromise = isSelf
      ? fetchMyPerformanceReport(userId).catch(() => null)
      : Promise.resolve(null);

    Promise.all([badgePromise, reportPromise])
      .then(([badgeRes, reportRes]) => {
        if (!active) return;
        setSummary(badgeRes);
        setSelfReport(reportRes);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, isSelf]);

  const authoredPosts = useMemo(
    () =>
      memberPosts
        .filter((p) => p.authorUid === userId && p.status !== 'hidden' && p.status !== 'removed')
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0)),
    [memberPosts, userId]
  );

  const allPhotos = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of authoredPosts) {
      for (const ph of p.photos || []) {
        if (ph && !seen.has(ph)) {
          seen.add(ph);
          out.push(ph);
        }
      }
    }
    return out;
  }, [authoredPosts]);

  const displayName =
    displayNameOverride || userName || summary?.userName || bi('ব্যবহারকারী', 'User');
  const initial = (displayName || 'U').trim().slice(0, 1).toUpperCase();
  const coverGradient = PROFILE_COVER_GRADIENTS[custom.coverTheme].className;

  // Resolve real aggregate metrics (self gets full UserPerformanceMetrics; public gets PublicPerformanceBadge)
  const resolvedBadgeKey = selfReport?.badgeKey ?? summary?.badgeKey ?? 'new_user';
  const resolvedRefCount =
    selfReport?.managerReferenceCount ?? summary?.managerReferenceCount ?? 0;
  const resolvedHasMgr = selfReport?.hasManagerRecord ?? summary?.hasManagerRecord ?? false;
  const resolvedVerified = selfReport?.extra?.verified ?? summary?.verified ?? false;
  const resolvedIsNew = selfReport ? selfReport.isNewUser : !summary || summary.isNewUser;

  const depositPct = selfReport?.depositOnTimePct ?? summary?.depositOnTimePct ?? null;
  const depositPattern =
    selfReport?.extra?.depositPattern ?? summary?.depositPattern ?? 'none';
  const monthsStayed = selfReport?.monthsStayed ?? summary?.monthsStayed ?? 0;
  const bazarCount = selfReport?.bazarEntriesCount ?? summary?.bazarEntriesCount ?? 0;
  const avgMeals =
    selfReport?.extra?.avgMealsPerMonth ?? summary?.avgMealsPerMonth ?? null;
  const dutyPct = selfReport?.dutyReliabilityPct ?? summary?.dutyReliabilityPct ?? null;

  const trustScore = computeCompositeTrustScore({
    isNewUser: resolvedIsNew,
    badgeKey: resolvedBadgeKey,
    depositOnTimePct: depositPct,
    dutyReliabilityPct: dutyPct,
    bazarEntriesCount: bazarCount,
    monthsStayed,
    managerReferenceCount: resolvedRefCount,
    verified: resolvedVerified,
  });

  const canShowBio = isSelf || custom.privacy.showBio;
  const canShowArea = isSelf || custom.privacy.showArea;
  const canShowMetrics = isSelf || custom.privacy.showMetrics;
  const canShowHistory = isSelf || custom.privacy.showHistory;

  const visibleArea = custom.area || subtitle || '';
  const selfPrevMesses = selfReport?.extra?.prevMesses ?? [];

  const handleShareProfile = async () => {
    const url = buildMemberProfileShareUrl(userId);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${displayName} — MessFamily`,
          text: bi(
            `${displayName}-এর MessFamily প্রোফাইল ও পারফরম্যান্স রিপোর্ট দেখুন`,
            `View ${displayName}'s MessFamily profile & performance report`
          ),
          url,
        });
        return;
      } catch {
        // User cancelled or blocked — fall back to copy
      }
    }
    const ok = await copyTextSafely(url);
    if (ok) {
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 2000);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSelf || savingEdit) return;
    setSavingEdit(true);
    try {
      const cleanName = draftName.trim();
      if (cleanName && cleanName !== displayName && user?.uid === userId) {
        const updated = await updateUserDisplayName(userId, cleanName);
        setDisplayNameOverride(updated);
        onNameUpdated?.(updated);
      }
      const nextCustom: MemberProfileCustomization = {
        ...custom,
        bio: draftBio.trim().slice(0, 180),
        area: draftArea.trim().slice(0, 60),
        coverTheme: draftCover,
      };
      saveMemberProfileCustom(userId, nextCustom);
      setCustom(nextCustom);
      setEditOpen(false);
      setSavedNotice(bi('প্রোফাইল আপডেট হয়েছে', 'Profile updated'));
      window.setTimeout(() => setSavedNotice(null), 2200);
    } catch {
      setSavedNotice(bi('সংরক্ষণ করা যায়নি', 'Could not save changes'));
      window.setTimeout(() => setSavedNotice(null), 2200);
    } finally {
      setSavingEdit(false);
    }
  };

  const togglePrivacy = (key: keyof MemberProfileCustomization['privacy']) => {
    const next: MemberProfileCustomization = {
      ...custom,
      privacy: {
        ...custom.privacy,
        [key]: !custom.privacy[key],
      },
    };
    setCustom(next);
    saveMemberProfileCustom(userId, next);
  };

  const performanceBars = [
    {
      label: bi('সময়মতো পেমেন্ট', 'On-time payments'),
      value: depositPct != null ? `${depositPct}%` : '—',
      pct: depositPct != null ? Math.max(8, Math.min(100, depositPct)) : 0,
      color: 'bg-[#0B5D3B]',
      icon: Wallet,
    },
    {
      label: bi('ডিউটি নির্ভরতা', 'Duty reliability'),
      value: dutyPct != null ? `${dutyPct}%` : '—',
      pct: dutyPct != null ? Math.max(8, Math.min(100, dutyPct)) : 0,
      color: 'bg-[#0EA5E9]',
      icon: CalendarClock,
    },
    {
      label: bi('বাজার অংশগ্রহণ', 'Bazar activity'),
      value: bi(`${bazarCount} টি`, `${bazarCount}`),
      pct: bazarCount > 0 ? Math.min(100, Math.max(15, bazarCount * 12)) : 0,
      color: 'bg-[#F97316]',
      icon: ShoppingBasket,
    },
    {
      label: bi('ম্যানেজার রেফারেন্স', 'Manager references'),
      value: `${resolvedRefCount}`,
      pct: resolvedRefCount > 0 ? Math.min(100, Math.max(20, resolvedRefCount * 28)) : 0,
      color: 'bg-[#8B5CF6]',
      icon: ShieldCheck,
    },
  ];

  const tabs: Array<{ id: MemberProfileTab; label: string; count?: number }> = [
    { id: 'overview', label: bi('রিপোর্ট', 'Report') },
    { id: 'posts', label: bi('পোস্ট', 'Posts'), count: authoredPosts.length },
    { id: 'photos', label: bi('ছবি', 'Photos'), count: allPhotos.length },
    { id: 'history', label: bi('ইতিহাস', 'History') },
  ];

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={displayName}
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-[#14201A]/65 backdrop-blur-[2px] p-0 sm:p-4 pt-[calc(var(--env-bar-height)+0.75rem)]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[600px] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-2xl overflow-hidden max-h-[calc(100dvh-var(--env-bar-height)-1rem)] flex flex-col pb-safe sm:pb-0"
      >
        {/* Scrollable whole profile container for true Facebook-style feel */}
        <div className="overflow-y-auto flex-1">
          {/* === COVER BANNER (Compact cover, zero empty header band) === */}
          <div className={`relative h-20 sm:h-24 bg-gradient-to-br ${coverGradient} overflow-hidden`}>
            <div
              className="absolute inset-0 opacity-[0.1]"
              style={{
                backgroundImage:
                  'radial-gradient(circle at 1px 1px, #ffffff 1px, transparent 0)',
                backgroundSize: '18px 18px',
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" />
            <div className="absolute top-2.5 left-3 inline-flex items-center gap-1.5 rounded-lg bg-black/35 backdrop-blur-sm border border-white/20 px-2.5 py-1 text-[11px] font-bold text-white">
              <Award className="w-3.5 h-3.5 text-[#FDBA74]" />
              <span>{bi('সদস্য প্রোফাইল', 'Member Profile')}</span>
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
            <div className="flex items-end justify-between gap-2 -mt-9 sm:-mt-10 mb-2.5">
              {userPhotoURL ? (
                <img
                  src={userPhotoURL}
                  alt={displayName}
                  className="w-[72px] h-[72px] sm:w-20 sm:h-20 rounded-full object-cover border-4 border-white dark:border-[#131F19] shadow-lg shrink-0 bg-[#EAF4EE]"
                />
              ) : (
                <div className="w-[72px] h-[72px] sm:w-20 sm:h-20 rounded-full bg-gradient-to-br from-[#0B5D3B] to-[#063D27] border-4 border-white dark:border-[#131F19] shadow-lg flex items-center justify-center text-white text-2xl sm:text-3xl font-extrabold shrink-0">
                  {initial}
                </div>
              )}

              <div className="flex items-center gap-1.5 pt-2 flex-wrap justify-end">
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

                {isSelf ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setPrivacyOpen((v) => !v);
                        setEditOpen(false);
                      }}
                      className={`min-h-[44px] min-w-[44px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        privacyOpen
                          ? 'bg-[#0B5D3B] text-white'
                          : 'bg-[#F2F4F2] dark:bg-[#1F2E26] hover:bg-[#E3E9E4] text-[#14201A] dark:text-[#EDF3EF]'
                      }`}
                      title={bi('প্রাইভেসি সেটিংস', 'Privacy controls')}
                      aria-label={bi('প্রাইভেসি সেটিংস', 'Privacy controls')}
                    >
                      <Lock className="w-4 h-4" />
                      <span className="hidden sm:inline">{bi('প্রাইভেসি', 'Privacy')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditOpen((v) => !v);
                        setPrivacyOpen(false);
                      }}
                      className={`min-h-[44px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        editOpen
                          ? 'bg-[#0B5D3B] text-white'
                          : 'bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] border border-[#0B5D3B]/20'
                      }`}
                    >
                      <Edit3 className="w-4 h-4" />
                      <span>{bi('এডিট', 'Edit')}</span>
                    </button>
                  </>
                ) : (
                  user?.uid && (
                    <button
                      type="button"
                      onClick={() => setReportOpen(true)}
                      aria-label={bi('রিপোর্ট', 'Report')}
                      className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-[#DC2626]/30 text-[#DC2626] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#311618] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Flag className="w-4 h-4" />
                      <span className="hidden sm:inline">{bi('রিপোর্ট', 'Report')}</span>
                    </button>
                  )
                )}
              </div>
            </div>

            {savedNotice && (
              <div className="mb-2.5 rounded-xl bg-[#EAF4EE] dark:bg-[#173025] border border-[#0B5D3B]/25 px-3 py-2 text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" />
                <span>{savedNotice}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="text-lg sm:text-xl font-extrabold text-[#14201A] dark:text-[#F0F5F2] tracking-tight">
                  {displayName}
                </h2>
                {resolvedVerified && (
                  <BadgeCheck
                    className="w-5 h-5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0"
                    aria-label={bi('যাচাইকৃত সদস্য', 'Verified member')}
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <PerformanceBadgeChip
                  badgeKey={resolvedBadgeKey}
                  managerReferenceCount={resolvedRefCount}
                />
                {resolvedHasMgr && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[#F2F4F2] dark:bg-[#1F2E26] border border-[#E3E9E4] dark:border-[#2A3D33] px-2 py-0.5 text-[11px] font-bold text-[#405248] dark:text-[#CFDAD3]">
                    <Building2 className="w-3 h-3" />
                    <span>{bi('ম্যানেজার অভিজ্ঞতা', 'Manager history')}</span>
                  </span>
                )}
              </div>

              {canShowArea && visibleArea && (
                <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{visibleArea}</span>
                </p>
              )}

              {canShowBio && custom.bio && (
                <p className="text-xs text-[#2D3E35] dark:text-[#CFDAD3] leading-relaxed pt-0.5">
                  {custom.bio}
                </p>
              )}
            </div>

            {/* === SELF EDIT PROFILE DRAWER === */}
            {isSelf && editOpen && (
              <form
                onSubmit={handleSaveEdit}
                className="mt-3 rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                    {bi('প্রোফাইল এডিট করুন', 'Edit profile')}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setEditOpen(false)}
                    className="text-xs font-semibold text-[#5B6B62] hover:underline cursor-pointer"
                  >
                    {bi('বন্ধ', 'Cancel')}
                  </button>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('নাম', 'Display name')}
                  </label>
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    maxLength={100}
                    className="w-full min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#2A3830] text-xs text-[#14201A] dark:text-[#F0F5F2] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('এলাকা / মেস ট্যাগ', 'Area / Mess label')}
                  </label>
                  <input
                    type="text"
                    value={draftArea}
                    onChange={(e) => setDraftArea(e.target.value)}
                    maxLength={60}
                    placeholder={bi('যেমন: মিরপুর ১০, ঢাকা', 'e.g. Mirpur 10, Dhaka')}
                    className="w-full min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#2A3830] text-xs text-[#14201A] dark:text-[#F0F5F2] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('সংক্ষিপ্ত পরিচিতি (বায়ো)', 'Bio')}
                  </label>
                  <textarea
                    value={draftBio}
                    onChange={(e) => setDraftBio(e.target.value)}
                    maxLength={180}
                    rows={2}
                    placeholder={bi(
                      'পড়াশোনা / চাকরি ও মেস সম্পর্কে সংক্ষেপে লিখুন...',
                      'Short intro about study, work, or mess preference...'
                    )}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#2A3830] text-xs text-[#14201A] dark:text-[#F0F5F2] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B] resize-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('কভার কালার', 'Cover theme')}
                  </span>
                  <div className="flex items-center gap-2">
                    {(Object.keys(PROFILE_COVER_GRADIENTS) as ProfileCoverTheme[]).map((theme) => (
                      <button
                        key={theme}
                        type="button"
                        onClick={() => setDraftCover(theme)}
                        className={`flex-1 min-h-[32px] rounded-lg bg-gradient-to-br ${PROFILE_COVER_GRADIENTS[theme].className} text-white text-[10px] font-bold cursor-pointer ${
                          draftCover === theme ? 'ring-2 ring-offset-2 ring-[#0B5D3B]' : 'opacity-80'
                        }`}
                      >
                        {lang === 'en'
                          ? PROFILE_COVER_GRADIENTS[theme].labelEn
                          : PROFILE_COVER_GRADIENTS[theme].labelBn}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingEdit}
                  className="w-full min-h-[40px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {savingEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{bi('পরিবর্তন সংরক্ষণ করুন', 'Save changes')}</span>
                </button>
              </form>
            )}

            {/* === SELF PRIVACY CONTROLS DRAWER === */}
            {isSelf && privacyOpen && (
              <div className="mt-3 rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2] flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    <span>{bi('প্রাইভেসি নিয়ন্ত্রণ', 'Privacy controls')}</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => setPrivacyOpen(false)}
                    className="text-xs font-semibold text-[#5B6B62] hover:underline cursor-pointer"
                  >
                    {bi('ঠিক আছে', 'Done')}
                  </button>
                </div>

                {(
                  [
                    {
                      key: 'showMetrics' as const,
                      label: bi('পারফরম্যান্স সংক্ষিপ্তসার দেখান', 'Show performance summary'),
                    },
                    {
                      key: 'showHistory' as const,
                      label: bi('ইতিহাস টাইমলাইন দেখান', 'Show history timeline'),
                    },
                    {
                      key: 'showArea' as const,
                      label: bi('এলাকা / মেস ট্যাগ দেখান', 'Show area / mess label'),
                    },
                    {
                      key: 'showBio' as const,
                      label: bi('বায়ো দেখান', 'Show bio'),
                    },
                  ] as const
                ).map((item) => {
                  const enabled = custom.privacy[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => togglePrivacy(item.key)}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] text-xs font-semibold text-[#14201A] dark:text-[#F0F5F2] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        {enabled ? (
                          <Eye className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5 text-[#8A9B91]" />
                        )}
                        <span>{item.label}</span>
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          enabled
                            ? 'bg-[#EAF4EE] text-[#0B5D3B] dark:bg-[#173025] dark:text-[#6EE7B7]'
                            : 'bg-[#EEF2EF] text-[#5B6B62] dark:bg-[#223029] dark:text-[#9CB0A5]'
                        }`}
                      >
                        {enabled ? bi('চালু', 'On') : bi('লুকানো', 'Hidden')}
                      </span>
                    </button>
                  );
                })}

                <p className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5] leading-relaxed">
                  {bi(
                    'ফোন নম্বর, সঠিক ঠিকানা ও ব্যক্তিগত লেনদেন সবসময় গোপন থাকে। এই পছন্দগুলো আপনার ব্রাউজারে সংরক্ষিত হয়।',
                    'Phone numbers, exact addresses, and private transactions always stay private. Preferences are stored on this device.'
                  )}
                </p>
              </div>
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

          {/* === TAB BODY === */}
          <div className="p-4 sm:p-5 space-y-4">
            {loading ? (
              <div className="py-10 flex items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#0B5D3B]" />
              </div>
            ) : (
              <>
                {activeTab === 'overview' && (
                  <>
                    {!canShowMetrics ? (
                      <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-5 text-center space-y-1.5">
                        <EyeOff className="w-6 h-6 mx-auto text-[#8A9B91]" />
                        <p className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                          {bi('পারফরম্যান্স মেট্রিক্স লুকানো আছে', 'Performance metrics hidden')}
                        </p>
                      </div>
                    ) : resolvedIsNew ? (
                      <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-5 text-center space-y-2">
                        <div className="w-11 h-11 mx-auto rounded-2xl bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center">
                          <Sparkles className="w-5 h-5" />
                        </div>
                        <p className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                          {bi('নতুন ব্যবহারকারী — আগের রেকর্ড নেই', 'New user — no prior record yet')}
                        </p>
                        <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                          {isSelf
                            ? bi(
                                'মেসে থাকার পর আপনার পেমেন্ট, ডিউটি, বাজার ও মিলের সংক্ষিপ্ত রিপোর্ট এখানে স্বয়ংক্রিয়ভাবে তৈরি হবে।',
                                'Your payment, duty, bazar, and meal stats build automatically once you have mess records.'
                              )
                            : bi(
                                'এই ব্যবহারকারীর এখনো যাচাইকৃত কোনো পাবলিক রেকর্ড নেই।',
                                'This member does not have a verified public record yet.'
                              )}
                        </p>
                      </div>
                    ) : (
                      <>
                        {/* Hero Trust Score Card */}
                        <div className="rounded-2xl bg-gradient-to-br from-[#F7F8F5] to-[#EAF4EE]/70 dark:from-[#0E1813] dark:to-[#13261D] border border-[#E3E9E4] dark:border-[#24372D] p-4 space-y-3">
                          <div className="flex items-center gap-4">
                            <PerformanceScoreRing
                              value={trustScore}
                              size={88}
                              strokeWidth={8}
                              label={bi('ট্রাস্ট স্কোর', 'Trust score')}
                            />
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="text-sm font-extrabold text-[#14201A] dark:text-[#F0F5F2] flex items-center gap-1.5">
                                <Award className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                                <span>{bi('পারফরম্যান্স ও বিশ্বাসযোগ্যতা', 'Performance & trust')}</span>
                              </div>
                              <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] leading-relaxed">
                                {getDepositPatternLabel(depositPattern, lang)}
                              </p>
                              <div className="flex items-center gap-2 text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                                <span>
                                  {bi(`${monthsStayed} মাস রেকর্ড`, `${monthsStayed} mo tracked`)}
                                </span>
                                <span>·</span>
                                <span>
                                  {bi(`${resolvedRefCount} রেফারেন্স`, `${resolvedRefCount} refs`)}
                                </span>
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => setShowFormula((v) => !v)}
                            className="text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline cursor-pointer"
                          >
                            {showFormula
                              ? bi('সূত্র লুকান', 'Hide formula')
                              : bi('স্কোর কীভাবে গণনা হয়?', 'How is trust calculated?')}
                          </button>

                          {showFormula && (
                            <ul className="space-y-1 text-[11px] text-[#405248] dark:text-[#B9C8BF] border-t border-[#E3E9E4] dark:border-[#24372D] pt-2.5 list-disc pl-4">
                              {getTrustFormulaLines(lang).map((line, i) => (
                                <li key={i}>{line}</li>
                              ))}
                            </ul>
                          )}
                        </div>

                        {/* 4 Real Record Tiles */}
                        <div className="grid grid-cols-2 gap-2.5 tabular-nums">
                          <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-1">
                            <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                              <Wallet className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                              <span>{bi('পেমেন্ট রেকর্ড', 'Payment record')}</span>
                            </div>
                            <div className="text-lg font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                              {depositPct != null ? `${depositPct}%` : '—'}
                            </div>
                            <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                              {bi('সময়মতো জমা', 'On-time deposit')}
                            </div>
                          </div>

                          <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-1">
                            <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                              <CalendarClock className="w-3.5 h-3.5 text-[#0EA5E9]" />
                              <span>{bi('ডিউটি রেকর্ড', 'Duty record')}</span>
                            </div>
                            <div className="text-lg font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                              {dutyPct != null ? `${dutyPct}%` : '—'}
                            </div>
                            <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                              {bi('দায়িত্ব পালন', 'Reliability')}
                            </div>
                          </div>

                          <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-1">
                            <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                              <ShoppingBasket className="w-3.5 h-3.5 text-[#F97316]" />
                              <span>{bi('বাজার রেকর্ড', 'Bazar record')}</span>
                            </div>
                            <div className="text-lg font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                              {bazarCount}
                            </div>
                            <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                              {bi('অনুমোদিত বাজার', 'Approved trips')}
                            </div>
                          </div>

                          <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-1">
                            <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                              <Utensils className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                              <span>{bi('গড় মিল/মাস', 'Avg meals/mo')}</span>
                            </div>
                            <div className="text-lg font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                              {avgMeals != null ? avgMeals : '—'}
                            </div>
                            <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                              {bi('মাসিক গড়', 'Monthly avg')}
                            </div>
                          </div>
                        </div>

                        {/* Visual Progress Breakdown */}
                        <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-4 space-y-3">
                          {performanceBars.map((bar) => {
                            const Icon = bar.icon;
                            return (
                              <div key={bar.label} className="space-y-1.5">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="font-semibold text-[#405248] dark:text-[#B9C8BF] inline-flex items-center gap-1.5">
                                    <Icon className="w-3.5 h-3.5 shrink-0 opacity-80" />
                                    <span>{bar.label}</span>
                                  </span>
                                  <span className="font-extrabold text-[#14201A] dark:text-[#F0F5F2] tabular-nums">
                                    {bar.value}
                                  </span>
                                </div>
                                <div className="h-2 rounded-full bg-[#E3E9E4] dark:bg-[#24372D] overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all duration-500 ${bar.color}`}
                                    style={{ width: `${bar.pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {isSelf && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              navigate('/app/my-history');
                            }}
                            className="w-full min-h-[44px] px-4 rounded-xl bg-[#EAF4EE] dark:bg-[#173025] border border-[#0B5D3B]/20 text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold flex items-center justify-between gap-2 whitespace-nowrap cursor-pointer hover:bg-[#D7ECE0] dark:hover:bg-[#1D3B2E] transition-colors"
                          >
                            <span className="truncate">
                              {bi('পূর্ণ রিপোর্ট ও সম্মতি ইতিহাস দেখুন', 'Open full report & consent history')}
                            </span>
                            <ChevronRight className="w-4 h-4 shrink-0" />
                          </button>
                        )}
                      </>
                    )}
                  </>
                )}

                {activeTab === 'posts' && (
                  <div className="space-y-3">
                    {authoredPosts.length === 0 ? (
                      <div className="py-10 text-center space-y-1.5">
                        <Layers className="w-7 h-7 mx-auto text-[#8A9B91]" />
                        <p className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                          {bi('কোনো পাবলিক পোস্ট নেই', 'No public posts yet')}
                        </p>
                      </div>
                    ) : (
                      authoredPosts.map((fp) => (
                        <div
                          key={fp.id}
                          className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-2"
                        >
                          <div className="flex items-center justify-between text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
                            <span className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                              {fp.type === 'looking'
                                ? bi('সিট খুঁজছেন', 'Looking for seat')
                                : fp.type === 'tips'
                                ? bi('টিপস', 'Tips')
                                : fp.type === 'mess_report'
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
                          {fp.photos && fp.photos.length > 0 && (
                            <img
                              src={fp.photos[0]}
                              alt=""
                              onClick={() => setLightboxUrl(fp.photos![0])}
                              className="w-full h-36 object-cover rounded-xl cursor-pointer"
                            />
                          )}
                        </div>
                      ))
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
                            <img
                              src={url}
                              alt=""
                              className="w-full h-full object-cover hover:scale-105 transition-transform duration-200"
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'history' && (
                  <div className="space-y-3">
                    {!canShowHistory ? (
                      <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-5 text-center space-y-1.5">
                        <EyeOff className="w-6 h-6 mx-auto text-[#8A9B91]" />
                        <p className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                          {bi('ইতিহাস টাইমলাইন লুকানো আছে', 'History timeline hidden')}
                        </p>
                      </div>
                    ) : isSelf && selfPrevMesses.length > 0 ? (
                      <div className="relative pl-5 space-y-3 before:content-[''] before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-[2px] before:bg-[#E3E9E4] dark:before:bg-[#24372D]">
                        {selfPrevMesses.map((pm, idx) => (
                          <div key={`${pm.messName}-${idx}`} className="relative">
                            <span
                              className={`absolute -left-5 top-1.5 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-[#131F19] ${
                                pm.status === 'active' ? 'bg-[#0B5D3B]' : 'bg-[#8A9B91]'
                              }`}
                            />
                            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2] truncate">
                                  {pm.messName}
                                </p>
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                                    pm.status === 'active'
                                      ? 'bg-[#EAF4EE] text-[#0B5D3B] dark:bg-[#173025] dark:text-[#6EE7B7]'
                                      : 'bg-[#EEF2EF] text-[#5B6B62] dark:bg-[#223029] dark:text-[#9CB0A5]'
                                  }`}
                                >
                                  {pm.status === 'active' ? bi('চলমান', 'Active') : bi('প্রাক্তন', 'Past')}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums">
                                {pm.area ? `${pm.area} · ` : ''}
                                {pm.joinDate} {pm.leaveDate ? `→ ${pm.leaveDate}` : `→ ${bi('বর্তমান', 'Present')}`} (
                                {pm.monthsStayed} {bi('মাস', 'mo')})
                              </p>
                              <p className="text-[10px] font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">
                                {pm.role === 'manager'
                                  ? bi('ম্যানেজার', 'Manager')
                                  : pm.role === 'co-manager'
                                  ? bi('কো-ম্যানেজার', 'Co-manager')
                                  : bi('সদস্য', 'Member')}{' '}
                                ·{' '}
                                {pm.settlementStatus === 'settled'
                                  ? bi('হিসাব পরিষ্কার', 'Settled')
                                  : pm.settlementStatus === 'due'
                                  ? bi('বকেয়া রয়েছে', 'Due')
                                  : bi('চলমান', 'Active')}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : resolvedIsNew ? (
                      <div className="py-10 text-center space-y-1.5">
                        <History className="w-7 h-7 mx-auto text-[#8A9B91]" />
                        <p className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                          {bi('এখনো কোনো ইতিহাস রেকর্ড হয়নি', 'No history timeline yet')}
                        </p>
                      </div>
                    ) : (
                      /* Public privacy-safe verified milestone timeline */
                      <div className="relative pl-5 space-y-3 before:content-[''] before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-[2px] before:bg-[#E3E9E4] dark:before:bg-[#24372D]">
                        <div className="relative">
                          <span className="absolute -left-5 top-1.5 w-3.5 h-3.5 rounded-full bg-[#0B5D3B] border-2 border-white dark:border-[#131F19]" />
                          <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3">
                            <p className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2] flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                              <span>
                                {bi(
                                  `${monthsStayed} মাস যাচাইকৃত অবস্থান`,
                                  `${monthsStayed} months recorded tenure`
                                )}
                              </span>
                            </p>
                            <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] mt-0.5">
                              {bi(
                                'গোপনীয়তার জন্য ব্যক্তিগত মেসের নাম ও ঠিকানা প্রকাশ করা হয় না।',
                                'Past mess names and addresses stay private.'
                              )}
                            </p>
                          </div>
                        </div>

                        {resolvedRefCount > 0 && (
                          <div className="relative">
                            <span className="absolute -left-5 top-1.5 w-3.5 h-3.5 rounded-full bg-[#F97316] border-2 border-white dark:border-[#131F19]" />
                            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3">
                              <p className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                                {bi(
                                  `${resolvedRefCount} জন ম্যানেজারের নিশ্চিত রেফারেন্স`,
                                  `${resolvedRefCount} confirmed manager reference${resolvedRefCount === 1 ? '' : 's'}`
                                )}
                              </p>
                              <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] mt-0.5">
                                {bi(
                                  'পূর্ববর্তী মেস ম্যানেজারদের এক-ট্যাপ নিশ্চিতকরণ।',
                                  'One-tap verifications from previous mess managers.'
                                )}
                              </p>
                            </div>
                          </div>
                        )}

                        {resolvedHasMgr && (
                          <div className="relative">
                            <span className="absolute -left-5 top-1.5 w-3.5 h-3.5 rounded-full bg-[#0EA5E9] border-2 border-white dark:border-[#131F19]" />
                            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3">
                              <p className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                                {bi('মেস ম্যানেজার অভিজ্ঞতা', 'Mess manager leadership')}
                              </p>
                              <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] mt-0.5">
                                {bi(
                                  'সিস্টেমে মেস পরিচালনার বাস্তব রেকর্ড রয়েছে।',
                                  'Verified record of managing a mess in MessFamily.'
                                )}
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {/* Strict Privacy Guarantee */}
            <div className="rounded-2xl bg-[#EAF4EE]/70 dark:bg-[#143023]/60 border border-[#0B5D3B]/20 p-3 text-[11px] text-[#0B5D3B] dark:text-[#A7F3D0] flex items-start gap-2">
              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                {isSelf
                  ? bi(
                      'বিস্তারিত লেনদেন শুধু আপনি এবং আপনার সম্মতিতে আমন্ত্রণকারী মেস ম্যানেজার দেখতে পারবেন।',
                      'Detailed transactions are visible only to you and an inviting manager after consent.'
                    )
                  : bi(
                      'ফোন নম্বর, সঠিক ঠিকানা ও ব্যক্তিগত লেনদেনের বিস্তারিত কখনো পাবলিক প্রোফাইলে প্রকাশ হয় না।',
                      'Phone numbers, exact addresses, and private transactions are never shown publicly.'
                    )}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Report Modal */}
      {reportOpen && user?.uid && (
        <ModerationReportModal
          target={{
            targetType: 'user',
            targetId: userId,
            messId: 'feed',
            messName: displayName,
            postArea: 'বাংলাদেশ',
            label: displayName,
          }}
          reporterUid={user.uid}
          reporterName={user.displayName || 'ব্যবহারকারী'}
          onClose={() => setReportOpen(false)}
        />
      )}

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
