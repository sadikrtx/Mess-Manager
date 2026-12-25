import { escapeCsvCell } from './adminIntelligenceEngine';
import {
  classifyMessStatus,
  getMessDaysIdle,
  type MessLifecycleBucket,
} from './adminIntelligenceEngine';
import {
  addDaysYMD,
  diffDaysYMD,
  formatShortDayMonth,
  getTodayDhakaYMD,
  timestampToDhakaYMD,
} from './dateUtils';
import { isToLetPostExpired } from './toLetEngine';
import type { AdminMessSummary, AdminUserSummary } from './adminService';
import type { AppLanguage } from './i18n';
import { normalizeCanonicalArea } from './areaDiscoveryEngine';
import { Timestamp } from 'firebase/firestore';

export type AnalyticsRangePreset = '7d' | '30d' | '90d' | 'all' | 'custom';

export interface ResolvedAnalyticsRange {
  preset: AnalyticsRangePreset;
  startYMD: string;
  endYMD: string;
  prevStartYMD: string;
  prevEndYMD: string;
  daysCount: number;
  startMs: number;
  endMs: number;
  prevStartMs: number;
  prevEndMs: number;
  label: string;
  compareLabel: string;
}

export interface AnalyticsToLetPost {
  id: string;
  messId: string;
  area: string;
  status: string;
  seatsTotal: number;
  seatsRemaining: number;
  createdAtMs: number | null;
  publishedAtMs: number | null;
  createdYMD: string | null;
  publishedYMD: string | null;
  expiresAtMs: number;
}

export interface AnalyticsToLetStatsDoc {
  postId: string;
  messId: string;
  views: number;
  enquiries: number;
  interests: number;
  saves: number;
  shares: number;
  daily: Record<
    string,
    {
      views: number;
      enquiries: number;
      interests: number;
      saves: number;
      shares: number;
    }
  >;
}

export interface AnalyticsMemberRecord {
  id: string;
  messId: string;
  uid: string | null;
  isOffline: boolean;
  status: 'active' | 'left';
  role: 'manager' | 'member';
  joinedAtMs: number | null;
  joinedYMD: string | null;
}

export interface AnalyticsMessPerfDoc {
  messId: string;
  messName?: string;
  area: string;
  foodRatingAvg: number | null;
  foodRatingCount: number;
  hisabClarityPct: number | null;
  closedMonthsCount: number;
  totalMonthsTracked: number;
  activeMembersCount: number;
  avgMealRate?: number | null;
  mealRateTrend?: 'up' | 'down' | 'stable' | 'none';
}

export interface AnalyticsFeedPostRecord {
  id: string;
  type: 'looking' | 'tips' | 'post' | 'admin';
  area: string;
  status: string;
  shareCount: number;
  createdAtMs: number | null;
  createdYMD: string | null;
}

export interface AnalyticsFeedCommentRecord {
  id: string;
  deleted: boolean;
  hidden: boolean;
  createdAtMs: number | null;
  createdYMD: string | null;
}

export interface AnalyticsFeedInterestRecord {
  id: string;
  createdAtMs: number | null;
  createdYMD: string | null;
}

export interface FeedEngagementSummary {
  postsTotal: number;
  lookingPosts: number;
  tipsPosts: number;
  otherPosts: number;
  commentsCount: number;
  interestsCount: number;
  sharesCount: number;
  prevPostsTotal: number;
  prevCommentsCount: number;
  prevSharesCount: number;
  feedReadable: boolean;
}

export interface DemandSupplyAreaRow {
  area: string;
  demandCount: number;
  supplySeats: number;
  supplyPosts: number;
  enquiries: number;
  gap: number;
}

export interface AnalyticsInsightCard {
  id: string;
  tone: 'positive' | 'warning' | 'neutral';
  titleBn: string;
  titleEn: string;
  detailBn: string;
  detailEn: string;
  tabTarget?: 'areas' | 'messes' | 'users' | 'feed-studio' | 'to-let';
}

export interface MetricDelta {
  current: number;
  previous: number;
  diff: number;
  pct: number | null;
  direction: 'up' | 'down' | 'flat';
}

export interface GrowthSeriesBucket {
  key: string;
  label: string;
  startYMD: string;
  endYMD: string;
  newUsers: number;
  newMesses: number;
  cumUsers: number;
  cumMesses: number;
  activeMesses: number;
}

export interface RetentionCohortRow {
  weekStartYMD: string;
  weekLabel: string;
  joined: number;
  eligible7d: number;
  retained7d: number;
  rate7d: number | null;
  eligible30d: number;
  retained30d: number;
  rate30d: number | null;
}

export interface RetentionSummary {
  totalUsers: number;
  eligible7d: number;
  retained7d: number;
  rate7d: number | null;
  eligible30d: number;
  retained30d: number;
  rate30d: number | null;
  stillActive30dCount: number;
  stillActive30dPct: number | null;
  cohorts: RetentionCohortRow[];
}

export type AreaSortKey =
  | 'area'
  | 'messCount'
  | 'activeMessCount'
  | 'appUsers'
  | 'totalMembers'
  | 'publishedPosts'
  | 'vacantSeats'
  | 'views'
  | 'enquiries';

export interface AreaAnalyticsRow {
  area: string;
  messCount: number;
  activeMessCount: number;
  appUsers: number;
  totalMembers: number;
  publishedPosts: number;
  vacantSeats: number;
  views: number;
  enquiries: number;
  interests: number;
}

export interface SeatFunnelSummary {
  postsCount: number;
  viewsCount: number;
  enquiriesCount: number;
  interestsCount: number;
  savesCount: number;
  sharesCount: number;
  joinsCount: number;
  viewPerPost: number | null;
  enqPerViewPct: number | null;
  joinPerEnqPct: number | null;
  joinPerPostPct: number | null;
  statsAvailable: boolean;
}

