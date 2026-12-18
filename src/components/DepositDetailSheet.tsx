import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Calendar,
  Check,
  Copy,
  CreditCard,
  Loader2,
  Lock,
  Pencil,
  X,
} from 'lucide-react';
import {
  formatDisplayDate,
  formatShortDayMonth,
  formatTimestampDhakaDateTime,
  getMessMonthRange,
} from '../lib/dateUtils';
import { formatTaka } from '../lib/bazarEngine';
import {
  FINANCE_CONSTRAINTS,
  getDepositMethodLabel,
  type DepositEntry,
} from '../lib/financeEngine';
import { voidDeposit } from '../lib/financeService';
import { appendAuditLog } from '../lib/auditService';
import { getLockedMonthToast } from '../lib/monthCloseEngine';
import { buildMemberLookupById, type MessMember, type MessWithRole } from '../lib/messService';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { ExpenseCommentsSection } from './ExpenseCommentsSection';

interface DepositDetailSheetProps {
  deposit: DepositEntry | null;
  mess: MessWithRole;
  members: MessMember[];
  actorUid: string;
  isMonthClosed?: boolean;
  /** Prompt 24: only the manager/helper or the deposit owner sees TrxID */
  canViewTrx?: boolean;
  onClose: () => void;
  onRequestEdit: (deposit: DepositEntry) => void;
  onMutated: () => void;
}

