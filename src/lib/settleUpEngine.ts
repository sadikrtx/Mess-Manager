import type { Timestamp } from 'firebase/firestore';
import { formatTaka, roundTaka } from './bazarEngine';
import { addDaysYMD, diffDaysYMD } from './dateUtils';
import {
  roundHalfUpTaka,
  type HisabComputationResult,
  type MemberHisabRow,
} from './hisabEngine';
import { matchesMemberIdentity } from './memberDashboardEngine';
import type { MessMember } from './messService';

export type SettlementMethod = 'cash' | 'bkash' | 'nagad' | 'bank' | 'other';
export type SettlementStatus = 'pending' | 'confirmed' | 'rejected';

export interface SettlementRecord {
  id: string;
  messId: string;
  monthKey: string;
  fromMemberId: string;
  fromMemberUid: string | null;
  fromMemberName: string;
  toMemberId: string; // memberId | 'fund'
  toMemberUid: string | null;
  toMemberName: string;
  toIsOffline: boolean;
  amount: number;
  method: SettlementMethod;
  date: string; // YYYY-MM-DD
  note: string;
  status: SettlementStatus;
  createdBy: string;
  createdByName: string;
  confirmedBy: string | null;
  confirmedByName: string | null;
  confirmedAt?: Timestamp | null;
  rejectedReason: string | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
  createdAtMs: number;
}

export interface DueReminderSettings {
  autoEnabled: boolean;
  daysAfterMonthEnd: number; // 1..15
  capDays: number; // 1..30 (default 7 weekly cap)
  paymentNumber: string; // optional manager-entered number ONLY
  templateBn: string;
}

export type DueReminderChannel = 'in_app' | 'whatsapp' | 'auto';

export interface DueReminderLog {
  id: string;
  messId: string;
  monthKey: string;
  memberId: string;
  memberUid: string | null;
  memberName: string;
  dueAmount: number;
  channel: DueReminderChannel;
  messageText: string;
  sentBy: string;
  sentByName: string;
  sentAt?: Timestamp | null;
  sentAtMs: number;
}

export const SETTLEMENT_CONSTRAINTS = {
  MIN_AMOUNT: 1,
  MAX_AMOUNT: 500_000,
  NOTE_MAX: 200,
  REASON_MAX: 200,
  PAYMENT_NUMBER_MAX: 30,
  TEMPLATE_MAX: 500,
} as const;

export const DEFAULT_DUE_REMINDER_TEMPLATE_BN =
  'প্রিয় {name}, {mess}-এর {month} মাসের হিসাবে আপনার {amount} বাকি আছে। সুবিধামতো পরিশোধ করলে হিসাব মেটাতে সহজ হবে। ধন্যবাদ।{payment}';

export const DEFAULT_DUE_REMINDER_SETTINGS: DueReminderSettings = {
  autoEnabled: false,
  daysAfterMonthEnd: 3,
  capDays: 7,
  paymentNumber: '',
  templateBn: DEFAULT_DUE_REMINDER_TEMPLATE_BN,
};

export function normalizeDueReminderSettings(raw: unknown): DueReminderSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_DUE_REMINDER_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const daysRaw = Number(obj.daysAfterMonthEnd);
  const daysAfterMonthEnd =
    Number.isFinite(daysRaw) && daysRaw >= 1 && daysRaw <= 15
      ? Math.round(daysRaw)
      : 3;
  const capRaw = Number(obj.capDays);
  const capDays =
    Number.isFinite(capRaw) && capRaw >= 1 && capRaw <= 30
      ? Math.round(capRaw)
      : 7;
  const paymentNumber =
    typeof obj.paymentNumber === 'string'
      ? obj.paymentNumber.trim().slice(0, SETTLEMENT_CONSTRAINTS.PAYMENT_NUMBER_MAX)
      : '';
  const templateRaw =
    typeof obj.templateBn === 'string' && obj.templateBn.trim()
      ? obj.templateBn.trim().slice(0, SETTLEMENT_CONSTRAINTS.TEMPLATE_MAX)
      : DEFAULT_DUE_REMINDER_TEMPLATE_BN;

  return {
    autoEnabled: obj.autoEnabled === true,
    daysAfterMonthEnd,
    capDays,
    paymentNumber,
    templateBn: templateRaw,
  };
}

