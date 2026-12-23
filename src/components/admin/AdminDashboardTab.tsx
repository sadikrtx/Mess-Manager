import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Building2,
  CheckCircle2,
  Database,
  DoorOpen,
  Loader2,
  MapPin,
  MessageSquareText,
  RefreshCw,
  Server,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { AdminPageHeader } from './AdminPageHeader';
import { usePreferences } from '../../contexts/PreferencesContext';
import { APP_VERSION, maskEmailForDisplay } from '../../lib/adminConfig';
import {
  fetchAdminDashboardData,
  type AdminDashboardData,
} from '../../lib/adminService';
import { APP_ENV, IS_TEST_ENV } from '../../lib/env';

interface AdminDashboardTabProps {
  onOpenMess: (messId: string) => void;
  onOpenUser: (uid: string) => void;
}

function formatMsDate(ms: number | null): string {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(ms));
  } catch {
    return '—';
  }
}

export const AdminDashboardTab: React.FC<AdminDashboardTabProps> = ({
  onOpenMess,
  onOpenUser,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [growthMetric, setGrowthMetric] = useState<'users' | 'messes'>('users');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const loadData = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const result = await fetchAdminDashboardData();
      setData(result);
    } catch (err) {
      console.error('Failed to load admin dashboard:', err);
      setError(
        bn
          ? 'ড্যাশবোর্ডের তথ্য লোড করা যায়নি। আবার চেষ্টা করুন।'
          : 'Failed to load dashboard data. Please try again.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadData(false);
  }, []);

  const isTest = IS_TEST_ENV;
  const envLabel =
    APP_ENV === 'test'
      ? bn
        ? 'TEST (প্রিভিউ)'
        : 'TEST (Preview)'
      : 'PRODUCTION';

  if (loading) {
    return (
      <div className="space-y-5">
        <AdminPageHeader
          title={bn ? 'ড্যাশবোর্ড' : 'Overview'}
          subtitle={
            bn
              ? 'প্ল্যাটফর্মের বাস্তব সারসংক্ষেপ (কোনো ভুয়া সংখ্যা বা ব্যক্তিগত হিসাব নেই)'
              : 'Live Firestore intelligence summary (aggregates & metadata only)'
          }
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-28 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 h-64 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse" />
          <div className="lg:col-span-4 h-64 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="space-y-4">
        <AdminPageHeader title={bn ? 'ড্যাশবোর্ড' : 'Overview'} />
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#DC2626]/25 p-6 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-[#DC2626] mx-auto" />
          <p className="text-sm font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
            {error || (bn ? 'তথ্য পাওয়া যায়নি।' : 'No data available.')}
          </p>
          <button
            type="button"
            onClick={() => void loadData(false)}
            className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>{bn ? 'আবার চেষ্টা করুন' : 'Retry'}</span>
          </button>
        </div>
      </div>
    );
  }

  const maxBar =
    growthMetric === 'users'
      ? Math.max(1, data.growth30d.maxUsers)
      : Math.max(1, data.growth30d.maxMesses);
  const midTick = Math.ceil(maxBar / 2);
  const maxAreaSeats = Math.max(
    1,
    ...data.vacantSeatsByArea.map((item) => item.vacantSeats)
  );
  const naText = bn ? 'তথ্য নেই' : 'Unavailable';

  const activeBucket =
    hoveredIdx !== null ? data.growth30d.buckets[hoveredIdx] ?? null : null;
  const activeCount = activeBucket
    ? growthMetric === 'users'
      ? activeBucket.newUsers
      : activeBucket.newMesses
    : null;

  const kpiCards = [
    {
      label: bn ? 'মোট ইউজার' : 'Total Users',
      value: data.totalUsers.toLocaleString('en-US'),
      sub: bn
        ? `এই মাসে নতুন: ${data.newUsersThisMonth}`
        : `New this month: ${data.newUsersThisMonth}`,
      icon: Users,
      tint: 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]',
    },
    {
      label: bn ? 'মোট মেস' : 'Total Messes',
      value: data.totalMesses.toLocaleString('en-US'),
      sub: bn
        ? `সক্রিয় (৩০ দিন): ${data.activeMessesLast30d} · ৭ দিন: ${data.activeMesses7d} · বন্ধ: ${data.messStatusCounts.closed}`
        : `Active 30d: ${data.activeMessesLast30d} · 7d: ${data.activeMesses7d} · Closed: ${data.messStatusCounts.closed}`,
      icon: Building2,
      tint: 'bg-[#FFF7ED] dark:bg-[#2C1B10] text-[#F97316]',
    },
    {
      label: bn ? 'সক্রিয় ইউজার (১d / ৭d / ৩০d)' : 'Active Users (1d / 7d / 30d)',
      value: `${data.activeToday} / ${data.active7d} / ${data.active30d}`,
      sub: bn ? 'বাস্তব লগইন ও অ্যাডমিন এন্ট্রি অনুযায়ী' : 'Real last-active timestamps',
      icon: Activity,
      tint: 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]',
    },
    {
      label: bn ? 'মোট সদস্য (অফলাইনসহ)' : 'Total Members (incl. offline)',
      value: data.totalMembersIncludingOffline.toLocaleString('en-US'),
      sub: bn
        ? 'অ্যাপ ইউজারের সাথে ম্যানেজার-যুক্ত অফলাইন সদস্যও অন্তর্ভুক্ত'
        : 'Includes app users plus offline members added by managers',
      icon: UserPlus,
      tint: 'bg-[#F1F5F2] dark:bg-[#1B2C24] text-[#14201A] dark:text-[#ECF3EE]',
    },
    {
      label: bn ? 'ফিড / সিট পোস্ট' : 'Feed / To-Let Posts',
      value:
        data.feedPostsCount === null && data.toLetPostsCount === null
          ? naText
          : `${data.feedPostsCount ?? '—'} / ${data.toLetPostsCount ?? '—'}`,
      sub: bn
        ? `প্রকাশিত খালি সিট: ${data.vacantSeatsTotal}`
        : `Published vacant seats: ${data.vacantSeatsTotal}`,
      icon: DoorOpen,
      tint: 'bg-[#FFF7ED] dark:bg-[#2C1B10] text-[#F97316]',
    },
    {
      label: bn ? 'মোট এনকোয়ারি (সারাংশ)' : 'Enquiries (Aggregate)',
      value:
        data.enquiriesAggregateCount === null
          ? naText
          : data.enquiriesAggregateCount.toLocaleString('en-US'),
      sub: bn
        ? 'শুধু সংখ্যা — ব্যক্তিগত চ্যাট গোপন থাকে'
        : 'Count only — private chats remain sealed',
      icon: MessageSquareText,
      tint: 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]',
    },
  ];

  // Chart layout with Y-axis + gridlines
  const padLeft = 26;
  const padRight = 6;
  const padTop = 10;
  const padBottom = 8;
  const plotW = data.growth30d.buckets.length * 14;
  const chartWidth = padLeft + plotW + padRight;
  const plotH = 120;
  const chartHeight = padTop + plotH + padBottom;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={bn ? 'ড্যাশবোর্ড' : 'Overview'}
        subtitle={
          bn
            ? 'প্ল্যাটফর্মের বাস্তব সারসংক্ষেপ (কোনো ভুয়া সংখ্যা বা ব্যক্তিগত হিসাব নেই)'
            : 'Live Firestore intelligence summary (aggregates & metadata only)'
        }
        actions={
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadData(true)}
            className="min-h-[44px] px-4 rounded-xl bg-white dark:bg-[#13201A] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            {refreshing ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#0B5D3B] dark:text-[#6EE7B7]" />
            ) : (
              <RefreshCw className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
            )}
            <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
          </button>
        }
      />

      {/* KPI Grid */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {kpiCards.map(({ label, value, sub, icon: Icon, tint }) => (
          <div
            key={label}
            className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 sm:p-5 flex items-start justify-between gap-3"
          >
            <div className="min-w-0 space-y-1">
              <div className="text-xs font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
                {label}
              </div>
              <div className="text-2xl sm:text-3xl font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums leading-tight">
                {value}
              </div>
              <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums leading-snug">
                {sub}
              </div>
            </div>
            <span
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${tint}`}
            >
              <Icon className="w-5 h-5" />
            </span>
          </div>
        ))}
      </section>

      {/* Primary Desktop Bento Row: Growth Chart (8 cols) + Vacant Seats by Area (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <section className="lg:col-span-8 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bn ? 'গত ৩০ দিনের বৃদ্ধি' : '30-Day Growth'}
              </h2>
              <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums mt-0.5">
                {activeBucket && activeCount !== null
                  ? bn
                    ? `${activeBucket.label}: ${activeCount} ${growthMetric === 'users' ? 'নতুন ইউজার' : 'নতুন মেস'}`
                    : `${activeBucket.label}: ${activeCount} ${growthMetric === 'users' ? 'new signups' : 'new messes'}`
                  : bn
                    ? `মোট নতুন ইউজার: ${data.growth30d.totalUsers30d} · মোট নতুন মেস: ${data.growth30d.totalMesses30d}`
                    : `New users: ${data.growth30d.totalUsers30d} · New messes: ${data.growth30d.totalMesses30d}`}
              </p>
            </div>

            <div className="inline-flex rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-1">
              <button
                type="button"
                onClick={() => setGrowthMetric('users')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  growthMetric === 'users'
                    ? 'bg-[#0B5D3B] text-white'
                    : 'text-[#5B6B62] dark:text-[#98ABA0] hover:text-[#14201A] dark:hover:text-white'
                }`}
              >
                {bn ? 'নতুন ইউজার' : 'Signups'}
              </button>
              <button
                type="button"
                onClick={() => setGrowthMetric('messes')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  growthMetric === 'messes'
                    ? 'bg-[#F97316] text-white'
                    : 'text-[#5B6B62] dark:text-[#98ABA0] hover:text-[#14201A] dark:hover:text-white'
                }`}
              >
                {bn ? 'নতুন মেস' : 'Messes'}
              </button>
            </div>
          </div>

          <div className="pt-1">
            <div className="border-b border-[#E3E9E4] dark:border-[#24372E] pb-1">
              <svg
                viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                className="w-full h-40 overflow-visible"
                role="img"
                aria-label={
                  growthMetric === 'users'
                    ? bn
                      ? 'গত ৩০ দিনের নতুন ইউজার চার্ট'
                      : '30-day new signups chart'
                    : bn
                      ? 'গত ৩০ দিনের নতুন মেস চার্ট'
                      : '30-day new messes chart'
                }
                onMouseLeave={() => setHoveredIdx(null)}
              >
                {/* Y-axis ticks & dashed horizontal gridlines */}
                {[
                  { val: maxBar, y: padTop },
                  { val: midTick, y: padTop + Math.round(plotH / 2) },
                  { val: 0, y: padTop + plotH },
                ].map((tick) => (
                  <g key={`${tick.val}-${tick.y}`}>
                    <text
                      x={padLeft - 6}
                      y={tick.y + 3}
                      textAnchor="end"
                      className="fill-[#5B6B62] dark:fill-[#98ABA0] text-[9px] font-semibold tabular-nums"
                    >
                      {tick.val}
                    </text>
                    <line
                      x1={padLeft}
                      x2={chartWidth - padRight}
                      y1={tick.y}
                      y2={tick.y}
                      stroke="currentColor"
                      className="text-[#E3E9E4] dark:text-[#24372E]"
                      strokeDasharray={tick.val === 0 ? undefined : '3 3'}
                      strokeWidth={1}
                    />
                  </g>
                ))}

                {data.growth30d.buckets.map((b, idx) => {
                  const count =
                    growthMetric === 'users' ? b.newUsers : b.newMesses;
                  const barH =
                    count === 0
                      ? 3
                      : Math.max(10, Math.round((count / maxBar) * plotH));
                  const x = padLeft + idx * 14 + 2;
                  const y = padTop + plotH - barH;
                  const isActive = hoveredIdx === idx;
                  const fill =
                    count === 0
                      ? isActive
                        ? '#94A3B8'
                        : '#CBD5CF'
                      : growthMetric === 'users'
                        ? isActive
                          ? '#063D27'
                          : '#0B5D3B'
                        : isActive
                          ? '#C2410C'
                          : '#F97316';
                  return (
                    <g
                      key={b.dateYMD}
                      tabIndex={0}
                      role="button"
                      aria-label={`${b.label}: ${count}`}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onFocus={() => setHoveredIdx(idx)}
                      onClick={() =>
                        setHoveredIdx((prev) => (prev === idx ? null : idx))
                      }
                      className="outline-none cursor-pointer"
                    >
                      <rect
                        x={x - 2}
                        y={padTop}
                        width={14}
                        height={plotH}
                        fill="transparent"
                      />
                      <rect
                        x={x}
                        y={y}
                        width={10}
                        height={barH}
                        rx={2.5}
                        fill={fill}
                      />
                    </g>
                  );
                })}
              </svg>
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] font-medium text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
              <span>{data.growth30d.buckets[0]?.label ?? ''}</span>
              <span>{data.growth30d.buckets[14]?.label ?? ''}</span>
              <span>{data.growth30d.buckets[29]?.label ?? ''}</span>
            </div>
          </div>
        </section>

        {/* Vacant Seats by Area */}
        <section className="lg:col-span-4 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 flex flex-col justify-between space-y-3">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#F97316] shrink-0" />
                <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                  {bn ? 'এলাকা অনুযায়ী খালি সিট' : 'Vacant Seats by Area'}
                </h2>
              </div>
              <span className="text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                {bn
                  ? `মোট: ${data.vacantSeatsTotal}`
                  : `Total: ${data.vacantSeatsTotal}`}
              </span>
            </div>

            {data.vacantSeatsByArea.length === 0 ? (
              <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0] py-6">
                {bn
                  ? 'বর্তমানে কোনো প্রকাশিত খালি সিট পোস্ট নেই।'
                  : 'No published vacant seat posts right now.'}
              </p>
            ) : (
              <div className="space-y-2.5">
                {data.vacantSeatsByArea.slice(0, 6).map((row) => {
                  const barPct = Math.max(
                    6,
                    Math.round((row.vacantSeats / maxAreaSeats) * 100)
                  );
                  return (
                    <div key={row.area} className="space-y-1">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-semibold text-[#14201A] dark:text-[#ECF3EE] truncate">
                          {row.area}
                        </span>
                        <span className="text-[#5B6B62] dark:text-[#98ABA0] tabular-nums shrink-0">
                          {bn
                            ? `${row.vacantSeats} সিট (${row.postCount})`
                            : `${row.vacantSeats} (${row.postCount})`}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#EAF4EE] dark:bg-[#1B2C24] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0B5D3B]"
                          style={{ width: `${barPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Recent Messes + Recent Users */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
          <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
            {bn ? 'সাম্প্রতিক মেস' : 'Recent Messes'}
          </h2>
          {data.recentMesses.length === 0 ? (
            <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0]">
              {bn ? 'এখনো কোনো মেস তৈরি হয়নি।' : 'No messes created yet.'}
            </p>
          ) : (
            <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
              {data.recentMesses.map((mess) => (
                <button
                  key={mess.id}
                  type="button"
                  onClick={() => onOpenMess(mess.id)}
                  className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] -mx-2 px-2 rounded-xl transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] truncate flex items-center gap-1.5">
                      <span className="truncate">{mess.name}</span>
                      {mess.deactivated && (
                        <span className="rounded-md bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5] px-2 py-0.5 text-[10px] font-bold shrink-0">
                          {bn ? 'নিষ্ক্রিয়' : 'Disabled'}
                        </span>
                      )}
                      {mess.closed && !mess.deactivated && (
                        <span className="rounded-md bg-[#F1F5F2] dark:bg-[#1B2C24] text-[#5B6B62] dark:text-[#98ABA0] px-2 py-0.5 text-[10px] font-bold shrink-0">
                          {bn ? 'বন্ধ' : 'Closed'}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] truncate">
                      {mess.area || (bn ? 'এলাকা নেই' : 'No area')} ·{' '}
                      {mess.managerName}
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                      {bn
                        ? `${mess.memberCount} সদস্য`
                        : `${mess.memberCount} members`}
                    </div>
                    <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                      {formatMsDate(mess.createdAtMs)}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
          <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
            {bn ? 'সাম্প্রতিক ইউজার' : 'Recent Users'}
          </h2>
          {data.recentUsers.length === 0 ? (
            <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0]">
              {bn ? 'এখনো কোনো ইউজার নেই।' : 'No users yet.'}
            </p>
          ) : (
            <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
              {data.recentUsers.map((u) => (
                <button
                  key={u.uid}
                  type="button"
                  onClick={() => onOpenUser(u.uid)}
                  className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] -mx-2 px-2 rounded-xl transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] truncate flex items-center gap-1.5">
                      <span className="truncate">{u.name}</span>
                      {u.deactivated && (
                        <span className="rounded-md bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5] px-2 py-0.5 text-[10px] font-bold shrink-0">
                          {bn ? 'নিষ্ক্রিয়' : 'Disabled'}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] truncate tabular-nums">
                      {maskEmailForDisplay(u.email)}
                    </div>
                  </div>
                  <div className="text-[11px] font-medium text-[#5B6B62] dark:text-[#98ABA0] shrink-0 tabular-nums">
                    {formatMsDate(u.createdAtMs)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* System Status Card */}
      <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5">
        <div className="flex items-center gap-2 mb-3">
          <Server className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
          <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
            {bn ? 'সিস্টেম তথ্য' : 'System Status'}
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3.5">
            <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] font-medium">
              {bn ? 'এনভায়রনমেন্ট' : 'Environment'}
            </div>
            <div className="mt-1">
              <span
                className={`inline-flex items-center rounded-md px-2.5 py-0.5 text-xs font-bold ${
                  isTest
                    ? 'bg-[#FEF3C7] dark:bg-[#33270E] text-[#92400E] dark:text-[#FCD34D]'
                    : 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]'
                }`}
              >
                {envLabel}
              </span>
            </div>
          </div>

          <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3.5">
            <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] font-medium">
              {bn ? 'অ্যাপ ভার্সন' : 'App Version'}
            </div>
            <div className="mt-1 text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
              v{APP_VERSION}
            </div>
          </div>

          <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3.5">
            <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] font-medium flex items-center gap-1">
              <Database className="w-3.5 h-3.5" />
              <span>{bn ? 'Firestore সংযোগ' : 'Firestore Connection'}</span>
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-sm font-bold">
              {data.firestoreConnected ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                  <span className="text-[#0B5D3B] dark:text-[#6EE7B7]">
                    {bn ? 'সংযুক্ত' : 'Connected'}
                  </span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 text-[#DC2626]" />
                  <span className="text-[#DC2626] dark:text-[#FCA5A5]">
                    {bn ? 'সংযোগ ব্যর্থ' : 'Disconnected'}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
