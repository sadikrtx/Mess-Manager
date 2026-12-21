import React, { useState } from 'react';
import {
  BadgeCheck,
  Bath,
  BedDouble,
  Bookmark,
  Building2,
  Calendar,
  ChefHat,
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
  ShieldCheck,
  Sparkles,
  Trash2,
  UserSearch,
  Utensils,
  Wifi,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { formatDisplayDate } from '../../lib/dateUtils';
import {
  getFeedFacilityShortLabel,
  getFeedToLetStatusBadgeClass,
  getFeedToLetStatusLabel,
  type FeedAuthorRole,
  type FeedComment,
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
import { FeedCommentsSection } from './FeedCommentsSection';

interface FeedPostCardProps {
  item: UnifiedFeedItem;
  currentUid?: string | null;
  commentUser?: {
    uid: string;
    name: string;
    role: FeedAuthorRole;
    messName: string | null;
  } | null;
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
  onCommentCountChange?: (itemKey: string, count: number) => void;
  onReportComment?: (item: UnifiedFeedItem, comment: FeedComment) => void;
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

function formatRelTime(ms: number, lang: 'bn' | 'en'): string {
  if (!ms) return lang === 'en' ? 'Recent' : 'সাম্প্রতিক';
  const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60000));
  if (diffMin < 1) return lang === 'en' ? 'Just now' : 'এইমাত্র';
  if (diffMin < 60) return lang === 'en' ? `${diffMin}m ago` : `${diffMin} মি. আগে`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return lang === 'en' ? `${diffHr}h ago` : `${diffHr} ঘ. আগে`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return lang === 'en' ? `${diffDay}d ago` : `${diffDay} দিন আগে`;
  const diffMo = Math.floor(diffDay / 30);
  return lang === 'en' ? `${diffMo}mo ago` : `${diffMo} মাস আগে`;
}

function PhotoGrid({
  photos,
  alt,
  onOpen,
}: {
  photos: string[];
  alt: string;
  onOpen: () => void;
}) {
  if (photos.length === 0) return null;

  if (photos.length === 1) {
    return (
      <button
        type="button"
        onClick={onOpen}
        className="block w-full aspect-[16/10] bg-[#EAF4EE] dark:bg-[#16261E] overflow-hidden cursor-pointer"
      >
        <img
          src={photos[0]}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="w-full h-full object-cover hover:scale-[1.015] transition-transform duration-300"
        />
      </button>
    );
  }

  if (photos.length === 2) {
    return (
      <div className="grid grid-cols-2 gap-0.5 bg-[#E3E9E4] dark:bg-[#24372D]">
        {photos.slice(0, 2).map((src, idx) => (
          <button
            key={idx}
            type="button"
            onClick={onOpen}
            className="aspect-[4/3] overflow-hidden bg-[#EAF4EE] dark:bg-[#16261E] cursor-pointer"
          >
            <img
              src={src}
              alt={`${alt} ${idx + 1}`}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover hover:scale-[1.02] transition-transform duration-300"
            />
          </button>
        ))}
      </div>
    );
  }

  if (photos.length === 3) {
    return (
      <div className="grid grid-cols-3 grid-rows-2 gap-0.5 h-64 sm:h-72 bg-[#E3E9E4] dark:bg-[#24372D]">
        <button
          type="button"
          onClick={onOpen}
          className="col-span-2 row-span-2 overflow-hidden bg-[#EAF4EE] dark:bg-[#16261E] cursor-pointer"
        >
          <img
            src={photos[0]}
            alt={`${alt} 1`}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover hover:scale-[1.02] transition-transform duration-300"
          />
        </button>
        {photos.slice(1, 3).map((src, idx) => (
          <button
            key={idx}
            type="button"
            onClick={onOpen}
            className="overflow-hidden bg-[#EAF4EE] dark:bg-[#16261E] cursor-pointer"
          >
            <img
              src={src}
              alt={`${alt} ${idx + 2}`}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover hover:scale-[1.02] transition-transform duration-300"
            />
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-0.5 bg-[#E3E9E4] dark:bg-[#24372D]">
      {photos.slice(0, 4).map((src, idx) => {
        const extra = idx === 3 && photos.length > 4 ? photos.length - 4 : 0;
        return (
          <button
            key={idx}
            type="button"
            onClick={onOpen}
            className="relative aspect-[4/3] overflow-hidden bg-[#EAF4EE] dark:bg-[#16261E] cursor-pointer"
          >
            <img
              src={src}
              alt={`${alt} ${idx + 1}`}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover hover:scale-[1.02] transition-transform duration-300"
            />
            {extra > 0 && (
              <span className="absolute inset-0 bg-black/55 text-white text-xl font-extrabold flex items-center justify-center tabular-nums">
                +{extra}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export const FeedPostCard: React.FC<FeedPostCardProps> = ({
  item,
  currentUid,
  commentUser = null,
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
  onCommentCountChange,
  onReportComment,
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
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);

  const relTime = formatRelTime(item.createdAtMs, lang);

  if (item.kind === 'tolet') {
    const post = item.tolet;
    const isOwner = Boolean(currentUid && post.ownerUid === currentUid);
    const daysLeft = getToLetDaysRemaining(post);
    const isExpired = post.status === 'published' && daysLeft === 0;
    const statusLabel = getFeedToLetStatusLabel(post.status as ToLetStatus, lang);
    const statusClass = getFeedToLetStatusBadgeClass(post.status as ToLetStatus);
    const initial = (post.messName || 'M').trim().slice(0, 1).toUpperCase();

    return (
      <article className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft overflow-hidden transition-shadow hover:shadow-md">
        {/* 1. Facebook-style Author Header */}
        <header className="px-4 pt-3.5 pb-2.5 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() =>
                onOpenProfile?.({
                  userId: post.ownerUid,
                  userName: post.messName,
                  subtitle: post.area || null,
                })
              }
              className="w-10 h-10 rounded-full bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white font-extrabold text-sm flex items-center justify-center shrink-0 shadow-sm cursor-pointer"
            >
              {initial}
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onOpenDetail(item)}
                  className="text-sm sm:text-[15px] font-bold text-[#14201A] dark:text-[#F0F5F2] hover:underline truncate cursor-pointer"
                >
                  {post.messName}
                </button>
                {post.verified && (
                  <span
                    title={bi('যাচাইকৃত মেস', 'Verified mess')}
                    className="inline-flex items-center gap-0.5 rounded-md bg-[#EAF4EE] dark:bg-[#1C3A2C] text-[#0B5D3B] dark:text-[#6EE7B7] px-1.5 py-0.5 text-[10px] font-bold shrink-0"
                  >
                    <BadgeCheck className="w-3 h-3" />
                    <span>{bi('যাচাইকৃত', 'Verified')}</span>
                  </span>
                )}
                {post.ownerUid && onOpenProfile && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenProfile({
                        userId: post.ownerUid,
                        userName: post.messName,
                        subtitle: post.area || null,
                      })
                    }
                    className="inline-flex items-center gap-0.5 rounded-md bg-[#FFF7ED] dark:bg-[#332215] text-[#C2410C] dark:text-[#FDBA74] border border-[#F97316]/25 px-1.5 py-0.5 text-[10px] font-bold cursor-pointer shrink-0"
                  >
                    <ShieldCheck className="w-3 h-3" />
                    <span>{bi('রিপোর্ট', 'Trust')}</span>
                  </button>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
                <span className="tabular-nums">{relTime}</span>
                <span>•</span>
                <span className="inline-flex items-center gap-0.5 font-semibold text-[#14201A] dark:text-[#DCE6DF]">
                  <MapPin className="w-3 h-3 text-[#F97316]" />
                  {post.area}
                </span>
                <span>•</span>
                <span className="font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">
                  {formatToLetTypeLabel(post.type, lang)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`hidden sm:inline-flex rounded-md border px-2 py-0.5 text-[10px] font-bold ${statusClass}`}
            >
              {statusLabel}
            </span>
            <button
              type="button"
              onClick={() => onToggleSave(item)}
              aria-label={saved ? bi('সেভ সরান', 'Unsave') : bi('সেভ করুন', 'Save')}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                saved
                  ? 'bg-[#FFF7ED] text-[#F97316]'
                  : 'text-[#5B6B62] dark:text-[#9CB0A5] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2B23]'
              }`}
            >
              <Bookmark className={`w-4 h-4 ${saved ? 'fill-current' : ''}`} />
            </button>
          </div>
        </header>

        {/* 2. Post Text + Chips */}
        <div className="px-4 pb-3 space-y-2.5">
          {post.description && (
            <p
              onClick={() => onOpenDetail(item)}
              className={`text-sm text-[#14201A] dark:text-[#E7EFEA] leading-relaxed whitespace-pre-line cursor-pointer ${
                compact ? 'line-clamp-2' : 'line-clamp-4'
              }`}
            >
              {post.description}
            </p>
          )}

          {/* Rent / Area / Seat Chips */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-baseline gap-1 rounded-lg bg-[#EAF4EE] dark:bg-[#1C3A2C] text-[#0B5D3B] dark:text-[#6EE7B7] px-2.5 py-1 text-xs font-extrabold tabular-nums">
              {formatTaka(post.monthlyRent)}
              <span className="text-[10px] font-semibold opacity-80">/{bi('মাস', 'mo')}</span>
            </span>
            <span className="rounded-lg bg-[#FFF7ED] dark:bg-[#332215] text-[#C2410C] dark:text-[#FDBA74] border border-[#F97316]/25 px-2.5 py-1 text-xs font-bold tabular-nums">
              {bi(
                `${post.seatsRemaining}/${post.seatsTotal} সিট খালি`,
                `${post.seatsRemaining}/${post.seatsTotal} open`
              )}
            </span>
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#F7F8F5] dark:bg-[#1B2B23] border border-[#E3E9E4] dark:border-[#24372D] px-2 py-1 text-[11px] font-semibold text-[#14201A] dark:text-[#DCE6DF] tabular-nums">
              <Calendar className="w-3 h-3 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              {formatDisplayDate(post.availableFrom, lang)}
            </span>
            <span className="rounded-lg bg-[#F7F8F5] dark:bg-[#1B2B23] border border-[#E3E9E4] dark:border-[#24372D] px-2 py-1 text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
              {formatPreferredLabel(post.preferredMemberType, lang)}
            </span>
            {post.advance > 0 && (
              <span className="rounded-lg bg-[#F7F8F5] dark:bg-[#1B2B23] border border-[#E3E9E4] dark:border-[#24372D] px-2 py-1 text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums">
                {bi('অগ্রিম', 'Adv')} {formatTaka(post.advance)}
              </span>
            )}
          </div>

          {!compact && post.facilities.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {post.facilities.slice(0, 6).map((fac) => (
                <span
                  key={fac}
                  className="inline-flex items-center gap-1 rounded-md bg-[#F7F8F5] dark:bg-[#182620] px-2 py-0.5 text-[11px] font-medium text-[#5B6B62] dark:text-[#9CB0A5]"
                >
                  <span className="text-[#0B5D3B] dark:text-[#6EE7B7]">
                    <FacilityIcon facility={fac} />
                  </span>
                  <span>{getFeedFacilityShortLabel(fac, lang)}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* 3. Photo Grid OR Compact Placeholder */}
        {post.photos.length > 0 ? (
          <PhotoGrid
            photos={post.photos}
            alt={`${post.messName} - ${post.area}`}
            onOpen={() => onOpenDetail(item)}
          />
        ) : (
          !compact && (
            <button
              type="button"
              onClick={() => onOpenDetail(item)}
              className="w-full py-7 bg-gradient-to-br from-[#0B5D3B]/90 to-[#063D27] text-white flex flex-col items-center justify-center gap-1.5 cursor-pointer"
            >
              <BedDouble className="w-6 h-6 text-white/90" />
              <span className="text-xs font-bold">
                {formatToLetTypeLabel(post.type, lang)} • {post.area} • {formatTaka(post.monthlyRent)}
              </span>
            </button>
          )
        )}

        {/* 4. Owner Controls (if owner) */}
        {isOwner && (
          <div className="mx-4 mt-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0F1915] border border-[#E3E9E4] dark:border-[#24372D] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
              <span>{bi('আপনার মেসের পোস্ট', 'Your mess listing')}</span>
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
                    className={`min-h-[32px] px-2.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      post.status === 'published'
                        ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                        : 'bg-white dark:bg-[#131F19] text-[#14201A] dark:text-[#F0F5F2] border-[#E3E9E4] dark:border-[#24372D]'
                    }`}
                  >
                    {bi('খালি', 'Available')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeToLetStatus(post, 'paused')}
                    className={`min-h-[32px] px-2.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      post.status === 'paused'
                        ? 'bg-[#F97316] text-white border-[#F97316]'
                        : 'bg-white dark:bg-[#131F19] text-[#14201A] dark:text-[#F0F5F2] border-[#E3E9E4] dark:border-[#24372D]'
                    }`}
                  >
                    {bi('বুক হয়েছে', 'Booked')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeToLetStatus(post, 'closed')}
                    className={`min-h-[32px] px-2.5 rounded-lg text-xs font-bold border cursor-pointer ${
                      post.status === 'closed'
                        ? 'bg-[#14201A] text-white border-[#14201A]'
                        : 'bg-white dark:bg-[#131F19] text-[#14201A] dark:text-[#F0F5F2] border-[#E3E9E4] dark:border-[#24372D]'
                    }`}
                  >
                    {bi('ভরে গেছে', 'Filled')}
                  </button>
                </>
              )}
              {onRenewToLet &&
                (isExpired || (daysLeft !== null && daysLeft <= 5) || post.status === 'paused') && (
                  <button
                    type="button"
                    onClick={() => onRenewToLet(post)}
                    className="min-h-[32px] px-2.5 rounded-lg bg-[#EAF4EE] dark:bg-[#1C3A2C] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{bi('নবায়ন', 'Renew')}</span>
                  </button>
                )}
              {onEditToLet && (
                <button
                  type="button"
                  onClick={() => onEditToLet(post)}
                  className="min-h-[32px] px-2.5 rounded-lg bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] text-xs font-bold text-[#14201A] dark:text-[#F0F5F2] inline-flex items-center gap-1 cursor-pointer"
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
                  className="min-h-[32px] px-2 rounded-lg bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] text-xs font-bold text-[#DC2626] inline-flex items-center justify-center cursor-pointer"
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

        {/* 5. Facebook Engagement Counts Summary */}
        <div className="px-4 pt-2.5 pb-1.5 flex items-center justify-between text-xs text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums">
          <span className="inline-flex items-center gap-1">
            <span className="w-4.5 h-4.5 rounded-full bg-[#F97316] text-white inline-flex items-center justify-center">
              <Heart className="w-2.5 h-2.5 fill-current" />
            </span>
            <span>{bi(`${interestCount} আগ্রহী`, `${interestCount} interested`)}</span>
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setCommentsOpen((prev) => !prev)}
              className="hover:underline cursor-pointer"
            >
              {bi(`${commentCount} মন্তব্য`, `${commentCount} comments`)}
            </button>
            {!isOwner && (
              <button
                type="button"
                onClick={() => onReport(item)}
                aria-label={bi('রিপোর্ট', 'Report')}
                className="hover:text-[#DC2626] inline-flex items-center gap-1 cursor-pointer"
              >
                <Flag className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* 6. Facebook Action Row (Like / Comment / Share / Save + Enquiry) */}
        <div className="mx-3 sm:mx-4 border-t border-[#E3E9E4] dark:border-[#24372D] py-1.5 flex items-center gap-1">
          <button
            type="button"
            onClick={() => onToggleInterest(item)}
            className={`flex-1 min-h-[42px] sm:min-h-[40px] px-1.5 sm:px-2.5 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              interested
                ? 'bg-[#FFF7ED] dark:bg-[#332215] text-[#C2410C] dark:text-[#FDBA74]'
                : 'text-[#5B6B62] dark:text-[#9CB0A5] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2B23]'
            }`}
          >
            <Heart className={`w-4 h-4 shrink-0 ${interested ? 'fill-current text-[#F97316]' : ''}`} />
            <span>{bi('লাইক', 'Like')}</span>
          </button>

          <button
            type="button"
            onClick={() => setCommentsOpen((prev) => !prev)}
            className={`flex-1 min-h-[42px] sm:min-h-[40px] px-1.5 sm:px-2.5 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              commentsOpen
                ? 'bg-[#EAF4EE] dark:bg-[#1C3A2C] text-[#0B5D3B] dark:text-[#6EE7B7]'
                : 'text-[#5B6B62] dark:text-[#9CB0A5] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2B23]'
            }`}
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span>{bi('মন্তব্য', 'Comment')}</span>
          </button>

          <button
            type="button"
            onClick={() => onShare(item)}
            className="flex-1 min-h-[42px] sm:min-h-[40px] px-1.5 sm:px-2.5 rounded-xl text-[11px] sm:text-xs font-bold text-[#5B6B62] dark:text-[#9CB0A5] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2B23] inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
          >
            <Share2 className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">{bi('শেয়ার', 'Share')}</span>
          </button>

          {!isOwner && onEnquire && post.status === 'published' && (
            <button
              type="button"
              onClick={() => onEnquire(post)}
              className={`min-h-[42px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                alreadyEnquired
                  ? 'bg-[#EAF4EE] dark:bg-[#1C3A2C] text-[#0B5D3B] dark:text-[#6EE7B7] border border-[#0B5D3B]/25'
                  : 'bg-[#0B5D3B] hover:bg-[#063D27] text-white'
              }`}
            >
              <Send className="w-3.5 h-3.5 shrink-0" />
              <span>{alreadyEnquired ? bi('পাঠানো', 'Enquired') : bi('এনকোয়ারি', 'Enquire')}</span>
            </button>
          )}
        </div>

        {/* 7. Inline Comment Thread */}
        {commentsOpen && (
          <div className="px-4 py-3 border-t border-[#E3E9E4] dark:border-[#24372D] bg-[#FAFBF9] dark:bg-[#0F1915]">
            <FeedCommentsSection
              targetType="tolet"
              targetId={post.id}
              postOwnerUid={post.ownerUid}
              currentUser={commentUser}
              onCountChange={(cnt) => onCommentCountChange?.(item.key, cnt)}
              onReportComment={(comment) => onReportComment?.(item, comment)}
            />
          </div>
        )}
      </article>
    );
  }

  // FeedPost: 'looking' or 'tips'
  const post = item.post;
  const isLooking = post.type === 'looking';
  const isOwner = Boolean(currentUid && post.authorUid === currentUid);
  const initial = (post.authorName || 'U').trim().slice(0, 1).toUpperCase();

  return (
    <article className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft overflow-hidden transition-shadow hover:shadow-md">
      {/* 1. Facebook-style Author Header */}
      <header className="px-4 pt-3.5 pb-2.5 flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() =>
              post.authorUid &&
              onOpenProfile?.({
                userId: post.authorUid,
                userName: post.authorName,
                subtitle: post.area || null,
              })
            }
            className="w-10 h-10 rounded-full bg-[#EAF4EE] dark:bg-[#1C3A2C] text-[#0B5D3B] dark:text-[#6EE7B7] font-extrabold text-sm flex items-center justify-center shrink-0 cursor-pointer"
          >
            {initial}
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              {onOpenProfile && post.authorUid ? (
                <button
                  type="button"
                  onClick={() =>
                    onOpenProfile({
                      userId: post.authorUid,
                      userName: post.authorName,
                      subtitle: post.area || null,
                    })
                  }
                  className="text-sm sm:text-[15px] font-bold text-[#14201A] dark:text-[#F0F5F2] hover:underline cursor-pointer"
                >
                  {post.authorName}
                </button>
              ) : (
                <span className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                  {post.authorName}
                </span>
              )}
              {post.authorRole === 'manager' && (
                <span className="inline-flex items-center gap-0.5 rounded-md bg-[#EAF4EE] dark:bg-[#1C3A2C] text-[#0B5D3B] dark:text-[#6EE7B7] px-1.5 py-0.5 text-[10px] font-bold">
                  <BadgeCheck className="w-3 h-3" />
                  <span>{bi('ম্যানেজার', 'Manager')}</span>
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold border ${
                  isLooking
                    ? 'bg-[#FFF7ED] dark:bg-[#332215] text-[#C2410C] dark:text-[#FDBA74] border-[#F97316]/30'
                    : 'bg-[#EAF4EE] dark:bg-[#1C3A2C] text-[#0B5D3B] dark:text-[#6EE7B7] border-[#0B5D3B]/20'
                }`}
              >
                {isLooking ? <UserSearch className="w-2.5 h-2.5" /> : <Megaphone className="w-2.5 h-2.5" />}
                <span>{isLooking ? bi('সিট খুঁজছি', 'Looking') : bi('টিপস', 'Tips')}</span>
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
              <span className="tabular-nums">{relTime}</span>
              <span>•</span>
              <span className="inline-flex items-center gap-0.5 font-semibold text-[#14201A] dark:text-[#DCE6DF]">
                <MapPin className="w-3 h-3 text-[#F97316]" />
                {post.area}
              </span>
              {!isLooking && post.authorMessName && (
                <>
                  <span>•</span>
                  <span className="inline-flex items-center gap-0.5 font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">
                    <Building2 className="w-3 h-3" />
                    {post.authorMessName}
                  </span>
                </>
              )}
              {post.status === 'closed' && (
                <span className="rounded bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 px-1.5 py-0.5 text-[10px] font-bold">
                  {bi('বন্ধ', 'Closed')}
                </span>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onToggleSave(item)}
          aria-label={saved ? bi('সেভ সরান', 'Unsave') : bi('সেভ করুন', 'Save')}
          className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
            saved
              ? 'bg-[#FFF7ED] text-[#F97316]'
              : 'text-[#5B6B62] dark:text-[#9CB0A5] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2B23]'
          }`}
        >
          <Bookmark className={`w-4 h-4 ${saved ? 'fill-current' : ''}`} />
        </button>
      </header>

      {/* 2. Body */}
      <div className="px-4 pb-3 space-y-2.5">
        <button
          type="button"
          onClick={() => onOpenDetail(item)}
          className="w-full text-left cursor-pointer space-y-1"
        >
          <h3 className="text-base font-bold text-[#14201A] dark:text-[#F0F5F2] leading-snug">
            {post.title}
          </h3>
          <p className="text-sm text-[#4A5A52] dark:text-[#C8D4CD] leading-relaxed whitespace-pre-line">
            {post.body}
          </p>
        </button>

        {isLooking && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {(post.budgetMin !== null || post.budgetMax !== null) && (
              <span className="rounded-lg bg-[#EAF4EE] dark:bg-[#1C3A2C] px-2.5 py-1 text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                {bi('বাজেট:', 'Budget:')}{' '}
                {post.budgetMin !== null && post.budgetMax !== null
                  ? `${formatTaka(post.budgetMin)} – ${formatTaka(post.budgetMax)}`
                  : post.budgetMax !== null
                    ? `${bi('সর্বোচ্চ', 'Up to')} ${formatTaka(post.budgetMax)}`
                    : `${formatTaka(post.budgetMin ?? 0)}+`}
              </span>
            )}
            {post.moveInDate && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-[#F7F8F5] dark:bg-[#1B2B23] border border-[#E3E9E4] dark:border-[#24372D] px-2.5 py-1 text-xs font-semibold text-[#14201A] dark:text-[#DCE6DF] tabular-nums">
                <Calendar className="w-3 h-3 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                <span>{formatDisplayDate(post.moveInDate, lang)}</span>
              </span>
            )}
            <span className="rounded-lg bg-[#F7F8F5] dark:bg-[#1B2B23] border border-[#E3E9E4] dark:border-[#24372D] px-2.5 py-1 text-xs font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
              {formatPreferredLabel(post.preferredMemberType, lang)}
            </span>
          </div>
        )}
      </div>

      {/* Owner controls */}
      {isOwner && (
        <div className="mx-4 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F7F8F5] dark:bg-[#0F1915] border border-[#E3E9E4] dark:border-[#24372D] px-3 py-2 text-xs">
          <span className="font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
            {bi('আপনার পোস্ট', 'Your post')}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {onEditFeedPost && (
              <button
                type="button"
                onClick={() => onEditFeedPost(post)}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] font-bold text-[#14201A] dark:text-[#F0F5F2] inline-flex items-center gap-1 cursor-pointer"
              >
                <Edit3 className="w-3 h-3" />
                <span>{bi('এডিট', 'Edit')}</span>
              </button>
            )}
            {onToggleFeedPostStatus && (
              <button
                type="button"
                onClick={() => onToggleFeedPostStatus(post)}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] cursor-pointer"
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
                className="px-2 py-1 rounded-lg bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] text-[#DC2626] font-bold cursor-pointer"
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

      {/* Engagement Counts */}
      <div className="px-4 pt-1 pb-1.5 flex items-center justify-between text-xs text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums">
        <span className="inline-flex items-center gap-1">
          <span className="w-4.5 h-4.5 rounded-full bg-[#F97316] text-white inline-flex items-center justify-center">
            <Heart className="w-2.5 h-2.5 fill-current" />
          </span>
          <span>{bi(`${interestCount} আগ্রহী`, `${interestCount} interested`)}</span>
        </span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setCommentsOpen((prev) => !prev)}
            className="hover:underline cursor-pointer"
          >
            {bi(`${commentCount} মন্তব্য`, `${commentCount} comments`)}
          </button>
          {!isOwner && (
            <button
              type="button"
              onClick={() => onReport(item)}
              aria-label={bi('রিপোর্ট', 'Report')}
              className="hover:text-[#DC2626] cursor-pointer"
            >
              <Flag className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Action Bar */}
      <div className="mx-3 sm:mx-4 border-t border-[#E3E9E4] dark:border-[#24372D] py-1.5 flex items-center gap-1">
        <button
          type="button"
          onClick={() => onToggleInterest(item)}
          className={`flex-1 min-h-[42px] sm:min-h-[40px] px-1.5 sm:px-2.5 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
            interested
              ? 'bg-[#FFF7ED] dark:bg-[#332215] text-[#C2410C] dark:text-[#FDBA74]'
              : 'text-[#5B6B62] dark:text-[#9CB0A5] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2B23]'
          }`}
        >
          <Heart className={`w-4 h-4 shrink-0 ${interested ? 'fill-current text-[#F97316]' : ''}`} />
          <span>{bi('লাইক', 'Like')}</span>
        </button>

        <button
          type="button"
          onClick={() => setCommentsOpen((prev) => !prev)}
          className={`flex-1 min-h-[42px] sm:min-h-[40px] px-1.5 sm:px-2.5 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
            commentsOpen
              ? 'bg-[#EAF4EE] dark:bg-[#1C3A2C] text-[#0B5D3B] dark:text-[#6EE7B7]'
              : 'text-[#5B6B62] dark:text-[#9CB0A5] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2B23]'
          }`}
        >
          <MessageCircle className="w-4 h-4 shrink-0" />
          <span>{bi('মন্তব্য', 'Comment')}</span>
        </button>

        <button
          type="button"
          onClick={() => onShare(item)}
          className="flex-1 min-h-[42px] sm:min-h-[40px] px-1.5 sm:px-2.5 rounded-xl text-[11px] sm:text-xs font-bold text-[#5B6B62] dark:text-[#9CB0A5] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2B23] inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
        >
          <Share2 className="w-4 h-4 shrink-0" />
          <span className="hidden sm:inline">{bi('শেয়ার', 'Share')}</span>
        </button>

        {isLooking && !isOwner && onEnquireLooking && post.status === 'active' && (
          <button
            type="button"
            onClick={() => onEnquireLooking(post)}
            className="min-h-[42px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer shrink-0"
          >
            <Send className="w-3.5 h-3.5 shrink-0" />
            <span>{bi('যোগাযোগ', 'Contact')}</span>
          </button>
        )}
      </div>

      {/* Inline Comment Thread */}
      {commentsOpen && (
        <div className="px-4 py-3 border-t border-[#E3E9E4] dark:border-[#24372D] bg-[#FAFBF9] dark:bg-[#0F1915]">
          <FeedCommentsSection
            targetType="post"
            targetId={post.id}
            postOwnerUid={post.authorUid}
            currentUser={commentUser}
            onCountChange={(cnt) => onCommentCountChange?.(item.key, cnt)}
            onReportComment={(comment) => onReportComment?.(item, comment)}
          />
        </div>
      )}
    </article>
  );
};
