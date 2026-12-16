import React, { useEffect, useState } from 'react';
import { AlertCircle, CalendarRange, Loader2, X } from 'lucide-react';
import { addDaysYMD, diffDaysYMD, formatDisplayDate, getMessMonthRange, isValidYMD } from '../lib/dateUtils';
import {
  getEnabledMeals,
  MAX_FUTURE_MEAL_DAYS,
  MEAL_LABELS,
  mealEntryKey,
  type MealEntry,
  type MealSettings,
  type MealType,
} from '../lib/mealEngine';
import {
  buildMealRangePlan,
  commitMealRangePlan,
  fetchMealsForRange,
  type RangeChangePlan,
} from '../lib/mealService';
import type { MessMember } from '../lib/messService';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { appendAuditLog } from '../lib/auditService';
import { getLockedMonthToast } from '../lib/monthCloseEngine';
import { notifyManagerMealRangeChanged } from '../lib/notificationService';

interface MealRangeSheetProps {
  open: boolean;
  messId: string;
  actorUid: string;
  isManager: boolean;
  actorRole?: 'manager' | 'member';
  todayYMD: string;
  members: MessMember[];
  myMember: MessMember | null;
  settings: MealSettings;
  onApplied: (entries: MealEntry[], daysCount: number, turnOn: boolean) => void;
  onClose: () => void;
}

