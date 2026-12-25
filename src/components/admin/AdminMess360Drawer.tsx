import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  BadgeCheck,
  Building2,
  Calendar,
  CheckCircle2,
  DoorOpen,
  Eye,
  Info,
  Loader2,
  Megaphone,
  MessageSquareText,
  MoreVertical,
  ShieldCheck,
  ShieldOff,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { formatMessShortId, normalizeCanonicalArea } from '../../lib/areaDiscoveryEngine';
import { useToast } from '../../contexts/ToastContext';
import { maskEmailForDisplay } from '../../lib/adminConfig';
import {
  classifyMessStatus,
  getMessStatusBadgeClass,
  getMessStatusLabel,
} from '../../lib/adminIntelligenceEngine';
import {
  adminToggleMessVerified,
  type AdminMessSummary,
  type AdminUserSummary,
} from '../../lib/adminService';
import { fetchMess360Data, type Mess360Data } from '../../lib/admin360Service';
import { getSafeUiErrorMessage } from '../../lib/authErrors';
import { formatMealRate, formatWholeTaka } from '../../lib/hisabEngine';

interface AdminMess360DrawerProps {
  mess: AdminMessSummary;
  usersById: Map<string, AdminUserSummary>;
  actorEmail: string;
  canAct: boolean;
  onClose: () => void;
  onBroadcastMess: (mess: AdminMessSummary) => void;
  onOpenViewAs: (messId: string, role: 'manager' | 'member') => void;
  onRequestToggleStatus: (data: Mess360Data) => void;
  onRequestTransferManager: (data: Mess360Data) => void;
  onUpdated: () => Promise<void>;
}

function formatDate(ms: number | null | undefined, lang: string = 'bn'): string {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'bn-BD', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(ms));
  } catch {
    return '—';
  }
}

