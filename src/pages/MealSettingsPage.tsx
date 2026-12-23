import React, { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ClipboardCheck,
  Clock,
  Inbox,
  Info,
  Loader2,
  Minus,
  Plus,
  Scale,
} from 'lucide-react';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { isValidHHMM } from '../lib/dateUtils';
import { bi, formatTimeLocalized } from '../lib/i18n';
import {
  ALLOWED_MEAL_WEIGHTS,
  formatMealNumber,
  getEnabledMeals,
  MAX_AUTO_APPROVE_GUESTS,
  MEAL_LABELS,
  normalizeMealSettings,
  type MealSettings,
  type MealType,
  type MealWeight,
} from '../lib/mealEngine';
import { updateMessMealSettings } from '../lib/mealService';
import { appendAuditLog } from '../lib/auditService';

export const MealSettingsPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const { selectedMess, messesLoading, patchLocalMess } = useMess();
  const { showToast } = useToast();
  const { lang, t } = usePreferences();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();

  const [draft, setDraft] = useState<MealSettings>(() =>
    normalizeMealSettings(selectedMess?.mealSettings)
  );
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedMess) {
      setDraft(normalizeMealSettings(selectedMess.mealSettings));
      setFormError(null);
    }
  }, [selectedMess?.id, selectedMess?.mealSettings]);


  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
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
  const messQuery = '';
  const savedSettings = selectedMess.mealSettings;
  const visibleMealsInReadOnly = getEnabledMeals(savedSettings);

  const setWeight = (meal: MealType, weight: MealWeight) => {
    setDraft((prev) => ({
      ...prev,
      weights: { ...prev.weights, [meal]: weight },
    }));
  };

  const setCutoff = (meal: MealType, hhmm: string) => {
    setDraft((prev) => ({
      ...prev,
      cutoffs: { ...prev.cutoffs, [meal]: hhmm },
    }));
  };

  const handleCancel = () => {
    setDraft(normalizeMealSettings(savedSettings));
    setFormError(null);
    navigate(`/app/meal${messQuery}`);
  };

  const mealLabelFull = (meal: MealType) => {
    if (lang === 'en') {
      return meal === 'breakfast'
        ? t('home.breakfast')
        : meal === 'lunch'
          ? t('home.lunch')
          : t('home.dinner');
    }
    return MEAL_LABELS[meal].full;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !isActiveManager) return;
    if (!isOnline) {
      setFormError(t('common.offlineDisabled'));
      return;
    }

    if (
      !isValidHHMM(draft.cutoffs.breakfast) ||
      !isValidHHMM(draft.cutoffs.lunch) ||
      !isValidHHMM(draft.cutoffs.dinner) ||
      !isValidHHMM(draft.surveyAutoTimeHHMM)
    ) {
      setFormError(bi(lang, 'সঠিক সময় দিন।', 'Enter valid times.'));
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const updated = await updateMessMealSettings(selectedMess.id, draft);
      patchLocalMess(selectedMess.id, { mealSettings: updated });
      const summarize = (s: MealSettings) =>
        `মোড: ${s.mealMode === 'manual' ? 'ম্যানুয়াল' : 'অটো'}, মন্তব্য বক্স: ${s.allowMemberMealComment ? 'চালু' : 'বন্ধ'}, সকাল: ${s.breakfastEnabled ? 'চালু' : 'বন্ধ'}, ওজন (${s.weights.breakfast}/${s.weights.lunch}/${s.weights.dinner}), সময় (${s.cutoffs.breakfast}/${s.cutoffs.lunch}/${s.cutoffs.dinner}), অনুরোধ অনুমোদন: ${s.requireApprovalForRequests ? 'হ্যাঁ' : 'না'}, অতিথি সীমা: ${s.autoApproveGuestMax}, স্বয়ংক্রিয় জরিপ: ${s.surveyAutoEnabled ? s.surveyAutoTimeHHMM : 'বন্ধ'}`;
      void appendAuditLog(selectedMess.id, {
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || 'ম্যানেজার',
        actorRole: 'manager',
        type: 'settings',
        monthKey: null,
        memberId: null,
        text: 'মিল সেটিংস বদলেছেন',
        before: summarize(savedSettings),
        after: summarize(updated),
      });
      showToast(t('common.saved'));
    } catch (err) {
      console.error('Failed to save meal settings:', err);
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

  const editableMeals: MealType[] = draft.breakfastEnabled
    ? ['breakfast', 'lunch', 'dinner']
    : ['lunch', 'dinner'];

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Top Sticky Header */}
      <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4]">
        <div className="max-w-[1280px] mx-auto h-full px-4 flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(`/app/more${messQuery}`)}
            aria-label={t('common.back')}
            className="w-11 h-11 -ml-2 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-[#14201A] truncate">
              {t('more.mealSettings')}
            </h1>
            <p className="text-xs font-medium text-[#5B6B62] truncate">
              {selectedMess.name}
            </p>
          </div>
        </div>
      </header>
      <OfflineBanner />

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
        {!isActiveManager ? (
          /* Read-Only View for Non-Manager Members */
          <div className="space-y-4">
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft divide-y divide-[#E3E9E4] overflow-hidden">
              <div className="px-5 py-3.5 flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-[#14201A]">
                  {bi(lang, 'মিল এন্ট্রি মোড', 'Meal entry mode')}
                </span>
                <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-3 py-1 text-xs font-bold">
                  {savedSettings.mealMode === 'manual'
                    ? bi(lang, 'ম্যানুয়াল (ডিফল্ট বন্ধ)', 'Manual (default OFF)')
                    : bi(lang, 'অটো (ডিফল্ট চালু)', 'Auto (default ON)')}
                </span>
              </div>
              <div className="px-5 py-3.5 flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-[#14201A]">
                  {bi(lang, 'সদস্যদের মিল মন্তব্য বক্স', 'Member meal comment box')}
                </span>
                <span className="text-xs font-bold text-[#0B5D3B]">
                  {savedSettings.allowMemberMealComment !== false
                    ? bi(lang, 'চালু', 'On')
                    : bi(lang, 'বন্ধ', 'Off')}
                </span>
              </div>
            </section>

            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft divide-y divide-[#E3E9E4] overflow-hidden">
              <div className="px-5 py-4 flex items-center gap-2">
                <Scale className="w-5 h-5 text-[#0B5D3B]" />
                <h2 className="text-base font-bold text-[#14201A]">
                  {bi(lang, 'মিলের ওজন', 'Meal weights')}
                </h2>
              </div>

              {visibleMealsInReadOnly.map((meal) => (
                <div
                  key={meal}
                  className="px-5 py-3.5 flex items-center justify-between gap-3"
                >
                  <span className="text-base font-semibold text-[#14201A]">
                    {mealLabelFull(meal)}
                  </span>
                  <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-3 py-1 text-sm font-bold tabular-nums">
                    {formatMealNumber(savedSettings.weights[meal])}{' '}
                    {bi(lang, 'মিল', 'meals')}
                  </span>
                </div>
              ))}
            </section>

            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft divide-y divide-[#E3E9E4] overflow-hidden">
              <div className="px-5 py-4 flex items-center gap-2">
                <Clock className="w-5 h-5 text-[#0B5D3B]" />
                <h2 className="text-base font-bold text-[#14201A]">
                  {bi(lang, 'মিল বন্ধের শেষ সময়', 'Meal cutoff times')}
                </h2>
              </div>

              {visibleMealsInReadOnly.map((meal) => (
                <div
                  key={meal}
                  className="px-5 py-3.5 flex items-center justify-between gap-3"
                >
                  <span className="text-base font-semibold text-[#14201A]">
                    {meal === 'breakfast'
                      ? bi(lang, 'সকাল (আগের রাত)', 'Breakfast (prev. night)')
                      : mealLabelFull(meal)}
                  </span>
                  <span className="text-sm font-bold text-[#14201A] tabular-nums">
                    {meal === 'breakfast'
                      ? bi(
                          lang,
                          `আগের ${formatTimeLocalized(savedSettings.cutoffs.breakfast, 'bn')}`,
                          `Prev. ${formatTimeLocalized(savedSettings.cutoffs.breakfast, 'en')}`
                        )
                      : formatTimeLocalized(savedSettings.cutoffs[meal], lang)}
                  </span>
                </div>
              ))}
            </section>

            {/* Read-Only Meal Request Rules */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft divide-y divide-[#E3E9E4] overflow-hidden">
              <div className="px-5 py-4 flex items-center gap-2">
                <Inbox className="w-5 h-5 text-[#0B5D3B]" />
                <h2 className="text-base font-bold text-[#14201A]">
                  {bi(lang, 'মিল অনুরোধ নিয়ম', 'Meal request rules')}
                </h2>
              </div>

              <div className="px-5 py-3.5 flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-[#14201A]">
                  {bi(lang, 'সব অনুরোধে অনুমোদন', 'Require approval for requests')}
                </span>
                <span className="text-xs font-bold text-[#0B5D3B]">
                  {savedSettings.requireApprovalForRequests
                    ? bi(lang, 'চালু', 'On')
                    : bi(lang, 'বন্ধ (সরাসরি হবে)', 'Off (auto-approves)')}
                </span>
              </div>

              <div className="px-5 py-3.5 flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-[#14201A]">
                  {bi(lang, 'স্বয়ংক্রিয় অতিথি মিল সীমা', 'Auto-approve guest limit')}
                </span>
                <span className="text-xs font-bold text-[#14201A] tabular-nums">
                  {savedSettings.autoApproveGuestMax === 0
                    ? bi(lang, 'বন্ধ', 'Off')
                    : bi(lang, `সর্বোচ্চ +${savedSettings.autoApproveGuestMax}`, `Up to +${savedSettings.autoApproveGuestMax}`)}
                </span>
              </div>

              <div className="px-5 py-3.5 flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-[#14201A]">
                  {bi(lang, 'পেছনের তারিখে অনুরোধ', 'Past-date requests')}
                </span>
                <span className="text-xs font-bold text-[#14201A]">
                  {savedSettings.allowPastDateRequests
                    ? bi(lang, 'চালু', 'Allowed')
                    : bi(lang, 'বন্ধ', 'Disabled')}
                </span>
              </div>
            </section>

            {/* Read-Only Daily Meal Survey */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft divide-y divide-[#E3E9E4] overflow-hidden">
              <div className="px-5 py-4 flex items-center gap-2">
                <ClipboardCheck className="w-5 h-5 text-[#0B5D3B]" />
                <h2 className="text-base font-bold text-[#14201A]">
                  {bi(lang, 'দৈনিক মিল জরিপ', 'Daily meal survey')}
                </h2>
              </div>

              <div className="px-5 py-3.5 flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-[#14201A]">
                  {bi(lang, 'স্বয়ংক্রিয় দৈনিক জরিপ', 'Auto daily survey')}
                </span>
                <span className="text-xs font-bold text-[#14201A] tabular-nums">
                  {savedSettings.surveyAutoEnabled
                    ? formatTimeLocalized(savedSettings.surveyAutoTimeHHMM, lang)
                    : bi(lang, 'বন্ধ', 'Off')}
                </span>
              </div>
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

            {/* Meal Entry Mode Selector (Auto / Manual) + Member Comment Box */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4">
              <div>
                <h2 className="text-base font-bold text-[#14201A]">
                  {bi(lang, 'মিল এন্ট্রি মোড', 'Meal entry mode')}
                </h2>
                <p className="mt-0.5 text-xs text-[#5B6B62]">
                  {bi(
                    lang,
                    'অটো: না বদলালে সবার মিল চালু থাকবে। ম্যানুয়াল: চালু না করা পর্যন্ত মিল বন্ধ থাকবে।',
                    'Auto: meals stay ON unless turned off. Manual: meals stay OFF until turned on.'
                  )}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(['auto', 'manual'] as const).map((mode) => {
                  const active = draft.mealMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      disabled={saving || !isOnline}
                      onClick={() => setDraft((prev) => ({ ...prev, mealMode: mode }))}
                      aria-pressed={active}
                      className={`min-h-[60px] px-4 py-3 rounded-xl border text-left transition-colors disabled:opacity-55 cursor-pointer ${
                        active
                          ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#063D27]'
                          : 'bg-[#F7F8F5] border-[#E3E9E4] text-[#14201A] hover:bg-[#EAF4EE]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold">
                          {mode === 'auto'
                            ? bi(lang, 'অটো (Auto)', 'Auto')
                            : bi(lang, 'ম্যানুয়াল (Manual)', 'Manual')}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            active
                              ? 'bg-[#0B5D3B] text-white'
                              : 'bg-white border border-[#D8E2DC] text-[#5B6B62]'
                          }`}
                        >
                          {active
                            ? bi(lang, 'নির্বাচিত', 'Selected')
                            : mode === 'auto'
                              ? bi(lang, 'ডিফল্ট চালু', 'Default ON')
                              : bi(lang, 'ডিফল্ট বন্ধ', 'Default OFF')}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#5B6B62]">
                        {mode === 'auto'
                          ? bi(lang, 'নিয়মিত মেসের জন্য — শুধু অফ করলেই বন্ধ হবে', 'Best for regular messes — toggle off when absent')
                          : bi(lang, 'যাঁরা প্রতিদিন আলাদা মিল অন করেন তাঁদের জন্য', 'Best when members opt in each day')}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#E3E9E4]">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#14201A]">
                    {bi(lang, 'সদস্যদের মিল মন্তব্য বক্স', 'Member meal comment box')}
                  </div>
                  <div className="text-xs text-[#5B6B62]">
                    {bi(
                      lang,
                      'মিল পাতায় সদস্যরা ছোট নোট লিখতে পারবেন (যেমন: দেরিতে খাব, ডিম ছাড়া)।',
                      'Members can leave a short daily note (e.g. eating late, no egg).'
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.allowMemberMealComment}
                  disabled={saving || !isOnline}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      allowMemberMealComment: !prev.allowMemberMealComment,
                    }))
                  }
                  className={`min-h-[44px] min-w-[82px] px-3 rounded-xl font-bold text-sm transition-colors shrink-0 disabled:opacity-55 cursor-pointer ${
                    draft.allowMemberMealComment
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-[#F1F5F2] text-[#5B6B62] border border-[#D8E2DC]'
                  }`}
                >
                  {draft.allowMemberMealComment
                    ? bi(lang, 'চালু', 'On')
                    : bi(lang, 'বন্ধ', 'Off')}
                </button>
              </div>
            </section>

            {/* Breakfast Enable Toggle */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 flex items-center justify-between gap-4">
              <span className="text-base font-bold text-[#14201A]">
                {bi(lang, 'সকালের মিল আছে', 'Breakfast enabled')}
              </span>

              <button
                type="button"
                role="switch"
                aria-checked={draft.breakfastEnabled}
                disabled={saving || !isOnline}
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    breakfastEnabled: !prev.breakfastEnabled,
                  }))
                }
                className={`min-h-[44px] min-w-[88px] px-3.5 rounded-xl font-bold text-sm transition-colors disabled:opacity-55 cursor-pointer ${
                  draft.breakfastEnabled
                    ? 'bg-[#0B5D3B] text-white'
                    : 'bg-[#F1F5F2] text-[#5B6B62] border border-[#D8E2DC]'
                }`}
              >
                {draft.breakfastEnabled
                  ? bi(lang, 'চালু', 'On')
                  : bi(lang, 'বন্ধ', 'Off')}
              </button>
            </section>

            {/* Meal Weights Segmented Controls */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-5">
              <div className="flex items-center gap-2">
                <Scale className="w-5 h-5 text-[#0B5D3B]" />
                <h2 className="text-base font-bold text-[#14201A]">
                  {bi(lang, 'মিলের ওজন', 'Meal weights')}
                </h2>
              </div>

              {editableMeals.map((meal) => (
                <div key={meal} className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-[#14201A]">
                      {mealLabelFull(meal)}
                    </span>
                    <span className="text-xs font-semibold text-[#0B5D3B] tabular-nums">
                      {formatMealNumber(draft.weights[meal])}{' '}
                      {bi(lang, 'মিল', 'meals')}
                    </span>
                  </div>

                  <div className="grid grid-cols-5 gap-1.5">
                    {ALLOWED_MEAL_WEIGHTS.map((w) => {
                      const active = draft.weights[meal] === w;
                      return (
                        <button
                          key={w}
                          type="button"
                          disabled={saving || !isOnline}
                          onClick={() => setWeight(meal, w)}
                          className={`min-h-[44px] rounded-xl text-sm font-bold tabular-nums transition-colors disabled:opacity-55 cursor-pointer ${
                            active
                              ? 'bg-[#0B5D3B] text-white'
                              : 'bg-[#F7F8F5] border border-[#E3E9E4] text-[#14201A] hover:bg-[#EAF4EE]'
                          }`}
                        >
                          {w}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              <div className="rounded-xl bg-[#EAF4EE]/70 border border-[#0B5D3B]/15 px-3.5 py-3 text-xs sm:text-sm font-medium text-[#063D27] flex items-start gap-2">
                <Info className="w-4 h-4 text-[#0B5D3B] shrink-0 mt-0.5" />
                <span>
                  {bi(
                    lang,
                    'নতুন ওজন আজ থেকে কার্যকর হবে, আগের হিসাব বদলাবে না।',
                    'New weights take effect from today; past records remain unchanged.'
                  )}
                </span>
              </div>
            </section>

            {/* Cutoff Times */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-[#0B5D3B]" />
                <h2 className="text-base font-bold text-[#14201A]">
                  {bi(lang, 'মিল বন্ধের শেষ সময়', 'Meal cutoff times')}
                </h2>
              </div>

              {editableMeals.map((meal) => (
                <div
                  key={meal}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-[#E3E9E4] first:border-t-0 first:pt-0"
                >
                  <div>
                    <label
                      htmlFor={`cutoff-${meal}`}
                      className="block text-sm font-bold text-[#14201A]"
                    >
                      {meal === 'breakfast'
                        ? bi(lang, 'সকাল (আগের রাত)', 'Breakfast (prev. night)')
                        : mealLabelFull(meal)}
                    </label>
                    <span className="text-xs font-medium text-[#5B6B62] tabular-nums">
                      {meal === 'breakfast'
                        ? bi(
                            lang,
                            `আগের ${formatTimeLocalized(draft.cutoffs.breakfast, 'bn')}`,
                            `Prev. ${formatTimeLocalized(draft.cutoffs.breakfast, 'en')}`
                          )
                        : formatTimeLocalized(draft.cutoffs[meal], lang)}
                    </span>
                  </div>

                  <input
                    id={`cutoff-${meal}`}
                    type="time"
                    required
                    value={draft.cutoffs[meal]}
                    onChange={(e) => setCutoff(meal, e.target.value)}
                    disabled={saving || !isOnline}
                    className="min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base font-semibold tabular-nums focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                  />
                </div>
              ))}
            </section>

            {/* Meal Request Rules */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Inbox className="w-5 h-5 text-[#0B5D3B]" />
                <h2 className="text-base font-bold text-[#14201A]">
                  {bi(lang, 'মিল অনুরোধ নিয়ম', 'Meal request rules')}
                </h2>
              </div>

              {/* requireApprovalForRequests */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#14201A]">
                    {bi(lang, 'সব অনুরোধে অনুমোদন', 'Require approval for all requests')}
                  </div>
                  <div className="text-xs text-[#5B6B62]">
                    {bi(
                      lang,
                      'বন্ধ করলে সদস্য নিজের অনুরোধ সরাসরি অনুমোদিত হবে।',
                      'When off, member self-requests auto-approve.'
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.requireApprovalForRequests}
                  disabled={saving || !isOnline}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      requireApprovalForRequests: !prev.requireApprovalForRequests,
                    }))
                  }
                  className={`min-h-[44px] min-w-[82px] px-3 rounded-xl font-bold text-sm transition-colors shrink-0 disabled:opacity-55 cursor-pointer ${
                    draft.requireApprovalForRequests
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-[#F1F5F2] text-[#5B6B62] border border-[#D8E2DC]'
                  }`}
                >
                  {draft.requireApprovalForRequests
                    ? bi(lang, 'চালু', 'On')
                    : bi(lang, 'বন্ধ', 'Off')}
                </button>
              </div>

              {/* autoApproveGuestMax */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#E3E9E4]">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#14201A]">
                    {bi(lang, 'স্বয়ংক্রিয় অতিথি মিল সীমা', 'Auto-approve guest limit')}
                  </div>
                  <div className="text-xs text-[#5B6B62]">
                    {bi(
                      lang,
                      '0 = ম্যানেজার অনুমোদন লাগবে · ১–১০ হলে ওই সংখ্যার অতিথি সরাসরি যোগ হবে',
                      '0 = needs approval · 1–10 auto-approves up to that count'
                    )}
                  </div>
                </div>
                <div className="inline-flex items-center gap-1.5 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-1">
                  <button
                    type="button"
                    disabled={saving || !isOnline || draft.autoApproveGuestMax <= 0}
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        autoApproveGuestMax: Math.max(0, prev.autoApproveGuestMax - 1),
                      }))
                    }
                    className="w-10 h-10 rounded-lg bg-white border border-[#E3E9E4] text-[#14201A] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-9 text-center text-sm font-bold tabular-nums text-[#14201A]">
                    {draft.autoApproveGuestMax}
                  </span>
                  <button
                    type="button"
                    disabled={
                      saving ||
                      !isOnline ||
                      draft.autoApproveGuestMax >= MAX_AUTO_APPROVE_GUESTS
                    }
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        autoApproveGuestMax: Math.min(
                          MAX_AUTO_APPROVE_GUESTS,
                          prev.autoApproveGuestMax + 1
                        ),
                      }))
                    }
                    className="w-10 h-10 rounded-lg bg-white border border-[#E3E9E4] text-[#14201A] flex items-center justify-center disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* allowPastDateRequests */}
              <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#E3E9E4]">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#14201A]">
                    {bi(lang, 'পেছনের তারিখে অনুরোধ', 'Allow past-date requests')}
                  </div>
                  <div className="text-xs text-[#5B6B62]">
                    {bi(
                      lang,
                      'খোলা মাসের আগের তারিখে সদস্য অনুরোধ করতে পারবেন',
                      'Allow members to request changes for open past dates'
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.allowPastDateRequests}
                  disabled={saving || !isOnline}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      allowPastDateRequests: !prev.allowPastDateRequests,
                    }))
                  }
                  className={`min-h-[44px] min-w-[82px] px-3 rounded-xl font-bold text-sm transition-colors shrink-0 disabled:opacity-55 cursor-pointer ${
                    draft.allowPastDateRequests
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-[#F1F5F2] text-[#5B6B62] border border-[#D8E2DC]'
                  }`}
                >
                  {draft.allowPastDateRequests
                    ? bi(lang, 'চালু', 'On')
                    : bi(lang, 'বন্ধ', 'Off')}
                </button>
              </div>

              {/* autoExpireRequests */}
              <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#E3E9E4]">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#14201A]">
                    {bi(lang, 'অপেক্ষমাণ অনুরোধ মেয়াদ শেষ', 'Auto-expire stale requests')}
                  </div>
                  <div className="text-xs text-[#5B6B62]">
                    {bi(
                      lang,
                      'নির্ধারিত তারিখের ২ দিন পর অপেক্ষমাণ অনুরোধের মেয়াদ শেষ হবে',
                      'Auto-expire pending requests 2 days after target date'
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.autoExpireRequests}
                  disabled={saving || !isOnline}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      autoExpireRequests: !prev.autoExpireRequests,
                    }))
                  }
                  className={`min-h-[44px] min-w-[82px] px-3 rounded-xl font-bold text-sm transition-colors shrink-0 disabled:opacity-55 cursor-pointer ${
                    draft.autoExpireRequests
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-[#F1F5F2] text-[#5B6B62] border border-[#D8E2DC]'
                  }`}
                >
                  {draft.autoExpireRequests
                    ? bi(lang, 'চালু', 'On')
                    : bi(lang, 'বন্ধ', 'Off')}
                </button>
              </div>
            </section>

            {/* Daily Meal Survey Settings */}

            {/* Prompt 23: standing plan + leave fixed-cost rules */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4">
              <h2 className="text-base font-bold text-[#14201A]">
                {bi(lang, 'নিয়মিত প্ল্যান ও ছুটি', 'Standing plan & leave')}
              </h2>

              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#14201A]">
                    {bi(lang, 'সদস্য নিজের প্ল্যান বদলাতে পারবেন', 'Members can edit own plan')}
                  </div>
                  <div className="text-xs text-[#5B6B62]">
                    {bi(
                      lang,
                      'বন্ধ করলে প্ল্যান বদলে ম্যানেজারের অনুমোদন লাগবে।',
                      'When off, plan changes need manager approval.'
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.planSelfEdit}
                  disabled={saving || !isOnline}
                  onClick={() =>
                    setDraft((prev) => ({ ...prev, planSelfEdit: !prev.planSelfEdit }))
                  }
                  className={`min-h-[44px] min-w-[82px] px-3 rounded-xl font-bold text-sm transition-colors shrink-0 disabled:opacity-55 cursor-pointer ${
                    draft.planSelfEdit
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-[#F1F5F2] text-[#5B6B62] border border-[#D8E2DC]'
                  }`}
                >
                  {draft.planSelfEdit ? bi(lang, 'চালু', 'On') : bi(lang, 'বন্ধ', 'Off')}
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#E3E9E4]">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#14201A]">
                    {bi(lang, 'ছুটির দিনে ফিক্সড খরচ', 'Fixed cost on leave days')}
                  </div>
                  <div className="text-xs text-[#5B6B62]">
                    {bi(
                      lang,
                      'চালু = ছুটির দিনেও পুরো ভাগ · বন্ধ = উপস্থিত দিন অনুযায়ী সমান-ভাগ কমবে (রুম/কাস্টম ভাগ বদলাবে না)।',
                      'On = full share on leave days · Off = equal share prorated by days present (room/custom unchanged).'
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.leaveFixedCost === 'count'}
                  disabled={saving || !isOnline}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      leaveFixedCost: prev.leaveFixedCost === 'count' ? 'prorata' : 'count',
                    }))
                  }
                  className={`min-h-[44px] min-w-[82px] px-3 rounded-xl font-bold text-sm transition-colors shrink-0 disabled:opacity-55 cursor-pointer ${
                    draft.leaveFixedCost === 'count'
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-[#F1F5F2] text-[#5B6B62] border border-[#D8E2DC]'
                  }`}
                >
                  {draft.leaveFixedCost === 'count'
                    ? bi(lang, 'চালু', 'On')
                    : bi(lang, 'বন্ধ', 'Off')}
                </button>
              </div>
            </section>

            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-5 h-5 text-[#0B5D3B]" />
                <h2 className="text-base font-bold text-[#14201A]">
                  {bi(lang, 'দৈনিক মিল জরিপ', 'Daily meal survey')}
                </h2>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#14201A]">
                    {bi(lang, 'স্বয়ংক্রিয় দৈনিক জরিপ', 'Scheduled daily survey')}
                  </div>
                  <div className="text-xs text-[#5B6B62]">
                    {bi(
                      lang,
                      'প্রতিদিন নির্ধারিত সময়ে আগামীকালের জন্য "আজ কার কত মিল" জরিপ শুরু হবে',
                      'Automatically starts tomorrow’s meal survey daily at set time'
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.surveyAutoEnabled}
                  disabled={saving || !isOnline}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      surveyAutoEnabled: !prev.surveyAutoEnabled,
                    }))
                  }
                  className={`min-h-[44px] min-w-[82px] px-3 rounded-xl font-bold text-sm transition-colors shrink-0 disabled:opacity-55 cursor-pointer ${
                    draft.surveyAutoEnabled
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-[#F1F5F2] text-[#5B6B62] border border-[#D8E2DC]'
                  }`}
                >
                  {draft.surveyAutoEnabled
                    ? bi(lang, 'চালু', 'On')
                    : bi(lang, 'বন্ধ', 'Off')}
                </button>
              </div>

              {draft.surveyAutoEnabled && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-3 border-t border-[#E3E9E4]">
                  <div>
                    <label
                      htmlFor="survey-auto-time"
                      className="block text-sm font-bold text-[#14201A]"
                    >
                      {bi(lang, 'জরিপ শুরুর সময়', 'Survey trigger time')}
                    </label>
                    <span className="text-xs font-medium text-[#5B6B62] tabular-nums">
                      {formatTimeLocalized(draft.surveyAutoTimeHHMM, lang)}
                    </span>
                  </div>
                  <input
                    id="survey-auto-time"
                    type="time"
                    required
                    value={draft.surveyAutoTimeHHMM}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        surveyAutoTimeHHMM: e.target.value,
                      }))
                    }
                    disabled={saving || !isOnline}
                    className="min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base font-semibold tabular-nums focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                  />
                </div>
              )}
            </section>

            {/* Explicit Save / Cancel Actions */}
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
