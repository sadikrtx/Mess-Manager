import {
  collection,
  doc,
  getDocFromServer,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { appendAuditLog } from './auditService';
import { formatTaka, roundTaka } from './bazarEngine';
import { getTodayDhakaYMD } from './dateUtils';
import {
  FINANCE_CONSTRAINTS,
  type FixedCostRoomAmount,
  type FixedCostShare,
  type FixedCostSplitRule,
} from './financeEngine';
import {
  COMPLAINT_CONSTRAINTS,
  getComplaintCategoryLabel,
  getComplaintStatusLabel,
  type ComplaintAssignType,
  type ComplaintCategory,
  type ComplaintNote,
  type ComplaintNoteKind,
  type ComplaintStatus,
  type ComplaintTicket,
  type ComplaintUrgency,
  type RepairCostInfo,
  type RepairCostPayer,
} from './complaintsEngine';
import { buildMemberLookupById, type MessMember } from './messService';
import {
  notifyComplaintRaised,
  notifyComplaintStatusOrAssignee,
  notifyFixedCostSharesAssigned,
} from './notificationService';
import { uploadComplaintPhoto } from './photoUpload';

const COMPLAINT_WRITE_TIMEOUT_MS = 12000;
const COMPLAINT_RECOVERY_TIMEOUT_MS = 5000;
const COMPLAINT_TIMEOUT_ERROR_MSG = 'নেটওয়ার্ক ধীর বা সংযোগ বিচ্ছিন্ন — আবার চেষ্টা করুন।';

class ComplaintWriteTimeoutError extends Error {
  constructor() {
    super(COMPLAINT_TIMEOUT_ERROR_MSG);
    this.name = 'ComplaintWriteTimeoutError';
  }
}

async function runComplaintWriteWithRecovery(
  writePromise: Promise<unknown>,
  verifyCommitted?: () => Promise<boolean>
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      writePromise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new ComplaintWriteTimeoutError()),
          COMPLAINT_WRITE_TIMEOUT_MS
        );
      }),
    ]);
  } catch (err) {
    if (err instanceof ComplaintWriteTimeoutError) {
      if (verifyCommitted) {
        let verifyTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          const ok = await Promise.race([
            verifyCommitted(),
            new Promise<boolean>((resolve) => {
              verifyTimer = setTimeout(
                () => resolve(false),
                COMPLAINT_RECOVERY_TIMEOUT_MS
              );
            }),
          ]);
          if (ok) return;
        } catch {
          // Fall through to timeout error
        } finally {
          if (verifyTimer) clearTimeout(verifyTimer);
        }
      }
      throw err;
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function normalizeRepairCost(raw: unknown): RepairCostInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const amount =
    typeof obj.amount === 'number' && Number.isFinite(obj.amount)
      ? roundTaka(obj.amount)
      : 0;
  if (!(amount > 0)) return null;
  const payerRaw = String(obj.payer ?? 'fund');
  const payer: RepairCostPayer =
    payerRaw === 'member' || payerRaw === 'landlord' ? payerRaw : 'fund';
  return {
    amount,
    payer,
    payerMemberId:
      typeof obj.payerMemberId === 'string' && obj.payerMemberId
        ? obj.payerMemberId
        : null,
    payerMemberName:
      typeof obj.payerMemberName === 'string' && obj.payerMemberName
        ? obj.payerMemberName
        : null,
    fixedCostCreated: obj.fixedCostCreated === true,
  };
}

