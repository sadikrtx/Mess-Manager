import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Minus,
  Plus,
  Send,
  Users,
  X,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useToast } from '../contexts/ToastContext';
import { addDaysYMD, formatDisplayDate } from '../lib/dateUtils';
import {
  getEnabledMeals,
  MAX_FUTURE_MEAL_DAYS,
  MAX_GUESTS_PER_MEAL,
  MEAL_LABELS,
  type MealEntry,
  type MealSettings,
  type MealType,
} from '../lib/mealEngine';
import {
  evaluateMealRequestApprovalPolicy,
  getMealRequestTypeLabel,
  isRangeRequestType,
  MEAL_REQUEST_CONSTRAINTS,
  validateMealRequestInput,
  type MealRequest,
  type MealRequestType,
} from '../lib/mealRequestEngine';
import { submitMealRequest } from '../lib/mealRequestService';
import type { MessMember } from '../lib/messService';
import type { MonthRecord } from '../lib/monthCloseEngine';

interface MealRequestSheetProps {
  open: boolean;
  messId: string;
  actorUid: string;
  actorName: string;
  isManager: boolean;
  actorRole?: 'manager' | 'member';
  todayYMD: string;
  nowHHMM: string;
  defaultDateYMD: string;
  defaultType?: MealRequestType;
  defaultMeals?: MealType[];
  members: MessMember[];
  myMember: MessMember | null;
  settings: MealSettings;
  monthStartDay: number;
  monthsByKey: ReadonlyMap<string, MonthRecord>;
  onSubmitted: (result: {
    request: MealRequest;
    writtenEntries: MealEntry[];
    autoApproved: boolean;
  }) => void;
  onClose: () => void;
}

const ALL_TYPES: MealRequestType[] = ['on', 'off', 'guest', 'range_on', 'range_off'];

