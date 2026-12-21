import React, { useEffect, useMemo, useState } from 'react';
import {
  Navigate,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BedDouble,
  Bell,
  Calculator,
  Calendar,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  CloudUpload,
  Eye,
  FileText,
  Home,
  Inbox,
  LayoutGrid,
  Lock,
  Megaphone,
  Pencil,
  Plus,
  ReceiptText,
  Send,
  ShieldAlert,
  ShoppingBasket,
  Sparkles,
  UserCheck,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import { AppUpdateBanner } from '../components/AppUpdateBanner';
import { DeactivatedMessBanner } from '../components/DeactivatedMessBanner';
import { DepositRequestSheet } from '../components/DepositRequestSheet';
import { MealRequestSheet } from '../components/MealRequestSheet';
import { MemberAdvanceSection } from '../components/MemberAdvanceSection';
import { NotificationBell } from '../components/NotificationCentre';
import { OfflineBanner } from '../components/OfflineBanner';
import {
  FineSheet,
  LeaveSheet,
  MealPlanSheet,
} from '../components/PlanLeaveFineSheets';
import { SettlementSlipModal } from '../components/SettlementSlipModal';
import {
  currentPlanForMember,
  isOnApprovedLeave,
  summarizeWeeklyPlan,
} from '../lib/planLeaveFineEngine';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useNotifications } from '../contexts/NotificationContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { formatTaka } from '../lib/bazarEngine';
import {
  addDaysYMD,
  formatDisplayDate,
  getDhakaNowHHMM,
  getMessMonthRange,
  getTodayDhakaYMD,
} from '../lib/dateUtils';
import type { BazarBooking } from '../lib/bazarBookingEngine';
import { subscribeMessBookings } from '../lib/bazarBookingService';
import type { DutyOverride } from '../lib/dutyEngine';
import { subscribeDutyOverrides } from '../lib/dutyService';
import {
  formatSignedTaka,
  getDepositMethodLabel,
} from '../lib/financeEngine';
import {
  computeHisab,
  formatBalanceLabel,
  formatMealRate,
} from '../lib/hisabEngine';
import {
  getCachedHisabSnapshot,
  subscribeHisabMonthData,
  type HisabRawSnapshot,
} from '../lib/hisabService';
import { formatTimeLocalized, type TranslationKey } from '../lib/i18n';
import {
  computeEntryTotalWeight,
  formatMealNumber,
  getEnabledMeals,
  getMemberEligibilityForDate,
  isMealLockedForMember,
  mealEntryKey,
  resolveMemberDayMeal,
  type MealEntry,
  type MealType,
} from '../lib/mealEngine';
import { saveMealEntry } from '../lib/mealService';
import type {
  MealRequest,
  MealRequestType,
  MealSurvey,
} from '../lib/mealRequestEngine';
import {
  subscribeMessMealRequests,
  subscribeMessSurveys,
} from '../lib/mealRequestService';
import {
  buildMemberMonthTimeline,
  computeMemberBazarAndDepositStats,
  computeMemberDutyOverview,
  resolveTargetMemberAccess,
  type MemberTimelineKind,
} from '../lib/memberDashboardEngine';
import type { MessMember } from '../lib/messService';
import { type ExitSettlementRecord } from '../lib/exitSettlementEngine';
import { subscribeMemberExitSettlements } from '../lib/exitSettlementService';
import { getLockedMonthToast } from '../lib/monthCloseEngine';
import { partitionAndSortNotices, type Notice } from '../lib/noticeEngine';
import { subscribeMessNotices } from '../lib/noticeService';
import { buildFrozenHisabView } from '../lib/reportEngine';

const BOTTOM_NAV_ITEMS: {
  id: 'home' | 'meal' | 'bazar' | 'hisab' | 'more';
  labelKey: TranslationKey;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}[] = [
  { id: 'home', labelKey: 'nav.home', icon: Home },
  { id: 'meal', labelKey: 'nav.meal', icon: UtensilsCrossed },
  { id: 'bazar', labelKey: 'nav.bazar', icon: ShoppingBasket },
  { id: 'hisab', labelKey: 'nav.hisab', icon: Calculator },
  { id: 'more', labelKey: 'nav.more', icon: LayoutGrid },
];

const ProfileAvatar: React.FC<{ member: MessMember }> = ({ member }) => {
  const [imgErr, setImgErr] = useState(false);
  const initial = member.name.trim().slice(0, 1).toUpperCase() || 'স';

  if (member.photoURL && !imgErr) {
    return (
      <img
        src={member.photoURL}
        alt={member.name}
        referrerPolicy="no-referrer"
        onError={() => setImgErr(true)}
        className="w-16 h-16 rounded-full object-cover border-2 border-white/80 shadow-sm shrink-0"
      />
    );
  }

  return (
    <span className="w-16 h-16 rounded-full bg-white/15 border-2 border-white/65 text-white font-extrabold text-xl flex items-center justify-center shrink-0">
      {initial}
    </span>
  );
};

function getTimelineIconConfig(kind: MemberTimelineKind) {
  switch (kind) {
    case 'deposit':
      return { Icon: Wallet, tint: 'bg-[#EAF4EE] text-[#0B5D3B]' };
    case 'bazar':
      return { Icon: ShoppingBasket, tint: 'bg-[#FFF7ED] text-[#F97316]' };
    case 'fixed':
      return { Icon: ReceiptText, tint: 'bg-[#FEF2F2] text-[#DC2626]' };
    case 'meal':
    default:
      return { Icon: UtensilsCrossed, tint: 'bg-[#EAF4EE] text-[#0B5D3B]' };
  }
}

