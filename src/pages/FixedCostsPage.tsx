import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  Lock,
  Plus,
  Receipt,
  Repeat,
} from 'lucide-react';
import { ClosedMonthLockBanner } from '../components/ClosedMonthLockBanner';
import { FixedCostCategoryIcon } from '../components/FixedCostCategoryIcon';
import { FixedCostDetailSheet } from '../components/FixedCostDetailSheet';
import { FixedCostEntrySheet } from '../components/FixedCostEntrySheet';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { bi } from '../lib/i18n';
import {
  getMessMonthRange,
  getMessMonthRangeFromKey,
  getTodayDhakaYMD,
  isValidMonthKey,
  shiftMessMonth,
  type MessMonthRange,
} from '../lib/dateUtils';
import { formatTaka } from '../lib/bazarEngine';
import {
  computeFixedCostsMonthSummary,
  getFixedCostTitle,
  getPaidFromLabel,
  getSplitRuleLabel,
  type FixedCostEntry,
} from '../lib/financeEngine';
import {
  copyFixedCostsAsDrafts,
  fetchFixedCostsForMonth,
} from '../lib/financeService';
import { buildMemberLookupById } from '../lib/messService';
import { appendAuditLog } from '../lib/auditService';
import { getLockedMonthToast } from '../lib/monthCloseEngine';

