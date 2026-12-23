import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  Settings,
  ShoppingBasket,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  addDaysYMD,
  formatShortDayMonth,
  getMessMonthRange,
  getMessMonthRangeFromKey,
  getTodayDhakaYMD,
  isValidMonthKey,
  isValidYMD,
  shiftMessMonth,
  type MessMonthRange,
} from '../lib/dateUtils';
import {
  computeBazarSummary,
  filterBazarEntries,
  formatBazarDateGroupLabel,
  formatTaka,
  getBazarSourceLabel,
  groupBazarByDate,
  type BazarEntry,
  type BazarFilter,
} from '../lib/bazarEngine';
import {
  approveBazarEntry,
  fetchBazarForRange,
  rejectBazarEntry,
  subscribeShoppingList,
} from '../lib/bazarService';
import { type BazarBooking } from '../lib/bazarBookingEngine';
import { subscribeMessBookings } from '../lib/bazarBookingService';
import {
  buildMemberLookupById,
  type MessMember,
  type MessWithRole,
} from '../lib/messService';
import { appendAuditLog } from '../lib/auditService';
import { getSafeUiErrorMessage } from '../lib/authErrors';
import { getLockedMonthToast } from '../lib/monthCloseEngine';
import { notifyBazarDecision } from '../lib/notificationService';
import {
  parseVoiceBazarTranscript,
} from '../lib/voiceBazarEngine';
import type { BazarSource } from '../lib/bazarEngine';
import { BazarDetailSheet } from './BazarDetailSheet';
import { BazarEntrySheet } from './BazarEntrySheet';
import { ClosedMonthLockBanner } from './ClosedMonthLockBanner';

interface BazarTabViewProps {
  mess: MessWithRole;
  members: MessMember[];
}

const INITIAL_VISIBLE_DATE_GROUPS = 10;

const FILTER_OPTIONS: { id: BazarFilter; bn: string; en: string }[] = [
  { id: 'all', bn: 'সব', en: 'All' },
  { id: 'fund', bn: 'ফান্ড', en: 'Fund' },
  { id: 'own', bn: 'নিজের পকেট', en: 'Own pocket' },
  { id: 'mine', bn: 'আমার বাজার', en: 'My bazar' },
];

