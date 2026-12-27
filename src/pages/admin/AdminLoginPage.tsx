import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
} from 'lucide-react';
import { BrandIcon } from '../../components/BrandLogo';
import { DevelopedByXadik } from '../../components/DevelopedByXadik';
import { AdminTwoFactorChallenge } from '../../components/admin/AdminTwoFactorGate';
import { useAdminAuth } from '../../contexts/AdminAuthContext';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { ADMIN_ROLE_LABELS, type PlatformAdminRole } from '../../lib/adminConfig';
import { parseAdminUserAgent } from '../../lib/adminSecurityEngine';
import {
  createAdminSessionDoc,
  fetchAdminTwoFactorState,
} from '../../lib/adminSecurityService';
import {
  acceptSuperAdminTransfer,
  appendPlatformAudit,
  clearAdminSession,
  ensureSuperAdminConfigBootstrap,
  getAdminDenialDetails,
  hasValidAdminSession,
  resolveAdminAccess,
  startAdminSession,
  touchAdminLinkedUserLastActive,
  touchStaffLastLogin,
} from '../../lib/adminService';
import { mapAdminAuthError } from '../../lib/authErrors';
import { APP_ENV } from '../../lib/env';
import { getFirebaseConfig, IS_FIREBASE_CONFIGURED } from '../../config/firebase';
import { adminAuth } from '../../lib/firebase';
import { bi, type AppLanguage } from '../../lib/i18n';

/** Strip any raw Firebase `auth/...` codes or technical wrappers from UI messages. */
function sanitizePlainAuthMessage(raw: string, lang: AppLanguage): string {
  const cleaned = raw
    .replace(/\(\s*auth\/[a-z0-9-]+\s*\)/gi, '')
    .replace(/\bauth\/[a-z0-9-]+\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!cleaned || cleaned === 'কাজটি সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।') {
    return bi(
      lang,
      'লগইন যাচাই সম্পন্ন হয়নি। নেটওয়ার্ক দেখে Google দিয়ে আবার চেষ্টা করুন।',
      'Could not verify sign-in. Check your connection and try again with Google.'
    );
  }
  return cleaned;
}

function extractAdminErrorCode(err: unknown): string {
  if (err && typeof err === 'object') {
    const obj = err as { code?: unknown; name?: unknown; message?: unknown };
    if (typeof obj.code === 'string' && obj.code.trim()) {
      return obj.code.trim().slice(0, 80);
    }
    if (typeof obj.message === 'string') {
      const m = obj.message.match(/\b((?:auth|firestore|storage|firebase)\/[a-z0-9._-]+)\b/i);
      if (m?.[1]) return m[1].toLowerCase().slice(0, 80);
      const safeMsg = obj.message
        .replace(/AIza[A-Za-z0-9_-]+/g, '[redacted]')
        .replace(/\s{2,}/g, ' ')
        .trim()
        .slice(0, 80);
      const errName = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : 'error';
      if (safeMsg) return `${errName}: ${safeMsg}`.slice(0, 96);
    }
  }
  if (typeof err === 'string' && err.trim()) {
    return err.replace(/AIza[A-Za-z0-9_-]+/g, '[redacted]').trim().slice(0, 80);
  }
  return 'unknown-error';
}