export function getSettlementMethodLabel(
  method: SettlementMethod,
  lang: 'bn' | 'en' = 'bn'
): string {
  switch (method) {
    case 'cash':
      return lang === 'en' ? 'Cash' : 'নগদ';
    case 'bkash':
      return 'bKash';
    case 'nagad':
      return 'Nagad';
    case 'bank':
      return lang === 'en' ? 'Bank' : 'ব্যাংক';
    case 'other':
    default:
      return lang === 'en' ? 'Other' : 'অন্যান্য';
  }
}

export interface MemberPostSettlementRow {
  memberId: string;
  member: MessMember;
  originalBalance: number;
  originalBalanceRaw: number;
  confirmedPaidOut: number;
  confirmedReceivedIn: number;
  pendingPaidOut: number;
  pendingReceivedIn: number;
  remainingBalance: number;
  remainingBalanceRaw: number;
  remainingStatus: 'pabe' | 'dibe' | 'settled';
}

export interface HisabWithSettlements {
  monthKey: string;
  rows: MemberPostSettlementRow[];
  byMemberId: Map<string, MemberPostSettlementRow>;
  originalFundBalance: number;
  confirmedPaidToFund: number;
  pendingPaidToFund: number;
  effectiveFundBalance: number;
  totalConfirmedSettled: number;
  totalPendingSettlements: number;
  remainingTotalPabe: number;
  remainingTotalDibe: number;
  unsettledMembersCount: number;
  unsettledDebtorsCount: number;
}

/**
 * Computes post-settlement remaining balances strictly WITHOUT mutating base Hisab formulas.
 * Confirmed settlements reduce payer's due (+amount) and receiver's receivable (-amount) or fund shortfall.
 */
export function applySettlementsToHisab(params: {
  hisab: HisabComputationResult;
  settlements: readonly SettlementRecord[];
  members: readonly MessMember[];
}): HisabWithSettlements {
  const { hisab, settlements, members } = params;
  const monthKey = hisab.monthRange.monthKey;

  const memberById = new Map<string, MessMember>();
  for (const m of members) {
    memberById.set(m.id, m);
    if (m.uid) memberById.set(m.uid, m);
    if (m.previousMemberId) memberById.set(m.previousMemberId, m);
  }

  const resolveRowMemberId = (rawId: string): string => {
    if (hisab.byMemberId.has(rawId)) return rawId;
    const m = memberById.get(rawId);
    if (m) {
      if (hisab.byMemberId.has(m.id)) return m.id;
      if (m.previousMemberId && hisab.byMemberId.has(m.previousMemberId)) {
        return m.previousMemberId;
      }
    }
    return rawId;
  };

  const confirmedOut = new Map<string, number>();
  const confirmedIn = new Map<string, number>();
  const pendingOut = new Map<string, number>();
  const pendingIn = new Map<string, number>();

  let confirmedPaidToFund = 0;
  let pendingPaidToFund = 0;
  let totalConfirmedSettled = 0;
  let totalPendingSettlements = 0;

  for (const s of settlements) {
    if (s.monthKey !== monthKey) continue;
    if (s.status === 'rejected') continue;
    const amt = roundHalfUpTaka(s.amount);
    if (amt <= 0) continue;

    const fromId = resolveRowMemberId(s.fromMemberId);
    const toId = s.toMemberId === 'fund' ? 'fund' : resolveRowMemberId(s.toMemberId);

    if (s.status === 'confirmed') {
      totalConfirmedSettled = roundTaka(totalConfirmedSettled + amt);
      confirmedOut.set(fromId, roundTaka((confirmedOut.get(fromId) ?? 0) + amt));
      if (toId === 'fund') {
        confirmedPaidToFund = roundTaka(confirmedPaidToFund + amt);
      } else {
        confirmedIn.set(toId, roundTaka((confirmedIn.get(toId) ?? 0) + amt));
      }
    } else if (s.status === 'pending') {
      totalPendingSettlements = roundTaka(totalPendingSettlements + amt);
      pendingOut.set(fromId, roundTaka((pendingOut.get(fromId) ?? 0) + amt));
      if (toId === 'fund') {
        pendingPaidToFund = roundTaka(pendingPaidToFund + amt);
      } else {
        pendingIn.set(toId, roundTaka((pendingIn.get(toId) ?? 0) + amt));
      }
    }
  }

  let remainingTotalPabe = 0;
  let remainingTotalDibe = 0;
  let unsettledMembersCount = 0;
  let unsettledDebtorsCount = 0;

  const rows: MemberPostSettlementRow[] = hisab.members.map((row: MemberHisabRow) => {
    const cOut = confirmedOut.get(row.memberId) ?? 0;
    const cIn = confirmedIn.get(row.memberId) ?? 0;
    const pOut = pendingOut.get(row.memberId) ?? 0;
    const pIn = pendingIn.get(row.memberId) ?? 0;

    const remainingBalanceRaw = row.balanceRaw + cOut - cIn;
    const remainingBalance = roundHalfUpTaka(row.balance + cOut - cIn);
    const remainingStatus: 'pabe' | 'dibe' | 'settled' =
      remainingBalance > 0 ? 'pabe' : remainingBalance < 0 ? 'dibe' : 'settled';

    if (remainingBalance > 0) {
      remainingTotalPabe = roundTaka(remainingTotalPabe + remainingBalance);
      unsettledMembersCount += 1;
    } else if (remainingBalance < 0) {
      remainingTotalDibe = roundTaka(
        remainingTotalDibe + Math.abs(remainingBalance)
      );
      unsettledMembersCount += 1;
      unsettledDebtorsCount += 1;
    }

    return {
      memberId: row.memberId,
      member: row.member,
      originalBalance: row.balance,
      originalBalanceRaw: row.balanceRaw,
      confirmedPaidOut: cOut,
      confirmedReceivedIn: cIn,
      pendingPaidOut: pOut,
      pendingReceivedIn: pIn,
      remainingBalance,
      remainingBalanceRaw,
      remainingStatus,
    };
  });

  const byMemberId = new Map<string, MemberPostSettlementRow>();
  for (const r of rows) {
    byMemberId.set(r.memberId, r);
  }

  const effectiveFundBalance = roundHalfUpTaka(
    hisab.fundBalance + confirmedPaidToFund
  );

  return {
    monthKey,
    rows,
    byMemberId,
    originalFundBalance: hisab.fundBalance,
    confirmedPaidToFund,
    pendingPaidToFund,
    effectiveFundBalance,
    totalConfirmedSettled,
    totalPendingSettlements,
    remainingTotalPabe,
    remainingTotalDibe,
    unsettledMembersCount,
    unsettledDebtorsCount,
  };
}

