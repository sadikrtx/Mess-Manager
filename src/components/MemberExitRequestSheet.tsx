import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRightLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  LogOut,
  RotateCcw,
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
  getTodayDhakaYMD,
} from '../lib/dateUtils';
import type { MealSettings } from '../lib/mealEngine';
import type { MessMember, MessRoom, MessWithRole } from '../lib/messService';
import {
  formatExitSettlementWhatsAppText,
  type ExitSettlementPreview,
} from '../lib/exitSettlementEngine';
import { loadExitSettlementContext } from '../lib/exitSettlementService';
import {
  DEFAULT_EXIT_AUTO_CONFIRM_DAYS,
  evaluateMemberExitEligibility,
  formatDueStatusBadgeText,
  getExitRequestStatusLabel,
  getRemainingAutoConfirmLabel,
  type ExitRequestRecord,
} from '../lib/exitFlowEngine';
import {
  cancelMemberExitRequest,
  confirmLastMemberSelfExit,
  createMemberExitRequest,
  getDefaultExitLeaveDate,
  processDueExitAutoConfirms,
  resubmitReturnedExitRequest,
} from '../lib/exitFlowService';
import { getSafeUiErrorMessage } from '../lib/authErrors';

interface Props {
  mess: MessWithRole;
  myMember: MessMember;
  members: MessMember[];
  rooms: MessRoom[];
  existingRequests: ExitRequestRecord[];
  userUid: string;
  onClose: () => void;
  onExitCompleted: () => void;
}