function toPlainAdminAuthError(
  err: unknown,
  context: 'google' | 'login' | 'reset',
  lang: AppLanguage
): { message: string; code: string; popupFailed: boolean } {
  const rawCode = extractAdminErrorCode(err);
  const code =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : rawCode;
  const host =
    typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname
      : '';
  const isProd = APP_ENV === 'production';

  switch (code) {
    case 'auth/unauthorized-domain':
      return {
        message: bi(
          lang,
          host
            ? `এই ডোমেইনটি (${host}) Firebase Authorized domains তালিকায় অনুমোদিত নয়। Firebase Console → Authentication → Settings → Authorized domains এ এটি যোগ করুন।`
            : 'এই ডোমেইনটি Firebase Authorized domains তালিকায় অনুমোদিত নয়। Firebase Console-এ ডোমেইনটি অনুমোদন করুন।',
          host
            ? `This domain (${host}) is not in Firebase Authorized domains. Add it in Firebase Console → Authentication → Settings → Authorized domains.`
            : 'This domain is not authorized in Firebase Console. Add it under Authorized domains.'
        ),
        code,
        popupFailed: false,
      };

    case 'auth/popup-blocked':
      return {
        message: bi(
          lang,
          'ব্রাউজার Google পপ-আপ ব্লক করেছে। নিচের লিংক থেকে রিডাইরেক্ট দিয়ে লগইন করুন।',
          'Your browser blocked the Google pop-up. Use the redirect link below.'
        ),
        code,
        popupFailed: true,
      };

    case 'auth/popup-closed-by-user':
      return {
        message: bi(
          lang,
          'Google লগইন উইন্ডো বন্ধ করা হয়েছে। আবার চেষ্টা করুন অথবা নিচের রিডাইরেক্ট লিংক ব্যবহার করুন।',
          'The Google sign-in window was closed. Try again or use the redirect link below.'
        ),
        code,
        popupFailed: true,
      };

    case 'auth/cancelled-popup-request':
      return {
        message: bi(
          lang,
          'আগের Google লগইন অনুরোধটি বাতিল হয়েছে। আবার চেষ্টা করুন অথবা নিচের রিডাইরেক্ট লিংক ব্যবহার করুন।',
          'The previous Google sign-in request was cancelled. Try again or use the redirect link below.'
        ),
        code,
        popupFailed: true,
      };

    case 'auth/operation-not-supported-in-this-environment':
      return {
        message: bi(
          lang,
          'এই ব্রাউজারে Google পপ-আপ সমর্থিত নয়। নিচের লিংক থেকে রিডাইরেক্ট দিয়ে লগইন করুন।',
          'Google pop-up is not supported in this browser. Use the redirect link below.'
        ),
        code,
        popupFailed: true,
      };

    case 'auth/user-not-found':
      return {
        message: bi(
          lang,
          isProd
            ? 'এই ইমেইলে production account নেই — Google দিয়ে ঢুকুন'
            : 'এই ইমেইলে কোনো অ্যাকাউন্ট নেই — Google দিয়ে ঢুকুন',
          isProd
            ? 'No production account exists for this email — sign in with Google.'
            : 'No account exists for this email — sign in with Google.'
        ),
        code,
        popupFailed: false,
      };

    case 'auth/wrong-password':
      return {
        message: bi(
          lang,
          'পাসওয়ার্ড সঠিক নয়। আবার চেষ্টা করুন অথবা Google দিয়ে ঢুকুন।',
          'Incorrect password. Try again or sign in with Google.'
        ),
        code,
        popupFailed: false,
      };

    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
      if (context === 'login') {
        return {
          message: bi(
            lang,
            isProd
              ? 'এই ইমেইলে production account নেই বা পাসওয়ার্ড সঠিক নয় — Google দিয়ে ঢুকুন।'
              : 'ইমেইল বা পাসওয়ার্ড সঠিক নয় — Google দিয়ে ঢুকুন।',
            isProd
              ? 'No production account matches this email and password — sign in with Google.'
              : 'Incorrect email or password — sign in with Google.'
          ),
          code,
        popupFailed: false,
        };
      }
      break;

    case 'auth/network-request-failed':
      return {
        message: bi(
          lang,
          'নেটওয়ার্ক সমস্যার কারণে Firebase-এর সাথে সংযোগ হয়নি। ইন্টারনেট চেক করে আবার চেষ্টা করুন।',
          'Could not reach Firebase due to a network issue. Check your connection and try again.'
        ),
        code,
        popupFailed: false,
      };

    case 'auth/configuration-not-found':
    case 'auth/operation-not-allowed':
      return {
        message: bi(
          lang,
          'Firebase Console-এ এই লগইন পদ্ধতিটি চালু করা নেই (Authentication → Sign-in method থেকে Google ও Email/Password চালু করুন)।',
          'This sign-in provider is disabled in Firebase Console (enable Google and Email/Password under Authentication → Sign-in method).'
        ),
        code,
        popupFailed: false,
      };

    case 'auth/admin-restricted-operation':
      return {
        message: bi(
          lang,
          'এই Firebase প্রোজেক্টে এই লগইন পদ্ধতিটি সীমাবদ্ধ করা আছে। Google দিয়ে চেষ্টা করুন অথবা Console সেটিংস দেখুন।',
          'This sign-in operation is restricted in Firebase Console. Try Google or review project settings.'
        ),
        code,
        popupFailed: false,
      };

    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
    case 'auth/project-not-found':
      return {
        message: bi(
          lang,
          'Firebase প্রোজেক্ট কনফিগারেশন সঠিক নয়। production ডিপ্লয় ভ্যারিয়েবল যাচাই করুন।',
          'Firebase project configuration is invalid or mismatched. Check production deployment variables.'
        ),
        code,
        popupFailed: false,
      };

    case 'auth/too-many-requests':
      return {
        message: bi(
          lang,
          'অতিরিক্ত চেষ্টার কারণে লগইন সাময়িকভাবে বন্ধ আছে। কিছুক্ষণ পর আবার চেষ্টা করুন অথবা Google দিয়ে ঢুকুন।',
          'Too many failed attempts. Wait a moment and try again, or sign in with Google.'
        ),
        code,
        popupFailed: false,
      };

    case 'auth/user-disabled':
      return {
        message: bi(
          lang,
          'এই অ্যাডমিন অ্যাকাউন্টটি Firebase Auth-এ সাময়িকভাবে বন্ধ আছে।',
          'This admin account is disabled in Firebase Auth.'
        ),
        code,
        popupFailed: false,
      };

    case 'auth/web-storage-unsupported':
      return {
        message: bi(
          lang,
          'ব্রাউজারে স্টোরেজ বা কুকি বন্ধ আছে। ব্রাউজার সেটিংস চালু করে আবার চেষ্টা করুন।',
          'Browser storage or cookies are blocked. Enable them and try again.'
        ),
        code,
        popupFailed: false,
      };

    case 'auth/account-exists-with-different-credential':
      return {
        message: bi(
          lang,
          'এই ইমেইলটি ভিন্ন লগইন পদ্ধতিতে যুক্ত আছে। Google দিয়ে লগইন করার চেষ্টা করুন।',
          'This email is linked with a different sign-in method. Try signing in with Google.'
        ),
        code,
        popupFailed: false,
      };

    case 'auth/missing-or-invalid-nonce':
    case 'auth/invalid-oauth-provider':
    case 'auth/invalid-oauth-client-id':
      return {
        message: bi(
          lang,
          'Google OAuth সেটিংসে সমস্যা হয়েছে। Firebase Console-এ Google provider কনফিগারেশন যাচাই করুন।',
          'Google OAuth configuration error. Check Google provider settings in Firebase Console.'
        ),
        code,
        popupFailed: false,
      };

    case 'auth/internal-error':
      return {
        message: bi(
          lang,
          'Firebase সার্ভারে সাময়িক সমস্যা হয়েছে। কিছুক্ষণ পর Google দিয়ে আবার চেষ্টা করুন।',
          'A temporary Firebase error occurred. Please try Google sign-in again shortly.'
        ),
        code,
        popupFailed: false,
      };

    case 'firebase/config-missing':
      return {
        message: bi(
          lang,
          'এই বিল্ডে Firebase কনফিগারেশন অনুপস্থিত। production ভ্যারিয়েবল যাচাই করুন।',
          'Firebase configuration is missing in this build. Check production environment variables.'
        ),
        code,
        popupFailed: false,
      };

    case 'auth/argument-error':
      return {
        message: bi(
          lang,
          'Firebase লগইন অনুরোধে কনফিগারেশন ত্রুটি হয়েছে। production বিল্ডের Firebase ভ্যারিয়েবল যাচাই করুন।',
          'Firebase auth received invalid configuration arguments. Verify production Firebase variables.'
        ),
        code,
        popupFailed: false,
      };

    case 'auth/missing-initial-state':
      return {
        message: bi(
          lang,
          'Google রিডাইরেক্ট সেশন পাওয়া যায়নি (ব্রাউজার স্টোরেজ সীমাবদ্ধ হতে পারে)। আবার Google দিয়ে চেষ্টা করুন।',
          'Google redirect session state was missing (browser storage may be blocked). Please try Google sign-in again.'
        ),
        code,
        popupFailed: true,
      };

    case 'auth/redirect-cancelled-by-user':
      return {
        message: bi(
          lang,
          'Google রিডাইরেক্ট লগইন বাতিল হয়েছে। আবার চেষ্টা করুন।',
          'Google redirect sign-in was cancelled. Please try again.'
        ),
        code,
        popupFailed: false,
      };

    case 'auth/redirect-operation-pending':
      return {
        message: bi(
          lang,
          'একটি Google লগইন প্রক্রিয়া আগেই চালু আছে। কয়েক সেকেন্ড অপেক্ষা করে পেজ রিলোড করুন।',
          'A Google sign-in operation is already pending. Wait a moment and reload.'
        ),
        code,
        popupFailed: false,
      };

    case 'auth/quota-exceeded':
      return {
        message: bi(
          lang,
          'Firebase Auth কোটা সাময়িকভাবে পূর্ণ হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
          'Firebase Auth quota exceeded temporarily. Please try again shortly.'
        ),
        code,
        popupFailed: false,
      };

    case 'auth/cors-unsupported':
      return {
        message: bi(
          lang,
          'এই ব্রাউজারে Google পপ-আপ সমর্থিত নয়। রিডাইরেক্ট দিয়ে চেষ্টা করুন।',
          'This browser does not support Google pop-up requests. Try redirect sign-in.'
        ),
        code,
        popupFailed: true,
      };

    case 'auth/invalid-tenant-id':
      return {
        message: bi(
          lang,
          'Firebase tenant কনফিগারেশন সঠিক নয়।',
          'Firebase tenant configuration is invalid.'
        ),
        code,
        popupFailed: false,
      };

    case 'unauthenticated':
    case 'auth/unauthenticated':
      return {
        message: bi(
          lang,
          'সাইন-ইন টোকেন যাচাই করা যায়নি। আবার Google দিয়ে লগইন করুন।',
          'Authentication token could not be verified. Please sign in with Google again.'
        ),
        code,
        popupFailed: false,
      };

    case 'permission-denied':
      return {
        message: bi(
          lang,
          'এই অ্যাকাউন্টটির অ্যাডমিন ডাটাবেস অনুমতি পাওয়া যায়নি। অনুমোদিত সুপার অ্যাডমিন ইমেইল ও Firestore rules যাচাই করুন।',
          'Admin database permission was denied for this account. Verify the authorized Super Admin email and deployed Firestore rules.'
        ),
        code,
        popupFailed: false,
      };

    case 'failed-precondition':
    case 'invalid-argument':
    case 'not-found':
      return {
        message: bi(
          lang,
          'অ্যাডমিন ডাটাবেস অনুরোধটি সম্পন্ন হয়নি। Firestore কনফিগারেশন ও rules যাচাই করুন।',
          'Admin database request failed. Verify Firestore database configuration and rules.'
        ),
        code,
        popupFailed: false,
      };

    case 'unavailable':
    case 'deadline-exceeded':
      return {
        message: bi(
          lang,
          'অ্যাডমিন ডাটাবেস এই মুহূর্তে সাড়া দিচ্ছে না। নেটওয়ার্ক দেখে একটু পর আবার চেষ্টা করুন।',
          'The admin database is temporarily unreachable. Check your connection and try again.'
        ),
        code,
        popupFailed: false,
      };

    default:
      break;
  }

  const mapped = mapAdminAuthError(err, context, lang);
  return {
    message: sanitizePlainAuthMessage(mapped.message, lang),
    code: rawCode,
    popupFailed: mapped.suggestRedirect,
  };
}

