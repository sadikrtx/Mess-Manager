import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, ShoppingBag, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import {
  dismissPromoForUser,
  getDismissedPromoIds,
  isSafePromoUrl,
  nextPromoRotationSeed,
  pickPromoForPlacement,
  type CrossPromoConfig,
  type CrossPromoItem,
} from '../lib/promoEngine';
import {
  recordPromoClick,
  recordPromoViewOnce,
  subscribeActivePromosForUsers,
  subscribePromoConfig,
} from '../lib/promoService';

interface PromoCardVisualProps {
  title: string;
  subtitle: string;
  buttonLabel: string;
  linkUrl: string;
  imageUrl?: string;
  preview?: boolean;
  onDismiss?: () => void;
  onClickAction?: () => void;
}

/**
 * Shared visual promo card used on both Home/Feed and inside the Admin mobile preview.
 */
export const PromoCardVisual: React.FC<PromoCardVisualProps> = ({
  title,
  subtitle,
  buttonLabel,
  linkUrl,
  imageUrl,
  preview = false,
  onDismiss,
  onClickAction,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const safeHref = isSafePromoUrl(linkUrl) ? linkUrl.trim() : '#';

  return (
    <aside
      aria-label={bn ? 'আমাদের পণ্য ও অফার' : 'Featured product'}
      className="relative rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft overflow-hidden transition-shadow hover:shadow-md"
    >
      {/* Subtle sponsored header row matching post card header rhythm */}
      <div className="px-4 pt-3 pb-2 flex items-center justify-between gap-2 border-b border-[#E3E9E4]/70 dark:border-[#2A3830]/80">
        <div className="flex items-center gap-2 min-w-0 text-xs text-[#5B6B62] dark:text-[#A7B8AE]">
          <span className="font-bold text-[#14201A] dark:text-[#EDF3EF] truncate">
            {bn ? 'আমাদের পণ্য' : 'Our Product'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="text-[#C2410C] dark:text-[#FDBA74] font-semibold whitespace-nowrap shrink-0">
            {bn ? 'স্পন্সরড' : 'Sponsored'}
          </span>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label={bn ? 'বন্ধ করুন' : 'Dismiss'}
            className="-mr-2 -my-1.5 min-w-[44px] min-h-[44px] rounded-full text-[#5B6B62] dark:text-[#A7B8AE] hover:bg-[#F7F8F5] dark:hover:bg-[#1E2A23] hover:text-[#14201A] dark:hover:text-[#EDF3EF] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div
        className={`p-4 flex gap-4 ${
          preview
            ? 'flex-row items-center'
            : 'flex-col sm:flex-row sm:items-center sm:justify-between'
        }`}
      >
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={title}
              loading="lazy"
              referrerPolicy="no-referrer"
              className={`rounded-2xl object-cover shrink-0 bg-[#F7F8F5] dark:bg-[#1E2A23] border border-[#E3E9E4] dark:border-[#2A3830] ${
                preview ? 'w-16 h-16' : 'w-20 h-20 sm:w-24 sm:h-20'
              }`}
            />
          ) : (
            <div
              className={`rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white flex items-center justify-center shrink-0 ${
                preview ? 'w-16 h-16' : 'w-20 h-20 sm:w-24 sm:h-20'
              }`}
            >
              <ShoppingBag className="w-7 h-7 text-[#FDBA74]" />
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="text-[15px] sm:text-base font-bold text-[#14201A] dark:text-[#EDF3EF] leading-snug line-clamp-2">
              {title || (bn ? 'পণ্যের শিরোনাম' : 'Product title')}
            </h3>
            {subtitle && (
              <p className="text-xs sm:text-[13px] text-[#5B6B62] dark:text-[#A7B8AE] leading-relaxed line-clamp-2">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        <div className="shrink-0">
          {preview ? (
            <span className="inline-flex min-h-[40px] items-center justify-center gap-1.5 px-4 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold whitespace-nowrap">
              <span>{buttonLabel || (bn ? 'দেখুন' : 'Visit')}</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </span>
          ) : (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onClickAction}
              className="w-full sm:w-auto inline-flex min-h-[44px] items-center justify-center gap-1.5 px-5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] active:scale-[0.98] text-white text-sm font-bold whitespace-nowrap shadow-sm transition-all"
            >
              <span>{buttonLabel || (bn ? 'দেখুন' : 'Visit')}</span>
              <ExternalLink className="w-4 h-4 shrink-0" />
            </a>
          )}
        </div>
      </div>
    </aside>
  );
};

interface CrossPromoCardProps {
  placement: 'home' | 'feed';
  className?: string;
}

/**
 * Non-intrusive, dismissible cross-promo card for Home or Feed.
 * Renders strictly null (zero layout gap) when global/promo is OFF, expired, or dismissed.
 * Shows max 1 promo per screen, rotating by configured order.
 */
export const CrossPromoCard: React.FC<CrossPromoCardProps> = ({
  placement,
  className = '',
}) => {
  const { user } = useAuth();
  const uid = user?.uid ?? null;

  const [config, setConfig] = useState<CrossPromoConfig | null>(null);
  const [promos, setPromos] = useState<CrossPromoItem[]>([]);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() =>
    getDismissedPromoIds(uid)
  );
  const [rotationSeed] = useState<number>(() => nextPromoRotationSeed(placement));
  const lastClickAtRef = useRef<number>(0);

  useEffect(() => {
    setDismissedIds(getDismissedPromoIds(uid));
  }, [uid]);

  useEffect(() => {
    const unsubCfg = subscribePromoConfig(setConfig);
    const unsubList = subscribeActivePromosForUsers(setPromos);
    return () => {
      unsubCfg();
      unsubList();
    };
  }, []);

  const selectedPromo = useMemo(() => {
    if (!config || !config.enabled || promos.length === 0) return null;
    return pickPromoForPlacement(
      promos,
      config.enabled,
      placement,
      dismissedIds,
      rotationSeed
    );
  }, [config, promos, placement, dismissedIds, rotationSeed]);

  // Count view strictly once per promo per placement per session
  useEffect(() => {
    if (!selectedPromo) return;
    recordPromoViewOnce(selectedPromo.id, placement);
  }, [selectedPromo?.id, placement]);

  if (!selectedPromo) return null;

  const handleDismiss = () => {
    const updated = dismissPromoForUser(selectedPromo.id, uid);
    setDismissedIds(new Set(updated));
  };

  const handleClick = () => {
    // Guard against accidental rapid double-fire so 1 tap = +1 count
    const now = Date.now();
    if (now - lastClickAtRef.current < 800) return;
    lastClickAtRef.current = now;
    recordPromoClick(selectedPromo.id);
  };

  return (
    <div className={className}>
      <PromoCardVisual
        title={selectedPromo.title}
        subtitle={selectedPromo.subtitle}
        buttonLabel={selectedPromo.buttonLabel}
        linkUrl={selectedPromo.linkUrl}
        imageUrl={selectedPromo.imageUrl}
        onDismiss={handleDismiss}
        onClickAction={handleClick}
      />
    </div>
  );
};
