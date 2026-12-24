import React, { useId } from 'react';

export const XADIK_URL = 'https://xadik-bd.web.app';

/**
 * Routes where the footer credit must stay hidden:
 * payment/money-transfer screens and full-height fixed-composer chat.
 */
export function isPaymentOrExcludedFooterRoute(pathname: string): boolean {
  const p = pathname.toLowerCase();
  return (
    p.startsWith('/app/deposits') ||
    p.startsWith('/app/settle') ||
    p.startsWith('/app/chat') ||
    p.startsWith('/payment') ||
    p.startsWith('/checkout') ||
    p.includes('/payment') ||
    p.includes('/checkout')
  );
}

/**
 * Inner app routes that render a fixed 64px mobile bottom navigation bar.
 * On those routes, the footer adds bottom clearance so it never overlaps nav items.
 */
export function hasMobileBottomNavRoute(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return (
    clean === '/app' ||
    clean === '/app/home' ||
    clean === '/app/meal' ||
    clean === '/app/meals' ||
    clean === '/app/bazar' ||
    clean === '/app/hisab' ||
    clean === '/app/more' ||
    clean === '/app/feed' ||
    clean === '/app/my'
  );
}

interface DevelopedByXadikProps {
  /** Adds bottom clearance on mobile (< lg) so credit sits above fixed 64px bottom nav. */
  mobileBottomNavOffset?: boolean;
  /** Optional wrapper padding/margin adjustment. */
  className?: string;
}

/**
 * Studio-grade "hairline — Developed by [X]ADIK — hairline" footer credit.
 * Combines a crisp inline geometric X monogram with tracked Outfit display type;
 * zero external images, balanced optical midline in light & dark modes.
 */
export const DevelopedByXadik: React.FC<DevelopedByXadikProps> = ({
  mobileBottomNavOffset = false,
  className = '',
}) => {
  const reactId = useId().replace(/:/g, '');
  const gradId = `xadik-x-grad-${reactId}`;

  const spacingClass = mobileBottomNavOffset
    ? 'pt-4 pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))] lg:pt-4 lg:pb-5'
    : 'py-4';

  return (
    <div
      data-testid="xadik-footer-credit"
      className={`w-full px-4 flex items-center justify-center ${spacingClass} ${className}`}
    >
      <div className="xadik-credit-row">
        <span aria-hidden="true" className="xadik-hairline xadik-hairline-left" />
        <span className="xadik-credit-label">Developed by</span>
        <a
          href={XADIK_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="XADIK — opens in a new tab"
          className="xadik-wordmark-link"
        >
          <span className="xadik-wordmark" aria-hidden="true">
            <svg
              className="xadik-monogram-x"
              viewBox="0 0 24 22"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              focusable="false"
            >
              <defs>
                <linearGradient
                  id={gradId}
                  x1="2.5"
                  y1="2"
                  x2="21.5"
                  y2="20"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0%" className="xadik-stop-start" />
                  <stop offset="52%" className="xadik-stop-mid" />
                  <stop offset="100%" className="xadik-stop-end" />
                </linearGradient>
              </defs>
              {/* Primary sweeping diagonal */}
              <polygon
                points="2.5,2 7.8,2 21.5,20 16.2,20"
                fill={`url(#${gradId})`}
                className="xadik-x-primary"
              />
              {/* Symmetric split cross-wings with crisp 1.6px negative-space cut */}
              <polygon
                points="16.2,2 21.5,2 15.45,9.95 12.8,6.47"
                fill={`url(#${gradId})`}
                className="xadik-x-wing"
              />
              <polygon
                points="2.5,20 7.8,20 11.2,15.53 8.55,12.05"
                fill={`url(#${gradId})`}
                className="xadik-x-wing"
              />
            </svg>
            <span className="xadik-letters-adik">ADIK</span>
          </span>
        </a>
        <span aria-hidden="true" className="xadik-hairline xadik-hairline-right" />
      </div>
    </div>
  );
};
