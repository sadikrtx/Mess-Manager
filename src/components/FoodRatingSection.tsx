import React, { useEffect, useState } from 'react';
import { Check, Loader2, ShieldCheck, Sparkles, Star } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  buildFoodRatingId,
  MEAL_SLOT_LABELS,
  MENU_CONSTRAINTS,
  type FoodRatingAggregate,
  type MealSlot,
  type ResolvedDayMenu,
} from '../lib/menuEngine';
import { fetchMyFoodRatingBallot, submitFoodRating } from '../lib/menuService';

interface FoodRatingSectionProps {
  messId: string;
  dateYMD: string;
  todayYMD: string;
  actorUid: string;
  breakfastEnabled: boolean;
  isOnline: boolean;
  resolvedMenu: ResolvedDayMenu;
  ratingsById: Map<string, FoodRatingAggregate>;
  onOpenAllRatings: () => void;
}

export const FoodRatingSection: React.FC<FoodRatingSectionProps> = ({
  messId,
  dateYMD,
  todayYMD,
  actorUid,
  breakfastEnabled,
  isOnline,
  resolvedMenu,
  ratingsById,
  onOpenAllRatings,
}) => {
  const { lang, bi, t } = usePreferences();
  const { showToast } = useToast();

  const availableSlots: MealSlot[] = breakfastEnabled
    ? ['breakfast', 'lunch', 'dinner']
    : ['lunch', 'dinner'];

  const [selectedMeal, setSelectedMeal] = useState<MealSlot>('lunch');
  const [stars, setStars] = useState<1 | 2 | 3 | 4 | 5 | 0>(0);
  const [comment, setComment] = useState('');
  const [hasExistingBallot, setHasExistingBallot] = useState(false);
  const [loadingBallot, setLoadingBallot] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Ensure selectedMeal is valid when breakfast is toggled off
  useEffect(() => {
    if (!breakfastEnabled && selectedMeal === 'breakfast') {
      setSelectedMeal('lunch');
    }
  }, [breakfastEnabled, selectedMeal]);

  // Load current user's own private ballot (strict owner-only read)
  useEffect(() => {
    if (!actorUid || dateYMD > todayYMD) return;
    let active = true;
    setLoadingBallot(true);
    fetchMyFoodRatingBallot(messId, dateYMD, selectedMeal, actorUid)
      .then((ballot) => {
        if (!active) return;
        if (ballot) {
          setStars(ballot.stars);
          setComment(ballot.comment ?? '');
          setHasExistingBallot(true);
        } else {
          setStars(0);
          setComment('');
          setHasExistingBallot(false);
        }
      })
      .catch(() => {
        if (active) {
          setStars(0);
          setComment('');
          setHasExistingBallot(false);
        }
      })
      .finally(() => {
        if (active) setLoadingBallot(false);
      });
    return () => {
      active = false;
    };
  }, [messId, dateYMD, todayYMD, selectedMeal, actorUid]);

  if (dateYMD > todayYMD) {
    return null;
  }

  const ratingId = buildFoodRatingId(dateYMD, selectedMeal);
  const aggregate = ratingsById.get(ratingId) ?? null;
  const currentMenuText = resolvedMenu[selectedMeal].trim();
  const isSpecial = resolvedMenu.specialFlags[selectedMeal];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || stars < 1) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setSubmitting(true);
    try {
      await submitFoodRating({
        messId,
        date: dateYMD,
        meal: selectedMeal,
        menuText: currentMenuText,
        stars: stars as 1 | 2 | 3 | 4 | 5,
        comment,
        actorUid,
      });
      setHasExistingBallot(true);
      showToast(
        bi('আপনার গোপন রেটিং সংরক্ষণ হয়েছে ✓', 'Your anonymous rating is saved ✓')
      );
    } catch (err) {
      console.error('Submit food rating failed:', err);
      showToast(
        bi('রেটিং পাঠানো যায়নি। আবার চেষ্টা করুন।', 'Could not save rating. Please try again.'),
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 sm:p-5 space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
            <Star className="w-4 h-4 fill-[#F97316]" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-[#14201A] truncate">
              {bi('খাবারের রেটিং দিন (গোপন)', 'Rate this meal (anonymous)')}
            </h3>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenAllRatings}
          className="text-xs font-bold text-[#0B5D3B] hover:underline shrink-0 min-h-[36px] px-1 cursor-pointer"
        >
          {bi('সব রেটিং', 'All ratings')}
        </button>
      </div>

      {/* Meal Slot Selector Pills */}
      <div className="flex items-center gap-2">
        {availableSlots.map((slot) => {
          const active = selectedMeal === slot;
          const slotAgg = ratingsById.get(buildFoodRatingId(dateYMD, slot));
          return (
            <button
              key={slot}
              type="button"
              onClick={() => setSelectedMeal(slot)}
              className={`flex-1 min-h-[44px] px-2.5 rounded-xl border text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                  : 'bg-[#F7F8F5] border-[#E3E9E4] text-[#14201A] hover:bg-[#EAF4EE]'
              }`}
            >
              <span>
                {lang === 'en' ? MEAL_SLOT_LABELS[slot].en : MEAL_SLOT_LABELS[slot].bn}
              </span>
              {slotAgg && slotAgg.totalRatings > 0 && (
                <span
                  className={`ml-1 text-[11px] font-semibold tabular-nums ${
                    active ? 'text-white/85' : 'text-[#5B6B62]'
                  }`}
                >
                  ({slotAgg.average.toFixed(1)}★)
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Menu Name + Aggregate Preview */}
      <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-[#5B6B62]">
              {bi('খাবার:', 'Dish:')}
            </span>
            {isSpecial && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-[#F97316] text-white px-2 py-0.5 text-[10px] font-bold">
                <Sparkles className="w-2.5 h-2.5" />
                {bi('বিশেষ', 'Special')}
              </span>
            )}
          </div>
          <p className="text-sm font-bold text-[#14201A] truncate">
            {currentMenuText || bi('মেনু উল্লেখ নেই', 'Menu not specified')}
          </p>
        </div>

        {aggregate && aggregate.totalRatings > 0 && (
          <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-1 text-xs font-bold tabular-nums shrink-0">
            {aggregate.average.toFixed(1)} ★ ({aggregate.totalRatings})
          </span>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        {/* 5 Tactile Stars */}
        <div className="flex items-center justify-between gap-1.5">
          {[1, 2, 3, 4, 5].map((value) => {
            const filled = stars >= value;
            return (
              <button
                key={value}
                type="button"
                disabled={loadingBallot || submitting}
                onClick={() => setStars(value as 1 | 2 | 3 | 4 | 5)}
                aria-label={bi(`${value} স্টার`, `${value} stars`)}
                className={`flex-1 min-h-[46px] rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                  filled
                    ? 'bg-[#FFF7ED] border-[#F97316]/50 text-[#F97316]'
                    : 'bg-white border-[#E3E9E4] text-[#CBD5CF] hover:text-[#F97316]/70'
                }`}
              >
                <Star className={`w-6 h-6 ${filled ? 'fill-[#F97316]' : ''}`} />
              </button>
            );
          })}
        </div>

        <input
          type="text"
          maxLength={MENU_CONSTRAINTS.COMMENT_MAX}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          disabled={loadingBallot || submitting}
          placeholder={bi(
            'খাবারের মান নিয়ে মতামত লিখুন (ঐচ্ছিক, নাম গোপন থাকবে)',
            'Optional anonymous feedback on taste/quality'
          )}
          className="w-full min-h-[46px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#5B6B62]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#0B5D3B] shrink-0" />
            <span>
              {bi(
                'সম্পূর্ণ গোপন — কেউ আপনার নাম দেখতে পাবে না',
                '100% anonymous — your name is never visible'
              )}
            </span>
          </span>

          <div className="flex flex-col items-end gap-1">
            <button
              type="submit"
              disabled={stars < 1 || submitting || loadingBallot || !isOnline}
              className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              <span>
                {hasExistingBallot
                  ? bi('রেটিং আপডেট করুন', 'Update rating')
                  : bi('রেটিং দিন', 'Submit rating')}
              </span>
            </button>
            {!isOnline ? (
              <span className="text-[11px] font-medium text-[#C2410C]">
                {bi('অফলাইনে রেটিং পাঠানো যাবে না', 'Offline — rating unavailable')}
              </span>
            ) : !loadingBallot && stars < 1 ? (
              <span className="text-[11px] font-medium text-[#5B6B62]">
                {bi('আগে ১–৫ স্টার নির্বাচন করুন', 'Select 1–5 stars first')}
              </span>
            ) : null}
          </div>
        </div>
      </form>
    </section>
  );
};
