import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCheck,
  Clock,
  Inbox,
  Loader2,
  Plus,
  X,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useToast } from '../contexts/ToastContext';
import {
  formatDisplayDate,
  formatTimestampDhakaDateTime,
} from '../lib/dateUtils';
import {
  getEnabledMeals,
  MEAL_LABELS,
  mealEntryKey,
  resolveMemberDayMeal,
  type MealEntry,
  type MealSettings,
  type MealType,
} from '../lib/mealEngine';
import { fetchMealsForDate } from '../lib/mealService';
import {
  getMealRequestStatusLabel,
  getMealRequestTypeLabel,
  isRangeRequestType,
  MEAL_REQUEST_CONSTRAINTS,
  type MealRequest,
  type MealRequestType,
} from '../lib/mealRequestEngine';
import {
  approveMealRequestsBatch,
  cancelMealRequest,
  rejectMealRequest,
} from '../lib/mealRequestService';
import type { MessMember } from '../lib/messService';
import type { MonthRecord } from '../lib/monthCloseEngine';

interface MealRequestsInboxProps {
  messId: string;
  isManager: boolean;
  actorRole?: 'manager' | 'member';
  viewerUid: string;
  viewerName: string;
  members: MessMember[];
  settings: MealSettings;
  monthStartDay: number;
  monthsByKey: ReadonlyMap<string, MonthRecord>;
  requests: MealRequest[];
  loading: boolean;
  isMonthClosed: boolean;
  onMealsMutated: (entries: MealEntry[]) => void;
  onNewRequest: () => void;
}

