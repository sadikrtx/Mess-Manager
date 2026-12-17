import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  type WriteBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { isValidMonthKey } from './dateUtils';

export type AuditLogType =
  | 'meal'
  | 'bazar'
  | 'deposit'
  | 'fixed'
  | 'member'
  | 'month'
  | 'settings'
  | 'notice'
  | 'duty'
  | 'chat'
  | 'poll'
  | 'meeting'
  | 'settlement'
  | 'menu'
  | 'inventory'
  | 'complaint'
  | 'visitor';

export type AuditActorRole = 'manager' | 'member';

export interface AuditLogEntry {
  id: string;
  at?: Timestamp | null;
  actorUid: string;
  actorName: string;
  actorRole: AuditActorRole;
  type: AuditLogType;
  monthKey: string | null;
  memberId: string | null;
  text: string;
  before: string | null;
  after: string | null;
}

export interface CreateAuditLogInput {
  actorUid: string;
  actorName: string;
  actorRole: AuditActorRole;
  type: AuditLogType;
  monthKey?: string | null;
  memberId?: string | null;
  text: string;
  before?: string | null;
  after?: string | null;
}

export const AUDIT_CONSTRAINTS = {
  ACTOR_NAME_MAX: 100,
  TEXT_MAX: 500,
  VALUE_MAX: 300,
} as const;

export const AUDIT_TYPE_LABELS: Record<AuditLogType, string> = {
  meal: 'মিল',
  bazar: 'বাজার',
  deposit: 'জমা',
  fixed: 'ফিক্সড খরচ',
  member: 'সদস্য',
  month: 'মাস',
  settings: 'সেটিংস',
  notice: 'নোটিশ',
  duty: 'ডিউটি',
  chat: 'চ্যাট',
  poll: 'ভোট',
  meeting: 'মিটিং',
  settlement: 'হিসাব মেটানো',
  menu: 'মেনু',
  inventory: 'মজুদ',
  complaint: 'অভিযোগ',
  visitor: 'অতিথি লগ',
};

const AUDIT_TYPE_LABELS_EN: Record<AuditLogType, string> = {
  meal: 'Meals',
  bazar: 'Bazar',
  deposit: 'Deposit',
  fixed: 'Fixed cost',
  member: 'Member',
  month: 'Month',
  settings: 'Settings',
  notice: 'Notice',
  duty: 'Duty',
  chat: 'Chat',
  poll: 'Poll',
  meeting: 'Meeting',
  settlement: 'Settle-up',
  menu: 'Menu',
  inventory: 'Inventory',
  complaint: 'Complaints',
  visitor: 'Visitor log',
};

