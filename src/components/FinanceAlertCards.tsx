/**
 * Prompt 24 — Low-fund banner, budget-cap progress, forecast card and the
 * manager settings card. Forecast is labelled আনুমানিক (estimate) everywhere
 * and never changes the real হিসাব.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Loader2,
  PiggyBank,
  TrendingUp,
} from 'lucide-react';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { appendAuditLog } from '../lib/auditService';
import { formatTaka, parseTakaInput, sanitizeTakaTyping } from '../lib/bazarEngine';
import {
  budgetCapStatus,
  decideFinanceAlerts,
  isLowFund,
  normalizeFinanceAlertSettings,
  normalizeFinanceAlertState,
  type BudgetForecast,
  type FinanceAlertSettings,
} from '../lib/depositProEngine';
import {
  saveFinanceAlertSettings,
  saveFinanceAlertState,
} from '../lib/depositProService';
import { formatSignedTaka } from '../lib/financeEngine';
import { formatMealRate } from '../lib/hisabEngine';
import { formatMealNumber } from '../lib/mealEngine';
import type { MessWithRole } from '../lib/messService';
import { notifyFinanceAlert } from '../lib/notificationService';

export function financeSettingsOf(mess: MessWithRole): FinanceAlertSettings {
  return normalizeFinanceAlertSettings(mess.financeAlertSettings);
}

/**
 * Fires the manager in-app notification once per crossing (low fund) and
 * once per month per cap level. The persisted alert state is saved BEFORE
 * notifying, then messes refresh so the other tab sees the new state.
 */
