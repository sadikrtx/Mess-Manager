import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  buildAgreementDocId,
  computeAgreementStatusAfterConfirm,
  type AgreementStatus,
  type DigitalAgreement,
  type ValidatedAgreementDraft,
} from './agreementEngine';

const VALID_STATUSES: AgreementStatus[] = [
  'draft',
  'awaiting_member',
  'awaiting_manager',
  'confirmed',
  'superseded',
];

function tsToMs(val: unknown): number | null {
  if (val && typeof val === 'object' && 'toMillis' in val) {
    try {
      return (val as Timestamp).toMillis();
    } catch {
      return null;
    }
  }
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function mapAgreementDoc(id: string, raw: Record<string, unknown>): DigitalAgreement {
  const rawStatus = String(raw.status ?? 'draft') as AgreementStatus;
  const status: AgreementStatus = VALID_STATUSES.includes(rawStatus)
    ? rawStatus
    : 'draft';

  const mgrAt = (raw.managerConfirmedAt as Timestamp | null | undefined) ?? null;
  const memAt = (raw.memberConfirmedAt as Timestamp | null | undefined) ?? null;
  const createdAt = (raw.createdAt as Timestamp | null | undefined) ?? null;
  const updatedAt = (raw.updatedAt as Timestamp | null | undefined) ?? null;

  return {
    id,
    messId: typeof raw.messId === 'string' ? raw.messId : '',
    messName: typeof raw.messName === 'string' ? raw.messName : '',
    memberId: typeof raw.memberId === 'string' ? raw.memberId : '',
    memberUid: typeof raw.memberUid === 'string' ? raw.memberUid : null,
    memberName: typeof raw.memberName === 'string' ? raw.memberName : '',
    managerUid: typeof raw.managerUid === 'string' ? raw.managerUid : '',
    managerName: typeof raw.managerName === 'string' ? raw.managerName : '',
    version:
      typeof raw.version === 'number' && Number.isInteger(raw.version) && raw.version >= 1
        ? raw.version
        : 1,
    previousAgreementId:
      typeof raw.previousAgreementId === 'string' ? raw.previousAgreementId : null,
    status,
    monthlyRent: typeof raw.monthlyRent === 'number' ? raw.monthlyRent : 0,
    seatLabel: typeof raw.seatLabel === 'string' ? raw.seatLabel : '',
    advanceAmount: typeof raw.advanceAmount === 'number' ? raw.advanceAmount : 0,
    mealSystem: typeof raw.mealSystem === 'string' ? raw.mealSystem : '',
    rulesText: typeof raw.rulesText === 'string' ? raw.rulesText : '',
    noticePeriodDays:
      typeof raw.noticePeriodDays === 'number' ? Math.round(raw.noticePeriodDays) : 30,
    effectiveFrom: typeof raw.effectiveFrom === 'string' ? raw.effectiveFrom : '',
    changeNote: typeof raw.changeNote === 'string' ? raw.changeNote : null,
    managerConfirmed: raw.managerConfirmed === true,
    managerConfirmedBy:
      typeof raw.managerConfirmedBy === 'string' ? raw.managerConfirmedBy : null,
    managerConfirmedAt: mgrAt,
    managerConfirmedAtMs: tsToMs(mgrAt),
    memberConfirmed: raw.memberConfirmed === true,
    memberConfirmedBy:
      typeof raw.memberConfirmedBy === 'string' ? raw.memberConfirmedBy : null,
    memberConfirmedAt: memAt,
    memberConfirmedAtMs: tsToMs(memAt),
    createdAt,
    updatedAt,
    createdAtMs: tsToMs(createdAt),
    updatedAtMs: tsToMs(updatedAt),
  };
}

/**
 * Real-time subscription to agreements for a single member.
 * Strictly protected by Firestore rules: only the mess manager, the target member, or platform admin can read.
 */
export function subscribeMemberAgreements(params: {
  messId: string;
  memberId: string;
  enabled: boolean;
  onData: (agreements: DigitalAgreement[]) => void;
  onError?: (err: unknown) => void;
}): Unsubscribe {
  if (!params.enabled || !params.messId || !params.memberId) {
    params.onData([]);
    return () => {};
  }

  const q = query(
    collection(db, 'messes', params.messId, 'agreements'),
    where('memberId', '==', params.memberId)
  );

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapAgreementDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.version - a.version);
      params.onData(list);
    },
    (err) => {
      params.onError?.(err);
    }
  );
}

