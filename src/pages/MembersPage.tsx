import React, { useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BedDouble,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FileEdit,
  Shield,
  UserPlus,
  Users,
  Vote,
} from 'lucide-react';
import { ExitRequestsInboxCard } from '../components/ExitRequestsInboxCard';
import { JoinRequestsCard } from '../components/JoinRequestsCard';
import { MessAdvanceSummaryModal } from '../components/MessAdvanceSummaryModal';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { AdvanceSummary } from '../lib/advanceEngine';
import { subscribeMessAdvances } from '../lib/advanceService';
import { formatTaka } from '../lib/bazarEngine';
import { formatDisplayDate } from '../lib/dateUtils';
import type { ExitRequestRecord } from '../lib/exitFlowEngine';
import { subscribeMessExitRequests } from '../lib/exitFlowService';
import type { ToLetDraftRecord } from '../lib/exitSettlementEngine';
import { subscribeMessToLetDrafts } from '../lib/exitSettlementService';
import type { MessMember } from '../lib/messService';
import { isManagerInactive30Days } from '../lib/pollEngine';
import { getMemberDetailPath } from '../lib/cleanUrl';

const MemberAvatar: React.FC<{ member: MessMember; muted?: boolean }> = ({
  member,
  muted,
}) => {
  const [imgErr, setImgErr] = useState(false);
  const initial = member.name.trim().slice(0, 1).toUpperCase() || 'স';

  if (member.photoURL && !imgErr) {
    return (
      <img
        src={member.photoURL}
        alt={member.name}
        referrerPolicy="no-referrer"
        onError={() => setImgErr(true)}
        className={`w-11 h-11 rounded-full object-cover border border-[#E3E9E4] shrink-0 ${
          muted ? 'grayscale opacity-75' : ''
        }`}
      />
    );
  }

  return (
    <span
      className={`w-11 h-11 rounded-full font-bold text-base flex items-center justify-center shrink-0 ${
        muted
          ? 'bg-[#E3E9E4] text-[#5B6B62]'
          : member.isOffline
            ? 'bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/25'
            : 'bg-[#EAF4EE] text-[#0B5D3B]'
      }`}
    >
      {initial}
    </span>
  );
};