export function normalizeComplaintDoc(
  docId: string,
  messIdFallback: string,
  data: Record<string, unknown>
): ComplaintTicket {
  const catRaw = String(data.category ?? 'other');
  const category: ComplaintCategory =
    catRaw === 'water' ||
    catRaw === 'electricity' ||
    catRaw === 'wifi' ||
    catRaw === 'cleaning' ||
    catRaw === 'cooking' ||
    catRaw === 'room'
      ? catRaw
      : 'other';

  const urgency: ComplaintUrgency =
    data.urgency === 'urgent' ? 'urgent' : 'normal';
  const statusRaw = String(data.status ?? 'open');
  const status: ComplaintStatus =
    statusRaw === 'in_progress' || statusRaw === 'resolved'
      ? statusRaw
      : 'open';

  const assignTypeRaw = data.assignedToType;
  const assignedToType: ComplaintAssignType | null =
    assignTypeRaw === 'member' || assignTypeRaw === 'external'
      ? assignTypeRaw
      : null;

  return {
    id: docId,
    messId:
      typeof data.messId === 'string' && data.messId
        ? data.messId
        : messIdFallback,
    title: String(data.title ?? ''),
    description: String(data.description ?? ''),
    category,
    urgency,
    status,
    photoUrl:
      typeof data.photoUrl === 'string' && data.photoUrl.trim()
        ? data.photoUrl.trim()
        : null,
    raisedByMemberId: String(data.raisedByMemberId ?? ''),
    raisedByUid:
      typeof data.raisedByUid === 'string' && data.raisedByUid
        ? data.raisedByUid
        : null,
    raisedByName: String(data.raisedByName ?? 'সদস্য'),
    enteredByUid: String(data.enteredByUid ?? ''),
    enteredForOffline: data.enteredForOffline === true,
    assignedToType,
    assignedToMemberId:
      typeof data.assignedToMemberId === 'string' && data.assignedToMemberId
        ? data.assignedToMemberId
        : null,
    assignedToUid:
      typeof data.assignedToUid === 'string' && data.assignedToUid
        ? data.assignedToUid
        : null,
    assignedToName:
      typeof data.assignedToName === 'string' && data.assignedToName
        ? data.assignedToName
        : null,
    expectedDate:
      typeof data.expectedDate === 'string' && data.expectedDate
        ? data.expectedDate
        : null,
    resolutionNote:
      typeof data.resolutionNote === 'string' && data.resolutionNote
        ? data.resolutionNote
        : null,
    resolvedByUid:
      typeof data.resolvedByUid === 'string' && data.resolvedByUid
        ? data.resolvedByUid
        : null,
    resolvedByName:
      typeof data.resolvedByName === 'string' && data.resolvedByName
        ? data.resolvedByName
        : null,
    resolvedAt: (data.resolvedAt as Timestamp | null | undefined) ?? null,
    raiserConfirmed: data.raiserConfirmed === true,
    raiserConfirmedBy:
      typeof data.raiserConfirmedBy === 'string' && data.raiserConfirmedBy
        ? data.raiserConfirmedBy
        : null,
    raiserConfirmedAt:
      (data.raiserConfirmedAt as Timestamp | null | undefined) ?? null,
    repairCost: normalizeRepairCost(data.repairCost),
    linkedFixedCostId:
      typeof data.linkedFixedCostId === 'string' && data.linkedFixedCostId
        ? data.linkedFixedCostId
        : null,
    linkedFixedCostMonthKey:
      typeof data.linkedFixedCostMonthKey === 'string' &&
      data.linkedFixedCostMonthKey
        ? data.linkedFixedCostMonthKey
        : null,
    linkedFixedCostVoided: data.linkedFixedCostVoided === true,
    linkedFixedCostVoidReason:
      typeof data.linkedFixedCostVoidReason === 'string' &&
      data.linkedFixedCostVoidReason
        ? data.linkedFixedCostVoidReason
        : null,
    createdAt: (data.createdAt as Timestamp | null | undefined) ?? null,
    updatedAt: (data.updatedAt as Timestamp | null | undefined) ?? null,
  };
}

export function normalizeComplaintNoteDoc(
  docId: string,
  messIdFallback: string,
  complaintIdFallback: string,
  data: Record<string, unknown>
): ComplaintNote {
  const kindRaw = String(data.kind ?? 'comment');
  const kind: ComplaintNoteKind =
    kindRaw === 'progress' || kindRaw === 'system' ? kindRaw : 'comment';
  const roleRaw = String(data.authorRole ?? 'member');
  const authorRole: 'manager' | 'helper' | 'member' =
    roleRaw === 'manager' || roleRaw === 'helper' ? roleRaw : 'member';

  return {
    id: docId,
    messId:
      typeof data.messId === 'string' && data.messId
        ? data.messId
        : messIdFallback,
    complaintId:
      typeof data.complaintId === 'string' && data.complaintId
        ? data.complaintId
        : complaintIdFallback,
    text: String(data.text ?? ''),
    kind,
    authorUid: String(data.authorUid ?? ''),
    authorName: String(data.authorName ?? 'সদস্য'),
    authorRole,
    createdAt: (data.createdAt as Timestamp | null | undefined) ?? null,
  };
}

