import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Building2,
  Check,
  ChevronDown,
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
import {
  TOLET_AREAS,
  TOLET_FACILITIES,
  compressToLetPhoto,
  validateToLetForm,
  type ToLetFacility,
  type ToLetPreferredType,
  type ToLetType,
} from '../../lib/toLetEngine';
import { createToLetPost } from '../../lib/toLetService';

export type ComposerTabType = FeedPostType | 'tolet';

export interface FeedCreatePostSheetProps {
  initialType?: ComposerTabType;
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
}) => {
  const { lang, bi } = usePreferences();
  const bn = lang !== 'en';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audienceMenuRef = useRef<HTMLDivElement | null>(null);

  const canPostTips = isActiveManager || isPlatformAdmin;
  const canPostReport = isPlatformAdmin;
  const canPostSeatVacant = Boolean(isActiveManager && activeMessId);

  const resolveInitialType = (): ComposerTabType => {
    if (editingPost) return editingPost.type;
    if (initialType === 'mess_report' && !canPostReport) return 'general';
    if (initialType === 'tips' && !canPostTips) return 'general';
    if (initialType === 'tolet' && !canPostSeatVacant) return 'general';
    return initialType;
  };

  const [postType, setPostType] = useState<ComposerTabType>(resolveInitialType);
  const [audience, setAudience] = useState<FeedPostAudience>(
    editingPost?.audience ?? 'public'
  );
  const [audienceMenuOpen, setAudienceMenuOpen] = useState(false);

  // Shared / general / looking / tips fields (no wrong prefilled defaults)
  const [area, setArea] = useState(editingPost?.area ?? '');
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

  // Inline Seat-Vacant (tolet) fields — NO prefilled wrong defaults
  const [seatType, setSeatType] = useState<ToLetType>('seat');
  const [seatArea, setSeatArea] = useState(defaultArea || '');
  const [seatRent, setSeatRent] = useState('');
  const [seatAdvance, setSeatAdvance] = useState('');
  const [seatAvailableFrom, setSeatAvailableFrom] = useState('');
  const [seatTotal, setSeatTotal] = useState('');
  const [seatRemaining, setSeatRemaining] = useState('');
  const [seatFacilities, setSeatFacilities] = useState<ToLetFacility[]>([]);
  const [seatPreferred, setSeatPreferred] = useState<ToLetPreferredType>('all');
  const [seatExactAddress, setSeatExactAddress] = useState('');
  const [seatPhone, setSeatPhone] = useState('');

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

  useEffect(() => {
    if (!audienceMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (audienceMenuRef.current && !audienceMenuRef.current.contains(e.target as Node)) {
        setAudienceMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [audienceMenuOpen]);

  const toggleFacility = (id: ToLetFacility) => {
    setSeatFacilities((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(0, 8)
    );
  };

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

  // Compute live form validity so Publish stays disabled until truly valid
  const isPublishReady = useMemo(() => {
    if (saving || uploadingPhoto) return false;

    if (postType === 'tolet') {
      if (!canPostSeatVacant) return false;
      const rentNum = seatRent.trim() ? Number(seatRent) : NaN;
      const advNum = seatAdvance.trim() ? Number(seatAdvance) : 0;
      const totalNum = seatTotal.trim() ? Number(seatTotal) : NaN;
      const remNum = seatRemaining.trim() ? Number(seatRemaining) : NaN;
      const err = validateToLetForm(
        {
          type: seatType,
          area: seatArea,
          monthlyRent: rentNum,
          advance: advNum,
          availableFrom: seatAvailableFrom,
          facilities: seatFacilities,
          preferredMemberType: seatPreferred,
          description: body,
          photos,
          seatsTotal: totalNum,
          seatsRemaining: remNum,
          exactAddress: seatExactAddress,
          phone: seatPhone,
        },
        lang
      );
      return err === null && remNum >= 1;
    }

    if (postType === 'general') {
      return Boolean(body.trim().length > 0 || photos.length > 0);
    }

    if (postType === 'mess_report') {
      return Boolean(canPostReport && reportMessName.trim().length >= 2);
    }

    // looking / tips
    const parsedMin = budgetMin.trim() ? Number(budgetMin) : null;
    const parsedMax = budgetMax.trim() ? Number(budgetMax) : null;
    const vErr = validateFeedPostInput(
      {
        type: postType,
        area: area.trim(),
        title: title.trim(),
        body: body.trim(),
        budgetMin: parsedMin,
        budgetMax: parsedMax,
        moveInDate: moveInDate.trim() || null,
      },
      lang
    );
    return vErr === null;
  }, [
    saving,
    uploadingPhoto,
    postType,
    canPostSeatVacant,
    canPostReport,
    seatType,
    seatArea,
    seatRent,
    seatAdvance,
    seatAvailableFrom,
    seatFacilities,
    seatPreferred,
    seatTotal,
    seatRemaining,
    seatExactAddress,
    seatPhone,
    body,
    photos,
    reportMessName,
    area,
    title,
    budgetMin,
    budgetMax,
    moveInDate,
    lang,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    // === Seat-Vacant (To-Let) inside same sheet — strictly manager-only ===
    if (postType === 'tolet') {
      if (!canPostSeatVacant || !activeMessId || !activeMessName) {
        setError(
          bi(
            'শুধুমাত্র সক্রিয় মেস ম্যানেজার সিট খালি পোস্ট করতে পারবেন।',
            'Only an active mess manager can publish seat-vacant posts.'
          )
        );
        return;
      }

      const formPayload = {
        type: seatType,
        area: seatArea.trim(),
        monthlyRent: seatRent.trim() ? Number(seatRent) : NaN,
        advance: seatAdvance.trim() ? Number(seatAdvance) : 0,
        availableFrom: seatAvailableFrom.trim(),
        facilities: seatFacilities,
        preferredMemberType: seatPreferred,
        description: body.trim(),
        photos,
        seatsTotal: seatTotal.trim() ? Number(seatTotal) : NaN,
        seatsRemaining: seatRemaining.trim() ? Number(seatRemaining) : NaN,
        exactAddress: seatExactAddress.trim(),
        phone: seatPhone.trim(),
      };
      const validationErr = validateToLetForm(formPayload, lang);
      if (validationErr) {
        setError(validationErr);
        return;
      }
      if (formPayload.seatsRemaining < 1) {
        setError(bi('কমপক্ষে ১টি খালি সিট থাকতে হবে।', 'At least 1 open seat is required.'));
        return;
      }

      setSaving(true);
      try {
        await createToLetPost({
          messId: activeMessId,
          messName: activeMessName,
          ownerUid: authorUid,
          form: formPayload,
          publishNow: true,
        });
        onSaved(bi('সিট খালি পোস্ট প্রকাশ হয়েছে!', 'Seat-vacant post published!'));
        onClose();
      } catch (err) {
        console.error('Inline createToLetPost error:', err);
        setError(
          err instanceof Error
            ? err.message
            : bi('সিট পোস্ট প্রকাশ করা যায়নি।', 'Could not publish seat post.')
        );
      } finally {
        setSaving(false);
      }
      return;
    }

    const effectiveArea = area.trim() || (postType === 'general' ? 'বাংলাদেশ' : '');
    let effectiveTitle = title.trim();
    let effectiveBody = body.trim();
    let reportMeta: FeedMessReportMeta | null = null;

    if (postType === 'mess_report') {
      if (!canPostReport) {
        setError(
          bi(
            'শুধুমাত্র অ্যাডমিন মেস রিপোর্ট পোস্ট করতে পারবেন।',
            'Only admins can post mess reports.'
          )
        );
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
          reportMeta: reportMeta ?? editingPost.reportMeta ?? null,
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
          authorMessId: postType === 'tips' ? activeMessId ?? null : null,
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
          : bi(
              'পোস্ট প্রকাশ করা যায়নি। আবার চেষ্টা করুন।',
              'Could not publish post. Please try again.'
            )
      );
    } finally {
      setSaving(false);
    }
  };

  const initial = (authorName || 'U').trim().slice(0, 1).toUpperCase();
  const perfLabels = bn ? PERFORMANCE_LABELS_BN : PERFORMANCE_LABELS_EN;

  const typeTabs: Array<{
    key: ComposerTabType;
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
      visible: !editingPost && canPostSeatVacant,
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

  const audienceOptions: Array<{
    id: FeedPostAudience;
    title: string;
    desc: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'public',
      title: bi('সবার জন্য', 'Public'),
      desc: bi('মেসফ্যামিলির সবাই এই পোস্ট দেখতে পারবে।', 'Everyone on MessFamily can see this post.'),
      icon: <Globe className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />,
    },
    {
      id: 'mess_only',
      title: bi('শুধু মেস', 'Mess only'),
      desc: bi('শুধুমাত্র সক্রিয় মেস সদস্যদের জন্য দৃশ্যমান।', 'Visible only to active mess members.'),
      icon: <Users className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />,
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        editingPost ? bi('পোস্ট এডিট করুন', 'Edit post') : bi('নতুন পোস্ট তৈরি করুন', 'Create post')
      }
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/55 p-0 sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full h-[94dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-[560px] rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-2xl flex flex-col overflow-hidden"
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

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5 space-y-3.5">
          {/* Author + Audience Popover Menu */}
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
                  {postType === 'tolet' && activeMessName ? activeMessName : authorName}
                </p>

                {postType !== 'tolet' ? (
                  <div className="relative mt-0.5" ref={audienceMenuRef}>
                    <button
                      type="button"
                      onClick={() => setAudienceMenuOpen((prev) => !prev)}
                      aria-haspopup="menu"
                      aria-expanded={audienceMenuOpen}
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
                      <ChevronDown className="w-3 h-3 opacity-70" />
                    </button>

                    {audienceMenuOpen && (
                      <div
                        role="menu"
                        className="absolute left-0 top-7 z-40 w-64 rounded-xl bg-white dark:bg-[#1E2A23] border border-[#E3E9E4] dark:border-[#2E3F35] shadow-xl p-1.5 space-y-1"
                      >
                        {audienceOptions.map((opt) => {
                          const selected = audience === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="menuitemradio"
                              aria-checked={selected}
                              onClick={() => {
                                setAudience(opt.id);
                                setAudienceMenuOpen(false);
                              }}
                              className={`w-full text-left px-2.5 py-2 rounded-lg flex items-start gap-2.5 cursor-pointer transition-colors ${
                                selected
                                  ? 'bg-[#EAF4EE] dark:bg-[#173025]'
                                  : 'hover:bg-[#F2F4F2] dark:hover:bg-[#27362E]'
                              }`}
                            >
                              <div className="mt-0.5">{opt.icon}</div>
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-bold text-[#14201A] dark:text-[#EDF3EF]">
                                  {opt.title}
                                </p>
                                <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] leading-snug">
                                  {opt.desc}
                                </p>
                              </div>
                              {selected && (
                                <Check className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0 mt-0.5" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-[11px] font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1 mt-0.5">
                    <Globe className="w-3 h-3" />
                    <span>{bi('পাবলিক সিট খালি পোস্ট', 'Public seat-vacant listing')}</span>
                  </p>
                )}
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

          {/* === INLINE SEAT-VACANT (TO-LET) FORM — Manager Only, No Wrong Prefilled Defaults === */}
          {postType === 'tolet' && (
            <div className="rounded-2xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] p-3.5 space-y-3">
              {/* Seat or Room toggle */}
              <div className="grid grid-cols-2 gap-2">
                {(['seat', 'room'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setSeatType(t)}
                    className={`min-h-[40px] rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      seatType === t
                        ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                        : 'bg-white dark:bg-[#17211C] text-[#405248] dark:text-[#B9C8BF] border-[#E3E9E4] dark:border-[#2A3830]'
                    }`}
                  >
                    {t === 'seat' ? bi('সিট খালি', 'Seat') : bi('রুম খালি', 'Room')}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-[#405248] dark:text-[#A7B8AE] mb-1">
                    {bi('এলাকা *', 'Area *')}
                  </label>
                  <input
                    type="text"
                    list="mf-tolet-areas"
                    value={seatArea}
                    onChange={(e) => setSeatArea(e.target.value)}
                    placeholder={bi('এলাকা লিখুন (যেমন: মিরপুর)', 'Enter area (e.g. Mirpur)')}
                    maxLength={80}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-sm text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                  />
                  <datalist id="mf-tolet-areas">
                    {TOLET_AREAS.map((a) => (
                      <option key={a} value={a} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-[#405248] dark:text-[#A7B8AE] mb-1">
                    {bi('কাদের জন্য', 'Preferred member')}
                  </label>
                  <select
                    value={seatPreferred}
                    onChange={(e) => setSeatPreferred(e.target.value as ToLetPreferredType)}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-sm text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                  >
                    <option value="all">{bi('যেকোনো (ছাত্র / চাকরিজীবী)', 'Any')}</option>
                    <option value="student">{bi('ছাত্র', 'Student')}</option>
                    <option value="working">{bi('চাকরিজীবী', 'Working')}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-[#405248] dark:text-[#A7B8AE] mb-1">
                    {bi('মাসিক ভাড়া ৳ *', 'Rent ৳ *')}
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={seatRent}
                    onChange={(e) => setSeatRent(e.target.value)}
                    placeholder="3500"
                    className="w-full min-h-[42px] px-2.5 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-sm tabular-nums text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#405248] dark:text-[#A7B8AE] mb-1">
                    {bi('অগ্রিম ৳', 'Advance ৳')}
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={seatAdvance}
                    onChange={(e) => setSeatAdvance(e.target.value)}
                    placeholder="0"
                    className="w-full min-h-[42px] px-2.5 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-sm tabular-nums text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#405248] dark:text-[#A7B8AE] mb-1">
                    {bi('মোট সিট *', 'Total *')}
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={20}
                    value={seatTotal}
                    onChange={(e) => setSeatTotal(e.target.value)}
                    placeholder="1"
                    className="w-full min-h-[42px] px-2.5 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-sm tabular-nums text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#405248] dark:text-[#A7B8AE] mb-1">
                    {bi('খালি সিট *', 'Open *')}
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={20}
                    value={seatRemaining}
                    onChange={(e) => setSeatRemaining(e.target.value)}
                    placeholder="1"
                    className="w-full min-h-[42px] px-2.5 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-sm tabular-nums text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#405248] dark:text-[#A7B8AE] mb-1">
                  {bi('খালি হওয়ার তারিখ *', 'Available from *')}
                </label>
                <input
                  type="date"
                  value={seatAvailableFrom}
                  onChange={(e) => setSeatAvailableFrom(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-sm text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#405248] dark:text-[#A7B8AE] mb-1.5">
                  {bi('সুবিধাসমূহ', 'Facilities')}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {TOLET_FACILITIES.map((fac) => {
                    const active = seatFacilities.includes(fac.id);
                    return (
                      <button
                        key={fac.id}
                        type="button"
                        onClick={() => toggleFacility(fac.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] border-[#0B5D3B]/40'
                            : 'bg-white dark:bg-[#17211C] text-[#5B6B62] dark:text-[#9CB0A5] border-[#E3E9E4] dark:border-[#2A3830]'
                        }`}
                      >
                        {bn ? fac.bn : fac.en}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Private Fields Notice */}
              <div className="rounded-xl bg-[#EAF4EE]/75 dark:bg-[#142A20] border border-[#0B5D3B]/20 p-2.5 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {bi(
                      'গোপনীয় তথ্য — শুধু অনুমোদিত এনকোয়ারিকে দেখানো হবে',
                      'Private — only revealed after you accept an enquiry'
                    )}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={seatExactAddress}
                    onChange={(e) => setSeatExactAddress(e.target.value)}
                    placeholder={bi('সঠিক ঠিকানা *', 'Exact address *')}
                    maxLength={300}
                    className="w-full min-h-[40px] px-3 rounded-lg bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-xs text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                  />
                  <input
                    type="tel"
                    inputMode="tel"
                    value={seatPhone}
                    onChange={(e) => setSeatPhone(e.target.value)}
                    placeholder={bi('যোগাযোগের ফোন *', 'Contact phone *')}
                    maxLength={30}
                    className="w-full min-h-[40px] px-3 rounded-lg bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-xs text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
                  />
                </div>
              </div>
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
          {postType !== 'general' && postType !== 'tolet' && (
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                postType === 'looking'
                  ? bi(
                      'শিরোনাম (যেমন: মিরপুর ১০-এ সিঙ্গেল সিট চাই)',
                      'Title (e.g. Single seat needed in Mirpur 10)'
                    )
                  : postType === 'tips'
                  ? bi('টিপস বা নোটিশের শিরোনাম', 'Tip or notice title')
                  : bi('রিপোর্টের শিরোনাম (ঐচ্ছিক)', 'Report title (optional)')
              }
              maxLength={FEED_CONSTRAINTS.TITLE_MAX}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] text-sm font-semibold text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]"
            />
          )}

          {/* Main Body / Description Composer */}
          <textarea
            rows={postType === 'general' ? 4 : 3}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={FEED_CONSTRAINTS.BODY_MAX}
            placeholder={
              postType === 'general'
                ? bi(
                    `${authorName.split(' ')[0]}, আপনার মনে কী আছে?`,
                    `What's on your mind, ${authorName.split(' ')[0]}?`
                  )
                : postType === 'tolet'
                ? bi(
                    'রুমের পরিবেশ, খাবারের মান ও নিয়মাবলি সংক্ষেপে লিখুন (ফোন নম্বর দেবেন না)…',
                    'Briefly describe room, food, and rules (do not include phone numbers)…'
                  )
                : postType === 'looking'
                ? bi(
                    'আপনার চাহিদা, সুবিধাজনক সময় ও পরিবেশ লিখুন…',
                    'Describe your preferences and move-in details…'
                  )
                : postType === 'tips'
                ? bi(
                    'মেস পরিচালনার অভিজ্ঞতা বা টিপস লিখুন…',
                    'Share mess management tips or guidance…'
                  )
                : bi('অতিরিক্ত মন্তব্য (ঐচ্ছিক)…', 'Additional summary note (optional)…')
            }
            className="w-full p-3 rounded-xl bg-transparent border border-[#E3E9E4]/70 dark:border-[#2A3830] focus:bg-[#F7F8F5]/70 dark:focus:bg-[#101814]/70 text-[15px] leading-relaxed text-[#14201A] dark:text-[#EDF3EF] placeholder:text-[#788880] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B] resize-none"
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
          {postType !== 'tolet' && (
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
          )}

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

          {/* Add Photo Toolbar (kept across all tabs including seat vacant) */}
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
        </div>

        {/* Sticky Footer: Cancel / Publish always visible */}
        <div className="shrink-0 px-4 py-3 border-t border-[#E3E9E4] dark:border-[#2A3830] bg-white dark:bg-[#17211C] flex items-center gap-2.5 pb-safe sm:pb-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[44px] rounded-xl bg-[#F2F4F2] dark:bg-[#223029] hover:bg-[#E3E9E4] dark:hover:bg-[#2D3E35] text-[#14201A] dark:text-[#EDF3EF] text-sm font-bold cursor-pointer transition-colors"
          >
            {bi('বাতিল', 'Cancel')}
          </button>
          <button
            type="submit"
            disabled={!isPublishReady}
            className="flex-[1.5] min-h-[44px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {editingPost
                ? bi('আপডেট সংরক্ষণ', 'Save changes')
                : bi('প্রকাশ করুন', 'Publish')}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
