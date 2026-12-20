import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  BadgeCheck,
  BedDouble,
  CalendarDays,
  Scale,
  HandCoins,
  Check,
  ChevronRight,
  ClipboardList,
  Compass,
  DoorOpen,
  FileText,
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
  Search,
  Settings,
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
  ChefHat,
  Droplets,
  Zap,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { appendAuditLog } from '../lib/auditService';
import type { ChatUnreadSummary } from '../lib/chatEngine';
import { subscribeChatUnreadSummary } from '../lib/chatService';
import {
  countOpenOrInProgressComplaints,
  type ComplaintTicket,
} from '../lib/complaintsEngine';
import { subscribeMessComplaints } from '../lib/complaintsService';
import { formatDisplayDate } from '../lib/dateUtils';
import {
  getMembershipRoleLabel,
  resolveEffectivePeriodRole,
} from '../lib/membershipPeriodEngine';
import { MESS_CONSTRAINTS, updateMessInfo } from '../lib/messService';
import { ExitRequestsInboxCard } from './ExitRequestsInboxCard';
import { MemberExitRequestSheet } from './MemberExitRequestSheet';
import type { ExitRequestRecord } from '../lib/exitFlowEngine';
import { subscribeMessExitRequests } from '../lib/exitFlowService';

export const MoreTabView: React.FC = () => {
  const { user, profile } = useAuth();
  const {
    messes,
    archivedMesses,
    membershipPeriods,
    selectedMess,
    members,
    rooms,
    membersLoading,
    selectMess,
    patchLocalMess,
    refreshMesses,
    refreshMembers,
  } = useMess();
  const { isOnline } = useOfflineSync();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();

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

  const handleSwitchMess = async (messId: string, messName: string) => {
    if (selectedMess?.id === messId) return;
    await selectMess(messId);
    navigate(`/app/more?mess=${messId}`, { replace: true });
    showToast(bi(`মেস বদলানো হয়েছে: ${messName}`, `Switched mess: ${messName}`));
  };

  const handleOpenEdit = () => {
    if (!selectedMess) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setEditName(selectedMess.name);
    setEditArea(selectedMess.area);
    setEditError(null);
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
          actorName: profile?.name ?? user.displayName ?? 'ম্যানেজার',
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

  const messQuery = selectedMess ? `?mess=${selectedMess.id}` : '';
  const isActiveManager = Boolean(
    selectedMess &&
      selectedMess.myRole === 'manager' &&
      selectedMess.myStatus === 'active'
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

  const pastPeriods = useMemo(
    () => membershipPeriods.filter((p) => p.status === 'left'),
    [membershipPeriods]
  );
  const activePeriod = useMemo(
    () =>
      selectedMess
        ? membershipPeriods.find(
            (p) => p.messId === selectedMess.id && p.status === 'active'
          ) ?? null
        : null,
    [membershipPeriods, selectedMess]
  );
  const currentEffectiveRole = selectedMess
    ? resolveEffectivePeriodRole(selectedMess.myRole, selectedMess.myIsHelper)
    : 'member';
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
              r.memberUid === user.uid &&
              (r.status === 'pending' || r.status === 'returned')
          ) ?? null
        : null,
    [exitRequests, user]
  );

  return (
    <div className="space-y-6">
      {/* 0a. Featured Mess Feed Entry (Always accessible for all audiences) */}
      <section>
        <button
          type="button"
          onClick={() => navigate(`/app/feed${messQuery}`)}
          className="w-full rounded-2xl bg-gradient-to-r from-[#0B5D3B] to-[#063D27] text-white p-4 sm:p-5 flex items-center justify-between gap-3 text-left shadow-soft hover:opacity-95 transition-opacity cursor-pointer"
        >
          <span className="flex items-center gap-3.5 min-w-0">
            <span className="w-11 h-11 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <Compass className="w-5 h-5 text-[#FDBA74]" />
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-2">
                <span className="text-[16px] font-bold leading-snug">
                  {bi('মেস ফিড', 'Mess Feed')}
                </span>
                <span className="rounded-md bg-[#F97316] px-2 py-0.5 text-[10px] font-bold text-white">
                  {bi('সিট ও টিপস', 'Seats & Tips')}
                </span>
              </span>
              <span className="block text-xs text-white/85 mt-0.5 truncate">
                {bi(
                  'খালি সিট/রুম, "সিট খুঁজছি" পোস্ট ও মেস টিপস',
                  'Vacant seats, looking posts & mess tips'
                )}
              </span>
            </span>
          </span>
          <ChevronRight className="w-5 h-5 text-white/85 shrink-0" />
        </button>
      </section>

      {/* 0. App Settings (Always accessible even without a mess) */}
      <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
        <button
          type="button"
          onClick={() => navigate(`/app/settings${messQuery}`)}
          className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-5 h-5" />
            </span>
            <span className="flex items-center gap-2 min-w-0">
              <span className="block text-[15px] font-bold text-[#14201A]">
                {t('settings.title')}
              </span>
              {profile?.phoneVerified && (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#0B5D3B] text-white px-2 py-0.5 text-[10px] font-bold shrink-0">
                  <BadgeCheck className="w-3 h-3" />
                  <span>{bi('মোবাইল যাচাইকৃত', 'Verified')}</span>
                </span>
              )}
            </span>
          </span>
          <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
        </button>
      </section>

      {/* 1. Selected Mess Management Links */}
      {selectedMess && (
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft divide-y divide-[#E3E9E4] overflow-hidden">
          <button
            type="button"
            onClick={() => navigate(`/app/my${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                <User className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-bold text-[#14201A]">
                  {bi('আমার স্ক্রিন', 'My Dashboard')}
                </span>
                <span className="block text-xs font-medium text-[#5B6B62]">
                  {bi('আমার হিসাব, মিল, বাজার ও জমা', 'My balance, meals, bazar & deposits')}
                </span>
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>

          {selectedMess.verified && (
            <div className="px-5 py-2.5 bg-[#EAF4EE]/70 flex items-center gap-2 text-xs text-[#063D27] font-semibold">
              <BadgeCheck className="w-4 h-4 text-[#0B5D3B] shrink-0" />
              <span>{bi('অ্যাডমিন যাচাইকৃত মেস (Verified Mess)', 'Admin Verified Mess')}</span>
            </div>
          )}
          {!selectedMess.verified && selectedMess.verifiedReason && isActiveManager && (
            <div className="px-5 py-2.5 bg-[#FFF7ED] flex items-start gap-2 text-xs text-[#9A3412]">
              <AlertCircle className="w-4 h-4 text-[#F97316] shrink-0 mt-0.5" />
              <span>
                <strong>{bi('মেস যাচাইকৃত ব্যাজ বাতিল:', 'Verified badge revoked:')}</strong>{' '}
                {selectedMess.verifiedReason}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              const target =
                !isActiveManager && myMemberDoc
                  ? `/app/members/${myMemberDoc.id}${messQuery}#agreement`
                  : `/app/members${messQuery}`;
              navigate(target);
            }}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-bold text-[#14201A]">
                  {bi('ডিজিটাল চুক্তিপত্র', 'Digital Agreements')}
                </span>
                <span className="block text-xs font-medium text-[#5B6B62]">
                  {isActiveManager
                    ? bi('সদস্যদের ভাড়া ও নিয়মের চুক্তি ও PDF', 'Member terms, confirmations & PDF')
                    : bi('আপনার চুক্তিপত্র দেখুন ও নিশ্চিত করুন', 'Review & confirm your agreement')}
                </span>
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => navigate(`/app/members${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-bold text-[#14201A]">
                  {t('more.members')}
                </span>
                <span className="block text-xs font-medium text-[#5B6B62] tabular-nums">
                  {bi(`সক্রিয় ${activeMemberCount} জন`, `${activeMemberCount} active`)}
                </span>
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => navigate(`/app/rooms${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                <BedDouble className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-bold text-[#14201A]">
                  {t('more.rooms')}
                </span>
                {rooms.length > 0 && (
                  <span className="block text-xs font-medium text-[#5B6B62] tabular-nums">
                    {bi(`${rooms.length} টি`, `${rooms.length}`)}
                  </span>
                )}
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => navigate(`/app/notices${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                <Megaphone className="w-5 h-5" />
              </span>
              <span className="block text-[15px] font-bold text-[#14201A]">
                {t('more.notices')}
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>

          {selectedMess.myStatus === 'active' && !selectedMess.deactivated && (
            <button
              type="button"
              onClick={() =>
                navigate(`/app/chat${messQuery}`, {
                  state: { backTo: `/app/more${messQuery}` },
                })
              }
              className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                  <MessageCircle className="w-5 h-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-bold text-[#14201A]">
                    {t('more.chat')}
                  </span>
                  <span className="block text-xs font-medium text-[#5B6B62]">
                    {selectedMess.chatEnabled === false
                      ? bi('চ্যাট বন্ধ আছে', 'Chat disabled')
                      : selectedMess.chatManagerOnly
                        ? bi('শুধু ম্যানেজার লিখবেন', 'Manager-only mode')
                        : bi('মেস সদস্যদের গ্রুপ চ্যাট', 'Mess group chat')}
                  </span>
                </span>
              </span>
              <span className="flex items-center gap-2 shrink-0">
                {!chatUnread.ready ? (
                  <span className="w-8 h-5 rounded-full bg-[#EAF4EE] animate-pulse" />
                ) : chatUnread.unreadCount > 0 ? (
                  <span className="rounded-full bg-[#F97316] text-white px-2.5 py-0.5 text-xs font-bold tabular-nums">
                    {chatUnread.hasMoreThanLimit ? '50+' : chatUnread.unreadCount}
                  </span>
                ) : null}
                <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
              </span>
            </button>
          )}

          {!selectedMess.deactivated && (
            <button
              type="button"
              onClick={() =>
                navigate(`/app/polls${messQuery}`, {
                  state: { backTo: `/app/more${messQuery}` },
                })
              }
              className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                  <Vote className="w-5 h-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-bold text-[#14201A]">
                    {t('more.polls')}
                  </span>
                  <span className="block text-xs font-medium text-[#5B6B62]">
                    {bi('ভোট, মতামত ও ম্যানেজার নির্বাচন', 'Polls & manager election')}
                  </span>
                </span>
              </span>
              <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
            </button>
          )}

          {selectedMess.myStatus === 'active' && (
            <button
              type="button"
              onClick={() =>
                navigate(`/app/meetings${messQuery}`, {
                  state: { backTo: `/app/more${messQuery}` },
                })
              }
              className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                  <Video className="w-5 h-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-bold text-[#14201A]">
                    {t('more.meetings')}
                  </span>
                  <span className="block text-xs font-medium text-[#5B6B62]">
                    {bi('সময়সূচি, যোগ দেওয়ার লিংক ও সিদ্ধান্ত', 'Schedule, join link & minutes')}
                  </span>
                </span>
              </span>
              <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
            </button>
          )}

          {selectedMess.myStatus === 'active' && (
            <button
              type="button"
              onClick={() => navigate(`/app/duty${messQuery}`)}
              className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                  <ClipboardList className="w-5 h-5" />
                </span>
                <span className="block text-[15px] font-bold text-[#14201A]">
                  {t('more.duty')}
                </span>
              </span>
              <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
            </button>
          )}

          {selectedMess.myStatus === 'active' && (
            <button
              type="button"
              onClick={() =>
                navigate(`/app/menu${messQuery}`, {
                  state: { backTo: `/app/more${messQuery}` },
                })
              }
              className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                  <UtensilsCrossed className="w-5 h-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-bold text-[#14201A]">
                    {bi('খাবারের মেনু ও রেটিং', 'Menu & Food Ratings')}
                  </span>
                  <span className="block text-xs font-medium text-[#5B6B62]">
                    {bi(
                      'সাপ্তাহিক মেনু, বিশেষ খাবার ও গোপন রেটিং',
                      'Weekly menu, special meals & anonymous ratings'
                    )}
                  </span>
                </span>
              </span>
              <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
            </button>
          )}

          <button
            type="button"
            onClick={() => navigate(`/app/bazar-booking${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                <CalendarDays className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-bold text-[#14201A]">
                  {t('more.bazarBooking')}
                </span>
                <span className="block text-xs font-medium text-[#5B6B62]">
                  {bi('ক্যালেন্ডার ও আগাম বুকিং', 'Calendar & upcoming shoppers')}
                </span>
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() =>
              navigate(`/app/inventory${messQuery}`, {
                state: { backTo: `/app/more${messQuery}` },
              })
            }
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                <Package className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-bold text-[#14201A]">
                  {bi('মজুদ ও বাজার তালিকা', 'Kitchen Stock & Shopping List')}
                </span>
                <span className="block text-xs font-medium text-[#5B6B62]">
                  {bi(
                    'রান্নাঘরের মজুদ, কম হলে সতর্কতা ও বাজারের লিস্ট',
                    'Pantry stock, low-stock alerts & smart shopping list'
                  )}
                </span>
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>

          {isActiveManager && !selectedMess.deactivated && (
            <button
              type="button"
              onClick={() => navigate(`/app/to-let${messQuery}`)}
              className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                  <DoorOpen className="w-5 h-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-bold text-[#14201A]">
                    {bi('সিট খালি পোস্ট', 'Post Vacant Seat')}
                  </span>
                  <span className="block text-xs font-medium text-[#5B6B62]">
                    {bi(
                      'ফ্রি To-Let পোস্ট দিন ও জিজ্ঞাসার উত্তর দিন',
                      'Publish free To-Let posts & reply to enquiries'
                    )}
                  </span>
                </span>
              </span>
              <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
            </button>
          )}

          <button
            type="button"
            onClick={() => navigate('/find-seat')}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                <Search className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-bold text-[#14201A]">
                  {bi('সিট খুঁজুন', 'Find a Seat')}
                </span>
                <span className="block text-xs font-medium text-[#5B6B62]">
                  {bi(
                    'এলাকা ও ভাড়া অনুযায়ী খালি মেস সিট/রুম খুঁজুন',
                    'Browse vacant mess seats & rooms by area and rent'
                  )}
                </span>
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>

          {selectedMess.myStatus === 'active' && !selectedMess.deactivated && (
            <button
              type="button"
              onClick={() => navigate(`/app/complaints${messQuery}`)}
              className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                  <Wrench className="w-5 h-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-bold text-[#14201A]">
                    {bi('অভিযোগ ও মেরামত', 'Complaints & Maintenance')}
                  </span>
                  <span className="block text-xs font-medium text-[#5B6B62]">
                    {bi(
                      'পানি, বিদ্যুৎ, ওয়াইফাই সমস্যা ও মেরামত খরচ',
                      'Water, power, WiFi tickets & repair costs'
                    )}
                  </span>
                </span>
              </span>
              <span className="flex items-center gap-2 shrink-0">
                {isManagerOrHelper &&
                  (!complaintsReady ? (
                    <span className="w-8 h-5 rounded-full bg-[#FFF7ED] animate-pulse" />
                  ) : openComplaintCount > 0 ? (
                    <span className="rounded-full bg-[#F97316] text-white px-2.5 py-0.5 text-xs font-bold tabular-nums">
                      {openComplaintCount}
                    </span>
                  ) : null)}
                <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
              </span>
            </button>
          )}

          {selectedMess.myStatus === 'active' && !selectedMess.deactivated && (
            <button
              type="button"
              onClick={() => navigate(`/app/emergency${messQuery}`)}
              className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center shrink-0">
                  <Siren className="w-5 h-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-bold text-[#14201A]">
                    {bi('জরুরি সাহায্য ও তথ্য', 'Emergency Help & Contacts')}
                  </span>
                  <span className="block text-xs font-medium text-[#5B6B62]">
                    {bi(
                      'SOS সতর্কবার্তা, জরুরি যোগাযোগ, অসুস্থ ছুটি ও হাসপাতাল নম্বর',
                      'SOS alert, emergency contacts, sick leave & hospital numbers'
                    )}
                  </span>
                </span>
              </span>
              <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
            </button>
          )}

          {selectedMess.myStatus === 'active' && !selectedMess.deactivated && (
            <button
              type="button"
              onClick={() => navigate(`/app/visitor-log${messQuery}`)}
              className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                  <UserCheck className="w-5 h-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-bold text-[#14201A]">
                    {bi('অতিথি লগ', 'Visitor Log')}
                  </span>
                  <span className="block text-xs font-medium text-[#5B6B62]">
                    {bi(
                      'অতিথির প্রবেশ-বিদায় ও অতিথি মিল যোগ',
                      'Guest check-in/out & quick guest meal link'
                    )}
                  </span>
                </span>
              </span>
              <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
            </button>
          )}

          <button
            type="button"
            onClick={() => navigate(`/app/deposits${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                <Wallet className="w-5 h-5" />
              </span>
              <span className="block text-[15px] font-bold text-[#14201A]">
                {t('more.deposits')}
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => navigate(`/app/fixed-costs${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                <ReceiptText className="w-5 h-5" />
              </span>
              <span className="block text-[15px] font-bold text-[#14201A]">
                {t('more.fixedCosts')}
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => navigate(`/app/utility-meters${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                <Zap className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-bold text-[#14201A]">
                  {bi('মিটার বিল ভাগ', 'Utility Meter Split')}
                </span>
                <span className="block text-xs font-medium text-[#5B6B62]">
                  {bi(
                    'বিদ্যুৎ, গ্যাস, পানি মিটার রিডিং ও বিল ভাগ',
                    'Electricity, gas & water meter bill split'
                  )}
                </span>
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>
          <button
            type="button"
            onClick={() => navigate(`/app/cook-salary${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                <ChefHat className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-bold text-[#14201A]">
                  {bi('বুয়ার বেতন ও হাজিরা', 'Cook Salary & Attendance')}
                </span>
                <span className="block text-xs font-medium text-[#5B6B62]">
                  {bi(
                    'দৈনিক হাজিরা, অগ্রিম, কর্তন ও বেতন হিসাব ভাগ',
                    'Daily attendance, advances, deduction & salary split'
                  )}
                </span>
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>
          <button
            type="button"
            onClick={() => navigate(`/app/water-wifi-keys${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#E0F2FE] text-[#0369A1] flex items-center justify-center shrink-0">
                <Droplets className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-bold text-[#14201A]">
                  {bi('পানি, WiFi ও চাবি', 'Water, WiFi & Keys')}
                </span>
                <span className="block text-xs font-medium text-[#5B6B62]">
                  {bi(
                    'মোটর ডিউটি, WiFi বিল ও পাসওয়ার্ড, চাবি হস্তান্তর',
                    'Motor duty, WiFi password & bill, key handover'
                  )}
                </span>
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>
          <button
            type="button"
            onClick={() => navigate(`/app/price-compare${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                <ShoppingBasket className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-bold text-[#14201A]">
                  {bi('বাজারদর তুলনা', 'Bazar Price Comparison')}
                </span>
                <span className="block text-xs font-medium text-[#5B6B62]">
                  {bi(
                    'এলাকার পণ্যের সর্বশেষ ও গড় দাম (পরিচয় গোপন)',
                    'Area latest & average prices (anonymous)'
                  )}
                </span>
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>
          <button
            type="button"
            onClick={() => navigate(`/app/calendar${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                <CalendarDays className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-bold text-[#14201A]">
                  {bi('নামাজ ও ছুটির ক্যালেন্ডার', 'Prayer & Holiday Calendar')}
                </span>
                <span className="block text-xs font-medium text-[#5B6B62]">
                  {bi(
                    'নামাজের সময়, সরকারি/ঈদ ছুটি, মেস বন্ধ ও রমজান মোড',
                    'Prayer times, BD holidays, mess closures & Ramadan'
                  )}
                </span>
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => navigate(`/app/meal-settings${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                <Settings className="w-5 h-5" />
              </span>
              <span className="block text-[15px] font-bold text-[#14201A]">
                {t('more.mealSettings')}
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => navigate(`/app/bazar-settings${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                <ShoppingBasket className="w-5 h-5" />
              </span>
              <span className="block text-[15px] font-bold text-[#14201A]">
                {t('more.bazarSettings')}
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => navigate(`/app/report${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </span>
              <span className="block text-[15px] font-bold text-[#14201A]">
                {t('more.report')}
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => navigate(`/app/history${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                <History className="w-5 h-5" />
              </span>
              <span className="block text-[15px] font-bold text-[#14201A]">
                {t('more.history')}
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => navigate(`/app/comparison${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                <Scale className="w-5 h-5" />
              </span>
              <span className="block text-[15px] font-bold text-[#14201A]">
                {bi('তুলনা', 'Comparison')}
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => navigate(`/app/settle-up${messQuery}`)}
            className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                <HandCoins className="w-5 h-5" />
              </span>
              <span className="block text-[15px] font-bold text-[#14201A]">
                {bi('মিটমাট ও বাকি রিমাইন্ডার', 'Settle-up & due reminders')}
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
          </button>
        </section>
      )}

      {/* 2. আমার মেস Section */}
      {messes.length > 0 && (
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between">
            <h2 className="text-base sm:text-lg font-bold text-[#14201A]">
              {t('more.myMesses')}
            </h2>
            <span className="text-xs font-semibold text-[#5B6B62] tabular-nums">
              {bi(`${messes.length} টি`, `${messes.length}`)}
            </span>
          </div>

          <div className="divide-y divide-[#E3E9E4]">
            {messes.map((mess) => {
              const isSelected = selectedMess?.id === mess.id;
              const isManager = mess.myRole === 'manager';
              const isLeft = mess.myStatus === 'left';
              const count = isSelected ? activeMemberCount : mess.memberCount;

              return (
                <button
                  key={mess.id}
                  type="button"
                  onClick={() => void handleSwitchMess(mess.id, mess.name)}
                  className={`w-full px-5 py-4 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#EAF4EE]/60' : 'hover:bg-[#F7F8F5]'
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'bg-[#0B5D3B] text-white'
                          : 'bg-[#F7F8F5] text-[#0B5D3B] border border-[#E3E9E4]'
                      }`}
                    >
                      <Home className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-base font-bold text-[#14201A] truncate">
                          {mess.name}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            isManager
                              ? 'bg-[#FFF7ED] text-[#F97316] border border-[#F97316]/25'
                              : 'bg-[#F7F8F5] text-[#5B6B62] border border-[#E3E9E4]'
                          }`}
                        >
                          {isManager ? t('role.manager') : t('role.member')}
                        </span>
                        {!isManager && mess.myIsHelper && !isLeft && (
                          <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] border border-[#0B5D3B]/20 px-2.5 py-0.5 text-[11px] font-semibold">
                            {t('role.helper')}
                          </span>
                        )}
                        {isLeft && (
                          <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2.5 py-0.5 text-[11px] font-semibold">
                            {bi('ছেড়ে গেছেন', 'Left')}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs sm:text-sm text-[#5B6B62] tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{bi(`সদস্য: ${count} জন`, `Members: ${count}`)}</span>
                        {mess.myJoinDate && (
                          <span>
                            • {bi('যোগ:', 'Joined:')} {formatDisplayDate(mess.myJoinDate, lang)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {isSelected && (
                    <span
                      aria-label={bi('নির্বাচিত মেস', 'Selected mess')}
                      className="w-7 h-7 rounded-full bg-[#0B5D3B] text-white flex items-center justify-center shrink-0"
                    >
                      <Check className="w-4 h-4" strokeWidth={2.5} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 2a. Pending Member Exit Requests Inbox (Manager only) */}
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

      {/* 2b. Current Membership, Personal History & Past Messes Archive (Prompt 33 & 34) */}
      <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-2">
            <h2 className="text-base sm:text-lg font-bold text-[#14201A]">
              {bi('সদস্যপদ ও পূর্বের মেস', 'Membership & Past Messes')}
            </h2>
            {pastPeriods.length > 0 && (
              <span className="text-xs font-semibold text-[#5B6B62] tabular-nums">
                {bi(`পূর্বের ${pastPeriods.length} টি`, `${pastPeriods.length} past`)}
              </span>
            )}
          </div>

          {selectedMess && (
            <div className="px-5 py-4 bg-[#EAF4EE]/45 border-b border-[#E3E9E4] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#0B5D3B]">
                  {selectedMess.myStatus === 'active'
                    ? bi('বর্তমান মেস', 'Current mess')
                    : bi('আর্কাইভ মেস (শুধু দেখা যাবে)', 'Archived mess (read-only)')}
                </div>
                <div className="mt-0.5 text-base font-bold text-[#14201A] break-words">
                  {selectedMess.name}
                </div>
                <div className="mt-1 text-xs text-[#5B6B62] tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  {currentJoinDate && (
                    <span>
                      {bi('যোগদান:', 'Joined:')} {formatDisplayDate(currentJoinDate, lang)}
                    </span>
                  )}
                  {selectedMess.myStatus === 'left' && selectedMess.myLeaveDate && (
                    <span>
                      • {bi('বিদায়:', 'Left:')} {formatDisplayDate(selectedMess.myLeaveDate, lang)}
                    </span>
                  )}
                </div>
              </div>
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold shrink-0 ${
                  currentEffectiveRole === 'manager'
                    ? 'bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30'
                    : currentEffectiveRole === 'co-manager'
                      ? 'bg-[#EAF4EE] text-[#0B5D3B] border border-[#0B5D3B]/25'
                      : 'bg-white text-[#5B6B62] border border-[#E3E9E4]'
                }`}
              >
                {getMembershipRoleLabel(currentEffectiveRole, lang)}
              </span>
            </div>
          )}

          {pastPeriods.length > 0 ? (
            <div className="divide-y divide-[#E3E9E4]">
              {pastPeriods.map((period) => {
                const matchingArchived = archivedMesses.find((m) => m.id === period.messId);
                return (
                  <div
                    key={period.id}
                    className="px-5 py-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-[#14201A] truncate">
                          {period.messName || matchingArchived?.name || bi('পূর্বের মেস', 'Past mess')}
                        </span>
                        <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2 py-0.5 text-[11px] font-semibold">
                          {bi('আর্কাইভ', 'Read-only')}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-[#5B6B62] tabular-nums">
                        {formatDisplayDate(period.joinDate, lang)} —{' '}
                        {period.leaveDate
                          ? formatDisplayDate(period.leaveDate, lang)
                          : bi('আগে', 'Earlier')}{' '}
                        • {getMembershipRoleLabel(period.role, lang)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/app/archive/${period.messId}?period=${period.id}`)
                      }
                      className="min-h-[38px] px-3 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-xs font-semibold text-[#0B5D3B] shrink-0 cursor-pointer"
                    >
                      {bi('আর্কাইভ', 'Archive')}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : archivedMesses.length > 0 ? (
            <div className="divide-y divide-[#E3E9E4]">
              {archivedMesses.map((mess) => (
                <div
                  key={mess.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-[#14201A] truncate">
                        {mess.name}
                      </span>
                      <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2 py-0.5 text-[11px] font-semibold">
                        {bi('আর্কাইভ', 'Read-only')}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-[#5B6B62] tabular-nums">
                      {mess.myJoinDate ? formatDisplayDate(mess.myJoinDate, lang) : '—'} —{' '}
                      {mess.myLeaveDate ? formatDisplayDate(mess.myLeaveDate, lang) : bi('বিদায়', 'Left')}{' '}
                      •{' '}
                      {getMembershipRoleLabel(
                        resolveEffectivePeriodRole(mess.myRole, mess.myIsHelper),
                        lang
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(`/app/archive/${mess.id}`)}
                    className="min-h-[38px] px-3 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-xs font-semibold text-[#0B5D3B] shrink-0 cursor-pointer"
                  >
                    {bi('আর্কাইভ', 'Archive')}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="px-5 py-3.5 text-xs text-[#5B6B62]">
              {bi(
                'পূর্বের কোনো মেসের ইতিহাস নেই।',
                'No past mess history yet.'
              )}
            </div>
          )}

          {/* Personal History (আমার ইতিহাস) & Leave Mess (বিদায় নিন) actions */}
          <div className="border-t border-[#E3E9E4] divide-y divide-[#E3E9E4]">
            <button
              type="button"
              onClick={() => navigate('/app/my-history')}
              className="w-full min-h-[56px] px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                  <History className="w-5 h-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-bold text-[#14201A]">
                    {bi('আমার ইতিহাস', 'My History')}
                  </span>
                  <span className="block text-xs font-medium text-[#5B6B62]">
                    {bi(
                      'টাইমলাইন, গড় মিল রেট ও PDF/CSV এক্সপোর্ট',
                      'Timeline, meal rate trends & PDF/CSV export'
                    )}
                  </span>
                </span>
              </span>
              <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
            </button>

            {selectedMess && selectedMess.myStatus === 'active' && myMemberDoc && (
              <button
                type="button"
                onClick={() => setExitSheetOpen(true)}
                className="w-full min-h-[56px] px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#FEF2F2]/60 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center shrink-0">
                    <LogOut className="w-5 h-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[15px] font-bold text-[#DC2626]">
                      {bi('বিদায় নিন', 'Leave Mess')}
                    </span>
                    <span className="block text-xs font-medium text-[#5B6B62]">
                      {myOpenExitReq?.status === 'pending'
                        ? bi('অনুরোধ পর্যালোচনার অপেক্ষায়', 'Exit request pending review')
                        : myOpenExitReq?.status === 'returned'
                          ? bi('সংশোধনের জন্য ফেরত পাঠানো হয়েছে', 'Sent back — tap to revise')
                          : bi('চূড়ান্ত হিসাব দেখে বিদায় অনুরোধ পাঠান', 'Preview settlement slip & request exit')}
                    </span>
                  </span>
                </span>
                <ChevronRight className="w-5 h-5 text-[#DC2626] shrink-0" />
              </button>
            )}
          </div>
      </section>

      {/* 3. Two Action Rows: Create Mess + Join Mess */}
      <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft divide-y divide-[#E3E9E4] overflow-hidden">
        <button
          type="button"
          onClick={() => navigate('/app/create-mess')}
          className="w-full min-h-[58px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
              <Plus className="w-5 h-5" />
            </span>
            <span className="text-[15px] font-semibold text-[#14201A]">
              {t('more.createMess')}
            </span>
          </span>
          <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => navigate('/app/join')}
          className="w-full min-h-[58px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" />
            </span>
            <span className="text-[15px] font-semibold text-[#14201A]">
              {t('more.joinMess')}
            </span>
          </span>
          <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
        </button>
      </section>

      {/* 4. Active Manager Only: মেসের তথ্য বদলান */}
      {selectedMess && isActiveManager && (
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
          {!editing ? (
            <button
              type="button"
              onClick={handleOpenEdit}
              disabled={!isOnline}
              title={!isOnline ? t('common.offlineDisabled') : undefined}
              className="w-full min-h-[58px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                  <Pencil className="w-4 h-4" />
                </span>
                <span className="text-[15px] font-semibold text-[#14201A]">
                  {t('more.editMess')}
                </span>
              </span>
              <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
            </button>
          ) : (
            <form onSubmit={handleSaveEdit} noValidate className="p-5 sm:p-6 space-y-4">
              <h2 className="text-base sm:text-lg font-bold text-[#14201A]">
                {t('more.editMess')}
              </h2>

              {editError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{editError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="edit-mess-name"
                  className="block text-sm font-semibold text-[#14201A] mb-1.5"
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
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-mess-area"
                  className="block text-sm font-semibold text-[#14201A] mb-1.5"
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
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={saving || !isOnline}
                  className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{t('common.save')}</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleCancelEdit}
                  className="flex-1 min-h-[48px] px-5 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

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
    </div>
  );
};
