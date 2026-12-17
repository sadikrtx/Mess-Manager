import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { appendAuditLog } from './auditService';
import { notifyLowStockAlert } from './notificationService';
import type { MessMember } from './messService';
import {
  formatQty,
  getUnitLabel,
  INVENTORY_CONSTRAINTS,
  roundQty,
  type InventoryCategory,
  type InventoryItem,
  type InventoryLog,
  type InventoryUnit,
} from './inventoryEngine';

function normalizeCategory(raw: unknown): InventoryCategory {
  if (
    raw === 'rice_dal' ||
    raw === 'oil_spice' ||
    raw === 'eggs_fresh' ||
    raw === 'gas_fuel' ||
    raw === 'other'
  ) {
    return raw;
  }
  return 'other';
}

function normalizeUnit(raw: unknown): InventoryUnit {
  if (
    raw === 'kg' ||
    raw === 'liter' ||
    raw === 'piece' ||
    raw === 'packet' ||
    raw === 'cylinder'
  ) {
    return raw;
  }
  return 'kg';
}

export function normalizeInventoryItemDoc(
  docId: string,
  messId: string,
  data: Record<string, unknown>
): InventoryItem {
  const qtyRaw = typeof data.quantity === 'number' && Number.isFinite(data.quantity) ? data.quantity : 0;
  const thRaw = typeof data.threshold === 'number' && Number.isFinite(data.threshold) ? data.threshold : 0;
  const priceRaw =
    typeof data.approxUnitPrice === 'number' &&
    Number.isFinite(data.approxUnitPrice) &&
    data.approxUnitPrice > 0
      ? Math.round(data.approxUnitPrice * 100) / 100
      : null;

  return {
    id: docId,
    messId: typeof data.messId === 'string' && data.messId ? data.messId : messId,
    name: String(data.name ?? '').trim(),
    category: normalizeCategory(data.category),
    unit: normalizeUnit(data.unit),
    quantity: Math.max(0, roundQty(qtyRaw)),
    threshold: Math.max(0, roundQty(thRaw)),
    approxUnitPrice: priceRaw,
    lowAlertSent: Boolean(data.lowAlertSent),
    createdBy: String(data.createdBy ?? ''),
    createdAt: (data.createdAt as Timestamp | null | undefined) ?? null,
    updatedBy: String(data.updatedBy ?? ''),
    updatedByName: String(data.updatedByName ?? 'সদস্য'),
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
  };
}

export function normalizeInventoryLogDoc(
  docId: string,
  messId: string,
  itemId: string,
  data: Record<string, unknown>
): InventoryLog {
  const delta = typeof data.delta === 'number' && Number.isFinite(data.delta) ? Math.max(0, roundQty(data.delta)) : 0;
  const previousQty =
    typeof data.previousQty === 'number' && Number.isFinite(data.previousQty)
      ? Math.max(0, roundQty(data.previousQty))
      : 0;
  const nextQty =
    typeof data.nextQty === 'number' && Number.isFinite(data.nextQty)
      ? Math.max(0, roundQty(data.nextQty))
      : 0;

  return {
    id: docId,
    messId: typeof data.messId === 'string' && data.messId ? data.messId : messId,
    itemId: typeof data.itemId === 'string' && data.itemId ? data.itemId : itemId,
    itemName: String(data.itemName ?? ''),
    direction: data.direction === 'out' ? 'out' : 'in',
    delta,
    previousQty,
    nextQty,
    unit: normalizeUnit(data.unit),
    reason: typeof data.reason === 'string' && data.reason.trim() ? data.reason.trim() : null,
    bazarEntryId:
      typeof data.bazarEntryId === 'string' && data.bazarEntryId.trim()
        ? data.bazarEntryId.trim()
        : null,
    actorUid: String(data.actorUid ?? ''),
    actorName: String(data.actorName ?? 'সদস্য'),
    createdAt: (data.createdAt as Timestamp | null | undefined) ?? null,
  };
}

export function subscribeInventoryItems(
  messId: string,
  onData: (items: InventoryItem[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'messes', messId, 'inventory'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => normalizeInventoryItemDoc(d.id, messId, d.data() as Record<string, unknown>))
        .sort((a, b) => a.name.localeCompare(b.name));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
      else console.error('Inventory subscription failed:', err);
    }
  );
}

export function subscribeInventoryLogs(
  messId: string,
  itemId: string,
  onData: (logs: InventoryLog[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messes', messId, 'inventory', itemId, 'logs'),
    orderBy('createdAt', 'desc'),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        normalizeInventoryLogDoc(d.id, messId, itemId, d.data() as Record<string, unknown>)
      );
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
      else console.error('Inventory logs subscription failed:', err);
    }
  );
}

