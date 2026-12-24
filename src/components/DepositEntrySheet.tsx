import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Loader2, X } from 'lucide-react';
import {
  formatShortDayMonth,
  getMessMonthRange,
  getTodayDhakaYMD,
} from '../lib/dateUtils';
import { formatTaka, sanitizeTakaTyping } from '../lib/bazarEngine';
import {
  DEPOSIT_METHOD_CHIPS,
  FINANCE_CONSTRAINTS,
  getDepositMethodLabel,
  validateDepositForm,
  type DepositEntry,
} from '../lib/financeEngine';
import {
  createDeposit,
  fetchDepositsUpToDate,
  updateDeposit,
} from '../lib/financeService';
import {
  findDuplicateTrxDeposit,
  normalizeTrxId,
} from '../lib/depositProEngine';
import { appendAuditLog } from '../lib/auditService';
import { getLockedMonthToast } from '../lib/monthCloseEngine';
import { notifyManagerDepositAdded } from '../lib/notificationService';
import { buildMemberLookupById, type MessMember, type MessWithRole } from '../lib/messService';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';

interface DepositEntrySheetProps {
  open: boolean;
  mess: MessWithRole;
  members: MessMember[];
  managerUid: string;
  editingDeposit: DepositEntry | null;
  defaultMemberId?: string | null;
  viewedMonthEnd: string;
  onClose: () => void;
  onSaved: (savedDate: string) => void;
}

