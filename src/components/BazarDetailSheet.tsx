import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Calendar,
  Check,
  Loader2,
  Lock,
  PackageCheck,
  Pencil,
  Wallet,
  X,
} from 'lucide-react';
import {
  formatDisplayDate,
  formatShortDayMonth,
  formatTimestampDhakaDateTime,
  getMessMonthRange,
  getTodayDhakaYMD,
} from '../lib/dateUtils';
import {
  BAZAR_CONSTRAINTS,
  BAZAR_STATUS_LABELS,
  canEditBazarEntry,
  formatTaka,
  getBazarSourceLabel,
  getBazarStatusLabel,
  type BazarEntry,
} from '../lib/bazarEngine';
import {
  approveBazarEntry,
  rejectBazarEntry,
  voidBazarEntry,
} from '../lib/bazarService';
import { formatQty, getUnitLabel } from '../lib/inventoryEngine';
import { appendAuditLog } from '../lib/auditService';
import { getLockedMonthToast } from '../lib/monthCloseEngine';
import { notifyBazarDecision } from '../lib/notificationService';
import {
  buildMemberLookupById,
  type MessMember,
  type MessWithRole,
} from '../lib/messService';
import { useAuth } from '../contexts/AuthContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { getSafeUiErrorMessage } from '../lib/authErrors';
import { ExpenseCommentsSection } from './ExpenseCommentsSection';

interface BazarDetailSheetProps {
  entry: BazarEntry | null;
  mess: MessWithRole;
  members: MessMember[];
  actorUid: string;
  isMonthClosed?: boolean;
  onClose: () => void;
  onRequestEdit: (entry: BazarEntry) => void;
  onMutated: () => void;
}

