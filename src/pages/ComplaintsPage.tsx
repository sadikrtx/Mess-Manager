import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { OfflineBanner } from '../components/OfflineBanner';
import { ResolveComplaintSheet } from '../components/ResolveComplaintSheet';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { getSafeUiErrorMessage } from '../lib/authErrors';
import { formatTaka } from '../lib/bazarEngine';
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_CONSTRAINTS,
  findSimilarOpenComplaints,
  getComplaintCategoryLabel,
  getComplaintStatusLabel,
  getComplaintUrgencyLabel,
  getRepairCostPayerLabel,
  isUnconfirmedAfter3Days,
  type ComplaintAssignType,
  type ComplaintCategory,
  type ComplaintNote,
  type ComplaintStatus,
  type ComplaintTicket,
  type ComplaintUrgency,
} from '../lib/complaintsEngine';
import {
  addComplaintNote,
  confirmComplaintResolved,
  createComplaint,
  subscribeComplaintNotes,
  subscribeMessComplaints,
  updateComplaintProgress,
} from '../lib/complaintsService';
import {
  formatDisplayDate,
  formatTimestampDhakaDateTime,
  getTodayDhakaYMD,
} from '../lib/dateUtils';
import type { MessMember } from '../lib/messService';

export const ComplaintsPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const {
    selectedMess,
    members,
    rooms,
    monthsByKey,
    messesLoading,
    membersLoading,
    membersReady,
  } = useMess();
  const { isOnline } = useOfflineSync();
  const { lang, bi, t } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const searchParams = useMemo(
    () => new URLSearchParams(location.search),
    [location.search]
  );
  const initialUrgentFilter = searchParams.get('filter') === 'urgent';
  const ticketParam = searchParams.get('ticket');

  const [tickets, setTickets] = useState<ComplaintTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [activeTab, setActiveTab] = useState<ComplaintStatus>('open');
  const [urgentOnly, setUrgentOnly] = useState<boolean>(initialUrgentFilter);

  // Raise complaint modal state
  const [raiseOpen, setRaiseOpen] = useState(false);
  const [titleInput, setTitleInput] = useState('');
  const [categoryInput, setCategoryInput] = useState<ComplaintCategory>('water');
  const [urgencyInput, setUrgencyInput] = useState<ComplaintUrgency>('normal');
  const [descInput, setDescInput] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [forOfflineMember, setForOfflineMember] = useState(false);
  const [offlineMemberId, setOfflineMemberId] = useState('');
  const [duplicateOverrideConfirmed, setDuplicateOverrideConfirmed] =
    useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Detail modal state
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(
    ticketParam
  );
  const [notes, setNotes] = useState<ComplaintNote[]>([]);
  const [notesLoading, setNotesLoading] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // Manager/Helper progress controls inside Detail modal
  const [assignType, setAssignType] = useState<ComplaintAssignType | ''>('');
  const [assignMemberId, setAssignMemberId] = useState('');
  const [assignExternalName, setAssignExternalName] = useState('');
  const [expectedDateInput, setExpectedDateInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Resolve sheet state
  const [resolveTicket, setResolveTicket] = useState<ComplaintTicket | null>(
    null
  );

  useEffect(() => {
    if (searchParams.get('filter') === 'urgent') {
      setUrgentOnly(true);
    }
  }, [searchParams]);

  useEffect(() => {
    if (ticketParam) {
      setSelectedTicketId(ticketParam);
    }
  }, [ticketParam]);

  useEffect(() => {
    if (!photoFile) {
      setPhotoPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(photoFile);
    setPhotoPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  const isActive = Boolean(
    selectedMess && selectedMess.myStatus === 'active' && !selectedMess.deactivated
  );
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

  const myMember = useMemo<MessMember | null>(() => {
    if (!user) return null;
    return (
      members.find((m) => m.uid === user.uid && m.status === 'active') ??
      members.find((m) => m.uid === user.uid) ??
      null
    );
  }, [members, user]);

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  const offlineActiveMembers = useMemo(
    () => activeMembers.filter((m) => m.isOffline && !m.uid),
    [activeMembers]
  );

  const actorName =
    profile?.name || user?.displayName || myMember?.name || 'সদস্য';

  useEffect(() => {
    if (!selectedMess || !user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(false);
    const unsub = subscribeMessComplaints(
      selectedMess.id,
      (list) => {
        setTickets(list);
        setLoading(false);
      },
      (err) => {
        console.error('Complaints subscribe failed:', err);
        setLoadError(true);
        setLoading(false);
      }
    );
    return () => unsub();
  }, [selectedMess?.id, user?.uid]);

  const selectedTicket = useMemo(
    () => tickets.find((tItem) => tItem.id === selectedTicketId) ?? null,
    [tickets, selectedTicketId]
  );

  // Sync detail modal editable fields when switching ticket
  useEffect(() => {
    if (!selectedTicket || !selectedMess) {
      setNotes([]);
      return;
    }
    setAssignType(selectedTicket.assignedToType ?? '');
    setAssignMemberId(selectedTicket.assignedToMemberId ?? '');
    setAssignExternalName(
      selectedTicket.assignedToType === 'external'
        ? selectedTicket.assignedToName ?? ''
        : ''
    );
    setExpectedDateInput(selectedTicket.expectedDate ?? '');
    setNoteInput('');
    setDetailError(null);
    setNotesLoading(true);

    const unsub = subscribeComplaintNotes(
      selectedMess.id,
      selectedTicket.id,
      (list) => {
        setNotes(list);
        setNotesLoading(false);
      },
      () => {
        setNotesLoading(false);
      }
    );
    return () => unsub();
  }, [selectedMess?.id, selectedTicket?.id]);

  // Duplicate guard (same category + similar title open within 7 days)
  const duplicateMatches = useMemo(() => {
    if (!raiseOpen) return [];
    return findSimilarOpenComplaints({
      tickets,
      category: categoryInput,
      title: titleInput,
    });
  }, [raiseOpen, tickets, categoryInput, titleInput]);

  useEffect(() => {
    setDuplicateOverrideConfirmed(false);
  }, [titleInput, categoryInput]);

  const tabCounts = useMemo(() => {
    const open = tickets.filter((tItem) => tItem.status === 'open').length;
    const in_progress = tickets.filter(
      (tItem) => tItem.status === 'in_progress'
    ).length;
    const resolved = tickets.filter(
      (tItem) => tItem.status === 'resolved'
    ).length;
    return { open, in_progress, resolved };
  }, [tickets]);

  const visibleTickets = useMemo(() => {
    return tickets.filter((tItem) => {
      if (tItem.status !== activeTab) return false;
      if (urgentOnly && tItem.urgency !== 'urgent') return false;
      return true;
    });
  }, [tickets, activeTab, urgentOnly]);

  // If urgent param is passed and open tab has 0 urgent while in_progress has urgent, auto-switch once
  useEffect(() => {
    if (!initialUrgentFilter || loading) return;
    const openUrgent = tickets.some(
      (tItem) => tItem.status === 'open' && tItem.urgency === 'urgent'
    );
    const inProgUrgent = tickets.some(
      (tItem) => tItem.status === 'in_progress' && tItem.urgency === 'urgent'
    );
    if (!openUrgent && inProgUrgent) {
      setActiveTab('in_progress');
    }
  }, [initialUrgentFilter, loading, tickets]);

  if (authReady && !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  const handleOpenRaise = () => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setTitleInput('');
    setCategoryInput('water');
    setUrgencyInput('normal');
    setDescInput('');
    setPhotoFile(null);
    setForOfflineMember(false);
    setOfflineMemberId(offlineActiveMembers[0]?.id ?? '');
    setDuplicateOverrideConfirmed(false);
    setFormError(null);
    setRaiseOpen(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMess || !user || !isActive || submitting) return;
    if (!isOnline) {
      setFormError(t('common.offlineDisabled'));
      return;
    }
    setFormError(null);

    const cleanTitle = titleInput.trim();
    if (!cleanTitle) {
      setFormError(
        bi('অভিযোগের শিরোনাম লিখুন।', 'Please enter a complaint title.')
      );
      return;
    }

    if (duplicateMatches.length > 0 && !duplicateOverrideConfirmed) {
      setFormError(
        bi(
          'একই ধরনের অভিযোগ আগেই খোলা আছে। নিচের তালিকায় দেখুন অথবা তবুও জমা দেওয়ার অনুমোদন দিন।',
          'A similar complaint is already open. Check below or confirm to submit anyway.'
        )
      );
      return;
    }

    const targetMember =
      forOfflineMember && isManagerOrHelper
        ? offlineActiveMembers.find((m) => m.id === offlineMemberId) ?? null
        : myMember;

    if (!targetMember) {
      setFormError(
        bi('সদস্যের তথ্য পাওয়া যায়নি।', 'Member record could not be resolved.')
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await createComplaint({
        messId: selectedMess.id,
        messName: selectedMess.name,
        title: cleanTitle,
        description: descInput,
        category: categoryInput,
        urgency: urgencyInput,
        photoFile,
        raisedByMember: targetMember,
        enteredByUid: user.uid,
        actorRole: isActiveManager ? 'manager' : 'member',
        members,
        lang,
      });

      if (res.photoError) {
        showToast(res.photoError);
      } else {
        showToast(
          bi('অভিযোগ জমা হয়েছে ✓', 'Complaint submitted ✓')
        );
      }
      setRaiseOpen(false);
      setActiveTab('open');
      setUrgentOnly(false);
    } catch (err) {
      console.error('Create complaint failed:', err);
      setFormError(
        getSafeUiErrorMessage(
          err,
          bi(
            'অভিযোগ জমা দেওয়া যায়নি। আবার চেষ্টা করুন।',
            'Could not submit complaint. Please try again.'
          ),
          lang
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveManagerProgress = async (
    nextStatus: 'open' | 'in_progress'
  ) => {
    if (!selectedMess || !selectedTicket || !user || !isManagerOrHelper || detailBusy) {
      return;
    }
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    if (assignType === 'member' && !assignMemberId) {
      setDetailError(bi('কাকে দায়িত্ব দেবেন তা বেছে নিন।', 'Select a member to assign.'));
      return;
    }
    if (assignType === 'external' && !assignExternalName.trim()) {
      setDetailError(bi('কর্মীর নাম লিখুন।', 'Enter worker name.'));
      return;
    }

    setDetailBusy(true);
    setDetailError(null);
    try {
      const assignedMember =
        assignType === 'member'
          ? activeMembers.find((m) => m.id === assignMemberId) ?? null
          : null;

      await updateComplaintProgress({
        messId: selectedMess.id,
        messName: selectedMess.name,
        ticket: selectedTicket,
        nextStatus,
        assignedToType: assignType === '' ? null : assignType,
        assignedToMember: assignedMember,
        assignedToExternalName: assignExternalName,
        expectedDate: expectedDateInput.trim() || null,
        progressNote: noteInput,
        actorUid: user.uid,
        actorName,
        actorRole: isActiveManager ? 'manager' : 'helper',
      });
      setNoteInput('');
      setActiveTab(nextStatus);
      setSelectedTicketId(null);
      showToast(
        nextStatus === 'in_progress'
          ? bi('অবস্থা "চলছে" করা হয়েছে ✓', 'Marked in progress ✓')
          : bi('তথ্য আপডেট হয়েছে ✓', 'Ticket updated ✓')
      );
    } catch (err) {
      console.error('Update progress failed:', err);
      const msg = getSafeUiErrorMessage(
        err,
        bi('আপডেট করা যায়নি। আবার চেষ্টা করুন।', 'Could not update ticket.'),
        lang
      );
      setDetailError(msg);
      showToast(msg, 'error');
    } finally {
      setDetailBusy(false);
    }
  };

  const handlePostNoteOnly = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMess || !selectedTicket || !user || detailBusy) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    const clean = noteInput.trim();
    if (!clean) return;

    const isRaiser =
      Boolean(selectedTicket.raisedByUid) &&
      selectedTicket.raisedByUid === user.uid;
    if (!isManagerOrHelper && !isRaiser) return;

    setDetailBusy(true);
    setDetailError(null);
    try {
      await addComplaintNote({
        messId: selectedMess.id,
        complaintId: selectedTicket.id,
        text: clean,
        kind: isManagerOrHelper ? 'progress' : 'comment',
        authorUid: user.uid,
        authorName: actorName,
        authorRole: isActiveManager
          ? 'manager'
          : isManagerOrHelper
            ? 'helper'
            : 'member',
      });
      setNoteInput('');
      showToast(bi('মন্তব্য যোগ হয়েছে ✓', 'Note added ✓'));
    } catch (err) {
      console.error('Post note failed:', err);
      setDetailError(
        getSafeUiErrorMessage(
          err,
          bi('মন্তব্য যোগ করা যায়নি।', 'Could not add note.'),
          lang
        )
      );
    } finally {
      setDetailBusy(false);
    }
  };

  const handleRaiserConfirmResolved = async () => {
    if (!selectedMess || !selectedTicket || !user || detailBusy) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setDetailBusy(true);
    setDetailError(null);
    try {
      await confirmComplaintResolved({
        messId: selectedMess.id,
        ticket: selectedTicket,
        actorUid: user.uid,
        actorName,
        actorRole: isActiveManager
          ? 'manager'
          : isManagerOrHelper
            ? 'helper'
            : 'member',
      });
      setSelectedTicketId(null);
      showToast(bi('সমাধান নিশ্চিত করা হয়েছে ✓', 'Resolution confirmed ✓'));
    } catch (err) {
      console.error('Confirm resolved failed:', err);
      const msg = getSafeUiErrorMessage(
        err,
        bi('নিশ্চিত করা যায়নি। আবার চেষ্টা করুন।', 'Could not confirm resolution.'),
        lang
      );
      setDetailError(msg);
      showToast(msg, 'error');
    } finally {
      setDetailBusy(false);
    }
  };

  const backHref = selectedMess ? `/app/more?mess=${selectedMess.id}` : '/app/more';

  return (
    <div className="min-h-screen bg-[#F7F8F5] text-[#14201A] pb-10">
      {/* Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:static z-30 bg-white lg:bg-transparent border-b lg:border-b-0 border-[#E3E9E4]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 xl:px-8 py-3 lg:pt-4 lg:pb-0 flex items-center justify-between lg:justify-end gap-2">
          <div className="flex lg:hidden items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate(backHref)}
              aria-label={t('common.back')}
              className="w-11 h-11 rounded-xl hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5 text-[#14201A]" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-[#14201A] truncate">
                {bi('অভিযোগ ও মেরামত', 'Complaints & Maintenance')}
              </h1>
              {selectedMess && (
                <p className="text-xs text-[#5B6B62] truncate">
                  {selectedMess.name}
                </p>
              )}
            </div>
          </div>

          {selectedMess && isActive && (
            <button
              type="button"
              onClick={handleOpenRaise}
              className="min-h-[44px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{bi('নতুন অভিযোগ', 'New issue')}</span>
            </button>
          )}
        </div>
      </header>

      <main className="max-w-[1280px] mx-auto px-4 sm:px-6 xl:px-8 pt-4 space-y-4">
        <OfflineBanner />

        {messesLoading ||
        (Boolean(selectedMess) && (!membersReady || (membersLoading && members.length === 0))) ||
        loading ? (
          <div className="space-y-3" aria-busy="true">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-28 rounded-2xl bg-white border border-[#E3E9E4] p-4 animate-pulse"
              >
                <div className="h-4 w-24 bg-[#E3E9E4] rounded mb-3" />
                <div className="h-5 w-3/4 bg-[#EAF4EE] rounded mb-2" />
                <div className="h-3 w-1/2 bg-[#F1F5F2] rounded" />
              </div>
            ))}
          </div>
        ) : !selectedMess ? (
          <div className="rounded-2xl bg-white border border-[#E3E9E4] p-6 text-center text-sm text-[#5B6B62]">
            {bi('কোনো মেস নির্বাচন করা হয়নি।', 'No mess selected.')}
          </div>
        ) : loadError ? (
          <div className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/20 p-5 text-center space-y-2">
            <AlertCircle className="w-6 h-6 text-[#DC2626] mx-auto" />
            <p className="text-sm font-semibold text-[#991B1B]">
              {bi('অভিযোগ তালিকা লোড করা যায়নি।', 'Could not load complaints.')}
            </p>
          </div>
        ) : (
          <>
            {/* Status Tabs */}
            <div className="rounded-2xl bg-white border border-[#E3E9E4] p-1.5 grid grid-cols-3 gap-1.5 shadow-soft">
              {(
                [
                  { id: 'open', bn: 'খোলা', en: 'Open', count: tabCounts.open },
                  {
                    id: 'in_progress',
                    bn: 'চলছে',
                    en: 'In progress',
                    count: tabCounts.in_progress,
                  },
                  {
                    id: 'resolved',
                    bn: 'সমাধান হয়েছে',
                    en: 'Solved',
                    count: tabCounts.resolved,
                  },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`min-h-[44px] px-2 rounded-xl text-xs sm:text-sm font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                      active
                        ? 'bg-[#0B5D3B] text-white'
                        : 'text-[#5B6B62] hover:bg-[#F7F8F5]'
                    }`}
                  >
                    <span className="truncate">{bi(tab.bn, tab.en)}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-[#F1F5F2] text-[#14201A]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Urgent Filter Chip */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setUrgentOnly((prev) => !prev)}
                className={`min-h-[40px] px-3.5 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  urgentOnly
                    ? 'bg-[#F97316] text-white border-[#F97316]'
                    : 'bg-white text-[#5B6B62] border-[#E3E9E4] hover:bg-[#FFF7ED]'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>
                  {urgentOnly
                    ? bi('শুধু জরুরি দেখাচ্ছে ✕', 'Urgent only ✕')
                    : bi('শুধু জরুরি ফিল্টার করুন', 'Filter urgent only')}
                </span>
              </button>

              {isManagerOrHelper && (
                <span className="text-xs font-semibold text-[#5B6B62] tabular-nums">
                  {bi(
                    `চলমান: ${tabCounts.open + tabCounts.in_progress}টি`,
                    `Active: ${tabCounts.open + tabCounts.in_progress}`
                  )}
                </span>
              )}
            </div>

            {/* Ticket List */}
            {visibleTickets.length === 0 ? (
              <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-5 sm:p-6 shadow-soft flex flex-col sm:flex-row items-center sm:justify-between gap-4 text-center sm:text-left">
                <div className="flex flex-col sm:flex-row items-center gap-3.5 min-w-0">
                  <span className="w-11 h-11 rounded-2xl bg-[#EAF4EE] dark:bg-[#1C3A2C] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
                    <Wrench className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm sm:text-base font-bold text-[#14201A] dark:text-[#EDF3EF]">
                      {urgentOnly
                        ? bi(
                            'এই ধাপে কোনো জরুরি অভিযোগ নেই',
                            'No urgent complaints in this tab'
                          )
                        : bi(
                            'এই তালিকায় কোনো অভিযোগ নেই',
                            'No complaints here'
                          )}
                    </div>
                    <p className="text-xs text-[#5B6B62] dark:text-[#9CB0A5] mt-0.5">
                      {bi(
                        'মেসের কোনো সমস্যা হলে এখান থেকে জানাতে পারবেন।',
                        'Report any mess maintenance or issue from here.'
                      )}
                    </p>
                  </div>
                </div>
                {isActive && activeTab === 'open' && !urgentOnly && (
                  <button
                    type="button"
                    onClick={handleOpenRaise}
                    className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span>{bi('সমস্যা জানান', 'Raise complaint')}</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {visibleTickets.map((ticket) => {
                  const warnUnconfirmed = isUnconfirmedAfter3Days(ticket);
                  return (
                    <button
                      key={ticket.id}
                      type="button"
                      onClick={() => setSelectedTicketId(ticket.id)}
                      className="w-full text-left rounded-2xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/40 p-4 shadow-soft transition-colors space-y-2.5 cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-0.5 text-[11px] font-bold">
                            {getComplaintCategoryLabel(ticket.category, lang)}
                          </span>
                          {ticket.urgency === 'urgent' && (
                            <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30 px-2.5 py-0.5 text-[11px] font-bold inline-flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" />
                              <span>
                                {getComplaintUrgencyLabel('urgent', lang)}
                              </span>
                            </span>
                          )}
                          {warnUnconfirmed && (
                            <span className="rounded-full bg-[#FFFBEB] text-[#B45309] border border-[#D97706]/30 px-2.5 py-0.5 text-[11px] font-bold">
                              {bi('নিশ্চিত বাকি', 'Confirm pending')}
                            </span>
                          )}
                          {ticket.status === 'resolved' &&
                            ticket.raiserConfirmed && (
                              <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-0.5 text-[11px] font-bold inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>{bi('নিশ্চিত', 'Confirmed')}</span>
                              </span>
                            )}
                        </div>

                        {ticket.photoUrl && (
                          <img
                            src={ticket.photoUrl}
                            alt=""
                            className="w-12 h-12 rounded-xl object-cover border border-[#E3E9E4] shrink-0"
                          />
                        )}
                      </div>

                      <div className="text-base font-bold text-[#14201A] leading-snug break-words">
                        {ticket.title}
                      </div>

                      {ticket.description && (
                        <p className="text-xs sm:text-sm text-[#5B6B62] line-clamp-2 break-words">
                          {ticket.description}
                        </p>
                      )}

                      <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5B6B62]">
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <User className="w-3.5 h-3.5 shrink-0" />
                          <span className="font-semibold text-[#14201A] truncate">
                            {ticket.raisedByName}
                          </span>
                          {ticket.createdAt && (
                            <span className="tabular-nums truncate">
                              ·{' '}
                              {formatTimestampDhakaDateTime(
                                ticket.createdAt,
                                lang
                              )}
                            </span>
                          )}
                        </span>

                        {ticket.assignedToName && (
                          <span className="rounded-full bg-[#F7F8F5] border border-[#E3E9E4] px-2.5 py-0.5 text-[11px] font-semibold text-[#14201A]">
                            {bi(
                              `দায়িত্ব: ${ticket.assignedToName}`,
                              `Assigned: ${ticket.assignedToName}`
                            )}
                          </span>
                        )}
                      </div>

                      {ticket.repairCost && ticket.repairCost.amount > 0 && (
                        <div className="pt-1 flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] px-2.5 py-0.5 font-bold tabular-nums">
                            {formatTaka(ticket.repairCost.amount)} ·{' '}
                            {getRepairCostPayerLabel(
                              ticket.repairCost.payer,
                              ticket.repairCost.payerMemberName,
                              lang
                            )}
                          </span>
                          {ticket.linkedFixedCostId && !ticket.linkedFixedCostVoided && (
                            <span className="text-[#0B5D3B] font-semibold">
                              ✓ {bi('হিসাবে ফিক্সড খরচ যুক্ত', 'Added to Hisab')}
                            </span>
                          )}
                          {ticket.linkedFixedCostVoided && (
                            <span className="text-[#DC2626] font-semibold">
                              ✕ {bi('ফিক্সড খরচ বাতিল হয়েছে', 'Fixed cost voided')}
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      {/* Raise Complaint Modal */}
      {raiseOpen && selectedMess && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submitting) setRaiseOpen(false);
          }}
        >
          <div className="w-full sm:max-w-lg max-h-[92dvh] bg-white rounded-t-2xl sm:rounded-2xl flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3 shrink-0">
              <h2 className="text-lg font-bold text-[#14201A]">
                {bi('নতুন অভিযোগ / মেরামত', 'New Complaint / Maintenance')}
              </h2>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setRaiseOpen(false)}
                aria-label={t('common.close')}
                className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleCreateSubmit}
              noValidate
              className="flex-1 overflow-y-auto px-5 py-5 space-y-4"
            >
              {formError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] font-medium flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <div className="text-xs font-bold text-[#5B6B62] mb-1.5">
                  {bi('ধরন নির্বাচন করুন', 'Category')}
                </div>
                <div className="flex flex-wrap gap-2">
                  {COMPLAINT_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      disabled={submitting}
                      onClick={() => setCategoryInput(cat.id)}
                      className={`min-h-[40px] px-3 rounded-full border text-xs font-bold transition-colors cursor-pointer ${
                        categoryInput === cat.id
                          ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                          : 'bg-white text-[#14201A] border-[#E3E9E4] hover:bg-[#EAF4EE]/60'
                      }`}
                    >
                      {lang === 'en' ? cat.en : cat.bn}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                  {bi('সমস্যার শিরোনাম *', 'Title *')}
                </label>
                <input
                  type="text"
                  required
                  maxLength={COMPLAINT_CONSTRAINTS.TITLE_MAX}
                  disabled={submitting}
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder={bi(
                    'যেমন: বাথরুমের কল থেকে পানি পড়ছে',
                    'e.g. Bathroom tap leaking'
                  )}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>

              {/* Duplicate Guard Warning */}
              {duplicateMatches.length > 0 && (
                <div className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/35 p-3.5 space-y-2.5">
                  <div className="flex items-start gap-2 text-xs font-bold text-[#B45309]">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      {bi(
                        'একই ধরনের অভিযোগ খোলা আছে (গত ৭ দিনে):',
                        'Similar complaint already open (last 7 days):'
                      )}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {duplicateMatches.slice(0, 3).map((dup) => (
                      <button
                        key={dup.id}
                        type="button"
                        onClick={() => {
                          setRaiseOpen(false);
                          setActiveTab(dup.status);
                          setSelectedTicketId(dup.id);
                        }}
                        className="w-full text-left rounded-lg bg-white border border-[#D97706]/30 px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-[#FFF7ED] cursor-pointer"
                      >
                        <span className="font-bold text-[#14201A] truncate">
                          {dup.title}
                        </span>
                        <span className="text-[#0B5D3B] font-bold shrink-0">
                          {bi('দেখুন →', 'Open →')}
                        </span>
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center gap-2 text-xs font-semibold text-[#92400E] cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={duplicateOverrideConfirmed}
                      onChange={(e) =>
                        setDuplicateOverrideConfirmed(e.target.checked)
                      }
                      className="w-4 h-4 accent-[#0B5D3B]"
                    />
                    <span>
                      {bi(
                        'তবুও নতুন অভিযোগ হিসেবে জমা দিতে চাই',
                        'Submit as a new complaint anyway'
                      )}
                    </span>
                  </label>
                </div>
              )}

              <div>
                <div className="text-xs font-bold text-[#5B6B62] mb-1.5">
                  {bi('জরুরি মাত্রা', 'Urgency')}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'normal', bn: 'সাধারণ', en: 'Normal' },
                      { id: 'urgent', bn: 'জরুরি 🚨', en: 'Urgent 🚨' },
                    ] as const
                  ).map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      disabled={submitting}
                      onClick={() => setUrgencyInput(u.id)}
                      className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                        urgencyInput === u.id
                          ? u.id === 'urgent'
                            ? 'bg-[#F97316] text-white border-[#F97316]'
                            : 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                          : 'bg-white text-[#14201A] border-[#E3E9E4]'
                      }`}
                    >
                      {lang === 'en' ? u.en : u.bn}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                  {bi('বিস্তারিত বিবরণ (ঐচ্ছিক)', 'Details (optional)')}
                </label>
                <textarea
                  rows={3}
                  maxLength={COMPLAINT_CONSTRAINTS.DESCRIPTION_MAX}
                  disabled={submitting}
                  value={descInput}
                  onChange={(e) => setDescInput(e.target.value)}
                  placeholder={bi(
                    'কোথায় ও কী সমস্যা হচ্ছে লিখুন...',
                    'Describe location and details...'
                  )}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>

              {/* Photo Attachment */}
              <div>
                <div className="text-xs font-bold text-[#5B6B62] mb-1.5">
                  {bi('ছবি যোগ করুন (ঐচ্ছিক)', 'Attach photo (optional)')}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    setPhotoFile(file);
                  }}
                />
                {photoPreviewUrl ? (
                  <div className="relative rounded-xl overflow-hidden border border-[#E3E9E4] bg-[#F7F8F5]">
                    <img
                      src={photoPreviewUrl}
                      alt={bi('ছবির প্রিভিউ', 'Photo preview')}
                      className="w-full max-h-48 object-contain"
                    />
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setPhotoFile(null);
                        if (fileInputRef.current) {
                          fileInputRef.current.value = '';
                        }
                      }}
                      className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full min-h-[44px] px-4 rounded-xl border border-dashed border-[#0B5D3B]/40 bg-[#EAF4EE]/40 text-[#0B5D3B] text-xs font-bold inline-flex items-center justify-center gap-2 hover:bg-[#EAF4EE] cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>{bi('গ্যালারি / ক্যামেরা থেকে ছবি নিন', 'Choose photo')}</span>
                  </button>
                )}
              </div>

              {/* Offline Member On-Behalf Option for Manager/Helper */}
              {isManagerOrHelper && offlineActiveMembers.length > 0 && (
                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3 space-y-2.5">
                  <label className="flex items-center gap-2 text-xs font-bold text-[#14201A] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={forOfflineMember}
                      disabled={submitting}
                      onChange={(e) => setForOfflineMember(e.target.checked)}
                      className="w-4 h-4 accent-[#0B5D3B]"
                    />
                    <span>
                      {bi(
                        'অফলাইন সদস্যের পক্ষে অভিযোগ লিখুন',
                        'Raise on behalf of an offline member'
                      )}
                    </span>
                  </label>
                  {forOfflineMember && (
                    <select
                      value={offlineMemberId}
                      disabled={submitting}
                      onChange={(e) => setOfflineMemberId(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A]"
                    >
                      {offlineActiveMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              <div className="flex gap-2.5 pt-2 pb-safe">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setRaiseOpen(false)}
                  className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] bg-white text-[#14201A] font-semibold text-sm cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={
                    submitting ||
                    (duplicateMatches.length > 0 && !duplicateOverrideConfirmed)
                  }
                  className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {submitting
                      ? bi('জমা হচ্ছে...', 'Submitting...')
                      : bi('জমা দিন', 'Submit')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Ticket Detail Modal */}
      {selectedTicket && selectedMess && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !detailBusy) {
              setSelectedTicketId(null);
            }
          }}
        >
          <div className="w-full sm:max-w-lg max-h-[92dvh] bg-white rounded-t-2xl sm:rounded-2xl flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3 shrink-0">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-0.5 text-xs font-bold">
                  {getComplaintCategoryLabel(selectedTicket.category, lang)}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    selectedTicket.urgency === 'urgent'
                      ? 'bg-[#FFF7ED] text-[#C2410C]'
                      : 'bg-[#F7F8F5] text-[#5B6B62]'
                  }`}
                >
                  {getComplaintStatusLabel(selectedTicket, lang)}
                </span>
              </div>
              <button
                type="button"
                disabled={detailBusy}
                onClick={() => setSelectedTicketId(null)}
                aria-label={t('common.close')}
                className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
              {detailError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] font-medium flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{detailError}</span>
                </div>
              )}

              <div>
                <h2 className="text-lg font-extrabold text-[#14201A] break-words">
                  {selectedTicket.title}
                </h2>
                <div className="mt-1 text-xs text-[#5B6B62] flex flex-wrap items-center gap-2">
                  <span>
                    {bi('অভিযোগকারী:', 'Raised by:')}{' '}
                    <strong className="text-[#14201A]">
                      {selectedTicket.raisedByName}
                    </strong>
                    {selectedTicket.enteredForOffline && (
                      <span> ({bi('অফলাইন', 'Offline')})</span>
                    )}
                  </span>
                  {selectedTicket.createdAt && (
                    <span className="tabular-nums">
                      ·{' '}
                      {formatTimestampDhakaDateTime(
                        selectedTicket.createdAt,
                        lang
                      )}
                    </span>
                  )}
                </div>
              </div>

              {selectedTicket.description && (
                <p className="text-sm text-[#14201A] bg-[#F7F8F5] rounded-xl p-3.5 border border-[#E3E9E4] break-words whitespace-pre-wrap">
                  {selectedTicket.description}
                </p>
              )}

              {selectedTicket.photoUrl && (
                <button
                  type="button"
                  onClick={() => setLightboxUrl(selectedTicket.photoUrl)}
                  className="block w-full rounded-xl overflow-hidden border border-[#E3E9E4] bg-[#F7F8F5] cursor-pointer group relative"
                >
                  <img
                    src={selectedTicket.photoUrl}
                    alt={selectedTicket.title}
                    className="w-full max-h-56 object-cover"
                  />
                  <span className="absolute bottom-2 right-2 rounded-full bg-black/65 text-white px-2.5 py-1 text-[11px] font-bold inline-flex items-center gap-1">
                    <ImageIcon className="w-3 h-3" />
                    <span>{bi('বড় করে দেখুন', 'Zoom')}</span>
                  </span>
                </button>
              )}

              {/* Resolution & Repair Cost Summary */}
              {selectedTicket.status === 'resolved' && (
                <div className="rounded-2xl bg-[#EAF4EE]/70 border border-[#0B5D3B]/25 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#063D27] inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-[#0B5D3B]" />
                      <span>
                        {getComplaintStatusLabel(selectedTicket, lang)}
                      </span>
                    </span>
                    {selectedTicket.resolvedAt && (
                      <span className="text-[11px] text-[#5B6B62] tabular-nums">
                        {formatTimestampDhakaDateTime(
                          selectedTicket.resolvedAt,
                          lang
                        )}
                      </span>
                    )}
                  </div>

                  {selectedTicket.resolutionNote && (
                    <p className="text-sm text-[#14201A] font-medium break-words">
                      {selectedTicket.resolutionNote}
                    </p>
                  )}

                  {selectedTicket.repairCost &&
                    selectedTicket.repairCost.amount > 0 && (
                      <div className="pt-2 border-t border-[#0B5D3B]/15 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[#5B6B62] font-semibold">
                            {bi('মেরামত খরচ:', 'Repair cost:')}
                          </span>
                          <span className="font-extrabold text-[#14201A] tabular-nums">
                            {formatTaka(selectedTicket.repairCost.amount)} ·{' '}
                            {getRepairCostPayerLabel(
                              selectedTicket.repairCost.payer,
                              selectedTicket.repairCost.payerMemberName,
                              lang
                            )}
                          </span>
                        </div>

                        {selectedTicket.linkedFixedCostId && (
                          <div className="flex items-center justify-between gap-2 pt-1">
                            {selectedTicket.linkedFixedCostVoided ? (
                              <span className="text-[#DC2626] font-bold">
                                ✕{' '}
                                {bi(
                                  `হিসাবের ফিক্সড খরচ বাতিল হয়েছে${selectedTicket.linkedFixedCostVoidReason ? `: ${selectedTicket.linkedFixedCostVoidReason}` : ''}`,
                                  `Linked fixed cost voided`
                                )}
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  navigate(
                                    `/app/fixed-costs?mess=${selectedMess.id}${selectedTicket.linkedFixedCostMonthKey ? `&month=${selectedTicket.linkedFixedCostMonthKey}` : ''}`
                                  )
                                }
                                className="text-[#0B5D3B] font-bold inline-flex items-center gap-1 hover:underline cursor-pointer"
                              >
                                <span>
                                  {bi(
                                    'হিসাবে ফিক্সড খরচ দেখুন',
                                    'View in Fixed Costs'
                                  )}
                                </span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                </div>
              )}

              {/* Raiser Confirm Resolved Button */}
              {selectedTicket.status === 'resolved' &&
                !selectedTicket.raiserConfirmed &&
                (selectedTicket.raisedByUid === user?.uid ||
                  (selectedTicket.enteredForOffline && isManagerOrHelper)) && (
                  <button
                    type="button"
                    disabled={detailBusy || !isOnline}
                    onClick={() => void handleRaiserConfirmResolved()}
                    className="w-full min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {detailBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Check className="w-4 h-4" />
                    )}
                    <span>{bi('সমাধান পেয়েছি ✓', 'Confirm solved ✓')}</span>
                  </button>
                )}

              {/* Manager / Co-manager Actions */}
              {isManagerOrHelper && (
                <div className="rounded-2xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 space-y-3.5">
                  <div className="text-xs font-bold text-[#14201A]">
                    {bi('ম্যানেজার / সহ-ম্যানেজার পরিচালনা', 'Manage ticket')}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#5B6B62] mb-1">
                        {bi('দায়িত্ব দিন', 'Assign to')}
                      </label>
                      <select
                        value={assignType}
                        disabled={detailBusy}
                        onChange={(e) =>
                          setAssignType(
                            e.target.value as ComplaintAssignType | ''
                          )
                        }
                        className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-xs font-bold text-[#14201A]"
                      >
                        <option value="">
                          {bi('নির্ধারিত নয়', 'Unassigned')}
                        </option>
                        <option value="member">
                          {bi('মেস সদস্য', 'Mess member')}
                        </option>
                        <option value="external">
                          {bi('মিস্ত্রি / বাইরের কর্মী', 'External worker')}
                        </option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#5B6B62] mb-1">
                        {bi('সম্ভাব্য সমাধান তারিখ', 'Expected date')}
                      </label>
                      <div className="relative">
                        <input
                          type="date"
                          min={getTodayDhakaYMD()}
                          disabled={detailBusy}
                          value={expectedDateInput}
                          onChange={(e) => setExpectedDateInput(e.target.value)}
                          className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-xs font-bold text-[#14201A]"
                        />
                      </div>
                    </div>
                  </div>

                  {assignType === 'member' && (
                    <select
                      value={assignMemberId}
                      disabled={detailBusy}
                      onChange={(e) => setAssignMemberId(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-xs font-semibold text-[#14201A]"
                    >
                      <option value="">
                        {bi('সদস্য বেছে নিন', 'Pick a member')}
                      </option>
                      {activeMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  )}

                  {assignType === 'external' && (
                    <input
                      type="text"
                      maxLength={COMPLAINT_CONSTRAINTS.ASSIGNEE_NAME_MAX}
                      disabled={detailBusy}
                      value={assignExternalName}
                      onChange={(e) => setAssignExternalName(e.target.value)}
                      placeholder={bi(
                        'মিস্ত্রির নাম লিখুন (যেমন: ইলেকট্রিশিয়ান রফিক)',
                        'Worker name (e.g. Plumber Karim)'
                      )}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-xs font-semibold text-[#14201A]"
                    />
                  )}

                  {selectedTicket.expectedDate && (
                    <div className="text-[11px] text-[#5B6B62] inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" />
                      <span>
                        {bi('সম্ভাব্য তারিখ:', 'Expected:')}{' '}
                        {formatDisplayDate(selectedTicket.expectedDate, lang)}
                      </span>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    {selectedTicket.status !== 'in_progress' && (
                      <button
                        type="button"
                        disabled={detailBusy || !isOnline}
                        onClick={() =>
                          void handleSaveManagerProgress('in_progress')
                        }
                        className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        {detailBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Clock className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {detailBusy
                            ? bi('আপডেট হচ্ছে...', 'Updating...')
                            : bi('কাজ চলছে করুন', 'Set in progress')}
                        </span>
                      </button>
                    )}

                    {selectedTicket.status === 'in_progress' && (
                      <button
                        type="button"
                        disabled={detailBusy || !isOnline}
                        onClick={() =>
                          void handleSaveManagerProgress('in_progress')
                        }
                        className="flex-1 min-h-[44px] px-3 rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#EAF4EE] text-[#14201A] font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        {detailBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>
                          {detailBusy
                            ? bi('সংরক্ষণ হচ্ছে...', 'Saving...')
                            : bi('তথ্য আপডেট', 'Save assignment')}
                        </span>
                      </button>
                    )}

                    {selectedTicket.status !== 'resolved' && (
                      <button
                        type="button"
                        disabled={detailBusy || !isOnline}
                        onClick={() => setResolveTicket(selectedTicket)}
                        className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{bi('সমাধান হয়েছে', 'Resolve')}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Append-Only Notes & Comments Timeline */}
              <div className="space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#5B6B62]">
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>{bi('অগ্রগতি ও মন্তব্য', 'Updates & comments')}</span>
                </div>

                {notesLoading ? (
                  <div className="h-16 rounded-xl bg-[#F7F8F5] animate-pulse" />
                ) : notes.length === 0 ? (
                  <div className="text-xs text-[#5B6B62] bg-[#F7F8F5] rounded-xl p-3">
                    {bi('এখনো কোনো মন্তব্য নেই।', 'No updates or comments yet.')}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {notes.map((n) => (
                      <div
                        key={n.id}
                        className={`rounded-xl p-3 border text-xs space-y-1 ${
                          n.kind === 'system'
                            ? 'bg-[#FEF2F2] border-[#DC2626]/20'
                            : n.kind === 'progress'
                              ? 'bg-[#EAF4EE]/60 border-[#0B5D3B]/20'
                              : 'bg-[#F7F8F5] border-[#E3E9E4]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#14201A]">
                            {n.authorName}
                          </span>
                          {n.createdAt && (
                            <span className="text-[11px] text-[#5B6B62] tabular-nums">
                              {formatTimestampDhakaDateTime(n.createdAt, lang)}
                            </span>
                          )}
                        </div>
                        <p className="text-[#14201A] break-words">{n.text}</p>
                      </div>
                    ))}
                  </div>
                )}

                {(isManagerOrHelper ||
                  (Boolean(selectedTicket.raisedByUid) &&
                    selectedTicket.raisedByUid === user?.uid)) && (
                  <form onSubmit={handlePostNoteOnly} className="flex gap-2">
                    <input
                      type="text"
                      maxLength={COMPLAINT_CONSTRAINTS.NOTE_MAX}
                      disabled={detailBusy}
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      placeholder={
                        isManagerOrHelper
                          ? bi(
                              'কাজের আপডেট নোট লিখুন...',
                              'Add progress update note...'
                            )
                          : bi(
                              'ফলো-আপ মন্তব্য লিখুন...',
                              'Write follow-up comment...'
                            )
                      }
                      className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-xs font-medium text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                    />
                    <button
                      type="submit"
                      disabled={detailBusy || !noteInput.trim() || !isOnline}
                      aria-label={bi('পাঠান', 'Send')}
                      className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-[#0B5D3B] text-white flex items-center justify-center disabled:opacity-50 cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Resolve + Repair Cost Confirm Sheet */}
      {selectedMess && user && (
        <ResolveComplaintSheet
          ticket={resolveTicket}
          mess={selectedMess}
          members={members}
          rooms={rooms}
          monthsByKey={monthsByKey}
          actorUid={user.uid}
          actorName={actorName}
          actorRole={isActiveManager ? 'manager' : 'helper'}
          onClose={() => setResolveTicket(null)}
          onResolved={() => {
            setResolveTicket(null);
            setSelectedTicketId(null);
            setActiveTab('resolved');
          }}
        />
      )}

      {/* Fullscreen Photo Lightbox */}
      {lightboxUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] bg-black/90 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            aria-label={t('common.close')}
            className="absolute top-4 right-4 w-11 h-11 rounded-full bg-white/15 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={lightboxUrl}
            alt=""
            className="max-w-full max-h-[85dvh] rounded-xl object-contain"
          />
        </div>
      )}
    </div>
  );
};
