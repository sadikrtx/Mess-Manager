import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Calendar,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  HeartPulse,
  Inbox,
  Loader2,
  Lock,
  MessageSquareText,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Trash2,
  UserPlus,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  addDaysYMD,
  formatDisplayDate,
  getDhakaNowHHMM,
  getMessMonthRange,
  getTodayDhakaYMD,
  getWeekdayIndex,
  parseYMDParts,
} from '../lib/dateUtils';
import {
  formatDateHeaderLocalized,
  formatTimeLocalized,
  formatWeekdayLocalized,
} from '../lib/i18n';
import {
  computeDaySummary,
  computeEntryTotalWeight,
  formatMealNumber,
  getEnabledMeals,
  getMemberDateWindowStatus,
  isMealLockedForMember,
  MAX_GUESTS_PER_MEAL,
  MEAL_LABELS,
  mealEntryKey,
  type MealEntry,
  type MealGuests,
  type MealMode,
  type MealType,
} from '../lib/mealEngine';
import {
  commitMealRangePlan,
  fetchMealCommentsForDate,
  fetchMealsForDate,
  saveMealComment,
  saveMealEntry,
  updateMessMealSettings,
  type MealComment,
} from '../lib/mealService';
import type { MealRequest, MealRequestType, MealSurvey } from '../lib/mealRequestEngine';
import {
  subscribeMessMealRequests,
  subscribeMessSurveys,
} from '../lib/mealRequestService';
import type { MessMember, MessWithRole } from '../lib/messService';
import { appendAuditLog } from '../lib/auditService';
import { getLockedMonthToast } from '../lib/monthCloseEngine';
import {
  computeSickLeaveMealPlan,
  getFriendlyEmergencyError,
} from '../lib/emergencyEngine';
import {
  notifyGuestMealAdded,
  notifyManagerMealChanged,
  notifySickLeaveMealOff,
} from '../lib/notificationService';
import { ClosedMonthLockBanner } from './ClosedMonthLockBanner';
import { MealDatePickerModal } from './MealDatePickerModal';
import { MealRangeSheet } from './MealRangeSheet';
import { MealRequestSheet } from './MealRequestSheet';
import { MealRequestsInbox } from './MealRequestsInbox';
import { MealSurveyCard } from './MealSurveyCard';
import { LeaveSheet, MealPlanSheet } from './PlanLeaveFineSheets';
import { FoodRatingSection } from './FoodRatingSection';
import {
  MEAL_SLOT_LABELS,
  resolveDayMenu,
  type FoodRatingAggregate,
  type MealSlot,
  type MenuOverride,
  type WeeklyMenu,
} from '../lib/menuEngine';
import {
  subscribeFoodRatings,
  subscribeMenuOverrides,
  subscribeWeeklyMenu,
} from '../lib/menuService';
import {
  DEFAULT_RAMADAN_SETTINGS,
  getCalendarMealSlotLabel,
  isDateInClosure,
  type MessClosure,
  type RamadanSettings,
} from '../lib/prayerHolidayEngine';
import {
  subscribeMessClosures,
  subscribeRamadanSettings,
} from '../lib/prayerHolidayService';

interface MealTabViewProps {
  mess: MessWithRole;
  members: MessMember[];
  membersLoading: boolean;
}

const BoardAvatar: React.FC<{ member: MessMember; muted?: boolean }> = ({
  member,
  muted,
}) => {
  const [imgErr, setImgErr] = useState(false);
  const initial = member.name.trim().slice(0, 1).toUpperCase() || 'স';

  if (member.photoURL && !imgErr) {
    return (
      <img
        src={member.photoURL}
        alt={member.name}
        referrerPolicy="no-referrer"
        onError={() => setImgErr(true)}
        className={`w-9 h-9 rounded-full object-cover border border-[#E3E9E4] shrink-0 ${
          muted ? 'grayscale opacity-70' : ''
        }`}
      />
    );
  }

  return (
    <span
      className={`w-9 h-9 rounded-full font-bold text-xs flex items-center justify-center shrink-0 ${
        muted
          ? 'bg-[#E3E9E4] text-[#5B6B62]'
          : member.isOffline
            ? 'bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/25'
            : 'bg-[#EAF4EE] text-[#0B5D3B]'
      }`}
    >
      {initial}
    </span>
  );
};

