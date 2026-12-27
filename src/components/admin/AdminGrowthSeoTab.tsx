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
  Gift,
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
  Trophy,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { BrandLogoSlotCard } from './BrandLogoSlotCard';
import {
  FeaturedMessSpotlightPanel,
  ReferralQrGeneratorCard,
  SeoChecklistAndSchemaCard,
} from './GrowthSeoExtras';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import type { PlatformAdminRole } from '../../lib/adminConfig';
import { BRAND_PROD_ORIGIN } from '../../lib/brand';
import { IS_TEST_ENV } from '../../lib/env';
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

export type GrowthSubTab =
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
  initialSubTab?: GrowthSubTab;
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

function formatDateTime(ms: number | null | undefined, lang: string = 'bn'): string {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'bn-BD', {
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
  initialSubTab,
  onOpenUser,
  onBroadcastMess,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();

  const isSuperAdmin = adminRole === 'super_admin';
  const canBroadcast = canPerformManagerAdminAction(adminRole);

  const [subTab, setSubTab] = useState<GrowthSubTab>(initialSubTab || 'seo');

  useEffect(() => {
    if (initialSubTab) setSubTab(initialSubTab);
  }, [initialSubTab]);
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

  // Local OG image upload preview (crawlers require https:// URL)
  const [ogPreviewDataUrl, setOgPreviewDataUrl] = useState('');
  const [ogImgFailed, setOgImgFailed] = useState(false);

  // Crawlers preview mode: current build output vs canonical production template
  const [crawlerMode, setCrawlerMode] = useState<'current' | 'prod'>(
    IS_TEST_ENV ? 'current' : 'prod'
  );

  // Areas sorting & page preview modal
  const [areaSort, setAreaSort] = useState<'popularity' | 'messes' | 'users' | 'name'>('popularity');
  const [previewAreaSlug, setPreviewAreaSlug] = useState<string | null>(null);

  // Verified vs Featured segmented toggle
  const [programView, setProgramView] = useState<'verified' | 'featured'>('verified');

  const canonicalOrigin = BRAND_PROD_ORIGIN.replace(/\/+$/, '');
  const currentOrigin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin.replace(/\/+$/, '')
      : canonicalOrigin;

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

  // Computed real crawler files (TEST surface automatically excludes sitemap & disallows crawlers)
  const testModeForPreview = crawlerMode === 'prod' ? false : IS_TEST_ENV;
  const previewOrigin = crawlerMode === 'prod' ? canonicalOrigin : currentOrigin;

  const robotsTxt = useMemo(
    () => generateRobotsTxt(previewOrigin, testModeForPreview),
    [previewOrigin, testModeForPreview]
  );
  const sitemapEntries = useMemo(
    () =>
      buildPublicSitemapEntries({
        origin: previewOrigin,
        seo,
        posts,
        isTestEnv: testModeForPreview,
      }),
    [previewOrigin, seo, posts, testModeForPreview]
  );
  const sitemapXml = useMemo(() => generateSitemapXml(sitemapEntries), [sitemapEntries]);

  // Production sitemap always evaluated for the Indexing Checklist
  const prodSitemapEntries = useMemo(
    () =>
      buildPublicSitemapEntries({
        origin: canonicalOrigin,
        seo,
        posts,
        isTestEnv: false,
      }),
    [canonicalOrigin, seo, posts]
  );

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

  const handleOgFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast(bn ? 'শুধুমাত্র ইমেজ ফাইল নির্বাচন করুন।' : 'Please pick an image file.', 'error');
      return;
    }
    if (file.size > 2_500_000) {
      showToast(bn ? 'ইমেজ ২.৫ MB এর নিচে হতে হবে।' : 'Image must be under 2.5 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setOgImgFailed(false);
        setOgPreviewDataUrl(reader.result);
        showToast(
          bn
            ? 'প্রিভিউতে লোড হয়েছে। ক্রলারের জন্য পাবলিক https:// URL দিন।'
            : 'Loaded in preview. Enter a public https:// URL for crawlers.'
        );
      }
    };
    reader.readAsDataURL(file);
  };

  // Area stats from real messes & live public posts (with merged alias tracking)
  const { areaRows, unmatchedAreas } = useMemo(() => {
    const livePosts = posts.filter((p) => isLivePublicPost(p));
    const unmatchedCounts = new Map<string, number>();
    for (const m of messes) {
      const raw = (m.area || '').trim();
      if (!raw) continue;
      const matchedAny = AREA_DIRECTORY.some((entry) => getAreaDirectoryMatch(entry, raw));
      if (!matchedAny) {
        unmatchedCounts.set(raw, (unmatchedCounts.get(raw) ?? 0) + 1);
      }
    }

    const rows = AREA_DIRECTORY.map((area) => {
      const matchingMesses = messes.filter((m) => getAreaDirectoryMatch(area, m.area || ''));
      const messCount = matchingMesses.length;
      const userCount = matchingMesses.reduce(
        (acc, m) => acc + Math.max(0, Math.floor(m.memberCount || 0)),
        0
      );
      const rawAliases = Array.from(
        new Set(
          matchingMesses
            .map((m) => (m.area || '').trim())
            .filter(Boolean)
        )
      );
      const matchingPosts = livePosts.filter((p) => matchesAreaEntry(p.area, area));
      const seatCount = matchingPosts.reduce(
        (acc, p) => acc + Math.max(0, Math.floor(p.seatsRemaining || 0)),
        0
      );
      const ov = getAreaOverride(seo, area.slug);
      return {
        area,
        messCount,
        userCount,
        rawAliases,
        postCount: matchingPosts.length,
        seatCount,
        enabled: isAreaPageEnabled(seo, area.slug),
        hasCustomSeo: Boolean(ov.seoTitle || ov.seoDescription),
        seoTitle: ov.seoTitle,
        seoDescription: ov.seoDescription,
      };
    });

    rows.sort((a, b) => {
      if (areaSort === 'messes') return b.messCount - a.messCount || b.seatCount - a.seatCount;
      if (areaSort === 'users') return b.userCount - a.userCount || b.messCount - a.messCount;
      if (areaSort === 'name') {
        return getAreaLabel(a.area, lang).localeCompare(getAreaLabel(b.area, lang));
      }
      // popularity default: seats + messes + users
      const scoreA = a.seatCount * 3 + a.messCount * 2 + a.userCount;
      const scoreB = b.seatCount * 3 + b.messCount * 2 + b.userCount;
      return scoreB - scoreA || getAreaLabel(a.area, lang).localeCompare(getAreaLabel(b.area, lang));
    });

    return {
      areaRows: rows,
      unmatchedAreas: Array.from(unmatchedCounts.entries()).sort((a, b) => b[1] - a[1]),
    };
  }, [messes, posts, seo, areaSort, lang]);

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

  // Referrals summary (real signup_click events for honest conversion rate)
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
    const totalSignupClicks = events.filter((e) => e.type === 'signup_click').length;
    const conversionPct =
      totalSignupClicks > 0
        ? Math.min(100, Math.round((attributed.length / totalSignupClicks) * 1000) / 10)
        : null;
    return {
      totalProfiles: referrals.length,
      totalAttributed: attributed.length,
      totalSignupClicks,
      conversionPct,
      topReferrers,
      recentAttributed,
    };
  }, [referrals, usersById, events]);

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
    { id: 'verified', labelBn: 'ফিচার্ড ও ভেরিফায়েড', labelEn: 'Featured & Verified', icon: BadgeCheck },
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
      <section className="rounded-3xl bg-gradient-to-br from-[#0B5D3B] via-[#094F32] to-[#063D27] text-white shadow-soft p-5 relative overflow-hidden">
        <div className="pointer-events-none absolute -right-10 -top-12 w-44 h-44 rounded-full bg-white/[0.06]" />
        <div className="pointer-events-none absolute right-24 -bottom-16 w-40 h-40 rounded-full bg-[#F97316]/[0.14]" />
        <div className="relative flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="w-10 h-10 rounded-xl bg-white/15 border border-white/15 inline-flex items-center justify-center shrink-0">
                {subTab === 'areas' ? (
                  <MapPin className="w-5 h-5 text-[#FDBA74]" />
                ) : subTab === 'referrals' ? (
                  <Link2 className="w-5 h-5 text-[#FDBA74]" />
                ) : (
                  <Globe className="w-5 h-5 text-[#FDBA74]" />
                )}
              </span>
              <div>
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight font-bangla">
                  {subTab === 'areas'
                    ? bn ? 'এলাকা' : 'Areas'
                    : subTab === 'referrals'
                      ? bn ? 'রেফারেল' : 'Referrals'
                      : bn ? 'গ্রোথ ও SEO' : 'Growth & SEO'}
                </h1>
                <p className="text-xs text-emerald-100/85 mt-0.5 font-bangla">
                  {subTab === 'areas'
                    ? bn
                      ? 'এলাকাভিত্তিক মেস, সিট ও ইউজার পরিসংখ্যান, জনপ্রিয় এলাকার ক্রম ও পাবলিক পেজ প্রিভিউ'
                      : 'Normalized area directory with live mess/seat/user counts, ordering, and public page previews'
                    : subTab === 'referrals'
                      ? bn
                        ? 'ইউজার ও মেস রেফারেল লিংক, QR কোড, ক্লিক ও জয়েন কনভার্সন লিডারবোর্ড'
                        : 'Invite links, QR codes, click-to-join conversion metrics, and referral leaderboard'
                      : bn
                        ? 'সার্চ ইঞ্জিন মেটা, সাইটম্যাপ, এলাকা পেজ, ল্যান্ডিং ট্রাফিক, রেফারেল ও পোস্টের মান নিয়ন্ত্রণ'
                        : 'Manage SEO metadata, crawler files, area pages, landing metrics, referrals, verification, and post quality'}
                </p>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              className="min-h-[42px] px-4 rounded-xl border border-white/20 bg-white/10 hover:bg-white/20 text-xs font-bold text-white inline-flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Sticky Scrollable Sub-Nav Chips */}
      <div className="sticky top-[calc(var(--env-bar-height)+4rem)] z-20 -mx-4 px-4 sm:mx-0 sm:px-0 py-2 bg-[#F7F8F5]/95 dark:bg-[#0D1612]/95 backdrop-blur flex gap-2 overflow-x-auto no-scrollbar border-b border-transparent">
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
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                        {bn ? 'গ্লোবাল SEO সেটিংস' : 'Global SEO Settings'}
                      </h2>
                      <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn
                          ? `ক্যানোনিকাল প্রোডাকশন URL: ${canonicalOrigin}`
                          : `Canonical production URL: ${canonicalOrigin}`}
                      </p>
                    </div>
                    {seo.updatedAtMs && (
                      <span className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                        {bn ? 'আপডেট:' : 'Updated:'} {formatDateTime(seo.updatedAtMs, lang)}
                      </span>
                    )}
                  </div>

                  {IS_TEST_ENV && (
                    <div className="rounded-xl bg-[#FFFBEB] dark:bg-[#2A200E] border border-[#F59E0B]/40 px-3.5 py-2.5 text-xs font-semibold text-[#92400E] dark:text-[#FCD34D]">
                      {bn
                        ? '[TEST] এই প্রিভিউ সাইটে noindex চালু এবং sitemap বাদ দেওয়া হয়েছে। Production SEO অপরিবর্তিত আছে।'
                        : '[TEST] This preview surface has noindex enabled and is excluded from sitemap. Production SEO is unchanged.'}
                    </div>
                  )}

                  {!isSuperAdmin && (
                    <div className="rounded-xl bg-[#FFFBEB] dark:bg-[#2A200E] border border-[#D97706]/30 px-3.5 py-2.5 text-xs font-semibold text-[#92400E] dark:text-[#FCD34D]">
                      {bn
                        ? 'আপনি শুধু দেখতে পারবেন — SEO সেটিংস পরিবর্তন করতে সুপার অ্যাডমিন অ্যাক্সেস প্রয়োজন।'
                        : 'Read-only view — Super Admin role is required to edit global SEO settings.'}
                    </div>
                  )}

                  <div className="space-y-4">
                    {/* Group 1: Basic Meta & Search */}
                    <div className="rounded-2xl bg-[#F7F8F5]/80 dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-3.5">
                      <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] font-bangla">
                        <span className="w-6 h-6 rounded-lg bg-[#0B5D3B] text-white inline-flex items-center justify-center text-[11px]">
                          {bn ? '১' : '1'}
                        </span>
                        <span>{bn ? 'বেসিক মেটা ও সার্চ টাইটেল' : 'Basic Meta & Search Snippet'}</span>
                      </div>

                      <label className="block space-y-1.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                            {bn ? 'সাইট টাইটেল (Site Title)' : 'Site Title'}
                          </span>
                          <span
                            className={`text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-md ${
                              draftTitle.length >= 30 && draftTitle.length <= 60
                                ? 'bg-[#ECFDF5] text-[#0B5D3B] dark:bg-[#10241C] dark:text-[#6EE7B7]'
                                : 'bg-[#FFF7ED] text-[#C2410C] dark:bg-[#2A1D12] dark:text-[#FDBA74]'
                            }`}
                          >
                            {draftTitle.length}/120 · {bn ? 'আদর্শ ৩০–৬০' : 'ideal 30–60'}
                          </span>
                        </div>
                        <input
                          type="text"
                          maxLength={120}
                          disabled={!isSuperAdmin}
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] text-sm text-[#14201A] dark:text-[#ECF3EE] disabled:opacity-60 focus:border-[#0B5D3B] focus:outline-none"
                        />
                      </label>

                      <label className="block space-y-1.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                            {bn ? 'মেটা বিবরণ (Meta Description)' : 'Meta Description'}
                          </span>
                          <span
                            className={`text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-md ${
                              draftDesc.length >= 120 && draftDesc.length <= 160
                                ? 'bg-[#ECFDF5] text-[#0B5D3B] dark:bg-[#10241C] dark:text-[#6EE7B7]'
                                : 'bg-[#FFF7ED] text-[#C2410C] dark:bg-[#2A1D12] dark:text-[#FDBA74]'
                            }`}
                          >
                            {draftDesc.length}/260 · {bn ? 'আদর্শ ১২০–১৬০' : 'ideal 120–160'}
                          </span>
                        </div>
                        <textarea
                          rows={3}
                          maxLength={260}
                          disabled={!isSuperAdmin}
                          value={draftDesc}
                          onChange={(e) => setDraftDesc(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] text-sm text-[#14201A] dark:text-[#ECF3EE] disabled:opacity-60 focus:border-[#0B5D3B] focus:outline-none"
                        />
                      </label>
                    </div>

                    {/* Group 2: Social Open Graph & Image */}
                    <div className="rounded-2xl bg-[#F7F8F5]/80 dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-3.5">
                      <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] font-bangla">
                        <span className="w-6 h-6 rounded-lg bg-[#F97316] text-white inline-flex items-center justify-center text-[11px]">
                          {bn ? '২' : '2'}
                        </span>
                        <span>{bn ? 'সোশ্যাল শেয়ার (Open Graph) ও OG ছবি' : 'Social Share (Open Graph) & OG Image'}</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block space-y-1.5">
                          <span className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                            {bn ? 'OG টাইটেল (Facebook/Social)' : 'OG Title'}
                          </span>
                          <input
                            type="text"
                            maxLength={120}
                            disabled={!isSuperAdmin}
                            value={draftOgTitle}
                            onChange={(e) => setDraftOgTitle(e.target.value)}
                            className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] text-sm text-[#14201A] dark:text-[#ECF3EE] disabled:opacity-60 focus:border-[#0B5D3B] focus:outline-none"
                          />
                        </label>
                        <label className="block space-y-1.5">
                          <span className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                            {bn ? 'OG ইমেজ URL (https://)' : 'OG Image URL (https://)'}
                          </span>
                          <input
                            type="url"
                            maxLength={500}
                            disabled={!isSuperAdmin}
                            placeholder="https://..."
                            value={draftOgImage}
                            onChange={(e) => {
                              setDraftOgImage(e.target.value);
                              setOgImgFailed(false);
                              if (e.target.value.trim()) setOgPreviewDataUrl('');
                            }}
                            className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] text-sm text-[#14201A] dark:text-[#ECF3EE] disabled:opacity-60 focus:border-[#0B5D3B] focus:outline-none"
                          />
                        </label>
                      </div>

                      {/* OG Image local upload preview helper */}
                      <div className="flex flex-wrap items-center gap-2.5 rounded-xl bg-white dark:bg-[#13201A] border border-dashed border-[#CBD5CE] dark:border-[#2D4539] px-3.5 py-2.5">
                        <label className="min-h-[36px] px-3 rounded-lg bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90">
                          <Upload className="w-3.5 h-3.5" />
                          <span>{bn ? 'OG ছবি আপলোড (প্রিভিউ)' : 'Upload OG Preview'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={handleOgFileChange}
                          />
                        </label>
                        {ogPreviewDataUrl && (
                          <button
                            type="button"
                            onClick={() => setOgPreviewDataUrl('')}
                            className="text-xs font-bold text-[#DC2626] cursor-pointer"
                          >
                            {bn ? 'প্রিভিউ সরান' : 'Clear preview'}
                          </button>
                        )}
                        <span className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                          {bn
                            ? 'প্রস্তাবিত 1200×630। লাইভ শেয়ারের জন্য পাবলিক https:// URL সেভ করুন।'
                            : '1200×630 recommended. Save a public https:// URL for live crawlers.'}
                        </span>
                      </div>

                      <label className="block space-y-1.5">
                        <span className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                          {bn ? 'OG বিবরণ (Social Share Description)' : 'OG Description'}
                        </span>
                        <textarea
                          rows={2}
                          maxLength={260}
                          disabled={!isSuperAdmin}
                          value={draftOgDesc}
                          onChange={(e) => setDraftOgDesc(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] text-sm text-[#14201A] dark:text-[#ECF3EE] disabled:opacity-60 focus:border-[#0B5D3B] focus:outline-none"
                        />
                      </label>
                    </div>

                    {/* Group 3: Keywords & Save */}
                    <div className="rounded-2xl bg-[#F7F8F5]/80 dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-3.5">
                      <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] font-bangla">
                        <span className="w-6 h-6 rounded-lg bg-[#063D27] text-white inline-flex items-center justify-center text-[11px]">
                          {bn ? '৩' : '3'}
                        </span>
                        <span>{bn ? 'সার্চ কীওয়ার্ড ও সংরক্ষণ' : 'Search Keywords & Save'}</span>
                      </div>

                      <label className="block space-y-1.5">
                        <span className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                          {bn ? 'কীওয়ার্ড (কমা দিয়ে আলাদা করুন)' : 'Keywords (comma-separated)'}
                        </span>
                        <input
                          type="text"
                          maxLength={320}
                          disabled={!isSuperAdmin}
                          value={draftKeywords}
                          onChange={(e) => setDraftKeywords(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] text-sm text-[#14201A] dark:text-[#ECF3EE] disabled:opacity-60 focus:border-[#0B5D3B] focus:outline-none"
                        />
                      </label>

                      {isSuperAdmin && (
                        <div className="pt-1 flex items-center justify-between gap-3 flex-wrap">
                          <span className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                            {bn
                              ? 'সেভ করলে লাইভ প্রোডাকশন মেটা ট্যাগ আপডেট হবে।'
                              : 'Saving updates live production meta tags.'}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleSaveGlobalSeo()}
                            disabled={savingSeo}
                            className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60 shadow-sm"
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
                </div>

                {/* Live Preview Cards */}
                <div className="lg:col-span-5 space-y-4">
                  {/* Google Search Preview */}
                  <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0]">
                      <Search className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                      <span>{bn ? 'Google সার্চ প্রিভিউ (Production)' : 'Google Search Preview (Production)'}</span>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-1">
                      <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] truncate">
                        {canonicalOrigin}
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
                    <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0]">
                      <span className="inline-flex items-center gap-2">
                        <Globe className="w-4 h-4 text-[#F97316]" />
                        <span>{bn ? 'Facebook শেয়ার প্রিভিউ' : 'Facebook Share Preview'}</span>
                      </span>
                      {ogPreviewDataUrl && (
                        <span className="text-[10px] font-bold text-[#C2410C]">
                          {bn ? 'লোকাল প্রিভিউ' : 'Local preview'}
                        </span>
                      )}
                    </div>
                    <div className="rounded-xl overflow-hidden border border-[#E3E9E4] dark:border-[#24372E] bg-[#F2F3F5] dark:bg-[#0D1612]">
                      {(() => {
                        const rawUrl = draftOgImage.trim();
                        const resolvedPreviewSrc = ogPreviewDataUrl
                          ? ogPreviewDataUrl
                          : !rawUrl ||
                              rawUrl === `${BRAND_PROD_ORIGIN}/og-image.jpg` ||
                              rawUrl === '/og-image.jpg' ||
                              rawUrl.endsWith('/og-image.jpg')
                            ? '/og-image.jpg'
                            : rawUrl.startsWith('https://')
                              ? rawUrl
                              : '';
                        if (resolvedPreviewSrc && !ogImgFailed) {
                          return (
                            <div className="aspect-[1.91/1] w-full bg-[#EAF4EE] dark:bg-[#1B2C24] overflow-hidden">
                              <img
                                key={resolvedPreviewSrc}
                                src={resolvedPreviewSrc}
                                alt={bn ? 'OG শেয়ার প্রিভিউ ছবি' : 'OG preview image'}
                                className="w-full h-full object-cover"
                                onError={() => setOgImgFailed(true)}
                              />
                            </div>
                          );
                        }
                        return (
                          <div className="aspect-[1.91/1] w-full bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white flex flex-col items-center justify-center p-5 text-center gap-2.5">
                            <span className="w-11 h-11 rounded-2xl bg-white/15 border border-white/20 flex items-center justify-center text-lg font-extrabold">
                              মে
                            </span>
                            <div>
                              <span className="block text-base sm:text-lg font-bold tracking-tight">
                                {bn ? 'মেস ফ্যামিলি · MessFamily' : 'MessFamily'}
                              </span>
                              <span className="block text-xs text-white/75 mt-0.5">
                                {ogImgFailed
                                  ? bn
                                    ? 'এই URL থেকে ছবি লোড হয়নি — নতুন ছবি আপলোড করুন'
                                    : 'Could not load image from URL — upload one below'
                                  : bn
                                    ? 'কোনো OG ইমেজ সেট করা হয়নি'
                                    : 'No OG image set yet'}
                              </span>
                            </div>
                            <label className="min-h-[34px] px-3.5 rounded-lg bg-[#F97316] hover:bg-[#EA650D] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors">
                              <Upload className="w-3.5 h-3.5" />
                              <span>{bn ? 'ছবি আপলোড করুন' : 'Upload image'}</span>
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  setOgImgFailed(false);
                                  handleOgFileChange(e);
                                }}
                              />
                            </label>
                          </div>
                        );
                      })()}
                      <div className="p-3.5 space-y-0.5 bg-white dark:bg-[#13201A] border-t border-[#E3E9E4] dark:border-[#24372E]">
                        <div className="text-[10px] uppercase tracking-wider text-[#5B6B62] dark:text-[#98ABA0] truncate">
                          {canonicalOrigin.replace(/^https?:\/\//, '')}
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

              <SeoChecklistAndSchemaCard
                bn={bn}
                canEdit={isSuperAdmin}
                title={draftTitle}
                description={draftDesc}
                ogImage={draftOgImage}
                ogImagePreviewOnly={Boolean(ogPreviewDataUrl && !draftOgImage.trim())}
                prodSitemapEntries={prodSitemapEntries}
              />
            </div>
          )}

          {/* ================================================================
              2. CRAWLER FILES (robots.txt & sitemap.xml)
          ================================================================ */}
          {subTab === 'crawlers' && (
            <div className="space-y-4">
              {IS_TEST_ENV && (
                <div className="rounded-xl bg-[#FFFBEB] dark:bg-[#2A200E] border border-[#F59E0B]/40 px-4 py-3 text-xs font-semibold text-[#92400E] dark:text-[#FCD34D]">
                  {bn
                    ? '[TEST] প্রিভিউ বিল্ডে সব ক্রলার ব্লক (Disallow: /) ও sitemap খালি রাখা হয়েছে। নিচের টগল দিয়ে Production টেমপ্লেট অডিট করতে পারবেন।'
                    : '[TEST] Crawlers are disallowed (Disallow: /) and sitemap is excluded on TEST builds. Toggle below to audit the Production template.'}
                </div>
              )}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="inline-flex rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] p-1">
                  <button
                    type="button"
                    onClick={() => setCrawlerMode('current')}
                    className={`min-h-[36px] px-3.5 rounded-lg text-xs font-bold cursor-pointer ${
                      crawlerMode === 'current' ? 'bg-[#0B5D3B] text-white' : 'text-[#5B6B62]'
                    }`}
                  >
                    {IS_TEST_ENV
                      ? bn
                        ? 'বর্তমান TEST আউটপুট'
                        : 'Current TEST Output'
                      : bn
                        ? 'বর্তমান আউটপুট'
                        : 'Current Output'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCrawlerMode('prod')}
                    className={`min-h-[36px] px-3.5 rounded-lg text-xs font-bold cursor-pointer ${
                      crawlerMode === 'prod' ? 'bg-[#F97316] text-white' : 'text-[#5B6B62]'
                    }`}
                  >
                    {bn ? 'Production টেমপ্লেট' : 'Production Template'}
                  </button>
                </div>
                <span className="text-[11px] font-mono text-[#5B6B62] dark:text-[#98ABA0]">
                  {previewOrigin}
                </span>
              </div>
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
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                  {bn
                    ? 'একই এলাকার ভিন্ন বানান (যেমন: salna / গাজীপুর / Gazipur) স্বয়ংক্রিয়ভাবে এক ক্যানোনিকাল নামে যুক্ত হয়।'
                    : 'Duplicate area spellings (e.g. salna / গাজীপুর / Gazipur) are automatically merged into canonical entries.'}
                </p>
                <div className="inline-flex rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] p-1 flex-wrap">
                  {(
                    [
                      ['popularity', bn ? 'জনপ্রিয়তা' : 'Popular'],
                      ['messes', bn ? 'মেস' : 'Messes'],
                      ['users', bn ? 'সদস্য' : 'Users'],
                      ['name', bn ? 'নাম' : 'Name'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setAreaSort(id)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                        areaSort === id ? 'bg-[#0B5D3B] text-white' : 'text-[#5B6B62]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {unmatchedAreas.length > 0 && (
                <div className="rounded-2xl bg-[#FFFBEB] dark:bg-[#2A200E] border border-[#F59E0B]/40 p-4 space-y-2">
                  <div className="text-xs font-bold text-[#92400E] dark:text-[#FCD34D] flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      {bn
                        ? `ম্যাচ না হওয়া এলাকা নাম (${unmatchedAreas.length}টি)`
                        : `Unmapped Raw Area Names (${unmatchedAreas.length})`}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {unmatchedAreas.map(([raw, count]) => (
                      <span
                        key={raw}
                        className="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-[#13201A] border border-[#F59E0B]/30 text-[11px] font-semibold text-[#92400E] dark:text-[#FCD34D]"
                      >
                        {raw} · {count}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Desktop sticky table */}
              <div className="hidden md:block rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft overflow-hidden">
                <div className="overflow-x-auto max-h-[68vh]">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-[#F7F8F5] dark:bg-[#0D1612] border-b border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62] dark:text-[#98ABA0]">
                      <tr>
                        <th className="px-4 py-3 font-bold">{bn ? 'এলাকা ও মার্জড নাম' : 'Area & Merged Names'}</th>
                        <th className="px-4 py-3 font-bold text-right">{bn ? 'মেস' : 'Messes'}</th>
                        <th className="px-4 py-3 font-bold text-right">{bn ? 'সদস্য' : 'Users'}</th>
                        <th className="px-4 py-3 font-bold text-right">{bn ? 'পাবলিক সিট' : 'Public Seats'}</th>
                        <th className="px-4 py-3 font-bold">{bn ? 'অবস্থা' : 'Status'}</th>
                        <th className="px-4 py-3 font-bold text-right">{bn ? 'অ্যাকশন' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
                      {(() => {
                        const maxMesses = Math.max(1, ...areaRows.map((a) => a.messCount));
                        const maxUsers = Math.max(1, ...areaRows.map((a) => a.userCount));
                        const maxSeats = Math.max(1, ...areaRows.map((a) => a.seatCount));
                        return areaRows.map((row) => (
                        <tr key={row.area.slug} className="hover:bg-[#F7F8F5]/80 dark:hover:bg-[#1B2C24]/50 transition-colors">
                          <td className="px-4 py-3.5">
                            <div className="flex items-start gap-3">
                              <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center justify-center shrink-0 mt-0.5">
                                <MapPin className="w-4 h-4" />
                              </span>
                              <div className="min-w-0">
                                <div className="font-bold text-sm text-[#14201A] dark:text-[#ECF3EE] font-bangla">
                                  {getAreaLabel(row.area, lang)}{' '}
                                  <span className="font-normal text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                                    · {bn ? row.area.cityBn : row.area.cityEn}
                                  </span>
                                </div>
                                <div className="text-[11px] font-mono text-[#5B6B62] dark:text-[#98ABA0]">
                                  /area/{row.area.slug}
                                </div>
                                {row.rawAliases.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-1.5">
                                    {row.rawAliases.slice(0, 4).map((alias) => (
                                      <span
                                        key={alias}
                                        className="px-2 py-0.5 rounded-md bg-[#EAF4EE] dark:bg-[#1B2C24] border border-[#0B5D3B]/15 text-[#063D27] dark:text-[#A7F3D0] text-[10px] font-semibold"
                                      >
                                        {alias}
                                      </span>
                                    ))}
                                    {row.rawAliases.length > 4 && (
                                      <span className="text-[10px] font-semibold text-[#5B6B62] self-center">
                                        +{row.rawAliases.length - 4}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-right tabular-nums">
                            <div className="font-extrabold text-sm text-[#14201A] dark:text-[#ECF3EE]">{row.messCount}</div>
                            <div className="mt-1 ml-auto w-16 h-1.5 rounded-full bg-[#EFF3F0] dark:bg-[#1B2C24] overflow-hidden">
                              <div className="h-full rounded-full bg-[#0B5D3B]" style={{ width: `${row.messCount > 0 ? Math.max(8, Math.round((row.messCount / maxMesses) * 100)) : 0}%` }} />
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-right tabular-nums">
                            <div className="font-extrabold text-sm text-[#14201A] dark:text-[#ECF3EE]">{row.userCount}</div>
                            <div className="mt-1 ml-auto w-16 h-1.5 rounded-full bg-[#EFF3F0] dark:bg-[#1B2C24] overflow-hidden">
                              <div className="h-full rounded-full bg-[#1F7A54]" style={{ width: `${row.userCount > 0 ? Math.max(8, Math.round((row.userCount / maxUsers) * 100)) : 0}%` }} />
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-right tabular-nums">
                            <div className="font-extrabold text-sm text-[#F97316]">{row.seatCount} <span className="text-[11px] font-semibold text-[#5B6B62]">({row.postCount})</span></div>
                            <div className="mt-1 ml-auto w-16 h-1.5 rounded-full bg-[#EFF3F0] dark:bg-[#1B2C24] overflow-hidden">
                              <div className="h-full rounded-full bg-[#F97316]" style={{ width: `${row.seatCount > 0 ? Math.max(8, Math.round((row.seatCount / maxSeats) * 100)) : 0}%` }} />
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={row.enabled}
                              aria-label={
                                bn
                                  ? `${getAreaLabel(row.area, lang)} পেজ চালু বা বন্ধ করুন`
                                  : `Toggle ${getAreaLabel(row.area, lang)} area page`
                              }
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
                              <button
                                type="button"
                                onClick={() => setPreviewAreaSlug(row.area.slug)}
                                className="min-h-[36px] px-2.5 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] inline-flex items-center gap-1 font-semibold hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>{bn ? 'প্রিভিউ' : 'Preview'}</span>
                              </button>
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
                      ));
                      })()}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile cards */}
              <div className="md:hidden space-y-3">
                {areaRows.map((row) => (
                  <div
                    key={row.area.slug}
                    className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center justify-center shrink-0">
                          <MapPin className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] truncate font-bangla">
                            {getAreaLabel(row.area, lang)}
                          </div>
                          <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] truncate">
                            {bn ? row.area.cityBn : row.area.cityEn} · /area/{row.area.slug}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={row.enabled}
                        aria-label={
                          bn
                            ? `${getAreaLabel(row.area, lang)} পেজ চালু বা বন্ধ করুন`
                            : `Toggle ${getAreaLabel(row.area, lang)} area page`
                        }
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
                    {row.rawAliases.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {row.rawAliases.slice(0, 4).map((alias) => (
                          <span
                            key={alias}
                            className="px-1.5 py-0.5 rounded bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#063D27] dark:text-[#A7F3D0] text-[10px] font-medium"
                          >
                            {alias}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                      <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] px-2.5 py-2 text-center">
                        <div className="text-[10px] text-[#5B6B62] dark:text-[#98ABA0]">
                          {bn ? 'মেস' : 'Messes'}
                        </div>
                        <div className="font-bold">{row.messCount}</div>
                      </div>
                      <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] px-2.5 py-2 text-center">
                        <div className="text-[10px] text-[#5B6B62] dark:text-[#98ABA0]">
                          {bn ? 'সদস্য' : 'Users'}
                        </div>
                        <div className="font-bold">{row.userCount}</div>
                      </div>
                      <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] px-2.5 py-2 text-center">
                        <div className="text-[10px] text-[#5B6B62] dark:text-[#98ABA0]">
                          {bn ? 'সিট' : 'Seats'}
                        </div>
                        <div className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                          {row.seatCount}
                        </div>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setPreviewAreaSlug(row.area.slug)}
                        className="flex-1 min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{bn ? 'প্রিভিউ' : 'Preview'}</span>
                      </button>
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

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                {[
                  {
                    label: bn ? `ভিজিট (${rangeDays} দিন)` : `Visits (${rangeDays}d)`,
                    value: analytics.hasAnyData ? analytics.visits : 0,
                    icon: Eye,
                    tone: 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]',
                    bar: 'bg-[#0B5D3B]',
                  },
                  {
                    label: bn ? `সাইনআপ ক্লিক (${rangeDays} দিন)` : `Signup Clicks (${rangeDays}d)`,
                    value: analytics.hasAnyData ? analytics.signupClicks : 0,
                    icon: Users,
                    tone: 'bg-[#ECFDF5] dark:bg-[#10241C] text-[#1F7A54] dark:text-[#6EE7B7]',
                    bar: 'bg-[#1F7A54]',
                  },
                  {
                    label: bn ? `সিট পোস্ট ভিউ (${rangeDays} দিন)` : `Seat Post Views (${rangeDays}d)`,
                    value: analytics.hasAnyData ? analytics.seatViews : 0,
                    icon: Sparkles,
                    tone: 'bg-[#FFF7ED] dark:bg-[#2A1D12] text-[#F97316]',
                    bar: 'bg-[#F97316]',
                  },
                  {
                    label: bn ? `এনকোয়ারি ক্লিক (${rangeDays} দিন)` : `Enquiry Clicks (${rangeDays}d)`,
                    value: analytics.hasAnyData ? analytics.enquiryClicks : 0,
                    icon: Megaphone,
                    tone: 'bg-[#FEF3C7] dark:bg-[#2D220D] text-[#B45309] dark:text-[#FCD34D]',
                    bar: 'bg-[#D97706]',
                  },
                ].map((kpi) => {
                  const Icon = kpi.icon;
                  const totalEvents = Math.max(1, analytics.visits + analytics.signupClicks + analytics.seatViews + analytics.enquiryClicks);
                  const pct = kpi.value > 0 ? Math.max(6, Math.round((kpi.value / totalEvents) * 100)) : 0;
                  return (
                    <div
                      key={kpi.label}
                      className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0] font-bangla">
                          {kpi.label}
                        </span>
                        <span className={`w-8 h-8 rounded-xl inline-flex items-center justify-center shrink-0 ${kpi.tone}`}>
                          <Icon className="w-4 h-4" />
                        </span>
                      </div>
                      <div className="text-3xl font-extrabold tabular-nums text-[#14201A] dark:text-[#ECF3EE] leading-none">
                        {kpi.value}
                      </div>
                      <div className="h-1.5 rounded-full bg-[#EFF3F0] dark:bg-[#1B2C24] overflow-hidden">
                        <div className={`h-full rounded-full ${kpi.bar}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>

              {!analytics.hasAnyData ? (
                <div className="rounded-2xl border border-dashed border-[#CBD5CE] dark:border-[#2D4539] bg-white dark:bg-[#13201A] p-8 sm:p-10 text-center space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center justify-center mx-auto">
                    <BarChart3 className="w-6 h-6" />
                  </div>
                  <div className="text-sm font-extrabold text-[#14201A] dark:text-[#ECF3EE] font-bangla">
                    {bn ? 'এখনো কোনো ডেটা নেই' : 'No data yet'}
                  </div>
                  <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] max-w-md mx-auto">
                    {bn
                      ? 'ল্যান্ডিং পেজ ভিজিট, সাইনআপ ক্লিক, সিট ভিউ বা এনকোয়ারি হলে এখানে বাস্তব সংখ্যা ও গ্রাফ দেখা যাবে।'
                      : 'Real counters and stacked charts will populate automatically as visitors browse the landing page and public listings.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Conversion Funnel Strip */}
                  <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h3 className="text-sm font-extrabold text-[#14201A] dark:text-[#ECF3EE] font-bangla">
                        {bn ? 'ল্যান্ডিং কনভার্সন ফানেল' : 'Landing Conversion Funnel'}
                      </h3>
                      <span className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? `গত ${rangeDays} দিন` : `Last ${rangeDays}d`}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {[
                        { label: bn ? '১. পেজ ভিজিট' : '1. Page Visits', val: analytics.visits, color: '#0B5D3B', pct: 100 },
                        {
                          label: bn ? '২. সাইনআপ ক্লিক' : '2. Signup Clicks',
                          val: analytics.signupClicks,
                          color: '#1F7A54',
                          pct: analytics.visits > 0 ? Math.min(100, Math.round((analytics.signupClicks / analytics.visits) * 100)) : 0,
                        },
                        {
                          label: bn ? '৩. সিট ভিউ' : '3. Seat Views',
                          val: analytics.seatViews,
                          color: '#F97316',
                          pct: analytics.visits > 0 ? Math.min(100, Math.round((analytics.seatViews / analytics.visits) * 100)) : 0,
                        },
                        {
                          label: bn ? '৪. এনকোয়ারি' : '4. Enquiries',
                          val: analytics.enquiryClicks,
                          color: '#063D27',
                          pct: analytics.visits > 0 ? Math.min(100, Math.round((analytics.enquiryClicks / analytics.visits) * 100)) : 0,
                        },
                      ].map((step) => (
                        <div key={step.label} className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3.5 space-y-2">
                          <div className="flex items-center justify-between text-xs gap-2">
                            <span className="font-bold text-[#14201A] dark:text-[#ECF3EE] font-bangla">{step.label}</span>
                            <span className="font-extrabold tabular-nums text-[#5B6B62] dark:text-[#98ABA0]">{step.pct}%</span>
                          </div>
                          <div className="text-xl font-extrabold tabular-nums text-[#14201A] dark:text-[#ECF3EE]">{step.val}</div>
                          <div className="h-2 rounded-full bg-[#E3E9E4] dark:bg-[#1B2C24] overflow-hidden">
                            <div className="h-full rounded-full transition-all" style={{ width: `${step.val > 0 ? Math.max(8, step.pct) : 0}%`, backgroundColor: step.color }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <div className="lg:col-span-8 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-4">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <h3 className="text-sm font-extrabold text-[#14201A] dark:text-[#ECF3EE] font-bangla">
                          {bn ? `দৈনিক কার্যক্রম (${rangeDays} দিন)` : `Daily Activity (${rangeDays}d)`}
                        </h3>
                        <div className="flex items-center gap-3 text-[11px] font-semibold text-[#5B6B62] dark:text-[#98ABA0] flex-wrap">
                          <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#0B5D3B]" />{bn ? 'ভিজিট' : 'Visits'}</span>
                          <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#1F7A54]" />{bn ? 'সাইনআপ' : 'Signups'}</span>
                          <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#F97316]" />{bn ? 'সিট ভিউ' : 'Views'}</span>
                          <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#D97706]" />{bn ? 'এনকোয়ারি' : 'Enquiries'}</span>
                        </div>
                      </div>
                      <div className="flex items-end gap-1.5 h-48 pt-4 overflow-x-auto pb-1">
                        {analytics.dailySeries.map((day) => {
                          const total = day.visits + day.signups + day.seatViews + day.enquiries;
                          const pct = total > 0 ? Math.max(8, Math.round((total / maxDailyTotal) * 100)) : 4;
                          const vPct = total > 0 ? (day.visits / total) * 100 : 0;
                          const sPct = total > 0 ? (day.signups / total) * 100 : 0;
                          const wPct = total > 0 ? (day.seatViews / total) * 100 : 0;
                          const ePct = total > 0 ? (day.enquiries / total) * 100 : 0;
                          return (
                            <div
                              key={day.dateKey}
                              className="flex-1 min-w-[20px] h-full flex flex-col justify-end items-center gap-1"
                              title={`${day.dateKey} · V:${day.visits} S:${day.signups} PV:${day.seatViews} E:${day.enquiries}`}
                            >
                              {total > 0 && rangeDays === 7 && (
                                <span className="text-[10px] font-bold tabular-nums text-[#5B6B62] dark:text-[#98ABA0]">
                                  {total}
                                </span>
                              )}
                              <div
                                className="w-full rounded-t-md overflow-hidden flex flex-col-reverse bg-[#E3E9E4] dark:bg-[#24372E]"
                                style={{ height: `${pct}%` }}
                              >
                                {total > 0 && (
                                  <>
                                    <div className="w-full bg-[#0B5D3B]" style={{ height: `${vPct}%` }} />
                                    <div className="w-full bg-[#1F7A54]" style={{ height: `${sPct}%` }} />
                                    <div className="w-full bg-[#F97316]" style={{ height: `${wPct}%` }} />
                                    <div className="w-full bg-[#D97706]" style={{ height: `${ePct}%` }} />
                                  </>
                                )}
                              </div>
                              {(rangeDays === 7 || Number(day.label.slice(3)) % 5 === 0) && (
                                <span className="text-[9px] font-semibold text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                                  {day.label}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="lg:col-span-4 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3.5">
                      <h3 className="text-sm font-extrabold text-[#14201A] dark:text-[#ECF3EE] font-bangla">
                        {bn
                          ? `শীর্ষ রেফারার উৎস (${rangeDays} দিন)`
                          : `Top Referrer Sources (${rangeDays}d)`}
                      </h3>
                      {analytics.topReferrers.length === 0 ? (
                        <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                          {bn ? 'কোনো রেফারার তথ্য নেই।' : 'No referrer data yet.'}
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {(() => {
                            const maxRef = Math.max(1, ...analytics.topReferrers.map((x) => x.count));
                            return analytics.topReferrers.map((ref) => (
                              <div
                                key={ref.source}
                                className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4]/70 dark:border-[#24372E] p-3 space-y-1.5"
                              >
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="truncate font-bold text-[#14201A] dark:text-[#ECF3EE]">{ref.source}</span>
                                  <span className="font-extrabold tabular-nums text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0">
                                    {ref.count}
                                  </span>
                                </div>
                                <div className="h-1.5 rounded-full bg-[#E3E9E4] dark:bg-[#1B2C24] overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-[#0B5D3B]"
                                    style={{ width: `${Math.max(8, Math.round((ref.count / maxRef) * 100))}%` }}
                                  />
                                </div>
                              </div>
                            ));
                          })()}
                        </div>
                      )}
                    </div>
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
              {/* Reward Placeholder — OFF (100% Free Now) */}
              <div className="rounded-2xl bg-[#EAF4EE]/65 dark:bg-[#1B2C24]/70 border border-[#0B5D3B]/20 px-4 py-3.5 flex items-start justify-between gap-3 flex-wrap">
                <div className="flex items-start gap-2.5 text-xs text-[#063D27] dark:text-[#A7F3D0]">
                  <Gift className="w-4 h-4 shrink-0 mt-0.5 text-[#F97316]" />
                  <div>
                    <div className="font-bold">
                      {bn ? 'রেফারেল রিওয়ার্ড প্রোগ্রাম — বন্ধ (এখন সম্পূর্ণ ফ্রি)' : 'Referral Rewards — OFF (100% Free Now)'}
                    </div>
                    <div className="text-[11px] opacity-90 mt-0.5">
                      {bn
                        ? 'বর্তমানে শুধু ইনভাইট অ্যাট্রিবিউশন ট্র্যাক করা হয়। কোনো ক্যাশ বোনাস বা পেমেন্ট প্রতিশ্রুতি নেই।'
                        : 'Tracks invite attributions only. No cash bonus or payout promise is active.'}
                    </div>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-white/90 dark:bg-[#13201A] border border-[#0B5D3B]/20 text-[11px] font-bold text-[#5B6B62]">
                  {bn ? 'রিওয়ার্ড: OFF' : 'Rewards: OFF'}
                </span>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0] font-bangla">
                      {bn ? 'কোড নিবন্ধিত' : 'Active Codes'}
                    </span>
                    <span className="w-8 h-8 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center justify-center">
                      <Link2 className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="text-3xl font-extrabold tabular-nums text-[#14201A] dark:text-[#ECF3EE] leading-none">
                    {referralSummary.totalProfiles}
                  </div>
                </div>
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0] font-bangla">
                      {bn ? 'সাইনআপ ক্লিক' : 'Signup Clicks'}
                    </span>
                    <span className="w-8 h-8 rounded-xl bg-[#ECFDF5] dark:bg-[#10241C] text-[#1F7A54] dark:text-[#6EE7B7] inline-flex items-center justify-center">
                      <Sparkles className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="text-3xl font-extrabold tabular-nums text-[#14201A] dark:text-[#ECF3EE] leading-none">
                    {referralSummary.totalSignupClicks}
                  </div>
                </div>
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0] font-bangla">
                      {bn ? 'রেফারে যুক্ত' : 'Attributed Joins'}
                    </span>
                    <span className="w-8 h-8 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center justify-center">
                      <Users className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="text-3xl font-extrabold tabular-nums text-[#0B5D3B] dark:text-[#6EE7B7] leading-none">
                    {referralSummary.totalAttributed}
                  </div>
                </div>
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0] font-bangla">
                      {bn ? 'কনভার্সন রেট' : 'Conversion'}
                    </span>
                    <span className="w-8 h-8 rounded-xl bg-[#FFF7ED] dark:bg-[#2A1D12] text-[#F97316] inline-flex items-center justify-center">
                      <Trophy className="w-4 h-4" />
                    </span>
                  </div>
                  <div className="text-3xl font-extrabold tabular-nums text-[#F97316] leading-none">
                    {referralSummary.conversionPct !== null
                      ? `${referralSummary.conversionPct}%`
                      : '—'}
                  </div>
                </div>
              </div>

              <ReferralQrGeneratorCard bn={bn} usersById={usersById} messes={messes} />

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold flex items-center gap-2 font-bangla">
                      <span className="w-8 h-8 rounded-xl bg-[#FFF7ED] dark:bg-[#2A1D12] inline-flex items-center justify-center">
                        <Trophy className="w-4 h-4 text-[#F97316]" />
                      </span>
                      <span>{bn ? 'লিডারবোর্ড (শীর্ষ ইনভাইটার)' : 'Leaderboard (Top Referrers)'}</span>
                    </h3>
                  </div>
                  {referralSummary.topReferrers.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#CBD5CE] dark:border-[#2D4539] p-6 text-center text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                      {bn ? 'এখনো কোনো রেফারেল সাইনআপ নেই।' : 'No attributed referrals yet.'}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {(() => {
                        const maxCount = Math.max(1, ...referralSummary.topReferrers.map((x) => x.count));
                        return referralSummary.topReferrers.map((item, idx) => (
                          <button
                            key={item.uid}
                            type="button"
                            onClick={() => onOpenUser(item.uid)}
                            className={`w-full rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer space-y-1.5 ${
                              idx === 0
                                ? 'bg-[#FFF7ED]/70 dark:bg-[#241910] border-[#FED7AA] dark:border-[#5C3415]'
                                : 'bg-[#F7F8F5] dark:bg-[#0D1612] border-[#E3E9E4] dark:border-[#24372E] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="inline-flex items-center gap-2.5 min-w-0">
                                <span
                                  className={`w-7 h-7 rounded-lg inline-flex items-center justify-center text-xs font-extrabold shrink-0 ${
                                    idx === 0
                                      ? 'bg-[#F97316] text-white shadow-xs'
                                      : idx === 1
                                        ? 'bg-[#0B5D3B] text-white'
                                        : idx === 2
                                          ? 'bg-[#063D27] text-white'
                                          : 'bg-[#E3E9E4] dark:bg-[#24372E] text-[#5B6B62]'
                                  }`}
                                >
                                  {idx + 1}
                                </span>
                                <span className="font-bold text-[#14201A] dark:text-[#ECF3EE] truncate font-bangla">{item.name}</span>
                              </span>
                              <span className="font-extrabold tabular-nums text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0">
                                {item.count} {bn ? 'জন' : 'joins'}
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-[#E3E9E4] dark:bg-[#1B2C24] overflow-hidden">
                              <div
                                className={`h-full rounded-full ${idx === 0 ? 'bg-[#F97316]' : 'bg-[#0B5D3B]'}`}
                                style={{ width: `${Math.max(10, Math.round((item.count / maxCount) * 100))}%` }}
                              />
                            </div>
                          </button>
                        ));
                      })()}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3.5">
                  <h3 className="text-sm font-extrabold flex items-center gap-2 font-bangla">
                    <span className="w-8 h-8 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] inline-flex items-center justify-center">
                      <Users className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    </span>
                    <span>{bn ? 'সাম্প্রতিক অ্যাট্রিবিউশন' : 'Recent Attributions'}</span>
                  </h3>
                  {referralSummary.recentAttributed.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#CBD5CE] dark:border-[#2D4539] p-6 text-center text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                      {bn ? 'এখনো কোনো ডেটা নেই।' : 'No data yet.'}
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                      {referralSummary.recentAttributed.map((r) => (
                        <div
                          key={r.userId}
                          className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4]/80 dark:border-[#24372E] px-3.5 py-2.5 text-xs flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => onOpenUser(r.userId)}
                              className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline truncate cursor-pointer font-bangla"
                            >
                              {usersById.get(r.userId)?.name || `${r.userId.slice(0, 8)}…`}
                            </button>
                            <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] font-mono">
                              via {r.referrerCode}
                            </div>
                          </div>
                          <span className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#98ABA0] tabular-nums shrink-0">
                            {formatDateTime(r.createdAtMs, lang)}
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
              6. FEATURED & VERIFIED MESS PROGRAM
          ================================================================ */}
          {subTab === 'verified' && (
            <div className="space-y-4">
              <div className="inline-flex rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] p-1">
                <button
                  type="button"
                  onClick={() => setProgramView('verified')}
                  className={`min-h-[38px] px-4 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                    programView === 'verified' ? 'bg-[#0B5D3B] text-white' : 'text-[#5B6B62]'
                  }`}
                >
                  <BadgeCheck className="w-4 h-4" />
                  <span>{bn ? 'ভেরিফায়েড ব্যাজ' : 'Verified Badge'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setProgramView('featured')}
                  className={`min-h-[38px] px-4 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                    programView === 'featured' ? 'bg-[#F97316] text-white' : 'text-[#5B6B62]'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{bn ? 'ফিচার্ড মেস' : 'Featured Mess'}</span>
                </button>
              </div>

              {programView === 'featured' ? (
                <FeaturedMessSpotlightPanel
                  bn={bn}
                  canPublish={canBroadcast}
                  actorEmail={actorEmail}
                  messes={messes}
                />
              ) : (
                <>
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
                </>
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
      {/* Area Page Preview Modal */}
      {previewAreaSlug && (() => {
        const row = areaRows.find((r) => r.area.slug === previewAreaSlug);
        if (!row) return null;
        const label = getAreaLabel(row.area, lang);
        const city = bn ? row.area.cityBn : row.area.cityEn;
        const previewTitle =
          row.seoTitle ||
          (bn
            ? `${row.area.nameBn} মেসের খালি সিট ও রুম — মেস ফ্যামিলি`
            : `Mess Seats & Rooms in ${row.area.nameEn} — MessFamily`);
        const previewDesc =
          row.seoDescription ||
          (bn
            ? `${label} (${city}) এলাকায় ${row.messCount}টি মেস, ${row.userCount} জন সদস্য এবং ${row.seatCount}টি প্রকাশিত খালি সিট আছে।`
            : `${row.messCount} messes, ${row.userCount} users, and ${row.seatCount} published vacant seats in ${label} (${city}).`);
        return (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-[#14201A]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setPreviewAreaSlug(null);
            }}
          >
            <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold">
                  {bn ? 'এলাকা পেজ প্রিভিউ:' : 'Area Page Preview:'}{' '}
                  <span className="text-[#0B5D3B] dark:text-[#6EE7B7]">{label}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setPreviewAreaSlug(null)}
                  className="w-9 h-9 rounded-lg hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-1">
                <div className="text-[11px] text-[#5B6B62] truncate">
                  {canonicalOrigin}/area/{row.area.slug}
                </div>
                <div className="text-sm font-semibold text-[#1A0DAB] dark:text-[#93C5FD]">
                  {previewTitle}
                </div>
                <p className="text-xs text-[#4D5156] dark:text-[#CBD5E1]">{previewDesc}</p>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                <div className="rounded-xl bg-[#EAF4EE]/60 dark:bg-[#1B2C24] p-2.5">
                  <div className="text-[10px] text-[#5B6B62]">{bn ? 'মেস' : 'Messes'}</div>
                  <div className="text-lg font-bold text-[#063D27] dark:text-[#A7F3D0]">{row.messCount}</div>
                </div>
                <div className="rounded-xl bg-[#EAF4EE]/60 dark:bg-[#1B2C24] p-2.5">
                  <div className="text-[10px] text-[#5B6B62]">{bn ? 'সদস্য' : 'Users'}</div>
                  <div className="text-lg font-bold text-[#063D27] dark:text-[#A7F3D0]">{row.userCount}</div>
                </div>
                <div className="rounded-xl bg-[#FFF7ED] dark:bg-[#2E1E10] p-2.5">
                  <div className="text-[10px] text-[#C2410C]">{bn ? 'পাবলিক সিট' : 'Public Seats'}</div>
                  <div className="text-lg font-bold text-[#F97316]">{row.seatCount}</div>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewAreaSlug(null)}
                  className="min-h-[40px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold cursor-pointer"
                >
                  {bn ? 'বন্ধ করুন' : 'Close'}
                </button>
                <a
                  href={`/area/${row.area.slug}`}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[40px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{bn ? 'লাইভ পেজ খুলুন' : 'Open Live Page'}</span>
                </a>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
