import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronRight,
  Gavel,
  MessageCircle,
  ShoppingBasket,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react';
import { formatTaka } from '../lib/bazarEngine';
import type { MessMonthRange } from '../lib/dateUtils';
import {
  formatBalanceLabel,
  formatMealRate,
  type MemberHisabRow,
} from '../lib/hisabEngine';
import { formatMealNumber } from '../lib/mealEngine';
import {
  formatOpeningBalanceTag,
  type SettlementChoice,
} from '../lib/monthCloseEngine';
import { usePreferences } from '../contexts/PreferencesContext';
import type { MessMember, MessWithRole } from '../lib/messService';
import { buildWhatsAppUrl } from '../lib/reportExporter';
import {
  normalizeDueReminderSettings,
  renderDueReminderMessage,
} from '../lib/settleUpEngine';
import { FineSheet } from './PlanLeaveFineSheets';

interface MemberHisabDetailSheetProps {
  open: boolean;
  onClose: () => void;
  messId: string;
  monthRange: MessMonthRange;
  row: MemberHisabRow | null;
  mealRate: number | null;
  hasNoBazar: boolean;
  settlement?: SettlementChoice | null;
  /** Prompt 23: enables the জরিমানা sheet + বাকি reminder entry */
  mess?: MessWithRole;
  members?: MessMember[];
}

const SheetAvatar: React.FC<{ name: string; photoURL?: string | null }> = ({
  name,
  photoURL,
}) => {
  const [imgErr, setImgErr] = useState(false);
  const initial = name.trim().slice(0, 1).toUpperCase() || 'স';

  if (photoURL && !imgErr) {
    return (
      <img
        src={photoURL}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgErr(true)}
        className="w-12 h-12 rounded-full object-cover border border-[#E3E9E4] shrink-0"
      />
    );
  }

  return (
    <span className="w-12 h-12 rounded-full bg-[#EAF4EE] text-[#0B5D3B] font-bold text-base flex items-center justify-center shrink-0">
      {initial}
    </span>
  );
};

