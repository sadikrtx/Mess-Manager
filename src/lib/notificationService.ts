import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import type {
  AppLanguage,
  NotificationCategory,
  NotificationDisabledAtMap,
  UserNotificationPrefs,
} from './i18n';
import type { MessMember } from './messService';

export type NotificationType =
  | 'notice'
  | 'bazar'
  | 'deposit'
  | 'duty'
  | 'month'
  | 'member'
  | 'meal';

export interface NotificationLink {
  tab: 'home' | 'meal' | 'bazar' | 'hisab' | 'more';
  route?: string | null;
  entryId?: string | null;
  messId?: string | null;
}

export interface UserNotification {
  id: string;
  userId: string;
  messId: string | null;
  type: NotificationType;
  category: NotificationCategory;
  titleKey: string;
  title: string;
  body: string;
  link: NotificationLink;
  read: boolean;
  createdAt?: Timestamp;
  createdAtMs: number;
  actorId: string;
}

export const NOTIFICATION_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

const NOTIFICATION_TITLES: Record<string, { bn: string; en: string }> = {
  notice_new: { bn: 'নতুন নোটিশ', en: 'New notice' },
  notice_platform: { bn: 'Mess Manager টিমের ঘোষণা', en: 'Announcement from Mess Manager' },
  bazar_pending: { bn: 'বাজার অনুমোদন বাকি', en: 'Bazar needs approval' },
  bazar_approved: { bn: 'বাজার অনুমোদিত হয়েছে', en: 'Bazar approved' },
  bazar_rejected: { bn: 'বাজার প্রত্যাখ্যাত হয়েছে', en: 'Bazar rejected' },
  deposit_request: { bn: 'নতুন জমার অনুরোধ', en: 'New deposit request' },
  deposit_confirmed: { bn: 'জমা নিশ্চিত হয়েছে', en: 'Deposit confirmed' },
  deposit_rejected: { bn: 'জমার অনুরোধ প্রত্যাখ্যাত', en: 'Deposit request rejected' },
  meal_guest: { bn: 'গেস্ট মিল যোগ হয়েছে', en: 'Guest meal added' },
  duty_tomorrow_bazar: { bn: 'আগামীকাল আপনার বাজার ডিউটি', en: 'Your bazar duty is tomorrow' },
  duty_tomorrow_cleaning: { bn: 'আগামীকাল আপনার পরিষ্কার ডিউটি', en: 'Your cleaning duty is tomorrow' },
  month_closed: { bn: 'মাসের হিসাব বন্ধ হয়েছে', en: 'Monthly Hisab closed' },
  month_reopened: { bn: 'মাসের হিসাব পুনরায় খোলা হয়েছে', en: 'Monthly Hisab reopened' },
  member_joined: { bn: 'নতুন সদস্য যোগ দিয়েছেন', en: 'New member joined' },
  member_left: { bn: 'সদস্য মেস ছেড়েছেন', en: 'Member left mess' },
  member_claimed: { bn: 'অফলাইন সদস্য যুক্ত হয়েছেন', en: 'Offline member linked' },
};

export function getNotificationDisplayTitle(
  notif: Pick<UserNotification, 'titleKey' | 'title'>,
  lang: AppLanguage
): string {
  const mapped = NOTIFICATION_TITLES[notif.titleKey];
  if (mapped) {
    return lang === 'en' ? mapped.en : mapped.bn;
  }
  return notif.title;
}

/**
 * Pure filter applying:
 * 1. 90-day client visibility window (never hard-deletes others' data)
 * 2. Per-type preference toggle: turning a type OFF stops new notifications of that type
 *    while preserving older ones received while it was ON.
 */
export function shouldShowNotification(
  notif: Pick<UserNotification, 'category' | 'createdAtMs'>,
  prefs: UserNotificationPrefs,
  disabledAt?: NotificationDisabledAtMap,
  nowMs: number = Date.now()
): boolean {
  if (notif.createdAtMs > 0 && nowMs - notif.createdAtMs > NOTIFICATION_RETENTION_MS) {
    return false;
  }
  const enabled = prefs[notif.category] !== false;
  if (!enabled) {
    const cutoff = disabledAt?.[notif.category] ?? 0;
    if (notif.createdAtMs >= cutoff || notif.createdAtMs === 0) {
      return false;
    }
  }
  return true;
}

