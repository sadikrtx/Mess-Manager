import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Navigate,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  Bell,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Info,
  Loader2,
  Lock,
  Plus,
  Send,
  Settings,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { BazarEntrySheet } from '../components/BazarEntrySheet';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  BOOKING_CONSTRAINTS,
  buildBookingCalendarWeeks,
  buildRecentActualBazar,
  buildUpcoming7Days,
  doesIdentityMatchMember,
  getEffectiveSwapStatus,
  getManualReminderCooldownRemainingMs,
  planAutoRosterFill,
  resolveBookingItem,
  type BazarBooking,
  type BazarBookingSwap,
  type BookingNudgeRecord,
} from '../lib/bazarBookingEngine';
import {
  applyAutoRosterBookings,
  cancelBooking,
  createOrAssignBooking,
  getMemberReminderCooldown,
  getTomorrowNudgeStatus,
  requestBookingSwap,
  respondToBookingSwap,
  sendManualBazarReminder,
  sendUnbookedTomorrowNudge,
  subscribeMessBookings,
  subscribeMessBookingSwaps,
  updateBookingDetails,
} from '../lib/bazarBookingService';
import {
  formatTaka,
  getBazarSourceLabel,
  normalizeBazarSettings,
  sanitizeTakaTyping,
  type BazarEntry,
  type ShoppingListItem,
} from '../lib/bazarEngine';
import {
  fetchBazarForRange,
  subscribeShoppingList,
} from '../lib/bazarService';
import {
  addDaysYMD,
  formatDisplayDate,
  formatShortDayMonth,
  getBanglaWeekday,
  getMessMonthRange,
  getTodayDhakaYMD,
  isValidYMD,
  shiftMessMonth,
} from '../lib/dateUtils';
import type { DutyOverride } from '../lib/dutyEngine';
import { subscribeDutyOverrides } from '../lib/dutyService';
import { getLockedMonthToast } from '../lib/monthCloseEngine';
import { buildMemberLookupById, type MessMember } from '../lib/messService';

type BookingTab = 'calendar' | 'upcoming' | 'recent' | 'swaps';

const WEEKDAY_HEADERS = [
  { bn: 'রবি', en: 'Sun' },
  { bn: 'সোম', en: 'Mon' },
  { bn: 'মঙ্গল', en: 'Tue' },
  { bn: 'বুধ', en: 'Wed' },
  { bn: 'বৃহ', en: 'Thu' },
  { bn: 'শুক্র', en: 'Fri' },
  { bn: 'শনি', en: 'Sat' },
] as const;

const MemberAvatarTiny: React.FC<{
  member: MessMember | null;
  fallbackName: string;
  sizeClass?: string;
}> = ({ member, fallbackName, sizeClass = 'w-6 h-6' }) => {
  const [imgErr, setImgErr] = useState(false);
  const initial = (member?.name ?? fallbackName).trim().slice(0, 1).toUpperCase() || 'স';

  if (member?.photoURL && !imgErr) {
    return (
      <img
        src={member.photoURL}
        alt={member.name}
        referrerPolicy="no-referrer"
        onError={() => setImgErr(true)}
        className={`${sizeClass} rounded-full object-cover border border-[#E3E9E4] shrink-0`}
      />
    );
  }

  return (
    <span
      className={`${sizeClass} rounded-full bg-[#EAF4EE] text-[#0B5D3B] text-[11px] font-extrabold flex items-center justify-center shrink-0`}
    >
      {initial}
    </span>
  );
};

