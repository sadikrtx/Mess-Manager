import { collection, getDocs, limit, query, Timestamp } from 'firebase/firestore';
import { adminDb as db } from './firebase';
import {
  fetchAllAdminUsersAndMesses,
  type AdminMessSummary,
  type AdminUserSummary,
} from './adminService';
import {
  msToDhakaYMD,
  type AnalyticsFeedCommentRecord,
  type AnalyticsFeedInterestRecord,
  type AnalyticsFeedPostRecord,
  type AnalyticsMemberRecord,
  type AnalyticsMessPerfDoc,
  type AnalyticsToLetPost,
  type AnalyticsToLetStatsDoc,
} from './adminAnalyticsEngine';

export interface AdminAnalyticsDataset {
  users: AdminUserSummary[];
  messes: AdminMessSummary[];
  posts: AnalyticsToLetPost[];
  feedPosts: AnalyticsFeedPostRecord[];
  feedComments: AnalyticsFeedCommentRecord[];
  feedInterests: AnalyticsFeedInterestRecord[];
  feedReadable: boolean;
  members: AnalyticsMemberRecord[];
  memberCountByMess: Map<string, number>;
  statsList: AnalyticsToLetStatsDoc[];
  statsByPostId: Map<string, AnalyticsToLetStatsDoc>;
  statsReadable: boolean;
  postsReadable: boolean;
  perfDocs: AnalyticsMessPerfDoc[];
  totalMembersIncludingOffline: number;
  earliestYMD: string | null;
  loadedAtMs: number;
}

function safeNum(val: unknown): number {
  return typeof val === 'number' && Number.isFinite(val) ? Math.max(0, Math.round(val)) : 0;
}

function tsToMs(val: unknown): number | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof (val as { toMillis?: unknown }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof val === 'object') {
    const rec = val as { seconds?: unknown; _seconds?: unknown };
    const secs =
      typeof rec.seconds === 'number'
        ? rec.seconds
        : typeof rec._seconds === 'number'
          ? rec._seconds
          : null;
    if (secs !== null && Number.isFinite(secs)) return secs * 1000;
  }
  return null;
}

/**
 * Fetches real Firestore metadata & aggregate counts for Super Admin Analytics Pro.
 * Strictly NEVER reads private meals, bazar, deposits, fixedCosts, months, chat,
 * phones, exact addresses, or private enquiry messages.
 */