function mapNotificationDoc(
  docId: string,
  raw: Record<string, unknown>
): UserNotification {
  const createdAt = raw.createdAt as Timestamp | undefined;
  const createdAtMs =
    createdAt && typeof createdAt.toMillis === 'function'
      ? createdAt.toMillis()
      : Date.now();
  const rawLink =
    raw.link && typeof raw.link === 'object'
      ? (raw.link as Record<string, unknown>)
      : {};
  const tabCandidate = String(rawLink.tab ?? 'home');
  const tab: NotificationLink['tab'] =
    tabCandidate === 'meal' ||
    tabCandidate === 'bazar' ||
    tabCandidate === 'hisab' ||
    tabCandidate === 'more'
      ? tabCandidate
      : 'home';

  const typeRaw = String(raw.type ?? 'notice');
  const type: NotificationType =
    typeRaw === 'bazar' ||
    typeRaw === 'deposit' ||
    typeRaw === 'duty' ||
    typeRaw === 'month' ||
    typeRaw === 'member' ||
    typeRaw === 'meal'
      ? typeRaw
      : 'notice';

  const catRaw = String(raw.category ?? 'notice');
  const category: NotificationCategory =
    catRaw === 'bazar' ||
    catRaw === 'deposit' ||
    catRaw === 'duty' ||
    catRaw === 'month'
      ? catRaw
      : 'notice';

  return {
    id: docId,
    userId: String(raw.userId ?? ''),
    messId: typeof raw.messId === 'string' ? raw.messId : null,
    type,
    category,
    titleKey: String(raw.titleKey ?? 'notice_new'),
    title: String(raw.title ?? ''),
    body: String(raw.body ?? ''),
    link: {
      tab,
      route: typeof rawLink.route === 'string' ? rawLink.route : null,
      entryId: typeof rawLink.entryId === 'string' ? rawLink.entryId : null,
      messId: typeof rawLink.messId === 'string' ? rawLink.messId : null,
    },
    read: raw.read === true,
    createdAt,
    createdAtMs,
    actorId: String(raw.actorId ?? ''),
  };
}

export function subscribeUserNotifications(
  uid: string,
  onData: (items: UserNotification[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'notifications'),
    where('userId', '==', uid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapNotificationDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onData(list);
    },
    (err) => {
      console.error('Notifications listener error:', err);
      onData([]);
    }
  );
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (err) {
    console.error('Failed to mark notification read:', err);
  }
}

export async function markAllNotificationsRead(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  try {
    const chunk = ids.slice(0, 400);
    const batch = writeBatch(db);
    for (const id of chunk) {
      batch.update(doc(db, 'notifications', id), { read: true });
    }
    await batch.commit();
  } catch (err) {
    console.error('Failed to mark all notifications read:', err);
  }
}

interface CreateNotificationInput {
  id?: string;
  userId: string;
  messId: string | null;
  type: NotificationType;
  category: NotificationCategory;
  titleKey: string;
  title: string;
  body: string;
  link: NotificationLink;
  actorId: string;
  allowSelf?: boolean;
}

/**
 * Best-effort client-side notification fan-out.
 * Always skips offline members (no uid) and skips actor self-notifications (unless allowSelf for daily duty reminder).
 */
