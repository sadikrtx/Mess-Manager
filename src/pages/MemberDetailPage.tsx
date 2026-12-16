import React, { useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRightLeft,
  Award,
  BedDouble,
  Calendar,
  Check,
  Copy,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Pencil,
  Phone,
  RefreshCw,
  Share2,
  ShieldCheck,
  Smartphone,
  UserCheck,
  UserMinus,
  XCircle,
} from 'lucide-react';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  addDaysYMD,
  formatDisplayDate,
  formatTimestampDhakaDate,
  getTodayDhakaYMD,
  isBeforeYMD,
  isFutureDhakaDate,
  isValidYMD,
} from '../lib/dateUtils';
import {
  assignMessHelper,
  cancelClaimCode,
  createOrRegenerateClaimCode,
  isClaimCodeUsable,
  lookupClaimCode,
  markMemberLeft,
  MEMBER_CONSTRAINTS,
  reactivateMember,
  removeMessHelper,
  updateMemberByManager,
  updateOwnMobile,
  type ClaimCodePreview,
} from '../lib/messService';
import { appendAuditLog } from '../lib/auditService';
import { notifyHelperStatusChanged } from '../lib/notificationService';
import { findNextMessMonthStartYMD } from '../lib/pollEngine';
import { createDirectTransferOffer } from '../lib/pollService';
import {
  FineSheet,
  LeaveSheet,
  MealPlanSheet,
} from '../components/PlanLeaveFineSheets';

