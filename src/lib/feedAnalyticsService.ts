import {
  collection,
  doc,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { getTodayDhakaYMD } from './dateUtils';
import { db } from './firebase';
import type { PostAnalyticsEvent, PostDailyBucket, ToLetPostStats } from './feedAnalyticsEngine';

function tsToMs(val: unknown): number {
  if (val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return 0;
}

function safeNum(val: unknown): number {
  return typeof val === 'number' && Number.isFinite(val) ? Math.max(0, Math.round(val)) : 0;
}

function mapStatsDoc(postId: string, raw: Record<string, unknown>): ToLetPostStats {
  const rawDaily =
    raw.daily && typeof raw.daily === 'object' ? (raw.daily as Record<string, unknown>) : {};
  const daily: Record<string, PostDailyBucket> = {};
  for (const [ymd, val] of Object.entries(rawDaily)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd) || !val || typeof val !== 'object') continue;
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
    postId,
    messId: String(raw.messId ?? ''),
    views: safeNum(raw.views),
    enquiries: safeNum(raw.enquiries),
    interests: safeNum(raw.interests),
    saves: safeNum(raw.saves),
    shares: safeNum(raw.shares),
    daily,
    updatedAtMs: tsToMs(raw.updatedAt),
  };
}

const memoryViewSet = new Set<string>();

function shouldTrackSessionView(postId: string): boolean {
  const key = `mm_view_${postId}`;
  if (memoryViewSet.has(key)) return false;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      if (window.sessionStorage.getItem(key) === '1') {
        memoryViewSet.add(key);
        return false;
      }
      window.sessionStorage.setItem(key, '1');
    }
  } catch {
    // Fallback to in-memory set if sessionStorage unavailable
  }
  memoryViewSet.add(key);
  return true;
}

/**
 * Tracks a real analytics event on messes/{messId}/toLetStats/{postId}.
 * Authenticated users only; best-effort non-blocking write.
 */
export async function trackPostEvent(params: {
  messId: string;
  postId: string;
  event: PostAnalyticsEvent;
  actorUid?: string | null;
  dedupeSession?: boolean;
}): Promise<void> {
  if (!params.messId || !params.postId || !params.actorUid) return;
  if (params.event === 'views' && params.dedupeSession !== false) {
    if (!shouldTrackSessionView(params.postId)) return;
  }
  const today = getTodayDhakaYMD();
  const ref = doc(db, 'messes', params.messId, 'toLetStats', params.postId);
  try {
    await setDoc(
      ref,
      {
        postId: params.postId,
        messId: params.messId,
        [params.event]: increment(1),
        daily: {
          [today]: {
            [params.event]: increment(1),
          },
        },
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Non-blocking analytics write (e.g., offline or strict rule rejection)
  }
}

/**
 * Subscribes to per-post analytics for the mess manager ONLY.
 * Firestore rules restrict read strictly to isManager(messId) || platformAdmin().
 */
export function subscribeMessToLetStats(
  messId: string,
  enabled: boolean,
  onData: (statsByPost: Record<string, ToLetPostStats>) => void
): Unsubscribe {
  if (!enabled || !messId) {
    onData({});
    return () => {};
  }
  const q = query(collection(db, 'messes', messId, 'toLetStats'));
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, ToLetPostStats> = {};
      for (const d of snap.docs) {
        map[d.id] = mapStatsDoc(d.id, d.data() as Record<string, unknown>);
      }
      onData(map);
    },
    (err) => {
      console.warn('toLetStats listener denied/error:', err);
      onData({});
    }
  );
}
