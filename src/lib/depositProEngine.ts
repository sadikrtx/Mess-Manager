/**
 * Prompt 24 — Deposit Pro (TrxID) + Low-Fund Alert + Budget Forecast.
 * Pure helpers only: no Firestore, no হিসাব formula changes. The forecast is
 * an estimate (আনুমানিক) and never feeds the real meal rate or totals.
 */
import { addDaysYMD, diffDaysYMD, listDatesInRange } from './dateUtils';
import type { MealSettings } from './mealEngine';
import {
  isOnApprovedLeave,
  plannedDayMeals,
  type PlanLeaveContext,
} from './planLeaveFineEngine';
import type { MessMember } from './messService';

/* ------------------------------------------------------------------ TrxID */

export const TRX_ID_MAX = 40;
export const DUPLICATE_TRX_REASON_MAX = 200;

/** Trim + uppercase so " abc123 " and "ABC123" are the same TrxID. */
export function normalizeTrxId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const clean = raw.trim().toUpperCase().slice(0, TRX_ID_MAX);
  return clean ? clean : null;
}

export interface TrxCarrier {
  id: string;
  trxId?: string | null;
  status?: string;
}

/**
 * First confirmed deposit in the SAME mess already carrying this TrxID
 * (case-insensitive, trimmed), or null. Void deposits do not block reuse.
 * `excludeId` skips the deposit being edited.
 */
export function findDuplicateTrxDeposit<T extends TrxCarrier>(
  deposits: readonly T[],
  trxId: string | null | undefined,
  excludeId?: string | null
): T | null {
  const needle = normalizeTrxId(trxId);
  if (!needle) return null;
  for (const dep of deposits) {
    if (excludeId && dep.id === excludeId) continue;
    if (dep.status === 'void') continue;
    if (normalizeTrxId(dep.trxId) === needle) return dep;
  }
  return null;
}

/* ------------------------------------------------- Settings + alert state */

export interface FinanceAlertSettings {
  /** Low-fund alert on/off (default ON). */
  lowFundEnabled: boolean;
  /** Alert when fund balance drops below this (default ৳1,000). */
  lowFundThreshold: number;
  /** Monthly bazar budget cap on/off (default OFF). */
  budgetCapEnabled: boolean;
  /** Cap amount in taka; null when unset. */
  budgetCap: number | null;
}

export const DEFAULT_FINANCE_ALERT_SETTINGS: FinanceAlertSettings = {
  lowFundEnabled: true,
  lowFundThreshold: 1000,
  budgetCapEnabled: false,
  budgetCap: null,
};

export function normalizeFinanceAlertSettings(
  raw: unknown
): FinanceAlertSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_FINANCE_ALERT_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const threshold =
    typeof obj.lowFundThreshold === 'number' &&
    Number.isFinite(obj.lowFundThreshold) &&
    obj.lowFundThreshold >= 0
      ? Math.round(obj.lowFundThreshold)
      : DEFAULT_FINANCE_ALERT_SETTINGS.lowFundThreshold;
  const cap =
    typeof obj.budgetCap === 'number' &&
    Number.isFinite(obj.budgetCap) &&
    obj.budgetCap > 0
      ? Math.round(obj.budgetCap)
      : null;
  return {
    lowFundEnabled: obj.lowFundEnabled !== false,
    lowFundThreshold: threshold,
    budgetCapEnabled: obj.budgetCapEnabled === true && cap !== null,
    budgetCap: cap,
  };
}

/**
 * Persisted on the mess doc so alerts fire once per crossing, not on every
 * load: lowFundActive stays true while below threshold (re-arms only after
 * recovering above it); cap months remember which month already alerted.
 */
export interface FinanceAlertState {
  lowFundActive: boolean;
  cap80MonthKey: string | null;
  cap100MonthKey: string | null;
}

export const DEFAULT_FINANCE_ALERT_STATE: FinanceAlertState = {
  lowFundActive: false,
  cap80MonthKey: null,
  cap100MonthKey: null,
};

export function normalizeFinanceAlertState(raw: unknown): FinanceAlertState {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_FINANCE_ALERT_STATE };
  }
  const obj = raw as Record<string, unknown>;
  const monthKey = (v: unknown): string | null =>
    typeof v === 'string' && /^\d{4}-\d{2}$/.test(v) ? v : null;
  return {
    lowFundActive: obj.lowFundActive === true,
    cap80MonthKey: monthKey(obj.cap80MonthKey),
    cap100MonthKey: monthKey(obj.cap100MonthKey),
  };
}

export function isLowFund(
  settings: FinanceAlertSettings,
  fundBalance: number
): boolean {
  return settings.lowFundEnabled && fundBalance < settings.lowFundThreshold;
}

export type FinanceAlertKind = 'low_fund' | 'cap_80' | 'cap_100';

export interface FinanceAlertDecision {
  /** Alerts that should notify the manager right now (once per crossing). */
  fire: FinanceAlertKind[];
  /** Next state to persist; equal to input when nothing changed. */
  nextState: FinanceAlertState;
  changed: boolean;
}

/**
 * Crossing logic. Worked checks: fund -4,500 < 1,000 → low fund fires once,
 * stays quiet while still below, re-arms after recovering to >= threshold.
 * Bazar 5,650 / cap 6,000 = 94% → cap_80 fires, cap_100 does not.
 */
