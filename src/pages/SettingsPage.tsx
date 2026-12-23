import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Bell,
  ChevronRight,
  ClipboardList,
  Globe,
  Loader2,
  Palette,
  Settings as SettingsIcon,
  ShoppingBasket,
  Smartphone,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import type {
  AppLanguage,
  AppTheme,
  NotificationCategory,
  TranslationKey,
} from '../lib/i18n';
import { getDevicePushStatus, requestDevicePushSetup } from '../lib/pushService';
import { updateMemberDueReminderOptOut } from '../lib/settleUpService';
import {
  DEFAULT_EXIT_AUTO_CONFIRM_DAYS,
  EXIT_AUTO_CONFIRM_DAY_OPTIONS,
} from '../lib/exitFlowEngine';
import { updateMessExitAutoConfirmDays } from '../lib/exitFlowService';
import { updateMessJoinApprovalRequired } from '../lib/joinProService';
import { PhoneVerificationCard } from '../components/PhoneVerificationCard';
import { ReferralInviteCard } from '../components/ReferralInviteCard';

const NOTIFICATION_TOGGLES: {
  key: NotificationCategory;
  labelKey: TranslationKey;
}[] = [
  { key: 'notice', labelKey: 'settings.notif.notice' },
  { key: 'bazar', labelKey: 'settings.notif.bazar' },
  { key: 'deposit', labelKey: 'settings.notif.deposit' },
  { key: 'duty', labelKey: 'settings.notif.duty' },
  { key: 'month', labelKey: 'settings.notif.month' },
];

