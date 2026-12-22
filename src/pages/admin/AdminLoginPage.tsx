import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  ShieldX,
} from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo';
import { useAdminAuth } from '../../contexts/AdminAuthContext';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { ADMIN_ROLE_LABELS } from '../../lib/adminConfig';
import {
  acceptSuperAdminTransfer,
  appendPlatformAudit,
  clearAdminSession,
  resolveAdminAccess,
  startAdminSession,
  touchStaffLastLogin,
  type AdminAccessResolution,
} from '../../lib/adminService';
import {
  getSafeUiErrorMessage,
  mapAdminAuthError,
  type AdminAuthMappedError,
} from '../../lib/authErrors';
import { adminAuth } from '../../lib/firebase';
import { bi } from '../../lib/i18n';

export const AdminLoginPage: React.FC = () => {
  const {
    adminUser: user,
    adminAuthReady: authReady,
    pendingRedirectResult,
    consumePendingRedirectResult,
    signInWithGoogleAdmin,
    signInWithEmailAdmin,
    checkEmailProvidersAdmin,
    sendResetEmailAdmin,
    sendVerificationEmailAdmin,
    reloadAdminUser,
    logoutAdmin: logout,
  } = useAdminAuth();
  const { lang, t } = usePreferences();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [transferBusy, setTransferBusy] = useState(false);

  const [deniedMessage, setDeniedMessage] = useState<string | null>(null);
  const [deniedReason, setDeniedReason] = useState<
    Extract<AdminAccessResolution, { allowed: false }>['reasonCode'] | null
  >(null);
  const [pendingTransfer, setPendingTransfer] = useState<{
    email: string;
    requestedBy: string;
    expiresAtMs: number;
  } | null>(null);
  const [transferCode, setTransferCode] = useState('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mappedError, setMappedError] = useState<AdminAuthMappedError | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);

  const reasonParam = searchParams.get('reason');
  const rawFrom = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;
  const redirectTarget =
    rawFrom && rawFrom.startsWith('/admin') && rawFrom !== '/admin/login' ? rawFrom : '/admin';

  const completeAdminVerification = useCallback(
    async (explicitUser?: User | null) => {
      const currentUser = explicitUser ?? adminAuth.currentUser;
      if (!currentUser) {
        setErrorMsg(
          bi(lang, 'লগইন সম্পন্ন হয়নি। আবার চেষ্টা করুন।', 'Sign-in did not complete. Please try again.')
        );
        return;
      }

      const resolution = await resolveAdminAccess(currentUser);
      if (!resolution.allowed) {
        clearAdminSession(currentUser.uid);
        if (resolution.email && resolution.reasonCode !== 'pending_super_admin_transfer') {
          void appendPlatformAudit({
            actorEmail: resolution.email,
            action: 'login_denied',
            targetType: 'auth',
            reason: resolution.reasonCode,
            details: 'অ্যাডমিন প্যানেলে প্রবেশের চেষ্টা প্রত্যাখ্যাত হয়েছে',
          });
        }

        setDeniedReason(resolution.reasonCode);
        if (resolution.reasonCode === 'pending_super_admin_transfer' && resolution.pendingTransfer) {
          setPendingTransfer({
            email: resolution.email,
            requestedBy: resolution.pendingTransfer.requestedBy,
            expiresAtMs: resolution.pendingTransfer.expiresAtMs,
          });
          setDeniedMessage(null);
        } else {
          setPendingTransfer(null);
          setDeniedMessage(resolution.message);
        }
        return;
      }

      setDeniedReason(null);
      setDeniedMessage(null);
      setPendingTransfer(null);
      startAdminSession(currentUser.uid);
      void touchStaffLastLogin(resolution.email, resolution.role);
      void appendPlatformAudit({
        actorEmail: resolution.email,
        action: 'login_success',
        targetType: 'auth',
        details: `সফল অ্যাডমিন লগইন (${ADMIN_ROLE_LABELS[resolution.role]})`,
      });

      navigate(redirectTarget, { replace: true });
    },
    [lang, navigate, redirectTarget]
  );

  // Consume Google signInWithRedirect return state once auth settles
  useEffect(() => {
    if (!authReady || !pendingRedirectResult) return;
    const result = pendingRedirectResult;
    consumePendingRedirectResult();

    if (result.error) {
      const mapped = mapAdminAuthError(result.error, 'google', lang);
      setMappedError(mapped);
      setErrorMsg(mapped.message);
      return;
    }

    if (result.user) {
      setSubmitting(true);
      setErrorMsg(null);
      setMappedError(null);
      setDeniedMessage(null);
      void completeAdminVerification(result.user)
        .catch((err) => {
          const mapped = mapAdminAuthError(err, 'google', lang);
          setMappedError(mapped);
          setErrorMsg(mapped.message);
        })
        .finally(() => {
          setSubmitting(false);
        });
    }
  }, [authReady, pendingRedirectResult, consumePendingRedirectResult, completeAdminVerification, lang]);

  const clearAlerts = () => {
    setErrorMsg(null);
    setMappedError(null);
    setSuccessMsg(null);
    setDeniedMessage(null);
    setDeniedReason(null);
  };

  const handleGoogleAdminLogin = async (mode: 'auto' | 'redirect' = 'auto') => {
    if (submitting) return;
    clearAlerts();
    setSubmitting(true);
    try {
      const res = await signInWithGoogleAdmin(email.trim() || undefined, mode);
      if (res.redirected) {
        // Browser is navigating to Google OAuth redirect; keep spinner active.
        return;
      }
      await completeAdminVerification(res.user);
    } catch (err) {
      const mapped = mapAdminAuthError(err, 'google', lang);
      setMappedError(mapped);
      setErrorMsg(mapped.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    clearAlerts();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg(bi(lang, 'ইমেইল ও পাসওয়ার্ড দিন।', 'Enter your email and password.'));
      return;
    }
    setSubmitting(true);
    try {
      const signedInUser = await signInWithEmailAdmin(trimmedEmail, password);
      await completeAdminVerification(signedInUser);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      const mapped = mapAdminAuthError(err, 'login', lang);
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/invalid-login-credentials' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        const methods = await checkEmailProvidersAdmin(trimmedEmail);
        if (methods.includes('google.com') && !methods.includes('password')) {
          setErrorMsg(
            bi(
              lang,
              'এই ইমেইলটি শুধু Google দিয়ে খোলা — এখনো কোনো পাসওয়ার্ড সেট করা হয়নি। Google দিয়ে লগইন করে স্টাফ ও নিরাপত্তা থেকে পাসওয়ার্ড সেট করুন, অথবা নিচ থেকে রিসেট ইমেইল পাঠান।',
              'This email only has Google sign-in enabled — no password is set yet. Sign in with Google and set a password, or send a reset link.'
            )
          );
          setMappedError({ ...mapped, suggestGoogleLogin: true });
          return;
        }
      }
      setMappedError(mapped);
      setErrorMsg(mapped.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async () => {
    if (submitting || resetBusy) return;
    setErrorMsg(null);
    setMappedError(null);
    setSuccessMsg(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMsg(
        bi(
          lang,
          'পাসওয়ার্ড রিসেট / সেট লিংক পাঠাতে উপরে সঠিক অ্যাডমিন ইমেইল লিখুন।',
          'Enter your valid admin email above to receive a password reset/setup link.'
        )
      );
      return;
    }
    setResetBusy(true);
    try {
      await sendResetEmailAdmin(trimmedEmail);
      setSuccessMsg(
        bi(
          lang,
          `${trimmedEmail} ঠিকানায় পাসওয়ার্ড সেট/রিসেট লিংক পাঠানো হয়েছে। ইনবক্স বা স্প্যাম ফোল্ডার দেখুন।`,
          `A password reset/setup link was sent to ${trimmedEmail}. Check your inbox or spam folder.`
        )
      );
    } catch (err) {
      const mapped = mapAdminAuthError(err, 'reset', lang);
      setMappedError(mapped);
      setErrorMsg(mapped.message);
    } finally {
      setResetBusy(false);
    }
  };

  const handleSendVerificationEmail = async () => {
    if (verifyBusy) return;
    setVerifyBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await sendVerificationEmailAdmin();
      setSuccessMsg(
        bi(
          lang,
          'ভেরিফিকেশন ইমেইল পাঠানো হয়েছে। ইমেইলের লিংকে ক্লিক করে নিচের "পুনরায় যাচাই করুন" চাপুন।',
          'Verification email sent. Click the link in your inbox, then press Re-verify below.'
        )
      );
    } catch (err) {
      const mapped = mapAdminAuthError(err, 'login', lang);
      setErrorMsg(mapped.message);
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleRecheckVerification = async () => {
    if (verifyBusy || submitting) return;
    setVerifyBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const refreshed = await reloadAdminUser();
      await completeAdminVerification(refreshed);
    } catch (err) {
      setErrorMsg(
        getSafeUiErrorMessage(
          err,
          bi(lang, 'ভেরিফিকেশন যাচাই করা যায়নি।', 'Could not verify email status.'),
          lang
        )
      );
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleAcceptSuperTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingTransfer || transferBusy) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setTransferBusy(true);
    try {
      await acceptSuperAdminTransfer({
        targetEmail: pendingTransfer.email,
        verificationCode: transferCode,
      });
      setTransferCode('');
      setPendingTransfer(null);
      await completeAdminVerification(adminAuth.currentUser);
    } catch (err) {
      setErrorMsg(
        getSafeUiErrorMessage(
          err,
          bi(lang, 'সুপার অ্যাডমিন হস্তান্তর সম্পন্ন করা যায়নি।', 'Could not accept Super Admin transfer.'),
          lang
        )
      );
    } finally {
      setTransferBusy(false);
    }
  };

  const handleContinueWithCurrentAccount = async () => {
    if (submitting) return;
    clearAlerts();
    setSubmitting(true);
    try {
      await completeAdminVerification(user);
    } catch (err) {
      setErrorMsg(
        getSafeUiErrorMessage(
          err,
          bi(lang, 'অ্যাকাউন্ট যাচাই করা যায়নি। আবার চেষ্টা করুন।', 'Could not verify account.'),
          lang
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSwitchAccount = async () => {
    setSubmitting(true);
    clearAlerts();
    setPendingTransfer(null);
    try {
      clearAdminSession(user?.uid);
      await logout();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyHost = async (host: string) => {
    try {
      await navigator.clipboard.writeText(host);
      setCopiedDomain(true);
      setTimeout(() => setCopiedDomain(false), 2000);
    } catch {
      // ignore clipboard errors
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
        <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 sm:p-8 space-y-5">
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

          {/* Pending Verified Super Admin Transfer Acceptance */}
          {pendingTransfer && (
            <form
              onSubmit={handleAcceptSuperTransfer}
              className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/30 p-4 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <KeyRound className="w-5 h-5 text-[#0B5D3B] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-sm font-bold text-[#063D27]">
                    {bi(lang, 'সুপার অ্যাডমিন হস্তান্তর যাচাই', 'Verify Super Admin Transfer')}
                  </div>
                  <p className="text-xs text-[#14201A]/85 leading-relaxed">
                    {bi(
                      lang,
                      `${pendingTransfer.requestedBy} থেকে ${pendingTransfer.email}-এ সুপার অ্যাডমিন হস্তান্তর অনুরোধ পাঠানো হয়েছে। ৬ অঙ্কের ভেরিফিকেশন কোড দিন।`,
                      `Transfer requested from ${pendingTransfer.requestedBy} to ${pendingTransfer.email}. Enter the 6-digit verification code.`
                    )}
                  </p>
                </div>
              </div>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={transferCode}
                onChange={(e) => setTransferCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                disabled={transferBusy}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#0B5D3B]/30 text-center text-lg font-bold tracking-[0.25em] text-[#063D27] focus:outline-none focus:border-[#0B5D3B]"
              />
              <button
                type="submit"
                disabled={transferBusy || transferCode.length !== 6}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                {transferBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bi(lang, 'হস্তান্তর গ্রহণ করে ড্যাশবোর্ডে প্রবেশ করুন', 'Accept & Enter Admin')}</span>
              </button>
            </form>
          )}

          {deniedMessage && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/30 p-4 space-y-3 text-[#991B1B]"
            >
              <div className="flex items-start gap-3">
                <ShieldX className="w-5 h-5 shrink-0 mt-0.5 text-[#DC2626]" />
                <div className="space-y-1">
                  <div className="text-sm font-bold">
                    {bi(lang, 'অনুমতি নেই', 'Access Denied')}
                  </div>
                  <p className="text-xs sm:text-sm leading-relaxed">{deniedMessage}</p>
                </div>
              </div>

              {deniedReason === 'email_unverified' && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={verifyBusy || submitting}
                    onClick={() => void handleSendVerificationEmail()}
                    className="min-h-[38px] px-3 rounded-lg bg-white border border-[#DC2626]/30 text-xs font-bold text-[#991B1B] hover:bg-[#FEE2E2] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {verifyBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{bi(lang, 'ভেরিফিকেশন ইমেইল পাঠান', 'Send verification email')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={verifyBusy || submitting}
                    onClick={() => void handleRecheckVerification()}
                    className="min-h-[38px] px-3 rounded-lg bg-[#0B5D3B] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{bi(lang, 'পুনরায় যাচাই করুন', 'Re-verify')}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="rounded-xl bg-[#EAF4EE] border border-[#15803D]/25 p-3.5 flex items-start gap-2.5 text-[#15803D]"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="text-xs sm:text-sm font-medium leading-relaxed">{successMsg}</p>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-3.5 space-y-2.5 text-[#DC2626]"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <p className="text-xs sm:text-sm font-medium leading-relaxed">{errorMsg}</p>
              </div>

              {mappedError?.isUnauthorizedDomain && mappedError.unauthorizedHost && (
                <div className="rounded-lg bg-white border border-[#DC2626]/20 p-2.5 flex items-center justify-between gap-2 text-xs text-[#14201A]">
                  <code className="font-mono break-all select-all">
                    {mappedError.unauthorizedHost}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyHost(mappedError.unauthorizedHost)}
                    className="shrink-0 min-h-[30px] px-2.5 rounded-md bg-[#F7F8F5] hover:bg-[#EAF4EE] border border-[#E3E9E4] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedDomain ? <Check className="w-3 h-3 text-[#0B5D3B]" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedDomain ? 'কপি হয়েছে' : 'ডোমেইন কপি'}</span>
                  </button>
                </div>
              )}

              {mappedError?.suggestRedirect && (
                <button
                  type="button"
                  disabled={submitting || !isOnline}
                  onClick={() => void handleGoogleAdminLogin('redirect')}
                  className="w-full min-h-[40px] px-3 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <span>
                    {bi(
                      lang,
                      'পপ-আপ ছাড়া রিডাইরেক্ট দিয়ে Google লগইন করুন',
                      'Sign in with Google Redirect'
                    )}
                  </span>
                </button>
              )}

              {mappedError?.suggestGoogleLogin && (
                <button
                  type="button"
                  disabled={submitting || !isOnline}
                  onClick={() => void handleGoogleAdminLogin('auto')}
                  className="w-full min-h-[40px] px-3 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <span>{bi(lang, 'Google দিয়ে লগইন করুন', 'Sign in with Google')}</span>
                </button>
              )}
            </div>
          )}

          {/* Currently signed-in isolated Admin Auth session */}
          {authReady && user && (
            <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 space-y-3">
              <div className="text-xs font-semibold text-[#5B6B62]">
                {bi(lang, 'বর্তমানে সাইন ইন করা অ্যাডমিন অ্যাকাউন্ট', 'Currently signed-in admin account')}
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
          <div className="space-y-2">
            <button
              type="button"
              disabled={submitting || !isOnline}
              onClick={() => void handleGoogleAdminLogin('auto')}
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

            <div className="text-center">
              <button
                type="button"
                disabled={submitting || !isOnline}
                onClick={() => void handleGoogleAdminLogin('redirect')}
                className="text-xs font-semibold text-[#5B6B62] hover:text-[#0B5D3B] underline underline-offset-2 cursor-pointer disabled:opacity-60"
              >
                {bi(
                  lang,
                  'পপ-আপ না খুললে রিডাইরেক্ট দিয়ে Google লগইন করুন',
                  'Pop-up blocked? Use Google redirect login'
                )}
              </button>
            </div>
          </div>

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
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting || !isOnline}
                  placeholder="••••••••"
                  className="w-full min-h-[48px] pl-10 pr-12 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label={
                    showPassword
                      ? bi(lang, 'পাসওয়ার্ড লুকান', 'Hide password')
                      : bi(lang, 'পাসওয়ার্ড দেখুন', 'Show password')
                  }
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg text-[#5B6B62] hover:text-[#14201A] flex items-center justify-center cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex justify-end -mt-1">
              <button
                type="button"
                disabled={submitting || resetBusy || !isOnline}
                onClick={() => void handleResetPassword()}
                className="text-xs sm:text-sm font-semibold text-[#0B5D3B] hover:text-[#063D27] py-1 cursor-pointer disabled:opacity-60"
              >
                {resetBusy
                  ? bi(lang, 'পাঠানো হচ্ছে...', 'Sending...')
                  : bi(lang, 'পাসওয়ার্ড ভুলে গেছেন / সেট লিংক পাঠান', 'Forgot or set password via email')}
              </button>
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