export async function addInventoryItem(params: {
  messId: string;
  actorUid: string;
  actorName: string;
  isManager: boolean;
  name: string;
  category: InventoryCategory;
  unit: InventoryUnit;
  openingQty: number;
  threshold: number;
  approxUnitPrice?: number | null;
}): Promise<InventoryItem> {
  const cleanName = params.name.trim().slice(0, INVENTORY_CONSTRAINTS.NAME_MAX);
  const cleanActorName = (params.actorName.trim() || 'ম্যানেজার').slice(0, 100);
  const cleanQty = Math.min(
    INVENTORY_CONSTRAINTS.QTY_MAX,
    Math.max(0, roundQty(params.openingQty))
  );
  const cleanThreshold = Math.min(
    INVENTORY_CONSTRAINTS.THRESHOLD_MAX,
    Math.max(0, roundQty(params.threshold))
  );
  const cleanPrice =
    params.approxUnitPrice != null &&
    Number.isFinite(params.approxUnitPrice) &&
    params.approxUnitPrice > 0
      ? Math.min(
          INVENTORY_CONSTRAINTS.UNIT_PRICE_MAX,
          Math.round(params.approxUnitPrice * 100) / 100
        )
      : null;

  const itemRef = doc(collection(db, 'messes', params.messId, 'inventory'));
  const logRef = doc(
    db,
    'messes',
    params.messId,
    'inventory',
    itemRef.id,
    'logs',
    `open_${itemRef.id}`
  );
  const lowAlertSent = cleanQty <= cleanThreshold;

  const batch = writeBatch(db);
  batch.set(itemRef, {
    messId: params.messId,
    name: cleanName,
    category: params.category,
    unit: params.unit,
    quantity: cleanQty,
    threshold: cleanThreshold,
    approxUnitPrice: cleanPrice,
    lowAlertSent,
    createdBy: params.actorUid,
    createdAt: serverTimestamp(),
    updatedBy: params.actorUid,
    updatedByName: cleanActorName,
    updatedAt: serverTimestamp(),
  });
  batch.set(logRef, {
    messId: params.messId,
    itemId: itemRef.id,
    itemName: cleanName,
    direction: 'in',
    delta: cleanQty,
    previousQty: 0,
    nextQty: cleanQty,
    unit: params.unit,
    reason: 'প্রাথমিক মজুদ',
    bazarEntryId: null,
    actorUid: params.actorUid,
    actorName: cleanActorName,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${params.messId}/inventory/${itemRef.id}`
    );
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: cleanActorName,
    actorRole: params.isManager ? 'manager' : 'member',
    type: 'inventory',
    text: `নতুন মজুদ যোগ: ${cleanName} (${formatQty(cleanQty)} ${getUnitLabel(params.unit, 'bn')})`,
    after: `${formatQty(cleanQty)} ${getUnitLabel(params.unit, 'bn')}`,
  });

  return {
    id: itemRef.id,
    messId: params.messId,
    name: cleanName,
    category: params.category,
    unit: params.unit,
    quantity: cleanQty,
    threshold: cleanThreshold,
    approxUnitPrice: cleanPrice,
    lowAlertSent,
    createdBy: params.actorUid,
    createdAt: Timestamp.now(),
    updatedBy: params.actorUid,
    updatedByName: cleanActorName,
    updatedAt: Timestamp.now(),
  };
}

export async function updateInventoryItemMeta(params: {
  messId: string;
  itemId: string;
  actorUid: string;
  actorName: string;
  isManager: boolean;
  name: string;
  category: InventoryCategory;
  unit: InventoryUnit;
  threshold: number;
  approxUnitPrice?: number | null;
}): Promise<void> {
  const cleanName = params.name.trim().slice(0, INVENTORY_CONSTRAINTS.NAME_MAX);
  const cleanActorName = (params.actorName.trim() || 'ম্যানেজার').slice(0, 100);
  const cleanThreshold = Math.min(
    INVENTORY_CONSTRAINTS.THRESHOLD_MAX,
    Math.max(0, roundQty(params.threshold))
  );
  const cleanPrice =
    params.approxUnitPrice != null &&
    Number.isFinite(params.approxUnitPrice) &&
    params.approxUnitPrice > 0
      ? Math.min(
          INVENTORY_CONSTRAINTS.UNIT_PRICE_MAX,
          Math.round(params.approxUnitPrice * 100) / 100
        )
      : null;

  const itemRef = doc(db, 'messes', params.messId, 'inventory', params.itemId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(itemRef);
      if (!snap.exists()) {
        throw new Error('আইটেমটি পাওয়া যায়নি।');
      }
      const existing = normalizeInventoryItemDoc(
        snap.id,
        params.messId,
        snap.data() as Record<string, unknown>
      );
      const lowAlertSent =
        existing.quantity > cleanThreshold ? false : existing.lowAlertSent;

      tx.update(itemRef, {
        name: cleanName,
        category: params.category,
        unit: params.unit,
        threshold: cleanThreshold,
        approxUnitPrice: cleanPrice,
        lowAlertSent,
        updatedBy: params.actorUid,
        updatedByName: cleanActorName,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('পাওয়া যায়নি')) {
      throw error;
    }
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/inventory/${params.itemId}`
    );
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: cleanActorName,
    actorRole: params.isManager ? 'manager' : 'member',
    type: 'inventory',
    text: `মজুদ তথ্য আপডেট: ${cleanName}`,
  });
}

