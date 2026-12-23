import type { Timestamp } from 'firebase/firestore';
import {
  formatDisplayDate,
  formatShortDayMonth,
  getBanglaWeekday,
  getBanglaWeekdayShort,
  getWeekdayIndex,
  isValidHHMM,
  isValidYMD,
  parseYMDParts,
} from './dateUtils';

export type AppLanguage = 'bn' | 'en';
export type AppLang = AppLanguage;
export type AppTheme = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';
export type NotificationCategory = 'notice' | 'bazar' | 'deposit' | 'duty' | 'month';

export interface UserNotificationPrefs {
  notice: boolean;
  bazar: boolean;
  deposit: boolean;
  duty: boolean;
  month: boolean;
}

export type NotificationDisabledAtMap = Partial<Record<NotificationCategory, number>>;

export interface UserSettings {
  language: AppLanguage;
  theme: AppTheme;
  notifications: UserNotificationPrefs;
  notificationDisabledAt?: NotificationDisabledAtMap;
}

export interface FcmTokenRecord {
  token: string;
  device: string;
  updatedAt: number;
}

export const DEFAULT_NOTIFICATION_PREFS: UserNotificationPrefs = {
  notice: true,
  bazar: true,
  deposit: true,
  duty: true,
  month: true,
};

export const NEW_USER_DEFAULT_SETTINGS: UserSettings = {
  language: 'bn',
  theme: 'system',
  notifications: { ...DEFAULT_NOTIFICATION_PREFS },
};

export const EXISTING_USER_DEFAULT_SETTINGS: UserSettings = {
  language: 'bn',
  theme: 'light',
  notifications: { ...DEFAULT_NOTIFICATION_PREFS },
};

const EN_WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

const EN_WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const EN_SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/**
 * Formats a YYYY-MM-DD date header according to language:
 * - Bangla: "বুধবার, 16 Dec 2026" (unchanged from Prompts 1–11)
 * - English: "Wed, 16 Dec"
 */
export function formatDateHeaderLocalized(
  ymd: string | null | undefined,
  lang: AppLanguage
): string {
  if (!isValidYMD(ymd)) return '';
  if (lang === 'en') {
    const { month, day } = parseYMDParts(ymd);
    const wd = EN_WEEKDAYS_SHORT[getWeekdayIndex(ymd)];
    return `${wd}, ${day} ${EN_SHORT_MONTHS[month - 1]}`;
  }
  return `${getBanglaWeekday(ymd)}, ${formatDisplayDate(ymd)}`;
}

export function formatWeekdayLocalized(
  ymd: string | null | undefined,
  lang: AppLanguage,
  short = false
): string {
  if (!isValidYMD(ymd)) return '';
  const idx = getWeekdayIndex(ymd);
  if (lang === 'en') {
    return short ? EN_WEEKDAYS_SHORT[idx] : EN_WEEKDAYS[idx];
  }
  return short ? getBanglaWeekdayShort(ymd) : getBanglaWeekday(ymd);
}

export function formatTimeLocalized(hhmm: string, lang: AppLanguage): string {
  if (!isValidHHMM(hhmm)) return hhmm;
  const [hourStr, minStr] = hhmm.split(':');
  const hour24 = Number(hourStr);
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;

  if (lang === 'en') {
    const suffix = hour24 >= 12 ? 'PM' : 'AM';
    return `${hour12}:${minStr} ${suffix}`;
  }

  let period = 'সকাল';
  if (hour24 >= 0 && hour24 < 5) period = 'রাত';
  else if (hour24 >= 5 && hour24 < 12) period = 'সকাল';
  else if (hour24 >= 12 && hour24 < 15) period = 'দুপুর';
  else if (hour24 >= 15 && hour24 < 18) period = 'বিকেল';
  else if (hour24 >= 18 && hour24 < 20) period = 'সন্ধ্যা';
  else period = 'রাত';

  return `${period} ${hour12}:${minStr}`;
}

export function formatRelativeTimeLocalized(
  tsOrMs: Timestamp | number | null | undefined,
  lang: AppLanguage,
  nowMs: number = Date.now()
): string {
  let ms = 0;
  if (typeof tsOrMs === 'number') {
    ms = tsOrMs;
  } else if (tsOrMs && typeof tsOrMs.toMillis === 'function') {
    ms = tsOrMs.toMillis();
  }
  if (!ms) {
    return lang === 'en' ? 'Just now' : 'এইমাত্র';
  }
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 60) {
    return lang === 'en' ? 'Just now' : 'এইমাত্র';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return lang === 'en' ? `${diffMin} min ago` : `${diffMin} মিনিট আগে`;
  }
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) {
    return lang === 'en' ? `${diffHour} hr ago` : `${diffHour} ঘণ্টা আগে`;
  }
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) {
    return lang === 'en' ? `${diffDay}d ago` : `${diffDay} দিন আগে`;
  }
  const d = new Date(ms);
  const ymd = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  return formatShortDayMonth(ymd);
}

