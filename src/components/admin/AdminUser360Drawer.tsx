import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Ban,
  Building2,
  Calendar,
  ExternalLink,
  Eye,
  EyeOff,
  Headphones,
  Laptop,
  Loader2,
  Lock,
  Mail,
  Megaphone,
  MessageSquare,
  MoreVertical,
  Phone,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Star,
  UserCheck,
  X,
} from 'lucide-react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { adminDb } from '../../lib/firebase';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import {
  isSuperAdminEmail,
  maskEmailForDisplay,
  maskPhoneForDisplay,
} from '../../lib/adminConfig';
import {
  classifyUserStatus,
  getUserStatusBadgeClass,
  getUserStatusLabel,
} from '../../lib/adminIntelligenceEngine';
import type { AdminMessSummary, AdminUserSummary } from '../../lib/adminService';
import {
  fetchUser360Data,
  recordAdminContactReveal,
  sendAdminDirectUserNotice,
  type User360Data,
} from '../../lib/admin360Service';
import { fetchUserReferralDetailAdmin } from '../../lib/growthSeoService';
import { getSafeUiErrorMessage } from '../../lib/authErrors';
import {
  PERFORMANCE_BADGE_META,
  getPerformanceBadgeLabel,
} from '../../lib/performanceReportEngine';

interface AdminUser360DrawerProps {
  user: AdminUserSummary;
  messesById: Map<string, AdminMessSummary>;
  actorUid: string;
  actorEmail: string;
  canAct: boolean;
  onClose: () => void;
  onOpenModeration: () => void;
  onOpenSupport?: () => void;
  onOpenViewAs: (messId: string, targetUid: string, targetName: string) => void;
  onRequestToggleStatus: () => void;
  onRequestToggleFeedBan: () => void;
}

function formatDate(
  ms: number | null | undefined,
  fallback = '—',
  lang: string = 'bn'
): string {
  if (!ms) return fallback;
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'bn-BD', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(ms));
  } catch {
    return fallback;
  }
}

function formatDateTime(ms: number | null | undefined, lang: string = 'bn'): string {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'bn-BD', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return '—';
  }
}

