import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  BarChart3,
  Building2,
  CloudOff,
  DoorOpen,
  KeyRound,
  Languages,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  MoreHorizontal,
  Server,
  ShieldCheck,
  ShoppingBag,
  Sun,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { AdminAccountModal } from './AdminAccountModal';
import { DevelopedByXadik } from '../DevelopedByXadik';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { bi, UI_PHRASE_EN_MAP } from '../../lib/i18n';
import {
  APP_VERSION,
  getAdminRoleLabel,
  type PlatformAdminRole,
} from '../../lib/adminConfig';
import {
  canRoleAccessTab,
  DEFAULT_PERMISSION_MATRIX,
  type PermissionMatrix,
} from '../../lib/adminSecurityEngine';
import {
  hasValidAdminSession,
  touchAdminSession,
} from '../../lib/adminService';

export type AdminTabId =
  | 'dashboard'
  | 'analytics'
  | 'growth'
  | 'promos'
  | 'messes'
  | 'users'
  | 'to-let'
  | 'broadcasts'
  | 'app-update'
  | 'staff'
  | 'system';

export interface AdminNavItem {
  id: AdminTabId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  requiresManager?: boolean;
  requiresSuperAdmin?: boolean;
}

export const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
  {
    id: 'dashboard',
    label: 'ড্যাশবোর্ড',
    shortLabel: 'ড্যাশবোর্ড',
    icon: LayoutDashboard,
  },
  {
    id: 'analytics',
    label: 'অ্যানালিটিক্স প্রো',
    shortLabel: 'অ্যানালিটিক্স',
    icon: BarChart3,
  },
  {
    id: 'growth',
    label: 'গ্রোথ ও SEO',
    shortLabel: 'গ্রোথ',
    icon: TrendingUp,
  },
  {
    id: 'promos',
    label: 'ক্রস-প্রোমো',
    shortLabel: 'প্রোমো',
    icon: ShoppingBag,
  },
  {
    id: 'messes',
    label: 'মেসসমূহ',
    shortLabel: 'মেস',
    icon: Building2,
  },
  {
    id: 'users',
    label: 'ইউজার',
    shortLabel: 'ইউজার',
    icon: Users,
  },
  {
    id: 'to-let',
    label: 'মডারেশন',
    shortLabel: 'মডারেশন',
    icon: DoorOpen,
  },
  {
    id: 'broadcasts',
    label: 'ঘোষণা',
    shortLabel: 'ঘোষণা',
    icon: Megaphone,
    requiresManager: true,
  },
  {
    id: 'app-update',
    label: 'অ্যাপ আপডেট',
    shortLabel: 'আপডেট',
    icon: ArrowUpCircle,
    requiresManager: true,
  },
  {
    id: 'staff',
    label: 'স্টাফ ও নিরাপত্তা',
    shortLabel: 'স্টাফ',
    icon: ShieldCheck,
    requiresSuperAdmin: true,
  },
  {
    id: 'system',
    label: 'সিস্টেম',
    shortLabel: 'সিস্টেম',
    icon: Server,
  },
];

interface AdminLayoutProps {
  uid: string;
  adminEmail: string;
  adminRole: PlatformAdminRole;
  activeTab: AdminTabId;
  permissionMatrix?: PermissionMatrix;
  onSelectTab: (tab: AdminTabId) => void;
  onLogout: () => void;
  onIdleTimeout: () => void;
  children: React.ReactNode;
}