export const MyDashboardPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const {
    messes,
    selectedMess,
    members,
    rooms,
    monthsByKey,
    planLeave,
    messesLoading,
    membersLoading,
    selectMess,
  } = useMess();
  const { isOnline, outboxItems, pendingCount, syncing, enqueueOfflineWrite } =
    useOfflineSync();
  const { notifications } = useNotifications();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();

  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [planSheetOpen, setPlanSheetOpen] = useState(false);
  const [leaveSheetOpen, setLeaveSheetOpen] = useState(false);
  const [fineSheetOpen, setFineSheetOpen] = useState(false);

  const urlMessId = searchParams.get('mess');
  const requestedMemberId = searchParams.get('member');

  // Sync mess from deep link if needed
  useEffect(() => {
    if (!urlMessId || !selectedMess || urlMessId === selectedMess.id) return;
    const target = messes.find((m) => m.id === urlMessId);
    if (target && target.myStatus === 'active' && !target.closed && !target.deactivated) {
      void selectMess(urlMessId);
    }
  }, [urlMessId, selectedMess, messes, selectMess]);

  const todayYMD = getTodayDhakaYMD();
  const [nowHHMM, setNowHHMM] = useState<string>(() => getDhakaNowHHMM());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowHHMM(getDhakaNowHHMM());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const monthStartDay = selectedMess?.monthStartDay ?? 1;
  const currentMonthRange = useMemo(
    () => getMessMonthRange(todayYMD, monthStartDay),
    [todayYMD, monthStartDay]
  );

  const [hisabRaw, setHisabRaw] = useState<HisabRawSnapshot | null>(() =>
    selectedMess ? getCachedHisabSnapshot(selectedMess.id, currentMonthRange) : null
  );
  const [notices, setNotices] = useState<Notice[]>([]);
  const [dutyOverrides, setDutyOverrides] = useState<DutyOverride[]>([]);
  const [bookings, setBookings] = useState<BazarBooking[]>([]);
  const [mealRequests, setMealRequests] = useState<MealRequest[]>([]);
  const [surveys, setSurveys] = useState<MealSurvey[]>([]);
  const [optimisticTodayMeals, setOptimisticTodayMeals] = useState<
    Map<string, MealEntry>
  >(() => new Map());
  const [savingMealSlot, setSavingMealSlot] = useState<MealType | null>(null);
  const [depositRequestOpen, setDepositRequestOpen] = useState(false);
  const [mealRequestState, setMealRequestState] = useState<{
    open: boolean;
    defaultType: MealRequestType;
    defaultMeals?: MealType[];
  }>({ open: false, defaultType: 'off' });
  const [showAllTimeline, setShowAllTimeline] = useState(false);
  const [exitSettlements, setExitSettlements] = useState<ExitSettlementRecord[]>([]);
  const [slipModalOpen, setSlipModalOpen] = useState(false);

  const messId = selectedMess?.id ?? null;
  const mealSettings = selectedMess?.mealSettings ?? null;
  const myStatus = selectedMess?.myStatus ?? null;

  useEffect(() => {
    if (!messId || !mealSettings) return;
    setHisabRaw(getCachedHisabSnapshot(messId, currentMonthRange));
    const unsubscribe = subscribeHisabMonthData({
      messId,
      monthRange: currentMonthRange,
      mealSettings,
      onData: (snap) => {
        setHisabRaw(snap);
      },
      onError: (err) => {
        console.error('Failed to subscribe my dashboard hisab data:', err);
      },
    });
    return () => unsubscribe();
  }, [messId, mealSettings, currentMonthRange]);

  useEffect(() => {
    if (!messId) return;
    const unsub = subscribeMessNotices(
      messId,
      (list) => setNotices(list),
      () => {}
    );
    return () => unsub();
  }, [messId]);

  useEffect(() => {
    if (!messId || myStatus === 'left') {
      setDutyOverrides([]);
      setBookings([]);
      setMealRequests([]);
      setSurveys([]);
      return;
    }
    const unsubDuty = subscribeDutyOverrides(
      messId,
      (list) => setDutyOverrides(list),
      () => {}
    );
    const unsubBookings = subscribeMessBookings(
      messId,
      (list) => setBookings(list),
      () => {}
    );
    const unsubMealReqs = subscribeMessMealRequests(
      messId,
      (list) => setMealRequests(list),
      () => {}
    );
    const unsubSurveys = subscribeMessSurveys(
      messId,
      (list) => setSurveys(list),
      () => {}
    );
    return () => {
      unsubDuty();
      unsubBookings();
      unsubMealReqs();
      unsubSurveys();
    };
  }, [messId, myStatus]);

  const isActiveManager = Boolean(
    selectedMess &&
      selectedMess.myRole === 'manager' &&
      selectedMess.myStatus === 'active'
  );

  const access = useMemo(
    () =>
      resolveTargetMemberAccess({
        members,
        viewerUid: user?.uid,
        isActiveManager,
        requestedMemberId,
      }),
    [members, user?.uid, isActiveManager, requestedMemberId]
  );

  const targetMember = access.targetMember;
  const isManagerView = access.isManagerView;

  useEffect(() => {
    if (!messId || !targetMember || !user?.uid) {
      setExitSettlements([]);
      return;
    }
    const unsub = subscribeMemberExitSettlements({
      messId,
      member: targetMember,
      isManager: isActiveManager,
      viewerUid: user.uid,
      onData: (rows) => setExitSettlements(rows),
    });
    return () => unsub();
  }, [messId, targetMember?.id, targetMember?.uid, targetMember?.previousMemberId, isActiveManager, user?.uid]);

  const latestExitSettlement = useMemo(
    () => exitSettlements.find((s) => s.status === 'confirmed') ?? null,
    [exitSettlements]
  );

  // Scroll to deep-link #hash anchor when ready (e.g. from notification tap)
  useEffect(() => {
    if (!location.hash || !targetMember) return;
    const anchorId = location.hash.slice(1);
    if (!anchorId) return;
    const idTimer = window.setTimeout(() => {
      const el = document.getElementById(anchorId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 120);
    return () => window.clearTimeout(idTimer);
  }, [location.hash, targetMember?.id]);

  // Merge offline queued meal writes + optimistic taps with Firestore snapshot
  const mergedMealEntriesByKey = useMemo(() => {
    const base = new Map(hisabRaw?.mealEntriesByKey ?? []);
    if (selectedMess) {
      for (const q of outboxItems) {
        if (q.kind !== 'meal_upsert' || q.messId !== selectedMess.id) continue;
        const key = mealEntryKey(q.date, q.memberId);
        const weightsUsed = { ...q.mealSettings.weights };
        base.set(key, {
          id: key,
          date: q.date,
          memberId: q.memberId,
          breakfast: q.breakfast,
          lunch: q.lunch,
          dinner: q.dinner,
          guests: q.guests,
          weightsUsed,
          totalWeight: computeEntryTotalWeight({
            breakfast: q.breakfast,
            lunch: q.lunch,
            dinner: q.dinner,
            guests: q.guests,
            weightsUsed,
          }),
          updatedBy: q.actorUid,
        });
      }
    }
    for (const [k, v] of optimisticTodayMeals.entries()) {
      base.set(k, v);
    }
    return base;
  }, [hisabRaw?.mealEntriesByKey, outboxItems, selectedMess, optimisticTodayMeals]);

  const monthRecord = monthsByKey.get(currentMonthRange.monthKey) ?? null;
  const isClosedMonth = Boolean(
    monthRecord && monthRecord.status === 'closed' && monthRecord.snapshot
  );
  const isMonthLocked = monthRecord?.status === 'closed';

  const hisabView = useMemo(() => {
    if (!selectedMess) return null;
    if (isClosedMonth && monthRecord?.snapshot) {
      return buildFrozenHisabView(
        monthRecord.snapshot,
        members,
        currentMonthRange
      ).view;
    }
    if (!hisabRaw) return null;
    return computeHisab({
      members,
      monthRange: currentMonthRange,
      mealSettings: selectedMess.mealSettings,
      mealEntriesByKey: mergedMealEntriesByKey,
      bazarUpToMonth: hisabRaw.bazarUpToMonth,
      depositsUpToMonth: hisabRaw.depositsUpToMonth,
      fixedCostsUpToMonth: hisabRaw.fixedCostsUpToMonth,
      depositRequests: hisabRaw.depositRequests,
      monthsByKey,
      planLeave,
    });
  }, [
    selectedMess,
    isClosedMonth,
    monthRecord,
    members,
    currentMonthRange,
    hisabRaw,
    mergedMealEntriesByKey,
    monthsByKey,
    planLeave,
  ]);

  const targetHisabRow =
    targetMember && hisabView
      ? hisabView.byMemberId.get(targetMember.id) ?? null
      : null;

  const enabledMeals = useMemo(
    () => (selectedMess ? getEnabledMeals(selectedMess.mealSettings) : []),
    [selectedMess]
  );

  const todayEligibility = useMemo(() => {
    if (!targetMember) return 'left' as const;
    return getMemberEligibilityForDate(targetMember, todayYMD);
  }, [targetMember, todayYMD]);

  const todayResolvedMeal = useMemo(() => {
    if (!targetMember || !selectedMess) return null;
    const primaryKey = mealEntryKey(todayYMD, targetMember.id);
    const prevKey = targetMember.previousMemberId
      ? mealEntryKey(todayYMD, targetMember.previousMemberId)
      : null;
    const entry =
      mergedMealEntriesByKey.get(primaryKey) ??
      (prevKey ? mergedMealEntriesByKey.get(prevKey) : undefined);
    return resolveMemberDayMeal(
      targetMember,
      todayYMD,
      entry,
      selectedMess.mealSettings,
      planLeave
    );
  }, [targetMember, selectedMess, todayYMD, mergedMealEntriesByKey, planLeave]);

  const bazarAndDepositStats = useMemo(() => {
    if (!targetMember || !hisabRaw) return null;
    return computeMemberBazarAndDepositStats({
      targetMember,
      monthStartDate: currentMonthRange.startDate,
      monthEndDate: currentMonthRange.endDate,
      bazarUpToMonth: hisabRaw.bazarUpToMonth,
      depositsUpToMonth: hisabRaw.depositsUpToMonth,
      depositRequests: hisabRaw.depositRequests,
    });
  }, [targetMember, hisabRaw, currentMonthRange.startDate, currentMonthRange.endDate]);

  const queuedOwnDepositRequests = useMemo(() => {
    if (!selectedMess || isManagerView || !targetMember) return [];
    return outboxItems.filter(
      (q) => q.kind === 'deposit_request_create' && q.messId === selectedMess.id
    );
  }, [outboxItems, selectedMess, isManagerView, targetMember]);

  const dutyOverview = useMemo(() => {
    if (!targetMember || !selectedMess || selectedMess.myStatus === 'left') {
      return null;
    }
    return computeMemberDutyOverview({
      targetMember,
      todayYMD,
      dutySettings: selectedMess.dutySettings,
      members,
      overrides: dutyOverrides,
      bookings,
      bazarEntries: hisabRaw?.bazarUpToMonth,
      horizonDays: 30,
    });
  }, [
    targetMember,
    selectedMess,
    todayYMD,
    members,
    dutyOverrides,
    bookings,
    hisabRaw?.bazarUpToMonth,
  ]);

  const unreadActiveNotices = useMemo(() => {
    if (isManagerView || !user) return [];
    const { active } = partitionAndSortNotices(notices, todayYMD);
    return active.filter((n) => !n.seenBy.includes(user.uid));
  }, [isManagerView, user, notices, todayYMD]);

  const unreadMessNotifications = useMemo(() => {
    if (isManagerView || !selectedMess) return [];
    return notifications.filter(
      (n) => !n.read && (n.messId === selectedMess.id || n.link.messId === selectedMess.id)
    );
  }, [isManagerView, selectedMess, notifications]);

  const timelineItems = useMemo(() => {
    if (!targetMember || !selectedMess || !hisabRaw) return [];
    return buildMemberMonthTimeline({
      targetMember,
      monthKey: currentMonthRange.monthKey,
      monthStartDate: currentMonthRange.startDate,
      monthEndDate: currentMonthRange.endDate,
      todayYMD,
      mealSettings: selectedMess.mealSettings,
      mealEntriesByKey: mergedMealEntriesByKey,
      bazarUpToMonth: hisabRaw.bazarUpToMonth,
      depositsUpToMonth: hisabRaw.depositsUpToMonth,
      fixedCostsUpToMonth: hisabRaw.fixedCostsUpToMonth,
    });
  }, [
    targetMember,
    selectedMess,
    hisabRaw,
    currentMonthRange.monthKey,
    currentMonthRange.startDate,
    currentMonthRange.endDate,
    todayYMD,
    mergedMealEntriesByKey,
  ]);

  const visibleTimelineItems = showAllTimeline
    ? timelineItems
    : timelineItems.slice(0, 12);

  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="sticky top-[var(--env-bar-height)] lg:top-[calc(var(--env-bar-height)+64px)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-36 rounded-lg bg-[#EAF4EE] animate-pulse" />
        </header>
        <div className="max-w-[1280px] w-full mx-auto px-4 py-6 space-y-4 animate-pulse">
          <div className="h-36 rounded-2xl bg-white border border-[#E3E9E4]" />
          <div className="h-44 rounded-2xl bg-white border border-[#E3E9E4]" />
        </div>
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
  const roomMap = new Map(rooms.map((r) => [r.id, r.name]));
  const financeLoading = !hisabView && !isClosedMonth;

  const mealLabel = (meal: MealType) =>
    meal === 'breakfast'
      ? bi('সকাল', 'Breakfast')
      : meal === 'lunch'
        ? bi('দুপুর', 'Lunch')
        : bi('রাত', 'Dinner');

  const handleToggleTodayMeal = async (meal: MealType) => {
    if (!targetMember || !todayResolvedMeal || isManagerView || savingMealSlot) {
      return;
    }
    if (targetMember.status !== 'active' || todayEligibility !== 'eligible') {
      return;
    }
    if (isMonthLocked) {
      showToast(getLockedMonthToast(lang));
      return;
    }

    const lockedByCutoff =
      !isActiveManager &&
      isMealLockedForMember(meal, todayYMD, selectedMess.mealSettings, {
        todayYMD,
        nowHHMM,
      });

    if (lockedByCutoff) {
      if (!targetMember.isOffline && !isMonthLocked) {
        setMealRequestState({
          open: true,
          defaultType: todayResolvedMeal[meal] ? 'off' : 'on',
          defaultMeals: [meal],
        });
        return;
      }
      const cutoffText = formatTimeLocalized(
        selectedMess.mealSettings.cutoffs[meal],
        lang
      );
      showToast(
        bi(
          `${mealLabel(meal)} মিল বদলানোর সময় শেষ (${cutoffText})`,
          `Cutoff passed for ${mealLabel(meal)} (${cutoffText})`
        )
      );
      return;
    }

    const nextValue = !todayResolvedMeal[meal];
    const nextBreakfast =
      meal === 'breakfast' ? nextValue : todayResolvedMeal.breakfast;
    const nextLunch = meal === 'lunch' ? nextValue : todayResolvedMeal.lunch;
    const nextDinner = meal === 'dinner' ? nextValue : todayResolvedMeal.dinner;
    const key = mealEntryKey(todayYMD, targetMember.id);
    const weightsUsed = { ...selectedMess.mealSettings.weights };
    const safeBreakfast = selectedMess.mealSettings.breakfastEnabled
      ? nextBreakfast
      : false;

    const optimisticEntry: MealEntry = {
      id: key,
      date: todayYMD,
      memberId: targetMember.id,
      breakfast: safeBreakfast,
      lunch: nextLunch,
      dinner: nextDinner,
      guests: todayResolvedMeal.guests,
      weightsUsed,
      totalWeight: computeEntryTotalWeight({
        breakfast: safeBreakfast,
        lunch: nextLunch,
        dinner: nextDinner,
        guests: todayResolvedMeal.guests,
        weightsUsed,
      }),
      updatedBy: user.uid,
    };

    setOptimisticTodayMeals((prev) => {
      const next = new Map(prev);
      next.set(key, optimisticEntry);
      return next;
    });

    if (!isOnline) {
      enqueueOfflineWrite({
        id: `${selectedMess.id}_${key}`,
        kind: 'meal_upsert',
        messId: selectedMess.id,
        monthStartDay: selectedMess.monthStartDay,
        date: todayYMD,
        memberId: targetMember.id,
        memberName: targetMember.name,
        breakfast: optimisticEntry.breakfast,
        lunch: optimisticEntry.lunch,
        dinner: optimisticEntry.dinner,
        guests: optimisticEntry.guests,
        mealSettings: selectedMess.mealSettings,
        actorUid: user.uid,
        createdAtMs: Date.now(),
      });
      showToast(t('offline.savedLocally'));
      return;
    }

    setSavingMealSlot(meal);
    try {
      const saved = await saveMealEntry({
        messId: selectedMess.id,
        date: todayYMD,
        memberId: targetMember.id,
        breakfast: nextBreakfast,
        lunch: nextLunch,
        dinner: nextDinner,
        guests: todayResolvedMeal.guests,
        settings: selectedMess.mealSettings,
        actorUid: user.uid,
      });
      setOptimisticTodayMeals((prev) => {
        const next = new Map(prev);
        next.set(key, saved);
        return next;
      });
      showToast(
        bi(
          `আজকের ${mealLabel(meal)} ${nextValue ? 'চালু' : 'বন্ধ'} হয়েছে ✓`,
          `Today's ${mealLabel(meal)} turned ${nextValue ? 'on' : 'off'} ✓`
        )
      );
    } catch (err) {
      console.error('MyDashboard meal toggle failed:', err);
      setOptimisticTodayMeals((prev) => {
        const next = new Map(prev);
        next.delete(key);
        return next;
      });
      showToast(
        bi(
          'মিল পরিবর্তন করা যায়নি। আবার চেষ্টা করুন।',
          'Could not update meal. Please try again.'
        ),
        'error'
      );
    } finally {
      setSavingMealSlot(null);
    }
  };

  const mealRateLine = (() => {
    if (financeLoading && !hisabView) return '—';
    if (!hisabView || hisabView.isEmptyMonth || hisabView.hasNoBazar) {
      return bi(
        'এখনো বাজার হয়নি, মিল রেট হিসাব হয়নি',
        'No bazar yet — meal rate not calculated'
      );
    }
    if (hisabView.hasNoMeals) {
      return bi('এখনো মিল হিসাব হয়নি', 'No meals logged yet');
    }
    return bi(
      `চলতি মিল রেট ${formatMealRate(hisabView.mealRate)}`,
      `Current meal rate ${formatMealRate(hisabView.mealRate)}`
    );
  })();

  const handleManagerSwitchMember = (nextId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('mess', selectedMess.id);
    if (!nextId || (access.viewerMember && nextId === access.viewerMember.id)) {
      next.delete('member');
    } else {
      next.set('member', nextId);
    }
    setSearchParams(next);
  };

  const handleTimelineTap = (kind: MemberTimelineKind) => {
    if (!targetMember) return;
    const memberSuffix = `&member=${encodeURIComponent(targetMember.id)}`;
    switch (kind) {
      case 'deposit':
        navigate(
          `/app/deposits?mess=${selectedMess.id}&month=${currentMonthRange.monthKey}${memberSuffix}`
        );
        break;
      case 'bazar':
        navigate(
          `/app/bazar?mess=${selectedMess.id}&month=${currentMonthRange.monthKey}${memberSuffix}`
        );
        break;
      case 'fixed':
        navigate(
          `/app/fixed-costs?mess=${selectedMess.id}&month=${currentMonthRange.monthKey}`
        );
        break;
      case 'meal':
      default:
        navigate(`/app/meal?mess=${selectedMess.id}`);
        break;
    }
  };

  const todayBazarOnDuty = Boolean(
    dutyOverview?.todayBazar && !dutyOverview.todayBazar.done
  );
  const todayCleaningOnDuty = Boolean(
    dutyOverview?.todayCleaning && !dutyOverview.todayCleaning.done
  );

  const tomorrowYMD = addDaysYMD(todayYMD, 1);
  const myPendingMealRequestsCount = targetMember
    ? mealRequests.filter(
        (r) =>
          r.status === 'pending' &&
          (r.memberId === targetMember.id || r.requesterUid === user.uid)
      ).length
    : 0;
  const managerPendingMealRequestsCount = isActiveManager
    ? mealRequests.filter((r) => r.status === 'pending').length
    : 0;

  const unansweredSurvey =
    !isManagerView &&
    targetMember &&
    targetMember.status === 'active' &&
    !targetMember.isOffline
      ? [tomorrowYMD, todayYMD]
          .map((d) => surveys.find((s) => s.date === d) ?? null)
          .find((s) => s && !s.replies[user.uid]) ?? null
      : null;

  const showPendingMealReqAlert =
    isActiveManager && !isManagerView
      ? managerPendingMealRequestsCount > 0
      : myPendingMealRequestsCount > 0;

  const previewItemsCount =
    (unansweredSurvey ? 1 : 0) +
    (showPendingMealReqAlert ? 1 : 0) +
    (todayBazarOnDuty ? 1 : 0) +
    (todayCleaningOnDuty ? 1 : 0) +
    unreadActiveNotices.length +
    unreadMessNotifications.length +
    (bazarAndDepositStats?.recentDecidedRequests.length ?? 0);

  const targetRoomText = targetMember?.roomId
    ? (() => {
        const roomName = roomMap.get(targetMember.roomId);
        if (!roomName) return null;
        return targetMember.bed
          ? `${roomName} · ${bi('বেড', 'Bed')} ${targetMember.bed}`
          : roomName;
      })()
    : targetMember?.bed
      ? `${bi('বেড', 'Bed')} ${targetMember.bed}`
      : null;

  const canMemberRequestDeposit = Boolean(
    targetMember &&
      !isManagerView &&
      !isActiveManager &&
      targetMember.status === 'active' &&
      !targetMember.isOffline &&
      !isMonthLocked
  );

  const canMemberRequestMeal = Boolean(
    targetMember &&
      !isManagerView &&
      targetMember.status === 'active' &&
      !targetMember.isOffline &&
      !isMonthLocked
  );

  const sortedSelectableMembers = [...members].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
    if (a.role !== b.role) return a.role === 'manager' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Top Sticky Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:top-[calc(var(--env-bar-height)+64px)] z-30 h-16 bg-white border-b border-[#E3E9E4]">
        <div className="max-w-[1280px] mx-auto h-full px-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate(`/app${messQuery}`)}
              aria-label={t('common.back')}
              className="w-11 h-11 -ml-2 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-[#14201A] truncate">
                {isManagerView
                  ? bi('সদস্য ড্যাশবোর্ড', 'Member Dashboard')
                  : bi('আমার স্ক্রিন', 'My Dashboard')}
              </h1>
              <p className="text-xs font-medium text-[#5B6B62] truncate">
                {selectedMess.name}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {pendingCount > 0 && (
              <span
                title={bi(
                  `${pendingCount}টি এন্ট্রি sync বাকি`,
                  `${pendingCount} entries pending sync`
                )}
                className="inline-flex items-center gap-1 rounded-full bg-[#FFF7ED] border border-[#F97316]/30 text-[#C2410C] px-2.5 py-1 text-[11px] font-bold tabular-nums"
              >
                <CloudUpload
                  className={`w-3.5 h-3.5 ${syncing ? 'animate-pulse' : ''}`}
                />
                <span>{pendingCount}</span>
              </span>
            )}
            <NotificationBell />
          </div>
        </div>
      </header>

      <OfflineBanner />

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-3.5 sm:px-6 py-4 sm:py-5 pb-[calc(5.75rem+env(safe-area-inset-bottom,0px))] lg:pb-12 space-y-5">
        <AppUpdateBanner />
        {selectedMess.deactivated === true && (
          <DeactivatedMessBanner reason={selectedMess.deactivatedReason} />
        )}

        {/* Access Denied Guard for URL Tampering */}
        {access.accessDenied ? (
          <section
            role="alert"
            className="rounded-2xl bg-white border border-[#DC2626]/25 shadow-soft p-6 sm:p-8 text-center max-w-lg mx-auto space-y-4"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-[#14201A]">
                {bi(
                  'অন্য সদস্যের ব্যক্তিগত ড্যাশবোর্ড দেখা যাবে না',
                  "You cannot view another member's dashboard"
                )}
              </h2>
              <p className="text-sm text-[#5B6B62]">
                {bi(
                  'নিরাপত্তার জন্য আপনি শুধু নিজের ড্যাশবোর্ড দেখতে পারবেন।',
                  'For privacy, only your own personal dashboard is accessible.'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate(`/app/my${messQuery}`, { replace: true })}
              className="w-full sm:w-auto min-h-[48px] px-6 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base transition-colors cursor-pointer"
            >
              {bi('আমার ড্যাশবোর্ডে ফিরুন', 'Go to my dashboard')}
            </button>
          </section>
        ) : membersLoading && !targetMember ? (
          <div className="space-y-4 animate-pulse">
            <div className="h-36 rounded-2xl bg-white border border-[#E3E9E4]" />
            <div className="h-44 rounded-2xl bg-white border border-[#E3E9E4]" />
          </div>
        ) : !targetMember ? (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 text-center max-w-lg mx-auto space-y-4">
            <AlertCircle className="w-10 h-10 text-[#D97706] mx-auto" />
            <h2 className="text-lg font-bold text-[#14201A]">
              {bi('সদস্য খুঁজে পাওয়া যায়নি', 'Member not found')}
            </h2>
            <button
              type="button"
              onClick={() => navigate(`/app/my${messQuery}`, { replace: true })}
              className="min-h-[48px] px-6 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-sm transition-colors cursor-pointer"
            >
              {bi('আমার ড্যাশবোর্ডে ফিরুন', 'Go to my dashboard')}
            </button>
          </section>
        ) : (
          <>
            {/* Manager Read-Only Banner + Member Switcher + Quick Links */}
            {isManagerView && (
              <section
                role="status"
                className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/35 shadow-soft p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Eye className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#92400E]">
                        {bi(
                          'ম্যানেজার হিসেবে দেখছেন (শুধু দেখার জন্য)',
                          'Viewing as manager (read-only)'
                        )}
                      </div>
                      <p className="text-xs font-medium text-[#B45309] mt-0.5">
                        {bi(
                          'সরাসরি এডিট করতে নিচের বাটন ব্যবহার করুন।',
                          'Use the quick links below to edit in the original tab.'
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Quick Switch Member */}
                  <select
                    aria-label={bi('সদস্য বাছাই করুন', 'Select member')}
                    value={targetMember.id}
                    onChange={(e) => handleManagerSwitchMember(e.target.value)}
                    className="min-h-[44px] px-3 rounded-xl bg-white border border-[#D97706]/35 text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                  >
                    {sortedSelectableMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                        {m.isOffline ? ` (${bi('অফলাইন', 'Offline')})` : ''}
                        {m.status === 'left' ? ` (${bi('ছেড়েছেন', 'Left')})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  {targetMember.status === 'active' && (
                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          `/app/meal?mess=${selectedMess.id}&member=${encodeURIComponent(targetMember.id)}`
                        )
                      }
                      className="min-h-[40px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B] text-xs font-bold text-[#14201A] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <UtensilsCrossed className="w-3.5 h-3.5 text-[#0B5D3B]" />
                      <span>{bi('মিল বদলান', 'Edit meals')}</span>
                    </button>
                  )}

                  {targetMember.status === 'active' && (
                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          `/app/deposits?mess=${selectedMess.id}&month=${currentMonthRange.monthKey}&action=add&member=${encodeURIComponent(targetMember.id)}`
                        )
                      }
                      className="min-h-[40px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B] text-xs font-bold text-[#14201A] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#0B5D3B]" />
                      <span>{bi('জমা যোগ', 'Add deposit')}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      navigate(
                        `/app/members/${encodeURIComponent(targetMember.id)}${messQuery}`
                      )
                    }
                    className="min-h-[40px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B] text-xs font-bold text-[#14201A] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[#0B5D3B]" />
                    <span>{bi('তথ্য বদলান', 'Edit details')}</span>
                  </button>
                </div>
              </section>
            )}

            {/* Manager quick member picker on own dashboard too */}
            {!isManagerView && isActiveManager && members.length > 1 && (
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-white border border-[#E3E9E4] shadow-soft px-4 py-3">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#5B6B62]">
                  <UserCheck className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                  <span>{bi('অন্য সদস্যের ড্যাশবোর্ড দেখুন:', 'View another member:')}</span>
                </div>
                <select
                  aria-label={bi('সদস্য বাছাই করুন', 'Select member')}
                  value={targetMember.id}
                  onChange={(e) => handleManagerSwitchMember(e.target.value)}
                  className="min-h-[40px] max-w-[200px] px-3 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-xs sm:text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                >
                  {sortedSelectableMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                      {m.uid === user.uid ? ` (${bi('আমি', 'Me')})` : ''}
                      {m.isOffline ? ` (${bi('অফলাইন', 'Offline')})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* 1. Profile Header (Green Gradient matching MessHomeView) */}
            <section
              id="profile"
              className="rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white p-5 sm:p-6 shadow-soft"
            >
              <div className="flex items-start gap-4">
                <ProfileAvatar member={targetMember} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl sm:text-2xl font-bold tracking-tight break-words">
                      {targetMember.name}
                    </h2>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        targetMember.role === 'manager'
                          ? 'bg-[#F97316] text-white'
                          : 'bg-white/15 border border-white/50 text-white'
                      }`}
                    >
                      {targetMember.role === 'manager'
                        ? t('common.manager')
                        : t('common.member')}
                    </span>
                    {targetMember.isOffline && (
                      <span className="rounded-full bg-white/15 border border-white/40 text-white px-2.5 py-0.5 text-xs font-semibold">
                        {bi('অফলাইন সদস্য', 'Offline member')}
                      </span>
                    )}
                    {targetMember.status === 'left' && (
                      <span className="rounded-full bg-[#FEF2F2] text-[#DC2626] px-2.5 py-0.5 text-xs font-bold">
                        {t('common.left')}
                      </span>
                    )}
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-white/85 font-medium">
                    <span>{selectedMess.name}</span>
                    {targetRoomText && (
                      <span className="inline-flex items-center gap-1">
                        <BedDouble className="w-3.5 h-3.5 shrink-0" />
                        <span>{targetRoomText}</span>
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Calendar className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {bi('যোগদান:', 'Joined:')}{' '}
                        {formatDisplayDate(targetMember.joinDate, lang)}
                      </span>
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {targetMember.status === 'left' && (
              <section
                role="status"
                className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/30 px-4 py-3 flex items-center gap-2.5 text-[#92400E]"
              >
                <AlertCircle className="w-5 h-5 text-[#D97706] shrink-0" />
                <p className="text-sm font-semibold">
                  {targetMember.leaveDate
                    ? bi(
                        `${targetMember.name} মেস ছেড়ে গেছেন (${formatDisplayDate(targetMember.leaveDate, lang)})।`,
                        `${targetMember.name} left this mess (${formatDisplayDate(targetMember.leaveDate, lang)}).`
                      )
                    : bi(
                        `${targetMember.name} মেস ছেড়ে গেছেন।`,
                        `${targetMember.name} left this mess.`
                      )}
                </p>
              </section>
            )}

            {latestExitSettlement && (
              <section className="rounded-2xl bg-white dark:bg-[#141A16] border border-[#0B5D3B]/30 shadow-soft p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-[#14201A] dark:text-white">
                      {bi('মেস ছাড়ার চূড়ান্ত নিষ্পত্তি স্লিপ', 'Final Exit Settlement Slip')}
                    </h3>
                    <p className="text-xs text-[#5B6B62] dark:text-slate-300 mt-0.5 tabular-nums">
                      {bi('ছাড়ার তারিখ:', 'Leave date:')}{' '}
                      {formatDisplayDate(latestExitSettlement.leaveDate, lang)} ·{' '}
                      <strong
                        className={
                          latestExitSettlement.finalNetAmount < 0
                            ? 'text-[#DC2626]'
                            : 'text-[#0B5D3B]'
                        }
                      >
                        {latestExitSettlement.finalNetAmount > 0
                          ? bi(
                              `ফেরত পাবেন ${formatTaka(latestExitSettlement.finalNetAmount)}`,
                              `Receivable ${formatTaka(latestExitSettlement.finalNetAmount)}`
                            )
                          : latestExitSettlement.finalNetAmount < 0
                            ? bi(
                                `দিতে হবে ${formatTaka(Math.abs(latestExitSettlement.finalNetAmount))}`,
                                `Payable ${formatTaka(Math.abs(latestExitSettlement.finalNetAmount))}`
                              )
                            : bi('সমান (৳০)', 'Settled (৳0)')}
                      </strong>
                    </p>
                    {latestExitSettlement.memberConfirmed && (
                      <span className="inline-block mt-1 text-[11px] font-semibold text-[#0B5D3B]">
                        ✓ {bi('সদস্য নিশ্চিত করেছেন', 'Member confirmed')}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSlipModalOpen(true)}
                  className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <FileText className="w-4 h-4" />
                  <span>{bi('স্লিপ দেখুন ও নিশ্চিত করুন', 'View slip & sign off')}</span>
                </button>
              </section>
            )}

            {/* Responsive 2-column Desktop / Single-column Mobile */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left Primary Column */}
              <div className="lg:col-span-7 space-y-5">
                {/* 2. আমার হিসাব Summary Card */}
                <section
                  id="hisab"
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    navigate(
                      `/app/hisab?mess=${selectedMess.id}&month=${currentMonthRange.monthKey}&${
                        isManagerView
                          ? `member=${encodeURIComponent(targetMember.id)}`
                          : 'openMine=1'
                      }`
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      navigate(
                        `/app/hisab?mess=${selectedMess.id}&month=${currentMonthRange.monthKey}&${
                          isManagerView
                            ? `member=${encodeURIComponent(targetMember.id)}`
                            : 'openMine=1'
                        }`
                      );
                    }
                  }}
                  className="rounded-2xl bg-white border-2 border-[#0B5D3B]/45 hover:border-[#0B5D3B] shadow-soft p-5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-10 h-10 rounded-xl bg-[#063D27] text-white flex items-center justify-center shrink-0">
                        <Calculator className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-base sm:text-lg font-bold text-[#14201A]">
                          {isManagerView
                            ? bi(`${targetMember.name}-এর হিসাব`, `${targetMember.name}'s Hisab`)
                            : bi('আমার হিসাব', 'My Hisab')}
                        </h3>
                        <div className="flex items-center gap-1.5 text-xs font-medium text-[#5B6B62] tabular-nums">
                          <span>{currentMonthRange.label}</span>
                          {isClosedMonth && (
                            <span className="inline-flex items-center gap-0.5 text-[#0B5D3B] font-bold">
                              <Lock className="w-3 h-3" />
                              <span>{bi('বন্ধ', 'Closed')}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0 mt-1" />
                  </div>

                  <div className="mt-4">
                    {financeLoading && !targetHisabRow ? (
                      <div className="h-8 w-44 rounded-lg bg-[#EAF4EE] animate-pulse" />
                    ) : targetHisabRow ? (
                      <div
                        className={`text-2xl sm:text-3xl font-extrabold tabular-nums tracking-tight ${
                          targetHisabRow.status === 'pabe'
                            ? 'text-[#0B5D3B]'
                            : targetHisabRow.status === 'dibe'
                              ? 'text-[#DC2626]'
                              : 'text-[#14201A]'
                        }`}
                      >
                        {formatBalanceLabel(
                          targetHisabRow.balance,
                          'হিসাব মিলেছে',
                          lang
                        )}
                      </div>
                    ) : (
                      <div className="text-base font-bold text-[#5B6B62]">
                        {bi('চলতি হিসাব দেখুন', 'View current Hisab')}
                      </div>
                    )}
                    <p className="mt-1 text-xs sm:text-sm font-semibold text-[#5B6B62] tabular-nums">
                      {mealRateLine}
                    </p>
                  </div>

                  {targetHisabRow && (
                    <div className="mt-4 pt-3.5 border-t border-[#E3E9E4] grid grid-cols-2 gap-3 text-xs sm:text-sm tabular-nums">
                      <div>
                        <span className="block text-[#5B6B62] font-medium">
                          {bi('মিল খরচ', 'Meal cost')}
                        </span>
                        <span className="font-bold text-[#14201A]">
                          {formatTaka(targetHisabRow.mealCost)}
                        </span>
                        <span className="block text-[11px] text-[#5B6B62]">
                          {formatMealNumber(targetHisabRow.totalMeals)}{' '}
                          {bi('মিল', 'meals')}
                        </span>
                      </div>

                      <div>
                        <span className="block text-[#5B6B62] font-medium">
                          {bi('ফিক্সড ভাগ', 'Fixed share')}
                        </span>
                        <span className="font-bold text-[#14201A]">
                          {formatTaka(targetHisabRow.fixedShare)}
                        </span>
                      </div>

                      <div>
                        <span className="block text-[#5B6B62] font-medium">
                          {bi('জমা ও নিজ খরচ', 'Deposits + own paid')}
                        </span>
                        <span className="font-bold text-[#0B5D3B]">
                          {formatTaka(targetHisabRow.totalCredit)}
                        </span>
                        {(targetHisabRow.ownBazarPaid > 0 ||
                          targetHisabRow.ownFixedPaid > 0) && (
                          <span className="block text-[11px] text-[#5B6B62]">
                            {bi('জমা', 'Dep')} {formatTaka(targetHisabRow.deposits)}{' '}
                            · {bi('নিজ', 'Own')}{' '}
                            {formatTaka(
                              targetHisabRow.ownBazarPaid +
                                targetHisabRow.ownFixedPaid
                            )}
                          </span>
                        )}
                      </div>

                      <div>
                        <span className="block text-[#5B6B62] font-medium">
                          {bi('আগের বাকি/জের', 'Carry-forward')}
                        </span>
                        <span className="font-bold text-[#14201A]">
                          {targetHisabRow.carry === 0
                            ? formatTaka(0)
                            : formatSignedTaka(targetHisabRow.carry)}
                        </span>
                      </div>
                    </div>
                  )}
                </section>

                {/* Prompt 23: standing plan / leave / fines */}
                <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-3">
                  <div className="text-sm font-bold text-[#14201A]">
                    {bi('নিয়মিত প্ল্যান', 'Standing plan')}:{' '}
                    <span className="text-[#0B5D3B]">
                      {(() => {
                        const plan = currentPlanForMember(
                          planLeave.plans,
                          targetMember.id,
                          todayYMD,
                          targetMember.previousMemberId
                        );
                        return plan
                          ? summarizeWeeklyPlan(plan.weekly, lang)
                          : bi('সব মিল চালু (প্ল্যান নেই)', 'All meals on (no plan)');
                      })()}
                    </span>
                    {isOnApprovedLeave(
                      planLeave.leaves,
                      targetMember.id,
                      todayYMD,
                      targetMember.previousMemberId
                    ) && (
                      <span className="ml-2 rounded-full bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/25 px-2 py-0.5 text-[11px] font-bold">
                        {bi('আজ ছুটিতে', 'On leave today')}
                      </span>
                    )}
                  </div>
                  {targetHisabRow && targetHisabRow.fineTotal > 0 && (
                    <div className="text-sm font-semibold text-[#DC2626] tabular-nums">
                      {bi('এই মাসের জরিমানা', 'Fines this month')}{' '}
                      {formatTaka(targetHisabRow.fineTotal)}
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setPlanSheetOpen(true)}
                      className="min-h-[48px] px-2 rounded-xl border border-[#0B5D3B]/30 bg-[#EAF4EE]/60 text-sm font-bold text-[#0B5D3B] cursor-pointer"
                    >
                      {bi('আমার নিয়মিত প্ল্যান', 'My plan')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setLeaveSheetOpen(true)}
                      className="min-h-[48px] px-2 rounded-xl border border-[#F97316]/40 bg-[#FFF7ED]/60 text-sm font-bold text-[#C2410C] cursor-pointer"
                    >
                      {bi('ছুটি জানান', 'Leave')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFineSheetOpen(true)}
                      className="min-h-[48px] px-2 rounded-xl border border-[#E3E9E4] bg-white text-sm font-bold text-[#14201A] cursor-pointer"
                    >
                      {bi('জরিমানা', 'Fines')}
                    </button>
                  </div>
                </section>

                {/* 3. আজকের আমার মিল Card */}
                <section
                  id="meals"
                  className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                        <UtensilsCrossed className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-base sm:text-lg font-bold text-[#14201A]">
                          {isManagerView
                            ? bi('আজকের মিল', "Today's meals")
                            : bi('আজকের আমার মিল', 'My meals today')}
                        </h3>
                        <p className="text-xs font-medium text-[#5B6B62] tabular-nums">
                          {formatDisplayDate(todayYMD, lang)}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => navigate(`/app/meal${messQuery}`)}
                      className="min-h-[38px] px-2.5 rounded-xl text-xs font-bold text-[#0B5D3B] hover:bg-[#EAF4EE] inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
                    >
                      <span>{bi('মিল বোর্ড', 'Meal board')}</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  {todayEligibility !== 'eligible' || !todayResolvedMeal ? (
                    <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-4 py-3 text-sm font-medium text-[#5B6B62]">
                      {todayEligibility === 'not_joined'
                        ? bi(
                            'যোগদানের তারিখের আগে মিল চালু নয়।',
                            'Meals are not active before join date.'
                          )
                        : bi(
                            'মেস ছেড়ে যাওয়ায় আজকের মিল বন্ধ আছে।',
                            'Meals are inactive after leave date.'
                          )}
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        {enabledMeals.map((meal) => {
                          const isOn = todayResolvedMeal[meal];
                          const guestCount = todayResolvedMeal.guests[meal];
                          const cutoffLocked =
                            !isActiveManager &&
                            isMealLockedForMember(
                              meal,
                              todayYMD,
                              selectedMess.mealSettings,
                              { todayYMD, nowHHMM }
                            );
                          const isInteractive =
                            !isManagerView && targetMember.status === 'active';
                          const visuallyLocked = isMonthLocked || cutoffLocked;

                          if (!isInteractive) {
                            return (
                              <div
                                key={meal}
                                className={`min-h-[54px] px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                                  isOn
                                    ? 'bg-[#EAF4EE] border-[#0B5D3B]/30 text-[#0B5D3B]'
                                    : 'bg-[#F7F8F5] border-[#E3E9E4] text-[#5B6B62]'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-bold truncate">
                                    {mealLabel(meal)}
                                  </div>
                                  <div className="text-[11px] font-semibold">
                                    {isOn ? bi('চালু', 'ON') : bi('বন্ধ', 'OFF')}
                                  </div>
                                </div>
                                {guestCount > 0 && (
                                  <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30 px-2 py-0.5 text-[11px] font-bold tabular-nums">
                                    +{guestCount}
                                  </span>
                                )}
                              </div>
                            );
                          }

                          return (
                            <button
                              key={meal}
                              type="button"
                              disabled={savingMealSlot !== null}
                              onClick={() => void handleToggleTodayMeal(meal)}
                              className={`min-h-[54px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-65 ${
                                isOn
                                  ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                                  : 'bg-[#F7F8F5] border-[#CBD5CF] text-[#14201A] hover:border-[#0B5D3B]/50'
                              } ${visuallyLocked ? 'opacity-75' : ''}`}
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold flex items-center gap-1">
                                  <span>{mealLabel(meal)}</span>
                                  {visuallyLocked && (
                                    <Lock className="w-3 h-3 shrink-0" />
                                  )}
                                </div>
                                <div className="text-[11px] font-semibold opacity-90">
                                  {isOn ? bi('চালু', 'ON') : bi('বন্ধ', 'OFF')}
                                </div>
                              </div>
                              {guestCount > 0 && (
                                <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] px-2 py-0.5 text-[11px] font-bold tabular-nums shrink-0">
                                  +{guestCount}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#5B6B62] tabular-nums pt-1">
                        <span>
                          {bi('আজকের মোট ওয়েট:', "Today's total:")}{' '}
                          <strong className="text-[#14201A]">
                            {formatMealNumber(todayResolvedMeal.totalWeight)}{' '}
                            {bi('মিল', 'meals')}
                          </strong>
                        </span>
                        {!isManagerView && targetMember.status === 'active' && (
                          <span>
                            {bi(
                              'ট্যাপ করে মিল চালু/বন্ধ করুন',
                              'Tap to toggle ON / OFF'
                            )}
                          </span>
                        )}
                      </div>

                      {canMemberRequestMeal && (
                        <div className="pt-2 border-t border-[#E3E9E4] flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setMealRequestState({
                                open: true,
                                defaultType: 'off',
                              })
                            }
                            className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#EAF4EE] hover:bg-[#D9ECE1] text-[#0B5D3B] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Send className="w-4 h-4" />
                            <span>{bi('মিল অনুরোধ করুন', 'Request meal change')}</span>
                          </button>
                          {myPendingMealRequestsCount > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                navigate(`/app/meal?mess=${selectedMess.id}&view=requests`)
                              }
                              className="min-h-[44px] px-3 rounded-xl bg-[#FFF7ED] border border-[#F97316]/30 text-[#C2410C] text-xs font-bold tabular-nums inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Inbox className="w-3.5 h-3.5" />
                              <span>
                                {bi(
                                  `${myPendingMealRequestsCount}টি অপেক্ষমাণ`,
                                  `${myPendingMealRequestsCount} pending`
                                )}
                              </span>
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </section>

                {/* 4. আমার বাজার ও ডিউটি Row */}
                <div
                  id="bazar"
                  className="grid grid-cols-1 sm:grid-cols-2 gap-4"
                >
                  {/* আমার বাজার */}
                  <button
                    type="button"
                    onClick={() =>
                      navigate(
                        `/app/bazar?mess=${selectedMess.id}&month=${currentMonthRange.monthKey}&member=${encodeURIComponent(targetMember.id)}`
                      )
                    }
                    className="rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/40 shadow-soft p-5 text-left transition-colors cursor-pointer flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start justify-between gap-2 w-full">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                          <ShoppingBasket className="w-5 h-5" />
                        </span>
                        <h3 className="text-base font-bold text-[#14201A] truncate">
                          {isManagerView
                            ? bi('মাসের বাজার', 'Month bazar')
                            : bi('আমার বাজার', 'My bazar')}
                        </h3>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0 mt-1" />
                    </div>

                    <div>
                      {bazarAndDepositStats ? (
                        bazarAndDepositStats.approvedBazarCount > 0 ? (
                          <>
                            <div className="text-2xl font-extrabold text-[#14201A] tabular-nums">
                              {formatTaka(
                                bazarAndDepositStats.approvedBazarTotal
                              )}
                            </div>
                            <p className="mt-1 text-xs font-semibold text-[#5B6B62] tabular-nums">
                              {bi(
                                `অনুমোদিত ${bazarAndDepositStats.approvedBazarCount} বার`,
                                `${bazarAndDepositStats.approvedBazarCount} approved`
                              )}
                              {bazarAndDepositStats.pendingBazarCount > 0 && (
                                <span className="text-[#C2410C]">
                                  {' · '}
                                  {bi(
                                    `${bazarAndDepositStats.pendingBazarCount} অপেক্ষমাণ`,
                                    `${bazarAndDepositStats.pendingBazarCount} pending`
                                  )}
                                </span>
                              )}
                            </p>
                          </>
                        ) : (
                          <div className="space-y-1">
                            <div className="text-sm font-bold text-[#5B6B62]">
                              {bi(
                                'এই মাসে এখনো কোনো বাজার নেই',
                                'No bazar recorded this month'
                              )}
                            </div>
                            {bazarAndDepositStats.pendingBazarCount > 0 && (
                              <span className="inline-block rounded-full bg-[#FFF7ED] text-[#C2410C] px-2.5 py-0.5 text-xs font-bold tabular-nums">
                                {bi(
                                  `${bazarAndDepositStats.pendingBazarCount}টি অনুমোদন বাকি`,
                                  `${bazarAndDepositStats.pendingBazarCount} pending`
                                )}
                              </span>
                            )}
                          </div>
                        )
                      ) : (
                        <div className="h-7 w-28 rounded-lg bg-[#F7F8F5] animate-pulse" />
                      )}
                    </div>
                  </button>

                  {/* আমার ডিউটি ও বাজার বুকিং */}
                  <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 text-left flex flex-col justify-between gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          dutyOverview?.nextBazar?.isBooking &&
                            !dutyOverview?.cleaningConfigured
                            ? `/app/bazar-booking${messQuery}`
                            : `/app/duty${messQuery}`
                        )
                      }
                      className="flex items-start justify-between gap-2 w-full text-left cursor-pointer group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                          <ClipboardList className="w-5 h-5" />
                        </span>
                        <h3 className="text-base font-bold text-[#14201A] truncate group-hover:text-[#0B5D3B]">
                          {isManagerView
                            ? bi('পরবর্তী ডিউটি', 'Next duty')
                            : bi('আমার ডিউটি', 'My duty')}
                        </h3>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0 mt-1" />
                    </button>

                    {targetMember.status !== 'active' ? (
                      <p className="text-xs font-medium text-[#5B6B62]">
                        {bi('ছেড়ে যাওয়ায় ডিউটি বন্ধ।', 'No active duty.')}
                      </p>
                    ) : !dutyOverview?.bazarConfigured &&
                      !dutyOverview?.cleaningConfigured &&
                      !dutyOverview?.nextBazar ? (
                      <button
                        type="button"
                        onClick={() => navigate(`/app/bazar-booking${messQuery}`)}
                        className="text-left text-xs font-medium text-[#5B6B62] hover:text-[#0B5D3B] cursor-pointer"
                      >
                        {bi(
                          'ডিউটি বা বাজার বুকিং এখনো সাজানো হয়নি →',
                          'No duty or bazar booking yet →'
                        )}
                      </button>
                    ) : (
                      <div className="space-y-1.5 text-xs sm:text-sm tabular-nums">
                        {(dutyOverview.bazarConfigured || dutyOverview.nextBazar) && (
                          <button
                            type="button"
                            onClick={() =>
                              navigate(
                                dutyOverview.nextBazar?.isBooking
                                  ? `/app/bazar-booking?mess=${selectedMess.id}&date=${dutyOverview.nextBazar.dateYMD}`
                                  : `/app/bazar-booking${messQuery}`
                              )
                            }
                            className="w-full flex items-center justify-between gap-2 rounded-lg hover:bg-[#F7F8F5] py-0.5 transition-colors cursor-pointer"
                          >
                            <span className="text-[#5B6B62] font-medium">
                              {dutyOverview.nextBazar?.isBooking
                                ? bi('বাজার বুকিং:', 'Bazar booked:')
                                : bi('বাজার ডিউটি:', 'Bazar:')}
                            </span>
                            <span className="font-bold text-[#14201A]">
                              {dutyOverview.nextBazar ? (
                                dutyOverview.nextBazar.isToday ? (
                                  <span className="text-[#F97316]">
                                    {bi('আজ', 'Today')}
                                    {dutyOverview.nextBazar.done ? ' ✓' : ''}
                                  </span>
                                ) : (
                                  <>
                                    {formatDisplayDate(
                                      dutyOverview.nextBazar.dateYMD,
                                      lang
                                    )}
                                    {dutyOverview.nextBazar.done ? ' ✓' : ''}
                                  </>
                                )
                              ) : (
                                <span className="text-[#5B6B62] font-medium">
                                  {bi('নির্ধারিত নেই', 'None soon')}
                                </span>
                              )}
                            </span>
                          </button>
                        )}
                        {dutyOverview.cleaningConfigured && (
                          <button
                            type="button"
                            onClick={() => navigate(`/app/duty${messQuery}`)}
                            className="w-full flex items-center justify-between gap-2 rounded-lg hover:bg-[#F7F8F5] py-0.5 transition-colors cursor-pointer"
                          >
                            <span className="text-[#5B6B62] font-medium inline-flex items-center gap-1">
                              <Sparkles className="w-3 h-3 text-[#0B5D3B]" />
                              <span>{bi('পরিষ্কার:', 'Cleaning:')}</span>
                            </span>
                            <span className="font-bold text-[#14201A]">
                              {dutyOverview.nextCleaning ? (
                                dutyOverview.nextCleaning.isToday ? (
                                  <span className="text-[#F97316]">
                                    {bi('আজ', 'Today')}
                                    {dutyOverview.nextCleaning.done ? ' ✓' : ''}
                                  </span>
                                ) : (
                                  formatDisplayDate(
                                    dutyOverview.nextCleaning.dateYMD,
                                    lang
                                  )
                                )
                              ) : (
                                <span className="text-[#5B6B62] font-medium">
                                  {bi('নির্ধারিত নেই', 'None soon')}
                                </span>
                              )}
                            </span>
                          </button>
                        )}
                      </div>
                    )}
                  </section>
                </div>

                {/* 5. আমার জমা Card */}
                <section
                  id="deposits"
                  className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                        <Wallet className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-base sm:text-lg font-bold text-[#14201A]">
                          {isManagerView
                            ? bi('জমা টাকা', 'Deposits')
                            : bi('আমার জমা', 'My deposits')}
                        </h3>
                        <p className="text-xs font-medium text-[#5B6B62] tabular-nums">
                          {currentMonthRange.label}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          `/app/deposits?mess=${selectedMess.id}&month=${currentMonthRange.monthKey}&member=${encodeURIComponent(targetMember.id)}`
                        )
                      }
                      className="min-h-[38px] px-2.5 rounded-xl text-xs font-bold text-[#0B5D3B] hover:bg-[#EAF4EE] inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
                    >
                      <span>{bi('সব জমা', 'All deposits')}</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  {bazarAndDepositStats ? (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-[#5B6B62]">
                            {bi('এই মাসের মোট জমা', 'Total deposited this month')}
                          </div>
                          <div className="text-2xl font-extrabold text-[#0B5D3B] tabular-nums">
                            {formatTaka(bazarAndDepositStats.monthDepositTotal)}
                          </div>
                        </div>

                        {(bazarAndDepositStats.pendingDepositRequests.length > 0 ||
                          queuedOwnDepositRequests.length > 0) && (
                          <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30 px-3 py-1 text-xs font-bold tabular-nums">
                            {bi(
                              `${
                                bazarAndDepositStats.pendingDepositRequests
                                  .length + queuedOwnDepositRequests.length
                              }টি জমার অনুরোধ অপেক্ষমাণ`,
                              `${
                                bazarAndDepositStats.pendingDepositRequests
                                  .length + queuedOwnDepositRequests.length
                              } request(s) pending`
                            )}
                          </span>
                        )}
                      </div>

                      <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3.5 py-2.5 text-xs sm:text-sm">
                        {bazarAndDepositStats.lastConfirmedDeposit ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                            <span className="text-[#5B6B62] font-medium">
                              {bi('সর্বশেষ নিশ্চিত জমা:', 'Last confirmed:')}{' '}
                              <strong className="text-[#14201A]">
                                {formatDisplayDate(
                                  bazarAndDepositStats.lastConfirmedDeposit.date,
                                  lang
                                )}
                              </strong>{' '}
                              (
                              {getDepositMethodLabel(
                                bazarAndDepositStats.lastConfirmedDeposit.method,
                                lang
                              )}
                              )
                            </span>
                            <span className="font-extrabold text-[#0B5D3B]">
                              +
                              {formatTaka(
                                bazarAndDepositStats.lastConfirmedDeposit.amount
                              )}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[#5B6B62] font-medium">
                            {bi(
                              'এখনো কোনো নিশ্চিত জমা রেকর্ড হয়নি।',
                              'No confirmed deposits recorded yet.'
                            )}
                          </span>
                        )}
                      </div>

                      {canMemberRequestDeposit && (
                        <button
                          type="button"
                          onClick={() => setDepositRequestOpen(true)}
                          className="w-full min-h-[48px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-semibold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>{bi('জমা জানান', 'Notify Deposit')}</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="h-20 rounded-xl bg-[#F7F8F5] animate-pulse" />
                  )}
                </section>

                {/* 5b. অগ্রিম জামানত (হিসাবের বাইরে) */}
                <MemberAdvanceSection
                  messId={selectedMess.id}
                  member={targetMember}
                  isManager={isActiveManager}
                  readOnly={isManagerView || !isActiveManager}
                  viewerUid={user.uid}
                  viewerName={
                    profile?.name ||
                    user.displayName ||
                    targetMember.name ||
                    bi('সদস্য', 'Member')
                  }
                />
              </div>

              {/* Right Secondary Column: Requests/Notices Preview + Month Timeline */}
              <div className="lg:col-span-5 space-y-5">
                {/* 6. আমার request ও নোটিশ preview (ONLY rendered if items exist) */}
                {previewItemsCount > 0 && (
                  <section
                    id="notices"
                    className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden divide-y divide-[#E3E9E4]"
                  >
                    <div className="px-5 py-3.5 bg-[#F7F8F5] flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#14201A]">
                        {bi('আপনার জরুরি ও নোটিশ', 'Alerts & notices')}
                      </h3>
                      <span className="rounded-full bg-[#FFF7ED] text-[#F97316] px-2 py-0.5 text-[11px] font-bold tabular-nums">
                        {previewItemsCount}
                      </span>
                    </div>

                    {unansweredSurvey && (
                      <button
                        type="button"
                        onClick={() =>
                          navigate(`/app/meal?mess=${selectedMess.id}&view=survey`)
                        }
                        className="w-full px-5 py-3.5 text-left flex items-center justify-between gap-3 bg-[#FFF7ED] hover:bg-[#FFEDD5]/70 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ClipboardCheck className="w-4 h-4 text-[#F97316] shrink-0" />
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-[#14201A] truncate">
                              {bi(
                                'আজ কার কত মিল — উত্তর দিন',
                                'Daily meal survey — reply now'
                              )}
                            </div>
                            <div className="text-xs text-[#9A3412] tabular-nums">
                              {formatDisplayDate(unansweredSurvey.date, lang)}
                            </div>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[#C2410C] shrink-0" />
                      </button>
                    )}

                    {showPendingMealReqAlert && (
                      <button
                        type="button"
                        onClick={() =>
                          navigate(`/app/meal?mess=${selectedMess.id}&view=requests`)
                        }
                        className="w-full px-5 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-[#F7F8F5] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Inbox className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                          <span className="text-sm font-bold text-[#14201A] truncate tabular-nums">
                            {isActiveManager && !isManagerView
                              ? bi(
                                  `${managerPendingMealRequestsCount}টি মিল অনুরোধ অনুমোদনের অপেক্ষায়`,
                                  `${managerPendingMealRequestsCount} meal request(s) awaiting approval`
                                )
                              : bi(
                                  `${myPendingMealRequestsCount}টি মিল অনুরোধ অপেক্ষমাণ`,
                                  `${myPendingMealRequestsCount} pending meal request(s)`
                                )}
                          </span>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
                      </button>
                    )}

                    {todayBazarOnDuty && (
                      <button
                        type="button"
                        onClick={() => navigate(`/app/duty${messQuery}`)}
                        className="w-full px-5 py-3.5 text-left flex items-center justify-between gap-3 bg-[#FFFBEB]/70 hover:bg-[#FFFBEB] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ClipboardList className="w-4 h-4 text-[#D97706] shrink-0" />
                          <span className="text-sm font-bold text-[#92400E] truncate">
                            {bi(
                              'আজ আপনার বাজার ডিউটি রয়েছে',
                              'You have bazar duty today'
                            )}
                          </span>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[#B45309] shrink-0" />
                      </button>
                    )}

                    {todayCleaningOnDuty && (
                      <button
                        type="button"
                        onClick={() => navigate(`/app/duty${messQuery}`)}
                        className="w-full px-5 py-3.5 text-left flex items-center justify-between gap-3 bg-[#FFFBEB]/70 hover:bg-[#FFFBEB] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Sparkles className="w-4 h-4 text-[#D97706] shrink-0" />
                          <span className="text-sm font-bold text-[#92400E] truncate">
                            {bi(
                              'আজ আপনার পরিষ্কার ডিউটি রয়েছে',
                              'You have cleaning duty today'
                            )}
                          </span>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[#B45309] shrink-0" />
                      </button>
                    )}

                    {unreadActiveNotices.length > 0 && (
                      <button
                        type="button"
                        onClick={() => navigate(`/app/notices${messQuery}`)}
                        className="w-full px-5 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-[#F7F8F5] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Megaphone className="w-4 h-4 text-[#F97316] shrink-0" />
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-[#14201A] truncate">
                              {bi(
                                `${unreadActiveNotices.length}টি অপঠিত নোটিশ`,
                                `${unreadActiveNotices.length} unread notice(s)`
                              )}
                            </div>
                            <div className="text-xs text-[#5B6B62] truncate">
                              {unreadActiveNotices[0].title}
                            </div>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
                      </button>
                    )}

                    {unreadMessNotifications.length > 0 && (
                      <div className="px-5 py-3.5 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Bell className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                          <span className="text-sm font-semibold text-[#14201A] truncate">
                            {bi(
                              `${unreadMessNotifications.length}টি নতুন নোটিফিকেশন (উপরের ঘণ্টা দেখুন)`,
                              `${unreadMessNotifications.length} unread notification(s) in bell`
                            )}
                          </span>
                        </div>
                      </div>
                    )}

                    {bazarAndDepositStats?.recentDecidedRequests.map((req) => (
                      <button
                        key={req.id}
                        type="button"
                        onClick={() =>
                          navigate(
                            `/app/deposits?mess=${selectedMess.id}&month=${currentMonthRange.monthKey}&member=${encodeURIComponent(targetMember.id)}`
                          )
                        }
                        className="w-full px-5 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-[#F7F8F5] transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#14201A] truncate tabular-nums">
                            {req.status === 'confirmed'
                              ? bi(
                                  `${formatTaka(req.amount)} জমার অনুরোধ নিশ্চিত ✓`,
                                  `${formatTaka(req.amount)} deposit confirmed ✓`
                                )
                              : bi(
                                  `${formatTaka(req.amount)} জমার অনুরোধ বাতিল`,
                                  `${formatTaka(req.amount)} deposit rejected`
                                )}
                          </div>
                          <div className="text-xs text-[#5B6B62] tabular-nums">
                            {formatDisplayDate(req.date, lang)} ·{' '}
                            {getDepositMethodLabel(req.method, lang)}
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
                      </button>
                    ))}
                  </section>
                )}

                {/* 7. এই মাসের আমার দিনপঞ্জি */}
                <section
                  id="timeline"
                  className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden"
                >
                  <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-[#14201A]">
                        {isManagerView
                          ? bi('এই মাসের দিনপঞ্জি', 'This month activity')
                          : bi('এই মাসের আমার দিনপঞ্জি', 'My activity this month')}
                      </h3>
                      <p className="text-xs text-[#5B6B62] tabular-nums">
                        {currentMonthRange.label}
                      </p>
                    </div>
                    {timelineItems.length > 0 && (
                      <span className="rounded-full bg-[#F7F8F5] border border-[#E3E9E4] text-[#5B6B62] px-2.5 py-0.5 text-xs font-bold tabular-nums">
                        {timelineItems.length}
                      </span>
                    )}
                  </div>

                  {!hisabRaw ? (
                    <div className="p-5 space-y-3 animate-pulse">
                      <div className="h-12 rounded-xl bg-[#F7F8F5]" />
                      <div className="h-12 rounded-xl bg-[#F7F8F5]" />
                    </div>
                  ) : timelineItems.length === 0 ? (
                    <div className="px-5 py-10 text-center space-y-2">
                      <div className="w-11 h-11 rounded-2xl bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center mx-auto">
                        <Calendar className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-bold text-[#14201A]">
                        {bi(
                          'এই মাসে এখনো কোনো এন্ট্রি নেই',
                          'No entries yet this month'
                        )}
                      </p>
                      <p className="text-xs text-[#5B6B62] max-w-xs mx-auto leading-relaxed">
                        {bi(
                          'জমা, বাজার, ফিক্সড খরচ বা মিল বদলের তথ্য এখানে তারিখ অনুযায়ী দেখা যাবে।',
                          'Deposits, bazar, fixed cost shares, and meal updates will appear here by date.'
                        )}
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="divide-y divide-[#E3E9E4]">
                        {visibleTimelineItems.map((item) => {
                          const { Icon, tint } = getTimelineIconConfig(
                            item.kind
                          );
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => handleTimelineTap(item.kind)}
                              className="w-full px-5 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-[#F7F8F5] transition-colors cursor-pointer"
                            >
                              <div className="flex items-start gap-3 min-w-0">
                                <span
                                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${tint}`}
                                >
                                  <Icon className="w-4 h-4" />
                                </span>
                                <div className="min-w-0">
                                  <div className="text-sm font-bold text-[#14201A] truncate">
                                    {bi(item.titleBn, item.titleEn)}
                                  </div>
                                  <div className="text-xs text-[#5B6B62] truncate tabular-nums">
                                    {formatDisplayDate(item.dateYMD, lang)} ·{' '}
                                    {bi(item.subtitleBn, item.subtitleEn)}
                                  </div>
                                </div>
                              </div>

                              <div className="text-right shrink-0 tabular-nums">
                                {item.amount !== null && (
                                  <div
                                    className={`text-sm font-extrabold ${
                                      item.amountKind === 'credit'
                                        ? 'text-[#0B5D3B]'
                                        : item.amountKind === 'debit'
                                          ? 'text-[#DC2626]'
                                          : 'text-[#14201A]'
                                    }`}
                                  >
                                    {item.amountKind === 'credit'
                                      ? `+${formatTaka(item.amount)}`
                                      : item.amountKind === 'debit'
                                        ? `-${formatTaka(item.amount)}`
                                        : formatTaka(item.amount)}
                                  </div>
                                )}
                                {item.statusTagBn && (
                                  <span
                                    className={`inline-block mt-0.5 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                      item.statusTone === 'amber'
                                        ? 'bg-[#FFF7ED] text-[#C2410C]'
                                        : 'bg-[#F7F8F5] text-[#5B6B62]'
                                    }`}
                                  >
                                    {bi(
                                      item.statusTagBn,
                                      item.statusTagEn ?? item.statusTagBn
                                    )}
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {timelineItems.length > 12 && (
                        <div className="px-5 py-3 border-t border-[#E3E9E4] text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setShowAllTimeline((prev) => !prev)
                            }
                            className="min-h-[40px] px-4 rounded-xl text-xs font-bold text-[#0B5D3B] hover:bg-[#EAF4EE] transition-colors cursor-pointer"
                          >
                            {showAllTimeline
                              ? bi('কম দেখুন', 'Show less')
                              : bi(
                                  `সব দেখুন (${timelineItems.length})`,
                                  `Show all (${timelineItems.length})`
                                )}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </section>
              </div>
            </div>
          </>
        )}
      </main>

      {/* Mobile Fixed Bottom Navigation (matching AppShellPage — never overlaps content) */}
      <nav
        aria-label={bi('নিচের মেনু', 'Bottom navigation')}
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-[#E3E9E4] pb-safe"
      >
        <div className="grid grid-cols-5 h-16">
          {BOTTOM_NAV_ITEMS.map(({ id, labelKey, icon: Icon }) => {
            const path =
              id === 'home' ? `/app${messQuery}` : `/app/${id}${messQuery}`;
            return (
              <button
                key={id}
                type="button"
                onClick={() => navigate(path)}
                className="flex flex-col items-center justify-center gap-0.5 text-[#5B6B62] hover:text-[#0B5D3B] transition-colors cursor-pointer"
              >
                <Icon className="w-5 h-5" strokeWidth={1.8} />
                <span className="text-[11px] font-medium leading-tight truncate max-w-full px-0.5">
                  {t(labelKey)}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Direct Deposit Request Modal for Active Non-Manager Member */}
      {canMemberRequestDeposit && (
        <DepositRequestSheet
          open={depositRequestOpen}
          messId={selectedMess.id}
          memberUid={user.uid}
          onClose={() => setDepositRequestOpen(false)}
          onSubmitted={() => {
            setDepositRequestOpen(false);
          }}
        />
      )}

      {/* Meal Request Modal / Sheet */}
      {canMemberRequestMeal && targetMember && (
        <MealRequestSheet
          open={mealRequestState.open}
          messId={selectedMess.id}
          actorUid={user.uid}
          actorName={
            profile?.name ||
            user.displayName ||
            targetMember.name ||
            bi('সদস্য', 'Member')
          }
          isManager={isActiveManager}
          todayYMD={todayYMD}
          nowHHMM={nowHHMM}
          defaultDateYMD={todayYMD}
          defaultType={mealRequestState.defaultType}
          defaultMeals={mealRequestState.defaultMeals}
          members={members}
          myMember={targetMember}
          settings={selectedMess.mealSettings}
          monthStartDay={selectedMess.monthStartDay}
          monthsByKey={monthsByKey}
          onSubmitted={(res) => {
            if (res.writtenEntries.length > 0) {
              setOptimisticTodayMeals((prev) => {
                const next = new Map(prev);
                for (const entry of res.writtenEntries) {
                  next.set(entry.id, entry);
                }
                return next;
              });
            }
          }}
          onClose={() =>
            setMealRequestState((prev) => ({ ...prev, open: false }))
          }
        />
      )}
      {planSheetOpen && targetMember && (
        <MealPlanSheet
          open
          onClose={() => setPlanSheetOpen(false)}
          mess={selectedMess}
          members={members}
          member={targetMember}
        />
      )}
      {leaveSheetOpen && targetMember && (
        <LeaveSheet
          open
          onClose={() => setLeaveSheetOpen(false)}
          mess={selectedMess}
          members={members}
          member={targetMember}
        />
      )}
      {fineSheetOpen && targetMember && (
        <FineSheet
          open
          onClose={() => setFineSheetOpen(false)}
          mess={selectedMess}
          members={members}
          member={targetMember}
          monthLabel={currentMonthRange.label}
        />
      )}
      {slipModalOpen && latestExitSettlement && selectedMess && targetMember && (
        <SettlementSlipModal
          settlement={latestExitSettlement}
          messName={selectedMess.name}
          isManager={isActiveManager}
          isSelf={Boolean(targetMember.uid && targetMember.uid === user.uid)}
          viewerUid={user.uid}
          onClose={() => setSlipModalOpen(false)}
        />
      )}
    </div>
  );
};
