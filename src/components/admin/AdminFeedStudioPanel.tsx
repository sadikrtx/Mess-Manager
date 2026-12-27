import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BadgeCheck,
  BarChart3,
  Bell,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Globe,
  ImagePlus,
  List,
  Loader2,
  Megaphone,
  MessageCircle,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Send,
  Share2,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Tag,
  ThumbsUp,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAdminAuth } from '../../contexts/AdminAuthContext';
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
  fetchAdminFeedEngagementMap,
  fetchAdminFeedPosts,
  fetchMessReportsForAdminStudio,
  fetchOpenModerationCountAdmin,
  publishAdminFeedPost,
  toggleAdminFeedPostActive,
  togglePinAdminFeedPost,
  type AdminFeedEngagementCount,
  type AdminMessSummaryOption,
} from '../../lib/adminFeedStudioService';
import { formatMessShortId } from '../../lib/areaDiscoveryEngine';
import { getTodayDhakaYMD } from '../../lib/dateUtils';
import { compressPromoImageToDataUrl, isSafePromoUrl } from '../../lib/promoEngine';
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
  const { adminUser } = useAdminAuth();
  const { user } = useAuth();
  const effectiveUid = adminUser?.uid || user?.uid || '';
  const effectiveName = adminUser?.displayName || user?.displayName || 'MessFamily Official';
  const effectivePhoto = adminUser?.photoURL || user?.photoURL || null;
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();

  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [engagementMap, setEngagementMap] = useState<
    Record<string, AdminFeedEngagementCount>
  >({});
  const [messes, setMesses] = useState<AdminMessSummaryOption[]>([]);
  const [openReportsCount, setOpenReportsCount] = useState(0);
  const [loading, setLoading] = useState(true);

  // Published section view & filters
  const [studioView, setStudioView] = useState<'list' | 'calendar' | 'analytics'>('list');
  const [listFilter, setListFilter] = useState<'all' | 'live' | 'scheduled' | 'draft' | 'pinned'>('all');
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDayYMD, setSelectedDayYMD] = useState<string>(() => getTodayDhakaYMD());

  // Composer state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [kind, setKind] = useState<AdminFeedPostKind>('mess_report');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [area, setArea] = useState('বাংলাদেশ');
  const [pinned, setPinned] = useState(false);
  const [saveAsDraft, setSaveAsDraft] = useState(false);
  const [scheduleAt, setScheduleAt] = useState('');
  const [aud, setAud] = useState<AdminFeedTargetAudience>('all');
  const [photoUrl, setPhotoUrl] = useState('');

  // Mess report / featured mess fields (empty by default — no fake prefilled 80%/ভালো)
  const [selectedMessId, setSelectedMessId] = useState('');
  const [messName, setMessName] = useState('');
  const [messNumber, setMessNumber] = useState('');
  const [progressPct, setProgressPct] = useState<string>('');
  const [perfLabel, setPerfLabel] = useState('');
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
  const [pollEndDate, setPollEndDate] = useState('');

  const [uploadingImg, setUploadingImg] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [postList, messList, openCount, engMap] = await Promise.all([
        fetchAdminFeedPosts(),
        fetchMessReportsForAdminStudio(),
        fetchOpenModerationCountAdmin(),
        fetchAdminFeedEngagementMap(),
      ]);
      setPosts(postList);
      setMesses(messList);
      setOpenReportsCount(openCount);
      setEngagementMap(engMap);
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
    setSaveAsDraft(false);
    setScheduleAt('');
    setAud('all');
    setPhotoUrl('');
    setSelectedMessId('');
    setMessName('');
    setMessNumber('');
    setProgressPct('');
    setPerfLabel('');
    setGoodPoints('');
    setBadPoints('');
    setAvgMealRate('');
    setMealRateTrend('none');
    setTransparencyPct('');
    setLinkUrl('');
    setBtnLabel(nextKind === 'product_ad' || nextKind === 'offer' ? (lang === 'en' ? 'View product' : 'পণ্য দেখুন') : '');
    setBadge('');
    setPollOptions(['', '']);
    setPollEndDate('');
    setFormError(null);
  };

  const handleSelectMess = (messId: string) => {
    setSelectedMessId(messId);
    const m = messes.find((x) => x.messId === messId);
    if (!m) return;

    setMessName(m.messName);
    setMessNumber(messId.slice(-6).toUpperCase());
    setArea(m.area || 'বাংলাদেশ');

    const clarity = m.hisabClarityPct;
    const foodScore = m.foodRatingAvg != null ? Math.round((m.foodRatingAvg / 5) * 100) : null;
    const blended =
      clarity != null
        ? Math.max(
            0,
            Math.min(100, Math.round(clarity * 0.65 + (foodScore ?? clarity) * 0.35))
          )
        : foodScore;
    setProgressPct(blended != null ? String(blended) : '');
    setTransparencyPct(m.hisabClarityPct != null ? String(m.hisabClarityPct) : '');
    setAvgMealRate(m.avgMealRate != null ? String(m.avgMealRate) : '');
    setMealRateTrend(m.mealRateTrend);

    const verdict =
      blended == null
        ? ''
        : blended >= 75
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
    setKind(
      meta.kind && meta.kind !== 'shared_post'
        ? meta.kind
        : post.type === 'mess_report'
        ? 'mess_report'
        : 'tips'
    );
    setTitle(post.title);
    setBody(post.body);
    setArea(post.area || 'বাংলাদেশ');
    setPinned(meta.pinned);
    setSaveAsDraft(post.status !== 'active');
    setScheduleAt(meta.scheduleAt || '');
    setAud(meta.aud);
    setPhotoUrl(post.photos?.[0] || '');
    setSelectedMessId(meta.messId || '');
    setMessName(meta.messName);
    setMessNumber(meta.messNumber);
    setProgressPct(meta.progressPct > 0 ? String(meta.progressPct) : '');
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
    setPollEndDate(meta.endDate || '');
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

  const submitPost = async (asDraft: boolean) => {
    if (!canEdit || !effectiveUid || submitting) return;
    if (!title.trim() || !body.trim()) {
      setFormError(
        bi('শিরোনাম ও বিবরণ উভয়ই লিখুন।', 'Please enter both headline and body copy.')
      );
      return;
    }
    setFormError(null);
    setSaveAsDraft(asDraft);
    setSubmitting(true);
    const todayYMD = getTodayDhakaYMD();
    const isScheduledFuture = !asDraft && Boolean(scheduleAt && scheduleAt > todayYMD);
    const parsedProgress = progressPct.trim() === '' ? 0 : Number(progressPct);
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
        progressPct: Number.isFinite(parsedProgress) ? parsedProgress : 0,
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
        pollEndDate: pollEndDate || null,
        isDraft: asDraft,
        actorUid: effectiveUid,
        actorName: effectiveName,
        actorEmail,
        actorPhotoURL: effectivePhoto,
      });
      showToast(
        asDraft
          ? bi('ড্রাফট হিসেবে সংরক্ষিত হয়েছে ✓', 'Saved as draft ✓')
          : isScheduledFuture
          ? bi(`${scheduleAt} তারিখের জন্য শিডিউল হয়েছে ✓`, `Scheduled for ${scheduleAt} ✓`)
          : editingId
          ? bi('পোস্ট আপডেট হয়েছে ✓', 'Admin post updated ✓')
          : bi('পোস্ট ফিডে প্রকাশ হয়েছে ✓', 'Published to feed ✓'),
        'success'
      );
      resetForm(kind);
      if (asDraft) {
        setStudioView('list');
        setListFilter('draft');
      }
      await loadAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : bi('প্রকাশ করা যায়নি।', 'Could not publish.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitPost(false);
  };

  const handleToggleActive = async (post: FeedPost) => {
    const nextActive = post.status !== 'active';
    try {
      await toggleAdminFeedPostActive(post.id, post.title, nextActive, actorEmail);
      showToast(
        nextActive
          ? bi('পোস্ট লাইভ করা হয়েছে ✓', 'Post turned ON ✓')
          : bi('পোস্ট ড্রাফট/বন্ধ করা হয়েছে।', 'Post turned OFF (Draft).'),
        'success'
      );
      await loadAll();
    } catch {
      showToast(bi('স্ট্যাটাস পরিবর্তন করা যায়নি।', 'Could not update status.'), 'error');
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
    const numericProgress = progressPct.trim() === '' ? 0 : Math.max(0, Math.min(100, Number(progressPct) || 0));
    const cleanedPollOptions = pollOptions.map((o) => o.trim()).filter(Boolean);
    const reportMeta =
      kind === 'mess_report'
        ? {
            messName: messName || bi('মেসের নাম', 'Mess name'),
            messNumber: messNumber || '—',
            area,
            progressPct: numericProgress,
            perfLabel: perfLabel || '',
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
            messName: messName || title || bi('মেসের নাম', 'Mess name'),
            area,
            perfLabel: perfLabel || '',
            pinned,
            scheduleAt,
            aud,
          }
        : kind === 'poll'
        ? {
            kind,
            options: cleanedPollOptions,
            endDate: pollEndDate || '',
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
    pollEndDate,
    linkUrl,
    btnLabel,
    badge,
    user?.uid,
    bi,
  ]);

  const todayYMD = getTodayDhakaYMD();
  const isScheduledFuture = !saveAsDraft && Boolean(scheduleAt && scheduleAt > todayYMD);

  const audienceLabel = (a: AdminFeedTargetAudience) => {
    if (a === 'members') return bi('সদস্য', 'Members');
    if (a === 'managers') return bi('ম্যানেজার', 'Managers');
    if (a === 'non_members') return bi('নতুন ইউজার', 'Non-members');
    return bi('সবাই', 'All');
  };

  return (
    <div className="space-y-5 font-bangla">
      {/* KPI Status Strip + Moderation Queue Jump */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 tabular-nums">
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-[#55695E] dark:text-[#9BB0A3]">
              {bi('মোট অ্যাডমিন পোস্ট', 'Admin posts')}
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-[#14201A] dark:text-[#F0F5F2] mt-1 leading-none">
              {posts.length}
            </div>
          </div>
          <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </span>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-[#55695E] dark:text-[#9BB0A3]">
              {bi('পিন করা পোস্ট', 'Pinned posts')}
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] mt-1 leading-none">
              {posts.filter((p) => parseAdminPostMeta(p).pinned).length}
            </div>
          </div>
          <span className="w-10 h-10 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
            <Pin className="w-5 h-5" />
          </span>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-[#55695E] dark:text-[#9BB0A3]">
              {bi('মেস রিপোর্ট ডেটা', 'Mess reports ready')}
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-[#14201A] dark:text-[#F0F5F2] mt-1 leading-none">
              {messes.length}
            </div>
          </div>
          <span className="w-10 h-10 rounded-xl bg-[#F7F8F5] dark:bg-[#182820] text-[#415349] dark:text-[#B9CABC] flex items-center justify-center shrink-0">
            <BarChart3 className="w-5 h-5" />
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenModeration}
          className="rounded-2xl bg-gradient-to-br from-[#FFF7ED] to-[#FFEDD5]/70 dark:from-[#2F1D11] dark:to-[#24150C] border border-[#F97316]/35 p-4 text-left hover:border-[#F97316] cursor-pointer transition-all shadow-soft flex items-center justify-between gap-3"
        >
          <div>
            <div className="text-xs font-bold text-[#C2410C] dark:text-[#FDBA74] flex items-center gap-1">
              <span>{bi('মডারেশন কিউ', 'Moderation queue')}</span>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-[#EA580C] dark:text-[#FDBA74] mt-1 leading-none">
              {openReportsCount}
            </div>
          </div>
          <span className="w-10 h-10 rounded-xl bg-[#F97316]/15 text-[#EA580C] dark:text-[#FDBA74] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </span>
        </button>
      </div>

      {/* Composer + Sticky Live Preview Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <form
          onSubmit={handlePublish}
          className="xl:col-span-7 rounded-3xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft overflow-hidden"
        >
          {/* Deep Green Composer Banner */}
          <div className="bg-gradient-to-r from-[#0B5D3B] to-[#063D27] px-5 py-4 text-white flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5 text-[#FDBA74]" />
              </span>
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold leading-tight truncate">
                  {editingId
                    ? bi('অ্যাডমিন পোস্ট এডিট করুন', 'Edit admin post')
                    : bi('ফিড স্টুডিও কম্পোজার', 'Feed Studio Composer')}
                </h3>
                <p className="text-[11px] sm:text-xs text-white/75 mt-0.5 truncate">
                  {bi(
                    'পোস্টের ধরন বেছে নিন — ডানপাশে সাথে সাথে ফেসবুক-স্টাইল প্রিভিউ দেখবেন',
                    'Choose a post type — live Facebook-style preview updates instantly'
                  )}
                </p>
              </div>
            </div>
            {editingId && (
              <button
                type="button"
                onClick={() => resetForm(kind)}
                className="min-h-[36px] px-3 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>{bi('বাতিল', 'Cancel')}</span>
              </button>
            )}
          </div>

          <div className="p-4 sm:p-5 space-y-5">
            {/* 8 Post Type Icon Cards */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#415349] dark:text-[#B9CABC]">
                  {bi('১. পোস্টের ধরন নির্বাচন করুন', '1. Select Post Type')}
                </span>
                <span className="text-[11px] font-medium text-[#6B7F74] dark:text-[#869B8F]">
                  {bi('৮টি ধরন', '8 formats')}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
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
                      className={`p-2.5 rounded-2xl border flex flex-col items-center text-center gap-1.5 cursor-pointer transition-all ${
                        active
                          ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white shadow-sm ring-2 ring-[#0B5D3B]/20'
                          : 'bg-[#F7F8F5] dark:bg-[#0E1813] border-[#E3E9E4] dark:border-[#24372D] text-[#14201A] dark:text-[#EDF3EF] hover:border-[#0B5D3B]/45 hover:bg-white dark:hover:bg-[#172820]'
                      }`}
                    >
                      <span
                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                          active
                            ? 'bg-white/20 text-[#FDBA74]'
                            : 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      <span className="text-[11px] font-bold leading-tight line-clamp-1">
                        {lang === 'en' ? ADMIN_POST_KIND_META[k].en : ADMIN_POST_KIND_META[k].bn}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-[#55695E] dark:text-[#9BB0A3] bg-[#F7F8F5] dark:bg-[#0E1813] rounded-xl px-3 py-2 border border-[#E3E9E4]/70 dark:border-[#24372D]">
                {lang === 'en' ? ADMIN_POST_KIND_META[kind].descEn : ADMIN_POST_KIND_META[kind].descBn}
              </p>
            </div>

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
                {messes.map((m) => {
                  const shortId = formatMessShortId(m.messId);
                  const createdLabel = m.createdAtMs
                    ? new Date(m.createdAtMs).toLocaleDateString(lang === 'en' ? 'en-GB' : 'bn-BD', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })
                    : '';
                  return (
                    <option key={m.messId} value={m.messId}>
                      {m.messName} ({shortId})
                      {m.area ? ` · ${m.area}` : ''}
                      {createdLabel ? ` · ${createdLabel}` : ''}
                      {m.hisabClarityPct != null ? ` · ${m.hisabClarityPct}%` : ''}
                      {m.closed ? ` [${bi('বন্ধ', 'Closed')}]` : ''}
                    </option>
                  );
                })}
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
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2 space-y-1">
                <label className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF]">
                  {bi('মেসের নাম', 'Mess name')}
                </label>
                <input
                  type="text"
                  value={messName}
                  onChange={(e) => setMessName(e.target.value)}
                  placeholder={bi('মেসের নাম লিখুন', 'Enter mess name')}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF]">
                  {bi('মেস নম্বর (#)', 'Mess #')}
                </label>
                <input
                  type="text"
                  value={messNumber}
                  onChange={(e) => setMessNumber(e.target.value)}
                  placeholder="#XXXXXX"
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF]">
                  {bi('অগ্রগতি (%)', 'Progress %')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={progressPct}
                  onChange={(e) => setProgressPct(e.target.value)}
                  placeholder="0–100"
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs tabular-nums"
                />
              </div>
              <div className="sm:col-span-2 space-y-1">
                <label className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF]">
                  {bi('মূল্যায়ন লেবেল', 'Performance label')}
                </label>
                <input
                  type="text"
                  value={perfLabel}
                  onChange={(e) => setPerfLabel(e.target.value)}
                  placeholder={bi('যেমন: ভালো / মধ্যম / উন্নতি দরকার', 'e.g. Good / Average / Needs work')}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF]">
                  {bi('গড় মিল রেট (৳)', 'Avg meal rate (৳)')}
                </label>
                <input
                  type="number"
                  value={avgMealRate}
                  onChange={(e) => setAvgMealRate(e.target.value)}
                  placeholder={bi('যেমন: ৬০', 'e.g. 60')}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF]">
                  {bi('রেট ট্রেন্ড', 'Rate trend')}
                </label>
                <select
                  value={mealRateTrend}
                  onChange={(e) =>
                    setMealRateTrend(e.target.value as 'up' | 'down' | 'stable' | 'none')
                  }
                  className="w-full min-h-[40px] px-2.5 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
                >
                  <option value="none">{bi('ট্রেন্ড নেই', 'No trend')}</option>
                  <option value="down">{bi('কমছে ↓', 'Down ↓')}</option>
                  <option value="stable">{bi('স্থিতিশীল —', 'Stable —')}</option>
                  <option value="up">{bi('বাড়ছে ↑', 'Up ↑')}</option>
                </select>
              </div>
              <div className="sm:col-span-2 space-y-1">
                <label className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF]">
                  {bi('ভালো দিক', 'Good points')}
                </label>
                <input
                  type="text"
                  value={goodPoints}
                  onChange={(e) => setGoodPoints(e.target.value)}
                  placeholder={bi('ভালো দিক লিখুন...', 'Good highlights...')}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
                />
              </div>
              <div className="sm:col-span-2 space-y-1">
                <label className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF]">
                  {bi('উন্নতির প্রয়োজন', 'Needs work')}
                </label>
                <input
                  type="text"
                  value={badPoints}
                  onChange={(e) => setBadPoints(e.target.value)}
                  placeholder={bi('যেখানে উন্নতি দরকার...', 'Areas to improve...')}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
                />
              </div>
            </div>
          )}

          {/* Featured Mess Fields */}
          {kind === 'featured_mess' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF]">
                  {bi('মেসের নাম', 'Mess name')}
                </label>
                <input
                  type="text"
                  value={messName}
                  onChange={(e) => setMessName(e.target.value)}
                  placeholder={bi('মেসের নাম লিখুন', 'Enter mess name')}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF]">
                  {bi('হাইলাইট / মেট্রিক', 'Highlight / Metric')}
                </label>
                <input
                  type="text"
                  value={perfLabel}
                  onChange={(e) => setPerfLabel(e.target.value)}
                  placeholder={bi('যেমন: ৯৫% স্বচ্ছতা · ৳৫৮/মিল', 'e.g. 95% clarity · ৳58/meal')}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
                />
              </div>
            </div>
          )}

          {/* Direct Product Link / CTA Fields */}
          {(kind === 'product_ad' || kind === 'offer' || kind === 'announcement' || kind === 'notice') && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1">
                <label className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF]">
                  {bi('ক্লিক লিংক (URL)', 'Click link (URL)')}
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="url"
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    placeholder="https://example.com/product"
                    className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs font-mono"
                  />
                  {isSafePromoUrl(linkUrl) && (
                    <a
                      href={linkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] px-2.5 rounded-xl bg-[#EAF4EE] dark:bg-[#173025] border border-[#0B5D3B]/30 text-[#0B5D3B] dark:text-[#6EE7B7] text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <span>{bi('টেস্ট', 'Test')}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF]">
                  {bi('বাটন লেখা', 'Button label')}
                </label>
                <input
                  type="text"
                  value={btnLabel}
                  onChange={(e) => setBtnLabel(e.target.value)}
                  placeholder={bi('যেমন: পণ্য দেখুন', 'e.g. View product')}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
                />
              </div>
              <div className="sm:col-span-3 space-y-1">
                <label className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF]">
                  {bi('ব্যাজ লেবেল (ঐচ্ছিক)', 'Badge label (optional)')}
                </label>
                <input
                  type="text"
                  value={badge}
                  onChange={(e) => setBadge(e.target.value)}
                  placeholder={bi('যেমন: স্পন্সরড / ২০% ছাড়', 'e.g. Sponsored / 20% Off')}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
                />
              </div>
            </div>
          )}

          {/* Poll Options + End Date */}
          {kind === 'poll' && (
            <div className="space-y-2.5">
              <label className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF] block">
                {bi('পোল অপশন (২–৪টি)', 'Poll options (2–4)')}
              </label>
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
                      aria-label={bi(`অপশন ${idx + 1} মুছুন`, `Remove option ${idx + 1}`)}
                      title={bi('মুছুন', 'Remove')}
                      className="p-2 text-[#DC2626] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {pollOptions.length < 4 ? (
                  <button
                    type="button"
                    onClick={() => setPollOptions((prev) => [...prev, ''])}
                    className="text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{bi('অপশন যোগ করুন', 'Add option')}</span>
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF] whitespace-nowrap">
                    {bi('পোল শেষ তারিখ', 'Poll end date')}
                  </label>
                  <input
                    type="date"
                    value={pollEndDate}
                    min={todayYMD}
                    onChange={(e) => setPollEndDate(e.target.value)}
                    aria-label={bi('পোল শেষ তারিখ', 'Poll end date')}
                    className="min-h-[36px] px-2.5 rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] text-xs"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Image Upload + Schedule + Audience */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="space-y-1">
              <span className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF] block">
                {bi('ছবি / ব্যানার', 'Image / Banner')}
              </span>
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
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF] block">
                {bi('শিডিউল তারিখ (ঐচ্ছিক)', 'Schedule date (optional)')}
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
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF] block">
                {bi('দর্শক / অডিয়েন্স', 'Audience')}
              </label>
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
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setPinned((v) => !v)}
              className={`min-h-[40px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                pinned
                  ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#0B5D3B] dark:bg-[#173025] dark:text-[#6EE7B7]'
                  : 'bg-[#F7F8F5] dark:bg-[#0E1813] border-[#E3E9E4] dark:border-[#24372D] text-[#5B6B62]'
              }`}
            >
              <Pin className="w-3.5 h-3.5" />
              <span>{pinned ? bi('পিন করা আছে', 'Pinned') : bi('পিন করুন', 'Pin')}</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!canEdit || submitting}
                onClick={() => void submitPost(true)}
                className="min-h-[42px] px-4 rounded-xl border border-[#F97316]/50 bg-[#FFF7ED] hover:bg-[#FFEDD5] dark:bg-[#2F1D11] dark:hover:bg-[#3A2416] text-[#C2410C] dark:text-[#FDBA74] text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                {submitting && saveAsDraft ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Pencil className="w-3.5 h-3.5" />
                )}
                <span>{bi('ড্রাফট সেভ করুন', 'Save draft')}</span>
              </button>

              <button
                type="submit"
                disabled={!canEdit || submitting}
                className="min-h-[42px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                {submitting && !saveAsDraft ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>
                  {isScheduledFuture
                    ? bi('শিডিউল করুন', 'Schedule')
                    : editingId
                    ? bi('প্রকাশ / আপডেট', 'Publish / Update')
                    : bi('ফিডে প্রকাশ করুন', 'Publish now')}
                </span>
              </button>
            </div>
          </div>

          {formError && (
            <p className="text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]">{formError}</p>
          )}
          </div>
        </form>

        {/* Exact Facebook-Style Sticky Live Feed Card Preview */}
        <div className="xl:col-span-5 space-y-2.5 xl:sticky xl:top-[calc(var(--env-bar-height)+5rem)]">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-extrabold uppercase tracking-wide text-[#5B6B62] dark:text-[#9CB0A5]">
              {bi('লাইভ ফিড প্রিভিউ (ফেসবুক স্টাইল)', 'Live feed preview')}
            </h4>
            <div className="flex items-center gap-1.5">
              {saveAsDraft && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#FFF7ED] text-[#C2410C] dark:bg-[#2F1D11] dark:text-[#FDBA74]">
                  {bi('ড্রাফট / OFF', 'Draft / OFF')}
                </span>
              )}
              {isScheduledFuture && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#EFF6FF] text-[#1D4ED8] dark:bg-[#1E293B] dark:text-[#93C5FD]">
                  {bi('শিডিউলড', 'Scheduled')}
                </span>
              )}
              {pinned && (
                <span className="text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-0.5">
                  <Pin className="w-3 h-3" /> {bi('পিনড', 'Pinned')}
                </span>
              )}
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft overflow-hidden">
            {saveAsDraft && (
              <div className="px-3.5 py-1.5 bg-[#FFF7ED] dark:bg-[#2F1D11] border-b border-[#F97316]/25 text-[11px] font-bold text-[#C2410C] dark:text-[#FDBA74]">
                {bi(
                  'ড্রাফট প্রিভিউ — সাধারণ ফিডে দেখাবে না যতক্ষণ না চালু করবেন।',
                  'Draft preview — hidden from public feed until turned ON.'
                )}
              </div>
            )}

            <div className="p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-[#0B5D3B] text-white font-extrabold text-sm flex items-center justify-center shrink-0">
                    M
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <p className="text-[13px] font-extrabold text-[#14201A] dark:text-[#F0F5F2] truncate">
                        MessFamily Official
                      </p>
                      <BadgeCheck className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                    </div>
                    <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] flex items-center gap-1 flex-wrap">
                      <span>
                        {kind === 'product_ad'
                          ? bi('স্পন্সরড', 'Sponsored')
                          : isScheduledFuture
                            ? `${scheduleAt}`
                            : bi('এইমাত্র', 'Just now')}
                      </span>
                      <span>·</span>
                      {aud === 'all' ? (
                        <Globe className="w-3 h-3 shrink-0" />
                      ) : (
                        <Users className="w-3 h-3 shrink-0" />
                      )}
                      <span>{audienceLabel(aud)}</span>
                    </p>
                  </div>
                </div>
                <span className="rounded-md px-2 py-0.5 text-[10px] font-bold bg-[#EAF4EE] text-[#0B5D3B] dark:bg-[#173025] dark:text-[#6EE7B7] shrink-0">
                  {lang === 'en' ? ADMIN_POST_KIND_META[kind].en : ADMIN_POST_KIND_META[kind].bn}
                </span>
              </div>

              {kind !== 'product_ad' && kind !== 'offer' && (
                <div className="space-y-1">
                  <p className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2] leading-snug">
                    {previewPost.title}
                  </p>
                  <p className="text-xs text-[#2D3E35] dark:text-[#CFDAD3] leading-relaxed whitespace-pre-line line-clamp-4">
                    {previewPost.body}
                  </p>
                </div>
              )}

              {kind === 'poll' && pollOptions.map((o) => o.trim()).filter(Boolean).length < 2 ? (
                <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#101814] border border-dashed border-[#E3E9E4] dark:border-[#2A3830] p-3 text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                  {bi(
                    'কমপক্ষে ২টি অপশন লিখলে পোল প্রিভিউ দেখাবে।',
                    'Add at least 2 poll options to preview.'
                  )}
                </div>
              ) : (
                <AdminFeedCardBody post={previewPost} currentUid={user?.uid ?? null} />
              )}
            </div>

            {/* Facebook-style interaction footer preview */}
            <div className="px-3.5 py-2 border-t border-[#E3E9E4] dark:border-[#2A3830] grid grid-cols-3 gap-1 text-xs font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
              <div className="min-h-[34px] rounded-lg flex items-center justify-center gap-1.5">
                <ThumbsUp className="w-3.5 h-3.5" />
                <span>{bi('লাইক', 'Like')}</span>
              </div>
              <div className="min-h-[34px] rounded-lg flex items-center justify-center gap-1.5">
                <MessageCircle className="w-3.5 h-3.5" />
                <span>{bi('মন্তব্য', 'Comment')}</span>
              </div>
              <div className="min-h-[34px] rounded-lg flex items-center justify-center gap-1.5">
                <Share2 className="w-3.5 h-3.5" />
                <span>{bi('শেয়ার', 'Share')}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Published / Scheduled / Analytics Section */}
      <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
              {bi('অ্যাডমিন ফিড পোস্ট, ক্যালেন্ডার ও অ্যানালিটিক্স', 'Admin feed posts, calendar & analytics')}
            </h3>
            <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
              {bi(
                'লাইক/কমেন্ট/শেয়ার আসল ফিড ডেটা থেকে গণনা হয়। প্রোডাক্ট অ্যাডের ভিউ/ক্লিক "ফিড অ্যাড" ট্যাবে দেখুন।',
                'Likes/comments/shares match live feed data. View ad impressions/clicks in the Feed Ads tab.'
              )}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="inline-flex rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] p-1 border border-[#E3E9E4] dark:border-[#24372D]">
              {(
                [
                  { id: 'list', icon: List, bn: 'তালিকা', en: 'List' },
                  { id: 'calendar', icon: Calendar, bn: 'ক্যালেন্ডার', en: 'Calendar' },
                  { id: 'analytics', icon: BarChart3, bn: 'অ্যানালিটিক্স', en: 'Analytics' },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = studioView === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStudioView(tab.id)}
                    className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                      active
                        ? 'bg-white dark:bg-[#17211C] text-[#0B5D3B] dark:text-[#6EE7B7] shadow-sm'
                        : 'text-[#5B6B62] dark:text-[#9CB0A5]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{lang === 'en' ? tab.en : tab.bn}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => void loadAll()}
              aria-label={bi('রিফ্রেশ', 'Refresh')}
              className="min-h-[36px] min-w-[36px] px-2.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold inline-flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="py-8 flex items-center justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
          </div>
        ) : studioView === 'list' && posts.length === 0 ? (
          <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-dashed border-[#DCE5DF] dark:border-[#24372E] py-12 px-4 text-center space-y-2.5">
            <span className="w-14 h-14 rounded-2xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center mx-auto">
              <Sparkles className="w-7 h-7" />
            </span>
            <p className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
              {bi('এখনো কোনো অ্যাডমিন ফিড পোস্ট বা ড্রাফট নেই', 'No admin feed posts or drafts yet')}
            </p>
            <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] max-w-sm mx-auto">
              {bi(
                'উপরের কম্পোজার থেকে পোস্ট লিখে “ড্রাফট সেভ করুন” অথবা “ফিডে প্রকাশ করুন” চাপুন।',
                'Write a post above and tap “Save draft” or “Publish now”.'
              )}
            </p>
          </div>
        ) : studioView === 'list' ? (
          <div className="space-y-3">
            {/* Wrapped status filter chips (no mobile overflow) */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', bn: `সব (${posts.length})`, en: `All (${posts.length})` },
                  {
                    id: 'live',
                    bn: `লাইভ (${posts.filter((p) => p.status === 'active' && !(parseAdminPostMeta(p).scheduleAt && parseAdminPostMeta(p).scheduleAt! > todayYMD)).length})`,
                    en: `Live (${posts.filter((p) => p.status === 'active' && !(parseAdminPostMeta(p).scheduleAt && parseAdminPostMeta(p).scheduleAt! > todayYMD)).length})`,
                  },
                  {
                    id: 'scheduled',
                    bn: `শিডিউলড (${posts.filter((p) => p.status === 'active' && Boolean(parseAdminPostMeta(p).scheduleAt && parseAdminPostMeta(p).scheduleAt! > todayYMD)).length})`,
                    en: `Scheduled (${posts.filter((p) => p.status === 'active' && Boolean(parseAdminPostMeta(p).scheduleAt && parseAdminPostMeta(p).scheduleAt! > todayYMD)).length})`,
                  },
                  {
                    id: 'draft',
                    bn: `ড্রাফট (${posts.filter((p) => p.status !== 'active').length})`,
                    en: `Draft (${posts.filter((p) => p.status !== 'active').length})`,
                  },
                  {
                    id: 'pinned',
                    bn: `পিনড (${posts.filter((p) => parseAdminPostMeta(p).pinned).length})`,
                    en: `Pinned (${posts.filter((p) => parseAdminPostMeta(p).pinned).length})`,
                  },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setListFilter(chip.id)}
                  className={`min-h-[34px] px-3 rounded-xl border text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                    listFilter === chip.id
                      ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                      : 'bg-[#F7F8F5] dark:bg-[#0E1813] border-[#E3E9E4] dark:border-[#24372D] text-[#5B6B62] dark:text-[#9CB0A5]'
                  }`}
                >
                  {lang === 'en' ? chip.en : chip.bn}
                </button>
              ))}
            </div>

            {(() => {
              const filteredList = posts.filter((p) => {
                const meta = parseAdminPostMeta(p);
                const isDraft = p.status !== 'active';
                const isSched = !isDraft && Boolean(meta.scheduleAt && meta.scheduleAt > todayYMD);
                if (listFilter === 'live') return !isDraft && !isSched;
                if (listFilter === 'scheduled') return isSched;
                if (listFilter === 'draft') return isDraft;
                if (listFilter === 'pinned') return meta.pinned;
                return true;
              });
              if (filteredList.length === 0) {
                return (
                  <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] py-6 text-center">
                    {bi('এই ফিল্টারে কোনো পোস্ট নেই।', 'No posts in this filter.')}
                  </p>
                );
              }
              return (
                <div className="space-y-2.5">
                  {filteredList.map((p) => {
                    const meta = parseAdminPostMeta(p);
                    const isDraft = p.status !== 'active';
                    const isPostScheduled = !isDraft && Boolean(meta.scheduleAt && meta.scheduleAt > todayYMD);
                    const eng = engagementMap[p.id] ?? { likes: 0, comments: 0 };
                    return (
                      <div
                        key={p.id}
                        className="rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            {meta.pinned && <Pin className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />}
                            <span className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2] truncate max-w-full">
                              {p.title}
                            </span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#EAF4EE] text-[#0B5D3B] dark:bg-[#173025] dark:text-[#6EE7B7]">
                              {meta.kind && meta.kind !== 'shared_post'
                                ? lang === 'en'
                                  ? ADMIN_POST_KIND_META[meta.kind].en
                                  : ADMIN_POST_KIND_META[meta.kind].bn
                                : meta.kind === 'shared_post'
                                  ? bi('শেয়ার করা পোস্ট', 'Shared post')
                                  : p.type}
                            </span>
                            {isDraft && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#FFF7ED] text-[#C2410C] dark:bg-[#2F1D11] dark:text-[#FDBA74]">
                                {bi('ড্রাফট / OFF', 'Draft / OFF')}
                              </span>
                            )}
                            {isPostScheduled && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#EFF6FF] text-[#1D4ED8] dark:bg-[#1E293B] dark:text-[#93C5FD]">
                                {bi(`শিডিউলড (${meta.scheduleAt})`, `Scheduled (${meta.scheduleAt})`)}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>{audienceLabel(meta.aud)}</span>
                            {meta.scheduleAt && <span>· {bi('তারিখ:', 'Date:')} {meta.scheduleAt}</span>}
                            {meta.endDate && <span>· {bi('পোল শেষ:', 'Ends:')} {meta.endDate}</span>}
                            <span>· {eng.likes} {bi('লাইক', 'likes')}</span>
                            <span>· {eng.comments} {bi('মন্তব্য', 'comments')}</span>
                            <span>· {p.shareCount ?? 0} {bi('শেয়ার', 'shares')}</span>
                          </p>
                        </div>
                        {canEdit && (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleToggleActive(p)}
                              className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                                isDraft
                                  ? 'bg-[#EAF4EE] border-[#0B5D3B]/35 text-[#0B5D3B] dark:bg-[#173025] dark:text-[#6EE7B7]'
                                  : 'bg-[#FFF7ED] border-[#F97316]/35 text-[#C2410C] dark:bg-[#2F1D11] dark:text-[#FDBA74]'
                              }`}
                            >
                              {isDraft ? bi('চালু করুন', 'Turn ON') : bi('বন্ধ', 'Turn OFF')}
                            </button>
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
                              aria-label={bi('পোস্ট এডিট করুন', 'Edit post')}
                              title={bi('এডিট', 'Edit')}
                              className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(p)}
                              aria-label={bi('পোস্ট মুছুন', 'Delete post')}
                              title={bi('মুছুন', 'Delete')}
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
              );
            })()}
          </div>
        ) : studioView === 'calendar' ? (
          (() => {
            const year = calendarMonth.getFullYear();
            const month = calendarMonth.getMonth();
            const firstDay = new Date(year, month, 1).getDay();
            const daysInMonth = new Date(year, month + 1, 0).getDate();
            const monthLabel = calendarMonth.toLocaleDateString(lang === 'en' ? 'en-US' : 'bn-BD', {
              month: 'long',
              year: 'numeric',
            });
            const postsByDay = new Map<string, FeedPost[]>();
            for (const p of posts) {
              const meta = parseAdminPostMeta(p);
              const ymd =
                meta.scheduleAt && /^\d{4}-\d{2}-\d{2}$/.test(meta.scheduleAt)
                  ? meta.scheduleAt
                  : p.createdAtMs
                    ? new Date(p.createdAtMs).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
                    : todayYMD;
              const arr = postsByDay.get(ymd) ?? [];
              arr.push(p);
              postsByDay.set(ymd, arr);
            }
            const selectedPosts = postsByDay.get(selectedDayYMD) ?? [];
            const dayHeaders = lang === 'en'
              ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
              : ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহ', 'শুক্র', 'শনি'];

            return (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setCalendarMonth(new Date(year, month - 1, 1))}
                    className="min-h-[36px] px-2.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372D] cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <p className="text-sm font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                    {monthLabel}
                  </p>
                  <button
                    type="button"
                    onClick={() => setCalendarMonth(new Date(year, month + 1, 1))}
                    className="min-h-[36px] px-2.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372D] cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-[#5B6B62] dark:text-[#9CB0A5]">
                  {dayHeaders.map((dh) => (
                    <div key={dh} className="py-1">{dh}</div>
                  ))}
                  {Array.from({ length: firstDay }).map((_, idx) => (
                    <div key={`empty-${idx}`} />
                  ))}
                  {Array.from({ length: daysInMonth }).map((_, idx) => {
                    const day = idx + 1;
                    const ymd = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                    const dayPosts = postsByDay.get(ymd) ?? [];
                    const isSelected = ymd === selectedDayYMD;
                    const isToday = ymd === todayYMD;
                    const hasScheduled = dayPosts.some((p) => p.status === 'active' && (parseAdminPostMeta(p).scheduleAt ?? '') > todayYMD);
                    const hasDraft = dayPosts.some((p) => p.status !== 'active');
                    const hasLive = dayPosts.some((p) => p.status === 'active' && !((parseAdminPostMeta(p).scheduleAt ?? '') > todayYMD));
                    return (
                      <button
                        key={ymd}
                        type="button"
                        onClick={() => setSelectedDayYMD(ymd)}
                        className={`min-h-[46px] p-1 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors tabular-nums ${
                          isSelected
                            ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                            : isToday
                              ? 'bg-[#EAF4EE] dark:bg-[#173025] border-[#0B5D3B]/40 text-[#0B5D3B] dark:text-[#6EE7B7]'
                              : 'bg-[#F7F8F5] dark:bg-[#0E1813] border-[#E3E9E4] dark:border-[#24372D] text-[#14201A] dark:text-[#F0F5F2]'
                        }`}
                      >
                        <span>{day}</span>
                        {dayPosts.length > 0 && (
                          <div className="flex items-center gap-0.5">
                            {hasLive && <span className={`w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-[#A7F3D0]' : 'bg-[#0B5D3B]'}`} />}
                            {hasScheduled && <span className={`w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-[#93C5FD]' : 'bg-[#2563EB]'}`} />}
                            {hasDraft && <span className={`w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-[#FDBA74]' : 'bg-[#F97316]'}`} />}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
                  <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#0B5D3B]" /> {bi('লাইভ', 'Live')}</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#2563EB]" /> {bi('শিডিউলড', 'Scheduled')}</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#F97316]" /> {bi('ড্রাফট', 'Draft')}</span>
                </div>

                <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3 space-y-2">
                  <p className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2] tabular-nums">
                    {bi(`${selectedDayYMD}-এর পোস্ট (${selectedPosts.length})`, `Posts on ${selectedDayYMD} (${selectedPosts.length})`)}
                  </p>
                  {selectedPosts.length === 0 ? (
                    <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                      {bi('এই তারিখে কোনো শিডিউলড বা প্রকাশিত পোস্ট নেই।', 'No posts scheduled or published on this date.')}
                    </p>
                  ) : (
                    selectedPosts.map((p) => (
                      <div key={p.id} className="rounded-lg bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] px-3 py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-[#14201A] dark:text-[#F0F5F2] truncate">{p.title}</p>
                          <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
                            {p.status !== 'active' ? bi('ড্রাফট', 'Draft') : (parseAdminPostMeta(p).scheduleAt ?? '') > todayYMD ? bi('শিডিউলড', 'Scheduled') : bi('লাইভ', 'Live')}
                          </p>
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleEditPost(p)}
                            className="min-h-[30px] px-2.5 rounded-lg border border-[#E3E9E4] dark:border-[#2A3830] text-[11px] font-bold cursor-pointer shrink-0"
                          >
                            {bi('এডিট', 'Edit')}
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })()
        ) : (
          /* Analytics View: Real Charts (posts by type, totals, top posts) including zero-state */
          (() => {
            const ranked = [...posts]
              .map((p) => {
                const eng = engagementMap[p.id] ?? { likes: 0, comments: 0 };
                const shares = p.shareCount ?? 0;
                return { post: p, likes: eng.likes, comments: eng.comments, shares, total: eng.likes + eng.comments + shares };
              })
              .sort((a, b) => b.total - a.total);
            const sumLikes = ranked.reduce((s, x) => s + x.likes, 0);
            const sumComments = ranked.reduce((s, x) => s + x.comments, 0);
            const sumShares = ranked.reduce((s, x) => s + x.shares, 0);
            const typeCounts = KIND_ORDER.map((k) => ({
              kind: k,
              label: lang === 'en' ? ADMIN_POST_KIND_META[k].en : ADMIN_POST_KIND_META[k].bn,
              count: posts.filter((p) => {
                const meta = parseAdminPostMeta(p);
                const resolved =
                  meta.kind && meta.kind !== 'shared_post'
                    ? meta.kind
                    : p.type === 'mess_report'
                      ? 'mess_report'
                      : 'tips';
                return resolved === k;
              }).length,
            }));
            const maxTypeCount = Math.max(1, ...typeCounts.map((t) => t.count));

            return (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums text-center">
                  <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3">
                    <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">{bi('মোট পোস্ট', 'Total Posts')}</div>
                    <div className="text-xl font-extrabold text-[#14201A] dark:text-[#F0F5F2]">{posts.length}</div>
                  </div>
                  <div className="rounded-xl bg-[#EAF4EE] dark:bg-[#173025] p-3">
                    <div className="text-[11px] font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">{bi('মোট লাইক', 'Total Likes')}</div>
                    <div className="text-xl font-extrabold text-[#0B5D3B] dark:text-[#ECF3EE]">{sumLikes}</div>
                  </div>
                  <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3">
                    <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">{bi('মোট মন্তব্য', 'Comments')}</div>
                    <div className="text-xl font-extrabold text-[#14201A] dark:text-[#F0F5F2]">{sumComments}</div>
                  </div>
                  <div className="rounded-xl bg-[#FFF7ED] dark:bg-[#2F1D11] p-3">
                    <div className="text-[11px] font-semibold text-[#C2410C] dark:text-[#FDBA74]">{bi('মোট শেয়ার', 'Shares')}</div>
                    <div className="text-xl font-extrabold text-[#EA580C] dark:text-[#FDBA74]">{sumShares}</div>
                  </div>
                </div>

                {/* Posts by Type Chart — always rendered (zero-state bars when 0 posts) */}
                <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[#14201A] dark:text-[#F0F5F2]">
                      {bi('ধরন অনুযায়ী পোস্টের সংখ্যা', 'Posts by Type')}
                    </span>
                    <span className="text-[11px] text-[#6B7F74] dark:text-[#869B8F] tabular-nums">
                      {bi(`মোট ${posts.length}টি`, `${posts.length} total`)}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5">
                    {typeCounts.map((t) => (
                      <div key={t.kind} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-[#415349] dark:text-[#C5D3CA] truncate">
                            {t.label}
                          </span>
                          <span className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums shrink-0">
                            {t.count}
                          </span>
                        </div>
                        <div className="h-2.5 rounded-full bg-white dark:bg-[#17211C] overflow-hidden border border-[#E3E9E4]/70 dark:border-[#24372D]">
                          <div
                            className={`h-full rounded-full transition-all ${t.count > 0 ? 'bg-[#0B5D3B]' : 'bg-[#D5DFD8] dark:bg-[#22342B]'}`}
                            style={{ width: t.count > 0 ? `${Math.max(8, (t.count / maxTypeCount) * 100)}%` : '0%' }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Engagement Mini Bar Chart (top 6 posts) or zero-state chart */}
                <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-bold text-[#14201A] dark:text-[#F0F5F2]">
                      {bi('শীর্ষ পোস্টের এনগেজমেন্ট গ্রাফ', 'Top Post Engagement Chart')}
                    </span>
                    <span className="text-[11px] text-[#6B7F74] dark:text-[#869B8F]">
                      {bi('লাইক + মন্তব্য + শেয়ার', 'Likes + Comments + Shares')}
                    </span>
                  </div>
                  {ranked.length === 0 ? (
                    <div className="space-y-2 pt-1">
                      {[1, 2, 3].map((slot) => (
                        <div key={slot} className="space-y-1 opacity-70">
                          <div className="flex items-center justify-between text-[11px] text-[#6B7F74] dark:text-[#869B8F]">
                            <span>{bi(`শীর্ষ পোস্ট #${slot} (প্রকাশের পর এখানে দেখাবে)`, `Top post #${slot} (appears once published)`)}</span>
                            <span className="tabular-nums font-bold">0</span>
                          </div>
                          <div className="h-2.5 rounded-full bg-white dark:bg-[#17211C] border border-dashed border-[#CFDAD3] dark:border-[#2A3C33]" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {(() => {
                        const top = ranked.slice(0, 6);
                        const maxTotal = Math.max(1, ...top.map((x) => x.total));
                        return top.map((row) => (
                          <div key={`bar-${row.post.id}`} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-[#14201A] dark:text-[#ECF3EE] truncate">
                                {row.post.title}
                              </span>
                              <span className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums shrink-0">
                                {row.total}
                              </span>
                            </div>
                            <div className="h-2.5 rounded-full bg-white dark:bg-[#17211C] overflow-hidden flex">
                              {row.likes > 0 && (
                                <div
                                  className="h-full bg-[#0B5D3B]"
                                  style={{ width: `${(row.likes / maxTotal) * 100}%` }}
                                />
                              )}
                              {row.comments > 0 && (
                                <div
                                  className="h-full bg-[#3B9A6E]"
                                  style={{ width: `${(row.comments / maxTotal) * 100}%` }}
                                />
                              )}
                              {row.shares > 0 && (
                                <div
                                  className="h-full bg-[#F97316]"
                                  style={{ width: `${(row.shares / maxTotal) * 100}%` }}
                                />
                              )}
                            </div>
                          </div>
                        ));
                      })()}
                    </div>
                  )}
                </div>

                <div className="hidden md:block rounded-xl border border-[#E3E9E4] dark:border-[#24372D] overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[#F7F8F5] dark:bg-[#0E1813] border-b border-[#E3E9E4] dark:border-[#24372D] text-[#5B6B62] dark:text-[#9CB0A5]">
                      <tr>
                        <th className="py-2.5 px-3">{bi('পোস্ট ও ধরন', 'Post & Type')}</th>
                        <th className="py-2.5 px-3 text-right">{bi('লাইক', 'Likes')}</th>
                        <th className="py-2.5 px-3 text-right">{bi('মন্তব্য', 'Comments')}</th>
                        <th className="py-2.5 px-3 text-right">{bi('শেয়ার', 'Shares')}</th>
                        <th className="py-2.5 px-3 text-right">{bi('মোট', 'Total')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E3E9E4] dark:divide-[#24372D] tabular-nums">
                      {ranked.map(({ post, likes, comments, shares, total }) => {
                        const meta = parseAdminPostMeta(post);
                        return (
                          <tr key={post.id} className="hover:bg-[#F7F8F5]/60 dark:hover:bg-[#192821]/50">
                            <td className="py-2.5 px-3">
                              <div className="font-bold text-[#14201A] dark:text-[#F0F5F2] truncate max-w-[300px]">{post.title}</div>
                              <div className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
                                {meta.kind && meta.kind !== 'shared_post'
                                  ? lang === 'en' ? ADMIN_POST_KIND_META[meta.kind].en : ADMIN_POST_KIND_META[meta.kind].bn
                                  : post.type}
                                {post.status !== 'active' ? ` · ${bi('ড্রাফট', 'Draft')}` : ''}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">{likes}</td>
                            <td className="py-2.5 px-3 text-right font-semibold">{comments}</td>
                            <td className="py-2.5 px-3 text-right font-semibold text-[#F97316]">{shares}</td>
                            <td className="py-2.5 px-3 text-right font-extrabold">{total}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="md:hidden space-y-2">
                  {ranked.map(({ post, likes, comments, shares, total }) => (
                    <div key={post.id} className="rounded-xl bg-[#F7F8F5] dark:bg-[#0E1813] border border-[#E3E9E4] dark:border-[#24372D] p-3 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-extrabold text-[#14201A] dark:text-[#F0F5F2] truncate">{post.title}</p>
                        <span className="text-xs font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums shrink-0">{total}</span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-[11px] tabular-nums text-[#5B6B62] dark:text-[#9CB0A5]">
                        <span>{bi('লাইক', 'Likes')}: <strong className="text-[#0B5D3B] dark:text-[#6EE7B7]">{likes}</strong></span>
                        <span>{bi('মন্তব্য', 'Comments')}: <strong className="text-[#14201A] dark:text-[#F0F5F2]">{comments}</strong></span>
                        <span>{bi('শেয়ার', 'Shares')}: <strong className="text-[#F97316]">{shares}</strong></span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()
        )}
      </section>
    </div>
  );
};
