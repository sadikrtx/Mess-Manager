import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { adminDb } from './firebase';
import { normalizeAdminEmail } from './adminConfig';
import { appendPlatformAudit } from './adminService';
import {
  parseAdminPostMeta,
  type AdminFeedPostKind,
  type AdminFeedTargetAudience,
  type FeedMessReportMeta,
  type FeedPost,
  type FeedPostType,
} from './feedEngine';
import type { MessPerformanceReport } from './performanceReportEngine';
import { isSafePromoUrl } from './promoEngine';
import { normalizeCanonicalArea } from './areaDiscoveryEngine';

function tsMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof (val as Timestamp).toMillis === 'function') return (val as Timestamp).toMillis();
  return 0;
}

export interface AdminMessSummaryOption {
  messId: string;
  messName: string;
  area: string;
  createdAtMs: number;
  closed?: boolean;
  badgeKey: MessPerformanceReport['badgeKey'];
  activeMembersCount: number;
  hisabClarityPct: number | null;
  foodRatingAvg: number | null;
  foodRatingCount: number;
  closedMonthsCount: number;
  totalMonthsTracked: number;
  avgMealRate: number | null;
  mealRateTrend: 'up' | 'down' | 'stable' | 'none';
}

export async function fetchMessReportsForAdminStudio(): Promise<AdminMessSummaryOption[]> {
  try {
    const [messesSnap, reportsSnap] = await Promise.all([
      getDocs(query(collection(adminDb, 'messes'), limit(300))).catch(() => null),
      getDocs(query(collection(adminDb, 'messPerformanceReports'), limit(300))).catch(() => null),
    ]);

    const reportByMessId = new Map<string, Record<string, unknown>>();
    if (reportsSnap) {
      for (const d of reportsSnap.docs) {
        reportByMessId.set(d.id, d.data() as Record<string, unknown>);
      }
    }

    const merged = new Map<string, AdminMessSummaryOption>();

    const buildOption = (
      messId: string,
      messData: Record<string, unknown> | null,
      reportData: Record<string, unknown> | null
    ): AdminMessSummaryOption => {
      const extra =
        reportData?.extra && typeof reportData.extra === 'object'
          ? (reportData.extra as Record<string, unknown>)
          : {};
      const trendRaw = extra.mealRateTrend;
      const rawName =
        (typeof messData?.name === 'string' && messData.name.trim() ? messData.name.trim() : '') ||
        (typeof reportData?.messName === 'string' && reportData.messName.trim()
          ? reportData.messName.trim()
          : '') ||
        messId;
      const rawArea =
        (typeof messData?.area === 'string' && messData.area.trim() ? messData.area.trim() : '') ||
        (typeof reportData?.area === 'string' ? reportData.area : '');
      const memberCountFallback =
        typeof messData?.memberCount === 'number' && Number.isFinite(messData.memberCount)
          ? Math.max(0, Math.round(messData.memberCount))
          : 0;
      const activeMembersCount =
        typeof reportData?.activeMembersCount === 'number'
          ? reportData.activeMembersCount
          : memberCountFallback;

      return {
        messId,
        messName: rawName,
        area: rawArea ? normalizeCanonicalArea(rawArea, 'bn', '') : '',
        createdAtMs: tsMs(messData?.createdAt),
        closed: messData?.closed === true || messData?.deactivated === true,
        badgeKey:
          reportData?.badgeKey === 'verified_mess' || reportData?.badgeKey === 'transparent_mess'
            ? reportData.badgeKey
            : 'new_mess',
        activeMembersCount,
        hisabClarityPct:
          typeof reportData?.hisabClarityPct === 'number'
            ? Math.round(reportData.hisabClarityPct)
            : null,
        foodRatingAvg:
          typeof reportData?.foodRatingAvg === 'number' ? reportData.foodRatingAvg : null,
        foodRatingCount:
          typeof reportData?.foodRatingCount === 'number' ? reportData.foodRatingCount : 0,
        closedMonthsCount:
          typeof reportData?.closedMonthsCount === 'number' ? reportData.closedMonthsCount : 0,
        totalMonthsTracked:
          typeof reportData?.totalMonthsTracked === 'number' ? reportData.totalMonthsTracked : 0,
        avgMealRate: typeof extra.avgMealRate === 'number' ? Math.round(extra.avgMealRate) : null,
        mealRateTrend:
          trendRaw === 'up' || trendRaw === 'down' || trendRaw === 'stable'
            ? trendRaw
            : 'none',
      };
    };

    if (messesSnap) {
      for (const d of messesSnap.docs) {
        const mRaw = d.data() as Record<string, unknown>;
        merged.set(d.id, buildOption(d.id, mRaw, reportByMessId.get(d.id) ?? null));
      }
    }
    for (const [messId, rRaw] of reportByMessId.entries()) {
      if (!merged.has(messId)) {
        merged.set(messId, buildOption(messId, null, rRaw));
      }
    }

    return Array.from(merged.values()).sort((a, b) => {
      if ((a.closed ? 1 : 0) !== (b.closed ? 1 : 0)) return (a.closed ? 1 : 0) - (b.closed ? 1 : 0);
      if ((b.hisabClarityPct ?? -1) !== (a.hisabClarityPct ?? -1)) {
        return (b.hisabClarityPct ?? -1) - (a.hisabClarityPct ?? -1);
      }
      return a.messName.localeCompare(b.messName);
    });
  } catch {
    return [];
  }
}

