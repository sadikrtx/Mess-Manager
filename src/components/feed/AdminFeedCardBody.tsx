import React, { useState } from 'react';
import {
  Award,
  BarChart3,
  Bell,
  Building2,
  CheckCircle2,
  ExternalLink,
  MapPin,
  Megaphone,
  Minus,
  Repeat2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Tag,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import {
  parseAdminPostMeta,
  type FeedPost,
} from '../../lib/feedEngine';
import { isSafePromoUrl } from '../../lib/promoEngine';

interface AdminFeedCardBodyProps {
  post: FeedPost;
  currentUid: string | null;
  onOpenMessById?: (messId: string, messName?: string, area?: string) => void;
}

function getPollVoteKey(uid: string | null, postId: string): string {
  return `mf_poll_vote_${uid || 'anon'}_${postId}`;
}

export const AdminFeedCardBody: React.FC<AdminFeedCardBodyProps> = ({
  post,
  currentUid,
  onOpenMessById,
}) => {
  const { lang, bi } = usePreferences();
  const meta = parseAdminPostMeta(post);

  const [selectedPollIdx, setSelectedPollIdx] = useState<number | null>(() => {
    try {
      const raw = localStorage.getItem(getPollVoteKey(currentUid, post.id));
      if (raw == null) return null;
      const n = Number.parseInt(raw, 10);
      return Number.isFinite(n) ? n : null;
    } catch {
      return null;
    }
  });

  const safeLink = meta.linkUrl && isSafePromoUrl(meta.linkUrl) ? meta.linkUrl.trim() : '';
  const coverImg = post.photos && post.photos.length > 0 ? post.photos[0] : '';

  const handleVote = (idx: number) => {
    setSelectedPollIdx(idx);
    try {
      localStorage.setItem(getPollVoteKey(currentUid, post.id), String(idx));
    } catch {
      // ignore storage errors
    }
  };

  // === PRODUCT AD / OFFER (entire card clicks directly to product page) ===
  if (meta.kind === 'product_ad' || meta.kind === 'offer') {
    const isOffer = meta.kind === 'offer';
    const content = (
      <div className="rounded-xl border border-[#FDBA74]/50 dark:border-[#7C3A10] bg-gradient-to-br from-[#FFFBF5] via-white to-[#FFF7ED] dark:from-[#26190F] dark:via-[#17211C] dark:to-[#24160B] overflow-hidden transition-shadow hover:shadow-md">
        <div className="px-3.5 py-2 flex items-center justify-between gap-2 border-b border-[#FDBA74]/30 dark:border-[#7C3A10]/60">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#C2410C] dark:text-[#FDBA74]">
            {isOffer ? <Tag className="w-3.5 h-3.5" /> : <ShoppingBag className="w-3.5 h-3.5" />}
            <span>
              {meta.badge || (isOffer ? bi('বিশেষ অফার', 'Special Offer') : bi('স্পন্সরড পণ্য', 'Sponsored'))}
            </span>
          </span>
          {safeLink && (
            <span className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#A7B8AE] truncate max-w-[160px]">
              {(() => {
                try {
                  return new URL(safeLink).hostname.replace(/^www\./, '');
                } catch {
                  return '';
                }
              })()}
            </span>
          )}
        </div>

        {coverImg && (
          <img
            src={coverImg}
            alt={post.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-full max-h-64 object-cover bg-[#F7F8F5] dark:bg-[#101814]"
          />
        )}

        <div className="p-3.5 space-y-3">
          <div className="min-w-0 space-y-1">
            <h4 className="text-[15px] font-extrabold text-[#14201A] dark:text-[#F0F5F2] leading-snug break-words">
              {post.title}
            </h4>
            <p className="text-xs text-[#5B6B62] dark:text-[#B9C8BF] leading-relaxed break-words">
              {post.body}
            </p>
          </div>
          {safeLink && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] font-medium text-[#5B6B62] dark:text-[#A7B8AE] break-all min-w-0">
                {safeLink.replace(/^https?:\/\//, '')}
              </span>
              <span className="shrink-0 min-h-[40px] px-4 rounded-xl bg-[#F97316] group-hover:bg-[#EA580C] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shadow-sm transition-colors">
                <span>{meta.btnLabel || bi('পণ্য দেখুন', 'View product')}</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </span>
            </div>
          )}
        </div>
      </div>
    );

    if (safeLink) {
      return (
        <a
          href={safeLink}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={post.title}
          className="group block focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316] rounded-xl"
        >
          {content}
        </a>
      );
    }
    return content;
  }

  // === MESS REPORT CARD (aggregate only — zero private data) ===
  if (meta.kind === 'mess_report' || post.type === 'mess_report') {
    const progress = meta.progressPct;
    const isGood = meta.overallVerdict === 'good';
    const isAvg = meta.overallVerdict === 'average';
    const barColor = isGood
      ? 'bg-[#0B5D3B]'
      : isAvg
      ? 'bg-[#D97706]'
      : 'bg-[#DC2626]';
    const verdictBadgeClass = isGood
      ? 'bg-[#EAF4EE] text-[#0B5D3B] dark:bg-[#173025] dark:text-[#6EE7B7]'
      : isAvg
      ? 'bg-[#FFFBEB] text-[#B45309] dark:bg-[#33260C] dark:text-[#FCD34D]'
      : 'bg-[#FEF2F2] text-[#DC2626] dark:bg-[#311618] dark:text-[#FCA5A5]';

    return (
      <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] overflow-hidden">
        <div className="px-3.5 py-2.5 bg-gradient-to-r from-[#0B5D3B] to-[#063D27] text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BarChart3 className="w-4 h-4 text-[#FDBA74] shrink-0" />
            <span className="text-xs font-extrabold truncate">
              {bi('অফিশিয়াল মেস রিপোর্ট (সমষ্টিগত)', 'Official Mess Report (Aggregate)')}
            </span>
          </div>
          {meta.messNumber && (
            <span className="text-[11px] font-bold bg-white/15 px-2 py-0.5 rounded-md tabular-nums shrink-0">
              #{meta.messNumber}
            </span>
          )}
        </div>

        <div className="p-3.5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <button
                type="button"
                disabled={!meta.messId || !onOpenMessById}
                onClick={() =>
                  meta.messId && onOpenMessById?.(meta.messId, meta.messName, meta.area)
                }
                className={`text-sm font-extrabold text-[#14201A] dark:text-[#EDF3EF] truncate text-left ${
                  meta.messId && onOpenMessById ? 'hover:underline cursor-pointer' : ''
                }`}
              >
                {meta.messName || post.title}
              </button>
              {meta.area && (
                <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">{meta.area}</p>
              )}
            </div>
            <span className={`shrink-0 text-[11px] font-extrabold px-2.5 py-1 rounded-lg ${verdictBadgeClass}`}>
              {meta.perfLabel ||
                (isGood
                  ? bi('ভালো', 'Good')
                  : isAvg
                  ? bi('মধ্যম', 'Average')
                  : bi('উন্নতি দরকার', 'Needs work'))}
            </span>
          </div>

          {/* Progress Bar */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs font-bold tabular-nums">
              <span className="text-[#5B6B62] dark:text-[#9CB0A5]">
                {bi('সামগ্রিক অগ্রগতি', 'Overall progress')}
              </span>
              <span className="text-[#14201A] dark:text-[#EDF3EF]">{progress}%</span>
            </div>
            <div className="h-2.5 rounded-full bg-[#E3E9E4] dark:bg-[#24322B] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          {/* Aggregate Meal Rate Trend & Transparency pills */}
          {(meta.avgMealRate != null || meta.transparencyPct != null) && (
            <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
              {meta.avgMealRate != null && (
                <div className="rounded-lg bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] px-2.5 py-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('মিল রেট', 'Meal rate')}
                  </span>
                  <span className="font-extrabold text-[#14201A] dark:text-[#EDF3EF] inline-flex items-center gap-1">
                    ৳{meta.avgMealRate.toLocaleString(lang === 'en' ? 'en-US' : 'bn-BD')}
                    {meta.mealRateTrend === 'down' && <TrendingDown className="w-3.5 h-3.5 text-[#0B5D3B]" />}
                    {meta.mealRateTrend === 'up' && <TrendingUp className="w-3.5 h-3.5 text-[#DC2626]" />}
                    {meta.mealRateTrend === 'stable' && <Minus className="w-3.5 h-3.5 text-[#5B6B62]" />}
                  </span>
                </div>
              )}
              {meta.transparencyPct != null && (
                <div className="rounded-lg bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] px-2.5 py-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('স্বচ্ছতা', 'Transparency')}
                  </span>
                  <span className="font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7]">
                    {meta.transparencyPct}%
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Good / Bad breakdown */}
          {(meta.goodPoints || meta.badPoints) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {meta.goodPoints && (
                <div className="rounded-lg bg-[#EAF4EE]/80 dark:bg-[#13291F] px-2.5 py-2 space-y-0.5">
                  <p className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center gap-1">
                    <TrendingUp className="w-3.5 h-3.5" />
                    <span>{bi('ভালো দিক', 'Good points')}</span>
                  </p>
                  <p className="text-[#274034] dark:text-[#CFE5DA] leading-snug">
                    {meta.goodPoints}
                  </p>
                </div>
              )}
              {meta.badPoints && (
                <div className="rounded-lg bg-[#FEF2F2] dark:bg-[#2B1718] px-2.5 py-2 space-y-0.5">
                  <p className="font-bold text-[#C2410C] dark:text-[#FCA5A5] flex items-center gap-1">
                    <TrendingDown className="w-3.5 h-3.5" />
                    <span>{bi('উন্নতির প্রয়োজন', 'Needs work')}</span>
                  </p>
                  <p className="text-[#5B2929] dark:text-[#F5C6C6] leading-snug">
                    {meta.badPoints}
                  </p>
                </div>
              )}
            </div>
          )}

          {meta.messId && onOpenMessById && (
            <button
              type="button"
              onClick={() => onOpenMessById(meta.messId!, meta.messName, meta.area)}
              className="w-full min-h-[38px] rounded-lg bg-[#EAF4EE] dark:bg-[#173025] hover:bg-[#D7ECE0] dark:hover:bg-[#1F3E30] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>{bi('মেস প্রোফাইল ও সম্পূর্ণ রিপোর্ট দেখুন', 'View Mess Profile & Report')}</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  // === FEATURED MESS SPOTLIGHT ===
  if (meta.kind === 'featured_mess') {
    return (
      <div className="rounded-xl bg-gradient-to-br from-[#0B5D3B] via-[#094D31] to-[#063D27] text-white p-4 space-y-3 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#FDBA74] uppercase tracking-wide">
            <Award className="w-4 h-4" />
            <span>{bi('ফিচার্ড মেস স্পটলাইট', 'Featured Mess')}</span>
          </span>
          <Sparkles className="w-4 h-4 text-[#FDBA74]/80" />
        </div>
        <div className="space-y-0.5">
          <h4 className="text-base font-extrabold leading-snug">
            {meta.messName || post.title}
          </h4>
          <p className="text-xs text-white/80">
            {meta.area}
            {meta.perfLabel ? ` · ${meta.perfLabel}` : ''}
          </p>
        </div>
        {meta.messId && onOpenMessById && (
          <button
            type="button"
            onClick={() => onOpenMessById(meta.messId!, meta.messName, meta.area)}
            className="w-full min-h-[40px] rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{bi('মেস প্রোফাইল দেখুন', 'Open Mess Profile')}</span>
          </button>
        )}
      </div>
    );
  }

  // === POLL ===
  if (meta.kind === 'poll' && meta.options.length >= 2) {
    return (
      <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7]">
          <span className="inline-flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5" />
            <span>{bi('কমিউনিটি পোল — আপনার মতামত দিন', 'Community Poll — pick an option')}</span>
          </span>
          {meta.endDate && (
            <span className="text-[10px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
              {bi(`শেষ তারিখ: ${meta.endDate}`, `Ends: ${meta.endDate}`)}
            </span>
          )}
        </div>
        <div className="space-y-2">
          {meta.options.map((opt, idx) => {
            const picked = selectedPollIdx === idx;
            return (
              <button
                key={`${opt}-${idx}`}
                type="button"
                onClick={() => handleVote(idx)}
                className={`w-full min-h-[40px] px-3.5 py-2 rounded-xl border text-left text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                  picked
                    ? 'bg-[#EAF4EE] dark:bg-[#173025] border-[#0B5D3B] text-[#0B5D3B] dark:text-[#6EE7B7]'
                    : 'bg-white dark:bg-[#17211C] border-[#E3E9E4] dark:border-[#2A3830] text-[#14201A] dark:text-[#EDF3EF] hover:border-[#0B5D3B]/40'
                }`}
              >
                <span className="min-w-0 break-words">{opt}</span>
                {picked && <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0B5D3B] dark:text-[#6EE7B7]" />}
              </button>
            );
          })}
        </div>
        {selectedPollIdx !== null && (
          <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
            {bi(
              'আপনার পছন্দ সংরক্ষিত হয়েছে। মতামত জানাতে মন্তব্য করুন।',
              'Your choice is saved. Share your thoughts in the comments.'
            )}
          </p>
        )}
      </div>
    );
  }

  // === ANNOUNCEMENT / NOTICE ===
  if (meta.kind === 'announcement' || meta.kind === 'notice') {
    const isNotice = meta.kind === 'notice';
    return (
      <div
        className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 ${
          isNotice
            ? 'bg-[#EFF6FF] dark:bg-[#102033] border-[#BFDBFE] dark:border-[#1E3A5F]'
            : 'bg-[#EAF4EE] dark:bg-[#142B21] border-[#0B5D3B]/25'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 text-xs font-extrabold">
          {isNotice ? (
            <Bell className="w-4 h-4 text-[#1D4ED8] dark:text-[#93C5FD] shrink-0" />
          ) : (
            <Megaphone className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
          )}
          <span
            className={
              isNotice
                ? 'text-[#1E3A8A] dark:text-[#BFDBFE] truncate'
                : 'text-[#0B5D3B] dark:text-[#A7F3D0] truncate'
            }
          >
            {meta.badge || (isNotice ? bi('অফিশিয়াল নোটিশ', 'Official Notice') : bi('প্ল্যাটফর্ম ঘোষণা', 'Announcement'))}
          </span>
        </div>
        {safeLink && (
          <a
            href={safeLink}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 inline-flex items-center gap-1 text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline whitespace-nowrap"
          >
            <span>{meta.btnLabel || bi('বিস্তারিত', 'Learn more')}</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>
    );
  }

  // === SHARED POST PREVIEW CARD ===
  if (meta.kind === 'shared_post' && meta.sharedPreview) {
    const sp = meta.sharedPreview;
    return (
      <div className="rounded-xl border border-[#E3E9E4] dark:border-[#2A3830] bg-[#F7F8F5] dark:bg-[#101814] overflow-hidden">
        <div className="px-3 py-1.5 bg-[#EEF2EF] dark:bg-[#1A2620] border-b border-[#E3E9E4] dark:border-[#2A3830] flex items-center gap-1.5 text-[11px] font-bold text-[#405248] dark:text-[#B9C8BF]">
          <Repeat2 className="w-3.5 h-3.5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
          <span className="truncate">
            {bi('শেয়ার করা মূল পোস্ট', 'Shared original post')}
            {sp.origAuthor ? ` · ${sp.origAuthor}` : ''}
          </span>
        </div>
        {sp.origPhoto && (
          <img
            src={sp.origPhoto}
            alt={sp.origTitle || sp.origAuthor}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-full max-h-52 object-cover bg-[#E9EEEB] dark:bg-[#16211B]"
          />
        )}
        <div className="p-3 space-y-1">
          {sp.origTitle && (
            <h4 className="text-[13.5px] font-extrabold text-[#14201A] dark:text-[#EDF3EF] leading-snug line-clamp-2">
              {sp.origTitle}
            </h4>
          )}
          {sp.origBody && (
            <p className="text-xs text-[#405248] dark:text-[#B9C8BF] leading-relaxed line-clamp-3 whitespace-pre-wrap">
              {sp.origBody}
            </p>
          )}
          {sp.origArea && (
            <div className="pt-0.5 flex items-center gap-1 text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
              <MapPin className="w-3 h-3 shrink-0" />
              <span>{sp.origArea}</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  return null;
};
