import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudOff,
  FileText,
  History,
  Lock,
  LockOpen,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePreviousMonthHisab } from '../hooks/usePreviousMonthHisab';
import { formatOfflineSyncTime } from '../lib/offlineSyncEngine';
import { formatTaka } from '../lib/bazarEngine';
import {
  getMessMonthRange,
  getTodayDhakaYMD,
  isValidMonthKey,
  shiftMessMonth,
  type MessMonthRange,
} from '../lib/dateUtils';
import { formatSignedTaka } from '../lib/financeEngine';
import {
  computeHisab,
  formatBalanceLabel,
  formatMealRate,
  type MemberHisabRow,
} from '../lib/hisabEngine';
import {
  getCachedHisabSnapshot,
  subscribeHisabMonthData,
  type HisabRawSnapshot,
} from '../lib/hisabService';
import { formatMealNumber } from '../lib/mealEngine';
import { getPreviousMonthKey } from '../lib/monthCloseEngine';
import {
  buildFrozenHisabView,
  computeMonthComparison,
} from '../lib/reportEngine';
import type { MessMember, MessWithRole } from '../lib/messService';
import { ClosedMonthFlagsCard } from './ClosedMonthFlagsCard';
import { ClosedMonthLockBanner } from './ClosedMonthLockBanner';
import { MemberHisabDetailSheet } from './MemberHisabDetailSheet';
import { MonthCloseFlowSheet } from './MonthCloseFlowSheet';
import { MonthComparisonCard } from './MonthComparisonCard';
import { MonthReopenSheet } from './MonthReopenSheet';
import { MonthVersionsSheet } from './MonthVersionsSheet';
import {
  BudgetCapCard,
  BudgetForecastCard,
  financeSettingsOf,
  useFinanceAlertWatcher,
} from './FinanceAlertCards';
import {
  computeBudgetForecast,
  expectedRemainingMeals,
  isLowFund,
} from '../lib/depositProEngine';
import { SpreadsheetExportPanel } from './SpreadsheetExportPanel';

interface HisabTabViewProps {
  mess: MessWithRole;
  members: MessMember[];
}

