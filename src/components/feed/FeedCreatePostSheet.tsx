import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Building2,
  Globe,
  ImagePlus,
  Lightbulb,
  Loader2,
  Lock,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import {
  FEED_CONSTRAINTS,
  validateFeedPostInput,
  type FeedAuthorRole,
  type FeedMessReportMeta,
  type FeedPost,
  type FeedPostAudience,
  type FeedPostType,
} from '../../lib/feedEngine';
import { createFeedPost, updateFeedPost } from '../../lib/feedService';
import { compressToLetPhoto, type ToLetPreferredType } from '../../lib/toLetEngine';

export interface FeedCreatePostSheetProps {
  initialType?: FeedPostType;
  openPhotoPickerOnMount?: boolean;
  editingPost?: FeedPost | null;
  authorUid: string;
  authorName: string;
  authorPhotoURL?: string | null;
  authorRole: FeedAuthorRole;
  isActiveManager: boolean;
  isPlatformAdmin: boolean;
  activeMessId?: string | null;
  activeMessName?: string | null;
  defaultArea?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
  onOpenToLetComposer?: () => void;
}

const PERFORMANCE_LABELS_BN = ['চমৎকার', 'ভালো', 'মধ্যম', 'সতর্কতা', 'দুর্বল'];
const PERFORMANCE_LABELS_EN = ['Excellent', 'Good', 'Average', 'Needs Care', 'Poor'];

