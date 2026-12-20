import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { getTodayDhakaYMD } from './dateUtils';
import { db } from './firebase';
import {
  buildMatchAlertBody,
  canSendMatchAlertNow,
  createEmptySeatMatchState,
  getMatchedPostsForPref,
  sanitizeAreas,
  sanitizeFacilities,
  SEAT_MATCH_CONSTRAINTS,
  trimAlertedKeys,
  type SeatMatchPref,
  type SeatMatchPrefInput,
  type SeatMatchResult,
  type SeatMatchState,
} from './seatMatchingEngine';
import type { ToLetPost, ToLetPreferredType } from './toLetEngine';

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return 0;
}

function normalizePref(raw: Record<string, unknown>): SeatMatchPref {
  const rawAreas = Array.isArray(raw.areas)
    ? raw.areas.filter((a): a is string => typeof a === 'string')
    : [];
  const rawFacs = Array.isArray(raw.facilities)
    ? raw.facilities.filter((f): f is string => typeof f === 'string')
    : [];
  const typeRaw = raw.type;
  const type: SeatMatchPref['type'] =
    typeRaw === 'seat' || typeRaw === 'room' ? typeRaw : 'all';
  const memRaw = raw.preferredMemberType;
  const preferredMemberType: ToLetPreferredType =
    memRaw === 'student' || memRaw === 'working' ? memRaw : 'all';
  const budgetRaw = raw.budgetMax;
  const budgetMax =
    typeof budgetRaw === 'number' && Number.isFinite(budgetRaw) && budgetRaw > 0
      ? Math.round(budgetRaw)
      : null;
  const qStart =
    typeof raw.quietStartHour === 'number' &&
    raw.quietStartHour >= 0 &&
    raw.quietStartHour <= 23
      ? Math.floor(raw.quietStartHour)
      : SEAT_MATCH_CONSTRAINTS.DEFAULT_QUIET_START;
  const qEnd =
    typeof raw.quietEndHour === 'number' &&
    raw.quietEndHour >= 0 &&
    raw.quietEndHour <= 23
      ? Math.floor(raw.quietEndHour)
      : SEAT_MATCH_CONSTRAINTS.DEFAULT_QUIET_END;
  const cap =
    typeof raw.dailyCap === 'number' &&
    raw.dailyCap >= SEAT_MATCH_CONSTRAINTS.MIN_DAILY_CAP &&
    raw.dailyCap <= SEAT_MATCH_CONSTRAINTS.MAX_DAILY_CAP
      ? Math.floor(raw.dailyCap)
      : SEAT_MATCH_CONSTRAINTS.DEFAULT_DAILY_CAP;

  return {
    areas: sanitizeAreas(rawAreas),
    budgetMax,
    type,
    preferredMemberType,
    moveInDate:
      typeof raw.moveInDate === 'string' && raw.moveInDate.trim()
        ? raw.moveInDate.trim()
        : null,
    facilities: sanitizeFacilities(rawFacs),
    active: raw.active !== false,
    optedOut: raw.optedOut === true,
    quietHoursEnabled: raw.quietHoursEnabled !== false,
    quietStartHour: qStart,
    quietEndHour: qEnd,
    dailyCap: cap,
    updatedAtMs: tsToMs(raw.updatedAt),
  };
}

export function subscribeMySeatMatchPref(
  uid: string,
  onData: (pref: SeatMatchPref | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const ref = doc(db, 'users', uid, 'seatMatchPrefs', 'default');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(normalizePref(snap.data() as Record<string, unknown>));
    },
    (err) => {
      console.warn('subscribeMySeatMatchPref error:', err);
      onError?.(err);
      onData(null);
    }
  );
}

export async function fetchMySeatMatchPref(uid: string): Promise<SeatMatchPref | null> {
  const ref = doc(db, 'users', uid, 'seatMatchPrefs', 'default');
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  return normalizePref(snap.data() as Record<string, unknown>);
}

const SEAT_MATCH_WRITE_TIMEOUT_MS = 15000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error(`Operation timed out: ${label}`) as Error & { code?: string };
      err.code = 'timeout';
      reject(err);
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

export async function saveSeatMatchPref(
  uid: string,
  input: SeatMatchPrefInput
): Promise<void> {
  const ref = doc(db, 'users', uid, 'seatMatchPrefs', 'default');
  await withTimeout(
    setDoc(ref, {
      areas: sanitizeAreas(input.areas),
      budgetMax:
        input.budgetMax !== null && Number.isFinite(input.budgetMax) && input.budgetMax > 0
          ? Math.round(input.budgetMax)
          : null,
      type: input.type,
      preferredMemberType: input.preferredMemberType,
      moveInDate: input.moveInDate && input.moveInDate.trim() ? input.moveInDate.trim() : null,
      facilities: sanitizeFacilities(input.facilities),
      active: Boolean(input.active),
      optedOut: Boolean(input.optedOut),
      quietHoursEnabled: Boolean(input.quietHoursEnabled),
      quietStartHour: Math.max(0, Math.min(23, Math.floor(input.quietStartHour))),
      quietEndHour: Math.max(0, Math.min(23, Math.floor(input.quietEndHour))),
      dailyCap: Math.max(
        SEAT_MATCH_CONSTRAINTS.MIN_DAILY_CAP,
        Math.min(SEAT_MATCH_CONSTRAINTS.MAX_DAILY_CAP, Math.floor(input.dailyCap))
      ),
      updatedAt: serverTimestamp(),
    }),
    SEAT_MATCH_WRITE_TIMEOUT_MS,
    'saveSeatMatchPref'
  );
}

