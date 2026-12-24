import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { ClosedMonthLockBanner } from '../components/ClosedMonthLockBanner';
import { DepositDetailSheet } from '../components/DepositDetailSheet';
import { DepositEntrySheet } from '../components/DepositEntrySheet';
import { DepositRequestSheet } from '../components/DepositRequestSheet';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  formatDisplayDate,
  getMessMonthRange,
  getMessMonthRangeFromKey,
  getTodayDhakaYMD,
  isValidMonthKey,
  shiftMessMonth,
  type MessMonthRange,
} from '../lib/dateUtils';
import {
  formatBazarDateGroupLabel,
  formatTaka,
  roundTaka,
} from '../lib/bazarEngine';
import {
  computeMemberMonthDeposits,
  formatSignedTaka,
  getDepositMethodLabel,
  groupDepositsByDate,
  type DepositEntry,
  type DepositRequestEntry,
  type FundBalanceSummary,
} from '../lib/financeEngine';
import {
  confirmDepositRequest,
  fetchDepositsUpToDate,
  fetchFundBalanceSnapshot,
  rejectDepositRequest,
} from '../lib/financeService';
import {
  findDuplicateTrxDeposit,
  normalizeTrxId,
} from '../lib/depositProEngine';
import { DEPOSIT_METHOD_CHIPS } from '../lib/financeEngine';
import { FinanceAlertSettingsCard } from '../components/FinanceAlertCards';
import { buildMemberLookupById, type MessMember } from '../lib/messService';
import { appendAuditLog } from '../lib/auditService';
import { getLockedMonthToast } from '../lib/monthCloseEngine';
import { notifyDepositDecision } from '../lib/notificationService';