export function subscribeMessComplaints(
  messId: string,
  onData: (tickets: ComplaintTicket[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `messes/${messId}/complaints`;
  const q = query(collection(db, 'messes', messId, 'complaints'), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) =>
          normalizeComplaintDoc(
            d.id,
            messId,
            d.data() as Record<string, unknown>
          )
        )
        .sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? Date.now();
          const tb = b.createdAt?.toMillis?.() ?? Date.now();
          return tb - ta;
        });
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export function subscribeComplaintNotes(
  messId: string,
  complaintId: string,
  onData: (notes: ComplaintNote[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `messes/${messId}/complaints/${complaintId}/notes`;
  const q = query(
    collection(db, 'messes', messId, 'complaints', complaintId, 'notes'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) =>
          normalizeComplaintNoteDoc(
            d.id,
            messId,
            complaintId,
            d.data() as Record<string, unknown>
          )
        )
        .sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? Date.now();
          const tb = b.createdAt?.toMillis?.() ?? Date.now();
          return ta - tb;
        });
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function createComplaint(params: {
  messId: string;
  messName: string;
  title: string;
  description: string;
  category: ComplaintCategory;
  urgency: ComplaintUrgency;
  photoFile?: File | null;
  raisedByMember: MessMember;
  enteredByUid: string;
  actorRole: 'manager' | 'member';
  members: ReadonlyArray<MessMember>;
  lang?: 'bn' | 'en';
}): Promise<{ ticket: ComplaintTicket; photoError: string | null }> {
  const ticketRef = doc(collection(db, 'messes', params.messId, 'complaints'));
  const cleanTitle = params.title
    .trim()
    .slice(0, COMPLAINT_CONSTRAINTS.TITLE_MAX);
  const cleanDesc = params.description
    .trim()
    .slice(0, COMPLAINT_CONSTRAINTS.DESCRIPTION_MAX);

  let photoUrl: string | null = null;
  let photoError: string | null = null;

  if (params.photoFile) {
    const uploadRes = await uploadComplaintPhoto({
      messId: params.messId,
      complaintId: ticketRef.id,
      file: params.photoFile,
      lang: params.lang,
    });
    photoUrl = uploadRes.url;
    photoError = uploadRes.error;
  }

  const enteredForOffline =
    params.raisedByMember.isOffline && !params.raisedByMember.uid;

  const payload = {
    messId: params.messId,
    title: cleanTitle,
    description: cleanDesc,
    category: params.category,
    urgency: params.urgency,
    status: 'open' as const,
    photoUrl,
    raisedByMemberId: params.raisedByMember.id,
    raisedByUid: enteredForOffline ? null : params.enteredByUid,
    raisedByName: params.raisedByMember.name.trim().slice(0, 100) || 'সদস্য',
    enteredByUid: params.enteredByUid,
    enteredForOffline,
    assignedToType: null,
    assignedToMemberId: null,
    assignedToUid: null,
    assignedToName: null,
    expectedDate: null,
    resolutionNote: null,
    resolvedByUid: null,
    resolvedByName: null,
    resolvedAt: null,
    raiserConfirmed: false,
    raiserConfirmedBy: null,
    raiserConfirmedAt: null,
    repairCost: null,
    linkedFixedCostId: null,
    linkedFixedCostMonthKey: null,
    linkedFixedCostVoided: false,
    linkedFixedCostVoidReason: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await runComplaintWriteWithRecovery(
      setDoc(ticketRef, payload),
      async () => {
        const snap = await getDocFromServer(ticketRef);
        return snap.exists();
      }
    );
  } catch (error) {
    if (error instanceof ComplaintWriteTimeoutError) throw error;
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `messes/${params.messId}/complaints/${ticketRef.id}`
    );
  }

  void notifyComplaintRaised({
    messId: params.messId,
    messName: params.messName,
    complaintId: ticketRef.id,
    title: cleanTitle,
    urgency: params.urgency,
    raiserName: payload.raisedByName,
    actorUid: params.enteredByUid,
    members: params.members,
  });

  void appendAuditLog(params.messId, {
    actorUid: params.enteredByUid,
    actorName: payload.raisedByName,
    actorRole: params.actorRole,
    type: 'complaint',
    memberId: params.raisedByMember.uid ?? null,
    text: `অভিযোগ জমা দিয়েছেন (${getComplaintCategoryLabel(params.category, 'bn')}) — ${cleanTitle}`,
    after: 'খোলা',
  });

  return {
    ticket: {
      id: ticketRef.id,
      ...payload,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    },
    photoError,
  };
}

