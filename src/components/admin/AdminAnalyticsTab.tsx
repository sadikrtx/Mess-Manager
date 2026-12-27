import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  CalendarDays,
  ChevronDown,
  DoorOpen,
  Download,
  Heart,
  Lightbulb,
  MapPin,
  Megaphone,
  MessageSquare,
  RefreshCw,
  Scale,
  Search,
  Share2,
  Sparkles,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { DualGrowthChart } from './AdminAnalyticsCharts';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import {
  buildAreaAnalyticsCsv,
  buildChurnRiskCsv,
  buildDemandSupplyCsv,
  buildFullSummaryCsv,
  buildGrowthCsv,
  buildGrowthSeries,
  buildRetentionCsv,
  buildSeatFunnelCsv,
  computeAnalyticsInsights,
  computeAreaAnalytics,
  computeChurnRiskMesses,
  computeDelta,
  computeEnquiriesInRange,
  computeFeedEngagement,
  computePublicTransparencySummary,
  computeRetentionStats,
  computeSeatDemandVsSupply,
  computeSeatFunnel,
  computeSeatsPublishedInRange,
  downloadCsvFile,
  resolveAnalyticsRange,
  type AnalyticsRangePreset,
  type AreaSortKey,
  type MetricDelta,
} from '../../lib/adminAnalyticsEngine';
import {
  fetchAdminAnalyticsDataset,
  type AdminAnalyticsDataset,
} from '../../lib/adminAnalyticsService';
import {
  computeUserActiveWindows,
  getMessStatusBadgeClass,
  getMessStatusLabel,
} from '../../lib/adminIntelligenceEngine';
import { maskEmailForDisplay } from '../../lib/adminConfig';
import { formatMessShortId, normalizeCanonicalArea } from '../../lib/areaDiscoveryEngine';
import { addDaysYMD, getTodayDhakaYMD } from '../../lib/dateUtils';

interface AdminAnalyticsTabProps {
  canBroadcast: boolean;
  onOpenMess: (messId: string) => void;
  onBroadcastMess: (mess: { id: string; name: string }) => void;
  onBroadcastInactive: () => void;
}

type ChurnFilter = 'all' | 'no_activity_14d' | 'manager_inactive' | 'at_risk_31d';

