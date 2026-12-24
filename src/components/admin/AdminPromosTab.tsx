import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Eye,
  ImagePlus,
  Loader2,
  MousePointerClick,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  ShoppingBag,
  Trash2,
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
  compressPromoImageToDataUrl,
  computeCtrPercent,
  isPromoActiveNow,
  isSafePromoUrl,
  type CrossPromoConfig,
  type CrossPromoItem,
  type PromoPlacement,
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
  onOpenModeration?: () => void;
}

interface PromoFormDraft {
  id?: string;
  title: string;
  subtitle: string;
  buttonLabel: string;
  linkUrl: string;
  imageUrl: string;
  active: boolean;
  order: number;
  placement: PromoPlacement;
  startDate: string;
  endDate: string;
}

const EMPTY_DRAFT: PromoFormDraft = {
  title: '',
  subtitle: '',
  buttonLabel: 'ভিজিট করুন',
  linkUrl: '',
  imageUrl: '',
  active: true,
  order: 1,
  placement: 'both',
  startDate: '',
  endDate: '',
};

export const AdminPromosTab: React.FC<AdminPromosTabProps> = ({
  actorEmail,
  adminRole,
  onOpenModeration,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();
  const canEdit = canPerformManagerAdminAction(adminRole);
  const [studioTab, setStudioTab] = useState<'ads' | 'studio'>('ads');

  const [config, setConfig] = useState<CrossPromoConfig>({
    enabled: true,
    updatedByEmail: null,
    updatedAtMs: null,
  });
  const [promos, setPromos] = useState<CrossPromoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [togglingGlobal, setTogglingGlobal] = useState(false);

  // Create / Edit form
  const [draft, setDraft] = useState<PromoFormDraft>(EMPTY_DRAFT);
  const [showForm, setShowForm] = useState(false);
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
          bn ? 'প্রোমো তালিকা লোড করা যায়নি।' : 'Could not load cross-promos.',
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
            : 'Cross-promos enabled globally ✓'
          : bn
            ? 'ক্রস-প্রোমো গ্লোবালি বন্ধ করা হয়েছে।'
            : 'Cross-promos turned OFF globally.',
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
      buttonLabel: bn ? 'ভিজিট করুন' : 'Visit Store',
      order: promos.length + 1,
    });
    setShowForm(true);
  };

  const openEdit = (p: CrossPromoItem) => {
    setFormError(null);
    setDraft({
      id: p.id,
      title: p.title,
      subtitle: p.subtitle,
      buttonLabel: p.buttonLabel,
      linkUrl: p.linkUrl,
      imageUrl: p.imageUrl,
      active: p.active,
      order: p.order,
      placement: p.placement,
      startDate: p.startDate ?? '',
      endDate: p.endDate ?? '',
    });
    setShowForm(true);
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
        bn ? 'ছবি আপলোড ও অপ্টিমাইজ হয়েছে ✓' : 'Image uploaded & optimized ✓',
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
      setFormError(bn ? 'পণ্যের শিরোনাম লিখুন।' : 'Enter a promo title.');
      return;
    }
    if (!isSafePromoUrl(draft.linkUrl)) {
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
        linkUrl: draft.linkUrl,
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
            ? 'প্রোমো আপডেট হয়েছে ✓'
            : 'Promo updated ✓'
          : bn
            ? 'নতুন প্রোমো তৈরি হয়েছে ✓'
            : 'Promo created ✓',
        'success'
      );
      setShowForm(false);
      await loadData();
    } catch (err) {
      setFormError(
        getSafeUiErrorMessage(
          err,
          bn ? 'প্রোমো সংরক্ষণ করা যায়নি।' : 'Could not save promo.',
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
            ? 'প্রোমো বন্ধ করা হয়েছে।'
            : 'Promo turned OFF.',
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
          bn ? 'প্রোমো মুছে ফেলা যায়নি।' : 'Could not delete promo.',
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
    return bn ? 'হোম ও ফিড' : 'Both';
  };

  const totalViews = promos.reduce((sum, p) => sum + p.viewCount, 0);
  const totalClicks = promos.reduce((sum, p) => sum + p.clickCount, 0);
  const activeNowCount = promos.filter((p) =>
    isPromoActiveNow(p, config.enabled)
  ).length;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={bn ? 'ফিড অ্যাড ও পোস্ট স্টুডিও' : 'Feed Ads & Post Studio'}
        subtitle={
          bn
            ? 'স্পন্সরড পণ্য অ্যাড, মেস রিপোর্ট কার্ড, ফিচার্ড মেস, পোল, ঘোষণা ও অফার পরিচালনা করুন'
            : 'Manage sponsored product ads, mess reports, featured messes, polls, announcements & offers'
        }
        actions={
          studioTab === 'ads' ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadData()}
                className="min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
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
                  className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{bn ? 'নতুন অ্যাড' : 'New Ad'}</span>
                </button>
              )}
            </div>
          ) : undefined
        }
      />

      {/* Segmented Switcher: Product Ads vs 8-Type Feed Post & Report Studio */}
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
          {bn ? 'ফিড অ্যাড ও প্রোমো' : 'Product Ads'}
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

      {studioTab === 'studio' ? (
        <AdminFeedStudioPanel
          actorEmail={actorEmail}
          canEdit={canEdit}
          onOpenModeration={onOpenModeration}
        />
      ) : (
        <>
      {/* Global ON/OFF + KPI Strip */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
        <div className="md:col-span-5 rounded-2xl bg-[#063D27] text-white p-4 sm:p-5 flex items-center justify-between gap-4 shadow-soft">
          <div className="min-w-0">
            <div className="text-xs text-white/75 font-semibold">
              {bn ? 'গ্লোবাল প্রোমো সুইচ' : 'Global Promo Switch'}
            </div>
            <div className="text-base font-extrabold mt-0.5">
              {config.enabled
                ? bn
                  ? 'সব জায়গায় চালু আছে'
                  : 'ON — Showing active promos'
                : bn
                  ? 'সম্পূর্ণ বন্ধ (কোনো কার্ড নেই)'
                  : 'OFF — Hidden everywhere'}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={config.enabled}
            disabled={!canEdit || togglingGlobal || loading}
            onClick={() => void handleToggleGlobal()}
            className={`min-h-[42px] px-4 rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer shrink-0 disabled:opacity-50 ${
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

        <div className="md:col-span-7 grid grid-cols-3 gap-3">
          <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 shadow-soft">
            <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
              {bn ? 'সক্রিয় প্রোমো' : 'Active Now'}
            </div>
            <div className="text-2xl font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums mt-1">
              {activeNowCount}
            </div>
          </div>
          <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 shadow-soft">
            <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
              {bn ? 'মোট ভিউ' : 'Total Views'}
            </div>
            <div className="text-2xl font-extrabold text-[#14201A] dark:text-[#ECF3EE] tabular-nums mt-1">
              {totalViews}
            </div>
          </div>
          <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 shadow-soft">
            <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
              {bn ? 'মোট ক্লিক' : 'Total Clicks'}
            </div>
            <div className="text-2xl font-extrabold text-[#F97316] tabular-nums mt-1">
              {totalClicks}
            </div>
          </div>
        </div>
      </div>

      {/* Create / Edit Form + Live Mobile Preview (Two-column on desktop) */}
      {showForm && (
        <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#0B5D3B]/30 shadow-soft p-5 space-y-5">
          <div className="flex items-center justify-between gap-2 border-b border-[#E3E9E4] dark:border-[#24372E] pb-3">
            <h2 className="text-base font-extrabold text-[#14201A] dark:text-[#ECF3EE]">
              {draft.id
                ? bn
                  ? 'প্রোমো সম্পাদনা করুন'
                  : 'Edit Promo'
                : bn
                  ? 'নতুন ক্রস-প্রোমো তৈরি করুন'
                  : 'Create New Cross-Promo'}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              aria-label={bn ? 'বন্ধ করুন' : 'Close'}
              className="w-9 h-9 rounded-lg hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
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

              {/* Owner Image Upload */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                  {bn ? 'পণ্যের ছবি আপলোড (JPG / PNG / WebP)' : 'Product Image Upload (JPG / PNG / WebP)'}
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
                          ? 'প্রসেস হচ্ছে...'
                          : 'Optimizing...'
                        : draft.imageUrl
                          ? bn
                            ? 'ছবি বদলান'
                            : 'Change Image'
                          : bn
                            ? 'ছবি নির্বাচন করুন'
                            : 'Upload Image'}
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
                      {bn ? 'ছবি সরান' : 'Remove image'}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold mb-1">
                    {bn ? 'শিরোনাম *' : 'Title *'}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={draft.title}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, title: e.target.value }))
                    }
                    placeholder={bn ? 'যেমন: KenaX BD — সেরা ডিল' : 'e.g. KenaX BD — Best Deals'}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm focus:outline-none focus:border-[#0B5D3B]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold mb-1">
                    {bn ? 'সাবটাইটেল / সংক্ষিপ্ত বিবরণ' : 'Subtitle'}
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
                        ? 'সংক্ষেপে আপনার পণ্য বা অফারের বিবরণ লিখুন...'
                        : 'Short description of your product or offer...'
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
                    placeholder={bn ? 'ভিজিট করুন' : 'Visit Store'}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm focus:outline-none focus:border-[#0B5D3B]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">
                    {bn ? 'দেখানোর স্থান' : 'Placement'}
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

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold mb-1">
                    {bn ? 'লিংক URL (https://...) *' : 'Link URL (https://...) *'}
                  </label>
                  <input
                    type="url"
                    required
                    value={draft.linkUrl}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, linkUrl: e.target.value }))
                    }
                    placeholder="https://kenaxbd.com"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-mono focus:outline-none focus:border-[#0B5D3B]"
                  />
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

            {/* Live Mobile Card Preview */}
            <div className="lg:col-span-5 space-y-2.5">
              <div className="text-xs font-bold uppercase tracking-wider text-[#5B6B62] dark:text-[#98ABA0]">
                {bn ? 'মোবাইল কার্ড প্রিভিউ' : 'Live Mobile Card Preview'}
              </div>
              <div className="max-w-[360px] rounded-2xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3.5">
                <PromoCardVisual
                  title={draft.title}
                  subtitle={draft.subtitle}
                  buttonLabel={draft.buttonLabel}
                  linkUrl={draft.linkUrl}
                  imageUrl={draft.imageUrl}
                  preview
                  onDismiss={() => {}}
                />
              </div>
              <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                {bn
                  ? 'প্রতি স্ক্রিনে সর্বোচ্চ ১টি প্রোমো কার্ড দেখাবে, ইউজার X চাপলে তাঁর জন্য বন্ধ হবে।'
                  : 'Max 1 card appears per screen; users can dismiss it with X.'}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Promo List */}
      <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
        <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
          {bn ? `সব প্রোমো (${promos.length})` : `All Promos (${promos.length})`}
        </h2>

        {error && (
          <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626]">
            {error}
          </div>
        )}

        {loading ? (
          <div className="space-y-2.5">
            {Array.from({ length: 3 }).map((_, i) => (
              <div
                key={i}
                className="h-24 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] animate-pulse"
              />
            ))}
          </div>
        ) : promos.length === 0 ? (
          <div className="text-center py-10 space-y-2">
            <ShoppingBag className="w-8 h-8 text-[#5B6B62]/50 mx-auto" />
            <p className="text-sm font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
              {bn
                ? 'এখনো কোনো ক্রস-প্রোমো যোগ করা হয়নি। "নতুন প্রোমো" বাটনে চাপুন।'
                : 'No cross-promos yet. Click "New Promo" to create your first one.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
            {promos.map((p) => {
              const liveNow = isPromoActiveNow(p, config.enabled);
              return (
                <div
                  key={p.id}
                  className="rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5]/60 dark:bg-[#0D1612]/60 p-4 flex flex-col justify-between gap-3.5"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    {p.imageUrl ? (
                      <img
                        src={p.imageUrl}
                        alt={p.title}
                        className="w-16 h-16 rounded-xl object-cover shrink-0 border border-[#E3E9E4] dark:border-[#24372E]"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-xl bg-[#063D27] text-[#FDBA74] flex items-center justify-center shrink-0">
                        <ShoppingBag className="w-6 h-6" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                          #{p.order} · {p.title}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                            liveNow
                              ? 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]'
                              : 'bg-white dark:bg-[#13201A] text-[#5B6B62] dark:text-[#98ABA0] border border-[#E3E9E4] dark:border-[#24372E]'
                          }`}
                        >
                          {liveNow
                            ? bn
                              ? 'লাইভ'
                              : 'Live'
                            : p.active
                              ? bn
                                ? 'বিরতি'
                                : 'Paused'
                              : bn
                                ? 'বন্ধ'
                                : 'OFF'}
                        </span>
                        <span className="rounded-md bg-[#FFF7ED] dark:bg-[#2E1E12] text-[#C2410C] dark:text-[#FDBA74] px-2 py-0.5 text-[10px] font-bold whitespace-nowrap">
                          {placementLabel(p.placement)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Eye className="w-3.5 h-3.5" />
                          {p.viewCount} {bn ? 'ভিউ' : 'views'}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MousePointerClick className="w-3.5 h-3.5" />
                          {p.clickCount} {bn ? 'ক্লিক' : 'clicks'} ({computeCtrPercent(p.clickCount, p.viewCount)})
                        </span>
                        {(p.startDate || p.endDate) && (
                          <span>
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
                        <span className="truncate">{p.linkUrl}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    </div>
                  </div>

                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E3E9E4] dark:border-[#24372E]">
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
                        {p.active ? (bn ? 'চালু' : 'ON') : (bn ? 'বন্ধ' : 'OFF')}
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
                        onClick={() => setDeleteTarget(p)}
                        aria-label={bn ? 'মুছুন' : 'Delete'}
                        className="min-h-[38px] px-3 rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ml-auto"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{bn ? 'মুছুন' : 'Delete'}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <DangerConfirmModal
        open={Boolean(deleteTarget)}
        title={bn ? 'প্রোমো মুছে ফেলবেন?' : 'Delete this promo?'}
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