export const AdminUser360Drawer: React.FC<AdminUser360DrawerProps> = ({
  user,
  messesById,
  actorUid,
  actorEmail,
  canAct,
  onClose,
  onOpenModeration,
  onOpenSupport,
  onOpenViewAs,
  onRequestToggleStatus,
  onRequestToggleFeedBan,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();

  const [data, setData] = useState<User360Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [emailRevealed, setEmailRevealed] = useState(false);
  const [phoneRevealed, setPhoneRevealed] = useState(false);
  const [revealingField, setRevealingField] = useState<'email' | 'phone' | null>(null);

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Direct broadcast/notice to this user
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [noticeSending, setNoticeSending] = useState(false);
  const [noticeError, setNoticeError] = useState<string | null>(null);

  const isProtected = user.uid === actorUid || isSuperAdminEmail(user.email);
  const statusBucket = classifyUserStatus(user);

  const [referralInfo, setReferralInfo] = useState<{
    code: string;
    inviteUrl: string;
    referrerUid: string | null;
    referrerCode: string | null;
    referredUserIds: string[];
  } | null>(null);

  const [userTickets, setUserTickets] = useState<
    Array<{
      id: string;
      subject: string;
      status: string;
      priority: string;
      updatedAtMs: number | null;
    }>
  >([]);

  useEffect(() => {
    setEmailRevealed(false);
    setPhoneRevealed(false);
    setMenuOpen(false);
    setLoading(true);
    setLoadError(null);
    setReferralInfo(null);
    setUserTickets([]);
    let cancelled = false;
    void fetchUser360Data(user, messesById)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        console.error('User 360 load failed:', err);
        if (!cancelled) {
          setLoadError(
            bn
              ? 'ইউজারের বিস্তারিত তথ্য লোড করা যায়নি।'
              : 'Could not load User 360 profile.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    void fetchUserReferralDetailAdmin(user.uid).then((info) => {
      if (!cancelled) setReferralInfo(info);
    });
    void getDocs(
      query(collection(adminDb, 'supportTickets'), where('userUid', '==', user.uid))
    )
      .then((snap) => {
        if (cancelled) return;
        const list = snap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          const ts = raw.updatedAt as { toMillis?: () => number } | null | undefined;
          return {
            id: d.id,
            subject: String(raw.subject ?? ''),
            status: String(raw.status ?? 'open'),
            priority: String(raw.priority ?? 'normal'),
            updatedAtMs: typeof ts?.toMillis === 'function' ? ts.toMillis() : null,
          };
        });
        list.sort((a, b) => (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0));
        setUserTickets(list);
      })
      .catch(() => {
        if (!cancelled) setUserTickets([]);
      });
    return () => {
      cancelled = true;
    };
  }, [user.uid, messesById, bn]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (noticeOpen && !noticeSending) {
        setNoticeOpen(false);
        return;
      }
      if (menuOpen) {
        setMenuOpen(false);
        return;
      }
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [noticeOpen, noticeSending, menuOpen, onClose]);

  const handleReveal = async (field: 'email' | 'phone') => {
    const currentlyShown = field === 'email' ? emailRevealed : phoneRevealed;
    if (currentlyShown) {
      if (field === 'email') setEmailRevealed(false);
      else setPhoneRevealed(false);
      return;
    }
    if (field === 'email' && !user.email) return;
    if (field === 'phone' && !user.phone) return;
    setRevealingField(field);
    try {
      await recordAdminContactReveal({
        actorEmail,
        targetUid: user.uid,
        targetName: user.name,
        field,
      });
      if (field === 'email') setEmailRevealed(true);
      else setPhoneRevealed(true);
      showToast(
        bn
          ? 'প্রদর্শন অডিট লগে সংরক্ষিত হয়েছে।'
          : 'Contact reveal recorded in audit log.'
      );
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'অডিট লগ সংরক্ষণ করা যায়নি।' : 'Could not record reveal audit.'
        ),
        'error'
      );
    } finally {
      setRevealingField(null);
    }
  };

  const handleSendNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (noticeSending) return;
    setNoticeError(null);
    if (noticeTitle.trim().length < 2) {
      setNoticeError(bn ? 'শিরোনাম লিখুন।' : 'Enter a title.');
      return;
    }
    if (noticeBody.trim().length < 3) {
      setNoticeError(bn ? 'বার্তা লিখুন।' : 'Enter a message.');
      return;
    }
    setNoticeSending(true);
    try {
      await sendAdminDirectUserNotice({
        actorUid,
        actorEmail,
        targetUid: user.uid,
        targetName: user.name,
        targetMessId: data?.activeMess?.messId ?? user.activeMessId ?? null,
        title: noticeTitle,
        body: noticeBody,
      });
      showToast(
        bn ? 'ইউজারকে বার্তা পাঠানো হয়েছে।' : 'Message sent to this user.'
      );
      setNoticeOpen(false);
      setNoticeTitle('');
      setNoticeBody('');
    } catch (err) {
      setNoticeError(
        getSafeUiErrorMessage(
          err,
          bn ? 'বার্তা পাঠানো যায়নি।' : 'Could not send message.'
        )
      );
    } finally {
      setNoticeSending(false);
    }
  };

  const roleLabel = (role: string) => {
    if (role === 'manager') return bn ? 'ম্যানেজার' : 'Manager';
    if (role === 'co-manager') return bn ? 'কো-ম্যানেজার' : 'Co-manager';
    if (role === 'helper') return bn ? 'সহকারী' : 'Helper';
    return bn ? 'সদস্য' : 'Member';
  };

  const settlementBadge = (outcome: string, amt: number | null) => {
    if (outcome === 'active') {
      return (
        <span className="rounded-md bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] px-2 py-0.5 text-[11px] font-bold">
          {bn ? 'চলমান' : 'Current'}
        </span>
      );
    }
    if (outcome === 'settled') {
      return (
        <span className="rounded-md bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] px-2 py-0.5 text-[11px] font-bold">
          {bn ? 'পরিশোধিত' : 'Settled'}
        </span>
      );
    }
    if (outcome === 'dibe') {
      return (
        <span className="rounded-md bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5] px-2 py-0.5 text-[11px] font-bold tabular-nums">
          {bn ? `দিবে ৳${amt ?? 0}` : `Due ৳${amt ?? 0}`}
        </span>
      );
    }
    if (outcome === 'pabe') {
      return (
        <span className="rounded-md bg-[#FFF7ED] dark:bg-[#2C1B10] text-[#C2410C] dark:text-[#FDBA74] px-2 py-0.5 text-[11px] font-bold tabular-nums">
          {bn ? `পাবে ৳${amt ?? 0}` : `Receives ৳${amt ?? 0}`}
        </span>
      );
    }
    return (
      <span className="rounded-md bg-[#F1F5F2] dark:bg-[#1B2C24] text-[#5B6B62] dark:text-[#98ABA0] px-2 py-0.5 text-[11px] font-bold">
        {bn ? 'রেকর্ড নেই' : 'No settlement'}
      </span>
    );
  };

  const perf = data?.performanceReport ?? null;
  const badgeKey = perf?.badgeKey ?? data?.publicBadge?.badgeKey ?? 'new_user';
  const badgeMeta = PERFORMANCE_BADGE_META[badgeKey];

  const activityTotal = data
    ? data.activity.seatPosts.length +
      data.activity.feedPosts.length +
      data.activity.feedComments.length +
      data.activity.enquiriesSent.length +
      data.activity.reportsFiled.length
    : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={bn ? 'ইউজার ৩৬০ বিস্তারিত' : 'User 360 profile'}
      className="fixed inset-x-0 bottom-0 top-[var(--env-bar-height)] z-50 flex justify-end bg-[#14201A]/50 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full lg:max-w-3xl h-full flex flex-col bg-[#F7F8F5] dark:bg-[#0D1612] border-l border-[#E3E9E4] dark:border-[#24372E] shadow-2xl overflow-hidden">
        {/* Sticky Drawer Header */}
        <div className="px-4 sm:px-6 py-4 bg-white dark:bg-[#13201A] border-b border-[#E3E9E4] dark:border-[#24372E] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.name}
                className="w-11 h-11 rounded-2xl object-cover border border-[#E3E9E4] dark:border-[#24372E] shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-2xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] font-bold text-base flex items-center justify-center shrink-0">
                {user.name.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                  {user.name}
                </h2>
                <span
                  className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold shrink-0 ${getUserStatusBadgeClass(statusBucket)}`}
                >
                  {getUserStatusLabel(statusBucket, lang)}
                </span>
                {data?.publicBadge?.verified && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] px-2 py-0.5 text-[11px] font-bold shrink-0">
                    <UserCheck className="w-3 h-3" />
                    {bn ? 'যাচাইকৃত' : 'Verified'}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums truncate">
                {bn ? 'ইউজার ৩৬০ · যোগদান:' : 'User 360 · Joined:'}{' '}
                {formatDate(user.createdAtMs, '—', lang)} ·{' '}
                {bn ? 'শেষ সক্রিয়:' : 'Last active:'}{' '}
                {formatDateTime(user.lastActiveAtMs, lang)}
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label={bn ? 'বন্ধ করুন' : 'Close'}
            onClick={onClose}
            className="w-11 h-11 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] text-[#5B6B62] dark:text-[#98ABA0] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 pb-8">
          {/* Status alerts */}
          {user.deactivated && (
            <div className="rounded-2xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/30 p-3.5 text-sm text-[#991B1B] dark:text-[#FCA5A5]">
              <div className="font-bold">
                {bn ? 'এই অ্যাকাউন্টটি নিষ্ক্রিয়' : 'Account is disabled'}
              </div>
              {user.deactivatedReason && (
                <div className="text-xs mt-0.5">
                  {bn ? 'কারণ:' : 'Reason:'} {user.deactivatedReason}
                </div>
              )}
            </div>
          )}

          {user.feedBanned && (
            <div className="rounded-2xl bg-[#FFF7ED] dark:bg-[#2C1B10] border border-[#F97316]/35 p-3.5 text-sm text-[#9A3412] dark:text-[#FDBA74]">
              <div className="font-bold">
                {bn ? 'এই ইউজার ফিড থেকে নিষিদ্ধ' : 'User is banned from the feed'}
              </div>
              {user.feedBanReason && (
                <div className="text-xs mt-0.5">
                  {bn ? 'কারণ:' : 'Reason:'} {user.feedBanReason}
                </div>
              )}
            </div>
          )}

          {/* Masked Contact with Audited Reveal */}
          <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                <span>{bn ? 'যোগাযোগ (অডিটেড প্রদর্শন)' : 'Contact (Audited Reveal)'}</span>
              </h3>
              <span className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                {bn ? 'প্রতিটি প্রদর্শন অডিট লগে যায়' : 'Every reveal is logged'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5" />
                    <span>{bn ? 'ইমেইল' : 'Email'}</span>
                  </div>
                  <div className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] truncate tabular-nums mt-0.5">
                    {emailRevealed ? user.email || '—' : maskEmailForDisplay(user.email)}
                  </div>
                </div>
                {user.email && (
                  <button
                    type="button"
                    disabled={revealingField === 'email'}
                    onClick={() => void handleReveal('email')}
                    className="min-h-[38px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {revealingField === 'email' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : emailRevealed ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {emailRevealed
                        ? bn
                          ? 'লুকান'
                          : 'Hide'
                        : bn
                          ? 'দেখুন'
                          : 'Reveal'}
                    </span>
                  </button>
                )}
              </div>

              <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5" />
                    <span>{bn ? 'ফোন' : 'Phone'}</span>
                  </div>
                  <div className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] truncate tabular-nums mt-0.5">
                    {phoneRevealed
                      ? user.phone || (bn ? 'তথ্য নেই' : 'No phone')
                      : maskPhoneForDisplay(user.phone, lang)}
                  </div>
                </div>
                {user.phone && (
                  <button
                    type="button"
                    disabled={revealingField === 'phone'}
                    onClick={() => void handleReveal('phone')}
                    className="min-h-[38px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {revealingField === 'phone' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : phoneRevealed ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {phoneRevealed
                        ? bn
                          ? 'লুকান'
                          : 'Hide'
                        : bn
                          ? 'দেখুন'
                          : 'Reveal'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {loading ? (
            <div className="space-y-3 animate-pulse">
              <div className="p-4 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] flex items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-[#E3E9E4] dark:bg-[#24372E] shrink-0" />
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-36 rounded bg-[#E3E9E4] dark:bg-[#24372E]" />
                  <div className="h-3 w-48 max-w-full rounded bg-[#F1F5F2] dark:bg-[#1C2D24]" />
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] space-y-2.5">
                <div className="h-3.5 w-28 rounded bg-[#E3E9E4] dark:bg-[#24372E]" />
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="h-12 rounded-xl bg-[#F1F5F2] dark:bg-[#1C2D24]" />
                  <div className="h-12 rounded-xl bg-[#F1F5F2] dark:bg-[#1C2D24]" />
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] space-y-2">
                <div className="h-3.5 w-32 rounded bg-[#E3E9E4] dark:bg-[#24372E]" />
                <div className="h-3 w-full rounded bg-[#F1F5F2] dark:bg-[#1C2D24]" />
                <div className="h-3 w-2/3 rounded bg-[#F1F5F2] dark:bg-[#1C2D24]" />
              </div>
            </div>
          ) : loadError || !data ? (
            <div className="rounded-2xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-5 text-sm font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
              {loadError || (bn ? 'তথ্য পাওয়া যায়নি।' : 'Unavailable.')}
            </div>
          ) : (
            <>
              {/* Automated Performance Summary (read-only, exact member report) */}
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-3">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div>
                    <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-1.5">
                      <Star className="w-4 h-4 text-[#F97316]" />
                      <span>
                        {bn
                          ? 'পারফরম্যান্স রিপোর্ট (স্বয়ংক্রিয় · অপরিবর্তনযোগ্য)'
                          : 'Performance Report (Automated · Read-Only)'}
                      </span>
                    </h3>
                    <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] mt-0.5">
                      {bn ? badgeMeta.descBn : badgeMeta.descEn}
                    </p>
                  </div>
                  <span
                    className={`rounded-md border px-2.5 py-1 text-xs font-bold shrink-0 ${badgeMeta.className}`}
                  >
                    {getPerformanceBadgeLabel(badgeKey, lang)}
                  </span>
                </div>

                {!perf ? (
                  <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                    {bn
                      ? 'এই ইউজারের এখনো জেনারেটেড পারফরম্যান্স রিপোর্ট নেই।'
                      : 'No generated performance report yet for this user.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                      <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'সময়মতো জমা' : 'On-time Deposit'}
                      </div>
                      <div className="text-base font-bold text-[#0B5D3B] dark:text-[#6EE7B7] mt-0.5">
                        {perf.depositOnTimePct !== null ? `${perf.depositOnTimePct}%` : '—'}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                      <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'অবস্থানকাল' : 'Months Stayed'}
                      </div>
                      <div className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                        {perf.monthsStayed}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                      <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'ডিউটি নির্ভরযোগ্যতা' : 'Duty Reliability'}
                      </div>
                      <div className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                        {perf.dutyReliabilityPct !== null ? `${perf.dutyReliabilityPct}%` : '—'}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                      <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'নিষ্পত্তি / বকেয়া এক্সিট' : 'Settled / Due Exits'}
                      </div>
                      <div className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                        {perf.settledExitsCount} /{' '}
                        <span
                          className={
                            perf.outstandingDueExitsCount > 0 ? 'text-[#DC2626]' : ''
                          }
                        >
                          {perf.outstandingDueExitsCount}
                        </span>
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                      <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'মোট বাজার এন্ট্রি' : 'Bazar Entries'}
                      </div>
                      <div className="font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                        {perf.bazarEntriesCount}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                      <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'জরিমানা' : 'Fines'}
                      </div>
                      <div className="font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                        {perf.finesCount}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                      <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'ম্যানেজার রেফারেন্স' : 'Mgr References'}
                      </div>
                      <div className="font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                        {perf.managerReferenceCount}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                      <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'শেষ আপডেট' : 'Updated'}
                      </div>
                      <div className="font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                        {formatDate(perf.regeneratedAtMs, '—', lang)}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Mess History Timeline (Read-Only, Deduped) */}
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-3">
                <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                  <span>
                    {bn
                      ? `মেস ইতিহাস টাইমলাইন (${data.messHistory.length})`
                      : `Mess History Timeline (${data.messHistory.length})`}
                  </span>
                </h3>

                {data.messHistory.length === 0 ? (
                  <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn ? 'এখনো কোনো মেসের ইতিহাস নেই।' : 'No mess history recorded yet.'}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {data.messHistory.map((item) => (
                      <div
                        key={item.key}
                        className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                              {item.messName}
                            </span>
                            <span className="rounded-md bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] px-2 py-0.5 text-[10px] font-bold text-[#5B6B62] dark:text-[#98ABA0]">
                              {roleLabel(item.role)}
                            </span>
                            {item.staysCount > 1 && (
                              <span className="rounded-md bg-[#FFF7ED] dark:bg-[#2C1B10] px-2 py-0.5 text-[10px] font-bold text-[#C2410C] dark:text-[#FDBA74]">
                                {bn ? `${item.staysCount} বার` : `${item.staysCount} stays`}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] mt-0.5 flex items-center gap-1.5 flex-wrap tabular-nums">
                            <Calendar className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {item.area || (bn ? 'এলাকা নেই' : 'No area')} ·{' '}
                              {item.joinDate || '—'} →{' '}
                              {item.leaveDate || (bn ? 'চলমান' : 'Present')}
                            </span>
                          </div>
                        </div>
                        <div className="shrink-0">
                          {settlementBadge(item.settlementOutcome, item.settlementAmount)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Activity Summary */}
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-1.5">
                    <Activity className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    <span>
                      {bn
                        ? `প্ল্যাটফর্ম কার্যক্রম (${activityTotal})`
                        : `Platform Activity (${activityTotal})`}
                    </span>
                  </h3>
                  <button
                    type="button"
                    onClick={onOpenModeration}
                    className="min-h-[36px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{bn ? 'মডারেশন খুলুন' : 'Open Moderation'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs tabular-nums">
                  {[
                    {
                      label: bn ? 'সিট পোস্ট' : 'Seat Posts',
                      value: data.activity.seatPosts.length,
                    },
                    {
                      label: bn ? 'ফিড পোস্ট' : 'Feed Posts',
                      value: data.activity.feedPosts.length,
                    },
                    {
                      label: bn ? 'মন্তব্য' : 'Comments',
                      value: data.activity.feedComments.length,
                    },
                    {
                      label: bn ? 'এনকোয়ারি' : 'Enquiries',
                      value: data.activity.enquiriesSent.length,
                    },
                    {
                      label: bn ? 'রিপোর্ট' : 'Reports',
                      value: data.activity.reportsFiled.length,
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-2.5 text-center"
                    >
                      <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                        {item.label}
                      </div>
                      <div className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                        {item.value}
                      </div>
                    </div>
                  ))}
                </div>

                {activityTotal > 0 && (
                  <div className="space-y-2 pt-1">
                    {data.activity.seatPosts.slice(0, 3).map((p) => (
                      <div
                        key={p.id}
                        className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] px-3 py-2 text-xs flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7] mr-1.5">
                            [{bn ? 'সিট' : 'Seat'}]
                          </span>
                          <span className="text-[#14201A] dark:text-[#ECF3EE]">
                            {p.title}
                          </span>
                        </div>
                        <span className="text-[#5B6B62] dark:text-[#98ABA0] shrink-0">
                          {p.status} · {formatDate(p.createdAtMs, '—', lang)}
                        </span>
                      </div>
                    ))}
                    {data.activity.feedPosts.slice(0, 3).map((p) => (
                      <div
                        key={p.id}
                        className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] px-3 py-2 text-xs flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-bold text-[#F97316] mr-1.5">
                            [{bn ? 'ফিড' : 'Feed'}]
                          </span>
                          <span className="text-[#14201A] dark:text-[#ECF3EE]">
                            {p.title}
                          </span>
                        </div>
                        <span className="text-[#5B6B62] dark:text-[#98ABA0] shrink-0">
                          {p.status} · {formatDate(p.createdAtMs, '—', lang)}
                        </span>
                      </div>
                    ))}
                    {data.activity.reportsFiled.slice(0, 3).map((r) => (
                      <div
                        key={r.id}
                        className="rounded-xl bg-[#FEF2F2]/70 dark:bg-[#3A1616]/60 px-3 py-2 text-xs flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 truncate text-[#991B1B] dark:text-[#FCA5A5]">
                          <span className="font-bold mr-1.5">
                            [{bn ? 'রিপোর্ট' : 'Report'}]
                          </span>
                          {r.reason || r.targetType}
                        </div>
                        <span className="text-[#991B1B] dark:text-[#FCA5A5] shrink-0">
                          {r.status} · {formatDate(r.createdAtMs, '—', lang)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Referrals (no reward/payment promise) */}
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                    {bn ? 'রেফারেল ও ইনভাইট তথ্য' : 'Referral & Invite Summary'}
                  </h3>
                  <span className="text-[11px] font-mono font-bold px-2.5 py-1 rounded-lg bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]">
                    {referralInfo?.code || '…'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs tabular-nums">
                  <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                    <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                      {bn ? 'যার মাধ্যমে যুক্ত হয়েছেন' : 'Referred By'}
                    </div>
                    <div className="font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5 truncate">
                      {referralInfo?.referrerCode
                        ? `${referralInfo.referrerCode} (${referralInfo.referrerUid?.slice(0, 8)}…)`
                        : bn
                          ? 'সরাসরি যুক্ত হয়েছেন'
                          : 'Direct signup'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                    <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                      {bn ? 'মোট রেফারেল সংখ্যা' : 'Total Referred Users'}
                    </div>
                    <div className="text-base font-bold text-[#0B5D3B] dark:text-[#6EE7B7] mt-0.5">
                      {referralInfo ? referralInfo.referredUserIds.length : '—'}
                    </div>
                  </div>
                </div>
                {referralInfo && referralInfo.referredUserIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-mono text-[#5B6B62] dark:text-[#98ABA0]">
                    {referralInfo.referredUserIds.slice(0, 12).map((refUid) => (
                      <span
                        key={refUid}
                        className="px-2 py-0.5 rounded-md bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E]"
                      >
                        {refUid.slice(0, 10)}…
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Login & Device Log */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2.5">
                  <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-1.5">
                    <Laptop className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    <span>{bn ? 'লগইন লগ' : 'Login Log'}</span>
                  </h3>
                  {data.loginLogs.length === 0 ? (
                    <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                      {bn
                        ? 'এখনো কোনো লগইন লগ সংরক্ষিত হয়নি।'
                        : 'No login log data yet.'}
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                      {data.loginLogs.slice(0, 12).map((log) => (
                        <div
                          key={log.id}
                          className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] px-3 py-2 text-xs"
                        >
                          <div className="font-semibold text-[#14201A] dark:text-[#ECF3EE]">
                            {log.device} · {log.browser}
                          </div>
                          <div className="text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                            {formatDateTime(log.atMs, lang)}
                            {log.platform ? ` · ${log.platform}` : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2.5">
                  <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4 text-[#F97316]" />
                    <span>
                      {bn
                        ? `পুশ ডিভাইস (${data.fcmDevices.length})`
                        : `Push Devices (${data.fcmDevices.length})`}
                    </span>
                  </h3>
                  <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn
                      ? 'লগইন লগ থেকে আলাদা — শুধু নোটিফিকেশন টোকেন নিবন্ধিত ডিভাইস।'
                      : 'Separate from login log — devices registered for push notifications.'}
                  </p>
                  {data.fcmDevices.length === 0 ? (
                    <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                      {bn ? 'কোনো নিবন্ধিত ডিভাইস নেই।' : 'No push devices registered.'}
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                      {data.fcmDevices.map((dev, idx) => (
                        <div
                          key={`${dev.token.slice(0, 10)}-${idx}`}
                          className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] px-3 py-2 text-xs"
                        >
                          <div className="font-semibold text-[#14201A] dark:text-[#ECF3EE]">
                            {dev.device || 'web'}
                          </div>
                          <div className="text-[#5B6B62] dark:text-[#98ABA0] truncate tabular-nums">
                            {dev.updatedAt > 0
                              ? formatDateTime(dev.updatedAt, lang)
                              : '—'}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Support Tickets for this User */}
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-1.5">
                    <Headphones className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    <span>
                      {bn
                        ? `সাপোর্ট টিকেট (${userTickets.length})`
                        : `Support Tickets (${userTickets.length})`}
                    </span>
                  </h3>
                  {onOpenSupport && (
                    <button
                      type="button"
                      onClick={onOpenSupport}
                      className="min-h-[34px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24372E] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{bn ? 'সাপোর্ট ইনবক্স' : 'Support Inbox'}</span>
                    </button>
                  )}
                </div>
                {userTickets.length === 0 ? (
                  <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn
                      ? 'এই ইউজারের কোনো সাপোর্ট টিকেট নেই।'
                      : 'No support tickets linked to this user.'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {userTickets.slice(0, 6).map((t) => (
                      <div
                        key={t.id}
                        className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] px-3 py-2 text-xs flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 truncate">
                          <div className="font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                            {t.subject}
                          </div>
                          <div className="text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                            {t.priority} · {formatDate(t.updatedAtMs, '—', lang)}
                          </div>
                        </div>
                        <span className="rounded-md bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] px-2 py-0.5 text-[10px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0">
                          {t.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Sticky Bottom Action Bar (NO delete-user button; destructive items in overflow) */}
        <div className="px-4 sm:px-6 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] bg-white dark:bg-[#13201A] border-t border-[#E3E9E4] dark:border-[#24372E] flex items-center justify-between gap-2.5 shrink-0 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            {canAct && user.uid !== actorUid && (
              <button
                type="button"
                onClick={() => {
                  setNoticeError(null);
                  setNoticeOpen(true);
                }}
                className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Megaphone className="w-4 h-4 shrink-0" />
                <span>{bn ? 'বার্তা পাঠান' : 'Broadcast'}</span>
              </button>
            )}

            {data?.activeMess && (
              <button
                type="button"
                onClick={() =>
                  onOpenViewAs(data.activeMess!.messId, user.uid, user.name)
                }
                className="min-h-[44px] px-4 rounded-xl bg-[#FFF7ED] dark:bg-[#2C1B10] hover:bg-[#FFEDD5] border border-[#F97316]/40 text-[#C2410C] dark:text-[#FDBA74] text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Eye className="w-4 h-4 shrink-0" />
                <span>{bn ? 'ভিউ-অ্যাজ সদস্য' : 'View as Member'}</span>
              </button>
            )}
          </div>

          {isProtected && (
            <span className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#98ABA0] inline-flex items-center gap-1">
              <Lock className="w-3.5 h-3.5 shrink-0 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>
                {bn
                  ? 'সুরক্ষিত অ্যাকাউন্ট — ব্লক/ব্যান ও রোল বদল বন্ধ'
                  : 'Protected account — block/ban & role shift locked'}
              </span>
            </span>
          )}

          {canAct && !isProtected && (
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                aria-label={bn ? 'আরও অ্যাকশন' : 'More actions'}
                onClick={() => setMenuOpen((prev) => !prev)}
                className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center justify-center gap-1.5 text-sm font-semibold whitespace-nowrap cursor-pointer"
              >
                <MoreVertical className="w-4 h-4" />
                <span className="hidden sm:inline">{bn ? 'আরও' : 'More'}</span>
              </button>

              {menuOpen && (
                <div className="absolute right-0 bottom-12 z-30 w-52 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl p-1.5 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onRequestToggleFeedBan();
                    }}
                    className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-bold flex items-center gap-2 hover:bg-[#FFF7ED] dark:hover:bg-[#2C1B10] text-[#C2410C] dark:text-[#FDBA74] whitespace-nowrap cursor-pointer"
                  >
                    <Ban className="w-4 h-4 shrink-0" />
                    <span>
                      {user.feedBanned
                        ? bn
                          ? 'ফিড আনব্যান করুন'
                          : 'Lift Feed Ban'
                        : bn
                          ? 'ফিড থেকে ব্যান'
                          : 'Ban from Feed'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onRequestToggleStatus();
                    }}
                    className={`w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-bold flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                      user.deactivated
                        ? 'hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]'
                        : 'hover:bg-[#FEF2F2] dark:hover:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5]'
                    }`}
                  >
                    {user.deactivated ? (
                      <>
                        <ShieldCheck className="w-4 h-4 shrink-0" />
                        <span>{bn ? 'অ্যাকাউন্ট চালু করুন' : 'Enable Account'}</span>
                      </>
                    ) : (
                      <>
                        <ShieldOff className="w-4 h-4 shrink-0" />
                        <span>{bn ? 'অ্যাকাউন্ট নিষ্ক্রিয়' : 'Disable Account'}</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Direct Broadcast / Notice Dialog */}
      {noticeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#14201A]/60 p-4"
        >
          <form
            onSubmit={handleSendNotice}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                <span>
                  {bn
                    ? `${user.name}-কে বার্তা`
                    : `Broadcast to ${user.name}`}
                </span>
              </h3>
              <button
                type="button"
                aria-label={bn ? 'বন্ধ' : 'Close'}
                onClick={() => setNoticeOpen(false)}
                className="w-9 h-9 rounded-lg hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4 text-[#5B6B62]" />
              </button>
            </div>

            {noticeError && (
              <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
                {noticeError}
              </div>
            )}

            <div>
              <label
                htmlFor="u360-notice-title"
                className="block text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] mb-1"
              >
                {bn ? 'শিরোনাম' : 'Title'}
              </label>
              <input
                id="u360-notice-title"
                type="text"
                maxLength={160}
                value={noticeTitle}
                onChange={(e) => setNoticeTitle(e.target.value)}
                placeholder={bn ? 'যেমন: অ্যাকাউন্ট আপডেট' : 'e.g. Account update'}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div>
              <label
                htmlFor="u360-notice-body"
                className="block text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] mb-1"
              >
                {bn ? 'বার্তা' : 'Message'}
              </label>
              <textarea
                id="u360-notice-body"
                rows={4}
                maxLength={400}
                value={noticeBody}
                onChange={(e) => setNoticeBody(e.target.value)}
                placeholder={bn ? 'বার্তা লিখুন...' : 'Write your message...'}
                className="w-full p-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="submit"
                disabled={noticeSending}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                {noticeSending && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bn ? 'পাঠান' : 'Send'}</span>
              </button>
              <button
                type="button"
                disabled={noticeSending}
                onClick={() => setNoticeOpen(false)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] whitespace-nowrap cursor-pointer"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