export function useFinanceAlertWatcher(params: {
  mess: MessWithRole;
  isActiveManager: boolean;
  managerUid: string | null;
  managerName: string;
  ready: boolean;
  fundBalance: number | null;
  monthBazar: number | null;
  monthKey: string;
}): void {
  const { refreshMesses } = useMess();
  const { bi } = usePreferences();
  const busyRef = useRef<string>('');
  const {
    mess,
    isActiveManager,
    managerUid,
    managerName,
    ready,
    fundBalance,
    monthBazar,
    monthKey,
  } = params;

  useEffect(() => {
    if (!ready || !isActiveManager || !managerUid) return;
    if (fundBalance === null || monthBazar === null) return;
    const settings = financeSettingsOf(mess);
    const state = normalizeFinanceAlertState(mess.financeAlertState);
    const decision = decideFinanceAlerts({
      settings,
      state,
      fundBalance,
      monthBazar,
      monthKey,
    });
    if (!decision.changed && decision.fire.length === 0) return;
    const signature = `${mess.id}|${JSON.stringify(decision.nextState)}|${decision.fire.join(',')}`;
    if (busyRef.current === signature) return;
    busyRef.current = signature;

    void (async () => {
      try {
        await saveFinanceAlertState(mess.id, decision.nextState);
        for (const kind of decision.fire) {
          const body =
            kind === 'low_fund'
              ? bi(
                  `মেস ফান্ডে এখন ${formatSignedTaka(fundBalance)} — সতর্ক সীমা ${formatTaka(settings.lowFundThreshold)}-এর নিচে নেমে গেছে।`,
                  `Mess fund is now ${formatSignedTaka(fundBalance)}, below your ${formatTaka(settings.lowFundThreshold)} alert limit.`
                )
              : kind === 'cap_80'
                ? bi(
                    `এই মাসের বাজার ${formatTaka(monthBazar)} — বাজেট ${formatTaka(settings.budgetCap ?? 0)}-এর 80% পার হয়ে গেছে।`,
                    `This month's bazar is ${formatTaka(monthBazar)}, past 80% of the ${formatTaka(settings.budgetCap ?? 0)} budget.`
                  )
                : bi(
                    `এই মাসের বাজার ${formatTaka(monthBazar)} — বাজেট ${formatTaka(settings.budgetCap ?? 0)} শেষ হয়ে গেছে।`,
                    `This month's bazar is ${formatTaka(monthBazar)}, reaching the ${formatTaka(settings.budgetCap ?? 0)} budget.`
                  );
          await notifyFinanceAlert({
            messId: mess.id,
            managerUid,
            kind,
            body,
          });
        }
        if (decision.fire.length > 0) {
          void appendAuditLog(mess.id, {
            actorUid: managerUid,
            actorName: managerName,
            actorRole: 'manager',
            type: 'settings',
            monthKey,
            memberId: null,
            text: bi(
              'ফান্ড/বাজেট সতর্কতা পাঠানো হয়েছে',
              'Fund/budget alert sent'
            ),
            before: null,
            after: decision.fire.join(', '),
          });
        }
        await refreshMesses(mess.id);
      } catch (err) {
        console.warn('Finance alert watcher skipped:', err);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    ready,
    isActiveManager,
    managerUid,
    fundBalance,
    monthBazar,
    monthKey,
    mess.id,
    mess.financeAlertSettings,
    mess.financeAlertState,
  ]);
}

/** Home banner: visible only while fund is below the manager's threshold. */
export const LowFundBanner: React.FC<{
  mess: MessWithRole;
  fundBalance: number | null;
  onOpen: () => void;
}> = ({ mess, fundBalance, onOpen }) => {
  const { bi } = usePreferences();
  if (fundBalance === null) return null;
  const settings = financeSettingsOf(mess);
  if (!isLowFund(settings, fundBalance)) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full rounded-2xl border-2 border-[#F97316]/60 bg-[#FFF7ED] shadow-soft p-4 text-left cursor-pointer block"
      role="alert"
    >
      <span className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#F97316] text-white flex items-center justify-center shrink-0">
          <BellRing className="w-5 h-5" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm sm:text-base font-extrabold text-[#9A3412]">
            {bi('ফান্ডে টাকা কমে গেছে', 'Mess fund is running low')}
          </span>
          <span className="mt-0.5 block text-xs sm:text-sm font-semibold text-[#7C2D12] tabular-nums">
            {bi(
              `ফান্ডে এখন ${formatSignedTaka(fundBalance)} — সতর্ক সীমা ${formatTaka(settings.lowFundThreshold)}। জমা নিন।`,
              `Fund is now ${formatSignedTaka(fundBalance)} — alert limit ${formatTaka(settings.lowFundThreshold)}. Please collect deposits.`
            )}
          </span>
        </span>
      </span>
    </button>
  );
};

/** Budget-cap progress + 80%/100% warning state. Null when cap is off. */
export const BudgetCapCard: React.FC<{
  mess: MessWithRole;
  monthBazar: number | null;
}> = ({ mess, monthBazar }) => {
  const { bi } = usePreferences();
  if (monthBazar === null) return null;
  const status = budgetCapStatus(financeSettingsOf(mess), monthBazar);
  if (!status) return null;
  const barWidth = Math.min(100, Math.max(0, status.percent));
  const barColor =
    status.level === 'over100'
      ? 'bg-[#DC2626]'
      : status.level === 'warn80'
        ? 'bg-[#F97316]'
        : 'bg-[#0B5D3B]';
  return (
    <section
      className={`rounded-2xl bg-white shadow-soft p-4 sm:p-5 ${
        status.level === 'ok'
          ? 'border border-[#E3E9E4]'
          : 'border-2 border-[#F97316]/60'
      }`}
      role={status.level === 'ok' ? undefined : 'alert'}
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm sm:text-base font-bold text-[#14201A] inline-flex items-center gap-2">
          <PiggyBank className="w-5 h-5 text-[#0B5D3B]" />
          {bi('মাসের বাজার বাজেট', 'Monthly bazar budget')}
        </h3>
        <span
          className={`text-sm font-extrabold tabular-nums ${
            status.level === 'over100'
              ? 'text-[#DC2626]'
              : status.level === 'warn80'
                ? 'text-[#EA580C]'
                : 'text-[#0B5D3B]'
          }`}
        >
          {status.percent}%
        </span>
      </div>
      <div
        className="mt-3 h-2.5 rounded-full bg-[#F1F5F2] overflow-hidden"
        aria-hidden="true"
      >
        <div
          className={`h-full rounded-full ${barColor} transition-all`}
          style={{ width: `${barWidth}%` }}
        />
      </div>
      <p className="mt-2 text-xs sm:text-sm font-semibold text-[#5B6B62] tabular-nums">
        {bi(
          `বাজার হয়েছে ${formatTaka(status.spent)} / বাজেট ${formatTaka(status.cap)}`,
          `Bazar so far ${formatTaka(status.spent)} of ${formatTaka(status.cap)} budget`
        )}
        {status.level === 'warn80' &&
          bi(' — 80% পার হয়ে গেছে, সাবধান!', ' — past 80%, careful!')}
        {status.level === 'over100' &&
          bi(' — বাজেট শেষ হয়ে গেছে!', ' — budget fully used!')}
      </p>
    </section>
  );
};

/** Forecast card with every input visible; clearly labelled estimate. */
export const BudgetForecastCard: React.FC<{
  forecast: BudgetForecast | null;
  compact?: boolean;
}> = ({ forecast, compact = false }) => {
  const { bi } = usePreferences();
  if (!forecast || forecast.forecastRate === null) return null;
  return (
    <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm sm:text-base font-bold text-[#14201A] inline-flex items-center gap-2">
          <TrendingUp className="w-5 h-5 text-[#F97316]" />
          {bi('বাজেট আন্দাজ', 'Budget forecast')}
        </h3>
        <span className="rounded-full bg-[#FFF7ED] text-[#EA580C] border border-[#F97316]/40 px-2.5 py-0.5 text-[11px] font-extrabold">
          {bi('আনুমানিক', 'Estimate')}
        </span>
      </div>
      <p className="mt-2.5 text-base sm:text-lg font-extrabold text-[#063D27] tabular-nums">
        {bi(
          `এই গতিতে মিল রেট ≈ ${formatMealRate(forecast.forecastRate)}`,
          `At this pace, meal rate ≈ ${formatMealRate(forecast.forecastRate)}`
        )}
      </p>
      {!compact && (
        <dl className="mt-3 grid grid-cols-2 gap-2 text-xs tabular-nums">
          <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] px-3 py-2">
            <dt className="text-[#5B6B62] dark:text-[#9CB0A5] font-medium whitespace-nowrap truncate">
              {bi('দিন গেছে / বাকি', 'Passed / left')}
            </dt>
            <dd className="mt-0.5 text-sm font-bold text-[#14201A] dark:text-[#F0F5F2] whitespace-nowrap">
              {forecast.elapsedDays} / {forecast.remainingDays}
            </dd>
          </div>
          <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] px-3 py-2">
            <dt className="text-[#5B6B62] dark:text-[#9CB0A5] font-medium whitespace-nowrap truncate">
              {bi('এখন পর্যন্ত বাজার', 'Bazar so far')}
            </dt>
            <dd className="mt-0.5 text-sm font-bold text-[#14201A] dark:text-[#F0F5F2] whitespace-nowrap">
              {formatTaka(forecast.bazarSoFar)}
            </dd>
          </div>
          <div className="rounded-xl bg-[#FFF7ED] dark:bg-[#2A1F14] border border-[#F97316]/25 px-3 py-2">
            <dt className="text-[#9A3412] dark:text-[#FDBA74] font-medium whitespace-nowrap truncate">
              {bi('আন্দাজ বাজার', 'Projected bazar')}
            </dt>
            <dd className="mt-0.5 text-sm font-extrabold text-[#C2410C] dark:text-[#FDBA74] whitespace-nowrap">
              ≈ {formatTaka(forecast.projectedBazar)}
            </dd>
          </div>
          <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] px-3 py-2">
            <dt className="text-[#5B6B62] dark:text-[#9CB0A5] font-medium whitespace-nowrap truncate">
              {bi('মিল (এখন / বাকি)', 'Meals (now / left)')}
            </dt>
            <dd className="mt-0.5 text-sm font-bold text-[#14201A] dark:text-[#F0F5F2] whitespace-nowrap">
              {formatMealNumber(forecast.mealsSoFar)} / {formatMealNumber(forecast.expectedRemainingMeals)}
            </dd>
          </div>
        </dl>
      )}
      <p className="mt-2.5 text-[11px] sm:text-xs font-medium text-[#5B6B62]">
        {bi(
          'এটি শুধু আনুমানিক হিসাব — আসল মিল রেট ও হিসাব আগের নিয়মেই হবে।',
          'Estimate only — the real meal rate and Hisab are unchanged.'
        )}
      </p>
    </section>
  );
};

const Toggle: React.FC<{
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (next: boolean) => void;
}> = ({ checked, disabled, label, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative w-12 h-7 rounded-full shrink-0 transition-colors cursor-pointer disabled:opacity-50 ${
      checked ? 'bg-[#0B5D3B]' : 'bg-[#CBD5CF]'
    }`}
  >
    <span
      className={`absolute top-1 w-5 h-5 rounded-full bg-white shadow transition-all ${
        checked ? 'translate-x-6' : 'translate-x-1'
      } left-0`}
    />
  </button>
);

/** Manager settings: low-fund threshold + monthly budget cap. */
export const FinanceAlertSettingsCard: React.FC<{
  mess: MessWithRole;
  managerUid: string;
  managerName: string;
  monthKey: string;
}> = ({ mess, managerUid, managerName, monthKey }) => {
  const { bi } = usePreferences();
  const { showToast } = useToast();
  const { refreshMesses } = useMess();
  const initial = financeSettingsOf(mess);
  const [lowEnabled, setLowEnabled] = useState(initial.lowFundEnabled);
  const [thresholdRaw, setThresholdRaw] = useState(
    String(initial.lowFundThreshold)
  );
  const [capEnabled, setCapEnabled] = useState(initial.budgetCapEnabled);
  const [capRaw, setCapRaw] = useState(
    initial.budgetCap ? String(initial.budgetCap) : ''
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    if (saving) return;
    const threshold =
      thresholdRaw.trim() === '0'
        ? { value: 0 }
        : parseTakaInput(thresholdRaw);
    const cap = parseTakaInput(capRaw);
    if (lowEnabled && threshold.value === null) {
      setError(
        bi(
          'সতর্ক সীমার টাকার পরিমাণ ঠিকমতো লিখুন।',
          'Enter a valid low-fund limit amount.'
        )
      );
      return;
    }
    if (capEnabled && (!cap.value || cap.value <= 0)) {
      setError(
        bi(
          'মাসের বাজেটের পরিমাণ ঠিকমতো লিখুন।',
          'Enter a valid monthly budget amount.'
        )
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const settings: FinanceAlertSettings = {
        lowFundEnabled: lowEnabled,
        lowFundThreshold: Math.round(threshold.value ?? 1000),
        budgetCapEnabled: capEnabled,
        budgetCap: cap.value ? Math.round(cap.value) : null,
      };
      await saveFinanceAlertSettings(mess.id, settings);
      void appendAuditLog(mess.id, {
        actorUid: managerUid,
        actorName: managerName,
        actorRole: 'manager',
        type: 'settings',
        monthKey,
        memberId: null,
        text: bi(
          'ফান্ড সতর্কতা ও বাজেট সেটিং বদলেছেন',
          'Changed fund alert & budget settings'
        ),
        before: null,
        after: bi(
          `সতর্ক সীমা ${settings.lowFundEnabled ? formatTaka(settings.lowFundThreshold) : 'বন্ধ'}, বাজেট ${settings.budgetCapEnabled && settings.budgetCap ? formatTaka(settings.budgetCap) : 'বন্ধ'}`,
          `Limit ${settings.lowFundEnabled ? formatTaka(settings.lowFundThreshold) : 'off'}, budget ${settings.budgetCapEnabled && settings.budgetCap ? formatTaka(settings.budgetCap) : 'off'}`
        ),
      });
      await refreshMesses(mess.id);
      showToast(bi('সেটিং সেভ হয়েছে ✓', 'Settings saved ✓'));
    } catch (err) {
      console.error('Save finance alert settings failed:', err);
      setError(
        bi(
          'সেটিং সেভ করা যায়নি। আবার চেষ্টা করুন।',
          'Could not save settings. Please try again.'
        )
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 sm:p-5 space-y-4">
      <h3 className="text-sm sm:text-base font-bold text-[#14201A] inline-flex items-center gap-2">
        <AlertTriangle className="w-5 h-5 text-[#F97316]" />
        {bi('ফান্ড সতর্কতা ও বাজেট', 'Fund alert & budget')}
      </h3>

      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-bold text-[#14201A]">
            {bi('ফান্ড কমলে সতর্ক করুন', 'Alert when fund is low')}
          </div>
          <div className="text-xs font-medium text-[#5B6B62]">
            {bi(
              'ফান্ড সীমার নিচে নামলে হোমে ব্যানার ও নোটিফিকেশন পাবেন।',
              'Banner on Home plus a notification when fund drops below the limit.'
            )}
          </div>
        </div>
        <Toggle
          checked={lowEnabled}
          disabled={saving}
          label={bi('ফান্ড কমলে সতর্ক করুন', 'Alert when fund is low')}
          onChange={setLowEnabled}
        />
      </div>
      {lowEnabled && (
        <div>
          <label
            htmlFor="low-fund-threshold"
            className="block text-xs font-bold text-[#5B6B62] mb-1.5"
          >
            {bi('সতর্ক সীমা (৳)', 'Alert limit (৳)')}
          </label>
          <input
            id="low-fund-threshold"
            type="text"
            inputMode="numeric"
            value={thresholdRaw}
            disabled={saving}
            onChange={(e) => setThresholdRaw(sanitizeTakaTyping(e.target.value))}
            className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-base font-semibold text-[#14201A] tabular-nums focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
          />
        </div>
      )}

      <div className="flex items-center justify-between gap-3 pt-1 border-t border-[#E3E9E4]">
        <div className="min-w-0 pt-3">
          <div className="text-sm font-bold text-[#14201A]">
            {bi('মাসের বাজার বাজেট', 'Monthly bazar budget')}
          </div>
          <div className="text-xs font-medium text-[#5B6B62]">
            {bi(
              'বাজেটের 80% ও 100% হলে সতর্কতা পাবেন।',
              'Alerts at 80% and 100% of the budget.'
            )}
          </div>
        </div>
        <div className="pt-3">
          <Toggle
            checked={capEnabled}
            disabled={saving}
            label={bi('মাসের বাজার বাজেট', 'Monthly bazar budget')}
            onChange={setCapEnabled}
          />
        </div>
      </div>
      {capEnabled && (
        <div>
          <label
            htmlFor="budget-cap-amount"
            className="block text-xs font-bold text-[#5B6B62] mb-1.5"
          >
            {bi('মাসের বাজেট (৳)', 'Monthly budget (৳)')}
          </label>
          <input
            id="budget-cap-amount"
            type="text"
            inputMode="numeric"
            value={capRaw}
            disabled={saving}
            placeholder={bi('যেমন: 6000', 'e.g. 6000')}
            onChange={(e) => setCapRaw(sanitizeTakaTyping(e.target.value))}
            className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-base font-semibold text-[#14201A] tabular-nums focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
          />
        </div>
      )}

      {error && (
        <p className="text-sm font-semibold text-[#DC2626]" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={saving}
        onClick={() => void handleSave()}
        className="w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
      >
        {saving && <Loader2 className="w-5 h-5 animate-spin" />}
        <span>{bi('সেটিং সেভ করুন', 'Save settings')}</span>
      </button>
    </section>
  );
};
