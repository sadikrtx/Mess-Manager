import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import { appendAuditLog } from './auditService';
import { roundTaka, type BazarSource, type BazarStatus } from './bazarEngine';
import { getMessMonthKey } from './dateUtils';
import {
  computeEntryTotalWeight,
  type MealGuests,
  type MealSettings,
} from './mealEngine';

export type OfflineEntryType =
  | 'bazar_create'
  | 'deposit_request_create'
  | 'meal_upsert'
  | 'shopping_add'
  | 'shopping_toggle'
  | 'chat_send';

export interface OfflineBazarCreateItem {
  id: string;
  kind: 'bazar_create';
  messId: string;
  monthStartDay: number;
  date: string;
  memberId: string;
  memberName: string;
  amount: number;
  items: string;
  source: BazarSource;
  note: string | null;
  isManager: boolean;
  approvalRequired: boolean;
  actorUid: string;
  createdAtMs: number;
}

export interface OfflineDepositRequestCreateItem {
  id: string;
  kind: 'deposit_request_create';
  messId: string;
  monthStartDay: number;
  date: string;
  memberId: string;
  memberName: string;
  amount: number;
  method: string;
  trxId?: string | null;
  note: string | null;
  actorUid: string;
  createdAtMs: number;
}

export interface OfflineMealUpsertItem {
  id: string; // deterministic: `{date}_{memberId}` or unique key
  kind: 'meal_upsert';
  messId: string;
  monthStartDay: number;
  date: string;
  memberId: string;
  memberName: string;
  breakfast: boolean;
  lunch: boolean;
  dinner: boolean;
  guests: MealGuests;
  mealSettings: MealSettings;
  actorUid: string;
  createdAtMs: number;
}

export interface OfflineShoppingAddItem {
  id: string;
  kind: 'shopping_add';
  messId: string;
  text: string;
  quantityNote: string | null;
  addedBy: string;
  addedByName: string;
  createdAtMs: number;
}

export interface OfflineShoppingToggleItem {
  id: string;
  kind: 'shopping_toggle';
  messId: string;
  itemId: string;
  nextDone: boolean;
  actorUid: string;
  actorName: string;
  createdAtMs: number;
}

export interface OfflineChatSendItem {
  id: string;
  kind: 'chat_send';
  messId: string;
  messName: string;
  senderId: string;
  senderName: string;
  text: string;
  replyToId: string | null;
  replyPreview: {
    senderName: string;
    textSnippet: string;
  } | null;
  mentions: string[];
  createdAtMs: number;
}

export type OfflineOutboxItem =
  | OfflineBazarCreateItem
  | OfflineDepositRequestCreateItem
  | OfflineMealUpsertItem
  | OfflineShoppingAddItem
  | OfflineShoppingToggleItem
  | OfflineChatSendItem;

export type ClosedMonthFlagStatus = 'pending' | 'accepted_next_month' | 'voided';

export interface ClosedMonthFlag {
  id: string;
  entryType: 'bazar' | 'depositRequest' | 'meal';
  clientEntryId: string;
  targetMonthKey: string;
  date: string;
  memberId: string;
  memberName: string;
  amount: number | null;
  summary: string;
  payloadJson: string;
  flaggedLabel: string;
  status: ClosedMonthFlagStatus;
  resolutionReason: string | null;
  resolvedBy: string | null;
  resolvedByName: string | null;
  resolvedAt?: Timestamp | null;
  createdBy: string;
  createdAt?: Timestamp;
}

export interface SyncFlushResult {
  syncedCount: number;
  flaggedCount: number;
  rejectedMessages: string[];
  remainingCount: number;
}

/**
 * Generates a Firestore-safe client ID before saving so retries/syncs can never create duplicates.
 */
export function generateClientEntryId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'ent';
  const ts = Date.now().toString(36);
  let rand = '';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    rand = Array.from(bytes, (b) => b.toString(36).padStart(2, '0'))
      .join('')
      .slice(0, 10);
  } else {
    rand = Math.random().toString(36).slice(2, 12);
  }
  return `off_${cleanPrefix}_${ts}_${rand}`.slice(0, 64);
}

function outboxStorageKey(uid: string): string {
  return `mm_offline_outbox_${uid}`;
}

export function readOfflineOutbox(uid: string): OfflineOutboxItem[] {
  if (!uid) return [];
  try {
    const raw = localStorage.getItem(outboxStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineOutboxItem[]) : [];
  } catch {
    return [];
  }
}