export async function updateComplaintProgress(params: {
  messId: string;
  messName: string;
  ticket: ComplaintTicket;
  nextStatus: 'open' | 'in_progress';
  assignedToType: ComplaintAssignType | null;
  assignedToMember: MessMember | null;
  assignedToExternalName: string;
  expectedDate: string | null;
  progressNote?: string | null;
  actorUid: string;
  actorName: string;
  actorRole: 'manager' | 'helper';
}): Promise<void> {
  const { ticket } = params;
  const path = `messes/${params.messId}/complaints/${ticket.id}`;
  const cleanExternal = params.assignedToExternalName
    .trim()
    .slice(0, COMPLAINT_CONSTRAINTS.ASSIGNEE_NAME_MAX);

  const nextAssignedToType: ComplaintAssignType | null =
    params.assignedToType === 'member' && params.assignedToMember
      ? 'member'
      : params.assignedToType === 'external' && cleanExternal
        ? 'external'
        : null;
  const nextAssignedToMemberId =
    nextAssignedToType === 'member' && params.assignedToMember
      ? params.assignedToMember.id
      : null;
  const nextAssignedToUid =
    nextAssignedToType === 'member' &&
    params.assignedToMember &&
    !params.assignedToMember.isOffline
      ? params.assignedToMember.uid
      : null;
  const nextAssignedToName =
    nextAssignedToType === 'member' && params.assignedToMember
      ? params.assignedToMember.name.trim().slice(0, 100)
      : nextAssignedToType === 'external'
        ? cleanExternal
        : null;

  const cleanExpectedDate = params.expectedDate?.trim() || null;

  const ticketRef = doc(db, 'messes', params.messId, 'complaints', ticket.id);
  try {
    await runComplaintWriteWithRecovery(
      updateDoc(ticketRef, {
        status: params.nextStatus,
        assignedToType: nextAssignedToType,
        assignedToMemberId: nextAssignedToMemberId,
        assignedToUid: nextAssignedToUid,
        assignedToName: nextAssignedToName,
        expectedDate: cleanExpectedDate,
        resolvedByUid: null,
        resolvedByName: null,
        resolvedAt: null,
        updatedAt: serverTimestamp(),
      }),
      async () => {
        const snap = await getDocFromServer(ticketRef);
        return (
          snap.exists() &&
          snap.data()?.status === params.nextStatus &&
          (snap.data()?.assignedToName ?? null) === nextAssignedToName
        );
      }
    );
  } catch (error) {
    if (error instanceof ComplaintWriteTimeoutError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  const cleanProgress = params.progressNote
    ?.trim()
    .slice(0, COMPLAINT_CONSTRAINTS.NOTE_MAX);
  if (cleanProgress) {
    void addComplaintNote({
      messId: params.messId,
      complaintId: ticket.id,
      text: cleanProgress,
      kind: 'progress',
      authorUid: params.actorUid,
      authorName: params.actorName,
      authorRole: params.actorRole,
    });
  }

  const statusChanged = ticket.status !== params.nextStatus;
  const assignedChanged =
    ticket.assignedToMemberId !== nextAssignedToMemberId ||
    ticket.assignedToName !== nextAssignedToName;

  if (statusChanged || assignedChanged) {
    void notifyComplaintStatusOrAssignee({
      messId: params.messId,
      messName: params.messName,
      complaintId: ticket.id,
      title: ticket.title,
      status: params.nextStatus,
      statusChanged,
      assignedChanged,
      raiserUid: ticket.raisedByUid,
      assigneeUid: nextAssignedToUid,
      actorUid: params.actorUid,
    });
  }

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: params.actorRole === 'manager' ? 'manager' : 'member',
    type: 'complaint',
    memberId: ticket.raisedByUid,
    text: `অভিযোগ আপডেট — ${ticket.title}${nextAssignedToName ? ` · দায়িত্ব: ${nextAssignedToName}` : ''}`,
    before: getComplaintStatusLabel(ticket, 'bn'),
    after:
      params.nextStatus === 'in_progress'
        ? 'চলছে'
        : 'খোলা',
  });
}

