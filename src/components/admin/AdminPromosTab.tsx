import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  ExternalLink,
  Eye,
  FlaskConical,
  ImagePlus,
  Link2,
  Loader2,
  Lock,
  MousePointerClick,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { AdminFeedStudioPanel } from './AdminFeedStudioPanel';
import { AdminPageHeader } from './AdminPageHeader';
import { DangerConfirmModal } from './DangerConfirmModal';
import { PromoCardVisual } from '../CrossPromoCard';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import type { PlatformAdminRole } from '../../lib/adminConfig';
import { canPerformManagerAdminAction } from '../../lib/adminEngine';
import { getSafeUiErrorMessage } from '../../lib/authErrors';
import {
  buildPromoAbComparisons,
  buildPromoUrlWithUtm,
  compressPromoImageToDataUrl,
  computeCtrPercent,
  getPromoMeta,
  isPromoActiveNow,
  isPromoExpired,
  isPromoScheduledFuture,
  isSafePromoUrl,
  slugifyPromoCampaign,
  type CrossPromoConfig,
  type CrossPromoItem,
  type PromoAudience,
  type PromoPlacement,
  type PromoVariant,
} from '../../lib/promoEngine';
import {
  deletePromoAdmin,
  fetchAllPromosAdmin,
  savePromoAdmin,
  savePromoGlobalConfigAdmin,
  togglePromoActiveAdmin,
} from '../../lib/promoService';

interface AdminPromosTabProps {
  actorEmail: string;
  adminRole: PlatformAdminRole;
  initialStudioTab?: 'ads' | 'studio';
  onOpenModeration?: () => void;
}

type PromoListFilter = 'all' | 'live' | 'off' | 'scheduled' | 'variant_a' | 'variant_b';

interface PromoFormDraft {
  id?: string;
  title: string;
  subtitle: string;
  buttonLabel: string;
  baseUrl: string;
  imageUrl: string;
  active: boolean;
  order: number;
  placement: PromoPlacement;
  audience: PromoAudience;
  variant: PromoVariant;
  campaign: string;
  autoUtm: boolean;
  startDate: string;
  endDate: string;
}

const EMPTY_DRAFT: PromoFormDraft = {
  title: '',
  subtitle: '',
  buttonLabel: 'ভিজিট করুন',
  baseUrl: '',
  imageUrl: '',
  active: true,
  order: 1,
  placement: 'both',
  audience: 'all',
  variant: 'none',
  campaign: '',
  autoUtm: true,
  startDate: '',
  endDate: '',
};

