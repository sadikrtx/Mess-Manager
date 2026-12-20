import {
  linkWithPhoneNumber,
  RecaptchaVerifier,
  unlink,
  type ConfirmationResult,
} from 'firebase/auth';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import type { AppLanguage } from './i18n';

let activeVerifier: RecaptchaVerifier | null = null;

/**
 * Normalizes Bangladesh local mobile numbers (01XXXXXXXXX) or E.164 strings to E.164.
 * Returns null if the number is invalid.
 */
export function normalizeToE164Phone(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-()]/g, '').trim();
  if (/^\+8801[3-9]\d{8}$/.test(cleaned)) return cleaned;
  if (/^8801[3-9]\d{8}$/.test(cleaned)) return `+${cleaned}`;
  if (/^01[3-9]\d{8}$/.test(cleaned)) return `+88${cleaned}`;
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) return cleaned;
  return null;
}

export function isPhoneProviderLinked(): boolean {
  const user = auth?.currentUser;
  if (!user) return false;
  return Boolean(
    user.phoneNumber ||
      user.providerData?.some((p) => p.providerId === 'phone')
  );
}

export function clearPhoneRecaptcha(): void {
  if (activeVerifier) {
    try {
      activeVerifier.clear();
    } catch {
      // ignore teardown errors
    }
    activeVerifier = null;
  }
}

/**
 * Sends a real SMS OTP via Firebase Auth Phone Linking.
 * Never fakes verification or sends mock codes.
 */
export async function startPhoneOtpVerification(params: {
  rawPhone: string;
  containerId: string;
}): Promise<{ confirmation: ConfirmationResult; e164: string }> {
  const user = auth?.currentUser;
  if (!user) {
    throw new Error('NOT_SIGNED_IN');
  }
  const e164 = normalizeToE164Phone(params.rawPhone);
  if (!e164) {
    throw new Error('INVALID_PHONE');
  }

  clearPhoneRecaptcha();
  activeVerifier = new RecaptchaVerifier(auth, params.containerId, {
    size: 'invisible',
  });

  try {
    const confirmation = await linkWithPhoneNumber(user, e164, activeVerifier);
    return { confirmation, e164 };
  } catch (err) {
    clearPhoneRecaptcha();
    throw err;
  }
}

/**
 * Confirms the SMS OTP code with Firebase Auth, refreshes the ID token so
 * request.auth.token.phone_number is populated for Firestore Rules, then persists
 * ONLY verification metadata (never the raw phone number) on users/{uid}.
 */
export async function confirmPhoneOtpAndPersistBadge(params: {
  confirmation: ConfirmationResult;
  otpCode: string;
  e164: string;
}): Promise<{ last4: string }> {
  const code = params.otpCode.trim();
  if (!/^\d{6}$/.test(code)) {
    throw new Error('INVALID_OTP');
  }

  const cred = await params.confirmation.confirm(code);
  clearPhoneRecaptcha();

  // Force refresh so request.auth.token.phone_number is immediately signed into the token
  await cred.user.getIdToken(true);

  const verifiedNumber = cred.user.phoneNumber || params.e164;
  const last4 = verifiedNumber.slice(-4);

  await updateDoc(doc(db, 'users', cred.user.uid), {
    phoneVerified: true,
    phoneVerifiedAt: serverTimestamp(),
    phoneLast4: last4,
    phoneRevokedReason: null,
  });

  return { last4 };
}

/**
 * Removes mobile verification badge and unlinks the phone provider if present,
 * storing the revocation reason honestly on users/{uid}.
 */
export async function revokePhoneVerificationBadge(params: {
  uid: string;
  reason: string;
}): Promise<void> {
  const cleanReason = params.reason.trim().slice(0, 200);
  if (cleanReason.length < 3) {
    throw new Error('REASON_TOO_SHORT');
  }

  const user = auth?.currentUser;
  if (user && user.uid === params.uid && user.providerData?.some((p) => p.providerId === 'phone')) {
    try {
      await unlink(user, 'phone');
    } catch {
      // Allow badge revocation even if unlink needs recent login
    }
  }

  await updateDoc(doc(db, 'users', params.uid), {
    phoneVerified: false,
    phoneVerifiedAt: null,
    phoneLast4: null,
    phoneRevokedReason: cleanReason,
  });
}

export function getFriendlyPhoneVerifyError(
  err: unknown,
  lang: AppLanguage
): string {
  const bn = lang === 'bn';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (msg === 'INVALID_PHONE' || /invalid-phone-number/i.test(msg)) {
    return bn
      ? 'সঠিক বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।'
      : 'Enter a valid mobile number (e.g. 017XXXXXXXX).';
  }
  if (msg === 'INVALID_OTP' || /invalid-verification-code/i.test(msg)) {
    return bn
      ? 'সঠিক ৬ সংখ্যার OTP কোড দিন।'
      : 'Enter the valid 6-digit OTP code.';
  }
  if (msg === 'REASON_TOO_SHORT') {
    return bn
      ? 'বাতিলের কারণ কমপক্ষে ৩ অক্ষরে লিখুন।'
      : 'Enter a reason (at least 3 characters).';
  }
  if (/operation-not-allowed|billing-not-enabled/i.test(msg)) {
    return bn
      ? 'এই প্রজেক্টে Firebase Phone Auth (SMS) এখনো চালু করা হয়নি। চালু না হওয়া পর্যন্ত যাচাইকৃত ব্যাজ দেওয়া হবে না।'
      : 'Firebase Phone Auth (SMS) is not enabled on this project yet. No verified badge is granted until enabled.';
  }
  if (/invalid-app-credential|captcha-check-failed/i.test(msg)) {
    return bn
      ? 'নিরাপত্তা যাচাই (reCAPTCHA) ব্যর্থ হয়েছে। ডোমেইন অনুমোদন ও ইন্টারনেট চেক করে আবার চেষ্টা করুন।'
      : 'Security check (reCAPTCHA) failed. Check authorized domains and try again.';
  }
  if (/too-many-requests/i.test(msg)) {
    return bn
      ? 'অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।'
      : 'Too many attempts. Please try again later.';
  }
  if (/credential-already-in-use/i.test(msg)) {
    return bn
      ? 'এই মোবাইল নম্বরটি অন্য একটি অ্যাকাউন্টে যুক্ত আছে।'
      : 'This mobile number is already linked to another account.';
  }
  if (/provider-already-linked/i.test(msg)) {
    return bn
      ? 'আপনার অ্যাকাউন্টে আগে থেকেই একটি মোবাইল নম্বর যুক্ত আছে।'
      : 'A mobile number is already linked to this account.';
  }
  if (/code-expired/i.test(msg)) {
    return bn
      ? 'OTP কোডের মেয়াদ শেষ হয়েছে। আবার কোড পাঠান।'
      : 'The OTP code expired. Please resend.';
  }
  if (/permission|PERMISSION_DENIED/i.test(msg)) {
    return bn
      ? 'মোবাইল যাচাই সংরক্ষণ করা যায়নি — Firebase Auth দ্বারা নম্বর যাচাই হওয়া আবশ্যক।'
      : 'Could not save verification — Firebase Auth phone verification is required.';
  }
  return bn
    ? 'মোবাইল যাচাই সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।'
    : 'Could not complete mobile verification. Please try again.';
}
