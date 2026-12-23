import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BadgeCheck,
  Building2,
  CalendarClock,
  ChevronRight,
  Flag,
  Loader2,
  Lock,
  ShieldCheck,
  ShoppingBasket,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import {
  getDepositPatternLabel,
  type PublicPerformanceBadge,
  type UserPerformanceMetrics,
} from '../lib/performanceReportEngine';
import {
  fetchMyPerformanceReport,
  fetchPublicPerformanceSummary,
} from '../lib/performanceReportService';
import { PerformanceBadgeChip } from './PerformanceReportCard';
import { PerformanceScoreRing } from './PerformanceScoreRing';
import { ModerationReportModal } from './ModerationReportModal';

interface PublicProfilePerformanceModalProps {
  userId: string;
  userName: string;
  subtitle?: string | null;
  mode?: 'self' | 'public';
  onClose: () => void;
}

export const PublicProfilePerformanceModal: React.FC<
  PublicProfilePerformanceModalProps
> = ({ userId, userName, subtitle, mode, onClose }) => {
  const { user } = useAuth();
  const { lang, bi } = usePreferences();
  const navigate = useNavigate();

  const isSelf =
    mode === 'self' || (mode !== 'public' && Boolean(user && user.uid === userId));

  const [summary, setSummary] = useState<PublicPerformanceBadge | null>(null);
  const [selfReport, setSelfReport] = useState<UserPerformanceMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [reportOpen, setReportOpen] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const badgePromise = fetchPublicPerformanceSummary(userId);
    const reportPromise = isSelf
      ? fetchMyPerformanceReport(userId).catch(() => null)
      : Promise.resolve(null);

    Promise.all([badgePromise, reportPromise])
      .then(([badgeRes, reportRes]) => {
        if (!active) return;
        setSummary(badgeRes);
        setSelfReport(reportRes);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, isSelf]);

  const initial = (userName || summary?.userName || 'U').trim().slice(0, 1).toUpperCase();
  const displayName = userName || summary?.userName || bi('ব্যবহারকারী', 'User');

  const resolvedBadgeKey = selfReport?.badgeKey ?? summary?.badgeKey ?? 'new_user';
  const resolvedRefCount =
    selfReport?.managerReferenceCount ?? summary?.managerReferenceCount ?? 0;
  const resolvedHasMgr = selfReport?.hasManagerRecord ?? summary?.hasManagerRecord ?? false;
  const resolvedVerified = selfReport?.extra?.verified ?? summary?.verified ?? false;
  const resolvedIsNew = selfReport ? selfReport.isNewUser : !summary || summary.isNewUser;

  const selfDepositPct = selfReport?.depositOnTimePct ?? summary?.depositOnTimePct ?? null;
  const selfDepositPattern =
    selfReport?.extra?.depositPattern ?? summary?.depositPattern ?? 'none';
  const selfMonthsStayed = selfReport?.monthsStayed ?? summary?.monthsStayed;
  const selfBazarCount = selfReport?.bazarEntriesCount ?? summary?.bazarEntriesCount ?? 0;
  const selfAvgMeals =
    selfReport?.extra?.avgMealsPerMonth ?? summary?.avgMealsPerMonth ?? null;
  const selfDutyPct = selfReport?.dutyReliabilityPct ?? summary?.dutyReliabilityPct ?? null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/55 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col pb-safe sm:pb-0"
      >
        {/* Hero Header */}
        <div className="bg-gradient-to-br from-[#0B5D3B] via-[#094D31] to-[#063D27] text-white p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center text-lg font-extrabold shrink-0">
                {initial}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h2 className="text-base sm:text-lg font-extrabold truncate">
                    {displayName}
                  </h2>
                  {resolvedVerified && (
                    <BadgeCheck className="w-4 h-4 text-[#FDBA74] shrink-0" />
                  )}
                </div>
                {subtitle && (
                  <p className="text-xs text-white/80 truncate">{subtitle}</p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={bi('বন্ধ করুন', 'Close')}
              className="w-11 h-11 sm:w-10 sm:h-10 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4 text-white" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <PerformanceBadgeChip
              badgeKey={resolvedBadgeKey}
              managerReferenceCount={resolvedRefCount}
            />
            {resolvedHasMgr && (
              <span className="inline-flex items-center gap-1 rounded-md bg-white/15 border border-white/25 px-2 py-0.5 text-[11px] font-bold">
                <Building2 className="w-3 h-3" />
                <span>{bi('ম্যানেজার অভিজ্ঞতা', 'Manager history')}</span>
              </span>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {loading ? (
            <div className="py-10 flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#0B5D3B]" />
            </div>
          ) : resolvedIsNew ? (
            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-5 text-center space-y-1.5">
              <p className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                {bi('নতুন ব্যবহারকারী — আগের রেকর্ড নেই', 'New user — no prior record yet')}
              </p>
              <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                {isSelf
                  ? bi(
                      'মেসে থাকার পর আপনার পেমেন্ট, বাজার ও মিলের সংক্ষিপ্ত রেকর্ড স্বয়ংক্রিয়ভাবে এখানে তৈরি হবে।',
                      'Your payment, bazar, and meal stats appear automatically after mess history.'
                    )
                  : bi(
                      'এই ব্যবহারকারীর এখনো যাচাইকৃত কোনো পাবলিক ব্যাজ নেই।',
                      'This user does not have a verified public badge yet.'
                    )}
              </p>
            </div>
          ) : isSelf ? (
            <>
              {/* Self view: owner-only summary stats */}
              <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-4 flex items-center gap-4">
                <PerformanceScoreRing
                  value={selfDepositPct}
                  size={78}
                  strokeWidth={7}
                  label={bi('সময়মতো', 'On time')}
                />
                <div className="min-w-0 space-y-1">
                  <div className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2] flex items-center gap-1.5">
                    <Wallet className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    <span>{bi('টাকা দেওয়ার ধরণ', 'Payment behaviour')}</span>
                  </div>
                  <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                    {getDepositPatternLabel(selfDepositPattern, lang)}
                  </p>
                  {typeof selfMonthsStayed === 'number' && (
                    <p className="text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                      {bi(
                        `${selfMonthsStayed} মাস মেসে থাকার রেকর্ড`,
                        `${selfMonthsStayed} months recorded`
                      )}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 tabular-nums">
                <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-1">
                  <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                    <ShoppingBasket className="w-3.5 h-3.5 text-[#F97316]" />
                    <span>{bi('বাজার এন্ট্রি', 'Bazar entries')}</span>
                  </div>
                  <div className="text-lg font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                    {selfBazarCount}
                  </div>
                </div>

                <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-1">
                  <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                    <Utensils className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    <span>{bi('গড় মিল/মাস', 'Avg meals/mo')}</span>
                  </div>
                  <div className="text-lg font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                    {selfAvgMeals != null ? selfAvgMeals : '—'}
                  </div>
                </div>

                <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-1">
                  <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                    <CalendarClock className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    <span>{bi('ডিউটি নির্ভরতা', 'Duty reliability')}</span>
                  </div>
                  <div className="text-lg font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                    {selfDutyPct != null ? `${selfDutyPct}%` : '—'}
                  </div>
                </div>

                <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-1">
                  <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#F97316]" />
                    <span>{bi('ম্যানেজার রেফ', 'Manager refs')}</span>
                  </div>
                  <div className="text-lg font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                    {resolvedRefCount}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate('/app/my-history');
                }}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#EAF4EE] dark:bg-[#173025] border border-[#0B5D3B]/20 text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold flex items-center justify-between gap-2 whitespace-nowrap cursor-pointer hover:bg-[#D7ECE0] dark:hover:bg-[#1D3B2E] transition-colors"
              >
                <span className="truncate">{bi('পূর্ণ রিপোর্ট ও ইতিহাস দেখুন', 'Open full report & history')}</span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
            </>
          ) : (
            /* Public view (Prompt 53 & 56): Summary badge ONLY — zero private breakdown */
            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                <ShieldCheck className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                <span>{bi('পাবলিক সংক্ষিপ্ত ব্যাজ', 'Public summary badge')}</span>
              </div>
              <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] leading-relaxed">
                {bi(
                  'পাবলিক প্রোফাইলে শুধুমাত্র যাচাইকৃত ব্যাজ সারসংক্ষেপ দেখানো হয়। পেমেন্ট, বাজার, মিল বা পূর্বের মেসের বিস্তারিত রেকর্ড এখানে প্রকাশ হয় না।',
                  'Only the verified badge summary is shown on public profiles. Payment, bazar, meal, and past mess details are never public.'
                )}
              </p>
              {resolvedRefCount > 0 && (
                <div className="pt-1 text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                  {bi(
                    `যাচাইকৃত ম্যানেজার রেফারেন্স: ${resolvedRefCount} টি`,
                    `Verified manager references: ${resolvedRefCount}`
                  )}
                </div>
              )}
            </div>
          )}

          {/* Privacy Guarantee */}
          <div className="rounded-2xl bg-[#EAF4EE]/70 dark:bg-[#143023]/60 border border-[#0B5D3B]/20 p-3 text-[11px] text-[#0B5D3B] dark:text-[#A7F3D0] flex items-start gap-2">
            <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              {isSelf
                ? bi(
                    'বিস্তারিত রিপোর্ট শুধু আপনি এবং আপনার সম্মতিতে আমন্ত্রণকারী মেস ম্যানেজার (অনুমোদনের আগ পর্যন্ত) দেখতে পারবেন। পাবলিক ফিডে কেবল সংক্ষিপ্ত ব্যাজ দেখায়।',
                    'Detailed records are visible only to you and an inviting manager after your consent (until approve/reject). Public feeds show only the summary badge.'
                  )
                : bi(
                    'বিস্তারিত পারফরম্যান্স রিপোর্ট শুধুমাত্র আবেদনকারীর সম্মতিতে সংশ্লিষ্ট মেস ম্যানেজার দেখতে পারবেন। ফোন নম্বর বা ব্যক্তিগত ঠিকানা কখনো প্রকাশ হয় না।',
                    'Detailed performance reports are visible only to the inviting manager with applicant consent. Phone numbers and exact addresses are never public.'
                  )}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {!isSelf && user?.uid && (
              <button
                type="button"
                onClick={() => setReportOpen(true)}
                className="min-h-[46px] px-4 rounded-xl border border-[#DC2626]/30 text-[#DC2626] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#311618] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Flag className="w-3.5 h-3.5" />
                <span>{bi('রিপোর্ট', 'Report')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[46px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold cursor-pointer"
            >
              {bi('ঠিক আছে', 'Close')}
            </button>
          </div>
        </div>
      </div>
      {reportOpen && user?.uid && (
        <ModerationReportModal
          target={{
            targetType: 'user',
            targetId: userId,
            messId: 'feed',
            messName: displayName,
            postArea: 'বাংলাদেশ',
            label: displayName,
          }}
          reporterUid={user.uid}
          reporterName={user.displayName || 'ব্যবহারকারী'}
          onClose={() => setReportOpen(false)}
        />
      )}
    </div>
  );
};