export interface SettleUpTransfer {
  id: string;
  fromMemberId: string;
  fromMemberUid: string | null;
  fromMemberName: string;
  toTargetId: string; // memberId | 'fund'
  toMemberUid: string | null;
  toTargetNameBn: string;
  toTargetNameEn: string;
  toIsFund: boolean;
  toIsOffline: boolean;
  amount: number;
}

export interface SettleUpPlan {
  transfers: SettleUpTransfer[];
  fundShortfall: number;
  totalFromDebtors: number;
  totalToFund: number;
  totalToMembers: number;
  totalPlanned: number;
  /** Difference between total debtors pay and reconciled fund + পাবে allocation (guaranteed ৳0) */
  reconciliationDifference: number;
  /** Signed taka rounding adjustment allocated so fund + পাবে reconciles exactly to দিবে */
  poishaAdjustment: number;
}

interface PlanActor {
  memberId: string;
  memberUid: string | null;
  name: string;
  isOffline: boolean;
  amount: number;
  fracBias: number;
}

interface PlanTarget {
  targetId: string;
  memberUid: string | null;
  nameBn: string;
  nameEn: string;
  isFund: boolean;
  isOffline: boolean;
  amount: number;
  fracBias: number;
}

/**
 * Computes minimal debt-simplification transfers from post-settlement balances.
 * Rule 1: If Mess Fund is negative (fundBalance < 0), dues FIRST fill fund shortfall before paying পাবে members.
 * Rule 2: Allocates rounding poisha cleanly so total planned == fund + পাবে with ৳0 difference.
 */