export interface ChurnRiskMessRow {
  id: string;
  name: string;
  area: string;
  managerName: string;
  managerEmail: string;
  memberCount: number;
  messIdleDays: number | null;
  managerIdleDays: number | null;
  status: MessLifecycleBucket;
  noActivity14d: boolean;
  managerInactive14d: boolean;
  lastActivityAtMs: number | null;
  managerLastActiveAtMs: number | null;
}

export interface PublicTransparencySummary {
  reportingMesses: number;
  totalClosedMonths: number;
  totalTrackedMonths: number;
  avgClarityPct: number | null;
  avgFoodRating: number | null;
  totalFoodRatings: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

export function ymdToDhakaStartMs(ymd: string): number {
  const [y, m, d] = ymd.split('-').map((n) => Number.parseInt(n, 10) || 1);
  return Date.UTC(y, m - 1, d, 0, 0, 0, 0) - DHAKA_OFFSET_MS;
}

export function ymdToDhakaEndMs(ymd: string): number {
  return ymdToDhakaStartMs(ymd) + DAY_MS - 1;
}

export function msToDhakaYMD(ms: number | null | undefined): string | null {
  if (!ms || !Number.isFinite(ms)) return null;
  try {
    return timestampToDhakaYMD(Timestamp.fromMillis(ms));
  } catch {
    return null;
  }
}

export function resolveAnalyticsRange(
  preset: AnalyticsRangePreset,
  customFrom: string,
  customTo: string,
  earliestYMD: string | null,
  lang: AppLanguage,
  todayYMD: string = getTodayDhakaYMD()
): ResolvedAnalyticsRange {
  let startYMD: string;
  let endYMD = todayYMD;

  if (preset === '7d') {
    startYMD = addDaysYMD(todayYMD, -6);
  } else if (preset === '30d') {
    startYMD = addDaysYMD(todayYMD, -29);
  } else if (preset === '90d') {
    startYMD = addDaysYMD(todayYMD, -89);
  } else if (preset === 'custom') {
    const validFrom = /^\d{4}-\d{2}-\d{2}$/.test(customFrom)
      ? customFrom
      : addDaysYMD(todayYMD, -29);
    const validTo = /^\d{4}-\d{2}-\d{2}$/.test(customTo) ? customTo : todayYMD;
    if (validFrom <= validTo) {
      startYMD = validFrom;
      endYMD = validTo > todayYMD ? todayYMD : validTo;
    } else {
      startYMD = validTo;
      endYMD = validFrom > todayYMD ? todayYMD : validFrom;
    }
  } else {
    // 'all'
    startYMD =
      earliestYMD && /^\d{4}-\d{2}-\d{2}$/.test(earliestYMD) && earliestYMD <= todayYMD
        ? earliestYMD
        : addDaysYMD(todayYMD, -89);
  }

  const rawDays = diffDaysYMD(startYMD, endYMD) + 1;
  const daysCount = Math.max(1, rawDays);

  // For 'all', compare last 30d vs prior 30d so delta remains meaningful & honest
  const compareDays = preset === 'all' ? 30 : daysCount;
  const prevEndYMD =
    preset === 'all' ? addDaysYMD(todayYMD, -30) : addDaysYMD(startYMD, -1);
  const prevStartYMD = addDaysYMD(prevEndYMD, -(compareDays - 1));

  const label =
    preset === 'all'
      ? lang === 'en'
        ? `All time (${formatShortDayMonth(startYMD)} – ${formatShortDayMonth(endYMD)})`
        : `সর্বমোট (${formatShortDayMonth(startYMD)} – ${formatShortDayMonth(endYMD)})`
      : `${formatShortDayMonth(startYMD)} – ${formatShortDayMonth(endYMD)}`;

  const compareLabel =
    preset === 'all'
      ? lang === 'en'
        ? 'vs prior 30d'
        : 'আগের ৩০ দিনের তুলনায়'
      : lang === 'en'
        ? `vs ${formatShortDayMonth(prevStartYMD)} – ${formatShortDayMonth(prevEndYMD)}`
        : `${formatShortDayMonth(prevStartYMD)} – ${formatShortDayMonth(prevEndYMD)} এর তুলনায়`;

  return {
    preset,
    startYMD,
    endYMD,
    prevStartYMD,
    prevEndYMD,
    daysCount,
    startMs: ymdToDhakaStartMs(startYMD),
    endMs: ymdToDhakaEndMs(endYMD),
    prevStartMs: ymdToDhakaStartMs(prevStartYMD),
    prevEndMs: ymdToDhakaEndMs(prevEndYMD),
    label,
    compareLabel,
  };
}

export function computeDelta(current: number, previous: number): MetricDelta {
  const diff = current - previous;
  const pct =
    previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;
  const direction: MetricDelta['direction'] =
    diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
  return { current, previous, diff, pct, direction };
}

function inYmdRange(ymd: string | null | undefined, start: string, end: string): boolean {
  return Boolean(ymd && ymd >= start && ymd <= end);
}

export function buildGrowthSeries(
  users: ReadonlyArray<Pick<AdminUserSummary, 'createdYMD'>>,
  messes: ReadonlyArray<Pick<AdminMessSummary, 'createdYMD' | 'lastActivityAtMs'>>,
  range: ResolvedAnalyticsRange
): {
  buckets: GrowthSeriesBucket[];
  maxDaily: number;
  maxCum: number;
  totalNewUsers: number;
  totalNewMesses: number;
  prevNewUsers: number;
  prevNewMesses: number;
  maxActiveMesses: number;
} {
  // Adaptive bucket size so wide custom/'all' ranges stay readable without cramped SVG ticks
  const stepDays =
    range.daysCount <= 45 ? 1 : range.daysCount <= 120 ? 3 : range.daysCount <= 240 ? 7 : 14;

  const buckets: GrowthSeriesBucket[] = [];
  let cursor = range.startYMD;
  while (cursor <= range.endYMD) {
    const tentativeEnd = addDaysYMD(cursor, stepDays - 1);
    const bucketEnd = tentativeEnd > range.endYMD ? range.endYMD : tentativeEnd;
    buckets.push({
      key: cursor,
      label:
        stepDays === 1
          ? formatShortDayMonth(cursor)
          : `${formatShortDayMonth(cursor)}`,
      startYMD: cursor,
      endYMD: bucketEnd,
      newUsers: 0,
      newMesses: 0,
      cumUsers: 0,
      cumMesses: 0,
      activeMesses: 0,
    });
    cursor = addDaysYMD(bucketEnd, 1);
  }

  let baseUsers = 0;
  let baseMesses = 0;
  let totalNewUsers = 0;
  let totalNewMesses = 0;
  let prevNewUsers = 0;
  let prevNewMesses = 0;

  const compareStart =
    range.preset === 'all' ? addDaysYMD(range.endYMD, -29) : range.startYMD;
  const compareEnd = range.endYMD;

  for (const u of users) {
    const ymd = u.createdYMD;
    if (!ymd) continue;
    if (ymd < range.startYMD) baseUsers += 1;
    if (inYmdRange(ymd, compareStart, compareEnd)) totalNewUsers += 1;
    if (inYmdRange(ymd, range.prevStartYMD, range.prevEndYMD)) prevNewUsers += 1;
    if (inYmdRange(ymd, range.startYMD, range.endYMD)) {
      const target = buckets.find((b) => ymd >= b.startYMD && ymd <= b.endYMD);
      if (target) target.newUsers += 1;
    }
  }

  for (const m of messes) {
    const ymd = m.createdYMD;
    if (ymd) {
      if (ymd < range.startYMD) baseMesses += 1;
      if (inYmdRange(ymd, compareStart, compareEnd)) totalNewMesses += 1;
      if (inYmdRange(ymd, range.prevStartYMD, range.prevEndYMD)) prevNewMesses += 1;
      if (inYmdRange(ymd, range.startYMD, range.endYMD)) {
        const target = buckets.find((b) => ymd >= b.startYMD && ymd <= b.endYMD);
        if (target) target.newMesses += 1;
      }
    }

    const activeYMD = msToDhakaYMD(m.lastActivityAtMs);
    if (activeYMD && inYmdRange(activeYMD, range.startYMD, range.endYMD)) {
      const target = buckets.find(
        (b) => activeYMD >= b.startYMD && activeYMD <= b.endYMD
      );
      if (target) target.activeMesses += 1;
    }
  }

  let runningUsers = baseUsers;
  let runningMesses = baseMesses;
  let maxDaily = 0;
  let maxCum = 0;
  let maxActiveMesses = 0;

  for (const b of buckets) {
    runningUsers += b.newUsers;
    runningMesses += b.newMesses;
    b.cumUsers = runningUsers;
    b.cumMesses = runningMesses;
    maxDaily = Math.max(maxDaily, b.newUsers, b.newMesses);
    maxCum = Math.max(maxCum, b.cumUsers, b.cumMesses);
    maxActiveMesses = Math.max(maxActiveMesses, b.activeMesses);
  }

  return {
    buckets,
    maxDaily,
    maxCum,
    totalNewUsers,
    totalNewMesses,
    prevNewUsers,
    prevNewMesses,
    maxActiveMesses,
  };
}

function getIsoWeekStartYMD(ymd: string): string {
  const [y, m, d] = ymd.split('-').map((n) => Number.parseInt(n, 10) || 1);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  const offset = day === 0 ? -6 : 1 - day; // Monday start
  return addDaysYMD(ymd, offset);
}

/**
 * Computes real joined -> active 7d/30d retention using users' real createdAtMs and lastActiveAtMs.
 * Never fabricates retention when users are too new for a cohort window.
 */
export function computeRetentionStats(
  users: ReadonlyArray<Pick<AdminUserSummary, 'createdAtMs' | 'createdYMD' | 'lastActiveAtMs'>>,
  nowMs: number = Date.now()
): RetentionSummary {
  let eligible7d = 0;
  let retained7d = 0;
  let eligible30d = 0;
  let retained30d = 0;
  let stillActive30dCount = 0;

  const cohortMap = new Map<
    string,
    {
      joined: number;
      eligible7d: number;
      retained7d: number;
      eligible30d: number;
      retained30d: number;
    }
  >();

  for (const u of users) {
    if (
      u.lastActiveAtMs &&
      Number.isFinite(u.lastActiveAtMs) &&
      nowMs - u.lastActiveAtMs <= 30 * DAY_MS
    ) {
      stillActive30dCount += 1;
    }

    if (!u.createdAtMs || !Number.isFinite(u.createdAtMs)) continue;
    const ageMs = nowMs - u.createdAtMs;
    const isElig7 = ageMs >= 7 * DAY_MS;
    const isElig30 = ageMs >= 30 * DAY_MS;
    const lastMs = u.lastActiveAtMs && Number.isFinite(u.lastActiveAtMs) ? u.lastActiveAtMs : null;
    const spanMs = lastMs !== null ? lastMs - u.createdAtMs : -1;

    const isRet7 = isElig7 && spanMs >= 7 * DAY_MS;
    const isRet30 = isElig30 && spanMs >= 30 * DAY_MS;

    if (isElig7) {
      eligible7d += 1;
      if (isRet7) retained7d += 1;
    }
    if (isElig30) {
      eligible30d += 1;
      if (isRet30) retained30d += 1;
    }

    const ymd = u.createdYMD ?? msToDhakaYMD(u.createdAtMs);
    if (!ymd) continue;
    const weekStart = getIsoWeekStartYMD(ymd);
    const prev = cohortMap.get(weekStart) ?? {
      joined: 0,
      eligible7d: 0,
      retained7d: 0,
      eligible30d: 0,
      retained30d: 0,
    };
    prev.joined += 1;
    if (isElig7) {
      prev.eligible7d += 1;
      if (isRet7) prev.retained7d += 1;
    }
    if (isElig30) {
      prev.eligible30d += 1;
      if (isRet30) prev.retained30d += 1;
    }
    cohortMap.set(weekStart, prev);
  }

  const cohorts: RetentionCohortRow[] = Array.from(cohortMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 12)
    .map(([weekStartYMD, c]) => ({
      weekStartYMD,
      weekLabel: formatShortDayMonth(weekStartYMD),
      joined: c.joined,
      eligible7d: c.eligible7d,
      retained7d: c.retained7d,
      rate7d: c.eligible7d > 0 ? Math.round((c.retained7d / c.eligible7d) * 100) : null,
      eligible30d: c.eligible30d,
      retained30d: c.retained30d,
      rate30d: c.eligible30d > 0 ? Math.round((c.retained30d / c.eligible30d) * 100) : null,
    }));

  return {
    totalUsers: users.length,
    eligible7d,
    retained7d,
    rate7d: eligible7d > 0 ? Math.round((retained7d / eligible7d) * 100) : null,
    eligible30d,
    retained30d,
    rate30d: eligible30d > 0 ? Math.round((retained30d / eligible30d) * 100) : null,
    stillActive30dCount,
    stillActive30dPct:
      users.length > 0 ? Math.round((stillActive30dCount / users.length) * 100) : null,
    cohorts,
  };
}

function sumStatsForRange(
  stat: AnalyticsToLetStatsDoc,
  startYMD: string,
  endYMD: string,
  useAllTime: boolean
): {
  views: number;
  enquiries: number;
  interests: number;
  saves: number;
  shares: number;
} {
  if (useAllTime) {
    return {
      views: stat.views,
      enquiries: stat.enquiries,
      interests: stat.interests,
      saves: stat.saves,
      shares: stat.shares,
    };
  }
  let views = 0;
  let enquiries = 0;
  let interests = 0;
  let saves = 0;
  let shares = 0;
  for (const [ymd, bucket] of Object.entries(stat.daily)) {
    if (ymd >= startYMD && ymd <= endYMD) {
      views += bucket.views;
      enquiries += bucket.enquiries;
      interests += bucket.interests;
      saves += bucket.saves;
      shares += bucket.shares;
    }
  }
  return { views, enquiries, interests, saves, shares };
}

export function computeAreaAnalytics(params: {
  messes: ReadonlyArray<AdminMessSummary>;
  members: ReadonlyArray<AnalyticsMemberRecord>;
  posts: ReadonlyArray<AnalyticsToLetPost>;
  statsByPostId: Map<string, AnalyticsToLetStatsDoc>;
  range: ResolvedAnalyticsRange;
  nowMs?: number;
  unassignedLabel?: string;
  lang?: AppLanguage;
}): AreaAnalyticsRow[] {
  const nowMs = params.nowMs ?? Date.now();
  const unassigned = params.unassignedLabel ?? 'অন্যান্য';
  const lang: AppLanguage = params.lang ?? 'bn';
  const useAllTime = params.range.preset === 'all';

  const messAreaMap = new Map<string, string>();
  const rowMap = new Map<
    string,
    {
      messCount: number;
      activeMessCount: number;
      appUserSet: Set<string>;
      totalMembers: number;
      publishedPosts: number;
      vacantSeats: number;
      views: number;
      enquiries: number;
      interests: number;
    }
  >();

  const ensureRow = (rawArea: string) => {
    const key = normalizeCanonicalArea(rawArea, lang, unassigned);
    let entry = rowMap.get(key);
    if (!entry) {
      entry = {
        messCount: 0,
        activeMessCount: 0,
        appUserSet: new Set<string>(),
        totalMembers: 0,
        publishedPosts: 0,
        vacantSeats: 0,
        views: 0,
        enquiries: 0,
        interests: 0,
      };
      rowMap.set(key, entry);
    }
    return { key, entry };
  };

  for (const m of params.messes) {
    const { key, entry } = ensureRow(m.area);
    messAreaMap.set(m.id, key);
    entry.messCount += 1;
    const status = m.activityStatus ?? classifyMessStatus(m, nowMs);
    if (status === 'active' || status === 'slow') {
      entry.activeMessCount += 1;
    }
  }

  for (const mem of params.members) {
    const areaKey = messAreaMap.get(mem.messId) ?? unassigned;
    const { entry } = ensureRow(areaKey);
    entry.totalMembers += 1;
    if (mem.uid && !mem.isOffline && mem.status === 'active') {
      entry.appUserSet.add(mem.uid);
    }
  }

  for (const p of params.posts) {
    const areaName = p.area.trim() || messAreaMap.get(p.messId) || unassigned;
    const { entry } = ensureRow(areaName);
    if (
      p.status === 'published' &&
      p.seatsRemaining >= 1 &&
      !isToLetPostExpired({ status: 'published', expiresAtMs: p.expiresAtMs }, nowMs)
    ) {
      entry.publishedPosts += 1;
      entry.vacantSeats += Math.floor(p.seatsRemaining);
    }
    const stat = params.statsByPostId.get(p.id);
    if (stat) {
      const s = sumStatsForRange(
        stat,
        params.range.startYMD,
        params.range.endYMD,
        useAllTime
      );
      entry.views += s.views;
      entry.enquiries += s.enquiries;
      entry.interests += s.interests;
    }
  }

  return Array.from(rowMap.entries())
    .map(([area, e]) => ({
      area,
      messCount: e.messCount,
      activeMessCount: e.activeMessCount,
      appUsers: e.appUserSet.size,
      totalMembers: e.totalMembers,
      publishedPosts: e.publishedPosts,
      vacantSeats: e.vacantSeats,
      views: e.views,
      enquiries: e.enquiries,
      interests: e.interests,
    }))
    .sort((a, b) => b.messCount - a.messCount || b.vacantSeats - a.vacantSeats || a.area.localeCompare(b.area));
}

export function computeSeatFunnel(params: {
  messes: ReadonlyArray<AdminMessSummary>;
  posts: ReadonlyArray<AnalyticsToLetPost>;
  statsList: ReadonlyArray<AnalyticsToLetStatsDoc>;
  statsReadable: boolean;
  members: ReadonlyArray<AnalyticsMemberRecord>;
  range: ResolvedAnalyticsRange;
}): {
  current: SeatFunnelSummary;
  prevEnquiries: number;
  prevSeatsPublished: number;
  totalVacantSeatsNow: number;
  totalEnquiriesAllTime: number;
} {
  const useAllTime = params.range.preset === 'all';
  const compareStart =
    useAllTime ? addDaysYMD(params.range.endYMD, -29) : params.range.startYMD;
  const compareEnd = params.range.endYMD;

  const messCreatorById = new Map<string, string>();
  for (const m of params.messes) {
    messCreatorById.set(m.id, m.createdBy);
  }

  let postsCount = 0;
  let prevSeatsPublished = 0;
  let totalVacantSeatsNow = 0;
  const nowMs = Date.now();

  for (const p of params.posts) {
    if (
      p.status === 'published' &&
      p.seatsRemaining >= 1 &&
      !isToLetPostExpired({ status: 'published', expiresAtMs: p.expiresAtMs }, nowMs)
    ) {
      totalVacantSeatsNow += Math.floor(p.seatsRemaining);
    }
    const postYMD = p.publishedYMD ?? p.createdYMD;
    if (p.status !== 'draft') {
      if (useAllTime || inYmdRange(postYMD, params.range.startYMD, params.range.endYMD)) {
        postsCount += 1;
      }
      if (inYmdRange(postYMD, params.range.prevStartYMD, params.range.prevEndYMD)) {
        prevSeatsPublished += Math.max(0, p.seatsTotal || p.seatsRemaining);
      }
    }
  }

  let viewsCount = 0;
  let enquiriesCount = 0;
  let interestsCount = 0;
  let savesCount = 0;
  let sharesCount = 0;
  let prevEnquiries = 0;
  let totalEnquiriesAllTime = 0;

  for (const st of params.statsList) {
    totalEnquiriesAllTime += st.enquiries;
    const s = sumStatsForRange(
      st,
      params.range.startYMD,
      params.range.endYMD,
      useAllTime
    );
    viewsCount += s.views;
    enquiriesCount += s.enquiries;
    interestsCount += s.interests;
    savesCount += s.saves;
    sharesCount += s.shares;

    const pSum = sumStatsForRange(
      st,
      params.range.prevStartYMD,
      params.range.prevEndYMD,
      false
    );
    prevEnquiries += pSum.enquiries;
  }

  // Real app-member joins excluding mess creators (safe non-PII conversion proxy)
  let joinsCount = 0;
  for (const mem of params.members) {
    if (mem.isOffline || !mem.uid || mem.status !== 'active') continue;
    if (messCreatorById.get(mem.messId) === mem.uid) continue;
    if (
      useAllTime ||
      inYmdRange(mem.joinedYMD, compareStart, compareEnd)
    ) {
      joinsCount += 1;
    }
  }

  return {
    current: {
      postsCount,
      viewsCount,
      enquiriesCount,
      interestsCount,
      savesCount,
      sharesCount,
      joinsCount,
      viewPerPost: postsCount > 0 ? Math.round((viewsCount / postsCount) * 10) / 10 : null,
      enqPerViewPct: viewsCount > 0 ? Math.round((enquiriesCount / viewsCount) * 1000) / 10 : null,
      joinPerEnqPct: enquiriesCount > 0 ? Math.round((joinsCount / enquiriesCount) * 1000) / 10 : null,
      joinPerPostPct: postsCount > 0 ? Math.round((joinsCount / postsCount) * 1000) / 10 : null,
      statsAvailable: params.statsReadable,
    },
    prevEnquiries,
    prevSeatsPublished,
    totalVacantSeatsNow,
    totalEnquiriesAllTime,
  };
}

export function computeSeatsPublishedInRange(
  posts: ReadonlyArray<AnalyticsToLetPost>,
  startYMD: string,
  endYMD: string
): number {
  let sum = 0;
  for (const p of posts) {
    if (p.status === 'draft') continue;
    const postYMD = p.publishedYMD ?? p.createdYMD;
    if (inYmdRange(postYMD, startYMD, endYMD)) {
      sum += Math.max(0, p.seatsTotal || p.seatsRemaining);
    }
  }
  return sum;
}

export function computeEnquiriesInRange(
  statsList: ReadonlyArray<AnalyticsToLetStatsDoc>,
  startYMD: string,
  endYMD: string
): number {
  let sum = 0;
  for (const st of statsList) {
    sum += sumStatsForRange(st, startYMD, endYMD, false).enquiries;
  }
  return sum;
}

export function computeChurnRiskMesses(
  messes: ReadonlyArray<AdminMessSummary>,
  memberCountByMess: Map<string, number>,
  nowMs: number = Date.now()
): ChurnRiskMessRow[] {
  const rows: ChurnRiskMessRow[] = [];

  for (const m of messes) {
    if (m.deactivated || m.closed) continue;
    const status = m.activityStatus ?? classifyMessStatus(m, nowMs);
    const messIdleDays = getMessDaysIdle(m.lastActivityAtMs, m.createdAtMs, nowMs);
    const managerIdleDays = getMessDaysIdle(
      m.managerLastActiveAtMs,
      m.createdAtMs,
      nowMs
    );
    const noActivity14d = messIdleDays !== null && messIdleDays >= 14;
    const managerInactive14d = managerIdleDays !== null && managerIdleDays >= 14;
    const isAtRiskStatus = status === 'at_risk' || status === 'inactive_90';

    if (!noActivity14d && !managerInactive14d && !isAtRiskStatus) continue;

    rows.push({
      id: m.id,
      name: m.name,
      area: m.area,
      managerName: m.managerName,
      managerEmail: m.managerEmail,
      memberCount: memberCountByMess.get(m.id) ?? m.memberCount,
      messIdleDays,
      managerIdleDays,
      status,
      noActivity14d,
      managerInactive14d,
      lastActivityAtMs: m.lastActivityAtMs,
      managerLastActiveAtMs: m.managerLastActiveAtMs ?? null,
    });
  }

  return rows.sort(
    (a, b) =>
      Math.max(b.messIdleDays ?? 0, b.managerIdleDays ?? 0) -
      Math.max(a.messIdleDays ?? 0, a.managerIdleDays ?? 0)
  );
}

export function computePublicTransparencySummary(
  perfDocs: ReadonlyArray<AnalyticsMessPerfDoc>
): PublicTransparencySummary {
  if (perfDocs.length === 0) {
    return {
      reportingMesses: 0,
      totalClosedMonths: 0,
      totalTrackedMonths: 0,
      avgClarityPct: null,
      avgFoodRating: null,
      totalFoodRatings: 0,
    };
  }
  let totalClosedMonths = 0;
  let totalTrackedMonths = 0;
  let claritySum = 0;
  let clarityCount = 0;
  let ratingWeightedSum = 0;
  let totalFoodRatings = 0;

  for (const d of perfDocs) {
    totalClosedMonths += Math.max(0, d.closedMonthsCount);
    totalTrackedMonths += Math.max(0, d.totalMonthsTracked);
    if (d.hisabClarityPct !== null && Number.isFinite(d.hisabClarityPct)) {
      claritySum += d.hisabClarityPct;
      clarityCount += 1;
    }
    if (d.foodRatingAvg !== null && Number.isFinite(d.foodRatingAvg) && d.foodRatingCount > 0) {
      ratingWeightedSum += d.foodRatingAvg * d.foodRatingCount;
      totalFoodRatings += d.foodRatingCount;
    }
  }

  return {
    reportingMesses: perfDocs.length,
    totalClosedMonths,
    totalTrackedMonths,
    avgClarityPct: clarityCount > 0 ? Math.round(claritySum / clarityCount) : null,
    avgFoodRating:
      totalFoodRatings > 0
        ? Math.round((ratingWeightedSum / totalFoodRatings) * 10) / 10
        : null,
    totalFoodRatings,
  };
}

// ============================================================================
// Safe CSV Builders (UTF-8 BOM + Formula Injection Protection)
// ============================================================================

function toCsvDocument(headers: readonly string[], rows: ReadonlyArray<readonly (string | number | null | undefined)[]>): string {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

export function buildGrowthCsv(buckets: ReadonlyArray<GrowthSeriesBucket>): string {
  return toCsvDocument(
    ['Start Date', 'End Date', 'New Users', 'New Messes', 'Cumulative Users', 'Cumulative Messes', 'Active Messes'],
    buckets.map((b) => [
      b.startYMD,
      b.endYMD,
      b.newUsers,
      b.newMesses,
      b.cumUsers,
      b.cumMesses,
      b.activeMesses,
    ])
  );
}

export function buildRetentionCsv(retention: RetentionSummary): string {
  return toCsvDocument(
    ['Cohort Week Start', 'Joined', 'Eligible 7d', 'Retained 7d', '7d Rate %', 'Eligible 30d', 'Retained 30d', '30d Rate %'],
    retention.cohorts.map((c) => [
      c.weekStartYMD,
      c.joined,
      c.eligible7d,
      c.retained7d,
      c.rate7d === null ? '' : c.rate7d,
      c.eligible30d,
      c.retained30d,
      c.rate30d === null ? '' : c.rate30d,
    ])
  );
}

export function buildAreaAnalyticsCsv(rows: ReadonlyArray<AreaAnalyticsRow>): string {
  return toCsvDocument(
    ['Area', 'Messes', 'Active Messes (<=30d)', 'App Users', 'Total Members (incl. offline)', 'Published Posts', 'Vacant Seats', 'Views', 'Enquiries', 'Interests'],
    rows.map((r) => [
      r.area,
      r.messCount,
      r.activeMessCount,
      r.appUsers,
      r.totalMembers,
      r.publishedPosts,
      r.vacantSeats,
      r.views,
      r.enquiries,
      r.interests,
    ])
  );
}

export function buildSeatFunnelCsv(funnel: SeatFunnelSummary, rangeLabel: string): string {
  return toCsvDocument(
    ['Stage', 'Count', 'Conversion vs Previous', 'Range'],
    [
      ['Posts Published', funnel.postsCount, '100%', rangeLabel],
      ['Views', funnel.viewsCount, funnel.viewPerPost !== null ? `${funnel.viewPerPost} / post` : '—', rangeLabel],
      ['Enquiries', funnel.enquiriesCount, funnel.enqPerViewPct !== null ? `${funnel.enqPerViewPct}%` : '—', rangeLabel],
      ['App Member Joins (excl. creators)', funnel.joinsCount, funnel.joinPerEnqPct !== null ? `${funnel.joinPerEnqPct}%` : '—', rangeLabel],
      ['Interests', funnel.interestsCount, '—', rangeLabel],
      ['Saves', funnel.savesCount, '—', rangeLabel],
      ['Shares', funnel.sharesCount, '—', rangeLabel],
    ]
  );
}

export function buildChurnRiskCsv(rows: ReadonlyArray<ChurnRiskMessRow>): string {
  return toCsvDocument(
    ['Mess Name', 'Area', 'Manager', 'Members', 'Status', 'Mess Idle Days', 'Manager Idle Days', 'No Activity 14d+', 'Manager Inactive 14d+'],
    rows.map((r) => [
      r.name,
      r.area,
      r.managerName,
      r.memberCount,
      r.status,
      r.messIdleDays ?? '',
      r.managerIdleDays ?? '',
      r.noActivity14d ? 'Yes' : 'No',
      r.managerInactive14d ? 'Yes' : 'No',
    ])
  );
}

export function computeFeedEngagement(params: {
  feedPosts: ReadonlyArray<AnalyticsFeedPostRecord>;
  feedComments: ReadonlyArray<AnalyticsFeedCommentRecord>;
  feedInterests: ReadonlyArray<AnalyticsFeedInterestRecord>;
  feedReadable: boolean;
  range: ResolvedAnalyticsRange;
}): FeedEngagementSummary {
  const useAll = params.range.preset === 'all';
  let postsTotal = 0;
  let lookingPosts = 0;
  let tipsPosts = 0;
  let otherPosts = 0;
  let sharesCount = 0;
  let prevPostsTotal = 0;
  let prevSharesCount = 0;

  for (const p of params.feedPosts) {
    if (p.status === 'removed' || p.status === 'deleted') continue;
    if (useAll || inYmdRange(p.createdYMD, params.range.startYMD, params.range.endYMD)) {
      postsTotal += 1;
      sharesCount += Math.max(0, p.shareCount);
      if (p.type === 'looking') lookingPosts += 1;
      else if (p.type === 'tips') tipsPosts += 1;
      else otherPosts += 1;
    } else if (inYmdRange(p.createdYMD, params.range.prevStartYMD, params.range.prevEndYMD)) {
      prevPostsTotal += 1;
      prevSharesCount += Math.max(0, p.shareCount);
    }
  }

  let commentsCount = 0;
  let prevCommentsCount = 0;
  for (const c of params.feedComments) {
    if (c.deleted || c.hidden) continue;
    if (useAll || inYmdRange(c.createdYMD, params.range.startYMD, params.range.endYMD)) {
      commentsCount += 1;
    } else if (inYmdRange(c.createdYMD, params.range.prevStartYMD, params.range.prevEndYMD)) {
      prevCommentsCount += 1;
    }
  }

  let interestsCount = 0;
  for (const it of params.feedInterests) {
    if (useAll || inYmdRange(it.createdYMD, params.range.startYMD, params.range.endYMD)) {
      interestsCount += 1;
    }
  }

  return {
    postsTotal,
    lookingPosts,
    tipsPosts,
    otherPosts,
    commentsCount,
    interestsCount,
    sharesCount,
    prevPostsTotal,
    prevCommentsCount,
    prevSharesCount,
    feedReadable: params.feedReadable,
  };
}

export function computeSeatDemandVsSupply(params: {
  areas: ReadonlyArray<AreaAnalyticsRow>;
  feedPosts: ReadonlyArray<AnalyticsFeedPostRecord>;
  range: ResolvedAnalyticsRange;
  lang?: AppLanguage;
  unassignedLabel?: string;
}): DemandSupplyAreaRow[] {
  const useAll = params.range.preset === 'all';
  const lang: AppLanguage = params.lang ?? 'bn';
  const unassigned = params.unassignedLabel ?? (lang === 'en' ? 'Unspecified' : 'অন্যান্য');
  const map = new Map<string, DemandSupplyAreaRow>();

  const ensure = (rawArea: string) => {
    const area = normalizeCanonicalArea(rawArea, lang, unassigned);
    let row = map.get(area);
    if (!row) {
      row = {
        area,
        demandCount: 0,
        supplySeats: 0,
        supplyPosts: 0,
        enquiries: 0,
        gap: 0,
      };
      map.set(area, row);
    }
    return row;
  };

  for (const a of params.areas) {
    const row = ensure(a.area);
    row.supplySeats += a.vacantSeats;
    row.supplyPosts += a.publishedPosts;
    row.enquiries += a.enquiries;
  }

  for (const p of params.feedPosts) {
    if (p.type !== 'looking') continue;
    if (p.status === 'removed' || p.status === 'deleted') continue;
    if (useAll || inYmdRange(p.createdYMD, params.range.startYMD, params.range.endYMD)) {
      const row = ensure(p.area);
      row.demandCount += 1;
    }
  }

  return Array.from(map.values())
    .map((r) => ({ ...r, gap: r.demandCount + r.enquiries - r.supplySeats }))
    .filter((r) => r.demandCount > 0 || r.supplySeats > 0 || r.enquiries > 0)
    .sort((a, b) => b.demandCount + b.enquiries + b.supplySeats - (a.demandCount + a.enquiries + a.supplySeats))
    .slice(0, 8);
}

export function computeAnalyticsInsights(params: {
  areas: ReadonlyArray<AreaAnalyticsRow>;
  demandSupply: ReadonlyArray<DemandSupplyAreaRow>;
  churnAll: ReadonlyArray<ChurnRiskMessRow>;
  retention: RetentionSummary;
  userDelta: MetricDelta;
  perfDocs: ReadonlyArray<AnalyticsMessPerfDoc>;
  rangeLabel: string;
}): AnalyticsInsightCard[] {
  const insights: AnalyticsInsightCard[] = [];

  const topArea =
    [...params.areas]
      .filter((a) => a.area !== 'অন্যান্য' && a.area !== 'Unspecified')
      .sort((a, b) => b.messCount - a.messCount || b.totalMembers - a.totalMembers)[0] ??
    params.areas[0];
  if (topArea && topArea.messCount > 0) {
    insights.push({
      id: 'top-area',
      tone: 'positive',
      titleBn: `${topArea.area} সবচেয়ে এগিয়ে`,
      titleEn: `${topArea.area} leads activity`,
      detailBn: `${topArea.messCount} টি মেস, ${topArea.totalMembers} সদস্য ও ${topArea.vacantSeats} টি খালি সিট নিয়ে শীর্ষে আছে।`,
      detailEn: `Leading with ${topArea.messCount} messes, ${topArea.totalMembers} members, and ${topArea.vacantSeats} vacant seats.`,
      tabTarget: 'areas',
    });
  }

  const gapArea = [...params.demandSupply]
    .filter((r) => r.gap > 0)
    .sort((a, b) => b.gap - a.gap)[0];
  if (gapArea) {
    insights.push({
      id: 'demand-gap',
      tone: 'warning',
      titleBn: `${gapArea.area}-এ সিটের চাহিদা বেশি`,
      titleEn: `High seat demand in ${gapArea.area}`,
      detailBn: `চাহিদা ${gapArea.demandCount + gapArea.enquiries} (পোস্ট+আগ্রহ) বনাম খালি সিট ${gapArea.supplySeats}। নতুন মেস যুক্ত করার সুযোগ আছে।`,
      detailEn: `Demand (${gapArea.demandCount + gapArea.enquiries}) exceeds live seats (${gapArea.supplySeats}). Opportunity for onboarding.`,
      tabTarget: 'areas',
    });
  }

  const riskCount = params.churnAll.length;
  if (riskCount > 0) {
    const worst = params.churnAll[0];
    insights.push({
      id: 'churn-risk',
      tone: 'warning',
      titleBn: `${riskCount} টি মেস ঝুঁকিতে আছে`,
      titleEn: `${riskCount} messes need follow-up`,
      detailBn: `সবচেয়ে বেশি নিষ্ক্রিয়: “${worst.name}” (${worst.messIdleDays ?? 0} দিন কোনো কার্যক্রম নেই)।`,
      detailEn: `Longest idle: “${worst.name}” (${worst.messIdleDays ?? 0} days idle).`,
      tabTarget: 'messes',
    });
  } else {
    insights.push({
      id: 'churn-ok',
      tone: 'positive',
      titleBn: 'কোনো মেস উচ্চ ঝুঁকিতে নেই',
      titleEn: 'No high-risk messes detected',
      detailBn: 'সকল সক্রিয় মেসে সাম্প্রতিক কার্যক্রম স্বাভাবিক আছে।',
      detailEn: 'Active messes are showing healthy recent activity.',
      tabTarget: 'messes',
    });
  }

  if (params.retention.eligible7d > 0 && params.retention.rate7d !== null) {
    insights.push({
      id: 'retention',
      tone: params.retention.rate7d >= 50 ? 'positive' : 'neutral',
      titleBn: `৭ দিনের রিটেনশন ${params.retention.rate7d}%`,
      titleEn: `7-day retention at ${params.retention.rate7d}%`,
      detailBn: `স্যাম্পল n=${params.retention.eligible7d} জনের মধ্যে ${params.retention.retained7d} জন ফিরে এসেছেন।`,
      detailEn: `${params.retention.retained7d} of n=${params.retention.eligible7d} eligible users returned after 7 days.`,
      tabTarget: 'users',
    });
  } else {
    const mealRateDocs = params.perfDocs.filter(
      (d) =>
        typeof d.avgMealRate === 'number' &&
        Number.isFinite(d.avgMealRate) &&
        (d.avgMealRate ?? 0) > 0
    );
    if (mealRateDocs.length > 0) {
      const avg =
        mealRateDocs.reduce((s, d) => s + (d.avgMealRate ?? 0), 0) /
        mealRateDocs.length;
      insights.push({
        id: 'meal-rate',
        tone: 'neutral',
        titleBn: `গড় মিল রেট ৳${avg.toFixed(1)}`,
        titleEn: `Avg meal rate ৳${avg.toFixed(1)}`,
        detailBn: `${mealRateDocs.length} টি মেসের পারফরম্যান্স রিপোর্ট থেকে হিসাবকৃত।`,
        detailEn: `Computed from ${mealRateDocs.length} reporting messes.`,
      });
    } else {
      insights.push({
        id: 'growth-trend',
        tone: params.userDelta.direction === 'down' ? 'warning' : 'neutral',
        titleBn: `${params.rangeLabel}-এ নতুন ইউজার ${params.userDelta.current}`,
        titleEn: `${params.userDelta.current} new users in ${params.rangeLabel}`,
        detailBn:
          params.userDelta.pct !== null
            ? `পূর্বের তুলনায় ${params.userDelta.diff >= 0 ? '+' : ''}${params.userDelta.pct}% পরিবর্তন।`
            : `পূর্ববর্তী সময়সীমায় ছিল ${params.userDelta.previous} জন।`,
        detailEn:
          params.userDelta.pct !== null
            ? `${params.userDelta.diff >= 0 ? '+' : ''}${params.userDelta.pct}% vs previous window.`
            : `Previous window had ${params.userDelta.previous} users.`,
        tabTarget: 'users',
      });
    }
  }

  return insights.slice(0, 4);
}

export function buildDemandSupplyCsv(rows: ReadonlyArray<DemandSupplyAreaRow>): string {
  return toCsvDocument(
    ['Area', 'Seat-Needed Posts', 'Enquiries', 'Total Demand', 'Vacant Seats Supply', 'Supply Posts', 'Gap (Demand-Supply)'],
    rows.map((r) => [
      r.area,
      r.demandCount,
      r.enquiries,
      r.demandCount + r.enquiries,
      r.supplySeats,
      r.supplyPosts,
      r.gap,
    ])
  );
}

export function buildFullSummaryCsv(params: {
  rangeLabel: string;
  totalUsers: number;
  totalMesses: number;
  totalMembers: number;
  activeAppMembers: number;
  offlineMembers: number;
  leftMembers: number;
  newUsers: number;
  newMesses: number;
  vacantSeats: number;
  enquiries: number;
  joins: number;
  retention7dPct: number | null;
  retention7dSample: number;
  feedPosts: number;
  feedComments: number;
  feedShares: number;
}): string {
  return toCsvDocument(
    ['Metric', 'Value', 'Window / Note'],
    [
      ['Total Users', params.totalUsers, 'All time (matches Dashboard & Users)'],
      ['Total Messes', params.totalMesses, 'All time (matches Dashboard & Messes)'],
      ['Total Member Records', params.totalMembers, 'Active app + offline + left'],
      ['Active App Members', params.activeAppMembers, 'status=active, !isOffline'],
      ['Offline Members', params.offlineMembers, 'status=active, isOffline'],
      ['Left / Archived Members', params.leftMembers, 'status=left'],
      ['New Users', params.newUsers, params.rangeLabel],
      ['New Messes', params.newMesses, params.rangeLabel],
      ['Vacant Seats Live', params.vacantSeats, 'Published & non-expired'],
      ['Seat Enquiries', params.enquiries, params.rangeLabel],
      ['App Member Joins', params.joins, params.rangeLabel],
      ['7d Retention %', params.retention7dPct ?? '', `n=${params.retention7dSample}`],
      ['Feed Posts', params.feedPosts, params.rangeLabel],
      ['Feed Comments', params.feedComments, params.rangeLabel],
      ['Feed Shares', params.feedShares, params.rangeLabel],
    ]
  );
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
