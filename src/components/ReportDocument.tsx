import React from 'react';
import { BrandLogo } from './BrandLogo';
import type { MessMonthRange } from '../lib/dateUtils';
import { formatDisplayDate } from '../lib/dateUtils';
import { formatTaka } from '../lib/bazarEngine';
import { formatSignedTaka } from '../lib/financeEngine';
import {
  formatBalanceLabel,
  type HisabComputationResult,
  type MemberHisabRow,
} from '../lib/hisabEngine';
import { formatMealNumber } from '../lib/mealEngine';
import type { SettlementChoice } from '../lib/monthCloseEngine';
import {
  formatMonthRangeSpan,
  formatReportMealRateDisplay,
  type BazarFlatRow,
  type BazarReportData,
} from '../lib/reportEngine';

interface ReportHeaderProps {
  messName: string;
  messArea?: string;
  monthRange: MessMonthRange;
  isClosedMonth: boolean;
  generatedDateLabel: string;
  reportTitle: string;
  compact?: boolean;
  pageNumber?: number;
  totalPages?: number;
}

const ReportHeader: React.FC<ReportHeaderProps> = ({
  messName,
  messArea,
  monthRange,
  isClosedMonth,
  generatedDateLabel,
  reportTitle,
  compact = false,
  pageNumber,
  totalPages,
}) => {
  const statusLabel = isClosedMonth ? 'বন্ধ মাস' : 'খোলা মাস';
  const rangeSpan = formatMonthRangeSpan(monthRange);

  if (compact) {
    return (
      <div className="bg-[#063D27] text-[#FFFFFF] px-7 py-4 flex items-center justify-between gap-4 border-b border-[#0B5D3B]">
        <div className="flex items-center gap-3 min-w-0">
          <BrandLogo variant="dark" size="sm" />
          <span className="text-[#FFFFFF]/40">|</span>
          <div className="min-w-0">
            <div className="text-[15px] font-bold text-[#FFFFFF] leading-tight truncate">
              {messName} — {monthRange.label}
            </div>
            <div className="text-[11px] font-medium text-[#FFFFFF]/80">
              {reportTitle} · {statusLabel}
            </div>
          </div>
        </div>
        {pageNumber && totalPages && (
          <span className="shrink-0 rounded-full bg-[#FFFFFF]/15 border border-[#FFFFFF]/25 px-3 py-1 text-[11px] font-bold text-[#FFFFFF] tabular-nums">
            পৃষ্ঠা {pageNumber} / {totalPages}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-[#FFFFFF] px-7 py-6">
      <div className="flex items-center justify-between gap-4">
        <BrandLogo variant="dark" size="sm" />
        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`rounded-full px-3 py-1 text-[12px] font-bold ${
              isClosedMonth
                ? 'bg-[#FFFFFF] text-[#063D27]'
                : 'bg-[#F97316] text-[#FFFFFF]'
            }`}
          >
            {statusLabel}
          </span>
          {pageNumber && totalPages && totalPages > 1 && (
            <span className="rounded-full bg-[#FFFFFF]/15 border border-[#FFFFFF]/25 px-2.5 py-1 text-[11px] font-bold text-[#FFFFFF] tabular-nums">
              পৃষ্ঠা {pageNumber} / {totalPages}
            </span>
          )}
        </div>
      </div>

      <div className="mt-4 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[12px] font-semibold uppercase tracking-wide text-[#FDBA74]">
            {reportTitle}
          </div>
          <h1 className="mt-0.5 text-[26px] font-bold text-[#FFFFFF] leading-tight break-words">
            {messName}
          </h1>
          {messArea && (
            <p className="mt-0.5 text-[12px] font-medium text-[#FFFFFF]/80 break-words">
              {messArea}
            </p>
          )}
        </div>

        <div className="text-right shrink-0">
          <div className="text-[16px] font-bold text-[#FFFFFF] tabular-nums">
            {monthRange.label}
          </div>
          <div className="text-[12px] font-medium text-[#FFFFFF]/80 tabular-nums">
            {rangeSpan}
          </div>
          <div className="mt-1 text-[11px] font-medium text-[#FFFFFF]/70 tabular-nums">
            তৈরি: {generatedDateLabel}
          </div>
        </div>
      </div>
    </div>
  );
};

const ReportFooter: React.FC<{
  pageNumber?: number;
  totalPages?: number;
}> = ({ pageNumber, totalPages }) => (
  <div className="mt-auto bg-[#F7F8F5] border-t border-[#E3E9E4] px-7 py-3.5 flex items-center justify-between gap-4 text-[12px]">
    <div className="flex items-center gap-2 text-[#14201A] font-bold">
      <span className="inline-block w-2 h-2 rounded-full bg-[#0B5D3B]" />
      <span>Mess Manager অ্যাপে তৈরি</span>
      <span className="text-[#CBD5CF]">·</span>
      <span className="text-[#5B6B62] font-semibold">
        মেসের হিসাব, ঝামেলা শেষ।
      </span>
    </div>
    {pageNumber && totalPages && totalPages > 1 && (
      <span className="text-[#5B6B62] font-semibold tabular-nums">
        পৃষ্ঠা {pageNumber} / {totalPages}
      </span>
    )}
  </div>
);

export interface FullMonthReportPageProps {
  messName: string;
  messArea?: string;
  monthRange: MessMonthRange;
  hisab: HisabComputationResult;
  isClosedMonth: boolean;
  settlementsByMemberId: ReadonlyMap<string, SettlementChoice> | null;
  generatedDateLabel: string;
  /** Optional subset of members when rendering paginated PDF pages */
  membersSubset?: MemberHisabRow[];
  /** When true, hides the top summary KPI block (used on PDF continuation pages) */
  isContinuationPage?: boolean;
  pageNumber?: number;
  totalPages?: number;
}

export const FullMonthReportPage: React.FC<FullMonthReportPageProps> = ({
  messName,
  messArea,
  monthRange,
  hisab,
  isClosedMonth,
  settlementsByMemberId,
  generatedDateLabel,
  membersSubset,
  isContinuationPage = false,
  pageNumber,
  totalPages,
}) => {
  const rows = membersSubset ?? hisab.members;
  const showCarryCol = hisab.hasOpeningBalances;
  const rateDisplay = formatReportMealRateDisplay(hisab);

  return (
    <div className="report-light-surface w-[794px] bg-[#FFFFFF] text-[#14201A] flex flex-col border border-[#E3E9E4] overflow-hidden">
      <ReportHeader
        messName={messName}
        messArea={messArea}
        monthRange={monthRange}
        isClosedMonth={isClosedMonth}
        generatedDateLabel={generatedDateLabel}
        reportTitle="মাসের হিসাব রিপোর্ট"
        compact={isContinuationPage}
        pageNumber={pageNumber}
        totalPages={totalPages}
      />

      <div className="px-7 py-5 space-y-5 flex-1">
        {/* Summary Block (Page 1 & full PNG) */}
        {!isContinuationPage && (
          <div className="space-y-3">
            <div className="grid grid-cols-5 gap-2.5">
              {/* মোট বাজার */}
              <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3">
                <div className="text-[11px] font-semibold text-[#5B6B62]">
                  মোট বাজার
                </div>
                <div className="mt-1 text-[17px] font-extrabold text-[#14201A] tabular-nums leading-tight">
                  {formatTaka(hisab.totalBazar)}
                </div>
                <div className="mt-1 text-[10px] font-medium text-[#5B6B62] tabular-nums">
                  ফান্ড {formatTaka(hisab.fundBazar)}
                </div>
              </div>

              {/* মোট মিল */}
              <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3">
                <div className="text-[11px] font-semibold text-[#5B6B62]">
                  মোট মিল
                </div>
                <div className="mt-1 text-[17px] font-extrabold text-[#14201A] tabular-nums leading-tight">
                  {formatMealNumber(hisab.totalMeals)}
                </div>
                <div className="mt-1 text-[10px] font-medium text-[#5B6B62] tabular-nums">
                  সদস্য {hisab.members.length} জন
                </div>
              </div>

              {/* মিল রেট (highlighted) */}
              <div className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/25 p-3">
                <div className="text-[11px] font-bold text-[#0B5D3B]">
                  মিল রেট
                </div>
                <div className="mt-1 text-[18px] font-extrabold text-[#0B5D3B] tabular-nums leading-tight">
                  {rateDisplay}
                </div>
                <div className="mt-1 text-[10px] font-semibold text-[#063D27]/80">
                  মোট বাজার ÷ মোট মিল
                </div>
              </div>

              {/* ফিক্সড খরচ মোট */}
              <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3">
                <div className="text-[11px] font-semibold text-[#5B6B62]">
                  ফিক্সড খরচ মোট
                </div>
                <div className="mt-1 text-[17px] font-extrabold text-[#14201A] tabular-nums leading-tight">
                  {formatTaka(hisab.monthFixedCostsTotal)}
                </div>
                <div className="mt-1 text-[10px] font-medium text-[#5B6B62] tabular-nums">
                  মাসে জমা {formatTaka(hisab.monthDeposits)}
                </div>
              </div>

              {/* ফান্ড ব্যালান্স */}
              <div
                className={`rounded-xl border p-3 ${
                  hisab.fundSummary.isNegative
                    ? 'bg-[#FEF2F2] border-[#DC2626]/25'
                    : 'bg-[#F7F8F5] border-[#E3E9E4]'
                }`}
              >
                <div className="text-[11px] font-semibold text-[#5B6B62]">
                  ফান্ড ব্যালান্স
                </div>
                <div
                  className={`mt-1 text-[17px] font-extrabold tabular-nums leading-tight ${
                    hisab.fundSummary.isNegative
                      ? 'text-[#DC2626]'
                      : 'text-[#0B5D3B]'
                  }`}
                >
                  {formatSignedTaka(hisab.fundBalance)}
                </div>
                <div className="mt-1 text-[10px] font-medium text-[#5B6B62] tabular-nums">
                  মোট পাবে {formatTaka(hisab.totalPabe)}
                </div>
              </div>
            </div>

            {/* Compact Totals Strip */}
            <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-4 py-2 flex items-center justify-between text-[12px] font-semibold text-[#5B6B62] tabular-nums">
              <span>
                মোট দিবে:{' '}
                <strong className="text-[#DC2626]">
                  {formatTaka(hisab.totalDibe)}
                </strong>
              </span>
              <span>
                মোট পাবে:{' '}
                <strong className="text-[#0B5D3B]">
                  {formatTaka(hisab.totalPabe)}
                </strong>
              </span>
              <span>
                নিজের পকেট বাজার:{' '}
                <strong className="text-[#14201A]">
                  {formatTaka(hisab.ownBazar)}
                </strong>
              </span>
            </div>
          </div>
        )}

        {/* Member Table */}
        <div className="rounded-xl border border-[#E3E9E4] overflow-hidden">
          <table className="w-full table-fixed border-collapse text-left">
            <thead>
              <tr className="bg-[#063D27] text-[#FFFFFF] text-[11px] font-bold">
                <th className={`py-2.5 pl-3.5 pr-2 ${showCarryCol ? 'w-[24%]' : 'w-[28%]'}`}>
                  সদস্য
                </th>
                <th className="py-2.5 px-2 text-right w-[9%]">মিল</th>
                <th className="py-2.5 px-2 text-right w-[13%]">মিল খরচ</th>
                <th className="py-2.5 px-2 text-right w-[12%]">ফিক্সড ভাগ</th>
                <th className={`py-2.5 px-2 text-right ${showCarryCol ? 'w-[14%]' : 'w-[17%]'}`}>
                  জমা (+বাজার)
                </th>
                {showCarryCol && (
                  <th className="py-2.5 px-2 text-right w-[11%]">আগের বাকি</th>
                )}
                <th className={`py-2.5 pl-2 pr-3.5 text-right ${showCarryCol ? 'w-[17%]' : 'w-[21%]'}`}>
                  শেষ হিসাব
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E9E4] text-[12px]">
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={showCarryCol ? 7 : 6}
                    className="py-8 text-center text-[#5B6B62] font-medium"
                  >
                    এই মাসে কোনো সদস্যের হিসাব নেই।
                  </td>
                </tr>
              ) : (
                rows.map((row, idx) => {
                  const settlement = settlementsByMemberId?.get(row.memberId);
                  const ownExtras = row.ownBazarPaid + row.ownFixedPaid;
                  const stripeBg = idx % 2 === 1 ? 'bg-[#F7F8F5]/70' : 'bg-[#FFFFFF]';

                  return (
                    <tr key={row.memberId} className={stripeBg}>
                      <td className="py-2.5 pl-3.5 pr-2 align-middle">
                        <div className="font-bold text-[#14201A] leading-snug break-words">
                          {row.member.name}
                        </div>
                        {(row.member.role === 'manager' ||
                          row.member.isOffline ||
                          row.member.status === 'left') && (
                          <div className="mt-0.5 flex flex-wrap gap-1">
                            {row.member.role === 'manager' && (
                              <span className="rounded bg-[#FFF7ED] text-[#C2410C] px-1.5 py-0.5 text-[9px] font-bold leading-none">
                                ম্যানেজার
                              </span>
                            )}
                            {row.member.isOffline && (
                              <span className="rounded bg-[#E3E9E4] text-[#5B6B62] px-1.5 py-0.5 text-[9px] font-bold leading-none">
                                অফলাইন
                              </span>
                            )}
                            {row.member.status === 'left' && (
                              <span className="rounded bg-[#FFFBEB] text-[#B45309] px-1.5 py-0.5 text-[9px] font-bold leading-none">
                                ছেড়ে গেছেন
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-right font-semibold text-[#14201A] tabular-nums whitespace-nowrap align-middle">
                        {formatMealNumber(row.totalMeals)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-medium text-[#14201A] tabular-nums whitespace-nowrap align-middle">
                        {formatTaka(row.mealCost)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-medium text-[#14201A] tabular-nums whitespace-nowrap align-middle">
                        {formatTaka(row.fixedShare)}
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums align-middle">
                        <div className="font-semibold text-[#0B5D3B] whitespace-nowrap">
                          {formatTaka(row.totalCredit)}
                        </div>
                        {ownExtras > 0 && (
                          <div className="text-[9px] font-medium text-[#5B6B62] whitespace-nowrap">
                            +{formatTaka(ownExtras)} পকেট
                          </div>
                        )}
                      </td>
                      {showCarryCol && (
                        <td className="py-2.5 px-2 text-right font-semibold tabular-nums whitespace-nowrap align-middle">
                          <span
                            className={
                              row.carry > 0
                                ? 'text-[#0B5D3B]'
                                : row.carry < 0
                                  ? 'text-[#DC2626]'
                                  : 'text-[#5B6B62]'
                            }
                          >
                            {row.carry === 0 ? '—' : formatSignedTaka(row.carry)}
                          </span>
                        </td>
                      )}
                      <td className="py-2.5 pl-2 pr-3.5 text-right tabular-nums align-middle">
                        <div
                          className={`font-extrabold whitespace-nowrap ${
                            row.status === 'pabe'
                              ? 'text-[#0B5D3B]'
                              : row.status === 'dibe'
                                ? 'text-[#DC2626]'
                                : 'text-[#5B6B62]'
                          }`}
                        >
                          {formatBalanceLabel(row.balance, 'মিলেছে')}
                        </div>
                        {isClosedMonth && row.balance !== 0 && settlement && (
                          <div className="mt-0.5 text-[9px] font-semibold text-[#5B6B62] whitespace-nowrap">
                            {settlement === 'carry' ? 'পরের মাসে যাবে' : 'নগদে মিটেছে'}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ReportFooter pageNumber={pageNumber} totalPages={totalPages} />
    </div>
  );
};

export interface PersonalReportPageProps {
  messName: string;
  messArea?: string;
  monthRange: MessMonthRange;
  hisab: HisabComputationResult;
  row: MemberHisabRow;
  isClosedMonth: boolean;
  settlement: SettlementChoice | null;
  generatedDateLabel: string;
}

export const PersonalReportPage: React.FC<PersonalReportPageProps> = ({
  messName,
  messArea,
  monthRange,
  hisab,
  row,
  isClosedMonth,
  settlement,
  generatedDateLabel,
}) => {
  const rateDisplay = formatReportMealRateDisplay(hisab);

  return (
    <div className="report-light-surface w-[794px] bg-[#FFFFFF] text-[#14201A] flex flex-col border border-[#E3E9E4] overflow-hidden">
      <ReportHeader
        messName={messName}
        messArea={messArea}
        monthRange={monthRange}
        isClosedMonth={isClosedMonth}
        generatedDateLabel={generatedDateLabel}
        reportTitle="ব্যক্তিগত হিসাব রিপোর্ট"
      />

      <div className="px-7 py-6 space-y-5 flex-1">
        {/* Member Identity + Final Outcome Banner */}
        <div
          className={`rounded-2xl border-2 p-5 flex items-center justify-between gap-4 ${
            row.status === 'pabe'
              ? 'bg-[#EAF4EE] border-[#0B5D3B]/30'
              : row.status === 'dibe'
                ? 'bg-[#FEF2F2] border-[#DC2626]/30'
                : 'bg-[#F7F8F5] border-[#E3E9E4]'
          }`}
        >
          <div className="min-w-0">
            <div className="text-[12px] font-semibold text-[#5B6B62]">সদস্য</div>
            <div className="mt-0.5 text-[22px] font-extrabold text-[#14201A] leading-tight break-words">
              {row.member.name}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {row.member.role === 'manager' && (
                <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30 px-2.5 py-0.5 text-[11px] font-bold">
                  ম্যানেজার
                </span>
              )}
              {row.member.isOffline && (
                <span className="rounded-full bg-[#FFFFFF] text-[#5B6B62] border border-[#E3E9E4] px-2.5 py-0.5 text-[11px] font-bold">
                  অফলাইন
                </span>
              )}
              {row.member.status === 'left' && (
                <span className="rounded-full bg-[#FFFBEB] text-[#B45309] border border-[#D97706]/30 px-2.5 py-0.5 text-[11px] font-bold">
                  ছেড়ে গেছেন
                </span>
              )}
              {isClosedMonth && row.balance !== 0 && settlement && (
                <span className="rounded-full bg-[#FFFFFF] text-[#14201A] border border-[#E3E9E4] px-2.5 py-0.5 text-[11px] font-bold">
                  {settlement === 'carry' ? 'পরের মাসে যাবে' : 'নগদে মিটেছে'}
                </span>
              )}
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[12px] font-semibold text-[#5B6B62]">
              শেষ হিসাব
            </div>
            <div
              className={`mt-0.5 text-[28px] font-extrabold tabular-nums leading-tight ${
                row.status === 'pabe'
                  ? 'text-[#0B5D3B]'
                  : row.status === 'dibe'
                    ? 'text-[#DC2626]'
                    : 'text-[#5B6B62]'
              }`}
            >
              {formatBalanceLabel(row.balance, 'হিসাব মিলেছে')}
            </div>
          </div>
        </div>

        {/* Two-Column Cost & Credit Breakdown */}
        <div className="grid grid-cols-2 gap-4">
          {/* খরচ (Cost) */}
          <div className="rounded-2xl bg-[#FFFFFF] border border-[#E3E9E4] p-5 flex flex-col">
            <h2 className="text-[14px] font-bold text-[#14201A] pb-3 border-b border-[#E3E9E4]">
              খরচের হিসাব
            </h2>
            <div className="mt-3 space-y-2.5 text-[13px] flex-1">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold text-[#14201A]">মিল খরচ</div>
                  <div className="text-[11px] text-[#5B6B62] tabular-nums">
                    {formatMealNumber(row.ownMeals)} মিল × {rateDisplay}
                    {row.guestMeals > 0 &&
                      ` (+${formatMealNumber(row.guestMeals)} অতিথি)`}
                  </div>
                </div>
                <span className="font-bold text-[#14201A] tabular-nums whitespace-nowrap">
                  {formatTaka(row.mealCost)}
                </span>
              </div>

              {row.fixedBreakdown.length > 0 ? (
                <div className="pt-2 border-t border-[#E3E9E4]/70 space-y-2">
                  <div className="text-[11px] font-bold text-[#5B6B62]">
                    ফিক্সড খরচের ভাগ
                  </div>
                  {row.fixedBreakdown.map((item) => (
                    <div
                      key={item.costId}
                      className="flex items-center justify-between gap-2 text-[12px]"
                    >
                      <span className="text-[#14201A] font-medium break-words">
                        {item.title}
                      </span>
                      <span className="font-semibold text-[#14201A] tabular-nums whitespace-nowrap">
                        {formatTaka(item.share)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E3E9E4]/70">
                  <span className="text-[#5B6B62] font-medium">ফিক্সড ভাগ</span>
                  <span className="font-semibold text-[#14201A] tabular-nums">
                    {formatTaka(row.fixedShare)}
                  </span>
                </div>
              )}
            </div>

            <div className="mt-4 pt-3 border-t border-[#E3E9E4] flex items-center justify-between text-[14px] font-extrabold text-[#14201A] tabular-nums">
              <span>মোট খরচ</span>
              <span>{formatTaka(row.totalCost)}</span>
            </div>
          </div>

          {/* জমা ও পরিশোধ (Credit) */}
          <div className="rounded-2xl bg-[#FFFFFF] border border-[#E3E9E4] p-5 flex flex-col">
            <h2 className="text-[14px] font-bold text-[#14201A] pb-3 border-b border-[#E3E9E4]">
              জমা ও পরিশোধ
            </h2>
            <div className="mt-3 space-y-2.5 text-[13px] flex-1">
              <div className="flex items-center justify-between gap-3">
                <span className="font-medium text-[#14201A]">মাসে জমা টাকা</span>
                <span className="font-bold text-[#0B5D3B] tabular-nums whitespace-nowrap">
                  {formatTaka(row.deposits)}
                </span>
              </div>

              {row.ownBazarPaid > 0 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium text-[#14201A]">
                    নিজের পকেট থেকে বাজার
                  </span>
                  <span className="font-bold text-[#0B5D3B] tabular-nums whitespace-nowrap">
                    {formatTaka(row.ownBazarPaid)}
                  </span>
                </div>
              )}

              {row.ownFixedPaid > 0 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium text-[#14201A]">
                    নিজের পকেট থেকে ফিক্সড খরচ
                  </span>
                  <span className="font-bold text-[#0B5D3B] tabular-nums whitespace-nowrap">
                    {formatTaka(row.ownFixedPaid)}
                  </span>
                </div>
              )}

              {row.carry !== 0 && (
                <div className="pt-2.5 mt-2 border-t border-[#E3E9E4]/70 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-[#14201A]">
                      আগের মাসের বাকি
                    </div>
                    <div className="text-[11px] text-[#5B6B62]">
                      {row.carry > 0 ? 'আগের মাসে পাবে ছিল' : 'আগের মাসে দিবে ছিল'}
                    </div>
                  </div>
                  <span
                    className={`font-bold tabular-nums whitespace-nowrap ${
                      row.carry > 0 ? 'text-[#0B5D3B]' : 'text-[#DC2626]'
                    }`}
                  >
                    {formatSignedTaka(row.carry)}
                  </span>
                </div>
              )}
            </div>

            <div className="mt-4 pt-3 border-t border-[#E3E9E4] flex items-center justify-between text-[14px] font-extrabold text-[#0B5D3B] tabular-nums">
              <span>মোট জমা ও পরিশোধ</span>
              <span>{formatTaka(row.totalCredit)}</span>
            </div>
          </div>
        </div>

        {/* Clean Final Equation Box */}
        <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-5 py-3.5 flex items-center justify-between gap-4 text-[13px] tabular-nums">
          <div className="font-semibold text-[#5B6B62]">
            হিসাব: জমা {formatTaka(row.totalCredit)} − খরচ {formatTaka(row.totalCost)}
            {row.carry !== 0 &&
              ` ${row.carry > 0 ? '+' : '−'} আগের বাকি ${formatTaka(Math.abs(row.carry))}`}
          </div>
          <div
            className={`text-[15px] font-extrabold whitespace-nowrap ${
              row.status === 'pabe'
                ? 'text-[#0B5D3B]'
                : row.status === 'dibe'
                  ? 'text-[#DC2626]'
                  : 'text-[#5B6B62]'
            }`}
          >
            = {formatBalanceLabel(row.balance, 'হিসাব মিলেছে')}
          </div>
        </div>
      </div>

      <ReportFooter />
    </div>
  );
};

export interface BazarReportPageProps {
  messName: string;
  messArea?: string;
  monthRange: MessMonthRange;
  isClosedMonth: boolean;
  data: BazarReportData;
  memberNameById: ReadonlyMap<string, string>;
  generatedDateLabel: string;
  rowsSubset?: BazarFlatRow[];
  isContinuationPage?: boolean;
  pageNumber?: number;
  totalPages?: number;
}

export const BazarReportPage: React.FC<BazarReportPageProps> = ({
  messName,
  messArea,
  monthRange,
  isClosedMonth,
  data,
  memberNameById,
  generatedDateLabel,
  rowsSubset,
  isContinuationPage = false,
  pageNumber,
  totalPages,
}) => {
  const flatRows: BazarFlatRow[] =
    rowsSubset ??
    data.groups.flatMap((g) =>
      g.entries.map((entry, idx) => ({
        date: g.date,
        isFirstOfDate: idx === 0,
        dayTotal: g.dayTotal,
        entry,
      }))
    );

  return (
    <div className="report-light-surface w-[794px] bg-[#FFFFFF] text-[#14201A] flex flex-col border border-[#E3E9E4] overflow-hidden">
      <ReportHeader
        messName={messName}
        messArea={messArea}
        monthRange={monthRange}
        isClosedMonth={isClosedMonth}
        generatedDateLabel={generatedDateLabel}
        reportTitle="মাসের বাজার রিপোর্ট"
        compact={isContinuationPage}
        pageNumber={pageNumber}
        totalPages={totalPages}
      />

      <div className="px-7 py-5 space-y-4 flex-1">
        {!isContinuationPage && (
          <div className="grid grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/25 p-3">
              <div className="text-[11px] font-bold text-[#0B5D3B]">
                মোট অনুমোদিত বাজার
              </div>
              <div className="mt-1 text-[18px] font-extrabold text-[#0B5D3B] tabular-nums">
                {formatTaka(data.totalAmount)}
              </div>
            </div>
            <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3">
              <div className="text-[11px] font-semibold text-[#5B6B62]">
                ফান্ড থেকে
              </div>
              <div className="mt-1 text-[18px] font-extrabold text-[#14201A] tabular-nums">
                {formatTaka(data.fundTotal)}
              </div>
            </div>
            <div className="rounded-xl bg-[#FFF7ED] border border-[#F97316]/25 p-3">
              <div className="text-[11px] font-semibold text-[#C2410C]">
                নিজের পকেট
              </div>
              <div className="mt-1 text-[18px] font-extrabold text-[#C2410C] tabular-nums">
                {formatTaka(data.ownTotal)}
              </div>
            </div>
            <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3">
              <div className="text-[11px] font-semibold text-[#5B6B62]">
                মোট এন্ট্রি
              </div>
              <div className="mt-1 text-[18px] font-extrabold text-[#14201A] tabular-nums">
                {data.entryCount} টি
              </div>
            </div>
          </div>
        )}

        <div className="rounded-xl border border-[#E3E9E4] overflow-hidden">
          <table className="w-full table-fixed border-collapse text-left">
            <thead>
              <tr className="bg-[#063D27] text-[#FFFFFF] text-[11px] font-bold">
                <th className="py-2.5 pl-3.5 pr-2 w-[17%]">তারিখ</th>
                <th className="py-2.5 px-2 w-[38%]">বিবরণ</th>
                <th className="py-2.5 px-2 w-[18%]">বাজারকারী</th>
                <th className="py-2.5 px-2 w-[13%]">উৎস</th>
                <th className="py-2.5 pl-2 pr-3.5 text-right w-[14%]">টাকা</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E9E4] text-[12px]">
              {flatRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-8 text-center text-[#5B6B62] font-medium"
                  >
                    এই মাসে কোনো অনুমোদিত বাজার নেই।
                  </td>
                </tr>
              ) : (
                flatRows.map((item, idx) => {
                  const buyerName =
                    memberNameById.get(item.entry.memberId) ?? 'সদস্য';
                  const stripeBg = idx % 2 === 1 ? 'bg-[#F7F8F5]/70' : 'bg-[#FFFFFF]';
                  return (
                    <tr key={item.entry.id} className={stripeBg}>
                      <td className="py-2.5 pl-3.5 pr-2 font-semibold text-[#14201A] tabular-nums whitespace-nowrap align-middle">
                        {item.isFirstOfDate ? formatDisplayDate(item.date) : ''}
                      </td>
                      <td className="py-2.5 px-2 text-[#14201A] font-medium break-words align-middle">
                        {item.entry.items || 'বাজার'}
                      </td>
                      <td className="py-2.5 px-2 text-[#5B6B62] font-semibold break-words align-middle">
                        {buyerName}
                      </td>
                      <td className="py-2.5 px-2 align-middle">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                            item.entry.source === 'fund'
                              ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                              : 'bg-[#FFF7ED] text-[#C2410C]'
                          }`}
                        >
                          {item.entry.source === 'fund' ? 'ফান্ড' : 'নিজের পকেট'}
                        </span>
                      </td>
                      <td className="py-2.5 pl-2 pr-3.5 text-right font-bold text-[#14201A] tabular-nums whitespace-nowrap align-middle">
                        {formatTaka(item.entry.amount)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ReportFooter pageNumber={pageNumber} totalPages={totalPages} />
    </div>
  );
};
