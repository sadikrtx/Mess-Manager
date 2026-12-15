import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Loader2,
  Lock,
  X,
} from 'lucide-react';
import { formatTaka } from '../lib/bazarEngine';
import type { MessMonthRange } from '../lib/dateUtils';
import {
  formatBalanceLabel,
  formatMealRate,
  type HisabComputationResult,
} from '../lib/hisabEngine';
import { formatMealNumber } from '../lib/mealEngine';
import {
  computePreCloseChecklist,
  type MonthRecord,
  type SettlementChoice,
} from '../lib/monthCloseEngine';
import { closeMonth } from '../lib/monthCloseService';
import { notifyMonthStatusChanged } from '../lib/notificationService';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';

interface MonthCloseFlowSheetProps {
  open: boolean;
  onClose: () => void;
  messId: string;
  monthRange: MessMonthRange;
  hisab: HisabComputationResult | null;
  existingRecord: MonthRecord | null;
  managerUid: string;
  managerName: string;
  onClosed: (version: number) => void;
}

type FlowStep = 'checklist' | 'preview' | 'confirm';

export const MonthCloseFlowSheet: React.FC<MonthCloseFlowSheetProps> = ({
  open,
  onClose,
  messId,
  monthRange,
  hisab,
  existingRecord,
  managerUid,
  managerName,
  onClosed,
}) => {
  const navigate = useNavigate();
  const { members } = useMess();
  const { isOnline } = useOfflineSync();
  const { t } = usePreferences();
  const [step, setStep] = useState<FlowStep>('checklist');
  const [overrideBlockers, setOverrideBlockers] = useState(false);
  const [defaultSettlement, setDefaultSettlement] =
    useState<SettlementChoice>('carry');
  const [settlementsByMemberId, setSettlementsByMemberId] = useState<
    Record<string, SettlementChoice>
  >({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep('checklist');
    setOverrideBlockers(false);
    setDefaultSettlement('carry');
    setSettlementsByMemberId({});
    setSubmitting(false);
    setError(null);
  }, [open, monthRange.monthKey]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, submitting, onClose]);

  const checklist = useMemo(
    () => (hisab ? computePreCloseChecklist(hisab) : null),
    [hisab]
  );

  if (!open || !hisab || !checklist) return null;

  const hasBlockers = checklist.blockers.length > 0;
  const canProceedFromChecklist =
    checklist.canClose && (!hasBlockers || overrideBlockers);

  const handleGlobalSettlement = (choice: SettlementChoice) => {
    setDefaultSettlement(choice);
    const next: Record<string, SettlementChoice> = {};
    for (const row of hisab.members) {
      if (row.balance !== 0) {
        next[row.memberId] = choice;
      }
    }
    setSettlementsByMemberId(next);
  };

  const getMemberSettlement = (memberId: string): SettlementChoice =>
    settlementsByMemberId[memberId] ?? defaultSettlement;

  const setMemberSettlement = (memberId: string, choice: SettlementChoice) => {
    setSettlementsByMemberId((prev) => ({ ...prev, [memberId]: choice }));
  };

  const handleJumpToBlocker = (target: 'bazar' | 'deposits' | 'fixed') => {
    onClose();
    const qs = `?mess=${encodeURIComponent(messId)}&month=${encodeURIComponent(monthRange.monthKey)}`;
    if (target === 'bazar') {
      navigate(`/app/bazar${qs}`);
    } else if (target === 'deposits') {
      navigate(`/app/deposits${qs}`);
    } else {
      navigate(`/app/fixed-costs${qs}`);
    }
  };

  const handleFinalConfirm = async () => {
    if (submitting) return;
    if (!isOnline) {
      setError(t('common.offlineDisabled'));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const version = await closeMonth({
        messId,
        monthKey: monthRange.monthKey,
        monthLabel: monthRange.label,
        managerUid,
        managerName,
        hisab,
        settlementsByMemberId,
        defaultSettlement,
        existingRecord,
      });
      void notifyMonthStatusChanged({
        messId,
        members,
        actorUid: managerUid,
        monthLabel: monthRange.label,
        closed: true,
      });
      onClosed(version);
      onClose();
    } catch (err) {
      console.error('Close month failed:', err);
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'মাস বন্ধ করা যায়নি। আবার চেষ্টা করুন।';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const rateText =
    hisab.mealRate === null
      ? '—'
      : hisab.hasNoBazar
        ? '৳0'
        : formatMealRate(hisab.mealRate);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="month-close-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="w-full sm:max-w-xl bg-white rounded-t-2xl sm:rounded-2xl shadow-xl border border-[#E3E9E4] max-h-[92dvh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="month-close-title"
              className="text-lg font-bold text-[#14201A] truncate"
            >
              মাস বন্ধ করুন — {monthRange.label}
            </h2>
            <p className="text-xs font-medium text-[#5B6B62]">
              {step === 'checklist'
                ? 'ধাপ ১/২ · বন্ধ করার আগে যাচাই'
                : step === 'preview'
                  ? 'ধাপ ২/২ · হিসাব ও নিষ্পত্তি বাছুন'
                  : 'চূড়ান্ত নিশ্চিতকরণ'}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {error && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-3.5 text-sm font-medium text-[#DC2626] flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* STEP 1: CHECKLIST */}
          {step === 'checklist' && (
            <>
              {!checklist.canClose ? (
                <div className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/30 p-5 text-center space-y-2">
                  <AlertTriangle className="w-8 h-8 text-[#D97706] mx-auto" />
                  <div className="text-base font-bold text-[#14201A]">
                    {checklist.emptyReason ?? 'এই মাসে কোনো হিসাব নেই।'}
                  </div>
                  <p className="text-sm text-[#5B6B62]">
                    মিল, বাজার, জমা বা ফিক্সড খরচ যোগ হওয়ার পর মাস বন্ধ করতে পারবেন।
                  </p>
                </div>
              ) : (
                <>
                  {hasBlockers ? (
                    <div className="space-y-3">
                      <div className="text-sm font-bold text-[#14201A]">
                        এগুলো এখনো বাকি আছে
                      </div>
                      {checklist.blockers.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/35 p-4 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <AlertTriangle className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
                            <span className="text-sm font-bold text-[#92400E] tabular-nums">
                              {item.label}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleJumpToBlocker(item.jumpTo)}
                            className="min-h-[40px] px-3 rounded-xl bg-white border border-[#D97706]/40 text-xs font-bold text-[#92400E] hover:bg-[#FEF3C7] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            <span>দেখুন</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}

                      <label className="flex items-start gap-3 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={overrideBlockers}
                          onChange={(e) => setOverrideBlockers(e.target.checked)}
                          className="mt-0.5 w-5 h-5 rounded accent-[#0B5D3B] shrink-0 cursor-pointer"
                        />
                        <span className="text-sm font-semibold text-[#14201A]">
                          এগুলো ছাড়াই মাস বন্ধ করছি
                        </span>
                      </label>
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-[#EAF4EE] border border-[#0B5D3B]/20 p-4 flex items-start gap-3">
                      <CheckCircle2 className="w-5 h-5 text-[#0B5D3B] shrink-0 mt-0.5" />
                      <div>
                        <div className="text-sm font-bold text-[#063D27]">
                          সব কিছু ঠিক আছে — মাস বন্ধ করতে পারেন।
                        </div>
                        <p className="mt-0.5 text-xs text-[#063D27]/80">
                          কোনো অপেক্ষমাণ বাজার, জমার অনুরোধ বা খসড়া ফিক্সড খরচ নেই।
                        </p>
                      </div>
                    </div>
                  )}

                  {checklist.warnings.length > 0 && (
                    <div className="rounded-2xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 space-y-2">
                      <div className="text-xs font-bold text-[#5B6B62]">
                        সতর্কতা (মাস বন্ধে বাধা নয়)
                      </div>
                      {checklist.warnings.map((w) => (
                        <div
                          key={w.id}
                          className="flex items-start gap-2 text-sm font-medium text-[#14201A] tabular-nums"
                        >
                          <AlertCircle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                          <span>{w.label}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="rounded-2xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 text-xs text-[#5B6B62] leading-relaxed">
                    মাস বন্ধ করলে এই মাসের মিল, বাজার, জমা ও ফিক্সড খরচ লক হয়ে যাবে এবং হিসাব স্থায়ীভাবে সংরক্ষিত হবে। প্রয়োজনে পরে কারণ লিখে আবার খুলতে পারবেন।
                  </div>
                </>
              )}
            </>
          )}

          {/* STEP 2: PREVIEW & SETTLEMENT */}
          {step === 'preview' && (
            <>
              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3">
                  <div className="text-[11px] font-semibold text-[#5B6B62]">
                    মোট বাজার
                  </div>
                  <div className="mt-0.5 text-base font-extrabold text-[#14201A] tabular-nums">
                    {formatTaka(hisab.totalBazar)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3">
                  <div className="text-[11px] font-semibold text-[#5B6B62]">
                    মোট মিল
                  </div>
                  <div className="mt-0.5 text-base font-extrabold text-[#14201A] tabular-nums">
                    {formatMealNumber(hisab.totalMeals)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#063D27] text-white p-3">
                  <div className="text-[11px] font-semibold text-white/80">
                    মিল রেট
                  </div>
                  <div className="mt-0.5 text-base font-extrabold tabular-nums">
                    {rateText}
                  </div>
                </div>
                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3">
                  <div className="text-[11px] font-semibold text-[#5B6B62]">
                    ফিক্সড খরচ
                  </div>
                  <div className="mt-0.5 text-base font-extrabold text-[#14201A] tabular-nums">
                    {formatTaka(hisab.monthFixedCostsTotal)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/15 p-3">
                  <div className="text-[11px] font-semibold text-[#0B5D3B]">
                    মোট পাবে
                  </div>
                  <div className="mt-0.5 text-base font-extrabold text-[#0B5D3B] tabular-nums">
                    {formatTaka(hisab.totalPabe)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/15 p-3">
                  <div className="text-[11px] font-semibold text-[#DC2626]">
                    মোট দিবে
                  </div>
                  <div className="mt-0.5 text-base font-extrabold text-[#DC2626] tabular-nums">
                    {formatTaka(hisab.totalDibe)}
                  </div>
                </div>
              </div>

              {/* Default Settlement Choice for All */}
              <div className="space-y-2">
                <div className="text-sm font-bold text-[#14201A]">
                  সবার বাকি হিসাব কী হবে?
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleGlobalSettlement('carry')}
                    className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      defaultSettlement === 'carry'
                        ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#063D27]'
                        : 'bg-white border-[#E3E9E4] text-[#14201A] hover:bg-[#F7F8F5]'
                    }`}
                  >
                    <div className="text-sm font-bold">পরের মাসে যাবে</div>
                    <div className="text-[11px] opacity-80">
                      পরের মাসের শুরুতে বাকি হিসেবে যোগ হবে
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGlobalSettlement('settled')}
                    className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      defaultSettlement === 'settled'
                        ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#063D27]'
                        : 'bg-white border-[#E3E9E4] text-[#14201A] hover:bg-[#F7F8F5]'
                    }`}
                  >
                    <div className="text-sm font-bold">
                      নগদে মিটিয়ে দেওয়া হয়েছে
                    </div>
                    <div className="text-[11px] opacity-80">
                      পরের মাসে ৳0 থেকে শুরু হবে
                    </div>
                  </button>
                </div>
              </div>

              {/* Per-member settlement list */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-[#14201A]">
                    সদস্য অনুযায়ী নিষ্পত্তি ({hisab.members.length} জন)
                  </span>
                </div>

                <div className="divide-y divide-[#E3E9E4] rounded-2xl border border-[#E3E9E4] bg-white overflow-hidden">
                  {hisab.members.map((row) => {
                    const choice = getMemberSettlement(row.memberId);
                    const isZero = row.balance === 0;
                    const pillClass =
                      row.status === 'pabe'
                        ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                        : row.status === 'dibe'
                          ? 'bg-[#FEF2F2] text-[#DC2626]'
                          : 'bg-[#F1F5F2] text-[#5B6B62]';

                    return (
                      <div
                        key={row.memberId}
                        className="p-3.5 flex flex-col gap-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-[#14201A] truncate">
                              {row.member.name}
                            </div>
                            <div className="text-[11px] text-[#5B6B62] tabular-nums">
                              মিল {formatMealNumber(row.totalMeals)} · খরচ{' '}
                              {formatTaka(row.totalCost)} · জমা{' '}
                              {formatTaka(row.totalCredit)}
                            </div>
                          </div>
                          <span
                            className={`rounded-full px-2.5 py-1 text-xs font-extrabold tabular-nums shrink-0 ${pillClass}`}
                          >
                            {formatBalanceLabel(row.balance, 'মিলেছে')}
                          </span>
                        </div>

                        {!isZero && (
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setMemberSettlement(row.memberId, 'carry')
                              }
                              className={`min-h-[38px] px-2.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                                choice === 'carry'
                                  ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                                  : 'bg-[#F7F8F5] border-[#E3E9E4] text-[#5B6B62]'
                              }`}
                            >
                              পরের মাসে যাবে
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setMemberSettlement(row.memberId, 'settled')
                              }
                              className={`min-h-[38px] px-2.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                                choice === 'settled'
                                  ? 'bg-[#14201A] border-[#14201A] text-white'
                                  : 'bg-[#F7F8F5] border-[#E3E9E4] text-[#5B6B62]'
                              }`}
                            >
                              নগদে মিটেছে
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* STEP 3: FINAL CONFIRMATION */}
          {step === 'confirm' && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#FFF7ED] border border-[#F97316]/30 p-5 text-center space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-[#F97316]/15 text-[#EA580C] flex items-center justify-center mx-auto">
                  <Lock className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-bold text-[#14201A]">
                  {monthRange.label} মাস বন্ধ করবেন?
                </h3>
                <p className="text-sm text-[#5B6B62] leading-relaxed">
                  বন্ধ করার পর এই মাসে কেউ মিল, বাজার, জমা বা ফিক্সড খরচ বদলাতে পারবে না।
                </p>
              </div>

              <div className="rounded-2xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 space-y-2 text-sm tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="text-[#5B6B62]">মাস</span>
                  <span className="font-bold text-[#14201A]">
                    {monthRange.label}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#5B6B62]">মোট বাজার</span>
                  <span className="font-bold text-[#14201A]">
                    {formatTaka(hisab.totalBazar)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#5B6B62]">মিল রেট</span>
                  <span className="font-bold text-[#0B5D3B]">{rateText}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#5B6B62]">মোট সদস্য</span>
                  <span className="font-bold text-[#14201A]">
                    {hisab.members.length} জন
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer Actions */}
        <div className="px-5 py-4 border-t border-[#E3E9E4] bg-white flex flex-col sm:flex-row gap-2.5">
          {step === 'checklist' && (
            <>
              {checklist.canClose && (
                <button
                  type="button"
                  disabled={!canProceedFromChecklist}
                  onClick={() => setStep('preview')}
                  className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  <span>পরের ধাপ</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="sm:w-32 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base cursor-pointer"
              >
                বাতিল
              </button>
            </>
          )}

          {step === 'preview' && (
            <>
              <button
                type="button"
                onClick={() => setStep('checklist')}
                className="sm:w-32 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>পিছনে</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setStep('confirm');
                }}
                className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>মাস বন্ধ করুন</span>
              </button>
            </>
          )}

          {step === 'confirm' && (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setStep('preview')}
                className="sm:w-32 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base cursor-pointer disabled:opacity-50"
              >
                পিছনে
              </button>
              <button
                type="button"
                disabled={submitting || !isOnline}
                title={!isOnline ? t('common.offlineDisabled') : undefined}
                onClick={() => void handleFinalConfirm()}
                className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Lock className="w-4 h-4" />
                )}
                <span>হ্যাঁ, মাস বন্ধ করুন</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