export function writeOfflineOutbox(uid: string, items: OfflineOutboxItem[]): void {
  if (!uid) return;
  try {
    if (items.length === 0) {
      localStorage.removeItem(outboxStorageKey(uid));
    } else {
      localStorage.setItem(outboxStorageKey(uid), JSON.stringify(items));
    }
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Adds or updates an item in the user's offline outbox deduplicated by client ID.
 * For meal toggles on the same (messId, date, memberId), keeps the latest state (last-write-wins).
 */
export function upsertOutboxItem(
  existing: OfflineOutboxItem[],
  item: OfflineOutboxItem
): OfflineOutboxItem[] {
  const idx = existing.findIndex((x) => {
    if (x.id === item.id) return true;
    if (
      x.kind === 'meal_upsert' &&
      item.kind === 'meal_upsert' &&
      x.messId === item.messId &&
      x.date === item.date &&
      x.memberId === item.memberId
    ) {
      return true;
    }
    if (
      x.kind === 'shopping_toggle' &&
      item.kind === 'shopping_toggle' &&
      x.messId === item.messId &&
      x.itemId === item.itemId
    ) {
      return true;
    }
    return false;
  });

  if (idx === -1) {
    return [...existing, item];
  }
  const next = [...existing];
  next[idx] = item;
  return next;
}

export function removeOutboxItem(
  existing: OfflineOutboxItem[],
  itemId: string
): OfflineOutboxItem[] {
  return existing.filter((x) => x.id !== itemId);
}

export const CLOSED_MONTH_FLAG_LABEL = 'বন্ধ মাসের এন্ট্রি — ম্যানেজার দেখুন';

/**
 * Pure helper determining whether a target date belongs to a closed month.
 */
export function isTargetMonthClosedOnServer(
  dateYMD: string,
  monthStartDay: number,
  closedMonthKeys: ReadonlySet<string>
): { closed: boolean; monthKey: string } {
  const monthKey = getMessMonthKey(dateYMD, monthStartDay);
  return { closed: closedMonthKeys.has(monthKey), monthKey };
}

function summarizeOutboxItem(item: OfflineBazarCreateItem | OfflineDepositRequestCreateItem | OfflineMealUpsertItem): {
  entryType: 'bazar' | 'depositRequest' | 'meal';
  amount: number | null;
  summary: string;
} {
  if (item.kind === 'bazar_create') {
    return {
      entryType: 'bazar',
      amount: roundTaka(item.amount),
      summary: `বাজার ৳${roundTaka(item.amount)} — ${item.items}`.slice(0, 380),
    };
  }
  if (item.kind === 'deposit_request_create') {
    return {
      entryType: 'depositRequest',
      amount: roundTaka(item.amount),
      summary: `জমা জানান ৳${roundTaka(item.amount)} (${item.method})`.slice(0, 380),
    };
  }
  const parts: string[] = [];
  if (item.breakfast) parts.push('সকাল');
  if (item.lunch) parts.push('দুপুর');
  if (item.dinner) parts.push('রাত');
  const guestTotal = item.guests.breakfast + item.guests.lunch + item.guests.dinner;
  return {
    entryType: 'meal',
    amount: null,
    summary: `মিল আপডেট (${parts.join(', ') || 'সব বন্ধ'}${guestTotal > 0 ? `, গেস্ট +${guestTotal}` : ''})`.slice(0, 380),
  };
}

/**
 * Flushes queued offline entries to Firestore when online:
 * - Rejects cleanly if mess or user was deactivated meanwhile (never silently dropped).
 * - Checks target month status before writing; if closed meanwhile, writes to closedMonthFlags
 *   + auditLog so the closed snapshot is NEVER silently mutated.
 * - Uses pre-generated client IDs with setDoc so retries can NEVER create duplicates.
 */
export async function flushOfflineOutbox(uid: string): Promise<SyncFlushResult> {
  const items = readOfflineOutbox(uid);
  if (items.length === 0) {
    return { syncedCount: 0, flaggedCount: 0, rejectedMessages: [], remainingCount: 0 };
  }

  let syncedCount = 0;
  let flaggedCount = 0;
  const rejectedMessages: string[] = [];
  const remaining: OfflineOutboxItem[] = [];

  // Check user deactivation once
  let userDeactivated = false;
  try {
    const uSnap = await getDoc(doc(db, 'users', uid));
    if (uSnap.exists() && uSnap.data()?.deactivated === true) {
      userDeactivated = true;
    }
  } catch {
    // Still offline or transient error — keep outbox intact for retry
    return { syncedCount: 0, flaggedCount: 0, rejectedMessages: [], remainingCount: items.length };
  }

  if (userDeactivated) {
    writeOfflineOutbox(uid, []);
    return {
      syncedCount: 0,
      flaggedCount: 0,
      rejectedMessages: ['আপনার অ্যাকাউন্ট নিষ্ক্রিয় থাকায় অফলাইন এন্ট্রি sync করা যায়নি।'],
      remainingCount: 0,
    };
  }

  const messDeactivatedCache = new Map<string, boolean>();
  const monthClosedCache = new Map<string, boolean>();

  for (const item of items) {
    try {
      // 1. Check mess active status
      let messDeactivated = messDeactivatedCache.get(item.messId);
      if (messDeactivated === undefined) {
        const mSnap = await getDoc(doc(db, 'messes', item.messId));
        messDeactivated = !mSnap.exists() || mSnap.data()?.deactivated === true;
        messDeactivatedCache.set(item.messId, messDeactivated);
      }

      if (messDeactivated) {
        rejectedMessages.push(
          'মেসটি নিষ্ক্রিয় থাকায় অফলাইন এন্ট্রি sync করা যায়নি।'
        );
        continue;
      }

      // 2. Shopping list items are non-month-scoped
      if (item.kind === 'shopping_add') {
        await setDoc(doc(db, 'messes', item.messId, 'shoppingList', item.id), {
          text: item.text,
          quantityNote: item.quantityNote,
          done: false,
          addedBy: item.addedBy,
          addedByName: item.addedByName,
          createdAt: serverTimestamp(),
          doneBy: null,
          doneByName: null,
          doneAt: null,
        });
        syncedCount += 1;
        continue;
      }

      if (item.kind === 'shopping_toggle') {
        await updateDoc(doc(db, 'messes', item.messId, 'shoppingList', item.itemId), {
          done: item.nextDone,
          doneBy: item.nextDone ? item.actorUid : null,
          doneByName: item.nextDone ? item.actorName : null,
          doneAt: item.nextDone ? serverTimestamp() : null,
        });
        syncedCount += 1;
        continue;
      }

      if (item.kind === 'chat_send') {
        await setDoc(doc(db, 'messes', item.messId, 'chatMessages', item.id), {
          messId: item.messId,
          senderId: item.senderId,
          senderName: item.senderName.slice(0, 100),
          text: item.text.trim().slice(0, 2000),
          imageUrl: null,
          replyToId: item.replyToId || null,
          replyPreview: item.replyPreview || null,
          mentions: item.mentions.slice(0, 20),
          pinned: false,
          pinnedBy: null,
          pinnedAt: null,
          editedAt: null,
          deleted: false,
          deletedBy: null,
          deletedAt: null,
          createdAt: serverTimestamp(),
        });
        if (item.mentions.length > 0) {
          for (const recipientUid of item.mentions) {
            if (!recipientUid || recipientUid === item.senderId) continue;
            const docId = `chatm_${item.messId.slice(0, 30)}_${item.id.slice(0, 36)}_${recipientUid.slice(0, 36)}`;
            const snippet = item.text.replace(/\s+/g, ' ').trim().slice(0, 140);
            void setDoc(doc(db, 'notifications', docId), {
              userId: recipientUid,
              messId: item.messId,
              type: 'chat',
              category: 'notice',
              titleKey: 'chat_mention',
              title: 'চ্যাটে আপনাকে মেনশন করা হয়েছে',
              body: `${item.messName} · ${item.senderName}: ${snippet}`.slice(0, 380),
              link: {
                tab: 'more',
                route: `/app/chat?mess=${item.messId}&msg=${item.id}`,
                entryId: item.id,
                messId: item.messId,
              },
              read: false,
              createdAt: serverTimestamp(),
              actorId: item.senderId,
            }).catch(() => {});
          }
        }
        syncedCount += 1;
        continue;
      }

      // 3. Month-scoped items: check if target month was closed meanwhile
      const targetMonthKey = getMessMonthKey(item.date, item.monthStartDay);
      const monthCacheKey = `${item.messId}_${targetMonthKey}`;
      let isClosed = monthClosedCache.get(monthCacheKey);
      if (isClosed === undefined) {
        const monthSnap = await getDoc(
          doc(db, 'messes', item.messId, 'months', targetMonthKey)
        );
        isClosed = monthSnap.exists() && monthSnap.data()?.status === 'closed';
        monthClosedCache.set(monthCacheKey, isClosed);
      }

      if (isClosed) {
        // Conflict guard: NEVER mutate closed snapshot — flag for manager resolution + log in audit
        const { entryType, amount, summary } = summarizeOutboxItem(item);
        const flagId = item.id.slice(0, 128);
        const payloadJson = JSON.stringify(item).slice(0, 1950);

        await setDoc(doc(db, 'messes', item.messId, 'closedMonthFlags', flagId), {
          entryType,
          clientEntryId: flagId,
          targetMonthKey,
          date: item.date,
          memberId: item.memberId,
          memberName: item.memberName.slice(0, 100),
          amount,
          summary,
          payloadJson,
          flaggedLabel: CLOSED_MONTH_FLAG_LABEL,
          status: 'pending',
          resolutionReason: null,
          resolvedBy: null,
          resolvedByName: null,
          resolvedAt: null,
          createdBy: item.actorUid,
          createdAt: serverTimestamp(),
        });

        await appendAuditLog(item.messId, {
          actorUid: item.actorUid,
          actorName: item.memberName,
          actorRole: item.kind === 'bazar_create' && item.isManager ? 'manager' : 'member',
          type: entryType === 'bazar' ? 'bazar' : entryType === 'depositRequest' ? 'deposit' : 'meal',
          monthKey: targetMonthKey,
          memberId: item.memberId,
          text: `${CLOSED_MONTH_FLAG_LABEL}: ${summary}`.slice(0, 480),
        });

        flaggedCount += 1;
        continue;
      }

      // 4. Month is still open — write idempotently using client-generated ID
      if (item.kind === 'bazar_create') {
        const status: BazarStatus = item.isManager
          ? 'approved'
          : item.approvalRequired
            ? 'pending'
            : 'approved';
        await setDoc(doc(db, 'messes', item.messId, 'bazar', item.id), {
          date: item.date,
          memberId: item.isManager ? item.memberId : item.actorUid,
          amount: roundTaka(item.amount),
          items: item.items,
          source: item.source,
          note: item.note,
          receiptUrl: null,
          status,
          createdBy: item.actorUid,
          createdAt: serverTimestamp(),
          updatedBy: null,
          updatedAt: null,
          approvedBy: item.isManager ? item.actorUid : null,
          voidReason: null,
        });
        syncedCount += 1;
        continue;
      }

      if (item.kind === 'deposit_request_create') {
        await setDoc(doc(db, 'messes', item.messId, 'depositRequests', item.id), {
          memberId: item.actorUid,
          amount: roundTaka(item.amount),
          date: item.date,
          method: item.method,
          trxId: item.trxId ?? null,
          note: item.note,
          status: 'pending',
          createdBy: item.actorUid,
          createdAt: serverTimestamp(),
          decidedBy: null,
          decidedAt: null,
          depositId: null,
        });
        syncedCount += 1;
        continue;
      }

      if (item.kind === 'meal_upsert') {
        const mealDocId = `${item.date}_${item.memberId}`;
        const totalWeight = computeEntryTotalWeight({
          breakfast: item.breakfast,
          lunch: item.lunch,
          dinner: item.dinner,
          guests: item.guests,
          weightsUsed: item.mealSettings.weights,
        });
        await setDoc(doc(db, 'messes', item.messId, 'meals', mealDocId), {
          date: item.date,
          memberId: item.memberId,
          breakfast: item.breakfast,
          lunch: item.lunch,
          dinner: item.dinner,
          guests: item.guests,
          weightsUsed: item.mealSettings.weights,
          totalWeight,
          updatedBy: item.actorUid,
          updatedAt: serverTimestamp(),
        });
        syncedCount += 1;
        continue;
      }
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'permission-denied') {
        // E.g. cutoff passed while offline or mess deactivated or member removed
        rejectedMessages.push(
          item.kind === 'meal_upsert'
            ? `অফলাইনে করা মিল পরিবর্তন (${item.date}) কাট-অফ/নিয়মের কারণে গ্রহণ হয়নি।`
            : item.kind === 'chat_send'
              ? 'চ্যাট বন্ধ/সীমিত বা মেসের সদস্যপদ না থাকায় অফলাইন মেসেজ পাঠানো যায়নি।'
              : `অফলাইন এন্ট্রি (${item.kind}) অনুমতির কারণে sync হয়নি।`
        );
      } else {
        // Network/transient error — keep in outbox for next retry
        remaining.push(item);
      }
    }
  }

  writeOfflineOutbox(uid, remaining);
  return {
    syncedCount,
    flaggedCount,
    rejectedMessages,
    remainingCount: remaining.length,
  };
}

function mapClosedMonthFlag(docId: string, raw: Record<string, unknown>): ClosedMonthFlag {
  const entryType =
    raw.entryType === 'bazar' || raw.entryType === 'depositRequest' || raw.entryType === 'meal'
      ? raw.entryType
      : 'bazar';
  const status: ClosedMonthFlagStatus =
    raw.status === 'accepted_next_month' || raw.status === 'voided' ? raw.status : 'pending';
  return {
    id: docId,
    entryType,
    clientEntryId: String(raw.clientEntryId ?? docId),
    targetMonthKey: String(raw.targetMonthKey ?? ''),
    date: String(raw.date ?? ''),
    memberId: String(raw.memberId ?? ''),
    memberName: String(raw.memberName ?? ''),
    amount: typeof raw.amount === 'number' ? raw.amount : null,
    summary: String(raw.summary ?? ''),
    payloadJson: String(raw.payloadJson ?? '{}'),
    flaggedLabel: String(raw.flaggedLabel ?? CLOSED_MONTH_FLAG_LABEL),
    status,
    resolutionReason: typeof raw.resolutionReason === 'string' ? raw.resolutionReason : null,
    resolvedBy: typeof raw.resolvedBy === 'string' ? raw.resolvedBy : null,
    resolvedByName: typeof raw.resolvedByName === 'string' ? raw.resolvedByName : null,
    resolvedAt: (raw.resolvedAt as Timestamp | null | undefined) ?? null,
    createdBy: String(raw.createdBy ?? ''),
    createdAt: raw.createdAt as Timestamp | undefined,
  };
}

export function subscribeClosedMonthFlags(
  messId: string,
  onData: (flags: ClosedMonthFlag[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messes', messId, 'closedMonthFlags'),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => mapClosedMonthFlag(d.id, d.data() as Record<string, unknown>)));
    },
    (err) => {
      console.error('ClosedMonthFlags listener error:', err);
      onData([]);
    }
  );
}

export async function fetchClosedMonthFlags(messId: string): Promise<ClosedMonthFlag[]> {
  const q = query(
    collection(db, 'messes', messId, 'closedMonthFlags'),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => mapClosedMonthFlag(d.id, d.data() as Record<string, unknown>));
}

export async function resolveClosedMonthFlag(params: {
  messId: string;
  flag: ClosedMonthFlag;
  decision: 'accepted_next_month' | 'voided';
  reason: string;
  managerUid: string;
  managerName: string;
}): Promise<void> {
  const cleanReason = params.reason.trim().slice(0, 300);
  if (cleanReason.length < 3) {
    throw new Error('কমপক্ষে ৩ অক্ষরের কারণ লিখুন।');
  }

  await updateDoc(doc(db, 'messes', params.messId, 'closedMonthFlags', params.flag.id), {
    status: params.decision,
    resolutionReason: cleanReason,
    resolvedBy: params.managerUid,
    resolvedByName: params.managerName.slice(0, 100),
    resolvedAt: serverTimestamp(),
  });

  const decisionText =
    params.decision === 'accepted_next_month'
      ? `বন্ধ মাসের এন্ট্রি পরের মাসে সমন্বয় নোট হিসেবে গৃহীত (${params.flag.summary}) — কারণ: ${cleanReason}`
      : `বন্ধ মাসের এন্ট্রি বাতিল করা হয়েছে (${params.flag.summary}) — কারণ: ${cleanReason}`;

  await appendAuditLog(params.messId, {
    actorUid: params.managerUid,
    actorName: params.managerName,
    actorRole: 'manager',
    type:
      params.flag.entryType === 'bazar'
        ? 'bazar'
        : params.flag.entryType === 'depositRequest'
          ? 'deposit'
          : 'meal',
    monthKey: params.flag.targetMonthKey,
    memberId: params.flag.memberId,
    text: decisionText.slice(0, 490),
    before: params.flag.flaggedLabel,
    after: params.decision === 'accepted_next_month' ? 'পরের মাসে সমন্বয়' : 'বাতিল',
  });
}