export const MemberDetailPage: React.FC = () => {
  const { memberId } = useParams<{ memberId: string }>();
  const { user, profile, authReady } = useAuth();
  const {
    selectedMess,
    members,
    rooms,
    messesLoading,
    membersLoading,
    refreshMembers,
    refreshMesses,
    patchLocalMess,
  } = useMess();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();

  const todayYMD = getTodayDhakaYMD();

  const member = useMemo(
    () => members.find((m) => m.id === memberId) ?? null,
    [members, memberId]
  );

  const [imgErr, setImgErr] = useState(false);
  const [planSheetOpen, setPlanSheetOpen] = useState(false);
  const [leaveSheetOpen, setLeaveSheetOpen] = useState(false);
  const [fineSheetOpen, setFineSheetOpen] = useState(false);

  // Manager edit mode
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editMobile, setEditMobile] = useState('');
  const [editRoomId, setEditRoomId] = useState('');
  const [editBed, setEditBed] = useState('');
  const [editJoinDate, setEditJoinDate] = useState(todayYMD);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Self mobile edit (non-manager active member viewing own profile)
  const [editingSelfMobile, setEditingSelfMobile] = useState(false);
  const [selfMobile, setSelfMobile] = useState('');
  const [savingSelfMobile, setSavingSelfMobile] = useState(false);
  const [selfMobileError, setSelfMobileError] = useState<string | null>(null);

  // Status actions (leave / reactivate)
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [leaveDateInput, setLeaveDateInput] = useState(todayYMD);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [reactivateModalOpen, setReactivateModalOpen] = useState(false);
  const [statusSubmitting, setStatusSubmitting] = useState(false);

  // Claim code (offline member, manager only)
  const [claimCodeData, setClaimCodeData] = useState<ClaimCodePreview | null>(null);
  const [claimLoading, setClaimLoading] = useState(false);
  const [claimWorking, setClaimWorking] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Co-manager (helper) & direct manager handover
  const [helperBusy, setHelperBusy] = useState(false);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferScheduleMode, setTransferScheduleMode] = useState<'immediate' | 'next_month' | 'custom'>('immediate');
  const [transferCustomDate, setTransferCustomDate] = useState(() => addDaysYMD(getTodayDhakaYMD(), 1));
  const [transferSubmitting, setTransferSubmitting] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);

  // Reset form states when navigating to a different member
  useEffect(() => {
    setImgErr(false);
    setEditing(false);
    setEditError(null);
    setEditingSelfMobile(false);
    setSelfMobileError(null);
    setLeaveModalOpen(false);
    setLeaveError(null);
    setReactivateModalOpen(false);
    setClaimError(null);
    setTransferModalOpen(false);
    setTransferError(null);
  }, [memberId]);

  const isActiveManager = Boolean(
    selectedMess &&
      selectedMess.myRole === 'manager' &&
      selectedMess.myStatus === 'active'
  );

  // Load active claim code for offline member when manager opens detail
  useEffect(() => {
    let active = true;
    if (!isActiveManager || !member?.isOffline || !member.activeClaimCode) {
      setClaimCodeData(null);
      setClaimLoading(false);
      return;
    }

    setClaimLoading(true);
    lookupClaimCode(member.activeClaimCode)
      .then((res) => {
        if (!active) return;
        if (res && isClaimCodeUsable(res)) {
          setClaimCodeData(res);
        } else {
          setClaimCodeData(null);
        }
      })
      .catch(() => {
        if (active) setClaimCodeData(null);
      })
      .finally(() => {
        if (active) setClaimLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isActiveManager, member?.isOffline, member?.activeClaimCode]);

  // Cached member detail remains viewable offline via Firestore persistentLocalCache

  if (!authReady || messesLoading || (membersLoading && !member)) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="sticky top-[var(--env-bar-height)] z-40 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-32 rounded-lg bg-[#EAF4EE] animate-pulse" />
        </header>
        <main className="max-w-2xl w-full mx-auto px-4 py-6 space-y-4 animate-pulse">
          <div className="h-36 rounded-2xl bg-white border border-[#E3E9E4]" />
          <div className="h-48 rounded-2xl bg-white border border-[#E3E9E4]" />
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

  const messQuery = `?mess=${selectedMess.id}`;

  if (!member) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] px-4 py-12 flex items-center justify-center">
        <div className="max-w-md w-full rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-7 text-center">
          <h1 className="text-lg font-bold text-[#14201A]">
            {bi('সদস্য পাওয়া যায়নি।', 'Member not found.')}
          </h1>
          <button
            type="button"
            onClick={() => navigate(`/app/members${messQuery}`, { replace: true })}
            className="mt-5 w-full min-h-[48px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base transition-colors cursor-pointer"
          >
            {bi('সদস্য তালিকায় ফিরুন', 'Back to members')}
          </button>
        </div>
      </div>
    );
  }

  const isManagerMember = member.role === 'manager';
  const isOwnActiveProfile =
    !isActiveManager && member.uid === user.uid && member.status === 'active';
  const roomObj = member.roomId
    ? rooms.find((r) => r.id === member.roomId) ?? null
    : null;
  const roomBedText = [roomObj?.name, member.bed].filter(Boolean).join(' · ');
  const appJoinedText = member.isOffline
    ? bi('অ্যাপ অ্যাকাউন্ট নেই', 'No app account')
    : formatTimestampDhakaDate(member.appJoinedAt ?? member.joinedAt) ||
      formatDisplayDate(member.joinDate, lang);
  const initial = member.name.trim().slice(0, 1).toUpperCase() || bi('স', 'M');

  /* --- Manager Edit Handlers --- */
  const handleStartEdit = () => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setEditName(member.name);
    setEditMobile(member.mobile);
    setEditRoomId(member.roomId ?? '');
    setEditBed(member.bed);
    setEditJoinDate(member.joinDate);
    setEditError(null);
    setEditing(true);
  };

  const handleCancelEdit = () => {
    setEditName(member.name);
    setEditMobile(member.mobile);
    setEditRoomId(member.roomId ?? '');
    setEditBed(member.bed);
    setEditJoinDate(member.joinDate);
    setEditError(null);
    setEditing(false);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingEdit) return;

    const trimmedName = editName.trim();
    if (!trimmedName) {
      setEditError(bi('সদস্যের নাম দিন।', 'Enter member name.'));
      return;
    }
    if (!isValidYMD(editJoinDate)) {
      setEditError(bi('সঠিক যোগ দেওয়ার তারিখ দিন।', 'Enter a valid join date.'));
      return;
    }
    if (isFutureDhakaDate(editJoinDate, todayYMD)) {
      setEditError(
        bi('যোগ দেওয়ার তারিখ ভবিষ্যতের হতে পারে না।', 'Join date cannot be in the future.')
      );
      return;
    }
    if (
      member.status === 'left' &&
      member.leaveDate &&
      isBeforeYMD(member.leaveDate, editJoinDate)
    ) {
      setEditError(
        bi(
          'যোগ দেওয়ার তারিখ ছেড়ে যাওয়ার তারিখের পরে হতে পারে না।',
          'Join date cannot be after the leave date.'
        )
      );
      return;
    }

    setSavingEdit(true);
    setEditError(null);
    try {
      await updateMemberByManager({
        messId: selectedMess.id,
        member,
        name: trimmedName,
        mobile: editMobile.trim(),
        roomId: editRoomId || null,
        bed: editBed.trim(),
        joinDate: editJoinDate,
      });

      const oldRoomName = roomObj?.name ?? 'রুম নেই';
      const newRoomName =
        (editRoomId ? rooms.find((r) => r.id === editRoomId)?.name : null) ??
        'রুম নেই';
      const beforeParts: string[] = [];
      const afterParts: string[] = [];
      if (trimmedName !== member.name) {
        beforeParts.push(`নাম: ${member.name}`);
        afterParts.push(`নাম: ${trimmedName}`);
      }
      if ((editRoomId || null) !== (member.roomId ?? null)) {
        beforeParts.push(`রুম: ${oldRoomName}`);
        afterParts.push(`রুম: ${newRoomName}`);
      }
      if (editBed.trim() !== member.bed) {
        beforeParts.push(`বেড: ${member.bed || 'নেই'}`);
        afterParts.push(`বেড: ${editBed.trim() || 'নেই'}`);
      }
      if (editJoinDate !== member.joinDate) {
        beforeParts.push(`যোগ: ${formatDisplayDate(member.joinDate, 'bn')}`);
        afterParts.push(`যোগ: ${formatDisplayDate(editJoinDate, 'bn')}`);
      }
      if (beforeParts.length > 0) {
        void appendAuditLog(selectedMess.id, {
          actorUid: user.uid,
          actorName: profile?.name || user.displayName || 'ম্যানেজার',
          actorRole: 'manager',
          type: 'member',
          monthKey: null,
          memberId: member.id,
          text: `${trimmedName}-এর তথ্য বদলেছেন`,
          before: beforeParts.join(', '),
          after: afterParts.join(', '),
        });
      }

      await refreshMembers(selectedMess.id);
      setEditing(false);
      showToast(t('common.saved'));
    } catch (err) {
      console.error('Update member failed:', err);
      setEditError(
        bi('তথ্য সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।', 'Could not save details. Please try again.')
      );
    } finally {
      setSavingEdit(false);
    }
  };

  /* --- Self Mobile Edit Handlers --- */
  const handleStartSelfMobile = () => {
    setSelfMobile(member.mobile);
    setSelfMobileError(null);
    setEditingSelfMobile(true);
  };

  const handleCancelSelfMobile = () => {
    setSelfMobile(member.mobile);
    setSelfMobileError(null);
    setEditingSelfMobile(false);
  };

  const handleSaveSelfMobile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingSelfMobile) return;

    setSavingSelfMobile(true);
    setSelfMobileError(null);
    try {
      await updateOwnMobile({
        messId: selectedMess.id,
        uid: user.uid,
        mobile: selfMobile.trim(),
      });
      await refreshMembers(selectedMess.id);
      setEditingSelfMobile(false);
      showToast(t('common.saved'));
    } catch (err) {
      console.error('Update own mobile failed:', err);
      setSelfMobileError(
        bi(
          'মোবাইল নম্বর সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।',
          'Could not save mobile number. Please try again.'
        )
      );
    } finally {
      setSavingSelfMobile(false);
    }
  };

  /* --- Leave / Reactivate Handlers --- */
  const handleOpenLeaveModal = () => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    const defaultDate = isBeforeYMD(todayYMD, member.joinDate)
      ? member.joinDate
      : todayYMD;
    setLeaveDateInput(defaultDate);
    setLeaveError(null);
    setLeaveModalOpen(true);
  };

  const handleConfirmLeave = async () => {
    if (statusSubmitting) return;
    if (!isOnline) {
      setLeaveError(t('common.offlineDisabled'));
      return;
    }
    if (!isValidYMD(leaveDateInput)) {
      setLeaveError(bi('সঠিক ছেড়ে যাওয়ার তারিখ দিন।', 'Enter a valid leave date.'));
      return;
    }
    if (isBeforeYMD(leaveDateInput, member.joinDate)) {
      setLeaveError(
        bi(
          'ছেড়ে যাওয়ার তারিখ যোগ দেওয়ার তারিখের আগে হতে পারে না।',
          'Leave date cannot be before join date.'
        )
      );
      return;
    }

    setStatusSubmitting(true);
    setLeaveError(null);
    try {
      await markMemberLeft({
        messId: selectedMess.id,
        inviteCode: selectedMess.inviteCode,
        member,
        leaveDate: leaveDateInput,
      });
      void appendAuditLog(selectedMess.id, {
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || 'ম্যানেজার',
        actorRole: 'manager',
        type: 'member',
        monthKey: null,
        memberId: member.id,
        text: `${member.name}-কে মেস ছেড়েছেন হিসেবে চিহ্নিত করেছেন (${formatDisplayDate(leaveDateInput, 'bn')})`,
        before: 'সক্রিয়',
        after: `ছেড়ে গেছেন (${formatDisplayDate(leaveDateInput, 'bn')})`,
      });
      patchLocalMess(selectedMess.id, {
        memberCount: Math.max(1, selectedMess.memberCount - 1),
      });
      await refreshMembers(selectedMess.id);
      setLeaveModalOpen(false);
      showToast(bi('মেস ছেড়েছেন হিসেবে চিহ্নিত হয়েছে ✓', 'Marked as left ✓'));
    } catch (err) {
      console.error('Mark member left failed:', err);
      setLeaveError(
        bi('সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।', 'Could not save. Please try again.')
      );
    } finally {
      setStatusSubmitting(false);
    }
  };

  const handleConfirmReactivate = async () => {
    if (statusSubmitting) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setStatusSubmitting(true);
    try {
      await reactivateMember({
        messId: selectedMess.id,
        inviteCode: selectedMess.inviteCode,
        member,
      });
      void appendAuditLog(selectedMess.id, {
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || 'ম্যানেজার',
        actorRole: 'manager',
        type: 'member',
        monthKey: null,
        memberId: member.id,
        text: `${member.name}-কে আবার সক্রিয় করেছেন`,
        before: 'ছেড়ে গেছেন',
        after: 'সক্রিয়',
      });
      patchLocalMess(selectedMess.id, {
        memberCount: selectedMess.memberCount + 1,
      });
      await Promise.all([
        refreshMembers(selectedMess.id),
        refreshMesses(selectedMess.id),
      ]);
      setReactivateModalOpen(false);
      showToast(bi('সদস্য আবার সক্রিয় হয়েছে ✓', 'Member reactivated ✓'));
    } catch (err) {
      console.error('Reactivate member failed:', err);
      showToast(
        bi('আবার সক্রিয় করা যায়নি। চেষ্টা করুন।', 'Could not reactivate member. Try again.'),
        'error'
      );
    } finally {
      setStatusSubmitting(false);
    }
  };

  /* --- Claim Code Handlers --- */
  const handleGenerateClaimCode = async (isRegenerate: boolean) => {
    if (claimWorking) return;
    if (!isOnline) {
      setClaimError(t('common.offlineDisabled'));
      return;
    }
    setClaimWorking(true);
    setClaimError(null);
    try {
      const created = await createOrRegenerateClaimCode({
        messId: selectedMess.id,
        messName: selectedMess.name,
        managerUid: user.uid,
        member,
      });
      setClaimCodeData(created);
      await refreshMembers(selectedMess.id);
      showToast(
        isRegenerate
          ? bi('নতুন দাবির কোড তৈরি হয়েছে ✓', 'New claim code created ✓')
          : bi('দাবির কোড তৈরি হয়েছে ✓', 'Claim code created ✓')
      );
    } catch (err) {
      console.error('Create claim code failed:', err);
      setClaimError(bi('দাবির কোড তৈরি করা যায়নি। আবার চেষ্টা করুন।', 'Could not generate claim code.'));
    } finally {
      setClaimWorking(false);
    }
  };

  const handleCancelClaimCode = async () => {
    if (claimWorking || !claimCodeData) return;
    if (!isOnline) {
      setClaimError(t('common.offlineDisabled'));
      return;
    }
    setClaimWorking(true);
    setClaimError(null);
    try {
      await cancelClaimCode({
        messId: selectedMess.id,
        memberId: member.id,
        code: claimCodeData.code,
      });
      setClaimCodeData(null);
      await refreshMembers(selectedMess.id);
      showToast(bi('দাবির কোড বাতিল হয়েছে', 'Claim code cancelled'));
    } catch (err) {
      console.error('Cancel claim code failed:', err);
      setClaimError(
        bi('কোড বাতিল করা যায়নি। আবার চেষ্টা করুন।', 'Could not cancel code. Please try again.')
      );
    } finally {
      setClaimWorking(false);
    }
  };

  const handleCopyClaimCode = async () => {
    if (!claimCodeData) return;
    try {
      await navigator.clipboard.writeText(claimCodeData.code);
      setCopiedCode(true);
      showToast(bi('কোড কপি হয়েছে ✓', 'Code copied ✓'));
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      showToast(bi('কপি করা যায়নি।', 'Could not copy.'), 'error');
    }
  };

  const handleShareClaimCode = async () => {
    if (!claimCodeData) return;
    const shareText = bi(
      `Mess Manager অ্যাপে আপনার হিসাব যুক্ত করতে এই কোডটি দিন: ${claimCodeData.code}`,
      `Use this code to link your record on Mess Manager: ${claimCodeData.code}`
    );
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'Mess Manager',
          text: shareText,
        });
        return;
      } catch {
        // User cancelled or share unsupported — fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(shareText);
      showToast(bi('শেয়ার মেসেজ কপি হয়েছে ✓', 'Share message copied ✓'));
    } catch {
      showToast(bi('শেয়ার করা যায়নি।', 'Could not share.'), 'error');
    }
  };

  const myManagerMember = members.find(
    (m) => m.uid === user.uid && m.role === 'manager' && m.status === 'active'
  ) ?? null;

  const nextMessMonthStartYMD = findNextMessMonthStartYMD(
    selectedMess.monthStartDay,
    todayYMD
  );

  const canManageHelperOrTransfer =
    isActiveManager &&
    member.status === 'active' &&
    !member.isOffline &&
    !isManagerMember &&
    Boolean(member.uid);

  const handleToggleHelper = async () => {
    if (!canManageHelperOrTransfer || helperBusy || !member.uid) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    const willAssign = !member.isHelper;
    setHelperBusy(true);
    try {
      if (willAssign) {
        await assignMessHelper({
          messId: selectedMess.id,
          member,
          managerUid: user.uid,
        });
      } else {
        await removeMessHelper({
          messId: selectedMess.id,
          memberId: member.id,
        });
      }

      const actorName =
        myManagerMember?.name ||
        profile?.name ||
        user.displayName ||
        'Manager';
      void appendAuditLog(selectedMess.id, {
        actorUid: user.uid,
        actorName,
        actorRole: 'manager',
        type: 'member',
        memberId: member.id,
        text: willAssign
          ? `${member.name}-কে সহ-ম্যানেজার করেছেন`
          : `${member.name}-এর সহ-ম্যানেজার দায়িত্ব সরিয়েছেন`,
        before: willAssign ? 'সদস্য' : 'সহ-ম্যানেজার',
        after: willAssign ? 'সহ-ম্যানেজার' : 'সদস্য',
      });
      void notifyHelperStatusChanged({
        messId: selectedMess.id,
        messName: selectedMess.name,
        targetUid: member.uid,
        actorUid: user.uid,
        assigned: willAssign,
      });

      await refreshMembers(selectedMess.id);
      showToast(
        willAssign
          ? bi(`${member.name} এখন সহ-ম্যানেজার ✓`, `${member.name} assigned as Co-Manager ✓`)
          : bi(`${member.name}-এর সহ-ম্যানেজার দায়িত্ব সরানো হয়েছে`, `Removed Co-Manager role from ${member.name}`)
      );
    } catch (err) {
      showToast(
        err instanceof Error && err.message
          ? err.message
          : bi('সহ-ম্যানেজার পরিবর্তন করা যায়নি।', 'Could not update co-manager.'),
        'error'
      );
    } finally {
      setHelperBusy(false);
    }
  };

  const handleOpenTransferModal = () => {
    if (!canManageHelperOrTransfer) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setTransferScheduleMode('immediate');
    setTransferCustomDate(nextMessMonthStartYMD);
    setTransferError(null);
    setTransferModalOpen(true);
  };

  const handleConfirmTransfer = async () => {
    if (!canManageHelperOrTransfer || !myManagerMember || transferSubmitting) return;
    if (!isOnline) {
      setTransferError(t('common.offlineDisabled'));
      return;
    }
    let effectiveFrom: string | null = null;
    if (transferScheduleMode === 'next_month') {
      effectiveFrom = nextMessMonthStartYMD;
    } else if (transferScheduleMode === 'custom') {
      if (!isValidYMD(transferCustomDate) || transferCustomDate <= todayYMD) {
        setTransferError(
          bi('আগামীকাল বা পরের একটি সঠিক তারিখ দিন।', 'Select a future date.')
        );
        return;
      }
      effectiveFrom = transferCustomDate;
    }

    setTransferSubmitting(true);
    setTransferError(null);
    try {
      await createDirectTransferOffer({
        messId: selectedMess.id,
        messName: selectedMess.name,
        fromMember: myManagerMember,
        toMember: member,
        effectiveFrom,
      });
      setTransferModalOpen(false);
      showToast(
        bi(
          `${member.name}-কে ম্যানেজার দায়িত্ব হস্তান্তরের অনুরোধ পাঠানো হয়েছে ✓`,
          `Manager handover offer sent to ${member.name} ✓`
        )
      );
    } catch (err) {
      setTransferError(
        err instanceof Error && err.message
          ? err.message
          : bi('অনুরোধ পাঠানো যায়নি।', 'Could not send handover offer.')
      );
    } finally {
      setTransferSubmitting(false);
    }
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Top Sticky Header */}
      <header className="sticky top-[var(--env-bar-height)] z-40 h-16 bg-white border-b border-[#E3E9E4]">
        <div className="max-w-2xl mx-auto h-full px-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate(`/app/members${messQuery}`)}
              aria-label={t('common.back')}
              className="w-11 h-11 -ml-2 rounded-xl text-[#14201A] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-lg font-bold text-[#14201A] truncate">
              {bi('সদস্যের তথ্য', 'Member details')}
            </h1>
          </div>

          {isActiveManager && !editing && (
            <button
              type="button"
              onClick={handleStartEdit}
              disabled={!isOnline}
              title={!isOnline ? t('common.offlineDisabled') : undefined}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#EAF4EE] hover:bg-[#D9ECE1] text-[#0B5D3B] text-sm font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0 disabled:opacity-50 cursor-pointer"
            >
              <Pencil className="w-4 h-4" />
              <span>{bi('তথ্য বদলান', 'Edit')}</span>
            </button>
          )}
        </div>
      </header>

      <OfflineBanner />

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-6 space-y-5">
        {/* Profile Header Card */}
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 flex items-center gap-4">
          {member.photoURL && !imgErr ? (
            <img
              src={member.photoURL}
              alt={member.name}
              referrerPolicy="no-referrer"
              onError={() => setImgErr(true)}
              className={`w-16 h-16 rounded-full object-cover border-2 border-[#E3E9E4] shrink-0 ${
                member.status === 'left' ? 'grayscale opacity-75' : ''
              }`}
            />
          ) : (
            <span
              className={`w-16 h-16 rounded-full font-bold text-2xl flex items-center justify-center shrink-0 ${
                member.status === 'left'
                  ? 'bg-[#E3E9E4] text-[#5B6B62]'
                  : member.isOffline
                    ? 'bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/25'
                    : 'bg-[#0B5D3B] text-white'
              }`}
            >
              {initial}
            </span>
          )}

          <div className="min-w-0 flex-1">
            <h2 className="text-xl sm:text-2xl font-bold text-[#14201A] break-words">
              {member.name}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded-full px-3 py-0.5 text-xs font-semibold ${
                  isManagerMember
                    ? 'bg-[#FFF7ED] text-[#F97316] border border-[#F97316]/25'
                    : 'bg-[#EAF4EE] text-[#0B5D3B]'
                }`}
              >
                {isManagerMember ? t('common.manager') : t('common.member')}
              </span>

              {!isManagerMember && member.isHelper && member.status === 'active' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF4EE] text-[#0B5D3B] border border-[#0B5D3B]/25 px-3 py-0.5 text-xs font-semibold">
                  <Award className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('role.helper')}</span>
                </span>
              )}

              <span
                className={`rounded-full px-3 py-0.5 text-xs font-semibold ${
                  member.status === 'active'
                    ? 'bg-[#ECFDF3] text-[#15803D] border border-[#15803D]/20'
                    : 'bg-[#F1F5F2] text-[#5B6B62]'
                }`}
              >
                {member.status === 'active' ? bi('সক্রিয়', 'Active') : t('common.left')}
              </span>

              {member.isOffline && (
                <span className="rounded-full bg-[#F7F8F5] text-[#5B6B62] border border-[#E3E9E4] px-3 py-0.5 text-xs font-semibold">
                  {t('common.offline')}
                </span>
              )}
            </div>
          </div>
        </section>

        {(isActiveManager || member.uid === user.uid) && (
          <button
            type="button"
            onClick={() =>
              navigate(
                member.uid === user.uid
                  ? `/app/my?mess=${selectedMess.id}`
                  : `/app/my?mess=${selectedMess.id}&member=${encodeURIComponent(member.id)}`
              )
            }
            className="w-full min-h-[48px] px-4 rounded-2xl bg-white border border-[#0B5D3B]/35 hover:border-[#0B5D3B] text-[#0B5D3B] font-bold text-sm sm:text-base shadow-soft flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LayoutDashboard className="w-4 h-4 shrink-0" />
            <span>
              {member.uid === user.uid
                ? bi('আমার স্ক্রিন দেখুন', 'Open My Dashboard')
                : bi('সদস্য ড্যাশবোর্ড দেখুন', 'View Member Dashboard')}
            </span>
          </button>
        )}

        {/* Prompt 23: plan / leave / fine for this member */}
        <section className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setPlanSheetOpen(true)}
            className="min-h-[48px] px-2 rounded-2xl border border-[#0B5D3B]/30 bg-[#EAF4EE]/60 text-sm font-bold text-[#0B5D3B] cursor-pointer"
          >
            {bi('নিয়মিত প্ল্যান', 'Meal plan')}
          </button>
          <button
            type="button"
            onClick={() => setLeaveSheetOpen(true)}
            className="min-h-[48px] px-2 rounded-2xl border border-[#F97316]/40 bg-[#FFF7ED]/60 text-sm font-bold text-[#C2410C] cursor-pointer"
          >
            {bi('ছুটি', 'Leave')}
          </button>
          <button
            type="button"
            onClick={() => setFineSheetOpen(true)}
            className="min-h-[48px] px-2 rounded-2xl border border-[#E3E9E4] bg-white text-sm font-bold text-[#14201A] cursor-pointer"
          >
            {bi('জরিমানা', 'Fines')}
          </button>
        </section>

        {/* Info Rows OR Manager Edit Form */}
        {!editing ? (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft divide-y divide-[#E3E9E4] overflow-hidden">
            {/* Mobile Number Row */}
            <div className="px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <Phone className="w-5 h-5 text-[#0B5D3B] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#5B6B62]">
                      {bi('মোবাইল নম্বর', 'Mobile number')}
                    </div>
                    {!editingSelfMobile && (
                      <div className="mt-0.5 text-base font-semibold text-[#14201A] tabular-nums">
                        {member.mobile ? (
                          <a
                            href={`tel:${member.mobile}`}
                            className="hover:text-[#0B5D3B] underline-offset-2 hover:underline"
                          >
                            {member.mobile}
                          </a>
                        ) : (
                          <span className="text-[#5B6B62] font-medium">
                            {bi('দেওয়া হয়নি', 'Not provided')}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {isOwnActiveProfile && !editingSelfMobile && (
                  <button
                    type="button"
                    onClick={handleStartSelfMobile}
                    className="min-h-[38px] px-3 rounded-xl bg-[#EAF4EE] hover:bg-[#D9ECE1] text-[#0B5D3B] text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    {bi('বদলান', 'Change')}
                  </button>
                )}
              </div>

              {isOwnActiveProfile && editingSelfMobile && (
                <form onSubmit={handleSaveSelfMobile} className="mt-3 pl-8 space-y-3">
                  {selfMobileError && (
                    <div
                      role="alert"
                      className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-2.5 text-xs text-[#DC2626] font-medium"
                    >
                      {selfMobileError}
                    </div>
                  )}
                  <input
                    type="tel"
                    inputMode="tel"
                    autoFocus
                    maxLength={MEMBER_CONSTRAINTS.MOBILE_MAX}
                    value={selfMobile}
                    onChange={(e) => setSelfMobile(e.target.value)}
                    disabled={savingSelfMobile}
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base tabular-nums focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                  />
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={savingSelfMobile}
                      className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
                    >
                      {savingSelfMobile && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>{t('common.save')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={savingSelfMobile}
                      onClick={handleCancelSelfMobile}
                      className="min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] text-sm font-semibold cursor-pointer"
                    >
                      {t('common.cancel')}
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Room & Bed Row */}
            <div className="px-5 py-4 flex items-start gap-3">
              <BedDouble className="w-5 h-5 text-[#0B5D3B] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#5B6B62]">
                  {bi('রুম ও বেড', 'Room & bed')}
                </div>
                <div className="mt-0.5 text-base font-semibold text-[#14201A]">
                  {roomBedText || (
                    <span className="text-[#5B6B62] font-medium">
                      {bi('ঠিক করা হয়নি', 'Not assigned')}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Join Date Row */}
            <div className="px-5 py-4 flex items-start gap-3">
              <Calendar className="w-5 h-5 text-[#0B5D3B] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#5B6B62]">
                  {bi('যোগ দেওয়ার তারিখ', 'Join date')}
                </div>
                <div className="mt-0.5 text-base font-semibold text-[#14201A] tabular-nums">
                  {formatDisplayDate(member.joinDate, lang)}
                </div>
              </div>
            </div>

            {/* Leave Date Row (if left) */}
            {member.status === 'left' && member.leaveDate && (
              <div className="px-5 py-4 flex items-start gap-3">
                <Calendar className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#5B6B62]">
                    {bi('ছেড়ে যাওয়ার তারিখ', 'Leave date')}
                  </div>
                  <div className="mt-0.5 text-base font-semibold text-[#14201A] tabular-nums">
                    {formatDisplayDate(member.leaveDate, lang)}
                  </div>
                </div>
              </div>
            )}

            {/* App Account Status Row */}
            <div className="px-5 py-4 flex items-start gap-3">
              <Smartphone className="w-5 h-5 text-[#0B5D3B] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#5B6B62]">
                  {bi('অ্যাপে যোগ দিয়েছেন', 'Joined app')}
                </div>
                <div className="mt-0.5 text-base font-semibold text-[#14201A] tabular-nums">
                  {member.isOffline ? (
                    <span className="text-[#5B6B62] font-medium">{appJoinedText}</span>
                  ) : (
                    appJoinedText
                  )}
                </div>
              </div>
            </div>
          </section>
        ) : (
          <form
            onSubmit={handleSaveEdit}
            noValidate
            className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 sm:p-6 space-y-4"
          >
            <h3 className="text-base sm:text-lg font-bold text-[#14201A]">
              {bi('তথ্য বদলান', 'Edit details')}
            </h3>

            {editError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] font-medium flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{editError}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="edit-member-name"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                {bi('নাম', 'Name')} <span className="text-[#DC2626]">*</span>
              </label>
              <input
                id="edit-member-name"
                type="text"
                required
                maxLength={MEMBER_CONSTRAINTS.NAME_MAX}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                disabled={savingEdit}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
              />
            </div>

            <div>
              <label
                htmlFor="edit-member-mobile"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                {bi('মোবাইল নম্বর', 'Mobile number')}
              </label>
              <input
                id="edit-member-mobile"
                type="tel"
                inputMode="tel"
                maxLength={MEMBER_CONSTRAINTS.MOBILE_MAX}
                value={editMobile}
                onChange={(e) => setEditMobile(e.target.value)}
                disabled={savingEdit}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base tabular-nums focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="edit-member-room"
                  className="block text-sm font-semibold text-[#14201A] mb-1.5"
                >
                  {bi('রুম', 'Room')}
                </label>
                <select
                  id="edit-member-room"
                  value={editRoomId}
                  onChange={(e) => setEditRoomId(e.target.value)}
                  disabled={savingEdit}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                >
                  <option value="">{bi('রুম নেই', 'No room')}</option>
                  {rooms.map((room) => (
                    <option key={room.id} value={room.id}>
                      {room.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="edit-member-bed"
                  className="block text-sm font-semibold text-[#14201A] mb-1.5"
                >
                  {bi('বেড', 'Bed')}
                </label>
                <input
                  id="edit-member-bed"
                  type="text"
                  maxLength={MEMBER_CONSTRAINTS.BED_MAX}
                  value={editBed}
                  onChange={(e) => setEditBed(e.target.value)}
                  disabled={savingEdit}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="edit-member-joindate"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                {bi('যোগ দেওয়ার তারিখ', 'Join date')}
              </label>
              <input
                id="edit-member-joindate"
                type="date"
                required
                max={todayYMD}
                value={editJoinDate}
                onChange={(e) => setEditJoinDate(e.target.value)}
                disabled={savingEdit}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base tabular-nums focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
              />
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <button
                type="submit"
                disabled={savingEdit}
                className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {savingEdit && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{t('common.save')}</span>
              </button>
              <button
                type="button"
                disabled={savingEdit}
                onClick={handleCancelEdit}
                className="flex-1 min-h-[48px] px-5 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        )}

        {/* Manager Only: Claim Offline Record Section */}
        {isActiveManager && member.isOffline && (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <h3 className="text-base sm:text-lg font-bold text-[#14201A]">
                {bi('অ্যাপ অ্যাকাউন্ট যুক্ত করুন', 'Link app account')}
              </h3>
            </div>

            {claimError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] font-medium"
              >
                {claimError}
              </div>
            )}

            {claimLoading ? (
              <div className="h-24 rounded-xl bg-[#F7F8F5] animate-pulse" />
            ) : claimCodeData ? (
              <div className="space-y-4">
                <div className="rounded-2xl bg-[#F7F8F5] border border-[#E3E9E4] px-5 py-4 text-center">
                  <div className="text-2xl sm:text-3xl font-extrabold tracking-[0.22em] text-[#0B5D3B] tabular-nums select-all">
                    {claimCodeData.code}
                  </div>
                  <div className="mt-1.5 text-xs font-semibold text-[#5B6B62] tabular-nums">
                    {bi(
                      `মেয়াদ: ${formatTimestampDhakaDate(claimCodeData.expiresAt)} পর্যন্ত`,
                      `Valid until: ${formatTimestampDhakaDate(claimCodeData.expiresAt)}`
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={claimWorking}
                    onClick={() => void handleCopyClaimCode()}
                    className="min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    {copiedCode ? (
                      <Check className="w-4 h-4" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                    <span>{bi('কপি করুন', 'Copy')}</span>
                  </button>

                  <button
                    type="button"
                    disabled={claimWorking}
                    onClick={() => void handleShareClaimCode()}
                    className="min-h-[48px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-semibold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>{bi('শেয়ার করুন', 'Share')}</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#E3E9E4]">
                  <button
                    type="button"
                    disabled={claimWorking}
                    onClick={() => void handleGenerateClaimCode(true)}
                    className="min-h-[42px] px-3 rounded-xl text-sm font-semibold text-[#0B5D3B] hover:bg-[#EAF4EE] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>{bi('নতুন কোড বানান', 'Generate new code')}</span>
                  </button>

                  <button
                    type="button"
                    disabled={claimWorking}
                    onClick={() => void handleCancelClaimCode()}
                    className="min-h-[42px] px-3 rounded-xl text-sm font-semibold text-[#DC2626] hover:bg-[#FEF2F2] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>{bi('কোড বাতিল করুন', 'Cancel code')}</span>
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={claimWorking}
                onClick={() => void handleGenerateClaimCode(false)}
                className="w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {claimWorking && <Loader2 className="w-5 h-5 animate-spin" />}
                <span>{bi('দাবির কোড বানান', 'Generate claim code')}</span>
              </button>
            )}
          </section>
        )}

        {/* Manager Only: Co-Manager (Helper) & Direct Manager Handover */}
        {canManageHelperOrTransfer && (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold text-[#14201A]">
                  {bi('সহ-ম্যানেজার ও দায়িত্ব হস্তান্তর', 'Co-Manager & Handover')}
                </h3>
                <p className="mt-0.5 text-xs text-[#5B6B62] leading-relaxed">
                  {bi(
                    'সহ-ম্যানেজার শুধু বাজার, জমা, মিল ও নোটিশে সাহায্য করতে পারেন; মেস সেটিংস বা সদস্য বদলাতে পারেন না।',
                    'Co-Managers can help with bazar, deposits, meals & notices only; they cannot change mess settings or members.'
                  )}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!isOnline || helperBusy}
                title={!isOnline ? t('common.offlineDisabled') : undefined}
                onClick={() => void handleToggleHelper()}
                className={`min-h-[48px] px-4 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer ${
                  member.isHelper
                    ? 'border border-[#DC2626]/35 text-[#DC2626] hover:bg-[#FEF2F2]'
                    : 'bg-[#EAF4EE] hover:bg-[#D9ECE1] text-[#0B5D3B] border border-[#0B5D3B]/25'
                }`}
              >
                {helperBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Award className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {member.isHelper
                    ? bi('সহ-ম্যানেজার সরান', 'Remove Co-Manager')
                    : bi('সহ-ম্যানেজার করুন', 'Make Co-Manager')}
                </span>
              </button>

              <button
                type="button"
                disabled={!isOnline}
                title={!isOnline ? t('common.offlineDisabled') : undefined}
                onClick={handleOpenTransferModal}
                className="min-h-[48px] px-4 rounded-xl bg-[#FFF7ED] hover:bg-[#FFEDD5] text-[#C2410C] border border-[#F97316]/35 font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <ArrowRightLeft className="w-4 h-4 shrink-0" />
                <span>{bi('ম্যানেজার দায়িত্ব দিন', 'Transfer Manager Role')}</span>
              </button>
            </div>
          </section>
        )}

        {/* Separate Status Action Zone (Manager Only) */}
        {isActiveManager && (
          <section className="pt-2">
            {isManagerMember ? (
              <div className="rounded-2xl bg-white border border-[#E3E9E4] px-5 py-4 text-sm font-medium text-[#5B6B62]">
                {bi('মেস ম্যানেজার এখান থেকে মেস ছাড়তে পারবেন না।', 'Mess manager cannot leave the mess from here.')}
              </div>
            ) : member.status === 'active' ? (
              <div className="rounded-2xl bg-white border border-[#DC2626]/25 p-5">
                <button
                  type="button"
                  disabled={!isOnline}
                  title={!isOnline ? t('common.offlineDisabled') : undefined}
                  onClick={handleOpenLeaveModal}
                  className="w-full min-h-[48px] px-5 rounded-xl border border-[#DC2626]/40 text-[#DC2626] hover:bg-[#FEF2F2] font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <UserMinus className="w-5 h-5" />
                  <span>{bi('মেস ছেড়েছেন বলে চিহ্নিত করুন', 'Mark as left')}</span>
                </button>
              </div>
            ) : (
              <div className="rounded-2xl bg-white border border-[#0B5D3B]/25 p-5">
                <button
                  type="button"
                  disabled={!isOnline}
                  title={!isOnline ? t('common.offlineDisabled') : undefined}
                  onClick={() => setReactivateModalOpen(true)}
                  className="w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <UserCheck className="w-5 h-5" />
                  <span>{bi('আবার সক্রিয় করুন', 'Reactivate member')}</span>
                </button>
              </div>
            )}
          </section>
        )}
      </main>

      {/* Mark Left Modal */}
      {leaveModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/45 px-4 flex items-center justify-center"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 space-y-4">
            <h2 className="text-lg font-bold text-[#14201A]">
              {bi('মেস ছেড়েছেন বলে চিহ্নিত করুন', 'Mark as left')}
            </h2>

            {leaveError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] font-medium"
              >
                {leaveError}
              </div>
            )}

            <div>
              <label
                htmlFor="member-leave-date"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                {bi('ছেড়ে যাওয়ার তারিখ', 'Leave date')}
              </label>
              <input
                id="member-leave-date"
                type="date"
                required
                min={member.joinDate}
                value={leaveDateInput}
                onChange={(e) => setLeaveDateInput(e.target.value)}
                disabled={statusSubmitting}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base tabular-nums focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
              />
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={statusSubmitting}
                onClick={() => void handleConfirmLeave()}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {statusSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bi('নিশ্চিত করুন', 'Confirm')}</span>
              </button>
              <button
                type="button"
                disabled={statusSubmitting}
                onClick={() => setLeaveModalOpen(false)}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reactivate Modal */}
      {reactivateModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/45 px-4 flex items-center justify-center"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 space-y-5">
            <h2 className="text-lg font-bold text-[#14201A]">
              {bi(
                `${member.name}-কে আবার সক্রিয় করবেন?`,
                `Reactivate ${member.name}?`
              )}
            </h2>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={statusSubmitting}
                onClick={() => void handleConfirmReactivate()}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {statusSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bi('আবার সক্রিয় করুন', 'Reactivate')}</span>
              </button>
              <button
                type="button"
                disabled={statusSubmitting}
                onClick={() => setReactivateModalOpen(false)}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Direct Manager Transfer Modal */}
      {transferModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/45 px-4 flex items-center justify-center"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 space-y-4">
            <h2 className="text-lg font-bold text-[#14201A]">
              {bi(
                `${member.name}-কে ম্যানেজার দায়িত্ব দেবেন?`,
                `Transfer manager role to ${member.name}?`
              )}
            </h2>
            <p className="text-xs sm:text-sm text-[#5B6B62] leading-relaxed">
              {bi(
                'সদস্য সম্মতি দিলে মেসের সব হিসাব ও তথ্য আগের মতোই থাকবে, শুধু ম্যানেজার ভূমিকা বদলাবে।',
                'Once accepted, all mess data and balances remain intact — only the manager role changes.'
              )}
            </p>

            {transferError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] font-medium"
              >
                {transferError}
              </div>
            )}

            <div className="space-y-2">
              <div className="text-xs font-bold text-[#5B6B62]">
                {bi('কখন থেকে কার্যকর হবে', 'Effective timing')}
              </div>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => setTransferScheduleMode('immediate')}
                  className={`min-h-[44px] px-3.5 rounded-xl border text-left text-sm font-semibold transition-colors cursor-pointer ${
                    transferScheduleMode === 'immediate'
                      ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#0B5D3B]'
                      : 'bg-white border-[#E3E9E4] text-[#14201A]'
                  }`}
                >
                  {bi('গ্রহণ করার সাথে সাথেই', 'Immediately upon acceptance')}
                </button>
                <button
                  type="button"
                  onClick={() => setTransferScheduleMode('next_month')}
                  className={`min-h-[44px] px-3.5 rounded-xl border text-left text-sm font-semibold transition-colors cursor-pointer ${
                    transferScheduleMode === 'next_month'
                      ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#0B5D3B]'
                      : 'bg-white border-[#E3E9E4] text-[#14201A]'
                  }`}
                >
                  {bi(
                    `পরবর্তী মাসের শুরু থেকে (${formatDisplayDate(nextMessMonthStartYMD, 'bn')})`,
                    `Next month start (${formatDisplayDate(nextMessMonthStartYMD, 'en')})`
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setTransferScheduleMode('custom')}
                  className={`min-h-[44px] px-3.5 rounded-xl border text-left text-sm font-semibold transition-colors cursor-pointer ${
                    transferScheduleMode === 'custom'
                      ? 'bg-[#EAF4EE] border-[#0B5D3B] text-[#0B5D3B]'
                      : 'bg-white border-[#E3E9E4] text-[#14201A]'
                  }`}
                >
                  {bi('নির্দিষ্ট তারিখ থেকে', 'From a custom date')}
                </button>
              </div>

              {transferScheduleMode === 'custom' && (
                <input
                  type="date"
                  min={addDaysYMD(todayYMD, 1)}
                  value={transferCustomDate}
                  onChange={(e) => setTransferCustomDate(e.target.value)}
                  disabled={transferSubmitting}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base tabular-nums focus:outline-none focus:border-[#0B5D3B]"
                />
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={transferSubmitting}
                onClick={() => void handleConfirmTransfer()}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-semibold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {transferSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bi('অনুরোধ পাঠান', 'Send offer')}</span>
              </button>
              <button
                type="button"
                disabled={transferSubmitting}
                onClick={() => setTransferModalOpen(false)}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
      {planSheetOpen && member && (
        <MealPlanSheet
          open
          onClose={() => setPlanSheetOpen(false)}
          mess={selectedMess}
          members={members}
          member={member}
        />
      )}
      {leaveSheetOpen && member && (
        <LeaveSheet
          open
          onClose={() => setLeaveSheetOpen(false)}
          mess={selectedMess}
          members={members}
          member={member}
        />
      )}
      {fineSheetOpen && member && (
        <FineSheet
          open
          onClose={() => setFineSheetOpen(false)}
          mess={selectedMess}
          members={members}
          member={member}
        />
      )}
    </div>
  );
};