export const AdminLoginPage: React.FC = () => {
  const {
    adminUser: user,
    adminAuthReady: authReady,
    pendingRedirectResult,
    consumePendingRedirectResult,
    signInWithGoogleAdmin,
    signInWithEmailAdmin,
    checkEmailProvidersAdmin,
    sendResetEmailAdmin,
    logoutAdmin: logout,
  } = useAdminAuth();
  const { lang } = usePreferences();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [popupFailed, setPopupFailed] = useState(false);

  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const activeProjectId = IS_FIREBASE_CONFIGURED ? getFirebaseConfig().projectId : '';

  const [pending2FA, setPending2FA] = useState<{
    uid: string;
    email: string;
    role: PlatformAdminRole;
  } | null>(null);
  const [pendingTransfer, setPendingTransfer] = useState<{
    email: string;
    requestedBy: string;
  } | null>(null);
  const [transferCode, setTransferCode] = useState('');
  const [transferError, setTransferError] = useState<string | null>(null);
  const [transferBusy, setTransferBusy] = useState(false);

  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const transferInputRef = useRef<HTMLInputElement | null>(null);
  const mountCheckedRef = useRef(false);

  const rawFrom = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;
  const redirectTarget =
    rawFrom && rawFrom.startsWith('/admin') && rawFrom !== '/admin/login' ? rawFrom : '/admin';

  // Clear stale auth errors/fields and noisy ?reason= on fresh mount/reload
  useEffect(() => {
    setEmail('');
    setPassword('');
    setErrorMsg(null);
    setErrorCode(null);
    setSuccessMsg(null);
    setEmailError(null);
    setPasswordError(null);
    setPopupFailed(false);
    if (searchParams.has('reason')) {
      const next = new URLSearchParams(searchParams);
      next.delete('reason');
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ensure a valid existing session redirects into admin, while stale unverified handles are cleared
  useEffect(() => {
    if (!authReady || mountCheckedRef.current) return;
    mountCheckedRef.current = true;
    if (pendingRedirectResult?.user || pendingRedirectResult?.error) return;
    if (user && hasValidAdminSession(user.uid)) {
      navigate(redirectTarget, { replace: true });
      return;
    }
    if (user && !hasValidAdminSession(user.uid)) {
      clearAdminSession(user.uid);
      void logout().catch(() => {
        // ignore cleanup error
      });
    }
  }, [authReady, user, pendingRedirectResult, logout, navigate, redirectTarget]);

  const finalizeAdminLogin = useCallback(
    async (
      uid: string,
      emailAddr: string,
      role: PlatformAdminRole,
      via2FA: 'none' | 'totp' | 'backup'
    ) => {
      if (role === 'super_admin') {
        const boot = await ensureSuperAdminConfigBootstrap(emailAddr);
        if (!boot.ok && boot.code !== 'unavailable' && boot.code !== 'deadline-exceeded') {
          clearAdminSession(uid);
          const mapped = toPlainAdminAuthError(
            boot.error ?? { code: boot.code },
            'google',
            lang
          );
          setErrorMsg(mapped.message);
          setErrorCode(boot.code);
          await logout().catch(() => {
            // ignore cleanup error
          });
          return;
        }
      }
      startAdminSession(uid);
      try {
        await createAdminSessionDoc({ uid, email: emailAddr, role });
      } catch {
        // non-blocking if session creation hits transient network issue
      }
      const dev = parseAdminUserAgent();
      void touchAdminLinkedUserLastActive(uid);
      void touchStaffLastLogin(emailAddr, role);
      void appendPlatformAudit({
        actorEmail: emailAddr,
        action: 'login_success',
        targetType: 'auth',
        details: `সফল অ্যাডমিন লগইন (${ADMIN_ROLE_LABELS[role]}) · ${dev.device} / ${dev.browser} (${dev.os})${via2FA === 'totp' ? ' · 2FA TOTP' : via2FA === 'backup' ? ' · 2FA Backup' : ''}`,
      });
      setPending2FA(null);
      navigate(redirectTarget, { replace: true });
    },
    [navigate, redirectTarget]
  );

  const completeAdminVerification = useCallback(
    async (explicitUser?: User | null) => {
      const currentUser = explicitUser ?? adminAuth.currentUser;
      if (!currentUser) {
        setErrorMsg(
          bi(lang, 'লগইন সম্পন্ন হয়নি। আবার চেষ্টা করুন।', 'Sign-in did not complete. Please try again.')
        );
        return;
      }

      const resolution = await resolveAdminAccess(currentUser, lang);
      if (!resolution.allowed) {
        clearAdminSession(currentUser.uid);
        setPending2FA(null);

        if (resolution.reasonCode === 'pending_super_admin_transfer' && resolution.pendingTransfer) {
          setPendingTransfer({
            email: resolution.email,
            requestedBy: resolution.pendingTransfer.requestedBy,
          });
          return;
        }

        if (resolution.email) {
          const dev = parseAdminUserAgent();
          void appendPlatformAudit({
            actorEmail: resolution.email,
            action: 'login_denied',
            targetType: 'auth',
            reason: resolution.reasonCode,
            details: `প্রবেশ প্রত্যাখ্যাত · ${dev.device} / ${dev.browser} (${dev.os})`,
          });
        }

        // Refuse non-admin / unauthorized account with plain Bangla message and sign out stale admin handle
        const denialMsg =
          resolution.reasonCode === 'not_allowlisted' || resolution.reasonCode === 'no_email'
            ? bi(
                lang,
                'এই অ্যাকাউন্টটির সুপার অ্যাডমিন অনুমতি নেই। অনুমোদিত অ্যাডমিন অ্যাকাউন্ট দিয়ে লগইন করুন।',
                'This account does not have Super Admin permission. Use an authorized admin account.'
              )
            : getAdminDenialDetails(
                resolution.reasonCode,
                resolution.email,
                lang,
                resolution.transferredToEmail
              ).message;

        setErrorMsg(sanitizePlainAuthMessage(denialMsg, lang));
        setErrorCode(resolution.reasonCode);
        setPendingTransfer(null);
        await logout().catch(() => {
          // ignore signOut failure
        });
        return;
      }

      setPendingTransfer(null);

      const twoFA = await fetchAdminTwoFactorState(resolution.email);
      if (twoFA.enabled) {
        setPending2FA({
          uid: currentUser.uid,
          email: resolution.email,
          role: resolution.role,
        });
        return;
      }

      await finalizeAdminLogin(currentUser.uid, resolution.email, resolution.role, 'none');
    },
    [finalizeAdminLogin, lang, logout]
  );

  // Consume Google signInWithRedirect return state only when triggered by real redirect flow
  useEffect(() => {
    if (!authReady || !pendingRedirectResult) return;
    const result = pendingRedirectResult;
    consumePendingRedirectResult();

    if (result.error) {
      const mapped = toPlainAdminAuthError(result.error, 'google', lang);
      setErrorMsg(mapped.message);
      setErrorCode(mapped.code);
      setPopupFailed(mapped.popupFailed);
      return;
    }

    if (result.user) {
      setSubmitting(true);
      setErrorMsg(null);
      setErrorCode(null);
      setSuccessMsg(null);
      void completeAdminVerification(result.user)
        .catch((err) => {
          const mapped = toPlainAdminAuthError(err, 'google', lang);
          setErrorMsg(mapped.message);
          setErrorCode(mapped.code);
          setPopupFailed(mapped.popupFailed);
        })
        .finally(() => {
          setSubmitting(false);
        });
    }
  }, [authReady, pendingRedirectResult, consumePendingRedirectResult, completeAdminVerification, lang]);

  const clearAlerts = () => {
    setErrorMsg(null);
    setErrorCode(null);
    setSuccessMsg(null);
    setEmailError(null);
    setPasswordError(null);
    setTransferError(null);
  };

  const handleGoogleAdminLogin = async (mode: 'auto' | 'redirect' = 'auto') => {
    if (submitting) return;
    clearAlerts();
    if (!IS_FIREBASE_CONFIGURED || !adminAuth) {
      setErrorMsg(
        bi(
          lang,
          'এই বিল্ডে Firebase কনফিগারেশন অনুপস্থিত। production ভ্যারিয়েবল যাচাই করুন।',
          'Firebase configuration is missing in this build. Check production environment variables.'
        )
      );
      setErrorCode('firebase/config-missing');
      return;
    }
    if (!isOnline) {
      setErrorMsg(
        bi(lang, 'ইন্টারনেট সংযোগ নেই। আবার চেষ্টা করুন।', 'No internet connection. Please try again.')
      );
      setErrorCode('auth/network-request-failed');
      return;
    }
    setPopupFailed(false);
    setSubmitting(true);
    try {
      const res = await signInWithGoogleAdmin(undefined, mode);
      if (res.redirected) {
        return;
      }
      await completeAdminVerification(res.user);
    } catch (err) {
      const mapped = toPlainAdminAuthError(err, 'google', lang);
      setErrorMsg(mapped.message);
      setErrorCode(mapped.code);
      setPopupFailed(mapped.popupFailed);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    clearAlerts();

    const trimmedEmail = email.trim();
    const nextEmailError = !trimmedEmail
      ? bi(lang, 'ইমেইল লিখুন।', 'Enter your email.')
      : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)
        ? bi(lang, 'সঠিক ইমেইল ঠিকানা লিখুন।', 'Enter a valid email address.')
        : null;
    const nextPasswordError = !password
      ? bi(lang, 'পাসওয়ার্ড লিখুন।', 'Enter your password.')
      : null;

    if (nextEmailError || nextPasswordError) {
      setEmailError(nextEmailError);
      setPasswordError(nextPasswordError);
      if (nextEmailError) {
        emailInputRef.current?.focus();
      } else if (nextPasswordError) {
        passwordInputRef.current?.focus();
      }
      return;
    }

    if (!IS_FIREBASE_CONFIGURED || !adminAuth) {
      setErrorMsg(
        bi(
          lang,
          'এই বিল্ডে Firebase কনফিগারেশন অনুপস্থিত। production ভ্যারিয়েবল যাচাই করুন।',
          'Firebase configuration is missing in this build. Check production environment variables.'
        )
      );
      setErrorCode('firebase/config-missing');
      return;
    }

    if (!isOnline) {
      setErrorMsg(
        bi(lang, 'ইন্টারনেট সংযোগ নেই। আবার চেষ্টা করুন।', 'No internet connection. Please try again.')
      );
      setErrorCode('auth/network-request-failed');
      return;
    }

    setSubmitting(true);
    try {
      const signedInUser = await signInWithEmailAdmin(trimmedEmail, password);
      await completeAdminVerification(signedInUser);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/invalid-login-credentials' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        const methods = await checkEmailProvidersAdmin(trimmedEmail);
        if (methods.includes('google.com') && !methods.includes('password')) {
          setErrorMsg(
            bi(
              lang,
              'এই ইমেইলে পাসওয়ার্ড সেট করা নেই। উপরে থাকা Google বাটনে ক্লিক করে লগইন করুন।',
              'No password is set for this email. Use Continue with Google above.'
            )
          );
          setErrorCode(code);
          return;
        }
      }
      const mapped = toPlainAdminAuthError(err, 'login', lang);
      setErrorMsg(mapped.message);
      setErrorCode(mapped.code);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async () => {
    if (submitting || resetBusy) return;
    setErrorMsg(null);
    setErrorCode(null);
    setSuccessMsg(null);
    setPasswordError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      const msg = !trimmedEmail
        ? bi(
            lang,
            'রিসেট লিংক পেতে আগে ইমেইল লিখুন।',
            'Enter your email address first.'
          )
        : bi(lang, 'সঠিক ইমেইল ঠিকানা লিখুন।', 'Enter a valid email address.');
      setEmailError(msg);
      emailInputRef.current?.focus();
      return;
    }

    if (!isOnline) {
      setErrorMsg(
        bi(lang, 'ইন্টারনেট সংযোগ নেই। আবার চেষ্টা করুন।', 'No internet connection. Please try again.')
      );
      setErrorCode('auth/network-request-failed');
      return;
    }

    setEmailError(null);
    setResetBusy(true);
    try {
      await sendResetEmailAdmin(trimmedEmail);
      setSuccessMsg(
        bi(
          lang,
          `${trimmedEmail} ঠিকানায় পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে। ইনবক্স বা স্প্যাম দেখুন।`,
          `Password reset link sent to ${trimmedEmail}. Check your inbox or spam folder.`
        )
      );
    } catch (err) {
      const mapped = toPlainAdminAuthError(err, 'reset', lang);
      setErrorMsg(mapped.message);
      setErrorCode(mapped.code);
    } finally {
      setResetBusy(false);
    }
  };

  const handleAcceptSuperTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingTransfer || transferBusy) return;
    setErrorMsg(null);
    setErrorCode(null);
    setSuccessMsg(null);
    if (transferCode.length !== 6) {
      setTransferError(
        bi(lang, '৬ অঙ্কের ভেরিফিকেশন কোড দিন।', 'Enter the 6-digit verification code.')
      );
      transferInputRef.current?.focus();
      return;
    }
    setTransferError(null);
    setTransferBusy(true);
    try {
      await acceptSuperAdminTransfer({
        targetEmail: pendingTransfer.email,
        verificationCode: transferCode,
      });
      setTransferCode('');
      setPendingTransfer(null);
      await completeAdminVerification(adminAuth.currentUser);
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      setErrorMsg(
        sanitizePlainAuthMessage(
          raw ||
            bi(
              lang,
              'হস্তান্তর সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।',
              'Could not verify transfer. Please try again.'
            ),
          lang
        )
      );
    } finally {
      setTransferBusy(false);
    }
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0D1612] text-[#14201A] dark:text-[#ECF3EE] flex flex-col items-center justify-center px-4 py-8 sm:py-10">
      <div className="w-full max-w-[410px] space-y-4">
        <main className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-[0_12px_36px_-12px_rgba(11,93,59,0.12)] dark:shadow-[0_16px_40px_-12px_rgba(0,0,0,0.45)] p-6 sm:p-8 space-y-6">
          {/* Logo, Title & Small Super Admin Label */}
          <header className="text-center space-y-2.5">
            <div className="flex justify-center">
              <BrandIcon className="w-11 h-11" />
            </div>
            <div className="space-y-1">
              <h1 className="text-[22px] sm:text-2xl font-extrabold tracking-tight text-[#14201A] dark:text-[#F2F6F3] leading-tight">
                মেস <span className="text-[#EA580C] dark:text-[#FB923C]">ফ্যামিলি</span>
              </h1>
              <p className="text-xs font-semibold tracking-wide text-[#5B6B62] dark:text-[#98ABA0]">
                Super Admin
              </p>
            </div>
          </header>

          {/* Post-credential 2FA Challenge (shown only after valid admin login if 2FA enabled) */}
          {pending2FA ? (
            <AdminTwoFactorChallenge
              email={pending2FA.email}
              onVerified={({ usedBackupCode }) => {
                void finalizeAdminLogin(
                  pending2FA.uid,
                  pending2FA.email,
                  pending2FA.role,
                  usedBackupCode ? 'backup' : 'totp'
                );
              }}
              onFailedAttempt={() => {
                const dev = parseAdminUserAgent();
                void appendPlatformAudit({
                  actorEmail: pending2FA.email,
                  action: 'login_denied',
                  targetType: 'auth',
                  reason: 'invalid_2fa_code',
                  details: `ভুল 2FA কোড · ${dev.device} / ${dev.browser} (${dev.os})`,
                });
              }}
              onCancel={() => {
                setPending2FA(null);
                clearAdminSession(pending2FA.uid);
              }}
            />
          ) : pendingTransfer ? (
            /* Post-credential Super Admin transfer verification (shown only when transfer pending) */
            <form onSubmit={handleAcceptSuperTransfer} noValidate className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-bold text-[#063D27] dark:text-[#6EE7B7]">
                <KeyRound className="w-4 h-4 shrink-0" />
                <span>{bi(lang, '৬ অঙ্কের ভেরিফিকেশন কোড', '6-digit verification code')}</span>
              </div>
              <input
                ref={transferInputRef}
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={transferCode}
                onChange={(e) => {
                  setTransferCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                  if (transferError) setTransferError(null);
                }}
                placeholder="123456"
                disabled={transferBusy}
                aria-invalid={Boolean(transferError)}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#DCE4DE] dark:border-[#24372E] text-center text-lg font-bold tracking-[0.25em] text-[#063D27] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
              />
              {transferError && (
                <p role="alert" className="text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
                  {transferError}
                </p>
              )}
              <button
                type="submit"
                disabled={transferBusy}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                {transferBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bi(lang, 'নিশ্চিত করে প্রবেশ করুন', 'Confirm & Enter')}</span>
              </button>
            </form>
          ) : (
            <div className="space-y-5">
              {/* Inline status/error feedback — shown ONLY after user action fails/succeeds */}
              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF2F2] dark:bg-[#2B1416] border border-[#DC2626]/25 px-3.5 py-2.5 flex items-start gap-2 text-xs sm:text-[13px] font-medium text-[#B91C1C] dark:text-[#FCA5A5] leading-relaxed"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="min-w-0 space-y-1">
                    <p>{errorMsg}</p>
                    {errorCode && (
                      <p className="text-[11px] font-mono text-[#991B1B]/80 dark:text-[#FCA5A5]/80 break-all">
                        Code: {errorCode}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {successMsg && (
                <p
                  role="status"
                  className="rounded-xl bg-[#EAF4EE] dark:bg-[#142B20] border border-[#0B5D3B]/25 px-3.5 py-2.5 flex items-start gap-2 text-xs sm:text-[13px] font-medium text-[#0B5D3B] dark:text-[#6EE7B7] leading-relaxed"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{successMsg}</span>
                </p>
              )}

              {/* Continue with Google */}
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleGoogleAdminLogin('auto')}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-white dark:bg-[#0D1612] hover:bg-[#F7F8F5] dark:hover:bg-[#1A2A22] border border-[#DCE4DE] dark:border-[#2A3E34] text-[#14201A] dark:text-[#ECF3EE] font-semibold text-sm sm:text-[15px] inline-flex items-center justify-center gap-2.5 whitespace-nowrap shadow-xs transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#0B5D3B] dark:text-[#6EE7B7]" />
                  ) : (
                    <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                      />
                      <path
                        fill="#34A853"
                        d="M12.255 24c3.24 0 5.95-1.08 7.94-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                      />
                    </svg>
                  )}
                  <span>{bi(lang, 'Google দিয়ে চালিয়ে যান', 'Continue with Google')}</span>
                </button>

                {/* One small fallback link shown ONLY when Google pop-up actually fails */}
                {popupFailed && (
                  <div className="text-center pt-0.5">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleGoogleAdminLogin('redirect')}
                      className="min-h-[44px] px-2 text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline underline-offset-2 cursor-pointer disabled:opacity-60"
                    >
                      {bi(
                        lang,
                        'পপ-আপ ব্লক হলে রিডাইরেক্ট দিয়ে Google লগইন করুন',
                        'Pop-up blocked? Sign in with Google redirect'
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Divider "অথবা" */}
              <div className="relative flex items-center justify-center">
                <div className="border-t border-[#E3E9E4] dark:border-[#24372E] w-full" />
                <span className="bg-white dark:bg-[#13201A] px-3 text-xs font-medium text-[#5B6B62] dark:text-[#98ABA0] shrink-0">
                  {bi(lang, 'অথবা', 'or')}
                </span>
                <div className="border-t border-[#E3E9E4] dark:border-[#24372E] w-full" />
              </div>

              {/* Email + Password Form */}
              <form
                onSubmit={handleEmailAdminLogin}
                autoComplete="off"
                noValidate
                className="space-y-4"
              >
                <div>
                  <label
                    htmlFor="admin-login-email"
                    className="block text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-1.5"
                  >
                    {bi(lang, 'ইমেইল', 'Email')}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#5B6B62] dark:text-[#98ABA0] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      ref={emailInputRef}
                      id="admin-login-email"
                      name="mf_admin_email"
                      type="email"
                      inputMode="email"
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      data-lpignore="true"
                      data-1p-ignore="true"
                      required
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (emailError) setEmailError(null);
                        if (errorMsg) {
                          setErrorMsg(null);
                          setErrorCode(null);
                        }
                      }}
                      disabled={submitting}
                      aria-invalid={Boolean(emailError)}
                      aria-describedby={emailError ? 'admin-login-email-error' : undefined}
                      placeholder={bi(lang, 'ইমেইল ঠিকানা লিখুন', 'name@example.com')}
                      className={`w-full min-h-[48px] pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#0D1612] border text-[#14201A] dark:text-[#ECF3EE] placeholder:text-[#9AA8A0] dark:placeholder:text-[#5C7066] text-base focus:outline-none focus:ring-2 ${
                        emailError
                          ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15'
                          : 'border-[#DCE4DE] dark:border-[#24372E] focus:border-[#0B5D3B] focus:ring-[#0B5D3B]/15'
                      }`}
                    />
                  </div>
                  {emailError && (
                    <p
                      id="admin-login-email-error"
                      role="alert"
                      className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{emailError}</span>
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="admin-login-password"
                    className="block text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-1.5"
                  >
                    {bi(lang, 'পাসওয়ার্ড', 'Password')}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#5B6B62] dark:text-[#98ABA0] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      ref={passwordInputRef}
                      id="admin-login-password"
                      name="mf_admin_password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      data-lpignore="true"
                      data-1p-ignore="true"
                      required
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (passwordError) setPasswordError(null);
                        if (errorMsg) {
                          setErrorMsg(null);
                          setErrorCode(null);
                        }
                      }}
                      disabled={submitting}
                      aria-invalid={Boolean(passwordError)}
                      aria-describedby={passwordError ? 'admin-login-password-error' : undefined}
                      placeholder="••••••••"
                      className={`w-full min-h-[48px] pl-10 pr-12 rounded-xl bg-white dark:bg-[#0D1612] border text-[#14201A] dark:text-[#ECF3EE] placeholder:text-[#9AA8A0] dark:placeholder:text-[#5C7066] text-base focus:outline-none focus:ring-2 ${
                        passwordError
                          ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15'
                          : 'border-[#DCE4DE] dark:border-[#24372E] focus:border-[#0B5D3B] focus:ring-[#0B5D3B]/15'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label={
                        showPassword
                          ? bi(lang, 'পাসওয়ার্ড লুকান', 'Hide password')
                          : bi(lang, 'পাসওয়ার্ড দেখুন', 'Show password')
                      }
                      className="absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 rounded-lg text-[#5B6B62] dark:text-[#98ABA0] hover:text-[#14201A] dark:hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {passwordError && (
                    <p
                      id="admin-login-password-error"
                      role="alert"
                      className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{passwordError}</span>
                    </p>
                  )}
                </div>

                <div className="flex justify-end -mt-1">
                  <button
                    type="button"
                    disabled={submitting || resetBusy}
                    onClick={() => void handleResetPassword()}
                    className="min-h-[44px] px-1 text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] hover:text-[#063D27] dark:hover:text-white hover:underline underline-offset-2 cursor-pointer disabled:opacity-60"
                  >
                    {resetBusy
                      ? bi(lang, 'পাঠানো হচ্ছে...', 'Sending...')
                      : bi(lang, 'পাসওয়ার্ড ভুলে গেছেন?', 'Forgot password?')}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-[15px] inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{bi(lang, 'লগইন', 'Log in')}</span>
                </button>
              </form>
            </div>
          )}
        </main>

        <div className="flex justify-center">
          <Link
            to="/"
            className="min-h-[44px] px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B6B62] dark:text-[#98ABA0] hover:text-[#0B5D3B] dark:hover:text-[#6EE7B7] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>{bi(lang, 'হোমপেজে ফিরে যান', 'Back to home')}</span>
          </Link>
        </div>

        <DevelopedByXadik className="pt-0 pb-1" />
        <p className="text-center text-[11px] font-mono text-[#7C8C83] dark:text-[#6E8277] pb-2">
          project: {activeProjectId || 'unconfigured'}
        </p>
      </div>
    </div>
  );
};
