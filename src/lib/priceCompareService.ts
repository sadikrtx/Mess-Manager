import {
  collection,
  doc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import { roundTaka } from './bazarEngine';
import {
  normalizeMarketItemName,
  type MarketPriceEntry,
  type MarketPriceUnit,
} from './priceCompareEngine';

function tsToMs(ts: unknown): number {
  if (ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return 0;
}

export function subscribeMarketPrices(params: {
  includeHidden?: boolean;
  onData: (entries: MarketPriceEntry[]) => void;
  onError?: (err: unknown) => void;
}): Unsubscribe {
  const base = collection(db, 'marketPrices');
  const q = params.includeHidden
    ? query(base, orderBy('date', 'desc'), limit(250))
    : query(base, where('hidden', '==', false), limit(250));

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        const uRaw = String(raw.unit ?? 'kg');
        const unit: MarketPriceUnit =
          uRaw === 'liter' || uRaw === 'dozen' || uRaw === 'piece' || uRaw === 'pack'
            ? uRaw
            : 'kg';
        const createdAt = (raw.createdAt as Timestamp | null | undefined) ?? null;
        return {
          id: d.id,
          area: String(raw.area ?? ''),
          itemName: String(raw.itemName ?? ''),
          normalizedItem: String(raw.normalizedItem ?? normalizeMarketItemName(String(raw.itemName ?? ''))),
          unit,
          price: roundTaka(Number(raw.price ?? 0)),
          marketName: String(raw.marketName ?? ''),
          date: String(raw.date ?? ''),
          hidden: Boolean(raw.hidden),
          reportCount: Math.max(0, Math.round(Number(raw.reportCount ?? 0))),
          createdAt,
          createdAtMs: tsToMs(createdAt),
        };
      });
      params.onData(list);
    },
    (err) => {
      if (params.onError) params.onError(err);
    }
  );
}

/** Submits an anonymized area-public price entry (NO member name, UID, phone, or mess identity). */
export async function submitMarketPrice(params: {
  area: string;
  itemName: string;
  unit: MarketPriceUnit;
  price: number;
  marketName: string;
  date: string;
}): Promise<void> {
  const ref = doc(collection(db, 'marketPrices'));
  const cleanItem = params.itemName.trim().slice(0, 60);
  await setDoc(ref, {
    area: params.area.trim().slice(0, 60),
    itemName: cleanItem,
    normalizedItem: normalizeMarketItemName(cleanItem),
    unit: params.unit,
    price: roundTaka(params.price),
    marketName: params.marketName.trim().slice(0, 80),
    date: params.date,
    hidden: false,
    reportCount: 0,
    createdAt: serverTimestamp(),
  });
}

export async function reportMarketPrice(priceId: string): Promise<void> {
  await updateDoc(doc(db, 'marketPrices', priceId), {
    reportCount: increment(1),
  });
}

export async function setMarketPriceHidden(priceId: string, hidden: boolean): Promise<void> {
  await updateDoc(doc(db, 'marketPrices', priceId), {
    hidden,
  });
}
