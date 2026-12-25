import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Building2,
  DoorOpen,
  Megaphone,
  PenSquare,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  UserPlus,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { maskEmailForDisplay } from '../../lib/adminConfig';
import {
  fetchMessReportsForAdminStudio,
  fetchOpenModerationCountAdmin,
  type AdminMessSummaryOption,
} from '../../lib/adminFeedStudioService';
import {
  fetchAdminDashboardData,
  type AdminDashboardData,
} from '../../lib/adminService';
import { formatMessShortId, normalizeCanonicalArea } from '../../lib/areaDiscoveryEngine';
import type { AdminAlertSummary, AdminTabId } from './AdminLayout';

interface AdminDashboardTabProps {
  onOpenMess: (messId: string) => void;
  onOpenUser: (uid: string) => void;
  onNavigateTab?: (tab: AdminTabId) => void;
  onAlertsLoaded?: (alerts: AdminAlertSummary) => void;
}

function formatMsDate(ms: number | null | undefined, lang: string = 'bn'): string {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'bn-BD', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(ms));
  } catch {
    return '—';
  }
}

function formatRelativeTime(ms: number | null | undefined, bn: boolean): string {
  if (!ms) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return bn ? 'এইমাত্র' : 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return bn ? `${diffMin} মি. আগে` : `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return bn ? `${diffHr} ঘ. আগে` : `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return bn ? `${diffDays} দিন আগে` : `${diffDays}d ago`;
  return formatMsDate(ms, bn ? 'bn' : 'en');
}

function formatShortDay(isoDate: string, bn: boolean): string {
  try {
    const dt = new Date(`${isoDate}T00:00:00`);
    return new Intl.DateTimeFormat(bn ? 'bn-BD' : 'en-GB', {
      day: '2-digit',
      month: 'short',
    }).format(dt);
  } catch {
    return isoDate.slice(5);
  }
}

function calcSharePct(part: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.round((part / total) * 100);
}

