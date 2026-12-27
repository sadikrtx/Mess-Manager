import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpCircle,
  BadgeCheck,
  BarChart3,
  Bell,
  Building2,
  ChevronDown,
  CloudOff,
  DatabaseBackup,
  DoorOpen,
  FileClock,
  Headphones,
  KeyRound,
  Languages,
  LayoutDashboard,
  LogOut,
  MapPin,
  Megaphone,
  Menu,
  Moon,
  MoreHorizontal,
  PenSquare,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Star,
  Sun,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { AdminAccountModal } from './AdminAccountModal';
import { DevelopedByXadik } from '../DevelopedByXadik';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { bi } from '../../lib/i18n';
import {
  APP_VERSION,
  getAdminRoleLabel,
  maskEmailForDisplay,
  type PlatformAdminRole,
} from '../../lib/adminConfig';
import {
  canRoleAccessTab,
  DEFAULT_PERMISSION_MATRIX,
  type PermissionMatrix,
} from '../../lib/adminSecurityEngine';
import {
  fetchAllAdminUsersAndMesses,
  hasValidAdminSession,
  touchAdminSession,
  type AdminMessSummary,
  type AdminUserSummary,
} from '../../lib/adminService';
import { formatMessShortId, normalizeCanonicalArea } from '../../lib/areaDiscoveryEngine';

export type AdminTabId =
  | 'dashboard'
  | 'analytics'
  | 'messes'
  | 'users'
  | 'verification'
  | 'support'
  | 'feed-studio'
  | 'to-let'
  | 'broadcasts'
  | 'promos'
  | 'growth'
  | 'referrals'
  | 'areas'
  | 'system'
  | 'audit'
  | 'backup'
  | 'feature-flags'
  | 'staff'
  | 'app-update'
  | 'settings';

export type AdminNavGroupId =
  | 'overview'
  | 'people'
  | 'content'
  | 'growth'
  | 'system';

export interface AdminNavItem {
  id: AdminTabId;
  group: AdminNavGroupId;
  labelBn: string;
  labelEn: string;
  shortLabelBn: string;
  shortLabelEn: string;
  icon: React.ComponentType<{ className?: string }>;
  requiresSuperAdmin?: boolean;
}

export interface AdminNavGroup {
  id: AdminNavGroupId;
  titleBn: string;
  titleEn: string;
  items: AdminNavItem[];
}

export interface AdminAlertSummary {
  openReports: number;
  atRiskMesses: number;
  inactiveMesses: number;
  pendingVerification: number;
}