export function computeSettleUpPlan(params: {
  rows: ReadonlyArray<
    Pick<
      MemberPostSettlementRow,
      'memberId' | 'member' | 'remainingBalance' | 'remainingBalanceRaw'
    >
  >;
  effectiveFundBalance: number;
}): SettleUpPlan {
  const fundShortfall = Math.max(
    0,
    roundHalfUpTaka(-params.effectiveFundBalance)
  );

  const debtors: PlanActor[] = [];
  const creditors: PlanTarget[] = [];

  for (const r of params.rows) {
    if (r.remainingBalance < 0) {
      const amt = Math.abs(r.remainingBalance);
      debtors.push({
        memberId: r.memberId,
        memberUid: r.member.uid ?? null,
        name: r.member.name,
        isOffline: r.member.isOffline,
        amount: amt,
        fracBias: Math.abs(r.remainingBalanceRaw) - amt,
      });
    } else if (r.remainingBalance > 0) {
      const amt = r.remainingBalance;
      creditors.push({
        targetId: r.memberId,
        memberUid: r.member.uid ?? null,
        nameBn: r.member.name,
        nameEn: r.member.name,
        isFund: false,
        isOffline: r.member.isOffline,
        amount: amt,
        fracBias: r.remainingBalanceRaw - amt,
      });
    }
  }

  debtors.sort((a, b) => b.amount - a.amount);
  creditors.sort((a, b) => b.amount - a.amount);

  const totalFromDebtors = debtors.reduce((acc, d) => acc + d.amount, 0);

  if (totalFromDebtors <= 0) {
    return {
      transfers: [],
      fundShortfall,
      totalFromDebtors: 0,
      totalToFund: 0,
      totalToMembers: 0,
      totalPlanned: 0,
      reconciliationDifference: 0,
      poishaAdjustment: 0,
    };
  }

  const targets: PlanTarget[] = [];
  if (fundShortfall > 0) {
    targets.push({
      targetId: 'fund',
      memberUid: null,
      nameBn: 'মেস ফান্ড',
      nameEn: 'Mess Fund',
      isFund: true,
      isOffline: false,
      amount: fundShortfall,
      fracBias: 0,
    });
  }
  for (const c of creditors) {
    targets.push(c);
  }

  const rawTargetsTotal = targets.reduce((acc, t) => acc + t.amount, 0);
  const delta = totalFromDebtors - rawTargetsTotal;
  let poishaAdjustment = 0;

  // Reconcile any discrepancy between total debtors owe and fundShortfall + পাবে
  if (delta < 0) {
    let toTrim = Math.abs(delta);
    // Trim 1 taka per step from creditors first (largest fractional/amount first), then fund if needed
    const credTargets = targets.filter((t) => !t.isFund);
    credTargets.sort((a, b) => a.fracBias - b.fracBias || b.amount - a.amount);
    for (const c of credTargets) {
      if (toTrim <= 0) break;
      if (c.amount > 0) {
        const take = Math.min(c.amount, toTrim);
        c.amount -= take;
        toTrim -= take;
        poishaAdjustment -= take;
      }
    }
    if (toTrim > 0) {
      const fundT = targets.find((t) => t.isFund);
      if (fundT && fundT.amount > 0) {
        const take = Math.min(fundT.amount, toTrim);
        fundT.amount -= take;
        toTrim -= take;
        poishaAdjustment -= take;
      }
    }
  } else if (delta > 0) {
    const poishaThreshold = Math.max(2, debtors.length + creditors.length);
    if (delta <= poishaThreshold && creditors.length > 0 && fundShortfall === 0) {
      let toAdd = delta;
      const credTargets = targets.filter((t) => !t.isFund);
      credTargets.sort((a, b) => b.fracBias - a.fracBias || b.amount - a.amount);
      for (const c of credTargets) {
        if (toAdd <= 0) break;
        c.amount += 1;
        toAdd -= 1;
        poishaAdjustment += 1;
      }
      if (toAdd > 0) {
        targets.push({
          targetId: 'fund',
          memberUid: null,
          nameBn: 'মেস ফান্ড',
          nameEn: 'Mess Fund',
          isFund: true,
          isOffline: false,
          amount: toAdd,
          fracBias: 0,
        });
      }
    } else {
      // Any positive excess beyond creditors/shortfall goes into Mess Fund
      const existingFund = targets.find((t) => t.isFund);
      if (existingFund) {
        existingFund.amount += delta;
      } else {
        targets.unshift({
          targetId: 'fund',
          memberUid: null,
          nameBn: 'মেস ফান্ড',
          nameEn: 'Mess Fund',
          isFund: true,
          isOffline: false,
          amount: delta,
          fracBias: 0,
        });
      }
      if (delta <= poishaThreshold) {
        poishaAdjustment += delta;
      }
    }
  }

  // Filter positive targets keeping 'fund' FIRST strictly
  const activeTargets = targets.filter((t) => t.amount > 0);
  const workingDebtors = debtors.map((d) => ({ ...d }));
  const transfers: SettleUpTransfer[] = [];

  for (const target of activeTargets) {
    let need = target.amount;

    // Pass 1: Look for an exact single debtor match for cleaner simplification (non-fund targets first or any)
    while (need > 0) {
      const exactIdx = workingDebtors.findIndex(
        (d) => d.amount > 0 && d.amount === need
      );
      let chosenIdx = exactIdx;
      if (chosenIdx === -1) {
        chosenIdx = workingDebtors.findIndex((d) => d.amount > 0);
      }
      if (chosenIdx === -1) break;

      const debtor = workingDebtors[chosenIdx];
      const pay = Math.min(debtor.amount, need);
      if (pay <= 0) break;

      transfers.push({
        id: `${debtor.memberId}__${target.targetId}__${transfers.length}`,
        fromMemberId: debtor.memberId,
        fromMemberUid: debtor.memberUid,
        fromMemberName: debtor.name,
        toTargetId: target.targetId,
        toMemberUid: target.memberUid,
        toTargetNameBn: target.nameBn,
        toTargetNameEn: target.nameEn,
        toIsFund: target.isFund,
        toIsOffline: target.isOffline,
        amount: pay,
      });

      debtor.amount -= pay;
      need -= pay;
    }
  }

  const totalToFund = transfers
    .filter((t) => t.toIsFund)
    .reduce((acc, t) => acc + t.amount, 0);
  const totalToMembers = transfers
    .filter((t) => !t.toIsFund)
    .reduce((acc, t) => acc + t.amount, 0);
  const totalPlanned = totalToFund + totalToMembers;
  const targetSum = activeTargets.reduce((acc, t) => acc + t.amount, 0);

  const cleanPoishaAdjustment = Math.round(poishaAdjustment * 100) / 100;

  return {
    transfers,
    fundShortfall,
    totalFromDebtors,
    totalToFund,
    totalToMembers,
    totalPlanned,
    reconciliationDifference: Math.abs(totalPlanned - targetSum) + Math.abs(totalFromDebtors - totalPlanned),
    poishaAdjustment: Math.abs(cleanPoishaAdjustment) < 0.01 ? 0 : cleanPoishaAdjustment,
  };
}

