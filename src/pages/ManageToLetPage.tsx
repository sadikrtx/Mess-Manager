import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  Copy,
  Edit2,
  ExternalLink,
  Flag,
  ImagePlus,
  Inbox,
  Lock,
  MapPin,
  MessageCircle,
  Pause,
  Phone,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Scale,
  Sparkles,
  Trash2,
  UserSearch,
  X,
} from 'lucide-react';
import { SeatQrModal } from '../components/SeatQrModal';
import { ManagerAnalyticsPanel } from '../components/feed/ManagerAnalyticsPanel';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { ToLetEnquiryChatModal } from '../components/ToLetEnquiryChatModal';
import {
  ModerationAppealModal,
  type ModerationAppealTarget,
} from '../components/ModerationAppealModal';
import type { ModerationAppeal } from '../lib/moderationEngine';
import { fetchMyModerationAppeals } from '../lib/moderationService';
import { getSafeUiErrorMessage } from '../lib/authErrors';
import { formatDisplayDate, getTodayDhakaYMD } from '../lib/dateUtils';
import type { ToLetDraftRecord } from '../lib/exitSettlementEngine';
import { subscribeMessToLetDrafts } from '../lib/exitSettlementService';
import type { ToLetPostStats } from '../lib/feedAnalyticsEngine';
import { subscribeMessToLetStats } from '../lib/feedAnalyticsService';
import type { FeedPost } from '../lib/feedEngine';
import { subscribeFeedPosts } from '../lib/feedService';
import { getSuggestedLookingPostsForManager } from '../lib/seatMatchingEngine';
import { subscribeMessToLetMatchCounts } from '../lib/seatMatchingService';
import {
  GAZIPUR_AREAS,
  OTHER_AREAS,
  TOLET_FACILITIES,
  TOLET_MAX_PHOTOS,
  TOLET_PREFERRED_OPTIONS,
  TOLET_STATUS_META,
  buildToLetDraftPrefill,
  compressToLetPhoto,
  findPotentialDuplicateToLet,
  formatEnquiryStatusLabel,
  formatFacilityLabel,
  formatToLetStatusLabel,
  formatToLetTypeLabel,
  getToLetDaysRemaining,
  validateToLetForm,
  type ToLetEnquiry,
  type ToLetFacility,
  type ToLetFormInput,
  type ToLetPost,
} from '../lib/toLetEngine';
import {
  acceptToLetEnquiry,
  createToLetPost,
  deleteToLetPost,
  fetchToLetPrivateDetails,
  pauseExpiredToLetPosts,
  renewToLetPost,
  setToLetPostStatus,
  submitToLetReport,
  subscribeMessToLetEnquiries,
  subscribeMessToLetPosts,
  updateToLetPost,
} from '../lib/toLetService';

function createEmptyForm(defaultArea = ''): ToLetFormInput {
  return {
    type: 'seat',
    area: defaultArea,
    monthlyRent: 0,
    advance: 0,
    availableFrom: getTodayDhakaYMD(),
    facilities: [],
    preferredMemberType: 'all',
    description: '',
    photos: [],
    seatsTotal: 1,
    seatsRemaining: 1,
    exactAddress: '',
    phone: '',
    sourceDraftId: null,
  };
}

