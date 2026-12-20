import { getToLetDaysRemaining, type ToLetEnquiry, type ToLetPost, type ToLetStatus } from './toLetEngine';

export type PostAnalyticsEvent = 'views' | 'enquiries' | 'interests' | 'saves' | 'shares';

export interface PostDailyBucket {
  views?: number;
  enquiries?: number;
  interests?: number;
  saves?: number;
  shares?: number;
}

export interface ToLetPostStats {
  postId: string;
  messId: string;
  views: number;
  enquiries: number;
  interests: number;
  saves: number;
  shares: number;
  daily: Record<string, PostDailyBucket>;
  updatedAtMs: number;
}

export interface DailyChartPoint {
  ymd: string;
  label: string;
  views: number;
  enquiries: number;
  interests: number;
  saves: number;
  shares: number;
  total: number;
}

export interface ManagerAnalyticsSummary {
  activePosts: number;
  totalPosts: number;
  totalViews: number;
  totalEnquiries: number;
  totalInterests: number;
  totalSaves: number;
  totalShares: number;
  respondedEnquiries: number;
  responseRate: number;
}

export interface PostAnalyticsRow {
  postId: string;
  area: string;
  type: ToLetPost['type'];
  monthlyRent: number;
  status: ToLetStatus;
  daysLeft: number;
  views: number;
  enquiries: number;
  interests: number;
  saves: number;
  shares: number;
}

function safeNonNegInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const parts = ymd.split('-').map((n) => Number(n));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return ymd;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Aggregates real daily buckets across one or more To-Let posts for the last 7 or 30 days.
 * Never fabricates numbers — missing days remain 0.
 */
export function aggregateDailyBuckets(
  statsList: ReadonlyArray<ToLetPostStats>,
  days: 7 | 30,
  todayYMD: string
): DailyChartPoint[] {
  const points: DailyChartPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const ymd = shiftYmd(todayYMD, -i);
    let views = 0;
    let enquiries = 0;
    let interests = 0;
    let saves = 0;
    let shares = 0;
    for (const s of statsList) {
      const b = s.daily?.[ymd];
      if (!b) continue;
      views += safeNonNegInt(b.views);
      enquiries += safeNonNegInt(b.enquiries);
      interests += safeNonNegInt(b.interests);
      saves += safeNonNegInt(b.saves);
      shares += safeNonNegInt(b.shares);
    }
    const dayNum = ymd.slice(8, 10);
    const monNum = ymd.slice(5, 7);
    points.push({
      ymd,
      label: days === 7 ? `${dayNum}/${monNum}` : dayNum,
      views,
      enquiries,
      interests,
      saves,
      shares,
      total: views + enquiries + interests + saves + shares,
    });
  }
  return points;
}

/**
 * Computes manager-facing summary strictly from real posts, stats docs, and enquiry threads.
 * Response rate = enquiries where manager decided or replied / total non-withdrawn to-let enquiries.
 */
export function computeManagerSummary(
  posts: ReadonlyArray<ToLetPost>,
  statsByPost: Readonly<Record<string, ToLetPostStats>>,
  enquiries: ReadonlyArray<ToLetEnquiry>
): ManagerAnalyticsSummary {
  const activePosts = posts.filter((p) => p.status === 'published').length;
  let totalViews = 0;
  let totalStatsEnquiries = 0;
  let totalInterests = 0;
  let totalSaves = 0;
  let totalShares = 0;

  for (const post of posts) {
    const s = statsByPost[post.id];
    if (!s) continue;
    totalViews += safeNonNegInt(s.views);
    totalStatsEnquiries += safeNonNegInt(s.enquiries);
    totalInterests += safeNonNegInt(s.interests);
    totalSaves += safeNonNegInt(s.saves);
    totalShares += safeNonNegInt(s.shares);
  }

  const realToLetEnquiries = enquiries.filter((e) => e.targetType !== 'looking');
  const totalEnquiries = Math.max(realToLetEnquiries.length, totalStatsEnquiries);
  const nonWithdrawn = realToLetEnquiries.filter((e) => e.status !== 'withdrawn');
  const respondedEnquiries = nonWithdrawn.filter(
    (e) =>
      e.status === 'accepted' ||
      e.status === 'declined' ||
      Boolean(e.decidedBy) ||
      (e.lastMessageSenderUid && e.lastMessageSenderUid === e.managerUid)
  ).length;
  const responseRate =
    nonWithdrawn.length > 0
      ? Math.round((respondedEnquiries / nonWithdrawn.length) * 100)
      : 0;

  return {
    activePosts,
    totalPosts: posts.length,
    totalViews,
    totalEnquiries,
    totalInterests,
    totalSaves,
    totalShares,
    respondedEnquiries,
    responseRate,
  };
}

export function mergePostAnalyticsRow(
  post: ToLetPost,
  stats: ToLetPostStats | undefined,
  enquiries: ReadonlyArray<ToLetEnquiry>,
  nowMs: number = Date.now()
): PostAnalyticsRow {
  const threadCount = enquiries.filter(
    (e) => e.targetType !== 'looking' && e.postId === post.id
  ).length;
  return {
    postId: post.id,
    area: post.area,
    type: post.type,
    monthlyRent: post.monthlyRent,
    status: post.status,
    daysLeft: getToLetDaysRemaining(post, nowMs),
    views: safeNonNegInt(stats?.views),
    enquiries: Math.max(safeNonNegInt(stats?.enquiries), threadCount),
    interests: safeNonNegInt(stats?.interests),
    saves: safeNonNegInt(stats?.saves),
    shares: safeNonNegInt(stats?.shares),
  };
}
