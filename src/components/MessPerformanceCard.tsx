import React, { useEffect, useState } from 'react';
import {
  BadgeCheck,
  BedDouble,
  Building2,
  CheckCircle2,
  Clock,
  Lock,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Users,
  Utensils,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import {
  getMessBadgeLabel,
  type MessPerformanceReport,
} from '../lib/performanceReportEngine';
import { fetchMessPerformanceReport } from '../lib/performanceReportService';
import { PerformanceScoreRing } from './PerformanceScoreRing';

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

  const extra = report?.extra;
  const isNewMess =
    !report ||
    (report.closedMonthsCount === 0 &&
      report.foodRatingCount === 0 &&
      report.totalMonthsTracked === 0);

  return (
    <section className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft overflow-hidden">
      {/* Matching Hero Header */}
      <div className="p-4 bg-gradient-to-br from-[#0B5D3B] via-[#094D31] to-[#063D27] text-white space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <ShieldCheck className="w-4 h-4 text-[#FDBA74] shrink-0" />
              <span className="text-sm font-extrabold truncate">
                {bi('মেস পারফরম্যান্স রিপোর্ট', 'Mess Performance Report')}
              </span>
              {extra?.verified && (
                <span className="inline-flex items-center gap-0.5 rounded-md bg-white/20 px-1.5 py-0.5 text-[10px] font-bold">
                  <BadgeCheck className="w-3 h-3 text-[#FDBA74]" />
                  {bi('যাচাইকৃত', 'Verified')}
                </span>
              )}
            </div>
            {(messName || report?.messName) && (
              <p className="text-[11px] text-white/80 truncate">
                {report?.messName || messName}
                {report?.area ? ` · ${report.area}` : ''}
              </p>
            )}
          </div>
          <span className="rounded-md bg-white/15 border border-white/25 px-2 py-0.5 text-[10px] font-bold shrink-0">
            {report
              ? getMessBadgeLabel(report.badgeKey, lang)
              : bi('নতুন মেস', 'New mess')}
          </span>
        </div>
        <p className="text-[10px] text-white/75 flex items-center gap-1">
          <Lock className="w-3 h-3 shrink-0" />
          <span>
            {bi(
              'কেবল সমষ্টিগত আসল রেকর্ড — কোনো ব্যক্তিগত তথ্য বা ফোন এখানে দেখানো হয় না।',
              'Aggregate factual records only — zero private member data or phone numbers.'
            )}
          </span>
        </p>
      </div>

      {isNewMess ? (
        <div className="p-4 text-center space-y-1">
          <p className="text-xs font-bold text-[#14201A] dark:text-[#F0F5F2]">
            {bi('নতুন মেস — আগের রেকর্ড নেই', 'New mess — no history yet')}
          </p>
          <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
            {bi(
              `${messName ? `${messName}-এর ` : ''}মাসিক হিসাব বন্ধ ও খাবারের মতামত যোগ হলে এখানে স্বয়ংক্রিয়ভাবে দেখাবে।`,
              `Closed months and meal feedback aggregates for ${messName || 'this mess'} will appear here automatically.`
            )}
          </p>
        </div>
      ) : (
        <div className="p-4 space-y-3">
          {/* Hisab Clarity Ring + Summary */}
          <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 flex items-center gap-3.5">
            <PerformanceScoreRing
              value={report.hisabClarityPct}
              size={74}
              strokeWidth={7}
              label={bi('স্বচ্ছতা', 'Clarity')}
            />
            <div className="min-w-0 flex-1 space-y-1 text-xs">
              <div className="font-extrabold text-[#14201A] dark:text-[#F0F5F2] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                <span>{bi('হিসাব স্বচ্ছতা ও ম্যানেজার রেকর্ড', 'Hisab clarity & manager record')}</span>
              </div>
              <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums">
                {bi(
                  `${report.closedMonthsCount}/${report.totalMonthsTracked} মাস সময়মতো বন্ধ · ${report.completedExitsCount}টি প্রস্থান নিষ্পত্তি`,
                  `${report.closedMonthsCount}/${report.totalMonthsTracked} months closed · ${report.completedExitsCount} exits settled`
                )}
              </p>
            </div>
          </div>

          {/* 2-Column Stat Tiles */}
          <div className="grid grid-cols-2 gap-2.5 tabular-nums">
            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3 space-y-0.5">
              <div className="text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                <span>{bi('মেসের বয়স', 'Mess age')}</span>
              </div>
              <div className="text-base font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                {extra?.messAgeMonths ?? report.totalMonthsTracked} {bi('মাস', 'mo')}
              </div>
              <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                <Users className="w-3 h-3" />
                <span>{bi(`${report.activeMembersCount} সক্রিয় সদস্য`, `${report.activeMembersCount} active`)}</span>
              </div>
            </div>

            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3 space-y-0.5">
              <div className="text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                <Utensils className="w-3.5 h-3.5 text-[#F97316]" />
                <span>{bi('খাবার মতামত', 'Food rating')}</span>
              </div>
              <div className="text-base font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                {report.foodRatingAvg !== null ? `${report.foodRatingAvg}/5` : '—'}
              </div>
              <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                {bi(`${report.foodRatingCount}টি মতামত`, `${report.foodRatingCount} votes`)}
              </div>
            </div>

            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3 space-y-0.5">
              <div className="text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                {extra?.mealRateTrend === 'down' ? (
                  <TrendingDown className="w-3.5 h-3.5 text-[#0B5D3B]" />
                ) : (
                  <TrendingUp className="w-3.5 h-3.5 text-[#F97316]" />
                )}
                <span>{bi('গড় মিল রেট', 'Avg meal rate')}</span>
              </div>
              <div className="text-base font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                {extra?.avgMealRate != null ? `৳${extra.avgMealRate}` : '—'}
              </div>
              <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                {extra?.mealRateTrend === 'down'
                  ? bi('আগের তুলনায় কম', 'Lower than before')
                  : extra?.mealRateTrend === 'up'
                    ? bi('আগের তুলনায় বেশি', 'Higher than before')
                    : extra?.mealRateTrend === 'stable'
                      ? bi('স্থিতিশীল রেট', 'Stable rate')
                      : bi('হিসাব সংরক্ষিত', 'Tracked record')}
              </div>
            </div>

            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3 space-y-0.5">
              <div className="text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1">
                <BedDouble className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                <span>{bi('সিট ও রুম স্বচ্ছতা', 'Seat/room honesty')}</span>
              </div>
              <div className="text-base font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                {extra?.totalBeds != null
                  ? `${report.activeMembersCount}/${extra.totalBeds}`
                  : bi(`${report.managerMonthsCount} মাস`, `${report.managerMonthsCount} mo`)}
              </div>
              <div className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                {extra?.seatRoomHonest === true
                  ? bi('ধারণক্ষমতার মধ্যে', 'Within capacity')
                  : extra?.seatRoomHonest === false
                    ? bi('সিট পূর্ণ/অতিরিক্ত', 'At/over capacity')
                    : (
                      <span className="inline-flex items-center gap-0.5">
                        <Building2 className="w-3 h-3" />
                        {bi('ম্যানেজার রেকর্ড', 'Manager record')}
                      </span>
                    )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
