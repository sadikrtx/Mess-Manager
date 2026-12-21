import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  BAZAR_CONSTRAINTS,
  normalizeBazarSettings,
  roundTaka,
  sortShoppingList,
  type BazarEntry,
  type BazarSettings,
  type BazarSource,
  type BazarStatus,
  type BazarStockLink,
  type ShoppingListItem,
} from './bazarEngine';
import {
  formatQty,
  getUnitLabel,
  INVENTORY_CONSTRAINTS,
  roundQty,
  type InventoryUnit,
} from './inventoryEngine';
import { normalizeInventoryItemDoc } from './inventoryService';
import { notifyLowStockAlert } from './notificationService';
import type { MessMember } from './messService';

/**
 * Live probe confirmed Firebase Storage bucket returns HTTP 404 (not provisioned).
 * Keep receipt upload gracefully hidden so saving bazar entries is never blocked,
 * while still supporting viewing any existing `receiptUrl` in Entry Detail.
 */
export const IS_RECEIPT_STORAGE_AVAILABLE = false;

function normalizeStockLinks(raw: unknown): BazarStockLink[] {
  if (!Array.isArray(raw)) return [];
  const merged = new Map<string, BazarStockLink>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const itemId = typeof obj.itemId === 'string' ? obj.itemId.trim() : '';
    const itemName = typeof obj.itemName === 'string' ? obj.itemName.trim().slice(0, 80) : '';
    const qtyRaw = typeof obj.qty === 'number' && Number.isFinite(obj.qty) ? roundQty(obj.qty) : 0;
    const unitRaw = obj.unit;
    const unit: InventoryUnit =
      unitRaw === 'kg' ||
      unitRaw === 'liter' ||
      unitRaw === 'piece' ||
      unitRaw === 'packet' ||
      unitRaw === 'cylinder'
        ? unitRaw
        : 'kg';
    if (!itemId || !itemName || qtyRaw <= 0) continue;
    const prev = merged.get(itemId);
    if (prev) {
      prev.qty = Math.min(10_000, roundQty(prev.qty + qtyRaw));
    } else {
      merged.set(itemId, {
        itemId,
        itemName,
        qty: Math.min(10_000, qtyRaw),
        unit,
      });
    }
    if (merged.size >= 20) break;
  }
  return Array.from(merged.values());
}

export function normalizeBazarEntryDoc(
  docId: string,
  data: Record<string, unknown>
): BazarEntry {
  const rawStatus = data.status;
  const status: BazarStatus =
    rawStatus === 'pending' ||
    rawStatus === 'void' ||
    rawStatus === 'rejected' ||
    rawStatus === 'approved'
      ? rawStatus
      : 'approved';

  const source: BazarSource = data.source === 'fund' ? 'fund' : 'own';
  const amount =
    typeof data.amount === 'number' && Number.isFinite(data.amount)
      ? roundTaka(data.amount)
      : 0;
  const stockLinks = normalizeStockLinks(data.stockLinks);

  const rawReceiptUrl = typeof data.receiptUrl === 'string' ? data.receiptUrl.trim() : '';
  const validReceiptUrl =
    rawReceiptUrl.length >= 8 &&
    rawReceiptUrl.length <= 140_000 &&
    (rawReceiptUrl.startsWith('https://') || rawReceiptUrl.startsWith('data:image/'))
      ? rawReceiptUrl
      : null;

  return {
    id: docId,
    date: String(data.date ?? ''),
    memberId: String(data.memberId ?? ''),
    amount,
    items: String(data.items ?? ''),
    source,
    note: typeof data.note === 'string' && data.note.trim() ? data.note : null,
    receiptUrl: validReceiptUrl,
    status,
    createdBy: String(data.createdBy ?? ''),
    createdAt: data.createdAt as Timestamp | undefined,
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : null,
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
    approvedBy: typeof data.approvedBy === 'string' ? data.approvedBy : null,
    voidReason:
      typeof data.voidReason === 'string' && data.voidReason.trim()
        ? data.voidReason
        : null,
    stockLinks: stockLinks.length > 0 ? stockLinks : undefined,
    stockApplied: Boolean(data.stockApplied),
  };
}

