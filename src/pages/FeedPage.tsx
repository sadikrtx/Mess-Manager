import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Calculator,
  Home,
  LayoutGrid,
  ShoppingBasket,
  UtensilsCrossed,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { CrossPromoCard } from '../components/CrossPromoCard';
import { NotificationBell } from '../components/NotificationCentre';
import { OfflineBanner } from '../components/OfflineBanner';
import { FeedHomeView } from '../components/feed/FeedHomeView';
import { useMess } from '../contexts/MessContext';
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
  const { selectedMess } = useMess();
  const { t, bi } = usePreferences();
  const navigate = useNavigate();

  const messQuery = selectedMess ? `?mess=${selectedMess.id}` : '';

  const goTab = (id: 'home' | 'meal' | 'bazar' | 'hisab' | 'more') => {
    const base = id === 'home' ? '/app' : `/app/${id}`;
    navigate(`${base}${messQuery}`);
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0D1612] text-[#14201A] dark:text-[#F0F5F2] flex flex-col">
      {/* Top Sticky Header (mobile/tablet only — desktop uses DesktopSidebarShell header) */}
      <header className="lg:hidden sticky top-[var(--env-bar-height)] z-40 h-14 sm:h-16 bg-white dark:bg-[#131F19] border-b border-[#E3E9E4] dark:border-[#24372D]">
        <div className="h-full max-w-[1280px] mx-auto px-3.5 sm:px-6 flex items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => navigate(`/app/more${messQuery}`)}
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
        </div>
      </header>

      <OfflineBanner />

      <main className="flex-1 w-full max-w-[1280px] mx-auto px-3.5 sm:px-6 xl:px-8 pt-4 sm:pt-5 lg:pt-6 pb-[calc(5.75rem+env(safe-area-inset-bottom,0px))] lg:pb-12">
        <div className="hidden lg:flex items-center justify-between gap-3 mb-4">
          <p className="text-sm font-medium text-[#5B6B62] dark:text-[#9CB0A5]">
            {bi(
              'ভেরিফায়েড সিট পোস্ট, খালি সিট ও মেস কমিউনিটি আপডেট',
              'Verified vacant seats, mess posts, and community updates'
            )}
          </p>
          <button
            type="button"
            onClick={() => navigate('/find-seat')}
            className="min-h-[38px] px-3.5 rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] hover:border-[#0B5D3B]/45 text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            {bi('পাবলিক সিট পেজ', 'Public Find Seat')}
          </button>
        </div>
        <CrossPromoCard placement="feed" className="mb-4" />
        <FeedHomeView />
      </main>

      {/* Preserved 5-tab Mobile Bottom Navigation */}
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
    </div>
  );
};
