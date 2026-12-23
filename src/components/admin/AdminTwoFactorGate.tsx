import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import {
  buildOtpAuthUri,
  generateTotpSecretBase32,
} from '../../lib/adminSecurityEngine';
import {
  enableAdminTwoFactor,
  verifyAdminTwoFactorChallenge,
} from '../../lib/adminSecurityService';
import { getSafeUiErrorMessage } from '../../lib/authErrors';

interface AdminTwoFactorSetupPanelProps {
  email: string;
  mandatory?: boolean;
  onComplete: () => void;
  onLogout?: () => void;
  onCancel?: () => void;
}

export const AdminTwoFactorSetupPanel: React.FC<AdminTwoFactorSetupPanelProps> = ({
  email,
  mandatory = false,
  onComplete,
  onLogout,
  onCancel,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';

  const [secret] = useState(() => generateTotpSecretBase32(20));
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [qrFailed, setQrFailed] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Shown strictly ONCE after successful verification
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [copiedBackups, setCopiedBackups] = useState(false);
  const [savedConfirmed, setSavedConfirmed] = useState(false);

  useEffect(() => {
    let active = true;
    const uri = buildOtpAuthUri({
      secretBase32: secret,
      email,
      issuer: 'Mess Manager Admin',
    });
    QRCode.toDataURL(uri, { width: 220, margin: 1 })
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => {
        if (active) setQrFailed(true);
      });
    return () => {
      active = false;
    };
  }, [secret, email]);

  const handleCopySecret = async () => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleVerifyAndEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const clean = code.replace(/\D/g, '');
    if (clean.length !== 6) {
      setError(
        bn
          ? 'অথেনটিকেটর অ্যাপ থেকে ৬ অঙ্কের কোড লিখুন।'
          : 'Enter the 6-digit code from your authenticator app.'
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await enableAdminTwoFactor({
        email,
        secretBase32: secret,
        verificationCode: clean,
        actorEmail: email,
      });
      setBackupCodes(res.backupCodes);
    } catch (err) {
      setError(
        getSafeUiErrorMessage(
          err,
          bn ? '2FA চালু করা যায়নি।' : 'Could not enable 2FA.',
          lang
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCopyBackups = async () => {
    if (!backupCodes) return;
    try {
      await navigator.clipboard.writeText(backupCodes.join('\n'));
      setCopiedBackups(true);
      setTimeout(() => setCopiedBackups(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleDownloadBackups = () => {
    if (!backupCodes) return;
    const content = [
      'Mess Manager Admin — One-Time 2FA Backup Codes',
      `Account: ${email}`,
      'Each code can be used ONCE if you lose your authenticator app.',
      '',
      ...backupCodes,
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mess-manager-2fa-backup-${Date.now()}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const content = (
    <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 sm:p-6 space-y-5">
      <div className="flex items-start gap-3">
        <span className="w-11 h-11 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
          <ShieldCheck className="w-6 h-6" />
        </span>
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold text-[#14201A] dark:text-[#ECF3EE]">
            {backupCodes
              ? bn
                ? 'ব্যাকআপ কোডগুলো সংরক্ষণ করুন'
                : 'Save Your Backup Codes'
              : mandatory
                ? bn
                  ? 'অ্যাডমিন প্যানেলের জন্য 2FA চালু করা বাধ্যতামূলক'
                  : '2FA Setup Required to Continue'
                : bn
                  ? 'টু-ফ্যাক্টর অথেনটিকেশন (2FA) সেটআপ'
                  : 'Set Up Two-Factor Authentication'}
          </h2>
          <p className="text-xs sm:text-sm text-[#5B6B62] dark:text-[#98ABA0] mt-0.5 leading-relaxed">
            {backupCodes
              ? bn
                ? 'এই ৮টি কোড শুধুমাত্র একবার দেখানো হচ্ছে। প্রতিটি কোড ১ বার ব্যবহার করা যাবে।'
                : 'These 8 codes are shown ONLY ONCE. Each code can be used once to sign in if you lose your device.'
              : bn
                ? 'Google Authenticator বা Authy অ্যাপ দিয়ে QR কোড স্ক্যান করে ৬ অঙ্কের কোড দিন।'
                : 'Scan the QR code with Google Authenticator or Authy, then enter the 6-digit code below.'}
          </p>
        </div>
      </div>

      {backupCodes ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {backupCodes.map((b) => (
              <div
                key={b}
                className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] px-3 py-2.5 text-center font-mono text-sm font-bold tracking-wider text-[#063D27] dark:text-[#A7F3D0] select-all"
              >
                {b}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleCopyBackups()}
              className="flex-1 min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#0D1612] hover:bg-[#F7F8F5] text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {copiedBackups ? <Check className="w-4 h-4 text-[#0B5D3B]" /> : <Copy className="w-4 h-4" />}
              <span>{copiedBackups ? (bn ? 'কপি হয়েছে' : 'Copied') : (bn ? 'সব কপি করুন' : 'Copy All')}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadBackups}
              className="flex-1 min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#0D1612] hover:bg-[#F7F8F5] text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{bn ? 'ফাইল ডাউনলোড' : 'Download .txt'}</span>
            </button>
          </div>

          <label className="flex items-start gap-2.5 rounded-xl bg-[#FFF7ED] dark:bg-[#2E1E12] border border-[#F97316]/30 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={savedConfirmed}
              onChange={(e) => setSavedConfirmed(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#0B5D3B]"
            />
            <span className="text-xs font-semibold text-[#9A3412] dark:text-[#FDBA74] leading-relaxed">
              {bn
                ? 'আমি এই ৮টি ব্যাকআপ কোড নিরাপদ স্থানে সংরক্ষণ করেছি এবং জানি এগুলো আর দেখানো হবে না।'
                : 'I have saved these 8 backup codes safely and understand they will not be shown again.'}
            </span>
          </label>

          <button
            type="button"
            disabled={!savedConfirmed}
            onClick={onComplete}
            className="w-full min-h-[46px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {bn ? 'সম্পন্ন — ড্যাশবোর্ডে প্রবেশ করুন' : 'Done — Continue to Admin'}
          </button>
        </div>
      ) : (
        <form onSubmit={handleVerifyAndEnable} className="space-y-4">
          <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-4 flex flex-col items-center gap-3">
            {qrUrl && !qrFailed ? (
              <img
                src={qrUrl}
                alt={bn ? '2FA QR কোড' : '2FA QR Code'}
                className="w-48 h-48 rounded-xl bg-white p-2 border border-[#E3E9E4]"
              />
            ) : !qrFailed ? (
              <div className="w-48 h-48 rounded-xl bg-white/60 dark:bg-white/5 flex items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#0B5D3B]" />
              </div>
            ) : (
              <div className="text-xs text-[#92400E] text-center">
                {bn ? 'QR দেখানো যায়নি — নিচের ম্যানুয়াল কী ব্যবহার করুন।' : 'QR unavailable — use the manual key below.'}
              </div>
            )}

            <div className="w-full space-y-1">
              <div className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#98ABA0] text-center">
                {bn ? 'ম্যানুয়াল সেটআপ কী:' : 'Manual setup key:'}
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-3 py-2 rounded-lg bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] text-xs font-mono font-bold text-[#063D27] dark:text-[#A7F3D0] text-center break-all select-all">
                  {secret}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopySecret()}
                  className="min-h-[38px] px-3 rounded-lg bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {copiedSecret ? <Check className="w-3.5 h-3.5 text-[#0B5D3B]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedSecret ? (bn ? 'কপি' : 'Copied') : (bn ? 'কপি' : 'Copy')}</span>
                </button>
              </div>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5] flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="totp-setup-code"
              className="block text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] mb-1.5"
            >
              {bn ? 'অ্যাপ থেকে ৬ অঙ্কের কোড দিন' : 'Enter 6-digit code from app'}
            </label>
            <input
              id="totp-setup-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              disabled={busy}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              className="w-full min-h-[48px] px-4 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-center text-xl font-extrabold tracking-[0.35em] text-[#063D27] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B] tabular-nums"
            />
          </div>

          <div className="flex flex-col-reverse sm:flex-row gap-2">
            {onCancel && !mandatory && (
              <button
                type="button"
                disabled={busy}
                onClick={onCancel}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] cursor-pointer"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
            )}
            {mandatory && onLogout && (
              <button
                type="button"
                disabled={busy}
                onClick={onLogout}
                className="min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>{bn ? 'লগআউট' : 'Sign out'}</span>
              </button>
            )}
            <button
              type="submit"
              disabled={busy || code.replace(/\D/g, '').length !== 6}
              className="flex-1 min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{bn ? 'যাচাই করে 2FA চালু করুন' : 'Verify & Enable 2FA'}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );

  if (mandatory) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0D1612] flex items-center justify-center p-4">
        {content}
      </div>
    );
  }
  return content;
};

interface AdminTwoFactorChallengeProps {
  email: string;
  onVerified: (info: { usedBackupCode: boolean; remainingBackups: number }) => void;
  onFailedAttempt?: () => void;
  onCancel: () => void;
}

export const AdminTwoFactorChallenge: React.FC<AdminTwoFactorChallengeProps> = ({
  email,
  onVerified,
  onFailedAttempt,
  onCancel,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';

  const [useBackup, setUseBackup] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const trimmed = code.trim();
    if (!trimmed) {
      setError(
        useBackup
          ? bn
            ? 'একটি ব্যাকআপ কোড লিখুন (যেমন ABCD-EFGH)।'
            : 'Enter a backup code (e.g. ABCD-EFGH).'
          : bn
            ? '৬ অঙ্কের কোড লিখুন।'
            : 'Enter the 6-digit code.'
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await verifyAdminTwoFactorChallenge({ email, code: trimmed });
      if (!res.ok) {
        onFailedAttempt?.();
        setError(
          useBackup
            ? bn
              ? 'ব্যাকআপ কোডটি সঠিক নয় বা ইতিমধ্যেই ব্যবহৃত হয়েছে।'
              : 'Invalid or already-used backup code.'
            : bn
              ? 'কোডটি সঠিক নয়। সময় ঠিক আছে কি না দেখে আবার চেষ্টা করুন।'
              : 'Invalid authenticator code. Please check your device clock and try again.'
        );
        return;
      }
      onVerified({
        usedBackupCode: res.usedBackupCode,
        remainingBackups: res.remainingBackups,
      });
    } catch (err) {
      setError(
        getSafeUiErrorMessage(
          err,
          bn ? '2FA যাচাই করা যায়নি।' : 'Could not verify 2FA code.',
          lang
        )
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] border border-[#0B5D3B]/30 p-4 space-y-3.5"
    >
      <div className="flex items-start gap-2.5">
        <KeyRound className="w-5 h-5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <div className="text-sm font-bold text-[#063D27] dark:text-[#ECF3EE]">
            {bn ? 'টু-ফ্যাক্টর যাচাইকরণ (2FA)' : 'Two-Factor Verification'}
          </div>
          <p className="text-xs text-[#14201A]/80 dark:text-[#98ABA0] leading-relaxed">
            {useBackup
              ? bn
                ? 'আপনার ৮টি ওয়ান-টাইম ব্যাকআপ কোডের যেকোনো একটি দিন (ব্যবহারের পর সেটি বাতিল হবে)।'
                : 'Enter one of your one-time backup codes (it will be consumed on use).'
              : bn
                ? `${email} অ্যাকাউন্টের জন্য অথেনটিকেটর অ্যাপের ৬ অঙ্কের কোড দিন।`
                : `Enter the 6-digit code from your authenticator app for ${email}.`}
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-2.5 text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]"
        >
          {error}
        </div>
      )}

      <input
        type="text"
        inputMode={useBackup ? 'text' : 'numeric'}
        autoComplete="one-time-code"
        maxLength={useBackup ? 12 : 6}
        value={code}
        disabled={busy}
        onChange={(e) =>
          setCode(
            useBackup
              ? e.target.value.toUpperCase()
              : e.target.value.replace(/\D/g, '').slice(0, 6)
          )
        }
        placeholder={useBackup ? 'ABCD-EFGH' : '000000'}
        className="w-full min-h-[48px] px-4 rounded-xl bg-white dark:bg-[#0D1612] border border-[#0B5D3B]/30 text-center text-lg font-extrabold tracking-[0.25em] text-[#063D27] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B] tabular-nums"
      />

      <div className="flex items-center justify-between gap-2 text-xs">
        <button
          type="button"
          onClick={() => {
            setUseBackup((p) => !p);
            setCode('');
            setError(null);
          }}
          className="font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] underline underline-offset-2 cursor-pointer"
        >
          {useBackup
            ? bn
              ? 'অথেনটিকেটর কোড ব্যবহার করুন'
              : 'Use authenticator code'
            : bn
              ? 'ব্যাকআপ কোড ব্যবহার করুন'
              : 'Use a backup code'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="font-semibold text-[#5B6B62] dark:text-[#98ABA0] hover:text-[#DC2626] cursor-pointer"
        >
          {bn ? 'বাতিল' : 'Cancel'}
        </button>
      </div>

      <button
        type="submit"
        disabled={busy}
        className="w-full min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
      >
        {busy && <Loader2 className="w-4 h-4 animate-spin" />}
        <span>{bn ? 'যাচাই করে প্রবেশ করুন' : 'Verify & Sign In'}</span>
      </button>
    </form>
  );
};