export const MealRequestsInbox: React.FC<MealRequestsInboxProps> = ({
  messId,
  isManager,
  actorRole,
  viewerUid,
  viewerName,
  members,
  settings,
  monthStartDay,
  monthsByKey,
  requests,
  loading,
  isMonthClosed,
  onMealsMutated,
  onNewRequest,
}) => {
  const { lang, bi } = usePreferences();
  const isOnline = useOnlineStatus();
  const { showToast } = useToast();

  const [subTab, setSubTab] = useState<'pending' | 'history'>('pending');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusyType, setBulkBusyType] = useState<MealRequestType | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState<string>('');
  const [previewEntriesByKey, setPreviewEntriesByKey] = useState<
    Map<string, MealEntry>
  >(() => new Map());

  const membersById = useMemo(() => {
    const m = new Map<string, MessMember>();
    for (const member of members) {
      m.set(member.id, member);
    }
    return m;
  }, [members]);

  const pendingRequests = useMemo(
    () => requests.filter((r) => r.status === 'pending'),
    [requests]
  );

  const historyRequests = useMemo(
    () => requests.filter((r) => r.status !== 'pending'),
    [requests]
  );

  // Group pending requests by type to show bulk approve when 2+ share same type
  const bulkApproveGroups = useMemo(() => {
    if (!isManager) return [];
    const byType = new Map<MealRequestType, MealRequest[]>();
    for (const r of pendingRequests) {
      const list = byType.get(r.type) ?? [];
      list.push(r);
      byType.set(r.type, list);
    }
    return Array.from(byType.entries())
      .filter(([, list]) => list.length >= 2)
      .map(([type, list]) => ({ type, list }));
  }, [isManager, pendingRequests]);

  // Fetch current meal board snapshot for pending request startDates so manager sees live member state
  const pendingDatesKey = useMemo(() => {
    const dates = Array.from(new Set(pendingRequests.map((r) => r.startDate))).sort();
    return dates.slice(0, 10).join(',');
  }, [pendingRequests]);

  useEffect(() => {
    if (!pendingDatesKey) return;
    let active = true;
    const dates = pendingDatesKey.split(',').filter(Boolean);

    void Promise.all(
      dates.map((d) => fetchMealsForDate(messId, d, settings).catch(() => []))
    ).then((results) => {
      if (!active) return;
      const map = new Map<string, MealEntry>();
      for (const dayList of results) {
        for (const item of dayList) {
          map.set(mealEntryKey(item.date, item.memberId), item);
        }
      }
      setPreviewEntriesByKey(map);
    });

    return () => {
      active = false;
    };
  }, [messId, pendingDatesKey, settings]);

  const enabledMeals = useMemo(() => getEnabledMeals(settings), [settings]);

  const formatSlots = (meals: MealType[]) =>
    meals
      .map((m) =>
        lang === 'en'
          ? m === 'breakfast'
            ? 'Breakfast'
            : m === 'lunch'
              ? 'Lunch'
              : 'Dinner'
          : MEAL_LABELS[m].full
      )
      .join(' · ');

  const formatCurrentMealState = (req: MealRequest): string | null => {
    const target = membersById.get(req.memberId);
    if (!target) return null;
    const existing = previewEntriesByKey.get(mealEntryKey(req.startDate, target.id));
    const current = resolveMemberDayMeal(target, req.startDate, existing, settings);
    if (current.eligibility !== 'eligible') return null;

    const parts = enabledMeals.map((m) => {
      const label =
        lang === 'en'
          ? m === 'breakfast'
            ? 'B'
            : m === 'lunch'
              ? 'L'
              : 'D'
          : MEAL_LABELS[m].short;
      const mark = current[m] ? '✓' : '✗';
      const g = current.guests[m] > 0 ? ` (+${current.guests[m]})` : '';
      return `${label} ${mark}${g}`;
    });
    return parts.join(' · ');
  };

  const handleApproveSingle = async (req: MealRequest) => {
    if (!isOnline) {
      showToast(bi('অফলাইনে অনুমোদন করা যায় না।', 'Cannot approve offline.'), 'error');
      return;
    }
    setBusyId(req.id);
    try {
      const res = await approveMealRequestsBatch({
        messId,
        requests: [req],
        membersById,
        settings,
        monthStartDay,
        monthsByKey,
        actorUid: viewerUid,
        actorName: viewerName,
        actorRole,
      });
      onMealsMutated(res.writtenEntries);
      showToast(bi('অনুরোধ অনুমোদিত হয়েছে ✓', 'Request approved ✓'));
    } catch (err) {
      console.error('Approve meal request failed:', err);
      showToast(
        err instanceof Error
          ? err.message
          : bi('অনুমোদন করা যায়নি।', 'Could not approve request.'),
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkApproveType = async (
    type: MealRequestType,
    list: MealRequest[]
  ) => {
    if (!isOnline) {
      showToast(bi('অফলাইনে অনুমোদন করা যায় না।', 'Cannot approve offline.'), 'error');
      return;
    }
    setBulkBusyType(type);
    try {
      const res = await approveMealRequestsBatch({
        messId,
        requests: list,
        membersById,
        settings,
        monthStartDay,
        monthsByKey,
        actorUid: viewerUid,
        actorName: viewerName,
        actorRole,
      });
      onMealsMutated(res.writtenEntries);
      showToast(
        bi(
          `${res.approvedCount}টি অনুরোধ একসাথে অনুমোদিত হয়েছে ✓`,
          `${res.approvedCount} requests approved together ✓`
        )
      );
    } catch (err) {
      console.error('Bulk approve failed:', err);
      showToast(
        err instanceof Error
          ? err.message
          : bi('একসাথে অনুমোদন করা যায়নি।', 'Could not bulk approve.'),
        'error'
      );
    } finally {
      setBulkBusyType(null);
    }
  };

  const handleReject = async (req: MealRequest) => {
    if (!isOnline) {
      showToast(bi('অফলাইনে বাতিল করা যায় না।', 'Cannot reject offline.'), 'error');
      return;
    }
    setBusyId(req.id);
    try {
      await rejectMealRequest({
        messId,
        request: req,
        rejectReason: rejectReasonInput.trim() || null,
        actorUid: viewerUid,
        actorName: viewerName,
        actorRole,
        monthStartDay,
      });
      setRejectingId(null);
      setRejectReasonInput('');
      showToast(bi('অনুরোধ বাতিল করা হয়েছে', 'Request rejected'));
    } catch (err) {
      console.error('Reject meal request failed:', err);
      showToast(
        bi('বাতিল করা যায়নি। আবার চেষ্টা করুন।', 'Could not reject request.'),
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelOwn = async (req: MealRequest) => {
    if (!isOnline) {
      showToast(bi('অফলাইনে প্রত্যাহার করা যায় না।', 'Cannot cancel offline.'), 'error');
      return;
    }
    setBusyId(req.id);
    try {
      await cancelMealRequest({
        messId,
        requestId: req.id,
        actorUid: viewerUid,
        actorName: viewerName,
      });
      showToast(bi('অনুরোধ প্রত্যাহার করা হয়েছে', 'Request cancelled'));
    } catch (err) {
      console.error('Cancel own meal request failed:', err);
      showToast(bi('প্রত্যাহার করা যায়নি।', 'Could not cancel request.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const statusPillClass = (status: MealRequest['status']) => {
    switch (status) {
      case 'approved':
        return 'bg-[#EAF4EE] text-[#0B5D3B]';
      case 'rejected':
        return 'bg-[#FEF2F2] text-[#DC2626]';
      case 'expired':
        return 'bg-[#FFFBEB] text-[#B45309]';
      case 'cancelled':
        return 'bg-[#F7F8F5] text-[#5B6B62] border border-[#E3E9E4]';
      case 'pending':
      default:
        return 'bg-[#FFF7ED] text-[#C2410C]';
    }
  };

  const visibleList = subTab === 'pending' ? pendingRequests : historyRequests;

  return (
    <div className="space-y-4">
      {/* Header + Sub-tabs + New Request CTA */}
      <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-1">
            <button
              type="button"
              onClick={() => setSubTab('pending')}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                subTab === 'pending'
                  ? 'bg-[#0B5D3B] text-white'
                  : 'text-[#5B6B62] hover:text-[#14201A]'
              }`}
            >
              <span>{bi('অপেক্ষমাণ', 'Pending')}</span>
              {pendingRequests.length > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums ${
                    subTab === 'pending'
                      ? 'bg-white/20 text-white'
                      : 'bg-[#FFF7ED] text-[#F97316]'
                  }`}
                >
                  {pendingRequests.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('history')}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                subTab === 'history'
                  ? 'bg-[#0B5D3B] text-white'
                  : 'text-[#5B6B62] hover:text-[#14201A]'
              }`}
            >
              <span>{bi('ইতিহাস', 'History')}</span>
              {historyRequests.length > 0 && (
                <span className="text-[11px] opacity-80 tabular-nums">
                  ({historyRequests.length})
                </span>
              )}
            </button>
          </div>

          <button
            type="button"
            disabled={isMonthClosed}
            onClick={onNewRequest}
            className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{bi('নতুন অনুরোধ', 'New request')}</span>
          </button>
        </div>

        {/* Manager Bulk Approve Same-Type Bar */}
        {subTab === 'pending' && isManager && bulkApproveGroups.length > 0 && (
          <div className="pt-2 border-t border-[#E3E9E4] flex flex-wrap gap-2">
            {bulkApproveGroups.map(({ type, list }) => (
              <button
                key={type}
                type="button"
                disabled={bulkBusyType !== null || !isOnline}
                onClick={() => void handleBulkApproveType(type, list)}
                className="min-h-[42px] px-3.5 rounded-xl bg-[#EAF4EE] hover:bg-[#D9ECE1] border border-[#0B5D3B]/25 text-[#0B5D3B] text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {bulkBusyType === type ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCheck className="w-4 h-4" />
                )}
                <span>
                  {bi(
                    `একসাথে অনুমোদন: ${getMealRequestTypeLabel(type, 'bn')} (${list.length})`,
                    `Approve all ${getMealRequestTypeLabel(type, 'en')} (${list.length})`
                  )}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Request List */}
      {loading ? (
        <div className="space-y-3 animate-pulse">
          <div className="h-28 rounded-2xl bg-white border border-[#E3E9E4]" />
          <div className="h-28 rounded-2xl bg-white border border-[#E3E9E4]" />
        </div>
      ) : visibleList.length === 0 ? (
        <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft px-5 py-12 text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center mx-auto">
            {subTab === 'pending' ? (
              <Inbox className="w-6 h-6" />
            ) : (
              <Clock className="w-6 h-6" />
            )}
          </div>
          <p className="text-sm font-bold text-[#14201A]">
            {subTab === 'pending'
              ? bi('কোনো অপেক্ষমাণ মিল অনুরোধ নেই', 'No pending meal requests')
              : bi('কোনো অনুরোধের ইতিহাস নেই', 'No request history yet')}
          </p>
          <p className="text-xs text-[#5B6B62] max-w-xs mx-auto">
            {bi(
              'মিল চালু/বন্ধ, অতিথি মিল বা একাধিক দিনের অনুরোধ এখান থেকে করতে পারেন।',
              'Submit ON/OFF, guest meal, or multi-day requests here.'
            )}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleList.map((req) => {
            const isBusy = busyId === req.id;
            const isRejectOpen = rejectingId === req.id;
            const isRange = isRangeRequestType(req.type);
            const forSomeoneElse = req.requesterUid !== req.memberId;
            const currentMealPreview =
              req.status === 'pending' ? formatCurrentMealState(req) : null;

            return (
              <article
                key={req.id}
                className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm sm:text-base font-bold text-[#14201A]">
                        {req.memberName}
                      </span>
                      <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-0.5 text-[11px] font-bold">
                        {getMealRequestTypeLabel(req.type, lang, req.guestCount)}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusPillClass(
                          req.status
                        )}`}
                      >
                        {req.autoApproved && req.status === 'approved'
                          ? bi('স্বয়ংক্রিয় অনুমোদিত', 'Auto-approved')
                          : getMealRequestStatusLabel(req.status, lang)}
                      </span>
                    </div>

                    <div className="text-xs sm:text-sm font-semibold text-[#14201A] tabular-nums">
                      {formatDisplayDate(req.startDate, lang)}
                      {isRange && req.endDate !== req.startDate
                        ? ` – ${formatDisplayDate(req.endDate, lang)}`
                        : ''}{' '}
                      · {formatSlots(req.meals)}
                    </div>

                    {forSomeoneElse && (
                      <div className="text-xs font-medium text-[#5B6B62]">
                        {bi('অনুরোধকারী:', 'Requested by:')}{' '}
                        <strong className="text-[#14201A]">{req.requesterName}</strong>
                      </div>
                    )}

                    {req.reason && (
                      <div className="text-xs text-[#5B6B62] bg-[#F7F8F5] rounded-xl px-3 py-2">
                        “{req.reason}”
                      </div>
                    )}

                    {currentMealPreview && (
                      <div className="text-[11px] font-semibold text-[#063D27] bg-[#EAF4EE]/60 rounded-lg px-2.5 py-1.5 inline-block tabular-nums">
                        {bi('বর্তমান অবস্থা:', 'Current state:')} {currentMealPreview}
                      </div>
                    )}

                    {req.rejectReason && req.status === 'rejected' && (
                      <div className="text-xs font-medium text-[#DC2626] bg-[#FEF2F2] rounded-xl px-3 py-2">
                        {bi('বাতিলের কারণ:', 'Rejection reason:')} {req.rejectReason}
                      </div>
                    )}
                  </div>

                  {req.createdAt && (
                    <span className="text-[11px] font-medium text-[#5B6B62] tabular-nums shrink-0">
                      {formatTimestampDhakaDateTime(req.createdAt, lang)}
                    </span>
                  )}
                </div>

                {/* Actions for Pending Requests */}
                {req.status === 'pending' && (
                  <div className="pt-2 border-t border-[#E3E9E4] space-y-2.5">
                    {isRejectOpen && isManager ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          maxLength={MEAL_REQUEST_CONSTRAINTS.REJECT_REASON_MAX}
                          value={rejectReasonInput}
                          onChange={(e) => setRejectReasonInput(e.target.value)}
                          placeholder={bi(
                            'বাতিলের কারণ লিখুন (ঐচ্ছিক)',
                            'Rejection reason (optional)'
                          )}
                          className="w-full min-h-[44px] px-3 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:bg-white focus:border-[#DC2626]"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleReject(req)}
                            className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#DC2626] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {isBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                            <span>{bi('বাতিল নিশ্চিত করুন', 'Confirm reject')}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setRejectingId(null);
                              setRejectReasonInput('');
                            }}
                            className="min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] text-xs sm:text-sm font-bold text-[#14201A] cursor-pointer"
                          >
                            {bi('থাক', 'Back')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {isManager && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy || !isOnline}
                              onClick={() => void handleApproveSingle(req)}
                              className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                            >
                              {isBusy ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Check className="w-4 h-4" />
                              )}
                              <span>{bi('অনুমোদন', 'Approve')}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy || !isOnline}
                              onClick={() => {
                                setRejectingId(req.id);
                                setRejectReasonInput('');
                              }}
                              className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] border border-[#DC2626]/20 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                              <span>{bi('বাতিল', 'Reject')}</span>
                            </button>
                          </>
                        )}

                        {req.requesterUid === viewerUid && (
                          <button
                            type="button"
                            disabled={isBusy || !isOnline}
                            onClick={() => void handleCancelOwn(req)}
                            className="min-h-[46px] px-4 rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] hover:bg-[#E3E9E4]/60 text-[#5B6B62] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            <span>{bi('প্রত্যাহার', 'Cancel')}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