export async function fetchOpenModerationCountAdmin(): Promise<number> {
  try {
    const snap = await getDocs(
      query(collection(adminDb, 'toLetReports'), where('status', '==', 'open'), limit(100))
    );
    return snap.size;
  } catch {
    return 0;
  }
}

export async function fetchAdminFeedPosts(): Promise<FeedPost[]> {
  try {
    const snap = await getDocs(
      query(collection(adminDb, 'feedPosts'), where('authorRole', '==', 'admin'), limit(100))
    );
    const list: FeedPost[] = snap.docs.map((d) => {
      const r = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        type:
          r.type === 'mess_report' || r.type === 'tips' || r.type === 'looking'
            ? r.type
            : 'general',
        authorUid: String(r.authorUid ?? ''),
        authorName: String(r.authorName ?? 'MessFamily Official'),
        authorPhotoURL: typeof r.authorPhotoURL === 'string' ? r.authorPhotoURL : null,
        authorRole: 'admin',
        authorMessId: typeof r.authorMessId === 'string' ? r.authorMessId : null,
        authorMessName: typeof r.authorMessName === 'string' ? r.authorMessName : null,
        area: String(r.area ?? 'বাংলাদেশ'),
        title: String(r.title ?? ''),
        body: String(r.body ?? ''),
        photos: Array.isArray(r.photos)
          ? r.photos.filter((x): x is string => typeof x === 'string').slice(0, 4)
          : [],
        audience: r.audience === 'mess_only' ? 'mess_only' : 'public',
        shareCount: typeof r.shareCount === 'number' ? r.shareCount : 0,
        reportMeta:
          r.reportMeta && typeof r.reportMeta === 'object'
            ? (r.reportMeta as FeedMessReportMeta)
            : null,
        budgetMin: null,
        budgetMax: null,
        moveInDate: null,
        preferredMemberType: 'all',
        status:
          r.status === 'closed' || r.status === 'hidden' || r.status === 'removed'
            ? r.status
            : 'active',
        moderatedReason: typeof r.moderatedReason === 'string' ? r.moderatedReason : null,
        moderatedByEmail: typeof r.moderatedByEmail === 'string' ? r.moderatedByEmail : null,
        createdAtMs: tsMs(r.createdAt),
        updatedAtMs: tsMs(r.updatedAt),
      };
    });
    return list.sort((a, b) => {
      const aPin = parseAdminPostMeta(a).pinned ? 1 : 0;
      const bPin = parseAdminPostMeta(b).pinned ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      return b.createdAtMs - a.createdAtMs;
    });
  } catch {
    return [];
  }
}

export interface AdminFeedEngagementCount {
  likes: number;
  comments: number;
}

export async function fetchAdminFeedEngagementMap(): Promise<
  Record<string, AdminFeedEngagementCount>
