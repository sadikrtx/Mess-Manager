import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Copy,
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
import { formatTaka } from '../lib/bazarEngine';
import { formatDisplayDate, formatMonthYearLabel } from '../lib/dateUtils';
import { formatDueStatusBadgeText } from '../lib/exitFlowEngine';
import { formatExitSettlementWhatsAppText } from '../lib/exitSettlementEngine';
import { getMembershipRoleLabel } from '../lib/membershipPeriodEngine';
import { computeEntryTotalWeight } from '../lib/mealEngine';
import {
  fetchPastMessArchiveData,
  type PastMessArchiveData,
} from '../lib/personalHistoryService';

type ArchiveTab = 'summary' | 'meals' | 'bazar' | 'deposits' | 'months';

export const PastMessArchivePage: React.FC = () => {
  const { messId } = useParams<{ messId: string }>();
  const [searchParams] = useSearchParams();
  const periodId = searchParams.get('period');
  const navigate = useNavigate();

  const { user } = useAuth();
  const { membershipPeriods, messes } = useMess();
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();

  const [tab, setTab] = useState<ArchiveTab>('summary');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PastMessArchiveData | null>(null);

  const period =
    membershipPeriods.find((p) => p.id === periodId) ??
    membershipPeriods.find((p) => p.messId === messId && p.status === 'left') ??
    null;
  const messMeta = messes.find((m) => m.id === messId) ?? null;

  useEffect(() => {
    if (!user || !messId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchPastMessArchiveData({
      messId,
      uid: user.uid,
      fallbackJoinDate: period?.joinDate ?? messMeta?.myJoinDate,
      fallbackLeaveDate: period?.leaveDate ?? messMeta?.myLeaveDate ?? undefined,
    })
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) {
          console.error('Archive load error:', err);
          setError(
            bi(
              'আর্কাইভের তথ্য লোড করা যায়নি। আপনি এই মেসের সদস্য ছিলেন কি না যাচাই করুন।',
              'Could not load archive data. Please verify your past membership.'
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
  }, [user?.uid, messId, period?.id]);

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

  const totalOwnMeals = data
    ? Math.round(
        data.myMeals.reduce((sum, m) => sum + computeEntryTotalWeight(m), 0) * 100
      ) / 100
    : 0;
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
      {/* Header */}
      <header className="sticky top-[var(--env-bar-height)] z-40 h-16 bg-white dark:bg-[#131F19] border-b border-[#E3E9E4] dark:border-[#24372D] print:hidden">
        <div className="max-w-3xl mx-auto h-full px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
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
                {data?.messName || period?.messName || bi('আগের মেস', 'Past Mess')}
              </h1>
              <p className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                <Lock className="w-3 h-3" />
                <span>{bi('আর্কাইভ (শুধু দেখা যাবে)', 'Read-only archive')}</span>
              </p>
            </div>
          </div>
          {settlement && (
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[40px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372D] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#F7F8F5] dark:hover:bg-[#1C2D24] cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span className="hidden sm:inline">{bi('প্রিন্ট / PDF', 'Print / PDF')}</span>
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-5 space-y-4">
        {loading && (
          <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-10 flex flex-col items-center gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-[#0B5D3B]" />
            <span className="text-xs text-[#5B6B62]">
              {bi('আর্কাইভ লোড হচ্ছে...', 'Loading archive...')}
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
            {/* Period Metadata Card */}
            <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h2 className="text-lg sm:text-xl font-bold break-words">
                      {data.messName}
                    </h2>
                    {data.isMessClosed && (
                      <span className="rounded-full bg-[#F1F5F2] dark:bg-[#1F3128] text-[#5B6B62] dark:text-[#9CB0A5] px-2.5 py-0.5 text-[11px] font-bold">
                        {bi('মেস বন্ধ', 'Closed')}
                      </span>
                    )}
                  </div>
                  {data.area && (
                    <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1 mt-0.5">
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

              <div className="rounded-xl bg-[#EAF4EE]/60 dark:bg-[#172B21] px-3.5 py-2 text-xs text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  {bi(
                    'নিরাপত্তা নীতি: এখানে শুধু আপনার নিজের তথ্য এবং বিদায়ের তারিখ পর্যন্ত রেকর্ড দেখানো হচ্ছে। কোনো পরিবর্তন বা চ্যাট অনুমোদিত নয়।',
                    'Privacy: Only your own records up to your leave date are shown. Editing and mess chat are disabled.'
                  )}
                </span>
              </div>
            </section>

            {/* Sub-tabs (no Chat tab!) */}
            <div className="flex gap-1.5 overflow-x-auto pb-1 print:hidden">
              {(
                [
                  { id: 'summary', bn: 'সারসংক্ষেপ', en: 'Summary' },
                  { id: 'meals', bn: `মিল (${data.myMeals.length})`, en: `Meals (${data.myMeals.length})` },
                  { id: 'bazar', bn: `বাজার (${data.myBazar.length})`, en: `Bazar (${data.myBazar.length})` },
                  { id: 'deposits', bn: `জমা (${data.myDeposits.length})`, en: `Deposits (${data.myDeposits.length})` },
                  { id: 'months', bn: `মাসের হিসাব (${data.sharedMonths.length})`, en: `Months (${data.sharedMonths.length})` },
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

            {/* Summary Tab */}
            {tab === 'summary' && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2.5 tabular-nums">
                  <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-3.5">
                    <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                      {bi('আমার মোট মিল', 'My Meals')}
                    </div>
                    <div className="text-lg font-extrabold mt-0.5">{totalOwnMeals}</div>
                  </div>
                  <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-3.5">
                    <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                      {bi('আমার জমা', 'My Deposits')}
                    </div>
                    <div className="text-lg font-extrabold text-[#15803D] mt-0.5">
                      {formatTaka(totalOwnDeposits)}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-3.5">
                    <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                      {bi('নিজ পকেট বাজার', 'Own Bazar')}
                    </div>
                    <div className="text-lg font-extrabold text-[#F97316] mt-0.5">
                      {formatTaka(totalOwnBazar)}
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

            {/* Own Meals Tab */}
            {tab === 'meals' && (
              <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] overflow-hidden">
                {data.myMeals.length === 0 ? (
                  <p className="p-6 text-sm text-[#5B6B62] text-center">
                    {bi('এই সময়কালে কোনো সংরক্ষিত মিল এন্ট্রি নেই।', 'No saved meal entries in this period.')}
                  </p>
                ) : (
                  <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372D] text-sm tabular-nums">
                    {data.myMeals.map((m) => (
                      <div key={m.id} className="px-4 py-3 flex items-center justify-between gap-2">
                        <span className="font-semibold">{formatDisplayDate(m.date, lang)}</span>
                        <span className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                          {computeEntryTotalWeight(m)} {bi('মিল', 'meals')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Own Bazar Tab */}
            {tab === 'bazar' && (
              <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] overflow-hidden">
                {data.myBazar.length === 0 ? (
                  <p className="p-6 text-sm text-[#5B6B62] text-center">
                    {bi('এই সময়কালে আপনার কোনো বাজার এন্ট্রি নেই।', 'No bazar entries recorded under your name.')}
                  </p>
                ) : (
                  <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372D] text-sm tabular-nums">
                    {data.myBazar.map((b) => (
                      <div key={b.id} className="px-4 py-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{b.items || bi('বাজার', 'Bazar')}</div>
                          <div className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                            {formatDisplayDate(b.date, lang)} •{' '}
                            {b.source === 'own' ? bi('নিজের পকেট', 'Own pocket') : bi('মেসের টাকা', 'Mess fund')}
                          </div>
                        </div>
                        <span className="font-bold shrink-0">{formatTaka(b.amount)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Own Deposits Tab */}
            {tab === 'deposits' && (
              <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] overflow-hidden">
                {data.myDeposits.length === 0 ? (
                  <p className="p-6 text-sm text-[#5B6B62] text-center">
                    {bi('এই সময়কালে আপনার কোনো জমা এন্ট্রি নেই।', 'No deposit entries in this period.')}
                  </p>
                ) : (
                  <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372D] text-sm tabular-nums">
                    {data.myDeposits.map((dep) => (
                      <div key={dep.id} className="px-4 py-3 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold">{formatDisplayDate(dep.date, lang)}</div>
                          <div className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">{dep.method}</div>
                        </div>
                        <span className="font-bold text-[#15803D]">{formatTaka(dep.amount)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Shared Closed Month Summaries Tab (NO other members' private amounts!) */}
            {tab === 'months' && (
              <section className="space-y-3">
                {data.sharedMonths.length === 0 ? (
                  <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-6 text-sm text-[#5B6B62] text-center">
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
                            <div>
                              <span className="block text-[#5B6B62] dark:text-[#9CB0A5]">
                                {bi('মোট মিল (মেস)', 'Mess meals')}
                              </span>
                              <span className="font-bold">{snap.totalMeals}</span>
                            </div>
                            {myRow && (
                              <>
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
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
};
