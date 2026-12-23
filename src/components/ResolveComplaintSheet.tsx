import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Info,
  Loader2,
  ReceiptText,
  Wallet,
  X,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { getSafeUiErrorMessage } from '../lib/authErrors';
import { formatTaka, roundTaka } from '../lib/bazarEngine';
import {
  getMessMonthRange,
  getMessMonthRangeFromKey,
  getTodayDhakaYMD,
  shiftMessMonth,
  type MessMonthRange,
} from '../lib/dateUtils';
import {
  computeEqualFixedCostShares,
  computeRoomFixedCostShares,
  FINANCE_CONSTRAINTS,
  getSplitRuleLabel,
  NO_ROOM_GROUP_ID,
  type FixedCostRoomAmount,
  type FixedCostShare,
  type FixedCostSplitRule,
} from '../lib/financeEngine';

function sumFixedCostShares(shares: ReadonlyArray<FixedCostShare>): number {
  return roundTaka(shares.reduce((acc, row) => acc + row.share, 0));
}
import type { MonthRecord } from '../lib/monthCloseEngine';
import type { MessMember, MessRoom, MessWithRole } from '../lib/messService';
import type { ComplaintTicket, RepairCostPayer } from '../lib/complaintsEngine';
import { resolveComplaintWithCost } from '../lib/complaintsService';

interface ResolveComplaintSheetProps {
  ticket: ComplaintTicket | null;
  mess: MessWithRole;
  members: MessMember[];
  rooms: MessRoom[];
  monthsByKey: Map<string, MonthRecord>;
  actorUid: string;
  actorName: string;
  actorRole: 'manager' | 'helper';
  onClose: () => void;
  onResolved: () => void;
}

