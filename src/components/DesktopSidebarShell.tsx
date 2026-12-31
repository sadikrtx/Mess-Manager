import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BedDouble,
  BookOpen,
  Building2,
  Calculator,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  CloudUpload,
  Compass,
  FileText,
  History,
  Home,
  KeyRound,
  LayoutGrid,
  LogIn,
  LogOut,
  Megaphone,
  MessageCircle,
  MessageSquareWarning,
  Package,
  Rss,
  Scale,
  Search,
  Settings,
  ShoppingBasket,
  User,
  UserPlus,
  Users,
  UserSearch,
  UtensilsCrossed,
  Vote,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import {
  DevelopedByXadik,
  hasMobileBottomNavRoute,
  isPaymentOrExcludedFooterRoute,
} from './DevelopedByXadik';
import { LogoutPendingModal } from './LogoutPendingModal';
import { NotificationBell } from './NotificationCentre';
import { PasswordModal } from './PasswordModal';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useSystemConfig } from '../contexts/SystemConfigContext';
import { formatDisplayDate } from '../lib/dateUtils';
import {
  getMembershipRoleLabel,
  resolveEffectivePeriodRole,
} from '../lib/membershipPeriodEngine';
import { dedupePastMesses } from '../lib/pastMessDedupe';
import { isDemoMode } from '../lib/demoState';

interface SidebarItem {
  id: string;
  labelBn: string;
  labelEn: string;
  to: string;
  matchPrefixes: string[];
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  requiresMess?: boolean;
  keywords?: string;
}

interface SidebarGroup {
  id: string;
  labelBn: string;
  labelEn: string;
  items: SidebarItem[];
}

interface DesktopSidebarShellProps {
  children: React.ReactNode;
}

function normalizeDemoPath(pathname: string): string {
  if (pathname === '/demo') return '/app';
  if (pathname.startsWith('/demo/')) return `/app/${pathname.slice('/demo/'.length)}`;
  return pathname;
}

function getPageTitle(rawPathname: string, bi: (bn: string, en: string) => string): string {
  const pathname = normalizeDemoPath(rawPathname);
  if (pathname === '/app' || pathname === '/app/home') return bi('হোম ড্যাশবোর্ড', 'Home Dashboard');
  if (pathname.startsWith('/app/meal-settings')) return bi('মিল সেটিংস', 'Meal Settings');
  if (pathname.startsWith('/app/meal')) return bi('দৈনিক মিল', 'Daily Meals');
  if (pathname.startsWith('/app/bazar-settings')) return bi('বাজার সেটিংস', 'Bazar Settings');
  if (pathname.startsWith('/app/bazar-booking')) return bi('বাজার বুকিং', 'Bazar Booking');
  if (pathname.startsWith('/app/bazar')) return bi('বাজার হিসাব', 'Bazar Ledger');
  if (pathname.startsWith('/app/shopping-list')) return bi('বাজারের তালিকা', 'Shopping List');
  if (pathname.startsWith('/app/hisab')) return bi('মাসিক হিসাব', 'Monthly Hisab');
  if (pathname.startsWith('/app/more')) return bi('সব ফিচার ও সেবা', 'All Features & Services');
  if (pathname.startsWith('/app/feed')) return bi('মেস ফিড ও সিট মার্কেট', 'Mess Feed & Seat Market');
  if (pathname.startsWith('/app/members/add')) return bi('অফলাইন সদস্য যোগ', 'Add Offline Member');
  if (pathname.startsWith('/app/members/')) return bi('সদস্যের বিবরণ', 'Member Details');
  if (pathname.startsWith('/app/members')) return bi('মেস সদস্য', 'Mess Members');
  if (pathname.startsWith('/app/rooms')) return bi('রুম ও সিট', 'Rooms & Beds');
  if (pathname.startsWith('/app/chat')) return bi('মেস চ্যাট', 'Mess Chat');
  if (pathname.startsWith('/app/polls')) return bi('ভোট ও নির্বাচন', 'Polls & Elections');
  if (pathname.startsWith('/app/complaints')) return bi('অভিযোগ ও সমস্যা', 'Complaints');
  if (pathname.startsWith('/app/notices')) return bi('নোটিশ বোর্ড', 'Notice Board');
  if (pathname.startsWith('/app/duty')) return bi('ডিউটি রোস্টার', 'Duty Roster');
  if (pathname.startsWith('/app/inventory')) return bi('ইনভেন্টরি ও স্টক', 'Inventory & Stock');
  if (pathname.startsWith('/app/meetings')) return bi('মিটিং', 'Meetings');
  if (pathname.startsWith('/app/menu')) return bi('সাপ্তাহিক মেনু', 'Menu Planner');
  if (pathname.startsWith('/app/deposits')) return bi('জমা ও ফান্ড', 'Deposits & Fund');
  if (pathname.startsWith('/app/fixed-costs')) return bi('ফিক্সড খরচ', 'Fixed Costs');
  if (pathname.startsWith('/app/cook')) return bi('বুয়ার বেতন', 'Cook Salary');
  if (pathname.startsWith('/app/utility-meters') || pathname.startsWith('/app/meters')) return bi('ইউটিলিটি মিটার', 'Utility Meters');
  if (pathname.startsWith('/app/visitor-log') || pathname.startsWith('/app/visitors')) return bi('ভিজিটর লগ', 'Visitor Log');
  if (pathname.startsWith('/app/water-wifi-keys') || pathname.startsWith('/app/services')) {
    return bi('পানি, WiFi ও চাবি', 'Water, WiFi & Keys');
  }
  if (pathname.startsWith('/app/price-compare')) return bi('বাজারদর তুলনা', 'Price Compare');
  if (pathname.startsWith('/app/emergency')) return bi('জরুরি যোগাযোগ', 'Emergency');
  if (pathname.startsWith('/app/calendar')) return bi('মেস ক্যালেন্ডার', 'Mess Calendar');
  if (pathname.startsWith('/app/agreements')) return bi('ডিজিটাল চুক্তিপত্র', 'Digital Agreements');
  if (pathname.startsWith('/app/to-let')) return bi('টু-লেট পরিচালনা', 'Manage To-Let');
  if (pathname.startsWith('/app/report')) return bi('মাসিক রিপোর্ট', 'Monthly Report');
  if (pathname.startsWith('/app/compare') || pathname.startsWith('/app/comparison')) return bi('মাসের তুলনা', 'Month Comparison');
  if (pathname.startsWith('/app/settle')) return bi('মিটমাট ও বাকি', 'Settle Up');
  if (pathname.startsWith('/app/my-history')) return bi('পারফরম্যান্স ও ইতিহাস', 'Performance & History');
  if (pathname.startsWith('/app/history')) return bi('হিসাবের ইতিহাস', 'Account History');
  if (pathname.startsWith('/app/archive')) return bi('পূর্বের মেসের ইতিহাস', 'Past Mess Archive');
  if (pathname.startsWith('/app/my')) return bi('আমার ড্যাশবোর্ড', 'My Dashboard');
  if (pathname.startsWith('/app/settings')) return bi('সেটিংস', 'Settings');
  return bi('মেস ফ্যামিলি', 'MessFamily');
}