/**
 * Creates a new draft agreement (v1) or a new version (vN+1).
 * When superseding a previous version, the old version is atomically marked `superseded`
 * while preserving every old term and confirmation timestamp permanently.
 * Never modifies any hisab collection.
 */
export async function createAgreementVersion(params: {
  messId: string;
  messName: string;
  memberId: string;
  memberUid: string | null;
  memberName: string;
  managerUid: string;
  managerName: string;
  draft: ValidatedAgreementDraft;
  previousAgreement: DigitalAgreement | null;
}): Promise<string> {
  const nextVersion = params.previousAgreement
    ? params.previousAgreement.version + 1
    : 1;
  const newId = buildAgreementDocId(params.memberId, nextVersion);
  const newRef = doc(db, 'messes', params.messId, 'agreements', newId);

  const payload = {
    messId: params.messId,
    messName: params.messName.slice(0, 100),
    memberId: params.memberId,
    memberUid: params.memberUid ?? null,
    memberName: params.memberName.slice(0, 100),
    managerUid: params.managerUid,
    managerName: params.managerName.slice(0, 100),
    version: nextVersion,
    previousAgreementId: params.previousAgreement ? params.previousAgreement.id : null,
    status: 'draft' as AgreementStatus,
    monthlyRent: params.draft.monthlyRent,
    seatLabel: params.draft.seatLabel,
    advanceAmount: params.draft.advanceAmount,
    mealSystem: params.draft.mealSystem,
    rulesText: params.draft.rulesText,
    noticePeriodDays: params.draft.noticePeriodDays,
    effectiveFrom: params.draft.effectiveFrom,
    changeNote: params.draft.changeNote,
    managerConfirmed: false,
    managerConfirmedBy: null,
    managerConfirmedAt: null,
    memberConfirmed: false,
    memberConfirmedBy: null,
    memberConfirmedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.previousAgreement && params.previousAgreement.status !== 'superseded') {
    const batch = writeBatch(db);
    batch.update(
      doc(db, 'messes', params.messId, 'agreements', params.previousAgreement.id),
      {
        status: 'superseded',
        updatedAt: serverTimestamp(),
      }
    );
    batch.set(newRef, payload);
    await batch.commit();
  } else {
    await setDoc(newRef, payload);
  }

  return newId;
}

/**
 * Updates terms on an unconfirmed `draft` agreement.
 * Once either party confirms, any term change must be created as a new version.
 */
export async function updateAgreementDraftTerms(params: {
  messId: string;
  agreementId: string;
  draft: ValidatedAgreementDraft;
}): Promise<void> {
  await updateDoc(doc(db, 'messes', params.messId, 'agreements', params.agreementId), {
    monthlyRent: params.draft.monthlyRent,
    seatLabel: params.draft.seatLabel,
    advanceAmount: params.draft.advanceAmount,
    mealSystem: params.draft.mealSystem,
    rulesText: params.draft.rulesText,
    noticePeriodDays: params.draft.noticePeriodDays,
    effectiveFrom: params.draft.effectiveFrom,
    changeNote: params.draft.changeNote,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Records manager or member confirmation with a server timestamp.
 * Both parties must confirm for status to become `confirmed`.
 */
export async function confirmAgreementByParty(params: {
  agreement: DigitalAgreement;
  party: 'manager' | 'member';
  actorUid: string;
}): Promise<AgreementStatus> {
  const { agreement, party, actorUid } = params;
  const ref = doc(db, 'messes', agreement.messId, 'agreements', agreement.id);

  if (party === 'manager') {
    const nextStatus = computeAgreementStatusAfterConfirm(
      true,
      agreement.memberConfirmed
    );
    await updateDoc(ref, {
      managerConfirmed: true,
      managerConfirmedBy: actorUid,
      managerConfirmedAt: serverTimestamp(),
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    return nextStatus;
  }

  const nextStatus = computeAgreementStatusAfterConfirm(
    agreement.managerConfirmed,
    true
  );
  await updateDoc(ref, {
    memberConfirmed: true,
    memberConfirmedBy: actorUid,
    memberConfirmedAt: serverTimestamp(),
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });
  return nextStatus;
}