export const AdminMess360Drawer: React.FC<AdminMess360DrawerProps> = ({
  mess,
  usersById,
  actorEmail,
  canAct,
  onClose,
  onBroadcastMess,
  onOpenViewAs,
  onRequestToggleStatus,
  onRequestTransferManager,
  onUpdated,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();

  const [data, setData] = useState<Mess360Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<
    'overview' | 'members' | 'hisab' | 'reports' | 'settings'
  >('overview');

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Verify / Revoke dialog
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifyTarget, setVerifyTarget] = useState(true);
  const [verifyReason, setVerifyReason] = useState('');
  const [verifySaving, setVerifySaving] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchMess360Data(mess, usersById);
      setData(res);
    } catch (err) {
      console.error('Mess 360 load failed:', err);
      setError(
        bn
          ? 'মেসের বিস্তারিত তথ্য লোড করা যায়নি।'
          : 'Could not load Mess 360 details.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setMenuOpen(false);
    setActiveTab('overview');
    void load();
  }, [mess.id]);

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
      if (verifyOpen && !verifySaving) {
        setVerifyOpen(false);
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
  }, [verifyOpen, verifySaving, menuOpen, onClose]);

  const handleConfirmVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data || verifySaving) return;
    if (verifyReason.trim().length < 3) {
      setVerifyError(
        bn
          ? 'কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।'
          : 'Please enter a reason (at least 3 characters).'
      );
      return;
    }
    setVerifySaving(true);
    setVerifyError(null);
    try {
      await adminToggleMessVerified({
        mess: { id: data.mess.id, name: data.mess.name, area: data.mess.area },
        verified: verifyTarget,
        reason: verifyReason.trim(),
        adminEmail: actorEmail,
      });
      showToast(
        verifyTarget
          ? bn
            ? 'মেসে যাচাইকৃত ব্যাজ প্রদান করা হয়েছে।'
            : 'Verified badge granted.'
          : bn
            ? 'যাচাইকৃত ব্যাজ প্রত্যাহার করা হয়েছে।'
            : 'Verified badge revoked.'
      );
      setVerifyOpen(false);
      setVerifyReason('');
      await onUpdated();
      await load();
    } catch (err) {
      setVerifyError(
        getSafeUiErrorMessage(
          err,
          bn ? 'যাচাইকৃত ব্যাজ আপডেট করা যায়নি।' : 'Could not update badge.'
        )
      );
    } finally {
      setVerifySaving(false);
    }
  };

  const activeMess = data?.mess ?? mess;
  const bucket = activeMess.activityStatus ?? classifyMessStatus(activeMess);
  const canGrantVerified = Boolean(data?.verificationChecklist.eligible);
  const isVerified = Boolean(activeMess.verified);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={bn ? 'মেস ৩৬০ বিস্তারিত' : 'Mess 360 profile'}
      className="fixed inset-x-0 bottom-0 top-[var(--env-bar-height)] z-50 flex justify-end bg-[#14201A]/50 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full lg:max-w-3xl h-full flex flex-col bg-[#F7F8F5] dark:bg-[#0D1612] border-l border-[#E3E9E4] dark:border-[#24372E] shadow-2xl overflow-hidden">
        {/* Sticky Header */}
        <div className="px-4 sm:px-6 py-4 bg-white dark:bg-[#13201A] border-b border-[#E3E9E4] dark:border-[#24372E] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Building2 className="w-5 h-5 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
              <h2 className="text-base sm:text-lg font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                {activeMess.name}
              </h2>
              <span
                className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold shrink-0 whitespace-nowrap ${getMessStatusBadgeClass(bucket)}`}
              >
                {getMessStatusLabel(bucket, lang)}
              </span>
              {isVerified && (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] px-2 py-0.5 text-[11px] font-bold shrink-0 whitespace-nowrap">
                  <BadgeCheck className="w-3.5 h-3.5 shrink-0" />
                  {bn ? 'যাচাইকৃত' : 'Verified'}
                </span>
              )}
            </div>
            <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] mt-0.5 tabular-nums truncate">
              <span className="font-semibold">{formatMessShortId(activeMess.id)}</span> ·{' '}
              {normalizeCanonicalArea(activeMess.area, lang, bn ? 'এলাকা নেই' : 'No area')} ·{' '}
              {bn ? 'তৈরি:' : 'Created:'} {formatDate(activeMess.createdAtMs, lang)} ·{' '}
              {bn ? 'শেষ কার্যক্রম:' : 'Last active:'}{' '}
              {formatDate(activeMess.lastActivityAtMs, lang)}
            </p>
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

        {/* Mess 360 Tab Bar */}
        <div className="px-4 sm:px-6 bg-white dark:bg-[#13201A] border-b border-[#E3E9E4] dark:border-[#24372E] flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
          {(
            [
              { id: 'overview', bn: 'ওভারভিউ', en: 'Overview' },
              { id: 'members', bn: 'সদস্য', en: 'Members' },
              { id: 'hisab', bn: 'হিসাব সারাংশ', en: 'Hisab' },
              { id: 'reports', bn: 'রিপোর্ট ও সিট', en: 'Reports' },
              { id: 'settings', bn: 'যাচাইকরণ ও সেটিংস', en: 'Settings' },
            ] as const
          ).map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`min-h-[42px] px-3 text-xs font-bold whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#0B5D3B] text-[#0B5D3B] dark:border-[#6EE7B7] dark:text-[#6EE7B7]'
                    : 'border-transparent text-[#5B6B62] dark:text-[#98ABA0] hover:text-[#14201A] dark:hover:text-[#ECF3EE]'
                }`}
              >
                {bn ? t.bn : t.en}
              </button>
            );
          })}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 pb-8">
          {loading ? (
            <div className="space-y-3">
              <div className="h-28 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse" />
              <div className="h-44 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse" />
              <div className="h-36 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse" />
            </div>
          ) : error || !data ? (
            <div className="rounded-2xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-5 text-sm font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
              {error || (bn ? 'তথ্য পাওয়া যায়নি।' : 'Unavailable.')}
            </div>
          ) : (
            <>
              {activeMess.deactivated && (
                <div className="rounded-2xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/30 p-3.5 text-sm text-[#991B1B] dark:text-[#FCA5A5]">
                  <div className="font-bold">
                    {bn ? 'এই মেসটি নিষ্ক্রিয়' : 'This mess is deactivated'}
                  </div>
                  {activeMess.deactivatedReason && (
                    <div className="text-xs mt-0.5">
                      {bn ? 'কারণ:' : 'Reason:'} {activeMess.deactivatedReason}
                    </div>
                  )}
                </div>
              )}

              {/* Overview Summary KPI Strip */}
              {activeTab === 'overview' && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
                  <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-3.5">
                    <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                      {bn ? 'মোট সক্রিয় সদস্য' : 'Active Members'}
                    </div>
                    <div className="text-xl font-bold text-[#0B5D3B] dark:text-[#6EE7B7] mt-0.5">
                      {data.activeTotalCount}
                    </div>
                    <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                      {data.activeOnlineCount} + {data.activeOfflineCount}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-3.5">
                    <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                      {bn ? 'খালি সিট' : 'Vacant Seats'}
                    </div>
                    <div className="text-xl font-bold text-[#F97316] mt-0.5">
                      {data.vacantSeats}
                    </div>
                    <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                      {data.seatPosts.length} {bn ? 'পোস্ট' : 'posts'}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-3.5">
                    <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                      {bn ? 'মিল রেট' : 'Meal Rate'}
                    </div>
                    <div className="text-xl font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                      {data.hisabHealth?.mealRate !== null && data.hisabHealth?.mealRate !== undefined
                        ? formatMealRate(data.hisabHealth.mealRate)
                        : '—'}
                    </div>
                    <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                      {data.hisabHealth?.monthLabel || '—'}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-3.5">
                    <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                      {bn ? 'অভিযোগ / রিপোর্ট' : 'Complaints / Rpt'}
                    </div>
                    <div className="text-xl font-bold text-[#DC2626] mt-0.5">
                      {data.complaints.length} / {data.reportsCount}
                    </div>
                    <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                      {isVerified
                        ? bn ? 'যাচাইকৃত' : 'Verified'
                        : bn ? 'অযাচাইকৃত' : 'Unverified'}
                    </div>
                  </div>
                </div>
              )}

              {/* Member Count Split (online + offline = active total) */}
              {(activeTab === 'overview' || activeTab === 'members') && (
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    <span>
                      {bn
                        ? 'সদস্য বিভাজন (অনলাইন + অফলাইন)'
                        : 'Member Split (Online + Offline)'}
                    </span>
                  </h3>
                  <span className="text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                    {data.activeOnlineCount} + {data.activeOfflineCount} ={' '}
                    {data.activeTotalCount} {bn ? 'সক্রিয়' : 'active'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
                  <div className="rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] p-3 text-center">
                    <div className="text-[#0B5D3B] dark:text-[#A7F3D0] font-semibold">
                      {bn ? 'অনলাইন (অ্যাপ)' : 'Online (App)'}
                    </div>
                    <div className="text-xl font-bold text-[#0B5D3B] dark:text-[#ECF3EE] mt-0.5">
                      {data.activeOnlineCount}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#FFF7ED] dark:bg-[#2C1B10] p-3 text-center">
                    <div className="text-[#C2410C] dark:text-[#FDBA74] font-semibold">
                      {bn ? 'অফলাইন' : 'Offline'}
                    </div>
                    <div className="text-xl font-bold text-[#C2410C] dark:text-[#FDBA74] mt-0.5">
                      {data.activeOfflineCount}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3 text-center">
                    <div className="text-[#5B6B62] dark:text-[#98ABA0] font-semibold">
                      {bn ? 'মোট সক্রিয়' : 'Active Total'}
                    </div>
                    <div className="text-xl font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                      {data.activeTotalCount}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3 text-center">
                    <div className="text-[#5B6B62] dark:text-[#98ABA0] font-semibold">
                      {bn ? 'চলে যাওয়া' : 'Left'}
                    </div>
                    <div className="text-xl font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                      {data.leftCount}
                    </div>
                  </div>
                </div>

                <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] flex items-start gap-1.5">
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                  <span>
                    {bn
                      ? `ড্যাশবোর্ড মোট সদস্য রেকর্ডের সাথে মিল: ${data.activeTotalCount} সক্রিয় + ${data.leftCount} চলে যাওয়া = ${data.totalMemberDocsCount} মোট। ম্যানেজার: ${data.manager.name} (${maskEmailForDisplay(data.manager.email)})`
                      : `Matches dashboard member records: ${data.activeTotalCount} active + ${data.leftCount} left = ${data.totalMemberDocsCount} total. Manager: ${data.manager.name} (${maskEmailForDisplay(data.manager.email)})`}
                  </span>
                </p>
              </div>
              )}

              {/* Verified Badge Eligibility */}
              {(activeTab === 'overview' || activeTab === 'settings') && (
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-1.5">
                    <BadgeCheck className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    <span>
                      {bn ? 'যাচাইকৃত ব্যাজ যোগ্যতা' : 'Verified Badge Eligibility'}
                    </span>
                  </h3>

                  {canAct && (
                    isVerified ? (
                      <button
                        type="button"
                        onClick={() => {
                          setVerifyTarget(false);
                          setVerifyReason('');
                          setVerifyError(null);
                          setVerifyOpen(true);
                        }}
                        className="min-h-[38px] px-3 rounded-lg bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 text-[#DC2626] dark:text-[#FCA5A5] text-xs font-bold whitespace-nowrap cursor-pointer"
                      >
                        {bn ? 'ব্যাজ বাতিল' : 'Revoke Badge'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!canGrantVerified}
                        onClick={() => {
                          setVerifyTarget(true);
                          setVerifyReason('');
                          setVerifyError(null);
                          setVerifyOpen(true);
                        }}
                        title={
                          !canGrantVerified
                            ? bn
                              ? 'কমপক্ষে ৩ জন সক্রিয় সদস্য ও ৭ দিন পুরনো হতে হবে'
                              : 'Requires 3+ active members & 7+ days old'
                            : undefined
                        }
                        className="min-h-[38px] px-3 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        {bn ? 'ব্যাজ প্রদান করুন' : 'Grant Badge'}
                      </button>
                    )
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {[
                    {
                      id: 'active',
                      passed: data.verificationChecklist.isActive,
                      bn: 'মেস সক্রিয় (বন্ধ বা নিষ্ক্রিয় নয়)',
                      en: 'Mess is active (not closed or disabled)',
                    },
                    {
                      id: 'members',
                      passed: data.verificationChecklist.hasMinMembers,
                      bn: 'কমপক্ষে ৩ জন সক্রিয় সদস্য',
                      en: 'At least 3 active members',
                    },
                    {
                      id: 'age',
                      passed: data.verificationChecklist.hasMinAgeDays,
                      bn:
                        data.verificationChecklist.ageDays !== null
                          ? `কমপক্ষে ৭ দিন পুরনো (${data.verificationChecklist.ageDays} দিন)`
                          : 'কমপক্ষে ৭ দিন পুরনো',
                      en:
                        data.verificationChecklist.ageDays !== null
                          ? `At least 7 days old (${data.verificationChecklist.ageDays}d)`
                          : 'At least 7 days old',
                    },
                    {
                      id: 'activity',
                      passed: data.verificationChecklist.hasRecentHisabActivity,
                      bn: 'মিল বা বাজারের বাস্তব রেকর্ড আছে',
                      en: 'Has real meal or bazar activity',
                    },
                  ].map((chk) => (
                    <div
                      key={chk.id}
                      className={`rounded-xl border px-3 py-2 flex items-center gap-2 ${
                        chk.passed
                          ? 'bg-[#EAF4EE]/60 dark:bg-[#1B2C24]/70 border-[#0B5D3B]/20 text-[#063D27] dark:text-[#A7F3D0]'
                          : 'bg-[#F7F8F5] dark:bg-[#0D1612] border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62] dark:text-[#98ABA0]'
                      }`}
                    >
                      {chk.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-[#DC2626] shrink-0" />
                      )}
                      <span>{bn ? chk.bn : chk.en}</span>
                    </div>
                  ))}
                </div>

                {!isVerified && !canGrantVerified && (
                  <p className="text-[11px] font-medium text-[#C2410C] dark:text-[#FDBA74]">
                    {bn
                      ? 'যোগ্যতা পূরণ হয়নি: যাচাইকৃত ব্যাজ দিতে সব শর্ত (৩+ সক্রিয় সদস্য, ৭+ দিন বয়স, সক্রিয় হিসাব) পূরণ হতে হবে।'
                      : 'Not eligible yet: grant stays disabled until all criteria (3+ active members, 7+ days age, active records) are met.'}
                  </p>
                )}
              </div>
              )}

              {/* Read-Only হিসাব Health Aggregates */}
              {(activeTab === 'overview' || activeTab === 'hisab') && (
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-1.5">
                    <Wallet className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    <span>
                      {bn
                        ? 'হিসাব স্বাস্থ্য (শুধু দেখার জন্য)'
                        : 'Hisab Health (Read-Only Aggregates)'}
                    </span>
                  </h3>
                  {data.hisabHealth && (
                    <span className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                      {data.hisabHealth.monthLabel}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                  {bn
                    ? 'অ্যাডমিন শুধু রিড-অনলি সমষ্টিগত হিসাব সারাংশ দেখতে পারেন; ব্যক্তিগত চ্যাট বা সদস্যের ফোন নম্বর কখনো দেখা যায় না।'
                    : 'Admins can view read-only aggregate hisab summaries only; private chats and member phone numbers remain hidden.'}
                </p>

                {data.hisabError || !data.hisabHealth ? (
                  <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn
                      ? 'এই মাসের হিসাব সারাংশ লোড করা যায়নি।'
                      : 'Could not compute current month hisab summary.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs tabular-nums">
                    <div className="rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] p-3">
                      <div className="text-[#0B5D3B] dark:text-[#A7F3D0]">
                        {bn ? 'মিল রেট' : 'Meal Rate'}
                      </div>
                      <div className="text-lg font-bold text-[#0B5D3B] dark:text-[#ECF3EE] mt-0.5">
                        {data.hisabHealth.mealRate !== null
                          ? formatMealRate(data.hisabHealth.mealRate)
                          : '—'}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                      <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'মোট বাজার' : 'Total Bazar'}
                      </div>
                      <div className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                        {formatWholeTaka(data.hisabHealth.totalBazar)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                      <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'মোট মিল' : 'Total Meals'}
                      </div>
                      <div className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                        {data.hisabHealth.totalMeals.toFixed(1).replace(/\.0$/, '')}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                      <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'ফান্ড ব্যালেন্স' : 'Fund Balance'}
                      </div>
                      <div
                        className={`text-lg font-bold mt-0.5 ${
                          data.hisabHealth.fundBalance < 0
                            ? 'text-[#DC2626]'
                            : 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                        }`}
                      >
                        {formatWholeTaka(data.hisabHealth.fundBalance)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                      <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'খোলা বকেয়া (দিবে)' : 'Open Dues (Total)'}
                      </div>
                      <div className="text-lg font-bold text-[#C2410C] dark:text-[#FDBA74] mt-0.5">
                        {formatWholeTaka(data.hisabHealth.openDuesTotal)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                      <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'সময়মতো বন্ধ মাস' : 'Closed On Time'}
                      </div>
                      <div className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                        {data.hisabHealth.monthsClosedOnTime} /{' '}
                        {data.hisabHealth.closedMonthsTotal}
                      </div>
                    </div>
                  </div>
                )}
              </div>
              )}

              {/* Seats / Enquiries / Complaints */}
              {activeTab === 'reports' && (
              <div className="grid grid-cols-3 gap-2.5 text-xs tabular-nums">
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-3.5">
                  <div className="text-[#5B6B62] dark:text-[#98ABA0] flex items-center gap-1">
                    <DoorOpen className="w-3.5 h-3.5 text-[#F97316]" />
                    <span>{bn ? 'খালি সিট' : 'Vacant Seats'}</span>
                  </div>
                  <div className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                    {data.vacantSeats}{' '}
                    <span className="text-xs font-medium text-[#5B6B62]">
                      ({data.seatPosts.length} {bn ? 'পোস্ট' : 'posts'})
                    </span>
                  </div>
                </div>
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-3.5">
                  <div className="text-[#5B6B62] dark:text-[#98ABA0] flex items-center gap-1">
                    <MessageSquareText className="w-3.5 h-3.5 text-[#0B5D3B]" />
                    <span>{bn ? 'এনকোয়ারি' : 'Enquiries'}</span>
                  </div>
                  <div className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                    {data.enquiriesCount === null ? '—' : data.enquiriesCount}
                  </div>
                </div>
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-3.5">
                  <div className="text-[#5B6B62] dark:text-[#98ABA0] flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 text-[#DC2626]" />
                    <span>{bn ? 'অভিযোগ / রিপোর্ট' : 'Complaints / Rpt'}</span>
                  </div>
                  <div className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                    {data.complaints.length} / {data.reportsCount}
                  </div>
                </div>
              </div>
              )}

              {/* Member List with Roles */}
              {activeTab === 'members' && (
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2.5">
                <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                  {bn
                    ? `সদস্য তালিকা (${data.members.length})`
                    : `Members & Roles (${data.members.length})`}
                </h3>
                {data.members.length === 0 ? (
                  <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn ? 'কোনো সদস্য নেই।' : 'No members found.'}
                  </p>
                ) : (
                  <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372E] max-h-60 overflow-y-auto">
                    {data.members.map((m) => (
                      <div
                        key={m.id}
                        className="py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                            {m.name}
                            {m.status === 'left' && (
                              <span className="ml-1.5 text-[10px] font-semibold text-[#5B6B62]">
                                ({bn ? 'চলে গেছেন' : 'Left'})
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] flex items-center gap-1.5 tabular-nums">
                            <Calendar className="w-3 h-3" />
                            <span>{m.joinDate || '—'}</span>
                            <span>·</span>
                            <span>
                              {m.isOffline || !m.uid
                                ? bn
                                  ? 'অফলাইন'
                                  : 'Offline'
                                : bn
                                  ? 'অনলাইন'
                                  : 'Online'}
                            </span>
                          </div>
                        </div>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold shrink-0 ${
                            m.role === 'manager'
                              ? 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]'
                              : 'bg-[#F1F5F2] dark:bg-[#1B2C24] text-[#5B6B62] dark:text-[#98ABA0]'
                          }`}
                        >
                          {m.role === 'manager'
                            ? bn
                              ? 'ম্যানেজার'
                              : 'Manager'
                            : m.isHelper
                              ? bn
                                ? 'সহকারী'
                                : 'Helper'
                              : bn
                                ? 'সদস্য'
                                : 'Member'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              )}

              {/* Recent Complaints & Seat Posts (metadata only) */}
              {activeTab === 'reports' && (
                <>
                  {data.seatPosts.length > 0 && (
                    <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2.5">
                      <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                        {bn
                          ? `সিট পোস্ট (${data.seatPosts.length})`
                          : `Seat Posts (${data.seatPosts.length})`}
                      </h3>
                      <div className="space-y-2">
                        {data.seatPosts.slice(0, 8).map((p) => (
                          <div
                            key={p.id}
                            className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] px-3 py-2 text-xs flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0 truncate">
                              <div className="font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                                {p.title}
                              </div>
                              <div className="text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                                {formatDate(p.createdAtMs, lang)}
                              </div>
                            </div>
                            <span className="rounded-md bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] px-2 py-0.5 text-[10px] font-bold text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0">
                              {p.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {data.complaints.length > 0 ? (
                    <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2.5">
                      <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                        {bn
                          ? `সাম্প্রতিক অভিযোগ (${data.complaints.length})`
                          : `Recent Complaints (${data.complaints.length})`}
                      </h3>
                      <div className="space-y-2">
                        {data.complaints.slice(0, 6).map((c) => (
                          <div
                            key={c.id}
                            className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] px-3 py-2 text-xs flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0 truncate">
                              <div className="font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                                {c.title}
                              </div>
                              <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                                {c.createdByName} · {formatDate(c.createdAtMs, lang)}
                              </div>
                            </div>
                            <span className="rounded-md bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] px-2 py-0.5 text-[10px] font-bold text-[#5B6B62] shrink-0">
                              {c.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-6 text-center text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                      {bn ? 'কোনো সাম্প্রতিক অভিযোগ নেই।' : 'No recent complaints.'}
                    </div>
                  )}
                </>
              )}

              {/* Settings & Governance Controls Tab */}
              {activeTab === 'settings' && (
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-3">
                  <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                    {bn ? 'নিরাপদ ব্যবস্থাপনা ও অডিট' : 'Safe Controls & Governance'}
                  </h3>
                  <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] leading-relaxed">
                    {bn
                      ? 'সুরক্ষিত ডেটা নীতিমালা: মেস স্থায়ীভাবে মুছে ফেলা নিষিদ্ধ। সাসপেন্ড/সক্রিয়করণ এবং ম্যানেজার বদল সবসময় কারণসহ অডিট লগে সংরক্ষিত হয়।'
                      : 'Data safeguard: permanent mess deletion is disabled. Suspend/reactivate and manager transfer always require a reason and write to the audit log.'}
                  </p>
                  {canAct && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => onRequestTransferManager(data)}
                        className="min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-xs font-bold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <ArrowRightLeft className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                        <span>{bn ? 'ম্যানেজার বদল' : 'Transfer Manager'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRequestToggleStatus(data)}
                        className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer ${
                          activeMess.deactivated
                            ? 'border-[#0B5D3B]/30 bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]'
                            : 'border-[#DC2626]/30 bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5]'
                        }`}
                      >
                        {activeMess.deactivated ? (
                          <>
                            <ShieldCheck className="w-4 h-4" />
                            <span>{bn ? 'মেস চালু করুন' : 'Reactivate Mess'}</span>
                          </>
                        ) : (
                          <>
                            <ShieldOff className="w-4 h-4" />
                            <span>{bn ? 'মেস সাসপেন্ড / আর্কাইভ' : 'Suspend / Archive Mess'}</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Sticky Bottom Action Bar (NO delete-mess button; destructive actions in overflow) */}
        <div className="px-4 sm:px-6 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] bg-white dark:bg-[#13201A] border-t border-[#E3E9E4] dark:border-[#24372E] flex items-center justify-between gap-2 flex-wrap shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            {canAct && (
              <button
                type="button"
                onClick={() => onBroadcastMess(activeMess)}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Megaphone className="w-4 h-4 shrink-0" />
                <span>{bn ? 'ব্রডকাস্ট' : 'Broadcast'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenViewAs(activeMess.id, 'manager')}
              className="min-h-[44px] px-3.5 rounded-xl bg-[#FFF7ED] dark:bg-[#2C1B10] hover:bg-[#FFEDD5] border border-[#F97316]/40 text-[#C2410C] dark:text-[#FDBA74] text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Eye className="w-4 h-4 shrink-0" />
              <span>{bn ? 'ভিউ-অ্যাজ ম্যানেজার' : 'View as Manager'}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenViewAs(activeMess.id, 'member')}
              className="min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-[#14201A] dark:text-[#ECF3EE] text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Eye className="w-4 h-4 shrink-0 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>{bn ? 'ভিউ-অ্যাজ সদস্য' : 'View as Member'}</span>
            </button>
          </div>

          {canAct && data && (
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
                <div className="absolute right-0 bottom-12 z-30 w-56 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl p-1.5 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onRequestTransferManager(data);
                    }}
                    className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-bold flex items-center gap-2 hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-[#14201A] dark:text-[#ECF3EE] whitespace-nowrap cursor-pointer"
                  >
                    <ArrowRightLeft className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                    <span>{bn ? 'ম্যানেজার বদল' : 'Transfer Manager'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onRequestToggleStatus(data);
                    }}
                    className={`w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-bold flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                      activeMess.deactivated
                        ? 'hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]'
                        : 'hover:bg-[#FEF2F2] dark:hover:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5]'
                    }`}
                  >
                    {activeMess.deactivated ? (
                      <>
                        <ShieldCheck className="w-4 h-4 shrink-0" />
                        <span>{bn ? 'মেস চালু করুন' : 'Enable Mess'}</span>
                      </>
                    ) : (
                      <>
                        <ShieldOff className="w-4 h-4 shrink-0" />
                        <span>{bn ? 'মেস নিষ্ক্রিয়' : 'Disable Mess'}</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Verify / Revoke Dialog */}
      {verifyOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#14201A]/60 p-4"
        >
          <form
            onSubmit={handleConfirmVerify}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {verifyTarget
                ? bn
                  ? 'যাচাইকৃত ব্যাজ প্রদান করবেন?'
                  : 'Grant Verified Badge?'
                : bn
                  ? 'যাচাইকৃত ব্যাজ বাতিল করবেন?'
                  : 'Revoke Verified Badge?'}
            </h3>
            <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0]">
              {verifyTarget
                ? bn
                  ? `${activeMess.name} এবং এর প্রকাশিত সিট পোস্টে যাচাইকৃত ব্যাজ দেখানো হবে।`
                  : `${activeMess.name} and its published seat posts will display the verified badge.`
                : bn
                  ? `${activeMess.name} থেকে যাচাইকৃত ব্যাজ প্রত্যাহার করা হবে এবং অডিট লগে সংরক্ষিত থাকবে।`
                  : `The verified badge will be removed from ${activeMess.name} and logged in the audit log.`}
            </p>

            {verifyError && (
              <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
                {verifyError}
              </div>
            )}

            <div>
              <label
                htmlFor="mess-verify-reason"
                className="block text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-1.5"
              >
                {bn ? 'কারণ (বাধ্যতামূলক)' : 'Reason (required)'}
              </label>
              <input
                id="mess-verify-reason"
                type="text"
                maxLength={300}
                value={verifyReason}
                onChange={(e) => setVerifyReason(e.target.value)}
                placeholder={bn ? 'কারণ লিখুন...' : 'Enter reason...'}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="submit"
                disabled={verifySaving}
                className={`flex-1 min-h-[44px] px-4 rounded-xl text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                  verifyTarget
                    ? 'bg-[#0B5D3B] hover:bg-[#063D27]'
                    : 'bg-[#DC2626] hover:bg-[#B91C1C]'
                }`}
              >
                {verifySaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bn ? 'নিশ্চিত করুন' : 'Confirm'}</span>
              </button>
              <button
                type="button"
                disabled={verifySaving}
                onClick={() => setVerifyOpen(false)}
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