export const MealRequestSheet: React.FC<MealRequestSheetProps> = ({
  open,
  messId,
  actorUid,
  actorName,
  isManager,
  actorRole,
  todayYMD,
  nowHHMM,
  defaultDateYMD,
  defaultType = 'off',
  defaultMeals,
  members,
  myMember,
  settings,
  monthStartDay,
  monthsByKey,
  onSubmitted,
  onClose,
}) => {
  const { lang, t, bi } = usePreferences();
  const isOnline = useOnlineStatus();
  const { showToast } = useToast();

  const enabledMeals = useMemo(() => getEnabledMeals(settings), [settings]);

  // Only active app members can receive meal requests (offline members are edited directly on board by manager)
  const appMembers = useMemo(() => {
    const activeApp = members.filter((m) => m.status === 'active' && !m.isOffline);
    activeApp.sort((a, b) => {
      if (myMember && a.id === myMember.id) return -1;
      if (myMember && b.id === myMember.id) return 1;
      return a.name.localeCompare(b.name);
    });
    return activeApp;
  }, [members, myMember]);

  const hasOfflineMembers = useMemo(
    () => members.some((m) => m.status === 'active' && m.isOffline),
    [members]
  );

  const [reqType, setReqType] = useState<MealRequestType>(defaultType);
  const [targetMemberId, setTargetMemberId] = useState<string>(
    myMember?.id ?? appMembers[0]?.id ?? ''
  );
  const [startDate, setStartDate] = useState<string>(defaultDateYMD || todayYMD);
  const [endDate, setEndDate] = useState<string>(
    addDaysYMD(defaultDateYMD || todayYMD, 2)
  );
  const [selectedMeals, setSelectedMeals] = useState<Record<MealType, boolean>>({
    breakfast: settings.breakfastEnabled,
    lunch: true,
    dinner: true,
  });
  const [guestCount, setGuestCount] = useState<number>(1);
  const [reason, setReason] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const baseDate = defaultDateYMD || todayYMD;
    setReqType(defaultType);
    setTargetMemberId(myMember?.id ?? appMembers[0]?.id ?? '');
    setStartDate(baseDate);
    setEndDate(addDaysYMD(baseDate, 2));
    if (defaultMeals && defaultMeals.length > 0) {
      setSelectedMeals({
        breakfast: defaultMeals.includes('breakfast') && settings.breakfastEnabled,
        lunch: defaultMeals.includes('lunch'),
        dinner: defaultMeals.includes('dinner'),
      });
    } else {
      setSelectedMeals({
        breakfast: false,
        lunch: true,
        dinner: true,
      });
    }
    setGuestCount(1);
    setReason('');
    setErrorMsg(null);
  }, [
    open,
    defaultDateYMD,
    defaultType,
    defaultMeals,
    todayYMD,
    myMember?.id,
    appMembers,
    settings.breakfastEnabled,
  ]);

  const targetMember = useMemo(
    () => appMembers.find((m) => m.id === targetMemberId) ?? myMember ?? null,
    [appMembers, targetMemberId, myMember]
  );

  const activeMealList = useMemo<MealType[]>(
    () => enabledMeals.filter((m) => selectedMeals[m]),
    [enabledMeals, selectedMeals]
  );

  const validation = useMemo(() => {
    if (!targetMember) {
      return {
        ok: false,
        errorBn: 'সদস্য নির্বাচন করুন।',
        errorEn: 'Select a member.',
        dates: [] as string[],
        eligibleDates: [] as string[],
      };
    }
    return validateMealRequestInput({
      type: reqType,
      startDate,
      endDate: isRangeRequestType(reqType) ? endDate : startDate,
      meals: activeMealList,
      guestCount: reqType === 'guest' ? guestCount : 0,
      targetMember,
      isManager,
      settings,
      monthStartDay,
      monthsByKey,
      todayYMD,
    });
  }, [
    targetMember,
    reqType,
    startDate,
    endDate,
    activeMealList,
    guestCount,
    isManager,
    settings,
    monthStartDay,
    monthsByKey,
    todayYMD,
  ]);

  const approvalPolicy = useMemo(() => {
    if (!targetMember || !myMember) return null;
    return evaluateMealRequestApprovalPolicy({
      type: reqType,
      startDate,
      endDate: isRangeRequestType(reqType) ? endDate : startDate,
      meals: activeMealList,
      guestCount: reqType === 'guest' ? guestCount : 0,
      targetMemberId: targetMember.id,
      requesterMemberId: myMember.id,
      isManager,
      settings,
      clock: { todayYMD, nowHHMM },
    });
  }, [
    targetMember,
    myMember,
    reqType,
    startDate,
    endDate,
    activeMealList,
    guestCount,
    isManager,
    settings,
    todayYMD,
    nowHHMM,
  ]);

  if (!open) return null;

  const isRange = isRangeRequestType(reqType);
  const maxFutureYMD = addDaysYMD(todayYMD, MAX_FUTURE_MEAL_DAYS);
  const minDateYMD =
    isManager || settings.allowPastDateRequests ? undefined : todayYMD;

  const mealLabelFull = (meal: MealType) => {
    if (lang === 'en') {
      return meal === 'breakfast' ? 'Breakfast' : meal === 'lunch' ? 'Lunch' : 'Dinner';
    }
    return MEAL_LABELS[meal].full;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!isOnline) {
      setErrorMsg(t('common.offlineDisabled'));
      return;
    }
    if (!targetMember || !myMember) {
      setErrorMsg(bi('সদস্যের তথ্য পাওয়া যায়নি।', 'Member info missing.'));
      return;
    }
    if (!validation.ok) {
      setErrorMsg(
        lang === 'en'
          ? validation.errorEn ?? 'Invalid request details.'
          : validation.errorBn ?? 'অনুরোধের তথ্য সঠিক নয়।'
      );
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const result = await submitMealRequest({
        messId,
        type: reqType,
        startDate,
        endDate: isRange ? endDate : startDate,
        meals: activeMealList,
        guestCount: reqType === 'guest' ? guestCount : 0,
        reason: reason.trim() || null,
        targetMember,
        requesterMemberId: myMember.id,
        requesterUid: actorUid,
        requesterName: actorName,
        isManager,
        actorRole,
        members,
        settings,
        monthStartDay,
        monthsByKey,
        clock: { todayYMD, nowHHMM },
      });

      showToast(
        result.autoApproved
          ? bi(
              'মিল অনুরোধ সাথে সাথে অনুমোদিত ও আপডেট হয়েছে ✓',
              'Meal request auto-approved and applied ✓'
            )
          : bi(
              'মিল অনুরোধ পাঠানো হয়েছে — ম্যানেজার দেখলে অনুমোদন হবে',
              'Meal request sent for manager approval'
            )
      );
      onSubmitted(result);
      onClose();
    } catch (err) {
      console.error('Submit meal request failed:', err);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : bi('অনুরোধ পাঠানো যায়নি। আবার চেষ্টা করুন।', 'Could not send request.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={bi('মিল অনুরোধ', 'Meal request')}
      className="fixed inset-0 z-50 bg-black/45 px-0 sm:px-4 flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#E3E9E4]">
          <div>
            <h2 className="text-lg font-bold text-[#14201A]">
              {bi('মিল অনুরোধ করুন', 'Request meal change')}
            </h2>
            <p className="text-xs text-[#5B6B62]">
              {bi(
                'সময় শেষে বা অন্য সদস্যের জন্য মিল বদলানো ও অতিথি মিল',
                'Change meals after cutoff, add guests, or request for a member'
              )}
            </p>
          </div>
          <button
            type="button"
            aria-label={t('common.close')}
            onClick={onClose}
            className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Request Type Pills */}
          <div className="space-y-2">
            <span className="block text-sm font-bold text-[#14201A]">
              {bi('অনুরোধের ধরন', 'Request type')}
            </span>
            <div className="flex flex-wrap gap-2">
              {ALL_TYPES.map((tKey) => {
                const active = reqType === tKey;
                return (
                  <button
                    key={tKey}
                    type="button"
                    onClick={() => {
                      setReqType(tKey);
                      setErrorMsg(null);
                    }}
                    className={`min-h-[42px] px-3.5 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0B5D3B] text-white'
                        : 'bg-[#F7F8F5] border border-[#E3E9E4] text-[#14201A] hover:bg-[#EAF4EE]'
                    }`}
                  >
                    {getMealRequestTypeLabel(tKey, lang, guestCount)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Target Member (active app members only) */}
          {appMembers.length > 1 && (
            <div className="space-y-1.5">
              <label
                htmlFor="req-target-member"
                className="flex items-center gap-1.5 text-sm font-bold text-[#14201A]"
              >
                <Users className="w-4 h-4 text-[#0B5D3B]" />
                <span>{bi('কার জন্য', 'For member')}</span>
              </label>
              <select
                id="req-target-member"
                value={targetMemberId}
                onChange={(e) => setTargetMemberId(e.target.value)}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
              >
                {appMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {myMember && m.id === myMember.id
                      ? ` (${bi('আমি', 'Me')})`
                      : ''}
                  </option>
                ))}
              </select>
              {hasOfflineMembers && (
                <p className="text-[11px] font-medium text-[#5B6B62]">
                  {bi(
                    'অফলাইন সদস্যদের মিল ম্যানেজার সরাসরি বোর্ড থেকে পরিবর্তন করেন।',
                    'Offline members are updated directly by the manager on the meal board.'
                  )}
                </p>
              )}
            </div>
          )}

          {/* Date or Date Range */}
          <div className={`grid gap-3 ${isRange ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
            <div>
              <label
                htmlFor="req-start-date"
                className="block text-sm font-bold text-[#14201A] mb-1.5"
              >
                {isRange ? bi('শুরুর তারিখ', 'From date') : bi('তারিখ', 'Date')}
              </label>
              <input
                id="req-start-date"
                type="date"
                required
                min={minDateYMD}
                max={maxFutureYMD}
                value={startDate}
                onChange={(e) => {
                  const next = e.target.value;
                  setStartDate(next);
                  if (endDate < next) setEndDate(next);
                }}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] tabular-nums focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            {isRange && (
              <div>
                <label
                  htmlFor="req-end-date"
                  className="block text-sm font-bold text-[#14201A] mb-1.5"
                >
                  {bi('শেষের তারিখ', 'To date')}
                </label>
                <input
                  id="req-end-date"
                  type="date"
                  required
                  min={startDate}
                  max={maxFutureYMD}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] tabular-nums focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>
            )}
          </div>

          {/* Multi-select Meal Slots (বেলা) */}
          <div className="space-y-2">
            <span className="block text-sm font-bold text-[#14201A]">
              {bi('কোন বেলা', 'Meal slots')}
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {enabledMeals.map((meal) => {
                const checked = selectedMeals[meal];
                return (
                  <button
                    key={meal}
                    type="button"
                    onClick={() =>
                      setSelectedMeals((prev) => ({
                        ...prev,
                        [meal]: !prev[meal],
                      }))
                    }
                    className={`min-h-[46px] px-3 rounded-xl border text-sm font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      checked
                        ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#0B5D3B]'
                        : 'bg-[#F7F8F5] border-[#E3E9E4] text-[#5B6B62]'
                    }`}
                  >
                    <span>{mealLabelFull(meal)}</span>
                    {checked && <span>✓</span>}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Guest Count Stepper when type === 'guest' */}
          {reqType === 'guest' && (
            <div className="rounded-xl bg-[#FFF7ED]/70 border border-[#F97316]/25 p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-[#14201A]">
                  {bi('অতিথি সংখ্যা', 'Guest count')}
                </div>
                <div className="text-xs text-[#5B6B62]">
                  {bi('প্রতি নির্বাচিত বেলায় যোগ হবে', 'Added per selected slot')}
                </div>
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#E3E9E4] p-1">
                <button
                  type="button"
                  disabled={guestCount <= 1}
                  onClick={() => setGuestCount((g) => Math.max(1, g - 1))}
                  className="w-10 h-10 rounded-lg bg-[#F7F8F5] text-[#14201A] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-8 text-center text-base font-bold tabular-nums text-[#14201A]">
                  {guestCount}
                </span>
                <button
                  type="button"
                  disabled={guestCount >= MAX_GUESTS_PER_MEAL}
                  onClick={() =>
                    setGuestCount((g) => Math.min(MAX_GUESTS_PER_MEAL, g + 1))
                  }
                  className="w-10 h-10 rounded-lg bg-[#F7F8F5] text-[#14201A] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Optional Reason */}
          <div>
            <label
              htmlFor="req-reason"
              className="block text-sm font-bold text-[#14201A] mb-1.5"
            >
              {bi('কারণ (ঐচ্ছিক)', 'Reason (optional)')}
            </label>
            <input
              id="req-reason"
              type="text"
              maxLength={MEAL_REQUEST_CONSTRAINTS.REASON_MAX}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={bi(
                'যেমন: বাইরে খাব / বন্ধু আসবে',
                'e.g. Eating out / friend visiting'
              )}
              className="w-full min-h-[46px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
            />
          </div>

          {/* Live Policy Preview / Validation Feedback */}
          {!validation.ok ? (
            <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-[#DC2626] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {lang === 'en' ? validation.errorEn : validation.errorBn}
              </span>
            </div>
          ) : approvalPolicy ? (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-medium flex items-start gap-2 ${
                approvalPolicy.autoApprove
                  ? 'bg-[#EAF4EE]/80 border-[#0B5D3B]/20 text-[#063D27]'
                  : 'bg-[#FFFBEB] border-[#D97706]/25 text-[#92400E]'
              }`}
            >
              {approvalPolicy.autoApprove ? (
                <CheckCircle2 className="w-4 h-4 text-[#0B5D3B] shrink-0 mt-0.5" />
              ) : (
                <Clock className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
              )}
              <span>
                {approvalPolicy.autoApprove
                  ? bi(
                      `সরাসরি অনুমোদিত হয়ে ${formatDisplayDate(startDate, lang)}${isRange ? ` – ${formatDisplayDate(endDate, lang)}` : ''}-এর মিল আপডেট হবে।`,
                      `Will auto-approve and update meals immediately (${validation.eligibleDates.length} day${validation.eligibleDates.length > 1 ? 's' : ''}).`
                    )
                  : bi(
                      'এটি ম্যানেজারের ইনবক্সে যাবে — অনুমোদিত না হওয়া পর্যন্ত মিল সংখ্যা বদলাবে না।',
                      'Sent to manager inbox — meal counts will not change until approved.'
                    )}
              </span>
            </div>
          ) : null}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 px-3.5 py-2.5 text-sm font-medium text-[#DC2626]"
            >
              {errorMsg}
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="submit"
              disabled={submitting || !isOnline || !validation.ok}
              title={!isOnline ? t('common.offlineDisabled') : undefined}
              className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>
                {approvalPolicy?.autoApprove
                  ? bi('নিশ্চিত করুন', 'Confirm change')
                  : bi('অনুরোধ পাঠান', 'Send request')}
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="flex-1 min-h-[48px] px-5 rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
            >
              {t('common.cancel')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
