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

    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return {
        message: en
          ? 'Google sign-in did not complete. Please try again.'
          : 'Google লগইন সম্পন্ন হয়নি। আবার চেষ্টা করুন।',
      };

    case 'auth/popup-blocked':
      return {
        message: en
          ? 'Pop-up was blocked by your browser. Allow pop-ups and try again.'
          : 'ব্রাউজার পপ-আপ ব্লক করেছে। পপ-আপ অনুমতি দিয়ে আবার চেষ্টা করুন।',
      };

    case 'auth/requires-recent-login':
      return {
        message: en
          ? 'Please sign in again for security, then retry.'
          : 'নিরাপত্তার জন্য আবার লগইন করে তারপর চেষ্টা করুন।',
      };

    case 'auth/provider-already-linked':
    case 'auth/credential-already-in-use':
      return {
        message: en
          ? 'A password is already set on this account.'
          : 'এই অ্যাকাউন্টে আগে থেকেই পাসওয়ার্ড সেট করা আছে।',
      };

    case 'auth/operation-not-allowed':
      return {
        message: en
          ? 'This sign-in method is not enabled yet. Continue with Google.'
          : 'এই লগইন পদ্ধতিটি এখনো চালু হয়নি। Google দিয়ে চালিয়ে যান।',
      };

    case 'auth/user-disabled':
      return {
        message: en
          ? 'This account is temporarily disabled.'
          : 'এই অ্যাকাউন্টটি সাময়িকভাবে বন্ধ আছে।',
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
    if (lang === 'en') {
      switch (code) {
        case 'auth/wrong-password':
          return 'Incorrect password. Please try again.';
        case 'auth/user-not-found':
          return 'No account found with this email.';
        case 'auth/invalid-credential':
        case 'auth/invalid-login-credentials':
          return 'Incorrect email or password.';
        case 'auth/invalid-email':
          return 'Please enter a valid email address.';
        case 'auth/network-request-failed':
          return 'No internet connection. Please try again.';
        case 'auth/too-many-requests':
          return 'Too many attempts. Please wait a moment and try again.';
        case 'auth/popup-closed-by-user':
        case 'auth/cancelled-popup-request':
          return 'Google sign-in was cancelled. Please try again.';
        case 'auth/popup-blocked':
          return 'Pop-up blocked by browser. Allow pop-ups and try again.';
        case 'auth/user-disabled':
          return 'This account is temporarily disabled.';
        default:
          return fallback;
      }
    }
    return mapAuthError(error, 'login').message;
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

