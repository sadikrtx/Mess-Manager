import React, { useEffect, useMemo, useState } from 'react';
import {
  History,
  Loader2,
  Plus,
  RotateCcw,
  Shield,
  Undo2,
  X,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { formatTaka } from '../lib/bazarEngine';
import { formatDisplayDate, getTodayDhakaYMD } from '../lib/dateUtils';
import type { MessMember } from '../lib/messService';
import {
  ADVANCE_METHOD_OPTIONS,
  canReverseAdvanceEntry,
  computeAdvanceTotalsFromEntries,
  getAdvanceEntryTypeLabel,
  getAdvanceMethodLabel,
  getAdvanceStatusLabel,
  type AdvanceEntry,
  type AdvanceMethod,
  type AdvanceSummary,
} from '../lib/advanceEngine';
import {
  addAdvanceDeposit,
  ADVANCE_CONSTRAINTS,
  recordAdvanceRefund,
  reverseAdvanceEntry,
  subscribeMemberAdvanceLedger,
} from '../lib/advanceService';

interface Props {
  messId: string;
  member: MessMember;
  isManager: boolean;
  readOnly?: boolean;
  viewerUid: string;
  viewerName: string;
}

export const MemberAdvanceSection: React.FC<Props> = ({
  messId,
  member,
  isManager,
  readOnly = false,
  viewerUid,
  viewerName,
}) => {
  const { lang: language, bi } = usePreferences();
  const isEn = language === 'en';
  const { showToast } = useToast();
  const online = useOnlineStatus();

  const isSelf = Boolean(member.uid && member.uid === viewerUid);
  const canView = isManager || isSelf;

  const [summary, setSummary] = useState<AdvanceSummary | null>(null);
  const [entries, setEntries] = useState<AdvanceEntry[]>([]);
  const [ready, setReady] = useState(false);

  // Modal state: 'deposit' | 'refund' | 'reversal' | null
  const [modalMode, setModalMode] = useState<'deposit' | 'refund' | 'reversal' | null>(null);
  const [amountInput, setAmountInput] = useState('');
  const [dateInput, setDateInput] = useState(getTodayDhakaYMD());
  const [methodInput, setMethodInput] = useState<AdvanceMethod>('cash');
  const [trxInput, setTrxInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [reversalTarget, setReversalTarget] = useState<AdvanceEntry | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showAllHistory, setShowAllHistory] = useState(false);

  useEffect(() => {
    if (!canView || !messId || !member.id) {
      setReady(true);
      return;
    }
    setReady(false);
    const unsub = subscribeMemberAdvanceLedger({
      messId,
      member,
      isManager,
      viewerUid,
      onData: (state) => {
        setSummary(state.summary);
        setEntries(state.entries);
        setReady(state.ready);
      },
    });
    return () => unsub();
  }, [canView, messId, member.id, member.uid, member.previousMemberId, isManager, viewerUid]);

  const computed = useMemo(
    () => computeAdvanceTotalsFromEntries(entries),
    [entries]
  );

  if (!canView) return null;

  const totalHeld = summary ? summary.totalHeld : computed.totalHeld;
  const originalAmount = summary ? summary.originalAmount : computed.originalAmount;
  const refundedTotal = summary ? summary.refundedTotal : computed.refundedTotal;
  const status = summary ? summary.status : computed.status;

  const openDepositModal = () => {
    setAmountInput('');
    setDateInput(getTodayDhakaYMD());
    setMethodInput(summary?.method ?? 'cash');
    setTrxInput('');
    setNoteInput('');
    setModalMode('deposit');
  };

  const openRefundModal = () => {
    setAmountInput(totalHeld > 0 ? String(totalHeld) : '');
    setDateInput(getTodayDhakaYMD());
    setMethodInput('cash');
    setTrxInput('');
    setNoteInput('');
    setModalMode('refund');
  };

  const openReversalModal = (entry: AdvanceEntry) => {
    setReversalTarget(entry);
    setReversalReason('');
    setModalMode('reversal');
  };

  const handleSaveDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!online) {
      showToast(bi('ইন্টারনেট সংযোগ ছাড়া এটি করা যাবে না', 'Internet connection required'));
      return;
    }
    const amt = Math.round(Number(amountInput));
    if (!Number.isFinite(amt) || amt < 1 || amt > ADVANCE_CONSTRAINTS.AMOUNT_MAX) {
      showToast(bi('সঠিক টাকার পরিমাণ দিন', 'Enter a valid amount'));
      return;
    }
    setSubmitting(true);
    try {
      await addAdvanceDeposit({
        messId,
        member,
        existingSummary: summary,
        existingEntries: entries,
        amount: amt,
        date: dateInput,
        method: methodInput,
        trxId: trxInput,
        note: noteInput,
        managerUid: viewerUid,
        managerName: viewerName,
      });
      showToast(bi('অগ্রিম জামানত সংরক্ষণ হয়েছে ✓', 'Advance deposit saved ✓'));
      setModalMode(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('সংরক্ষণ করা যায়নি', 'Could not save'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary) return;
    if (!online) {
      showToast(bi('ইন্টারনেট সংযোগ ছাড়া এটি করা যাবে না', 'Internet connection required'));
      return;
    }
    const amt = Math.round(Number(amountInput));
    if (!Number.isFinite(amt) || amt < 1 || amt > totalHeld) {
      showToast(
        bi(
          `ফেরতের পরিমাণ ১ থেকে ${formatTaka(totalHeld)} টাকার মধ্যে হতে হবে`,
          `Refund must be between ৳1 and ${formatTaka(totalHeld)}`
        )
      );
      return;
    }
    setSubmitting(true);
    try {
      await recordAdvanceRefund({
        messId,
        member,
        existingSummary: summary,
        existingEntries: entries,
        amount: amt,
        date: dateInput,
        method: methodInput,
        trxId: trxInput,
        note: noteInput,
        managerUid: viewerUid,
        managerName: viewerName,
      });
      showToast(bi('আংশিক/পূর্ণ ফেরত লিপিবদ্ধ হয়েছে ✓', 'Advance refund recorded ✓'));
      setModalMode(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('সংরক্ষণ করা যায়নি', 'Could not save'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReversal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary || !reversalTarget) return;
    if (!online) {
      showToast(bi('ইন্টারনেট সংযোগ ছাড়া এটি করা যাবে না', 'Internet connection required'));
      return;
    }
    const cleanReason = reversalReason.trim();
    if (cleanReason.length < ADVANCE_CONSTRAINTS.REASON_MIN) {
      showToast(bi('রিভার্স করার কারণ লিখুন', 'Please enter a reversal reason'));
      return;
    }
    setSubmitting(true);
    try {
      await reverseAdvanceEntry({
        messId,
        member,
        existingSummary: summary,
        existingEntries: entries,
        targetEntry: reversalTarget,
        reason: cleanReason,
        managerUid: viewerUid,
        managerName: viewerName,
      });
      showToast(bi('সংশোধনী রিভার্সাল যুক্ত হয়েছে ✓', 'Reversal entry recorded ✓'));
      setModalMode(null);
      setReversalTarget(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : bi('রিভার্স করা যায়নি', 'Could not reverse'));
    } finally {
      setSubmitting(false);
    }
  };

  const statusBadgeClass =
    status === 'held'
      ? 'bg-emerald-50 text-[#0B5D3B] border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
      : status === 'partial_refund'
        ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
        : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';

  const visibleEntries = showAllHistory ? entries : entries.slice(0, 4);

  return (
    <section className="rounded-2xl bg-white dark:bg-[#141A16] border border-[#E3E9E4] dark:border-[#243028] shadow-soft p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#0B5D3B] dark:text-emerald-400 shrink-0" />
            <h3 className="text-sm font-bold text-[#14201A] dark:text-white">
              {bi('অগ্রিম জামানত (হিসাবের বাইরে)', 'Advance / Security Deposit (Outside Hisab)')}
            </h3>
          </div>
          <p className="text-[11px] text-[#5B6B62] dark:text-slate-400 mt-0.5">
            {bi(
              'মেস ফান্ড, মিল রেট বা মাসিক পাবে/দিবে হিসাবে যুক্ত হয় না',
              'Never mixed into Mess Fund, meal rate, or monthly balance'
            )}
          </p>
        </div>

        {ready && (summary || entries.length > 0) && (
          <span
            className={`shrink-0 text-[11px] font-semibold px-2.5 py-1 rounded-full border ${statusBadgeClass}`}
          >
            {getAdvanceStatusLabel(status, language)}
          </span>
        )}
      </div>

      {!ready ? (
        <div className="mt-3 space-y-2 animate-pulse">
          <div className="h-12 rounded-xl bg-slate-100 dark:bg-slate-800" />
          <div className="h-9 rounded-xl bg-slate-100 dark:bg-slate-800" />
        </div>
      ) : (
        <>
          <div className="mt-3 rounded-xl bg-[#F7F8F5] dark:bg-[#1B241E] border border-[#E3E9E4] dark:border-[#29362E] p-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs text-[#5B6B62] dark:text-slate-300">
                {bi('বর্তমান জমা আছে', 'Currently held')}
              </span>
              <span className="text-xl font-bold text-[#0B5D3B] dark:text-emerald-300 tabular-nums">
                {formatTaka(totalHeld)}
              </span>
            </div>

            {(originalAmount > 0 || refundedTotal > 0) && (
              <div className="mt-2 pt-2 border-t border-[#E3E9E4] dark:border-[#29362E] grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-[#5B6B62] dark:text-slate-400">
                    {bi('মোট নেওয়া:', 'Received:')}
                  </span>{' '}
                  <span className="font-semibold text-[#14201A] dark:text-white tabular-nums">
                    {formatTaka(originalAmount)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[#5B6B62] dark:text-slate-400">
                    {bi('ফেরত:', 'Refunded:')}
                  </span>{' '}
                  <span className="font-semibold text-[#14201A] dark:text-white tabular-nums">
                    {formatTaka(refundedTotal)}
                  </span>
                </div>
              </div>
            )}

            {summary && (
              <div className="mt-1.5 text-[11px] text-[#5B6B62] dark:text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5">
                <span>
                  {bi('মাধ্যম:', 'Method:')} {getAdvanceMethodLabel(summary.method, language)}
                </span>
                <span>
                  {bi('তারিখ:', 'Date:')} {formatDisplayDate(summary.date)}
                </span>
                {summary.trxId && <span>TrxID: {summary.trxId}</span>}
              </div>
            )}
          </div>

          {isManager && !readOnly && member.status === 'active' && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={openDepositModal}
                disabled={!online}
                className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-semibold px-3 py-2 transition disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                {totalHeld > 0
                  ? bi('আরও জামানত যোগ', 'Add more advance')
                  : bi('জামানত যোগ করুন', 'Record advance')}
              </button>

              <button
                type="button"
                onClick={openRefundModal}
                disabled={!online || totalHeld <= 0 || !summary}
                className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-white dark:bg-[#1B241E] text-[#14201A] dark:text-white hover:bg-slate-50 dark:hover:bg-[#222D26] text-xs font-semibold px-3 py-2 transition disabled:opacity-45"
              >
                <Undo2 className="w-4 h-4 text-[#F97316]" />
                {bi('আংশিক ফেরত', 'Partial refund')}
              </button>
            </div>
          )}

          {/* Append-only ledger history */}
          {entries.length > 0 ? (
            <div className="mt-3">
              <div className="flex items-center justify-between text-xs font-semibold text-[#5B6B62] dark:text-slate-300 mb-1.5">
                <span className="inline-flex items-center gap-1">
                  <History className="w-3.5 h-3.5" />
                  {bi('জামানত ইতিহাস (অপরিবর্তনীয়)', 'Ledger history (append-only)')}
                </span>
                <span>{entries.length}</span>
              </div>

              <div className="divide-y divide-[#E3E9E4] dark:divide-[#243028] rounded-xl border border-[#E3E9E4] dark:border-[#243028] bg-[#F7F8F5]/50 dark:bg-[#18201B]">
                {visibleEntries.map((entry) => {
                  const revCheck = canReverseAdvanceEntry(
                    entry,
                    totalHeld,
                    computed.reversedEntryIds
                  );
                  const isReversed = computed.reversedEntryIds.has(entry.id);
                  const deltaPositive = entry.signedDelta > 0;

                  return (
                    <div key={entry.id} className="p-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-[#14201A] dark:text-white">
                              {getAdvanceEntryTypeLabel(entry.type, language)}
                            </span>
                            {isReversed && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                                {bi('রিভার্সড', 'Reversed')}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#5B6B62] dark:text-slate-400 mt-0.5">
                            {formatDisplayDate(entry.date)} ·{' '}
                            {getAdvanceMethodLabel(entry.method, language)}
                            {entry.trxId ? ` · ${entry.trxId}` : ''}
                          </div>
                          {entry.note && (
                            <p className="text-[11px] text-[#14201A] dark:text-slate-200 mt-0.5 break-words">
                              {entry.note}
                            </p>
                          )}
                          {entry.reason && (
                            <p className="text-[11px] text-[#F97316] mt-0.5 break-words">
                              {bi('কারণ:', 'Reason:')} {entry.reason}
                            </p>
                          )}
                        </div>

                        <div className="shrink-0 text-right flex flex-col items-end gap-1">
                          <span
                            className={`font-bold tabular-nums ${
                              deltaPositive
                                ? 'text-[#0B5D3B] dark:text-emerald-300'
                                : 'text-[#F97316]'
                            }`}
                          >
                            {deltaPositive ? '+' : '-'}
                            {formatTaka(Math.abs(entry.signedDelta))}
                          </span>

                          {isManager && !readOnly && member.status === 'active' && revCheck.ok && (
                            <button
                              type="button"
                              onClick={() => openReversalModal(entry)}
                              disabled={!online}
                              className="min-h-[32px] inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#E3E9E4] dark:border-[#2C3A31] bg-white dark:bg-[#141A16] text-[11px] font-medium text-[#5B6B62] dark:text-slate-300 hover:text-[#F97316]"
                            >
                              <RotateCcw className="w-3 h-3" />
                              {bi('রিভার্স', 'Reverse')}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {entries.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowAllHistory((v) => !v)}
                  className="mt-2 min-h-[38px] w-full text-xs font-semibold text-[#0B5D3B] dark:text-emerald-400 hover:underline"
                >
                  {showAllHistory
                    ? bi('সংক্ষিপ্ত দেখুন', 'Show less')
                    : bi(`সব দেখুন (${entries.length})`, `View all (${entries.length})`)}
                </button>
              )}
            </div>
          ) : (
            <p className="mt-2.5 text-xs text-[#5B6B62] dark:text-slate-400">
              {bi('এখনও কোনো অগ্রিম জামানত নেওয়া হয়নি।', 'No advance deposit recorded yet.')}
            </p>
          )}
        </>
      )}

      {/* Deposit / Refund Modal */}
      {(modalMode === 'deposit' || modalMode === 'refund') && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#141A16] border border-[#E3E9E4] dark:border-[#243028] p-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E3E9E4] dark:border-[#243028]">
              <h4 className="text-base font-bold text-[#14201A] dark:text-white">
                {modalMode === 'deposit'
                  ? bi('অগ্রিম জামানত যোগ', 'Record Advance Deposit')
                  : bi('অগ্রিম জামানত আংশিক ফেরত', 'Record Advance Refund')}
              </h4>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5B6B62] hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={modalMode === 'deposit' ? handleSaveDeposit : handleSaveRefund}
              className="mt-3 space-y-3"
            >
              <div>
                <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                  {bi('টাকার পরিমাণ (৳)', 'Amount (৳)')}
                  {modalMode === 'refund' && (
                    <span className="ml-1.5 text-[11px] font-normal text-[#5B6B62] dark:text-slate-400">
                      ({bi('সর্বোচ্চ', 'Max')} {formatTaka(totalHeld)})
                    </span>
                  )}
                </label>
                <input
                  type="number"
                  min={1}
                  max={modalMode === 'refund' ? totalHeld : ADVANCE_CONSTRAINTS.AMOUNT_MAX}
                  required
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="2000"
                  className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3 text-sm text-[#14201A] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                    {bi('তারিখ', 'Date')}
                  </label>
                  <input
                    type="date"
                    required
                    value={dateInput}
                    onChange={(e) => setDateInput(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3 text-sm text-[#14201A] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                    {bi('মাধ্যম', 'Method')}
                  </label>
                  <select
                    value={methodInput}
                    onChange={(e) => setMethodInput(e.target.value as AdvanceMethod)}
                    className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-2.5 text-sm text-[#14201A] dark:text-white"
                  >
                    {ADVANCE_METHOD_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {isEn ? opt.en : opt.bn}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                  {bi('TrxID (ঐচ্ছিক)', 'TrxID (optional)')}
                </label>
                <input
                  type="text"
                  maxLength={ADVANCE_CONSTRAINTS.TRX_MAX}
                  value={trxInput}
                  onChange={(e) => setTrxInput(e.target.value)}
                  placeholder="e.g. BK9231..."
                  className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3 text-sm text-[#14201A] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                  {bi('নোট (ঐচ্ছিক)', 'Note (optional)')}
                </label>
                <input
                  type="text"
                  maxLength={ADVANCE_CONSTRAINTS.NOTE_MAX}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder={bi('যেমন: সিট জামানত', 'e.g. Security deposit')}
                  className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3 text-sm text-[#14201A] dark:text-white"
                />
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="min-h-[44px] flex-1 rounded-xl border border-[#E3E9E4] dark:border-[#29362E] text-sm font-semibold text-[#5B6B62] dark:text-slate-300"
                >
                  {bi('বাতিল', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] flex-1 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {bi('সংরক্ষণ করুন', 'Save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reversal Modal */}
      {modalMode === 'reversal' && reversalTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#141A16] border border-[#E3E9E4] dark:border-[#243028] p-4 shadow-xl">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E3E9E4] dark:border-[#243028]">
              <h4 className="text-base font-bold text-[#14201A] dark:text-white">
                {bi('জামানত এন্ট্রি রিভার্স করুন', 'Reverse Advance Entry')}
              </h4>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5B6B62]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmReversal} className="mt-3 space-y-3">
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-900 dark:text-amber-200">
                {bi(
                  `ইতিহাস মুছে না ফেলে ${getAdvanceEntryTypeLabel(reversalTarget.type, language)} (${formatTaka(reversalTarget.amount)}) বিপরীত এন্ট্রি হিসেবে সমন্বয় করা হবে।`,
                  `History is never deleted. A reversing entry for ${getAdvanceEntryTypeLabel(reversalTarget.type, language)} (${formatTaka(reversalTarget.amount)}) will be appended.`
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200 mb-1">
                  {bi('রিভার্স করার কারণ (আবশ্যক)', 'Reason for reversal (required)')}
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={ADVANCE_CONSTRAINTS.REASON_MIN}
                  maxLength={ADVANCE_CONSTRAINTS.REASON_MAX}
                  value={reversalReason}
                  onChange={(e) => setReversalReason(e.target.value)}
                  placeholder={bi('যেমন: ভুল অঙ্ক লেখা হয়েছিল', 'e.g. Entered wrong amount')}
                  className="w-full rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] p-3 text-sm text-[#14201A] dark:text-white"
                />
              </div>

              <div className="pt-1 flex gap-2">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="min-h-[44px] flex-1 rounded-xl border border-[#E3E9E4] dark:border-[#29362E] text-sm font-semibold text-[#5B6B62] dark:text-slate-300"
                >
                  {bi('বাতিল', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] flex-1 rounded-xl bg-[#F97316] hover:bg-orange-600 text-white text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {bi('রিভার্স নিশ্চিত করুন', 'Confirm reversal')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};
