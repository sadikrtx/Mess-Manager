import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getMemberDetailPath } from '../lib/cleanUrl';
import {
  AlertCircle,
  Award,
  BadgeCheck,
  BedDouble,
  BellRing,
  Calculator,
  CalendarDays,
  ChefHat,
  ChevronRight,
  ClipboardList,
  Compass,
  DoorOpen,
  Droplets,
  FileText,
  HandCoins,
  History,
  Home,
  Loader2,
  LogOut,
  Megaphone,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  QrCode,
  ReceiptText,
  Scale,
  Search,
  Settings,
  Shield,
  ShoppingBasket,
  Siren,
  SlidersHorizontal,
  User,
  UserCheck,
  Users,
  UtensilsCrossed,
  Video,
  Vote,
  Wallet,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useSystemConfig } from '../contexts/SystemConfigContext';
import { useToast } from '../contexts/ToastContext';
import type { AdvanceSummary } from '../lib/advanceEngine';
import { subscribeMessAdvances } from '../lib/advanceService';
import { appendAuditLog } from '../lib/auditService';
import type { ChatUnreadSummary } from '../lib/chatEngine';
import { subscribeChatUnreadSummary } from '../lib/chatService';
import {
  countOpenOrInProgressComplaints,
  type ComplaintTicket,
} from '../lib/complaintsEngine';
import { subscribeMessComplaints } from '../lib/complaintsService';
import { formatDisplayDate } from '../lib/dateUtils';
import type { ExitRequestRecord } from '../lib/exitFlowEngine';
import { subscribeMessExitRequests } from '../lib/exitFlowService';
import type { ToLetDraftRecord } from '../lib/exitSettlementEngine';
import { subscribeMessToLetDrafts } from '../lib/exitSettlementService';
import {
  getMembershipRoleLabel,
} from '../lib/membershipPeriodEngine';
import { dedupePastMesses, type GroupedPastMess } from '../lib/pastMessDedupe';
import { MESS_CONSTRAINTS, updateMessInfo } from '../lib/messService';
import { ExitRequestsInboxCard } from './ExitRequestsInboxCard';
import { InviteCard } from './InviteCard';
import { MemberAdvanceSection } from './MemberAdvanceSection';
import { MemberExitRequestSheet } from './MemberExitRequestSheet';
import { MessAdvanceSummaryModal } from './MessAdvanceSummaryModal';
import { PublicProfilePerformanceModal } from './PublicProfilePerformanceModal';
import { SeatAlertSheet } from './SeatAlertSheet';

type TileTone = 'green' | 'orange' | 'sky' | 'red' | 'slate';

interface MoreTile {
  id: string;
  label: string;
  searchText: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: TileTone;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
  badgeText?: string;
  badgeTone?: 'orange' | 'green' | 'red';
  badgePulse?: boolean;
  iconDot?: boolean;
}

const TONE_CLASSES: Record<TileTone, string> = {
  green: 'bg-[#EAF4EE] text-[#0B5D3B] dark:bg-[#173025] dark:text-[#6EE7B7]',
  orange: 'bg-[#FFF7ED] text-[#EA580C] dark:bg-[#2E2015] dark:text-[#FDBA74]',
  sky: 'bg-[#E0F2FE] text-[#0369A1] dark:bg-[#122636] dark:text-[#7DD3FC]',
  red: 'bg-[#FEF2F2] text-[#DC2626] dark:bg-[#31171A] dark:text-[#FCA5A5]',
  slate: 'bg-[#F1F5F2] text-[#475569] dark:bg-[#1E2C25] dark:text-[#CBD5E1]',
};

const QUICK_TONE_CLASSES: Record<TileTone, string> = {
  green:
    'bg-white dark:bg-[#131F19] border-[#E3E9E4] dark:border-[#24372D] hover:bg-[#EAF4EE]/60 dark:hover:bg-[#172B21]',
  orange:
    'bg-white dark:bg-[#131F19] border-[#E3E9E4] dark:border-[#24372D] hover:bg-[#FFF7ED]/70 dark:hover:bg-[#2A1F14]',
  sky: 'bg-white dark:bg-[#131F19] border-[#E3E9E4] dark:border-[#24372D] hover:bg-[#E0F2FE]/60 dark:hover:bg-[#122636]',
  red: 'bg-[#FEF2F2]/70 dark:bg-[#2A1416] border-red-200/80 dark:border-red-900/50 hover:bg-[#FEE2E2]/70 dark:hover:bg-[#36181B]',
  slate:
    'bg-white dark:bg-[#131F19] border-[#E3E9E4] dark:border-[#24372D] hover:bg-[#F7F8F5] dark:hover:bg-[#1C2D24]',
};

const BADGE_CLASSES: Record<'orange' | 'green' | 'red', string> = {
  orange: 'bg-[#F97316] text-white',
  green: 'bg-[#0B5D3B] text-white dark:bg-[#10B981] dark:text-[#052E16]',
  red: 'bg-[#DC2626] text-white',
};

const TileButton: React.FC<{ tile: MoreTile }> = ({ tile }) => {
  const Icon = tile.icon;
  return (
    <button
      type="button"
      onClick={tile.onClick}
      disabled={tile.disabled}
      title={tile.title}
      className="relative h-full min-h-[86px] rounded-xl border border-[#E6ECE7]/90 dark:border-[#24372D] bg-white/95 dark:bg-[#131F19] px-2 pt-3 pb-2.5 flex flex-col items-center justify-center gap-1.5 text-center shadow-[0_1px_1px_rgba(11,93,59,0.03)] hover:border-[#0B5D3B]/35 hover:bg-[#F7F8F5] dark:hover:bg-[#192821] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
    >
      {tile.badgePulse ? (
        <span
          aria-hidden="true"
          className="absolute top-1.5 right-1.5 z-10 w-3.5 h-2.5 rounded-full bg-[#EAF4EE] dark:bg-[#1C3328] animate-pulse"
        />
      ) : tile.badgeText ? (
        <span
          className={`absolute top-1.5 right-1.5 z-10 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold leading-none inline-flex items-center justify-center tabular-nums shadow-xs ${
            BADGE_CLASSES[tile.badgeTone ?? 'orange']
          }`}
        >
          {tile.badgeText}
        </span>
      ) : null}

      <span
        className={`relative w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
          TONE_CLASSES[tile.tone]
        }`}
      >
        <Icon className="w-[19px] h-[19px]" />
        {tile.iconDot && (
          <span
            aria-hidden="true"
            className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#0B5D3B] text-white border-2 border-white dark:border-[#131F19] flex items-center justify-center"
          >
            <BadgeCheck className="w-2.5 h-2.5" />
          </span>
        )}
      </span>

      <span className="text-[12px] font-semibold text-[#14201A] dark:text-[#EDF4F0] leading-tight line-clamp-2 max-w-full">
        {tile.label}
      </span>
    </button>
  );
};

const GroupSection: React.FC<{
  title: string;
  count?: number;
  tiles: MoreTile[];
  children?: React.ReactNode;
}> = ({ title, count, tiles, children }) => {
  if (tiles.length === 0 && !children) return null;
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-[13px] font-bold tracking-wide text-[#45564D] dark:text-[#A3B8AD]">
          {title}
        </h2>
        {typeof count === 'number' && count > 0 && (
          <span className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#8DA297] tabular-nums">
            {count}
          </span>
        )}
      </div>
      {tiles.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2.5">
          {tiles.map((tile) => (
            <TileButton key={tile.id} tile={tile} />
          ))}
        </div>
      )}
      {children}
    </section>
  );
};

interface DesktopToolItem {
  id: string;
  label: string;
  description: string;
  searchText: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: TileTone;
  onClick: () => void;
  disabled?: boolean;
  countLabel?: string;
  badgeTone?: 'orange' | 'green' | 'red';
}

const DesktopToolCard: React.FC<{ item: DesktopToolItem }> = ({ item }) => {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={item.onClick}
      disabled={item.disabled}
      className="group h-full min-h-[104px] rounded-2xl border border-[#E3E9E4] dark:border-[#24372D] bg-white dark:bg-[#131F19] p-4 text-left flex flex-col justify-between gap-2.5 shadow-[0_1px_2px_rgba(11,93,59,0.03)] hover:border-[#0B5D3B]/45 hover:shadow-soft transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${TONE_CLASSES[item.tone]}`}
        >
          <Icon className="w-[19px] h-[19px]" />
        </span>
        <div className="flex items-center gap-1.5 min-w-0">
          {item.countLabel && (
            <span
              className={`rounded-md px-2 py-0.5 text-[11px] font-bold tabular-nums whitespace-nowrap ${
                item.badgeTone === 'orange'
                  ? 'bg-[#FFF7ED] text-[#C2410C] dark:bg-[#2E2015] dark:text-[#FDBA74]'
                  : item.badgeTone === 'red'
                    ? 'bg-[#FEF2F2] text-[#DC2626] dark:bg-[#31171A] dark:text-[#FCA5A5]'
                    : 'bg-[#EAF4EE] text-[#0B5D3B] dark:bg-[#173025] dark:text-[#6EE7B7]'
              }`}
            >
              {item.countLabel}
            </span>
          )}
          <ChevronRight className="w-4 h-4 text-[#9CB0A5] group-hover:text-[#0B5D3B] group-hover:translate-x-0.5 transition-all shrink-0" />
        </div>
      </div>

      <div className="min-w-0">
        <div className="text-[14.5px] font-bold text-[#14201A] dark:text-[#EDF4F0] leading-snug truncate">
          {item.label}
        </div>
        <p className="mt-0.5 text-xs text-[#5B6B62] dark:text-[#9CB0A5] leading-snug line-clamp-1">
          {item.description}
        </p>
      </div>
    </button>
  );
};