export const ManageToLetPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, profile } = useAuth();
  const { messes, selectedMess, selectMess, messesLoading } = useMess();
  const { lang } = usePreferences();
  const bn = lang !== 'en';

  const paramMessId = searchParams.get('mess');
  const paramDraftId = searchParams.get('draft');
  const paramTab = searchParams.get('tab');
  const paramEnquiryId = searchParams.get('enquiry');

  const activeMess = useMemo(() => {
    const usable = messes.filter(
      (m) => m.myStatus === 'active' && !m.closed && !m.deactivated
    );
    if (paramMessId) {
      const match = usable.find((m) => m.id === paramMessId);
      if (match) return match;
    }
    if (
      selectedMess &&
      selectedMess.myStatus === 'active' &&
      !selectedMess.closed &&
      !selectedMess.deactivated
    ) {
      return selectedMess;
    }
    return usable[0] || null;
  }, [messes, paramMessId, selectedMess]);

  const isManager =
    activeMess?.myRole === 'manager' &&
    activeMess.myStatus === 'active' &&
    !activeMess.deactivated;

  useEffect(() => {
    if (
      paramMessId &&
      activeMess &&
      activeMess.id === paramMessId &&
      activeMess.myStatus === 'active' &&
      !activeMess.closed &&
      selectedMess?.id !== paramMessId
    ) {
      selectMess(paramMessId).catch(() => {});
    }
  }, [paramMessId, activeMess, selectedMess?.id, selectMess]);

  const [tab, setTab] = useState<'posts' | 'enquiries'>(
    paramTab === 'enquiries' ? 'enquiries' : 'posts'
  );
  const [posts, setPosts] = useState<ToLetPost[]>([]);
  const [postsLoading, setPostsLoading] = useState(true);
  const [enquiries, setEnquiries] = useState<ToLetEnquiry[]>([]);
  const [statsByPost, setStatsByPost] = useState<Record<string, ToLetPostStats>>({});
  const [matchCountsByPost, setMatchCountsByPost] = useState<Record<string, number>>({});
  const [feedPosts, setFeedPosts] = useState<FeedPost[]>([]);
  const [drafts, setDrafts] = useState<ToLetDraftRecord[]>([]);
  const [autoPausedCount, setAutoPausedCount] = useState(0);
  const autoPausedCheckedRef = useRef<Set<string>>(new Set());
  const draftOpenedRef = useRef<string | null>(null);

  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const showToast = (text: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ kind, text });
    window.setTimeout(() => setToast(null), 3200);
  };

  // Post form sheet state
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<ToLetPost | null>(null);
  const [hasExistingPrivate, setHasExistingPrivate] = useState(false);
  const [form, setForm] = useState<ToLetFormInput>(() => createEmptyForm());
  const [customAreaMode, setCustomAreaMode] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  // Confirm delete inline
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Enquiry actions
  const [decisionBusyId, setDecisionBusyId] = useState<string | null>(null);
  const [activeChatEnquiry, setActiveChatEnquiry] = useState<ToLetEnquiry | null>(null);

  // Report modal
  const [reportTarget, setReportTarget] = useState<ToLetEnquiry | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [seatQrPost, setSeatQrPost] = useState<ToLetPost | null>(null);
  const [myAppeals, setMyAppeals] = useState<ModerationAppeal[]>([]);
  const [appealTarget, setAppealTarget] = useState<ModerationAppealTarget | null>(null);

  useEffect(() => {
    if (!activeMess?.id || !isManager) {
      setPosts([]);
      setEnquiries([]);
      setStatsByPost({});
      setMatchCountsByPost({});
      setFeedPosts([]);
      setDrafts([]);
      setPostsLoading(false);
      return;
    }
    setPostsLoading(true);
    const u1 = subscribeMessToLetPosts(activeMess.id, true, (items) => {
      setPosts(items);
      setPostsLoading(false);
    });
    const u2 = subscribeMessToLetEnquiries(activeMess.id, true, setEnquiries);
    const u3 = subscribeMessToLetDrafts(activeMess.id, true, setDrafts);
    const u4 = subscribeMessToLetStats(activeMess.id, true, setStatsByPost);
    const u5 = subscribeMessToLetMatchCounts(activeMess.id, true, setMatchCountsByPost);
    const u6 = subscribeFeedPosts(setFeedPosts, () => setFeedPosts([]));
    if (user?.uid) {
      void fetchMyModerationAppeals(user.uid).then(setMyAppeals);
    }
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
    };
  }, [activeMess?.id, isManager]);

  // Auto-pause expired posts (30 days) once per load per mess
  useEffect(() => {
    if (!activeMess?.id || !isManager || !user?.uid || posts.length === 0) return;
    if (autoPausedCheckedRef.current.has(activeMess.id)) return;
    autoPausedCheckedRef.current.add(activeMess.id);
    pauseExpiredToLetPosts({ posts, actorUid: user.uid }).then((cnt) => {
      if (cnt > 0) setAutoPausedCount(cnt);
    });
  }, [activeMess?.id, isManager, user?.uid, posts]);

  // Open chat directly if ?enquiry=<id>
  useEffect(() => {
    if (!paramEnquiryId || enquiries.length === 0) return;
    const target = enquiries.find((e) => e.id === paramEnquiryId);
    if (target) {
      setTab('enquiries');
      if (target.status === 'accepted') {
        setActiveChatEnquiry(target);
      }
    }
  }, [paramEnquiryId, enquiries]);

  // Pre-fill form from Prompt 28 exit draft when ?draft=<draftId>
  useEffect(() => {
    if (!paramDraftId || !activeMess || !isManager) return;
    if (draftOpenedRef.current === paramDraftId) return;
    const target = drafts.find((d) => d.id === paramDraftId);
    if (!target) return;
    draftOpenedRef.current = paramDraftId;
    openCreateFromDraft(target);
  }, [paramDraftId, drafts, activeMess, isManager]);

  const allPresetAreas = useMemo(() => [...GAZIPUR_AREAS, ...OTHER_AREAS], []);

  const managerAreas = useMemo(() => {
    const raw = [activeMess?.area || '', ...posts.map((p) => p.area)];
    return Array.from(new Set(raw.map((a) => a.trim()).filter((a) => a.length >= 2)));
  }, [activeMess?.area, posts]);

  const suggestedLookingPosts = useMemo(
    () =>
      getSuggestedLookingPostsForManager(feedPosts, managerAreas, {
        managerUid: user?.uid ?? null,
        limit: 6,
      }),
    [feedPosts, managerAreas, user?.uid]
  );

  const openCreateNew = () => {
    const defaultArea = activeMess?.area?.trim() || '';
    const isPreset = defaultArea === '' || allPresetAreas.includes(defaultArea);
    setEditingPost(null);
    setHasExistingPrivate(false);
    setCustomAreaMode(!isPreset);
    setForm(createEmptyForm(defaultArea));
    setFormError(null);
    setSheetOpen(true);
  };

  const openCreateFromDraft = (draft: ToLetDraftRecord) => {
    const prefill = buildToLetDraftPrefill(draft, activeMess?.area || '');
    const areaVal = prefill.area || '';
    const isPreset = areaVal === '' || allPresetAreas.includes(areaVal);
    setEditingPost(null);
    setHasExistingPrivate(false);
    setCustomAreaMode(!isPreset);
    setForm({
      ...createEmptyForm(areaVal),
      ...prefill,
    });
    setFormError(null);
    setSheetOpen(true);
  };

  const openEditPost = async (post: ToLetPost) => {
    setEditingPost(post);
    setFormError(null);
    const isPreset = allPresetAreas.includes(post.area);
    setCustomAreaMode(!isPreset);
    setForm({
      type: post.type,
      area: post.area,
      monthlyRent: post.monthlyRent,
      advance: post.advance,
      availableFrom: post.availableFrom,
      facilities: [...post.facilities],
      preferredMemberType: post.preferredMemberType,
      description: post.description,
      photos: [...post.photos],
      seatsTotal: post.seatsTotal,
      seatsRemaining: post.seatsRemaining,
      exactAddress: '',
      phone: '',
      sourceDraftId: post.sourceDraftId,
    });
    setSheetOpen(true);
    try {
      const priv = await fetchToLetPrivateDetails(post.id);
      if (priv) {
        setHasExistingPrivate(true);
        setForm((prev) => ({
          ...prev,
          exactAddress: priv.exactAddress,
          phone: priv.phone,
        }));
      } else {
        setHasExistingPrivate(false);
      }
    } catch {
      setHasExistingPrivate(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const slotsLeft = TOLET_MAX_PHOTOS - form.photos.length;
    if (slotsLeft <= 0) {
      setFormError(
        bn
          ? 'সর্বোচ্চ ৪টি ছবি যোগ করা যাবে।'
          : 'You can attach up to 4 photos.'
      );
      return;
    }
    setPhotoBusy(true);
    setFormError(null);
    try {
      const added: string[] = [];
      for (const file of files.slice(0, slotsLeft)) {
        const compressed = await compressToLetPhoto(file);
        added.push(compressed);
      }
      setForm((prev) => ({
        ...prev,
        photos: [...prev.photos, ...added].slice(0, TOLET_MAX_PHOTOS),
      }));
    } catch (err) {
      setFormError(
        getSafeUiErrorMessage(
          err,
          bn ? 'ছবি প্রসেস করা যায়নি।' : 'Could not process image.',
          lang
        )
      );
    } finally {
      setPhotoBusy(false);
    }
  };

  const toggleFacility = (id: ToLetFacility) => {
    setForm((prev) => ({
      ...prev,
      facilities: prev.facilities.includes(id)
        ? prev.facilities.filter((f) => f !== id)
        : [...prev.facilities, id],
    }));
  };

  const handleSave = async (publishNow: boolean) => {
    if (!activeMess || !user?.uid) return;
    const normalizedForm: ToLetFormInput = {
      ...form,
      seatsTotal: Math.max(1, Number(form.seatsTotal) || 1),
      seatsRemaining: publishNow
        ? Math.max(1, Number(form.seatsRemaining) || Number(form.seatsTotal) || 1)
        : Math.max(0, Number(form.seatsRemaining) || 0),
    };
    const errText = validateToLetForm(normalizedForm, lang, { isDraft: !publishNow });
    if (errText) {
      setFormError(errText);
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      if (editingPost) {
        const nextStatus = publishNow
          ? 'published'
          : editingPost.status === 'hidden' || editingPost.status === 'removed'
            ? 'paused'
            : editingPost.status;
        await updateToLetPost({
          postId: editingPost.id,
          messId: activeMess.id,
          messName: activeMess.name,
          ownerUid: user.uid,
          form: normalizedForm,
          nextStatus,
          hasExistingPrivate,
        });
        showToast(bn ? 'পোস্ট আপডেট হয়েছে।' : 'Post updated.');
      } else {
        await createToLetPost({
          messId: activeMess.id,
          messName: activeMess.name,
          ownerUid: user.uid,
          form: normalizedForm,
          publishNow,
        });
        showToast(
          publishNow
            ? bn
              ? 'সিট খালি পোস্ট প্রকাশিত হয়েছে!'
              : 'Listing published!'
            : bn
              ? 'খসড়া সংরক্ষণ করা হয়েছে।'
              : 'Draft saved.'
        );
        if (paramDraftId) {
          const next = new URLSearchParams(searchParams);
          next.delete('draft');
          setSearchParams(next, { replace: true });
        }
      }
      setSheetOpen(false);
    } catch (err) {
      setFormError(
        getSafeUiErrorMessage(
          err,
          bn ? 'সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।' : 'Could not save listing. Please try again.',
          lang
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCopyShareLink = async (postId: string) => {
    const url = `${window.location.origin}/find-seat/${postId}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast(bn ? 'পোস্টের লিংক কপি হয়েছে।' : 'Listing link copied.');
    } catch {
      showToast(url, 'ok');
    }
  };

  const handleAcceptEnquiry = async (enq: ToLetEnquiry) => {
    if (!user?.uid) return;
    setDecisionBusyId(enq.id);
    try {
      await acceptToLetEnquiry({ enquiry: enq, managerUid: user.uid });
      showToast(
        bn
          ? 'চ্যাট চালু হয়েছে! ঠিকানা/নম্বর শেয়ার করতে চ্যাটের ভেতর বাটনে ট্যাপ করুন।'
          : 'Chat unlocked! Share address/phone manually inside the thread.'
      );
      setActiveChatEnquiry({ ...enq, status: 'accepted', contactShared: false });
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'গ্রহণ করা যায়নি।' : 'Could not accept enquiry.',
          lang
        ),
        'err'
      );
    } finally {
      setDecisionBusyId(null);
    }
  };

  const handleReportEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget || !user?.uid) return;
    setReportBusy(true);
    try {
      await submitToLetReport({
        targetType: 'enquiry',
        targetId: reportTarget.id,
        postId: reportTarget.postId,
        messId: reportTarget.messId,
        messName: reportTarget.messName,
        postArea: reportTarget.postArea,
        reason: reportReason,
        reporterUid: user.uid,
        reporterName: profile?.name || user.displayName || 'ম্যানেজার',
      });
      setReportTarget(null);
      setReportReason('');
      showToast(bn ? 'রিপোর্ট জমা হয়েছে।' : 'Report submitted.');
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'রিপোর্ট পাঠানো যায়নি।' : 'Failed to submit report.',
          lang
        ),
        'err'
      );
    } finally {
      setReportBusy(false);
    }
  };

  const pendingEnquiryCount = enquiries.filter((e) => e.status === 'pending').length;
  const unpublishedDrafts = drafts.filter((d) => d.status === 'draft');

  if (messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] p-4 dark:bg-slate-950">
        <div className="mx-auto max-w-[1280px] space-y-3">
          <div className="h-14 animate-pulse rounded-2xl bg-emerald-900/20" />
          <div className="h-36 animate-pulse rounded-2xl bg-white dark:bg-slate-900" />
          <p className="text-center text-xs font-medium text-[#5B6B62]">
            {bn ? 'লোড হচ্ছে…' : 'Loading…'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] overflow-x-hidden bg-[#F7F8F5] text-gray-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:static z-30 bg-[#0B5D3B] lg:bg-transparent text-white shadow-sm lg:shadow-none">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between lg:justify-end gap-2 px-3 py-2.5 sm:px-6 xl:px-8 lg:pt-4 lg:pb-0">
          <div className="flex lg:hidden min-w-0 items-center gap-2">
            <Link
              to="/app"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition hover:bg-white/15"
              aria-label={bn ? 'পিছনে যান' : 'Back'}
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold sm:text-lg">
                {bn ? 'সিট খালি পোস্ট' : 'To-Let Posts'}
              </h1>
              {activeMess && (
                <p className="truncate text-[11px] text-emerald-100">
                  {activeMess.name}
                </p>
              )}
            </div>
          </div>
          <Link
            to="/find-seat"
            className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl bg-white/15 lg:bg-white lg:border lg:border-[#E3E9E4] px-3.5 text-xs sm:text-sm font-semibold text-white lg:text-[#0B5D3B] whitespace-nowrap transition hover:bg-white/25 lg:hover:bg-[#EAF4EE]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>{bn ? 'মার্কেট দেখুন' : 'Browse'}</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] space-y-4 px-3 pb-24 pt-4 sm:px-6 xl:px-8">
        {toast && (
          <div
            className={`rounded-2xl px-4 py-2.5 text-sm font-medium shadow-sm ${
              toast.kind === 'err'
                ? 'bg-red-600 text-white'
                : 'bg-[#063D27] text-white'
            }`}
          >
            {toast.text}
          </div>
        )}

        {!activeMess ? (
          <div className="rounded-3xl bg-white p-8 text-center shadow-sm dark:bg-slate-900">
            <p className="text-sm font-semibold">
              {bn ? 'প্রথমে একটি মেস নির্বাচন করুন।' : 'Please join or create a mess first.'}
            </p>
            <Link
              to="/app"
              className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-[#0B5D3B] px-5 text-sm font-semibold text-white"
            >
              {bn ? 'হোমে যান' : 'Go Home'}
            </Link>
          </div>
        ) : !isManager ? (
          <div className="rounded-3xl bg-white p-8 text-center shadow-sm dark:bg-slate-900">
            <p className="text-sm font-semibold">
              {bn
                ? 'শুধুমাত্র মেস ম্যানেজার সিট খালি পোস্ট প্রকাশ ও পরিচালনা করতে পারেন।'
                : 'Only the mess manager can publish and manage vacant seat listings.'}
            </p>
            <Link
              to="/find-seat"
              className="mt-4 inline-flex min-h-[44px] items-center rounded-xl bg-[#0B5D3B] px-5 text-sm font-semibold text-white"
            >
              {bn ? 'সিট খুঁজুন' : 'Find a Seat'}
            </Link>
          </div>
        ) : (
          <>
            {autoPausedCount > 0 && (
              <div className="rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3 text-xs font-medium text-orange-900 dark:border-orange-900 dark:bg-orange-950/50 dark:text-orange-200">
                {bn
                  ? `৩০ দিনের মেয়াদ শেষ হওয়ায় ${autoPausedCount}টি পোস্ট স্বয়ংক্রিয়ভাবে স্থগিত হয়েছে। নিচে থেকে ১ ট্যাপে নবায়ন করুন।`
                  : `${autoPausedCount} listing(s) auto-paused after 30 days. Tap Renew below to re-publish.`}
              </div>
            )}

            {/* Tabs */}
            <div className="grid grid-cols-2 gap-2 rounded-2xl bg-white p-1.5 shadow-sm dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setTab('posts')}
                className={`min-h-[44px] rounded-xl text-sm font-bold transition ${
                  tab === 'posts'
                    ? 'bg-[#0B5D3B] text-white'
                    : 'text-gray-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {bn ? `পোস্টসমূহ (${posts.length})` : `Posts (${posts.length})`}
              </button>
              <button
                type="button"
                onClick={() => setTab('enquiries')}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl text-sm font-bold transition ${
                  tab === 'enquiries'
                    ? 'bg-[#0B5D3B] text-white'
                    : 'text-gray-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Inbox className="h-4 w-4" />
                <span>{bn ? 'জিজ্ঞাসাসমূহ' : 'Enquiries'}</span>
                {pendingEnquiryCount > 0 && (
                  <span className="rounded-full bg-[#F97316] px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {pendingEnquiryCount}
                  </span>
                )}
              </button>
            </div>

            {tab === 'posts' ? (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={openCreateNew}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#F97316] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-orange-600"
                >
                  <Plus className="h-5 w-5" />
                  {bn ? 'নতুন সিট/রুম খালি পোস্ট করুন' : 'Publish New Vacant Seat/Room'}
                </button>

                <ManagerAnalyticsPanel
                  isManager={Boolean(isManager)}
                  posts={posts}
                  statsByPost={statsByPost}
                  enquiries={enquiries}
                  matchCountsByPost={matchCountsByPost}
                />

                {/* Area-matched Looking Posts suggested to Manager */}
                <section className="space-y-2.5 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFF7ED] text-[#F97316] dark:bg-orange-950/60">
                        <UserSearch className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-bold text-gray-900 dark:text-white">
                          {bn
                            ? 'আপনার এলাকায় সিট খুঁজছেন'
                            : 'Looking posts in your area'}
                        </h3>
                        <p className="text-[11px] text-gray-500 dark:text-slate-400">
                          {managerAreas.length > 0
                            ? `${managerAreas.slice(0, 3).join(', ')} · ${bn ? 'কেবল বাস্তব পোস্ট' : 'Real posts only'}`
                            : bn
                              ? 'মেসের এলাকা সেট থাকলে এখানে পরামর্শ দেখাবে'
                              : 'Set your mess area to see matching seeker posts'}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-lg bg-[#F7F8F5] px-2 py-0.5 text-xs font-bold tabular-nums text-[#0B5D3B] dark:bg-slate-800 dark:text-emerald-400">
                      {suggestedLookingPosts.length}
                    </span>
                  </div>

                  {suggestedLookingPosts.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-gray-200 bg-[#F7F8F5] px-3 py-4 text-center text-xs text-gray-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      {bn
                        ? 'এই মুহূর্তে আপনার এলাকায় সক্রিয় কোনো “সিট খুঁজছি” পোস্ট নেই।'
                        : 'No active looking-for-seat posts in your area right now.'}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {suggestedLookingPosts.map((lp) => (
                        <div
                          key={lp.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-gray-100 bg-[#F7F8F5] p-3 dark:border-slate-800 dark:bg-slate-950"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-gray-900 dark:text-white">
                              {lp.title}
                            </p>
                            <p className="truncate text-[11px] tabular-nums text-gray-500 dark:text-slate-400">
                              {lp.area}
                              {lp.budgetMax ? ` · ≤ ৳${lp.budgetMax.toLocaleString('en-US')}` : ''}
                              {lp.moveInDate ? ` · ${lp.moveInDate}` : ''}
                            </p>
                          </div>
                          <Link
                            to={`/feed?item=post_${lp.id}`}
                            className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg bg-[#0B5D3B] px-2.5 text-[11px] font-bold text-white"
                          >
                            <span>{bn ? 'দেখুন' : 'View'}</span>
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Exit Settlement Drafts shortcut */}
                {unpublishedDrafts.length > 0 && (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 dark:border-amber-900 dark:bg-amber-950/40">
                    <p className="mb-2 text-xs font-bold text-amber-900 dark:text-amber-200">
                      {bn
                        ? `মেস ছাড়া থেকে তৈরি ${unpublishedDrafts.length}টি খসড়া`
                        : `${unpublishedDrafts.length} draft(s) from member exit`}
                    </p>
                    <div className="space-y-2">
                      {unpublishedDrafts.map((d) => (
                        <div
                          key={d.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-white p-2.5 text-xs shadow-sm dark:bg-slate-900"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-bold text-gray-900 dark:text-white">
                              {d.title}
                            </p>
                            <p className="text-gray-500 dark:text-slate-400">
                              {formatDisplayDate(d.availableFrom, lang)}
                              {d.monthlyRentEstimate ? ` · ৳${d.monthlyRentEstimate}` : ''}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => openCreateFromDraft(d)}
                            className="min-h-[38px] shrink-0 rounded-xl bg-[#0B5D3B] px-3 text-xs font-bold text-white"
                          >
                            {bn ? 'প্রকাশ করুন' : 'Publish'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {postsLoading ? (
                  <div className="h-36 animate-pulse rounded-2xl bg-white dark:bg-slate-900" />
                ) : posts.length === 0 ? (
                  <div className="rounded-3xl border border-dashed border-gray-300 bg-white p-8 text-center shadow-sm dark:border-slate-700 dark:bg-slate-900">
                    <p className="text-sm font-semibold text-gray-700 dark:text-slate-200">
                      {bn
                        ? 'এখনো কোনো সিট/রুম খালি পোস্ট নেই।'
                        : 'No vacant seat/room posts yet.'}
                    </p>
                    <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
                      {bn
                        ? 'নতুন পোস্ট দিলে /find-seat পাতায় বিনামূল্যে দেখা যাবে। আপনার ফোন ও পূর্ণ ঠিকানা গোপন থাকবে।'
                        : 'Published listings appear free on /find-seat while keeping your address and phone private.'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {posts.map((post) => {
                      const daysLeft = getToLetDaysRemaining(post);
                      const statusMeta = TOLET_STATUS_META[post.status];
                      const isModerated =
                        post.status === 'hidden' || post.status === 'removed';

                      return (
                        <article
                          key={post.id}
                          className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
                        >
                          <div className="flex gap-3 p-3.5">
                            {post.photos[0] && (
                              <img
                                src={post.photos[0]}
                                alt={post.area}
                                className="h-20 w-20 shrink-0 rounded-xl object-cover"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold ${statusMeta.badgeClass}`}
                                >
                                  {formatToLetStatusLabel(post.status, lang)}
                                </span>
                                {post.verified && (
                                  <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                    <BadgeCheck className="h-3 w-3" />
                                    {bn ? 'যাচাইকৃত' : 'Verified'}
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 text-lg font-extrabold text-[#0B5D3B] dark:text-emerald-400">
                                ৳{post.monthlyRent.toLocaleString('en-US')}
                                <span className="ml-1 text-xs font-medium text-gray-500">
                                  /{bn ? 'মাস' : 'mo'}
                                </span>
                              </p>
                              <p className="truncate text-xs text-gray-600 dark:text-slate-300">
                                {formatToLetTypeLabel(post.type, lang)} · {post.area} ·{' '}
                                {bn
                                  ? `${post.seatsRemaining}/${post.seatsTotal} খালি`
                                  : `${post.seatsRemaining}/${post.seatsTotal} left`}
                              </p>
                                {post.status === 'published' && (
                                <p className="mt-0.5 text-[11px] text-gray-500 dark:text-slate-400">
                                  {bn
                                    ? `মেয়াদ বাকি: ${daysLeft} দিন`
                                    : `${daysLeft} day(s) left`}
                                </p>
                              )}
                              <p className="mt-1 inline-flex items-center gap-1 rounded-lg bg-[#EAF4EE] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#0B5D3B] dark:bg-emerald-950/60 dark:text-emerald-300">
                                <Sparkles className="h-3 w-3 text-[#F97316]" />
                                {bn
                                  ? `${matchCountsByPost[post.id] ?? 0} জন মিলিত খুঁজছেন`
                                  : `${matchCountsByPost[post.id] ?? 0} matched seeker(s)`}
                              </p>
                              {isModerated && (
                                <div className="mt-1.5 space-y-1.5">
                                  {post.moderatedReason && (
                                    <p className="rounded-lg bg-red-50 px-2 py-1 text-[11px] text-red-700 dark:bg-red-950/60 dark:text-red-300">
                                      {bn ? 'কারণ:' : 'Reason:'} {post.moderatedReason}
                                    </p>
                                  )}
                                  {(() => {
                                    const existing = myAppeals.find(
                                      (a) =>
                                        a.targetType === 'tolet_post' &&
                                        a.targetId === post.id
                                    );
                                    return (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setAppealTarget({
                                            targetType: 'tolet_post',
                                            targetId: post.id,
                                            targetLabel: `${post.messName} (${post.area})`,
                                            originalReason:
                                              post.moderatedReason || '',
                                          })
                                        }
                                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#0B5D3B]/30 bg-[#EAF4EE] px-2.5 text-[11px] font-bold text-[#0B5D3B] dark:border-[#6EE7B7]/30 dark:bg-[#163125] dark:text-[#6EE7B7] whitespace-nowrap cursor-pointer"
                                      >
                                        <Scale className="h-3.5 w-3.5" />
                                        <span>
                                          {existing?.status === 'pending'
                                            ? bn
                                              ? 'আপিল পর্যালোচনায়'
                                              : 'Appeal pending'
                                            : bn
                                              ? 'আপিল করুন'
                                              : 'Appeal decision'}
                                        </span>
                                      </button>
                                    );
                                  })()}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Actions */}
                          <div className="flex flex-wrap gap-1.5 border-t border-gray-100 bg-[#F7F8F5]/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/40">
                            {!isModerated && (
                              <button
                                type="button"
                                onClick={() => openEditPost(post)}
                                className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-gray-200 bg-white px-2.5 text-xs font-semibold text-gray-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                                {bn ? 'সম্পাদনা' : 'Edit'}
                              </button>
                            )}

                            {post.status === 'published' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setToLetPostStatus({ postId: post.id, status: 'paused' })
                                  }
                                  className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-orange-200 bg-white px-2.5 text-xs font-semibold text-orange-700 dark:border-orange-900 dark:bg-slate-900 dark:text-orange-300"
                                >
                                  <Pause className="h-3.5 w-3.5" />
                                  {bn ? 'স্থগিত' : 'Pause'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setToLetPostStatus({
                                      postId: post.id,
                                      status: 'closed',
                                      seatsRemaining: 0,
                                    })
                                  }
                                  className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-gray-200 bg-white px-2.5 text-xs font-semibold text-gray-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  {bn ? 'সিট পূর্ণ' : 'Mark Filled'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCopyShareLink(post.id)}
                                  className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-[#0B5D3B] dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300"
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                  {bn ? 'লিংক কপি' : 'Share Link'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSeatQrPost(post)}
                                  className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-orange-200 bg-orange-50 px-2.5 text-xs font-semibold text-[#C2410C] dark:border-orange-900 dark:bg-orange-950/60 dark:text-orange-300"
                                >
                                  <QrCode className="h-3.5 w-3.5" />
                                  {bn ? 'সিট QR' : 'Seat QR'}
                                </button>
                              </>
                            )}

                            {(post.status === 'paused' || post.status === 'draft') && (
                              <button
                                type="button"
                                onClick={async () => {
                                  if (post.seatsRemaining < 1) {
                                    openEditPost(post);
                                    return;
                                  }
                                  try {
                                    await renewToLetPost(post.id);
                                    showToast(
                                      bn
                                        ? 'পোস্ট ৩০ দিনের জন্য নবায়ন হয়েছে।'
                                        : 'Post renewed for 30 days.'
                                    );
                                  } catch (err) {
                                    showToast(
                                      getSafeUiErrorMessage(
                                        err,
                                        bn ? 'পোস্ট প্রকাশ করা যায়নি।' : 'Could not publish listing.',
                                        lang
                                      ),
                                      'err'
                                    );
                                  }
                                }}
                                className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-[#0B5D3B] px-3 text-xs font-bold text-white"
                              >
                                {post.status === 'paused' ? (
                                  <RefreshCw className="h-3.5 w-3.5" />
                                ) : (
                                  <Play className="h-3.5 w-3.5" />
                                )}
                                {post.status === 'paused'
                                  ? bn
                                    ? 'নবায়ন করুন'
                                    : 'Renew'
                                  : bn
                                    ? 'প্রকাশ করুন'
                                    : 'Publish'}
                              </button>
                            )}

                            {confirmDeleteId === post.id ? (
                              <div className="ml-auto flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await deleteToLetPost(post.id);
                                      setConfirmDeleteId(null);
                                      showToast(bn ? 'পোস্ট মুছে ফেলা হয়েছে।' : 'Post deleted.');
                                    } catch (err) {
                                      showToast(
                                        getSafeUiErrorMessage(
                                          err,
                                          bn ? 'পোস্ট মুছে ফেলা যায়নি।' : 'Could not delete listing.',
                                          lang
                                        ),
                                        'err'
                                      );
                                    }
                                  }}
                                  className="min-h-[40px] rounded-xl bg-red-600 px-3 text-xs font-bold text-white"
                                >
                                  {bn ? 'নিশ্চিত মুছুন' : 'Confirm'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="min-h-[40px] rounded-xl border border-gray-300 bg-white px-2.5 text-xs dark:bg-slate-800"
                                >
                                  {bn ? 'না' : 'No'}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(post.id)}
                                className="ml-auto inline-flex min-h-[40px] items-center gap-1 rounded-xl px-2.5 text-xs font-semibold text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                {bn ? 'মুছুন' : 'Delete'}
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              /* Enquiries Inbox Tab */
              <div className="space-y-3">
                <p className="rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                  {bn
                    ? 'আপনি কোনো জিজ্ঞাসা গ্রহণ (Accept) করলেই কেবল সেই ব্যক্তিকে পূর্ণ ঠিকানা, ফোন নম্বর ও ১:১ চ্যাট দেখানো হবে। জিজ্ঞাসা কখনো কাউকে মেসে যোগ করে না।'
                    : 'Only accepted enquiries receive your exact address, phone, and 1:1 chat. Enquiries never add anyone to your mess.'}
                </p>

                {enquiries.length === 0 ? (
                  <div className="rounded-3xl border border-dashed border-gray-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
                    <p className="text-sm font-semibold text-gray-600 dark:text-slate-300">
                      {bn
                        ? 'এখনো কোনো জিজ্ঞাসা আসেনি।'
                        : 'No enquiries received yet.'}
                    </p>
                  </div>
                ) : (
                  enquiries.map((enq) => {
                    const busy = decisionBusyId === enq.id;
                    return (
                      <div
                        key={enq.id}
                        className="rounded-2xl border border-gray-100 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="truncate text-sm font-bold text-gray-900 dark:text-white">
                              {enq.enquirerName}
                            </h3>
                            <p className="text-xs text-gray-500 dark:text-slate-400">
                              {enq.postArea} · {formatToLetTypeLabel(enq.postType, lang)}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <span
                              className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                                enq.status === 'accepted'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                  : enq.status === 'declined'
                                    ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                                    : enq.status === 'withdrawn'
                                      ? 'bg-gray-100 text-gray-700 dark:bg-slate-800 dark:text-slate-300'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                              }`}
                            >
                              {formatEnquiryStatusLabel(enq.status, lang)}
                            </span>
                            {enq.unreadByManager > 0 && (
                              <span className="rounded-md bg-[#F97316] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">
                                {enq.unreadByManager}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setReportTarget(enq);
                                setReportReason('');
                              }}
                              className="flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-red-500 dark:hover:bg-slate-800"
                              aria-label={bn ? 'রিপোর্ট' : 'Report'}
                            >
                              <Flag className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <p className="mt-2 whitespace-pre-wrap break-words rounded-xl bg-[#F7F8F5] p-2.5 text-sm text-gray-800 dark:bg-slate-800 dark:text-slate-100">
                          {enq.message}
                        </p>

                        {enq.decisionReason && enq.status === 'declined' && (
                          <p className="mt-1.5 text-xs text-red-600 dark:text-red-300">
                            {bn ? 'কারণ:' : 'Reason:'} {enq.decisionReason}
                          </p>
                        )}

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-2.5 dark:border-slate-800">
                          {enq.lastMessageText ? (
                            <p className="min-w-0 flex-1 truncate text-xs text-gray-500 dark:text-slate-400">
                              {enq.lastMessageText}
                            </p>
                          ) : (
                            <span className="text-[11px] text-gray-400 dark:text-slate-500">
                              {enq.contactShared
                                ? bn
                                  ? 'ঠিকানা/নম্বর শেয়ার করা হয়েছে'
                                  : 'Contact shared'
                                : bn
                                  ? 'ঠিকানা/নম্বর গোপন আছে'
                                  : 'Contact private'}
                            </span>
                          )}
                          <div className="flex items-center gap-2">
                            {enq.status === 'pending' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleAcceptEnquiry(enq)}
                                className="min-h-[40px] rounded-xl bg-[#0B5D3B] px-3 text-xs font-bold text-white hover:bg-[#063D27] disabled:opacity-50"
                              >
                                {bn ? 'চ্যাট চালু করুন' : 'Accept chat'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setActiveChatEnquiry(enq)}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#F97316] px-3.5 text-xs font-bold text-white"
                            >
                              <MessageCircle className="h-4 w-4" />
                              {bn ? 'থ্রেড / ব্যবস্থা' : 'Open Thread'}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </>
        )}
      </main>

      {/* Create / Edit Post Sheet */}
      {sheetOpen && (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-[#F7F8F5] shadow-2xl dark:bg-slate-950 sm:rounded-3xl">
            <div className="flex items-center justify-between bg-[#0B5D3B] px-4 py-3 text-white">
              <h2 className="text-base font-bold">
                {editingPost
                  ? bn
                    ? 'পোস্ট সম্পাদনা'
                    : 'Edit Listing'
                  : bn
                    ? 'সিট/রুম খালি পোস্ট'
                    : 'New Vacant Seat Post'}
              </h2>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-white/15"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              {(() => {
                const dup = findPotentialDuplicateToLet(
                  posts,
                  {
                    type: form.type,
                    area: form.area,
                    monthlyRent: form.monthlyRent,
                    availableFrom: form.availableFrom,
                  },
                  editingPost?.id ?? null
                );
                if (!dup) return null;
                return (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                    {bn
                      ? `সতর্কতা: একই এলাকায় (${dup.area}) একই ধরনের (৳${dup.monthlyRent}) একটি পোস্ট আগে থেকেই আছে। ডুপ্লিকেট এড়াতে চাইলে আগেরটি এডিট করুন।`
                      : `Heads up: A similar ${dup.type} post in ${dup.area} (৳${dup.monthlyRent}) already exists. Consider editing it instead.`}
                  </div>
                );
              })()}
              {/* Type */}
              <div>
                <label className="mb-1.5 block text-xs font-bold text-gray-700 dark:text-slate-300">
                  {bn ? 'ধরন' : 'Type'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['seat', 'room'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, type: t }))}
                      className={`min-h-[44px] rounded-xl border text-sm font-bold transition ${
                        form.type === t
                          ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                          : 'border-gray-200 bg-white text-gray-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                      }`}
                    >
                      {formatToLetTypeLabel(t, lang)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Area (Gazipur first + custom) */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-bold text-gray-700 dark:text-slate-300">
                    {bn ? 'এলাকা (সর্বজনীন)' : 'Area (Public)'} *
                  </label>
                  <button
                    type="button"
                    onClick={() => setCustomAreaMode((v) => !v)}
                    className="text-xs font-semibold text-[#F97316]"
                  >
                    {customAreaMode
                      ? bn
                        ? 'তালিকা থেকে বাছুন'
                        : 'Pick from list'
                      : bn
                        ? 'নিজে লিখুন'
                        : 'Custom area'}
                  </button>
                </div>
                {customAreaMode ? (
                  <input
                    type="text"
                    value={form.area}
                    onChange={(e) => setForm((p) => ({ ...p, area: e.target.value }))}
                    maxLength={80}
                    placeholder={bn ? 'এলাকার নাম লিখুন...' : 'Enter area name...'}
                    className="min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-3 text-sm focus:border-[#0B5D3B] focus:outline-none dark:border-slate-700 dark:bg-slate-900"
                  />
                ) : (
                  <select
                    value={form.area}
                    onChange={(e) => {
                      if (e.target.value === '__custom__') {
                        setCustomAreaMode(true);
                        setForm((p) => ({ ...p, area: '' }));
                      } else {
                        setForm((p) => ({ ...p, area: e.target.value }));
                      }
                    }}
                    className="min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-3 text-sm focus:border-[#0B5D3B] focus:outline-none dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="">{bn ? 'এলাকা নির্বাচন করুন' : 'Select area'}</option>
                    <optgroup label={bn ? 'গাজীপুর (জনপ্রিয়)' : 'Gazipur (Popular)'}>
                      {GAZIPUR_AREAS.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label={bn ? 'ঢাকা ও অন্যান্য' : 'Dhaka & Others'}>
                      {OTHER_AREAS.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </optgroup>
                    <option value="__custom__">
                      {bn ? '+ অন্য এলাকা লিখুন...' : '+ Other custom area...'}
                    </option>
                  </select>
                )}
              </div>

              {/* Rent & Advance */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-gray-700 dark:text-slate-300">
                    {bn ? 'মাসিক ভাড়া (৳)' : 'Monthly Rent (৳)'} *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500000}
                    value={form.monthlyRent || ''}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, monthlyRent: Number(e.target.value) || 0 }))
                    }
                    className="min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-gray-700 dark:text-slate-300">
                    {bn ? 'অগ্রিম (৳)' : 'Advance (৳)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={1000000}
                    value={form.advance || ''}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, advance: Number(e.target.value) || 0 }))
                    }
                    className="min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
              </div>

              {/* Available date & Seats */}
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-3 sm:col-span-1">
                  <label className="mb-1 block text-xs font-bold text-gray-700 dark:text-slate-300">
                    {bn ? 'খালি তারিখ' : 'Available from'} *
                  </label>
                  <input
                    type="date"
                    value={form.availableFrom}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, availableFrom: e.target.value }))
                    }
                    className="min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-2.5 text-sm dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-gray-700 dark:text-slate-300">
                    {bn ? 'মোট সিট' : 'Total Seats'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={form.seatsTotal}
                    onChange={(e) => {
                      const val = Math.max(1, Math.min(20, Number(e.target.value) || 1));
                      setForm((p) => ({
                        ...p,
                        seatsTotal: val,
                        seatsRemaining: Math.min(Math.max(1, p.seatsRemaining), val),
                      }));
                    }}
                    className="min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-gray-700 dark:text-slate-300">
                    {bn ? 'খালি সিট' : 'Remaining'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={form.seatsTotal}
                    value={form.seatsRemaining}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        seatsRemaining: Math.max(
                          0,
                          Math.min(p.seatsTotal, Number(e.target.value) || 0)
                        ),
                      }))
                    }
                    className="min-h-[44px] w-full rounded-xl border border-gray-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
              </div>

              {/* Preferred member type */}
              <div>
                <label className="mb-1.5 block text-xs font-bold text-gray-700 dark:text-slate-300">
                  {bn ? 'কাদের জন্য প্রযোজ্য' : 'Preferred Member Type'}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {TOLET_PREFERRED_OPTIONS.map((pOpt) => (
                    <button
                      key={pOpt.id}
                      type="button"
                      onClick={() =>
                        setForm((p) => ({ ...p, preferredMemberType: pOpt.id }))
                      }
                      className={`min-h-[42px] rounded-xl border text-xs font-bold ${
                        form.preferredMemberType === pOpt.id
                          ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                          : 'border-gray-200 bg-white text-gray-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                      }`}
                    >
                      {bn ? pOpt.bn : pOpt.en}
                    </button>
                  ))}
                </div>
              </div>

              {/* Facilities chips */}
              <div>
                <label className="mb-1.5 block text-xs font-bold text-gray-700 dark:text-slate-300">
                  {bn ? 'সুবিধাসমূহ' : 'Facilities'}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {TOLET_FACILITIES.map((f) => {
                    const active = form.facilities.includes(f.id);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => toggleFacility(f.id)}
                        className={`min-h-[40px] rounded-xl border px-3 text-xs font-semibold transition ${
                          active
                            ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                            : 'border-gray-200 bg-white text-gray-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        {formatFacilityLabel(f.id, lang)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Description */}
              <div>
                <label className="mb-1 block text-xs font-bold text-gray-700 dark:text-slate-300">
                  {bn ? 'বিবরণ' : 'Description'}
                </label>
                <textarea
                  value={form.description}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, description: e.target.value }))
                  }
                  rows={3}
                  maxLength={1000}
                  placeholder={
                    bn
                      ? 'রুমের পরিবেশ, যাতায়াত, নিয়মকানুন ইত্যাদি লিখুন (পূর্ণ ঠিকানা/ফোন এখানে লিখবেন না)...'
                      : 'Room vibe, rules, transport (do NOT put phone/exact address here)...'
                  }
                  className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-900"
                />
              </div>

              {/* Photos (up to 4 compressed) */}
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-bold text-gray-700 dark:text-slate-300">
                    {bn
                      ? `ছবি (${form.photos.length}/${TOLET_MAX_PHOTOS})`
                      : `Photos (${form.photos.length}/${TOLET_MAX_PHOTOS})`}
                  </label>
                  {photoBusy && (
                    <span className="text-xs text-[#F97316]">
                      {bn ? 'কম্প্রেস হচ্ছে...' : 'Compressing...'}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {form.photos.map((src, idx) => (
                    <div key={idx} className="relative h-20 overflow-hidden rounded-xl border border-gray-200 dark:border-slate-700">
                      <img src={src} alt="" className="h-full w-full object-cover" />
                      <button
                        type="button"
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            photos: p.photos.filter((_, i) => i !== idx),
                          }))
                        }
                        className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-white"
                        aria-label="Remove photo"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                  {form.photos.length < TOLET_MAX_PHOTOS && (
                    <label className="flex h-20 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-300 bg-white text-gray-500 transition hover:border-[#0B5D3B] hover:text-[#0B5D3B] dark:border-slate-700 dark:bg-slate-900">
                      <ImagePlus className="h-5 w-5" />
                      <span className="mt-0.5 text-[10px] font-semibold">
                        {bn ? 'যোগ' : 'Add'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={handlePhotoUpload}
                      />
                    </label>
                  )}
                </div>
              </div>

              {/* Strictly PRIVATE section */}
              <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-900 dark:bg-emerald-950/40">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B5D3B] dark:text-emerald-300">
                  <Lock className="h-4 w-4" />
                  <span>
                    {bn
                      ? 'গোপন যোগাযোগ তথ্য (পাবলিকে কখনো দেখাবে না)'
                      : 'Private Contact Details (Never Public)'}
                  </span>
                </div>
                <p className="text-[11px] text-emerald-900/80 dark:text-emerald-200/80">
                  {bn
                    ? 'এই ঠিকানা ও ফোন নম্বর শুধু আপনি কোনো জিজ্ঞাসা গ্রহণ (Accept) করলেই সেই ব্যক্তিকে দেখানো হবে।'
                    : 'Only revealed to an enquirer after you explicitly accept their enquiry.'}
                </p>
                <div>
                  <label className="mb-1 flex items-center gap-1 text-xs font-bold text-gray-700 dark:text-slate-200">
                    <MapPin className="h-3.5 w-3.5" />
                    {bn ? 'পূর্ণ ঠিকানা' : 'Exact Address'} *
                  </label>
                  <input
                    type="text"
                    value={form.exactAddress}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, exactAddress: e.target.value }))
                    }
                    maxLength={300}
                    placeholder={
                      bn
                        ? 'বাসা নম্বর, রোড, তলা, ল্যান্ডমার্ক...'
                        : 'House #, road, floor, landmark...'
                    }
                    className="min-h-[44px] w-full rounded-xl border border-emerald-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 flex items-center gap-1 text-xs font-bold text-gray-700 dark:text-slate-200">
                    <Phone className="h-3.5 w-3.5" />
                    {bn ? 'ম্যানেজারের ফোন নম্বর' : 'Manager Phone Number'} *
                  </label>
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                    maxLength={30}
                    placeholder="01XXXXXXXXX"
                    className="min-h-[44px] w-full rounded-xl border border-emerald-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
              </div>

              {formError && (
                <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:bg-red-950/60 dark:text-red-300">
                  {formError}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-gray-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                disabled={saving || photoBusy}
                onClick={() => handleSave(false)}
                className="min-h-[46px] rounded-xl border border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {bn ? 'খসড়া রাখুন' : 'Save Draft'}
              </button>
              <button
                type="button"
                disabled={saving || photoBusy}
                onClick={() => handleSave(true)}
                className="min-h-[46px] rounded-xl bg-[#0B5D3B] text-xs font-bold text-white hover:bg-[#063D27] disabled:opacity-50"
              >
                {saving
                  ? bn
                    ? 'সংরক্ষণ হচ্ছে...'
                    : 'Saving...'
                  : bn
                    ? 'প্রকাশ করুন'
                    : 'Publish Now'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report Enquiry Modal */}
      {reportTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleReportEnquiry}
            className="w-full max-w-md space-y-3 rounded-3xl bg-white p-5 shadow-2xl dark:bg-slate-900"
          >
            <h3 className="text-base font-bold text-gray-900 dark:text-white">
              {bn ? 'জিজ্ঞাসা রিপোর্ট করুন' : 'Report Enquiry'}
            </h3>
            <p className="text-xs text-gray-500">{reportTarget.enquirerName}</p>
            <textarea
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              rows={3}
              minLength={3}
              maxLength={400}
              required
              placeholder={
                bn ? 'রিপোর্টের কারণ লিখুন (স্প্যাম/অসদাচরণ)...' : 'Reason for reporting...'
              }
              className="w-full rounded-xl border border-gray-200 bg-[#F7F8F5] px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="min-h-[44px] rounded-xl border border-gray-200 px-4 text-xs font-semibold"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={reportBusy || reportReason.trim().length < 3}
                className="min-h-[44px] rounded-xl bg-red-600 px-4 text-xs font-bold text-white"
              >
                {bn ? 'রিপোর্ট পাঠান' : 'Submit Report'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 1:1 Enquiry Chat Modal */}
      {activeChatEnquiry && user && (
        <ToLetEnquiryChatModal
          enquiry={activeChatEnquiry}
          viewerUid={user.uid}
          viewerName={profile?.name || user.displayName || 'ম্যানেজার'}
          viewerPhotoURL={user.photoURL}
          isManagerViewer={true}
          managerInviteCode={activeMess?.inviteCode ?? null}
          onClose={() => setActiveChatEnquiry(null)}
          onReport={(enq) => {
            setReportTarget(enq);
            setReportReason('');
          }}
        />
      )}

      <SeatQrModal post={seatQrPost} onClose={() => setSeatQrPost(null)} />
      {user?.uid && (
        <ModerationAppealModal
          target={appealTarget}
          userId={user.uid}
          userName={profile?.name || user.displayName || 'ম্যানেজার'}
          existingAppeal={
            appealTarget
              ? myAppeals.find(
                  (a) =>
                    a.targetType === appealTarget.targetType &&
                    a.targetId === appealTarget.targetId
                ) ?? null
              : null
          }
          onClose={() => setAppealTarget(null)}
          onSubmitted={() => {
            void fetchMyModerationAppeals(user.uid).then(setMyAppeals);
          }}
        />
      )}
    </div>
  );
};
