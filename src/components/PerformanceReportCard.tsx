import React, { useState } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Flag,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { formatTaka } from '../lib/bazarEngine';
import {
  DISPUTE_FIELD_LABELS,
  DISPUTE_STATUS_LABELS,
  getPerformanceBadgeLabel,
  PERFORMANCE_BADGE_META,
  type PerformanceBadgeKey,
  type PerformanceDisputeField,
  type PerformanceDisputeRecord,
  type UserPerformanceMetrics,
} from '../lib/performanceReportEngine';
import { submitPerformanceDispute } from '../lib/performanceReportService';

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

interface UserPerformanceReportCardProps {
  report: UserPerformanceMetrics;
  mode: 'owner' | 'manager_application';
  /** Expandable by default for owner, collapsible summary for manager */
  defaultExpanded?: boolean;
  onRefresh?: () => Promise<void>;
  refreshing?: boolean;
  disputes?: ReadonlyArray<PerformanceDisputeRecord>;
  onDisputeSubmitted?: () => void;
  expiresNote?: string;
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
}) => {
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [fieldKey, setFieldKey] = useState<PerformanceDisputeField>('deposit_behaviour');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [disputeError, setDisputeError] = useState<string | null>(null);

  const badgeMeta = PERFORMANCE_BADGE_META[report.badgeKey] ?? PERFORMANCE_BADGE_META.new_user;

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
      {/* Top Header */}
      <div className="p-4 sm:p-5 bg-[#F7F8F5] dark:bg-[#0E1813] border-b border-[#E3E9E4] dark:border-[#24372D] flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm sm:text-base font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
              <ShieldCheck className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
              <span>
                {mode === 'owner'
                  ? bi('আমার পারফরম্যান্স রিপোর্ট', 'My Performance Report')
                  : bi('আবেদনকারীর সংক্ষিপ্ত রিপোর্ট', 'Applicant Factual Report')}
              </span>
            </span>
            <PerformanceBadgeChip
              badgeKey={report.badgeKey}
              managerReferenceCount={report.managerReferenceCount}
            />
          </div>
          <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1.5">
            <Lock className="w-3 h-3 shrink-0" />
            <span>
              {bi(
                'আসল রেকর্ড থেকে স্বয়ংক্রিয়ভাবে তৈরি — কেউ ম্যানুয়ালি পরিবর্তন করতে পারবেন না।',
                'Auto-generated from real records — cannot be manually edited by anyone.'
              )}
            </span>
          </p>
          {expiresNote && (
            <p className="text-[11px] font-semibold text-[#C2410C] dark:text-[#FDBA74]">
              {expiresNote}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {mode === 'owner' && onRefresh && (
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void onRefresh()}
              className="min-h-[38px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372D] bg-white dark:bg-[#131F19] text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1.5 hover:bg-[#EAF4EE] disabled:opacity-60 cursor-pointer"
            >
              {refreshing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{bi('রিফ্রেশ', 'Refresh')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="min-h-[38px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372D] bg-white dark:bg-[#131F19] text-xs font-bold text-[#14201A] dark:text-[#F0F5F2] inline-flex items-center gap-1 cursor-pointer"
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

      {/* Honest New-User State */}
      {report.isNewUser ? (
        <div className="p-5 sm:p-6 text-center space-y-2">
          <p className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
            {bi('নতুন ব্যবহারকারী — আগের রেকর্ড নেই', 'New user — no prior record yet')}
          </p>
          <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] max-w-md mx-auto">
            {bi(
              'মেসে থাকার পর জমা, বাজার, ডিউটি ও নিষ্পত্তির বাস্তব তথ্য থেকে এই রিপোর্ট স্বয়ংক্রিয়ভাবে তৈরি হবে।',
              'Once you live in a mess, your factual deposits, bazar, duties, and settlements will appear here automatically.'
            )}
          </p>
        </div>
      ) : (
        <div className="p-4 sm:p-5 space-y-4">
          {/* Summary Grid (always visible) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
            <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3">
              <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                {bi('অবস্থানের সময়', 'Time stayed')}
              </div>
              <div className="text-lg font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                {report.monthsStayed} {bi('মাস', 'mo')}
              </div>
              <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                {bi(`${report.totalMesses}টি মেস`, `${report.totalMesses} mess`)}
              </div>
            </div>

            <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3">
              <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                {bi('সময়মতো জমা', 'On-time deposits')}
              </div>
              <div className="text-lg font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7]">
                {report.depositOnTimePct !== null ? `${report.depositOnTimePct}%` : '—'}
              </div>
              <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                {report.totalDepositMonthsTracked > 0
                  ? `${report.onTimeDepositMonths}/${report.totalDepositMonthsTracked} ${bi('মাস', 'mo')}`
                  : bi('রেকর্ড নেই', 'No data')}
              </div>
            </div>

            <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3">
              <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                {bi('নিষ্পত্তিকৃত প্রস্থান', 'Clean exits')}
              </div>
              <div className="text-lg font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                {report.completedExitsCount > 0
                  ? `${report.settledExitsCount}/${report.completedExitsCount}`
                  : '—'}
              </div>
              <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                {report.outstandingDueExitsCount > 0
                  ? bi(
                      `অনিষ্পন্ন: ${report.outstandingDueExitsCount}`,
                      `Unsettled: ${report.outstandingDueExitsCount}`
                    )
                  : bi('কোনো বাকি নেই', 'No exit dues')}
              </div>
            </div>

            <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3">
              <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                {bi('বাজার ও ডিউটি', 'Bazar & duty')}
              </div>
              <div className="text-lg font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                {report.dutyReliabilityPct !== null ? `${report.dutyReliabilityPct}%` : `${report.bazarEntriesCount}`}
              </div>
              <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                {bi(
                  `বাজার ${report.bazarEntriesCount} • ডিউটি ${report.dutyCompletedCount}/${report.dutyAssignedCount}`,
                  `Bazar ${report.bazarEntriesCount} • Duty ${report.dutyCompletedCount}/${report.dutyAssignedCount}`
                )}
              </div>
            </div>
          </div>

          <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
            {lang === 'en' ? badgeMeta.descEn : badgeMeta.descBn}
          </p>

          {/* Expanded Factual Details */}
          {expanded && (
            <div className="space-y-3 pt-2 border-t border-[#E3E9E4] dark:border-[#24372D]">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs tabular-nums">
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
                    {bi('প্রস্থানকালীন বকেয়া (মোট)', 'Exit settlement balance due')}
                  </span>
                  <span className="font-bold text-[#14201A] dark:text-[#F0F5F2]">
                    {report.outstandingDueTotal > 0
                      ? formatTaka(report.outstandingDueTotal)
                      : bi('নেই (৳0)', 'None (৳0)')}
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

              {/* Manager Record (if applicable) */}
              {report.hasManagerRecord && (
                <div className="rounded-xl bg-[#EAF4EE]/60 dark:bg-[#143023]/50 border border-[#0B5D3B]/20 p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                    <Building2 className="w-4 h-4" />
                    <span>{bi('ম্যানেজার অভিজ্ঞতার বাস্তব রেকর্ড', 'Manager Track Record')}</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
                    <div>
                      <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                        {bi('পরিচালনার সময়', 'Managed')}
                      </div>
                      <div className="font-bold text-[#14201A] dark:text-[#F0F5F2]">
                        {report.monthsManaged} {bi('মাস', 'mo')}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                        {bi('সদস্য পরিচালনা', 'Members handled')}
                      </div>
                      <div className="font-bold text-[#14201A] dark:text-[#F0F5F2]">
                        {report.membersHandledCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                        {bi('বন্ধ হিসাব', 'Closed months')}
                      </div>
                      <div className="font-bold text-[#14201A] dark:text-[#F0F5F2]">
                        {report.monthsClosedOnTime}/{report.monthsTrackedAsManager}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                        {bi('খাবার গড় মতামত', 'Meal feedback avg')}
                      </div>
                      <div className="font-bold text-[#14201A] dark:text-[#F0F5F2]">
                        {report.managerFeedbackSummary.avgRating !== null
                          ? `${report.managerFeedbackSummary.avgRating}/5 (${report.managerFeedbackSummary.ratingCount})`
                          : '—'}
                      </div>
                    </div>
                  </div>
                </div>
              )}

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
                      className="min-h-[36px] px-3 rounded-xl border border-[#F97316]/40 bg-[#FFF7ED] text-[#C2410C] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#FFEDD5] cursor-pointer shrink-0"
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
