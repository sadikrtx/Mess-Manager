import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAdminAuth } from '../../contexts/AdminAuthContext';
import { usePreferences } from '../../contexts/PreferencesContext';
import { mapAdminAuthError } from '../../lib/authErrors';
import { bi } from '../../lib/i18n';

interface AdminAccountModalProps {
  open: boolean;
  onClose: () => void;
}

export const AdminAccountModal: React.FC<AdminAccountModalProps> = ({
  open,
  onClose,
}) => {
  const {
    adminUser,
    hasPasswordProvider,
    hasGoogleProvider,
    setPasswordForAdmin,
    changePasswordAdmin,
    linkGoogleToAdmin,
  } = useAdminAuth();
  const { lang } = usePreferences();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [linkCurrentPassword, setLinkCurrentPassword] = useState('');
  const [needsPasswordForLink, setNeedsPasswordForLink] = useState(false);

  const [busyAction, setBusyAction] = useState<'none' | 'password' | 'google'>(
    'none'
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setLinkCurrentPassword('');
      setNeedsPasswordForLink(false);
      setShowCurrent(false);
      setShowNew(false);
      setShowConfirm(false);
      setErrorMessage(null);
      setSuccessMessage(null);
    }
  }, [open]);

  if (!open || !adminUser) return null;

  const isBusy = busyAction !== 'none';

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;

    setErrorMessage(null);
    setSuccessMessage(null);

    if (hasPasswordProvider && !currentPassword) {
      setErrorMessage(
        bi(lang, 'বর্তমান পাসওয়ার্ড লিখুন।', 'Enter your current password.')
      );
      return;
    }
    if (newPassword.length < 6) {
      setErrorMessage(
        bi(
          lang,
          'নতুন পাসওয়ার্ড কমপক্ষে 6 অক্ষরের হতে হবে।',
          'New password must be at least 6 characters.'
        )
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage(
        bi(
          lang,
          'নতুন পাসওয়ার্ড দুটি মিলছে না।',
          'New passwords do not match.'
        )
      );
      return;
    }

    setBusyAction('password');
    try {
      if (hasPasswordProvider) {
        await changePasswordAdmin(currentPassword, newPassword);
        setSuccessMessage(
          bi(
            lang,
            'অ্যাডমিন পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে।',
            'Admin password changed successfully.'
          )
        );
      } else {
        await setPasswordForAdmin(newPassword);
        setSuccessMessage(
          bi(
            lang,
            'পাসওয়ার্ড সেট হয়েছে। এখন আপনি Google এবং ইমেইল/পাসওয়ার্ড দুভাবেই /admin/login-এ প্রবেশ করতে পারবেন।',
            'Password set. You can now log in to /admin/login with either Google or email/password.'
          )
        );
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      const mapped = mapAdminAuthError(err, 'password', lang);
      setErrorMessage(mapped.message);
    } finally {
      setBusyAction('none');
    }
  };

  const handleLinkGoogle = async () => {
    if (isBusy) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    if (needsPasswordForLink && !linkCurrentPassword) {
      setErrorMessage(
        bi(
          lang,
          'নিরাপত্তা যাচাইয়ের জন্য আপনার বর্তমান পাসওয়ার্ড লিখুন।',
          'Enter your current password to verify before linking Google.'
        )
      );
      return;
    }

    setBusyAction('google');
    try {
      await linkGoogleToAdmin(
        needsPasswordForLink ? linkCurrentPassword : undefined
      );
      setNeedsPasswordForLink(false);
      setLinkCurrentPassword('');
      setSuccessMessage(
        bi(
          lang,
          'Google অ্যাকাউন্ট সফলভাবে যুক্ত হয়েছে। এখন Google এবং পাসওয়ার্ড দুভাবেই লগইন করতে পারবেন।',
          'Google account linked successfully. You can now sign in with either Google or password.'
        )
      );
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/requires-recent-login') {
        setNeedsPasswordForLink(true);
        setErrorMessage(
          bi(
            lang,
            'নিরাপত্তার জন্য আপনার বর্তমান পাসওয়ার্ড নিচে লিখে আবার "Google যুক্ত করুন" চাপুন।',
            'For security, enter your current password below and click Link Google again.'
          )
        );
      } else {
        const mapped = mapAdminAuthError(err, 'link', lang);
        setErrorMessage(mapped.message);
      }
    } finally {
      setBusyAction('none');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-account-modal-title"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-[#14201A]/55 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl p-6 pb-[calc(1.75rem+env(safe-area-inset-bottom))] sm:p-7 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="admin-account-modal-title"
                className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE]"
              >
                {bi(
                  lang,
                  'অ্যাডমিন অ্যাকাউন্ট ও পাসওয়ার্ড',
                  'Admin Sign-In & Security'
                )}
              </h2>
              <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] break-all">
                {adminUser.email}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label={bi(lang, 'বন্ধ করুন', 'Close')}
            className="w-10 h-10 rounded-xl text-[#5B6B62] dark:text-[#98ABA0] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] hover:text-[#14201A] dark:hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Linked sign-in methods summary */}
        <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3.5 space-y-2">
          <div className="text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0]">
            {bi(lang, 'সংযুক্ত লগইন পদ্ধতিসমূহ', 'Connected sign-in methods')}
          </div>
          <div className="flex flex-wrap gap-2">
            <span
              className={`rounded-lg px-2.5 py-1 text-xs font-bold border ${
                hasGoogleProvider
                  ? 'bg-[#EAF4EE] dark:bg-[#1B2C24] border-[#0B5D3B]/25 text-[#0B5D3B] dark:text-[#6EE7B7]'
                  : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62] dark:text-[#98ABA0]'
              }`}
            >
              Google:{' '}
              {hasGoogleProvider
                ? bi(lang, 'যুক্ত আছে ✓', 'Linked ✓')
                : bi(lang, 'যুক্ত নয়', 'Not linked')}
            </span>
            <span
              className={`rounded-lg px-2.5 py-1 text-xs font-bold border ${
                hasPasswordProvider
                  ? 'bg-[#EAF4EE] dark:bg-[#1B2C24] border-[#0B5D3B]/25 text-[#0B5D3B] dark:text-[#6EE7B7]'
                  : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62] dark:text-[#98ABA0]'
              }`}
            >
              {bi(lang, 'পাসওয়ার্ড', 'Password')}:{' '}
              {hasPasswordProvider
                ? bi(lang, 'সেট করা আছে ✓', 'Set ✓')
                : bi(lang, 'সেট করা নেই', 'Not set')}
            </span>
          </div>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/20 p-3.5 text-sm text-[#DC2626] dark:text-[#FCA5A5] flex items-start gap-2.5"
          >
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <p className="font-medium leading-snug">{errorMessage}</p>
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            className="rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] border border-[#15803D]/25 p-3.5 text-sm text-[#15803D] dark:text-[#6EE7B7] flex items-start gap-2.5"
          >
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
            <p className="font-medium leading-snug">{successMessage}</p>
          </div>
        )}

        {/* Link Google if missing */}
        {!hasGoogleProvider && (
          <div className="rounded-xl border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
              <Link2 className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>
                {bi(
                  lang,
                  'একই ইমেইলে Google অ্যাকাউন্ট লিংক করুন',
                  'Link Google to this email account'
                )}
              </span>
            </div>
            <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] leading-relaxed">
              {bi(
                lang,
                `Google যুক্ত করলে ${adminUser.email} দিয়ে এক ক্লিকেই অ্যাডমিন প্যানেলে লগইন করতে পারবেন।`,
                `Linking Google lets you sign in with ${adminUser.email} via Google in one click.`
              )}
            </p>
            {needsPasswordForLink && (
              <input
                type="password"
                autoComplete="new-password"
                value={linkCurrentPassword}
                onChange={(e) => setLinkCurrentPassword(e.target.value)}
                disabled={isBusy}
                placeholder={bi(
                  lang,
                  'বর্তমান পাসওয়ার্ড লিখুন',
                  'Enter current password'
                )}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
              />
            )}
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleLinkGoogle()}
              className="w-full min-h-[44px] px-4 rounded-xl bg-white dark:bg-[#0D1612] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              {busyAction === 'google' && (
                <Loader2 className="w-4 h-4 animate-spin text-[#0B5D3B]" />
              )}
              <span>
                {bi(lang, 'Google অ্যাকাউন্ট লিংক করুন', 'Link Google account')}
              </span>
            </button>
          </div>
        )}

        {/* Set or Change Password Form */}
        <form onSubmit={handlePasswordSubmit} noValidate className="space-y-3.5">
          <div className="flex items-center gap-2 text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
            <KeyRound className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
            <span>
              {hasPasswordProvider
                ? bi(lang, 'অ্যাডমিন পাসওয়ার্ড বদলান', 'Change admin password')
                : bi(
                    lang,
                    'Google লগইনের পর পাসওয়ার্ড সেট করুন',
                    'Set password after Google login'
                  )}
            </span>
          </div>

          {hasPasswordProvider && (
            <div>
              <label
                htmlFor="adm-cur-pass"
                className="block text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-1"
              >
                {bi(lang, 'বর্তমান পাসওয়ার্ড', 'Current password')}
              </label>
              <div className="relative">
                <input
                  id="adm-cur-pass"
                  type={showCurrent ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  disabled={isBusy}
                  className="w-full min-h-[44px] pl-3.5 pr-11 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrent((p) => !p)}
                  aria-label={bi(
                    lang,
                    'পাসওয়ার্ড দেখুন বা লুকান',
                    'Toggle password visibility'
                  )}
                  className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg text-[#5B6B62] dark:text-[#98ABA0] flex items-center justify-center cursor-pointer"
                >
                  {showCurrent ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="adm-new-pass"
              className="block text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-1"
            >
              {bi(
                lang,
                'নতুন পাসওয়ার্ড (কমপক্ষে 6 অক্ষর)',
                'New password (min 6 characters)'
              )}
            </label>
            <div className="relative">
              <input
                id="adm-new-pass"
                type={showNew ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={isBusy}
                className="w-full min-h-[44px] pl-3.5 pr-11 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
              />
              <button
                type="button"
                onClick={() => setShowNew((p) => !p)}
                aria-label={bi(
                  lang,
                  'পাসওয়ার্ড দেখুন বা লুকান',
                  'Toggle password visibility'
                )}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg text-[#5B6B62] dark:text-[#98ABA0] flex items-center justify-center cursor-pointer"
              >
                {showNew ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="adm-conf-pass"
              className="block text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-1"
            >
              {bi(lang, 'পাসওয়ার্ড নিশ্চিত করুন', 'Confirm password')}
            </label>
            <div className="relative">
              <input
                id="adm-conf-pass"
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={isBusy}
                className="w-full min-h-[44px] pl-3.5 pr-11 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((p) => !p)}
                aria-label={bi(
                  lang,
                  'পাসওয়ার্ড দেখুন বা লুকান',
                  'Toggle password visibility'
                )}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg text-[#5B6B62] dark:text-[#98ABA0] flex items-center justify-center cursor-pointer"
              >
                {showConfirm ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isBusy}
            className="w-full min-h-[46px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            {busyAction === 'password' && (
              <Loader2 className="w-4 h-4 animate-spin" />
            )}
            <span>
              {hasPasswordProvider
                ? bi(lang, 'পাসওয়ার্ড আপডেট করুন', 'Update password')
                : bi(lang, 'পাসওয়ার্ড সেট করুন', 'Set password')}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};