export async function resolveComplaintWithCost(params: {
  messId: string;
  messName: string;
  ticket: ComplaintTicket;
  resolutionNote: string;
  repairAmount: number | null;
  repairPayer: RepairCostPayer | null;
  repairPayerMember: MessMember | null;
  createFixedCost: boolean;
  fixedCostMonthKey: string | null;
  fixedCostTitle: string | null;
  fixedCostSplitRule: FixedCostSplitRule | null;
  fixedCostShares: FixedCostShare[] | null;
  fixedCostRoomAmounts: FixedCostRoomAmount[] | null;
  members: ReadonlyArray<MessMember>;
  actorUid: string;
  actorName: string;
  actorRole: 'manager' | 'helper';
}): Promise<{ fixedCostId: string | null }> {
  const { ticket } = params;
  const cleanNote = params.resolutionNote
    .trim()
    .slice(0, COMPLAINT_CONSTRAINTS.RESOLUTION_NOTE_MAX);

  const hasRepairCost =
    typeof params.repairAmount === 'number' &&
    Number.isFinite(params.repairAmount) &&
    params.repairAmount > 0 &&
    params.repairPayer !== null;

  const cleanAmount = hasRepairCost ? roundTaka(params.repairAmount!) : 0;
  const shouldCreateFixedCost = Boolean(
    params.createFixedCost &&
      hasRepairCost &&
      params.repairPayer !== 'landlord' &&
      params.fixedCostMonthKey &&
      params.fixedCostShares &&
      params.fixedCostShares.length > 0 &&
      params.actorRole === 'manager'
  );

  const repairCostPayload: RepairCostInfo | null = hasRepairCost
    ? {
        amount: cleanAmount,
        payer: params.repairPayer!,
        payerMemberId:
          params.repairPayer === 'member' && params.repairPayerMember
            ? params.repairPayerMember.id
            : null,
        payerMemberName:
          params.repairPayer === 'member' && params.repairPayerMember
            ? params.repairPayerMember.name.trim().slice(0, 100)
            : null,
        fixedCostCreated: shouldCreateFixedCost,
      }
    : null;

  const complaintRef = doc(db, 'messes', params.messId, 'complaints', ticket.id);
  let createdFixedCostId: string | null = null;
  const cleanTitle = (
    params.fixedCostTitle?.trim() ||
    `মেরামত: ${ticket.title}`
  ).slice(0, FINANCE_CONSTRAINTS.CUSTOM_NAME_MAX);

  if (shouldCreateFixedCost) {
    const fixedCostRef = doc(
      collection(db, 'messes', params.messId, 'fixedCosts')
    );
    createdFixedCostId = fixedCostRef.id;
    const payerIsManager =
      params.repairPayer === 'member' &&
      params.repairPayerMember?.role === 'manager';
    const paidFrom =
      params.repairPayer === 'fund'
        ? 'fund'
        : payerIsManager
          ? 'manager'
          : 'member';
    const paidByMemberId =
      paidFrom === 'member' && params.repairPayerMember
        ? params.repairPayerMember.id
        : null;
    const splitRule = params.fixedCostSplitRule ?? 'equal';

    const batch = writeBatch(db);
    batch.set(fixedCostRef, {
      category: 'other',
      customName: cleanTitle,
      amount: cleanAmount,
      monthKey: params.fixedCostMonthKey!,
      paidFrom,
      paidByMemberId,
      splitRule,
      shares: (params.fixedCostShares ?? []).map((s) => ({
        memberId: s.memberId,
        daysPresent: Math.max(0, Math.round(s.daysPresent)),
        share: roundTaka(s.share),
      })),
      roomAmounts:
        splitRule === 'room' && params.fixedCostRoomAmounts
          ? params.fixedCostRoomAmounts.map((r) => ({
              roomId: r.roomId,
              amount: roundTaka(r.amount),
            }))
          : null,
      recurring: false,
      status: 'confirmed',
      paidDate: getTodayDhakaYMD(),
      note: `অভিযোগ থেকে (${ticket.title.slice(0, 80)})`,
      createdBy: params.actorUid,
      createdAt: serverTimestamp(),
      updatedBy: null,
      updatedAt: null,
      voidReason: null,
      linkedComplaintId: ticket.id,
      linkedComplaintTitle: ticket.title.slice(0, 120),
    });

    batch.update(complaintRef, {
      status: 'resolved',
      resolutionNote: cleanNote || null,
      resolvedByUid: params.actorUid,
      resolvedByName: params.actorName.trim().slice(0, 100),
      resolvedAt: serverTimestamp(),
      repairCost: repairCostPayload,
      linkedFixedCostId: fixedCostRef.id,
      linkedFixedCostMonthKey: params.fixedCostMonthKey!,
      linkedFixedCostVoided: false,
      linkedFixedCostVoidReason: null,
      updatedAt: serverTimestamp(),
    });

    try {
      await runComplaintWriteWithRecovery(
        batch.commit(),
        async () => {
          const snap = await getDocFromServer(complaintRef);
          return snap.exists() && snap.data()?.status === 'resolved';
        }
      );
    } catch (error) {
      if (error instanceof ComplaintWriteTimeoutError) throw error;
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `messes/${params.messId}/complaints/${ticket.id}`
      );
    }

    const membersById = buildMemberLookupById([...params.members]);
    void notifyFixedCostSharesAssigned({
      messId: params.messId,
      membersById,
      actorUid: params.actorUid,
      categoryLabel: cleanTitle,
      shares: params.fixedCostShares ?? [],
      entryId: fixedCostRef.id,
    });

    void appendAuditLog(params.messId, {
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: 'manager',
      type: 'fixed',
      monthKey: params.fixedCostMonthKey!,
      memberId: null,
      text: `মেরামতের ফিক্সড খরচ যোগ করেছেন — ${cleanTitle} (${formatTaka(cleanAmount)})`,
      after: formatTaka(cleanAmount),
    });
  } else {
    try {
      await runComplaintWriteWithRecovery(
        updateDoc(complaintRef, {
          status: 'resolved',
          resolutionNote: cleanNote || null,
          resolvedByUid: params.actorUid,
          resolvedByName: params.actorName.trim().slice(0, 100),
          resolvedAt: serverTimestamp(),
          repairCost: repairCostPayload,
          linkedFixedCostId: null,
          linkedFixedCostMonthKey: null,
          updatedAt: serverTimestamp(),
        }),
        async () => {
          const snap = await getDocFromServer(complaintRef);
          return snap.exists() && snap.data()?.status === 'resolved';
        }
      );
    } catch (error) {
      if (error instanceof ComplaintWriteTimeoutError) throw error;
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `messes/${params.messId}/complaints/${ticket.id}`
      );
    }
  }

  const costSummary = repairCostPayload
    ? ` · খরচ ${formatTaka(repairCostPayload.amount)}`
    : '';
  void addComplaintNote({
    messId: params.messId,
    complaintId: ticket.id,
    text: cleanNote
      ? `সমাধান হয়েছে: ${cleanNote}${costSummary}`
      : `সমাধান হিসেবে চিহ্নিত হয়েছে${costSummary}`,
    kind: 'progress',
    authorUid: params.actorUid,
    authorName: params.actorName,
    authorRole: params.actorRole,
  });

  void notifyComplaintStatusOrAssignee({
    messId: params.messId,
    messName: params.messName,
    complaintId: ticket.id,
    title: ticket.title,
    status: 'resolved',
    statusChanged: true,
    assignedChanged: false,
    raiserUid: ticket.raisedByUid,
    assigneeUid: ticket.assignedToUid,
    actorUid: params.actorUid,
  });

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: params.actorRole === 'manager' ? 'manager' : 'member',
    type: 'complaint',
    monthKey: params.fixedCostMonthKey ?? null,
    memberId: ticket.raisedByUid,
    text: `অভিযোগ সমাধান করেছেন — ${ticket.title}${costSummary}`,
    before: getComplaintStatusLabel(ticket, 'bn'),
    after: 'সমাধান হয়েছে',
  });

  return { fixedCostId: createdFixedCostId };
}