export const MoreTabView: React.FC = () => {
  const { user, profile } = useAuth();
  const {
    archivedMesses,
    membershipPeriods,
    selectedMess,
    activeMess,
    members,
    rooms,
    membersLoading,
    patchLocalMess,
    refreshMesses,
    refreshMembers,
  } = useMess();
  const { isOnline } = useOfflineSync();
  const { lang, t, bi } = usePreferences();
  const { isFeatureEnabled } = useSystemConfig();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [searchQuery, setSearchQuery] = useState('');
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editArea, setEditArea] = useState('');
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [chatUnread, setChatUnread] = useState<ChatUnreadSummary>({
    ready: false,
    unreadCount: 0,
    hasMoreThanLimit: false,
    firstUnreadMessageId: null,
    lastReadAtMs: 0,
  });
  const [complaintTickets, setComplaintTickets] = useState<ComplaintTicket[]>([]);
  const [complaintsReady, setComplaintsReady] = useState(false);
  const [exitRequests, setExitRequests] = useState<ExitRequestRecord[]>([]);
  const [exitSheetOpen, setExitSheetOpen] = useState(false);
  const [perfModalOpen, setPerfModalOpen] = useState(false);
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [advanceModalOpen, setAdvanceModalOpen] = useState(false);
  const [seatAlertOpen, setSeatAlertOpen] = useState(false);
  const [messAdvances, setMessAdvances] = useState<AdvanceSummary[]>([]);
  const [toLetDrafts, setToLetDrafts] = useState<ToLetDraftRecord[]>([]);

  const activeMemberCount = useMemo(() => {
    if (!selectedMess) return 0;
    if (membersLoading && members.length === 0) return selectedMess.memberCount;
    return members.filter((m) => m.status === 'active').length;
  }, [selectedMess, members, membersLoading]);

  // Reset edit form cleanly whenever selectedMess changes
  useEffect(() => {
    setEditing(false);
    setEditError(null);
    if (selectedMess) {
      setEditName(selectedMess.name);
      setEditArea(selectedMess.area);
    }
  }, [selectedMess?.id, selectedMess?.name, selectedMess?.area]);

  useEffect(() => {
    if (!selectedMess || !user || selectedMess.myStatus !== 'active' || selectedMess.deactivated) {
      setChatUnread({
        ready: true,
        unreadCount: 0,
        hasMoreThanLimit: false,
        firstUnreadMessageId: null,
        lastReadAtMs: 0,
      });
      return;
    }
    setChatUnread({
      ready: false,
      unreadCount: 0,
      hasMoreThanLimit: false,
      firstUnreadMessageId: null,
      lastReadAtMs: 0,
    });
    const unsub = subscribeChatUnreadSummary({
      messId: selectedMess.id,
      myUid: user.uid,
      isLeft: false,
      onData: (summary) => setChatUnread(summary),
    });
    return () => unsub();
  }, [selectedMess?.id, selectedMess?.myStatus, selectedMess?.deactivated, user?.uid]);

  useEffect(() => {
    if (!selectedMess || !user || selectedMess.myStatus !== 'active' || selectedMess.deactivated) {
      setComplaintTickets([]);
      setComplaintsReady(true);
      return;
    }
    setComplaintsReady(false);
    const unsub = subscribeMessComplaints(
      selectedMess.id,
      (list) => {
        setComplaintTickets(list);
        setComplaintsReady(true);
      },
      () => {
        setComplaintsReady(true);
      }
    );
    return () => unsub();
  }, [selectedMess?.id, selectedMess?.myStatus, selectedMess?.deactivated, user?.uid]);

  useEffect(() => {
    if (!selectedMess || !user || selectedMess.myStatus !== 'active') {
      setExitRequests([]);
      return;
    }
    const unsub = subscribeMessExitRequests({
      messId: selectedMess.id,
      isManager: selectedMess.myRole === 'manager',
      viewerUid: user.uid,
      onData: setExitRequests,
    });
    return () => unsub();
  }, [selectedMess?.id, selectedMess?.myStatus, selectedMess?.myRole, user?.uid]);

  const isActiveManagerForSub = Boolean(
    selectedMess && selectedMess.myRole === 'manager' && selectedMess.myStatus === 'active'
  );

  // Subscribe lazily to advances & to-let drafts only when manager opens the Advance/Security modal
  useEffect(() => {
    if (!advanceModalOpen || !selectedMess || !isActiveManagerForSub) {
      return;
    }
    const unsubAdv = subscribeMessAdvances(selectedMess.id, true, (list) => {
      setMessAdvances(list);
    });
    const unsubToLet = subscribeMessToLetDrafts(selectedMess.id, true, (list) => {
      setToLetDrafts(list);
    });
    return () => {
      unsubAdv();
      unsubToLet();
    };
  }, [advanceModalOpen, selectedMess?.id, isActiveManagerForSub]);

  const handleOpenEdit = () => {
    if (!selectedMess) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setEditName(selectedMess.name);
    setEditArea(selectedMess.area);
    setEditError(null);
    setSearchQuery('');
    setEditing(true);
  };

  const handleCancelEdit = () => {
    if (!selectedMess) return;
    setEditName(selectedMess.name);
    setEditArea(selectedMess.area);
    setEditError(null);
    setEditing(false);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMess || saving) return;

    if (!isOnline) {
      setEditError(t('common.offlineDisabled'));
      return;
    }

    const trimmedName = editName.trim();
    const trimmedArea = editArea.trim();

    if (!trimmedName) {
      setEditError(bi('মেসের নাম দিন।', 'Enter mess name.'));
      return;
    }

    if (trimmedName === selectedMess.name && trimmedArea === selectedMess.area) {
      setEditing(false);
      return;
    }

    setSaving(true);
    setEditError(null);
    try {
      const prevName = selectedMess.name;
      const prevArea = selectedMess.area;
      const updated = await updateMessInfo({
        messId: selectedMess.id,
        inviteCode: selectedMess.inviteCode,
        name: trimmedName,
        area: trimmedArea,
      });
      patchLocalMess(selectedMess.id, { name: updated.name, area: updated.area });
      if (user) {
        void appendAuditLog(selectedMess.id, {
          actorUid: user.uid,
          actorName: profile?.name ?? user.displayName ?? bi('ম্যানেজার', 'Manager'),
          actorRole: 'manager',
          type: 'settings',
          text: 'মেসের তথ্য বদলেছেন',
          before: prevArea ? `${prevName} (${prevArea})` : prevName,
          after: updated.area ? `${updated.name} (${updated.area})` : updated.name,
        });
      }
      setEditing(false);
      showToast(t('common.saved'));
    } catch (err) {
      console.error('Update mess info failed:', err);
      setEditError(
        bi('তথ্য সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।', 'Could not save changes. Please try again.')
      );
    } finally {
      setSaving(false);
    }
  };

  const messQuery = '';
  const isActiveManager = Boolean(
    selectedMess && selectedMess.myRole === 'manager' && selectedMess.myStatus === 'active'
  );
  const isManagerOrHelper = Boolean(
    selectedMess &&
      selectedMess.myStatus === 'active' &&
      (selectedMess.myRole === 'manager' || Boolean(selectedMess.myIsHelper))
  );
  const openComplaintCount = useMemo(
    () => countOpenOrInProgressComplaints(complaintTickets),
    [complaintTickets]
  );

  // Deduplicate old messes cleanly once per mess with strictly non-overlapping stay counts (Prompts 51, 54, 56, 58 & 60)
  const groupedPastMesses = useMemo<GroupedPastMess[]>(
    () =>
      dedupePastMesses({
        membershipPeriods,
        archivedMesses,
        fallbackName: bi('পুরনো মেস', 'Old mess'),
      }),
    [membershipPeriods, archivedMesses, bi]
  );

  const activePeriod = useMemo(
    () =>
      selectedMess
        ? membershipPeriods.find((p) => p.messId === selectedMess.id && p.status === 'active') ??
          null
        : null,
    [membershipPeriods, selectedMess]
  );
  const currentJoinDate = activePeriod?.joinDate || selectedMess?.myJoinDate || '';
  const myMemberDoc = useMemo(
    () => (user ? members.find((m) => m.uid === user.uid) ?? null : null),
    [members, user]
  );
  const myOpenExitReq = useMemo(
    () =>
      user
        ? exitRequests.find(
            (r) =>
              r.memberUid === user.uid && (r.status === 'pending' || r.status === 'returned')
          ) ?? null
        : null,
    [exitRequests, user]
  );

  const currentActiveMess =
    activeMess ||
    (selectedMess &&
    selectedMess.myStatus === 'active' &&
    !selectedMess.closed &&
    !selectedMess.deactivated
      ? selectedMess
      : null);

  // Build exact Prompt 55 + 56 grouped tile definitions (memoized for instant rendering & search)
  const {
    quickLinks,
    myTiles,
    managementTiles,
    foodBazarTiles,
    moneyTiles,
    communityTiles,
    serviceTiles,
    reportTiles,
    settingsTiles,
    searchableExtras,
  } = useMemo(() => {
    const qLinks: MoreTile[] = [];
    const myGroup: MoreTile[] = [];
    const mgmt: MoreTile[] = [];
    const foodBazar: MoreTile[] = [];
    const money: MoreTile[] = [];
    const comm: MoreTile[] = [];
    const svcs: MoreTile[] = [];
    const reps: MoreTile[] = [];
    const sets: MoreTile[] = [];
    const extras: MoreTile[] = [];

    if (selectedMess) {
      // Top quick links: হিসাব, বাজার, সদস্য, রিপোর্ট
      qLinks.push({
        id: 'quick-hisab',
        label: bi('হিসাব', 'Hisab'),
        searchText: 'হিসাব মাসিক হিসাব ব্যালেন্স মিল রেট hisab accounts balance',
        icon: Calculator,
        tone: 'green',
        onClick: () => navigate(`/app/hisab${messQuery}`),
      });

      qLinks.push({
        id: 'quick-bazar',
        label: bi('বাজার', 'Bazar'),
        searchText: 'বাজার খরচ তালিকা এন্ট্রি bazar market expense',
        icon: ShoppingBasket,
        tone: 'orange',
        onClick: () => navigate(`/app/bazar${messQuery}`),
      });

      qLinks.push({
        id: 'quick-members',
        label: bi('সদস্য', 'Members'),
        searchText: 'সদস্য সদস্যরা members people তালিকা list',
        icon: Users,
        tone: 'green',
        badgeText: activeMemberCount > 0 ? String(activeMemberCount) : undefined,
        badgeTone: 'green',
        onClick: () => navigate(`/app/members${messQuery}`),
      });

      qLinks.push({
        id: 'quick-report',
        label: bi('রিপোর্ট', 'Report'),
        searchText: 'রিপোর্ট মাসিক প্রতিবেদন report pdf summary',
        icon: FileText,
        tone: 'orange',
        onClick: () => navigate(`/app/report${messQuery}`),
      });

      // Group 0: আমার (আমার স্ক্রিন, আমার মেস)
      myGroup.push({
        id: 'my-dashboard',
        label: bi('আমার স্ক্রিন', 'My Dashboard'),
        searchText: 'আমার স্ক্রিন ড্যাশবোর্ড my dashboard balance হিসাব মিল জমা',
        icon: User,
        tone: 'green',
        onClick: () => navigate(`/app/my${messQuery}`),
      });

      myGroup.push({
        id: 'my-mess',
        label: bi('আমার মেস', 'My Mess'),
        searchText: 'আমার মেস হোম ড্যাশবোর্ড my mess home overview',
        icon: Home,
        tone: 'green',
        onClick: () => navigate(`/app${messQuery}`),
      });

      // Group 1: মেস পরিচালনা (সদস্য, রুম, নোটিশ, চ্যাট, ভোট, মিটিং, ডিউটি, আমন্ত্রণ QR/link [manager-only])
      mgmt.push({
        id: 'members',
        label: bi('সদস্য', 'Members'),
        searchText: 'সদস্য সদস্যরা members people তালিকা list',
        icon: Users,
        tone: 'green',
        badgeText: activeMemberCount > 0 ? String(activeMemberCount) : undefined,
        badgeTone: 'green',
        onClick: () => navigate(`/app/members${messQuery}`),
      });

      mgmt.push({
        id: 'rooms',
        label: bi('রুম', 'Rooms'),
        searchText: 'রুম সিট room seat bed বিছানা',
        icon: BedDouble,
        tone: 'orange',
        badgeText: rooms.length > 0 ? String(rooms.length) : undefined,
        badgeTone: 'orange',
        onClick: () => navigate(`/app/rooms${messQuery}`),
      });

      mgmt.push({
        id: 'notices',
        label: bi('নোটিশ', 'Notices'),
        searchText: 'নোটিশ notice announcement ঘোষণা board',
        icon: Megaphone,
        tone: 'orange',
        onClick: () => navigate(`/app/notices${messQuery}`),
      });

      if (selectedMess.myStatus === 'active' && !selectedMess.deactivated) {
      if (isFeatureEnabled('chat')) {
        mgmt.push({
          id: 'chat',
          label: bi('চ্যাট', 'Chat'),
          searchText: 'চ্যাট গ্রুপ chat group message মেসেজ talk',
          icon: MessageCircle,
          tone: 'green',
          badgePulse: !chatUnread.ready,
          badgeText:
            chatUnread.ready && chatUnread.unreadCount > 0
              ? chatUnread.hasMoreThanLimit
                ? '50+'
                : String(chatUnread.unreadCount)
              : undefined,
          badgeTone: 'orange',
          onClick: () =>
            navigate(`/app/chat${messQuery}`, {
              state: { backTo: `/app/more${messQuery}` },
            }),
        });
      }
      }

      if (!selectedMess.deactivated && isFeatureEnabled('poll')) {
        mgmt.push({
          id: 'polls',
          label: bi('ভোট', 'Polls'),
          searchText: 'ভোট মতামত নির্বাচন poll survey election',
          icon: Vote,
          tone: 'orange',
          onClick: () =>
            navigate(`/app/polls${messQuery}`, {
              state: { backTo: `/app/more${messQuery}` },
            }),
        });
      }

      if (selectedMess.myStatus === 'active') {
        mgmt.push({
          id: 'meetings',
          label: bi('মিটিং', 'Meetings'),
          searchText: 'মিটিং সভা meeting schedule সিদ্ধান্ত link',
          icon: Video,
          tone: 'green',
          onClick: () =>
            navigate(`/app/meetings${messQuery}`, {
              state: { backTo: `/app/more${messQuery}` },
            }),
        });

        mgmt.push({
          id: 'duty',
          label: bi('ডিউটি', 'Duty'),
          searchText: 'ডিউটি রোস্টার duty roster কাজ পালা',
          icon: ClipboardList,
          tone: 'green',
          onClick: () => navigate(`/app/duty${messQuery}`),
        });
      }

      // Manager-only invite QR / link tile (hidden from regular members — Prompt 52/56)
      if (isActiveManager && !selectedMess.deactivated) {
        mgmt.push({
          id: 'invite-qr-link',
          label: bi('আমন্ত্রণ QR/লিংক', 'Invite QR/Link'),
          searchText: 'আমন্ত্রণ ইনভাইট কিউআর লিংক কোড invite qr link code share member add',
          icon: QrCode,
          tone: 'orange',
          onClick: () => setInviteModalOpen(true),
        });
      }

      // Group 2: খাবার ও বাজার (মেনু/রেটিং, বাজার বুকিং, মজুদ, বাজারদর)
      if (selectedMess.myStatus === 'active') {
        foodBazar.push({
          id: 'menu',
          label: bi('মেনু/রেটিং', 'Menu / Rating'),
          searchText: 'খাবারের মেনু রেটিং খাবার menu food rating বিশেষ খাবার',
          icon: UtensilsCrossed,
          tone: 'orange',
          onClick: () =>
            navigate(`/app/menu${messQuery}`, {
              state: { backTo: `/app/more${messQuery}` },
            }),
        });
      }

      foodBazar.push({
        id: 'bazar-booking',
        label: bi('বাজার বুকিং', 'Bazar Booking'),
        searchText: 'বাজার বুকিং ক্যালেন্ডার bazar booking shopper schedule',
        icon: CalendarDays,
        tone: 'orange',
        onClick: () => navigate(`/app/bazar-booking${messQuery}`),
      });

      foodBazar.push({
        id: 'inventory',
        label: bi('মজুদ', 'Stock & List'),
        searchText: 'মজুদ বাজার তালিকা রান্নাঘর inventory stock shopping list',
        icon: Package,
        tone: 'green',
        onClick: () =>
          navigate(`/app/inventory${messQuery}`, {
            state: { backTo: `/app/more${messQuery}` },
          }),
      });

      foodBazar.push({
        id: 'price-compare',
        label: bi('বাজারদর', 'Price Compare'),
        searchText: 'বাজারদর দাম তুলনা মার্কেট price compare market',
        icon: ShoppingBasket,
        tone: 'orange',
        onClick: () => navigate(`/app/price-compare${messQuery}`),
      });

      // Group 3: টাকা-পয়সা (জমা, ফিক্সড খরচ, মিটার, বুয়া, মিটমাট, অগ্রিম/সিকিউরিটি)
      money.push({
        id: 'deposits',
        label: bi('জমা', 'Deposits'),
        searchText: 'জমা টাকা ডিপোজিট deposit payment trxid',
        icon: Wallet,
        tone: 'green',
        onClick: () => navigate(`/app/deposits${messQuery}`),
      });

      money.push({
        id: 'fixed-costs',
        label: bi('ফিক্সড খরচ', 'Fixed Costs'),
        searchText: 'ফিক্সড খরচ স্থায়ী ভাড়া ইন্টারনেট গ্যাস fixed cost bill',
        icon: ReceiptText,
        tone: 'orange',
        onClick: () => navigate(`/app/fixed-costs${messQuery}`),
      });

      money.push({
        id: 'utility-meters',
        label: bi('মিটার', 'Meters'),
        searchText: 'মিটার বিল বিদ্যুৎ গ্যাস পানি utility meter reading split',
        icon: Zap,
        tone: 'orange',
        onClick: () => navigate(`/app/utility-meters${messQuery}`),
      });

      money.push({
        id: 'cook-salary',
        label: bi('বুয়া', 'Cook Salary'),
        searchText: 'বুয়া খালা রান্নার বেতন হাজিরা cook salary attendance advance',
        icon: ChefHat,
        tone: 'green',
        onClick: () => navigate(`/app/cook-salary${messQuery}`),
      });

      money.push({
        id: 'settle-up',
        label: bi('মিটমাট', 'Settle-up'),
        searchText: 'মিটমাট বাকি রিমাইন্ডার পাওনা দেনা settle up due reminder',
        icon: HandCoins,
        tone: 'orange',
        onClick: () => navigate('/app/settle'),
      });

      if (isActiveManager || myMemberDoc) {
        money.push({
          id: 'advance-security',
          label: bi('অগ্রিম/সিকিউরিটি', 'Advance / Security'),
          searchText: 'অগ্রিম সিকিউরিটি জামানত ফেরত advance security deposit refund ledger',
          icon: Shield,
          tone: 'green',
          onClick: () => setAdvanceModalOpen(true),
        });
      }
    }

    // Group 4: কমিউনিটি (ফিড, সিট খালি পোস্ট [manager-only], সিট খুঁজুন, সিট ম্যাচিং অ্যালার্ট, অভিযোগ, অতিথি)
    if (isFeatureEnabled('feed')) {
      comm.push({
        id: 'feed',
        label: bi('ফিড', 'Feed'),
        searchText: 'মেস ফিড পোস্ট টিপস কমিউনিটি feed community tips seat',
        icon: Compass,
        tone: 'green',
        onClick: () => navigate(`/app/feed${messQuery}`),
      });
    }

    if (selectedMess && isActiveManager && !selectedMess.deactivated && isFeatureEnabled('seat')) {
      comm.push({
        id: 'post-to-let',
        label: bi('সিট খালি পোস্ট', 'Post Seat'),
        searchText: 'সিট খালি পোস্ট টু-লেট ভাড়া post vacant seat to-let',
        icon: DoorOpen,
        tone: 'green',
        onClick: () => navigate(`/app/to-let${messQuery}`),
      });
    }

    if (isFeatureEnabled('seat')) {
      comm.push({
        id: 'find-seat',
        label: bi('সিট খুঁজুন', 'Find Seat'),
        searchText: 'সিট খুঁজুন খালি রুম টু-লেট find seat vacant to-let',
        icon: Search,
        tone: 'orange',
        onClick: () => navigate('/find-seat'),
      });
    }

    if (user) {
      comm.push({
        id: 'seat-matching-alert',
        label: bi('সিট ম্যাচিং অ্যালার্ট', 'Seat Match Alert'),
        searchText: 'সিট ম্যাচিং অ্যালার্ট নোটিফিকেশন পছন্দ এলাকা বাজেট seat matching alert notification',
        icon: BellRing,
        tone: 'orange',
        onClick: () => setSeatAlertOpen(true),
      });
    }

    if (selectedMess && selectedMess.myStatus === 'active' && !selectedMess.deactivated) {
      comm.push({
        id: 'complaints',
        label: bi('অভিযোগ', 'Complaints'),
        searchText: 'অভিযোগ মেরামত সমস্যা complaint maintenance repair ticket পানি বিদ্যুৎ',
        icon: Wrench,
        tone: 'orange',
        badgePulse: isManagerOrHelper && !complaintsReady,
        badgeText:
          isManagerOrHelper && complaintsReady && openComplaintCount > 0
            ? String(openComplaintCount)
            : undefined,
        badgeTone: 'orange',
        onClick: () => navigate(`/app/complaints${messQuery}`),
      });

      comm.push({
        id: 'visitor-log',
        label: bi('অতিথি', 'Visitors'),
        searchText: 'অতিথি গেস্ট লগ visitor guest মেহমান',
        icon: UserCheck,
        tone: 'green',
        onClick: () => navigate(`/app/visitor-log${messQuery}`),
      });
    }

    // Group 5: সেবা (জরুরি, পানি/WiFi/চাবি, নামাজ/ছুটি, ডিজিটাল চুক্তিপত্র -> own page)
    if (selectedMess) {
      if (selectedMess.myStatus === 'active' && !selectedMess.deactivated) {
        svcs.push({
          id: 'emergency',
          label: bi('জরুরি', 'Emergency'),
          searchText: 'জরুরি সাহায্য sos emergency hospital ডাক্তার পুলিশ অসুস্থ ছুটি',
          icon: Siren,
          tone: 'red',
          onClick: () => navigate(`/app/emergency${messQuery}`),
        });
      }

      svcs.push({
        id: 'water-wifi-keys',
        label: bi('পানি/WiFi/চাবি', 'Water/WiFi/Keys'),
        searchText: 'পানি মোটর ওয়াইফাই পাসওয়ার্ড চাবি water wifi password keys',
        icon: Droplets,
        tone: 'sky',
        onClick: () => navigate(`/app/water-wifi-keys${messQuery}`),
      });

      svcs.push({
        id: 'calendar',
        label: bi('নামাজ/ছুটি', 'Prayer & Holidays'),
        searchText: 'নামাজ ছুটি ক্যালেন্ডার রমজান ঈদ prayer holiday calendar ramadan',
        icon: CalendarDays,
        tone: 'green',
        onClick: () => navigate(`/app/calendar${messQuery}`),
      });

      svcs.push({
        id: 'agreements',
        label: bi('চুক্তিপত্র', 'Agreements'),
        searchText: 'ডিজিটাল চুক্তিপত্র চুক্তি agreement pdf নিয়ম ভাড়া terms',
        icon: FileText,
        tone: 'green',
        onClick: () => navigate(`/app/agreements${messQuery}`),
      });
    }

    // Group 6: রিপোর্ট (রিপোর্ট, তুলনা, হিসাব ইতিহাস, আমার ইতিহাস/পূর্বের মেস, পারফরম্যান্স)
    if (selectedMess) {
      reps.push({
        id: 'report',
        label: bi('রিপোর্ট', 'Report'),
        searchText: 'রিপোর্ট মাসিক প্রতিবেদন report pdf summary',
        icon: FileText,
        tone: 'orange',
        onClick: () => navigate(`/app/report${messQuery}`),
      });

      reps.push({
        id: 'comparison',
        label: bi('তুলনা', 'Comparison'),
        searchText: 'তুলনা মাসিক তুলনা comparison chart graph',
        icon: Scale,
        tone: 'green',
        onClick: () => navigate('/app/compare'),
      });

      reps.push({
        id: 'month-history',
        label: bi('হিসাব ইতিহাস', 'Month History'),
        searchText: 'মাসওয়ারি হিসাব ইতিহাস পুরনো মাস history months past',
        icon: History,
        tone: 'slate',
        onClick: () => navigate(`/app/history${messQuery}`),
      });
    }

    reps.push({
      id: 'my-history',
      label: bi('আমার ইতিহাস', 'My History'),
      searchText: 'আমার ইতিহাস পূর্বের মেস পুরনো মেস টাইমলাইন pdf csv my history archive past mess',
      icon: History,
      tone: 'green',
      onClick: () => navigate('/app/my-history'),
    });

    reps.push({
      id: 'performance-report',
      label: bi('পারফরম্যান্স', 'Performance'),
      searchText:
        'পারফরম্যান্স রিপোর্ট প্রোফাইল পাবলিক ব্যাজ স্কোর ট্রাস্ট রেটিং performance report own public profile badge trust score rating',
      icon: Award,
      tone: 'orange',
      onClick: () => {
        if (user) {
          setPerfModalOpen(true);
        } else {
          navigate('/app/my-history');
        }
      },
    });

    // Group 7: সেটিংস (সেটিংস, মিল সেটিংস, বাজার সেটিংস, মেসের তথ্য [manager-only])
    sets.push({
      id: 'app-settings',
      label: bi('সেটিংস', 'Settings'),
      searchText: 'অ্যাপ সেটিংস ভাষা থিম ডার্ক মোড মোবাইল যাচাই settings language dark mode',
      icon: SlidersHorizontal,
      tone: 'slate',
      iconDot: Boolean(profile?.phoneVerified),
      onClick: () => navigate(`/app/settings${messQuery}`),
    });

    if (selectedMess) {
      sets.push({
        id: 'meal-settings',
        label: bi('মিল সেটিংস', 'Meal Settings'),
        searchText: 'মিল সেটিংস কাটঅফ সময় meal settings cutoff',
        icon: Settings,
        tone: 'green',
        onClick: () => navigate(`/app/meal-settings${messQuery}`),
      });

      sets.push({
        id: 'bazar-settings',
        label: bi('বাজার সেটিংস', 'Bazar Settings'),
        searchText: 'বাজার সেটিংস bazar settings shopper',
        icon: ShoppingBasket,
        tone: 'orange',
        onClick: () => navigate(`/app/bazar-settings${messQuery}`),
      });

      if (isActiveManager) {
        sets.push({
          id: 'edit-mess',
          label: bi('মেসের তথ্য', 'Mess Info'),
          searchText: 'মেসের তথ্য বদলান নাম এলাকা edit mess name area',
          icon: Pencil,
          tone: 'green',
          disabled: !isOnline,
          title: !isOnline ? t('common.offlineDisabled') : undefined,
          onClick: handleOpenEdit,
        });
      }
    }

    // Create/Join mess ONLY when no active mess (Prompt 52 & 56 rule)
    if (!currentActiveMess) {
      extras.push({
        id: 'create-mess',
        label: t('more.createMess'),
        searchText: 'নতুন মেস তৈরি create mess new',
        icon: Plus,
        tone: 'green',
        onClick: () => navigate('/app/create-mess'),
      });
      extras.push({
        id: 'join-mess',
        label: t('more.joinMess'),
        searchText: 'আমন্ত্রণে যোগ দিন কিউআর join mess invite qr',
        icon: QrCode,
        tone: 'orange',
        onClick: () => navigate('/app/join'),
      });
    }

    return {
      quickLinks: qLinks,
      myTiles: myGroup,
      managementTiles: mgmt,
      foodBazarTiles: foodBazar,
      moneyTiles: money,
      communityTiles: comm,
      serviceTiles: svcs,
      reportTiles: reps,
      settingsTiles: sets,
      searchableExtras: extras,
    };
  }, [
    selectedMess,
    currentActiveMess,
    messQuery,
    isActiveManager,
    isManagerOrHelper,
    isOnline,
    myMemberDoc,
    activeMemberCount,
    rooms.length,
    chatUnread.ready,
    chatUnread.unreadCount,
    chatUnread.hasMoreThanLimit,
    complaintsReady,
    openComplaintCount,
    isFeatureEnabled,
    profile?.phoneVerified,
    user,
    t,
    bi,
    navigate,
  ]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;

  const filteredResults = useMemo(() => {
    if (!isSearching) return [];
    const seenIds = new Set<string>();
    const all = [
      ...myTiles,
      ...managementTiles,
      ...foodBazarTiles,
      ...moneyTiles,
      ...communityTiles,
      ...serviceTiles,
      ...reportTiles,
      ...searchableExtras,
      ...settingsTiles,
      ...quickLinks,
    ].filter((item) => {
      const dedupKey =
        item.id === 'quick-report'
          ? 'report'
          : item.id === 'quick-members'
            ? 'members'
            : item.id;
      if (seenIds.has(dedupKey)) return false;
      seenIds.add(dedupKey);
      return true;
    });
    return all.filter(
      (item) =>
        item.label.toLowerCase().includes(normalizedQuery) ||
        item.searchText.toLowerCase().includes(normalizedQuery)
    );
  }, [
    isSearching,
    normalizedQuery,
    quickLinks,
    myTiles,
    managementTiles,
    foodBazarTiles,
    moneyTiles,
    communityTiles,
    serviceTiles,
    reportTiles,
    searchableExtras,
    settingsTiles,
  ]);

  const roleLabel = selectedMess
    ? selectedMess.myRole === 'manager'
      ? t('role.manager')
      : selectedMess.myIsHelper
        ? t('role.helper')
        : t('role.member')
    : null;

  const quickGridCols =
    quickLinks.length >= 4
      ? 'grid-cols-4'
      : quickLinks.length === 3
        ? 'grid-cols-3'
        : 'grid-cols-2';

  // Desktop-only "All Tools" groups (zero duplicates of sidebar items)
  const desktopToolGroups = useMemo(() => {
    const groups: { id: string; title: string; subtitle: string; items: DesktopToolItem[] }[] = [];

    // 1. Money & Bills (deposits, fixed costs, meters, cook salary, advance, price compare)
    const moneyItems: DesktopToolItem[] = [];
    if (selectedMess) {
      moneyItems.push(
        {
          id: 'dt-deposits',
          label: bi('জমা', 'Deposits'),
          description: bi('সদস্যদের জমা টাকা ও অনুরোধ যাচাই', 'Member deposits and payment requests'),
          searchText: 'জমা টাকা ডিপোজিট deposit payment trxid',
          icon: Wallet,
          tone: 'green',
          onClick: () => navigate(`/app/deposits${messQuery}`),
        },
        {
          id: 'dt-fixed-costs',
          label: bi('ফিক্সড খরচ', 'Fixed Costs'),
          description: bi('ভাড়া, ওয়াইফাই ও স্থায়ী বিল ভাগ', 'Rent, wifi, and monthly fixed bills'),
          searchText: 'ফিক্সড খরচ স্থায়ী ভাড়া ইন্টারনেট গ্যাস fixed cost bill',
          icon: ReceiptText,
          tone: 'orange',
          onClick: () => navigate(`/app/fixed-costs${messQuery}`),
        },
        {
          id: 'dt-utility-meters',
          label: bi('ইউটিলিটি মিটার', 'Utility Meters'),
          description: bi('বিদ্যুৎ, গ্যাস ও পানির মিটার রিডিং', 'Electricity, gas, and water meter splits'),
          searchText: 'মিটার বিল বিদ্যুৎ গ্যাস পানি utility meter reading split',
          icon: Zap,
          tone: 'orange',
          onClick: () => navigate(`/app/utility-meters${messQuery}`),
        },
        {
          id: 'dt-cook-salary',
          label: bi('বুয়া ও বেতন', 'Cook Salary'),
          description: bi('হাজিরা, অগ্রিম ও মাসিক বেতন হিসাব', 'Attendance, advances, and monthly salary'),
          searchText: 'বুয়া খালা রান্নার বেতন হাজিরা cook salary attendance advance',
          icon: ChefHat,
          tone: 'green',
          onClick: () => navigate(`/app/cook-salary${messQuery}`),
        }
      );
      if (isActiveManager || myMemberDoc) {
        moneyItems.push({
          id: 'dt-advance',
          label: bi('অগ্রিম / সিকিউরিটি', 'Advance & Security'),
          description: bi('জামানত রাখা ও ফেরতের হিসাব খাতা', 'Security deposit ledger & refunds'),
          searchText: 'অগ্রিম সিকিউরিটি জামানত ফেরত advance security deposit refund',
          icon: Shield,
          tone: 'green',
          countLabel: messAdvances.length > 0 ? String(messAdvances.length) : undefined,
          badgeTone: 'green',
          onClick: () => setAdvanceModalOpen(true),
        });
      }
      moneyItems.push({
        id: 'dt-price-compare',
        label: bi('বাজারদর তুলনা', 'Price Compare'),
        description: bi('মার্কেট অনুযায়ী পণ্যের দাম যাচাই', 'Compare item prices across markets'),
        searchText: 'বাজারদর দাম তুলনা মার্কেট price compare market',
        icon: ShoppingBasket,
        tone: 'orange',
        onClick: () => navigate(`/app/price-compare${messQuery}`),
      });
      groups.push({
        id: 'money',
        title: bi('টাকা-পয়সা', 'Money & Bills'),
        subtitle: bi('জমা, স্থায়ী খরচ, মিটার ও বেতন ব্যবস্থাপনা', 'Deposits, fixed costs, meters, and salary'),
        items: moneyItems,
      });
    }

    // 2. Seat & Living
    const livingItems: DesktopToolItem[] = [];
    if (selectedMess && isActiveManager && !selectedMess.deactivated && isFeatureEnabled('seat')) {
      livingItems.push({
        id: 'dt-post-seat',
        label: bi('সিট খালি পোস্ট', 'Post Vacant Seat'),
        description: bi('নতুন ভাড়াটিয়ার জন্য পাবলিক বিজ্ঞাপন দিন', 'Publish vacant seats to find tenants'),
        searchText: 'সিট খালি পোস্ট টু-লেট ভাড়া post vacant seat to-let',
        icon: DoorOpen,
        tone: 'green',
        countLabel: toLetDrafts.length > 0 ? String(toLetDrafts.length) : undefined,
        badgeTone: 'green',
        onClick: () => navigate(`/app/to-let${messQuery}`),
      });
    }
    if (isFeatureEnabled('seat')) {
      livingItems.push({
        id: 'dt-find-seat',
        label: bi('সিট খুঁজুন', 'Find Seat'),
        description: bi('এলাকা ও বাজেট অনুযায়ী ফাঁকা সিট দেখুন', 'Browse public seat listings by area'),
        searchText: 'সিট খুঁজুন খালি রুম টু-লেট find seat vacant to-let',
        icon: Search,
        tone: 'orange',
        onClick: () => navigate('/find-seat'),
      });
    }
    if (user) {
      livingItems.push({
        id: 'dt-seat-alert',
        label: bi('সিট ম্যাচিং অ্যালার্ট', 'Seat Match Alert'),
        description: bi('পছন্দের এলাকায় নতুন সিট এলে জানুন', 'Get notified when matching seats appear'),
        searchText: 'সিট ম্যাচিং অ্যালার্ট নোটিফিকেশন পছন্দ এলাকা বাজেট seat alert',
        icon: BellRing,
        tone: 'orange',
        onClick: () => setSeatAlertOpen(true),
      });
    }
    if (selectedMess) {
      if (selectedMess.myStatus === 'active') {
        livingItems.push(
          {
            id: 'dt-menu',
            label: bi('মেনু ও রেটিং', 'Menu & Ratings'),
            description: bi('সাপ্তাহিক খাবারের তালিকা ও মতামত', 'Weekly meal menu and member ratings'),
            searchText: 'খাবারের মেনু রেটিং খাবার menu food rating',
            icon: UtensilsCrossed,
            tone: 'orange',
            onClick: () => navigate(`/app/menu${messQuery}`, { state: { backTo: `/app/more${messQuery}` } }),
          },
          {
            id: 'dt-meetings',
            label: bi('মিটিং', 'Meetings'),
            description: bi('মেসের সভার সূচি ও সিদ্ধান্ত নোট', 'Meeting schedule, links, and minutes'),
            searchText: 'মিটিং সভা meeting schedule সিদ্ধান্ত',
            icon: Video,
            tone: 'green',
            onClick: () => navigate(`/app/meetings${messQuery}`, { state: { backTo: `/app/more${messQuery}` } }),
          }
        );
      }
      livingItems.push({
        id: 'dt-bazar-booking',
        label: bi('বাজার বুকিং', 'Bazar Booking'),
        description: bi('তারিখ অনুযায়ী বাজারের পালা বুক করুন', 'Book your upcoming shopping day'),
        searchText: 'বাজার বুকিং ক্যালেন্ডার bazar booking shopper schedule',
        icon: CalendarDays,
        tone: 'orange',
        onClick: () => navigate(`/app/bazar-booking${messQuery}`),
      });
      if (selectedMess.myStatus === 'active' && !selectedMess.deactivated) {
        livingItems.push({
          id: 'dt-visitors',
          label: bi('অতিথি লগ', 'Visitor Log'),
          description: bi('মেসে আসা মেহমানদের এন্ট্রি রেকর্ড', 'Track guest arrivals and stays'),
          searchText: 'অতিথি গেস্ট লগ visitor guest মেহমান',
          icon: UserCheck,
          tone: 'green',
          onClick: () => navigate(`/app/visitor-log${messQuery}`),
        });
      }
      livingItems.push(
        {
          id: 'dt-water-wifi',
          label: bi('পানি / WiFi / চাবি', 'Water / WiFi / Keys'),
          description: bi('ওয়াইফাই পাসওয়ার্ড, মোটর ও চাবির তথ্য', 'WiFi password, motor, and key log'),
          searchText: 'পানি মোটর ওয়াইফাই পাসওয়ার্ড চাবি water wifi password keys',
          icon: Droplets,
          tone: 'sky',
          onClick: () => navigate(`/app/water-wifi-keys${messQuery}`),
        },
        {
          id: 'dt-calendar',
          label: bi('নামাজ ও ছুটি', 'Prayer & Holidays'),
          description: bi('নামাজের সময়, রমজান ও ছুটির তালিকা', 'Prayer times, Ramadan, and holidays'),
          searchText: 'নামাজ ছুটি ক্যালেন্ডার রমজান ঈদ prayer holiday calendar',
          icon: CalendarDays,
          tone: 'green',
          onClick: () => navigate(`/app/calendar${messQuery}`),
        }
      );
      if (isActiveManager && !selectedMess.deactivated) {
        livingItems.push({
          id: 'dt-invite',
          label: bi('আমন্ত্রণ QR ও লিংক', 'Invite QR & Link'),
          description: bi('অনুমোদনসহ নতুন সদস্য যোগের লিংক', 'Share QR or link to invite members'),
          searchText: 'আমন্ত্রণ ইনভাইট কিউআর লিংক কোড invite qr link code',
          icon: QrCode,
          tone: 'orange',
          countLabel: exitRequests.filter((r) => r.status === 'pending').length > 0
            ? bi(
                `${exitRequests.filter((r) => r.status === 'pending').length} বিদায়`,
                `${exitRequests.filter((r) => r.status === 'pending').length} exit`
              )
            : undefined,
          badgeTone: 'orange',
          onClick: () => setInviteModalOpen(true),
        });
      }
    }
    if (livingItems.length > 0) {
      groups.push({
        id: 'living',
        title: bi('সিট ও জীবনযাপন', 'Seat & Living'),
        subtitle: bi('সিট বিজ্ঞাপন, মেনু, বুকিং, মিটিং ও মেস তথ্য', 'Seats, menus, bookings, meetings, and utilities'),
        items: livingItems,
      });
    }

    // 3. Reports & Personal Tools (not duplicated in sidebar)
    const reportItems: DesktopToolItem[] = [];
    if (selectedMess) {
      reportItems.push({
        id: 'dt-my-dashboard',
        label: bi('আমার স্ক্রিন', 'My Dashboard'),
        description: bi('আপনার ব্যক্তিগত মিল, জমা ও পাওনা সারসংক্ষেপ', 'Your personal balance, meals, and deposits'),
        searchText: 'আমার স্ক্রিন ড্যাশবোর্ড my dashboard balance',
        icon: User,
        tone: 'green',
        onClick: () => navigate(`/app/my${messQuery}`),
      });
    }
    reportItems.push({
      id: 'dt-perf',
      label: bi('পারফরম্যান্স রিপোর্ট', 'Performance Report'),
      description: bi('সময়মতো জমা, বাজার ও ডিউটি স্কোরকার্ড', 'Auto-calculated trust and reliability card'),
      searchText: 'পারফরম্যান্স রিপোর্ট ব্যাজ স্কোর performance report badge',
      icon: Award,
      tone: 'orange',
      onClick: () => (user ? setPerfModalOpen(true) : navigate('/app/my-history')),
    });
    if (selectedMess) {
      reportItems.push(
        {
          id: 'dt-month-history',
          label: bi('মাসওয়ারি হিসাব ইতিহাস', 'Month History'),
          description: bi('বন্ধ হওয়া আগের মাসের সম্পূর্ণ রিপোর্ট', 'Closed monthly summaries and archives'),
          searchText: 'মাসওয়ারি হিসাব ইতিহাস পুরনো মাস history months past',
          icon: History,
          tone: 'slate',
          countLabel: groupedPastMesses.length > 0 ? bi(`${groupedPastMesses.length} পূর্বের`, `${groupedPastMesses.length} past`) : undefined,
          badgeTone: 'green',
          onClick: () => navigate(`/app/history${messQuery}`),
        },
        {
          id: 'dt-meal-settings',
          label: bi('মিল সেটিংস', 'Meal Settings'),
          description: bi('কাটঅফ সময়, বেলা ও মিলের নিয়ম', 'Cutoff times, slots, and meal rules'),
          searchText: 'মিল সেটিংস কাটঅফ সময় meal settings cutoff',
          icon: Settings,
          tone: 'green',
          onClick: () => navigate(`/app/meal-settings${messQuery}`),
        },
        {
          id: 'dt-bazar-settings',
          label: bi('বাজার সেটিংস', 'Bazar Settings'),
          description: bi('অনুমোদন ও বাজার ব্যবস্থাপনার নিয়ম', 'Approval rules and bazar controls'),
          searchText: 'বাজার সেটিংস bazar settings shopper',
          icon: ShoppingBasket,
          tone: 'orange',
          onClick: () => navigate(`/app/bazar-settings${messQuery}`),
        }
      );
      if (isActiveManager) {
        reportItems.push({
          id: 'dt-edit-mess',
          label: bi('মেসের তথ্য পরিবর্তন', 'Edit Mess Info'),
          description: bi('মেসের নাম ও এলাকার ঠিকানা হালনাগাদ করুন', 'Update mess name and area details'),
          searchText: 'মেসের তথ্য বদলান নাম এলাকা edit mess name area',
          icon: Pencil,
          tone: 'slate',
          disabled: !isOnline,
          onClick: handleOpenEdit,
        });
      }
    }
    if (reportItems.length > 0) {
      groups.push({
        id: 'reports',
        title: bi('রিপোর্ট ও ব্যক্তিগত টুলস', 'Reports & Personal'),
        subtitle: bi('ব্যক্তিগত হিসাব, স্কোরকার্ড ও মেসের নিয়ম', 'Personal dashboard, scorecard, and mess controls'),
        items: reportItems,
      });
    }

    // 4. Emergency & Agreements
    if (selectedMess) {
      const safetyItems: DesktopToolItem[] = [];
      if (selectedMess.myStatus === 'active' && !selectedMess.deactivated) {
        safetyItems.push({
          id: 'dt-emergency',
          label: bi('জরুরি সাহায্য (SOS)', 'Emergency & SOS'),
          description: bi('জরুরি নম্বর, অসুস্থতা ও তাৎক্ষণিক যোগাযোগ', 'Emergency contacts, medical info, and SOS'),
          searchText: 'জরুরি সাহায্য sos emergency hospital ডাক্তার পুলিশ',
          icon: Siren,
          tone: 'red',
          onClick: () => navigate(`/app/emergency${messQuery}`),
        });
      }
      safetyItems.push({
        id: 'dt-agreements',
        label: bi('ডিজিটাল চুক্তিপত্র', 'Digital Agreements'),
        description: bi('মেসের নিয়মকানুন, ভাড়া ও চুক্তির PDF', 'Mess rules, rental terms, and PDF agreement'),
        searchText: 'ডিজিটাল চুক্তিপত্র চুক্তি agreement pdf নিয়ম ভাড়া',
        icon: FileText,
        tone: 'green',
        onClick: () => navigate(`/app/agreements${messQuery}`),
      });
      groups.push({
        id: 'safety',
        title: bi('জরুরি ও চুক্তিপত্র', 'Emergency & Agreements'),
        subtitle: bi('নিরাপত্তা নম্বর ও মেসের লিখিত নিয়মাবলি', 'Safety contacts and official mess agreements'),
        items: safetyItems,
      });
    }

    return groups;
  }, [
    selectedMess,
    messQuery,
    isActiveManager,
    myMemberDoc,
    isOnline,
    isFeatureEnabled,
    user,
    messAdvances.length,
    toLetDrafts.length,
    exitRequests,
    groupedPastMesses.length,
    bi,
    navigate,
  ]);

  const desktopFilteredGroups = useMemo(() => {
    if (!isSearching) return desktopToolGroups;
    return desktopToolGroups
      .map((g) => ({
        ...g,
        items: g.items.filter(
          (item) =>
            item.label.toLowerCase().includes(normalizedQuery) ||
            item.description.toLowerCase().includes(normalizedQuery) ||
            item.searchText.toLowerCase().includes(normalizedQuery)
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [desktopToolGroups, isSearching, normalizedQuery]);

  const totalDesktopToolsCount = useMemo(
    () => desktopToolGroups.reduce((acc, g) => acc + g.items.length, 0),
    [desktopToolGroups]
  );

  return (
    <div className="space-y-5 pb-4">
      {/* ==================== DESKTOP "ALL TOOLS" DASHBOARD (lg+) ==================== */}
      <div className="hidden lg:block space-y-6">
        {/* Matched-height Top Row: Compact Mess Identity Pill + Single Search Box */}
        <div className="flex items-center justify-between gap-4">
          <div className="h-[50px] px-4 rounded-2xl bg-gradient-to-r from-[#0B5D3B] to-[#063D27] text-white shadow-soft flex items-center gap-3 min-w-0 max-w-xl">
            <Home className="w-4 h-4 text-[#BBF7D0] shrink-0" />
            <span className="text-sm font-bold truncate">
              {selectedMess ? selectedMess.name : profile?.name || user?.displayName || bi('আমার অ্যাকাউন্ট', 'My Account')}
            </span>
            {selectedMess?.verified && (
              <BadgeCheck className="w-4 h-4 text-[#BBF7D0] shrink-0" />
            )}
            <span className="h-4 w-px bg-white/25 shrink-0" />
            <span className="text-xs font-semibold text-white/85 whitespace-nowrap tabular-nums shrink-0">
              {selectedMess
                ? `${roleLabel ? `${roleLabel} · ` : ''}${bi(`${activeMemberCount} সদস্য`, `${activeMemberCount} members`)}`
                : bi(`${totalDesktopToolsCount}টি টুল`, `${totalDesktopToolsCount} tools`)}
            </span>
          </div>

          <div className="relative w-full max-w-md shrink-0">
            <Search className="w-4 h-4 text-[#5B6B62] dark:text-[#8DA297] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={bi('টুল খুঁজুন… (যেমন: মিটার, বুয়া, চুক্তি)', 'Search tools… (e.g. meters, cook, agreement)')}
              aria-label={bi('টুল খুঁজুন', 'Search tools')}
              className="w-full h-[50px] pl-10 pr-10 rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] text-sm text-[#14201A] dark:text-[#F0F5F2] placeholder:text-[#7A8A81] dark:placeholder:text-[#6E8278] focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 shadow-[0_1px_2px_rgba(11,93,59,0.03)]"
            />
            {isSearching && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={bi('সার্চ মুছুন', 'Clear search')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full hover:bg-[#EAF4EE] dark:hover:bg-[#1D3027] text-[#5B6B62] dark:text-[#9CB0A5] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Subtitle note clarifying sidebar items live on the left */}
        {!isSearching && (
          <div className="flex items-center justify-between gap-3 -mt-2 px-0.5 text-xs font-medium text-[#5B6B62] dark:text-[#9CB0A5]">
            <span className="truncate">
              {bi(
                'প্রধান পেজগুলো বামের সাইডবারে আছে — এখানে শুধু অতিরিক্ত সব টুল সাজানো রয়েছে।',
                'Primary navigation lives in the left sidebar — only additional tools are shown here.'
              )}
            </span>
            <span className="tabular-nums font-bold text-[#0B5D3B] dark:text-[#6EE7B7] whitespace-nowrap shrink-0">
              {bi(`মোট ${totalDesktopToolsCount}টি টুল`, `${totalDesktopToolsCount} tools`)}
            </span>
          </div>
        )}

        {/* Grouped 3-Column Tool Cards */}
        {desktopFilteredGroups.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-8 text-center space-y-3">
            <p className="text-sm font-semibold text-[#45564D] dark:text-[#CBD5CE]">
              {bi('কোনো মিল থাকা টুল পাওয়া যায়নি', 'No matching tool found')}
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="min-h-[42px] px-4 rounded-xl bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              {bi('সব টুল দেখুন', 'Show all tools')}
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {desktopFilteredGroups.map((group) => (
              <section key={group.id} className="space-y-3">
                <div className="flex items-baseline justify-between gap-3 px-0.5">
                  <div className="min-w-0">
                    <h2 className="text-[15px] font-bold text-[#14201A] dark:text-[#EDF4F0] truncate">
                      {group.title}
                    </h2>
                    <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] truncate">
                      {group.subtitle}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[#5B6B62] dark:text-[#8DA297] tabular-nums whitespace-nowrap shrink-0">
                    {group.items.length}
                  </span>
                </div>
                <div
                  className={`grid gap-3.5 items-stretch ${
                    group.items.length === 2 || group.items.length === 4
                      ? 'grid-cols-2'
                      : group.items.length === 10
                        ? 'grid-cols-2 xl:grid-cols-3'
                        : 'grid-cols-3'
                  }`}
                >
                  {group.items.map((item) => (
                    <DesktopToolCard key={item.id} item={item} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        {/* Inline Edit Mess form on desktop */}
        {!isSearching && selectedMess && isActiveManager && editing && (
          <form
            onSubmit={handleSaveEdit}
            noValidate
            className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#0B5D3B]/35 dark:border-[#24372D] shadow-soft p-5 space-y-4 max-w-2xl"
          >
            <h3 className="text-[15px] font-bold text-[#14201A] dark:text-[#F0F5F2]">
              {t('more.editMess')}
            </h3>
            {editError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] dark:bg-[#31171A] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] dark:text-[#FCA5A5] flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{editError}</span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-[#14201A] dark:text-[#EDF4F0] mb-1.5">
                  {bi('মেসের নাম', 'Mess name')}
                </label>
                <input
                  type="text"
                  required
                  maxLength={MESS_CONSTRAINTS.NAME_MAX}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  disabled={saving}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372D] text-[#14201A] dark:text-[#F0F5F2] text-sm focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#14201A] dark:text-[#EDF4F0] mb-1.5">
                  {bi('এলাকা / ঠিকানা', 'Area / address')}
                </label>
                <input
                  type="text"
                  maxLength={MESS_CONSTRAINTS.AREA_MAX}
                  value={editArea}
                  onChange={(e) => setEditArea(e.target.value)}
                  disabled={saving}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372D] text-[#14201A] dark:text-[#F0F5F2] text-sm focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>
            </div>
            <div className="flex gap-2.5">
              <button
                type="submit"
                disabled={saving || !isOnline}
                className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{t('common.save')}</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleCancelEdit}
                className="min-h-[44px] px-5 rounded-xl border border-[#E3E9E4] dark:border-[#24372D] hover:bg-[#F7F8F5] dark:hover:bg-[#192821] text-[#14201A] dark:text-[#F0F5F2] font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        )}

        {/* Manager Exit Requests Inbox (when active) */}
        {!isSearching && selectedMess && isActiveManager && user && (
          <ExitRequestsInboxCard
            mess={selectedMess}
            members={members}
            rooms={rooms}
            requests={exitRequests}
            managerUid={user.uid}
            managerName={profile?.name || user.displayName || bi('ম্যানেজার', 'Manager')}
            onUpdated={() => {
              void refreshMembers(selectedMess.id);
              void refreshMesses(selectedMess.id);
            }}
          />
        )}

        {/* Bottom 2-Col Balance: Past Messes & Leave/Create-Join */}
        {!isSearching && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            {groupedPastMesses.length > 0 && (
              <section className="xl:col-span-7 rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E3E9E4] dark:border-[#24372D] flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-[#14201A] dark:text-[#F0F5F2]">
                    {bi('পূর্বের মেস (শুধু ইতিহাস)', 'Past messes (read-only)')}
                  </span>
                  <span className="rounded-md bg-[#F1F5F2] dark:bg-[#1C2D24] px-2 py-0.5 text-[11px] font-bold text-[#45564D] dark:text-[#A3B8AD] tabular-nums">
                    {groupedPastMesses.length}
                  </span>
                </div>
                <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372D]">
                  {groupedPastMesses.slice(0, 3).map((item) => (
                    <div key={`dk-past-${item.messId}`} className="px-4 py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#14201A] dark:text-[#F0F5F2] truncate">{item.messName}</div>
                        <div className="text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums">
                          {item.joinDate ? formatDisplayDate(item.joinDate, lang) : '—'} — {item.leaveDate ? formatDisplayDate(item.leaveDate, lang) : bi('আগে', 'Earlier')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate(item.periodId ? `/app/archive/${item.messId}?period=${item.periodId}` : `/app/archive/${item.messId}`)}
                        className="min-h-[36px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372D] hover:bg-[#EAF4EE] text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {bi('ইতিহাস', 'View')}
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <div className={groupedPastMesses.length > 0 ? 'xl:col-span-5' : 'xl:col-span-12'}>
              {selectedMess && selectedMess.myStatus === 'active' && myMemberDoc ? (
                <button
                  type="button"
                  onClick={() => setExitSheetOpen(true)}
                  className="w-full min-h-[58px] rounded-2xl bg-[#FEF2F2]/80 dark:bg-[#2A1416] border border-red-200 dark:border-red-900/50 px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#FEE2E2]/80 dark:hover:bg-[#36181B] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-white dark:bg-[#3A1C1F] text-[#DC2626] dark:text-[#FCA5A5] border border-red-200/70 flex items-center justify-center shrink-0">
                      <LogOut className="w-5 h-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-[#DC2626] dark:text-[#FCA5A5]">
                        {bi('বিদায় নিন', 'Leave Mess')}
                      </span>
                      <span className="block text-xs text-[#7F1D1D]/80 dark:text-[#FCA5A5]/75 truncate">
                        {bi('চূড়ান্ত হিসাব দেখে বিদায় অনুরোধ পাঠান', 'Preview settlement slip & request exit')}
                      </span>
                    </span>
                  </span>
                  <ChevronRight className="w-5 h-5 text-[#DC2626] dark:text-[#FCA5A5] shrink-0" />
                </button>
              ) : !currentActiveMess ? (
                <div className="grid grid-cols-2 gap-3 max-w-lg">
                  <button
                    type="button"
                    onClick={() => navigate('/app/create-mess')}
                    className="min-h-[60px] rounded-2xl bg-[#0B5D3B] hover:bg-[#063D27] text-white px-4 flex items-center justify-center gap-2 font-bold text-sm shadow-soft transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{t('more.createMess')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/app/join')}
                    className="min-h-[60px] rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] hover:bg-[#F7F8F5] text-[#14201A] dark:text-[#F0F5F2] px-4 flex items-center justify-center gap-2 font-bold text-sm shadow-soft transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <QrCode className="w-4 h-4 text-[#F97316]" />
                    <span>{t('more.joinMess')}</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        )}
      </div>

      {/* ==================== MOBILE MORE LAUNCHER GRID (UNCHANGED, < lg) ==================== */}
      <div className="lg:hidden space-y-5">
      {/* 1 & 2. Compact Profile / Active Mess Hero Card + Instant Search (side-by-side on desktop) */}
      <div className="space-y-5 lg:space-y-0 lg:grid lg:grid-cols-12 lg:gap-4 lg:items-center">
        <section className="lg:col-span-7 rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white p-4 shadow-soft overflow-hidden">
          {selectedMess ? (
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                    <Home className="w-5 h-5 text-white" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h1 className="text-[17px] font-bold leading-snug truncate max-w-[200px] sm:max-w-[340px]">
                        {selectedMess.name}
                      </h1>
                      {selectedMess.verified && (
                        <span
                          title={bi('অ্যাডমিন যাচাইকৃত মেস', 'Admin Verified Mess')}
                          className="inline-flex items-center gap-0.5 rounded-md bg-white/20 px-1.5 py-0.5 text-[10px] font-bold text-[#BBF7D0] shrink-0"
                        >
                          <BadgeCheck className="w-3 h-3" />
                          <span>{bi('যাচাইকৃত', 'Verified')}</span>
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-white/85 tabular-nums">
                      {roleLabel && (
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                            selectedMess.myRole === 'manager'
                              ? 'bg-[#F97316] text-white'
                              : 'bg-white/15 text-white'
                          }`}
                        >
                          {roleLabel}
                        </span>
                      )}
                      <span>
                        {bi(`${activeMemberCount} জন সদস্য`, `${activeMemberCount} members`)}
                      </span>
                      {currentJoinDate && (
                        <span className="text-white/75">
                          • {bi('যোগ:', 'Joined:')} {formatDisplayDate(currentJoinDate, lang)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {selectedMess.myStatus === 'active' && (
                  <span className="rounded-md bg-white/15 border border-white/20 px-2 py-0.5 text-[10px] font-bold text-[#D1FAE5] shrink-0">
                    {bi('সক্রিয়', 'Active')}
                  </span>
                )}
              </div>

              {!selectedMess.verified && selectedMess.verifiedReason && isActiveManager && (
                <div className="rounded-xl bg-[#FFF7ED] text-[#9A3412] px-3 py-2 flex items-start gap-2 text-xs">
                  <AlertCircle className="w-4 h-4 text-[#F97316] shrink-0 mt-0.5" />
                  <span>
                    <strong>{bi('যাচাইকৃত ব্যাজ বাতিল:', 'Verified badge revoked:')}</strong>{' '}
                    {selectedMess.verifiedReason}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                <User className="w-5 h-5 text-white" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h1 className="text-[17px] font-bold leading-snug truncate">
                    {profile?.name || user?.displayName || bi('আমার অ্যাকাউন্ট', 'My Account')}
                  </h1>
                  {profile?.phoneVerified && (
                    <BadgeCheck className="w-4 h-4 text-[#BBF7D0] shrink-0" />
                  )}
                </div>
                <p className="text-xs text-white/80 mt-0.5">
                  {bi('বর্তমানে কোনো সক্রিয় মেস নেই', 'No active mess right now')}
                </p>
              </div>
            </div>
          )}
        </section>

        {/* 2. Instant Search Box */}
        <div className="relative lg:col-span-5">
          <Search className="w-4 h-4 text-[#5B6B62] dark:text-[#8DA297] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={bi('খুঁজুন... (যেমন: রিপোর্ট, WiFi, বাজার)', 'Search... (e.g. Report, WiFi, Bazar)')}
            aria-label={bi('অপশন খুঁজুন', 'Search options')}
            className="w-full min-h-[46px] lg:min-h-[52px] pl-10 pr-10 rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] text-[14px] text-[#14201A] dark:text-[#F0F5F2] placeholder:text-[#7A8A81] dark:placeholder:text-[#6E8278] focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 shadow-[0_1px_2px_rgba(11,93,59,0.03)]"
          />
          {isSearching && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={bi('সার্চ মুছুন', 'Clear search')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full hover:bg-[#EAF4EE] dark:hover:bg-[#1D3027] text-[#5B6B62] dark:text-[#9CB0A5] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Filtered Search Results View */}
      {isSearching ? (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[13px] font-bold text-[#45564D] dark:text-[#A3B8AD]">
              {bi('খুঁজে পাওয়া অপশন', 'Search results')}
            </h2>
            <span className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#8DA297] tabular-nums">
              {filteredResults.length}
            </span>
          </div>
          {filteredResults.length > 0 ? (
            <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5">
              {filteredResults.map((tile) => (
                <TileButton key={`search-${tile.id}`} tile={tile} />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-6 text-center space-y-2.5">
              <p className="text-sm font-semibold text-[#45564D] dark:text-[#CBD5CE]">
                {bi('কোনো অপশন পাওয়া যায়নি', 'No matching option found')}
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="min-h-[42px] px-4 rounded-xl bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                {bi('সব অপশন দেখুন', 'Show all options')}
              </button>
            </div>
          )}
        </section>
      ) : (
        <>
          {/* 3. Top Quick-Link Row (হিসাব, বাজার, সদস্য, রিপোর্ট) */}
          {quickLinks.length > 0 && (
            <section aria-label={bi('দ্রুত লিংক', 'Quick links')}>
              <div className={`grid ${quickGridCols} gap-2 sm:gap-2.5`}>
                {quickLinks.map((tile) => {
                  const Icon = tile.icon;
                  return (
                    <button
                      key={tile.id}
                      type="button"
                      onClick={tile.onClick}
                      className={`relative min-h-[72px] rounded-xl border p-2 flex flex-col items-center justify-center gap-1.5 text-center shadow-[0_1px_1px_rgba(11,93,59,0.03)] active:scale-[0.97] transition-all cursor-pointer ${
                        QUICK_TONE_CLASSES[tile.tone]
                      }`}
                    >
                      {tile.badgePulse ? (
                        <span
                          aria-hidden="true"
                          className="absolute top-1.5 right-1.5 w-4 h-3 rounded-full bg-[#EAF4EE] dark:bg-[#1C3328] animate-pulse"
                        />
                      ) : tile.badgeText ? (
                        <span
                          className={`absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold leading-none inline-flex items-center justify-center tabular-nums ${
                            BADGE_CLASSES[tile.badgeTone ?? 'orange']
                          }`}
                        >
                          {tile.badgeText}
                        </span>
                      ) : null}
                      <span
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          TONE_CLASSES[tile.tone]
                        }`}
                      >
                        <Icon className="w-[18px] h-[18px]" />
                      </span>
                      <span className="text-[12px] font-bold text-[#14201A] dark:text-[#EDF4F0] leading-tight line-clamp-1">
                        {tile.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 4. Exact Prompt 55 + 56 Grouped Icon-Grid Sections */}
          <GroupSection
            title={bi('আমার', 'My Space')}
            tiles={myTiles}
          />

          <GroupSection
            title={
              isActiveManager
                ? bi('মেস পরিচালনা', 'Mess Management')
                : bi('মেস ও তথ্য', 'Mess & Info')
            }
            tiles={managementTiles}
          />

          <GroupSection
            title={bi('খাবার ও বাজার', 'Food & Market')}
            tiles={foodBazarTiles}
          />

          <GroupSection
            title={bi('টাকা-পয়সা', 'Money & Bills')}
            tiles={moneyTiles}
          />

          <GroupSection
            title={bi('কমিউনিটি', 'Community')}
            tiles={communityTiles}
          />

          <GroupSection
            title={bi('সেবা', 'Services')}
            tiles={serviceTiles}
          />

          <GroupSection
            title={bi('রিপোর্ট', 'Reports')}
            tiles={reportTiles}
          >
            {/* Merged Read-Only Past Messes & History Card inside রিপোর্ট (Prompt 51 & 56) */}
            <section className="mt-2.5 rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft overflow-hidden">
              <div className="px-4 py-3.5 border-b border-[#E3E9E4] dark:border-[#24372D] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[14px] font-bold text-[#14201A] dark:text-[#F0F5F2]">
                    {bi('আমার ইতিহাস / পূর্বের মেস', 'My History & Past Messes')}
                  </h3>
                  <p className="text-[11px] font-medium text-[#5B6B62] dark:text-[#9CB0A5]">
                    {bi('পুরনো মেস — শুধু ইতিহাস দেখা যাবে', 'Old mess — read-only history')}
                  </p>
                </div>
                {groupedPastMesses.length > 0 && (
                  <span className="rounded-md bg-[#F1F5F2] dark:bg-[#1C2D24] px-2 py-0.5 text-[11px] font-bold text-[#45564D] dark:text-[#A3B8AD] tabular-nums">
                    {bi(
                      `পূর্বের ${groupedPastMesses.length} টি`,
                      `${groupedPastMesses.length} past`
                    )}
                  </span>
                )}
              </div>

              {groupedPastMesses.length > 0 ? (
                <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372D]">
                  {groupedPastMesses.map((item) => (
                    <div
                      key={item.messId}
                      className="px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[13px] font-bold text-[#14201A] dark:text-[#F0F5F2] truncate">
                            {item.messName}
                          </span>
                          <span className="rounded-md bg-[#F1F5F2] dark:bg-[#1C2D24] text-[#5B6B62] dark:text-[#9CB0A5] px-1.5 py-0.5 text-[10px] font-semibold">
                            {bi('শুধু ইতিহাস', 'History only')}
                          </span>
                          {item.count > 1 && (
                            <span className="rounded-md bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] px-1.5 py-0.5 text-[10px] font-bold tabular-nums">
                              {bi(`${item.count} মেয়াদ`, `${item.count} stays`)}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#5B6B62] dark:text-[#9CB0A5] tabular-nums">
                          {item.joinDate ? formatDisplayDate(item.joinDate, lang) : '—'} —{' '}
                          {item.leaveDate ? formatDisplayDate(item.leaveDate, lang) : bi('আগে', 'Earlier')}{' '}
                          • {getMembershipRoleLabel(item.role, lang)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          navigate(
                            item.periodId
                              ? `/app/archive/${item.messId}?period=${item.periodId}`
                              : `/app/archive/${item.messId}`
                          )
                        }
                        className="min-h-[40px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372D] hover:bg-[#EAF4EE] dark:hover:bg-[#172B21] text-[11px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {bi('ইতিহাস দেখুন', 'View')}
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="px-4 py-3 text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                  {bi('পুরনো কোনো মেসের ইতিহাস নেই।', 'No past mess history yet.')}
                </div>
              )}

              {groupedPastMesses.length > 0 && (
                <div className="px-4 py-2 bg-[#F7F8F5] dark:bg-[#0D1612] border-t border-[#E3E9E4] dark:border-[#24372D] text-[11px] text-[#5B6B62] dark:text-[#9CB0A5]">
                  {bi(
                    'পুরনো মেসে সরাসরি ফিরে যাওয়া যাবে না। পুনরায় যোগ দিতে বর্তমান মেস থেকে বিদায় নিয়ে ম্যানেজারের QR কোড বা ইনভাইট লিংকের মাধ্যমে অনুমোদনসহ আবেদন করতে হবে।',
                    'You cannot switch back into an old mess. To rejoin, exit your current mess first and apply again using the manager’s QR code or invite link with approval.'
                  )}
                </div>
              )}

              <div
                className={`border-t border-[#E3E9E4] dark:border-[#24372D] grid ${
                  selectedMess ? 'grid-cols-2 divide-x divide-[#E3E9E4] dark:divide-[#24372D]' : 'grid-cols-1'
                }`}
              >
                <button
                  type="button"
                  onClick={() => navigate('/app/my-history')}
                  className="min-h-[52px] px-3.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#F7F8F5] dark:hover:bg-[#192821] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="w-8 h-8 rounded-xl bg-[#EAF4EE] dark:bg-[#173025] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
                      <History className="w-4 h-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[12px] font-bold text-[#14201A] dark:text-[#F0F5F2] leading-tight truncate">
                        {bi('আমার ইতিহাস', 'My History')}
                      </span>
                      <span className="block text-[10px] text-[#5B6B62] dark:text-[#9CB0A5] truncate">
                        {bi('টাইমলাইন ও PDF', 'Timeline & PDF')}
                      </span>
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#5B6B62] dark:text-[#8DA297] shrink-0" />
                </button>

                {selectedMess && (
                  <button
                    type="button"
                    onClick={() => navigate(`/app/history${messQuery}`)}
                    className="min-h-[52px] px-3.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#F7F8F5] dark:hover:bg-[#192821] transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="w-8 h-8 rounded-xl bg-[#F1F5F2] dark:bg-[#1E2C25] text-[#475569] dark:text-[#CBD5E1] flex items-center justify-center shrink-0">
                        <CalendarDays className="w-4 h-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[12px] font-bold text-[#14201A] dark:text-[#F0F5F2] leading-tight truncate">
                          {bi('হিসাব ইতিহাস', 'Month History')}
                        </span>
                        <span className="block text-[10px] text-[#5B6B62] dark:text-[#9CB0A5] truncate">
                          {bi('মাসওয়ারি রিপোর্ট', 'Past months')}
                        </span>
                      </span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#5B6B62] dark:text-[#8DA297] shrink-0" />
                  </button>
                )}
              </div>
            </section>
          </GroupSection>

          {/* Manager-only Pending Member Exit Requests Inbox */}
          {selectedMess && isActiveManager && user && (
            <ExitRequestsInboxCard
              mess={selectedMess}
              members={members}
              rooms={rooms}
              requests={exitRequests}
              managerUid={user.uid}
              managerName={profile?.name || user.displayName || bi('ম্যানেজার', 'Manager')}
              onUpdated={() => {
                void refreshMembers(selectedMess.id);
                void refreshMesses(selectedMess.id);
              }}
            />
          )}

          {/* 5. Create Mess + Join Mess (ONLY when NOT active in any mess — Prompt 52) */}
          {(() => {
            if (currentActiveMess) {
              const isCurrentMgr = currentActiveMess.myRole === 'manager';
              const myActiveMemId =
                members.find((m) => m.uid === user?.uid && m.status === 'active')?.id ?? user?.uid;
              return (
                <section
                  role="note"
                  className="rounded-2xl bg-[#FFF7ED] dark:bg-[#2A1D12] border border-[#F97316]/30 dark:border-[#F97316]/40 shadow-soft p-4 space-y-2.5"
                >
                  <p className="text-[12px] font-semibold text-[#9A3412] dark:text-[#FDBA74] leading-relaxed">
                    {bi(
                      `আপনি এখন «${currentActiveMess.name}» মেসে সক্রিয় আছেন। একই সময়ে একটি মেসেই থাকা যাবে — নতুন মেস তৈরি করতে বা অন্য মেসের আমন্ত্রণ গ্রহণ করতে হলে আগে বর্তমান মেসের বিদায় হিসাব সম্পন্ন করুন।`,
                      `You are currently active in "${currentActiveMess.name}". Only one active mess is allowed — complete exit settlement from your current mess before creating a new mess or accepting another manager's invite.`
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      navigate(
                        isCurrentMgr
                          ? '/app/polls?tab=election'
                          : myActiveMemId
                            ? getMemberDetailPath(myActiveMemId, members)
                            : '/app/my'
                      )
                    }
                    className="min-h-[42px] px-3.5 rounded-xl bg-white dark:bg-[#19231E] border border-[#F97316]/35 text-[#C2410C] dark:text-[#FDBA74] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap hover:bg-[#FFEDD5]/60 dark:hover:bg-[#352417] transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 shrink-0" />
                    <span>
                      {isCurrentMgr
                        ? bi('দায়িত্ব হস্তান্তর ও বিদায় প্রক্রিয়া', 'Handover & exit process')
                        : bi('বিদায় প্রক্রিয়া শুরু করুন', 'Start exit process')}
                    </span>
                  </button>
                </section>
              );
            }
            return (
              <section className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => navigate('/app/create-mess')}
                  className="min-h-[78px] rounded-2xl bg-[#0B5D3B] hover:bg-[#063D27] text-white p-3.5 flex flex-col items-center justify-center gap-1.5 shadow-soft transition-colors cursor-pointer"
                >
                  <Plus className="w-5 h-5" />
                  <span className="text-[13px] font-bold">{t('more.createMess')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/app/join')}
                  className="min-h-[78px] rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] hover:bg-[#F7F8F5] dark:hover:bg-[#192821] text-[#14201A] dark:text-[#F0F5F2] p-3.5 flex flex-col items-center justify-center gap-1.5 shadow-soft transition-colors cursor-pointer"
                >
                  <QrCode className="w-5 h-5 text-[#F97316]" />
                  <span className="text-[13px] font-bold">{t('more.joinMess')}</span>
                </button>
              </section>
            );
          })()}

          {/* 7. Settings Group (all settings items together at bottom) */}
          <GroupSection title={bi('সেটিংস', 'Settings')} tiles={settingsTiles}>
            {selectedMess && isActiveManager && editing && (
              <form
                onSubmit={handleSaveEdit}
                noValidate
                className="mt-2.5 rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] shadow-soft p-4 sm:p-5 space-y-4"
              >
                <h3 className="text-[15px] font-bold text-[#14201A] dark:text-[#F0F5F2]">
                  {t('more.editMess')}
                </h3>

                {editError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-[#FEF2F2] dark:bg-[#31171A] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] dark:text-[#FCA5A5] flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{editError}</span>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="edit-mess-name"
                    className="block text-sm font-semibold text-[#14201A] dark:text-[#EDF4F0] mb-1.5"
                  >
                    {bi('মেসের নাম', 'Mess name')}
                  </label>
                  <input
                    id="edit-mess-name"
                    type="text"
                    required
                    maxLength={MESS_CONSTRAINTS.NAME_MAX}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    disabled={saving}
                    className="w-full min-h-[46px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372D] text-[#14201A] dark:text-[#F0F5F2] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-mess-area"
                    className="block text-sm font-semibold text-[#14201A] dark:text-[#EDF4F0] mb-1.5"
                  >
                    {bi('এলাকা / ঠিকানা', 'Area / address')}
                  </label>
                  <input
                    id="edit-mess-area"
                    type="text"
                    maxLength={MESS_CONSTRAINTS.AREA_MAX}
                    value={editArea}
                    onChange={(e) => setEditArea(e.target.value)}
                    disabled={saving}
                    className="w-full min-h-[46px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372D] text-[#14201A] dark:text-[#F0F5F2] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                  />
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <button
                    type="submit"
                    disabled={saving || !isOnline}
                    className="flex-1 min-h-[46px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{t('common.save')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleCancelEdit}
                    className="flex-1 min-h-[46px] px-5 rounded-xl border border-[#E3E9E4] dark:border-[#24372D] hover:bg-[#F7F8F5] dark:hover:bg-[#192821] text-[#14201A] dark:text-[#F0F5F2] font-semibold text-sm transition-colors cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </form>
            )}
          </GroupSection>

          {/* 8. Separate Red Exit Action at Very Bottom */}
          {selectedMess && selectedMess.myStatus === 'active' && myMemberDoc && (
            <section className="pt-2">
              <button
                type="button"
                onClick={() => setExitSheetOpen(true)}
                className="w-full min-h-[58px] rounded-2xl bg-[#FEF2F2]/80 dark:bg-[#2A1416] border border-red-200 dark:border-red-900/50 px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#FEE2E2]/80 dark:hover:bg-[#36181B] active:scale-[0.99] transition-all cursor-pointer"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-xl bg-white dark:bg-[#3A1C1F] text-[#DC2626] dark:text-[#FCA5A5] border border-red-200/70 dark:border-red-800/40 flex items-center justify-center shrink-0">
                    <LogOut className="w-5 h-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[14px] font-bold text-[#DC2626] dark:text-[#FCA5A5]">
                      {bi('বিদায় নিন', 'Leave Mess')}
                    </span>
                    <span className="block text-[11px] font-medium text-[#7F1D1D]/80 dark:text-[#FCA5A5]/75 truncate">
                      {myOpenExitReq?.status === 'pending'
                        ? bi('অনুরোধ পর্যালোচনার অপেক্ষায়', 'Exit request pending review')
                        : myOpenExitReq?.status === 'returned'
                          ? bi('সংশোধনের জন্য ফেরত পাঠানো হয়েছে', 'Sent back — tap to revise')
                          : bi(
                              'চূড়ান্ত হিসাব দেখে বিদায় অনুরোধ পাঠান',
                              'Preview settlement slip & request exit'
                            )}
                    </span>
                  </span>
                </span>
                <ChevronRight className="w-5 h-5 text-[#DC2626] dark:text-[#FCA5A5] shrink-0" />
              </button>
            </section>
          )}
        </>
      )}
      </div>

      {/* Member Exit Request Sheet (Prompt 34) */}
      {exitSheetOpen && selectedMess && myMemberDoc && user && (
        <MemberExitRequestSheet
          mess={selectedMess}
          myMember={myMemberDoc}
          members={members}
          rooms={rooms}
          existingRequests={exitRequests}
          userUid={user.uid}
          onClose={() => setExitSheetOpen(false)}
          onExitCompleted={() => {
            setExitSheetOpen(false);
            void refreshMesses();
            navigate('/app/my-history', { replace: true });
          }}
        />
      )}

      {/* Self Performance / Public Profile Modal */}
      {perfModalOpen && user && (
        <PublicProfilePerformanceModal
          userId={user.uid}
          userName={profile?.name || user.displayName || bi('আমি', 'Me')}
          mode="self"
          subtitle={
            selectedMess
              ? `${selectedMess.name}${roleLabel ? ` · ${roleLabel}` : ''}`
              : bi('আমার পারফরম্যান্স রিপোর্ট', 'My Performance Report')
          }
          onClose={() => setPerfModalOpen(false)}
        />
      )}

      {/* Manager-only Invite QR / Link Modal */}
      {inviteModalOpen && selectedMess && isActiveManager && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/55 p-0 sm:p-4"
          onClick={() => setInviteModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372D] shadow-2xl max-h-[90vh] overflow-y-auto p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                  {bi('আমন্ত্রণ QR ও লিংক', 'Invite QR & Link')}
                </h2>
                <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5]">
                  {bi(
                    'নতুন সদস্যকে শুধুমাত্র এই QR/লিংকের মাধ্যমে অনুমোদনসহ যোগ করান।',
                    'Add new members only via this invite QR/link with approval.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInviteModalOpen(false)}
                aria-label={bi('বন্ধ করুন', 'Close')}
                className="w-9 h-9 rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] text-[#14201A] dark:text-[#F0F5F2] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <InviteCard mess={selectedMess} />
          </div>
        </div>
      )}

      {/* Advance / Security Deposit Modal */}
      {advanceModalOpen && selectedMess && user && (
        isActiveManager ? (
          <MessAdvanceSummaryModal
            messId={selectedMess.id}
            members={members}
            advances={messAdvances}
            toLetDrafts={toLetDrafts}
            initialTab="advances"
            onClose={() => setAdvanceModalOpen(false)}
          />
        ) : myMemberDoc ? (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/55 p-0 sm:p-4"
            onClick={() => setAdvanceModalOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372D] shadow-2xl max-h-[90vh] overflow-y-auto p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-[#14201A] dark:text-[#F0F5F2]">
                  {bi('আমার অগ্রিম ও সিকিউরিটি', 'My Advance & Security')}
                </h2>
                <button
                  type="button"
                  onClick={() => setAdvanceModalOpen(false)}
                  aria-label={bi('বন্ধ করুন', 'Close')}
                  className="w-9 h-9 rounded-xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] text-[#14201A] dark:text-[#F0F5F2] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <MemberAdvanceSection
                messId={selectedMess.id}
                member={myMemberDoc}
                isManager={false}
                viewerUid={user.uid}
                viewerName={profile?.name || user.displayName || bi('সদস্য', 'Member')}
              />
            </div>
          </div>
        ) : null
      )}

      {/* Seat Matching Alert Sheet */}
      {seatAlertOpen && user && (
        <SeatAlertSheet
          uid={user.uid}
          lang={lang}
          defaultArea={selectedMess?.area || ''}
          onClose={() => setSeatAlertOpen(false)}
        />
      )}
    </div>
  );
};
