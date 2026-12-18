import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Calendar,
  Check,
  Loader2,
  Lock,
  Pencil,
  Repeat,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  formatDisplayDate,
  formatTimestampDhakaDateTime,
  getMessMonthRangeFromKey,
} from '../lib/dateUtils';
import { formatTaka, roundTaka } from '../lib/bazarEngine';
import {
  FINANCE_CONSTRAINTS,
  getFixedCostTitle,
  getPaidFromLabel,
  getSplitRuleLabel,
  type FixedCostEntry,
} from '../lib/financeEngine';
import { confirmFixedCostDraft, voidFixedCost } from '../lib/financeService';
import { markComplaintLinkedFixedCostVoided } from '../lib/complaintsService';
import { appendAuditLog } from '../lib/auditService';
import { getLockedMonthToast } from '../lib/monthCloseEngine';
import { notifyFixedCostSharesAssigned } from '../lib/notificationService';
import {
  buildMemberLookupById,
  type MessMember,
  type MessWithRole,
} from '../lib/messService';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { FixedCostCategoryIcon } from './FixedCostCategoryIcon';
import { ExpenseCommentsSection } from './ExpenseCommentsSection';

interface FixedCostDetailSheetProps {
  cost: FixedCostEntry | null;
  mess: MessWithRole;
  members: MessMember[];
  actorUid: string;
  isMonthClosed?: boolean;
  onClose: () => void;
  onRequestEdit: (cost: FixedCostEntry, confirmOnSave?: boolean) => void;
  onMutated: () => void;
}