export const MembersPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const { selectedMess, members, rooms, messesLoading, membersLoading, refreshMesses } = useMess();
  const { t, bi } = usePreferences();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();

  const [leftExpanded, setLeftExpanded] = useState(false);
  const [messAdvances, setMessAdvances] = useState<AdvanceSummary[]>([]);
  const [toLetDrafts, setToLetDrafts] = useState<ToLetDraftRecord[]>([]);
  const [exitRequests, setExitRequests] = useState<ExitRequestRecord[]>([]);
  const [summaryModalTab, setSummaryModalTab] = useState<'advances' | 'tolet' | null>(null);

  const isActiveManagerNow = Boolean(
    selectedMess &&
      selectedMess.myRole === 'manager' &&
      selectedMess.myStatus === 'active'
  );
  const messIdNow = selectedMess?.id ?? null;
  const viewerUidNow = user?.uid ?? null;

  useEffect(() => {
    if (!messIdNow || !isActiveManagerNow || !viewerUidNow) {
      setMessAdvances([]);
      setToLetDrafts([]);
      setExitRequests([]);
      return;
    }
    const unsubAdv = subscribeMessAdvances(messIdNow, isActiveManagerNow, (list) => {
      setMessAdvances(list);
    });
    const unsubToLet = subscribeMessToLetDrafts(messIdNow, isActiveManagerNow, (list) => {
      setToLetDrafts(list);
    });
    const unsubExit = subscribeMessExitRequests({
      messId: messIdNow,
      isManager: true,
      viewerUid: viewerUidNow,
      onData: setExitRequests,
    });
    return () => {
      unsubAdv();
      unsubToLet();
      unsubExit();
    };
  }, [messIdNow, isActiveManagerNow, viewerUidNow]);

  const totalAdvanceHeld = useMemo(
    () => messAdvances.reduce((sum, a) => sum + a.totalHeld, 0),
    [messAdvances]
  );

  const roomNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const room of rooms) {
      map.set(room.id, room.name);
    }
    return map;
  }, [rooms]);

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  const leftMembers = useMemo(
    () => members.filter((m) => m.status === 'left'),
    [members]
  );

  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="lg:hidden sticky top-[var(--env-bar-height)] z-40 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-28 rounded-lg bg-[#EAF4EE] animate-pulse" />
        </header>
        <main className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 xl:px-8 py-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 animate-pulse">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="min-h-[76px] p-4 rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] flex items-center gap-3.5"
            >
              <div className="w-11 h-11 rounded-full bg-[#E3E9E4] dark:bg-[#24372D] shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-32 rounded bg-[#E3E9E4] dark:bg-[#24372D]" />
                <div className="h-3 w-44 rounded bg-[#F1F5F2] dark:bg-[#1C2D24]" />
              </div>
            </div>
          ))}
        </main>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!selectedMess) {
    return <Navigate to="/app" replace />;
  }

  const isActiveManager =
    selectedMess.myRole === 'manager' && selectedMess.myStatus === 'active';
  const messQuery = '';

  const renderRoomLine = (member: MessMember) => {
    const roomName = member.roomId ? roomNameById.get(member.roomId) : null;
    if (!roomName && !member.bed) return null;
    const parts = [roomName, member.bed].filter(Boolean);
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#5B6B62] whitespace-normal break-words leading-snug">
        <BedDouble className="w-3.5 h-3.5 text-[#0B5D3B] shrink-0" />
        <span>{parts.join(' · ')}</span>
      </span>
    );
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Top Sticky Header */}
      <header className="lg:hidden sticky top-[var(--env-bar-height)] z-40 h-16 bg-white border-b border-[#E3E9E4]">
        <div className="max-w-[1280px] mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate(`/app${messQuery}`)}
              aria-label={t('common.back')}
              className="w-11 h-11 -ml-2 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-[#14201A] truncate">{t('more.members')}</h1>
              <p className="text-xs font-medium text-[#5B6B62] truncate">
                {selectedMess.name}
              </p>
            </div>
          </div>

          {isActiveManager && (
            <button
              type="button"
              disabled={!isOnline}
              title={!isOnline ? t('common.offlineDisabled') : undefined}
              onClick={() => navigate(`/app/members/add${messQuery}`)}
              className="hidden sm:inline-flex min-h-[44px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-semibold items-center gap-2 transition-colors shrink-0 disabled:opacity-50 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>{bi('অফলাইন সদস্য যোগ করুন', 'Add offline member')}</span>
            </button>
          )}
        </div>
      </header>

      <OfflineBanner />

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 xl:px-8 py-5 sm:py-6 space-y-5">
        {/* Count Strip + Election Link + Manager CTA */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="inline-flex items-center gap-2 text-sm sm:text-base font-bold text-[#14201A] tabular-nums">
            <Users className="w-4 h-4 text-[#0B5D3B]" />
            <span>
              {bi(`সক্রিয় ${activeMembers.length} জন`, `${activeMembers.length} active`)}
              {leftMembers.length > 0 && (
                <span className="text-[#5B6B62] font-semibold">
                  {' '}
                  · {bi(`ছেড়ে গেছেন ${leftMembers.length} জন`, `${leftMembers.length} left`)}
                </span>
              )}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            {selectedMess.myStatus === 'active' && !selectedMess.deactivated && (
              <button
                type="button"
                onClick={() => navigate('/app/polls?tab=election')}
                className="min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/45 text-[#0B5D3B] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <Vote className="w-4 h-4 shrink-0" />
                <span className="truncate">{bi('ম্যানেজার নির্বাচন', 'Manager election')}</span>
              </button>
            )}

            {isActiveManager && (
              <button
                type="button"
                disabled={!isOnline}
                title={!isOnline ? t('common.offlineDisabled') : undefined}
                onClick={() => navigate(`/app/members/add${messQuery}`)}
                className="hidden lg:inline-flex min-h-[44px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-semibold items-center gap-2 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>{bi('অফলাইন সদস্য যোগ করুন', 'Add offline member')}</span>
              </button>
            )}

            {isActiveManager && (
              <button
                type="button"
                disabled={!isOnline}
                title={!isOnline ? t('common.offlineDisabled') : undefined}
                onClick={() => navigate(`/app/members/add${messQuery}`)}
                className="sm:hidden w-full min-h-[48px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-base font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <UserPlus className="w-5 h-5" />
                <span>{bi('অফলাইন সদস্য যোগ করুন', 'Add offline member')}</span>
              </button>
            )}
          </div>
        </div>

        {/* 30-day Manager Inactivity Alert for active non-manager members */}
        {!isActiveManager &&
          selectedMess.myStatus === 'active' &&
          !selectedMess.deactivated &&
          isManagerInactive30Days(selectedMess).inactive && (
            <button
              type="button"
              onClick={() => navigate('/app/polls?tab=election')}
              className="w-full rounded-2xl bg-[#FFFBEB] border border-[#D97706]/35 px-4 py-3 text-left flex items-center justify-between gap-3 cursor-pointer hover:border-[#D97706]"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0" />
                <span className="text-xs sm:text-sm font-bold text-[#92400E]">
                  {bi(
                    'ম্যানেজার ৩০+ দিন নিষ্ক্রিয় — নতুন ম্যানেজার নির্বাচন অনুরোধ করুন',
                    'Manager inactive 30+ days — request a new manager election'
                  )}
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-[#B45309] shrink-0" />
            </button>
          )}

        {/* Manager & Co-Manager Join Requests Inbox (Prompt 35) */}
        {(isActiveManager || (selectedMess.myIsHelper && selectedMess.myStatus === 'active')) && (
          <JoinRequestsCard
            mess={selectedMess}
            actorUid={user.uid}
            actorName={profile?.name || user.displayName || bi('ম্যানেজার', 'Manager')}
            isManager={isActiveManager}
            isHelper={Boolean(selectedMess.myIsHelper)}
            isOnline={isOnline}
            onMemberApproved={() => {
              void refreshMesses();
            }}
          />
        )}

        {/* Manager-Only Pending Exit Requests Inbox */}
        {isActiveManager && exitRequests.length > 0 && (
          <ExitRequestsInboxCard
            mess={selectedMess}
            members={members}
            rooms={rooms}
            requests={exitRequests}
            managerUid={user.uid}
            managerName={profile?.name || user.displayName || bi('ম্যানেজার', 'Manager')}
            onUpdated={() => {
              void refreshMesses();
            }}
          />
        )}

        {/* Manager-Only Advance Deposit & To-let Draft Summary Bar */}
        {isActiveManager && (
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setSummaryModalTab('advances')}
              className="min-h-[60px] h-full rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/45 shadow-soft px-3 sm:px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                  <Shield className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-[#14201A] whitespace-nowrap truncate">
                    {bi('অগ্রিম জামানত', 'Advance Held')}
                  </span>
                  <span className="block text-[11px] font-bold text-[#0B5D3B] tabular-nums whitespace-nowrap truncate">
                    {formatTaka(totalAdvanceHeld)}
                  </span>
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => setSummaryModalTab('tolet')}
              className="min-h-[60px] h-full rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/45 shadow-soft px-3 sm:px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                  <FileEdit className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-[#14201A] whitespace-nowrap truncate">
                    {bi('টু-লেট খসড়া', 'To-let Drafts')}
                  </span>
                  <span className="block text-[11px] font-semibold text-[#5B6B62] tabular-nums whitespace-nowrap truncate">
                    {toLetDrafts.length > 0
                      ? bi(`${toLetDrafts.length}টি অপ্রকাশিত`, `${toLetDrafts.length} unpublished`)
                      : bi('কোনো খসড়া নেই', 'No drafts')}
                  </span>
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-[#5B6B62] shrink-0" />
            </button>
          </div>
        )}

        {/* Active Members Grid/List */}
        {membersLoading && members.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 animate-pulse">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className={`${i === 2 ? 'hidden lg:flex' : 'flex'} min-h-[76px] p-4 rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] items-center gap-3.5`}
              >
                <div className="w-11 h-11 rounded-full bg-[#E3E9E4] dark:bg-[#24372D] shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-32 rounded bg-[#E3E9E4] dark:bg-[#24372D]" />
                  <div className="h-3 w-40 rounded bg-[#F1F5F2] dark:bg-[#1C2D24]" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <section
            aria-label={bi('সক্রিয় সদস্য', 'Active members')}
            className={`grid grid-cols-1 gap-3.5 items-stretch ${
              activeMembers.length <= 2 ? 'md:grid-cols-2' : 'md:grid-cols-2 lg:grid-cols-3'
            }`}
          >
            {activeMembers.map((member) => {
              const isManager = member.role === 'manager';
              const isMe = member.uid === user.uid;
              const roomLine = renderRoomLine(member);

              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => navigate(getMemberDetailPath(member, members))}
                  className="w-full min-h-[76px] p-4 rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/40 shadow-soft text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <MemberAvatar member={member} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[15px] font-bold text-[#14201A] break-words">
                          {member.name}
                        </span>
                        {isMe && (
                          <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2 py-0.5 text-[11px] font-semibold">
                            {bi('আপনি', 'You')}
                          </span>
                        )}
                        {isManager && (
                          <span className="rounded-full bg-[#FFF7ED] text-[#F97316] border border-[#F97316]/25 px-2.5 py-0.5 text-[11px] font-semibold">
                            {t('common.manager')}
                          </span>
                        )}
                        {!isManager && member.isHelper && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF4EE] text-[#0B5D3B] border border-[#0B5D3B]/20 px-2.5 py-0.5 text-[11px] font-semibold">
                            <Award className="w-3 h-3 shrink-0" />
                            <span>{t('role.helper')}</span>
                          </span>
                        )}
                        {member.isOffline && (
                          <span className="rounded-full bg-[#F7F8F5] text-[#5B6B62] border border-[#E3E9E4] px-2.5 py-0.5 text-[11px] font-semibold">
                            {t('common.offline')}
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5B6B62] tabular-nums">
                        {roomLine}
                        <span className="whitespace-nowrap">
                          {bi('যোগ:', 'Joined:')} {formatDisplayDate(member.joinDate)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
                </button>
              );
            })}
            {isActiveManager && activeMembers.length <= 2 && (
              <button
                type="button"
                disabled={!isOnline}
                onClick={() => navigate(`/app/members/add${messQuery}`)}
                className={`w-full min-h-[76px] p-4 rounded-2xl border border-dashed border-[#0B5D3B]/35 bg-[#EAF4EE]/45 hover:bg-[#EAF4EE] text-left flex items-center gap-3 transition-colors disabled:opacity-50 cursor-pointer ${
                  activeMembers.length === 2 ? 'md:col-span-2' : ''
                }`}
              >
                <span className="w-10 h-10 rounded-full bg-[#0B5D3B]/10 text-[#0B5D3B] flex items-center justify-center shrink-0">
                  <UserPlus className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#0B5D3B]">
                    {bi('আরও সদস্য যোগ করুন', 'Add more members')}
                  </div>
                  <div className="text-xs text-[#5B6B62]">
                    {bi('ইনভাইট কোড বা অফলাইন নাম দিয়ে যুক্ত করুন', 'Invite by link or add offline')}
                  </div>
                </div>
              </button>
            )}
          </section>
        )}

        {/* Collapsed Accordion for Left Members (only when count > 0) */}
        {leftMembers.length > 0 && (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] overflow-hidden">
            <button
              type="button"
              onClick={() => setLeftExpanded((prev) => !prev)}
              aria-expanded={leftExpanded}
              className="w-full min-h-[56px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
            >
              <span className="text-sm sm:text-base font-bold text-[#5B6B62] tabular-nums">
                {bi(`ছেড়ে গেছেন (${leftMembers.length} জন)`, `Left (${leftMembers.length})`)}
              </span>
              {leftExpanded ? (
                <ChevronUp className="w-5 h-5 text-[#5B6B62]" />
              ) : (
                <ChevronDown className="w-5 h-5 text-[#5B6B62]" />
              )}
            </button>

            {leftExpanded && (
              <div className="border-t border-[#E3E9E4] divide-y divide-[#E3E9E4]">
                {leftMembers.map((member) => (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => navigate(getMemberDetailPath(member, members))}
                    className="w-full min-h-[68px] px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F8F5] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <MemberAvatar member={member} muted />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[15px] font-bold text-[#5B6B62] truncate">
                            {member.name}
                          </span>
                          <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2.5 py-0.5 text-[11px] font-semibold">
                            {t('common.left')}
                          </span>
                          {member.isOffline && (
                            <span className="rounded-full bg-[#F7F8F5] text-[#5B6B62] border border-[#E3E9E4] px-2.5 py-0.5 text-[11px] font-semibold">
                              {t('common.offline')}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-xs text-[#5B6B62] tabular-nums">
                          {member.leaveDate
                            ? `${bi('ছেড়েছেন:', 'Left:')} ${formatDisplayDate(member.leaveDate)}`
                            : `${bi('যোগ:', 'Joined:')} ${formatDisplayDate(member.joinDate)}`}
                        </div>
                      </div>
                    </div>

                    <ChevronRight className="w-5 h-5 text-[#5B6B62] shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {summaryModalTab && isActiveManager && (
        <MessAdvanceSummaryModal
          messId={selectedMess.id}
          members={members}
          advances={messAdvances}
          toLetDrafts={toLetDrafts}
          initialTab={summaryModalTab}
          onClose={() => setSummaryModalTab(null)}
        />
      )}
    </div>
  );
};
