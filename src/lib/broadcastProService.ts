import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { adminDb } from './firebase';
import { normalizeAdminEmail } from './adminConfig';
import { appendPlatformAudit } from './adminService';
import { isValidYMD } from './dateUtils';
import {
  normalizeBroadcastDeepLink,
  resolveBroadcastRecipients,
  type BroadcastDeliveryStats,
  type BroadcastMessLite,
  type BroadcastProDoc,
  type BroadcastProSegment,
  type BroadcastRecipientDirectory,
  type BroadcastStatus,
  type BroadcastTemplateItem,
  type BroadcastUserLite,
} from './broadcastProEngine';

function tsToMs(value: unknown): number | null {
  if (!value) return null;
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'object' && value !== null && 'toMillis' in value) {
    const fn = (value as { toMillis?: unknown }).toMillis;
    if (typeof fn === 'function') {
      const res = fn.call(value);
      return typeof res === 'number' && Number.isFinite(res) ? res : null;
    }
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return null;
}

function validSegment(raw: unknown, targetMode: 'all' | 'single'): BroadcastProSegment {
  if (
    raw === 'all' ||
    raw === 'area' ||
    raw === 'new_7d' ||
    raw === 'inactive_14d' ||
    raw === 'managers_only' ||
    raw === 'members_only' ||
    raw === 'verified_messes' ||
    raw === 'single'
  ) {
    return raw;
  }
  return targetMode === 'single' ? 'single' : 'all';
}

function validStatus(raw: unknown, active: boolean): BroadcastStatus {
  if (raw === 'sent' || raw === 'scheduled' || raw === 'cancelled') return raw;
  return active ? 'sent' : 'cancelled';
}

// ============================================================================
// Reusable Templates (stored in platformSettings/broadcastTemplates)
// ============================================================================

const TEMPLATES_DOC_REF = () => doc(adminDb, 'platformSettings', 'broadcastTemplates');

export async function fetchBroadcastTemplates(): Promise<BroadcastTemplateItem[]> {
  try {
    const snap = await getDoc(TEMPLATES_DOC_REF());
    if (!snap.exists()) return [];
    const rawItems = snap.data().items;
    if (!Array.isArray(rawItems)) return [];
    return rawItems
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => {
        const mode = item.segment === 'single' ? 'single' : 'all';
        return {
          id: String(item.id ?? `tpl_${Math.random().toString(36).slice(2, 8)}`),
          name: String(item.name ?? '').slice(0, 80),
          title: String(item.title ?? '').slice(0, 150),
          body: String(item.body ?? '').slice(0, 2000),
          segment: validSegment(item.segment, mode),
          segmentArea: typeof item.segmentArea === 'string' ? item.segmentArea.slice(0, 80) : '',
          deepLink: typeof item.deepLink === 'string' ? item.deepLink.slice(0, 120) : '',
          sendPush: item.sendPush === true,
          updatedAtMs: typeof item.updatedAtMs === 'number' ? item.updatedAtMs : Date.now(),
        };
      })
      .filter((item) => item.name.trim() && item.title.trim() && item.body.trim())
      .slice(0, 30);
  } catch (err) {
    console.warn('Could not load broadcast templates:', err);
    return [];
  }
}

export async function saveBroadcastTemplate(params: {
  existing: BroadcastTemplateItem[];
  template: Omit<BroadcastTemplateItem, 'id' | 'updatedAtMs'> & { id?: string };
  actorEmail: string;
}): Promise<BroadcastTemplateItem[]> {
  const name = params.template.name.trim().slice(0, 80);
  const title = params.template.title.trim().slice(0, 150);
  const body = params.template.body.trim().slice(0, 2000);
  if (!name) throw new Error('টেমপ্লেটের নাম লিখুন।');
  if (!title || !body) throw new Error('শিরোনাম ও বিবরণ প্রয়োজন।');

  const id = params.template.id?.trim() || `tpl_${Date.now().toString(36)}`;
  const item: BroadcastTemplateItem = {
    id,
    name,
    title,
    body,
    segment: params.template.segment,
    segmentArea: (params.template.segmentArea ?? '').trim().slice(0, 80),
    deepLink: normalizeBroadcastDeepLink(params.template.deepLink) ?? '',
    sendPush: params.template.sendPush,
    updatedAtMs: Date.now(),
  };

  const next = [item, ...params.existing.filter((x) => x.id !== id)].slice(0, 30);
  await setDoc(TEMPLATES_DOC_REF(), {
    items: next,
    updatedByEmail: normalizeAdminEmail(params.actorEmail),
    updatedAt: serverTimestamp(),
  });
  return next;
}