export const FeedCreatePostSheet: React.FC<FeedCreatePostSheetProps> = ({
  initialType = 'general',
  openPhotoPickerOnMount = false,
  editingPost = null,
  authorUid,
  authorName,
  authorPhotoURL = null,
  authorRole,
  isActiveManager,
  isPlatformAdmin,
  activeMessId = null,
  activeMessName = null,
  defaultArea = '',
  onClose,
  onSaved,
  onOpenToLetComposer,
}) => {
  const { lang, bi } = usePreferences();
  const bn = lang !== 'en';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const canPostTips = isActiveManager || isPlatformAdmin;
  const canPostReport = isPlatformAdmin;

  const resolveInitialType = (): FeedPostType => {
    if (editingPost) return editingPost.type;
    if (initialType === 'mess_report' && !canPostReport) return 'general';
    if (initialType === 'tips' && !canPostTips) return 'general';
    return initialType;
  };

  const [postType, setPostType] = useState<FeedPostType>(resolveInitialType);
  const [audience, setAudience] = useState<FeedPostAudience>(
    editingPost?.audience ?? 'public'
  );
  const [area, setArea] = useState(editingPost?.area ?? defaultArea ?? '');
  const [title, setTitle] = useState(editingPost?.title ?? '');
  const [body, setBody] = useState(editingPost?.body ?? '');
  const [photos, setPhotos] = useState<string[]>(editingPost?.photos ?? []);
  const [budgetMin, setBudgetMin] = useState(
    editingPost?.budgetMin != null ? String(editingPost.budgetMin) : ''
  );
  const [budgetMax, setBudgetMax] = useState(
    editingPost?.budgetMax != null ? String(editingPost.budgetMax) : ''
  );
  const [moveInDate, setMoveInDate] = useState(editingPost?.moveInDate ?? '');
  const [preferredType, setPreferredType] = useState<ToLetPreferredType>(
    editingPost?.preferredMemberType ?? 'all'
  );

  // Admin Mess Report fields
  const [reportMessName, setReportMessName] = useState(
    editingPost?.reportMeta?.messName ?? ''
  );
  const [reportMessCode, setReportMessCode] = useState(
    editingPost?.reportMeta?.messNumber ?? ''
  );
  const [reportPeriod, setReportPeriod] = useState(
    editingPost?.reportMeta?.area ?? ''
  );
  const [reportProgress, setReportProgress] = useState<number>(
    editingPost?.reportMeta?.progressPct ?? 75
  );
  const [reportPerfLabel, setReportPerfLabel] = useState(
    editingPost?.reportMeta?.perfLabel ?? (bn ? 'ভালো' : 'Good')
  );
  const [reportGood, setReportGood] = useState(
    editingPost?.reportMeta?.goodPoints ?? ''
  );
  const [reportBad, setReportBad] = useState(editingPost?.reportMeta?.badPoints ?? '');

  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (openPhotoPickerOnMount && !editingPost) {
      const t = window.setTimeout(() => {
        fileInputRef.current?.click();
      }, 150);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [openPhotoPickerOnMount, editingPost]);

  const handlePhotoFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    const slotsLeft = Math.max(0, 4 - photos.length);
    if (slotsLeft === 0) {
      setError(bi('সর্বোচ্চ ৪টি ছবি যোগ করা যাবে।', 'Maximum 4 photos allowed.'));
      return;
    }
    setUploadingPhoto(true);
    setError('');
    try {
      const next: string[] = [];
      for (const file of files.slice(0, slotsLeft)) {
        const dataUrl = await compressToLetPhoto(file);
        next.push(dataUrl);
      }
      setPhotos((prev) => [...prev, ...next].slice(0, 4));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : bi('ছবি প্রসেস করা যায়নি।', 'Could not process photo.')
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const effectiveArea = area.trim() || (postType === 'general' ? 'বাংলাদেশ' : '');
    let effectiveTitle = title.trim();
    let effectiveBody = body.trim();
    let reportMeta: FeedMessReportMeta | null = null;

    if (postType === 'mess_report') {
      if (!canPostReport) {
        setError(bi('শুধুমাত্র অ্যাডমিন মেস রিপোর্ট পোস্ট করতে পারবেন।', 'Only admins can post mess reports.'));
        return;
      }
      if (!reportMessName.trim()) {
        setError(bi('মেসের নাম লিখুন।', 'Enter the mess name.'));
        return;
      }
      reportMeta = {
        messName: reportMessName.trim().slice(0, 100),
        messNumber: reportMessCode.trim().slice(0, 40) || undefined,
        area: (reportPeriod.trim() || effectiveArea).slice(0, 80) || undefined,
        progressPct: Math.max(0, Math.min(100, Math.round(reportProgress))),
        perfLabel: reportPerfLabel.trim() || (bn ? 'ভালো' : 'Good'),
        goodPoints: reportGood.trim().slice(0, 400),
        badPoints: reportBad.trim().slice(0, 400),
      };
      if (!effectiveTitle) {
        effectiveTitle = `${reportMeta.messName}${
          reportMeta.messNumber ? ` (${reportMeta.messNumber})` : ''
        } — ${bi('মেস রিপোর্ট', 'Mess Report')}`;
      }
      if (!effectiveBody) {
        effectiveBody = `${bi('অগ্রগতি', 'Progress')}: ${reportMeta.progressPct}% · ${reportMeta.perfLabel}`;
      }
    } else if (postType === 'general') {
      if (!effectiveBody && photos.length === 0) {
        setError(bi('কিছু লিখুন অথবা ছবি যোগ করুন।', 'Write something or add a photo.'));
        return;
      }
      if (!effectiveBody) {
        effectiveBody = effectiveTitle || bi('নতুন ছবি শেয়ার করা হয়েছে', 'Shared a photo');
      }
      if (!effectiveTitle) {
        effectiveTitle = effectiveBody.slice(0, 60);
      }
      if (effectiveTitle.length < 2) {
        effectiveTitle = bi('পোস্ট', 'Post');
      }
    }

    const parsedMin = budgetMin.trim() ? Number(budgetMin) : null;
    const parsedMax = budgetMax.trim() ? Number(budgetMax) : null;

    if (postType === 'looking' || postType === 'tips') {
      const validationErr = validateFeedPostInput(
        {
          type: postType,
          area: effectiveArea,
          title: effectiveTitle,
          body: effectiveBody,
          budgetMin: parsedMin,
          budgetMax: parsedMax,
          moveInDate: moveInDate.trim() || null,
        },
        lang
      );
      if (validationErr) {
        setError(validationErr);
        return;
      }
    }

    setSaving(true);
    try {
      if (editingPost) {
        await updateFeedPost({
          postId: editingPost.id,
          type: editingPost.type,
          area: effectiveArea || 'বাংলাদেশ',
          title: effectiveTitle,
          body: effectiveBody,
          photos,
          audience,
          budgetMin: parsedMin,
          budgetMax: parsedMax,
          moveInDate: moveInDate.trim() || null,
          preferredMemberType: preferredType,
          reportMeta,
        });
        onSaved(bi('পোস্ট আপডেট হয়েছে।', 'Post updated.'));
      } else {
        await createFeedPost({
          type: postType,
          authorUid,
          authorName,
          authorPhotoURL,
          authorRole:
            postType === 'mess_report'
              ? 'admin'
              : postType === 'tips'
              ? isPlatformAdmin
                ? 'admin'
                : 'manager'
              : authorRole,
          authorMessId:
            postType === 'tips'
              ? activeMessId ?? null
              : postType === 'mess_report'
              ? null
              : null,
          authorMessName:
            postType === 'tips'
              ? activeMessName ?? null
              : postType === 'mess_report'
              ? reportMeta?.messName ?? null
              : null,
          area: effectiveArea || 'বাংলাদেশ',
          title: effectiveTitle,
          body: effectiveBody,
          photos,
          audience,
          budgetMin: parsedMin,
          budgetMax: parsedMax,
          moveInDate: moveInDate.trim() || null,
          preferredMemberType: preferredType,
          reportMeta,
        });
        onSaved(bi('আপনার পোস্ট প্রকাশ হয়েছে!', 'Your post is live!'));
      }
      onClose();
    } catch (err) {
      console.error('FeedCreatePostSheet save error:', err);
      setError(
        err instanceof Error
          ? err.message
          : bi('পোস্ট প্রকাশ করা যায়নি। আবার চেষ্টা করুন।', 'Could not publish post. Please try again.')
      );
    } finally {
      setSaving(false);
    }
  };

  const initial = (authorName || 'U').trim().slice(0, 1).toUpperCase();
  const perfLabels = bn ? PERFORMANCE_LABELS_BN : PERFORMANCE_LABELS_EN;

  const typeTabs: Array<{
    key: FeedPostType | 'tolet';
    label: string;
    icon: React.ReactNode;
    visible: boolean;
  }> = [
    {
      key: 'general',
      label: bi('পোস্ট', 'Post'),
      icon: <Sparkles className="w-3.5 h-3.5 shrink-0" />,
      visible: true,
    },
    {
      key: 'looking',
      label: bi('সিট চাই', 'Seat needed'),
      icon: <Search className="w-3.5 h-3.5 shrink-0" />,
      visible: true,
    },
    {
      key: 'tolet',
      label: bi('সিট খালি', 'Seat vacant'),
      icon: <Building2 className="w-3.5 h-3.5 shrink-0" />,
      visible: !editingPost && isActiveManager && Boolean(onOpenToLetComposer),
    },
    {
      key: 'tips',
      label: bi('টিপস', 'Tips'),
      icon: <Lightbulb className="w-3.5 h-3.5 shrink-0" />,
      visible: canPostTips,
    },
    {
      key: 'mess_report',
      label: bi('মেস রিপোর্ট', 'Mess report'),
      icon: <BarChart3 className="w-3.5 h-3.5 shrink-0" />,
      visible: canPostReport,
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={editingPost ? bi('পোস্ট এডিট করুন', 'Edit post') : bi('নতুন পোস্ট তৈরি করুন', 'Create post')}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/55 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[540px] max-h-[92vh] rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-2xl flex flex-col overflow-hidden pb-safe sm:pb-0"
      >
        {/* Modal Header */}
        <div className="px-4 py-3 border-b border-[#E3E9E4] dark:border-[#2A3830] flex items-center justify-between gap-3 shrink-0">
          <h2 className="text-base font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
            {editingPost
              ? bi('পোস্ট এডিট করুন', 'Edit post')
              : bi('পোস্ট তৈরি করুন', 'Create post')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={bi('বন্ধ করুন', 'Close')}
            className="w-10 h-10 rounded-full bg-[#F2F4F2] dark:bg-[#223029] hover:bg-[#E3E9E4] dark:hover:bg-[#2D3E35] text-[#14201A] dark:text-[#EDF3EF] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Form */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3.5">
          {/* Author + Audience Row */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {authorPhotoURL ? (
                <img
                  src={authorPhotoURL}
                  alt={authorName}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-full object-cover border border-[#E3E9E4] dark:border-[#2A3830] shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-[#0B5D3B] text-white font-bold text-sm flex items-center justify-center shrink-0">
                  {initial}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#14201A] dark:text-[#EDF3EF] truncate">
                  {authorName}
                </p>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      setAudience((prev) => (prev === 'public' ? 'mess_only' : 'public'))
                    }
                    className="inline-flex items-center gap-1 rounded-md bg-[#F2F4F2] dark:bg-[#223029] hover:bg-[#E3E9E4] dark:hover:bg-[#2D3E35] px-2 py-0.5 text-[11px] font-semibold text-[#14201A] dark:text-[#EDF3EF] cursor-pointer"
                  >
                    {audience === 'public' ? (
                      <Globe className="w-3 h-3 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    ) : (
                      <Users className="w-3 h-3 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    )}
                    <span>
                      {audience === 'public'
                        ? bi('সবার জন্য', 'Public')
                        : bi('শুধু মেস', 'Mess only')}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Type Selector Tabs */}
          {!editingPost && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {typeTabs
                .filter((t) => t.visible)
                .map((tab) => {
                  const active = tab.key === postType;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => {
                        if (tab.key === 'tolet') {
                          onClose();
                          onOpenToLetComposer?.();
                          return;
                        }
                        setPostType(tab.key);
                        setError('');
                      }}
                      className={`shrink-0 min-h-[38px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0B5D3B] text-white'
                          : 'bg-[#F2F4F2] dark:bg-[#223029] text-[#405248] dark:text-[#B9C8BF] hover:bg-[#E3E9E4] dark:hover:bg-[#2D3E35]'
                      }`}
                    >
                      {tab.icon}
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
            </div>
          )}

          {/* Privacy Note for Looking Posts */}
          {postType === 'looking' && (
            <div className="rounded-xl bg-[#EAF4EE] dark:bg-[#143023] border border-[#0B5D3B]/20 px-3 py-2 text-[11px] text-[#0B5D3B] dark:text-[#A7F3D0] flex items-start gap-2">
              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                {bi(
                  'আপনার বর্তমান মেসের নাম বা ম্যানেজারকে কোনো নোটিফিকেশন পাঠানো হবে না।',
                  'Your current mess name is never shown and your manager is not notified.'
                )}
              </span>
            </div>
          )}

          {/* Admin Mess Report Fields */}
          {postType === 'mess_report' && (
            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] p-3.5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-[#405248] dark:text-[#A7B8AE] mb-1">
                    {bi('মেসের নাম *', 'Mess name *')}
                  </label>
                  <input
                    type="text"
                    value={reportMessName}
                    onChange={(e) => setReportMessName(e.target.value)}
                    placeholder={bi('যেমন: সবুজ মেস', 'e.g. Green Mess')}
                    maxLength={100}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-sm text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#405248] dark:text-[#A7B8AE] mb-1">
                    {bi('মেস নম্বর / কোড', 'Mess number / code')}
                  </label>
                  <input
                    type="text"
                    value={reportMessCode}
                    onChange={(e) => setReportMessCode(e.target.value)}
                    placeholder="MF-104"
                    maxLength={40}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-sm text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-[#405248] dark:text-[#A7B8AE] mb-1">
                    {bi(`অগ্রগতি: ${reportProgress}%`, `Progress: ${reportProgress}%`)}
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={reportProgress}
                    onChange={(e) => setReportProgress(Number(e.target.value))}
                    className="w-full accent-[#0B5D3B] cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#405248] dark:text-[#A7B8AE] mb-1">
                    {bi('মাস / সময়কাল', 'Period label')}
                  </label>
                  <input
                    type="text"
                    value={reportPeriod}
                    onChange={(e) => setReportPeriod(e.target.value)}
                    placeholder={bi('ডিসেম্বর ২০২৬', 'Dec 2026')}
                    maxLength={40}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-sm text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#405248] dark:text-[#A7B8AE] mb-1">
                  {bi('পারফরম্যান্স মূল্যায়ন', 'Performance rating')}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {perfLabels.map((lbl) => (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => setReportPerfLabel(lbl)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                        reportPerfLabel === lbl
                          ? 'bg-[#0B5D3B] text-white'
                          : 'bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-[#405248] dark:text-[#B9C8BF]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] mb-1">
                    {bi('ভালো দিকসমূহ', 'Good points')}
                  </label>
                  <textarea
                    rows={2}
                    value={reportGood}
                    onChange={(e) => setReportGood(e.target.value)}
                    placeholder={bi('সময়মতো বাজার, পরিষ্কার হিসাব…', 'On-time bazar, clear accounts…')}
                    maxLength={400}
                    className="w-full p-2.5 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-xs text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#C2410C] dark:text-[#FDBA74] mb-1">
                    {bi('উন্নতির প্রয়োজন / দুর্বল দিক', 'Needs work / weak points')}
                  </label>
                  <textarea
                    rows={2}
                    value={reportBad}
                    onChange={(e) => setReportBad(e.target.value)}
                    placeholder={bi('দেরিতে জমা, ডিউটি মিস…', 'Late deposits, missed duties…')}
                    maxLength={400}
                    className="w-full p-2.5 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-xs text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Optional Title for looking/tips/report */}
          {postType !== 'general' && (
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                postType === 'looking'
                  ? bi('শিরোনাম (যেমন: মিরপুর ১০-এ সিঙ্গেল সিট চাই)', 'Title (e.g. Single seat needed in Mirpur 10)')
                  : postType === 'tips'
                  ? bi('টিপস বা নোটিশের শিরোনাম', 'Tip or notice title')
                  : bi('রিপোর্টের শিরোনাম (ঐচ্ছিক)', 'Report title (optional)')
              }
              maxLength={FEED_CONSTRAINTS.TITLE_MAX}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] text-sm font-semibold text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
            />
          )}

          {/* Main Body Composer */}
          <textarea
            rows={postType === 'general' ? 4 : 3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={FEED_CONSTRAINTS.BODY_MAX}
            placeholder={
              postType === 'general'
                ? bi(`${authorName.split(' ')[0]}, আপনার মনে কী আছে?`, `What's on your mind, ${authorName.split(' ')[0]}?`)
                : postType === 'looking'
                ? bi('আপনার চাহিদা, সুবিধাজনক সময় ও পরিবেশ লিখুন…', 'Describe your preferences and move-in details…')
                : postType === 'tips'
                ? bi('মেস পরিচালনার অভিজ্ঞতা বা টিপস লিখুন…', 'Share mess management tips or guidance…')
                : bi('অতিরিক্ত মন্তব্য (ঐচ্ছিক)…', 'Additional summary note (optional)…')
            }
            className="w-full p-3 rounded-xl bg-transparent border border-transparent focus:bg-[#F7F8F5]/70 dark:focus:bg-[#101814]/70 focus:border-[#E3E9E4] dark:focus:border-[#2A3830] text-[15px] leading-relaxed text-[#14201A] dark:text-[#EDF3EF] placeholder:text-[#788880] focus:outline-none resize-none"
          />

          {/* Photos Preview Grid */}
          {photos.length > 0 && (
            <div className={`grid gap-2 ${photos.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
              {photos.map((url, idx) => (
                <div
                  key={`${idx}-${url.slice(-12)}`}
                  className="relative rounded-xl overflow-hidden bg-[#F2F4F2] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830]"
                >
                  <img
                    src={url}
                    alt=""
                    className={`w-full object-cover ${photos.length === 1 ? 'max-h-64' : 'h-36'}`}
                  />
                  <button
                    type="button"
                    onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label={bi('ছবি সরান', 'Remove photo')}
                    className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/65 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Area & Seat-Needed Meta */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={area}
              onChange={(e) => setArea(e.target.value)}
              maxLength={FEED_CONSTRAINTS.AREA_MAX}
              placeholder={
                postType === 'general'
                  ? bi('এলাকা (ঐচ্ছিক, যেমন: ধানমন্ডি)', 'Area (optional, e.g. Dhanmondi)')
                  : bi('এলাকা * (যেমন: মিরপুর ১০)', 'Area * (e.g. Mirpur 10)')
              }
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] text-sm text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
            />

            {postType === 'looking' && (
              <select
                value={preferredType}
                onChange={(e) => setPreferredType(e.target.value as ToLetPreferredType)}
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] text-sm text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
              >
                <option value="all">{bi('যেকোনো (ছাত্র / চাকরিজীবী)', 'Any (Student / Working)')}</option>
                <option value="student">{bi('ছাত্র', 'Student')}</option>
                <option value="working">{bi('চাকরিজীবী', 'Working')}</option>
              </select>
            )}
          </div>

          {postType === 'looking' && (
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={budgetMin}
                onChange={(e) => setBudgetMin(e.target.value)}
                placeholder={bi('সর্বনিম্ন ৳', 'Min ৳')}
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] text-sm text-[#14201A] dark:text-[#EDF3EF] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
              />
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={budgetMax}
                onChange={(e) => setBudgetMax(e.target.value)}
                placeholder={bi('সর্বোচ্চ ৳', 'Max ৳')}
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] text-sm text-[#14201A] dark:text-[#EDF3EF] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
              />
              <input
                type="date"
                value={moveInDate}
                onChange={(e) => setMoveInDate(e.target.value)}
                aria-label={bi('ওঠার তারিখ', 'Move-in date')}
                className="w-full min-h-[42px] px-2.5 rounded-xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] text-xs text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
              />
            </div>
          )}

          {/* Add to your post toolbar */}
          <div className="rounded-xl border border-[#E3E9E4] dark:border-[#2A3830] px-3 py-2 flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#405248] dark:text-[#B9C8BF]">
              {bi('পোস্টে যোগ করুন', 'Add to your post')}
            </span>
            <div className="flex items-center gap-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handlePhotoFiles}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingPhoto || photos.length >= 4}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[38px] px-3 rounded-lg hover:bg-[#EAF4EE] dark:hover:bg-[#1C3529] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {uploadingPhoto ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ImagePlus className="w-4 h-4" />
                )}
                <span>{bi(`ছবি (${photos.length}/4)`, `Photo (${photos.length}/4)`)}</span>
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#311618] border border-[#DC2626]/25 px-3 py-2 text-xs font-semibold text-[#B91C1C] dark:text-[#FCA5A5] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={saving || uploadingPhoto}
            className="w-full min-h-[46px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] disabled:opacity-60 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {editingPost
                ? bi('আপডেট সংরক্ষণ করুন', 'Save changes')
                : bi('পোস্ট করুন', 'Post')}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};
