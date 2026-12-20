import React, { useMemo, useState } from 'react';
import { BarChart3, Bookmark, Eye, Heart, MessageSquare, Share2, Sparkles } from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { getTodayDhakaYMD } from '../../lib/dateUtils';
import {
  aggregateDailyBuckets,
  computeManagerSummary,
  mergePostAnalyticsRow,
  type ToLetPostStats,
} from '../../lib/feedAnalyticsEngine';
import {
  formatToLetStatusLabel,
  formatToLetTypeLabel,
  type ToLetEnquiry,
  type ToLetPost,
} from '../../lib/toLetEngine';

interface ManagerAnalyticsPanelProps {
  isManager: boolean;
  posts: ReadonlyArray<ToLetPost>;
  statsByPost: Readonly<Record<string, ToLetPostStats>>;
  enquiries: ReadonlyArray<ToLetEnquiry>;
  matchCountsByPost?: Readonly<Record<string, number>>;
}

export const ManagerAnalyticsPanel: React.FC<ManagerAnalyticsPanelProps> = ({
  isManager,
  posts,
  statsByPost,
  enquiries,
  matchCountsByPost = {},
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const [rangeDays, setRangeDays] = useState<7 | 30>(7);

  const summary = useMemo(
    () => computeManagerSummary(posts, statsByPost, enquiries),
    [posts, statsByPost, enquiries]
  );

  const rows = useMemo(
    () => posts.map((post) => mergePostAnalyticsRow(post, statsByPost[post.id], enquiries)),
    [posts, statsByPost, enquiries]
  );

  const totalMatchedSeekers = useMemo(
    () =>
      posts.reduce((sum, post) => sum + (matchCountsByPost[post.id] ?? 0), 0),
    [posts, matchCountsByPost]
  );

  const chartPoints = useMemo(() => {
    const today = getTodayDhakaYMD();
    return aggregateDailyBuckets(Object.values(statsByPost), rangeDays, today);
  }, [statsByPost, rangeDays]);

  const maxBar = useMemo(
    () => Math.max(1, ...chartPoints.map((p) => p.total)),
    [chartPoints]
  );

  // Strictly manager-only visibility
  if (!isManager) return null;

  return (
    <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-[#0B5D3B] dark:bg-emerald-950/60 dark:text-emerald-400">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">
              {bn ? 'ম্যানেজার পোস্ট অ্যানালিটিক্স' : 'Manager Post Analytics'}
            </h3>
            <p className="text-[11px] text-gray-500 dark:text-slate-400">
              {bn
                ? 'শুধু বাস্তব হিসাব — শুধু ম্যানেজারের জন্য দৃশ্যমান'
                : 'Real counts only · visible to mess manager only'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 rounded-xl bg-gray-100 p-1 dark:bg-slate-800">
          {([7, 30] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setRangeDays(d)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums transition ${
                rangeDays === d
                  ? 'bg-[#0B5D3B] text-white shadow-sm'
                  : 'text-gray-600 hover:text-gray-900 dark:text-slate-300'
              }`}
            >
              {bn ? `${d} দিন` : `${d}d`}
            </button>
          ))}
        </div>
      </div>

      {/* Summary KPI cards */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl border border-gray-200 bg-[#F7F8F5] p-3 dark:border-slate-800 dark:bg-slate-950">
          <p className="text-[11px] font-medium text-gray-500 dark:text-slate-400">
            {bn ? 'সক্রিয় পোস্ট' : 'Active posts'}
          </p>
          <p className="mt-0.5 text-xl font-bold tabular-nums text-[#0B5D3B] dark:text-emerald-400">
            {summary.activePosts}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-[#F7F8F5] p-3 dark:border-slate-800 dark:bg-slate-950">
          <p className="text-[11px] font-medium text-gray-500 dark:text-slate-400">
            {bn ? 'মোট জিজ্ঞাসা' : 'Total enquiries'}
          </p>
          <p className="mt-0.5 text-xl font-bold tabular-nums text-gray-900 dark:text-white">
            {summary.totalEnquiries}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-[#F7F8F5] p-3 dark:border-slate-800 dark:bg-slate-950">
          <p className="text-[11px] font-medium text-gray-500 dark:text-slate-400">
            {bn ? 'উত্তরের হার' : 'Response rate'}
          </p>
          <p className="mt-0.5 text-xl font-bold tabular-nums text-[#F97316]">
            {summary.responseRate}%
          </p>
        </div>
      </div>

      {/* Secondary totals */}
      <div className="grid grid-cols-4 gap-2 text-center">
        <div className="rounded-lg bg-gray-50 px-2 py-2 dark:bg-slate-800/60">
          <Eye className="mx-auto h-3.5 w-3.5 text-gray-500 dark:text-slate-400" />
          <p className="mt-0.5 text-sm font-bold tabular-nums text-gray-900 dark:text-white">
            {summary.totalViews}
          </p>
          <p className="text-[10px] text-gray-500 dark:text-slate-400">
            {bn ? 'দেখা' : 'Views'}
          </p>
        </div>
        <div className="rounded-lg bg-gray-50 px-2 py-2 dark:bg-slate-800/60">
          <Heart className="mx-auto h-3.5 w-3.5 text-rose-500" />
          <p className="mt-0.5 text-sm font-bold tabular-nums text-gray-900 dark:text-white">
            {summary.totalInterests}
          </p>
          <p className="text-[10px] text-gray-500 dark:text-slate-400">
            {bn ? 'আগ্রহী' : 'Interested'}
          </p>
        </div>
        <div className="rounded-lg bg-gray-50 px-2 py-2 dark:bg-slate-800/60">
          <Bookmark className="mx-auto h-3.5 w-3.5 text-[#0B5D3B] dark:text-emerald-400" />
          <p className="mt-0.5 text-sm font-bold tabular-nums text-gray-900 dark:text-white">
            {summary.totalSaves}
          </p>
          <p className="text-[10px] text-gray-500 dark:text-slate-400">
            {bn ? 'সেভ' : 'Saves'}
          </p>
        </div>
        <div className="rounded-lg bg-gray-50 px-2 py-2 dark:bg-slate-800/60">
          <Share2 className="mx-auto h-3.5 w-3.5 text-[#F97316]" />
          <p className="mt-0.5 text-sm font-bold tabular-nums text-gray-900 dark:text-white">
            {summary.totalShares}
          </p>
          <p className="text-[10px] text-gray-500 dark:text-slate-400">
            {bn ? 'শেয়ার' : 'Shares'}
          </p>
        </div>
      </div>

      {/* Anonymous Matched Seekers Total */}
      <div className="flex items-center justify-between gap-2 rounded-xl border border-[#0B5D3B]/20 bg-[#EAF4EE]/60 px-3 py-2 text-xs dark:border-emerald-800/60 dark:bg-emerald-950/35">
        <span className="inline-flex items-center gap-1.5 font-bold text-[#063D27] dark:text-emerald-200">
          <Sparkles className="h-3.5 w-3.5 text-[#F97316]" />
          <span>
            {bn
              ? 'মিলিত খুঁজছেন (গোপনীয়, নাম/বাজেট ছাড়া)'
              : 'Matched seekers (anonymous, no names/budget)'}
          </span>
        </span>
        <span className="text-sm font-extrabold tabular-nums text-[#0B5D3B] dark:text-emerald-300">
          {totalMatchedSeekers}
        </span>
      </div>

      {/* 7 / 30 day mini bar chart */}
      <div>
        <p className="mb-2 text-[11px] font-semibold text-gray-600 dark:text-slate-300">
          {bn
            ? `গত ${rangeDays} দিনের কার্যকলাপ (দেখা + জিজ্ঞাসা + আগ্রহ + সেভ + শেয়ার)`
            : `Last ${rangeDays} days activity (views + enquiries + interests + saves + shares)`}
        </p>
        {chartPoints.every((p) => p.total === 0) ? (
          <div className="rounded-xl border border-dashed border-gray-200 bg-[#F7F8F5] py-5 text-center text-xs text-gray-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
            {bn
              ? 'এই সময়ে এখনো কোনো কার্যকলাপ রেকর্ড হয়নি।'
              : 'No recorded activity during this period yet.'}
          </div>
        ) : (
          <div className="rounded-xl border border-gray-200 bg-[#F7F8F5] p-3 dark:border-slate-800 dark:bg-slate-950">
            <svg
              viewBox={`0 0 ${Math.max(1, chartPoints.length * 10)} 80`}
              className="h-20 w-full"
              role="img"
              aria-label={bn ? 'কার্যকলাপ চার্ট' : 'Activity chart'}
            >
              {chartPoints.map((pt, idx) => {
                const barH = pt.total > 0 ? Math.max(8, Math.round((pt.total / maxBar) * 74)) : 3;
                const y = 78 - barH;
                return (
                  <rect
                    key={pt.ymd}
                    x={idx * 10 + 1}
                    y={y}
                    width={8}
                    height={barH}
                    rx={2}
                    className={
                      pt.total > 0
                        ? 'fill-[#0B5D3B] dark:fill-emerald-500'
                        : 'fill-gray-200 dark:fill-slate-800'
                    }
                  >
                    <title>
                      {`${pt.ymd}: ${pt.total} (${bn ? 'দেখা' : 'V'}:${pt.views}, ${bn ? 'জিজ্ঞাসা' : 'E'}:${pt.enquiries}, ${bn ? 'আগ্রহ' : 'I'}:${pt.interests}, ${bn ? 'সেভ' : 'S'}:${pt.saves}, ${bn ? 'শেয়ার' : 'Sh'}:${pt.shares})`}
                    </title>
                  </rect>
                );
              })}
            </svg>
            <div className="mt-1.5 flex items-center justify-between text-[10px] tabular-nums text-gray-500 dark:text-slate-400">
              <span>{chartPoints[0]?.label}</span>
              <span>{chartPoints[Math.floor(chartPoints.length / 2)]?.label}</span>
              <span>{chartPoints[chartPoints.length - 1]?.label}</span>
            </div>
          </div>
        )}
      </div>

      {/* Per-post breakdown */}
      <div className="space-y-2">
        <p className="text-[11px] font-semibold text-gray-600 dark:text-slate-300">
          {bn ? 'পোস্টভিত্তিক পরিসংখ্যান' : 'Per-post breakdown'}
        </p>
        {rows.length === 0 ? (
          <p className="rounded-xl border border-dashed border-gray-200 py-4 text-center text-xs text-gray-500 dark:border-slate-800 dark:text-slate-400">
            {bn ? 'এখনো কোনো To-Let পোস্ট নেই।' : 'No To-Let posts yet.'}
          </p>
        ) : (
          <div className="space-y-2">
            {rows.map((r) => (
              <div
                key={r.postId}
                className="rounded-xl border border-gray-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-gray-900 dark:text-white">
                      {r.area} · {formatToLetTypeLabel(r.type, lang)} ·{' '}
                      <span className="tabular-nums">৳{r.monthlyRent}</span>
                    </p>
                    <p className="text-[11px] text-gray-500 dark:text-slate-400">
                      {formatToLetStatusLabel(r.status, lang)}
                      {r.status === 'published' && (
                        <>
                          {' '}
                          ·{' '}
                          <span className="tabular-nums">
                            {bn ? `${r.daysLeft} দিন বাকি` : `${r.daysLeft}d left`}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] tabular-nums text-gray-600 dark:text-slate-300">
                  <span className="inline-flex items-center gap-1">
                    <Eye className="h-3 w-3 text-gray-400" />
                    {r.views}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MessageSquare className="h-3 w-3 text-[#0B5D3B] dark:text-emerald-400" />
                    {r.enquiries}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Heart className="h-3 w-3 text-rose-500" />
                    {r.interests}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Bookmark className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                    {r.saves}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Share2 className="h-3 w-3 text-[#F97316]" />
                    {r.shares}
                  </span>
                  <span className="inline-flex items-center gap-1 font-bold text-[#0B5D3B] dark:text-emerald-400">
                    <Sparkles className="h-3 w-3 text-[#F97316]" />
                    {bn
                      ? `মিলিত: ${matchCountsByPost[r.postId] ?? 0}`
                      : `Matched: ${matchCountsByPost[r.postId] ?? 0}`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
