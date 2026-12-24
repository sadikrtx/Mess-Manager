import React, { useState } from 'react';
import {
  AlertCircle,
  Award,
  BadgeCheck,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Flag,
  HelpCircle,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  ShoppingBasket,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { formatTaka } from '../lib/bazarEngine';
import { formatDisplayDate } from '../lib/dateUtils';
import {
  DISPUTE_FIELD_LABELS,
  DISPUTE_STATUS_LABELS,
  getDepositPatternLabel,
  getPerformanceBadgeLabel,
  getTrustFormulaLines,
  PERFORMANCE_BADGE_META,
  type PerformanceBadgeKey,
  type PerformanceDisputeField,
  type PerformanceDisputeRecord,
  type UserPerformanceMetrics,
} from '../lib/performanceReportEngine';
import { submitPerformanceDispute } from '../lib/performanceReportService';
import { PerformanceScoreRing } from './PerformanceScoreRing';

export const PerformanceBadgeChip: React.FC<{
  badgeKey: PerformanceBadgeKey;
  managerReferenceCount?: number;
  compact?: boolean;
}> = ({ badgeKey, managerReferenceCount = 0, compact = false }) => {
  const { lang, bi } = usePreferences();
  const meta = PERFORMANCE_BADGE_META[badgeKey] ?? PERFORMANCE_BADGE_META.new_user;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border font-bold whitespace-nowrap ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      } ${meta.className}`}
    >
      <BadgeCheck className={compact ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
      <span>{getPerformanceBadgeLabel(badgeKey, lang)}</span>
      {managerReferenceCount > 0 && (
        <span className="tabular-nums opacity-85">
          · {bi(`${managerReferenceCount} রেফ`, `${managerReferenceCount} ref`)}
        </span>
      )}
    </span>
  );
};

interface CompareBarProps {
  label: string;
  prevVal: number | null;
  currVal: number | null;
  unit?: string;
}

const CompareBar: React.FC<CompareBarProps> = ({ label, prevVal, currVal, unit = '' }) => {
  const { bi } = usePreferences();
  const maxVal = Math.max(prevVal ?? 0, currVal ?? 0, 1);
  const prevPct = prevVal !== null ? Math.max(6, Math.round((prevVal / maxVal) * 100)) : 0;
  const currPct = currVal !== null ? Math.max(6, Math.round((currVal / maxVal) * 100)) : 0;

  return (
    <div className="space-y-1.5 text-xs tabular-nums">
      <div className="font-bold text-[#14201A] dark:text-[#F0F5F2]">{label}</div>
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <span className="w-12 text-[10px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
            {bi('আগের', 'Prev')}
          </span>
          <div className="flex-1 h-2.5 rounded-full bg-[#E3E9E4] dark:bg-[#24372D] overflow-hidden">
            {prevVal !== null && (
              <div
                className="h-full rounded-full bg-[#94A39B] dark:bg-[#5E7469]"
                style={{ width: `${prevPct}%` }}
              />
            )}
          </div>
          <span className="w-14 text-right font-bold text-[#5B6B62] dark:text-[#9CB0A5]">
            {prevVal !== null ? `${prevVal}${unit}` : '—'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-12 text-[10px] font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">
            {bi('বর্তমান', 'Curr')}
          </span>
          <div className="flex-1 h-2.5 rounded-full bg-[#E3E9E4] dark:bg-[#24372D] overflow-hidden">
            {currVal !== null && (
              <div
                className="h-full rounded-full bg-[#0B5D3B] dark:bg-[#34D399]"
                style={{ width: `${currPct}%` }}
              />
            )}
          </div>
          <span className="w-14 text-right font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
            {currVal !== null ? `${currVal}${unit}` : '—'}
          </span>
        </div>
      </div>
    </div>
  );
};

interface UserPerformanceReportCardProps {
  report: UserPerformanceMetrics;
  mode: 'owner' | 'manager_application';
  defaultExpanded?: boolean;
  onRefresh?: () => Promise<void>;
  refreshing?: boolean;
  disputes?: ReadonlyArray<PerformanceDisputeRecord>;
  onDisputeSubmitted?: () => void;
  expiresNote?: string;
  totalDeposits?: number;
  totalOwnBazar?: number;
  totalMeals?: number;
}

export const UserPerformanceReportCard: React.FC<UserPerformanceReportCardProps> = ({
  report,
  mode,
  defaultExpanded = false,
  onRefresh,
  refreshing = false,
  disputes = [],
  onDisputeSubmitted,
  expiresNote,
  totalDeposits,
  totalOwnBazar,
  totalMeals,
}) => {
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [showFormula, setShowFormula] = useState(false);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [fieldKey, setFieldKey] = useState<PerformanceDisputeField>('deposit_behaviour');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [disputeError, setDisputeError] = useState<string | null>(null);

  const badgeMeta = PERFORMANCE_BADGE_META[report.badgeKey] ?? PERFORMANCE_BADGE_META.new_user;
  const extra = report.extra;
  const initial = (report.userName || 'U').trim().slice(0, 1).toUpperCase();
  const formulaLines = getTrustFormulaLines(lang);

  const handleSubmitDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (note.trim().length < 5) {
      setDisputeError(
        bi('অন্তত ৫ অক্ষরের ব্যাখ্যা লিখুন।', 'Please write at least 5 characters.')
      );
      return;
    }
    setSubmitting(true);
    setDisputeError(null);
    try {
      await submitPerformanceDispute({
        userId: report.userId,
        userName: report.userName,
        fieldKey,
        note,
      });
      setNote('');
      setDisputeOpen(false);
      showToast(
        bi(
          'আপত্তি অ্যাডমিনের কাছে পাঠানো হয়েছে। উৎস রেকর্ড ঠিক হলে রিপোর্ট স্বয়ংক্রিয়ভাবে হালনাগাদ হবে।',
          'Dispute sent to admin. Report updates automatically only after the source record is corrected.'
        )
      );
      onDisputeSubmitted?.();
    } catch (err) {
      console.error('Submit dispute failed:', err);
      setDisputeError(
        err instanceof Error
          ? err.message
          : bi('আপত্তি পাঠানো যায়নি। আবার চেষ্টা করুন।', 'Could not submit dispute.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft overflow-hidden">
      {/* Top Hero Header */}
      <div className="p-4 sm:p-5 bg-gradient-to-br from-[#0B5D3B] via-[#094D31] to-[#063D27] text-white space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center text-lg font-extrabold shrink-0">
              {initial}
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-sm sm:text-base font-extrabold truncate">
                  {report.userName}
                </span>
                {extra?.verified && (
                  <span className="inline-flex items-center gap-0.5 rounded-md bg-white/20 px-1.5 py-0.5 text-[10px] font-bold">
                    <BadgeCheck className="w-3 h-3 text-[#FDBA74]" />
                    {bi('যাচাইকৃত', 'Verified')}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-white/80 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {mode === 'owner'
                    ? bi('আমার পারফরম্যান্স রিপোর্ট', 'My Performance Report')
                    : bi('আবেদনকারীর পারফরম্যান্স রিপোর্ট', 'Applicant Performance Report')}
                </span>
                <span>·</span>
                <span className="tabular-nums font-bold">
                  {report.monthsStayed} {bi('মাস', 'mo')}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {mode === 'owner' && onRefresh && (
              <button
                type="button"
                disabled={refreshing}
                onClick={() => void onRefresh()}
                aria-label={bi('রিফ্রেশ', 'Refresh')}
                className="min-h-[36px] px-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-60 cursor-pointer"
              >
                {refreshing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">{bi('রিফ্রেশ', 'Refresh')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="min-h-[36px] px-2.5 rounded-xl bg-white text-[#0B5D3B] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <span>{expanded ? bi('সংক্ষিপ্ত', 'Less') : bi('বিস্তারিত', 'Details')}</span>
              {expanded ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PerformanceBadgeChip
            badgeKey={report.badgeKey}
            managerReferenceCount={report.managerReferenceCount}
          />
          {extra && extra.bestMemberBadgesCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-md bg-[#F97316] text-white px-2 py-0.5 text-[11px] font-bold tabular-nums">
              <Award className="w-3 h-3" />
              {bi(
                `সেরা সদস্য ×${extra.bestMemberBadgesCount}`,
                `Best Member ×${extra.bestMemberBadgesCount}`
              )}
            </span>
          )}
        </div>

        <p className="text-[11px] text-white/80 flex items-center gap-1.5">
          <Lock className="w-3 h-3 shrink-0" />
          <span>
            {bi(
              'আসল রেকর্ড থেকে স্বয়ংক্রিয়ভাবে তৈরি — কেউ এডিট করতে পারবেন না।',
              'Auto-generated from real records — cannot be manually edited.'
            )}
          </span>
        </p>

        {expiresNote && (
          <p className="rounded-xl bg-[#FFF7ED] text-[#C2410C] px-3 py-1.5 text-[11px] font-bold">
            {expiresNote}
          </p>
        )}
      </div>

      {/* Honest New-User State */}
      {report.isNewUser ? (
        <div className="p-5 sm:p-6 text-center space-y-2">
          <p className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
            {bi('নতুন ব্যবহারকারী — আগের রেকর্ড নেই', 'New user — no prior record yet')}
          </p>
          <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] max-w-md mx-auto">
            {bi(
              'মেসে থাকার পর জমা, বাজার, মিল, ডিউটি ও নিষ্পত্তির বাস্তব তথ্য থেকে এই রিপোর্ট স্বয়ংক্রিয়ভাবে তৈরি হবে।',
              'Once living in a mess, factual deposits, bazar, meals, duties, and settlements will appear here automatically.'
            )}
          </p>
        </div>
      ) : (
        <div className="p-4 sm:p-5 space-y-4">
          {/* Payment Behaviour Ring Card */}
          <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-4 flex items-center gap-4">
            <PerformanceScoreRing
              value={report.depositOnTimePct}
              size={86}
              strokeWidth={8}
              label={bi('সময়মতো', 'On time')}
              sublabel={
                report.totalDepositMonthsTracked > 0
                  ? `${report.onTimeDepositMonths}/${report.totalDepositMonthsTracked} ${bi('মাস', 'mo')}`
                  : undefined
              }
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2] flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                <span>{bi('টাকা দেওয়ার আচরণ', 'Payment Behaviour')}</span>
              </div>
              <p className="text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">
                {getDepositPatternLabel(extra?.depositPattern, lang)}
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums">
                {extra?.avgDepositDay != null && (
                  <span>
                    {bi(`গড় জমার তারিখ: ${extra.avgDepositDay}`, `Avg deposit day: ${extra.avgDepositDay}`)}
                  </span>
                )}
                {extra?.depositBefore10Pct != null && (
                  <span>
                    {bi(
                      `১০ তারিখের আগে: ${extra.depositBefore10Pct}%`,
                      `Before 10th: ${extra.depositBefore10Pct}%`
                    )}
                  </span>
                )}
              </div>
              <div className="text-[11px] font-semibold text-[#14201A] dark:text-[#E5ECE8] tabular-nums">
                {report.completedExitsCount > 0
                  ? bi(
                      `প্রস্থান নিষ্পত্তি: ${report.settledExitsCount}/${report.completedExitsCount}`,
                      `Exits settled: ${report.settledExitsCount}/${report.completedExitsCount}`
                    )
                  : bi('কোনো প্রস্থান বকেয়া নেই', 'No exit dues')}
                {extra && extra.advanceRefundsCompleted > 0 && (
                  <span className="text-[#0B5D3B] dark:text-[#6EE7B7]">
                    {' '}
                    · {bi(`অগ্রিম ফেরত: ${extra.advanceRefundsCompleted}`, `Refunds: ${extra.advanceRefundsCompleted}`)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 2-Column Stat Tiles (mobile-first, balanced interiors) */}
          <div className="grid grid-cols-2 gap-2.5 tabular-nums items-stretch">
            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 flex flex-col justify-between gap-1.5 min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5]">
                <Wallet className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                <span className="truncate">{bi('মোট জমা', 'Total deposits')}</span>
              </div>
              <div className="text-xl font-extrabold leading-none text-[#0B5D3B] dark:text-[#6EE7B7] whitespace-nowrap">
                {typeof totalDeposits === 'number' && totalDeposits > 0
                  ? formatTaka(totalDeposits)
                  : report.depositOnTimePct !== null
                    ? `${report.depositOnTimePct}%`
                    : typeof totalDeposits === 'number'
                      ? formatTaka(totalDeposits)
                      : '—'}
              </div>
              <div className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] leading-snug">
                {typeof totalDeposits === 'number' && totalDeposits > 0
                  ? report.depositOnTimePct !== null
                    ? bi(
                        `সময়মতো ${report.depositOnTimePct}%${totalOwnBazar && totalOwnBazar > 0 ? ` · নিজস্ব ${formatTaka(totalOwnBazar)}` : ''}`,
                        `On time ${report.depositOnTimePct}%${totalOwnBazar && totalOwnBazar > 0 ? ` · Own ${formatTaka(totalOwnBazar)}` : ''}`
                      )
                    : totalOwnBazar && totalOwnBazar > 0
                      ? bi(`নিজস্ব বাজার ${formatTaka(totalOwnBazar)}`, `Own bazar ${formatTaka(totalOwnBazar)}`)
                      : bi('কোনো বকেয়া নেই', 'Zero exit due')
                  : report.outstandingDueTotal > 0
                    ? bi(`বকেয়া: ${formatTaka(report.outstandingDueTotal)}`, `Due: ${formatTaka(report.outstandingDueTotal)}`)
                    : bi('কোনো বকেয়া নেই', 'Zero exit due')}
              </div>
            </div>

            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 flex flex-col justify-between gap-1.5 min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5]">
                <ShoppingBasket className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                <span className="truncate">{bi('বাজার', 'Bazar')}</span>
              </div>
              <div className="text-xl font-extrabold leading-none text-[#14201A] dark:text-[#F0F5F2] whitespace-nowrap">
                {report.bazarEntriesCount}
              </div>
              <div className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] leading-snug">
                {extra?.bazarAccuracyPct != null
                  ? bi(
                      `সঠিকতা ${extra.bazarAccuracyPct}% · মিস ${extra.bazarMissedCount}`,
                      `Accuracy ${extra.bazarAccuracyPct}% · Missed ${extra.bazarMissedCount}`
                    )
                  : bi(`মিস ${extra?.bazarMissedCount ?? 0}`, `Missed ${extra?.bazarMissedCount ?? 0}`)}
              </div>
            </div>

            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 flex flex-col justify-between gap-1.5 min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5]">
                <Utensils className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                <span className="truncate">{bi('মোট মিল', 'Total meals')}</span>
              </div>
              <div className="text-xl font-extrabold leading-none text-[#14201A] dark:text-[#F0F5F2] whitespace-nowrap">
                {typeof totalMeals === 'number' && totalMeals > 0 ? (
                  <>{Math.round(totalMeals * 10) / 10}</>
                ) : extra?.avgMealsPerMonth != null ? (
                  <>
                    {extra.avgMealsPerMonth}
                    <span className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] ml-1">
                      /{bi('মাস', 'mo')}
                    </span>
                  </>
                ) : typeof totalMeals === 'number' ? (
                  <>{totalMeals}</>
                ) : (
                  '—'
                )}
              </div>
              <div className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] leading-snug">
                {typeof totalMeals === 'number' && totalMeals > 0 && extra?.avgMealsPerMonth != null
                  ? bi(
                      `গড় ${extra.avgMealsPerMonth}/মাস · গেস্ট ${extra.guestMealsHosted}`,
                      `Avg ${extra.avgMealsPerMonth}/mo · Guest ${extra.guestMealsHosted}`
                    )
                  : bi(
                      `গেস্ট ${extra?.guestMealsHosted ?? 0} · ছুটি ${extra?.leavesCount ?? 0}`,
                      `Guest ${extra?.guestMealsHosted ?? 0} · Leave ${extra?.leavesCount ?? 0}`
                    )}
              </div>
            </div>

            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 flex flex-col justify-between gap-1.5 min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5]">
                <CalendarClock className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                <span className="truncate">{bi('ডিউটি', 'Duty')}</span>
              </div>
              <div className="text-xl font-extrabold leading-none text-[#14201A] dark:text-[#F0F5F2] whitespace-nowrap">
                {report.dutyReliabilityPct !== null ? `${report.dutyReliabilityPct}%` : '—'}
              </div>
              <div className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] leading-snug">
                {bi(
                  `সম্পন্ন ${report.dutyCompletedCount}/${report.dutyAssignedCount}`,
                  `Done ${report.dutyCompletedCount}/${report.dutyAssignedCount}`
                )}
              </div>
            </div>
          </div>

          <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
            {lang === 'en' ? badgeMeta.descEn : badgeMeta.descBn}
          </p>

          {/* Expanded Details */}
          {expanded && (
            <div className="space-y-4 pt-3 border-t border-[#E3E9E4] dark:border-[#24372D]">
              {/* Extra Factual Counters */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs tabular-nums">
                <div className="rounded-xl border border-[#E3E9E4] dark:border-[#24372D] p-3 flex items-center justify-between gap-2">
                  <span className="text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('মিল অফ (পরিকল্পিত / হঠাৎ)', 'Meal-off (planned / sudden)')}
                  </span>
                  <span className="font-bold text-[#14201A] dark:text-[#F0F5F2]">
                    {extra?.mealOffPlannedCount ?? 0} / {extra?.mealOffSuddenCount ?? 0}
                  </span>
                </div>
                <div className="rounded-xl border border-[#E3E9E4] dark:border-[#24372D] p-3 flex items-center justify-between gap-2">
                  <span className="text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('জরিমানা রেকর্ড (মাস)', 'Fines recorded (months)')}
                  </span>
                  <span className="font-bold text-[#14201A] dark:text-[#F0F5F2]">
                    {report.finesCount}
                  </span>
                </div>
                <div className="rounded-xl border border-[#E3E9E4] dark:border-[#24372D] p-3 flex items-center justify-between gap-2">
                  <span className="text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('অভিযোগ (মোট / সমাধান)', 'Complaints (total / solved)')}
                  </span>
                  <span className="font-bold text-[#14201A] dark:text-[#F0F5F2]">
                    {report.complaintsRaisedCount} / {report.complaintsResolvedCount}
                  </span>
                </div>
                <div className="rounded-xl border border-[#E3E9E4] dark:border-[#24372D] p-3 flex items-center justify-between gap-2">
                  <span className="text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('পূর্ববর্তী ম্যানেজার নিশ্চিতকরণ', 'Previous manager references')}
                  </span>
                  <span className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                    {report.managerReferenceCount}
                  </span>
                </div>
              </div>

              {/* Comparison Bars: আগের vs বর্তমান */}
              {extra?.prevVsCurrent && (
                <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-4 space-y-3">
                  <h4 className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                    {bi('তুলনা (আগের বনাম বর্তমান)', 'Comparison (Previous vs Current)')}
                  </h4>
                  <CompareBar
                    label={bi('সময়মতো জমা', 'On-time deposits')}
                    prevVal={extra.prevVsCurrent.prevDepositPct}
                    currVal={extra.prevVsCurrent.currDepositPct}
                    unit="%"
                  />
                  <CompareBar
                    label={bi('গড় মিল/মাস', 'Avg meals/month')}
                    prevVal={extra.prevVsCurrent.prevMealsAvg}
                    currVal={extra.prevVsCurrent.currMealsAvg}
                  />
                  <CompareBar
                    label={bi('গড় মিল রেট', 'Avg meal rate')}
                    prevVal={extra.prevVsCurrent.prevMealRate}
                    currVal={extra.prevVsCurrent.currMealRate}
                    unit="৳"
                  />
                </div>
              )}

              {/* Timeline of Previous Messes */}
              {extra && extra.prevMesses.length > 0 && (
                <div className="space-y-2.5">
                  <h4 className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                    {bi('পূর্ববর্তী মেস টাইমলাইন', 'Previous Mess Timeline')}
                  </h4>
                  <div className="space-y-2 pl-3 border-l-2 border-[#0B5D3B]/30 dark:border-[#34D399]/30">
                    {extra.prevMesses.map((pm, idx) => (
                      <div
                        key={`${pm.messName}-${pm.joinDate}-${idx}`}
                        className="relative rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3 space-y-1"
                      >
                        <span
                          className={`absolute -left-[19px] top-4 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-[#131F19] ${
                            pm.status === 'active' ? 'bg-[#0B5D3B]' : 'bg-[#F97316]'
                          }`}
                        />
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2] truncate">
                              {pm.messName}
                            </p>
                            {pm.area && (
                              <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
                                {pm.area}
                              </p>
                            )}
                          </div>
                          <span className="rounded-md bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] px-1.5 py-0.5 text-[10px] font-bold text-[#14201A] dark:text-[#E5ECE8] shrink-0">
                            {pm.role === 'manager'
                              ? bi('ম্যানেজার', 'Manager')
                              : pm.role === 'co-manager'
                                ? bi('সহ-ম্যানেজার', 'Co-manager')
                                : pm.role === 'helper'
                                  ? bi('সহকারী', 'Helper')
                                  : bi('সদস্য', 'Member')}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums">
                          <span>
                            {pm.joinDate ? formatDisplayDate(pm.joinDate, lang) : '—'} –{' '}
                            {pm.leaveDate
                              ? formatDisplayDate(pm.leaveDate, lang)
                              : bi('চলমান', 'Active')}
                          </span>
                          <span>· {pm.monthsStayed} {bi('মাস', 'mo')}</span>
                          {pm.status === 'left' && (
                            <span
                              className={`font-bold ${
                                pm.settlementStatus === 'settled'
                                  ? 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                                  : pm.settlementStatus === 'due'
                                    ? 'text-[#DC2626]'
                                    : 'text-[#5B6B62]'
                              }`}
                            >
                              ·{' '}
                              {pm.settlementStatus === 'settled'
                                ? bi('নিষ্পত্তি সম্পন্ন', 'Settled exit')
                                : pm.settlementStatus === 'due'
                                  ? bi('বকেয়া ছিল', 'Due at exit')
                                  : bi('প্রস্থান করেছেন', 'Left')}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Distinct-Colour Manager-Role Section */}
              {report.hasManagerRecord && (
                <div className="rounded-2xl bg-[#EEF2FF] dark:bg-[#1C2140] border border-[#C7D2FE] dark:border-[#3730A3]/60 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#3730A3] dark:text-[#A5B4FC]">
                      <Building2 className="w-4 h-4" />
                      <span>{bi('ম্যানেজার দায়িত্বের রেকর্ড', 'Manager Role Track Record')}</span>
                    </div>
                    {extra?.mgrStats.handoverClean !== null && extra?.mgrStats.handoverClean !== undefined && (
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                          extra.mgrStats.handoverClean
                            ? 'bg-white/80 text-[#0B5D3B] dark:bg-[#143023] dark:text-[#6EE7B7]'
                            : 'bg-[#FFF7ED] text-[#C2410C]'
                        }`}
                      >
                        {extra.mgrStats.handoverClean
                          ? bi('পরিষ্কার হ্যান্ডওভার', 'Clean handover')
                          : bi('হ্যান্ডওভার পর্যালোচনা', 'Handover pending')}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                    <div className="rounded-xl bg-white/75 dark:bg-[#131830] p-2.5">
                      <div className="text-[10px] text-[#4338CA]/80 dark:text-[#A5B4FC]/80">
                        {bi('পরিচালনার সময়', 'Months managed')}
                      </div>
                      <div className="font-extrabold text-[#1E1B4B] dark:text-white">
                        {report.monthsManaged} {bi('মাস', 'mo')}
                      </div>
                    </div>
                    <div className="rounded-xl bg-white/75 dark:bg-[#131830] p-2.5">
                      <div className="text-[10px] text-[#4338CA]/80 dark:text-[#A5B4FC]/80">
                        {bi('সদস্য পরিচালনা', 'Members handled')}
                      </div>
                      <div className="font-extrabold text-[#1E1B4B] dark:text-white">
                        {report.membersHandledCount}
                      </div>
                    </div>
                    <div className="rounded-xl bg-white/75 dark:bg-[#131830] p-2.5">
                      <div className="text-[10px] text-[#4338CA]/80 dark:text-[#A5B4FC]/80">
                        {bi('হিসাব বন্ধ %', 'Hisab closed')}
                      </div>
                      <div className="font-extrabold text-[#1E1B4B] dark:text-white">
                        {extra?.mgrStats.closedPct != null
                          ? `${extra.mgrStats.closedPct}% (${report.monthsClosedOnTime}/${report.monthsTrackedAsManager})`
                          : `${report.monthsClosedOnTime}/${report.monthsTrackedAsManager}`}
                      </div>
                    </div>
                    <div className="rounded-xl bg-white/75 dark:bg-[#131830] p-2.5">
                      <div className="text-[10px] text-[#4338CA]/80 dark:text-[#A5B4FC]/80">
                        {bi('অভিযোগ সমাধান / রিফান্ড', 'Solved / Clean exits')}
                      </div>
                      <div className="font-extrabold text-[#1E1B4B] dark:text-white">
                        {extra?.mgrStats.complaintsResolved ?? 0} / {extra?.mgrStats.settlementsClean ?? 0}
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] font-semibold text-[#3730A3] dark:text-[#C7D2FE]">
                    {bi('খাবার গড় মতামত:', 'Meal feedback avg:')}{' '}
                    {report.managerFeedbackSummary.avgRating !== null
                      ? `${report.managerFeedbackSummary.avgRating}/5 (${report.managerFeedbackSummary.ratingCount})`
                      : '—'}
                  </div>
                </div>
              )}

              {/* Transparent Formula Toggle */}
              <div className="rounded-xl border border-[#E3E9E4] dark:border-[#24372D] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowFormula((v) => !v)}
                  className="w-full min-h-[42px] px-3.5 py-2 flex items-center justify-between text-xs font-bold text-[#14201A] dark:text-[#F0F5F2] bg-[#F7F8F5] dark:bg-[#0E1813] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <HelpCircle className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    <span>{bi('ট্রাস্ট ব্যাজ কীভাবে হিসাব হয়?', 'How is the trust badge calculated?')}</span>
                  </span>
                  {showFormula ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
                {showFormula && (
                  <ul className="p-3.5 space-y-1.5 text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] list-disc list-inside bg-white dark:bg-[#131F19]">
                    {formulaLines.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Owner Dispute Action & Status List */}
              {mode === 'owner' && (
                <div className="space-y-2.5 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
                      {bi(
                        'কোনো তথ্য ভুল মনে হলে অ্যাডমিনকে আপত্তি জানান। উৎস রেকর্ড ঠিক না হওয়া পর্যন্ত রিপোর্ট অপরিবর্তিত থাকবে।',
                        'If any entry looks incorrect, send a dispute note to admin. The report stays unchanged until source records are fixed.'
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDisputeOpen(true)}
                      className="min-h-[38px] px-3 rounded-xl border border-[#F97316]/40 bg-[#FFF7ED] text-[#C2410C] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#FFEDD5] cursor-pointer shrink-0"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>{bi('আপত্তি জানান', 'Report wrong entry')}</span>
                    </button>
                  </div>

                  {disputes.length > 0 && (
                    <div className="space-y-1.5">
                      {disputes.slice(0, 3).map((d) => {
                        const st = DISPUTE_STATUS_LABELS[d.status] ?? DISPUTE_STATUS_LABELS.open;
                        const fl = DISPUTE_FIELD_LABELS[d.fieldKey] ?? DISPUTE_FIELD_LABELS.other;
                        return (
                          <div
                            key={d.id}
                            className="rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-2.5 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-[#14201A] dark:text-[#F0F5F2]">
                                {lang === 'en' ? fl.en : fl.bn}
                              </span>
                              <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${st.className}`}>
                                {lang === 'en' ? st.en : st.bn}
                              </span>
                            </div>
                            <p className="text-[#5B6B62] dark:text-[#9CB0A5]">{d.note}</p>
                            {d.adminNote && (
                              <p className="text-[#0B5D3B] dark:text-[#6EE7B7] font-medium flex items-start gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>{d.adminNote}</span>
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Owner Dispute Modal */}
      {disputeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/50 p-0 sm:p-4"
          onClick={() => setDisputeOpen(false)}
        >
          <form
            onSubmit={handleSubmitDispute}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#F0F5F2]">
                {bi('রিপোর্টের তথ্য নিয়ে আপত্তি', 'Dispute a Report Entry')}
              </h3>
              <button
                type="button"
                onClick={() => setDisputeOpen(false)}
                className="w-9 h-9 rounded-xl bg-[#F7F8F5] dark:bg-[#1C2D24] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {disputeError && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-xs text-[#DC2626] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{disputeError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-[#5B6B62] dark:text-[#9CB0A5]">
                {bi('কোন অংশে ভুল?', 'Which section?')}
              </label>
              <select
                value={fieldKey}
                onChange={(e) => setFieldKey(e.target.value as PerformanceDisputeField)}
                className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#24372D] bg-[#F7F8F5] dark:bg-[#0D1612] px-3 text-sm"
              >
                {(Object.keys(DISPUTE_FIELD_LABELS) as PerformanceDisputeField[]).map((k) => (
                  <option key={k} value={k}>
                    {lang === 'en' ? DISPUTE_FIELD_LABELS[k].en : DISPUTE_FIELD_LABELS[k].bn}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-[#5B6B62] dark:text-[#9CB0A5]">
                {bi('ব্যাখ্যা লিখুন (অ্যাডমিন যাচাই করবেন)', 'Note for admin review')}
              </label>
              <textarea
                rows={4}
                maxLength={600}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={bi(
                  'কোন মেস/মাসের কোন রেকর্ডটি ভুল তা সংক্ষেপে লিখুন...',
                  'Describe which mess/month record appears inaccurate...'
                )}
                className="w-full rounded-xl border border-[#E3E9E4] dark:border-[#24372D] bg-[#F7F8F5] dark:bg-[#0D1612] px-3 py-2.5 text-sm"
              />
            </div>

            <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
              {bi(
                'দ্রষ্টব্য: আপত্তি পাঠালেও সরাসরি রিপোর্ট পরিবর্তন হবে না; কেবল মূল হিসাবের রেকর্ড অডিটসহ সংশোধন হলে রিপোর্ট আপডেট হবে।',
                'Note: Submitting a dispute does not alter your report directly. Only audited source record fixes update it.'
              )}
            </p>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDisputeOpen(false)}
                className="min-h-[42px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372D] text-xs font-bold text-[#5B6B62] cursor-pointer"
              >
                {bi('বাতিল', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{bi('আপত্তি পাঠান', 'Submit dispute')}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
};
