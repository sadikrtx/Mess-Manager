import React, { useEffect, useState } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import {
  BadgeCheck,
  Loader2,
  ShieldOff,
  Smartphone,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  clearPhoneRecaptcha,
  confirmPhoneOtpAndPersistBadge,
  getFriendlyPhoneVerifyError,
  revokePhoneVerificationBadge,
  startPhoneOtpVerification,
} from '../lib/phoneVerificationService';

const RECAPTCHA_CONTAINER_ID = 'mm-phone-verify-recaptcha';

export const PhoneVerificationCard: React.FC = () => {
  const { user, profile, refreshProfile } = useAuth();
  const { isOnline } = useOfflineSync();
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();

  const [phoneInput, setPhoneInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [e164, setE164] = useState('');
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Revoke state
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [revokeReason, setRevokeReason] = useState('');
  const [revoking, setRevoking] = useState(false);

  useEffect(() => {
    return () => clearPhoneRecaptcha();
  }, []);

  if (!user) return null;

  const isVerified = profile?.phoneVerified === true;

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    if (!isOnline) {
      setError(bi('অফলাইনে যাচাই করা যাবে না।', 'Cannot verify while offline.'));
      return;
    }
    setSending(true);
    setError(null);
    try {
      const res = await startPhoneOtpVerification({
        rawPhone: phoneInput,
        containerId: RECAPTCHA_CONTAINER_ID,
      });
      setConfirmation(res.confirmation);
      setE164(res.e164);
      setOtpInput('');
      showToast(bi('OTP কোড পাঠানো হয়েছে ✓', 'OTP code sent ✓'));
    } catch (err) {
      setError(getFriendlyPhoneVerifyError(err, lang));
    } finally {
      setSending(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmation || verifying) return;
    if (!isOnline) {
      setError(bi('অফলাইনে যাচাই করা যাবে না।', 'Cannot verify while offline.'));
      return;
    }
    setVerifying(true);
    setError(null);
    try {
      await confirmPhoneOtpAndPersistBadge({
        confirmation,
        otpCode: otpInput,
        e164,
      });
      await refreshProfile();
      setConfirmation(null);
      setOtpInput('');
      setPhoneInput('');
      showToast(bi('মোবাইল নম্বর যাচাইকৃত ✓', 'Mobile number verified ✓'));
    } catch (err) {
      setError(getFriendlyPhoneVerifyError(err, lang));
    } finally {
      setVerifying(false);
    }
  };

  const handleRevoke = async (e: React.FormEvent) => {
    e.preventDefault();
    if (revoking) return;
    if (!isOnline) {
      setError(bi('অফলাইনে বাতিল করা যাবে না।', 'Cannot revoke while offline.'));
      return;
    }
    setRevoking(true);
    setError(null);
    try {
      await revokePhoneVerificationBadge({
        uid: user.uid,
        reason: revokeReason,
      });
      await refreshProfile();
      setRevokeOpen(false);
      setRevokeReason('');
      showToast(bi('মোবাইল যাচাইকৃত ব্যাজ বাতিল করা হয়েছে।', 'Verified badge revoked.'));
    } catch (err) {
      setError(getFriendlyPhoneVerifyError(err, lang));
    } finally {
      setRevoking(false);
    }
  };

  return (
    <section className="rounded-2xl bg-white dark:bg-[#141A16] border border-[#E3E9E4] dark:border-[#243028] shadow-soft overflow-hidden">
      <div className="px-4 sm:px-5 py-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] dark:bg-emerald-950/60 text-[#0B5D3B] dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold text-[#14201A] dark:text-white">
                {bi('মোবাইল যাচাই (Verified Badge)', 'Mobile Verification')}
              </h2>
              <p className="text-xs text-[#5B6B62] dark:text-slate-400">
                {bi(
                  'প্রকৃত OTP যাচাই ছাড়া কোনো ব্যাজ দেওয়া হয় না। আপনার নম্বর কখনো পাবলিক হয় না।',
                  'No badge is granted without real OTP verification. Your number is never public.'
                )}
              </p>
            </div>
          </div>

          {isVerified && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#0B5D3B] text-white px-2.5 py-1 text-[11px] font-bold shrink-0">
              <BadgeCheck className="w-3.5 h-3.5" />
              <span>{bi('যাচাইকৃত', 'Verified')}</span>
            </span>
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 p-3 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {isVerified ? (
          <div className="space-y-3">
            <div className="rounded-xl bg-[#EAF4EE] dark:bg-emerald-950/40 border border-[#BBF7D0] dark:border-emerald-900 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#063D27] dark:text-emerald-200 tabular-nums">
                {bi(
                  `যাচাইকৃত নম্বর: ••••••${profile?.phoneLast4 || '****'}`,
                  `Verified number: ••••••${profile?.phoneLast4 || '****'}`
                )}
              </span>
              <button
                type="button"
                onClick={() => {
                  setRevokeOpen((o) => !o);
                  setError(null);
                }}
                className="inline-flex items-center gap-1 font-bold text-[#DC2626] dark:text-red-400 cursor-pointer"
              >
                <ShieldOff className="w-3.5 h-3.5" />
                <span>{bi('ব্যাজ বাতিল করুন', 'Revoke badge')}</span>
              </button>
            </div>

            {revokeOpen && (
              <form onSubmit={handleRevoke} className="space-y-2 rounded-xl border border-red-200 dark:border-red-900 p-3">
                <label className="block text-xs font-semibold text-[#14201A] dark:text-slate-200">
                  {bi('বাতিলের কারণ লিখুন', 'Reason for revocation')}
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={200}
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                  placeholder={bi('যেমন: নম্বর পরিবর্তন করছি', 'e.g. Changing my phone number')}
                  className="w-full min-h-[42px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3 text-sm text-[#14201A] dark:text-white"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={revoking}
                    onClick={() => setRevokeOpen(false)}
                    className="min-h-[38px] flex-1 rounded-xl border border-[#E3E9E4] text-xs font-semibold text-[#5B6B62] cursor-pointer"
                  >
                    {bi('বাতিল', 'Cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={revoking}
                    className="min-h-[38px] flex-1 rounded-xl bg-[#DC2626] hover:bg-red-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
                  >
                    {revoking && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{bi('নিশ্চিত বাতিল', 'Confirm revoke')}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {profile?.phoneRevokedReason && (
              <div className="rounded-xl bg-[#FFF7ED] dark:bg-orange-950/30 border border-[#FED7AA] dark:border-orange-900 p-2.5 text-xs text-[#9A3412] dark:text-orange-200">
                <strong>{bi('পূর্বের ব্যাজ বাতিলের কারণ:', 'Previous badge revoked:')}</strong>{' '}
                {profile.phoneRevokedReason}
              </div>
            )}

            {!confirmation ? (
              <form onSubmit={handleSendOtp} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="tel"
                  inputMode="tel"
                  required
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="017XXXXXXXX"
                  className="flex-1 min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3.5 text-sm tabular-nums text-[#14201A] dark:text-white"
                />
                <button
                  type="submit"
                  disabled={sending || !isOnline}
                  className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {sending && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{bi('OTP পাঠান', 'Send OTP')}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-2">
                <p className="text-xs text-[#5B6B62] dark:text-slate-400">
                  {bi(
                    `••••••${e164.slice(-4)} নম্বরে পাঠানো ৬ সংখ্যার OTP কোড দিন।`,
                    `Enter the 6-digit OTP sent to ••••••${e164.slice(-4)}.`
                  )}
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    maxLength={6}
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="flex-1 min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] px-3.5 text-sm tracking-widest tabular-nums text-[#14201A] dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={verifying || otpInput.length !== 6}
                    className="min-h-[44px] px-4 rounded-xl bg-[#F97316] hover:bg-orange-600 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    {verifying && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{bi('যাচাই করুন', 'Verify')}</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmation(null);
                    setOtpInput('');
                    clearPhoneRecaptcha();
                  }}
                  className="text-xs font-semibold text-[#5B6B62] underline cursor-pointer"
                >
                  {bi('নম্বর পরিবর্তন করুন', 'Change number')}
                </button>
              </form>
            )}
          </div>
        )}

        {/* Invisible Firebase Auth reCAPTCHA mount point */}
        <div id={RECAPTCHA_CONTAINER_ID} />
      </div>
    </section>
  );
};
