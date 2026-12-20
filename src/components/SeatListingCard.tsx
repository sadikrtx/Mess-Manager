import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Calendar, Home, MapPin } from 'lucide-react';
import { formatDisplayDate } from '../lib/dateUtils';
import type { AppLanguage } from '../lib/i18n';
import {
  formatFacilityLabel,
  formatPreferredLabel,
  formatToLetTypeLabel,
  type ToLetPost,
} from '../lib/toLetEngine';

interface SeatListingCardProps {
  post: ToLetPost;
  lang: AppLanguage;
  to?: string;
  onSelect?: (post: ToLetPost) => void;
  compact?: boolean;
}

export const SeatListingCard: React.FC<SeatListingCardProps> = ({
  post,
  lang,
  to,
  onSelect,
  compact = false,
}) => {
  const bn = lang !== 'en';
  const [imgFailed, setImgFailed] = useState(false);
  const coverPhoto = post.photos[0] && !imgFailed ? post.photos[0] : null;
  const href = to ?? `/find-seat/${post.id}`;

  const content = (
    <article className="group flex h-full flex-col overflow-hidden rounded-2xl border border-[#E3E9E4] bg-white transition duration-200 hover:-translate-y-0.5 hover:border-[#0B5D3B]/40 hover:shadow-md">
      {/* Lazy Media with Graceful CSS/SVG Fallback */}
      <div
        className={`relative w-full overflow-hidden bg-[#EAF4EE] ${
          compact ? 'aspect-[16/9]' : 'aspect-[4/3]'
        }`}
      >
        {coverPhoto ? (
          <img
            src={coverPhoto}
            alt={`${post.area} ${formatToLetTypeLabel(post.type, lang)}`}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#0B5D3B]/10 via-[#EAF4EE] to-[#FFF7ED] text-[#0B5D3B]">
            <Home className="h-8 w-8 opacity-55" />
            <span className="mt-1 text-[11px] font-medium opacity-75">
              {bn ? 'ছবি দেওয়া হয়নি' : 'No photo'}
            </span>
          </div>
        )}

        {/* Single crisp status anchor (top-left) */}
        <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-lg bg-[#063D27]/90 px-2 py-0.5 text-[11px] font-bold text-white backdrop-blur-sm">
          {formatToLetTypeLabel(post.type, lang)}
          {post.verified && (
            <BadgeCheck className="h-3.5 w-3.5 text-emerald-300" aria-label={bn ? 'যাচাইকৃত' : 'Verified'} />
          )}
        </span>

        {/* Vacant seats anchor (bottom-right) */}
        <span className="absolute bottom-2.5 right-2.5 rounded-lg bg-[#F97316] px-2 py-0.5 text-[11px] font-bold tabular-nums text-white shadow-sm">
          {bn ? `${post.seatsRemaining}টি খালি` : `${post.seatsRemaining} left`}
        </span>
      </div>

      {/* Body */}
      <div className="flex flex-1 flex-col p-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-xl font-extrabold leading-tight tabular-nums text-[#0B5D3B]">
            ৳{post.monthlyRent.toLocaleString('en-US')}
            <span className="ml-0.5 text-xs font-medium text-[#5B6B62]">
              /{bn ? 'মাস' : 'mo'}
            </span>
          </p>
          {post.advance > 0 && (
            <span className="shrink-0 text-[11px] tabular-nums text-[#5B6B62]">
              {bn ? 'অগ্রিম' : 'Adv'} ৳{post.advance.toLocaleString('en-US')}
            </span>
          )}
        </div>

        <h3 className="mt-1 truncate text-sm font-bold text-[#14201A]">
          {post.messName}
        </h3>

        {/* Unboxed inline metadata separated by dots (zero pill noise) */}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5B6B62]">
          <span className="inline-flex min-w-0 items-center gap-1">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#F97316]" />
            <span className="truncate">{post.area}</span>
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex shrink-0 items-center gap-1">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-[#5B6B62]" />
            {formatDisplayDate(post.availableFrom, lang)}
          </span>
        </div>

        <p className="mt-auto pt-2.5 text-[11px] font-medium text-[#5B6B62] line-clamp-1">
          {[
            formatPreferredLabel(post.preferredMemberType, lang),
            ...post.facilities.slice(0, 3).map((fid) => formatFacilityLabel(fid, lang)),
          ].join(' · ')}
        </p>
      </div>
    </article>
  );

  if (onSelect) {
    return (
      <button
        type="button"
        onClick={() => onSelect(post)}
        className="block h-full w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] focus-visible:ring-offset-2 rounded-2xl cursor-pointer"
      >
        {content}
      </button>
    );
  }

  return (
    <Link
      to={href}
      className="block h-full w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] focus-visible:ring-offset-2 rounded-2xl"
    >
      {content}
    </Link>
  );
};

export const SeatListingCardSkeleton: React.FC<{ compact?: boolean }> = ({
  compact = false,
}) => (
  <div className="overflow-hidden rounded-2xl border border-[#E3E9E4] bg-white">
    <div
      className={`w-full animate-pulse bg-[#EAF4EE] ${
        compact ? 'aspect-[16/9]' : 'aspect-[4/3]'
      }`}
    />
    <div className="space-y-2.5 p-3.5">
      <div className="h-5 w-1/2 animate-pulse rounded bg-[#EAF4EE]" />
      <div className="h-4 w-3/4 animate-pulse rounded bg-[#F7F8F5]" />
      <div className="h-3.5 w-2/3 animate-pulse rounded bg-[#F7F8F5]" />
    </div>
  </div>
);
