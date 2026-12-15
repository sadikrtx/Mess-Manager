import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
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
  type ShoppingListItem,
} from './bazarEngine';

/**
 * Live probe confirmed Firebase Storage bucket returns HTTP 404 (not provisioned).
 * Keep receipt upload gracefully hidden so saving bazar entries is never blocked,
 * while still supporting viewing any existing `receiptUrl` in Entry Detail.
 */
export const IS_RECEIPT_STORAGE_AVAILABLE = false;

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

  return {
    id: docId,
    date: String(data.date ?? ''),
    memberId: String(data.memberId ?? ''),
    amount,
    items: String(data.items ?? ''),
    source,
    note: typeof data.note === 'string' && data.note.trim() ? data.note : null,
    receiptUrl:
      typeof data.receiptUrl === 'string' && data.receiptUrl.startsWith('https://')
        ? data.receiptUrl
        : null,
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
  };
}

function normalizeShoppingItemDoc(
  docId: string,
  data: Record<string, unknown>
): ShoppingListItem {
  return {
    id: docId,
    text: String(data.text ?? ''),
    quantityNote:
      typeof data.quantityNote === 'string' && data.quantityNote.trim()
        ? data.quantityNote
        : null,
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
  isManager: boolean;
  approvalRequired: boolean;
  date: string;
  memberId: string;
  amount: number;
  items: string;
  source: BazarSource;
  note?: string | null;
  clientId?: string;
}): Promise<BazarEntry> {
  const ref = params.clientId
    ? doc(db, 'messes', params.messId, 'bazar', params.clientId)
    : doc(collection(db, 'messes', params.messId, 'bazar'));
  const cleanItems = params.items.trim().slice(0, BAZAR_CONSTRAINTS.ITEMS_MAX);
  const cleanNote = params.note?.trim()
    ? params.note.trim().slice(0, BAZAR_CONSTRAINTS.NOTE_MAX)
    : null;
  const cleanAmount = roundTaka(params.amount);

  const status: BazarStatus = params.isManager
    ? 'approved'
    : params.approvalRequired
      ? 'pending'
      : 'approved';
  const approvedBy = params.isManager ? params.actorUid : null;

  const payload = {
    date: params.date,
    memberId: params.isManager ? params.memberId : params.actorUid,
    amount: cleanAmount,
    items: cleanItems,
    source: params.source,
    note: cleanNote,
    receiptUrl: null,
    status,
    createdBy: params.actorUid,
    createdAt: serverTimestamp(),
    updatedBy: null,
    updatedAt: null,
    approvedBy,
    voidReason: null,
  };

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${params.messId}/bazar/${ref.id}`
    );
  }

  return {
    id: ref.id,
    date: payload.date,
    memberId: payload.memberId,
    amount: payload.amount,
    items: payload.items,
    source: payload.source,
    note: payload.note,
    receiptUrl: null,
    status: payload.status,
    createdBy: payload.createdBy,
    createdAt: Timestamp.now(),
    updatedBy: null,
    updatedAt: null,
    approvedBy: payload.approvedBy,
    voidReason: null,
  };
}

export async function updateBazarEntry(params: {
  messId: string;
  entryId: string;
  actorUid: string;
  isManager: boolean;
  date: string;
  memberId: string;
  amount: number;
  items: string;
  source: BazarSource;
  note?: string | null;
}): Promise<void> {
  const cleanItems = params.items.trim().slice(0, BAZAR_CONSTRAINTS.ITEMS_MAX);
  const cleanNote = params.note?.trim()
    ? params.note.trim().slice(0, BAZAR_CONSTRAINTS.NOTE_MAX)
    : null;
  const cleanAmount = roundTaka(params.amount);

  const updates: Record<string, unknown> = {
    date: params.date,
    amount: cleanAmount,
    items: cleanItems,
    source: params.source,
    note: cleanNote,
    updatedBy: params.actorUid,
    updatedAt: serverTimestamp(),
  };

  if (params.isManager) {
    updates.memberId = params.memberId;
  }

  const path = `messes/${params.messId}/bazar/${params.entryId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'bazar', params.entryId), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function approveBazarEntry(params: {
  messId: string;
  entryId: string;
  managerUid: string;
}): Promise<void> {
  const path = `messes/${params.messId}/bazar/${params.entryId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'bazar', params.entryId), {
      status: 'approved',
      approvedBy: params.managerUid,
      updatedBy: params.managerUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rejectBazarEntry(params: {
  messId: string;
  entryId: string;
  managerUid: string;
  reason?: string;
}): Promise<void> {
  const cleanReason = params.reason?.trim()
    ? params.reason.trim().slice(0, BAZAR_CONSTRAINTS.VOID_REASON_MAX)
    : null;
  const path = `messes/${params.messId}/bazar/${params.entryId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'bazar', params.entryId), {
      status: 'rejected',
      voidReason: cleanReason,
      updatedBy: params.managerUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function voidBazarEntry(params: {
  messId: string;
  entryId: string;
  managerUid: string;
  reason?: string;
}): Promise<void> {
  const cleanReason = params.reason?.trim()
    ? params.reason.trim().slice(0, BAZAR_CONSTRAINTS.VOID_REASON_MAX)
    : null;
  const path = `messes/${params.messId}/bazar/${params.entryId}`;
  try {
    await updateDoc(doc(db, 'messes', params.messId, 'bazar', params.entryId), {
      status: 'void',
      voidReason: cleanReason,
      updatedBy: params.managerUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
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

  const payload = {
    text: cleanText,
    quantityNote: cleanQty,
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
