import type { Timestamp } from 'firebase/firestore';
import type { AppLanguage } from './i18n';

export type AdvanceStatus = 'held' | 'partial_refund' | 'refunded';

export type AdvanceMethod =
  | 'cash'
  | 'bkash'
  | 'nagad'
  | 'rocket'
  | 'bank'
  | 'other';

export type AdvanceEntryType =
  | 'deposit'
  | 'refund'
  | 'reversal'
  | 'exit_refund';

export interface AdvanceSummary {
  id: string;
  messId: string;
  memberId: string;
  memberUid: string | null;
  memberName: string;
  totalHeld: number;
  originalAmount: number;
  refundedTotal: number;
  reversedTotal: number;
  status: AdvanceStatus;
  method: AdvanceMethod;
  trxId: string | null;
  date: string;
  note: string | null;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export interface AdvanceEntry {
  id: string;
  messId: string;
  memberId: string;
  memberUid: string | null;
  type: AdvanceEntryType;
  amount: number;
  signedDelta: number;
  date: string;
  method: AdvanceMethod;
  trxId: string | null;
  note: string | null;
  reason: string | null;
  reversesEntryId: string | null;
  settlementId: string | null;
  createdBy: string;
  createdByName: string;
  createdAt?: Timestamp | null;
  createdAtMs: number;
}

export const ADVANCE_METHOD_OPTIONS: Array<{
  value: AdvanceMethod;
  bn: string;
  en: string;
}> = [
  { value: 'cash', bn: 'নগদ', en: 'Cash' },
  { value: 'bkash', bn: 'বিকাশ', en: 'bKash' },
  { value: 'nagad', bn: 'নগদ (মোবাইল)', en: 'Nagad' },
  { value: 'rocket', bn: 'রকেট', en: 'Rocket' },
  { value: 'bank', bn: 'ব্যাংক', en: 'Bank' },
  { value: 'other', bn: 'অন্যান্য', en: 'Other' },
];

export function getAdvanceMethodLabel(
  method: AdvanceMethod,
  lang: AppLanguage = 'bn'
): string {
  const found = ADVANCE_METHOD_OPTIONS.find((m) => m.value === method);
  if (!found) return lang === 'en' ? 'Cash' : 'নগদ';
  return lang === 'en' ? found.en : found.bn;
}

export function getAdvanceStatusLabel(
  status: AdvanceStatus,
  lang: AppLanguage = 'bn'
): string {
  if (status === 'held') {
    return lang === 'en' ? 'Held' : 'জমা আছে';
  }
  if (status === 'partial_refund') {
    return lang === 'en' ? 'Partial refund' : 'আংশিক ফেরত';
  }
  return lang === 'en' ? 'Refunded' : 'ফেরত দেওয়া হয়েছে';
}

export function getAdvanceEntryTypeLabel(
  type: AdvanceEntryType,
  lang: AppLanguage = 'bn'
): string {
  switch (type) {
    case 'deposit':
      return lang === 'en' ? 'Advance received' : 'অগ্রিম জমা';
    case 'refund':
      return lang === 'en' ? 'Partial refund' : 'আংশিক ফেরত';
    case 'exit_refund':
      return lang === 'en' ? 'Exit refund' : 'প্রস্থান ফেরত';
    case 'reversal':
      return lang === 'en' ? 'Reversal' : 'সংশোধনী রিভার্সাল';
  }
}

export interface ComputedAdvanceTotals {
  totalHeld: number;
  originalAmount: number;
  refundedTotal: number;
  reversedTotal: number;
  status: AdvanceStatus;
  reversedEntryIds: Set<string>;
}

/**
 * Pure append-only ledger aggregator for Advance / Security Deposit.
 * Accounting invariant: Advance NEVER enters Mess Fund, deposits, meal rate,
 * or monthly পাবে/দিবে totals.
 */
export function computeAdvanceTotalsFromEntries(
  entries: AdvanceEntry[]
): ComputedAdvanceTotals {
  const reversedEntryIds = new Set<string>();
  let signedSum = 0;
  let grossDeposits = 0;
  let grossRefunds = 0;
  let depositReversals = 0;
  let refundReversals = 0;
  let reversedTotal = 0;

  for (const e of entries) {
    signedSum += e.signedDelta;
    if (e.type === 'deposit') {
      grossDeposits += e.amount;
    } else if (e.type === 'refund' || e.type === 'exit_refund') {
      grossRefunds += e.amount;
    } else if (e.type === 'reversal') {
      if (e.reversesEntryId) {
        reversedEntryIds.add(e.reversesEntryId);
      }
      reversedTotal += e.amount;
      if (e.signedDelta < 0) {
        depositReversals += Math.abs(e.signedDelta);
      } else {
        refundReversals += e.signedDelta;
      }
    }
  }

  const totalHeld = Math.max(0, Math.round(signedSum));
  const originalAmount = Math.max(0, Math.round(grossDeposits - depositReversals));
  const refundedTotal = Math.max(0, Math.round(grossRefunds - refundReversals));

  let status: AdvanceStatus = 'held';
  if (totalHeld <= 0) {
    status = 'refunded';
  } else if (refundedTotal > 0) {
    status = 'partial_refund';
  }

  return {
    totalHeld,
    originalAmount,
    refundedTotal,
    reversedTotal: Math.round(reversedTotal),
    status,
    reversedEntryIds,
  };
}

/**
 * Computes signed delta for reversing an existing entry.
 * Reversing a deposit reduces held balance (-amount); reversing a refund restores (+amount).
 */
export function getReversalSignedDelta(target: Pick<AdvanceEntry, 'signedDelta'>): number {
  return -target.signedDelta;
}

export function canReverseAdvanceEntry(
  entry: AdvanceEntry,
  currentTotalHeld: number,
  reversedEntryIds: ReadonlySet<string>
): { ok: boolean; reasonBn?: string; reasonEn?: string } {
  if (entry.type === 'reversal') {
    return {
      ok: false,
      reasonBn: 'রিভার্সাল এন্ট্রি আবার রিভার্স করা যাবে না।',
      reasonEn: 'A reversal entry cannot be reversed again.',
    };
  }
  if (entry.type === 'exit_refund') {
    return {
      ok: false,
      reasonBn: 'প্রস্থান ফেরত বাতিল করতে প্রস্থান হিসাব ৭ দিনের মধ্যে আনডু করুন।',
      reasonEn: 'To reverse an exit refund, undo the exit settlement within 7 days.',
    };
  }
  if (reversedEntryIds.has(entry.id)) {
    return {
      ok: false,
      reasonBn: 'এই এন্ট্রিটি ইতিমধ্যেই রিভার্স করা হয়েছে।',
      reasonEn: 'This entry has already been reversed.',
    };
  }
  const delta = getReversalSignedDelta(entry);
  if (currentTotalHeld + delta < 0) {
    return {
      ok: false,
      reasonBn: 'ফেরত দেওয়ার পর অবশিষ্ট জামানতের চেয়ে বেশি পরিমাণ রিভার্স করা যাবে না।',
      reasonEn: 'Cannot reverse more than the remaining held advance.',
    };
  }
  return { ok: true };
}
