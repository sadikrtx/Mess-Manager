import React, { useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronLeft, ChevronRight, UtensilsCrossed } from 'lucide-react';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { bi } from '../lib/i18n';
import {
  getMessMonthRange,
  getMessMonthRangeFromKey,
  getTodayDhakaYMD,
  isValidMonthKey,
  shiftMessMonth,
  type MessMonthRange,
} from '../lib/dateUtils';
import {
  computeMonthSummary,
  formatMealNumber,
  mealEntryKey,
  type MealEntry,
} from '../lib/mealEngine';
import { fetchMealsForRange } from '../lib/mealService';
import type { MessMember } from '../lib/messService';

const MonthAvatar: React.FC<{ member: MessMember }> = ({ member }) => {
  const [imgErr, setImgErr] = useState(false);
  const initial = member.name.trim().slice(0, 1).toUpperCase() || 'স';

  if (member.photoURL && !imgErr) {
    return (
      <img
        src={member.photoURL}
        alt={member.name}
        referrerPolicy="no-referrer"
        onError={() => setImgErr(true)}
        className="w-10 h-10 rounded-full object-cover border border-[#E3E9E4] shrink-0"
      />
    );
  }

  return (
    <span className="w-10 h-10 rounded-full bg-[#EAF4EE] text-[#0B5D3B] font-bold text-sm flex items-center justify-center shrink-0">
      {initial}
    </span>
  );
};

