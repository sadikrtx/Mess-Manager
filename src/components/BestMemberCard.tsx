import React, { useEffect, useMemo, useState } from 'react';
import { Award, ChevronDown, ChevronUp, Info, Trophy } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import type { BazarEntry } from '../lib/bazarEngine';
import type { BazarBooking } from '../lib/bazarBookingEngine';
import {
  BEST_MEMBER_WEIGHTS,
  computeBestMemberOfMonth,
  type BestMemberBadgeRecord,
} from '../lib/bestMemberEngine';
import {
  finalizeBestMemberBadge,
  subscribeBestMemberBadges,
} from '../lib/bestMemberService';
import type { DepositEntry } from '../lib/financeEngine';
import type { MessMember } from '../lib/messService';
import type { FineDoc, LeaveDoc } from '../lib/planLeaveFineEngine';

interface BestMemberCardProps {
  messId: string;
  monthKey: string;
  monthStart: string;
  monthEnd: string;
  isMonthClosed?: boolean;
  isManager?: boolean;
  members: MessMember[];
  deposits: DepositEntry[];
  bazarEntries: BazarEntry[];
  bookings?: BazarBooking[];
  fines?: FineDoc[];
  leaves?: LeaveDoc[];
}

/**
 * Home card displaying the automated Member of the Month badge.
 * - Real records only, transparent 100-point formula, tie = shared badge.
 * - Never displays a worst-member shaming list.
 * - Nobody can edit the computed badge result.
 */
export const BestMemberCard: React.FC<BestMemberCardProps> = ({
  messId,
  monthKey,
  monthStart,
  monthEnd,
  isMonthClosed = false,
  isManager = false,
  members,
  deposits,
  bazarEntries,
  bookings = [],
  fines = [],
  leaves = [],
}) => {
  const { lang, bi } = usePreferences();
  const [showFormula, setShowFormula] = useState(false);
  const [badges, setBadges] = useState<BestMemberBadgeRecord[]>([]);

  useEffect(() => {
    if (!messId) {
      setBadges([]);
      return;
    }
    const unsub = subscribeBestMemberBadges(messId, setBadges, () => {});
    return () => unsub();
  }, [messId]);

  const result = useMemo(
    () =>
      computeBestMemberOfMonth({
        monthKey,
        monthStart,
        monthEnd,
        members,
        deposits,
        bazarEntries,
        bookings,
        fines,
        leaves,
      }),
    [monthKey, monthStart, monthEnd, members, deposits, bazarEntries, bookings, fines, leaves]
  );

  const lockedBadge = useMemo(
    () => badges.find((b) => b.monthKey === monthKey) ?? null,
    [badges, monthKey]
  );

  // Auto-finalize immutable snapshot once if manager views a closed month with no snapshot yet
  useEffect(() => {
    if (!messId || !isMonthClosed || !isManager || lockedBadge || !result.hasMeaningfulActivity) {
      return;
    }
    void finalizeBestMemberBadge({ messId, result }).catch(() => {});
  }, [messId, isMonthClosed, isManager, lockedBadge, result]);

  const displayWinners = lockedBadge
    ? lockedBadge.winnerNames.map((name, i) => ({
        id: lockedBadge.winnerMemberIds[i] ?? name,
        name,
      }))
    : result.winners.map((w) => ({ id: w.memberId, name: w.memberName }));
  const displayScore = lockedBadge ? lockedBadge.topScore : result.topScore;
  const displayTie = lockedBadge ? lockedBadge.isTie : result.isTie;

  return (
    <section className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] shadow-soft p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
            <Trophy className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE] leading-tight">
              {bi('মাসের সেরা সদস্য', 'Member of the Month')}
            </h2>
            <p className="text-[11px] text-[#5B6B62] dark:text-[#9BB0A3] tabular-nums">
              {monthKey} · {lockedBadge ? bi('চূড়ান্ত ব্যাজ', 'Finalized') : bi('চলমান হিসাব (স্বয়ংক্রিয়)', 'Live auto-score')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowFormula((v) => !v)}
          className="px-2.5 py-1 rounded-lg bg-[#F7F8F5] dark:bg-[#1B2C22] text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center gap-1 shrink-0 cursor-pointer"
        >
          <Info className="w-3 h-3" />
          {bi('ফর্মুলা', 'Formula')}
          {showFormula ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
      </div>

      {displayWinners.length === 0 ? (
        <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3] bg-[#F7F8F5] dark:bg-[#0D1611] rounded-xl px-3 py-2.5">
          {bi(
            'এই মাসে এখনও যথেষ্ট জমা বা বাজারের রেকর্ড নেই। রিয়েল রেকর্ড যোগ হলে স্বয়ংক্রিয়ভাবে সেরা সদস্য দেখাবে।',
            'Not enough real deposit or bazar records this month yet. The badge updates automatically as records are added.'
          )}
        </p>
      ) : (
        <div className="rounded-xl bg-gradient-to-r from-[#EAF4EE] to-[#FFF7ED] dark:from-[#0B5D3B]/30 dark:to-[#7C2D12]/25 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <Award className="w-4 h-4 text-[#F97316] shrink-0" />
              <span className="text-sm font-extrabold text-[#14201A] dark:text-[#EAF4EE]">
                {displayWinners.map((w) => w.name).join(' · ')}
              </span>
              {displayTie && (
                <span className="px-1.5 py-0.5 rounded bg-[#F97316] text-white text-[10px] font-bold">
                  {bi('যৌথ ব্যাজ', 'Shared')}
                </span>
              )}
            </div>
            <span className="px-2 py-0.5 rounded-lg bg-white/90 dark:bg-[#132019] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-extrabold tabular-nums">
              {displayScore}/100
            </span>
          </div>
          {!lockedBadge && result.winners.length > 0 && (
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#5B6B62] dark:text-[#9BB0A3] tabular-nums">
              <span>{bi('জমা', 'Deposit')}: {result.winners[0].onTimeDepositPts}/{BEST_MEMBER_WEIGHTS.onTimeDeposit}</span>
              <span>{bi('বাজার', 'Bazar')}: {result.winners[0].bazarDutyPts}/{BEST_MEMBER_WEIGHTS.bazarDuty}</span>
              <span>{bi('জরিমানা', 'Fines')}: {result.winners[0].finesPts}/{BEST_MEMBER_WEIGHTS.fines}</span>
              <span>{bi('উপস্থিতি', 'Presence')}: {result.winners[0].attendancePts}/{BEST_MEMBER_WEIGHTS.attendance}</span>
            </div>
          )}
        </div>
      )}

      {showFormula && (
        <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] border border-[#E3E9E4] dark:border-[#24382D] p-3 space-y-1.5 text-[11px] text-[#5B6B62] dark:text-[#9BB0A3]">
          <div className="font-bold text-[#14201A] dark:text-[#EAF4EE]">
            {bi('স্বচ্ছ 100-পয়েন্ট সূত্র (কেউ এডিট করতে পারবে না)', 'Transparent 100-pt formula (non-editable)')}
          </div>
          <div>• {bi('সময়মতো জমা (প্রথম 10 দিনে নিশ্চিত): 30 পয়েন্ট (পরে হলে 18)', 'On-time deposit (first 10 days): 30 pts (later: 18)')}</div>
          <div>• {bi('বাজার ডিউটি সম্পন্ন (অনুমোদিত বাজার/বুকিং): 30 পয়েন্ট', 'Bazar duty done (approved entry/booking): 30 pts')}</div>
          <div>• {bi('জরিমানা শূন্য/কম (৳0=20, ≤৳200=12, >৳200=5)', 'Low/zero fines (৳0=20, ≤৳200=12, >৳200=5)')}</div>
          <div>• {bi('মেসে উপস্থিতি অনুপাত (অনুমোদিত ছুটি বাদে): 20 পয়েন্ট', 'Attendance ratio (minus approved leave): 20 pts')}</div>
          <div className="pt-1 text-[#0B5D3B] dark:text-[#6EE7B7] font-medium">
            {lang === 'en'
              ? 'Ties share the badge. Only winners are shown — never a worst-member list.'
              : 'সমান স্কোর হলে যৌথ ব্যাজ। কোনো খারাপ সদস্যের তালিকা দেখানো হয় না।'}
          </div>
        </div>
      )}
    </section>
  );
};