/**
 * Core bilingual UI dictionary.
 * Always falls back to Bangla if an English string is missing; never returns a raw key.
 */
const DICTIONARY = {
  // Brand & Env
  'brand.tagline': { bn: 'মেসের হিসাব, ঝামেলা শেষ।', en: 'Mess Hisab, made simple.' },
  'env.testBar': { bn: 'TEST — পরীক্ষার সাইট', en: 'TEST — Preview environment' },

  // Navigation (5 tabs — short for 360px mobile bottom nav)
  'nav.home': { bn: 'হোম', en: 'Home' },
  'nav.meal': { bn: 'মিল', en: 'Meals' },
  'nav.bazar': { bn: 'বাজার', en: 'Bazar' },
  'nav.hisab': { bn: 'হিসাব', en: 'Hisab' },
  'nav.more': { bn: 'আরও', en: 'More' },
  'nav.settings': { bn: 'সেটিংস', en: 'Settings' },

  // Common actions & states
  'common.save': { bn: 'সংরক্ষণ করুন', en: 'Save' },
  'common.edit': { bn: 'বদলান', en: 'Edit' },
  'common.confirm': { bn: 'নিশ্চিত করুন', en: 'Confirm' },
  'common.cancel': { bn: 'বাতিল', en: 'Cancel' },
  'common.close': { bn: 'বন্ধ করুন', en: 'Close' },
  'common.back': { bn: 'ফিরে যান', en: 'Back' },
  'common.refresh': { bn: 'রিফ্রেশ', en: 'Refresh' },
  'common.retry': { bn: 'আবার চেষ্টা করুন', en: 'Try again' },
  'common.loading': { bn: 'লোড হচ্ছে...', en: 'Loading...' },
  'common.saved': { bn: 'সংরক্ষণ হয়েছে ✓', en: 'Saved ✓' },
  'common.search': { bn: 'খুঁজুন...', en: 'Search...' },
  'common.today': { bn: 'আজ', en: 'Today' },
  'common.tomorrow': { bn: 'আগামীকাল', en: 'Tomorrow' },
  'common.yesterday': { bn: 'গতকাল', en: 'Yesterday' },
  'common.manager': { bn: 'ম্যানেজার', en: 'Manager' },
  'common.member': { bn: 'সদস্য', en: 'Member' },
  'role.manager': { bn: 'ম্যানেজার', en: 'Manager' },
  'role.member': { bn: 'সদস্য', en: 'Member' },
  'common.active': { bn: 'সক্রিয়', en: 'Active' },
  'common.left': { bn: 'ছেড়ে গেছেন', en: 'Left' },
  'common.offline': { bn: 'অফলাইন', en: 'Offline' },
  'common.online': { bn: 'অনলাইন', en: 'Online' },
  'common.install': { bn: 'ইনস্টল', en: 'Install' },
  'common.installBanner': {
    bn: 'ফোনে অ্যাপ হিসেবে ইনস্টল করুন',
    en: 'Install Mess Manager on your phone',
  },
  'common.viewAll': { bn: 'সব দেখুন', en: 'View all' },
  'common.noData': { bn: 'কোনো তথ্য নেই', en: 'No data yet' },
  'common.offlineDisabled': {
    bn: 'ইন্টারনেট সংযোগ ছাড়া এটি করা যাবে না',
    en: 'Internet connection required for this action',
  },

  // Header & Account Menu
  'header.profileMenu': { bn: 'প্রোফাইল মেনু', en: 'Profile menu' },
  'header.changePassword': { bn: 'পাসওয়ার্ড বদলান', en: 'Change password' },
  'header.setPassword': { bn: 'পাসওয়ার্ড সেট করুন', en: 'Set password' },
  'header.settings': { bn: 'সেটিংস', en: 'Settings' },
  'header.logout': { bn: 'লগআউট', en: 'Log out' },
  'header.notifications': { bn: 'নোটিফিকেশন', en: 'Notifications' },

  // Offline Sync
  'offline.banner': {
    bn: 'অফলাইন — এন্ট্রি সেভ হবে, নেট এলে sync হবে।',
    en: 'Offline — entries will save and sync when online.',
  },
  'offline.syncedToast': {
    bn: 'Sync হয়ে গেছে ✓',
    en: 'Synced ✓',
  },
  'offline.pendingBadge': {
    bn: '{count}টি sync বাকি',
    en: '{count} pending',
  },
  'offline.syncing': {
    bn: 'Sync হচ্ছে...',
    en: 'Syncing...',
  },
  'offline.savedLocally': {
    bn: 'অফলাইনে সেভ হয়েছে — নেট এলে sync হবে',
    en: 'Saved offline — will sync when online',
  },
  'offline.logoutTitle': {
    bn: 'কিছু এন্ট্রি এখনো sync হয়নি',
    en: 'Some entries have not synced yet',
  },
  'offline.logoutBody': {
    bn: 'আপনার {count}টি অফলাইন এন্ট্রি এখনো সার্ভারে যায়নি। এখন লগআউট করলে এই ডিভাইসে sync স্থগিত থাকবে।',
    en: '{count} offline entries have not synced to the server yet. Logging out now will pause syncing on this device.',
  },
  'offline.logoutStay': { bn: 'থাকুন', en: 'Stay' },
  'offline.logoutAnyway': { bn: 'তবুও লগআউট', en: 'Log out anyway' },
  'offline.photoNote': {
    bn: 'অফলাইনে রসিদের ছবি ছাড়া এন্ট্রি সেভ হবে — পরে ছবি যোগ করতে পারবেন।',
    en: 'Saved without receipt photo offline — you can attach a photo later.',
  },
  'offline.closedMonthFlagTitle': {
    bn: 'বন্ধ মাসের এন্ট্রি — ম্যানেজার দেখুন',
    en: 'Closed-month entry — Manager review needed',
  },
  'offline.closedMonthFlagDesc': {
    bn: 'অফলাইনে দেওয়া এই এন্ট্রিটির মাস এরই মধ্যে বন্ধ হয়ে গেছে। বন্ধ মাসের হিসাব বদলানো হয়নি।',
    en: 'This offline entry targets a month that was closed meanwhile. The closed Hisab snapshot was not modified.',
  },
  'offline.flagAcceptNextMonth': {
    bn: 'পরের মাসে সমন্বয় নোট হিসেবে নিন',
    en: 'Accept as next-month adjustment note',
  },
  'offline.flagVoid': {
    bn: 'বাতিল করুন (কারণসহ)',
    en: 'Void with reason',
  },
  'offline.flagReasonLabel': {
    bn: 'সিদ্ধান্তের কারণ (কমপক্ষে ৩ অক্ষর)',
    en: 'Reason for decision (min 3 characters)',
  },
  'offline.flagResolvedToast': {
    bn: 'সিদ্ধান্ত ইতিহাসে সংরক্ষিত হয়েছে ✓',
    en: 'Decision recorded in History ✓',
  },
  'offline.deactivatedReject': {
    bn: 'মেস বা অ্যাকাউন্ট নিষ্ক্রিয় থাকায় অফলাইন এন্ট্রি sync করা যায়নি।',
    en: 'Offline entry could not sync because the mess or account is deactivated.',
  },
  'offline.lastSynced': {
    bn: 'সর্বশেষ সিঙ্ক: {time}',
    en: 'Last sync: {time}',
  },
  'offline.viewQueue': {
    bn: 'তালিকা দেখুন',
    en: 'View queue',
  },
  'offline.queueTitle': {
    bn: 'অপেক্ষমাণ অফলাইন এন্ট্রি',
    en: 'Pending offline queue',
  },
  'offline.queueSubtitle': {
    bn: 'ক্রম অনুযায়ী (FIFO) সিঙ্ক হবে, ডুপ্লিকেট হবে না। হিসাবের ক্ষেত্রে সার্ভারের তথ্যই চূড়ান্ত।',
    en: 'Syncs in FIFO order without duplicates. Server wins for Hisab conflicts.',
  },
  'offline.syncAllNow': {
    bn: 'সব সিঙ্ক করুন',
    en: 'Sync all now',
  },
  'offline.retry': {
    bn: 'আবার চেষ্টা',
    en: 'Retry',
  },
  'offline.discard': {
    bn: 'বাদ দিন',
    en: 'Discard',
  },
  'offline.statusPending': {
    bn: 'সিঙ্ক বাকি',
    en: 'Pending sync',
  },
  'offline.statusFailed': {
    bn: 'সিঙ্ক ব্যর্থ',
    en: 'Sync failed',
  },
  'offline.hisabBadge': {
    bn: 'অফলাইন ডেটা',
    en: 'Offline data',
  },
  'offline.hisabReadOnlyNote': {
    bn: 'ক্যাশ থেকে শুধুমাত্র দেখার জন্য দেখানো হচ্ছে। নেট ফিরলে সার্ভারের সর্বশেষ হিসাব আপডেট হবে।',
    en: 'Showing read-only cached data. Live server Hisab will win when back online.',
  },
  'offline.onlinePendingBanner': {
    bn: '{count}টি অফলাইন এন্ট্রি সিঙ্ক হওয়ার অপেক্ষায় আছে।',
    en: '{count} offline entry waiting to sync.',
  },

  // Notifications Centre
  'notif.title': { bn: 'নোটিফিকেশন', en: 'Notifications' },
  'notif.markAllRead': { bn: 'সব পড়া হয়েছে', en: 'Mark all read' },
  'notif.emptyTitle': { bn: 'এখনো কোনো নোটিফিকেশন নেই', en: 'No notifications yet' },
  'notif.emptyBody': {
    bn: 'নতুন নোটিশ, বাজার অনুমোদন, জমা, ডিউটি বা মাসের হিসাবের আপডেট এখানে দেখাবে।',
    en: 'Updates for notices, bazar approvals, deposits, duty, and monthly Hisab will appear here.',
  },
  'notif.unreadCount': { bn: '{count}টি অপঠিত', en: '{count} unread' },

  // Settings Screen (Prompt 12 final shape — clean label + control, no helper subtitles)
  'settings.title': { bn: 'সেটিংস', en: 'Settings' },
  'settings.language': { bn: 'ভাষা', en: 'Language' },
  'settings.langBn': { bn: 'বাংলা', en: 'বাংলা' },
  'settings.langEn': { bn: 'English', en: 'English' },
  'settings.theme': { bn: 'থিম', en: 'Theme' },
  'settings.themeLight': { bn: 'হালকা', en: 'Light' },
  'settings.themeDark': { bn: 'ডার্ক', en: 'Dark' },
  'settings.themeSystem': { bn: 'সিস্টেম', en: 'System' },
  'settings.theme.light': { bn: 'হালকা', en: 'Light' },
  'settings.theme.dark': { bn: 'ডার্ক', en: 'Dark' },
  'settings.theme.system': { bn: 'সিস্টেম', en: 'System' },
  'settings.notifications': { bn: 'নোটিফিকেশন', en: 'Notifications' },
  'settings.notifNotice': { bn: 'নোটিশ', en: 'Notice' },
  'settings.notifBazar': { bn: 'বাজার অনুমোদন', en: 'Bazar approval' },
  'settings.notifDeposit': { bn: 'জমা', en: 'Deposit' },
  'settings.notifDuty': { bn: 'ডিউটি', en: 'Duty' },
  'settings.notifMonth': { bn: 'মাসের হিসাব', en: 'Monthly Hisab' },
  'settings.notif.notice': { bn: 'নোটিশ', en: 'Notice' },
  'settings.notif.bazar': { bn: 'বাজার অনুমোদন', en: 'Bazar approval' },
  'settings.notif.deposit': { bn: 'জমা', en: 'Deposit' },
  'settings.notif.duty': { bn: 'ডিউটি', en: 'Duty' },
  'settings.notif.month': { bn: 'মাসের হিসাব', en: 'Monthly Hisab' },
  'settings.notif.dueReminder': { bn: 'বাকি পরিশোধ রিমাইন্ডার', en: 'Due reminder' },
  'settings.devicePush': { bn: 'ডিভাইস পুশ', en: 'Device push' },
  'settings.pushNotConfigured': {
    bn: 'সার্ভার সেটআপ বাকি (ইন-অ্যাপ নোটিফিকেশন চালু আছে)',
    en: 'Server setup pending (in-app notifications are active)',
  },
  'settings.pushDenied': {
    bn: 'ব্রাউজারে অনুমতি বন্ধ করা আছে',
    en: 'Blocked in browser settings',
  },
  'settings.pushDeniedGuide': {
    bn: 'চালু করতে ব্রাউজারের অ্যাড্রেস বারের লক/সেটিংস আইকনে ক্লিক করে Notifications → Allow নির্বাচন করুন।',
    en: 'To re-enable, click the lock/settings icon in your browser address bar and set Notifications to Allow.',
  },
  'settings.pushUnsupported': {
    bn: 'এই ব্রাউজারে পুশ সমর্থিত নয়',
    en: 'Push is not supported in this browser',
  },
  'settings.pushReady': {
    bn: 'টোকেন সংরক্ষিত (সার্ভার থেকে পাঠাতে FCM সেটআপ দরকার)',
    en: 'Token saved (server FCM sender required for delivery)',
  },
  'settings.pushEnableBtn': {
    bn: 'অনুমতি দিন',
    en: 'Allow permission',
  },
  'settings.messSettings': { bn: 'মেস সেটিংস', en: 'Mess settings' },

  // More Tab
  'more.members': { bn: 'সদস্য', en: 'Members' },
  'more.activeMembers': { bn: 'সক্রিয় {count} জন', en: '{count} active' },
  'more.rooms': { bn: 'রুম', en: 'Rooms' },
  'more.notices': { bn: 'নোটিশ বোর্ড', en: 'Notice board' },
  'more.duty': { bn: 'ডিউটি রোস্টার', en: 'Duty roster' },
  'more.bazarBooking': { bn: 'বাজার বুকিং', en: 'Bazar booking' },
  'more.chat': { bn: 'মেস চ্যাট', en: 'Mess Chat' },
  'more.polls': { bn: 'ভোট', en: 'Polls & Votes' },
  'more.meetings': { bn: 'মিটিং', en: 'Meetings' },
  'role.helper': { bn: 'সহ-ম্যানেজার', en: 'Co-Manager' },
  'more.deposits': { bn: 'জমা টাকা', en: 'Deposits' },
  'more.fixedCosts': { bn: 'ফিক্সড খরচ', en: 'Fixed costs' },
  'more.mealSettings': { bn: 'মিল সেটিংস', en: 'Meal settings' },
  'more.bazarSettings': { bn: 'বাজার সেটিংস', en: 'Bazar settings' },
  'more.report': { bn: 'রিপোর্ট', en: 'Report' },
  'more.history': { bn: 'ইতিহাস', en: 'History' },
  'more.settings': { bn: 'সেটিংস', en: 'Settings' },
  'more.myMesses': { bn: 'আমার মেস', en: 'My messes' },
  'more.createMess': { bn: 'নতুন মেস তৈরি করুন', en: 'Create new mess' },
  'more.joinMess': { bn: 'আমন্ত্রণে যোগ দিন', en: 'Join via invite' },
  'more.editMess': { bn: 'মেসের তথ্য বদলান', en: 'Edit mess info' },
  'more.messName': { bn: 'মেসের নাম', en: 'Mess name' },
  'more.messArea': { bn: 'এলাকা / ঠিকানা', en: 'Area / Address' },
  'more.switchedMess': { bn: 'মেস বদলানো হয়েছে: {name}', en: 'Switched mess: {name}' },
  'more.memberCount': { bn: 'সদস্য: {count} জন', en: 'Members: {count}' },

  // Core Tab Empty States & Glossary Headers
  'meal.emptyNoMess': {
    bn: 'মেস তৈরি হলে এখানে মিল চালু-বন্ধ করতে পারবেন।',
    en: 'Create or join a mess to manage daily meals here.',
  },
  'bazar.emptyNoMess': {
    bn: 'মেস তৈরি হলে এখানে প্রতিদিনের বাজারের খরচ যোগ করতে পারবেন।',
    en: 'Create or join a mess to log daily bazar expenses here.',
  },
  'hisab.emptyNoMess': {
    bn: 'মেস তৈরি হলে মিল রেট ও মাস শেষের হিসাব এখানে দেখা যাবে।',
    en: 'Create or join a mess to view meal rate and monthly Hisab here.',
  },
  'hisab.mealRate': { bn: 'মিল রেট', en: 'Meal rate' },
  'hisab.willGet': { bn: 'পাবে', en: 'Will get' },
  'hisab.willPay': { bn: 'দিবে', en: 'Will pay' },
  'hisab.settled': { bn: 'হিসাব সমান', en: 'Settled' },
  'hisab.fundBalance': { bn: 'ফান্ড ব্যালেন্স', en: 'Fund balance' },
  'hisab.totalBazar': { bn: 'মোট বাজার', en: 'Total Bazar' },
  'hisab.totalMeals': { bn: 'মোট মিল', en: 'Total meals' },
  'hisab.totalDeposit': { bn: 'মোট জমা', en: 'Total Deposit' },
  'hisab.totalFixed': { bn: 'মোট ফিক্সড খরচ', en: 'Total fixed costs' },
  'hisab.closed': { bn: 'বন্ধ', en: 'Closed' },
  'hisab.running': { bn: 'চলমান', en: 'Active' },
  'hisab.myHisab': { bn: 'আমার হিসাব', en: 'My Hisab' },
  'hisab.allMembers': { bn: 'সকল সদস্যের হিসাব', en: 'All members Hisab' },
  'hisab.closeMonth': { bn: 'মাস বন্ধ করুন', en: 'Close month' },
  'hisab.reopenMonth': { bn: 'মাস পুনরায় খুলুন', en: 'Reopen month' },
  'finance.deposit': { bn: 'জমা', en: 'Deposit' },
  'finance.fund': { bn: 'মেস ফান্ড', en: 'Mess Fund' },

  // Home Dashboard
  'home.todayMeal': { bn: 'আজকের মিল', en: "Today's meals" },
  'home.thisMonth': { bn: 'এই মাসের সারসংক্ষেপ', en: 'This month summary' },
  'home.quickActions': { bn: 'দ্রুত কাজ', en: 'Quick actions' },
  'home.addBazar': { bn: 'বাজার যোগ', en: 'Add Bazar' },
  'home.addDeposit': { bn: 'জমা যোগ', en: 'Add Deposit' },
  'home.notifyDeposit': { bn: 'জমা জানান', en: 'Notify Deposit' },
  'home.shoppingList': { bn: 'বাজারের লিস্ট', en: 'Shopping list' },
  'home.todayDuty': { bn: 'আজকের ডিউটি', en: "Today's duty" },
  'home.latestNotices': { bn: 'সাম্প্রতিক নোটিশ', en: 'Recent notices' },
  'home.pendingApprovals': { bn: 'অনুমোদন বাকি', en: 'Pending approvals' },
  'home.breakfast': { bn: 'সকাল', en: 'Breakfast' },
  'home.lunch': { bn: 'দুপুর', en: 'Lunch' },
  'home.dinner': { bn: 'রাত', en: 'Dinner' },
  'home.bazarDuty': { bn: 'বাজার', en: 'Bazar' },
  'home.cleaningDuty': { bn: 'পরিষ্কার', en: 'Cleaning' },

  // Landing Page
  'landing.heroTitle': { bn: 'মেসের হিসাব, ঝামেলা শেষ।', en: 'Mess Hisab, made simple.' },
  'landing.heroSub': {
    bn: 'বাজার, মিল, রুম ভাড়া আর মাস শেষের হিসাব — সব এক জায়গায়, বাংলায়।',
    en: 'Bazar, meals, room rent, and month-end Hisab — all in one place.',
  },
  'landing.startFree': { bn: 'বিনামূল্যে শুরু করুন', en: 'Start free' },
  'landing.login': { bn: 'লগইন', en: 'Log in' },
  'landing.installApp': { bn: 'অ্যাপ ইনস্টল করুন', en: 'Install app' },
  'landing.openApp': { bn: 'অ্যাপে যান', en: 'Open app' },
  'landing.whyTitle': { bn: 'কেন Mess Manager?', en: 'Why Mess Manager?' },
  'landing.f1Title': { bn: 'দৈনিক মিল ও গেস্ট হিসাব', en: 'Daily meals & guests' },
  'landing.f1Desc': {
    bn: 'কাট-অফ টাইম, মিল ওজন আর গেস্ট মিল — স্বয়ংক্রিয়ভাবে হিসাব হবে।',
    en: 'Cutoffs, meal weights, and guest meals — calculated automatically.',
  },
  'landing.f2Title': { bn: 'স্বচ্ছ বাজার ও ফান্ড', en: 'Transparent Bazar & Fund' },
  'landing.f2Desc': {
    bn: 'ফান্ড নাকি নিজ পকেট, অনুমোদন আর বাজারের লিস্ট সব সদস্য দেখতে পাবে।',
    en: 'Track fund vs own-pocket bazar, approvals, and shared shopping lists.',
  },
  'landing.f3Title': { bn: 'এক ক্লিকে মাস শেষের হিসাব', en: 'One-tap month-end Hisab' },
  'landing.f3Desc': {
    bn: 'সঠিক মিল রেট, পাবে/দিবে তালিকা আর WhatsApp রিপোর্ট — ভুলের সুযোগ নেই।',
    en: 'Exact meal rate, Will get / Will pay breakdown, and WhatsApp report.',
  },
  'landing.footerFree': {
    bn: 'সকল মেসের জন্য সম্পূর্ণ ফ্রি।',
    en: 'Completely free for every mess.',
  },

  // Login & Onboarding
  'login.title': { bn: 'Mess Manager-এ লগইন', en: 'Sign in to Mess Manager' },
  'login.signupTitle': { bn: 'নতুন অ্যাকাউন্ট তৈরি করুন', en: 'Create a new account' },
  'login.googleBtn': { bn: 'Google দিয়ে চালিয়ে যান', en: 'Continue with Google' },
  'login.orEmail': { bn: 'অথবা ইমেইল ও পাসওয়ার্ড', en: 'or email & password' },
  'login.name': { bn: 'আপনার নাম', en: 'Your name' },
  'login.email': { bn: 'ইমেইল', en: 'Email' },
  'login.password': { bn: 'পাসওয়ার্ড', en: 'Password' },
  'login.submitLogin': { bn: 'লগইন করুন', en: 'Log in' },
  'login.submitSignup': { bn: 'অ্যাকাউন্ট খুলুন', en: 'Create account' },
  'login.forgotPassword': { bn: 'পাসওয়ার্ড ভুলে গেছেন?', en: 'Forgot password?' },
  'login.noAccount': { bn: 'নতুন ইউজার?', en: 'New here?' },
  'login.haveAccount': { bn: 'আগে থেকেই অ্যাকাউন্ট আছে?', en: 'Already have an account?' },
  'onboarding.welcome': { bn: 'স্বাগতম, {name}!', en: 'Welcome, {name}!' },
  'onboarding.subtitle': {
    bn: 'শুরু করতে নতুন মেস তৈরি করুন অথবা আমন্ত্রণ কোড দিয়ে যোগ দিন।',
    en: 'Create a new mess or join an existing one with an invite code.',
  },
  'onboarding.createTitle': { bn: 'নতুন মেস তৈরি করুন', en: 'Create a new mess' },
  'onboarding.createDesc': {
    bn: 'আপনি ম্যানেজার হিসেবে মেস চালু করে সদস্যদের আমন্ত্রণ পাঠান।',
    en: 'Start a mess as manager and invite your roommates.',
  },
  'onboarding.joinTitle': { bn: 'মেসে যোগ দিন', en: 'Join a mess' },
  'onboarding.joinDesc': {
    bn: 'ম্যানেজারের দেওয়া ৬ অক্ষরের কোড বা লিংক দিয়ে যুক্ত হোন।',
    en: 'Join with a 6-character invite or claim code from your manager.',
  },

  // Admin Panel
  'admin.portal': { bn: 'অ্যাডমিন পোর্টাল', en: 'Admin Portal' },
  'admin.loginTitle': { bn: 'সুপার অ্যাডমিন লগইন', en: 'Super Admin Login' },
  'admin.loginSub': {
    bn: 'শুধুমাত্র অনুমোদিত প্ল্যাটফর্ম অ্যাডমিন ও স্টাফদের জন্য।',
    en: 'Authorized platform admins and staff only.',
  },
  'admin.dashboard': { bn: 'ড্যাশবোর্ড', en: 'Dashboard' },
  'admin.messes': { bn: 'মেসসমূহ', en: 'Messes' },
  'admin.users': { bn: 'ইউজার', en: 'Users' },
  'admin.broadcasts': { bn: 'ঘোষণা', en: 'Broadcasts' },
  'admin.appUpdate': { bn: 'অ্যাপ আপডেট', en: 'App Update' },
  'admin.staff': { bn: 'স্টাফ ও নিরাপত্তা', en: 'Staff & Security' },
  'admin.logout': { bn: 'অ্যাডমিন লগআউট', en: 'Admin logout' },
  'admin.backHome': { bn: 'মূল পেজে ফিরুন', en: 'Back to home' },
} as const;

