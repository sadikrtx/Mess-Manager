import React, { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Briefcase,
  CheckCircle2,
  Eye,
  EyeOff,
  Factory,
  GraduationCap,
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
import { bi, type AppLanguage } from '../lib/i18n';
import { PROFILE_CONSTRAINTS } from '../lib/userProfile';
import { captureReferralFromUrl } from '../lib/growthSeoService';

type AuthMode = 'login' | 'signup';

const GoogleMark: React.FC = () => (
  <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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

const getDesktopAudiences = (lang: AppLanguage) => [
  { icon: Factory, text: bi(lang, 'গার্মেন্টস শ্রমিকদের মেস', 'Garments & worker messes') },
  { icon: GraduationCap, text: bi(lang, 'ছাত্রদের মেস', 'Student messes & hostels') },
  { icon: Briefcase, text: bi(lang, 'ব্যাচেলর ও চাকরিজীবীদের মেস', 'Bachelor & working flatmates') },
];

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
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col items-center justify-center gap-3 px-4">
        <BrandLogo size="md" />
        <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
        <span className="text-xs font-medium text-[#5B6B62]">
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

  const desktopAudiences = getDesktopAudiences(lang);

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-white lg:bg-[#F7F8F5] grid grid-cols-1 lg:grid-cols-2">
      {/* Desktop Left Deep-Green Split Panel */}
      <aside className="hidden lg:flex flex-col justify-between bg-gradient-to-br from-[#0B5D3B] via-[#094F32] to-[#063D27] text-white p-12 xl:p-16">
        <div>
          <Link to="/" className="inline-flex">
            <BrandLogo variant="dark" size="lg" />
          </Link>

          <h1 className="mt-12 text-4xl xl:text-[42px] font-bold leading-tight text-balance">
            {t('brand.tagline')}
          </h1>

          <div className="mt-10 space-y-5">
            {desktopAudiences.map(({ icon: Icon, text }) => (
              <div key={text} className="flex items-center gap-3.5 text-white/95">
                <div className="w-10 h-10 rounded-xl bg-white/12 border border-white/15 flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" />
                </div>
                <span className="text-lg font-medium">{text}</span>
              </div>
            ))}
          </div>

          <div className="mt-10 rounded-2xl bg-white/10 border border-white/15 p-5 grid grid-cols-3 gap-4 backdrop-blur-xs">
            <div className="space-y-1">
              <div className="text-sm font-bold text-white">
                {bi(lang, 'অফলাইন-ফার্স্ট', 'Offline-first')}
              </div>
              <p className="text-xs text-white/75 leading-relaxed">
                {bi(lang, 'নেট ছাড়াও এন্ট্রি সংরক্ষিত থাকে', 'Saves entries without internet')}
              </p>
            </div>
            <div className="space-y-1 border-l border-white/15 pl-4">
              <div className="text-sm font-bold text-white">
                {bi(lang, 'স্বচ্ছ হিসাব', 'Transparent')}
              </div>
              <p className="text-xs text-white/75 leading-relaxed">
                {bi(lang, 'মিল ও বাজার সবার জন্য দৃশ্যমান', 'Shared meals & bazar history')}
              </p>
            </div>
            <div className="space-y-1 border-l border-white/15 pl-4">
              <div className="text-sm font-bold text-white">
                {bi(lang, 'নিরাপদ ডেটা', 'Private')}
              </div>
              <p className="text-xs text-white/75 leading-relaxed">
                {bi(lang, 'অনুমোদন ছাড়া ঠিকানা গোপন', 'Phone & address stay private')}
              </p>
            </div>
          </div>
        </div>

        <p className="text-sm text-white/70">
          {bi(lang, 'সম্পূর্ণ ফ্রি • © মেস ফ্যামিলি', '100% Free • © MessFamily')}
        </p>
      </aside>

      {/* Form Area (Full-screen white on mobile, centered card on desktop) */}
      <main className="flex flex-col justify-start lg:justify-center items-center px-5 py-6 sm:px-8 lg:p-12">
        <div className="w-full max-w-[430px]">
          {/* Compact Language + Theme Controls */}
          <div className="flex items-center justify-end gap-2 mb-4">
            <div
              role="group"
              aria-label={t('settings.language')}
              className="inline-flex rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-0.5"
            >
              <button
                type="button"
                onClick={() => void setLanguage('bn')}
                className={`min-h-[32px] px-2.5 rounded-[8px] text-xs font-bold transition-colors cursor-pointer ${
                  lang === 'bn'
                    ? 'bg-white text-[#0B5D3B] shadow-xs'
                    : 'text-[#5B6B62] hover:text-[#14201A]'
                }`}
              >
                বাংলা
              </button>
              <button
                type="button"
                onClick={() => void setLanguage('en')}
                className={`min-h-[32px] px-2.5 rounded-[8px] text-xs font-bold transition-colors cursor-pointer ${
                  lang === 'en'
                    ? 'bg-white text-[#0B5D3B] shadow-xs'
                    : 'text-[#5B6B62] hover:text-[#14201A]'
                }`}
              >
                EN
              </button>
            </div>
            <button
              type="button"
              onClick={() => void setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              aria-label={t('settings.theme')}
              className="w-8 h-8 rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] hover:bg-[#EAF4EE] text-[#14201A] flex items-center justify-center transition-colors cursor-pointer"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="w-4 h-4 text-[#F97316]" />
              ) : (
                <Moon className="w-4 h-4 text-[#5B6B62]" />
              )}
            </button>
          </div>

          {/* Mobile Brand Header */}
          <div className="lg:hidden flex flex-col items-center text-center mb-7">
            <Link to="/" className="inline-flex">
              <BrandLogo size="md" />
            </Link>
            <p className="mt-2 text-sm font-medium text-[#5B6B62]">
              {t('brand.tagline')}
            </p>
          </div>

          <div className="lg:rounded-2xl lg:bg-white lg:border lg:border-[#E3E9E4] lg:shadow-soft lg:p-8">
            {/* Mode Tabs */}
            <div
              role="tablist"
              aria-label={bi(lang, 'লগইন বা নতুন অ্যাকাউন্ট', 'Log in or create account')}
              className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] mb-6"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                className={`min-h-[44px] rounded-[10px] text-sm sm:text-[15px] font-semibold transition-all cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white text-[#0B5D3B] shadow-sm'
                    : 'text-[#5B6B62] hover:text-[#14201A]'
                }`}
              >
                {t('landing.login')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                onClick={() => switchMode('signup')}
                className={`min-h-[44px] rounded-[10px] text-sm sm:text-[15px] font-semibold transition-all cursor-pointer ${
                  mode === 'signup'
                    ? 'bg-white text-[#0B5D3B] shadow-sm'
                    : 'text-[#5B6B62] hover:text-[#14201A]'
                }`}
              >
                {t('login.submitSignup')}
              </button>
            </div>

            {mode === 'signup' && !registrationOpen && (
              <div
                role="status"
                className="mb-4 rounded-xl bg-[#FFFBEB] border border-[#F59E0B]/40 p-3.5 text-xs sm:text-sm font-semibold text-[#92400E]"
              >
                {bi(
                  lang,
                  'নতুন নিবন্ধন সাময়িকভাবে বন্ধ আছে। আপনার আগে থেকে অ্যাকাউন্ট থাকলে লগইন ট্যাব থেকে প্রবেশ করুন।',
                  'New registrations are temporarily paused. Please use Log in if you already have an account.'
                )}
              </div>
            )}

            {/* 1. Google Sign-In Button (Always first, both modes) */}
            <button
              type="button"
              disabled={isBusy || (mode === 'signup' && !registrationOpen)}
              onClick={() => void handleGoogleSignIn(false)}
              className="w-full min-h-[48px] px-4 rounded-xl bg-white hover:bg-[#F7F8F5] border border-[#E3E9E4] text-[#14201A] font-semibold text-[15px] inline-flex items-center justify-center gap-3 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {busyAction === 'google' ? (
                <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
              ) : (
                <GoogleMark />
              )}
              <span>{t('login.googleBtn')}</span>
            </button>

            {/* 2. Divider */}
            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-[#E3E9E4]" />
              <span className="text-xs font-medium text-[#5B6B62]">
                {bi(lang, 'অথবা', 'or')}
              </span>
              <div className="h-px flex-1 bg-[#E3E9E4]" />
            </div>

            {/* Feedback Alerts */}
            {errorMessage && (
              <div
                role="alert"
                className="mb-5 rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3.5 text-sm text-[#DC2626]"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <p className="font-medium leading-snug">{errorMessage}</p>
                </div>

                {suggestGoogleLink && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleGoogleSignIn(true)}
                    className="mt-3 w-full min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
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
                    className="mt-2.5 text-sm font-semibold text-[#0B5D3B] underline underline-offset-2 cursor-pointer"
                  >
                    {t('login.submitSignup')}
                  </button>
                )}
              </div>
            )}

            {successMessage && (
              <div
                role="status"
                className="mb-5 rounded-xl bg-[#EAF4EE] border border-[#15803D]/25 p-3.5 text-sm text-[#15803D] flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                <p className="font-medium leading-snug">{successMessage}</p>
              </div>
            )}

            {/* Email / Password Form */}
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {/* 3. Signup mode only: আপনার নাম */}
              {mode === 'signup' && (
                <div>
                  <label
                    htmlFor="auth-name"
                    className="block text-sm font-semibold text-[#14201A] mb-1.5"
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
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 transition-colors disabled:opacity-60"
                  />
                </div>
              )}

              {/* 4. ইমেইল */}
              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-sm font-semibold text-[#14201A] mb-1.5"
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
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 transition-colors disabled:opacity-60"
                />
              </div>

              {/* 5. পাসওয়ার্ড */}
              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-sm font-semibold text-[#14201A] mb-1.5"
                >
                  {t('login.password')}
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={isBusy}
                    className="w-full min-h-[48px] pl-3.5 pr-12 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 transition-colors disabled:opacity-60"
                  />
                  <button
                    type="button"
                    aria-label={
                      showPassword
                        ? bi(lang, 'পাসওয়ার্ড লুকান', 'Hide password')
                        : bi(lang, 'পাসওয়ার্ড দেখুন', 'Show password')
                    }
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 rounded-lg text-[#5B6B62] hover:text-[#14201A] flex items-center justify-center cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              {/* 6. Login mode only: পাসওয়ার্ড ভুলে গেছেন? */}
              {mode === 'login' && (
                <div className="flex justify-end -mt-1">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleResetPassword()}
                    className="text-sm font-semibold text-[#0B5D3B] hover:text-[#063D27] py-1 cursor-pointer disabled:opacity-60"
                  >
                    {busyAction === 'reset'
                      ? bi(lang, 'পাঠানো হচ্ছে...', 'Sending...')
                      : t('login.forgotPassword')}
                  </button>
                </div>
              )}

              {/* 7. Primary green submit button */}
              <button
                type="submit"
                disabled={isBusy}
                className="w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              >
                {busyAction === 'submit' && <Loader2 className="w-5 h-5 animate-spin" />}
                <span>
                  {mode === 'login' ? t('login.submitLogin') : t('login.submitSignup')}
                </span>
              </button>
            </form>

            {/* 8. Mode switch line */}
            <div className="mt-6 text-center text-sm text-[#5B6B62]">
              {mode === 'login' ? (
                <>
                  {t('login.noAccount')}{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className="font-semibold text-[#0B5D3B] hover:underline underline-offset-2 cursor-pointer"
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
                    className="font-semibold text-[#0B5D3B] hover:underline underline-offset-2 cursor-pointer"
                  >
                    {t('login.submitLogin')}
                  </button>
                </>
              )}
            </div>
            <div className="mt-5 pt-4 border-t border-[#E3E9E4] flex items-center justify-center gap-4 text-xs text-[#5B6B62]">
              <button
                type="button"
                onClick={() => setLegalDoc('privacy')}
                className="hover:text-[#0B5D3B] cursor-pointer"
              >
                {bi(lang, 'গোপনীয়তা নীতি', 'Privacy Policy')}
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setLegalDoc('terms')}
                className="hover:text-[#0B5D3B] cursor-pointer"
              >
                {bi(lang, 'শর্তাবলী', 'Terms')}
              </button>
            </div>
            <DevelopedByXadik className="mt-2 py-2 px-0" />
          </div>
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
