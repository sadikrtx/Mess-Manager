import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  BLOOD_GROUPS,
  EMERGENCY_NUMBER_CATEGORIES,
  EMERGENCY_RESOLVED_NOTE_MAX,
  formatEmergencyChatMessage,
  type BloodGroup,
  type EmergencyAlert,
  type EmergencyContact,
  type EmergencyContactInput,
  type EmergencyNumber,
  type EmergencyNumberCategory,
  type EmergencyNumberInput,
} from './emergencyEngine';
import type { MessMember } from './messService';
import {
  notifyEmergencyHelpResolved,
  notifyEmergencyHelpTriggered,
} from './notificationService';

function tsToMs(ts: unknown): number {
  if (ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return 0;
}

function normalizeBloodGroup(val: unknown): BloodGroup {
  return typeof val === 'string' && (BLOOD_GROUPS as readonly string[]).includes(val)
    ? (val as BloodGroup)
    : '';
}

function normalizeCategory(val: unknown): EmergencyNumberCategory {
  return typeof val === 'string' &&
    (EMERGENCY_NUMBER_CATEGORIES as readonly string[]).includes(val)
    ? (val as EmergencyNumberCategory)
    : 'other';
}

function mapEmergencyContactDoc(
  docId: string,
  messId: string,
  raw: Record<string, unknown>
): EmergencyContact {
  const updatedAt = (raw.updatedAt as Timestamp | null | undefined) ?? null;
  return {
    uid: docId,
    messId,
    name: String(raw.name ?? ''),
    relation: String(raw.relation ?? ''),
    phone: String(raw.phone ?? ''),
    bloodGroup: normalizeBloodGroup(raw.bloodGroup),
    updatedAt,
    updatedAtMs: tsToMs(updatedAt),
  };
}

function mapEmergencyAlertDoc(
  docId: string,
  messId: string,
  raw: Record<string, unknown>
): EmergencyAlert {
  const createdAt = (raw.createdAt as Timestamp | null | undefined) ?? null;
  const resolvedAt = (raw.resolvedAt as Timestamp | null | undefined) ?? null;
  return {
    id: docId,
    messId: typeof raw.messId === 'string' && raw.messId ? raw.messId : messId,
    senderUid: String(raw.senderUid ?? ''),
    senderName: String(raw.senderName ?? 'সদস্য'),
    note: String(raw.note ?? ''),
    status: raw.status === 'resolved' ? 'resolved' : 'active',
    createdAt,
    createdAtMs: tsToMs(createdAt),
    resolvedBy:
      typeof raw.resolvedBy === 'string' && raw.resolvedBy ? raw.resolvedBy : null,
    resolvedByName:
      typeof raw.resolvedByName === 'string' && raw.resolvedByName
        ? raw.resolvedByName
        : null,
    resolvedAt,
    resolvedAtMs: tsToMs(resolvedAt),
    resolvedNote: String(raw.resolvedNote ?? ''),
  };
}

function mapEmergencyNumberDoc(
  docId: string,
  messId: string,
  raw: Record<string, unknown>
): EmergencyNumber {
  const createdAt = (raw.createdAt as Timestamp | null | undefined) ?? null;
  return {
    id: docId,
    messId: typeof raw.messId === 'string' && raw.messId ? raw.messId : messId,
    label: String(raw.label ?? ''),
    phone: String(raw.phone ?? ''),
    category: normalizeCategory(raw.category),
    note: String(raw.note ?? ''),
    createdBy: String(raw.createdBy ?? ''),
    createdAt,
    createdAtMs: tsToMs(createdAt),
  };
}

export function subscribeMyEmergencyContact(
  messId: string,
  uid: string,
  onData: (contact: EmergencyContact | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const ref = doc(db, 'messes', messId, 'emergencyContacts', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapEmergencyContactDoc(snap.id, messId, snap.data() as Record<string, unknown>));
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

/**
 * Manager-only real-time list of all members' emergency contacts.
 * Firestore rules strictly deny non-managers from listing this collection.
 */
export function subscribeAllEmergencyContactsForManager(
  messId: string,
  onData: (contacts: EmergencyContact[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messes', messId, 'emergencyContacts'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        mapEmergencyContactDoc(d.id, messId, d.data() as Record<string, unknown>)
      );
      list.sort((a, b) => a.name.localeCompare(b.name));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function saveMyEmergencyContact(params: {
  messId: string;
  uid: string;
  input: EmergencyContactInput;
}): Promise<void> {
  const ref = doc(db, 'messes', params.messId, 'emergencyContacts', params.uid);
  await setDoc(ref, {
    name: params.input.name.trim(),
    relation: params.input.relation.trim(),
    phone: params.input.phone.trim(),
    bloodGroup: params.input.bloodGroup || '',
    updatedAt: serverTimestamp(),
  });
}

export async function deleteMyEmergencyContact(
  messId: string,
  uid: string
): Promise<void> {
  const ref = doc(db, 'messes', messId, 'emergencyContacts', uid);
  await deleteDoc(ref);
}

export function subscribeEmergencyCooldown(
  messId: string,
  uid: string,
  onData: (lastSentAtMs: number | null) => void
): Unsubscribe {
  const ref = doc(db, 'messes', messId, 'emergencyCooldowns', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      const ms = tsToMs(data.lastSentAt);
      onData(ms > 0 ? ms : null);
    },
    () => {
      onData(null);
    }
  );
}

export function subscribeEmergencyAlerts(
  messId: string,
  onData: (alerts: EmergencyAlert[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messes', messId, 'emergencyAlerts'),
    orderBy('createdAt', 'desc'),
    limit(40)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        mapEmergencyAlertDoc(d.id, messId, d.data() as Record<string, unknown>)
      );
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function fetchMyEmergencyCooldownMs(
  messId: string,
  uid: string
): Promise<number | null> {
  try {
    const snap = await getDoc(doc(db, 'messes', messId, 'emergencyCooldowns', uid));
    if (!snap.exists()) return null;
    const ms = tsToMs((snap.data() as Record<string, unknown>).lastSentAt);
    return ms > 0 ? ms : null;
  } catch {
    return null;
  }
}

/**
 * Triggers an atomic Emergency Help alert:
 * 1) Writes/updates the per-user 10-minute cooldown doc (server-side anti-spam)
 * 2) Creates the emergencyAlerts/{alertId} record
 * 3) Posts a pinned alert message in mess chat (same doc ID so rules link it cleanly)
 * 4) Best-effort sends in-app notifications to all active mess members + manager
 */
export async function triggerEmergencyAlert(params: {
  messId: string;
  actorUid: string;
  actorName: string;
  note: string;
  members: ReadonlyArray<MessMember>;
}): Promise<string> {
  const safeName = (params.actorName.trim() || 'সদস্য').slice(0, 100);
  const safeNote = params.note.trim().slice(0, 250);
  const alertId = `emg_${params.actorUid.slice(0, 12)}_${Date.now()}`;

  const cooldownRef = doc(db, 'messes', params.messId, 'emergencyCooldowns', params.actorUid);
  const alertRef = doc(db, 'messes', params.messId, 'emergencyAlerts', alertId);
  const chatRef = doc(db, 'messes', params.messId, 'chatMessages', alertId);

  const batch = writeBatch(db);
  batch.set(cooldownRef, {
    lastAlertId: alertId,
    lastSentAt: serverTimestamp(),
  });
  batch.set(alertRef, {
    messId: params.messId,
    senderUid: params.actorUid,
    senderName: safeName,
    note: safeNote,
    status: 'active',
    createdAt: serverTimestamp(),
    resolvedBy: null,
    resolvedByName: null,
    resolvedAt: null,
    resolvedNote: '',
  });
  batch.set(chatRef, {
    messId: params.messId,
    senderId: params.actorUid,
    senderName: safeName,
    text: formatEmergencyChatMessage({ senderName: safeName, note: safeNote }),
    imageUrl: null,
    replyToId: null,
    replyPreview: null,
    mentions: [],
    pinned: true,
    pinnedBy: params.actorUid,
    pinnedAt: serverTimestamp(),
    editedAt: null,
    deleted: false,
    deletedBy: null,
    deletedAt: null,
    createdAt: serverTimestamp(),
  });

  await batch.commit();

  void notifyEmergencyHelpTriggered({
    messId: params.messId,
    alertId,
    actorUid: params.actorUid,
    actorName: safeName,
    note: safeNote,
    members: params.members,
  }).catch(() => {});

  return alertId;
}

export async function resolveEmergencyAlert(params: {
  messId: string;
  alert: EmergencyAlert;
  managerUid: string;
  managerName: string;
  resolvedNote?: string;
}): Promise<void> {
  const safeName = (params.managerName.trim() || 'ম্যানেজার').slice(0, 100);
  const safeNote = (params.resolvedNote ?? '').trim().slice(0, EMERGENCY_RESOLVED_NOTE_MAX);
  const alertRef = doc(db, 'messes', params.messId, 'emergencyAlerts', params.alert.id);
  await updateDoc(alertRef, {
    status: 'resolved',
    resolvedBy: params.managerUid,
    resolvedByName: safeName,
    resolvedAt: serverTimestamp(),
    resolvedNote: safeNote,
  });

  void notifyEmergencyHelpResolved({
    messId: params.messId,
    alertId: params.alert.id,
    senderUid: params.alert.senderUid,
    managerUid: params.managerUid,
    managerName: safeName,
    resolvedNote: safeNote,
  }).catch(() => {});
}

export function subscribeEmergencyNumbers(
  messId: string,
  onData: (numbers: EmergencyNumber[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messes', messId, 'emergencyNumbers'),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        mapEmergencyNumberDoc(d.id, messId, d.data() as Record<string, unknown>)
      );
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function addEmergencyNumber(params: {
  messId: string;
  managerUid: string;
  input: EmergencyNumberInput;
}): Promise<string> {
  const ref = doc(collection(db, 'messes', params.messId, 'emergencyNumbers'));
  await setDoc(ref, {
    messId: params.messId,
    label: params.input.label.trim(),
    phone: params.input.phone.trim(),
    category: params.input.category,
    note: params.input.note.trim(),
    createdBy: params.managerUid,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function deleteEmergencyNumber(
  messId: string,
  numberId: string
): Promise<void> {
  await deleteDoc(doc(db, 'messes', messId, 'emergencyNumbers', numberId));
}
