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
  context: 'login' | 'signup' | 'google' | 'reset' | 'password'
): AuthErrorResult {
  const code = extractAuthCode(error);

  switch (code) {
    case 'auth/wrong-password':
      return {
        message: 'পাসওয়ার্ড ভুল হয়েছে। আবার চেষ্টা করুন।',
      };

    case 'auth/user-not-found':
      return {
        message: 'এই ইমেইলে কোনো অ্যাকাউন্ট নেই। নতুন অ্যাকাউন্ট খুলুন।',
        suggestSignup: context === 'login',
      };

    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
      if (context === 'password') {
        return {
          message: 'বর্তমান পাসওয়ার্ড ভুল হয়েছে। আবার চেষ্টা করুন।',
        };
      }
      return {
        message:
          'ইমেইল বা পাসওয়ার্ড ভুল হয়েছে। নতুন হলে অ্যাকাউন্ট খুলুন, অথবা Google দিয়ে লগইন করুন।',
      };

    case 'auth/email-already-in-use':
      return {
        message:
          'এই ইমেইলে আগে থেকেই অ্যাকাউন্ট আছে। Google দিয়ে খোলা থাকলে Google দিয়ে লগইন করে পাসওয়ার্ড সেট করে নিন।',
        suggestGoogleLink: true,
      };

    case 'auth/account-exists-with-different-credential':
      return {
        message:
          'এই ইমেইলে আগেই অন্য পদ্ধতিতে অ্যাকাউন্ট খোলা আছে। আগে Google দিয়ে লগইন করে পাসওয়ার্ড সেট করুন।',
        suggestGoogleLink: true,
      };

    case 'auth/invalid-email':
      return {
        message: 'সঠিক ইমেইল ঠিকানা লিখুন।',
      };

    case 'auth/weak-password':
      return {
        message: 'পাসওয়ার্ড কমপক্ষে 6 অক্ষরের হতে হবে।',
      };

    case 'auth/network-request-failed':
      return {
        message: 'ইন্টারনেট সংযোগ নেই। আবার চেষ্টা করুন।',
      };

    case 'auth/too-many-requests':
      return {
        message: 'অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
      };

    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return {
        message: 'Google লগইন সম্পন্ন হয়নি। আবার চেষ্টা করুন।',
      };

    case 'auth/popup-blocked':
      return {
        message: 'ব্রাউজার পপ-আপ ব্লক করেছে। পপ-আপ অনুমতি দিয়ে আবার চেষ্টা করুন।',
      };

    case 'auth/requires-recent-login':
      return {
        message: 'নিরাপত্তার জন্য আবার লগইন করে তারপর চেষ্টা করুন।',
      };

    case 'auth/provider-already-linked':
    case 'auth/credential-already-in-use':
      return {
        message: 'এই অ্যাকাউন্টে আগে থেকেই পাসওয়ার্ড সেট করা আছে।',
      };

    case 'auth/operation-not-allowed':
      return {
        message: 'এই লগইন পদ্ধতিটি এখনো চালু হয়নি। Google দিয়ে চালিয়ে যান।',
      };

    case 'auth/user-disabled':
      return {
        message: 'এই অ্যাকাউন্টটি সাময়িকভাবে বন্ধ আছে।',
      };

    default:
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { message: 'ইন্টারনেট সংযোগ নেই। আবার চেষ্টা করুন।' };
      }
      return {
        message: 'কাজটি সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।',
      };
  }
}
