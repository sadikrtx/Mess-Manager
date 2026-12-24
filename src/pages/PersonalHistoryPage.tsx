import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRightLeft,
  ChevronRight,
  Download,
  History,
  Loader2,
  MapPin,
  Printer,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { formatTaka } from '../lib/bazarEngine';
import { formatDisplayDate } from '../lib/dateUtils';
import { getMembershipRoleLabel } from '../lib/membershipPeriodEngine';
import {
  buildPersonalHistoryCsv,
  comparePersonalRangeSlices,
  computeMessVsCurrentComparison,
  type PersonalCrossMessAnalytics,
  type PersonalMonthPoint,
  type PersonalTimelineEntry,
} from '../lib/personalHistoryEngine';
import { fetchPersonalCrossMessHistory } from '../lib/personalHistoryService';
import { UserPerformanceReportCard } from '../components/PerformanceReportCard';
import { MessPerformanceCard } from '../components/MessPerformanceCard';
import type {
  PerformanceDisputeRecord,
  UserPerformanceMetrics,
} from '../lib/performanceReportEngine';
import {
  regenerateMyPerformanceReport,
  subscribeMyPerformanceDisputes,
} from '../lib/performanceReportService';

const MiniTrendSvg: React.FC<{
  points: ReadonlyArray<{ label: string; value: number; sub?: string }>;
  color: string;
  formatValue: (v: number) => string;
}> = ({ points, color, formatValue }) => {
  if (points.length < 2) return null;
  const maxVal = Math.max(...points.map((p) => p.value), 1);
  const minVal = Math.min(...points.map((p) => p.value), 0);
  const span = Math.max(maxVal - minVal, 1);
  const width = 320;
  const height = 104;
  const padX = 20;
  const padY = 18;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = points.map((p, idx) => {
    const x = padX + (innerW * idx) / Math.max(points.length - 1, 1);
    const y = padY + innerH - ((p.value - minVal) / span) * innerH;
    return { x, y, ...p };
  });
  const pathD = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');

  return (
    <div className="space-y-1.5">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-28 overflow-visible"
        role="img"
      >
        <path
          d={pathD}
          fill="none"
          stroke={color}
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {coords.map((c, i) => (
          <g key={`${c.label}-${i}`}>
            <circle cx={c.x} cy={c.y} r="4.5" fill={color} />
            <text
              x={c.x}
              y={Math.max(11, c.y - 9)}
              textAnchor="middle"
              className="fill-[#14201A] dark:fill-[#F0F5F2] text-[9px] font-bold tabular-nums"
            >
              {formatValue(c.value)}
            </text>
          </g>
        ))}
      </svg>
      <div className="flex justify-between text-[10px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] px-1">
        <span>{points[0].label}</span>
        {points.length > 2 && <span>{points[Math.floor(points.length / 2)].label}</span>}
        <span>{points[points.length - 1].label}</span>
      </div>
    </div>
  );
};