> {
  const out: Record<string, AdminFeedEngagementCount> = {};
  try {
    const [interestsSnap, commentsSnap] = await Promise.all([
      getDocs(query(collection(adminDb, 'feedInterests'), limit(500))).catch(() => null),
      getDocs(query(collection(adminDb, 'feedComments'), limit(500))).catch(() => null),
    ]);

    if (interestsSnap) {
      for (const d of interestsSnap.docs) {
        const data = d.data() as Record<string, unknown>;
        if (data.targetType === 'tolet') continue;
        const targetId = typeof data.targetId === 'string' ? data.targetId : '';
        if (!targetId || targetId.startsWith('__cl__:') || targetId.startsWith('comment_like:')) {
          continue;
        }
        if (targetId.includes('__comment_like__') || targetId.startsWith('cl_')) continue;
        if (!out[targetId]) out[targetId] = { likes: 0, comments: 0 };
        out[targetId].likes += 1;
      }
    }

    if (commentsSnap) {
      for (const d of commentsSnap.docs) {
        const data = d.data() as Record<string, unknown>;
        if (data.status === 'hidden' || data.status === 'removed') continue;
        const postId = typeof data.postId === 'string' ? data.postId : '';
        if (!postId) continue;
        if (!out[postId]) out[postId] = { likes: 0, comments: 0 };
        out[postId].comments += 1;
      }
    }
  } catch {
    // non-fatal; counts remain 0 if inaccessible
  }
  return out;
}

export interface PublishAdminFeedPostInput {
  id?: string;
  kind: AdminFeedPostKind;
  title: string;
  body: string;
  area: string;
  pinned: boolean;
  scheduleAt: string | null;
  aud: AdminFeedTargetAudience;
  photos?: string[];
  // Mess Report / Featured Mess fields
  messId?: string | null;
  messName?: string;
  messNumber?: string;
  progressPct?: number;
  perfLabel?: string;
  goodPoints?: string;
  badPoints?: string;
  avgMealRate?: number | null;
  mealRateTrend?: 'up' | 'down' | 'stable' | 'none';
  transparencyPct?: number | null;
  // Product Ad / Offer / Announcement / Notice fields
  linkUrl?: string;
  btnLabel?: string;
  badge?: string;
  // Poll fields
  pollOptions?: string[];
  pollEndDate?: string | null;
  // Draft / OFF state
  isDraft?: boolean;
  // Actor
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actorPhotoURL?: string | null;
}

function buildCompactReportMeta(input: PublishAdminFeedPostInput): Record<string, unknown> {
  const cleanSchedule =
    input.scheduleAt && /^\d{4}-\d{2}-\d{2}$/.test(input.scheduleAt)
      ? input.scheduleAt
      : '';

  if (input.kind === 'mess_report') {
    const packedMeta = JSON.stringify({
      kind: 'mess_report',
      pinned: input.pinned,
      scheduleAt: cleanSchedule,
      aud: input.aud,
      messId: input.messId || '',
      avgMealRate: typeof input.avgMealRate === 'number' ? Math.round(input.avgMealRate) : null,
      mealRateTrend: input.mealRateTrend || 'none',
      transparencyPct:
        typeof input.transparencyPct === 'number' ? Math.round(input.transparencyPct) : null,
    });
    // EXACTLY 8 keys — matches Firestore rules mapMax(d.reportMeta, 8)
    return {
      messName: (input.messName || 'মেস').trim().slice(0, 100),
      messNumber: (input.messNumber || '').trim().slice(0, 40),
      area: (input.area || 'বাংলাদেশ').trim().slice(0, 80),
      progressPct: Math.max(0, Math.min(100, Math.round(input.progressPct ?? 0))),
      perfLabel: (input.perfLabel || '').trim().slice(0, 60),
      goodPoints: (input.goodPoints || '').trim().slice(0, 260),
      badPoints: (input.badPoints || '').trim().slice(0, 260),
      meta: packedMeta.slice(0, 380),
    };
  }

  if (input.kind === 'featured_mess') {
    // 8 keys max
    return {
      kind: 'featured_mess',
      messId: (input.messId || '').trim().slice(0, 128),
      messName: (input.messName || input.title).trim().slice(0, 100),
      area: (input.area || 'বাংলাদেশ').trim().slice(0, 80),
      perfLabel: (input.perfLabel || '').trim().slice(0, 80),
      pinned: input.pinned,
      scheduleAt: cleanSchedule,
      aud: input.aud,
    };
  }

  if (input.kind === 'poll') {
    const cleanOptions = (input.pollOptions || [])
      .map((o) => o.trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 4);
    const cleanEndDate =
      input.pollEndDate && /^\d{4}-\d{2}-\d{2}$/.test(input.pollEndDate)
        ? input.pollEndDate
        : '';
    // 6 keys max (<= 8 Firestore limit)
    return {
      kind: 'poll',
      options: cleanOptions,
      endDate: cleanEndDate,
      pinned: input.pinned,
      scheduleAt: cleanSchedule,
      aud: input.aud,
    };
  }

  // product_ad | offer | announcement | notice | tips -> 7 keys max
  return {
    kind: input.kind,
    linkUrl: input.linkUrl && isSafePromoUrl(input.linkUrl) ? input.linkUrl.trim() : '',
    btnLabel: (input.btnLabel || '').trim().slice(0, 40),
    badge: (input.badge || '').trim().slice(0, 40),
    pinned: input.pinned,
    scheduleAt: cleanSchedule,
    aud: input.aud,
  };
}