function normalizeShoppingItemDoc(
  docId: string,
  data: Record<string, unknown>
): ShoppingListItem {
  const suggestedQtyRaw =
    typeof data.suggestedQty === 'number' &&
    Number.isFinite(data.suggestedQty) &&
    data.suggestedQty > 0
      ? roundQty(data.suggestedQty)
      : null;

  return {
    id: docId,
    text: String(data.text ?? ''),
    quantityNote:
      typeof data.quantityNote === 'string' && data.quantityNote.trim()
        ? data.quantityNote
        : null,
    sourceItemId:
      typeof data.sourceItemId === 'string' && data.sourceItemId.trim()
        ? data.sourceItemId.trim()
        : null,
    suggestedQty: suggestedQtyRaw,
    done: Boolean(data.done),
    addedBy: String(data.addedBy ?? ''),
    addedByName: String(data.addedByName ?? ''),
    createdAt: data.createdAt as Timestamp | undefined,
    doneBy: typeof data.doneBy === 'string' ? data.doneBy : null,
    doneByName: typeof data.doneByName === 'string' ? data.doneByName : null,
    doneAt: (data.doneAt as Timestamp | null | undefined) ?? null,
  };
}

/**
 * Fetches all bazar entries for a mess within an inclusive [startDate, endDate] range.
 * Uses a single-field range query on `date` so no custom Firestore composite index is required.
 */
