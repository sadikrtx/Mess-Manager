import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  ImagePlus,
  Loader2,
  Lock,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import { getTodayDhakaYMD } from '../../lib/dateUtils';
import { getSafeUiErrorMessage } from '../../lib/authErrors';
import {
  containsProfanity,
  containsPublicPhoneNumber,
  FEED_CONSTRAINTS,
  FEED_POPULAR_AREAS,
  validateFeedPostInput,
  type FeedAuthorRole,
  type FeedPost,
  type FeedPostType,
  type SeatAlertPref,
} from '../../lib/feedEngine';
import {
  createFeedPost,
  createSeatAlert,
  deleteSeatAlert,
  submitFeedReport,
  updateFeedPost,
} from '../../lib/feedService';
import {
  compressToLetPhoto,
  findPotentialDuplicateToLet,
  GAZIPUR_AREAS,
  OTHER_AREAS,
  TOLET_DAILY_ENQUIRY_MAX,
  TOLET_FACILITIES,
  TOLET_MAX_PHOTOS,
  TOLET_PREFERRED_OPTIONS,
  validateToLetForm,
  type ToLetFacility,
  type ToLetFormInput,
  type ToLetPost,
  type ToLetPreferredType,
  type ToLetType,
} from '../../lib/toLetEngine';
import {
  createToLetPost,
  fetchMyToLetDailyCount,
  fetchToLetPrivateDetails,
  hasUserEnquiredPost,
  submitToLetEnquiry,
  submitToLetReport,
  updateToLetPost,
} from '../../lib/toLetService';

// ============================================================================
// 1. Feed Post Composer Modal (Looking for seat / Mess Notice & Tips)
// ============================================================================

interface FeedPostComposerModalProps {
  open: boolean;
  initialType: FeedPostType;
  editingPost?: FeedPost | null;
  authorUid: string;
  authorName: string;
  authorRole: FeedAuthorRole;
  isActiveMember: boolean;
  activeMessId: string | null;
  activeMessName: string | null;
  canPostTips: boolean;
  onClose: () => void;
  onSaved: (postId: string, type: FeedPostType) => void;
}

