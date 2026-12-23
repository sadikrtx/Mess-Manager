import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  CalendarDays,
  DoorOpen,
  Download,
  Loader2,
  Megaphone,
  MessageSquareText,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import { AdminPageHeader } from './AdminPageHeader';
import {
  ActivityVolumeCard,
  DualGrowthChart,
  SeatFunnelCard,
} from './AdminAnalyticsCharts';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import {
  buildAreaAnalyticsCsv,
  buildChurnRiskCsv,
  buildGrowthCsv,
  buildGrowthSeries,
  buildRetentionCsv,
  buildSeatFunnelCsv,
  computeAreaAnalytics,
  computeChurnRiskMesses,
  computeDelta,
  computeEnquiriesInRange,
  computePublicTransparencySummary,
  computeRetentionStats,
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
import { addDaysYMD, getTodayDhakaYMD } from '../../lib/dateUtils';

interface AdminAnalyticsTabProps {
  canBroadcast: boolean;
  onOpenMess: (messId: string) => void;
  onBroadcastMess: (mess: { id: string; name: string }) => void;
  onBroadcastInactive: () => void;
}

type ChurnFilter = 'all' | 'no_activity_14d' | 'manager_inactive' | 'at_risk_31d';

function DeltaBadge({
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
      <span className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
        {bn ? '০ পরিবর্তন' : '0 vs prev'}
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
          : 'text-[#DC2626] dark:text-[#FCA5A5]'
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

  // Date range picker state
  const [preset, setPreset] = useState<AnalyticsRangePreset>('30d');
  const [customFrom, setCustomFrom] = useState<string>(() =>
    addDaysYMD(todayYMD, -29)
  );
  const [customTo, setCustomTo] = useState<string>(todayYMD);

  // Area sorting & filtering
  const [areaQuery, setAreaQuery] = useState('');
  const [areaSortKey, setAreaSortKey] = useState<AreaSortKey>('messCount');
  const [areaSortDir, setAreaSortDir] = useState<'asc' | 'desc'>('desc');

  // Churn filter
  const [churnFilter, setChurnFilter] = useState<ChurnFilter>('all');

  const loadDataset = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const result = await fetchAdminAnalyticsDataset();
      setDataset(result);
    } catch (err) {
      console.error('Failed to load admin analytics:', err);
      setError(
        bn
          ? 'অ্যানালিটিক্সের তথ্য লোড করা যায়নি। আবার চেষ্টা করুন।'
          : 'Failed to load analytics data. Please retry.'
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
    const areas = computeAreaAnalytics({
      messes: dataset.messes,
      members: dataset.members,
      posts: dataset.posts,
      statsByPostId: dataset.statsByPostId,
      range,
      nowMs,
      unassignedLabel: bn ? 'অন্যান্য' : 'Unspecified',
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
    const enqPrev = funnelBundle.prevEnquiries;

    const offlineMembersCount = dataset.members.filter((m) => m.isOffline).length;
    const activeMembersCount = dataset.members.filter((m) => m.status === 'active').length;

    return {
      activeWindows,
      growth,
      retention,
      areas,
      funnel: funnelBundle.current,
      totalVacantSeatsNow: funnelBundle.totalVacantSeatsNow,
      totalEnquiriesAllTime: funnelBundle.totalEnquiriesAllTime,
      userDelta: computeDelta(growth.totalNewUsers, growth.prevNewUsers),
      messDelta: computeDelta(growth.totalNewMesses, growth.prevNewMesses),
      seatDelta: computeDelta(seatsPubCurr, seatsPubPrev),
      enquiryDelta: computeDelta(enqCurr, enqPrev),
      offlineMembersCount,
      activeMembersCount,
      churnAll,
      transparency,
    };
  }, [dataset, range, bn]);

  const filteredSortedAreas = useMemo(() => {
    if (!computed) return [];
    const q = areaQuery.trim().toLowerCase();
    const list = q
      ? computed.areas.filter((r) => r.area.toLowerCase().includes(q))
      : computed.areas;
    const sorted = [...list].sort((a, b) => {
      if (areaSortKey === 'area') {
        return areaSortDir === 'asc'
          ? a.area.localeCompare(b.area)
          : b.area.localeCompare(a.area);
      }
      const diff = a[areaSortKey] - b[areaSortKey];
      return areaSortDir === 'asc' ? diff : -diff;
    });
    return sorted;
  }, [computed, areaQuery, areaSortKey, areaSortDir]);

  const filteredChurn = useMemo(() => {
    if (!computed) return [];
    return computed.churnAll.filter((m) => {
      if (churnFilter === 'no_activity_14d') return m.noActivity14d;
      if (churnFilter === 'manager_inactive') return m.managerInactive14d;
      if (churnFilter === 'at_risk_31d') {
        return m.status === 'at_risk' || m.status === 'inactive_90';
      }
      return true;
    });
  }, [computed, churnFilter]);

  const toggleAreaSort = (key: AreaSortKey) => {
    if (areaSortKey === key) {
      setAreaSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setAreaSortKey(key);
      setAreaSortDir(key === 'area' ? 'asc' : 'desc');
    }
  };

  const renderSortIcon = (key: AreaSortKey) => {
    if (areaSortKey !== key) {
      return <ArrowUpDown className="w-3 h-3 opacity-45 shrink-0" />;
    }
    return areaSortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
    ) : (
      <ArrowDown className="w-3 h-3 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
    );
  };

  const handleExport = (filename: string, csv: string) => {
    downloadCsvFile(filename, csv);
    showToast(bn ? 'CSV ডাউনলোড হয়েছে' : 'CSV exported');
  };

  const rangeFileSlug = `${range.preset}-${range.startYMD}-${range.endYMD}`;

  if (loading) {
    return (
      <div className="space-y-5">
        <AdminPageHeader
          title={bn ? 'অ্যানালিটিক্স প্রো' : 'Analytics Pro'}
          subtitle={
            bn
              ? 'বাস্তব Firestore ডেটাভিত্তিক গ্রোথ, রিটেনশন, ফানেল ও চার্ন বিশ্লেষণ'
              : 'Real Firestore growth, retention, conversion funnel, and churn insights'
          }
        />
        <div className="h-14 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-28 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 h-72 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse" />
          <div className="lg:col-span-5 h-72 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse" />
        </div>
        <div className="h-64 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse" />
      </div>
    );
  }

  if (error || !dataset || !computed) {
    return (
      <div className="space-y-4">
        <AdminPageHeader title={bn ? 'অ্যানালিটিক্স প্রো' : 'Analytics Pro'} />
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#DC2626]/25 p-6 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-[#DC2626] mx-auto" />
          <p className="text-sm font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
            {error || (bn ? 'তথ্য পাওয়া যায়নি।' : 'No analytics data available.')}
          </p>
          <button
            type="button"
            onClick={() => void loadDataset(false)}
            className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>{bn ? 'আবার চেষ্টা করুন' : 'Retry'}</span>
          </button>
        </div>
      </div>
    );
  }

  const kpiCards = [
    {
      key: 'users',
      label: bn ? 'মোট ইউজার' : 'Total Users',
      value: dataset.users.length.toLocaleString('en-US'),
      meta: bn
        ? `${range.preset === 'all' ? 'গত ৩০ দিনে নতুন' : 'এই সময়ে নতুন'}: ${computed.userDelta.current}`
        : `${range.preset === 'all' ? 'New (30d)' : 'New in range'}: ${computed.userDelta.current}`,
      delta: computed.userDelta,
      icon: Users,
      tint: 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]',
    },
    {
      key: 'messes',
      label: bn ? 'মোট মেস' : 'Total Messes',
      value: dataset.messes.length.toLocaleString('en-US'),
      meta: bn
        ? `${range.preset === 'all' ? 'গত ৩০ দিনে নতুন' : 'এই সময়ে নতুন'}: ${computed.messDelta.current}`
        : `${range.preset === 'all' ? 'New (30d)' : 'New in range'}: ${computed.messDelta.current}`,
      delta: computed.messDelta,
      icon: Building2,
      tint: 'bg-[#FFF7ED] dark:bg-[#2C1B10] text-[#F97316]',
    },
    {
      key: 'active',
      label: bn ? 'সক্রিয় ইউজার (১/৭/৩০ দিন)' : 'Active Users (1 / 7 / 30d)',
      value: `${computed.activeWindows.activeToday} / ${computed.activeWindows.active7d} / ${computed.activeWindows.active30d}`,
      meta:
        dataset.users.length > 0
          ? bn
            ? `৩০ দিনে সক্রিয়: ${Math.round((computed.activeWindows.active30d / dataset.users.length) * 100)}%`
            : `30d active share: ${Math.round((computed.activeWindows.active30d / dataset.users.length) * 100)}%`
          : bn
            ? 'কোনো ইউজার নেই'
            : 'No users yet',
      delta: null,
      icon: Activity,
      tint: 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]',
    },
    {
      key: 'members',
      label: bn ? 'মোট সদস্য (অফলাইনসহ)' : 'Members (incl. offline)',
      value: dataset.totalMembersIncludingOffline.toLocaleString('en-US'),
      meta: bn
        ? `সক্রিয়: ${computed.activeMembersCount} · অফলাইন: ${computed.offlineMembersCount}`
        : `Active: ${computed.activeMembersCount} · Offline: ${computed.offlineMembersCount}`,
      delta: null,
      icon: UserPlus,
      tint: 'bg-[#F1F5F2] dark:bg-[#1B2C24] text-[#14201A] dark:text-[#ECF3EE]',
    },
    {
      key: 'seats',
      label: bn ? 'খালি সিট (প্রকাশিত)' : 'Vacant Seats (Live)',
      value: computed.totalVacantSeatsNow.toLocaleString('en-US'),
      meta: bn
        ? `সময়ে প্রকাশিত সিট: ${computed.seatDelta.current}`
        : `Published in range: ${computed.seatDelta.current}`,
      delta: computed.seatDelta,
      icon: DoorOpen,
      tint: 'bg-[#FFF7ED] dark:bg-[#2C1B10] text-[#F97316]',
    },
    {
      key: 'enquiries',
      label: bn ? 'এনকোয়ারি (সারাংশ)' : 'Enquiries (Aggregate)',
      value: dataset.statsReadable
        ? (range.preset === 'all'
            ? computed.totalEnquiriesAllTime
            : computed.funnel.enquiriesCount
          ).toLocaleString('en-US')
        : bn
          ? 'তথ্য নেই'
          : 'Unavailable',
      meta: dataset.statsReadable
        ? bn
          ? range.preset === 'all'
            ? `গত ৩০ দিন: ${computed.enquiryDelta.current}`
            : `মোট সর্বকালীন: ${computed.totalEnquiriesAllTime}`
          : range.preset === 'all'
            ? `Last 30d: ${computed.enquiryDelta.current}`
            : `All-time total: ${computed.totalEnquiriesAllTime}`
        : bn
          ? 'অনুমতি/ডেটা নেই'
          : 'No stats readable',
      delta: dataset.statsReadable ? computed.enquiryDelta : null,
      icon: MessageSquareText,
      tint: 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]',
    },
  ];

  const areaHeaders: Array<{ key: AreaSortKey; label: string; align: 'left' | 'right' }> = [
    { key: 'area', label: bn ? 'এলাকা' : 'Area', align: 'left' },
    { key: 'messCount', label: bn ? 'মেস' : 'Messes', align: 'right' },
    { key: 'activeMessCount', label: bn ? 'সক্রিয়' : 'Active', align: 'right' },
    { key: 'appUsers', label: bn ? 'ইউজার' : 'Users', align: 'right' },
    { key: 'totalMembers', label: bn ? 'সদস্য' : 'Members', align: 'right' },
    { key: 'publishedPosts', label: bn ? 'পোস্ট' : 'Posts', align: 'right' },
    { key: 'vacantSeats', label: bn ? 'খালি সিট' : 'Seats', align: 'right' },
    { key: 'views', label: bn ? 'ভিউ' : 'Views', align: 'right' },
    { key: 'enquiries', label: bn ? 'এনকোয়ারি' : 'Enquiries', align: 'right' },
  ];

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={bn ? 'অ্যানালিটিক্স প্রো' : 'Analytics Pro'}
        subtitle={
          bn
            ? 'বাস্তব Firestore ডেটাভিত্তিক গ্রোথ, রিটেনশন, ফানেল ও চার্ন বিশ্লেষণ (কোনো ভুয়া সংখ্যা নেই)'
            : 'Real Firestore growth, retention, funnel, and churn analytics (zero mock data)'
        }
        actions={
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadDataset(true)}
            className="min-h-[44px] px-4 rounded-xl bg-white dark:bg-[#13201A] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60 cursor-pointer"
          >
            {refreshing ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#0B5D3B] dark:text-[#6EE7B7]" />
            ) : (
              <RefreshCw className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
            )}
            <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
          </button>
        }
      />

      {/* Date Range Picker Bar */}
      <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            <CalendarDays className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
            {(
              [
                { id: '7d', bn: '৭ দিন', en: '7D' },
                { id: '30d', bn: '৩০ দিন', en: '30D' },
                { id: '90d', bn: '৯০ দিন', en: '90D' },
                { id: 'all', bn: 'সব সময়', en: 'All' },
                { id: 'custom', bn: 'কাস্টম', en: 'Custom' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPreset(opt.id)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  preset === opt.id
                    ? 'bg-[#0B5D3B] text-white'
                    : 'bg-[#F7F8F5] dark:bg-[#0D1612] text-[#5B6B62] dark:text-[#98ABA0] hover:text-[#14201A] dark:hover:text-[#ECF3EE] border border-[#E3E9E4] dark:border-[#24372E]'
                }`}
              >
                {bn ? opt.bn : opt.en}
              </button>
            ))}
          </div>

          <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
            <span className="font-semibold text-[#14201A] dark:text-[#ECF3EE]">
              {range.label}
            </span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>{range.compareLabel}</span>
          </div>
        </div>

        {preset === 'custom' && (
          <div className="flex flex-col sm:flex-row sm:items-end gap-3 pt-2 border-t border-[#E3E9E4] dark:border-[#24372E]">
            <label className="flex-1 min-w-0 space-y-1">
              <span className="text-xs font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
                {bn ? 'শুরুর তারিখ' : 'From'}
              </span>
              <input
                type="date"
                value={customFrom}
                max={todayYMD}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-sm text-[#14201A] dark:text-[#ECF3EE] tabular-nums"
              />
            </label>
            <label className="flex-1 min-w-0 space-y-1">
              <span className="text-xs font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
                {bn ? 'শেষ তারিখ' : 'To'}
              </span>
              <input
                type="date"
                value={customTo}
                max={todayYMD}
                onChange={(e) => setCustomTo(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-sm text-[#14201A] dark:text-[#ECF3EE] tabular-nums"
              />
            </label>
          </div>
        )}
      </section>

      {/* KPI Row */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {kpiCards.map(({ key, label, value, meta, delta, icon: Icon, tint }) => (
          <div
            key={key}
            className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 sm:p-5 flex items-start justify-between gap-3"
          >
            <div className="min-w-0 space-y-1">
              <div className="text-xs font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
                {label}
              </div>
              <div className="text-2xl sm:text-3xl font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums leading-tight">
                {value}
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                <span>{meta}</span>
                {delta && (
                  <>
                    <span aria-hidden="true">·</span>
                    <DeltaBadge delta={delta} bn={bn} />
                  </>
                )}
              </div>
            </div>
            <span
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${tint}`}
            >
              <Icon className="w-5 h-5" />
            </span>
          </div>
        ))}
      </section>

      {/* Primary Analytics Bento: Growth Chart + Seat Funnel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-7 flex flex-col">
          <div className="flex-1 flex flex-col [&>section]:h-full">
            <DualGrowthChart
              bn={bn}
              buckets={computed.growth.buckets}
              maxDaily={computed.growth.maxDaily}
              maxCum={computed.growth.maxCum}
              totalNewUsers={computed.growth.totalNewUsers}
              totalNewMesses={computed.growth.totalNewMesses}
              rangeLabel={range.label}
              onExportCsv={() =>
                handleExport(
                  `mess-manager-growth-${rangeFileSlug}.csv`,
                  buildGrowthCsv(computed.growth.buckets)
                )
              }
            />
          </div>
        </div>
        <div className="lg:col-span-5 flex flex-col">
          <div className="flex-1 flex flex-col [&>section]:h-full">
            <SeatFunnelCard
              bn={bn}
              funnel={computed.funnel}
              rangeLabel={range.label}
              onExportCsv={() =>
                handleExport(
                  `mess-manager-seat-funnel-${rangeFileSlug}.csv`,
                  buildSeatFunnelCsv(computed.funnel, range.label)
                )
              }
            />
          </div>
        </div>
      </div>

      {/* Retention Cohorts */}
      <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {bn ? 'ইউজার রিটেনশন (যোগ → সক্রিয় ৭/৩০ দিন)' : 'Retention (Joined → Active 7d / 30d)'}
            </h2>
            <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
              {bn
                ? 'যোগ দেওয়ার অন্তত ৭ বা ৩০ দিন পর যেসব ইউজার আবার সক্রিয় ছিলেন'
                : 'Users whose last-active timestamp is at least 7 or 30 days after signup'}
            </p>
          </div>
          <button
            type="button"
            disabled={computed.retention.cohorts.length === 0}
            onClick={() =>
              handleExport(
                `mess-manager-retention-${todayYMD}.csv`,
                buildRetentionCsv(computed.retention)
              )
            }
            className="min-h-[36px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#0D1612] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5 whitespace-nowrap self-start disabled:opacity-45 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
            <span>CSV</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3.5">
            <div className="text-xs font-medium text-[#5B6B62] dark:text-[#98ABA0]">
              {bn ? '৭-দিন রিটেনশন' : '7-day retention'}
            </div>
            <div className="mt-1 text-2xl font-bold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
              {computed.retention.rate7d !== null
                ? `${computed.retention.rate7d}%`
                : '—'}
            </div>
            <div className="mt-0.5 text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
              {computed.retention.eligible7d > 0
                ? bn
                  ? `${computed.retention.retained7d} / ${computed.retention.eligible7d} যোগ্য ইউজার`
                  : `${computed.retention.retained7d} / ${computed.retention.eligible7d} eligible users`
                : bn
                  ? 'এখনো ৭ দিন পুরনো ইউজার নেই'
                  : 'No users aged 7d+ yet'}
            </div>
          </div>

          <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3.5">
            <div className="text-xs font-medium text-[#5B6B62] dark:text-[#98ABA0]">
              {bn ? '৩০-দিন রিটেনশন' : '30-day retention'}
            </div>
            <div className="mt-1 text-2xl font-bold text-[#F97316] tabular-nums">
              {computed.retention.rate30d !== null
                ? `${computed.retention.rate30d}%`
                : '—'}
            </div>
            <div className="mt-0.5 text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
              {computed.retention.eligible30d > 0
                ? bn
                  ? `${computed.retention.retained30d} / ${computed.retention.eligible30d} যোগ্য ইউজার`
                  : `${computed.retention.retained30d} / ${computed.retention.eligible30d} eligible users`
                : bn
                  ? 'এখনো ৩০ দিন পুরনো ইউজার নেই'
                  : 'No users aged 30d+ yet'}
            </div>
          </div>

          <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3.5">
            <div className="text-xs font-medium text-[#5B6B62] dark:text-[#98ABA0]">
              {bn ? 'বর্তমানে সক্রিয় (৩০ দিন)' : 'Currently active (30d)'}
            </div>
            <div className="mt-1 text-2xl font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
              {computed.retention.stillActive30dPct !== null
                ? `${computed.retention.stillActive30dPct}%`
                : '—'}
            </div>
            <div className="mt-0.5 text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
              {bn
                ? `${computed.retention.stillActive30dCount} / ${computed.retention.totalUsers} মোট ইউজার`
                : `${computed.retention.stillActive30dCount} / ${computed.retention.totalUsers} total users`}
            </div>
          </div>
        </div>

        {computed.retention.cohorts.length === 0 ? (
          <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0] py-4 text-center">
            {bn ? 'এখনো কোনো কোহর্ট ডেটা নেই।' : 'No cohort data yet.'}
          </p>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto max-h-80 overflow-y-auto rounded-xl border border-[#E3E9E4] dark:border-[#24372E]">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="sticky top-0 z-10 bg-[#F7F8F5] dark:bg-[#0D1612] text-xs text-[#5B6B62] dark:text-[#98ABA0] border-b border-[#E3E9E4] dark:border-[#24372E]">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">{bn ? 'সপ্তাহ শুরু' : 'Cohort week'}</th>
                    <th className="py-2.5 px-3 font-semibold text-right">{bn ? 'যোগদান' : 'Joined'}</th>
                    <th className="py-2.5 px-3 font-semibold text-right">{bn ? 'সক্রিয় ≥৭ দিন' : 'Active ≥7d'}</th>
                    <th className="py-2.5 px-3 font-semibold text-right">{bn ? '৭d হার' : '7d rate'}</th>
                    <th className="py-2.5 px-3 font-semibold text-right">{bn ? 'সক্রিয় ≥৩০ দিন' : 'Active ≥30d'}</th>
                    <th className="py-2.5 px-3 font-semibold text-right">{bn ? '৩০d হার' : '30d rate'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
                  {computed.retention.cohorts.map((c) => (
                    <tr
                      key={c.weekStartYMD}
                      className="hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] transition-colors"
                    >
                      <td className="py-2.5 px-3 font-semibold text-[#14201A] dark:text-[#ECF3EE] tabular-nums whitespace-nowrap">
                        {c.weekLabel}{' '}
                        <span className="text-xs font-normal text-[#5B6B62] dark:text-[#98ABA0]">
                          ({c.weekStartYMD})
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#14201A] dark:text-[#ECF3EE]">
                        {c.joined}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#5B6B62] dark:text-[#98ABA0]">
                        {c.eligible7d > 0 ? `${c.retained7d} / ${c.eligible7d}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                        {c.rate7d !== null
                          ? `${c.rate7d}%`
                          : bn
                            ? 'অপেক্ষমাণ'
                            : 'Maturing'}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#5B6B62] dark:text-[#98ABA0]">
                        {c.eligible30d > 0 ? `${c.retained30d} / ${c.eligible30d}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[#F97316]">
                        {c.rate30d !== null
                          ? `${c.rate30d}%`
                          : bn
                            ? 'অপেক্ষমাণ'
                            : 'Maturing'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile compact cards */}
            <div className="md:hidden space-y-2.5">
              {computed.retention.cohorts.map((c) => (
                <div
                  key={c.weekStartYMD}
                  className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
                      {c.weekLabel}
                    </span>
                    <span className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                      {bn ? `যোগদান: ${c.joined}` : `Joined: ${c.joined}`}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                    <div>
                      <span className="text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? '৭d রিটেনশন' : '7d retention'}
                      </span>
                      <div className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                        {c.rate7d !== null
                          ? `${c.rate7d}% (${c.retained7d}/${c.eligible7d})`
                          : bn
                            ? 'অপেক্ষমাণ'
                            : 'Maturing'}
                      </div>
                    </div>
                    <div>
                      <span className="text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? '৩০d রিটেনশন' : '30d retention'}
                      </span>
                      <div className="font-bold text-[#F97316]">
                        {c.rate30d !== null
                          ? `${c.rate30d}% (${c.retained30d}/${c.eligible30d})`
                          : bn
                            ? 'অপেক্ষমাণ'
                            : 'Maturing'}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Area Breakdown Table (Sortable + Search + CSV) */}
      <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {bn ? 'এলাকাভিত্তিক বিশ্লেষণ' : 'Area Breakdown'}
            </h2>
            <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
              {bn
                ? `মোট ${filteredSortedAreas.length}টি এলাকা · কলাম শিরোনামে ক্লিক করে সর্ট করুন`
                : `${filteredSortedAreas.length} area(s) · Click column headers to sort`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-56">
              <Search className="w-4 h-4 text-[#5B6B62] dark:text-[#98ABA0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={areaQuery}
                onChange={(e) => setAreaQuery(e.target.value)}
                placeholder={bn ? 'এলাকা খুঁজুন...' : 'Search area...'}
                className="w-full min-h-[38px] pl-9 pr-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-sm text-[#14201A] dark:text-[#ECF3EE]"
              />
            </div>
            <button
              type="button"
              disabled={filteredSortedAreas.length === 0}
              onClick={() =>
                handleExport(
                  `mess-manager-areas-${rangeFileSlug}.csv`,
                  buildAreaAnalyticsCsv(filteredSortedAreas)
                )
              }
              className="min-h-[38px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#0D1612] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-45 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Mobile quick sort row */}
        <div className="md:hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {(
            [
              { key: 'messCount', bn: 'মেস', en: 'Messes' },
              { key: 'appUsers', bn: 'ইউজার', en: 'Users' },
              { key: 'vacantSeats', bn: 'খালি সিট', en: 'Seats' },
              { key: 'enquiries', bn: 'এনকোয়ারি', en: 'Enquiries' },
            ] as const
          ).map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => toggleAreaSort(s.key)}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                areaSortKey === s.key
                  ? 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]'
                  : 'bg-[#F7F8F5] dark:bg-[#0D1612] text-[#5B6B62] dark:text-[#98ABA0] border border-[#E3E9E4] dark:border-[#24372E]'
              }`}
            >
              <span>{bn ? s.bn : s.en}</span>
              {renderSortIcon(s.key)}
            </button>
          ))}
        </div>

        {filteredSortedAreas.length === 0 ? (
          <div className="py-8 text-center text-sm text-[#5B6B62] dark:text-[#98ABA0]">
            {bn ? 'কোনো এলাকার তথ্য পাওয়া যায়নি।' : 'No matching areas found.'}
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto max-h-96 overflow-y-auto rounded-xl border border-[#E3E9E4] dark:border-[#24372E]">
              <table className="w-full border-collapse text-sm">
                <thead className="sticky top-0 z-10 bg-[#F7F8F5] dark:bg-[#0D1612] text-xs text-[#5B6B62] dark:text-[#98ABA0] border-b border-[#E3E9E4] dark:border-[#24372E]">
                  <tr>
                    {areaHeaders.map((h) => (
                      <th
                        key={h.key}
                        className={`py-2.5 px-3 font-semibold whitespace-nowrap ${
                          h.align === 'right' ? 'text-right' : 'text-left'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleAreaSort(h.key)}
                          className={`inline-flex items-center gap-1 hover:text-[#14201A] dark:hover:text-[#ECF3EE] cursor-pointer ${
                            h.align === 'right' ? 'flex-row-reverse' : ''
                          }`}
                        >
                          <span>{h.label}</span>
                          {renderSortIcon(h.key)}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
                  {filteredSortedAreas.map((r) => (
                    <tr
                      key={r.area}
                      className="hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] transition-colors"
                    >
                      <td className="py-2.5 px-3 font-semibold text-[#14201A] dark:text-[#ECF3EE]">
                        {r.area}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#14201A] dark:text-[#ECF3EE]">
                        {r.messCount}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#0B5D3B] dark:text-[#6EE7B7] font-semibold">
                        {r.activeMessCount}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#14201A] dark:text-[#ECF3EE]">
                        {r.appUsers}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#5B6B62] dark:text-[#98ABA0]">
                        {r.totalMembers}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#5B6B62] dark:text-[#98ABA0]">
                        {r.publishedPosts}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[#F97316]">
                        {r.vacantSeats}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#5B6B62] dark:text-[#98ABA0]">
                        {r.views}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#14201A] dark:text-[#ECF3EE]">
                        {r.enquiries}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile compact cards */}
            <div className="md:hidden space-y-2.5">
              {filteredSortedAreas.map((r) => (
                <div
                  key={r.area}
                  className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                      {r.area}
                    </span>
                    <span className="text-xs font-bold text-[#F97316] tabular-nums shrink-0">
                      {bn ? `${r.vacantSeats} সিট` : `${r.vacantSeats} seats`}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs tabular-nums">
                    <div className="flex justify-between gap-2">
                      <span className="text-[#5B6B62] dark:text-[#98ABA0]">{bn ? 'মেস' : 'Messes'}</span>
                      <span className="font-semibold text-[#14201A] dark:text-[#ECF3EE]">
                        {r.messCount} ({r.activeMessCount})
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#5B6B62] dark:text-[#98ABA0]">{bn ? 'ইউজার' : 'Users'}</span>
                      <span className="font-semibold text-[#14201A] dark:text-[#ECF3EE]">{r.appUsers}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#5B6B62] dark:text-[#98ABA0]">{bn ? 'সদস্য' : 'Members'}</span>
                      <span className="font-semibold text-[#14201A] dark:text-[#ECF3EE]">{r.totalMembers}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#5B6B62] dark:text-[#98ABA0]">{bn ? 'এনকোয়ারি' : 'Enquiries'}</span>
                      <span className="font-semibold text-[#14201A] dark:text-[#ECF3EE]">{r.enquiries}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Meal / Bazar Activity Trend (Privacy-safe real metadata) */}
      <ActivityVolumeCard
        bn={bn}
        buckets={computed.growth.buckets}
        maxActiveMesses={computed.growth.maxActiveMesses}
        transparency={computed.transparency}
        rangeLabel={range.label}
      />

      {/* Churn-Risk Messes with Broadcast Shortcuts */}
      <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#F97316] shrink-0" />
              <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bn ? 'চার্ন-ঝুঁকিপূর্ণ মেস (১৪+ দিন নিষ্ক্রিয়)' : 'Churn-Risk Messes (14d+ Idle)'}
              </h2>
            </div>
            <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
              {bn
                ? `মোট ঝুঁকিপূর্ণ: ${computed.churnAll.length}টি (বন্ধ ও নিষ্ক্রিয় মেস বাদে)`
                : `${computed.churnAll.length} active mess(es) flagged (excludes closed & disabled)`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canBroadcast && computed.churnAll.length > 0 && (
              <button
                type="button"
                onClick={onBroadcastInactive}
                className="min-h-[38px] px-3.5 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Megaphone className="w-3.5 h-3.5 shrink-0" />
                <span>{bn ? 'সকল নিষ্ক্রিয় মেসে ঘোষণা' : 'Broadcast All Risk'}</span>
              </button>
            )}
            <button
              type="button"
              disabled={filteredChurn.length === 0}
              onClick={() =>
                handleExport(
                  `mess-manager-churn-risk-${todayYMD}.csv`,
                  buildChurnRiskCsv(filteredChurn)
                )
              }
              className="min-h-[38px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#0D1612] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-45 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Filter row */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {(
            [
              { id: 'all', bn: `সব (${computed.churnAll.length})`, en: `All (${computed.churnAll.length})` },
              {
                id: 'no_activity_14d',
                bn: `কার্যক্রম নেই ১৪d+ (${computed.churnAll.filter((m) => m.noActivity14d).length})`,
                en: `No activity 14d+ (${computed.churnAll.filter((m) => m.noActivity14d).length})`,
              },
              {
                id: 'manager_inactive',
                bn: `ম্যানেজার নিষ্ক্রিয় (${computed.churnAll.filter((m) => m.managerInactive14d).length})`,
                en: `Manager inactive (${computed.churnAll.filter((m) => m.managerInactive14d).length})`,
              },
              {
                id: 'at_risk_31d',
                bn: `৩১+ দিন (${computed.churnAll.filter((m) => m.status === 'at_risk' || m.status === 'inactive_90').length})`,
                en: `31d+ (${computed.churnAll.filter((m) => m.status === 'at_risk' || m.status === 'inactive_90').length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setChurnFilter(tab.id)}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                churnFilter === tab.id
                  ? 'bg-[#0B5D3B] text-white'
                  : 'bg-[#F7F8F5] dark:bg-[#0D1612] text-[#5B6B62] dark:text-[#98ABA0] border border-[#E3E9E4] dark:border-[#24372E]'
              }`}
            >
              {bn ? tab.bn : tab.en}
            </button>
          ))}
        </div>

        {filteredChurn.length === 0 ? (
          <div className="py-10 text-center space-y-1.5">
            <p className="text-sm font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">
              {bn
                ? 'এই ফিল্টারে কোনো চার্ন-ঝুঁকিপূর্ণ মেস নেই!'
                : 'No churn-risk messes in this filter.'}
            </p>
            <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
              {bn
                ? 'সক্রিয় মেসগুলো নিয়মিত ব্যবহৃত হচ্ছে।'
                : 'All active messes are showing healthy recent activity.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto max-h-96 overflow-y-auto rounded-xl border border-[#E3E9E4] dark:border-[#24372E]">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="sticky top-0 z-10 bg-[#F7F8F5] dark:bg-[#0D1612] text-xs text-[#5B6B62] dark:text-[#98ABA0] border-b border-[#E3E9E4] dark:border-[#24372E]">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">{bn ? 'মেস' : 'Mess'}</th>
                    <th className="py-2.5 px-3 font-semibold">{bn ? 'ম্যানেজার' : 'Manager'}</th>
                    <th className="py-2.5 px-3 font-semibold text-right">{bn ? 'সদস্য' : 'Members'}</th>
                    <th className="py-2.5 px-3 font-semibold text-right">{bn ? 'মেস নিষ্ক্রিয়' : 'Mess idle'}</th>
                    <th className="py-2.5 px-3 font-semibold text-right">{bn ? 'ম্যানেজার নিষ্ক্রিয়' : 'Mgr idle'}</th>
                    <th className="py-2.5 px-3 font-semibold">{bn ? 'অবস্থা' : 'Status'}</th>
                    <th className="py-2.5 px-3 font-semibold text-right">{bn ? 'অ্যাকশন' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
                  {filteredChurn.map((m) => (
                    <tr
                      key={m.id}
                      className="hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] transition-colors"
                    >
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => onOpenMess(m.id)}
                          className="text-left group cursor-pointer"
                        >
                          <div className="font-bold text-[#14201A] dark:text-[#ECF3EE] group-hover:text-[#0B5D3B] dark:group-hover:text-[#6EE7B7]">
                            {m.name}
                          </div>
                          <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                            {m.area || (bn ? 'এলাকা নেই' : 'No area')}
                          </div>
                        </button>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-[#14201A] dark:text-[#ECF3EE]">
                          {m.managerName}
                        </div>
                        <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                          {maskEmailForDisplay(m.managerEmail)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#14201A] dark:text-[#ECF3EE]">
                        {m.memberCount}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#C2410C] dark:text-[#FDBA74]">
                        {m.messIdleDays !== null ? `${m.messIdleDays}d` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#5B6B62] dark:text-[#98ABA0]">
                        {m.managerIdleDays !== null ? `${m.managerIdleDays}d` : '—'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold ${getMessStatusBadgeClass(m.status)}`}
                        >
                          {getMessStatusLabel(m.status, lang)}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenMess(m.id)}
                            className="min-h-[34px] px-2.5 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] whitespace-nowrap cursor-pointer"
                          >
                            {bn ? 'বিবরণ' : 'Open'}
                          </button>
                          {canBroadcast && (
                            <button
                              type="button"
                              onClick={() => onBroadcastMess({ id: m.id, name: m.name })}
                              className="min-h-[34px] px-2.5 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <Megaphone className="w-3.5 h-3.5 shrink-0" />
                              <span>{bn ? 'বার্তা' : 'Message'}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile compact cards */}
            <div className="md:hidden space-y-2.5">
              {filteredChurn.map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                        {m.name}
                      </div>
                      <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] truncate">
                        {m.area || (bn ? 'এলাকা নেই' : 'No area')} · {m.managerName}
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold shrink-0 ${getMessStatusBadgeClass(m.status)}`}
                    >
                      {getMessStatusLabel(m.status, lang)}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs tabular-nums">
                    <div className="flex justify-between gap-2">
                      <span className="text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'মেস নিষ্ক্রিয়' : 'Mess idle'}
                      </span>
                      <span className="font-bold text-[#C2410C] dark:text-[#FDBA74]">
                        {m.messIdleDays !== null ? `${m.messIdleDays}d` : '—'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'ম্যানেজার নিষ্ক্রিয়' : 'Mgr idle'}
                      </span>
                      <span className="font-semibold text-[#14201A] dark:text-[#ECF3EE]">
                        {m.managerIdleDays !== null ? `${m.managerIdleDays}d` : '—'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenMess(m.id)}
                      className="flex-1 min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] whitespace-nowrap cursor-pointer"
                    >
                      {bn ? 'মেস বিবরণ' : 'Open Mess'}
                    </button>
                    {canBroadcast && (
                      <button
                        type="button"
                        onClick={() => onBroadcastMess({ id: m.id, name: m.name })}
                        className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Megaphone className="w-3.5 h-3.5 shrink-0" />
                        <span>{bn ? 'বার্তা পাঠান' : 'Broadcast'}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
};