export const DesktopSidebarShell: React.FC<DesktopSidebarShellProps> = ({
  children,
}) => {
  const { user, authReady, profile, hasPasswordProvider, logout } = useAuth();
  const { selectedMess, messesLoading, members, archivedMesses, membershipPeriods } = useMess();
  const { pendingCount, syncing } = useOfflineSync();
  const { lang, setLanguage, t, bi } = usePreferences();
  const { isFeatureEnabled } = useSystemConfig();
  const location = useLocation();
  const navigate = useNavigate();

  const inDemo = isDemoMode();
  const appBase = inDemo ? '/demo' : '/app';
  const isGuest = !inDemo && authReady && !user;
  const authPending = !inDemo && !authReady && !user;

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [logoutWarnOpen, setLogoutWarnOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [canScrollMore, setCanScrollMore] = useState(false);

  const switcherRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const check = () => {
      setCanScrollMore(el.scrollHeight - el.scrollTop - el.clientHeight > 8);
    };
    check();
    el.addEventListener('scroll', check, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(check) : null;
    ro?.observe(el);
    window.addEventListener('resize', check);
    return () => {
      el.removeEventListener('scroll', check);
      ro?.disconnect();
      window.removeEventListener('resize', check);
    };
  }, [selectedMess, isFeatureEnabled]);

  // Keep top "Main" section accessible when switching to home/core routes
  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    if (
      location.pathname === '/app' ||
      location.pathname === '/app/home' ||
      location.pathname.startsWith('/app/meal') ||
      location.pathname.startsWith('/app/bazar') ||
      location.pathname.startsWith('/app/hisab') ||
      location.pathname.startsWith('/app/more')
    ) {
      el.scrollTop = 0;
    }
  }, [location.pathname]);

  const messQuery = '';
  const path = location.pathname;
  const normalizedPath = normalizeDemoPath(path);

  const activeMemberCount = useMemo(
    () => members.filter((m) => m.status === 'active').length,
    [members]
  );

  // Deduplicated history-only past messes (Prompts 51, 58 & 60 rule)
  const pastMesses = useMemo(
    () =>
      dedupePastMesses({
        membershipPeriods,
        archivedMesses,
        excludeMessId: selectedMess?.id ?? null,
      }),
    [archivedMesses, membershipPeriods, selectedMess]
  );

  const groups: SidebarGroup[] = useMemo(
    () => [
      {
        id: 'main',
        labelBn: 'প্রধান',
        labelEn: 'Main',
        items: [
          {
            id: 'home',
            labelBn: 'হোম',
            labelEn: 'Home',
            to: `${appBase}${messQuery}`,
            matchPrefixes: ['/app/home'],
            icon: Home,
            keywords: 'home dashboard overview হোম ড্যাশবোর্ড',
          },
          {
            id: 'meal',
            labelBn: 'মিল',
            labelEn: 'Meals',
            to: `${appBase}/meal${messQuery}`,
            matchPrefixes: ['/app/meal', '/app/meals'],
            icon: UtensilsCrossed,
            keywords: 'meal lunch dinner breakfast মিল খাবার',
          },
          {
            id: 'bazar',
            labelBn: 'বাজার',
            labelEn: 'Bazar',
            to: `${appBase}/bazar${messQuery}`,
            matchPrefixes: ['/app/bazar', '/app/shopping-list'],
            icon: ShoppingBasket,
            keywords: 'bazar market expense shopping বাজার খরচ',
          },
          {
            id: 'hisab',
            labelBn: 'হিসাব',
            labelEn: 'Hisab',
            to: `${appBase}/hisab${messQuery}`,
            matchPrefixes: ['/app/hisab'],
            icon: Calculator,
            keywords: 'hisab rate balance calculation হিসাব রেট জমা',
          },
          {
            id: 'more',
            labelBn: 'আরও',
            labelEn: 'More',
            to: `${appBase}/more${messQuery}`,
            matchPrefixes: ['/app/more'],
            icon: LayoutGrid,
            keywords: 'more all tools services আরও সেবা মেনু',
          },
        ],
      },
      {
        id: 'manage',
        labelBn:
          selectedMess?.myRole === 'manager' && selectedMess?.myStatus === 'active'
            ? 'মেস পরিচালনা'
            : 'মেস ও তথ্য',
        labelEn:
          selectedMess?.myRole === 'manager' && selectedMess?.myStatus === 'active'
            ? 'Management'
            : 'Mess & Info',
        items: [
          {
            id: 'members',
            labelBn: 'সদস্য',
            labelEn: 'Members',
            to: `${appBase}/members${messQuery}`,
            matchPrefixes: ['/app/members'],
            icon: Users,
            requiresMess: true,
            keywords: 'members people join exit সদস্য মেম্বার',
          },
          {
            id: 'rooms',
            labelBn: 'রুম ও সিট',
            labelEn: 'Rooms & Beds',
            to: `${appBase}/rooms${messQuery}`,
            matchPrefixes: ['/app/rooms'],
            icon: BedDouble,
            requiresMess: true,
            keywords: 'room bed seat রুম সিট',
          },
          {
            id: 'duty',
            labelBn: 'ডিউটি রোস্টার',
            labelEn: 'Duty Roster',
            to: `${appBase}/duty${messQuery}`,
            matchPrefixes: ['/app/duty'],
            icon: CalendarClock,
            requiresMess: true,
            keywords: 'duty roster turn বুকিং ডিউটি',
          },
          {
            id: 'inventory',
            labelBn: 'ইনভেন্টরি',
            labelEn: 'Inventory',
            to: `${appBase}/inventory${messQuery}`,
            matchPrefixes: ['/app/inventory'],
            icon: Package,
            requiresMess: true,
            keywords: 'inventory stock rice oil ইনভেন্টরি স্টক',
          },
          {
            id: 'settings',
            labelBn: 'সেটিংস',
            labelEn: 'Settings',
            to: `${appBase}/settings${messQuery}`,
            matchPrefixes: ['/app/settings', '/app/meal-settings', '/app/bazar-settings'],
            icon: Settings,
            keywords: 'settings theme language সেটিংস ভাষা ডার্ক',
          },
        ],
      },
      {
        id: 'community',
        labelBn: 'কমিউনিটি',
        labelEn: 'Community',
        items: [
          ...(!inDemo && isFeatureEnabled('feed')
            ? [
                {
                  id: 'feed',
                  labelBn: 'মেস ফিড',
                  labelEn: 'Feed',
                  to: `/app/feed${messQuery}`,
                  matchPrefixes: ['/app/feed'],
                  icon: Compass,
                  keywords: 'feed seat post community ফিড সিট পোস্ট',
                },
              ]
            : []),
          ...(isFeatureEnabled('chat')
            ? [
                {
                  id: 'chat',
                  labelBn: 'চ্যাট',
                  labelEn: 'Chat',
                  to: `${appBase}/chat${messQuery}`,
                  matchPrefixes: ['/app/chat'],
                  icon: MessageCircle,
                  requiresMess: true,
                  keywords: 'chat message group চ্যাট মেসেজ',
                },
              ]
            : []),
          ...(isFeatureEnabled('poll')
            ? [
                {
                  id: 'polls',
                  labelBn: 'ভোট',
                  labelEn: 'Polls',
                  to: `${appBase}/polls${messQuery}`,
                  matchPrefixes: ['/app/polls'],
                  icon: Vote,
                  requiresMess: true,
                  keywords: 'poll vote election ভোট নির্বাচন',
                },
              ]
            : []),
          {
            id: 'complaints',
            labelBn: 'অভিযোগ',
            labelEn: 'Complaints',
            to: `${appBase}/complaints${messQuery}`,
            matchPrefixes: ['/app/complaints'],
            icon: MessageSquareWarning,
            requiresMess: true,
            keywords: 'complaint issue repair অভিযোগ সমস্যা',
          },
          {
            id: 'notices',
            labelBn: 'নোটিশ',
            labelEn: 'Notices',
            to: `${appBase}/notices${messQuery}`,
            matchPrefixes: ['/app/notices'],
            icon: Megaphone,
            requiresMess: true,
            keywords: 'notice announcement নোটিশ ঘোষণা',
          },
        ],
      },
      {
        id: 'reports',
        labelBn: 'রিপোর্ট ও ইতিহাস',
        labelEn: 'Reports & History',
        items: [
          {
            id: 'report',
            labelBn: 'রিপোর্ট',
            labelEn: 'Report',
            to: `${appBase}/report${messQuery}`,
            matchPrefixes: ['/app/report'],
            icon: FileText,
            requiresMess: true,
            keywords: 'report pdf share রিপোর্ট পিডিএফ',
          },
          {
            id: 'comparison',
            labelBn: 'তুলনা',
            labelEn: 'Compare',
            to: `${appBase}/compare`,
            matchPrefixes: ['/app/compare', '/app/comparison'],
            icon: BarChart3,
            requiresMess: true,
            keywords: 'compare month analytics তুলনা',
          },
          {
            id: 'settle',
            labelBn: 'মিটমাট',
            labelEn: 'Settle Up',
            to: `${appBase}/settle`,
            matchPrefixes: ['/app/settle', '/app/settle-up'],
            icon: Scale,
            requiresMess: true,
            keywords: 'settle due balance মিটমাট বাকি',
          },
          {
            id: 'history',
            labelBn: 'পারফরম্যান্স ও ইতিহাস',
            labelEn: 'Performance & History',
            to: `${appBase}/my-history`,
            matchPrefixes: ['/app/my-history', '/app/history', '/app/archive'],
            icon: History,
            keywords: 'history performance past mess ইতিহাস পারফরম্যান্স',
          },
        ],
      },
    ],
    [appBase, inDemo, messQuery, isFeatureEnabled, selectedMess?.myRole, selectedMess?.myStatus]
  );

  const flatSearchItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const visible = groups.flatMap((g) =>
      g.items
        .filter((i) => !i.requiresMess || Boolean(selectedMess))
        .map((i) => ({ ...i, groupLabel: lang === 'en' ? g.labelEn : g.labelBn }))
    );
    if (!q) return visible.slice(0, 8);
    return visible.filter((item) =>
      `${item.labelBn} ${item.labelEn} ${item.keywords ?? ''} ${item.groupLabel}`
        .toLowerCase()
        .includes(q)
    );
  }, [groups, searchText, selectedMess, lang]);

  // Close popovers on outside click or Escape
  useEffect(() => {
    if (!switcherOpen && !menuOpen && !searchFocused) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (switcherRef.current && !switcherRef.current.contains(target)) setSwitcherOpen(false);
      if (menuRef.current && !menuRef.current.contains(target)) setMenuOpen(false);
      if (searchRef.current && !searchRef.current.contains(target)) setSearchFocused(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSwitcherOpen(false);
        setMenuOpen(false);
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [switcherOpen, menuOpen, searchFocused]);

  const isActiveItem = (item: SidebarItem) => {
    if (item.id === 'home') return normalizedPath === '/app' || normalizedPath === '/app/home';
    return item.matchPrefixes.some((p) => normalizedPath === p || normalizedPath.startsWith(`${p}/`));
  };

  const displayName =
    profile?.name ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    '';
  const displayEmail = profile?.email || user?.email || '';
  const photoURL = !avatarLoadError
    ? profile?.photoURL || user?.photoURL || undefined
    : undefined;
  const initialLetter = displayName.trim().slice(0, 1).toUpperCase() || 'M';
  const pageTitle = getPageTitle(path, bi);

  const locationParams = useMemo(
    () => new URLSearchParams(location.search),
    [location.search]
  );
  const currentFeedTab = locationParams.get('tab') || 'all';
  const currentFeedGuide = locationParams.get('guide') === '1';
  const currentFeedQuery = locationParams.get('q') || '';
  const currentReturnUrl = path.startsWith('/app/feed')
    ? `${path}${location.search}`
    : '/app/feed';

  const guestNavItems = useMemo(
    () => [
      {
        id: 'feed',
        label: bi('কমিউনিটি ফিড', 'Feed'),
        active:
          path.startsWith('/app/feed') &&
          !currentFeedGuide &&
          currentFeedTab !== 'seat' &&
          currentFeedTab !== 'looking',
        onClick: () => navigate('/app/feed'),
        icon: Rss,
      },
      {
        id: 'seats',
        label: bi('সিট খালি', 'Seats'),
        active: path.startsWith('/app/feed') && currentFeedTab === 'seat',
        onClick: () => navigate('/app/feed?tab=seat'),
        icon: Building2,
      },
      {
        id: 'looking',
        label: bi('সিট চাই', 'Looking'),
        active: path.startsWith('/app/feed') && currentFeedTab === 'looking',
        onClick: () => navigate('/app/feed?tab=looking'),
        icon: UserSearch,
      },
      {
        id: 'guide',
        label: bi('কীভাবে কাজ করে', 'How it works'),
        active: path.startsWith('/app/feed') && currentFeedGuide,
        onClick: () => navigate('/app/feed?guide=1'),
        icon: BookOpen,
      },
      {
        id: 'signin',
        label: bi('সাইন ইন', 'Sign in'),
        active: false,
        onClick: () =>
          navigate(`/login?next=${encodeURIComponent(currentReturnUrl)}`),
        icon: LogIn,
      },
    ],
    [bi, path, currentFeedGuide, currentFeedTab, navigate, currentReturnUrl]
  );

  const handleGuestSearchChange = (value: string) => {
    const nextParams = new URLSearchParams(location.search);
    nextParams.delete('guide');
    if (value.trim()) nextParams.set('q', value);
    else nextParams.delete('q');
    const qs = nextParams.toString();
    navigate(qs ? `/app/feed?${qs}` : '/app/feed', { replace: true });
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

  return (
    <div className="lg:flex lg:min-h-[calc(100dvh-var(--env-bar-height)-var(--demo-bar-height))] w-full bg-[#F7F8F5] dark:bg-[#0E1512] text-[#14201A] dark:text-[#EDF3EF]">
      {/* Unified Desktop Left Sidebar (hidden for logged-out guests — zero sidebar clutter) */}
      {!isGuest && (
      <aside
        aria-label={bi('সাইডবার মেনু', 'Sidebar navigation')}
        className="hidden lg:flex lg:flex-col w-[252px] xl:w-[264px] shrink-0 bg-white dark:bg-[#131F19] border-r border-[#E3E9E4] dark:border-[#24372D]"
      >
        <div className="sticky top-[calc(var(--env-bar-height)+var(--demo-bar-height))] flex flex-col h-[calc(100dvh-var(--env-bar-height)-var(--demo-bar-height))] overflow-hidden">
          {/* 1. Brand Logo */}
          <div className="h-16 px-4 border-b border-[#E3E9E4] dark:border-[#24372D] flex items-center shrink-0">
            <button
              type="button"
              onClick={() => navigate(isGuest ? '/app/feed' : `${appBase}${messQuery}`)}
              className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] rounded-xl cursor-pointer"
            >
              <BrandLogo size="sm" />
            </button>
          </div>

          {isGuest ? (
            <>
              {/* Guest Public-Only Sidebar Navigation */}
              <div className="flex-1 min-h-0 flex flex-col justify-between p-3 overflow-y-auto no-scrollbar">
                <nav aria-label={bi('পাবলিক মেনু', 'Public menu')} className="space-y-1">
                  <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wide text-[#5B6B62] dark:text-[#8DA297]">
                    {bi('এক্সপ্লোর করুন', 'Explore')}
                  </div>
                  {guestNavItems.map((gItem) => {
                    const Icon = gItem.icon;
                    return (
                      <button
                        key={gItem.id}
                        type="button"
                        onClick={gItem.onClick}
                        aria-current={gItem.active ? 'page' : undefined}
                        className={`w-full min-h-[42px] px-3 rounded-xl flex items-center gap-2.5 text-[13px] font-bold transition-colors cursor-pointer ${
                          gItem.active
                            ? 'bg-[#EAF4EE] dark:bg-[#0B3D2A] text-[#0B5D3B] dark:text-[#6EE7B7]'
                            : 'text-[#405248] dark:text-[#A7B8AE] hover:bg-[#F7F8F5] dark:hover:bg-[#1E2A23] hover:text-[#14201A] dark:hover:text-[#EDF3EF]'
                        }`}
                      >
                        <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={gItem.active ? 2.2 : 1.9} />
                        <span className="truncate">{gItem.label}</span>
                      </button>
                    );
                  })}
                </nav>

                {/* Guest Sidebar Account Card */}
                <div className="mt-4 rounded-2xl bg-[#F7F8F5] dark:bg-[#1B2B23] border border-[#E3E9E4] dark:border-[#24372D] p-3.5 space-y-2.5">
                  <p className="text-xs font-extrabold text-[#14201A] dark:text-[#EDF3EF] leading-snug">
                    {bi('সিট খুঁজছেন বা পোস্ট করবেন?', 'Looking for a seat or posting?')}
                  </p>
                  <p className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] leading-relaxed">
                    {bi(
                      'লাইক, মন্তব্য, সেভ ও সরাসরি মেস ম্যানেজারের সাথে কথা বলতে সাইন ইন করুন।',
                      'Sign in to react, comment, save posts, and message mess managers.'
                    )}
                  </p>
                  <div className="space-y-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/login?next=${encodeURIComponent(currentReturnUrl)}`)
                      }
                      className="w-full min-h-[40px] px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <LogIn className="w-3.5 h-3.5 shrink-0" />
                      <span>{bi('সাইন ইন করুন', 'Sign in')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/login?mode=signup&next=${encodeURIComponent(currentReturnUrl)}`)
                      }
                      className="w-full min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#131F19] hover:bg-[#FFF7ED] border border-[#F97316]/35 text-[#C2410C] dark:text-[#FDBA74] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <UserPlus className="w-3.5 h-3.5 shrink-0" />
                      <span>{bi('অ্যাকাউন্ট খুলুন', 'Create account')}</span>
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : authPending ? (
            <div className="flex-1 p-3 space-y-2.5 animate-pulse">
              <div className="h-12 rounded-xl bg-[#F2F4F2] dark:bg-[#1B2B23]" />
              <div className="h-8 rounded-lg bg-[#F7F8F5] dark:bg-[#17211C]" />
              <div className="h-8 rounded-lg bg-[#F7F8F5] dark:bg-[#17211C]" />
              <div className="h-8 rounded-lg bg-[#F7F8F5] dark:bg-[#17211C]" />
            </div>
          ) : (
            <>
              {/* 2. Mess Switcher (Active Mess + History-Only Past Messes) */}
              <div ref={switcherRef} className="relative px-3 pt-2 pb-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setSwitcherOpen((prev) => !prev)}
                  aria-expanded={switcherOpen}
                  className="w-full px-3 py-2 rounded-xl bg-[#F7F8F5] dark:bg-[#1B2B23] hover:bg-[#EAF4EE] dark:hover:bg-[#1C3A2C] border border-[#E3E9E4] dark:border-[#24372D] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    {messesLoading && !selectedMess ? (
                      <div className="space-y-1.5 py-0.5" aria-busy="true">
                        <div className="h-3.5 w-28 rounded bg-[#E3E9E4] dark:bg-[#24372D] animate-pulse" />
                        <div className="h-2.5 w-20 rounded bg-[#E3E9E4]/80 dark:bg-[#24372D]/70 animate-pulse" />
                      </div>
                    ) : (
                      <>
                        <div className="text-[13px] font-bold leading-snug text-[#14201A] dark:text-[#EDF3EF] truncate">
                          {selectedMess ? selectedMess.name : bi('কোনো সক্রিয় মেস নেই', 'No active mess')}
                        </div>
                        <div className="text-[11px] font-medium leading-snug py-0.5 text-[#5B6B62] dark:text-[#9CB0A5] truncate tabular-nums">
                          {selectedMess
                            ? `${getMembershipRoleLabel(
                                resolveEffectivePeriodRole(selectedMess.myRole, selectedMess.myIsHelper),
                                lang
                              )} · ${bi(`${activeMemberCount} জন`, `${activeMemberCount} members`)}`
                            : bi('মেস তৈরি বা আমন্ত্রণে যোগ দিন', 'Create or join via invite')}
                        </div>
                      </>
                    )}
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-[#5B6B62] shrink-0 transition-transform ${
                      switcherOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {switcherOpen && (
                  <div className="absolute left-3 right-3 top-full mt-1.5 rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft overflow-hidden z-50">
                    {selectedMess && (
                      <div className="p-2 border-b border-[#E3E9E4] dark:border-[#2A3830]">
                        <div className="px-2 pb-1 text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                          {bi('বর্তমান সক্রিয় মেস', 'Active mess')}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSwitcherOpen(false);
                            navigate(`/app${messQuery}`);
                          }}
                          className="w-full px-2.5 py-2 rounded-xl bg-[#EAF4EE] dark:bg-[#0B3D2A] text-left flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] truncate">
                            {selectedMess.name}
                          </span>
                          <span className="text-[11px] font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0">
                            {bi('সক্রিয়', 'Active')}
                          </span>
                        </button>
                      </div>
                    )}

                    <div className="p-2 max-h-56 overflow-y-auto no-scrollbar">
                      <div className="px-2 pb-1 text-[11px] font-semibold text-[#5B6B62] dark:text-[#9CB0A5]">
                        {bi('পূর্বের মেস (শুধু ইতিহাস)', 'Past messes (History only)')}
                      </div>
                      {pastMesses.length > 0 ? (
                        <div className="space-y-1">
                          {pastMesses.map((pm) => (
                            <button
                              key={pm.messId}
                              type="button"
                              onClick={() => {
                                setSwitcherOpen(false);
                                navigate(
                                  pm.periodId
                                    ? `/app/archive/${pm.messId}?period=${pm.periodId}`
                                    : `/app/archive/${pm.messId}`
                                );
                              }}
                              className="w-full px-2.5 py-2 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1E2A23] text-left flex items-center justify-between gap-2 cursor-pointer transition-colors"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-[#14201A] dark:text-[#EDF3EF] truncate">
                                  {pm.messName}
                                </div>
                                <div className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums">
                                  {bi('শুধু ইতিহাস', 'History only')}
                                  {pm.count > 1 ? ` · ${bi(`${pm.count} মেয়াদ`, `${pm.count} stays`)}` : ''}
                                </div>
                              </div>
                              <ChevronRight className="w-3.5 h-3.5 text-[#5B6B62] shrink-0" />
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="px-2 py-2 text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                          {bi('কোনো পূর্বের মেস নেই', 'No past messes')}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Grouped Nav (compact fit + non-overlapping scroll-more strip above footer) */}
              <div className="flex-1 min-h-0 flex flex-col">
                <div className="relative flex-1 min-h-0 flex flex-col">
                  <nav
                    ref={navRef}
                    className="flex-1 min-h-0 overflow-y-auto no-scrollbar overscroll-contain px-2.5 pt-1 pb-2 space-y-2"
                  >
                    {groups.map((group) => {
                      const visibleItems = group.items.filter(
                        (item) => !item.requiresMess || Boolean(selectedMess)
                      );
                      if (visibleItems.length === 0) return null;
                      return (
                        <div key={group.id} className="space-y-0.5">
                          <div className="px-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#5B6B62] dark:text-[#8DA297] leading-tight">
                            {lang === 'en' ? group.labelEn : group.labelBn}
                          </div>
                          {visibleItems.map((item) => {
                            const Icon = item.icon;
                            const active = isActiveItem(item);
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => navigate(item.to)}
                                aria-current={active ? 'page' : undefined}
                                className={`w-full min-h-[30px] px-2.5 py-0.5 rounded-lg flex items-center gap-2.5 text-[12.5px] leading-snug font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                  active
                                    ? 'bg-[#EAF4EE] dark:bg-[#0B3D2A] text-[#0B5D3B] dark:text-[#6EE7B7]'
                                    : 'text-[#5B6B62] dark:text-[#A7B8AE] hover:bg-[#F7F8F5] dark:hover:bg-[#1E2A23] hover:text-[#14201A] dark:hover:text-[#EDF3EF]'
                                }`}
                              >
                                <Icon className="w-[16px] h-[16px] shrink-0" strokeWidth={active ? 2.2 : 1.85} />
                                <span className="truncate">{lang === 'en' ? item.labelEn : item.labelBn}</span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </nav>
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-0 bottom-0 h-4 bg-gradient-to-t from-white dark:from-[#131F19] to-transparent transition-opacity ${
                      canScrollMore ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                </div>
                {canScrollMore && (
                  <div className="shrink-0 px-3 py-1 bg-white dark:bg-[#131F19] border-t border-[#E3E9E4]/70 dark:border-[#24372D] flex justify-center">
                    <button
                      type="button"
                      onClick={() => navRef.current?.scrollBy({ top: 180, behavior: 'smooth' })}
                      aria-label={bi('নিচে আরও মেনু দেখুন', 'Scroll down for more menu items')}
                      className="inline-flex items-center gap-1 rounded-full bg-[#F7F8F5] dark:bg-[#1E2A23] border border-[#E3E9E4] dark:border-[#2A3830] px-2.5 py-0.5 text-[10px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:bg-[#EAF4EE] cursor-pointer whitespace-nowrap"
                    >
                      <ChevronDown className="w-3 h-3" />
                      <span>{bi('আরও নিচে', 'More')}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* 4. User Card at Bottom */}
              <div className="relative z-10 p-2.5 bg-white dark:bg-[#131F19] border-t border-[#E3E9E4] dark:border-[#24372D] shadow-[0_-4px_14px_rgba(11,93,59,0.06)] shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    navigate(selectedMess ? `${appBase}/my` : `${appBase}/settings`)
                  }
                  className="w-full p-2 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1E2A23] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                >
                  {photoURL ? (
                    <img
                      src={photoURL}
                      alt={displayName}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarLoadError(true)}
                      className="w-9 h-9 rounded-full object-cover border border-[#E3E9E4] dark:border-[#2A3830] shrink-0"
                    />
                  ) : (
                    <span className="w-9 h-9 rounded-full bg-[#0B5D3B] text-white font-bold text-sm flex items-center justify-center shrink-0">
                      {initialLetter}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-bold text-[#14201A] dark:text-[#EDF3EF] truncate">
                      {displayName}
                    </div>
                    <div className="text-[11px] font-medium text-[#5B6B62] dark:text-[#9CB0A5] truncate">
                      {displayEmail || bi('প্রোফাইল ও সেটিংস', 'Profile & settings')}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
                </button>
              </div>
            </>
          )}
        </div>
      </aside>
      )}

      {/* Right Workspace Column: Unified Desktop Header + Main Content */}
      <div className="flex-1 min-w-0 w-full flex flex-col">
        {/* Unified Desktop Top Header */}
        <header
          className={`hidden lg:flex sticky top-[calc(var(--env-bar-height)+var(--demo-bar-height))] z-40 h-16 backdrop-blur-xl border-b items-center ${
            isGuest
              ? 'bg-white/72 dark:bg-[#131F19]/72 border-white/75 dark:border-white/10 shadow-[0_2px_18px_rgba(11,93,59,0.05)]'
              : 'bg-white/95 dark:bg-[#131F19]/95 border-[#E3E9E4] dark:border-[#24372D]'
          }`}
        >
          <div className="w-full max-w-[1280px] mx-auto px-6 xl:px-8 flex items-center justify-between gap-6">
            {/* Left: Guest Brand Logo OR Authenticated Page Title + Mess Context */}
            {isGuest ? (
              <button
                type="button"
                onClick={() => navigate('/app/feed')}
                className="flex items-center gap-2 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] rounded-xl"
              >
                <BrandLogo size="sm" />
              </button>
            ) : (
              <div className="min-w-0 shrink-0 max-w-[320px]">
                <div className="text-[16px] font-bold text-[#14201A] dark:text-[#EDF3EF] leading-snug truncate">
                  {pageTitle}
                </div>
                {selectedMess && (
                  <div className="text-[11.5px] font-medium leading-snug py-0.5 text-[#5B6B62] dark:text-[#9CB0A5] truncate">
                    {selectedMess.name}
                    {selectedMess.area ? ` · ${selectedMess.area}` : ''}
                  </div>
                )}
              </div>
            )}

            {isGuest ? (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => navigate('/app/feed?tab=seat')}
                  className="min-h-[40px] px-3 rounded-xl text-sm font-semibold text-[#405248] dark:text-[#B9C8BF] hover:bg-white/70 dark:hover:bg-[#173025] hover:text-[#0B5D3B] whitespace-nowrap cursor-pointer transition-colors"
                >
                  {bi('সিট খালি', 'Seats')}
                </button>
                <a
                  href="#features"
                  className="min-h-[40px] px-3 rounded-xl text-sm font-semibold text-[#405248] dark:text-[#B9C8BF] hover:bg-white/70 dark:hover:bg-[#173025] hover:text-[#0B5D3B] inline-flex items-center whitespace-nowrap transition-colors"
                >
                  {bi('ফিচারসমূহ', 'Features')}
                </a>
                <button
                  type="button"
                  onClick={() => navigate('/app/feed?tab=looking')}
                  className="min-h-[40px] px-3 rounded-xl text-sm font-semibold text-[#405248] dark:text-[#B9C8BF] hover:bg-white/70 dark:hover:bg-[#173025] hover:text-[#0B5D3B] whitespace-nowrap cursor-pointer transition-colors"
                >
                  {bi('সিট চাই', 'Looking')}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/areas')}
                  className="min-h-[40px] px-3 rounded-xl text-sm font-semibold text-[#405248] dark:text-[#B9C8BF] hover:bg-white/70 dark:hover:bg-[#173025] hover:text-[#0B5D3B] whitespace-nowrap cursor-pointer transition-colors"
                >
                  {bi('এলাকা', 'Areas')}
                </button>
                <button
                  type="button"
                  onClick={() => void setLanguage(lang === 'en' ? 'bn' : 'en')}
                  className="min-h-[40px] px-3 rounded-xl border border-white/80 dark:border-white/15 bg-white/70 dark:bg-[#1E2A23]/70 text-xs font-bold text-[#14201A] dark:text-[#EDF3EF] whitespace-nowrap cursor-pointer"
                >
                  {lang === 'en' ? 'বাংলা' : 'EN'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    navigate(`/login?next=${encodeURIComponent(currentReturnUrl)}`)
                  }
                  className="min-h-[40px] px-3.5 rounded-xl border border-[#0B5D3B]/30 bg-white/85 dark:bg-[#173025]/85 text-[#0B5D3B] dark:text-[#6EE7B7] text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                >
                  <LogIn className="w-4 h-4 shrink-0" />
                  <span>{bi('সাইন ইন', 'Sign in')}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    navigate(`/login?mode=signup&next=${encodeURIComponent(currentReturnUrl)}`)
                  }
                  className="min-h-[40px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap shadow-[0_4px_14px_rgba(11,93,59,0.22)] cursor-pointer transition-colors"
                >
                  <UserPlus className="w-4 h-4 shrink-0" />
                  <span>{bi('অ্যাকাউন্ট খুলুন', 'Sign up')}</span>
                </button>
              </div>
            ) : authPending ? (
              <div className="flex-1 flex items-center justify-end gap-2">
                <div className="h-9 w-28 rounded-xl bg-[#F2F4F2] dark:bg-[#1E2A23] animate-pulse" />
              </div>
            ) : (
              <>
                {/* Center: Working Quick Search */}
                <div ref={searchRef} className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-[#5B6B62] dark:text-[#9CB0A5] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    role="searchbox"
                    value={searchText}
                    onFocus={() => setSearchFocused(true)}
                    onChange={(e) => {
                      setSearchText(e.target.value);
                      setSearchFocused(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && flatSearchItems.length > 0) {
                        navigate(flatSearchItems[0].to);
                        setSearchText('');
                        setSearchFocused(false);
                      }
                    }}
                    placeholder={bi('পেজ বা ফিচার খুঁজুন…', 'Search pages or tools…')}
                    aria-label={bi('পেজ বা ফিচার খুঁজুন', 'Search pages or tools')}
                    className="w-full h-10 pl-10 pr-8 rounded-xl bg-[#F7F8F5] dark:bg-[#1E2A23] border border-[#E3E9E4] dark:border-[#2A3830] text-sm text-[#14201A] dark:text-[#EDF3EF] placeholder:text-[#5B6B62]/80 focus:outline-none focus:border-[#0B5D3B] focus:bg-white dark:focus:bg-[#17211C] transition-colors"
                  />
                  {searchText && (
                    <button
                      type="button"
                      onClick={() => setSearchText('')}
                      aria-label={bi('মুছুন', 'Clear')}
                      className="w-6 h-6 rounded-full hover:bg-[#E3E9E4] dark:hover:bg-[#2A3830] text-[#5B6B62] flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {searchFocused && (
                    <div className="absolute left-0 right-0 top-full mt-1.5 rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft overflow-hidden z-50 p-1.5 max-h-80 overflow-y-auto no-scrollbar">
                      {flatSearchItems.length > 0 ? (
                        flatSearchItems.map((item) => {
                          const Icon = item.icon;
                          return (
                            <button
                              key={`${item.id}-${item.to}`}
                              type="button"
                              onClick={() => {
                                navigate(item.to);
                                setSearchText('');
                                setSearchFocused(false);
                              }}
                              className="w-full px-3 py-2 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1E2A23] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                            >
                              <span className="flex items-center gap-2.5 min-w-0">
                                <Icon className="w-4 h-4 text-[#0B5D3B] dark:text-[#2FA36B] shrink-0" />
                                <span className="text-sm font-semibold text-[#14201A] dark:text-[#EDF3EF] truncate">
                                  {lang === 'en' ? item.labelEn : item.labelBn}
                                </span>
                              </span>
                              <span className="text-[11px] font-medium text-[#5B6B62] dark:text-[#9CB0A5] whitespace-nowrap shrink-0">
                                {item.groupLabel}
                              </span>
                            </button>
                          );
                        })
                      ) : (
                        <div className="px-3 py-4 text-center text-xs font-medium text-[#5B6B62] dark:text-[#9CB0A5]">
                          {bi('কোনো মিল পাওয়া যায়নি', 'No matching page found')}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Right: Pending Sync, Notice, Notifications, Profile Menu */}
                <div className="flex items-center gap-2 shrink-0">
                  {!inDemo && pendingCount > 0 && (
                    <span
                      title={bi(
                        `${pendingCount}টি এন্ট্রি sync বাকি`,
                        `${pendingCount} entries pending sync`
                      )}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#FFF7ED] border border-[#F97316]/30 text-[#C2410C] px-2.5 py-1.5 text-xs font-bold tabular-nums whitespace-nowrap shrink-0"
                    >
                      <CloudUpload className={`w-3.5 h-3.5 ${syncing ? 'animate-pulse' : ''}`} />
                      <span>{pendingCount}</span>
                    </span>
                  )}

                  {selectedMess && (
                    <button
                      type="button"
                      onClick={() => navigate(`${appBase}/notices${messQuery}`)}
                      title={bi('নোটিশ বোর্ড', 'Notice board')}
                      aria-label={bi('নোটিশ বোর্ড', 'Notice board')}
                      className="w-10 h-10 rounded-xl border border-[#E3E9E4] dark:border-[#2A3830] hover:bg-[#EAF4EE] dark:hover:bg-[#0B3D2A] text-[#5B6B62] hover:text-[#0B5D3B] dark:text-[#A7B8AE] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                    >
                      <Megaphone className="w-4.5 h-4.5" />
                    </button>
                  )}

                  {!inDemo && <NotificationBell />}

                  {/* Profile Avatar Dropdown */}
                  <div ref={menuRef} className="relative">
                    <button
                      type="button"
                      aria-label={bi('প্রোফাইল মেনু', 'Profile menu')}
                      aria-expanded={menuOpen}
                      aria-haspopup="menu"
                      onClick={() => setMenuOpen((prev) => !prev)}
                      className="min-h-[40px] pl-1 pr-2.5 rounded-full hover:bg-[#F7F8F5] dark:hover:bg-[#1E2A23] flex items-center gap-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B]"
                    >
                      {photoURL ? (
                        <img
                          src={photoURL}
                          alt={displayName}
                          referrerPolicy="no-referrer"
                          onError={() => setAvatarLoadError(true)}
                          className="w-8 h-8 rounded-full object-cover border border-[#E3E9E4] dark:border-[#2A3830] shrink-0"
                        />
                      ) : (
                        <span className="w-8 h-8 rounded-full bg-[#0B5D3B] text-white font-bold text-xs flex items-center justify-center shrink-0">
                          {initialLetter}
                        </span>
                      )}
                      <ChevronDown className="w-3.5 h-3.5 text-[#5B6B62] shrink-0" />
                    </button>

                    {menuOpen && (
                      <div
                        role="menu"
                        className="absolute right-0 mt-2 w-72 rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-soft overflow-hidden z-50"
                      >
                        <div className="px-4 py-3.5 bg-[#F7F8F5] dark:bg-[#1E2A23] border-b border-[#E3E9E4] dark:border-[#2A3830]">
                          <div className="text-sm font-bold text-[#14201A] dark:text-[#EDF3EF] truncate">
                            {displayName}
                          </div>
                          {displayEmail && (
                            <div className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] truncate mt-0.5">
                              {displayEmail}
                            </div>
                          )}
                          {selectedMess && (
                            <div className="mt-2 pt-2 border-t border-[#E3E9E4] dark:border-[#2A3830] flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] truncate">
                                {selectedMess.name}
                              </span>
                              <span className="text-[#5B6B62] dark:text-[#9CB0A5] whitespace-nowrap shrink-0">
                                {getMembershipRoleLabel(
                                  resolveEffectivePeriodRole(
                                    selectedMess.myRole,
                                    selectedMess.myIsHelper
                                  ),
                                  lang
                                )}
                              </span>
                            </div>
                          )}
                          {selectedMess?.myJoinDate && (
                            <div className="mt-1 text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums">
                              {bi('যোগদান:', 'Joined:')} {formatDisplayDate(selectedMess.myJoinDate, lang)}
                            </div>
                          )}
                        </div>

                        <div className="p-1.5 space-y-0.5">
                          {selectedMess && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setMenuOpen(false);
                                navigate(`${appBase}/my`);
                              }}
                              className="w-full min-h-[40px] px-3 rounded-xl text-left text-sm font-semibold text-[#14201A] dark:text-[#EDF3EF] hover:bg-[#EAF4EE] dark:hover:bg-[#0B3D2A] hover:text-[#0B5D3B] flex items-center gap-2.5 transition-colors cursor-pointer"
                            >
                              <User className="w-4 h-4 shrink-0 text-[#0B5D3B] dark:text-[#2FA36B]" />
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
                            className="w-full min-h-[40px] px-3 rounded-xl text-left text-sm font-semibold text-[#14201A] dark:text-[#EDF3EF] hover:bg-[#EAF4EE] dark:hover:bg-[#0B3D2A] hover:text-[#0B5D3B] flex items-center gap-2.5 transition-colors cursor-pointer"
                          >
                            <Settings className="w-4 h-4 shrink-0 text-[#0B5D3B] dark:text-[#2FA36B]" />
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
                              className="w-full min-h-[40px] px-3 rounded-xl text-left text-sm font-semibold text-[#14201A] dark:text-[#EDF3EF] hover:bg-[#EAF4EE] dark:hover:bg-[#0B3D2A] hover:text-[#0B5D3B] flex items-center gap-2.5 transition-colors cursor-pointer"
                            >
                              <KeyRound className="w-4 h-4 shrink-0 text-[#0B5D3B] dark:text-[#2FA36B]" />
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
                            className="w-full min-h-[40px] px-3 rounded-xl text-left text-sm font-semibold text-[#DC2626] hover:bg-[#FEF2F2] flex items-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60"
                          >
                            <LogOut className="w-4 h-4 shrink-0" />
                            <span>{inDemo ? bi('ডেমো থেকে বের হোন', 'Exit Demo') : bi('লগআউট', 'Log out')}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </header>

        {/* Main Page Area */}
        <div className="flex-1 min-w-0 w-full">{children}</div>

        {/* Footer Credit (excluded on payment/deposit/settle/chat screens and guest /app/feed which renders GuestFullFooter) */}
        {!isPaymentOrExcludedFooterRoute(path) && !(isGuest && path.startsWith('/app/feed')) && (
          <DevelopedByXadik
            mobileBottomNavOffset={hasMobileBottomNavRoute(path)}
            className="shrink-0"
          />
        )}
      </div>

      {/* Shared Modals for Desktop Top Bar */}
      <PasswordModal open={passwordModalOpen} onClose={() => setPasswordModalOpen(false)} />
      <LogoutPendingModal
        open={logoutWarnOpen}
        pendingCount={pendingCount}
        loggingOut={loggingOut}
        onStay={() => setLogoutWarnOpen(false)}
        onConfirmLogout={() => void executeLogout()}
      />
    </div>
  );
};