export const AdminLayout: React.FC<AdminLayoutProps> = ({
  uid,
  adminEmail,
  adminRole,
  activeTab,
  permissionMatrix = DEFAULT_PERMISSION_MATRIX,
  onSelectTab,
  onLogout,
  onIdleTimeout,
  children,
}) => {
  const { lang, setLanguage, resolvedTheme, setTheme, t } = usePreferences();
  const bn = lang !== 'en';
  const isOnline = useOnlineStatus();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const lastTouchRef = useRef<number>(Date.now());

  const localizeItem = (label: string) => {
    if (lang !== 'en') return label;
    if (label === 'সিস্টেম') return 'System';
    if (label === 'মডারেশন') return 'Moderation';
    if (label === 'অ্যানালিটিক্স প্রো') return 'Analytics Pro';
    if (label === 'অ্যানালিটিক্স') return 'Analytics';
    if (label === 'গ্রোথ ও SEO') return 'Growth & SEO';
    if (label === 'গ্রোথ') return 'Growth';
    if (label === 'ক্রস-প্রোমো') return 'Cross-Promo';
    if (label === 'প্রোমো') return 'Promos';
    return UI_PHRASE_EN_MAP[label] ?? label;
  };

  const visibleItems = ADMIN_NAV_ITEMS.filter((item) =>
    canRoleAccessTab(adminRole, item.id, permissionMatrix)
  );

  const primaryMobileIds: readonly AdminTabId[] = [
    'dashboard',
    'messes',
    'users',
    'to-let',
  ];
  const primaryMobileItems = visibleItems.filter((item) =>
    primaryMobileIds.includes(item.id)
  );
  const overflowMobileItems = visibleItems.filter(
    (item) => !primaryMobileIds.includes(item.id)
  );
  const isOverflowTabActive = overflowMobileItems.some(
    (item) => item.id === activeTab
  );

  // Track admin activity and enforce 12-hour idle timeout
  useEffect(() => {
    const recordActivity = () => {
      const now = Date.now();
      if (now - lastTouchRef.current >= 60_000) {
        lastTouchRef.current = now;
        touchAdminSession(uid);
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'scroll',
    ];
    for (const ev of events) {
      window.addEventListener(ev, recordActivity, { passive: true });
    }

    const timer = window.setInterval(() => {
      if (!hasValidAdminSession(uid)) {
        onIdleTimeout();
      }
    }, 30_000);

    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, recordActivity);
      }
      window.clearInterval(timer);
    };
  }, [uid, onIdleTimeout]);

  // Close mobile drawer or More sheet with Escape key
  useEffect(() => {
    if (!drawerOpen && !moreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerOpen(false);
        setMoreOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawerOpen, moreOpen]);

  const currentItem =
    visibleItems.find((item) => item.id === activeTab) ?? visibleItems[0];

  const handleNavClick = (tab: AdminTabId) => {
    setDrawerOpen(false);
    setMoreOpen(false);
    onSelectTab(tab);
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0D1612] text-[#14201A] dark:text-[#ECF3EE] flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-[#063D27] text-white sticky top-[var(--env-bar-height)] h-[calc(100dvh-var(--env-bar-height))] border-r border-white/10 overflow-hidden">
        <div className="p-5 border-b border-white/10 space-y-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-[#F97316]" />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-bold leading-tight truncate">
                Mess Manager
              </div>
              <div className="text-[11px] text-white/75 font-medium tabular-nums">
                {t('admin.portal')} · v{APP_VERSION}
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-white/10 px-3 py-2 space-y-0.5">
            <div className="text-[11px] font-bold text-[#FDBA74]">
              {getAdminRoleLabel(adminRole, lang)}
            </div>
            <div className="text-xs text-white/85 truncate" title={adminEmail}>
              {adminEmail}
            </div>
          </div>
        </div>

        <nav
          aria-label={t('admin.portal')}
          className="flex-1 min-h-0 p-3 space-y-1 overflow-y-auto overscroll-contain"
        >
          {visibleItems.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleNavClick(id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full min-h-[42px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-semibold cursor-pointer whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FDBA74] ${
                  active
                    ? 'bg-white text-[#063D27] shadow-sm'
                    : 'text-white/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{localizeItem(label)}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/10 space-y-1.5 shrink-0">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => void setLanguage(lang === 'bn' ? 'en' : 'bn')}
              className="min-h-[38px] px-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white/90 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Languages className="w-3.5 h-3.5 shrink-0" />
              <span>{bn ? 'EN' : 'বাংলা'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
              }
              className="min-h-[38px] px-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white/90 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="w-3.5 h-3.5 text-[#FDBA74] shrink-0" />
              ) : (
                <Moon className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {resolvedTheme === 'dark'
                  ? bn
                    ? 'লাইট'
                    : 'Light'
                  : bn
                    ? 'ডার্ক'
                    : 'Dark'}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setAccountModalOpen(true)}
            className="w-full min-h-[42px] px-3.5 rounded-xl text-xs font-semibold text-white/90 bg-white/10 hover:bg-white/15 flex items-center gap-2.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <KeyRound className="w-4 h-4 shrink-0 text-[#FDBA74]" />
            <span className="truncate">
              {bi(lang, 'পাসওয়ার্ড ও সাইন-ইন', 'Password & Sign-In')}
            </span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full min-h-[44px] px-3.5 rounded-xl text-sm font-semibold text-white/85 hover:bg-[#DC2626]/25 hover:text-white flex items-center gap-2.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>{t('admin.logout')}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Sticky Top Bar (properly offset below TEST banner) */}
      <header className="lg:hidden sticky top-[var(--env-bar-height)] z-40 h-14 bg-[#063D27] text-white px-3 sm:px-4 flex items-center justify-between gap-2 shadow-sm">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            aria-label={bi(lang, 'মেনু খুলুন', 'Open menu')}
            onClick={() => setDrawerOpen(true)}
            className="w-11 h-11 -ml-1 rounded-xl hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="text-sm font-bold leading-tight truncate">
              {currentItem ? localizeItem(currentItem.label) : t('admin.portal')}
            </div>
            <div className="text-[11px] text-[#FDBA74] font-semibold truncate">
              {getAdminRoleLabel(adminRole, lang)}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void setLanguage(lang === 'bn' ? 'en' : 'bn')}
            aria-label={bi(lang, 'ভাষা পরিবর্তন', 'Switch language')}
            className="min-h-[38px] px-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold whitespace-nowrap cursor-pointer"
          >
            {bn ? 'EN' : 'বাং'}
          </button>
          <button
            type="button"
            onClick={onLogout}
            aria-label={t('header.logout')}
            className="min-h-[38px] px-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t('header.logout')}</span>
          </button>
        </div>
      </header>

      {/* Mobile Collapsible Drawer (starts below TEST banner cleanly) */}
      {drawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={bi(lang, 'অ্যাডমিন নেভিগেশন', 'Admin navigation')}
          className="lg:hidden fixed inset-x-0 top-[var(--env-bar-height)] bottom-0 z-50 flex bg-[#14201A]/55 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <div className="w-72 max-w-[85vw] bg-[#063D27] text-white h-full flex flex-col shadow-xl">
            <div className="p-4 border-b border-white/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-bold truncate">
                  {bi(lang, 'Mess Manager অ্যাডমিন', 'Mess Manager Admin')}
                </div>
                <div className="text-xs text-white/75 truncate">{adminEmail}</div>
              </div>
              <button
                type="button"
                aria-label={bi(lang, 'বন্ধ করুন', 'Close')}
                onClick={() => setDrawerOpen(false)}
                className="w-11 h-11 rounded-xl hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {visibleItems.map(({ id, label, icon: Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleNavClick(id)}
                    aria-current={active ? 'page' : undefined}
                    className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-white text-[#063D27]'
                        : 'text-white/85 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{localizeItem(label)}</span>
                  </button>
                );
              })}
            </nav>

            <div className="p-3 border-t border-white/10 space-y-1.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  setAccountModalOpen(true);
                }}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center gap-2.5 whitespace-nowrap cursor-pointer"
              >
                <KeyRound className="w-4 h-4 text-[#FDBA74] shrink-0" />
                <span>
                  {bi(lang, 'পাসওয়ার্ড ও সাইন-ইন', 'Password & Sign-In')}
                </span>
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white/10 hover:bg-[#DC2626]/30 text-sm font-semibold flex items-center gap-2.5 whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>{t('admin.logout')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 flex flex-col px-4 sm:px-6 lg:px-8 pt-5 sm:pt-6 pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-4">
        <div className="max-w-7xl mx-auto w-full flex-1 min-w-0 space-y-5">
          {!isOnline && (
            <div
              role="alert"
              className="rounded-2xl bg-[#FFFBEB] dark:bg-[#2A200E] border border-[#D97706]/35 px-4 py-3 text-sm font-bold text-[#92400E] dark:text-[#FCD34D] flex items-center gap-2.5"
            >
              <CloudOff className="w-5 h-5 text-[#D97706] shrink-0" />
              <span>
                {bi(
                  lang,
                  'অ্যাডমিন কাজ অফলাইনে করা যাবে না — অনুগ্রহ করে ইন্টারনেট সংযোগ চালু করুন।',
                  'Admin actions cannot run offline — please reconnect to the internet.'
                )}
              </span>
            </div>
          )}
          <div
            className={!isOnline ? 'pointer-events-none opacity-60 select-none' : ''}
          >
            {children}
          </div>
        </div>
        <DevelopedByXadik className="mt-4 py-2 px-0" />
      </main>

      {/* Mobile Bottom Navigation (4 primary + More sheet trigger) */}
      <nav
        aria-label={t('admin.portal')}
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white dark:bg-[#13201A] border-t border-[#E3E9E4] dark:border-[#24372E] px-1 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] flex items-center justify-around shadow-sm"
      >
        {primaryMobileItems.map(({ id, shortLabel, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleNavClick(id)}
              aria-current={active ? 'page' : undefined}
              className={`min-h-[44px] flex-1 max-w-[84px] px-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'text-[#0B5D3B] dark:text-[#6EE7B7] bg-[#EAF4EE]/60 dark:bg-[#1B2C24]'
                  : 'text-[#5B6B62] dark:text-[#98ABA0]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate max-w-full">
                {localizeItem(shortLabel)}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          aria-expanded={moreOpen}
          className={`min-h-[44px] flex-1 max-w-[84px] px-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            isOverflowTabActive || moreOpen
              ? 'text-[#0B5D3B] dark:text-[#6EE7B7] bg-[#EAF4EE]/60 dark:bg-[#1B2C24]'
              : 'text-[#5B6B62] dark:text-[#98ABA0]'
          }`}
        >
          <MoreHorizontal className="w-4 h-4 shrink-0" />
          <span className="truncate max-w-full">
            {bi(lang, 'আরও', 'More')}
          </span>
        </button>
      </nav>

      {/* Mobile More Bottom Sheet */}
      {moreOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={bi(lang, 'আরও অ্যাডমিন ট্যাব ও সেটিংস', 'More admin tabs and settings')}
          className="lg:hidden fixed inset-x-0 top-[var(--env-bar-height)] bottom-0 z-50 flex items-end justify-center bg-[#14201A]/55 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoreOpen(false);
          }}
        >
          <div className="w-full rounded-t-3xl bg-white dark:bg-[#13201A] border-t border-[#E3E9E4] dark:border-[#24372E] shadow-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] space-y-4 max-h-[82dvh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                  {bi(lang, 'আরও বিভাগ ও সেটিংস', 'More Tools & Settings')}
                </h2>
                <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] truncate">
                  {adminEmail} · v{APP_VERSION}
                </p>
              </div>
              <button
                type="button"
                aria-label={bi(lang, 'বন্ধ করুন', 'Close')}
                onClick={() => setMoreOpen(false)}
                className="w-11 h-11 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] text-[#5B6B62] dark:text-[#98ABA0] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {overflowMobileItems.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {overflowMobileItems.map(({ id, label, icon: Icon }) => {
                  const active = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleNavClick(id)}
                      className={`min-h-[48px] px-3.5 rounded-xl border text-left flex items-center gap-2.5 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                          : 'bg-[#F7F8F5] dark:bg-[#0D1612] border-[#E3E9E4] dark:border-[#24372E] text-[#14201A] dark:text-[#ECF3EE]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{localizeItem(label)}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E3E9E4] dark:border-[#24372E]">
              <button
                type="button"
                onClick={() => void setLanguage(lang === 'bn' ? 'en' : 'bn')}
                className="min-h-[44px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#0D1612] text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Languages className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                <span>{bn ? 'English' : 'বাংলা'}</span>
              </button>
              <button
                type="button"
                onClick={() => void setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
                className="min-h-[44px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#0D1612] text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                {resolvedTheme === 'dark' ? (
                  <Sun className="w-4 h-4 text-[#F97316]" />
                ) : (
                  <Moon className="w-4 h-4 text-[#0B5D3B]" />
                )}
                <span>
                  {resolvedTheme === 'dark'
                    ? bi(lang, 'লাইট মোড', 'Light Mode')
                    : bi(lang, 'ডার্ক মোড', 'Dark Mode')}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setAccountModalOpen(true);
                }}
                className="min-h-[44px] px-3 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#063D27] dark:text-[#A7F3D0] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <KeyRound className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {bi(lang, 'পাসওয়ার্ড ও সাইন-ইন', 'Sign-In')}
                </span>
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="min-h-[44px] px-3 rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>{t('admin.logout')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <AdminAccountModal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
      />
    </div>
  );
};
