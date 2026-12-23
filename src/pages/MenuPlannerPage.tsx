import React, { useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  Check,
  ChefHat,
  Info,
  Loader2,
  MessageSquareText,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Star,
  TrendingDown,
  TrendingUp,
  UtensilsCrossed,
  Vote,
  X,
} from 'lucide-react';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  addDaysYMD,
  formatDisplayDate,
  getTodayDhakaYMD,
  isValidYMD,
} from '../lib/dateUtils';
import { normalizeMealSettings } from '../lib/mealEngine';
import {
  buildEmptyMenuDay,
  buildEmptyWeeklyMenuDays,
  computeMenuAnalytics,
  dateToWeekdayKey,
  getStarterWeeklyMenuPreset,
  hasAnyMenuContent,
  MEAL_SLOT_LABELS,
  MENU_CONSTRAINTS,
  normalizeWeeklyMenuDays,
  resolveDayMenu,
  WEEKDAY_LABELS,
  WEEKDAY_ORDER,
  type FoodRatingAggregate,
  type FoodRatingStarKey,
  type MealSlot,
  type MenuOverride,
  type SpecialMealFlags,
  type WeekdayKey,
  type WeeklyMenu,
  type WeeklyMenuDays,
} from '../lib/menuEngine';
import {
  clearMenuOverride,
  saveMenuOverride,
  saveWeeklyMenu,
  subscribeFoodRatings,
  subscribeMenuOverrides,
  subscribeWeeklyMenu,
} from '../lib/menuService';
import type { Poll } from '../lib/pollEngine';
import { subscribeMessPolls } from '../lib/pollService';

type MenuTab = 'menu' | 'ratings';

