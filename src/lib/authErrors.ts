export interface AuthErrorResult {
  message: string;
  suggestGoogleLink?: boolean;
  suggestSignup?: boolean;
}

function extractAuthCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string') {
    return (error as { code: string }).code;
  }
  return '';
}

export function mapAuthError(
  error: unknown,
  context: 'login' | 'signup' | 'google' | 'reset' | 'password',
  lang: 'bn' | 'en' = 'bn'
): AuthErrorResult {
  const code = extractAuthCode(error);
  const en = lang === 'en';

  switch (code) {
    case 'auth/wrong-password':
      return {
        message: en
          ? 'Incorrect password. Please try again.'
          : 'পাসওয়ার্ড ভুল হয়েছে। আবার চেষ্টা করুন।',
      };

    case 'auth/user-not-found':
      return {
        message: en
          ? 'No account found with this email. Please create a new account.'
          : 'এই ইমেইলে কোনো অ্যাকাউন্ট নেই। নতুন অ্যাকাউন্ট খুলুন।',
        suggestSignup: context === 'login',
      };

    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
      if (context === 'password') {
        return {
          message: en
            ? 'Current password is incorrect. Please try again.'
            : 'বর্তমান পাসওয়ার্ড ভুল হয়েছে। আবার চেষ্টা করুন।',
        };
      }
      return {
        message: en
          ? 'Incorrect email or password. Sign up if new, or continue with Google.'
          : 'ইমেইল বা পাসওয়ার্ড ভুল হয়েছে। নতুন হলে অ্যাকাউন্ট খুলুন, অথবা Google দিয়ে লগইন করুন।',
      };

    case 'auth/email-already-in-use':
      return {
        message: en
          ? 'An account already exists with this email. If signed up with Google, log in with Google and set a password.'
          : 'এই ইমেইলে আগে থেকেই অ্যাকাউন্ট আছে। Google দিয়ে খোলা থাকলে Google দিয়ে লগইন করে পাসওয়ার্ড সেট করে নিন।',
        suggestGoogleLink: true,
      };

    case 'auth/account-exists-with-different-credential':
      return {
        message: en
          ? 'This email already uses another sign-in method. Sign in with Google first to set a password.'
          : 'এই ইমেইলে আগেই অন্য পদ্ধতিতে অ্যাকাউন্ট খোলা আছে। আগে Google দিয়ে লগইন করে পাসওয়ার্ড সেট করুন।',
        suggestGoogleLink: true,
      };

    case 'auth/invalid-email':
      return {
        message: en ? 'Please enter a valid email address.' : 'সঠিক ইমেইল ঠিকানা লিখুন।',
      };

    case 'auth/weak-password':
      return {
        message: en
          ? 'Password must be at least 6 characters.'
          : 'পাসওয়ার্ড কমপক্ষে 6 অক্ষরের হতে হবে।',
      };

    case 'auth/network-request-failed':
      return {
        message: en
          ? 'No internet connection. Please try again.'
          : 'ইন্টারনেট সংযোগ নেই। আবার চেষ্টা করুন।',
      };

    case 'auth/too-many-requests':
      return {
        message: en
          ? 'Too many attempts. Please wait a moment and try again.'
          : 'অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
      };

    case 'auth/unauthorized-domain': {
      const host =
        typeof window !== 'undefined' && window.location?.hostname
          ? window.location.hostname
          : '';
      return {
        message: en
          ? `This domain${host ? ` (${host})` : ''} is not authorized in Firebase Auth. Add it under Firebase Console → Authentication → Settings → Authorized domains.`
          : `এই ডোমেইনটি${host ? ` (${host})` : ''} Firebase Auth-এ অনুমোদিত নয়। Firebase Console → Authentication → Settings → Authorized domains-এ "${host || 'এই ডোমেইন'}" যোগ করুন।`,
      };
    }

    case 'auth/operation-not-supported-in-this-environment':
      return {
        message: en
          ? 'Google pop-up sign-in is blocked in this browser/frame. Use redirect sign-in instead.'
          : 'এই ব্রাউজার বা প্রিভিউ ফ্রেমে Google পপ-আপ সমর্থিত নয়। নিচের রিডাইরেক্ট বাটন দিয়ে লগইন করুন।',
      };

    case 'auth/web-storage-unsupported':
      return {
        message: en
          ? 'Browser storage or cookies are disabled. Enable cookies/storage and try again.'
          : 'ব্রাউজারের স্টোরেজ বা কুকি বন্ধ থাকায় লগইন সেশন রাখা যায়নি। কুকি চালু করে আবার চেষ্টা করুন।',
      };

    case 'auth/internal-error':
      return {
        message: en
          ? 'Firebase Auth encountered an internal error. Please refresh and try again.'
          : 'Firebase লগইনে সাময়িক সমস্যা হয়েছে। পেজ রিফ্রেশ করে আবার চেষ্টা করুন।',
      };

    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
      return {
        message: en
          ? 'Sign-in service is temporarily unavailable. Please try again later.'
          : 'লগইন সেবায় সাময়িক সমস্যা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
      };

    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return {
        message: en
          ? 'Google sign-in window closed before completing. Try again or use redirect sign-in.'
          : 'Google লগইন উইন্ডো সম্পূর্ণ হওয়ার আগেই বন্ধ হয়ে গেছে। আবার চেষ্টা করুন অথবা রিডাইরেক্ট দিয়ে লগইন করুন।',
      };

    case 'auth/popup-blocked':
      return {
        message: en
          ? 'Pop-up was blocked by your browser. Allow pop-ups or use redirect sign-in.'
          : 'ব্রাউজার পপ-আপ ব্লক করেছে। পপ-আপ অনুমতি দিন অথবা রিডাইরেক্ট দিয়ে লগইন করুন।',
      };

    case 'auth/requires-recent-login':
      return {
        message: en
          ? 'Please sign in again for security, then retry.'
          : 'নিরাপত্তার জন্য আবার লগইন করে তারপর চেষ্টা করুন।',
      };

    case 'auth/provider-already-linked':
      return {
        message: en
          ? 'This sign-in method is already linked to your account.'
          : 'এই লগইন পদ্ধতিটি আগে থেকেই আপনার অ্যাকাউন্টে যুক্ত আছে।',
      };

    case 'auth/credential-already-in-use':
      return {
        message: en
          ? 'This Google or email credential is already linked to another account.'
          : 'এই Google বা ইমেইল অ্যাকাউন্টটি ইতিমধ্যেই অন্য অ্যাকাউন্টের সাথে যুক্ত আছে।',
      };

    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return {
        message: en
          ? 'This sign-in method is not enabled in Firebase Console (Authentication → Sign-in method).'
          : 'Firebase Console-এ এই লগইন পদ্ধতিটি চালু করা নেই (Authentication → Sign-in method থেকে চালু করুন)।',
      };

    case 'auth/admin-restricted-operation':
      return {
        message: en
          ? 'This sign-in method is restricted in this Firebase project. Try Google sign-in or check Console settings.'
          : 'এই Firebase প্রোজেক্টে এই লগইন পদ্ধতিটি সীমাবদ্ধ করা আছে। Google দিয়ে চেষ্টা করুন অথবা Console সেটিংস দেখুন।',
      };

    case 'auth/project-not-found':
      return {
        message: en
          ? 'Firebase project configuration could not be found. Check production environment variables.'
          : 'Firebase প্রোজেক্ট কনফিগারেশন পাওয়া যায়নি। প্রোডাকশন ভ্যারিয়েবল যাচাই করুন।',
      };

    case 'auth/user-disabled':
      return {
        message: en
          ? 'This account is temporarily disabled.'
          : 'এই অ্যাকাউন্টটি সাময়িকভাবে বন্ধ আছে।',
      };

    case 'auth/missing-password':
      return {
        message: en ? 'Enter your password.' : 'পাসওয়ার্ড লিখুন।',
      };

    case 'auth/missing-email':
      return {
        message: en ? 'Enter your email address.' : 'ইমেইল ঠিকানা লিখুন।',
      };

    case 'auth/user-token-expired':
    case 'auth/invalid-user-token':
      return {
        message: en
          ? 'Your session has expired. Please sign in again.'
          : 'আপনার সেশনের মেয়াদ শেষ হয়েছে। আবার লগইন করুন।',
      };

    case 'auth/expired-action-code':
    case 'auth/invalid-action-code':
      return {
        message: en
          ? 'This link has expired or is invalid. Request a new one.'
          : 'লিংকটির মেয়াদ শেষ হয়েছে বা সঠিক নয়। নতুন লিংক নিন।',
      };

    default:
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return {
          message: en
            ? 'No internet connection. Please try again.'
            : 'ইন্টারনেট সংযোগ নেই। আবার চেষ্টা করুন।',
        };
      }
      return {
        message: en
          ? 'Could not complete that action. Please try again.'
          : 'কাজটি সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।',
      };
  }
}