export const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
  // OVERVIEW
  {
    id: 'dashboard',
    group: 'overview',
    labelBn: 'ড্যাশবোর্ড',
    labelEn: 'Dashboard',
    shortLabelBn: 'ড্যাশবোর্ড',
    shortLabelEn: 'Home',
    icon: LayoutDashboard,
  },
  {
    id: 'analytics',
    group: 'overview',
    labelBn: 'অ্যানালিটিক্স',
    labelEn: 'Analytics',
    shortLabelBn: 'অ্যানালিটিক্স',
    shortLabelEn: 'Analytics',
    icon: BarChart3,
  },
  // PEOPLE & MESSES
  {
    id: 'messes',
    group: 'people',
    labelBn: 'মেসসমূহ',
    labelEn: 'Messes',
    shortLabelBn: 'মেস',
    shortLabelEn: 'Messes',
    icon: Building2,
  },
  {
    id: 'users',
    group: 'people',
    labelBn: 'ইউজার',
    labelEn: 'Users',
    shortLabelBn: 'ইউজার',
    shortLabelEn: 'Users',
    icon: Users,
  },
  {
    id: 'verification',
    group: 'people',
    labelBn: 'ভেরিফিকেশন',
    labelEn: 'Verification',
    shortLabelBn: 'ভেরিফাই',
    shortLabelEn: 'Verify',
    icon: BadgeCheck,
  },
  {
    id: 'support',
    group: 'people',
    labelBn: 'সাপোর্ট',
    labelEn: 'Support',
    shortLabelBn: 'সাপোর্ট',
    shortLabelEn: 'Support',
    icon: Headphones,
  },
  // CONTENT
  {
    id: 'feed-studio',
    group: 'content',
    labelBn: 'ফিড স্টুডিও',
    labelEn: 'Feed Studio',
    shortLabelBn: 'ফিড',
    shortLabelEn: 'Feed',
    icon: PenSquare,
  },
  {
    id: 'to-let',
    group: 'content',
    labelBn: 'মডারেশন',
    labelEn: 'Moderation',
    shortLabelBn: 'মডারেশন',
    shortLabelEn: 'Moderation',
    icon: DoorOpen,
  },
  {
    id: 'broadcasts',
    group: 'content',
    labelBn: 'ঘোষণা',
    labelEn: 'Broadcast',
    shortLabelBn: 'ঘোষণা',
    shortLabelEn: 'Broadcast',
    icon: Megaphone,
  },
  {
    id: 'promos',
    group: 'content',
    labelBn: 'ক্রস-প্রোমো',
    labelEn: 'Cross-Promo',
    shortLabelBn: 'প্রোমো',
    shortLabelEn: 'Ads',
    icon: ShoppingBag,
  },
  // GROWTH
  {
    id: 'growth',
    group: 'growth',
    labelBn: 'গ্রোথ ও SEO',
    labelEn: 'Growth & SEO',
    shortLabelBn: 'গ্রোথ',
    shortLabelEn: 'SEO',
    icon: TrendingUp,
  },
  {
    id: 'referrals',
    group: 'growth',
    labelBn: 'রেফারেল',
    labelEn: 'Referrals',
    shortLabelBn: 'রেফারেল',
    shortLabelEn: 'Referrals',
    icon: Share2,
  },
  {
    id: 'areas',
    group: 'growth',
    labelBn: 'এলাকা',
    labelEn: 'Areas',
    shortLabelBn: 'এলাকা',
    shortLabelEn: 'Areas',
    icon: MapPin,
  },
  // SYSTEM
  {
    id: 'system',
    group: 'system',
    labelBn: 'হেলথ',
    labelEn: 'Health',
    shortLabelBn: 'হেলথ',
    shortLabelEn: 'Health',
    icon: Activity,
  },
  {
    id: 'audit',
    group: 'system',
    labelBn: 'অডিট লগ',
    labelEn: 'Audit',
    shortLabelBn: 'অডিট',
    shortLabelEn: 'Audit',
    icon: FileClock,
  },
  {
    id: 'backup',
    group: 'system',
    labelBn: 'ব্যাকআপ',
    labelEn: 'Backup',
    shortLabelBn: 'ব্যাকআপ',
    shortLabelEn: 'Backup',
    icon: DatabaseBackup,
  },
  {
    id: 'feature-flags',
    group: 'system',
    labelBn: 'ফিচার ফ্ল্যাগ',
    labelEn: 'Feature Flags',
    shortLabelBn: 'ফ্ল্যাগ',
    shortLabelEn: 'Flags',
    icon: SlidersHorizontal,
  },
  {
    id: 'staff',
    group: 'system',
    labelBn: 'স্টাফ ও নিরাপত্তা',
    labelEn: 'Staff & Security',
    shortLabelBn: 'স্টাফ',
    shortLabelEn: 'Staff',
    icon: ShieldCheck,
    requiresSuperAdmin: true,
  },
  {
    id: 'app-update',
    group: 'system',
    labelBn: 'অ্যাপ আপডেট',
    labelEn: 'App Update',
    shortLabelBn: 'আপডেট',
    shortLabelEn: 'Update',
    icon: ArrowUpCircle,
  },
  {
    id: 'settings',
    group: 'system',
    labelBn: 'সেটিংস',
    labelEn: 'Settings',
    shortLabelBn: 'সেটিংস',
    shortLabelEn: 'Settings',
    icon: Settings,
  },
];

const GROUP_META: readonly { id: AdminNavGroupId; titleBn: string; titleEn: string }[] = [
  { id: 'overview', titleBn: 'ওভারভিউ', titleEn: 'OVERVIEW' },
  { id: 'people', titleBn: 'পিপল ও মেস', titleEn: 'PEOPLE & MESSES' },
  { id: 'content', titleBn: 'কনটেন্ট', titleEn: 'CONTENT' },
  { id: 'growth', titleBn: 'গ্রোথ', titleEn: 'GROWTH' },
  { id: 'system', titleBn: 'সিস্টেম', titleEn: 'SYSTEM' },
];

const PINNED_STORAGE_KEY = 'mm_admin_pinned_tabs';
const DEFAULT_PINNED_TABS: AdminTabId[] = ['messes', 'feed-studio'];

function readPinnedTabs(): AdminTabId[] {
  try {
    const raw = localStorage.getItem(PINNED_STORAGE_KEY);
    if (!raw) return DEFAULT_PINNED_TABS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_PINNED_TABS;
    const validIds = new Set(ADMIN_NAV_ITEMS.map((i) => i.id));
    const filtered = parsed.filter(
      (id): id is AdminTabId =>
        typeof id === 'string' &&
        id !== 'dashboard' &&
        validIds.has(id as AdminTabId)
    );
    return filtered.length > 0 ? filtered.slice(0, 6) : DEFAULT_PINNED_TABS;
  } catch {
    return DEFAULT_PINNED_TABS;
  }
}

interface SearchIndexData {
  loaded: boolean;
  loading: boolean;
  messes: AdminMessSummary[];
  users: AdminUserSummary[];
  posts: Array<{ id: string; messId: string; area: string; seatsRemaining: number }>;
}

