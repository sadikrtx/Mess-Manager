import {
  collection,
  deleteDoc,
  doc,
  getDocs,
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
  | 'meal'
  | 'chat'
  | 'poll'
  | 'meeting'
  | 'settlement'
  | 'complaint'
  | 'tolet';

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
  meal_manager_changed: { bn: 'ম্যানেজার আপনার মিল বদলেছেন', en: 'Manager updated your meal' },
  meal_manager_range: { bn: 'ম্যানেজার আপনার মিল তালিকা বদলেছেন', en: 'Manager updated your meals' },
  bazar_added_for_member: { bn: 'আপনার নামে বাজার যোগ হয়েছে', en: 'Bazar added in your name' },
  deposit_added: { bn: 'আপনার জমা যোগ হয়েছে', en: 'Deposit recorded' },
  fixed_share_assigned: { bn: 'নতুন ফিক্সড খরচে আপনার ভাগ', en: 'New fixed cost share' },
  bazar_booking_assigned: { bn: 'আপনাকে বাজারের দায়িত্ব দেওয়া হয়েছে', en: 'Bazar assigned to you' },
  bazar_booking_cancelled: { bn: 'বাজার বুকিং বাতিল হয়েছে', en: 'Bazar booking cancelled' },
  bazar_swap_requested: { bn: 'বাজার বদলের অনুরোধ', en: 'Bazar swap request' },
  bazar_swap_accepted: { bn: 'বাজার বদল গৃহীত হয়েছে', en: 'Bazar swap accepted' },
  bazar_swap_rejected: { bn: 'বাজার বদল প্রত্যাখ্যাত হয়েছে', en: 'Bazar swap declined' },
  bazar_reminder_eve: { bn: 'আগামীকাল আপনার বাজার', en: 'Your bazar is tomorrow' },
  bazar_reminder_morning: { bn: 'আজ আপনার বাজার', en: 'Your bazar is today' },
  bazar_reminder_manager_tomorrow: { bn: 'আগামীকালের বাজার বুকিং', en: "Tomorrow's bazar booking" },
  bazar_unbooked_tomorrow: { bn: 'আগামীকালের বাজার খালি', en: "Tomorrow's bazar is unbooked" },
  bazar_manual_reminder: { bn: 'বাজার রিমাইন্ডার', en: 'Bazar reminder' },
  bazar_member_nudge: { bn: 'আগামীকালের বাজার নিয়ে অনুরোধ', en: "Tomorrow's bazar needs booking" },
  meal_req_new: { bn: 'নতুন মিল অনুরোধ', en: 'New meal request' },
  meal_req_approved: { bn: 'মিল অনুরোধ অনুমোদিত হয়েছে', en: 'Meal request approved' },
  meal_req_rejected: { bn: 'মিল অনুরোধ বাতিল হয়েছে', en: 'Meal request rejected' },
  meal_req_expired: { bn: 'মিল অনুরোধের মেয়াদ শেষ', en: 'Meal request expired' },
  meal_survey_new: { bn: 'আজ কার কত মিল', en: 'Daily meal survey' },
  meal_survey_reminder: { bn: 'মিল জানানোর রিমাইন্ডার', en: 'Meal survey reminder' },
  chat_mention: { bn: 'চ্যাটে আপনাকে মেনশন করা হয়েছে', en: 'Mentioned you in chat' },
  poll_created: { bn: 'নতুন ভোট শুরু হয়েছে', en: 'New poll started' },
  poll_deadline_3h: { bn: 'ভোটের সময় শেষ হতে ৩ ঘণ্টা বাকি', en: '3 hours left to vote' },
  poll_result: { bn: 'ভোটের ফলাফল প্রকাশিত', en: 'Poll result published' },
  election_handover_offer: { bn: 'আপনি ম্যানেজার নির্বাচিত হয়েছেন', en: 'You won the manager election' },
  election_runnerup_offer: { bn: 'ম্যানেজার হওয়ার আমন্ত্রণ', en: 'Invitation to be Mess Manager' },
  direct_transfer_offer: { bn: 'ম্যানেজার দায়িত্ব হস্তান্তর', en: 'Manager handover request' },
  handover_declined: { bn: 'ম্যানেজার দায়িত্ব প্রত্যাখ্যাত', en: 'Manager handover declined' },
  manager_changed: { bn: 'নতুন ম্যানেজার দায়িত্ব নিয়েছেন', en: 'New Mess Manager appointed' },
  helper_assigned: { bn: 'আপনাকে সহ-ম্যানেজার করা হয়েছে', en: 'You were assigned Co-Manager' },
  helper_removed: { bn: 'সহ-ম্যানেজার দায়িত্ব সরানো হয়েছে', en: 'Co-Manager role removed' },
  meeting_created: { bn: 'নতুন মিটিং ডাকা হয়েছে', en: 'New meeting scheduled' },
  meeting_updated: { bn: 'মিটিংয়ের সময়/তথ্য বদলেছে', en: 'Meeting schedule updated' },
  meeting_cancelled: { bn: 'মিটিং বাতিল হয়েছে', en: 'Meeting cancelled' },
  meeting_reminder_1d: { bn: 'আগামীকাল মেস মিটিং', en: 'Meeting tomorrow' },
  meeting_reminder_1h: { bn: '১ ঘণ্টা পর মেস মিটিং', en: 'Meeting in 1 hour' },
  meeting_manual_reminder: { bn: 'মিটিং রিমাইন্ডার', en: 'Meeting reminder' },
  meeting_minutes_published: { bn: 'মিটিংয়ের সিদ্ধান্ত প্রকাশিত', en: 'Meeting minutes published' },
  settlement_pending: { bn: 'হিসাব মেটানোর অনুরোধ', en: 'Settlement confirmation needed' },
  settlement_confirmed: { bn: 'হিসাব মেটানো নিশ্চিত হয়েছে', en: 'Settlement confirmed' },
  settlement_rejected: { bn: 'হিসাব মেটানো বাতিল হয়েছে', en: 'Settlement declined' },
  due_reminder: { bn: 'বাকি পরিশোধের রিমাইন্ডার', en: 'Due payment reminder' },
  due_reminder_auto: { bn: 'বাকি পরিশোধের রিমাইন্ডার', en: 'Due payment reminder' },
  plan_change_request: { bn: 'প্ল্যান বদলের অনুরোধ', en: 'Meal plan change request' },
  plan_updated: { bn: 'আপনার নিয়মিত মিল প্ল্যান বদলেছে', en: 'Your standing meal plan changed' },
  plan_approved: { bn: 'প্ল্যান বদল অনুমোদিত হয়েছে', en: 'Meal plan change approved' },
  plan_rejected: { bn: 'প্ল্যান বদল বাতিল হয়েছে', en: 'Meal plan change rejected' },
  leave_request: { bn: 'ছুটির অনুরোধ', en: 'Leave request' },
  leave_approved: { bn: 'ছুটি অনুমোদিত হয়েছে', en: 'Leave approved' },
  leave_rejected: { bn: 'ছুটি বাতিল হয়েছে', en: 'Leave rejected' },
  leave_cancelled: { bn: 'ছুটি বাতিল হয়েছে', en: 'Leave cancelled' },
  fine_added: { bn: 'জরিমানা যোগ হয়েছে', en: 'Fine added' },
  fine_waived: { bn: 'জরিমানা মাফ করা হয়েছে', en: 'Fine waived' },
  fine_dispute: { bn: 'জরিমানা নিয়ে আপত্তি', en: 'Fine disputed' },
  fine_comment: { bn: 'জরিমানায় মন্তব্য', en: 'Fine comment' },
  low_fund_alert: { bn: 'ফান্ডে টাকা কমে গেছে', en: 'Mess fund is running low' },
  budget_cap_80: { bn: 'বাজেটের 80% খরচ হয়ে গেছে', en: '80% of bazar budget used' },
  budget_cap_100: { bn: 'বাজেট শেষ হয়ে গেছে', en: 'Bazar budget fully used' },
  menu_updated: { bn: 'সাপ্তাহিক মেনু আপডেট হয়েছে', en: 'Weekly menu updated' },
  special_meal_scheduled: { bn: 'বিশেষ খাবারের মেনু সেট হয়েছে', en: 'Special meal scheduled' },
  low_stock_alert: { bn: 'রান্নাঘরের মজুদ কমে গেছে', en: 'Kitchen stock is low' },
  complaint_raised: { bn: 'নতুন অভিযোগ জমা হয়েছে', en: 'New complaint raised' },
  complaint_in_progress: { bn: 'অভিযোগের কাজ চলছে', en: 'Complaint in progress' },
  complaint_resolved: { bn: 'অভিযোগ সমাধান হয়েছে', en: 'Complaint resolved' },
  complaint_assigned: { bn: 'অভিযোগের দায়িত্ব দেওয়া হয়েছে', en: 'Complaint assigned to you' },
  advance_recorded: { bn: 'অগ্রিম জামানত যুক্ত হয়েছে', en: 'Advance deposit recorded' },
  advance_refunded: { bn: 'অগ্রিম জামানত ফেরত দেওয়া হয়েছে', en: 'Advance deposit refunded' },
  exit_settled: { bn: 'মেস ছাড়ার চূড়ান্ত হিসাব তৈরি হয়েছে', en: 'Exit settlement confirmed' },
  exit_undone: { bn: 'মেস ছাড়ার হিসাব বাতিল করা হয়েছে', en: 'Exit settlement undone' },
  tolet_enquiry_new: { bn: 'সিট/রুম নিয়ে নতুন জিজ্ঞাসা', en: 'New seat/room enquiry' },
  tolet_enquiry_accepted: { bn: 'আপনার জিজ্ঞাসা গৃহীত হয়েছে', en: 'Your enquiry was accepted' },
  tolet_enquiry_declined: { bn: 'জিজ্ঞাসা বন্ধ / প্রত্যাখ্যাত হয়েছে', en: 'Enquiry closed / declined' },
  tolet_enquiry_withdrawn: { bn: 'জিজ্ঞাসা প্রত্যাহার করা হয়েছে', en: 'Enquiry withdrawn' },
  tolet_enquiry_reply: { bn: 'সিট জিজ্ঞাসায় নতুন মেসেজ', en: 'New message on seat enquiry' },
  tolet_contact_shared: { bn: 'ঠিকানা ও ফোন নম্বর শেয়ার করা হয়েছে', en: 'Address & phone shared' },
  tolet_join_offered: { bn: 'মেসে যোগদানের অনুমতি দেওয়া হয়েছে', en: 'Join permission granted' },
  tolet_expired_paused: { bn: 'সিট পোস্টের মেয়াদ শেষ হয়েছে', en: 'To-Let post expired & paused' },
  tolet_post_hidden_admin: { bn: 'আপনার সিট পোস্ট লুকানো হয়েছে', en: 'Your To-Let post was hidden' },
  tolet_post_removed_admin: { bn: 'আপনার সিট পোস্ট সরানো হয়েছে', en: 'Your To-Let post was removed' },
  tolet_seat_match: { bn: 'আপনার পছন্দের সাথে মিলেছে নতুন সিট', en: 'New seat matched your preference' },
  feed_warning: { bn: 'ফিড নীতিমালা সতর্কবার্তা', en: 'Feed policy warning' },
  feed_post_hidden_admin: { bn: 'আপনার ফিড পোস্ট লুকানো হয়েছে', en: 'Your feed post was hidden' },
  feed_post_removed_admin: { bn: 'আপনার ফিড পোস্ট সরানো হয়েছে', en: 'Your feed post was removed' },
  feed_user_banned: { bn: 'ফিডে পোস্ট/মন্তব্য সাময়িক বন্ধ', en: 'Feed posting restricted' },
  feed_user_unbanned: { bn: 'ফিড ব্যবহার পুনরায় চালু হয়েছে', en: 'Feed access restored' },
  expense_comment_new: { bn: 'খরচের এন্ট্রিতে নতুন মন্তব্য', en: 'New comment on expense' },
  expense_comment_reply: { bn: 'আপনার মন্তব্যে উত্তর এসেছে', en: 'Reply to your comment' },
  emergency_help_alert: { bn: 'জরুরি সাহায্য প্রয়োজন!', en: 'Emergency help requested!' },
  emergency_help_resolved: { bn: 'জরুরি সাহায্য সমাধান হয়েছে', en: 'Emergency alert resolved' },
  sick_leave_meal_off: { bn: 'সদস্য আজ অসুস্থ — মিল বন্ধ', en: 'Member sick today — meals off' },
};