function mapKindToFirestorePostType(kind: AdminFeedPostKind): FeedPostType {
  if (kind === 'mess_report') return 'mess_report';
  if (kind === 'tips') return 'tips';
  return 'tips';
}

export async function publishAdminFeedPost(input: PublishAdminFeedPostInput): Promise<string> {
  const title = input.title.trim().slice(0, 120);
  const body = input.body.trim().slice(0, 1200);
  const area = (input.area.trim() || 'বাংলাদেশ').slice(0, 80);

  if (title.length < 2) throw new Error('শিরোনাম কমপক্ষে ২ অক্ষরের হতে হবে।');
  if (body.length < 2) throw new Error('বিবরণ কমপক্ষে ২ অক্ষরের হতে হবে।');
  if (
    (input.kind === 'product_ad' || input.kind === 'offer') &&
    (!input.linkUrl || !isSafePromoUrl(input.linkUrl))
  ) {
    throw new Error('সঠিক https:// বা http:// প্রোডাক্ট লিংক দিন।');
  }
  if (input.kind === 'poll') {
    const validOpts = (input.pollOptions || []).map((o) => o.trim()).filter(Boolean);
    if (validOpts.length < 2) {
      throw new Error('পোলের জন্য কমপক্ষে ২টি অপশন দিন।');
    }
  }

  const reportMeta = buildCompactReportMeta(input);
  const photos = (input.photos || [])
    .filter((p) => typeof p === 'string' && p.length >= 8 && p.length <= 280_000)
    .slice(0, 4);

  const normalizedActorEmail = normalizeAdminEmail(input.actorEmail);
  const saveAsDraft = input.isDraft === true;

  if (input.id) {
    await updateDoc(doc(adminDb, 'feedPosts', input.id), {
      area,
      title,
      body,
      photos,
      reportMeta,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(adminDb, 'feedPosts', input.id), {
      status: saveAsDraft ? 'hidden' : 'active',
      moderatedReason: saveAsDraft ? 'Draft / OFF' : null,
      moderatedByEmail: normalizedActorEmail,
      updatedAt: serverTimestamp(),
    });
    await appendPlatformAudit({
      actorEmail: normalizedActorEmail,
      action: 'promo_save',
      targetType: 'settings',
      targetId: input.id,
      details: `অ্যাডমিন ফিড পোস্ট আপডেট (${input.kind}${saveAsDraft ? ' · Draft/OFF' : ''}): ${title.slice(0, 60)}`,
    }).catch(() => {});
    return input.id;
  }

  const postRef = doc(collection(adminDb, 'feedPosts'));
  const fsType = mapKindToFirestorePostType(input.kind);
  // Strictly <= 23 fields matching firestore.rules `feedPosts` create check (must start 'active')
  await setDoc(postRef, {
    type: fsType,
    authorUid: input.actorUid,
    authorName: (input.actorName || 'MessFamily Official').trim().slice(0, 100),
    authorPhotoURL: input.actorPhotoURL ? input.actorPhotoURL.slice(0, 500) : null,
    authorRole: 'admin',
    authorMessId: input.messId || null,
    authorMessName: input.messName ? input.messName.slice(0, 100) : 'MessFamily Official',
    area,
    title,
    body,
    photos,
    audience: 'public',
    shareCount: 0,
    reportMeta,
    budgetMin: null,
    budgetMax: null,
    moveInDate: null,
    preferredMemberType: 'all',
    status: 'active',
    moderatedReason: null,
    moderatedByEmail: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (saveAsDraft) {
    // Immediate moderation update sets status='hidden' so Draft/OFF posts never appear in live feed
    await updateDoc(postRef, {
      status: 'hidden',
      moderatedReason: 'Draft / OFF',
      moderatedByEmail: normalizedActorEmail,
      updatedAt: serverTimestamp(),
    });
  }

  await appendPlatformAudit({
    actorEmail: normalizedActorEmail,
    action: 'promo_save',
    targetType: 'settings',
    targetId: postRef.id,
    details: `অ্যাডমিন ফিড পোস্ট ${saveAsDraft ? 'ড্রাফট সেভ' : 'প্রকাশ'} (${input.kind}): ${title.slice(0, 60)}`,
  }).catch(() => {});

  return postRef.id;
}

export async function toggleAdminFeedPostActive(
  postId: string,
  title: string,
  nextActive: boolean,
  actorEmail: string
): Promise<void> {
  const normalizedActorEmail = normalizeAdminEmail(actorEmail);
  await updateDoc(doc(adminDb, 'feedPosts', postId), {
    status: nextActive ? 'active' : 'hidden',
    moderatedReason: nextActive ? null : 'Draft / OFF',
    moderatedByEmail: normalizedActorEmail,
    updatedAt: serverTimestamp(),
  });
  await appendPlatformAudit({
    actorEmail: normalizedActorEmail,
    action: 'promo_save',
    targetType: 'settings',
    targetId: postId,
    details: nextActive ? `পোস্ট চালু করা হয়েছে: ${title.slice(0, 60)}` : `পোস্ট ড্রাফট/বন্ধ করা হয়েছে: ${title.slice(0, 60)}`,
  }).catch(() => {});
}

export async function togglePinAdminFeedPost(
  post: FeedPost,
  nextPinned: boolean,
  actorEmail: string
): Promise<void> {
  const existing = (post.reportMeta || {}) as Record<string, unknown>;
  let nextMeta: Record<string, unknown>;

  if (post.type === 'mess_report') {
    let packed: Record<string, unknown> = {};
    if (typeof existing.meta === 'string' && existing.meta.trim().startsWith('{')) {
      try {
        packed = JSON.parse(existing.meta) as Record<string, unknown>;
      } catch {
        packed = {};
      }
    }
    packed.pinned = nextPinned;
    nextMeta = {
      messName: existing.messName ?? '',
      messNumber: existing.messNumber ?? '',
      area: existing.area ?? post.area,
      progressPct: typeof existing.progressPct === 'number' ? existing.progressPct : 0,
      perfLabel: existing.perfLabel ?? '',
      goodPoints: existing.goodPoints ?? '',
      badPoints: existing.badPoints ?? '',
      meta: JSON.stringify(packed).slice(0, 380),
    };
  } else {
    nextMeta = { ...existing, pinned: nextPinned };
  }

  await updateDoc(doc(adminDb, 'feedPosts', post.id), {
    reportMeta: nextMeta,
    updatedAt: serverTimestamp(),
  });

  await appendPlatformAudit({
    actorEmail: normalizeAdminEmail(actorEmail),
    action: 'promo_save',
    targetType: 'settings',
    targetId: post.id,
    details: nextPinned ? `পোস্ট পিন করা হয়েছে: ${post.title}` : `পিন সরানো হয়েছে: ${post.title}`,
  }).catch(() => {});
}

export async function deleteAdminFeedPost(postId: string, title: string, actorEmail: string): Promise<void> {
  await deleteDoc(doc(adminDb, 'feedPosts', postId));
  await appendPlatformAudit({
    actorEmail: normalizeAdminEmail(actorEmail),
    action: 'promo_save',
    targetType: 'settings',
    targetId: postId,
    details: `অ্যাডমিন ফিড পোস্ট মুছে ফেলা হয়েছে: ${title.slice(0, 60)}`,
  }).catch(() => {});
}