export const BazarTabView: React.FC<BazarTabViewProps> = ({ mess, members }) => {
  const { user, profile } = useAuth();
  const { monthsByKey } = useMess();
  const {
    isOnline,
    outboxItems,
    syncing,
    retryingItemId,
    retryOfflineWrite,
    discardOfflineWrite,
  } = useOfflineSync();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const monthParam = searchParams.get('month');
  const rawMemberParam = searchParams.get('member');
  const memberFilterId = useMemo(() => {
    if (!rawMemberParam) return null;
    if (rawMemberParam === 'me') {
      const mine = user?.uid
        ? members.find((m) => m.uid === user.uid)
        : undefined;
      return mine?.id ?? user?.uid ?? null;
    }
    return rawMemberParam;
  }, [rawMemberParam, members, user?.uid]);

  const todayYMD = getTodayDhakaYMD();
  const currentMonthRange = useMemo(
    () => getMessMonthRange(todayYMD, mess.monthStartDay),
    [todayYMD, mess.monthStartDay]
  );

  const [monthRange, setMonthRange] = useState<MessMonthRange>(() =>
    isValidMonthKey(monthParam)
      ? getMessMonthRangeFromKey(monthParam, mess.monthStartDay)
      : currentMonthRange
  );
  const [entries, setEntries] = useState<BazarEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [shoppingUnchecked, setShoppingUnchecked] = useState<number>(0);
  const [shoppingTotal, setShoppingTotal] = useState<number>(0);

  const [activeFilter, setActiveFilter] = useState<BazarFilter>('all');
  const [visibleGroups, setVisibleGroups] = useState<number>(
    INITIAL_VISIBLE_DATE_GROUPS
  );

  const [entrySheetOpen, setEntrySheetOpen] = useState<boolean>(false);
  const [editingEntry, setEditingEntry] = useState<BazarEntry | null>(null);
  const [detailEntry, setDetailEntry] = useState<BazarEntry | null>(null);
  const [pendingBusyId, setPendingBusyId] = useState<string | null>(null);
  const [bookings, setBookings] = useState<BazarBooking[]>([]);
  const [actionPrefill, setActionPrefill] = useState<{
    date: string | null;
    memberId: string | null;
    bookingId: string | null;
    amount?: string | null;
    items?: string | null;
    source?: BazarSource | null;
    banner?: string | null;
  } | null>(null);

  const [voiceModalOpen, setVoiceModalOpen] = useState<boolean>(false);
  const [voiceListening, setVoiceListening] = useState<boolean>(false);
  const [voiceTranscript, setVoiceTranscript] = useState<string>('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = React.useRef<{
    stop: () => void;
    abort: () => void;
  } | null>(null);

  const actionParam = searchParams.get('action');
  const prefillDateParam = searchParams.get('date');
  const prefillMemberParam = searchParams.get('memberId');
  const prefillBookingIdParam = searchParams.get('bookingId');

  // Reset viewed month whenever mess, monthStartDay, or ?month param changes
  useEffect(() => {
    if (isValidMonthKey(monthParam)) {
      setMonthRange(getMessMonthRangeFromKey(monthParam, mess.monthStartDay));
    } else {
      setMonthRange(getMessMonthRange(todayYMD, mess.monthStartDay));
    }
    setActiveFilter('all');
    setVisibleGroups(INITIAL_VISIBLE_DATE_GROUPS);
  }, [mess.id, mess.monthStartDay, todayYMD, monthParam]);

  const loadMonthData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const list = await fetchBazarForRange(
        mess.id,
        monthRange.startDate,
        monthRange.endDate
      );
      setEntries(list);
    } catch (err) {
      console.error('Failed to load bazar entries:', err);
      setLoadError(
        bi(
          'বাজারের তথ্য লোড করা যায়নি। আবার চেষ্টা করুন।',
          'Could not load bazar entries. Please try again.'
        )
      );
    } finally {
      setLoading(false);
    }
  }, [mess.id, monthRange.startDate, monthRange.endDate, bi]);

  useEffect(() => {
    void loadMonthData();
  }, [loadMonthData]);

  // Reload once offline bazar items finish syncing
  const queuedBazarForMonth = useMemo(
    () =>
      outboxItems.filter(
        (item) =>
          item.kind === 'bazar_create' &&
          item.messId === mess.id &&
          item.date >= monthRange.startDate &&
          item.date <= monthRange.endDate
      ),
    [outboxItems, mess.id, monthRange.startDate, monthRange.endDate]
  );

  const prevQueueCountRef = React.useRef(queuedBazarForMonth.length);
  useEffect(() => {
    if (prevQueueCountRef.current > queuedBazarForMonth.length && isOnline) {
      void loadMonthData();
    }
    prevQueueCountRef.current = queuedBazarForMonth.length;
  }, [queuedBazarForMonth.length, isOnline, loadMonthData]);

  useEffect(() => {
    const unsub = subscribeShoppingList(
      mess.id,
      (items) => {
        setShoppingTotal(items.length);
        setShoppingUnchecked(items.filter((i) => !i.done).length);
      },
      () => {}
    );
    return () => unsub();
  }, [mess.id]);

  useEffect(() => {
    const unsub = subscribeMessBookings(
      mess.id,
      (list) => setBookings(list),
      () => {}
    );
    return () => unsub();
  }, [mess.id]);

  // Deep-link ?action=add&memberId=...&date=...&bookingId=... support
  useEffect(() => {
    if (actionParam !== 'add' || mess.myStatus !== 'active') return;
    setEditingEntry(null);
    setActionPrefill({
      date: prefillDateParam && isValidYMD(prefillDateParam) ? prefillDateParam : null,
      memberId: prefillMemberParam ?? null,
      bookingId: prefillBookingIdParam ?? null,
    });
    setEntrySheetOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete('action');
    next.delete('date');
    next.delete('memberId');
    next.delete('bookingId');
    setSearchParams(next, { replace: true });
  }, [
    actionParam,
    mess.myStatus,
    prefillDateParam,
    prefillMemberParam,
    prefillBookingIdParam,
    searchParams,
    setSearchParams,
  ]);

  const memberById = useMemo(() => buildMemberLookupById(members), [members]);

  const isActiveMember = mess.myStatus === 'active';
  const isActiveManager = mess.myRole === 'manager' && isActiveMember;
  const canManageBazar = isActiveManager || (isActiveMember && mess.myIsHelper);
  const messQuery = '';

  const isCurrentMonth = monthRange.startDate === currentMonthRange.startDate;
  const isFutureMonth = monthRange.startDate > currentMonthRange.startDate;

  const closedMonthRecord = useMemo(() => {
    const rec = monthsByKey.get(monthRange.monthKey);
    return rec && rec.status === 'closed' ? rec : null;
  }, [monthsByKey, monthRange.monthKey]);
  const isMonthClosed = Boolean(closedMonthRecord);

  // Top summary band ALWAYS uses unfiltered month entries (approved only)
  const summary = useMemo(() => computeBazarSummary(entries), [entries]);

  const pendingEntries = useMemo(
    () =>
      entries
        .filter((e) => e.status === 'pending')
        .sort((a, b) => {
          if (b.date !== a.date) return b.date.localeCompare(a.date);
          return (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0);
        }),
    [entries]
  );

  const myMemberObj = useMemo(
    () => (user?.uid ? memberById.get(user.uid) ?? null : null),
    [memberById, user?.uid]
  );

  const filteredMemberObj = memberFilterId ? memberById.get(memberFilterId) ?? null : null;

  const filteredEntries = useMemo(() => {
    let base: BazarEntry[];
    if (activeFilter === 'mine') {
      const uid = user?.uid ?? null;
      const prevId = myMemberObj?.previousMemberId ?? null;
      base = uid
        ? entries.filter((e) => e.memberId === uid || (prevId ? e.memberId === prevId : false))
        : [];
    } else {
      base = filterBazarEntries(entries, activeFilter, user?.uid ?? null);
    }
    if (!memberFilterId) return base;
    const matchIds = new Set<string>([memberFilterId]);
    if (filteredMemberObj) {
      matchIds.add(filteredMemberObj.id);
      if (filteredMemberObj.previousMemberId) {
        matchIds.add(filteredMemberObj.previousMemberId);
      }
    }
    return base.filter((e) => matchIds.has(e.memberId));
  }, [entries, activeFilter, user?.uid, myMemberObj, memberFilterId, filteredMemberObj]);

  const clearMemberFilter = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('member');
    setSearchParams(next, { replace: true });
  };

  const dateGroups = useMemo(
    () => groupBazarByDate(filteredEntries),
    [filteredEntries]
  );

  const visibleDateGroups = dateGroups.slice(0, visibleGroups);
  const hasMoreGroups = dateGroups.length > visibleGroups;

  const handleShiftMonth = (delta: number) => {
    setMonthRange((prev) =>
      shiftMessMonth(prev.startDate, mess.monthStartDay, delta)
    );
    setVisibleGroups(INITIAL_VISIBLE_DATE_GROUPS);
  };

  const handleJumpCurrentMonth = () => {
    setMonthRange(currentMonthRange);
    setVisibleGroups(INITIAL_VISIBLE_DATE_GROUPS);
  };

  const handleOpenAdd = () => {
    if (isMonthClosed) {
      showToast(getLockedMonthToast(lang));
      return;
    }
    setActionPrefill(null);
    setEditingEntry(null);
    setEntrySheetOpen(true);
  };

  const handleOpenEdit = (entry: BazarEntry) => {
    if (isMonthClosed) {
      showToast(getLockedMonthToast(lang));
      return;
    }
    setActionPrefill(null);
    setEditingEntry(entry);
    setEntrySheetOpen(true);
  };

  const handleSaved = (savedDate: string) => {
    // If entry was saved into a different mess-month, jump there or reload current
    if (savedDate < monthRange.startDate || savedDate > monthRange.endDate) {
      setMonthRange(getMessMonthRange(savedDate, mess.monthStartDay));
    } else {
      void loadMonthData();
    }
  };

  const handleQuickApprove = async (entry: BazarEntry) => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    if (isMonthClosed) {
      showToast(getLockedMonthToast(lang));
      return;
    }
    if (!user || !canManageBazar || pendingBusyId) return;
    setPendingBusyId(entry.id);
    const auditRole: 'manager' | 'member' = isActiveManager ? 'manager' : 'member';
    const helperPrefix = !isActiveManager ? '[সহকারী] ' : '';
    try {
      await approveBazarEntry({
        messId: mess.id,
        entryId: entry.id,
        managerUid: user.uid,
        actorName: profile?.name || user.displayName || 'ম্যানেজার',
      });
      const shopper = memberById.get(entry.memberId);
      const shopperName = shopper?.name ?? 'সদস্য';
      void appendAuditLog(mess.id, {
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || 'ম্যানেজার',
        actorRole: auditRole,
        type: 'bazar',
        monthKey: monthRange.monthKey,
        memberId: entry.memberId,
        text: `${helperPrefix}${shopperName}-এর ${formatTaka(entry.amount)} বাজার অনুমোদন করেছেন`,
        before: 'অপেক্ষমাণ',
        after: 'অনুমোদিত',
      });
      void notifyBazarDecision({
        messId: mess.id,
        recipientUid: shopper?.uid,
        actorUid: user.uid,
        approved: true,
        amount: entry.amount,
        items: entry.items,
        entryId: entry.id,
      });
      showToast(bi('বাজার অনুমোদন হয়েছে ✓', 'Bazar approved ✓'));
      await loadMonthData();
    } catch (err) {
      console.error('Quick approve failed:', err);
      showToast(bi('অনুমোদন করা যায়নি। আবার চেষ্টা করুন।', 'Could not approve. Please try again.'));
    } finally {
      setPendingBusyId(null);
    }
  };

  const handleQuickReject = async (entry: BazarEntry) => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    if (isMonthClosed) {
      showToast(getLockedMonthToast(lang));
      return;
    }
    if (!user || !canManageBazar || pendingBusyId) return;
    setPendingBusyId(entry.id);
    const auditRole: 'manager' | 'member' = isActiveManager ? 'manager' : 'member';
    const helperPrefix = !isActiveManager ? '[সহকারী] ' : '';
    try {
      await rejectBazarEntry({
        messId: mess.id,
        entryId: entry.id,
        managerUid: user.uid,
        actorName: profile?.name || user.displayName || 'ম্যানেজার',
        messName: mess.name,
        members,
      });
      const shopper = memberById.get(entry.memberId);
      const shopperName = shopper?.name ?? 'সদস্য';
      void appendAuditLog(mess.id, {
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || 'ম্যানেজার',
        actorRole: auditRole,
        type: 'bazar',
        monthKey: monthRange.monthKey,
        memberId: entry.memberId,
        text: `${helperPrefix}${shopperName}-এর ${formatTaka(entry.amount)} বাজার বাতিল করেছেন`,
        before: 'অপেক্ষমাণ',
        after: 'বাতিল',
      });
      void notifyBazarDecision({
        messId: mess.id,
        recipientUid: shopper?.uid,
        actorUid: user.uid,
        approved: false,
        amount: entry.amount,
        items: entry.items,
        entryId: entry.id,
      });
      showToast(bi('বাজার বাতিল করা হয়েছে', 'Bazar cancelled'));
      await loadMonthData();
    } catch (err) {
      console.error('Quick reject failed:', err);
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('বাতিল করা যায়নি। আবার চেষ্টা করুন।', 'Could not cancel. Please try again.'),
          lang
        ),
        'error'
      );
    } finally {
      setPendingBusyId(null);
    }
  };

  const tomorrowYMD = addDaysYMD(todayYMD, 1);
  const nextUpcomingBooking = useMemo(() => {
    const active = bookings
      .filter((b) => b.status === 'booked' && b.date >= todayYMD)
      .sort((a, b) => a.date.localeCompare(b.date));
    return active[0] ?? null;
  }, [bookings, todayYMD]);

  const shoppingBadgeLabel =
    shoppingTotal === 0
      ? bi('লিস্ট খালি', 'List empty')
      : shoppingUnchecked === 0
        ? bi('সব কেনা হয়েছে', 'All bought')
        : bi(`${shoppingUnchecked}টি বাকি`, `${shoppingUnchecked} remaining`);

  return (
    <div className="space-y-5">
      {/* 1. Month Header Bar */}
      <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft px-3 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            aria-label={bi('আগের মাস', 'Previous month')}
            onClick={() => handleShiftMonth(-1)}
            className="w-11 h-11 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <div className="min-w-0 px-1">
            <h1 className="text-base sm:text-lg font-bold text-[#14201A] truncate tabular-nums">
              {monthRange.label}
            </h1>
          </div>

          <button
            type="button"
            aria-label={bi('পরের মাস', 'Next month')}
            onClick={() => handleShiftMonth(1)}
            className="w-11 h-11 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-xl bg-[#F7F8F5] dark:bg-[#1C2D24] border border-[#E3E9E4] dark:border-[#24372D] px-3 py-1.5 text-xs font-bold text-[#5B6B62] dark:text-[#A7B8AE] tabular-nums whitespace-nowrap">
            <span>{bi('মোট এন্ট্রি', 'Entries')}:</span>
            <span className="text-[#14201A] dark:text-[#EDF3EF]">{entries.length}</span>
            {summary.pendingCount > 0 && (
              <span className="text-[#D97706]">· {summary.pendingCount} {bi('বাকি', 'pending')}</span>
            )}
          </span>

          {!isCurrentMonth && (
            <button
              type="button"
              onClick={handleJumpCurrentMonth}
              className="min-h-[40px] px-3 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] hover:bg-[#DCECE3] text-xs font-bold whitespace-nowrap transition-colors cursor-pointer"
            >
              {bi('এই মাস', 'This month')}
            </button>
          )}

          {isActiveManager && (
            <button
              type="button"
              aria-label={bi('বাজার সেটিংস', 'Bazar settings')}
              onClick={() => navigate(`/app/bazar-settings${messQuery}`)}
              className="w-11 h-11 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] hover:text-[#0B5D3B] flex items-center justify-center transition-colors cursor-pointer"
            >
              <Settings className="w-5 h-5" />
            </button>
          )}
        </div>
      </section>

      {/* Closed Month Lock Banner */}
      {closedMonthRecord && (
        <ClosedMonthLockBanner record={closedMonthRecord} />
      )}

      {/* Two-Column Desktop Layout: Left summary/actions | Right ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-4 space-y-5 min-w-0 lg:sticky lg:top-[calc(var(--env-bar-height)+84px)]">
      {/* 2. Split Deep-Green Summary Band (Never altered by filter chips) */}
      <section className="rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white shadow-soft overflow-hidden">
        <div className="p-5 sm:p-6 flex flex-col sm:flex-row lg:flex-col sm:items-center lg:items-stretch justify-between gap-4">
          <div>
            <div className="text-xs sm:text-sm font-semibold text-white/80">
              {isCurrentMonth
                ? bi('এই মাসের মোট বাজার', 'Total bazar this month')
                : bi('মাসের মোট বাজার', 'Monthly total bazar')}
            </div>
            <div className="mt-1 text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums">
              {loading && entries.length === 0 ? '—' : formatTaka(summary.totalAmount)}
            </div>
          </div>

          <div className="sm:text-right lg:text-left border-t sm:border-t-0 lg:border-t sm:border-l lg:border-l-0 border-white/15 pt-3.5 sm:pt-0 lg:pt-3.5 sm:pl-5 lg:pl-0 space-y-1.5 text-sm font-semibold tabular-nums">
            <div className="flex sm:justify-end lg:justify-between items-center justify-between gap-4">
              <span className="text-white/75">{bi('ফান্ড থেকে:', 'From Fund:')}</span>
              <span className="text-white font-bold">
                {loading && entries.length === 0 ? '—' : formatTaka(summary.fundAmount)}
              </span>
            </div>
            <div className="flex sm:justify-end lg:justify-between items-center justify-between gap-4">
              <span className="text-white/75">{bi('নিজের পকেট থেকে:', 'Own pocket:')}</span>
              <span className="text-[#FDBA74] font-bold">
                {loading && entries.length === 0 ? '—' : formatTaka(summary.ownAmount)}
              </span>
            </div>
          </div>
        </div>

        {summary.pendingCount > 0 && (
          <div className="px-5 py-2.5 bg-[#D97706] text-white text-xs sm:text-sm font-bold flex items-center gap-2 tabular-nums">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {bi(
                `${summary.pendingCount}টি অনুমোদনের অপেক্ষায় (${formatTaka(summary.pendingAmount)}) — হিসাবে ধরা হয়নি`,
                `${summary.pendingCount} awaiting approval (${formatTaka(summary.pendingAmount)}) — not counted yet`
              )}
            </span>
          </div>
        )}
      </section>

      {/* Queued Offline Bazar Items (Honest pending-sync card) */}
      {queuedBazarForMonth.length > 0 && (
        <section className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/35 shadow-soft overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#D97706]/25 flex items-center justify-between text-xs font-bold text-[#92400E]">
            <span>
              {bi(
                `অফলাইনে সেভ করা বাজার (${queuedBazarForMonth.length})`,
                `Saved offline (${queuedBazarForMonth.length})`
              )}
            </span>
            <span>{bi('নেট এলে sync হবে', 'Will sync online')}</span>
          </div>
          <div className="divide-y divide-[#D97706]/15">
            {queuedBazarForMonth.map((qItem) =>
              qItem.kind === 'bazar_create' ? (
                <div
                  key={qItem.id}
                  className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-white/75"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-[#14201A] truncate">
                      {qItem.items}
                    </div>
                    <div className="text-xs text-[#5B6B62] tabular-nums">
                      {qItem.memberName} · {formatShortDayMonth(qItem.date)}
                    </div>
                    {qItem.syncStatus === 'failed' && qItem.lastError && (
                      <div className="mt-0.5 text-[11px] font-semibold text-[#DC2626] truncate">
                        {qItem.lastError}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <div className="text-sm font-extrabold text-[#B45309] tabular-nums">
                        {formatTaka(qItem.amount)}
                      </div>
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                          qItem.syncStatus === 'failed'
                            ? 'bg-[#FEF2F2] text-[#DC2626]'
                            : 'bg-[#FFFBEB] text-[#92400E] border border-[#D97706]/25'
                        }`}
                      >
                        {qItem.syncStatus === 'failed'
                          ? t('offline.statusFailed')
                          : t('offline.statusPending')}
                      </span>
                    </div>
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
              ) : null
            )}
          </div>
        </section>
      )}

      {/* 3. Prominent Orange Add Bazar Button + Voice Mic Button */}
      {isActiveMember && !isFutureMonth && (
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-disabled={isMonthClosed}
            onClick={handleOpenAdd}
            className={`flex-1 min-h-[52px] px-5 rounded-xl font-bold text-base shadow-soft inline-flex items-center justify-center gap-2 transition-colors ${
              isMonthClosed
                ? 'bg-[#E3E9E4] text-[#5B6B62] cursor-not-allowed'
                : 'bg-[#F97316] hover:bg-[#EA580C] text-white cursor-pointer'
            }`}
          >
            {isMonthClosed ? (
              <Lock className="w-4 h-4" />
            ) : (
              <Plus className="w-5 h-5" strokeWidth={2.5} />
            )}
            <span>{bi('বাজার যোগ করুন', 'Add bazar')}</span>
          </button>

          <button
            type="button"
            aria-disabled={isMonthClosed}
            aria-label={bi('ভয়েসে বাজার যোগ করুন', 'Add bazar by voice')}
            onClick={() => {
              if (isMonthClosed) {
                showToast(getLockedMonthToast(lang), 'error');
                return;
              }
              setVoiceModalOpen(true);
              setVoiceTranscript('');
              setVoiceError(null);
              const win = window as unknown as {
                SpeechRecognition?: new () => {
                  lang: string;
                  continuous: boolean;
                  interimResults: boolean;
                  maxAlternatives: number;
                  onresult: ((ev: {
                    results: ArrayLike<{
                      isFinal: boolean;
                      0: { transcript: string };
                    }>;
                  }) => void) | null;
                  onerror: ((ev: { error: string }) => void) | null;
                  onend: (() => void) | null;
                  start: () => void;
                  stop: () => void;
                  abort: () => void;
                };
                webkitSpeechRecognition?: new () => {
                  lang: string;
                  continuous: boolean;
                  interimResults: boolean;
                  maxAlternatives: number;
                  onresult: ((ev: {
                    results: ArrayLike<{
                      isFinal: boolean;
                      0: { transcript: string };
                    }>;
                  }) => void) | null;
                  onerror: ((ev: { error: string }) => void) | null;
                  onend: (() => void) | null;
                  start: () => void;
                  stop: () => void;
                  abort: () => void;
                };
              };
              const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
              if (!SpeechCtor) {
                setVoiceListening(false);
                setVoiceError(
                  bi(
                    'আপনার ব্রাউজারে বাংলা ভয়েস ইনপুট সমর্থিত নয়। নিচের বাটনে চাপ দিয়ে ম্যানুয়ালি যোগ করুন।',
                    'Voice input is not supported in this browser. Tap below to enter manually.'
                  )
                );
                return;
              }
              try {
                recognitionRef.current?.abort();
                const rec = new SpeechCtor();
                rec.lang = 'bn-BD';
                rec.continuous = false;
                rec.interimResults = true;
                rec.maxAlternatives = 1;
                recognitionRef.current = rec;
                let latest = '';
                rec.onresult = (ev) => {
                  let text = '';
                  for (let i = 0; i < ev.results.length; i += 1) {
                    text += ev.results[i][0]?.transcript ?? '';
                  }
                  latest = text.trim();
                  setVoiceTranscript(latest);
                };
                rec.onerror = (ev) => {
                  setVoiceListening(false);
                  if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
                    setVoiceError(
                      bi(
                        'মাইক্রোফোনের অনুমতি দেওয়া হয়নি। ব্রাউজার সেটিংস থেকে অনুমতি দিন অথবা ম্যানুয়ালি যোগ করুন।',
                        'Microphone permission denied. Allow mic in browser settings or add manually.'
                      )
                    );
                  } else if (ev.error === 'no-speech') {
                    setVoiceError(
                      bi(
                        'কোনো কথা শোনা যায়নি। আবার চেষ্টা করুন অথবা ম্যানুয়ালি যোগ করুন।',
                        'No speech detected. Try again or add manually.'
                      )
                    );
                  } else if (ev.error === 'network') {
                    setVoiceError(
                      bi(
                        'ভয়েস শনাক্ত করতে ইন্টারনেট সংযোগ প্রয়োজন। ম্যানুয়ালি যোগ করুন।',
                        'Internet connection is required for voice input. Add manually.'
                      )
                    );
                  } else {
                    setVoiceError(
                      bi(
                        'ভয়েস পড়া যায়নি। আবার চেষ্টা করুন অথবা ম্যানুয়ালি যোগ করুন।',
                        'Could not capture voice. Try again or add manually.'
                      )
                    );
                  }
                };
                rec.onend = () => {
                  setVoiceListening(false);
                  recognitionRef.current = null;
                  if (latest) {
                    const parsed = parseVoiceBazarTranscript(
                      latest,
                      members.filter((m) => m.status === 'active').map((m) => ({ id: m.id, name: m.name })),
                      todayYMD
                    );
                    setVoiceModalOpen(false);
                    setEditingEntry(null);
                    setActionPrefill({
                      date: parsed.date,
                      memberId: parsed.memberId,
                      bookingId: null,
                      amount: parsed.amount !== null ? String(parsed.amount) : '',
                      items: parsed.items,
                      source: parsed.source,
                      banner:
                        parsed.amount === null
                          ? bi(
                              `ভয়েস খসড়া: "${parsed.rawTranscript}" — টাকার পরিমাণ পড়া যায়নি, ম্যানুয়ালি লিখুন।`,
                              `Voice draft: "${parsed.rawTranscript}" — amount not detected, fill manually.`
                            )
                          : bi(
                              `ভয়েস খসড়া: "${parsed.rawTranscript}" — যাচাই করে সেভ করুন।`,
                              `Voice draft: "${parsed.rawTranscript}" — verify before saving.`
                            ),
                    });
                    setEntrySheetOpen(true);
                  }
                };
                setVoiceListening(true);
                rec.start();
              } catch {
                setVoiceListening(false);
                setVoiceError(
                  bi(
                    'ভয়েস চালু করা যায়নি। ম্যানুয়ালি যোগ করুন।',
                    'Could not start voice input. Add manually.'
                  )
                );
              }
            }}
            className={`w-[52px] h-[52px] shrink-0 rounded-xl shadow-soft flex items-center justify-center transition-colors ${
              isMonthClosed
                ? 'bg-[#E3E9E4] text-[#5B6B62] cursor-not-allowed'
                : 'bg-[#F97316] hover:bg-[#EA580C] text-white cursor-pointer'
            }`}
          >
            <Mic className="w-5 h-5" />
          </button>
        </div>
      )}

      {isActiveMember && isFutureMonth && (
        <div className="rounded-xl bg-white border border-[#E3E9E4] px-4 py-3 text-sm font-medium text-[#5B6B62]">
          {bi('ভবিষ্যতের মাসে বাজার যোগ করা যাবে না।', 'Cannot add bazar in a future month.')}
        </div>
      )}

      {/* 3b. আগামী বাজার Strip + Booking Calendar Entry */}
      <button
        type="button"
        onClick={() => navigate(`/app/bazar-booking${messQuery}`)}
        className="w-full rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/45 shadow-soft px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
            <CalendarDays className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#5B6B62]">
              {bi('আগামী বাজার', 'Upcoming bazar')}
            </div>
            {nextUpcomingBooking ? (
              <div className="text-sm font-bold text-[#14201A] truncate tabular-nums">
                {memberById.get(nextUpcomingBooking.memberId)?.name ??
                  bi('সদস্য', 'Member')}{' '}
                ·{' '}
                {nextUpcomingBooking.date === todayYMD
                  ? bi('আজ', 'Today')
                  : nextUpcomingBooking.date === tomorrowYMD
                    ? bi('আগামীকাল', 'Tomorrow')
                    : formatShortDayMonth(nextUpcomingBooking.date)}
              </div>
            ) : (
              <div className="text-sm font-semibold text-[#C2410C] leading-snug">
                {bi('এখনো কেউ বুক করেনি — বুক করুন', 'No booking yet — book a day')}
              </div>
            )}
          </div>
        </div>
        <span className="text-xs font-bold text-[#0B5D3B] inline-flex items-center gap-0.5 whitespace-nowrap shrink-0">
          <span>{bi('বুকিং', 'Calendar')}</span>
          <ChevronRight className="w-4 h-4" />
        </span>
      </button>

      {/* 4. Manager / Helper Pending Approvals Card */}
      {canManageBazar && pendingEntries.length > 0 && (
        <section className="rounded-2xl bg-[#FFFBEB] border-2 border-[#D97706]/40 shadow-soft overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#D97706]/25 flex items-center justify-between gap-2">
            <h2 className="text-sm sm:text-base font-bold text-[#92400E] tabular-nums">
              {bi(
                `অনুমোদনের অপেক্ষায় (${pendingEntries.length})`,
                `Awaiting approval (${pendingEntries.length})`
              )}
            </h2>
            <span className="text-xs font-bold text-[#B45309] tabular-nums">
              {formatTaka(summary.pendingAmount)}
            </span>
          </div>

          <div className="divide-y divide-[#D97706]/20">
            {pendingEntries.map((entry) => {
              const shopper = memberById.get(entry.memberId);
              const isBusy = pendingBusyId === entry.id;
              return (
                <div key={entry.id} className="p-4 space-y-3 bg-white/75">
                  <button
                    type="button"
                    onClick={() => setDetailEntry(entry)}
                    className="w-full text-left flex items-start justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[#5B6B62]">
                        <span className="text-[#14201A] font-bold">
                          {shopper?.name ?? bi('সদস্য', 'Member')}
                        </span>
                        <span>·</span>
                        <span className="tabular-nums">
                          {formatShortDayMonth(entry.date)}
                        </span>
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
                      </div>
                      <p className="mt-1 text-sm font-medium text-[#14201A] line-clamp-2 break-words">
                        {entry.items}
                      </p>
                    </div>
                    <div className="text-base font-extrabold text-[#B45309] tabular-nums shrink-0">
                      {formatTaka(entry.amount)}
                    </div>
                  </button>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-disabled={isMonthClosed}
                      onClick={() => void handleQuickApprove(entry)}
                      className={`flex-1 min-h-[44px] px-3.5 rounded-xl font-bold text-sm inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 ${
                        isMonthClosed
                          ? 'bg-[#E3E9E4] text-[#5B6B62] cursor-not-allowed'
                          : 'bg-[#0B5D3B] hover:bg-[#063D27] text-white cursor-pointer'
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : isMonthClosed ? (
                        <Lock className="w-4 h-4" />
                      ) : (
                        <Check className="w-4 h-4" />
                      )}
                      <span>{bi('অনুমোদন করুন', 'Approve')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-disabled={isMonthClosed}
                      onClick={() => void handleQuickReject(entry)}
                      className={`min-h-[44px] px-4 rounded-xl border font-bold text-sm inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 ${
                        isMonthClosed
                          ? 'border-[#E3E9E4] bg-[#F7F8F5] text-[#5B6B62] cursor-not-allowed'
                          : 'border-[#DC2626]/30 bg-white hover:bg-[#FEF2F2] text-[#DC2626] cursor-pointer'
                      }`}
                    >
                      {isMonthClosed ? (
                        <Lock className="w-4 h-4" />
                      ) : (
                        <X className="w-4 h-4" />
                      )}
                      <span>{bi('বাতিল করুন', 'Reject')}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

        </div>

        {/* Right Column: Filter Chips + Ledger */}
        <div className="lg:col-span-8 space-y-4 min-w-0">
      {/* 5. Filter Chips */}
      <div
        role="tablist"
        aria-label={bi('বাজার ফিল্টার', 'Bazar filter')}
        className="flex items-center gap-2 overflow-x-auto pb-1 pr-7 -mx-1 px-1 no-scrollbar scroll-fade-x"
      >
        {FILTER_OPTIONS.map((opt) => {
          const active = activeFilter === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setActiveFilter(opt.id);
                setVisibleGroups(INITIAL_VISIBLE_DATE_GROUPS);
              }}
              className={`min-h-[40px] px-4 rounded-full text-sm font-bold whitespace-nowrap transition-colors shrink-0 cursor-pointer ${
                active
                  ? 'bg-[#0B5D3B] text-white'
                  : 'bg-white border border-[#E3E9E4] text-[#5B6B62] hover:bg-[#EAF4EE] hover:text-[#0B5D3B]'
              }`}
            >
              {bi(opt.bn, opt.en)}
            </button>
          );
        })}
      </div>

      {/* Optional Active Member Filter Pill (from হিসাব detail quick link) */}
      {memberFilterId && (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#FFF7ED] border border-[#F97316]/25 px-4 py-2.5">
          <span className="text-sm font-bold text-[#C2410C] truncate">
            {bi('ফিল্টার', 'Filter')}: {filteredMemberObj?.name ?? bi('সদস্য', 'Member')}
          </span>
          <button
            type="button"
            onClick={clearMemberFilter}
            className="min-h-[40px] px-3.5 rounded-xl bg-white border border-[#F97316]/25 text-xs font-bold text-[#C2410C] hover:bg-[#FFF7ED] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>{t('common.viewAll')}</span>
          </button>
        </div>
      )}

      {/* 6. Date-Grouped Bazar Entry Ledger */}
      {loadError ? (
        <section className="rounded-2xl bg-white border border-[#E3E9E4] p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-[#DC2626]">{loadError}</p>
          <button
            type="button"
            onClick={() => void loadMonthData()}
            className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] text-white text-sm font-bold cursor-pointer"
          >
            {t('common.retry')}
          </button>
        </section>
      ) : loading ? (
        <div className="space-y-3 animate-pulse">
          <div className="h-24 rounded-2xl bg-white border border-[#E3E9E4]" />
          <div className="h-24 rounded-2xl bg-white border border-[#E3E9E4]" />
        </div>
      ) : dateGroups.length === 0 ? (
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-8 text-center flex flex-col items-center">
          <div className="w-14 h-14 rounded-2xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center mb-4">
            <ShoppingBasket className="w-7 h-7" strokeWidth={1.9} />
          </div>
          <p className="text-base font-bold text-[#14201A]">
            {entries.length === 0
              ? bi('এই মাসে এখনো বাজার যোগ করা হয়নি।', 'No bazar entries added this month yet.')
              : bi('এই ফিল্টারে কোনো বাজার পাওয়া যায়নি।', 'No bazar entries match this filter.')}
          </p>
          {entries.length === 0 && isActiveMember && !isFutureMonth && !isMonthClosed && (
            <button
              type="button"
              onClick={handleOpenAdd}
              className="mt-4 min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{bi('প্রথম বাজার যোগ করুন', 'Add first bazar')}</span>
            </button>
          )}
        </section>
      ) : (
        <div className="space-y-4">
          {visibleDateGroups.map((group) => (
            <section
              key={group.date}
              className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden"
            >
              {/* Date Group Header */}
              <div className="px-4 sm:px-5 py-3 bg-[#F7F8F5] border-b border-[#E3E9E4] flex items-center justify-between gap-3">
                <h3 className="text-xs sm:text-sm font-bold text-[#14201A] tabular-nums">
                  {formatBazarDateGroupLabel(group.date, todayYMD, lang)}
                </h3>
                <span className="text-xs sm:text-sm font-extrabold text-[#0B5D3B] tabular-nums">
                  {formatTaka(group.dayTotal)}
                </span>
              </div>

              {/* Entries in Date Group */}
              <div className="divide-y divide-[#E3E9E4]">
                {group.entries.map((entry) => {
                  const shopper = memberById.get(entry.memberId);
                  const shopperName = shopper?.name ?? bi('অজানা সদস্য', 'Unknown member');
                  const initial =
                    shopperName.trim().slice(0, 1).toUpperCase() || 'স';
                  const isCancelled =
                    entry.status === 'void' || entry.status === 'rejected';
                  const isPending = entry.status === 'pending';

                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => setDetailEntry(entry)}
                      className={`w-full px-4 sm:px-5 py-3.5 text-left flex items-start justify-between gap-3 hover:bg-[#F7F8F5] transition-colors cursor-pointer ${
                        isCancelled ? 'opacity-65' : ''
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        {shopper?.photoURL ? (
                          <img
                            src={shopper.photoURL}
                            alt={shopperName}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-full object-cover border border-[#E3E9E4] shrink-0 mt-0.5"
                          />
                        ) : (
                          <span className="w-10 h-10 rounded-full bg-[#EAF4EE] text-[#0B5D3B] font-bold text-sm flex items-center justify-center shrink-0 mt-0.5">
                            {initial}
                          </span>
                        )}

                        <div className="min-w-0">
                          <div
                            className={`text-sm sm:text-[15px] font-bold text-[#14201A] line-clamp-2 break-words ${
                              isCancelled ? 'line-through' : ''
                            }`}
                          >
                            {entry.items}
                          </div>

                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold">
                            <span className="text-[#5B6B62] truncate max-w-[140px]">
                              {shopperName}
                            </span>

                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                entry.source === 'fund'
                                  ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                                  : 'bg-[#FFF7ED] text-[#C2410C]'
                              }`}
                            >
                              {getBazarSourceLabel(entry.source, 'short', lang)}
                            </span>

                            {entry.receiptUrl && (
                              <span
                                title={bi('রসিদের ছবি সংযুক্ত', 'Receipt attached')}
                                className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2 py-0.5 text-[11px] font-bold inline-flex items-center gap-1"
                              >
                                <Receipt className="w-3 h-3" />
                                <span>{bi('রসিদ', 'Receipt')}</span>
                              </span>
                            )}

                            {isPending && (
                              <span className="rounded-full bg-[#FFFBEB] text-[#B45309] border border-[#D97706]/30 px-2 py-0.5 text-[11px] font-bold">
                                {bi('অপেক্ষমাণ', 'Pending')}
                              </span>
                            )}

                            {isCancelled && (
                              <span className="rounded-full bg-[#FEF2F2] text-[#DC2626] px-2 py-0.5 text-[11px] font-bold">
                                {bi('বাতিল', 'Voided')}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div
                          className={`text-base sm:text-lg font-extrabold tabular-nums ${
                            isCancelled
                              ? 'text-[#5B6B62] line-through'
                              : isPending
                                ? 'text-[#B45309]'
                                : 'text-[#14201A]'
                          }`}
                        >
                          {formatTaka(entry.amount)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          {hasMoreGroups && (
            <button
              type="button"
              onClick={() =>
                setVisibleGroups((prev) => prev + INITIAL_VISIBLE_DATE_GROUPS)
              }
              className="w-full min-h-[48px] rounded-xl bg-white border border-[#E3E9E4] hover:bg-[#EAF4EE] text-[#0B5D3B] font-bold text-sm transition-colors cursor-pointer"
            >
              {bi('আরও দেখুন', 'Show more')}
            </button>
          )}
        </div>
      )}

      {/* 7. Bottom Shopping List & Kitchen Stock Entry Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => navigate(`/app/shopping-list${messQuery}`)}
          className="w-full rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/40 shadow-soft px-5 py-4 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
              <ClipboardList className="w-5 h-5" />
            </span>
            <span className="min-w-0">
              <span className="block text-[15px] font-bold text-[#14201A]">
                {bi('বাজারের লিস্ট', 'Shopping list')}
              </span>
              <span className="block text-xs font-semibold text-[#5B6B62] tabular-nums">
                {shoppingBadgeLabel}
              </span>
            </span>
          </span>
          <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() =>
            navigate(`/app/inventory${messQuery}`, {
              state: { backTo: `/app/bazar${messQuery}` },
            })
          }
          className="w-full rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/40 shadow-soft px-5 py-4 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
              <Package className="w-5 h-5" />
            </span>
            <span className="min-w-0">
              <span className="block text-[15px] font-bold text-[#14201A]">
                {bi('রান্নাঘরের মজুদ', 'Kitchen stock')}
              </span>
              <span className="block text-xs font-semibold text-[#5B6B62]">
                {bi('মজুদ ও কম পণ্যের তালিকা', 'Pantry stock & low alerts')}
              </span>
            </span>
          </span>
          <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
        </button>
      </div>
        </div>
      </div>

      {/* Add / Edit Bazar Sheet */}
      {user && (
        <BazarEntrySheet
          open={entrySheetOpen}
          mess={mess}
          members={members}
          actorUid={user.uid}
          editingEntry={editingEntry}
          viewedMonthStart={monthRange.startDate}
          viewedMonthEnd={monthRange.endDate}
          prefillDate={actionPrefill?.date}
          prefillMemberId={actionPrefill?.memberId}
          prefillAmount={actionPrefill?.amount}
          prefillItems={actionPrefill?.items}
          prefillSource={actionPrefill?.source}
          prefillBanner={actionPrefill?.banner}
          linkedBookingId={actionPrefill?.bookingId}
          onClose={() => {
            setEntrySheetOpen(false);
            setEditingEntry(null);
            setActionPrefill(null);
          }}
          onSaved={handleSaved}
        />
      )}

      {/* Voice Bazar Listening Modal */}
      {voiceModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={bi('ভয়েসে বাজার যোগ করুন', 'Voice bazar entry')}
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              recognitionRef.current?.abort();
              setVoiceListening(false);
              setVoiceModalOpen(false);
            }
          }}
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold text-[#14201A]">
                {bi('ভয়েসে বাজার যোগ করুন', 'Voice bazar entry')}
              </h3>
              <button
                type="button"
                onClick={() => {
                  recognitionRef.current?.abort();
                  setVoiceListening(false);
                  setVoiceModalOpen(false);
                }}
                aria-label={t('common.close')}
                className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col items-center text-center py-3 space-y-3">
              <div
                className={`w-16 h-16 rounded-full flex items-center justify-center ${
                  voiceListening
                    ? 'bg-[#F97316] text-white animate-pulse'
                    : voiceError
                      ? 'bg-[#FEF2F2] text-[#DC2626]'
                      : 'bg-[#FFF7ED] text-[#F97316]'
                }`}
              >
                {voiceError ? <MicOff className="w-7 h-7" /> : <Mic className="w-7 h-7" />}
              </div>

              {voiceListening ? (
                <div className="space-y-1">
                  <div className="text-base font-bold text-[#14201A]">
                    {bi('শুনছি... এখন বলুন', 'Listening... speak now')}
                  </div>
                  <div className="text-xs text-[#5B6B62]">
                    {bi(
                      'উদাহরণ: "আজ 650 টাকার সবজি নিজের পকেট"',
                      'Example: "Today 650 taka vegetables own pocket"'
                    )}
                  </div>
                </div>
              ) : voiceError ? (
                <p className="text-sm font-medium text-[#DC2626] max-w-sm">
                  {voiceError}
                </p>
              ) : (
                <div className="text-sm font-medium text-[#5B6B62]">
                  {bi('খসড়া তৈরি হচ্ছে...', 'Preparing draft...')}
                </div>
              )}

              {voiceTranscript && (
                <div className="w-full rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3.5 py-2.5 text-sm font-semibold text-[#14201A]">
                  "{voiceTranscript}"
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              {voiceListening && (
                <button
                  type="button"
                  onClick={() => {
                    recognitionRef.current?.stop();
                  }}
                  className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm cursor-pointer"
                >
                  {bi('থামুন ও খসড়া দেখুন', 'Stop & review draft')}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  recognitionRef.current?.abort();
                  setVoiceListening(false);
                  setVoiceModalOpen(false);
                  handleOpenAdd();
                }}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-sm cursor-pointer"
              >
                {bi('ম্যানুয়ালি যোগ করুন', 'Add manually')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Entry Detail Sheet */}
      {user && (
        <BazarDetailSheet
          entry={detailEntry}
          mess={mess}
          members={members}
          actorUid={user.uid}
          isMonthClosed={isMonthClosed}
          onClose={() => setDetailEntry(null)}
          onRequestEdit={handleOpenEdit}
          onMutated={() => void loadMonthData()}
        />
      )}
    </div>
  );
};
