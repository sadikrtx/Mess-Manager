import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BedDouble,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Repeat,
  SlidersHorizontal,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  getMessMonthRangeFromKey,
  getTodayDhakaYMD,
  shiftMessMonth,
  type MessMonthRange,
} from '../lib/dateUtils';
import {
  formatTaka,
  parseTakaInput,
  roundTaka,
  sanitizeTakaTyping,
} from '../lib/bazarEngine';
import {
  buildRoomGroupsForMonth,
  computeEqualFixedCostShares,
  computeMemberDaysInMonth,
  computeRoomFixedCostShares,
  FINANCE_CONSTRAINTS,
  FIXED_COST_CATEGORIES,
  getFixedCostCategoryLabel,
  getFixedCostTitle,
  getPaidFromLabel,
  getSplitRuleLabel,
  SPLIT_RULE_LABELS,
  validateCustomFixedCostShares,
  validateFixedCostMeta,
  type FixedCostCategory,
  type FixedCostEntry,
  type FixedCostPaidFrom,
  type FixedCostRoomAmount,
  type FixedCostShare,
  type FixedCostSplitRule,
} from '../lib/financeEngine';
import { createFixedCost, updateFixedCost } from '../lib/financeService';
import { appendAuditLog } from '../lib/auditService';
import { getLockedMonthToast } from '../lib/monthCloseEngine';
import { notifyFixedCostSharesAssigned } from '../lib/notificationService';
import {
  buildMemberLookupById,
  type MessMember,
  type MessRoom,
  type MessWithRole,
} from '../lib/messService';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { FixedCostCategoryIcon } from './FixedCostCategoryIcon';

interface FixedCostEntrySheetProps {
  open: boolean;
  mess: MessWithRole;
  members: MessMember[];
  rooms: MessRoom[];
  managerUid: string;
  viewedMonthRange: MessMonthRange;
  editingCost: FixedCostEntry | null;
  /** When true on a draft edit, saving immediately confirms the draft */
  confirmOnSave?: boolean;
  onClose: () => void;
  onSaved: (savedMonthKey: string) => void;
}

