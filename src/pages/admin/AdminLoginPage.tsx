import React, { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Clock,
  Loader2,
  Lock,
  LogOut,
  Mail,
  ShieldCheck,
  ShieldX,
} from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { bi } from '../../lib/i18n';
import { ADMIN_ROLE_LABELS } from '../../lib/adminConfig';
import {
  appendPlatformAudit,
  clearAdminSession,
  resolveAdminAccess,
  startAdminSession,
  touchStaffLastLogin,
} from '../../lib/adminService';
import { getSafeUiErrorMessage } from '../../lib/authErrors';
import { adminAuth } from '../../lib/firebase';
import { useAdminAuth } from '../../contexts/AdminAuthContext';

export const AdminLoginPage: React.FC = () => {
  const {
    adminUser: user,
    adminAuthReady: authReady,
    signInWithGoogleAdmin: signInWithGoogle,
    signInWithEmailAdmin: signInWithEmail,
    logoutAdmin: logout,
  } = useAdminAuth();
  const { lang, t } = usePreferences();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deniedMessage, setDeniedMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const reasonParam = searchParams.get('reason');
  const redirectTarget =
    (location.state as { from?: { pathname?: string } } | null)?.from
      ?.pathname || '/admin';

  const completeAdminVerification = async () => {
    const currentUser = adminAuth.currentUser;
    if (!currentUser) {
      setErrorMsg('লগইন সম্পন্ন হয়নি। আবার চেষ্টা করুন।');
      return;
    }

    const resolution = await resolveAdminAccess(currentUser);
    if (!resolution.allowed) {
      clearAdminSession(currentUser.uid);
      if (resolution.email) {
        await appendPlatformAudit({
          actorEmail: resolution.email,
          action: 'login_denied',
          targetType: 'auth',
          reason: resolution.reasonCode,
          details: 'অ্যাডমিন প্যানেলে প্রবেশের চেষ্টা প্রত্যাখ্যাত হয়েছে',
        });
      }
      setDeniedMessage(resolution.message);
      return;
    }

    startAdminSession(currentUser.uid);
    await touchStaffLastLogin(resolution.email);
    await appendPlatformAudit({
      actorEmail: resolution.email,
      action: 'login_success',
      targetType: 'auth',
      details: `সফল অ্যাডমিন লগইন (${ADMIN_ROLE_LABELS[resolution.role]})`,
    });

    navigate(
      redirectTarget.startsWith('/admin') && redirectTarget !== '/admin/login'
        ? redirectTarget
        : '/admin',
      { replace: true }
    );
  };

  const handleGoogleAdminLogin = async () => {
    setErrorMsg(null);
    setDeniedMessage(null);
    setSubmitting(true);
    try {
      await signInWithGoogle();
      await completeAdminVerification();
    } catch (err) {
      setErrorMsg(
        getSafeUiErrorMessage(
          err,
          bi(lang, 'Google লগইন করা যায়নি। আবার চেষ্টা করুন।', 'Google sign-in failed. Please try again.'),
          lang
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setDeniedMessage(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg('ইমেইল ও পাসওয়ার্ড দিন।');
      return;
    }
    setSubmitting(true);
    try {
      await signInWithEmail(trimmedEmail, password);
      await completeAdminVerification();
    } catch (err) {
      setErrorMsg(
        getSafeUiErrorMessage(
          err,
          bi(lang, 'ইমেইল বা পাসওয়ার্ড সঠিক নয়।', 'Incorrect email or password.'),
          lang
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleContinueWithCurrentAccount = async () => {
    setErrorMsg(null);
    setDeniedMessage(null);
    setSubmitting(true);
    try {
      await completeAdminVerification();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSwitchAccount = async () => {
    setSubmitting(true);
    setDeniedMessage(null);
    setErrorMsg(null);
    try {
      clearAdminSession(user?.uid);
      await logout();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-5">
        {/* Top Back Link */}
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#5B6B62] hover:text-[#0B5D3B] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t('admin.backHome')}</span>
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#063D27] text-white px-3 py-1 text-xs font-bold">
            <ShieldCheck className="w-3.5 h-3.5" />
            {t('admin.portal')}
          </span>
        </div>

        {/* Main Card */}
        <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2">
            <div className="flex justify-center">
              <BrandLogo size="md" />
            </div>
            <h1 className="text-xl font-bold text-[#14201A] pt-1">
              {t('admin.loginTitle')}
            </h1>
            <p className="text-sm text-[#5B6B62]">
              {t('admin.loginSub')}
            </p>
          </div>
          {!isOnline && (
            <div
              role="alert"
              className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/30 p-3.5 text-xs sm:text-sm font-semibold text-[#92400E]"
            >
              {t('common.offlineDisabled')}
            </div>
          )}

          {reasonParam === 'idle' && (
            <div
              role="status"
              className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/30 p-3.5 flex items-start gap-2.5 text-[#92400E]"
            >
              <Clock className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
              <p className="text-xs sm:text-sm font-medium leading-relaxed">
                দীর্ঘক্ষণ নিষ্ক্রিয় থাকায় নিরাপত্তার কারণে আপনার অ্যাডমিন সেশন শেষ হয়েছে। আবার লগইন করুন।
              </p>
            </div>
          )}

          {reasonParam === 'revoked' && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-3.5 flex items-start gap-2.5 text-[#991B1B]"
            >
              <ShieldX className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
              <p className="text-xs sm:text-sm font-medium leading-relaxed">
                আপনার অ্যাডমিন অ্যাক্সেস প্রত্যাহার করা হয়েছে।
              </p>
            </div>
          )}

          {deniedMessage && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/30 p-4 flex items-start gap-3 text-[#991B1B]"
            >
              <ShieldX className="w-5 h-5 shrink-0 mt-0.5 text-[#DC2626]" />
              <div className="space-y-1">
                <div className="text-sm font-bold">অনুমতি নেই</div>
                <p className="text-xs sm:text-sm leading-relaxed">
                  {deniedMessage}
                </p>
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-3.5 flex items-start gap-2.5 text-[#DC2626]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="text-xs sm:text-sm font-medium">{errorMsg}</p>
            </div>
          )}

          {/* If already signed in with Firebase Auth, let user verify or switch accounts */}
          {authReady && user && (
            <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 space-y-3">
              <div className="text-xs font-semibold text-[#5B6B62]">
                {bi(lang, 'বর্তমানে সাইন ইন করা অ্যাকাউন্ট', 'Currently signed-in account')}
              </div>
              <div className="text-sm font-bold text-[#14201A] break-all">
                {user.email}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={submitting || !isOnline}
                  onClick={() => void handleContinueWithCurrentAccount()}
                  className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{bi(lang, 'এই অ্যাকাউন্টে প্রবেশ করুন', 'Continue with this account')}</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSwitchAccount()}
                  className="min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#F7F8F5] text-[#14201A] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{bi(lang, 'অন্য অ্যাকাউন্ট', 'Switch account')}</span>
                </button>
              </div>
            </div>
          )}

          {/* Google Sign-In */}
          <button
            type="button"
            disabled={submitting || !isOnline}
            onClick={() => void handleGoogleAdminLogin()}
            className="w-full min-h-[48px] px-4 rounded-xl bg-white hover:bg-[#F7F8F5] border border-[#E3E9E4] text-[#14201A] font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2.5 shadow-sm transition-colors disabled:opacity-60 cursor-pointer"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#0B5D3B]" />
            ) : (
              <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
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
            <span>{bi(lang, 'Google দিয়ে অ্যাডমিন লগইন', 'Admin login with Google')}</span>
          </button>

          <div className="relative flex items-center justify-center">
            <div className="border-t border-[#E3E9E4] w-full" />
            <span className="bg-white px-3 text-xs font-medium text-[#5B6B62] shrink-0">
              {t('login.orEmail')}
            </span>
            <div className="border-t border-[#E3E9E4] w-full" />
          </div>

          <form onSubmit={handleEmailAdminLogin} noValidate className="space-y-4">
            <div>
              <label
                htmlFor="admin-login-email"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                {bi(lang, 'অ্যাডমিন ইমেইল', 'Admin email')}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#5B6B62] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="admin-login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={submitting || !isOnline}
                  placeholder="admin@example.com"
                  className="w-full min-h-[48px] pl-10 pr-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="admin-login-password"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                {t('login.password')}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#5B6B62] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="admin-login-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting || !isOnline}
                  placeholder="••••••••"
                  className="w-full min-h-[48px] pl-10 pr-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !isOnline}
              className="w-full min-h-[48px] px-5 rounded-xl bg-[#063D27] hover:bg-[#0B5D3B] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{t('login.submitLogin')}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
