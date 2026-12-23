import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRightLeft,
  Copy,
  Info,
  Loader2,
  Lock,
  MapPin,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { UserPerformanceReportCard } from '../components/PerformanceReportCard';
import { formatTaka } from '../lib/bazarEngine';
import { formatDisplayDate, formatMonthYearLabel } from '../lib/dateUtils';
import { formatDueStatusBadgeText } from '../lib/exitFlowEngine';
import { formatExitSettlementWhatsAppText } from '../lib/exitSettlementEngine';
import { getMembershipRoleLabel } from '../lib/membershipPeriodEngine';
import {
  computeMessVsCurrentComparison,
  type PersonalMonthPoint,
} from '../lib/personalHistoryEngine';
import {
  fetchPastMessArchiveData,
  fetchPersonalCrossMessHistory,
  type PastMessArchiveData,
} from '../lib/personalHistoryService';
import type {
  PerformanceDisputeRecord,
  UserPerformanceMetrics,
} from '../lib/performanceReportEngine';
import {
  regenerateMyPerformanceReport,
  subscribeMyPerformanceDisputes,
} from '../lib/performanceReportService';

type ArchiveTab = 'summary' | 'months' | 'report' | 'compare';

function summarizeMessPoints(points: ReadonlyArray<PersonalMonthPoint>): {
  avgMealRate: number | null;
  avgMonthlyCost: number | null;
  totalDeposits: number | null;
  finesTotal: number | null;
} {
  if (points.length === 0) {
    return {
      avgMealRate: null,
      avgMonthlyCost: null,
      totalDeposits: null,
      finesTotal: null,
    };
  }
  const ratePts = points.filter((p) => p.mealRate !== null && p.mealRate > 0);
  const avgMealRate =
    ratePts.length > 0
      ? Math.round((ratePts.reduce((s, p) => s + (p.mealRate ?? 0), 0) / ratePts.length) * 100) /
        100
      : null;
  const costPts = points.filter((p) => p.totalPersonalCost > 0);
  const avgMonthlyCost =
    costPts.length > 0
      ? Math.round(costPts.reduce((s, p) => s + p.totalPersonalCost, 0) / costPts.length)
      : null;
  const totalDeposits = Math.round(points.reduce((s, p) => s + p.deposits, 0));
  const finesTotal = Math.round(points.reduce((s, p) => s + p.fines, 0));
  return {
    avgMealRate,
    avgMonthlyCost,
    totalDeposits: totalDeposits > 0 ? totalDeposits : null,
    finesTotal,
  };
}