const RowAvatar: React.FC<{ member: MessMember }> = ({ member }) => {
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

function getBalancePillStyle(status: MemberHisabRow['status']): string {
  if (status === 'pabe') {
    return 'bg-[#EAF4EE] text-[#0B5D3B] border border-[#0B5D3B]/20';
  }
  if (status === 'dibe') {
    return 'bg-[#FEF2F2] text-[#DC2626] border border-[#DC2626]/20';
  }
  return 'bg-[#F1F5F2] text-[#5B6B62] border border-[#E3E9E4]';
}

export const HisabTabView: React.FC<HisabTabViewProps> = ({ mess, members }) => {
  const { user, profile } = useAuth();
  const { monthsByKey, planLeave } = useMess();
  const { lastSyncedAtMs, recordServerSync } = useOfflineSync();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const todayYMD = getTodayDhakaYMD();
  const currentMonthRange = useMemo(
    () => getMessMonthRange(todayYMD, mess.monthStartDay),
    [todayYMD, mess.monthStartDay]
  );

  // Left members can only navigate up to the month they left (or current month if earlier)
  const maxMonthRange = useMemo(() => {
    if (mess.myStatus === 'left' && mess.myLeaveDate) {
      const leaveRange = getMessMonthRange(mess.myLeaveDate, mess.monthStartDay);
      if (leaveRange.monthKey < currentMonthRange.monthKey) {
        return leaveRange;
      }
    }
    return currentMonthRange;
  }, [mess.myStatus, mess.myLeaveDate, mess.monthStartDay, currentMonthRange]);

  const resolveInitialRange = (): MessMonthRange => {
    const paramMonth = searchParams.get('month');
    if (paramMonth && isValidMonthKey(paramMonth)) {
      const anchor = `${paramMonth}-${String(mess.monthStartDay).padStart(2, '0')}`;
      const candidate = getMessMonthRange(anchor, mess.monthStartDay);
      if (candidate.monthKey <= maxMonthRange.monthKey) {
        return candidate;
      }
    }
    return maxMonthRange;
  };

  const [monthRange, setMonthRange] = useState<MessMonthRange>(resolveInitialRange);
  const [rawSnapshot, setRawSnapshot] = useState<HisabRawSnapshot | null>(() =>
    getCachedHisabSnapshot(mess.id, resolveInitialRange())
  );
  const [loadError, setLoadError] = useState<boolean>(false);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);

  // Month close / reopen / versions sheets
  const [closeSheetOpen, setCloseSheetOpen] = useState(false);
  const [reopenSheetOpen, setReopenSheetOpen] = useState(false);
  const [versionsSheetOpen, setVersionsSheetOpen] = useState(false);

  const isActiveManager =
    mess.myRole === 'manager' && mess.myStatus === 'active';
  const managerName = profile?.name || user?.displayName || bi('ম্যানেজার', 'Manager');

  // Reset viewed month whenever selected mess or URL ?month changes
  useEffect(() => {
    const paramMonth = searchParams.get('month');
    if (paramMonth && isValidMonthKey(paramMonth)) {
      const anchor = `${paramMonth}-${String(mess.monthStartDay).padStart(2, '0')}`;
      const candidate = getMessMonthRange(anchor, mess.monthStartDay);
      if (candidate.monthKey <= maxMonthRange.monthKey) {
        setMonthRange(candidate);
        setSelectedMemberId(null);
        return;
      }
    }
    setMonthRange(maxMonthRange);
    setSelectedMemberId(null);
  }, [mess.id, maxMonthRange.monthKey, maxMonthRange.startDate, searchParams.get('month')]);

  // Live Firestore subscription for selected month
  useEffect(() => {
    setLoadError(false);
    const cached = getCachedHisabSnapshot(mess.id, monthRange);
    setRawSnapshot(cached);

    const unsubscribe = subscribeHisabMonthData({
      messId: mess.id,
      monthRange,
      mealSettings: mess.mealSettings,
      onData: (snap) => {
        setRawSnapshot(snap);
        if (snap.ready && !snap.fromOfflineCache && isOnline) {
          recordServerSync(snap.savedAtMs);
        }
      },
      onError: () => {
        setLoadError(true);
      },
    });

    return () => {
      unsubscribe();
    };
  }, [mess.id, mess.mealSettings, monthRange, isOnline, recordServerSync]);

  const monthRecord = monthsByKey.get(monthRange.monthKey) ?? null;
  const isClosedMonth = Boolean(
    monthRecord && monthRecord.status === 'closed' && monthRecord.snapshot
  );

  const liveHisab = useMemo(() => {
    if (!rawSnapshot) return null;
    return computeHisab({
      members,
      monthRange,
      mealSettings: mess.mealSettings,
      mealEntriesByKey: rawSnapshot.mealEntriesByKey,
      bazarUpToMonth: rawSnapshot.bazarUpToMonth,
      depositsUpToMonth: rawSnapshot.depositsUpToMonth,
      fixedCostsUpToMonth: rawSnapshot.fixedCostsUpToMonth,
      depositRequests: rawSnapshot.depositRequests,
      monthsByKey,
      planLeave,
    });
  }, [rawSnapshot, members, monthRange, mess.mealSettings, monthsByKey, planLeave]);

  const frozenBundle = useMemo(() => {
    if (!isClosedMonth || !monthRecord?.snapshot) return null;
    return buildFrozenHisabView(monthRecord.snapshot, members, monthRange);
  }, [isClosedMonth, monthRecord, members, monthRange]);

  // Auto-open close sheet when navigated with ?close=1 (e.g. from Home reminder card)
  useEffect(() => {
    if (
      searchParams.get('close') === '1' &&
      isActiveManager &&
      !isClosedMonth &&
      liveHisab &&
      rawSnapshot?.ready
    ) {
      setCloseSheetOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('close');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, isActiveManager, isClosedMonth, liveHisab, rawSnapshot?.ready]);

  // Never show readable false zeros: wait until members, the হিসাব snapshot
  // AND plan/leave/fine data have all loaded before rendering numbers.
  const inputsReady =
    isClosedMonth ||
    (Boolean(rawSnapshot?.ready) && members.length > 0 && planLeave.ready);
  const hisab = frozenBundle
    ? frozenBundle.view
    : inputsReady
      ? liveHisab
      : null;
  const settlementsByMemberId = frozenBundle?.settlementsByMemberId ?? null;

  // Auto-open member detail sheet when navigated with ?openMine=1 or ?member=<id>
  useEffect(() => {
    if (!user || !hisab) return;
    const openMine = searchParams.get('openMine') === '1';
    const requestedMember = searchParams.get('member');
    if (!openMine && !requestedMember) return;

    if (openMine) {
      const mine = members.find((m) => m.uid === user.uid);
      if (mine && hisab.byMemberId.has(mine.id)) {
        setSelectedMemberId(mine.id);
      }
    } else if (requestedMember) {
      const target = members.find(
        (m) => m.id === requestedMember || m.uid === requestedMember
      );
      if (
        target &&
        hisab.byMemberId.has(target.id) &&
        (isActiveManager || target.uid === user.uid)
      ) {
        setSelectedMemberId(target.id);
      }
    }

    const next = new URLSearchParams(searchParams);
    next.delete('openMine');
    next.delete('member');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, user, members, hisab, isActiveManager]);

  // Check if previous month is still open while having data (subtle note)
  const prevMonthOpenWithData = useMemo(() => {
    if (isClosedMonth || !rawSnapshot || !hisab || hisab.hasOpeningBalances) {
      return false;
    }
    const prevKey = getPreviousMonthKey(monthRange.monthKey);
    const prevRec = monthsByKey.get(prevKey);
    if (prevRec && prevRec.status === 'closed') return false;

    const prevRange = shiftMessMonth(monthRange.startDate, mess.monthStartDay, -1);
    const hasPrevBazar = rawSnapshot.bazarUpToMonth.some(
      (b) =>
        b.status === 'approved' &&
        b.date >= prevRange.startDate &&
        b.date <= prevRange.endDate
    );
    const hasPrevDeposits = rawSnapshot.depositsUpToMonth.some(
      (d) =>
        d.status === 'confirmed' &&
        d.date >= prevRange.startDate &&
        d.date <= prevRange.endDate
    );
    const hasPrevFixed = rawSnapshot.fixedCostsUpToMonth.some(
      (f) => f.status === 'confirmed' && f.monthKey === prevRange.monthKey
    );
    return hasPrevBazar || hasPrevDeposits || hasPrevFixed;
  }, [isClosedMonth, rawSnapshot, hisab, monthRange, mess.monthStartDay, monthsByKey]);

  const myMember = useMemo(
    () => (user ? members.find((m) => m.uid === user.uid) ?? null : null),
    [members, user]
  );

  const prevMonthState = usePreviousMonthHisab({
    mess,
    monthRange,
    members,
    rawSnapshot,
    monthsByKey,
  });

  const comparison = useMemo(() => {
    if (!hisab) return null;
    return computeMonthComparison({
      currentHisab: hisab,
      previousHisab: prevMonthState.prevHisab,
      prevMonthLabel: prevMonthState.prevRange.label,
      prevIsClosed: prevMonthState.prevIsClosed,
      myMemberId: myMember?.id ?? null,
      myPreviousMemberId: myMember?.previousMemberId ?? null,
      lang,
    });
  }, [
    hisab,
    prevMonthState.prevHisab,
    prevMonthState.prevRange.label,
    prevMonthState.prevIsClosed,
    myMember?.id,
    myMember?.previousMemberId,
    lang,
  ]);

  const myRow = useMemo(() => {
    if (!hisab || !myMember) return null;
    return hisab.byMemberId.get(myMember.id) ?? null;
  }, [hisab, myMember]);

  const detailRow = useMemo(() => {
    if (!hisab || !selectedMemberId) return null;
    return hisab.byMemberId.get(selectedMemberId) ?? null;
  }, [hisab, selectedMemberId]);

  const detailSettlement =
    detailRow && settlementsByMemberId
      ? settlementsByMemberId.get(detailRow.memberId) ?? null
      : null;

  const isCurrentMonth = monthRange.monthKey === currentMonthRange.monthKey;

  // Prompt 24: budget forecast (estimate only) + cap/low-fund alerts.
  const forecast = useMemo(() => {
    if (!hisab || !isCurrentMonth || isClosedMonth) return null;
    return computeBudgetForecast({
      monthStartDate: monthRange.startDate,
      monthEndDate: monthRange.endDate,
      todayYMD,
      bazarSoFar: hisab.totalBazar,
      mealsSoFar: hisab.totalMeals,
      expectedRemainingMeals: expectedRemainingMeals({
        members,
        mealSettings: mess.mealSettings,
        planLeave: planLeave.ready ? planLeave : null,
        todayYMD,
        monthEndDate: monthRange.endDate,
      }),
    });
  }, [hisab, isCurrentMonth, isClosedMonth, monthRange, todayYMD, members, mess.mealSettings, planLeave]);

  useFinanceAlertWatcher({
    mess,
    isActiveManager,
    managerUid: user?.uid ?? null,
    managerName,
    ready: Boolean(hisab) && isCurrentMonth && !isClosedMonth,
    fundBalance: hisab ? hisab.fundBalance : null,
    monthBazar: hisab ? hisab.totalBazar : null,
    monthKey: monthRange.monthKey,
  });

  const lowFundWarning = Boolean(
    hisab && isLowFund(financeSettingsOf(mess), hisab.fundBalance)
  );
  const canGoNext = monthRange.monthKey < maxMonthRange.monthKey;
  const isLoading = !isClosedMonth && !inputsReady;

  const handlePrevMonth = () => {
    setMonthRange((prev) => shiftMessMonth(prev.startDate, mess.monthStartDay, -1));
  };

  const handleNextMonth = () => {
    if (!canGoNext) return;
    setMonthRange((prev) => shiftMessMonth(prev.startDate, mess.monthStartDay, 1));
  };

  const heroRateDisplay = useMemo(() => {
    if (!hisab) return '—';
    if (hisab.isEmptyMonth || hisab.hasNoMeals) return '—';
    if (hisab.hasNoBazar) return '৳0';
    return formatMealRate(hisab.mealRate);
  }, [hisab]);

  const showPerMealSuffix = Boolean(
    hisab && !hisab.isEmptyMonth && !hisab.hasNoMeals
  );

  const pendingLines: string[] = [];
  if (hisab && !isClosedMonth) {
    if (hisab.pendingBazarCount > 0) {
      pendingLines.push(
        bi(
          `${hisab.pendingBazarCount}টি বাজার অনুমোদনের অপেক্ষায় — হিসাবে ধরা হয়নি`,
          `${hisab.pendingBazarCount} bazar pending approval — not counted`
        )
      );
    }
    if (hisab.pendingDepositRequestCount > 0) {
      pendingLines.push(
        bi(
          `${hisab.pendingDepositRequestCount}টি জমার অনুরোধ অপেক্ষায় — হিসাবে ধরা হয়নি`,
          `${hisab.pendingDepositRequestCount} deposit requests pending — not counted`
        )
      );
    }
    if (hisab.draftFixedCostsCount > 0) {
      pendingLines.push(
        bi(
          `${hisab.draftFixedCostsCount}টি খসড়া ফিক্সড খরচ হিসাবে ধরা হয়নি`,
          `${hisab.draftFixedCostsCount} draft fixed costs not counted`
        )
      );
    }
  }

  const handleOpenCloseFlow = () => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    if (!liveHisab || liveHisab.isEmptyMonth) {
      showToast(bi('এই মাসে কোনো হিসাব নেই।', 'No Hisab entries this month.'));
      return;
    }
    setCloseSheetOpen(true);
  };

  const hasHistory = Boolean(monthRecord && monthRecord.history.length > 0);
  const canViewVersions =
    hasHistory && (isActiveManager || (monthRecord?.history.length ?? 0) > 1);

  return (
    <div className="space-y-5">
      {/* 1. Month Navigation Header + Desktop Action Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-4">
        <section className="flex-1 rounded-2xl bg-white border border-[#E3E9E4] shadow-soft px-3 py-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handlePrevMonth}
            aria-label={bi('আগের মাস', 'Previous month')}
            className="w-11 h-11 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <div className="flex flex-col items-center justify-center gap-1 min-w-0 text-center">
            <h1 className="text-base sm:text-lg font-bold text-[#14201A] tabular-nums truncate max-w-full">
              {monthRange.label}
            </h1>
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              {isClosedMonth ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#14201A] text-white px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap shrink-0">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>{t('hisab.closed')}</span>
                </span>
              ) : (
                <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] border border-[#0B5D3B]/20 px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap shrink-0">
                  {isCurrentMonth ? t('hisab.running') : bi('খোলা', 'Open')}
                </span>
              )}
              {!isClosedMonth && isCurrentMonth && (
                <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30 px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap shrink-0">
                  {bi('চলতি মাস অসম্পূর্ণ', 'Incomplete')}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleNextMonth}
            disabled={!canGoNext}
            aria-label={bi('পরের মাস', 'Next month')}
            className="w-11 h-11 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] disabled:opacity-35 disabled:hover:bg-transparent flex items-center justify-center shrink-0 cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </section>

        <div className="flex flex-col sm:flex-row lg:items-center gap-2 lg:shrink-0">
          {/* Primary Report Entry Button ("রিপোর্ট") */}
          <button
            type="button"
            onClick={() =>
              navigate(
                `/app/report?mess=${encodeURIComponent(mess.id)}&month=${encodeURIComponent(
                  monthRange.monthKey
                )}`
              )
            }
            className="w-full lg:w-auto min-h-[48px] lg:min-h-[46px] px-4 rounded-xl bg-white border border-[#0B5D3B]/30 hover:bg-[#EAF4EE] text-[#0B5D3B] font-bold text-sm inline-flex items-center justify-between lg:justify-center gap-2 shadow-soft whitespace-nowrap transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 shrink-0" />
              <span className="whitespace-nowrap truncate">
                <span className="sm:hidden">{bi('রিপোর্ট ও PDF শেয়ার', 'Report & PDF Share')}</span>
                <span className="hidden sm:inline lg:hidden">{bi('রিপোর্ট (ছবি / PDF / WhatsApp)', 'Report (Image / PDF / WhatsApp)')}</span>
                <span className="hidden lg:inline">{bi('রিপোর্ট ও PDF', 'Report & PDF')}</span>
              </span>
            </span>
            <ChevronRight className="w-4 h-4 shrink-0 lg:hidden" />
          </button>

          {/* Prompt 21 entries: তুলনা + মিটমাট */}
          <div className="grid grid-cols-2 lg:flex gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                navigate(
                  `/app/compare?month=${encodeURIComponent(monthRange.monthKey)}`
                )
              }
              className="min-h-[46px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/40 hover:bg-[#EAF4EE]/50 text-[#14201A] font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap shadow-soft transition-colors cursor-pointer"
            >
              <span className="truncate">{bi('তুলনা', 'Comparison')}</span>
              <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0 lg:hidden" />
            </button>
            <button
              type="button"
              onClick={() =>
                navigate(
                  `/app/settle?month=${encodeURIComponent(monthRange.monthKey)}`
                )
              }
              className="min-h-[46px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] hover:border-[#F97316]/50 hover:bg-[#FFF7ED]/60 text-[#14201A] font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap shadow-soft transition-colors cursor-pointer"
            >
              <span className="truncate">{bi('মিটমাট ও বাকি', 'Settle-up')}</span>
              <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0 lg:hidden" />
            </button>
          </div>
        </div>
      </div>

      {/* Closed Month Lock Banner */}
      {isClosedMonth && monthRecord && (
        <ClosedMonthLockBanner record={monthRecord} />
      )}

      {/* Offline entries flagged against a closed month */}
      <ClosedMonthFlagsCard messId={mess.id} isManager={isActiveManager} />

      {/* Carry-forward status strip (open month) */}
      {!isClosedMonth && hisab?.hasOpeningBalances && (
        <div className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/20 px-3.5 py-2 text-xs font-bold text-[#0B5D3B]">
          {bi('আগের মাসের বাকি যোগ করা আছে', 'Previous month carry-forward included')}
        </div>
      )}
      {!isClosedMonth && prevMonthOpenWithData && (
        <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3.5 py-2 text-xs font-semibold text-[#5B6B62]">
          {bi('আগের মাস এখনো বন্ধ হয়নি', 'Previous month is not closed yet')}
        </div>
      )}

      {/* Offline Read-Only Cache Banner */}
      {(!isOnline || rawSnapshot?.fromOfflineCache) && !isClosedMonth && (
        <div
          role="status"
          className="rounded-2xl bg-[#FFFBEB] dark:bg-[#3A280A] border border-[#D97706]/35 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-[#92400E] dark:text-[#FDE68A]"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <CloudOff className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-[#D97706]/20 px-2.5 py-0.5 text-[11px] font-extrabold whitespace-nowrap">
                  {t('offline.hisabBadge')}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold opacity-90 tabular-nums whitespace-nowrap">
                  <Clock className="w-3 h-3 shrink-0" />
                  {t('offline.lastSynced', {
                    time: formatOfflineSyncTime(
                      rawSnapshot?.savedAtMs ?? lastSyncedAtMs,
                      lang
                    ),
                  })}
                </span>
              </div>
              <p className="mt-1 text-xs font-medium opacity-90 leading-relaxed">
                {t('offline.hisabReadOnlyNote')}
              </p>
            </div>
          </div>
        </div>
      )}

      {loadError && !isClosedMonth && isOnline && !rawSnapshot && (
        <div
          role="alert"
          className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/25 px-4 py-3.5 text-sm font-medium text-[#DC2626] flex items-start gap-2.5"
        >
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <span>
            {bi(
              'হিসাব লোড করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।',
              'Could not load Hisab. Please check your connection and try again.'
            )}
          </span>
        </div>
      )}

      {/* Desktop Wide Table (8 cols) + Sticky Summary Side Card (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* 2. মিল রেট Hero Card — Distinct dark green #063D27 */}
        <section className="lg:col-span-8 rounded-2xl bg-[#063D27] text-white p-5 sm:p-6 shadow-soft flex flex-col gap-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-white/80">
                  {t('hisab.mealRate')}
                  {isCurrentMonth && (
                    <span className="rounded-md bg-white/15 px-2 py-0.5 text-[10px] font-bold text-white/95 whitespace-nowrap">
                      {bi('আজ পর্যন্ত', 'Up to today')}
                    </span>
                  )}
                </span>
                {isLoading && (
                  <span className="text-xs text-white/70">{bi('হিসাব হচ্ছে…', 'Calculating…')}</span>
                )}
              </div>

              <div className="mt-1.5 flex items-baseline gap-2">
                {isLoading && !hisab ? (
                  <span className="h-11 w-40 rounded-xl bg-white/15 animate-pulse" aria-hidden="true" />
                ) : (
                  <span className="text-4xl sm:text-5xl font-extrabold tracking-tight tabular-nums whitespace-nowrap">
                    {heroRateDisplay}
                  </span>
                )}
                {showPerMealSuffix && (
                  <span className="text-base sm:text-lg font-semibold text-white/80 whitespace-nowrap">
                    / {bi('মিল', 'meal')}
                  </span>
                )}
              </div>
            </div>

            {/* Formula & Split Lines (right zone on desktop) */}
            {hisab && !hisab.isEmptyMonth ? (
              <div className="md:max-w-[52%] pt-3.5 md:pt-0 md:pl-5 border-t md:border-t-0 md:border-l border-white/15 space-y-2 text-xs sm:text-sm tabular-nums">
                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                  <div>
                    <div className="text-[11px] text-white/70">{bi('মোট বাজার', 'Total bazar')}</div>
                    <div className="font-bold text-white whitespace-nowrap">{formatTaka(hisab.totalBazar)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-white/70">{bi('মোট মিল', 'Total meals')}</div>
                    <div className="font-bold text-white whitespace-nowrap">{formatMealNumber(hisab.totalMeals)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-white/70">{bi('ফান্ড থেকে', 'From fund')}</div>
                    <div className="font-semibold text-white/95 whitespace-nowrap">{formatTaka(hisab.fundBazar)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-white/70">{bi('নিজের পকেট', 'Own pocket')}</div>
                    <div className="font-semibold text-[#FDBA74] whitespace-nowrap">{formatTaka(hisab.ownBazar)}</div>
                  </div>
                </div>
              </div>
            ) : (
              hisab && (
                <div className="md:max-w-[48%] pt-3 md:pt-0 md:pl-5 border-t md:border-t-0 md:border-l border-white/15 text-sm text-white/85 leading-relaxed">
                  {hisab.isEmptyMonth
                    ? bi(
                        'এই মাসে এখনো হিসাব শুরু হয়নি। বাজার আর জমা যোগ হলেই হিসাব দেখা যাবে।',
                        'No entries this month yet. Add bazar and deposits to see Hisab.'
                      )
                    : hisab.hasNoMeals
                      ? bi('এখনো মিল ধরা হয়নি।', 'No meals recorded yet.')
                      : hisab.hasNoBazar
                        ? bi('এই মাসে এখনো বাজার যোগ করা হয়নি।', 'No bazar entries added this month yet.')
                        : null}
                </div>
              )
            )}
          </div>

          {/* Amber Pending Warning Lines */}
          {pendingLines.length > 0 && (
            <div className="rounded-xl bg-[#D97706]/25 border border-[#FBBF24]/40 px-3.5 py-2.5 space-y-1">
              {pendingLines.map((line) => (
                <div
                  key={line}
                  className="flex items-start gap-2 text-xs font-semibold text-[#FEF3C7] tabular-nums"
                >
                  <AlertTriangle className="w-4 h-4 text-[#FBBF24] shrink-0 mt-0.5" />
                  <span>{line}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 3. Sticky Summary Side Column ("আমার হিসাব" + Fund Snapshot on desktop) */}
        <div className="lg:col-span-4 lg:col-start-9 lg:row-start-1 lg:row-span-3 space-y-4 lg:sticky lg:top-[calc(var(--env-bar-height)+84px)] min-w-0">
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft flex flex-col justify-between overflow-hidden">
          {myRow ? (
            <button
              type="button"
              onClick={() => setSelectedMemberId(myRow.memberId)}
              className="w-full h-full p-5 text-left hover:bg-[#F7F8F5]/70 transition-colors cursor-pointer flex flex-col justify-between gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-bold text-[#14201A]">
                      {t('hisab.myHisab')}
                    </span>
                    {myRow.member.status === 'left' && (
                      <span className="rounded-full bg-[#FFFBEB] text-[#B45309] border border-[#D97706]/25 px-2 py-0.5 text-[11px] font-semibold">
                        {bi('ছেড়ে গেছেন', 'Left')}
                      </span>
                    )}
                    {isClosedMonth &&
                      myRow.balance !== 0 &&
                      settlementsByMemberId?.get(myRow.memberId) && (
                        <span className="rounded-full bg-[#F1F5F2] text-[#14201A] px-2 py-0.5 text-[11px] font-semibold">
                          {settlementsByMemberId.get(myRow.memberId) === 'carry'
                            ? bi('পরের মাসে যাবে', 'Carried forward')
                            : bi('নগদে মিটেছে', 'Settled in cash')}
                        </span>
                      )}
                  </div>
                  <div
                    className={`mt-1.5 text-2xl sm:text-3xl font-extrabold tabular-nums ${
                      myRow.status === 'pabe'
                        ? 'text-[#0B5D3B]'
                        : myRow.status === 'dibe'
                          ? 'text-[#DC2626]'
                          : 'text-[#5B6B62]'
                    }`}
                  >
                    {formatBalanceLabel(myRow.balance, 'হিসাব মিলেছে', lang)}
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0 mt-1" />
              </div>

              <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 pt-3 border-t border-[#E3E9E4] text-xs sm:text-sm tabular-nums">
                <div>
                  <div className="text-[#5B6B62] text-xs">{bi('মিল', 'Meals')}</div>
                  <div className="font-bold text-[#14201A]">
                    {formatMealNumber(myRow.totalMeals)}
                  </div>
                </div>
                <div>
                  <div className="text-[#5B6B62] text-xs">{bi('মিল খরচ', 'Meal cost')}</div>
                  <div className="font-bold text-[#14201A]">
                    {formatTaka(myRow.mealCost)}
                  </div>
                </div>
                <div>
                  <div className="text-[#5B6B62] text-xs">{bi('ফিক্সড ভাগ', 'Fixed share')}</div>
                  <div className="font-bold text-[#14201A]">
                    {formatTaka(myRow.fixedShare)}
                  </div>
                </div>
                {myRow.fineTotal > 0 && (
                  <div>
                    <div className="text-[#5B6B62] text-xs">{bi('জরিমানা', 'Fine')}</div>
                    <div className="font-bold text-[#DC2626]">
                      {formatTaka(myRow.fineTotal)}
                    </div>
                  </div>
                )}
                <div>
                  <div className="text-[#5B6B62] text-xs">{bi('জমা ও নিজ খরচ', 'Total credit')}</div>
                  <div className="font-bold text-[#0B5D3B]">
                    {formatTaka(myRow.totalCredit)}
                  </div>
                </div>
              </div>
            </button>
          ) : (
            <div className="p-5 flex flex-col justify-between h-full gap-3">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-[#14201A]">
                  {t('hisab.myHisab')}
                </span>
                {mess.myStatus === 'left' && (
                  <span className="rounded-full bg-[#FFFBEB] text-[#B45309] border border-[#D97706]/25 px-2 py-0.5 text-[11px] font-semibold">
                    {bi('ছেড়ে গেছেন', 'Left')}
                  </span>
                )}
              </div>
              <p className="text-sm text-[#5B6B62]">
                {isLoading
                  ? bi('হিসাব লোড হচ্ছে…', 'Loading Hisab…')
                  : bi('এই মাসে আপনার কোনো হিসাব নেই।', 'No Hisab record for you this month.')}
              </p>
            </div>
          )}
        </section>

        {/* Desktop Fund Snapshot Card inside right summary rail */}
        {hisab && (
          <button
            type="button"
            onClick={() =>
              navigate(
                `/app/deposits?mess=${encodeURIComponent(mess.id)}&month=${encodeURIComponent(monthRange.monthKey)}`
              )
            }
            className={`hidden lg:block w-full rounded-2xl bg-white border shadow-soft p-5 text-left transition-colors cursor-pointer ${
              hisab.fundSummary.isNegative
                ? 'border-[#DC2626]/40 hover:border-[#DC2626]'
                : lowFundWarning
                  ? 'border-[#F97316]/55 hover:border-[#F97316]'
                  : 'border-[#E3E9E4] hover:border-[#0B5D3B]/45'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#5B6B62]">
                {bi('মেস ফান্ডে আছে', 'Mess Fund balance')}
              </span>
              <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
            </div>
            <div
              className={`mt-1 text-2xl font-extrabold tabular-nums ${
                hisab.fundSummary.isNegative ? 'text-[#DC2626]' : 'text-[#0B5D3B]'
              }`}
            >
              {formatSignedTaka(hisab.fundBalance)}
            </div>
            <div className="mt-3 pt-3 border-t border-[#E3E9E4] space-y-1.5 text-xs font-semibold text-[#5B6B62] tabular-nums">
              <div className="flex items-center justify-between">
                <span>{bi('মোট পাবে', 'Total will get')}</span>
                <span className="text-[#0B5D3B]">{formatTaka(hisab.totalPabe)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>{bi('মোট দিবে', 'Total will pay')}</span>
                <span className="text-[#DC2626]">{formatTaka(hisab.totalDibe)}</span>
              </div>
            </div>
          </button>
        )}

        {/* Desktop Forecast & Budget Cap inside right rail */}
        {isCurrentMonth && !isClosedMonth && hisab && (
          <div className="hidden lg:block space-y-4">
            <BudgetForecastCard forecast={forecast} />
            <BudgetCapCard mess={mess} monthBazar={hisab.totalBazar} />
          </div>
        )}
        </div>

      {/* 4. Member List: "সবার হিসাব" (wide 8-col table on desktop) */}
      <section className="lg:col-span-8 rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3">
          <h2 className="text-base sm:text-lg font-bold text-[#14201A]">
            {t('hisab.allMembers')}
          </h2>
          {hisab && (
            <span className="text-xs font-semibold text-[#5B6B62] tabular-nums">
              {hisab.members.length} {bi('জন', 'members')}
              {hisab.monthFinesTotal > 0 &&
                ` · ${bi('জরিমানা', 'Fines')} ${formatTaka(hisab.monthFinesTotal)}`}
            </span>
          )}
        </div>

        {isLoading && !hisab ? (
          <div className="p-5 space-y-3 animate-pulse">
            <div className="h-14 rounded-xl bg-[#F7F8F5]" />
            <div className="h-14 rounded-xl bg-[#F7F8F5]" />
            <div className="h-14 rounded-xl bg-[#F7F8F5]" />
          </div>
        ) : !hisab || hisab.members.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-[#5B6B62]">
            {bi('এই মাসে কোনো সদস্যের হিসাব নেই।', 'No member Hisab records this month.')}
          </div>
        ) : (
          <>
            {/* Mobile Card Rows (zero horizontal scroll) */}
            <div className="lg:hidden divide-y divide-[#E3E9E4]">
              {hisab.members.map((row) => {
                const isMe = myMember?.id === row.memberId;
                const rowSettlement = settlementsByMemberId?.get(row.memberId);
                return (
                  <button
                    key={row.memberId}
                    type="button"
                    onClick={() => setSelectedMemberId(row.memberId)}
                    className={`w-full min-h-[72px] px-4 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-[#F7F8F5] transition-colors cursor-pointer ${
                      isMe ? 'bg-[#FFF7ED]/35' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <RowAvatar member={row.member} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[15px] font-bold text-[#14201A] truncate">
                            {row.member.name}
                          </span>
                          {row.member.isOffline && (
                            <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2 py-0.5 text-[10px] font-semibold">
                              {bi('অফলাইন', 'Offline')}
                            </span>
                          )}
                          {row.member.status === 'left' && (
                            <span className="rounded-full bg-[#FFFBEB] text-[#B45309] border border-[#D97706]/25 px-2 py-0.5 text-[10px] font-semibold">
                              {bi('ছেড়ে গেছেন', 'Left')}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-xs font-medium text-[#5B6B62] tabular-nums truncate">
                          {bi('মিল', 'Meals')} {formatMealNumber(row.totalMeals)} · {t('finance.deposit')}{' '}
                          {formatTaka(row.totalCredit)} · {bi('খরচ', 'Cost')}{' '}
                          {formatTaka(row.totalCost)}
                          {row.fineTotal > 0 &&
                            ` · ${bi('জরিমানা', 'Fine')} ${formatTaka(row.fineTotal)}`}
                        </div>
                        {isClosedMonth && row.balance !== 0 && rowSettlement && (
                          <div className="mt-1 text-[11px] font-semibold text-[#5B6B62]">
                            {rowSettlement === 'carry'
                              ? bi('পরের মাসে যাবে', 'Carried forward')
                              : bi('নগদে মিটেছে', 'Settled in cash')}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`rounded-full px-3 py-1.5 text-xs sm:text-sm font-extrabold tabular-nums whitespace-nowrap ${getBalancePillStyle(
                          row.status
                        )}`}
                      >
                        {formatBalanceLabel(row.balance, 'মিলেছে', lang)}
                      </span>
                      <ChevronRight className="w-4 h-4 text-[#5B6B62]" />
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Desktop Clean Table with Sticky Header */}
            <div className="hidden lg:block">
              <table className="w-full text-left border-collapse">
                <thead className="bg-[#F7F8F5] border-b border-[#E3E9E4] text-xs font-bold text-[#5B6B62]">
                  <tr>
                    <th className="py-3 pl-5 pr-3">{bi('সদস্য', 'Member')}</th>
                    <th className="py-3 px-3 text-right">{bi('মিল', 'Meals')}</th>
                    <th className="py-3 px-3 text-right">{bi('মিল খরচ', 'Meal cost')}</th>
                    <th className="py-3 px-3 text-right">{bi('ফিক্সড ভাগ', 'Fixed share')}</th>
                    <th className="py-3 px-3 text-right">{bi('জরিমানা', 'Fine')}</th>
                    <th className="py-3 px-3 text-right">{bi('জমা ও নিজ খরচ', 'Total credit')}</th>
                    <th className="py-3 pl-3 pr-5 text-right">{bi('পাবে / দিবে', 'Will get / Will pay')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E9E4] text-sm">
                  {hisab.members.map((row) => {
                    const isMe = myMember?.id === row.memberId;
                    const rowSettlement = settlementsByMemberId?.get(row.memberId);
                    return (
                      <tr
                        key={row.memberId}
                        onClick={() => setSelectedMemberId(row.memberId)}
                        className={`hover:bg-[#F7F8F5] transition-colors cursor-pointer ${
                          isMe ? 'bg-[#FFF7ED]/35' : ''
                        }`}
                      >
                        <td className="py-3.5 pl-5 pr-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <RowAvatar member={row.member} />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-[#14201A] truncate">
                                  {row.member.name}
                                </span>
                                {row.member.isOffline && (
                                  <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2 py-0.5 text-[11px] font-semibold">
                                    {bi('অফলাইন', 'Offline')}
                                  </span>
                                )}
                                {row.member.status === 'left' && (
                                  <span className="rounded-full bg-[#FFFBEB] text-[#B45309] border border-[#D97706]/25 px-2 py-0.5 text-[11px] font-semibold">
                                    {bi('ছেড়ে গেছেন', 'Left')}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-right font-semibold text-[#14201A] tabular-nums">
                          {formatMealNumber(row.totalMeals)}
                        </td>
                        <td className="py-3.5 px-3 text-right font-medium text-[#14201A] tabular-nums">
                          {formatTaka(row.mealCost)}
                        </td>
                        <td className="py-3.5 px-3 text-right font-medium text-[#14201A] tabular-nums">
                          {formatTaka(row.fixedShare)}
                        </td>
                        <td className="py-3.5 px-3 text-right font-medium text-[#DC2626] tabular-nums">
                          {row.fineTotal > 0 ? formatTaka(row.fineTotal) : '—'}
                        </td>
                        <td className="py-3.5 px-3 text-right font-semibold text-[#0B5D3B] tabular-nums">
                          {formatTaka(row.totalCredit)}
                        </td>
                        <td className="py-3.5 pl-3 pr-5 text-right">
                          <div className="inline-flex flex-col items-end gap-1">
                            <span
                              className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-extrabold tabular-nums whitespace-nowrap ${getBalancePillStyle(
                                row.status
                              )}`}
                            >
                              {formatBalanceLabel(row.balance, 'মিলেছে', lang)}
                            </span>
                            {isClosedMonth && row.balance !== 0 && rowSettlement && (
                              <span className="text-[11px] font-semibold text-[#5B6B62]">
                                {rowSettlement === 'carry'
                                  ? bi('পরের মাসে যাবে', 'Carried forward')
                                  : bi('নগদে মিটেছে', 'Settled in cash')}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* 6. Fund Strip & Cross-Check Line (Mobile — Desktop lives in right summary rail) */}
      {hisab && (
        <button
          type="button"
          onClick={() =>
            navigate(
              `/app/deposits?mess=${encodeURIComponent(mess.id)}&month=${encodeURIComponent(monthRange.monthKey)}`
            )
          }
          className={`lg:hidden w-full rounded-2xl bg-white border-2 shadow-soft p-4 sm:p-5 text-left transition-colors cursor-pointer block ${
            hisab.fundSummary.isNegative
              ? 'border-[#DC2626]/40 hover:border-[#DC2626]/65'
              : lowFundWarning
                ? 'border-[#F97316]/60 hover:border-[#F97316]'
                : 'border-[#0B5D3B]/25 hover:border-[#0B5D3B]/50'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  hisab.fundSummary.isNegative
                    ? 'bg-[#FEF2F2] text-[#DC2626]'
                    : 'bg-[#EAF4EE] text-[#0B5D3B]'
                }`}
              >
                <Wallet className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm sm:text-base font-bold text-[#14201A]">
                  {bi('মেস ফান্ডে আছে', 'Mess Fund balance')}{' '}
                  <span
                    className={`tabular-nums ${
                      hisab.fundSummary.isNegative
                        ? 'text-[#DC2626]'
                        : 'text-[#0B5D3B]'
                    }`}
                  >
                    {formatSignedTaka(hisab.fundBalance)}
                  </span>
                </div>
                {hisab.fundSummary.isNegative ? (
                  <div className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-[#DC2626]">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{bi('ফান্ডে টাকা কম আছে', 'Fund balance is negative')}</span>
                  </div>
                ) : lowFundWarning ? (
                  <div className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-[#EA580C]">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {bi(
                        `সতর্ক সীমা ${formatTaka(financeSettingsOf(mess).lowFundThreshold)}-এর নিচে — জমা নিন`,
                        `Below your ${formatTaka(financeSettingsOf(mess).lowFundThreshold)} alert limit — collect deposits`
                      )}
                    </span>
                  </div>
                ) : null}
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </div>

          <div className="mt-3 pt-3 border-t border-[#E3E9E4] flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm font-semibold text-[#5B6B62] tabular-nums">
            <span>{bi('মোট পাবে', 'Total will get')} {formatTaka(hisab.totalPabe)}</span>
            <span className="text-[#CBD5CF]">·</span>
            <span>{bi('মোট দিবে', 'Total will pay')} {formatTaka(hisab.totalDibe)}</span>
            <span className="text-[#CBD5CF]">·</span>
            <span>{t('finance.fund')} {formatSignedTaka(hisab.fundBalance)}</span>
          </div>
        </button>
      )}

      {/* Prompt 24: budget forecast (আনুমানিক) + budget cap progress (Mobile — Desktop lives in right rail) */}
      {isCurrentMonth && !isClosedMonth && hisab && (
        <div className="lg:hidden space-y-5">
          <BudgetForecastCard forecast={forecast} />
          <BudgetCapCard mess={mess} monthBazar={hisab.totalBazar} />
        </div>
      )}
      </div>

      {/* Previous-Month Comparison Card (hidden cleanly when previous month has no data) */}
      {comparison && (
        <MonthComparisonCard
          comparison={comparison}
          currentMonthLabel={monthRange.label}
        />
      )}

      {/* Spreadsheet Export: CSV / Excel (.xlsx) / Google Sheets (one-way) */}
      {hisab && rawSnapshot && (
        <SpreadsheetExportPanel
          mess={mess}
          monthRange={monthRange}
          isClosedMonth={isClosedMonth}
          hisab={hisab}
          rawSnapshot={rawSnapshot}
          members={members}
          isActiveManager={isActiveManager}
          ownMemberId={myMember?.id ?? null}
          compact
        />
      )}

      {/* 7. Month Close / Reopen / Version History Controls */}
      {(isActiveManager || canViewVersions) && (
        <section className="flex flex-col sm:flex-row gap-2.5">
          {isActiveManager && !isClosedMonth && (
            <button
              type="button"
              disabled={!isOnline}
              title={!isOnline ? t('common.offlineDisabled') : undefined}
              onClick={handleOpenCloseFlow}
              className="flex-1 min-h-[52px] px-5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-base inline-flex items-center justify-center gap-2 shadow-soft transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Lock className="w-5 h-5" />
              <span>{t('hisab.closeMonth')}</span>
            </button>
          )}

          {isActiveManager && isClosedMonth && (
            <button
              type="button"
              disabled={!isOnline}
              title={!isOnline ? t('common.offlineDisabled') : undefined}
              onClick={() => {
                if (!isOnline) {
                  showToast(t('common.offlineDisabled'), 'error');
                  return;
                }
                setReopenSheetOpen(true);
              }}
              className="flex-1 min-h-[48px] px-5 rounded-xl border border-[#DC2626]/40 bg-white hover:bg-[#FEF2F2] text-[#DC2626] font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <LockOpen className="w-4 h-4" />
              <span>{t('hisab.reopenMonth')}</span>
            </button>
          )}

          {canViewVersions && (
            <button
              type="button"
              onClick={() => setVersionsSheetOpen(true)}
              className="flex-1 min-h-[48px] px-5 rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <History className="w-4 h-4 text-[#0B5D3B]" />
              <span>{bi('বন্ধ হিসাবের ইতিহাস', 'Closed versions')}</span>
            </button>
          )}
        </section>
      )}

      {/* 5. Member Detail Sheet */}
      <MemberHisabDetailSheet
        open={Boolean(detailRow)}
        onClose={() => setSelectedMemberId(null)}
        messId={mess.id}
        monthRange={monthRange}
        row={detailRow}
        mealRate={hisab?.mealRate ?? null}
        hasNoBazar={hisab?.hasNoBazar ?? false}
        settlement={detailSettlement}
        mess={mess}
        members={members}
      />

      {/* Month Close Flow Sheet */}
      {isActiveManager && user && (
        <MonthCloseFlowSheet
          open={closeSheetOpen}
          onClose={() => setCloseSheetOpen(false)}
          messId={mess.id}
          monthRange={monthRange}
          hisab={liveHisab}
          existingRecord={monthRecord}
          managerUid={user.uid}
          managerName={managerName}
          onClosed={() => showToast(bi('মাস বন্ধ হয়েছে ✓', 'Month closed ✓'))}
        />
      )}

      {/* Month Reopen Sheet */}
      {isActiveManager && user && (
        <MonthReopenSheet
          open={reopenSheetOpen}
          onClose={() => setReopenSheetOpen(false)}
          messId={mess.id}
          monthRange={monthRange}
          existingRecord={monthRecord}
          monthsByKey={monthsByKey}
          managerUid={user.uid}
          managerName={managerName}
          onReopened={() => showToast(bi('মাস আবার খোলা হয়েছে ✓', 'Month reopened ✓'))}
        />
      )}

      {/* Month Version History Sheet */}
      <MonthVersionsSheet
        open={versionsSheetOpen}
        onClose={() => setVersionsSheetOpen(false)}
        monthRange={monthRange}
        record={monthRecord}
      />
    </div>
  );
};
