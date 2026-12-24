import React, { useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Eye,
  Loader2,
  Megaphone,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { notifyNoticePosted } from '../lib/notificationService';
import {
  formatDisplayDate,
  formatTimestampDhakaDateTime,
  getTodayDhakaYMD,
  isValidYMD,
} from '../lib/dateUtils';
import {
  computeNoticeSeenStats,
  NOTICE_CONSTRAINTS,
  partitionAndSortNotices,
  type Notice,
} from '../lib/noticeEngine';
import {
  acknowledgeNotice,
  createNotice,
  softDeleteNotice,
  subscribeMessNotices,
  toggleNoticePin,
  updateNotice,
} from '../lib/noticeService';

function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

export const NoticesPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const { selectedMess, members, messesLoading } = useMess();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();

  const [notices, setNotices] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [showExpired, setShowExpired] = useState(false);

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingNotice, setEditingNotice] = useState<Notice | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [pinned, setPinned] = useState(false);
  const [expiresAt, setExpiresAt] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Action states
  const [ackingId, setAckingId] = useState<string | null>(null);
  const [pinningId, setPinningId] = useState<string | null>(null);
  const [deletingNotice, setDeletingNotice] = useState<Notice | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [seenModalNoticeId, setSeenModalNoticeId] = useState<string | null>(null);

  const todayYMD = getTodayDhakaYMD();

  const isActiveManager = Boolean(
    selectedMess &&
      selectedMess.myRole === 'manager' &&
      selectedMess.myStatus === 'active'
  );
  const isActiveMember = Boolean(selectedMess && selectedMess.myStatus === 'active');
  const canManageNotices = Boolean(
    isActiveManager || (isActiveMember && selectedMess?.myIsHelper)
  );
  const noticeActorRole: 'manager' | 'member' = isActiveManager ? 'manager' : 'member';

  useEffect(() => {
    if (!selectedMess || !user) {
      setNotices([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError(false);

    const unsub = subscribeMessNotices(
      selectedMess.id,
      (list) => {
        setNotices(list);
        setLoading(false);
        setLoadError(false);
      },
      (err) => {
        console.error('Failed to subscribe notices:', err);
        setLoadError(true);
        setLoading(false);
      }
    );

    return () => unsub();
  }, [selectedMess?.id, user?.uid]);

  const { active: activeNotices, expired: expiredNotices } = useMemo(
    () => partitionAndSortNotices(notices, todayYMD),
    [notices, todayYMD]
  );

  const seenModalNotice = useMemo(
    () => notices.find((n) => n.id === seenModalNoticeId) ?? null,
    [notices, seenModalNoticeId]
  );

  const seenModalStats = useMemo(
    () => (seenModalNotice ? computeNoticeSeenStats(seenModalNotice, members) : null),
    [seenModalNotice, members]
  );

  const openCreateModal = () => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setEditingNotice(null);
    setTitle('');
    setBody('');
    setPinned(false);
    setExpiresAt('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (notice: Notice) => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setEditingNotice(notice);
    setTitle(notice.title);
    setBody(notice.body);
    setPinned(notice.pinned);
    setExpiresAt(notice.expiresAt ?? '');
    setFormError(null);
    setFormOpen(true);
  };

  const handleSaveNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMess || !user || saving) return;
    if (!isOnline) {
      setFormError(t('common.offlineDisabled'));
      return;
    }

    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    const cleanExpires = expiresAt.trim();

    if (!cleanTitle) {
      setFormError(bi('নোটিশের শিরোনাম লিখুন।', 'Please enter a notice title.'));
      return;
    }
    if (!cleanBody) {
      setFormError(bi('নোটিশের বিবরণ লিখুন।', 'Please enter notice details.'));
      return;
    }
    if (cleanExpires && !isValidYMD(cleanExpires)) {
      setFormError(bi('সঠিক তারিখ দিন।', 'Please enter a valid date.'));
      return;
    }

    setSaving(true);
    setFormError(null);
    const actorName = profile?.name || user.displayName || 'ম্যানেজার';

    try {
      if (editingNotice) {
        await updateNotice({
          messId: selectedMess.id,
          notice: editingNotice,
          actorUid: user.uid,
          actorName,
          actorRole: noticeActorRole,
          title: cleanTitle,
          body: cleanBody,
          pinned,
          expiresAt: cleanExpires || null,
        });
        showToast(bi('নোটিশ বদলানো হয়েছে ✓', 'Notice updated ✓'));
      } else {
        const createdId = await createNotice({
          messId: selectedMess.id,
          actorUid: user.uid,
          actorName,
          actorRole: noticeActorRole,
          title: cleanTitle,
          body: cleanBody,
          pinned,
          expiresAt: cleanExpires || null,
        });
        void notifyNoticePosted({
          messId: selectedMess.id,
          members,
          actorUid: user.uid,
          noticeTitle: cleanTitle,
          noticeId: typeof createdId === 'string' ? createdId : undefined,
        });
        showToast(bi('নোটিশ দেওয়া হয়েছে ✓', 'Notice posted ✓'));
      }
      setFormOpen(false);
    } catch (err) {
      console.error('Save notice failed:', err);
      setFormError(bi('নোটিশ সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।', 'Could not save notice. Try again.'));
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (notice: Notice) => {
    if (!selectedMess || !user || pinningId) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setPinningId(notice.id);
    try {
      await toggleNoticePin({
        messId: selectedMess.id,
        notice,
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || 'ম্যানেজার',
        actorRole: noticeActorRole,
        pinned: !notice.pinned,
      });
      showToast(!notice.pinned ? bi('নোটিশ উপরে রাখা হয়েছে ✓', 'Notice pinned ✓') : bi('পিন সরানো হয়েছে', 'Notice unpinned'));
    } catch (err) {
      console.error('Toggle pin failed:', err);
      showToast(bi('পিন পরিবর্তন করা যায়নি।', 'Could not update pin.'), 'error');
    } finally {
      setPinningId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!selectedMess || !user || !deletingNotice || deleting) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setDeleting(true);
    try {
      await softDeleteNotice({
        messId: selectedMess.id,
        notice: deletingNotice,
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || 'ম্যানেজার',
        actorRole: noticeActorRole,
      });
      setDeletingNotice(null);
      showToast(bi('নোটিশ মুছে ফেলা হয়েছে', 'Notice deleted'));
    } catch (err) {
      console.error('Soft delete notice failed:', err);
      showToast(bi('নোটিশ মুছা যায়নি। আবার চেষ্টা করুন।', 'Could not delete notice.'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleAcknowledge = async (notice: Notice) => {
    if (!selectedMess || !user || !isActiveMember || ackingId) return;
    if (notice.seenBy.includes(user.uid)) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setAckingId(notice.id);
    try {
      await acknowledgeNotice({
        messId: selectedMess.id,
        noticeId: notice.id,
        uid: user.uid,
      });
      showToast(bi('দেখেছি চিহ্নিত হয়েছে ✓', 'Marked as seen ✓'));
    } catch (err) {
      console.error('Acknowledge notice failed:', err);
      showToast(bi('চিহ্নিত করা যায়নি। আবার চেষ্টা করুন।', 'Could not mark as seen. Try again.'), 'error');
    } finally {
      setAckingId(null);
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Offline cached reading is enabled via Firestore persistentLocalCache

  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-32 rounded-lg bg-[#EAF4EE] animate-pulse" />
        </header>
        <main className="max-w-[1280px] w-full mx-auto px-4 py-6 space-y-3">
          <div className="h-28 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
          <div className="h-28 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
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

  const messQuery = '';

  const renderNoticeCard = (notice: Notice, isExpiredSection = false) => {
    const isLong =
      notice.body.length > 210 || notice.body.split('\n').length > 4;
    const isExpanded = expandedIds.has(notice.id);
    const hasSeen = notice.seenBy.includes(user.uid);
    const seenStats = canManageNotices
      ? computeNoticeSeenStats(notice, members)
      : null;
    const postedTime = formatTimestampDhakaDateTime(notice.createdAt, lang);

    const isPlatform = notice.source === 'platform';

    return (
      <article
        key={notice.id}
        className={`rounded-2xl shadow-soft p-4 sm:p-5 space-y-3 transition-colors ${
          isExpiredSection
            ? 'bg-white border border-[#E3E9E4] opacity-80'
            : isPlatform
              ? 'bg-[#FFFBF5] border-2 border-[#F97316]/55'
              : notice.pinned
                ? 'bg-white border-2 border-[#0B5D3B]/65'
                : 'bg-white border border-[#E3E9E4]'
        }`}
      >
        {/* Top Row: Badges + Title */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {isPlatform && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7ED] border border-[#F97316]/35 text-[#C2410C] px-2.5 py-0.5 text-[11px] font-bold">
                <Megaphone className="w-3 h-3" />
                {notice.senderName && notice.senderName !== 'Mess Manager টিম' ? notice.senderName : bi('মেস ফ্যামিলি টিম', 'MessFamily Team')}
              </span>
            )}
            {notice.pinned && !isExpiredSection && !isPlatform && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-0.5 text-[11px] font-bold">
                <Pin className="w-3 h-3" />
                {bi('উপরে রাখা', 'Pinned')}
              </span>
            )}
            {isExpiredSection && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2.5 py-0.5 text-[11px] font-semibold">
                {bi('মেয়াদ শেষ', 'Expired')}
              </span>
            )}
            {notice.updatedAt && !isPlatform && (
              <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] px-2 py-0.5 text-[11px] font-semibold">
                {bi('বদলানো হয়েছে', 'Edited')}
              </span>
            )}
          </div>

          <h2 className="text-base sm:text-lg font-bold text-[#14201A] leading-snug break-words">
            {notice.title}
          </h2>
        </div>

        {/* Body */}
        <div className="space-y-1.5">
          <p
            className={`text-sm sm:text-[15px] text-[#14201A] leading-relaxed whitespace-pre-line break-words ${
              isLong && !isExpanded ? 'line-clamp-3' : ''
            }`}
          >
            {notice.body}
          </p>
          {isLong && (
            <button
              type="button"
              onClick={() => toggleExpand(notice.id)}
              className="text-xs sm:text-sm font-semibold text-[#0B5D3B] hover:text-[#063D27] inline-flex items-center gap-1 cursor-pointer"
            >
              <span>{isExpanded ? bi('কম দেখুন', 'Show less') : bi('আরও পড়ুন', 'Read more')}</span>
              {isExpanded ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>

        {/* Meta row */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-[#5B6B62] tabular-nums">
          <span>{isPlatform ? (notice.senderName && notice.senderName !== 'Mess Manager টিম' ? notice.senderName : bi('মেস ফ্যামিলি টিম', 'MessFamily Team')) : notice.createdByName}</span>
          {postedTime && (
            <>
              <span className="text-[#CBD5CF]">·</span>
              <span>{postedTime}</span>
            </>
          )}
          {notice.expiresAt && (
            <>
              <span className="text-[#CBD5CF]">·</span>
              <span className="inline-flex items-center gap-1">
                <CalendarClock className="w-3.5 h-3.5 text-[#5B6B62]" />
                {bi('মেয়াদ:', 'Expires:')} {formatDisplayDate(notice.expiresAt)}
              </span>
            </>
          )}
        </div>

        {/* Footer Actions */}
        {(isActiveMember || canManageNotices) && (
          <div className="pt-3 border-t border-[#E3E9E4] flex flex-wrap items-center justify-between gap-2.5">
            {/* Left: Member "দেখেছি ✓" OR Manager/Helper Seen Count */}
            <div className="flex flex-wrap items-center gap-2">
              {isActiveMember && !isExpiredSection && (
                <button
                  type="button"
                  disabled={hasSeen || ackingId === notice.id || !isOnline}
                  title={!isOnline && !hasSeen ? t('common.offlineDisabled') : undefined}
                  onClick={() => void handleAcknowledge(notice)}
                  className={`min-h-[40px] px-3.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors ${
                    hasSeen
                      ? 'bg-[#EAF4EE] text-[#0B5D3B] border border-[#0B5D3B]/20 cursor-default'
                      : 'bg-[#0B5D3B] hover:bg-[#063D27] text-white cursor-pointer disabled:opacity-60'
                  }`}
                >
                  {ackingId === notice.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : hasSeen ? (
                    <CheckCheck className="w-4 h-4" />
                  ) : (
                    <Check className="w-4 h-4" />
                  )}
                  <span>{bi('দেখেছি ✓', 'Seen ✓')}</span>
                </button>
              )}

              {canManageNotices && seenStats && (
                <button
                  type="button"
                  onClick={() => setSeenModalNoticeId(notice.id)}
                  className="min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] hover:bg-[#EAF4EE] border border-[#E3E9E4] text-xs sm:text-sm font-semibold text-[#14201A] inline-flex items-center gap-1.5 tabular-nums transition-colors cursor-pointer"
                >
                  <Eye className="w-4 h-4 text-[#0B5D3B]" />
                  <span>
                    {bi(
                      `${seenStats.seenCount}/${seenStats.totalEligible} জন দেখেছেন`,
                      `${seenStats.seenCount}/${seenStats.totalEligible} seen`
                    )}
                  </span>
                </button>
              )}
            </div>

            {/* Right: Manager/Helper Controls (hidden for platform notices) */}
            {canManageNotices && !isPlatform && (
              <div className="flex items-center gap-1">
                {!isExpiredSection && (
                  <button
                    type="button"
                    disabled={pinningId === notice.id || !isOnline}
                    onClick={() => void handleTogglePin(notice)}
                    aria-label={notice.pinned ? bi('পিন সরান', 'Unpin') : bi('উপরে রাখুন', 'Pin')}
                    title={!isOnline ? t('common.offlineDisabled') : notice.pinned ? bi('পিন সরান', 'Unpin') : bi('উপরে রাখুন', 'Pin')}
                    className="w-10 h-10 rounded-xl hover:bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {pinningId === notice.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : notice.pinned ? (
                      <PinOff className="w-4 h-4" />
                    ) : (
                      <Pin className="w-4 h-4" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => openEditModal(notice)}
                  aria-label={bi('বদলান', 'Edit')}
                  title={!isOnline ? t('common.offlineDisabled') : bi('বদলান', 'Edit')}
                  className="w-10 h-10 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] hover:text-[#14201A] flex items-center justify-center transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => {
                    if (!isOnline) {
                      showToast(t('common.offlineDisabled'), 'error');
                      return;
                    }
                    setDeletingNotice(notice);
                  }}
                  aria-label={bi('মুছে ফেলুন', 'Delete')}
                  title={!isOnline ? t('common.offlineDisabled') : bi('মুছে ফেলুন', 'Delete')}
                  className="w-10 h-10 rounded-xl hover:bg-[#FEF2F2] text-[#5B6B62] hover:text-[#DC2626] flex items-center justify-center transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Sticky Header (Full bar on mobile; compact action bar only on desktop) */}
      <header
        className={`${canManageNotices ? 'block' : 'lg:hidden'} sticky top-[var(--env-bar-height)] lg:static z-30 h-16 lg:h-auto bg-white lg:bg-transparent border-b lg:border-b-0 border-[#E3E9E4]`}
      >
        <div className="max-w-[1280px] h-full mx-auto px-4 sm:px-6 xl:px-8 lg:pt-5 lg:pb-1 flex items-center justify-between lg:justify-end gap-3">
          <div className="lg:hidden flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate(`/app${messQuery}`)}
              aria-label={t('common.back')}
              className="w-10 h-10 -ml-2 rounded-xl hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-[#14201A] leading-tight truncate">
                {t('more.notices')}
              </h1>
              <p className="text-xs font-medium text-[#5B6B62] truncate">
                {selectedMess.name}
              </p>
            </div>
          </div>

          {canManageNotices && (
            <button
              type="button"
              disabled={!isOnline}
              title={!isOnline ? t('common.offlineDisabled') : undefined}
              onClick={openCreateModal}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>{bi('নোটিশ দিন', 'Post notice')}</span>
            </button>
          )}
        </div>
      </header>

      <OfflineBanner />

      <main className="max-w-[1280px] w-full mx-auto px-4 py-5 pb-12 space-y-4">
        {loading && (
          <div className="rounded-2xl bg-white border border-[#E3E9E4] p-8 flex flex-col items-center justify-center gap-3 text-[#5B6B62]">
            <Loader2 className="w-6 h-6 animate-spin text-[#0B5D3B]" />
            <p className="text-sm font-medium">{t('common.loading')}</p>
          </div>
        )}

        {loadError && (
          <div
            role="alert"
            className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/25 p-5 flex items-start gap-2.5 text-[#DC2626]"
          >
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <p className="text-sm font-semibold">
              {bi('নোটিশ লোড করা যায়নি। আবার চেষ্টা করুন।', 'Could not load notices. Please try again.')}
            </p>
          </div>
        )}

        {!loading && !loadError && activeNotices.length === 0 && (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-8 text-center space-y-3">
            <span className="w-12 h-12 mx-auto rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center">
              <Megaphone className="w-6 h-6" />
            </span>
            <h2 className="text-base font-bold text-[#14201A]">
              {bi('কোনো নোটিশ নেই।', 'No notices yet.')}
            </h2>
            <p className="text-xs sm:text-sm text-[#5B6B62] max-w-sm mx-auto leading-relaxed">
              {canManageNotices
                ? bi(
                    'মেসের জরুরি খবর, ভাড়ার তারিখ বা নিয়ম সবাইকে জানাতে নোটিশ দিন।',
                    'Post a notice to share rent dates, mess rules, or urgent updates.'
                  )
                : bi(
                    'ম্যানেজার নতুন কোনো নোটিশ দিলে এখানে দেখতে পাবেন।',
                    'Notices posted by the manager will appear here.'
                  )}
            </p>
            {canManageNotices && (
              <div className="pt-2">
                <button
                  type="button"
                  disabled={!isOnline}
                  title={!isOnline ? t('common.offlineDisabled') : undefined}
                  onClick={openCreateModal}
                  className="min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{bi('নোটিশ দিন', 'Post notice')}</span>
                </button>
              </div>
            )}
          </section>
        )}

        {!loading && !loadError && activeNotices.length > 0 && (
          <div className="space-y-3">
            {activeNotices.map((n) => renderNoticeCard(n, false))}
          </div>
        )}

        {/* Manager/Helper collapsed Expired Notices section */}
        {!loading && !loadError && canManageNotices && expiredNotices.length > 0 && (
          <section className="pt-2 space-y-3">
            <button
              type="button"
              onClick={() => setShowExpired((prev) => !prev)}
              className="w-full min-h-[48px] px-4 rounded-2xl bg-white border border-[#E3E9E4] hover:bg-[#F7F8F5] flex items-center justify-between text-sm font-bold text-[#5B6B62] transition-colors cursor-pointer"
            >
              <span className="tabular-nums">
                {bi(`মেয়াদ শেষ (${expiredNotices.length}টি)`, `Expired (${expiredNotices.length})`)}
              </span>
              {showExpired ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>

            {showExpired && (
              <div className="space-y-3">
                {expiredNotices.map((n) => renderNoticeCard(n, true))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Create / Edit Notice Modal */}
      {formOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="notice-modal-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setFormOpen(false);
          }}
        >
          <div className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E3E9E4]">
              <h2 id="notice-modal-title" className="text-lg font-bold text-[#14201A]">
                {editingNotice
                  ? bi('নোটিশ বদলান', 'Edit notice')
                  : bi('নতুন নোটিশ দিন', 'New notice')}
              </h2>
              <button
                type="button"
                disabled={saving}
                onClick={() => setFormOpen(false)}
                aria-label={t('common.close')}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveNotice} noValidate className="mt-4 space-y-4">
              {formError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="notice-title-input"
                  className="block text-sm font-semibold text-[#14201A] mb-1.5"
                >
                  {bi('শিরোনাম', 'Title')}
                </label>
                <input
                  id="notice-title-input"
                  type="text"
                  required
                  maxLength={NOTICE_CONSTRAINTS.TITLE_MAX}
                  placeholder={bi('যেমন: এই মাসের ভাড়া ৫ তারিখের মধ্যে', 'e.g. Pay rent by 5th of month')}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={saving}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                />
              </div>

              <div>
                <label
                  htmlFor="notice-body-input"
                  className="block text-sm font-semibold text-[#14201A] mb-1.5"
                >
                  {bi('বিবরণ', 'Details')}
                </label>
                <textarea
                  id="notice-body-input"
                  required
                  rows={4}
                  maxLength={NOTICE_CONSTRAINTS.BODY_MAX}
                  placeholder={bi('বিস্তারিত লিখুন...', 'Write details...')}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  disabled={saving}
                  className="w-full px-3.5 py-3 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 resize-y"
                />
              </div>

              {/* Pin Toggle */}
              <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-4 py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-[#14201A]">
                    {bi('উপরে রাখুন', 'Pin to top')}
                  </div>
                  <div className="text-xs text-[#5B6B62]">
                    {bi('পিন করলে সবার উপরে ও হোমে দেখাবে', 'Pinned notices show at the top and on Home')}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={pinned}
                  disabled={saving}
                  onClick={() => setPinned((p) => !p)}
                  className={`relative w-12 h-7 rounded-full transition-colors shrink-0 cursor-pointer ${
                    pinned ? 'bg-[#0B5D3B]' : 'bg-[#CBD5CF]'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow-sm transition-transform ${
                      pinned ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Optional Expiry Date */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="notice-expiry-input"
                    className="text-sm font-semibold text-[#14201A]"
                  >
                    {bi('মেয়াদ শেষের তারিখ (ঐচ্ছিক)', 'Expiry date (optional)')}
                  </label>
                  {expiresAt && (
                    <button
                      type="button"
                      onClick={() => setExpiresAt('')}
                      className="text-xs font-semibold text-[#DC2626] hover:underline cursor-pointer"
                    >
                      {bi('মুছুন', 'Clear')}
                    </button>
                  )}
                </div>
                <input
                  id="notice-expiry-input"
                  type="date"
                  value={expiresAt}
                  min={todayYMD}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  disabled={saving}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-[#14201A] text-base tabular-nums focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                />
                <p className="mt-1 text-xs text-[#5B6B62]">
                  {bi(
                    'তারিখ পার হলে সদস্যদের তালিকা থেকে নিজে থেকেই সরে যাবে।',
                    'Automatically hides from member view after this date.'
                  )}
                </p>
              </div>

              <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{editingNotice ? t('common.save') : bi('নোটিশ দিন', 'Post notice')}</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setFormOpen(false)}
                  className="flex-1 min-h-[48px] px-5 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingNotice && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-notice-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) setDeletingNotice(null);
          }}
        >
          <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 pb-8 sm:p-6 space-y-4">
            <h3 id="delete-notice-title" className="text-lg font-bold text-[#14201A]">
              {bi('এই নোটিশটি মুছে ফেলবেন?', 'Delete this notice?')}
            </h3>
            <p className="text-sm text-[#5B6B62] break-words">
              {bi(
                `“${deletingNotice.title}” — মুছে ফেললে সদস্যরা আর দেখতে পাবেন না।`,
                `“${deletingNotice.title}” — members will no longer see it.`
              )}
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {deleting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bi('মুছে ফেলুন', 'Delete')}</span>
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeletingNotice(null)}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manager Seen-By Details Modal */}
      {seenModalNotice && seenModalStats && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="seen-modal-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSeenModalNoticeId(null);
          }}
        >
          <div className="w-full sm:max-w-md max-h-[82dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 id="seen-modal-title" className="text-base font-bold text-[#14201A]">
                  {bi('কারা দেখেছেন', 'Seen by')}
                </h3>
                <p className="text-xs text-[#5B6B62] truncate">
                  {seenModalNotice.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSeenModalNoticeId(null)}
                aria-label={t('common.close')}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {/* Seen List */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-[#0B5D3B] uppercase tracking-wide tabular-nums">
                  {bi(
                    `দেখেছেন (${seenModalStats.seenMembers.length})`,
                    `Seen (${seenModalStats.seenMembers.length})`
                  )}
                </h4>
                {seenModalStats.seenMembers.length === 0 ? (
                  <p className="text-sm text-[#5B6B62]">
                    {bi('এখনো কেউ “দেখেছি” চাপেননি।', 'No one has marked this as seen yet.')}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {seenModalStats.seenMembers.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-2.5 rounded-xl bg-[#EAF4EE]/60 px-3 py-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {m.photoURL ? (
                            <img
                              src={m.photoURL}
                              alt={m.name}
                              className="w-8 h-8 rounded-full object-cover shrink-0"
                            />
                          ) : (
                            <span className="w-8 h-8 rounded-full bg-[#0B5D3B] text-white text-xs font-bold flex items-center justify-center shrink-0">
                              {getInitials(m.name)}
                            </span>
                          )}
                          <span className="text-sm font-semibold text-[#14201A] truncate">
                            {m.name}
                          </span>
                        </div>
                        <CheckCheck className="w-4 h-4 text-[#0B5D3B] shrink-0" />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Unseen List */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-[#5B6B62] uppercase tracking-wide tabular-nums">
                  {bi(
                    `এখনো দেখেননি (${seenModalStats.unseenMembers.length})`,
                    `Not seen yet (${seenModalStats.unseenMembers.length})`
                  )}
                </h4>
                {seenModalStats.unseenMembers.length === 0 ? (
                  <p className="text-sm text-[#0B5D3B] font-medium">
                    {bi('সব সক্রিয় সদস্য দেখেছেন ✓', 'All active members have seen this ✓')}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {seenModalStats.unseenMembers.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-2.5 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3 py-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {m.photoURL ? (
                            <img
                              src={m.photoURL}
                              alt={m.name}
                              className="w-8 h-8 rounded-full object-cover shrink-0"
                            />
                          ) : (
                            <span className="w-8 h-8 rounded-full bg-[#E3E9E4] text-[#14201A] text-xs font-bold flex items-center justify-center shrink-0">
                              {getInitials(m.name)}
                            </span>
                          )}
                          <span className="text-sm font-medium text-[#14201A] truncate">
                            {m.name}
                          </span>
                        </div>
                        {m.isOffline && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white text-[#5B6B62] border border-[#E3E9E4] shrink-0">
                            {bi('অফলাইন', 'Offline')}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
