import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  persistentSingleTabManager,
  type Firestore,
} from 'firebase/firestore';
import {
  getFirebaseConfig,
  IS_FIREBASE_CONFIGURED,
} from '../config/firebase';
import { APP_ENV } from './env';

const firebaseConfig = getFirebaseConfig();

const configuredDbId = firebaseConfig.firestoreDatabaseId?.trim();
const effectiveDatabaseId =
  configuredDbId && configuredDbId !== '(default)' ? configuredDbId : undefined;

export const app: FirebaseApp = IS_FIREBASE_CONFIGURED
  ? initializeApp(firebaseConfig)
  : (null as unknown as FirebaseApp);

/**
 * Initialize Firebase Auth with synchronous persistence ordering so reloads
 * never flash a null user before IndexedDB/localStorage restores the session.
 */
function createPersistentAuth(targetApp: FirebaseApp): Auth {
  if (!IS_FIREBASE_CONFIGURED) {
    return null as unknown as Auth;
  }
  try {
    return initializeAuth(targetApp, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    });
  } catch {
    const existing = getAuth(targetApp);
    setPersistence(existing, browserLocalPersistence).catch(() => {
      // Fallback silently if browser storage is restricted
    });
    return existing;
  }
}

/**
 * Explicitly pass firestoreDatabaseId when configured and enable IndexedDB
 * multi-tab offline persistence with safe fallback.
 * Note: Avoid `experimentalAutoDetectLongPolling` + boot `enableNetwork()` probes,
 * which can trigger duplicate watch-target responses (Firestore 13.x assertion ca9/b815).
 */
function createPersistentDb(): Firestore {
  if (!IS_FIREBASE_CONFIGURED) {
    return null as unknown as Firestore;
  }
  const initWithSettings = (
    settings: Parameters<typeof initializeFirestore>[1]
  ): Firestore =>
    effectiveDatabaseId
      ? initializeFirestore(app, settings, effectiveDatabaseId)
      : initializeFirestore(app, settings);

  try {
    return initWithSettings({
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    try {
      return initWithSettings({
        localCache: persistentLocalCache({
          tabManager: persistentSingleTabManager(undefined),
        }),
      });
    } catch {
      return effectiveDatabaseId
        ? getFirestore(app, effectiveDatabaseId)
        : getFirestore(app);
    }
  }
}

export const db: Firestore = createPersistentDb();
export const auth: Auth = createPersistentAuth(app);

const adminAppName = 'mm_admin_auth_app';
const existingAdminApp = getApps().find((a) => a.name === adminAppName);
export const adminApp: FirebaseApp = IS_FIREBASE_CONFIGURED
  ? (existingAdminApp || initializeApp(firebaseConfig, adminAppName))
  : (null as unknown as FirebaseApp);

export const adminAuth: Auth = createPersistentAuth(adminApp);

/**
 * Isolated Firestore instance bound to adminApp with memory-only cache so
 * admin queries never use the main user's credentials and never contend with
 * the main app's IndexedDB cache (avoiding cross-session drops and ca9/b815).
 */
function createAdminDb(): Firestore {
  if (!IS_FIREBASE_CONFIGURED) {
    return null as unknown as Firestore;
  }
  const settings = { localCache: memoryLocalCache() };
  try {
    return effectiveDatabaseId
      ? initializeFirestore(adminApp, settings, effectiveDatabaseId)
      : initializeFirestore(adminApp, settings);
  } catch {
    return effectiveDatabaseId
      ? getFirestore(adminApp, effectiveDatabaseId)
      : getFirestore(adminApp);
  }
}

export const adminDb: Firestore = createAdminDb();

// Keep Google Analytics OFF in test environment so test traffic never pollutes analytics.
// Only initialize when running in production with a non-empty measurementId.
export async function initProductionAnalyticsIfEnabled(): Promise<void> {
  if (
    !IS_FIREBASE_CONFIGURED ||
    APP_ENV !== 'production' ||
    !firebaseConfig.measurementId?.trim() ||
    typeof window === 'undefined'
  ) {
    return;
  }
  try {
    const analyticsMod = await import('firebase/analytics');
    const supported = await analyticsMod.isSupported();
    if (supported) {
      analyticsMod.getAnalytics(app);
    }
  } catch {
    // Ignore analytics errors gracefully (e.g. adblockers / unsupported environments)
  }
}

void initProductionAnalyticsIfEnabled();

export function createGoogleProvider(loginHint?: string): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  const params: Record<string, string> = { prompt: 'select_account' };
  if (loginHint && loginHint.trim()) {
    params.login_hint = loginHint.trim();
  }
  provider.setCustomParameters(params);
  return provider;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isFirestoreInternalAssertionError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : String(err ?? '');
  return (
    msg.includes('INTERNAL ASSERTION FAILED') &&
    (msg.includes('FIRESTORE') || msg.includes('b815') || msg.includes('ca9'))
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
