import React, { useEffect, useState } from 'react';
import { Building2, CheckCircle2, ShieldCheck, Utensils } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import {
  getMessBadgeLabel,
  type MessPerformanceReport,
} from '../lib/performanceReportEngine';
import { fetchMessPerformanceReport } from '../lib/performanceReportService';

interface MessPerformanceCardProps {
  messId: string;
  messName?: string;
}

export const MessPerformanceCard: React.FC<MessPerformanceCardProps> = ({
  messId,
  messName,
}) => {
  const { lang, bi } = usePreferences();
  const [report, setReport] = useState<MessPerformanceReport | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!messId) {
      setLoaded(true);
      return;
    }
    let active = true;
    fetchMessPerformanceReport(messId)
      .then((res) => {
        if (active) setReport(res);
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [messId]);

  if (!loaded) return null;

  return (
    <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
          <ShieldCheck className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
          <span>
            {bi('মেস পারফরম্যান্স রিপোর্ট', 'Mess Performance Report')}
          </span>
        </div>
        <span className="rounded-md bg-[#EAF4EE] dark:bg-[#143023] text-[#0B5D3B] dark:text-[#6EE7B7] px-2 py-0.5 text-[10px] font-bold">
          {report
            ? getMessBadgeLabel(report.badgeKey, lang)
            : bi('নতুন মেস — আগের রেকর্ড নেই', 'New mess — no history yet')}
        </span>
      </div>

      {!report || (report.closedMonthsCount === 0 && report.foodRatingCount === 0 && report.totalMonthsTracked === 0) ? (
        <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
          {bi(
            `${messName ? `${messName}-এর ` : ''}কোনো বন্ধ মাস বা খাবারের রেটিং রেকর্ড এখনো তৈরি হয়নি।`,
            `No closed months or meal rating aggregates are recorded for ${messName || 'this mess'} yet.`
          )}
        </p>
      ) : (
        <div className="grid grid-cols-3 gap-2 tabular-nums">
          <div className="rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-2.5">
            <div className="text-[10px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
              <Utensils className="w-3 h-3 text-[#F97316]" />
              <span>{bi('খাবার মতামত', 'Food rating')}</span>
            </div>
            <div className="text-sm font-extrabold text-[#14201A] dark:text-[#F0F5F2] mt-0.5">
              {report.foodRatingAvg !== null ? `${report.foodRatingAvg}/5` : '—'}
            </div>
            <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
              {bi(`${report.foodRatingCount}টি মতামত`, `${report.foodRatingCount} votes`)}
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-2.5">
            <div className="text-[10px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3 text-[#0B5D3B]" />
              <span>{bi('হিসাব স্বচ্ছতা', 'Hisab clarity')}</span>
            </div>
            <div className="text-sm font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] mt-0.5">
              {report.hisabClarityPct !== null ? `${report.hisabClarityPct}%` : '—'}
            </div>
            <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
              {bi(
                `${report.closedMonthsCount}/${report.totalMonthsTracked} মাস বন্ধ`,
                `${report.closedMonthsCount}/${report.totalMonthsTracked} closed`
              )}
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-2.5">
            <div className="text-[10px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
              <Building2 className="w-3 h-3 text-[#5B6B62]" />
              <span>{bi('ম্যানেজার রেকর্ড', 'Manager record')}</span>
            </div>
            <div className="text-sm font-extrabold text-[#14201A] dark:text-[#F0F5F2] mt-0.5">
              {report.managerMonthsCount} {bi('মাস', 'mo')}
            </div>
            <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
              {bi(`${report.activeMembersCount} সদস্য`, `${report.activeMembersCount} active`)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
