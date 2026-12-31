import React, { useId } from 'react';

export const XADIK_URL = 'https://xadik-bd.web.app';

/**
 * Routes where the footer credit must stay hidden:
 * payment/money-transfer screens and full-height fixed-composer chat.
 */
function normalizeDemoPrefix(pathname: string): string {
  if (pathname === '/demo') return '/app';
  if (pathname.startsWith('/demo/')) return `/app/${pathname.slice('/demo/'.length)}`;
  return pathname;
}

export function isPaymentOrExcludedFooterRoute(pathname: string): boolean {
  const p = normalizeDemoPrefix(pathname.toLowerCase());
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
  const clean = normalizeDemoPrefix(pathname.replace(/\/+$/, '') || '/');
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
 * Signature "hairline — Developed by 𝕏ADIK — hairline" footer credit.
 * Combines a crisp custom double-struck hollow 𝕏 monogram with smaller
 * baseline-aligned uppercase ADIK lettering for a cohesive luxury wordmark.
 */
export const DevelopedByXadik: React.FC<DevelopedByXadikProps> = ({
  mobileBottomNavOffset = false,
  className = '',
}) => {
  const reactId = useId().replace(/:/g, '');
  const xAccentId = `xadik-x-accent-${reactId}`;
  const xMetalId = `xadik-x-metal-${reactId}`;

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
          <span className="xadik-lockup" aria-hidden="true">
            <svg
              className="xadik-monogram-x"
              viewBox="0 0 24 22"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              focusable="false"
            >
              <defs>
                <linearGradient
                  id={xAccentId}
                  x1="2"
                  y1="1.5"
                  x2="22"
                  y2="20.5"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0%" className="xadik-accent-start" />
                  <stop offset="50%" className="xadik-accent-mid" />
                  <stop offset="100%" className="xadik-accent-end" />
                </linearGradient>
                <linearGradient
                  id={xMetalId}
                  x1="2"
                  y1="1.5"
                  x2="22"
                  y2="20.5"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0%" className="xadik-metal-start" />
                  <stop offset="55%" className="xadik-metal-mid" />
                  <stop offset="100%" className="xadik-metal-end" />
                </linearGradient>
              </defs>
              {/* Crisp opposing counter-arms connecting to the outer walls */}
              <polygon
                points="19.4,1.5 21.6,1.5 14.4,9.55 13.43,8.17"
                fill={`url(#${xMetalId})`}
              />
              <polygon
                points="2.4,20.5 4.6,20.5 10.57,13.83 9.6,12.45"
                fill={`url(#${xMetalId})`}
              />
              {/* Authentic double-struck hollow 𝕏 ribbon */}
              <path
                d="M 2.0 1.5 H 8.8 L 22.0 20.5 H 15.2 Z M 4.8 2.8 H 7.8 L 19.2 19.2 H 16.2 Z"
                fillRule="evenodd"
                fill={`url(#${xAccentId})`}
                className="xadik-accent-layer"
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
