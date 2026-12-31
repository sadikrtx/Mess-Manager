import React, { useEffect, useRef, useState } from 'react';
import {
  Navigate,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import {
  AlertCircle,
  Calculator,
  CloudUpload,
  Download,
  Home,
  KeyRound,
  LayoutGrid,
  LogOut,
  Settings,
  ShoppingBasket,
  User,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { AppUpdateBanner } from '../components/AppUpdateBanner';
import { BazarTabView } from '../components/BazarTabView';
import { BrandLogo } from '../components/BrandLogo';
import { DeactivatedMessBanner } from '../components/DeactivatedMessBanner';
import { HisabTabView } from '../components/HisabTabView';
import { LogoutPendingModal } from '../components/LogoutPendingModal';
import { MealTabView } from '../components/MealTabView';
import { MessHomeView } from '../components/MessHomeView';
import { MoreTabView } from '../components/MoreTabView';
import { NotificationBell } from '../components/NotificationCentre';
import { OfflineBanner } from '../components/OfflineBanner';
import { OnboardingChoice } from '../components/OnboardingChoice';
import { PasswordModal } from '../components/PasswordModal';
import { PrimaryMessPickerModal } from '../components/PrimaryMessPickerModal';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { TranslationKey } from '../lib/i18n';
import { formatDisplayDate } from '../lib/dateUtils';
import {
  getMembershipRoleLabel,
  resolveEffectivePeriodRole,
} from '../lib/membershipPeriodEngine';
import { touchMessLastActivity } from '../lib/messService';
import { touchUserLastActive } from '../lib/userProfile';
import { isDemoMode } from '../lib/demoState';

type AppTab = 'home' | 'meal' | 'bazar' | 'hisab' | 'more';

const VALID_TABS: readonly AppTab[] = ['home', 'meal', 'bazar', 'hisab', 'more'];

const NAV_ITEMS: {
  id: AppTab;
  labelKey: TranslationKey;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}[] = [
  { id: 'home', labelKey: 'nav.home', icon: Home },
  { id: 'meal', labelKey: 'nav.meal', icon: UtensilsCrossed },
  { id: 'bazar', labelKey: 'nav.bazar', icon: ShoppingBasket },
  { id: 'hisab', labelKey: 'nav.hisab', icon: Calculator },
  { id: 'more', labelKey: 'nav.more', icon: LayoutGrid },
];

const INSTALL_BANNER_DISMISS_KEY = 'mm_install_banner_dismissed';

function resolveTab(paramTab?: string, queryTab?: string | null): AppTab {
  const candidate = (paramTab || queryTab || 'home').toLowerCase();
  if ((VALID_TABS as readonly string[]).includes(candidate)) {
    return candidate as AppTab;
  }
  return 'home';
}

export const AppShellPage: React.FC = () => {
  const { user, profile, authReady, hasPasswordProvider, logout } = useAuth();
  const {
    messes,
    selectedMess,
    members,
    rooms,
    messesLoading,
    messesError,
    membersLoading,
    needsPrimarySelection,
    refreshMesses,
  } = useMess();
  const { isOnline, pendingCount, syncing } = useOfflineSync();
  const { lang, t, bi } = usePreferences();
  const { isInstallable, isInstalled, install } = usePWAInstall();

  const { tab: paramTab } = useParams<{ tab?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const activeTab = resolveTab(paramTab, searchParams.get('tab'));

  const [menuOpen, setMenuOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [logoutWarnOpen, setLogoutWarnOpen] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(INSTALL_BANNER_DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

  const menuContainerRef = useRef<HTMLDivElement>(null);

  // Clean legacy `?tab=` deep links to clean path slugs (e.g. /app?tab=meal -> /app/meal).
  // Mess context comes from session (MessContext), never `?mess=` in the URL.
  useEffect(() => {
    const queryTab = searchParams.get('tab')?.toLowerCase();
    if (!queryTab) return;
    if ((VALID_TABS as readonly string[]).includes(queryTab)) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('tab');
      nextParams.delete('mess');
      const basePrefix = isDemoMode() ? '/demo' : '/app';
      const targetBase = queryTab === 'home' ? basePrefix : `${basePrefix}/${queryTab}`;
      const qs = nextParams.toString();
      navigate(`${targetBase}${qs ? `?${qs}` : ''}`, { replace: true });
    }
  }, [searchParams, navigate]);

  // If redirected from Google-link flow with ?setupPassword=1, open password modal automatically
  useEffect(() => {
    if (isDemoMode()) return;
    if (authReady && user && searchParams.get('setupPassword') === '1') {
      setPasswordModalOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('setupPassword');
      setSearchParams(next, { replace: true });
    }
  }, [authReady, user, searchParams, setSearchParams]);

  // Best-effort activity heartbeats for active user and active mess (only when online)
  useEffect(() => {
    if (isDemoMode()) return;
    if (!authReady || !user || !isOnline || profile?.deactivated) return;
    void touchUserLastActive(user.uid);
  }, [authReady, user?.uid, isOnline, profile?.deactivated]);

  useEffect(() => {
    if (isDemoMode()) return;
    if (
      !authReady ||
      !user ||
      !isOnline ||
      profile?.deactivated ||
      !selectedMess ||
      selectedMess.deactivated ||
      selectedMess.myStatus !== 'active'
    ) {
      return;
    }
    void touchMessLastActivity(selectedMess.id);
  }, [
    authReady,
    user?.uid,
    isOnline,
    profile?.deactivated,
    selectedMess?.id,
    selectedMess?.deactivated,
    selectedMess?.myStatus,
  ]);

  // Close avatar popover on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;

    const handleOutside = (event: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  const inDemo = isDemoMode();

  // Non-blocking lightweight frame while auth initializes
  if (!authReady) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height)-var(--demo-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="sticky top-[calc(var(--env-bar-height)+var(--demo-bar-height))] z-40 h-16 bg-white border-b border-[#E3E9E4] px-4 sm:px-6 flex items-center justify-between">
          <BrandLogo size="sm" />
          <div className="w-10 h-10 rounded-full bg-[#EAF4EE]" />
        </header>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  const displayName =
    profile?.name ||
    user.displayName ||
    user.email?.split('@')[0] ||
    bi('বন্ধু', 'Friend');
  const displayEmail = profile?.email || user.email || '';
  const photoURL = !avatarLoadError
    ? profile?.photoURL || user.photoURL || undefined
    : undefined;
  const initialLetter = displayName.trim().slice(0, 1).toUpperCase() || 'M';
  const appBase = inDemo ? '/demo' : '/app';

  const handleSelectTab = (nextTab: AppTab) => {
    const basePath = nextTab === 'home' ? appBase : `${appBase}/${nextTab}`;
    navigate(basePath);
  };

  const handleDismissInstallBanner = () => {
    setBannerDismissed(true);
    try {
      sessionStorage.setItem(INSTALL_BANNER_DISMISS_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  };

  const executeLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    setMenuOpen(false);
    setLogoutWarnOpen(false);
    try {
      const wasDemo = isDemoMode();
      await logout();
      navigate(wasDemo ? '/' : '/login', { replace: true });
    } finally {
      setLoggingOut(false);
    }
  };

  const handleLogoutClick = () => {
    setMenuOpen(false);
    if (!inDemo && pendingCount > 0) {
      setLogoutWarnOpen(true);
      return;
    }
    void executeLogout();
  };

  const showInstallBanner = !inDemo && !isInstalled && isInstallable && !bannerDismissed;

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height)-var(--demo-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Top Sticky Header (Mobile only — Desktop uses unified DesktopSidebarShell header) */}
      <header className="lg:hidden sticky top-[calc(var(--env-bar-height)+var(--demo-bar-height))] z-40 h-14 sm:h-16 bg-white dark:bg-[#131F19] border-b border-[#E3E9E4] dark:border-[#24372D]">
        <div className="h-full px-4 sm:px-6 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => handleSelectTab('home')}
            className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] rounded-xl cursor-pointer"
          >
            <BrandLogo size="sm" />
          </button>

          {/* Right Header Controls: Pending Sync Pill + Notification Bell + User Avatar */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {!inDemo && pendingCount > 0 && (
              <span
                title={bi(
                  `${pendingCount}টি এন্ট্রি sync বাকি`,
                  `${pendingCount} entries pending sync`
                )}
                className="inline-flex items-center gap-1 rounded-full bg-[#FFF7ED] border border-[#F97316]/30 text-[#C2410C] px-2.5 py-1 text-[11px] font-bold tabular-nums"
              >
                <CloudUpload className={`w-3.5 h-3.5 ${syncing ? 'animate-pulse' : ''}`} />
                <span>{pendingCount}</span>
              </span>
            )}

            {!inDemo && <NotificationBell />}

            {/* User Avatar + Menu */}
            <div ref={menuContainerRef} className="relative">
              <button
                type="button"
                aria-label={bi('প্রোফাইল মেনু', 'Profile menu')}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={() => setMenuOpen((prev) => !prev)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] cursor-pointer"
              >
                {photoURL ? (
                  <img
                    src={photoURL}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarLoadError(true)}
                    className="w-10 h-10 rounded-full object-cover border border-[#E3E9E4]"
                  />
                ) : (
                  <span className="w-10 h-10 rounded-full bg-[#0B5D3B] text-white font-bold text-sm flex items-center justify-center">
                    {initialLetter}
                  </span>
                )}
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft overflow-hidden z-50"
                >
                  <div className="px-4 py-3.5 bg-[#F7F8F5] border-b border-[#E3E9E4]">
                    <div className="text-sm font-bold text-[#14201A] truncate">{displayName}</div>
                    {displayEmail && (
                      <div className="text-xs text-[#5B6B62] truncate mt-0.5">{displayEmail}</div>
                    )}
                    {selectedMess && (
                      <div className="mt-2 pt-2 border-t border-[#E3E9E4] space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#0B5D3B] truncate">
                            {selectedMess.name}
                          </span>
                          <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2 py-0.5 text-[11px] font-bold shrink-0">
                            {getMembershipRoleLabel(
                              resolveEffectivePeriodRole(
                                selectedMess.myRole,
                                selectedMess.myIsHelper
                              ),
                              lang
                            )}
                          </span>
                        </div>
                        {selectedMess.myJoinDate && (
                          <div className="text-[11px] text-[#5B6B62] tabular-nums">
                            {bi('যোগদান:', 'Joined:')} {formatDisplayDate(selectedMess.myJoinDate, lang)}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="p-1.5">
                    {selectedMess && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          navigate(`${appBase}/my`);
                        }}
                        className="w-full min-h-[44px] px-3 rounded-xl text-left text-sm font-semibold text-[#14201A] hover:bg-[#EAF4EE] hover:text-[#0B5D3B] flex items-center gap-2.5 transition-colors cursor-pointer"
                      >
                        <User className="w-4 h-4 shrink-0 text-[#0B5D3B]" />
                        <span>{bi('আমার স্ক্রিন', 'My Dashboard')}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        navigate(`${appBase}/settings`);
                      }}
                      className="w-full min-h-[44px] px-3 rounded-xl text-left text-sm font-semibold text-[#14201A] hover:bg-[#EAF4EE] hover:text-[#0B5D3B] flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <Settings className="w-4 h-4 shrink-0 text-[#0B5D3B]" />
                      <span>{t('settings.title')}</span>
                    </button>

                    {!inDemo && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setPasswordModalOpen(true);
                        }}
                        className="w-full min-h-[44px] px-3 rounded-xl text-left text-sm font-semibold text-[#14201A] hover:bg-[#EAF4EE] hover:text-[#0B5D3B] flex items-center gap-2.5 transition-colors cursor-pointer"
                      >
                        <KeyRound className="w-4 h-4 shrink-0 text-[#0B5D3B]" />
                        <span>
                          {hasPasswordProvider
                            ? bi('পাসওয়ার্ড বদলান', 'Change password')
                            : bi('পাসওয়ার্ড সেট করুন', 'Set password')}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      disabled={loggingOut}
                      onClick={handleLogoutClick}
                      className="w-full min-h-[44px] px-3 rounded-xl text-left text-sm font-semibold text-[#DC2626] hover:bg-[#FEF2F2] flex items-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <LogOut className="w-4 h-4 shrink-0" />
                      <span>{inDemo ? bi('ডেমো থেকে বের হোন', 'Exit Demo') : bi('লগআউট', 'Log out')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Slim Offline Bar (below header, never covers content) */}
      {!inDemo && <OfflineBanner />}

      {/* Main Shell Body */}
      <div className="flex-1 flex min-h-0">
        {/* Main Content Canvas */}
        <main className="flex-1 min-w-0 px-3.5 sm:px-6 lg:px-6 xl:px-8 py-4 sm:py-5 lg:py-6 pb-2 lg:pb-2">
          <div className="max-w-[1280px] mx-auto w-full">
            {/* App Update Banner (when APP_VERSION < platformSettings/appUpdate.latestVersion) */}
            {!inDemo && <AppUpdateBanner />}

            {/* Deactivated Mess Banner */}
            {selectedMess?.deactivated === true && (
              <DeactivatedMessBanner reason={selectedMess.deactivatedReason} />
            )}

            {/* Dismissible In-App PWA Install Banner (mobile only — never shown on desktop) */}
            {showInstallBanner && (
              <div className="lg:hidden mb-4 rounded-2xl bg-[#EAF4EE] dark:bg-[#0B3D2A] border border-[#0B5D3B]/20 dark:border-[#1E6A4A] px-4 py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-white/80 dark:bg-[#131F19]/60 text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
                    <Download className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#14201A] dark:text-[#EDF3EF] truncate">
                      {bi('ফোনে অ্যাপ হিসেবে ইনস্টল করুন', 'Install as an app')}
                    </div>
                    <div className="hidden sm:block text-xs text-[#5B6B62] dark:text-[#A7B8AE] truncate">
                      {bi(
                        'দ্রুত ওপেন করুন এবং অফলাইনেও হিসাব দেখুন',
                        'Open faster and view your hisab even offline'
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void install()}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer"
                  >
                    {bi('ইনস্টল', 'Install')}
                  </button>
                  <button
                    type="button"
                    aria-label={bi('ব্যানার বন্ধ করুন', 'Dismiss banner')}
                    onClick={handleDismissInstallBanner}
                    className="w-10 h-10 rounded-xl text-[#5B6B62] dark:text-[#A7B8AE] hover:bg-white/70 dark:hover:bg-[#131F19]/60 hover:text-[#14201A] dark:hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Structured Loading Skeleton while resolving user's messes */}
            {messesLoading && !selectedMess ? (
              <div className="space-y-4">
                <div className="space-y-4 animate-pulse">
                  {/* Hero skeleton */}
                  <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-5 space-y-3">
                    <div className="flex items-center justify-between gap-4">
                      <div className="space-y-2 flex-1">
                        <div className="h-4 w-36 rounded-md bg-[#E3E9E4] dark:bg-[#24372D]" />
                        <div className="h-8 w-44 rounded-lg bg-[#EAF4EE] dark:bg-[#1C3A2C]" />
                      </div>
                      <div className="hidden sm:flex gap-2">
                        <div className="h-10 w-24 rounded-xl bg-[#E3E9E4] dark:bg-[#24372D]" />
                        <div className="h-10 w-20 rounded-xl bg-[#E3E9E4] dark:bg-[#24372D]" />
                      </div>
                    </div>
                  </div>
                  {/* Stat row skeleton */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {[0, 1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-4 space-y-2.5"
                      >
                        <div className="h-3 w-20 rounded bg-[#E3E9E4] dark:bg-[#24372D]" />
                        <div className="h-6 w-24 rounded-md bg-[#EAF4EE] dark:bg-[#1C3A2C]" />
                        <div className="h-2.5 w-28 rounded bg-[#F1F5F2] dark:bg-[#1C2D24]" />
                      </div>
                    ))}
                  </div>
                  {/* Secondary row skeleton */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <div className="lg:col-span-8 rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-4 space-y-3">
                      <div className="h-4 w-32 rounded bg-[#E3E9E4] dark:bg-[#24372D]" />
                      <div className="h-3 w-full rounded bg-[#F1F5F2] dark:bg-[#1C2D24]" />
                      <div className="h-3 w-3/4 rounded bg-[#F1F5F2] dark:bg-[#1C2D24]" />
                    </div>
                    <div className="lg:col-span-4 rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-4 space-y-2.5">
                      <div className="h-4 w-24 rounded bg-[#E3E9E4] dark:bg-[#24372D]" />
                      <div className="h-12 w-full rounded-xl bg-[#F1F5F2] dark:bg-[#1C2D24]" />
                    </div>
                  </div>
                </div>
                <p className="text-center text-xs font-medium text-[#5B6B62] dark:text-[#9CB0A5]">
                  {bi('মেস লোড হচ্ছে…', 'Loading your mess…')}
                </p>
              </div>
            ) : messesError && !selectedMess ? (
              <section
                role="alert"
                className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-7 sm:p-10 text-center flex flex-col items-center"
              >
                <div className="w-14 h-14 rounded-2xl bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center mb-4">
                  <AlertCircle className="w-7 h-7" />
                </div>
                <h1 className="text-lg sm:text-xl font-bold text-[#14201A]">
                  {bi('মেস লোড করা যায়নি', 'Could not load your mess')}
                </h1>
                <p className="mt-2 text-sm sm:text-base text-[#5B6B62] max-w-md">
                  {messesError}
                </p>
                <button
                  type="button"
                  onClick={() => void refreshMesses()}
                  className="mt-6 min-h-[46px] px-6 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-sm sm:text-base transition-colors cursor-pointer"
                >
                  {bi('আবার চেষ্টা করুন', 'Try again')}
                </button>
              </section>
            ) : (
              <>
                {/* হোম Tab */}
                {activeTab === 'home' &&
                  (selectedMess ? (
                    <MessHomeView
                      mess={selectedMess}
                      members={members}
                      rooms={rooms}
                      membersLoading={membersLoading}
                    />
                  ) : (
                    <OnboardingChoice displayName={displayName} />
                  ))}

                {/* মিল Tab */}
                {activeTab === 'meal' &&
                  (selectedMess ? (
                    <MealTabView
                      mess={selectedMess}
                      members={members}
                      membersLoading={membersLoading}
                    />
                  ) : (
                    <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-7 sm:p-10 flex flex-col sm:flex-row items-center sm:items-start gap-5 text-center sm:text-left">
                      <div className="w-16 h-16 rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                        <UtensilsCrossed className="w-8 h-8" strokeWidth={1.9} />
                      </div>
                      <div>
                        <h1 className="text-xl sm:text-2xl font-bold text-[#14201A]">
                          {t('nav.meal')}
                        </h1>
                        <p className="mt-2 text-base text-[#5B6B62]">
                          {bi(
                            'মেস তৈরি হলে এখানে মিল চালু-বন্ধ করতে পারবেন।',
                            'Once you join or create a mess, toggle daily meals here.'
                          )}
                        </p>
                      </div>
                    </section>
                  ))}

                {/* বাজার Tab */}
                {activeTab === 'bazar' &&
                  (selectedMess ? (
                    <BazarTabView mess={selectedMess} members={members} />
                  ) : (
                    <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-7 sm:p-10 flex flex-col items-center text-center">
                      <div className="w-16 h-16 rounded-full bg-[#FFF7ED] text-[#F97316] border border-[#F97316]/20 flex items-center justify-center mb-5">
                        <ShoppingBasket className="w-8 h-8" strokeWidth={1.9} />
                      </div>
                      <h1 className="text-xl sm:text-2xl font-bold text-[#14201A]">
                        {t('nav.bazar')}
                      </h1>
                      <p className="mt-2 text-base text-[#5B6B62] max-w-md">
                        {bi(
                          'মেস তৈরি হলে এখানে প্রতিদিনের বাজারের খরচ যোগ করতে পারবেন।',
                          'Once you join or create a mess, add daily bazar expenses here.'
                        )}
                      </p>
                    </section>
                  ))}

                {/* হিসাব Tab */}
                {activeTab === 'hisab' &&
                  (selectedMess ? (
                    <HisabTabView mess={selectedMess} members={members} />
                  ) : (
                    <section className="rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white shadow-soft p-7 sm:p-10 flex flex-col sm:flex-row items-center sm:items-start gap-5 text-center sm:text-left">
                      <div className="w-16 h-16 rounded-2xl bg-white/15 border border-white/20 text-white flex items-center justify-center shrink-0">
                        <Calculator className="w-8 h-8" strokeWidth={1.9} />
                      </div>
                      <div>
                        <h1 className="text-xl sm:text-2xl font-bold">{t('nav.hisab')}</h1>
                        <p className="mt-2 text-base text-white/85">
                          {bi(
                            'মেস তৈরি হলে মিল রেট ও মাস শেষের হিসাব এখানে দেখা যাবে।',
                            'Once you join or create a mess, meal rate and monthly Hisab appear here.'
                          )}
                        </p>
                      </div>
                    </section>
                  ))}

                {/* আরও Tab */}
                {activeTab === 'more' && <MoreTabView />}
              </>
            )}
          </div>
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation (5 items) */}
      <nav
        aria-label={bi('নিচের মেনু', 'Bottom navigation')}
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#131F19]/95 backdrop-blur-sm border-t border-[#E3E9E4] dark:border-[#24372D] pb-safe"
      >
        <div className="grid grid-cols-5 h-16">
          {NAV_ITEMS.map(({ id, labelKey, icon: Icon }) => {
            const active = activeTab === id;
            const label = t(labelKey);
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleSelectTab(id)}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 relative min-h-[44px] px-0.5 transition-colors cursor-pointer ${
                  active
                    ? 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                    : 'text-[#5B6B62] dark:text-[#9CB0A5]'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="w-6 h-[2.5px] rounded-full bg-[#0B5D3B] dark:bg-[#2FA36B] absolute top-0"
                  />
                )}
                <Icon className="w-5 h-5 shrink-0" strokeWidth={active ? 2.4 : 1.8} />
                <span
                  className={`text-[11px] leading-tight whitespace-nowrap truncate max-w-full ${
                    active ? 'font-bold' : 'font-medium'
                  }`}
                >
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Password Set / Change Modal */}
      <PasswordModal open={passwordModalOpen} onClose={() => setPasswordModalOpen(false)} />

      {/* Pending Offline Sync Logout Guard */}
      <LogoutPendingModal
        open={logoutWarnOpen}
        pendingCount={pendingCount}
        loggingOut={loggingOut}
        onStay={() => setLogoutWarnOpen(false)}
        onConfirmLogout={() => void executeLogout()}
      />

      {/* Legacy Multi-Mess Primary Picker (One-Active-Mess Rule) */}
      {authReady && user && !messesLoading && needsPrimarySelection && (
        <PrimaryMessPickerModal />
      )}
    </div>
  );
};