export const MealTabView: React.FC<MealTabViewProps> = ({
  mess,
  members,
  membersLoading,
}) => {
  const { user, profile } = useAuth();
  const { monthsByKey, planLeave, patchLocalMess } = useMess();
  const {
    isOnline,
    outboxItems,
    syncing,
    retryingItemId,
    enqueueOfflineWrite,
    retryOfflineWrite,
    discardOfflineWrite,
  } = useOfflineSync();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [clock, setClock] = useState(() => ({
    todayYMD: getTodayDhakaYMD(),
    nowHHMM: getDhakaNowHHMM(),
  }));
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayDhakaYMD());
  const [entriesByKey, setEntriesByKey] = useState<Map<string, MealEntry>>(
    () => new Map()
  );
  const [loadingDay, setLoadingDay] = useState<boolean>(true);
  const [saveBadge, setSaveBadge] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [searchQuery, setSearchQuery] = useState('');

  const settings = mess.mealSettings;
  const enabledMeals = useMemo(() => getEnabledMeals(settings), [settings]);
  const isActiveManager = mess.myRole === 'manager' && mess.myStatus === 'active';
  const canManageMeals =
    isActiveManager || (mess.myStatus === 'active' && mess.myIsHelper);
  const mealAuditRole: 'manager' | 'member' = isActiveManager ? 'manager' : 'member';
  const mealHelperPrefix = !isActiveManager && canManageMeals ? '[সহকারী] ' : '';
  const messQuery = '';

  const viewParam = searchParams.get('view');
  const activeView: 'board' | 'requests' | 'survey' =
    viewParam === 'requests' ? 'requests' : viewParam === 'survey' ? 'survey' : 'board';

  const setActiveView = (nextView: 'board' | 'requests' | 'survey') => {
    const next = new URLSearchParams(searchParams);
    next.delete('mess');
    if (nextView === 'board') {
      next.delete('view');
    } else {
      next.set('view', nextView);
    }
    setSearchParams(next);
  };

  const memberFilterParam = searchParams.get('member');
  useEffect(() => {
    if (!memberFilterParam || !canManageMeals) return;
    const match = members.find(
      (m) => m.id === memberFilterParam || m.uid === memberFilterParam
    );
    if (match) {
      setSearchQuery(match.name);
    }
  }, [memberFilterParam, members, canManageMeals]);

  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [rangeSheetOpen, setRangeSheetOpen] = useState(false);
  const [planSheetMemberId, setPlanSheetMemberId] = useState<string | null>(null);
  const [leaveSheetMemberId, setLeaveSheetMemberId] = useState<string | null>(null);
  const [guestModalMemberId, setGuestModalMemberId] = useState<string | null>(null);
  const [requestSheetState, setRequestSheetState] = useState<{
    open: boolean;
    defaultDateYMD: string;
    defaultType: MealRequestType;
    defaultMeals?: MealType[];
  }>({
    open: false,
    defaultDateYMD: getTodayDhakaYMD(),
    defaultType: 'off',
  });

  const [mealRequests, setMealRequests] = useState<MealRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState<boolean>(true);
  const [surveys, setSurveys] = useState<MealSurvey[]>([]);
  const [surveysLoading, setSurveysLoading] = useState<boolean>(true);
  const [weeklyMenu, setWeeklyMenu] = useState<WeeklyMenu | null>(null);
  const [menuOverrides, setMenuOverrides] = useState<MenuOverride[]>([]);
  const [foodRatings, setFoodRatings] = useState<FoodRatingAggregate[]>([]);
  const [sickLeaveBusy, setSickLeaveBusy] = useState(false);
  const [messClosures, setMessClosures] = useState<MessClosure[]>([]);
  const [ramadanSettings, setRamadanSettings] = useState<RamadanSettings>({
    ...DEFAULT_RAMADAN_SETTINGS,
    weights: { ...DEFAULT_RAMADAN_SETTINGS.weights },
  });
  const [commentsByMemberId, setCommentsByMemberId] = useState<Map<string, MealComment>>(
    () => new Map()
  );
  const [commentDraft, setCommentDraft] = useState<string | null>(null);
  const [commentSaving, setCommentSaving] = useState(false);

  // Prompt 86: Manual/Auto mode switch + Manual bulk selection & edit-with-reason
  const [modeSaving, setModeSaving] = useState(false);
  const [selectedMemberIds, setSelectedMemberIds] = useState<Set<string>>(() => new Set());
  const [bulkMeals, setBulkMeals] = useState<Record<MealType, boolean>>(() => ({
    breakfast: settings.breakfastEnabled,
    lunch: true,
    dinner: true,
  }));
  const [bulkReason, setBulkReason] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);
  const [manualEditMemberId, setManualEditMemberId] = useState<string | null>(null);
  const [manualEditDraft, setManualEditDraft] = useState<{
    breakfast: boolean;
    lunch: boolean;
    dinner: boolean;
    guests: MealGuests;
    reason: string;
  } | null>(null);
  const [manualEditSaving, setManualEditSaving] = useState(false);

  const savedTimerRef = useRef<number | null>(null);
  const saveCounterRef = useRef<number>(0);

  // Reset bulk selection when switching date or meal mode
  useEffect(() => {
    setSelectedMemberIds(new Set());
    setBulkReason('');
    setManualEditMemberId(null);
    setManualEditDraft(null);
  }, [selectedDate, settings.mealMode]);

  useEffect(() => {
    setBulkMeals((prev) => ({
      ...prev,
      breakfast: settings.breakfastEnabled ? prev.breakfast : false,
    }));
  }, [settings.breakfastEnabled]);

  // Tick Asia/Dhaka clock every 30s so cutoff locks activate automatically without refresh
  useEffect(() => {
    const id = window.setInterval(() => {
      setClock({
        todayYMD: getTodayDhakaYMD(),
        nowHHMM: getDhakaNowHHMM(),
      });
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

  // Fetch meal entries for the selected mess + selectedDate
  useEffect(() => {
    let active = true;
    setLoadingDay(true);

    fetchMealsForDate(mess.id, selectedDate, settings)
      .then((list) => {
        if (!active) return;
        const map = new Map<string, MealEntry>();
        for (const item of list) {
          map.set(mealEntryKey(item.date, item.memberId), item);
        }
        setEntriesByKey(map);
      })
      .catch((err) => {
        console.error('Failed to fetch meals for date:', err);
        if (active) {
          showToast(bi('মিলের তথ্য লোড করা যায়নি।', 'Could not load meals.'));
        }
      })
      .finally(() => {
        if (active) setLoadingDay(false);
      });

    return () => {
      active = false;
    };
  }, [mess.id, selectedDate, settings, showToast, bi]);

  // Fetch member meal comments for the selected date
  useEffect(() => {
    let active = true;
    setCommentDraft(null);
    if (settings.allowMemberMealComment === false) {
      setCommentsByMemberId(new Map());
      return;
    }
    fetchMealCommentsForDate(mess.id, selectedDate)
      .then((list) => {
        if (!active) return;
        const map = new Map<string, MealComment>();
        for (const c of list) {
          map.set(c.memberId, c);
        }
        setCommentsByMemberId(map);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mess.id, selectedDate, settings.allowMemberMealComment]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) {
        window.clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (mess.myStatus === 'left') {
      setMealRequests([]);
      setSurveys([]);
      setRequestsLoading(false);
      setSurveysLoading(false);
      return;
    }
    setRequestsLoading(true);
    setSurveysLoading(true);
    const unsubReqs = subscribeMessMealRequests(
      mess.id,
      (list) => {
        setMealRequests(list);
        setRequestsLoading(false);
      },
      () => setRequestsLoading(false)
    );
    const unsubSurveys = subscribeMessSurveys(
      mess.id,
      (list) => {
        setSurveys(list);
        setSurveysLoading(false);
      },
      () => setSurveysLoading(false)
    );
    const unsubClosures = subscribeMessClosures({
      messId: mess.id,
      onData: (list) => setMessClosures(list),
      onError: () => {},
    });
    const unsubRamadan = subscribeRamadanSettings({
      messId: mess.id,
      onData: (s) => setRamadanSettings(s),
      onError: () => {},
    });
    return () => {
      unsubReqs();
      unsubSurveys();
      unsubClosures();
      unsubRamadan();
    };
  }, [mess.id, mess.myStatus]);

  useEffect(() => {
    const unsubWeekly = subscribeWeeklyMenu(
      mess.id,
      (m) => setWeeklyMenu(m),
      () => {}
    );
    const unsubOverrides = subscribeMenuOverrides(
      mess.id,
      (list) => setMenuOverrides(list),
      () => {}
    );
    const unsubRatings = subscribeFoodRatings(
      mess.id,
      (list) => setFoodRatings(list),
      () => {}
    );
    return () => {
      unsubWeekly();
      unsubOverrides();
      unsubRatings();
    };
  }, [mess.id]);

  const selectedDateOverride = useMemo(
    () => menuOverrides.find((o) => o.date === selectedDate) ?? null,
    [menuOverrides, selectedDate]
  );
  const selectedDayMenu = useMemo(
    () => resolveDayMenu(selectedDate, weeklyMenu, selectedDateOverride),
    [selectedDate, weeklyMenu, selectedDateOverride]
  );
  const foodRatingsById = useMemo(() => {
    const map = new Map<string, FoodRatingAggregate>();
    for (const r of foodRatings) map.set(r.id, r);
    return map;
  }, [foodRatings]);

  // 7-day strip covering the week (Sun..Sat) of selectedDate — fits mobile without horizontal scroll
  const weekDays = useMemo(() => {
    const wd = getWeekdayIndex(selectedDate);
    const startOfWeek = addDaysYMD(selectedDate, -wd);
    return Array.from({ length: 7 }, (_, i) => addDaysYMD(startOfWeek, i));
  }, [selectedDate]);

  const myMember = useMemo(
    () => (user ? members.find((m) => m.uid === user.uid) ?? null : null),
    [members, user]
  );

  const pendingRequestsCount = useMemo(
    () => mealRequests.filter((r) => r.status === 'pending').length,
    [mealRequests]
  );

  const tomorrowYMD = useMemo(() => addDaysYMD(clock.todayYMD, 1), [clock.todayYMD]);
  const unansweredActiveSurvey = useMemo(() => {
    if (!user || !myMember || myMember.status !== 'active' || myMember.isOffline) {
      return null;
    }
    for (const d of [tomorrowYMD, clock.todayYMD]) {
      const s = surveys.find((item) => item.date === d);
      if (s && !s.replies[user.uid]) {
        return s;
      }
    }
    return null;
  }, [user, myMember, surveys, tomorrowYMD, clock.todayYMD]);

  const activeClosure = useMemo(
    () => isDateInClosure(selectedDate, messClosures),
    [selectedDate, messClosures]
  );

  const queuedMealsForMess = useMemo(
    () =>
      outboxItems.filter(
        (q) => q.kind === 'meal_upsert' && q.messId === mess.id
      ),
    [outboxItems, mess.id]
  );

  // Overlay any queued offline meal toggles + default-OFF for mess closure dates (member overrides win!)
  const effectiveEntriesByKey = useMemo(() => {
    const queuedForDay = queuedMealsForMess.filter(
      (q) => q.kind === 'meal_upsert' && q.date === selectedDate
    );
    if (queuedForDay.length === 0 && !activeClosure) return entriesByKey;
    const merged = new Map(entriesByKey);
    for (const q of queuedForDay) {
      if (q.kind !== 'meal_upsert') continue;
      const key = mealEntryKey(q.date, q.memberId);
      const weightsUsed = { ...q.mealSettings.weights };
      merged.set(key, {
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
    if (activeClosure) {
      for (const m of members) {
        const key = mealEntryKey(selectedDate, m.id);
        const prevKey = m.previousMemberId
          ? mealEntryKey(selectedDate, m.previousMemberId)
          : null;
        if (!merged.has(key) && !(prevKey && merged.has(prevKey))) {
          merged.set(key, {
            id: key,
            date: selectedDate,
            memberId: m.id,
            breakfast: false,
            lunch: false,
            dinner: false,
            guests: { breakfast: 0, lunch: 0, dinner: 0 },
            weightsUsed: { ...settings.weights },
            totalWeight: 0,
            updatedBy: 'mess-closure-default',
          });
        }
      }
    }
    return merged;
  }, [entriesByKey, queuedMealsForMess, selectedDate, activeClosure, members, settings.weights]);

  // Compute day summary from the single shared engine
  const daySummary = useMemo(
    () =>
      computeDaySummary(members, selectedDate, effectiveEntriesByKey, settings, planLeave),
    [members, selectedDate, effectiveEntriesByKey, settings, planLeave]
  );

  // Sort Everyone's Board: manager first, then alphabetical; greyed ineligible rows at bottom
  const { eligibleMembers, ineligibleMembers } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? members.filter((m) => m.name.toLowerCase().includes(q))
      : members;

    const eligible: MessMember[] = [];
    const ineligible: MessMember[] = [];

    for (const m of filtered) {
      const resolved = daySummary.byMemberId.get(m.id);
      if (resolved && resolved.eligibility === 'eligible') {
        eligible.push(m);
      } else {
        ineligible.push(m);
      }
    }

    const sortFn = (a: MessMember, b: MessMember) => {
      if (a.role !== b.role) {
        return a.role === 'manager' ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    };

    eligible.sort(sortFn);
    ineligible.sort(sortFn);
    return { eligibleMembers: eligible, ineligibleMembers: ineligible };
  }, [members, daySummary, searchQuery]);

  const currentMonthRange = useMemo(
    () => getMessMonthRange(selectedDate, mess.monthStartDay),
    [selectedDate, mess.monthStartDay]
  );

  const closedMonthRecord = useMemo(() => {
    const rec = monthsByKey.get(currentMonthRange.monthKey);
    return rec && rec.status === 'closed' ? rec : null;
  }, [monthsByKey, currentMonthRange.monthKey]);
  const isMonthClosed = Boolean(closedMonthRecord);

  const canMemberEditMeal = (member: MessMember, meal: MealType): boolean => {
    if (!user || isMonthClosed) return false;
    const resolved = daySummary.byMemberId.get(member.id);
    if (!resolved || resolved.eligibility !== 'eligible') return false;
    if (canManageMeals) return true;
    if (member.uid !== user.uid || mess.myStatus !== 'active') return false;
    return !isMealLockedForMember(meal, selectedDate, settings, clock);
  };

  const applyOptimisticMutation = (
    targetMember: MessMember,
    mutate: (current: {
      breakfast: boolean;
      lunch: boolean;
      dinner: boolean;
      guests: MealGuests;
    }) => {
      breakfast: boolean;
      lunch: boolean;
      dinner: boolean;
      guests: MealGuests;
    },
    auditMeta?: {
      text: string;
      before: string;
      after: string;
      mealToggleNotif?: {
        mealName: string;
        turnedOn: boolean;
      };
    }
  ) => {
    if (!user) return;
    if (isMonthClosed) {
      showToast(getLockedMonthToast(lang));
      return;
    }
    const key = mealEntryKey(selectedDate, targetMember.id);
    const resolved = daySummary.byMemberId.get(targetMember.id);
    if (!resolved || resolved.eligibility !== 'eligible') return;

    const prevEntry = entriesByKey.get(key);
    const nextState = mutate({
      breakfast: settings.breakfastEnabled ? resolved.breakfast : false,
      lunch: resolved.lunch,
      dinner: resolved.dinner,
      guests: {
        breakfast: settings.breakfastEnabled ? resolved.guests.breakfast : 0,
        lunch: resolved.guests.lunch,
        dinner: resolved.guests.dinner,
      },
    });

    const weightsUsed = { ...settings.weights };
    const optimisticEntry: MealEntry = {
      id: key,
      date: selectedDate,
      memberId: targetMember.id,
      breakfast: settings.breakfastEnabled ? nextState.breakfast : false,
      lunch: nextState.lunch,
      dinner: nextState.dinner,
      guests: {
        breakfast: settings.breakfastEnabled ? nextState.guests.breakfast : 0,
        lunch: nextState.guests.lunch,
        dinner: nextState.guests.dinner,
      },
      weightsUsed,
      totalWeight: computeEntryTotalWeight({
        breakfast: settings.breakfastEnabled ? nextState.breakfast : false,
        lunch: nextState.lunch,
        dinner: nextState.dinner,
        guests: {
          breakfast: settings.breakfastEnabled ? nextState.guests.breakfast : 0,
          lunch: nextState.guests.lunch,
          dinner: nextState.guests.dinner,
        },
        weightsUsed,
      }),
      updatedBy: user.uid,
    };

    // 1. Instant optimistic state update
    setEntriesByKey((prev) => {
      const next = new Map(prev);
      next.set(key, optimisticEntry);
      return next;
    });

    const token = ++saveCounterRef.current;
    setSaveBadge('saving');
    if (savedTimerRef.current) {
      window.clearTimeout(savedTimerRef.current);
    }

    // Offline path: queue into durable outbox (deduped by deterministic meal key)
    if (!isOnline) {
      enqueueOfflineWrite({
        id: `${mess.id}_${key}`,
        kind: 'meal_upsert',
        messId: mess.id,
        monthStartDay: mess.monthStartDay,
        date: selectedDate,
        memberId: targetMember.id,
        memberName: targetMember.name,
        breakfast: optimisticEntry.breakfast,
        lunch: optimisticEntry.lunch,
        dinner: optimisticEntry.dinner,
        guests: optimisticEntry.guests,
        mealSettings: settings,
        actorUid: user.uid,
        createdAtMs: Date.now(),
      });
      if (saveCounterRef.current === token) {
        setSaveBadge('saved');
        savedTimerRef.current = window.setTimeout(() => {
          setSaveBadge('idle');
        }, 1800);
      }
      return;
    }

    // 2. Persist in background; revert cleanly on failure
    saveMealEntry({
      messId: mess.id,
      date: selectedDate,
      memberId: targetMember.id,
      breakfast: optimisticEntry.breakfast,
      lunch: optimisticEntry.lunch,
      dinner: optimisticEntry.dinner,
      guests: optimisticEntry.guests,
      settings,
      actorUid: user.uid,
    })
      .then((saved) => {
        setEntriesByKey((prev) => {
          const current = prev.get(key);
          // Avoid clobbering a newer optimistic tap
          if (current && current.totalWeight === optimisticEntry.totalWeight) {
            const next = new Map(prev);
            next.set(key, saved);
            return next;
          }
          return prev;
        });
        if (saveCounterRef.current === token) {
          setSaveBadge('saved');
          savedTimerRef.current = window.setTimeout(() => {
            setSaveBadge('idle');
          }, 1800);
        }
        // Record audit log when manager/helper edits another member's meal, or any edit in Manual mode
        if (
          canManageMeals &&
          auditMeta &&
          (targetMember.uid !== user.uid || settings.mealMode === 'manual')
        ) {
          void appendAuditLog(mess.id, {
            actorUid: user.uid,
            actorName: profile?.name || user.displayName || 'ম্যানেজার',
            actorRole: mealAuditRole,
            type: 'meal',
            monthKey: currentMonthRange.monthKey,
            memberId: targetMember.id,
            text: `${mealHelperPrefix}${auditMeta.text}`,
            before: auditMeta.before,
            after: auditMeta.after,
          });
        }
        if (
          canManageMeals &&
          !targetMember.isOffline &&
          targetMember.uid &&
          targetMember.uid !== user.uid &&
          auditMeta?.mealToggleNotif
        ) {
          void notifyManagerMealChanged({
            messId: mess.id,
            recipientUid: targetMember.uid,
            actorUid: user.uid,
            dateLabel: formatDisplayDate(selectedDate, 'bn'),
            mealName: auditMeta.mealToggleNotif.mealName,
            turnedOn: auditMeta.mealToggleNotif.turnedOn,
            entryId: saved.id,
          });
        }
      })
      .catch((err) => {
        console.error('Failed to save meal toggle:', err);
        setEntriesByKey((prev) => {
          const next = new Map(prev);
          if (prevEntry) {
            next.set(key, prevEntry);
          } else {
            next.delete(key);
          }
          return next;
        });
        setSaveBadge('idle');
        showToast(
          bi('মিল সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।', 'Could not save meal. Try again.')
        );
      });
  };

  const handleToggleMeal = (member: MessMember, meal: MealType) => {
    if (isMonthClosed) {
      showToast(getLockedMonthToast(lang));
      return;
    }
    if (!canMemberEditMeal(member, meal)) return;
    const resolved = daySummary.byMemberId.get(member.id);
    const prevVal = resolved ? resolved[meal] : true;
    const nextVal = !prevVal;
    const mealName = MEAL_LABELS[meal].full;
    applyOptimisticMutation(
      member,
      (cur) => ({
        ...cur,
        [meal]: !cur[meal],
      }),
      {
        text: `${member.name}-এর ${formatDisplayDate(selectedDate, 'bn')} ${mealName} মিল ${nextVal ? 'চালু' : 'বন্ধ'} করেছেন`,
        before: prevVal ? 'চালু' : 'বন্ধ',
        after: nextVal ? 'চালু' : 'বন্ধ',
        mealToggleNotif: {
          mealName,
          turnedOn: nextVal,
        },
      }
    );
  };

  const handleSickLeaveToday = async () => {
    if (!user || !myMember || !isToday || isMonthClosed) return;
    setSickLeaveBusy(true);
    try {
      const key = mealEntryKey(selectedDate, myMember.id);
      const existing = entriesByKey.get(key) ?? null;
      const plan = computeSickLeaveMealPlan({
        member: myMember,
        existingEntry: existing,
        settings,
        todayYMD: clock.todayYMD,
        nowHHMM: clock.nowHHMM,
        isMonthClosed,
        isManager: canManageMeals,
      });

      if (!plan.canChange) {
        if (plan.reason === 'all_locked') {
          showToast(
            bi(
              'আজকের সব মিলের শেষ সময় পেরিয়ে গেছে। সরাসরি ম্যানেজারকে জানান।',
              'All meal cutoffs for today have passed. Please notify the manager.'
            )
          );
        } else if (plan.reason === 'already_off') {
          showToast(
            bi('আজকের আনলক করা মিলগুলো আগেই বন্ধ আছে।', 'Unlocked meals for today are already OFF.')
          );
        } else {
          showToast(bi('আজকের মিল পরিবর্তন করা যায়নি।', 'Cannot change today’s meals.'));
        }
        return;
      }

      const saved = await saveMealEntry({
        messId: mess.id,
        date: selectedDate,
        memberId: myMember.id,
        breakfast: plan.nextBreakfast,
        lunch: plan.nextLunch,
        dinner: plan.nextDinner,
        guests: plan.guests,
        settings,
        actorUid: user.uid,
      });

      setEntriesByKey((prev) => {
        const next = new Map(prev);
        next.set(key, saved);
        return next;
      });

      void notifySickLeaveMealOff({
        messId: mess.id,
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || myMember.name,
        dateYMD: selectedDate,
        turnedOffLabel: plan.turnedOffMeals.map((m) => MEAL_LABELS[m].full).join(', '),
        lockedLabel:
          plan.lockedMeals.length > 0
            ? plan.lockedMeals.map((m) => MEAL_LABELS[m].full).join(', ')
            : undefined,
        members,
      }).catch(() => {});

      const offNames = plan.turnedOffMeals
        .map((m) => (lang === 'en' ? m : MEAL_LABELS[m].full))
        .join(', ');
      showToast(
        bi(
          `আজকের ${offNames} মিল বন্ধ হয়েছে ও ম্যানেজারকে জানানো হয়েছে।`,
          `Turned off ${offNames} for today and notified manager.`
        )
      );
    } catch (err) {
      showToast(getFriendlyEmergencyError(err, lang), 'error');
    } finally {
      setSickLeaveBusy(false);
    }
  };

  const handleStepGuest = (member: MessMember, meal: MealType, delta: number) => {
    if (isMonthClosed) {
      showToast(getLockedMonthToast(lang));
      return;
    }
    if (!canMemberEditMeal(member, meal)) return;
    const resolved = daySummary.byMemberId.get(member.id);
    // Prompt 23: guest meals are blocked while the member is on approved leave
    if (resolved?.onLeave && delta > 0) {
      showToast(bi('ছুটিতে অতিথির মিল যোগ করা যাবে না।', 'Guest meals are blocked during leave.'), 'error');
      return;
    }
    const prevCount = resolved ? resolved.guests[meal] : 0;
    const nextCount = Math.min(
      MAX_GUESTS_PER_MEAL,
      Math.max(0, prevCount + delta)
    );
    if (nextCount === prevCount) return;
    const mealName = MEAL_LABELS[meal].full;
    applyOptimisticMutation(
      member,
      (cur) => {
        const nextVal = Math.min(
          MAX_GUESTS_PER_MEAL,
          Math.max(0, cur.guests[meal] + delta)
        );
        if (nextVal === cur.guests[meal]) return cur;
        return {
          ...cur,
          guests: {
            ...cur.guests,
            [meal]: nextVal,
          },
        };
      },
      {
        text: `${member.name}-এর ${formatDisplayDate(selectedDate, 'bn')} ${mealName} অতিথি বদলেছেন`,
        before: `${prevCount} জন`,
        after: `${nextCount} জন`,
      }
    );
    // Notify target member when manager or helper adds a guest meal on their behalf
    if (isOnline && user && canManageMeals && delta > 0 && member.uid && member.uid !== user.uid) {
      void notifyGuestMealAdded({
        messId: mess.id,
        recipientUid: member.uid,
        actorUid: user.uid,
        dateYMD: selectedDate,
        guestCount: delta,
      });
    }
  };

  const mergeMutatedEntries = (written: MealEntry[]) => {
    if (written.length === 0) return;
    setEntriesByKey((prev) => {
      let changed = false;
      const next = new Map(prev);
      for (const entry of written) {
        if (entry.date === selectedDate) {
          next.set(entry.id, entry);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  };

  const handleRangeApplied = (
    written: MealEntry[],
    daysCount: number,
    turnOn: boolean
  ) => {
    mergeMutatedEntries(written);
    showToast(
      bi(
        `${daysCount} দিনের মিল ${turnOn ? 'চালু' : 'বন্ধ'} হয়েছে ✓`,
        `Meals turned ${turnOn ? 'ON' : 'OFF'} for ${daysCount} days ✓`
      )
    );
  };

  const isToday = selectedDate === clock.todayYMD;
  const myResolved = myMember ? daySummary.byMemberId.get(myMember.id) ?? null : null;
  const windowStatus = getMemberDateWindowStatus(selectedDate, clock);
  const guestModalMember = guestModalMemberId
    ? members.find((m) => m.id === guestModalMemberId) ?? null
    : null;
  const guestModalResolved = guestModalMember
    ? daySummary.byMemberId.get(guestModalMember.id) ?? null
    : null;

  const getCutoffLabel = (meal: MealType): string => {
    const tStr = formatTimeLocalized(settings.cutoffs[meal], lang);
    if (lang === 'en') {
      return meal === 'breakfast' ? `Prev day ${tStr}` : tStr;
    }
    return meal === 'breakfast' ? `আগের ${tStr}` : tStr;
  };

  const getLockReason = (meal: MealType): string => {
    if (isMonthClosed) return bi('মাস বন্ধ', 'Month closed');
    if (windowStatus === 'past') return bi('অতীত তারিখ', 'Past date');
    if (windowStatus === 'beyond_future') return bi('30 দিনের পরে', 'Beyond 30 days');
    if (isMealLockedForMember(meal, selectedDate, settings, clock)) {
      return bi('সময় শেষ', 'Cutoff passed');
    }
    return '';
  };

  const mealLabelFull = (meal: MealType) =>
    getCalendarMealSlotLabel(meal, ramadanSettings, selectedDate, lang).full;

  const mealLabelShort = (meal: MealType) =>
    getCalendarMealSlotLabel(meal, ramadanSettings, selectedDate, lang).short;

  const actorDisplayName =
    profile?.name || user?.displayName || myMember?.name || bi('সদস্য', 'Member');
  const canSubmitMealRequest = Boolean(
    myMember && myMember.status === 'active' && !myMember.isOffline
  );

  const isManualMode = settings.mealMode === 'manual';
  const showManualBulkControls =
    isManualMode && canManageMeals && !isMonthClosed && eligibleMembers.length > 0;

  const formatMealsStateLabel = (state: {
    breakfast: boolean;
    lunch: boolean;
    dinner: boolean;
    guests?: MealGuests;
  }): string => {
    const parts: string[] = [];
    if (settings.breakfastEnabled && state.breakfast) parts.push(bi('সকাল', 'B'));
    if (state.lunch) parts.push(bi('দুপুর', 'L'));
    if (state.dinner) parts.push(bi('রাত', 'D'));
    const gTotal = state.guests
      ? (settings.breakfastEnabled ? state.guests.breakfast : 0) +
        state.guests.lunch +
        state.guests.dinner
      : 0;
    const base = parts.length > 0 ? parts.join(', ') : bi('সব বন্ধ', 'All off');
    return gTotal > 0 ? `${base} (+${gTotal})` : base;
  };

  const handleSwitchMealMode = async (nextMode: MealMode) => {
    if (!isActiveManager || modeSaving || settings.mealMode === nextMode) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'));
      return;
    }
    const prevSettings = settings;
    const nextSettings = { ...settings, mealMode: nextMode };
    setModeSaving(true);
    patchLocalMess(mess.id, { mealSettings: nextSettings });
    try {
      const saved = await updateMessMealSettings(mess.id, nextSettings);
      patchLocalMess(mess.id, { mealSettings: saved });
      void appendAuditLog(mess.id, {
        actorUid: user?.uid ?? '',
        actorName: actorDisplayName,
        actorRole: 'manager',
        type: 'settings',
        monthKey: null,
        memberId: null,
        text: 'মিল মোড বদলেছেন',
        before: prevSettings.mealMode === 'manual' ? 'ম্যানুয়াল' : 'অটো ডিফল্ট',
        after: saved.mealMode === 'manual' ? 'ম্যানুয়াল' : 'অটো ডিফল্ট',
      });
      showToast(
        saved.mealMode === 'manual'
          ? bi('ম্যানুয়াল মোড চালু হয়েছে', 'Manual mode active')
          : bi('অটো ডিফল্ট মোড চালু হয়েছে', 'Auto Default mode active')
      );
    } catch (err) {
      patchLocalMess(mess.id, { mealSettings: prevSettings });
      console.error('[mealMode] switch failed:', err);
      const lower = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
      if (lower.includes('permission')) {
        showToast(
          bi(
            'মোড বদলানোর অনুমতি সার্ভার দেয়নি। পৃষ্ঠাটি রিফ্রেশ করে আবার চেষ্টা করুন।',
            'Server denied permission to switch meal mode. Please refresh and try again.'
          ),
          'error'
        );
      } else if (lower.includes('unavailable') || lower.includes('network')) {
        showToast(
          bi(
            'ইন্টারনেট সংযোগ দুর্বল। কিছুক্ষণ পর আবার চেষ্টা করুন।',
            'Weak internet connection. Please try again shortly.'
          ),
          'error'
        );
      } else {
        showToast(bi('মোড বদলানো যায়নি। আবার চেষ্টা করুন।', 'Could not switch mode.'), 'error');
      }
    } finally {
      setModeSaving(false);
    }
  };

  const myUnlockedEnabledMeals = useMemo(() => {
    if (!myMember || !myResolved || myResolved.eligibility !== 'eligible') return [];
    return enabledMeals.filter((m) => canMemberEditMeal(myMember, m));
  }, [myMember, myResolved, enabledMeals, selectedDate, settings, clock, isMonthClosed, canManageMeals]);

  const myAnyUnlockedOn = useMemo(() => {
    if (!myResolved) return false;
    return myUnlockedEnabledMeals.some((m) => myResolved[m]);
  }, [myResolved, myUnlockedEnabledMeals]);

  const handleToggleMyAutoDay = () => {
    if (!myMember || !myResolved || isMonthClosed) return;
    if (myUnlockedEnabledMeals.length === 0) {
      showToast(bi('এই দিনের সব মিলের সময় শেষ।', 'Cutoff passed for all meals today.'));
      return;
    }
    const nextOn = !myAnyUnlockedOn;
    const beforeLabel = formatMealsStateLabel(myResolved);
    const nextPreview = {
      breakfast: myUnlockedEnabledMeals.includes('breakfast') ? nextOn : myResolved.breakfast,
      lunch: myUnlockedEnabledMeals.includes('lunch') ? nextOn : myResolved.lunch,
      dinner: myUnlockedEnabledMeals.includes('dinner') ? nextOn : myResolved.dinner,
      guests: myResolved.guests,
    };
    const afterLabel = formatMealsStateLabel(nextPreview);

    applyOptimisticMutation(
      myMember,
      (cur) => ({
        ...cur,
        breakfast: myUnlockedEnabledMeals.includes('breakfast')
          ? nextOn && settings.breakfastEnabled
          : cur.breakfast,
        lunch: myUnlockedEnabledMeals.includes('lunch') ? nextOn : cur.lunch,
        dinner: myUnlockedEnabledMeals.includes('dinner') ? nextOn : cur.dinner,
      }),
      {
        text: `${myMember.name}-এর ${formatDisplayDate(selectedDate, 'bn')} অটো মিল ${nextOn ? 'চালু' : 'বন্ধ'} করেছেন`,
        before: beforeLabel,
        after: afterLabel,
      }
    );
  };

  const selectedEligibleMembers = useMemo(
    () => eligibleMembers.filter((m) => selectedMemberIds.has(m.id)),
    [eligibleMembers, selectedMemberIds]
  );

  const allEligibleSelected =
    eligibleMembers.length > 0 && selectedEligibleMembers.length === eligibleMembers.length;

  const toggleSelectMember = (memberId: string) => {
    setSelectedMemberIds((prev) => {
      const next = new Set(prev);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  };

  const toggleSelectAllEligible = () => {
    if (allEligibleSelected) {
      setSelectedMemberIds(new Set());
    } else {
      setSelectedMemberIds(new Set(eligibleMembers.map((m) => m.id)));
    }
  };

  const toggleBulkMealChip = (meal: MealType) => {
    setBulkMeals((prev) => ({ ...prev, [meal]: !prev[meal] }));
  };

  const handleBulkManualSave = async () => {
    if (!user || !canManageMeals || isMonthClosed || bulkSaving) return;
    if (selectedEligibleMembers.length === 0) return;

    const weightsUsed = { ...settings.weights };
    const cleanReason = bulkReason.trim().slice(0, 160);
    const prevSnapshot = new Map<string, MealEntry | undefined>();
    const entriesToWrite: MealEntry[] = [];
    const auditQueue: Array<{
      member: MessMember;
      before: string;
      after: string;
    }> = [];

    for (const member of selectedEligibleMembers) {
      const key = mealEntryKey(selectedDate, member.id);
      const resolved = daySummary.byMemberId.get(member.id);
      if (!resolved || resolved.eligibility !== 'eligible') continue;

      prevSnapshot.set(key, entriesByKey.get(key));
      const guests: MealGuests = {
        breakfast: settings.breakfastEnabled ? resolved.guests.breakfast : 0,
        lunch: resolved.guests.lunch,
        dinner: resolved.guests.dinner,
      };
      const breakfast = settings.breakfastEnabled ? bulkMeals.breakfast : false;
      const lunch = bulkMeals.lunch;
      const dinner = bulkMeals.dinner;
      const entry: MealEntry = {
        id: key,
        date: selectedDate,
        memberId: member.id,
        breakfast,
        lunch,
        dinner,
        guests,
        weightsUsed,
        totalWeight: computeEntryTotalWeight({
          breakfast,
          lunch,
          dinner,
          guests,
          weightsUsed,
        }),
        updatedBy: user.uid,
      };
      entriesToWrite.push(entry);

      const beforeStr = formatMealsStateLabel(resolved);
      const afterStr = formatMealsStateLabel(entry);
      if (resolved.isDefault || beforeStr !== afterStr) {
        auditQueue.push({ member, before: beforeStr, after: afterStr });
      }
    }

    if (entriesToWrite.length === 0) return;

    setBulkSaving(true);
    setEntriesByKey((prev) => {
      const next = new Map(prev);
      for (const entry of entriesToWrite) next.set(entry.id, entry);
      return next;
    });

    if (!isOnline) {
      const nowMs = Date.now();
      for (const entry of entriesToWrite) {
        const memName =
          selectedEligibleMembers.find((m) => m.id === entry.memberId)?.name ?? '';
        enqueueOfflineWrite({
          id: `${mess.id}_${entry.id}`,
          kind: 'meal_upsert',
          messId: mess.id,
          monthStartDay: mess.monthStartDay,
          date: selectedDate,
          memberId: entry.memberId,
          memberName: memName,
          breakfast: entry.breakfast,
          lunch: entry.lunch,
          dinner: entry.dinner,
          guests: entry.guests,
          mealSettings: settings,
          actorUid: user.uid,
          createdAtMs: nowMs,
        });
      }
      setSelectedMemberIds(new Set());
      setBulkReason('');
      setBulkSaving(false);
      showToast(
        bi(
          `${entriesToWrite.length} জনের মিল অফলাইনে সেভ হয়েছে ✓`,
          `Saved ${entriesToWrite.length} members offline ✓`
        )
      );
      return;
    }

    try {
      await commitMealRangePlan(mess.id, entriesToWrite);
      if (auditQueue.length > 0) {
        const reasonSuffix = cleanReason ? ` — কারণ: ${cleanReason}` : '';
        const dateBn = formatDisplayDate(selectedDate, 'bn');
        void Promise.allSettled(
          auditQueue.map(({ member, before, after }) =>
            appendAuditLog(mess.id, {
              actorUid: user.uid,
              actorName: actorDisplayName,
              actorRole: mealAuditRole,
              type: 'meal',
              monthKey: currentMonthRange.monthKey,
              memberId: member.id,
              text: `${mealHelperPrefix}${member.name}-এর ${dateBn} বাল্ক মিল আপডেট${reasonSuffix}`,
              before,
              after,
            })
          )
        );
      }
      setSelectedMemberIds(new Set());
      setBulkReason('');
      showToast(
        bi(
          `${entriesToWrite.length} জনের মিল সংরক্ষিত ✓`,
          `Saved ${entriesToWrite.length} members ✓`
        )
      );
    } catch {
      setEntriesByKey((prev) => {
        const next = new Map(prev);
        for (const [k, oldEntry] of prevSnapshot.entries()) {
          if (oldEntry) next.set(k, oldEntry);
          else next.delete(k);
        }
        return next;
      });
      showToast(bi('বাল্ক মিল সংরক্ষণ করা যায়নি।', 'Could not save bulk meals.'));
    } finally {
      setBulkSaving(false);
    }
  };

  const openManualEditModal = (member: MessMember) => {
    if (isMonthClosed) {
      showToast(getLockedMonthToast(lang));
      return;
    }
    const resolved = daySummary.byMemberId.get(member.id);
    if (!resolved || resolved.eligibility !== 'eligible') return;
    setManualEditMemberId(member.id);
    setManualEditDraft({
      breakfast: settings.breakfastEnabled ? resolved.breakfast : false,
      lunch: resolved.lunch,
      dinner: resolved.dinner,
      guests: {
        breakfast: settings.breakfastEnabled ? resolved.guests.breakfast : 0,
        lunch: resolved.guests.lunch,
        dinner: resolved.guests.dinner,
      },
      reason: '',
    });
  };

  const handleSaveManualEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !manualEditMemberId || !manualEditDraft || manualEditSaving) return;
    const member = members.find((m) => m.id === manualEditMemberId);
    if (!member) return;
    const resolved = daySummary.byMemberId.get(member.id);
    if (!resolved || resolved.eligibility !== 'eligible') return;
    if (isMonthClosed) {
      showToast(getLockedMonthToast(lang));
      return;
    }

    const cleanReason = manualEditDraft.reason.trim().slice(0, 160);
    const beforeLabel = formatMealsStateLabel(resolved);
    const afterLabel = formatMealsStateLabel(manualEditDraft);
    const key = mealEntryKey(selectedDate, member.id);
    const prevEntry = entriesByKey.get(key);
    const weightsUsed = { ...settings.weights };
    const safeBreakfast = settings.breakfastEnabled ? manualEditDraft.breakfast : false;
    const safeGuests: MealGuests = {
      breakfast: settings.breakfastEnabled ? manualEditDraft.guests.breakfast : 0,
      lunch: manualEditDraft.guests.lunch,
      dinner: manualEditDraft.guests.dinner,
    };
    const nextEntry: MealEntry = {
      id: key,
      date: selectedDate,
      memberId: member.id,
      breakfast: safeBreakfast,
      lunch: manualEditDraft.lunch,
      dinner: manualEditDraft.dinner,
      guests: safeGuests,
      weightsUsed,
      totalWeight: computeEntryTotalWeight({
        breakfast: safeBreakfast,
        lunch: manualEditDraft.lunch,
        dinner: manualEditDraft.dinner,
        guests: safeGuests,
        weightsUsed,
      }),
      updatedBy: user.uid,
    };

    setManualEditSaving(true);
    setEntriesByKey((prev) => {
      const next = new Map(prev);
      next.set(key, nextEntry);
      return next;
    });

    if (!isOnline) {
      enqueueOfflineWrite({
        id: `${mess.id}_${key}`,
        kind: 'meal_upsert',
        messId: mess.id,
        monthStartDay: mess.monthStartDay,
        date: selectedDate,
        memberId: member.id,
        memberName: member.name,
        breakfast: nextEntry.breakfast,
        lunch: nextEntry.lunch,
        dinner: nextEntry.dinner,
        guests: nextEntry.guests,
        mealSettings: settings,
        actorUid: user.uid,
        createdAtMs: Date.now(),
      });
      setManualEditSaving(false);
      setManualEditMemberId(null);
      setManualEditDraft(null);
      showToast(bi('অফলাইনে সেভ হয়েছে ✓', 'Saved offline ✓'));
      return;
    }

    try {
      const saved = await saveMealEntry({
        messId: mess.id,
        date: selectedDate,
        memberId: member.id,
        breakfast: nextEntry.breakfast,
        lunch: nextEntry.lunch,
        dinner: nextEntry.dinner,
        guests: nextEntry.guests,
        settings,
        actorUid: user.uid,
      });
      setEntriesByKey((prev) => {
        const next = new Map(prev);
        next.set(key, saved);
        return next;
      });
      const reasonSuffix = cleanReason ? ` — কারণ: ${cleanReason}` : '';
      void appendAuditLog(mess.id, {
        actorUid: user.uid,
        actorName: actorDisplayName,
        actorRole: mealAuditRole,
        type: 'meal',
        monthKey: currentMonthRange.monthKey,
        memberId: member.id,
        text: `${mealHelperPrefix}${member.name}-এর ${formatDisplayDate(selectedDate, 'bn')} মিল সম্পাদনা${reasonSuffix}`,
        before: beforeLabel,
        after: afterLabel,
      });
      setManualEditMemberId(null);
      setManualEditDraft(null);
      showToast(bi('মিল সংরক্ষিত ✓', 'Meal saved ✓'));
    } catch {
      setEntriesByKey((prev) => {
        const next = new Map(prev);
        if (prevEntry) next.set(key, prevEntry);
        else next.delete(key);
        return next;
      });
      showToast(bi('মিল সংরক্ষণ করা যায়নি।', 'Could not save meal.'));
    } finally {
      setManualEditSaving(false);
    }
  };

  const manualEditMember = manualEditMemberId
    ? members.find((m) => m.id === manualEditMemberId) ?? null
    : null;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Top Segmented Tabs + Mode Switch [Manual | Auto Default] + Plan/Leave */}
      <div className="flex flex-col lg:flex-row lg:flex-wrap xl:flex-nowrap lg:items-center gap-2.5 lg:gap-3">
        <nav
          aria-label={bi('মিল বিভাগ', 'Meal sections')}
          className="lg:w-[320px] lg:shrink-0 rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-1.5 grid grid-cols-3 gap-1"
        >
          <button
            type="button"
            onClick={() => setActiveView('board')}
            className={`min-h-[42px] px-1.5 sm:px-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              activeView === 'board'
                ? 'bg-[#0B5D3B] text-white'
                : 'text-[#5B6B62] hover:bg-[#F7F8F5] hover:text-[#14201A]'
            }`}
          >
            <UtensilsCrossed className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="truncate">{bi('মিল বোর্ড', 'Board')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveView('requests')}
            className={`min-h-[42px] px-1.5 sm:px-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              activeView === 'requests'
                ? 'bg-[#0B5D3B] text-white'
                : 'text-[#5B6B62] hover:bg-[#F7F8F5] hover:text-[#14201A]'
            }`}
          >
            <Inbox className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="truncate">{bi('অনুরোধ', 'Requests')}</span>
            {pendingRequestsCount > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums shrink-0 ${
                  activeView === 'requests'
                    ? 'bg-white/20 text-white'
                    : 'bg-[#FFF7ED] text-[#F97316]'
                }`}
              >
                {pendingRequestsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveView('survey')}
            className={`min-h-[42px] px-1.5 sm:px-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              activeView === 'survey'
                ? 'bg-[#0B5D3B] text-white'
                : 'text-[#5B6B62] hover:bg-[#F7F8F5] hover:text-[#14201A]'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="truncate">{bi('মিল জরিপ', 'Survey')}</span>
            {unansweredActiveSurvey && (
              <span
                aria-label={bi('উত্তর বাকি', 'Reply pending')}
                className="w-2 h-2 rounded-full bg-[#F97316] shrink-0"
              />
            )}
          </button>
        </nav>

        {/* [Manual | Auto Default] Segmented Control */}
        <div
          role="group"
          aria-label={bi('মিল মোড', 'Meal mode')}
          className="lg:w-[260px] lg:shrink-0 rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-1.5 grid grid-cols-2 gap-1"
        >
          {(['manual', 'auto'] as const).map((mode) => {
            const active = settings.mealMode === mode;
            const label =
              mode === 'manual'
                ? bi('ম্যানুয়াল', 'Manual')
                : bi('অটো ডিফল্ট', 'Auto Default');
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={active}
                disabled={!isActiveManager || modeSaving || !isOnline}
                onClick={() => void handleSwitchMealMode(mode)}
                className={`min-h-[42px] px-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap inline-flex items-center justify-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-[#0B5D3B] text-white'
                    : 'text-[#5B6B62] hover:bg-[#F7F8F5] hover:text-[#14201A]'
                } ${
                  isActiveManager && isOnline
                    ? 'cursor-pointer'
                    : 'cursor-default disabled:opacity-90'
                }`}
              >
                {modeSaving && active && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>

        {/* Prompt 23: standing plan + leave entries */}
        {myMember && myMember.status === 'active' && (
          <div className="grid grid-cols-2 lg:flex gap-2 lg:ml-auto lg:shrink-0">
            <button
              type="button"
              onClick={() => setPlanSheetMemberId(myMember.id)}
              className="min-h-[42px] lg:min-h-[44px] px-3 rounded-2xl bg-white border border-[#E3E9E4] shadow-soft font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap text-[#0B5D3B] hover:border-[#0B5D3B]/40 hover:bg-[#EAF4EE]/40 cursor-pointer"
            >
              <CalendarRange className="w-4 h-4 shrink-0" />
              <span className="truncate">{bi('নিয়মিত প্ল্যান', 'Standing plan')}</span>
              {mess.myRole === 'manager' &&
                planLeave.plans.some((pl) => pl.status === 'pending') && (
                  <span className="rounded-full bg-[#FFF7ED] text-[#F97316] px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums shrink-0">
                    {planLeave.plans.filter((pl) => pl.status === 'pending').length}
                  </span>
                )}
            </button>
            <button
              type="button"
              onClick={() => setLeaveSheetMemberId(myMember.id)}
              className="min-h-[42px] lg:min-h-[44px] px-3 rounded-2xl bg-white border border-[#E3E9E4] shadow-soft font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap text-[#C2410C] hover:border-[#F97316]/50 hover:bg-[#FFF7ED]/60 cursor-pointer"
            >
              <Calendar className="w-4 h-4 shrink-0" />
              <span className="truncate">{bi('ছুটি জানান', 'Request leave')}</span>
              {mess.myRole === 'manager' &&
                planLeave.leaves.some((lv) => lv.status === 'pending') && (
                  <span className="rounded-full bg-[#FFF7ED] text-[#F97316] px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums shrink-0">
                    {planLeave.leaves.filter((lv) => lv.status === 'pending').length}
                  </span>
                )}
            </button>
          </div>
        )}
      </div>

      {activeClosure && (
        <div className="rounded-2xl bg-[#FFF7ED] border border-[#F97316]/35 px-4 py-3 flex items-start gap-2.5 text-xs text-[#9A3412]">
          <Calendar className="w-4 h-4 shrink-0 mt-0.5 text-[#F97316]" />
          <div className="min-w-0">
            <p className="font-bold">
              {bi(
                `মেস বন্ধ: ${activeClosure.title} — ডিফল্ট মিল বন্ধ`,
                `Mess Closed: ${activeClosure.title} — Meals default OFF`
              )}
            </p>
            <p className="text-[11px] opacity-90 mt-0.5">
              {bi(
                'প্রয়োজনে নিচ থেকে নিজের মিল অন করে ওভাররাইড করতে পারবেন।',
                'You can still override and turn your own meal ON below.'
              )}
              {activeClosure.skipBazarDuty
                ? bi(' বাজার/ডিউটি এই দিন বাদ থাকবে।', ' Bazar/duty is skipped on this day.')
                : ''}
            </p>
          </div>
        </div>
      )}

      {queuedMealsForMess.length > 0 && (
        <section className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/35 shadow-soft overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#D97706]/25 flex items-center justify-between text-xs font-bold text-[#92400E]">
            <span>
              {bi(
                `অফলাইনে সেভ করা মিল পরিবর্তন (${queuedMealsForMess.length})`,
                `Offline meal changes (${queuedMealsForMess.length})`
              )}
            </span>
            <span>{bi('নেট এলে sync হবে', 'Will sync online')}</span>
          </div>
          <div className="divide-y divide-[#D97706]/15">
            {queuedMealsForMess.map((qItem) => {
              if (qItem.kind !== 'meal_upsert') return null;
              const isFailed = qItem.syncStatus === 'failed';
              const parts: string[] = [];
              if (qItem.breakfast) parts.push(bi('সকাল', 'B'));
              if (qItem.lunch) parts.push(bi('দুপুর', 'L'));
              if (qItem.dinner) parts.push(bi('রাত', 'D'));
              const gTotal =
                qItem.guests.breakfast + qItem.guests.lunch + qItem.guests.dinner;
              return (
                <div
                  key={qItem.id}
                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white/75"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs sm:text-sm font-bold text-[#14201A] truncate">
                        {qItem.memberName}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                          isFailed
                            ? 'bg-[#FEF2F2] text-[#DC2626]'
                            : 'bg-[#FFFBEB] text-[#92400E] border border-[#D97706]/25'
                        }`}
                      >
                        {isFailed
                          ? t('offline.statusFailed')
                          : t('offline.statusPending')}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#5B6B62] tabular-nums">
                      {qItem.date} · {parts.join(', ') || bi('সব বন্ধ', 'All off')}
                      {gTotal > 0 ? ` (+${gTotal} ${bi('গেস্ট', 'guest')})` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isOnline && (
                      <button
                        type="button"
                        disabled={syncing}
                        onClick={() => void retryOfflineWrite(qItem.id)}
                        aria-label={t('offline.retry')}
                        title={t('offline.retry')}
                        className="w-8 h-8 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] disabled:opacity-50 text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                      >
                        {retryingItemId === qItem.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => discardOfflineWrite(qItem.id)}
                      aria-label={t('offline.discard')}
                      title={t('offline.discard')}
                      className="w-8 h-8 rounded-lg border border-[#DC2626]/25 text-[#DC2626] hover:bg-[#FEF2F2] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {activeView === 'requests' ? (
        <>
          {closedMonthRecord && <ClosedMonthLockBanner record={closedMonthRecord} />}
          <MealRequestsInbox
            messId={mess.id}
            isManager={canManageMeals}
            actorRole={mealAuditRole}
            viewerUid={user?.uid ?? ''}
            viewerName={actorDisplayName}
            members={members}
            settings={settings}
            monthStartDay={mess.monthStartDay}
            monthsByKey={monthsByKey}
            requests={mealRequests}
            loading={requestsLoading}
            isMonthClosed={isMonthClosed}
            onMealsMutated={mergeMutatedEntries}
            onNewRequest={() =>
              setRequestSheetState({
                open: true,
                defaultDateYMD: selectedDate,
                defaultType: 'off',
              })
            }
          />
        </>
      ) : activeView === 'survey' ? (
        <>
          {closedMonthRecord && <ClosedMonthLockBanner record={closedMonthRecord} />}
          <MealSurveyCard
            mess={mess}
            members={members}
            surveys={surveys}
            loading={surveysLoading}
            clock={clock}
            monthsByKey={monthsByKey}
            viewerUid={user?.uid ?? ''}
            viewerName={actorDisplayName}
            isManager={canManageMeals}
            onMealsMutated={mergeMutatedEntries}
          />
        </>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-4 space-y-4 min-w-0 lg:sticky lg:top-[calc(var(--env-bar-height)+84px)]">
          {unansweredActiveSurvey && (
            <button
              type="button"
              onClick={() => setActiveView('survey')}
              className="w-full rounded-2xl bg-[#FFF7ED] border border-[#F97316]/30 hover:border-[#F97316]/55 px-4 py-3 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#F97316] text-white flex items-center justify-center shrink-0">
                  <ClipboardCheck className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#14201A] truncate">
                    {bi(
                      'আজ কার কত মিল জরিপ চলছে',
                      'Daily meal survey is open'
                    )}
                  </div>
                  <div className="text-xs font-medium text-[#9A3412] tabular-nums truncate">
                    {formatDisplayDate(unansweredActiveSurvey.date, lang)} —{' '}
                    {bi('ট্যাপ করে উত্তর দিন', 'Tap to submit your reply')}
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[#C2410C] shrink-0" />
            </button>
          )}

      {/* 1. Date Header Bar + 7-Day Strip */}
      <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-3.5 sm:p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            aria-label={bi('আগের দিন', 'Previous day')}
            onClick={() => setSelectedDate((d) => addDaysYMD(d, -1))}
            className="w-11 h-11 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setDatePickerOpen(true)}
            className="flex-1 min-h-[44px] px-2 rounded-xl hover:bg-[#F7F8F5] flex items-center justify-center gap-2 transition-colors min-w-0 cursor-pointer"
          >
            <Calendar className="w-4 h-4 text-[#0B5D3B] shrink-0" />
            <span className="text-base sm:text-lg font-bold text-[#14201A] truncate tabular-nums">
              {formatDateHeaderLocalized(selectedDate, lang)}
            </span>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isToday && (
              <button
                type="button"
                onClick={() => setSelectedDate(clock.todayYMD)}
                className="min-h-[38px] px-3 rounded-full bg-[#EAF4EE] hover:bg-[#D9ECE1] text-[#0B5D3B] text-xs font-bold transition-colors cursor-pointer"
              >
                {bi('আজ', 'Today')}
              </button>
            )}

            <button
              type="button"
              aria-label={bi('পরের দিন', 'Next day')}
              onClick={() => setSelectedDate((d) => addDaysYMD(d, 1))}
              className="w-11 h-11 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>

            {isActiveManager && (
              <button
                type="button"
                aria-label={bi('মিল সেটিংস', 'Meal settings')}
                onClick={() => navigate(`/app/meal-settings${messQuery}`)}
                className="w-11 h-11 rounded-xl border border-[#E3E9E4] hover:bg-[#EAF4EE] hover:text-[#0B5D3B] text-[#5B6B62] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              >
                <Settings className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {/* 7-Day Strip (Sun..Sat) */}
        <div className="grid grid-cols-7 gap-1">
          {weekDays.map((ymd) => {
            const selected = ymd === selectedDate;
            const today = ymd === clock.todayYMD;
            const dayNum = parseYMDParts(ymd).day;

            return (
              <button
                key={ymd}
                type="button"
                onClick={() => setSelectedDate(ymd)}
                className={`min-w-0 min-h-[54px] px-0.5 rounded-xl flex flex-col items-center justify-center gap-0.5 overflow-hidden transition-colors cursor-pointer ${
                  selected
                    ? 'bg-[#0B5D3B] text-white shadow-sm'
                    : today
                      ? 'bg-[#EAF4EE]/80 text-[#0B5D3B]'
                      : 'text-[#14201A] hover:bg-[#F7F8F5]'
                }`}
              >
                <span
                  className={`text-[11px] font-semibold leading-none whitespace-nowrap truncate max-w-full ${
                    selected ? 'text-white/85' : 'text-[#5B6B62]'
                  }`}
                >
                  {formatWeekdayLocalized(ymd, lang, true)}
                </span>
                <span className="text-sm sm:text-base font-bold tabular-nums leading-tight mt-0.5">
                  {dayNum}
                </span>
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full ${
                    today
                      ? selected
                        ? 'bg-white'
                        : 'bg-[#0B5D3B]'
                      : 'bg-transparent'
                  }`}
                />
              </button>
            );
          })}
        </div>
      </section>

      {/* Closed Month Lock Banner */}
      {closedMonthRecord && (
        <ClosedMonthLockBanner record={closedMonthRecord} />
      )}

      {/* 2. Day Summary Band — Cook's Number (Green Gradient Card) */}
      <section className="rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white p-5 sm:p-6 shadow-soft">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-xs sm:text-sm font-semibold text-white/80">
              {isToday
                ? bi('আজ মোট মিল', "Today's total meals")
                : bi('মোট মিল', 'Total meals')}
            </div>
            <div className="mt-1 text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums">
              {loadingDay && members.length === 0
                ? '—'
                : formatMealNumber(daySummary.totalMeals)}
            </div>
          </div>

          {saveBadge !== 'idle' && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 border border-white/25 px-3 py-1 text-xs font-semibold text-white shrink-0">
              {saveBadge === 'saving' ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{bi('সংরক্ষণ হচ্ছে', 'Saving')}</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>{isOnline ? bi('সংরক্ষিত', 'Saved') : bi('অফলাইনে সেভ', 'Saved offline')}</span>
                </>
              )}
            </span>
          )}
        </div>

        {/* Meal People Counts (includes guests + "+X অতিথি" tag when guests exist) */}
        <div className="mt-4 pt-3.5 border-t border-white/15 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm font-semibold text-white/95 tabular-nums">
          {enabledMeals.map((meal, idx) => {
            const slot = daySummary.counts[meal];
            return (
              <React.Fragment key={meal}>
                {idx > 0 && <span className="text-white/40">·</span>}
                <span className="inline-flex items-center gap-1">
                  <span>
                    {mealLabelFull(meal)} {slot.total}
                    {lang === 'bn' ? ' জন' : ''}
                  </span>
                  {slot.guests > 0 && (
                    <span className="rounded-full bg-[#F97316] text-white px-2 py-0.5 text-[11px] font-bold">
                      +{slot.guests} {bi('অতিথি', 'guest')}
                    </span>
                  )}
                </span>
              </React.Fragment>
            );
          })}
        </div>
      </section>

      {/* Desktop Month Summary Entry inside sticky left column */}
      <button
        type="button"
        onClick={() => navigate(`/app/meals/month${messQuery}`)}
        className="hidden lg:flex w-full min-h-[60px] px-4 py-3.5 rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/40 shadow-soft items-center justify-between gap-3 text-left transition-colors cursor-pointer"
      >
        <div className="min-w-0">
          <div className="text-sm font-bold text-[#14201A]">
            {bi('এই মাসের মিল', 'This month meals')}
          </div>
          <div className="mt-0.5 text-xs font-semibold text-[#5B6B62] tabular-nums">
            {currentMonthRange.label}
          </div>
        </div>
        <ChevronRight className="w-5 h-5 text-[#0B5D3B] shrink-0" />
      </button>
          </div>

          <div className="lg:col-span-8 space-y-4 sm:space-y-5 min-w-0">
      {/* 3. My Meals Card ("আমার মিল") */}
      {myMember && myResolved && (
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E3E9E4] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <UtensilsCrossed className="w-4 h-4 text-[#0B5D3B] shrink-0" />
              <h2 className="text-base sm:text-lg font-bold text-[#14201A] whitespace-nowrap">
                {bi('আমার মিল', 'My meals')}
              </h2>
              {myResolved.eligibility === 'eligible' && (
                <>
                  <span className="text-[#CBD5CF]" aria-hidden="true">·</span>
                  <span className="text-xs font-semibold text-[#5B6B62] whitespace-nowrap">
                    {isManualMode
                      ? bi('ম্যানুয়াল', 'Manual')
                      : bi('অটো ডিফল্ট', 'Auto')}
                  </span>
                </>
              )}
            </div>

            {myResolved.eligibility === 'eligible' && (
              <div className="flex items-center gap-2 shrink-0">
                {isToday && !isMonthClosed && mess.myStatus === 'active' && !mess.deactivated && (
                  <button
                    type="button"
                    disabled={sickLeaveBusy}
                    onClick={handleSickLeaveToday}
                    className="min-h-[34px] px-2.5 rounded-xl bg-[#FFF7ED] hover:bg-[#FFEDD5] border border-[#F97316]/40 text-[#C2410C] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    {sickLeaveBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <HeartPulse className="w-3.5 h-3.5" />
                    )}
                    <span>{bi('আজ অসুস্থ', 'Sick today')}</span>
                  </button>
                )}
                <span className="text-sm font-bold text-[#0B5D3B] tabular-nums whitespace-nowrap">
                  {isToday ? bi('আজ মোট', 'Today total') : bi('মোট', 'Total')}:{' '}
                  {formatMealNumber(myResolved.totalWeight)}
                </span>
              </div>
            )}
          </div>

          {/* Prompt 86: Member own Auto toggle (OFF before cutoff) */}
          {!isManualMode &&
            myResolved.eligibility === 'eligible' &&
            mess.myStatus === 'active' &&
            !mess.deactivated && (
              <div className="px-5 py-2.5 border-b border-[#E3E9E4] bg-[#F7F8F5]/70 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs sm:text-sm font-bold text-[#14201A] whitespace-nowrap">
                    {bi('অটো মিল', 'Auto meal')}
                  </span>
                  <span className="text-[#CBD5CF]" aria-hidden="true">·</span>
                  <span className="text-[11px] sm:text-xs font-medium text-[#5B6B62] truncate">
                    {myUnlockedEnabledMeals.length > 0
                      ? bi('কাটঅফের আগে বন্ধ করা যাবে', 'OFF before cutoff')
                      : bi('সময় শেষ', 'Cutoff passed')}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={myAnyUnlockedOn}
                  aria-label={bi('আজকের অটো মিল চালু বা বন্ধ', 'Toggle today auto meals')}
                  disabled={isMonthClosed || myUnlockedEnabledMeals.length === 0}
                  onClick={handleToggleMyAutoDay}
                  className={`min-h-[36px] min-w-[78px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-between gap-1.5 whitespace-nowrap transition-colors shrink-0 ${
                    myAnyUnlockedOn
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-white border border-[#D8E2DC] text-[#5B6B62]'
                  } ${
                    !isMonthClosed && myUnlockedEnabledMeals.length > 0
                      ? 'cursor-pointer hover:opacity-95'
                      : 'opacity-55 cursor-not-allowed'
                  }`}
                >
                  <span>{myAnyUnlockedOn ? bi('চালু', 'ON') : bi('বন্ধ', 'OFF')}</span>
                  {myUnlockedEnabledMeals.length === 0 || isMonthClosed ? (
                    <Lock className="w-3 h-3 shrink-0" />
                  ) : myAnyUnlockedOn ? (
                    <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={3} />
                  ) : (
                    <X className="w-3 h-3 shrink-0" strokeWidth={3} />
                  )}
                </button>
              </div>
            )}

          {myResolved.eligibility !== 'eligible' ? (
            <div className="px-5 py-5 text-sm sm:text-base font-medium text-[#5B6B62]">
              {myResolved.eligibility === 'not_joined'
                ? bi('এই তারিখে আপনি মেসে যোগ দেননি।', 'You had not joined the mess on this date.')
                : bi('এই তারিখে আপনি মেস ছেড়ে গেছেন।', 'You had left the mess on this date.')}
            </div>
          ) : (
            <div className="divide-y divide-[#E3E9E4]">
              {enabledMeals.map((meal) => {
                const isOn = myResolved[meal];
                const guestCount = myResolved.guests[meal];
                const weightVal = myResolved.isDefault
                  ? settings.weights[meal]
                  : myResolved.weightsUsed[meal];
                const editable = canMemberEditMeal(myMember, meal);
                const lockText = !editable ? getLockReason(meal) : '';

                return (
                  <div key={meal} className="px-5 py-4 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-bold text-[#14201A]">
                            {mealLabelFull(meal)}
                          </span>
                          <span className="rounded-full bg-[#F7F8F5] border border-[#E3E9E4] text-[#5B6B62] px-2.5 py-0.5 text-xs font-semibold tabular-nums">
                            {formatMealNumber(weightVal)} {bi('মিল', 'meal')}
                          </span>
                          {!editable && lockText && (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B6B62]">
                              <Lock className="w-3.5 h-3.5" />
                              <span>{lockText}</span>
                              {canSubmitMealRequest &&
                                !isMonthClosed &&
                                !canManageMeals && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRequestSheetState({
                                        open: true,
                                        defaultDateYMD: selectedDate,
                                        defaultType: isOn ? 'off' : 'on',
                                        defaultMeals: [meal],
                                      })
                                    }
                                    className="rounded-lg bg-[#FFF7ED] hover:bg-[#FFEDD5] border border-[#F97316]/30 text-[#C2410C] px-2 py-0.5 text-[11px] font-bold cursor-pointer"
                                  >
                                    {bi('অনুরোধ করুন', 'Request')}
                                  </button>
                                )}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs font-medium text-[#5B6B62] tabular-nums">
                          {bi('শেষ সময়', 'Cutoff')}: {getCutoffLabel(meal)}
                        </div>
                      </div>

                      {/* Large Tactile Switch */}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isOn}
                        aria-disabled={!editable}
                        aria-label={`${mealLabelFull(meal)} ${isOn ? bi('চালু', 'ON') : bi('বন্ধ', 'OFF')}`}
                        disabled={!editable && !isMonthClosed}
                        onClick={() => handleToggleMeal(myMember, meal)}
                        className={`min-h-[48px] min-w-[96px] px-3.5 rounded-xl font-bold text-sm inline-flex items-center justify-between gap-2 transition-colors ${
                          isOn
                            ? 'bg-[#0B5D3B] text-white'
                            : 'bg-[#F1F5F2] text-[#5B6B62] border border-[#D8E2DC]'
                        } ${
                          editable
                            ? 'cursor-pointer hover:opacity-95'
                            : 'opacity-65 cursor-not-allowed'
                        }`}
                      >
                        <span>{isOn ? bi('চালু', 'ON') : bi('বন্ধ', 'OFF')}</span>
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center ${
                            isOn ? 'bg-white text-[#0B5D3B]' : 'bg-[#CBD5CF] text-white'
                          }`}
                        >
                          {isMonthClosed ? (
                            <Lock className="w-3 h-3" />
                          ) : isOn ? (
                            <Check className="w-3.5 h-3.5" strokeWidth={3} />
                          ) : (
                            <X className="w-3 h-3" strokeWidth={3} />
                          )}
                        </span>
                      </button>
                    </div>

                    {/* Guest Stepper */}
                    <div className="flex items-center justify-between gap-3 pt-1">
                      <span className="text-sm font-semibold text-[#5B6B62]">
                        {bi('অতিথি', 'Guest')}
                      </span>

                      <div className="inline-flex items-center gap-1.5 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-1">
                        <button
                          type="button"
                          aria-label={bi(
                            `${mealLabelFull(meal)} অতিথি কমান`,
                            `Decrease ${mealLabelFull(meal)} guests`
                          )}
                          aria-disabled={!editable || guestCount <= 0}
                          disabled={(!editable && !isMonthClosed) || (!isMonthClosed && guestCount <= 0)}
                          onClick={() => handleStepGuest(myMember, meal, -1)}
                          className={`w-11 h-11 rounded-lg bg-white border border-[#E3E9E4] text-[#14201A] flex items-center justify-center ${
                            editable && guestCount > 0
                              ? 'hover:bg-[#EAF4EE] hover:text-[#0B5D3B] cursor-pointer'
                              : 'opacity-40 cursor-not-allowed'
                          }`}
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="w-9 text-center text-base font-bold text-[#14201A] tabular-nums">
                          {guestCount}
                        </span>
                        <button
                          type="button"
                          aria-label={bi(
                            `${mealLabelFull(meal)} অতিথি বাড়ান`,
                            `Increase ${mealLabelFull(meal)} guests`
                          )}
                          aria-disabled={!editable || guestCount >= MAX_GUESTS_PER_MEAL}
                          disabled={(!editable && !isMonthClosed) || (!isMonthClosed && guestCount >= MAX_GUESTS_PER_MEAL)}
                          onClick={() => handleStepGuest(myMember, meal, 1)}
                          className={`w-11 h-11 rounded-lg bg-white border border-[#E3E9E4] text-[#14201A] flex items-center justify-center ${
                            editable && guestCount < MAX_GUESTS_PER_MEAL
                              ? 'hover:bg-[#EAF4EE] hover:text-[#0B5D3B] cursor-pointer'
                              : 'opacity-40 cursor-not-allowed'
                          }`}
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Member Meal Comment Box (Prompt 82/84) */}
          {settings.allowMemberMealComment !== false &&
            myResolved.eligibility === 'eligible' &&
            mess.myStatus === 'active' &&
            !mess.deactivated && (
              <div className="px-5 py-3.5 border-t border-[#E3E9E4] bg-[#F7F8F5]/60">
                {(() => {
                  const savedNote = commentsByMemberId.get(myMember.id)?.note || '';
                  const draftVal = commentDraft !== null ? commentDraft : savedNote;
                  const canSaveComment =
                    isOnline &&
                    !isMonthClosed &&
                    !commentSaving &&
                    Boolean(user) &&
                    draftVal.trim() !== savedNote.trim();
                  return (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!canSaveComment || !user) return;
                        setCommentSaving(true);
                        try {
                          await saveMealComment(mess.id, {
                            dateYMD: selectedDate,
                            memberId: myMember.id,
                            note: draftVal,
                            actorUid: user.uid,
                          });
                          setCommentsByMemberId((prev) => {
                            const next = new Map(prev);
                            const cleaned = draftVal.trim();
                            if (!cleaned) {
                              next.delete(myMember.id);
                            } else {
                              next.set(myMember.id, {
                                id: mealEntryKey(selectedDate, myMember.id),
                                date: selectedDate,
                                memberId: myMember.id,
                                note: cleaned,
                                updatedBy: user.uid,
                              });
                            }
                            return next;
                          });
                          setCommentDraft(null);
                          showToast(
                            draftVal.trim()
                              ? bi('মন্তব্য সংরক্ষিত হয়েছে', 'Comment saved')
                              : bi('মন্তব্য মুছে ফেলা হয়েছে', 'Comment cleared')
                          );
                        } catch {
                          showToast(bi('মন্তব্য সংরক্ষণ করা যায়নি', 'Could not save comment'));
                        } finally {
                          setCommentSaving(false);
                        }
                      }}
                      className="flex flex-col sm:flex-row sm:items-center gap-2"
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#5B6B62] shrink-0">
                        <MessageSquareText className="w-3.5 h-3.5 text-[#0B5D3B]" />
                        <span>{bi('মিল মন্তব্য', 'Meal note')}</span>
                      </div>
                      <div className="flex-1 flex items-center gap-2 min-w-0">
                        <input
                          type="text"
                          maxLength={240}
                          value={draftVal}
                          onChange={(e) => setCommentDraft(e.target.value)}
                          disabled={!isOnline || isMonthClosed || commentSaving}
                          placeholder={bi('যেমন: দেরিতে খাব, ডিম ছাড়া...', 'e.g. eating late, no egg...')}
                          className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] placeholder:text-[#8A9890] focus:outline-none focus:border-[#0B5D3B] disabled:opacity-60"
                        />
                        <button
                          type="submit"
                          disabled={!canSaveComment}
                          className="min-h-[40px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold shrink-0 disabled:opacity-50 cursor-pointer"
                        >
                          {commentSaving ? bi('সংরক্ষণ...', 'Saving...') : bi('সংরক্ষণ', 'Save')}
                        </button>
                      </div>
                    </form>
                  );
                })()}
              </div>
            )}
        </section>
      )}

      {/* 3b. Selected Date Menu Preview + Anonymous Food Rating */}
      {(() => {
        const menuSlots: MealSlot[] = settings.breakfastEnabled
          ? ['breakfast', 'lunch', 'dinner']
          : ['lunch', 'dinner'];
        const hasDishes = menuSlots.some(
          (s) => selectedDayMenu[s].trim().length > 0
        );
        if (!hasDishes && !canManageMeals) return null;
        return (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 sm:p-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <UtensilsCrossed className="w-4 h-4 text-[#F97316] shrink-0" />
                <h3 className="text-sm sm:text-base font-bold text-[#14201A] truncate">
                  {isToday
                    ? bi('আজকের মেনু', 'Today’s menu')
                    : bi('এই দিনের মেনু', 'Menu for this date')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() =>
                  navigate(`/app/menu${messQuery}`, {
                    state: { backTo: `/app/meal${messQuery}` },
                  })
                }
                className="text-xs font-bold text-[#0B5D3B] hover:underline shrink-0 cursor-pointer min-h-[36px] px-1"
              >
                {hasDishes
                  ? bi('সম্পূর্ণ মেনু', 'Full menu')
                  : bi('মেনু সেট করুন', 'Set menu')}
              </button>
            </div>

            {hasDishes ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {menuSlots.map((slot) => {
                  const dish = selectedDayMenu[slot].trim();
                  const isSpecial = selectedDayMenu.specialFlags[slot];
                  return (
                    <div
                      key={slot}
                      className={`rounded-xl px-3 py-2 border ${
                        isSpecial
                          ? 'bg-[#FFF7ED] border-[#F97316]/35'
                          : 'bg-[#F7F8F5] border-[#E3E9E4]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold text-[#0B5D3B]">
                          {lang === 'en'
                            ? MEAL_SLOT_LABELS[slot].en
                            : MEAL_SLOT_LABELS[slot].bn}
                        </span>
                        {isSpecial && (
                          <span className="rounded-full bg-[#F97316] text-white px-1.5 py-0.5 text-[9px] font-bold">
                            {bi('বিশেষ', 'Special')}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs sm:text-sm font-semibold text-[#14201A] truncate">
                        {dish || '—'}
                      </p>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[#5B6B62]">
                {bi(
                  'সাপ্তাহিক মেনু সাজালে প্রতিদিনের খাবার এখানে দেখাবে।',
                  'Set up the weekly menu to show daily dishes here.'
                )}
              </p>
            )}
          </section>
        );
      })()}

      {user &&
        myMember &&
        myMember.status === 'active' &&
        !myMember.isOffline &&
        !mess.deactivated && (
          <FoodRatingSection
            messId={mess.id}
            dateYMD={selectedDate}
            todayYMD={clock.todayYMD}
            actorUid={user.uid}
            breakfastEnabled={settings.breakfastEnabled}
            isOnline={isOnline}
            resolvedMenu={selectedDayMenu}
            ratingsById={foodRatingsById}
            onOpenAllRatings={() =>
              navigate('/app/menu?tab=ratings', {
                state: { backTo: '/app/meal' },
              })
            }
          />
        )}

      {/* 4. Range Off/On + Meal Request Triggers */}
      {(canManageMeals || mess.myStatus === 'active') && (
        <div
          className={`grid gap-3 ${
            canSubmitMealRequest ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
          }`}
        >
          <button
            type="button"
            aria-disabled={isMonthClosed}
            onClick={() => {
              if (isMonthClosed) {
                showToast(getLockedMonthToast(lang));
                return;
              }
              setRangeSheetOpen(true);
            }}
            className={`w-full min-h-[48px] px-5 rounded-2xl bg-white border border-[#E3E9E4] shadow-soft font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors ${
              isMonthClosed
                ? 'text-[#5B6B62] opacity-65 cursor-not-allowed'
                : 'hover:border-[#0B5D3B]/40 hover:bg-[#EAF4EE]/40 text-[#0B5D3B] cursor-pointer'
            }`}
          >
            {isMonthClosed ? (
              <Lock className="w-4 h-4" />
            ) : (
              <CalendarRange className="w-5 h-5" />
            )}
            <span>{bi('একসাথে বন্ধ/চালু', 'Bulk ON / OFF')}</span>
          </button>

          {canSubmitMealRequest && (
            <button
              type="button"
              aria-disabled={isMonthClosed}
              onClick={() => {
                if (isMonthClosed) {
                  showToast(getLockedMonthToast(lang));
                  return;
                }
                setRequestSheetState({
                  open: true,
                  defaultDateYMD: selectedDate,
                  defaultType: 'off',
                });
              }}
              className={`w-full min-h-[48px] px-5 rounded-2xl bg-white border border-[#E3E9E4] shadow-soft font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors ${
                isMonthClosed
                  ? 'text-[#5B6B62] opacity-65 cursor-not-allowed'
                  : 'hover:border-[#F97316]/50 hover:bg-[#FFF7ED]/60 text-[#C2410C] cursor-pointer'
              }`}
            >
              <Send className="w-4 h-4" />
              <span>{bi('মিল / অতিথি অনুরোধ', 'Meal / guest request')}</span>
            </button>
          )}
        </div>
      )}

      {/* 5. Everyone's Board ("সবার মিল") */}
      <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E3E9E4] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#14201A] whitespace-nowrap">
              {bi('সবার মিল', "Everyone's meals")}
            </h2>
            <span className="text-xs font-semibold text-[#5B6B62] tabular-nums whitespace-nowrap">
              ({bi(`${eligibleMembers.length} জন`, `${eligibleMembers.length}`)})
            </span>
            <span className="text-[#CBD5CF]" aria-hidden="true">·</span>
            <span className="text-xs font-semibold text-[#0B5D3B] whitespace-nowrap">
              {isManualMode ? bi('ম্যানুয়াল', 'Manual') : bi('অটো ডিফল্ট', 'Auto')}
            </span>
          </div>

          {members.length > 12 && (
            <div className="relative w-full sm:w-56">
              <Search className="w-4 h-4 text-[#5B6B62] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={bi('নাম খুঁজুন', 'Search name')}
                className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:bg-white focus:border-[#0B5D3B]"
              />
            </div>
          )}
        </div>

        {/* Prompt 86: Manual Mode Bulk Selection + Chips + Reason + Save */}
        {showManualBulkControls && (
          <div className="px-4 sm:px-5 py-3 border-b border-[#E3E9E4] bg-[#F7F8F5]/80 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-[#14201A] cursor-pointer whitespace-nowrap select-none mr-1">
                <input
                  type="checkbox"
                  checked={allEligibleSelected}
                  onChange={toggleSelectAllEligible}
                  className="w-4 h-4 accent-[#0B5D3B] rounded cursor-pointer"
                />
                <span>
                  {selectedEligibleMembers.length > 0
                    ? bi(
                        `${selectedEligibleMembers.length} জন নির্বাচিত`,
                        `${selectedEligibleMembers.length} selected`
                      )
                    : bi('সবাই নির্বাচন', 'Select all')}
                </span>
              </label>

              <div className="flex items-center gap-1.5 ml-auto sm:ml-0">
                {enabledMeals.map((meal) => {
                  const active = bulkMeals[meal];
                  return (
                    <button
                      key={meal}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleBulkMealChip(meal)}
                      className={`min-h-[34px] px-2.5 rounded-xl text-xs font-bold whitespace-nowrap inline-flex items-center gap-1 transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0B5D3B] text-white'
                          : 'bg-white border border-[#CBD5CF] text-[#5B6B62] hover:bg-[#EAF4EE]'
                      }`}
                    >
                      {active && <Check className="w-3 h-3 shrink-0" strokeWidth={3} />}
                      <span>{mealLabelFull(meal)}</span>
                    </button>
                  );
                })}
              </div>

              {selectedEligibleMembers.length > 0 && (
                <button
                  type="button"
                  aria-label={bi('নির্বাচন বাতিল', 'Clear selection')}
                  onClick={() => {
                    setSelectedMemberIds(new Set());
                    setBulkReason('');
                  }}
                  className="w-8 h-8 rounded-lg border border-[#E3E9E4] bg-white text-[#5B6B62] hover:text-[#14201A] flex items-center justify-center shrink-0 cursor-pointer ml-auto"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {selectedEligibleMembers.length > 0 && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={160}
                  value={bulkReason}
                  onChange={(e) => setBulkReason(e.target.value)}
                  placeholder={bi('কারণ (ঐচ্ছিক, অডিটে থাকবে)', 'Reason (optional, logged)')}
                  className="flex-1 min-w-0 min-h-[38px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-xs sm:text-sm text-[#14201A] placeholder:text-[#8A9890] focus:outline-none focus:border-[#0B5D3B]"
                />
                <button
                  type="button"
                  disabled={bulkSaving}
                  onClick={() => void handleBulkManualSave()}
                  className="min-h-[38px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] disabled:opacity-60 text-white text-xs sm:text-sm font-bold whitespace-nowrap inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {bulkSaving && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                  <span>{bi('সংরক্ষণ', 'Save')}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {membersLoading && members.length === 0 ? (
          <div className="p-5 space-y-3 animate-pulse">
            <div className="h-14 rounded-xl bg-[#F7F8F5]" />
            <div className="h-14 rounded-xl bg-[#F7F8F5]" />
            <div className="h-14 rounded-xl bg-[#F7F8F5]" />
          </div>
        ) : (
          <>
            {/* Mobile Row-Based Board (Zero Horizontal Scroll) */}
            <div className="md:hidden divide-y divide-[#E3E9E4]">
              {eligibleMembers.map((member) => {
                const resolved = daySummary.byMemberId.get(member.id);
                if (!resolved) return null;
                const totalMemberGuests =
                  (settings.breakfastEnabled ? resolved.guests.breakfast : 0) +
                  resolved.guests.lunch +
                  resolved.guests.dinner;
                const editedByManager =
                  !resolved.isDefault &&
                  Boolean(resolved.updatedBy) &&
                  resolved.updatedBy !== member.uid &&
                  member.role !== 'manager';

                return (
                  <div
                    key={member.id}
                    className={`px-4 py-3 flex items-center justify-between gap-2 ${
                      selectedMemberIds.has(member.id) ? 'bg-[#EAF4EE]/60' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {showManualBulkControls && (
                        <input
                          type="checkbox"
                          checked={selectedMemberIds.has(member.id)}
                          onChange={() => toggleSelectMember(member.id)}
                          aria-label={bi(`${member.name} নির্বাচন`, `Select ${member.name}`)}
                          className="w-4 h-4 accent-[#0B5D3B] shrink-0 cursor-pointer"
                        />
                      )}
                      <BoardAvatar member={member} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-sm font-bold text-[#14201A] truncate">
                            {member.name}
                          </span>
                          {!isManualMode && resolved.isDefault && !resolved.onLeave && (
                            <span className="text-[10px] font-semibold text-[#5B6B62] whitespace-nowrap shrink-0">
                              {bi('অটো', 'Auto')}
                            </span>
                          )}
                          {editedByManager && (
                            <span
                              title={bi('ম্যানেজার বদলেছেন', 'Edited by manager')}
                              aria-label={bi('ম্যানেজার বদলেছেন', 'Edited by manager')}
                              className="w-2 h-2 rounded-full bg-[#F97316] shrink-0"
                            />
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                          {member.isOffline && (
                            <span className="text-[10px] font-semibold text-[#5B6B62]">
                              {t('common.offline')}
                            </span>
                          )}
                          {resolved.onLeave && (
                            <span className="text-[10px] font-bold text-[#C2410C]">
                              {bi('ছুটিতে', 'On leave')}
                            </span>
                          )}
                          {resolved.overriddenFromPlan && (
                            <span className="text-[10px] font-semibold text-[#5B6B62]">
                              {bi('প্ল্যান থেকে বদলানো', 'Changed from plan')}
                            </span>
                          )}
                          {totalMemberGuests > 0 && (
                            <span className="text-[10px] font-bold text-[#C2410C] tabular-nums">
                              {bi('অতিথি', 'Guest')} +{totalMemberGuests}
                            </span>
                          )}
                          {canManageMeals && (
                            <>
                              <button
                                type="button"
                                onClick={() => setPlanSheetMemberId(member.id)}
                                className="text-[11px] font-semibold text-[#0B5D3B] hover:underline cursor-pointer"
                              >
                                {bi('প্ল্যান', 'Plan')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setLeaveSheetMemberId(member.id)}
                                className="text-[11px] font-semibold text-[#C2410C] hover:underline cursor-pointer"
                              >
                                {bi('ছুটি', 'Leave')}
                              </button>
                            </>
                          )}
                          {canManageMeals && (
                            <button
                              type="button"
                              aria-disabled={isMonthClosed}
                              onClick={() => {
                                if (isMonthClosed) {
                                  showToast(getLockedMonthToast(lang));
                                  return;
                                }
                                setGuestModalMemberId(member.id);
                              }}
                              className={`inline-flex items-center gap-0.5 text-[11px] font-semibold ${
                                isMonthClosed
                                  ? 'text-[#5B6B62] opacity-60 cursor-not-allowed'
                                  : 'text-[#0B5D3B] hover:underline cursor-pointer'
                              }`}
                            >
                              {isMonthClosed ? (
                                <Lock className="w-3 h-3" />
                              ) : (
                                <UserPlus className="w-3 h-3" />
                              )}
                              <span>{bi('অতিথি', 'Guest')}</span>
                            </button>
                          )}
                        </div>
                        {commentsByMemberId.get(member.id)?.note && (
                          <div className="mt-1 inline-flex items-start gap-1 max-w-full rounded-lg bg-[#EAF4EE]/75 border border-[#0B5D3B]/15 px-2 py-0.5 text-[11px] text-[#063D27]">
                            <MessageSquareText className="w-3 h-3 text-[#0B5D3B] shrink-0 mt-0.5" />
                            <span className="break-words">{commentsByMemberId.get(member.id)!.note}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Compact Meal Chips (স / দু / রা) + Manual Edit-Reason Trigger */}
                    <div className="flex items-center gap-1 shrink-0">
                      {enabledMeals.map((meal) => {
                        const isOn = resolved[meal];
                        const editable = canMemberEditMeal(member, meal);
                        return (
                          <button
                            key={meal}
                            type="button"
                            aria-disabled={!editable}
                            disabled={!editable && !isMonthClosed}
                            aria-label={`${member.name} ${mealLabelFull(meal)} ${isOn ? bi('চালু', 'ON') : bi('বন্ধ', 'OFF')}`}
                            onClick={() => handleToggleMeal(member, meal)}
                            className={`w-9 h-9 rounded-xl text-xs font-bold flex items-center justify-center transition-colors ${
                              isOn
                                ? 'bg-[#0B5D3B] text-white'
                                : 'bg-white border border-[#CBD5CF] text-[#5B6B62]'
                            } ${
                              editable
                                ? 'cursor-pointer active:scale-95'
                                : isMonthClosed
                                  ? 'cursor-not-allowed opacity-65'
                                  : 'cursor-default opacity-80'
                            }`}
                          >
                            {mealLabelShort(meal)}
                          </button>
                        );
                      })}
                      {showManualBulkControls && (
                        <button
                          type="button"
                          onClick={() => openManualEditModal(member)}
                          aria-label={bi('কারণসহ সম্পাদনা', 'Edit with reason')}
                          title={bi('কারণসহ সম্পাদনা', 'Edit with reason')}
                          className="w-8 h-9 rounded-lg text-[#5B6B62] hover:bg-[#EAF4EE] hover:text-[#0B5D3B] flex items-center justify-center cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Greyed Ineligible Rows (Not Joined / Left) */}
              {ineligibleMembers.map((member) => {
                const resolved = daySummary.byMemberId.get(member.id);
                const statusLabel =
                  resolved?.eligibility === 'not_joined'
                    ? bi('যোগ দেননি', 'Not joined')
                    : t('common.left');
                return (
                  <div
                    key={member.id}
                    className="px-4 py-3 bg-[#F7F8F5]/70 flex items-center justify-between gap-3 opacity-75"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <BoardAvatar member={member} muted />
                      <span className="text-sm font-semibold text-[#5B6B62] truncate">
                        {member.name}
                      </span>
                    </div>
                    <span className="rounded-full bg-[#E3E9E4] text-[#5B6B62] px-2.5 py-0.5 text-[11px] font-semibold shrink-0">
                      {statusLabel}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Desktop Grid Board (Member × Meal Columns — static header prevents row overlap) */}
            <div className="hidden md:block">
              <div
                className={`relative z-10 bg-[#F7F8F5] dark:bg-[#131F19] border-b border-[#E3E9E4] dark:border-[#24372D] grid items-center text-xs font-bold text-[#5B6B62] dark:text-[#9CB0A5] ${
                  showManualBulkControls
                    ? settings.breakfastEnabled
                      ? 'px-4 py-3 gap-2 grid-cols-[20px_minmax(0,1fr)_repeat(3,64px)_58px_42px_28px]'
                      : 'px-4 py-3 gap-2 grid-cols-[20px_minmax(0,1fr)_repeat(2,74px)_64px_46px_28px]'
                    : settings.breakfastEnabled
                      ? 'px-5 py-3 gap-2.5 grid-cols-[minmax(0,1.6fr)_repeat(3,74px)_72px_52px]'
                      : 'px-5 py-3 gap-3 grid-cols-[minmax(0,1.6fr)_repeat(2,88px)_84px_60px]'
                }`}
              >
                {showManualBulkControls && (
                  <div className="flex items-center justify-center">
                    <input
                      type="checkbox"
                      checked={allEligibleSelected}
                      onChange={toggleSelectAllEligible}
                      aria-label={bi('সবাই নির্বাচন', 'Select all')}
                      className="w-4 h-4 accent-[#0B5D3B] cursor-pointer"
                    />
                  </div>
                )}
                <div>{t('common.member')}</div>
                {enabledMeals.map((meal) => (
                  <div key={meal} className="text-center">
                    {mealLabelFull(meal)}
                  </div>
                ))}
                <div className="text-center">{bi('অতিথি', 'Guest')}</div>
                <div className="text-right">{bi('মোট', 'Total')}</div>
                {showManualBulkControls && <div aria-hidden="true" />}
              </div>

              <div className="relative z-0 divide-y divide-[#E3E9E4] dark:divide-[#24372D]">
                {eligibleMembers.map((member) => {
                  const resolved = daySummary.byMemberId.get(member.id);
                  if (!resolved) return null;
                  const totalMemberGuests =
                    (settings.breakfastEnabled ? resolved.guests.breakfast : 0) +
                    resolved.guests.lunch +
                    resolved.guests.dinner;
                  const editedByManager =
                    !resolved.isDefault &&
                    Boolean(resolved.updatedBy) &&
                    resolved.updatedBy !== member.uid &&
                    member.role !== 'manager';
                  const memberNote = commentsByMemberId.get(member.id)?.note;

                  return (
                    <div
                      key={member.id}
                      className={`relative z-0 grid items-center hover:bg-[#F7F8F5]/60 dark:hover:bg-[#1A2A22]/60 transition-colors ${
                        selectedMemberIds.has(member.id) ? 'bg-[#EAF4EE]/60' : ''
                      } ${
                        showManualBulkControls
                          ? settings.breakfastEnabled
                            ? 'px-4 py-3 gap-2 grid-cols-[20px_minmax(0,1fr)_repeat(3,64px)_58px_42px_28px]'
                            : 'px-4 py-3 gap-2 grid-cols-[20px_minmax(0,1fr)_repeat(2,74px)_64px_46px_28px]'
                          : settings.breakfastEnabled
                            ? 'px-5 py-3 gap-2.5 grid-cols-[minmax(0,1.6fr)_repeat(3,74px)_72px_52px]'
                            : 'px-5 py-3 gap-3 grid-cols-[minmax(0,1.6fr)_repeat(2,88px)_84px_60px]'
                      }`}
                    >
                      {showManualBulkControls && (
                        <div className="flex items-center justify-center">
                          <input
                            type="checkbox"
                            checked={selectedMemberIds.has(member.id)}
                            onChange={() => toggleSelectMember(member.id)}
                            aria-label={bi(`${member.name} নির্বাচন`, `Select ${member.name}`)}
                            className="w-4 h-4 accent-[#0B5D3B] cursor-pointer"
                          />
                        </div>
                      )}

                      <div className="flex items-center gap-3 min-w-0">
                        <BoardAvatar member={member} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-sm font-bold text-[#14201A] truncate">
                              {member.name}
                            </span>
                            {member.role === 'manager' && (
                              <span className="text-[11px] font-semibold text-[#C2410C] shrink-0 whitespace-nowrap">
                                · {t('common.manager')}
                              </span>
                            )}
                            {member.isHelper && member.role !== 'manager' && (
                              <span className="text-[11px] font-semibold text-[#0B5D3B] shrink-0 whitespace-nowrap">
                                · {t('role.helper')}
                              </span>
                            )}
                            {member.isOffline && (
                              <span className="text-[11px] font-semibold text-[#5B6B62] shrink-0 whitespace-nowrap">
                                · {t('common.offline')}
                              </span>
                            )}
                            {!isManualMode && resolved.isDefault && !resolved.onLeave && (
                              <span className="text-[11px] font-medium text-[#5B6B62] shrink-0 whitespace-nowrap">
                                · {bi('অটো', 'Auto')}
                              </span>
                            )}
                          </div>
                          {(editedByManager || resolved.onLeave || resolved.overriddenFromPlan) && (
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                              {editedByManager && (
                                <span className="font-medium text-[#C2410C]">
                                  {bi('ম্যানেজার বদলেছেন', 'Edited by manager')}
                                </span>
                              )}
                              {resolved.onLeave && (
                                <span className="font-bold text-[#C2410C]">
                                  {bi('ছুটিতে', 'On leave')}
                                </span>
                              )}
                              {resolved.overriddenFromPlan && (
                                <span className="font-medium text-[#5B6B62]">
                                  {bi('প্ল্যান থেকে বদলানো', 'Changed from plan')}
                                </span>
                              )}
                            </div>
                          )}
                          {memberNote && (
                            <div className="mt-1 inline-flex items-start gap-1 max-w-full rounded-lg bg-[#EAF4EE]/75 border border-[#0B5D3B]/15 px-2 py-0.5 text-[11px] text-[#063D27]">
                              <MessageSquareText className="w-3 h-3 text-[#0B5D3B] shrink-0 mt-0.5" />
                              <span className="break-words">{memberNote}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {enabledMeals.map((meal) => {
                        const isOn = resolved[meal];
                        const editable = canMemberEditMeal(member, meal);
                        return (
                          <div key={meal} className="flex justify-center">
                            <button
                              type="button"
                              aria-disabled={!editable}
                              disabled={!editable && !isMonthClosed}
                              aria-label={`${member.name} ${mealLabelFull(meal)} ${isOn ? bi('চালু', 'ON') : bi('বন্ধ', 'OFF')}`}
                              onClick={() => handleToggleMeal(member, meal)}
                              className={`${
                                showManualBulkControls ? 'min-w-[58px] h-9 px-2' : 'min-w-[66px] h-9 px-2.5'
                              } rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors ${
                                isOn
                                  ? 'bg-[#0B5D3B] text-white'
                                  : 'bg-white border border-[#CBD5CF] text-[#5B6B62]'
                              } ${
                                editable
                                  ? 'cursor-pointer hover:opacity-90'
                                  : isMonthClosed
                                    ? 'cursor-not-allowed opacity-65'
                                    : 'cursor-default opacity-80'
                              }`}
                            >
                              {isMonthClosed && <Lock className="w-3 h-3" />}
                              <span>{isOn ? bi('চালু', 'ON') : bi('বন্ধ', 'OFF')}</span>
                            </button>
                          </div>
                        );
                      })}

                      <div className="flex justify-center">
                        {canManageMeals ? (
                          <button
                            type="button"
                            aria-disabled={isMonthClosed}
                            onClick={() => {
                              if (isMonthClosed) {
                                showToast(getLockedMonthToast(lang));
                                return;
                              }
                              setGuestModalMemberId(member.id);
                            }}
                            className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold tabular-nums inline-flex items-center gap-1 transition-colors ${
                              isMonthClosed
                                ? 'bg-[#F7F8F5] text-[#5B6B62] border border-[#E3E9E4] opacity-60 cursor-not-allowed'
                                : totalMemberGuests > 0
                                  ? 'bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30 cursor-pointer'
                                  : 'bg-[#F7F8F5] text-[#5B6B62] border border-[#E3E9E4] hover:border-[#0B5D3B]/40 cursor-pointer'
                            }`}
                          >
                            {isMonthClosed ? (
                              <Lock className="w-3.5 h-3.5" />
                            ) : (
                              <UserPlus className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {totalMemberGuests > 0 ? `+${totalMemberGuests}` : '0'}
                            </span>
                          </button>
                        ) : totalMemberGuests > 0 ? (
                          <span className="text-xs font-bold text-[#C2410C] tabular-nums">
                            +{totalMemberGuests}
                          </span>
                        ) : (
                          <span className="text-xs text-[#5B6B62]">—</span>
                        )}
                      </div>

                      <div className="text-right text-sm font-bold text-[#14201A] tabular-nums">
                        {formatMealNumber(resolved.totalWeight)}
                      </div>

                      {showManualBulkControls && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => openManualEditModal(member)}
                            aria-label={bi('কারণসহ সম্পাদনা', 'Edit with reason')}
                            title={bi('কারণসহ সম্পাদনা', 'Edit with reason')}
                            className="w-8 h-8 rounded-lg text-[#5B6B62] hover:bg-[#EAF4EE] hover:text-[#0B5D3B] flex items-center justify-center cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}

                {ineligibleMembers.map((member) => {
                  const resolved = daySummary.byMemberId.get(member.id);
                  const statusLabel =
                    resolved?.eligibility === 'not_joined'
                      ? bi('যোগ দেননি', 'Not joined')
                      : t('common.left');
                  return (
                    <div
                      key={member.id}
                      className="px-5 py-3 bg-[#F7F8F5]/70 flex items-center justify-between opacity-75"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <BoardAvatar member={member} muted />
                        <span className="text-sm font-semibold text-[#5B6B62] truncate">
                          {member.name}
                        </span>
                      </div>
                      <span className="rounded-full bg-[#E3E9E4] text-[#5B6B62] px-3 py-0.5 text-xs font-semibold">
                        {statusLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </section>

      {/* 6. Month Summary Entry ("এই মাসের মিল") — Mobile only (desktop lives in sticky left rail) */}
      <button
        type="button"
        onClick={() => navigate(`/app/meals/month${messQuery}`)}
        className="lg:hidden w-full min-h-[64px] px-5 py-4 rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/40 shadow-soft flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
      >
        <div className="min-w-0">
          <div className="text-base font-bold text-[#14201A]">
            {bi('এই মাসের মিল', 'This month meals')}
          </div>
          <div className="mt-0.5 text-xs font-semibold text-[#5B6B62] tabular-nums">
            {currentMonthRange.label}
          </div>
        </div>
        <ChevronRight className="w-5 h-5 text-[#0B5D3B] shrink-0" />
      </button>
          </div>
        </div>
      )}

      {/* Prompt 23 sheets */}
      {planSheetMemberId &&
        members.find((m) => m.id === planSheetMemberId) && (
          <MealPlanSheet
            open
            onClose={() => setPlanSheetMemberId(null)}
            mess={mess}
            members={members}
            member={members.find((m) => m.id === planSheetMemberId) as MessMember}
          />
        )}
      {leaveSheetMemberId &&
        members.find((m) => m.id === leaveSheetMemberId) && (
          <LeaveSheet
            open
            onClose={() => setLeaveSheetMemberId(null)}
            mess={mess}
            members={members}
            member={members.find((m) => m.id === leaveSheetMemberId) as MessMember}
          />
        )}

      {/* Calendar Picker Modal */}
      <MealDatePickerModal
        open={datePickerOpen}
        selectedDate={selectedDate}
        todayYMD={clock.todayYMD}
        onSelectDate={(ymd) => setSelectedDate(ymd)}
        onClose={() => setDatePickerOpen(false)}
      />

      {/* Range On/Off Sheet */}
      <MealRangeSheet
        open={rangeSheetOpen}
        messId={mess.id}
        actorUid={user?.uid ?? ''}
        isManager={canManageMeals}
        actorRole={mealAuditRole}
        todayYMD={clock.todayYMD}
        members={members}
        myMember={myMember}
        settings={settings}
        onApplied={handleRangeApplied}
        onClose={() => setRangeSheetOpen(false)}
      />

      {/* Manager / Helper Quick Guest Modal for Any Member */}
      {canManageMeals && guestModalMember && guestModalResolved && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={bi('অতিথির মিল', 'Guest meals')}
          className="fixed inset-0 z-50 bg-black/45 px-4 flex items-center justify-center"
          onClick={() => setGuestModalMemberId(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E3E9E4]">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-[#14201A] truncate">
                  {bi('অতিথির মিল', 'Guest meals')} — {guestModalMember.name}
                </h3>
              </div>
              <button
                type="button"
                aria-label={t('common.close')}
                onClick={() => setGuestModalMemberId(null)}
                className="w-9 h-9 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              {enabledMeals.map((meal) => {
                const count = guestModalResolved.guests[meal];
                return (
                  <div
                    key={meal}
                    className="flex items-center justify-between gap-3"
                  >
                    <span className="text-sm font-bold text-[#14201A]">
                      {mealLabelFull(meal)}
                    </span>
                    <div className="inline-flex items-center gap-1.5 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-1">
                      <button
                        type="button"
                        disabled={count <= 0}
                        onClick={() => handleStepGuest(guestModalMember, meal, -1)}
                        className="w-11 h-11 rounded-lg bg-white border border-[#E3E9E4] text-[#14201A] hover:bg-[#EAF4EE] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="w-8 text-center text-base font-bold tabular-nums">
                        {count}
                      </span>
                      <button
                        type="button"
                        disabled={count >= MAX_GUESTS_PER_MEAL}
                        onClick={() => handleStepGuest(guestModalMember, meal, 1)}
                        className="w-11 h-11 rounded-lg bg-white border border-[#E3E9E4] text-[#14201A] hover:bg-[#EAF4EE] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setGuestModalMemberId(null)}
              className="w-full min-h-[48px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base transition-colors cursor-pointer"
            >
              {bi('সম্পন্ন', 'Done')}
            </button>
          </div>
        </div>
      )}

      {/* Prompt 86: Manual Single-Member Edit with Reason & Audit Modal */}
      {canManageMeals && manualEditMember && manualEditDraft && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={bi('কারণসহ মিল সম্পাদনা', 'Edit meal with reason')}
          className="fixed inset-0 z-50 bg-black/45 px-4 flex items-center justify-center"
          onClick={() => {
            if (!manualEditSaving) {
              setManualEditMemberId(null);
              setManualEditDraft(null);
            }
          }}
        >
          <form
            onSubmit={handleSaveManualEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E3E9E4]">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-[#14201A] truncate">
                  {manualEditMember.name}
                </h3>
                <p className="text-xs font-medium text-[#5B6B62] tabular-nums">
                  {formatDateHeaderLocalized(selectedDate, lang)}
                </p>
              </div>
              <button
                type="button"
                aria-label={t('common.close')}
                disabled={manualEditSaving}
                onClick={() => {
                  setManualEditMemberId(null);
                  setManualEditDraft(null);
                }}
                className="w-9 h-9 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className={`grid gap-2 ${settings.breakfastEnabled ? 'grid-cols-3' : 'grid-cols-2'}`}>
              {enabledMeals.map((meal) => {
                const isOn = manualEditDraft[meal];
                return (
                  <button
                    key={meal}
                    type="button"
                    aria-pressed={isOn}
                    onClick={() =>
                      setManualEditDraft((prev) =>
                        prev ? { ...prev, [meal]: !prev[meal] } : prev
                      )
                    }
                    className={`min-h-[44px] px-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                      isOn
                        ? 'bg-[#0B5D3B] text-white'
                        : 'bg-[#F7F8F5] border border-[#CBD5CF] text-[#5B6B62]'
                    }`}
                  >
                    {isOn && <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={3} />}
                    <span>{mealLabelFull(meal)}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="manual-edit-reason"
                className="block text-xs font-bold text-[#14201A]"
              >
                {bi('সম্পাদনার কারণ (অডিটে থাকবে)', 'Edit reason (logged)')}
              </label>
              <input
                id="manual-edit-reason"
                type="text"
                maxLength={160}
                value={manualEditDraft.reason}
                onChange={(e) =>
                  setManualEditDraft((prev) =>
                    prev ? { ...prev, reason: e.target.value } : prev
                  )
                }
                placeholder={bi('যেমন: ফোনে জানিয়েছে / গেস্ট পরিবর্তন', 'e.g. phone request / guest change')}
                className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] placeholder:text-[#8A9890] focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={manualEditSaving}
                onClick={() => {
                  setManualEditMemberId(null);
                  setManualEditDraft(null);
                }}
                className="flex-1 min-h-[44px] rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-sm cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={manualEditSaving}
                className="flex-1 min-h-[44px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] disabled:opacity-60 text-white font-bold text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {manualEditSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bi('সংরক্ষণ', 'Save')}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Meal Request Modal / Sheet */}
      {canSubmitMealRequest && (
        <MealRequestSheet
          open={requestSheetState.open}
          messId={mess.id}
          actorUid={user?.uid ?? ''}
          actorName={actorDisplayName}
          isManager={canManageMeals}
          actorRole={mealAuditRole}
          todayYMD={clock.todayYMD}
          nowHHMM={clock.nowHHMM}
          defaultDateYMD={requestSheetState.defaultDateYMD}
          defaultType={requestSheetState.defaultType}
          defaultMeals={requestSheetState.defaultMeals}
          members={members}
          myMember={myMember}
          settings={settings}
          monthStartDay={mess.monthStartDay}
          monthsByKey={monthsByKey}
          onSubmitted={(res) => mergeMutatedEntries(res.writtenEntries)}
          onClose={() =>
            setRequestSheetState((prev) => ({ ...prev, open: false }))
          }
        />
      )}
    </div>
  );
};
