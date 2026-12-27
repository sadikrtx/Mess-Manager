import { APP_ENV, type AppEnvironment } from '../lib/env';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
  firestoreDatabaseId?: string;
}

/**
 * TEST Firebase project configuration (owner-provided `mess-manager-test`).
 * Public client web identifier (not a server secret).
 *
 * Database ID note:
 * `mess-manager-test` uses its `(default)` Firestore database (the previous
 * AI-Studio named database `ai-studio-bc48a77c-7256-473c-9438-5e2fb187bd44`
 * only existed on the AI Studio preview project and returned 404 here).
 * Override via VITE_FIREBASE_DATABASE_ID if a named database is used later.
 */
const TEST_FIREBASE_CONFIG_BASE: FirebaseWebConfig = {
  apiKey: "AIzaSyCv23NH5nePIn7C4K-SI_j2KXXsgy9yjZg",
  authDomain: "mess-manager-test.firebaseapp.com",
  projectId: "mess-manager-test",
  storageBucket: "mess-manager-test.firebasestorage.app",
  messagingSenderId: "597963200687",
  appId: "1:597963200687:web:5d46b095d6ff544ec0dc5a",
  measurementId: "",
  firestoreDatabaseId: "(default)",
};

// TODO owner: production Firebase config ekhane bosbe
const PRODUCTION_FIREBASE_CONFIG_BASE: FirebaseWebConfig = {
  apiKey: "",
  authDomain: "",
  projectId: "",
  storageBucket: "",
  messagingSenderId: "",
  appId: "",
  measurementId: "",
  firestoreDatabaseId: "",
};

function sanitizeEnvValue(raw: string): string {
  let v = raw.replace(/[\r\n]+/g, '').trim();
  // Strip accidental trailing commas or semicolons from pasted config objects
  v = v.replace(/[,;]+$/, '').trim();
  // Strip matching surrounding single or double quotes
  if (
    v.length >= 2 &&
    ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))
  ) {
    v = v.slice(1, -1).trim();
  }
  return v;
}

function sanitizeAuthDomain(raw: string): string {
  return sanitizeEnvValue(raw)
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '')
    .trim();
}

function readViteEnvVar(key: string): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> })
      .env;
    const raw = metaEnv?.[key];
    return typeof raw === 'string' ? sanitizeEnvValue(raw) : '';
  } catch {
    return '';
  }
}

function resolveWithEnvOverrides(base: FirebaseWebConfig): FirebaseWebConfig {
  const apiKey = readViteEnvVar('VITE_FIREBASE_API_KEY') || base.apiKey;
  const authDomain = sanitizeAuthDomain(
    readViteEnvVar('VITE_FIREBASE_AUTH_DOMAIN') || base.authDomain
  );
  const projectId =
    readViteEnvVar('VITE_FIREBASE_PROJECT_ID') || base.projectId;
  const storageBucket =
    readViteEnvVar('VITE_FIREBASE_STORAGE_BUCKET') || base.storageBucket;
  const messagingSenderId =
    readViteEnvVar('VITE_FIREBASE_MESSAGING_SENDER_ID') ||
    base.messagingSenderId;
  const appId = readViteEnvVar('VITE_FIREBASE_APP_ID') || base.appId;
  const measurementId =
    readViteEnvVar('VITE_FIREBASE_MEASUREMENT_ID') || base.measurementId || '';
  const firestoreDatabaseId =
    readViteEnvVar('VITE_FIREBASE_DATABASE_ID') ||
    base.firestoreDatabaseId ||
    '';

  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket,
    messagingSenderId,
    appId,
    measurementId,
    firestoreDatabaseId,
  };
}

export function isFirebaseConfigComplete(config: FirebaseWebConfig): boolean {
  return Boolean(
    config.apiKey.trim() &&
      config.authDomain.trim() &&
      config.projectId.trim() &&
      config.appId.trim()
  );
}

/**
 * Resolves active Firebase Web config strictly by detected environment.
 * Production NEVER falls back to TEST_FIREBASE_CONFIG_BASE.
 */
export function resolveFirebaseConfigForEnv(
  env: AppEnvironment = APP_ENV
): FirebaseWebConfig {
  if (env === 'production') {
    return resolveWithEnvOverrides(PRODUCTION_FIREBASE_CONFIG_BASE);
  }
  return resolveWithEnvOverrides(TEST_FIREBASE_CONFIG_BASE);
}

export const ACTIVE_FIREBASE_CONFIG: FirebaseWebConfig =
  resolveFirebaseConfigForEnv(APP_ENV);

export const IS_FIREBASE_CONFIGURED: boolean = isFirebaseConfigComplete(
  ACTIVE_FIREBASE_CONFIG
);

export function getFirebaseConfig(): FirebaseWebConfig {
  return ACTIVE_FIREBASE_CONFIG;
}