export const AdminDashboardTab: React.FC<AdminDashboardTabProps> = ({
  onOpenMess,
  onOpenUser,
  onNavigateTab,
  onAlertsLoaded,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';

  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [reports, setReports] = useState<AdminMessSummaryOption[]>([]);
  const [openReports, setOpenReports] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [growthMetric, setGrowthMetric] = useState<'users' | 'messes'>('users');
  const [growthMode, setGrowthMode] = useState<'daily' | 'cumulative'>('daily');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const loadData = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [dash, messReports, pendingModCount] = await Promise.all([
        fetchAdminDashboardData(),
        fetchMessReportsForAdminStudio().catch(() => [] as AdminMessSummaryOption[]),
        fetchOpenModerationCountAdmin().catch(() => 0),
      ]);
      setData(dash);
      setReports(messReports);
      setOpenReports(pendingModCount);

      const eligibleVerif = messReports.filter(
        (r) =>
          !r.closed &&
          (r.hisabClarityPct ?? 0) >= 70 &&
          r.closedMonthsCount >= 1
      ).length;

      onAlertsLoaded?.({
        openReports: pendingModCount,
        atRiskMesses: dash.messStatusCounts.atRisk,
        inactiveMesses: dash.messStatusCounts.inactive90,
        pendingVerification: eligibleVerif,
      });
    } catch (err) {
      console.error('Failed to load admin dashboard:', err);
      setError(
        bn
          ? 'ড্যাশবোর্ডের তথ্য লোড করা যায়নি। আবার চেষ্টা করুন।'
          : 'Failed to load dashboard data. Please try again.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadData(false);
  }, []);

  // Reconciled area buckets (canonicalized once)
  const areaBars = useMemo(() => {
    if (!data) return [];
    const grouped = new Map<string, { area: string; vacantSeats: number; posts: number }>();
    for (const row of data.vacantSeatsByArea) {
      const canonical = normalizeCanonicalArea(row.area);
      const prev = grouped.get(canonical) ?? { area: canonical, vacantSeats: 0, posts: 0 };
      prev.vacantSeats += row.vacantSeats;
      prev.posts += row.postCount;
      grouped.set(canonical, prev);
    }
    return Array.from(grouped.values())
      .sort((a, b) => b.vacantSeats - a.vacantSeats || b.posts - a.posts)
      .slice(0, 6);
  }, [data]);

  // 30d growth chart series
  const growthSeries = useMemo(() => {
    const buckets = data?.growth30d.buckets ?? [];
    let running = 0;
    return buckets.map((b) => {
      const raw = growthMetric === 'users' ? b.newUsers : b.newMesses;
      running += raw;
      return {
        date: b.dateYMD,
        label: b.label,
        value: growthMode === 'cumulative' ? running : raw,
        raw,
      };
    });
  }, [data, growthMetric, growthMode]);

  // Donut breakdown (strictly real messStatusCounts)
  const donutSegments = useMemo(() => {
    if (!data) return [];
    const c = data.messStatusCounts;
    const closedAll = c.closed + c.deactivated;
    return [
      { key: 'active', label: bn ? 'সক্রিয়' : 'Active', count: c.active, color: '#0B5D3B' },
      { key: 'slow', label: bn ? 'ধীরগতি' : 'Slow', count: c.slow, color: '#3B9A6E' },
      { key: 'atRisk', label: bn ? 'ঝুঁকিপূর্ণ' : 'At risk', count: c.atRisk, color: '#F97316' },
      { key: 'inactive90', label: bn ? 'নিষ্ক্রিয় ৯০+' : 'Inactive 90+', count: c.inactive90, color: '#D97706' },
      { key: 'closed', label: bn ? 'বন্ধ / অফ' : 'Closed / Off', count: closedAll, color: '#94A3B8' },
    ];
  }, [data, bn]);

  const donutTotal = useMemo(
    () => donutSegments.reduce((sum, s) => sum + s.count, 0),
    [donutSegments]
  );

  // Meal-rate trend aggregate across messes with real meal-rate reports
  const mealRateStats = useMemo(() => {
    const withRate = reports
      .filter((r) => typeof r.avgMealRate === 'number' && Number.isFinite(r.avgMealRate) && (r.avgMealRate ?? 0) > 0)
      .sort((a, b) => (b.avgMealRate ?? 0) - (a.avgMealRate ?? 0));

    if (withRate.length === 0) {
      return { avg: null as number | null, up: 0, down: 0, stable: 0, rows: [] as AdminMessSummaryOption[] };
    }
    const sum = withRate.reduce((acc, r) => acc + (r.avgMealRate ?? 0), 0);
    const up = withRate.filter((r) => r.mealRateTrend === 'up').length;
    const down = withRate.filter((r) => r.mealRateTrend === 'down').length;
    const stable = withRate.filter((r) => r.mealRateTrend === 'stable').length;
    return {
      avg: sum / withRate.length,
      up,
      down,
      stable,
      rows: withRate.slice(0, 6),
    };
  }, [reports]);

  // Live pulse feed (chronological merge of real recent signups & recent messes)
  const pulseItems = useMemo(() => {
    if (!data) return [];
    const items: Array<{
      id: string;
      kind: 'user' | 'mess';
      title: string;
      meta: string;
      timeMs: number;
      targetId: string;
    }> = [];

    for (const u of data.recentUsers.slice(0, 5)) {
      items.push({
        id: `u-${u.uid}`,
        kind: 'user',
        title: u.name || (bn ? 'নতুন ইউজার যুক্ত হয়েছেন' : 'New user joined'),
        meta: maskEmailForDisplay(u.email),
        timeMs: u.createdAtMs ?? 0,
        targetId: u.uid,
      });
    }
    for (const m of data.recentMesses.slice(0, 5)) {
      items.push({
        id: `m-${m.id}`,
        kind: 'mess',
        title: m.name,
        meta: `${normalizeCanonicalArea(m.area)} · ${m.memberCount} ${bn ? 'সদস্য' : m.memberCount === 1 ? 'member' : 'members'}`,
        timeMs: m.createdAtMs ?? 0,
        targetId: m.id,
      });
    }

    return items.sort((a, b) => b.timeMs - a.timeMs).slice(0, 7);
  }, [data, bn]);

  const eligibleVerifCount = useMemo(
    () =>
      reports.filter(
        (r) => !r.closed && (r.hisabClarityPct ?? 0) >= 70 && r.closedMonthsCount >= 1
      ).length,
    [reports]
  );

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="h-24 rounded-3xl bg-[#0B5D3B]/10 dark:bg-[#13201A] animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-32 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="h-72 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse" />
          <div className="h-72 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-3xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-8 text-center max-w-lg mx-auto">
        <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-3" />
        <p className="text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-4">
          {error || (bn ? 'তথ্য পাওয়া যায়নি' : 'No data available')}
        </p>
        <button
          type="button"
          onClick={() => void loadData(false)}
          className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
        >
          <RefreshCw className="w-4 h-4" />
          <span>{bn ? 'আবার চেষ্টা করুন' : 'Retry'}</span>
        </button>
      </div>
    );
  }

  const usersMonthShare = calcSharePct(data.newUsersThisMonth, data.totalUsers);
  const messesMonthShare = calcSharePct(data.newMessesThisMonth, data.totalMesses);
  const activeMessShare = calcSharePct(data.activeMessesLast30d, data.totalMesses);
  const totalRiskMesses = data.messStatusCounts.atRisk + data.messStatusCounts.inactive90;

  // SVG chart dimensions for Growth Line Chart
  const chartW = 560;
  const chartH = 210;
  const padL = 36;
  const padR = 14;
  const padT = 16;
  const padB = 30;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;
  const maxGrowthVal = Math.max(1, ...growthSeries.map((p) => p.value));
  const growthPoints = growthSeries.map((p, idx) => {
    const x =
      growthSeries.length <= 1
        ? padL + innerW / 2
        : padL + (idx / (growthSeries.length - 1)) * innerW;
    const y = padT + innerH - (p.value / maxGrowthVal) * innerH;
    return { ...p, x, y };
  });
  const linePath = growthPoints
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    growthPoints.length > 0
      ? `${linePath} L ${growthPoints[growthPoints.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${growthPoints[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
      : '';

  const hoveredPoint =
    hoveredIdx !== null && growthPoints[hoveredIdx] ? growthPoints[hoveredIdx] : null;

  // Donut arc math
  const donutRadius = 60;
  const donutCirc = 2 * Math.PI * donutRadius;
  let donutOffset = 0;

  const maxAreaSeats = Math.max(1, ...areaBars.map((a) => a.vacantSeats));
  const maxMealRate = Math.max(1, ...mealRateStats.rows.map((r) => r.avgMealRate ?? 0));

  return (
    <div className="space-y-5">
      {/* Compact Editorial Welcome Strip + Quick Actions */}
      <section className="rounded-3xl bg-gradient-to-br from-[#0B5D3B] via-[#0B5D3B] to-[#063D27] text-white p-5 sm:p-6 shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
              {bn ? 'প্ল্যাটফর্ম ওভারভিউ' : 'Platform Overview'}
            </h2>
            <p className="text-xs sm:text-sm text-white/75 mt-1">
              {bn
                ? `সর্বশেষ হালনাগাদ: ${formatMsDate(data.loadedAtMs, 'bn')} · সকল সংখ্যা মূল ডাটাবেস থেকে সমন্বিত`
                : `Updated ${formatMsDate(data.loadedAtMs, 'en')} · All counts reconciled from the live database`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onNavigateTab && (
              <>
                <button
                  type="button"
                  onClick={() => onNavigateTab('feed-studio')}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#F97316] hover:bg-[#EA650D] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <PenSquare className="w-3.5 h-3.5" />
                  <span>{bn ? 'ফিড পোস্ট করুন' : 'Post to Feed'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('broadcasts')}
                  className="min-h-[42px] px-3.5 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 border border-white/15 transition-colors cursor-pointer"
                >
                  <Megaphone className="w-3.5 h-3.5" />
                  <span>{bn ? 'ঘোষণা' : 'Broadcast'}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void loadData(true)}
              disabled={refreshing}
              className="min-h-[42px] px-3.5 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 border border-white/15 transition-colors disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Hero KPI Row — 4 reconciled cards with real trend vs month / 30d */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab?.('users')}
          className="text-left rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-sm hover:shadow-md hover:border-[#0B5D3B]/40 transition-all p-5 flex flex-col justify-between gap-4 cursor-pointer"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[#55695E] dark:text-[#9BB0A3]">
                {bn ? 'মোট ইউজার' : 'Total Users'}
              </p>
              <p className="text-3xl font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums mt-1">
                {data.totalUsers.toLocaleString(bn ? 'bn-BD' : 'en-US')}
              </p>
            </div>
            <span className="w-11 h-11 rounded-2xl bg-[#0B5D3B]/10 dark:bg-[#0B5D3B]/30 text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </span>
          </div>
          <div className="flex items-center justify-between text-xs pt-2 border-t border-[#EFF3F0] dark:border-[#203028]">
            <span className="font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1 tabular-nums">
              <TrendingUp className="w-3.5 h-3.5" />
              {bn
                ? `+${data.newUsersThisMonth} এই মাসে`
                : `+${data.newUsersThisMonth} this month`}
            </span>
            <span className="text-[#6B7F74] dark:text-[#869B8F] tabular-nums">
              {usersMonthShare !== null
                ? `${usersMonthShare}%`
                : `${data.active30d} ${bn ? 'সক্রিয়' : 'active'}`}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab?.('messes')}
          className="text-left rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-sm hover:shadow-md hover:border-[#0B5D3B]/40 transition-all p-5 flex flex-col justify-between gap-4 cursor-pointer"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[#55695E] dark:text-[#9BB0A3]">
                {bn ? 'মোট মেস' : 'Total Messes'}
              </p>
              <p className="text-3xl font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums mt-1">
                {data.totalMesses.toLocaleString(bn ? 'bn-BD' : 'en-US')}
              </p>
            </div>
            <span className="w-11 h-11 rounded-2xl bg-[#0B5D3B]/10 dark:bg-[#0B5D3B]/30 text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </span>
          </div>
          <div className="flex items-center justify-between text-xs pt-2 border-t border-[#EFF3F0] dark:border-[#203028]">
            <span className="font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1 tabular-nums">
              <TrendingUp className="w-3.5 h-3.5" />
              {bn
                ? `+${data.newMessesThisMonth} এই মাসে`
                : `+${data.newMessesThisMonth} this month`}
            </span>
            <span className="text-[#6B7F74] dark:text-[#869B8F] tabular-nums">
              {messesMonthShare !== null
                ? `${messesMonthShare}%`
                : `${data.activeMessesLast30d} ${bn ? 'সক্রিয়' : 'active'}`}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab?.('messes')}
          className="text-left rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-sm hover:shadow-md hover:border-[#0B5D3B]/40 transition-all p-5 flex flex-col justify-between gap-4 cursor-pointer"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[#55695E] dark:text-[#9BB0A3]">
                {bn ? 'মোট সদস্য (অফলাইনসহ)' : 'Members (incl. offline)'}
              </p>
              <p className="text-3xl font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums mt-1">
                {data.totalMembersIncludingOffline.toLocaleString(bn ? 'bn-BD' : 'en-US')}
              </p>
            </div>
            <span className="w-11 h-11 rounded-2xl bg-[#F97316]/12 text-[#F97316] flex items-center justify-center shrink-0">
              <UserPlus className="w-5 h-5" />
            </span>
          </div>
          <div className="flex items-center justify-between text-xs pt-2 border-t border-[#EFF3F0] dark:border-[#203028]">
            <span className="font-semibold text-[#55695E] dark:text-[#9BB0A3] tabular-nums">
              {bn
                ? `সক্রিয় মেস (৩০ দিন): ${data.activeMessesLast30d}`
                : `Active messes (30d): ${data.activeMessesLast30d}`}
            </span>
            <span className="text-[#0B5D3B] dark:text-[#6EE7B7] font-semibold tabular-nums">
              {activeMessShare !== null ? `${activeMessShare}%` : '—'}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab?.('to-let')}
          className="text-left rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-sm hover:shadow-md hover:border-[#F97316]/50 transition-all p-5 flex flex-col justify-between gap-4 cursor-pointer"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[#55695E] dark:text-[#9BB0A3]">
                {bn ? 'খালি সিট (প্রকাশিত)' : 'Vacant Seats (Live)'}
              </p>
              <p className="text-3xl font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums mt-1">
                {data.vacantSeatsTotal.toLocaleString(bn ? 'bn-BD' : 'en-US')}
              </p>
            </div>
            <span className="w-11 h-11 rounded-2xl bg-[#F97316]/12 text-[#F97316] flex items-center justify-center shrink-0">
              <DoorOpen className="w-5 h-5" />
            </span>
          </div>
          <div className="flex items-center justify-between text-xs pt-2 border-t border-[#EFF3F0] dark:border-[#203028]">
            <span className="font-semibold text-[#55695E] dark:text-[#9BB0A3] tabular-nums">
              {bn
                ? `টু-লেট পোস্ট: ${data.toLetPostsCount ?? 0}`
                : `Live posts: ${data.toLetPostsCount ?? 0}`}
            </span>
            <span className="text-[#F97316] font-semibold tabular-nums">
              {bn
                ? `ফিড পোস্ট: ${data.feedPostsCount ?? 0}`
                : `Feed: ${data.feedPostsCount ?? 0}`}
            </span>
          </div>
        </button>
      </section>

      {/* Action Alerts + Quick Links */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab?.('to-let')}
          className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] hover:border-[#F97316] p-4 shadow-sm transition-all flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#F97316]/12 text-[#F97316] flex items-center justify-center shrink-0">
              <DoorOpen className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#55695E] dark:text-[#9BB0A3] truncate">
                {bn ? 'মডারেশন রিপোর্ট' : 'Pending Reports'}
              </p>
              <p className="text-xl font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
                {openReports}
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#6B7F74] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab?.('messes')}
          className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] hover:border-amber-500 p-4 shadow-sm transition-all flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#55695E] dark:text-[#9BB0A3] truncate">
                {bn ? 'ঝুঁকিপূর্ণ / নিষ্ক্রিয় মেস' : 'At-risk / Inactive Messes'}
              </p>
              <p className="text-xl font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
                {totalRiskMesses}
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#6B7F74] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab?.('verification')}
          className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] hover:border-[#0B5D3B] p-4 shadow-sm transition-all flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#0B5D3B]/12 text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
              <BadgeCheck className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#55695E] dark:text-[#9BB0A3] truncate">
                {bn ? 'ভেরিফিকেশনযোগ্য মেস' : 'Eligible Verification'}
              </p>
              <p className="text-xl font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
                {eligibleVerifCount}
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#6B7F74] shrink-0" />
        </button>
      </section>

      {/* 4 Beautiful Real Data Charts (2x2 on desktop, stacked on mobile) */}
      <section className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* 1. Growth Line Chart */}
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-sm p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bn ? '৩০ দিনের গ্রোথ ট্রেন্ড' : '30-Day Growth Trend'}
              </h3>
              <p className="text-xs text-[#55695E] dark:text-[#9BB0A3] tabular-nums mt-0.5">
                {growthMetric === 'users'
                  ? bn
                    ? `মোট নতুন ইউজার: ${data.growth30d.totalUsers30d}`
                    : `Total new users: ${data.growth30d.totalUsers30d}`
                  : bn
                    ? `মোট নতুন মেস: ${data.growth30d.totalMesses30d}`
                    : `Total new messes: ${data.growth30d.totalMesses30d}`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex rounded-xl bg-[#F7F8F5] dark:bg-[#182820] p-0.5 border border-[#E3E9E4] dark:border-[#24372E]">
                <button
                  type="button"
                  onClick={() => setGrowthMetric('users')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    growthMetric === 'users'
                      ? 'bg-[#0B5D3B] text-white'
                      : 'text-[#55695E] dark:text-[#9BB0A3]'
                  }`}
                >
                  {bn ? 'ইউজার' : 'Users'}
                </button>
                <button
                  type="button"
                  onClick={() => setGrowthMetric('messes')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    growthMetric === 'messes'
                      ? 'bg-[#0B5D3B] text-white'
                      : 'text-[#55695E] dark:text-[#9BB0A3]'
                  }`}
                >
                  {bn ? 'মেস' : 'Messes'}
                </button>
              </div>
              <div className="inline-flex rounded-xl bg-[#F7F8F5] dark:bg-[#182820] p-0.5 border border-[#E3E9E4] dark:border-[#24372E]">
                <button
                  type="button"
                  onClick={() => setGrowthMode('daily')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    growthMode === 'daily'
                      ? 'bg-white dark:bg-[#13201A] text-[#14201A] dark:text-white shadow-xs'
                      : 'text-[#55695E] dark:text-[#9BB0A3]'
                  }`}
                >
                  {bn ? 'দৈনিক' : 'Daily'}
                </button>
                <button
                  type="button"
                  onClick={() => setGrowthMode('cumulative')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    growthMode === 'cumulative'
                      ? 'bg-white dark:bg-[#13201A] text-[#14201A] dark:text-white shadow-xs'
                      : 'text-[#55695E] dark:text-[#9BB0A3]'
                  }`}
                >
                  {bn ? 'মোট' : 'Total'}
                </button>
              </div>
            </div>
          </div>

          <div className="relative overflow-x-auto">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full h-52 min-w-[340px]"
              role="img"
              aria-label={bn ? '৩০ দিনের গ্রোথ লাইন চার্ট' : '30-day growth line chart'}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              <defs>
                <linearGradient id="mfGrowthFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={growthMetric === 'users' ? '#0B5D3B' : '#F97316'} stopOpacity="0.28" />
                  <stop offset="100%" stopColor={growthMetric === 'users' ? '#0B5D3B' : '#F97316'} stopOpacity="0.02" />
                </linearGradient>
              </defs>
              {[0, 0.5, 1].map((frac) => {
                const y = padT + innerH - frac * innerH;
                const val = Math.round(maxGrowthVal * frac);
                return (
                  <g key={frac}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={chartW - padR}
                      y2={y}
                      stroke="currentColor"
                      className="text-[#E3E9E4] dark:text-[#24372E]"
                      strokeDasharray={frac === 0 ? undefined : '4 4'}
                    />
                    <text
                      x={padL - 8}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-[#6B7F74] dark:fill-[#869B8F] text-[10px] tabular-nums"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {areaPath && <path d={areaPath} fill="url(#mfGrowthFill)" />}
              {linePath && (
                <path
                  d={linePath}
                  fill="none"
                  stroke={growthMetric === 'users' ? '#0B5D3B' : '#F97316'}
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}

              {growthPoints.map((pt, i) => (
                <g key={pt.date}>
                  <rect
                    x={pt.x - innerW / Math.max(1, growthPoints.length) / 2}
                    y={padT}
                    width={innerW / Math.max(1, growthPoints.length)}
                    height={innerH}
                    fill="transparent"
                    onMouseEnter={() => setHoveredIdx(i)}
                    onFocus={() => setHoveredIdx(i)}
                  />
                  {(hoveredIdx === i || i === growthPoints.length - 1) && (
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={hoveredIdx === i ? 5 : 3.5}
                      fill={growthMetric === 'users' ? '#0B5D3B' : '#F97316'}
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                  )}
                </g>
              ))}

              {growthPoints.length > 0 && (
                <>
                  <text
                    x={padL}
                    y={chartH - 8}
                    textAnchor="start"
                    className="fill-[#6B7F74] dark:fill-[#869B8F] text-[10px]"
                  >
                    {formatShortDay(growthPoints[0].date, bn)}
                  </text>
                  <text
                    x={padL + innerW / 2}
                    y={chartH - 8}
                    textAnchor="middle"
                    className="fill-[#6B7F74] dark:fill-[#869B8F] text-[10px]"
                  >
                    {formatShortDay(growthPoints[Math.floor(growthPoints.length / 2)].date, bn)}
                  </text>
                  <text
                    x={chartW - padR}
                    y={chartH - 8}
                    textAnchor="end"
                    className="fill-[#6B7F74] dark:fill-[#869B8F] text-[10px]"
                  >
                    {formatShortDay(growthPoints[growthPoints.length - 1].date, bn)}
                  </text>
                </>
              )}
            </svg>

            {hoveredPoint && (
              <div className="mt-1 px-3 py-1.5 rounded-xl bg-[#F7F8F5] dark:bg-[#182820] border border-[#E3E9E4] dark:border-[#24372E] inline-flex items-center gap-2 text-xs">
                <span className="font-semibold text-[#14201A] dark:text-[#ECF3EE]">
                  {formatShortDay(hoveredPoint.date, bn)}
                </span>
                <span className="text-[#0B5D3B] dark:text-[#6EE7B7] font-bold tabular-nums">
                  {hoveredPoint.value}
                </span>
                {growthMode === 'cumulative' && (
                  <span className="text-[#6B7F74] tabular-nums">
                    (+{hoveredPoint.raw})
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 2. Area Bar Chart */}
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-sm p-5 flex flex-col">
          <div className="flex items-start justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bn ? 'এলাকাভিত্তিক খালি সিট' : 'Vacant Seats by Area'}
              </h3>
              <p className="text-xs text-[#55695E] dark:text-[#9BB0A3] mt-0.5">
                {bn ? 'সমন্বিত এলাকা অনুযায়ী প্রকাশিত সিট' : 'Live seat listings grouped by canonical area'}
              </p>
            </div>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('areas')}
                className="text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline inline-flex items-center gap-0.5 cursor-pointer shrink-0"
              >
                <span>{bn ? 'সব দেখুন' : 'View all'}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {areaBars.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-10 text-xs text-[#6B7F74] dark:text-[#869B8F]">
              {bn ? 'এখনো কোনো প্রকাশিত খালি সিট নেই' : 'No published vacant seats yet'}
            </div>
          ) : (
            <div className="space-y-3.5 flex-1 flex flex-col justify-center">
              {areaBars.map((bar, idx) => {
                const widthPct = Math.max(6, Math.round((bar.vacantSeats / maxAreaSeats) * 100));
                return (
                  <div key={bar.area} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-semibold text-[#14201A] dark:text-[#ECF3EE] truncate">
                        {bar.area}
                      </span>
                      <span className="text-[#55695E] dark:text-[#9BB0A3] tabular-nums shrink-0">
                        <strong className="text-[#14201A] dark:text-[#ECF3EE]">
                          {bar.vacantSeats}
                        </strong>{' '}
                        {bn ? 'সিট' : bar.vacantSeats === 1 ? 'seat' : 'seats'} · {bar.posts}{' '}
                        {bn ? 'পোস্ট' : bar.posts === 1 ? 'post' : 'posts'}
                      </span>
                    </div>
                    <div className="h-3 w-full rounded-full bg-[#EFF3F0] dark:bg-[#1E2F27] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor: idx === 0 ? '#F97316' : '#0B5D3B',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 3. Mess Health Donut Chart */}
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-sm p-5">
          <div className="flex items-start justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bn ? 'মেস হেলথ ডিস্ট্রিবিউশন' : 'Mess Health Breakdown'}
              </h3>
              <p className="text-xs text-[#55695E] dark:text-[#9BB0A3] mt-0.5">
                {bn ? 'সাম্প্রতিক কার্যক্রমের ভিত্তিতে সকল মেসের অবস্থা' : 'All messes grouped by recent activity status'}
              </p>
            </div>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('analytics')}
                className="text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline inline-flex items-center gap-0.5 cursor-pointer shrink-0"
              >
                <span>{bn ? 'অ্যানালিটিক্স' : 'Analytics'}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-6">
            <div className="relative w-44 h-44 shrink-0">
              <svg viewBox="0 0 160 160" className="w-full h-full -rotate-90" role="img" aria-label={bn ? 'মেস হেলথ ডোনাট চার্ট' : 'Mess health donut chart'}>
                <circle
                  cx="80"
                  cy="80"
                  r={donutRadius}
                  fill="none"
                  stroke="currentColor"
                  className="text-[#EFF3F0] dark:text-[#1E2F27]"
                  strokeWidth="22"
                />
                {donutTotal > 0 &&
                  donutSegments.map((seg) => {
                    if (seg.count <= 0) return null;
                    const frac = seg.count / donutTotal;
                    const dash = frac * donutCirc;
                    const currentOffset = donutOffset;
                    donutOffset += dash;
                    return (
                      <circle
                        key={seg.key}
                        cx="80"
                        cy="80"
                        r={donutRadius}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth="22"
                        strokeDasharray={`${dash} ${donutCirc - dash}`}
                        strokeDashoffset={-currentOffset}
                      />
                    );
                  })}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                <span className="text-2xl font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
                  {donutTotal}
                </span>
                <span className="text-[11px] font-medium text-[#6B7F74] dark:text-[#869B8F]">
                  {bn ? 'মোট মেস' : 'Total messes'}
                </span>
              </div>
            </div>

            <div className="flex-1 w-full space-y-2.5">
              {donutSegments.map((seg) => {
                const pct = donutTotal > 0 ? Math.round((seg.count / donutTotal) * 100) : 0;
                return (
                  <div key={seg.key} className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-2 text-[#14201A] dark:text-[#ECF3EE] font-medium">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: seg.color }}
                      />
                      <span>{seg.label}</span>
                    </span>
                    <span className="tabular-nums text-[#55695E] dark:text-[#9BB0A3]">
                      <strong className="text-[#14201A] dark:text-[#ECF3EE]">{seg.count}</strong> ({pct}%)
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* 4. Meal-Rate Trend Chart */}
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-sm p-5 flex flex-col">
          <div className="flex items-start justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bn ? 'মিল রেট ট্রেন্ড' : 'Meal-Rate Trend'}
              </h3>
              <p className="text-xs text-[#55695E] dark:text-[#9BB0A3] mt-0.5 tabular-nums">
                {mealRateStats.avg !== null
                  ? bn
                    ? `গড় মিল রেট: ৳${mealRateStats.avg.toFixed(1)} · রিপোর্টকৃত মেস সমূহ`
                    : `Avg meal rate: ৳${mealRateStats.avg.toFixed(1)} across reporting messes`
                  : bn
                    ? 'মেস পারফরম্যান্স রিপোর্টের মিল রেট সারাংশ'
                    : 'Aggregate meal rates from mess performance reports'}
              </p>
            </div>
            <UtensilsCrossed className="w-5 h-5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
          </div>

          {mealRateStats.rows.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-8 text-center text-xs text-[#6B7F74] dark:text-[#869B8F]">
              <p>
                {bn
                  ? 'এখনো কোনো মেসের মিল রেট রিপোর্ট সংরক্ষিত নেই।'
                  : 'No published meal-rate reports available yet.'}
              </p>
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-between gap-4">
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#182820] px-3 py-2 text-center">
                  <p className="text-[10px] font-semibold text-[#6B7F74] dark:text-[#869B8F] inline-flex items-center gap-1">
                    <TrendingUp className="w-3 h-3 text-[#F97316]" />
                    {bn ? 'বেড়েছে' : 'Up'}
                  </p>
                  <p className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
                    {mealRateStats.up}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#182820] px-3 py-2 text-center">
                  <p className="text-[10px] font-semibold text-[#6B7F74] dark:text-[#869B8F] inline-flex items-center gap-1">
                    <TrendingDown className="w-3 h-3 text-[#0B5D3B]" />
                    {bn ? 'কমেছে' : 'Down'}
                  </p>
                  <p className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
                    {mealRateStats.down}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#182820] px-3 py-2 text-center">
                  <p className="text-[10px] font-semibold text-[#6B7F74] dark:text-[#869B8F]">
                    {bn ? 'স্থিতিশীল' : 'Stable'}
                  </p>
                  <p className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
                    {mealRateStats.stable}
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                {mealRateStats.rows.map((row) => {
                  const rate = row.avgMealRate ?? 0;
                  const pct = Math.max(8, Math.round((rate / maxMealRate) * 100));
                  return (
                    <button
                      key={row.messId}
                      type="button"
                      onClick={() => onOpenMess(row.messId)}
                      className="w-full text-left space-y-1 group cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-semibold text-[#14201A] dark:text-[#ECF3EE] group-hover:text-[#0B5D3B] dark:group-hover:text-[#6EE7B7] truncate">
                          {row.messName}
                        </span>
                        <span className="font-bold tabular-nums text-[#14201A] dark:text-[#ECF3EE] shrink-0">
                          ৳{rate.toFixed(1)}
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-[#EFF3F0] dark:bg-[#1E2F27] overflow-hidden">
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
        </div>
      </section>

      {/* Live Pulse Feed + Recent Messes & Users */}
      <section className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Live Pulse Activity Feed */}
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-sm p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#F97316]" />
              <span>{bn ? 'সাম্প্রতিক কার্যক্রম' : 'Live Activity'}</span>
            </h3>
            <span className="text-[11px] font-medium text-[#6B7F74] dark:text-[#869B8F]">
              {bn ? 'রিয়েল-টাইম' : 'Recent'}
            </span>
          </div>

          {pulseItems.length === 0 ? (
            <p className="text-xs text-[#6B7F74] dark:text-[#869B8F] py-6 text-center">
              {bn ? 'কোনো সাম্প্রতিক কার্যক্রম নেই' : 'No recent activity yet'}
            </p>
          ) : (
            <div className="divide-y divide-[#EFF3F0] dark:divide-[#203028]">
              {pulseItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    item.kind === 'mess'
                      ? onOpenMess(item.targetId)
                      : onOpenUser(item.targetId)
                  }
                  className="w-full py-2.5 text-left flex items-start gap-3 hover:bg-[#F7F8F5]/80 dark:hover:bg-[#182820] -mx-2 px-2 rounded-xl transition-colors cursor-pointer"
                >
                  <span
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                      item.kind === 'mess'
                        ? 'bg-[#0B5D3B]/10 text-[#0B5D3B] dark:bg-[#0B5D3B]/30 dark:text-[#6EE7B7]'
                        : 'bg-[#F97316]/12 text-[#F97316]'
                    }`}
                  >
                    {item.kind === 'mess' ? (
                      <Building2 className="w-4 h-4" />
                    ) : (
                      <UserPlus className="w-4 h-4" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                      {item.title}
                    </p>
                    <p className="text-[11px] text-[#55695E] dark:text-[#9BB0A3] truncate">
                      {item.meta}
                    </p>
                  </div>
                  <span className="text-[10px] font-medium text-[#6B7F74] dark:text-[#869B8F] shrink-0 whitespace-nowrap mt-0.5">
                    {formatRelativeTime(item.timeMs, bn)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Recent Messes Table-Card */}
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-sm p-5 xl:col-span-2 flex flex-col gap-5">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bn ? 'সাম্প্রতিক মেসসমূহ' : 'Recent Messes'}
              </h3>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('messes')}
                  className="text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                >
                  <span>{bn ? 'সব মেস' : 'All messes'}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {data.recentMesses.length === 0 ? (
              <p className="text-xs text-[#6B7F74] py-4">{bn ? 'কোনো মেস নেই' : 'No messes yet'}</p>
            ) : (
              <div className="overflow-x-auto -mx-2 px-2">
                <table className="w-full text-left text-xs min-w-[460px]">
                  <thead>
                    <tr className="border-b border-[#E3E9E4] dark:border-[#24372E] text-[#6B7F74] dark:text-[#869B8F]">
                      <th className="pb-2 font-semibold">{bn ? 'মেস' : 'Mess'}</th>
                      <th className="pb-2 font-semibold">{bn ? 'এলাকা' : 'Area'}</th>
                      <th className="pb-2 font-semibold text-right">{bn ? 'সদস্য' : 'Members'}</th>
                      <th className="pb-2 font-semibold text-right">{bn ? 'তৈরি হয়েছে' : 'Created'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFF3F0] dark:divide-[#203028]">
                    {data.recentMesses.slice(0, 5).map((m) => (
                      <tr
                        key={m.id}
                        onClick={() => onOpenMess(m.id)}
                        className="hover:bg-[#F7F8F5] dark:hover:bg-[#182820] transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 pr-3">
                          <p className="font-bold text-[#14201A] dark:text-[#ECF3EE] truncate max-w-[180px]">
                            {m.name}
                          </p>
                          <p className="text-[10px] text-[#6B7F74] dark:text-[#869B8F] tabular-nums">
                            #{formatMessShortId(m.id)}
                          </p>
                        </td>
                        <td className="py-2.5 pr-3 text-[#55695E] dark:text-[#9BB0A3] truncate max-w-[140px]">
                          {normalizeCanonicalArea(m.area)}
                        </td>
                        <td className="py-2.5 text-right tabular-nums font-semibold text-[#14201A] dark:text-[#ECF3EE]">
                          {m.memberCount}{' '}
                          <span className="font-normal text-[#6B7F74]">
                            {bn ? 'সদস্য' : m.memberCount === 1 ? 'member' : 'members'}
                          </span>
                        </td>
                        <td className="py-2.5 text-right text-[#6B7F74] dark:text-[#869B8F] whitespace-nowrap">
                          {formatMsDate(m.createdAtMs, lang)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-[#EFF3F0] dark:border-[#203028]">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bn ? 'সাম্প্রতিক ইউজার' : 'Recent Users'}
              </h3>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('users')}
                  className="text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                >
                  <span>{bn ? 'সব ইউজার' : 'All users'}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {data.recentUsers.length === 0 ? (
              <p className="text-xs text-[#6B7F74] py-4">{bn ? 'কোনো ইউজার নেই' : 'No users yet'}</p>
            ) : (
              <div className="overflow-x-auto -mx-2 px-2">
                <table className="w-full text-left text-xs min-w-[460px]">
                  <thead>
                    <tr className="border-b border-[#E3E9E4] dark:border-[#24372E] text-[#6B7F74] dark:text-[#869B8F]">
                      <th className="pb-2 font-semibold">{bn ? 'নাম' : 'Name'}</th>
                      <th className="pb-2 font-semibold">{bn ? 'ইমেইল' : 'Email'}</th>
                      <th className="pb-2 font-semibold text-right">{bn ? 'ভূমিকা' : 'Role'}</th>
                      <th className="pb-2 font-semibold text-right">{bn ? 'যোগদান' : 'Joined'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFF3F0] dark:divide-[#203028]">
                    {data.recentUsers.slice(0, 5).map((u) => (
                      <tr
                        key={u.uid}
                        onClick={() => onOpenUser(u.uid)}
                        className="hover:bg-[#F7F8F5] dark:hover:bg-[#182820] transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 pr-3 font-bold text-[#14201A] dark:text-[#ECF3EE] truncate max-w-[160px]">
                          {u.name || (bn ? 'নামহীন ইউজার' : 'Unnamed user')}
                        </td>
                        <td className="py-2.5 pr-3 text-[#55695E] dark:text-[#9BB0A3] truncate max-w-[200px]">
                          {maskEmailForDisplay(u.email)}
                        </td>
                        <td className="py-2.5 text-right text-[#55695E] dark:text-[#9BB0A3] capitalize">
                          {u.currentMessRole || 'member'}
                        </td>
                        <td className="py-2.5 text-right text-[#6B7F74] dark:text-[#869B8F] whitespace-nowrap">
                          {formatMsDate(u.createdAtMs, lang)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
