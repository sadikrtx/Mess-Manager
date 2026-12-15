import defaultFirebaseConfig from '../../firebase-applet-config.json';

export type AppEnvironment = 'test' | 'production';

export interface FirebaseWebConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
}

const TEST_HOST_MARKERS = [
  'test',
  'gen-lang',
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  'ais-dev',
  'ais-pre',
  '.run.app',
  'preview',
  'staging',
  'webcontainer',
  'aistudio',
  'ngrok',
  'vercel.app',
  'netlify.app',
  'pages.dev',
];

/**
 * Detects whether the current host is a TEST/preview environment or PRODUCTION.
 * Fail-safe: if detection is ever uncertain (SSR, empty host, IP, no dot), returns 'test'.
 */
export function detectEnvironment(hostnameOverride?: string): AppEnvironment {
  try {
    const rawHost =
      hostnameOverride !== undefined
        ? hostnameOverride
        : typeof window !== 'undefined' && window.location
          ? window.location.hostname
          : '';

    const host = rawHost.trim().toLowerCase();

    // Fail-safe: empty, missing TLD, or raw IPv4/IPv6 => TEST
    if (!host || !host.includes('.') || /^[0-9.:[\]]+$/.test(host)) {
      return 'test';
    }

    // Subdomain dev/test prefixes or known preview/test domains => TEST
    if (host.startsWith('dev.') || host.startsWith('beta.')) {
      return 'test';
    }

    for (const marker of TEST_HOST_MARKERS) {
      if (host.includes(marker)) {
        return 'test';
      }
    }

    return 'production';
  } catch {
    return 'test';
  }
}

export const APP_ENV: AppEnvironment = detectEnvironment();
export const IS_TEST_ENV: boolean = APP_ENV === 'test';
export const ENV_BAR_HEIGHT_PX = IS_TEST_ENV ? 28 : 0;

/**
 * Centralized Firebase config provider.
 * A separate production Firebase config can be dropped in here later without touching any screen.
 */
export function getFirebaseConfig(): FirebaseWebConfig {
  return defaultFirebaseConfig as FirebaseWebConfig;
}

/**
 * Formats document.title with the [TEST] prefix in test/preview environments.
 */
export function formatDocumentTitle(baseTitle: string): string {
  const clean = baseTitle.replace(/^\[TEST\]\s*/, '');
  return IS_TEST_ENV ? `[TEST] ${clean}` : clean;
}
