import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  EyeOff,
  Flag,
  History,
  Loader2,
  Plus,
  Save,
  Scale,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { getTodayDhakaYMD, timestampToDhakaYMD, addDaysYMD } from '../../lib/dateUtils';
import type { RepeatOffenderSummary } from '../../lib/adminEngine';
import type { AdminFeedCommentItem, AdminFeedPostItem, AdminMessSummary, AdminUserSummary } from '../../lib/adminService';
import {
  computeReportAgeAndSla,
  computeReportPriority,
  formatAppealTargetTypeLabel,
  formatDurationShort,
  formatReportTargetTypeLabel,
  matchModerationKeywords,
  normalizeModerationKeywords,
  SUGGESTED_MODERATION_KEYWORDS,
  type ModerationAppeal,
  type ModerationPriority,
  type ModerationStats,
} from '../../lib/moderationEngine';
import type { ToLetPost, ToLetReport, ToLetReportTargetType } from '../../lib/toLetEngine';

function formatDt(ms: number | null | undefined): string {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return '—';
  }
}

const SPAM_URL_RE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|xyz|info|ly)\b|t\.me\/)/i;
const SPAM_PHONE_RE = /\b01[3-9]\d{8}\b/;
const SPAM_TERMS = [
  'spam',
  'scam',
  'fraud',
  'fake',
  'promo',
  'ভুয়া',
  'প্রতারণা',
  'বিকাশ',
  'নগদ',
  'রকেট',
  'টাকা পাঠা',
  'অ্যাডভান্স',
  'স্প্যাম',
  'স্ক্যাম',
];

function isLikelySpamReport(rep: ToLetReport): boolean {
  if (rep.autoFlagged) return true;
  if (rep.matchedKeywords && rep.matchedKeywords.length > 0) return true;
  const hay = `${rep.reason || ''} ${rep.messName || ''}`.toLowerCase();
  if (SPAM_URL_RE.test(hay) || SPAM_PHONE_RE.test(hay)) return true;
  return SPAM_TERMS.some((term) => hay.includes(term));
}

export const ModerationKpiStrip: React.FC<{
  stats: ModerationStats;
  loading: boolean;
}> = ({ stats, loading }) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';

  const items = [
    {
      label: bn ? 'খোলা রিপোর্ট' : 'Open queue',
      value: String(stats.openCount),
      sub:
        stats.slaBreachedCount > 0
          ? bn
            ? `SLA অতিক্রান্ত: ${stats.slaBreachedCount}`
            : `${stats.slaBreachedCount} overdue SLA`
          : bn
            ? `অটো-ফ্ল্যাগ: ${stats.autoFlaggedOpenCount}`
            : `${stats.autoFlaggedOpenCount} auto-flagged`,
      alert: stats.slaBreachedCount > 0,
    },
    {
      label: bn ? 'অপেক্ষমাণ আপিল' : 'Pending appeals',
      value: String(stats.pendingAppealsCount),
      sub: bn
        ? `বারবার অভিযুক্ত: ${stats.repeatOffenderCount}`
        : `${stats.repeatOffenderCount} repeat target(s)`,
      alert: stats.pendingAppealsCount > 0,
    },
    {
      label: bn ? 'আজ নিষ্পত্তি' : 'Resolved today',
      value: String(stats.resolvedToday),
      sub: bn ? 'ঢাকা সময় অনুযায়ী' : 'Dhaka calendar day',
      alert: false,
    },
    {
      label: bn ? 'গত ৭ দিনে নিষ্পত্তি' : 'Resolved (7d)',
      value: String(stats.resolvedWeek),
      sub: bn ? 'মোট সম্পন্ন সিদ্ধান্ত' : 'Completed decisions',
      alert: false,
    },
    {
      label: bn ? 'গড় নিষ্পত্তি সময়' : 'Avg resolve time',
      value: formatDurationShort(stats.avgResolveMinutes, lang),
      sub: bn ? 'রিপোর্ট থেকে সিদ্ধান্ত' : 'Open to resolution',
      alert: false,
    },
  ];

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
      {items.map((item) => (
        <div
          key={item.label}
          className="rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-3.5"
        >
          <p className="text-[11px] font-medium text-[#5B6B62] dark:text-[#98ABA0] truncate">
            {item.label}
          </p>
          {loading ? (
            <div className="mt-1.5 h-6 w-14 rounded bg-[#E3E9E4] dark:bg-[#24372E] animate-pulse" />
          ) : (
            <p
              className={`mt-1 text-xl font-bold tabular-nums ${
                item.alert
                  ? 'text-[#DC2626] dark:text-[#FCA5A5]'
                  : 'text-[#14201A] dark:text-[#ECF3EE]'
              }`}
            >
              {item.value}
            </p>
          )}
          <p className="mt-0.5 text-[11px] text-[#5B6B62] dark:text-[#98ABA0] truncate tabular-nums">
            {item.sub}
          </p>
        </div>
      ))}
    </div>
  );
};

interface ModerationReportQueueProProps {
  reports: ToLetReport[];
  repeatFlags: RepeatOffenderSummary;
  postsById: Map<string, ToLetPost>;
  feedPostsById: Map<string, AdminFeedPostItem>;
  commentsById: Map<string, AdminFeedCommentItem>;
  messesById: Map<string, AdminMessSummary>;
  usersById: Record<string, AdminUserSummary>;
  loading: boolean;
  canModerate: boolean;
  busyId: string | null;
  onJumpToPost: (postId: string) => void;
  onJumpToFeed: (postId: string) => void;
  onQuickAction: (
    kind:
      | 'report_review'
      | 'report_dismiss'
      | 'tolet_hide'
      | 'tolet_remove'
      | 'feed_hide'
      | 'feed_remove'
      | 'comment_hide'
      | 'warn_user'
      | 'ban_user'
      | 'disable_user'
      | 'disable_mess',
    report: ToLetReport
  ) => void;
  onBulkResolve: (
    reportIds: string[],
    status: 'reviewed' | 'dismissed'
  ) => void;
}

