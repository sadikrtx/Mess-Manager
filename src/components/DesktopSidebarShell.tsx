import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Building2,
  Calculator,
  Compass,
  FileText,
  Home,
  LayoutGrid,
  MessageCircle,
  MessageSquareWarning,
  Settings,
  ShoppingBasket,
  Users,
  UtensilsCrossed,
  Vote,
} from 'lucide-react';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';

interface SidebarItem {
  id: string;
  labelBn: string;
  labelEn: string;
  to: string;
  matchPrefixes: string[];
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  requiresMess?: boolean;
}

interface DesktopSidebarShellProps {
  children: React.ReactNode;
}

export const DesktopSidebarShell: React.FC<DesktopSidebarShellProps> = ({
  children,
}) => {
  const { selectedMess } = useMess();
  const { lang, bi } = usePreferences();
  const location = useLocation();
  const navigate = useNavigate();

  const messQuery = selectedMess ? `?mess=${selectedMess.id}` : '';
  const path = location.pathname;

  const primaryItems: SidebarItem[] = [
    {
      id: 'home',
      labelBn: 'হোম',
      labelEn: 'Home',
      to: `/app${messQuery}`,
      matchPrefixes: ['/app/home'],
      icon: Home,
    },
    {
      id: 'meal',
      labelBn: 'মিল',
      labelEn: 'Meals',
      to: `/app/meal${messQuery}`,
      matchPrefixes: ['/app/meal', '/app/meals'],
      icon: UtensilsCrossed,
    },
    {
      id: 'bazar',
      labelBn: 'বাজার',
      labelEn: 'Bazar',
      to: `/app/bazar${messQuery}`,
      matchPrefixes: ['/app/bazar', '/app/shopping-list'],
      icon: ShoppingBasket,
    },
    {
      id: 'hisab',
      labelBn: 'হিসাব',
      labelEn: 'Hisab',
      to: `/app/hisab${messQuery}`,
      matchPrefixes: ['/app/hisab'],
      icon: Calculator,
    },
    {
      id: 'more',
      labelBn: 'আরও',
      labelEn: 'More',
      to: `/app/more${messQuery}`,
      matchPrefixes: ['/app/more'],
      icon: LayoutGrid,
    },
  ];

  const sectionItems: SidebarItem[] = [
    {
      id: 'feed',
      labelBn: 'মেস ফিড',
      labelEn: 'Feed',
      to: `/app/feed${messQuery}`,
      matchPrefixes: ['/app/feed'],
      icon: Compass,
    },
    {
      id: 'members',
      labelBn: 'সদস্য',
      labelEn: 'Members',
      to: `/app/members${messQuery}`,
      matchPrefixes: ['/app/members', '/app/rooms'],
      icon: Users,
      requiresMess: true,
    },
    {
      id: 'chat',
      labelBn: 'চ্যাট',
      labelEn: 'Chat',
      to: `/app/chat${messQuery}`,
      matchPrefixes: ['/app/chat'],
      icon: MessageCircle,
      requiresMess: true,
    },
    {
      id: 'polls',
      labelBn: 'ভোট',
      labelEn: 'Polls',
      to: `/app/polls${messQuery}`,
      matchPrefixes: ['/app/polls'],
      icon: Vote,
      requiresMess: true,
    },
    {
      id: 'complaints',
      labelBn: 'অভিযোগ',
      labelEn: 'Complaints',
      to: `/app/complaints${messQuery}`,
      matchPrefixes: ['/app/complaints'],
      icon: MessageSquareWarning,
      requiresMess: true,
    },
    {
      id: 'report',
      labelBn: 'রিপোর্ট',
      labelEn: 'Report',
      to: `/app/report${messQuery}`,
      matchPrefixes: ['/app/report', '/app/history', '/app/my-history', '/app/archive'],
      icon: FileText,
    },
    {
      id: 'comparison',
      labelBn: 'তুলনা',
      labelEn: 'Compare',
      to: `/app/comparison${messQuery}`,
      matchPrefixes: ['/app/comparison'],
      icon: BarChart3,
      requiresMess: true,
    },
    {
      id: 'settings',
      labelBn: 'সেটিংস',
      labelEn: 'Settings',
      to: `/app/settings${messQuery}`,
      matchPrefixes: ['/app/settings', '/app/meal-settings', '/app/bazar-settings'],
      icon: Settings,
    },
  ];

  const isActiveItem = (item: SidebarItem) => {
    if (item.id === 'home') return path === '/app' || path === '/app/home';
    return item.matchPrefixes.some((p) => path === p || path.startsWith(`${p}/`));
  };

  return (
    <div className="lg:flex lg:min-h-screen w-full bg-[#F7F8F5] dark:bg-[#0D1612]">
      {/* Unified Desktop Left Sidebar (hidden on mobile <lg so mobile pages keep native layout) */}
      <aside
        aria-label={bi('সাইডবার মেনু', 'Sidebar navigation')}
        className="hidden lg:flex lg:flex-col w-60 xl:w-64 shrink-0 bg-white dark:bg-[#131F19] border-r border-[#E3E9E4] dark:border-[#24372D]"
      >
        <div className="sticky top-[var(--env-bar-height)] flex flex-col max-h-[calc(100vh-var(--env-bar-height))] overflow-y-auto p-3.5 gap-4">
          {/* Brand + Active Mess (plain, never old-mess switcher) */}
          <div className="space-y-2.5 pb-3 border-b border-[#E3E9E4] dark:border-[#24372D]">
            <button
              type="button"
              onClick={() => navigate(`/app${messQuery}`)}
              className="w-full flex items-center gap-2.5 text-left px-1.5 py-1 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1B2B23] transition-colors cursor-pointer"
            >
              <span className="w-9 h-9 rounded-xl bg-[#0B5D3B] text-white flex items-center justify-center shadow-sm shrink-0">
                <Building2 className="w-4.5 h-4.5" strokeWidth={2.2} />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-[#14201A] dark:text-[#F0F5F2] leading-tight truncate">
                  {bi('মেস ম্যানেজার', 'Mess Manager')}
                </div>
                <div className="text-[11px] font-medium text-[#5B6B62] dark:text-[#9CB0A5] truncate">
                  {selectedMess
                    ? selectedMess.name
                    : bi('স্বচ্ছ হিসাব', 'Clear accounts')}
                </div>
              </div>
            </button>
          </div>

          {/* Primary Tabs */}
          <nav className="space-y-1">
            {primaryItems.map((item) => {
              const Icon = item.icon;
              const active = isActiveItem(item);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.to)}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full min-h-[42px] px-3 rounded-xl flex items-center justify-between text-sm font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#EAF4EE] dark:bg-[#1C3A2C] text-[#0B5D3B] dark:text-[#6EE7B7]'
                      : 'text-[#5B6B62] dark:text-[#9CB0A5] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2B23] hover:text-[#14201A] dark:hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4.5 h-4.5 shrink-0" strokeWidth={active ? 2.3 : 1.9} />
                    <span className="truncate">{lang === 'en' ? item.labelEn : item.labelBn}</span>
                  </span>
                  {active && <span className="w-1.5 h-1.5 rounded-full bg-[#0B5D3B] dark:bg-[#34D399]" />}
                </button>
              );
            })}
          </nav>

          {/* Secondary App Shortcuts */}
          <div className="pt-3 border-t border-[#E3E9E4] dark:border-[#24372D] space-y-1">
            <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#5B6B62]/80 dark:text-[#9CB0A5]/80">
              {bi('দ্রুত নেভিগেশন', 'Quick access')}
            </div>
            {sectionItems
              .filter((item) => !item.requiresMess || Boolean(selectedMess))
              .map((item) => {
                const Icon = item.icon;
                const active = isActiveItem(item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.to)}
                    aria-current={active ? 'page' : undefined}
                    className={`w-full min-h-[38px] px-3 rounded-xl flex items-center justify-between text-[13px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#EAF4EE] dark:bg-[#1C3A2C] text-[#0B5D3B] dark:text-[#6EE7B7]'
                        : 'text-[#5B6B62] dark:text-[#9CB0A5] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2B23] hover:text-[#14201A] dark:hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" strokeWidth={active ? 2.2 : 1.85} />
                      <span className="truncate">{lang === 'en' ? item.labelEn : item.labelBn}</span>
                    </span>
                    {active && <span className="w-1.5 h-1.5 rounded-full bg-[#0B5D3B] dark:bg-[#34D399]" />}
                  </button>
                );
              })}
          </div>
        </div>
      </aside>

      {/* Main Page Area */}
      <div className="flex-1 min-w-0 w-full">{children}</div>
    </div>
  );
};
