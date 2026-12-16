import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Loader2,
  Minus,
  Plus,
  Send,
  Users,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useToast } from '../contexts/ToastContext';
import {
  addDaysYMD,
  formatDisplayDate,
  getMessMonthKey,
} from '../lib/dateUtils';
import {
  getEnabledMeals,
  MAX_GUESTS_PER_MEAL,
  MEAL_LABELS,
  mealEntryKey,
  resolveMemberDayMeal,
  type MealEntry,
  type MealGuests,
  type MealSettings,
  type MealType,
} from '../lib/mealEngine';
import { fetchMealsForDate } from '../lib/mealService';
import {
  computeSurveySummary,
  evaluateSurveyReplyCutoffMode,
  getSurveyReminderCooldownRemainingMs,
  type MealSurvey,
} from '../lib/mealRequestEngine';
import {
  sendMealSurveyReminder,
  startMealSurvey,
  submitMealSurveyReply,
} from '../lib/mealRequestService';
import type { MessMember, MessWithRole } from '../lib/messService';
import type { MonthRecord } from '../lib/monthCloseEngine';

interface MealSurveyCardProps {
  mess: MessWithRole;
  members: MessMember[];
  surveys: MealSurvey[];
  loading: boolean;
  clock: { todayYMD: string; nowHHMM: string };
  monthsByKey: ReadonlyMap<string, MonthRecord>;
  viewerUid: string;
  viewerName: string;
  isManager: boolean;
  onMealsMutated: (entries: MealEntry[]) => void;
}