export async function deleteBroadcastTemplate(params: {
  existing: BroadcastTemplateItem[];
  templateId: string;
  actorEmail: string;
}): Promise<BroadcastTemplateItem[]> {
  const next = params.existing.filter((x) => x.id !== params.templateId);
  await setDoc(TEMPLATES_DOC_REF(), {
    items: next,
    updatedByEmail: normalizeAdminEmail(params.actorEmail),
    updatedAt: serverTimestamp(),
  });
  return next;
}

// ============================================================================
// Live Recipient Directory (real Firestore users + active mess memberships)
// ============================================================================

export async function fetchRecipientUserDirectory(
  messes: ReadonlyArray<BroadcastMessLite>
): Promise<BroadcastRecipientDirectory> {
  const usersByUid: Record<string, BroadcastUserLite> = {};
  let pushInfoLoaded = false;

  try {
    const usersSnap = await getDocs(query(collection(adminDb, 'users'), limit(500)));
    pushInfoLoaded = true;
    for (const d of usersSnap.docs) {
      const raw = d.data();
      const tokens = raw.fcmTokens;
      const hasPushToken =
        Array.isArray(tokens) && tokens.some((t) => typeof t === 'string' && t.trim().length > 0);
      usersByUid[d.id] = {
        uid: d.id,
        name: String(raw.name ?? ''),
        createdAtMs: tsToMs(raw.createdAt),
        lastActiveAtMs: tsToMs(raw.lastActiveAt),
        deactivated: raw.deactivated === true,
        hasPushToken,
      };
    }
  } catch (err) {
    console.warn('Could not load user directory for broadcasts:', err);
  }

  const managerUidsByMess: Record<string, string[]> = {};
  const memberUidsByMess: Record<string, string[]> = {};
  const activeMesses = messes.filter((m) => !m.deactivated && !m.closed);

  // Bounded parallel batches of 10 messes to keep reads snappy and safe
  for (let i = 0; i < activeMesses.length; i += 10) {
    const chunk = activeMesses.slice(i, i + 10);
    await Promise.all(
      chunk.map(async (mess) => {
        try {
          const snap = await getDocs(collection(adminDb, 'messes', mess.id, 'members'));
          const managers: string[] = [];
          const members: string[] = [];
          for (const d of snap.docs) {
            const raw = d.data();
            if (raw.status === 'left') continue;
            // Skip offline/placeholder records without real Firebase account
            if (raw.isOffline === true || d.id.startsWith('offline_')) continue;
            if (raw.role === 'manager') managers.push(d.id);
            else members.push(d.id);
          }
          managerUidsByMess[mess.id] = managers;
          memberUidsByMess[mess.id] = members;
        } catch {
          managerUidsByMess[mess.id] = [];
          memberUidsByMess[mess.id] = [];
        }
      })
    );
  }

  return { managerUidsByMess, memberUidsByMess, usersByUid, pushInfoLoaded };
}

// ============================================================================
// Broadcast History + Delivery/Read Stats
// ============================================================================

