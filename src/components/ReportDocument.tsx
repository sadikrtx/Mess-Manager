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
import { bi, type AppLang } from '../lib/i18n';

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
  lang?: AppLang;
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
  lang = 'bn',
}) => {
  const statusLabel = isClosedMonth
    ? bi(lang, 'বন্ধ মাস', 'Closed month')
    : bi(lang, 'খোলা মাস', 'Open month');
  const rangeSpan = formatMonthRangeSpan(monthRange);
  const pageText = bi(
    lang,
    `পৃষ্ঠা ${pageNumber} / ${totalPages}`,
    `Page ${pageNumber} / ${totalPages}`
  );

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
            {pageText}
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
              {pageText}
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
            {bi(lang, 'তৈরি:', 'Generated:')} {generatedDateLabel}
          </div>
        </div>
      </div>
    </div>
  );
};

const ReportFooter: React.FC<{
  pageNumber?: number;
  totalPages?: number;
  lang?: AppLang;
}> = ({ pageNumber, totalPages, lang = 'bn' }) => (
  <div className="mt-auto bg-[#F7F8F5] border-t border-[#E3E9E4] px-7 py-3.5 flex items-center justify-between gap-4 text-[12px]">
    <div className="flex items-center gap-2 text-[#14201A] font-bold">
      <span className="inline-block w-2 h-2 rounded-full bg-[#0B5D3B]" />
      <span>{bi(lang, 'Mess Manager অ্যাপে তৈরি', 'Generated with Mess Manager')}</span>
      <span className="text-[#CBD5CF]">·</span>
      <span className="text-[#5B6B62] font-semibold">
        {bi(lang, 'মেসের হিসাব, ঝামেলা শেষ।', 'Mess accounts, zero hassle.')}
      </span>
    </div>
    {pageNumber && totalPages && totalPages > 1 && (
      <span className="text-[#5B6B62] font-semibold tabular-nums">
        {bi(lang, `পৃষ্ঠা ${pageNumber} / ${totalPages}`, `Page ${pageNumber} / ${totalPages}`)}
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
  lang?: AppLang;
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
  lang = 'bn',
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
        reportTitle={bi(lang, 'মাসের হিসাব রিপোর্ট', 'Monthly Hisab Report')}
        compact={isContinuationPage}
        pageNumber={pageNumber}
        totalPages={totalPages}
        lang={lang}
      />

      <div className="px-7 py-5 space-y-5 flex-1">
        {/* Summary Block (Page 1 & full PNG) */}
        {!isContinuationPage && (
          <div className="space-y-3">
            <div className="grid grid-cols-5 gap-2.5">
              {/* মোট বাজার */}
              <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3">
                <div className="text-[11px] font-semibold text-[#5B6B62]">
                  {bi(lang, 'মোট বাজার', 'Total Bazar')}
                </div>
                <div className="mt-1 text-[17px] font-extrabold text-[#14201A] tabular-nums leading-tight">
                  {formatTaka(hisab.totalBazar)}
                </div>
                <div className="mt-1 text-[10px] font-medium text-[#5B6B62] tabular-nums">
                  {bi(lang, 'ফান্ড', 'Fund')} {formatTaka(hisab.fundBazar)}
                </div>
              </div>

              {/* মোট মিল */}
              <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3">
                <div className="text-[11px] font-semibold text-[#5B6B62]">
                  {bi(lang, 'মোট মিল', 'Total meals')}
                </div>
                <div className="mt-1 text-[17px] font-extrabold text-[#14201A] tabular-nums leading-tight">
                  {formatMealNumber(hisab.totalMeals)}
                </div>
                <div className="mt-1 text-[10px] font-medium text-[#5B6B62] tabular-nums">
                  {bi(lang, `সদস্য ${hisab.members.length} জন`, `${hisab.members.length} members`)}
                </div>
              </div>

              {/* মিল রেট (highlighted) */}
              <div className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/25 p-3">
                <div className="text-[11px] font-bold text-[#0B5D3B]">
                  {bi(lang, 'মিল রেট', 'Meal rate')}
                </div>
                <div className="mt-1 text-[18px] font-extrabold text-[#0B5D3B] tabular-nums leading-tight">
                  {rateDisplay}
                </div>
                <div className="mt-1 text-[10px] font-semibold text-[#063D27]/80">
                  {bi(lang, 'মোট বাজার ÷ মোট মিল', 'Total Bazar ÷ Meals')}
                </div>
              </div>

              {/* ফিক্সড খরচ মোট */}
              <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3">
                <div className="text-[11px] font-semibold text-[#5B6B62]">
                  {bi(lang, 'ফিক্সড খরচ মোট', 'Fixed costs')}
                </div>
                <div className="mt-1 text-[17px] font-extrabold text-[#14201A] tabular-nums leading-tight">
                  {formatTaka(hisab.monthFixedCostsTotal)}
                </div>
                <div className="mt-1 text-[10px] font-medium text-[#5B6B62] tabular-nums">
                  {bi(lang, 'মাসে জমা', 'Deposits')} {formatTaka(hisab.monthDeposits)}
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
                  {bi(lang, 'ফান্ড ব্যালান্স', 'Fund balance')}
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
                  {bi(lang, 'মোট পাবে', 'Total due +')} {formatTaka(hisab.totalPabe)}
                </div>
              </div>
            </div>

            {/* Compact Totals Strip */}
            <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-4 py-2 flex items-center justify-between text-[12px] font-semibold text-[#5B6B62] tabular-nums">
              <span>
                {bi(lang, 'মোট দিবে:', 'Total to pay:')}{' '}
                <strong className="text-[#DC2626]">
                  {formatTaka(hisab.totalDibe)}
                </strong>
              </span>
              <span>
                {bi(lang, 'মোট পাবে:', 'Total to get:')}{' '}
                <strong className="text-[#0B5D3B]">
                  {formatTaka(hisab.totalPabe)}
                </strong>
              </span>
              <span>
                {bi(lang, 'নিজের পকেট বাজার:', 'Own-pocket Bazar:')}{' '}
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
                  {bi(lang, 'সদস্য', 'Member')}
                </th>
                <th className="py-2.5 px-2 text-right w-[9%]">
                  {bi(lang, 'মিল', 'Meals')}
                </th>
                <th className="py-2.5 px-2 text-right w-[13%]">
                  {bi(lang, 'মিল খরচ', 'Meal cost')}
                </th>
                <th className="py-2.5 px-2 text-right w-[12%]">
                  {bi(lang, 'ফিক্সড ভাগ', 'Fixed share')}
                </th>
                <th className="py-2.5 px-2 text-right w-[10%]">
                  {bi(lang, 'জরিমানা', 'Fine')}
                </th>
                <th className={`py-2.5 px-2 text-right ${showCarryCol ? 'w-[14%]' : 'w-[17%]'}`}>
                  {bi(lang, 'জমা (+বাজার)', 'Deposit (+Bazar)')}
                </th>
                {showCarryCol && (
                  <th className="py-2.5 px-2 text-right w-[11%]">
                    {bi(lang, 'আগের বাকি', 'Carry fwd')}
                  </th>
                )}
                <th className={`py-2.5 pl-2 pr-3.5 text-right ${showCarryCol ? 'w-[17%]' : 'w-[21%]'}`}>
                  {bi(lang, 'শেষ হিসাব', 'Final balance')}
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
                    {bi(lang, 'এই মাসে কোনো সদস্যের হিসাব নেই।', 'No member records for this month.')}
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
                                {bi(lang, 'ম্যানেজার', 'Manager')}
                              </span>
                            )}
                            {row.member.isOffline && (
                              <span className="rounded bg-[#E3E9E4] text-[#5B6B62] px-1.5 py-0.5 text-[9px] font-bold leading-none">
                                {bi(lang, 'অফলাইন', 'Offline')}
                              </span>
                            )}
                            {row.member.status === 'left' && (
                              <span className="rounded bg-[#FFFBEB] text-[#B45309] px-1.5 py-0.5 text-[9px] font-bold leading-none">
                                {bi(lang, 'ছেড়ে গেছেন', 'Left')}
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
                      <td className="py-2.5 px-2 text-right font-medium text-[#DC2626] tabular-nums whitespace-nowrap align-middle">
                        {row.fineTotal > 0 ? formatTaka(row.fineTotal) : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums align-middle">
                        <div className="font-semibold text-[#0B5D3B] whitespace-nowrap">
                          {formatTaka(row.totalCredit)}
                        </div>
                        {ownExtras > 0 && (
                          <div className="text-[9px] font-medium text-[#5B6B62] whitespace-nowrap">
                            +{formatTaka(ownExtras)} {bi(lang, 'পকেট', 'pocket')}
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
                          {formatBalanceLabel(row.balance, 'মিলেছে', lang)}
                        </div>
                        {isClosedMonth && row.balance !== 0 && settlement && (
                          <div className="mt-0.5 text-[9px] font-semibold text-[#5B6B62] whitespace-nowrap">
                            {settlement === 'carry'
                              ? bi(lang, 'পরের মাসে যাবে', 'Carried forward')
                              : bi(lang, 'নগদে মিটেছে', 'Settled in cash')}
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

      <ReportFooter pageNumber={pageNumber} totalPages={totalPages} lang={lang} />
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
  lang?: AppLang;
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
  lang = 'bn',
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
        reportTitle={bi(lang, 'ব্যক্তিগত হিসাব রিপোর্ট', 'Personal Hisab Report')}
        lang={lang}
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
            <div className="text-[12px] font-semibold text-[#5B6B62]">
              {bi(lang, 'সদস্য', 'Member')}
            </div>
            <div className="mt-0.5 text-[22px] font-extrabold text-[#14201A] leading-tight break-words">
              {row.member.name}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {row.member.role === 'manager' && (
                <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30 px-2.5 py-0.5 text-[11px] font-bold">
                  {bi(lang, 'ম্যানেজার', 'Manager')}
                </span>
              )}
              {row.member.isOffline && (
                <span className="rounded-full bg-[#FFFFFF] text-[#5B6B62] border border-[#E3E9E4] px-2.5 py-0.5 text-[11px] font-bold">
                  {bi(lang, 'অফলাইন', 'Offline')}
                </span>
              )}
              {row.member.status === 'left' && (
                <span className="rounded-full bg-[#FFFBEB] text-[#B45309] border border-[#D97706]/30 px-2.5 py-0.5 text-[11px] font-bold">
                  {bi(lang, 'ছেড়ে গেছেন', 'Left')}
                </span>
              )}
              {isClosedMonth && row.balance !== 0 && settlement && (
                <span className="rounded-full bg-[#FFFFFF] text-[#14201A] border border-[#E3E9E4] px-2.5 py-0.5 text-[11px] font-bold">
                  {settlement === 'carry'
                    ? bi(lang, 'পরের মাসে যাবে', 'Carried forward')
                    : bi(lang, 'নগদে মিটেছে', 'Settled in cash')}
                </span>
              )}
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[12px] font-semibold text-[#5B6B62]">
              {bi(lang, 'শেষ হিসাব', 'Final balance')}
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
              {formatBalanceLabel(row.balance, 'হিসাব মিলেছে', lang)}
            </div>
          </div>
        </div>

        {/* Two-Column Cost & Credit Breakdown */}
        <div className="grid grid-cols-2 gap-4">
          {/* খরচ (Cost) */}
          <div className="rounded-2xl bg-[#FFFFFF] border border-[#E3E9E4] p-5 flex flex-col">
            <h2 className="text-[14px] font-bold text-[#14201A] pb-3 border-b border-[#E3E9E4]">
              {bi(lang, 'খরচের হিসাব', 'Expenses')}
            </h2>
            <div className="mt-3 space-y-2.5 text-[13px] flex-1">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold text-[#14201A]">
                    {bi(lang, 'মিল খরচ', 'Meal cost')}
                  </div>
                  <div className="text-[11px] text-[#5B6B62] tabular-nums">
                    {formatMealNumber(row.ownMeals)} {bi(lang, 'মিল', 'meals')} × {rateDisplay}
                    {row.guestMeals > 0 &&
                      ` (+${formatMealNumber(row.guestMeals)} ${bi(lang, 'অতিথি', 'guest')})`}
                  </div>
                </div>
                <span className="font-bold text-[#14201A] tabular-nums whitespace-nowrap">
                  {formatTaka(row.mealCost)}
                </span>
              </div>

              {row.fixedBreakdown.length > 0 ? (
                <div className="pt-2 border-t border-[#E3E9E4]/70 space-y-2">
                  <div className="text-[11px] font-bold text-[#5B6B62]">
                    {bi(lang, 'ফিক্সড খরচের ভাগ', 'Fixed cost breakdown')}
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
                  <span className="text-[#5B6B62] font-medium">
                    {bi(lang, 'ফিক্সড ভাগ', 'Fixed share')}
                  </span>
                  <span className="font-semibold text-[#14201A] tabular-nums">
                    {formatTaka(row.fixedShare)}
                  </span>
                </div>
              )}
            </div>

            {row.fineTotal > 0 && (
              <div className="mt-3 flex items-center justify-between gap-2 text-[13px]">
                <span className="font-medium text-[#14201A]">
                  {bi(lang, 'জরিমানা', 'Fine')}
                </span>
                <span className="font-bold text-[#DC2626] tabular-nums">
                  {formatTaka(row.fineTotal)}
                </span>
              </div>
            )}
            <div className="mt-4 pt-3 border-t border-[#E3E9E4] flex items-center justify-between text-[14px] font-extrabold text-[#14201A] tabular-nums">
              <span>{bi(lang, 'মোট খরচ', 'Total cost')}</span>
              <span>{formatTaka(row.totalCost)}</span>
            </div>
          </div>

          {/* জমা ও পরিশোধ (Credit) */}
          <div className="rounded-2xl bg-[#FFFFFF] border border-[#E3E9E4] p-5 flex flex-col">
            <h2 className="text-[14px] font-bold text-[#14201A] pb-3 border-b border-[#E3E9E4]">
              {bi(lang, 'জমা ও পরিশোধ', 'Deposits & credits')}
            </h2>
            <div className="mt-3 space-y-2.5 text-[13px] flex-1">
              <div className="flex items-center justify-between gap-3">
                <span className="font-medium text-[#14201A]">
                  {bi(lang, 'মাসে জমা টাকা', 'Monthly deposits')}
                </span>
                <span className="font-bold text-[#0B5D3B] tabular-nums whitespace-nowrap">
                  {formatTaka(row.deposits)}
                </span>
              </div>

              {row.ownBazarPaid > 0 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium text-[#14201A]">
                    {bi(lang, 'নিজের পকেট থেকে বাজার', 'Own-pocket Bazar')}
                  </span>
                  <span className="font-bold text-[#0B5D3B] tabular-nums whitespace-nowrap">
                    {formatTaka(row.ownBazarPaid)}
                  </span>
                </div>
              )}

              {row.ownFixedPaid > 0 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium text-[#14201A]">
                    {bi(lang, 'নিজের পকেট থেকে ফিক্সড খরচ', 'Own-pocket fixed cost')}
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
                      {bi(lang, 'আগের মাসের বাকি', 'Previous month carry')}
                    </div>
                    <div className="text-[11px] text-[#5B6B62]">
                      {row.carry > 0
                        ? bi(lang, 'আগের মাসে পাবে ছিল', 'Credit carried from last month')
                        : bi(lang, 'আগের মাসে দিবে ছিল', 'Due carried from last month')}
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
              <span>{bi(lang, 'মোট জমা ও পরিশোধ', 'Total credit')}</span>
              <span>{formatTaka(row.totalCredit)}</span>
            </div>
          </div>
        </div>

        {/* Clean Final Equation Box */}
        <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-5 py-3.5 flex items-center justify-between gap-4 text-[13px] tabular-nums">
          <div className="font-semibold text-[#5B6B62]">
            {bi(lang, 'হিসাব:', 'Math:')} {bi(lang, 'জমা', 'Credit')} {formatTaka(row.totalCredit)} −{' '}
            {bi(lang, 'খরচ', 'Cost')} {formatTaka(row.totalCost)}
            {row.carry !== 0 &&
              ` ${row.carry > 0 ? '+' : '−'} ${bi(lang, 'আগের বাকি', 'Carry')} ${formatTaka(Math.abs(row.carry))}`}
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
            = {formatBalanceLabel(row.balance, 'হিসাব মিলেছে', lang)}
          </div>
        </div>
      </div>

      <ReportFooter lang={lang} />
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
  lang?: AppLang;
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
  lang = 'bn',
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
        reportTitle={bi(lang, 'মাসের বাজার রিপোর্ট', 'Monthly Bazar Report')}
        compact={isContinuationPage}
        pageNumber={pageNumber}
        totalPages={totalPages}
        lang={lang}
      />

      <div className="px-7 py-5 space-y-4 flex-1">
        {!isContinuationPage && (
          <div className="grid grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/25 p-3">
              <div className="text-[11px] font-bold text-[#0B5D3B]">
                {bi(lang, 'মোট অনুমোদিত বাজার', 'Approved Bazar')}
              </div>
              <div className="mt-1 text-[18px] font-extrabold text-[#0B5D3B] tabular-nums">
                {formatTaka(data.totalAmount)}
              </div>
            </div>
            <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3">
              <div className="text-[11px] font-semibold text-[#5B6B62]">
                {bi(lang, 'ফান্ড থেকে', 'From Fund')}
              </div>
              <div className="mt-1 text-[18px] font-extrabold text-[#14201A] tabular-nums">
                {formatTaka(data.fundTotal)}
              </div>
            </div>
            <div className="rounded-xl bg-[#FFF7ED] border border-[#F97316]/25 p-3">
              <div className="text-[11px] font-semibold text-[#C2410C]">
                {bi(lang, 'নিজের পকেট', 'Own pocket')}
              </div>
              <div className="mt-1 text-[18px] font-extrabold text-[#C2410C] tabular-nums">
                {formatTaka(data.ownTotal)}
              </div>
            </div>
            <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3">
              <div className="text-[11px] font-semibold text-[#5B6B62]">
                {bi(lang, 'মোট এন্ট্রি', 'Total entries')}
              </div>
              <div className="mt-1 text-[18px] font-extrabold text-[#14201A] tabular-nums">
                {data.entryCount} {bi(lang, 'টি', '')}
              </div>
            </div>
          </div>
        )}

        <div className="rounded-xl border border-[#E3E9E4] overflow-hidden">
          <table className="w-full table-fixed border-collapse text-left">
            <thead>
              <tr className="bg-[#063D27] text-[#FFFFFF] text-[11px] font-bold">
                <th className="py-2.5 pl-3.5 pr-2 w-[17%]">
                  {bi(lang, 'তারিখ', 'Date')}
                </th>
                <th className="py-2.5 px-2 w-[38%]">
                  {bi(lang, 'বিবরণ', 'Items')}
                </th>
                <th className="py-2.5 px-2 w-[18%]">
                  {bi(lang, 'বাজারকারী', 'Shopper')}
                </th>
                <th className="py-2.5 px-2 w-[13%]">
                  {bi(lang, 'উৎস', 'Source')}
                </th>
                <th className="py-2.5 pl-2 pr-3.5 text-right w-[14%]">
                  {bi(lang, 'টাকা', 'Amount')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E9E4] text-[12px]">
              {flatRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-8 text-center text-[#5B6B62] font-medium"
                  >
                    {bi(lang, 'এই মাসে কোনো অনুমোদিত বাজার নেই।', 'No approved bazar entries this month.')}
                  </td>
                </tr>
              ) : (
                flatRows.map((item, idx) => {
                  const buyerName =
                    memberNameById.get(item.entry.memberId) ?? bi(lang, 'সদস্য', 'Member');
                  const stripeBg = idx % 2 === 1 ? 'bg-[#F7F8F5]/70' : 'bg-[#FFFFFF]';
                  return (
                    <tr key={item.entry.id} className={stripeBg}>
                      <td className="py-2.5 pl-3.5 pr-2 font-semibold text-[#14201A] tabular-nums whitespace-nowrap align-middle">
                        {item.isFirstOfDate ? formatDisplayDate(item.date, lang) : ''}
                      </td>
                      <td className="py-2.5 px-2 text-[#14201A] font-medium break-words align-middle">
                        {item.entry.items || bi(lang, 'বাজার', 'Bazar')}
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
                          {item.entry.source === 'fund'
                            ? bi(lang, 'ফান্ড', 'Fund')
                            : bi(lang, 'নিজের পকেট', 'Own pocket')}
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

      <ReportFooter pageNumber={pageNumber} totalPages={totalPages} lang={lang} />
    </div>
  );
};