/**
 * Checks whether a submitted settlement exceeds payer's due or receiver's remaining need.
 * Partial payments are always allowed; overpayments trigger an honest warning.
 */
export function checkSettlementOverpayment(params: {
  amount: number;
  fromMemberId: string;
  toTargetId: string;
  postSettlement: HisabWithSettlements;
  lang?: 'bn' | 'en';
}): string | null {
  const { amount, fromMemberId, toTargetId, postSettlement, lang = 'bn' } = params;
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const fromRow = postSettlement.byMemberId.get(fromMemberId);
  const payerOwed = fromRow && fromRow.remainingBalance < 0 ? Math.abs(fromRow.remainingBalance) : 0;

  if (payerOwed > 0 && amount > payerOwed) {
    return lang === 'en'
      ? `Warning: Amount (${formatTaka(amount)}) is more than ${fromRow?.member.name ?? 'member'}'s remaining due (${formatTaka(payerOwed)}).`
      : `সতর্কতা: ${fromRow?.member.name ?? 'সদস্য'}-এর বাকি আছে ${formatTaka(payerOwed)}, কিন্তু আপনি ${formatTaka(amount)} দিচ্ছেন।`;
  }

  if (toTargetId === 'fund') {
    const shortfall = Math.max(0, roundHalfUpTaka(-postSettlement.effectiveFundBalance));
    if (shortfall > 0 && amount > shortfall) {
      return lang === 'en'
        ? `Warning: Fund shortfall is ${formatTaka(shortfall)}, so ${formatTaka(amount)} exceeds the shortfall.`
        : `সতর্কতা: ফান্ডের ঘাটতি ${formatTaka(shortfall)}, তবে পরিশোধ হচ্ছে ${formatTaka(amount)}।`;
    }
    if (shortfall === 0 && payerOwed === 0) {
      return lang === 'en'
        ? 'Note: Mess fund currently has no shortfall.'
        : 'নোট: মেস ফান্ডে বর্তমানে ঘাটতি নেই।';
    }
  } else {
    const toRow = postSettlement.byMemberId.get(toTargetId);
    const receiverGets = toRow && toRow.remainingBalance > 0 ? toRow.remainingBalance : 0;
    if (receiverGets > 0 && amount > receiverGets) {
      return lang === 'en'
        ? `Warning: ${toRow?.member.name ?? 'Receiver'} is owed ${formatTaka(receiverGets)}, but payment is ${formatTaka(amount)}.`
        : `সতর্কতা: ${toRow?.member.name ?? 'প্রাপক'} পাবেন ${formatTaka(receiverGets)}, কিন্তু পরিশোধ হচ্ছে ${formatTaka(amount)}।`;
    }
  }

  return null;
}