export const MealSurveyCard: React.FC<MealSurveyCardProps> = ({
  mess,
  members,
  surveys,
  loading,
  clock,
  monthsByKey,
  viewerUid,
  viewerName,
  isManager,
  onMealsMutated,
}) => {
  const { lang, bi } = usePreferences();
  const isOnline = useOnlineStatus();
  const { showToast } = useToast();

  const tomorrowYMD = useMemo(() => addDaysYMD(clock.todayYMD, 1), [clock.todayYMD]);
  const settings: MealSettings = mess.mealSettings;
  const enabledMeals = useMemo(() => getEnabledMeals(settings), [settings]);

  // Default active date: prefer tomorrow's survey if it exists, otherwise today's, otherwise latest
  const [selectedSurveyDate, setSelectedSurveyDate] = useState<string>(tomorrowYMD);
  useEffect(() => {
    if (surveys.some((s) => s.date === tomorrowYMD)) {
      setSelectedSurveyDate(tomorrowYMD);
    } else if (surveys.some((s) => s.date === clock.todayYMD)) {
      setSelectedSurveyDate(clock.todayYMD);
    } else if (surveys.length > 0) {
      setSelectedSurveyDate(surveys[0].date);
    } else {
      setSelectedSurveyDate(tomorrowYMD);
    }
  }, [surveys, tomorrowYMD, clock.todayYMD]);

  const activeSurvey = useMemo(
    () => surveys.find((s) => s.date === selectedSurveyDate) ?? null,
    [surveys, selectedSurveyDate]
  );

  // Fetch meal entries for the active survey date so totals match Meal Board 1:1
  const [surveyEntriesByKey, setSurveyEntriesByKey] = useState<Map<string, MealEntry>>(
    () => new Map()
  );
  const [loadingMeals, setLoadingMeals] = useState(false);

  useEffect(() => {
    const targetDate = activeSurvey?.date ?? selectedSurveyDate;
    if (!targetDate) return;
    let active = true;
    setLoadingMeals(true);
    fetchMealsForDate(mess.id, targetDate, settings)
      .then((list) => {
        if (!active) return;
        const map = new Map<string, MealEntry>();
        for (const item of list) {
          map.set(mealEntryKey(item.date, item.memberId), item);
        }
        setSurveyEntriesByKey(map);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingMeals(false);
      });
    return () => {
      active = false;
    };
  }, [mess.id, activeSurvey?.date, selectedSurveyDate, settings]);

  const myMember = useMemo(
    () => members.find((m) => m.uid === viewerUid && !m.isOffline) ?? null,
    [members, viewerUid]
  );

  const summary = useMemo(() => {
    if (!activeSurvey) return null;
    return computeSurveySummary({
      surveyDate: activeSurvey.date,
      replies: activeSurvey.replies,
      members,
      entriesByKey: surveyEntriesByKey,
      mealSettings: settings,
    });
  }, [activeSurvey, members, surveyEntriesByKey, settings]);

  const myExistingReply = activeSurvey?.replies[viewerUid] ?? null;
  const myResolvedMeal = useMemo(() => {
    if (!myMember || !activeSurvey) return null;
    const entry = surveyEntriesByKey.get(mealEntryKey(activeSurvey.date, myMember.id));
    return resolveMemberDayMeal(myMember, activeSurvey.date, entry, settings);
  }, [myMember, activeSurvey, surveyEntriesByKey, settings]);

  // Reply form state pre-filled from saved reply or current meal board/default
  const [draftBreakfast, setDraftBreakfast] = useState(true);
  const [draftLunch, setDraftLunch] = useState(true);
  const [draftDinner, setDraftDinner] = useState(true);
  const [draftGuests, setDraftGuests] = useState<MealGuests>({
    breakfast: 0,
    lunch: 0,
    dinner: 0,
  });

  useEffect(() => {
    if (myExistingReply) {
      setDraftBreakfast(
        settings.breakfastEnabled ? myExistingReply.breakfast : false
      );
      setDraftLunch(myExistingReply.lunch);
      setDraftDinner(myExistingReply.dinner);
      setDraftGuests({
        breakfast: settings.breakfastEnabled ? myExistingReply.guests.breakfast : 0,
        lunch: myExistingReply.guests.lunch,
        dinner: myExistingReply.guests.dinner,
      });
    } else if (myResolvedMeal) {
      setDraftBreakfast(settings.breakfastEnabled ? myResolvedMeal.breakfast : false);
      setDraftLunch(myResolvedMeal.lunch);
      setDraftDinner(myResolvedMeal.dinner);
      setDraftGuests({
        breakfast: settings.breakfastEnabled ? myResolvedMeal.guests.breakfast : 0,
        lunch: myResolvedMeal.guests.lunch,
        dinner: myResolvedMeal.guests.dinner,
      });
    }
  }, [
    activeSurvey?.id,
    myExistingReply,
    myResolvedMeal,
    settings.breakfastEnabled,
  ]);

  // Tick cooldown timer every 30s
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const [startingDate, setStartingDate] = useState<string | null>(null);
  const [savingReply, setSavingReply] = useState(false);
  const [sendingReminder, setSendingReminder] = useState(false);

  const cooldownMs = activeSurvey
    ? getSurveyReminderCooldownRemainingMs(activeSurvey.lastReminderAtMs, nowMs)
    : 0;

  const isTargetClosed = activeSurvey
    ? monthsByKey.get(getMessMonthKey(activeSurvey.date, mess.monthStartDay))
        ?.status === 'closed'
    : false;

  const cutoffMode = activeSurvey
    ? evaluateSurveyReplyCutoffMode({
        surveyDate: activeSurvey.date,
        settings,
        clock,
      })
    : { directAllowed: true, lockedMeals: [] as MealType[] };

  const mealLabelFull = (meal: MealType) => {
    if (lang === 'en') {
      return meal === 'breakfast' ? 'Breakfast' : meal === 'lunch' ? 'Lunch' : 'Dinner';
    }
    return MEAL_LABELS[meal].full;
  };

  const handleStartSurvey = async (dateYMD: string) => {
    if (!isOnline) {
      showToast(bi('অফলাইনে জরিপ শুরু করা যায় না।', 'Cannot start survey offline.'), 'error');
      return;
    }
    const monthKey = getMessMonthKey(dateYMD, mess.monthStartDay);
    if (monthsByKey.get(monthKey)?.status === 'closed') {
      showToast(bi('বন্ধ মাসের জন্য জরিপ শুরু করা যাবে না।', 'Target month is closed.'), 'error');
      return;
    }
    setStartingDate(dateYMD);
    try {
      const res = await startMealSurvey({
        messId: mess.id,
        messName: mess.name,
        dateYMD,
        autoTriggered: false,
        actorUid: viewerUid,
        actorName: viewerName,
        members,
      });
      setSelectedSurveyDate(dateYMD);
      showToast(
        res.alreadyExisted
          ? bi('এই তারিখের জরিপ আগেই শুরু হয়েছে।', 'Survey already active for this date.')
          : bi('আজ কার কত মিল জরিপ শুরু হয়েছে ✓', 'Daily meal survey started ✓')
      );
    } catch (err) {
      console.error('Start meal survey failed:', err);
      showToast(
        bi('জরিপ শুরু করা যায়নি। আবার চেষ্টা করুন।', 'Could not start survey.'),
        'error'
      );
    } finally {
      setStartingDate(null);
    }
  };

  const handleSaveReply = async () => {
    if (!activeSurvey || !myMember) return;
    if (!isOnline) {
      showToast(bi('অফলাইনে উত্তর পাঠানো যায় না।', 'Cannot reply offline.'), 'error');
      return;
    }
    setSavingReply(true);
    try {
      const existingEntry = surveyEntriesByKey.get(
        mealEntryKey(activeSurvey.date, myMember.id)
      );
      const res = await submitMealSurveyReply({
        messId: mess.id,
        surveyDate: activeSurvey.date,
        targetMember: myMember,
        breakfast: draftBreakfast,
        lunch: draftLunch,
        dinner: draftDinner,
        guests: draftGuests,
        settings,
        monthStartDay: mess.monthStartDay,
        monthsByKey,
        existingEntry,
        actorUid: viewerUid,
        actorName: viewerName,
        members,
        isManager,
        clock,
      });
      if (res.savedEntry) {
        setSurveyEntriesByKey((prev) => {
          const next = new Map(prev);
          next.set(res.savedEntry!.id, res.savedEntry!);
          return next;
        });
        onMealsMutated([res.savedEntry]);
      }
      showToast(
        res.viaRequestId
          ? bi(
              'সময় শেষ হওয়ায় উত্তরটি মিল অনুরোধ হিসেবে পাঠানো হয়েছে ✓',
              'Submitted as a meal request (after cutoff) ✓'
            )
          : bi('আপনার মিল উত্তর সংরক্ষিত হয়েছে ✓', 'Your meal reply is saved ✓')
      );
    } catch (err) {
      console.error('Submit survey reply failed:', err);
      showToast(
        err instanceof Error
          ? err.message
          : bi('উত্তর সংরক্ষণ করা যায়নি।', 'Could not save reply.'),
        'error'
      );
    } finally {
      setSavingReply(false);
    }
  };

  const handleSendReminder = async () => {
    if (!activeSurvey || !summary) return;
    if (!isOnline) {
      showToast(bi('অফলাইনে রিমাইন্ডার পাঠানো যায় না।', 'Cannot send offline.'), 'error');
      return;
    }
    setSendingReminder(true);
    try {
      const count = await sendMealSurveyReminder({
        messId: mess.id,
        messName: mess.name,
        survey: activeSurvey,
        notRepliedMembers: summary.notRepliedMembers,
        actorUid: viewerUid,
      });
      showToast(
        bi(
          `${count} জনকে মনে করিয়ে দেওয়া হয়েছে ✓`,
          `Reminded ${count} member(s) ✓`
        )
      );
    } catch (err) {
      console.error('Send survey reminder failed:', err);
      showToast(
        err instanceof Error
          ? err.message
          : bi('রিমাইন্ডার পাঠানো যায়নি।', 'Could not send reminder.'),
        'error'
      );
    } finally {
      setSendingReminder(false);
    }
  };

  const renderSlotChips = (
    b: boolean,
    l: boolean,
    d: boolean,
    g: MealGuests
  ) => (
    <div className="flex flex-wrap items-center gap-1 tabular-nums">
      {enabledMeals.map((m) => {
        const isOn = m === 'breakfast' ? b : m === 'lunch' ? l : d;
        const gCount = g[m];
        const shortLabel =
          lang === 'en'
            ? m === 'breakfast'
              ? 'B'
              : m === 'lunch'
                ? 'L'
                : 'D'
            : MEAL_LABELS[m].short;
        return (
          <span
            key={m}
            className={`px-2 py-0.5 rounded-lg text-[11px] font-bold ${
              isOn
                ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                : 'bg-[#F7F8F5] text-[#5B6B62] border border-[#E3E9E4]'
            }`}
          >
            {shortLabel} {isOn ? '✓' : '✗'}
            {gCount > 0 ? ` +${gCount}` : ''}
          </span>
        );
      })}
    </div>
  );

  const availableDates = useMemo(() => {
    const set = new Set<string>([tomorrowYMD, clock.todayYMD]);
    for (const s of surveys) set.add(s.date);
    return Array.from(set).sort((a, b) => b.localeCompare(a)).slice(0, 6);
  }, [surveys, tomorrowYMD, clock.todayYMD]);

  return (
    <div className="space-y-4">
      {/* Top Survey Selector & Manager Start Bar */}
      <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#14201A]">
                {bi('আজ কার কত মিল', 'Daily meal survey')}
              </h2>
              <p className="text-xs text-[#5B6B62]">
                {bi(
                  'সদস্যদের মিল জরিপ ও সরাসরি হিসাব',
                  'Collect daily meal confirmations from active members'
                )}
              </p>
            </div>
          </div>

          {isManager && (
            <div className="flex flex-wrap gap-2">
              {!surveys.some((s) => s.date === clock.todayYMD) && (
                <button
                  type="button"
                  disabled={startingDate !== null || !isOnline}
                  onClick={() => void handleStartSurvey(clock.todayYMD)}
                  className="min-h-[40px] px-3 rounded-xl bg-[#EAF4EE] hover:bg-[#D9ECE1] text-[#0B5D3B] text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  {startingDate === clock.todayYMD && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>{bi('আজকের জরিপ শুরু', 'Start today')}</span>
                </button>
              )}
              {!surveys.some((s) => s.date === tomorrowYMD) && (
                <button
                  type="button"
                  disabled={startingDate !== null || !isOnline}
                  onClick={() => void handleStartSurvey(tomorrowYMD)}
                  className="min-h-[40px] px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  {startingDate === tomorrowYMD && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>{bi('আগামীকালের জরিপ শুরু', 'Start tomorrow')}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Date Pills */}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {availableDates.map((d) => {
            const exists = surveys.some((s) => s.date === d);
            const active = selectedSurveyDate === d;
            const label =
              d === clock.todayYMD
                ? bi('আজ', 'Today')
                : d === tomorrowYMD
                  ? bi('আগামীকাল', 'Tomorrow')
                  : formatDisplayDate(d, lang);
            return (
              <button
                key={d}
                type="button"
                onClick={() => setSelectedSurveyDate(d)}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0B5D3B] text-white'
                    : exists
                      ? 'bg-[#EAF4EE]/70 text-[#0B5D3B] hover:bg-[#EAF4EE]'
                      : 'bg-[#F7F8F5] text-[#5B6B62] border border-[#E3E9E4]'
                }`}
              >
                <span>{label}</span>
                {exists && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      active ? 'bg-white' : 'bg-[#0B5D3B]'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>
      </section>

      {loading ? (
        <div className="h-44 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
      ) : !activeSurvey || !summary ? (
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft px-5 py-10 text-center space-y-2">
          <p className="text-sm font-bold text-[#14201A]">
            {bi(
              `${formatDisplayDate(selectedSurveyDate, lang)}-এর জরিপ এখনো শুরু হয়নি`,
              `No survey started for ${formatDisplayDate(selectedSurveyDate, lang)}`
            )}
          </p>
          <p className="text-xs text-[#5B6B62]">
            {isManager
              ? bi(
                  'উপরের বাটন থেকে আজ বা আগামীকালের মিল জরিপ শুরু করতে পারেন।',
                  'Use the buttons above to start a survey for today or tomorrow.'
                )
              : bi(
                  'ম্যানেজার জরিপ শুরু করলে বা স্বয়ংক্রিয় জরিপ চালু থাকলে এখানে উত্তর দিতে পারবেন।',
                  'You can reply here once the manager or auto-schedule starts the survey.'
                )}
          </p>
        </section>
      ) : (
        <>
          {/* Progress & Board Synced Meal Totals */}
          <section className="rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white p-5 shadow-soft space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-white/80 tabular-nums">
                  {formatDisplayDate(activeSurvey.date, lang)}
                </div>
                <div className="mt-0.5 text-xl sm:text-2xl font-extrabold tabular-nums">
                  {bi(
                    `উত্তর দিয়েছেন: ${summary.repliedCount} / ${summary.totalAppMembers} জন`,
                    `Replied: ${summary.repliedCount} / ${summary.totalAppMembers}`
                  )}
                </div>
              </div>
              <span className="rounded-full bg-white/15 border border-white/25 px-3 py-1 text-xs font-bold tabular-nums">
                {summary.replyRatePercent}%
              </span>
            </div>

            <div className="w-full h-2.5 rounded-full bg-white/20 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#F97316] transition-all"
                style={{ width: `${summary.replyRatePercent}%` }}
              />
            </div>

            <div className="pt-2 border-t border-white/15 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs sm:text-sm font-semibold text-white/95 tabular-nums">
              {loadingMeals ? (
                <span>{bi('হিসাব লোড হচ্ছে…', 'Loading totals…')}</span>
              ) : (
                enabledMeals.map((meal, idx) => {
                  const slot = summary.daySummary.counts[meal];
                  return (
                    <React.Fragment key={meal}>
                      {idx > 0 && <span className="text-white/40">·</span>}
                      <span>
                        {mealLabelFull(meal)} {slot.total}
                        {lang === 'bn' ? ' জন' : ''}
                        {slot.guests > 0 ? ` (+${slot.guests})` : ''}
                      </span>
                    </React.Fragment>
                  );
                })
              )}
            </div>
          </section>

          {/* My Survey Reply Box (for active non-offline eligible member) */}
          {myMember && myResolvedMeal?.eligibility === 'eligible' && !isTargetClosed && (
            <section className="rounded-2xl bg-white border border-[#E3E9E4] border-l-4 border-l-[#0B5D3B] shadow-soft p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-[#14201A]">
                  {bi('আপনার উত্তর দিন', 'Your meal reply')}
                </h3>
                {myExistingReply && (
                  <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-0.5 text-xs font-bold inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{bi('উত্তর দেওয়া হয়েছে', 'Replied')}</span>
                  </span>
                )}
              </div>

              <div className="space-y-2.5">
                {enabledMeals.map((meal) => {
                  const isOn =
                    meal === 'breakfast'
                      ? draftBreakfast
                      : meal === 'lunch'
                        ? draftLunch
                        : draftDinner;
                  const gCount = draftGuests[meal];
                  const toggleSlot = () => {
                    if (meal === 'breakfast') setDraftBreakfast((v) => !v);
                    else if (meal === 'lunch') setDraftLunch((v) => !v);
                    else setDraftDinner((v) => !v);
                  };
                  const stepGuest = (delta: number) => {
                    setDraftGuests((prev) => ({
                      ...prev,
                      [meal]: Math.min(
                        MAX_GUESTS_PER_MEAL,
                        Math.max(0, prev[meal] + delta)
                      ),
                    }));
                  };

                  return (
                    <div
                      key={meal}
                      className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3 flex flex-wrap items-center justify-between gap-2.5"
                    >
                      <button
                        type="button"
                        onClick={toggleSlot}
                        className={`min-h-[44px] px-3.5 rounded-xl font-bold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer ${
                          isOn
                            ? 'bg-[#0B5D3B] text-white'
                            : 'bg-white border border-[#CBD5CF] text-[#5B6B62]'
                        }`}
                      >
                        <span>{mealLabelFull(meal)}</span>
                        <span>{isOn ? bi('চালু ✓', 'ON ✓') : bi('বন্ধ', 'OFF')}</span>
                      </button>

                      <div className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#E3E9E4] p-1">
                        <span className="text-xs font-semibold text-[#5B6B62] px-1.5">
                          {bi('অতিথি', 'Guest')}
                        </span>
                        <button
                          type="button"
                          disabled={gCount <= 0}
                          onClick={() => stepGuest(-1)}
                          className="w-9 h-9 rounded-lg bg-[#F7F8F5] text-[#14201A] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-6 text-center text-sm font-bold tabular-nums">
                          {gCount}
                        </span>
                        <button
                          type="button"
                          disabled={gCount >= MAX_GUESTS_PER_MEAL}
                          onClick={() => stepGuest(1)}
                          className="w-9 h-9 rounded-lg bg-[#F7F8F5] text-[#14201A] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {!isManager && !cutoffMode.directAllowed && (
                <div className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/25 px-3 py-2 text-xs font-medium text-[#92400E] flex items-start gap-2">
                  <Clock className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                  <span>
                    {bi(
                      'মিলের শেষ সময় পার হয়ে গেছে — আপনার পরিবর্তন মিল অনুরোধ হিসেবে পাঠানো হবে।',
                      'Meal cutoff has passed — changes will be submitted as a meal request.'
                    )}
                  </span>
                </div>
              )}

              <button
                type="button"
                disabled={savingReply || !isOnline}
                onClick={() => void handleSaveReply()}
                className="w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {savingReply ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>
                  {myExistingReply
                    ? bi('উত্তর আপডেট করুন', 'Update reply')
                    : bi('উত্তর পাঠান', 'Submit reply')}
                </span>
              </button>
            </section>
          )}

          {/* Manager Re-Remind Action (2h cooldown enforced) */}
          {isManager && summary.notRepliedMembers.length > 0 && (
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 space-y-2">
              <button
                type="button"
                disabled={sendingReminder || cooldownMs > 0 || !isOnline}
                onClick={() => void handleSendReminder()}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
              >
                {sendingReminder ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Bell className="w-4 h-4" />
                )}
                <span>
                  {bi(
                    `আবার মনে করিয়ে দিন (${summary.notRepliedMembers.length} জন বাকি)`,
                    `Remind again (${summary.notRepliedMembers.length} pending)`
                  )}
                </span>
              </button>
              {cooldownMs > 0 && (
                <p className="text-xs font-semibold text-[#B45309] text-center tabular-nums">
                  {bi(
                    `২ ঘণ্টার বিরতি চলছে — আরও ${Math.ceil(cooldownMs / 60000)} মিনিট পর আবার পাঠাতে পারবেন`,
                    `2-hour cooldown active — retry in ${Math.ceil(cooldownMs / 60000)} min`
                  )}
                </p>
              )}
            </section>
          )}

          {/* Not Replied Active App Members */}
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E3E9E4] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#14201A]">
                {bi('উত্তর দেননি (অ্যাপ সদস্য)', 'Not replied (App members)')}
              </h3>
              <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] px-2.5 py-0.5 text-xs font-bold tabular-nums">
                {summary.notRepliedMembers.length}
              </span>
            </div>
            {summary.notRepliedMembers.length === 0 ? (
              <div className="px-4 py-4 text-xs font-semibold text-[#0B5D3B] flex items-center gap-1.5">
                <Check className="w-4 h-4" />
                <span>
                  {bi('সকল সক্রিয় অ্যাপ সদস্য উত্তর দিয়েছেন ✓', 'All active app members replied ✓')}
                </span>
              </div>
            ) : (
              <div className="divide-y divide-[#E3E9E4]">
                {summary.notRepliedMembers.map((m) => (
                  <div
                    key={m.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-2 text-sm"
                  >
                    <span className="font-semibold text-[#14201A] truncate">
                      {m.name}
                    </span>
                    <span className="text-xs font-semibold text-[#5B6B62]">
                      {bi('অপেক্ষমাণ', 'Pending')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Replied Active App Members */}
          {summary.repliedMembers.length > 0 && (
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E3E9E4] flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#14201A]">
                  {bi('উত্তর দিয়েছেন', 'Replied')}
                </h3>
                <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-0.5 text-xs font-bold tabular-nums">
                  {summary.repliedMembers.length}
                </span>
              </div>
              <div className="divide-y divide-[#E3E9E4]">
                {summary.repliedMembers.map(({ member, reply }) => (
                  <div
                    key={member.id}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-bold text-[#14201A] truncate">
                        {member.name}
                      </span>
                      {reply.viaRequestId && (
                        <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] px-2 py-0.5 text-[10px] font-bold">
                          {bi('অনুরোধে পাঠানো', 'Via request')}
                        </span>
                      )}
                    </div>
                    {renderSlotChips(
                      reply.breakfast,
                      reply.lunch,
                      reply.dinner,
                      reply.guests
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Separate Offline Members Section */}
          {summary.offlineMembers.length > 0 && (
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
              <div className="px-4 py-3 bg-[#F7F8F5] border-b border-[#E3E9E4] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#5B6B62]" />
                  <h3 className="text-sm font-bold text-[#14201A]">
                    {bi('অফলাইন সদস্য (বোর্ড অনুযায়ী)', 'Offline members (from board)')}
                  </h3>
                </div>
                <span className="rounded-full bg-white border border-[#E3E9E4] text-[#5B6B62] px-2.5 py-0.5 text-xs font-bold tabular-nums">
                  {summary.offlineMembers.length}
                </span>
              </div>
              <div className="divide-y divide-[#E3E9E4]">
                {summary.offlineMembers.map((item) => (
                  <div
                    key={item.member.id}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-semibold text-[#14201A] truncate">
                        {item.member.name}
                      </span>
                      <span className="rounded-full bg-[#F7F8F5] border border-[#E3E9E4] text-[#5B6B62] px-2 py-0.5 text-[10px] font-semibold">
                        {bi('অফলাইন', 'Offline')}
                      </span>
                    </div>
                    {renderSlotChips(
                      item.breakfast,
                      item.lunch,
                      item.dinner,
                      item.guests
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};
