import React, { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, Loader2, LockOpen, X } from 'lucide-react';
import type { MessMonthRange } from '../lib/dateUtils';
import {
  canReopenMonth,
  MONTH_CLOSE_CONSTRAINTS,
  validateReopenReason,
  type MonthRecord,
} from '../lib/monthCloseEngine';
import { reopenMonth } from '../lib/monthCloseService';
import { notifyMonthStatusChanged } from '../lib/notificationService';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { getSafeUiErrorMessage } from '../lib/authErrors';

interface MonthReopenSheetProps {
  open: boolean;
  onClose: () => void;
  messId: string;
  monthRange: MessMonthRange;
  existingRecord: MonthRecord | null;
  monthsByKey: ReadonlyMap<string, MonthRecord>;
  managerUid: string;
  managerName: string;
  onReopened: () => void;
}

export const MonthReopenSheet: React.FC<MonthReopenSheetProps> = ({
  open,
  onClose,
  messId,
  monthRange,
  existingRecord,
  monthsByKey,
  managerUid,
  managerName,
  onReopened,
}) => {
  const { members } = useMess();
  const { isOnline } = useOfflineSync();
  const { t, bi, lang } = usePreferences();
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setReason('');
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

  if (!open || !existingRecord) return null;

  const guard = canReopenMonth(monthRange.monthKey, monthsByKey, lang);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !guard.allowed) return;
    if (!isOnline) {
      setError(t('common.offlineDisabled'));
      return;
    }

    const validationErr = validateReopenReason(reason, lang);
    if (validationErr) {
      setError(validationErr);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await reopenMonth({
        messId,
        monthKey: monthRange.monthKey,
        monthLabel: monthRange.label,
        managerUid,
        managerName,
        reason: reason.trim(),
        existingRecord,
        monthsByKey,
      });
      void notifyMonthStatusChanged({
        messId,
        members,
        actorUid: managerUid,
        monthLabel: monthRange.label,
        closed: false,
      });
      onReopened();
      onClose();
    } catch (err) {
      console.error('Reopen month failed:', err);
      setError(
        getSafeUiErrorMessage(
          err,
          bi(
            'মাস আবার খোলা যায়নি। আবার চেষ্টা করুন।',
            'Could not reopen the month. Please try again.'
          ),
          lang
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reopen-month-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl shadow-xl border border-[#E3E9E4] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <LockOpen className="w-5 h-5 text-[#D97706] shrink-0" />
            <h2
              id="reopen-month-title"
              className="text-lg font-bold text-[#14201A] truncate"
            >
              {t('hisab.reopenMonth')} — {monthRange.label}
            </h2>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-5 space-y-4">
          {!guard.allowed ? (
            <div
              role="alert"
              className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/30 p-4 text-sm font-bold text-[#DC2626] flex items-start gap-2.5"
            >
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <span>{guard.error}</span>
            </div>
          ) : (
            <div className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/30 p-3.5 text-xs sm:text-sm font-medium text-[#92400E] flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
              <span>
                {bi(
                  'মাস আবার খুললে পরের মাসে নেওয়া “আগের মাসের বাকি” সাময়িকভাবে সরে যাবে। ঠিক করে আবার বন্ধ করলে নতুন হিসাব পরের মাসে যোগ হবে। পুরোনো বন্ধ হিসাব ইতিহাসে থেকে যাবে।',
                  'Reopening temporarily removes the carry-forward from the next month. Once closed again, the updated balance will carry forward, and the old snapshot stays in history.'
                )}
              </span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-3 text-sm font-medium text-[#DC2626] flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="reopen-reason-input"
              className="block text-sm font-semibold text-[#14201A] mb-1.5"
            >
              {bi('মাস খোলার কারণ', 'Reason for reopening')} <span className="text-[#DC2626]">*</span>
            </label>
            <textarea
              id="reopen-reason-input"
              rows={3}
              required
              disabled={submitting || !guard.allowed}
              maxLength={MONTH_CLOSE_CONSTRAINTS.REOPEN_REASON_MAX}
              placeholder={bi(
                'যেমন: বাজারের একটি বিল ভুল ছিল, ঠিক করতে হবে',
                'e.g. Need to fix a bazar entry amount'
              )}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError(null);
              }}
              className="w-full p-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm sm:text-base text-[#14201A] focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 disabled:bg-[#F7F8F5] disabled:text-[#5B6B62]"
            />
            <div className="mt-1 text-right text-[11px] text-[#5B6B62] tabular-nums">
              {reason.trim().length}/{MONTH_CLOSE_CONSTRAINTS.REOPEN_REASON_MAX}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="submit"
              disabled={submitting || !guard.allowed || !isOnline}
              title={!isOnline ? t('common.offlineDisabled') : undefined}
              className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{t('hisab.reopenMonth')}</span>
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="sm:w-28 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base cursor-pointer"
            >
              {t('common.cancel')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
