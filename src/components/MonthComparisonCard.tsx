import React from 'react';
import { ArrowLeftRight, ChevronRight } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import type { MonthComparisonResult } from '../lib/reportEngine';

interface MonthComparisonCardProps {
  comparison: MonthComparisonResult;
  currentMonthLabel: string;
  onOpenDetailed?: () => void;
}

export const MonthComparisonCard: React.FC<MonthComparisonCardProps> = ({
  comparison,
  currentMonthLabel,
  onOpenDetailed,
}) => {
  const { bi } = usePreferences();

  return (
    <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
            <ArrowLeftRight className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#14201A] leading-snug">
              {bi('আগের মাসের সাথে তুলনা', 'Previous month comparison')}
            </h2>
            <p className="text-xs font-medium text-[#5B6B62] tabular-nums">
              {currentMonthLabel} {bi('বনাম', 'vs')} {comparison.prevMonthLabel}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 text-[11px] font-semibold text-[#5B6B62] shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#0B5D3B]" />
            {bi('এই মাস', 'This month')}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#CBD5CF]" />
            {bi('আগের মাস', 'Previous month')}
          </span>
        </div>
      </div>

      {!comparison.prevIsClosed && (
        <p className="text-xs font-medium text-[#5B6B62] bg-[#F7F8F5] border border-[#E3E9E4] rounded-xl px-3 py-2">
          {bi(
            'আগের মাস এখনো বন্ধ হয়নি — চলতি হিসাব অনুযায়ী তুলনা দেখাচ্ছে।',
            'Previous month is not closed yet — showing live comparison.'
          )}
        </p>
      )}

      {/* Metrics with compact two-bar visualization */}
      <div className="space-y-3.5">
        {comparison.metrics.map((metric) => {
          const diffColor =
            metric.tone === 'bad'
              ? 'text-[#DC2626]'
              : metric.tone === 'good'
                ? 'text-[#0B5D3B]'
                : 'text-[#5B6B62]';

          return (
            <div key={metric.id} className="space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-sm tabular-nums">
                <span className="font-bold text-[#14201A]">
                  {metric.label}:{' '}
                  <span className="text-[#0B5D3B]">{metric.currentText}</span>
                </span>
                <span className="text-xs font-semibold text-[#5B6B62]">
                  {bi('আগের মাস', 'Prev')} {metric.previousText}
                  {metric.diffText !== '—' && (
                    <>
                      {', '}
                      <span className={`font-bold ${diffColor}`}>
                        {metric.diffText}
                      </span>
                    </>
                  )}
                </span>
              </div>

              {/* Dual horizontal bars (pure divs, lightweight) */}
              <div className="space-y-1">
                <div className="h-2 w-full rounded-full bg-[#F1F5F2] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0B5D3B] transition-all duration-300"
                    style={{ width: `${metric.currentBarPct}%` }}
                  />
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#F1F5F2] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#CBD5CF] transition-all duration-300"
                    style={{ width: `${metric.previousBarPct}%` }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Member Personal Balance Comparison */}
      {comparison.myBalance && (
        <div className="pt-3.5 border-t border-[#E3E9E4] flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm tabular-nums">
          <span className="font-bold text-[#14201A]">
            {bi('আমার হিসাব', 'My Hisab')}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`font-bold ${
                comparison.myBalance.currentBalance > 0
                  ? 'text-[#0B5D3B]'
                  : comparison.myBalance.currentBalance < 0
                    ? 'text-[#DC2626]'
                    : 'text-[#5B6B62]'
              }`}
            >
              {bi('এই মাস', 'This month')}: {comparison.myBalance.currentLabel}
            </span>
            <span className="text-[#CBD5CF]">·</span>
            <span className="font-semibold text-[#5B6B62]">
              {bi('আগের মাস', 'Prev month')}: {comparison.myBalance.previousLabel}
            </span>
          </div>
        </div>
      )}

      {onOpenDetailed && (
        <div className="pt-2 border-t border-[#E3E9E4]">
          <button
            type="button"
            onClick={onOpenDetailed}
            className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F7F8F5] hover:bg-[#EAF4EE] text-[#0B5D3B] text-xs sm:text-sm font-bold inline-flex items-center justify-between gap-2 transition-colors cursor-pointer"
          >
            <span>{bi('বিস্তারিত তুলনা ও কাস্টম তারিখ', 'Detailed comparison & custom dates')}</span>
            <ChevronRight className="w-4 h-4 shrink-0" />
          </button>
        </div>
      )}
    </section>
  );
};