function DeltaPill({
  delta,
  bn,
  suffix = '',
}: {
  delta: MetricDelta;
  bn: boolean;
  suffix?: string;
}) {
  if (delta.diff === 0) {
    return (
      <span className="text-[11px] font-semibold text-[#6B7F74] dark:text-[#869B8F] tabular-nums">
        {bn ? '০ পরিবর্তন' : '0 change'}
      </span>
    );
  }
  const positive = delta.direction === 'up';
  const sign = positive ? '+' : '';
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[11px] font-bold tabular-nums ${
        positive
          ? 'text-[#0B5D3B] dark:text-[#6EE7B7]'
          : 'text-red-600 dark:text-red-400'
      }`}
    >
      {positive ? (
        <TrendingUp className="w-3 h-3 shrink-0" />
      ) : (
        <TrendingDown className="w-3 h-3 shrink-0" />
      )}
      <span>
        {sign}
        {delta.diff}
        {suffix}
        {delta.pct !== null ? ` (${sign}${delta.pct}%)` : ''}
      </span>
    </span>
  );
}

function MiniSparkline({
  values,
  color = '#0B5D3B',
  gradientId,
}: {
  values: number[];
  color?: string;
  gradientId: string;
}) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(1, max - min);
  const w = 88;
  const h = 28;
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - 3 - ((v - min) / range) * (h - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const linePath = `M${pts.join(' L')}`;
  const areaPath = `${linePath} L${w},${h} L0,${h} Z`;
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="w-[88px] h-7 shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradientId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function retentionHeatClass(rate: number | null): string {
  if (rate === null) {
    return 'bg-[#F3F5F2] dark:bg-[#192820] text-[#788A80] dark:text-[#7D9185]';
  }
  if (rate >= 70) return 'bg-[#0B5D3B] text-white';
  if (rate >= 50) return 'bg-[#0B5D3B]/75 text-white';
  if (rate >= 30) return 'bg-[#0B5D3B]/40 text-[#063D27] dark:text-white';
  if (rate >= 15) return 'bg-[#0B5D3B]/20 text-[#0B5D3B] dark:text-[#A7F3D0]';
  return 'bg-[#F97316]/18 text-[#C2410C] dark:text-[#FDBA74]';
}

export const AdminAnalyticsTab: React.FC<AdminAnalyticsTabProps> = ({
  canBroadcast,
  onOpenMess,
  onBroadcastMess,
  onBroadcastInactive,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();
  const todayYMD = getTodayDhakaYMD();

  const [dataset, setDataset] = useState<AdminAnalyticsDataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [preset, setPreset] = useState<AnalyticsRangePreset>('30d');
  const [customFrom, setCustomFrom] = useState<string>(() => addDaysYMD(todayYMD, -29));
  const [customTo, setCustomTo] = useState<string>(todayYMD);

  const [areaQuery, setAreaQuery] = useState('');
  const [areaSortKey, setAreaSortKey] = useState<AreaSortKey>('messCount');
  const [areaSortDir, setAreaSortDir] = useState<'asc' | 'desc'>('desc');
  const [churnFilter, setChurnFilter] = useState<ChurnFilter>('all');

  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const loadDataset = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const result = await fetchAdminAnalyticsDataset();
      setDataset(result);
    } catch (err) {
      console.error('Failed to load analytics dataset:', err);
      setError(
        bn
          ? 'অ্যানালিটিক্সের তথ্য লোড করা যায়নি। আবার চেষ্টা করুন।'
          : 'Failed to load analytics data. Please try again.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadDataset(false);
  }, []);

  const range = useMemo(
    () =>
      resolveAnalyticsRange(
        preset,
        customFrom,
        customTo,
        dataset?.earliestYMD ?? null,
        lang,
        todayYMD
      ),
    [preset, customFrom, customTo, dataset?.earliestYMD, lang, todayYMD]
  );

  const computed = useMemo(() => {
    if (!dataset) return null;
    const nowMs = dataset.loadedAtMs;
    const activeWindows = computeUserActiveWindows(dataset.users, nowMs);
    const growth = buildGrowthSeries(dataset.users, dataset.messes, range);
    const retention = computeRetentionStats(dataset.users, nowMs);
    const unassignedLabel = bn ? 'অন্যান্য' : 'Unspecified';

    const areas = computeAreaAnalytics({
      messes: dataset.messes,
      members: dataset.members,
      posts: dataset.posts,
      statsByPostId: dataset.statsByPostId,
      range,
      nowMs,
      unassignedLabel,
      lang,
    });

    const funnelBundle = computeSeatFunnel({
      messes: dataset.messes,
      posts: dataset.posts,
      statsList: dataset.statsList,
      statsReadable: dataset.statsReadable,
      members: dataset.members,
      range,
    });

    const churnAll = computeChurnRiskMesses(
      dataset.messes,
      dataset.memberCountByMess,
      nowMs
    );

    const transparency = computePublicTransparencySummary(dataset.perfDocs);

    const feed = computeFeedEngagement({
      feedPosts: dataset.feedPosts,
      feedComments: dataset.feedComments,
      feedInterests: dataset.feedInterests,
      feedReadable: dataset.feedReadable,
      range,
    });

    const demandSupply = computeSeatDemandVsSupply({
      areas,
      feedPosts: dataset.feedPosts,
      range,
      lang,
      unassignedLabel,
    });

    const compareStart =
      range.preset === 'all' ? addDaysYMD(range.endYMD, -29) : range.startYMD;
    const seatsPubCurr = computeSeatsPublishedInRange(
      dataset.posts,
      compareStart,
      range.endYMD
    );
    const seatsPubPrev = computeSeatsPublishedInRange(
      dataset.posts,
      range.prevStartYMD,
      range.prevEndYMD
    );

    const enqCurr =
      range.preset === 'all'
        ? computeEnquiriesInRange(dataset.statsList, compareStart, range.endYMD)
        : funnelBundle.current.enquiriesCount;

    // Exact mutually exclusive member breakdown (sums strictly to loaded members!)
    let activeAppMembers = 0;
    let offlineActiveMembers = 0;
    let leftMembers = 0;
    for (const m of dataset.members) {
      if (m.status === 'left') {
        leftMembers += 1;
      } else if (m.isOffline || !m.uid) {
        offlineActiveMembers += 1;
      } else {
        activeAppMembers += 1;
      }
    }
    const membersReconciledSum = activeAppMembers + offlineActiveMembers + leftMembers;

    // Meal-rate stats from messPerformanceReports
    const mealRateRows = dataset.perfDocs
      .filter(
        (d) =>
          typeof d.avgMealRate === 'number' &&
          Number.isFinite(d.avgMealRate) &&
          (d.avgMealRate ?? 0) > 0
      )
      .sort((a, b) => (b.avgMealRate ?? 0) - (a.avgMealRate ?? 0));
    const avgMealRate =
      mealRateRows.length > 0
        ? mealRateRows.reduce((acc, r) => acc + (r.avgMealRate ?? 0), 0) /
          mealRateRows.length
        : null;
    const mealUp = mealRateRows.filter((r) => r.mealRateTrend === 'up').length;
    const mealDown = mealRateRows.filter((r) => r.mealRateTrend === 'down').length;
    const mealStable = mealRateRows.filter((r) => r.mealRateTrend === 'stable').length;

    const userDelta = computeDelta(growth.totalNewUsers, growth.prevNewUsers);
    const messDelta = computeDelta(growth.totalNewMesses, growth.prevNewMesses);
    const seatDelta = computeDelta(seatsPubCurr, seatsPubPrev);
    const enquiryDelta = computeDelta(enqCurr, funnelBundle.prevEnquiries);
    const feedPostsDelta = computeDelta(feed.postsTotal, feed.prevPostsTotal);
    const feedCommentsDelta = computeDelta(feed.commentsCount, feed.prevCommentsCount);
    const feedSharesDelta = computeDelta(feed.sharesCount, feed.prevSharesCount);

    const insights = computeAnalyticsInsights({
      areas,
      demandSupply,
      churnAll,
      retention,
      userDelta,
      perfDocs: dataset.perfDocs,
      rangeLabel: range.label,
    });

    // Reconciliation totals across canonical areas
    const areaSums = areas.reduce(
      (acc, r) => ({
        messCount: acc.messCount + r.messCount,
        totalMembers: acc.totalMembers + r.totalMembers,
        vacantSeats: acc.vacantSeats + r.vacantSeats,
        publishedPosts: acc.publishedPosts + r.publishedPosts,
        views: acc.views + r.views,
        enquiries: acc.enquiries + r.enquiries,
      }),
      {
        messCount: 0,
        totalMembers: 0,
        vacantSeats: 0,
        publishedPosts: 0,
        views: 0,
        enquiries: 0,
      }
    );

    return {
      activeWindows,
      growth,
      retention,
      areas,
      areaSums,
      funnel: funnelBundle.current,
      totalVacantSeatsNow: funnelBundle.totalVacantSeatsNow,
      totalEnquiriesAllTime: funnelBundle.totalEnquiriesAllTime,
      userDelta,
      messDelta,
      seatDelta,
      enquiryDelta,
      activeAppMembers,
      offlineActiveMembers,
      leftMembers,
      membersReconciledSum,
      churnAll,
      transparency,
      feed,
      feedPostsDelta,
      feedCommentsDelta,
      feedSharesDelta,
      demandSupply,
      mealRateRows,
      avgMealRate,
      mealUp,
      mealDown,
      mealStable,
      insights,
    };
  }, [dataset, range, bn, lang]);

  const filteredAreas = useMemo(() => {
    if (!computed) return [];
    const q = areaQuery.trim().toLowerCase();
    const list = q
      ? computed.areas.filter((r) => r.area.toLowerCase().includes(q))
      : computed.areas;
    return [...list].sort((a, b) => {
      if (areaSortKey === 'area') {
        const cmp = a.area.localeCompare(b.area);
        return areaSortDir === 'asc' ? cmp : -cmp;
      }
      const diff = (a[areaSortKey] ?? 0) - (b[areaSortKey] ?? 0);
      return areaSortDir === 'asc' ? diff : -diff;
    });
  }, [computed, areaQuery, areaSortKey, areaSortDir]);

  const filteredChurn = useMemo(() => {
    if (!computed) return [];
    if (churnFilter === 'no_activity_14d') {
      return computed.churnAll.filter((r) => r.noActivity14d);
    }
    if (churnFilter === 'manager_inactive') {
      return computed.churnAll.filter((r) => r.managerInactive14d);
    }
    if (churnFilter === 'at_risk_31d') {
      return computed.churnAll.filter(
        (r) => r.status === 'at_risk' || r.status === 'inactive_90'
      );
    }
    return computed.churnAll;
  }, [computed, churnFilter]);

  const toggleAreaSort = (key: AreaSortKey) => {
    if (areaSortKey === key) {
      setAreaSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setAreaSortKey(key);
      setAreaSortDir(key === 'area' ? 'asc' : 'desc');
    }
  };

  const handleExport = (kind: 'summary' | 'growth' | 'areas' | 'retention' | 'funnel' | 'demand' | 'churn') => {
    if (!dataset || !computed) return;
    setExportOpen(false);
    const stamp = `${range.startYMD}_${range.endYMD}`;
    if (kind === 'summary') {
      downloadCsvFile(
        `messfamily-analytics-summary-${stamp}.csv`,
        buildFullSummaryCsv({
          rangeLabel: range.label,
          totalUsers: dataset.users.length,
          totalMesses: dataset.messes.length,
          totalMembers: dataset.totalMembersIncludingOffline,
          activeAppMembers: computed.activeAppMembers,
          offlineMembers: computed.offlineActiveMembers,
          leftMembers: computed.leftMembers,
          newUsers: computed.growth.totalNewUsers,
          newMesses: computed.growth.totalNewMesses,
          vacantSeats: computed.totalVacantSeatsNow,
          enquiries: computed.funnel.enquiriesCount,
          joins: computed.funnel.joinsCount,
          retention7dPct: computed.retention.rate7d,
          retention7dSample: computed.retention.eligible7d,
          feedPosts: computed.feed.postsTotal,
          feedComments: computed.feed.commentsCount,
          feedShares: computed.feed.sharesCount,
        })
      );
    } else if (kind === 'growth') {
      downloadCsvFile(
        `messfamily-growth-${stamp}.csv`,
        buildGrowthCsv(computed.growth.buckets)
      );
    } else if (kind === 'areas') {
      downloadCsvFile(
        `messfamily-areas-${stamp}.csv`,
        buildAreaAnalyticsCsv(filteredAreas)
      );
    } else if (kind === 'retention') {
      downloadCsvFile(
        `messfamily-retention-${stamp}.csv`,
        buildRetentionCsv(computed.retention)
      );
    } else if (kind === 'funnel') {
      downloadCsvFile(
        `messfamily-funnel-${stamp}.csv`,
        buildSeatFunnelCsv(computed.funnel, range.label)
      );
    } else if (kind === 'demand') {
      downloadCsvFile(
        `messfamily-demand-supply-${stamp}.csv`,
        buildDemandSupplyCsv(computed.demandSupply)
      );
    } else {
      downloadCsvFile(
        `messfamily-churn-risk-${stamp}.csv`,
        buildChurnRiskCsv(filteredChurn)
      );
    }
    showToast(bn ? 'CSV ডাউনলোড শুরু হয়েছে' : 'CSV export downloaded', 'success');
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="rounded-3xl bg-gradient-to-br from-[#0B5D3B]/90 to-[#063D27] p-5 flex items-center justify-between gap-4">
          <div className="space-y-2 flex-1">
            <div className="h-5 w-40 rounded-lg bg-white/20 animate-pulse" />
            <div className="h-3.5 w-64 max-w-full rounded-lg bg-white/15 animate-pulse" />
          </div>
          <div className="h-9 w-36 rounded-xl bg-white/15 animate-pulse hidden sm:block" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="h-3 w-20 rounded bg-[#E3E9E4] dark:bg-[#24372E] animate-pulse" />
                <div className="h-7 w-7 rounded-lg bg-[#EAF4EE] dark:bg-[#1B2C24] animate-pulse" />
              </div>
              <div className="flex items-end justify-between gap-2">
                <div className="h-7 w-16 rounded bg-[#E3E9E4] dark:bg-[#24372E] animate-pulse" />
                <div className="h-6 w-20 rounded bg-[#EAF4EE] dark:bg-[#1B2C24] animate-pulse" />
              </div>
              <div className="h-2.5 w-full rounded bg-[#F3F5F2] dark:bg-[#182820] animate-pulse" />
            </div>
          ))}
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="h-4 w-44 rounded bg-[#E3E9E4] dark:bg-[#24372E] animate-pulse" />
            <div className="h-8 w-28 rounded-lg bg-[#F3F5F2] dark:bg-[#182820] animate-pulse" />
          </div>
          <div className="h-44 flex items-end gap-2 pt-4">
            {[28, 45, 36, 62, 54, 78, 66, 84, 72, 90, 68, 95].map((h, idx) => (
              <div
                key={idx}
                className="flex-1 rounded-t-md bg-[#EAF4EE] dark:bg-[#1B2C24] animate-pulse"
                style={{ height: `${h}%` }}
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error || !dataset || !computed) {
    return (
      <div className="rounded-3xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-8 text-center max-w-lg mx-auto">
        <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-3" />
        <p className="text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-4">
          {error || (bn ? 'তথ্য পাওয়া যায়নি' : 'No analytics data available')}
        </p>
        <button
          type="button"
          onClick={() => void loadDataset(false)}
          className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          <span>{bn ? 'আবার চেষ্টা করুন' : 'Retry'}</span>
        </button>
      </div>
    );
  }

  const maxAreaMesses = Math.max(1, ...filteredAreas.map((r) => r.messCount));
  const maxDemandSupply = Math.max(
    1,
    ...computed.demandSupply.map((r) => Math.max(r.demandCount + r.enquiries, r.supplySeats))
  );
  const maxMealRate = Math.max(1, ...computed.mealRateRows.map((r) => r.avgMealRate ?? 0));

  // Funnel steps
  const funnelMax = Math.max(
    1,
    computed.funnel.postsCount,
    computed.funnel.viewsCount,
    computed.funnel.enquiriesCount,
    computed.funnel.joinsCount
  );
  const funnelSteps = [
    {
      id: 'posts',
      label: bn ? 'প্রকাশিত সিট পোস্ট' : 'Seat Posts',
      count: computed.funnel.postsCount,
      sub: bn ? 'সক্রিয় ও পূর্বের' : 'Non-draft posts',
      color: '#0B5D3B',
    },
    {
      id: 'views',
      label: bn ? 'ভিউ (আগ্রহ)' : 'Post Views',
      count: computed.funnel.viewsCount,
      sub:
        computed.funnel.viewPerPost !== null
          ? bn
            ? `পোস্টপ্রতি গড় ${computed.funnel.viewPerPost}`
            : `${computed.funnel.viewPerPost} / post`
          : '—',
      color: '#1F7A54',
    },
    {
      id: 'enquiries',
      label: bn ? 'এনকোয়ারি / যোগাযোগ' : 'Enquiries',
      count: computed.funnel.enquiriesCount,
      sub:
        computed.funnel.enqPerViewPct !== null
          ? `${computed.funnel.enqPerViewPct}% ${bn ? 'ভিউ থেকে' : 'of views'}`
          : '—',
      color: '#F97316',
    },
    {
      id: 'joins',
      label: bn ? 'নতুন অ্যাপ মেম্বার যোগ' : 'Member Joins',
      count: computed.funnel.joinsCount,
      sub:
        computed.funnel.joinPerEnqPct !== null
          ? `${computed.funnel.joinPerEnqPct}% ${bn ? 'এনকোয়ারি অনুপাত' : 'vs enquiries'}`
          : bn
            ? 'ম্যানেজার বাদে'
            : 'Excl. creators',
      color: '#063D27',
    },
  ];

  const sortIcon = (key: AreaSortKey) => {
    if (areaSortKey !== key) return <ArrowUpDown className="w-3 h-3 opacity-50" />;
    return areaSortDir === 'desc' ? (
      <ArrowDown className="w-3 h-3 text-[#F97316]" />
    ) : (
      <ArrowUp className="w-3 h-3 text-[#F97316]" />
    );
  };

  return (
    <div className="space-y-5">
      {/* Control Toolbar — Deep Green Editorial Analytics Hero */}
      <section className="rounded-3xl bg-gradient-to-br from-[#0B5D3B] via-[#094F32] to-[#063D27] text-white shadow-soft p-4 sm:p-5 space-y-4 relative overflow-hidden">
        <div className="pointer-events-none absolute -right-12 -top-12 w-48 h-48 rounded-full bg-white/[0.06]" />
        <div className="pointer-events-none absolute right-24 -bottom-16 w-40 h-40 rounded-full bg-[#F97316]/[0.12]" />
        <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="w-9 h-9 rounded-xl bg-white/15 border border-white/15 inline-flex items-center justify-center shrink-0">
                <Activity className="w-4.5 h-4.5 text-[#FDBA74]" />
              </span>
              <h2 className="text-lg sm:text-xl font-extrabold text-white tracking-tight font-bangla">
                {bn ? 'অ্যানালিটিক্স প্রো' : 'Analytics Pro'}
              </h2>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-white/15 border border-white/15 text-emerald-100 text-[11px] font-bold">
                <CalendarDays className="w-3 h-3" />
                <span>{range.label}</span>
              </span>
            </div>
            <p className="text-xs text-emerald-100/85 mt-1.5 font-bangla max-w-2xl">
              {bn
                ? 'একই লাইভ উৎস থেকে সমন্বিত সংখ্যা — ড্যাশবোর্ড, মেস ও ইউজার ট্যাবের সাথে শতভাগ মিলে যায়।'
                : 'Single-source live metrics reconciled identically with Dashboard, Messes, and Users.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex rounded-xl bg-black/20 border border-white/15 p-1 overflow-x-auto max-w-full">
              {(
                [
                  { id: '7d', bn: '৭ দিন', en: '7d' },
                  { id: '30d', bn: '৩০ দিন', en: '30d' },
                  { id: '90d', bn: '৯০ দিন', en: '90d' },
                  { id: 'all', bn: 'সব সময়', en: 'All' },
                  { id: 'custom', bn: 'কাস্টম', en: 'Custom' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPreset(opt.id)}
                  className={`min-h-[34px] px-2.5 sm:px-3 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    preset === opt.id
                      ? 'bg-white text-[#063D27] shadow-xs'
                      : 'text-emerald-100 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {bn ? opt.bn : opt.en}
                </button>
              ))}
            </div>

            {/* Export CSV Menu */}
            <div ref={exportRef} className="relative">
              <button
                type="button"
                onClick={() => setExportOpen((v) => !v)}
                className="min-h-[42px] px-3.5 rounded-xl bg-[#F97316] hover:bg-[#EA650D] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{bn ? 'CSV এক্সপোর্ট' : 'Export CSV'}</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {exportOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 z-40 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl p-1.5">
                  {(
                    [
                      { id: 'summary', bn: 'সম্পূর্ণ সারাংশ (সব সংখ্যা)', en: 'Full Summary (Reconciled)' },
                      { id: 'growth', bn: 'গ্রোথ সিরিজ', en: 'Growth Series' },
                      { id: 'areas', bn: 'এলাকাভিত্তিক র‍্যাংকিং', en: 'Area Analytics' },
                      { id: 'retention', bn: 'কোহোর্ট রিটেনশন', en: 'Retention Cohorts' },
                      { id: 'funnel', bn: 'সিট ফানেল', en: 'Seat Funnel' },
                      { id: 'demand', bn: 'চাহিদা বনাম সরবরাহ', en: 'Demand vs Supply' },
                      { id: 'churn', bn: 'ঝুঁকিপূর্ণ মেস তালিকা', en: 'Churn Risk Messes' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleExport(item.id)}
                      className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] transition-colors cursor-pointer"
                    >
                      {bn ? item.bn : item.en}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void loadDataset(true)}
              disabled={refreshing}
              aria-label={bn ? 'রিফ্রেশ করুন' : 'Refresh analytics'}
              className="min-h-[42px] px-3 rounded-xl border border-white/20 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Custom Range Dates */}
        {preset === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-[#EFF3F0] dark:border-[#203028] text-xs">
            <label className="inline-flex items-center gap-2 font-semibold text-[#55695E] dark:text-[#9BB0A3]">
              <span>{bn ? 'শুরু:' : 'From:'}</span>
              <input
                type="date"
                value={customFrom}
                max={todayYMD}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="min-h-[38px] px-2.5 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#182820] text-[#14201A] dark:text-[#ECF3EE]"
              />
            </label>
            <label className="inline-flex items-center gap-2 font-semibold text-[#55695E] dark:text-[#9BB0A3]">
              <span>{bn ? 'শেষ:' : 'To:'}</span>
              <input
                type="date"
                value={customTo}
                max={todayYMD}
                onChange={(e) => setCustomTo(e.target.value)}
                className="min-h-[38px] px-2.5 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#182820] text-[#14201A] dark:text-[#ECF3EE]"
              />
            </label>
          </div>
        )}
      </section>

      {/* Single-Source Reconciliation Bar (Users / Messes / Members Active+Offline+Left / Seats) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-[#55695E] dark:text-[#9BB0A3]">
            <span className="font-bold font-bangla">{bn ? 'মোট ইউজার' : 'Total Users'}</span>
            <span className="w-8 h-8 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] inline-flex items-center justify-center">
              <Users className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
            </span>
          </div>
          <div className="flex items-end justify-between gap-2">
            <p className="text-3xl font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums leading-none">
              {dataset.users.length}
            </p>
            <MiniSparkline
              values={computed.growth.buckets.map((b) => b.cumUsers)}
              color="#0B5D3B"
              gradientId="kpi-spark-users"
            />
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] pt-2 border-t border-[#EFF3F0] dark:border-[#203028]">
            <span className="text-[#6B7F74] tabular-nums">
              {bn ? `${range.label}: +${computed.growth.totalNewUsers}` : `${range.label}: +${computed.growth.totalNewUsers}`}
            </span>
            <DeltaPill delta={computed.userDelta} bn={bn} />
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-[#55695E] dark:text-[#9BB0A3]">
            <span className="font-bold font-bangla">{bn ? 'মোট মেস' : 'Total Messes'}</span>
            <span className="w-8 h-8 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] inline-flex items-center justify-center">
              <Building2 className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
            </span>
          </div>
          <div className="flex items-end justify-between gap-2">
            <p className="text-3xl font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums leading-none">
              {dataset.messes.length}
            </p>
            <MiniSparkline
              values={computed.growth.buckets.map((b) => b.cumMesses)}
              color="#1F7A54"
              gradientId="kpi-spark-messes"
            />
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] pt-2 border-t border-[#EFF3F0] dark:border-[#203028]">
            <span className="text-[#6B7F74] tabular-nums">
              {bn ? `${range.label}: +${computed.growth.totalNewMesses}` : `${range.label}: +${computed.growth.totalNewMesses}`}
            </span>
            <DeltaPill delta={computed.messDelta} bn={bn} />
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-[#55695E] dark:text-[#9BB0A3]">
            <span className="font-bold font-bangla">{bn ? 'মোট সদস্য (সমন্বিত)' : 'Members (Reconciled)'}</span>
            <span className="w-8 h-8 rounded-xl bg-[#FFF7ED] dark:bg-[#2A1D12] inline-flex items-center justify-center">
              <UserCheck className="w-4 h-4 text-[#F97316]" />
            </span>
          </div>
          <div className="space-y-2">
            <p className="text-3xl font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums leading-none">
              {dataset.totalMembersIncludingOffline}
            </p>
            {(() => {
              const denom = Math.max(1, dataset.totalMembersIncludingOffline);
              const appW = (computed.activeAppMembers / denom) * 100;
              const offW = (computed.offlineActiveMembers / denom) * 100;
              const leftW = (computed.leftMembers / denom) * 100;
              return (
                <div className="h-2 rounded-full bg-[#EFF3F0] dark:bg-[#1B2C24] overflow-hidden flex">
                  <div className="h-full bg-[#0B5D3B]" style={{ width: `${appW}%` }} title={`App: ${computed.activeAppMembers}`} />
                  <div className="h-full bg-[#F97316]" style={{ width: `${offW}%` }} title={`Offline: ${computed.offlineActiveMembers}`} />
                  <div className="h-full bg-[#94A3B8]" style={{ width: `${leftW}%` }} title={`Left: ${computed.leftMembers}`} />
                </div>
              );
            })()}
          </div>
          <p className="text-[11px] text-[#55695E] dark:text-[#9BB0A3] tabular-nums pt-2 border-t border-[#EFF3F0] dark:border-[#203028]">
            {bn
              ? `অ্যাপ ${computed.activeAppMembers} + অফলাইন ${computed.offlineActiveMembers} + প্রস্থান ${computed.leftMembers}`
              : `App ${computed.activeAppMembers} + Offline ${computed.offlineActiveMembers} + Left ${computed.leftMembers}`}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-[#55695E] dark:text-[#9BB0A3]">
            <span className="font-bold font-bangla">{bn ? 'খালি সিট (প্রকাশিত)' : 'Live Vacant Seats'}</span>
            <span className="w-8 h-8 rounded-xl bg-[#FFF7ED] dark:bg-[#2A1D12] inline-flex items-center justify-center">
              <DoorOpen className="w-4 h-4 text-[#F97316]" />
            </span>
          </div>
          <div className="flex items-end justify-between gap-2">
            <p className="text-3xl font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums leading-none">
              {computed.totalVacantSeatsNow}
            </p>
            <MiniSparkline
              values={computed.growth.buckets.map((b) => b.activeMesses)}
              color="#F97316"
              gradientId="kpi-spark-active-messes"
            />
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] pt-2 border-t border-[#EFF3F0] dark:border-[#203028]">
            <span className="text-[#6B7F74] tabular-nums">
              {bn ? `এনকোয়ারি: ${computed.funnel.enquiriesCount}` : `Enquiries: ${computed.funnel.enquiriesCount}`}
            </span>
            <DeltaPill delta={computed.enquiryDelta} bn={bn} />
          </div>
        </div>
      </section>

      {/* Bangla Insight Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {computed.insights.map((ins) => {
          const isWarn = ins.tone === 'warning';
          const isPos = ins.tone === 'positive';
          return (
            <div
              key={ins.id}
              className={`rounded-2xl p-4 border shadow-xs flex flex-col gap-1.5 ${
                isWarn
                  ? 'bg-[#FFF7ED] dark:bg-[#231912] border-[#FED7AA] dark:border-[#5C3415]'
                  : isPos
                    ? 'bg-[#ECFDF5]/80 dark:bg-[#10241C] border-[#BBF7D0] dark:border-[#1E4D38]'
                    : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E]'
              }`}
            >
              <div className="flex items-center gap-2">
                {isWarn ? (
                  <AlertTriangle className="w-4 h-4 text-[#F97316] shrink-0" />
                ) : isPos ? (
                  <Sparkles className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                ) : (
                  <Lightbulb className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                )}
                <h3 className="text-xs font-extrabold text-[#14201A] dark:text-[#ECF3EE] leading-snug">
                  {bn ? ins.titleBn : ins.titleEn}
                </h3>
              </div>
              <p className="text-[11px] text-[#415349] dark:text-[#B9CABC] leading-relaxed">
                {bn ? ins.detailBn : ins.detailEn}
              </p>
            </div>
          );
        })}
      </section>

      {/* Growth Chart (7/30/90d) */}
      <DualGrowthChart
        bn={bn}
        buckets={computed.growth.buckets}
        maxDaily={computed.growth.maxDaily}
        maxCum={computed.growth.maxCum}
        totalNewUsers={computed.growth.totalNewUsers}
        totalNewMesses={computed.growth.totalNewMesses}
        rangeLabel={range.label}
        onExportCsv={() => handleExport('growth')}
      />

      {/* Funnel Visual + Seat Demand vs Supply */}
      <section className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Funnel Visual */}
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-5 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bn ? 'সিট রূপান্তর ফানেল' : 'Seat Conversion Funnel'}
              </h3>
              <p className="text-xs text-[#55695E] dark:text-[#9BB0A3] mt-0.5">
                {range.label} · {bn ? 'পোস্ট → ভিউ → এনকোয়ারি → মেম্বার যোগ' : 'Posts → Views → Enquiries → Joins'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleExport('funnel')}
              className="min-h-[34px] px-2.5 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] text-[11px] font-semibold text-[#14201A] dark:text-[#ECF3EE] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>CSV</span>
            </button>
          </div>

          <div className="space-y-3">
            {funnelSteps.map((step, idx) => {
              const widthPct = Math.max(
                18,
                Math.round((step.count / funnelMax) * 100)
              );
              return (
                <div key={step.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-bold text-[#14201A] dark:text-[#ECF3EE]">
                      {idx + 1}. {step.label}
                    </span>
                    <span className="tabular-nums text-[#55695E] dark:text-[#9BB0A3]">
                      <strong className="text-[#14201A] dark:text-[#ECF3EE] text-sm">
                        {step.count}
                      </strong>{' '}
                      · {step.sub}
                    </span>
                  </div>
                  <div className="h-8 rounded-xl bg-[#F3F5F2] dark:bg-[#192820] overflow-hidden flex items-center">
                    <div
                      className="h-full rounded-xl transition-all duration-500 flex items-center px-3 text-[11px] font-bold text-white tabular-nums"
                      style={{
                        width: `${step.count > 0 ? widthPct : 8}%`,
                        backgroundColor: step.color,
                      }}
                    >
                      {step.count > 0 ? step.count : ''}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <p className="text-[11px] text-[#6B7F74] dark:text-[#869B8F] pt-2 border-t border-[#EFF3F0] dark:border-[#203028]">
            {bn
              ? 'দ্রষ্টব্য: এনকোয়ারি ও মেম্বার যোগ উভয়ই এই সময়সীমার প্রকৃত ডেটা; ম্যানেজাররা (ক্রিয়েটর) যোগের সংখ্যা থেকে বাদ দেওয়া হয়েছে।'
              : 'Note: Both enquiries and member joins reflect the selected window; mess creators are excluded from join conversion.'}
          </p>
        </div>

        {/* Seat Demand vs Supply */}
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-5 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5">
                <Scale className="w-4 h-4 text-[#F97316]" />
                <span>{bn ? 'সিটের চাহিদা বনাম সরবরাহ' : 'Seat Demand vs Supply'}</span>
              </h3>
              <p className="text-xs text-[#55695E] dark:text-[#9BB0A3] mt-0.5">
                {range.label} · {bn ? 'চাহিদা = সিট দরকার পোস্ট + এনকোয়ারি' : 'Demand = seat-needed posts + enquiries'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleExport('demand')}
              className="min-h-[34px] px-2.5 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] text-[11px] font-semibold text-[#14201A] dark:text-[#ECF3EE] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>CSV</span>
            </button>
          </div>

          {computed.demandSupply.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-10 text-xs text-[#6B7F74]">
              {bn ? 'এই সময়সীমায় চাহিদা বা সরবরাহের তথ্য নেই' : 'No demand or supply records in this window'}
            </div>
          ) : (
            <div className="space-y-3.5 flex-1">
              <div className="flex items-center gap-4 text-[11px] text-[#55695E] dark:text-[#9BB0A3]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#F97316]" />
                  <span>{bn ? 'চাহিদা (পোস্ট+এনকোয়ারি)' : 'Demand'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#0B5D3B]" />
                  <span>{bn ? 'সরবরাহ (খালি সিট)' : 'Supply'}</span>
                </span>
              </div>

              {computed.demandSupply.map((row) => {
                const demandTotal = row.demandCount + row.enquiries;
                const dPct = demandTotal > 0 ? Math.max(6, Math.round((demandTotal / maxDemandSupply) * 100)) : 0;
                const sPct = row.supplySeats > 0 ? Math.max(6, Math.round((row.supplySeats / maxDemandSupply) * 100)) : 0;
                return (
                  <div key={row.area} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                        {row.area}
                      </span>
                      <span className="tabular-nums text-[11px] text-[#55695E] dark:text-[#9BB0A3] shrink-0">
                        <span className="text-[#F97316] font-bold">{demandTotal}</span>
                        {' / '}
                        <span className="text-[#0B5D3B] dark:text-[#6EE7B7] font-bold">{row.supplySeats}</span>
                        {row.gap > 0 && (
                          <span className="ml-1.5 text-red-600 dark:text-red-400 font-bold">
                            (+{row.gap})
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-2 rounded-full bg-[#F3F5F2] dark:bg-[#192820] overflow-hidden">
                        <div className="h-full rounded-full bg-[#F97316]" style={{ width: `${dPct}%` }} />
                      </div>
                      <div className="h-2 rounded-full bg-[#F3F5F2] dark:bg-[#192820] overflow-hidden">
                        <div className="h-full rounded-full bg-[#0B5D3B]" style={{ width: `${sPct}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Feed Engagement + Meal-Rate Trend */}
      <section className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Feed Engagement */}
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                <span>{bn ? 'ফিড এনগেজমেন্ট' : 'Feed Engagement'}</span>
              </h3>
              <p className="text-xs text-[#55695E] dark:text-[#9BB0A3] mt-0.5">
                {range.label} · {bn ? 'পোস্ট, মন্তব্য, আগ্রহ ও শেয়ার' : 'Posts, comments, reactions & shares'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#182820] p-3 space-y-1">
              <p className="text-[11px] font-semibold text-[#55695E] dark:text-[#9BB0A3]">
                {bn ? 'পোস্ট' : 'Posts'}
              </p>
              <p className="text-xl font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
                {computed.feed.postsTotal}
              </p>
              <DeltaPill delta={computed.feedPostsDelta} bn={bn} />
            </div>

            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#182820] p-3 space-y-1">
              <p className="text-[11px] font-semibold text-[#55695E] dark:text-[#9BB0A3] inline-flex items-center gap-1">
                <MessageSquare className="w-3 h-3" />
                {bn ? 'মন্তব্য' : 'Comments'}
              </p>
              <p className="text-xl font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
                {computed.feed.commentsCount}
              </p>
              <DeltaPill delta={computed.feedCommentsDelta} bn={bn} />
            </div>

            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#182820] p-3 space-y-1">
              <p className="text-[11px] font-semibold text-[#55695E] dark:text-[#9BB0A3] inline-flex items-center gap-1">
                <Heart className="w-3 h-3 text-[#F97316]" />
                {bn ? 'আগ্রহ' : 'Interests'}
              </p>
              <p className="text-xl font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
                {computed.feed.interestsCount}
              </p>
              <span className="text-[10px] text-[#6B7F74]">{range.label}</span>
            </div>

            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#182820] p-3 space-y-1">
              <p className="text-[11px] font-semibold text-[#55695E] dark:text-[#9BB0A3] inline-flex items-center gap-1">
                <Share2 className="w-3 h-3 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                {bn ? 'শেয়ার' : 'Shares'}
              </p>
              <p className="text-xl font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
                {computed.feed.sharesCount}
              </p>
              <DeltaPill delta={computed.feedSharesDelta} bn={bn} />
            </div>
          </div>

          <div className="pt-3 border-t border-[#EFF3F0] dark:border-[#203028] flex flex-wrap items-center gap-3 text-xs text-[#55695E] dark:text-[#9BB0A3] tabular-nums">
            <span>
              {bn ? 'সিট দরকার পোস্ট:' : 'Seat-needed:'}{' '}
              <strong className="text-[#14201A] dark:text-[#ECF3EE]">{computed.feed.lookingPosts}</strong>
            </span>
            <span>
              {bn ? 'টিপস:' : 'Tips:'}{' '}
              <strong className="text-[#14201A] dark:text-[#ECF3EE]">{computed.feed.tipsPosts}</strong>
            </span>
            <span>
              {bn ? 'সাধারণ / অ্যাডমিন:' : 'General / Admin:'}{' '}
              <strong className="text-[#14201A] dark:text-[#ECF3EE]">{computed.feed.otherPosts}</strong>
            </span>
          </div>
        </div>

        {/* Meal-Rate Trend + Transparency */}
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5">
                <UtensilsCrossed className="w-4 h-4 text-[#F97316]" />
                <span>{bn ? 'মিল রেট ট্রেন্ড ও স্বচ্ছতা' : 'Meal-Rate Trend & Transparency'}</span>
              </h3>
              <p className="text-xs text-[#55695E] dark:text-[#9BB0A3] mt-0.5 tabular-nums">
                {bn
                  ? `রিপোর্টকৃত মেস: ${computed.transparency.reportingMesses} · গড় হিসাব স্বচ্ছতা: ${computed.transparency.avgClarityPct ?? '—'}%`
                  : `Reporting messes: ${computed.transparency.reportingMesses} · Avg clarity: ${computed.transparency.avgClarityPct ?? '—'}%`}
              </p>
            </div>
            {computed.avgMealRate !== null && (
              <span className="text-sm font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums shrink-0">
                ৳{computed.avgMealRate.toFixed(1)}
              </span>
            )}
          </div>

          {computed.mealRateRows.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#6B7F74] dark:text-[#869B8F]">
              {bn
                ? 'এখনো কোনো মেসের মিল রেট রিপোর্ট পাওয়া যায়নি।'
                : 'No published meal-rate reports yet.'}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#182820] py-2">
                  <p className="text-[10px] text-[#6B7F74] font-semibold">{bn ? 'বেড়েছে' : 'Rising'}</p>
                  <p className="text-base font-extrabold text-[#F97316] tabular-nums">{computed.mealUp}</p>
                </div>
                <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#182820] py-2">
                  <p className="text-[10px] text-[#6B7F74] font-semibold">{bn ? 'কমেছে' : 'Falling'}</p>
                  <p className="text-base font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">{computed.mealDown}</p>
                </div>
                <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#182820] py-2">
                  <p className="text-[10px] text-[#6B7F74] font-semibold">{bn ? 'স্থিতিশীল' : 'Stable'}</p>
                  <p className="text-base font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">{computed.mealStable}</p>
                </div>
              </div>
              <div className="space-y-2">
                {computed.mealRateRows.slice(0, 5).map((r) => {
                  const rate = r.avgMealRate ?? 0;
                  const pct = Math.max(8, Math.round((rate / maxMealRate) * 100));
                  return (
                    <button
                      key={r.messId}
                      type="button"
                      onClick={() => onOpenMess(r.messId)}
                      className="w-full text-left space-y-1 group cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-semibold text-[#14201A] dark:text-[#ECF3EE] group-hover:text-[#0B5D3B] dark:group-hover:text-[#6EE7B7] truncate">
                          {r.messName || formatMessShortId(r.messId)}
                        </span>
                        <span className="font-bold tabular-nums shrink-0 text-[#14201A] dark:text-[#ECF3EE]">
                          ৳{rate.toFixed(1)}
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full bg-[#EFF3F0] dark:bg-[#1E2F27] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0B5D3B] group-hover:bg-[#F97316] transition-colors"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-[#EFF3F0] dark:border-[#203028] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B7F74] dark:text-[#869B8F] tabular-nums">
            <span>
              {bn
                ? `গড় ফুড রেটিং: ${computed.transparency.avgFoodRating ?? '—'} (${computed.transparency.totalFoodRatings})`
                : `Food rating: ${computed.transparency.avgFoodRating ?? '—'} (${computed.transparency.totalFoodRatings})`}
            </span>
            <span>
              {bn
                ? `ক্লোজড মাস: ${computed.transparency.totalClosedMonths} / ${computed.transparency.totalTrackedMonths}`
                : `Closed months: ${computed.transparency.totalClosedMonths} / ${computed.transparency.totalTrackedMonths}`}
            </span>
          </div>
        </div>
      </section>

      {/* Cohort Retention Heat Table (with explicit sample size n=...) */}
      <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {bn ? 'কোহোর্ট রিটেনশন হিট টেবিল' : 'Cohort Retention Heat Table'}
            </h3>
            <p className="text-xs text-[#55695E] dark:text-[#9BB0A3] mt-0.5 tabular-nums">
              {bn
                ? `৭ দিন: ${computed.retention.rate7d ?? '—'}% (n=${computed.retention.eligible7d}) · ৩০ দিন: ${computed.retention.rate30d ?? '—'}% (n=${computed.retention.eligible30d}) · সক্রিয় ৩০ দিন: ${computed.retention.stillActive30dCount}/${computed.retention.totalUsers}`
                : `7d: ${computed.retention.rate7d ?? '—'}% (n=${computed.retention.eligible7d}) · 30d: ${computed.retention.rate30d ?? '—'}% (n=${computed.retention.eligible30d}) · Active 30d: ${computed.retention.stillActive30dCount}/${computed.retention.totalUsers}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleExport('retention')}
            className="min-h-[34px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] inline-flex items-center gap-1.5 cursor-pointer self-start"
          >
            <Download className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
            <span>CSV</span>
          </button>
        </div>

        {computed.retention.cohorts.length === 0 ? (
          <p className="text-xs text-[#6B7F74] py-6 text-center">
            {bn ? 'এখনো কোনো রিটেনশন কোহোর্ট নেই' : 'No retention cohorts available yet'}
          </p>
        ) : (
          <>
            {/* Desktop Heat Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-[#E3E9E4] dark:border-[#24372E] text-[#6B7F74] dark:text-[#869B8F]">
                    <th className="pb-2.5 font-semibold">{bn ? 'সপ্তাহ (শুরু)' : 'Week Start'}</th>
                    <th className="pb-2.5 font-semibold text-right">{bn ? 'যোগদান (n)' : 'Joined (n)'}</th>
                    <th className="pb-2.5 font-semibold text-center">{bn ? '৭ দিনের রিটেনশন' : '7d Retention'}</th>
                    <th className="pb-2.5 font-semibold text-center">{bn ? '৩০ দিনের রিটেনশন' : '30d Retention'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFF3F0] dark:divide-[#203028]">
                  {computed.retention.cohorts.map((c) => (
                    <tr key={c.weekStartYMD}>
                      <td className="py-2.5 font-semibold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
                        {c.weekLabel}{' '}
                        <span className="text-[10px] font-normal text-[#6B7F74]">
                          ({c.weekStartYMD})
                        </span>
                      </td>
                      <td className="py-2.5 text-right font-bold tabular-nums text-[#14201A] dark:text-[#ECF3EE]">
                        {c.joined}
                      </td>
                      <td className="py-2 px-3">
                        <div
                          className={`rounded-xl py-1.5 px-3 text-center font-bold tabular-nums ${retentionHeatClass(
                            c.rate7d
                          )}`}
                        >
                          {c.rate7d !== null ? `${c.rate7d}%` : '—'}{' '}
                          <span className="text-[10px] font-normal opacity-90">
                            ({c.retained7d}/{c.eligible7d})
                          </span>
                        </div>
                      </td>
                      <td className="py-2 px-3">
                        <div
                          className={`rounded-xl py-1.5 px-3 text-center font-bold tabular-nums ${retentionHeatClass(
                            c.rate30d
                          )}`}
                        >
                          {c.rate30d !== null ? `${c.rate30d}%` : '—'}{' '}
                          <span className="text-[10px] font-normal opacity-90">
                            ({c.retained30d}/{c.eligible30d})
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cohort Cards */}
            <div className="md:hidden grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {computed.retention.cohorts.slice(0, 6).map((c) => (
                <div
                  key={c.weekStartYMD}
                  className="rounded-xl bg-[#F7F8F5] dark:bg-[#182820] p-3 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#14201A] dark:text-[#ECF3EE]">{c.weekLabel}</span>
                    <span className="text-[#6B7F74] tabular-nums">n={c.joined}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className={`rounded-lg py-1.5 px-2 text-center font-bold tabular-nums ${retentionHeatClass(c.rate7d)}`}>
                      7d: {c.rate7d !== null ? `${c.rate7d}%` : '—'} ({c.retained7d}/{c.eligible7d})
                    </div>
                    <div className={`rounded-lg py-1.5 px-2 text-center font-bold tabular-nums ${retentionHeatClass(c.rate30d)}`}>
                      30d: {c.rate30d !== null ? `${c.rate30d}%` : '—'} ({c.retained30d}/{c.eligible30d})
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Area Bar + Map-Style Ranking Table (with reconciliation totals) */}
      <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>{bn ? 'এলাকাভিত্তিক র‍্যাংকিং ও বিস্তারিত' : 'Area Ranking & Breakdown'}</span>
            </h3>
            <p className="text-xs text-[#55695E] dark:text-[#9BB0A3] mt-0.5 tabular-nums">
              {range.label} ·{' '}
              {bn
                ? `যোগফল যাচাই: ${computed.areaSums.messCount} মেস / ${dataset.messes.length} মোট · ${computed.areaSums.totalMembers} সদস্য`
                : `Sum check: ${computed.areaSums.messCount} / ${dataset.messes.length} messes · ${computed.areaSums.totalMembers} members`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#6B7F74] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={areaQuery}
                onChange={(e) => setAreaQuery(e.target.value)}
                placeholder={bn ? 'এলাকা খুঁজুন…' : 'Filter area…'}
                className="min-h-[36px] pl-8 pr-3 rounded-lg bg-[#F7F8F5] dark:bg-[#182820] border border-[#E3E9E4] dark:border-[#24372E] text-xs outline-none focus:border-[#0B5D3B] w-40 sm:w-48"
              />
            </div>
            <button
              type="button"
              onClick={() => handleExport('areas')}
              className="min-h-[36px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-[#E3E9E4] dark:border-[#24372E] text-[#6B7F74] dark:text-[#869B8F]">
                <th className="pb-2.5 font-semibold w-10">#</th>
                <th className="pb-2.5 font-semibold">
                  <button type="button" onClick={() => toggleAreaSort('area')} className="inline-flex items-center gap-1 cursor-pointer">
                    <span>{bn ? 'এলাকা' : 'Area'}</span>
                    {sortIcon('area')}
                  </button>
                </th>
                <th className="pb-2.5 font-semibold w-44">{bn ? 'বিস্তার' : 'Spread'}</th>
                <th className="pb-2.5 font-semibold text-right">
                  <button type="button" onClick={() => toggleAreaSort('messCount')} className="inline-flex items-center gap-1 cursor-pointer">
                    <span>{bn ? 'মেস' : 'Messes'}</span>
                    {sortIcon('messCount')}
                  </button>
                </th>
                <th className="pb-2.5 font-semibold text-right">
                  <button type="button" onClick={() => toggleAreaSort('totalMembers')} className="inline-flex items-center gap-1 cursor-pointer">
                    <span>{bn ? 'সদস্য' : 'Members'}</span>
                    {sortIcon('totalMembers')}
                  </button>
                </th>
                <th className="pb-2.5 font-semibold text-right">
                  <button type="button" onClick={() => toggleAreaSort('vacantSeats')} className="inline-flex items-center gap-1 cursor-pointer">
                    <span>{bn ? 'খালি সিট' : 'Seats'}</span>
                    {sortIcon('vacantSeats')}
                  </button>
                </th>
                <th className="pb-2.5 font-semibold text-right">
                  <button type="button" onClick={() => toggleAreaSort('enquiries')} className="inline-flex items-center gap-1 cursor-pointer">
                    <span>{bn ? 'এনকোয়ারি' : 'Enquiries'}</span>
                    {sortIcon('enquiries')}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFF3F0] dark:divide-[#203028]">
              {filteredAreas.map((r, idx) => {
                const barPct = Math.max(4, Math.round((r.messCount / maxAreaMesses) * 100));
                return (
                  <tr key={r.area} className="hover:bg-[#F7F8F5] dark:hover:bg-[#182820]">
                    <td className="py-2.5 font-bold text-[#6B7F74] tabular-nums">{idx + 1}</td>
                    <td className="py-2.5 font-bold text-[#14201A] dark:text-[#ECF3EE]">{r.area}</td>
                    <td className="py-2.5 pr-4">
                      <div className="h-2.5 rounded-full bg-[#EFF3F0] dark:bg-[#1E2F27] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${barPct}%`,
                            backgroundColor: idx === 0 ? '#F97316' : '#0B5D3B',
                          }}
                        />
                      </div>
                    </td>
                    <td className="py-2.5 text-right tabular-nums font-bold text-[#14201A] dark:text-[#ECF3EE]">
                      {r.messCount}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-[#415349] dark:text-[#B9CABC]">
                      {r.totalMembers}
                    </td>
                    <td className="py-2.5 text-right tabular-nums font-semibold text-[#F97316]">
                      {r.vacantSeats}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-[#415349] dark:text-[#B9CABC]">
                      {r.enquiries}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-[#E3E9E4] dark:border-[#24372E] font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
                <td className="pt-3" colSpan={3}>
                  {bn ? 'মোট (সমন্বিত)' : 'Total (Reconciled)'}
                </td>
                <td className="pt-3 text-right">{computed.areaSums.messCount}</td>
                <td className="pt-3 text-right">{computed.areaSums.totalMembers}</td>
                <td className="pt-3 text-right text-[#F97316]">{computed.areaSums.vacantSeats}</td>
                <td className="pt-3 text-right">{computed.areaSums.enquiries}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Mobile Area Ranking Cards */}
        <div className="md:hidden space-y-2.5">
          {filteredAreas.map((r, idx) => {
            const barPct = Math.max(4, Math.round((r.messCount / maxAreaMesses) * 100));
            return (
              <div
                key={r.area}
                className="rounded-xl bg-[#F7F8F5] dark:bg-[#182820] p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                    #{idx + 1} {r.area}
                  </span>
                  <span className="text-xs font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                    {r.messCount} {bn ? 'মেস' : r.messCount === 1 ? 'mess' : 'messes'}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#E3E9E4] dark:bg-[#24372E] overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${barPct}%`,
                      backgroundColor: idx === 0 ? '#F97316' : '#0B5D3B',
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#55695E] dark:text-[#9BB0A3] tabular-nums">
                  <span>{bn ? `সদস্য: ${r.totalMembers}` : `Members: ${r.totalMembers}`}</span>
                  <span>{bn ? `খালি সিট: ${r.vacantSeats}` : `Seats: ${r.vacantSeats}`}</span>
                  <span>{bn ? `এনকোয়ারি: ${r.enquiries}` : `Enq: ${r.enquiries}`}</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Churn / Inactive Mess List */}
      <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-[#F97316]" />
              <span>{bn ? 'ঝুঁকিপূর্ণ ও নিষ্ক্রিয় মেস' : 'Churn Risk & Inactive Messes'}</span>
            </h3>
            <p className="text-xs text-[#55695E] dark:text-[#9BB0A3] mt-0.5 tabular-nums">
              {bn
                ? `মোট ঝুঁকিপূর্ণ: ${computed.churnAll.length} টি মেস`
                : `Total flagged: ${computed.churnAll.length} messes`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canBroadcast && computed.churnAll.length > 0 && (
              <button
                type="button"
                onClick={onBroadcastInactive}
                className="min-h-[36px] px-3 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Megaphone className="w-3.5 h-3.5" />
                <span>{bn ? 'সবাইকে রিমাইন্ডার' : 'Broadcast All'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleExport('churn')}
              className="min-h-[36px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', bn: 'সব', en: 'All' },
              { id: 'no_activity_14d', bn: '১৪+ দিন নিষ্ক্রিয়', en: 'Idle 14d+' },
              { id: 'manager_inactive', bn: 'ম্যানেজার নিষ্ক্রিয়', en: 'Manager Inactive' },
              { id: 'at_risk_31d', bn: 'ঝুঁকিপূর্ণ (৩১+ দিন)', en: 'At Risk 31d+' },
            ] as const
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setChurnFilter(chip.id)}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                churnFilter === chip.id
                  ? 'bg-[#F97316] text-white'
                  : 'bg-[#F7F8F5] dark:bg-[#182820] text-[#55695E] dark:text-[#9BB0A3]'
              }`}
            >
              {bn ? chip.bn : chip.en}
            </button>
          ))}
        </div>

        {filteredChurn.length === 0 ? (
          <p className="text-xs text-[#6B7F74] py-6 text-center">
            {bn ? 'এই ফিল্টারে কোনো ঝুঁকিপূর্ণ মেস নেই।' : 'No flagged messes match this filter.'}
          </p>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-[#E3E9E4] dark:border-[#24372E] text-[#6B7F74] dark:text-[#869B8F]">
                    <th className="pb-2.5 font-semibold">{bn ? 'মেস' : 'Mess'}</th>
                    <th className="pb-2.5 font-semibold">{bn ? 'এলাকা' : 'Area'}</th>
                    <th className="pb-2.5 font-semibold">{bn ? 'ম্যানেজার' : 'Manager'}</th>
                    <th className="pb-2.5 font-semibold text-right">{bn ? 'নিষ্ক্রিয়' : 'Idle'}</th>
                    <th className="pb-2.5 font-semibold text-right">{bn ? 'অবস্থা' : 'Status'}</th>
                    {canBroadcast && <th className="pb-2.5 font-semibold text-right">{bn ? 'অ্যাকশন' : 'Action'}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFF3F0] dark:divide-[#203028]">
                  {filteredChurn.slice(0, 20).map((m) => (
                    <tr key={m.id} className="hover:bg-[#F7F8F5] dark:hover:bg-[#182820]">
                      <td className="py-2.5 pr-2">
                        <button
                          type="button"
                          onClick={() => onOpenMess(m.id)}
                          className="font-bold text-[#14201A] dark:text-[#ECF3EE] hover:text-[#0B5D3B] dark:hover:text-[#6EE7B7] cursor-pointer text-left"
                        >
                          {m.name}
                        </button>
                      </td>
                      <td className="py-2.5 pr-2 text-[#55695E] dark:text-[#9BB0A3]">
                        {normalizeCanonicalArea(m.area, lang)}
                      </td>
                      <td className="py-2.5 pr-2 text-[#55695E] dark:text-[#9BB0A3] truncate max-w-[180px]">
                        {m.managerName || maskEmailForDisplay(m.managerEmail)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums font-bold text-[#F97316]">
                        {m.messIdleDays !== null ? `${m.messIdleDays}d` : '—'}
                      </td>
                      <td className="py-2.5 text-right">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold ${getMessStatusBadgeClass(
                            m.status
                          )}`}
                        >
                          {getMessStatusLabel(m.status, lang)}
                        </span>
                      </td>
                      {canBroadcast && (
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => onBroadcastMess({ id: m.id, name: m.name })}
                            className="text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline cursor-pointer"
                          >
                            {bn ? 'রিমাইন্ডার' : 'Remind'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden space-y-2.5">
              {filteredChurn.slice(0, 15).map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl bg-[#F7F8F5] dark:bg-[#182820] p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenMess(m.id)}
                      className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] text-left cursor-pointer"
                    >
                      {m.name}
                    </button>
                    <span className="text-xs font-extrabold text-[#F97316] tabular-nums shrink-0">
                      {m.messIdleDays !== null ? `${m.messIdleDays}d` : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#55695E] dark:text-[#9BB0A3]">
                    <span>{normalizeCanonicalArea(m.area, lang)}</span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${getMessStatusBadgeClass(
                        m.status
                      )}`}
                    >
                      {getMessStatusLabel(m.status, lang)}
                    </span>
                  </div>
                  {canBroadcast && (
                    <button
                      type="button"
                      onClick={() => onBroadcastMess({ id: m.id, name: m.name })}
                      className="w-full min-h-[38px] rounded-lg border border-[#0B5D3B]/30 text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] cursor-pointer"
                    >
                      {bn ? 'রিমাইন্ডার পাঠান' : 'Send Reminder'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
};