export async function dispatchNotifications(
  inputs: CreateNotificationInput[]
): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const valid = inputs.filter(
    (item) =>
      item.userId &&
      item.actorId &&
      (item.allowSelf === true || item.userId !== item.actorId)
  );
  if (valid.length === 0) return;

  // Deduplicate by target userId + titleKey + entryId
  const seen = new Set<string>();
  const deduped: CreateNotificationInput[] = [];
  for (const item of valid) {
    const key = item.id || `${item.userId}_${item.titleKey}_${item.link.entryId ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }

  for (let i = 0; i < deduped.length; i += 200) {
    const slice = deduped.slice(i, i + 200);
    try {
      const batch = writeBatch(db);
      for (const item of slice) {
        const ref = item.id
          ? doc(db, 'notifications', item.id)
          : doc(collection(db, 'notifications'));
        batch.set(ref, {
          userId: item.userId,
          messId: item.messId,
          type: item.type,
          category: item.category,
          titleKey: item.titleKey.slice(0, 80),
          title: item.title.slice(0, 160),
          body: item.body.slice(0, 400),
          link: {
            tab: item.link.tab,
            route: item.link.route ?? null,
            entryId: item.link.entryId ?? null,
            messId: item.link.messId ?? item.messId ?? null,
          },
          read: false,
          createdAt: serverTimestamp(),
          actorId: item.actorId,
        });
      }
      await batch.commit();
    } catch (err) {
      // Never block primary user flows if a notification write fails
      console.warn('Notification fan-out skipped/failed:', err);
    }
  }
}

function getActiveAppMemberUids(members: MessMember[], excludeUid: string): string[] {
  return members
    .filter((m) => m.status === 'active' && !m.isOffline && m.uid && m.uid !== excludeUid)
    .map((m) => m.uid as string);
}

function getMessManagerUid(members: MessMember[]): string | null {
  const mgr = members.find(
    (m) => m.role === 'manager' && m.status === 'active' && !m.isOffline && m.uid
  );
  return mgr?.uid ?? null;
}

export async function notifyNoticePosted(params: {
  messId: string;
  members: MessMember[];
  actorUid: string;
  noticeTitle: string;
  noticeId?: string;
  isPlatform?: boolean;
}): Promise<void> {
  const recipients = getActiveAppMemberUids(params.members, params.actorUid);
  const titleKey = params.isPlatform ? 'notice_platform' : 'notice_new';
  const title = NOTIFICATION_TITLES[titleKey].bn;
  await dispatchNotifications(
    recipients.map((userId) => ({
      userId,
      messId: params.messId,
      type: 'notice',
      category: 'notice',
      titleKey,
      title,
      body: params.noticeTitle,
      link: {
        tab: 'more',
        route: `/app/notices?mess=${params.messId}`,
        entryId: params.noticeId ?? null,
        messId: params.messId,
      },
      actorId: params.actorUid,
    }))
  );
}

export async function notifyBazarNeedsApproval(params: {
  messId: string;
  members: MessMember[];
  actorUid: string;
  actorName: string;
  amount: number;
  items: string;
  entryId: string;
}): Promise<void> {
  const managerUid = getMessManagerUid(params.members);
  if (!managerUid || managerUid === params.actorUid) return;
  await dispatchNotifications([
    {
      userId: managerUid,
      messId: params.messId,
      type: 'bazar',
      category: 'bazar',
      titleKey: 'bazar_pending',
      title: NOTIFICATION_TITLES.bazar_pending.bn,
      body: `${params.actorName}: ৳${params.amount} — ${params.items}`,
      link: { tab: 'bazar', entryId: params.entryId, messId: params.messId },
      actorId: params.actorUid,
    },
  ]);
}

export async function notifyBazarDecision(params: {
  messId: string;
  recipientUid: string | null | undefined;
  actorUid: string;
  approved: boolean;
  amount: number;
  items: string;
  entryId: string;
}): Promise<void> {
  if (!params.recipientUid || params.recipientUid === params.actorUid) return;
  const titleKey = params.approved ? 'bazar_approved' : 'bazar_rejected';
  await dispatchNotifications([
    {
      userId: params.recipientUid,
      messId: params.messId,
      type: 'bazar',
      category: 'bazar',
      titleKey,
      title: NOTIFICATION_TITLES[titleKey].bn,
      body: `৳${params.amount} — ${params.items}`,
      link: { tab: 'bazar', entryId: params.entryId, messId: params.messId },
      actorId: params.actorUid,
    },
  ]);
}

export async function notifyDepositRequestSubmitted(params: {
  messId: string;
  members: MessMember[];
  actorUid: string;
  actorName: string;
  amount: number;
  method: string;
  requestId: string;
}): Promise<void> {
  const managerUid = getMessManagerUid(params.members);
  if (!managerUid || managerUid === params.actorUid) return;
  await dispatchNotifications([
    {
      userId: managerUid,
      messId: params.messId,
      type: 'deposit',
      category: 'deposit',
      titleKey: 'deposit_request',
      title: NOTIFICATION_TITLES.deposit_request.bn,
      body: `${params.actorName} ৳${params.amount} (${params.method}) জমা জানিয়েছেন`,
      link: {
        tab: 'more',
        route: `/app/deposits?mess=${params.messId}`,
        entryId: params.requestId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
}

export async function notifyDepositDecision(params: {
  messId: string;
  recipientUid: string | null | undefined;
  actorUid: string;
  confirmed: boolean;
  amount: number;
  method: string;
  entryId: string;
}): Promise<void> {
  if (!params.recipientUid || params.recipientUid === params.actorUid) return;
  const titleKey = params.confirmed ? 'deposit_confirmed' : 'deposit_rejected';
  await dispatchNotifications([
    {
      userId: params.recipientUid,
      messId: params.messId,
      type: 'deposit',
      category: 'deposit',
      titleKey,
      title: NOTIFICATION_TITLES[titleKey].bn,
      body: `৳${params.amount} (${params.method})`,
      link: {
        tab: 'more',
        route: `/app/deposits?mess=${params.messId}`,
        entryId: params.entryId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
}

export async function notifyGuestMealAdded(params: {
  messId: string;
  recipientUid: string | null | undefined;
  actorUid: string;
  dateYMD: string;
  guestCount: number;
}): Promise<void> {
  if (!params.recipientUid || params.recipientUid === params.actorUid) return;
  await dispatchNotifications([
    {
      userId: params.recipientUid,
      messId: params.messId,
      type: 'meal',
      category: 'month',
      titleKey: 'meal_guest',
      title: NOTIFICATION_TITLES.meal_guest.bn,
      body: `${params.dateYMD} তারিখে +${params.guestCount} গেস্ট মিল যোগ হয়েছে`,
      link: { tab: 'meal', messId: params.messId },
      actorId: params.actorUid,
    },
  ]);
}

export async function notifyTomorrowDuty(params: {
  messId: string;
  recipientUid: string | null | undefined;
  actorUid: string;
  dutyType: 'bazar' | 'cleaning';
  tomorrowYMD: string;
  messName: string;
  allowSelf?: boolean;
}): Promise<void> {
  if (!params.recipientUid) return;
  if (!params.allowSelf && params.recipientUid === params.actorUid) return;

  const titleKey =
    params.dutyType === 'bazar' ? 'duty_tomorrow_bazar' : 'duty_tomorrow_cleaning';
  const deterministicId = `duty_${params.messId}_${params.tomorrowYMD}_${params.dutyType}_${params.recipientUid}`.slice(
    0,
    120
  );

  try {
    await setDoc(doc(db, 'notifications', deterministicId), {
      userId: params.recipientUid,
      messId: params.messId,
      type: 'duty',
      category: 'duty',
      titleKey,
      title: NOTIFICATION_TITLES[titleKey].bn,
      body: `${params.messName} · ${params.tomorrowYMD}`,
      link: {
        tab: 'more',
        route: `/app/duty?mess=${params.messId}`,
        entryId: null,
        messId: params.messId,
      },
      read: false,
      createdAt: serverTimestamp(),
      actorId: params.actorUid,
    });
  } catch (err) {
    // Expected if doc already exists (update blocked by rules for another user) or offline
    console.debug('Tomorrow duty notification skipped:', err);
  }
}

export async function notifyMonthStatusChanged(params: {
  messId: string;
  members: MessMember[];
  actorUid: string;
  monthLabel: string;
  closed: boolean;
}): Promise<void> {
  const recipients = getActiveAppMemberUids(params.members, params.actorUid);
  const titleKey = params.closed ? 'month_closed' : 'month_reopened';
  await dispatchNotifications(
    recipients.map((userId) => ({
      userId,
      messId: params.messId,
      type: 'month',
      category: 'month',
      titleKey,
      title: NOTIFICATION_TITLES[titleKey].bn,
      body: params.closed
        ? `${params.monthLabel} মাসের হিসাব বন্ধ করা হয়েছে`
        : `${params.monthLabel} মাসের হিসাব পুনরায় খোলা হয়েছে`,
      link: { tab: 'hisab', messId: params.messId },
      actorId: params.actorUid,
    }))
  );
}

export async function notifyManagerMemberEvent(params: {
  messId: string;
  managerUid: string | null;
  actorUid: string;
  memberName: string;
  event: 'joined' | 'left' | 'claimed';
}): Promise<void> {
  if (!params.managerUid || params.managerUid === params.actorUid) return;
  const titleKey =
    params.event === 'joined'
      ? 'member_joined'
      : params.event === 'left'
        ? 'member_left'
        : 'member_claimed';
  const body =
    params.event === 'joined'
      ? `${params.memberName} মেসে যোগ দিয়েছেন`
      : params.event === 'left'
        ? `${params.memberName} মেস ছেড়ে গেছেন`
        : `${params.memberName} অফলাইন রেকর্ড অ্যাকাউন্টের সাথে যুক্ত করেছেন`;

  await dispatchNotifications([
    {
      userId: params.managerUid,
      messId: params.messId,
      type: 'member',
      category: 'notice',
      titleKey,
      title: NOTIFICATION_TITLES[titleKey].bn,
      body,
      link: {
        tab: 'more',
        route: `/app/members?mess=${params.messId}`,
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
}