export async function fetchAdminAnalyticsDataset(): Promise<AdminAnalyticsDataset> {
  const nowMs = Date.now();

  const [
    { users, messes },
    allPostsSnap,
    perfSnap,
    feedPostsSnap,
    feedCommentsSnap,
    feedInterestsSnap,
  ] = await Promise.all([
    fetchAllAdminUsersAndMesses(),
    getDocs(query(collection(db, 'toLetPosts'), limit(500))).catch(() => null),
    getDocs(query(collection(db, 'messPerformanceReports'), limit(300))).catch(() => null),
    getDocs(query(collection(db, 'feedPosts'), limit(400))).catch(() => null),
    getDocs(query(collection(db, 'feedComments'), limit(500))).catch(() => null),
    getDocs(query(collection(db, 'feedInterests'), limit(500))).catch(() => null),
  ]);

  const feedReadable =
    feedPostsSnap !== null || feedCommentsSnap !== null || feedInterestsSnap !== null;

  const feedPosts: AnalyticsFeedPostRecord[] = feedPostsSnap
    ? feedPostsSnap.docs.map((d) => {
        const r = d.data() as Record<string, unknown>;
        const createdAtMs = tsToMs(r.createdAt);
        const rawType = String(r.type ?? 'post');
        const type: AnalyticsFeedPostRecord['type'] =
          r.authorRole === 'admin'
            ? 'admin'
            : rawType === 'looking'
              ? 'looking'
              : rawType === 'tips'
                ? 'tips'
                : 'post';
        return {
          id: d.id,
          type,
          area: typeof r.area === 'string' ? r.area : '',
          status: typeof r.status === 'string' ? r.status : 'active',
          shareCount: safeNum(r.shareCount),
          createdAtMs,
          createdYMD: msToDhakaYMD(createdAtMs),
        };
      })
    : [];

  const feedComments: AnalyticsFeedCommentRecord[] = feedCommentsSnap
    ? feedCommentsSnap.docs.map((d) => {
        const r = d.data() as Record<string, unknown>;
        const createdAtMs = tsToMs(r.createdAt);
        return {
          id: d.id,
          deleted: r.deleted === true,
          hidden: r.hidden === true,
          createdAtMs,
          createdYMD: msToDhakaYMD(createdAtMs),
        };
      })
    : [];

  const feedInterests: AnalyticsFeedInterestRecord[] = feedInterestsSnap
    ? feedInterestsSnap.docs.map((d) => {
        const r = d.data() as Record<string, unknown>;
        const createdAtMs = tsToMs(r.createdAt);
        return {
          id: d.id,
          createdAtMs,
          createdYMD: msToDhakaYMD(createdAtMs),
        };
      })
    : [];

  const postsReadable = allPostsSnap !== null;
  const posts: AnalyticsToLetPost[] = allPostsSnap
    ? allPostsSnap.docs.map((d) => {
        const r = d.data() as Record<string, unknown>;
        const createdAtMs = tsToMs(r.createdAt);
        const publishedAtMs = tsToMs(r.publishedAt);
        return {
          id: d.id,
          messId: typeof r.messId === 'string' ? r.messId : '',
          area: typeof r.area === 'string' ? r.area : '',
          status: typeof r.status === 'string' ? r.status : 'draft',
          seatsTotal: safeNum(r.seatsTotal),
          seatsRemaining: safeNum(r.seatsRemaining),
          createdAtMs,
          publishedAtMs,
          createdYMD: msToDhakaYMD(createdAtMs),
          publishedYMD: msToDhakaYMD(publishedAtMs),
          expiresAtMs: tsToMs(r.expiresAt) ?? 0,
        };
      })
    : [];

  const messNameMap = new Map<string, string>();
  for (const m of messes) messNameMap.set(m.id, m.name);

  const perfDocs: AnalyticsMessPerfDoc[] = perfSnap
    ? perfSnap.docs.map((d) => {
        const r = d.data() as Record<string, unknown>;
        const trendRaw = r.mealRateTrend;
        const mealRateTrend: 'up' | 'down' | 'stable' | 'none' =
          trendRaw === 'up' || trendRaw === 'down' || trendRaw === 'stable'
            ? trendRaw
            : 'none';
        return {
          messId: d.id,
          messName:
            typeof r.messName === 'string' && r.messName.trim()
              ? r.messName
              : messNameMap.get(d.id) ?? '',
          area: typeof r.area === 'string' ? r.area : '',
          foodRatingAvg:
            typeof r.foodRatingAvg === 'number' && Number.isFinite(r.foodRatingAvg)
              ? r.foodRatingAvg
              : null,
          foodRatingCount: safeNum(r.foodRatingCount),
          hisabClarityPct:
            typeof r.hisabClarityPct === 'number' && Number.isFinite(r.hisabClarityPct)
              ? r.hisabClarityPct
              : null,
          closedMonthsCount: safeNum(r.closedMonthsCount),
          totalMonthsTracked: safeNum(r.totalMonthsTracked),
          activeMembersCount: safeNum(r.activeMembersCount),
          avgMealRate:
            typeof r.avgMealRate === 'number' && Number.isFinite(r.avgMealRate)
              ? r.avgMealRate
              : null,
          mealRateTrend,
        };
      })
    : [];

  // Per-mess members (metadata only — mobile stripped) & toLetStats aggregates
  const members: AnalyticsMemberRecord[] = [];
  const memberCountByMess = new Map<string, number>();
  const statsList: AnalyticsToLetStatsDoc[] = [];
  const statsByPostId = new Map<string, AnalyticsToLetStatsDoc>();
  let statsReadable = false;
  let totalMembersIncludingOffline = 0;

  const messBatch = messes.slice(0, 120);
  const perMessResults = await Promise.all(
    messBatch.map(async (m) => {
      let messMembers: AnalyticsMemberRecord[] = [];
      let memberCount = m.memberCount;
      let messStats: AnalyticsToLetStatsDoc[] = [];
      let readStats = false;

      try {
        const memSnap = await getDocs(
          query(collection(db, 'messes', m.id, 'members'), limit(200))
        );
        memberCount = memSnap.size;
        messMembers = memSnap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          const joinedAtMs = tsToMs(raw.joinedAt) ?? tsToMs(raw.createdAt);
          const uid = typeof raw.uid === 'string' && raw.uid ? raw.uid : null;
          // Phone/mobile strictly ignored
          return {
            id: d.id,
            messId: m.id,
            uid,
            isOffline: raw.isOffline === true || uid === null,
            status: raw.status === 'left' ? 'left' : 'active',
            role: raw.role === 'manager' ? 'manager' : 'member',
            joinedAtMs,
            joinedYMD: msToDhakaYMD(joinedAtMs),
          };
        });
      } catch {
        memberCount = m.memberCount;
      }

      try {
        const stSnap = await getDocs(
          query(collection(db, 'messes', m.id, 'toLetStats'), limit(50))
        );
        readStats = true;
        messStats = stSnap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          const rawDaily =
            raw.daily && typeof raw.daily === 'object'
              ? (raw.daily as Record<string, unknown>)
              : {};
          const daily: AnalyticsToLetStatsDoc['daily'] = {};
          for (const [ymd, val] of Object.entries(rawDaily)) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd) || !val || typeof val !== 'object') {
              continue;
            }
            const b = val as Record<string, unknown>;
            daily[ymd] = {
              views: safeNum(b.views),
              enquiries: safeNum(b.enquiries),
              interests: safeNum(b.interests),
              saves: safeNum(b.saves),
              shares: safeNum(b.shares),
            };
          }
          return {
            postId: d.id,
            messId: m.id,
            views: safeNum(raw.views),
            enquiries: safeNum(raw.enquiries),
            interests: safeNum(raw.interests),
            saves: safeNum(raw.saves),
            shares: safeNum(raw.shares),
            daily,
          };
        });
      } catch {
        // leave unreadable
      }

      return { messId: m.id, memberCount, messMembers, messStats, readStats };
    })
  );

  for (const res of perMessResults) {
    memberCountByMess.set(res.messId, res.memberCount);
    totalMembersIncludingOffline += res.memberCount;
    for (const mem of res.messMembers) members.push(mem);
    if (res.readStats) {
      statsReadable = true;
      for (const st of res.messStats) {
        statsList.push(st);
        statsByPostId.set(st.postId, st);
      }
    }
  }

  // Fallback member count for messes beyond slice(0, 120) if any
  for (const extraMess of messes.slice(120)) {
    memberCountByMess.set(extraMess.id, extraMess.memberCount);
    totalMembersIncludingOffline += extraMess.memberCount;
  }

  // Compute earliest known createdYMD for accurate 'All time' range
  let earliestYMD: string | null = null;
  for (const u of users) {
    if (u.createdYMD && (!earliestYMD || u.createdYMD < earliestYMD)) {
      earliestYMD = u.createdYMD;
    }
  }
  for (const m of messes) {
    if (m.createdYMD && (!earliestYMD || m.createdYMD < earliestYMD)) {
      earliestYMD = m.createdYMD;
    }
  }

  return {
    users,
    messes,
    posts,
    feedPosts,
    feedComments,
    feedInterests,
    feedReadable,
    members,
    memberCountByMess,
    statsList,
    statsByPostId,
    statsReadable,
    postsReadable,
    perfDocs,
    totalMembersIncludingOffline,
    earliestYMD,
    loadedAtMs: nowMs,
  };
}