export const MemberExitRequestSheet: React.FC<Props> = ({
  mess,
  myMember,
  members,
  rooms,
  existingRequests,
  userUid,
  onClose,
  onExitCompleted,
}) => {
  const { lang, bi } = usePreferences();
  const isEn = lang === 'en';
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();

  const activeMembers = members.filter((m) => m.status === 'active');
  const activeManager = activeMembers.find(
    (m) => m.role === 'manager' && !m.isOffline && m.uid
  );
  const eligibility = evaluateMemberExitEligibility({
    member: myMember,
    activeMembersCount: activeMembers.length,
  });

  const activeReq =
    existingRequests.find(
      (r) =>
        r.memberUid === userUid && (r.status === 'pending' || r.status === 'returned')
    ) ?? null;

  const minLeaveDate = getDefaultExitLeaveDate(myMember.joinDate);
  const [leaveDate, setLeaveDate] = useState(
    activeReq?.leaveDate && activeReq.leaveDate >= minLeaveDate
      ? activeReq.leaveDate
      : minLeaveDate
  );
  const [reason, setReason] = useState(activeReq?.reason ?? '');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [preview, setPreview] = useState<ExitSettlementPreview | null>(null);

  const autoConfirmDays = mess.exitAutoConfirmDays ?? DEFAULT_EXIT_AUTO_CONFIRM_DAYS;
  const isEditing = !activeReq || activeReq.status === 'returned';

  // Run rule-validated auto-confirm check if viewer opens the sheet after deadline
  useEffect(() => {
    if (!isOnline || !activeReq || activeReq.status !== 'pending') return;
    void processDueExitAutoConfirms({
      messId: mess.id,
      messName: mess.name,
      inviteCode: mess.inviteCode,
      requests: [activeReq],
      members,
      rooms,
      monthStartDay: mess.monthStartDay,
      mealSettings: mess.mealSettings,
      actorUid: userUid,
      actorName: myMember.name,
      managerUid: activeManager?.uid ?? null,
    }).then((count) => {
      if (count > 0) {
        showToast(
          bi(
            'সময়সীমা পেরিয়ে যাওয়ায় আপনার বিদায় স্বয়ংক্রিয়ভাবে নিশ্চিত হয়েছে।',
            'Auto-confirm deadline passed; your exit has been confirmed.'
          )
        );
        onExitCompleted();
      }
    });
  }, [activeReq?.id, activeReq?.status, activeReq?.autoConfirmAtMs]);

  useEffect(() => {
    if (!eligibility.allowed || !isEditing) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);

    loadExitSettlementContext({
      messId: mess.id,
      member: myMember,
      members,
      rooms,
      monthStartDay: mess.monthStartDay,
      mealSettings: mess.mealSettings as MealSettings,
      leaveDate,
    })
      .then((res) => {
        if (!cancelled) setPreview(res.preview);
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            getSafeUiErrorMessage(
              err,
              bi(
                'চূড়ান্ত হিসাব লোড করা যায়নি। আবার চেষ্টা করুন।',
                'Could not load settlement calculation. Please try again.'
              ),
              lang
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
  }, [eligibility.allowed, isEditing, mess.id, myMember.id, leaveDate]);

  const handleCopyWhatsApp = async () => {
    const src = preview ?? activeReq;
    if (!src) return;
    const text = formatExitSettlementWhatsAppText({
      messName: mess.name,
      lang,
      settlement: {
        memberName: src.memberName,
        joinDate: src.joinDate,
        leaveDate: src.leaveDate,
        monthKey:
          'monthRange' in src ? src.monthRange.monthKey : src.monthKey,
        daysPresent: src.daysPresent,
        monthTotalDays: src.monthTotalDays,
        mealsUpToLeave: src.mealsUpToLeave,
        mealRateUpToToday: src.mealRateUpToToday ?? 0,
        mealCost: src.mealCost,
        fixedShare: src.fixedShare,
        finesTotal: src.finesTotal,
        depositsTotal: src.depositsTotal,
        ownBazarTotal: src.ownBazarTotal,
        ownFixedPaidTotal: src.ownFixedPaidTotal,
        carryForward: src.carryForward,
        monthlyNetBalance: src.monthlyNetBalance,
        advanceHeldBefore: src.advanceHeldBefore,
        advanceRefundDue: src.advanceRefundDue,
        finalNetAmount: src.finalNetAmount,
        status: 'confirmed',
      },
    });
    try {
      await navigator.clipboard.writeText(text);
      showToast(bi('হিসাবের কপি তৈরি হয়েছে ✓', 'Settlement slip copied ✓'));
    } catch {
      showToast(bi('কপি করা যায়নি', 'Could not copy'), 'error');
    }
  };

  const handleSubmit = async () => {
    if (!isOnline) {
      showToast(bi('ইন্টারনেট সংযোগ নেই', 'No internet connection'), 'error');
      return;
    }
    if (!preview || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      if (eligibility.closesMess) {
        await confirmLastMemberSelfExit({
          messId: mess.id,
          messName: mess.name,
          inviteCode: mess.inviteCode,
          member: myMember,
          members,
          rooms,
          monthStartDay: mess.monthStartDay,
          mealSettings: mess.mealSettings,
          leaveDate,
          reason,
        });
        showToast(
          bi(
            'মেসটি বন্ধ (আর্কাইভ) করা হয়েছে এবং আপনার বিদায় সম্পন্ন হয়েছে ✓',
            'Mess closed (archived) and your exit is complete ✓'
          )
        );
        onExitCompleted();
        return;
      }

      if (activeReq && activeReq.status === 'returned') {
        await resubmitReturnedExitRequest({
          messId: mess.id,
          requestId: activeReq.id,
          member: myMember,
          uid: userUid,
          preview,
          reason,
          autoConfirmDays,
          managerUid: activeManager?.uid ?? null,
        });
        showToast(bi('সংশোধিত অনুরোধ পাঠানো হয়েছে ✓', 'Revised exit request sent ✓'));
      } else {
        await createMemberExitRequest({
          messId: mess.id,
          messName: mess.name,
          member: myMember,
          uid: userUid,
          preview,
          reason,
          autoConfirmDays,
          managerUid: activeManager?.uid ?? null,
        });
        showToast(bi('বিদায় অনুরোধ পাঠানো হয়েছে ✓', 'Exit request sent ✓'));
      }
      onClose();
    } catch (err) {
      console.error('Exit request submit failed:', err);
      setErrorMsg(
        getSafeUiErrorMessage(
          err,
          bi(
            'অনুরোধ পাঠানো যায়নি। আবার চেষ্টা করুন।',
            'Could not send exit request. Please try again.'
          ),
          lang
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelRequest = async () => {
    if (!activeReq || submitting || !isOnline) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await cancelMemberExitRequest({
        messId: mess.id,
        requestId: activeReq.id,
        actorUid: userUid,
        actorName: myMember.name,
      });
      showToast(bi('অনুরোধ বাতিল করা হয়েছে', 'Exit request cancelled'));
      onClose();
    } catch (err) {
      setErrorMsg(
        getSafeUiErrorMessage(
          err,
          bi('বাতিল করা যায়নি। আবার চেষ্টা করুন।', 'Could not cancel request.'),
          lang
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const slipData = isEditing ? preview : activeReq;
  const dueBadge = slipData
    ? formatDueStatusBadgeText(slipData.finalNetAmount, lang)
    : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="member-exit-title"
    >
      <div className="w-full max-w-lg max-h-[92dvh] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E3E9E4] dark:border-[#24372D] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center shrink-0">
              <LogOut className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2
                id="member-exit-title"
                className="text-base sm:text-lg font-bold text-[#14201A] dark:text-[#F0F5F2] truncate"
              >
                {bi('বিদায় নিন', 'Leave Mess')}
              </h2>
              <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] truncate">
                {mess.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={bi('বন্ধ করুন', 'Close')}
            className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] dark:hover:bg-[#1C2D24] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Manager Handover Required Block */}
          {eligibility.reasonCode === 'manager_handover_required' && (
            <div className="rounded-2xl bg-[#FFFBEB] dark:bg-[#2E2514] border border-[#F59E0B]/30 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-bold text-[#92400E] dark:text-[#FCD34D]">
                    {bi('আগে ম্যানেজারের দায়িত্ব হস্তান্তর করুন', 'Hand over manager role first')}
                  </p>
                  <p className="text-xs sm:text-sm text-[#78350F] dark:text-[#FDE68A]">
                    {bi(eligibility.messageBn, eligibility.messageEn)}
                  </p>
                </div>
              </div>
              <Link
                to={`/app/members?mess=${mess.id}`}
                onClick={onClose}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                <ArrowRightLeft className="w-4 h-4" />
                <span>{bi('সদস্য তালিকায় গিয়ে হস্তান্তর করুন', 'Go to members to hand over')}</span>
              </Link>
            </div>
          )}

          {/* Last Member Closes Mess Warning */}
          {eligibility.closesMess && (
            <div className="rounded-2xl bg-[#FFF7ED] dark:bg-[#2E1E12] border border-[#F97316]/30 p-3.5 flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-[#F97316] shrink-0 mt-0.5" />
              <p className="text-xs sm:text-sm text-[#9A3412] dark:text-[#FDBA74] font-medium">
                {bi(eligibility.messageBn, eligibility.messageEn)}
              </p>
            </div>
          )}

          {/* Returned Request Banner */}
          {activeReq?.status === 'returned' && (
            <div className="rounded-2xl bg-[#FEF2F2] dark:bg-[#2A1717] border border-[#DC2626]/25 p-3.5 space-y-1">
              <div className="flex items-center gap-2 text-sm font-bold text-[#DC2626]">
                <RotateCcw className="w-4 h-4" />
                <span>{bi('ম্যানেজার সংশোধনের জন্য ফেরত পাঠিয়েছেন', 'Manager sent back for revision')}</span>
              </div>
              {activeReq.managerNote && (
                <p className="text-xs sm:text-sm text-[#7F1D1D] dark:text-[#FCA5A5]">
                  {bi('কারণ:', 'Reason:')} {activeReq.managerNote}
                </p>
              )}
            </div>
          )}

          {/* Pending Request Status Banner */}
          {activeReq?.status === 'pending' && (
            <div className="rounded-2xl bg-[#EAF4EE] dark:bg-[#172B21] border border-[#0B5D3B]/25 p-3.5 space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                <Clock className="w-4 h-4" />
                <span>{getExitRequestStatusLabel('pending', lang)}</span>
              </div>
              <p className="text-xs text-[#14201A] dark:text-[#D1E2D8] tabular-nums">
                {getRemainingAutoConfirmLabel(activeReq.autoConfirmAtMs, lang)}
              </p>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] font-medium"
            >
              {errorMsg}
            </div>
          )}

          {/* Leave Date & Optional Reason Form */}
          {eligibility.allowed && isEditing && (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="exit-leave-date"
                  className="block text-sm font-semibold text-[#14201A] dark:text-[#F0F5F2] mb-1.5"
                >
                  {bi('মেস ছাড়ার তারিখ', 'Leave date')}
                </label>
                <div className="relative">
                  <Calendar className="w-4 h-4 text-[#5B6B62] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="exit-leave-date"
                    type="date"
                    min={minLeaveDate > getTodayDhakaYMD() ? minLeaveDate : getTodayDhakaYMD()}
                    value={leaveDate}
                    onChange={(e) => setLeaveDate(e.target.value)}
                    disabled={submitting}
                    className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372D] text-[#14201A] dark:text-[#F0F5F2] text-sm font-semibold tabular-nums focus:outline-none focus:border-[#0B5D3B]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="exit-reason"
                  className="block text-sm font-semibold text-[#14201A] dark:text-[#F0F5F2] mb-1.5"
                >
                  {bi('কারণ (ঐচ্ছিক)', 'Reason (optional)')}
                </label>
                <textarea
                  id="exit-reason"
                  rows={2}
                  maxLength={300}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  disabled={submitting}
                  placeholder={bi('যেমন: বাসা পরিবর্তন / চাকরি বদল', 'e.g. Moving out / job change')}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372D] text-[#14201A] dark:text-[#F0F5F2] text-sm focus:outline-none focus:border-[#0B5D3B] resize-none"
                />
              </div>

              {!eligibility.closesMess && (
                <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                  {bi(
                    `ম্যানেজার ${autoConfirmDays} দিনের মধ্যে সিদ্ধান্ত না নিলে বিদায় স্বয়ংক্রিয়ভাবে নিশ্চিত হয়ে যাবে।`,
                    `If the manager does not act within ${autoConfirmDays} days, your exit will auto-confirm.`
                  )}
                </p>
              )}
            </div>
          )}

          {/* Settlement Slip Preview (Reusing Prompt 28 exact values) */}
          {eligibility.allowed && loading && (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-[#5B6B62]">
              <Loader2 className="w-6 h-6 animate-spin text-[#0B5D3B]" />
              <span className="text-xs font-medium">
                {bi('চূড়ান্ত হিসাব তৈরি হচ্ছে...', 'Calculating settlement slip...')}
              </span>
            </div>
          )}

          {eligibility.allowed && !loading && slipData && (
            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372D] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                    {bi('চূড়ান্ত হিসাবের স্লিপ', 'Final Settlement Slip')}
                  </h3>
                  <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums">
                    {formatDisplayDate(slipData.joinDate, lang)} →{' '}
                    {formatDisplayDate(slipData.leaveDate, lang)} •{' '}
                    {formatMonthYearLabel(
                      'monthRange' in slipData
                        ? slipData.monthRange.monthKey
                        : slipData.monthKey,
                      lang
                    )}
                  </p>
                </div>
                {dueBadge && (
                  <span
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold shrink-0 ${
                      dueBadge.isDue
                        ? 'bg-[#FEF2F2] text-[#DC2626] border border-[#DC2626]/20'
                        : 'bg-[#EAF4EE] text-[#15803D] border border-[#15803D]/20'
                    }`}
                  >
                    {dueBadge.text}
                  </span>
                )}
              </div>

              <div className="space-y-1.5 text-sm border-t border-[#E3E9E4] dark:border-[#24372D] pt-2.5 tabular-nums">
                <div className="flex justify-between gap-2">
                  <span className="text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi(
                      `মিল (${slipData.mealsUpToLeave} × ৳${(slipData.mealRateUpToToday ?? 0).toFixed(2)})`,
                      `Meals (${slipData.mealsUpToLeave} × ৳${(slipData.mealRateUpToToday ?? 0).toFixed(2)})`
                    )}
                  </span>
                  <span className="font-semibold text-[#14201A] dark:text-[#F0F5F2]">
                    {formatTaka(slipData.mealCost)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('ফিক্সড খরচ (প্রো-রাটা)', 'Fixed share (pro-rata)')}
                  </span>
                  <span className="font-semibold text-[#14201A] dark:text-[#F0F5F2]">
                    {formatTaka(slipData.fixedShare)}
                  </span>
                </div>
                {slipData.finesTotal > 0 && (
                  <div className="flex justify-between gap-2">
                    <span className="text-[#5B6B62] dark:text-[#9CB0A5]">
                      {bi('জরিমানা', 'Fines')}
                    </span>
                    <span className="font-semibold text-[#DC2626]">
                      {formatTaka(slipData.finesTotal)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('জমা + নিজ পকেট খরচ', 'Deposits + own-pocket credit')}
                  </span>
                  <span className="font-semibold text-[#15803D]">
                    −{formatTaka(slipData.depositsTotal + slipData.ownBazarTotal + slipData.ownFixedPaidTotal)}
                  </span>
                </div>
                {slipData.carryForward !== 0 && (
                  <div className="flex justify-between gap-2">
                    <span className="text-[#5B6B62] dark:text-[#9CB0A5]">
                      {bi('পূর্বের জের', 'Carry-forward')}
                    </span>
                    <span className="font-semibold text-[#14201A] dark:text-[#F0F5F2]">
                      {slipData.carryForward >= 0 ? '+' : '−'}
                      {formatTaka(Math.abs(slipData.carryForward))}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2 pt-1.5 border-t border-dashed border-[#CBD5CF] dark:border-[#2E4639] font-semibold">
                  <span className="text-[#14201A] dark:text-[#F0F5F2]">
                    {bi('মাসের নিট', 'Monthly net')}
                  </span>
                  <span
                    className={
                      slipData.monthlyNetBalance >= 0
                        ? 'text-[#15803D]'
                        : 'text-[#DC2626]'
                    }
                  >
                    {slipData.monthlyNetBalance >= 0
                      ? bi('পাবে ', 'Receives ')
                      : bi('দিবে ', 'Owes ')}
                    {formatTaka(Math.abs(slipData.monthlyNetBalance))}
                  </span>
                </div>
              </div>

              {/* Advance held strictly on its own line (হিসাবের বাইরে) */}
              <div className="rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-3 space-y-1 tabular-nums">
                <div className="flex justify-between text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                  <span>{bi('অগ্রিম জামানত ফেরত (হিসাবের বাইরে)', 'Advance refund (outside Hisab)')}</span>
                  <span className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                    +{formatTaka(slipData.advanceRefundDue)}
                  </span>
                </div>
                <div className="flex justify-between items-baseline pt-1 border-t border-[#E3E9E4] dark:border-[#24372D]">
                  <span className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                    {slipData.finalNetAmount >= 0
                      ? bi('চূড়ান্ত ফেরত পাবে', 'Final refund due')
                      : bi('চূড়ান্ত বাকি থাকবে', 'Final due balance')}
                  </span>
                  <span
                    className={`text-lg font-extrabold ${
                      slipData.finalNetAmount >= 0
                        ? 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                        : 'text-[#DC2626]'
                    }`}
                  >
                    {formatTaka(Math.abs(slipData.finalNetAmount))}
                  </span>
                </div>
              </div>

              {slipData.finalNetAmount < 0 && (
                <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
                  {bi(
                    'বাকি টাকা থাকলেও আপনি মেস ছাড়তে পারবেন। "বাকি আছে" শুধু আপনার ও ম্যানেজারের রেকর্ডে থাকবে।',
                    'Unpaid due never blocks leaving. It is recorded privately between you and the manager only.'
                  )}
                </p>
              )}

              <button
                type="button"
                onClick={() => void handleCopyWhatsApp()}
                className="w-full min-h-[40px] rounded-xl border border-[#E3E9E4] dark:border-[#24372D] bg-white dark:bg-[#131F19] hover:bg-[#EAF4EE]/60 text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{bi('হিসাবের স্লিপ কপি করুন (WhatsApp)', 'Copy slip (WhatsApp text)')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        {eligibility.allowed && (
          <div className="px-5 py-4 border-t border-[#E3E9E4] dark:border-[#24372D] bg-white dark:bg-[#131F19] flex flex-col sm:flex-row gap-2.5 shrink-0">
            {activeReq?.status === 'pending' ? (
              <>
                <button
                  type="button"
                  disabled={submitting || !isOnline}
                  onClick={() => void handleCancelRequest()}
                  className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#DC2626]/30 text-[#DC2626] hover:bg-[#FEF2F2] font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{bi('অনুরোধ বাতিল করুন', 'Cancel request')}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-sm cursor-pointer"
                >
                  {bi('ঠিক আছে', 'Done')}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="sm:w-28 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372D] text-[#14201A] dark:text-[#F0F5F2] font-semibold text-sm cursor-pointer"
                >
                  {bi('বাতিল', 'Cancel')}
                </button>
                <button
                  type="button"
                  disabled={submitting || loading || !preview || !isOnline}
                  onClick={() => void handleSubmit()}
                  className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-55 cursor-pointer"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>
                    {eligibility.closesMess
                      ? bi('বিদায় নিন ও মেস বন্ধ করুন', 'Leave & Close Mess')
                      : activeReq?.status === 'returned'
                        ? bi('সংশোধন করে আবার পাঠান', 'Resubmit exit request')
                        : bi(
                            isEn ? 'Send exit request' : 'বিদায় অনুরোধ পাঠান',
                            'Send exit request'
                          )}
                  </span>
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
