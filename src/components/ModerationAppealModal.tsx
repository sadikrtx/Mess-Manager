import React, { useState } from 'react';
import { Loader2, Scale, X } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  formatAppealTargetTypeLabel,
  type ModerationAppeal,
  type ModerationAppealTargetType,
} from '../lib/moderationEngine';
import { submitModerationAppeal } from '../lib/moderationService';

export interface ModerationAppealTarget {
  targetType: ModerationAppealTargetType;
  targetId: string;
  targetLabel: string;
  originalReason: string;
}

interface ModerationAppealModalProps {
  target: ModerationAppealTarget | null;
  userId: string;
  userName: string;
  existingAppeal?: ModerationAppeal | null;
  onClose: () => void;
  onSubmitted?: (appealId: string) => void;
}

export const ModerationAppealModal: React.FC<ModerationAppealModalProps> = ({
  target,
  userId,
  userName,
  existingAppeal,
  onClose,
  onSubmitted,
}) => {
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!target) return null;

  const hasPending = existingAppeal?.status === 'pending';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || hasPending) return;
    const clean = message.trim();
    if (clean.length < 5) {
      setError(
        bi(
          'আপনার ব্যাখ্যা কমপক্ষে ৫ অক্ষরে লিখুন।',
          'Please explain why this should be reviewed (min 5 chars).'
        )
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const id = await submitModerationAppeal({
        userId,
        userName,
        targetType: target.targetType,
        targetId: target.targetId,
        targetLabel: target.targetLabel,
        originalReason: target.originalReason || 'অ্যাডমিন মডারেশন সিদ্ধান্ত',
        message: clean,
      });
      showToast(
        bi(
          'আপনার আপিল জমা হয়েছে। অ্যাডমিন পর্যালোচনা করবেন।',
          'Appeal submitted. An admin will review it shortly.'
        )
      );
      setMessage('');
      onSubmitted?.(id);
      onClose();
    } catch {
      setError(
        bi(
          'আপিল জমা দেওয়া যায়নি। আবার চেষ্টা করুন।',
          'Could not submit appeal. Please try again.'
        )
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-[#14201A]/55 p-0 sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-2xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-2">
              <Scale className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
              <span>{bi('সিদ্ধান্তের বিরুদ্ধে আপিল', 'Appeal Decision')}</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#5B6B62] dark:text-[#98ABA0] truncate">
              {formatAppealTargetTypeLabel(target.targetType, lang)} · {target.targetLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={bi('বন্ধ করুন', 'Close')}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-[#5B6B62] dark:text-[#98ABA0] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-xl bg-[#FEF3C7]/60 dark:bg-[#3A280A]/50 border border-[#F59E0B]/30 p-3 text-xs text-[#92400E] dark:text-[#FCD34D] space-y-1">
          <p className="font-semibold">
            {bi('মডারেশনের কারণ:', 'Moderation reason:')}
          </p>
          <p>{target.originalReason || bi('উল্লেখ নেই', 'Not specified')}</p>
        </div>

        {existingAppeal && (
          <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3 text-xs space-y-1">
            <p className="font-semibold text-[#14201A] dark:text-[#ECF3EE]">
              {bi('আগের আপিলের অবস্থা:', 'Latest appeal status:')}{' '}
              <span className="text-[#0B5D3B] dark:text-[#6EE7B7]">
                {existingAppeal.status === 'pending'
                  ? bi('পর্যালোচনায়', 'Pending review')
                  : existingAppeal.status === 'accepted'
                    ? bi('গৃহীত', 'Accepted')
                    : bi('প্রত্যাখ্যাত', 'Rejected')}
              </span>
            </p>
            {existingAppeal.adminNote && (
              <p className="text-[#5B6B62] dark:text-[#98ABA0]">
                {bi('অ্যাডমিন নোট:', 'Admin note:')} {existingAppeal.adminNote}
              </p>
            )}
          </div>
        )}

        {hasPending ? (
          <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
            {bi(
              'এই বিষয়ে আপনার একটি আপিল ইতিমধ্যে পর্যালোচনায় রয়েছে। সিদ্ধান্ত না আসা পর্যন্ত নতুন আপিল পাঠানো যাবে না।',
              'You already have a pending appeal for this item. Please wait for the admin decision.'
            )}
          </p>
        ) : (
          <textarea
            rows={4}
            value={message}
            maxLength={500}
            onChange={(e) => {
              setMessage(e.target.value);
              if (error) setError(null);
            }}
            placeholder={bi(
              'কেন আপনার পোস্ট বা অ্যাকাউন্ট পুনরায় চালু হওয়া উচিত তা পরিষ্কারভাবে লিখুন...',
              'Explain clearly why this decision should be reversed...'
            )}
            className="w-full rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] px-3.5 py-2.5 text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
          />
        )}

        {error && (
          <p className="text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] flex-1 sm:flex-initial px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] whitespace-nowrap cursor-pointer"
          >
            {bi('বন্ধ করুন', 'Close')}
          </button>
          {!hasPending && (
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] flex-1 sm:flex-initial px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{bi('আপিল পাঠান', 'Submit Appeal')}</span>
            </button>
          )}
        </div>
      </form>
    </div>
  );
};
