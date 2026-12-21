import React, { useState } from 'react';
import {
  BadgeCheck,
  Bath,
  BedDouble,
  Bookmark,
  Calendar,
  ChefHat,
  ChevronLeft,
  ChevronRight,
  Clock,
  Droplets,
  Edit3,
  Flame,
  Flag,
  Heart,
  MapPin,
  Megaphone,
  MessageCircle,
  RefreshCw,
  Send,
  Share2,
  Sparkles,
  Trash2,
  UserSearch,
  Utensils,
  Wifi,
  Building2,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { formatDisplayDate } from '../../lib/dateUtils';
import {
  getFeedFacilityShortLabel,
  getFeedToLetStatusBadgeClass,
  getFeedToLetStatusLabel,
  type FeedPost,
  type UnifiedFeedItem,
} from '../../lib/feedEngine';
import {
  formatPreferredLabel,
  formatToLetTypeLabel,
  getToLetDaysRemaining,
  type ToLetFacility,
  type ToLetPost,
  type ToLetStatus,
} from '../../lib/toLetEngine';

interface FeedPostCardProps {
  item: UnifiedFeedItem;
  currentUid?: string | null;
  saved: boolean;
  interested: boolean;
  interestCount: number;
  commentCount: number;
  alreadyEnquired?: boolean;
  compact?: boolean;
  onOpenDetail: (item: UnifiedFeedItem) => void;
  onToggleSave: (item: UnifiedFeedItem) => void;
  onToggleInterest: (item: UnifiedFeedItem) => void;
  onShare: (item: UnifiedFeedItem) => void;
  onReport: (item: UnifiedFeedItem) => void;
  onEnquire?: (post: ToLetPost) => void;
  onEnquireLooking?: (post: FeedPost) => void;
  onEditToLet?: (post: ToLetPost) => void;
  onChangeToLetStatus?: (post: ToLetPost, status: 'published' | 'paused' | 'closed') => void;
  onRenewToLet?: (post: ToLetPost) => void;
  onDeleteToLet?: (post: ToLetPost) => void;
  onEditFeedPost?: (post: FeedPost) => void;
  onToggleFeedPostStatus?: (post: FeedPost) => void;
  onDeleteFeedPost?: (post: FeedPost) => void;
  onOpenProfile?: (target: { userId: string; userName: string; subtitle?: string | null }) => void;
}

function FacilityIcon({ facility }: { facility: ToLetFacility }) {
  switch (facility) {
    case 'wifi':
      return <Wifi className="w-3.5 h-3.5" />;
    case 'attached_bath':
      return <Bath className="w-3.5 h-3.5" />;
    case 'gas':
      return <Flame className="w-3.5 h-3.5" />;
    case 'meal_included':
      return <ChefHat className="w-3.5 h-3.5" />;
    case 'no_meal':
      return <Utensils className="w-3.5 h-3.5" />;
    case 'water_24h':
      return <Droplets className="w-3.5 h-3.5" />;
    default:
      return <Sparkles className="w-3.5 h-3.5" />;
  }
}

function formatTaka(val: number): string {
  return `৳${Math.max(0, Math.round(val)).toLocaleString('en-US')}`;
}

export const FeedPostCard: React.FC<FeedPostCardProps> = ({
  item,
  currentUid,
  saved,
  interested,
  interestCount,
  commentCount,
  alreadyEnquired = false,
  compact = false,
  onOpenDetail,
  onToggleSave,
  onToggleInterest,
  onShare,
  onReport,
  onEnquire,
  onEnquireLooking,
  onEditToLet,
  onChangeToLetStatus,
  onRenewToLet,
  onDeleteToLet,
  onEditFeedPost,
  onToggleFeedPostStatus,
  onDeleteFeedPost,
  onOpenProfile,
}) => {
  const { lang, bi } = usePreferences();
  const [photoIdx, setPhotoIdx] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (item.kind === 'tolet') {
    const post = item.tolet;
    const isOwner = Boolean(currentUid && post.ownerUid === currentUid);
    const photos = post.photos;
    const safeIdx = photos.length > 0 ? Math.min(photoIdx, photos.length - 1) : 0;
    const daysLeft = getToLetDaysRemaining(post);
    const isExpired = post.status === 'published' && daysLeft === 0;
    const statusLabel = getFeedToLetStatusLabel(post.status as ToLetStatus, lang);
    const statusClass = getFeedToLetStatusBadgeClass(post.status as ToLetStatus);

    return (
      <article className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden transition-shadow hover:shadow-md flex flex-col">
        {/* 1. Photo Carousel First (fixed aspect ratio -> zero layout shift) */}
        <div className="relative aspect-[16/10] w-full bg-[#EAF4EE] overflow-hidden select-none">
          {photos.length > 0 ? (
            <img
              src={photos[safeIdx]}
              alt={`${post.messName} - ${post.area}`}
              loading="lazy"
              decoding="async"
              onClick={() => onOpenDetail(item)}
              className="w-full h-full object-cover cursor-pointer transition-transform duration-300 hover:scale-[1.02]"
            />
          ) : (
            <button
              type="button"
              onClick={() => onOpenDetail(item)}
              className="w-full h-full bg-gradient-to-br from-[#0B5D3B] via-[#084A2F] to-[#063D27] text-white flex flex-col items-center justify-center gap-2 p-4 cursor-pointer"
            >
              <div className="w-12 h-12 rounded-2xl bg-white/15 border border-white/20 flex items-center justify-center">
                <BedDouble className="w-6 h-6 text-white" />
              </div>
              <span className="text-sm font-bold tracking-tight">
                {formatToLetTypeLabel(post.type, lang)} • {post.area}
              </span>
              <span className="text-xs text-white/80">
                {bi('বিস্তারিত দেখতে ট্যাপ করুন', 'Tap to view details')}
              </span>
            </button>
          )}

          {/* Top Left Badges: Type + Status */}
          <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5 pointer-events-none">
            <span className="rounded-lg bg-[#14201A]/80 backdrop-blur-sm text-white px-2.5 py-1 text-[11px] font-bold">
              {formatToLetTypeLabel(post.type, lang)}
            </span>
            <span
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold backdrop-blur-sm ${statusClass}`}
            >
              {statusLabel}
            </span>
            {post.verified && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-[#0B5D3B] text-white px-2 py-1 text-[11px] font-bold shadow-sm">
                <BadgeCheck className="w-3.5 h-3.5" />
                <span>{bi('যাচাইকৃত', 'Verified')}</span>
              </span>
            )}
          </div>

          {/* Top Right Save Bookmark */}
          <button
            type="button"
            onClick={() => onToggleSave(item)}
            aria-label={saved ? bi('সেভ সরান', 'Remove bookmark') : bi('সেভ করুন', 'Save post')}
            className={`absolute top-3 right-3 w-9 h-9 rounded-xl flex items-center justify-center backdrop-blur-sm border transition-colors cursor-pointer ${
              saved
                ? 'bg-[#F97316] text-white border-[#F97316]'
                : 'bg-white/90 text-[#14201A] border-white/60 hover:bg-white'
            }`}
          >
            <Bookmark className={`w-4 h-4 ${saved ? 'fill-current' : ''}`} />
          </button>

          {/* Carousel Controls */}
          {photos.length > 1 && (
            <>
              <button
                type="button"
                aria-label={bi('আগের ছবি', 'Previous photo')}
                onClick={(e) => {
                  e.stopPropagation();
                  setPhotoIdx((prev) => (prev - 1 + photos.length) % photos.length);
                }}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label={bi('পরের ছবি', 'Next photo')}
                onClick={(e) => {
                  e.stopPropagation();
                  setPhotoIdx((prev) => (prev + 1) % photos.length);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1">
                {photos.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`${idx + 1}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setPhotoIdx(idx);
                    }}
                    className={`h-1.5 rounded-full transition-all cursor-pointer ${
                      idx === safeIdx ? 'w-4 bg-white' : 'w-1.5 bg-white/55'
                    }`}
                  />
                ))}
              </div>
            </>
          )}

          {/* Available Date Overlay Pill */}
          <div className="absolute bottom-2.5 left-3 pointer-events-none">
            <span className="inline-flex items-center gap-1 rounded-lg bg-white/95 text-[#14201A] px-2.5 py-1 text-[11px] font-bold shadow-sm tabular-nums">
              <Calendar className="w-3 h-3 text-[#0B5D3B]" />
              <span>
                {bi('উপলব্ধ:', 'Available:')} {formatDisplayDate(post.availableFrom, lang)}
              </span>
            </span>
          </div>
        </div>

        {/* 2. Rent, Area, Mess & Facilities */}
        <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-3.5">
          <div className="space-y-2.5">
            <div className="flex items-start justify-between gap-3">
              <button
                type="button"
                onClick={() => onOpenDetail(item)}
                className="text-left min-w-0 cursor-pointer"
              >
                <div className="flex items-baseline gap-1.5 flex-wrap">
                  <span className="text-xl sm:text-2xl font-extrabold text-[#0B5D3B] tabular-nums tracking-tight">
                    {formatTaka(post.monthlyRent)}
                  </span>
                  <span className="text-xs font-semibold text-[#5B6B62]">
                    / {bi('মাস', 'month')}
                  </span>
                </div>
                {post.advance > 0 && (
                  <p className="text-xs font-medium text-[#5B6B62] tabular-nums">
                    {bi('অগ্রিম:', 'Advance:')} {formatTaka(post.advance)}
                  </p>
                )}
              </button>

              <span className="rounded-lg bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-1 text-xs font-bold tabular-nums shrink-0">
                {bi(
                  `${post.seatsRemaining} / ${post.seatsTotal} সিট খালি`,
                  `${post.seatsRemaining} / ${post.seatsTotal} open`
                )}
              </span>
            </div>

            <button
              type="button"
              onClick={() => onOpenDetail(item)}
              className="w-full text-left cursor-pointer space-y-1"
            >
              <h3 className="text-base sm:text-lg font-bold text-[#14201A] leading-snug line-clamp-1">
                {post.messName}
              </h3>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-[#5B6B62]">
                <span className="inline-flex items-center gap-1 text-[#14201A]">
                  <MapPin className="w-3.5 h-3.5 text-[#F97316]" />
                  <span>{post.area}</span>
                </span>
                <span>• {formatPreferredLabel(post.preferredMemberType, lang)}</span>
              </div>
            </button>

            {!compact && post.description && (
              <p
                onClick={() => onOpenDetail(item)}
                className="text-sm text-[#5B6B62] line-clamp-2 cursor-pointer"
              >
                {post.description}
              </p>
            )}

            {/* Facility Chips */}
            {post.facilities.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {post.facilities.slice(0, compact ? 4 : 6).map((fac) => (
                  <span
                    key={fac}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#F7F8F5] border border-[#E3E9E4] px-2 py-1 text-[11px] font-semibold text-[#14201A]"
                  >
                    <span className="text-[#0B5D3B]">
                      <FacilityIcon facility={fac} />
                    </span>
                    <span>{getFeedFacilityShortLabel(fac, lang)}</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* 3. Manager Owner Controls OR Public Interactions */}
          <div className="pt-3 border-t border-[#E3E9E4] space-y-2.5">
            {isOwner && (
              <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#5B6B62]">
                  <span>
                    {bi('আপনার মেসের পোস্ট', 'Your mess listing')}
                  </span>
                  {daysLeft !== null && (
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="w-3 h-3" />
                      {isExpired
                        ? bi('মেয়াদ শেষ', 'Expired')
                        : bi(`আর ${daysLeft} দিন`, `${daysLeft}d left`)}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {onChangeToLetStatus && (
                    <>
                      <button
                        type="button"
                        onClick={() => onChangeToLetStatus(post, 'published')}
                        className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold border cursor-pointer ${
                          post.status === 'published'
                            ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                            : 'bg-white text-[#14201A] border-[#E3E9E4]'
                        }`}
                      >
                        {bi('খালি', 'Available')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeToLetStatus(post, 'paused')}
                        className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold border cursor-pointer ${
                          post.status === 'paused'
                            ? 'bg-[#F97316] text-white border-[#F97316]'
                            : 'bg-white text-[#14201A] border-[#E3E9E4]'
                        }`}
                      >
                        {bi('বুক হয়েছে', 'Booked')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeToLetStatus(post, 'closed')}
                        className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold border cursor-pointer ${
                          post.status === 'closed'
                            ? 'bg-[#14201A] text-white border-[#14201A]'
                            : 'bg-white text-[#14201A] border-[#E3E9E4]'
                        }`}
                      >
                        {bi('ভরে গেছে', 'Filled')}
                      </button>
                    </>
                  )}
                  {onRenewToLet && (isExpired || (daysLeft !== null && daysLeft <= 5) || post.status === 'paused') && (
                    <button
                      type="button"
                      onClick={() => onRenewToLet(post)}
                      className="min-h-[34px] px-2.5 rounded-lg bg-[#EAF4EE] text-[#0B5D3B] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{bi('নবায়ন', 'Renew')}</span>
                    </button>
                  )}
                  {onEditToLet && (
                    <button
                      type="button"
                      onClick={() => onEditToLet(post)}
                      className="min-h-[34px] px-2.5 rounded-lg bg-white border border-[#E3E9E4] text-xs font-bold text-[#14201A] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>{bi('এডিট', 'Edit')}</span>
                    </button>
                  )}
                  {onDeleteToLet && !confirmDelete && (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      aria-label={bi('মুছুন', 'Delete')}
                      className="min-h-[34px] px-2 rounded-lg bg-white border border-[#E3E9E4] text-xs font-bold text-[#DC2626] inline-flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {confirmDelete && onDeleteToLet && (
                  <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                    <span className="font-semibold text-[#DC2626]">
                      {bi('পোস্টটি মুছে ফেলবেন?', 'Delete this post?')}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDelete(false);
                          onDeleteToLet(post);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#DC2626] text-white font-bold cursor-pointer"
                      >
                        {bi('হ্যাঁ, মুছুন', 'Delete')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="px-2.5 py-1 rounded-lg border border-[#E3E9E4] bg-white text-[#14201A] font-semibold cursor-pointer"
                      >
                        {bi('না', 'Cancel')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Action Row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onToggleInterest(item)}
                  className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer tabular-nums ${
                    interested
                      ? 'bg-[#FFF7ED] border-[#F97316]/40 text-[#C2410C]'
                      : 'bg-[#F7F8F5] border-[#E3E9E4] text-[#5B6B62] hover:text-[#14201A]'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${interested ? 'fill-current text-[#F97316]' : ''}`} />
                  <span>{bi('আগ্রহী', 'Interested')}</span>
                  {interestCount > 0 && <span>({interestCount})</span>}
                </button>

                <button
                  type="button"
                  onClick={() => onOpenDetail(item)}
                  className="min-h-[38px] px-2.5 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-xs font-bold text-[#5B6B62] hover:text-[#14201A] inline-flex items-center gap-1 cursor-pointer tabular-nums"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>{commentCount}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onShare(item)}
                  aria-label={bi('শেয়ার', 'Share')}
                  className="min-h-[38px] w-9 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-[#5B6B62] hover:text-[#14201A] inline-flex items-center justify-center cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                </button>

                {!isOwner && (
                  <button
                    type="button"
                    onClick={() => onReport(item)}
                    aria-label={bi('রিপোর্ট', 'Report')}
                    className="min-h-[38px] w-9 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-[#5B6B62] hover:text-[#DC2626] inline-flex items-center justify-center cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {!isOwner && onEnquire && post.status === 'published' && (
                <button
                  type="button"
                  onClick={() => onEnquire(post)}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    alreadyEnquired
                      ? 'bg-[#EAF4EE] text-[#0B5D3B] border border-[#0B5D3B]/25'
                      : 'bg-[#0B5D3B] hover:bg-[#063D27] text-white'
                  }`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {alreadyEnquired
                      ? bi('জিজ্ঞাসা পাঠানো হয়েছে', 'Enquired')
                      : bi('এনকোয়ারি', 'Enquire')}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      </article>
    );
  }

  // FeedPost: 'looking' or 'tips'
  const post = item.post;
  const isLooking = post.type === 'looking';
  const isOwner = Boolean(currentUid && post.authorUid === currentUid);

  return (
    <article className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 sm:p-5 flex flex-col justify-between gap-3.5 transition-shadow hover:shadow-md">
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold border ${
                isLooking
                  ? 'bg-[#FFF7ED] text-[#C2410C] border-[#F97316]/30'
                  : 'bg-[#EAF4EE] text-[#0B5D3B] border-[#0B5D3B]/20'
              }`}
            >
              {isLooking ? (
                <UserSearch className="w-3.5 h-3.5" />
              ) : (
                <Megaphone className="w-3.5 h-3.5" />
              )}
              <span>
                {isLooking
                  ? bi('সিট খুঁজছি', 'Looking for seat')
                  : bi('মেস নোটিশ ও টিপস', 'Mess notice & tips')}
              </span>
            </span>

            {post.status === 'closed' && (
              <span className="rounded-lg bg-gray-100 text-gray-700 border border-gray-200 px-2 py-0.5 text-[11px] font-bold">
                {bi('বন্ধ', 'Closed')}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => onToggleSave(item)}
            aria-label={saved ? bi('সেভ সরান', 'Unsave') : bi('সেভ করুন', 'Save')}
            className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
              saved
                ? 'bg-[#F97316] text-white border-[#F97316]'
                : 'bg-[#F7F8F5] text-[#5B6B62] border-[#E3E9E4] hover:text-[#14201A]'
            }`}
          >
            <Bookmark className={`w-4 h-4 ${saved ? 'fill-current' : ''}`} />
          </button>
        </div>

        {/* Author + optional mess badge ONLY for tips */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5B6B62]">
          {onOpenProfile && post.authorUid ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenProfile({
                  userId: post.authorUid,
                  userName: post.authorName,
                  subtitle: post.area || null,
                });
              }}
              className="inline-flex items-center gap-1 font-bold text-[#0B5D3B] hover:underline cursor-pointer"
            >
              <span className="w-5 h-5 rounded-full bg-[#EAF4EE] text-[#0B5D3B] text-[10px] font-extrabold inline-flex items-center justify-center shrink-0">
                {(post.authorName || 'U').slice(0, 1).toUpperCase()}
              </span>
              <span>{post.authorName}</span>
            </button>
          ) : (
            <span className="font-bold text-[#14201A]">{post.authorName}</span>
          )}
          {!isLooking && post.authorMessName && (
            <span className="inline-flex items-center gap-1 rounded-md bg-[#EAF4EE] text-[#0B5D3B] px-2 py-0.5 text-[11px] font-bold">
              <Building2 className="w-3 h-3" />
              <span>{post.authorMessName}</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <MapPin className="w-3 h-3 text-[#F97316]" />
            <span className="font-semibold text-[#14201A]">{post.area}</span>
          </span>
        </div>

        <button
          type="button"
          onClick={() => onOpenDetail(item)}
          className="w-full text-left cursor-pointer space-y-1.5"
        >
          <h3 className="text-base sm:text-lg font-bold text-[#14201A] leading-snug">
            {post.title}
          </h3>
          <p className="text-sm text-[#5B6B62] leading-relaxed line-clamp-3 whitespace-pre-line">
            {post.body}
          </p>
        </button>

        {isLooking && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {(post.budgetMin !== null || post.budgetMax !== null) && (
              <span className="rounded-lg bg-[#F7F8F5] border border-[#E3E9E4] px-2.5 py-1 text-xs font-bold text-[#0B5D3B] tabular-nums">
                {bi('বাজেট:', 'Budget:')}{' '}
                {post.budgetMin !== null && post.budgetMax !== null
                  ? `${formatTaka(post.budgetMin)} – ${formatTaka(post.budgetMax)}`
                  : post.budgetMax !== null
                    ? `${bi('সর্বোচ্চ', 'Up to')} ${formatTaka(post.budgetMax)}`
                    : `${formatTaka(post.budgetMin ?? 0)}+`}
              </span>
            )}
            {post.moveInDate && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-[#F7F8F5] border border-[#E3E9E4] px-2.5 py-1 text-xs font-semibold text-[#14201A] tabular-nums">
                <Calendar className="w-3 h-3 text-[#0B5D3B]" />
                <span>{formatDisplayDate(post.moveInDate, lang)}</span>
              </span>
            )}
            <span className="rounded-lg bg-[#F7F8F5] border border-[#E3E9E4] px-2.5 py-1 text-xs font-semibold text-[#5B6B62]">
              {formatPreferredLabel(post.preferredMemberType, lang)}
            </span>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="pt-3 border-t border-[#E3E9E4] space-y-2.5">
        {isOwner && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3 py-2 text-xs">
            <span className="font-semibold text-[#5B6B62]">
              {bi('আপনার পোস্ট', 'Your post')}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {onEditFeedPost && (
                <button
                  type="button"
                  onClick={() => onEditFeedPost(post)}
                  className="px-2.5 py-1 rounded-lg bg-white border border-[#E3E9E4] font-bold text-[#14201A] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Edit3 className="w-3 h-3" />
                  <span>{bi('এডিট', 'Edit')}</span>
                </button>
              )}
              {onToggleFeedPostStatus && (
                <button
                  type="button"
                  onClick={() => onToggleFeedPostStatus(post)}
                  className="px-2.5 py-1 rounded-lg bg-white border border-[#E3E9E4] font-bold text-[#0B5D3B] cursor-pointer"
                >
                  {post.status === 'active'
                    ? bi('বন্ধ করুন', 'Close')
                    : bi('আবার চালু', 'Reopen')}
                </button>
              )}
              {onDeleteFeedPost && !confirmDelete && (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="px-2 py-1 rounded-lg bg-white border border-[#E3E9E4] text-[#DC2626] font-bold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {confirmDelete && onDeleteFeedPost && (
              <div className="w-full flex items-center justify-between gap-2 pt-1">
                <span className="text-[#DC2626] font-semibold">
                  {bi('নিশ্চিতভাবে মুছে ফেলবেন?', 'Confirm delete?')}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDelete(false);
                      onDeleteFeedPost(post);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#DC2626] text-white font-bold cursor-pointer"
                  >
                    {bi('মুছুন', 'Delete')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2.5 py-1 rounded-lg border border-[#E3E9E4] bg-white text-[#14201A] font-semibold cursor-pointer"
                  >
                    {bi('না', 'Cancel')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onToggleInterest(item)}
              className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer tabular-nums ${
                interested
                  ? 'bg-[#FFF7ED] border-[#F97316]/40 text-[#C2410C]'
                  : 'bg-[#F7F8F5] border-[#E3E9E4] text-[#5B6B62] hover:text-[#14201A]'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${interested ? 'fill-current text-[#F97316]' : ''}`} />
              <span>{bi('আগ্রহী', 'Interested')}</span>
              {interestCount > 0 && <span>({interestCount})</span>}
            </button>

            <button
              type="button"
              onClick={() => onOpenDetail(item)}
              className="min-h-[38px] px-2.5 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-xs font-bold text-[#5B6B62] hover:text-[#14201A] inline-flex items-center gap-1 cursor-pointer tabular-nums"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>
                {commentCount > 0 ? commentCount : bi('মন্তব্য', 'Comment')}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {isLooking && !isOwner && onEnquireLooking && post.status === 'active' && (
              <button
                type="button"
                onClick={() => onEnquireLooking(post)}
                className="min-h-[38px] px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{bi('সিট আছে / যোগাযোগ', 'Contact')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onShare(item)}
              aria-label={bi('শেয়ার', 'Share')}
              className="min-h-[38px] w-9 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-[#5B6B62] hover:text-[#14201A] inline-flex items-center justify-center cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>

            {!isOwner && (
              <button
                type="button"
                onClick={() => onReport(item)}
                aria-label={bi('রিপোর্ট', 'Report')}
                className="min-h-[38px] w-9 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-[#5B6B62] hover:text-[#DC2626] inline-flex items-center justify-center cursor-pointer"
              >
                <Flag className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
};