export const ResolveComplaintSheet: React.FC<ResolveComplaintSheetProps> = ({
  ticket,
  mess,
  members,
  rooms,
  monthsByKey,
  actorUid,
  actorName,
  actorRole,
  onClose,
  onResolved,
}) => {
  const { lang, bi, t } = usePreferences();
  const { showToast } = useToast();

  const isActiveManager = actorRole === 'manager';

  const openMonthOptions = useMemo<MessMonthRange[]>(() => {
    const todayRange = getMessMonthRange(getTodayDhakaYMD(), mess.monthStartDay);
    const list: MessMonthRange[] = [];
    for (let offset = -2; offset <= 3; offset++) {
      const candidate =
        offset === 0
          ? todayRange
          : shiftMessMonth(todayRange.startDate, mess.monthStartDay, offset);
      const rec = monthsByKey.get(candidate.monthKey);
      if (rec?.status !== 'closed') {
        list.push(candidate);
      }
    }
    return list;
  }, [mess.monthStartDay, monthsByKey]);

  const defaultOpenMonthKey = useMemo(() => {
    const todayRange = getMessMonthRange(getTodayDhakaYMD(), mess.monthStartDay);
    const todayRec = monthsByKey.get(todayRange.monthKey);
    if (todayRec?.status !== 'closed') return todayRange.monthKey;
    return openMonthOptions[0]?.monthKey ?? todayRange.monthKey;
  }, [mess.monthStartDay, monthsByKey, openMonthOptions]);

  const [step, setStep] = useState<'details' | 'confirm_cost'>('details');
  const [resolutionNote, setResolutionNote] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [payer, setPayer] = useState<RepairCostPayer>('fund');
  const [payerMemberId, setPayerMemberId] = useState('');

  // Confirm Fixed Cost step state
  const [monthKey, setMonthKey] = useState(defaultOpenMonthKey);
  const [fixedTitle, setFixedTitle] = useState('');
  const [splitRule, setSplitRule] = useState<FixedCostSplitRule>('equal');
  const [roomInputMap, setRoomInputMap] = useState<Record<string, string>>({});
  const [customInputMap, setCustomInputMap] = useState<Record<string, string>>(
    {}
  );

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  useEffect(() => {
    if (!ticket) return;
    setStep('details');
    setResolutionNote(ticket.resolutionNote ?? '');
    setAmountInput(
      ticket.repairCost && ticket.repairCost.amount > 0
        ? String(ticket.repairCost.amount)
        : ''
    );
    setPayer(ticket.repairCost?.payer ?? 'fund');
    setPayerMemberId(
      ticket.repairCost?.payerMemberId ??
        activeMembers.find((m) => m.uid === actorUid)?.id ??
        activeMembers[0]?.id ??
        ''
    );
    setMonthKey(defaultOpenMonthKey);
    setFixedTitle(
      `মেরামত: ${ticket.title}`.slice(0, FINANCE_CONSTRAINTS.CUSTOM_NAME_MAX)
    );
    setSplitRule('equal');
    setRoomInputMap({});
    setCustomInputMap({});
    setErrorMsg(null);
  }, [ticket?.id, defaultOpenMonthKey]);

  const parsedAmount = useMemo(() => {
    const cleaned = amountInput.replace(/[^\d.]/g, '');
    const n = Number(cleaned);
    return Number.isFinite(n) ? roundTaka(n) : 0;
  }, [amountInput]);

  const selectedMonthRange = useMemo(
    () => getMessMonthRangeFromKey(monthKey, mess.monthStartDay),
    [monthKey, mess.monthStartDay]
  );

  const roomGroups = useMemo(() => {
    const list: { id: string; name: string }[] = rooms.map((r) => ({
      id: r.id,
      name: r.name,
    }));
    const hasUnassigned = members.some(
      (m) => m.status === 'active' && !m.roomId
    );
    if (hasUnassigned) {
      list.push({
        id: NO_ROOM_GROUP_ID,
        name: bi('রুম ছাড়া সদস্য', 'Unassigned room'),
      });
    }
    return list;
  }, [rooms, members, bi]);

  const sharePreview = useMemo<{
    shares: FixedCostShare[];
    roomAmounts: FixedCostRoomAmount[] | null;
    error: string | null;
  }>(() => {
    if (!(parsedAmount > 0)) {
      return { shares: [], roomAmounts: null, error: null };
    }
    if (splitRule === 'equal') {
      const shares = computeEqualFixedCostShares({
        amount: parsedAmount,
        members,
        monthStart: selectedMonthRange.startDate,
        monthEnd: selectedMonthRange.endDate,
      });
      return {
        shares,
        roomAmounts: null,
        error:
          shares.length === 0
            ? bi('এই মাসে কোনো সক্রিয় সদস্য নেই।', 'No active members in this month.')
            : null,
      };
    }

    if (splitRule === 'room') {
      const roomAmounts: FixedCostRoomAmount[] = roomGroups.map((g) => ({
        roomId: g.id,
        amount: roundTaka(Number(roomInputMap[g.id] || 0) || 0),
      }));
      return {
        ...computeRoomFixedCostShares({
          amount: parsedAmount,
          members,
          rooms,
          roomAmounts,
          monthStart: selectedMonthRange.startDate,
          monthEnd: selectedMonthRange.endDate,
          lang,
        }),
        roomAmounts,
      };
    }

    // custom
    const equalBaseline = computeEqualFixedCostShares({
      amount: parsedAmount,
      members,
      monthStart: selectedMonthRange.startDate,
      monthEnd: selectedMonthRange.endDate,
    });
    const customShares: FixedCostShare[] = equalBaseline.map((row) => ({
      memberId: row.memberId,
      daysPresent: row.daysPresent,
      share: roundTaka(
        customInputMap[row.memberId] !== undefined
          ? Number(customInputMap[row.memberId] || 0) || 0
          : row.share
      ),
    }));
    const customSum = sumFixedCostShares(customShares);
    const diff = roundTaka(parsedAmount - customSum);
    return {
      shares: customShares,
      roomAmounts: null,
      error:
        Math.abs(diff) > 0.01
          ? bi(
              `সবার ভাগের যোগফল ${formatTaka(parsedAmount)} হতে হবে (বর্তমানে ${formatTaka(customSum)})।`,
              `Shares must total ${formatTaka(parsedAmount)} (currently ${formatTaka(customSum)}).`
            )
          : null,
    };
  }, [
    parsedAmount,
    splitRule,
    members,
    rooms,
    roomGroups,
    roomInputMap,
    customInputMap,
    selectedMonthRange,
    bi,
  ]);

  if (!ticket) return null;

  const needsFixedCostConfirm =
    parsedAmount > 0 &&
    (payer === 'fund' || payer === 'member') &&
    isActiveManager;

  const handleStep1Submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setErrorMsg(null);

    if (amountInput.trim() && !(parsedAmount > 0)) {
      setErrorMsg(
        bi('সঠিক মেরামত খরচ (৳) লিখুন অথবা ফাঁকা রাখুন।', 'Enter a valid repair amount or leave blank.')
      );
      return;
    }
    if (parsedAmount > FINANCE_CONSTRAINTS.AMOUNT_MAX) {
      setErrorMsg(bi('টাকার পরিমাণ অনেক বেশি।', 'Amount exceeds maximum limit.'));
      return;
    }
    if (parsedAmount > 0 && payer === 'member' && !payerMemberId) {
      setErrorMsg(
        bi('কে টাকা দিয়েছেন তা নির্বাচন করুন।', 'Select the member who paid.')
      );
      return;
    }

    if (needsFixedCostConfirm) {
      setStep('confirm_cost');
      return;
    }

    // No fixed cost created (either no cost, landlord paid, or helper saving ticket note only)
    setSaving(true);
    try {
      const payerMember =
        payer === 'member'
          ? members.find((m) => m.id === payerMemberId) ?? null
          : null;
      await resolveComplaintWithCost({
        messId: mess.id,
        messName: mess.name,
        ticket,
        resolutionNote,
        repairAmount: parsedAmount > 0 ? parsedAmount : null,
        repairPayer: parsedAmount > 0 ? payer : null,
        repairPayerMember: payerMember,
        createFixedCost: false,
        fixedCostMonthKey: null,
        fixedCostTitle: null,
        fixedCostSplitRule: null,
        fixedCostShares: null,
        fixedCostRoomAmounts: null,
        members,
        actorUid,
        actorName,
        actorRole,
      });
      showToast(
        bi('অভিযোগ সমাধান হিসেবে চিহ্নিত হয়েছে ✓', 'Complaint marked as resolved ✓')
      );
      onResolved();
      onClose();
    } catch (err) {
      console.error('Resolve complaint failed:', err);
      setErrorMsg(
        getSafeUiErrorMessage(
          err,
          bi(
            'সমাধান সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।',
            'Could not save resolution. Please try again.'
          ),
          lang
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmFixedCostAndResolve = async () => {
    if (saving || !isActiveManager) return;
    setErrorMsg(null);

    if (!fixedTitle.trim()) {
      setErrorMsg(bi('ফিক্সড খরচের নাম লিখুন।', 'Enter a fixed cost title.'));
      return;
    }
    const chosenRec = monthsByKey.get(monthKey);
    if (chosenRec?.status === 'closed') {
      setErrorMsg(
        bi(
          'বন্ধ মাসে ফিক্সড খরচ যোগ করা যাবে না। খোলা মাস বেছে নিন।',
          'Cannot add fixed cost to a closed month. Pick an open month.'
        )
      );
      return;
    }
    if (sharePreview.error) {
      setErrorMsg(sharePreview.error);
      return;
    }
    if (sharePreview.shares.length === 0) {
      setErrorMsg(bi('কোনো সদস্য পাওয়া যায়নি।', 'No members found to split cost.'));
      return;
    }

    setSaving(true);
    try {
      const payerMember =
        payer === 'member'
          ? members.find((m) => m.id === payerMemberId) ?? null
          : null;
      await resolveComplaintWithCost({
        messId: mess.id,
        messName: mess.name,
        ticket,
        resolutionNote,
        repairAmount: parsedAmount,
        repairPayer: payer,
        repairPayerMember: payerMember,
        createFixedCost: true,
        fixedCostMonthKey: monthKey,
        fixedCostTitle: fixedTitle.trim(),
        fixedCostSplitRule: splitRule,
        fixedCostShares: sharePreview.shares,
        fixedCostRoomAmounts: sharePreview.roomAmounts,
        members,
        actorUid,
        actorName,
        actorRole,
      });
      showToast(
        bi(
          'সমাধান ও ফিক্সড খরচ উভয়ই যুক্ত হয়েছে ✓',
          'Resolved and fixed cost added ✓'
        )
      );
      onResolved();
      onClose();
    } catch (err) {
      console.error('Resolve with fixed cost failed:', err);
      setErrorMsg(
        getSafeUiErrorMessage(
          err,
          bi(
            'সংরক্ষণ করা যায়নি। খোলা মাস ও নেটওয়ার্ক যাচাই করে আবার চেষ্টা করুন।',
            'Could not save. Verify open month and connection.'
          ),
          lang
        )
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg max-h-[92dvh] bg-white rounded-t-2xl sm:rounded-2xl flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {step === 'confirm_cost' && (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setErrorMsg(null);
                  setStep('details');
                }}
                aria-label={t('common.back')}
                className="w-9 h-9 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-[#14201A] truncate">
                {step === 'confirm_cost'
                  ? bi('ফিক্সড খরচে যোগ নিশ্চিত করুন', 'Confirm Fixed Cost Entry')
                  : bi('সমাধান হিসেবে চিহ্নিত করুন', 'Mark Complaint Resolved')}
              </h2>
              <p className="text-xs text-[#5B6B62] truncate">{ticket.title}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        {step === 'details' ? (
          <form
            onSubmit={handleStep1Submit}
            noValidate
            className="flex-1 overflow-y-auto px-5 py-5 space-y-5"
          >
            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] font-medium flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div>
              <label className="block text-sm font-bold text-[#14201A] mb-1.5">
                {bi('সমাধানের নোট (ঐচ্ছিক)', 'Resolution note (optional)')}
              </label>
              <textarea
                rows={3}
                maxLength={500}
                value={resolutionNote}
                disabled={saving}
                onChange={(e) => setResolutionNote(e.target.value)}
                placeholder={bi(
                  'কীভাবে ঠিক করা হয়েছে লিখুন...',
                  'Describe how the issue was resolved...'
                )}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div className="rounded-2xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 space-y-4">
              <div className="flex items-center gap-2 text-sm font-bold text-[#14201A]">
                <Wallet className="w-4 h-4 text-[#0B5D3B]" />
                <span>
                  {bi(
                    'মেরামত খরচ (যদি থাকে — ঐচ্ছিক)',
                    'Repair cost (if any — optional)'
                  )}
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5B6B62] mb-1">
                  {bi('খরচের পরিমাণ (৳)', 'Amount (৳)')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={FINANCE_CONSTRAINTS.AMOUNT_MAX}
                  step="any"
                  inputMode="decimal"
                  disabled={saving}
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-base font-bold text-[#14201A] tabular-nums focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>

              {parsedAmount > 0 && (
                <>
                  <div>
                    <div className="text-xs font-semibold text-[#5B6B62] mb-1.5">
                      {bi('কে পরিশোধ করেছেন?', 'Who paid?')}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'fund', bn: 'মেস ফান্ড', en: 'Mess Fund' },
                          { id: 'member', bn: 'নিজের পকেট', en: 'Member' },
                          { id: 'landlord', bn: 'বাড়িওয়ালা', en: 'Landlord' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={saving}
                          onClick={() => setPayer(opt.id)}
                          className={`min-h-[44px] px-2.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                            payer === opt.id
                              ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                              : 'bg-white text-[#14201A] border-[#E3E9E4] hover:bg-[#EAF4EE]/60'
                          }`}
                        >
                          {bi(opt.bn, opt.en)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {payer === 'member' && (
                    <div>
                      <label className="block text-xs font-semibold text-[#5B6B62] mb-1">
                        {bi('কোন সদস্য দিয়েছেন?', 'Paid by member')}
                      </label>
                      <select
                        value={payerMemberId}
                        disabled={saving}
                        onChange={(e) => setPayerMemberId(e.target.value)}
                        className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                      >
                        {activeMembers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {payer === 'landlord' ? (
                    <div className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/20 p-3 text-xs text-[#063D27] font-medium flex items-start gap-2">
                      <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#0B5D3B]" />
                      <span>
                        {bi(
                          'বাড়িওয়ালা পরিশোধ করলে মেসের হিসাবে কোনো পরিবর্তন হবে না — শুধু অভিযোগে তথ্যটি সংরক্ষিত থাকবে।',
                          'Landlord-paid repairs stay on this ticket only — Hisab and fixed costs remain unchanged.'
                        )}
                      </span>
                    </div>
                  ) : !isActiveManager ? (
                    <div className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/30 p-3 text-xs text-[#92400E] font-medium flex items-start gap-2">
                      <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
                      <span>
                        {bi(
                          'খরচটি টিকিটে সেভ হবে। ফিক্সড খরচ শুধু মেস ম্যানেজার হিসাবে যুক্ত করতে পারবেন।',
                          'Cost will be recorded on the ticket. Only the Mess Manager can post it to Fixed Costs.'
                        )}
                      </span>
                    </div>
                  ) : (
                    <div className="rounded-xl bg-[#FFF7ED] border border-[#F97316]/30 p-3 text-xs text-[#9A3412] font-medium flex items-start gap-2">
                      <ReceiptText className="w-4 h-4 shrink-0 mt-0.5 text-[#F97316]" />
                      <span>
                        {bi(
                          'পরবর্তী ধাপে ফিক্সড খরচ হিসেবে হিসাবে যোগ করা নিশ্চিত করতে পারবেন।',
                          'Next step lets you confirm adding this to Fixed Costs for the open month.'
                        )}
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="flex gap-2.5 pt-2 pb-safe">
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] bg-white text-[#14201A] font-semibold text-sm cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {saving
                    ? bi('সংরক্ষণ হচ্ছে...', 'Saving...')
                    : needsFixedCostConfirm
                      ? bi('পরবর্তী: ফিক্সড খরচ →', 'Next: Fixed cost →')
                      : bi('সমাধান নিশ্চিত করুন', 'Mark as solved')}
                </span>
              </button>
            </div>
          </form>
        ) : (
          /* Step 2: Confirm Fixed Cost */
          <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] font-medium flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="rounded-2xl bg-[#EAF4EE] border border-[#0B5D3B]/20 p-4 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-[#063D27]">
                  {bi('মেরামত খরচ', 'Repair cost')}
                </div>
                <div className="text-2xl font-extrabold text-[#0B5D3B] tabular-nums">
                  {formatTaka(parsedAmount)}
                </div>
              </div>
              <span className="rounded-full bg-white text-[#0B5D3B] px-3 py-1 text-xs font-bold border border-[#0B5D3B]/20">
                {payer === 'fund'
                  ? bi('মেস ফান্ড', 'Mess Fund')
                  : members.find((m) => m.id === payerMemberId)?.name ??
                    bi('সদস্যের পকেট', 'Member pocket')}
              </span>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                  {bi('কোন খোলা মাসে যোগ হবে?', 'Open month')}
                </label>
                {openMonthOptions.length === 0 ? (
                  <div className="rounded-xl bg-[#FEF2F2] p-3 text-xs text-[#DC2626] font-semibold">
                    {bi(
                      'কোনো খোলা মাস পাওয়া যায়নি।',
                      'No open mess-month available.'
                    )}
                  </div>
                ) : (
                  <select
                    value={monthKey}
                    disabled={saving}
                    onChange={(e) => setMonthKey(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm font-bold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                  >
                    {openMonthOptions.map((m) => (
                      <option key={m.monthKey} value={m.monthKey}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                  {bi('ফিক্সড খরচের শিরোনাম', 'Fixed cost title')}
                </label>
                <input
                  type="text"
                  maxLength={FINANCE_CONSTRAINTS.CUSTOM_NAME_MAX}
                  disabled={saving}
                  value={fixedTitle}
                  onChange={(e) => setFixedTitle(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>

              <div>
                <div className="text-xs font-bold text-[#5B6B62] mb-1.5">
                  {bi('ভাগের নিয়ম', 'Split rule')}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(['equal', 'room', 'custom'] as FixedCostSplitRule[]).map(
                    (rule) => (
                      <button
                        key={rule}
                        type="button"
                        disabled={saving}
                        onClick={() => setSplitRule(rule)}
                        className={`min-h-[44px] px-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                          splitRule === rule
                            ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                            : 'bg-white text-[#14201A] border-[#E3E9E4] hover:bg-[#EAF4EE]/60'
                        }`}
                      >
                        {getSplitRuleLabel(rule, 'short', lang)}
                      </button>
                    )
                  )}
                </div>
              </div>

              {splitRule === 'room' && (
                <div className="rounded-xl border border-[#E3E9E4] p-3 space-y-2.5 bg-[#F7F8F5]">
                  <div className="text-xs font-bold text-[#14201A]">
                    {bi('প্রতি রুমের পরিমাণ লিখুন', 'Amount per room')}
                  </div>
                  {roomGroups.map((rg) => (
                    <div
                      key={rg.id}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="text-xs font-semibold text-[#14201A] truncate">
                        {rg.name}
                      </span>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        value={roomInputMap[rg.id] ?? ''}
                        onChange={(e) =>
                          setRoomInputMap((prev) => ({
                            ...prev,
                            [rg.id]: e.target.value,
                          }))
                        }
                        placeholder="0"
                        className="w-28 min-h-[40px] px-2.5 rounded-lg bg-white border border-[#E3E9E4] text-sm font-bold text-right tabular-nums"
                      />
                    </div>
                  ))}
                </div>
              )}

              {splitRule === 'custom' && (
                <div className="rounded-xl border border-[#E3E9E4] p-3 space-y-2.5 bg-[#F7F8F5]">
                  <div className="text-xs font-bold text-[#14201A]">
                    {bi('সদস্য অনুযায়ী ভাগ বসান', 'Enter amount per member')}
                  </div>
                  {sharePreview.shares.map((s) => {
                    const m = members.find((mem) => mem.id === s.memberId);
                    return (
                      <div
                        key={s.memberId}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="text-xs font-semibold text-[#14201A] truncate">
                          {m?.name ?? s.memberId}
                        </span>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          inputMode="decimal"
                          value={
                            customInputMap[s.memberId] ?? String(s.share)
                          }
                          onChange={(e) =>
                            setCustomInputMap((prev) => ({
                              ...prev,
                              [s.memberId]: e.target.value,
                            }))
                          }
                          className="w-28 min-h-[40px] px-2.5 rounded-lg bg-white border border-[#E3E9E4] text-sm font-bold text-right tabular-nums"
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              {splitRule === 'equal' && sharePreview.shares.length > 0 && (
                <div className="rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-[#5B6B62]">
                    <span>
                      {bi(
                        `ভাগ প্রিভিউ (${sharePreview.shares.length} জন)`,
                        `Split preview (${sharePreview.shares.length} members)`
                      )}
                    </span>
                    <span className="text-[#0B5D3B] tabular-nums">
                      {formatTaka(sumFixedCostShares(sharePreview.shares))}
                    </span>
                  </div>
                  <div className="max-h-36 overflow-y-auto divide-y divide-[#E3E9E4]">
                    {sharePreview.shares.map((s) => {
                      const m = members.find((mem) => mem.id === s.memberId);
                      return (
                        <div
                          key={s.memberId}
                          className="py-1.5 flex items-center justify-between text-xs"
                        >
                          <span className="font-semibold text-[#14201A] truncate">
                            {m?.name ?? s.memberId}
                          </span>
                          <span className="font-bold text-[#14201A] tabular-nums">
                            {formatTaka(s.share)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-2 pb-safe">
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] bg-white text-[#14201A] font-semibold text-sm cursor-pointer"
              >
                {bi('বাতিল (হিসাবে যোগ হবে না)', 'Cancel (keep Hisab untouched)')}
              </button>
              <button
                type="button"
                disabled={
                  saving ||
                  openMonthOptions.length === 0 ||
                  Boolean(sharePreview.error)
                }
                onClick={() => void handleConfirmFixedCostAndResolve()}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                <span>
                  {saving
                    ? bi('সংরক্ষণ হচ্ছে...', 'Saving...')
                    : bi('নিশ্চিত ও সমাধান ✓', 'Confirm & solve ✓')}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
