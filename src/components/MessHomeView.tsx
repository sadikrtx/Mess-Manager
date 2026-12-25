import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  BedDouble,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock,
  Compass,
  ExternalLink,
  FileText,
  History,
  Home,
  Loader2,
  Lock,
  MapPin,
  Megaphone,
  MessageCircle,
  Package,
  Pin,
  Plus,
  ReceiptText,
  Search,
  Settings,
  ShoppingBasket,
  Siren,
  Sparkles,
  Users,
  UtensilsCrossed,
  Video,
  Vote,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { CrossPromoCard } from './CrossPromoCard';
import {
  formatDisplayDate,
  getDhakaNowHHMM,
  getMessMonthRange,
  getTodayDhakaYMD,
  shiftMessMonth,
} from '../lib/dateUtils';
import {
  computeBazarSummary,
  formatTaka,
  type BazarEntry,
  type ShoppingListItem,
} from '../lib/bazarEngine';
import { subscribeShoppingList } from '../lib/bazarService';
import {
  dismissLowStockBannerToday,
  isLowStock,
  isLowStockBannerDismissedToday,
  type InventoryItem,
} from '../lib/inventoryEngine';
import { subscribeInventoryItems } from '../lib/inventoryService';
import {
  resolveBookingItem,
  type BazarBooking,
} from '../lib/bazarBookingEngine';
import { subscribeMessBookings } from '../lib/bazarBookingService';
import { BestMemberCard } from './BestMemberCard';
import { PrayerTimesCard } from './PrayerTimesCard';
import {
  dutyForDate,
  type DutyOverride,
} from '../lib/dutyEngine';
import { subscribeDutyOverrides } from '../lib/dutyService';
import {
  computeFixedCostsMonthSummary,
  formatSignedTaka,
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
import {
  computeDaySummary,
  computeEntryTotalWeight,
  formatMealNumber,
  getEnabledMeals,
  isMealLockedForMember,
  mealEntryKey,
  type MealEntry,
  type MealType,
} from '../lib/mealEngine';
import { fetchMealsForDate, saveMealEntry } from '../lib/mealService';
import type { MessMember, MessRoom, MessWithRole } from '../lib/messService';
import { getLatestHomeNotice, type Notice } from '../lib/noticeEngine';
import { subscribeMessNotices } from '../lib/noticeService';
import { addDaysYMD } from '../lib/dateUtils';
import type { MealRequest, MealSurvey } from '../lib/mealRequestEngine';
import {
  subscribeMessMealRequests,
  subscribeMessSurveys,
} from '../lib/mealRequestService';
import type { ChatUnreadSummary } from '../lib/chatEngine';
import { subscribeChatUnreadSummary } from '../lib/chatService';
import {
  formatCountdownDhaka,
  getEligibleVoters,
  getPollEffectiveStatus,
  isManagerInactive30Days,
  type HandoverRecord,
  type InactiveElectionRequest,
  type Poll,
  type VoteReceipt,
} from '../lib/pollEngine';
import {
  finalizeScheduledHandover,
  subscribeActiveHandover,
  subscribeInactiveRequests,
  subscribeMessPolls,
  subscribePollVoteReceipts,
} from '../lib/pollService';
import {
  canViewMeeting,
  formatMeetingCountdown,
  formatMeetingDateTime,
  getMeetingEffectiveStatus,
  getProviderLabel,
  isMeetingInJoinWindow,
  type Meeting,
} from '../lib/meetingEngine';
import {
  ensureAutoMeetingReminders,
  recordMeetingJoinClick,
  subscribeMessMeetings,
} from '../lib/meetingService';
import { InviteCard } from './InviteCard';
import {
  BudgetCapCard,
  BudgetForecastCard,
  LowFundBanner,
  useFinanceAlertWatcher,
} from './FinanceAlertCards';
import {
  computeBudgetForecast,
  expectedRemainingMeals,
} from '../lib/depositProEngine';
import {
  MEAL_SLOT_LABELS,
  resolveDayMenu,
  type MealSlot,
  type MenuOverride,
  type WeeklyMenu,
} from '../lib/menuEngine';
import {
  subscribeMenuOverrides,
  subscribeWeeklyMenu,
} from '../lib/menuService';
import {
  getUrgentOpenComplaints,
  type ComplaintTicket,
} from '../lib/complaintsEngine';
import { subscribeMessComplaints } from '../lib/complaintsService';

interface MessHomeViewProps {
  mess: MessWithRole;
  members: MessMember[];
  rooms: MessRoom[];
  membersLoading: boolean;
}

const MemberAvatarCircle: React.FC<{
  name: string;
  photoURL?: string;
  sizeClass?: string;
  borderClass?: string;
}> = ({
  name,
  photoURL,
  sizeClass = 'w-9 h-9',
  borderClass = 'border-2 border-white',
}) => {
  const [imgErr, setImgErr] = useState(false);
  const initial = name.trim().slice(0, 1).toUpperCase() || 'স';

  if (photoURL && !imgErr) {
    return (
      <img
        src={photoURL}
        alt={name}
        title={name}
        referrerPolicy="no-referrer"
        onError={() => setImgErr(true)}
        className={`${sizeClass} rounded-full object-cover ${borderClass} shadow-sm shrink-0`}
      />
    );
  }

  return (
    <span
      title={name}
      className={`${sizeClass} rounded-full bg-[#EAF4EE] text-[#0B5D3B] ${borderClass} font-bold text-xs flex items-center justify-center shadow-sm shrink-0`}
    >
      {initial}
    </span>
  );
};

interface ActionStripItem {
  id: string;
  label: string;
  sublabel?: string;
  to: string;
  dismissible?: boolean;
  onDismiss?: () => void;
}

export const MessHomeView: React.FC<MessHomeViewProps> = ({
  mess,
  members,
  rooms,
  membersLoading,
}) => {
  const { user, profile } = useAuth();
  const { monthsByKey, planLeave, membersReady, refreshMembers, refreshMesses } =
    useMess();
  const { isOnline, outboxItems, enqueueOfflineWrite } = useOfflineSync();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const mealLabel = (meal: MealType) =>
    meal === 'breakfast'
      ? bi('সকাল', 'Breakfast')
      : meal === 'lunch'
        ? bi('দুপুর', 'Lunch')
        : bi('রাত', 'Dinner');

  const isLeft = mess.myStatus === 'left';
  const isActiveManager = mess.myRole === 'manager' && !isLeft;
  const messQuery = '';
  const todayYMD = getTodayDhakaYMD();

  // Live Dhaka clock (re-evaluated every 60s for meal cutoff quick toggle)
  const [nowHHMM, setNowHHMM] = useState<string>(() => getDhakaNowHHMM());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowHHMM(getDhakaNowHHMM());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Prevent duplicate Firestore listeners / API fetches across mobile & desktop branches
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : false
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Today's meals + quick toggle busy flag
  const [todayEntries, setTodayEntries] = useState<Map<string, MealEntry>>(
    () => new Map()
  );
  const [todayMealsLoading, setTodayMealsLoading] = useState(true);
  const [togglingMeal, setTogglingMeal] = useState(false);

  // Notices & Duty overrides & Bookings & Meal requests/surveys (live)
  const [notices, setNotices] = useState<Notice[]>([]);
  const [noticesReady, setNoticesReady] = useState(false);
  const [dutyOverrides, setDutyOverrides] = useState<DutyOverride[]>([]);
  const [bookings, setBookings] = useState<BazarBooking[]>([]);
  const [mealRequests, setMealRequests] = useState<MealRequest[]>([]);
  const [surveys, setSurveys] = useState<MealSurvey[]>([]);
  const [chatUnread, setChatUnread] = useState<ChatUnreadSummary>({
    ready: false,
    unreadCount: 0,
    hasMoreThanLimit: false,
    firstUnreadMessageId: null,
    lastReadAtMs: 0,
  });
  const [polls, setPolls] = useState<Poll[]>([]);
  const [pollsReady, setPollsReady] = useState(false);
  const [activeHandover, setActiveHandover] = useState<HandoverRecord | null>(null);
  const [inactiveRequests, setInactiveRequests] = useState<InactiveElectionRequest[]>([]);
  const [topPollReceipts, setTopPollReceipts] = useState<VoteReceipt[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [meetingsReady, setMeetingsReady] = useState(false);
  const [weeklyMenu, setWeeklyMenu] = useState<WeeklyMenu | null>(null);
  const [menuOverrides, setMenuOverrides] = useState<MenuOverride[]>([]);
  const [menuReady, setMenuReady] = useState(false);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [shoppingItems, setShoppingItems] = useState<ShoppingListItem[]>([]);
  const [lowStockDismissed, setLowStockDismissed] = useState(false);
  const [complaints, setComplaints] = useState<ComplaintTicket[]>([]);
  const finalizedScheduledKeyRef = React.useRef<string | null>(null);

  const currentMonthRange = useMemo(
    () => getMessMonthRange(todayYMD, mess.monthStartDay),
    [todayYMD, mess.monthStartDay]
  );
  const prevMonthRange = useMemo(
    () => shiftMessMonth(currentMonthRange.startDate, mess.monthStartDay, -1),
    [currentMonthRange.startDate, mess.monthStartDay]
  );

  const isCurrentMonthClosed =
    monthsByKey.get(currentMonthRange.monthKey)?.status === 'closed';

  // Dismissible previous month close reminder (session)
  const closeReminderKey = `mm_dismiss_close_rem_${mess.id}_${prevMonthRange.monthKey}`;
  const [closeReminderDismissed, setCloseReminderDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(closeReminderKey) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      setCloseReminderDismissed(sessionStorage.getItem(closeReminderKey) === '1');
    } catch {
      setCloseReminderDismissed(false);
    }
  }, [closeReminderKey]);

  // Dismissed decided deposit request IDs (per user in localStorage)
  const dismissedReqStorageKey = `mm_dismiss_dep_req_${user?.uid ?? 'anon'}_${mess.id}`;
  const [dismissedReqIds, setDismissedReqIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(dismissedReqStorageKey);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      const raw = localStorage.getItem(dismissedReqStorageKey);
      setDismissedReqIds(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      setDismissedReqIds([]);
    }
  }, [dismissedReqStorageKey]);

  const dismissDecidedRequest = (reqId: string) => {
    setDismissedReqIds((prev) => {
      const next = Array.from(new Set([...prev, reqId])).slice(-50);
      try {
        localStorage.setItem(dismissedReqStorageKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Live Hisab snapshot (shared with Hisab tab -> identical meal rate, balance, fund balance)
  const [hisabRaw, setHisabRaw] = useState<HisabRawSnapshot | null>(() =>
    getCachedHisabSnapshot(mess.id, currentMonthRange)
  );

  useEffect(() => {
    let active = true;
    setTodayMealsLoading(true);
    fetchMealsForDate(mess.id, todayYMD, mess.mealSettings)
      .then((list) => {
        if (!active) return;
        const map = new Map<string, MealEntry>();
        for (const item of list) {
          map.set(mealEntryKey(item.date, item.memberId), item);
        }
        setTodayEntries(map);
      })
      .catch((err) => {
        console.error('Failed to load today meals for Home:', err);
      })
      .finally(() => {
        if (active) setTodayMealsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [mess.id, todayYMD, mess.mealSettings]);

  useEffect(() => {
    setHisabRaw(getCachedHisabSnapshot(mess.id, currentMonthRange));
    const unsubscribe = subscribeHisabMonthData({
      messId: mess.id,
      monthRange: currentMonthRange,
      mealSettings: mess.mealSettings,
      onData: (snap) => {
        setHisabRaw(snap);
      },
      onError: (err) => {
        console.error('Failed to load live hisab snapshot for Home:', err);
      },
    });
    return () => unsubscribe();
  }, [mess.id, mess.mealSettings, currentMonthRange]);

  // Live notices subscription
  useEffect(() => {
    setNoticesReady(false);
    const unsub = subscribeMessNotices(
      mess.id,
      (list) => {
        setNotices(list);
        setNoticesReady(true);
      },
      () => {
        setNoticesReady(true);
      }
    );
    return () => unsub();
  }, [mess.id]);

  // Live duty overrides, bazar bookings, meal requests, and meal surveys (active members only)
  useEffect(() => {
    if (isLeft) {
      setDutyOverrides([]);
      setBookings([]);
      setMealRequests([]);
      setSurveys([]);
      setComplaints([]);
      return;
    }
    const unsubDuty = subscribeDutyOverrides(
      mess.id,
      (list) => {
        setDutyOverrides(list);
      },
      () => {}
    );
    const unsubBookings = subscribeMessBookings(
      mess.id,
      (list) => setBookings(list),
      () => {}
    );
    const unsubRequests = subscribeMessMealRequests(
      mess.id,
      (list) => setMealRequests(list),
      () => {}
    );
    const unsubSurveys = subscribeMessSurveys(
      mess.id,
      (list) => setSurveys(list),
      () => {}
    );
    const unsubInv = subscribeInventoryItems(
      mess.id,
      (list) => setInventoryItems(list),
      () => {}
    );
    const unsubShop = subscribeShoppingList(
      mess.id,
      (list) => setShoppingItems(list),
      () => {}
    );
    const unsubComplaints = subscribeMessComplaints(
      mess.id,
      (list) => setComplaints(list),
      () => {}
    );
    return () => {
      unsubDuty();
      unsubBookings();
      unsubRequests();
      unsubSurveys();
      unsubInv();
      unsubShop();
      unsubComplaints();
    };
  }, [mess.id, isLeft]);

  useEffect(() => {
    setLowStockDismissed(
      isLowStockBannerDismissedToday(user?.uid, mess.id, todayYMD)
    );
  }, [user?.uid, mess.id, todayYMD]);

  useEffect(() => {
    if (isLeft || mess.deactivated || !user) {
      setChatUnread({
        ready: true,
        unreadCount: 0,
        hasMoreThanLimit: false,
        firstUnreadMessageId: null,
        lastReadAtMs: 0,
      });
      return;
    }
    setChatUnread({
      ready: false,
      unreadCount: 0,
      hasMoreThanLimit: false,
      firstUnreadMessageId: null,
      lastReadAtMs: 0,
    });
    const unsub = subscribeChatUnreadSummary({
      messId: mess.id,
      myUid: user.uid,
      isLeft,
      onData: (summary) => setChatUnread(summary),
    });
    return () => unsub();
  }, [mess.id, mess.deactivated, isLeft, user?.uid]);

  // Live polls, active handover & inactivity election requests
  useEffect(() => {
    if (isLeft || mess.deactivated || !user) {
      setPolls([]);
      setPollsReady(true);
      setActiveHandover(null);
      setInactiveRequests([]);
      return;
    }
    setPollsReady(false);
    const unsubPolls = subscribeMessPolls({
      messId: mess.id,
      onData: (list) => {
        setPolls(list);
        setPollsReady(true);
      },
      onError: () => {
        setPollsReady(true);
      },
    });
    const unsubHandover = subscribeActiveHandover({
      messId: mess.id,
      onData: (h) => setActiveHandover(h),
    });
    const unsubInactive = subscribeInactiveRequests({
      messId: mess.id,
      onData: (list) => setInactiveRequests(list),
    });
    return () => {
      unsubPolls();
      unsubHandover();
      unsubInactive();
    };
  }, [mess.id, mess.deactivated, isLeft, user?.uid]);

  // Live upcoming meetings (strictly invitees + manager) + deterministic 1d/1h auto reminders
  useEffect(() => {
    if (isLeft || mess.deactivated || !user) {
      setMeetings([]);
      setMeetingsReady(true);
      return;
    }
    setMeetingsReady(false);
    const unsub = subscribeMessMeetings(
      mess.id,
      user.uid,
      isActiveManager,
      (list) => {
        setMeetings(list);
        setMeetingsReady(true);
      },
      () => setMeetingsReady(true)
    );
    return unsub;
  }, [mess.id, mess.deactivated, isLeft, user?.uid, isActiveManager]);

  // Live weekly menu + daily overrides for Today's Menu preview card
  useEffect(() => {
    if (isLeft) {
      setWeeklyMenu(null);
      setMenuOverrides([]);
      setMenuReady(true);
      return;
    }
    let gotWeekly = false;
    let gotOverrides = false;
    const syncReady = () => {
      if (gotWeekly && gotOverrides) setMenuReady(true);
    };
    const unsubWeekly = subscribeWeeklyMenu(
      mess.id,
      (m) => {
        setWeeklyMenu(m);
        gotWeekly = true;
        syncReady();
      },
      () => {
        gotWeekly = true;
        syncReady();
      }
    );
    const unsubOverrides = subscribeMenuOverrides(
      mess.id,
      (list) => {
        setMenuOverrides(list);
        gotOverrides = true;
        syncReady();
      },
      () => {
        gotOverrides = true;
        syncReady();
      }
    );
    return () => {
      unsubWeekly();
      unsubOverrides();
    };
  }, [mess.id, isLeft]);

  useEffect(() => {
    if (isLeft || mess.deactivated || !user || !meetingsReady || meetings.length === 0) {
      return;
    }
    void ensureAutoMeetingReminders({
      mess,
      members,
      meetings,
      actorUid: user.uid,
    });
  }, [isLeft, mess, user, members, meetings, meetingsReady]);

  // Auto-finalize scheduled manager handover once effectiveFrom arrives in Dhaka
  useEffect(() => {
    if (isLeft || mess.deactivated || !user || !isOnline || !activeHandover) return;
    if (activeHandover.status !== 'scheduled') return;
    if (
      activeHandover.toUid !== user.uid &&
      activeHandover.fromUid !== user.uid &&
      !isActiveManager
    ) {
      return;
    }
    if (activeHandover.effectiveFrom && todayYMD < activeHandover.effectiveFrom) {
      return;
    }
    const key = `${mess.id}_${activeHandover.effectiveFrom ?? 'now'}`;
    if (finalizedScheduledKeyRef.current === key) return;
    finalizedScheduledKeyRef.current = key;

    const actorName =
      members.find((m) => m.uid === user.uid)?.name ||
      profile?.name ||
      user.displayName ||
      'Member';

    void finalizeScheduledHandover({
      mess,
      handover: activeHandover,
      members,
      actorUid: user.uid,
      actorName,
    }).then(async (done) => {
      if (done) {
        await Promise.all([refreshMembers(mess.id), refreshMesses(mess.id)]);
        showToast(
          bi(
            'নির্ধারিত ম্যানেজার হস্তান্তর সম্পন্ন হয়েছে ✓',
            'Scheduled manager handover completed ✓'
          )
        );
      }
    });
  }, [
    isLeft,
    mess,
    user,
    isOnline,
    activeHandover,
    isActiveManager,
    todayYMD,
    members,
    profile?.name,
    refreshMembers,
    refreshMesses,
    showToast,
    bi,
  ]);

  const financeLoading =
    !hisabRaw || !hisabRaw.ready || members.length === 0 || !planLeave.ready;

  const monthBazarEntries = useMemo<BazarEntry[]>(() => {
    if (!hisabRaw) return [];
    return hisabRaw.bazarUpToMonth.filter(
      (b) =>
        b.date >= currentMonthRange.startDate &&
        b.date <= currentMonthRange.endDate
    );
  }, [hisabRaw, currentMonthRange.startDate, currentMonthRange.endDate]);

  const monthBazarSummary = useMemo(
    () => computeBazarSummary(monthBazarEntries),
    [monthBazarEntries]
  );

  const liveHisab = useMemo(() => {
    if (!hisabRaw || !hisabRaw.ready || members.length === 0 || !planLeave.ready) {
      return null;
    }
    return computeHisab({
      members,
      monthRange: currentMonthRange,
      mealSettings: mess.mealSettings,
      mealEntriesByKey: hisabRaw.mealEntriesByKey,
      bazarUpToMonth: hisabRaw.bazarUpToMonth,
      depositsUpToMonth: hisabRaw.depositsUpToMonth,
      fixedCostsUpToMonth: hisabRaw.fixedCostsUpToMonth,
      depositRequests: hisabRaw.depositRequests,
      monthsByKey,
      planLeave,
    });
  }, [hisabRaw, members, currentMonthRange, mess.mealSettings, monthsByKey, planLeave]);

  const showPrevMonthCloseReminder = useMemo(() => {
    if (!isActiveManager || closeReminderDismissed) return false;
    if (!hisabRaw || !hisabRaw.ready) return false;
    const prevRecord = monthsByKey.get(prevMonthRange.monthKey);
    if (prevRecord?.status === 'closed') return false;

    const hasPrevBazar = hisabRaw.bazarUpToMonth.some(
      (b) =>
        b.status !== 'void' &&
        b.date >= prevMonthRange.startDate &&
        b.date <= prevMonthRange.endDate
    );
    if (hasPrevBazar) return true;

    const hasPrevDeposit = hisabRaw.depositsUpToMonth.some(
      (d) =>
        d.status === 'confirmed' &&
        d.date >= prevMonthRange.startDate &&
        d.date <= prevMonthRange.endDate
    );
    if (hasPrevDeposit) return true;

    return hisabRaw.fixedCostsUpToMonth.some(
      (f) => f.status !== 'void' && f.monthKey === prevMonthRange.monthKey
    );
  }, [
    isActiveManager,
    closeReminderDismissed,
    hisabRaw,
    monthsByKey,
    prevMonthRange.monthKey,
    prevMonthRange.startDate,
    prevMonthRange.endDate,
  ]);

  const handleDismissCloseReminder = () => {
    setCloseReminderDismissed(true);
    try {
      sessionStorage.setItem(closeReminderKey, '1');
    } catch {
      // ignore
    }
  };

  const fundSummary = liveHisab?.fundSummary ?? null;

  // Prompt 24: low-fund banner, budget forecast (আনুমানিক), cap alerts.
  const forecast = useMemo(() => {
    if (!liveHisab || financeLoading) return null;
    return computeBudgetForecast({
      monthStartDate: currentMonthRange.startDate,
      monthEndDate: currentMonthRange.endDate,
      todayYMD,
      bazarSoFar: liveHisab.totalBazar,
      mealsSoFar: liveHisab.totalMeals,
      expectedRemainingMeals: expectedRemainingMeals({
        members,
        mealSettings: mess.mealSettings,
        planLeave: planLeave.ready ? planLeave : null,
        todayYMD,
        monthEndDate: currentMonthRange.endDate,
      }),
    });
  }, [liveHisab, financeLoading, currentMonthRange, todayYMD, members, mess.mealSettings, planLeave]);

  useFinanceAlertWatcher({
    mess,
    isActiveManager,
    managerUid: user?.uid ?? null,
    managerName: profile?.name || user?.displayName || 'ম্যানেজার',
    ready: Boolean(liveHisab) && !financeLoading && !isLeft,
    fundBalance: fundSummary ? fundSummary.balance : null,
    monthBazar: liveHisab ? liveHisab.totalBazar : null,
    monthKey: currentMonthRange.monthKey,
  });

  const renderFinanceAlerts = !isLeft ? (
    <>
      <LowFundBanner
        mess={mess}
        fundBalance={financeLoading ? null : (fundSummary?.balance ?? null)}
        onOpen={() => navigate(`/app/deposits${messQuery}`)}
      />
      {!financeLoading && liveHisab && (
        <>
          <BudgetForecastCard forecast={forecast} compact />
          <BudgetCapCard mess={mess} monthBazar={liveHisab.totalBazar} />
        </>
      )}
    </>
  ) : null;

  const monthFixedSummary = useMemo(() => {
    if (!hisabRaw) return null;
    const currentMonthFixed = hisabRaw.fixedCostsUpToMonth.filter(
      (cost) => cost.monthKey === currentMonthRange.monthKey
    );
    return computeFixedCostsMonthSummary(currentMonthFixed);
  }, [hisabRaw, currentMonthRange.monthKey]);

  const pendingDepositRequestCount = useMemo(() => {
    if (!hisabRaw) return 0;
    return hisabRaw.depositRequests.filter((req) => req.status === 'pending').length;
  }, [hisabRaw]);

  // Member's recently decided deposit requests (confirmed / rejected, not dismissed)
  const myDecidedDepositRequests = useMemo(() => {
    if (isActiveManager || !user || !hisabRaw) return [];
    const dismissedSet = new Set(dismissedReqIds);
    return hisabRaw.depositRequests
      .filter(
        (req) =>
          req.memberId === user.uid &&
          (req.status === 'confirmed' || req.status === 'rejected') &&
          !dismissedSet.has(req.id)
      )
      .sort((a, b) => {
        const ta = a.decidedAt?.toMillis?.() ?? a.createdAt?.toMillis?.() ?? 0;
        const tb = b.decidedAt?.toMillis?.() ?? b.createdAt?.toMillis?.() ?? 0;
        return tb - ta;
      })
      .slice(0, 2);
  }, [isActiveManager, user, hisabRaw, dismissedReqIds]);

  const pendingMealRequestCount = useMemo(
    () => mealRequests.filter((r) => r.status === 'pending').length,
    [mealRequests]
  );

  const unansweredActiveSurvey = useMemo(() => {
    if (isLeft || !user) return null;
    const tomorrowYMD = addDaysYMD(todayYMD, 1);
    return (
      surveys.find(
        (s) =>
          (s.date === tomorrowYMD || s.date === todayYMD) &&
          !s.replies[user.uid]
      ) ?? null
    );
  }, [surveys, isLeft, user, todayYMD]);

  const eligibleVoters = useMemo(() => getEligibleVoters(members), [members]);

  const currentManagerMember = useMemo(
    () => members.find((m) => m.status === 'active' && m.role === 'manager' && m.uid) ?? null,
    [members]
  );

  const nowMsForPolls = Date.now();
  const topOpenPoll = useMemo(() => {
    if (isLeft || mess.deactivated || !pollsReady) return null;
    const open = polls
      .filter((p) => getPollEffectiveStatus(p, nowMsForPolls) === 'open')
      .sort((a, b) => {
        const da = a.deadlineAtMs || Number.MAX_SAFE_INTEGER;
        const db = b.deadlineAtMs || Number.MAX_SAFE_INTEGER;
        if (da !== db) return da - db;
        return b.createdAtMs - a.createdAtMs;
      });
    return open[0] ?? null;
  }, [isLeft, mess.deactivated, pollsReady, polls, nowMsForPolls]);

  const nextUpcomingMeeting = useMemo(() => {
    if (isLeft || mess.deactivated || !meetingsReady || !user) return null;
    return (
      meetings
        .filter(
          (m) =>
            canViewMeeting(m, user.uid, isActiveManager) &&
            getMeetingEffectiveStatus(m, nowMsForPolls) === 'scheduled'
        )
        .sort((a, b) => a.startsAtMs - b.startsAtMs)[0] ?? null
    );
  }, [isLeft, mess.deactivated, meetingsReady, user, meetings, isActiveManager, nowMsForPolls]);

  useEffect(() => {
    if (!topOpenPoll || isLeft || mess.deactivated) {
      setTopPollReceipts([]);
      return;
    }
    const unsub = subscribePollVoteReceipts({
      messId: mess.id,
      pollId: topOpenPoll.id,
      onData: (list) => setTopPollReceipts(list),
    });
    return () => unsub();
  }, [mess.id, topOpenPoll?.id, isLeft, mess.deactivated]);

  const myPendingElectionWin = useMemo(() => {
    if (!user || isLeft || mess.deactivated || !pollsReady || !currentManagerMember?.uid) {
      return null;
    }
    const latestWin = polls
      .filter(
        (p) =>
          p.type === 'election' &&
          p.status === 'closed' &&
          !p.isTie &&
          p.quorumMet === true &&
          p.winnerUid === user.uid &&
          p.winnerUid !== currentManagerMember.uid
      )
      .sort((a, b) => b.closedAtMs - a.closedAtMs)[0];
    if (!latestWin) return null;
    if (
      activeHandover &&
      activeHandover.pollId === latestWin.id &&
      (activeHandover.status === 'completed' ||
        activeHandover.status === 'scheduled' ||
        activeHandover.status === 'declined' ||
        activeHandover.status === 'cancelled')
    ) {
      return null;
    }
    return latestWin;
  }, [user, isLeft, mess.deactivated, pollsReady, currentManagerMember?.uid, polls, activeHandover]);

  const managerInactive30d = useMemo(
    () =>
      !isLeft && !mess.deactivated && !isActiveManager
        ? isManagerInactive30Days(mess).inactive
        : false,
    [isLeft, mess.deactivated, isActiveManager, mess]
  );

  // Build unified Action-Needed Strip items (absent with no empty box when length === 0)
  const actionItems = useMemo<ActionStripItem[]>(() => {
    const items: ActionStripItem[] = [];
    if (
      !isLeft &&
      !mess.deactivated &&
      user &&
      (myPendingElectionWin ||
        (activeHandover?.status === 'pending' && activeHandover.toUid === user.uid))
    ) {
      items.push({
        id: 'pending-manager-handover',
        label: bi(
          'ম্যানেজার দায়িত্ব গ্রহণের অনুরোধ — দেখুন',
          'Manager role handover waiting — tap to respond'
        ),
        to: `/app/polls?mess=${encodeURIComponent(mess.id)}&tab=election`,
      });
    }
    if (
      managerInactive30d &&
      user &&
      !inactiveRequests.some(
        (r) =>
          r.uid === user.uid &&
          (!currentManagerMember?.uid || r.managerUid === currentManagerMember.uid)
      )
    ) {
      items.push({
        id: 'manager-inactive-30d',
        label: bi(
          'ম্যানেজার ৩০+ দিন নিষ্ক্রিয় — নতুন নির্বাচন অনুরোধ করুন',
          'Manager inactive 30+ days — request election'
        ),
        to: `/app/polls?mess=${encodeURIComponent(mess.id)}&tab=election`,
      });
    }
    if (unansweredActiveSurvey) {
      items.push({
        id: `survey-${unansweredActiveSurvey.id}`,
        label: bi(
          `আজ কার কত মিল (${formatDisplayDate(unansweredActiveSurvey.date, 'bn')}) — উত্তর দিন`,
          `Daily meal survey (${formatDisplayDate(unansweredActiveSurvey.date, 'en')}) — tap to reply`
        ),
        to: `/app/meal?mess=${encodeURIComponent(mess.id)}&view=survey`,
      });
    }
    if (isActiveManager) {
      if (pendingMealRequestCount > 0) {
        items.push({
          id: 'pending-meal-requests',
          label: bi(
            `${pendingMealRequestCount}টি মিল অনুরোধ অনুমোদনের অপেক্ষায়`,
            `${pendingMealRequestCount} meal requests pending`
          ),
          to: `/app/meal?mess=${encodeURIComponent(mess.id)}&view=requests`,
        });
      }
      if (monthBazarSummary.pendingCount > 0) {
        items.push({
          id: 'pending-bazar',
          label: bi(
            `${monthBazarSummary.pendingCount}টি বাজার অনুমোদনের অপেক্ষায়`,
            `${monthBazarSummary.pendingCount} bazar pending approval`
          ),
          to: `/app/bazar${messQuery}`,
        });
      }
      if (pendingDepositRequestCount > 0) {
        items.push({
          id: 'pending-deposits',
          label: bi(
            `${pendingDepositRequestCount}টি জমার অনুরোধ অপেক্ষায়`,
            `${pendingDepositRequestCount} deposit requests pending`
          ),
          to: `/app/deposits${messQuery}`,
        });
      }
      if ((monthFixedSummary?.draftCount ?? 0) > 0) {
        items.push({
          id: 'draft-fixed',
          label: bi(
            `${monthFixedSummary?.draftCount}টি ফিক্সড খরচ নিশ্চিত করা বাকি`,
            `${monthFixedSummary?.draftCount} draft fixed costs to confirm`
          ),
          to: `/app/fixed-costs${messQuery}`,
        });
      }
      if (showPrevMonthCloseReminder) {
        items.push({
          id: 'prev-month-open',
          label: bi(
            `গত মাসের (${prevMonthRange.label}) হিসাব বন্ধ করা হয়নি`,
            `Last month (${prevMonthRange.label}) not closed yet`
          ),
          to: `/app/hisab?mess=${encodeURIComponent(mess.id)}&month=${encodeURIComponent(
            prevMonthRange.monthKey
          )}&close=1`,
          dismissible: true,
          onDismiss: handleDismissCloseReminder,
        });
      }
    } else if (!isLeft) {
      for (const req of myDecidedDepositRequests) {
        items.push({
          id: `req-${req.id}`,
          label:
            req.status === 'confirmed'
              ? bi(
                  `আপনার ${formatTaka(req.amount)} জমার অনুরোধ নিশ্চিত হয়েছে ✓`,
                  `Your ${formatTaka(req.amount)} deposit request was confirmed ✓`
                )
              : bi(
                  `আপনার ${formatTaka(req.amount)} জমার অনুরোধ বাতিল হয়েছে`,
                  `Your ${formatTaka(req.amount)} deposit request was rejected`
                ),
          to: `/app/deposits${messQuery}`,
          dismissible: true,
          onDismiss: () => dismissDecidedRequest(req.id),
        });
      }
    }
    return items;
  }, [
    isLeft,
    mess.deactivated,
    user,
    myPendingElectionWin,
    activeHandover,
    managerInactive30d,
    inactiveRequests,
    currentManagerMember?.uid,
    unansweredActiveSurvey,
    pendingMealRequestCount,
    isActiveManager,
    monthBazarSummary.pendingCount,
    pendingDepositRequestCount,
    monthFixedSummary?.draftCount,
    showPrevMonthCloseReminder,
    prevMonthRange.label,
    prevMonthRange.monthKey,
    mess.id,
    messQuery,
    myDecidedDepositRequests,
    lang,
  ]);

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  const visibleMembers = activeMembers.slice(0, 7);
  const overflowCount = Math.max(0, activeMembers.length - 7);
  const displayCount =
    membersLoading && members.length === 0 ? mess.memberCount : activeMembers.length;

  const unassignedCount = useMemo(() => {
    if (rooms.length === 0) return 0;
    const validRoomIds = new Set(rooms.map((r) => r.id));
    return activeMembers.filter((m) => !m.roomId || !validRoomIds.has(m.roomId)).length;
  }, [rooms, activeMembers]);

  const effectiveTodayEntries = useMemo(() => {
    const queuedForDay = outboxItems.filter(
      (q) => q.kind === 'meal_upsert' && q.messId === mess.id && q.date === todayYMD
    );
    if (queuedForDay.length === 0) return todayEntries;
    const merged = new Map(todayEntries);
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
    return merged;
  }, [todayEntries, outboxItems, mess.id, todayYMD]);

  const todaySummary = useMemo(
    () =>
      computeDaySummary(members, todayYMD, effectiveTodayEntries, mess.mealSettings, planLeave),
    [members, todayYMD, effectiveTodayEntries, mess.mealSettings, planLeave]
  );

  const enabledMeals = useMemo(
    () => getEnabledMeals(mess.mealSettings),
    [mess.mealSettings]
  );

  const myMember = useMemo(
    () => (user ? members.find((m) => m.uid === user.uid) ?? null : null),
    [members, user]
  );
  const myTodayMeal = myMember
    ? todaySummary.byMemberId.get(myMember.id) ?? null
    : null;
  const myHisabRow =
    myMember && liveHisab ? liveHisab.byMemberId.get(myMember.id) ?? null : null;

  // Determine "my next meal" for quick toggle on আজকের মিল card
  const nextMealTarget = useMemo<{
    meal: MealType;
    locked: boolean;
    lockReason: string | null;
  } | null>(() => {
    if (isLeft || !myMember || !myTodayMeal || myTodayMeal.eligibility !== 'eligible') {
      return null;
    }

    if (isCurrentMonthClosed) {
      const last = enabledMeals[enabledMeals.length - 1] ?? 'dinner';
      return { meal: last, locked: true, lockReason: bi('মাস বন্ধ', 'Month closed') };
    }

    if (isActiveManager) {
      // Manager bypasses cutoff; pick next upcoming meal by Dhaka time
      if (enabledMeals.includes('breakfast') && nowHHMM < '09:00') {
        return { meal: 'breakfast', locked: false, lockReason: null };
      }
      if (nowHHMM < '15:00') {
        return { meal: 'lunch', locked: false, lockReason: null };
      }
      return { meal: 'dinner', locked: false, lockReason: null };
    }

    // Regular member: find first unlocked enabled meal today
    for (const meal of enabledMeals) {
      const locked = isMealLockedForMember(meal, todayYMD, mess.mealSettings, {
        todayYMD,
        nowHHMM,
      });
      if (!locked) {
        return { meal, locked: false, lockReason: null };
      }
    }

    // All today's meals passed cutoff -> show last meal locked
    const last = enabledMeals[enabledMeals.length - 1] ?? 'dinner';
    return { meal: last, locked: true, lockReason: bi('সময় শেষ', 'Cutoff passed') };
  }, [
    isLeft,
    myMember,
    myTodayMeal,
    isCurrentMonthClosed,
    isActiveManager,
    enabledMeals,
    todayYMD,
    mess.mealSettings,
    nowHHMM,
    lang,
  ]);

  const handleQuickToggleNextMeal = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!nextMealTarget || !myMember || !myTodayMeal || !user || togglingMeal) return;

    if (nextMealTarget.locked) {
      navigate(`/app/meal${messQuery}`);
      return;
    }

    const targetMeal = nextMealTarget.meal;
    const nextValue = !myTodayMeal[targetMeal];
    const nextBreakfast =
      targetMeal === 'breakfast' ? nextValue : myTodayMeal.breakfast;
    const nextLunch = targetMeal === 'lunch' ? nextValue : myTodayMeal.lunch;
    const nextDinner = targetMeal === 'dinner' ? nextValue : myTodayMeal.dinner;
    const key = mealEntryKey(todayYMD, myMember.id);

    if (!isOnline) {
      const weightsUsed = { ...mess.mealSettings.weights };
      const optimisticEntry: MealEntry = {
        id: key,
        date: todayYMD,
        memberId: myMember.id,
        breakfast: mess.mealSettings.breakfastEnabled ? nextBreakfast : false,
        lunch: nextLunch,
        dinner: nextDinner,
        guests: myTodayMeal.guests,
        weightsUsed,
        totalWeight: computeEntryTotalWeight({
          breakfast: mess.mealSettings.breakfastEnabled ? nextBreakfast : false,
          lunch: nextLunch,
          dinner: nextDinner,
          guests: myTodayMeal.guests,
          weightsUsed,
        }),
        updatedBy: user.uid,
      };
      setTodayEntries((prev) => {
        const next = new Map(prev);
        next.set(key, optimisticEntry);
        return next;
      });
      enqueueOfflineWrite({
        id: `${mess.id}_${key}`,
        kind: 'meal_upsert',
        messId: mess.id,
        monthStartDay: mess.monthStartDay,
        date: todayYMD,
        memberId: myMember.id,
        memberName: myMember.name,
        breakfast: optimisticEntry.breakfast,
        lunch: optimisticEntry.lunch,
        dinner: optimisticEntry.dinner,
        guests: optimisticEntry.guests,
        mealSettings: mess.mealSettings,
        actorUid: user.uid,
        createdAtMs: Date.now(),
      });
      showToast(t('offline.savedLocally'));
      return;
    }

    setTogglingMeal(true);
    try {
      const saved = await saveMealEntry({
        messId: mess.id,
        date: todayYMD,
        memberId: myMember.id,
        breakfast: nextBreakfast,
        lunch: nextLunch,
        dinner: nextDinner,
        guests: myTodayMeal.guests,
        settings: mess.mealSettings,
        actorUid: user.uid,
      });
      setTodayEntries((prev) => {
        const next = new Map(prev);
        next.set(mealEntryKey(saved.date, saved.memberId), saved);
        return next;
      });
      showToast(
        bi(
          `আজকের ${mealLabel(targetMeal)} ${nextValue ? 'চালু' : 'বন্ধ'} হয়েছে ✓`,
          `Today's ${mealLabel(targetMeal)} turned ${nextValue ? 'on' : 'off'} ✓`
        )
      );
    } catch (err) {
      console.error('Quick meal toggle failed:', err);
      showToast(
        bi('মিল পরিবর্তন করা যায়নি। আবার চেষ্টা করুন।', 'Could not update meal. Please try again.'),
        'error'
      );
    } finally {
      setTogglingMeal(false);
    }
  };

  // Today's duty (prefer today's active bazar booking if one exists; otherwise shared dutyForDate)
  const todayBookedBazar = useMemo(() => {
    if (isLeft) return null;
    const active = bookings.filter(
      (b) => b.date === todayYMD && b.status !== 'cancelled'
    );
    if (active.length === 0) return null;
    const memberLookup = new Map<string, MessMember>();
    for (const m of members) {
      memberLookup.set(m.id, m);
      if (m.previousMemberId) memberLookup.set(m.previousMemberId, m);
    }
    const resolved = resolveBookingItem({
      booking: active[0],
      bazarEntries: monthBazarEntries,
      memberLookup,
      todayYMD,
    });
    return {
      configured: true,
      allSkipped: false,
      beforeStart: false,
      memberId: resolved.booking.memberId,
      member: resolved.member,
      done: resolved.effectiveStatus === 'done',
      extraCount: Math.max(0, active.length - 1),
    };
  }, [isLeft, bookings, todayYMD, members, monthBazarEntries]);

  const todayBazarDuty = useMemo(
    () =>
      isLeft
        ? null
        : todayBookedBazar ??
          dutyForDate({
            type: 'bazar',
            dateYMD: todayYMD,
            dutySettings: mess.dutySettings,
            members,
            overrides: dutyOverrides,
            todayYMD,
          }),
    [isLeft, todayBookedBazar, todayYMD, mess.dutySettings, members, dutyOverrides]
  );

  const todayCleaningDuty = useMemo(
    () =>
      isLeft || !mess.dutySettings.cleaning.enabled
        ? null
        : dutyForDate({
            type: 'cleaning',
            dateYMD: todayYMD,
            dutySettings: mess.dutySettings,
            members,
            overrides: dutyOverrides,
            todayYMD,
          }),
    [isLeft, todayYMD, mess.dutySettings, members, dutyOverrides]
  );

  const hasAnyDutyConfigured = Boolean(
    todayBazarDuty?.configured || todayCleaningDuty?.configured
  );
  const showDutyCard =
    !isLeft && (hasAnyDutyConfigured || isActiveManager);

  const lowStockItems = useMemo(
    () => (isLeft ? [] : inventoryItems.filter((item) => isLowStock(item))),
    [isLeft, inventoryItems]
  );
  const uncheckedShopping = useMemo(
    () => (isLeft ? [] : shoppingItems.filter((item) => !item.done)),
    [isLeft, shoppingItems]
  );
  const urgentComplaints = useMemo(
    () =>
      isLeft || mess.deactivated ? [] : getUrgentOpenComplaints(complaints),
    [isLeft, mess.deactivated, complaints]
  );

  // Latest active notice preview (pinned first, then newest)
  const latestNotice = useMemo(
    () => getLatestHomeNotice(notices, todayYMD),
    [notices, todayYMD]
  );
  const showNoticeSection =
    Boolean(latestNotice) || (noticesReady && isActiveManager);

  const leaveDateLabel = mess.myLeaveDate ? formatDisplayDate(mess.myLeaveDate) : '';

  // Quick links grid items
  const quickLinks = useMemo(
    () => [
      {
        label: t('more.report'),
        icon: FileText,
        to: `/app/report${messQuery}`,
        bg: 'bg-[#FFF7ED] text-[#F97316]',
      },
      {
        label: t('more.members'),
        icon: Users,
        to: `/app/members${messQuery}`,
        bg: 'bg-[#EAF4EE] text-[#0B5D3B]',
      },
      {
        label: t('more.rooms'),
        icon: BedDouble,
        to: `/app/rooms${messQuery}`,
        bg: 'bg-[#FFF7ED] text-[#F97316]',
      },
      {
        label: t('more.fixedCosts'),
        icon: ReceiptText,
        to: `/app/fixed-costs${messQuery}`,
        bg: 'bg-[#EAF4EE] text-[#0B5D3B]',
      },
      {
        label: t('more.history'),
        icon: History,
        to: `/app/history${messQuery}`,
        bg: 'bg-[#F1F5F2] text-[#14201A]',
      },
      {
        label: bi('সিট খুঁজুন', 'Find Seat'),
        icon: Search,
        to: '/find-seat',
        bg: 'bg-[#FFF7ED] text-[#F97316]',
      },
      {
        label: bi('জরুরি সাহায্য', 'Emergency'),
        icon: Siren,
        to: `/app/emergency${messQuery}`,
        bg: 'bg-[#FEF2F2] text-[#DC2626]',
      },
      {
        label: t('more.settings'),
        icon: Settings,
        to: isActiveManager ? `/app/meal-settings${messQuery}` : `/app/more${messQuery}`,
        bg: 'bg-[#EAF4EE] text-[#0B5D3B]',
      },
    ],
    [messQuery, isActiveManager, lang]
  );

  // --- Shared Dashboard Section Renderers (zero duplicated logic between mobile 1-9 and desktop 2-column masonry) ---

  const renderLeftBanner = isLeft ? (
    <section
      role="status"
      className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/30 px-4 py-3.5 flex items-center gap-3 text-[#92400E]"
    >
      <AlertCircle className="w-5 h-5 text-[#D97706] shrink-0" />
      <p className="text-sm font-semibold leading-snug">
        {leaveDateLabel
          ? bi(
              `আপনি এই মেস ছেড়ে গেছেন (${leaveDateLabel})।`,
              `You left this mess (${leaveDateLabel}).`
            )
          : bi('আপনি এই মেস ছেড়ে গেছেন।', 'You left this mess.')}
      </p>
    </section>
  ) : null;

  // 1. Mess Header Block (Green Gradient — compact on desktop)
  const renderMessHeader = (
    <section className="rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white p-4 sm:p-5 lg:py-4 lg:px-5 shadow-soft">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl lg:text-xl font-bold tracking-tight break-words">
            {mess.name}
          </h1>

          {mess.area && (
            <p className="mt-0.5 text-xs sm:text-sm text-white/85 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 shrink-0 text-white/80" />
              <span className="truncate">{mess.area}</span>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
          {!isLeft && mess.myRole !== 'manager' && mess.myIsHelper && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F97316]/25 border border-[#FDBA74]/60 text-white px-2.5 py-0.5 text-[11px] font-semibold">
              <Award className="w-3 h-3 shrink-0" />
              <span>{t('role.helper')}</span>
            </span>
          )}
          <span
            className={`inline-flex items-center rounded-full px-3 py-0.5 text-xs font-semibold ${
              isLeft
                ? 'bg-white/15 border border-white/40 text-white'
                : mess.myRole === 'manager'
                  ? 'bg-[#F97316] text-white'
                  : 'border border-white/65 text-white bg-white/10'
            }`}
          >
            {isLeft
              ? t('common.left')
              : mess.myRole === 'manager'
                ? t('common.manager')
                : t('common.member')}
          </span>
        </div>
      </div>

      {/* Member count + avatars row -> /app/members */}
      <button
        type="button"
        onClick={() => navigate(`/app/members${messQuery}`)}
        className="mt-3 pt-3 border-t border-white/15 w-full flex flex-wrap items-center justify-between gap-3 text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 rounded-xl"
      >
        <div className="inline-flex items-center gap-2 text-sm font-semibold text-white/95">
          <Users className="w-4 h-4" />
          <span className="tabular-nums">{t('more.memberCount', { count: displayCount })}</span>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex items-center -space-x-2">
            {membersLoading && members.length === 0 ? (
              <div className="w-8 h-8 rounded-full bg-white/20 animate-pulse" />
            ) : (
              <>
                {visibleMembers.map((member) => (
                  <MemberAvatarCircle
                    key={member.id}
                    name={member.name}
                    photoURL={member.photoURL}
                    sizeClass="w-8 h-8"
                  />
                ))}
                {overflowCount > 0 && (
                  <span className="w-8 h-8 rounded-full bg-[#063D27] text-white border-2 border-white text-xs font-bold tabular-nums flex items-center justify-center shrink-0">
                    +{overflowCount}
                  </span>
                )}
              </>
            )}
          </div>
          <ChevronRight className="w-4 h-4 text-white/75 group-hover:translate-x-0.5 transition-transform shrink-0" />
        </div>
      </button>

      {rooms.length > 0 && unassignedCount > 0 && (
        <button
          type="button"
          onClick={() => navigate(`/app/rooms${messQuery}`)}
          className="mt-2.5 pt-2.5 border-t border-white/10 w-full flex items-center justify-between gap-2 text-xs font-medium text-white/85 hover:text-white transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5 tabular-nums">
            <BedDouble className="w-3.5 h-3.5 shrink-0 text-[#FDBA74]" />
            <span>
              {bi(
                `${unassignedCount} জনের রুম ঠিক করা হয়নি`,
                `${unassignedCount} members unassigned to a room`
              )}
            </span>
          </span>
          <ChevronRight className="w-3.5 h-3.5 shrink-0 text-white/70" />
        </button>
      )}
    </section>
  );

  // 2. Action-Needed Strip (amber — ONLY rendered if items exist)
  const renderActionStrip =
    actionItems.length > 0 ? (
      <section
        role="region"
        aria-label={bi('করণীয়', 'Action needed')}
        className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/35 shadow-soft overflow-hidden divide-y divide-[#D97706]/15"
      >
        {actionItems.map((item) => (
          <div
            key={item.id}
            className="flex items-center justify-between gap-2 px-4 py-3"
          >
            <button
              type="button"
              onClick={() => navigate(item.to)}
              className="flex-1 min-w-0 flex items-center gap-2.5 text-left group cursor-pointer"
            >
              <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0" />
              <span className="text-xs sm:text-sm font-bold text-[#92400E] group-hover:underline break-words">
                {item.label}
              </span>
              <ChevronRight className="w-4 h-4 text-[#B45309] shrink-0 ml-auto" />
            </button>
            {item.dismissible && item.onDismiss && (
              <button
                type="button"
                onClick={item.onDismiss}
                aria-label={t('common.close')}
                className="w-8 h-8 rounded-lg text-[#B45309] hover:bg-[#D97706]/15 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        ))}
      </section>
    ) : null;

  const handleDismissLowStock = () => {
    dismissLowStockBannerToday(user?.uid, mess.id, todayYMD);
    setLowStockDismissed(true);
  };

  const renderLowStockChip =
    !isLeft && lowStockItems.length > 0 && !lowStockDismissed ? (
      <div className="rounded-2xl bg-[#FFF7ED] border border-[#F97316]/30 px-4 py-2.5 flex items-center justify-between gap-2 shadow-soft">
        <button
          type="button"
          onClick={() =>
            navigate(`/app/inventory${messQuery}`, {
              state: { backTo: `/app${messQuery}` },
            })
          }
          className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer group"
        >
          <Package className="w-4 h-4 text-[#F97316] shrink-0" />
          <span className="text-xs sm:text-sm font-bold text-[#9A3412] group-hover:underline truncate">
            {bi(
              `মজুদ কম: ${lowStockItems.length}টি (${lowStockItems
                .slice(0, 2)
                .map((i) => i.name)
                .join(', ')})`,
              `Low stock: ${lowStockItems.length} (${lowStockItems
                .slice(0, 2)
                .map((i) => i.name)
                .join(', ')})`
            )}
          </span>
        </button>
        <button
          type="button"
          onClick={handleDismissLowStock}
          aria-label={bi('আজকের জন্য বন্ধ করুন', 'Dismiss for today')}
          className="w-8 h-8 rounded-lg hover:bg-[#F97316]/15 text-[#9A3412] flex items-center justify-center shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    ) : null;

  const renderUrgentComplaintsChip =
    !isLeft && !mess.deactivated && urgentComplaints.length > 0 ? (
      <button
        type="button"
        onClick={() =>
          navigate('/app/complaints?filter=urgent')
        }
        className="w-full rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/30 hover:border-[#DC2626]/60 px-4 py-3 flex items-center justify-between gap-2.5 text-left shadow-soft transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[#FEE2E2] text-[#DC2626] flex items-center justify-center shrink-0">
            <Wrench className="w-4 h-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-xs sm:text-sm font-extrabold text-[#991B1B] truncate">
              {bi(
                `জরুরি অভিযোগ ${urgentComplaints.length}টি`,
                `${urgentComplaints.length} urgent complaint${urgentComplaints.length > 1 ? 's' : ''}`
              )}
            </span>
            <span className="block text-[11px] sm:text-xs font-medium text-[#B91C1C] truncate">
              {urgentComplaints[0].title}
            </span>
          </span>
        </span>
        <ChevronRight className="w-4 h-4 text-[#DC2626] shrink-0" />
      </button>
    ) : null;

  // 3. আজকের মিল Card (with direct quick toggle for my next meal)
  const renderTodayMealCard = (
    <section className="rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/40 shadow-soft p-5 transition-colors">
      <div
        role="button"
        tabIndex={0}
        onClick={() => navigate(`/app/meal${messQuery}`)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            navigate(`/app/meal${messQuery}`);
          }
        }}
        className="cursor-pointer focus-visible:outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
              <UtensilsCrossed className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-[#14201A]">
                {t('home.todayMeal')}
              </h2>
              <div className="text-xs font-medium text-[#5B6B62] tabular-nums">
                {formatDisplayDate(todayYMD)}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-2xl sm:text-3xl font-extrabold text-[#0B5D3B] tabular-nums">
              {todayMealsLoading
                ? '—'
                : formatMealNumber(todaySummary.totalMeals)}
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62]" />
          </div>
        </div>

        {/* সকাল / দুপুর / রাত counts */}
        <div className="mt-3.5 pt-3 border-t border-[#E3E9E4] flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm font-semibold text-[#5B6B62] tabular-nums">
          {enabledMeals.map((meal, idx) => {
            const slot = todaySummary.counts[meal];
            return (
              <React.Fragment key={meal}>
                {idx > 0 && <span className="text-[#CBD5CF]">·</span>}
                <span className="inline-flex items-center gap-1">
                  <span>
                    {todayMealsLoading
                      ? `${mealLabel(meal)} —`
                      : bi(`${mealLabel(meal)} ${slot.total} জন`, `${mealLabel(meal)} ${slot.total}`)}
                  </span>
                  {!todayMealsLoading && slot.guests > 0 && (
                    <span className="text-[#C2410C] font-bold">
                      (+{slot.guests})
                    </span>
                  )}
                </span>
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* My meal pills + Quick toggle for my next meal */}
      {myTodayMeal && myTodayMeal.eligibility === 'eligible' && (
        <div className="mt-3.5 pt-3 border-t border-[#E3E9E4]/80 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {enabledMeals.map((meal) => {
              const isOn = myTodayMeal[meal];
              return (
                <span
                  key={meal}
                  className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                    isOn
                      ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                      : 'bg-[#F1F5F2] text-[#5B6B62]'
                  }`}
                >
                  {mealLabel(meal)} {isOn ? bi('চালু', 'On') : bi('বন্ধ', 'Off')}
                </span>
              );
            })}
          </div>

          {nextMealTarget && (
            <button
              type="button"
              disabled={togglingMeal}
              onClick={(e) => void handleQuickToggleNextMeal(e)}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 ${
                nextMealTarget.locked
                  ? 'bg-[#F7F8F5] border border-[#E3E9E4] text-[#5B6B62]'
                  : myTodayMeal[nextMealTarget.meal]
                    ? 'bg-[#0B5D3B] hover:bg-[#063D27] text-white'
                    : 'bg-white border-2 border-[#0B5D3B] text-[#0B5D3B] hover:bg-[#EAF4EE]'
              }`}
            >
              {togglingMeal ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : nextMealTarget.locked ? (
                <Lock className="w-3.5 h-3.5" />
              ) : null}
              <span>
                {nextMealTarget.locked
                  ? `${mealLabel(nextMealTarget.meal)} (${nextMealTarget.lockReason})`
                  : myTodayMeal[nextMealTarget.meal]
                    ? bi(
                        `${mealLabel(nextMealTarget.meal)} বন্ধ করুন`,
                        `Turn off ${mealLabel(nextMealTarget.meal)}`
                      )
                    : bi(
                        `${mealLabel(nextMealTarget.meal)} চালু করুন`,
                        `Turn on ${mealLabel(nextMealTarget.meal)}`
                      )}
              </span>
            </button>
          )}
        </div>
      )}
    </section>
  );

  // 3b. আজকের মেনু Card (links to /app/menu)
  const todayOverride = useMemo(
    () => menuOverrides.find((o) => o.date === todayYMD) ?? null,
    [menuOverrides, todayYMD]
  );
  const todayMenu = useMemo(
    () => resolveDayMenu(todayYMD, weeklyMenu, todayOverride),
    [todayYMD, weeklyMenu, todayOverride]
  );
  const todayMenuSlots: MealSlot[] = mess.mealSettings.breakfastEnabled
    ? ['breakfast', 'lunch', 'dinner']
    : ['lunch', 'dinner'];
  const hasTodayMenuDishes = todayMenuSlots.some(
    (s) => todayMenu[s].trim().length > 0
  );
  const canManageMenu = isActiveManager || (mess.myStatus === 'active' && mess.myIsHelper);
  const hasAnyTodaySpecial = todayMenuSlots.some((s) => todayMenu.specialFlags[s]);

  const renderTodayMenuCard =
    !isLeft && menuReady && (hasTodayMenuDishes || canManageMenu) ? (
      <button
        type="button"
        onClick={() =>
          navigate(`/app/menu${messQuery}`, {
            state: { backTo: `/app${messQuery}` },
          })
        }
        className="w-full rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/45 shadow-soft p-5 text-left transition-colors cursor-pointer block"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
              <UtensilsCrossed className="w-4 h-4" />
            </span>
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <h2 className="text-base font-bold text-[#14201A]">
                {bi('আজকের মেনু', 'Today’s menu')}
              </h2>
              {hasAnyTodaySpecial && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#F97316] text-white px-2 py-0.5 text-[10px] font-bold">
                  <Sparkles className="w-3 h-3" />
                  {bi('বিশেষ খাবার', 'Special')}
                </span>
              )}
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
        </div>

        {hasTodayMenuDishes ? (
          <div className="mt-3 pt-3 border-t border-[#E3E9E4] space-y-1.5">
            {todayMenuSlots.map((slot) => {
              const dish = todayMenu[slot].trim();
              if (!dish) return null;
              const slotLabel =
                lang === 'en'
                  ? MEAL_SLOT_LABELS[slot].en
                  : MEAL_SLOT_LABELS[slot].bn;
              return (
                <div
                  key={slot}
                  className="flex items-baseline justify-between gap-2 text-xs sm:text-sm"
                >
                  <span className="font-bold text-[#0B5D3B] shrink-0">
                    {slotLabel}:
                  </span>
                  <span className="font-medium text-[#14201A] truncate flex-1 text-right">
                    {dish}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mt-3 pt-3 border-t border-[#E3E9E4] flex items-center justify-between gap-2 text-xs sm:text-sm text-[#5B6B62]">
            <span>
              {bi(
                'সাপ্তাহিক মেনু এখনো সেট করা হয়নি',
                'Weekly menu not set yet'
              )}
            </span>
            <span className="font-bold text-[#0B5D3B] shrink-0">
              {bi('সেট করুন', 'Set up')}
            </span>
          </div>
        )}
      </button>
    ) : null;

  // 4. আমার হিসাব Card (personal, distinct white card with green border)
  const mealRateHeadline = useMemo(() => {
    if (financeLoading && !liveHisab) return '—';
    if (!liveHisab || liveHisab.isEmptyMonth || liveHisab.hasNoBazar) {
      return bi(
        'এখনো বাজার হয়নি, মিল রেট হিসাব হয়নি',
        'No bazar yet — meal rate not calculated'
      );
    }
    if (liveHisab.hasNoMeals) {
      return bi('এখনো মিল হিসাব হয়নি', 'No meals logged yet');
    }
    return bi(
      `চলতি মিল রেট ${formatMealRate(liveHisab.mealRate)}`,
      `Current meal rate ${formatMealRate(liveHisab.mealRate)}`
    );
  }, [financeLoading, liveHisab, lang]);

  const renderMyHisabCard = (
    <button
      type="button"
      onClick={() => navigate(`/app/my${messQuery}`)}
      className="w-full rounded-2xl bg-white border-2 border-[#0B5D3B]/45 hover:border-[#0B5D3B] shadow-soft p-5 text-left transition-colors cursor-pointer block"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-10 h-10 rounded-xl bg-[#063D27] text-white flex items-center justify-center shrink-0">
            <Calculator className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#14201A]">
              {bi('আমার হিসাব', 'My Hisab')}
            </h2>
            <div className="text-xs font-medium text-[#5B6B62] tabular-nums truncate">
              {currentMonthRange.label}
            </div>
          </div>
        </div>
        <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0 mt-1" />
      </div>

      {/* Big my balance পাবে / দিবে */}
      <div className="mt-4">
        {financeLoading && !myHisabRow ? (
          <div className="h-8 w-40 rounded-lg bg-[#EAF4EE] animate-pulse" />
        ) : myHisabRow ? (
          <div
            className={`text-2xl sm:text-3xl font-extrabold tabular-nums tracking-tight ${
              myHisabRow.status === 'pabe'
                ? 'text-[#0B5D3B]'
                : myHisabRow.status === 'dibe'
                  ? 'text-[#DC2626]'
                  : 'text-[#14201A]'
            }`}
          >
            {formatBalanceLabel(myHisabRow.balance, 'হিসাব মিলেছে', lang)}
          </div>
        ) : (
          <div className="text-base font-bold text-[#5B6B62]">
            {bi('চলতি হিসাব দেখুন', 'View current Hisab')}
          </div>
        )}
        <p className="mt-1 text-xs sm:text-sm font-semibold text-[#5B6B62] tabular-nums">
          {mealRateHeadline}
        </p>
      </div>

      {/* My meals + my deposits row */}
      {myHisabRow && (
        <div className="mt-3.5 pt-3 border-t border-[#E3E9E4] grid grid-cols-2 gap-3 text-xs sm:text-sm tabular-nums">
          <div>
            <span className="block text-[#5B6B62] font-medium">
              {bi('আমার মিল', 'My meals')}
            </span>
            <span className="font-bold text-[#14201A]">
              {bi(
                `${formatMealNumber(myHisabRow.totalMeals)} টি`,
                `${formatMealNumber(myHisabRow.totalMeals)} meals`
              )}
            </span>
          </div>
          <div>
            <span className="block text-[#5B6B62] font-medium">
              {bi('আমার জমা', 'My deposits')}
            </span>
            <span className="font-bold text-[#0B5D3B]">
              {formatTaka(myHisabRow.deposits)}
            </span>
          </div>
        </div>
      )}
    </button>
  );

  // 5. ফান্ড ও বাজার Row (two half-cards side by side)
  const renderFundAndBazarRow = (
    <div className="grid grid-cols-2 gap-3">
      <button
        type="button"
        onClick={() => navigate(`/app/deposits${messQuery}`)}
        className={`rounded-2xl bg-white shadow-soft p-4 text-left transition-colors cursor-pointer flex flex-col justify-between gap-2.5 min-h-[120px] ${
          fundSummary?.isNegative
            ? 'border-2 border-[#DC2626]/45 hover:border-[#DC2626]'
            : 'border border-[#E3E9E4] hover:border-[#0B5D3B]/45'
        }`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <span
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              fundSummary?.isNegative
                ? 'bg-[#FEF2F2] text-[#DC2626]'
                : 'bg-[#EAF4EE] text-[#0B5D3B]'
            }`}
          >
            <Wallet className="w-4 h-4" />
          </span>
          <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
        </div>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#5B6B62]">
            {bi('মেস ফান্ডে আছে', 'In Mess Fund')}
          </div>
          <div
            className={`mt-0.5 text-lg sm:text-xl font-extrabold tabular-nums truncate ${
              fundSummary?.isNegative ? 'text-[#DC2626]' : 'text-[#0B5D3B]'
            }`}
          >
            {financeLoading && !fundSummary
              ? '—'
              : formatSignedTaka(fundSummary?.balance ?? 0)}
          </div>
          <div className="mt-1 text-[11px] font-medium text-[#5B6B62] tabular-nums truncate">
            {financeLoading && !fundSummary
              ? '—'
              : bi(
                  `জমা: ${formatTaka(fundSummary?.monthDeposits ?? 0)}`,
                  `Deposit: ${formatTaka(fundSummary?.monthDeposits ?? 0)}`
                )}
          </div>
        </div>
      </button>

      <button
        type="button"
        onClick={() => navigate(`/app/bazar${messQuery}`)}
        className="rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/45 shadow-soft p-4 text-left transition-colors cursor-pointer flex flex-col justify-between gap-2.5 min-h-[120px]"
      >
        <div className="flex items-center justify-between gap-1.5">
          <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
            <ShoppingBasket className="w-4 h-4" />
          </span>
          <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
        </div>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#5B6B62]">
            {bi('এই মাসের বাজার', 'This month bazar')}
          </div>
          <div className="mt-0.5 text-lg sm:text-xl font-extrabold text-[#14201A] tabular-nums truncate">
            {financeLoading && monthBazarEntries.length === 0
              ? '—'
              : formatTaka(monthBazarSummary.totalAmount)}
          </div>
          <div className="mt-1 text-[11px] font-medium text-[#5B6B62] tabular-nums truncate">
            {financeLoading && monthBazarEntries.length === 0
              ? '—'
              : bi(
                  `ফান্ড ${formatTaka(monthBazarSummary.fundAmount)} · নিজ ${formatTaka(monthBazarSummary.ownAmount)}`,
                  `Fund ${formatTaka(monthBazarSummary.fundAmount)} · Own ${formatTaka(monthBazarSummary.ownAmount)}`
                )}
          </div>
        </div>
      </button>
    </div>
  );

  // 6. আজকের ডিউটি Card (hidden for left members; hidden for members when unset)
  const isMyTodayBazarDuty = Boolean(
    todayBazarDuty &&
      todayBazarDuty.configured &&
      ((myMember &&
        (todayBazarDuty.memberId === myMember.id ||
          (myMember.previousMemberId &&
            todayBazarDuty.memberId === myMember.previousMemberId))) ||
        (user && todayBazarDuty.memberId === user.uid))
  );

  const renderDutyCard = showDutyCard ? (
    <div
      role="button"
      tabIndex={0}
      onClick={() => navigate(`/app/duty${messQuery}`)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          navigate(`/app/duty${messQuery}`);
        }
      }}
      className="w-full rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/45 shadow-soft p-5 text-left transition-colors cursor-pointer block"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
            <ClipboardList className="w-5 h-5" />
          </span>
          <h2 className="text-base font-bold text-[#14201A]">{t('home.todayDuty')}</h2>
        </div>
        <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
      </div>

      {!hasAnyDutyConfigured ? (
        <div className="mt-3 pt-3 border-t border-[#E3E9E4] flex items-center justify-between gap-2 text-xs sm:text-sm text-[#5B6B62]">
          <span>
            {bi(
              'বাজার ও পরিষ্কার ডিউটির রোস্টার এখনো সেট করা হয়নি',
              'No bazar or cleaning duty roster set yet'
            )}
          </span>
          <span className="font-bold text-[#0B5D3B] shrink-0">{bi('সেট করুন', 'Set up')}</span>
        </div>
      ) : (
        <div className="mt-3.5 pt-3 border-t border-[#E3E9E4] space-y-3">
          {[
            {
              key: 'bazar',
              label: t('home.bazarDuty'),
              icon: ShoppingBasket,
              res: todayBazarDuty,
            },
            {
              key: 'cleaning',
              label: t('home.cleaningDuty'),
              icon: Sparkles,
              res: todayCleaningDuty,
            },
          ]
            .filter((row) => row.res && row.res.configured)
            .map(({ key, label, icon: RowIcon, res }) => {
              if (!res) return null;
              const isMine = Boolean(
                (myMember &&
                  (res.memberId === myMember.id ||
                    (myMember.previousMemberId &&
                      res.memberId === myMember.previousMemberId))) ||
                  (user && res.memberId === user.uid)
              );
              return (
                <div
                  key={key}
                  className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2 ${
                    isMine
                      ? 'bg-[#EAF4EE] border border-[#0B5D3B]/25'
                      : 'bg-[#F7F8F5]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <RowIcon className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                    <span className="text-xs font-bold text-[#5B6B62] shrink-0">
                      {label}:
                    </span>
                    {res.allSkipped ? (
                      <span className="text-xs sm:text-sm font-semibold text-[#92400E] truncate">
                        {bi('আজ ডিউটির কেউ নেই', 'No one scheduled today')}
                      </span>
                    ) : res.beforeStart ? (
                      <span className="text-xs font-medium text-[#5B6B62] truncate">
                        {bi('শুরু হয়নি', 'Not started')}
                      </span>
                    ) : res.member ? (
                      <div className="flex items-center gap-2 min-w-0">
                        <MemberAvatarCircle
                          name={res.member.name}
                          photoURL={res.member.photoURL}
                          sizeClass="w-7 h-7"
                          borderClass="border border-[#E3E9E4]"
                        />
                        <span className="text-sm font-bold text-[#14201A] truncate">
                          {res.member.name}
                        </span>
                      </div>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isMine && (
                      <span className="rounded-full bg-[#0B5D3B] text-white px-2 py-0.5 text-[10px] font-bold">
                        {bi('আমার ডিউটি', 'My duty')}
                      </span>
                    )}
                    {res.done && (
                      <CheckCircle2 className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                    )}
                  </div>
                </div>
              );
            })}

          {isMyTodayBazarDuty && uncheckedShopping.length > 0 && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="rounded-xl bg-[#EAF4EE]/60 border border-[#0B5D3B]/20 px-3 py-2.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0B5D3B]">
                  {bi('আজকের বাজার তালিকা', "Today's shopping list")}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    navigate(`/app/shopping-list${messQuery}`);
                  }}
                  className="text-xs font-extrabold text-[#0B5D3B] hover:underline cursor-pointer"
                >
                  {bi('সব দেখুন →', 'Open list →')}
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {uncheckedShopping.slice(0, 4).map((sItem) => (
                  <span
                    key={sItem.id}
                    className="rounded-full bg-white border border-[#E3E9E4] px-2.5 py-0.5 text-xs font-semibold text-[#14201A]"
                  >
                    {sItem.text}
                    {sItem.quantityNote ? ` (${sItem.quantityNote})` : ''}
                  </span>
                ))}
                {uncheckedShopping.length > 4 && (
                  <span className="text-xs font-bold text-[#0B5D3B] self-center tabular-nums">
                    +{uncheckedShopping.length - 4}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  ) : null;

  // 7. নোটিশ Preview Card (latest pinned/active notice; manager sees small "নোটিশ দিন" if none; member sees nothing)
  const renderNoticePreview = showNoticeSection ? (
    latestNotice ? (
      <button
        type="button"
        onClick={() => navigate(`/app/notices${messQuery}`)}
        className={`w-full rounded-2xl shadow-soft p-5 text-left transition-colors cursor-pointer block ${
          latestNotice.source === 'platform'
            ? 'bg-[#FFFBF5] border-2 border-[#F97316]/55 hover:border-[#F97316]'
            : latestNotice.pinned
              ? 'bg-white border-2 border-[#0B5D3B]/45 hover:border-[#0B5D3B]'
              : 'bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/45'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <span className="w-8 h-8 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
              <Megaphone className="w-4 h-4" />
            </span>
            <span className="text-xs font-bold text-[#5B6B62] uppercase tracking-wide">
              {t('more.notices')}
            </span>
            {latestNotice.source === 'platform' ? (
              <span className="inline-flex items-center rounded-full bg-[#FFF7ED] border border-[#F97316]/35 text-[#C2410C] px-2 py-0.5 text-[10px] font-bold">
                {latestNotice.senderName && latestNotice.senderName !== 'Mess Manager টিম' ? latestNotice.senderName : bi('মেস ফ্যামিলি টিম', 'MessFamily Team')}
              </span>
            ) : (
              latestNotice.pinned && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2 py-0.5 text-[10px] font-bold">
                  <Pin className="w-2.5 h-2.5" />
                  {bi('পিন', 'Pin')}
                </span>
              )
            )}
          </div>
          <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
        </div>

        <h3 className="mt-2.5 text-sm sm:text-base font-bold text-[#14201A] line-clamp-1">
          {latestNotice.title}
        </h3>
        <p className="mt-1 text-xs sm:text-sm text-[#5B6B62] line-clamp-2 leading-relaxed">
          {latestNotice.body}
        </p>
      </button>
    ) : (
      <button
        type="button"
        onClick={() => navigate(`/app/notices${messQuery}`)}
        className="w-full min-h-[52px] rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/45 shadow-soft px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
            <Megaphone className="w-4 h-4" />
          </span>
          <span className="text-sm font-bold text-[#14201A]">
            {bi('নোটিশ দিন', 'Post a notice')}
          </span>
        </span>
        <Plus className="w-4 h-4 text-[#0B5D3B] shrink-0" />
      </button>
    )
  ) : null;

  // 7b. মেস চ্যাট Shortcut Card (active non-deactivated mess members only; skeleton until ready)
  const renderMessChatCard =
    !isLeft && !mess.deactivated ? (
      <button
        type="button"
        onClick={() =>
          navigate(`/app/chat${messQuery}`, {
            state: { backTo: `/app${messQuery}` },
          })
        }
        className="w-full rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/45 shadow-soft p-4 sm:p-5 text-left transition-colors cursor-pointer flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
            <MessageCircle className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#14201A] leading-tight">
              {t('more.chat')}
            </h2>
            <p className="mt-0.5 text-xs font-medium text-[#5B6B62] truncate">
              {mess.chatEnabled === false
                ? bi('চ্যাট বন্ধ আছে', 'Chat disabled')
                : mess.chatManagerOnly
                  ? bi('ঘোষণা মোড (শুধু ম্যানেজার)', 'Announcement mode')
                  : bi('মেসের সদস্যদের সাথে কথা বলুন', 'Talk with messmates')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!chatUnread.ready ? (
            <span className="w-12 h-6 rounded-full bg-[#EAF4EE] animate-pulse" />
          ) : chatUnread.unreadCount > 0 ? (
            <span className="rounded-full bg-[#F97316] text-white px-2.5 py-0.5 text-xs font-bold tabular-nums">
              {bi(
                `${chatUnread.hasMoreThanLimit ? '50+' : chatUnread.unreadCount}টি নতুন`,
                `${chatUnread.hasMoreThanLimit ? '50+' : chatUnread.unreadCount} new`
              )}
            </span>
          ) : null}
          <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
        </div>
      </button>
    ) : null;

  // 7c. সক্রিয় ভোট / ম্যানেজার নির্বাচন Shortcut Card
  const hasVotedTopPoll = Boolean(
    user && topPollReceipts.some((r) => r.uid === user.uid)
  );
  const pollCardLoading =
    !pollsReady || !membersReady || (membersLoading && members.length === 0);
  const renderActivePollCard =
    !isLeft &&
    !mess.deactivated &&
    (pollCardLoading || topOpenPoll || activeHandover?.status === 'scheduled') ? (
      pollCardLoading ? (
        <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 sm:p-5 animate-pulse space-y-2.5">
          <div className="h-4 w-28 rounded bg-[#EAF4EE]" />
          <div className="h-5 w-3/4 rounded bg-[#EAF4EE]" />
        </div>
      ) : topOpenPoll ? (
        <button
          type="button"
          onClick={() =>
            navigate(`/app/polls?poll=${encodeURIComponent(topOpenPoll.id)}`)
          }
          className="w-full rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/45 shadow-soft p-4 sm:p-5 text-left transition-colors cursor-pointer block"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <span className="w-8 h-8 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                <Vote className="w-4 h-4" />
              </span>
              <span className="text-xs font-bold text-[#5B6B62] uppercase tracking-wide">
                {topOpenPoll.type === 'election'
                  ? bi('ম্যানেজার নির্বাচন', 'Manager election')
                  : t('more.polls')}
              </span>
              {topOpenPoll.deadlineAtMs > 0 && (
                <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2 py-0.5 text-[10px] font-bold tabular-nums">
                  {formatCountdownDhaka(topOpenPoll.deadlineAtMs, Date.now(), lang)}
                </span>
              )}
            </div>
            <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
          </div>

          <h3 className="mt-2.5 text-sm sm:text-base font-bold text-[#14201A] line-clamp-2">
            {topOpenPoll.question}
          </h3>

          <div className="mt-2.5 flex items-center justify-between gap-2 text-xs font-semibold tabular-nums">
            <span className="text-[#5B6B62]">
              {bi(
                `ভোট দিয়েছেন ${topOpenPoll.totalVotes}/${eligibleVoters.length} জন`,
                `${topOpenPoll.totalVotes}/${eligibleVoters.length} voted`
              )}
            </span>
            {hasVotedTopPoll ? (
              <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-0.5 font-bold">
                {bi('ভোট দিয়েছেন ✓', 'Voted ✓')}
              </span>
            ) : (
              <span className="rounded-full bg-[#F97316] text-white px-2.5 py-0.5 font-bold">
                {bi('ভোট দিন', 'Vote now')}
              </span>
            )}
          </div>
        </button>
      ) : activeHandover?.status === 'scheduled' ? (
        <button
          type="button"
          onClick={() => navigate('/app/polls?tab=election')}
          className="w-full rounded-2xl bg-white border border-[#0B5D3B]/35 hover:border-[#0B5D3B] shadow-soft p-4 sm:p-5 text-left transition-colors cursor-pointer flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
              <Award className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#0B5D3B]">
                {bi('নির্ধারিত ম্যানেজার হস্তান্তর', 'Scheduled manager handover')}
              </div>
              <div className="text-sm font-bold text-[#14201A] truncate">
                {activeHandover.toName}
                {activeHandover.effectiveFrom
                  ? ` · ${formatDisplayDate(activeHandover.effectiveFrom, lang)}`
                  : ''}
              </div>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
        </button>
      ) : null
    ) : null;

  // 7d. আসন্ন মিটিং Shortcut Card (strictly invitees + manager; skeleton until ready)
  const nextMeetingInWindow = nextUpcomingMeeting
    ? isMeetingInJoinWindow(nextUpcomingMeeting, nowMsForPolls)
    : false;
  const renderUpcomingMeetingCard =
    !isLeft && !mess.deactivated && (!meetingsReady || nextUpcomingMeeting) ? (
      !meetingsReady ? (
        <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 sm:p-5 animate-pulse space-y-2.5">
          <div className="h-4 w-28 rounded bg-[#EAF4EE]" />
          <div className="h-5 w-3/4 rounded bg-[#EAF4EE]" />
        </div>
      ) : nextUpcomingMeeting ? (
        <div className="rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/45 shadow-soft p-4 sm:p-5 space-y-3">
          <button
            type="button"
            onClick={() =>
              navigate(
                `/app/meetings?mess=${encodeURIComponent(mess.id)}&meeting=${encodeURIComponent(
                  nextUpcomingMeeting.id
                )}`
              )
            }
            className="w-full text-left cursor-pointer block"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                <span className="w-8 h-8 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                  {nextUpcomingMeeting.type === 'online' ? (
                    <Video className="w-4 h-4" />
                  ) : (
                    <MapPin className="w-4 h-4" />
                  )}
                </span>
                <span className="text-xs font-bold text-[#5B6B62] uppercase tracking-wide">
                  {t('more.meetings')}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                    nextMeetingInWindow
                      ? 'bg-[#FFF7ED] text-[#C2410C]'
                      : 'bg-[#EAF4EE] text-[#0B5D3B]'
                  }`}
                >
                  <Clock className="w-2.5 h-2.5 inline mr-0.5" />
                  {formatMeetingCountdown(
                    nextUpcomingMeeting.startsAtMs,
                    nextUpcomingMeeting.endsAtMs,
                    nowMsForPolls,
                    lang
                  )}
                </span>
              </div>
              <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
            </div>

            <h3 className="mt-2.5 text-sm sm:text-base font-bold text-[#14201A] line-clamp-1">
              {nextUpcomingMeeting.title}
            </h3>

            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-[#5B6B62]">
              <span>{formatMeetingDateTime(nextUpcomingMeeting, lang)}</span>
              <span>
                ·{' '}
                {nextUpcomingMeeting.type === 'online'
                  ? getProviderLabel(nextUpcomingMeeting.provider, lang)
                  : nextUpcomingMeeting.place}
              </span>
            </div>
          </button>

          {nextMeetingInWindow &&
            nextUpcomingMeeting.type === 'online' &&
            nextUpcomingMeeting.meetingLink &&
            user && (
              <a
                href={nextUpcomingMeeting.meetingLink}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  void recordMeetingJoinClick({
                    messId: mess.id,
                    meeting: nextUpcomingMeeting,
                    uid: user.uid,
                  })
                }
                className="w-full min-h-[46px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs sm:text-sm font-bold px-4 py-2.5 flex items-center justify-center gap-2 transition-colors"
              >
                <Video className="w-4 h-4" />
                <span>{bi('মিটিংয়ে যোগ দিন', 'Join meeting')}</span>
                <ExternalLink className="w-3.5 h-3.5 opacity-85" />
              </a>
            )}
        </div>
      ) : null
    ) : null;

  // 8. Manager Invite Card (collapsible when mess has 3+ active members)
  const renderInviteCard = isActiveManager ? (
    <InviteCard
      mess={mess}
      compact={isDesktop}
      collapsible={activeMembers.length >= 3}
      collapseStorageKey={`mm_invite_collapsed_${user?.uid ?? 'anon'}_${mess.id}`}
    />
  ) : null;

  // 8b. মেস ফিড (Feed Core Card: To-Let + Looking + Tips)
  const renderFeedCard = (
    <section className="rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white shadow-soft p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <span className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
            <Compass className="w-5 h-5 text-[#FDBA74]" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold leading-snug">
                {bi('মেস ফিড', 'Mess Feed')}
              </h2>
              <span className="rounded-md bg-[#F97316] px-2 py-0.5 text-[10px] font-bold text-white">
                {bi('সিট ও টিপস', 'Seats & Tips')}
              </span>
            </div>
            <p className="mt-1 text-xs text-white/85">
              {isActiveManager
                ? bi(
                    'এলাকার খালি সিট, "সিট খুঁজছি" পোস্ট ও ম্যানেজার টিপস দেখুন',
                    'Browse vacant seats, looking posts & share manager tips'
                  )
                : bi(
                    'এলাকার খালি সিট/রুম খুঁজুন অথবা ব্যক্তিগতভাবে "সিট খুঁজছি" পোস্ট দিন',
                    'Browse nearby vacant seats or privately post seat requests'
                  )}
            </p>
          </div>
        </div>
      </div>
      <div className="mt-3.5 flex items-center gap-2">
        <button
          type="button"
          onClick={() => navigate(`/app/feed${messQuery}`)}
          className="min-h-[44px] flex-1 rounded-xl bg-white text-[#063D27] hover:bg-[#EAF4EE] px-3.5 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
        >
          <span className="truncate">{bi('ফিড খুলুন', 'Open Feed')}</span>
          <ChevronRight className="w-4 h-4 shrink-0" />
        </button>
        {isActiveManager && !mess.deactivated && (
          <button
            type="button"
            onClick={() => navigate(`/app/to-let${messQuery}`)}
            className="min-h-[44px] rounded-xl bg-white/15 border border-white/25 hover:bg-white/20 text-white px-3.5 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{bi('সিট পোস্ট', 'Post Seat')}</span>
          </button>
        )}
      </div>
    </section>
  );

  // 9. Quick Links Grid (small icon tiles)
  const renderQuickLinks = (
    <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4">
      <h2 className="text-xs font-bold text-[#5B6B62] mb-3 px-0.5">
        {bi('দ্রুত লিংক', 'Quick links')}
      </h2>
      <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
        {quickLinks.map(({ label, icon: TileIcon, to, bg }) => (
          <button
            key={label}
            type="button"
            onClick={() => navigate(to)}
            className="min-h-[72px] h-full rounded-xl bg-[#F7F8F5] hover:bg-[#EAF4EE]/70 border border-transparent hover:border-[#0B5D3B]/20 px-1 py-2 flex flex-col items-center justify-center gap-1.5 text-center transition-colors cursor-pointer"
          >
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${bg}`}
            >
              <TileIcon className="w-4 h-4" />
            </span>
            <span className="text-[11px] sm:text-xs font-bold text-[#14201A] leading-tight line-clamp-2 max-w-full">
              {label}
            </span>
          </button>
        ))}
      </div>
    </section>
  );

  return (
    <>
      {/* Mobile Layout: exact 1 -> 9 priority order, zero horizontal scroll */}
      <div className="lg:hidden space-y-4">
        {renderLeftBanner}
        {renderMessHeader}
        {renderActionStrip}
        {renderUrgentComplaintsChip}
        {renderLowStockChip}
        {renderTodayMealCard}
        {renderTodayMenuCard}
        {renderMyHisabCard}
        {!isDesktop && (
          <CrossPromoCard
            placement="home"
            viewerRole={isActiveManager ? 'manager' : 'member'}
          />
        )}
        {renderFundAndBazarRow}
        {renderFinanceAlerts}
        {renderDutyCard}
        {renderNoticePreview}
        {renderMessChatCard}
        {renderActivePollCard}
        {renderUpcomingMeetingCard}
        {renderInviteCard}
        {renderFeedCard}
        {!isDesktop && !isLeft && hisabRaw?.ready && (
          <BestMemberCard
            messId={mess.id}
            monthKey={currentMonthRange.monthKey}
            monthStart={currentMonthRange.startDate}
            monthEnd={currentMonthRange.endDate}
            isMonthClosed={isCurrentMonthClosed}
            isManager={isActiveManager}
            members={members}
            deposits={hisabRaw.depositsUpToMonth}
            bazarEntries={hisabRaw.bazarUpToMonth}
            bookings={bookings}
            fines={planLeave.fines}
            leaves={planLeave.leaves}
          />
        )}
        {!isDesktop && <PrayerTimesCard messId={mess.id} messArea={mess.area} compact />}
        {renderQuickLinks}
      </div>

      {/* Desktop Layout: Hero Fund Card + 4-Col Stat Row + 2/3-1/3 Grid */}
      <div className="hidden lg:block space-y-5">
        {renderLeftBanner}

        {/* Hero Fund & Mess Overview Card */}
        <section className="rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white px-6 py-5 shadow-soft flex flex-wrap xl:flex-nowrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-bold tracking-tight truncate">{mess.name}</h1>
              {mess.area && (
                <span className="inline-flex items-center gap-1 text-sm text-white/80">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{mess.area}</span>
                </span>
              )}
              <span className="text-xs font-semibold text-white/80">
                ·{' '}
                {isLeft
                  ? t('common.left')
                  : mess.myRole === 'manager'
                    ? t('common.manager')
                    : t('common.member')}
              </span>
            </div>

            <div className="flex items-center gap-4 pt-1">
              <div>
                <div className="text-xs font-medium text-white/75">
                  {bi('মেস ফান্ডে আছে', 'In Mess Fund')}
                </div>
                <div className="text-3xl font-extrabold tracking-tight tabular-nums leading-tight">
                  {financeLoading && !fundSummary
                    ? '—'
                    : formatSignedTaka(fundSummary?.balance ?? 0)}
                </div>
              </div>

              <div className="h-10 w-px bg-white/20 shrink-0" />

              <button
                type="button"
                onClick={() => navigate(`/app/members${messQuery}`)}
                className="flex items-center gap-3 hover:bg-white/10 rounded-xl px-2.5 py-1.5 transition-colors cursor-pointer"
              >
                <div className="flex items-center -space-x-2">
                  {visibleMembers.map((member) => (
                    <MemberAvatarCircle
                      key={member.id}
                      name={member.name}
                      photoURL={member.photoURL}
                      sizeClass="w-8 h-8"
                    />
                  ))}
                  {overflowCount > 0 && (
                    <span className="w-8 h-8 rounded-full bg-[#063D27] text-white border-2 border-white text-xs font-bold tabular-nums flex items-center justify-center shrink-0">
                      +{overflowCount}
                    </span>
                  )}
                </div>
                <div className="text-left">
                  <div className="text-xs font-bold text-white tabular-nums">
                    {t('more.memberCount', { count: displayCount })}
                  </div>
                  <div className="text-[11px] text-white/75">
                    {bi('সদস্য তালিকা দেখুন', 'View members')}
                  </div>
                </div>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate(`/app/bazar${messQuery}`)}
              className="min-h-[42px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>{bi('বাজার যোগ', 'Add bazar')}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate(`/app/hisab${messQuery}`)}
              className="min-h-[42px] px-4 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Calculator className="w-4 h-4 shrink-0" />
              <span>{bi('হিসাব', 'Hisab')}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate(`/app/deposits${messQuery}`)}
              className="min-h-[42px] px-4 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Wallet className="w-4 h-4 shrink-0" />
              <span>{bi('জমা', 'Deposit')}</span>
            </button>
          </div>
        </section>

        {/* 4-Column Stat Row */}
        <div className="grid grid-cols-4 gap-4 items-stretch">
          <button
            type="button"
            onClick={() => navigate(`/app/meal${messQuery}`)}
            className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] hover:border-[#0B5D3B]/45 p-4 text-left transition-colors cursor-pointer flex flex-col justify-between gap-2 shadow-soft"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                {t('home.todayMeal')}
              </span>
              <UtensilsCrossed className="w-4 h-4 text-[#0B5D3B] dark:text-[#2FA36B] shrink-0" />
            </div>
            <div>
              <div className="text-2xl font-extrabold text-[#14201A] dark:text-[#EDF3EF] tabular-nums">
                {todayMealsLoading ? '—' : formatMealNumber(todaySummary.totalMeals)}
              </div>
              <div className="mt-1 text-xs text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums truncate">
                {enabledMeals
                  .map((m) =>
                    todayMealsLoading
                      ? `${mealLabel(m)} —`
                      : `${mealLabel(m)} ${todaySummary.counts[m].total}`
                  )
                  .join(' · ')}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate(`/app/bazar${messQuery}`)}
            className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] hover:border-[#0B5D3B]/45 p-4 text-left transition-colors cursor-pointer flex flex-col justify-between gap-2 shadow-soft"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                {bi('এই মাসের বাজার', 'This month bazar')}
              </span>
              <ShoppingBasket className="w-4 h-4 text-[#F97316] shrink-0" />
            </div>
            <div>
              <div className="text-2xl font-extrabold text-[#14201A] dark:text-[#EDF3EF] tabular-nums">
                {financeLoading && monthBazarEntries.length === 0
                  ? '—'
                  : formatTaka(monthBazarSummary.totalAmount)}
              </div>
              <div className="mt-1 text-xs text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums truncate">
                {bi(
                  `ফান্ড ${formatTaka(monthBazarSummary.fundAmount)} · নিজ ${formatTaka(monthBazarSummary.ownAmount)}`,
                  `Fund ${formatTaka(monthBazarSummary.fundAmount)} · Own ${formatTaka(monthBazarSummary.ownAmount)}`
                )}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate(`/app/hisab${messQuery}`)}
            className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] hover:border-[#0B5D3B]/45 p-4 text-left transition-colors cursor-pointer flex flex-col justify-between gap-2 shadow-soft"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                {bi('মিল রেট', 'Meal rate')}
              </span>
              <Calculator className="w-4 h-4 text-[#0B5D3B] dark:text-[#2FA36B] shrink-0" />
            </div>
            <div>
              <div className="text-2xl font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                {financeLoading && !liveHisab
                  ? '—'
                  : liveHisab?.mealRate !== null && liveHisab?.mealRate !== undefined
                    ? formatMealRate(liveHisab.mealRate)
                    : '—'}
              </div>
              <div className="mt-1 text-xs text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums truncate">
                {currentMonthRange.label}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate(`/app/my${messQuery}`)}
            className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] hover:border-[#0B5D3B]/45 p-4 text-left transition-colors cursor-pointer flex flex-col justify-between gap-2 shadow-soft"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                {bi('আমার হিসাব', 'My Hisab')}
              </span>
              <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
            </div>
            <div>
              <div
                className={`text-2xl font-extrabold tabular-nums truncate ${
                  myHisabRow?.status === 'pabe'
                    ? 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                    : myHisabRow?.status === 'dibe'
                      ? 'text-[#DC2626]'
                      : 'text-[#14201A] dark:text-[#EDF3EF]'
                }`}
              >
                {financeLoading && !myHisabRow
                  ? '—'
                  : myHisabRow
                    ? formatBalanceLabel(myHisabRow.balance, 'হিসাব মিলেছে', lang)
                    : bi('হিসাব দেখুন', 'View Hisab')}
              </div>
              <div className="mt-1 text-xs text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums truncate">
                {myHisabRow
                  ? bi(
                      `মিল ${formatMealNumber(myHisabRow.totalMeals)} · জমা ${formatTaka(myHisabRow.deposits)}`,
                      `Meals ${formatMealNumber(myHisabRow.totalMeals)} · Paid ${formatTaka(myHisabRow.deposits)}`
                    )
                  : mealRateHeadline}
              </div>
            </div>
          </button>
        </div>

        {/* 2/3 - 1/3 Content Grid */}
        <div className="grid grid-cols-12 gap-5 items-start">
          {/* Left 2/3: Meals, Menu, Promo, Community, Best Member, Prayer, Quick Links */}
          <div className="col-span-8 space-y-5 min-w-0">
            {renderTodayMealCard}
            {renderTodayMenuCard}
            {isDesktop && (
              <CrossPromoCard
                placement="home"
                viewerRole={isActiveManager ? 'manager' : 'member'}
              />
            )}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
              {renderMessChatCard}
              {renderActivePollCard}
              {renderUpcomingMeetingCard}
            </div>
            {isDesktop && !isLeft && hisabRaw?.ready && (
              <BestMemberCard
                messId={mess.id}
                monthKey={currentMonthRange.monthKey}
                monthStart={currentMonthRange.startDate}
                monthEnd={currentMonthRange.endDate}
                isMonthClosed={isCurrentMonthClosed}
                isManager={isActiveManager}
                members={members}
                deposits={hisabRaw.depositsUpToMonth}
                bazarEntries={hisabRaw.bazarUpToMonth}
                bookings={bookings}
                fines={planLeave.fines}
                leaves={planLeave.leaves}
              />
            )}
            {isDesktop && <PrayerTimesCard messId={mess.id} messArea={mess.area} compact />}
            {renderQuickLinks}
          </div>

          {/* Right 1/3: Actions, Alerts, Duty, Notice, Invite, Feed */}
          <div className="col-span-4 space-y-5 min-w-0">
            {renderActionStrip}
            {renderUrgentComplaintsChip}
            {renderLowStockChip}
            {renderFinanceAlerts}
            {renderDutyCard}
            {renderNoticePreview}
            {renderInviteCard}
            {renderFeedCard}
          </div>
        </div>
      </div>
    </>
  );
};