export const PersonalHistoryPage: React.FC = () => {
  const { user, profile } = useAuth();
  const { messes, activeMess, membershipPeriods, messesLoading } = useMess();
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [timeline, setTimeline] = useState<PersonalTimelineEntry[]>([]);
  const [monthlyPoints, setMonthlyPoints] = useState<PersonalMonthPoint[]>([]);
  const [analytics, setAnalytics] = useState<PersonalCrossMessAnalytics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [perfReport, setPerfReport] = useState<UserPerformanceMetrics | null>(null);
  const [perfRefreshing, setPerfRefreshing] = useState(false);
  const [perfDisputes, setPerfDisputes] = useState<PerformanceDisputeRecord[]>([]);

  // Cross-mess comparison pickers (month/period keys)
  const [compareA, setCompareA] = useState<string>('');
  const [compareB, setCompareB] = useState<string>('');

  const displayName =
    profile?.name || user?.displayName || user?.email?.split('@')[0] || bi('আমি', 'Me');

  useEffect(() => {
    if (!user || messesLoading) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchPersonalCrossMessHistory({
      uid: user.uid,
      messes,
      periods: membershipPeriods,
      lang,
    })
      .then((res) => {
        if (cancelled) return;
        setTimeline(res.timeline);
        setMonthlyPoints(res.monthlyPoints);
        setAnalytics(res.analytics);
        const sortedKeys = [...res.monthlyPoints]
          .sort((a, b) => b.monthKey.localeCompare(a.monthKey))
          .map((p) => p.key);
        if (sortedKeys.length >= 1) setCompareA((prev) => prev || sortedKeys[0]);
        if (sortedKeys.length >= 2) setCompareB((prev) => prev || sortedKeys[1]);
      })
      .catch((err) => {
        if (!cancelled) {
          console.error('Personal history load failed:', err);
          setError(
            bi(
              'ইতিহাসের তথ্য লোড করা যায়নি। আবার চেষ্টা করুন।',
              'Could not load personal history. Please try again.'
            )
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user?.uid, messesLoading, messes.length, membershipPeriods.length, lang]);

  useEffect(() => {
    if (!user?.uid) {
      setPerfDisputes([]);
      return;
    }
    return subscribeMyPerformanceDisputes(user.uid, setPerfDisputes);
  }, [user?.uid]);

  useEffect(() => {
    if (!user?.uid || messesLoading) return;
    let cancelled = false;
    regenerateMyPerformanceReport({
      uid: user.uid,
      userName: displayName,
      messes,
      periods: membershipPeriods,
      lang,
    })
      .then((res) => {
        if (!cancelled) setPerfReport(res);
      })
      .catch((err) => {
        console.error('Performance report generation failed:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.uid, messesLoading, messes.length, membershipPeriods.length, lang, displayName]);

  const handleRefreshPerfReport = async () => {
    if (!user?.uid || perfRefreshing) return;
    setPerfRefreshing(true);
    try {
      const fresh = await regenerateMyPerformanceReport({
        uid: user.uid,
        userName: displayName,
        messes,
        periods: membershipPeriods,
        lang,
      });
      setPerfReport(fresh);
      showToast(bi('রিপোর্ট পুনরায় যাচাই হয়েছে ✓', 'Report regenerated ✓'));
    } catch {
      showToast(bi('রিপোর্ট রিফ্রেশ করা যায়নি।', 'Could not refresh report.'), 'error');
    } finally {
      setPerfRefreshing(false);
    }
  };

  const compareResult = useMemo(() => {
    if (!compareA || !compareB || compareA === compareB) return null;
    const pA = monthlyPoints.filter((p) => p.key === compareA);
    const pB = monthlyPoints.filter((p) => p.key === compareB);
    if (pA.length === 0 || pB.length === 0) return null;
    return comparePersonalRangeSlices({ pointsA: pA, pointsB: pB });
  }, [compareA, compareB, monthlyPoints]);

  // Previous mess vs Current mess side-by-side comparison (real records only)
  const latestPastPeriod = useMemo(
    () => timeline.find((t) => t.status !== 'active' && t.messId !== activeMess?.id) ?? null,
    [timeline, activeMess?.id]
  );

  const prevVsCurrentRows = useMemo(() => {
    if (!activeMess || !latestPastPeriod) return null;
    const agg = (pts: ReadonlyArray<PersonalMonthPoint>) => {
      if (pts.length === 0) {
        return {
          avgMealRate: null as number | null,
          avgMonthlyCost: null as number | null,
          totalDeposits: null as number | null,
          finesTotal: null as number | null,
        };
      }
      const rPts = pts.filter((p) => p.mealRate !== null && p.mealRate > 0);
      const cPts = pts.filter((p) => p.totalPersonalCost > 0);
      const depSum = Math.round(pts.reduce((s, p) => s + p.deposits, 0));
      const fineSum = Math.round(pts.reduce((s, p) => s + p.fines, 0));
      return {
        avgMealRate:
          rPts.length > 0
            ? Math.round(
                (rPts.reduce((s, p) => s + (p.mealRate ?? 0), 0) / rPts.length) * 100
              ) / 100
            : null,
        avgMonthlyCost:
          cPts.length > 0
            ? Math.round(cPts.reduce((s, p) => s + p.totalPersonalCost, 0) / cPts.length)
            : null,
        totalDeposits: depSum > 0 ? depSum : null,
        finesTotal: fineSum,
      };
    };

    const byPeriod = monthlyPoints.filter((p) => p.periodId === latestPastPeriod.periodId);
    const prevPts =
      byPeriod.length > 0
        ? byPeriod
        : monthlyPoints.filter((p) => p.messId === latestPastPeriod.messId);
    const currPts = monthlyPoints.filter((p) => p.messId === activeMess.id);
    const prevAgg = agg(prevPts);
    const currAgg = agg(currPts);

    return computeMessVsCurrentComparison({
      prev: {
        messName: latestPastPeriod.messName,
        avgMealRate: prevAgg.avgMealRate,
        avgMonthlyCost: prevAgg.avgMonthlyCost,
        depositOnTimePct: null,
        totalDeposits: prevAgg.totalDeposits,
        finesCount: null,
        finesTotal: prevAgg.finesTotal,
        dutyReliabilityPct: null,
        dutyCompletedCount: null,
        dutyAssignedCount: null,
      },
      curr: {
        messName: activeMess.name,
        avgMealRate: currAgg.avgMealRate,
        avgMonthlyCost: currAgg.avgMonthlyCost,
        depositOnTimePct: null,
        totalDeposits: currAgg.totalDeposits,
        finesCount: null,
        finesTotal: currAgg.finesTotal,
        dutyReliabilityPct: null,
        dutyCompletedCount: null,
        dutyAssignedCount: null,
      },
    });
  }, [activeMess, latestPastPeriod, monthlyPoints]);

  const handleExportCsv = () => {
    if (!analytics) return;
    try {
      const csv = buildPersonalHistoryCsv({
        userName: displayName,
        timeline,
        monthlyPoints,
        analytics,
        lang,
      });
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `my-mess-history-${lang}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(bi('CSV ফাইল ডাউনলোড হয়েছে ✓', 'CSV exported ✓'));
    } catch {
      showToast(bi('CSV এক্সপোর্ট ব্যর্থ হয়েছে', 'CSV export failed'), 'error');
    }
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0B120E] text-[#14201A] dark:text-[#F0F5F2] flex flex-col">
      {/* Header (mobile/tablet only — desktop uses DesktopSidebarShell header) */}
      <header className="lg:hidden sticky top-[var(--env-bar-height)] z-40 h-16 bg-white dark:bg-[#131F19] border-b border-[#E3E9E4] dark:border-[#24372D] print:hidden">
        <div className="max-w-[1280px] mx-auto h-full px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => navigate(-1)}
              aria-label={bi('ফিরে যান', 'Back')}
              className="w-11 h-11 -ml-2 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1C2D24] flex items-center justify-center cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-lg font-bold truncate">
              {bi('আমার ইতিহাস', 'My History')}
            </h1>
          </div>

          {analytics && analytics.hasAnyHistory && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleExportCsv}
                className="min-h-[40px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372D] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#EAF4EE] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#0B5D3B]" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[40px] px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 xl:px-8 py-5 lg:py-6 pb-12 space-y-6">
        {analytics && analytics.hasAnyHistory && (
          <div className="hidden lg:flex items-center justify-between gap-3 print:hidden">
            <p className="text-sm font-medium text-[#5B6B62] dark:text-[#9CB0A5]">
              {bi(
                'পারফরম্যান্স রিপোর্ট, পূর্বের মেস টাইমলাইন ও মাসওয়ারি তুলনা',
                'Performance report, past mess timeline, and monthly comparisons'
              )}
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportCsv}
                className="min-h-[38px] px-3.5 rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#EAF4EE] whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#0B5D3B]" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
            </div>
          </div>
        )}
        {loading && (
          <div className="rounded-3xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-12 flex flex-col items-center gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-[#0B5D3B]" />
            <span className="text-xs text-[#5B6B62]">
              {bi('আপনার মেস ইতিহাস তৈরি হচ্ছে...', 'Building your timeline & analytics...')}
            </span>
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/20 p-5 text-sm font-medium text-[#DC2626]">
            {error}
          </div>
        )}

        {!loading && !error && analytics && !analytics.hasAnyHistory && (
          <>
            {perfReport && (
              <UserPerformanceReportCard
                report={perfReport}
                mode="owner"
                defaultExpanded
                refreshing={perfRefreshing}
                onRefresh={handleRefreshPerfReport}
                disputes={perfDisputes}
                totalDeposits={analytics.totalDeposits}
                totalOwnBazar={analytics.totalOwnBazar}
                totalMeals={analytics.totalMeals}
              />
            )}
            <section className="rounded-3xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft p-8 text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-[#EAF4EE] dark:bg-[#172B21] text-[#0B5D3B] mx-auto flex items-center justify-center">
                <History className="w-7 h-7" />
              </div>
              <h2 className="text-lg font-bold">
                {bi('এখনো কোনো মেসের ইতিহাস নেই', 'No mess history yet')}
              </h2>
              <p className="text-sm text-[#5B6B62] dark:text-[#9CB0A5] max-w-md mx-auto">
                {bi(
                  'আপনি যখন মেসে যোগ দেবেন বা মাস শেষ করবেন, তখন এখানে আপনার আসল মিল রেট, খরচ ও সময়কালের টাইমলাইন দেখা যাবে।',
                  'Once you join a mess and record meals or deposits, your personal timeline and real trends will appear here.'
                )}
              </p>
            </section>
          </>
        )}

        {!loading && !error && analytics && analytics.hasAnyHistory && (
          <>
            {(perfReport || activeMess) && (
              <div
                className={`grid grid-cols-1 gap-4 items-stretch ${
                  perfReport && activeMess ? 'lg:grid-cols-2' : ''
                }`}
              >
                {perfReport && (
                  <UserPerformanceReportCard
                    report={perfReport}
                    mode="owner"
                    refreshing={perfRefreshing}
                    onRefresh={handleRefreshPerfReport}
                    disputes={perfDisputes}
                    totalDeposits={analytics.totalDeposits}
                    totalOwnBazar={analytics.totalOwnBazar}
                    totalMeals={analytics.totalMeals}
                  />
                )}
                {activeMess && (
                  <MessPerformanceCard
                    messId={activeMess.id}
                    messName={activeMess.name}
                  />
                )}
              </div>
            )}
            {/* Two-column Desktop Layout: Detail & Analytics (Left 7 cols) + Timeline (Right 5 cols) */}
            <div className="space-y-6 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-5 lg:items-start">
              <div className="space-y-6 lg:col-span-7">
            {/* Distinct Personal Journey Hero Banner */}
            <section className="rounded-3xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white p-6 shadow-soft space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-white/75">
                    {bi('ব্যক্তিগত মেস যাত্রা', 'Personal Mess Journey')}
                  </span>
                  <h2 className="text-2xl font-extrabold mt-0.5">{displayName}</h2>
                </div>
                <span className="rounded-2xl bg-white/15 px-3 py-1.5 text-xs font-bold tabular-nums">
                  {bi(
                    `${analytics.totalPeriods}টি সময়কাল`,
                    `${analytics.totalPeriods} period${analytics.totalPeriods === 1 ? '' : 's'}`
                  )}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-white/15 tabular-nums">
                <div>
                  <div className="text-[11px] text-white/75">
                    {bi('মোট মেস', 'Messes')}
                  </div>
                  <div className="text-xl font-extrabold">
                    {analytics.totalDistinctMesses}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-white/75">
                    {bi('মোট সময়', 'Tenure')}
                  </div>
                  <div className="text-xl font-extrabold">
                    {analytics.totalMonthsStayed > 0
                      ? `${analytics.totalMonthsStayed} ${bi('মাস', 'mo')}`
                      : (() => {
                          const totalDays = timeline.reduce((s, t) => s + (t.daysStayed || 0), 0);
                          return totalDays > 0
                            ? `${totalDays} ${bi('দিন', 'd')}`
                            : bi('নতুন', 'New');
                        })()}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-white/75">
                    {bi('মোট জমা', 'Total Deposits')}
                  </div>
                  <div className="text-xl font-extrabold">
                    {monthlyPoints.length > 0
                      ? formatTaka(analytics.totalDeposits)
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-white/75">
                    {bi('গড় মাসিক খরচ', 'Avg Monthly Cost')}
                  </div>
                  <div className="text-xl font-extrabold">
                    {analytics.avgMonthlyCost !== null
                      ? formatTaka(analytics.avgMonthlyCost)
                      : '—'}
                  </div>
                </div>
              </div>
            </section>
              </div>

            {/* Vertical Timeline of Every Membership Period (Rejoin = separate card!) */}
            <section className="space-y-3 lg:col-span-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base sm:text-lg font-bold">
                  {bi('সদস্যপদের টাইমলাইন', 'Membership Timeline')}
                </h2>
                <span className="text-xs font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                  {bi(
                    'একই মেসে আবার যোগ দিলেও আলাদা কার্ডে থাকবে',
                    'Rejoins are kept separate'
                  )}
                </span>
              </div>

              <div className="relative pl-6 space-y-4">
                <div
                  aria-hidden="true"
                  className="absolute left-[9px] top-2 bottom-2 w-0.5 bg-[#D3DFD8] dark:bg-[#24372D]"
                />

                {timeline.map((item) => {
                  const isActive = item.status === 'active';
                  return (
                    <div key={item.periodId} className="relative">
                      <span
                        aria-hidden="true"
                        className={`absolute -left-6 top-4 w-[19px] h-[19px] rounded-full border-4 border-[#F7F8F5] dark:border-[#0B120E] ${
                          isActive ? 'bg-[#0B5D3B]' : 'bg-[#F97316]'
                        }`}
                      />
                      <article className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="text-base font-bold break-words">
                                {item.messName}
                              </h3>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  isActive
                                    ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                                    : 'bg-[#F1F5F2] dark:bg-[#1C2D24] text-[#5B6B62] dark:text-[#9CB0A5]'
                                }`}
                              >
                                {isActive
                                  ? bi('বর্তমান', 'Current')
                                  : bi('পুরনো মেস — শুধু ইতিহাস দেখা যাবে', 'Old mess — history only')}
                              </span>
                              {item.isMessClosed && (
                                <span className="rounded-full bg-[#FEF2F2] text-[#DC2626] px-2 py-0.5 text-[10px] font-bold">
                                  {bi('বন্ধ', 'Closed')}
                                </span>
                              )}
                            </div>
                            {item.area && (
                              <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1 mt-0.5">
                                <MapPin className="w-3 h-3" />
                                <span>{item.area}</span>
                              </p>
                            )}
                          </div>
                          <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/25 px-2.5 py-0.5 text-[11px] font-bold shrink-0">
                            {getMembershipRoleLabel(item.role, lang)}
                          </span>
                        </div>

                        <div className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums flex flex-wrap gap-x-2.5 gap-y-1">
                          <span>
                            {formatDisplayDate(item.joinDate, lang)} →{' '}
                            {item.leaveDate
                              ? formatDisplayDate(item.leaveDate, lang)
                              : bi('বর্তমান', 'Present')}
                          </span>
                          <span>
                            • {item.monthsStayed} {bi('মাস', 'mo')}
                          </span>
                          {item.avgMealRate !== null && (
                            <span>
                              • {bi('গড় রেট', 'Avg rate')} ৳{item.avgMealRate.toFixed(2)}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E3E9E4] dark:border-[#24372D]">
                          {item.settlementStatus === 'due' ? (
                            <span className="text-xs font-bold text-[#DC2626] tabular-nums">
                              {bi(`বাকি আছে ${formatTaka(item.dueAmount)}`, `Due ${formatTaka(item.dueAmount)}`)}
                            </span>
                          ) : item.settlementStatus === 'settled' ? (
                            <span className="text-xs font-bold text-[#15803D]">
                              {bi('পরিশোধিত', 'Settled')}
                            </span>
                          ) : item.settlementStatus === 'active' ? (
                            <span className="text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">
                              {bi('চলমান সদস্যপদ', 'Active membership')}
                            </span>
                          ) : (
                            <span className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                              {bi('আর্কাইভ সংরক্ষিত', 'Archived')}
                            </span>
                          )}

                          {!isActive && (
                            <button
                              type="button"
                              onClick={() =>
                                navigate(`/app/archive/${item.messId}?period=${item.periodId}`)
                              }
                              className="min-h-[36px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372D] hover:bg-[#EAF4EE] text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1 cursor-pointer print:hidden"
                            >
                              <span>{bi('আর্কাইভ দেখুন', 'View Archive')}</span>
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </article>
                    </div>
                  );
                })}
              </div>
            </section>
            </div>

            {/* Side-by-side Previous Mess vs Current Mess Comparison */}
            {prevVsCurrentRows && latestPastPeriod && activeMess && (
              <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <ArrowRightLeft className="w-4 h-4 text-[#0B5D3B]" />
                  <h3 className="text-sm sm:text-base font-bold">
                    {bi('পুরনো মেস বনাম বর্তমান মেস', 'Previous Mess vs Current Mess')}
                  </h3>
                </div>
                <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                  {bi(
                    'শুধু আসল রেকর্ড থেকে হিসাব করা হয়েছে। যেসব মেট্রিক প্রতি মেসে আলাদাভাবে সংরক্ষিত নেই সেখানে "—" দেখানো হয়েছে।',
                    'Calculated strictly from real records. Metrics not tracked per mess show "—".'
                  )}
                </p>

                <div className="grid grid-cols-3 gap-2 text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5] border-b border-[#E3E9E4] dark:border-[#24372D] pb-2">
                  <span>{bi('বিষয়', 'Metric')}</span>
                  <span className="truncate">{latestPastPeriod.messName}</span>
                  <span className="truncate text-[#0B5D3B] dark:text-[#6EE7B7]">
                    {activeMess.name}
                  </span>
                </div>

                <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372D] text-xs sm:text-sm tabular-nums">
                  {prevVsCurrentRows.map((row) => (
                    <div key={row.id} className="py-2.5 grid grid-cols-3 gap-2 items-center">
                      <span className="font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                        {bi(row.labelBn, row.labelEn)}
                      </span>
                      <span className="font-bold">{row.prevText}</span>
                      <div>
                        <span className="font-bold">{row.currText}</span>
                        <span
                          className={`block text-[10px] font-bold ${
                            row.tone === 'good'
                              ? 'text-[#15803D]'
                              : row.tone === 'bad'
                                ? 'text-[#DC2626]'
                                : 'text-[#5B6B62] dark:text-[#9CB0A5]'
                          }`}
                        >
                          {bi(row.diffTextBn, row.diffTextEn)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Real-Data Cross-Mess Trend Charts */}
            <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold">
                    {bi('মিল রেট ট্রেন্ড', 'Meal Rate Trend')}
                  </h3>
                  {analytics.avgMealRate !== null && (
                    <span className="text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                      {bi('গড়', 'Avg')} ৳{analytics.avgMealRate.toFixed(2)}
                    </span>
                  )}
                </div>
                {analytics.mealRateTrend.length >= 2 ? (
                  <MiniTrendSvg
                    points={analytics.mealRateTrend.slice(-6).map((p) => ({
                      label: `${p.label.split(' ')[0]}`,
                      value: p.mealRate ?? 0,
                    }))}
                    color="#0B5D3B"
                    formatValue={(v) => `৳${v.toFixed(0)}`}
                  />
                ) : (
                  <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] py-6 text-center">
                    {bi(
                      'ট্রেন্ড দেখার জন্য অন্তত ২টি বন্ধ বা নিষ্পত্তিকৃত মাসের মিল রেট প্রয়োজন।',
                      'At least 2 closed/settled months with meal rate data are needed to display a trend.'
                    )}
                  </p>
                )}
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold">
                    {bi('মাসিক ব্যক্তিগত খরচ ট্রেন্ড', 'Monthly Cost Trend')}
                  </h3>
                  {analytics.avgMonthlyCost !== null && (
                    <span className="text-xs font-bold text-[#F97316] tabular-nums">
                      {bi('গড়', 'Avg')} {formatTaka(analytics.avgMonthlyCost)}
                    </span>
                  )}
                </div>
                {analytics.monthlyCostTrend.filter((p) => p.totalPersonalCost > 0).length >= 2 ? (
                  <MiniTrendSvg
                    points={analytics.monthlyCostTrend
                      .filter((p) => p.totalPersonalCost > 0)
                      .slice(-6)
                      .map((p) => ({
                        label: `${p.label.split(' ')[0]}`,
                        value: p.totalPersonalCost,
                      }))}
                    color="#F97316"
                    formatValue={(v) => `৳${Math.round(v)}`}
                  />
                ) : (
                  <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] py-6 text-center">
                    {bi(
                      'খরচের ট্রেন্ড দেখার জন্য অন্তত ২ মাসের হিসাব প্রয়োজন।',
                      'At least 2 months of recorded cost data are needed for the cost trend.'
                    )}
                  </p>
                )}
              </div>
            </section>

            {/* Cross-Mess Comparison Tool (Reusing Prompt 21 style deltas) */}
            {monthlyPoints.length >= 2 && (
              <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <ArrowRightLeft className="w-4 h-4 text-[#0B5D3B]" />
                  <h3 className="text-sm sm:text-base font-bold">
                    {bi('দুই মাস বা দুই মেসের তুলনা', 'Compare Across Months / Messes')}
                  </h3>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 print:hidden">
                  <select
                    value={compareA}
                    onChange={(e) => setCompareA(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372D] text-xs sm:text-sm font-semibold"
                  >
                    {monthlyPoints.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.label} — {p.messName}
                      </option>
                    ))}
                  </select>
                  <select
                    value={compareB}
                    onChange={(e) => setCompareB(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372D] text-xs sm:text-sm font-semibold"
                  >
                    {monthlyPoints.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.label} — {p.messName}
                      </option>
                    ))}
                  </select>
                </div>

                {compareResult && (
                  <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372D] text-sm tabular-nums">
                    {compareResult.map((m) => (
                      <div key={m.id} className="py-2.5 flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                          {bi(m.labelBn, m.labelEn)}
                        </span>
                        <div className="text-right">
                          <div className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                            {m.textA} vs {m.textB}
                          </div>
                          <div
                            className={`text-xs font-bold inline-flex items-center gap-1 ${
                              m.tone === 'bad'
                                ? 'text-[#DC2626]'
                                : m.tone === 'good'
                                  ? 'text-[#15803D]'
                                  : 'text-[#14201A] dark:text-[#F0F5F2]'
                            }`}
                          >
                            {m.direction === 'up' && <TrendingUp className="w-3.5 h-3.5" />}
                            {m.direction === 'down' && <TrendingDown className="w-3.5 h-3.5" />}
                            <span>
                              {bi(m.diffTextBn, m.diffTextEn)}{' '}
                              {m.pctText ? `(${m.pctText})` : ''}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
};
