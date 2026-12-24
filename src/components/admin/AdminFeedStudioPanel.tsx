import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  Bell,
  Calendar,
  ExternalLink,
  ImagePlus,
  Loader2,
  Megaphone,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import {
  ADMIN_POST_KIND_META,
  parseAdminPostMeta,
  type AdminFeedPostKind,
  type AdminFeedTargetAudience,
  type FeedPost,
} from '../../lib/feedEngine';
import {
  deleteAdminFeedPost,
  fetchAdminFeedPosts,
  fetchMessReportsForAdminStudio,
  fetchOpenModerationCountAdmin,
  publishAdminFeedPost,
  togglePinAdminFeedPost,
  type AdminMessSummaryOption,
} from '../../lib/adminFeedStudioService';
import { compressPromoImageToDataUrl } from '../../lib/promoEngine';
import { AdminFeedCardBody } from '../feed/AdminFeedCardBody';

interface AdminFeedStudioPanelProps {
  actorEmail: string;
  canEdit: boolean;
  onOpenModeration?: () => void;
}

const KIND_ORDER: AdminFeedPostKind[] = [
  'product_ad',
  'mess_report',
  'announcement',
  'featured_mess',
  'poll',
  'notice',
  'offer',
  'tips',
];

const KIND_ICONS: Record<AdminFeedPostKind, React.ComponentType<{ className?: string }>> = {
  product_ad: ShoppingBag,
  mess_report: BarChart3,
  announcement: Megaphone,
  featured_mess: Award,
  poll: Sparkles,
  notice: Bell,
  offer: Tag,
  tips: Send,
};

