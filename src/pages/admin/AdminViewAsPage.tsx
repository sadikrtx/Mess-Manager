import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Link,
  Navigate,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Bell,
  Building2,
  Eye,
  Loader2,
  Lock,
  LogOut,
  ShieldX,
  ShoppingBasket,
  Users,
  Utensils,
  Vote,
  Wallet,
} from 'lucide-react';
import { useAdminAuth } from '../../contexts/AdminAuthContext';
import { usePreferences } from '../../contexts/PreferencesContext';
import {
  endViewAsSession,
  fetchViewAsMessSnapshot,
  startViewAsSession,
  type ViewAsMessSnapshot,
} from '../../lib/admin360Service';
import {
  getAdminDenialDetails,
  hasValidAdminSession,
  resolveAdminAccess,
  type AdminDenialReasonCode,
} from '../../lib/adminService';
import { getSafeUiErrorMessage } from '../../lib/authErrors';
import {
  formatBalanceLabel,
  formatMealRate,
  formatWholeTaka,
} from '../../lib/hisabEngine';

type ViewAsTab =
  | 'overview'
  | 'hisab'
  | 'members'
  | 'meals_bazar'
  | 'notices_polls'
  | 'complaints';

function formatDate(ms: number | null | undefined): string {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(ms));
  } catch {
    return '—';
  }
}