export const BazarBookingPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const {
    messes,
    selectedMess,
    members,
    monthsByKey,
    messesLoading,
    selectMess,
  } = useMess();
  const { isOnline } = useOfflineSync();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();

  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const urlMessId = searchParams.get('mess');
  const urlDateParam = searchParams.get('date');
  const urlTabParam = searchParams.get('tab');

  useEffect(() => {
    if (!urlMessId || !selectedMess || urlMessId === selectedMess.id) return;
    const target = messes.find((m) => m.id === urlMessId);
    if (target && target.myStatus === 'active' && !target.closed && !target.deactivated) {
      void selectMess(urlMessId);
    }
  }, [urlMessId, selectedMess, messes, selectMess]);

  const todayYMD = getTodayDhakaYMD();
  const tomorrowYMD = useMemo(() => addDaysYMD(todayYMD, 1), [todayYMD]);
  const maxBookableYMD = useMemo(
    () => addDaysYMD(todayYMD, BOOKING_CONSTRAINTS.MAX_FUTURE_DAYS),
    [todayYMD]
  );

  const monthStartDay = selectedMess?.monthStartDay ?? 1;
  const currentMonthRange = useMemo(
    () => getMessMonthRange(todayYMD, monthStartDay),
    [todayYMD, monthStartDay]
  );
  const nextMonthRange = useMemo(
    () => shiftMessMonth(currentMonthRange.startDate, monthStartDay, 1),
    [currentMonthRange.startDate, monthStartDay]
  );

  const [monthView, setMonthView] = useState<'current' | 'next'>(() => {
    if (urlDateParam && isValidYMD(urlDateParam) && urlDateParam > currentMonthRange.endDate) {
      return 'next';
    }
    return 'current';
  });

  const viewedMonthRange =
    monthView === 'next' ? nextMonthRange : currentMonthRange;

  const [activeTab, setActiveTab] = useState<BookingTab>(() => {
    if (
      urlTabParam === 'upcoming' ||
      urlTabParam === 'recent' ||
      urlTabParam === 'swaps'
    ) {
      return urlTabParam;
    }
    return 'calendar';
  });

  useEffect(() => {
    if (
      urlTabParam === 'calendar' ||
      urlTabParam === 'upcoming' ||
      urlTabParam === 'recent' ||
      urlTabParam === 'swaps'
    ) {
      setActiveTab(urlTabParam);
    }
  }, [urlTabParam]);

  const [bookings, setBookings] = useState<BazarBooking[]>([]);
  const [bookingsLoading, setBookingsLoading] = useState(true);
  const [swaps, setSwaps] = useState<BazarBookingSwap[]>([]);
  const [bazarEntries, setBazarEntries] = useState<BazarEntry[]>([]);
  const [shoppingItems, setShoppingItems] = useState<ShoppingListItem[]>([]);
  const [dutyOverrides, setDutyOverrides] = useState<DutyOverride[]>([]);
  const [tomorrowNudge, setTomorrowNudge] = useState<BookingNudgeRecord | null>(null);
  const [nudgingTomorrow, setNudgingTomorrow] = useState(false);

  // Day bottom sheet state
  const [selectedDateYMD, setSelectedDateYMD] = useState<string | null>(() =>
    urlDateParam && isValidYMD(urlDateParam) ? urlDateParam : null
  );
  const [bookMemberId, setBookMemberId] = useState<string>('');
  const [bookNote, setBookNote] = useState<string>('');
  const [bookEstRaw, setBookEstRaw] = useState<string>('');
  const [bookingBusy, setBookingBusy] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);

  // Inline edit note/est state inside day sheet
  const [editingBookingId, setEditingBookingId] = useState<string | null>(null);
  const [editNote, setEditNote] = useState<string>('');
  const [editEstRaw, setEditEstRaw] = useState<string>('');
  const [editBusy, setEditBusy] = useState(false);

  // Cancel confirmation state
  const [confirmCancelBookingId, setConfirmCancelBookingId] = useState<string | null>(null);
  const [cancelBusyId, setCancelBusyId] = useState<string | null>(null);

  // Manual reminder cooldown per booking/member in day sheet
  const [cooldownByMemberId, setCooldownByMemberId] = useState<Map<string, number>>(
    () => new Map()
  );
  const [remindingBookingId, setRemindingBookingId] = useState<string | null>(null);

  // Peer-to-peer swap request state inside day sheet
  const [swapTargetBookingId, setSwapTargetBookingId] = useState<string | null>(null);
  const [swapMyBookingId, setSwapMyBookingId] = useState<string>('');
  const [swapBusy, setSwapBusy] = useState(false);
  const [swapDecisionBusyId, setSwapDecisionBusyId] = useState<string | null>(null);

  // Auto-roster fill modal
  const [autoFillOpen, setAutoFillOpen] = useState(false);
  const [autoFillBusy, setAutoFillBusy] = useState(false);

  // Direct "বাজার যোগ করুন" BazarEntrySheet from booking
  const [bazarSheetConfig, setBazarSheetConfig] = useState<{
    open: boolean;
    date: string;
    memberId: string;
    note: string | null;
    bookingId: string;
  } | null>(null);

  const messId = selectedMess?.id ?? null;
  const myStatus = selectedMess?.myStatus ?? null;

  useEffect(() => {
    if (!messId) return;
    setBookingsLoading(true);
    const unsubBookings = subscribeMessBookings(
      messId,
      (list) => {
        setBookings(list);
        setBookingsLoading(false);
      },
      () => setBookingsLoading(false)
    );
    const unsubSwaps = subscribeMessBookingSwaps(messId, (list) => {
      setSwaps(list);
    });
    const unsubDuty =
      myStatus === 'left'
        ? () => {}
        : subscribeDutyOverrides(messId, (list) => setDutyOverrides(list));

    return () => {
      unsubBookings();
      unsubSwaps();
      unsubDuty();
    };
  }, [messId, myStatus]);

  const loadSecondaryData = useCallback(async () => {
    if (!messId) return;
    const rangeStart =
      currentMonthRange.startDate < addDaysYMD(todayYMD, -35)
        ? currentMonthRange.startDate
        : addDaysYMD(todayYMD, -35);
    const rangeEnd = nextMonthRange.endDate;
    try {
      const [entriesRes, nudgeRes] = await Promise.all([
        fetchBazarForRange(messId, rangeStart, rangeEnd),
        getTomorrowNudgeStatus(messId, tomorrowYMD).catch(() => null),
      ]);
      setBazarEntries(entriesRes);
      setTomorrowNudge(nudgeRes);
    } catch {
      // Non-blocking secondary load
    }
  }, [messId, currentMonthRange.startDate, nextMonthRange.endDate, todayYMD, tomorrowYMD]);

  useEffect(() => {
    void loadSecondaryData();
  }, [loadSecondaryData]);

  useEffect(() => {
    if (!messId || myStatus === 'left') {
      setShoppingItems([]);
      return;
    }
    const unsub = subscribeShoppingList(
      messId,
      (list) => setShoppingItems(list),
      () => {}
    );
    return () => unsub();
  }, [messId, myStatus]);

  // Pre-open ?date= deep link cleanly
  useEffect(() => {
    if (!urlDateParam || !isValidYMD(urlDateParam)) return;
    setSelectedDateYMD(urlDateParam);
    if (urlDateParam > currentMonthRange.endDate && urlDateParam <= nextMonthRange.endDate) {
      setMonthView('next');
    }
  }, [urlDateParam, currentMonthRange.endDate, nextMonthRange.endDate]);

  const memberById = useMemo(() => buildMemberLookupById(members), [members]);

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  const myMember = useMemo(
    () => (user ? members.find((m) => m.uid === user.uid) ?? null : null),
    [members, user]
  );

  const bazarSettings = useMemo(
    () => normalizeBazarSettings(selectedMess?.bazarSettings),
    [selectedMess?.bazarSettings]
  );

  const isActiveMember = selectedMess?.myStatus === 'active';
  const isActiveManager = Boolean(
    selectedMess && selectedMess.myRole === 'manager' && isActiveMember
  );

  const calendarWeeks = useMemo(
    () =>
      buildBookingCalendarWeeks({
        monthRange: viewedMonthRange,
        bookings,
        bazarEntries,
        members,
        todayYMD,
      }),
    [viewedMonthRange, bookings, bazarEntries, members, todayYMD]
  );

  const upcomingDays = useMemo(
    () =>
      buildUpcoming7Days({
        todayYMD,
        bookings,
        bazarEntries,
        members,
      }),
    [todayYMD, bookings, bazarEntries, members]
  );

  const recentEntries = useMemo(
    () => buildRecentActualBazar(bazarEntries, 15),
    [bazarEntries]
  );

  const tomorrowActiveBookings = useMemo(
    () =>
      bookings.filter(
        (b) => b.date === tomorrowYMD && b.status !== 'cancelled'
      ),
    [bookings, tomorrowYMD]
  );

  // My active future bookings eligible for peer-to-peer swap
  const mySwappableBookings = useMemo(() => {
    if (!user || !myMember) return [];
    return bookings
      .filter(
        (b) =>
          b.status === 'booked' &&
          b.date >= todayYMD &&
          doesIdentityMatchMember(b.memberId, myMember)
      )
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [bookings, user, myMember, todayYMD]);

  // Swap center lists
  const pendingSwapsCount = useMemo(() => {
    if (!user) return 0;
    return swaps.filter((s) => {
      const eff = getEffectiveSwapStatus(s, todayYMD);
      return (
        eff === 'pending' &&
        (s.toMemberId === user.uid || s.fromMemberId === user.uid)
      );
    }).length;
  }, [swaps, todayYMD, user]);

  // Auto-fill plan for viewed month
  const autoFillPlan = useMemo(() => {
    if (!selectedMess) return null;
    return planAutoRosterFill({
      startDate: viewedMonthRange.startDate,
      endDate: viewedMonthRange.endDate,
      todayYMD,
      dutySettings: selectedMess.dutySettings,
      members,
      overrides: dutyOverrides,
      existingBookings: bookings,
    });
  }, [selectedMess, viewedMonthRange.startDate, viewedMonthRange.endDate, todayYMD, members, dutyOverrides, bookings]);

  const uncheckedShopping = useMemo(
    () => shoppingItems.filter((item) => !item.done),
    [shoppingItems]
  );

  const selectedDateBookings = useMemo(() => {
    if (!selectedDateYMD) return [];
    return bookings
      .filter((b) => b.date === selectedDateYMD && b.status !== 'cancelled')
      .map((b) =>
        resolveBookingItem({
          booking: b,
          bazarEntries,
          memberLookup: memberById,
          todayYMD,
        })
      );
  }, [selectedDateYMD, bookings, bazarEntries, memberById, todayYMD]);

  const selectedDateUnlinkedEntries = useMemo(() => {
    if (!selectedDateYMD) return [];
    const linkedIds = new Set(
      selectedDateBookings
        .map((r) => r.matchedBazarEntry?.id)
        .filter((id): id is string => Boolean(id))
    );
    return bazarEntries.filter(
      (e) =>
        e.date === selectedDateYMD &&
        (e.status === 'approved' || e.status === 'pending') &&
        !linkedIds.has(e.id)
    );
  }, [selectedDateYMD, selectedDateBookings, bazarEntries]);

  // Reset modal form inputs when opening a new date
  const openDateSheet = useCallback(
    (dateYMD: string) => {
      setSelectedDateYMD(dateYMD);
      setBookMemberId(myMember?.id ?? activeMembers[0]?.id ?? user?.uid ?? '');
      setBookNote('');
      setBookEstRaw('');
      setSheetError(null);
      setEditingBookingId(null);
      setConfirmCancelBookingId(null);
      setSwapTargetBookingId(null);
    },
    [myMember?.id, activeMembers, user?.uid]
  );

  const closeDateSheet = useCallback(() => {
    setSelectedDateYMD(null);
    setSheetError(null);
    setEditingBookingId(null);
    setConfirmCancelBookingId(null);
    setSwapTargetBookingId(null);
    if (urlDateParam) {
      const next = new URLSearchParams(searchParams);
      next.delete('date');
      setSearchParams(next, { replace: true });
    }
  }, [urlDateParam, searchParams, setSearchParams]);

  // Fetch reminder cooldown for booked members in the open sheet (manager only)
  useEffect(() => {
    if (!messId || !isActiveManager || !selectedDateYMD || !isOnline) return;
    const targets = selectedDateBookings
      .map((item) => item.member)
      .filter((m): m is MessMember => Boolean(m && !m.isOffline && m.uid));
    if (targets.length === 0) return;

    let active = true;
    void Promise.all(
      targets.map(async (m) => {
        try {
          const rec = await getMemberReminderCooldown(messId, m.id);
          return [m.id, rec?.lastSentAtMs ?? 0] as const;
        } catch {
          return [m.id, 0] as const;
        }
      })
    ).then((pairs) => {
      if (!active) return;
      setCooldownByMemberId((prev) => {
        const next = new Map(prev);
        for (const [id, ms] of pairs) {
          next.set(id, ms);
        }
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, [messId, isActiveManager, selectedDateYMD, selectedDateBookings, isOnline]);

  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-36 rounded-lg bg-[#EAF4EE] animate-pulse" />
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
  const actorName =
    profile?.name ||
    user.displayName ||
    myMember?.name ||
    (isActiveManager ? 'ম্যানেজার' : 'সদস্য');

  const monthStats = useMemo(() => {
    let bookedCount = 0;
    let doneCount = 0;
    for (const week of calendarWeeks) {
      for (const cell of week) {
        for (const item of cell.bookings) {
          if (item.effectiveStatus === 'done') doneCount += 1;
          else if (item.effectiveStatus === 'booked') bookedCount += 1;
        }
      }
    }
    return { bookedCount, doneCount };
  }, [calendarWeeks]);

  const handleCreateBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDateYMD || bookingBusy || !isActiveMember) return;
    if (!isOnline) {
      setSheetError(t('common.offlineDisabled'));
      return;
    }
    if (selectedDateYMD < todayYMD || selectedDateYMD > maxBookableYMD) {
      setSheetError(
        bi(
          'শুধু আজ থেকে আগামী ৬৫ দিনের মধ্যে বুক করা যাবে।',
          'Bookings are only allowed from today up to 65 days ahead.'
        )
      );
      return;
    }

    let parsedEst: number | null = null;
    if (bookEstRaw.trim()) {
      const n = Number(bookEstRaw.trim());
      if (!Number.isFinite(n) || n <= 0 || n > BOOKING_CONSTRAINTS.EST_AMOUNT_MAX) {
        setSheetError(
          bi(
            'আনুমানিক টাকা ১ থেকে ৫,০০,০০০-এর মধ্যে দিন।',
            'Estimated amount must be between 1 and 500,000.'
          )
        );
        return;
      }
      parsedEst = n;
    }

    const chosenMemberId = isActiveManager ? bookMemberId : user.uid;
    if (!chosenMemberId) {
      setSheetError(bi('একজন সদস্য নির্বাচন করুন।', 'Select a member.'));
      return;
    }

    setBookingBusy(true);
    setSheetError(null);
    try {
      const res = await createOrAssignBooking({
        messId: selectedMess.id,
        messName: selectedMess.name,
        date: selectedDateYMD,
        memberId: chosenMemberId,
        note: bookNote,
        estimatedAmount: parsedEst,
        actorUid: user.uid,
        actorName,
        isManager: isActiveManager,
        bookingMultiPerDay: bazarSettings.bookingMultiPerDay,
        members,
      });

      if (res.alreadyBookedConflict) {
        setSheetError(
          bi(
            'এই তারিখটি ইতিমধ্যে বুক হয়ে গেছে। অনুগ্রহ করে অন্য তারিখ দেখুন।',
            'This date was just booked by someone else.'
          )
        );
        return;
      }

      setBookNote('');
      setBookEstRaw('');
      showToast(bi('বাজার বুকিং সম্পন্ন ✓', 'Bazar booked ✓'));
    } catch (err) {
      console.error('Booking failed:', err);
      setSheetError(
        bi(
          'বুকিং সেভ করা যায়নি। আবার চেষ্টা করুন।',
          'Could not save booking. Please try again.'
        )
      );
    } finally {
      setBookingBusy(false);
    }
  };

  const handleSaveBookingEdit = async (booking: BazarBooking) => {
    if (editBusy || !isActiveManager) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }

    let parsedEst: number | null = null;
    if (editEstRaw.trim()) {
      const n = Number(editEstRaw.trim());
      if (!Number.isFinite(n) || n <= 0 || n > BOOKING_CONSTRAINTS.EST_AMOUNT_MAX) {
        showToast(
          bi(
            'আনুমানিক টাকা ১ থেকে ৫,০০,০০০-এর মধ্যে দিন।',
            'Estimated amount must be between 1 and 500,000.'
          ),
          'error'
        );
        return;
      }
      parsedEst = n;
    }

    setEditBusy(true);
    try {
      await updateBookingDetails({
        messId: selectedMess.id,
        bookingId: booking.id,
        note: editNote,
        estimatedAmount: parsedEst,
        actorUid: user.uid,
      });
      setEditingBookingId(null);
      showToast(t('common.saved'));
    } catch (err) {
      console.error('Failed to update booking note/estimate:', err);
      showToast(
        bi('আপডেট করা যায়নি। আবার চেষ্টা করুন।', 'Could not update booking.'),
        'error'
      );
    } finally {
      setEditBusy(false);
    }
  };

  const handleCancelBooking = async (booking: BazarBooking) => {
    if (cancelBusyId) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setCancelBusyId(booking.id);
    try {
      await cancelBooking({
        messId: selectedMess.id,
        messName: selectedMess.name,
        booking,
        actorUid: user.uid,
        actorName,
        isManager: isActiveManager,
        members,
      });
      setConfirmCancelBookingId(null);
      showToast(bi('বুকিং বাতিল হয়েছে', 'Booking cancelled'));
    } catch (err) {
      console.error('Failed to cancel booking:', err);
      showToast(
        bi('বুকিং বাতিল করা যায়নি। আবার চেষ্টা করুন।', 'Could not cancel booking.'),
        'error'
      );
    } finally {
      setCancelBusyId(null);
    }
  };

  const handleManualReminder = async (
    booking: BazarBooking,
    targetMember: MessMember
  ) => {
    if (!isActiveManager || remindingBookingId) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setRemindingBookingId(booking.id);
    try {
      const res = await sendManualBazarReminder({
        messId: selectedMess.id,
        messName: selectedMess.name,
        booking,
        targetMember,
        actorUid: user.uid,
      });
      if (res.ok) {
        setCooldownByMemberId((prev) => {
          const next = new Map(prev);
          next.set(targetMember.id, Date.now());
          return next;
        });
        showToast(
          bi(
            `${targetMember.name}-কে রিমাইন্ডার পাঠানো হয়েছে ✓`,
            `Reminder sent to ${targetMember.name} ✓`
          )
        );
      } else if (res.cooldownRemainingMs > 0) {
        const mins = Math.max(1, Math.ceil(res.cooldownRemainingMs / 60000));
        showToast(
          bi(
            `${mins} মিনিট পরে আবার রিমাইন্ডার পাঠাতে পারবেন।`,
            `You can remind again in ${mins} min.`
          )
        );
      }
    } catch (err) {
      console.error('Manual reminder failed:', err);
      showToast(
        bi('রিমাইন্ডার পাঠানো যায়নি।', 'Could not send reminder.'),
        'error'
      );
    } finally {
      setRemindingBookingId(null);
    }
  };

  const handleNudgeManager = async () => {
    if (nudgingTomorrow || tomorrowNudge || !isActiveMember) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setNudgingTomorrow(true);
    try {
      const res = await sendUnbookedTomorrowNudge({
        messId: selectedMess.id,
        messName: selectedMess.name,
        tomorrowYMD,
        members,
        actorUid: user.uid,
        actorName,
      });
      setTomorrowNudge({
        id: tomorrowYMD,
        date: tomorrowYMD,
        nudgedByUid: user.uid,
        nudgedByName: actorName,
      });
      showToast(
        res.sent
          ? bi('ম্যানেজারকে জানানো হয়েছে ✓', 'Manager notified ✓')
          : bi('আজ ইতিমধ্যে জানানো হয়েছে।', 'Manager was already notified today.')
      );
    } catch (err) {
      console.error('Nudge manager failed:', err);
      showToast(
        bi('বার্তা পাঠানো যায়নি। আবার চেষ্টা করুন।', 'Could not notify manager.'),
        'error'
      );
    } finally {
      setNudgingTomorrow(false);
    }
  };

  const handleOpenAddBazarForBooking = (booking: BazarBooking) => {
    const targetMonthKey = getMessMonthRange(booking.date, monthStartDay).monthKey;
    if (monthsByKey.get(targetMonthKey)?.status === 'closed') {
      showToast(getLockedMonthToast(lang), 'error');
      return;
    }
    setBazarSheetConfig({
      open: true,
      date: booking.date,
      memberId: booking.memberId,
      note: booking.note,
      bookingId: booking.id,
    });
  };

  const handleRequestSwap = async (targetBooking: BazarBooking) => {
    if (swapBusy || !swapMyBookingId) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    const myBooking = mySwappableBookings.find((b) => b.id === swapMyBookingId);
    if (!myBooking) return;
    setSwapBusy(true);
    try {
      await requestBookingSwap({
        messId: selectedMess.id,
        fromBooking: myBooking,
        toBooking: targetBooking,
        actorUid: user.uid,
        actorName,
        members,
      });
      setSwapTargetBookingId(null);
      showToast(bi('বদলির অনুরোধ পাঠানো হয়েছে ✓', 'Swap request sent ✓'));
    } catch (err) {
      console.error('Swap request failed:', err);
      showToast(
        bi('বদলির অনুরোধ পাঠানো যায়নি।', 'Could not send swap request.'),
        'error'
      );
    } finally {
      setSwapBusy(false);
    }
  };

  const handleSwapDecision = async (
    swap: BazarBookingSwap,
    decision: 'accepted' | 'rejected' | 'cancelled'
  ) => {
    if (swapDecisionBusyId) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setSwapDecisionBusyId(swap.id);
    try {
      await respondToBookingSwap({
        messId: selectedMess.id,
        swap,
        decision,
        actorUid: user.uid,
        actorName,
        members,
      });
      showToast(
        decision === 'accepted'
          ? bi('বাজার বদল সম্পন্ন ✓', 'Bazar swap completed ✓')
          : decision === 'rejected'
            ? bi('অনুরোধ ফিরিয়ে দেওয়া হয়েছে', 'Swap declined')
            : bi('অনুরোধ বাতিল করা হয়েছে', 'Swap cancelled')
      );
    } catch (err) {
      console.error('Swap decision failed:', err);
      showToast(
        bi('বদল সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।', 'Could not update swap.'),
        'error'
      );
    } finally {
      setSwapDecisionBusyId(null);
    }
  };

  const handleApplyAutoFill = async () => {
    if (!autoFillPlan || autoFillPlan.items.length === 0 || autoFillBusy || !isActiveManager) {
      return;
    }
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setAutoFillBusy(true);
    try {
      const count = await applyAutoRosterBookings({
        messId: selectedMess.id,
        messName: selectedMess.name,
        plan: autoFillPlan.items,
        bookingMultiPerDay: bazarSettings.bookingMultiPerDay,
        existingBookings: bookings,
        members,
        actorUid: user.uid,
        actorName,
      });
      setAutoFillOpen(false);
      showToast(
        bi(
          `${count} দিনের বুকিং পূরণ হয়েছে ✓`,
          `Filled ${count} days from roster ✓`
        )
      );
    } catch (err) {
      console.error('Auto-fill roster failed:', err);
      showToast(
        bi('রোস্টার থেকে পূরণ করা যায়নি।', 'Could not fill from duty roster.'),
        'error'
      );
    } finally {
      setAutoFillBusy(false);
    }
  };

  const selectedDateIsFutureOrToday =
    Boolean(selectedDateYMD && selectedDateYMD >= todayYMD && selectedDateYMD <= maxBookableYMD);
  const canAddMoreToSelectedDate = Boolean(
    selectedDateYMD &&
      isActiveMember &&
      selectedDateIsFutureOrToday &&
      (selectedDateBookings.length === 0 || bazarSettings.bookingMultiPerDay)
  );

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Top Sticky Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:static z-30 h-16 lg:h-auto bg-white lg:bg-transparent border-b lg:border-b-0 border-[#E3E9E4]">
        <div className="max-w-[1280px] mx-auto h-full px-4 sm:px-6 xl:px-8 lg:pt-4 flex items-center justify-between lg:justify-end gap-2">
          <div className="flex lg:hidden items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate(`/app/bazar${messQuery}`)}
              aria-label={t('common.back')}
              className="w-11 h-11 -ml-2 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-[#14201A] truncate">
                {bi('বাজার বুকিং', 'Bazar Booking')}
              </h1>
              <p className="text-xs font-medium text-[#5B6B62] truncate">
                {selectedMess.name}
              </p>
            </div>
          </div>

          {isActiveManager && (
            <button
              type="button"
              aria-label={bi('বাজার সেটিংস', 'Bazar settings')}
              onClick={() => navigate(`/app/bazar-settings${messQuery}`)}
              className="w-11 h-11 lg:w-auto lg:px-3.5 lg:gap-1.5 rounded-xl lg:bg-white lg:border lg:border-[#E3E9E4] text-[#5B6B62] hover:bg-[#F7F8F5] hover:text-[#0B5D3B] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <Settings className="w-5 h-5 lg:w-4 lg:h-4" />
              <span className="hidden lg:inline text-sm font-semibold whitespace-nowrap">
                {bi('বাজার সেটিংস', 'Bazar settings')}
              </span>
            </button>
          )}
        </div>
      </header>
      <OfflineBanner />

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 xl:px-8 py-5 space-y-4">
        {/* Month Selector (Current + Next Mess-Month) + Manager Auto-Fill Action */}
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-1">
              <button
                type="button"
                onClick={() => setMonthView('current')}
                className={`min-h-[40px] px-3.5 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer tabular-nums ${
                  monthView === 'current'
                    ? 'bg-[#0B5D3B] text-white'
                    : 'text-[#5B6B62] hover:text-[#14201A]'
                }`}
              >
                {currentMonthRange.label}
              </button>
              <button
                type="button"
                onClick={() => setMonthView('next')}
                className={`min-h-[40px] px-3.5 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer tabular-nums ${
                  monthView === 'next'
                    ? 'bg-[#0B5D3B] text-white'
                    : 'text-[#5B6B62] hover:text-[#14201A]'
                }`}
              >
                {nextMonthRange.label}
              </button>
            </div>

            {isActiveManager && (
              <button
                type="button"
                onClick={() => setAutoFillOpen(true)}
                className="min-h-[42px] px-3.5 rounded-xl bg-[#EAF4EE] hover:bg-[#DCECE3] text-[#0B5D3B] font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>{bi('রোস্টার থেকে পূরণ', 'Fill from roster')}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#5B6B62] tabular-nums">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                {bi(
                  `বুক করা: ${monthStats.bookedCount} দিন`,
                  `Booked: ${monthStats.bookedCount}`
                )}
              </span>
              <span className="text-[#0B5D3B]">
                {bi(
                  `সম্পন্ন: ${monthStats.doneCount} দিন`,
                  `Done: ${monthStats.doneCount}`
                )}
              </span>
            </div>
            <span className="text-[#5B6B62]">
              {bazarSettings.bookingMultiPerDay
                ? bi('একদিনে একাধিক বুকিং চালু', 'Multiple per day ON')
                : bi('দিনে ১ জন বুকিং', '1 shopper per day')}
            </span>
          </div>
        </section>

        {/* Unbooked Tomorrow Alert Banner */}
        {isActiveMember && tomorrowActiveBookings.length === 0 && !bookingsLoading && (
          <section className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/35 shadow-soft p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertCircle className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#92400E]">
                  {bi(
                    `আগামীকাল (${formatShortDayMonth(tomorrowYMD)}) এখনো কেউ বাজার বুক করেনি`,
                    `Tomorrow (${formatShortDayMonth(tomorrowYMD)}) has no bazar booking yet`
                  )}
                </p>
                {tomorrowNudge && (
                  <p className="mt-0.5 text-xs font-medium text-[#B45309]">
                    {bi(
                      `${tomorrowNudge.nudgedByName} আজ ম্যানেজারকে জানিয়েছেন।`,
                      `${tomorrowNudge.nudgedByName} already notified manager today.`
                    )}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openDateSheet(tomorrowYMD)}
                className="min-h-[42px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer"
              >
                {bi('বুক করুন', 'Book tomorrow')}
              </button>

              {!isActiveManager && (
                <button
                  type="button"
                  disabled={Boolean(tomorrowNudge) || nudgingTomorrow || !isOnline}
                  onClick={() => void handleNudgeManager()}
                  className="min-h-[42px] px-3.5 rounded-xl border border-[#D97706]/35 bg-white hover:bg-[#FFF7ED] text-[#92400E] text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
                >
                  {nudgingTomorrow ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Bell className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {tomorrowNudge
                      ? bi('আজ ইতিমধ্যে জানানো হয়েছে', 'Already notified today')
                      : bi('ম্যানেজারকে জানান', 'Notify manager')}
                  </span>
                </button>
              )}
            </div>
          </section>
        )}

        {/* View Tabs */}
        <div
          role="tablist"
          aria-label={bi('বাজার বুকিং ভিউ', 'Bazar booking views')}
          className="flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1"
        >
          {(
            [
              { id: 'calendar', bn: 'ক্যালেন্ডার', en: 'Calendar' },
              { id: 'upcoming', bn: 'আগামী ৭ দিন', en: 'Next 7 days' },
              { id: 'recent', bn: 'সাম্প্রতিক', en: 'Recent' },
              { id: 'swaps', bn: 'বদলি', en: 'Swaps', badge: pendingSwapsCount },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[42px] px-4 rounded-full text-sm font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#0B5D3B] text-white'
                    : 'bg-white border border-[#E3E9E4] text-[#5B6B62] hover:bg-[#EAF4EE] hover:text-[#0B5D3B]'
                }`}
              >
                <span>{bi(tab.bn, tab.en)}</span>
                {'badge' in tab && tab.badge > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums ${
                      active
                        ? 'bg-white text-[#0B5D3B]'
                        : 'bg-[#F97316] text-white'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Tab 1: Calendar Grid */}
        {activeTab === 'calendar' && (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-3 sm:p-4 space-y-3">
            {/* Weekday Headers */}
            <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center">
              {WEEKDAY_HEADERS.map((wd) => (
                <div
                  key={wd.en}
                  className="py-1.5 text-[11px] sm:text-xs font-bold text-[#5B6B62]"
                >
                  {bi(wd.bn, wd.en)}
                </div>
              ))}
            </div>

            {bookingsLoading ? (
              <div className="grid grid-cols-7 gap-1.5 animate-pulse">
                {Array.from({ length: 28 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-[74px] rounded-xl bg-[#F7F8F5] border border-[#E3E9E4]"
                  />
                ))}
              </div>
            ) : (
              <div className="space-y-1 sm:space-y-1.5">
                {calendarWeeks.map((week, wIdx) => (
                  <div key={wIdx} className="grid grid-cols-7 gap-1 sm:gap-1.5">
                    {week.map((cell, cIdx) => {
                      if (!cell.dateYMD || cell.dayNumber === null) {
                        return (
                          <div
                            key={`empty-${wIdx}-${cIdx}`}
                            className="min-h-[74px] sm:min-h-[82px] rounded-xl bg-[#F7F8F5]/45"
                          />
                        );
                      }

                      const primary = cell.bookings[0] ?? null;
                      const extraCount = Math.max(0, cell.bookings.length - 1);
                      const isTomorrowCell = cell.dateYMD === tomorrowYMD;
                      const isMineCell = cell.bookings.some(
                        (item) =>
                          myMember && doesIdentityMatchMember(item.booking.memberId, myMember)
                      );
                      const allDone =
                        cell.bookings.length > 0 &&
                        cell.bookings.every((b) => b.effectiveStatus === 'done');
                      const hasMissed = cell.bookings.some(
                        (b) => b.effectiveStatus === 'missed'
                      );

                      let cellBorder = 'border-[#E3E9E4] bg-white hover:border-[#0B5D3B]/45';
                      if (cell.isToday) {
                        cellBorder = 'border-2 border-[#0B5D3B] bg-[#EAF4EE]/45';
                      } else if (isMineCell) {
                        cellBorder = 'border-[#0B5D3B]/50 bg-[#EAF4EE]/35';
                      } else if (isTomorrowCell && cell.bookings.length === 0) {
                        cellBorder = 'border-[#D97706]/50 bg-[#FFFBEB]/60';
                      }

                      return (
                        <button
                          key={cell.dateYMD}
                          type="button"
                          onClick={() => openDateSheet(cell.dateYMD!)}
                          className={`min-h-[74px] sm:min-h-[82px] p-1.5 rounded-xl border text-left flex flex-col justify-between transition-colors cursor-pointer ${cellBorder}`}
                        >
                          <div className="flex items-center justify-between gap-0.5 w-full">
                            <span
                              className={`text-[11px] sm:text-xs font-extrabold tabular-nums ${
                                cell.isToday ? 'text-[#0B5D3B]' : 'text-[#14201A]'
                              }`}
                            >
                              {cell.dayNumber}
                            </span>

                            {allDone ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#0B5D3B] shrink-0" />
                            ) : cell.bookings.length === 0 && cell.actualDayTotal > 0 ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#0B5D3B]/75 shrink-0" />
                            ) : null}
                          </div>

                          {primary ? (
                            <div className="space-y-0.5 w-full min-w-0">
                              <div className="flex items-center gap-1 min-w-0">
                                <MemberAvatarTiny
                                  member={primary.member}
                                  fallbackName={primary.member?.name ?? 'স'}
                                  sizeClass="w-4 h-4 sm:w-5 sm:h-5"
                                />
                                {extraCount > 0 && (
                                  <span className="text-[10px] font-extrabold text-[#0B5D3B] tabular-nums">
                                    +{extraCount}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] sm:text-[11px] font-bold text-[#14201A] truncate">
                                {primary.member?.name?.split(' ')[0] ?? bi('সদস্য', 'Member')}
                              </div>
                              {allDone && primary.realAmount !== null ? (
                                <div className="text-[9px] sm:text-[10px] font-extrabold text-[#0B5D3B] tabular-nums truncate">
                                  {formatTaka(primary.realAmount)}
                                </div>
                              ) : hasMissed ? (
                                <div className="text-[9px] font-semibold text-[#5B6B62] truncate">
                                  {bi('যোগ হয়নি', 'Missed')}
                                </div>
                              ) : null}
                            </div>
                          ) : cell.actualDayTotal > 0 ? (
                            <div className="text-[10px] font-bold text-[#0B5D3B] tabular-nums truncate">
                              {formatTaka(cell.actualDayTotal)}
                            </div>
                          ) : cell.isFutureOrToday ? (
                            <div className="text-[10px] font-medium text-[#5B6B62] truncate">
                              {bi('খালি', 'Open')}
                            </div>
                          ) : (
                            <div className="text-[10px] text-[#5B6B62]/60">—</div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}

            {/* Calendar Legend */}
            <div className="pt-2 border-t border-[#E3E9E4] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-semibold text-[#5B6B62]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full border-2 border-[#0B5D3B] bg-[#EAF4EE]" />
                <span>{bi('আজ', 'Today')}</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#0B5D3B]" />
                <span>{bi('বাজার সম্পন্ন', 'Done')}</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#EAF4EE] border border-[#0B5D3B]/60" />
                <span>{bi('আমার বুকিং', 'My booking')}</span>
              </span>
              <span>
                {bi('যেকোনো দিনে ট্যাপ করে বিস্তারিত দেখুন', 'Tap any date for details')}
              </span>
            </div>
          </section>
        )}

        {/* Tab 2: Upcoming 7 Days */}
        {activeTab === 'upcoming' && (
          <section className="space-y-3">
            {upcomingDays.map((day) => {
              const dayLabel = day.isToday
                ? bi('আজ', 'Today')
                : day.isTomorrow
                  ? bi('আগামীকাল', 'Tomorrow')
                  : lang === 'bn'
                    ? getBanglaWeekday(day.dateYMD)
                    : '';

              return (
                <div
                  key={day.dateYMD}
                  className={`rounded-2xl bg-white border shadow-soft p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    day.isToday
                      ? 'border-[#0B5D3B]/50'
                      : day.isTomorrow && day.bookings.length === 0
                        ? 'border-[#D97706]/45'
                        : 'border-[#E3E9E4]'
                  }`}
                >
                  <div className="min-w-0 space-y-2 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-extrabold text-[#14201A] tabular-nums">
                        {formatDisplayDate(day.dateYMD, lang)}
                      </span>
                      {dayLabel && (
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            day.isToday
                              ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                              : day.isTomorrow
                                ? 'bg-[#FFF7ED] text-[#C2410C]'
                                : 'bg-[#F1F5F2] text-[#5B6B62]'
                          }`}
                        >
                          {dayLabel}
                        </span>
                      )}
                    </div>

                    {day.bookings.length === 0 ? (
                      <p className="text-xs sm:text-sm font-medium text-[#5B6B62]">
                        {bi('এখনো কেউ বুক করেনি', 'Not booked yet')}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {day.bookings.map((item) => {
                          const name = item.member?.name ?? bi('সদস্য', 'Member');
                          const isMine =
                            myMember &&
                            doesIdentityMatchMember(item.booking.memberId, myMember);
                          return (
                            <div
                              key={item.booking.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F7F8F5] px-3 py-2.5"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <MemberAvatarTiny
                                  member={item.member}
                                  fallbackName={name}
                                  sizeClass="w-8 h-8"
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-sm font-bold text-[#14201A] truncate">
                                      {name}
                                    </span>
                                    {isMine && (
                                      <span className="rounded-full bg-[#0B5D3B] text-white px-2 py-0.5 text-[10px] font-bold">
                                        {bi('আপনি', 'You')}
                                      </span>
                                    )}
                                  </div>
                                  {(item.booking.note || item.booking.estimatedAmount) && (
                                    <p className="text-xs text-[#5B6B62] truncate tabular-nums">
                                      {item.booking.note ?? ''}
                                      {item.booking.note && item.booking.estimatedAmount
                                        ? ' · '
                                        : ''}
                                      {item.booking.estimatedAmount
                                        ? `${bi('আনুমানিক', 'Est.')} ${formatTaka(item.booking.estimatedAmount)}`
                                        : ''}
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                {item.effectiveStatus === 'done' ? (
                                  <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#0B5D3B] tabular-nums">
                                    <CheckCircle2 className="w-4 h-4" />
                                    {item.realAmount !== null
                                      ? formatTaka(item.realAmount)
                                      : bi('সম্পন্ন', 'Done')}
                                  </span>
                                ) : day.isToday && (isActiveManager || isMine) ? (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenAddBazarForBooking(item.booking)}
                                    className="min-h-[38px] px-3 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-bold cursor-pointer"
                                  >
                                    {bi('বাজার যোগ করুন', 'Add bazar')}
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {day.isToday &&
                      day.bookings.some(
                        (b) =>
                          myMember &&
                          doesIdentityMatchMember(b.booking.memberId, myMember)
                      ) && (
                        <div className="rounded-xl bg-[#EAF4EE]/60 border border-[#0B5D3B]/20 px-3 py-2.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B5D3B]">
                              <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {bi('আজকের বাজার তালিকা', "Today's shopping list")}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() => navigate(`/app/shopping-list${messQuery}`)}
                              className="text-xs font-extrabold text-[#0B5D3B] hover:underline cursor-pointer"
                            >
                              {bi('সব দেখুন →', 'Open list →')}
                            </button>
                          </div>
                          {uncheckedShopping.length === 0 ? (
                            <p className="text-xs text-[#5B6B62]">
                              {bi(
                                'তালিকায় কোনো বাকি আইটেম নেই।',
                                'No pending items on shopping list.'
                              )}
                            </p>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {uncheckedShopping.slice(0, 5).map((sItem) => (
                                <span
                                  key={sItem.id}
                                  className="rounded-full bg-white border border-[#E3E9E4] px-2.5 py-0.5 text-xs font-semibold text-[#14201A]"
                                >
                                  {sItem.text}
                                  {sItem.quantityNote ? ` (${sItem.quantityNote})` : ''}
                                </span>
                              ))}
                              {uncheckedShopping.length > 5 && (
                                <span className="text-xs font-bold text-[#0B5D3B] self-center tabular-nums">
                                  +{uncheckedShopping.length - 5}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isActiveMember &&
                      (day.bookings.length === 0 || bazarSettings.bookingMultiPerDay) && (
                        <button
                          type="button"
                          onClick={() => openDateSheet(day.dateYMD)}
                          className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer"
                        >
                          {bi('বুক করুন', 'Book')}
                        </button>
                      )}
                    {day.bookings.length > 0 && (
                      <button
                        type="button"
                        onClick={() => openDateSheet(day.dateYMD)}
                        className="min-h-[42px] px-3.5 rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#F7F8F5] text-xs font-bold text-[#14201A] transition-colors cursor-pointer"
                      >
                        {bi('বিস্তারিত', 'Details')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* Tab 3: Recent Actual Bazar */}
        {activeTab === 'recent' && (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E3E9E4] flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#14201A]">
                {bi('সাম্প্রতিক বাজার', 'Recent actual bazar')}
              </h2>
              <button
                type="button"
                onClick={() => navigate(`/app/bazar${messQuery}`)}
                className="text-xs font-bold text-[#0B5D3B] hover:underline cursor-pointer"
              >
                {bi('সব দেখুন', 'See all')}
              </button>
            </div>

            {recentEntries.length === 0 ? (
              <div className="p-8 text-center text-sm font-medium text-[#5B6B62]">
                {bi('সাম্প্রতিক কোনো বাজার এন্ট্রি নেই।', 'No recent bazar entries yet.')}
              </div>
            ) : (
              <div className="divide-y divide-[#E3E9E4]">
                {recentEntries.map((entry) => {
                  const shopper = memberById.get(entry.memberId) ?? null;
                  const shopperName = shopper?.name ?? bi('সদস্য', 'Member');
                  return (
                    <div
                      key={entry.id}
                      className="px-5 py-3.5 flex items-start justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <MemberAvatarTiny
                          member={shopper}
                          fallbackName={shopperName}
                          sizeClass="w-9 h-9"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#14201A] line-clamp-2 break-words">
                            {entry.items}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[#5B6B62] tabular-nums">
                            <span>{shopperName}</span>
                            <span>·</span>
                            <span>{formatShortDayMonth(entry.date)}</span>
                            <span>·</span>
                            <span
                              className={
                                entry.source === 'fund'
                                  ? 'text-[#0B5D3B]'
                                  : 'text-[#C2410C]'
                              }
                            >
                              {getBazarSourceLabel(entry.source, 'short', lang)}
                            </span>
                            {entry.status === 'pending' && (
                              <span className="rounded-full bg-[#FFFBEB] text-[#B45309] px-2 py-0.5 text-[10px] font-bold">
                                {bi('অপেক্ষমাণ', 'Pending')}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="text-base font-extrabold text-[#14201A] tabular-nums shrink-0">
                        {formatTaka(entry.amount)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Tab 4: Peer-to-Peer Swaps */}
        {activeTab === 'swaps' && (
          <section className="space-y-3">
            {swaps.length === 0 ? (
              <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-8 text-center space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center mx-auto">
                  <ArrowLeftRight className="w-6 h-6" />
                </div>
                <p className="text-base font-bold text-[#14201A]">
                  {bi('কোনো বাজার বদলের অনুরোধ নেই', 'No swap requests yet')}
                </p>
                <p className="text-xs sm:text-sm font-medium text-[#5B6B62]">
                  {bi(
                    'অন্য সদস্যের বুক করা দিনে ট্যাপ করে বদলির অনুরোধ পাঠাতে পারবেন।',
                    'Tap another member’s booked date on the calendar to request a swap.'
                  )}
                </p>
              </div>
            ) : (
              swaps.map((swap) => {
                const effStatus = getEffectiveSwapStatus(swap, todayYMD);
                const fromM = memberById.get(swap.fromMemberId) ?? null;
                const toM = memberById.get(swap.toMemberId) ?? null;
                const fromName = fromM?.name ?? bi('সদস্য', 'Member');
                const toName = toM?.name ?? bi('সদস্য', 'Member');
                const isRecipient = swap.toMemberId === user.uid;
                const isRequester = swap.fromMemberId === user.uid;
                const isBusy = swapDecisionBusyId === swap.id;

                return (
                  <div
                    key={swap.id}
                    className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="text-sm font-bold text-[#14201A]">
                          {fromName} ↔ {toName}
                        </div>
                        <div className="text-xs font-semibold text-[#5B6B62] tabular-nums">
                          {formatShortDayMonth(swap.fromDate)} ↔{' '}
                          {formatShortDayMonth(swap.toDate)}
                        </div>
                      </div>

                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold shrink-0 ${
                          effStatus === 'accepted'
                            ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                            : effStatus === 'pending'
                              ? 'bg-[#FFFBEB] text-[#B45309]'
                              : 'bg-[#F1F5F2] text-[#5B6B62]'
                        }`}
                      >
                        {effStatus === 'pending'
                          ? bi('অপেক্ষমাণ', 'Pending')
                          : effStatus === 'accepted'
                            ? bi('গৃহীত', 'Accepted')
                            : effStatus === 'rejected'
                              ? bi('প্রত্যাখ্যাত', 'Declined')
                              : effStatus === 'expired'
                                ? bi('মেয়াদ শেষ', 'Expired')
                                : bi('বাতিল', 'Cancelled')}
                      </span>
                    </div>

                    {effStatus === 'pending' && isRecipient && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={isBusy || !isOnline}
                          onClick={() => void handleSwapDecision(swap, 'accepted')}
                          className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-55 cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Check className="w-4 h-4" />
                          )}
                          <span>{bi('গ্রহণ করুন', 'Accept')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || !isOnline}
                          onClick={() => void handleSwapDecision(swap, 'rejected')}
                          className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#DC2626]/30 bg-white hover:bg-[#FEF2F2] text-[#DC2626] text-sm font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-55 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                          <span>{bi('ফিরিয়ে দিন', 'Decline')}</span>
                        </button>
                      </div>
                    )}

                    {effStatus === 'pending' && isRequester && (
                      <button
                        type="button"
                        disabled={isBusy || !isOnline}
                        onClick={() => void handleSwapDecision(swap, 'cancelled')}
                        className="w-full min-h-[42px] px-4 rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] hover:bg-[#EAF4EE] text-xs font-bold text-[#14201A] disabled:opacity-55 cursor-pointer"
                      >
                        {bi('অনুরোধ বাতিল করুন', 'Cancel request')}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </section>
        )}

        {/* Honest Note: Bookings never change totals */}
        <section className="rounded-xl bg-[#EAF4EE]/65 border border-[#0B5D3B]/15 px-3.5 py-2.5 text-xs font-medium text-[#063D27] flex items-start gap-2">
          <Info className="w-4 h-4 text-[#0B5D3B] shrink-0 mt-0.5" />
          <span>
            {bi(
              'বুকিং কেবল আগাম দায়িত্ব ঠিক করার জন্য — আসল বাজার এন্ট্রি যোগ না হওয়া পর্যন্ত মিল রেট বা হিসাবে কোনো পরিবর্তন হয় না।',
              'Bookings are for scheduling only — meal rate and Hisab never change until an actual bazar entry is added.'
            )}
          </span>
        </section>
      </main>

      {/* Day Detail / Booking Bottom Sheet */}
      {selectedDateYMD && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="booking-day-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !bookingBusy) closeDateSheet();
          }}
        >
          <div className="w-full sm:max-w-lg max-h-[92dvh] bg-white rounded-t-2xl sm:rounded-2xl flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3 bg-white shrink-0">
              <div className="min-w-0">
                <h2
                  id="booking-day-title"
                  className="text-lg font-bold text-[#14201A] tabular-nums"
                >
                  {formatDisplayDate(selectedDateYMD, lang)}
                </h2>
                <p className="text-xs font-semibold text-[#5B6B62]">
                  {selectedDateYMD === todayYMD
                    ? bi('আজ', 'Today')
                    : selectedDateYMD === tomorrowYMD
                      ? bi('আগামীকাল', 'Tomorrow')
                      : lang === 'bn'
                        ? getBanglaWeekday(selectedDateYMD)
                        : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={closeDateSheet}
                aria-label={t('common.close')}
                className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
              {sheetError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] font-medium flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{sheetError}</span>
                </div>
              )}

              {/* Existing Bookings for Selected Date */}
              {selectedDateBookings.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#5B6B62]">
                    {bi('নির্ধারিত বাজার বুকিং', 'Scheduled bazar booking')}
                  </h3>

                  {selectedDateBookings.map((item) => {
                    const { booking, member, effectiveStatus, realAmount } = item;
                    const memberName = member?.name ?? bi('সদস্য', 'Member');
                    const isMine = Boolean(
                      myMember && doesIdentityMatchMember(booking.memberId, myMember)
                    );
                    const canAddRealBazar =
                      selectedDateYMD <= todayYMD &&
                      effectiveStatus !== 'done' &&
                      (isActiveManager || isMine);
                    const canCancel =
                      effectiveStatus === 'booked' &&
                      (isActiveManager || (isMine && selectedDateYMD >= todayYMD));
                    const canRequestSwap =
                      isActiveMember &&
                      !isMine &&
                      effectiveStatus === 'booked' &&
                      selectedDateYMD >= todayYMD &&
                      Boolean(member && !member.isOffline && member.uid) &&
                      mySwappableBookings.some((mb) => mb.date !== selectedDateYMD);

                    const lastCooldownMs = member
                      ? cooldownByMemberId.get(member.id) ?? 0
                      : 0;
                    const cooldownRemainingMs =
                      getManualReminderCooldownRemainingMs(lastCooldownMs);
                    const cooldownMins = Math.ceil(cooldownRemainingMs / 60000);

                    const isMonthClosed =
                      monthsByKey.get(
                        getMessMonthRange(selectedDateYMD, monthStartDay).monthKey
                      )?.status === 'closed';

                    return (
                      <div
                        key={booking.id}
                        className="rounded-2xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <MemberAvatarTiny
                              member={member}
                              fallbackName={memberName}
                              sizeClass="w-10 h-10"
                            />
                            <div className="min-w-0">
                              <div className="text-base font-bold text-[#14201A] truncate">
                                {memberName}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                    effectiveStatus === 'done'
                                      ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                                      : effectiveStatus === 'missed'
                                        ? 'bg-[#F1F5F2] text-[#5B6B62]'
                                        : 'bg-[#FFF7ED] text-[#C2410C]'
                                  }`}
                                >
                                  {effectiveStatus === 'done'
                                    ? bi('সম্পন্ন ✓', 'Done ✓')
                                    : effectiveStatus === 'missed'
                                      ? bi('যোগ হয়নি', 'Not added')
                                      : bi('বুক করা আছে', 'Booked')}
                                </span>
                                {member?.isOffline && (
                                  <span className="rounded-full bg-white border border-[#E3E9E4] px-2 py-0.5 text-[10px] font-bold text-[#5B6B62]">
                                    {t('common.offline')}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {realAmount !== null ? (
                            <span className="text-base font-extrabold text-[#0B5D3B] tabular-nums shrink-0">
                              {formatTaka(realAmount)}
                            </span>
                          ) : booking.estimatedAmount ? (
                            <span className="text-xs font-bold text-[#5B6B62] tabular-nums shrink-0">
                              ~{formatTaka(booking.estimatedAmount)}
                            </span>
                          ) : null}
                        </div>

                        {booking.note && editingBookingId !== booking.id && (
                          <div className="rounded-xl bg-white border border-[#E3E9E4] px-3 py-2 text-xs sm:text-sm text-[#14201A]">
                            <span className="font-bold text-[#5B6B62]">
                              {bi('নোট:', 'Note:')}{' '}
                            </span>
                            {booking.note}
                          </div>
                        )}

                        {/* Inline Edit Note / Estimate (Manager) */}
                        {isActiveManager && editingBookingId === booking.id && (
                          <div className="rounded-xl bg-white border border-[#E3E9E4] p-3 space-y-2.5">
                            <input
                              type="text"
                              maxLength={BOOKING_CONSTRAINTS.NOTE_MAX}
                              value={editNote}
                              onChange={(e) => setEditNote(e.target.value)}
                              placeholder={bi('বাজারের নোট', 'Booking note')}
                              className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] text-sm"
                            />
                            <input
                              type="text"
                              inputMode="numeric"
                              value={editEstRaw}
                              onChange={(e) =>
                                setEditEstRaw(sanitizeTakaTyping(e.target.value))
                              }
                              placeholder={bi('আনুমানিক টাকা (ঐচ্ছিক)', 'Est. amount (optional)')}
                              className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] text-sm tabular-nums"
                            />
                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={editBusy || !isOnline}
                                onClick={() => void handleSaveBookingEdit(booking)}
                                className="flex-1 min-h-[40px] rounded-xl bg-[#0B5D3B] text-white text-xs font-bold cursor-pointer disabled:opacity-55"
                              >
                                {editBusy ? '...' : t('common.save')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingBookingId(null)}
                                className="min-h-[40px] px-3 rounded-xl border border-[#E3E9E4] text-xs font-bold cursor-pointer"
                              >
                                {t('common.cancel')}
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Primary CTA: বাজার যোগ করুন */}
                        {canAddRealBazar && (
                          <button
                            type="button"
                            onClick={() => handleOpenAddBazarForBooking(booking)}
                            className={`w-full min-h-[46px] px-4 rounded-xl font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors ${
                              isMonthClosed
                                ? 'bg-[#E3E9E4] text-[#5B6B62] cursor-not-allowed'
                                : 'bg-[#F97316] hover:bg-[#EA580C] text-white cursor-pointer'
                            }`}
                          >
                            {isMonthClosed ? (
                              <Lock className="w-4 h-4" />
                            ) : (
                              <Plus className="w-4 h-4" />
                            )}
                            <span>{bi('বাজার যোগ করুন', 'Add bazar')}</span>
                          </button>
                        )}

                        {/* Manager Actions: Edit, Manual Reminder */}
                        {isActiveManager && effectiveStatus === 'booked' && (
                          <div className="flex flex-wrap gap-2">
                            {editingBookingId !== booking.id && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingBookingId(booking.id);
                                  setEditNote(booking.note ?? '');
                                  setEditEstRaw(
                                    booking.estimatedAmount
                                      ? String(booking.estimatedAmount)
                                      : ''
                                  );
                                }}
                                className="min-h-[40px] px-3 rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#EAF4EE] text-xs font-bold text-[#14201A] cursor-pointer"
                              >
                                {bi('নোট / অনুমান বদলান', 'Edit note / est.')}
                              </button>
                            )}

                            {selectedDateYMD >= todayYMD &&
                              member &&
                              member.uid !== user.uid && (
                                <button
                                  type="button"
                                  disabled={
                                    member.isOffline ||
                                    !member.uid ||
                                    cooldownRemainingMs > 0 ||
                                    remindingBookingId === booking.id ||
                                    !isOnline
                                  }
                                  onClick={() => void handleManualReminder(booking, member)}
                                  className="min-h-[40px] px-3 rounded-xl bg-[#EAF4EE] hover:bg-[#DCECE3] text-[#0B5D3B] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
                                >
                                  {remindingBookingId === booking.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Send className="w-3.5 h-3.5" />
                                  )}
                                  <span>
                                    {member.isOffline || !member.uid
                                      ? bi(
                                          'অফলাইন সদস্যকে রিমাইন্ডার নয়',
                                          'Offline member (no app)'
                                        )
                                      : cooldownRemainingMs > 0
                                        ? bi(
                                            `${cooldownMins} মি. পর আবার`,
                                            `Wait ${cooldownMins}m`
                                          )
                                        : bi('রিমাইন্ডার পাঠান', 'Send reminder')}
                                  </span>
                                </button>
                              )}
                          </div>
                        )}

                        {/* Member Swap Request */}
                        {canRequestSwap && (
                          <div className="pt-1">
                            {swapTargetBookingId !== booking.id ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setSwapTargetBookingId(booking.id);
                                  const firstAvail = mySwappableBookings.find(
                                    (mb) => mb.date !== selectedDateYMD
                                  );
                                  setSwapMyBookingId(firstAvail?.id ?? '');
                                }}
                                className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#0B5D3B]/35 bg-white hover:bg-[#EAF4EE] text-[#0B5D3B] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <ArrowLeftRight className="w-4 h-4" />
                                <span>{bi('বদলির অনুরোধ করুন', 'Request swap')}</span>
                              </button>
                            ) : (
                              <div className="rounded-xl bg-white border border-[#0B5D3B]/30 p-3 space-y-2.5">
                                <label className="block text-xs font-bold text-[#14201A]">
                                  {bi(
                                    'আপনার কোন দিনের সাথে বদলাবেন?',
                                    'Pick your booked date to swap:'
                                  )}
                                </label>
                                <select
                                  value={swapMyBookingId}
                                  onChange={(e) => setSwapMyBookingId(e.target.value)}
                                  className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] bg-white text-sm font-semibold"
                                >
                                  {mySwappableBookings
                                    .filter((mb) => mb.date !== selectedDateYMD)
                                    .map((mb) => (
                                      <option key={mb.id} value={mb.id}>
                                        {formatDisplayDate(mb.date, lang)}
                                      </option>
                                    ))}
                                </select>
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    disabled={swapBusy || !swapMyBookingId || !isOnline}
                                    onClick={() => void handleRequestSwap(booking)}
                                    className="flex-1 min-h-[40px] rounded-xl bg-[#0B5D3B] text-white text-xs font-bold cursor-pointer disabled:opacity-55"
                                  >
                                    {swapBusy
                                      ? '...'
                                      : bi('অনুরোধ পাঠান', 'Send swap request')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setSwapTargetBookingId(null)}
                                    className="min-h-[40px] px-3 rounded-xl border border-[#E3E9E4] text-xs font-bold cursor-pointer"
                                  >
                                    {t('common.cancel')}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Cancel Booking Confirmation */}
                        {canCancel && (
                          <div className="pt-1">
                            {confirmCancelBookingId !== booking.id ? (
                              <button
                                type="button"
                                onClick={() => setConfirmCancelBookingId(booking.id)}
                                className="min-h-[40px] px-3 rounded-xl border border-[#DC2626]/25 bg-white hover:bg-[#FEF2F2] text-[#DC2626] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>{bi('বুকিং বাতিল করুন', 'Cancel booking')}</span>
                              </button>
                            ) : (
                              <div className="flex items-center gap-2 rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-2.5">
                                <span className="text-xs font-bold text-[#DC2626] flex-1">
                                  {bi('নিশ্চিত বাতিল করবেন?', 'Confirm cancellation?')}
                                </span>
                                <button
                                  type="button"
                                  disabled={cancelBusyId === booking.id || !isOnline}
                                  onClick={() => void handleCancelBooking(booking)}
                                  className="min-h-[36px] px-3 rounded-lg bg-[#DC2626] text-white text-xs font-bold cursor-pointer disabled:opacity-55"
                                >
                                  {cancelBusyId === booking.id
                                    ? '...'
                                    : bi('হ্যাঁ, বাতিল', 'Yes, cancel')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmCancelBookingId(null)}
                                  className="min-h-[36px] px-2.5 rounded-lg bg-white border border-[#E3E9E4] text-xs font-bold cursor-pointer"
                                >
                                  {bi('না', 'No')}
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Unlinked actual bazar entries on that date (for context) */}
              {selectedDateUnlinkedEntries.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#5B6B62]">
                    {bi('এই দিনের বাজার এন্ট্রি', 'Actual bazar added on this date')}
                  </h3>
                  {selectedDateUnlinkedEntries.map((entry) => {
                    const mName =
                      memberById.get(entry.memberId)?.name ?? bi('সদস্য', 'Member');
                    return (
                      <div
                        key={entry.id}
                        className="rounded-xl bg-[#EAF4EE]/60 border border-[#0B5D3B]/20 px-3.5 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#14201A] truncate">
                            {entry.items}
                          </div>
                          <div className="text-xs font-medium text-[#5B6B62]">
                            {mName} · {getBazarSourceLabel(entry.source, 'short', lang)}
                          </div>
                        </div>
                        <span className="text-sm font-extrabold text-[#0B5D3B] tabular-nums shrink-0">
                          {formatTaka(entry.amount)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Live Shopping List Preview */}
              <div className="rounded-xl bg-white border border-[#E3E9E4] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#14201A]">
                    <ClipboardList className="w-4 h-4 text-[#0B5D3B]" />
                    <span>{bi('কেনাকাটার তালিকা', 'Shopping list')}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate(`/app/shopping-list${messQuery}`)}
                    className="text-xs font-bold text-[#0B5D3B] hover:underline cursor-pointer"
                  >
                    {bi('লিস্ট দেখুন →', 'Open list →')}
                  </button>
                </div>
                {uncheckedShopping.length === 0 ? (
                  <p className="text-xs font-medium text-[#5B6B62]">
                    {bi('এখন লিস্টে কোনো বাকি জিনিস নেই।', 'No pending items on shopping list.')}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {uncheckedShopping.slice(0, 5).map((item) => (
                      <span
                        key={item.id}
                        className="rounded-full bg-[#F7F8F5] border border-[#E3E9E4] px-2.5 py-1 text-xs font-semibold text-[#14201A]"
                      >
                        {item.text}
                        {item.quantityNote ? ` (${item.quantityNote})` : ''}
                      </span>
                    ))}
                    {uncheckedShopping.length > 5 && (
                      <span className="text-xs font-bold text-[#5B6B62] self-center tabular-nums">
                        +{uncheckedShopping.length - 5}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Book / Assign Form (for today/future empty slots or multi-per-day) */}
              {canAddMoreToSelectedDate ? (
                <form
                  onSubmit={handleCreateBooking}
                  noValidate
                  className="rounded-2xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 space-y-3.5"
                >
                  <h3 className="text-sm font-bold text-[#14201A] flex items-center gap-1.5">
                    <CalendarDays className="w-4 h-4 text-[#0B5D3B]" />
                    <span>
                      {isActiveManager
                        ? bi('বাজার বুক / বরাদ্দ দিন', 'Book or assign bazar')
                        : bi('আমি এই দিন বাজার করব', 'Book this day for me')}
                    </span>
                  </h3>

                  {isActiveManager && (
                    <div>
                      <label className="block text-xs font-bold text-[#5B6B62] mb-1.5">
                        {bi('সদস্য নির্বাচন করুন', 'Select member')}
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {activeMembers.map((m) => {
                          const selected = bookMemberId === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              disabled={bookingBusy}
                              onClick={() => setBookMemberId(m.id)}
                              className={`min-h-[38px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                                selected
                                  ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                                  : 'bg-white border-[#E3E9E4] text-[#14201A] hover:bg-[#EAF4EE]'
                              }`}
                            >
                              <span className="truncate max-w-[130px]">{m.name}</span>
                              {m.isOffline && (
                                <span className="opacity-75 text-[10px]">
                                  ({t('common.offline')})
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="booking-note-input"
                      className="block text-xs font-bold text-[#5B6B62] mb-1"
                    >
                      {bi('নোট (ঐচ্ছিক)', 'Note (optional)')}
                    </label>
                    <input
                      id="booking-note-input"
                      type="text"
                      maxLength={BOOKING_CONSTRAINTS.NOTE_MAX}
                      value={bookNote}
                      disabled={bookingBusy}
                      onChange={(e) => setBookNote(e.target.value)}
                      placeholder={bi('যেমন: সকালে মাছ ও সবজি আনব', 'e.g. Morning fish & veg')}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="booking-est-input"
                      className="block text-xs font-bold text-[#5B6B62] mb-1"
                    >
                      {bi('আনুমানিক টাকা (ঐচ্ছিক)', 'Estimated amount (optional)')}
                    </label>
                    <input
                      id="booking-est-input"
                      type="text"
                      inputMode="numeric"
                      value={bookEstRaw}
                      disabled={bookingBusy}
                      onChange={(e) => setBookEstRaw(sanitizeTakaTyping(e.target.value))}
                      placeholder="0"
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-bold text-[#14201A] tabular-nums"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={bookingBusy || !isOnline}
                    className="w-full min-h-[46px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-55 cursor-pointer"
                  >
                    {bookingBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {isActiveManager
                        ? bi('বুকিং নিশ্চিত করুন', 'Confirm booking')
                        : bi('বুক করুন', 'Book now')}
                    </span>
                  </button>
                </form>
              ) : selectedDateBookings.length === 0 ? (
                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-4 py-3 text-xs sm:text-sm font-medium text-[#5B6B62] flex items-center gap-2">
                  <Clock className="w-4 h-4 shrink-0" />
                  <span>
                    {selectedDateYMD < todayYMD
                      ? bi(
                          'অতীতের তারিখে নতুন বুকিং করা যায় না।',
                          'Cannot book past dates.'
                        )
                      : !selectedDateIsFutureOrToday
                        ? bi(
                            'আগামী ৬৫ দিনের পরের তারিখ বুক করা যায় না।',
                            'Cannot book more than 65 days ahead.'
                          )
                        : bi(
                            'এই দিনে ইতিমধ্যে বুকিং আছে।',
                            'This date already has a booking.'
                          )}
                  </span>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Auto-Roster Fill Modal */}
      {autoFillOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="autofill-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !autoFillBusy) setAutoFillOpen(false);
          }}
        >
          <div className="w-full sm:max-w-lg max-h-[88dvh] bg-white rounded-t-2xl sm:rounded-2xl flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3">
              <div>
                <h2 id="autofill-title" className="text-lg font-bold text-[#14201A]">
                  {bi('রোস্টার থেকে বুকিং পূরণ', 'Fill from duty roster')}
                </h2>
                <p className="text-xs font-medium text-[#5B6B62] tabular-nums">
                  {viewedMonthRange.label}
                </p>
              </div>
              <button
                type="button"
                disabled={autoFillBusy}
                onClick={() => setAutoFillOpen(false)}
                aria-label={t('common.close')}
                className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {!autoFillPlan?.dutyConfigured ? (
                <div className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/30 p-4 space-y-3 text-sm text-[#92400E]">
                  <p className="font-bold">
                    {bi(
                      'বাজারের ডিউটি রোস্টার এখনো চালু বা সেট করা হয়নি।',
                      'Bazar duty roster is not configured yet.'
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate(`/app/duty${messQuery}`)}
                    className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold cursor-pointer"
                  >
                    {bi('ডিউটি রোস্টার সেট করুন', 'Set up duty roster')}
                  </button>
                </div>
              ) : autoFillPlan.items.length === 0 ? (
                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 text-sm font-medium text-[#5B6B62]">
                  {bi(
                    'এই মাসের সব বাকি দিন ইতিমধ্যে বুক করা আছে বা কোনো সক্রিয় সদস্য পাওয়া যায়নি।',
                    'All upcoming days in this month are already booked or no eligible active member found.'
                  )}
                </div>
              ) : (
                <>
                  <div className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/20 p-3 text-xs sm:text-sm font-medium text-[#063D27] tabular-nums">
                    {bi(
                      `খালি ${autoFillPlan.items.length} দিন পূরণ হবে। আগে বুক করা ${autoFillPlan.skippedExistingCount} দিন অপরিবর্তিত থাকবে এবং বিদায়ী সদস্য বাদ দেওয়া হয়েছে।`,
                      `Will fill ${autoFillPlan.items.length} open days. ${autoFillPlan.skippedExistingCount} existing bookings remain untouched and left members are skipped.`
                    )}
                  </div>

                  <div className="divide-y divide-[#E3E9E4] rounded-xl border border-[#E3E9E4] overflow-hidden max-h-[42dvh] overflow-y-auto">
                    {autoFillPlan.items.map((item) => (
                      <div
                        key={item.date}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white text-sm"
                      >
                        <span className="font-semibold text-[#5B6B62] tabular-nums">
                          {formatShortDayMonth(item.date)}
                        </span>
                        <span className="font-bold text-[#14201A] truncate">
                          {item.memberName}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {autoFillPlan && autoFillPlan.items.length > 0 && (
              <div className="px-5 py-4 border-t border-[#E3E9E4] flex gap-2.5 bg-white">
                <button
                  type="button"
                  disabled={autoFillBusy || !isOnline}
                  onClick={() => void handleApplyAutoFill()}
                  className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-55 cursor-pointer"
                >
                  {autoFillBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {bi(
                      `${autoFillPlan.items.length} দিন পূরণ করুন`,
                      `Fill ${autoFillPlan.items.length} days`
                    )}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={autoFillBusy}
                  onClick={() => setAutoFillOpen(false)}
                  className="min-h-[46px] px-4 rounded-xl border border-[#E3E9E4] text-sm font-bold cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Direct Add Bazar Sheet from Booking */}
      {bazarSheetConfig && (
        <BazarEntrySheet
          open={bazarSheetConfig.open}
          mess={selectedMess}
          members={members}
          actorUid={user.uid}
          editingEntry={null}
          viewedMonthStart={currentMonthRange.startDate}
          viewedMonthEnd={currentMonthRange.endDate}
          prefillDate={bazarSheetConfig.date}
          prefillMemberId={bazarSheetConfig.memberId}
          prefillNote={bazarSheetConfig.note}
          linkedBookingId={bazarSheetConfig.bookingId}
          onClose={() => setBazarSheetConfig(null)}
          onSaved={() => {
            setBazarSheetConfig(null);
            void loadSecondaryData();
          }}
        />
      )}
    </div>
  );
};