export const DepositsPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const { selectedMess, members, monthsByKey, messesLoading } = useMess();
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
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const monthParam = searchParams.get('month');
  const rawMemberParam =
    searchParams.get('member') || searchParams.get('memberId');
  const actionParam = searchParams.get('action');

  const todayYMD = getTodayDhakaYMD();
  const monthStartDay = selectedMess?.monthStartDay ?? 1;

  const currentMonthRange = useMemo(
    () => getMessMonthRange(todayYMD, monthStartDay),
    [todayYMD, monthStartDay]
  );

  const [monthRange, setMonthRange] = useState<MessMonthRange>(() =>
    isValidMonthKey(monthParam)
      ? getMessMonthRangeFromKey(monthParam, monthStartDay)
      : currentMonthRange
  );
  const [summary, setSummary] = useState<FundBalanceSummary | null>(null);
  const [depositsUpToMonth, setDepositsUpToMonth] = useState<DepositEntry[]>([]);
  const [requests, setRequests] = useState<DepositRequestEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [defaultAddMemberId, setDefaultAddMemberId] = useState<string | null>(null);
  const [editingDeposit, setEditingDeposit] = useState<DepositEntry | null>(null);
  const [requestSheetOpen, setRequestSheetOpen] = useState(false);
  const [detailDeposit, setDetailDeposit] = useState<DepositEntry | null>(null);
  const [historyMember, setHistoryMember] = useState<MessMember | null>(null);
  const [reqBusyId, setReqBusyId] = useState<string | null>(null);
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [trxSearch, setTrxSearch] = useState('');
  const [dupConfirm, setDupConfirm] = useState<{
    req: DepositRequestEntry;
    existing: DepositEntry;
    reason: string;
  } | null>(null);

  useEffect(() => {
    if (!selectedMess) return;
    if (isValidMonthKey(monthParam)) {
      setMonthRange(
        getMessMonthRangeFromKey(monthParam, selectedMess.monthStartDay)
      );
    } else {
      setMonthRange(getMessMonthRange(todayYMD, selectedMess.monthStartDay));
    }
  }, [selectedMess?.id, selectedMess?.monthStartDay, todayYMD, monthParam]);

  const loadData = useCallback(async () => {
    if (!selectedMess) return;
    setLoading(true);
    setLoadError(false);
    try {
      const snap = await fetchFundBalanceSnapshot(selectedMess.id, monthRange);
      setSummary(snap.summary);
      setDepositsUpToMonth(snap.depositsUpToMonth);
      setRequests(snap.depositRequests);
    } catch (err) {
      console.error('Failed to load deposits & fund balance:', err);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [selectedMess, monthRange]);

  useEffect(() => {
    if (selectedMess) {
      void loadData();
    }
  }, [selectedMess, loadData]);

  const memberById = useMemo(() => buildMemberLookupById(members), [members]);

  const myMember = useMemo(
    () => (user ? members.find((m) => m.uid === user.uid) ?? null : null),
    [members, user]
  );

  const memberFilterId = useMemo(() => {
    if (!rawMemberParam) return null;
    if (rawMemberParam === 'me') {
      return myMember?.id ?? user?.uid ?? null;
    }
    return rawMemberParam;
  }, [rawMemberParam, myMember?.id, user?.uid]);

  useEffect(() => {
    if (!selectedMess || messesLoading || actionParam !== 'add') return;
    const isMgr =
      selectedMess.myStatus === 'active' &&
      (selectedMess.myRole === 'manager' || selectedMess.myIsHelper);
    const isClosed =
      monthsByKey.get(monthRange.monthKey)?.status === 'closed';
    const isFut = monthRange.monthKey > currentMonthRange.monthKey;
    if (isMgr && !isClosed && !isFut) {
      setEditingDeposit(null);
      setDefaultAddMemberId(memberFilterId);
      setAddSheetOpen(true);
    }
    const next = new URLSearchParams(searchParams);
    next.delete('action');
    setSearchParams(next, { replace: true });
  }, [
    actionParam,
    selectedMess,
    messesLoading,
    monthsByKey,
    monthRange.monthKey,
    currentMonthRange.monthKey,
    memberFilterId,
    searchParams,
    setSearchParams,
  ]);

  const monthDeposits = useMemo(
    () =>
      depositsUpToMonth.filter(
        (d) => d.date >= monthRange.startDate && d.date <= monthRange.endDate
      ),
    [depositsUpToMonth, monthRange.startDate, monthRange.endDate]
  );

  const memberMonthRows = useMemo(
    () =>
      computeMemberMonthDeposits({
        members,
        deposits: depositsUpToMonth,
        monthStartDate: monthRange.startDate,
        monthEndDate: monthRange.endDate,
      }),
    [members, depositsUpToMonth, monthRange.startDate, monthRange.endDate]
  );

  const filterTargetIds = useMemo(() => {
    if (!memberFilterId) return null;
    const ids = new Set<string>([memberFilterId]);
    const matched = memberById.get(memberFilterId);
    if (matched) {
      ids.add(matched.id);
      if (matched.previousMemberId) ids.add(matched.previousMemberId);
    }
    return ids;
  }, [memberFilterId, memberById]);

  const filteredMonthDeposits = useMemo(() => {
    if (!filterTargetIds) return monthDeposits;
    return monthDeposits.filter((d) => filterTargetIds.has(d.memberId));
  }, [monthDeposits, filterTargetIds]);

  const searchedMonthDeposits = useMemo(() => {
    const needle = trxSearch.trim().toUpperCase();
    return filteredMonthDeposits.filter((d) => {
      if (methodFilter !== 'all' && d.method !== methodFilter) return false;
      if (!needle) return true;
      const ownerName = memberById.get(d.memberId)?.name ?? '';
      return (
        (d.trxId ?? '').toUpperCase().includes(needle) ||
        ownerName.toUpperCase().includes(needle)
      );
    });
  }, [filteredMonthDeposits, methodFilter, trxSearch, memberById]);

  const depositDateGroups = useMemo(
    () => groupDepositsByDate(searchedMonthDeposits),
    [searchedMonthDeposits]
  );

  const filteredMemberObj = memberFilterId ? memberById.get(memberFilterId) ?? null : null;

  const clearMemberFilter = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('member');
    setSearchParams(next, { replace: true });
  };

  const pendingRequests = useMemo(
    () => requests.filter((r) => r.status === 'pending'),
    [requests]
  );

  const myRequests = useMemo(() => {
    if (!user) return [];
    const prevId = myMember?.previousMemberId ?? null;
    return requests.filter(
      (r) => r.memberId === user.uid || (prevId !== null && r.memberId === prevId)
    );
  }, [requests, user, myMember?.previousMemberId]);

  const memberHistoryList = useMemo(() => {
    if (!historyMember) return [];
    const prevId = historyMember.previousMemberId ?? null;
    return depositsUpToMonth
      .filter(
        (d) =>
          d.memberId === historyMember.id ||
          (prevId !== null && d.memberId === prevId)
      )
      .sort((a, b) => {
        if (b.date !== a.date) return b.date.localeCompare(a.date);
        return (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0);
      });
  }, [historyMember, depositsUpToMonth]);

  const memberHistoryTotal = useMemo(
    () =>
      memberHistoryList.reduce(
        (acc, d) => (d.status === 'confirmed' ? roundTaka(acc + d.amount) : acc),
        0
      ),
    [memberHistoryList]
  );

  const myQueuedDepositRequests = useMemo(
    () =>
      selectedMess
        ? outboxItems.filter(
            (q) =>
              q.kind === 'deposit_request_create' && q.messId === selectedMess.id
          )
        : [],
    [outboxItems, selectedMess]
  );

  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-32 rounded-lg bg-[#EAF4EE] animate-pulse" />
        </header>
        <p className="py-8 text-center text-xs font-medium text-[#5B6B62]">
          {bi('জমা লোড হচ্ছে…', 'Loading deposits…')}
        </p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!selectedMess) {
    return <Navigate to="/app" replace />;
  }

  const isActiveMember = selectedMess.myStatus === 'active';
  const isActiveManager = selectedMess.myRole === 'manager' && isActiveMember;
  const canManageDeposits = isActiveManager || (isActiveMember && selectedMess.myIsHelper);
  const depositAuditRole: 'manager' | 'member' = isActiveManager ? 'manager' : 'member';
  const depositHelperPrefix = !isActiveManager && canManageDeposits ? '[সহকারী] ' : '';
  const messQuery = '';
  const isCurrentMonth = monthRange.monthKey === currentMonthRange.monthKey;
  const isFutureMonth = monthRange.monthKey > currentMonthRange.monthKey;

  const closedMonthRecord = (() => {
    const rec = monthsByKey.get(monthRange.monthKey);
    return rec && rec.status === 'closed' ? rec : null;
  })();
  const isMonthClosed = Boolean(closedMonthRecord);
  const isCurrentMonthClosed =
    monthsByKey.get(currentMonthRange.monthKey)?.status === 'closed';

  const handleConfirmRequest = async (
    req: DepositRequestEntry,
    duplicateReason?: string
  ) => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    const reqMonthKey = getMessMonthRange(
      req.date,
      selectedMess.monthStartDay
    ).monthKey;
    if (isMonthClosed || monthsByKey.get(reqMonthKey)?.status === 'closed') {
      showToast(getLockedMonthToast(lang));
      return;
    }
    if (!canManageDeposits || reqBusyId) return;
    // Prompt 24: warn before confirming a request whose TrxID already exists.
    const reqTrxId = normalizeTrxId(req.trxId);
    if (reqTrxId && duplicateReason === undefined) {
      try {
        const allDeposits = await fetchDepositsUpToDate(
          selectedMess.id,
          '9999-12-31'
        );
        const existing = findDuplicateTrxDeposit(allDeposits, reqTrxId);
        if (existing) {
          setDupConfirm({ req, existing, reason: '' });
          return;
        }
      } catch (err) {
        console.warn('Duplicate TrxID check skipped:', err);
      }
    }
    setReqBusyId(req.id);
    try {
      await confirmDepositRequest({
        messId: selectedMess.id,
        request: req,
        managerUid: user.uid,
        duplicateTrxReason: duplicateReason ?? null,
      });
      setDupConfirm(null);
      const member = memberById.get(req.memberId);
      const memberName = member?.name ?? 'সদস্য';
      void appendAuditLog(selectedMess.id, {
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || 'ম্যানেজার',
        actorRole: depositAuditRole,
        type: 'deposit',
        monthKey: reqMonthKey,
        memberId: req.memberId,
        text: `${depositHelperPrefix}${memberName}-এর ${formatTaka(req.amount)} জমার অনুরোধ নিশ্চিত করেছেন${reqTrxId ? ` (TrxID: ${reqTrxId})` : ''}${duplicateReason ? ` — একই TrxID আবার সেভের কারণ: ${duplicateReason}` : ''}`,
        before: 'অপেক্ষমাণ',
        after: 'নিশ্চিত',
      });
      void notifyDepositDecision({
        messId: selectedMess.id,
        recipientUid: member?.uid ?? req.memberId,
        actorUid: user.uid,
        confirmed: true,
        amount: req.amount,
        method: req.method,
        entryId: req.id,
      });
      showToast(bi('জমা নিশ্চিত করা হয়েছে ✓', 'Deposit confirmed ✓'));
      await loadData();
    } catch (err) {
      console.error('Confirm deposit request failed:', err);
      showToast(bi('নিশ্চিত করা যায়নি। আবার চেষ্টা করুন।', 'Could not confirm. Try again.'));
    } finally {
      setReqBusyId(null);
    }
  };

  const handleRejectRequest = async (req: DepositRequestEntry) => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    const reqMonthKey = getMessMonthRange(
      req.date,
      selectedMess.monthStartDay
    ).monthKey;
    if (isMonthClosed || monthsByKey.get(reqMonthKey)?.status === 'closed') {
      showToast(getLockedMonthToast(lang));
      return;
    }
    if (!canManageDeposits || reqBusyId) return;
    setReqBusyId(req.id);
    try {
      await rejectDepositRequest({
        messId: selectedMess.id,
        requestId: req.id,
        managerUid: user.uid,
      });
      const member = memberById.get(req.memberId);
      const memberName = member?.name ?? 'সদস্য';
      void appendAuditLog(selectedMess.id, {
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || 'ম্যানেজার',
        actorRole: depositAuditRole,
        type: 'deposit',
        monthKey: reqMonthKey,
        memberId: req.memberId,
        text: `${depositHelperPrefix}${memberName}-এর ${formatTaka(req.amount)} জমার অনুরোধ বাতিল করেছেন`,
        before: 'অপেক্ষমাণ',
        after: 'বাতিল',
      });
      void notifyDepositDecision({
        messId: selectedMess.id,
        recipientUid: member?.uid ?? req.memberId,
        actorUid: user.uid,
        confirmed: false,
        amount: req.amount,
        method: req.method,
        entryId: req.id,
      });
      showToast(bi('অনুরোধ বাতিল করা হয়েছে', 'Request rejected'));
      await loadData();
    } catch (err) {
      console.error('Reject deposit request failed:', err);
      showToast(bi('বাতিল করা যায়নি। আবার চেষ্টা করুন।', 'Could not reject. Try again.'));
    } finally {
      setReqBusyId(null);
    }
  };

  const handleDepositSaved = (savedDate: string) => {
    if (savedDate < monthRange.startDate || savedDate > monthRange.endDate) {
      setMonthRange(getMessMonthRange(savedDate, selectedMess.monthStartDay));
    } else {
      void loadData();
    }
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Top Sticky Header (Mobile only — Desktop uses unified DesktopSidebarShell header) */}
      <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4]">
        <div className="max-w-[1280px] mx-auto h-full px-4 flex items-center gap-3">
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
              {bi('জমা টাকা', 'Deposits')}
            </h1>
            <p className="text-xs font-medium text-[#5B6B62] truncate">
              {selectedMess.name}
            </p>
          </div>
        </div>
      </header>

      <OfflineBanner />

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 xl:px-8 py-5 pb-12 space-y-5">
        {/* 1. Month Header Bar */}
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft px-3 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              aria-label={bi('আগের মাস', 'Previous month')}
              onClick={() =>
                setMonthRange((prev) =>
                  shiftMessMonth(prev.startDate, selectedMess.monthStartDay, -1)
                )
              }
              className="w-11 h-11 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <div className="min-w-0 px-1">
              <div className="text-base sm:text-lg font-bold text-[#14201A] truncate tabular-nums">
                {monthRange.label}
              </div>
            </div>

            <button
              type="button"
              aria-label={bi('পরের মাস', 'Next month')}
              onClick={() =>
                setMonthRange((prev) =>
                  shiftMessMonth(prev.startDate, selectedMess.monthStartDay, 1)
                )
              }
              className="w-11 h-11 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          {!isCurrentMonth && (
            <button
              type="button"
              onClick={() => setMonthRange(currentMonthRange)}
              className="min-h-[38px] px-3 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] hover:bg-[#DCECE3] text-xs font-bold shrink-0 cursor-pointer"
            >
              {bi('এই মাস', 'This month')}
            </button>
          )}
        </section>

        {/* Closed Month Lock Banner */}
        {closedMonthRecord && (
          <ClosedMonthLockBanner record={closedMonthRecord} />
        )}

        {/* 2. Distinct White Fund Balance Card (Green Border / Red Border when Negative) */}
        <section
          className={`rounded-2xl bg-white shadow-soft p-5 sm:p-6 border-2 ${
            summary?.isNegative
              ? 'border-[#DC2626]/40'
              : 'border-[#0B5D3B]/30'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs sm:text-sm font-bold text-[#5B6B62]">
                {bi('মেস ফান্ডে আছে', 'Mess Fund balance')}
              </div>
              <div
                className={`mt-1 text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums ${
                  summary?.isNegative ? 'text-[#DC2626]' : 'text-[#0B5D3B]'
                }`}
              >
                {loading && !summary
                  ? '—'
                  : formatSignedTaka(summary?.balance ?? 0)}
              </div>
            </div>

            <span
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                summary?.isNegative
                  ? 'bg-[#FEF2F2] text-[#DC2626]'
                  : 'bg-[#EAF4EE] text-[#0B5D3B]'
              }`}
            >
              <Wallet className="w-6 h-6" />
            </span>
          </div>

          {summary?.isNegative && (
            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#FEF2F2] border border-[#DC2626]/25 px-3 py-1 text-xs font-bold text-[#DC2626]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{bi('ফান্ডে টাকা কম আছে', 'Fund balance is negative')}</span>
            </div>
          )}

          {/* Formula Breakdown (Always visible — no magic numbers) */}
          <div className="mt-4 pt-4 border-t border-[#E3E9E4] space-y-1.5 text-xs sm:text-sm font-semibold text-[#5B6B62] tabular-nums">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                {bi('মোট জমা:', 'Total deposits:')} {loading && !summary ? '—' : formatTaka(summary?.totalDeposits ?? 0)}
              </span>
              <span className="text-[#CBD5CF]">·</span>
              <span>
                {bi('ফান্ড থেকে বাজার:', 'Fund bazar:')} {loading && !summary ? '—' : formatTaka(summary?.totalFundBazar ?? 0)}
              </span>
              <span className="text-[#CBD5CF]">·</span>
              <span>
                {bi('ফান্ড থেকে ফিক্সড খরচ:', 'Fund fixed costs:')}{' '}
                {loading && !summary ? '—' : formatTaka(summary?.totalFundFixedCosts ?? 0)}
              </span>
            </div>
            <div className="text-[#0B5D3B] font-bold">
              {bi('এই মাসে জমা:', 'This month deposits:')} {loading && !summary ? '—' : formatTaka(summary?.monthDeposits ?? 0)}
            </div>
          </div>
        </section>

        {/* 3. Role-Appropriate Action Button */}
        {canManageDeposits && !isFutureMonth && (
          <button
            type="button"
            aria-disabled={isMonthClosed}
            onClick={() => {
              if (isMonthClosed) {
                showToast(getLockedMonthToast(lang));
                return;
              }
              setEditingDeposit(null);
              setDefaultAddMemberId(memberFilterId);
              setAddSheetOpen(true);
            }}
            className={`w-full min-h-[52px] px-5 rounded-xl font-bold text-base shadow-soft inline-flex items-center justify-center gap-2 transition-colors ${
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
            <span>{bi('জমা যোগ করুন', 'Add deposit')}</span>
          </button>
        )}

        {isActiveMember && !canManageDeposits && (
          <button
            type="button"
            aria-disabled={isMonthClosed || isCurrentMonthClosed}
            onClick={() => {
              if (isMonthClosed || isCurrentMonthClosed) {
                showToast(getLockedMonthToast(lang));
                return;
              }
              setRequestSheetOpen(true);
            }}
            className={`w-full min-h-[52px] px-5 rounded-xl border-2 font-bold text-base shadow-soft inline-flex items-center justify-center gap-2 transition-colors ${
              isMonthClosed || isCurrentMonthClosed
                ? 'bg-[#F7F8F5] border-[#E3E9E4] text-[#5B6B62] cursor-not-allowed'
                : 'bg-white border-[#0B5D3B] text-[#0B5D3B] hover:bg-[#EAF4EE] cursor-pointer'
            }`}
          >
            {isMonthClosed || isCurrentMonthClosed ? (
              <Lock className="w-4 h-4" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            <span>{bi('জমা জানান', 'Report deposit')}</span>
          </button>
        )}

        {/* Prompt 24: duplicate TrxID confirm-save with reason */}
        {dupConfirm && (
          <section
            className="rounded-2xl bg-[#FFFBEB] border-2 border-[#F97316]/60 shadow-soft p-4 sm:p-5 space-y-3"
            role="alert"
          >
            <h2 className="text-sm sm:text-base font-extrabold text-[#92400E]">
              {bi('সাবধান! একই TrxID আবার আসছে', 'Warning! Duplicate TrxID')}
            </h2>
            <p className="text-sm font-semibold text-[#7C2D12]">
              {bi(
                `TrxID ${normalizeTrxId(dupConfirm.req.trxId)} দিয়ে আগেই জমা আছে — ${memberById.get(dupConfirm.existing.memberId)?.name ?? 'সদস্য'}, ${formatTaka(dupConfirm.existing.amount)}, ${dupConfirm.existing.date}। তবু নিশ্চিত করতে কারণ লিখুন (ইতিহাসে থাকবে)।`,
                `TrxID ${normalizeTrxId(dupConfirm.req.trxId)} already has a deposit — ${memberById.get(dupConfirm.existing.memberId)?.name ?? 'member'}, ${formatTaka(dupConfirm.existing.amount)}, ${dupConfirm.existing.date}. To confirm anyway, write a reason (kept in history).`
              )}
            </p>
            <input
              type="text"
              maxLength={200}
              value={dupConfirm.reason}
              placeholder={bi('কারণ লিখুন', 'Write the reason')}
              onChange={(e) =>
                setDupConfirm({ ...dupConfirm, reason: e.target.value })
              }
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#F97316]/50 text-sm text-[#14201A] focus:outline-none focus:border-[#F97316]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!dupConfirm.reason.trim() || reqBusyId !== null}
                onClick={() =>
                  void handleConfirmRequest(
                    dupConfirm.req,
                    dupConfirm.reason.trim()
                  )
                }
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-sm disabled:opacity-50 cursor-pointer"
              >
                {bi('কারণসহ নিশ্চিত করুন', 'Confirm with reason')}
              </button>
              <button
                type="button"
                onClick={() => setDupConfirm(null)}
                className="min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] bg-white font-bold text-sm text-[#14201A] cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </section>
        )}

        {/* 4. Manager / Helper Pending Deposit Requests */}
        {canManageDeposits && pendingRequests.length > 0 && (
          <section className="rounded-2xl bg-[#FFFBEB] border-2 border-[#D97706]/40 shadow-soft overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#D97706]/25 flex items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-bold text-[#92400E] tabular-nums">
                {bi('জমা নিশ্চিতকরণের অনুরোধ', 'Pending deposit requests')} ({pendingRequests.length})
              </h2>
            </div>

            <div className="divide-y divide-[#D97706]/20">
              {pendingRequests.map((req) => {
                const m = memberById.get(req.memberId);
                const isBusy = reqBusyId === req.id;
                return (
                  <div key={req.id} className="p-4 space-y-3 bg-white/80">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#14201A]">
                          {m?.name ?? bi('সদস্য', 'Member')}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[#5B6B62] tabular-nums">
                          <span>{formatDisplayDate(req.date, lang)}</span>
                          <span>·</span>
                          <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2 py-0.5">
                            {getDepositMethodLabel(req.method, lang)}
                          </span>
                        </div>
                        {req.trxId && (
                          <p className="mt-1 text-xs font-bold text-[#0B5D3B] break-all">
                            TrxID: {req.trxId}
                          </p>
                        )}
                        {req.note && (
                          <p className="mt-1 text-xs text-[#5B6B62] break-words">
                            {req.note}
                          </p>
                        )}
                      </div>
                      <div className="text-lg font-extrabold text-[#B45309] tabular-nums shrink-0">
                        {formatTaka(req.amount)}
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-disabled={isMonthClosed}
                        onClick={() => void handleConfirmRequest(req)}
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
                        <span>{t('common.confirm')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-disabled={isMonthClosed}
                        onClick={() => void handleRejectRequest(req)}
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

        {/* 5. Member's Own Sent Deposit Requests (including offline queued) */}
        {((!canManageDeposits && myRequests.length > 0) || myQueuedDepositRequests.length > 0) && (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E3E9E4] flex items-center justify-between">
              <h2 className="text-sm sm:text-base font-bold text-[#14201A]">
                {bi('আমার জানানো জমা', 'My deposit requests')}
              </h2>
              <span className="text-xs font-semibold text-[#5B6B62] tabular-nums">
                {(!canManageDeposits ? myRequests.length : 0) + myQueuedDepositRequests.length}
              </span>
            </div>
            <div className="divide-y divide-[#E3E9E4]">
              {myQueuedDepositRequests.map((q) =>
                q.kind === 'deposit_request_create' ? (
                  <div
                    key={q.id}
                    className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-[#FFFBEB]/60"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-extrabold text-[#14201A] tabular-nums">
                          {formatTaka(q.amount)}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap ${
                            q.syncStatus === 'failed'
                              ? 'bg-[#FEF2F2] text-[#DC2626] border border-[#DC2626]/25'
                              : 'bg-[#FFFBEB] text-[#B45309] border border-[#D97706]/30'
                          }`}
                        >
                          {q.syncStatus === 'failed'
                            ? t('offline.statusFailed')
                            : t('offline.statusPending')}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs font-medium text-[#5B6B62] tabular-nums">
                        {formatDisplayDate(q.date, lang)} · {getDepositMethodLabel(q.method, lang)}
                      </div>
                      {q.syncStatus === 'failed' && q.lastError && (
                        <div className="mt-0.5 text-[11px] font-semibold text-[#DC2626] truncate">
                          {q.lastError}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isOnline && (
                        <button
                          type="button"
                          disabled={syncing}
                          onClick={() => void retryOfflineWrite(q.id)}
                          aria-label={t('offline.retry')}
                          title={t('offline.retry')}
                          className="w-8 h-8 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] disabled:opacity-50 text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                        >
                          {retryingItemId === q.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => discardOfflineWrite(q.id)}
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
              {!canManageDeposits && myRequests.slice(0, 10).map((req) => {
                const badgeClass =
                  req.status === 'confirmed'
                    ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                    : req.status === 'rejected'
                      ? 'bg-[#FEF2F2] text-[#DC2626]'
                      : 'bg-[#FFFBEB] text-[#B45309] border border-[#D97706]/30';
                const badgeLabel =
                  req.status === 'confirmed'
                    ? bi('নিশ্চিত', 'Confirmed')
                    : req.status === 'rejected'
                      ? bi('বাতিল', 'Rejected')
                      : bi('অপেক্ষমাণ', 'Pending');

                return (
                  <div
                    key={req.id}
                    className="px-5 py-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-base font-extrabold text-[#14201A] tabular-nums">
                          {formatTaka(req.amount)}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${badgeClass}`}
                        >
                          {badgeLabel}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs font-medium text-[#5B6B62] tabular-nums">
                        {formatDisplayDate(req.date, lang)} · {getDepositMethodLabel(req.method, lang)}
                        {req.trxId ? ` · TrxID: ${req.trxId}` : ''}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* 6. Per-Member Month Collection List */}
        {memberMonthRows.length > 0 && (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E3E9E4] flex items-center justify-between">
              <h2 className="text-base font-bold text-[#14201A]">
                {bi('সদস্য অনুযায়ী এই মাসের জমা', 'Deposits by member this month')}
              </h2>
              <span className="text-xs font-semibold text-[#5B6B62] tabular-nums">
                {memberMonthRows.length} {bi('জন', 'members')}
              </span>
            </div>

            <div className="divide-y divide-[#E3E9E4]">
              {memberMonthRows.map(({ member, monthTotal }) => {
                const initial = member.name.trim().slice(0, 1).toUpperCase() || 'স';
                const isZero = monthTotal <= 0;
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => setHistoryMember(member)}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {member.photoURL ? (
                        <img
                          src={member.photoURL}
                          alt={member.name}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover border border-[#E3E9E4] shrink-0"
                        />
                      ) : (
                        <span className="w-10 h-10 rounded-full bg-[#EAF4EE] text-[#0B5D3B] font-bold text-sm flex items-center justify-center shrink-0">
                          {initial}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[15px] font-bold text-[#14201A] truncate">
                            {member.name}
                          </span>
                          {member.isOffline && (
                            <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2 py-0.5 text-[10px] font-semibold">
                              {bi('অফলাইন', 'Offline')}
                            </span>
                          )}
                        </div>
                        <div
                          className={`text-xs font-semibold tabular-nums ${
                            isZero ? 'text-[#DC2626]' : 'text-[#5B6B62]'
                          }`}
                        >
                          {isZero
                            ? bi('জমা দেননি', 'Not deposited')
                            : bi(
                                `এই মাসে জমা ${formatTaka(monthTotal)}`,
                                `Deposited this month: ${formatTaka(monthTotal)}`
                              )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {!isZero && (
                        <span className="text-base font-extrabold text-[#0B5D3B] tabular-nums">
                          {formatTaka(monthTotal)}
                        </span>
                      )}
                      <ChevronRight className="w-4 h-4 text-[#5B6B62]" />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Prompt 24: search by TrxID/name + filter by method */}
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 space-y-3">
          <input
            type="search"
            value={trxSearch}
            onChange={(e) => setTrxSearch(e.target.value)}
            placeholder={bi(
              'TrxID বা সদস্যের নাম দিয়ে খুঁজুন',
              'Search by TrxID or member name'
            )}
            aria-label={bi('জমা খুঁজুন', 'Search deposits')}
            className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-base text-[#14201A] placeholder:text-[#5B6B62]/65 focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
          />
          <div className="flex flex-wrap gap-2">
            {['all', ...DEPOSIT_METHOD_CHIPS].map((chip) => {
              const active = methodFilter === chip;
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setMethodFilter(chip)}
                  className={`min-h-[40px] px-3.5 rounded-full text-sm font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-[#F7F8F5] border border-[#E3E9E4] text-[#14201A] hover:bg-[#EAF4EE]'
                  }`}
                >
                  {chip === 'all'
                    ? bi('সব মাধ্যম', 'All methods')
                    : getDepositMethodLabel(chip, lang)}
                </button>
              );
            })}
          </div>
        </section>

        {/* Optional Active Member Filter Pill (from হিসাব detail quick link) */}
        {memberFilterId && (
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#EAF4EE] border border-[#0B5D3B]/20 px-4 py-2.5">
            <span className="text-sm font-bold text-[#0B5D3B] truncate">
              {bi('ফিল্টার:', 'Filter:')} {filteredMemberObj?.name ?? bi('সদস্য', 'Member')}
            </span>
            <button
              type="button"
              onClick={clearMemberFilter}
              className="min-h-[36px] px-3 rounded-xl bg-white border border-[#0B5D3B]/20 text-xs font-bold text-[#0B5D3B] hover:bg-[#F7F8F5] inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>{bi('সব দেখুন', 'Show all')}</span>
            </button>
          </div>
        )}

        {/* 7. Date-Grouped Deposit Ledger */}
        {loadError ? (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] p-6 text-center space-y-3">
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#DC2626]">
              <AlertCircle className="w-4 h-4" />
              <span>
                {bi(
                  'জমার তথ্য লোড করা যায়নি। আবার চেষ্টা করুন।',
                  'Could not load deposits. Please try again.'
                )}
              </span>
            </div>
            <div>
              <button
                type="button"
                onClick={() => void loadData()}
                className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] text-white text-sm font-bold cursor-pointer"
              >
                {t('common.retry')}
              </button>
            </div>
          </section>
        ) : loading ? (
          <div className="space-y-3">
            <div className="space-y-3 animate-pulse">
              <div className="h-24 rounded-2xl bg-white border border-[#E3E9E4]" />
              <div className="h-24 rounded-2xl bg-white border border-[#E3E9E4]" />
            </div>
            <p className="text-center text-xs font-medium text-[#5B6B62]">
              {bi('লোড হচ্ছে…', 'Loading…')}
            </p>
          </div>
        ) : depositDateGroups.length === 0 ? (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-8 text-center flex flex-col items-center">
            <div className="w-14 h-14 rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center mb-4">
              <Wallet className="w-7 h-7" strokeWidth={1.9} />
            </div>
            <p className="text-base font-bold text-[#14201A]">
              {memberFilterId
                ? bi('এই মাসে এই সদস্যের কোনো জমা নেই।', 'No deposits for this member this month.')
                : bi('এই মাসে এখনো জমা যোগ করা হয়নি।', 'No deposits added this month yet.')}
            </p>
          </section>
        ) : (
          <div className="space-y-4">
            {depositDateGroups.map((group) => (
              <section
                key={group.date}
                className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden"
              >
                <div className="px-4 sm:px-5 py-3 bg-[#F7F8F5] border-b border-[#E3E9E4] flex items-center justify-between gap-3">
                  <h3 className="text-xs sm:text-sm font-bold text-[#14201A] tabular-nums">
                    {formatBazarDateGroupLabel(group.date, todayYMD, lang)}
                  </h3>
                  <span className="text-xs sm:text-sm font-extrabold text-[#0B5D3B] tabular-nums">
                    +{formatTaka(group.dayTotal)}
                  </span>
                </div>

                <div className="divide-y divide-[#E3E9E4]">
                  {group.entries.map((dep) => {
                    const m = memberById.get(dep.memberId);
                    const name = m?.name ?? bi('অজানা সদস্য', 'Unknown member');
                    const initial = name.trim().slice(0, 1).toUpperCase() || 'স';
                    const isVoid = dep.status === 'void';
                    return (
                      <button
                        key={dep.id}
                        type="button"
                        onClick={() => setDetailDeposit(dep)}
                        className={`w-full px-4 sm:px-5 py-3.5 text-left flex items-start justify-between gap-3 hover:bg-[#F7F8F5] transition-colors cursor-pointer ${
                          isVoid ? 'opacity-60' : ''
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          {m?.photoURL ? (
                            <img
                              src={m.photoURL}
                              alt={name}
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
                              className={`text-[15px] font-bold text-[#14201A] truncate ${
                                isVoid ? 'line-through' : ''
                              }`}
                            >
                              {name}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-0.5 text-[11px] font-bold">
                                {getDepositMethodLabel(dep.method, lang)}
                              </span>
                              {isVoid && (
                                <span className="rounded-full bg-[#FEF2F2] text-[#DC2626] px-2 py-0.5 text-[11px] font-bold">
                                  {bi('বাতিল', 'Voided')}
                                </span>
                              )}
                              {!isVoid && dep.updatedAt && (
                                <span className="text-[11px] font-semibold text-[#5B6B62]">
                                  {bi('বদলানো হয়েছে', 'Edited')}
                                </span>
                              )}
                            </div>
                            {dep.trxId &&
                              (canManageDeposits ||
                                dep.memberId === myMember?.id ||
                                dep.memberId === user.uid) && (
                                <p className="mt-1 text-xs font-bold text-[#0B5D3B] break-all">
                                  TrxID: {dep.trxId}
                                </p>
                              )}
                            {dep.note && (
                              <p className="mt-1 text-xs text-[#5B6B62] line-clamp-1 break-words">
                                {dep.note}
                              </p>
                            )}
                          </div>
                        </div>

                        <div
                          className={`text-base sm:text-lg font-extrabold tabular-nums shrink-0 ${
                            isVoid
                              ? 'text-[#5B6B62] line-through'
                              : 'text-[#0B5D3B]'
                          }`}
                        >
                          +{formatTaka(dep.amount)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
        {/* Prompt 24: manager fund-alert + budget settings */}
        {isActiveManager && (
          <FinanceAlertSettingsCard
            mess={selectedMess}
            managerUid={user.uid}
            managerName={profile?.name || user.displayName || 'ম্যানেজার'}
            monthKey={currentMonthRange.monthKey}
          />
        )}
      </main>

      {/* Member Deposit History Modal */}
      {historyMember && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setHistoryMember(null);
          }}
        >
          <div className="w-full sm:max-w-lg max-h-[85dvh] bg-white rounded-t-2xl sm:rounded-2xl flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-[#14201A] truncate">
                  {historyMember.name} — {bi('জমার ইতিহাস', 'Deposit history')}
                </h2>
                <div className="text-xs font-bold text-[#0B5D3B] tabular-nums">
                  {bi(
                    `মোট নিশ্চিত জমা (${monthRange.label} পর্যন্ত):`,
                    `Total confirmed deposits (up to ${monthRange.label}):`
                  )}{' '}
                  {formatTaka(memberHistoryTotal)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHistoryMember(null)}
                aria-label={t('common.close')}
                className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#E3E9E4]">
              {memberHistoryList.length === 0 ? (
                <div className="p-8 text-center text-sm font-semibold text-[#5B6B62]">
                  {bi('এখনো কোনো জমা নেই।', 'No deposits yet.')}
                </div>
              ) : (
                memberHistoryList.map((dep) => {
                  const isVoid = dep.status === 'void';
                  return (
                    <button
                      key={dep.id}
                      type="button"
                      onClick={() => {
                        setHistoryMember(null);
                        setDetailDeposit(dep);
                      }}
                      className={`w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] cursor-pointer ${
                        isVoid ? 'opacity-60' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#14201A] tabular-nums">
                          {formatDisplayDate(dep.date, lang)}
                          <span className="ml-2 text-xs font-semibold text-[#0B5D3B]">
                            ({getDepositMethodLabel(dep.method, lang)})
                          </span>
                        </div>
                        {dep.note && (
                          <div className="text-xs text-[#5B6B62] truncate mt-0.5">
                            {dep.note}
                          </div>
                        )}
                      </div>
                      <span
                        className={`text-base font-extrabold tabular-nums shrink-0 ${
                          isVoid
                            ? 'text-[#5B6B62] line-through'
                            : 'text-[#0B5D3B]'
                        }`}
                      >
                        +{formatTaka(dep.amount)}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Manager Add / Edit Deposit Sheet */}
      <DepositEntrySheet
        open={addSheetOpen}
        mess={selectedMess}
        members={members}
        managerUid={user.uid}
        editingDeposit={editingDeposit}
        defaultMemberId={defaultAddMemberId}
        viewedMonthEnd={monthRange.endDate}
        onClose={() => {
          setAddSheetOpen(false);
          setEditingDeposit(null);
          setDefaultAddMemberId(null);
        }}
        onSaved={handleDepositSaved}
      />

      {/* Member Request Deposit Sheet */}
      <DepositRequestSheet
        open={requestSheetOpen}
        messId={selectedMess.id}
        memberUid={user.uid}
        onClose={() => setRequestSheetOpen(false)}
        onSubmitted={() => void loadData()}
      />

      {/* Deposit Detail Sheet */}
      <DepositDetailSheet
        deposit={detailDeposit}
        mess={selectedMess}
        members={members}
        actorUid={user.uid}
        isMonthClosed={isMonthClosed}
        canViewTrx={Boolean(
          detailDeposit &&
            (canManageDeposits ||
              detailDeposit.memberId === myMember?.id ||
              detailDeposit.memberId === user.uid)
        )}
        onClose={() => setDetailDeposit(null)}
        onRequestEdit={(dep) => {
          if (isMonthClosed) {
            showToast(getLockedMonthToast(lang));
            return;
          }
          setEditingDeposit(dep);
          setAddSheetOpen(true);
        }}
        onMutated={() => void loadData()}
      />
    </div>
  );
};