export const AdminFeedStudioPanel: React.FC<AdminFeedStudioPanelProps> = ({
  actorEmail,
  canEdit,
  onOpenModeration,
}) => {
  const { user } = useAuth();
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();

  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [messes, setMesses] = useState<AdminMessSummaryOption[]>([]);
  const [openReportsCount, setOpenReportsCount] = useState(0);
  const [loading, setLoading] = useState(true);

  // Composer state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [kind, setKind] = useState<AdminFeedPostKind>('mess_report');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [area, setArea] = useState('বাংলাদেশ');
  const [pinned, setPinned] = useState(false);
  const [scheduleAt, setScheduleAt] = useState('');
  const [aud, setAud] = useState<AdminFeedTargetAudience>('all');
  const [photoUrl, setPhotoUrl] = useState('');

  // Mess report / featured mess fields
  const [selectedMessId, setSelectedMessId] = useState('');
  const [messName, setMessName] = useState('');
  const [messNumber, setMessNumber] = useState('');
  const [progressPct, setProgressPct] = useState(80);
  const [perfLabel, setPerfLabel] = useState('ভালো');
  const [goodPoints, setGoodPoints] = useState('');
  const [badPoints, setBadPoints] = useState('');
  const [avgMealRate, setAvgMealRate] = useState<string>('');
  const [mealRateTrend, setMealRateTrend] = useState<'up' | 'down' | 'stable' | 'none'>('none');
  const [transparencyPct, setTransparencyPct] = useState<string>('');

  // Product ad / Offer / Announcement link fields
  const [linkUrl, setLinkUrl] = useState('');
  const [btnLabel, setBtnLabel] = useState('');
  const [badge, setBadge] = useState('');

  // Poll fields
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);

  const [uploadingImg, setUploadingImg] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [postList, messList, openCount] = await Promise.all([
        fetchAdminFeedPosts(),
        fetchMessReportsForAdminStudio(),
        fetchOpenModerationCountAdmin(),
      ]);
      setPosts(postList);
      setMesses(messList);
      setOpenReportsCount(openCount);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const resetForm = (nextKind: AdminFeedPostKind = kind) => {
    setEditingId(null);
    setKind(nextKind);
    setTitle('');
    setBody('');
    setArea('বাংলাদেশ');
    setPinned(nextKind === 'announcement');
    setScheduleAt('');
    setAud('all');
    setPhotoUrl('');
    setSelectedMessId('');
    setMessName('');
    setMessNumber('');
    setProgressPct(80);
    setPerfLabel(lang === 'en' ? 'Good' : 'ভালো');
    setGoodPoints('');
    setBadPoints('');
    setAvgMealRate('');
    setMealRateTrend('none');
    setTransparencyPct('');
    setLinkUrl('');
    setBtnLabel(nextKind === 'product_ad' || nextKind === 'offer' ? (lang === 'en' ? 'View product' : 'পণ্য দেখুন') : '');
    setBadge('');
    setPollOptions(['', '']);
    setFormError(null);
  };

  const handleSelectMess = (messId: string) => {
    setSelectedMessId(messId);
    const m = messes.find((x) => x.messId === messId);
    if (!m) return;

    setMessName(m.messName);
    setMessNumber(messId.slice(-6).toUpperCase());
    setArea(m.area || 'বাংলাদেশ');

    const clarity = m.hisabClarityPct ?? 60;
    const foodScore = m.foodRatingAvg != null ? Math.round((m.foodRatingAvg / 5) * 100) : clarity;
    const blended = Math.max(0, Math.min(100, Math.round(clarity * 0.65 + foodScore * 0.35)));
    setProgressPct(blended);
    setTransparencyPct(m.hisabClarityPct != null ? String(m.hisabClarityPct) : '');
    setAvgMealRate(m.avgMealRate != null ? String(m.avgMealRate) : '');
    setMealRateTrend(m.mealRateTrend);

    const verdict =
      blended >= 75
        ? bi('ভালো পারফরম্যান্স', 'Good performance')
        : blended >= 50
        ? bi('মধ্যম পারফরম্যান্স', 'Average performance')
        : bi('উন্নতির প্রয়োজন', 'Needs improvement');
    setPerfLabel(verdict);

    if (kind === 'mess_report') {
      setTitle(
        bi(
          `${m.messName} — মাসিক মেস রিপোর্ট`,
          `${m.messName} — Mess Performance Report`
        )
      );
      setBody(
        bi(
          `${m.messName} (${m.area || 'বাংলাদেশ'}) এর সমষ্টিগত পারফরম্যান্স রিপোর্ট। ${m.closedMonthsCount}/${m.totalMonthsTracked} মাস সময়মতো হিসাব বন্ধ ও ${m.activeMembersCount} জন সক্রিয় সদস্য। কোনো ব্যক্তিগত তথ্য প্রকাশ করা হয়নি।`,
          `Aggregate performance snapshot for ${m.messName} (${m.area || 'Bangladesh'}). ${m.closedMonthsCount}/${m.totalMonthsTracked} months closed on time with ${m.activeMembersCount} active members. Zero private member data exposed.`
        )
      );
      setGoodPoints(
        m.hisabClarityPct != null && m.hisabClarityPct >= 75
          ? bi(`হিসাব স্বচ্ছতা ${m.hisabClarityPct}% ও নিয়মিত ক্লোজিং।`, `${m.hisabClarityPct}% transparency & consistent closing.`)
          : bi(`${m.activeMembersCount} জন সক্রিয় সদস্যের চলমান রেকর্ড।`, `Active tracking across ${m.activeMembersCount} members.`)
      );
      setBadPoints(
        m.mealRateTrend === 'up'
          ? bi('মিল রেট আগের তুলনায় সামান্য বেড়েছে।', 'Meal rate trended slightly higher.')
          : m.foodRatingCount === 0
          ? bi('খাবার রেটিং আরও সংগ্রহ করা প্রয়োজন।', 'Needs more meal quality feedback votes.')
          : ''
      );
    } else if (kind === 'featured_mess') {
      setTitle(bi(`ফিচার্ড মেস: ${m.messName}`, `Featured Mess: ${m.messName}`));
      setPerfLabel(
        `${m.hisabClarityPct != null ? `${m.hisabClarityPct}% স্বচ্ছতা` : 'সক্রিয় মেস'}${
          m.avgMealRate != null ? ` · ৳${m.avgMealRate}/মিল` : ''
        }`
      );
      setBody(
        bi(
          `স্বচ্ছ হিসাব ও নিয়মিত পরিচালনার জন্য ${m.messName} এই সপ্তাহের ফিচার্ড মেস। নিচে ট্যাপ করে সম্পূর্ণ মেস প্রোফাইল দেখুন।`,
          `${m.messName} is spotlighted for transparent accounts and consistent management. Tap below to open its Mess Profile.`
        )
      );
    }
  };

  const handleEditPost = (post: FeedPost) => {
    const meta = parseAdminPostMeta(post);
    setEditingId(post.id);
    setKind(meta.kind || (post.type === 'mess_report' ? 'mess_report' : 'tips'));
    setTitle(post.title);
    setBody(post.body);
    setArea(post.area || 'বাংলাদেশ');
    setPinned(meta.pinned);
    setScheduleAt(meta.scheduleAt || '');
    setAud(meta.aud);
    setPhotoUrl(post.photos?.[0] || '');
    setSelectedMessId(meta.messId || '');
    setMessName(meta.messName);
    setMessNumber(meta.messNumber);
    setProgressPct(meta.progressPct || 80);
    setPerfLabel(meta.perfLabel);
    setGoodPoints(meta.goodPoints);
    setBadPoints(meta.badPoints);
    setAvgMealRate(meta.avgMealRate != null ? String(meta.avgMealRate) : '');
    setMealRateTrend(meta.mealRateTrend);
    setTransparencyPct(meta.transparencyPct != null ? String(meta.transparencyPct) : '');
    setLinkUrl(meta.linkUrl);
    setBtnLabel(meta.btnLabel);
    setBadge(meta.badge);
    setPollOptions(meta.options.length >= 2 ? meta.options : ['', '']);
    setFormError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingImg(true);
    setFormError(null);
    try {
      const dataUrl = await compressPromoImageToDataUrl(file);
      setPhotoUrl(dataUrl);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : bi('ছবি আপলোড হয়নি।', 'Image upload failed.'));
    } finally {
      setUploadingImg(false);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !user?.uid || submitting) return;
    setFormError(null);
    setSubmitting(true);
    try {
      await publishAdminFeedPost({
        id: editingId ?? undefined,
        kind,
        title,
        body,
        area,
        pinned,
        scheduleAt: scheduleAt || null,
        aud,
        photos: photoUrl ? [photoUrl] : [],
        messId: selectedMessId || null,
        messName,
        messNumber,
        progressPct,
        perfLabel,
        goodPoints,
        badPoints,
        avgMealRate: avgMealRate ? Number(avgMealRate) : null,
        mealRateTrend,
        transparencyPct: transparencyPct ? Number(transparencyPct) : null,
        linkUrl,
        btnLabel,
        badge,
        pollOptions,
        actorUid: user.uid,
        actorName: user.displayName || 'MessFamily Official',
        actorEmail,
        actorPhotoURL: user.photoURL || null,
      });
      showToast(
        editingId
          ? bi('পোস্ট আপডেট হয়েছে ✓', 'Admin post updated ✓')
          : bi('পোস্ট ফিডে প্রকাশ হয়েছে ✓', 'Published to feed ✓'),
        'success'
      );
      resetForm(kind);
      await loadAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : bi('প্রকাশ করা যায়নি।', 'Could not publish.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePin = async (post: FeedPost) => {
    const currentlyPinned = parseAdminPostMeta(post).pinned;
    try {
      await togglePinAdminFeedPost(post, !currentlyPinned, actorEmail);
      showToast(
        !currentlyPinned
          ? bi('পোস্ট উপরে পিন করা হয়েছে ✓', 'Post pinned to top ✓')
          : bi('পিন সরানো হয়েছে', 'Post unpinned'),
        'success'
      );
      await loadAll();
    } catch {
      showToast(bi('পিন পরিবর্তন করা যায়নি।', 'Could not update pin.'), 'error');
    }
  };

  const handleDelete = async (post: FeedPost) => {
    try {
      await deleteAdminFeedPost(post.id, post.title, actorEmail);
      showToast(bi('পোস্ট মুছে ফেলা হয়েছে।', 'Admin post deleted.'), 'success');
      await loadAll();
    } catch {
      showToast(bi('মুছে ফেলা যায়নি।', 'Could not delete post.'), 'error');
    }
  };

  // Live preview object for AdminFeedCardBody
  const previewPost: FeedPost = useMemo(() => {
    const reportMeta =
      kind === 'mess_report'
        ? {
            messName: messName || 'মডেল মেস',
            messNumber: messNumber || 'M-101',
            area,
            progressPct,
            perfLabel: perfLabel || bi('ভালো', 'Good'),
            goodPoints,
            badPoints,
            meta: JSON.stringify({
              kind: 'mess_report',
              pinned,
              scheduleAt,
              aud,
              messId: selectedMessId,
              avgMealRate: avgMealRate ? Number(avgMealRate) : null,
              mealRateTrend,
              transparencyPct: transparencyPct ? Number(transparencyPct) : null,
            }),
          }
        : kind === 'featured_mess'
        ? {
            kind,
            messId: selectedMessId,
            messName: messName || title || 'মডেল মেস',
            area,
            perfLabel: perfLabel || '৯৫% স্বচ্ছতা · ৳৫৮/মিল',
            pinned,
            scheduleAt,
            aud,
          }
        : kind === 'poll'
        ? {
            kind,
            options: pollOptions.map((o) => o.trim()).filter(Boolean).length >= 2
              ? pollOptions.map((o) => o.trim()).filter(Boolean)
              : [bi('হ্যাঁ, অবশ্যই', 'Yes, definitely'), bi('উন্নতি দরকার', 'Needs work')],
            pinned,
            scheduleAt,
            aud,
          }
        : {
            kind,
            linkUrl,
            btnLabel,
            badge,
            pinned,
            scheduleAt,
            aud,
          };
    return {
      id: 'preview-post',
      type: kind === 'mess_report' ? 'mess_report' : 'tips',
      authorUid: user?.uid || 'admin',
      authorName: 'MessFamily Official',
      authorRole: 'admin',
      authorMessId: selectedMessId || null,
      authorMessName: messName || 'MessFamily Official',
      area,
      title: title || bi('পোস্টের শিরোনাম', 'Post headline'),
      body: body || bi('এখানে আপনার বিস্তারিত বিবরণ দেখাবে...', 'Your post copy will appear here...'),
      photos: photoUrl ? [photoUrl] : [],
      audience: 'public',
      shareCount: 0,
      reportMeta,
      budgetMin: null,
      budgetMax: null,
      moveInDate: null,
      preferredMemberType: 'all',
      status: 'active',
      moderatedReason: null,
      moderatedByEmail: null,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
  }, [
    kind,
    messName,
    messNumber,
    area,
    progressPct,
    perfLabel,
    goodPoints,
    badPoints,
    pinned,
    scheduleAt,
    aud,
    selectedMessId,
    avgMealRate,
    mealRateTrend,
    transparencyPct,
    title,
    body,
    photoUrl,
    pollOptions,
    linkUrl,
    btnLabel,
    badge,
    user?.uid,
    bi,
  ]);

  const audienceLabel = (a: AdminFeedTargetAudience) => {
    if (a === 'members') return bi('সদস্য', 'Members');
    if (a === 'managers') return bi('ম্যানেজার', 'Managers');
    if (a === 'non_members') return bi('নতুন ইউজার', 'Non-members');
    return bi('সবাই', 'All');
  };

  return (
    <div className="space-y-5">
      {/* Quick Status Strip + Moderation Queue Jump */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-3.5">
          <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
            {bi('মোট অ্যাডমিন পোস্ট', 'Admin posts')}
          </div>
          <div className="text-xl font-extrabold text-[#14201A] dark:text-[#F0F5F2] mt-0.5">
            {posts.length}
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-3.5">
          <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
            {bi('পিন করা পোস্ট', 'Pinned')}
          </div>
          <div className="text-xl font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] mt-0.5">
            {posts.filter((p) => parseAdminPostMeta(p).pinned).length}
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-3.5">
          <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
            {bi('মেস রিপোর্ট ডেটা', 'Mess reports ready')}
          </div>
          <div className="text-xl font-extrabold text-[#14201A] dark:text-[#F0F5F2] mt-0.5">
            {messes.length}
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenModeration}
          className="rounded-2xl bg-[#FFF7ED] dark:bg-[#2F1D11] border border-[#F97316]/30 p-3.5 text-left hover:bg-[#FFEDD5] dark:hover:bg-[#3A2313] cursor-pointer transition-colors"
        >
          <div className="text-[11px] font-bold text-[#C2410C] dark:text-[#FDBA74] flex items-center gap-1">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{bi('মডারেশন কিউ', 'Moderation queue')}</span>
          </div>
          <div className="text-xl font-extrabold text-[#EA580C] dark:text-[#FDBA74] mt-0.5 flex items-center justify-between">
            <span>{openReportsCount}</span>
            <ExternalLink className="w-3.5 h-3.5 opacity-75" />
          </div>
        </button>
      </div>

      {/* Composer + Live Preview Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <form
          onSubmit={handlePublish}
          className="xl:col-span-7 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                {editingId
                  ? bi('অ্যাডমিন পোস্ট এডিট করুন', 'Edit admin post')
                  : bi('নতুন ফিড পোস্ট তৈরি করুন', 'Publish to MessFamily Feed')}
              </h3>
              <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                {bi(
                  'প্রতিটি পোস্টে লাইক, কমেন্ট ও শেয়ার সক্রিয় থাকে।',
                  'Every post supports real likes, comments, and shares.'
                )}
              </p>
            </div>
            {editingId && (
              <button
                type="button"
                onClick={() => resetForm(kind)}
                className="min-h-[36px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#2A3830] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>{bi('বাতিল', 'Cancel')}</span>
              </button>
            )}
          </div>

          {/* 8 Post Type Selector */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {KIND_ORDER.map((k) => {
              const Icon = KIND_ICONS[k];
              const active = kind === k;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setKind(k);
                    if (!btnLabel && (k === 'product_ad' || k === 'offer')) {
                      setBtnLabel(bi('পণ্য দেখুন', 'View product'));
                    }
                  }}
                  className={`min-h-[42px] px-2.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                      : 'bg-[#F7F8F5] dark:bg-[#0E1813] border-[#E3E9E4] dark:border-[#24372D] text-[#14201A] dark:text-[#EDF3EF] hover:border-[#0B5D3B]/40'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {lang === 'en' ? ADMIN_POST_KIND_META[k].en : ADMIN_POST_KIND_META[k].bn}
                  </span>
                </button>
              );
            })}
          </div>

          <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
            {lang === 'en' ? ADMIN_POST_KIND_META[kind].descEn : ADMIN_POST_KIND_META[kind].descBn}
          </p>

          {/* Mess Auto-fill Picker for mess_report / featured_mess */}
          {(kind === 'mess_report' || kind === 'featured_mess') && (
            <div className="rounded-xl bg-[#EAF4EE]/60 dark:bg-[#142B21] border border-[#0B5D3B]/20 p-3 space-y-2">
              <label className="text-xs font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] block">
                {bi(
                  'মেস বেছে নিন (আসল সমষ্টিগত রিপোর্ট অটো-ফিল হবে)',
                  'Select a mess (auto-fills real aggregate metrics)'
                )}
              </label>
              <select
                value={selectedMessId}
                onChange={(e) => handleSelectMess(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#2A3830] text-xs font-semibold"
              >
                <option value="">{bi('ম্যানুয়ালি লিখুন বা মেস নির্বাচন করুন...', 'Select mess or enter manually...')}</option>
                {messes.map((m) => (
                  <option key={m.messId} value={m.messId}>
                    {m.messName} {m.area ? `(${m.area})` : ''} — {m.hisabClarityPct ?? '—'}% clarity
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Core Headline & Copy */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1">
              <label className="text-xs font-bold text-[#405248] dark:text-[#B9C8BF]">
                {bi('শিরোনাম', 'Headline')}
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                required
                placeholder={bi('সংক্ষিপ্ত আকর্ষণীয় শিরোনাম', 'Clear headline')}
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-bold text-[#405248] dark:text-[#B9C8BF]">
                {bi('এলাকা', 'Area')}
              </label>
              <input
                type="text"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                maxLength={80}
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-sm"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-bold text-[#405248] dark:text-[#B9C8BF]">
              {bi('বিবরণ', 'Body copy')}
            </label>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={3}
              maxLength={1200}
              required
              placeholder={bi('ফিডে দেখানোর মূল লেখা...', 'Main text displayed in feed...')}
              className="w-full px-3 py-2.5 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-sm resize-none"
            />
          </div>

          {/* Mess Report Fields */}
          {kind === 'mess_report' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <input
                type="text"
                value={messName}
                onChange={(e) => setMessName(e.target.value)}
                placeholder={bi('মেসের নাম', 'Mess name')}
                className="col-span-2 min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
              />
              <input
                type="text"
                value={messNumber}
                onChange={(e) => setMessNumber(e.target.value)}
                placeholder={bi('মেস নম্বর (#)', 'Mess #')}
                className="min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
              />
              <input
                type="number"
                min={0}
                max={100}
                value={progressPct}
                onChange={(e) => setProgressPct(Number(e.target.value))}
                placeholder="Progress %"
                className="min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs tabular-nums"
              />
              <input
                type="text"
                value={perfLabel}
                onChange={(e) => setPerfLabel(e.target.value)}
                placeholder={bi('মূল্যায়ন (ভালো/খারাপ)', 'Verdict label')}
                className="col-span-2 min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
              />
              <input
                type="number"
                value={avgMealRate}
                onChange={(e) => setAvgMealRate(e.target.value)}
                placeholder={bi('মিল রেট (৳)', 'Meal rate ৳')}
                className="min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs tabular-nums"
              />
              <select
                value={mealRateTrend}
                onChange={(e) =>
                  setMealRateTrend(e.target.value as 'up' | 'down' | 'stable' | 'none')
                }
                className="min-h-[40px] px-2.5 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
              >
                <option value="none">{bi('ট্রেন্ড নেই', 'No trend')}</option>
                <option value="down">{bi('কমছে ↓', 'Down ↓')}</option>
                <option value="stable">{bi('স্থিতিশীল —', 'Stable —')}</option>
                <option value="up">{bi('বাড়ছে ↑', 'Up ↑')}</option>
              </select>
              <input
                type="text"
                value={goodPoints}
                onChange={(e) => setGoodPoints(e.target.value)}
                placeholder={bi('ভালো দিক...', 'Good points...')}
                className="col-span-2 min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
              />
              <input
                type="text"
                value={badPoints}
                onChange={(e) => setBadPoints(e.target.value)}
                placeholder={bi('উন্নতির প্রয়োজন...', 'Needs work...')}
                className="col-span-2 min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
              />
            </div>
          )}

          {/* Featured Mess Fields */}
          {kind === 'featured_mess' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={messName}
                onChange={(e) => setMessName(e.target.value)}
                placeholder={bi('মেসের নাম', 'Mess name')}
                className="min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
              />
              <input
                type="text"
                value={perfLabel}
                onChange={(e) => setPerfLabel(e.target.value)}
                placeholder={bi('যেমন: ৯৫% স্বচ্ছতা · ৳৫৮/মিল', 'e.g. 95% clarity · ৳58/meal')}
                className="min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
              />
            </div>
          )}

          {/* Direct Product Link / CTA Fields */}
          {(kind === 'product_ad' || kind === 'offer' || kind === 'announcement' || kind === 'notice') && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="url"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://example.com/product"
                className="sm:col-span-2 min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
              />
              <input
                type="text"
                value={btnLabel}
                onChange={(e) => setBtnLabel(e.target.value)}
                placeholder={bi('বাটন লেখা', 'Button label')}
                className="min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
              />
              <input
                type="text"
                value={badge}
                onChange={(e) => setBadge(e.target.value)}
                placeholder={bi('ব্যাজ (যেমন: স্পন্সরড / ২০% ছাড়)', 'Badge (e.g. Sponsored / 20% Off)')}
                className="sm:col-span-3 min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
              />
            </div>
          )}

          {/* Poll Options */}
          {kind === 'poll' && (
            <div className="space-y-2">
              {pollOptions.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={opt}
                    onChange={(e) =>
                      setPollOptions((prev) =>
                        prev.map((v, i) => (i === idx ? e.target.value : v))
                      )
                    }
                    placeholder={bi(`অপশন ${idx + 1}`, `Option ${idx + 1}`)}
                    className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
                  />
                  {pollOptions.length > 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setPollOptions((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="p-2 text-[#DC2626] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
              {pollOptions.length < 4 && (
                <button
                  type="button"
                  onClick={() => setPollOptions((prev) => [...prev, ''])}
                  className="text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{bi('অপশন যোগ করুন', 'Add option')}</span>
                </button>
              )}
            </div>
          )}

          {/* Image Upload + Pin + Schedule + Audience */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <label className="min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-dashed border-[#0B5D3B]/35 text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center gap-1.5 cursor-pointer">
              {uploadingImg ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ImagePlus className="w-3.5 h-3.5" />
              )}
              <span className="truncate">
                {photoUrl ? bi('ছবি পরিবর্তন', 'Change image') : bi('ছবি যোগ করুন', 'Add image')}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleUploadImage}
                className="sr-only"
              />
            </label>

            <div className="flex items-center gap-1.5 bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] rounded-xl px-2.5">
              <Calendar className="w-3.5 h-3.5 text-[#5B6B62] shrink-0" />
              <input
                type="date"
                value={scheduleAt}
                onChange={(e) => setScheduleAt(e.target.value)}
                aria-label={bi('শিডিউল তারিখ', 'Schedule date')}
                className="w-full min-h-[38px] bg-transparent text-xs"
              />
            </div>

            <div className="flex items-center gap-1.5 bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] rounded-xl px-2.5">
              <Users className="w-3.5 h-3.5 text-[#5B6B62] shrink-0" />
              <select
                value={aud}
                onChange={(e) => setAud(e.target.value as AdminFeedTargetAudience)}
                className="w-full min-h-[38px] bg-transparent text-xs font-semibold"
              >
                <option value="all">{bi('সবাই', 'All users')}</option>
                <option value="members">{bi('শুধু সদস্য', 'Members only')}</option>
                <option value="managers">{bi('শুধু ম্যানেজার', 'Managers only')}</option>
                <option value="non_members">{bi('নতুন / নন-মেম্বার', 'Non-members')}</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => setPinned((v) => !v)}
              className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                pinned
                  ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#0B5D3B] dark:bg-[#173025] dark:text-[#6EE7B7]'
                  : 'bg-[#F7F8F5] dark:bg-[#0E1813] border-[#E3E9E4] dark:border-[#24372D] text-[#5B6B62]'
              }`}
            >
              <Pin className="w-3.5 h-3.5" />
              <span>{pinned ? bi('উপরে পিন করা হবে', 'Pinned to top') : bi('পিন করুন', 'Pin to top')}</span>
            </button>

            <button
              type="submit"
              disabled={!canEdit || submitting}
              className="min-h-[42px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>{editingId ? bi('আপডেট করুন', 'Update post') : bi('ফিডে প্রকাশ করুন', 'Publish now')}</span>
            </button>
          </div>

          {formError && (
            <p className="text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]">{formError}</p>
          )}
        </form>

        {/* Live Preview */}
        <div className="xl:col-span-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-extrabold uppercase tracking-wide text-[#5B6B62] dark:text-[#9CB0A5]">
              {bi('লাইভ ফিড প্রিভিউ', 'Live feed preview')}
            </h4>
            {pinned && (
              <span className="text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1">
                <Pin className="w-3 h-3" /> {bi('পিনড', 'Pinned')}
              </span>
            )}
          </div>
          <div className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft p-3.5 space-y-2.5">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-full bg-[#0B5D3B] text-white font-extrabold text-xs flex items-center justify-center">
                M
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                  MessFamily Official
                </p>
                <p className="text-[10px] text-[#5B6B62] dark:text-[#9CB0A5]">
                  {audienceLabel(aud)}
                  {scheduleAt ? ` · ${scheduleAt}` : ''}
                </p>
              </div>
            </div>
            {kind !== 'product_ad' && kind !== 'offer' && (
              <div className="space-y-1">
                <p className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                  {previewPost.title}
                </p>
                <p className="text-xs text-[#2D3E35] dark:text-[#CFDAD3] line-clamp-3">
                  {previewPost.body}
                </p>
              </div>
            )}
            <AdminFeedCardBody post={previewPost} currentUid={user?.uid ?? null} />
          </div>
        </div>
      </div>

      {/* Published Admin Feed Posts List */}
      <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
            {bi('প্রকাশিত অ্যাডমিন ফিড পোস্ট', 'Published admin feed posts')}
          </h3>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="min-h-[36px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{bi('রিফ্রেশ', 'Refresh')}</span>
          </button>
        </div>

        {loading ? (
          <div className="py-8 flex items-center justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
          </div>
        ) : posts.length === 0 ? (
          <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] py-6 text-center">
            {bi('এখনো কোনো অ্যাডমিন ফিড পোস্ট নেই।', 'No admin feed posts yet.')}
          </p>
        ) : (
          <div className="space-y-2.5">
            {posts.map((p) => {
              const meta = parseAdminPostMeta(p);
              return (
                <div
                  key={p.id}
                  className="rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      {meta.pinned && <Pin className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />}
                      <span className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2] truncate">
                        {p.title}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#EAF4EE] text-[#0B5D3B] dark:bg-[#173025] dark:text-[#6EE7B7]">
                        {meta.kind
                          ? lang === 'en'
                            ? ADMIN_POST_KIND_META[meta.kind].en
                            : ADMIN_POST_KIND_META[meta.kind].bn
                          : p.type}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums">
                      {audienceLabel(meta.aud)}
                      {meta.scheduleAt ? ` · ${bi('শিডিউল:', 'Sched:')} ${meta.scheduleAt}` : ''}
                      {` · ${p.shareCount ?? 0} ${bi('শেয়ার', 'shares')}`}
                    </p>
                  </div>
                  {canEdit && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleTogglePin(p)}
                        className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {meta.pinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                        <span>{meta.pinned ? bi('আনপিন', 'Unpin') : bi('পিন', 'Pin')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditPost(p)}
                        className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(p)}
                        className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-[#17211C] border border-[#DC2626]/30 text-[#DC2626] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