export const BazarDetailSheet: React.FC<BazarDetailSheetProps> = ({
  entry,
  mess,
  members,
  actorUid,
  isMonthClosed = false,
  onClose,
  onRequestEdit,
  onMutated,
}) => {
  const { user, profile } = useAuth();
  const { isOnline } = useOfflineSync();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();
  const [confirmMode, setConfirmMode] = useState<'none' | 'void' | 'reject'>('none');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [receiptZoomOpen, setReceiptZoomOpen] = useState(false);

  useEffect(() => {
    setConfirmMode('none');
    setReason('');
    setActionError(null);
    setReceiptZoomOpen(false);
  }, [entry?.id]);

  useEffect(() => {
    if (!entry) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        if (receiptZoomOpen) {
          setReceiptZoomOpen(false);
        } else {
          onClose();
        }
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [entry, busy, receiptZoomOpen, onClose]);

  if (!entry) return null;

  const isActiveMember = mess.myStatus === 'active';
  const isActiveManager = mess.myRole === 'manager' && isActiveMember;
  const canManageBazar = isActiveManager || (isActiveMember && mess.myIsHelper);
  const bazarAuditRole: 'manager' | 'member' = isActiveManager ? 'manager' : 'member';
  const bazarHelperPrefix = !isActiveManager && canManageBazar ? '[সহকারী] ' : '';
  const todayYMD = getTodayDhakaYMD();

  const memberById = buildMemberLookupById(members);
  const shopper = memberById.get(entry.memberId) ?? null;
  const shopperName = shopper?.name ?? bi('অজানা সদস্য', 'Unknown member');
  const shopperInitial = shopperName.trim().slice(0, 1).toUpperCase() || 'স';

  const creator = memberById.get(entry.createdBy) ?? null;
  const updater = entry.updatedBy ? memberById.get(entry.updatedBy) ?? null : null;
  const approver = entry.approvedBy ? memberById.get(entry.approvedBy) ?? null : null;

  const allowEdit = canEditBazarEntry({
    entry,
    actorUid,
    isActiveManager: canManageBazar,
    isActiveMember,
    approvalRequired: mess.bazarSettings.approvalRequired,
    todayYMD,
  });

  const isCancelled = entry.status === 'void' || entry.status === 'rejected';
  const isPending = entry.status === 'pending';

  const actorName =
    profile?.name ||
    user?.displayName ||
    members.find((m) => m.uid === actorUid)?.name ||
    'ম্যানেজার';
  const entryMonthKey = getMessMonthRange(entry.date, mess.monthStartDay).monthKey;

  const handleApprove = async () => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    if (isMonthClosed) {
      showToast(getLockedMonthToast(lang));
      return;
    }
    if (busy || !canManageBazar) return;
    setBusy(true);
    setActionError(null);
    try {
      await approveBazarEntry({
        messId: mess.id,
        entryId: entry.id,
        managerUid: actorUid,
        actorName,
      });
      void appendAuditLog(mess.id, {
        actorUid,
        actorName,
        actorRole: bazarAuditRole,
        type: 'bazar',
        monthKey: entryMonthKey,
        memberId: entry.memberId,
        text: `${bazarHelperPrefix}${shopperName}-এর ${formatShortDayMonth(entry.date)} তারিখের বাজার (${formatTaka(entry.amount)}) অনুমোদন করেছেন`,
        before: 'অপেক্ষমাণ',
        after: 'অনুমোদিত',
      });
      void notifyBazarDecision({
        messId: mess.id,
        recipientUid: shopper?.uid,
        actorUid,
        approved: true,
        amount: entry.amount,
        items: entry.items,
        entryId: entry.id,
      });
      showToast(bi('বাজার অনুমোদন হয়েছে ✓', 'Bazar approved ✓'));
      onMutated();
      onClose();
    } catch (err) {
      console.error('Approve bazar failed:', err);
      setActionError(
        getSafeUiErrorMessage(
          err,
          bi('অনুমোদন করা যায়নি। আবার চেষ্টা করুন।', 'Could not approve. Please try again.'),
          lang
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmVoidOrReject = async () => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    if (isMonthClosed) {
      showToast(getLockedMonthToast(lang));
      return;
    }
    if (busy || !canManageBazar) return;
    setBusy(true);
    setActionError(null);
    try {
      const isReject = confirmMode === 'reject';
      if (isReject) {
        await rejectBazarEntry({
          messId: mess.id,
          entryId: entry.id,
          managerUid: actorUid,
          actorName,
          messName: mess.name,
          members,
          reason,
        });
      } else {
        await voidBazarEntry({
          messId: mess.id,
          entryId: entry.id,
          managerUid: actorUid,
          actorName,
          messName: mess.name,
          members,
          reason,
        });
      }
      void appendAuditLog(mess.id, {
        actorUid,
        actorName,
        actorRole: bazarAuditRole,
        type: 'bazar',
        monthKey: entryMonthKey,
        memberId: entry.memberId,
        text: `${bazarHelperPrefix}${shopperName}-এর ${formatShortDayMonth(entry.date)} তারিখের বাজার (${formatTaka(entry.amount)}) বাতিল করেছেন${reason.trim() ? ` — ${reason.trim()}` : ''}`,
        before: BAZAR_STATUS_LABELS[entry.status],
        after: 'বাতিল',
      });
      if (isReject) {
        void notifyBazarDecision({
          messId: mess.id,
          recipientUid: shopper?.uid,
          actorUid,
          approved: false,
          amount: entry.amount,
          items: entry.items,
          entryId: entry.id,
        });
      }
      showToast(bi('বাজার বাতিল করা হয়েছে', 'Bazar cancelled'));
      onMutated();
      onClose();
    } catch (err) {
      console.error('Void/reject bazar failed:', err);
      setActionError(
        getSafeUiErrorMessage(
          err,
          bi('বাতিল করা যায়নি। আবার চেষ্টা করুন।', 'Could not cancel. Please try again.'),
          lang
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const statusPillClass =
    entry.status === 'approved'
      ? 'bg-[#EAF4EE] text-[#0B5D3B]'
      : entry.status === 'pending'
        ? 'bg-[#FFFBEB] text-[#B45309] border border-[#D97706]/30'
        : 'bg-[#FEF2F2] text-[#DC2626] border border-[#DC2626]/20';

  const wasEdited = Boolean(entry.updatedAt && entry.status === 'approved' && !entry.approvedBy) ||
    Boolean(entry.updatedAt && entry.updatedBy && entry.status !== 'void' && entry.status !== 'rejected');

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bazar-detail-title"
        className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget && !busy) onClose();
        }}
      >
        <div className="w-full sm:max-w-lg max-h-[92dvh] bg-white rounded-t-2xl sm:rounded-2xl flex flex-col overflow-hidden shadow-xl">
          {/* Header */}
          <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3 shrink-0">
            <h2
              id="bazar-detail-title"
              className="text-lg font-bold text-[#14201A]"
            >
              {bi('বাজারের বিবরণ', 'Bazar details')}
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

          {/* Content */}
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

            {/* Amount + Status + Source Band */}
            <div className="rounded-2xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-xs font-semibold text-[#5B6B62]">
                    {bi('মোট খরচ', 'Total amount')}
                  </span>
                  <div
                    className={`mt-0.5 text-3xl font-extrabold tabular-nums ${
                      isCancelled
                        ? 'text-[#5B6B62] line-through'
                        : 'text-[#0B5D3B]'
                    }`}
                  >
                    {formatTaka(entry.amount)}
                  </div>
                </div>

                <span
                  className={`rounded-full px-3 py-1 text-xs font-bold shrink-0 ${statusPillClass}`}
                >
                  {getBazarStatusLabel(entry.status, lang)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E3E9E4]">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                    entry.source === 'fund'
                      ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                      : 'bg-[#FFF7ED] text-[#C2410C]'
                  }`}
                >
                  <Wallet className="w-3.5 h-3.5" />
                  <span>{getBazarSourceLabel(entry.source, 'full', lang)}</span>
                </span>

                <span className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#E3E9E4] px-3 py-1 text-xs font-semibold text-[#5B6B62] tabular-nums">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>{formatDisplayDate(entry.date)}</span>
                </span>
              </div>
            </div>

            {/* Shopper */}
            <div className="flex items-center gap-3">
              {shopper?.photoURL ? (
                <img
                  src={shopper.photoURL}
                  alt={shopperName}
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 rounded-full object-cover border border-[#E3E9E4] shrink-0"
                />
              ) : (
                <span className="w-11 h-11 rounded-full bg-[#EAF4EE] text-[#0B5D3B] font-bold text-base flex items-center justify-center shrink-0">
                  {shopperInitial}
                </span>
              )}
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#5B6B62]">
                  {bi('বাজার করেছেন', 'Shopped by')}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold text-[#14201A] truncate">
                    {shopperName}
                  </span>
                  {shopper?.isOffline && (
                    <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2 py-0.5 text-[11px] font-semibold">
                      {t('common.offline')}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Items */}
            <div>
              <div className="text-xs font-bold text-[#5B6B62] mb-1.5">
                {bi('কী কী কেনা হয়েছে', 'Items bought')}
              </div>
              <p className="text-base font-medium text-[#14201A] whitespace-pre-wrap break-words leading-relaxed bg-[#F7F8F5] rounded-xl p-3.5 border border-[#E3E9E4]">
                {entry.items}
              </p>
            </div>

            {/* Note */}
            {entry.note && (
              <div>
                <div className="text-xs font-bold text-[#5B6B62] mb-1">{bi('নোট', 'Note')}</div>
                <p className="text-sm font-medium text-[#14201A] break-words">
                  {entry.note}
                </p>
              </div>
            )}

            {/* Linked Kitchen Stock */}
            {entry.stockLinks && entry.stockLinks.length > 0 && (
              <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B5D3B]">
                    <PackageCheck className="w-4 h-4 shrink-0" />
                    <span>{bi('রান্নাঘরের মজুদে যুক্ত', 'Linked kitchen stock')}</span>
                  </div>
                  <span className="text-[11px] font-bold text-[#5B6B62]">
                    {entry.stockApplied
                      ? bi('মজুদে যোগ হয়েছে', 'Added to stock')
                      : isCancelled
                        ? bi('বাতিলে ফেরত হয়েছে', 'Reversed on cancel')
                        : bi('অনুমোদনের অপেক্ষায়', 'Pending approval')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {entry.stockLinks.map((link) => (
                    <span
                      key={link.itemId}
                      className="rounded-lg bg-white border border-[#E3E9E4] px-2.5 py-1 text-xs font-bold text-[#14201A] tabular-nums"
                    >
                      {link.itemName}: +{formatQty(link.qty)} {getUnitLabel(link.unit, lang)}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Optional Receipt Viewer (if receiptUrl exists) */}
            {entry.receiptUrl && (
              <div>
                <div className="text-xs font-bold text-[#5B6B62] mb-1.5">
                  {bi('রসিদের ছবি', 'Receipt photo')}
                </div>
                <button
                  type="button"
                  onClick={() => setReceiptZoomOpen(true)}
                  className="block w-full rounded-xl overflow-hidden border border-[#E3E9E4] cursor-pointer"
                >
                  <img
                    src={entry.receiptUrl}
                    alt={bi('রসিদের ছবি', 'Receipt photo')}
                    className="w-full max-h-52 object-cover"
                  />
                </button>
              </div>
            )}

            {/* Void / Reject Reason */}
            {isCancelled && entry.voidReason && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3.5 text-sm text-[#991B1B]">
                <span className="font-bold">{bi('বাতিলের কারণ: ', 'Cancellation reason: ')}</span>
                <span>{entry.voidReason}</span>
              </div>
            )}

            {/* Audit Trail Metadata */}
            <div className="pt-3 border-t border-[#E3E9E4] space-y-1 text-xs text-[#5B6B62]">
              <div>
                {bi('যোগ করেছেন:', 'Added by:')}{' '}
                <span className="font-semibold text-[#14201A]">
                  {creator?.name ?? bi('সদস্য', 'Member')}
                </span>
                {entry.createdAt && (
                  <span className="tabular-nums">
                    {' '}
                    · {formatTimestampDhakaDateTime(entry.createdAt, lang)}
                  </span>
                )}
              </div>
              {approver && entry.status === 'approved' && entry.approvedBy !== entry.createdBy && (
                <div>
                  {bi('অনুমোদন করেছেন:', 'Approved by:')}{' '}
                  <span className="font-semibold text-[#14201A]">{approver.name}</span>
                </div>
              )}
              {wasEdited && entry.updatedAt && (
                <div>
                  <span className="font-semibold text-[#0B5D3B]">
                    {bi('বদলানো হয়েছে', 'Edited')}
                  </span>
                  {updater && <span> ({updater.name})</span>}
                  <span className="tabular-nums">
                    {' '}
                    · {formatTimestampDhakaDateTime(entry.updatedAt, lang)}
                  </span>
                </div>
              )}
            </div>

            {/* Void / Reject Confirmation Box */}
            {confirmMode !== 'none' && canManageBazar && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-4 space-y-3">
                <div className="text-sm font-bold text-[#991B1B]">
                  {bi('এই বাজার বাতিল করতে চান?', 'Cancel this bazar entry?')}
                </div>
                <input
                  type="text"
                  maxLength={BAZAR_CONSTRAINTS.VOID_REASON_MAX}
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
                    onClick={() => void handleConfirmVoidOrReject()}
                    className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{bi('বাতিল নিশ্চিত করুন', 'Confirm cancel')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setConfirmMode('none');
                      setReason('');
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] font-semibold text-sm cursor-pointer"
                  >
                    {t('common.back')}
                  </button>
                </div>
              </div>
            )}

            {/* Action Buttons */}
            {confirmMode === 'none' && (
              <div className="flex flex-wrap gap-2.5 pt-1 pb-safe">
                {canManageBazar && isPending && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApprove()}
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
                    <span>{bi('অনুমোদন করুন', 'Approve')}</span>
                  </button>
                )}

                {allowEdit && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (isMonthClosed) {
                        showToast(getLockedMonthToast(lang));
                        return;
                      }
                      onClose();
                      onRequestEdit(entry);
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
                    <span>{bi('বদলান', 'Edit')}</span>
                  </button>
                )}

                {canManageBazar && !isCancelled && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (isMonthClosed) {
                        showToast(getLockedMonthToast(lang));
                        return;
                      }
                      setConfirmMode(isPending ? 'reject' : 'void');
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
                )}
              </div>
            )}

            <ExpenseCommentsSection
              mess={mess}
              members={members}
              actorUid={actorUid}
              entryType="bazar"
              entryId={entry.id}
              entryLabel={`${entry.items} (${formatTaka(entry.amount)})`}
              entryCreatorUid={entry.createdBy}
            />
          </div>
        </div>
      </div>

      {/* Receipt Tap-to-Enlarge Lightbox */}
      {receiptZoomOpen && entry.receiptUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] bg-black/90 flex items-center justify-center p-4"
          onClick={() => setReceiptZoomOpen(false)}
        >
          <button
            type="button"
            aria-label={t('common.close')}
            onClick={() => setReceiptZoomOpen(false)}
            className="absolute top-4 right-4 w-11 h-11 rounded-full bg-white/15 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={entry.receiptUrl}
            alt={bi('রসিদের ছবি', 'Receipt photo')}
            className="max-w-full max-h-[88dvh] rounded-xl object-contain"
          />
        </div>
      )}
    </>
  );
};
