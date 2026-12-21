import React, { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  CalendarDays,
  Info,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  getMessMonthRange,
  getTodayDhakaYMD,
  isValidHHMM,
} from '../lib/dateUtils';
import { bi, formatTimeLocalized } from '../lib/i18n';
import {
  normalizeBazarSettings,
  type BazarSettings,
} from '../lib/bazarEngine';
import {
  fetchBazarForRange,
  updateMessBazarSettings,
} from '../lib/bazarService';
import { appendAuditLog } from '../lib/auditService';

export const BazarSettingsPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const { selectedMess, messesLoading, patchLocalMess } = useMess();
  const { showToast } = useToast();
  const { lang, t } = usePreferences();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();

  const [draft, setDraft] = useState<BazarSettings>(() =>
    normalizeBazarSettings(selectedMess?.bazarSettings)
  );
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    if (selectedMess) {
      setDraft(normalizeBazarSettings(selectedMess.bazarSettings));
      setFormError(null);
    }
  }, [selectedMess?.id, selectedMess?.bazarSettings]);

  // Check if any pending entries currently exist in the current mess-month
  useEffect(() => {
    if (!selectedMess) return;
    let active = true;
    const range = getMessMonthRange(
      getTodayDhakaYMD(),
      selectedMess.monthStartDay
    );
    fetchBazarForRange(selectedMess.id, range.startDate, range.endDate)
      .then((list) => {
        if (!active) return;
        setPendingCount(list.filter((e) => e.status === 'pending').length);
      })
      .catch(() => {
        // Non-blocking informational check
      });
    return () => {
      active = false;
    };
  }, [selectedMess?.id, selectedMess?.monthStartDay]);


  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="sticky top-[var(--env-bar-height)] lg:top-[calc(var(--env-bar-height)+64px)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-32 rounded-lg bg-[#EAF4EE] animate-pulse" />
        </header>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!selectedMess) {
    return <Navigate to="/app" replace />;
  }

  const isActiveManager =
    selectedMess.myRole === 'manager' && selectedMess.myStatus === 'active';
  const messQuery = `?mess=${selectedMess.id}`;
  const savedSettings = normalizeBazarSettings(selectedMess.bazarSettings);

  const handleCancel = () => {
    setDraft(savedSettings);
    setFormError(null);
    navigate(`/app/bazar${messQuery}`);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !isActiveManager) return;
    if (!isOnline) {
      setFormError(t('common.offlineDisabled'));
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const safeDraft: BazarSettings = {
        ...draft,
        reminderTimes: {
          eveBeforeHHMM: isValidHHMM(draft.reminderTimes.eveBeforeHHMM)
            ? draft.reminderTimes.eveBeforeHHMM
            : '20:00',
          morningOfHHMM: isValidHHMM(draft.reminderTimes.morningOfHHMM)
            ? draft.reminderTimes.morningOfHHMM
            : '07:00',
        },
      };
      const updated = await updateMessBazarSettings(selectedMess.id, safeDraft);
      patchLocalMess(selectedMess.id, { bazarSettings: updated });
      void appendAuditLog(selectedMess.id, {
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || 'ম্যানেজার',
        actorRole: 'manager',
        type: 'settings',
        monthKey: null,
        memberId: null,
        text: 'বাজার ও বুকিং সেটিংস বদলেছেন',
        before: `${savedSettings.approvalRequired ? 'অনুমোদন চালু' : 'অনুমোদন বন্ধ'}, ${savedSettings.bookingMultiPerDay ? 'একাধিক বুকিং' : '১ জন/দিন'}, রিমাইন্ডার ${savedSettings.reminderEnabled ? 'চালু' : 'বন্ধ'}`,
        after: `${updated.approvalRequired ? 'অনুমোদন চালু' : 'অনুমোদন বন্ধ'}, ${updated.bookingMultiPerDay ? 'একাধিক বুকিং' : '১ জন/দিন'}, রিমাইন্ডার ${updated.reminderEnabled ? 'চালু' : 'বন্ধ'}`,
      });
      showToast(t('common.saved'));
    } catch (err) {
      console.error('Failed to save bazar settings:', err);
      setFormError(
        bi(
          lang,
          'সেটিংস সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।',
          'Could not save settings. Please try again.'
        )
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Top Sticky Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:top-[calc(var(--env-bar-height)+64px)] z-30 h-16 bg-white border-b border-[#E3E9E4]">
        <div className="max-w-[1280px] mx-auto h-full px-4 flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(`/app/bazar${messQuery}`)}
            aria-label={t('common.back')}
            className="w-11 h-11 -ml-2 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-[#14201A] truncate">
              {t('more.bazarSettings')}
            </h1>
            <p className="text-xs font-medium text-[#5B6B62] truncate">
              {selectedMess.name}
            </p>
          </div>
        </div>
      </header>
      <OfflineBanner />

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 py-6 space-y-5">
        {!isActiveManager ? (
          /* Read-Only View for Non-Manager Members */
          <div className="space-y-4">
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </span>
                <span className="text-base font-bold text-[#14201A]">
                  {bi(lang, 'সদস্যের বাজার অনুমোদন লাগবে', 'Require approval for member bazar')}
                </span>
              </div>
              <span
                className={`rounded-full px-3.5 py-1 text-xs font-bold shrink-0 ${
                  savedSettings.approvalRequired
                    ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                    : 'bg-[#F1F5F2] text-[#5B6B62]'
                }`}
              >
                {savedSettings.approvalRequired
                  ? bi(lang, 'চালু', 'On')
                  : bi(lang, 'বন্ধ', 'Off')}
              </span>
            </section>

            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                  <CalendarDays className="w-5 h-5" />
                </span>
                <span className="text-base font-bold text-[#14201A]">
                  {bi(lang, 'একদিনে একাধিক বুকিং', 'Multiple bookings per day')}
                </span>
              </div>
              <span
                className={`rounded-full px-3.5 py-1 text-xs font-bold shrink-0 ${
                  savedSettings.bookingMultiPerDay
                    ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                    : 'bg-[#F1F5F2] text-[#5B6B62]'
                }`}
              >
                {savedSettings.bookingMultiPerDay
                  ? bi(lang, 'চালু', 'On')
                  : bi(lang, 'বন্ধ', 'Off')}
              </span>
            </section>

            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                    <Bell className="w-5 h-5" />
                  </span>
                  <span className="text-base font-bold text-[#14201A]">
                    {bi(lang, 'বাজার বুকিং রিমাইন্ডার', 'Bazar booking reminders')}
                  </span>
                </div>
                <span
                  className={`rounded-full px-3.5 py-1 text-xs font-bold shrink-0 ${
                    savedSettings.reminderEnabled
                      ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                      : 'bg-[#F1F5F2] text-[#5B6B62]'
                  }`}
                >
                  {savedSettings.reminderEnabled
                    ? bi(lang, 'চালু', 'On')
                    : bi(lang, 'বন্ধ', 'Off')}
                </span>
              </div>
              {savedSettings.reminderEnabled && (
                <div className="text-xs font-semibold text-[#5B6B62] tabular-nums pl-[52px]">
                  {bi(
                    lang,
                    `আগের সন্ধ্যা ${formatTimeLocalized(savedSettings.reminderTimes.eveBeforeHHMM, lang)} · বাজারের দিন সকাল ${formatTimeLocalized(savedSettings.reminderTimes.morningOfHHMM, lang)}`,
                    `Eve before ${formatTimeLocalized(savedSettings.reminderTimes.eveBeforeHHMM, lang)} · Morning of ${formatTimeLocalized(savedSettings.reminderTimes.morningOfHHMM, lang)}`
                  )}
                </div>
              )}
            </section>
          </div>
        ) : (
          /* Manager Edit Form */
          <form onSubmit={handleSave} noValidate className="space-y-5">
            {formError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3.5 text-sm text-[#DC2626] font-medium flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5" />
                  </span>
                  <span className="text-base font-bold text-[#14201A]">
                    {bi(
                      lang,
                      'সদস্যের বাজার অনুমোদন লাগবে',
                      'Require approval for member bazar'
                    )}
                  </span>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.approvalRequired}
                  disabled={saving || !isOnline}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      approvalRequired: !prev.approvalRequired,
                    }))
                  }
                  className={`min-h-[44px] min-w-[88px] px-3.5 rounded-xl font-bold text-sm transition-colors disabled:opacity-55 shrink-0 cursor-pointer ${
                    draft.approvalRequired
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-[#F1F5F2] text-[#5B6B62] border border-[#D8E2DC]'
                  }`}
                >
                  {draft.approvalRequired
                    ? bi(lang, 'চালু', 'On')
                    : bi(lang, 'বন্ধ', 'Off')}
                </button>
              </div>

              <div className="rounded-xl bg-[#EAF4EE]/70 border border-[#0B5D3B]/15 px-3.5 py-3 text-xs sm:text-sm font-medium text-[#063D27] flex items-start gap-2">
                <Info className="w-4 h-4 text-[#0B5D3B] shrink-0 mt-0.5" />
                <span>
                  {bi(
                    lang,
                    'চালু থাকলে সদস্যদের যোগ করা বাজার ম্যানেজারের অনুমোদনের পর মোট হিসাবে যোগ হবে। ম্যানেজারের বাজার সবসময় সরাসরি অনুমোদিত হয়।',
                    'When enabled, bazar entries added by members only count toward Hisab after manager approval. Manager entries are always auto-approved.'
                  )}
                </span>
              </div>

              {pendingCount > 0 && !draft.approvalRequired && (
                <div className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/30 px-3.5 py-3 text-xs sm:text-sm font-medium text-[#92400E] tabular-nums">
                  {bi(
                    lang,
                    `আগের ${pendingCount}টি অপেক্ষমাণ বাজার আগের মতোই থাকবে — আপনি বাজার পাতা থেকে অনুমোদন বা বাতিল করতে পারবেন।`,
                    `${pendingCount} existing pending entries remain unchanged — you can still approve or reject them from the Bazar tab.`
                  )}
                </div>
              )}
            </section>

            {/* Booking Multi-Per-Day Setting */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                    <CalendarDays className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-base font-bold text-[#14201A]">
                      {bi(lang, 'একদিনে একাধিক বুকিং', 'Multiple shoppers per day')}
                    </span>
                    <span className="block text-xs font-medium text-[#5B6B62]">
                      {bi(
                        lang,
                        'চালু থাকলে এক দিনে একাধিক সদস্য বুক করতে পারবেন (ডিফল্ট: দিনে ১ জন)।',
                        'Allow more than one member to book the same day (default: 1 per day).'
                      )}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.bookingMultiPerDay}
                  disabled={saving || !isOnline}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      bookingMultiPerDay: !prev.bookingMultiPerDay,
                    }))
                  }
                  className={`min-h-[44px] min-w-[88px] px-3.5 rounded-xl font-bold text-sm transition-colors disabled:opacity-55 shrink-0 cursor-pointer ${
                    draft.bookingMultiPerDay
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-[#F1F5F2] text-[#5B6B62] border border-[#D8E2DC]'
                  }`}
                >
                  {draft.bookingMultiPerDay
                    ? bi(lang, 'চালু', 'On')
                    : bi(lang, 'বন্ধ', 'Off')}
                </button>
              </div>
            </section>

            {/* Bazar Booking Reminders Setting */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                    <Bell className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-base font-bold text-[#14201A]">
                      {bi(lang, 'বাজার বুকিং রিমাইন্ডার', 'Bazar booking reminders')}
                    </span>
                    <span className="block text-xs font-medium text-[#5B6B62]">
                      {bi(
                        lang,
                        'বুক করা সদস্য ও ম্যানেজারকে বাজারের আগে মনে করিয়ে দেবে।',
                        'Remind booked shoppers and manager before bazar time.'
                      )}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.reminderEnabled}
                  disabled={saving || !isOnline}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      reminderEnabled: !prev.reminderEnabled,
                    }))
                  }
                  className={`min-h-[44px] min-w-[88px] px-3.5 rounded-xl font-bold text-sm transition-colors disabled:opacity-55 shrink-0 cursor-pointer ${
                    draft.reminderEnabled
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-[#F1F5F2] text-[#5B6B62] border border-[#D8E2DC]'
                  }`}
                >
                  {draft.reminderEnabled
                    ? bi(lang, 'চালু', 'On')
                    : bi(lang, 'বন্ধ', 'Off')}
                </button>
              </div>

              {draft.reminderEnabled && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label
                      htmlFor="rem-eve-time"
                      className="block text-xs font-bold text-[#5B6B62] mb-1.5"
                    >
                      {bi(lang, 'আগের দিন সন্ধ্যা', 'Evening before')}
                    </label>
                    <input
                      id="rem-eve-time"
                      type="time"
                      value={draft.reminderTimes.eveBeforeHHMM}
                      disabled={saving || !isOnline}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          reminderTimes: {
                            ...prev.reminderTimes,
                            eveBeforeHHMM: e.target.value,
                          },
                        }))
                      }
                      className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-sm font-bold text-[#14201A] tabular-nums focus:outline-none focus:border-[#0B5D3B]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="rem-morn-time"
                      className="block text-xs font-bold text-[#5B6B62] mb-1.5"
                    >
                      {bi(lang, 'বাজারের দিন সকাল', 'Morning of bazar')}
                    </label>
                    <input
                      id="rem-morn-time"
                      type="time"
                      value={draft.reminderTimes.morningOfHHMM}
                      disabled={saving || !isOnline}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          reminderTimes: {
                            ...prev.reminderTimes,
                            morningOfHHMM: e.target.value,
                          },
                        }))
                      }
                      className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-sm font-bold text-[#14201A] tabular-nums focus:outline-none focus:border-[#0B5D3B]"
                    />
                  </div>
                </div>
              )}

              <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3.5 py-2.5 text-xs font-medium text-[#5B6B62] flex items-start gap-2">
                <Info className="w-4 h-4 text-[#0B5D3B] shrink-0 mt-0.5" />
                <span>
                  {bi(
                    lang,
                    'অ্যাপ খোলা বা চালু থাকলে রিমাইন্ডার নোটিফিকেশন বেল-এ আসবে। অ্যাপ বন্ধ অবস্থায় সার্ভার পুশ এখনো চালু করা হয়নি।',
                    'Reminders appear in the in-app notification bell when the app is open. Background server push is not enabled yet.'
                  )}
                </span>
              </div>
            </section>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="submit"
                disabled={saving || !isOnline}
                title={!isOnline ? t('common.offlineDisabled') : undefined}
                className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {saving && <Loader2 className="w-5 h-5 animate-spin" />}
                <span>{t('common.save')}</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleCancel}
                className="flex-1 min-h-[48px] px-5 rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
};
