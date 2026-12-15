import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { mapAuthError } from '../lib/authErrors';

interface PasswordModalProps {
  open: boolean;
  onClose: () => void;
}

export const PasswordModal: React.FC<PasswordModalProps> = ({ open, onClose }) => {
  const { hasPasswordProvider, setPasswordForGoogleUser, changePassword } = useAuth();
  const { lang, t, bi } = usePreferences();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowCurrent(false);
      setShowNew(false);
      setShowConfirm(false);
      setErrorMessage(null);
      setSuccessMessage(null);
    }
  }, [open]);

  if (!open) return null;

  const isChangeMode = hasPasswordProvider;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;

    setErrorMessage(null);
    setSuccessMessage(null);

    if (isChangeMode && !currentPassword) {
      setErrorMessage(bi('বর্তমান পাসওয়ার্ড লিখুন।', 'Enter your current password.'));
      return;
    }

    if (newPassword.length < 6) {
      setErrorMessage(
        bi('নতুন পাসওয়ার্ড কমপক্ষে 6 অক্ষরের হতে হবে।', 'New password must be at least 6 characters.')
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage(bi('নতুন পাসওয়ার্ড দুটি মিলছে না।', 'New passwords do not match.'));
      return;
    }

    setBusy(true);
    try {
      if (isChangeMode) {
        await changePassword(currentPassword, newPassword);
        setSuccessMessage(
          bi('পাসওয়ার্ড সফলভাবে বদলানো হয়েছে।', 'Password changed successfully.')
        );
      } else {
        await setPasswordForGoogleUser(newPassword);
        setSuccessMessage(
          bi(
            'পাসওয়ার্ড সফলভাবে সেট হয়েছে। এখন ইমেইল ও পাসওয়ার্ড দিয়েও লগইন করতে পারবেন।',
            'Password set successfully. You can now also sign in with email and password.'
          )
        );
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (error) {
      const mapped = mapAuthError(error, 'password', lang);
      setErrorMessage(mapped.message);
    } finally {
      setBusy(false);
    }
  };

  const titleLabel = isChangeMode
    ? bi('পাসওয়ার্ড বদলান', 'Change password')
    : bi('পাসওয়ার্ড সেট করুন', 'Set password');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="password-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 pb-8 sm:p-7">
        <div className="flex items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <h2 id="password-modal-title" className="text-lg font-bold text-[#14201A]">
              {titleLabel}
            </h2>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] hover:text-[#14201A] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mb-4 rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3.5 text-sm text-[#DC2626] flex items-start gap-2.5"
          >
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <p className="font-medium leading-snug">{errorMessage}</p>
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            className="mb-4 rounded-xl bg-[#EAF4EE] border border-[#15803D]/25 p-3.5 text-sm text-[#15803D] flex items-start gap-2.5"
          >
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
            <p className="font-medium leading-snug">{successMessage}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {isChangeMode && (
            <div>
              <label
                htmlFor="current-password"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                {bi('বর্তমান পাসওয়ার্ড', 'Current password')}
              </label>
              <div className="relative">
                <input
                  id="current-password"
                  type={showCurrent ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  disabled={busy}
                  className="w-full min-h-[48px] pl-3.5 pr-12 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                />
                <button
                  type="button"
                  aria-label={
                    showCurrent
                      ? bi('পাসওয়ার্ড লুকান', 'Hide password')
                      : bi('পাসওয়ার্ড দেখুন', 'Show password')
                  }
                  onClick={() => setShowCurrent((p) => !p)}
                  className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 rounded-lg text-[#5B6B62] hover:text-[#14201A] flex items-center justify-center cursor-pointer"
                >
                  {showCurrent ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="new-password"
              className="block text-sm font-semibold text-[#14201A] mb-1.5"
            >
              {bi('নতুন পাসওয়ার্ড', 'New password')}
            </label>
            <div className="relative">
              <input
                id="new-password"
                type={showNew ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={busy}
                className="w-full min-h-[48px] pl-3.5 pr-12 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
              />
              <button
                type="button"
                aria-label={
                  showNew
                    ? bi('পাসওয়ার্ড লুকান', 'Hide password')
                    : bi('পাসওয়ার্ড দেখুন', 'Show password')
                }
                onClick={() => setShowNew((p) => !p)}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 rounded-lg text-[#5B6B62] hover:text-[#14201A] flex items-center justify-center cursor-pointer"
              >
                {showNew ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="confirm-password"
              className="block text-sm font-semibold text-[#14201A] mb-1.5"
            >
              {bi('পাসওয়ার্ড নিশ্চিত করুন', 'Confirm password')}
            </label>
            <div className="relative">
              <input
                id="confirm-password"
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={busy}
                className="w-full min-h-[48px] pl-3.5 pr-12 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
              />
              <button
                type="button"
                aria-label={
                  showConfirm
                    ? bi('পাসওয়ার্ড লুকান', 'Hide password')
                    : bi('পাসওয়ার্ড দেখুন', 'Show password')
                }
                onClick={() => setShowConfirm((p) => !p)}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 rounded-lg text-[#5B6B62] hover:text-[#14201A] flex items-center justify-center cursor-pointer"
              >
                {showConfirm ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[48px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {busy && <Loader2 className="w-5 h-5 animate-spin" />}
            <span>{titleLabel}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