export const MemberHisabDetailSheet: React.FC<MemberHisabDetailSheetProps> = ({
  open,
  onClose,
  messId,
  monthRange,
  row,
  mealRate,
  hasNoBazar,
  settlement = null,
  mess,
  members,
}) => {
  const navigate = useNavigate();
  const { lang, bi, t } = usePreferences();
  const [fineSheetOpen, setFineSheetOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open || !row) return null;

  const { member } = row;
  const rateText = hasNoBazar ? '৳0.00' : formatMealRate(mealRate);
  const balanceBadgeClass =
    row.status === 'pabe'
      ? 'bg-[#EAF4EE] text-[#0B5D3B] border border-[#0B5D3B]/20'
      : row.status === 'dibe'
        ? 'bg-[#FEF2F2] text-[#DC2626] border border-[#DC2626]/20'
        : 'bg-[#F1F5F2] text-[#5B6B62] border border-[#E3E9E4]';

  const resultBgClass =
    row.status === 'pabe'
      ? 'bg-[#EAF4EE] border-[#0B5D3B]/25 text-[#0B5D3B]'
      : row.status === 'dibe'
        ? 'bg-[#FEF2F2] border-[#DC2626]/25 text-[#DC2626]'
        : 'bg-[#F7F8F5] border-[#E3E9E4] text-[#14201A]';

  const goToMeals = () => {
    onClose();
    navigate(
      `/app/meals/month?mess=${encodeURIComponent(messId)}&month=${encodeURIComponent(monthRange.monthKey)}`
    );
  };

  const goToDeposits = () => {
    onClose();
    navigate(
      `/app/deposits?mess=${encodeURIComponent(messId)}&month=${encodeURIComponent(monthRange.monthKey)}&member=${encodeURIComponent(member.id)}`
    );
  };

  const goToBazar = () => {
    onClose();
    navigate(
      `/app/bazar?mess=${encodeURIComponent(messId)}&month=${encodeURIComponent(monthRange.monthKey)}&member=${encodeURIComponent(member.id)}`
    );
  };

  return (
    <>
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="member-hisab-detail-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl shadow-xl border border-[#E3E9E4] max-h-[92dvh] flex flex-col overflow-hidden">
        {/* Sticky Sheet Header */}
        <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <SheetAvatar name={member.name} photoURL={member.photoURL} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2
                  id="member-hisab-detail-title"
                  className="text-lg font-bold text-[#14201A] truncate"
                >
                  {member.name}
                </h2>
                {member.isOffline && (
                  <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2 py-0.5 text-[11px] font-semibold">
                    {bi('অফলাইন', 'Offline')}
                  </span>
                )}
                {member.status === 'left' && (
                  <span className="rounded-full bg-[#FFFBEB] text-[#B45309] border border-[#D97706]/25 px-2 py-0.5 text-[11px] font-semibold">
                    {bi('ছেড়ে গেছেন', 'Left')}
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-xs font-medium text-[#5B6B62] tabular-nums">
                {monthRange.label}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] hover:text-[#14201A] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {/* Big Result Banner */}
          <div className="rounded-2xl bg-[#F7F8F5] border border-[#E3E9E4] px-4 py-3.5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-[#5B6B62]">
                {bi('মাসের হিসাব', 'Monthly Hisab')}
              </span>
              <span
                className={`rounded-full px-3.5 py-1.5 text-base font-extrabold tabular-nums ${balanceBadgeClass}`}
              >
                {formatBalanceLabel(row.balance, 'হিসাব মিলেছে', lang)}
              </span>
            </div>
            {settlement && row.balance !== 0 && (
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E3E9E4] text-xs">
                <span className="text-[#5B6B62] font-medium">
                  {bi('নিষ্পত্তি', 'Settlement')}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 font-bold ${
                    settlement === 'carry'
                      ? 'bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/25'
                      : 'bg-[#EAF4EE] text-[#0B5D3B] border border-[#0B5D3B]/20'
                  }`}
                >
                  {settlement === 'carry'
                    ? bi('পরের মাসে যাবে', 'Carried forward')
                    : bi('নগদে মিটিয়ে দেওয়া হয়েছে', 'Settled in cash')}
                </span>
              </div>
            )}
          </div>

          {/* খরচ (Cost) Section */}
          <section className="rounded-2xl border border-[#E3E9E4] bg-white overflow-hidden">
            <div className="px-4 py-3 bg-[#F7F8F5] border-b border-[#E3E9E4]">
              <h3 className="text-sm font-bold text-[#14201A]">
                {bi('খরচ', 'Costs')}
              </h3>
            </div>
            <div className="px-4 py-3.5 space-y-3 text-sm">
              {/* Own Meals */}
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[#14201A] tabular-nums">
                  {bi('নিজের মিল', 'Own meals')} {formatMealNumber(row.ownMeals)} × {rateText}
                </span>
                <span className="font-semibold text-[#14201A] tabular-nums shrink-0">
                  {formatTaka(row.ownMealCost)}
                </span>
              </div>

              {/* Guest Meals (only if > 0) */}
              {row.guestMeals > 0 && (
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[#14201A] tabular-nums">
                    {bi('অতিথির মিল', 'Guest meals')} {formatMealNumber(row.guestMeals)} × {rateText}
                  </span>
                  <span className="font-semibold text-[#14201A] tabular-nums shrink-0">
                    {formatTaka(row.guestMealCost)}
                  </span>
                </div>
              )}

              {/* Fixed Costs Share + Sub-lines */}
              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[#14201A]">
                    {bi('ফিক্সড খরচের ভাগ', 'Fixed cost share')}
                  </span>
                  <span className="font-semibold text-[#14201A] tabular-nums shrink-0">
                    {formatTaka(row.fixedShare)}
                  </span>
                </div>
                {row.fixedBreakdown.length > 0 && (
                  <div className="pl-3 border-l-2 border-[#E3E9E4] space-y-1">
                    {row.fixedBreakdown.map((item) => (
                      <div
                        key={item.costId}
                        className="flex items-baseline justify-between gap-3 text-xs text-[#5B6B62]"
                      >
                        <span className="truncate">{item.title}</span>
                        <span className="tabular-nums font-medium shrink-0">
                          {formatTaka(item.share)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Prompt 23: fine own line */}
              {row.fineTotal > 0 && (
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[#14201A]">{bi('জরিমানা', 'Fine')}</span>
                  <span className="font-semibold text-[#DC2626] tabular-nums shrink-0">
                    {formatTaka(row.fineTotal)}
                  </span>
                </div>
              )}
              {row.leaveDays > 0 && (
                <p className="text-xs text-[#5B6B62]">
                  {bi(
                    `এই মাসে ছুটি ${row.leaveDays} দিন`,
                    `${row.leaveDays} leave day(s) this month`
                  )}
                  {mess?.mealSettings.leaveFixedCost === 'prorata'
                    ? bi(
                        ' — সমান-ভাগ ফিক্সড খরচে ছুটির দিন বাদে হিসাব হয়েছে; রুম/কাস্টম ভাগ বদলায়নি।',
                        ' — equal-split fixed share excludes leave days; room/custom splits unchanged.'
                      )
                    : ''}
                </p>
              )}

              {/* Total Cost */}
              <div className="pt-2.5 border-t border-[#E3E9E4] flex items-baseline justify-between gap-3 text-base">
                <span className="font-bold text-[#14201A]">
                  {bi('মোট খরচ', 'Total cost')}
                </span>
                <span className="font-extrabold text-[#14201A] tabular-nums shrink-0">
                  {formatTaka(row.totalCost)}
                </span>
              </div>
            </div>
          </section>

          {/* জমা (Credit) Section */}
          <section className="rounded-2xl border border-[#E3E9E4] bg-white overflow-hidden">
            <div className="px-4 py-3 bg-[#F7F8F5] border-b border-[#E3E9E4]">
              <h3 className="text-sm font-bold text-[#14201A]">
                {bi('জমা', 'Credits')}
              </h3>
            </div>
            <div className="px-4 py-3.5 space-y-3 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[#14201A]">
                  {bi('জমা দিয়েছেন', 'Cash deposited')}
                </span>
                <span className="font-semibold text-[#14201A] tabular-nums shrink-0">
                  {formatTaka(row.deposits)}
                </span>
              </div>

              {row.ownBazarPaid > 0 && (
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[#14201A]">
                    {bi('নিজের পকেট থেকে বাজার', 'Own-pocket bazar')}
                  </span>
                  <span className="font-semibold text-[#14201A] tabular-nums shrink-0">
                    {formatTaka(row.ownBazarPaid)}
                  </span>
                </div>
              )}

              {row.ownFixedPaid > 0 && (
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[#14201A]">
                    {bi('নিজের পকেট থেকে ফিক্সড খরচ', 'Own-pocket fixed cost')}
                  </span>
                  <span className="font-semibold text-[#14201A] tabular-nums shrink-0">
                    {formatTaka(row.ownFixedPaid)}
                  </span>
                </div>
              )}

              <div className="pt-2.5 border-t border-[#E3E9E4] flex items-baseline justify-between gap-3 text-base">
                <span className="font-bold text-[#14201A]">
                  {bi('জমা ও নিজ খরচ', 'Total credit')}
                </span>
                <span className="font-extrabold text-[#0B5D3B] tabular-nums shrink-0">
                  {formatTaka(row.totalCredit)}
                </span>
              </div>
            </div>
          </section>

          {/* Opening Balance from Previous Closed Month (only if non-zero) */}
          {row.carry !== 0 && (
            <section className="rounded-2xl border border-[#E3E9E4] bg-white px-4 py-3.5 flex items-baseline justify-between gap-3 text-sm">
              <span className="font-semibold text-[#14201A]">
                {bi('আগের মাসের বাকি', 'Previous month carry')}
              </span>
              <span
                className={`font-extrabold tabular-nums shrink-0 ${
                  row.carry > 0 ? 'text-[#0B5D3B]' : 'text-[#DC2626]'
                }`}
              >
                {formatOpeningBalanceTag(row.carry, lang)}
              </span>
            </section>
          )}

          {/* Explicit Result Equation */}
          <section
            className={`rounded-2xl border px-4 py-3.5 text-sm sm:text-base font-bold tabular-nums ${resultBgClass}`}
          >
            {bi('জমা ও নিজ খরচ', 'Total credit')} {formatTaka(row.totalCredit)} − {bi('মোট খরচ', 'Total cost')}{' '}
            {formatTaka(row.totalCost)}
            {row.carry > 0
              ? ` + ${bi('আগের বাকি', 'Prev carry')} ${formatTaka(row.carry)}`
              : row.carry < 0
                ? ` − ${bi('আগের বাকি', 'Prev due')} ${formatTaka(Math.abs(row.carry))}`
                : ''}{' '}
            = {formatBalanceLabel(row.balance, 'হিসাব মিলেছে', lang)}
          </section>

          {/* Prompt 23: fine + due reminder entries */}
          {mess && members && (
            <section className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFineSheetOpen(true)}
                className="min-h-[48px] px-3.5 rounded-xl border border-[#F97316]/40 bg-[#FFF7ED]/60 hover:bg-[#FFF7ED] text-sm font-bold text-[#C2410C] flex items-center justify-between gap-2 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Gavel className="w-4 h-4 shrink-0" />
                  <span>
                    {mess.myRole === 'manager'
                      ? bi('জরিমানা যোগ করুন / দেখুন', 'Add / view fines')
                      : bi('আমার জরিমানা', 'My fines')}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
              {mess.myRole === 'manager' && row.balance < 0 && (
                <a
                  href={buildWhatsAppUrl(
                    renderDueReminderMessage({
                      template: normalizeDueReminderSettings(mess.dueReminderSettings).templateBn,
                      memberName: member.name,
                      messName: mess.name,
                      monthLabel: monthRange.label,
                      dueAmount: Math.abs(row.balance),
                      paymentNumber: normalizeDueReminderSettings(mess.dueReminderSettings).paymentNumber,
                      lang,
                    })
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[48px] px-3.5 rounded-xl border border-[#0B5D3B]/30 bg-[#EAF4EE]/60 hover:bg-[#EAF4EE] text-sm font-bold text-[#0B5D3B] flex items-center justify-between gap-2 transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    <span>{bi('বাকি রিমাইন্ডার (WhatsApp)', 'Due reminder (WhatsApp)')}</span>
                  </span>
                  <ChevronRight className="w-4 h-4 shrink-0" />
                </a>
              )}
            </section>
          )}

          {/* Read-Only Quick Links */}
          <section className="space-y-2">
            <div className="text-xs font-bold text-[#5B6B62]">
              {bi('বিস্তারিত দেখুন', 'View details')}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={goToMeals}
                className="min-h-[48px] px-3.5 rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#F7F8F5] text-sm font-semibold text-[#14201A] flex items-center justify-between gap-2 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <UtensilsCrossed className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                  <span>{bi('মিল দেখুন', 'View meals')}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
              </button>

              <button
                type="button"
                onClick={goToDeposits}
                className="min-h-[48px] px-3.5 rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#F7F8F5] text-sm font-semibold text-[#14201A] flex items-center justify-between gap-2 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                  <span>{bi('জমা দেখুন', 'View deposits')}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
              </button>

              <button
                type="button"
                onClick={goToBazar}
                className="min-h-[48px] px-3.5 rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#F7F8F5] text-sm font-semibold text-[#14201A] flex items-center justify-between gap-2 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <ShoppingBasket className="w-4 h-4 text-[#F97316] shrink-0" />
                  <span>{bi('বাজার দেখুন', 'View bazar')}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
      {mess && members && fineSheetOpen && (
        <FineSheet
          open
          onClose={() => setFineSheetOpen(false)}
          mess={mess}
          members={members}
          member={member}
          monthLabel={monthRange.label}
        />
      )}
    </>
  );
};