export const MealMonthPage: React.FC = () => {
  const { user, authReady } = useAuth();
  const { selectedMess, members, planLeave, messesLoading, membersLoading } = useMess();
  const { showToast } = useToast();
  const { lang, t } = usePreferences();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const initialMonthKeyParam = searchParams.get('month');

  const todayYMD = getTodayDhakaYMD();
  const monthStartDay = selectedMess?.monthStartDay ?? 1;

  const [monthRange, setMonthRange] = useState<MessMonthRange>(() =>
    isValidMonthKey(initialMonthKeyParam)
      ? getMessMonthRangeFromKey(initialMonthKeyParam, monthStartDay)
      : getMessMonthRange(todayYMD, monthStartDay)
  );
  const [entriesByKey, setEntriesByKey] = useState<Map<string, MealEntry>>(
    () => new Map()
  );
  const [loadingMonth, setLoadingMonth] = useState<boolean>(true);

  // Re-initialize range whenever selectedMess, monthStartDay, or ?month param changes
  useEffect(() => {
    if (!selectedMess) return;
    if (isValidMonthKey(initialMonthKeyParam)) {
      setMonthRange(
        getMessMonthRangeFromKey(initialMonthKeyParam, selectedMess.monthStartDay)
      );
    } else {
      setMonthRange(getMessMonthRange(getTodayDhakaYMD(), selectedMess.monthStartDay));
    }
  }, [selectedMess?.id, selectedMess?.monthStartDay, initialMonthKeyParam]);

  // Fetch meal entries across [monthRange.startDate .. monthRange.endDate]
  useEffect(() => {
    let active = true;
    if (!selectedMess) return;

    setLoadingMonth(true);
    fetchMealsForRange(
      selectedMess.id,
      monthRange.startDate,
      monthRange.endDate,
      selectedMess.mealSettings
    )
      .then((list) => {
        if (!active) return;
        const map = new Map<string, MealEntry>();
        for (const item of list) {
          map.set(mealEntryKey(item.date, item.memberId), item);
        }
        setEntriesByKey(map);
      })
      .catch((err) => {
        console.error('Failed to fetch monthly meals:', err);
        if (active) {
          showToast(
            bi(lang, 'মাসিক মিল লোড করা যায়নি।', 'Could not load monthly meals.')
          );
        }
      })
      .finally(() => {
        if (active) setLoadingMonth(false);
      });

    return () => {
      active = false;
    };
  }, [
    selectedMess?.id,
    selectedMess?.mealSettings,
    monthRange.startDate,
    monthRange.endDate,
    lang,
    showToast,
  ]);

  const monthSummary = useMemo(() => {
    if (!selectedMess) return null;
    return computeMonthSummary(
      members,
      monthRange.startDate,
      monthRange.endDate,
      entriesByKey,
      selectedMess.mealSettings,
      planLeave
    );
  }, [selectedMess, members, monthRange.startDate, monthRange.endDate, entriesByKey, planLeave]);

  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="sticky top-[var(--env-bar-height)] lg:top-[calc(var(--env-bar-height)+64px)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-32 rounded-lg bg-[#EAF4EE] animate-pulse" />
        </header>
        <main className="max-w-[1280px] w-full mx-auto px-4 py-6 space-y-4 animate-pulse">
          <div className="h-28 rounded-2xl bg-white border border-[#E3E9E4]" />
          <div className="h-64 rounded-2xl bg-white border border-[#E3E9E4]" />
        </main>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!selectedMess) {
    return <Navigate to="/app" replace />;
  }

  const messQuery = `?mess=${selectedMess.id}`;

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Top Sticky Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:top-[calc(var(--env-bar-height)+64px)] z-30 h-16 bg-white border-b border-[#E3E9E4]">
        <div className="max-w-[1280px] mx-auto h-full px-4 flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(`/app/meal${messQuery}`)}
            aria-label={t('common.back')}
            className="w-11 h-11 -ml-2 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-[#14201A] truncate">
              {bi(lang, 'এই মাসের মিল', "This month's meals")}
            </h1>
            <p className="text-xs font-medium text-[#5B6B62] truncate">
              {selectedMess.name}
            </p>
          </div>
        </div>
      </header>
      <OfflineBanner />

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 py-5 sm:py-7 space-y-5">
        {/* Month Selector Bar (Respects monthStartDay) */}
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft px-3 py-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            aria-label={bi(lang, 'আগের মাস', 'Previous month')}
            onClick={() =>
              setMonthRange((prev) =>
                shiftMessMonth(prev.startDate, selectedMess.monthStartDay, -1)
              )
            }
            className="w-11 h-11 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <div className="text-center min-w-0">
            <div className="text-base sm:text-lg font-bold text-[#14201A] tabular-nums truncate">
              {monthRange.label}
            </div>
          </div>

          <button
            type="button"
            aria-label={bi(lang, 'পরের মাস', 'Next month')}
            onClick={() =>
              setMonthRange((prev) =>
                shiftMessMonth(prev.startDate, selectedMess.monthStartDay, 1)
              )
            }
            className="w-11 h-11 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </section>

        {/* Mess Month Total Banner (Read-Only, Zero Money/Rate) */}
        <section className="rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white p-6 shadow-soft flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-semibold text-white/80">
              {t('hisab.totalMeals')}
            </div>
            <div className="mt-1 text-3xl sm:text-4xl font-extrabold tabular-nums">
              {loadingMonth && !monthSummary
                ? '—'
                : formatMealNumber(monthSummary?.totalMeals ?? 0)}
            </div>
          </div>

          <div className="w-12 h-12 rounded-2xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
            <UtensilsCrossed className="w-6 h-6 text-white" />
          </div>
        </section>

        {/* Ranked Per-Member Totals */}
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between">
            <h2 className="text-base font-bold text-[#14201A]">
              {bi(lang, 'সদস্য অনুযায়ী মিল', 'Meals by member')}
            </h2>
            <span className="text-xs font-semibold text-[#5B6B62] tabular-nums">
              {bi(lang, `${members.length} জন`, `${members.length} members`)}
            </span>
          </div>

          {(loadingMonth || membersLoading) && members.length === 0 ? (
            <div className="p-5 space-y-3 animate-pulse">
              <div className="h-14 rounded-xl bg-[#F7F8F5]" />
              <div className="h-14 rounded-xl bg-[#F7F8F5]" />
              <div className="h-14 rounded-xl bg-[#F7F8F5]" />
            </div>
          ) : (
            <div className="divide-y divide-[#E3E9E4]">
              {(monthSummary?.memberTotals ?? []).map((row) => {
                const isMe = row.member.uid === user.uid;
                return (
                  <div
                    key={row.member.id}
                    className={`px-5 py-3.5 flex items-center justify-between gap-3 ${
                      isMe ? 'bg-[#EAF4EE]/70 border-l-4 border-l-[#0B5D3B]' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <MonthAvatar member={row.member} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[15px] font-bold text-[#14201A] truncate">
                            {row.member.name}
                          </span>
                          {isMe && (
                            <span className="rounded-full bg-[#0B5D3B] text-white px-2 py-0.5 text-[10px] font-bold">
                              {bi(lang, 'আপনি', 'You')}
                            </span>
                          )}
                          {row.member.isOffline && (
                            <span className="rounded-full bg-[#F7F8F5] border border-[#E3E9E4] text-[#5B6B62] px-2 py-0.5 text-[10px] font-semibold">
                              {t('common.offline')}
                            </span>
                          )}
                          {row.member.status === 'left' && (
                            <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2 py-0.5 text-[10px] font-semibold">
                              {t('common.left')}
                            </span>
                          )}
                        </div>
                        {row.guestMeals > 0 && (
                          <div className="mt-0.5 text-xs font-medium text-[#C2410C] tabular-nums">
                            {bi(lang, 'অতিথির মিল:', 'Guest meals:')} +{formatMealNumber(row.guestMeals)}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-lg font-extrabold text-[#14201A] tabular-nums">
                        {formatMealNumber(row.totalMeals)}
                      </div>
                      <div className="text-[11px] font-medium text-[#5B6B62]">
                        {t('nav.meal')}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
