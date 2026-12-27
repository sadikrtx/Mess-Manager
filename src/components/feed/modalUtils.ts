import { useEffect } from 'react';
import type { UnifiedFeedItem } from '../../lib/feedEngine';

let bodyLockCount = 0;
let savedBodyOverflow = '';

/**
 * Ref-counted body scroll lock so nested dialogs (e.g. SignInSheet over MessProfileModal)
 * never unlock scrolling prematurely when the inner dialog closes.
 */
export function useModalBodyLock(locked: boolean): void {
  useEffect(() => {
    if (!locked || typeof document === 'undefined') return;
    if (bodyLockCount === 0) {
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    bodyLockCount += 1;
    return () => {
      bodyLockCount = Math.max(0, bodyLockCount - 1);
      if (bodyLockCount === 0) {
        document.body.style.overflow = savedBodyOverflow;
        savedBodyOverflow = '';
      }
    };
  }, [locked]);
}

export function useEscapeKey(active: boolean, onEscape: () => void): void {
  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onEscape();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, onEscape]);
}

export function getRawPostId(item: UnifiedFeedItem): string {
  return item.kind === 'tolet' ? item.tolet.id : item.post.id;
}

export function getPostDetailPath(item: UnifiedFeedItem): string {
  return `/post/${encodeURIComponent(getRawPostId(item))}`;
}

export function getPostShareUrl(item: UnifiedFeedItem): string {
  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://messfamily.web.app';
  return `${origin}${getPostDetailPath(item)}`;
}

const SCROLL_KEY_PREFIX = 'mf_feed_scroll_';

export function saveFeedScrollPosition(routeKey: string): void {
  try {
    sessionStorage.setItem(`${SCROLL_KEY_PREFIX}${routeKey}`, String(window.scrollY || 0));
  } catch {
    // ignore storage errors
  }
}

export function consumeFeedScrollPosition(routeKey: string): number | null {
  try {
    const raw = sessionStorage.getItem(`${SCROLL_KEY_PREFIX}${routeKey}`);
    if (raw === null) return null;
    sessionStorage.removeItem(`${SCROLL_KEY_PREFIX}${routeKey}`);
    const val = Number(raw);
    return Number.isFinite(val) && val > 0 ? val : null;
  } catch {
    return null;
  }
}
