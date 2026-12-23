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
      className="relative rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft overflow-hidden"
    >
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={bn ? 'বন্ধ করুন' : 'Dismiss'}
          className="absolute top-2 right-2 z-10 w-8 h-8 rounded-full bg-white/90 dark:bg-[#0D1612]/90 border border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62] dark:text-[#98ABA0] hover:text-[#14201A] dark:hover:text-white flex items-center justify-center shadow-sm cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}

      <div className="flex items-stretch gap-3 p-3 sm:p-3.5 pr-11">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={title}
            loading="lazy"
            className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl object-cover shrink-0 bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E]"
          />
        ) : (
          <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white flex items-center justify-center shrink-0">
            <ShoppingBag className="w-7 h-7 text-[#FDBA74]" />
          </div>
        )}

        <div className="min-w-0 flex-1 flex flex-col justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#F97316]">
              {bn ? 'স্পন্সরড · আমাদের পণ্য' : 'Sponsored · Our Product'}
            </div>
            <h3 className="text-sm sm:text-[15px] font-extrabold text-[#14201A] dark:text-[#ECF3EE] leading-snug line-clamp-2">
              {title || (bn ? 'পণ্যের শিরোনাম' : 'Product title')}
            </h3>
            {subtitle && (
              <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] leading-relaxed line-clamp-2">
                {subtitle}
              </p>
            )}
          </div>

          <div>
            {preview ? (
              <span className="inline-flex min-h-[34px] items-center gap-1.5 px-3.5 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold whitespace-nowrap">
                <span>{buttonLabel || (bn ? 'দেখুন' : 'Visit')}</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </span>
            ) : (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onClickAction}
                className="inline-flex min-h-[36px] items-center gap-1.5 px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] active:scale-[0.98] text-white text-xs font-bold whitespace-nowrap transition-all"
              >
                <span>{buttonLabel || (bn ? 'দেখুন' : 'Visit')}</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
            )}
          </div>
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