export async function confirmComplaintResolved(params: {
  messId: string;
  ticket: ComplaintTicket;
  actorUid: string;
  actorName: string;
  actorRole: 'manager' | 'helper' | 'member';
}): Promise<void> {
  const path = `messes/${params.messId}/complaints/${params.ticket.id}`;
  const ticketRef = doc(db, 'messes', params.messId, 'complaints', params.ticket.id);
  try {
    await runComplaintWriteWithRecovery(
      updateDoc(ticketRef, {
        raiserConfirmed: true,
        raiserConfirmedBy: params.actorUid,
        raiserConfirmedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      async () => {
        const snap = await getDocFromServer(ticketRef);
        return snap.exists() && snap.data()?.raiserConfirmed === true;
      }
    );
  } catch (error) {
    if (error instanceof ComplaintWriteTimeoutError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  void addComplaintNote({
    messId: params.messId,
    complaintId: params.ticket.id,
    text: 'সমাধান পেয়েছি — অভিযোগকারী নিশ্চিত করেছেন।',
    kind: params.actorRole === 'member' ? 'comment' : 'progress',
    authorUid: params.actorUid,
    authorName: params.actorName,
    authorRole: params.actorRole,
  });

  void appendAuditLog(params.messId, {
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: params.actorRole === 'manager' ? 'manager' : 'member',
    type: 'complaint',
    memberId: params.ticket.raisedByUid,
    text: `অভিযোগের সমাধান নিশ্চিত করেছেন — ${params.ticket.title}`,
    after: 'সমাধান নিশ্চিত',
  });
}

export async function addComplaintNote(params: {
  messId: string;
  complaintId: string;
  text: string;
  kind: ComplaintNoteKind;
  authorUid: string;
  authorName: string;
  authorRole: 'manager' | 'helper' | 'member';
}): Promise<void> {
  const cleanText = params.text.trim().slice(0, COMPLAINT_CONSTRAINTS.NOTE_MAX);
  if (!cleanText) return;

  const ref = doc(
    collection(db, 'messes', params.messId, 'complaints', params.complaintId, 'notes')
  );
  try {
    await runComplaintWriteWithRecovery(
      setDoc(ref, {
        messId: params.messId,
        complaintId: params.complaintId,
        text: cleanText,
        kind: params.kind,
        authorUid: params.authorUid,
        authorName: params.authorName.trim().slice(0, 100) || 'সদস্য',
        authorRole: params.authorRole,
        createdAt: serverTimestamp(),
      }),
      async () => {
        const snap = await getDocFromServer(ref);
        return snap.exists();
      }
    );
  } catch (error) {
    console.warn('Complaint note write skipped/failed:', error);
  }
}

export async function markComplaintLinkedFixedCostVoided(params: {
  messId: string;
  complaintId: string;
  reason: string;
  managerUid: string;
  managerName: string;
}): Promise<void> {
  const cleanReason = params.reason.trim().slice(0, 200) || 'হিসাব থেকে বাতিল করা হয়েছে';
  const ref = doc(db, 'messes', params.messId, 'complaints', params.complaintId);
  try {
    await updateDoc(ref, {
      linkedFixedCostVoided: true,
      linkedFixedCostVoidReason: cleanReason,
      updatedAt: serverTimestamp(),
    });
    await addComplaintNote({
      messId: params.messId,
      complaintId: params.complaintId,
      text: `সংযুক্ত ফিক্সড খরচ বাতিল হয়েছে (${cleanReason})।`,
      kind: 'system',
      authorUid: params.managerUid,
      authorName: params.managerName,
      authorRole: 'manager',
    });
  } catch (err) {
    console.warn('Failed to mark linked complaint voided:', err);
  }
}
