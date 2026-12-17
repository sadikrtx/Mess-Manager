import type { Timestamp } from 'firebase/firestore';

export type ComplaintCategory =
  | 'water'
  | 'electricity'
  | 'wifi'
  | 'cleaning'
  | 'cooking'
  | 'room'
  | 'other';

export type ComplaintUrgency = 'normal' | 'urgent';
export type ComplaintStatus = 'open' | 'in_progress' | 'resolved';
export type ComplaintAssignType = 'member' | 'external';
export type RepairCostPayer = 'fund' | 'member' | 'landlord';
export type ComplaintNoteKind = 'progress' | 'comment' | 'system';

export interface RepairCostInfo {
  amount: number;
  payer: RepairCostPayer;
  payerMemberId: string | null;
  payerMemberName: string | null;
  fixedCostCreated: boolean;
}

export interface ComplaintTicket {
  id: string;
  messId: string;
  title: string;
  description: string;
  category: ComplaintCategory;
  urgency: ComplaintUrgency;
  status: ComplaintStatus;
  photoUrl: string | null;
  raisedByMemberId: string;
  raisedByUid: string | null;
  raisedByName: string;
  enteredByUid: string;
  enteredForOffline: boolean;
  assignedToType: ComplaintAssignType | null;
  assignedToMemberId: string | null;
  assignedToUid: string | null;
  assignedToName: string | null;
  expectedDate: string | null;
  resolutionNote: string | null;
  resolvedByUid: string | null;
  resolvedByName: string | null;
  resolvedAt?: Timestamp | null;
  raiserConfirmed: boolean;
  raiserConfirmedBy: string | null;
  raiserConfirmedAt?: Timestamp | null;
  repairCost: RepairCostInfo | null;
  linkedFixedCostId: string | null;
  linkedFixedCostMonthKey: string | null;
  linkedFixedCostVoided: boolean;
  linkedFixedCostVoidReason: string | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ComplaintNote {
  id: string;
  messId: string;
  complaintId: string;
  text: string;
  kind: ComplaintNoteKind;
  authorUid: string;
  authorName: string;
  authorRole: 'manager' | 'helper' | 'member';
  createdAt?: Timestamp | null;
}

export const COMPLAINT_CONSTRAINTS = {
  TITLE_MIN: 1,
  TITLE_MAX: 120,
  DESCRIPTION_MAX: 1000,
  NOTE_MAX: 500,
  RESOLUTION_NOTE_MAX: 500,
  ASSIGNEE_NAME_MAX: 100,
  DUPLICATE_WINDOW_DAYS: 7,
  UNCONFIRMED_WARN_DAYS: 3,
} as const;

export const COMPLAINT_CATEGORIES: readonly {
  id: ComplaintCategory;
  bn: string;
  en: string;
}[] = [
  { id: 'water', bn: 'পানি', en: 'Water' },
  { id: 'electricity', bn: 'বিদ্যুৎ', en: 'Electricity' },
  { id: 'wifi', bn: 'WiFi', en: 'WiFi' },
  { id: 'cleaning', bn: 'পরিষ্কার', en: 'Cleaning' },
  { id: 'cooking', bn: 'রান্না', en: 'Cooking' },
  { id: 'room', bn: 'রুম', en: 'Room' },
  { id: 'other', bn: 'অন্যান্য', en: 'Other' },
] as const;

export function getComplaintCategoryLabel(
  category: ComplaintCategory,
  lang: 'bn' | 'en' = 'bn'
): string {
  const found = COMPLAINT_CATEGORIES.find((c) => c.id === category);
  if (!found) return lang === 'en' ? 'Other' : 'অন্যান্য';
  return lang === 'en' ? found.en : found.bn;
}

export function getComplaintUrgencyLabel(
  urgency: ComplaintUrgency,
  lang: 'bn' | 'en' = 'bn'
): string {
  if (urgency === 'urgent') {
    return lang === 'en' ? 'Urgent' : 'জরুরি';
  }
  return lang === 'en' ? 'Normal' : 'সাধারণ';
}

export function getComplaintStatusLabel(
  ticket: Pick<ComplaintTicket, 'status' | 'raiserConfirmed' | 'resolvedAt'>,
  lang: 'bn' | 'en' = 'bn',
  nowMs: number = Date.now()
): string {
  if (ticket.status === 'open') {
    return lang === 'en' ? 'Open' : 'খোলা';
  }
  if (ticket.status === 'in_progress') {
    return lang === 'en' ? 'In progress' : 'চলছে';
  }
  if (isUnconfirmedAfter3Days(ticket, nowMs)) {
    return lang === 'en'
      ? 'Solved (confirm pending)'
      : 'সমাধান হয়েছে (নিশ্চিত বাকি)';
  }
  if (ticket.raiserConfirmed) {
    return lang === 'en' ? 'Solved & confirmed' : 'সমাধান নিশ্চিত';
  }
  return lang === 'en' ? 'Solved' : 'সমাধান হয়েছে';
}

export function isUnconfirmedAfter3Days(
  ticket: Pick<ComplaintTicket, 'status' | 'raiserConfirmed' | 'resolvedAt'>,
  nowMs: number = Date.now()
): boolean {
  if (ticket.status !== 'resolved' || ticket.raiserConfirmed) return false;
  const resolvedMs = ticket.resolvedAt?.toMillis?.() ?? 0;
  if (!resolvedMs) return false;
  const thresholdMs =
    COMPLAINT_CONSTRAINTS.UNCONFIRMED_WARN_DAYS * 24 * 60 * 60 * 1000;
  return nowMs - resolvedMs >= thresholdMs;
}

export function getRepairCostPayerLabel(
  payer: RepairCostPayer,
  memberName?: string | null,
  lang: 'bn' | 'en' = 'bn'
): string {
  if (payer === 'fund') {
    return lang === 'en' ? 'Mess Fund' : 'মেস ফান্ড';
  }
  if (payer === 'landlord') {
    return lang === 'en' ? 'Landlord' : 'বাড়িওয়ালা';
  }
  if (memberName) {
    return lang === 'en'
      ? `${memberName}'s pocket`
      : `${memberName}-এর পকেট`;
  }
  return lang === 'en' ? "Member's pocket" : 'সদস্যের পকেট';
}

function tokenizeTitle(raw: string): string[] {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

/**
 * Duplicate guard: checks open or in-progress complaints of the same category
 * created within the last 7 days with a similar title.
 */
export function findSimilarOpenComplaints(params: {
  tickets: ReadonlyArray<ComplaintTicket>;
  category: ComplaintCategory;
  title: string;
  nowMs?: number;
}): ComplaintTicket[] {
  const { tickets, category, title, nowMs = Date.now() } = params;
  const cleanTitle = title.trim().toLowerCase();
  if (cleanTitle.length < 3) return [];

  const windowMs =
    COMPLAINT_CONSTRAINTS.DUPLICATE_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const inputTokens = new Set(tokenizeTitle(cleanTitle));

  return tickets.filter((t) => {
    if (t.status === 'resolved') return false;
    if (t.category !== category) return false;
    const createdMs = t.createdAt?.toMillis?.() ?? nowMs;
    if (nowMs - createdMs > windowMs) return false;

    const existingTitle = t.title.trim().toLowerCase();
    if (!existingTitle) return false;
    if (
      existingTitle === cleanTitle ||
      existingTitle.includes(cleanTitle) ||
      cleanTitle.includes(existingTitle)
    ) {
      return true;
    }

    if (inputTokens.size === 0) return false;
    const existingTokens = tokenizeTitle(existingTitle);
    let overlap = 0;
    for (const tok of existingTokens) {
      if (inputTokens.has(tok)) overlap += 1;
    }
    const minTokens = Math.min(inputTokens.size, existingTokens.length);
    if (minTokens === 0) return false;
    return overlap >= 2 || (minTokens === 1 && overlap === 1);
  });
}

export function countOpenOrInProgressComplaints(
  tickets: ReadonlyArray<ComplaintTicket>
): number {
  return tickets.filter((t) => t.status === 'open' || t.status === 'in_progress')
    .length;
}

export function getUrgentOpenComplaints(
  tickets: ReadonlyArray<ComplaintTicket>
): ComplaintTicket[] {
  return tickets.filter(
    (t) =>
      t.urgency === 'urgent' &&
      (t.status === 'open' || t.status === 'in_progress')
  );
}