export function getNotificationDisplayTitle(
  notif: Pick<UserNotification, 'titleKey' | 'title'>,
  lang: AppLanguage
): string {
  const mapped = NOTIFICATION_TITLES[notif.titleKey];
  if (notif.titleKey === 'notice_platform') {
    const raw = notif.title?.trim();
    if (raw && raw !== mapped?.bn && raw !== mapped?.en) {
      return raw;
    }
  }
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
    typeRaw === 'meal' ||
    typeRaw === 'chat' ||
    typeRaw === 'poll' ||
    typeRaw === 'meeting' ||
    typeRaw === 'settlement' ||
    typeRaw === 'complaint' ||
    typeRaw === 'tolet'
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

function getActiveAppMemberUids(
  members: ReadonlyArray<MessMember>,
  excludeUid: string
): string[] {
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

export async function notifySettlementEvent(params: {
  messId: string;
  settlementId: string;
  recipientUid: string;
  actorUid: string;
  titleKey: 'settlement_pending' | 'settlement_confirmed' | 'settlement_rejected';
  body: string;
  monthKey: string;
  routeTab?: 'hisab' | 'home';
}): Promise<void> {
  if (!params.recipientUid || params.recipientUid === params.actorUid) return;
  const route = `/app/settle-up?mess=${params.messId}&month=${encodeURIComponent(params.monthKey)}`;
  await dispatchNotifications([
    {
      userId: params.recipientUid,
      messId: params.messId,
      type: 'settlement',
      category: 'deposit',
      titleKey: params.titleKey,
      title: NOTIFICATION_TITLES[params.titleKey].bn,
      body: params.body.slice(0, 380),
      link: {
        tab: params.routeTab ?? 'hisab',
        route,
        entryId: params.settlementId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
}

export async function notifyDueReminder(params: {
  messId: string;
  recipientUid: string;
  actorUid: string;
  monthKey: string;
  body: string;
  isAuto?: boolean;
}): Promise<void> {
  if (!params.recipientUid || params.recipientUid === params.actorUid) return;
  const titleKey = params.isAuto ? 'due_reminder_auto' : 'due_reminder';
  await dispatchNotifications([
    {
      userId: params.recipientUid,
      messId: params.messId,
      type: 'settlement',
      category: 'month',
      titleKey,
      title: NOTIFICATION_TITLES[titleKey].bn,
      body: params.body.slice(0, 380),
      link: {
        tab: 'hisab',
        route: `/app/settle-up?mess=${params.messId}&month=${encodeURIComponent(params.monthKey)}`,
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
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

export async function notifyManagerMealChanged(params: {
  messId: string;
  recipientUid: string | null | undefined;
  actorUid: string;
  dateLabel: string;
  mealName: string;
  turnedOn: boolean;
  entryId?: string | null;
}): Promise<void> {
  if (!params.recipientUid || params.recipientUid === params.actorUid) return;
  await dispatchNotifications([
    {
      userId: params.recipientUid,
      messId: params.messId,
      type: 'meal',
      category: 'month',
      titleKey: 'meal_manager_changed',
      title: NOTIFICATION_TITLES.meal_manager_changed.bn,
      body: `ম্যানেজার আপনার ${params.dateLabel} ${params.mealName} মিল ${params.turnedOn ? 'চালু' : 'বন্ধ'} করেছেন।`,
      link: {
        tab: 'meal',
        route: `/app/my?mess=${params.messId}#meals`,
        entryId: params.entryId ?? null,
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
}

export async function notifyManagerMealRangeChanged(params: {
  messId: string;
  recipientUid: string | null | undefined;
  actorUid: string;
  fromLabel: string;
  toLabel: string;
  dayCount: number;
  turnedOn: boolean;
}): Promise<void> {
  if (!params.recipientUid || params.recipientUid === params.actorUid || params.dayCount <= 0) {
    return;
  }
  await dispatchNotifications([
    {
      userId: params.recipientUid,
      messId: params.messId,
      type: 'meal',
      category: 'month',
      titleKey: 'meal_manager_range',
      title: NOTIFICATION_TITLES.meal_manager_range.bn,
      body: `ম্যানেজার ${params.fromLabel} থেকে ${params.toLabel} আপনার মিল ${params.turnedOn ? 'চালু' : 'বন্ধ'} করেছেন (${params.dayCount} দিন)।`,
      link: {
        tab: 'meal',
        route: `/app/my?mess=${params.messId}#meals`,
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
}

export async function notifyManagerBazarAddedForMember(params: {
  messId: string;
  recipientUid: string | null | undefined;
  actorUid: string;
  amount: number;
  items: string;
  entryId?: string | null;
}): Promise<void> {
  if (!params.recipientUid || params.recipientUid === params.actorUid) return;
  const cleanItems = params.items.trim();
  const shortItems =
    cleanItems.length > 42 ? `${cleanItems.slice(0, 42)}…` : cleanItems;
  await dispatchNotifications([
    {
      userId: params.recipientUid,
      messId: params.messId,
      type: 'bazar',
      category: 'bazar',
      titleKey: 'bazar_added_for_member',
      title: NOTIFICATION_TITLES.bazar_added_for_member.bn,
      body: shortItems
        ? `আপনার নামে বাজার যোগ হয়েছে: ৳${params.amount} (${shortItems}).`
        : `আপনার নামে বাজার যোগ হয়েছে: ৳${params.amount}।`,
      link: {
        tab: 'bazar',
        route: `/app/my?mess=${params.messId}#bazar`,
        entryId: params.entryId ?? null,
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
}

export async function notifyManagerDepositAdded(params: {
  messId: string;
  recipientUid: string | null | undefined;
  actorUid: string;
  amount: number;
  method?: string;
  entryId?: string | null;
}): Promise<void> {
  if (!params.recipientUid || params.recipientUid === params.actorUid) return;
  await dispatchNotifications([
    {
      userId: params.recipientUid,
      messId: params.messId,
      type: 'deposit',
      category: 'deposit',
      titleKey: 'deposit_added',
      title: NOTIFICATION_TITLES.deposit_added.bn,
      body: params.method
        ? `আপনার জমা যোগ হয়েছে: ৳${params.amount} (${params.method})।`
        : `আপনার জমা যোগ হয়েছে: ৳${params.amount}।`,
      link: {
        tab: 'more',
        route: `/app/my?mess=${params.messId}#deposits`,
        entryId: params.entryId ?? null,
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
}

export async function notifyFixedCostSharesAssigned(params: {
  messId: string;
  membersById: ReadonlyMap<string, MessMember>;
  actorUid: string;
  categoryLabel: string;
  shares: ReadonlyArray<{ memberId: string; share: number }>;
  entryId?: string | null;
}): Promise<void> {
  const inputs: CreateNotificationInput[] = [];
  for (const s of params.shares) {
    if (!(s.share > 0)) continue;
    const member = params.membersById.get(s.memberId);
    if (!member || member.status !== 'active' || member.isOffline || !member.uid) {
      continue;
    }
    if (member.uid === params.actorUid) continue;
    inputs.push({
      userId: member.uid,
      messId: params.messId,
      type: 'month',
      category: 'month',
      titleKey: 'fixed_share_assigned',
      title: NOTIFICATION_TITLES.fixed_share_assigned.bn,
      body: `নতুন ফিক্সড খরচে আপনার ভাগ: ৳${Math.round(s.share)} (${params.categoryLabel}).`,
      link: {
        tab: 'hisab',
        route: `/app/my?mess=${params.messId}#hisab`,
        entryId: params.entryId ?? null,
        messId: params.messId,
      },
      actorId: params.actorUid,
    });
  }
  if (inputs.length > 0) {
    await dispatchNotifications(inputs);
  }
}

export async function notifyBazarBookingAssigned(params: {
  messId: string;
  recipientUid: string | null | undefined;
  actorUid: string;
  dateYMD: string;
  dateLabel: string;
  bookingId: string;
  messName: string;
}): Promise<void> {
  if (!params.recipientUid || params.recipientUid === params.actorUid) return;
  await dispatchNotifications([
    {
      userId: params.recipientUid,
      messId: params.messId,
      type: 'bazar',
      category: 'bazar',
      titleKey: 'bazar_booking_assigned',
      title: NOTIFICATION_TITLES.bazar_booking_assigned.bn,
      body: `${params.messName} · ${params.dateLabel} তারিখে আপনাকে বাজার বুকিং দেওয়া হয়েছে।`,
      link: {
        tab: 'bazar',
        route: `/app/bazar-booking?mess=${params.messId}&date=${params.dateYMD}`,
        entryId: params.bookingId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
}

export async function notifyBazarBookingCancelled(params: {
  messId: string;
  recipientUid: string | null | undefined;
  actorUid: string;
  dateYMD: string;
  dateLabel: string;
  bookingId: string;
  messName: string;
}): Promise<void> {
  if (!params.recipientUid || params.recipientUid === params.actorUid) return;
  await dispatchNotifications([
    {
      userId: params.recipientUid,
      messId: params.messId,
      type: 'bazar',
      category: 'bazar',
      titleKey: 'bazar_booking_cancelled',
      title: NOTIFICATION_TITLES.bazar_booking_cancelled.bn,
      body: `${params.messName} · ${params.dateLabel} তারিখের বাজার বুকিং বাতিল করা হয়েছে।`,
      link: {
        tab: 'bazar',
        route: `/app/bazar-booking?mess=${params.messId}&date=${params.dateYMD}`,
        entryId: params.bookingId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
}

export async function notifyBazarSwapEvent(params: {
  messId: string;
  recipientUid: string | null | undefined;
  actorUid: string;
  actorName: string;
  event: 'requested' | 'accepted' | 'rejected';
  fromDate: string;
  toDate: string;
  swapId: string;
}): Promise<void> {
  if (!params.recipientUid || params.recipientUid === params.actorUid) return;
  const titleKey =
    params.event === 'requested'
      ? 'bazar_swap_requested'
      : params.event === 'accepted'
        ? 'bazar_swap_accepted'
        : 'bazar_swap_rejected';
  const body =
    params.event === 'requested'
      ? `${params.actorName} ${params.fromDate}-এর বদলে ${params.toDate}-এর বাজার বদল করতে চান।`
      : params.event === 'accepted'
        ? `${params.actorName} আপনার বাজার বদলের অনুরোধ (${params.fromDate} ↔ ${params.toDate}) গ্রহণ করেছেন।`
        : `${params.actorName} আপনার বাজার বদলের অনুরোধ (${params.fromDate} ↔ ${params.toDate}) ফিরিয়ে দিয়েছেন।`;

  await dispatchNotifications([
    {
      userId: params.recipientUid,
      messId: params.messId,
      type: 'bazar',
      category: 'bazar',
      titleKey,
      title: NOTIFICATION_TITLES[titleKey].bn,
      body,
      link: {
        tab: 'bazar',
        route: `/app/bazar-booking?mess=${params.messId}&tab=swaps`,
        entryId: params.swapId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
}

export async function notifyManualBazarReminder(params: {
  messId: string;
  recipientUid: string;
  actorUid: string;
  messName: string;
  dateYMD: string;
  dateLabel: string;
  bookingId: string;
  note?: string | null;
}): Promise<void> {
  if (!params.recipientUid || params.recipientUid === params.actorUid) return;
  const noteSuffix = params.note ? ` (${params.note})` : '';
  await dispatchNotifications([
    {
      userId: params.recipientUid,
      messId: params.messId,
      type: 'bazar',
      category: 'bazar',
      titleKey: 'bazar_manual_reminder',
      title: NOTIFICATION_TITLES.bazar_manual_reminder.bn,
      body: `${params.messName} · ম্যানেজার মনে করিয়ে দিয়েছেন: ${params.dateLabel} আপনার বাজার${noteSuffix}।`,
      link: {
        tab: 'bazar',
        route: `/app/bazar-booking?mess=${params.messId}&date=${params.dateYMD}`,
        entryId: params.bookingId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
}

export async function notifyManagerUnbookedNudge(params: {
  messId: string;
  members: MessMember[];
  actorUid: string;
  actorName: string;
  tomorrowYMD: string;
  tomorrowLabel: string;
  messName: string;
}): Promise<void> {
  const managerUid = getMessManagerUid(params.members);
  if (!managerUid || managerUid === params.actorUid) return;
  await dispatchNotifications([
    {
      userId: managerUid,
      messId: params.messId,
      type: 'bazar',
      category: 'bazar',
      titleKey: 'bazar_member_nudge',
      title: NOTIFICATION_TITLES.bazar_member_nudge.bn,
      body: `${params.messName} · ${params.actorName} জানিয়েছেন আগামীকাল (${params.tomorrowLabel}) বাজার খালি আছে।`,
      link: {
        tab: 'bazar',
        route: `/app/bazar-booking?mess=${params.messId}&date=${params.tomorrowYMD}`,
        entryId: null,
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
}

export async function dispatchScheduledBazarReminder(params: {
  id: string;
  userId: string;
  actorUid: string;
  messId: string;
  titleKey:
    | 'bazar_reminder_eve'
    | 'bazar_reminder_morning'
    | 'bazar_reminder_manager_tomorrow'
    | 'bazar_unbooked_tomorrow';
  titleBn: string;
  bodyBn: string;
  dateYMD: string;
  bookingId: string | null;
}): Promise<boolean> {
  if (!params.userId || !params.actorUid) return false;
  try {
    await setDoc(doc(db, 'notifications', params.id), {
      userId: params.userId,
      messId: params.messId,
      type: 'bazar',
      category: 'bazar',
      titleKey: params.titleKey,
      title: params.titleBn,
      body: params.bodyBn.slice(0, 400),
      link: {
        tab: 'bazar',
        route: `/app/bazar-booking?mess=${params.messId}&date=${params.dateYMD}`,
        entryId: params.bookingId,
        messId: params.messId,
      },
      read: false,
      createdAt: serverTimestamp(),
      actorId: params.actorUid,
    });
    return true;
  } catch (err) {
    // Expected when deterministic doc already exists or offline
    console.debug('Scheduled bazar reminder skipped:', err);
    return false;
  }
}

export async function cancelBookingReminderNotifications(params: {
  uid: string;
  bookingId: string;
  dateYMD: string;
}): Promise<void> {
  if (!params.uid || !params.bookingId) return;
  const candidateIds = [
    `bkrem_${params.bookingId}_eve_${params.dateYMD}`.slice(0, 120),
    `bkrem_${params.bookingId}_morn_${params.dateYMD}`.slice(0, 120),
  ];
  await Promise.all(
    candidateIds.map((id) =>
      deleteDoc(doc(db, 'notifications', id)).catch(() => {
        // Ignore if doc does not exist or belongs to another user
      })
    )
  );
}

export async function notifyMealRequestSubmitted(params: {
  messId: string;
  members: MessMember[];
  actorUid: string;
  actorName: string;
  targetMemberName: string;
  summaryText: string;
  requestId: string;
}): Promise<void> {
  const managerUid = getMessManagerUid(params.members);
  if (!managerUid || managerUid === params.actorUid) return;
  const bodyPrefix =
    params.actorName === params.targetMemberName
      ? params.actorName
      : `${params.actorName} (${params.targetMemberName})`;
  await dispatchNotifications([
    {
      userId: managerUid,
      messId: params.messId,
      type: 'meal',
      category: 'month',
      titleKey: 'meal_req_new',
      title: NOTIFICATION_TITLES.meal_req_new.bn,
      body: `${bodyPrefix}: ${params.summaryText}`,
      link: {
        tab: 'meal',
        route: `/app/meal?mess=${params.messId}&view=requests`,
        entryId: params.requestId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
}

export async function notifyMealRequestDecision(params: {
  messId: string;
  recipientUids: ReadonlyArray<string | null | undefined>;
  actorUid: string;
  approved: boolean;
  summaryText: string;
  requestId: string | null;
}): Promise<void> {
  const titleKey = params.approved ? 'meal_req_approved' : 'meal_req_rejected';
  const uniqueRecipients = Array.from(
    new Set(
      params.recipientUids.filter(
        (u): u is string => Boolean(u) && u !== params.actorUid
      )
    )
  );
  if (uniqueRecipients.length === 0) return;

  await dispatchNotifications(
    uniqueRecipients.map((userId) => ({
      userId,
      messId: params.messId,
      type: 'meal',
      category: 'month',
      titleKey,
      title: NOTIFICATION_TITLES[titleKey].bn,
      body: params.summaryText,
      link: {
        tab: 'meal',
        route: `/app/meal?mess=${params.messId}&view=requests`,
        entryId: params.requestId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    }))
  );
}

export async function notifyMealRequestExpired(params: {
  messId: string;
  recipientUid: string | null | undefined;
  actorUid: string;
  summaryText: string;
  requestId: string;
}): Promise<void> {
  if (!params.recipientUid) return;
  await dispatchNotifications([
    {
      userId: params.recipientUid,
      messId: params.messId,
      type: 'meal',
      category: 'month',
      titleKey: 'meal_req_expired',
      title: NOTIFICATION_TITLES.meal_req_expired.bn,
      body: params.summaryText,
      link: {
        tab: 'meal',
        route: `/app/meal?mess=${params.messId}&view=requests`,
        entryId: params.requestId,
        messId: params.messId,
      },
      actorId: params.actorUid,
      allowSelf: true,
    },
  ]);
}

export async function notifyMealSurveyStarted(params: {
  messId: string;
  messName: string;
  dateYMD: string;
  dateLabel: string;
  members: MessMember[];
  actorUid: string;
  autoTriggered: boolean;
}): Promise<void> {
  const recipients = params.members
    .filter(
      (m) =>
        m.status === 'active' &&
        !m.isOffline &&
        Boolean(m.uid) &&
        (params.autoTriggered || m.uid !== params.actorUid)
    )
    .map((m) => m.uid as string);

  if (recipients.length === 0) return;

  await Promise.all(
    recipients.map((userId) => {
      const deterministicId = `msurvey_${params.messId}_${params.dateYMD}_${userId}`.slice(
        0,
        120
      );
      return setDoc(doc(db, 'notifications', deterministicId), {
        userId,
        messId: params.messId,
        type: 'meal',
        category: 'month',
        titleKey: 'meal_survey_new',
        title: NOTIFICATION_TITLES.meal_survey_new.bn,
        body: `${params.messName} · ${params.dateLabel}-এর মিল জানান।`,
        link: {
          tab: 'meal',
          route: `/app/meal?mess=${params.messId}&view=survey`,
          entryId: params.dateYMD,
          messId: params.messId,
        },
        read: false,
        createdAt: serverTimestamp(),
        actorId: params.actorUid,
      }).catch(() => {
        // Ignore if deterministic notification already exists or offline
      });
    })
  );
}

export async function notifyMealSurveyReminder(params: {
  messId: string;
  messName: string;
  dateYMD: string;
  dateLabel: string;
  notRepliedMembers: MessMember[];
  actorUid: string;
}): Promise<void> {
  const recipients = params.notRepliedMembers
    .filter(
      (m) =>
        m.status === 'active' &&
        !m.isOffline &&
        Boolean(m.uid) &&
        m.uid !== params.actorUid
    )
    .map((m) => m.uid as string);

  if (recipients.length === 0) return;

  await dispatchNotifications(
    recipients.map((userId) => ({
      userId,
      messId: params.messId,
      type: 'meal',
      category: 'month',
      titleKey: 'meal_survey_reminder',
      title: NOTIFICATION_TITLES.meal_survey_reminder.bn,
      body: `${params.messName} · ${params.dateLabel}-এর মিল এখনো জানাননি।`,
      link: {
        tab: 'meal',
        route: `/app/meal?mess=${params.messId}&view=survey`,
        entryId: params.dateYMD,
        messId: params.messId,
      },
      actorId: params.actorUid,
    }))
  );
}

export async function cancelSurveyReminderNotifications(params: {
  messId: string;
  dateYMD: string;
  uid: string;
}): Promise<void> {
  if (!params.uid || !params.messId || !params.dateYMD) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  try {
    const snap = await getDocs(
      query(
        collection(db, 'notifications'),
        where('userId', '==', params.uid),
        limit(100)
      )
    );
    const matchingDocs = snap.docs.filter((d) => {
      const data = d.data() as Record<string, unknown>;
      if (data.read === true) return false;
      if (data.messId !== params.messId) return false;
      const titleKey = String(data.titleKey ?? '');
      if (titleKey !== 'meal_survey_new' && titleKey !== 'meal_survey_reminder') {
        return false;
      }
      const link =
        data.link && typeof data.link === 'object'
          ? (data.link as Record<string, unknown>)
          : {};
      return link.entryId === params.dateYMD;
    });
    if (matchingDocs.length === 0) return;
    const batch = writeBatch(db);
    for (const d of matchingDocs) {
      batch.update(d.ref, { read: true });
    }
    await batch.commit();
  } catch (err) {
    console.debug('Survey reminder cleanup skipped:', err);
  }
}

export async function notifyChatMentions(params: {
  messId: string;
  messName: string;
  messageId: string;
  actorUid: string;
  actorName: string;
  text: string;
  mentionedUids: ReadonlyArray<string>;
  members: ReadonlyArray<MessMember>;
}): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (!params.messId || !params.messageId || !params.actorUid) return;

  const activeAppUids = new Set(
    params.members
      .filter((m) => m.status === 'active' && !m.isOffline && Boolean(m.uid))
      .map((m) => m.uid as string)
  );

  const recipients = Array.from(new Set(params.mentionedUids)).filter(
    (uid) => uid && uid !== params.actorUid && activeAppUids.has(uid)
  );
  if (recipients.length === 0) return;

  const snippet = params.text.replace(/\s+/g, ' ').trim().slice(0, 140);
  const body = snippet
    ? `${params.messName} · ${params.actorName}: ${snippet}`.slice(0, 380)
    : `${params.messName} · ${params.actorName} আপনাকে মেনশন করেছেন`;

  await Promise.all(
    recipients.map((userId) => {
      const cleanMess = params.messId.slice(0, 30);
      const cleanMsg = params.messageId.slice(0, 36);
      const cleanUser = userId.slice(0, 36);
      const docId = `chatm_${cleanMess}_${cleanMsg}_${cleanUser}`;
      return setDoc(doc(db, 'notifications', docId), {
        userId,
        messId: params.messId,
        type: 'chat',
        category: 'notice',
        titleKey: 'chat_mention',
        title: NOTIFICATION_TITLES.chat_mention.bn,
        body,
        link: {
          tab: 'more',
          route: `/app/chat?mess=${params.messId}&msg=${params.messageId}`,
          entryId: params.messageId,
          messId: params.messId,
        },
        read: false,
        createdAt: serverTimestamp(),
        actorId: params.actorUid,
      }).catch(() => {
        // Ignore if already exists or transient offline failure
      });
    })
  );
}

export async function notifyPollCreated(params: {
  messId: string;
  messName: string;
  pollId: string;
  question: string;
  isElection: boolean;
  actorUid: string;
  members: ReadonlyArray<MessMember>;
}): Promise<void> {
  const recipients = params.members
    .filter(
      (m) =>
        m.status === 'active' &&
        !m.isOffline &&
        Boolean(m.uid) &&
        m.uid !== params.actorUid
    )
    .map((m) => m.uid as string);

  if (recipients.length === 0) return;

  const prefix = params.isElection ? 'ম্যানেজার নির্বাচন' : 'নতুন ভোট';
  const body = `${params.messName} · ${prefix}: ${params.question}`.slice(0, 380);

  await dispatchNotifications(
    recipients.map((userId) => ({
      userId,
      messId: params.messId,
      type: 'poll',
      category: 'notice',
      titleKey: 'poll_created',
      title: NOTIFICATION_TITLES.poll_created.bn,
      body,
      link: {
        tab: 'more',
        route: `/app/polls?mess=${params.messId}&poll=${params.pollId}`,
        entryId: params.pollId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    }))
  );
}

export async function notifyPollDeadlineReminder(params: {
  messId: string;
  messName: string;
  pollId: string;
  question: string;
  nonVoterUids: ReadonlyArray<string>;
  actorUid: string;
  deterministicAuto3h?: boolean;
}): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const cleanPollId = params.pollId.slice(0, 36);
  const recipients = Array.from(new Set(params.nonVoterUids)).filter(Boolean);
  if (recipients.length === 0) return;

  const body = `${params.messName} · "${params.question.slice(0, 140)}" — এখনো ভোট দেননি।`.slice(
    0,
    380
  );

  if (params.deterministicAuto3h) {
    await Promise.all(
      recipients.map((userId) => {
        const docId = `pollrem3h_${cleanPollId}_${userId.slice(0, 48)}`;
        return setDoc(doc(db, 'notifications', docId), {
          userId,
          messId: params.messId,
          type: 'poll',
          category: 'notice',
          titleKey: 'poll_deadline_3h',
          title: NOTIFICATION_TITLES.poll_deadline_3h.bn,
          body,
          link: {
            tab: 'more',
            route: `/app/polls?mess=${params.messId}&poll=${params.pollId}`,
            entryId: params.pollId,
            messId: params.messId,
          },
          read: false,
          createdAt: serverTimestamp(),
          actorId: params.actorUid,
        }).catch(() => {});
      })
    );
    return;
  }

  await dispatchNotifications(
    recipients.map((userId) => ({
      userId,
      messId: params.messId,
      type: 'poll',
      category: 'notice',
      titleKey: 'poll_deadline_3h',
      title: NOTIFICATION_TITLES.poll_deadline_3h.bn,
      body,
      allowSelf: true,
      link: {
        tab: 'more',
        route: `/app/polls?mess=${params.messId}&poll=${params.pollId}`,
        entryId: params.pollId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    }))
  );
}

export async function notifyPollResultPublished(params: {
  messId: string;
  messName: string;
  pollId: string;
  question: string;
  resultSummary: string;
  actorUid: string;
  members: ReadonlyArray<MessMember>;
}): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const recipients = params.members
    .filter((m) => m.status === 'active' && !m.isOffline && Boolean(m.uid))
    .map((m) => m.uid as string);

  if (recipients.length === 0) return;

  const body = `${params.messName} · ${params.question.slice(0, 120)} — ${params.resultSummary}`.slice(
    0,
    380
  );
  const cleanPollId = params.pollId.slice(0, 36);

  await Promise.all(
    recipients.map((userId) => {
      const docId = `pollres_${cleanPollId}_${userId.slice(0, 48)}`;
      return setDoc(doc(db, 'notifications', docId), {
        userId,
        messId: params.messId,
        type: 'poll',
        category: 'notice',
        titleKey: 'poll_result',
        title: NOTIFICATION_TITLES.poll_result.bn,
        body,
        link: {
          tab: 'more',
          route: `/app/polls?mess=${params.messId}&poll=${params.pollId}`,
          entryId: params.pollId,
          messId: params.messId,
        },
        read: false,
        createdAt: serverTimestamp(),
        actorId: params.actorUid,
      }).catch(() => {});
    })
  );
}

export async function notifyHandoverOffer(params: {
  messId: string;
  messName: string;
  toUid: string;
  actorUid: string;
  kind: 'election' | 'runnerup' | 'direct';
  effectiveFrom: string | null;
}): Promise<void> {
  const titleKey =
    params.kind === 'election'
      ? 'election_handover_offer'
      : params.kind === 'runnerup'
        ? 'election_runnerup_offer'
        : 'direct_transfer_offer';
  const schedulePart = params.effectiveFrom
    ? ` (${params.effectiveFrom} থেকে কার্যকর)`
    : '';
  const body =
    params.kind === 'election'
      ? `${params.messName} · ভোটে আপনি জয়ী হয়েছেন${schedulePart}। গ্রহণ করতে ট্যাপ করুন।`
      : `${params.messName} · আপনাকে মেস ম্যানেজার করার অনুরোধ পাঠানো হয়েছে${schedulePart}।`;

  await dispatchNotifications([
    {
      userId: params.toUid,
      messId: params.messId,
      type: 'poll',
      category: 'notice',
      titleKey,
      title: NOTIFICATION_TITLES[titleKey].bn,
      body: body.slice(0, 380),
      link: {
        tab: 'more',
        route: `/app/polls?mess=${params.messId}`,
        entryId: 'active',
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
}

export async function notifyHandoverDeclined(params: {
  messId: string;
  messName: string;
  managerUid: string;
  declinerUid: string;
  declinerName: string;
}): Promise<void> {
  await dispatchNotifications([
    {
      userId: params.managerUid,
      messId: params.messId,
      type: 'poll',
      category: 'notice',
      titleKey: 'handover_declined',
      title: NOTIFICATION_TITLES.handover_declined.bn,
      body: `${params.messName} · ${params.declinerName} ম্যানেজার দায়িত্ব গ্রহণ করেননি।`,
      link: {
        tab: 'more',
        route: `/app/polls?mess=${params.messId}`,
        entryId: 'active',
        messId: params.messId,
      },
      actorId: params.declinerUid,
    },
  ]);
}

export async function notifyManagerChanged(params: {
  messId: string;
  messName: string;
  newManagerUid: string;
  newManagerName: string;
  actorUid: string;
  members: ReadonlyArray<MessMember>;
}): Promise<void> {
  const recipients = params.members
    .filter((m) => m.status === 'active' && !m.isOffline && Boolean(m.uid))
    .map((m) => m.uid as string);
  if (recipients.length === 0) return;

  await dispatchNotifications(
    recipients.map((userId) => ({
      userId,
      messId: params.messId,
      type: 'member',
      category: 'notice',
      titleKey: 'manager_changed',
      title: NOTIFICATION_TITLES.manager_changed.bn,
      body: `${params.messName} · ${params.newManagerName} এখন নতুন মেস ম্যানেজার।`,
      allowSelf: true,
      link: {
        tab: 'home',
        route: `/app?mess=${params.messId}`,
        entryId: params.newManagerUid,
        messId: params.messId,
      },
      actorId: params.actorUid,
    }))
  );
}

export async function notifyHelperStatusChanged(params: {
  messId: string;
  messName: string;
  targetUid: string;
  actorUid: string;
  assigned: boolean;
}): Promise<void> {
  const titleKey = params.assigned ? 'helper_assigned' : 'helper_removed';
  await dispatchNotifications([
    {
      userId: params.targetUid,
      messId: params.messId,
      type: 'member',
      category: 'notice',
      titleKey,
      title: NOTIFICATION_TITLES[titleKey].bn,
      body: params.assigned
        ? `${params.messName} · আপনি এখন সহ-ম্যানেজার হিসেবে বাজার, জমা, মিল ও নোটিশে সাহায্য করতে পারবেন।`
        : `${params.messName} · আপনার সহ-ম্যানেজার দায়িত্ব সরানো হয়েছে।`,
      link: {
        tab: 'home',
        route: `/app?mess=${params.messId}`,
        entryId: params.targetUid,
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
}

function resolveInviteeRecipients(
  inviteeIds: ReadonlyArray<string>,
  members: ReadonlyArray<MessMember>
): string[] {
  const activeUids = new Set(
    members
      .filter((m) => m.status === 'active' && !m.isOffline && Boolean(m.uid))
      .map((m) => m.uid as string)
  );
  return inviteeIds.filter((uid) => activeUids.has(uid));
}

export async function notifyMeetingCreated(params: {
  messId: string;
  messName: string;
  meetingId: string;
  title: string;
  dateTimeLabel: string;
  recurringCount?: number;
  actorUid: string;
  inviteeIds: ReadonlyArray<string>;
  members: ReadonlyArray<MessMember>;
}): Promise<void> {
  const recipients = resolveInviteeRecipients(params.inviteeIds, params.members).filter(
    (uid) => uid !== params.actorUid
  );
  if (recipients.length === 0) return;
  const repeatSuffix =
    params.recurringCount && params.recurringCount > 1
      ? ` (মোট ${params.recurringCount}টি সিরিজ মিটিং)`
      : '';
  const body = `${params.messName} · "${params.title.slice(0, 90)}" — ${params.dateTimeLabel}${repeatSuffix}`.slice(
    0,
    380
  );

  await dispatchNotifications(
    recipients.map((userId) => ({
      userId,
      messId: params.messId,
      type: 'meeting',
      category: 'notice',
      titleKey: 'meeting_created',
      title: NOTIFICATION_TITLES.meeting_created.bn,
      body,
      link: {
        tab: 'more',
        route: `/app/meetings?mess=${params.messId}&meeting=${params.meetingId}`,
        entryId: params.meetingId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    }))
  );
}

export async function notifyMeetingUpdatedOrCancelled(params: {
  messId: string;
  messName: string;
  meetingId: string;
  title: string;
  dateTimeLabel: string;
  kind: 'updated' | 'cancelled';
  reason?: string | null;
  seriesCount?: number;
  actorUid: string;
  inviteeIds: ReadonlyArray<string>;
  members: ReadonlyArray<MessMember>;
}): Promise<void> {
  const recipients = resolveInviteeRecipients(params.inviteeIds, params.members).filter(
    (uid) => uid !== params.actorUid
  );
  if (recipients.length === 0) return;

  const titleKey = params.kind === 'cancelled' ? 'meeting_cancelled' : 'meeting_updated';
  const seriesPart =
    params.seriesCount && params.seriesCount > 1
      ? ` (${params.seriesCount}টি মিটিং)`
      : '';
  const reasonPart =
    params.kind === 'cancelled' && params.reason
      ? ` · কারণ: ${params.reason}`
      : '';
  const body =
    params.kind === 'cancelled'
      ? `${params.messName} · "${params.title.slice(0, 80)}" (${params.dateTimeLabel}) বাতিল হয়েছে${seriesPart}${reasonPart}`.slice(
          0,
          380
        )
      : `${params.messName} · "${params.title.slice(0, 80)}" — নতুন সময়: ${params.dateTimeLabel}${seriesPart}`.slice(
          0,
          380
        );

  await dispatchNotifications(
    recipients.map((userId) => ({
      userId,
      messId: params.messId,
      type: 'meeting',
      category: 'notice',
      titleKey,
      title: NOTIFICATION_TITLES[titleKey].bn,
      body,
      link: {
        tab: 'more',
        route: `/app/meetings?mess=${params.messId}&meeting=${params.meetingId}`,
        entryId: params.meetingId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    }))
  );
}

export async function notifyMeetingReminder(params: {
  messId: string;
  messName: string;
  meetingId: string;
  title: string;
  dateTimeLabel: string;
  kind: '1d' | '1h' | 'manual';
  actorUid: string;
  inviteeIds: ReadonlyArray<string>;
  members: ReadonlyArray<MessMember>;
}): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const activeInvitees = resolveInviteeRecipients(params.inviteeIds, params.members);
  const recipients =
    params.kind === 'manual'
      ? activeInvitees.filter((uid) => uid !== params.actorUid)
      : activeInvitees;
  if (recipients.length === 0) return;

  const titleKey =
    params.kind === '1d'
      ? 'meeting_reminder_1d'
      : params.kind === '1h'
        ? 'meeting_reminder_1h'
        : 'meeting_manual_reminder';
  const body = `${params.messName} · "${params.title.slice(0, 90)}" — ${params.dateTimeLabel}`.slice(
    0,
    380
  );

  if (params.kind === '1d' || params.kind === '1h') {
    const cleanMtgId = params.meetingId.slice(0, 36);
    const prefix = params.kind === '1d' ? 'mtg1d' : 'mtg1h';
    await Promise.all(
      recipients.map((userId) => {
        const docId = `${prefix}_${cleanMtgId}_${userId.slice(0, 48)}`;
        return setDoc(doc(db, 'notifications', docId), {
          userId,
          messId: params.messId,
          type: 'meeting',
          category: 'notice',
          titleKey,
          title: NOTIFICATION_TITLES[titleKey].bn,
          body,
          link: {
            tab: 'more',
            route: `/app/meetings?mess=${params.messId}&meeting=${params.meetingId}`,
            entryId: params.meetingId,
            messId: params.messId,
          },
          read: false,
          createdAt: serverTimestamp(),
          actorId: params.actorUid,
        }).catch(() => {});
      })
    );
    return;
  }

  await dispatchNotifications(
    recipients.map((userId) => ({
      userId,
      messId: params.messId,
      type: 'meeting',
      category: 'notice',
      titleKey,
      title: NOTIFICATION_TITLES[titleKey].bn,
      body,
      link: {
        tab: 'more',
        route: `/app/meetings?mess=${params.messId}&meeting=${params.meetingId}`,
        entryId: params.meetingId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    }))
  );
}

export async function notifyMeetingMinutesPublished(params: {
  messId: string;
  messName: string;
  meetingId: string;
  title: string;
  decisionCount: number;
  actionCount: number;
  actorUid: string;
  inviteeIds: ReadonlyArray<string>;
  members: ReadonlyArray<MessMember>;
}): Promise<void> {
  const recipients = resolveInviteeRecipients(params.inviteeIds, params.members).filter(
    (uid) => uid !== params.actorUid
  );
  if (recipients.length === 0) return;

  const body = `${params.messName} · "${params.title.slice(0, 90)}" — ${params.decisionCount}টি সিদ্ধান্ত ও ${params.actionCount}টি করণীয় প্রকাশিত হয়েছে।`.slice(
    0,
    380
  );

  await dispatchNotifications(
    recipients.map((userId) => ({
      userId,
      messId: params.messId,
      type: 'meeting',
      category: 'notice',
      titleKey: 'meeting_minutes_published',
      title: NOTIFICATION_TITLES.meeting_minutes_published.bn,
      body,
      link: {
        tab: 'more',
        route: `/app/meetings?mess=${params.messId}&meeting=${params.meetingId}`,
        entryId: params.meetingId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    }))
  );
}





/**
 * Prompt 24: manager-only finance alert (low fund / budget cap), sent to the
 * manager themself once per crossing — the persisted alert state on the mess
 * doc is what prevents repeats. In-app only; no push claim.
 */
export async function notifyFinanceAlert(params: {
  messId: string;
  managerUid: string;
  kind: 'low_fund' | 'cap_80' | 'cap_100';
  body: string;
}): Promise<void> {
  const titleKey =
    params.kind === 'low_fund'
      ? 'low_fund_alert'
      : params.kind === 'cap_80'
        ? 'budget_cap_80'
        : 'budget_cap_100';
  await dispatchNotifications([
    {
      userId: params.managerUid,
      messId: params.messId,
      type: 'deposit',
      category: 'deposit',
      titleKey,
      title: NOTIFICATION_TITLES[titleKey].bn,
      body: params.body.slice(0, 380),
      link: {
        tab: 'hisab',
        route: `/app/deposits?mess=${params.messId}`,
        entryId: titleKey,
        messId: params.messId,
      },
      actorId: params.managerUid,
      allowSelf: true,
    },
  ]);
}

export async function notifyMenuUpdated(params: {
  messId: string;
  messName: string;
  actorUid: string;
  members: ReadonlyArray<MessMember>;
}): Promise<void> {
  const recipients = getActiveAppMemberUids(params.members, params.actorUid);
  if (recipients.length === 0) return;

  const body = `${params.messName} · নতুন সাপ্তাহিক খাবার তালিকা প্রকাশ করা হয়েছে।`.slice(
    0,
    380
  );

  await dispatchNotifications(
    recipients.map((userId) => ({
      userId,
      messId: params.messId,
      type: 'meal',
      category: 'notice',
      titleKey: 'menu_updated',
      title: NOTIFICATION_TITLES.menu_updated.bn,
      body,
      link: {
        tab: 'meal',
        route: `/app/menu?mess=${params.messId}`,
        messId: params.messId,
      },
      actorId: params.actorUid,
    }))
  );
}

export async function notifySpecialMealScheduled(params: {
  messId: string;
  messName: string;
  date: string;
  dishSummary: string;
  actorUid: string;
  members: ReadonlyArray<MessMember>;
}): Promise<void> {
  const recipients = getActiveAppMemberUids(params.members, params.actorUid);
  if (recipients.length === 0) return;

  const body = `${params.messName} · ${params.date} — ${params.dishSummary}`.slice(0, 380);

  await dispatchNotifications(
    recipients.map((userId) => ({
      userId,
      messId: params.messId,
      type: 'meal',
      category: 'notice',
      titleKey: 'special_meal_scheduled',
      title: NOTIFICATION_TITLES.special_meal_scheduled.bn,
      body,
      link: {
        tab: 'meal',
        route: `/app/menu?mess=${params.messId}`,
        entryId: params.date,
        messId: params.messId,
      },
      actorId: params.actorUid,
    }))
  );
}

export async function notifyLowStockAlert(params: {
  messId: string;
  messName: string;
  itemId: string;
  itemName: string;
  quantityText: string;
  actorUid: string;
  members: ReadonlyArray<MessMember>;
}): Promise<void> {
  const managerUids = params.members
    .filter((m) => m.status === 'active' && m.role === 'manager' && !m.isOffline && m.uid)
    .map((m) => m.uid as string);
  if (managerUids.length === 0) return;

  const body = `${params.messName} · ${params.itemName} কমে এখন ${params.quantityText} আছে — বাজার তালিকায় দেখুন।`.slice(
    0,
    380
  );

  await dispatchNotifications(
    managerUids.map((userId) => ({
      userId,
      messId: params.messId,
      type: 'bazar',
      category: 'bazar',
      titleKey: 'low_stock_alert',
      title: NOTIFICATION_TITLES.low_stock_alert.bn,
      body,
      link: {
        tab: 'more',
        route: `/app/inventory?mess=${params.messId}`,
        entryId: params.itemId,
        messId: params.messId,
      },
      actorId: params.actorUid,
      allowSelf: true,
    }))
  );
}

export async function notifyComplaintRaised(params: {
  messId: string;
  messName: string;
  complaintId: string;
  title: string;
  urgency: 'normal' | 'urgent';
  raiserName: string;
  actorUid: string;
  members: ReadonlyArray<MessMember>;
}): Promise<void> {
  const managerUid = getMessManagerUid([...params.members]);
  if (!managerUid || managerUid === params.actorUid) return;

  const urgentPrefix = params.urgency === 'urgent' ? '[জরুরি] ' : '';
  const body = `${params.messName} · ${urgentPrefix}${params.raiserName}: "${params.title.slice(0, 90)}"`.slice(
    0,
    380
  );

  await dispatchNotifications([
    {
      userId: managerUid,
      messId: params.messId,
      type: 'complaint',
      category: 'notice',
      titleKey: 'complaint_raised',
      title: NOTIFICATION_TITLES.complaint_raised.bn,
      body,
      link: {
        tab: 'more',
        route: `/app/complaints?mess=${params.messId}&ticket=${params.complaintId}`,
        entryId: params.complaintId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    },
  ]);
}

export async function notifyComplaintStatusOrAssignee(params: {
  messId: string;
  messName: string;
  complaintId: string;
  title: string;
  status: 'open' | 'in_progress' | 'resolved';
  statusChanged: boolean;
  assignedChanged: boolean;
  raiserUid: string | null | undefined;
  assigneeUid: string | null | undefined;
  actorUid: string;
}): Promise<void> {
  const recipients = Array.from(
    new Set(
      [params.raiserUid, params.assigneeUid].filter(
        (uid): uid is string => Boolean(uid) && uid !== params.actorUid
      )
    )
  );
  if (recipients.length === 0) return;

  const titleKey =
    params.status === 'resolved'
      ? 'complaint_resolved'
      : params.status === 'in_progress'
        ? 'complaint_in_progress'
        : 'complaint_assigned';

  const shortTitle = params.title.slice(0, 90);
  const body =
    params.status === 'resolved'
      ? `${params.messName} · "${shortTitle}" সমাধান হিসেবে চিহ্নিত হয়েছে — অনুগ্রহ করে যাচাই করুন।`
      : params.status === 'in_progress'
        ? `${params.messName} · "${shortTitle}"-এর কাজ চলছে।`
        : `${params.messName} · "${shortTitle}" আপনাকে দায়িত্ব দেওয়া হয়েছে।`;

  await dispatchNotifications(
    recipients.map((userId) => ({
      userId,
      messId: params.messId,
      type: 'complaint',
      category: 'notice',
      titleKey:
        !params.statusChanged && params.assignedChanged && userId === params.assigneeUid
          ? 'complaint_assigned'
          : titleKey,
      title:
        !params.statusChanged && params.assignedChanged && userId === params.assigneeUid
          ? NOTIFICATION_TITLES.complaint_assigned.bn
          : NOTIFICATION_TITLES[titleKey].bn,
      body: body.slice(0, 380),
      link: {
        tab: 'more',
        route: `/app/complaints?mess=${params.messId}&ticket=${params.complaintId}`,
        entryId: params.complaintId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    }))
  );
}

export type ToLetNotificationKey =
  | 'tolet_enquiry_new'
  | 'tolet_enquiry_accepted'
  | 'tolet_enquiry_declined'
  | 'tolet_enquiry_withdrawn'
  | 'tolet_enquiry_reply'
  | 'tolet_contact_shared'
  | 'tolet_join_offered'
  | 'tolet_expired_paused'
  | 'tolet_post_hidden_admin'
  | 'tolet_post_removed_admin'
  | 'feed_warning'
  | 'feed_post_hidden_admin'
  | 'feed_post_removed_admin'
  | 'feed_user_banned'
  | 'feed_user_unbanned';

export async function notifyToLetEvent(params: {
  recipientUid: string;
  actorUid: string;
  messId: string | null;
  titleKey: ToLetNotificationKey;
  body: string;
  entryId: string;
  route: string;
  allowSelf?: boolean;
}): Promise<void> {
  if (!params.recipientUid || !params.actorUid) return;
  const title = NOTIFICATION_TITLES[params.titleKey]?.bn ?? 'সিট/রুম আপডেট';
  await dispatchNotifications([
    {
      userId: params.recipientUid,
      messId: params.messId,
      type: 'tolet',
      category: 'notice',
      titleKey: params.titleKey,
      title,
      body: params.body.slice(0, 380),
      link: {
        tab: 'more',
        route: params.route,
        entryId: params.entryId,
        messId: params.messId,
      },
      actorId: params.actorUid,
      allowSelf: params.allowSelf === true,
    },
  ]);
}

export async function notifyExpenseComment(params: {
  messId: string;
  members: ReadonlyArray<MessMember>;
  entryType: 'bazar' | 'deposit' | 'fixed';
  entryId: string;
  entryLabel: string;
  entryCreatorUid?: string | null;
  parentAuthorUid?: string | null;
  actorUid: string;
  actorName: string;
  commentPreview: string;
}): Promise<void> {
  if (!params.messId || !params.actorUid) return;
  const recipients = new Set<string>();
  if (params.entryCreatorUid) recipients.add(params.entryCreatorUid);
  if (params.parentAuthorUid) recipients.add(params.parentAuthorUid);
  for (const m of params.members) {
    if (m.role === 'manager' && m.status !== 'left' && !m.isOffline && m.uid) {
      recipients.add(m.uid);
    }
  }
  recipients.delete(params.actorUid);
  if (recipients.size === 0) return;

  const isReply = Boolean(params.parentAuthorUid);
  const titleKey = isReply ? 'expense_comment_reply' : 'expense_comment_new';
  const type: NotificationType =
    params.entryType === 'bazar'
      ? 'bazar'
      : params.entryType === 'deposit'
        ? 'deposit'
        : 'notice';
  const category: NotificationCategory =
    params.entryType === 'bazar'
      ? 'bazar'
      : params.entryType === 'deposit'
        ? 'deposit'
        : 'notice';
  const tab: NotificationLink['tab'] =
    params.entryType === 'bazar' ? 'bazar' : 'hisab';
  const preview = params.commentPreview.trim().slice(0, 140);
  const label = params.entryLabel.trim().slice(0, 80);
  const body = `${params.actorName} (${label}): ${preview}`;

  await dispatchNotifications(
    Array.from(recipients).map((userId) => ({
      userId,
      messId: params.messId,
      type,
      category,
      titleKey:
        isReply && userId === params.parentAuthorUid
          ? 'expense_comment_reply'
          : 'expense_comment_new',
      title:
        isReply && userId === params.parentAuthorUid
          ? NOTIFICATION_TITLES.expense_comment_reply.bn
          : NOTIFICATION_TITLES[titleKey].bn,
      body: body.slice(0, 380),
      link: {
        tab,
        entryId: params.entryId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    }))
  );
}

export async function notifyEmergencyHelpTriggered(params: {
  messId: string;
  alertId: string;
  actorUid: string;
  actorName: string;
  note: string;
  members: ReadonlyArray<MessMember>;
}): Promise<void> {
  if (!params.messId || !params.actorUid) return;
  const recipients = new Set<string>();
  for (const m of params.members) {
    if (m.status !== 'left' && !m.isOffline && m.uid && m.uid !== params.actorUid) {
      recipients.add(m.uid);
    }
  }
  if (recipients.size === 0) return;

  const noteText = params.note.trim();
  const body = noteText
    ? `${params.actorName}: ${noteText}`.slice(0, 380)
    : `${params.actorName} জরুরি সাহায্য চেয়েছেন। এখনই যোগাযোগ করুন।`;

  await dispatchNotifications(
    Array.from(recipients).map((userId) => ({
      userId,
      messId: params.messId,
      type: 'notice',
      category: 'notice',
      titleKey: 'emergency_help_alert',
      title: NOTIFICATION_TITLES.emergency_help_alert.bn,
      body,
      link: {
        tab: 'more',
        route: `/app/emergency?mess=${params.messId}`,
        entryId: params.alertId,
        messId: params.messId,
      },
      actorId: params.actorUid,
    }))
  );
}

export async function notifyEmergencyHelpResolved(params: {
  messId: string;
  alertId: string;
  senderUid: string;
  managerUid: string;
  managerName: string;
  resolvedNote?: string;
}): Promise<void> {
  if (!params.messId || !params.senderUid || params.senderUid === params.managerUid) return;
  const note = (params.resolvedNote ?? '').trim();
  const body = note
    ? `${params.managerName}: ${note}`.slice(0, 380)
    : `${params.managerName} আপনার জরুরি সতর্কবার্তা সমাধান হিসেবে চিহ্নিত করেছেন।`;

  await dispatchNotifications([
    {
      userId: params.senderUid,
      messId: params.messId,
      type: 'notice',
      category: 'notice',
      titleKey: 'emergency_help_resolved',
      title: NOTIFICATION_TITLES.emergency_help_resolved.bn,
      body,
      link: {
        tab: 'more',
        route: `/app/emergency?mess=${params.messId}`,
        entryId: params.alertId,
        messId: params.messId,
      },
      actorId: params.managerUid,
    },
  ]);
}

export async function notifySickLeaveMealOff(params: {
  messId: string;
  actorUid: string;
  actorName: string;
  dateYMD: string;
  turnedOffLabel: string;
  lockedLabel?: string;
  members: ReadonlyArray<MessMember>;
}): Promise<void> {
  if (!params.messId || !params.actorUid) return;
  const managers = new Set<string>();
  for (const m of params.members) {
    if (m.role === 'manager' && m.status !== 'left' && !m.isOffline && m.uid && m.uid !== params.actorUid) {
      managers.add(m.uid);
    }
  }
  if (managers.size === 0) return;

  const extra = params.lockedLabel ? ` (লকড: ${params.lockedLabel})` : '';
  const body = `${params.actorName} আজ (${params.dateYMD}) অসুস্থ। বন্ধ করা হয়েছে: ${params.turnedOffLabel}${extra}`.slice(
    0,
    380
  );

  await dispatchNotifications(
    Array.from(managers).map((userId) => ({
      userId,
      messId: params.messId,
      type: 'meal',
      category: 'notice',
      titleKey: 'sick_leave_meal_off',
      title: NOTIFICATION_TITLES.sick_leave_meal_off.bn,
      body,
      link: {
        tab: 'meal',
        route: `/app/meal?mess=${params.messId}`,
        messId: params.messId,
      },
      actorId: params.actorUid,
    }))
  );
}


