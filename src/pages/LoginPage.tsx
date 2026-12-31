import React, { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  Eye,
  EyeOff,
  Loader2,
  Moon,
  Sun,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { DevelopedByXadik } from '../components/DevelopedByXadik';
import { LegalSheet, type LegalDocKind } from '../components/LegalSheet';
import { OfflineScreen } from '../components/OfflineScreen';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useSystemConfig } from '../contexts/SystemConfigContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { mapAuthError } from '../lib/authErrors';
import { bi } from '../lib/i18n';
import { PROFILE_CONSTRAINTS } from '../lib/userProfile';
import { captureReferralFromUrl } from '../lib/growthSeoService';

type AuthMode = 'login' | 'signup';

const GoogleMark: React.FC = () => (
  <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3.02h3.88c2.27-2.09 3.54-5.17 3.54-8.89Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.94-2.91l-3.88-3.02c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.27v3.11A12 12 0 0 0 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.26A7.19 7.19 0 0 1 4.9 12c0-.79.14-1.56.38-2.26V6.63H1.27a12 12 0 0 0 0 10.74l4.01-3.11Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.78c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.27 6.63l4.01 3.11c.95-2.85 3.6-4.96 6.72-4.96Z"
    />
  </svg>
);

export const LoginPage: React.FC = () => {
  const {
    user,
    authReady,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendResetEmail,
    checkEmailProviders,
  } = useAuth();
  const { lang, setLanguage, resolvedTheme, setTheme, t } = usePreferences();
  const { isFeatureEnabled } = useSystemConfig();
  const registrationOpen = isFeatureEnabled('registration');
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialMode: AuthMode =
    searchParams.get('mode') === 'signup' ? 'signup' : 'login';

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [busyAction, setBusyAction] = useState<'none' | 'google' | 'submit' | 'reset'>('none');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [suggestGoogleLink, setSuggestGoogleLink] = useState(false);
  const [suggestSignup, setSuggestSignup] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [legalDoc, setLegalDoc] = useState<LegalDocKind | null>(null);

  useEffect(() => {
    captureReferralFromUrl();
    const paramMode = searchParams.get('mode') === 'signup' ? 'signup' : 'login';
    setMode(paramMode);
  }, [searchParams]);

  const fromState = (location.state as { from?: { pathname?: string; search?: string } } | null)
    ?.from;
  const rawNextParam = searchParams.get('next') || searchParams.get('redirect');
  const nextParam =
    rawNextParam === '/feed'
      ? '/app/feed'
      : rawNextParam?.startsWith('/feed?')
        ? `/app${rawNextParam}`
        : rawNextParam;

  const isSafeReturnPath = (candidate?: string | null): candidate is string =>
    Boolean(
      candidate &&
        (candidate.startsWith('/app') ||
          candidate.startsWith('/join/') ||
          candidate.startsWith('/area/') ||
          candidate.startsWith('/find-seat')) &&
        !candidate.startsWith('//')
    );

  let savedNext: string | null = null;
  try {
    savedNext = sessionStorage.getItem('mm_post_login_redirect');
  } catch {
    savedNext = null;
  }

  const candidateFromState = fromState?.pathname
    ? `${fromState.pathname}${fromState.search ?? ''}`
    : null;

  const redirectTarget = isSafeReturnPath(nextParam)
    ? nextParam
    : isSafeReturnPath(candidateFromState)
      ? candidateFromState
      : isSafeReturnPath(savedNext)
        ? savedNext
        : '/app';

  useEffect(() => {
    if (isSafeReturnPath(nextParam)) {
      try {
        sessionStorage.setItem('mm_post_login_redirect', nextParam);
      } catch {
        // Ignore
      }
    }
  }, [nextParam]);

  useEffect(() => {
    if (authReady && user && savedNext) {
      try {
        sessionStorage.removeItem('mm_post_login_redirect');
      } catch {
        // Ignore
      }
    }
  }, [authReady, user, savedNext]);

  if (!authReady) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F3F7F4] dark:bg-[#0D1411] flex flex-col items-center justify-center gap-3 px-4">
        <BrandLogo size="md" />
        <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
        <span className="text-xs font-medium text-[#5B6B62] dark:text-[#9CB0A5]">
          {bi(lang, 'লোড হচ্ছে…', 'Loading…')}
        </span>
      </div>
    );
  }

  if (user) {
    return <Navigate to={redirectTarget} replace />;
  }

  if (!isOnline) {
    return <OfflineScreen />;
  }

  const isBusy = busyAction !== 'none';

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMessage(null);
    setSuccessMessage(null);
    setSuggestGoogleLink(false);
    setSuggestSignup(false);
    const nextParams = new URLSearchParams();
    if (nextMode === 'signup') {
      nextParams.set('mode', 'signup');
    }
    if (isSafeReturnPath(nextParam)) {
      nextParams.set('next', nextParam);
    }
    const refCode = searchParams.get('ref');
    if (refCode) {
      nextParams.set('ref', refCode);
    }
    setSearchParams(nextParams, { replace: true });
  };

  const handleGoogleSignIn = async (openPasswordSetupIfNeeded = false) => {
    if (isBusy) return;
    setErrorMessage(null);
    setSuccessMessage(null);
    setSuggestGoogleLink(false);
    setSuggestSignup(false);
    setBusyAction('google');

    try {
      const signedInUser = await signInWithGoogle(email || undefined);
      const hasPassword = signedInUser.providerData.some(
        (provider) => provider.providerId === 'password'
      );
      if (openPasswordSetupIfNeeded && !hasPassword) {
        navigate('/app?setupPassword=1', { replace: true });
      } else {
        navigate(redirectTarget, { replace: true });
      }
    } catch (error) {
      const mapped = mapAuthError(error, 'google', lang);
      setErrorMessage(mapped.message);
    } finally {
      setBusyAction('none');
    }
  };

  const handleResetPassword = async () => {
    if (isBusy) return;
    setErrorMessage(null);
    setSuccessMessage(null);
    setSuggestGoogleLink(false);
    setSuggestSignup(false);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !PROFILE_CONSTRAINTS.EMAIL_REGEX.test(trimmedEmail)) {
      setErrorMessage(
        bi(
          lang,
          'পাসওয়ার্ড রিসেট করতে সঠিক ইমেইল লিখুন।',
          'Enter a valid email address to reset your password.'
        )
      );
      return;
    }

    setBusyAction('reset');
    try {
      await sendResetEmail(trimmedEmail);
      setSuccessMessage(
        bi(
          lang,
          'রিসেট লিংক আপনার ইমেইলে পাঠানো হয়েছে।',
          'A password reset link has been sent to your email.'
        )
      );
    } catch (error) {
      const mapped = mapAuthError(error, 'reset', lang);
      setErrorMessage(mapped.message);
    } finally {
      setBusyAction('none');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;

    setErrorMessage(null);
    setSuccessMessage(null);
    setSuggestGoogleLink(false);
    setSuggestSignup(false);

    const trimmedEmail = email.trim();
    const trimmedName = name.trim();

    if (mode === 'signup') {
      if (!registrationOpen) {
        setErrorMessage(
          bi(
            lang,
            'নতুন নিবন্ধন সাময়িকভাবে বন্ধ আছে। বিদ্যমান অ্যাকাউন্ট দিয়ে লগইন করুন।',
            'New account registration is temporarily paused. Please sign in with an existing account.'
          )
        );
        return;
      }
      if (trimmedName.length < PROFILE_CONSTRAINTS.NAME_MIN) {
        setErrorMessage(bi(lang, 'আপনার নাম লিখুন।', 'Enter your name.'));
        return;
      }
      if (trimmedName.length > PROFILE_CONSTRAINTS.NAME_MAX) {
        setErrorMessage(
          bi(lang, 'নাম 100 অক্ষরের মধ্যে লিখুন।', 'Name must be within 100 characters.')
        );
        return;
      }
    }

    if (!trimmedEmail || !PROFILE_CONSTRAINTS.EMAIL_REGEX.test(trimmedEmail)) {
      setErrorMessage(
        bi(lang, 'সঠিক ইমেইল ঠিকানা লিখুন।', 'Enter a valid email address.')
      );
      return;
    }

    if (password.length < 6) {
      setErrorMessage(
        bi(
          lang,
          'পাসওয়ার্ড কমপক্ষে 6 অক্ষরের হতে হবে।',
          'Password must be at least 6 characters.'
        )
      );
      return;
    }

    setBusyAction('submit');
    try {
      if (mode === 'signup') {
        await signUpWithEmail(trimmedName, trimmedEmail, password);
      } else {
        await signInWithEmail(trimmedEmail, password);
      }
      navigate(redirectTarget, { replace: true });
    } catch (error) {
      const code = (error as { code?: string })?.code ?? '';

      if (mode === 'signup' && code === 'auth/email-already-in-use') {
        const methods = await checkEmailProviders(trimmedEmail);
        if (methods.includes('password') && !methods.includes('google.com')) {
          setErrorMessage(
            bi(
              lang,
              'এই ইমেইলে আগেই অ্যাকাউন্ট আছে। লগইন ট্যাবে গিয়ে লগইন করুন।',
              'An account already exists with this email. Switch to the Log in tab to sign in.'
            )
          );
        } else {
          setErrorMessage(
            bi(
              lang,
              'এই ইমেইলে Google অ্যাকাউন্ট আছে। আগে Google দিয়ে লগইন করুন — তারপর পাসওয়ার্ড সেট করে দুভাবেই লগইন করতে পারবেন।',
              'This email uses a Google account. Sign in with Google first, then set a password to use either method.'
            )
          );
          setSuggestGoogleLink(true);
        }
      } else if (
        mode === 'login' &&
        (code === 'auth/wrong-password' ||
          code === 'auth/invalid-credential' ||
          code === 'auth/invalid-login-credentials')
      ) {
        const methods = await checkEmailProviders(trimmedEmail);
        if (methods.includes('google.com') && !methods.includes('password')) {
          setErrorMessage(
            bi(
              lang,
              'এই অ্যাকাউন্টটি Google দিয়ে খোলা হয়েছে। আগে Google দিয়ে লগইন করে পাসওয়ার্ড সেট করুন।',
              'This account was created with Google. Sign in with Google first to set a password.'
            )
          );
          setSuggestGoogleLink(true);
        } else {
          const mapped = mapAuthError(error, 'login', lang);
          setErrorMessage(mapped.message);
          setSuggestSignup(Boolean(mapped.suggestSignup));
        }
      } else {
        const mapped = mapAuthError(error, mode, lang);
        setErrorMessage(mapped.message);
        setSuggestGoogleLink(Boolean(mapped.suggestGoogleLink));
        setSuggestSignup(Boolean(mapped.suggestSignup));
      }
    } finally {
      setBusyAction('none');
    }
  };

  return (
    <div className="relative overflow-x-clip min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F3F7F4] dark:bg-[#0D1411] text-[#14201A] dark:text-[#EDF3EF] flex flex-col">
      {/* Subtle ambient mesh backdrop matching guest feed */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(ellipse_65%_50%_at_12%_0%,rgba(11,93,59,0.14),transparent_60%),radial-gradient(ellipse_55%_45%_at_90%_12%,rgba(249,115,22,0.10),transparent_55%),radial-gradient(ellipse_60%_50%_at_50%_100%,rgba(11,93,59,0.09),transparent_65%)] dark:bg-[radial-gradient(ellipse_65%_50%_at_12%_0%,rgba(16,185,129,0.12),transparent_60%),radial-gradient(ellipse_55%_45%_at_90%_12%,rgba(249,115,22,0.07),transparent_55%)]"
      />

      {/* Minimal Top Utility Bar */}
      <header className="relative z-10 w-full max-w-[960px] mx-auto px-4 sm:px-6 pt-3.5 pb-1 flex items-center justify-between gap-2">
        <Link
          to="/"
          className="inline-flex items-center gap-1 min-h-[38px] px-2.5 -ml-1 rounded-xl text-xs font-bold text-[#405248] dark:text-[#B9C8BF] hover:bg-white/60 dark:hover:bg-white/10 hover:text-[#0B5D3B] dark:hover:text-[#6EE7B7] transition-colors"
        >
          <ChevronLeft className="w-4 h-4 shrink-0" />
          <span>{bi(lang, 'ফিডে ফিরুন', 'Back to feed')}</span>
        </Link>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void setLanguage(lang === 'bn' ? 'en' : 'bn')}
            className="min-h-[34px] px-2.5 rounded-xl border border-white/80 dark:border-white/15 bg-white/70 dark:bg-[#17211C]/70 backdrop-blur-md text-[11px] font-bold text-[#14201A] dark:text-[#EDF3EF] hover:bg-white dark:hover:bg-[#1F2D26] cursor-pointer transition-colors"
            aria-label={lang === 'bn' ? 'Switch to English' : 'বাংলায় পরিবর্তন করুন'}
          >
            {lang === 'bn' ? 'EN' : 'বাংলা'}
          </button>
          <button
            type="button"
            onClick={() => void setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
            aria-label={t('settings.theme')}
            className="w-[34px] h-[34px] rounded-xl border border-white/80 dark:border-white/15 bg-white/70 dark:bg-[#17211C]/70 backdrop-blur-md text-[#14201A] dark:text-[#EDF3EF] hover:bg-white dark:hover:bg-[#1F2D26] flex items-center justify-center transition-colors cursor-pointer"
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="w-4 h-4 text-[#F97316]" />
            ) : (
              <Moon className="w-4 h-4 text-[#5B6B62]" />
            )}
          </button>
        </div>
      </header>

      {/* Centered Compact Frosted Glass Card */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 py-6 sm:py-8">
        <div className="w-full max-w-[388px]">
          <div className="rounded-3xl bg-white/78 dark:bg-[#17211C]/78 backdrop-blur-xl border border-white/90 dark:border-white/12 shadow-[0_14px_42px_rgba(11,93,59,0.09)] p-5 sm:p-6">
            {/* Compact Brand + Mode Heading */}
            <div className="flex flex-col items-center text-center mb-5">
              <Link to="/" className="inline-flex">
                <BrandLogo size="sm" />
              </Link>
              <h1 className="mt-3 text-xl font-extrabold tracking-tight text-[#14201A] dark:text-[#EDF3EF]">
                {mode === 'login' ? t('landing.login') : t('login.submitSignup')}
              </h1>
              <p className="mt-0.5 text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                {mode === 'login'
                  ? bi(lang, 'মেস ফ্যামিলিতে স্বাগতম', 'Welcome back to MessFamily')
                  : bi(lang, 'সম্পূর্ণ ফ্রি অ্যাকাউন্ট তৈরি করুন', 'Create your free account in seconds')}
              </p>
            </div>

            {mode === 'signup' && !registrationOpen && (
              <div
                role="status"
                className="mb-3.5 rounded-xl bg-[#FFFBEB]/95 dark:bg-[#312410] border border-[#F59E0B]/40 p-3 text-xs font-semibold text-[#92400E] dark:text-[#FCD34D]"
              >
                {bi(
                  lang,
                  'নতুন নিবন্ধন সাময়িকভাবে বন্ধ আছে। আগের অ্যাকাউন্ট থাকলে লগইন করুন।',
                  'New registrations are temporarily paused. Please sign in with an existing account.'
                )}
              </div>
            )}

            {/* Google Sign-In Button */}
            <button
              type="button"
              disabled={isBusy || (mode === 'signup' && !registrationOpen)}
              onClick={() => void handleGoogleSignIn(false)}
              className="w-full min-h-[44px] px-4 rounded-xl bg-white/90 dark:bg-[#101814]/80 hover:bg-white dark:hover:bg-[#101814] border border-[#DCE5DF] dark:border-white/15 text-[#14201A] dark:text-[#EDF3EF] font-bold text-sm inline-flex items-center justify-center gap-2.5 shadow-[0_2px_8px_rgba(11,93,59,0.04)] transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {busyAction === 'google' ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#0B5D3B]" />
              ) : (
                <GoogleMark />
              )}
              <span>{t('login.googleBtn')}</span>
            </button>

            {/* Subtle Divider */}
            <div className="my-3.5 flex items-center gap-2.5">
              <div className="h-px flex-1 bg-[#DCE5DF]/90 dark:bg-white/10" />
              <span className="text-[11px] font-semibold text-[#687970] dark:text-[#8CA095]">
                {bi(lang, 'অথবা', 'or')}
              </span>
              <div className="h-px flex-1 bg-[#DCE5DF]/90 dark:bg-white/10" />
            </div>

            {/* Feedback Alerts */}
            {errorMessage && (
              <div
                role="alert"
                className="mb-3.5 rounded-xl bg-[#FEF2F2] dark:bg-[#311618] border border-[#DC2626]/20 p-3 text-xs text-[#DC2626] dark:text-[#FCA5A5]"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <p className="font-medium leading-snug">{errorMessage}</p>
                </div>

                {suggestGoogleLink && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleGoogleSignIn(true)}
                    className="mt-2.5 w-full min-h-[40px] px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center justify-center cursor-pointer"
                  >
                    {bi(
                      lang,
                      'Google দিয়ে লগইন করে পাসওয়ার্ড সেট করুন',
                      'Sign in with Google and set a password'
                    )}
                  </button>
                )}

                {suggestSignup && (
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className="mt-2 text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] underline underline-offset-2 cursor-pointer"
                  >
                    {t('login.submitSignup')}
                  </button>
                )}
              </div>
            )}

            {successMessage && (
              <div
                role="status"
                className="mb-3.5 rounded-xl bg-[#EAF4EE] dark:bg-[#142D22] border border-[#15803D]/25 p-3 text-xs text-[#15803D] dark:text-[#6EE7B7] flex items-start gap-2"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <p className="font-medium leading-snug">{successMessage}</p>
              </div>
            )}

            {/* Compact Email / Password Form */}
            <form onSubmit={handleSubmit} noValidate className="space-y-3">
              {mode === 'signup' && (
                <div>
                  <label
                    htmlFor="auth-name"
                    className="block text-xs font-bold text-[#14201A] dark:text-[#EDF3EF] mb-1"
                  >
                    {t('login.name')}
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    maxLength={PROFILE_CONSTRAINTS.NAME_MAX}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={isBusy}
                    placeholder={bi(lang, 'আপনার পূর্ণ নাম', 'Your full name')}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-white/85 dark:bg-[#101814]/80 border border-[#DCE5DF] dark:border-white/12 text-[#14201A] dark:text-[#EDF3EF] placeholder:text-[#788880] text-sm focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/18 transition-colors disabled:opacity-60"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-bold text-[#14201A] dark:text-[#EDF3EF] mb-1"
                >
                  {t('login.email')}
                </label>
                <input
                  id="auth-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  maxLength={PROFILE_CONSTRAINTS.EMAIL_MAX}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={isBusy}
                  placeholder="name@example.com"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-white/85 dark:bg-[#101814]/80 border border-[#DCE5DF] dark:border-white/12 text-[#14201A] dark:text-[#EDF3EF] placeholder:text-[#788880] text-sm focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/18 transition-colors disabled:opacity-60"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-bold text-[#14201A] dark:text-[#EDF3EF]"
                  >
                    {t('login.password')}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleResetPassword()}
                      className="text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline cursor-pointer disabled:opacity-60"
                    >
                      {busyAction === 'reset'
                        ? bi(lang, 'পাঠানো হচ্ছে...', 'Sending...')
                        : t('login.forgotPassword')}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={isBusy}
                    placeholder="••••••"
                    className="w-full min-h-[44px] pl-3.5 pr-11 rounded-xl bg-white/85 dark:bg-[#101814]/80 border border-[#DCE5DF] dark:border-white/12 text-[#14201A] dark:text-[#EDF3EF] placeholder:text-[#788880] text-sm focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/18 transition-colors disabled:opacity-60"
                  />
                  <button
                    type="button"
                    aria-label={
                      showPassword
                        ? bi(lang, 'পাসওয়ার্ড লুকান', 'Hide password')
                        : bi(lang, 'পাসওয়ার্ড দেখুন', 'Show password')
                    }
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-0.5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-lg text-[#5B6B62] dark:text-[#9CB0A5] hover:text-[#14201A] dark:hover:text-[#EDF3EF] flex items-center justify-center cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isBusy}
                className="mt-1 w-full min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(11,93,59,0.22)] transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              >
                {busyAction === 'submit' && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {mode === 'login' ? t('login.submitLogin') : t('login.submitSignup')}
                </span>
              </button>
            </form>

            {/* Single Clean Bottom Mode Switch */}
            <p className="mt-4 pt-3.5 border-t border-[#E3E9E4]/80 dark:border-white/10 text-center text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
              {mode === 'login' ? (
                <>
                  {t('login.noAccount')}{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline underline-offset-2 cursor-pointer"
                  >
                    {t('login.submitSignup')}
                  </button>
                </>
              ) : (
                <>
                  {t('login.haveAccount')}{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:underline underline-offset-2 cursor-pointer"
                  >
                    {t('login.submitLogin')}
                  </button>
                </>
              )}
            </p>

            <div className="mt-2.5 text-center">
              <Link
                to="/demo"
                className="text-xs font-semibold text-[#5B6B62] dark:text-[#9CB0A5] hover:text-[#0B5D3B] dark:hover:text-[#6EE7B7] hover:underline underline-offset-2 transition-colors"
              >
                {bi(lang, 'আগে ডেমো দেখুন', 'Try Demo First')}
              </Link>
            </div>
          </div>

          {/* Minimal Footer Below Card */}
          <div className="mt-4 flex items-center justify-center gap-3 text-[11px] text-[#5B6B62] dark:text-[#8CA095]">
            <button
              type="button"
              onClick={() => setLegalDoc('privacy')}
              className="hover:text-[#0B5D3B] dark:hover:text-[#6EE7B7] cursor-pointer"
            >
              {bi(lang, 'গোপনীয়তা নীতি', 'Privacy Policy')}
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setLegalDoc('terms')}
              className="hover:text-[#0B5D3B] dark:hover:text-[#6EE7B7] cursor-pointer"
            >
              {bi(lang, 'শর্তাবলী', 'Terms')}
            </button>
          </div>
          <DevelopedByXadik className="mt-1 py-1 px-0" />
        </div>
      </main>

      {legalDoc && (
        <LegalSheet
          kind={legalDoc}
          lang={lang}
          onClose={() => setLegalDoc(null)}
        />
      )}
    </div>
  );
};