export function decideFinanceAlerts(params: {
  settings: FinanceAlertSettings;
  state: FinanceAlertState;
  fundBalance: number;
  monthBazar: number;
  monthKey: string;
}): FinanceAlertDecision {
  const { settings, state, fundBalance, monthBazar, monthKey } = params;
  const fire: FinanceAlertKind[] = [];
  const next: FinanceAlertState = { ...state };

  const lowNow = isLowFund(settings, fundBalance);
  if (lowNow && !state.lowFundActive) fire.push('low_fund');
  next.lowFundActive = lowNow;

  if (settings.budgetCapEnabled && settings.budgetCap) {
    const pct = (monthBazar / settings.budgetCap) * 100;
    if (pct >= 80 && state.cap80MonthKey !== monthKey) {
      fire.push('cap_80');
      next.cap80MonthKey = monthKey;
    }
    if (pct >= 100 && state.cap100MonthKey !== monthKey) {
      fire.push('cap_100');
      next.cap100MonthKey = monthKey;
    }
  }

  const changed =
    next.lowFundActive !== state.lowFundActive ||
    next.cap80MonthKey !== state.cap80MonthKey ||
    next.cap100MonthKey !== state.cap100MonthKey;
  return { fire, nextState: next, changed };
}

export interface BudgetCapStatus {
  cap: number;
  spent: number;
  /** 0..>100, one decimal. */
  percent: number;
  level: 'ok' | 'warn80' | 'over100';
}

export function budgetCapStatus(
  settings: FinanceAlertSettings,
  monthBazar: number
): BudgetCapStatus | null {
  if (!settings.budgetCapEnabled || !settings.budgetCap) return null;
  const percent = Math.round((monthBazar / settings.budgetCap) * 1000) / 10;
  return {
    cap: settings.budgetCap,
    spent: monthBazar,
    percent,
    level: percent >= 100 ? 'over100' : percent >= 80 ? 'warn80' : 'ok',
  };
}

/* ------------------------------------------------------------ Forecast */

export interface BudgetForecast {
  /** Days from month start to today, inclusive (আজ পর্যন্ত basis). */
  elapsedDays: number;
  /** Days after today until month end. */
  remainingDays: number;
  bazarSoFar: number;
  /** Bazar pace per elapsed day. */
  dailyPace: number;
  /** bazarSoFar + dailyPace × remainingDays. */
  projectedBazar: number;
  mealsSoFar: number;
  expectedRemainingMeals: number;
  expectedTotalMeals: number;
  /** projectedBazar / expectedTotalMeals — estimate only, null if no meals. */
  forecastRate: number | null;
}

/**
 * "এই গতিতে মিল রেট ≈ ৳X" — bazar pace so far projected over the remaining
 * days, divided by meals so far + expected remaining meals. Estimate only;
 * the real হিসাব rate is untouched.
 */
export function computeBudgetForecast(params: {
  monthStartDate: string;
  monthEndDate: string;
  todayYMD: string;
  bazarSoFar: number;
  mealsSoFar: number;
  expectedRemainingMeals: number;
}): BudgetForecast | null {
  const { monthStartDate, monthEndDate, todayYMD } = params;
  if (todayYMD < monthStartDate || todayYMD > monthEndDate) return null;
  const elapsedDays = diffDaysYMD(monthStartDate, todayYMD) + 1;
  const remainingDays = Math.max(0, diffDaysYMD(todayYMD, monthEndDate));
  if (elapsedDays <= 0) return null;
  const bazarSoFar = Math.max(0, params.bazarSoFar);
  const dailyPace = bazarSoFar / elapsedDays;
  const projectedBazar = bazarSoFar + dailyPace * remainingDays;
  const mealsSoFar = Math.max(0, params.mealsSoFar);
  const expectedRemainingMeals = Math.max(0, params.expectedRemainingMeals);
  const expectedTotalMeals = mealsSoFar + expectedRemainingMeals;
  return {
    elapsedDays,
    remainingDays,
    bazarSoFar,
    dailyPace,
    projectedBazar,
    mealsSoFar,
    expectedRemainingMeals,
    expectedTotalMeals,
    forecastRate:
      expectedTotalMeals > 0 ? projectedBazar / expectedTotalMeals : null,
  };
}

/**
 * Expected weighted meals from tomorrow to month end: standing plan when a
 * plan covers the day, otherwise default-ON enabled meals; approved leave
 * days count zero; join/leave dates bound each member. Mirrors the meal
 * resolution হিসাব uses for past days, applied to future days.
 */
export function expectedRemainingMeals(params: {
  members: readonly MessMember[];
  mealSettings: MealSettings;
  planLeave: PlanLeaveContext | null;
  todayYMD: string;
  monthEndDate: string;
}): number {
  const { members, mealSettings, planLeave, todayYMD, monthEndDate } = params;
  const from = addDaysYMD(todayYMD, 1);
  if (from > monthEndDate) return 0;
  const dates = listDatesInRange(from, monthEndDate);
  const w = mealSettings.weights;
  let total = 0;
  for (const member of members) {
    if (member.status !== 'active') continue;
    for (const date of dates) {
      if (date < member.joinDate) continue;
      if (member.leaveDate && date > member.leaveDate) continue;
      if (
        planLeave &&
        isOnApprovedLeave(
          planLeave.leaves,
          member.id,
          date,
          member.previousMemberId
        )
      ) {
        continue;
      }
      const planned = planLeave
        ? plannedDayMeals(
            planLeave.plans,
            member.id,
            date,
            member.previousMemberId
          )
        : null;
      const day = planned ?? {
        breakfast: mealSettings.breakfastEnabled !== false,
        lunch: true,
        dinner: true,
      };
      total +=
        (day.breakfast && mealSettings.breakfastEnabled ? w.breakfast : 0) +
        (day.lunch ? w.lunch : 0) +
        (day.dinner ? w.dinner : 0);
    }
  }
  return Math.round(total * 100) / 100;
}