export const DepositEntrySheet: React.FC<DepositEntrySheetProps> = ({
  open,
  mess,
  members,
  managerUid,
  editingDeposit,
  defaultMemberId = null,
  viewedMonthEnd,
  onClose,
  onSaved,
}) => {
  const { user, profile } = useAuth();
  const { monthsByKey } = useMess();
  const { lang, bi, t } = usePreferences();
  const { showToast } = useToast();
  const todayYMD = getTodayDhakaYMD();

  const memberById = useMemo(() => buildMemberLookupById(members), [members]);

  const selectableMembers = useMemo(() => {
    const active = members.filter((m) => m.status === 'active');
    if (editingDeposit) {
      const original = memberById.get(editingDeposit.memberId);
      if (original && !active.some((m) => m.id === original.id)) {
        return [...active, original];
      }
    }
    return active;
  }, [members, memberById, editingDeposit]);

  const defaultDate = useMemo(() => {
    if (viewedMonthEnd < todayYMD) return viewedMonthEnd;
    return todayYMD;
  }, [viewedMonthEnd, todayYMD]);

  // Default memberId is EMPTY on Add so manager must explicitly choose
  const [memberId, setMemberId] = useState<string>('');
  const [amountRaw, setAmountRaw] = useState<string>('');
  const [date, setDate] = useState<string>(todayYMD);
  const [methodChip, setMethodChip] = useState<string>('নগদ');
  const [customMethod, setCustomMethod] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [trxId, setTrxId] = useState<string>('');
  const [dupWarning, setDupWarning] = useState<{
    existing: DepositEntry;
    reason: string;
  } | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const wasOpenRef = React.useRef<boolean>(false);
  const lastEditKeyRef = React.useRef<string>('');
  const appliedDefaultRef = React.useRef<boolean>(false);
  const errorBannerRef = React.useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (formError) {
      errorBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [formError]);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      lastEditKeyRef.current = '';
      appliedDefaultRef.current = false;
      return;
    }

    const resolvePreselectedId = (): string => {
      if (!defaultMemberId) return '';
      const preselected =
        memberById.get(defaultMemberId) ??
        members.find(
          (m) =>
            m.id === defaultMemberId ||
            m.uid === defaultMemberId ||
            m.previousMemberId === defaultMemberId
        ) ??
        null;
      return preselected && preselected.status === 'active' ? preselected.id : '';
    };

    const editKey = editingDeposit ? `edit:${editingDeposit.id}` : `add:${defaultMemberId ?? ''}`;
    if (wasOpenRef.current && lastEditKeyRef.current === editKey) {
      // If members finished loading after the sheet opened in Add mode,
      // apply the preselected member once without clobbering any typed fields.
      if (!editingDeposit && defaultMemberId && !appliedDefaultRef.current) {
        const resolved = resolvePreselectedId();
        if (resolved) {
          appliedDefaultRef.current = true;
          setMemberId((prev) => prev || resolved);
        }
      }
      return;
    }
    wasOpenRef.current = true;
    lastEditKeyRef.current = editKey;

    if (editingDeposit) {
      appliedDefaultRef.current = true;
      const resolvedMember = memberById.get(editingDeposit.memberId);
      setMemberId(resolvedMember?.id ?? editingDeposit.memberId);
      setAmountRaw(String(editingDeposit.amount));
      setDate(editingDeposit.date);
      const isStandard = (DEPOSIT_METHOD_CHIPS as readonly string[]).includes(
        editingDeposit.method
      );
      if (isStandard && editingDeposit.method !== 'অন্যান্য') {
        setMethodChip(editingDeposit.method);
        setCustomMethod('');
      } else {
        setMethodChip('অন্যান্য');
        setCustomMethod(
          editingDeposit.method === 'অন্যান্য' ? '' : editingDeposit.method
        );
      }
      setNote(editingDeposit.note ?? '');
      setTrxId(editingDeposit.trxId ?? '');
      setDupWarning(null);
      setFormError(null);
    } else {
      const resolved = resolvePreselectedId();
      appliedDefaultRef.current = Boolean(resolved) || !defaultMemberId;
      setMemberId(resolved);
      setAmountRaw('');
      setDate(defaultDate);
      setMethodChip('নগদ');
      setCustomMethod('');
      setNote('');
      setTrxId('');
      setDupWarning(null);
      setFormError(null);
    }
  }, [open, editingDeposit, defaultMemberId, defaultDate, memberById, members]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, saving, onClose]);

  if (!open) return null;

  const isEditMode = Boolean(editingDeposit);
  const resolvedMethod =
    methodChip === 'অন্যান্য'
      ? customMethod.trim() || 'অন্যান্য'
      : methodChip;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const validation = validateDepositForm({
      memberId,
      amountRaw,
      date,
      method: resolvedMethod,
      todayYMD,
      note,
      lang,
    });

    if (validation.error || validation.parsedAmount === null) {
      setFormError(
        validation.error ??
          bi('তথ্য সঠিকভাবে পূরণ করুন।', 'Please fill in all details correctly.')
      );
      return;
    }

    const targetMonthKey = getMessMonthRange(date, mess.monthStartDay).monthKey;
    const origMonthKey = editingDeposit
      ? getMessMonthRange(editingDeposit.date, mess.monthStartDay).monthKey
      : null;
    if (
      monthsByKey.get(targetMonthKey)?.status === 'closed' ||
      (origMonthKey && monthsByKey.get(origMonthKey)?.status === 'closed')
    ) {
      setFormError(getLockedMonthToast(lang));
      return;
    }

    // Prompt 24: duplicate TrxID in the same mess warns before save; the
    // manager may still confirm-save with a reason (audit-logged below).
    const cleanTrxId = normalizeTrxId(trxId);
    let duplicateReason: string | null = null;
    if (cleanTrxId) {
      if (dupWarning) {
        if (!dupWarning.reason.trim()) {
          setFormError(
            bi(
              'একই TrxID আবার সেভ করতে কারণ লিখুন।',
              'Write a reason to save the same TrxID again.'
            )
          );
          return;
        }
        duplicateReason = dupWarning.reason.trim();
      } else {
        setSaving(true);
        try {
          const allDeposits = await fetchDepositsUpToDate(
            mess.id,
            '9999-12-31'
          );
          const existing = findDuplicateTrxDeposit(
            allDeposits,
            cleanTrxId,
            editingDeposit?.id ?? null
          );
          if (existing) {
            setDupWarning({ existing, reason: '' });
            setFormError(null);
            setSaving(false);
            return;
          }
        } catch (err) {
          console.warn('Duplicate TrxID check skipped:', err);
        }
        setSaving(false);
      }
    }

    const actorName =
      profile?.name ||
      user?.displayName ||
      members.find((m) => m.uid === managerUid)?.name ||
      'ম্যানেজার';
    const isActualManager =
      mess.myRole === 'manager' && mess.myStatus === 'active';
    const auditRole: 'manager' | 'member' = isActualManager ? 'manager' : 'member';
    const helperPrefix = !isActualManager ? '[সহকারী] ' : '';
    const targetMemberName =
      memberById.get(memberId)?.name ?? 'সদস্য';

    setSaving(true);
    setFormError(null);
    try {
      if (editingDeposit) {
        await updateDeposit({
          messId: mess.id,
          depositId: editingDeposit.id,
          managerUid,
          memberId,
          amount: validation.parsedAmount,
          date,
          method: resolvedMethod,
          trxId: cleanTrxId,
          duplicateTrxReason: duplicateReason,
          note,
        });
        void appendAuditLog(mess.id, {
          actorUid: managerUid,
          actorName,
          actorRole: auditRole,
          type: 'deposit',
          monthKey: targetMonthKey,
          memberId,
          text: `${helperPrefix}${targetMemberName}-এর ${formatShortDayMonth(date)} তারিখের জমা বদলেছেন${cleanTrxId ? ` (TrxID: ${cleanTrxId})` : ''}${duplicateReason ? ` — একই TrxID আবার সেভের কারণ: ${duplicateReason}` : ''}`,
          before: `${formatTaka(editingDeposit.amount)} (${editingDeposit.method})`,
          after: `${formatTaka(validation.parsedAmount)} (${resolvedMethod})`,
        });
        showToast(bi('বদল সংরক্ষণ হয়েছে ✓', 'Changes saved ✓'));
        onSaved(date);
        onClose();
      } else {
        const created = await createDeposit({
          messId: mess.id,
          managerUid,
          memberId,
          amount: validation.parsedAmount,
          date,
          method: resolvedMethod,
          trxId: cleanTrxId,
          duplicateTrxReason: duplicateReason,
          note,
        });
        void appendAuditLog(mess.id, {
          actorUid: managerUid,
          actorName,
          actorRole: auditRole,
          type: 'deposit',
          monthKey: targetMonthKey,
          memberId,
          text: `${helperPrefix}${targetMemberName}-এর জমা যোগ করেছেন (${formatTaka(validation.parsedAmount)}, ${resolvedMethod}${cleanTrxId ? `, TrxID: ${cleanTrxId}` : ''})${duplicateReason ? ` — একই TrxID আবার সেভের কারণ: ${duplicateReason}` : ''}`,
          before: null,
          after: formatTaka(validation.parsedAmount),
        });
        const targetMemberObj = memberById.get(memberId);
        if (
          targetMemberObj &&
          !targetMemberObj.isOffline &&
          targetMemberObj.uid &&
          targetMemberObj.uid !== managerUid
        ) {
          void notifyManagerDepositAdded({
            messId: mess.id,
            recipientUid: targetMemberObj.uid,
            actorUid: managerUid,
            amount: validation.parsedAmount,
            method: resolvedMethod,
            entryId: created.id,
          });
        }
        showToast(bi('জমা যোগ হয়েছে ✓', 'Deposit added ✓'));
        onSaved(date);
        onClose();
      }
    } catch (err) {
      console.error('Failed to save deposit:', err);
      const rawMsg = err instanceof Error ? err.message : '';
      const isDenied = rawMsg.toLowerCase().includes('permission');
      setFormError(
        isDenied
          ? bi(
              'জমা সংরক্ষণের অনুমতি মেলেনি। পৃষ্ঠাটি রিফ্রেশ করে আবার চেষ্টা করুন।',
              'Permission denied while saving deposit. Please refresh and try again.'
            )
          : bi(
              'জমা সংরক্ষণ করা যায়নি। আপনার লেখা তথ্য রাখা আছে, আবার চেষ্টা করুন।',
              'Could not save deposit. Your input is preserved, please try again.'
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
      aria-labelledby="deposit-sheet-title"
      className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg h-[100dvh] sm:h-auto sm:max-h-[92dvh] bg-white sm:rounded-2xl flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3 shrink-0">
          <h2
            id="deposit-sheet-title"
            className="text-lg font-bold text-[#14201A]"
          >
            {isEditMode
              ? bi('জমা বদলান', 'Edit deposit')
              : bi('জমা যোগ করুন', 'Add deposit')}
          </h2>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] hover:text-[#14201A] flex items-center justify-center cursor-pointer"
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
              ref={errorBannerRef}
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3.5 text-sm text-[#DC2626] font-medium flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* 1. কে জমা দিয়েছেন (default none — manager must choose) */}
          <div>
            <label className="block text-sm font-bold text-[#14201A] mb-2">
              {bi('কে জমা দিয়েছেন', 'Deposited by')}
            </label>
            <div className="flex flex-wrap gap-2">
              {selectableMembers.map((m) => {
                const selected = memberId === m.id;
                const initial = m.name.trim().slice(0, 1).toUpperCase() || 'স';
                return (
                  <button
                    key={m.id}
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      setMemberId(m.id);
                      if (formError) setFormError(null);
                    }}
                    className={`min-h-[44px] pl-2 pr-3.5 py-1.5 rounded-xl border text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                        : 'bg-[#F7F8F5] border-[#E3E9E4] text-[#14201A] hover:bg-[#EAF4EE]'
                    }`}
                  >
                    {m.photoURL ? (
                      <img
                        src={m.photoURL}
                        alt={m.name}
                        referrerPolicy="no-referrer"
                        className="w-6 h-6 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <span
                        className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${
                          selected
                            ? 'bg-white/20 text-white'
                            : 'bg-[#EAF4EE] text-[#0B5D3B]'
                        }`}
                      >
                        {initial}
                      </span>
                    )}
                    <span className="truncate max-w-[140px]">{m.name}</span>
                    {m.isOffline && (
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                          selected
                            ? 'bg-white/20 text-white'
                            : 'bg-white text-[#5B6B62] border border-[#E3E9E4]'
                        }`}
                      >
                        {bi('অফলাইন', 'Offline')}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. কত টাকা */}
          <div>
            <label
              htmlFor="deposit-amount-input"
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
                id="deposit-amount-input"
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

          {/* 3. তারিখ */}
          <div>
            <label
              htmlFor="deposit-date-input"
              className="block text-sm font-bold text-[#14201A] mb-2"
            >
              {bi('তারিখ', 'Date')}
            </label>
            <input
              id="deposit-date-input"
              type="date"
              required
              max={todayYMD}
              value={date}
              disabled={saving}
              onChange={(e) => {
                setDate(e.target.value);
                if (formError) setFormError(null);
              }}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-base font-semibold text-[#14201A] tabular-nums focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
            />
          </div>

          {/* 4. মাধ্যম */}
          <div>
            <span className="block text-sm font-bold text-[#14201A] mb-2">
              {bi('কীভাবে দিয়েছেন', 'Payment method')}
            </span>
            <div className="flex flex-wrap gap-2">
              {DEPOSIT_METHOD_CHIPS.map((chip) => {
                const active = methodChip === chip;
                return (
                  <button
                    key={chip}
                    type="button"
                    disabled={saving}
                    onClick={() => setMethodChip(chip)}
                    className={`min-h-[40px] px-3.5 rounded-full text-sm font-bold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0B5D3B] text-white'
                        : 'bg-[#F7F8F5] border border-[#E3E9E4] text-[#14201A] hover:bg-[#EAF4EE]'
                    }`}
                  >
                    {getDepositMethodLabel(chip, lang)}
                  </button>
                );
              })}
            </div>
            {methodChip === 'অন্যান্য' && (
              <input
                type="text"
                maxLength={FINANCE_CONSTRAINTS.METHOD_MAX}
                placeholder={bi(
                  'মাধ্যম লিখুন (যেমন: রকেট / হাতে নগদ)',
                  'Enter method (e.g. Rocket / Hand cash)'
                )}
                value={customMethod}
                disabled={saving}
                onChange={(e) => setCustomMethod(e.target.value)}
                className="mt-2.5 w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
              />
            )}
          </div>

          {/* 5. TrxID (optional, mobile banking) */}
          <div>
            <label
              htmlFor="deposit-trxid-input"
              className="block text-sm font-bold text-[#14201A] mb-2"
            >
              TrxID{' '}
              <span className="font-normal text-[#5B6B62]">
                ({bi('ঐচ্ছিক', 'optional')})
              </span>
            </label>
            <input
              id="deposit-trxid-input"
              type="text"
              maxLength={FINANCE_CONSTRAINTS.TRX_ID_MAX}
              autoCapitalize="characters"
              placeholder={bi(
                'বিকাশ/নগদ/রকেটের TrxID থাকলে লিখুন',
                'bKash/Nagad/Rocket TrxID if any'
              )}
              value={trxId}
              disabled={saving}
              onChange={(e) => {
                setTrxId(e.target.value);
                setDupWarning(null);
                if (formError) setFormError(null);
              }}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-base font-semibold text-[#14201A] uppercase placeholder:normal-case placeholder:font-normal placeholder:text-[#5B6B62]/65 focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
            />
            {dupWarning && (
              <div
                className="mt-2.5 rounded-xl bg-[#FFFBEB] border-2 border-[#F97316]/60 px-3.5 py-3 space-y-2.5"
                role="alert"
              >
                <p className="text-sm font-bold text-[#92400E]">
                  {bi(
                    `সাবধান! এই TrxID (${normalizeTrxId(trxId)}) দিয়ে আগেই একটি জমা আছে — ${memberById.get(dupWarning.existing.memberId)?.name ?? 'সদস্য'}, ${formatTaka(dupWarning.existing.amount)}, ${dupWarning.existing.date}। ভুল করে দুইবার জমা হচ্ছে না তো?`,
                    `Warning! This TrxID (${normalizeTrxId(trxId)}) already has a deposit — ${memberById.get(dupWarning.existing.memberId)?.name ?? 'member'}, ${formatTaka(dupWarning.existing.amount)}, ${dupWarning.existing.date}. Is this a double entry?`
                  )}
                </p>
                <input
                  type="text"
                  maxLength={FINANCE_CONSTRAINTS.DUPLICATE_TRX_REASON_MAX}
                  placeholder={bi(
                    'তবু সেভ করতে হলে কারণ লিখুন (ইতিহাসে থাকবে)',
                    'To save anyway, write a reason (kept in history)'
                  )}
                  value={dupWarning.reason}
                  disabled={saving}
                  onChange={(e) =>
                    setDupWarning({ ...dupWarning, reason: e.target.value })
                  }
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#F97316]/50 text-sm text-[#14201A] focus:outline-none focus:border-[#F97316]"
                />
                <p className="text-xs font-semibold text-[#92400E]">
                  {bi(
                    'কারণ লিখে আবার সেভ বাটনে চাপ দিন।',
                    'Write the reason, then press save again.'
                  )}
                </p>
              </div>
            )}
          </div>

          {/* 6. নোট (optional) */}
          <div>
            <label
              htmlFor="deposit-note-input"
              className="block text-sm font-bold text-[#14201A] mb-2"
            >
              {bi('নোট', 'Note')}{' '}
              <span className="font-normal text-[#5B6B62]">
                ({bi('ঐচ্ছিক', 'optional')})
              </span>
            </label>
            <input
              id="deposit-note-input"
              type="text"
              maxLength={FINANCE_CONSTRAINTS.NOTE_MAX}
              placeholder={bi('কোনো তথ্য থাকলে লিখুন', 'Add any note if needed')}
              value={note}
              disabled={saving}
              onChange={(e) => setNote(e.target.value)}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-base text-[#14201A] placeholder:text-[#5B6B62]/65 focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
            />
          </div>

          {formError && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-xs sm:text-sm text-[#DC2626] font-medium flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2 pb-safe">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="w-5 h-5 animate-spin" />}
              <span>
                {isEditMode
                  ? bi('বদল সংরক্ষণ করুন', 'Save changes')
                  : bi('জমা সংরক্ষণ করুন', 'Save deposit')}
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