export const AdminPromosTab: React.FC<AdminPromosTabProps> = ({
  actorEmail,
  adminRole,
  initialStudioTab,
  onOpenModeration,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();
  const canEdit = canPerformManagerAdminAction(adminRole);
  const [studioTab, setStudioTab] = useState<'ads' | 'studio'>(initialStudioTab || 'ads');

  useEffect(() => {
    if (initialStudioTab) setStudioTab(initialStudioTab);
  }, [initialStudioTab]);

  const [config, setConfig] = useState<CrossPromoConfig>({
    enabled: true,
    updatedByEmail: null,
    updatedAtMs: null,
  });
  const [promos, setPromos] = useState<CrossPromoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [togglingGlobal, setTogglingGlobal] = useState(false);
  const [listFilter, setListFilter] = useState<PromoListFilter>('all');

  // Create / Edit form
  const [draft, setDraft] = useState<PromoFormDraft>(EMPTY_DRAFT);
  const [showForm, setShowForm] = useState(false);
  const [previewMode, setPreviewMode] = useState<'mobile' | 'desktop'>('mobile');
  const [saving, setSaving] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Toggle / Delete
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CrossPromoItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAllPromosAdmin();
      setConfig(res.config);
      setPromos(res.promos);
    } catch (err) {
      setError(
        getSafeUiErrorMessage(
          err,
          bn ? 'ক্রস-প্রোমো তালিকা লোড করা যায়নি।' : 'Could not load promos.',
          lang
        )
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const finalComputedUrl = useMemo(
    () =>
      buildPromoUrlWithUtm({
        baseUrl: draft.baseUrl,
        autoUtm: draft.autoUtm,
        title: draft.title,
        campaign: draft.campaign,
        variant: draft.variant,
        audience: draft.audience,
      }),
    [draft.baseUrl, draft.autoUtm, draft.title, draft.campaign, draft.variant, draft.audience]
  );

  const handleToggleGlobal = async () => {
    if (!canEdit || togglingGlobal) return;
    setTogglingGlobal(true);
    try {
      const next = !config.enabled;
      await savePromoGlobalConfigAdmin({ enabled: next, actorEmail });
      setConfig((prev) => ({ ...prev, enabled: next }));
      showToast(
        next
          ? bn
            ? 'ক্রস-প্রোমো গ্লোবালি চালু হয়েছে ✓'
            : 'Cross-promo enabled globally ✓'
          : bn
            ? 'ক্রস-প্রোমো গ্লোবালি বন্ধ করা হয়েছে।'
            : 'Cross-promo turned OFF globally.',
        'success'
      );
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'সেটিং পরিবর্তন করা যায়নি।' : 'Failed to update global setting.',
          lang
        ),
        'error'
      );
    } finally {
      setTogglingGlobal(false);
    }
  };

  const openCreate = () => {
    setFormError(null);
    setDraft({
      ...EMPTY_DRAFT,
      buttonLabel: bn ? 'ভিজিট করুন' : 'Visit Product',
      order: promos.length + 1,
    });
    setShowForm(true);
  };

  const openEdit = (p: CrossPromoItem) => {
    const meta = getPromoMeta(p);
    setFormError(null);
    setDraft({
      id: p.id,
      title: p.title,
      subtitle: p.subtitle,
      buttonLabel: p.buttonLabel,
      baseUrl: meta.baseUrl || p.linkUrl,
      imageUrl: p.imageUrl,
      active: p.active,
      order: p.order,
      placement: p.placement,
      audience: meta.audience,
      variant: meta.variant,
      campaign: meta.utmCampaign || '',
      autoUtm: meta.hasUtm,
      startDate: p.startDate ?? '',
      endDate: p.endDate ?? '',
    });
    setShowForm(true);
  };

  const openCloneVariantB = (p: CrossPromoItem) => {
    const meta = getPromoMeta(p);
    const campaignSlug = meta.utmCampaign || slugifyPromoCampaign(p.title);
    setFormError(null);
    setDraft({
      id: undefined,
      title: p.title,
      subtitle: p.subtitle,
      buttonLabel: p.buttonLabel,
      baseUrl: meta.baseUrl || p.linkUrl,
      imageUrl: p.imageUrl,
      active: true,
      order: p.order,
      placement: p.placement,
      audience: meta.audience,
      variant: meta.variant === 'B' ? 'A' : 'B',
      campaign: campaignSlug,
      autoUtm: true,
      startDate: p.startDate ?? '',
      endDate: p.endDate ?? '',
    });
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast(
      bn
        ? `ভ্যারিয়েন্ট ${meta.variant === 'B' ? 'A' : 'B'} হিসেবে কপি হয়েছে — শিরোনাম বা ট্যাগলাইন পরিবর্তন করে সেভ করুন।`
        : `Cloned as Variant ${meta.variant === 'B' ? 'A' : 'B'} — tweak copy and save to run A/B test.`,
      'success'
    );
  };

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError(null);
    setUploadingImg(true);
    try {
      const dataUrl = await compressPromoImageToDataUrl(file);
      setDraft((prev) => ({ ...prev, imageUrl: dataUrl }));
      showToast(
        bn ? 'লোগো/ছবি আপলোড ও অপ্টিমাইজ হয়েছে ✓' : 'Image uploaded & optimized ✓',
        'success'
      );
    } catch (err) {
      setFormError(
        getSafeUiErrorMessage(
          err,
          bn ? 'ছবি আপলোড করা যায়নি।' : 'Could not process image.',
          lang
        )
      );
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSavePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || saving) return;
    setFormError(null);
    if (!draft.title.trim()) {
      setFormError(bn ? 'পণ্যের নাম/শিরোনাম লিখুন।' : 'Enter a product title.');
      return;
    }
    if (!isSafePromoUrl(draft.baseUrl) || !isSafePromoUrl(finalComputedUrl)) {
      setFormError(
        bn
          ? 'সঠিক https:// বা http:// ওয়েবসাইট লিংক দিন।'
          : 'Enter a valid https:// or http:// link URL.'
      );
      return;
    }
    if (draft.startDate && draft.endDate && draft.endDate < draft.startDate) {
      setFormError(
        bn
          ? 'শেষের তারিখ শুরুর তারিখের আগে হতে পারবে না।'
          : 'End date cannot be earlier than start date.'
      );
      return;
    }

    setSaving(true);
    try {
      await savePromoAdmin({
        id: draft.id,
        title: draft.title,
        subtitle: draft.subtitle,
        buttonLabel: draft.buttonLabel,
        linkUrl: finalComputedUrl,
        imageUrl: draft.imageUrl,
        active: draft.active,
        order: draft.order,
        placement: draft.placement,
        startDate: draft.startDate || null,
        endDate: draft.endDate || null,
        actorEmail,
      });
      showToast(
        draft.id
          ? bn
            ? 'ক্রস-প্রোমো আপডেট হয়েছে ✓'
            : 'Promo updated ✓'
          : bn
            ? 'নতুন ক্রস-প্রোমো তৈরি হয়েছে ✓'
            : 'New promo created ✓',
        'success'
      );
      setShowForm(false);
      await loadData();
    } catch (err) {
      setFormError(
        getSafeUiErrorMessage(
          err,
          bn ? 'সংরক্ষণ করা যায়নি।' : 'Could not save promo.',
          lang
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleItem = async (p: CrossPromoItem) => {
    if (!canEdit || togglingId) return;
    setTogglingId(p.id);
    try {
      await togglePromoActiveAdmin({
        id: p.id,
        title: p.title,
        active: !p.active,
        actorEmail,
      });
      setPromos((prev) =>
        prev.map((item) =>
          item.id === p.id ? { ...item, active: !p.active } : item
        )
      );
      showToast(
        !p.active
          ? bn
            ? 'প্রোমো চালু হয়েছে ✓'
            : 'Promo turned ON ✓'
          : bn
            ? 'প্রোমো বন্ধ করা হয়েছে (ইউজারের কাছে অদৃশ্য)।'
            : 'Promo turned OFF (hidden from users).',
        'success'
      );
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'স্ট্যাটাস পরিবর্তন করা যায়নি।' : 'Could not toggle promo.',
          lang
        ),
        'error'
      );
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deletePromoAdmin({
        id: deleteTarget.id,
        title: deleteTarget.title,
        actorEmail,
      });
      setDeleteTarget(null);
      showToast(bn ? 'প্রোমো মুছে ফেলা হয়েছে।' : 'Promo deleted.', 'success');
      await loadData();
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'মুছে ফেলা যায়নি।' : 'Could not delete promo.',
          lang
        ),
        'error'
      );
    } finally {
      setDeleting(false);
    }
  };

  const placementLabel = (pl: PromoPlacement) => {
    if (pl === 'home') return bn ? 'হোম' : 'Home';
    if (pl === 'feed') return bn ? 'ফিড' : 'Feed';
    return bn ? 'হোম ও ফিড' : 'Home & Feed';
  };

  const audienceLabel = (aud: PromoAudience) => {
    if (aud === 'managers') return bn ? 'শুধু ম্যানেজার' : 'Managers';
    if (aud === 'members') return bn ? 'শুধু সদস্য' : 'Members';
    if (aud === 'guests') return bn ? 'গেস্ট' : 'Guests';
    return bn ? 'সবাই' : 'All users';
  };

  const totalViews = useMemo(() => promos.reduce((sum, p) => sum + p.viewCount, 0), [promos]);
  const totalClicks = useMemo(() => promos.reduce((sum, p) => sum + p.clickCount, 0), [promos]);
  const activeNowCount = useMemo(
    () => promos.filter((p) => isPromoActiveNow(p, config.enabled)).length,
    [promos, config.enabled]
  );
  const abComparisons = useMemo(() => buildPromoAbComparisons(promos), [promos]);

  const filterChips: Array<{ id: PromoListFilter; bn: string; en: string; count: number }> =
    useMemo(
      () => [
        { id: 'all', bn: 'সবগুলো', en: 'All', count: promos.length },
        { id: 'live', bn: 'লাইভ', en: 'Live', count: activeNowCount },
        {
          id: 'off',
          bn: 'বন্ধ',
          en: 'OFF',
          count: promos.filter((p) => !p.active || !config.enabled).length,
        },
        {
          id: 'scheduled',
          bn: 'শিডিউলড',
          en: 'Scheduled',
          count: promos.filter((p) => isPromoScheduledFuture(p)).length,
        },
        {
          id: 'variant_a',
          bn: 'ভ্যারিয়েন্ট A',
          en: 'Variant A',
          count: promos.filter((p) => getPromoMeta(p).variant === 'A').length,
        },
        {
          id: 'variant_b',
          bn: 'ভ্যারিয়েন্ট B',
          en: 'Variant B',
          count: promos.filter((p) => getPromoMeta(p).variant === 'B').length,
        },
      ],
      [promos, activeNowCount, config.enabled]
    );

  const visiblePromos = useMemo(() => {
    return promos.filter((p) => {
      if (listFilter === 'live') return isPromoActiveNow(p, config.enabled);
      if (listFilter === 'off') return !p.active || !config.enabled;
      if (listFilter === 'scheduled') return isPromoScheduledFuture(p);
      if (listFilter === 'variant_a') return getPromoMeta(p).variant === 'A';
      if (listFilter === 'variant_b') return getPromoMeta(p).variant === 'B';
      return true;
    });
  }, [promos, listFilter, config.enabled]);

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={
          studioTab === 'studio'
            ? bn ? 'ফিড স্টুডিও' : 'Feed Studio'
            : bn ? 'ক্রস-প্রোমো' : 'Cross-Promo'
        }
        subtitle={
          studioTab === 'studio'
            ? bn
              ? 'পোস্ট তৈরি, ড্রাফট সংরক্ষণ, শিডিউল ক্যালেন্ডার ও এনগেজমেন্ট অ্যানালিটিক্স'
              : 'Create posts, save drafts, plan on calendar & track real engagement'
            : bn
              ? 'নিজের ফ্রি পণ্যের কার্ড, A/B টেস্ট, অটো UTM ট্র্যাকিং, শিডিউল ও রিয়েল CTR'
              : 'Own free product cards, A/B variants, auto UTM tracking, scheduling & real CTR'
        }
        actions={
          studioTab === 'ads' ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadData()}
                className="min-h-[42px] px-3.5 rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] ${loading ? 'animate-spin' : ''}`}
                />
                <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={openCreate}
                  className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{bn ? 'নতুন প্রোমো' : 'New Promo'}</span>
                </button>
              )}
            </div>
          ) : undefined
        }
      />

      {/* Segmented Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-2xl bg-[#EEF2EF] dark:bg-[#101C16] p-1 border border-[#E3E9E4] dark:border-[#24372E]">
          <button
            type="button"
            onClick={() => setStudioTab('ads')}
            className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-bold cursor-pointer transition-colors ${
              studioTab === 'ads'
                ? 'bg-white dark:bg-[#1A2C23] text-[#0B5D3B] dark:text-[#6EE7B7] shadow-sm'
                : 'text-[#5B6B62] dark:text-[#9CB0A5] hover:text-[#14201A] dark:hover:text-[#F0F5F2]'
            }`}
          >
            {bn ? 'ক্রস-প্রোমো (নিজের পণ্য)' : 'Cross-Promo'}
          </button>
          <button
            type="button"
            onClick={() => setStudioTab('studio')}
            className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-bold cursor-pointer transition-colors ${
              studioTab === 'studio'
                ? 'bg-white dark:bg-[#1A2C23] text-[#0B5D3B] dark:text-[#6EE7B7] shadow-sm'
                : 'text-[#5B6B62] dark:text-[#9CB0A5] hover:text-[#14201A] dark:hover:text-[#F0F5F2]'
            }`}
          >
            {bn ? 'মেস রিপোর্ট ও পোস্ট স্টুডিও' : 'Mess Reports & Post Studio'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
          <span className="inline-flex items-center gap-1 rounded-lg bg-[#EAF4EE] dark:bg-[#162C22] text-[#0B5D3B] dark:text-[#6EE7B7] px-2.5 py-1">
            <ShieldCheck className="w-3.5 h-3.5" />
            {bn ? 'শুধু ফ্রি অ্যাপ · নিজের পণ্য' : 'Free app only · Own products'}
          </span>
          {!canEdit && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#FFF7ED] dark:bg-[#2E1E12] text-[#C2410C] dark:text-[#FDBA74] px-2.5 py-1">
              <Lock className="w-3.5 h-3.5" />
              {bn ? 'শুধু অ্যাডমিন পরিবর্তন করতে পারবেন' : 'Admin-only edit'}
            </span>
          )}
        </div>
      </div>

      {studioTab === 'studio' ? (
        <AdminFeedStudioPanel
          actorEmail={actorEmail}
          canEdit={canEdit}
          onOpenModeration={onOpenModeration}
        />
      ) : (
        <>
          {/* Global ON/OFF + Reconciled KPI Strip */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <div className="lg:col-span-4 rounded-3xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white p-5 flex items-center justify-between gap-4 shadow-md">
              <div className="min-w-0">
                <div className="text-[11px] text-white/75 font-semibold">
                  {bn ? 'গ্লোবাল ক্রস-প্রোমো সুইচ' : 'Global Cross-Promo Switch'}
                </div>
                <div className="text-base sm:text-lg font-extrabold mt-0.5 leading-snug">
                  {config.enabled
                    ? bn
                      ? 'হোম ও ফিডে চালু'
                      : 'ON — Live on Home/Feed'
                    : bn
                      ? 'সম্পূর্ণ বন্ধ (অদৃশ্য)'
                      : 'OFF — Hidden everywhere'}
                </div>
                <p className="text-[11px] text-white/70 mt-1">
                  {config.enabled
                    ? bn ? 'শুধু সক্রিয় নিজের পণ্য দেখাচ্ছে' : 'Showing active own products'
                    : bn ? 'কোনো ইউজারের স্ক্রিনে দেখাবে না' : 'Hidden from all users'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={config.enabled}
                disabled={!canEdit || togglingGlobal || loading}
                onClick={() => void handleToggleGlobal()}
                className={`min-h-[44px] px-5 rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer shrink-0 disabled:opacity-50 transition-all shadow-sm ${
                  config.enabled
                    ? 'bg-[#F97316] hover:bg-[#EA580C] text-white'
                    : 'bg-white/20 hover:bg-white/30 text-white'
                }`}
              >
                {togglingGlobal
                  ? '...'
                  : config.enabled
                    ? bn
                      ? 'চালু (ON)'
                      : 'ON'
                    : bn
                      ? 'বন্ধ (OFF)'
                      : 'OFF'}
              </button>
            </div>

            <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 shadow-soft">
                <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
                  {bn ? 'এখন লাইভ' : 'Live Now'}
                </div>
                <div className="text-2xl font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums mt-1">
                  {activeNowCount}
                </div>
                <div className="text-[10px] text-[#5B6B62] dark:text-[#98ABA0] mt-0.5 tabular-nums">
                  {bn ? `মোট ${promos.length}টি` : `of ${promos.length} total`}
                </div>
              </div>
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 shadow-soft">
                <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
                  {bn ? 'রিয়েল ভিউ' : 'Real Views'}
                </div>
                <div className="text-2xl font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums mt-1">
                  {totalViews.toLocaleString('en-US')}
                </div>
                <div className="text-[10px] text-[#5B6B62] dark:text-[#98ABA0] mt-0.5">
                  {bn ? 'প্রতি সেশনে ১ বার' : '1 per session'}
                </div>
              </div>
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 shadow-soft">
                <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
                  {bn ? 'রিয়েল ক্লিক' : 'Real Clicks'}
                </div>
                <div className="text-2xl font-extrabold text-[#F97316] tabular-nums mt-1">
                  {totalClicks.toLocaleString('en-US')}
                </div>
                <div className="text-[10px] text-[#5B6B62] dark:text-[#98ABA0] mt-0.5">
                  {bn ? 'নতুন ট্যাবে খোলে' : 'Opens new tab'}
                </div>
              </div>
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 shadow-soft">
                <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
                  {bn ? 'মোট CTR' : 'Overall CTR'}
                </div>
                <div className="text-2xl font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums mt-1">
                  {computeCtrPercent(totalClicks, totalViews)}
                </div>
                <div className="text-[10px] text-[#5B6B62] dark:text-[#98ABA0] mt-0.5">
                  {bn ? 'ক্লিক ÷ ভিউ' : 'Clicks ÷ views'}
                </div>
              </div>
            </div>
          </div>

          {/* A/B Test Comparison Strip (shown when real A & B pairs exist) */}
          {abComparisons.length > 0 && (
            <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 sm:p-5 space-y-3 shadow-soft">
              <div className="flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-[#F97316]" />
                <h2 className="text-sm font-extrabold text-[#14201A] dark:text-[#ECF3EE]">
                  {bn ? 'A/B টেস্ট তুলনা (রিয়েল CTR)' : 'A/B Variant Comparison (Real CTR)'}
                </h2>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {abComparisons.map((cmp) => (
                  <div
                    key={cmp.campaign}
                    className="rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-bold text-[#0B5D3B] dark:text-[#6EE7B7] truncate">
                        {cmp.campaign}
                      </span>
                      <span className="text-[11px] font-bold text-[#C2410C] dark:text-[#FDBA74] whitespace-nowrap">
                        {cmp.winner === 'tie'
                          ? bn
                            ? 'আরও ডেটা প্রয়োজন'
                            : 'Collecting data'
                          : bn
                            ? `এগিয়ে: ভ্যারিয়েন্ট ${cmp.winner}`
                            : `Leading: Variant ${cmp.winner}`}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      {[
                        { label: 'A', item: cmp.variantA, ctr: cmp.ctrA, win: cmp.winner === 'A' },
                        { label: 'B', item: cmp.variantB, ctr: cmp.ctrB, win: cmp.winner === 'B' },
                      ].map((v) => (
                        <div
                          key={v.label}
                          className={`rounded-lg border p-2.5 bg-white dark:bg-[#13201A] ${
                            v.win
                              ? 'border-[#0B5D3B] ring-1 ring-[#0B5D3B]/20'
                              : 'border-[#E3E9E4] dark:border-[#24372E]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 text-[11px] font-extrabold">
                            <span className="text-[#0B5D3B] dark:text-[#6EE7B7]">
                              {bn ? `ভ্যারিয়েন্ট ${v.label}` : `Variant ${v.label}`}
                            </span>
                            <span className="tabular-nums text-[#F97316]">
                              {v.ctr.toFixed(1)}%
                            </span>
                          </div>
                          <p className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] truncate mt-1">
                            {v.item.title}
                          </p>
                          <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] tabular-nums mt-0.5">
                            {v.item.viewCount} {bn ? 'ভিউ' : 'v'} · {v.item.clickCount}{' '}
                            {bn ? 'ক্লিক' : 'c'}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Create / Edit Form + Exact User View Preview */}
          {showForm && (
            <section className="rounded-3xl bg-white dark:bg-[#13201A] border border-[#0B5D3B]/30 shadow-soft overflow-hidden">
              <div className="bg-gradient-to-r from-[#0B5D3B] to-[#063D27] px-5 py-4 text-white flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                    <ShoppingBag className="w-5 h-5 text-[#FDBA74]" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-base sm:text-lg font-bold leading-tight truncate">
                      {draft.id
                        ? bn
                          ? 'প্রোমো সম্পাদনা করুন'
                          : 'Edit Product Promo'
                        : bn
                          ? 'নতুন ক্রস-প্রোমো তৈরি করুন'
                          : 'Create Own Product Promo'}
                    </h2>
                    <p className="text-[11px] text-white/75 mt-0.5 truncate">
                      {bn
                        ? 'নিজের পণ্যের লোগো, UTM লিংক ও লাইভ প্রিভিউসহ সহজে কনফিগার করুন'
                        : 'Configure product logo, UTM link, and live user preview'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  aria-label={bn ? 'বন্ধ করুন' : 'Close'}
                  className="w-9 h-9 rounded-xl bg-white/12 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <form onSubmit={handleSavePromo} className="lg:col-span-7 space-y-4">
                  {formError && (
                    <div
                      role="alert"
                      className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5] flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{formError}</span>
                    </div>
                  )}

                  {/* Logo / Image Upload */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                      {bn ? 'পণ্যের লোগো বা ছবি (JPG / PNG / WebP)' : 'Product Logo / Image'}
                    </label>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <label className="min-h-[42px] px-4 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] hover:bg-[#D7EBDE] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap">
                        {uploadingImg ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <ImagePlus className="w-4 h-4" />
                        )}
                        <span>
                          {uploadingImg
                            ? bn
                              ? 'অপ্টিমাইজ হচ্ছে...'
                              : 'Optimizing...'
                            : draft.imageUrl
                              ? bn
                                ? 'ছবি বদলান'
                                : 'Change Logo/Image'
                              : bn
                                ? 'লোগো আপলোড করুন'
                                : 'Upload Logo/Image'}
                        </span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          disabled={uploadingImg || saving}
                          onChange={(e) => void handleImageFile(e)}
                        />
                      </label>
                      {draft.imageUrl && (
                        <button
                          type="button"
                          onClick={() => setDraft((p) => ({ ...p, imageUrl: '' }))}
                          className="min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-semibold text-[#DC2626] cursor-pointer"
                        >
                          {bn ? 'সরান' : 'Remove'}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold mb-1">
                        {bn ? 'পণ্যের নাম *' : 'Product Name *'}
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={120}
                        value={draft.title}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, title: e.target.value }))
                        }
                        placeholder={
                          bn ? 'যেমন: KenaX BD — সেরা ডিল' : 'e.g. KenaX BD — Best Deals'
                        }
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm focus:outline-none focus:border-[#0B5D3B]"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold mb-1">
                        {bn ? 'ট্যাগলাইন / সংক্ষিপ্ত বিবরণ' : 'Tagline / Short Description'}
                      </label>
                      <textarea
                        rows={2}
                        maxLength={220}
                        value={draft.subtitle}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, subtitle: e.target.value }))
                        }
                        placeholder={
                          bn
                            ? 'ব্যবহারকারীদের জন্য ১ লাইনে পণ্যের সুবিধা লিখুন...'
                            : 'One-line value proposition for your product...'
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm focus:outline-none focus:border-[#0B5D3B]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">
                        {bn ? 'বাটনের লেখা' : 'Button Label'}
                      </label>
                      <input
                        type="text"
                        maxLength={40}
                        value={draft.buttonLabel}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, buttonLabel: e.target.value }))
                        }
                        placeholder={bn ? 'ভিজিট করুন' : 'Visit Product'}
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm focus:outline-none focus:border-[#0B5D3B]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">
                        {bn ? 'দেখানোর স্থান (Placement)' : 'Placement'}
                      </label>
                      <select
                        value={draft.placement}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            placement: e.target.value as PromoPlacement,
                          }))
                        }
                        className="w-full min-h-[44px] px-3 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold focus:outline-none focus:border-[#0B5D3B]"
                      >
                        <option value="both">{bn ? 'হোম ও ফিড (Both)' : 'Both (Home & Feed)'}</option>
                        <option value="home">{bn ? 'শুধু হোম' : 'Home only'}</option>
                        <option value="feed">{bn ? 'শুধু ফিড' : 'Feed only'}</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">
                        {bn ? 'লক্ষ্য অডিয়েন্স' : 'Target Audience'}
                      </label>
                      <select
                        value={draft.audience}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            audience: e.target.value as PromoAudience,
                          }))
                        }
                        className="w-full min-h-[44px] px-3 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold focus:outline-none focus:border-[#0B5D3B]"
                      >
                        <option value="all">{bn ? 'সবাই (All users)' : 'All users'}</option>
                        <option value="managers">{bn ? 'শুধু মেস ম্যানেজার' : 'Managers only'}</option>
                        <option value="members">{bn ? 'শুধু সদস্য' : 'Members only'}</option>
                        <option value="guests">{bn ? 'শুধু গেস্ট (লগআউট)' : 'Guests only'}</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">
                        {bn ? 'A/B ভ্যারিয়েন্ট' : 'A/B Variant'}
                      </label>
                      <select
                        value={draft.variant}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            variant: e.target.value as PromoVariant,
                          }))
                        }
                        className="w-full min-h-[44px] px-3 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold focus:outline-none focus:border-[#0B5D3B]"
                      >
                        <option value="none">{bn ? 'সাধারণ (কোনো A/B নয়)' : 'Single (No A/B)'}</option>
                        <option value="A">{bn ? 'ভ্যারিয়েন্ট A' : 'Variant A'}</option>
                        <option value="B">{bn ? 'ভ্যারিয়েন্ট B' : 'Variant B'}</option>
                      </select>
                    </div>

                    <div className="sm:col-span-2 space-y-2">
                      <label className="block text-xs font-bold">
                        {bn ? 'পণ্যের লিংক URL (https://...) *' : 'Product URL (https://...) *'}
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="url"
                          required
                          value={draft.baseUrl}
                          onChange={(e) =>
                            setDraft((p) => ({ ...p, baseUrl: e.target.value }))
                          }
                          placeholder="https://kenaxbd.com"
                          className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-mono focus:outline-none focus:border-[#0B5D3B]"
                        />
                        {isSafePromoUrl(finalComputedUrl) && (
                          <a
                            href={finalComputedUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[44px] px-3 rounded-xl border border-[#0B5D3B]/35 bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                          >
                            <span>{bn ? 'টেস্ট' : 'Test'}</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>

                      {/* Auto UTM Bar */}
                      <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-2 text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={draft.autoUtm}
                              onChange={(e) =>
                                setDraft((p) => ({ ...p, autoUtm: e.target.checked }))
                              }
                              className="w-4 h-4 accent-[#0B5D3B]"
                            />
                            <Link2 className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                            <span>{bn ? 'অটো UTM ট্র্যাকিং যুক্ত করুন' : 'Auto-append UTM tags'}</span>
                          </label>
                          {draft.autoUtm && (
                            <input
                              type="text"
                              maxLength={36}
                              value={draft.campaign}
                              onChange={(e) =>
                                setDraft((p) => ({ ...p, campaign: e.target.value }))
                              }
                              placeholder={slugifyPromoCampaign(draft.title || 'own_product')}
                              className="w-full sm:w-48 min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] text-xs font-mono"
                              aria-label={bn ? 'ক্যাম্পেইন নাম' : 'UTM campaign slug'}
                            />
                          )}
                        </div>
                        {isSafePromoUrl(finalComputedUrl) && (
                          <div className="text-[11px] font-mono text-[#0B5D3B] dark:text-[#6EE7B7] break-all">
                            {finalComputedUrl}
                          </div>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">
                        {bn ? 'ক্রম (Display Order)' : 'Display Order'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={9999}
                        value={draft.order}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            order: Number.parseInt(e.target.value, 10) || 0,
                          }))
                        }
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm tabular-nums focus:outline-none focus:border-[#0B5D3B]"
                      />
                    </div>

                    <div className="flex items-end">
                      <label className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] flex items-center justify-between gap-2 cursor-pointer">
                        <span className="text-xs font-bold">
                          {bn ? 'প্রোমো চালু (ON)' : 'Promo Active (ON)'}
                        </span>
                        <input
                          type="checkbox"
                          checked={draft.active}
                          onChange={(e) =>
                            setDraft((p) => ({ ...p, active: e.target.checked }))
                          }
                          className="w-4 h-4 accent-[#0B5D3B]"
                        />
                      </label>
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">
                        {bn ? 'শুরুর তারিখ (ঐচ্ছিক)' : 'Start Date (optional)'}
                      </label>
                      <input
                        type="date"
                        value={draft.startDate}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, startDate: e.target.value }))
                        }
                        className="w-full min-h-[44px] px-3 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold mb-1">
                        {bn ? 'শেষের তারিখ (ঐচ্ছিক)' : 'End Date (optional)'}
                      </label>
                      <input
                        type="date"
                        value={draft.endDate}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, endDate: e.target.value }))
                        }
                        className="w-full min-h-[44px] px-3 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2">
                    <button
                      type="submit"
                      disabled={saving || uploadingImg}
                      className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      {saving ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Save className="w-4 h-4" />
                      )}
                      <span>{bn ? 'সংরক্ষণ করুন' : 'Save Promo'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setShowForm(false)}
                      className="min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold cursor-pointer"
                    >
                      {bn ? 'বাতিল' : 'Cancel'}
                    </button>
                  </div>
                </form>

                {/* Exact User View Preview */}
                <div className="lg:col-span-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0]">
                      {bn ? 'ইউজারের আসল ভিউ প্রিভিউ' : 'Exact User View Preview'}
                    </div>
                    <div className="inline-flex rounded-lg bg-[#F7F8F5] dark:bg-[#0D1612] p-0.5 border border-[#E3E9E4] dark:border-[#24372E] text-[11px] font-bold">
                      <button
                        type="button"
                        onClick={() => setPreviewMode('mobile')}
                        className={`px-2.5 py-1 rounded-md cursor-pointer ${
                          previewMode === 'mobile'
                            ? 'bg-white dark:bg-[#1A2C23] text-[#0B5D3B] dark:text-[#6EE7B7] shadow-sm'
                            : 'text-[#5B6B62]'
                        }`}
                      >
                        {bn ? 'মোবাইল' : 'Mobile'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMode('desktop')}
                        className={`px-2.5 py-1 rounded-md cursor-pointer ${
                          previewMode === 'desktop'
                            ? 'bg-white dark:bg-[#1A2C23] text-[#0B5D3B] dark:text-[#6EE7B7] shadow-sm'
                            : 'text-[#5B6B62]'
                        }`}
                      >
                        {bn ? 'ডেস্কটপ' : 'Desktop'}
                      </button>
                    </div>
                  </div>

                  {!draft.active && (
                    <div className="rounded-xl bg-[#FFF7ED] dark:bg-[#2E1E12] border border-[#FDBA74]/50 px-3 py-2 text-[11px] font-bold text-[#C2410C] dark:text-[#FDBA74]">
                      {bn
                        ? 'এই প্রোমো এখন বন্ধ (OFF) — ইউজাররা এটি দেখতে পারবেন না।'
                        : 'This promo is OFF — it will be completely invisible to users.'}
                    </div>
                  )}

                  <div
                    className={`rounded-2xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3.5 ${
                      previewMode === 'mobile' ? 'max-w-[360px]' : 'w-full'
                    }`}
                  >
                    <PromoCardVisual
                      title={draft.title}
                      subtitle={draft.subtitle}
                      buttonLabel={draft.buttonLabel}
                      linkUrl={finalComputedUrl}
                      imageUrl={draft.imageUrl}
                      preview={previewMode === 'mobile'}
                      onDismiss={() => {}}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                    <span className="rounded-md bg-[#F7F8F5] dark:bg-[#0D1612] px-2 py-0.5 font-semibold">
                      {placementLabel(draft.placement)}
                    </span>
                    <span className="rounded-md bg-[#F7F8F5] dark:bg-[#0D1612] px-2 py-0.5 font-semibold inline-flex items-center gap-1">
                      <Users className="w-3 h-3" />
                      {audienceLabel(draft.audience)}
                    </span>
                    {draft.variant !== 'none' && (
                      <span className="rounded-md bg-[#FFF7ED] dark:bg-[#2E1E12] text-[#C2410C] dark:text-[#FDBA74] px-2 py-0.5 font-bold">
                        {bn ? `ভ্যারিয়েন্ট ${draft.variant}` : `Variant ${draft.variant}`}
                      </span>
                    )}
                    {draft.autoUtm && (
                      <span className="rounded-md bg-[#EAF4EE] dark:bg-[#162C22] text-[#0B5D3B] dark:text-[#6EE7B7] px-2 py-0.5 font-bold">
                        UTM ✓
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] leading-relaxed">
                    {bn
                      ? 'প্রতি স্ক্রিনে সর্বোচ্চ ১টি কার্ড দেখাবে। ক্লিক করলে নতুন ট্যাবে পণ্যের লিংক খুলবে এবং X চাপলে ইউজারের জন্য বন্ধ হবে।'
                      : 'Max 1 card appears per screen. Clicks open the product in a new tab; users can dismiss with X.'}
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Promo List */}
          <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bn ? `সব প্রোমো (${visiblePromos.length}/${promos.length})` : `All Promos (${visiblePromos.length}/${promos.length})`}
              </h2>
              <div className="flex flex-wrap items-center gap-1.5">
                {filterChips.map((chip) => {
                  const active = listFilter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setListFilter(chip.id)}
                      className={`min-h-[34px] px-3 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                        active
                          ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                          : 'border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-[#5B6B62] dark:text-[#98ABA0] hover:text-[#14201A] dark:hover:text-[#ECF3EE]'
                      }`}
                    >
                      <span>{bn ? chip.bn : chip.en}</span>
                      <span className="tabular-nums opacity-80">{chip.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {error && (
              <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626]">
                {error}
              </div>
            )}

            {loading ? (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-36 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] animate-pulse"
                  />
                ))}
              </div>
            ) : visiblePromos.length === 0 ? (
              <div className="text-center py-12 px-4 space-y-2.5">
                <div className="w-14 h-14 rounded-2xl bg-[#EAF4EE] dark:bg-[#162C22] flex items-center justify-center mx-auto">
                  <ShoppingBag className="w-6 h-6 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                </div>
                <p className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                  {promos.length === 0
                    ? bn
                      ? 'এখনো কোনো ক্রস-প্রোমো যোগ করা হয়নি'
                      : 'No cross-promos added yet'
                    : bn
                      ? 'এই ফিল্টারে কোনো প্রোমো নেই'
                      : 'No promos match this filter'}
                </p>
                {listFilter !== 'all' ? (
                  <button
                    type="button"
                    onClick={() => setListFilter('all')}
                    className="min-h-[38px] px-4 rounded-xl bg-[#EAF4EE] dark:bg-[#162C22] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold cursor-pointer"
                  >
                    {bn ? 'সব প্রোমো দেখুন' : 'Show all promos'}
                  </button>
                ) : (
                  canEdit && (
                    <button
                      type="button"
                      onClick={openCreate}
                      className="min-h-[38px] px-4 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold cursor-pointer"
                    >
                      {bn ? 'প্রথম প্রোমো তৈরি করুন' : 'Create First Promo'}
                    </button>
                  )
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
                {visiblePromos.map((p) => {
                  const meta = getPromoMeta(p);
                  const liveNow = isPromoActiveNow(p, config.enabled);
                  const scheduled = isPromoScheduledFuture(p);
                  const expired = isPromoExpired(p);
                  const statusLabel = liveNow
                    ? bn
                      ? 'লাইভ'
                      : 'Live'
                    : scheduled
                      ? bn
                        ? 'শিডিউলড'
                        : 'Scheduled'
                      : expired
                        ? bn
                          ? 'মেয়াদোত্তীর্ণ'
                          : 'Expired'
                        : bn
                          ? 'বন্ধ (OFF)'
                          : 'OFF';
                  const statusCls = liveNow
                    ? 'bg-[#EAF4EE] dark:bg-[#162C22] text-[#0B5D3B] dark:text-[#6EE7B7]'
                    : scheduled
                      ? 'bg-[#EFF6FF] dark:bg-[#172554]/50 text-[#1D4ED8] dark:text-[#93C5FD]'
                      : 'bg-white dark:bg-[#13201A] text-[#5B6B62] dark:text-[#98ABA0] border border-[#E3E9E4] dark:border-[#24372E]';

                  return (
                    <article
                      key={p.id}
                      className="rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5]/65 dark:bg-[#0D1612]/65 p-4 flex flex-col justify-between gap-3.5"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        {p.imageUrl ? (
                          <img
                            src={p.imageUrl}
                            alt={p.title}
                            className="w-16 h-16 rounded-xl object-cover shrink-0 border border-[#E3E9E4] dark:border-[#24372E]"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-[#FDBA74] flex items-center justify-center shrink-0">
                            <Sparkles className="w-6 h-6" />
                          </div>
                        )}

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-extrabold text-[#14201A] dark:text-[#ECF3EE] truncate">
                              #{p.order} · {p.title}
                            </span>
                            <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${statusCls}`}>
                              {statusLabel}
                            </span>
                            {meta.variant !== 'none' && (
                              <span className="rounded-md bg-[#F97316] text-white px-1.5 py-0.5 text-[10px] font-extrabold whitespace-nowrap">
                                {meta.variant}
                              </span>
                            )}
                          </div>

                          {p.subtitle && (
                            <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] line-clamp-2">
                              {p.subtitle}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                            <span className="rounded-md bg-[#FFF7ED] dark:bg-[#2E1E12] text-[#C2410C] dark:text-[#FDBA74] px-2 py-0.5 whitespace-nowrap">
                              {placementLabel(p.placement)}
                            </span>
                            <span className="rounded-md bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62] dark:text-[#98ABA0] px-2 py-0.5 whitespace-nowrap">
                              {audienceLabel(meta.audience)}
                            </span>
                            {meta.hasUtm && (
                              <span className="rounded-md bg-[#EAF4EE] dark:bg-[#162C22] text-[#0B5D3B] dark:text-[#6EE7B7] px-2 py-0.5 whitespace-nowrap">
                                UTM ✓
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums pt-0.5">
                            <span className="inline-flex items-center gap-1 font-semibold">
                              <Eye className="w-3.5 h-3.5" />
                              {p.viewCount.toLocaleString('en-US')} {bn ? 'ভিউ' : 'views'}
                            </span>
                            <span className="inline-flex items-center gap-1 font-semibold text-[#C2410C] dark:text-[#FDBA74]">
                              <MousePointerClick className="w-3.5 h-3.5" />
                              {p.clickCount.toLocaleString('en-US')} {bn ? 'ক্লিক' : 'clicks'} (
                              {computeCtrPercent(p.clickCount, p.viewCount)})
                            </span>
                            {(p.startDate || p.endDate) && (
                              <span className="text-[11px]">
                                {p.startDate || '…'} → {p.endDate || '…'}
                              </span>
                            )}
                          </div>

                          <a
                            href={isSafePromoUrl(p.linkUrl) ? p.linkUrl : '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline inline-flex items-center gap-1 truncate max-w-full"
                          >
                            <span className="truncate">{meta.baseUrl || p.linkUrl}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        </div>
                      </div>

                      {canEdit && (
                        <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-[#E3E9E4] dark:border-[#24372E]">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={p.active}
                            disabled={togglingId === p.id}
                            onClick={() => void handleToggleItem(p)}
                            className={`min-h-[38px] px-3 rounded-xl text-xs font-bold border whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                              p.active
                                ? 'bg-[#EAF4EE] dark:bg-[#1B2C24] border-[#0B5D3B]/35 text-[#0B5D3B] dark:text-[#6EE7B7]'
                                : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62]'
                            }`}
                          >
                            {p.active ? (bn ? 'চালু (ON)' : 'ON') : bn ? 'বন্ধ (OFF)' : 'OFF'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>{bn ? 'এডিট' : 'Edit'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openCloneVariantB(p)}
                            className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#13201A] border border-[#F97316]/40 text-[#C2410C] dark:text-[#FDBA74] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                            <span>
                              {meta.variant === 'B'
                                ? bn
                                  ? 'A কপি'
                                  : 'Clone A'
                                : bn
                                  ? 'B কপি'
                                  : 'Clone B'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            aria-label={bn ? 'মুছুন' : 'Delete'}
                            className="min-h-[38px] px-3 rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ml-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{bn ? 'মুছুন' : 'Delete'}</span>
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <DangerConfirmModal
            open={Boolean(deleteTarget)}
            title={bn ? 'ক্রস-প্রোমো মুছে ফেলবেন?' : 'Delete this promo?'}
            description={
              deleteTarget
                ? bn
                  ? `"${deleteTarget.title}" স্থায়ীভাবে মুছে যাবে।`
                  : `"${deleteTarget.title}" will be permanently deleted.`
                : ''
            }
            confirmWord="DELETE"
            requireReason={false}
            busy={deleting}
            confirmLabel={bn ? 'মুছে ফেলুন' : 'Delete Promo'}
            onCancel={() => setDeleteTarget(null)}
            onConfirm={() => handleConfirmDelete()}
          />
        </>
      )}
    </div>
  );
};