const PRIORITY_META: Record<
  ModerationPriority,
  { bn: string; en: string; cls: string }
> = {
  critical: {
    bn: 'জরুরি',
    en: 'Critical',
    cls: 'text-[#DC2626] dark:text-[#FCA5A5] font-bold',
  },
  high: {
    bn: 'উচ্চ',
    en: 'High',
    cls: 'text-[#EA580C] dark:text-[#FDBA74] font-semibold',
  },
  medium: {
    bn: 'মাঝারি',
    en: 'Medium',
    cls: 'text-[#D97706] dark:text-[#FCD34D] font-medium',
  },
  low: {
    bn: 'সাধারণ',
    en: 'Low',
    cls: 'text-[#5B6B62] dark:text-[#98ABA0] font-medium',
  },
};

export const ModerationReportQueuePro: React.FC<
  ModerationReportQueueProProps
> = ({
  reports,
  repeatFlags,
  postsById,
  feedPostsById,
  commentsById,
  messesById,
  usersById,
  loading,
  canModerate,
  busyId,
  onJumpToPost,
  onJumpToFeed,
  onQuickAction,
  onBulkResolve,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';

  const [statusFilter, setStatusFilter] = useState<
    'open' | 'reviewed' | 'dismissed' | 'all'
  >('open');
  const [typeFilter, setTypeFilter] = useState<'all' | ToLetReportTargetType>(
    'all'
  );
  const [priorityFilter, setPriorityFilter] = useState<
    'all' | ModerationPriority
  >('all');
  const [areaFilter, setAreaFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7d' | '30d'>(
    'all'
  );
  const [search, setSearch] = useState('');
  const [onlyAutoFlagged, setOnlyAutoFlagged] = useState(false);
  const [onlyRepeat, setOnlyRepeat] = useState(false);
  const [onlySpam, setOnlySpam] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [historyTarget, setHistoryTarget] = useState<{
    key: 'target' | 'mess';
    id: string;
    label: string;
  } | null>(null);

  const areaOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of reports) {
      if (r.postArea && r.postArea.trim()) set.add(r.postArea.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [reports]);

  const enriched = useMemo(() => {
    const now = Date.now();
    const todayYMD = getTodayDhakaYMD(new Date(now));
    const weekStartYMD = addDaysYMD(todayYMD, -6);
    const monthStartYMD = addDaysYMD(todayYMD, -29);
    const q = search.trim().toLowerCase();

    return reports
      .map((rep) => {
        const targetCount = repeatFlags.byTargetId[rep.targetId] ?? 1;
        const messCount =
          rep.messId && rep.messId !== 'feed'
            ? repeatFlags.byMessId[rep.messId] ?? 0
            : 0;
        const isRepeat =
          repeatFlags.repeatTargetIds.has(rep.targetId) ||
          (rep.messId !== 'feed' && repeatFlags.repeatMessIds.has(rep.messId));
        const age = computeReportAgeAndSla(rep.createdAtMs, rep.status, now);
        const priority = computeReportPriority(
          rep,
          Math.max(targetCount, messCount),
          now
        );
        return { rep, targetCount, messCount, isRepeat, age, priority };
      })
      .filter(({ rep, isRepeat, priority }) => {
        if (statusFilter !== 'all' && rep.status !== statusFilter) return false;
        if (typeFilter !== 'all' && rep.targetType !== typeFilter) return false;
        if (priorityFilter !== 'all' && priority !== priorityFilter)
          return false;
        if (areaFilter !== 'all' && rep.postArea !== areaFilter) return false;
        if (onlyAutoFlagged && !rep.autoFlagged) return false;
        if (onlyRepeat && !isRepeat) return false;
        if (onlySpam && !isLikelySpamReport(rep)) return false;
        if (dateFilter !== 'all' && rep.createdAtMs > 0) {
          const ymd = timestampToDhakaYMD(new Date(rep.createdAtMs));
          if (dateFilter === 'today' && ymd !== todayYMD) return false;
          if (dateFilter === '7d' && ymd < weekStartYMD) return false;
          if (dateFilter === '30d' && ymd < monthStartYMD) return false;
        }
        if (q) {
          const hay = `${rep.messName} ${rep.postArea} ${rep.reason} ${rep.reporterName} ${rep.targetId} ${(rep.matchedKeywords || []).join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const pRank: Record<ModerationPriority, number> = {
          critical: 0,
          high: 1,
          medium: 2,
          low: 3,
        };
        if (a.rep.status === 'open' && b.rep.status !== 'open') return -1;
        if (a.rep.status !== 'open' && b.rep.status === 'open') return 1;
        if (pRank[a.priority] !== pRank[b.priority]) {
          return pRank[a.priority] - pRank[b.priority];
        }
        return b.rep.createdAtMs - a.rep.createdAtMs;
      });
  }, [
    reports,
    repeatFlags,
    statusFilter,
    typeFilter,
    priorityFilter,
    areaFilter,
    dateFilter,
    search,
    onlyAutoFlagged,
    onlyRepeat,
    onlySpam,
  ]);

  const openVisibleIds = enriched
    .filter((x) => x.rep.status === 'open')
    .map((x) => x.rep.id);
  const allOpenSelected =
    openVisibleIds.length > 0 &&
    openVisibleIds.every((id) => selectedIds.has(id));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllOpen = () => {
    setSelectedIds((prev) => {
      if (allOpenSelected) {
        const next = new Set(prev);
        for (const id of openVisibleIds) next.delete(id);
        return next;
      }
      return new Set([...prev, ...openVisibleIds]);
    });
  };

  const resolvePreview = (rep: ToLetReport): string => {
    if (rep.targetType === 'post') {
      const p = postsById.get(rep.postId);
      if (p) return `${p.messName} · ৳${p.monthlyRent.toLocaleString('en-US')}`;
    } else if (rep.targetType === 'looking' || rep.targetType === 'tips') {
      const fp = feedPostsById.get(rep.postId);
      if (fp) return fp.title;
    } else if (rep.targetType === 'comment') {
      const c = commentsById.get(rep.targetId);
      if (c) return c.text || '—';
    } else if (rep.targetType === 'user') {
      const u = usersById[rep.targetId];
      if (u) return u.name;
    } else if (rep.targetType === 'mess') {
      const m = messesById.get(rep.messId);
      if (m) return m.name;
    }
    return rep.messName || rep.targetId;
  };

  const historyList = useMemo(() => {
    if (!historyTarget) return [];
    return reports.filter((r) =>
      historyTarget.key === 'target'
        ? r.targetId === historyTarget.id
        : r.messId === historyTarget.id
    );
  }, [historyTarget, reports]);

  const renderSlaText = (
    slaState: 'ok' | 'warn' | 'breach' | 'resolved',
    ageLabel: string
  ) => {
    if (slaState === 'breach') {
      return (
        <span className="text-[#DC2626] dark:text-[#FCA5A5] font-semibold tabular-nums">
          {ageLabel} · {bn ? 'SLA ওভার' : 'Overdue'}
        </span>
      );
    }
    if (slaState === 'warn') {
      return (
        <span className="text-[#D97706] dark:text-[#FCD34D] font-medium tabular-nums">
          {ageLabel} · {bn ? 'সতর্কতা' : 'Due soon'}
        </span>
      );
    }
    if (slaState === 'resolved') {
      return (
        <span className="text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
          {ageLabel}
        </span>
      );
    }
    return (
      <span className="text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
        {ageLabel}
      </span>
    );
  };

  const renderPrimaryActions = (rep: ToLetReport) => {
    if (!canModerate) return null;
    const isBusy = busyId === rep.id;
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {rep.status === 'open' && (
          <>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onQuickAction('report_review', rep)}
              className="min-h-[36px] px-2.5 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {bn ? 'অনুমোদন' : 'Approve'}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onQuickAction('report_dismiss', rep)}
              className="min-h-[36px] px-2.5 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] text-[11px] font-medium text-[#5B6B62] dark:text-[#98ABA0] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {bn ? 'বাতিল' : 'Dismiss'}
            </button>
          </>
        )}
        {rep.targetType === 'post' && postsById.has(rep.postId) && (
          <>
            <button
              type="button"
              onClick={() => onQuickAction('tolet_hide', rep)}
              className="min-h-[36px] px-2.5 rounded-lg border border-[#D97706]/40 text-[#B45309] dark:text-[#FCD34D] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>{bn ? 'লুকান' : 'Hide'}</span>
            </button>
            <button
              type="button"
              onClick={() => onQuickAction('tolet_remove', rep)}
              className="min-h-[36px] px-2.5 rounded-lg border border-[#DC2626]/40 text-[#DC2626] dark:text-[#FCA5A5] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{bn ? 'সরান' : 'Remove'}</span>
            </button>
          </>
        )}
        {(rep.targetType === 'looking' || rep.targetType === 'tips') &&
          feedPostsById.has(rep.postId) && (
            <>
              <button
                type="button"
                onClick={() => onQuickAction('feed_hide', rep)}
                className="min-h-[36px] px-2.5 rounded-lg border border-[#D97706]/40 text-[#B45309] dark:text-[#FCD34D] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>{bn ? 'লুকান' : 'Hide'}</span>
              </button>
              <button
                type="button"
                onClick={() => onQuickAction('feed_remove', rep)}
                className="min-h-[36px] px-2.5 rounded-lg border border-[#DC2626]/40 text-[#DC2626] dark:text-[#FCA5A5] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{bn ? 'সরান' : 'Remove'}</span>
              </button>
            </>
          )}
        {rep.targetType === 'comment' && commentsById.has(rep.targetId) && (
          <button
            type="button"
            onClick={() => onQuickAction('comment_hide', rep)}
            className="min-h-[36px] px-2.5 rounded-lg border border-[#D97706]/40 text-[#B45309] dark:text-[#FCD34D] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>{bn ? 'লুকান' : 'Hide'}</span>
          </button>
        )}
        {rep.targetType === 'user' && usersById[rep.targetId] && (
          <>
            <button
              type="button"
              onClick={() => onQuickAction('warn_user', rep)}
              className="min-h-[36px] px-2.5 rounded-lg border border-[#F97316]/50 text-[#C2410C] dark:text-[#FDBA74] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{bn ? 'সতর্ক' : 'Warn'}</span>
            </button>
            <button
              type="button"
              onClick={() => onQuickAction('ban_user', rep)}
              className="min-h-[36px] px-2.5 rounded-lg border border-[#D97706]/40 text-[#B45309] dark:text-[#FCD34D] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Ban className="w-3.5 h-3.5" />
              <span>{bn ? 'ফিড ব্যান' : 'Ban feed'}</span>
            </button>
            <button
              type="button"
              onClick={() => onQuickAction('disable_user', rep)}
              className="min-h-[36px] px-2.5 rounded-lg border border-[#DC2626]/40 text-[#DC2626] dark:text-[#FCA5A5] text-[11px] font-semibold whitespace-nowrap cursor-pointer"
            >
              {bn ? 'নিষ্ক্রিয়' : 'Disable'}
            </button>
          </>
        )}
        {rep.targetType === 'mess' && messesById.has(rep.messId) && (
          <button
            type="button"
            onClick={() => onQuickAction('disable_mess', rep)}
            className="min-h-[36px] px-2.5 rounded-lg border border-[#DC2626]/40 text-[#DC2626] dark:text-[#FCA5A5] text-[11px] font-semibold whitespace-nowrap cursor-pointer"
          >
            {bn ? 'মেস নিষ্ক্রিয়' : 'Disable mess'}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* Multi-Filter Toolbar */}
      <div className="rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-3 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-[#5B6B62] dark:text-[#98ABA0] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                bn
                  ? 'কারণ, মেস, এলাকা বা রিপোর্টকারী খুঁজুন...'
                  : 'Search reason, mess, area, reporter...'
              }
              className="w-full min-h-[40px] pl-9 pr-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) =>
              setTypeFilter(e.target.value as 'all' | ToLetReportTargetType)
            }
            className="min-h-[40px] px-2.5 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs text-[#14201A] dark:text-[#ECF3EE]"
          >
            <option value="all">{bn ? 'সব ধরন' : 'All types'}</option>
            <option value="post">{bn ? 'সিট পোস্ট' : 'Seat post'}</option>
            <option value="looking">{bn ? 'সিট খুঁজছেন' : 'Feed seeking'}</option>
            <option value="tips">{bn ? 'মেস টিপস' : 'Feed tips'}</option>
            <option value="comment">{bn ? 'মন্তব্য' : 'Comment'}</option>
            <option value="user">{bn ? 'ব্যবহারকারী' : 'User'}</option>
            <option value="mess">{bn ? 'মেস' : 'Mess'}</option>
            <option value="enquiry">{bn ? 'এনকোয়ারি' : 'Enquiry'}</option>
          </select>
          <select
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
            className="min-h-[40px] px-2.5 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs text-[#14201A] dark:text-[#ECF3EE]"
          >
            <option value="all">{bn ? 'সব এলাকা' : 'All areas'}</option>
            {areaOptions.map((area) => (
              <option key={area} value={area}>
                {area}
              </option>
            ))}
          </select>
          <select
            value={dateFilter}
            onChange={(e) =>
              setDateFilter(e.target.value as 'all' | 'today' | '7d' | '30d')
            }
            className="min-h-[40px] px-2.5 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs text-[#14201A] dark:text-[#ECF3EE]"
          >
            <option value="all">{bn ? 'সব সময়' : 'All time'}</option>
            <option value="today">{bn ? 'আজ' : 'Today'}</option>
            <option value="7d">{bn ? 'গত ৭ দিন' : 'Last 7 days'}</option>
            <option value="30d">{bn ? 'গত ৩০ দিন' : 'Last 30 days'}</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#F7F8F5] dark:bg-[#0D1612] overflow-x-auto no-scrollbar">
            {(['open', 'reviewed', 'dismissed', 'all'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[34px] px-3 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  statusFilter === st
                    ? 'bg-white dark:bg-[#13201A] text-[#0B5D3B] dark:text-[#6EE7B7] shadow-sm'
                    : 'text-[#5B6B62] dark:text-[#98ABA0] hover:text-[#14201A] dark:hover:text-[#ECF3EE]'
                }`}
              >
                {st === 'open'
                  ? bn
                    ? 'খোলা'
                    : 'Open'
                  : st === 'reviewed'
                    ? bn
                      ? 'পর্যালোচনাকৃত'
                      : 'Reviewed'
                    : st === 'dismissed'
                      ? bn
                        ? 'বাতিল'
                        : 'Dismissed'
                      : bn
                        ? 'সব'
                        : 'All'}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={priorityFilter}
              onChange={(e) =>
                setPriorityFilter(e.target.value as 'all' | ModerationPriority)
              }
              className="min-h-[34px] px-2.5 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs text-[#14201A] dark:text-[#ECF3EE]"
            >
              <option value="all">{bn ? 'সব অগ্রাধিকার' : 'All priority'}</option>
              <option value="critical">{bn ? 'জরুরি' : 'Critical'}</option>
              <option value="high">{bn ? 'উচ্চ' : 'High'}</option>
              <option value="medium">{bn ? 'মাঝারি' : 'Medium'}</option>
              <option value="low">{bn ? 'সাধারণ' : 'Low'}</option>
            </select>
            <button
              type="button"
              onClick={() => setOnlyAutoFlagged((v) => !v)}
              className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                onlyAutoFlagged
                  ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                  : 'border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62] dark:text-[#98ABA0] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24]'
              }`}
            >
              {bn ? 'অটো-ফ্ল্যাগ' : 'Auto-flagged'}
            </button>
            <button
              type="button"
              onClick={() => setOnlySpam((v) => !v)}
              className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                onlySpam
                  ? 'bg-[#F97316] text-white border-[#F97316]'
                  : 'border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62] dark:text-[#98ABA0] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24]'
              }`}
            >
              {bn ? 'স্প্যাম সন্দেহ' : 'Spam filter'}
            </button>
            <button
              type="button"
              onClick={() => setOnlyRepeat((v) => !v)}
              className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                onlyRepeat
                  ? 'bg-[#DC2626] text-white border-[#DC2626]'
                  : 'border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62] dark:text-[#98ABA0] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24]'
              }`}
            >
              {bn ? 'বারবার অভিযুক্ত' : 'Repeat only'}
            </button>
          </div>
        </div>
      </div>

      {/* Bulk Select Bar */}
      {canModerate && selectedIds.size > 0 && (
        <div className="sticky top-[calc(var(--env-bar-height)+3.5rem)] lg:top-2 z-20 rounded-xl bg-[#063D27] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-lg">
          <p className="text-xs font-semibold tabular-nums">
            {bn
              ? `${selectedIds.size}টি রিপোর্ট নির্বাচিত`
              : `${selectedIds.size} report(s) selected`}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onBulkResolve(Array.from(selectedIds), 'reviewed');
                setSelectedIds(new Set());
              }}
              className="min-h-[36px] px-3 rounded-lg bg-[#0B5D3B] hover:bg-[#0d6e45] text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              {bn ? 'সব পর্যালোচনাকৃত' : 'Bulk mark reviewed'}
            </button>
            <button
              type="button"
              onClick={() => {
                onBulkResolve(Array.from(selectedIds), 'dismissed');
                setSelectedIds(new Set());
              }}
              className="min-h-[36px] px-3 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              {bn ? 'সব বাতিল' : 'Bulk dismiss'}
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="min-h-[36px] px-2.5 rounded-lg text-xs text-white/80 hover:text-white cursor-pointer"
            >
              {bn ? 'বাতিল' : 'Clear'}
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-20 rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse"
            />
          ))}
        </div>
      ) : enriched.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] px-6 py-12 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-[#EAF4EE] dark:bg-[#162C22] flex items-center justify-center mx-auto">
            <Flag className="w-6 h-6 text-[#0B5D3B] dark:text-[#6EE7B7]" />
          </div>
          <div className="space-y-1 max-w-sm mx-auto">
            <p className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {bn
                ? 'এই ফিল্টারে কোনো রিপোর্ট পাওয়া যায়নি'
                : 'No reports match these filters'}
            </p>
            <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] leading-relaxed">
              {bn
                ? 'মডারেশন কিউ পরিষ্কার আছে। অন্য অবস্থা বা কীওয়ার্ড দেখতে ফিল্টার রিসেট করুন।'
                : 'Your queue is clean for this view. Reset filters to inspect resolved or other reports.'}
            </p>
          </div>
          {(statusFilter !== 'open' ||
            typeFilter !== 'all' ||
            priorityFilter !== 'all' ||
            areaFilter !== 'all' ||
            dateFilter !== 'all' ||
            search.trim() !== '' ||
            onlyAutoFlagged ||
            onlyRepeat ||
            onlySpam) && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter('open');
                setTypeFilter('all');
                setPriorityFilter('all');
                setAreaFilter('all');
                setDateFilter('all');
                setSearch('');
                setOnlyAutoFlagged(false);
                setOnlyRepeat(false);
                setOnlySpam(false);
              }}
              className="min-h-[38px] px-4 rounded-xl border border-[#0B5D3B]/30 bg-[#EAF4EE] dark:bg-[#162C22] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-semibold hover:bg-[#0B5D3B] hover:text-white transition-colors cursor-pointer"
            >
              {bn ? 'ফিল্টার রিসেট করুন' : 'Reset filters'}
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop Wide Table */}
          <div className="hidden lg:block rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-[#F7F8F5] dark:bg-[#0D1612] border-b border-[#E3E9E4] dark:border-[#24372E] text-[11px] font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
                <tr>
                  <th className="py-2.5 pl-3 pr-2 w-9">
                    {canModerate && openVisibleIds.length > 0 && (
                      <input
                        type="checkbox"
                        checked={allOpenSelected}
                        onChange={toggleSelectAllOpen}
                        aria-label={bn ? 'সব নির্বাচন' : 'Select all open'}
                        className="rounded cursor-pointer"
                      />
                    )}
                  </th>
                  <th className="py-2.5 px-2 whitespace-nowrap">
                    {bn ? 'অগ্রাধিকার / SLA' : 'Priority / SLA'}
                  </th>
                  <th className="py-2.5 px-2">{bn ? 'লক্ষ্য ও এলাকা' : 'Target & Area'}</th>
                  <th className="py-2.5 px-2">{bn ? 'কারণ ও রিপোর্টকারী' : 'Reason & Reporter'}</th>
                  <th className="py-2.5 px-2 whitespace-nowrap">
                    {bn ? 'পুনরাবৃত্তি' : 'History'}
                  </th>
                  <th className="py-2.5 px-2 whitespace-nowrap">{bn ? 'অবস্থা' : 'Status'}</th>
                  <th className="py-2.5 pl-2 pr-3 text-right">{bn ? 'পদক্ষেপ' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E9E4] dark:divide-[#24372E] text-xs">
                {enriched.map(({ rep, targetCount, messCount, isRepeat, age, priority }) => {
                  const pMeta = PRIORITY_META[priority];
                  return (
                    <tr
                      key={rep.id}
                      className="hover:bg-[#F7F8F5]/70 dark:hover:bg-[#192821]/60 align-top"
                    >
                      <td className="py-3 pl-3 pr-2">
                        {canModerate && rep.status === 'open' && (
                          <input
                            type="checkbox"
                            checked={selectedIds.has(rep.id)}
                            onChange={() => toggleSelect(rep.id)}
                            aria-label={rep.reason}
                            className="rounded cursor-pointer mt-0.5"
                          />
                        )}
                      </td>
                      <td className="py-3 px-2 whitespace-nowrap">
                        <div className={pMeta.cls}>{bn ? pMeta.bn : pMeta.en}</div>
                        <div className="mt-0.5 text-[11px]">
                          {renderSlaText(
                            age.slaState,
                            bn ? age.ageLabelBn : age.ageLabelEn
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-2 max-w-[220px]">
                        <div className="font-semibold text-[#14201A] dark:text-[#ECF3EE] truncate">
                          {resolvePreview(rep)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#5B6B62] dark:text-[#98ABA0] truncate">
                          {formatReportTargetTypeLabel(rep.targetType, lang)} · {rep.postArea}
                        </div>
                        {rep.targetType === 'post' && postsById.has(rep.postId) && (
                          <button
                            type="button"
                            onClick={() => onJumpToPost(rep.postId)}
                            className="mt-0.5 text-[11px] font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline cursor-pointer"
                          >
                            {bn ? 'পোস্ট খুলুন' : 'Open post'}
                          </button>
                        )}
                        {(rep.targetType === 'looking' || rep.targetType === 'tips') &&
                          feedPostsById.has(rep.postId) && (
                            <button
                              type="button"
                              onClick={() => onJumpToFeed(rep.postId)}
                              className="mt-0.5 text-[11px] font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline cursor-pointer"
                            >
                              {bn ? 'ফিডে দেখুন' : 'Open in feed'}
                            </button>
                          )}
                      </td>
                      <td className="py-3 px-2 max-w-[280px]">
                        <p className="text-[#14201A] dark:text-[#ECF3EE] leading-snug">
                          {rep.reason}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                          {bn ? 'রিপোর্টকারী:' : 'By:'} {rep.reporterName}
                          {rep.autoFlagged && (
                            <>
                              {' '}
                              ·{' '}
                              <span className="font-semibold text-[#D97706] dark:text-[#FCD34D]">
                                {bn ? 'অটো-ফ্ল্যাগ' : 'Auto-flagged'}
                              </span>
                            </>
                          )}
                        </p>
                        {rep.matchedKeywords && rep.matchedKeywords.length > 0 && (
                          <p className="mt-0.5 text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                            {bn ? 'কীওয়ার্ড:' : 'Matched:'}{' '}
                            {rep.matchedKeywords.join(', ')}
                          </p>
                        )}
                        {rep.resolutionNote && (
                          <p className="mt-0.5 text-[11px] text-[#0B5D3B] dark:text-[#6EE7B7]">
                            {bn ? 'নোট:' : 'Note:'} {rep.resolutionNote}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setHistoryTarget({
                              key: 'target',
                              id: rep.targetId,
                              label: resolvePreview(rep),
                            })
                          }
                          className={`inline-flex items-center gap-1 text-[11px] tabular-nums hover:underline cursor-pointer ${
                            isRepeat
                              ? 'font-bold text-[#DC2626] dark:text-[#FCA5A5]'
                              : 'text-[#5B6B62] dark:text-[#98ABA0]'
                          }`}
                        >
                          <History className="w-3.5 h-3.5" />
                          <span>
                            {targetCount}
                            {messCount > 1 ? ` / ${messCount}m` : ''}
                          </span>
                        </button>
                      </td>
                      <td className="py-3 px-2 whitespace-nowrap">
                        <span
                          className={
                            rep.status === 'open'
                              ? 'text-[#DC2626] dark:text-[#FCA5A5] font-semibold'
                              : rep.status === 'reviewed'
                                ? 'text-[#0B5D3B] dark:text-[#6EE7B7] font-semibold'
                                : 'text-[#5B6B62] dark:text-[#98ABA0]'
                          }
                        >
                          {rep.status === 'open'
                            ? bn
                              ? 'খোলা'
                              : 'Open'
                            : rep.status === 'reviewed'
                              ? bn
                                ? 'সম্পন্ন'
                                : 'Reviewed'
                              : bn
                                ? 'বাতিল'
                                : 'Dismissed'}
                        </span>
                        {rep.resolutionAction && (
                          <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                            {rep.resolutionAction}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pl-2 pr-3">
                        <div className="flex justify-end">{renderPrimaryActions(rep)}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="lg:hidden space-y-2.5">
            {enriched.map(({ rep, targetCount, isRepeat, age, priority }) => {
              const pMeta = PRIORITY_META[priority];
              return (
                <article
                  key={rep.id}
                  className="rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-3.5 space-y-2.5"
                >
                  <div className="flex items-start gap-2.5">
                    {canModerate && rep.status === 'open' && (
                      <input
                        type="checkbox"
                        checked={selectedIds.has(rep.id)}
                        onChange={() => toggleSelect(rep.id)}
                        className="mt-1 h-4 w-4 rounded cursor-pointer shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5 text-[11px] text-[#5B6B62] dark:text-[#98ABA0] flex-wrap">
                        <span className={pMeta.cls}>{bn ? pMeta.bn : pMeta.en}</span>
                        <span>·</span>
                        <span>{formatReportTargetTypeLabel(rep.targetType, lang)}</span>
                        <span>·</span>
                        {renderSlaText(
                          age.slaState,
                          bn ? age.ageLabelBn : age.ageLabelEn
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                        {resolvePreview(rep)}
                      </h3>
                      <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                        {rep.postArea} · {bn ? 'রিপোর্ট:' : 'By:'} {rep.reporterName}
                        {rep.autoFlagged && (
                          <>
                            {' '}
                            · <span className="text-[#D97706] font-semibold">{bn ? 'অটো' : 'Auto'}</span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs text-[#14201A] dark:text-[#ECF3EE] leading-relaxed">
                    {rep.reason}
                  </p>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                    <button
                      type="button"
                      onClick={() =>
                        setHistoryTarget({
                          key: 'target',
                          id: rep.targetId,
                          label: resolvePreview(rep),
                        })
                      }
                      className={`inline-flex items-center gap-1 tabular-nums cursor-pointer ${
                        isRepeat ? 'text-[#DC2626] dark:text-[#FCA5A5] font-bold' : ''
                      }`}
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>
                        {bn ? `${targetCount}টি রিপোর্ট` : `${targetCount} report(s)`}
                      </span>
                    </button>
                    <span className="font-semibold">
                      {rep.status === 'open'
                        ? bn
                          ? 'খোলা'
                          : 'Open'
                        : rep.status === 'reviewed'
                          ? bn
                            ? 'সম্পন্ন'
                            : 'Reviewed'
                          : bn
                            ? 'বাতিল'
                            : 'Dismissed'}
                    </span>
                  </div>

                  {renderPrimaryActions(rep)}
                </article>
              );
            })}
          </div>
        </>
      )}

      {/* Repeat Offender History Modal */}
      {historyTarget && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setHistoryTarget(null)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/55 p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[85vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-5 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                  {bn ? 'রিপোর্ট ইতিহাস' : 'Report History'}
                </h3>
                <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] truncate tabular-nums">
                  {historyTarget.label} · {historyList.length}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryTarget(null)}
                className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
              {historyList.map((hr) => (
                <div key={hr.id} className="py-2.5 space-y-0.5 text-xs">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                    <span>
                      {formatReportTargetTypeLabel(hr.targetType, lang)} · {hr.reporterName}
                    </span>
                    <span>{formatDt(hr.createdAtMs)}</span>
                  </div>
                  <p className="text-[#14201A] dark:text-[#ECF3EE]">{hr.reason}</p>
                  <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                    {hr.status}
                    {hr.resolutionNote ? ` · ${hr.resolutionNote}` : ''}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface ModerationAppealsInboxProps {
  appeals: ModerationAppeal[];
  loading: boolean;
  canModerate: boolean;
  onDecide: (appeal: ModerationAppeal, decision: 'accepted' | 'rejected') => void;
}

export const ModerationAppealsInbox: React.FC<ModerationAppealsInboxProps> = ({
  appeals,
  loading,
  canModerate,
  onDecide,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const [filter, setFilter] = useState<'pending' | 'accepted' | 'rejected' | 'all'>('pending');

  const visible = useMemo(() => {
    if (filter === 'all') return appeals;
    return appeals.filter((a) => a.status === filter);
  }, [appeals, filter]);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1 p-1 rounded-lg bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] w-fit max-w-full overflow-x-auto no-scrollbar">
        {(['pending', 'accepted', 'rejected', 'all'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setFilter(st)}
            className={`min-h-[36px] px-3 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
              filter === st
                ? 'bg-[#0B5D3B] text-white'
                : 'text-[#5B6B62] dark:text-[#98ABA0] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24]'
            }`}
          >
            {st === 'pending'
              ? bn
                ? 'অপেক্ষমাণ'
                : 'Pending'
              : st === 'accepted'
                ? bn
                  ? 'গৃহীত'
                  : 'Accepted'
                : st === 'rejected'
                  ? bn
                    ? 'প্রত্যাখ্যাত'
                    : 'Rejected'
                  : bn
                    ? 'সব'
                    : 'All'}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="h-28 rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse"
            />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] px-6 py-12 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-[#EAF4EE] dark:bg-[#162C22] flex items-center justify-center mx-auto">
            <Scale className="w-6 h-6 text-[#0B5D3B] dark:text-[#6EE7B7]" />
          </div>
          <div className="space-y-1 max-w-sm mx-auto">
            <p className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {bn ? 'কোনো আপিল পাওয়া যায়নি' : 'No appeals in this view'}
            </p>
            <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] leading-relaxed">
              {bn
                ? 'বর্তমানে এই ফিল্টারে কোনো ব্যবহারকারী বা মেস আপিল নেই।'
                : 'There are currently no user or mess appeals matching this filter.'}
            </p>
          </div>
          {filter !== 'all' && (
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="min-h-[38px] px-4 rounded-xl border border-[#0B5D3B]/30 bg-[#EAF4EE] dark:bg-[#162C22] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-semibold hover:bg-[#0B5D3B] hover:text-white transition-colors cursor-pointer"
            >
              {bn ? 'সব আপিল দেখুন' : 'Show all appeals'}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {visible.map((ap) => (
            <article
              key={ap.id}
              className="rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-2.5"
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] text-[#5B6B62] dark:text-[#98ABA0] flex-wrap tabular-nums">
                    <span className="font-semibold text-[#14201A] dark:text-[#ECF3EE]">
                      {ap.userName}
                    </span>
                    <span>·</span>
                    <span>{formatAppealTargetTypeLabel(ap.targetType, lang)}</span>
                    <span>·</span>
                    <span>{formatDt(ap.createdAtMs)}</span>
                  </div>
                  <h3 className="mt-0.5 text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                    {ap.targetLabel}
                  </h3>
                </div>
                <span
                  className={`text-xs font-semibold whitespace-nowrap ${
                    ap.status === 'pending'
                      ? 'text-[#D97706] dark:text-[#FCD34D]'
                      : ap.status === 'accepted'
                        ? 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                        : 'text-[#DC2626] dark:text-[#FCA5A5]'
                  }`}
                >
                  {ap.status === 'pending'
                    ? bn
                      ? 'পর্যালোচনায়'
                      : 'Pending'
                    : ap.status === 'accepted'
                      ? bn
                        ? 'গৃহীত (রিস্টোর)'
                        : 'Accepted (Restored)'
                      : bn
                        ? 'প্রত্যাখ্যাত'
                        : 'Rejected'}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-2.5">
                  <p className="text-[11px] font-medium text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn ? 'পূর্বের কারণ' : 'Original moderation reason'}
                  </p>
                  <p className="mt-0.5 text-[#14201A] dark:text-[#ECF3EE]">
                    {ap.originalReason || '—'}
                  </p>
                </div>
                <div className="rounded-lg bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-2.5">
                  <p className="text-[11px] font-medium text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn ? 'ব্যবহারকারীর ব্যাখ্যা' : 'User appeal statement'}
                  </p>
                  <p className="mt-0.5 text-[#14201A] dark:text-[#ECF3EE]">
                    {ap.message}
                  </p>
                </div>
              </div>

              {ap.adminNote && (
                <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                  {bn ? 'অ্যাডমিন নোট:' : 'Admin note:'} {ap.adminNote}
                </p>
              )}

              {canModerate && ap.status === 'pending' && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onDecide(ap, 'accepted')}
                    className="min-h-[42px] px-4 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{bn ? 'গ্রহণ ও ফিরিয়ে আনুন' : 'Accept & Restore'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDecide(ap, 'rejected')}
                    className="min-h-[42px] px-4 rounded-lg border border-[#DC2626]/40 text-[#DC2626] dark:text-[#FCA5A5] hover:bg-[#FEF2F2] dark:hover:bg-[#311618] text-xs font-bold whitespace-nowrap cursor-pointer"
                  >
                    {bn ? 'প্রত্যাখ্যান' : 'Reject'}
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
};

interface ModerationKeywordsPanelProps {
  keywords: string[];
  updatedByEmail: string | null;
  updatedAtMs: number;
  canModerate: boolean;
  saving: boolean;
  onSave: (nextKeywords: string[]) => void;
}

export const ModerationKeywordsPanel: React.FC<ModerationKeywordsPanelProps> = ({
  keywords,
  updatedByEmail,
  updatedAtMs,
  canModerate,
  saving,
  onSave,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const [draft, setDraft] = useState<string[]>(keywords);
  const [newWord, setNewWord] = useState('');
  const [sampleText, setSampleText] = useState('');

  React.useEffect(() => {
    setDraft(keywords);
  }, [keywords]);

  const previewMatches = useMemo(
    () => matchModerationKeywords(sampleText, draft),
    [sampleText, draft]
  );

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const parts = newWord
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    setDraft((prev) => normalizeModerationKeywords([...prev, ...parts]));
    setNewWord('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
      <div className="lg:col-span-2 rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-4">
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
            {bn ? 'কীওয়ার্ড অটো-ফ্ল্যাগ তালিকা' : 'Keyword Auto-Flag List'}
          </h3>
          <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
            {bn
              ? 'কোনো পোস্ট বা মন্তব্যে এই শব্দগুলো মিললে কেবল রিপোর্ট কিউতে ফ্ল্যাগ যুক্ত হবে — কখনো স্বয়ংক্রিয়ভাবে মুছে বা লুকানো হবে না।'
              : 'Matches only add an auto-flagged item to the report queue. Content is never auto-deleted or hidden.'}
          </p>
        </div>

        {canModerate && (
          <form onSubmit={handleAdd} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newWord}
              onChange={(e) => setNewWord(e.target.value)}
              placeholder={
                bn
                  ? 'কীওয়ার্ড লিখুন (কমা দিয়ে একাধিক)...'
                  : 'Add keyword(s), comma separated...'
              }
              className="flex-1 min-h-[42px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
            />
            <button
              type="submit"
              className="min-h-[42px] px-4 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{bn ? 'যোগ করুন' : 'Add'}</span>
            </button>
          </form>
        )}

        <div className="flex flex-wrap gap-2">
          {draft.length === 0 ? (
            <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
              {bn
                ? 'এখনো কোনো কীওয়ার্ড সংরক্ষিত নেই।'
                : 'No keywords saved yet.'}
            </p>
          ) : (
            draft.map((kw) => (
              <span
                key={kw}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] px-2.5 py-1.5 text-xs text-[#14201A] dark:text-[#ECF3EE]"
              >
                <span>{kw}</span>
                {canModerate && (
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => prev.filter((item) => item !== kw))
                    }
                    aria-label={bn ? 'সরান' : 'Remove'}
                    className="text-[#5B6B62] hover:text-[#DC2626] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </span>
            ))
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E3E9E4] dark:border-[#24372E]">
          <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
            {draft.length}/100
            {updatedByEmail ? ` · ${updatedByEmail} · ${formatDt(updatedAtMs)}` : ''}
          </div>
          {canModerate && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) =>
                    normalizeModerationKeywords([
                      ...prev,
                      ...SUGGESTED_MODERATION_KEYWORDS,
                    ])
                  )
                }
                className="min-h-[40px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#F97316]" />
                <span>{bn ? 'প্রস্তাবিত তালিকা' : 'Load suggestions'}</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => onSave(draft)}
                className="min-h-[40px] px-4 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>{bn ? 'সংরক্ষণ করুন' : 'Save keywords'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-3">
        <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
          {bn ? 'ম্যাচ প্রিভিউ' : 'Match Tester'}
        </h3>
        <textarea
          rows={4}
          value={sampleText}
          onChange={(e) => setSampleText(e.target.value)}
          placeholder={
            bn
              ? 'যেকোনো পোস্ট বা মন্তব্যের নমুনা লিখুন...'
              : 'Paste sample text to test keyword flags...'
          }
          className="w-full rounded-lg border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] p-3 text-xs text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
        />
        <div className="text-xs">
          {!sampleText.trim() ? (
            <p className="text-[#5B6B62] dark:text-[#98ABA0]">
              {bn
                ? 'কোনো শব্দ মিলবে কি না এখানে যাচাই করুন।'
                : 'Enter text above to preview matches.'}
            </p>
          ) : previewMatches.length === 0 ? (
            <p className="text-[#0B5D3B] dark:text-[#6EE7B7] font-medium">
              {bn ? 'কোনো ফ্ল্যাগ কীওয়ার্ড মেলেনি।' : 'No keyword flags matched.'}
            </p>
          ) : (
            <p className="text-[#D97706] dark:text-[#FCD34D] font-semibold">
              {bn ? 'ফ্ল্যাগ হবে:' : 'Would flag:'} {previewMatches.join(', ')}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
