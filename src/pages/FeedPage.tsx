import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Building2,
  Calculator,
  Home,
  LayoutGrid,
  LogIn,
  Rss,
  ShoppingBasket,
  UserPlus,
  UserSearch,
  UtensilsCrossed,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { NotificationBell } from '../components/NotificationCentre';
import { OfflineBanner } from '../components/OfflineBanner';
import { FeedHomeView } from '../components/feed/FeedHomeView';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import type { TranslationKey } from '../lib/i18n';

const NAV_ITEMS: {
  id: 'home' | 'meal' | 'bazar' | 'hisab' | 'more';
  labelKey: TranslationKey;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}[] = [
  { id: 'home', labelKey: 'nav.home', icon: Home },
  { id: 'meal', labelKey: 'nav.meal', icon: UtensilsCrossed },
  { id: 'bazar', labelKey: 'nav.bazar', icon: ShoppingBasket },
  { id: 'hisab', labelKey: 'nav.hisab', icon: Calculator },
  { id: 'more', labelKey: 'nav.more', icon: LayoutGrid },
];

export const FeedPage: React.FC = () => {
  const { user, authReady } = useAuth();
  const { t, bi } = usePreferences();
  const navigate = useNavigate();
  const location = useLocation();

  const isGuest = authReady && !user;
  const authPending = !authReady && !user;

  const params = new URLSearchParams(location.search);
  const currentTab = params.get('tab') || 'all';
  const currentGuide = params.get('guide') === '1';
  const currentReturnUrl = `${location.pathname}${location.search || ''}`;

  const goTab = (id: 'home' | 'meal' | 'bazar' | 'hisab' | 'more') => {
    const base = id === 'home' ? '/app' : `/app/${id}`;
    navigate(base);
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0E1512] text-[#14201A] dark:text-[#EDF3EF] flex flex-col">
      {/* Top Sticky Header (mobile/tablet only — desktop uses DesktopSidebarShell header) */}
      <header className="lg:hidden sticky top-[var(--env-bar-height)] z-40 h-14 sm:h-16 bg-white/95 dark:bg-[#17211C]/95 backdrop-blur-md border-b border-[#E3E9E4] dark:border-[#2A3830]">
        <div className="h-full max-w-[1280px] mx-auto px-3 sm:px-6 flex items-center justify-between gap-2">
          {isGuest ? (
            <>
              <button
                type="button"
                onClick={() => navigate('/app/feed')}
                className="cursor-pointer shrink-0 min-h-[44px] flex items-center"
              >
                <BrandLogo size="sm" />
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    navigate(`/login?next=${encodeURIComponent(currentReturnUrl)}`)
                  }
                  className="min-h-[40px] px-3 rounded-xl bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5 shrink-0" />
                  <span>{bi('সাইন ইন', 'Sign in')}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      `/login?mode=signup&next=${encodeURIComponent(currentReturnUrl)}`
                    )
                  }
                  className="min-h-[40px] px-3 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>{bi('অ্যাকাউন্ট খুলুন', 'Join')}</span>
                </button>
              </div>
            </>
          ) : authPending ? (
            <>
              <BrandLogo size="sm" />
              <div className="h-9 w-24 rounded-xl bg-[#F2F4F2] dark:bg-[#1B2B23] animate-pulse" />
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => navigate('/app/more')}
                  aria-label={bi('ফিরে যান', 'Back')}
                  className="w-11 h-11 sm:w-10 sm:h-10 rounded-xl bg-[#F7F8F5] dark:bg-[#1B2B23] hover:bg-[#EAF4EE] dark:hover:bg-[#1C3A2C] text-[#14201A] dark:text-[#F0F5F2] flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => goTab('home')}
                  className="cursor-pointer shrink-0"
                >
                  <BrandLogo size="sm" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigate('/find-seat')}
                  className="hidden sm:inline-flex min-h-[40px] px-3.5 rounded-xl bg-[#EAF4EE] dark:bg-[#1C3A2C] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold items-center whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {bi('পাবলিক সিট পেজ', 'Public Find Seat')}
                </button>
                <NotificationBell />
              </div>
            </>
          )}
        </div>
      </header>

      <OfflineBanner />

      <main className="flex-1 w-full max-w-[1060px] mx-auto px-3 sm:px-5 lg:px-6 pt-3.5 sm:pt-4 lg:pt-5 pb-2">
        <FeedHomeView />
      </main>

      {/* Mobile Bottom Navigation */}
      {isGuest ? (
        <nav
          aria-label={bi('পাবলিক নেভিগেশন', 'Public navigation')}
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white dark:bg-[#131F19] border-t border-[#E3E9E4] dark:border-[#24372D] pb-safe"
        >
          <div className="grid grid-cols-5 h-16">
            {[
              {
                id: 'feed',
                label: bi('ফিড', 'Feed'),
                icon: Rss,
                active:
                  !currentGuide &&
                  currentTab !== 'seat' &&
                  currentTab !== 'looking',
                onClick: () => navigate('/app/feed'),
              },
              {
                id: 'seat',
                label: bi('সিট খালি', 'Seats'),
                icon: Building2,
                active: currentTab === 'seat',
                onClick: () => navigate('/app/feed?tab=seat'),
              },
              {
                id: 'looking',
                label: bi('সিট চাই', 'Looking'),
                icon: UserSearch,
                active: currentTab === 'looking',
                onClick: () => navigate('/app/feed?tab=looking'),
              },
              {
                id: 'guide',
                label: bi('কীভাবে', 'How'),
                icon: BookOpen,
                active: currentGuide,
                onClick: () => navigate('/app/feed?guide=1'),
              },
              {
                id: 'signin',
                label: bi('সাইন ইন', 'Sign in'),
                icon: LogIn,
                active: false,
                onClick: () =>
                  navigate(`/login?next=${encodeURIComponent(currentReturnUrl)}`),
              },
            ].map(({ id, label, icon: Icon, active, onClick }) => (
              <button
                key={id}
                type="button"
                onClick={onClick}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] px-0.5 transition-colors cursor-pointer ${
                  active
                    ? 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                    : 'text-[#5B6B62] dark:text-[#9CB0A5] hover:text-[#0B5D3B] dark:hover:text-[#6EE7B7]'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" strokeWidth={active ? 2.2 : 1.8} />
                <span className="text-[11px] font-semibold leading-tight whitespace-nowrap truncate max-w-full">
                  {label}
                </span>
              </button>
            ))}
          </div>
        </nav>
      ) : !authPending ? (
        <nav
          aria-label={bi('নিচের মেনু', 'Bottom navigation')}
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white dark:bg-[#131F19] border-t border-[#E3E9E4] dark:border-[#24372D] pb-safe"
        >
          <div className="grid grid-cols-5 h-16">
            {NAV_ITEMS.map(({ id, labelKey, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => goTab(id)}
                className="flex flex-col items-center justify-center gap-0.5 min-h-[44px] px-0.5 text-[#5B6B62] dark:text-[#9CB0A5] hover:text-[#0B5D3B] dark:hover:text-[#6EE7B7] transition-colors cursor-pointer"
              >
                <Icon className="w-5 h-5 shrink-0" strokeWidth={1.8} />
                <span className="text-[11px] font-medium leading-tight whitespace-nowrap truncate max-w-full">
                  {t(labelKey)}
                </span>
              </button>
            ))}
          </div>
        </nav>
      ) : null}
    </div>
  );
};