export const DepositDetailSheet: React.FC<DepositDetailSheetProps> = ({
  deposit,
  mess,
  members,
  actorUid,
  isMonthClosed = false,
  canViewTrx = false,
  onClose,
  onRequestEdit,
  onMutated,
}) => {
  const { user, profile } = useAuth();
  const { lang, bi, t } = usePreferences();
  const { showToast } = useToast();
  const [confirmVoid, setConfirmVoid] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [trxCopied, setTrxCopied] = useState(false);

  useEffect(() => {
    setConfirmVoid(false);
    setReason('');
    setActionError(null);
  }, [deposit?.id]);

  useEffect(() => {
    if (!deposit) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [deposit, busy, onClose]);

  if (!deposit) return null;

  const isActiveManager =
    mess.myRole === 'manager' && mess.myStatus === 'active';
  const canManageDeposits =
    isActiveManager || (mess.myStatus === 'active' && mess.myIsHelper);
  const depositAuditRole: 'manager' | 'member' = isActiveManager ? 'manager' : 'member';
  const depositHelperPrefix = !isActiveManager && canManageDeposits ? '[সহকারী] ' : '';
  const memberById = buildMemberLookupById(members);
  const member = memberById.get(deposit.memberId) ?? null;
  const memberName = member?.name ?? bi('অজানা সদস্য', 'Unknown member');
  const initial = memberName.trim().slice(0, 1).toUpperCase() || 'স';

  const creator = memberById.get(deposit.createdBy) ?? null;
  const updater = deposit.updatedBy
    ? memberById.get(deposit.updatedBy) ?? null
    : null;

  const isVoid = deposit.status === 'void';
  const wasEdited = Boolean(deposit.updatedAt && deposit.updatedBy && !isVoid);

  const handleConfirmVoid = async () => {
    if (isMonthClosed) {
      showToast(getLockedMonthToast(lang));
      return;
    }
    if (busy || !canManageDeposits) return;
    setBusy(true);
    setActionError(null);
    const actorName =
      profile?.name ||
      user?.displayName ||
      members.find((m) => m.uid === actorUid)?.name ||
      'ম্যানেজার';
    const depMonthKey = getMessMonthRange(deposit.date, mess.monthStartDay).monthKey;
    try {
      await voidDeposit({
        messId: mess.id,
        depositId: deposit.id,
        managerUid: actorUid,
        reason,
      });
      void appendAuditLog(mess.id, {
        actorUid,
        actorName,
        actorRole: depositAuditRole,
        type: 'deposit',
        monthKey: depMonthKey,
        memberId: deposit.memberId,
        text: `${depositHelperPrefix}${memberName}-এর ${formatShortDayMonth(deposit.date)} তারিখের জমা (${formatTaka(deposit.amount)}) বাতিল করেছেন${reason.trim() ? ` — ${reason.trim()}` : ''}`,
        before: formatTaka(deposit.amount),
        after: 'বাতিল',
      });
      showToast(bi('জমা বাতিল করা হয়েছে', 'Deposit voided'));
      onMutated();
      onClose();
    } catch (err) {
      console.error('Void deposit failed:', err);
      setActionError(
        bi('বাতিল করা যায়নি। আবার চেষ্টা করুন।', 'Could not void deposit. Try again.')
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="deposit-detail-title"
      className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg max-h-[92dvh] bg-white rounded-t-2xl sm:rounded-2xl flex flex-col overflow-hidden shadow-xl">
        <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3 shrink-0">
          <h2
            id="deposit-detail-title"
            className="text-lg font-bold text-[#14201A]"
          >
            {bi('জমার বিবরণ', 'Deposit details')}
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] hover:text-[#14201A] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {actionError && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3.5 text-sm text-[#DC2626] font-medium flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{actionError}</span>
            </div>
          )}

          {/* Amount + Status */}
          <div className="rounded-2xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-xs font-semibold text-[#5B6B62]">
                  {bi('জমা পরিমাণ', 'Deposit amount')}
                </span>
                <div
                  className={`mt-0.5 text-3xl font-extrabold tabular-nums ${
                    isVoid
                      ? 'text-[#5B6B62] line-through'
                      : 'text-[#0B5D3B]'
                  }`}
                >
                  +{formatTaka(deposit.amount)}
                </div>
              </div>

              <span
                className={`rounded-full px-3 py-1 text-xs font-bold shrink-0 ${
                  isVoid
                    ? 'bg-[#FEF2F2] text-[#DC2626] border border-[#DC2626]/20'
                    : 'bg-[#EAF4EE] text-[#0B5D3B]'
                }`}
              >
                {isVoid
                  ? bi('বাতিল করা হয়েছে', 'Voided')
                  : bi('নিশ্চিত', 'Confirmed')}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E3E9E4]">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-3 py-1 text-xs font-bold">
                <CreditCard className="w-3.5 h-3.5" />
                <span>{getDepositMethodLabel(deposit.method, lang)}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#E3E9E4] px-3 py-1 text-xs font-semibold text-[#5B6B62] tabular-nums">
                <Calendar className="w-3.5 h-3.5" />
                <span>{formatDisplayDate(deposit.date, lang)}</span>
              </span>
            </div>
          </div>

          {/* Member */}
          <div className="flex items-center gap-3">
            {member?.photoURL ? (
              <img
                src={member.photoURL}
                alt={memberName}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-full object-cover border border-[#E3E9E4] shrink-0"
              />
            ) : (
              <span className="w-11 h-11 rounded-full bg-[#EAF4EE] text-[#0B5D3B] font-bold text-base flex items-center justify-center shrink-0">
                {initial}
              </span>
            )}
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#5B6B62]">
                {bi('জমা দিয়েছেন', 'Deposited by')}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold text-[#14201A] truncate">
                  {memberName}
                </span>
                {member?.isOffline && (
                  <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2 py-0.5 text-[11px] font-semibold">
                    {bi('অফলাইন', 'Offline')}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* TrxID (Prompt 24) */}
          {canViewTrx && deposit.trxId && (
            <div>
              <div className="text-xs font-bold text-[#5B6B62] mb-1">TrxID</div>
              <div className="flex items-center gap-2 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3">
                <span className="flex-1 min-w-0 text-sm font-extrabold tracking-wide text-[#14201A] break-all">
                  {deposit.trxId}
                </span>
                <button
                  type="button"
                  aria-label={bi('TrxID কপি করুন', 'Copy TrxID')}
                  onClick={() => {
                    void navigator.clipboard
                      ?.writeText(deposit.trxId ?? '')
                      .then(() => {
                        setTrxCopied(true);
                        showToast(bi('TrxID কপি হয়েছে ✓', 'TrxID copied ✓'));
                        setTimeout(() => setTrxCopied(false), 2000);
                      })
                      .catch(() =>
                        showToast(
                          bi('কপি করা যায়নি', 'Could not copy'),
                          'error'
                        )
                      );
                  }}
                  className="min-h-[40px] px-3 rounded-lg bg-white border border-[#E3E9E4] text-xs font-bold text-[#0B5D3B] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  {trxCopied ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  {bi('কপি', 'Copy')}
                </button>
              </div>
              {deposit.duplicateTrxReason && (
                <p className="mt-1.5 text-xs font-semibold text-[#92400E]">
                  {bi(
                    `একই TrxID আবার সেভের কারণ: ${deposit.duplicateTrxReason}`,
                    `Saved again with same TrxID — reason: ${deposit.duplicateTrxReason}`
                  )}
                </p>
              )}
            </div>
          )}

          {/* Note */}
          {deposit.note && (
            <div>
              <div className="text-xs font-bold text-[#5B6B62] mb-1">
                {bi('নোট', 'Note')}
              </div>
              <p className="text-sm font-medium text-[#14201A] break-words bg-[#F7F8F5] rounded-xl p-3 border border-[#E3E9E4]">
                {deposit.note}
              </p>
            </div>
          )}

          {/* Void Reason */}
          {isVoid && deposit.voidReason && (
            <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3.5 text-sm text-[#991B1B]">
              <span className="font-bold">
                {bi('বাতিলের কারণ: ', 'Void reason: ')}
              </span>
              <span>{deposit.voidReason}</span>
            </div>
          )}

          {/* Audit Trail */}
          <div className="pt-3 border-t border-[#E3E9E4] space-y-1 text-xs text-[#5B6B62]">
            <div>
              {bi('যোগ করেছেন:', 'Added by:')}{' '}
              <span className="font-semibold text-[#14201A]">
                {creator?.name ?? bi('ম্যানেজার', 'Manager')}
              </span>
              {deposit.createdAt && (
                <span className="tabular-nums">
                  {' '}
                  · {formatTimestampDhakaDateTime(deposit.createdAt, lang)}
                </span>
              )}
            </div>
            {wasEdited && deposit.updatedAt && (
              <div>
                <span className="font-semibold text-[#0B5D3B]">
                  {bi('বদলানো হয়েছে', 'Edited')}
                </span>
                {updater && <span> ({updater.name})</span>}
                <span className="tabular-nums">
                  {' '}
                  · {formatTimestampDhakaDateTime(deposit.updatedAt, lang)}
                </span>
              </div>
            )}
          </div>

          {/* Void Confirm */}
          {confirmVoid && canManageDeposits && (
            <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-4 space-y-3">
              <div className="text-sm font-bold text-[#991B1B]">
                {bi('এই জমা বাতিল করতে চান?', 'Void this deposit?')}
              </div>
              <input
                type="text"
                maxLength={FINANCE_CONSTRAINTS.VOID_REASON_MAX}
                placeholder={bi('কারণ লিখুন (ঐচ্ছিক)', 'Reason (optional)')}
                value={reason}
                disabled={busy}
                onChange={(e) => setReason(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#DC2626]/30 text-sm text-[#14201A] focus:outline-none focus:border-[#DC2626]"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmVoid()}
                  className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{bi('বাতিল নিশ্চিত করুন', 'Confirm void')}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setConfirmVoid(false);
                    setReason('');
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] font-semibold text-sm cursor-pointer"
                >
                  {bi('ফিরে যান', 'Go back')}
                </button>
              </div>
            </div>
          )}

          {/* Manager Actions */}
          {canManageDeposits && !isVoid && !confirmVoid && (
            <div className="flex gap-2.5 pt-1 pb-safe">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (isMonthClosed) {
                    showToast(getLockedMonthToast(lang));
                    return;
                  }
                  onClose();
                  onRequestEdit(deposit);
                }}
                className={`flex-1 min-h-[48px] px-4 rounded-xl border font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  isMonthClosed
                    ? 'border-[#E3E9E4] bg-[#F7F8F5] text-[#5B6B62]'
                    : 'border-[#E3E9E4] bg-white hover:bg-[#F7F8F5] text-[#14201A]'
                }`}
              >
                {isMonthClosed ? (
                  <Lock className="w-4 h-4" />
                ) : (
                  <Pencil className="w-4 h-4 text-[#0B5D3B]" />
                )}
                <span>{t('common.edit')}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (isMonthClosed) {
                    showToast(getLockedMonthToast(lang));
                    return;
                  }
                  setConfirmVoid(true);
                }}
                className={`flex-1 min-h-[48px] px-4 rounded-xl border font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  isMonthClosed
                    ? 'border-[#E3E9E4] bg-[#F7F8F5] text-[#5B6B62]'
                    : 'border-[#DC2626]/30 bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626]'
                }`}
              >
                {isMonthClosed ? (
                  <Lock className="w-4 h-4" />
                ) : (
                  <Ban className="w-4 h-4" />
                )}
                <span>{bi('বাতিল করুন', 'Void')}</span>
              </button>
            </div>
          )}

          <ExpenseCommentsSection
            mess={mess}
            members={members}
            actorUid={actorUid}
            entryType="deposit"
            entryId={deposit.id}
            entryLabel={`${bi('জমা', 'Deposit')} ${formatTaka(deposit.amount)}`}
            entryCreatorUid={deposit.createdBy}
          />
        </div>
      </div>
    </div>
  );
};
