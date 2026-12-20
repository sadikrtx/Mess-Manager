import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  BEST_MEMBER_FORMULA_VERSION,
  type BestMemberBadgeRecord,
  type BestMemberResult,
} from './bestMemberEngine';

export function subscribeBestMemberBadges(
  messId: string,
  onData: (badges: BestMemberBadgeRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messes', messId, 'bestMemberBadges'),
    orderBy('monthKey', 'desc'),
    limit(24)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          messId: typeof raw.messId === 'string' ? raw.messId : messId,
          monthKey: String(raw.monthKey ?? d.id),
          winnerMemberIds: Array.isArray(raw.winnerMemberIds)
            ? raw.winnerMemberIds.map(String)
            : [],
          winnerNames: Array.isArray(raw.winnerNames) ? raw.winnerNames.map(String) : [],
          topScore: Number(raw.topScore ?? 0),
          isTie: Boolean(raw.isTie),
          formulaVersion: String(raw.formulaVersion ?? BEST_MEMBER_FORMULA_VERSION),
          createdAt: (raw.createdAt as Timestamp | null | undefined) ?? null,
        };
      });
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

/**
 * Saves an IMMUTABLE monthly badge snapshot for a closed month.
 * Firestore rules block any update or delete so nobody can edit the result.
 */
export async function finalizeBestMemberBadge(params: {
  messId: string;
  result: BestMemberResult;
}): Promise<void> {
  if (!params.result.hasMeaningfulActivity || params.result.winners.length === 0) return;
  const ref = doc(db, 'messes', params.messId, 'bestMemberBadges', params.result.monthKey);
  await setDoc(ref, {
    messId: params.messId,
    monthKey: params.result.monthKey,
    winnerMemberIds: params.result.winners.map((w) => w.memberId),
    winnerNames: params.result.winners.map((w) => w.memberName.slice(0, 80)),
    topScore: Math.min(100, Math.max(1, Math.round(params.result.topScore))),
    isTie: params.result.winners.length > 1,
    formulaVersion: params.result.formulaVersion,
    createdAt: serverTimestamp(),
  });
}