export const MenuPlannerPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const { selectedMess, members, messesLoading } = useMess();
  const { lang, bi, t } = usePreferences();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab: MenuTab =
    searchParams.get('tab') === 'ratings' ? 'ratings' : 'menu';
  const [activeTab, setActiveTab] = useState<MenuTab>(initialTab);

  const [weeklyMenu, setWeeklyMenu] = useState<WeeklyMenu | null>(null);
  const [overrides, setOverrides] = useState<MenuOverride[]>([]);
  const [ratings, setRatings] = useState<FoodRatingAggregate[]>([]);
  const [specialPolls, setSpecialPolls] = useState<Poll[]>([]);
  const [loadingMenu, setLoadingMenu] = useState(true);

  const todayYMD = getTodayDhakaYMD();
  const todayWeekday = dateToWeekdayKey(todayYMD);
  const [selectedWeekday, setSelectedWeekday] = useState<WeekdayKey>(todayWeekday);

  // Weekly menu edit state
  const [editingWeekly, setEditingWeekly] = useState(false);
  const [draftDays, setDraftDays] = useState<WeeklyMenuDays>(() =>
    buildEmptyWeeklyMenuDays()
  );
  const [notifyWeeklyMembers, setNotifyWeeklyMembers] = useState(true);
  const [savingWeekly, setSavingWeekly] = useState(false);

  // Daily override modal state
  const [overrideModalOpen, setOverrideModalOpen] = useState(false);
  const [ovDate, setOvDate] = useState(todayYMD);
  const [ovBreakfast, setOvBreakfast] = useState('');
  const [ovLunch, setOvLunch] = useState('');
  const [ovDinner, setOvDinner] = useState('');
  const [ovSpecial, setOvSpecial] = useState<SpecialMealFlags>({
    breakfast: false,
    lunch: false,
    dinner: false,
  });
  const [ovNote, setOvNote] = useState('');
  const [ovLinkedPollId, setOvLinkedPollId] = useState<string | null>(null);
  const [ovNotifySpecial, setOvNotifySpecial] = useState(true);
  const [savingOverride, setSavingOverride] = useState(false);

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam === 'ratings') setActiveTab('ratings');
    else if (tabParam === 'menu') setActiveTab('menu');
  }, [searchParams]);

  useEffect(() => {
    if (!selectedMess) return;
    setLoadingMenu(true);
    let menuLoaded = false;
    let ovLoaded = false;
    const checkDone = () => {
      if (menuLoaded && ovLoaded) setLoadingMenu(false);
    };

    const unsubMenu = subscribeWeeklyMenu(
      selectedMess.id,
      (m) => {
        setWeeklyMenu(m);
        menuLoaded = true;
        checkDone();
      },
      () => {
        menuLoaded = true;
        checkDone();
      }
    );

    const unsubOv = subscribeMenuOverrides(
      selectedMess.id,
      (list) => {
        setOverrides(list);
        ovLoaded = true;
        checkDone();
      },
      () => {
        ovLoaded = true;
        checkDone();
      }
    );

    const unsubRatings = subscribeFoodRatings(
      selectedMess.id,
      (list) => setRatings(list),
      () => {}
    );

    const unsubPolls = subscribeMessPolls({
      messId: selectedMess.id,
      onData: (list) => {
        setSpecialPolls(
          list.filter(
            (p) =>
              p.templateKey === 'special_meal' &&
              (p.status === 'open' || (p.status === 'closed' && Boolean(p.winnerOptionId)))
          )
        );
      },
      onError: () => {},
    });

    return () => {
      unsubMenu();
      unsubOv();
      unsubRatings();
      unsubPolls();
    };
  }, [selectedMess?.id]);

  const mealSettings = useMemo(
    () => normalizeMealSettings(selectedMess?.mealSettings),
    [selectedMess?.mealSettings]
  );
  const breakfastEnabled = mealSettings.breakfastEnabled;

  const overridesByDate = useMemo(() => {
    const map = new Map<string, MenuOverride>();
    for (const o of overrides) {
      map.set(o.date, o);
    }
    return map;
  }, [overrides]);

  const todayResolved = useMemo(
    () =>
      resolveDayMenu(
        todayYMD,
        weeklyMenu,
        overridesByDate.get(todayYMD) ?? null
      ),
    [todayYMD, weeklyMenu, overridesByDate]
  );

  const analytics = useMemo(
    () => computeMenuAnalytics(ratings, breakfastEnabled),
    [ratings, breakfastEnabled]
  );

  const recentAndUpcomingOverrides = useMemo(() => {
    const minDate = addDaysYMD(todayYMD, -7);
    return overrides
      .filter((o) => o.date >= minDate)
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [overrides, todayYMD]);

  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-40 rounded-lg bg-[#EAF4EE] animate-pulse" />
        </header>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!selectedMess) {
    return <Navigate to="/app" replace />;
  }

  const messQuery = '';
  const isActiveManager =
    selectedMess.myRole === 'manager' && selectedMess.myStatus === 'active';
  const canEditMenu =
    selectedMess.myStatus === 'active' &&
    !selectedMess.deactivated &&
    (selectedMess.myRole === 'manager' || selectedMess.myIsHelper);
  const canCreateSpecialPoll =
    selectedMess.myStatus === 'active' &&
    !selectedMess.deactivated &&
    (canEditMenu || Boolean(selectedMess.pollMemberCreate));

  const actorName =
    profile?.name?.trim() ||
    user.displayName?.trim() ||
    (isActiveManager ? 'ম্যানেজার' : 'সহ-ম্যানেজার');

  const backTarget =
    (location.state as { backTo?: string } | null)?.backTo ||
    `/app/meal${messQuery}`;

  const switchTab = (next: MenuTab) => {
    setActiveTab(next);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('mess', selectedMess.id);
    if (next === 'ratings') nextParams.set('tab', 'ratings');
    else nextParams.delete('tab');
    setSearchParams(nextParams, { replace: true });
  };

  const handleOpenWeeklyEditor = () => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setDraftDays(
      weeklyMenu?.days
        ? normalizeWeeklyMenuDays(weeklyMenu.days)
        : buildEmptyWeeklyMenuDays()
    );
    setEditingWeekly(true);
  };

  const handleFillStarterPreset = () => {
    setDraftDays(getStarterWeeklyMenuPreset());
    showToast(
      bi(
        'নমুনা মেনু বসানো হয়েছে। চাইলে এডিট করে সংরক্ষণ করুন।',
        'Sample menu filled. Adjust as needed and save.'
      )
    );
  };

  const handleDraftField = (
    dayKey: WeekdayKey,
    field: 'breakfast' | 'lunch' | 'dinner' | 'note',
    value: string
  ) => {
    setDraftDays((prev) => ({
      ...prev,
      [dayKey]: {
        ...(prev[dayKey] ?? buildEmptyMenuDay()),
        [field]:
          field === 'note'
            ? value.slice(0, MENU_CONSTRAINTS.NOTE_MAX)
            : value.slice(0, MENU_CONSTRAINTS.DISH_MAX),
      },
    }));
  };

  const handleSaveWeekly = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditMenu || savingWeekly) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setSavingWeekly(true);
    try {
      await saveWeeklyMenu({
        messId: selectedMess.id,
        messName: selectedMess.name,
        days: draftDays,
        actorUid: user.uid,
        actorName,
        isManager: isActiveManager,
        members,
        notifyMembers: notifyWeeklyMembers,
      });
      setEditingWeekly(false);
      showToast(t('common.saved'));
    } catch (err) {
      console.error('Save weekly menu failed:', err);
      showToast(
        bi('মেনু সংরক্ষণ করা যায়নি।', 'Could not save weekly menu.'),
        'error'
      );
    } finally {
      setSavingWeekly(false);
    }
  };

  const openOverrideModalForDate = (
    dateYMD: string,
    prefill?: { dish?: string; slot?: MealSlot; pollId?: string | null }
  ) => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    const existingOv = overridesByDate.get(dateYMD) ?? null;
    setOvDate(dateYMD);
    setOvBreakfast(
      prefill?.slot === 'breakfast' && prefill.dish
        ? prefill.dish
        : existingOv?.breakfast ?? ''
    );
    setOvLunch(
      prefill?.slot === 'lunch' && prefill.dish
        ? prefill.dish
        : existingOv?.lunch ?? ''
    );
    setOvDinner(
      prefill?.slot === 'dinner' && prefill.dish
        ? prefill.dish
        : existingOv?.dinner ?? ''
    );
    setOvSpecial({
      breakfast:
        prefill?.slot === 'breakfast'
          ? true
          : Boolean(existingOv?.specialFlags.breakfast),
      lunch:
        prefill?.slot === 'lunch'
          ? true
          : Boolean(existingOv?.specialFlags.lunch),
      dinner:
        prefill?.slot === 'dinner'
          ? true
          : Boolean(existingOv?.specialFlags.dinner),
    });
    setOvNote(existingOv?.note ?? '');
    setOvLinkedPollId(prefill?.pollId ?? existingOv?.linkedPollId ?? null);
    setOvNotifySpecial(true);
    setOverrideModalOpen(true);
  };

  const handleOvDateChange = (nextDate: string) => {
    setOvDate(nextDate);
    if (!isValidYMD(nextDate)) return;
    const existingOv = overridesByDate.get(nextDate) ?? null;
    if (!ovLinkedPollId) {
      setOvBreakfast(existingOv?.breakfast ?? '');
      setOvLunch(existingOv?.lunch ?? '');
      setOvDinner(existingOv?.dinner ?? '');
      setOvSpecial(
        existingOv?.specialFlags ?? {
          breakfast: false,
          lunch: false,
          dinner: false,
        }
      );
      setOvNote(existingOv?.note ?? '');
    }
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditMenu || savingOverride) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    if (!isValidYMD(ovDate)) {
      showToast(bi('সঠিক তারিখ দিন।', 'Select a valid date.'), 'error');
      return;
    }
    setSavingOverride(true);
    try {
      await saveMenuOverride({
        messId: selectedMess.id,
        messName: selectedMess.name,
        date: ovDate,
        breakfast: breakfastEnabled ? ovBreakfast : null,
        lunch: ovLunch,
        dinner: ovDinner,
        specialFlags: {
          breakfast: breakfastEnabled ? ovSpecial.breakfast : false,
          lunch: ovSpecial.lunch,
          dinner: ovSpecial.dinner,
        },
        note: ovNote,
        linkedPollId: ovLinkedPollId,
        actorUid: user.uid,
        actorName,
        isManager: isActiveManager,
        members,
        notifySpecial: ovNotifySpecial,
      });
      setOverrideModalOpen(false);
      showToast(t('common.saved'));
    } catch (err) {
      console.error('Save menu override failed:', err);
      showToast(
        bi('পরিবর্তন সংরক্ষণ করা যায়নি।', 'Could not save menu override.'),
        'error'
      );
    } finally {
      setSavingOverride(false);
    }
  };

  const handleClearOverride = async () => {
    if (!canEditMenu || savingOverride || !isValidYMD(ovDate)) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setSavingOverride(true);
    try {
      await clearMenuOverride({
        messId: selectedMess.id,
        date: ovDate,
        actorUid: user.uid,
        actorName,
        isManager: isActiveManager,
      });
      setOverrideModalOpen(false);
      showToast(
        bi('স্বাভাবিক সাপ্তাহিক মেনুতে ফেরানো হয়েছে।', 'Reset to weekly default menu.')
      );
    } catch (err) {
      console.error('Clear menu override failed:', err);
      showToast(
        bi('পরিবর্তন সরানো যায়নি।', 'Could not clear override.'),
        'error'
      );
    } finally {
      setSavingOverride(false);
    }
  };

  const visibleSlots: MealSlot[] = breakfastEnabled
    ? ['breakfast', 'lunch', 'dinner']
    : ['lunch', 'dinner'];

  const selectedDayData = editingWeekly
    ? draftDays[selectedWeekday]
    : weeklyMenu?.days?.[selectedWeekday] ?? buildEmptyMenuDay();

  const ovDefaultDay =
    isValidYMD(ovDate) && weeklyMenu
      ? weeklyMenu.days[dateToWeekdayKey(ovDate)]
      : buildEmptyMenuDay();

  const renderSlotRow = (
    slot: MealSlot,
    text: string,
    isSpecial: boolean,
    isOverridden = false
  ) => {
    const label =
      lang === 'en' ? MEAL_SLOT_LABELS[slot].en : MEAL_SLOT_LABELS[slot].bn;
    return (
      <div
        key={slot}
        className={`rounded-xl px-3.5 py-2.5 border flex items-start justify-between gap-2.5 ${
          isSpecial
            ? 'bg-[#FFF7ED] border-[#F97316]/35'
            : 'bg-[#F7F8F5] border-[#E3E9E4]'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold uppercase tracking-wide text-[#0B5D3B]">
              {label}
            </span>
            {isSpecial && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#F97316] text-white px-2 py-0.5 text-[10px] font-bold">
                <Sparkles className="w-3 h-3" />
                {bi('বিশেষ খাবার', 'Special')}
              </span>
            )}
            {isOverridden && !isSpecial && (
              <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2 py-0.5 text-[10px] font-semibold">
                {bi('পরিবর্তিত', 'Custom')}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm sm:text-[15px] font-semibold text-[#14201A] break-words">
            {text.trim() ? (
              text
            ) : (
              <span className="text-[#5B6B62] font-normal italic">
                {bi('মেনু সেট করা হয়নি', 'Not set yet')}
              </span>
            )}
          </p>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
      <header className="sticky top-[var(--env-bar-height)] lg:static z-30 h-16 lg:h-auto bg-white lg:bg-transparent border-b lg:border-b-0 border-[#E3E9E4]">
        <div className="max-w-[1280px] w-full h-full mx-auto px-3 sm:px-6 xl:px-8 lg:pt-4 flex items-center justify-between lg:justify-end gap-2">
          <div className="flex lg:hidden items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate(backTarget)}
              aria-label={t('common.back')}
              className="w-11 h-11 rounded-xl flex items-center justify-center text-[#14201A] hover:bg-[#EAF4EE] transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-[#14201A] truncate">
                {bi('খাবারের মেনু ও রেটিং', 'Menu & Food Ratings')}
              </h1>
              <p className="text-xs text-[#5B6B62] truncate">{selectedMess.name}</p>
            </div>
          </div>

          {canCreateSpecialPoll && (
            <button
              type="button"
              onClick={() =>
                navigate('/app/polls?template=special_meal', {
                  state: { backTo: '/app/menu' },
                })
              }
              className="min-h-[44px] px-3 rounded-xl bg-[#FFF7ED] hover:bg-[#FFEDD5] border border-[#F97316]/30 text-[#C2410C] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Vote className="w-4 h-4 shrink-0" />
              <span className="hidden xs:inline sm:inline">
                {bi('স্পেশাল ভোট', 'Meal poll')}
              </span>
            </button>
          )}
        </div>
      </header>

      {!isOnline && <OfflineBanner />}

      <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 xl:px-8 py-5 pb-12 space-y-5">
        {/* Today's Menu Spotlight */}
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
          <div className="bg-gradient-to-r from-[#0B5D3B] to-[#063D27] px-5 py-4 text-white flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <ChefHat className="w-5 h-5 text-[#F97316] shrink-0" />
                <h2 className="text-base sm:text-lg font-bold truncate">
                  {bi('আজকের মেনু', 'Today’s menu')}
                </h2>
              </div>
              <p className="mt-0.5 text-xs sm:text-sm text-white/85">
                {lang === 'en'
                  ? WEEKDAY_LABELS[todayWeekday].en
                  : WEEKDAY_LABELS[todayWeekday].bn}
                {' · '}
                {formatDisplayDate(todayYMD, lang)}
              </p>
            </div>
            {canEditMenu && (
              <button
                type="button"
                onClick={() => openOverrideModalForDate(todayYMD)}
                className="min-h-[44px] px-3.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Pencil className="w-4 h-4" />
                <span>{bi('আজকের মেনু বদলান', 'Edit today')}</span>
              </button>
            )}
          </div>

          <div className="p-4 sm:p-5 space-y-2.5">
            {loadingMenu ? (
              <div className="h-24 rounded-xl bg-[#EAF4EE]/60 animate-pulse" />
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {visibleSlots.map((slot) =>
                    renderSlotRow(
                      slot,
                      todayResolved[slot],
                      todayResolved.specialFlags[slot],
                      todayResolved.slotOverridden[slot]
                    )
                  )}
                </div>
                {todayResolved.note && (
                  <div className="rounded-xl bg-[#EAF4EE]/70 border border-[#0B5D3B]/15 px-3.5 py-2 text-xs sm:text-sm text-[#063D27] flex items-start gap-2">
                    <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#0B5D3B]" />
                    <span>{todayResolved.note}</span>
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        {/* Segmented Sub-Tab Switcher */}
        <div
          role="tablist"
          aria-label={bi('মেনু বিভাগ', 'Menu sections')}
          className="grid grid-cols-2 gap-2 rounded-2xl bg-white border border-[#E3E9E4] p-1.5 shadow-soft"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'menu'}
            onClick={() => switchTab('menu')}
            className={`min-h-[46px] px-4 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'menu'
                ? 'bg-[#0B5D3B] text-white'
                : 'text-[#5B6B62] hover:bg-[#F7F8F5]'
            }`}
          >
            <UtensilsCrossed className="w-4 h-4" />
            <span>{bi('সাপ্তাহিক মেনু', 'Weekly menu')}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ratings'}
            onClick={() => switchTab('ratings')}
            className={`min-h-[46px] px-4 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'ratings'
                ? 'bg-[#0B5D3B] text-white'
                : 'text-[#5B6B62] hover:bg-[#F7F8F5]'
            }`}
          >
            <Star className="w-4 h-4" />
            <span>
              {bi('খাবারের রেটিং', 'Food ratings')}
              {analytics.totalRatings > 0 ? ` (${analytics.overallAverage})` : ''}
            </span>
          </button>
        </div>

        {activeTab === 'menu' ? (
          <>
            {/* Special Meal Polls Integration */}
            {specialPolls.length > 0 && (
              <section className="rounded-2xl bg-white border border-[#F97316]/35 shadow-soft p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </span>
                    <h3 className="text-sm sm:text-base font-bold text-[#14201A]">
                      {bi('বিশেষ খাবারের ভোট', 'Special meal polls')}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/app/polls${messQuery}`, {
                        state: { backTo: `/app/menu${messQuery}` },
                      })
                    }
                    className="text-xs font-bold text-[#0B5D3B] hover:underline cursor-pointer min-h-[36px] px-2"
                  >
                    {bi('সব ভোট দেখুন', 'View all polls')}
                  </button>
                </div>

                <div className="space-y-2.5">
                  {specialPolls.slice(0, 3).map((poll) => {
                    const winnerOpt = poll.winnerOptionId
                      ? poll.options.find((o) => o.id === poll.winnerOptionId)
                      : null;
                    return (
                      <div
                        key={poll.id}
                        className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                poll.status === 'open'
                                  ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                                  : 'bg-[#FFF7ED] text-[#C2410C]'
                              }`}
                            >
                              {poll.status === 'open'
                                ? bi('ভোট চলছে', 'Voting open')
                                : bi('ফলাফল তৈরি', 'Result ready')}
                            </span>
                            <span className="text-xs text-[#5B6B62] tabular-nums">
                              {bi(`${poll.totalVotes} ভোট`, `${poll.totalVotes} votes`)}
                            </span>
                          </div>
                          <p className="mt-1 text-sm font-bold text-[#14201A]">
                            {poll.question}
                          </p>
                          {winnerOpt && (
                            <p className="mt-0.5 text-xs font-semibold text-[#0B5D3B]">
                              {bi('বিজয়ী:', 'Winner:')} {winnerOpt.label}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {poll.status === 'open' ? (
                            <button
                              type="button"
                              onClick={() =>
                                navigate(`/app/polls?poll=${poll.id}`, {
                                  state: { backTo: '/app/menu' },
                                })
                              }
                              className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold cursor-pointer"
                            >
                              {bi('ভোট দিন', 'Vote now')}
                            </button>
                          ) : canEditMenu && winnerOpt ? (
                            <button
                              type="button"
                              onClick={() =>
                                openOverrideModalForDate(todayYMD, {
                                  dish: winnerOpt.label,
                                  slot: 'lunch',
                                  pollId: poll.id,
                                })
                              }
                              className="min-h-[44px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-bold cursor-pointer"
                            >
                              {bi('মেনুতে যোগ করুন', 'Add to menu')}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Weekly Menu Plan & Editor */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E3E9E4] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-[#14201A]">
                    {bi('সাপ্তাহিক মেনু প্ল্যান', 'Weekly menu plan')}
                  </h3>
                  <p className="text-xs text-[#5B6B62]">
                    {bi(
                      'শনিবার থেকে শুক্রবার পর্যন্ত নিয়মিত খাবারের তালিকা',
                      'Recurring Saturday to Friday mess menu'
                    )}
                  </p>
                </div>

                {canEditMenu && !editingWeekly && (
                  <button
                    type="button"
                    onClick={handleOpenWeeklyEditor}
                    className="min-h-[44px] px-4 rounded-xl bg-[#EAF4EE] hover:bg-[#DCEEE3] text-[#0B5D3B] text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Pencil className="w-4 h-4" />
                    <span>{bi('সাপ্তাহিক মেনু সাজান', 'Edit weekly menu')}</span>
                  </button>
                )}
              </div>

              {/* Week strip (horizontal scroll friendly at 360px) */}
              <div className="px-4 pt-4 pb-2 overflow-x-auto">
                <div className="flex items-center gap-2 min-w-max">
                  {WEEKDAY_ORDER.map((dayKey) => {
                    const isSelected = selectedWeekday === dayKey;
                    const isToday = todayWeekday === dayKey;
                    const sourceDays = editingWeekly ? draftDays : weeklyMenu?.days;
                    const dayObj = sourceDays?.[dayKey];
                    const hasDish = Boolean(
                      dayObj?.breakfast?.trim() ||
                        dayObj?.lunch?.trim() ||
                        dayObj?.dinner?.trim()
                    );
                    return (
                      <button
                        key={dayKey}
                        type="button"
                        onClick={() => setSelectedWeekday(dayKey)}
                        className={`min-h-[46px] min-w-[72px] px-3.5 py-2 rounded-xl border text-center transition-colors cursor-pointer relative ${
                          isSelected
                            ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                            : 'bg-[#F7F8F5] border-[#E3E9E4] text-[#14201A] hover:bg-[#EAF4EE]'
                        }`}
                      >
                        <span className="block text-xs sm:text-sm font-bold">
                          {lang === 'en'
                            ? WEEKDAY_LABELS[dayKey].shortEn
                            : WEEKDAY_LABELS[dayKey].shortBn}
                        </span>
                        <span
                          className={`mt-1 mx-auto block w-1.5 h-1.5 rounded-full ${
                            isToday
                              ? 'bg-[#F97316]'
                              : hasDish
                                ? isSelected
                                  ? 'bg-white/70'
                                  : 'bg-[#0B5D3B]/45'
                                : 'bg-transparent'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-4 sm:p-5">
                {editingWeekly ? (
                  <form onSubmit={handleSaveWeekly} className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                      <span className="text-sm font-bold text-[#0B5D3B]">
                        {lang === 'en'
                          ? WEEKDAY_LABELS[selectedWeekday].en
                          : WEEKDAY_LABELS[selectedWeekday].bn}
                      </span>
                      <button
                        type="button"
                        onClick={handleFillStarterPreset}
                        className="min-h-[40px] px-3 rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] hover:bg-[#EAF4EE] text-xs font-bold text-[#0B5D3B] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#F97316]" />
                        <span>{bi('নমুনা মেনু বসান', 'Fill sample week')}</span>
                      </button>
                    </div>

                    {visibleSlots.map((slot) => (
                      <div key={slot}>
                        <label
                          htmlFor={`weekly-${selectedWeekday}-${slot}`}
                          className="block text-xs sm:text-sm font-semibold text-[#14201A] mb-1.5"
                        >
                          {lang === 'en'
                            ? MEAL_SLOT_LABELS[slot].en
                            : MEAL_SLOT_LABELS[slot].bn}
                        </label>
                        <input
                          id={`weekly-${selectedWeekday}-${slot}`}
                          type="text"
                          maxLength={MENU_CONSTRAINTS.DISH_MAX}
                          value={selectedDayData[slot]}
                          onChange={(e) =>
                            handleDraftField(selectedWeekday, slot, e.target.value)
                          }
                          placeholder={bi(
                            'যেমন: ভাত, ডাল ও মাছ ভুনা',
                            'e.g. Rice, dal & fish curry'
                          )}
                          className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                        />
                      </div>
                    ))}

                    <div>
                      <label
                        htmlFor={`weekly-${selectedWeekday}-note`}
                        className="block text-xs sm:text-sm font-semibold text-[#14201A] mb-1.5"
                      >
                        {bi('মন্তব্য (ঐচ্ছিক)', 'Note (optional)')}
                      </label>
                      <input
                        id={`weekly-${selectedWeekday}-note`}
                        type="text"
                        maxLength={MENU_CONSTRAINTS.NOTE_MAX}
                        value={selectedDayData.note ?? ''}
                        onChange={(e) =>
                          handleDraftField(selectedWeekday, 'note', e.target.value)
                        }
                        placeholder={bi(
                          'যেমন: ডিম/সবজি বিকল্প থাকবে',
                          'e.g. Egg/veg option available'
                        )}
                        className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                      />
                    </div>

                    <label className="flex items-center gap-2.5 text-sm text-[#14201A] cursor-pointer min-h-[44px]">
                      <input
                        type="checkbox"
                        checked={notifyWeeklyMembers}
                        onChange={(e) => setNotifyWeeklyMembers(e.target.checked)}
                        className="w-4 h-4 accent-[#0B5D3B] rounded"
                      />
                      <span>
                        {bi(
                          'সব সদস্যকে নোটিফিকেশন পাঠান',
                          'Notify all mess members'
                        )}
                      </span>
                    </label>

                    <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                      <button
                        type="submit"
                        disabled={savingWeekly || !isOnline}
                        className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                      >
                        {savingWeekly ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Check className="w-4 h-4" />
                        )}
                        <span>{t('common.save')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={savingWeekly}
                        onClick={() => setEditingWeekly(false)}
                        className="flex-1 min-h-[48px] px-5 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-sm font-semibold text-[#14201A] cursor-pointer"
                      >
                        {t('common.cancel')}
                      </button>
                    </div>
                  </form>
                ) : !hasAnyMenuContent(weeklyMenu?.days) ? (
                  <div className="rounded-xl bg-[#F7F8F5] border border-dashed border-[#E3E9E4] p-6 text-center space-y-3">
                    <ChefHat className="w-9 h-9 text-[#0B5D3B]/60 mx-auto" />
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-[#14201A]">
                        {bi(
                          'এখনও সাপ্তাহিক মেনু সাজানো হয়নি',
                          'No weekly menu has been set yet'
                        )}
                      </p>
                      <p className="text-xs text-[#5B6B62]">
                        {canEditMenu
                          ? bi(
                              'নিচের বাটন থেকে পুরো সপ্তাহের মেনু সহজেই সাজিয়ে নিন।',
                              'Tap below to set up your mess weekly menu.'
                            )
                          : bi(
                              'ম্যানেজার সাপ্তাহিক মেনু যোগ করলে এখানে দেখা যাবে।',
                              'Once the manager adds a weekly menu, it will appear here.'
                            )}
                      </p>
                    </div>
                    {canEditMenu && (
                      <button
                        type="button"
                        onClick={handleOpenWeeklyEditor}
                        className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>{bi('সাপ্তাহিক মেনু সেট করুন', 'Set weekly menu')}</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 pb-1">
                      <span className="text-sm font-bold text-[#0B5D3B]">
                        {lang === 'en'
                          ? WEEKDAY_LABELS[selectedWeekday].en
                          : WEEKDAY_LABELS[selectedWeekday].bn}
                        {selectedWeekday === todayWeekday && (
                          <span className="ml-2 rounded-full bg-[#FFF7ED] text-[#C2410C] px-2 py-0.5 text-[11px] font-bold">
                            {t('common.today')}
                          </span>
                        )}
                      </span>
                    </div>
                    {visibleSlots.map((slot) =>
                      renderSlotRow(slot, selectedDayData[slot], false, false)
                    )}
                    {selectedDayData.note && (
                      <p className="text-xs text-[#5B6B62] px-1 pt-1">
                        {bi('নোট:', 'Note:')} {selectedDayData.note}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Daily Overrides & Special Meal Schedule */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E3E9E4] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-[#14201A]">
                    {bi(
                      'তারিখভিত্তিক পরিবর্তন ও বিশেষ খাবার',
                      'Date overrides & special meals'
                    )}
                  </h3>
                  <p className="text-xs text-[#5B6B62]">
                    {bi(
                      'মেহমান, উৎসব বা বিশেষ খাবারের জন্য নির্দিষ্ট দিনের মেনু বদলান',
                      'Customize menu for a specific date or special dinner'
                    )}
                  </p>
                </div>
                {canEditMenu && (
                  <button
                    type="button"
                    onClick={() => openOverrideModalForDate(todayYMD)}
                    className="min-h-[44px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{bi('তারিখ বদলান', 'Set date menu')}</span>
                  </button>
                )}
              </div>

              <div className="p-4 sm:p-5">
                {recentAndUpcomingOverrides.length === 0 ? (
                  <p className="text-sm text-[#5B6B62]">
                    {bi(
                      'সাম্প্রতিক বা আসন্ন কোনো তারিখে মেনু পরিবর্তন নেই।',
                      'No recent or upcoming date overrides scheduled.'
                    )}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {recentAndUpcomingOverrides.map((ov) => {
                      const hasSpecial =
                        ov.specialFlags.breakfast ||
                        ov.specialFlags.lunch ||
                        ov.specialFlags.dinner;
                      return (
                        <div
                          key={ov.id}
                          className={`rounded-xl border p-3.5 flex items-start justify-between gap-3 ${
                            hasSpecial
                              ? 'bg-[#FFF7ED]/70 border-[#F97316]/35'
                              : 'bg-[#F7F8F5] border-[#E3E9E4]'
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0B5D3B]">
                                <Calendar className="w-3.5 h-3.5" />
                                {formatDisplayDate(ov.date, lang)}
                              </span>
                              {ov.date === todayYMD && (
                                <span className="rounded-full bg-[#0B5D3B] text-white px-2 py-0.5 text-[10px] font-bold">
                                  {t('common.today')}
                                </span>
                              )}
                              {hasSpecial && (
                                <span className="rounded-full bg-[#F97316] text-white px-2 py-0.5 text-[10px] font-bold inline-flex items-center gap-1">
                                  <Sparkles className="w-3 h-3" />
                                  {bi('বিশেষ খাবার', 'Special')}
                                </span>
                              )}
                            </div>
                            <div className="text-xs sm:text-sm text-[#14201A] space-y-0.5">
                              {breakfastEnabled && ov.breakfast && (
                                <p>
                                  <span className="font-semibold text-[#5B6B62]">
                                    {t('home.breakfast')}:
                                  </span>{' '}
                                  {ov.breakfast}
                                </p>
                              )}
                              {ov.lunch && (
                                <p>
                                  <span className="font-semibold text-[#5B6B62]">
                                    {t('home.lunch')}:
                                  </span>{' '}
                                  {ov.lunch}
                                </p>
                              )}
                              {ov.dinner && (
                                <p>
                                  <span className="font-semibold text-[#5B6B62]">
                                    {t('home.dinner')}:
                                  </span>{' '}
                                  {ov.dinner}
                                </p>
                              )}
                              {ov.note && (
                                <p className="text-xs text-[#5B6B62]">{ov.note}</p>
                              )}
                            </div>
                          </div>

                          {canEditMenu && (
                            <button
                              type="button"
                              onClick={() => openOverrideModalForDate(ov.date)}
                              aria-label={bi('এডিট করুন', 'Edit')}
                              className="w-10 h-10 rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </>
        ) : (
          /* Food Rating Analytics Tab */
          <div className="space-y-5">
            {/* Strict Anonymity Guarantee Banner */}
            <div className="rounded-2xl bg-[#EAF4EE] border border-[#0B5D3B]/20 px-4 py-3.5 flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-[#0B5D3B] shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm text-[#063D27] leading-relaxed">
                <p className="font-bold">
                  {bi(
                    '১০০% গোপন খাবারের রেটিং',
                    '100% Anonymous Food Ratings'
                  )}
                </p>
                <p className="mt-0.5 text-[#063D27]/85">
                  {bi(
                    'কে কোন রেটিং বা মন্তব্য দিয়েছেন তা ম্যানেজার বা কোনো সদস্যই দেখতে পান না। কেবল গড় স্কোর ও গোপন মতামত এখানে দেখানো হয়।',
                    'Neither managers nor members can see who submitted a rating or comment. Only aggregate scores and anonymous feedback are shown.'
                  )}
                </p>
              </div>
            </div>

            {analytics.totalRatings === 0 ? (
              <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-8 text-center space-y-3">
                <Star className="w-10 h-10 text-[#F97316] mx-auto" />
                <div className="space-y-1">
                  <p className="text-base font-bold text-[#14201A]">
                    {bi('এখনও কোনো খাবারের রেটিং আসেনি', 'No food ratings yet')}
                  </p>
                  <p className="text-xs sm:text-sm text-[#5B6B62]">
                    {bi(
                      'মিল ট্যাব থেকে সদস্যরা আজ বা আগের দিনের খাবারে রেটিং দিলে এখানে গড় ও বিশ্লেষণ দেখা যাবে।',
                      'Once members rate today’s or past meals in the Meals tab, averages and feedback appear here.'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/app/meal${messQuery}`)}
                  className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold cursor-pointer"
                >
                  {bi('মিল ট্যাবে যান', 'Go to Meals')}
                </button>
              </section>
            ) : (
              <>
                {/* Overview Score + Distribution */}
                <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-[#5B6B62]">
                        {bi('মেসের সামগ্রিক মান', 'Overall food score')}
                      </p>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="text-3xl sm:text-4xl font-extrabold text-[#14201A] tabular-nums">
                          {analytics.overallAverage.toFixed(1)}
                        </span>
                        <span className="text-sm font-semibold text-[#5B6B62]">
                          / 5
                        </span>
                        <span className="inline-flex items-center gap-0.5 text-[#F97316]">
                          <Star className="w-5 h-5 fill-[#F97316]" />
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#5B6B62] tabular-nums">
                        {bi(
                          `মোট ${analytics.totalRatings}টি গোপন রেটিং`,
                          `${analytics.totalRatings} anonymous ratings`
                        )}
                      </p>
                    </div>

                    <div className="flex-1 max-w-sm space-y-1.5">
                      {(['5', '4', '3', '2', '1'] as FoodRatingStarKey[]).map((k) => {
                        const cnt = analytics.distribution[k];
                        const pct =
                          analytics.totalRatings > 0
                            ? Math.round((cnt / analytics.totalRatings) * 100)
                            : 0;
                        return (
                          <div key={k} className="flex items-center gap-2 text-xs">
                            <span className="w-8 font-bold text-[#14201A] tabular-nums shrink-0">
                              {k} ★
                            </span>
                            <div className="flex-1 h-2.5 rounded-full bg-[#F1F5F2] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#F97316]"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="w-10 text-right text-[#5B6B62] tabular-nums shrink-0">
                              {cnt}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Meal Breakdown Chips */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-2 border-t border-[#E3E9E4]">
                    {visibleSlots.map((slot) => {
                      const b = analytics.mealBreakdown[slot];
                      return (
                        <div
                          key={slot}
                          className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3.5 py-2.5"
                        >
                          <p className="text-xs font-semibold text-[#5B6B62]">
                            {lang === 'en'
                              ? MEAL_SLOT_LABELS[slot].en
                              : MEAL_SLOT_LABELS[slot].bn}
                          </p>
                          <p className="mt-0.5 text-base font-bold text-[#14201A] tabular-nums">
                            {b.count > 0 ? `${b.average.toFixed(1)} ★` : '—'}
                          </p>
                          <p className="text-[11px] text-[#5B6B62] tabular-nums">
                            {bi(`${b.count} রেটিং`, `${b.count} ratings`)}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Top Dishes & Needs Improvement */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-[#0B5D3B]" />
                      <h3 className="text-sm sm:text-base font-bold text-[#14201A]">
                        {bi('সবচেয়ে পছন্দের খাবার', 'Top-rated dishes')}
                      </h3>
                    </div>
                    {analytics.topDishes.length === 0 ? (
                      <p className="text-xs text-[#5B6B62]">
                        {bi('খাবারের নামসহ রেটিং এলে এখানে দেখাবে।', 'Dishes appear once named menus are rated.')}
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {analytics.topDishes.map((d, idx) => (
                          <li
                            key={`${d.meal}_${idx}`}
                            className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3 py-2.5 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-[#14201A] truncate">
                                {d.menuText}
                              </p>
                              <p className="text-[11px] text-[#5B6B62]">
                                {lang === 'en'
                                  ? MEAL_SLOT_LABELS[d.meal].en
                                  : MEAL_SLOT_LABELS[d.meal].bn}{' '}
                                · {bi(`${d.count} রেটিং`, `${d.count} ratings`)}
                              </p>
                            </div>
                            <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-1 text-xs font-bold tabular-nums shrink-0">
                              {d.average.toFixed(1)} ★
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <TrendingDown className="w-4 h-4 text-[#F97316]" />
                      <h3 className="text-sm sm:text-base font-bold text-[#14201A]">
                        {bi('উন্নতির সুযোগ', 'Needs improvement')}
                      </h3>
                    </div>
                    {analytics.lowDishes.length === 0 ? (
                      <p className="text-xs text-[#5B6B62]">
                        {bi(
                          '৪★-এর নিচে কোনো খাবার নেই — সব খাবার ভালো স্কোর পেয়েছে।',
                          'No dishes below 4.0★ — everything scored well.'
                        )}
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {analytics.lowDishes.map((d, idx) => (
                          <li
                            key={`${d.meal}_low_${idx}`}
                            className="rounded-xl bg-[#FFF7ED]/70 border border-[#F97316]/25 px-3 py-2.5 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-[#14201A] truncate">
                                {d.menuText}
                              </p>
                              <p className="text-[11px] text-[#5B6B62]">
                                {lang === 'en'
                                  ? MEAL_SLOT_LABELS[d.meal].en
                                  : MEAL_SLOT_LABELS[d.meal].bn}{' '}
                                · {bi(`${d.count} রেটিং`, `${d.count} ratings`)}
                              </p>
                            </div>
                            <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30 px-2.5 py-1 text-xs font-bold tabular-nums shrink-0">
                              {d.average.toFixed(1)} ★
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>

                {/* Anonymous Member Feedback Feed */}
                <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <MessageSquareText className="w-4 h-4 text-[#0B5D3B]" />
                    <h3 className="text-sm sm:text-base font-bold text-[#14201A]">
                      {bi('গোপন মতামতসমূহ', 'Anonymous feedback')}
                    </h3>
                  </div>
                  {analytics.recentComments.length === 0 ? (
                    <p className="text-xs sm:text-sm text-[#5B6B62]">
                      {bi(
                        'এখনও কোনো লিখিত মতামত আসেনি।',
                        'No written comments submitted yet.'
                      )}
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {analytics.recentComments.map((c) => (
                        <div
                          key={c.id}
                          className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3.5 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30 px-2 py-0.5 text-xs font-bold tabular-nums">
                                {c.stars} ★
                              </span>
                              <span className="text-xs font-semibold text-[#0B5D3B]">
                                {lang === 'en'
                                  ? MEAL_SLOT_LABELS[c.meal].en
                                  : MEAL_SLOT_LABELS[c.meal].bn}
                              </span>
                              {c.menuText && (
                                <span className="text-xs text-[#5B6B62] truncate max-w-[180px]">
                                  · {c.menuText}
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] text-[#5B6B62]">
                              {formatDisplayDate(c.date, lang)}
                            </span>
                          </div>
                          <p className="text-sm text-[#14201A] break-words">
                            {c.text}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </main>

      {/* Daily Override / Special Meal Modal */}
      {overrideModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-xl max-h-[90dvh] overflow-y-auto">
            <div className="sticky top-0 bg-white px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-2">
              <h3 className="text-base sm:text-lg font-bold text-[#14201A]">
                {bi('নির্দিষ্ট দিনের মেনু পরিবর্তন', 'Custom date menu')}
              </h3>
              <button
                type="button"
                onClick={() => setOverrideModalOpen(false)}
                aria-label={t('common.close')}
                className="w-10 h-10 rounded-xl hover:bg-[#F7F8F5] flex items-center justify-center text-[#5B6B62] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveOverride} className="p-5 space-y-4">
              <div>
                <label
                  htmlFor="ov-date"
                  className="block text-sm font-semibold text-[#14201A] mb-1.5"
                >
                  {bi('তারিখ', 'Date')}
                </label>
                <input
                  id="ov-date"
                  type="date"
                  required
                  value={ovDate}
                  onChange={(e) => handleOvDateChange(e.target.value)}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>

              {visibleSlots.map((slot) => {
                const value =
                  slot === 'breakfast'
                    ? ovBreakfast
                    : slot === 'lunch'
                      ? ovLunch
                      : ovDinner;
                const setVal =
                  slot === 'breakfast'
                    ? setOvBreakfast
                    : slot === 'lunch'
                      ? setOvLunch
                      : setOvDinner;
                const defaultHint = ovDefaultDay[slot];
                return (
                  <div
                    key={slot}
                    className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`ov-slot-${slot}`}
                        className="text-sm font-bold text-[#14201A]"
                      >
                        {lang === 'en'
                          ? MEAL_SLOT_LABELS[slot].en
                          : MEAL_SLOT_LABELS[slot].bn}
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C2410C] cursor-pointer min-h-[32px]">
                        <input
                          type="checkbox"
                          checked={ovSpecial[slot]}
                          onChange={(e) =>
                            setOvSpecial((prev) => ({
                              ...prev,
                              [slot]: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 accent-[#F97316] rounded"
                        />
                        <span>{bi('বিশেষ খাবার', 'Special')}</span>
                      </label>
                    </div>
                    <input
                      id={`ov-slot-${slot}`}
                      type="text"
                      maxLength={MENU_CONSTRAINTS.DISH_MAX}
                      value={value}
                      onChange={(e) => setVal(e.target.value)}
                      placeholder={
                        defaultHint
                          ? bi(
                              `নিয়মিত: ${defaultHint}`,
                              `Default: ${defaultHint}`
                            )
                          : bi('নতুন মেনু লিখুন', 'Enter custom menu')
                      }
                      className="w-full min-h-[46px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                    />
                  </div>
                );
              })}

              <div>
                <label
                  htmlFor="ov-note"
                  className="block text-sm font-semibold text-[#14201A] mb-1.5"
                >
                  {bi('বিশেষ নোট (ঐচ্ছিক)', 'Special note (optional)')}
                </label>
                <input
                  id="ov-note"
                  type="text"
                  maxLength={MENU_CONSTRAINTS.NOTE_MAX}
                  value={ovNote}
                  onChange={(e) => setOvNote(e.target.value)}
                  placeholder={bi(
                    'যেমন: রাত ৯টায় খাওয়া হবে',
                    'e.g. Dinner served at 9 PM'
                  )}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>

              {(ovSpecial.breakfast || ovSpecial.lunch || ovSpecial.dinner) && (
                <label className="flex items-center gap-2.5 text-sm text-[#14201A] cursor-pointer min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={ovNotifySpecial}
                    onChange={(e) => setOvNotifySpecial(e.target.checked)}
                    className="w-4 h-4 accent-[#F97316] rounded"
                  />
                  <span>
                    {bi(
                      'বিশেষ খাবারের নোটিফিকেশন সদস্যদের পাঠান',
                      'Notify mess members about special meal'
                    )}
                  </span>
                </label>
              )}

              <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                <button
                  type="submit"
                  disabled={savingOverride || !isOnline}
                  className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {savingOverride ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Check className="w-4 h-4" />
                  )}
                  <span>{t('common.save')}</span>
                </button>

                {overridesByDate.has(ovDate) && (
                  <button
                    type="button"
                    disabled={savingOverride || !isOnline}
                    onClick={() => void handleClearOverride()}
                    className="min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#FEF2F2] hover:text-[#DC2626] text-sm font-semibold text-[#5B6B62] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>{bi('নিয়মিতে ফেরান', 'Reset')}</span>
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
