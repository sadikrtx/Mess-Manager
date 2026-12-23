import React, { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';

interface DangerConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  /** Exact word or target name the admin must type to unlock confirm */
  confirmWord: string;
  confirmLabel?: string;
  tone?: 'danger' | 'warning';
  requireReason?: boolean;
  reasonPlaceholder?: string;
  initialReason?: string;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
}

export const DangerConfirmModal: React.FC<DangerConfirmModalProps> = ({
  open,
  title,
  description,
  confirmWord,
  confirmLabel,
  tone = 'danger',
  requireReason = true,
  reasonPlaceholder,
  initialReason = '',
  busy = false,
  error = null,
  onCancel,
  onConfirm,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const [typedWord, setTypedWord] = useState('');
  const [reason, setReason] = useState(initialReason);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTypedWord('');
      setReason(initialReason);
      setLocalError(null);
    }
  }, [open, initialReason]);

  if (!open) return null;

  const expectedTrimmed = confirmWord.trim();
  const matchesWord =
    typedWord.trim().toLowerCase() === expectedTrimmed.toLowerCase();
  const reasonTrimmed = reason.trim();
  const reasonValid = !requireReason || reasonTrimmed.length >= 3;
  const canSubmit = matchesWord && reasonValid && !busy;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matchesWord) {
      setLocalError(
        bn
          ? `নিশ্চিত করতে হুবহু "${expectedTrimmed}" লিখুন।`
          : `Type "${expectedTrimmed}" exactly to confirm.`
      );
      return;
    }
    if (!reasonValid) {
      setLocalError(
        bn
          ? 'কমপক্ষে ৩ অক্ষরের একটি স্পষ্ট কারণ লিখুন (অডিট লগে সংরক্ষিত হবে)।'
          : 'Enter a clear reason of at least 3 characters (logged in audit).'
      );
      return;
    }
    setLocalError(null);
    await onConfirm(reasonTrimmed);
  };

  const displayError = error || localError;
  const isWarning = tone === 'warning';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#14201A]/60 backdrop-blur-[2px] p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-2xl overflow-hidden"
      >
        <div
          className={`px-5 py-4 border-b flex items-start justify-between gap-3 ${
            isWarning
              ? 'bg-[#FFF7ED] dark:bg-[#2E1E12] border-[#F97316]/25'
              : 'bg-[#FEF2F2] dark:bg-[#311618] border-[#DC2626]/20'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                isWarning ? 'text-[#F97316]' : 'text-[#DC2626]'
              }`}
            />
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-[#14201A] dark:text-[#ECF3EE] leading-snug">
                {title}
              </h3>
              <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] mt-1 leading-relaxed">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label={bn ? 'বন্ধ করুন' : 'Close'}
            className="w-9 h-9 -mr-1.5 -mt-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-[#5B6B62] dark:text-[#98ABA0] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {displayError && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 px-3 py-2.5 text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]"
            >
              {displayError}
            </div>
          )}

          {requireReason && (
            <div>
              <label
                htmlFor="danger-confirm-reason"
                className="block text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] mb-1.5"
              >
                {bn ? 'কারণ (অডিট লগে সংরক্ষিত হবে) *' : 'Reason (recorded in audit log) *'}
              </label>
              <textarea
                id="danger-confirm-reason"
                rows={2}
                maxLength={300}
                value={reason}
                disabled={busy}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (localError) setLocalError(null);
                }}
                placeholder={
                  reasonPlaceholder ||
                  (bn
                    ? 'কেন এই পদক্ষেপ নেওয়া হচ্ছে তা সংক্ষেপে লিখুন...'
                    : 'Briefly explain why this action is being performed...')
                }
                className="w-full px-3 py-2.5 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="danger-confirm-word"
              className="block text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] mb-1.5"
            >
              {bn ? (
                <>
                  নিশ্চিত করতে লিখুন:{' '}
                  <span className="inline-block px-1.5 py-0.5 rounded bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] font-mono text-[#DC2626] dark:text-[#FCA5A5] select-all">
                    {expectedTrimmed}
                  </span>
                </>
              ) : (
                <>
                  Type to confirm:{' '}
                  <span className="inline-block px-1.5 py-0.5 rounded bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] font-mono text-[#DC2626] dark:text-[#FCA5A5] select-all">
                    {expectedTrimmed}
                  </span>
                </>
              )}
            </label>
            <input
              id="danger-confirm-word"
              type="text"
              autoComplete="off"
              value={typedWord}
              disabled={busy}
              onChange={(e) => {
                setTypedWord(e.target.value);
                if (localError) setLocalError(null);
              }}
              placeholder={expectedTrimmed}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-mono text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#DC2626]"
            />
          </div>

          <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#0D1612] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              {bn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className={`flex-1 min-h-[44px] px-4 rounded-xl text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                isWarning
                  ? 'bg-[#F97316] hover:bg-[#EA580C]'
                  : 'bg-[#DC2626] hover:bg-[#B91C1C]'
              }`}
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {confirmLabel || (bn ? 'নিশ্চিত করুন' : 'Confirm Action')}
              </span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
