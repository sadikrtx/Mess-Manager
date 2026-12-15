import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { formatDisplayDate } from '../lib/dateUtils';
import {
  resolveClosedMonthFlag,
  type ClosedMonthFlag,
} from '../lib/offlineSyncEngine';

interface ClosedMonthFlagsCardProps {
  messId: string;
  isManager: boolean;
}

export const ClosedMonthFlagsCard: React.FC<ClosedMonthFlagsCardProps> = ({
  messId,
  isManager,
}) => {
  const { user, profile } = useAuth();
  const { closedMonthFlags, isOnline } = useOfflineSync();
  const { t, lang } = usePreferences();
  const { showToast } = useToast();

  const [activeFlagId, setActiveFlagId] = useState<string | null>(null);
  const [decision, setDecision] = useState<'accepted_next_month' | 'voided'>(
    'accepted_next_month'
  );
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pendingFlags = closedMonthFlags.filter((f) => f.status === 'pending');

  if (pendingFlags.length === 0) return null;

  const handleResolve = async (flag: ClosedMonthFlag) => {
    if (!user || !isManager || submitting) return;
    if (!isOnline) {
      setError(t('common.offlineDisabled'));
      return;
    }
    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      setError(t('offline.flagReasonLabel'));
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await resolveClosedMonthFlag({
        messId,
        flag,
        decision,
        reason: trimmed,
        managerUid: user.uid,
        managerName: profile?.name ?? user.displayName ?? 'ম্যানেজার',
      });
      setActiveFlagId(null);
      setReason('');
      showToast(t('offline.flagResolvedToast'));
    } catch (err) {
      console.error('Failed to resolve closed-month flag:', err);
      setError(
        lang === 'en'
          ? 'Could not save decision. Try again.'
          : 'সিদ্ধান্ত সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/35 shadow-soft p-4 sm:p-5 space-y-3">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <h3 className="text-sm sm:text-base font-bold text-[#92400E]">
            {t('offline.closedMonthFlagTitle')} ({pendingFlags.length})
          </h3>
          <p className="text-xs text-[#92400E]/90 mt-0.5">
            {t('offline.closedMonthFlagDesc')}
          </p>
        </div>
      </div>

      <div className="space-y-2.5">
        {pendingFlags.map((flag) => {
          const isOpen = activeFlagId === flag.id;
          return (
            <div
              key={flag.id}
              className="rounded-xl bg-white border border-[#E3E9E4] p-3.5 space-y-2.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#14201A]">
                    {flag.summary}
                  </div>
                  <div className="text-xs text-[#5B6B62] mt-0.5 tabular-nums">
                    {flag.memberName} · {formatDisplayDate(flag.date)} ({flag.targetMonthKey})
                  </div>
                </div>
                <span className="rounded-full bg-[#FFFBEB] border border-[#D97706]/30 text-[#92400E] px-2.5 py-0.5 text-[11px] font-bold shrink-0">
                  {flag.flaggedLabel}
                </span>
              </div>

              {isManager && !isOpen && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={!isOnline}
                    title={!isOnline ? t('common.offlineDisabled') : undefined}
                    onClick={() => {
                      setActiveFlagId(flag.id);
                      setDecision('accepted_next_month');
                      setReason('');
                      setError(null);
                    }}
                    className="min-h-[38px] px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{t('offline.flagAcceptNextMonth')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!isOnline}
                    title={!isOnline ? t('common.offlineDisabled') : undefined}
                    onClick={() => {
                      setActiveFlagId(flag.id);
                      setDecision('voided');
                      setReason('');
                      setError(null);
                    }}
                    className="min-h-[38px] px-3 rounded-xl border border-[#DC2626]/30 bg-[#FEF2F2] text-[#DC2626] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>{t('offline.flagVoid')}</span>
                  </button>
                </div>
              )}

              {isManager && isOpen && (
                <div className="space-y-2.5 pt-2 border-t border-[#E3E9E4]">
                  <div className="text-xs font-bold text-[#14201A]">
                    {decision === 'accepted_next_month'
                      ? t('offline.flagAcceptNextMonth')
                      : t('offline.flagVoid')}
                  </div>
                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    maxLength={300}
                    placeholder={t('offline.flagReasonLabel')}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                  />
                  {error && (
                    <div className="text-xs font-semibold text-[#DC2626]">
                      {error}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleResolve(flag)}
                      className="min-h-[40px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{t('common.save')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setActiveFlagId(null);
                        setError(null);
                      }}
                      className="min-h-[40px] px-3.5 rounded-xl border border-[#E3E9E4] text-xs font-semibold text-[#5B6B62] cursor-pointer"
                    >
                      {t('common.cancel')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