export async function fetchBroadcastsPro(): Promise<BroadcastProDoc[]> {
  const snap = await getDocs(
    query(
      collection(adminDb, 'platformBroadcasts'),
      orderBy('createdAt', 'desc'),
      limit(100)
    )
  );
  return snap.docs.map((d) => {
    const raw = d.data();
    const targetMode: 'all' | 'single' = raw.targetMode === 'single' ? 'single' : 'all';
    const active = raw.active === true;
    const status = validStatus(raw.status, active);
    const segment = validSegment(raw.segment, targetMode);
    return {
      id: d.id,
      title: String(raw.title ?? ''),
      body: String(raw.body ?? ''),
      expiresAt:
        typeof raw.expiresAt === 'string' && isValidYMD(raw.expiresAt) ? raw.expiresAt : null,
      targetMode,
      segment,
      segmentArea: typeof raw.segmentArea === 'string' ? raw.segmentArea : null,
      targetMessId: typeof raw.targetMessId === 'string' ? raw.targetMessId : null,
      targetMessName: typeof raw.targetMessName === 'string' ? raw.targetMessName : null,
      targetMessIds: Array.isArray(raw.targetMessIds)
        ? raw.targetMessIds.filter((x): x is string => typeof x === 'string')
        : [],
      status,
      scheduledForMs: tsToMs(raw.scheduledFor),
      sentAtMs: tsToMs(raw.sentAt) ?? (status === 'sent' ? tsToMs(raw.createdAt) : null),
      deepLink: typeof raw.deepLink === 'string' ? raw.deepLink : null,
      sendPush: raw.sendPush === true,
      deliveredNotifCount:
        typeof raw.deliveredNotifCount === 'number' && Number.isFinite(raw.deliveredNotifCount)
          ? raw.deliveredNotifCount
          : 0,
      pushEligibleCount:
        typeof raw.pushEligibleCount === 'number' && Number.isFinite(raw.pushEligibleCount)
          ? raw.pushEligibleCount
          : 0,
      isTest: raw.isTest === true,
      createdByEmail: String(raw.createdByEmail ?? ''),
      createdAtMs: tsToMs(raw.createdAt),
      active,
      cancelledAtMs: tsToMs(raw.cancelledAt),
      cancelledByEmail: typeof raw.cancelledByEmail === 'string' ? raw.cancelledByEmail : null,
    };
  });
}

export async function fetchBroadcastDeliveryStats(
  broadcasts: ReadonlyArray<BroadcastProDoc>
): Promise<Record<string, BroadcastDeliveryStats>> {
  const statsMap: Record<string, BroadcastDeliveryStats> = {};
  for (const b of broadcasts) {
    statsMap[b.id] = {
      deliveredNotifs: b.deliveredNotifCount,
      readNotifs: 0,
      noticeSeenCount: 0,
    };
  }

  // 1) Real read counts from notifications where titleKey == 'notice_platform' (single query, no composite index)
  try {
    const notifSnap = await getDocs(
      query(
        collection(adminDb, 'notifications'),
        where('titleKey', '==', 'notice_platform'),
        limit(500)
      )
    );
    const countedDelivered: Record<string, number> = {};
    const countedRead: Record<string, number> = {};
    for (const d of notifSnap.docs) {
      const raw = d.data();
      const entryId = raw.link && typeof raw.link === 'object' ? (raw.link as { entryId?: unknown }).entryId : null;
      if (typeof entryId !== 'string' || !statsMap[entryId]) continue;
      countedDelivered[entryId] = (countedDelivered[entryId] ?? 0) + 1;
      if (raw.read === true) {
        countedRead[entryId] = (countedRead[entryId] ?? 0) + 1;
      }
    }
    for (const id of Object.keys(statsMap)) {
      if (countedDelivered[id] !== undefined) {
        statsMap[id].deliveredNotifs = Math.max(statsMap[id].deliveredNotifs, countedDelivered[id]);
      }
      if (countedRead[id] !== undefined) {
        statsMap[id].readNotifs = countedRead[id];
      }
    }
  } catch (err) {
    console.warn('Could not read notice_platform notification stats:', err);
  }

  // 2) Notice-board seenBy counts for the 12 most recent sent broadcasts
  const recentSent = broadcasts.filter((b) => b.status === 'sent').slice(0, 12);
  await Promise.all(
    recentSent.map(async (b) => {
      if (b.targetMessIds.length === 0) return;
      const noticeId = `pb_${b.id}`;
      const counts = await Promise.all(
        b.targetMessIds.slice(0, 50).map(async (messId) => {
          try {
            const snap = await getDoc(doc(adminDb, 'messes', messId, 'notices', noticeId));
            if (!snap.exists()) return 0;
            const seenBy = snap.data().seenBy;
            return Array.isArray(seenBy) ? seenBy.length : 0;
          } catch {
            return 0;
          }
        })
      );
      statsMap[b.id].noticeSeenCount = counts.reduce((sum, n) => sum + n, 0);
    })
  );

  return statsMap;
}

// ============================================================================
// Internal Delivery Pipeline (mess notice boards + per-user notifications)
// ============================================================================

