import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Loader2,
  LogOut,
  RotateCcw,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { formatTaka } from '../lib/bazarEngine';
import { formatDisplayDate } from '../lib/dateUtils';
import type { MessMember, MessRoom, MessWithRole } from '../lib/messService';
import {
  formatDueStatusBadgeText,
  getRemainingAutoConfirmLabel,
  type ExitRequestRecord,
} from '../lib/exitFlowEngine';
import {
  confirmExitRequestByManager,
  processDueExitAutoConfirms,
  returnExitRequestWithReason,
} from '../lib/exitFlowService';
import { getSafeUiErrorMessage } from '../lib/authErrors';

interface Props {
  mess: MessWithRole;
  members: MessMember[];
  rooms: MessRoom[];
  requests: ExitRequestRecord[];
  managerUid: string;
  managerName: string;
  onUpdated: () => void;
}

export const ExitRequestsInboxCard: React.FC<Props> = ({
  mess,
  members,
  rooms,
  requests,
  managerUid,
  managerName,
  onUpdated,
}) => {
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();

  const pendingRequests = requests.filter((r) => r.status === 'pending');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [returningId, setReturningId] = useState<string | null>(null);
  const [returnReason, setReturnReason] = useState('');

  useEffect(() => {
    if (!isOnline || pendingRequests.length === 0) return;
    void processDueExitAutoConfirms({
      messId: mess.id,
      messName: mess.name,
      inviteCode: mess.inviteCode,
      requests: pendingRequests,
      members,
      rooms,
      monthStartDay: mess.monthStartDay,
      mealSettings: mess.mealSettings,
      actorUid: managerUid,
      actorName: managerName,
      managerUid,
    }).then((count) => {
      if (count > 0) {
        showToast(
          bi(
            `${count}টি বিদায় অনুরোধ সময়সীমা শেষে স্বয়ংক্রিয়ভাবে নিশ্চিত হয়েছে`,
            `${count} exit request(s) auto-confirmed after deadline`
          )
        );
        onUpdated();
      }
    });
  }, [pendingRequests.length, isOnline]);

  if (pendingRequests.length === 0) return null;

  const handleConfirm = async (req: ExitRequestRecord) => {
    if (busyId || !isOnline) return;
    setBusyId(req.id);
    try {
      await confirmExitRequestByManager({
        messId: mess.id,
        messName: mess.name,
        inviteCode: mess.inviteCode,
        request: req,
        members,
        rooms,
        monthStartDay: mess.monthStartDay,
        mealSettings: mess.mealSettings,
        managerUid,
        managerName,
      });
      showToast(bi('সদস্যের বিদায় নিশ্চিত হয়েছে ✓', 'Member exit confirmed ✓'));
      onUpdated();
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('বিদায় নিশ্চিত করা যায়নি। আবার চেষ্টা করুন।', 'Could not confirm exit.'),
          lang
        ),
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleReturn = async (req: ExitRequestRecord) => {
    if (busyId || !isOnline) return;
    if (returnReason.trim().length < 2) {
      showToast(
        bi('ফেরত পাঠানোর কারণ বাংলায় লিখুন', 'Enter a reason to send back'),
        'error'
      );
      return;
    }
    setBusyId(req.id);
    try {
      await returnExitRequestWithReason({
        messId: mess.id,
        request: req,
        reason: returnReason,
        managerUid,
        managerName,
      });
      setReturningId(null);
      setReturnReason('');
      showToast(bi('সংশোধনের জন্য ফেরত পাঠানো হয়েছে', 'Sent back for revision'));
      onUpdated();
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('ফেরত পাঠানো যায়নি।', 'Could not send back request.'),
          lang
        ),
        'error'
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#F97316]/35 shadow-soft overflow-hidden">
      <div className="px-5 py-3.5 bg-[#FFF7ED] dark:bg-[#2E1E12] border-b border-[#F97316]/25 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <LogOut className="w-4 h-4 text-[#F97316]" />
          <h2 className="text-sm sm:text-base font-bold text-[#9A3412] dark:text-[#FDBA74]">
            {bi('বিদায় অনুরোধ', 'Exit Requests')} ({pendingRequests.length})
          </h2>
        </div>
      </div>

      <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372D]">
        {pendingRequests.map((req) => {
          const badge = formatDueStatusBadgeText(req.finalNetAmount, lang);
          const isBusy = busyId === req.id;
          const isReturning = returningId === req.id;
          return (
            <div key={req.id} className="p-4 sm:p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm sm:text-base font-bold text-[#14201A] dark:text-[#F0F5F2]">
                    {req.memberName}
                  </div>
                  <div className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums mt-0.5">
                    {bi('ছাড়ার তারিখ:', 'Leave date:')}{' '}
                    {formatDisplayDate(req.leaveDate, lang)}
                  </div>
                  <div className="text-[11px] text-[#B45309] dark:text-[#FCD34D] flex items-center gap-1 mt-1 tabular-nums">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>{getRemainingAutoConfirmLabel(req.autoConfirmAtMs, lang)}</span>
                  </div>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-[11px] font-bold shrink-0 ${
                    badge.isDue
                      ? 'bg-[#FEF2F2] text-[#DC2626] border border-[#DC2626]/20'
                      : 'bg-[#EAF4EE] text-[#15803D] border border-[#15803D]/20'
                  }`}
                >
                  {badge.text}
                </span>
              </div>

              {req.reason && (
                <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] bg-[#F7F8F5] dark:bg-[#0D1612] rounded-xl px-3 py-2">
                  {bi('কারণ:', 'Reason:')} {req.reason}
                </p>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums bg-[#F7F8F5] dark:bg-[#0D1612] rounded-xl p-3">
                <div>
                  <span className="block text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('মিল খরচ', 'Meal cost')}
                  </span>
                  <span className="font-bold text-[#14201A] dark:text-[#F0F5F2]">
                    {formatTaka(req.mealCost)}
                  </span>
                </div>
                <div>
                  <span className="block text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('ফিক্সড', 'Fixed')}
                  </span>
                  <span className="font-bold text-[#14201A] dark:text-[#F0F5F2]">
                    {formatTaka(req.fixedShare)}
                  </span>
                </div>
                <div>
                  <span className="block text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('জমা + বাজার', 'Deposit + bazar')}
                  </span>
                  <span className="font-bold text-[#15803D]">
                    {formatTaka(req.depositsTotal + req.ownBazarTotal + req.ownFixedPaidTotal)}
                  </span>
                </div>
                <div>
                  <span className="block text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('অগ্রিম ফেরত', 'Advance')}
                  </span>
                  <span className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                    {formatTaka(req.advanceRefundDue)}
                  </span>
                </div>
              </div>

              {isReturning ? (
                <div className="space-y-2">
                  <input
                    type="text"
                    maxLength={300}
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    placeholder={bi(
                      'ফেরত পাঠানোর কারণ বাংলায় লিখুন...',
                      'Reason to send back...'
                    )}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372D] text-sm text-[#14201A] dark:text-[#F0F5F2]"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleReturn(req)}
                      className="flex-1 min-h-[42px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{bi('ফেরত পাঠান', 'Send back')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReturningId(null);
                        setReturnReason('');
                      }}
                      className="min-h-[42px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372D] text-xs font-semibold text-[#5B6B62] cursor-pointer"
                    >
                      {bi('বাতিল', 'Cancel')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={isBusy || !isOnline}
                    onClick={() => void handleConfirm(req)}
                    className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55"
                  >
                    {isBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    <span>{bi('নিশ্চিত করুন', 'Confirm exit')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy || !isOnline}
                    onClick={() => {
                      setReturningId(req.id);
                      setReturnReason('');
                    }}
                    className="min-h-[44px] px-4 rounded-xl border border-[#F97316]/40 text-[#C2410C] hover:bg-[#FFF7ED] text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-55"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>{bi('ফেরত পাঠান', 'Send back')}</span>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
