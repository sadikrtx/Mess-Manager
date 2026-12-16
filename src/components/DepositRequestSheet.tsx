import React, { useEffect, useState } from 'react';
import { AlertCircle, Loader2, X } from 'lucide-react';
import { addDaysYMD, getTodayDhakaYMD } from '../lib/dateUtils';
import { sanitizeTakaTyping } from '../lib/bazarEngine';
import {
  DEPOSIT_METHOD_CHIPS,
  FINANCE_CONSTRAINTS,
  getDepositMethodLabel,
  validateDepositRequestForm,
} from '../lib/financeEngine';
import { createDepositRequest } from '../lib/financeService';
import { normalizeTrxId } from '../lib/depositProEngine';
import { notifyDepositRequestSubmitted } from '../lib/notificationService';
import { generateClientEntryId } from '../lib/offlineSyncEngine';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';

interface DepositRequestSheetProps {
  open: boolean;
  messId: string;
  memberUid: string;
  onClose: () => void;
  onSubmitted: () => void;
}

export const DepositRequestSheet: React.FC<DepositRequestSheetProps> = ({
  open,
  messId,
  memberUid,
  onClose,
  onSubmitted,
}) => {
  const { selectedMess, members } = useMess();
  const { isOnline, enqueueOfflineWrite } = useOfflineSync();
  const { lang, bi, t } = usePreferences();
  const { showToast } = useToast();
  const todayYMD = getTodayDhakaYMD();
  const yesterdayYMD = addDaysYMD(todayYMD, -1);

  const [amountRaw, setAmountRaw] = useState('');
  const [date, setDate] = useState(todayYMD);
  const [methodChip, setMethodChip] = useState<string>('নগদ');
  const [customMethod, setCustomMethod] = useState('');
  const [note, setNote] = useState('');
  const [trxId, setTrxId] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setAmountRaw('');
    setDate(todayYMD);
    setMethodChip('নগদ');
    setCustomMethod('');
    setNote('');
    setTrxId('');
    setFormError(null);
  }, [open, todayYMD]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, saving, onClose]);

  if (!open) return null;

  const resolvedMethod =
    methodChip === 'অন্যান্য'
      ? customMethod.trim() || 'অন্যান্য'
      : methodChip;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const validation = validateDepositRequestForm({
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

    const clientId = generateClientEntryId('depreq');
    const actorName = members.find((m) => m.uid === memberUid)?.name ?? 'সদস্য';

    if (!isOnline) {
      enqueueOfflineWrite({
        id: clientId,
        kind: 'deposit_request_create',
        messId,
        monthStartDay: selectedMess?.monthStartDay ?? 1,
        date,
        memberId: memberUid,
        memberName: actorName,
        amount: validation.parsedAmount,
        method: resolvedMethod,
        trxId: normalizeTrxId(trxId),
        note: note.trim() ? note.trim() : null,
        actorUid: memberUid,
        createdAtMs: Date.now(),
      });
      showToast(
        bi(
          'অফলাইনে সেভ হয়েছে — নেট এলে ম্যানেজারকে পাঠানো হবে',
          'Saved offline — will send to manager when online'
        )
      );
      onSubmitted();
      onClose();
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const created = await createDepositRequest({
        clientId,
        messId,
        memberUid,
        amount: validation.parsedAmount,
        date,
        method: resolvedMethod,
        trxId: normalizeTrxId(trxId),
        note,
      });
      void notifyDepositRequestSubmitted({
        messId,
        members,
        actorUid: memberUid,
        actorName,
        amount: validation.parsedAmount,
        method: resolvedMethod,
        requestId: created.id,
      });
      showToast(
        bi(
          'ম্যানেজারকে জানানো হয়েছে। নিশ্চিত হলে হিসাবে যোগ হবে।',
          'Sent to manager. Will be added to Hisab once confirmed.'
        )
      );
      onSubmitted();
      onClose();
    } catch (err) {
      console.error('Failed to submit deposit request:', err);
      setFormError(
        bi(
          'অনুরোধ পাঠানো যায়নি। আপনার লেখা তথ্য রাখা আছে, আবার চেষ্টা করুন।',
          'Could not send request. Your input is preserved, please try again.'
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
      aria-labelledby="deposit-request-title"
      className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg h-[100dvh] sm:h-auto sm:max-h-[92dvh] bg-white sm:rounded-2xl flex flex-col overflow-hidden shadow-xl">
        <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3 shrink-0">
          <h2
            id="deposit-request-title"
            className="text-lg font-bold text-[#14201A]"
          >
            {bi('জমা জানান', 'Report deposit')}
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

          {/* Amount */}
          <div>
            <label
              htmlFor="req-amount-input"
              className="block text-sm font-bold text-[#14201A] mb-2"
            >
              {bi('কত টাকা দিয়েছেন', 'Amount paid')}
            </label>
            <div className="relative flex items-center">
              <span
                aria-hidden="true"
                className="absolute left-4 text-2xl font-extrabold text-[#0B5D3B] select-none"
              >
                ৳
              </span>
              <input
                id="req-amount-input"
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

          {/* Date (Today / Yesterday only) */}
          <div>
            <label
              htmlFor="req-date-input"
              className="block text-sm font-bold text-[#14201A] mb-2"
            >
              {bi('তারিখ', 'Date')}
            </label>
            <input
              id="req-date-input"
              type="date"
              required
              min={yesterdayYMD}
              max={todayYMD}
              value={date}
              disabled={saving}
              onChange={(e) => {
                setDate(e.target.value);
                if (formError) setFormError(null);
              }}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-base font-semibold text-[#14201A] tabular-nums focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
            />
            <p className="mt-1.5 text-xs font-medium text-[#5B6B62]">
              {bi(
                'শুধু আজ বা গতকালের তারিখ দেওয়া যাবে।',
                'Only today or yesterday is allowed.'
              )}
            </p>
          </div>

          {/* Method */}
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
                placeholder={bi('মাধ্যম লিখুন', 'Enter payment method')}
                value={customMethod}
                disabled={saving}
                onChange={(e) => setCustomMethod(e.target.value)}
                className="mt-2.5 w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
              />
            )}
          </div>

          {/* TrxID (optional) */}
          <div>
            <label
              htmlFor="req-trxid-input"
              className="block text-sm font-bold text-[#14201A] mb-2"
            >
              TrxID{' '}
              <span className="font-normal text-[#5B6B62]">
                ({bi('ঐচ্ছিক', 'optional')})
              </span>
            </label>
            <input
              id="req-trxid-input"
              type="text"
              maxLength={FINANCE_CONSTRAINTS.TRX_ID_MAX}
              autoCapitalize="characters"
              placeholder={bi(
                'বিকাশ/নগদ/রকেটের TrxID থাকলে লিখুন',
                'bKash/Nagad/Rocket TrxID if any'
              )}
              value={trxId}
              disabled={saving}
              onChange={(e) => setTrxId(e.target.value)}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-base font-semibold text-[#14201A] uppercase placeholder:normal-case placeholder:font-normal placeholder:text-[#5B6B62]/65 focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
            />
          </div>

          {/* Note */}
          <div>
            <label
              htmlFor="req-note-input"
              className="block text-sm font-bold text-[#14201A] mb-2"
            >
              {bi('নোট', 'Note')}{' '}
              <span className="font-normal text-[#5B6B62]">
                ({bi('ঐচ্ছিক', 'optional')})
              </span>
            </label>
            <input
              id="req-note-input"
              type="text"
              maxLength={FINANCE_CONSTRAINTS.NOTE_MAX}
              placeholder={bi(
                'যেমন: বিকাশের শেষ ৪ সংখ্যা বা হাতে দিয়েছি',
                'e.g. Last 4 digits of bKash or paid by hand'
              )}
              value={note}
              disabled={saving}
              onChange={(e) => setNote(e.target.value)}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-base text-[#14201A] placeholder:text-[#5B6B62]/65 focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
            />
          </div>

          <div className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/30 px-3.5 py-3 text-xs sm:text-sm font-medium text-[#92400E]">
            {bi(
              'ম্যানেজার নিশ্চিত না করা পর্যন্ত এটি ফান্ড বা হিসাবে যোগ হবে না।',
              'This will not count toward fund balance or Hisab until confirmed by the manager.'
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-2 pb-safe">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="w-5 h-5 animate-spin" />}
              <span>{bi('ম্যানেজারকে জানান', 'Notify manager')}</span>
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