export async function setSeatMatchPaused(
  uid: string,
  paused: boolean
): Promise<void> {
  const ref = doc(db, 'users', uid, 'seatMatchPrefs', 'default');
  await withTimeout(
    updateDoc(ref, {
      active: !paused,
      updatedAt: serverTimestamp(),
    }),
    SEAT_MATCH_WRITE_TIMEOUT_MS,
    'setSeatMatchPaused'
  );
}

export async function setSeatMatchOptOut(
  uid: string,
  optedOut: boolean
): Promise<void> {
  const ref = doc(db, 'users', uid, 'seatMatchPrefs', 'default');
  await withTimeout(
    updateDoc(ref, {
      optedOut,
      active: optedOut ? false : true,
      updatedAt: serverTimestamp(),
    }),
    SEAT_MATCH_WRITE_TIMEOUT_MS,
    'setSeatMatchOptOut'
  );
}

export async function deleteSeatMatchPref(uid: string): Promise<void> {
  await withTimeout(
    deleteDoc(doc(db, 'users', uid, 'seatMatchPrefs', 'default')),
    SEAT_MATCH_WRITE_TIMEOUT_MS,
    'deleteSeatMatchPref'
  );
}

async function fetchSeatMatchState(uid: string): Promise<SeatMatchState> {
  const today = getTodayDhakaYMD();
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'seatMatchMeta', 'default'));
    if (!snap.exists()) return createEmptySeatMatchState(today);
    const d = snap.data() as Record<string, unknown>;
    const rawMap =
      d.alertedKeys && typeof d.alertedKeys === 'object'
        ? (d.alertedKeys as Record<string, unknown>)
        : {};
    const alertedKeys: Record<string, number> = {};
    for (const [k, v] of Object.entries(rawMap)) {
      if (typeof v === 'number' && Number.isFinite(v)) alertedKeys[k] = v;
    }
    return {
      dailyYmd: typeof d.dailyYmd === 'string' ? d.dailyYmd : today,
      dailyCount:
        typeof d.dailyCount === 'number' && Number.isFinite(d.dailyCount)
          ? Math.max(0, Math.floor(d.dailyCount))
          : 0,
      alertedKeys,
    };
  } catch {
    return createEmptySeatMatchState(today);
  }
}

export interface SyncMatchSummary {
  matched: SeatMatchResult[];
  alertsSent: number;
  skippedQuietHours: number;
  skippedDailyCap: number;
}

/**
 * Syncs a seeker's private match signals (anonymous aggregate counters for managers)
 * and creates idempotent in-app notifications respecting daily cap, quiet hours,
 * pause state, opt-out state, and expired/filled exclusions.
 *
 * PRIVACY: Manager ONLY ever sees an integer count on /toLetMatchCounts/{postId}.
 * Seeker uid, name, budget, and preferences are NEVER written to any manager-readable doc.
 */
