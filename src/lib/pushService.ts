import { getMessaging, getToken, isSupported } from 'firebase/messaging';
import { app } from './firebase';
import type { FcmTokenRecord } from './i18n';
import { saveUserFcmToken } from './userProfile';

export type BrowserPushPermission = 'default' | 'granted' | 'denied' | 'unsupported';

export interface DevicePushStatus {
  browserSupported: boolean;
  permission: BrowserPushPermission;
  vapidConfigured: boolean;
  /**
   * Honest flag: this build has no deployed Cloud Functions / server-side FCM sender yet.
   * We never claim push delivery is live when no server can send FCM messages.
   */
  serverDeliveryReady: boolean;
  savedTokenCount: number;
}

const VAPID_KEY = (import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined)?.trim() || '';

export function getDevicePushStatus(savedTokens?: FcmTokenRecord[]): DevicePushStatus {
  const browserSupported =
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator;

  const permission: BrowserPushPermission = !browserSupported
    ? 'unsupported'
    : (Notification.permission as BrowserPushPermission);

  return {
    browserSupported,
    permission,
    vapidConfigured: VAPID_KEY.length > 10,
    serverDeliveryReady: false,
    savedTokenCount: savedTokens?.length ?? 0,
  };
}

function getShortDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web';
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return 'Android Browser';
  if (/iphone|ipad|ipod/i.test(ua)) return 'iOS Safari';
  if (/mac/i.test(ua)) return 'Mac Browser';
  if (/win/i.test(ua)) return 'Windows Browser';
  return 'Web Browser';
}

/**
 * Only called explicitly when user taps the Device Push control in Settings (NEVER on first open).
 * Requests browser Notification permission and, if VITE_FIREBASE_VAPID_KEY is configured,
 * obtains and stores an FCM registration token on users/{uid}.fcmTokens.
 */
export async function requestDevicePushSetup(
  uid: string,
  existingTokens: FcmTokenRecord[]
): Promise<{
  permission: BrowserPushPermission;
  tokenSaved: boolean;
  updatedTokens: FcmTokenRecord[];
}> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { permission: 'unsupported', tokenSaved: false, updatedTokens: existingTokens };
  }

  let permission = Notification.permission as BrowserPushPermission;
  if (permission === 'default') {
    permission = (await Notification.requestPermission()) as BrowserPushPermission;
  }

  if (permission !== 'granted') {
    return { permission, tokenSaved: false, updatedTokens: existingTokens };
  }

  if (!VAPID_KEY) {
    // Honest: permission granted, but VAPID key & FCM backend sender are not configured in this build.
    return { permission: 'granted', tokenSaved: false, updatedTokens: existingTokens };
  }

  try {
    const supported = await isSupported();
    if (!supported) {
      return { permission: 'granted', tokenSaved: false, updatedTokens: existingTokens };
    }
    const messaging = getMessaging(app);
    const swReg = await navigator.serviceWorker.ready;
    const token = await getToken(messaging, {
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration: swReg,
    });
    if (token) {
      const updated = await saveUserFcmToken(uid, existingTokens, {
        token,
        device: getShortDeviceLabel(),
        updatedAt: Date.now(),
      });
      return { permission: 'granted', tokenSaved: true, updatedTokens: updated };
    }
  } catch (err) {
    console.warn('FCM token retrieval unavailable:', err);
  }

  return { permission: 'granted', tokenSaved: false, updatedTokens: existingTokens };
}
