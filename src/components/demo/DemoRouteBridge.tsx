import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import {
  DEMO_NOTICE_LINE_BN,
  DEMO_NOTICE_LINE_EN,
  isDemoBlockedPath,
  isDemoMode,
  setDemoMode,
  toDemoPath,
} from '../../lib/demoState';
import { reseedDemoFirestoreStore, resetDemoFirestoreStore } from '../../lib/demoFirestoreDb';

const PUBLIC_EXIT_PREFIXES = ['/areas', '/area/', '/find-seat', '/post/', '/privacy', '/terms'];

function isPublicExitRoute(pathname: string): boolean {
  if (pathname === '/' || pathname === '/login') return true;
  return PUBLIC_EXIT_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * Synchronizes URL routing with the isolated client-side demo store:
 * - Entering /demo or /demo/* seeds a fresh in-memory mess snapshot (never touches Firestore).
 * - Internal /app/* links clicked inside real components rewrite transparently to /demo/*.
 * - Real-world side-effect routes (/admin, /join/*, /app/feed, /app/to-let, /app/create-mess, /app/join)
 *   are blocked while demo mode is active and show the honest demo notice line.
 * - Navigating back to public pages exits demo mode and wipes all session edits.
 */
export const DemoRouteBridge: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { lang } = usePreferences();
  const { showToast } = useToast();
  const lastBlockedRef = useRef<string>('');

  const pathname = location.pathname;
  const isDemoRoute = pathname === '/demo' || pathname.startsWith('/demo/');

  useLayoutEffect(() => {
    if (isDemoRoute) {
      if (isDemoBlockedPath(pathname)) {
        if (!isDemoMode()) {
          reseedDemoFirestoreStore();
          setDemoMode(true, 'manager');
        }
        if (lastBlockedRef.current !== pathname) {
          lastBlockedRef.current = pathname;
          showToast(lang === 'en' ? DEMO_NOTICE_LINE_EN : DEMO_NOTICE_LINE_BN);
        }
        navigate('/demo', { replace: true });
        return;
      }

      if (!isDemoMode()) {
        reseedDemoFirestoreStore();
        setDemoMode(true, 'manager');
      }
      lastBlockedRef.current = '';
      return;
    }

    if (isDemoMode()) {
      if (isPublicExitRoute(pathname)) {
        setDemoMode(false);
        resetDemoFirestoreStore();
        lastBlockedRef.current = '';
        return;
      }

      if (isDemoBlockedPath(pathname)) {
        if (lastBlockedRef.current !== pathname) {
          lastBlockedRef.current = pathname;
          showToast(lang === 'en' ? DEMO_NOTICE_LINE_EN : DEMO_NOTICE_LINE_BN);
        }
        navigate('/demo', { replace: true });
        return;
      }

      if (pathname === '/app' || pathname.startsWith('/app/')) {
        const mapped = toDemoPath(pathname);
        navigate(`${mapped}${location.search || ''}${location.hash || ''}`, { replace: true });
      }
    }
  }, [isDemoRoute, pathname, location.search, location.hash, navigate, showToast, lang]);

  // Add subtle noindex robots meta while inside /demo and restore on exit (only if not TEST env).
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!isDemoRoute) return;
    let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const prevContent = robotsMeta?.getAttribute('content') ?? null;
    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.setAttribute('name', 'robots');
      document.head.appendChild(robotsMeta);
    }
    robotsMeta.setAttribute('content', 'noindex, nofollow');
    return () => {
      if (robotsMeta) {
        if (prevContent === null) {
          robotsMeta.remove();
        } else {
          robotsMeta.setAttribute('content', prevContent);
        }
      }
    };
  }, [isDemoRoute]);

  return null;
};