export async function syncSeekerMatchesAndAlerts(params: {
  uid: string;
  pref: SeatMatchPref | null;
  posts: ReadonlyArray<ToLetPost>;
  lang?: 'bn' | 'en';
}): Promise<SyncMatchSummary> {
  const { uid, pref, posts } = params;
  const lang = params.lang ?? 'bn';
  const nowDate = new Date();
  const nowMs = nowDate.getTime();
  const todayYMD = getTodayDhakaYMD();

  const matched =
    pref && pref.active && !pref.optedOut
      ? getMatchedPostsForPref(posts, pref, { viewerUid: uid, nowMs })
      : [];
  const matchedById = new Map<string, SeatMatchResult>();
  for (const m of matched) matchedById.set(m.post.id, m);

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { matched, alertsSent: 0, skippedQuietHours: 0, skippedDailyCap: 0 };
  }

  // 1. Reconcile anonymous match counts via owner-only guard docs
  try {
    const logsSnap = await getDocs(
      query(collection(db, 'users', uid, 'seatMatchLogs'), limit(100))
    );
    const existingLogIds = new Set(logsSnap.docs.map((d) => d.id));

    // Add newly matched eligible posts (capped at 10 per pass for quota safety)
    let added = 0;
    for (const m of matched) {
      if (existingLogIds.has(m.post.id)) continue;
      if (added >= 10) break;
      try {
        const batch = writeBatch(db);
        const logRef = doc(db, 'users', uid, 'seatMatchLogs', m.post.id);
        const countRef = doc(db, 'toLetMatchCounts', m.post.id);
        batch.set(logRef, {
          postId: m.post.id,
          createdAt: serverTimestamp(),
        });
        batch.set(
          countRef,
          {
            postId: m.post.id,
            messId: m.post.messId,
            count: increment(1),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        await batch.commit();
        added++;
      } catch (err) {
        console.debug('seatMatch count +1 skipped:', err);
      }
    }

    // Remove unmatched posts (paused, opted out, edited prefs, expired, filled)
    let removed = 0;
    for (const postId of existingLogIds) {
      if (matchedById.has(postId)) continue;
      if (removed >= 10) break;
      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'users', uid, 'seatMatchLogs', postId));
        batch.update(doc(db, 'toLetMatchCounts', postId), {
          count: increment(-1),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        removed++;
      } catch {
        // Fallback: clear private guard if counter doc no longer exists (e.g. post deleted)
        try {
          await deleteDoc(doc(db, 'users', uid, 'seatMatchLogs', postId));
        } catch {
          // ignore
        }
      }
    }
  } catch (err) {
    console.debug('seatMatchLogs reconcile skipped:', err);
  }

  // 2. Dispatch idempotent self in-app notifications respecting cap + quiet hours
  if (!pref || !pref.active || pref.optedOut || matched.length === 0) {
    return { matched, alertsSent: 0, skippedQuietHours: 0, skippedDailyCap: 0 };
  }

  const state = await fetchSeatMatchState(uid);
  const nextState: SeatMatchState = {
    dailyYmd: state.dailyYmd === todayYMD ? state.dailyYmd : todayYMD,
    dailyCount: state.dailyYmd === todayYMD ? state.dailyCount : 0,
    alertedKeys: { ...state.alertedKeys },
  };

  let alertsSent = 0;
  let skippedQuietHours = 0;
  let skippedDailyCap = 0;

  for (const m of matched) {
    const check = canSendMatchAlertNow(pref, nextState, m.alertKey, todayYMD, nowDate);
    if (!check.ok) {
      if (check.reason === 'quiet_hours') skippedQuietHours++;
      if (check.reason === 'daily_cap') skippedDailyCap++;
      continue;
    }

    const notifId = `sm_${uid}_${m.post.id}_${m.renewalEpoch}`.slice(0, 120);
    try {
      await setDoc(doc(db, 'notifications', notifId), {
        userId: uid,
        messId: null,
        type: 'tolet',
        category: 'notice',
        titleKey: 'tolet_seat_match',
        title:
          lang === 'en'
            ? 'New seat matched your preference'
            : 'আপনার পছন্দের সাথে মিলেছে নতুন সিট',
        body: buildMatchAlertBody(m, lang),
        link: {
          tab: 'more',
          route: `/feed?item=tolet_${m.post.id}`,
          entryId: m.post.id,
          messId: m.post.messId,
        },
        read: false,
        createdAt: serverTimestamp(),
        actorId: uid,
      });
      nextState.alertedKeys[m.alertKey] = nowMs;
      nextState.dailyCount += 1;
      alertsSent++;
    } catch (err) {
      // Deterministic doc may already exist or permission/network prevented write
      console.debug('seatMatch notification skipped:', err);
    }
  }

  if (alertsSent > 0) {
    try {
      await setDoc(doc(db, 'users', uid, 'seatMatchMeta', 'default'), {
        dailyYmd: nextState.dailyYmd,
        dailyCount: Math.min(SEAT_MATCH_CONSTRAINTS.MAX_DAILY_CAP, nextState.dailyCount),
        alertedKeys: trimAlertedKeys(nextState.alertedKeys),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.debug('seatMatchMeta update skipped:', err);
    }
  }

  return { matched, alertsSent, skippedQuietHours, skippedDailyCap };
}

/**
 * Manager-only subscription to anonymous matched-seeker counts for their mess's posts.
 * Contains ONLY integer counts per postId — NEVER seeker names, uids, or budgets.
 */
export function subscribeMessToLetMatchCounts(
  messId: string,
  enabled: boolean,
  onData: (countsByPostId: Record<string, number>) => void
): Unsubscribe {
  if (!enabled || !messId) {
    onData({});
    return () => {};
  }
  const q = query(
    collection(db, 'toLetMatchCounts'),
    where('messId', '==', messId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, number> = {};
      for (const d of snap.docs) {
        const raw = d.data() as Record<string, unknown>;
        const c =
          typeof raw.count === 'number' && Number.isFinite(raw.count)
            ? Math.max(0, Math.floor(raw.count))
            : 0;
        map[d.id] = c;
      }
      onData(map);
    },
    (err) => {
      console.warn('subscribeMessToLetMatchCounts error:', err);
      onData({});
    }
  );
}