export const FixedCostDetailSheet: React.FC<FixedCostDetailSheetProps> = ({
  cost,
  mess,
  members,
  actorUid,
  isMonthClosed = false,
  onClose,
  onRequestEdit,
  onMutated,
}) => {
  const { user, profile } = useAuth();
  const { lang, bi, t } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [confirmVoid, setConfirmVoid] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setConfirmVoid(false);
    setReason('');
    setActionError(null);
  }, [cost?.id]);

  useEffect(() => {
    if (!cost) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [cost, busy, onClose]);

  if (!cost) return null;

  const isActiveManager =
    mess.myRole === 'manager' && mess.myStatus === 'active';
  const title = getFixedCostTitle(cost, lang);
  const monthRange = getMessMonthRangeFromKey(
    cost.monthKey,
    mess.monthStartDay
  );

  const memberById = buildMemberLookupById(members);
  const myMember = members.find((m) => m.uid === actorUid) ?? null;

  const paidByMember = cost.paidByMemberId
    ? memberById.get(cost.paidByMemberId)
    : null;
  const paidFromLabel =
    cost.paidFrom === 'member' && paidByMember
      ? lang === 'en'
        ? `From ${paidByMember.name}'s pocket`
        : `${paidByMember.name}-এর পকেট থেকে`
      : getPaidFromLabel(cost.paidFrom, 'full', lang);

  const creator = memberById.get(cost.createdBy) ?? null;
  const updater = cost.updatedBy ? memberById.get(cost.updatedBy) ?? null : null;

  const isDraft = cost.status === 'draft';
  const isVoid = cost.status === 'void';
  const wasEdited = Boolean(cost.updatedAt && cost.updatedBy && !isVoid);
  const sharesSum = cost.shares.reduce((acc, s) => roundTaka(acc + s.share), 0);

  const actorName =
    profile?.name ||
    user?.displayName ||
    members.find((m) => m.uid === actorUid)?.name ||
    'ম্যানেজার';

  const handleQuickConfirmDraft = async () => {
    if (isMonthClosed) {
      showToast(getLockedMonthToast(lang));
      return;
    }
    if (busy || !isActiveManager) return;
    setBusy(true);
    setActionError(null);
    try {
      await confirmFixedCostDraft({
        messId: mess.id,
        cost,
        managerUid: actorUid,
      });
      void appendAuditLog(mess.id, {
        actorUid,
        actorName,
        actorRole: 'manager',
        type: 'fixed',
        monthKey: cost.monthKey,
        memberId: null,
        text: `খসড়া ফিক্সড খরচ নিশ্চিত করেছেন — ${title} (${formatTaka(cost.amount)})`,
        before: 'খসড়া',
        after: 'নিশ্চিত',
      });
      void notifyFixedCostSharesAssigned({
        messId: mess.id,
        membersById: memberById,
        actorUid,
        categoryLabel: title,
        shares: cost.shares,
        entryId: cost.id,
      });
      showToast(bi('খরচ নিশ্চিত করা হয়েছে ✓', 'Expense confirmed ✓'));
      onMutated();
      onClose();
    } catch (err) {
      console.error('Confirm draft failed:', err);
      setActionError(bi('নিশ্চিত করা যায়নি। আবার চেষ্টা করুন।', 'Could not confirm. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmVoid = async () => {
    if (isMonthClosed) {
      showToast(getLockedMonthToast(lang));
      return;
    }
    if (busy || !isActiveManager) return;
    setBusy(true);
    setActionError(null);
    try {
      await voidFixedCost({
        messId: mess.id,
        costId: cost.id,
        managerUid: actorUid,
        reason,
      });
      if (cost.linkedComplaintId) {
        await markComplaintLinkedFixedCostVoided({
          messId: mess.id,
          complaintId: cost.linkedComplaintId,
          reason,
          managerUid: actorUid,
          managerName: actorName,
        });
      }
      void appendAuditLog(mess.id, {
        actorUid,
        actorName,
        actorRole: 'manager',
        type: 'fixed',
        monthKey: cost.monthKey,
        memberId: null,
        text: `ফিক্সড খরচ বাতিল করেছেন — ${title} (${formatTaka(cost.amount)})${reason.trim() ? ` — ${reason.trim()}` : ''}`,
        before: formatTaka(cost.amount),
        after: 'বাতিল',
      });
      showToast(bi('ফিক্সড খরচ বাতিল করা হয়েছে', 'Fixed cost voided'));
      onMutated();
      onClose();
    } catch (err) {
      console.error('Void fixed cost failed:', err);
      setActionError(bi('বাতিল করা যায়নি। আবার চেষ্টা করুন।', 'Could not void. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="fc-detail-title"
      className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg max-h-[92dvh] bg-white rounded-t-2xl sm:rounded-2xl flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
              <FixedCostCategoryIcon category={cost.category} className="w-5 h-5" />
            </span>
            <h2
              id="fc-detail-title"
              className="text-lg font-bold text-[#14201A] truncate"
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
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

          {/* Amount + Metadata Summary */}
          <div className="rounded-2xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#5B6B62]">
                  {monthRange.label}
                </div>
                <div
                  className={`mt-0.5 text-3xl font-extrabold tabular-nums ${
                    isVoid
                      ? 'text-[#5B6B62] line-through'
                      : 'text-[#0B5D3B]'
                  }`}
                >
                  {formatTaka(cost.amount)}
                </div>
              </div>

              <span
                className={`rounded-full px-3 py-1 text-xs font-bold shrink-0 ${
                  isDraft
                    ? 'bg-[#FFFBEB] text-[#B45309] border border-[#D97706]/30'
                    : isVoid
                      ? 'bg-[#FEF2F2] text-[#DC2626] border border-[#DC2626]/20'
                      : 'bg-[#EAF4EE] text-[#0B5D3B]'
                }`}
              >
                {isDraft
                  ? bi('খসড়া — যাচাই করুন', 'Draft — verify')
                  : isVoid
                    ? bi('বাতিল করা হয়েছে', 'Voided')
                    : bi('নিশ্চিত', 'Confirmed')}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E3E9E4]">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#E3E9E4] px-3 py-1 text-xs font-bold text-[#14201A]">
                <Wallet className="w-3.5 h-3.5 text-[#0B5D3B]" />
                <span>{paidFromLabel}</span>
              </span>
              <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-3 py-1 text-xs font-bold">
                {getSplitRuleLabel(cost.splitRule, 'full', lang)}
              </span>
              {cost.recurring && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7ED] text-[#C2410C] px-2.5 py-1 text-xs font-bold">
                  <Repeat className="w-3 h-3" />
                  <span>{bi('প্রতি মাসে', 'Recurring')}</span>
                </span>
              )}
              {cost.paidDate && (
                <span className="inline-flex items-center gap-1 rounded-full bg-white border border-[#E3E9E4] px-2.5 py-1 text-xs font-semibold text-[#5B6B62] tabular-nums">
                  <Calendar className="w-3 h-3" />
                  <span>{formatDisplayDate(cost.paidDate, lang)}</span>
                </span>
              )}
              {cost.linkedComplaintId && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate(
                      `/app/complaints?mess=${mess.id}&ticket=${cost.linkedComplaintId}`
                    );
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30 px-2.5 py-1 text-xs font-bold hover:bg-[#FFEDD5] cursor-pointer"
                >
                  <Wrench className="w-3 h-3" />
                  <span className="truncate max-w-[180px]">
                    {cost.linkedComplaintTitle
                      ? bi(
                          `অভিযোগ: ${cost.linkedComplaintTitle}`,
                          `Ticket: ${cost.linkedComplaintTitle}`
                        )
                      : bi('অভিযোগ দেখুন', 'View complaint')}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Note */}
          {cost.note && (
            <div>
              <div className="text-xs font-bold text-[#5B6B62] mb-1">
                {bi('নোট', 'Note')}
              </div>
              <p className="text-sm font-medium text-[#14201A] break-words bg-[#F7F8F5] rounded-xl p-3 border border-[#E3E9E4]">
                {cost.note}
              </p>
            </div>
          )}

          {/* Per-Member Shares Breakdown (Highlighted "আমার ভাগ") */}
          <div className="rounded-2xl bg-white border border-[#E3E9E4] overflow-hidden">
            <div className="px-4 py-3 bg-[#F7F8F5] border-b border-[#E3E9E4] flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#14201A]">
                {bi('কার ভাগে কত টাকা', 'Member shares')}
              </h3>
              <span className="text-xs font-extrabold text-[#0B5D3B] tabular-nums">
                {bi('মোট:', 'Total:')} {formatTaka(sharesSum)}
              </span>
            </div>

            <div className="divide-y divide-[#E3E9E4]">
              {cost.shares.map((s) => {
                const m = memberById.get(s.memberId);
                const name = m?.name ?? bi('অজানা সদস্য', 'Unknown member');
                const initial = name.trim().slice(0, 1).toUpperCase() || 'M';
                const isMe =
                  m?.uid === actorUid ||
                  s.memberId === actorUid ||
                  Boolean(
                    myMember?.previousMemberId &&
                      s.memberId === myMember.previousMemberId
                  );

                return (
                  <div
                    key={s.memberId}
                    className={`px-4 py-3 flex items-center justify-between gap-3 ${
                      isMe ? 'bg-[#EAF4EE]/80 border-l-4 border-l-[#0B5D3B]' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {m?.photoURL ? (
                        <img
                          src={m.photoURL}
                          alt={name}
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-full object-cover border border-[#E3E9E4] shrink-0"
                        />
                      ) : (
                        <span className="w-9 h-9 rounded-full bg-[#EAF4EE] text-[#0B5D3B] font-bold text-xs flex items-center justify-center shrink-0">
                          {initial}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-bold text-[#14201A] truncate">
                            {name}
                          </span>
                          {isMe && (
                            <span className="rounded-full bg-[#0B5D3B] text-white px-2 py-0.5 text-[10px] font-bold">
                              {bi('আমার ভাগ', 'My share')}
                            </span>
                          )}
                        </div>
                        {cost.splitRule !== 'custom' && (
                          <div className="text-xs font-medium text-[#5B6B62] tabular-nums">
                            {bi(`উপস্থিত: ${s.daysPresent} দিন`, `Present: ${s.daysPresent} days`)}
                          </div>
                        )}
                      </div>
                    </div>

                    <span className="text-base font-extrabold text-[#14201A] tabular-nums shrink-0">
                      {formatTaka(s.share)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Void Reason */}
          {isVoid && cost.voidReason && (
            <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3.5 text-sm text-[#991B1B]">
              <span className="font-bold">
                {bi('বাতিলের কারণ: ', 'Void reason: ')}
              </span>
              <span>{cost.voidReason}</span>
            </div>
          )}

          {/* Audit Trail */}
          <div className="pt-3 border-t border-[#E3E9E4] space-y-1 text-xs text-[#5B6B62]">
            <div>
              {bi('যোগ করেছেন:', 'Added by:')}{' '}
              <span className="font-semibold text-[#14201A]">
                {creator?.name ?? bi('ম্যানেজার', 'Manager')}
              </span>
              {cost.createdAt && (
                <span className="tabular-nums">
                  {' '}
                  · {formatTimestampDhakaDateTime(cost.createdAt, lang)}
                </span>
              )}
            </div>
            {wasEdited && cost.updatedAt && (
              <div>
                <span className="font-semibold text-[#0B5D3B]">
                  {bi('বদলানো হয়েছে', 'Edited')}
                </span>
                {updater && <span> ({updater.name})</span>}
                <span className="tabular-nums">
                  {' '}
                  · {formatTimestampDhakaDateTime(cost.updatedAt, lang)}
                </span>
              </div>
            )}
          </div>

          {/* Void Confirm */}
          {confirmVoid && isActiveManager && (
            <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-4 space-y-3">
              <div className="text-sm font-bold text-[#991B1B]">
                {bi('এই ফিক্সড খরচ বাতিল করতে চান?', 'Void this fixed cost?')}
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
                  {t('common.back')}
                </button>
              </div>
            </div>
          )}

          {/* Manager Actions */}
          {isActiveManager && !isVoid && !confirmVoid && (
            <div className="flex flex-wrap gap-2.5 pt-1 pb-safe">
              {isDraft && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleQuickConfirmDraft()}
                  className={`flex-1 min-h-[48px] px-4 rounded-xl font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer ${
                    isMonthClosed
                      ? 'bg-[#E3E9E4] text-[#5B6B62]'
                      : 'bg-[#0B5D3B] hover:bg-[#063D27] text-white'
                  }`}
                >
                  {busy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isMonthClosed ? (
                    <Lock className="w-4 h-4" />
                  ) : (
                    <Check className="w-4 h-4" />
                  )}
                  <span>{bi('নিশ্চিত করুন', 'Confirm')}</span>
                </button>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (isMonthClosed) {
                    showToast(getLockedMonthToast(lang));
                    return;
                  }
                  onClose();
                  onRequestEdit(cost, isDraft);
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
            entryType="fixed"
            entryId={cost.id}
            entryLabel={`${getFixedCostTitle(cost, lang)} (${formatTaka(cost.amount)})`}
            entryCreatorUid={cost.createdBy}
          />
        </div>
      </div>
    </div>
  );
};
