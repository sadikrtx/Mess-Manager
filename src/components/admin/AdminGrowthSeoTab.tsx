import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  Globe,
  Link2,
  Loader2,
  MapPin,
  Megaphone,
  Pencil,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { AdminPageHeader } from './AdminPageHeader';
import { BrandLogoSlotCard } from './BrandLogoSlotCard';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import type { PlatformAdminRole } from '../../lib/adminConfig';
import {
  canPerformManagerAdminAction,
} from '../../lib/adminEngine';
import {
  adminToggleMessVerified,
  fetchAllAdminUsersAndMesses,
  type AdminMessSummary,
  type AdminUserSummary,
} from '../../lib/adminService';
import {
  AREA_DIRECTORY,
  getAreaLabel,
  isLivePublicPost,
  matchesAreaEntry,
} from '../../lib/areaDiscoveryEngine';
import {
  aggregateGrowthEvents,
  buildPublicSitemapEntries,
  DEFAULT_SEO_SETTINGS,
  evaluateGrowthVerifyEligibility,
  generateRobotsTxt,
  generateSitemapXml,
  getAreaDirectoryMatch,
  getAreaOverride,
  isAreaPageEnabled,
  isValidSafeHttpsUrl,
  scoreToLetQuality,
  type AreaSeoOverride,
  type GrowthEventRecord,
  type GrowthVerifyEligibility,
  type ReferralRecord,
  type SeoSettings,
} from '../../lib/growthSeoEngine';
import {
  fetchAllReferralsAdmin,
  fetchGrowthEventsAdmin,
  fetchSeoConfigAdmin,
  saveSeoConfigAdmin,
} from '../../lib/growthSeoService';
import type { ToLetPost } from '../../lib/toLetEngine';
import { fetchAllToLetPostsForAdmin } from '../../lib/toLetService';

type GrowthSubTab =
  | 'seo'
  | 'crawlers'
  | 'areas'
  | 'analytics'
  | 'referrals'
  | 'verified'
  | 'quality';

interface AdminGrowthSeoTabProps {
  actorEmail: string;
  adminRole: PlatformAdminRole;
  onOpenUser: (uid: string) => void;
  onBroadcastMess: (messId: string, title: string, body: string) => void;
}

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function formatDateTime(ms: number | null | undefined): string {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return '—';
  }
}