export function renderDueReminderMessage(params: {
  template: string;
  memberName: string;
  messName: string;
  monthLabel: string;
  dueAmount: number;
  paymentNumber?: string;
  lang?: 'bn' | 'en';
}): string {
  const cleanTemplate = params.template.trim() || DEFAULT_DUE_REMINDER_TEMPLATE_BN;
  const amountStr = formatTaka(Math.max(0, roundHalfUpTaka(params.dueAmount)));
  const cleanPay = (params.paymentNumber ?? '').trim();
  const paymentStr = cleanPay
    ? params.lang === 'en'
      ? ` (Payment: ${cleanPay})`
      : ` (পরিশোধ নম্বর: ${cleanPay})`
    : '';

  return cleanTemplate
    .replace(/\{name\}/g, params.memberName.trim())
    .replace(/\{mess\}/g, params.messName.trim())
    .replace(/\{month\}/g, params.monthLabel.trim())
    .replace(/\{amount\}/g, amountStr)
    .replace(/\{payment\}/g, paymentStr)
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasRecentDueReminderForMember(params: {
  logs: readonly DueReminderLog[];
  memberId: string;
  memberUid?: string | null;
  monthKey?: string;
  capDays: number;
  nowMs?: number;
  channelFilter?: DueReminderChannel[];
}): { blocked: boolean; lastSentMs: number | null } {
  const nowMs = params.nowMs ?? Date.now();
  const capMs = Math.max(1, params.capDays) * 24 * 60 * 60 * 1000;

  let latestMs: number | null = null;
  for (const log of params.logs) {
    if (params.monthKey && log.monthKey !== params.monthKey) continue;
    if (params.channelFilter && !params.channelFilter.includes(log.channel)) {
      continue;
    }
    const matches =
      log.memberId === params.memberId ||
      (params.memberUid && (log.memberUid === params.memberUid || log.memberId === params.memberUid));
    if (!matches) continue;
    const ms = log.sentAtMs || log.sentAt?.toMillis?.() || 0;
    if (ms > 0 && (latestMs === null || ms > latestMs)) {
      latestMs = ms;
    }
  }

  if (latestMs !== null && nowMs - latestMs < capMs) {
    return { blocked: true, lastSentMs: latestMs };
  }
  return { blocked: false, lastSentMs: latestMs };
}

export function canTriggerAutoDueReminder(params: {
  settings: DueReminderSettings;
  monthEndDate: string;
  todayYMD: string;
  member: MessMember;
  remainingDueAmount: number;
  logs: readonly DueReminderLog[];
  monthKey: string;
  nowMs?: number;
}): boolean {
  const { settings, monthEndDate, todayYMD, member, remainingDueAmount, logs, monthKey, nowMs } = params;
  if (!settings.autoEnabled) return false;
  if (member.status !== 'active' || member.isOffline || !member.uid) return false;
  if (member.dueReminderOptOut === true) return false;
  if (!(remainingDueAmount > 0)) return false;

  const triggerDate = addDaysYMD(monthEndDate, settings.daysAfterMonthEnd);
  if (diffDaysYMD(triggerDate, todayYMD) < 0) {
    return false;
  }

  const check = hasRecentDueReminderForMember({
    logs,
    memberId: member.id,
    memberUid: member.uid,
    monthKey,
    capDays: settings.capDays,
    nowMs,
  });

  return !check.blocked;
}

export function filterSettlementsForViewer(params: {
  settlements: readonly SettlementRecord[];
  isActiveManager: boolean;
  viewerMember: MessMember | null;
}): SettlementRecord[] {
  if (params.isActiveManager) {
    return [...params.settlements];
  }
  if (!params.viewerMember) return [];
  const viewer = params.viewerMember;
  return params.settlements.filter(
    (s) =>
      matchesMemberIdentity(s.fromMemberId, viewer) ||
      (s.fromMemberUid ? matchesMemberIdentity(s.fromMemberUid, viewer) : false) ||
      matchesMemberIdentity(s.toMemberId, viewer) ||
      (s.toMemberUid ? matchesMemberIdentity(s.toMemberUid, viewer) : false)
  );
}