export function getAuditTypeLabel(
  type: AuditLogType,
  lang: 'bn' | 'en' = 'bn'
): string {
  return lang === 'en' ? AUDIT_TYPE_LABELS_EN[type] : AUDIT_TYPE_LABELS[type];
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function clampText(val: string | null | undefined, max: number): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

export function buildAuditLogDocData(input: CreateAuditLogInput) {
  const actorName =
    clampText(input.actorName, AUDIT_CONSTRAINTS.ACTOR_NAME_MAX) ?? 'সদস্য';
  const text = clampText(input.text, AUDIT_CONSTRAINTS.TEXT_MAX) ?? 'তথ্য বদলানো হয়েছে';
  const monthKey =
    input.monthKey && isValidMonthKey(input.monthKey) ? input.monthKey : null;
  const memberId =
    input.memberId && VALID_ID_RE.test(input.memberId) ? input.memberId : null;

  return {
    at: serverTimestamp(),
    actorUid: input.actorUid,
    actorName,
    actorRole: input.actorRole,
    type: input.type,
    monthKey,
    memberId,
    text,
    before: clampText(input.before, AUDIT_CONSTRAINTS.VALUE_MAX),
    after: clampText(input.after, AUDIT_CONSTRAINTS.VALUE_MAX),
  };
}

export function normalizeAuditLogDoc(
  docId: string,
  data: Record<string, unknown>
): AuditLogEntry {
  const validTypes: AuditLogType[] = [
    'meal',
    'bazar',
    'deposit',
    'fixed',
    'member',
    'month',
    'settings',
    'notice',
    'duty',
    'chat',
    'poll',
    'meeting',
    'settlement',
    'menu',
    'inventory',
    'complaint',
    'visitor',
  ];
  const rawType = String(data.type ?? 'month');
  const type: AuditLogType = validTypes.includes(rawType as AuditLogType)
    ? (rawType as AuditLogType)
    : 'month';

  return {
    id: docId,
    at: (data.at as Timestamp | null | undefined) ?? null,
    actorUid: String(data.actorUid ?? ''),
    actorName: String(data.actorName ?? 'সদস্য'),
    actorRole: data.actorRole === 'manager' ? 'manager' : 'member',
    type,
    monthKey:
      typeof data.monthKey === 'string' && isValidMonthKey(data.monthKey)
        ? data.monthKey
        : null,
    memberId:
      typeof data.memberId === 'string' && data.memberId ? data.memberId : null,
    text: String(data.text ?? ''),
    before: typeof data.before === 'string' && data.before ? data.before : null,
    after: typeof data.after === 'string' && data.after ? data.after : null,
  };
}

/**
 * Adds an immutable audit entry to an existing atomic Firestore writeBatch.
 */
export function queueAuditLogInBatch(
  batch: WriteBatch,
  messId: string,
  input: CreateAuditLogInput
): string {
  const ref = doc(collection(db, 'messes', messId, 'auditLog'));
  batch.set(ref, buildAuditLogDocData(input));
  return ref.id;
}

/**
 * Best-effort standalone audit write.
 * Never throws or breaks the primary user action if audit persistence fails.
 */
export async function appendAuditLog(
  messId: string,
  input: CreateAuditLogInput
): Promise<boolean> {
  try {
    const ref = doc(collection(db, 'messes', messId, 'auditLog'));
    await setDoc(ref, buildAuditLogDocData(input));
    return true;
  } catch (error) {
    console.warn('Audit log write failed (best-effort, main action succeeded):', error);
    return false;
  }
}

/**
 * Fetches audit logs respecting Firestore rule-enforced visibility:
 * - Manager: reads all entries in the mess (newest first).
 * - Regular member: runs two rule-compliant queries (own memberId + month/settings),
 *   merges, deduplicates, and sorts newest first.
 */
export async function fetchAuditLogs(params: {
  messId: string;
  isManager: boolean;
  viewerUid: string;
  limitCount?: number;
}): Promise<AuditLogEntry[]> {
  const { messId, isManager, viewerUid, limitCount = 150 } = params;
  const path = `messes/${messId}/auditLog`;

  try {
    if (isManager) {
      const q = query(
        collection(db, 'messes', messId, 'auditLog'),
        orderBy('at', 'desc'),
        limit(limitCount)
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) =>
        normalizeAuditLogDoc(d.id, d.data() as Record<string, unknown>)
      );
    }

    // Member queries satisfy firestore.rules allow list strictly
    const ownQ = query(
      collection(db, 'messes', messId, 'auditLog'),
      where('memberId', '==', viewerUid),
      limit(limitCount)
    );
    const sharedQ = query(
      collection(db, 'messes', messId, 'auditLog'),
      where('type', 'in', ['month', 'settings', 'notice', 'duty', 'chat', 'poll', 'meeting', 'menu', 'inventory', 'complaint', 'visitor']),
      limit(limitCount)
    );

    const [ownSnap, sharedSnap] = await Promise.all([
      getDocs(ownQ),
      getDocs(sharedQ),
    ]);

    const merged = new Map<string, AuditLogEntry>();
    for (const d of ownSnap.docs) {
      merged.set(d.id, normalizeAuditLogDoc(d.id, d.data() as Record<string, unknown>));
    }
    for (const d of sharedSnap.docs) {
      merged.set(d.id, normalizeAuditLogDoc(d.id, d.data() as Record<string, unknown>));
    }

    return Array.from(merged.values()).sort((a, b) => {
      const ta = a.at?.toMillis?.() ?? 0;
      const tb = b.at?.toMillis?.() ?? 0;
      if (tb !== ta) return tb - ta;
      return b.id.localeCompare(a.id);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
