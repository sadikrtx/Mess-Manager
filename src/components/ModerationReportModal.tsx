import React, { useState } from 'react';
import { Flag, Loader2, X } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  formatReportTargetTypeLabel,
  QUICK_REPORT_REASONS,
} from '../lib/moderationEngine';
import { submitModerationReport } from '../lib/moderationService';
import type { ToLetReportTargetType } from '../lib/toLetEngine';

export interface ModerationReportTarget {
  targetType: ToLetReportTargetType;
  targetId: string;
  postId?: string;
  messId?: string | null;
  messName?: string | null;
  postArea?: string | null;
  label: string;
}

interface ModerationReportModalProps {
  target: ModerationReportTarget | null;
  reporterUid: string;
  reporterName: string;
  onClose: () => void;
  onSubmitted?: () => void;
}

export const ModerationReportModal: React.FC<ModerationReportModalProps> = ({
  target,
  reporterUid,
  reporterName,
  onClose,
  onSubmitted,
}) => {
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();
  const [selectedPreset, setSelectedPreset] = useState<string>('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!target) return null;

  const handleSelectPreset = (id: string, text: string) => {
    setSelectedPreset(id);
    setReason(text);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const finalReason = reason.trim();
    if (finalReason.length < 3) {
      setError(
        bi(
          'রিপোর্টের কারণ কমপক্ষে ৩ অক্ষরে লিখুন।',
          'Please enter a reason (at least 3 characters).'
        )
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await submitModerationReport({
        targetType: target.targetType,
        targetId: target.targetId,
        postId: target.postId || target.targetId,
        messId: target.messId || 'feed',
        messName: target.messName || target.label,
        postArea: target.postArea || 'বাংলাদেশ',
        reason: finalReason,
        reporterUid,
        reporterName,
      });
      showToast(
        bi(
          'রিপোর্ট জমা হয়েছে। অ্যাডমিন টিম যাচাই করবে।',
          'Report submitted. Our moderation team will review it.'
        )
      );
      setReason('');
      setSelectedPreset('');
      onSubmitted?.();
      onClose();
    } catch {
      setError(
        bi(
          'রিপোর্ট পাঠানো যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
          'Could not submit your report. Please try again.'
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
              <Flag className="w-4 h-4 text-[#DC2626] shrink-0" />
              <span>{bi('রিপোর্ট করুন', 'Submit Report')}</span>
            </h2>
            <p className="mt-0.5 text-xs text-[#5B6B62] dark:text-[#98ABA0] truncate">
              {formatReportTargetTypeLabel(target.targetType, lang)} · {target.label}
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

        <div className="flex flex-wrap gap-1.5">
          {QUICK_REPORT_REASONS.map((preset) => {
            const label = lang === 'en' ? preset.en : preset.bn;
            const active = selectedPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset.id, label)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#DC2626] text-white border-[#DC2626]'
                    : 'bg-[#F7F8F5] dark:bg-[#0D1612] text-[#14201A] dark:text-[#ECF3EE] border-[#E3E9E4] dark:border-[#24372E] hover:border-[#DC2626]/50'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="space-y-1.5">
          <textarea
            rows={3}
            value={reason}
            maxLength={400}
            onChange={(e) => {
              setReason(e.target.value);
              if (error) setError(null);
            }}
            placeholder={bi(
              'সমস্যার বিস্তারিত কারণ লিখুন (কমপক্ষে ৩ অক্ষর)...',
              'Describe the issue (min 3 characters)...'
            )}
            className="w-full rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] px-3.5 py-2.5 text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
          />
          <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
            {bi(
              'মিথ্যা রিপোর্ট করবেন না। প্রতিটি রিপোর্ট অ্যাডমিন মডারেশন কিউতে পর্যালোচনা করা হয়।',
              'Please report honestly. Every report is reviewed by the moderation team.'
            )}
          </p>
        </div>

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
            {bi('বাতিল', 'Cancel')}
          </button>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] flex-1 sm:flex-initial px-5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{bi('রিপোর্ট পাঠান', 'Submit Report')}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