export async function adjustInventoryQuantity(params: {
  messId: string;
  messName: string;
  itemId: string;
  direction: 'in' | 'out';
  amount: number;
  reason?: string | null;
  actorUid: string;
  actorName: string;
  isManager: boolean;
  members: ReadonlyArray<MessMember>;
}): Promise<{ nextQty: number; crossedLow: boolean }> {
  const cleanDelta = roundQty(params.amount);
  if (!Number.isFinite(cleanDelta) || cleanDelta <= 0) {
    throw new Error('পরিমাণ ০-এর বেশি হতে হবে।');
  }
  if (cleanDelta > INVENTORY_CONSTRAINTS.QTY_MAX) {
    throw new Error('পরিমাণ খুব বেশি।');
  }

  const cleanActorName = (params.actorName.trim() || 'ম্যানেজার').slice(0, 100);
  const cleanReason = params.reason?.trim()
    ? params.reason.trim().slice(0, INVENTORY_CONSTRAINTS.REASON_MAX)
    : params.direction === 'in'
      ? 'মজুদে যোগ'
      : 'রান্নায় ব্যবহার';

  const itemRef = doc(db, 'messes', params.messId, 'inventory', params.itemId);
  const logRef = doc(collection(db, 'messes', params.messId, 'inventory', params.itemId, 'logs'));

  let resultItemName = '';
  let resultUnit: InventoryUnit = 'kg';
  let resultPrevQty = 0;
  let resultNextQty = 0;
  let crossedLow = false;

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(itemRef);
      if (!snap.exists()) {
        throw new Error('আইটেমটি পাওয়া যায়নি।');
      }
      const existing = normalizeInventoryItemDoc(
        snap.id,
        params.messId,
        snap.data() as Record<string, unknown>
      );
      const prevQty = roundQty(existing.quantity);
      const nextQty =
        params.direction === 'in'
          ? roundQty(prevQty + cleanDelta)
          : roundQty(prevQty - cleanDelta);

      if (nextQty < 0) {
        throw new Error('মজুদের পরিমাণ ০-এর কম হতে পারবে না।');
      }
      if (nextQty > INVENTORY_CONSTRAINTS.QTY_MAX) {
        throw new Error('মজুদের পরিমাণ খুব বেশি।');
      }

      const crossed =
        prevQty > existing.threshold &&
        nextQty <= existing.threshold &&
        !existing.lowAlertSent;
      const nextLowAlertSent =
        nextQty > existing.threshold ? false : existing.lowAlertSent || crossed;

      tx.update(itemRef, {
        quantity: nextQty,
        lowAlertSent: nextLowAlertSent,
        updatedBy: params.actorUid,
        updatedByName: cleanActorName,
        updatedAt: serverTimestamp(),
      });

      tx.set(logRef, {
        messId: params.messId,
        itemId: params.itemId,
        itemName: existing.name,
        direction: params.direction,
        delta: cleanDelta,
        previousQty: prevQty,
        nextQty,
        unit: existing.unit,
        reason: cleanReason,
        bazarEntryId: null,
        actorUid: params.actorUid,
        actorName: cleanActorName,
        createdAt: serverTimestamp(),
      });

      resultItemName = existing.name;
      resultUnit = existing.unit;
      resultPrevQty = prevQty;
      resultNextQty = nextQty;
      crossedLow = crossed;
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('০-এর কম') ||
        error.message.includes('খুব বেশি') ||
        error.message.includes('পাওয়া যায়নি'))
    ) {
      throw error;
    }
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `messes/${params.messId}/inventory/${params.itemId}`
    );
  }

  const unitBn = getUnitLabel(resultUnit, 'bn');
  if (crossedLow && params.members.length > 0) {
    void notifyLowStockAlert({
      messId: params.messId,
      messName: params.messName,
      itemId: params.itemId,
      itemName: resultItemName,
      quantityText: `${formatQty(resultNextQty)} ${unitBn}`,
      actorUid: params.actorUid,
      members: params.members,
    });
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: cleanActorName,
    actorRole: params.isManager ? 'manager' : 'member',
    type: 'inventory',
    text:
      params.direction === 'in'
        ? `মজুদ বেড়েছে: ${resultItemName} +${formatQty(cleanDelta)} ${unitBn}`
        : `মজুদ ব্যবহার: ${resultItemName} −${formatQty(cleanDelta)} ${unitBn}`,
    before: `${formatQty(resultPrevQty)} ${unitBn}`,
    after: `${formatQty(resultNextQty)} ${unitBn}`,
  });

  return { nextQty: resultNextQty, crossedLow };
}

export async function deleteInventoryItem(params: {
  messId: string;
  itemId: string;
  itemName: string;
  actorUid: string;
  actorName: string;
  isManager: boolean;
}): Promise<void> {
  const path = `messes/${params.messId}/inventory/${params.itemId}`;
  try {
    await deleteDoc(doc(db, 'messes', params.messId, 'inventory', params.itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: (params.actorName.trim() || 'ম্যানেজার').slice(0, 100),
    actorRole: params.isManager ? 'manager' : 'member',
    type: 'inventory',
    text: `মজুদ আইটেম মুছে ফেলা হয়েছে: ${params.itemName}`,
  });
}