export async function fetchBazarForRange(
  messId: string,
  startDate: string,
  endDate: string
): Promise<BazarEntry[]> {
  const path = `messes/${messId}/bazar`;
  try {
    const q = query(
      collection(db, 'messes', messId, 'bazar'),
      where('date', '>=', startDate),
      where('date', '<=', endDate),
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) =>
      normalizeBazarEntryDoc(d.id, d.data() as Record<string, unknown>)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createBazarEntry(params: {
  messId: string;
  actorUid: string;
  actorName?: string;
  messName?: string;
  members?: ReadonlyArray<MessMember>;
  isManager: boolean;
  approvalRequired: boolean;
  date: string;
  memberId: string;
  amount: number;
  items: string;
  source: BazarSource;
  note?: string | null;
  receiptUrl?: string | null;
  clientId?: string;
  stockLinks?: BazarStockLink[];
}): Promise<BazarEntry> {
  const ref = params.clientId
    ? doc(db, 'messes', params.messId, 'bazar', params.clientId)
    : doc(collection(db, 'messes', params.messId, 'bazar'));
  const cleanItems = params.items.trim().slice(0, BAZAR_CONSTRAINTS.ITEMS_MAX);
  const cleanNote = params.note?.trim()
    ? params.note.trim().slice(0, BAZAR_CONSTRAINTS.NOTE_MAX)
    : null;
  const rawReceipt = typeof params.receiptUrl === 'string' ? params.receiptUrl.trim() : '';
  const cleanReceiptUrl =
    rawReceipt.length >= 8 &&
    rawReceipt.length <= 140_000 &&
    (rawReceipt.startsWith('https://') || rawReceipt.startsWith('data:image/'))
      ? rawReceipt
      : null;
  const cleanAmount = roundTaka(params.amount);
  const cleanLinks = params.isManager ? normalizeStockLinks(params.stockLinks) : [];
  const cleanActorName = (params.actorName?.trim() || 'ম্যানেজার').slice(0, 100);

  const status: BazarStatus = params.isManager
    ? 'approved'
    : params.approvalRequired
      ? 'pending'
      : 'approved';
  const approvedBy = params.isManager ? params.actorUid : null;
  const shouldApplyStockNow = params.isManager && status === 'approved' && cleanLinks.length > 0;

  const basePayload: Record<string, unknown> = {
    date: params.date,
    memberId: params.isManager ? params.memberId : params.actorUid,
    amount: cleanAmount,
    items: cleanItems,
    source: params.source,
    note: cleanNote,
    receiptUrl: cleanReceiptUrl,
    status,
    createdBy: params.actorUid,
    createdAt: serverTimestamp(),
    updatedBy: null,
    updatedAt: null,
    approvedBy,
    voidReason: null,
  };

  if (cleanLinks.length > 0) {
    basePayload.stockLinks = cleanLinks;
    basePayload.stockApplied = shouldApplyStockNow;
  }

  try {
    if (shouldApplyStockNow) {
      await runTransaction(db, async (tx) => {
        const existingBazarSnap = await tx.get(ref);
        if (existingBazarSnap.exists()) {
          // Idempotent guard on clientId retry
          return;
        }

        const itemSnaps = await Promise.all(
          cleanLinks.map((link) =>
            tx.get(doc(db, 'messes', params.messId, 'inventory', link.itemId))
          )
        );

        tx.set(ref, basePayload);

        for (let i = 0; i < cleanLinks.length; i += 1) {
          const link = cleanLinks[i];
          const snap = itemSnaps[i];
          if (!snap.exists()) continue;
          const existingItem = normalizeInventoryItemDoc(
            snap.id,
            params.messId,
            snap.data() as Record<string, unknown>
          );
          const prevQty = roundQty(existingItem.quantity);
          const nextQty = Math.min(INVENTORY_CONSTRAINTS.QTY_MAX, roundQty(prevQty + link.qty));
          const delta = roundQty(nextQty - prevQty);
          const nextLowAlertSent = nextQty > existingItem.threshold ? false : existingItem.lowAlertSent;

          tx.update(snap.ref, {
            quantity: nextQty,
            lowAlertSent: nextLowAlertSent,
            updatedBy: params.actorUid,
            updatedByName: cleanActorName,
            updatedAt: serverTimestamp(),
          });

          const logRef = doc(
            db,
            'messes',
            params.messId,
            'inventory',
            link.itemId,
            'logs',
            `bzadd_${ref.id}_${link.itemId}`
          );
          tx.set(logRef, {
            messId: params.messId,
            itemId: link.itemId,
            itemName: existingItem.name,
            direction: 'in',
            delta,
            previousQty: prevQty,
            nextQty,
            unit: existingItem.unit,
            reason: 'বাজার থেকে যোগ',
            bazarEntryId: ref.id,
            actorUid: params.actorUid,
            actorName: cleanActorName,
            createdAt: serverTimestamp(),
          });
        }
      });
    } else {
      await setDoc(ref, basePayload);
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${params.messId}/bazar/${ref.id}`
    );
  }

  return {
    id: ref.id,
    date: String(basePayload.date),
    memberId: String(basePayload.memberId),
    amount: cleanAmount,
    items: cleanItems,
    source: params.source,
    note: cleanNote,
    receiptUrl: cleanReceiptUrl,
    status,
    createdBy: params.actorUid,
    createdAt: Timestamp.now(),
    updatedBy: null,
    updatedAt: null,
    approvedBy,
    voidReason: null,
    stockLinks: cleanLinks.length > 0 ? cleanLinks : undefined,
    stockApplied: shouldApplyStockNow,
  };
}

export async function updateBazarEntry(params: {
  messId: string;
  entryId: string;
  actorUid: string;
  actorName?: string;
  messName?: string;
  members?: ReadonlyArray<MessMember>;
  isManager: boolean;
  date: string;
  memberId: string;
  amount: number;
  items: string;
  source: BazarSource;
  note?: string | null;
  receiptUrl?: string | null;
  stockLinks?: BazarStockLink[];
}): Promise<void> {
  const cleanItems = params.items.trim().slice(0, BAZAR_CONSTRAINTS.ITEMS_MAX);
  const cleanNote = params.note?.trim()
    ? params.note.trim().slice(0, BAZAR_CONSTRAINTS.NOTE_MAX)
    : null;
  const hasReceiptUpdate = params.receiptUrl !== undefined;
  const rawReceipt = typeof params.receiptUrl === 'string' ? params.receiptUrl.trim() : '';
  const cleanReceiptUrl =
    rawReceipt.length >= 8 &&
    rawReceipt.length <= 140_000 &&
    (rawReceipt.startsWith('https://') || rawReceipt.startsWith('data:image/'))
      ? rawReceipt
      : null;
  const cleanAmount = roundTaka(params.amount);
  const cleanActorName = (params.actorName?.trim() || 'ম্যানেজার').slice(0, 100);
  const path = `messes/${params.messId}/bazar/${params.entryId}`;
  const bazarRef = doc(db, 'messes', params.messId, 'bazar', params.entryId);

  if (!params.isManager) {
    const updates: Record<string, unknown> = {
      date: params.date,
      amount: cleanAmount,
      items: cleanItems,
      source: params.source,
      note: cleanNote,
      updatedBy: params.actorUid,
      updatedAt: serverTimestamp(),
    };
    if (hasReceiptUpdate) {
      updates.receiptUrl = cleanReceiptUrl;
    }
    try {
      await updateDoc(bazarRef, updates);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
    return;
  }

  const nextLinks = normalizeStockLinks(params.stockLinks);
  const lowAlertsToSend: Array<{ itemId: string; itemName: string; qtyText: string }> = [];

  try {
    await runTransaction(db, async (tx) => {
      const bazarSnap = await tx.get(bazarRef);
      if (!bazarSnap.exists()) {
        throw new Error('বাজার এন্ট্রিটি পাওয়া যায়নি।');
      }
      const existing = normalizeBazarEntryDoc(
        bazarSnap.id,
        bazarSnap.data() as Record<string, unknown>
      );

      const oldAppliedLinks = existing.stockApplied ? (existing.stockLinks ?? []) : [];
      const isApproved = existing.status === 'approved';

      const oldQtyMap = new Map<string, number>();
      for (const link of oldAppliedLinks) {
        oldQtyMap.set(link.itemId, roundQty((oldQtyMap.get(link.itemId) ?? 0) + link.qty));
      }

      const newQtyMap = new Map<string, number>();
      if (isApproved) {
        for (const link of nextLinks) {
          newQtyMap.set(link.itemId, roundQty((newQtyMap.get(link.itemId) ?? 0) + link.qty));
        }
      }

      const allItemIds = Array.from(new Set([...oldQtyMap.keys(), ...newQtyMap.keys()]));
      const itemSnaps = await Promise.all(
        allItemIds.map((itemId) => tx.get(doc(db, 'messes', params.messId, 'inventory', itemId)))
      );

      const logTs = Date.now();
      for (let i = 0; i < allItemIds.length; i += 1) {
        const itemId = allItemIds[i];
        const snap = itemSnaps[i];
        const netDelta = roundQty((newQtyMap.get(itemId) ?? 0) - (oldQtyMap.get(itemId) ?? 0));
        if (netDelta === 0 || !snap.exists()) continue;

        const existingItem = normalizeInventoryItemDoc(
          snap.id,
          params.messId,
          snap.data() as Record<string, unknown>
        );
        const prevQty = roundQty(existingItem.quantity);
        const nextQty = roundQty(prevQty + netDelta);

        if (nextQty < 0) {
          throw new Error(
            `${existingItem.name} এর মজুদ ০-এর নিচে নামানো যাবে না (আগে ব্যবহার হয়েছে)।`
          );
        }

        const clampedNext = Math.min(INVENTORY_CONSTRAINTS.QTY_MAX, nextQty);
        const crossedLow =
          prevQty > existingItem.threshold &&
          clampedNext <= existingItem.threshold &&
          !existingItem.lowAlertSent;
        const nextLowAlertSent =
          clampedNext > existingItem.threshold
            ? false
            : existingItem.lowAlertSent || crossedLow;

        if (crossedLow) {
          lowAlertsToSend.push({
            itemId,
            itemName: existingItem.name,
            qtyText: `${formatQty(clampedNext)} ${getUnitLabel(existingItem.unit, 'bn')}`,
          });
        }

        tx.update(snap.ref, {
          quantity: clampedNext,
          lowAlertSent: nextLowAlertSent,
          updatedBy: params.actorUid,
          updatedByName: cleanActorName,
          updatedAt: serverTimestamp(),
        });

        const logRef = doc(
          db,
          'messes',
          params.messId,
          'inventory',
          itemId,
          'logs',
          `bzedit_${params.entryId}_${itemId}_${logTs}`
        );
        tx.set(logRef, {
          messId: params.messId,
          itemId,
          itemName: existingItem.name,
          direction: netDelta > 0 ? 'in' : 'out',
          delta: Math.abs(netDelta),
          previousQty: prevQty,
          nextQty: clampedNext,
          unit: existingItem.unit,
          reason: 'বাজার এন্ট্রি সংশোধন',
          bazarEntryId: params.entryId,
          actorUid: params.actorUid,
          actorName: cleanActorName,
          createdAt: serverTimestamp(),
        });
      }

      const updates: Record<string, unknown> = {
        date: params.date,
        memberId: params.memberId,
        amount: cleanAmount,
        items: cleanItems,
        source: params.source,
        note: cleanNote,
        stockLinks: nextLinks.length > 0 ? nextLinks : null,
        stockApplied: isApproved && nextLinks.length > 0,
        updatedBy: params.actorUid,
        updatedAt: serverTimestamp(),
      };
      if (hasReceiptUpdate) {
        updates.receiptUrl = cleanReceiptUrl;
      }
      tx.update(bazarRef, updates);
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('০-এর নিচে') || error.message.includes('পাওয়া যায়নি'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  if (lowAlertsToSend.length > 0 && params.members && params.members.length > 0) {
    for (const alert of lowAlertsToSend) {
      void notifyLowStockAlert({
        messId: params.messId,
        messName: params.messName ?? '',
        itemId: alert.itemId,
        itemName: alert.itemName,
        quantityText: alert.qtyText,
        actorUid: params.actorUid,
        members: params.members,
      });
    }
  }
}

export async function approveBazarEntry(params: {
  messId: string;
  entryId: string;
  managerUid: string;
  actorName?: string;
}): Promise<void> {
  const path = `messes/${params.messId}/bazar/${params.entryId}`;
  const bazarRef = doc(db, 'messes', params.messId, 'bazar', params.entryId);
  const cleanActorName = (params.actorName?.trim() || 'ম্যানেজার').slice(0, 100);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(bazarRef);
      if (!snap.exists()) return;
      const existing = normalizeBazarEntryDoc(
        snap.id,
        snap.data() as Record<string, unknown>
      );
      if (existing.status === 'approved') return;

      const links = existing.stockLinks ?? [];
      const shouldApply = links.length > 0 && existing.stockApplied !== true;
      const itemSnaps = shouldApply
        ? await Promise.all(
            links.map((l) => tx.get(doc(db, 'messes', params.messId, 'inventory', l.itemId)))
          )
        : [];

      if (shouldApply) {
        for (let i = 0; i < links.length; i += 1) {
          const link = links[i];
          const itemSnap = itemSnaps[i];
          if (!itemSnap?.exists()) continue;
          const existingItem = normalizeInventoryItemDoc(
            itemSnap.id,
            params.messId,
            itemSnap.data() as Record<string, unknown>
          );
          const prevQty = roundQty(existingItem.quantity);
          const nextQty = Math.min(INVENTORY_CONSTRAINTS.QTY_MAX, roundQty(prevQty + link.qty));
          const nextLowAlertSent =
            nextQty > existingItem.threshold ? false : existingItem.lowAlertSent;

          tx.update(itemSnap.ref, {
            quantity: nextQty,
            lowAlertSent: nextLowAlertSent,
            updatedBy: params.managerUid,
            updatedByName: cleanActorName,
            updatedAt: serverTimestamp(),
          });

          const logRef = doc(
            db,
            'messes',
            params.messId,
            'inventory',
            link.itemId,
            'logs',
            `bzapp_${params.entryId}_${link.itemId}`
          );
          tx.set(logRef, {
            messId: params.messId,
            itemId: link.itemId,
            itemName: existingItem.name,
            direction: 'in',
            delta: roundQty(nextQty - prevQty),
            previousQty: prevQty,
            nextQty,
            unit: existingItem.unit,
            reason: 'বাজার অনুমোদন — মজুদে যোগ',
            bazarEntryId: params.entryId,
            actorUid: params.managerUid,
            actorName: cleanActorName,
            createdAt: serverTimestamp(),
          });
        }
      }

      tx.update(bazarRef, {
        status: 'approved',
        approvedBy: params.managerUid,
        stockApplied: links.length > 0 ? true : Boolean(existing.stockApplied),
        updatedBy: params.managerUid,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

async function cancelBazarWithStockReversal(params: {
  messId: string;
  entryId: string;
  managerUid: string;
  actorName?: string;
  messName?: string;
  members?: ReadonlyArray<MessMember>;
  reason?: string;
  targetStatus: 'rejected' | 'void';
}): Promise<void> {
  const cleanReason = params.reason?.trim()
    ? params.reason.trim().slice(0, BAZAR_CONSTRAINTS.VOID_REASON_MAX)
    : null;
  const cleanActorName = (params.actorName?.trim() || 'ম্যানেজার').slice(0, 100);
  const path = `messes/${params.messId}/bazar/${params.entryId}`;
  const bazarRef = doc(db, 'messes', params.messId, 'bazar', params.entryId);
  const lowAlertsToSend: Array<{ itemId: string; itemName: string; qtyText: string }> = [];

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(bazarRef);
      if (!snap.exists()) return;
      const existing = normalizeBazarEntryDoc(
        snap.id,
        snap.data() as Record<string, unknown>
      );

      // Idempotent guard: already voided or rejected
      if (existing.status === 'void' || existing.status === 'rejected') {
        return;
      }

      const links = existing.stockLinks ?? [];
      const shouldReverse = existing.stockApplied === true && links.length > 0;
      const itemSnaps = shouldReverse
        ? await Promise.all(
            links.map((l) => tx.get(doc(db, 'messes', params.messId, 'inventory', l.itemId)))
          )
        : [];

      if (shouldReverse) {
        for (let i = 0; i < links.length; i += 1) {
          const link = links[i];
          const itemSnap = itemSnaps[i];
          if (!itemSnap?.exists()) continue;
          const existingItem = normalizeInventoryItemDoc(
            itemSnap.id,
            params.messId,
            itemSnap.data() as Record<string, unknown>
          );
          const prevQty = roundQty(existingItem.quantity);
          const nextQty = Math.max(0, roundQty(prevQty - link.qty));
          const delta = roundQty(prevQty - nextQty);
          const crossedLow =
            prevQty > existingItem.threshold &&
            nextQty <= existingItem.threshold &&
            !existingItem.lowAlertSent;
          const nextLowAlertSent =
            nextQty > existingItem.threshold
              ? false
              : existingItem.lowAlertSent || crossedLow;

          if (crossedLow) {
            lowAlertsToSend.push({
              itemId: link.itemId,
              itemName: existingItem.name,
              qtyText: `${formatQty(nextQty)} ${getUnitLabel(existingItem.unit, 'bn')}`,
            });
          }

          tx.update(itemSnap.ref, {
            quantity: nextQty,
            lowAlertSent: nextLowAlertSent,
            updatedBy: params.managerUid,
            updatedByName: cleanActorName,
            updatedAt: serverTimestamp(),
          });

          const logRef = doc(
            db,
            'messes',
            params.messId,
            'inventory',
            link.itemId,
            'logs',
            `bzvoid_${params.entryId}_${link.itemId}`
          );
          tx.set(logRef, {
            messId: params.messId,
            itemId: link.itemId,
            itemName: existingItem.name,
            direction: 'out',
            delta,
            previousQty: prevQty,
            nextQty,
            unit: existingItem.unit,
            reason:
              params.targetStatus === 'rejected'
                ? 'বাজার প্রত্যাখ্যাত — মজুদ ফেরত'
                : 'বাজার বাতিল — মজুদ ফেরত',
            bazarEntryId: params.entryId,
            actorUid: params.managerUid,
            actorName: cleanActorName,
            createdAt: serverTimestamp(),
          });
        }
      }

      tx.update(bazarRef, {
        status: params.targetStatus,
        voidReason: cleanReason,
        stockApplied: false,
        updatedBy: params.managerUid,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error ?? '');
    const isPermOrSchema = /permission[-_ ]denied|Missing or insufficient permissions|not[-_ ]found/i.test(
      errMsg
    );
    if (isPermOrSchema) {
      try {
        await updateDoc(bazarRef, {
          status: params.targetStatus,
          voidReason: cleanReason,
          stockApplied: false,
          updatedBy: params.managerUid,
          updatedAt: serverTimestamp(),
        });
      } catch (fallbackErr) {
        handleFirestoreError(fallbackErr, OperationType.UPDATE, path);
      }
    } else {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  if (lowAlertsToSend.length > 0 && params.members && params.members.length > 0) {
    for (const alert of lowAlertsToSend) {
      void notifyLowStockAlert({
        messId: params.messId,
        messName: params.messName ?? '',
        itemId: alert.itemId,
        itemName: alert.itemName,
        quantityText: alert.qtyText,
        actorUid: params.managerUid,
        members: params.members,
      });
    }
  }
}

export async function rejectBazarEntry(params: {
  messId: string;
  entryId: string;
  managerUid: string;
  actorName?: string;
  messName?: string;
  members?: ReadonlyArray<MessMember>;
  reason?: string;
}): Promise<void> {
  await cancelBazarWithStockReversal({
    ...params,
    targetStatus: 'rejected',
  });
}

export async function voidBazarEntry(params: {
  messId: string;
  entryId: string;
  managerUid: string;
  actorName?: string;
  messName?: string;
  members?: ReadonlyArray<MessMember>;
  reason?: string;
}): Promise<void> {
  await cancelBazarWithStockReversal({
    ...params,
    targetStatus: 'void',
  });
}

export async function updateMessBazarSettings(
  messId: string,
  settings: BazarSettings
): Promise<BazarSettings> {
  const clean = normalizeBazarSettings(settings);
  const path = `messes/${messId}`;
  try {
    await updateDoc(doc(db, 'messes', messId), {
      bazarSettings: clean,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return clean;
}

/* ============================================================================
 * Shopping List (Non-Financial Shared Checklist)
 * ========================================================================== */

export function subscribeShoppingList(
  messId: string,
  onData: (items: ShoppingListItem[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'messes', messId, 'shoppingList'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) =>
        normalizeShoppingItemDoc(d.id, d.data() as Record<string, unknown>)
      );
      onData(sortShoppingList(items));
    },
    (err) => {
      if (onError) onError(err);
      else console.error('Shopping list subscription failed:', err);
    }
  );
}

export async function fetchShoppingList(messId: string): Promise<ShoppingListItem[]> {
  const path = `messes/${messId}/shoppingList`;
  try {
    const snap = await getDocs(
      query(collection(db, 'messes', messId, 'shoppingList'), limit(200))
    );
    const items = snap.docs.map((d) =>
      normalizeShoppingItemDoc(d.id, d.data() as Record<string, unknown>)
    );
    return sortShoppingList(items);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addShoppingItem(params: {
  messId: string;
  uid: string;
  userName: string;
  text: string;
  quantityNote?: string;
  sourceItemId?: string | null;
  suggestedQty?: number | null;
  clientId?: string;
}): Promise<ShoppingListItem> {
  const ref = params.clientId
    ? doc(db, 'messes', params.messId, 'shoppingList', params.clientId)
    : doc(collection(db, 'messes', params.messId, 'shoppingList'));
  const cleanText = params.text.trim().slice(0, BAZAR_CONSTRAINTS.SHOPPING_TEXT_MAX);
  const cleanQty = params.quantityNote?.trim()
    ? params.quantityNote.trim().slice(0, BAZAR_CONSTRAINTS.SHOPPING_QTY_MAX)
    : null;
  const cleanName = (params.userName.trim() || 'সদস্য').slice(0, 100);
  const cleanSourceId = params.sourceItemId?.trim() ? params.sourceItemId.trim() : null;
  const cleanSuggestedQty =
    params.suggestedQty != null &&
    Number.isFinite(params.suggestedQty) &&
    params.suggestedQty > 0
      ? Math.min(10_000, roundQty(params.suggestedQty))
      : null;

  const payload = {
    text: cleanText,
    quantityNote: cleanQty,
    sourceItemId: cleanSourceId,
    suggestedQty: cleanSuggestedQty,
    done: false,
    addedBy: params.uid,
    addedByName: cleanName,
    createdAt: serverTimestamp(),
    doneBy: null,
    doneByName: null,
    doneAt: null,
  };

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${params.messId}/shoppingList/${ref.id}`
    );
  }

  return {
    id: ref.id,
    text: cleanText,
    quantityNote: cleanQty,
    sourceItemId: cleanSourceId,
    suggestedQty: cleanSuggestedQty,
    done: false,
    addedBy: params.uid,
    addedByName: cleanName,
    createdAt: Timestamp.now(),
    doneBy: null,
    doneByName: null,
    doneAt: null,
  };
}

export async function toggleShoppingItem(params: {
  messId: string;
  itemId: string;
  done: boolean;
  uid: string;
  userName: string;
}): Promise<void> {
  const path = `messes/${params.messId}/shoppingList/${params.itemId}`;
  const cleanName = (params.userName.trim() || 'সদস্য').slice(0, 100);
  try {
    await updateDoc(
      doc(db, 'messes', params.messId, 'shoppingList', params.itemId),
      params.done
        ? {
            done: true,
            doneBy: params.uid,
            doneByName: cleanName,
            doneAt: serverTimestamp(),
          }
        : {
            done: false,
            doneBy: null,
            doneByName: null,
            doneAt: null,
          }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteShoppingItem(
  messId: string,
  itemId: string
): Promise<void> {
  const path = `messes/${messId}/shoppingList/${itemId}`;
  try {
    await deleteDoc(doc(db, 'messes', messId, 'shoppingList', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearCompletedShoppingItems(
  messId: string,
  doneItemIds: string[]
): Promise<void> {
  if (doneItemIds.length === 0) return;
  const path = `messes/${messId}/shoppingList`;
  try {
    const chunkSize = 400;
    for (let i = 0; i < doneItemIds.length; i += chunkSize) {
      const chunk = doneItemIds.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, 'messes', messId, 'shoppingList', id));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function completeShoppingToBazar(params: {
  messId: string;
  actorUid: string;
  actorName: string;
  messName: string;
  members: ReadonlyArray<MessMember>;
  isManager: boolean;
  approvalRequired: boolean;
  date: string;
  memberId: string;
  amount: number;
  itemsSummary: string;
  source: BazarSource;
  note?: string | null;
  stockLinks?: BazarStockLink[];
  clearShoppingItems: ReadonlyArray<ShoppingListItem>;
  clearDone: boolean;
}): Promise<BazarEntry> {
  const entry = await createBazarEntry({
    messId: params.messId,
    actorUid: params.actorUid,
    actorName: params.actorName,
    messName: params.messName,
    members: params.members,
    isManager: params.isManager,
    approvalRequired: params.approvalRequired,
    date: params.date,
    memberId: params.memberId,
    amount: params.amount,
    items: params.itemsSummary,
    source: params.source,
    note: params.note,
    stockLinks: params.stockLinks,
  });

  if (params.clearDone && params.clearShoppingItems.length > 0) {
    const deletableIds = params.clearShoppingItems
      .filter((item) => params.isManager || item.addedBy === params.actorUid)
      .map((item) => item.id);
    if (deletableIds.length > 0) {
      try {
        await clearCompletedShoppingItems(params.messId, deletableIds);
      } catch (err) {
        // Entry already saved safely; ignore partial cleanup failure
        console.warn('Shopping item cleanup partial failure:', err);
      }
    }
  }

  return entry;
}