export type TranslationKey = keyof typeof DICTIONARY;

/**
 * Translates a UI key to the requested language.
 * Guaranteed fallback to Bangla — NEVER exposes raw keys.
 */
export function t(
  key: TranslationKey,
  lang: AppLanguage,
  vars?: Record<string, string | number>
): string {
  const entry = DICTIONARY[key];
  if (!entry) return '';
  let text: string = (lang === 'en' ? entry.en : entry.bn) || entry.bn;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return text;
}

/**
 * Helper for inline bilingual text where key isn't needed.
 * Falls back cleanly to Bangla if English text is empty.
 */
export function bi(lang: AppLanguage, bn: string, en: string): string {
  return lang === 'en' && en ? en : bn;
}

/**
 * Exact UI-only phrase map for secondary screens/sheets so zero mixed Bangla/English UI appears
 * while NEVER translating user-entered data.
 */
export const UI_PHRASE_EN_MAP: Readonly<Record<string, string>> = {
  'হোম': 'Home',
  'মিল': 'Meals',
  'বাজার': 'Bazar',
  'হিসাব': 'Hisab',
  'আরও': 'More',
  'সদস্য': 'Members',
  'সদস্যসমূহ': 'Members',
  'রুম': 'Rooms',
  'রুমসমূহ': 'Rooms',
  'নোটিশ': 'Notice',
  'নোটিশ বোর্ড': 'Notice board',
  'ডিউটি': 'Duty',
  'ডিউটি রোস্টার': 'Duty roster',
  'জমা': 'Deposit',
  'জমা টাকা': 'Deposits',
  'জমা জানান': 'Notify Deposit',
  'জমা যোগ': 'Add Deposit',
  'জমা যোগ করুন': 'Add Deposit',
  'ফিক্সড খরচ': 'Fixed costs',
  'মিল সেটিংস': 'Meal settings',
  'বাজার সেটিংস': 'Bazar settings',
  'রিপোর্ট': 'Report',
  'ইতিহাস': 'History',
  'সেটিংস': 'Settings',
  'মিল রেট': 'Meal rate',
  'পাবে': 'Will get',
  'দিবে': 'Will pay',
  'ফান্ড': 'Fund',
  'ফান্ড ব্যালেন্স': 'Fund balance',
  'নিজ পকেট': 'Own pocket',
  'ফান্ড থেকে': 'From Fund',
  'মোট বাজার': 'Total Bazar',
  'মোট মিল': 'Total meals',
  'মোট জমা': 'Total Deposit',
  'মোট খরচ': 'Total cost',
  'ম্যানেজার': 'Manager',
  'সক্রিয়': 'Active',
  'ছেড়ে গেছেন': 'Left',
  'অফলাইন': 'Offline',
  'সংরক্ষণ করুন': 'Save',
  'সংরক্ষণ হয়েছে ✓': 'Saved ✓',
  'বাতিল': 'Cancel',
  'বন্ধ করুন': 'Close',
  'ফিরে যান': 'Back',
  'রিফ্রেশ': 'Refresh',
  'আবার চেষ্টা করুন': 'Try again',
  'সকাল': 'Breakfast',
  'দুপুর': 'Lunch',
  'রাত': 'Dinner',
  'গেস্ট': 'Guest',
  'গেস্ট মিল': 'Guest meal',
  'আজ': 'Today',
  'আগামীকাল': 'Tomorrow',
  'গতকাল': 'Yesterday',
  'মাস বন্ধ': 'Close month',
  'মাস বন্ধ করুন': 'Close month',
  'পুনরায় খুলুন': 'Reopen month',
  'বন্ধ মাস': 'Closed month',
  'খোলা মাস': 'Open month',
  'বাজার যোগ': 'Add Bazar',
  'বাজার যোগ করুন': 'Add Bazar',
  'বাজারের লিস্ট': 'Shopping list',
  'অনুমোদিত': 'Approved',
  'অপেক্ষমাণ': 'Pending',
  'প্রত্যাখ্যাত': 'Rejected',
  'বাতিলকৃত': 'Voided',
  'অনুমোদন করুন': 'Approve',
  'প্রত্যাখ্যান': 'Reject',
  'নিশ্চিত করুন': 'Confirm',
  'যোগ করুন': 'Add',
  'এডিট করুন': 'Edit',
  'মুছুন': 'Delete',
  'ডাউনলোড': 'Download',
  'শেয়ার করুন': 'Share',
  'কপি করুন': 'Copy',
  'কপি হয়েছে ✓': 'Copied ✓',
  'দেখেছি ✓': 'Seen ✓',
  'দেখেছি': 'Mark seen',
  'পিন করা': 'Pinned',
  'পরিষ্কার': 'Cleaning',
  'সম্পন্ন ✓': 'Done ✓',
  'ড্যাশবোর্ড': 'Dashboard',
  'মেসসমূহ': 'Messes',
  'ইউজার': 'Users',
  'সিট পোস্ট': 'To-Let Posts',
  'ঘোষণা': 'Broadcasts',
  'অ্যাপ আপডেট': 'App Update',
  'স্টাফ ও নিরাপত্তা': 'Staff & Security',
  'লগআউট': 'Log out',
  'লগইন': 'Log in',
  'লগইন করুন': 'Log in',
  'সব পড়া হয়েছে': 'Mark all read',
  'নোটিফিকেশন': 'Notifications',
  'আমার স্ক্রিন': 'My Dashboard',
  'বাজার বুকিং': 'Bazar booking',
  'মেস চ্যাট': 'Mess Chat',
  'বুক করুন': 'Book',
  'ভোট': 'Polls',
  'ভোট দিন': 'Vote',
  'নতুন ভোট': 'New poll',
  'ম্যানেজার নির্বাচন': 'Manager election',
  'সহ-ম্যানেজার': 'Co-Manager',
  'সমান ভোট': 'Tie vote',
  'চলছে': 'Open',
  'শেষ': 'Closed',
  'ম্যানেজার বদল': 'Transfer Manager',
  'ম্যানেজার নিষ্ক্রিয়': 'Manager inactive',
  'নির্বাচন অনুরোধ করুন': 'Request election',
  'মিটিং': 'Meetings',
  'মিটিংয়ে যোগ দিন': 'Join meeting',
  'মিটিংয়ের সিদ্ধান্ত': 'Meeting minutes',
  'তুলনা': 'Comparison',
  'হিসাব মেটানো': 'Settle up',
  'বাকি রিমাইন্ডার': 'Due reminder',
  'পরিশোধ করুন': 'Record payment',
  'নগদ': 'Cash',
  'ব্যাংক': 'Bank',
  'মেস ফান্ড': 'Mess Fund',
  'হিসাব অনুযায়ী': 'Based on Hisab',
  'খাবারের মেনু': 'Meal menu',
  'সাপ্তাহিক মেনু': 'Weekly menu',
  'আজকের মেনু': 'Today’s menu',
  'খাবারের রেটিং': 'Food rating',
  'বিশেষ খাবার': 'Special meal',
  'মেনু ও রেটিং': 'Menu & Ratings',
  'মজুদ': 'Kitchen Stock',
  'রান্নাঘরের মজুদ': 'Kitchen Inventory',
  'কম আছে': 'Low stock',
  'বাজার তালিকা': 'Shopping List',
  'কেনা শেষ': 'Done shopping',
  'মজুদে যোগ করুন': 'Add to stock',
  'আনুমানিক': 'Approx.',
};
