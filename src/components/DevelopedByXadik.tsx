import React from 'react';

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
 * Pure CSS "hairline — Developed by XADIK — hairline" footer credit.
 * Uses zero images; readable in both light and dark modes.
 */
export const DevelopedByXadik: React.FC<DevelopedByXadikProps> = ({
  mobileBottomNavOffset = false,
  className = '',
}) => {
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
            <span className="xadik-letter-x">X</span>
            <span className="xadik-letters-adik">
              <span className="xadik-letter-a">
                <span className="xadik-metallic-text">A</span>
              </span>
              <span className="xadik-metallic-text">DIK</span>
            </span>
          </span>
        </a>
        <span aria-hidden="true" className="xadik-hairline xadik-hairline-right" />
      </div>
    </div>
  );
};
