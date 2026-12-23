import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { isFirestoreInternalAssertionError } from './lib/firebase';
import { captureClientError } from './lib/errorLogger';

const ASSERTION_RELOAD_KEY = 'mm_fs_assertion_reload_ts';
const RELOAD_COOLDOWN_MS = 30_000;

let assertionHandled = false;

function handleFirestoreAssertionCrash(reason: unknown): void {
  if (assertionHandled || !isFirestoreInternalAssertionError(reason)) {
    return;
  }
  assertionHandled = true;
  try {
    const lastTs = Number(window.sessionStorage.getItem(ASSERTION_RELOAD_KEY) || '0');
    const now = Date.now();
    if (!lastTs || now - lastTs > RELOAD_COOLDOWN_MS) {
      window.sessionStorage.setItem(ASSERTION_RELOAD_KEY, String(now));
      window.location.reload();
    }
  } catch {
    // sessionStorage unavailable — let ErrorBoundary show manual reload UI
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('error', (event) => {
    if (isFirestoreInternalAssertionError(event.error ?? event.message)) {
      event.preventDefault();
      handleFirestoreAssertionCrash(event.error ?? event.message);
      return;
    }
    captureClientError({ error: event.error ?? event.message, source: 'window' });
  });
  window.addEventListener('unhandledrejection', (event) => {
    if (isFirestoreInternalAssertionError(event.reason)) {
      event.preventDefault();
      handleFirestoreAssertionCrash(event.reason);
      return;
    }
    captureClientError({ error: event.reason, source: 'promise' });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
