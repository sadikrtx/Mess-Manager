import { collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebase';

const MAX_ERRORS_PER_SESSION = 5;
const DEDUPE_WINDOW_MS = 30_000;

let sessionLoggedCount = 0;
const recentFingerprints = new Map<string, number>();

function sanitizeRoute(raw: string): string {
  try {
    const clean = raw.split('?')[0].split('#')[0];
    return clean.slice(0, 120) || '/';
  } catch {
    return '/';
  }
}

function sanitizeMessage(raw: unknown): string {
  const str =
    raw instanceof Error
      ? raw.message || raw.name || 'Unknown error'
      : typeof raw === 'string'
        ? raw
        : 'Unknown error';
  // Redact email addresses to avoid accidentally logging user PII
  return str.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[email]').trim().slice(0, 300) || 'Unknown error';
}

export function captureClientError(params: {
  error: unknown;
  source: 'boundary' | 'window' | 'promise' | 'manual';
}): void {
  if (typeof window === 'undefined') return;
  if (sessionLoggedCount >= MAX_ERRORS_PER_SESSION) return;

  const message = sanitizeMessage(params.error);
  const now = Date.now();
  const prev = recentFingerprints.get(message);
  if (prev && now - prev < DEDUPE_WINDOW_MS) return;

  // Ignore noisy benign ResizeObserver / Vite HMR / extension messages
  if (
    /ResizeObserver loop|WebSocket|chrome-extension:|Script error\.?$/i.test(message)
  ) {
    return;
  }

  recentFingerprints.set(message, now);
  sessionLoggedCount += 1;

  const stack =
    params.error instanceof Error && typeof params.error.stack === 'string'
      ? params.error.stack.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[email]').slice(0, 1200)
      : '';
  const route = sanitizeRoute(window.location.pathname);
  const userAgent =
    typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
      ? navigator.userAgent.slice(0, 160)
      : 'unknown';

  const logRef = doc(collection(db, 'clientErrorLogs'));
  void setDoc(logRef, {
    message,
    stack,
    route,
    source: params.source,
    resolved: false,
    userAgent,
    createdAt: serverTimestamp(),
  }).catch(() => {
    // Never cascade failures while reporting an error
  });
}