interface MemberBadgeHistoryCardProps {
  messId: string;
  memberId: string;
}

/** Read-only Best Member badge history shown on MemberDetailPage. */
export const MemberBadgeHistoryCard: React.FC<MemberBadgeHistoryCardProps> = ({
  messId,
  memberId,
}) => {
  const { bi } = usePreferences();
  const [badges, setBadges] = useState<BestMemberBadgeRecord[]>([]);

  useEffect(() => {
    if (!messId) return;
    const unsub = subscribeBestMemberBadges(messId, setBadges, () => {});
    return () => unsub();
  }, [messId]);

  const earned = useMemo(
    () => badges.filter((b) => b.winnerMemberIds.includes(memberId)),
    [badges, memberId]
  );

  if (earned.length === 0) return null;

  return (
    <section className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] shadow-soft p-4 space-y-2.5">
      <div className="flex items-center gap-2">
        <span className="w-8 h-8 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center">
          <Trophy className="w-4 h-4" />
        </span>
        <h3 className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE]">
          {bi('মাসের সেরা সদস্য ব্যাজ ইতিহাস', 'Member of the Month Badges')} ({earned.length})
        </h3>
      </div>
      <div className="flex flex-wrap gap-2">
        {earned.map((b) => (
          <span
            key={b.id}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#EAF4EE] dark:bg-[#0B5D3B]/30 text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold tabular-nums"
          >
            <Award className="w-3.5 h-3.5 text-[#F97316]" />
            {b.monthKey} · {b.topScore}/100{b.isTie ? ` (${bi('যৌথ', 'Shared')})` : ''}
          </span>
        ))}
      </div>
    </section>
  );
};