export const AdminViewAsPage: React.FC = () => {
  const { adminUser, adminAuthReady } = useAdminAuth();
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const navigate = useNavigate();
  const { messId = '', role: rawRole = 'member' } = useParams<{
    messId: string;
    role: string;
  }>();
  const [searchParams] = useSearchParams();

  const viewRole: 'manager' | 'member' =
    rawRole === 'manager' ? 'manager' : 'member';
  const targetUid = searchParams.get('uid');
  const targetNameParam = searchParams.get('name');
  const backTarget =
    searchParams.get('from') === 'users' ? '/admin/users' : '/admin/messes';

  const [gate, setGate] = useState<
    | { status: 'checking' }
    | { status: 'redirect_login' }
    | {
        status: 'denied';
        reasonCode: AdminDenialReasonCode;
        email: string;
        transferredToEmail?: string | null;
      }
    | { status: 'granted'; email: string }
  >({ status: 'checking' });

  const [snapshot, setSnapshot] = useState<ViewAsMessSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ViewAsTab>('overview');
  const [exiting, setExiting] = useState(false);

  const sessionStartedRef = useRef<{
    actorUid: string;
    actorEmail: string;
    messId: string;
    role: 'manager' | 'member';
    targetName: string | null;
  } | null>(null);
  const sessionEndedRef = useRef(false);

  useEffect(() => {
    if (!adminAuthReady) return;
    if (!adminUser) {
      setGate({ status: 'redirect_login' });
      return;
    }
    let cancelled = false;
    void resolveAdminAccess(adminUser, lang).then((res) => {
      if (cancelled) return;
      if (!res.allowed) {
        setGate({
          status: 'denied',
          reasonCode: res.reasonCode,
          email: res.email,
          transferredToEmail: res.transferredToEmail ?? null,
        });
        return;
      }
      if (!hasValidAdminSession(adminUser.uid)) {
        setGate({ status: 'redirect_login' });
        return;
      }
      setGate({ status: 'granted', email: res.email });
    });
    return () => {
      cancelled = true;
    };
  }, [adminAuthReady, adminUser?.uid, adminUser?.email, lang]);

  useEffect(() => {
    if (gate.status !== 'granted' || !adminUser || !messId) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    sessionEndedRef.current = false;

    const load = async () => {
      try {
        // Engage server-side read-only write lock FIRST
        await startViewAsSession({
          actorUid: adminUser.uid,
          actorEmail: gate.email,
          messId,
          messName: targetNameParam || messId,
          role: viewRole,
          targetUid,
          targetName: targetNameParam,
        });
        sessionStartedRef.current = {
          actorUid: adminUser.uid,
          actorEmail: gate.email,
          messId,
          role: viewRole,
          targetName: targetNameParam,
        };

        const data = await fetchViewAsMessSnapshot(messId, lang);
        if (!cancelled) {
          setSnapshot(data);
        }
      } catch (err) {
        console.error('View-As failed:', err);
        if (!cancelled) {
          setLoadError(
            getSafeUiErrorMessage(
              err,
              bn
                ? 'ভিউ-অ্যাজ সেশন চালু করা যায়নি।'
                : 'Could not start read-only View-As session.'
            )
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();

    return () => {
      cancelled = true;
      const started = sessionStartedRef.current;
      if (started && !sessionEndedRef.current) {
        sessionEndedRef.current = true;
        void endViewAsSession(started);
      }
    };
  }, [gate.status, adminUser?.uid, messId, viewRole, targetUid, targetNameParam]);

  const handleExit = useCallback(async () => {
    if (exiting) return;
    setExiting(true);
    const started = sessionStartedRef.current;
    if (started && !sessionEndedRef.current) {
      sessionEndedRef.current = true;
      await endViewAsSession(started);
    }
    navigate(backTarget, { replace: true });
  }, [exiting, navigate, backTarget]);

  if (!adminAuthReady || gate.status === 'checking') {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0D1612] flex items-center justify-center p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
          <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
          <span>{bn ? 'অ্যাডমিন অনুমতি যাচাই হচ্ছে...' : 'Verifying admin access...'}</span>
        </div>
      </div>
    );
  }

  if (gate.status === 'redirect_login') {
    return <Navigate to="/admin/login" replace />;
  }

  if (gate.status === 'denied') {
    const denial = getAdminDenialDetails(
      gate.reasonCode,
      gate.email,
      lang,
      gate.transferredToEmail
    );
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0D1612] flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-6 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FEF2F2] dark:bg-[#311618] text-[#DC2626] flex items-center justify-center">
            <ShieldX className="w-7 h-7" />
          </div>
          <h1 className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE]">
            {denial.title}
          </h1>
          <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0]">{denial.message}</p>
          <Link
            to="/admin"
            className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] text-white text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{bn ? 'অ্যাডমিন প্যানেলে ফিরুন' : 'Back to Admin'}</span>
          </Link>
        </div>
      </div>
    );
  }

  const displayName =
    targetNameParam || snapshot?.messName || (bn ? 'মেস' : 'Mess');
  const roleLabel =
    viewRole === 'manager'
      ? bn
        ? 'ম্যানেজার'
        : 'Manager'
      : bn
        ? 'সদস্য'
        : 'Member';

  const tabs: Array<{ id: ViewAsTab; bn: string; en: string; icon: React.ReactNode }> = [
    { id: 'overview', bn: 'ওভারভিউ', en: 'Overview', icon: <Building2 className="w-4 h-4" /> },
    { id: 'hisab', bn: 'হিসাব', en: 'Hisab', icon: <Wallet className="w-4 h-4" /> },
    { id: 'members', bn: 'সদস্য', en: 'Members', icon: <Users className="w-4 h-4" /> },
    { id: 'meals_bazar', bn: 'মিল ও বাজার', en: 'Meals & Bazar', icon: <Utensils className="w-4 h-4" /> },
    { id: 'notices_polls', bn: 'নোটিশ ও পোল', en: 'Notices & Polls', icon: <Bell className="w-4 h-4" /> },
    { id: 'complaints', bn: 'অভিযোগ', en: 'Complaints', icon: <AlertTriangle className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0D1612] text-[#14201A] dark:text-[#ECF3EE]">
      {/* Fixed Amber Read-Only Banner (offset below TEST env bar) */}
      <header className="fixed inset-x-0 top-[var(--env-bar-height)] z-40 bg-amber-500 text-amber-950 border-b border-amber-600/40 shadow-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 min-h-[56px] py-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-950/15 flex items-center justify-center shrink-0">
              <Eye className="w-5 h-5 text-amber-950" />
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold leading-tight truncate">
                {bn
                  ? `শুধু দেখার জন্য (ভিউ-অ্যাজ): ${displayName} — ${roleLabel}`
                  : `Read-Only View-As: ${displayName} — ${roleLabel}`}
              </div>
              <div className="text-[11px] font-medium text-amber-950/85 truncate flex items-center gap-1">
                <Lock className="w-3 h-3 shrink-0" />
                <span>
                  {bn
                    ? 'সার্ভার-লক সক্রিয়: কোনো সেভ/এডিট/ডিলিট/সেন্ড সম্ভব নয় · ফোন ও ঠিকানা গোপন'
                    : 'Server write lock active: no edits, deletes, or sends allowed · contacts masked'}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={exiting}
            onClick={() => void handleExit()}
            className="min-h-[40px] px-3.5 rounded-xl bg-amber-950 hover:bg-black text-amber-50 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {exiting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <LogOut className="w-4 h-4" />
            )}
            <span>{bn ? 'বের হন' : 'Exit'}</span>
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-[76px] pb-12 space-y-5">
        {loading ? (
          <div className="space-y-4">
            <div className="h-24 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse" />
            <div className="h-64 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse" />
          </div>
        ) : loadError || !snapshot ? (
          <div className="rounded-2xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/30 p-6 text-sm font-semibold text-[#DC2626] dark:text-[#FCA5A5] space-y-3">
            <div>{loadError || (bn ? 'মেসের তথ্য লোড করা যায়নি।' : 'Could not load mess data.')}</div>
            <button
              type="button"
              onClick={() => void handleExit()}
              className="min-h-[44px] px-4 rounded-xl bg-[#DC2626] text-white text-sm font-bold whitespace-nowrap cursor-pointer"
            >
              {bn ? 'অ্যাডমিন প্যানেলে ফিরুন' : 'Return to Admin'}
            </button>
          </div>
        ) : (
          <>
            {/* Mess Header Card */}
            <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-xl font-bold text-[#14201A] dark:text-[#ECF3EE]">
                    {snapshot.messName}
                  </h1>
                  {snapshot.verified && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] px-2 py-0.5 text-xs font-bold">
                      <BadgeCheck className="w-3.5 h-3.5" />
                      {bn ? 'যাচাইকৃত' : 'Verified'}
                    </span>
                  )}
                  {snapshot.deactivated && (
                    <span className="rounded-md bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5] px-2 py-0.5 text-xs font-bold">
                      {bn ? 'নিষ্ক্রিয়' : 'Disabled'}
                    </span>
                  )}
                  {snapshot.closed && (
                    <span className="rounded-md bg-[#F1F5F2] dark:bg-[#1B2C24] text-[#5B6B62] px-2 py-0.5 text-xs font-bold">
                      {bn ? 'বন্ধ' : 'Closed'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] mt-1">
                  {snapshot.area || (bn ? 'এলাকা উল্লেখ নেই' : 'No area')} ·{' '}
                  {bn ? `মাস শুরুর দিন: ${snapshot.monthStartDay}` : `Month starts day ${snapshot.monthStartDay}`} ·{' '}
                  {bn ? `${snapshot.rooms.length}টি রুম` : `${snapshot.rooms.length} rooms`}
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-amber-100 dark:bg-amber-950/50 border border-amber-400/40 px-3 py-1.5 text-xs font-bold text-amber-900 dark:text-amber-300 self-start sm:self-center">
                <Lock className="w-3.5 h-3.5" />
                {bn ? 'সম্পাদনা নিষ্ক্রিয় (রিড-অনলি)' : 'Read-Only Mode'}
              </span>
            </div>

            {/* Section Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {tabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`min-h-[42px] px-3.5 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                        : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62] dark:text-[#98ABA0] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24]'
                    }`}
                  >
                    {tab.icon}
                    <span>{bn ? tab.bn : tab.en}</span>
                  </button>
                );
              })}
            </div>

            {/* Tab Panels */}
            {activeTab === 'overview' && (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 tabular-nums">
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 shadow-soft">
                  <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn ? 'মিল রেট' : 'Meal Rate'}
                  </div>
                  <div className="text-2xl font-bold text-[#0B5D3B] dark:text-[#6EE7B7] mt-1">
                    {snapshot.hisab?.mealRate !== null && snapshot.hisab
                      ? formatMealRate(snapshot.hisab.mealRate)
                      : '—'}
                  </div>
                </div>
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 shadow-soft">
                  <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn ? 'মোট বাজার' : 'Total Bazar'}
                  </div>
                  <div className="text-2xl font-bold text-[#14201A] dark:text-[#ECF3EE] mt-1">
                    {snapshot.hisab ? formatWholeTaka(snapshot.hisab.totalBazar) : '—'}
                  </div>
                </div>
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 shadow-soft">
                  <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn ? 'ফান্ড ব্যালেন্স' : 'Fund Balance'}
                  </div>
                  <div
                    className={`text-2xl font-bold mt-1 ${
                      (snapshot.hisab?.fundBalance ?? 0) < 0
                        ? 'text-[#DC2626]'
                        : 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                    }`}
                  >
                    {snapshot.hisab ? formatWholeTaka(snapshot.hisab.fundBalance) : '—'}
                  </div>
                </div>
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 shadow-soft">
                  <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn ? 'সক্রিয় সদস্য' : 'Active Members'}
                  </div>
                  <div className="text-2xl font-bold text-[#14201A] dark:text-[#ECF3EE] mt-1">
                    {snapshot.members.filter((m) => m.status === 'active').length}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'hisab' && (
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E3E9E4] dark:border-[#24372E] flex items-center justify-between gap-2 flex-wrap">
                  <h2 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                    {bn
                      ? `হিসাব টেবিল (রিড-অনলি)${snapshot.hisab ? ` · ${snapshot.hisab.monthRange.label}` : ''}`
                      : `Hisab Breakdown (Read-Only)${snapshot.hisab ? ` · ${snapshot.hisab.monthRange.label}` : ''}`}
                  </h2>
                  {snapshot.hisab && (
                    <span className="text-xs font-bold text-[#C2410C] dark:text-[#FDBA74] tabular-nums">
                      {bn
                        ? `মোট দিবে: ${formatWholeTaka(snapshot.hisab.totalDibe)} · মোট পাবে: ${formatWholeTaka(snapshot.hisab.totalPabe)}`
                        : `Total due: ${formatWholeTaka(snapshot.hisab.totalDibe)} · Receives: ${formatWholeTaka(snapshot.hisab.totalPabe)}`}
                    </span>
                  )}
                </div>

                {snapshot.hisabError || !snapshot.hisab ? (
                  <p className="p-6 text-sm text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn ? 'এই মাসের হিসাব দেখানো যায়নি।' : 'Could not compute hisab.'}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm tabular-nums">
                      <thead className="bg-[#F7F8F5] dark:bg-[#0D1612] border-b border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0]">
                        <tr>
                          <th className="py-3 px-4">{bn ? 'সদস্য' : 'Member'}</th>
                          <th className="py-3 px-3 text-right">{bn ? 'মিল' : 'Meals'}</th>
                          <th className="py-3 px-3 text-right">{bn ? 'খরচ' : 'Cost'}</th>
                          <th className="py-3 px-3 text-right">{bn ? 'জমা/বাজার' : 'Credit'}</th>
                          <th className="py-3 px-4 text-right">{bn ? 'স্থিতি' : 'Balance'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
                        {snapshot.hisab.members.map((row) => (
                          <tr key={row.memberId}>
                            <td className="py-3 px-4 font-bold text-[#14201A] dark:text-[#ECF3EE]">
                              {row.member.name}
                            </td>
                            <td className="py-3 px-3 text-right">
                              {row.totalMeals.toFixed(1).replace(/\.0$/, '')}
                            </td>
                            <td className="py-3 px-3 text-right">
                              {formatWholeTaka(row.totalCost)}
                            </td>
                            <td className="py-3 px-3 text-right">
                              {formatWholeTaka(row.totalCredit)}
                            </td>
                            <td
                              className={`py-3 px-4 text-right font-bold ${
                                row.balance < 0
                                  ? 'text-[#DC2626]'
                                  : row.balance > 0
                                    ? 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                                    : 'text-[#5B6B62]'
                              }`}
                            >
                              {formatBalanceLabel(
                                row.balance,
                                bn ? 'হিসাব মিলেছে' : 'Settled',
                                lang
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'members' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {snapshot.members.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-4 shadow-soft space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                        {m.name}
                      </span>
                      <span className="rounded-md bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] px-2 py-0.5 text-[10px] font-bold shrink-0">
                        {m.role === 'manager'
                          ? bn
                            ? 'ম্যানেজার'
                            : 'Manager'
                          : bn
                            ? 'সদস্য'
                            : 'Member'}
                      </span>
                    </div>
                    <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                      {bn ? 'ফোন (মাস্ক):' : 'Phone (masked):'} {m.maskedPhone}
                    </div>
                    <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                      {m.status === 'left' ? (bn ? 'চলে গেছেন' : 'Left') : (bn ? 'সক্রিয়' : 'Active')} ·{' '}
                      {m.isOffline || !m.uid
                        ? bn
                          ? 'অফলাইন'
                          : 'Offline'
                        : bn
                          ? 'অনলাইন'
                          : 'Online'} · {m.joinDate || '—'}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {activeTab === 'meals_bazar' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2.5">
                  <h3 className="text-sm font-bold flex items-center gap-1.5">
                    <Utensils className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    <span>{bn ? 'সাম্প্রতিক মিল এন্ট্রি' : 'Recent Meal Entries'}</span>
                  </h3>
                  {snapshot.recentMeals.length === 0 ? (
                    <p className="text-xs text-[#5B6B62]">{bn ? 'কোনো মিল এন্ট্রি নেই।' : 'No meals yet.'}</p>
                  ) : (
                    <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372E] text-xs tabular-nums">
                      {snapshot.recentMeals.map((me) => (
                        <div key={me.id} className="py-2 flex items-center justify-between gap-2">
                          <span>{me.date}</span>
                          <span className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                            {me.totalWeight} {bn ? 'মিল' : 'meals'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2.5">
                  <h3 className="text-sm font-bold flex items-center gap-1.5">
                    <ShoppingBasket className="w-4 h-4 text-[#F97316]" />
                    <span>{bn ? 'সাম্প্রতিক বাজার' : 'Recent Bazar'}</span>
                  </h3>
                  {snapshot.recentBazar.length === 0 ? (
                    <p className="text-xs text-[#5B6B62]">{bn ? 'কোনো বাজার এন্ট্রি নেই।' : 'No bazar entries yet.'}</p>
                  ) : (
                    <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372E] text-xs tabular-nums">
                      {snapshot.recentBazar.map((b) => (
                        <div key={b.id} className="py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0 truncate">
                            <span className="font-semibold">{b.date}</span> · {b.note || b.source}
                          </div>
                          <span className="font-bold shrink-0">
                            {formatWholeTaka(b.amount)} (
                            {bn
                              ? b.status === 'approved'
                                ? 'অনুমোদিত'
                                : b.status === 'pending'
                                ? 'অপেক্ষমাণ'
                                : b.status === 'rejected'
                                ? 'বাতিল'
                                : b.status
                              : b.status}
                            )
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'notices_polls' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2.5">
                  <h3 className="text-sm font-bold flex items-center gap-1.5">
                    <Bell className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    <span>{bn ? 'নোটিশ' : 'Notices'}</span>
                  </h3>
                  {snapshot.notices.length === 0 ? (
                    <p className="text-xs text-[#5B6B62]">{bn ? 'কোনো নোটিশ নেই।' : 'No notices yet.'}</p>
                  ) : (
                    <div className="space-y-2">
                      {snapshot.notices.map((n) => (
                        <div key={n.id} className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3 text-xs space-y-1">
                          <div className="font-bold">{n.title}</div>
                          <p className="text-[#5B6B62] dark:text-[#98ABA0]">{n.body}</p>
                          <div className="text-[11px] text-[#5B6B62]">{n.createdByName} · {formatDate(n.createdAtMs)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2.5">
                  <h3 className="text-sm font-bold flex items-center gap-1.5">
                    <Vote className="w-4 h-4 text-[#F97316]" />
                    <span>{bn ? 'পোল' : 'Polls'}</span>
                  </h3>
                  {snapshot.polls.length === 0 ? (
                    <p className="text-xs text-[#5B6B62]">{bn ? 'কোনো পোল নেই।' : 'No polls yet.'}</p>
                  ) : (
                    <div className="space-y-2">
                      {snapshot.polls.map((p) => (
                        <div key={p.id} className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3 text-xs space-y-1">
                          <div className="font-bold">{p.question}</div>
                          <div className="text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                            {p.status} · {bn ? `মোট ভোট: ${p.totalVotes}` : `Total votes: ${p.totalVotes}`}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'complaints' && (
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 space-y-2.5">
                <h3 className="text-sm font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-[#DC2626]" />
                  <span>{bn ? 'অভিযোগ (শুধু দেখার জন্য)' : 'Complaints (Read-Only)'}</span>
                </h3>
                {snapshot.complaints.length === 0 ? (
                  <p className="text-xs text-[#5B6B62]">{bn ? 'কোনো অভিযোগ নেই।' : 'No complaints filed.'}</p>
                ) : (
                  <div className="space-y-2">
                    {snapshot.complaints.map((c) => (
                      <div key={c.id} className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3 text-xs flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold">{c.title}</div>
                          <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                            {c.createdByName} · {c.category} · {formatDate(c.createdAtMs)}
                          </div>
                        </div>
                        <span className="rounded-md bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] px-2 py-0.5 text-[10px] font-bold shrink-0">
                          {c.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};