export const MealRangeSheet: React.FC<MealRangeSheetProps> = ({
  open,
  messId,
  actorUid,
  isManager,
  actorRole,
  todayYMD,
  members,
  myMember,
  settings,
  onApplied,
  onClose,
}) => {
  const { user, profile } = useAuth();
  const { selectedMess, monthsByKey } = useMess();
  const { lang, t, bi } = usePreferences();
  const monthStartDay = selectedMess?.monthStartDay ?? 1;
  const maxFutureYMD = addDaysYMD(todayYMD, MAX_FUTURE_MEAL_DAYS);
  const enabledMeals = getEnabledMeals(settings);

  const [targetMemberId, setTargetMemberId] = useState<string>(myMember?.id ?? '');
  const [fromDate, setFromDate] = useState<string>(addDaysYMD(todayYMD, 1));
  const [toDate, setToDate] = useState<string>(addDaysYMD(todayYMD, 5));
  const [selectedMeals, setSelectedMeals] = useState<Record<MealType, boolean>>({
    breakfast: true,
    lunch: true,
    dinner: true,
  });
  const [turnOn, setTurnOn] = useState<boolean>(false);

  const [error, setError] = useState<string | null>(null);
  const [planning, setPlanning] = useState(false);
  const [pendingPlan, setPendingPlan] = useState<RangeChangePlan | null>(null);
  const [committing, setCommitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTargetMemberId(myMember?.id ?? members[0]?.id ?? '');
    setFromDate(addDaysYMD(todayYMD, 1));
    setToDate(addDaysYMD(todayYMD, 5));
    setSelectedMeals({
      breakfast: settings.breakfastEnabled,
      lunch: true,
      dinner: true,
    });
    setTurnOn(false);
    setError(null);
    setPendingPlan(null);
  }, [open, myMember?.id, members, todayYMD, settings.breakfastEnabled]);

  if (!open) return null;

  const targetMember =
    members.find((m) => m.id === targetMemberId) ?? myMember ?? null;

  const toggleMealCheckbox = (meal: MealType) => {
    setSelectedMeals((prev) => ({ ...prev, [meal]: !prev[meal] }));
    setPendingPlan(null);
    setError(null);
  };

  const mealLabelFull = (meal: MealType): string => {
    if (lang === 'en') {
      return meal === 'breakfast' ? 'Breakfast' : meal === 'lunch' ? 'Lunch' : 'Dinner';
    }
    return MEAL_LABELS[meal].full;
  };

  const handlePreparePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (planning || committing || !targetMember) return;

    if (!isValidYMD(fromDate) || !isValidYMD(toDate)) {
      setError(bi('সঠিক তারিখ দিন।', 'Please enter valid dates.'));
      return;
    }
    if (fromDate > toDate) {
      setError(bi('শেষ তারিখ শুরুর তারিখের আগে হতে পারে না।', 'End date cannot be before start date.'));
      return;
    }
    const spanDays = diffDaysYMD(fromDate, toDate) + 1;
    if (spanDays > 62) {
      setError(bi('একবারে সর্বোচ্চ 62 দিনের মিল বদলানো যাবে।', 'You can change up to 62 days at once.'));
      return;
    }
    if (!isManager && (fromDate < todayYMD || toDate > maxFutureYMD)) {
      setError(bi('আজ থেকে আগামী 30 দিনের মধ্যে তারিখ বাছুন।', 'Pick dates within the next 30 days.'));
      return;
    }

    const anyMealChecked = enabledMeals.some((m) => selectedMeals[m]);
    if (!anyMealChecked) {
      setError(bi('অন্তত একটি বেলা বাছুন।', 'Select at least one meal.'));
      return;
    }

    setPlanning(true);
    setError(null);
    try {
      const existing = await fetchMealsForRange(messId, fromDate, toDate, settings);
      const map = new Map<string, MealEntry>();
      for (const item of existing) {
        map.set(mealEntryKey(item.date, item.memberId), item);
      }

      const plan = buildMealRangePlan({
        member: targetMember,
        fromDate,
        toDate,
        selectedMeals,
        turnOn,
        isManager,
        settings,
        existingEntries: map,
        actorUid,
      });

      if (plan.targetDates.length === 0) {
        setError(bi('এই তারিখগুলোতে কোনো পরিবর্তনযোগ্য মিল নেই।', 'No editable meals found in these dates.'));
        setPendingPlan(null);
        return;
      }

      const touchesClosedMonth = plan.targetDates.some((d) => {
        const mk = getMessMonthRange(d, monthStartDay).monthKey;
        return monthsByKey.get(mk)?.status === 'closed';
      });
      if (touchesClosedMonth) {
        setError(getLockedMonthToast(lang));
        setPendingPlan(null);
        return;
      }

      setPendingPlan(plan);
    } catch (err) {
      console.error('Failed to prepare meal range:', err);
      setError(bi('তথ্য যাচাই করা যায়নি। আবার চেষ্টা করুন।', 'Could not verify dates. Please try again.'));
    } finally {
      setPlanning(false);
    }
  };

  const handleConfirmCommit = async () => {
    if (!pendingPlan || committing) return;

    const touchesClosedMonth = pendingPlan.targetDates.some((d) => {
      const mk = getMessMonthRange(d, monthStartDay).monthKey;
      return monthsByKey.get(mk)?.status === 'closed';
    });
    if (touchesClosedMonth) {
      setError(getLockedMonthToast(lang));
      setPendingPlan(null);
      return;
    }

    setCommitting(true);
    setError(null);
    try {
      await commitMealRangePlan(messId, pendingPlan.entriesToWrite);

      const firstDate = pendingPlan.targetDates[0];
      const lastDate = pendingPlan.targetDates[pendingPlan.targetDates.length - 1];
      const firstMonthKey = firstDate
        ? getMessMonthRange(firstDate, monthStartDay).monthKey
        : null;
      const mealNames = enabledMeals
        .filter((m) => selectedMeals[m])
        .map((m) => MEAL_LABELS[m].full)
        .join(', ');
      const actorName =
        profile?.name ||
        user?.displayName ||
        myMember?.name ||
        (isManager ? 'ম্যানেজার' : 'সদস্য');
      const targetName = targetMember?.name ?? 'সদস্য';

      const resolvedActorRole: 'manager' | 'member' =
        actorRole ?? (isManager ? 'manager' : 'member');
      const helperPrefix =
        isManager && resolvedActorRole === 'member' ? '[সহকারী] ' : '';

      void appendAuditLog(messId, {
        actorUid,
        actorName,
        actorRole: resolvedActorRole,
        type: 'meal',
        monthKey: firstMonthKey,
        memberId: targetMember?.id ?? null,
        text: `${helperPrefix}${targetName}-এর ${pendingPlan.targetDates.length} দিনের (${formatDisplayDate(firstDate)} – ${formatDisplayDate(lastDate)}) ${mealNames} মিল ${turnOn ? 'চালু' : 'বন্ধ'} করেছেন`,
        before: null,
        after: `${pendingPlan.targetDates.length} দিন · ${turnOn ? 'চালু' : 'বন্ধ'}`,
      });

      if (
        isManager &&
        targetMember &&
        !targetMember.isOffline &&
        targetMember.uid &&
        targetMember.uid !== actorUid
      ) {
        void notifyManagerMealRangeChanged({
          messId,
          recipientUid: targetMember.uid,
          actorUid,
          fromLabel: formatDisplayDate(firstDate),
          toLabel: formatDisplayDate(lastDate),
          dayCount: pendingPlan.targetDates.length,
          turnedOn: turnOn,
        });
      }

      onApplied(pendingPlan.entriesToWrite, pendingPlan.targetDates.length, turnOn);
      onClose();
    } catch (err) {
      console.error('Commit meal range failed:', err);
      setError(bi('মিল সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।', 'Could not save meals. Please try again.'));
    } finally {
      setCommitting(false);
    }
  };

  const busy = planning || committing;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={bi('একসাথে বন্ধ বা চালু', 'Bulk meal update')}
      className="fixed inset-0 z-50 bg-black/45 px-4 flex items-end sm:items-center justify-center"
      onClick={() => !busy && onClose()}
    >
      <div
        className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 max-h-[90dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E3E9E4]">
          <div className="flex items-center gap-2">
            <CalendarRange className="w-5 h-5 text-[#0B5D3B]" />
            <h2 className="text-lg font-bold text-[#14201A]">
              {bi('একসাথে বন্ধ/চালু', 'Bulk ON / OFF')}
            </h2>
          </div>
          <button
            type="button"
            aria-label={t('common.close')}
            disabled={busy}
            onClick={onClose}
            className="w-9 h-9 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] font-medium flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {pendingPlan ? (
          <div className="mt-5 space-y-5">
            <div className="rounded-2xl bg-[#F7F8F5] border border-[#E3E9E4] p-5 text-center">
              <p className="text-lg font-bold text-[#14201A] leading-snug tabular-nums">
                {bi(
                  `${pendingPlan.targetDates.length} দিনের মিল ${turnOn ? 'চালু' : 'বন্ধ'} হবে। ঠিক আছে?`,
                  `Turn ${turnOn ? 'ON' : 'OFF'} meals for ${pendingPlan.targetDates.length} days?`
                )}
              </p>
              {isManager && targetMember && (
                <p className="mt-1.5 text-sm font-semibold text-[#5B6B62]">
                  {bi('সদস্য', 'Member')}: {targetMember.name}
                </p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={committing}
                onClick={() => void handleConfirmCommit()}
                className={`flex-1 min-h-[48px] px-4 rounded-xl text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer ${
                  turnOn
                    ? 'bg-[#0B5D3B] hover:bg-[#063D27]'
                    : 'bg-[#F97316] hover:bg-[#EA580C]'
                }`}
              >
                {committing && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bi('নিশ্চিত করুন', 'Confirm')}</span>
              </button>
              <button
                type="button"
                disabled={committing}
                onClick={() => setPendingPlan(null)}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handlePreparePlan} noValidate className="mt-4 space-y-4">
            {/* Manager Member Picker */}
            {isManager && (
              <div>
                <label
                  htmlFor="range-member-select"
                  className="block text-sm font-semibold text-[#14201A] mb-1.5"
                >
                  {t('common.member')}
                </label>
                <select
                  id="range-member-select"
                  value={targetMemberId}
                  onChange={(e) => setTargetMemberId(e.target.value)}
                  disabled={busy}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B]"
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                      {m.isOffline ? ` (${t('common.offline')})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* From / To Dates */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="range-from-date"
                  className="block text-sm font-semibold text-[#14201A] mb-1.5"
                >
                  {bi('শুরুর তারিখ', 'From date')}
                </label>
                <input
                  id="range-from-date"
                  type="date"
                  required
                  min={isManager ? undefined : todayYMD}
                  max={isManager ? undefined : maxFutureYMD}
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  disabled={busy}
                  className="w-full min-h-[48px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-sm sm:text-base tabular-nums focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>

              <div>
                <label
                  htmlFor="range-to-date"
                  className="block text-sm font-semibold text-[#14201A] mb-1.5"
                >
                  {bi('শেষ তারিখ', 'To date')}
                </label>
                <input
                  id="range-to-date"
                  type="date"
                  required
                  min={isManager ? fromDate : fromDate || todayYMD}
                  max={isManager ? undefined : maxFutureYMD}
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  disabled={busy}
                  className="w-full min-h-[48px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-sm sm:text-base tabular-nums focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>
            </div>

            {/* Meal Checkboxes */}
            <div>
              <span className="block text-sm font-semibold text-[#14201A] mb-2">
                {bi('কোন বেলা', 'Select meals')}
              </span>
              <div className="grid grid-cols-3 gap-2">
                {enabledMeals.map((meal) => {
                  const checked = selectedMeals[meal];
                  return (
                    <button
                      key={meal}
                      type="button"
                      onClick={() => toggleMealCheckbox(meal)}
                      disabled={busy}
                      className={`min-h-[46px] rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                        checked
                          ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#0B5D3B]'
                          : 'bg-white border-[#E3E9E4] text-[#5B6B62]'
                      }`}
                    >
                      {mealLabelFull(meal)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Action Toggle: বন্ধ করুন vs চালু করুন */}
            <div>
              <span className="block text-sm font-semibold text-[#14201A] mb-2">
                {bi('কী করবেন', 'Action')}
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTurnOn(false)}
                  disabled={busy}
                  className={`min-h-[48px] rounded-xl border font-bold text-sm transition-colors cursor-pointer ${
                    !turnOn
                      ? 'bg-[#FFF7ED] border-[#F97316] text-[#C2410C]'
                      : 'bg-white border-[#E3E9E4] text-[#5B6B62]'
                  }`}
                >
                  {bi('বন্ধ করুন', 'Turn OFF')}
                </button>
                <button
                  type="button"
                  onClick={() => setTurnOn(true)}
                  disabled={busy}
                  className={`min-h-[48px] rounded-xl border font-bold text-sm transition-colors cursor-pointer ${
                    turnOn
                      ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#0B5D3B]'
                      : 'bg-white border-[#E3E9E4] text-[#5B6B62]'
                  }`}
                >
                  {bi('চালু করুন', 'Turn ON')}
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {planning && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bi('প্রয়োগ করুন', 'Apply')}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="sm:w-28 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
