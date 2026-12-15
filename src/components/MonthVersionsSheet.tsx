import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, History, X } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { formatTaka } from '../lib/bazarEngine';
import { formatDisplayDate, type MessMonthRange } from '../lib/dateUtils';
import { formatBalanceLabel, formatMealRate } from '../lib/hisabEngine';
import { formatMealNumber } from '../lib/mealEngine';
import type { MonthRecord } from '../lib/monthCloseEngine';

interface MonthVersionsSheetProps {
  open: boolean;
  onClose: () => void;
  monthRange: MessMonthRange;
  record: MonthRecord | null;
}

function formatMsDhaka(
  ms: number | null | undefined,
  lang: 'bn' | 'en' = 'bn'
): string {
  if (!ms || !Number.isFinite(ms)) return '';
  try {
    const date = new Date(ms);
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value ?? '';
    const m = parts.find((p) => p.type === 'month')?.value ?? '';
    const d = parts.find((p) => p.type === 'day')?.value ?? '';
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const min = parts.find((p) => p.type === 'minute')?.value ?? '00';
    const ymd = y && m && d ? `${y}-${m}-${d}` : '';
    const datePart = ymd ? formatDisplayDate(ymd, lang) : '';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    if (lang === 'en') {
      const ampm = h < 12 ? 'AM' : 'PM';
      return `${datePart}, ${h12}:${min} ${ampm}`;
    }
    const period = h < 12 ? 'সকাল' : h < 18 ? 'বিকাল' : 'রাত';
    return `${datePart}, ${period} ${h12}:${min}`;
  } catch {
    return '';
  }
}

export const MonthVersionsSheet: React.FC<MonthVersionsSheetProps> = ({
  open,
  onClose,
  monthRange,
  record,
}) => {
  const { lang, bi, t } = usePreferences();
  const [expandedVersion, setExpandedVersion] = useState<number | null>(null);

  useEffect(() => {
    if (!open || !record) return;
    const latest = record.history[record.history.length - 1];
    setExpandedVersion(latest ? latest.version : null);
  }, [open, record]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open || !record) return null;

  const versionsNewestFirst = [...record.history].sort(
    (a, b) => b.version - a.version
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="month-versions-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl shadow-xl border border-[#E3E9E4] max-h-[90dvh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <History className="w-5 h-5 text-[#0B5D3B] shrink-0" />
            <div className="min-w-0">
              <h2
                id="month-versions-title"
                className="text-lg font-bold text-[#14201A] truncate"
              >
                {bi('বন্ধ হিসাবের ইতিহাস', 'Closed versions history')}
              </h2>
              <p className="text-xs text-[#5B6B62] truncate">{monthRange.label}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-3">
          {versionsNewestFirst.length === 0 ? (
            <div className="py-8 text-center text-sm text-[#5B6B62]">
              {bi('কোনো বন্ধ হিসাবের রেকর্ড নেই।', 'No closed version records found.')}
            </div>
          ) : (
            versionsNewestFirst.map((ver) => {
              const isExpanded = expandedVersion === ver.version;
              const isCurrentClosed =
                record.status === 'closed' && record.version === ver.version;
              const rateText =
                ver.snapshot.mealRate === null
                  ? '—'
                  : formatMealRate(ver.snapshot.mealRate);

              return (
                <div
                  key={ver.version}
                  className="rounded-2xl border border-[#E3E9E4] bg-white overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedVersion(isExpanded ? null : ver.version)
                    }
                    className="w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-[#F7F8F5] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-[#14201A] text-white px-2.5 py-0.5 text-xs font-bold tabular-nums">
                          v{ver.version}
                        </span>
                        {isCurrentClosed && (
                          <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-0.5 text-[11px] font-bold">
                            {bi('বর্তমান', 'Current')}
                          </span>
                        )}
                        <span className="text-sm font-bold text-[#14201A] truncate">
                          {ver.closedByName}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-[#5B6B62] tabular-nums">
                        {bi('বন্ধ:', 'Closed:')} {formatMsDhaka(ver.closedAtMs, lang)} ·{' '}
                        {bi('বাজার', 'Bazar')} {formatTaka(ver.snapshot.totalBazar)} ·{' '}
                        {bi('রেট', 'Rate')} {rateText}
                      </div>
                    </div>
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-[#5B6B62] shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#5B6B62] shrink-0" />
                    )}
                  </button>

                  {ver.reopenReason && (
                    <div className="px-4 py-2.5 bg-[#FFFBEB] border-t border-[#D97706]/20 text-xs text-[#92400E]">
                      <span className="font-bold">
                        {bi('আবার খোলার কারণ:', 'Reopen reason:')}
                      </span>{' '}
                      {ver.reopenReason}
                      {ver.reopenedAtMs ? (
                        <span className="text-[#92400E]/75 tabular-nums">
                          {' '}
                          ({formatMsDhaka(ver.reopenedAtMs, lang)})
                        </span>
                      ) : null}
                    </div>
                  )}

                  {isExpanded && (
                    <div className="px-4 py-3.5 border-t border-[#E3E9E4] bg-[#F7F8F5]/60 space-y-3">
                      <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                        <div className="rounded-xl bg-white border border-[#E3E9E4] p-2.5">
                          <div className="text-[#5B6B62]">
                            {bi('মোট মিল', 'Total meals')}
                          </div>
                          <div className="font-bold text-[#14201A]">
                            {formatMealNumber(ver.snapshot.totalMeals)}
                          </div>
                        </div>
                        <div className="rounded-xl bg-white border border-[#E3E9E4] p-2.5">
                          <div className="text-[#5B6B62]">
                            {bi('ফিক্সড', 'Fixed')}
                          </div>
                          <div className="font-bold text-[#14201A]">
                            {formatTaka(ver.snapshot.totalFixed)}
                          </div>
                        </div>
                        <div className="rounded-xl bg-white border border-[#E3E9E4] p-2.5">
                          <div className="text-[#5B6B62]">{t('hisab.mealRate')}</div>
                          <div className="font-bold text-[#0B5D3B]">
                            {rateText}
                          </div>
                        </div>
                      </div>

                      <div className="divide-y divide-[#E3E9E4] rounded-xl bg-white border border-[#E3E9E4] overflow-hidden">
                        {ver.snapshot.members.map((m) => (
                          <div
                            key={m.memberId}
                            className="px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-[#14201A] truncate">
                                {m.memberName}
                              </div>
                              {m.balance !== 0 && (
                                <div className="text-[11px] text-[#5B6B62]">
                                  {m.settlement === 'carry'
                                    ? bi('পরের মাসে যাবে', 'Carried forward')
                                    : bi('নগদে মিটেছে', 'Settled in cash')}
                                </div>
                              )}
                            </div>
                            <span
                              className={`font-extrabold tabular-nums shrink-0 ${
                                m.balance > 0
                                  ? 'text-[#0B5D3B]'
                                  : m.balance < 0
                                    ? 'text-[#DC2626]'
                                    : 'text-[#5B6B62]'
                              }`}
                            >
                              {formatBalanceLabel(m.balance, 'মিলেছে', lang)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