export interface AdminAuthMappedError {
  code: string;
  message: string;
  isUnauthorizedDomain: boolean;
  unauthorizedHost: string;
  suggestRedirect: boolean;
  suggestGoogleLogin: boolean;
}

export function mapAdminAuthError(
  error: unknown,
  context: 'google' | 'login' | 'reset' | 'password' | 'link',
  lang: 'bn' | 'en' = 'bn'
): AdminAuthMappedError {
  const code = extractAuthCode(error);
  const en = lang === 'en';
  const host =
    typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname
      : '';

  if (
    context === 'login' &&
    (code === 'auth/invalid-credential' ||
      code === 'auth/invalid-login-credentials' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found')
  ) {
    return {
      code,
      message: en
        ? 'Email or password did not match. If this admin email uses Google only, sign in with Google first and set a password in Admin Security — or send a password reset email.'
        : 'ইমেইল বা পাসওয়ার্ড মেলেনি। এই অ্যাকাউন্টটি শুধু Google দিয়ে খোলা থাকলে আগে Google দিয়ে লগইন করে স্টাফ ও নিরাপত্তা থেকে পাসওয়ার্ড সেট করুন, অথবা পাসওয়ার্ড রিসেট ইমেইল পাঠান।',
      isUnauthorizedDomain: false,
      unauthorizedHost: host,
      suggestRedirect: false,
      suggestGoogleLogin: true,
    };
  }

  const base = mapAuthError(error, context === 'link' ? 'password' : context, lang);
  return {
    code,
    message: base.message,
    isUnauthorizedDomain: code === 'auth/unauthorized-domain',
    unauthorizedHost: host,
    suggestRedirect:
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request',
    suggestGoogleLogin: Boolean(base.suggestGoogleLink),
  };
}

const TECHNICAL_ERROR_PATTERNS = [
  /^\s*\{/,
  /"authInfo"\s*:/i,
  /"operationType"\s*:/i,
  /FirebaseError/i,
  /Missing or insufficient permissions/i,
  /permission[-_ ]denied/i,
  /Firestore/i,
  /\b(Failed to get document|client is offline|unavailable)\b/i,
  /https?:\/\//i,
];

/**
 * Ensures UI alerts/toasts never display raw JSON blobs, Firestore debug objects,
 * or Firebase internal error strings. Safe domain validation messages pass through cleanly.
 */
export function getSafeUiErrorMessage(
  error: unknown,
  fallback: string,
  lang: 'bn' | 'en' = 'bn'
): string {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return lang === 'en'
      ? 'No internet connection. Please try again.'
      : 'ইন্টারনেট সংযোগ নেই। আবার চেষ্টা করুন।';
  }

  const code = extractAuthCode(error);
  if (code.startsWith('auth/')) {
    return mapAuthError(error, 'login', lang).message;
  }

  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : '';
  const trimmed = raw.trim();
  if (!trimmed) {
    return fallback;
  }
  const isPermissionDenied =
    /permission[-_ ]denied|Missing or insufficient permissions/i.test(trimmed);
  if (isPermissionDenied) {
    return lang === 'en'
      ? 'You do not have permission to perform this action.'
      : 'এই কাজটি করার অনুমতি আপনার নেই।';
  }
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return fallback;
  }
  if (trimmed.length > 220) {
    return fallback;
  }
  if (TECHNICAL_ERROR_PATTERNS.some((re) => re.test(trimmed))) {
    return fallback;
  }
  return trimmed;
}

