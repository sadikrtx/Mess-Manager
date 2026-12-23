import React, { useState } from 'react';
import { Download, Lock } from 'lucide-react';
import type {
  GrowthSeriesBucket,
  PublicTransparencySummary,
  SeatFunnelSummary,
} from '../../lib/adminAnalyticsEngine';

interface DualGrowthChartProps {
  bn: boolean;
  buckets: GrowthSeriesBucket[];
  maxDaily: number;
  maxCum: number;
  totalNewUsers: number;
  totalNewMesses: number;
  rangeLabel: string;
  onExportCsv: () => void;
}

export const DualGrowthChart: React.FC<DualGrowthChartProps> = ({
  bn,
  buckets,
  maxDaily,
  maxCum,
  totalNewUsers,
  totalNewMesses,
  rangeLabel,
  onExportCsv,
}) => {
  const [seriesMode, setSeriesMode] = useState<'both' | 'users' | 'messes'>('both');
  const [displayMode, setDisplayMode] = useState<'daily' | 'cumulative'>('daily');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const maxVal =
    displayMode === 'daily' ? Math.max(1, maxDaily) : Math.max(1, maxCum);
  const midVal = Math.ceil(maxVal / 2);

  const padLeft = 32;
  const padRight = 10;
  const padTop = 12;
  const padBottom = 10;
  const plotH = 165;
  const slotW = Math.max(10, Math.min(28, 480 / Math.max(1, buckets.length)));
  const plotW = Math.max(300, buckets.length * slotW);
  const svgW = padLeft + plotW + padRight;
  const svgH = padTop + plotH + padBottom;

  const activeBucket =
    hoveredIdx !== null ? buckets[hoveredIdx] ?? null : null;

  const xStep = plotW / Math.max(1, buckets.length);

  const buildLinePath = (field: 'cumUsers' | 'cumMesses') => {
    if (buckets.length === 0) return '';
    return buckets
      .map((b, i) => {
        const cx = padLeft + i * xStep + xStep / 2;
        const cy = padTop + plotH - (b[field] / maxVal) * plotH;
        return `${i === 0 ? 'M' : 'L'}${cx.toFixed(1)},${cy.toFixed(1)}`;
      })
      .join(' ');
  };

  const firstLabel = buckets[0]?.label ?? '';
  const midLabel = buckets[Math.floor(buckets.length / 2)]?.label ?? '';
  const lastLabel = buckets[buckets.length - 1]?.label ?? '';

  return (
    <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 sm:p-5 flex flex-col justify-between gap-4">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {bn ? 'ইউজার ও মেস বৃদ্ধির গ্রাফ' : 'Users & Messes Growth'}
            </h2>
          </div>
          <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
            {activeBucket
              ? displayMode === 'daily'
                ? bn
                  ? `${activeBucket.startYMD === activeBucket.endYMD ? activeBucket.startYMD : `${activeBucket.startYMD} – ${activeBucket.endYMD}`} · নতুন ইউজার: ${activeBucket.newUsers} · নতুন মেস: ${activeBucket.newMesses}`
                  : `${activeBucket.startYMD === activeBucket.endYMD ? activeBucket.startYMD : `${activeBucket.startYMD} – ${activeBucket.endYMD}`} · Users: ${activeBucket.newUsers} · Messes: ${activeBucket.newMesses}`
                : bn
                  ? `${activeBucket.endYMD} পর্যন্ত · মোট ইউজার: ${activeBucket.cumUsers} · মোট মেস: ${activeBucket.cumMesses}`
                  : `Through ${activeBucket.endYMD} · Total users: ${activeBucket.cumUsers} · Total messes: ${activeBucket.cumMesses}`
              : bn
                ? `${rangeLabel} · নতুন ইউজার: ${totalNewUsers} · নতুন মেস: ${totalNewMesses}`
                : `${rangeLabel} · New users: ${totalNewUsers} · New messes: ${totalNewMesses}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-lg bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-0.5">
            {(['daily', 'cumulative'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setDisplayMode(m)}
                className={`min-h-[32px] px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  displayMode === m
                    ? 'bg-white dark:bg-[#1B2C24] text-[#14201A] dark:text-[#ECF3EE] shadow-sm'
                    : 'text-[#5B6B62] dark:text-[#98ABA0]'
                }`}
              >
                {m === 'daily'
                  ? bn
                    ? 'দৈনিক'
                    : 'New'
                  : bn
                    ? 'মোট'
                    : 'Total'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onExportCsv}
            disabled={buckets.length === 0}
            className="min-h-[34px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#0D1612] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-45 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Series selector + legend */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-0.5">
          {(
            [
              { id: 'both', bn: 'উভয়', en: 'Both' },
              { id: 'users', bn: 'ইউজার', en: 'Users' },
              { id: 'messes', bn: 'মেস', en: 'Messes' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSeriesMode(opt.id)}
              className={`min-h-[32px] px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                seriesMode === opt.id
                  ? opt.id === 'messes'
                    ? 'bg-[#F97316] text-white'
                    : 'bg-[#0B5D3B] text-white'
                  : 'text-[#5B6B62] dark:text-[#98ABA0]'
              }`}
            >
              {bn ? opt.bn : opt.en}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-4 text-xs text-[#5B6B62] dark:text-[#98ABA0]">
          {(seriesMode === 'both' || seriesMode === 'users') && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#0B5D3B] inline-block" />
              <span>{bn ? 'ইউজার' : 'Users'}</span>
            </span>
          )}
          {(seriesMode === 'both' || seriesMode === 'messes') && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#F97316] inline-block" />
              <span>{bn ? 'মেস' : 'Messes'}</span>
            </span>
          )}
        </div>
      </div>

      {buckets.length === 0 ? (
        <div className="py-10 text-center text-sm text-[#5B6B62] dark:text-[#98ABA0]">
          {bn
            ? 'এই সময়সীমায় কোনো বৃদ্ধির তথ্য পাওয়া যায়নি।'
            : 'No growth data available in this date range.'}
        </div>
      ) : (
        <div>
          <div className="overflow-x-auto no-scrollbar border-b border-[#E3E9E4] dark:border-[#24372E] pb-1">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full min-w-[320px] h-48 sm:h-52 overflow-visible"
              role="img"
              aria-label={bn ? 'ইউজার ও মেস বৃদ্ধির চার্ট' : 'Users and messes growth chart'}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              {[
                { val: maxVal, y: padTop },
                { val: midVal, y: padTop + plotH / 2 },
                { val: 0, y: padTop + plotH },
              ].map((tick) => (
                <g key={`${tick.val}-${tick.y}`}>
                  <text
                    x={padLeft - 6}
                    y={tick.y + 3}
                    textAnchor="end"
                    className="fill-[#5B6B62] dark:fill-[#98ABA0] text-[10px] font-semibold tabular-nums"
                  >
                    {tick.val}
                  </text>
                  <line
                    x1={padLeft}
                    x2={svgW - padRight}
                    y1={tick.y}
                    y2={tick.y}
                    stroke="currentColor"
                    className="text-[#E3E9E4] dark:text-[#24372E]"
                    strokeDasharray={tick.val === 0 ? undefined : '3 3'}
                    strokeWidth={1}
                  />
                </g>
              ))}

              {displayMode === 'cumulative' ? (
                <>
                  {(seriesMode === 'both' || seriesMode === 'users') && (
                    <path
                      d={buildLinePath('cumUsers')}
                      fill="none"
                      stroke="#0B5D3B"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  {(seriesMode === 'both' || seriesMode === 'messes') && (
                    <path
                      d={buildLinePath('cumMesses')}
                      fill="none"
                      stroke="#F97316"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  {buckets.map((b, i) => {
                    const cx = padLeft + i * xStep + xStep / 2;
                    const uY = padTop + plotH - (b.cumUsers / maxVal) * plotH;
                    const mY = padTop + plotH - (b.cumMesses / maxVal) * plotH;
                    const isActive = hoveredIdx === i;
                    return (
                      <g
                        key={b.key}
                        tabIndex={0}
                        role="button"
                        aria-label={`${b.label}: ${b.cumUsers} / ${b.cumMesses}`}
                        onMouseEnter={() => setHoveredIdx(i)}
                        onFocus={() => setHoveredIdx(i)}
                        onClick={() =>
                          setHoveredIdx((prev) => (prev === i ? null : i))
                        }
                        className="outline-none cursor-pointer"
                      >
                        <rect
                          x={padLeft + i * xStep}
                          y={padTop}
                          width={xStep}
                          height={plotH}
                          fill={isActive ? 'rgba(11,93,59,0.06)' : 'transparent'}
                        />
                        {isActive && (
                          <line
                            x1={cx}
                            x2={cx}
                            y1={padTop}
                            y2={padTop + plotH}
                            stroke="#94A3B8"
                            strokeDasharray="2 2"
                            strokeWidth={1}
                          />
                        )}
                        {(isActive || buckets.length <= 16) &&
                          (seriesMode === 'both' || seriesMode === 'users') && (
                            <circle cx={cx} cy={uY} r={isActive ? 4.5 : 2.5} fill="#0B5D3B" />
                          )}
                        {(isActive || buckets.length <= 16) &&
                          (seriesMode === 'both' || seriesMode === 'messes') && (
                            <circle cx={cx} cy={mY} r={isActive ? 4.5 : 2.5} fill="#F97316" />
                          )}
                      </g>
                    );
                  })}
                </>
              ) : (
                buckets.map((b, i) => {
                  const slotX = padLeft + i * xStep;
                  const innerGap = seriesMode === 'both' ? 1.5 : 0;
                  const barCount = seriesMode === 'both' ? 2 : 1;
                  const barW = Math.max(
                    3,
                    Math.min(12, (xStep * 0.72 - innerGap) / barCount)
                  );
                  const totalGroupW = barW * barCount + innerGap;
                  const startX = slotX + (xStep - totalGroupW) / 2;
                  const isActive = hoveredIdx === i;

                  const uH =
                    b.newUsers === 0
                      ? 2
                      : Math.max(6, (b.newUsers / maxVal) * plotH);
                  const mH =
                    b.newMesses === 0
                      ? 2
                      : Math.max(6, (b.newMesses / maxVal) * plotH);

                  return (
                    <g
                      key={b.key}
                      tabIndex={0}
                      role="button"
                      aria-label={`${b.label}: ${b.newUsers} / ${b.newMesses}`}
                      onMouseEnter={() => setHoveredIdx(i)}
                      onFocus={() => setHoveredIdx(i)}
                      onClick={() =>
                        setHoveredIdx((prev) => (prev === i ? null : i))
                      }
                      className="outline-none cursor-pointer"
                    >
                      <rect
                        x={slotX}
                        y={padTop}
                        width={xStep}
                        height={plotH}
                        fill={isActive ? 'rgba(11,93,59,0.06)' : 'transparent'}
                      />
                      {(seriesMode === 'both' || seriesMode === 'users') && (
                        <rect
                          x={startX}
                          y={padTop + plotH - uH}
                          width={barW}
                          height={uH}
                          rx={1.5}
                          fill={
                            b.newUsers === 0
                              ? '#CBD5CF'
                              : isActive
                                ? '#063D27'
                                : '#0B5D3B'
                          }
                        />
                      )}
                      {(seriesMode === 'both' || seriesMode === 'messes') && (
                        <rect
                          x={
                            seriesMode === 'both'
                              ? startX + barW + innerGap
                              : startX
                          }
                          y={padTop + plotH - mH}
                          width={barW}
                          height={mH}
                          rx={1.5}
                          fill={
                            b.newMesses === 0
                              ? '#CBD5CF'
                              : isActive
                                ? '#C2410C'
                                : '#F97316'
                          }
                        />
                      )}
                    </g>
                  );
                })
              )}
            </svg>
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] font-medium text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
            <span>{firstLabel}</span>
            <span>{midLabel}</span>
            <span>{lastLabel}</span>
          </div>
        </div>
      )}
    </section>
  );
};

interface SeatFunnelCardProps {
  bn: boolean;
  funnel: SeatFunnelSummary;
  rangeLabel: string;
  onExportCsv: () => void;
}

export const SeatFunnelCard: React.FC<SeatFunnelCardProps> = ({
  bn,
  funnel,
  rangeLabel,
  onExportCsv,
}) => {
  const maxStep = Math.max(
    1,
    funnel.postsCount,
    funnel.viewsCount,
    funnel.enquiriesCount,
    funnel.joinsCount
  );

  const stages = [
    {
      label: bn ? 'সিট পোস্ট' : 'Posts',
      count: funnel.postsCount,
      rate: bn ? 'শুরু' : 'Base',
      barColor: 'bg-[#063D27]',
    },
    {
      label: bn ? 'ভিউ' : 'Views',
      count: funnel.viewsCount,
      rate:
        funnel.viewPerPost !== null
          ? bn
            ? `${funnel.viewPerPost} / পোস্ট`
            : `${funnel.viewPerPost} / post`
          : '—',
      barColor: 'bg-[#0B5D3B]',
    },
    {
      label: bn ? 'এনকোয়ারি' : 'Enquiries',
      count: funnel.enquiriesCount,
      rate: funnel.enqPerViewPct !== null ? `${funnel.enqPerViewPct}%` : '—',
      barColor: 'bg-[#D97706]',
    },
    {
      label: bn ? 'সদস্য যোগ (অ্যাপ)' : 'App Joins',
      count: funnel.joinsCount,
      rate: funnel.joinPerEnqPct !== null ? `${funnel.joinPerEnqPct}%` : '—',
      barColor: 'bg-[#F97316]',
    },
  ];

  return (
    <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 sm:p-5 flex flex-col justify-between gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
            {bn ? 'সিট কনভার্সন ফানেল' : 'Seat Conversion Funnel'}
          </h2>
          <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] mt-0.5 tabular-nums">
            {bn
              ? `${rangeLabel} · পোস্ট → ভিউ → এনকোয়ারি → যোগ`
              : `${rangeLabel} · Post → View → Enquiry → Join`}
          </p>
        </div>
        <button
          type="button"
          onClick={onExportCsv}
          className="min-h-[34px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#0D1612] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
          <span>CSV</span>
        </button>
      </div>

      {!funnel.statsAvailable && funnel.postsCount === 0 ? (
        <div className="py-8 text-center text-sm text-[#5B6B62] dark:text-[#98ABA0]">
          {bn
            ? 'এই সময়সীমায় কোনো সিট পোস্ট বা স্ট্যাটস পাওয়া যায়নি।'
            : 'No seat posts or stats recorded in this period.'}
        </div>
      ) : (
        <div className="space-y-3">
          {stages.map((st) => {
            const pct =
              st.count > 0 ? Math.max(4, Math.round((st.count / maxStep) * 100)) : 0;
            return (
              <div key={st.label} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#14201A] dark:text-[#ECF3EE]">
                    {st.label}
                  </span>
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="text-[#5B6B62] dark:text-[#98ABA0]">
                      {st.rate}
                    </span>
                    <span className="font-bold text-[#14201A] dark:text-[#ECF3EE] min-w-[2.5rem] text-right">
                      {st.count.toLocaleString('en-US')}
                    </span>
                  </div>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[#F1F5F2] dark:bg-[#1B2C24] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${st.barColor}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="pt-3 border-t border-[#E3E9E4] dark:border-[#24372E] space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
          <span>
            {bn ? 'আগ্রহ' : 'Interests'}:{' '}
            <strong className="text-[#14201A] dark:text-[#ECF3EE]">
              {funnel.interestsCount}
            </strong>
          </span>
          <span>
            {bn ? 'সেভ' : 'Saves'}:{' '}
            <strong className="text-[#14201A] dark:text-[#ECF3EE]">
              {funnel.savesCount}
            </strong>
          </span>
          <span>
            {bn ? 'শেয়ার' : 'Shares'}:{' '}
            <strong className="text-[#14201A] dark:text-[#ECF3EE]">
              {funnel.sharesCount}
            </strong>
          </span>
          <span>
            {bn ? 'সামগ্রিক' : 'Overall'}:{' '}
            <strong className="text-[#0B5D3B] dark:text-[#6EE7B7]">
              {funnel.joinPerPostPct !== null ? `${funnel.joinPerPostPct}%` : '—'}
            </strong>
          </span>
        </div>
        <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] leading-snug">
          {bn
            ? 'সদস্য যোগ = অফলাইন ও মেস ক্রিয়েটর বাদে সক্রিয় অ্যাপ সদস্যের বাস্তব যোগদান। ব্যক্তিগত এনকোয়ারি চ্যাট গোপন থাকে।'
            : 'App joins count active app members excluding mess creators. Private enquiry chats remain sealed.'}
        </p>
      </div>
    </section>
  );
};

interface ActivityVolumeCardProps {
  bn: boolean;
  buckets: GrowthSeriesBucket[];
  maxActiveMesses: number;
  transparency: PublicTransparencySummary;
  rangeLabel: string;
}

export const ActivityVolumeCard: React.FC<ActivityVolumeCardProps> = ({
  bn,
  buckets,
  maxActiveMesses,
  transparency,
  rangeLabel,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = Math.max(1, maxActiveMesses);
  const padLeft = 28;
  const padRight = 8;
  const padTop = 10;
  const padBottom = 8;
  const plotH = 120;
  const xStep = Math.max(10, Math.min(24, 420 / Math.max(1, buckets.length)));
  const plotW = Math.max(280, buckets.length * xStep);
  const svgW = padLeft + plotW + padRight;
  const svgH = padTop + plotH + padBottom;
  const step = plotW / Math.max(1, buckets.length);
  const activeBucket = hoveredIdx !== null ? buckets[hoveredIdx] ?? null : null;

  return (
    <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
            {bn ? 'মিল ও বাজার কার্যক্রম ট্রেন্ড' : 'Meal & Bazar Activity Trend'}
          </h2>
          <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
            {activeBucket
              ? bn
                ? `${activeBucket.startYMD === activeBucket.endYMD ? activeBucket.startYMD : `${activeBucket.startYMD} – ${activeBucket.endYMD}`} · সর্বশেষ সক্রিয় মেস: ${activeBucket.activeMesses}`
                : `${activeBucket.startYMD === activeBucket.endYMD ? activeBucket.startYMD : `${activeBucket.startYMD} – ${activeBucket.endYMD}`} · Active messes: ${activeBucket.activeMesses}`
              : bn
                ? `${rangeLabel} · মেসের সর্বশেষ কার্যক্রমের তারিখ অনুযায়ী`
                : `${rangeLabel} · Bucketed by each mess's latest activity date`}
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B6B62] dark:text-[#98ABA0] shrink-0">
          <Lock className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
          <span>{bn ? 'ব্যক্তিগত হিসাব সুরক্ষিত' : 'Ledgers privacy-sealed'}</span>
        </span>
      </div>

      {/* Honest privacy notice — never fakes meal/bazar numbers */}
      <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3 text-xs text-[#5B6B62] dark:text-[#98ABA0] leading-relaxed">
        {bn
          ? 'নিরাপত্তা নীতি অনুযায়ী সদস্যদের একক মিল, বাজার, জমা ও মাসের হিসাব সুপার অ্যাডমিনের কাছে গোপন থাকে। নিচে মেসের বাস্তব সক্রিয়তার তারিখ এবং পাবলিক পারফরম্যান্স সারসংক্ষেপ দেখানো হচ্ছে।'
          : 'By privacy policy, individual meal, bazar, deposit, and closed-month ledger documents are sealed from Super Admin. Below shows real mess last-activity dates and public transparency aggregates only.'}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        <div className="lg:col-span-7">
          <div className="overflow-x-auto no-scrollbar border-b border-[#E3E9E4] dark:border-[#24372E] pb-1">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full min-w-[280px] h-36 overflow-visible"
              role="img"
              aria-label={bn ? 'মেস কার্যক্রম ট্রেন্ড' : 'Mess activity trend'}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              {[
                { val: maxVal, y: padTop },
                { val: Math.ceil(maxVal / 2), y: padTop + plotH / 2 },
                { val: 0, y: padTop + plotH },
              ].map((tick) => (
                <g key={`${tick.val}-${tick.y}`}>
                  <text
                    x={padLeft - 5}
                    y={tick.y + 3}
                    textAnchor="end"
                    className="fill-[#5B6B62] dark:fill-[#98ABA0] text-[9px] font-semibold tabular-nums"
                  >
                    {tick.val}
                  </text>
                  <line
                    x1={padLeft}
                    x2={svgW - padRight}
                    y1={tick.y}
                    y2={tick.y}
                    stroke="currentColor"
                    className="text-[#E3E9E4] dark:text-[#24372E]"
                    strokeDasharray={tick.val === 0 ? undefined : '3 3'}
                    strokeWidth={1}
                  />
                </g>
              ))}
              {buckets.map((b, i) => {
                const slotX = padLeft + i * step;
                const barW = Math.max(3, Math.min(14, step * 0.65));
                const h =
                  b.activeMesses === 0
                    ? 2
                    : Math.max(8, (b.activeMesses / maxVal) * plotH);
                const isActive = hoveredIdx === i;
                return (
                  <g
                    key={b.key}
                    tabIndex={0}
                    role="button"
                    aria-label={`${b.label}: ${b.activeMesses}`}
                    onMouseEnter={() => setHoveredIdx(i)}
                    onFocus={() => setHoveredIdx(i)}
                    onClick={() =>
                      setHoveredIdx((prev) => (prev === i ? null : i))
                    }
                    className="outline-none cursor-pointer"
                  >
                    <rect
                      x={slotX}
                      y={padTop}
                      width={step}
                      height={plotH}
                      fill="transparent"
                    />
                    <rect
                      x={slotX + (step - barW) / 2}
                      y={padTop + plotH - h}
                      width={barW}
                      height={h}
                      rx={2}
                      fill={
                        b.activeMesses === 0
                          ? '#CBD5CF'
                          : isActive
                            ? '#063D27'
                            : '#0B5D3B'
                      }
                    />
                  </g>
                );
              })}
            </svg>
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
            <span>{buckets[0]?.label ?? ''}</span>
            <span>{buckets[Math.floor(buckets.length / 2)]?.label ?? ''}</span>
            <span>{buckets[buckets.length - 1]?.label ?? ''}</span>
          </div>
        </div>

        <div className="lg:col-span-5 grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
            <div className="text-[11px] font-medium text-[#5B6B62] dark:text-[#98ABA0]">
              {bn ? 'রিপোর্টকৃত মেস' : 'Reporting messes'}
            </div>
            <div className="mt-1 text-xl font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
              {transparency.reportingMesses}
            </div>
          </div>
          <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
            <div className="text-[11px] font-medium text-[#5B6B62] dark:text-[#98ABA0]">
              {bn ? 'ক্লোজড মাস' : 'Closed months'}
            </div>
            <div className="mt-1 text-xl font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
              {transparency.totalClosedMonths}
              <span className="text-xs font-medium text-[#5B6B62] dark:text-[#98ABA0]">
                {' '}
                / {transparency.totalTrackedMonths}
              </span>
            </div>
          </div>
          <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
            <div className="text-[11px] font-medium text-[#5B6B62] dark:text-[#98ABA0]">
              {bn ? 'হিসাব স্বচ্ছতা গড়' : 'Avg clarity'}
            </div>
            <div className="mt-1 text-xl font-bold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
              {transparency.avgClarityPct !== null
                ? `${transparency.avgClarityPct}%`
                : '—'}
            </div>
          </div>
          <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
            <div className="text-[11px] font-medium text-[#5B6B62] dark:text-[#98ABA0]">
              {bn ? 'খাবার রেটিং গড়' : 'Avg food rating'}
            </div>
            <div className="mt-1 text-xl font-bold text-[#F97316] tabular-nums">
              {transparency.avgFoodRating !== null
                ? `${transparency.avgFoodRating} / 5`
                : '—'}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
