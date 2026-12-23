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

  return (
    <div className="px-4 pb-3">
      {photos.length === 1 && (
        <button
          type="button"
          onClick={onOpen}
          className="block w-full aspect-[16/10] rounded-2xl bg-[#EAF4EE] dark:bg-[#0B3D2A] overflow-hidden cursor-pointer border border-[#E3E9E4]/70 dark:border-[#2A3830]"
        >
          <img
            src={photos[0]}
            alt={alt}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover hover:scale-[1.015] transition-transform duration-200"
          />
        </button>
      )}

      {photos.length === 2 && (
        <div className="grid grid-cols-2 gap-1 rounded-2xl overflow-hidden border border-[#E3E9E4]/70 dark:border-[#2A3830]">
          {photos.slice(0, 2).map((src, idx) => (
            <button
              key={idx}
              type="button"
              onClick={onOpen}
              className="aspect-[4/3] overflow-hidden bg-[#EAF4EE] dark:bg-[#0B3D2A] cursor-pointer"
            >
              <img
                src={src}
                alt={`${alt} ${idx + 1}`}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover hover:scale-[1.02] transition-transform duration-200"
              />
            </button>
          ))}
        </div>
      )}

      {photos.length === 3 && (
        <div className="grid grid-cols-3 grid-rows-2 gap-1 h-64 sm:h-72 rounded-2xl overflow-hidden border border-[#E3E9E4]/70 dark:border-[#2A3830]">
          <button
            type="button"
            onClick={onOpen}
            className="col-span-2 row-span-2 overflow-hidden bg-[#EAF4EE] dark:bg-[#0B3D2A] cursor-pointer"
          >
            <img
              src={photos[0]}
              alt={`${alt} 1`}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover hover:scale-[1.02] transition-transform duration-200"
            />
          </button>
          {photos.slice(1, 3).map((src, idx) => (
            <button
              key={idx}
              type="button"
              onClick={onOpen}
              className="overflow-hidden bg-[#EAF4EE] dark:bg-[#0B3D2A] cursor-pointer"
            >
              <img
                src={src}
                alt={`${alt} ${idx + 2}`}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover hover:scale-[1.02] transition-transform duration-200"
              />
            </button>
          ))}
        </div>
      )}

      {photos.length >= 4 && (
        <div className="grid grid-cols-2 gap-1 rounded-2xl overflow-hidden border border-[#E3E9E4]/70 dark:border-[#2A3830]">
          {photos.slice(0, 4).map((src, idx) => {
            const extra = idx === 3 && photos.length > 4 ? photos.length - 4 : 0;
            return (
              <button
                key={idx}
                type="button"
                onClick={onOpen}
                className="relative aspect-[4/3] overflow-hidden bg-[#EAF4EE] dark:bg-[#0B3D2A] cursor-pointer"
              >
                <img
                  src={src}
                  alt={`${alt} ${idx + 1}`}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover hover:scale-[1.02] transition-transform duration-200"
                />
                {extra > 0 && (
                  <span className="absolute inset-0 bg-black/55 text-white text-xl font-bold flex items-center justify-center tabular-nums">
                    +{extra}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface ActionRowProps {
  interested: boolean;
  interestCount: number;
  commentsOpen: boolean;
  commentCount: number;
  saved: boolean;
  onToggleInterest: () => void;
  onToggleComments: () => void;
  onShare: () => void;
  onToggleSave: () => void;
  primaryCta?: {
    label: string;
    active?: boolean;
    onClick: () => void;
  } | null;
}

const CardActionRow: React.FC<ActionRowProps> = ({
  interested,
  interestCount,
  commentsOpen,
  commentCount,
  saved,
  onToggleInterest,
  onToggleComments,
  onShare,
  onToggleSave,
  primaryCta,
}) => {
  const { bi } = usePreferences();

  return (
    <div className="px-3 sm:px-4 pb-3 space-y-2">
      {/* 4-column one-line action row: Like / Comment / Share / Save with real counts */}
      <div className="border-t border-[#E3E9E4] dark:border-[#2A3830] pt-1.5 grid grid-cols-4 gap-1">
        <button
          type="button"
          onClick={onToggleInterest}
          className={`min-h-[44px] px-1.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors cursor-pointer tabular-nums ${
            interested
              ? 'bg-[#FFF7ED] dark:bg-orange-500/15 text-[#C2410C] dark:text-[#FDBA74]'
              : 'text-[#5B6B62] dark:text-[#A7B8AE] hover:bg-[#F7F8F5] dark:hover:bg-[#1E2A23]'
          }`}
        >
          <Heart className={`w-4 h-4 shrink-0 ${interested ? 'fill-current text-[#F97316]' : ''}`} />
          <span className="truncate">{bi('লাইক', 'Like')}</span>
          {interestCount > 0 && <span className="text-[11px] opacity-80">{interestCount}</span>}
        </button>

        <button
          type="button"
          onClick={onToggleComments}
          className={`min-h-[44px] px-1.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors cursor-pointer tabular-nums ${
            commentsOpen
              ? 'bg-[#EAF4EE] dark:bg-[#0B3D2A] text-[#0B5D3B] dark:text-[#6EE7B7]'
              : 'text-[#5B6B62] dark:text-[#A7B8AE] hover:bg-[#F7F8F5] dark:hover:bg-[#1E2A23]'
          }`}
        >
          <MessageCircle className="w-4 h-4 shrink-0" />
          <span className="hidden sm:inline truncate">{bi('মন্তব্য', 'Comment')}</span>
          {commentCount > 0 && <span className="text-[11px] opacity-80">{commentCount}</span>}
        </button>

        <button
          type="button"
          onClick={onShare}
          className="min-h-[44px] px-1.5 rounded-xl text-xs font-bold text-[#5B6B62] dark:text-[#A7B8AE] hover:bg-[#F7F8F5] dark:hover:bg-[#1E2A23] inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors cursor-pointer"
        >
          <Share2 className="w-4 h-4 shrink-0" />
          <span className="hidden sm:inline truncate">{bi('শেয়ার', 'Share')}</span>
        </button>

        <button
          type="button"
          onClick={onToggleSave}
          className={`min-h-[44px] px-1.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
            saved
              ? 'bg-[#FFF7ED] dark:bg-orange-500/15 text-[#C2410C] dark:text-[#FDBA74]'
              : 'text-[#5B6B62] dark:text-[#A7B8AE] hover:bg-[#F7F8F5] dark:hover:bg-[#1E2A23]'
          }`}
        >
          <Bookmark className={`w-4 h-4 shrink-0 ${saved ? 'fill-current text-[#F97316]' : ''}`} />
          <span className="hidden sm:inline truncate">{saved ? bi('সেভড', 'Saved') : bi('সেভ', 'Save')}</span>
        </button>
      </div>

      {/* Prominent primary Enquiry / Contact CTA row */}
      {primaryCta && (
        <button
          type="button"
          onClick={primaryCta.onClick}
          className={`w-full min-h-[44px] px-4 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
            primaryCta.active
              ? 'bg-[#EAF4EE] dark:bg-[#0B3D2A] text-[#0B5D3B] dark:text-[#6EE7B7] border border-[#0B5D3B]/25'
              : 'bg-[#0B5D3B] hover:bg-[#063D27] text-white shadow-sm'
          }`}
        >
          <Send className="w-4 h-4 shrink-0" />
          <span>{primaryCta.label}</span>
        </button>
      )}
    </div>
  );
};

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
      <article className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft overflow-hidden transition-shadow hover:shadow-md">
        {/* 1. Author Header: avatar + name + verified + performance badge + time */}
        <header className="px-4 pt-4 pb-2.5 flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-3 min-w-0">
            <button
              type="button"
              onClick={() =>
                onOpenProfile?.({
                  userId: post.ownerUid,
                  userName: post.messName,
                  subtitle: post.area || null,
                })
              }
              aria-label={post.messName}
              className="w-11 h-11 rounded-full bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white font-bold text-[15px] flex items-center justify-center shrink-0 cursor-pointer"
            >
              {initial}
            </button>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                <button
                  type="button"
                  onClick={() => onOpenDetail(item)}
                  className="text-[15px] font-bold text-[#14201A] dark:text-[#EDF3EF] hover:underline truncate max-w-[210px] sm:max-w-[300px] cursor-pointer"
                >
                  {post.messName}
                </button>
                {post.verified && (
                  <span
                    title={bi('যাচাইকৃত মেস', 'Verified mess')}
                    className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] whitespace-nowrap shrink-0"
                  >
                    <BadgeCheck className="w-4 h-4 shrink-0" />
                    <span className="sr-only sm:not-sr-only">{bi('যাচাইকৃত', 'Verified')}</span>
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
                    className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#C2410C] dark:text-[#FDBA74] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>{bi('রিপোর্ট কার্ড', 'Performance')}</span>
                  </button>
                )}
              </div>

              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#5B6B62] dark:text-[#A7B8AE]">
                <span className="tabular-nums">{relTime}</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#14201A] dark:text-[#EDF3EF]">
                  {post.area}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-[#0B5D3B] dark:text-[#6EE7B7] font-semibold">
                  {formatToLetTypeLabel(post.type, lang)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <span
              className={`hidden sm:inline-flex rounded-lg border px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${statusClass}`}
            >
              {statusLabel}
            </span>
            {!isOwner && (
              <button
                type="button"
                onClick={() => onReport(item)}
                aria-label={bi('রিপোর্ট করুন', 'Report post')}
                className="-mr-2 -my-1 min-w-[44px] min-h-[44px] rounded-full text-[#5B6B62] dark:text-[#A7B8AE] hover:bg-[#FEF2F2] dark:hover:bg-red-950/30 hover:text-[#DC2626] flex items-center justify-center cursor-pointer transition-colors"
              >
                <Flag className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        {/* 2. Description + Rent/Area Chips */}
        <div className="px-4 pb-3 space-y-2.5">
          {post.description && (
            <p
              onClick={() => onOpenDetail(item)}
              className={`text-[15px] text-[#14201A] dark:text-[#EDF3EF] leading-[1.6] whitespace-pre-line cursor-pointer ${
                compact ? 'line-clamp-2' : 'line-clamp-4'
              }`}
            >
              {post.description}
            </p>
          )}

          {/* Scannable rent / area / seat chips */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-baseline gap-0.5 rounded-xl bg-[#EAF4EE] dark:bg-[#0B3D2A] text-[#0B5D3B] dark:text-[#6EE7B7] px-3 py-1.5 text-sm font-bold tabular-nums whitespace-nowrap">
              {formatTaka(post.monthlyRent)}
              <span className="text-[11px] font-medium opacity-80">/{bi('মাস', 'mo')}</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-xl bg-[#FFF7ED] dark:bg-orange-500/15 text-[#C2410C] dark:text-[#FDBA74] px-2.5 py-1.5 text-xs font-bold tabular-nums whitespace-nowrap">
              <BedDouble className="w-3.5 h-3.5 shrink-0" />
              <span>
                {bi(
                  `${post.seatsRemaining}/${post.seatsTotal} সিট খালি`,
                  `${post.seatsRemaining}/${post.seatsTotal} open`
                )}
              </span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-xl bg-[#F7F8F5] dark:bg-[#1E2A23] px-2.5 py-1.5 text-xs font-semibold text-[#14201A] dark:text-[#EDF3EF] whitespace-nowrap">
              <MapPin className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
              <span>{post.area}</span>
            </span>
          </div>

          {/* Unboxed quiet details metadata */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#5B6B62] dark:text-[#A7B8AE]">
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Calendar className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              {formatDisplayDate(post.availableFrom, lang)}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatPreferredLabel(post.preferredMemberType, lang)}</span>
            {post.advance > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {bi('অগ্রিম', 'Adv')} {formatTaka(post.advance)}
                </span>
              </>
            )}
          </div>

          {!compact && post.facilities.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5B6B62] dark:text-[#A7B8AE]">
              {post.facilities.slice(0, 6).map((fac) => (
                <span key={fac} className="inline-flex items-center gap-1 whitespace-nowrap">
                  <span className="text-[#0B5D3B] dark:text-[#6EE7B7]">
                    <FacilityIcon facility={fac} />
                  </span>
                  <span>{getFeedFacilityShortLabel(fac, lang)}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* 3. Rounded Photo Grid OR Compact Typographic Seat Strip */}
        {post.photos.length > 0 ? (
          <PhotoGrid
            photos={post.photos}
            alt={`${post.messName} - ${post.area}`}
            onOpen={() => onOpenDetail(item)}
          />
        ) : (
          !compact && (
            <div className="px-4 pb-3">
              <button
                type="button"
                onClick={() => onOpenDetail(item)}
                className="w-full py-5 px-4 rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white flex flex-col items-center justify-center gap-1 cursor-pointer hover:opacity-95 transition-opacity"
              >
                <BedDouble className="w-6 h-6 text-[#FDBA74]" />
                <span className="text-sm font-bold">
                  {formatToLetTypeLabel(post.type, lang)} · {post.area}
                </span>
                <span className="text-xs text-white/80 tabular-nums">
                  {formatTaka(post.monthlyRent)}/{bi('মাস', 'mo')} · {bi('বিস্তারিত দেখুন', 'Tap for details')}
                </span>
              </button>
            </div>
          )
        )}

        {/* 4. Owner Controls */}
        {isOwner && (
          <div className="mx-4 mb-3 rounded-2xl bg-[#F7F8F5] dark:bg-[#1E2A23] border border-[#E3E9E4] dark:border-[#2A3830] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs text-[#5B6B62] dark:text-[#A7B8AE]">
              <span className="font-semibold">{bi('আপনার মেসের পোস্ট', 'Your mess listing')}</span>
              {daysLeft !== null && (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Clock className="w-3.5 h-3.5" />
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
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-bold border whitespace-nowrap cursor-pointer ${
                      post.status === 'published'
                        ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                        : 'bg-white dark:bg-[#17211C] text-[#14201A] dark:text-[#EDF3EF] border-[#E3E9E4] dark:border-[#2A3830]'
                    }`}
                  >
                    {bi('খালি', 'Available')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeToLetStatus(post, 'paused')}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-bold border whitespace-nowrap cursor-pointer ${
                      post.status === 'paused'
                        ? 'bg-[#F97316] text-white border-[#F97316]'
                        : 'bg-white dark:bg-[#17211C] text-[#14201A] dark:text-[#EDF3EF] border-[#E3E9E4] dark:border-[#2A3830]'
                    }`}
                  >
                    {bi('বুক হয়েছে', 'Booked')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeToLetStatus(post, 'closed')}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-bold border whitespace-nowrap cursor-pointer ${
                      post.status === 'closed'
                        ? 'bg-[#14201A] text-white border-[#14201A]'
                        : 'bg-white dark:bg-[#17211C] text-[#14201A] dark:text-[#EDF3EF] border-[#E3E9E4] dark:border-[#2A3830]'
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
                    className="min-h-[38px] px-3 rounded-xl bg-[#EAF4EE] dark:bg-[#0B3D2A] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{bi('নবায়ন', 'Renew')}</span>
                  </button>
                )}
              {onEditToLet && (
                <button
                  type="button"
                  onClick={() => onEditToLet(post)}
                  className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-xs font-bold text-[#14201A] dark:text-[#EDF3EF] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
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
                  className="min-h-[38px] min-w-[38px] px-2.5 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-xs font-bold text-[#DC2626] dark:text-[#F87171] inline-flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
            {confirmDelete && onDeleteToLet && (
              <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                <span className="font-semibold text-[#DC2626] dark:text-[#F87171]">
                  {bi('পোস্টটি মুছে ফেলবেন?', 'Delete this post?')}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDelete(false);
                      onDeleteToLet(post);
                    }}
                    className="min-h-[36px] px-3 rounded-lg bg-[#DC2626] text-white font-bold whitespace-nowrap cursor-pointer"
                  >
                    {bi('হ্যাঁ, মুছুন', 'Delete')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[36px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#2A3830] bg-white dark:bg-[#17211C] text-[#14201A] dark:text-[#EDF3EF] font-semibold whitespace-nowrap cursor-pointer"
                  >
                    {bi('না', 'Cancel')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 5. One-line Counts Summary */}
        {(interestCount > 0 || commentCount > 0) && (
          <div className="px-4 pb-2 flex items-center justify-between text-xs text-[#5B6B62] dark:text-[#A7B8AE] tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              {interestCount > 0 && (
                <>
                  <Heart className="w-3.5 h-3.5 fill-[#F97316] text-[#F97316]" />
                  <span>{bi(`${interestCount} জন আগ্রহী`, `${interestCount} interested`)}</span>
                </>
              )}
            </span>
            {commentCount > 0 && (
              <button
                type="button"
                onClick={() => setCommentsOpen((prev) => !prev)}
                className="hover:underline cursor-pointer"
              >
                {bi(`${commentCount}টি মন্তব্য`, `${commentCount} comments`)}
              </button>
            )}
          </div>
        )}

        {/* 6. Action Bar (Like / Comment / Share / Save + Primary Enquiry) */}
        <CardActionRow
          interested={interested}
          interestCount={interestCount}
          commentsOpen={commentsOpen}
          commentCount={commentCount}
          saved={saved}
          onToggleInterest={() => onToggleInterest(item)}
          onToggleComments={() => setCommentsOpen((prev) => !prev)}
          onShare={() => onShare(item)}
          onToggleSave={() => onToggleSave(item)}
          primaryCta={
            !isOwner && onEnquire && post.status === 'published'
              ? {
                  label: alreadyEnquired
                    ? bi('এনকোয়ারি পাঠানো হয়েছে', 'Enquiry sent')
                    : bi('এনকোয়ারি পাঠান', 'Send enquiry'),
                  active: alreadyEnquired,
                  onClick: () => onEnquire(post),
                }
              : null
          }
        />

        {/* 7. Inline Comment Thread */}
        {commentsOpen && (
          <div className="px-4 py-3.5 border-t border-[#E3E9E4] dark:border-[#2A3830] bg-[#FAFBF9] dark:bg-[#131C18]">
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
    <article className="rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft overflow-hidden transition-shadow hover:shadow-md">
      {/* 1. Author Header */}
      <header className="px-4 pt-4 pb-2.5 flex items-start justify-between gap-2.5">
        <div className="flex items-start gap-3 min-w-0">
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
            aria-label={post.authorName}
            className={`w-11 h-11 rounded-full font-bold text-[15px] flex items-center justify-center shrink-0 cursor-pointer ${
              isLooking
                ? 'bg-[#FFF7ED] dark:bg-orange-500/15 text-[#C2410C] dark:text-[#FDBA74]'
                : 'bg-[#EAF4EE] dark:bg-[#0B3D2A] text-[#0B5D3B] dark:text-[#6EE7B7]'
            }`}
          >
            {initial}
          </button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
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
                  className="text-[15px] font-bold text-[#14201A] dark:text-[#EDF3EF] hover:underline truncate max-w-[200px] sm:max-w-[280px] cursor-pointer"
                >
                  {post.authorName}
                </button>
              ) : (
                <span className="text-[15px] font-bold text-[#14201A] dark:text-[#EDF3EF]">
                  {post.authorName}
                </span>
              )}
              {post.authorRole === 'manager' && (
                <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] whitespace-nowrap">
                  <BadgeCheck className="w-3.5 h-3.5" />
                  <span>{bi('ম্যানেজার', 'Manager')}</span>
                </span>
              )}
            </div>

            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#5B6B62] dark:text-[#A7B8AE]">
              <span className="tabular-nums">{relTime}</span>
              <span aria-hidden="true">·</span>
              <span
                className={`inline-flex items-center gap-1 font-semibold ${
                  isLooking
                    ? 'text-[#C2410C] dark:text-[#FDBA74]'
                    : 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                }`}
              >
                {isLooking ? <UserSearch className="w-3 h-3" /> : <Megaphone className="w-3 h-3" />}
                {isLooking ? bi('সিট খুঁজছি', 'Looking') : bi('টিপস', 'Tips')}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#14201A] dark:text-[#EDF3EF]">{post.area}</span>
              {!isLooking && post.authorMessName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[#0B5D3B] dark:text-[#6EE7B7]">
                    <Building2 className="w-3 h-3" />
                    {post.authorMessName}
                  </span>
                </>
              )}
              {post.status === 'closed' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-bold text-[#DC2626] dark:text-[#F87171]">
                    {bi('বন্ধ', 'Closed')}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {!isOwner && (
          <button
            type="button"
            onClick={() => onReport(item)}
            aria-label={bi('রিপোর্ট করুন', 'Report post')}
            className="-mr-2 -my-1 min-w-[44px] min-h-[44px] rounded-full text-[#5B6B62] dark:text-[#A7B8AE] hover:bg-[#FEF2F2] dark:hover:bg-red-950/30 hover:text-[#DC2626] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <Flag className="w-4 h-4" />
          </button>
        )}
      </header>

      {/* 2. Body */}
      <div className="px-4 pb-3 space-y-2.5">
        <button
          type="button"
          onClick={() => onOpenDetail(item)}
          className="w-full text-left cursor-pointer space-y-1.5"
        >
          <h3 className="text-base font-bold text-[#14201A] dark:text-[#EDF3EF] leading-snug">
            {post.title}
          </h3>
          <p className="text-[15px] text-[#33443B] dark:text-[#CFDAD3] leading-[1.6] whitespace-pre-line">
            {post.body}
          </p>
        </button>

        {isLooking && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {(post.budgetMin !== null || post.budgetMax !== null) && (
              <span className="rounded-xl bg-[#EAF4EE] dark:bg-[#0B3D2A] px-3 py-1.5 text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums whitespace-nowrap">
                {bi('বাজেট:', 'Budget:')}{' '}
                {post.budgetMin !== null && post.budgetMax !== null
                  ? `${formatTaka(post.budgetMin)} – ${formatTaka(post.budgetMax)}`
                  : post.budgetMax !== null
                    ? `${bi('সর্বোচ্চ', 'Up to')} ${formatTaka(post.budgetMax)}`
                    : `${formatTaka(post.budgetMin ?? 0)}+`}
              </span>
            )}
            <span className="inline-flex items-center gap-1 rounded-xl bg-[#F7F8F5] dark:bg-[#1E2A23] px-2.5 py-1.5 text-xs font-semibold text-[#14201A] dark:text-[#EDF3EF] whitespace-nowrap">
              <MapPin className="w-3.5 h-3.5 text-[#F97316]" />
              {post.area}
            </span>
            {post.moveInDate && (
              <span className="inline-flex items-center gap-1 rounded-xl bg-[#F7F8F5] dark:bg-[#1E2A23] px-2.5 py-1.5 text-xs font-semibold text-[#5B6B62] dark:text-[#A7B8AE] tabular-nums whitespace-nowrap">
                <Calendar className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                <span>{formatDisplayDate(post.moveInDate, lang)}</span>
              </span>
            )}
            <span className="text-xs text-[#5B6B62] dark:text-[#A7B8AE]">
              {formatPreferredLabel(post.preferredMemberType, lang)}
            </span>
          </div>
        )}
      </div>

      {/* Owner controls */}
      {isOwner && (
        <div className="mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#F7F8F5] dark:bg-[#1E2A23] border border-[#E3E9E4] dark:border-[#2A3830] px-3 py-2.5 text-xs">
          <span className="font-semibold text-[#5B6B62] dark:text-[#A7B8AE]">
            {bi('আপনার পোস্ট', 'Your post')}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {onEditFeedPost && (
              <button
                type="button"
                onClick={() => onEditFeedPost(post)}
                className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] font-bold text-[#14201A] dark:text-[#EDF3EF] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{bi('এডিট', 'Edit')}</span>
              </button>
            )}
            {onToggleFeedPostStatus && (
              <button
                type="button"
                onClick={() => onToggleFeedPostStatus(post)}
                className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] whitespace-nowrap cursor-pointer"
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
                aria-label={bi('মুছুন', 'Delete')}
                className="min-h-[38px] min-w-[38px] px-2 rounded-xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-[#DC2626] dark:text-[#F87171] font-bold inline-flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
          {confirmDelete && onDeleteFeedPost && (
            <div className="w-full flex items-center justify-between gap-2 pt-1">
              <span className="text-[#DC2626] dark:text-[#F87171] font-semibold">
                {bi('নিশ্চিতভাবে মুছে ফেলবেন?', 'Confirm delete?')}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDelete(false);
                    onDeleteFeedPost(post);
                  }}
                  className="min-h-[36px] px-3 rounded-lg bg-[#DC2626] text-white font-bold whitespace-nowrap cursor-pointer"
                >
                  {bi('মুছুন', 'Delete')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[36px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#2A3830] bg-white dark:bg-[#17211C] text-[#14201A] dark:text-[#EDF3EF] font-semibold whitespace-nowrap cursor-pointer"
                >
                  {bi('না', 'Cancel')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Engagement Counts */}
      {(interestCount > 0 || commentCount > 0) && (
        <div className="px-4 pb-2 flex items-center justify-between text-xs text-[#5B6B62] dark:text-[#A7B8AE] tabular-nums">
          <span className="inline-flex items-center gap-1.5">
            {interestCount > 0 && (
              <>
                <Heart className="w-3.5 h-3.5 fill-[#F97316] text-[#F97316]" />
                <span>{bi(`${interestCount} জন আগ্রহী`, `${interestCount} interested`)}</span>
              </>
            )}
          </span>
          {commentCount > 0 && (
            <button
              type="button"
              onClick={() => setCommentsOpen((prev) => !prev)}
              className="hover:underline cursor-pointer"
            >
              {bi(`${commentCount}টি মন্তব্য`, `${commentCount} comments`)}
            </button>
          )}
        </div>
      )}

      {/* Action Bar */}
      <CardActionRow
        interested={interested}
        interestCount={interestCount}
        commentsOpen={commentsOpen}
        commentCount={commentCount}
        saved={saved}
        onToggleInterest={() => onToggleInterest(item)}
        onToggleComments={() => setCommentsOpen((prev) => !prev)}
        onShare={() => onShare(item)}
        onToggleSave={() => onToggleSave(item)}
        primaryCta={
          isLooking && !isOwner && onEnquireLooking && post.status === 'active'
            ? {
                label: bi('সিটের প্রস্তাব পাঠান', 'Offer a seat'),
                onClick: () => onEnquireLooking(post),
              }
            : null
        }
      />

      {/* Inline Comment Thread */}
      {commentsOpen && (
        <div className="px-4 py-3.5 border-t border-[#E3E9E4] dark:border-[#2A3830] bg-[#FAFBF9] dark:bg-[#131C18]">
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