interface AdminLayoutProps {
  uid: string;
  adminEmail: string;
  adminRole: PlatformAdminRole;
  activeTab: AdminTabId;
  permissionMatrix?: PermissionMatrix;
  alerts?: AdminAlertSummary;
  onSelectTab: (tab: AdminTabId) => void;
  onOpenMess?: (messId: string) => void;
  onOpenUser?: (uid: string) => void;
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
  alerts,
  onSelectTab,
  onOpenMess,
  onOpenUser,
  onLogout,
  onIdleTimeout,
  children,
}) => {
  const { resolvedTheme, setTheme, lang, setLanguage } = usePreferences();
  const bn = lang !== 'en';
  const online = useOnlineStatus();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  const [pinnedTabs, setPinnedTabs] = useState<AdminTabId[]>(readPinnedTabs);

  // Global search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchIndex, setSearchIndex] = useState<SearchIndexData>({
    loaded: false,
    loading: false,
    messes: [],
    users: [],
    posts: [],
  });

  const searchRef = useRef<HTMLDivElement | null>(null);
  const avatarMenuRef = useRef<HTMLDivElement | null>(null);
  const notifRef = useRef<HTMLDivElement | null>(null);
  const lastTouchRef = useRef(0);

  // Keep admin session alive during interaction; trigger idle timeout cleanly
  useEffect(() => {
    const onActivity = () => {
      const now = Date.now();
      if (now - lastTouchRef.current < 30_000) return;
      lastTouchRef.current = now;
      if (!hasValidAdminSession(uid)) {
        onIdleTimeout();
        return;
      }
      touchAdminSession(uid);
    };

    const events: (keyof WindowEventMap)[] = [
      'pointerdown',
      'keydown',
      'scroll',
      'focus',
    ];
    events.forEach((ev) => window.addEventListener(ev, onActivity, { passive: true }));

    const interval = window.setInterval(() => {
      if (!hasValidAdminSession(uid)) {
        onIdleTimeout();
      }
    }, 60_000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, onActivity));
      window.clearInterval(interval);
    };
  }, [uid, onIdleTimeout]);

  // Close popovers on outside click / Escape
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchRef.current && !searchRef.current.contains(target)) {
        setSearchOpen(false);
      }
      if (avatarMenuRef.current && !avatarMenuRef.current.contains(target)) {
        setAvatarMenuOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setAvatarMenuOpen(false);
        setNotifOpen(false);
        setMobileSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Load global search index lazily on first focus/type
  const ensureSearchIndex = async () => {
    if (searchIndex.loaded || searchIndex.loading) return;
    setSearchIndex((prev) => ({ ...prev, loading: true }));
    try {
      const data = await fetchAllAdminUsersAndMesses();
      setSearchIndex({
        loaded: true,
        loading: false,
        messes: data.messes,
        users: data.users,
        posts: data.publishedPosts.map((p) => ({
          id: p.id,
          messId: p.messId,
          area: normalizeCanonicalArea(p.area),
          seatsRemaining: p.seatsRemaining,
        })),
      });
    } catch {
      setSearchIndex((prev) => ({ ...prev, loading: false }));
    }
  };

  const visibleItems = useMemo(
    () =>
      ADMIN_NAV_ITEMS.filter((item) =>
        canRoleAccessTab(adminRole, item.id, permissionMatrix)
      ),
    [adminRole, permissionMatrix]
  );

  const visibleItemMap = useMemo(() => {
    const map = new Map<AdminTabId, AdminNavItem>();
    visibleItems.forEach((item) => map.set(item.id, item));
    return map;
  }, [visibleItems]);

  const groups: AdminNavGroup[] = useMemo(() => {
    return GROUP_META.map((g) => ({
      ...g,
      items: visibleItems.filter((item) => item.group === g.id),
    })).filter((g) => g.items.length > 0);
  }, [visibleItems]);

  const pinnedItems = useMemo(
    () =>
      pinnedTabs
        .filter((id) => id !== 'dashboard')
        .map((id) => visibleItemMap.get(id))
        .filter((item): item is AdminNavItem => Boolean(item)),
    [pinnedTabs, visibleItemMap]
  );

  const togglePin = (tabId: AdminTabId, e: React.MouseEvent) => {
    e.stopPropagation();
    if (tabId === 'dashboard') return;
    setPinnedTabs((prev) => {
      const cleaned = prev.filter((id) => id !== 'dashboard');
      const exists = cleaned.includes(tabId);
      const next = exists
        ? cleaned.filter((id) => id !== tabId)
        : [...cleaned.slice(-5), tabId];
      try {
        localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const activeItem =
    visibleItemMap.get(activeTab) ??
    ADMIN_NAV_ITEMS.find((i) => i.id === activeTab) ??
    ADMIN_NAV_ITEMS[0];

  const handleNav = (id: AdminTabId) => {
    onSelectTab(id);
    setDrawerOpen(false);
    setSearchOpen(false);
    setMobileSearchOpen(false);
  };

  // Search filtering
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !searchIndex.loaded) {
      return { messes: [], users: [], posts: [] };
    }
    const messes = searchIndex.messes
      .filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.id.toLowerCase().includes(q) ||
          formatMessShortId(m.id).toLowerCase().includes(q) ||
          normalizeCanonicalArea(m.area).toLowerCase().includes(q)
      )
      .slice(0, 5);
    const users = searchIndex.users
      .filter(
        (u) =>
          (u.name || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q) ||
          u.uid.toLowerCase().includes(q)
      )
      .slice(0, 5);
    const messNameMap = new Map(searchIndex.messes.map((m) => [m.id, m.name]));
    const posts = searchIndex.posts
      .filter((p) => {
        const mn = (messNameMap.get(p.messId) || '').toLowerCase();
        return (
          p.id.toLowerCase().includes(q) ||
          p.area.toLowerCase().includes(q) ||
          mn.includes(q)
        );
      })
      .slice(0, 4)
      .map((p) => ({
        ...p,
        messName: messNameMap.get(p.messId) || formatMessShortId(p.messId),
      }));
    return { messes, users, posts };
  }, [searchQuery, searchIndex]);

  const hasSearchResults =
    searchResults.messes.length > 0 ||
    searchResults.users.length > 0 ||
    searchResults.posts.length > 0;

  // Alerts aggregation for header bell
  const openReports = alerts?.openReports ?? 0;
  const riskTotal = (alerts?.atRiskMesses ?? 0) + (alerts?.inactiveMesses ?? 0);
  const pendingVerif = alerts?.pendingVerification ?? 0;
  const totalAlerts = openReports + (riskTotal > 0 ? 1 : 0) + (pendingVerif > 0 ? 1 : 0);

  const initials = (adminEmail.trim()[0] || 'A').toUpperCase();
  const roleLabel = getAdminRoleLabel(adminRole, lang);

  // Mobile bottom nav: Dashboard / Messes / Feed / More
  const mobileBottomItems: Array<{
    id: AdminTabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'dashboard',
      label: bi(lang, 'ড্যাশবোর্ড', 'Dashboard'),
      icon: LayoutDashboard,
    },
    {
      id: 'messes',
      label: bi(lang, 'মেস', 'Messes'),
      icon: Building2,
    },
    {
      id: 'feed-studio',
      label: bi(lang, 'ফিড', 'Feed'),
      icon: PenSquare,
    },
  ];
  const isMoreActive = !mobileBottomItems.some((item) => item.id === activeTab);

  const renderSearchDropdown = () => {
    if (!searchOpen) return null;
    const trimmed = searchQuery.trim();
    return (
      <div className="absolute left-0 right-0 top-full mt-2 z-50 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl overflow-hidden max-h-[65vh] overflow-y-auto">
        {searchIndex.loading ? (
          <div className="p-4 text-xs text-[#55695E] dark:text-[#9BB0A3] text-center">
            {bi(lang, 'সার্চ ইনডেক্স লোড হচ্ছে…', 'Loading search index…')}
          </div>
        ) : !trimmed ? (
          <div className="p-4 text-xs text-[#55695E] dark:text-[#9BB0A3] space-y-2">
            <p className="font-semibold text-[#14201A] dark:text-[#ECF3EE]">
              {bi(lang, 'দ্রুত খুঁজুন', 'Quick search')}
            </p>
            <p>
              {bi(
                lang,
                'মেসের নাম, শর্ট আইডি, এলাকা, ইউজারের নাম/ইমেইল বা পোস্ট খুঁজতে টাইপ করুন।',
                'Type a mess name, short ID, area, user name/email, or post.'
              )}
            </p>
          </div>
        ) : !hasSearchResults ? (
          <div className="p-5 text-xs text-[#55695E] dark:text-[#9BB0A3] text-center">
            {bi(
              lang,
              `“${trimmed}” এর জন্য কোনো মিল পাওয়া যায়নি`,
              `No matches found for “${trimmed}”`
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
            {searchResults.messes.length > 0 && (
              <div className="p-2">
                <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#6B7F74] dark:text-[#869B8F]">
                  {bi(lang, 'মেসসমূহ', 'Messes')}
                </p>
                {searchResults.messes.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      if (onOpenMess) onOpenMess(m.id);
                      else handleNav('messes');
                      setSearchOpen(false);
                      setSearchQuery('');
                      setMobileSearchOpen(false);
                    }}
                    className="w-full min-h-[44px] px-2.5 py-2 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] text-left flex items-center justify-between gap-2 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] truncate">
                        {m.name}
                      </p>
                      <p className="text-[11px] text-[#55695E] dark:text-[#9BB0A3] truncate tabular-nums">
                        {normalizeCanonicalArea(m.area)} · #{formatMessShortId(m.id)}
                      </p>
                    </div>
                    <span className="text-[11px] font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0 tabular-nums">
                      {m.memberCount} {bi(lang, 'সদস্য', m.memberCount === 1 ? 'member' : 'members')}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {searchResults.users.length > 0 && (
              <div className="p-2">
                <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#6B7F74] dark:text-[#869B8F]">
                  {bi(lang, 'ইউজার', 'Users')}
                </p>
                {searchResults.users.map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => {
                      if (onOpenUser) onOpenUser(u.uid);
                      else handleNav('users');
                      setSearchOpen(false);
                      setSearchQuery('');
                      setMobileSearchOpen(false);
                    }}
                    className="w-full min-h-[44px] px-2.5 py-2 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] text-left flex items-center justify-between gap-2 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] truncate">
                        {u.name || bi(lang, 'নামহীন ইউজার', 'Unnamed user')}
                      </p>
                      <p className="text-[11px] text-[#55695E] dark:text-[#9BB0A3] truncate">
                        {maskEmailForDisplay(u.email)}
                      </p>
                    </div>
                    <span className="text-[11px] font-medium text-[#6B7F74] dark:text-[#869B8F] shrink-0">
                      {u.currentMessRole || 'member'}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {searchResults.posts.length > 0 && (
              <div className="p-2">
                <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#6B7F74] dark:text-[#869B8F]">
                  {bi(lang, 'পোস্ট ও সিট', 'Posts & Seats')}
                </p>
                {searchResults.posts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      handleNav('to-let');
                      setSearchQuery('');
                    }}
                    className="w-full min-h-[44px] px-2.5 py-2 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] text-left flex items-center justify-between gap-2 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] truncate">
                        {p.messName}
                      </p>
                      <p className="text-[11px] text-[#55695E] dark:text-[#9BB0A3] truncate">
                        {p.area}
                      </p>
                    </div>
                    <span className="text-[11px] font-semibold text-[#F97316] shrink-0 tabular-nums">
                      {p.seatsRemaining} {bi(lang, 'সিট', p.seatsRemaining === 1 ? 'seat' : 'seats')}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderNotifPopover = () => {
    if (!notifOpen) return null;
    return (
      <div className="absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-2rem)] z-50 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E3E9E4] dark:border-[#24372E] flex items-center justify-between">
          <p className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
            {bi(lang, 'অ্যাকশন অ্যালার্ট', 'Action Alerts')}
          </p>
          <span className="text-[11px] font-semibold text-[#55695E] dark:text-[#9BB0A3] tabular-nums">
            {totalAlerts}
          </span>
        </div>
        <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
          <button
            type="button"
            onClick={() => {
              setNotifOpen(false);
              handleNav('to-let');
            }}
            className="w-full px-4 py-3 text-left hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] transition-colors flex items-start gap-3 cursor-pointer"
          >
            <span className="w-8 h-8 rounded-xl bg-[#F97316]/15 text-[#F97316] flex items-center justify-center shrink-0 mt-0.5">
              <DoorOpen className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bi(lang, 'মডারেশন রিপোর্ট', 'Moderation Reports')}
              </p>
              <p className="text-[11px] text-[#55695E] dark:text-[#9BB0A3] tabular-nums mt-0.5">
                {openReports > 0
                  ? bi(lang, `${openReports} টি রিপোর্ট পর্যালোচনার অপেক্ষায়`, `${openReports} pending review`)
                  : bi(lang, 'কোনো খোলা রিপোর্ট নেই', 'No open reports')}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setNotifOpen(false);
              handleNav('messes');
            }}
            className="w-full px-4 py-3 text-left hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] transition-colors flex items-start gap-3 cursor-pointer"
          >
            <span className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
              <AlertTriangle className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bi(lang, 'ঝুঁকিপূর্ণ ও নিষ্ক্রিয় মেস', 'At-risk & Inactive Messes')}
              </p>
              <p className="text-[11px] text-[#55695E] dark:text-[#9BB0A3] tabular-nums mt-0.5">
                {riskTotal > 0
                  ? bi(lang, `${riskTotal} টি মেসের ফলোআপ দরকার`, `${riskTotal} messes need follow-up`)
                  : bi(lang, 'সব মেস স্বাভাবিক আছে', 'No flagged messes right now')}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setNotifOpen(false);
              handleNav('verification');
            }}
            className="w-full px-4 py-3 text-left hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] transition-colors flex items-start gap-3 cursor-pointer"
          >
            <span className="w-8 h-8 rounded-xl bg-[#0B5D3B]/15 text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0 mt-0.5">
              <BadgeCheck className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bi(lang, 'ভেরিফিকেশন কিউ', 'Verification Queue')}
              </p>
              <p className="text-[11px] text-[#55695E] dark:text-[#9BB0A3] tabular-nums mt-0.5">
                {pendingVerif > 0
                  ? bi(lang, `${pendingVerif} টি মেস যাচাইযোগ্য`, `${pendingVerif} eligible to review`)
                  : bi(lang, 'ভেরিফিকেশন ট্যাব থেকে দেখুন', 'Open verification queue')}
              </p>
            </div>
          </button>
        </div>
      </div>
    );
  };

  const renderAvatarDropdown = () => {
    if (!avatarMenuOpen) return null;
    return (
      <div className="absolute right-0 top-full mt-2 w-64 z-50 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl overflow-hidden">
        <div className="px-4 py-3 bg-[#F7F8F5] dark:bg-[#182820] border-b border-[#E3E9E4] dark:border-[#24372E]">
          <p className="text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] truncate">
            {roleLabel}
          </p>
          <p className="text-[11px] text-[#55695E] dark:text-[#9BB0A3] truncate mt-0.5">
            {maskEmailForDisplay(adminEmail)}
          </p>
        </div>
        <div className="p-2 space-y-0.5">
          <button
            type="button"
            onClick={() => {
              void setLanguage(lang === 'en' ? 'bn' : 'en');
            }}
            className="w-full min-h-[42px] px-3 rounded-xl text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] flex items-center justify-between gap-2 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2.5">
              <Languages className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>{bi(lang, 'ভাষা', 'Language')}</span>
            </span>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-[#0B5D3B]/10 dark:bg-[#0B5D3B]/30 text-[#0B5D3B] dark:text-[#6EE7B7]">
              {lang === 'en' ? 'English' : 'বাংলা'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              void setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
            }}
            className="w-full min-h-[42px] px-3 rounded-xl text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] flex items-center justify-between gap-2 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2.5">
              {resolvedTheme === 'dark' ? (
                <Sun className="w-4 h-4 text-[#F97316]" />
              ) : (
                <Moon className="w-4 h-4 text-[#0B5D3B]" />
              )}
              <span>{bi(lang, 'থিম মোড', 'Theme')}</span>
            </span>
            <span className="text-[11px] font-semibold text-[#55695E] dark:text-[#9BB0A3]">
              {resolvedTheme === 'dark' ? bi(lang, 'ডার্ক', 'Dark') : bi(lang, 'লাইট', 'Light')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAvatarMenuOpen(false);
              setAccountOpen(true);
            }}
            className="w-full min-h-[42px] px-3 rounded-xl text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] flex items-center gap-2.5 transition-colors cursor-pointer"
          >
            <KeyRound className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
            <span>{bi(lang, 'পাসওয়ার্ড ও সাইন-ইন', 'Password & Sign-In')}</span>
          </button>

          <div className="my-1 border-t border-[#E3E9E4] dark:border-[#24372E]" />

          <button
            type="button"
            onClick={() => {
              setAvatarMenuOpen(false);
              onLogout();
            }}
            className="w-full min-h-[42px] px-3 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-2.5 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>{bi(lang, 'লগআউট', 'Logout')}</span>
          </button>
        </div>
      </div>
    );
  };

  const renderNavRow = (item: AdminNavItem, showPinButton = true) => {
    const Icon = item.icon;
    const isActive = activeTab === item.id;
    const isPinned = pinnedTabs.includes(item.id);
    const label = bn ? item.labelBn : item.labelEn;
    const canPin = showPinButton && item.id !== 'dashboard';

    return (
      <div
        key={`${showPinButton ? 'g' : 'p'}-${item.id}`}
        className="group relative flex items-center"
      >
        <button
          type="button"
          onClick={() => handleNav(item.id)}
          className={`w-full min-h-[40px] pl-3 ${canPin ? 'pr-9' : 'pr-3'} py-2 rounded-xl flex items-center gap-2.5 text-[13px] transition-all cursor-pointer ${
            isActive
              ? 'bg-white text-[#063D27] font-bold shadow-sm'
              : 'text-white/85 hover:bg-white/10 hover:text-white font-medium'
          }`}
          aria-current={isActive ? 'page' : undefined}
        >
          <Icon
            className={`w-4 h-4 shrink-0 ${
              isActive ? 'text-[#F97316]' : 'text-white/70 group-hover:text-white'
            }`}
          />
          <span className="truncate">{label}</span>
        </button>
        {canPin && (
          <button
            type="button"
            onClick={(e) => togglePin(item.id, e)}
            aria-label={
              isPinned
                ? bi(lang, 'পিন সরান', 'Unpin favourite')
                : bi(lang, 'পিন করুন', 'Pin favourite')
            }
            className={`absolute right-1.5 w-7 h-7 rounded-lg flex items-center justify-center transition-all cursor-pointer ${
              isPinned
                ? isActive
                  ? 'text-[#F97316]'
                  : 'text-[#F97316]'
                : isActive
                  ? 'text-[#063D27]/35 hover:text-[#F97316]'
                  : 'text-white/0 group-hover:text-white/60 hover:!text-[#F97316] focus:text-white/80'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${isPinned ? 'fill-current' : ''}`} />
          </button>
        )}
      </div>
    );
  };

  const renderSidebarContent = (isMobileDrawer = false) => (
    <div className="h-full flex flex-col bg-[#0B5D3B] text-white select-none">
      {/* Brand header — TEST badge shown only in top EnvironmentBanner */}
      <div className="px-4 py-4 bg-[#063D27]/60 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => handleNav('dashboard')}
          className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
        >
          <span className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0 overflow-hidden">
            <img
              src="/brand/logo-mark.svg"
              alt="MessFamily"
              className="w-6 h-6 object-contain"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
          </span>
          <div className="min-w-0">
            <span className="block text-[16px] font-bold leading-snug tracking-tight truncate">
              {bi(lang, 'মেস ফ্যামিলি', 'MessFamily')}
            </span>
            <p className="text-[11px] text-white/70 font-medium truncate leading-tight mt-0.5">
              {bi(lang, 'সুপার অ্যাডমিন প্যানেল', 'Super Admin Console')}
            </p>
          </div>
        </button>
        {isMobileDrawer && (
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label={bi(lang, 'মেনু বন্ধ করুন', 'Close menu')}
            className="w-10 h-10 rounded-xl hover:bg-white/10 flex items-center justify-center text-white/85 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Scrollable grouped navigation — ALL items always visible, NO accordions */}
      <nav
        aria-label={bi(lang, 'অ্যাডমিন নেভিগেশন', 'Admin navigation')}
        className="flex-1 overflow-y-auto px-3 py-3 space-y-4 scrollbar-thin"
      >
        {/* Pinned Shortcuts */}
        {pinnedItems.length > 0 && (
          <div className="pb-3 border-b border-white/10">
            <div className="px-3 mb-1.5 flex items-center justify-between gap-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-white/60 flex items-center gap-1.5">
                <Star className="w-3 h-3 text-[#F97316] fill-[#F97316]" />
                <span>{bi(lang, 'পিন করা শর্টকাট', 'PINNED SHORTCUTS')}</span>
              </p>
              <span className="text-[9px] text-white/45 font-medium">
                {bi(lang, 'দ্রুত অ্যাক্সেস', 'Quick access')}
              </span>
            </div>
            <div className="space-y-0.5">
              {pinnedItems.map((item) => renderNavRow(item, false))}
            </div>
          </div>
        )}

        {/* 5 Grouped Sections */}
        {groups.map((group) => (
          <div key={group.id}>
            <p className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-white/50">
              {bn ? group.titleBn : group.titleEn}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => renderNavRow(item, true))}
            </div>
          </div>
        ))}
      </nav>

      {/* Compact Sidebar Footer */}
      <div className="px-4 py-3 bg-[#063D27]/70 border-t border-white/10 shrink-0 flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-white/65 tabular-nums">
          v{APP_VERSION}
        </span>
        <span className="text-[10px] text-white/55 truncate">
          {roleLabel}
        </span>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F7F8F5] dark:bg-[#0D1612] text-[#14201A] dark:text-[#ECF3EE] flex">
      {/* Desktop Fixed Deep Green Sidebar — offset cleanly below TEST banner */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:top-[var(--env-bar-height)] lg:bottom-0 lg:left-0 z-30 shadow-lg">
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Grouped Drawer — offset cleanly below TEST banner */}
      {drawerOpen && (
        <div
          className="fixed inset-x-0 top-[var(--env-bar-height)] bottom-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label={bi(lang, 'অ্যাডমিন মেনু', 'Admin menu')}
        >
          <div
            className="fixed inset-x-0 top-[var(--env-bar-height)] bottom-0 bg-black/50 backdrop-blur-[2px]"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 w-[82vw] max-w-[300px] h-full shadow-2xl">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col lg:pl-64">
        {/* Offline Banner */}
        {!online && (
          <div className="bg-amber-500 text-white px-4 py-1.5 text-xs font-semibold flex items-center justify-center gap-2 shrink-0">
            <CloudOff className="w-3.5 h-3.5 shrink-0" />
            <span>
              {bi(
                lang,
                'ইন্টারনেট সংযোগ বিচ্ছিন্ন — সর্বশেষ তথ্য দেখানো হচ্ছে',
                'You are offline — showing last loaded data'
              )}
            </span>
          </div>
        )}

        {/* Clean Top Header — offset cleanly below TEST banner */}
        <header className="sticky top-[var(--env-bar-height)] z-20 h-16 bg-white/95 dark:bg-[#111C17]/95 backdrop-blur border-b border-[#E3E9E4] dark:border-[#24372E] px-3 sm:px-6 flex items-center justify-between gap-3 shrink-0">
          {/* Left: Mobile Menu + Active Page Title (no duplicate Dashboard heading) */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label={bi(lang, 'মেনু খুলুন', 'Open menu')}
              className="lg:hidden w-11 h-11 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex items-center gap-2">
              {activeTab === 'dashboard' ? (
                <h1 className="text-sm sm:text-base font-semibold text-[#55695E] dark:text-[#9BB0A3] truncate leading-tight">
                  {bi(lang, 'মেস ফ্যামিলি · সুপার অ্যাডমিন', 'MessFamily · Super Admin')}
                </h1>
              ) : (
                <h1 className="text-base sm:text-lg font-bold text-[#14201A] dark:text-[#ECF3EE] truncate leading-tight">
                  {bn ? activeItem.labelBn : activeItem.labelEn}
                </h1>
              )}
            </div>
          </div>

          {/* Right: Global Search + Notification Bell + Avatar Menu ONLY */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {/* Desktop Global Search */}
            <div ref={searchRef} className="hidden md:block relative w-64 xl:w-80">
              <Search className="w-4 h-4 text-[#6B7F74] dark:text-[#869B8F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onFocus={() => {
                  setSearchOpen(true);
                  void ensureSearchIndex();
                }}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                  void ensureSearchIndex();
                }}
                placeholder={bi(
                  lang,
                  'মেস, ইউজার বা পোস্ট খুঁজুন…',
                  'Search mess, user, or post…'
                )}
                aria-label={bi(lang, 'গ্লোবাল সার্চ', 'Global search')}
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#F7F8F5] dark:bg-[#182820] border border-[#E3E9E4] dark:border-[#24372E] focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 outline-none text-xs sm:text-sm text-[#14201A] dark:text-[#ECF3EE] placeholder:text-[#788A80] transition-all"
              />
              {renderSearchDropdown()}
            </div>

            {/* Mobile Search Trigger */}
            <button
              type="button"
              onClick={() => {
                setMobileSearchOpen((v) => !v);
                setSearchOpen(true);
                void ensureSearchIndex();
              }}
              aria-label={bi(lang, 'সার্চ', 'Search')}
              className="md:hidden w-11 h-11 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] text-[#415349] dark:text-[#B9CABC] flex items-center justify-center cursor-pointer"
            >
              <Search className="w-5 h-5" />
            </button>

            {/* Notification Bell */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setAvatarMenuOpen(false);
                }}
                aria-label={bi(lang, 'অ্যালার্ট ও নোটিফিকেশন', 'Notifications')}
                className="relative w-11 h-11 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] text-[#415349] dark:text-[#B9CABC] flex items-center justify-center transition-colors cursor-pointer"
              >
                <Bell className="w-5 h-5" />
                {totalAlerts > 0 && (
                  <span className="absolute top-2 right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#F97316] text-white text-[10px] font-bold flex items-center justify-center tabular-nums leading-none">
                    {totalAlerts > 9 ? '9+' : totalAlerts}
                  </span>
                )}
              </button>
              {renderNotifPopover()}
            </div>

            {/* Admin Avatar Menu (holds Language + Dark/Light + Password + Logout) */}
            <div ref={avatarMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setAvatarMenuOpen((v) => !v);
                  setNotifOpen(false);
                }}
                aria-label={bi(lang, 'অ্যাডমিন অ্যাকাউন্ট মেনু', 'Admin account menu')}
                className="min-h-[44px] pl-1.5 pr-2 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] flex items-center gap-2 transition-colors cursor-pointer"
              >
                <span className="w-8 h-8 rounded-full bg-[#0B5D3B] text-white text-xs font-bold flex items-center justify-center shrink-0">
                  {initials}
                </span>
                <ChevronDown className="w-4 h-4 text-[#6B7F74] hidden sm:block shrink-0" />
              </button>
              {renderAvatarDropdown()}
            </div>
          </div>
        </header>

        {/* Mobile Expandable Search Overlay Bar */}
        {mobileSearchOpen && (
          <div className="md:hidden px-3 py-2.5 bg-white dark:bg-[#111C17] border-b border-[#E3E9E4] dark:border-[#24372E] relative z-20">
            <div className="relative flex items-center gap-2">
              <Search className="w-4 h-4 text-[#6B7F74] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                autoFocus
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                  void ensureSearchIndex();
                }}
                placeholder={bi(
                  lang,
                  'মেস, ইউজার বা পোস্ট খুঁজুন…',
                  'Search mess, user, or post…'
                )}
                className="w-full h-11 pl-9 pr-3 rounded-xl bg-[#F7F8F5] dark:bg-[#182820] border border-[#E3E9E4] dark:border-[#24372E] text-sm outline-none focus:border-[#0B5D3B]"
              />
              <button
                type="button"
                onClick={() => {
                  setMobileSearchOpen(false);
                  setSearchOpen(false);
                }}
                aria-label={bi(lang, 'বন্ধ করুন', 'Close search')}
                className="w-11 h-11 rounded-xl bg-[#F7F8F5] dark:bg-[#182820] flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderSearchDropdown()}
          </div>
        )}

        {/* Main Content */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 pb-24 lg:pb-8">
          {children}
          <footer className="mt-10 pt-5 border-t border-[#E3E9E4] dark:border-[#24372E] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#6B7F74] dark:text-[#869B8F]">
            <span>
              {bi(lang, 'মেস ফ্যামিলি অ্যাডমিন কনসোল', 'MessFamily Admin Console')} · v{APP_VERSION}
            </span>
            <DevelopedByXadik />
          </footer>
        </main>
      </div>

      {/* Mobile Bottom Nav — EXACTLY 4 items: Dashboard / Messes / Feed / More */}
      <nav
        aria-label={bi(lang, 'মোবাইল নেভিগেশন', 'Mobile navigation')}
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#111C17]/95 backdrop-blur border-t border-[#E3E9E4] dark:border-[#24372E] px-2 py-1.5 flex items-center justify-around safe-area-pb"
      >
        {mobileBottomItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={`flex-1 min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                isActive
                  ? 'text-[#0B5D3B] dark:text-[#6EE7B7] bg-[#0B5D3B]/8 dark:bg-[#0B5D3B]/20'
                  : 'text-[#55695E] dark:text-[#9BB0A3]'
              }`}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon className={`w-5 h-5 ${isActive ? 'text-[#F97316]' : ''}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className={`flex-1 min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
            isMoreActive
              ? 'text-[#0B5D3B] dark:text-[#6EE7B7] bg-[#0B5D3B]/8 dark:bg-[#0B5D3B]/20'
              : 'text-[#55695E] dark:text-[#9BB0A3]'
          }`}
        >
          <MoreHorizontal className="w-5 h-5" />
          <span>{bi(lang, 'আরও', 'More')}</span>
        </button>
      </nav>

      {/* Admin Password & Sign-In Modal */}
      <AdminAccountModal
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
      />
    </div>
  );
};