export const FixedCostEntrySheet: React.FC<FixedCostEntrySheetProps> = ({
  open,
  mess,
  members,
  rooms,
  managerUid,
  viewedMonthRange,
  editingCost,
  confirmOnSave = false,
  onClose,
  onSaved,
}) => {
  const { user, profile } = useAuth();
  const { monthsByKey } = useMess();
  const { lang, bi, t } = usePreferences();
  const { showToast } = useToast();
  const todayYMD = getTodayDhakaYMD();

  const [category, setCategory] = useState<FixedCostCategory>('rent');
  const [customName, setCustomName] = useState('');
  const [amountRaw, setAmountRaw] = useState('');
  const [selectedMonth, setSelectedMonth] =
    useState<MessMonthRange>(viewedMonthRange);
  const [paidFrom, setPaidFrom] = useState<FixedCostPaidFrom>('fund');
  const [paidByMemberId, setPaidByMemberId] = useState<string>('');
  const [splitRule, setSplitRule] = useState<FixedCostSplitRule>('equal');
  const [roomInputs, setRoomInputs] = useState<Record<string, string>>({});
  const [customInputs, setCustomInputs] = useState<Record<string, string>>({});
  const [recurring, setRecurring] = useState(false);
  const [paidDate, setPaidDate] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  const memberById = useMemo(() => buildMemberLookupById(members), [members]);

  // Present members for the selected mess-month
  const presentMembers = useMemo(() => {
    return members
      .map((m) => ({
        member: m,
        daysPresent: computeMemberDaysInMonth(
          m,
          selectedMonth.startDate,
          selectedMonth.endDate
        ),
      }))
      .filter((item) => item.daysPresent > 0);
  }, [members, selectedMonth.startDate, selectedMonth.endDate]);

  const roomGroups = useMemo(
    () =>
      buildRoomGroupsForMonth({
        members,
        rooms,
        monthStart: selectedMonth.startDate,
        monthEnd: selectedMonth.endDate,
        lang,
      }),
    [members, rooms, selectedMonth.startDate, selectedMonth.endDate, lang]
  );

  // Initialize form whenever opened
  useEffect(() => {
    if (!open) return;

    if (editingCost) {
      setCategory(editingCost.category);
      setCustomName(editingCost.customName ?? '');
      setAmountRaw(String(editingCost.amount));
      setSelectedMonth(
        getMessMonthRangeFromKey(editingCost.monthKey, mess.monthStartDay)
      );
      setPaidFrom(editingCost.paidFrom);
      setPaidByMemberId(editingCost.paidByMemberId ?? '');
      setSplitRule(
        editingCost.splitRule === 'room' && rooms.length === 0
          ? 'equal'
          : editingCost.splitRule
      );

      const nextRoomInputs: Record<string, string> = {};
      if (editingCost.roomAmounts) {
        for (const ra of editingCost.roomAmounts) {
          nextRoomInputs[ra.roomId] = String(ra.amount);
        }
      }
      setRoomInputs(nextRoomInputs);

      const nextCustomInputs: Record<string, string> = {};
      for (const s of editingCost.shares) {
        nextCustomInputs[s.memberId] = String(s.share);
      }
      setCustomInputs(nextCustomInputs);

      setRecurring(editingCost.recurring);
      setPaidDate(editingCost.paidDate ?? '');
      setNote(editingCost.note ?? '');
      setFormError(null);
    } else {
      setCategory('rent');
      setCustomName('');
      setAmountRaw('');
      setSelectedMonth(viewedMonthRange);
      setPaidFrom('fund');
      setPaidByMemberId('');
      setSplitRule('equal');
      setRoomInputs({});
      setCustomInputs({});
      setRecurring(false);
      setPaidDate('');
      setNote('');
      setFormError(null);
    }
  }, [open, editingCost, viewedMonthRange, mess.monthStartDay, rooms.length]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, saving, onClose]);

  const parsedAmount = useMemo(() => {
    const res = parseTakaInput(amountRaw);
    return res.value ?? 0;
  }, [amountRaw]);

  // Live equal pro-rata shares
  const equalShares = useMemo(
    () =>
      computeEqualFixedCostShares({
        amount: parsedAmount,
        members,
        monthStart: selectedMonth.startDate,
        monthEnd: selectedMonth.endDate,
      }),
    [parsedAmount, members, selectedMonth.startDate, selectedMonth.endDate]
  );

  // Live room amounts list & calculated room shares
  const roomAmountsList: FixedCostRoomAmount[] = useMemo(
    () =>
      roomGroups.map((g) => {
        const val = Number(roomInputs[g.roomId] ?? '0');
        return {
          roomId: g.roomId,
          amount: Number.isFinite(val) && val >= 0 ? roundTaka(val) : 0,
        };
      }),
    [roomGroups, roomInputs]
  );

  const roomResult = useMemo(
    () =>
      computeRoomFixedCostShares({
        amount: parsedAmount,
        members,
        rooms,
        roomAmounts: roomAmountsList,
        monthStart: selectedMonth.startDate,
        monthEnd: selectedMonth.endDate,
        lang,
      }),
    [
      parsedAmount,
      members,
      rooms,
      roomAmountsList,
      selectedMonth.startDate,
      selectedMonth.endDate,
      lang,
    ]
  );

  // Live custom shares list & validation
  const customSharesList: FixedCostShare[] = useMemo(
    () =>
      presentMembers.map(({ member, daysPresent }) => {
        const raw = customInputs[member.id] ?? '0';
        const val = Number(raw);
        return {
          memberId: member.id,
          daysPresent,
          share: Number.isFinite(val) && val >= 0 ? roundTaka(val) : 0,
        };
      }),
    [presentMembers, customInputs]
  );

  const customValidation = useMemo(
    () => validateCustomFixedCostShares(parsedAmount, customSharesList, lang),
    [parsedAmount, customSharesList, lang]
  );

  // Pre-fill custom inputs from equal split when switching to custom if empty
  const handleSelectSplitRule = (rule: FixedCostSplitRule) => {
    if (rule === 'room' && rooms.length === 0) return;
    setSplitRule(rule);
    setFormError(null);

    if (rule === 'custom') {
      const hasAnyCustom = Object.values(customInputs).some(
        (v) => v && Number(v) > 0
      );
      if (!hasAnyCustom && equalShares.length > 0) {
        const seeded: Record<string, string> = {};
        for (const s of equalShares) {
          seeded[s.memberId] = String(s.share);
        }
        setCustomInputs(seeded);
      }
    } else if (rule === 'room') {
      const hasAnyRoom = Object.values(roomInputs).some(
        (v) => v && Number(v) > 0
      );
      if (!hasAnyRoom && parsedAmount > 0) {
        distributeEqualAcrossOccupiedRooms(parsedAmount);
      }
    }
  };

  const distributeEqualAcrossOccupiedRooms = (total: number) => {
    const occupied = roomGroups.filter((g) => g.occupants.length > 0);
    if (occupied.length === 0 || total <= 0) return;
    const base = Math.floor(total / occupied.length);
    const rem = roundTaka(total - base * occupied.length);
    const next: Record<string, string> = {};
    for (const g of roomGroups) {
      next[g.roomId] = '0';
    }
    occupied.forEach((g, idx) => {
      next[g.roomId] = String(idx === 0 ? roundTaka(base + rem) : base);
    });
    setRoomInputs(next);
  };

  if (!open) return null;

  const isEditMode = Boolean(editingCost);
  const isDraftConfirm = Boolean(editingCost?.status === 'draft' && confirmOnSave);
  const roomsDisabled = rooms.length === 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const metaCheck = validateFixedCostMeta({
      category,
      customName,
      amountRaw,
      monthKey: selectedMonth.monthKey,
      paidFrom,
      paidByMemberId: paidFrom === 'member' ? paidByMemberId : null,
      paidDate,
      todayYMD,
      note,
      lang,
    });

    if (metaCheck.error || metaCheck.parsedAmount === null) {
      setFormError(
        metaCheck.error ??
          bi('তথ্য সঠিকভাবে পূরণ করুন।', 'Please fill in the fields correctly.')
      );
      return;
    }

    if (presentMembers.length === 0) {
      setFormError(
        bi('এই মাসে কোনো সক্রিয় সদস্য পাওয়া যায়নি।', 'No active members found in this month.')
      );
      return;
    }

    let finalShares: FixedCostShare[] = [];
    let finalRoomAmounts: FixedCostRoomAmount[] | null = null;

    if (splitRule === 'equal') {
      finalShares = equalShares;
    } else if (splitRule === 'room') {
      if (roomsDisabled) {
        setFormError(bi('আগে রুম যোগ করুন।', 'Add rooms first.'));
        return;
      }
      if (roomResult.error) {
        setFormError(roomResult.error);
        return;
      }
      finalShares = roomResult.shares;
      finalRoomAmounts = roomAmountsList;
    } else {
      if (!customValidation.valid) {
        setFormError(
          customValidation.error ??
            bi('সদস্যদের ভাগের যোগফল মিলছে না।', "Member shares don't add up to total.")
        );
        return;
      }
      finalShares = customSharesList;
    }

    if (
      monthsByKey.get(selectedMonth.monthKey)?.status === 'closed' ||
      (editingCost && monthsByKey.get(editingCost.monthKey)?.status === 'closed')
    ) {
      setFormError(getLockedMonthToast(lang));
      return;
    }

    const actorName =
      profile?.name ||
      user?.displayName ||
      members.find((m) => m.uid === managerUid)?.name ||
      'ম্যানেজার';
    const nextTitle = getFixedCostTitle({
      category,
      customName: category === 'other' ? customName.trim() : null,
    });

    setSaving(true);
    setFormError(null);
    try {
      if (editingCost) {
        const nextStatus: 'confirmed' | 'draft' =
          editingCost.status === 'draft'
            ? confirmOnSave
              ? 'confirmed'
              : 'draft'
            : 'confirmed';

        await updateFixedCost({
          messId: mess.id,
          costId: editingCost.id,
          managerUid,
          category,
          customName: category === 'other' ? customName : null,
          amount: metaCheck.parsedAmount,
          monthKey: selectedMonth.monthKey,
          paidFrom,
          paidByMemberId: paidFrom === 'member' ? paidByMemberId : null,
          splitRule,
          shares: finalShares,
          roomAmounts: finalRoomAmounts,
          recurring,
          status: nextStatus,
          paidDate: paidDate.trim() || null,
          note,
        });
        void appendAuditLog(mess.id, {
          actorUid: managerUid,
          actorName,
          actorRole: 'manager',
          type: 'fixed',
          monthKey: selectedMonth.monthKey,
          memberId: null,
          text: isDraftConfirm
            ? `খসড়া ফিক্সড খরচ নিশ্চিত করেছেন — ${nextTitle} (${formatTaka(metaCheck.parsedAmount)})`
            : `ফিক্সড খরচ বদলেছেন — ${nextTitle}`,
          before: `${formatTaka(editingCost.amount)} (${SPLIT_RULE_LABELS[editingCost.splitRule].short})`,
          after: `${formatTaka(metaCheck.parsedAmount)} (${SPLIT_RULE_LABELS[splitRule].short})`,
        });
        if (editingCost.status === 'draft' && nextStatus === 'confirmed') {
          void notifyFixedCostSharesAssigned({
            messId: mess.id,
            membersById: memberById,
            actorUid: managerUid,
            categoryLabel: nextTitle,
            shares: finalShares,
            entryId: editingCost.id,
          });
        }
        showToast(
          isDraftConfirm
            ? bi('খরচ নিশ্চিত করা হয়েছে ✓', 'Expense confirmed ✓')
            : bi('বদল সংরক্ষণ হয়েছে ✓', 'Changes saved ✓')
        );
      } else {
        const created = await createFixedCost({
          messId: mess.id,
          managerUid,
          category,
          customName: category === 'other' ? customName : null,
          amount: metaCheck.parsedAmount,
          monthKey: selectedMonth.monthKey,
          paidFrom,
          paidByMemberId: paidFrom === 'member' ? paidByMemberId : null,
          splitRule,
          shares: finalShares,
          roomAmounts: finalRoomAmounts,
          recurring,
          status: 'confirmed',
          paidDate: paidDate.trim() || null,
          note,
        });
        void appendAuditLog(mess.id, {
          actorUid: managerUid,
          actorName,
          actorRole: 'manager',
          type: 'fixed',
          monthKey: selectedMonth.monthKey,
          memberId: null,
          text: `ফিক্সড খরচ যোগ করেছেন — ${nextTitle} (${formatTaka(metaCheck.parsedAmount)}, ${SPLIT_RULE_LABELS[splitRule].short})`,
          before: null,
          after: formatTaka(metaCheck.parsedAmount),
        });
        void notifyFixedCostSharesAssigned({
          messId: mess.id,
          membersById: memberById,
          actorUid: managerUid,
          categoryLabel: nextTitle,
          shares: finalShares,
          entryId: created.id,
        });
        showToast(bi('ফিক্সড খরচ যোগ হয়েছে ✓', 'Fixed cost added ✓'));
      }

      onSaved(selectedMonth.monthKey);
      onClose();
    } catch (err) {
      console.error('Failed to save fixed cost:', err);
      setFormError(
        bi(
          'খরচ সংরক্ষণ করা যায়নি। আপনার লেখা তথ্য রাখা আছে, আবার চেষ্টা করুন।',
          'Could not save fixed cost. Your inputs are kept — please try again.'
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const previewShares =
    splitRule === 'equal'
      ? equalShares
      : splitRule === 'room'
        ? roomResult.shares
        : customSharesList;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="fixed-cost-sheet-title"
      className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="w-full sm:max-w-xl h-[100dvh] sm:h-auto sm:max-h-[92dvh] bg-white sm:rounded-2xl flex flex-col overflow-hidden shadow-xl">
        {/* Sticky Header */}
        <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3 shrink-0">
          <h2
            id="fixed-cost-sheet-title"
            className="text-lg font-bold text-[#14201A]"
          >
            {isDraftConfirm
              ? bi('খসড়া যাচাই ও নিশ্চিত করুন', 'Review & confirm draft')
              : isEditMode
                ? bi('ফিক্সড খরচ বদলান', 'Edit fixed cost')
                : bi('ফিক্সড খরচ যোগ করুন', 'Add fixed cost')}
          </h2>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="flex-1 overflow-y-auto px-5 py-5 space-y-5"
        >
          {formError && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3.5 text-sm text-[#DC2626] font-medium flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* 1. Category Chips Grid */}
          <div>
            <span className="block text-sm font-bold text-[#14201A] mb-2">
              {bi('খরচের ধরন', 'Expense category')}
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {FIXED_COST_CATEGORIES.map((cat) => {
                const active = category === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      setCategory(cat.id);
                      if (formError) setFormError(null);
                    }}
                    className={`min-h-[48px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                        : 'bg-[#F7F8F5] border-[#E3E9E4] text-[#14201A] hover:bg-[#EAF4EE]'
                    }`}
                  >
                    <FixedCostCategoryIcon
                      category={cat.id}
                      className="w-4 h-4 shrink-0"
                    />
                    <span className="truncate">
                      {getFixedCostCategoryLabel(cat.id, lang)}
                    </span>
                  </button>
                );
              })}
            </div>

            {category === 'other' && (
              <input
                type="text"
                maxLength={FINANCE_CONSTRAINTS.CUSTOM_NAME_MAX}
                placeholder={bi(
                  'খরচের নাম লিখুন (যেমন: সার্ভিস চার্জ)',
                  'Expense name (e.g. Service charge)'
                )}
                value={customName}
                disabled={saving}
                onChange={(e) => {
                  setCustomName(e.target.value);
                  if (formError) setFormError(null);
                }}
                className="mt-2.5 w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-base text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
              />
            )}
          </div>

          {/* 2. Amount Big Input */}
          <div>
            <label
              htmlFor="fc-amount-input"
              className="block text-sm font-bold text-[#14201A] mb-2"
            >
              {bi('কত টাকা', 'Amount')}
            </label>
            <div className="relative flex items-center">
              <span
                aria-hidden="true"
                className="absolute left-4 text-2xl font-extrabold text-[#0B5D3B] select-none"
              >
                ৳
              </span>
              <input
                id="fc-amount-input"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                value={amountRaw}
                disabled={saving}
                onChange={(e) => {
                  setAmountRaw(sanitizeTakaTyping(e.target.value));
                  if (formError) setFormError(null);
                }}
                className="w-full min-h-[60px] pl-11 pr-4 rounded-xl bg-[#F7F8F5] border-2 border-[#E3E9E4] text-2xl sm:text-3xl font-extrabold text-[#14201A] tabular-nums focus:outline-none focus:bg-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
              />
            </div>
          </div>

          {/* 3. কোন মাসের (Mess-Month Picker) */}
          <div>
            <span className="block text-sm font-bold text-[#14201A] mb-2">
              {bi('কোন মাসের', 'Which month')}
            </span>
            <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-2 py-1.5 flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={saving}
                aria-label={bi('আগের মাস', 'Previous month')}
                onClick={() =>
                  setSelectedMonth((prev) =>
                    shiftMessMonth(prev.startDate, mess.monthStartDay, -1)
                  )
                }
                className="w-10 h-10 rounded-lg bg-white border border-[#E3E9E4] hover:bg-[#EAF4EE] flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <span className="text-sm sm:text-base font-bold text-[#14201A] tabular-nums text-center">
                {selectedMonth.label}
              </span>
              <button
                type="button"
                disabled={saving}
                aria-label={bi('পরের মাস', 'Next month')}
                onClick={() =>
                  setSelectedMonth((prev) =>
                    shiftMessMonth(prev.startDate, mess.monthStartDay, 1)
                  )
                }
                className="w-10 h-10 rounded-lg bg-white border border-[#E3E9E4] hover:bg-[#EAF4EE] flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* 4. টাকা কোথা থেকে দেওয়া হয়েছে (3 Cards) */}
          <div>
            <span className="block text-sm font-bold text-[#14201A] mb-2">
              {bi('টাকা কোথা থেকে দেওয়া হয়েছে', 'Paid from')}
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  { id: 'fund', icon: Wallet },
                  { id: 'manager', icon: UserCheck },
                  { id: 'member', icon: Users },
                ] as const
              ).map(({ id, icon: Icon }) => {
                const active = paidFrom === id;
                return (
                  <button
                    key={id}
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      setPaidFrom(id);
                      if (id !== 'member') setPaidByMemberId('');
                      if (formError) setFormError(null);
                    }}
                    className={`min-h-[56px] p-3 rounded-xl border-2 text-left flex sm:flex-col items-center sm:items-start justify-between gap-2 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                        : 'bg-white border-[#E3E9E4] text-[#14201A] hover:border-[#0B5D3B]/40'
                    }`}
                  >
                    <div className="flex items-center gap-2 sm:w-full sm:justify-between">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-white' : 'text-[#0B5D3B]'
                        }`}
                      />
                      {active && <Check className="w-4 h-4 text-white shrink-0" />}
                    </div>
                    <span className="text-xs sm:text-sm font-bold leading-snug">
                      {getPaidFromLabel(id, 'full', lang)}
                    </span>
                  </button>
                );
              })}
            </div>

            {paidFrom === 'member' && (
              <div className="mt-3">
                <span className="block text-xs font-bold text-[#5B6B62] mb-1.5">
                  {bi('কোন সদস্য টাকা দিয়েছেন?', 'Which member paid?')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {activeMembers.map((m) => {
                    const selected = paidByMemberId === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        disabled={saving}
                        onClick={() => {
                          setPaidByMemberId(m.id);
                          if (formError) setFormError(null);
                        }}
                        className={`min-h-[40px] px-3 rounded-xl border text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                            : 'bg-[#F7F8F5] border-[#E3E9E4] text-[#14201A] hover:bg-[#EAF4EE]'
                        }`}
                      >
                        {m.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 5. ভাগের নিয়ম (3 Rows + Live Preview) */}
          <div className="space-y-3">
            <span className="block text-sm font-bold text-[#14201A]">
              {bi('ভাগের নিয়ম', 'Split rule')}
            </span>

            <div className="space-y-2">
              {/* Rule 1: Equal */}
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSelectSplitRule('equal')}
                className={`w-full min-h-[52px] px-4 py-3 rounded-xl border-2 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                  splitRule === 'equal'
                    ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#063D27]'
                    : 'bg-white border-[#E3E9E4] text-[#14201A] hover:bg-[#F7F8F5]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Users className="w-5 h-5 text-[#0B5D3B] shrink-0" />
                  <span className="text-sm sm:text-base font-bold">
                    {getSplitRuleLabel('equal', 'full', lang)}
                  </span>
                </span>
                {splitRule === 'equal' && (
                  <span className="w-6 h-6 rounded-full bg-[#0B5D3B] text-white flex items-center justify-center shrink-0">
                    <Check className="w-3.5 h-3.5" />
                  </span>
                )}
              </button>

              {/* Rule 2: Room */}
              <button
                type="button"
                disabled={saving || roomsDisabled}
                onClick={() => handleSelectSplitRule('room')}
                className={`w-full min-h-[52px] px-4 py-3 rounded-xl border-2 flex items-center justify-between gap-3 text-left transition-colors ${
                  roomsDisabled
                    ? 'bg-[#F7F8F5] border-[#E3E9E4] text-[#5B6B62] opacity-70 cursor-not-allowed'
                    : splitRule === 'room'
                      ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#063D27] cursor-pointer'
                      : 'bg-white border-[#E3E9E4] text-[#14201A] hover:bg-[#F7F8F5] cursor-pointer'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <BedDouble className="w-5 h-5 text-[#0B5D3B] shrink-0" />
                  <span className="min-w-0">
                    <span className="block text-sm sm:text-base font-bold">
                      {getSplitRuleLabel('room', 'full', lang)}
                    </span>
                    {roomsDisabled && (
                      <span className="block text-xs font-semibold text-[#D97706]">
                        {bi('আগে রুম যোগ করুন।', 'Add rooms first.')}
                      </span>
                    )}
                  </span>
                </span>
                {splitRule === 'room' && !roomsDisabled && (
                  <span className="w-6 h-6 rounded-full bg-[#0B5D3B] text-white flex items-center justify-center shrink-0">
                    <Check className="w-3.5 h-3.5" />
                  </span>
                )}
              </button>

              {/* Rule 3: Custom */}
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSelectSplitRule('custom')}
                className={`w-full min-h-[52px] px-4 py-3 rounded-xl border-2 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                  splitRule === 'custom'
                    ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#063D27]'
                    : 'bg-white border-[#E3E9E4] text-[#14201A] hover:bg-[#F7F8F5]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <SlidersHorizontal className="w-5 h-5 text-[#0B5D3B] shrink-0" />
                  <span className="text-sm sm:text-base font-bold">
                    {getSplitRuleLabel('custom', 'full', lang)}
                  </span>
                </span>
                {splitRule === 'custom' && (
                  <span className="w-6 h-6 rounded-full bg-[#0B5D3B] text-white flex items-center justify-center shrink-0">
                    <Check className="w-3.5 h-3.5" />
                  </span>
                )}
              </button>
            </div>

            {/* Room Amount Inputs (when splitRule === 'room') */}
            {splitRule === 'room' && !roomsDisabled && (
              <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#14201A]">
                    {bi('প্রতি রুমের পরিমাণ বসান', 'Enter amount per room')}
                  </span>
                  {parsedAmount > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        distributeEqualAcrossOccupiedRooms(parsedAmount)
                      }
                      className="text-xs font-bold text-[#0B5D3B] hover:underline cursor-pointer"
                    >
                      {bi('সমান ভাগ বসান', 'Split equally')}
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  {roomGroups.map((group) => (
                    <div
                      key={group.roomId}
                      className="flex items-center justify-between gap-3 bg-white rounded-xl border border-[#E3E9E4] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#14201A] truncate">
                          {group.label}
                        </div>
                        <div className="text-xs text-[#5B6B62] tabular-nums">
                          {bi(`${group.occupants.length} জন`, `${group.occupants.length} members`)}
                        </div>
                      </div>
                      <div className="relative w-32 shrink-0">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-[#5B6B62]">
                          ৳
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="0"
                          value={roomInputs[group.roomId] ?? ''}
                          disabled={saving}
                          onChange={(e) => {
                            const nextVal = sanitizeTakaTyping(e.target.value);
                            setRoomInputs((prev) => ({
                              ...prev,
                              [group.roomId]: nextVal,
                            }));
                            if (formError) setFormError(null);
                          }}
                          className="w-full min-h-[42px] pl-7 pr-3 rounded-lg bg-[#F7F8F5] border border-[#E3E9E4] text-right text-sm font-bold text-[#14201A] tabular-nums focus:outline-none focus:bg-white focus:border-[#0B5D3B]"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {parsedAmount > 0 && roomResult.error && (
                  <div className="rounded-lg bg-[#FEF2F2] border border-[#DC2626]/25 px-3 py-2 text-xs font-bold text-[#DC2626] tabular-nums">
                    {roomResult.error}
                  </div>
                )}
              </div>
            )}

            {/* Custom Per-Member Inputs (when splitRule === 'custom') */}
            {splitRule === 'custom' && (
              <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs font-bold tabular-nums">
                  <span className="text-[#14201A]">
                    {bi('সদস্যদের ভাগ বসান', 'Enter member shares')}
                  </span>
                  <span
                    className={
                      customValidation.valid
                        ? 'text-[#0B5D3B]'
                        : 'text-[#DC2626]'
                    }
                  >
                    {bi('যোগফল:', 'Sum:')} {formatTaka(customValidation.sum)} /{' '}
                    {formatTaka(parsedAmount)}
                  </span>
                </div>

                <div className="space-y-2">
                  {presentMembers.map(({ member }) => (
                    <div
                      key={member.id}
                      className="flex items-center justify-between gap-3 bg-white rounded-xl border border-[#E3E9E4] px-3 py-2"
                    >
                      <span className="text-sm font-bold text-[#14201A] truncate">
                        {member.name}
                      </span>
                      <div className="relative w-32 shrink-0">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-[#5B6B62]">
                          ৳
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="0"
                          value={customInputs[member.id] ?? ''}
                          disabled={saving}
                          onChange={(e) => {
                            const nextVal = sanitizeTakaTyping(e.target.value);
                            setCustomInputs((prev) => ({
                              ...prev,
                              [member.id]: nextVal,
                            }));
                            if (formError) setFormError(null);
                          }}
                          className="w-full min-h-[42px] pl-7 pr-3 rounded-lg bg-[#F7F8F5] border border-[#E3E9E4] text-right text-sm font-bold text-[#14201A] tabular-nums focus:outline-none focus:bg-white focus:border-[#0B5D3B]"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {parsedAmount > 0 && customValidation.error && (
                  <div className="rounded-lg bg-[#FEF2F2] border border-[#DC2626]/25 px-3 py-2 text-xs font-bold text-[#DC2626] tabular-nums">
                    {customValidation.error}
                  </div>
                )}
              </div>
            )}

            {/* Live Share Preview (for Equal & Room rules) */}
            {splitRule !== 'custom' && parsedAmount > 0 && previewShares.length > 0 && (
              <div className="rounded-xl bg-[#EAF4EE]/60 border border-[#0B5D3B]/15 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-[#063D27] tabular-nums">
                  <span>{bi('সদস্য অনুযায়ী ভাগ (প্রিভিউ)', 'Share preview by member')}</span>
                  <span>
                    {bi('মোট:', 'Total:')}{' '}
                    {formatTaka(
                      previewShares.reduce((a, s) => roundTaka(a + s.share), 0)
                    )}
                  </span>
                </div>
                <div className="divide-y divide-[#0B5D3B]/10">
                  {previewShares.map((s) => {
                    const m = memberById.get(s.memberId);
                    return (
                      <div
                        key={s.memberId}
                        className="py-1.5 flex items-center justify-between gap-2 text-xs sm:text-sm"
                      >
                        <span className="font-semibold text-[#14201A] truncate">
                          {m?.name ?? bi('সদস্য', 'Member')}
                          <span className="ml-1.5 text-xs text-[#5B6B62] tabular-nums">
                            ({s.daysPresent} {bi('দিন', 'days')})
                          </span>
                        </span>
                        <span className="font-extrabold text-[#0B5D3B] tabular-nums shrink-0">
                          {formatTaka(s.share)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 6. Recurring Toggle */}
          <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-4 py-3.5 flex items-center justify-between gap-3">
            <span className="flex items-center gap-2.5 text-sm font-bold text-[#14201A]">
              <Repeat className="w-4 h-4 text-[#0B5D3B] shrink-0" />
              <span>{bi('প্রতি মাসে একই খরচ', 'Same cost every month')}</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={recurring}
              disabled={saving}
              onClick={() => setRecurring((prev) => !prev)}
              className={`min-h-[40px] min-w-[76px] px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                recurring
                  ? 'bg-[#0B5D3B] text-white'
                  : 'bg-white border border-[#D8E2DC] text-[#5B6B62]'
              }`}
            >
              {recurring ? bi('হ্যাঁ', 'Yes') : bi('না', 'No')}
            </button>
          </div>

          {/* 7. Paid Date (optional) + Note (optional) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="fc-paid-date"
                className="block text-sm font-bold text-[#14201A] mb-1.5"
              >
                {bi('পরিশোধের তারিখ', 'Paid date')}{' '}
                <span className="font-normal text-[#5B6B62]">
                  {bi('(ঐচ্ছিক)', '(optional)')}
                </span>
              </label>
              <input
                id="fc-paid-date"
                type="date"
                max={todayYMD}
                value={paidDate}
                disabled={saving}
                onChange={(e) => setPaidDate(e.target.value)}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] tabular-nums focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div>
              <label
                htmlFor="fc-note-input"
                className="block text-sm font-bold text-[#14201A] mb-1.5"
              >
                {bi('নোট', 'Note')}{' '}
                <span className="font-normal text-[#5B6B62]">
                  {bi('(ঐচ্ছিক)', '(optional)')}
                </span>
              </label>
              <input
                id="fc-note-input"
                type="text"
                maxLength={FINANCE_CONSTRAINTS.NOTE_MAX}
                placeholder={bi('কোনো তথ্য থাকলে লিখুন', 'Add any details')}
                value={note}
                disabled={saving}
                onChange={(e) => setNote(e.target.value)}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>
          </div>

          {/* 8. Save & Cancel */}
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2 pb-safe">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="w-5 h-5 animate-spin" />}
              <span>
                {isDraftConfirm
                  ? bi('নিশ্চিত ও সংরক্ষণ করুন', 'Confirm & save')
                  : t('common.save')}
              </span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="sm:w-32 min-h-[48px] px-5 rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
            >
              {t('common.cancel')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
