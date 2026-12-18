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
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Top Sticky Header */}
      <header className="sticky top-[var(--env-bar-height)] z-40 h-16 bg-white border-b border-[#E3E9E4]">
        <div className="h-full max-w-[1200px] mx-auto px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => navigate(`/app/more${messQuery}`)}
              aria-label={bi('ফিরে যান', 'Back')}
              className="w-9 h-9 rounded-xl bg-[#F7F8F5] hover:bg-[#EAF4EE] text-[#14201A] flex items-center justify-center shrink-0 cursor-pointer"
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
              className="hidden sm:inline-flex min-h-[36px] px-3 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] text-xs font-bold items-center cursor-pointer"
            >
              {bi('পাবলিক সিট পেজ', 'Public Find Seat')}
            </button>
            <NotificationBell />
          </div>
        </div>
      </header>

      <OfflineBanner />

      <main className="flex-1 w-full max-w-[960px] mx-auto px-4 sm:px-6 pt-5 pb-24 lg:pb-12">
        <FeedHomeView />
      </main>

      {/* Preserved 5-tab Mobile Bottom Navigation */}
      <nav
        aria-label={bi('নিচের মেনু', 'Bottom navigation')}
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-[#E3E9E4] pb-safe"
      >
        <div className="grid grid-cols-5 h-16">
          {NAV_ITEMS.map(({ id, labelKey, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => goTab(id)}
              className="flex flex-col items-center justify-center gap-0.5 text-[#5B6B62] hover:text-[#0B5D3B] transition-colors cursor-pointer"
            >
              <Icon className="w-5 h-5" strokeWidth={1.8} />
              <span className="text-[11px] font-medium leading-tight truncate max-w-full px-0.5">
                {t(labelKey)}
              </span>
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
};
