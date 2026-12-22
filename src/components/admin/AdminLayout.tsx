import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  Building2,
  CloudOff,
  DoorOpen,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Server,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { AdminAccountModal } from './AdminAccountModal';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { bi, UI_PHRASE_EN_MAP } from '../../lib/i18n';
import {
  APP_VERSION,
  getAdminRoleLabel,
  type PlatformAdminRole,
} from '../../lib/adminConfig';
import {
  canManageStaff,
  canPerformManagerAdminAction,
} from '../../lib/adminEngine';
import {
  hasValidAdminSession,
  touchAdminSession,
} from '../../lib/adminService';

export type AdminTabId =
  | 'dashboard'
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
    label: 'সিট পোস্ট',
    shortLabel: 'সিট',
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
  onSelectTab,
  onLogout,
  onIdleTimeout,
  children,
}) => {
  const { lang, t } = usePreferences();
  const isOnline = useOnlineStatus();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const lastTouchRef = useRef<number>(Date.now());

  const localizeItem = (label: string) => {
    if (lang !== 'en') return label;
    if (label === 'সিস্টেম') return 'System';
    return UI_PHRASE_EN_MAP[label] ?? label;
  };

  const visibleItems = ADMIN_NAV_ITEMS.filter((item) => {
    if (item.requiresSuperAdmin && !canManageStaff(adminRole)) return false;
    if (item.requiresManager && !canPerformManagerAdminAction(adminRole)) {
      return false;
    }
    return true;
  });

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

  const currentItem =
    visibleItems.find((item) => item.id === activeTab) ?? visibleItems[0];

  const handleNavClick = (tab: AdminTabId) => {
    setDrawerOpen(false);
    onSelectTab(tab);
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0D1612] text-[#14201A] dark:text-[#ECF3EE] flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-[#063D27] text-white sticky top-[var(--env-bar-height)] h-[calc(100dvh-var(--env-bar-height))]">
        <div className="p-5 border-b border-white/10 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-[#F97316]" />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-bold leading-tight truncate">
                Mess Manager
              </div>
              <div className="text-[11px] text-white/70 font-medium">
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

        <nav aria-label={t('admin.portal')} className="flex-1 p-3 space-y-1 overflow-y-auto">
          {visibleItems.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleNavClick(id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors cursor-pointer ${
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

        <div className="p-3 border-t border-white/10 space-y-1">
          <button
            type="button"
            onClick={() => setAccountModalOpen(true)}
            className="w-full min-h-[42px] px-3.5 rounded-xl text-xs font-semibold text-white/90 bg-white/8 hover:bg-white/15 flex items-center gap-2.5 transition-colors cursor-pointer"
          >
            <KeyRound className="w-4 h-4 shrink-0 text-[#FDBA74]" />
            <span className="truncate">{bi(lang, 'পাসওয়ার্ড ও সাইন-ইন', 'Password & Sign-In')}</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full min-h-[44px] px-3.5 rounded-xl text-sm font-semibold text-white/85 hover:bg-[#DC2626]/20 hover:text-white flex items-center gap-2.5 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>{t('admin.logout')}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Sticky Top Bar */}
      <header className="lg:hidden sticky top-[var(--env-bar-height)] z-40 h-14 bg-[#063D27] text-white px-4 flex items-center justify-between gap-2 shadow-sm">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            aria-label={bi(lang, 'মেনু খুলুন', 'Open menu')}
            onClick={() => setDrawerOpen(true)}
            className="w-10 h-10 -ml-2 rounded-xl hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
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
            onClick={() => setAccountModalOpen(true)}
            aria-label={bi(lang, 'পাসওয়ার্ড ও সাইন-ইন', 'Password & Sign-In')}
            className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <KeyRound className="w-4 h-4 text-[#FDBA74]" />
          </button>
          <button
            type="button"
            onClick={onLogout}
            aria-label={t('header.logout')}
            className="min-h-[36px] px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t('header.logout')}</span>
          </button>
        </div>
      </header>

      {/* Mobile Collapsible Drawer */}
      {drawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="অ্যাডমিন নেভিগেশন"
          className="lg:hidden fixed inset-0 z-50 flex bg-[#14201A]/50 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <div className="w-72 max-w-[85vw] bg-[#063D27] text-white h-full flex flex-col shadow-xl">
            <div className="p-4 border-b border-white/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-bold truncate">
                  Mess Manager অ্যাডমিন
                </div>
                <div className="text-xs text-white/75 truncate">{adminEmail}</div>
              </div>
              <button
                type="button"
                aria-label="বন্ধ করুন"
                onClick={() => setDrawerOpen(false)}
                className="w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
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
                    className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-white text-[#063D27]'
                        : 'text-white/85 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{localizeItem(label)}</span>
                  </button>
                );
              })}
            </nav>

            <div className="p-3 border-t border-white/10 space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  setAccountModalOpen(true);
                }}
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center gap-2.5 cursor-pointer"
              >
                <KeyRound className="w-4 h-4 text-[#FDBA74]" />
                <span>{bi(lang, 'পাসওয়ার্ড ও সাইন-ইন', 'Password & Sign-In')}</span>
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white/10 hover:bg-[#DC2626]/30 text-sm font-semibold flex items-center gap-2.5 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>{t('admin.logout')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-5 sm:py-6 pb-24 lg:pb-10">
        <div className="max-w-6xl mx-auto min-w-0 space-y-4">
          {!isOnline && (
            <div
              role="alert"
              className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/35 px-4 py-3 text-sm font-bold text-[#92400E] flex items-center gap-2.5"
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
          <div className={!isOnline ? 'pointer-events-none opacity-60 select-none' : ''}>
            {children}
          </div>
        </div>
      </main>

      {/* Mobile Bottom Nav */}
      <nav
        aria-label={t('admin.portal')}
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white dark:bg-[#13201A] border-t border-[#E3E9E4] dark:border-[#24372E] px-1 py-1.5 flex items-center justify-around"
      >
        {visibleItems.slice(0, 5).map(({ id, shortLabel, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleNavClick(id)}
              className={`min-h-[44px] px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                active ? 'text-[#0B5D3B]' : 'text-[#5B6B62]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-[60px]">{localizeItem(shortLabel)}</span>
            </button>
          );
        })}
      </nav>

      <AdminAccountModal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
      />
    </div>
  );
};