export const FeedPostComposerModal: React.FC<FeedPostComposerModalProps> = ({
  open,
  initialType,
  editingPost,
  authorUid,
  authorName,
  authorRole,
  isActiveMember,
  activeMessId,
  activeMessName,
  canPostTips,
  onClose,
  onSaved,
}) => {
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();

  const [type, setType] = useState<FeedPostType>(initialType);
  const [area, setArea] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [budgetMin, setBudgetMin] = useState('');
  const [budgetMax, setBudgetMax] = useState('');
  const [moveInDate, setMoveInDate] = useState(getTodayDhakaYMD());
  const [preferredMemberType, setPreferredMemberType] =
    useState<ToLetPreferredType>('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editingPost) {
      setType(editingPost.type);
      setArea(editingPost.area);
      setTitle(editingPost.title);
      setBody(editingPost.body);
      setBudgetMin(
        editingPost.budgetMin !== null ? String(editingPost.budgetMin) : ''
      );
      setBudgetMax(
        editingPost.budgetMax !== null ? String(editingPost.budgetMax) : ''
      );
      setMoveInDate(editingPost.moveInDate || getTodayDhakaYMD());
      setPreferredMemberType(editingPost.preferredMemberType);
    } else {
      setType(initialType === 'tips' && canPostTips ? 'tips' : 'looking');
      setArea('');
      setTitle('');
      setBody('');
      setBudgetMin('');
      setBudgetMax('');
      setMoveInDate(getTodayDhakaYMD());
      setPreferredMemberType('all');
    }
    setError(null);
  }, [open, editingPost, initialType, canPostTips]);

  if (!open) return null;

  const isLooking = type === 'looking';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const minVal = budgetMin.trim() ? Number(budgetMin) : null;
    const maxVal = budgetMax.trim() ? Number(budgetMax) : null;

    const validationError = validateFeedPostInput(
      {
        type,
        area,
        title,
        body,
        budgetMin: minVal,
        budgetMax: maxVal,
        moveInDate: isLooking ? moveInDate : null,
      },
      lang
    );
    if (validationError) {
      setError(validationError);
      return;
    }

    const withTimeout = <T,>(promise: Promise<T>, ms = 15000): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const timer = window.setTimeout(
          () => reject(new Error('REQUEST_TIMEOUT')),
          ms
        );
        promise.then(
          (val) => {
            window.clearTimeout(timer);
            resolve(val);
          },
          (err) => {
            window.clearTimeout(timer);
            reject(err);
          }
        );
      });

    setBusy(true);
    setError(null);
    try {
      if (editingPost) {
        await withTimeout(
          updateFeedPost({
            postId: editingPost.id,
            type,
            area,
            title,
            body,
            budgetMin: isLooking ? minVal : null,
            budgetMax: isLooking ? maxVal : null,
            moveInDate: isLooking ? moveInDate : null,
            preferredMemberType,
          })
        );
        showToast(bi('পোস্ট আপডেট হয়েছে', 'Post updated'));
        onSaved(editingPost.id, type);
      } else {
        const postId = await withTimeout(
          createFeedPost({
            type,
            authorUid,
            authorName,
            authorRole,
            authorMessId: type === 'tips' ? activeMessId : null,
            authorMessName: type === 'tips' ? activeMessName : null,
            area,
            title,
            body,
            budgetMin: isLooking ? minVal : null,
            budgetMax: isLooking ? maxVal : null,
            moveInDate: isLooking ? moveInDate : null,
            preferredMemberType,
          })
        );
        showToast(
          isLooking
            ? bi('সিট খুঁজছি পোস্ট প্রকাশিত হয়েছে', 'Looking post published')
            : bi('টিপস / নোটিশ প্রকাশিত হয়েছে', 'Tips posted')
        );
        onSaved(postId, type);
      }
      onClose();
    } catch (err) {
      console.error('Save feed post failed:', err);
      const isTimeout = err instanceof Error && err.message === 'REQUEST_TIMEOUT';
      setError(
        isTimeout
          ? bi(
              'সার্ভার সাড়া দিতে দেরি করছে। সংযোগ দেখে আবার চেষ্টা করুন।',
              'The server is taking too long to respond. Check your connection and try again.'
            )
          : getSafeUiErrorMessage(
              err,
              bi(
                'পোস্ট সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।',
                'Could not save post. Try again.'
              ),
              lang
            )
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/50 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-[540px] max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white border border-[#E3E9E4] shadow-xl p-5 sm:p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg sm:text-xl font-bold text-[#14201A]">
            {editingPost
              ? bi('পোস্ট এডিট করুন', 'Edit post')
              : isLooking
                ? bi('সিট খুঁজছি পোস্ট দিন', 'Post looking for a seat')
                : bi('মেস নোটিশ / টিপস পোস্ট', 'Post mess notice / tips')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={bi('বন্ধ করুন', 'Close')}
            className="w-9 h-9 rounded-xl bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!editingPost && canPostTips && (
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4]">
            <button
              type="button"
              onClick={() => setType('looking')}
              className={`min-h-[40px] rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                type === 'looking'
                  ? 'bg-[#F97316] text-white'
                  : 'text-[#5B6B62] hover:text-[#14201A]'
              }`}
            >
              {bi('সিট খুঁজছি', 'Looking for seat')}
            </button>
            <button
              type="button"
              onClick={() => setType('tips')}
              className={`min-h-[40px] rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                type === 'tips'
                  ? 'bg-[#0B5D3B] text-white'
                  : 'text-[#5B6B62] hover:text-[#14201A]'
              }`}
            >
              {bi('মেস নোটিশ / টিপস', 'Notice / Tips')}
            </button>
          </div>
        )}

        {isLooking && isActiveMember && (
          <div className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/20 p-3 text-xs font-semibold text-[#0B5D3B] flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {bi(
                'গোপনীয়তা সুরক্ষিত: এই পোস্টের জন্য আপনার বর্তমান মেস ম্যানেজারকে কোনো নোটিফিকেশন পাঠানো হবে না এবং বর্তমান মেসের নাম দেখাবে না।',
                'Privacy protected: Your current mess manager will NEVER be notified and your current mess is hidden.'
              )}
            </span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-xs text-[#DC2626] flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-[#14201A] mb-1.5">
              {bi('এলাকা', 'Area')} *
            </label>
            <input
              type="text"
              value={area}
              maxLength={FEED_CONSTRAINTS.AREA_MAX}
              onChange={(e) => setArea(e.target.value)}
              placeholder={bi('যেমন: গাজীপুর চৌরাস্তা, সালনা', 'e.g., Gazipur Chowrasta')}
              className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3.5 text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
            />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {FEED_POPULAR_AREAS.slice(0, 5).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setArea(preset)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    area === preset
                      ? 'bg-[#EAF4EE] border-[#0B5D3B]/40 text-[#0B5D3B]'
                      : 'bg-white border-[#E3E9E4] text-[#5B6B62]'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#14201A] mb-1.5">
              {bi('শিরোনাম', 'Title')} *
            </label>
            <input
              type="text"
              value={title}
              maxLength={FEED_CONSTRAINTS.TITLE_MAX}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                isLooking
                  ? bi('যেমন: সালনা এলাকায় ১টি সিট খুঁজছি', 'e.g., Looking for 1 seat near Salna')
                  : bi('যেমন: নতুন মেসে ওঠার আগে যা দেখবেন', 'e.g., Tips before joining a mess')
              }
              className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3.5 text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
            />
          </div>

          {isLooking && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-[#14201A] mb-1">
                  {bi('সর্বনিম্ন বাজেট (৳)', 'Min budget (৳)')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={FEED_CONSTRAINTS.BUDGET_MAX}
                  value={budgetMin}
                  onChange={(e) => setBudgetMin(e.target.value)}
                  placeholder="2500"
                  className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#14201A] mb-1">
                  {bi('সর্বোচ্চ বাজেট (৳)', 'Max budget (৳)')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={FEED_CONSTRAINTS.BUDGET_MAX}
                  value={budgetMax}
                  onChange={(e) => setBudgetMax(e.target.value)}
                  placeholder="4500"
                  className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#14201A] mb-1">
                  {bi('কবে থেকে প্রয়োজন', 'Move-in date')}
                </label>
                <input
                  type="date"
                  value={moveInDate}
                  onChange={(e) => setMoveInDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm tabular-nums"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[#14201A] mb-1">
              {bi('ধরন', 'Preference')}
            </label>
            <div className="flex flex-wrap gap-2">
              {TOLET_PREFERRED_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPreferredMemberType(opt.id)}
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-bold border cursor-pointer ${
                    preferredMemberType === opt.id
                      ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                      : 'bg-white text-[#5B6B62] border-[#E3E9E4]'
                  }`}
                >
                  {lang === 'en' ? opt.en : opt.bn}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#14201A] mb-1">
              {bi('বিস্তারিত নোট', 'Details')} *
            </label>
            <textarea
              rows={3}
              value={body}
              maxLength={FEED_CONSTRAINTS.BODY_MAX}
              onChange={(e) => setBody(e.target.value)}
              placeholder={bi(
                'প্রয়োজনীয় সুবিধা ও বিবরণ লিখুন (ফোন নম্বর দেবেন না)...',
                'Describe preferences or tips (never include phone numbers)...'
              )}
              className="w-full rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3.5 py-2.5 text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
            />
          </div>

          <div className="flex items-center gap-2.5 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="flex-1 min-h-[46px] rounded-xl border border-[#E3E9E4] font-bold text-sm text-[#5B6B62] cursor-pointer"
            >
              {bi('বাতিল', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 min-h-[46px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {editingPost
                  ? bi('আপডেট করুন', 'Update')
                  : bi('পোস্ট করুন', 'Publish')}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================================
// 2. Manager To-Let Composer Modal inside Feed
// ============================================================================

interface ToLetFeedComposerModalProps {
  open: boolean;
  editingPost?: ToLetPost | null;
  existingPosts?: ReadonlyArray<ToLetPost>;
  messId: string;
  messName: string;
  messArea: string;
  ownerUid: string;
  onClose: () => void;
  onSaved: (postId: string) => void;
}

export const ToLetFeedComposerModal: React.FC<ToLetFeedComposerModalProps> = ({
  open,
  editingPost,
  existingPosts = [],
  messId,
  messName,
  messArea,
  ownerUid,
  onClose,
  onSaved,
}) => {
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();

  const [type, setType] = useState<ToLetType>('seat');
  const [area, setArea] = useState('');
  const [monthlyRent, setMonthlyRent] = useState('');
  const [advance, setAdvance] = useState('0');
  const [availableFrom, setAvailableFrom] = useState(getTodayDhakaYMD());
  const [seatsTotal, setSeatsTotal] = useState('1');
  const [seatsRemaining, setSeatsRemaining] = useState('1');
  const [preferredMemberType, setPreferredMemberType] =
    useState<ToLetPreferredType>('all');
  const [foodSystem, setFoodSystem] = useState<'meal_included' | 'no_meal' | 'self'>(
    'meal_included'
  );
  const [facilities, setFacilities] = useState<ToLetFacility[]>(['wifi', 'meal_included']);
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [exactAddress, setExactAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [hasExistingPrivate, setHasExistingPrivate] = useState(false);

  const [photoBusy, setPhotoBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingPost) {
      setType(editingPost.type);
      setArea(editingPost.area);
      setMonthlyRent(String(editingPost.monthlyRent));
      setAdvance(String(editingPost.advance));
      setAvailableFrom(editingPost.availableFrom);
      setSeatsTotal(String(editingPost.seatsTotal));
      setSeatsRemaining(String(editingPost.seatsRemaining));
      setPreferredMemberType(editingPost.preferredMemberType);
      setFacilities([...editingPost.facilities]);
      setFoodSystem(
        editingPost.facilities.includes('no_meal')
          ? 'no_meal'
          : editingPost.facilities.includes('meal_included')
            ? 'meal_included'
            : 'self'
      );
      setDescription(editingPost.description);
      setPhotos([...editingPost.photos]);
      setExactAddress('');
      setPhone('');
      setHasExistingPrivate(false);
      fetchToLetPrivateDetails(editingPost.id)
        .then((priv) => {
          if (priv) {
            setExactAddress(priv.exactAddress);
            setPhone(priv.phone);
            setHasExistingPrivate(true);
          }
        })
        .catch(() => {});
    } else {
      setType('seat');
      setArea(messArea || '');
      setMonthlyRent('');
      setAdvance('0');
      setAvailableFrom(getTodayDhakaYMD());
      setSeatsTotal('1');
      setSeatsRemaining('1');
      setPreferredMemberType('all');
      setFoodSystem('meal_included');
      setFacilities(['wifi', 'meal_included']);
      setDescription('');
      setPhotos([]);
      setExactAddress('');
      setPhone('');
      setHasExistingPrivate(false);
    }
  }, [open, editingPost, messArea]);

  if (!open) return null;

  const toggleFacility = (id: ToLetFacility) => {
    setFacilities((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSelectFoodSystem = (mode: 'meal_included' | 'no_meal' | 'self') => {
    setFoodSystem(mode);
    setFacilities((prev) => {
      const cleaned = prev.filter((f) => f !== 'meal_included' && f !== 'no_meal');
      if (mode === 'meal_included') return [...cleaned, 'meal_included'];
      if (mode === 'no_meal') return [...cleaned, 'no_meal'];
      return cleaned;
    });
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setPhotoBusy(true);
    setError(null);
    try {
      const next = [...photos];
      for (const file of files) {
        if (next.length >= TOLET_MAX_PHOTOS) break;
        const compressed = await compressToLetPhoto(file);
        next.push(compressed);
      }
      setPhotos(next);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : bi('ছবি আপলোড করা যায়নি।', 'Photo upload failed.')
      );
    } finally {
      setPhotoBusy(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;

    const cleanDesc = description.trim();
    if (containsPublicPhoneNumber(cleanDesc)) {
      setError(
        bi(
          'বিবরণে সরাসরি ফোন নম্বর লিখবেন না। ফোন নম্বর নিচের গোপন ঘরে দিন।',
          'Never put phone numbers in the public description. Use the private phone field below.'
        )
      );
      return;
    }
    if (containsProfanity(cleanDesc)) {
      setError(
        bi(
          'অনুগ্রহ করে শালীন ভাষা ব্যবহার করুন।',
          'Please use respectful language.'
        )
      );
      return;
    }

    const formInput: ToLetFormInput = {
      type,
      area,
      monthlyRent: Number(monthlyRent || 0),
      advance: Number(advance || 0),
      availableFrom,
      facilities,
      preferredMemberType,
      description: cleanDesc,
      photos,
      seatsTotal: Number(seatsTotal || 1),
      seatsRemaining: Number(seatsRemaining || 1),
      exactAddress,
      phone,
      sourceDraftId: editingPost?.sourceDraftId ?? null,
    };

    const formErr = validateToLetForm(formInput, lang);
    if (formErr) {
      setError(formErr);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      if (editingPost) {
        await updateToLetPost({
          postId: editingPost.id,
          messId,
          messName,
          ownerUid,
          form: formInput,
          nextStatus:
            editingPost.status === 'hidden' || editingPost.status === 'removed'
              ? 'published'
              : (editingPost.status as 'draft' | 'published' | 'paused' | 'closed'),
          hasExistingPrivate,
        });
        showToast(bi('টু-লেট আপডেট হয়েছে', 'To-Let updated'));
        onSaved(editingPost.id);
      } else {
        const id = await createToLetPost({
          messId,
          messName,
          ownerUid,
          form: formInput,
          publishNow: true,
        });
        showToast(bi('সিট/রুম খালি পোস্ট প্রকাশিত হয়েছে', 'Vacancy published'));
        onSaved(id);
      }
      onClose();
    } catch (err) {
      console.error('Save To-Let failed:', err);
      setError(
        getSafeUiErrorMessage(
          err,
          bi('পোস্ট সংরক্ষণ করা যায়নি। তথ্য যাচাই করে আবার চেষ্টা করুন।', 'Could not save listing. Please verify details and try again.'),
          lang
        )
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/50 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-[600px] max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white border border-[#E3E9E4] shadow-xl p-5 sm:p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-[#14201A]">
              {editingPost
                ? bi('টু-লেট এডিট করুন', 'Edit vacancy')
                : bi('সিট / রুম খালি পোস্ট দিন', 'Post vacant seat / room')}
            </h2>
            <p className="text-xs text-[#5B6B62]">
              {messName} • {bi('ফিড ও সিট খুঁজুন উভয় জায়গায় দেখাবে', 'Visible in Feed & Find Seat')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {(() => {
          const dupMatch = findPotentialDuplicateToLet(
            existingPosts,
            {
              type,
              area,
              monthlyRent: Number(monthlyRent || 0),
              availableFrom,
            },
            editingPost?.id ?? null
          );
          if (!dupMatch) return null;
          return (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                {bi(
                  `সতর্কতা: একই এলাকায় (${dupMatch.area}) একই ধরনের (৳${dupMatch.monthlyRent}) একটি পোস্ট আগে থেকেই আছে। ডুপ্লিকেট পোস্ট এড়াতে চাইলে আগেরটি এডিট করুন।`,
                  `Heads up: A similar ${dupMatch.type} listing in ${dupMatch.area} (৳${dupMatch.monthlyRent}) already exists. Consider editing it to avoid duplicates.`
                )}
              </span>
            </div>
          );
        })()}

        {error && (
          <div
            role="alert"
            className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-xs text-[#DC2626] flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setType('seat')}
              className={`min-h-[42px] rounded-xl border text-xs font-bold cursor-pointer ${
                type === 'seat'
                  ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                  : 'bg-[#F7F8F5] text-[#5B6B62] border-[#E3E9E4]'
              }`}
            >
              {bi('সিট খালি', 'Seat available')}
            </button>
            <button
              type="button"
              onClick={() => setType('room')}
              className={`min-h-[42px] rounded-xl border text-xs font-bold cursor-pointer ${
                type === 'room'
                  ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                  : 'bg-[#F7F8F5] text-[#5B6B62] border-[#E3E9E4]'
              }`}
            >
              {bi('রুম খালি', 'Room available')}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#14201A] mb-1">
                {bi('এলাকা', 'Area')} *
              </label>
              <input
                type="text"
                value={area}
                list="feed-tolet-areas"
                maxLength={80}
                onChange={(e) => setArea(e.target.value)}
                placeholder={bi('যেমন: সালনা', 'e.g., Salna')}
                className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm"
              />
              <datalist id="feed-tolet-areas">
                {[...GAZIPUR_AREAS, ...OTHER_AREAS].map((a) => (
                  <option key={a} value={a} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#14201A] mb-1">
                {bi('খালি হওয়ার তারিখ', 'Available from')} *
              </label>
              <input
                type="date"
                value={availableFrom}
                onChange={(e) => setAvailableFrom(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block text-xs font-bold text-[#14201A] mb-1">
                {bi('মাসিক ভাড়া (৳)', 'Rent (৳)')} *
              </label>
              <input
                type="number"
                min={1}
                value={monthlyRent}
                onChange={(e) => setMonthlyRent(e.target.value)}
                placeholder="3500"
                className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#14201A] mb-1">
                {bi('অগ্রিম (৳)', 'Advance (৳)')}
              </label>
              <input
                type="number"
                min={0}
                value={advance}
                onChange={(e) => setAdvance(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#14201A] mb-1">
                {bi('মোট সিট', 'Total seats')}
              </label>
              <input
                type="number"
                min={1}
                max={20}
                value={seatsTotal}
                onChange={(e) => setSeatsTotal(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#14201A] mb-1">
                {bi('খালি সিট', 'Open seats')}
              </label>
              <input
                type="number"
                min={0}
                max={20}
                value={seatsRemaining}
                onChange={(e) => setSeatsRemaining(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm tabular-nums"
              />
            </div>
          </div>

          {/* Food system + Requirements */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#14201A] mb-1.5">
                {bi('খাবারের ব্যবস্থা', 'Food system')}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'meal_included' as const, bn: 'মিল/খালাসহ', en: 'Meals included' },
                  { id: 'no_meal' as const, bn: 'খাবার ছাড়া', en: 'No meal' },
                  { id: 'self' as const, bn: 'নিজস্ব রান্না', en: 'Self cook' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectFoodSystem(opt.id)}
                    className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      foodSystem === opt.id
                        ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                        : 'bg-[#F7F8F5] text-[#5B6B62] border-[#E3E9E4]'
                    }`}
                  >
                    {lang === 'en' ? opt.en : opt.bn}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#14201A] mb-1.5">
                {bi('কাদের জন্য', 'Preferred')}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {TOLET_PREFERRED_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPreferredMemberType(opt.id)}
                    className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      preferredMemberType === opt.id
                        ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                        : 'bg-[#F7F8F5] text-[#5B6B62] border-[#E3E9E4]'
                    }`}
                  >
                    {lang === 'en' ? opt.en : opt.bn}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Facilities */}
          <div>
            <label className="block text-xs font-bold text-[#14201A] mb-1.5">
              {bi('সুবিধাসমূহ', 'Facilities')}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {TOLET_FACILITIES.map((fac) => {
                const selected = facilities.includes(fac.id);
                return (
                  <button
                    key={fac.id}
                    type="button"
                    onClick={() => toggleFacility(fac.id)}
                    className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      selected
                        ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#0B5D3B]'
                        : 'bg-white border-[#E3E9E4] text-[#5B6B62]'
                    }`}
                  >
                    {lang === 'en' ? fac.en : fac.bn}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Photos */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-[#14201A]">
                {bi(`ছবি (${photos.length}/${TOLET_MAX_PHOTOS})`, `Photos (${photos.length}/${TOLET_MAX_PHOTOS})`)}
              </label>
              {photos.length < TOLET_MAX_PHOTOS && (
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] text-xs font-bold cursor-pointer">
                  {photoBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ImagePlus className="w-3.5 h-3.5" />
                  )}
                  <span>{bi('ছবি যোগ করুন', 'Add photos')}</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={photoBusy}
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </label>
              )}
            </div>
            {photos.length > 0 && (
              <div className="grid grid-cols-4 gap-2">
                {photos.map((src, idx) => (
                  <div
                    key={idx}
                    className="relative aspect-square rounded-xl overflow-hidden border border-[#E3E9E4]"
                  >
                    <img src={src} alt="" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() =>
                        setPhotos((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-[#14201A] mb-1">
              {bi('বিস্তারিত ও শর্তাবলি', 'Description & rules')}
            </label>
            <textarea
              rows={2}
              value={description}
              maxLength={1000}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={bi(
                'রুমের পরিবেশ, খাবারের নিয়ম ইত্যাদি (ফোন/পূর্ণ ঠিকানা এখানে দেবেন না)...',
                'Room environment, rules (never put phone or exact address here)...'
              )}
              className="w-full rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 py-2 text-sm"
            />
          </div>

          {/* Private section */}
          <div className="rounded-2xl bg-[#FFF7ED] border border-[#F97316]/30 p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#C2410C]">
              <Lock className="w-3.5 h-3.5" />
              <span>
                {bi(
                  'গোপন তথ্য (পোস্টে দেখাবে না — শুধু এনকোয়ারি অনুমোদনের পর দেখাবে)',
                  'Private contact (NEVER shown publicly — only after approving enquiry)'
                )}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={exactAddress}
                maxLength={300}
                onChange={(e) => setExactAddress(e.target.value)}
                placeholder={bi('সঠিক বাসা নম্বর ও রোড *', 'Exact house & road *')}
                className="w-full min-h-[42px] rounded-xl border border-[#E3E9E4] bg-white px-3 text-sm"
              />
              <input
                type="tel"
                value={phone}
                maxLength={30}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={bi('ম্যানেজারের ফোন নম্বর *', 'Manager phone number *')}
                className="w-full min-h-[42px] rounded-xl border border-[#E3E9E4] bg-white px-3 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="flex-1 min-h-[46px] rounded-xl border border-[#E3E9E4] font-bold text-sm text-[#5B6B62] cursor-pointer"
            >
              {bi('বাতিল', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={busy || photoBusy}
              className="flex-1 min-h-[46px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {editingPost
                  ? bi('আপডেট করুন', 'Save changes')
                  : bi('পোস্ট প্রকাশ করুন', 'Publish listing')}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================================
// 3. Seat Alert Modal
// ============================================================================

interface SeatAlertModalProps {
  open: boolean;
  uid: string;
  initialArea: string;
  alerts: SeatAlertPref[];
  onClose: () => void;
  onChanged: () => void;
}

export const SeatAlertModal: React.FC<SeatAlertModalProps> = ({
  open,
  uid,
  initialArea,
  alerts,
  onClose,
  onChanged,
}) => {
  const { bi } = usePreferences();
  const { showToast } = useToast();

  const [area, setArea] = useState(initialArea || FEED_POPULAR_AREAS[0]);
  const [type, setType] = useState<'all' | 'seat' | 'room'>('all');
  const [maxRent, setMaxRent] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setArea(initialArea && initialArea !== 'all' ? initialArea : FEED_POPULAR_AREAS[0]);
    setErr(null);
  }, [open, initialArea]);

  if (!open) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (area.trim().length < 2) {
      setErr(bi('এলাকার নাম লিখুন।', 'Enter an area name.'));
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await createSeatAlert({
        uid,
        area,
        type,
        maxRent: maxRent.trim() ? Number(maxRent) : null,
      });
      setMaxRent('');
      showToast(bi('সিট অ্যালার্ট সেভ হয়েছে', 'Seat alert saved'));
      onChanged();
    } catch {
      setErr(bi('অ্যালার্ট সেভ করা যায়নি।', 'Could not save alert.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteSeatAlert(uid, id);
      showToast(bi('অ্যালার্ট সরানো হয়েছে', 'Alert removed'));
      onChanged();
    } catch {
      setErr(bi('অ্যালার্ট মুছে ফেলা যায়নি।', 'Could not remove alert.'));
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/50 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-[460px] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E3E9E4] shadow-xl p-5 sm:p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center">
              <Bell className="w-4 h-4" />
            </span>
            <h2 className="text-lg font-bold text-[#14201A]">
              {bi('সিট অ্যালার্ট সেট করুন', 'Set seat alert')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {err && (
          <div className="rounded-xl bg-[#FEF2F2] p-2.5 text-xs text-[#DC2626]">{err}</div>
        )}

        <form onSubmit={handleCreate} className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-[#14201A] mb-1">
              {bi('পছন্দের এলাকা', 'Preferred area')}
            </label>
            <input
              type="text"
              value={area}
              onChange={(e) => setArea(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-bold text-[#14201A] mb-1">
                {bi('ধরন', 'Type')}
              </label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as 'all' | 'seat' | 'room')}
                className="w-full min-h-[42px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm"
              >
                <option value="all">{bi('সব', 'All')}</option>
                <option value="seat">{bi('সিট', 'Seat')}</option>
                <option value="room">{bi('রুম', 'Room')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#14201A] mb-1">
                {bi('সর্বোচ্চ ভাড়া (৳)', 'Max rent (৳)')}
              </label>
              <input
                type="number"
                min={0}
                value={maxRent}
                onChange={(e) => setMaxRent(e.target.value)}
                placeholder="4500"
                className="w-full min-h-[42px] rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm tabular-nums"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[44px] rounded-xl bg-[#0B5D3B] text-white font-bold text-sm cursor-pointer disabled:opacity-50"
          >
            {bi('অ্যালার্ট সেভ করুন', 'Save alert')}
          </button>
        </form>

        {alerts.length > 0 && (
          <div className="pt-3 border-t border-[#E3E9E4] space-y-2">
            <h3 className="text-xs font-bold text-[#5B6B62]">
              {bi('আপনার সক্রিয় অ্যালার্টসমূহ', 'Your active alerts')}
            </h3>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {alerts.map((a) => (
                <div
                  key={a.id}
                  className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-bold text-[#14201A]">{a.area}</span>{' '}
                    <span className="text-[#5B6B62]">
                      • {a.type === 'seat' ? bi('সিট', 'Seat') : a.type === 'room' ? bi('রুম', 'Room') : bi('সব', 'All')}
                      {a.maxRent ? ` • ≤ ৳${a.maxRent}` : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelete(a.id)}
                    className="p-1 text-[#DC2626] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 4. Enquiry Modal
// ============================================================================

interface FeedEnquiryModalProps {
  post: ToLetPost | null;
  uid: string;
  userName: string;
  onClose: () => void;
  onSent: (postId: string) => void;
}

export const FeedEnquiryModal: React.FC<FeedEnquiryModalProps> = ({
  post,
  uid,
  userName,
  onClose,
  onSent,
}) => {
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();

  const [message, setMessage] = useState('');
  const [already, setAlready] = useState(false);
  const [dailyCount, setDailyCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!post || !uid) return;
    setMessage('');
    setErr(null);
    hasUserEnquiredPost(uid, post.id).then(setAlready).catch(() => {});
    fetchMyToLetDailyCount(uid).then(setDailyCount).catch(() => {});
  }, [post?.id, uid]);

  if (!post) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!message.trim()) {
      setErr(bi('আপনার বার্তা লিখুন।', 'Write your enquiry message.'));
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await submitToLetEnquiry({
        post,
        enquirerUid: uid,
        enquirerName: userName,
        message,
      });
      showToast(bi('জিজ্ঞাসা পাঠানো হয়েছে!', 'Enquiry sent!'));
      onSent(post.id);
      onClose();
    } catch (error) {
      setErr(
        getSafeUiErrorMessage(
          error,
          bi('জিজ্ঞাসা পাঠানো যায়নি। আবার চেষ্টা করুন।', 'Could not send enquiry. Please try again.'),
          lang
        )
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/50 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-[460px] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E3E9E4] shadow-xl p-5 sm:p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-[#14201A]">
              {bi('ম্যানেজারকে জিজ্ঞাসা করুন', 'Send enquiry to manager')}
            </h2>
            <p className="text-xs text-[#5B6B62]">
              {post.messName} • {post.area}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="rounded-xl bg-[#EAF4EE] text-[#0B5D3B] p-3 text-xs font-medium">
          {bi(
            `আজকের কোটা: ${dailyCount}/${TOLET_DAILY_ENQUIRY_MAX}। নিরাপত্তার জন্য আপনার ফোন নম্বর এখন চাওয়া হচ্ছে না; ম্যানেজার চ্যাটে শেয়ার করলে তবেই ঠিকানা/নম্বর দেখতে পাবেন।`,
            `Daily quota: ${dailyCount}/${TOLET_DAILY_ENQUIRY_MAX}. Phone numbers stay private; address/phone reveal only when manager shares inside chat.`
          )}
        </p>

        {err && (
          <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-xs text-[#DC2626]">
            {err}
          </div>
        )}

        {already ? (
          <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 text-sm font-semibold text-[#0B5D3B]">
            {bi(
              'আপনি এই পোস্টে ইতিমধ্যে একটি জিজ্ঞাসা পাঠিয়েছেন। অনুগ্রহ করে সিট খুঁজুন → আমার জিজ্ঞাসা দেখুন।',
              'You already sent an enquiry for this post.'
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-[#14201A] mb-1">
                {bi('আপনার বার্তা', 'Your message')} *
              </label>
              <textarea
                rows={3}
                value={message}
                maxLength={500}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={bi(
                  'আমি এই সিটটি নিতে আগ্রহী, কবে এসে দেখতে পারব?',
                  'Interested in this seat, when can I visit?'
                )}
                className="w-full rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[46px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>{bi('এনকোয়ারি পাঠান', 'Send enquiry')}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 5. Report Modal
// ============================================================================

export interface FeedReportTarget {
  targetType: 'post' | 'looking' | 'tips' | 'general' | 'mess_report' | 'comment';
  targetId: string;
  postId: string;
  messId?: string | null;
  messName?: string | null;
  postArea?: string | null;
}

interface FeedReportModalProps {
  target: FeedReportTarget | null;
  uid: string;
  userName: string;
  onClose: () => void;
}

export const FeedReportModal: React.FC<FeedReportModalProps> = ({
  target,
  uid,
  userName,
  onClose,
}) => {
  const { bi } = usePreferences();
  const { showToast } = useToast();

  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (target) {
      setReason('');
      setErr(null);
    }
  }, [target]);

  if (!target) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (reason.trim().length < 3) {
      setErr(bi('রিপোর্টের কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।', 'Enter reason (min 3 chars).'));
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      if (target.targetType === 'post') {
        await submitToLetReport({
          targetType: 'post',
          targetId: target.targetId,
          postId: target.postId,
          messId: target.messId || 'feed',
          messName: target.messName || bi('মেস', 'Mess'),
          postArea: target.postArea || bi('বাংলাদেশ', 'Bangladesh'),
          reason,
          reporterUid: uid,
          reporterName: userName,
        });
      } else {
        await submitFeedReport({
          targetType: target.targetType,
          targetId: target.targetId,
          postId: target.postId,
          messId: target.messId,
          messName: target.messName,
          postArea: target.postArea,
          reason,
          reporterUid: uid,
          reporterName: userName,
        });
      }
      showToast(bi('রিপোর্ট জমা হয়েছে', 'Report submitted'));
      onClose();
    } catch {
      setErr(bi('রিপোর্ট পাঠানো যায়নি। আবার চেষ্টা করুন।', 'Could not submit report.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/50 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-[420px] rounded-t-3xl sm:rounded-3xl bg-white border border-[#E3E9E4] shadow-xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-[#14201A]">
            {bi('রিপোর্ট করুন', 'Report content')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {err && <p className="text-xs text-[#DC2626]">{err}</p>}

        <form onSubmit={handleSubmit} className="space-y-3">
          <textarea
            rows={3}
            value={reason}
            maxLength={FEED_CONSTRAINTS.REASON_MAX}
            onChange={(e) => setReason(e.target.value)}
            placeholder={bi('সমস্যার বিবরণ লিখুন...', 'Describe the issue...')}
            className="w-full rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[44px] rounded-xl bg-[#DC2626] text-white font-bold text-sm cursor-pointer disabled:opacity-50"
          >
            {busy ? bi('পাঠানো হচ্ছে...', 'Submitting...') : bi('রিপোর্ট পাঠান', 'Submit report')}
          </button>
        </form>
      </div>
    </div>
  );
};