export const AdminGrowthSeoTab: React.FC<AdminGrowthSeoTabProps> = ({
  actorEmail,
  adminRole,
  onOpenUser,
  onBroadcastMess,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();

  const isSuperAdmin = adminRole === 'super_admin';
  const canBroadcast = canPerformManagerAdminAction(adminRole);

  const [subTab, setSubTab] = useState<GrowthSubTab>('seo');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Saved + editable SEO state
  const [seo, setSeo] = useState<SeoSettings>({ ...DEFAULT_SEO_SETTINGS, areas: {} });
  const [draftTitle, setDraftTitle] = useState(DEFAULT_SEO_SETTINGS.siteTitle);
  const [draftDesc, setDraftDesc] = useState(DEFAULT_SEO_SETTINGS.metaDescription);
  const [draftOgTitle, setDraftOgTitle] = useState(DEFAULT_SEO_SETTINGS.ogTitle);
  const [draftOgDesc, setDraftOgDesc] = useState(DEFAULT_SEO_SETTINGS.ogDescription);
  const [draftOgImage, setDraftOgImage] = useState('');
  const [draftKeywords, setDraftKeywords] = useState(DEFAULT_SEO_SETTINGS.keywords);
  const [savingSeo, setSavingSeo] = useState(false);

  // Real platform data
  const [messes, setMesses] = useState<AdminMessSummary[]>([]);
  const [usersById, setUsersById] = useState<Map<string, AdminUserSummary>>(new Map());
  const [posts, setPosts] = useState<ToLetPost[]>([]);
  const [events, setEvents] = useState<GrowthEventRecord[]>([]);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);

  // Area modal
  const [editingAreaSlug, setEditingAreaSlug] = useState<string | null>(null);
  const [areaDraftTitle, setAreaDraftTitle] = useState('');
  const [areaDraftDesc, setAreaDraftDesc] = useState('');
  const [areaDraftEnabled, setAreaDraftEnabled] = useState(true);
  const [savingArea, setSavingArea] = useState(false);

  // Crawlers
  const [copiedCrawler, setCopiedCrawler] = useState<'robots' | 'sitemap' | null>(null);
  const [previewCrawler, setPreviewCrawler] = useState<'robots' | 'sitemap'>('sitemap');

  // Analytics
  const [rangeDays, setRangeDays] = useState<7 | 30>(7);

  // Verified mess modal
  const [verifyModal, setVerifyModal] = useState<{
    mess: AdminMessSummary;
    targetVerified: boolean;
    eligibility: GrowthVerifyEligibility;
  } | null>(null);
  const [verifyReason, setVerifyReason] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  // Quality score filter
  const [qualityFilter, setQualityFilter] = useState<'all' | 'low'>('all');

  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin.replace(/\/+$/, '')
      : 'https://messfamily.web.app';

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [seoRes, directoryRes, postsRes, eventsRes, refsRes] = await Promise.all([
        fetchSeoConfigAdmin(),
        fetchAllAdminUsersAndMesses(),
        fetchAllToLetPostsForAdmin().catch(() => [] as ToLetPost[]),
        fetchGrowthEventsAdmin(1500).catch(() => [] as GrowthEventRecord[]),
        fetchAllReferralsAdmin(500).catch(() => [] as ReferralRecord[]),
      ]);
      setSeo(seoRes);
      setDraftTitle(seoRes.siteTitle);
      setDraftDesc(seoRes.metaDescription);
      setDraftOgTitle(seoRes.ogTitle);
      setDraftOgDesc(seoRes.ogDescription);
      setDraftOgImage(seoRes.ogImage);
      setDraftKeywords(seoRes.keywords);
      setMesses(directoryRes.messes);
      setUsersById(directoryRes.usersById);
      setPosts(postsRes);
      setEvents(eventsRes);
      setReferrals(refsRes);
    } catch (err) {
      console.error('Growth/SEO load failed:', err);
      setLoadError(
        bn
          ? 'গ্রোথ ও SEO তথ্য লোড করা যায়নি। পুনরায় চেষ্টা করুন।'
          : 'Could not load Growth & SEO data. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  }, [bn]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Save global SEO settings
  const handleSaveGlobalSeo = async () => {
    if (!isSuperAdmin || savingSeo) return;
    const cleanImg = draftOgImage.trim();
    if (cleanImg && !isValidSafeHttpsUrl(cleanImg)) {
      showToast(
        bn
          ? 'OG Image অবশ্যই https:// লিংক হতে হবে।'
          : 'OG Image must be a valid https:// URL.',
        'error'
      );
      return;
    }
    setSavingSeo(true);
    try {
      await saveSeoConfigAdmin({
        siteTitle: draftTitle,
        metaDescription: draftDesc,
        ogTitle: draftOgTitle,
        ogDescription: draftOgDesc,
        ogImage: cleanImg,
        keywords: draftKeywords,
        areas: seo.areas,
        actorEmail,
      });
      setSeo((prev) => ({
        ...prev,
        siteTitle: draftTitle.trim() || DEFAULT_SEO_SETTINGS.siteTitle,
        metaDescription: draftDesc.trim() || DEFAULT_SEO_SETTINGS.metaDescription,
        ogTitle: draftOgTitle.trim() || DEFAULT_SEO_SETTINGS.ogTitle,
        ogDescription: draftOgDesc.trim() || DEFAULT_SEO_SETTINGS.ogDescription,
        ogImage: cleanImg,
        keywords: draftKeywords.trim(),
        updatedByEmail: actorEmail,
        updatedAtMs: Date.now(),
      }));
      showToast(bn ? 'SEO সেটিংস সংরক্ষণ করা হয়েছে।' : 'SEO settings saved.');
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : bn
            ? 'SEO সেটিংস সংরক্ষণ করা যায়নি।'
            : 'Could not save SEO settings.',
        'error'
      );
    } finally {
      setSavingSeo(false);
    }
  };

  // Toggle area page ON/OFF
  const handleQuickToggleArea = async (slug: string, nextEnabled: boolean) => {
    if (!isSuperAdmin) return;
    const cur = getAreaOverride(seo, slug);
    const nextAreas = {
      ...seo.areas,
      [slug]: { ...cur, enabled: nextEnabled },
    };
    try {
      await saveSeoConfigAdmin({
        siteTitle: seo.siteTitle,
        metaDescription: seo.metaDescription,
        ogTitle: seo.ogTitle,
        ogDescription: seo.ogDescription,
        ogImage: seo.ogImage,
        keywords: seo.keywords,
        areas: nextAreas,
        actorEmail,
        reason: `Area page ${slug} ${nextEnabled ? 'enabled' : 'disabled'}`,
      });
      setSeo((prev) => ({ ...prev, areas: nextAreas, updatedAtMs: Date.now() }));
      showToast(
        nextEnabled
          ? bn
            ? 'এলাকা পেজ চালু করা হয়েছে।'
            : 'Area page enabled.'
          : bn
            ? 'এলাকা পেজ বন্ধ করা হয়েছে।'
            : 'Area page disabled.'
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : bn
            ? 'পরিবর্তন সংরক্ষণ করা যায়নি।'
            : 'Could not update area toggle.',
        'error'
      );
    }
  };

  const openAreaEditor = (slug: string) => {
    const ov = getAreaOverride(seo, slug);
    setEditingAreaSlug(slug);
    setAreaDraftTitle(ov.seoTitle);
    setAreaDraftDesc(ov.seoDescription);
    setAreaDraftEnabled(ov.enabled);
  };

  const handleSaveAreaModal = async () => {
    if (!editingAreaSlug || !isSuperAdmin || savingArea) return;
    setSavingArea(true);
    const nextAreas = {
      ...seo.areas,
      [editingAreaSlug]: {
        enabled: areaDraftEnabled,
        seoTitle: areaDraftTitle.trim().slice(0, 120),
        seoDescription: areaDraftDesc.trim().slice(0, 260),
      },
    };
    try {
      await saveSeoConfigAdmin({
        siteTitle: seo.siteTitle,
        metaDescription: seo.metaDescription,
        ogTitle: seo.ogTitle,
        ogDescription: seo.ogDescription,
        ogImage: seo.ogImage,
        keywords: seo.keywords,
        areas: nextAreas,
        actorEmail,
        reason: `Area SEO updated: ${editingAreaSlug}`,
      });
      setSeo((prev) => ({ ...prev, areas: nextAreas, updatedAtMs: Date.now() }));
      setEditingAreaSlug(null);
      showToast(bn ? 'এলাকার SEO সংরক্ষণ করা হয়েছে।' : 'Area SEO saved.');
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : bn
            ? 'এলাকার SEO সংরক্ষণ করা যায়নি।'
            : 'Could not save area SEO.',
        'error'
      );
    } finally {
      setSavingArea(false);
    }
  };

  // Computed real crawler files
  const robotsTxt = useMemo(() => generateRobotsTxt(origin), [origin]);
  const sitemapEntries = useMemo(
    () => buildPublicSitemapEntries({ origin, seo, posts }),
    [origin, seo, posts]
  );
  const sitemapXml = useMemo(() => generateSitemapXml(sitemapEntries), [sitemapEntries]);

  const handleCopyCrawler = async (kind: 'robots' | 'sitemap') => {
    const text = kind === 'robots' ? robotsTxt : sitemapXml;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCrawler(kind);
      showToast(
        kind === 'robots'
          ? bn
            ? 'robots.txt কপি হয়েছে।'
            : 'robots.txt copied.'
          : bn
            ? 'sitemap.xml কপি হয়েছে।'
            : 'sitemap.xml copied.'
      );
      window.setTimeout(() => setCopiedCrawler(null), 2000);
    } catch {
      showToast(bn ? 'কপি করা যায়নি।' : 'Could not copy.', 'error');
    }
  };

  // Area stats from real messes & live public posts
  const areaRows = useMemo(() => {
    const livePosts = posts.filter((p) => isLivePublicPost(p));
    return AREA_DIRECTORY.map((area) => {
      const messCount = messes.filter((m) => getAreaDirectoryMatch(area, m.area || '')).length;
      const matchingPosts = livePosts.filter((p) => matchesAreaEntry(p.area, area));
      const seatCount = matchingPosts.reduce(
        (acc, p) => acc + Math.max(0, Math.floor(p.seatsRemaining || 0)),
        0
      );
      const ov = getAreaOverride(seo, area.slug);
      return {
        area,
        messCount,
        postCount: matchingPosts.length,
        seatCount,
        enabled: isAreaPageEnabled(seo, area.slug),
        hasCustomSeo: Boolean(ov.seoTitle || ov.seoDescription),
      };
    });
  }, [messes, posts, seo]);

  // Landing analytics summary
  const analytics = useMemo(
    () => aggregateGrowthEvents(events, rangeDays),
    [events, rangeDays]
  );
  const maxDailyTotal = useMemo(() => {
    let m = 0;
    for (const d of analytics.dailySeries) {
      const sum = d.visits + d.signups + d.seatViews + d.enquiries;
      if (sum > m) m = sum;
    }
    return Math.max(m, 1);
  }, [analytics.dailySeries]);

  // Referrals summary
  const referralSummary = useMemo(() => {
    const attributed = referrals.filter((r) => Boolean(r.referrerUid));
    const counts = new Map<string, number>();
    for (const r of attributed) {
      if (r.referrerUid) {
        counts.set(r.referrerUid, (counts.get(r.referrerUid) ?? 0) + 1);
      }
    }
    const topReferrers = Array.from(counts.entries())
      .map(([uid, count]) => ({
        uid,
        name: usersById.get(uid)?.name || `${uid.slice(0, 8)}…`,
        count,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);
    const recentAttributed = [...attributed]
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 20);
    return {
      totalProfiles: referrals.length,
      totalAttributed: attributed.length,
      topReferrers,
      recentAttributed,
    };
  }, [referrals, usersById]);

  // Verified mess eligibility rows
  const verifyRows = useMemo(() => {
    return messes.map((m) => {
      const manager = usersById.get(m.createdBy);
      const eligibility = evaluateGrowthVerifyEligibility({
        deactivated: m.deactivated,
        closed: m.closed,
        managerPhoneVerified: Boolean(manager?.phoneVerified),
        managerEmail: m.managerEmail || manager?.email || null,
        lastActivityMs: m.lastActivityAtMs ?? m.managerLastActiveAtMs ?? null,
        hasAnyEntries: Boolean(m.lastActivityAtMs),
      });
      return { mess: m, eligibility };
    });
  }, [messes, usersById]);

  const handleConfirmVerify = async () => {
    if (!verifyModal || verifyBusy) return;
    const cleanReason = verifyReason.trim();
    if (cleanReason.length < 3) {
      setVerifyError(
        bn ? 'কমপক্ষে ৩ অক্ষরের কারণ লিখুন।' : 'Please enter a reason (min 3 chars).'
      );
      return;
    }
    setVerifyBusy(true);
    setVerifyError(null);
    try {
      await adminToggleMessVerified({
        mess: {
          id: verifyModal.mess.id,
          name: verifyModal.mess.name,
          area: verifyModal.mess.area,
        },
        verified: verifyModal.targetVerified,
        reason: cleanReason,
        adminEmail: actorEmail,
        eligibilityCheck: verifyModal.targetVerified
          ? {
              eligible: verifyModal.eligibility.eligible,
              blockingReasonsBn: verifyModal.eligibility.blockingReasonsBn,
            }
          : undefined,
      });
      setMesses((prev) =>
        prev.map((m) =>
          m.id === verifyModal.mess.id
            ? {
                ...m,
                verified: verifyModal.targetVerified,
                verifiedReason: cleanReason,
              }
            : m
        )
      );
      setVerifyModal(null);
      setVerifyReason('');
      showToast(
        verifyModal.targetVerified
          ? bn
            ? 'মেসটি যাচাইকৃত হিসেবে চিহ্নিত হয়েছে।'
            : 'Mess marked as verified.'
          : bn
            ? 'যাচাইকৃত ব্যাজ বাতিল করা হয়েছে।'
            : 'Verified badge revoked.'
      );
    } catch (err) {
      setVerifyError(
        err instanceof Error
          ? err.message
          : bn
            ? 'আপডেট করা যায়নি।'
            : 'Could not update verification status.'
      );
    } finally {
      setVerifyBusy(false);
    }
  };

  // Quality scored seat posts
  const qualityRows = useMemo(() => {
    const activePosts = posts.filter((p) => p.status === 'published' || p.status === 'paused');
    const scored = activePosts.map((post) => ({
      post,
      quality: scoreToLetQuality(post),
    }));
    scored.sort((a, b) => a.quality.score - b.quality.score);
    return scored;
  }, [posts]);

  const visibleQualityRows = useMemo(() => {
    if (qualityFilter === 'low') {
      return qualityRows.filter((r) => r.quality.score < 60);
    }
    return qualityRows;
  }, [qualityRows, qualityFilter]);

  const lowQualityCount = useMemo(
    () => qualityRows.filter((r) => r.quality.score < 60).length,
    [qualityRows]
  );

  const subTabs: Array<{
    id: GrowthSubTab;
    labelBn: string;
    labelEn: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'seo', labelBn: 'SEO সেটিংস', labelEn: 'SEO Settings', icon: Globe },
    { id: 'crawlers', labelBn: 'ক্রলার ফাইল', labelEn: 'Crawlers', icon: FileCode2 },
    { id: 'areas', labelBn: 'এলাকা পেজ', labelEn: 'Area Pages', icon: MapPin },
    { id: 'analytics', labelBn: 'ল্যান্ডিং অ্যানালিটিক্স', labelEn: 'Analytics', icon: BarChart3 },
    { id: 'referrals', labelBn: 'রেফারেল', labelEn: 'Referrals', icon: Link2 },
    { id: 'verified', labelBn: 'ভেরিফায়েড প্রোগ্রাম', labelEn: 'Verified Mess', icon: BadgeCheck },
    {
      id: 'quality',
      labelBn: 'টু-লেট কোয়ালিটি',
      labelEn: 'Quality Score',
      icon: Sparkles,
      badge: lowQualityCount > 0 ? lowQualityCount : undefined,
    },
  ];

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={bn ? 'গ্রোথ ও SEO' : 'Growth & SEO'}
        subtitle={
          bn
            ? 'সার্চ ইঞ্জিন মেটা, সাইটম্যাপ, এলাকা পেজ, ল্যান্ডিং ট্রাফিক, রেফারেল ও পোস্টের মান নিয়ন্ত্রণ'
            : 'Manage SEO metadata, crawler files, area pages, landing metrics, referrals, verification, and post quality'
        }
        actions={
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="min-h-[42px] px-3.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
          </button>
        }
      />

      {/* Sticky Scrollable Sub-Nav Chips */}
      <div className="sticky top-[calc(var(--env-bar-height)+3.5rem)] lg:top-[var(--env-bar-height)] z-20 -mx-4 px-4 sm:mx-0 sm:px-0 py-2 bg-[#F7F8F5]/95 dark:bg-[#0D1612]/95 backdrop-blur flex gap-2 overflow-x-auto no-scrollbar">
        {subTabs.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`min-h-[42px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0B5D3B] text-white shadow-sm'
                  : 'bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] text-[#14201A] dark:text-[#ECF3EE] hover:border-[#0B5D3B]/40'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{bn ? t.labelBn : t.labelEn}</span>
              {typeof t.badge === 'number' && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                    active ? 'bg-[#F97316] text-white' : 'bg-[#FFF7ED] text-[#C2410C]'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-2xl bg-[#FEF2F2] dark:bg-[#311618] border border-[#DC2626]/30 p-4 text-sm font-semibold text-[#991B1B] dark:text-[#FCA5A5] flex items-center justify-between gap-3"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="min-h-[38px] px-3 rounded-xl bg-[#DC2626] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
          >
            {bn ? 'আবার চেষ্টা' : 'Retry'}
          </button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((k) => (
            <div
              key={k}
              className="h-36 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse"
            />
          ))}
        </div>
      ) : (
        <>
          {/* ================================================================
              1. SEO SETTINGS + LIVE GOOGLE & FACEBOOK PREVIEW
          ================================================================ */}
          {subTab === 'seo' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                      {bn ? 'গ্লোবাল SEO সেটিংস' : 'Global SEO Settings'}
                    </h2>
                    <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                      {bn
                        ? 'ল্যান্ডিং ও পাবলিক পেজে স্বয়ংক্রিয়ভাবে প্রয়োগ হয়। শুধু সুপার অ্যাডমিন সংরক্ষণ করতে পারবেন।'
                        : 'Applied live to landing and public pages. Editable by Super Admin only.'}
                    </p>
                  </div>
                  {seo.updatedAtMs && (
                    <span className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                      {bn ? 'আপডেট:' : 'Updated:'} {formatDateTime(seo.updatedAtMs)}
                    </span>
                  )}
                </div>

                {!isSuperAdmin && (
                  <div className="rounded-xl bg-[#FFFBEB] dark:bg-[#2A200E] border border-[#D97706]/30 px-3.5 py-2.5 text-xs font-semibold text-[#92400E] dark:text-[#FCD34D]">
                    {bn
                      ? 'আপনি শুধু দেখতে পারবেন — SEO সেটিংস পরিবর্তন করতে সুপার অ্যাডমিন অ্যাক্সেস প্রয়োজন।'
                      : 'Read-only view — Super Admin role is required to edit global SEO settings.'}
                  </div>
                )}

                <div className="space-y-3.5">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                      {bn ? 'সাইট টাইটেল (Site Title)' : 'Site Title'}{' '}
                      <span className="font-normal text-[#5B6B62] tabular-nums">
                        ({draftTitle.length}/120)
                      </span>
                    </span>
                    <input
                      type="text"
                      maxLength={120}
                      disabled={!isSuperAdmin}
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-sm text-[#14201A] dark:text-[#ECF3EE] disabled:opacity-60 focus:border-[#0B5D3B] focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                      {bn ? 'মেটা বিবরণ (Meta Description)' : 'Meta Description'}{' '}
                      <span className="font-normal text-[#5B6B62] tabular-nums">
                        ({draftDesc.length}/260)
                      </span>
                    </span>
                    <textarea
                      rows={3}
                      maxLength={260}
                      disabled={!isSuperAdmin}
                      value={draftDesc}
                      onChange={(e) => setDraftDesc(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-sm text-[#14201A] dark:text-[#ECF3EE] disabled:opacity-60 focus:border-[#0B5D3B] focus:outline-none"
                    />
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                        {bn ? 'OG টাইটেল (Facebook/Social)' : 'OG Title'}
                      </span>
                      <input
                        type="text"
                        maxLength={120}
                        disabled={!isSuperAdmin}
                        value={draftOgTitle}
                        onChange={(e) => setDraftOgTitle(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-sm text-[#14201A] dark:text-[#ECF3EE] disabled:opacity-60 focus:border-[#0B5D3B] focus:outline-none"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                        {bn ? 'OG ইমেজ URL (https://)' : 'OG Image URL (https://)'}
                      </span>
                      <input
                        type="url"
                        maxLength={500}
                        disabled={!isSuperAdmin}
                        placeholder="https://..."
                        value={draftOgImage}
                        onChange={(e) => setDraftOgImage(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-sm text-[#14201A] dark:text-[#ECF3EE] disabled:opacity-60 focus:border-[#0B5D3B] focus:outline-none"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                      {bn ? 'OG বিবরণ (Social Share Description)' : 'OG Description'}
                    </span>
                    <textarea
                      rows={2}
                      maxLength={260}
                      disabled={!isSuperAdmin}
                      value={draftOgDesc}
                      onChange={(e) => setDraftOgDesc(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-sm text-[#14201A] dark:text-[#ECF3EE] disabled:opacity-60 focus:border-[#0B5D3B] focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                      {bn ? 'কীওয়ার্ড (কমা দিয়ে আলাদা করুন)' : 'Keywords (comma-separated)'}
                    </span>
                    <input
                      type="text"
                      maxLength={320}
                      disabled={!isSuperAdmin}
                      value={draftKeywords}
                      onChange={(e) => setDraftKeywords(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-sm text-[#14201A] dark:text-[#ECF3EE] disabled:opacity-60 focus:border-[#0B5D3B] focus:outline-none"
                    />
                  </label>

                  {isSuperAdmin && (
                    <div className="pt-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => void handleSaveGlobalSeo()}
                        disabled={savingSeo}
                        className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
                      >
                        {savingSeo ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Save className="w-4 h-4" />
                        )}
                        <span>{bn ? 'SEO সংরক্ষণ করুন' : 'Save SEO Settings'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Live Preview Cards */}
              <div className="lg:col-span-5 space-y-4">
                {/* Google Search Preview */}
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0]">
                    <Search className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    <span>{bn ? 'Google সার্চ প্রিভিউ' : 'Google Search Preview'}</span>
                  </div>
                  <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-1">
                    <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] truncate">
                      {origin}
                    </div>
                    <div className="text-base font-semibold text-[#1A0DAB] dark:text-[#93C5FD] leading-snug line-clamp-2">
                      {draftTitle.trim() || DEFAULT_SEO_SETTINGS.siteTitle}
                    </div>
                    <p className="text-xs text-[#4D5156] dark:text-[#CBD5E1] leading-relaxed line-clamp-3">
                      {draftDesc.trim() || DEFAULT_SEO_SETTINGS.metaDescription}
                    </p>
                  </div>
                </div>

                {/* Facebook / Social Share Preview */}
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0]">
                    <Globe className="w-4 h-4 text-[#F97316]" />
                    <span>{bn ? 'Facebook শেয়ার প্রিভিউ' : 'Facebook Share Preview'}</span>
                  </div>
                  <div className="rounded-xl overflow-hidden border border-[#E3E9E4] dark:border-[#24372E] bg-[#F2F3F5] dark:bg-[#0D1612]">
                    {draftOgImage.trim().startsWith('https://') ? (
                      <div className="aspect-[1.91/1] w-full bg-[#EAF4EE] dark:bg-[#1B2C24] overflow-hidden">
                        <img
                          src={draftOgImage.trim()}
                          alt="OG Preview"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="aspect-[1.91/1] w-full bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white flex flex-col items-center justify-center p-4 text-center">
                        <span className="text-lg font-bold tracking-tight">মেস ফ্যামিলি · MessFamily</span>
                        <span className="text-xs text-white/75 mt-1">
                          {bn ? 'কোনো OG ইমেজ URL দেওয়া হয়নি' : 'No OG image URL set'}
                        </span>
                      </div>
                    )}
                    <div className="p-3.5 space-y-0.5 bg-white dark:bg-[#13201A] border-t border-[#E3E9E4] dark:border-[#24372E]">
                      <div className="text-[10px] uppercase tracking-wider text-[#5B6B62] dark:text-[#98ABA0] truncate">
                        {origin.replace(/^https?:\/\//, '')}
                      </div>
                      <div className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] line-clamp-1">
                        {draftOgTitle.trim() || draftTitle.trim() || DEFAULT_SEO_SETTINGS.ogTitle}
                      </div>
                      <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] line-clamp-2">
                        {draftOgDesc.trim() || draftDesc.trim() || DEFAULT_SEO_SETTINGS.ogDescription}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Owner Brand Logo Upload Slot */}
                <BrandLogoSlotCard bn={bn} canEdit={isSuperAdmin} />
              </div>
            </div>
          )}

          {/* ================================================================
              2. CRAWLER FILES (robots.txt & sitemap.xml)
          ================================================================ */}
          {subTab === 'crawlers' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                        robots.txt
                      </h2>
                      <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn
                          ? 'পাবলিক পেজ অনুমতি দেয়, /app ও /admin ব্লক করে।'
                          : 'Allows public discovery routes; blocks /app, /admin, /join, and /api.'}
                      </p>
                    </div>
                    <a
                      href="/robots.txt"
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[38px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{bn ? 'খুলুন' : 'Open'}</span>
                    </a>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewCrawler('robots')}
                      className="min-h-[42px] px-3.5 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#063D27] dark:text-[#A7F3D0] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Eye className="w-4 h-4" />
                      <span>{bn ? 'দেখুন' : 'View'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyCrawler('robots')}
                      className="min-h-[42px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      {copiedCrawler === 'robots' ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                      <span>{bn ? 'কপি করুন' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile('robots.txt', robotsTxt, 'text/plain;charset=utf-8')
                      }
                      className="min-h-[42px] px-3.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>{bn ? 'ডাউনলোড' : 'Download'}</span>
                    </button>
                  </div>
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                        sitemap.xml
                      </h2>
                      <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                        {bn
                          ? `${sitemapEntries.length}টি পাবলিক URL (প্রাইভেট মেস ডেটা কখনো নেই)`
                          : `${sitemapEntries.length} strictly public URLs (never private mess data)`}
                      </p>
                    </div>
                    <a
                      href="/sitemap.xml"
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[38px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{bn ? 'খুলুন' : 'Open'}</span>
                    </a>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewCrawler('sitemap')}
                      className="min-h-[42px] px-3.5 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#063D27] dark:text-[#A7F3D0] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Eye className="w-4 h-4" />
                      <span>{bn ? 'দেখুন' : 'View'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyCrawler('sitemap')}
                      className="min-h-[42px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      {copiedCrawler === 'sitemap' ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                      <span>{bn ? 'কপি করুন' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          'sitemap.xml',
                          sitemapXml,
                          'application/xml;charset=utf-8'
                        )
                      }
                      className="min-h-[42px] px-3.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>{bn ? 'ডাউনলোড' : 'Download'}</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-[#0D1612] text-[#D1FAE5] border border-[#24372E] p-4 space-y-2">
                <div className="text-xs font-bold text-[#FDBA74] uppercase tracking-wider">
                  {previewCrawler === 'robots' ? 'robots.txt' : 'sitemap.xml'}
                </div>
                <pre className="text-[11px] leading-relaxed font-mono overflow-x-auto max-h-96 whitespace-pre">
                  {previewCrawler === 'robots' ? robotsTxt : sitemapXml}
                </pre>
              </div>
            </div>
          )}

          {/* ================================================================
              3. AREA PAGES MANAGER
          ================================================================ */}
          {subTab === 'areas' && (
            <div className="space-y-4">
              {/* Desktop sticky table */}
              <div className="hidden md:block rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft overflow-hidden">
                <div className="overflow-x-auto max-h-[68vh]">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-[#F7F8F5] dark:bg-[#0D1612] border-b border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62] dark:text-[#98ABA0]">
                      <tr>
                        <th className="px-4 py-3 font-bold">{bn ? 'এলাকা' : 'Area'}</th>
                        <th className="px-4 py-3 font-bold">{bn ? 'শহর' : 'City'}</th>
                        <th className="px-4 py-3 font-bold text-right">{bn ? 'মেস' : 'Messes'}</th>
                        <th className="px-4 py-3 font-bold text-right">{bn ? 'পাবলিক সিট' : 'Public Seats'}</th>
                        <th className="px-4 py-3 font-bold">{bn ? 'কাস্টম SEO' : 'Custom SEO'}</th>
                        <th className="px-4 py-3 font-bold">{bn ? 'অবস্থা' : 'Status'}</th>
                        <th className="px-4 py-3 font-bold text-right">{bn ? 'অ্যাকশন' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
                      {areaRows.map((row) => (
                        <tr key={row.area.slug} className="hover:bg-[#F7F8F5]/70 dark:hover:bg-[#1B2C24]/40">
                          <td className="px-4 py-3 font-bold text-[#14201A] dark:text-[#ECF3EE]">
                            <div>{getAreaLabel(row.area, lang)}</div>
                            <div className="text-[11px] font-mono text-[#5B6B62] dark:text-[#98ABA0]">
                              /area/{row.area.slug}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-[#5B6B62] dark:text-[#98ABA0]">
                            {bn ? row.area.cityBn : row.area.cityEn}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums font-semibold">
                            {row.messCount}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">
                            {row.seatCount} ({row.postCount})
                          </td>
                          <td className="px-4 py-3">
                            {row.hasCustomSeo ? (
                              <span className="inline-flex px-2 py-0.5 rounded-md bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] font-bold">
                                {bn ? 'সেট আছে' : 'Custom'}
                              </span>
                            ) : (
                              <span className="text-[#5B6B62] dark:text-[#98ABA0]">
                                {bn ? 'ডিফল্ট' : 'Default'}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={row.enabled}
                              disabled={!isSuperAdmin}
                              onClick={() => void handleQuickToggleArea(row.area.slug, !row.enabled)}
                              className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                                row.enabled ? 'bg-[#0B5D3B]' : 'bg-[#CBD5CE] dark:bg-[#2F4339]'
                              }`}
                            >
                              <span
                                className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                                  row.enabled ? 'left-[22px]' : 'left-0.5'
                                }`}
                              />
                            </button>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <a
                                href={`/area/${row.area.slug}`}
                                target="_blank"
                                rel="noreferrer"
                                className="min-h-[36px] px-2.5 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] inline-flex items-center gap-1 font-semibold hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24]"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>{bn ? 'দেখুন' : 'View'}</span>
                              </a>
                              {isSuperAdmin && (
                                <button
                                  type="button"
                                  onClick={() => openAreaEditor(row.area.slug)}
                                  className="min-h-[36px] px-2.5 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] text-white inline-flex items-center gap-1 font-bold cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>SEO</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile cards */}
              <div className="md:hidden space-y-2.5">
                {areaRows.map((row) => (
                  <div
                    key={row.area.slug}
                    className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                          {getAreaLabel(row.area, lang)}
                        </div>
                        <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                          {bn ? row.area.cityBn : row.area.cityEn} · /area/{row.area.slug}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={row.enabled}
                        disabled={!isSuperAdmin}
                        onClick={() => void handleQuickToggleArea(row.area.slug, !row.enabled)}
                        className={`relative w-11 h-6 rounded-full shrink-0 transition-colors cursor-pointer disabled:opacity-50 ${
                          row.enabled ? 'bg-[#0B5D3B]' : 'bg-[#CBD5CE] dark:bg-[#2F4339]'
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                            row.enabled ? 'left-[22px]' : 'left-0.5'
                          }`}
                        />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                      <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] px-3 py-2">
                        <span className="text-[#5B6B62] dark:text-[#98ABA0]">
                          {bn ? 'মেস: ' : 'Messes: '}
                        </span>
                        <span className="font-bold">{row.messCount}</span>
                      </div>
                      <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] px-3 py-2">
                        <span className="text-[#5B6B62] dark:text-[#98ABA0]">
                          {bn ? 'পাবলিক সিট: ' : 'Seats: '}
                        </span>
                        <span className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                          {row.seatCount}
                        </span>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <a
                        href={`/area/${row.area.slug}`}
                        target="_blank"
                        rel="noreferrer"
                        className="flex-1 min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{bn ? 'পেজ দেখুন' : 'View Page'}</span>
                      </a>
                      {isSuperAdmin && (
                        <button
                          type="button"
                          onClick={() => openAreaEditor(row.area.slug)}
                          className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>{bn ? 'SEO এডিট' : 'Edit SEO'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ================================================================
              4. LANDING ANALYTICS (7 / 30d real counters only)
          ================================================================ */}
          {subTab === 'analytics' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-xs font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
                  {bn
                    ? 'শুধুমাত্র বাস্তব অ্যানোনিমাস কাউন্টার (কোনো ভুয়া ডেটা নেই)'
                    : 'Strictly real anonymous event counters (zero fake data)'}
                </p>
                <div className="inline-flex rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] p-1">
                  {([7, 30] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setRangeDays(d)}
                      className={`min-h-[36px] px-3.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer ${
                        rangeDays === d
                          ? 'bg-[#0B5D3B] text-white'
                          : 'text-[#5B6B62] dark:text-[#98ABA0]'
                      }`}
                    >
                      {bn ? `${d} দিন` : `${d}d`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                  { label: bn ? 'ভিজিট' : 'Visits', value: analytics.visits },
                  { label: bn ? 'সাইনআপ ক্লিক' : 'Signup Clicks', value: analytics.signupClicks },
                  { label: bn ? 'সিট পোস্ট ভিউ' : 'Seat Post Views', value: analytics.seatViews },
                  { label: bn ? 'এনকোয়ারি ক্লিক' : 'Enquiry Clicks', value: analytics.enquiryClicks },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4"
                  >
                    <div className="text-xs font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
                      {kpi.label}
                    </div>
                    <div className="text-2xl font-bold tabular-nums text-[#14201A] dark:text-[#ECF3EE] mt-1">
                      {analytics.hasAnyData ? kpi.value : 0}
                    </div>
                  </div>
                ))}
              </div>

              {!analytics.hasAnyData ? (
                <div className="rounded-2xl border border-dashed border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] p-10 text-center space-y-1">
                  <div className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                    {bn ? 'এখনো কোনো ডেটা নেই' : 'No data yet'}
                  </div>
                  <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn
                      ? 'ল্যান্ডিং পেজ ভিজিট, সাইনআপ ক্লিক, সিট ভিউ বা এনকোয়ারি হলে এখানে বাস্তব সংখ্যা দেখা যাবে।'
                      : 'Real counters will populate automatically as visitors browse the landing page and public listings.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  <div className="lg:col-span-8 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
                    <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                      {bn ? `দৈনিক কার্যক্রম (${rangeDays} দিন)` : `Daily Activity (${rangeDays}d)`}
                    </h3>
                    <div className="flex items-end gap-1.5 h-44 pt-4 overflow-x-auto">
                      {analytics.dailySeries.map((day) => {
                        const total = day.visits + day.signups + day.seatViews + day.enquiries;
                        const pct = Math.max(4, Math.round((total / maxDailyTotal) * 100));
                        return (
                          <div
                            key={day.dateKey}
                            className="flex-1 min-w-[18px] h-full flex flex-col justify-end items-center gap-1"
                            title={`${day.dateKey}: ${total}`}
                          >
                            <div
                              className={`w-full rounded-t-md transition-all ${
                                total > 0 ? 'bg-[#0B5D3B]' : 'bg-[#E3E9E4] dark:bg-[#24372E]'
                              }`}
                              style={{ height: `${total > 0 ? pct : 4}%` }}
                            />
                            {(rangeDays === 7 || Number(day.label.slice(3)) % 5 === 0) && (
                              <span className="text-[9px] text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                                {day.label}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="lg:col-span-4 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
                    <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                      {bn ? 'শীর্ষ রেফারার উৎস' : 'Top Referrer Sources'}
                    </h3>
                    {analytics.topReferrers.length === 0 ? (
                      <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'কোনো রেফারার তথ্য নেই।' : 'No referrer data yet.'}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {analytics.topReferrers.map((ref) => (
                          <div
                            key={ref.source}
                            className="flex items-center justify-between gap-2 text-xs rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] px-3 py-2"
                          >
                            <span className="truncate font-semibold">{ref.source}</span>
                            <span className="font-bold tabular-nums text-[#0B5D3B] dark:text-[#6EE7B7]">
                              {ref.count}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================================================================
              5. REFERRALS OVERVIEW (zero reward/payment promise)
          ================================================================ */}
          {subTab === 'referrals' && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#EAF4EE]/65 dark:bg-[#1B2C24]/70 border border-[#0B5D3B]/20 px-4 py-3 text-xs font-medium text-[#063D27] dark:text-[#A7F3D0]">
                {bn
                  ? 'নোট: এটি শুধু কে কার ইনভাইট লিংক দিয়ে যুক্ত হয়েছেন তা ট্র্যাক করে। কোনো বোনাস বা পেমেন্ট প্রতিশ্রুতি এতে নেই।'
                  : 'Note: Simple invite attribution only — no cash reward or payout promise is built in.'}
              </div>

              <div className="grid grid-cols-2 gap-3 max-w-md">
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4">
                  <div className="text-xs font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn ? 'কোড নিবন্ধিত' : 'Active Codes'}
                  </div>
                  <div className="text-2xl font-bold tabular-nums mt-1">
                    {referralSummary.totalProfiles}
                  </div>
                </div>
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4">
                  <div className="text-xs font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn ? 'রেফারে যুক্ত' : 'Attributed Signups'}
                  </div>
                  <div className="text-2xl font-bold tabular-nums text-[#0B5D3B] dark:text-[#6EE7B7] mt-1">
                    {referralSummary.totalAttributed}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
                  <h3 className="text-sm font-bold flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    <span>{bn ? 'শীর্ষ ইনভাইটার' : 'Top Referrers'}</span>
                  </h3>
                  {referralSummary.topReferrers.length === 0 ? (
                    <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                      {bn ? 'এখনো কোনো রেফারেল সাইনআপ নেই।' : 'No attributed referrals yet.'}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {referralSummary.topReferrers.map((item) => (
                        <button
                          key={item.uid}
                          type="button"
                          onClick={() => onOpenUser(item.uid)}
                          className="w-full min-h-[44px] rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] px-3.5 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer"
                        >
                          <span className="font-bold truncate">{item.name}</span>
                          <span className="font-bold tabular-nums text-[#0B5D3B] dark:text-[#6EE7B7]">
                            {item.count}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
                  <h3 className="text-sm font-bold">
                    {bn ? 'সাম্প্রতিক অ্যাট্রিবিউশন' : 'Recent Attributions'}
                  </h3>
                  {referralSummary.recentAttributed.length === 0 ? (
                    <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                      {bn ? 'এখনো কোনো ডেটা নেই।' : 'No data yet.'}
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                      {referralSummary.recentAttributed.map((r) => (
                        <div
                          key={r.userId}
                          className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] px-3 py-2 text-xs flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => onOpenUser(r.userId)}
                              className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline truncate cursor-pointer"
                            >
                              {usersById.get(r.userId)?.name || `${r.userId.slice(0, 8)}…`}
                            </button>
                            <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] font-mono">
                              via {r.referrerCode}
                            </div>
                          </div>
                          <span className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] tabular-nums shrink-0">
                            {formatDateTime(r.createdAtMs)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              6. VERIFIED MESS PROGRAM (strict eligibility + Bangla reasons)
          ================================================================ */}
          {subTab === 'verified' && (
            <div className="space-y-3">
              <div className="rounded-2xl bg-[#EAF4EE]/65 dark:bg-[#1B2C24]/70 border border-[#0B5D3B]/20 px-4 py-3 text-xs font-medium text-[#063D27] dark:text-[#A7F3D0] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  {bn
                    ? 'যোগ্যতার শর্ত: সক্রিয় মেস + ম্যানেজারের যাচাইকৃত যোগাযোগ + সাম্প্রতিক ৩০ দিনে কার্যক্রম। অযোগ্য মেস ভেরিফাই করা যাবে না।'
                    : 'Eligibility requires: active mess + verified manager contact + activity in last 30 days. Ineligible messes cannot be verified.'}
                </span>
              </div>

              {verifyRows.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] p-10 text-center text-sm font-semibold text-[#5B6B62]">
                  {bn ? 'কোনো মেস পাওয়া যায়নি।' : 'No messes found.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {verifyRows.map(({ mess, eligibility }) => (
                    <div
                      key={mess.id}
                      className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                              {mess.name}
                            </h3>
                            {mess.verified && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] text-[10px] font-bold">
                                <BadgeCheck className="w-3 h-3" />
                                {bn ? 'যাচাইকৃত' : 'Verified'}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                            {mess.area || (bn ? 'এলাকা নেই' : 'No area')} · {mess.managerName}
                          </p>
                        </div>

                        {canBroadcast && (
                          mess.verified ? (
                            <button
                              type="button"
                              onClick={() => {
                                setVerifyReason('');
                                setVerifyError(null);
                                setVerifyModal({ mess, targetVerified: false, eligibility });
                              }}
                              className="min-h-[38px] px-3 rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5] text-xs font-bold whitespace-nowrap cursor-pointer shrink-0"
                            >
                              {bn ? 'বাতিল' : 'Unverify'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={!eligibility.eligible}
                              onClick={() => {
                                setVerifyReason('');
                                setVerifyError(null);
                                setVerifyModal({ mess, targetVerified: true, eligibility });
                              }}
                              className="min-h-[38px] px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
                            >
                              {bn ? 'ভেরিফাই করুন' : 'Verify'}
                            </button>
                          )
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-[11px]">
                        {[
                          {
                            ok: eligibility.isActiveMess,
                            bn: 'সক্রিয় মেস',
                            en: 'Active mess',
                          },
                          {
                            ok: eligibility.hasManagerVerifiedContact,
                            bn: eligibility.contactLabelBn,
                            en: eligibility.contactLabelEn,
                          },
                          {
                            ok: eligibility.hasRecentActivity,
                            bn:
                              eligibility.lastActivityDaysAgo !== null
                                ? `সক্রিয় (${eligibility.lastActivityDaysAgo} দিন আগে)`
                                : 'সাম্প্রতিক কার্যক্রম',
                            en:
                              eligibility.lastActivityDaysAgo !== null
                                ? `Active (${eligibility.lastActivityDaysAgo}d ago)`
                                : 'Recent activity',
                          },
                        ].map((chk) => (
                          <div
                            key={chk.en}
                            className={`rounded-lg px-2.5 py-1.5 flex items-center gap-1.5 border ${
                              chk.ok
                                ? 'bg-[#EAF4EE]/60 dark:bg-[#1B2C24]/60 border-[#0B5D3B]/20 text-[#063D27] dark:text-[#A7F3D0]'
                                : 'bg-[#FEF2F2]/70 dark:bg-[#311618] border-[#DC2626]/20 text-[#991B1B] dark:text-[#FCA5A5]'
                            }`}
                          >
                            {chk.ok ? (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span className="truncate">{bn ? chk.bn : chk.en}</span>
                          </div>
                        ))}
                      </div>

                      {!mess.verified && !eligibility.eligible && (
                        <div className="rounded-xl bg-[#FFF7ED] dark:bg-[#2E1E10] border border-[#F97316]/25 px-3 py-2 text-[11px] font-semibold text-[#C2410C] dark:text-[#FDBA74] flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>
                            {(bn ? eligibility.blockingReasonsBn : eligibility.blockingReasonsEn).join(
                              ' · '
                            )}
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ================================================================
              7. TO-LET QUALITY SCORE + ONE-TAP BROADCAST TO MANAGER
          ================================================================ */}
          {subTab === 'quality' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="inline-flex rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] p-1">
                  <button
                    type="button"
                    onClick={() => setQualityFilter('all')}
                    className={`min-h-[36px] px-3.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer ${
                      qualityFilter === 'all'
                        ? 'bg-[#0B5D3B] text-white'
                        : 'text-[#5B6B62] dark:text-[#98ABA0]'
                    }`}
                  >
                    {bn ? `সব পোস্ট (${qualityRows.length})` : `All (${qualityRows.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setQualityFilter('low')}
                    className={`min-h-[36px] px-3.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer ${
                      qualityFilter === 'low'
                        ? 'bg-[#F97316] text-white'
                        : 'text-[#5B6B62] dark:text-[#98ABA0]'
                    }`}
                  >
                    {bn ? `কম স্কোর <60 (${lowQualityCount})` : `Low <60 (${lowQualityCount})`}
                  </button>
                </div>
              </div>

              {visibleQualityRows.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] p-10 text-center text-sm font-semibold text-[#5B6B62]">
                  {bn ? 'এই ফিল্টারে কোনো টু-লেট পোস্ট নেই।' : 'No matching To-Let posts.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {visibleQualityRows.map(({ post, quality }) => (
                    <div
                      key={post.id}
                      className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                            {post.messName}
                          </h3>
                          <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                            {post.area} · ৳{post.monthlyRent.toLocaleString('en-US')}/mo
                          </p>
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-xl text-xs font-bold tabular-nums shrink-0 ${
                            quality.grade === 'high'
                              ? 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]'
                              : quality.grade === 'medium'
                                ? 'bg-[#FFFBEB] dark:bg-[#2A200E] text-[#B45309] dark:text-[#FCD34D]'
                                : 'bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5]'
                          }`}
                        >
                          {quality.score}/100
                        </span>
                      </div>

                      <div className="h-2 w-full rounded-full bg-[#E3E9E4] dark:bg-[#24372E] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            quality.grade === 'high'
                              ? 'bg-[#0B5D3B]'
                              : quality.grade === 'medium'
                                ? 'bg-[#D97706]'
                                : 'bg-[#DC2626]'
                          }`}
                          style={{ width: `${quality.score}%` }}
                        />
                      </div>

                      <div className="grid grid-cols-5 gap-1 text-[10px] text-center tabular-nums text-[#5B6B62] dark:text-[#98ABA0]">
                        <div>{bn ? 'ছবি' : 'Photo'} {quality.photoScore}/25</div>
                        <div>{bn ? 'ভাড়া' : 'Rent'} {quality.rentScore}/20</div>
                        <div>{bn ? 'এলাকা' : 'Area'} {quality.areaScore}/15</div>
                        <div>{bn ? 'সুবিধা' : 'Fac.'} {quality.facilitiesScore}/20</div>
                        <div>{bn ? 'বিবরণ' : 'Desc'} {quality.descriptionScore}/20</div>
                      </div>

                      {(bn ? quality.missingBn : quality.missingEn).length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {(bn ? quality.missingBn : quality.missingEn).map((m) => (
                            <span
                              key={m}
                              className="px-2 py-0.5 rounded-md bg-[#FFF7ED] dark:bg-[#2E1E10] text-[#C2410C] dark:text-[#FDBA74] text-[10px] font-semibold"
                            >
                              {m}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center gap-2 pt-0.5">
                        <a
                          href={`/find-seat/${encodeURIComponent(post.id)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="min-h-[38px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>{bn ? 'পোস্ট দেখুন' : 'View'}</span>
                        </a>
                        {canBroadcast && (
                          <button
                            type="button"
                            onClick={() =>
                              onBroadcastMess(
                                post.messId,
                                bn
                                  ? 'আপনার টু-লেট পোস্টের মান উন্নত করুন'
                                  : 'Improve your To-Let seat listing',
                                bn
                                  ? `"${post.messName}" (${post.area}) এর সিট পোস্টটির স্কোর ${quality.score}/100। দ্রুত সিট ভাড়া পেতে অনুগ্রহ করে যোগ করুন: ${quality.missingBn.join(', ')}।`
                                  : `Your seat listing for "${post.messName}" (${post.area}) scored ${quality.score}/100. Adding these details will help attract more enquiries: ${quality.missingEn.join(', ')}.`
                              )
                            }
                            className="min-h-[38px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <Megaphone className="w-3.5 h-3.5" />
                            <span>{bn ? 'ম্যানেজারকে মেসেজ' : 'Message Manager'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Area SEO Edit Modal */}
      {editingAreaSlug && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#14201A]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingArea) setEditingAreaSlug(null);
          }}
        >
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold">
                {bn ? 'এলাকার SEO এডিট:' : 'Edit Area SEO:'}{' '}
                <span className="text-[#0B5D3B] dark:text-[#6EE7B7]">
                  /area/{editingAreaSlug}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setEditingAreaSlug(null)}
                className="w-9 h-9 rounded-lg hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] px-3.5 py-2.5">
              <span className="text-xs font-bold">
                {bn ? 'পাবলিক পেজ চালু রাখুন' : 'Enable public area page'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={areaDraftEnabled}
                onClick={() => setAreaDraftEnabled((v) => !v)}
                className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer ${
                  areaDraftEnabled ? 'bg-[#0B5D3B]' : 'bg-[#CBD5CE] dark:bg-[#2F4339]'
                }`}
              >
                <span
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    areaDraftEnabled ? 'left-[22px]' : 'left-0.5'
                  }`}
                />
              </button>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-bold">
                {bn ? 'SEO টাইটেল (ফাঁকা থাকলে ডিফল্ট)' : 'SEO Title (blank = default)'}
              </span>
              <input
                type="text"
                maxLength={120}
                value={areaDraftTitle}
                onChange={(e) => setAreaDraftTitle(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-sm"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold">
                {bn ? 'SEO বিবরণ (ফাঁকা থাকলে ডিফল্ট)' : 'SEO Description (blank = default)'}
              </span>
              <textarea
                rows={3}
                maxLength={260}
                value={areaDraftDesc}
                onChange={(e) => setAreaDraftDesc(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-sm"
              />
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={savingArea}
                onClick={() => setEditingAreaSlug(null)}
                className="min-h-[42px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold cursor-pointer"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={savingArea}
                onClick={() => void handleSaveAreaModal()}
                className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {savingArea && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bn ? 'সংরক্ষণ করুন' : 'Save'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Verify / Unverify Confirmation Modal */}
      {verifyModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#14201A]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !verifyBusy) setVerifyModal(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl p-5 space-y-4">
            <h3 className="text-base font-bold">
              {verifyModal.targetVerified
                ? bn
                  ? 'মেস যাচাইকৃত ব্যাজ প্রদান'
                  : 'Grant Verified Badge'
                : bn
                  ? 'যাচাইকৃত ব্যাজ বাতিল'
                  : 'Revoke Verified Badge'}
            </h3>
            <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
              {verifyModal.mess.name} ({verifyModal.mess.area})
            </p>
            <label className="block space-y-1">
              <span className="text-xs font-bold">
                {bn ? 'কারণ / নোট (বাধ্যতামূলক)' : 'Reason / Note (required)'}
              </span>
              <textarea
                rows={3}
                maxLength={300}
                value={verifyReason}
                onChange={(e) => setVerifyReason(e.target.value)}
                placeholder={
                  bn
                    ? 'উদাহরণ: সক্রিয় মেস ও যোগাযোগ যাচাই সম্পন্ন'
                    : 'Example: Active mess with verified contact'
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-sm"
              />
            </label>
            {verifyError && (
              <p className="text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
                {verifyError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={verifyBusy}
                onClick={() => setVerifyModal(null)}
                className="min-h-[42px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold cursor-pointer"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={verifyBusy}
                onClick={() => void handleConfirmVerify()}
                className={`min-h-[42px] px-4 rounded-xl text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                  verifyModal.targetVerified
                    ? 'bg-[#0B5D3B] hover:bg-[#063D27]'
                    : 'bg-[#DC2626] hover:bg-[#B91C1C]'
                }`}
              >
                {verifyBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {verifyModal.targetVerified
                    ? bn
                      ? 'নিশ্চিত করে ভেরিফাই'
                      : 'Confirm Verify'
                    : bn
                      ? 'নিশ্চিত করে বাতিল'
                      : 'Confirm Revoke'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