export const SettingsPage: React.FC = () => {
  const { user, profile } = useAuth();
  const { selectedMess, members, patchLocalMess } = useMess();
  const { isOnline } = useOfflineSync();
  const { settings, lang, setLanguage, setTheme, setNotificationToggle, t, bi } =
    usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [pushLoading, setPushLoading] = useState(false);
  const [pushStatusTick, setPushStatusTick] = useState(0);
  const [dueOptSaving, setDueOptSaving] = useState(false);
  const [exitDaysSaving, setExitDaysSaving] = useState(false);
  const [joinApprovalSaving, setJoinApprovalSaving] = useState(false);

  const myMember = useMemo(
    () => (user && selectedMess ? members.find((m) => m.uid === user.uid) ?? null : null),
    [members, user, selectedMess]
  );

  const pushStatus = useMemo(() => {
    void pushStatusTick;
    return getDevicePushStatus(profile?.fcmTokens);
  }, [pushStatusTick, profile?.fcmTokens]);

  const messQuery = '';

  const handleLanguageChange = async (next: AppLanguage) => {
    if (next === settings.language) return;
    await setLanguage(next);
    showToast(next === 'en' ? 'Language switched to English' : 'ভাষা বাংলা করা হয়েছে');
  };

  const handleThemeChange = async (next: AppTheme) => {
    if (next === settings.theme) return;
    await setTheme(next);
  };

  const handleToggleNotification = async (category: NotificationCategory) => {
    const nextValue = !settings.notifications[category];
    await setNotificationToggle(category, nextValue);
  };

  const handleToggleDueReminder = async () => {
    if (!selectedMess || !myMember || dueOptSaving) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    const nextOptOut = !myMember.dueReminderOptOut;
    setDueOptSaving(true);
    try {
      await updateMemberDueReminderOptOut({
        messId: selectedMess.id,
        memberId: myMember.id,
        optOut: nextOptOut,
      });
      showToast(
        nextOptOut
          ? bi('বাকি রিমাইন্ডার বন্ধ করা হয়েছে', 'Due reminders turned off')
          : bi('বাকি রিমাইন্ডার চালু করা হয়েছে', 'Due reminders turned on')
      );
    } catch {
      showToast(
        bi('পরিবর্তন সংরক্ষণ করা যায়নি', 'Could not update setting'),
        'error'
      );
    } finally {
      setDueOptSaving(false);
    }
  };

  const handleEnableDevicePush = async () => {
    if (!user || pushLoading) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setPushLoading(true);
    try {
      const result = await requestDevicePushSetup(user.uid, profile?.fcmTokens ?? []);
      setPushStatusTick((n) => n + 1);
      if (result.permission === 'granted' && result.tokenSaved) {
        showToast(
          bi(
            'অনুমতি দেওয়া হয়েছে — সার্ভার পুশ সেটআপ বাকি',
            'Permission granted — server push setup pending'
          )
        );
      } else if (result.permission === 'granted') {
        showToast(
          bi(
            'ব্রাউজার অনুমতি চালু, তবে পুশ সার্ভার এখনো যুক্ত নয়',
            'Browser allowed, but push server is not configured yet'
          )
        );
      } else if (result.permission === 'denied') {
        showToast(
          bi(
            'ব্রাউজার সেটিংস থেকে নোটিফিকেশন অনুমতি দিন',
            'Allow notifications in your browser settings'
          ),
          'error'
        );
      } else {
        showToast(
          bi('এই ব্রাউজারে ডিভাইস পুশ সাপোর্ট নেই', 'Device push is not supported here'),
          'error'
        );
      }
    } finally {
      setPushLoading(false);
    }
  };

  const pushBadgeText = (() => {
    if (!pushStatus.browserSupported) {
      return bi('সাপোর্ট নেই', 'Unsupported');
    }
    if (pushStatus.permission === 'denied') {
      return bi('ব্রাউজারে বন্ধ', 'Blocked');
    }
    if (pushStatus.permission === 'granted') {
      return bi('সার্ভার সেটআপ বাকি', 'Server setup pending');
    }
    return bi('চালু নয়', 'Off');
  })();

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A]">
      {/* Top Bar (Mobile only — Desktop uses unified DesktopSidebarShell header) */}
      <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 sm:px-6 flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate(`/app/more${messQuery}`)}
          aria-label={t('common.back')}
          className="w-10 h-10 rounded-xl hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-lg font-bold text-[#14201A] truncate">{t('settings.title')}</h1>
      </header>

      <main className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 xl:px-8 py-6 grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <div className="space-y-5 min-w-0">
        {/* Section 1: ভাষা & থিম */}
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft divide-y divide-[#E3E9E4] overflow-hidden">
          {/* Language */}
          <div className="px-4 sm:px-5 py-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                <Globe className="w-4 h-4" />
              </span>
              <span className="text-[15px] font-bold text-[#14201A] truncate">
                {t('settings.language')}
              </span>
            </div>

            <div
              role="radiogroup"
              aria-label={t('settings.language')}
              className="inline-flex items-center rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-1 shrink-0"
            >
              {(
                [
                  { id: 'bn' as const, label: 'বাংলা' },
                  { id: 'en' as const, label: 'English' },
                ] as const
              ).map((opt) => {
                const active = settings.language === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => void handleLanguageChange(opt.id)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0B5D3B] text-white'
                        : 'text-[#5B6B62] hover:text-[#14201A]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Theme */}
          <div className="px-4 sm:px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                <Palette className="w-4 h-4" />
              </span>
              <span className="text-[15px] font-bold text-[#14201A] truncate">
                {t('settings.theme')}
              </span>
            </div>

            <div
              role="radiogroup"
              aria-label={t('settings.theme')}
              className="inline-flex items-center rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-1 shrink-0"
            >
              {(
                [
                  { id: 'light' as const, label: t('settings.theme.light') },
                  { id: 'dark' as const, label: t('settings.theme.dark') },
                  { id: 'system' as const, label: t('settings.theme.system') },
                ] as const
              ).map((opt) => {
                const active = settings.theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => void handleThemeChange(opt.id)}
                    className={`min-h-[34px] px-2.5 sm:px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0B5D3B] text-white'
                        : 'text-[#5B6B62] hover:text-[#14201A]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Prompt 43: Mobile Verification Badge (Real Firebase Phone OTP) */}
        <PhoneVerificationCard />
        </div>

        <div className="space-y-5 min-w-0">
        {/* Section 2: নোটিফিকেশন */}
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-[#E3E9E4] flex items-center gap-2.5">
            <Bell className="w-4 h-4 text-[#0B5D3B]" />
            <h2 className="text-sm font-bold text-[#14201A]">
              {t('settings.notifications')}
            </h2>
          </div>

          <div className="divide-y divide-[#E3E9E4]">
            {NOTIFICATION_TOGGLES.map(({ key, labelKey }) => {
              const checked = settings.notifications[key];
              return (
                <div
                  key={key}
                  className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3"
                >
                  <span className="text-[15px] font-semibold text-[#14201A]">
                    {t(labelKey)}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    aria-label={t(labelKey)}
                    onClick={() => void handleToggleNotification(key)}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      checked ? 'bg-[#0B5D3B]' : 'bg-[#CBD5CF]'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        checked ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              );
            })}

            {/* Due reminder opt-in/out for current mess member */}
            {selectedMess && myMember && myMember.status === 'active' && (
              <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="block text-[15px] font-semibold text-[#14201A]">
                    {t('settings.notif.dueReminder')}
                  </span>
                  <span className="block text-xs text-[#5B6B62]">
                    {selectedMess.name}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  disabled={dueOptSaving || !isOnline}
                  aria-checked={!myMember.dueReminderOptOut}
                  aria-label={t('settings.notif.dueReminder')}
                  onClick={() => void handleToggleDueReminder()}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 cursor-pointer ${
                    !myMember.dueReminderOptOut ? 'bg-[#0B5D3B]' : 'bg-[#CBD5CF]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                      !myMember.dueReminderOptOut ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            )}

            {/* Device Push (honest Layer B) */}
            <div className="px-4 sm:px-5 py-4 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Smartphone className="w-4 h-4 text-[#5B6B62] shrink-0" />
                  <span className="text-[15px] font-semibold text-[#14201A] truncate">
                    {t('settings.devicePush')}
                  </span>
                </div>

                {pushStatus.browserSupported && pushStatus.permission === 'default' ? (
                  <button
                    type="button"
                    disabled={pushLoading || !isOnline}
                    onClick={() => void handleEnableDevicePush()}
                    className="min-h-[36px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    {pushLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{bi('অনুমতি দিন', 'Allow')}</span>
                  </button>
                ) : (
                  <span className="rounded-full bg-[#F7F8F5] border border-[#E3E9E4] px-2.5 py-1 text-[11px] font-bold text-[#5B6B62] shrink-0">
                    {pushBadgeText}
                  </span>
                )}
              </div>

              {pushStatus.browserSupported && pushStatus.permission === 'denied' && (
                <p className="text-xs text-[#DC2626] font-medium">
                  {lang === 'en'
                    ? 'Notifications are blocked in your browser. Open browser site settings (lock icon in address bar) to re-enable.'
                    : 'ব্রাউজারে নোটিফিকেশন বন্ধ করা আছে। পুনরায় চালু করতে অ্যাড্রেস বারের লক আইকন → Site settings থেকে অনুমতি দিন।'}
                </p>
              )}

              {pushStatus.browserSupported && pushStatus.permission === 'granted' && (
                <p className="text-xs text-[#5B6B62] font-medium">
                  {lang === 'en'
                    ? 'In-app notifications are active. Background device push delivery requires server FCM setup.'
                    : 'অ্যাপের ভেতরের নোটিফিকেশন চালু আছে। ব্যাকগ্রাউন্ড ডিভাইস পুশ পাঠাতে সার্ভার FCM সেটআপ প্রয়োজন।'}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Section 3: মেস সেটিংস (Single-source links, no duplication) */}
        {selectedMess && (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#E3E9E4]">
              <h2 className="text-sm font-bold text-[#14201A]">
                {t('settings.messSettings')}
              </h2>
            </div>

            <div className="divide-y divide-[#E3E9E4]">
              <button
                type="button"
                onClick={() => navigate(`/app/meal-settings${messQuery}`)}
                className="w-full min-h-[56px] px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                    <SettingsIcon className="w-4 h-4" />
                  </span>
                  <span className="text-[15px] font-semibold text-[#14201A] truncate">
                    {t('more.mealSettings')}
                  </span>
                </span>
                <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => navigate(`/app/bazar-settings${messQuery}`)}
                className="w-full min-h-[56px] px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                    <ShoppingBasket className="w-4 h-4" />
                  </span>
                  <span className="text-[15px] font-semibold text-[#14201A] truncate">
                    {t('more.bazarSettings')}
                  </span>
                </span>
                <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
              </button>

              {selectedMess.myStatus === 'active' && (
                <button
                  type="button"
                  onClick={() => navigate(`/app/duty${messQuery}`)}
                  className="w-full min-h-[56px] px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span className="w-8 h-8 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                      <ClipboardList className="w-4 h-4" />
                    </span>
                    <span className="text-[15px] font-semibold text-[#14201A] truncate">
                      {t('more.duty')}
                    </span>
                  </span>
                  <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
                </button>
              )}

              {/* Manager-only: Exit auto-confirm days (default 3) */}
              {selectedMess.myStatus === 'active' && selectedMess.myRole === 'manager' && (
                <div className="px-4 sm:px-5 py-4 space-y-2.5">
                  <div>
                    <div className="text-[15px] font-semibold text-[#14201A]">
                      {bi('বিদায় অটো-কনফার্ম সময়সীমা', 'Exit auto-confirm window')}
                    </div>
                    <p className="text-xs text-[#5B6B62] mt-0.5">
                      {bi(
                        'সদস্যের বিদায় অনুরোধে এই সময়ের মধ্যে সাড়া না দিলে স্বয়ংক্রিয়ভাবে নিশ্চিত হবে।',
                        'If you do not act on a member exit request within this period, it auto-confirms.'
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {EXIT_AUTO_CONFIRM_DAY_OPTIONS.map((days) => {
                      const current =
                        selectedMess.exitAutoConfirmDays ?? DEFAULT_EXIT_AUTO_CONFIRM_DAYS;
                      const active = current === days;
                      return (
                        <button
                          key={days}
                          type="button"
                          disabled={exitDaysSaving || !isOnline}
                          onClick={() => {
                            if (active || exitDaysSaving) return;
                            setExitDaysSaving(true);
                            void updateMessExitAutoConfirmDays(selectedMess.id, days)
                              .then((saved) => {
                                patchLocalMess(selectedMess.id, {
                                  exitAutoConfirmDays: saved,
                                });
                                showToast(
                                  bi(
                                    `অটো-কনফার্ম সময়সীমা ${saved} দিন সংরক্ষিত ✓`,
                                    `Auto-confirm window saved: ${saved} day(s) ✓`
                                  )
                                );
                              })
                              .catch(() => {
                                showToast(
                                  bi('সংরক্ষণ করা যায়নি', 'Could not save setting'),
                                  'error'
                                );
                              })
                              .finally(() => setExitDaysSaving(false));
                          }}
                          className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold tabular-nums transition-colors cursor-pointer disabled:opacity-50 ${
                            active
                              ? 'bg-[#0B5D3B] text-white'
                              : 'bg-[#F7F8F5] text-[#14201A] border border-[#E3E9E4] hover:border-[#0B5D3B]/40'
                          }`}
                        >
                          {bi(`${days} দিন`, `${days}d`)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Manager-only: QR/Invite Join Approval (default ON — Prompt 35) */}
              {selectedMess.myStatus === 'active' && selectedMess.myRole === 'manager' && (
                <div className="px-4 sm:px-5 py-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold text-[#14201A]">
                      {bi('যোগদানে অনুমোদন প্রয়োজন', 'Require join approval')}
                    </div>
                    <p className="text-xs text-[#5B6B62] mt-0.5">
                      {selectedMess.joinApprovalRequired !== false
                        ? bi(
                            'চালু (ডিফল্ট): QR/লিংক থেকে আসা অনুরোধ আপনি অনুমোদন করলে তবেই সদস্য যুক্ত হবেন।',
                            'ON (default): QR/link visitors send a request and join after approval.'
                          )
                        : bi(
                            'বন্ধ (অটো-অ্যাপ্রুভাল): QR/লিংক থেকে সরাসরি মেসে যোগ দেওয়া যাবে।',
                            'OFF (auto-approve): QR/link visitors join immediately.'
                          )}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={selectedMess.joinApprovalRequired !== false}
                    disabled={joinApprovalSaving || !isOnline}
                    onClick={() => {
                      const next = selectedMess.joinApprovalRequired === false;
                      setJoinApprovalSaving(true);
                      void updateMessJoinApprovalRequired({
                        messId: selectedMess.id,
                        inviteCode: selectedMess.inviteCode,
                        required: next,
                      })
                        .then((saved) => {
                          patchLocalMess(selectedMess.id, { joinApprovalRequired: saved });
                          showToast(
                            saved
                              ? bi(
                                  'যোগদানে অনুমোদন চালু করা হয়েছে ✓',
                                  'Join approval turned ON ✓'
                                )
                              : bi(
                                  'অটো-অ্যাপ্রুভাল চালু করা হয়েছে ✓',
                                  'Auto-approve turned ON ✓'
                                )
                          );
                        })
                        .catch((err: unknown) => {
                          const msg = (err instanceof Error ? err.message : '').toLowerCase();
                          showToast(
                            msg.includes('permission')
                              ? bi(
                                  'সেটিং সংরক্ষণ করা যায়নি — সার্ভার অনুমতি দেয়নি। পৃষ্ঠাটি রিফ্রেশ করে আবার চেষ্টা করুন।',
                                  'Could not save setting — permission denied. Please refresh and try again.'
                                )
                              : bi(
                                  'সেটিং সংরক্ষণ করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।',
                                  'Could not save setting. Please check your connection and try again.'
                                ),
                            'error'
                          );
                        })
                        .finally(() => setJoinApprovalSaving(false));
                    }}
                    className={`relative w-12 h-7 rounded-full transition-colors shrink-0 cursor-pointer disabled:opacity-50 ${
                      selectedMess.joinApprovalRequired !== false ? 'bg-[#0B5D3B]' : 'bg-[#CBD5CE]'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform ${
                        selectedMess.joinApprovalRequired !== false ? 'left-[22px]' : 'left-0.5'
                      }`}
                    />
                  </button>
                </div>
              )}
            </div>
          </section>
        )}

        </div>

        <div className="lg:col-span-2">
          <ReferralInviteCard />
        </div>
      </main>
    </div>
  );
};