export const PastMessArchivePage: React.FC = () => {
  const { messId } = useParams<{ messId: string }>();
  const [searchParams] = useSearchParams();
  const periodId = searchParams.get('period');
  const navigate = useNavigate();

  const { user, profile } = useAuth();
  const { activeMess, membershipPeriods, messes } = useMess();
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();

  const [tab, setTab] = useState<ArchiveTab>('summary');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PastMessArchiveData | null>(null);
  const [allMonthPoints, setAllMonthPoints] = useState<PersonalMonthPoint[]>([]);
  const [perfReport, setPerfReport] = useState<UserPerformanceMetrics | null>(null);
  const [perfDisputes, setPerfDisputes] = useState<PerformanceDisputeRecord[]>([]);

  const period =
    membershipPeriods.find((p) => p.id === periodId) ??
    membershipPeriods.find((p) => p.messId === messId && p.status === 'left') ??
    null;
  const messMeta = messes.find((m) => m.id === messId) ?? null;

  const displayName =
    profile?.name || user?.displayName || user?.email?.split('@')[0] || bi('আমি', 'Me');

  useEffect(() => {
    if (!user || !messId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      fetchPastMessArchiveData({
        messId,
        uid: user.uid,
        fallbackJoinDate: period?.joinDate ?? messMeta?.myJoinDate,
        fallbackLeaveDate: period?.leaveDate ?? messMeta?.myLeaveDate ?? undefined,
      }),
      fetchPersonalCrossMessHistory({
        uid: user.uid,
        messes,
        periods: membershipPeriods,
        lang,
      }).catch(() => null),
    ])
      .then(([res, cross]) => {
        if (cancelled) return;
        setData(res);
        if (cross) setAllMonthPoints(cross.monthlyPoints);
      })
      .catch((err) => {
        if (!cancelled) {
          console.error('Archive load error:', err);
          setError(
            bi(
              'পুরনো মেসের ইতিহাস লোড করা যায়নি। আপনি এই মেসের সদস্য ছিলেন কি না যাচাই করুন।',
              'Could not load history data. Please verify your past membership.'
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
  }, [user?.uid, messId, period?.id, lang]);

  useEffect(() => {
    if (!user?.uid) {
      setPerfDisputes([]);
      return;
    }
    return subscribeMyPerformanceDisputes(user.uid, setPerfDisputes);
  }, [user?.uid]);

  useEffect(() => {
    if (!user?.uid || !messId) return;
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
      .catch(() => {
        // Non-fatal: history summary still renders
      });
    return () => {
      cancelled = true;
    };
  }, [user?.uid, messId, messes.length, membershipPeriods.length, lang, displayName]);

  const role =
    period?.role ??
    (messMeta?.myRole === 'manager'
      ? 'manager'
      : messMeta?.myIsHelper
        ? 'co-manager'
        : 'member');

  const settlement = data?.latestSettlement ?? null;
  const dueBadge = settlement
    ? formatDueStatusBadgeText(settlement.finalNetAmount, lang)
    : null;

  const thisMessPoints = useMemo(() => {
    if (!messId) return [];
    const byPeriod = period
      ? allMonthPoints.filter((p) => p.periodId === period.id)
      : [];
    return byPeriod.length > 0
      ? byPeriod
      : allMonthPoints.filter((p) => p.messId === messId);
  }, [allMonthPoints, messId, period?.id]);

  const currentMessPoints = useMemo(() => {
    if (!activeMess || activeMess.id === messId) return [];
    return allMonthPoints.filter((p) => p.messId === activeMess.id);
  }, [allMonthPoints, activeMess?.id, messId]);

  const comparisonRows = useMemo(() => {
    if (!data || !activeMess || activeMess.id === data.messId) return null;
    const prevAgg = summarizeMessPoints(thisMessPoints);
    const currAgg = summarizeMessPoints(currentMessPoints);
    return computeMessVsCurrentComparison({
      prev: {
        messName: data.messName,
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
  }, [data, activeMess, thisMessPoints, currentMessPoints]);

  const handleCopySlip = async () => {
    if (!data || !settlement) return;
    const text = formatExitSettlementWhatsAppText({
      settlement,
      messName: data.messName,
      lang,
    });
    try {
      await navigator.clipboard.writeText(text);
      showToast(bi('নিষ্পত্তি স্লিপ কপি হয়েছে ✓', 'Settlement slip copied ✓'));
    } catch {
      showToast(bi('কপি করা যায়নি', 'Could not copy'), 'error');
    }
  };

  const totalOwnDeposits = data
    ? Math.round(data.myDeposits.reduce((sum, d) => sum + d.amount, 0))
    : 0;
  const totalOwnBazar = data
    ? Math.round(
        data.myBazar
          .filter((b) => b.source === 'own')
          .reduce((sum, b) => sum + b.amount, 0)
      )
    : 0;

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0B120E] text-[#14201A] dark:text-[#F0F5F2] flex flex-col">
      {/* Header — strictly read-only, zero edit/switch/manager controls */}
      <header className="sticky top-[var(--env-bar-height)] lg:static z-30 h-16 lg:h-auto bg-white lg:bg-transparent dark:bg-[#131F19] lg:dark:bg-transparent border-b lg:border-b-0 border-[#E3E9E4] dark:border-[#24372D] print:hidden">
        <div className="max-w-[1280px] mx-auto h-full px-4 sm:px-6 xl:px-8 lg:pt-4 flex items-center justify-between lg:justify-end gap-2">
          <div className="flex lg:hidden items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => navigate(-1)}
              aria-label={bi('ফিরে যান', 'Back')}
              className="w-11 h-11 -ml-2 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1C2D24] flex items-center justify-center cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold truncate">
                {data?.messName || period?.messName || bi('পুরনো মেস', 'Old Mess')}
              </h1>
              <p className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                <Lock className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  {bi('পুরনো মেস — শুধু ইতিহাস দেখা যাবে', 'Old mess — history only')}
                </span>
              </p>
            </div>
          </div>
          {settlement && (
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[40px] px-3.5 rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap hover:bg-[#F7F8F5] dark:hover:bg-[#1C2D24] cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span className="hidden sm:inline">{bi('প্রিন্ট / PDF', 'Print / PDF')}</span>
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 xl:px-8 py-5 pb-12 space-y-4">
        {loading && (
          <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-10 flex flex-col items-center gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-[#0B5D3B]" />
            <span className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
              {bi('ইতিহাস লোড হচ্ছে...', 'Loading history...')}
            </span>
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#DC2626]/25 p-6 text-center space-y-2">
            <AlertCircle className="w-7 h-7 text-[#DC2626] mx-auto" />
            <p className="text-sm font-semibold text-[#DC2626]">{error}</p>
          </div>
        )}

        {!loading && !error && data && (
          <>
            {/* Period Metadata & Strict Read-Only Banner */}
            <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h2 className="text-lg sm:text-xl font-bold break-words">
                      {data.messName}
                    </h2>
                    <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/25 px-2.5 py-0.5 text-[11px] font-bold">
                      {bi('পুরনো মেস — শুধু ইতিহাস দেখা যাবে', 'Old mess — history only')}
                    </span>
                    {data.isMessClosed && (
                      <span className="rounded-full bg-[#F1F5F2] dark:bg-[#1F3128] text-[#5B6B62] dark:text-[#9CB0A5] px-2.5 py-0.5 text-[11px] font-bold">
                        {bi('মেস বন্ধ', 'Closed')}
                      </span>
                    )}
                  </div>
                  {data.area && (
                    <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1 mt-1">
                      <MapPin className="w-3.5 h-3.5" />
                      <span>{data.area}</span>
                    </p>
                  )}
                  <p className="text-xs sm:text-sm font-semibold text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums mt-1.5">
                    {formatDisplayDate(data.joinDate, lang)} →{' '}
                    {formatDisplayDate(data.leaveDate, lang)} •{' '}
                    {getMembershipRoleLabel(role, lang)}
                  </p>
                </div>

                {dueBadge && (
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-bold shrink-0 ${
                      dueBadge.isDue
                        ? 'bg-[#FEF2F2] text-[#DC2626] border border-[#DC2626]/20'
                        : 'bg-[#EAF4EE] text-[#15803D] border border-[#15803D]/20'
                    }`}
                  >
                    {dueBadge.text}
                  </span>
                )}
              </div>

              <div className="rounded-xl bg-[#EAF4EE]/60 dark:bg-[#172B21] px-3.5 py-2.5 text-xs text-[#0B5D3B] dark:text-[#6EE7B7] flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {bi(
                    'শুধু আপনার নিজের হিসাবের সারসংক্ষেপ, বিদায় স্লিপ ও পারফরম্যান্স রিপোর্ট দেখানো হচ্ছে। কোনো মিল/বাজার/চ্যাট/নোটিশ/সদস্য তালিকা বা ম্যানেজার নিয়ন্ত্রণ এখানে নেই।',
                    'Only your own account summary, exit slip, and performance report are shown. Meals, bazar, chat, notices, member list, editing, and manager controls are disabled.'
                  )}
                </span>
              </div>

              <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372D] px-3.5 py-2.5 text-xs text-[#5B6B62] dark:text-[#9CB0A5] flex items-start gap-2">
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#F97316]" />
                <span>
                  {bi(
                    'এই মেসে পুনরায় যোগ দিতে হলে প্রথমে বর্তমান চলমান মেস থেকে বিদায় নিন, তারপর এই মেসের ম্যানেজারের শেয়ার করা QR কোড বা ইনভাইট লিংকের মাধ্যমে অনুমোদনসহ নতুন করে আবেদন করুন।',
                    'To rejoin this mess, first exit your current running mess, then apply again via the manager’s shared QR code or invite link with approval.'
                  )}
                </span>
              </div>
            </section>

            {/* Strictly read-only tabs: Summary / Month-wise Hisab / Performance Report / Compare */}
            <div className="flex gap-1.5 overflow-x-auto pb-1 print:hidden">
              {(
                [
                  { id: 'summary', bn: 'সারসংক্ষেপ ও স্লিপ', en: 'Summary & Slip' },
                  { id: 'months', bn: `মাসওয়ারি হিসাব (${data.sharedMonths.length})`, en: `Months (${data.sharedMonths.length})` },
                  { id: 'report', bn: 'পারফরম্যান্স রিপোর্ট', en: 'Report' },
                  ...(comparisonRows
                    ? ([{ id: 'compare', bn: 'তুলনা (বর্তমান মেস)', en: 'Compare' }] as const)
                    : []),
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`min-h-[42px] px-3.5 rounded-xl text-xs sm:text-sm font-bold shrink-0 cursor-pointer transition-colors ${
                    tab === item.id
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] text-[#5B6B62] dark:text-[#9CB0A5]'
                  }`}
                >
                  {bi(item.bn, item.en)}
                </button>
              ))}
            </div>

            {/* Summary & Exit Settlement Slip */}
            {tab === 'summary' && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2.5 tabular-nums">
                  <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-3.5">
                    <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                      {bi('আমার জমা', 'My Deposits')}
                    </div>
                    <div className="text-lg font-extrabold text-[#15803D] mt-0.5">
                      {totalOwnDeposits > 0 ? formatTaka(totalOwnDeposits) : '—'}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-3.5">
                    <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                      {bi('নিজ পকেট বাজার', 'Own Bazar')}
                    </div>
                    <div className="text-lg font-extrabold text-[#F97316] mt-0.5">
                      {totalOwnBazar > 0 ? formatTaka(totalOwnBazar) : '—'}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-3.5">
                    <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                      {bi('নিষ্পত্তি ফল', 'Settlement')}
                    </div>
                    <div
                      className={`text-sm sm:text-base font-extrabold mt-1 ${
                        !settlement
                          ? 'text-[#5B6B62] dark:text-[#9CB0A5]'
                          : settlement.finalNetAmount >= 0
                            ? 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                            : 'text-[#DC2626]'
                      }`}
                    >
                      {!settlement
                        ? '—'
                        : settlement.finalNetAmount >= 0
                          ? bi(`ফেরত ${formatTaka(settlement.finalNetAmount)}`, `Refund ${formatTaka(settlement.finalNetAmount)}`)
                          : bi(`বাকি ${formatTaka(Math.abs(settlement.finalNetAmount))}`, `Due ${formatTaka(Math.abs(settlement.finalNetAmount))}`)}
                    </div>
                  </div>
                </div>

                {settlement ? (
                  <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft p-5 space-y-3 tabular-nums">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-bold">
                        {bi('বিদায় নিষ্পত্তি স্লিপ', 'Exit Settlement Slip')}
                      </h3>
                      <button
                        type="button"
                        onClick={() => void handleCopySlip()}
                        className="min-h-[36px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372D] text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1.5 print:hidden cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>{bi('কপি', 'Copy')}</span>
                      </button>
                    </div>
                    <div className="space-y-1.5 text-sm border-t border-[#E3E9E4] dark:border-[#24372D] pt-3">
                      <div className="flex justify-between">
                        <span className="text-[#5B6B62] dark:text-[#9CB0A5]">
                          {bi(`মিল (${settlement.mealsUpToLeave})`, `Meals (${settlement.mealsUpToLeave})`)}
                        </span>
                        <span className="font-semibold">{formatTaka(settlement.mealCost)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#5B6B62] dark:text-[#9CB0A5]">
                          {bi('ফিক্সড খরচ', 'Fixed share')}
                        </span>
                        <span className="font-semibold">{formatTaka(settlement.fixedShare)}</span>
                      </div>
                      {settlement.finesTotal > 0 && (
                        <div className="flex justify-between">
                          <span className="text-[#5B6B62] dark:text-[#9CB0A5]">
                            {bi('জরিমানা', 'Fines')}
                          </span>
                          <span className="font-semibold text-[#DC2626]">
                            {formatTaka(settlement.finesTotal)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span className="text-[#5B6B62] dark:text-[#9CB0A5]">
                          {bi('জমা + নিজ পকেট', 'Deposits + own-pocket')}
                        </span>
                        <span className="font-semibold text-[#15803D]">
                          −{formatTaka(settlement.depositsTotal + settlement.ownBazarTotal + settlement.ownFixedPaidTotal)}
                        </span>
                      </div>
                      <div className="flex justify-between pt-2 border-t border-dashed border-[#CBD5CF] dark:border-[#2E4639]">
                        <span className="text-[#5B6B62] dark:text-[#9CB0A5]">
                          {bi('অগ্রিম ফেরত (হিসাবের বাইরে)', 'Advance refund (outside Hisab)')}
                        </span>
                        <span className="font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">
                          +{formatTaka(settlement.advanceRefundDue)}
                        </span>
                      </div>
                      <div className="flex justify-between items-baseline pt-2 border-t border-[#E3E9E4] dark:border-[#24372D] font-bold">
                        <span>
                          {settlement.finalNetAmount >= 0
                            ? bi('চূড়ান্ত ফেরত', 'Final refund')
                            : bi('বাকি আছে', 'Due balance')}
                        </span>
                        <span
                          className={`text-lg ${
                            settlement.finalNetAmount >= 0 ? 'text-[#0B5D3B] dark:text-[#6EE7B7]' : 'text-[#DC2626]'
                          }`}
                        >
                          {formatTaka(Math.abs(settlement.finalNetAmount))}
                        </span>
                      </div>
                    </div>
                  </section>
                ) : (
                  <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-5 text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi(
                      'এই সময়কালের জন্য কোনো পৃথক বিদায় নিষ্পত্তি স্লিপ সংরক্ষিত নেই।',
                      'No exit settlement slip was recorded for this period.'
                    )}
                  </div>
                )}

                {data.myAdvanceEntries.length > 0 && (
                  <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-5 space-y-2.5">
                    <h3 className="text-sm font-bold">
                      {bi('আমার অগ্রিম জামানত লেনদেন', 'My Advance Ledger')}
                    </h3>
                    <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372D] text-xs tabular-nums">
                      {data.myAdvanceEntries.map((entry) => (
                        <div key={entry.id} className="py-2 flex justify-between gap-2">
                          <div>
                            <div className="font-semibold">{entry.note || entry.type}</div>
                            <div className="text-[#5B6B62] dark:text-[#9CB0A5]">
                              {formatDisplayDate(entry.date, lang)}
                            </div>
                          </div>
                          <span
                            className={`font-bold ${
                              entry.signedDelta >= 0 ? 'text-[#15803D]' : 'text-[#DC2626]'
                            }`}
                          >
                            {entry.signedDelta >= 0 ? '+' : '−'}
                            {formatTaka(Math.abs(entry.signedDelta))}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}

            {/* Month-wise Own হিসাব Summary (no other members' private data!) */}
            {tab === 'months' && (
              <section className="space-y-3">
                {data.sharedMonths.length === 0 ? (
                  <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-6 text-sm text-[#5B6B62] dark:text-[#9CB0A5] text-center">
                    {bi('এই সময়কালে কোনো বন্ধ মাসের সারসংক্ষেপ নেই।', 'No closed month summaries in this period.')}
                  </div>
                ) : (
                  data.sharedMonths.map((month) => {
                    const snap = month.snapshot;
                    const myRow = snap?.members.find((row) => row.memberId === user?.uid);
                    return (
                      <div
                        key={month.monthKey}
                        className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-4 space-y-2 tabular-nums"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold">
                            {formatMonthYearLabel(month.monthKey, lang)}
                          </span>
                          <span className="rounded-full bg-[#EAF4EE] dark:bg-[#172B21] text-[#0B5D3B] dark:text-[#6EE7B7] px-2.5 py-0.5 text-[11px] font-bold">
                            {month.status === 'closed'
                              ? bi('বন্ধ মাস', 'Closed')
                              : bi('চলমান', 'Open')}
                          </span>
                        </div>
                        {snap && (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1">
                            <div>
                              <span className="block text-[#5B6B62] dark:text-[#9CB0A5]">
                                {bi('মিল রেট', 'Meal rate')}
                              </span>
                              <span className="font-bold">
                                {snap.mealRate !== null ? `৳${snap.mealRate.toFixed(2)}` : '—'}
                              </span>
                            </div>
                            {myRow ? (
                              <>
                                <div>
                                  <span className="block text-[#5B6B62] dark:text-[#9CB0A5]">
                                    {bi('আমার মিল', 'My meals')}
                                  </span>
                                  <span className="font-bold">{myRow.meals}</span>
                                </div>
                                <div>
                                  <span className="block text-[#5B6B62] dark:text-[#9CB0A5]">
                                    {bi('আমার খরচ', 'My cost')}
                                  </span>
                                  <span className="font-bold">
                                    {formatTaka(myRow.mealCost + myRow.fixedShare + (myRow.fineTotal ?? 0))}
                                  </span>
                                </div>
                                <div>
                                  <span className="block text-[#5B6B62] dark:text-[#9CB0A5]">
                                    {bi('আমার জমা', 'My deposit')}
                                  </span>
                                  <span className="font-bold text-[#15803D]">
                                    {formatTaka(myRow.deposits)}
                                  </span>
                                </div>
                              </>
                            ) : (
                              <div className="col-span-2 sm:col-span-3 text-[#5B6B62] dark:text-[#9CB0A5]">
                                {bi('এই মাসে আপনার আলাদা সারি সংরক্ষিত নেই।', 'No personal row recorded for this month.')}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </section>
            )}

            {/* Own Performance Report (Prompt 41 data, read-only, sharing rules unchanged) */}
            {tab === 'report' && (
              <div className="space-y-3">
                {perfReport ? (
                  <UserPerformanceReportCard
                    report={perfReport}
                    mode="owner"
                    defaultExpanded
                    disputes={perfDisputes}
                  />
                ) : (
                  <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-6 text-sm text-[#5B6B62] dark:text-[#9CB0A5] text-center">
                    {bi(
                      'এই সময়কালের জন্য পারফরম্যান্স রিপোর্টের যথেষ্ট তথ্য এখনো পাওয়া যায়নি।',
                      'Not enough recorded data yet to display a performance report.'
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Side-by-side Previous Mess vs Current Mess Comparison */}
            {tab === 'compare' && comparisonRows && activeMess && (
              <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <ArrowRightLeft className="w-4 h-4 text-[#0B5D3B]" />
                  <h3 className="text-sm sm:text-base font-bold">
                    {bi('পুরনো মেস বনাম বর্তমান মেস', 'Old Mess vs Current Mess')}
                  </h3>
                </div>
                <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                  {bi(
                    'শুধু আসল রেকর্ড দেখানো হয়েছে। যেসব তথ্য সংরক্ষিত নেই সেখানে "—" দেখানো হয়েছে।',
                    'Real records only. Metrics without recorded data show "—".'
                  )}
                </p>

                <div className="grid grid-cols-3 gap-2 text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5] border-b border-[#E3E9E4] dark:border-[#24372D] pb-2">
                  <span>{bi('বিষয়', 'Metric')}</span>
                  <span className="truncate">{data.messName}</span>
                  <span className="truncate text-[#0B5D3B] dark:text-[#6EE7B7]">
                    {activeMess.name}
                  </span>
                </div>

                <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372D] text-xs sm:text-sm tabular-nums">
                  {comparisonRows.map((row) => (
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
          </>
        )}
      </main>
    </div>
  );
};