export const FixedCostsPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const { selectedMess, members, rooms, monthsByKey, messesLoading } = useMess();
  const { showToast } = useToast();
  const { lang, t } = usePreferences();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const monthParam = searchParams.get('month');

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
  const [costs, setCosts] = useState<FixedCostEntry[]>([]);
  const [prevMonthCosts, setPrevMonthCosts] = useState<FixedCostEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [copying, setCopying] = useState(false);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingCost, setEditingCost] = useState<FixedCostEntry | null>(null);
  const [confirmOnSave, setConfirmOnSave] = useState(false);
  const [detailCost, setDetailCost] = useState<FixedCostEntry | null>(null);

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

  const loadMonthCosts = useCallback(async () => {
    if (!selectedMess) return;
    setLoading(true);
    setLoadError(false);
    const prevRange = shiftMessMonth(
      monthRange.startDate,
      selectedMess.monthStartDay,
      -1
    );
    try {
      const [currentList, prevList] = await Promise.all([
        fetchFixedCostsForMonth(selectedMess.id, monthRange.monthKey),
        fetchFixedCostsForMonth(selectedMess.id, prevRange.monthKey),
      ]);
      setCosts(currentList);
      setPrevMonthCosts(prevList);
    } catch (err) {
      console.error('Failed to load fixed costs:', err);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [selectedMess, monthRange.startDate, monthRange.monthKey]);

  useEffect(() => {
    if (selectedMess) {
      void loadMonthCosts();
    }
  }, [selectedMess, loadMonthCosts]);

  const memberById = useMemo(() => buildMemberLookupById(members), [members]);

  const myMember = useMemo(
    () => (user ? members.find((m) => m.uid === user.uid) ?? null : null),
    [members, user]
  );

  const summary = useMemo(
    () => computeFixedCostsMonthSummary(costs, lang),
    [costs, lang]
  );

  const nonVoidCount = useMemo(
    () => costs.filter((c) => c.status !== 'void').length,
    [costs]
  );

  const prevConfirmedCosts = useMemo(
    () => prevMonthCosts.filter((c) => c.status === 'confirmed'),
    [prevMonthCosts]
  );


  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="sticky top-[var(--env-bar-height)] lg:top-[calc(var(--env-bar-height)+64px)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-32 rounded-lg bg-[#EAF4EE] animate-pulse" />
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

  const isActiveManager =
    selectedMess.myRole === 'manager' && selectedMess.myStatus === 'active';
  const messQuery = `?mess=${selectedMess.id}`;
  const isCurrentMonth = monthRange.monthKey === currentMonthRange.monthKey;
  const closedMonthRecord = (() => {
    const rec = monthsByKey.get(monthRange.monthKey);
    return rec && rec.status === 'closed' ? rec : null;
  })();
  const isMonthClosed = Boolean(closedMonthRecord);
  const canCopyLastMonth =
    isActiveManager && !loading && nonVoidCount === 0 && prevConfirmedCosts.length > 0;

  const handleCopyLastMonth = async () => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'));
      return;
    }
    if (isMonthClosed) {
      showToast(getLockedMonthToast(lang));
      return;
    }
    if (!canCopyLastMonth || copying) return;
    setCopying(true);
    try {
      const count = await copyFixedCostsAsDrafts({
        messId: selectedMess.id,
        managerUid: user.uid,
        sourceCosts: prevConfirmedCosts,
        targetMonthRange: monthRange,
        members,
        rooms,
      });
      if (count > 0) {
        void appendAuditLog(selectedMess.id, {
          actorUid: user.uid,
          actorName: profile?.name || user.displayName || 'ম্যানেজার',
          actorRole: 'manager',
          type: 'fixed',
          monthKey: monthRange.monthKey,
          memberId: null,
          text: `গত মাসের ${count}টি ফিক্সড খরচ খসড়া হিসেবে কপি করেছেন`,
          before: null,
          after: `${count}টি খসড়া`,
        });
        showToast(
          bi(
            lang,
            `${count}টি খরচ খসড়া হিসেবে কপি হয়েছে — যাচাই করে নিশ্চিত করুন`,
            `${count} costs copied as drafts — review and confirm`
          )
        );
        await loadMonthCosts();
      }
    } catch (err) {
      console.error('Copy last month fixed costs failed:', err);
      showToast(bi(lang, 'কপি করা যায়নি। আবার চেষ্টা করুন।', 'Could not copy. Please try again.'));
    } finally {
      setCopying(false);
    }
  };

  const handleSaved = (savedMonthKey: string) => {
    if (savedMonthKey !== monthRange.monthKey) {
      setMonthRange(
        getMessMonthRangeFromKey(savedMonthKey, selectedMess.monthStartDay)
      );
    } else {
      void loadMonthCosts();
    }
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Top Sticky Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:top-[calc(var(--env-bar-height)+64px)] z-30 h-16 bg-white border-b border-[#E3E9E4]">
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
              {t('more.fixedCosts')}
            </h1>
            <p className="text-xs font-medium text-[#5B6B62] truncate">
              {selectedMess.name}
            </p>
          </div>
        </div>
      </header>
      <OfflineBanner />

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 py-5 pb-12 space-y-5">
        {/* 1. Month Header Bar */}
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft px-3 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              aria-label={bi(lang, 'আগের মাস', 'Previous month')}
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
              aria-label={bi(lang, 'পরের মাস', 'Next month')}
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
              {bi(lang, 'এই মাস', 'This month')}
            </button>
          )}
        </section>

        {/* Closed Month Lock Banner */}
        {closedMonthRecord && (
          <ClosedMonthLockBanner record={closedMonthRecord} />
        )}

        {/* 2. Summary Card (Category Breakdown + Drafts Banner) */}
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
          <div className="p-5 sm:p-6">
            <div className="text-xs sm:text-sm font-bold text-[#5B6B62]">
              {bi(lang, 'এই মাসের ফিক্সড খরচ', "This month's fixed costs")}
            </div>
            <div className="mt-1 text-3xl sm:text-4xl font-extrabold text-[#14201A] tabular-nums">
              {loading && costs.length === 0
                ? '—'
                : formatTaka(summary.confirmedTotal)}
            </div>

            {summary.byCategory.length > 0 && (
              <div className="mt-4 pt-3.5 border-t border-[#E3E9E4] flex flex-wrap gap-2">
                {summary.byCategory.map((cat) => (
                  <span
                    key={cat.category}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#F7F8F5] border border-[#E3E9E4] px-3 py-1 text-xs font-bold text-[#14201A] tabular-nums"
                  >
                    <FixedCostCategoryIcon
                      category={cat.category}
                      className="w-3.5 h-3.5 text-[#0B5D3B]"
                    />
                    <span>{cat.label}:</span>
                    <span className="text-[#0B5D3B]">{formatTaka(cat.total)}</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {summary.draftCount > 0 && (
            <div className="px-5 py-2.5 bg-[#FFFBEB] border-t border-[#D97706]/25 text-xs sm:text-sm font-bold text-[#92400E] flex items-center gap-2 tabular-nums">
              <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0" />
              <span>
                {bi(
                  lang,
                  `খসড়া: ${summary.draftCount}টি (${formatTaka(summary.draftTotal)}) — হিসাবে ধরা হয়নি`,
                  `Drafts: ${summary.draftCount} (${formatTaka(summary.draftTotal)}) — excluded from Hisab`
                )}
              </span>
            </div>
          )}
        </section>

        {/* 3. Manager Action Buttons */}
        {isActiveManager && (
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={!isOnline}
              title={!isOnline ? t('common.offlineDisabled') : undefined}
              aria-disabled={isMonthClosed || !isOnline}
              onClick={() => {
                if (!isOnline) {
                  showToast(t('common.offlineDisabled'));
                  return;
                }
                if (isMonthClosed) {
                  showToast(getLockedMonthToast(lang));
                  return;
                }
                setEditingCost(null);
                setConfirmOnSave(false);
                setSheetOpen(true);
              }}
              className={`w-full min-h-[52px] px-5 rounded-xl font-bold text-base shadow-soft inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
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
              <span>{bi(lang, 'ফিক্সড খরচ যোগ করুন', 'Add fixed cost')}</span>
            </button>

            {canCopyLastMonth && (
              <button
                type="button"
                disabled={copying || !isOnline}
                title={!isOnline ? t('common.offlineDisabled') : undefined}
                aria-disabled={isMonthClosed || !isOnline}
                onClick={() => void handleCopyLastMonth()}
                className={`w-full min-h-[48px] px-5 rounded-xl border-2 font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  isMonthClosed
                    ? 'bg-[#F7F8F5] border-[#E3E9E4] text-[#5B6B62] cursor-not-allowed'
                    : 'bg-white border-[#0B5D3B] text-[#0B5D3B] hover:bg-[#EAF4EE] cursor-pointer'
                }`}
              >
                {copying ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isMonthClosed ? (
                  <Lock className="w-4 h-4" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                <span>{bi(lang, 'গত মাসের ফিক্সড খরচ কপি করুন', 'Copy last month fixed costs')}</span>
              </button>
            )}
          </div>
        )}

        {/* 4. Fixed Costs List */}
        {loadError ? (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] p-6 text-center space-y-3">
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#DC2626]">
              <AlertCircle className="w-4 h-4" />
              <span>
                {bi(
                  lang,
                  'ফিক্সড খরচ লোড করা যায়নি। আবার চেষ্টা করুন।',
                  'Could not load fixed costs. Please try again.'
                )}
              </span>
            </div>
            <div>
                <button
                type="button"
                onClick={() => void loadMonthCosts()}
                className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] text-white text-sm font-bold cursor-pointer"
              >
                {t('common.retry')}
              </button>
            </div>
          </section>
        ) : loading ? (
          <div className="space-y-3 animate-pulse">
            <div className="h-24 rounded-2xl bg-white border border-[#E3E9E4]" />
            <div className="h-24 rounded-2xl bg-white border border-[#E3E9E4]" />
          </div>
        ) : costs.length === 0 ? (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-8 text-center flex flex-col items-center">
            <div className="w-14 h-14 rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center mb-4">
              <Receipt className="w-7 h-7" strokeWidth={1.9} />
            </div>
            <p className="text-base font-bold text-[#14201A]">
              {bi(
                lang,
                'এই মাসে এখনো ফিক্সড খরচ যোগ করা হয়নি।',
                'No fixed costs added for this month yet.'
              )}
            </p>
          </section>
        ) : (
          <div className="space-y-3">
            {costs.map((cost) => {
              const title = getFixedCostTitle(cost, lang);
              const isDraft = cost.status === 'draft';
              const isVoid = cost.status === 'void';
              const paidByMember = cost.paidByMemberId
                ? memberById.get(cost.paidByMemberId)
                : null;
              const paidShort =
                cost.paidFrom === 'member' && paidByMember
                  ? lang === 'en'
                    ? `${paidByMember.name}'s pocket`
                    : `${paidByMember.name}-এর পকেট`
                  : getPaidFromLabel(cost.paidFrom, 'short', lang);
              const myShareObj = cost.shares.find(
                (s) =>
                  s.memberId === user.uid ||
                  (myMember &&
                    (s.memberId === myMember.id ||
                      (myMember.previousMemberId &&
                        s.memberId === myMember.previousMemberId)))
              );

              return (
                <button
                  key={cost.id}
                  type="button"
                  onClick={() => setDetailCost(cost)}
                  className={`w-full rounded-2xl bg-white border shadow-soft p-4 sm:p-5 text-left transition-colors cursor-pointer block ${
                    isDraft
                      ? 'border-[#D97706]/45 bg-[#FFFDF7]'
                      : isVoid
                        ? 'border-[#E3E9E4] opacity-60'
                        : 'border-[#E3E9E4] hover:border-[#0B5D3B]/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                          isDraft
                            ? 'bg-[#FFFBEB] text-[#D97706]'
                            : 'bg-[#EAF4EE] text-[#0B5D3B]'
                        }`}
                      >
                        <FixedCostCategoryIcon
                          category={cost.category}
                          className="w-5 h-5"
                        />
                      </span>
                      <div className="min-w-0">
                        <div
                          className={`text-base font-bold text-[#14201A] truncate ${
                            isVoid ? 'line-through' : ''
                          }`}
                        >
                          {title}
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              cost.paidFrom === 'fund'
                                ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                                : 'bg-[#FFF7ED] text-[#C2410C]'
                            }`}
                          >
                            {paidShort}
                          </span>
                          <span className="rounded-full bg-[#F7F8F5] border border-[#E3E9E4] text-[#5B6B62] px-2.5 py-0.5 text-[11px] font-semibold">
                            {getSplitRuleLabel(cost.splitRule, 'short', lang)}
                          </span>
                          {cost.recurring && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7ED] text-[#C2410C] px-2 py-0.5 text-[11px] font-bold">
                              <Repeat className="w-3 h-3" />
                              <span>{bi(lang, 'প্রতি মাসে', 'Recurring')}</span>
                            </span>
                          )}
                          {isDraft && (
                            <span className="rounded-full bg-[#FFFBEB] border border-[#D97706]/35 text-[#B45309] px-2.5 py-0.5 text-[11px] font-bold">
                              {bi(lang, 'খসড়া — যাচাই করুন', 'Draft — verify')}
                            </span>
                          )}
                          {isVoid && (
                            <span className="rounded-full bg-[#FEF2F2] text-[#DC2626] px-2.5 py-0.5 text-[11px] font-bold">
                              {t('common.cancel')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div
                        className={`text-lg sm:text-xl font-extrabold tabular-nums ${
                          isVoid
                            ? 'text-[#5B6B62] line-through'
                            : isDraft
                              ? 'text-[#B45309]'
                              : 'text-[#14201A]'
                        }`}
                      >
                        {formatTaka(cost.amount)}
                      </div>
                      {!isVoid && myShareObj && (
                        <div className="mt-1 inline-block rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-0.5 text-[11px] font-bold tabular-nums">
                          {bi(lang, 'আমার ভাগ:', 'My share:')} {formatTaka(myShareObj.share)}
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>

      {/* Add / Edit Fixed Cost Sheet */}
      <FixedCostEntrySheet
        open={sheetOpen}
        mess={selectedMess}
        members={members}
        rooms={rooms}
        managerUid={user.uid}
        viewedMonthRange={monthRange}
        editingCost={editingCost}
        confirmOnSave={confirmOnSave}
        onClose={() => {
          setSheetOpen(false);
          setEditingCost(null);
          setConfirmOnSave(false);
        }}
        onSaved={handleSaved}
      />

      {/* Detail Sheet */}
      <FixedCostDetailSheet
        cost={detailCost}
        mess={selectedMess}
        members={members}
        actorUid={user.uid}
        isMonthClosed={isMonthClosed}
        onClose={() => setDetailCost(null)}
        onRequestEdit={(c, shouldConfirm) => {
          if (!isOnline) {
            showToast(t('common.offlineDisabled'));
            return;
          }
          if (isMonthClosed) {
            showToast(getLockedMonthToast(lang));
            return;
          }
          setEditingCost(c);
          setConfirmOnSave(Boolean(shouldConfirm));
          setSheetOpen(true);
        }}
        onMutated={() => void loadMonthCosts()}
      />
    </div>
  );
};