async function deliverBroadcastContent(params: {
  broadcastId: string;
  title: string;
  body: string;
  expiresAt: string | null;
  segment: BroadcastProSegment;
  deepLink: string | null;
  targetMessIds: string[];
  targetUids: string[];
  actorUid: string;
}): Promise<{ deliveredMesses: number; deliveredNotifs: number }> {
  const noticeId = `pb_${params.broadcastId}`;
  const senderName = 'Mess Manager টিম';

  let deliveredMesses = 0;
  for (let i = 0; i < params.targetMessIds.length; i += 400) {
    const chunk = params.targetMessIds.slice(i, i + 400);
    const batch = writeBatch(adminDb);
    for (const messId of chunk) {
      batch.set(doc(adminDb, 'messes', messId, 'notices', noticeId), {
        title: params.title,
        body: params.body,
        pinned: true,
        expiresAt: params.expiresAt,
        source: 'platform',
        senderName,
        broadcastId: params.broadcastId,
        createdBy: params.actorUid,
        createdByName: 'Mess Manager টিম',
        createdAt: serverTimestamp(),
        updatedAt: null,
        deleted: false,
        seenBy: [],
      });
    }
    await batch.commit();
    deliveredMesses += chunk.length;
  }

  // Per-user notifications (enables real read-tracking + deep link + Notification Bell)
  let deliveredNotifs = 0;
  const trimmedBody = params.body.slice(0, 400);
  const trimmedTitle = params.title.slice(0, 160);
  for (let i = 0; i < params.targetUids.length; i += 400) {
    const chunk = params.targetUids.slice(i, i + 400);
    const batch = writeBatch(adminDb);
    for (const targetUid of chunk) {
      const notifId = `pb_${params.broadcastId}_${targetUid}`.slice(0, 120);
      batch.set(doc(adminDb, 'notifications', notifId), {
        userId: targetUid,
        messId: null,
        type: 'notice',
        category: 'notice',
        titleKey: 'notice_platform',
        title: trimmedTitle,
        body: trimmedBody,
        link: {
          tab: 'home',
          route: params.deepLink ?? null,
          entryId: params.broadcastId,
          messId: null,
        },
        read: false,
        actorId: params.actorUid,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
    deliveredNotifs += chunk.length;
  }

  return { deliveredMesses, deliveredNotifs };
}

// ============================================================================
// Actions: Test Send, Send Now, Schedule, Dispatch Scheduled, Cancel
// ============================================================================

export async function sendBroadcastTestToAdmin(params: {
  title: string;
  body: string;
  deepLink?: string | null;
  actorUid: string;
  actorEmail: string;
}): Promise<{ notifId: string }> {
  const cleanTitle = params.title.trim();
  const cleanBody = params.body.trim();
  if (!cleanTitle || cleanTitle.length > 150) {
    throw new Error('শিরোনাম ১ থেকে ১৫০ অক্ষরের মধ্যে হতে হবে।');
  }
  if (!cleanBody || cleanBody.length > 2000) {
    throw new Error('ঘোষণার বিবরণ ১ থেকে ২০০০ অক্ষরের মধ্যে হতে হবে।');
  }
  const deepLink = params.deepLink ? normalizeBroadcastDeepLink(params.deepLink) : null;
  const notifRef = doc(collection(adminDb, 'notifications'));
  await setDoc(notifRef, {
    userId: params.actorUid,
    messId: null,
    type: 'notice',
    category: 'notice',
    titleKey: 'notice_platform',
    title: `[TEST] ${cleanTitle}`.slice(0, 160),
    body: cleanBody.slice(0, 400),
    link: {
      tab: 'home',
      route: deepLink,
      entryId: `test_${Date.now()}`,
      messId: null,
    },
    read: false,
    actorId: params.actorUid,
    createdAt: serverTimestamp(),
  });

  await appendPlatformAudit({
    actorEmail: params.actorEmail,
    action: 'broadcast_send',
    targetType: 'broadcast',
    targetId: notifRef.id,
    reason: '[TEST] Admin self-preview',
    details: cleanTitle.slice(0, 120),
  });

  return { notifId: notifRef.id };
}

export async function createBroadcastPro(params: {
  title: string;
  body: string;
  expiresAt: string | null;
  segment: BroadcastProSegment;
  segmentArea?: string;
  targetMess?: BroadcastMessLite | null;
  deepLink?: string | null;
  sendPush: boolean;
  mode: 'now' | 'schedule';
  scheduledForMs?: number | null;
  messes: ReadonlyArray<BroadcastMessLite>;
  directory: BroadcastRecipientDirectory;
  actorUid: string;
  actorEmail: string;
}): Promise<{
  broadcastId: string;
  status: BroadcastStatus;
  deliveredMesses: number;
  deliveredNotifs: number;
  pushEligibleCount: number;
}> {
  const rawTitle = params.title.trim();
  const title =
    params.segment === 'managers_only' && !rawTitle.startsWith('[ম্যানেজার]')
      ? `[ম্যানেজার] ${rawTitle}`.slice(0, 150)
      : rawTitle;
  const body = params.body.trim();
  if (!title || title.length > 150) {
    throw new Error('শিরোনাম ১ থেকে ১৫০ অক্ষরের মধ্যে হতে হবে।');
  }
  if (!body || body.length > 2000) {
    throw new Error('ঘোষণার বিবরণ ১ থেকে ২০০০ অক্ষরের মধ্যে হতে হবে।');
  }

  const audience = resolveBroadcastRecipients({
    messes: params.messes,
    directory: params.directory,
    segment: params.segment,
    area: params.segmentArea,
    singleMessId: params.targetMess?.id,
  });

  if (audience.messes.length === 0 && audience.targetUids.length === 0) {
    throw new Error('এই সেগমেন্টে কোনো সক্রিয় মেস বা ব্যবহারকারী পাওয়া যায়নি।');
  }

  if (params.mode === 'schedule') {
    if (!params.scheduledForMs || params.scheduledForMs <= Date.now() + 60_000) {
      throw new Error('অনুগ্রহ করে ভবিষ্যতের একটি বৈধ তারিখ ও সময় (Asia/Dhaka) বেছে নিন।');
    }
  }

  const expiresAt = params.expiresAt && isValidYMD(params.expiresAt) ? params.expiresAt : null;
  const deepLink = params.deepLink ? normalizeBroadcastDeepLink(params.deepLink) : null;
  const targetMessIds = audience.messes.map((m) => m.id).slice(0, 500);
  const ruleTargetMode: 'all' | 'single' = params.segment === 'all' ? 'all' : 'single';
  const cleanArea = (params.segmentArea ?? '').trim().slice(0, 80);
  const actorEmail = normalizeAdminEmail(params.actorEmail);

  const broadcastRef = doc(collection(adminDb, 'platformBroadcasts'));
  const broadcastId = broadcastRef.id;
  const isSchedule = params.mode === 'schedule';

  await setDoc(broadcastRef, {
    title,
    body,
    expiresAt,
    targetMode: ruleTargetMode,
    segment: params.segment,
    segmentArea: cleanArea || null,
    targetMessId: params.segment === 'single' ? (params.targetMess?.id ?? null) : null,
    targetMessName:
      params.segment === 'single'
        ? (params.targetMess?.name ?? null)
        : params.segment === 'area' && cleanArea
          ? `এলাকা: ${cleanArea}`.slice(0, 150)
          : null,
    targetMessIds,
    status: isSchedule ? 'scheduled' : 'sent',
    scheduledFor: isSchedule && params.scheduledForMs ? Timestamp.fromMillis(params.scheduledForMs) : null,
    sentAt: isSchedule ? null : serverTimestamp(),
    deepLink,
    sendPush: params.sendPush,
    deliveredNotifCount: 0,
    pushEligibleCount: audience.pushEligibleCount,
    isTest: false,
    createdByEmail: actorEmail,
    createdAt: serverTimestamp(),
    active: !isSchedule,
    cancelledAt: null,
    cancelledByEmail: null,
  });

  if (isSchedule) {
    await appendPlatformAudit({
      actorEmail,
      action: 'broadcast_send',
      targetType: 'broadcast',
      targetId: broadcastId,
      reason: `Scheduled (${params.segment})`,
      details: `${title.slice(0, 90)} • ${audience.messes.length} messes / ${audience.targetUids.length} users`,
    });
    return {
      broadcastId,
      status: 'scheduled',
      deliveredMesses: 0,
      deliveredNotifs: 0,
      pushEligibleCount: audience.pushEligibleCount,
    };
  }

  const { deliveredMesses, deliveredNotifs } = await deliverBroadcastContent({
    broadcastId,
    title,
    body,
    expiresAt,
    segment: params.segment,
    deepLink,
    targetMessIds,
    targetUids: audience.targetUids,
    actorUid: params.actorUid,
  });

  await updateDoc(broadcastRef, {
    deliveredNotifCount: Math.min(deliveredNotifs, 10000),
    pushEligibleCount: Math.min(audience.pushEligibleCount, 10000),
  });

  await appendPlatformAudit({
    actorEmail,
    action: 'broadcast_send',
    targetType: 'broadcast',
    targetId: broadcastId,
    reason: `Sent (${params.segment})`,
    details: `${title.slice(0, 80)} • ${deliveredMesses} messes • ${deliveredNotifs} notifs${params.sendPush ? ` • push:${audience.pushEligibleCount}` : ''}`,
  });

  return {
    broadcastId,
    status: 'sent',
    deliveredMesses,
    deliveredNotifs,
    pushEligibleCount: audience.pushEligibleCount,
  };
}

export async function dispatchScheduledBroadcast(params: {
  broadcast: BroadcastProDoc;
  messes: ReadonlyArray<BroadcastMessLite>;
  directory: BroadcastRecipientDirectory;
  actorUid: string;
  actorEmail: string;
}): Promise<{ deliveredMesses: number; deliveredNotifs: number }> {
  const b = params.broadcast;
  if (b.status !== 'scheduled') {
    throw new Error('শুধুমাত্র নির্ধারিত (Scheduled) ঘোষণা এখন পাঠানো যাবে।');
  }

  const targetMessObj =
    b.segment === 'single' && b.targetMessId
      ? params.messes.find((m) => m.id === b.targetMessId) ?? null
      : null;

  const audience = resolveBroadcastRecipients({
    messes: params.messes,
    directory: params.directory,
    segment: b.segment,
    area: b.segmentArea ?? undefined,
    singleMessId: targetMessObj?.id,
  });

  const targetMessIds = audience.messes.map((m) => m.id).slice(0, 500);
  if (targetMessIds.length === 0 && audience.targetUids.length === 0) {
    throw new Error('এই সেগমেন্টে কোনো সক্রিয় প্রাপক পাওয়া যায়নি।');
  }

  const { deliveredMesses, deliveredNotifs } = await deliverBroadcastContent({
    broadcastId: b.id,
    title: b.title,
    body: b.body,
    expiresAt: b.expiresAt,
    segment: b.segment,
    deepLink: b.deepLink,
    targetMessIds,
    targetUids: audience.targetUids,
    actorUid: params.actorUid,
  });

  await updateDoc(doc(adminDb, 'platformBroadcasts', b.id), {
    status: 'sent',
    active: true,
    sentAt: serverTimestamp(),
    targetMessIds,
    deliveredNotifCount: Math.min(deliveredNotifs, 10000),
    pushEligibleCount: Math.min(audience.pushEligibleCount, 10000),
  });

  await appendPlatformAudit({
    actorEmail: normalizeAdminEmail(params.actorEmail),
    action: 'broadcast_send',
    targetType: 'broadcast',
    targetId: b.id,
    reason: `Dispatched scheduled (${b.segment})`,
    details: `${b.title.slice(0, 80)} • ${deliveredMesses} messes • ${deliveredNotifs} notifs`,
  });

  return { deliveredMesses, deliveredNotifs };
}

export async function cancelBroadcastPro(params: {
  broadcast: BroadcastProDoc;
  actorEmail: string;
}): Promise<void> {
  const actorEmail = normalizeAdminEmail(params.actorEmail);
  const b = params.broadcast;

  await updateDoc(doc(adminDb, 'platformBroadcasts', b.id), {
    active: false,
    status: 'cancelled',
    cancelledAt: serverTimestamp(),
    cancelledByEmail: actorEmail,
  });

  // Soft-delete already delivered mess board notices
  if (b.status === 'sent' && b.targetMessIds.length > 0) {
    const noticeId = `pb_${b.id}`;
    for (let i = 0; i < b.targetMessIds.length; i += 400) {
      const chunk = b.targetMessIds.slice(i, i + 400);
      const batch = writeBatch(adminDb);
      for (const messId of chunk) {
        batch.update(doc(adminDb, 'messes', messId, 'notices', noticeId), {
          deleted: true,
          updatedAt: serverTimestamp(),
        });
      }
      try {
        await batch.commit();
      } catch {
        // best effort across target messes (some notices may already be deleted or mess removed)
      }
    }
  }

  await appendPlatformAudit({
    actorEmail,
    action: 'broadcast_cancel',
    targetType: 'broadcast',
    targetId: b.id,
    reason: b.status === 'scheduled' ? 'Cancelled scheduled broadcast' : 'Cancelled active broadcast',
    details: b.title.slice(0, 120),
  });
}
