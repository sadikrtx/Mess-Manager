import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRightLeft,
  BedDouble,
  Calendar,
  Loader2,
  ShieldAlert,
  X,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { formatTaka } from '../lib/bazarEngine';
import {
  formatDisplayDate,
  formatMonthYearLabel,
  getMessMonthRange,
  getTodayDhakaYMD,
} from '../lib/dateUtils';
import type { MessMember, MessRoom } from '../lib/messService';
import type { MealSettings } from '../lib/mealEngine';
import type { AdvanceEntry, AdvanceSummary } from '../lib/advanceEngine';
import type { BazarBooking } from '../lib/bazarBookingEngine';
import type { ExitSettlementPreview } from '../lib/exitSettlementEngine';
import {
  confirmMemberExitSettlement,
  loadExitSettlementContext,
} from '../lib/exitSettlementService';

interface Props {
  messId: string;
  messName: string;
  inviteCode: string;
  member: MessMember;
  members: MessMember[];
  rooms: MessRoom[];
  monthStartDay: number;
  mealSettings: MealSettings;
  managerUid: string;
  managerName: string;
  onClose: () => void;
  onConfirmed: (settlementId: string) => void;
}

export const ExitSettlementSheet: React.FC<Props> = ({
  messId,
  messName,
  inviteCode,
  member,
  members,
  rooms,
  monthStartDay,
  mealSettings,
  managerUid,
  managerName,
  onClose,
  onConfirmed,
}) => {
  const { lang: language, bi } = usePreferences();
  const isEn = language === 'en';
  const { showToast } = useToast();
  const online = useOnlineStatus();

  const today = getTodayDhakaYMD();
  const currentRange = getMessMonthRange(today, monthStartDay);
  const minDate =
    member.joinDate > currentRange.startDate ? member.joinDate : currentRange.startDate;
  const initialLeaveDate = today < minDate ? minDate : today;

  const [leaveDate, setLeaveDate] = useState(initialLeaveDate);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [preview, setPreview] = useState<ExitSettlementPreview | null>(null);
  const [advanceSummary, setAdvanceSummary] = useState<AdvanceSummary | null>(null);
  const [advanceEntries, setAdvanceEntries] = useState<AdvanceEntry[]>([]);
  const [futureBookings, setFutureBookings] = useState<BazarBooking[]>([]);
  const [isTargetMonthClosed, setIsTargetMonthClosed] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const isTargetManager = member.role === 'manager' || member.id === managerUid;

  useEffect(() => {
    if (isTargetManager) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    loadExitSettlementContext({
      messId,
      member,
      members,
      rooms,
      monthStartDay,
      mealSettings,
      leaveDate,
    })
      .then((res) => {
        if (cancelled) return;
        setPreview(res.preview);
        setAdvanceSummary(res.advanceSummary);
        setAdvanceEntries(res.advanceEntries);
        setFutureBookings(res.futureBookings);
        setIsTargetMonthClosed(res.isTargetMonthClosed);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : bi('হিসাব লোড করা যায়নি', 'Could not load calculation')
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [messId, member.id, monthStartDay, leaveDate, isTargetManager]);

  const handleConfirm = async () => {
    if (!preview || isTargetManager || isTargetMonthClosed) return;
    if (!online) {
      showToast(bi('ইন্টারনেট সংযোগ ছাড়া এটি করা যাবে না', 'Internet connection required'));
      return;
    }
    if (leaveDate < member.joinDate) {
      showToast(
        bi('ছাড়ার তারিখ যোগদানের তারিখের আগে হতে পারবে না', 'Leave date cannot precede join date')
      );
      return;
    }
    setSubmitting(true);
    try {
      const settlementId = await confirmMemberExitSettlement({
        messId,
        messName,
        inviteCode,
        member,
        preview,
        reason,
        advanceSummary,
        advanceEntries,
        futureBookings,
        managerUid,
        managerName,
      });
      showToast(bi('মেস ছাড়ার হিসাব সম্পন্ন হয়েছে ✓', 'Exit settlement confirmed ✓'));
      onConfirmed(settlementId);
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : bi('সম্পন্ন করা যায়নি', 'Could not complete settlement')
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-lg rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#141A16] border border-[#E3E9E4] dark:border-[#243028] shadow-xl max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[#E3E9E4] dark:border-[#243028]">
          <div>
            <h3 className="text-base font-bold text-[#14201A] dark:text-white">
              {bi('মেস ছাড়ার হিসাব', 'Member Exit Settlement')}
            </h3>
            <p className="text-xs text-[#5B6B62] dark:text-slate-400">
              {member.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5B6B62] hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3">
          {isTargetManager ? (
            <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-[#F97316] shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-sm font-bold text-[#14201A] dark:text-white">
                    {bi(
                      'ম্যানেজার নিজে মেস ছাড়তে পারবেন না',
                      'Manager cannot exit without handover'
                    )}
                  </h4>
                  <p className="text-xs text-[#5B6B62] dark:text-slate-300 mt-1">
                    {bi(
                      'মেস ছাড়ার আগে অবশ্যই আরেকজন সক্রিয় সদস্যকে ম্যানেজারের দায়িত্ব হস্তান্তর অথবা নির্বাচন সম্পন্ন করতে হবে।',
                      'Transfer manager responsibility or complete a manager election before leaving the mess.'
                    )}
                  </p>
                </div>
              </div>
              <Link
                to={`/app/polls?mess=${messId}&tab=election`}
                onClick={onClose}
                className="min-h-[44px] w-full flex items-center justify-center gap-2 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-semibold px-4"
              >
                <ArrowRightLeft className="w-4 h-4" />
                {bi('ম্যানেজার দায়িত্ব দিন', 'Transfer Manager role')}
              </Link>
            </div>
          ) : (
            <>
              {/* Leave date & optional reason */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="flex items-center gap-1 text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                    <Calendar className="w-3.5 h-3.5 text-[#0B5D3B]" />
                    {bi('ছাড়ার তারিখ', 'Leave date')}
                  </label>
                  <input
                    type="date"
                    value={leaveDate}
                    min={minDate}
                    max={currentRange.endDate}
                    onChange={(e) => setLeaveDate(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3 text-sm text-[#14201A] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                    {bi('কারণ (ঐচ্ছিক)', 'Reason (optional)')}
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder={bi('যেমন: চাকরি/বাসা বদল', 'e.g. Moving out')}
                    className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3 text-sm text-[#14201A] dark:text-white"
                  />
                </div>
              </div>

              {isTargetMonthClosed && (
                <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 p-3 text-xs text-red-800 dark:text-red-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {bi(
                      'নির্বাচিত তারিখটি বন্ধ মাসের মধ্যে পড়েছে। বন্ধ মাসে প্রস্থান হিসাব করা যাবে না।',
                      'The selected date falls inside a closed month. Reopen or pick a date in the open month.'
                    )}
                  </span>
                </div>
              )}

              {loading ? (
                <div className="space-y-2 animate-pulse py-2">
                  <div className="h-24 rounded-2xl bg-slate-100 dark:bg-slate-800" />
                  <div className="h-14 rounded-2xl bg-slate-100 dark:bg-slate-800" />
                  <div className="h-14 rounded-2xl bg-slate-100 dark:bg-slate-800" />
                </div>
              ) : loadError ? (
                <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 p-3 text-xs text-red-800 dark:text-red-200">
                  {loadError}
                </div>
              ) : preview ? (
                <>
                  {/* Itemized breakdown matching Hisab */}
                  <div className="rounded-2xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between text-[11px] text-[#5B6B62] dark:text-slate-400 border-b border-[#E3E9E4] dark:border-[#29362E] pb-1.5">
                      <span>{formatMonthYearLabel(preview.monthRange.monthKey, language)}</span>
                      <span>
                        {bi('উপস্থিতি', 'Present')} {preview.daysPresent}/{preview.monthTotalDays}{' '}
                        {bi('দিন', 'days')} ({formatDisplayDate(preview.joinDate)} →{' '}
                        {formatDisplayDate(preview.leaveDate)})
                      </span>
                    </div>

                    <div className="flex justify-between gap-2">
                      <span className="text-[#5B6B62] dark:text-slate-300">
                        {bi(
                          `মিল (${preview.mealsUpToLeave} × ${preview.mealRateUpToToday !== null ? `৳${preview.mealRateUpToToday.toFixed(2)}` : '৳0'} আজ পর্যন্ত rate)`,
                          `Meals (${preview.mealsUpToLeave} × ${preview.mealRateUpToToday !== null ? `৳${preview.mealRateUpToToday.toFixed(2)}` : '৳0'} today's rate)`
                        )}
                      </span>
                      <span className="font-semibold text-[#14201A] dark:text-white tabular-nums">
                        {formatTaka(preview.mealCost)}
                      </span>
                    </div>

                    <div className="flex justify-between gap-2">
                      <span className="text-[#5B6B62] dark:text-slate-300">
                        {bi('ফিক্সড খরচ', 'Fixed cost share')}
                      </span>
                      <span className="font-semibold text-[#14201A] dark:text-white tabular-nums">
                        {formatTaka(preview.fixedShare)}
                      </span>
                    </div>
                    {preview.fixedProRataNote && (
                      <div className="text-[11px] text-[#5B6B62] dark:text-slate-400 pl-2">
                        • {preview.fixedProRataNote}
                      </div>
                    )}

                    <div className="flex justify-between gap-2">
                      <span className="text-[#5B6B62] dark:text-slate-300">
                        {bi('বাকি জরিমানা', 'Fines outstanding')}
                      </span>
                      <span className="font-semibold text-[#14201A] dark:text-white tabular-nums">
                        {formatTaka(preview.finesTotal)}
                      </span>
                    </div>

                    <div className="border-t border-dashed border-[#D3DCD5] dark:border-[#2C3A31] pt-1.5 space-y-1">
                      <div className="flex justify-between gap-2">
                        <span className="text-[#5B6B62] dark:text-slate-300">
                          {bi('মোট জমা', 'Deposits')}
                        </span>
                        <span className="font-semibold text-[#0B5D3B] dark:text-emerald-300 tabular-nums">
                          +{formatTaka(preview.depositsTotal)}
                        </span>
                      </div>

                      {(preview.ownBazarTotal > 0 || preview.ownFixedPaidTotal > 0) && (
                        <div className="flex justify-between gap-2">
                          <span className="text-[#5B6B62] dark:text-slate-300">
                            {bi('নিজ পকেট বাজার/ফিক্সড', 'Own bazar/fixed credit')}
                          </span>
                          <span className="font-semibold text-[#0B5D3B] dark:text-emerald-300 tabular-nums">
                            +{formatTaka(preview.ownBazarTotal + preview.ownFixedPaidTotal)}
                          </span>
                        </div>
                      )}

                      {preview.carryForward !== 0 && (
                        <div className="flex justify-between gap-2">
                          <span className="text-[#5B6B62] dark:text-slate-300">
                            {bi('পূর্বের মাসের জের', 'Carry-forward')}
                          </span>
                          <span className="font-semibold text-[#14201A] dark:text-white tabular-nums">
                            {preview.carryForward >= 0 ? '+' : '-'}
                            {formatTaka(Math.abs(preview.carryForward))}
                          </span>
                        </div>
                      )}

                      <div className="flex justify-between gap-2 font-semibold pt-1">
                        <span className="text-[#14201A] dark:text-white">
                          {bi('মাসিক হিসাবের নিট', 'Monthly Hisab net')}
                        </span>
                        <span
                          className={`tabular-nums ${
                            preview.monthlyNetBalance >= 0
                              ? 'text-[#0B5D3B] dark:text-emerald-300'
                              : 'text-[#F97316]'
                          }`}
                        >
                          {preview.monthlyNetBalance >= 0 ? bi('পাবে', 'Gets') : bi('দিবে', 'Owes')}{' '}
                          {formatTaka(Math.abs(preview.monthlyNetBalance))}
                        </span>
                      </div>
                    </div>

                    <div className="border-t border-dashed border-[#D3DCD5] dark:border-[#2C3A31] pt-1.5 flex justify-between gap-2">
                      <span className="text-[#5B6B62] dark:text-slate-300">
                        {bi('অগ্রিম জামানত ফেরত (হিসাবের বাইরে)', 'Advance held → refund due')}
                      </span>
                      <span className="font-semibold text-[#0B5D3B] dark:text-emerald-300 tabular-nums">
                        +{formatTaka(preview.advanceRefundDue)}
                      </span>
                    </div>

                    <div
                      className={`rounded-xl p-3 flex items-center justify-between gap-2 ${
                        preview.finalNetAmount >= 0
                          ? 'bg-[#0B5D3B] text-white'
                          : 'bg-[#F97316] text-white'
                      }`}
                    >
                      <span className="text-xs font-semibold">
                        {preview.finalNetAmount >= 0
                          ? bi('চূড়ান্ত নিট: ফেরত পাবে', 'Final net: Refund due')
                          : bi('চূড়ান্ত নিট: দিতে হবে', 'Final net: Member owes')}
                      </span>
                      <span className="text-lg font-bold tabular-nums">
                        {formatTaka(Math.abs(preview.finalNetAmount))}
                      </span>
                    </div>
                  </div>

                  {/* Automation effects preview */}
                  <div className="rounded-xl border border-[#E3E9E4] dark:border-[#29362E] p-3 text-[11px] text-[#5B6B62] dark:text-slate-300 space-y-1">
                    <div className="font-semibold text-[#14201A] dark:text-white flex items-center gap-1.5">
                      <BedDouble className="w-3.5 h-3.5 text-[#0B5D3B]" />
                      {bi('নিশ্চিত করলে স্বয়ংক্রিয়ভাবে যা হবে:', 'What happens on confirmation:')}
                    </div>
                    {preview.previousRoomName && (
                      <div>
                        •{' '}
                        {bi(
                          `রুম/বেড (${preview.previousRoomName}${preview.previousBed ? ` · ${preview.previousBed}` : ''}) খালি হবে এবং To-let খসড়া (Draft) তৈরি হবে।`,
                          `Room/bed (${preview.previousRoomName}${preview.previousBed ? ` · ${preview.previousBed}` : ''}) will be released and a Draft To-let card created.`
                        )}
                      </div>
                    )}
                    {!preview.previousRoomName && (
                      <div>
                        •{' '}
                        {bi(
                          'খালি সিটের To-let খসড়া (Draft) তৈরি হবে (অপ্রকাশিত)।',
                          'A Draft To-let card will be created (never auto-published).'
                        )}
                      </div>
                    )}
                    <div>
                      •{' '}
                      {bi(
                        `${leaveDate}-এর পরের মিল, বাজার ডিউটি${preview.cancelledBookingsCount > 0 ? ` ও ${preview.cancelledBookingsCount}টি ভবিষ্যৎ বাজার বুকিং` : ''} বন্ধ হবে; পুরনো তথ্য অপরিবর্তিত থাকবে।`,
                        `Meals, duties${preview.cancelledBookingsCount > 0 ? `, and ${preview.cancelledBookingsCount} future bazar booking(s)` : ''} after ${leaveDate} stop cleanly; past history stays intact.`
                      )}
                    </div>
                  </div>
                </>
              ) : null}

              <div className="pt-1 flex gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] flex-1 rounded-xl border border-[#E3E9E4] dark:border-[#29362E] text-sm font-semibold text-[#5B6B62] dark:text-slate-300"
                >
                  {bi('বাতিল', 'Cancel')}
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={
                    loading ||
                    submitting ||
                    !preview ||
                    isTargetMonthClosed ||
                    !online
                  }
                  className="min-h-[44px] flex-1 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {bi('নিশ্চিত ও স্লিপ তৈরি', 'Confirm & Create Slip')}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
