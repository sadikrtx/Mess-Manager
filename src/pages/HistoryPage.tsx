import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ClipboardList,
  HandCoins,
  History,
  Info,
  Loader2,
  Lock,
  Megaphone,
  MessageCircle,
  Package,
  ReceiptText,
  RefreshCw,
  Settings,
  ShoppingBasket,
  Users,
  UtensilsCrossed,
  Video,
  Vote,
  Wallet,
  Wrench,
  UserCheck,
} from 'lucide-react';
import { ClosedMonthFlagsCard } from '../components/ClosedMonthFlagsCard';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  fetchAuditLogs,
  getAuditTypeLabel,
  type AuditLogEntry,
  type AuditLogType,
} from '../lib/auditService';
import { formatBazarDateGroupLabel } from '../lib/bazarEngine';
import {
  formatTimestampDhakaDateTime,
  getTodayDhakaYMD,
  timestampToDhakaYMD,
} from '../lib/dateUtils';

type HistoryFilter = 'all' | AuditLogType;

const FILTER_KEYS: HistoryFilter[] = [
  'all',
  'meal',
  'bazar',
  'deposit',
  'fixed',
  'member',
  'month',
  'notice',
  'duty',
  'chat',
  'poll',
  'meeting',
  'settlement',
  'menu',
  'inventory',
  'complaint',
  'visitor',
  'settings',
];

const PAGE_SIZE = 25;

function getTypeStyle(type: AuditLogType): {
  icon: React.ReactNode;
  iconBg: string;
  badgeClass: string;
} {
  switch (type) {
    case 'meal':
      return {
        icon: <UtensilsCrossed className="w-4 h-4" />,
        iconBg: 'bg-[#EAF4EE] text-[#0B5D3B]',
        badgeClass: 'bg-[#EAF4EE] text-[#0B5D3B]',
      };
    case 'bazar':
      return {
        icon: <ShoppingBasket className="w-4 h-4" />,
        iconBg: 'bg-[#FFF7ED] text-[#F97316]',
        badgeClass: 'bg-[#FFF7ED] text-[#C2410C]',
      };
    case 'deposit':
      return {
        icon: <Wallet className="w-4 h-4" />,
        iconBg: 'bg-[#EAF4EE] text-[#0B5D3B]',
        badgeClass: 'bg-[#EAF4EE] text-[#0B5D3B]',
      };
    case 'fixed':
      return {
        icon: <ReceiptText className="w-4 h-4" />,
        iconBg: 'bg-[#FFF7ED] text-[#F97316]',
        badgeClass: 'bg-[#FFF7ED] text-[#C2410C]',
      };
    case 'member':
      return {
        icon: <Users className="w-4 h-4" />,
        iconBg: 'bg-[#F1F5F2] text-[#14201A]',
        badgeClass: 'bg-[#F1F5F2] text-[#14201A]',
      };
    case 'month':
      return {
        icon: <Lock className="w-4 h-4" />,
        iconBg: 'bg-[#063D27] text-white',
        badgeClass: 'bg-[#063D27] text-white',
      };
    case 'settings':
      return {
        icon: <Settings className="w-4 h-4" />,
        iconBg: 'bg-[#FFFBEB] text-[#B45309]',
        badgeClass: 'bg-[#FFFBEB] text-[#B45309]',
      };
    case 'notice':
      return {
        icon: <Megaphone className="w-4 h-4" />,
        iconBg: 'bg-[#FFF7ED] text-[#F97316]',
        badgeClass: 'bg-[#FFF7ED] text-[#C2410C]',
      };
    case 'duty':
      return {
        icon: <ClipboardList className="w-4 h-4" />,
        iconBg: 'bg-[#EAF4EE] text-[#0B5D3B]',
        badgeClass: 'bg-[#EAF4EE] text-[#0B5D3B]',
      };
    case 'chat':
      return {
        icon: <MessageCircle className="w-4 h-4" />,
        iconBg: 'bg-[#EAF4EE] text-[#0B5D3B]',
        badgeClass: 'bg-[#EAF4EE] text-[#0B5D3B]',
      };
    case 'poll':
      return {
        icon: <Vote className="w-4 h-4" />,
        iconBg: 'bg-[#FFF7ED] text-[#F97316]',
        badgeClass: 'bg-[#FFF7ED] text-[#C2410C]',
      };
    case 'meeting':
      return {
        icon: <Video className="w-4 h-4" />,
        iconBg: 'bg-[#EAF4EE] text-[#0B5D3B]',
        badgeClass: 'bg-[#EAF4EE] text-[#0B5D3B]',
      };
    case 'settlement':
      return {
        icon: <HandCoins className="w-4 h-4" />,
        iconBg: 'bg-[#FFF7ED] text-[#F97316]',
        badgeClass: 'bg-[#FFF7ED] text-[#C2410C]',
      };
    case 'menu':
      return {
        icon: <UtensilsCrossed className="w-4 h-4" />,
        iconBg: 'bg-[#EAF4EE] text-[#0B5D3B]',
        badgeClass: 'bg-[#EAF4EE] text-[#0B5D3B]',
      };
    case 'inventory':
      return {
        icon: <Package className="w-4 h-4" />,
        iconBg: 'bg-[#FFF7ED] text-[#F97316]',
        badgeClass: 'bg-[#FFF7ED] text-[#C2410C]',
      };
    case 'complaint':
      return {
        icon: <Wrench className="w-4 h-4" />,
        iconBg: 'bg-[#FFF7ED] text-[#F97316]',
        badgeClass: 'bg-[#FFF7ED] text-[#C2410C]',
      };
    case 'visitor':
      return {
        icon: <UserCheck className="w-4 h-4" />,
        iconBg: 'bg-[#EAF4EE] text-[#0B5D3B]',
        badgeClass: 'bg-[#EAF4EE] text-[#0B5D3B]',
      };
  }
}


// Older stored audit entries may contain English month abbreviations
// ("16 Dec"); localize them for Bangla display without rewriting history.
const EN_MONTH_TO_BN: Record<string, string> = {
  Jan: 'জানুয়ারি', Feb: 'ফেব্রুয়ারি', Mar: 'মার্চ', Apr: 'এপ্রিল',
  May: 'মে', Jun: 'জুন', Jul: 'জুলাই', Aug: 'আগস্ট',
  Sep: 'সেপ্টেম্বর', Oct: 'অক্টোবর', Nov: 'নভেম্বর', Dec: 'ডিসেম্বর',
};
function localizeAuditText(text: string, lang: 'bn' | 'en'): string {
  if (lang === 'en') return text;
  return text.replace(
    /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g,
    (m) => EN_MONTH_TO_BN[m] ?? m
  );
}

export const HistoryPage: React.FC = () => {
  const { user, authReady } = useAuth();
  const { selectedMess, messesLoading } = useMess();
  const { lang, bi, t } = usePreferences();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();

  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [activeFilter, setActiveFilter] = useState<HistoryFilter>('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const isActiveManager = Boolean(
    selectedMess &&
      selectedMess.myRole === 'manager' &&
      selectedMess.myStatus === 'active'
  );

  const loadHistory = useCallback(async () => {
    if (!selectedMess || !user) return;
    setLoading(true);
    setLoadError(false);
    try {
      const list = await fetchAuditLogs({
        messId: selectedMess.id,
        isManager: isActiveManager,
        viewerUid: user.uid,
        limitCount: 250,
      });
      setEntries(list);
    } catch (err) {
      console.error('Failed to load audit log history:', err);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [selectedMess, user, isActiveManager]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
    void loadHistory();
  }, [loadHistory]);

  const filteredEntries = useMemo(() => {
    if (activeFilter === 'all') return entries;
    return entries.filter((entry) => entry.type === activeFilter);
  }, [entries, activeFilter]);

  const visibleEntries = useMemo(
    () => filteredEntries.slice(0, visibleCount),
    [filteredEntries, visibleCount]
  );

  const todayYMD = getTodayDhakaYMD();

  const groupedByDate = useMemo(() => {
    const groups: Array<{ dateYMD: string; label: string; items: AuditLogEntry[] }> = [];
    const byDate = new Map<string, AuditLogEntry[]>();

    for (const item of visibleEntries) {
      const ymd = timestampToDhakaYMD(item.at);
      const list = byDate.get(ymd);
      if (list) {
        list.push(item);
      } else {
        byDate.set(ymd, [item]);
      }
    }

    for (const [dateYMD, items] of byDate.entries()) {
      groups.push({
        dateYMD,
        label: formatBazarDateGroupLabel(dateYMD, todayYMD, lang),
        items,
      });
    }

    return groups;
  }, [visibleEntries, todayYMD, lang]);

  // Offline viewing allowed from Firestore cache

  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-28 rounded-lg bg-[#EAF4EE] animate-pulse" />
        </header>
        <main className="max-w-[1280px] w-full mx-auto px-4 py-6 space-y-3">
          <div className="h-24 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
          <div className="h-24 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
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
  const hasMore = visibleCount < filteredEntries.length;

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Sticky Top Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:static z-30 h-16 lg:h-auto bg-white lg:bg-transparent border-b lg:border-b-0 border-[#E3E9E4]">
        <div className="max-w-[1280px] h-full mx-auto px-4 sm:px-6 xl:px-8 lg:pt-4 flex items-center justify-between lg:justify-end gap-3">
          <div className="flex lg:hidden items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate(`/app/more${messQuery}`)}
              aria-label={t('common.back')}
              className="w-10 h-10 -ml-2 rounded-xl hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-[#14201A] leading-tight truncate">
                {bi('ইতিহাস', 'History')}
              </h1>
              <p className="text-xs font-medium text-[#5B6B62] truncate">
                {selectedMess.name}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadHistory()}
            disabled={loading || !isOnline}
            aria-label={bi('আবার লোড করুন', 'Reload')}
            className="w-10 h-10 lg:w-auto lg:px-3.5 lg:gap-1.5 rounded-xl bg-white border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center shrink-0 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden lg:inline text-sm font-semibold whitespace-nowrap">
              {bi('আবার লোড', 'Reload')}
            </span>
          </button>
        </div>
      </header>

      <OfflineBanner />

      <main className="max-w-[1280px] w-full mx-auto px-4 py-5 pb-12 space-y-4">
        <ClosedMonthFlagsCard messId={selectedMess.id} isManager={isActiveManager} />
        {/* Horizontal Filter Chips */}
        <div
          role="tablist"
          aria-label={bi('ইতিহাস ফিল্টার', 'History filter')}
          className="flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1"
        >
          {FILTER_KEYS.map((key) => {
            const active = activeFilter === key;
            const label =
              key === 'all' ? bi('সব', 'All') : getAuditTypeLabel(key, lang);
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setActiveFilter(key);
                  setVisibleCount(PAGE_SIZE);
                }}
                className={`shrink-0 min-h-[40px] px-3.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0B5D3B] text-white'
                    : 'bg-white border border-[#E3E9E4] text-[#5B6B62] hover:bg-[#EAF4EE]/60 hover:text-[#14201A]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Member Visibility Note (Non-Manager) */}
        {!isActiveManager && (
          <div className="rounded-2xl bg-[#EAF4EE]/70 border border-[#0B5D3B]/15 px-4 py-3 flex items-start gap-2.5 text-xs sm:text-sm text-[#063D27]">
            <Info className="w-4 h-4 text-[#0B5D3B] shrink-0 mt-0.5" />
            <p className="font-medium leading-relaxed">
              {bi(
                'আপনার হিসাব, নোটিশ, ডিউটি, মাস বন্ধ/খোলা ও মেস সেটিংসের ইতিহাস দেখাচ্ছে।',
                'Showing history for your entries, notices, duty roster, month close/reopen, and mess settings.'
              )}
            </p>
          </div>
        )}

        {/* Loading State */}
        {loading && entries.length === 0 && (
          <div className="rounded-2xl bg-white border border-[#E3E9E4] p-8 flex flex-col items-center justify-center gap-3 text-[#5B6B62]">
            <Loader2 className="w-6 h-6 animate-spin text-[#0B5D3B]" />
            <p className="text-sm font-medium">{bi('ইতিহাস লোড হচ্ছে...', 'Loading history...')}</p>
          </div>
        )}

        {/* Error State */}
        {loadError && (
          <div
            role="alert"
            className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/25 p-5 space-y-3"
          >
            <div className="flex items-start gap-2.5 text-[#DC2626]">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <p className="text-sm font-semibold">
                {bi('ইতিহাস লোড করা যায়নি। আবার চেষ্টা করুন।', 'Could not load history. Please try again.')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadHistory()}
              className="min-h-[44px] px-4 rounded-xl bg-white border border-[#DC2626]/30 text-[#DC2626] text-sm font-semibold hover:bg-[#FEF2F2] transition-colors cursor-pointer"
            >
              {t('common.retry')}
            </button>
          </div>
        )}

        {/* Empty State */}
        {!loading && !loadError && filteredEntries.length === 0 && (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-8 text-center space-y-3">
            <span className="w-12 h-12 mx-auto rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center">
              <History className="w-6 h-6" />
            </span>
            <h2 className="text-base font-bold text-[#14201A]">
              {entries.length === 0
                ? bi('এখনো কোনো ইতিহাস নেই।', 'No history yet.')
                : bi('এই ফিল্টারে কোনো ইতিহাস নেই।', 'No history in this filter.')}
            </h2>
            <p className="text-xs sm:text-sm text-[#5B6B62] max-w-sm mx-auto leading-relaxed">
              {bi(
                'বাজার, জমা, ফিক্সড খরচ, মাস বন্ধ/খোলা এবং গুরুত্বপূর্ণ বদলের রেকর্ড এখানে জমা থাকবে।',
                'Records of bazar, deposits, fixed costs, month close/reopen, and important changes will appear here.'
              )}
            </p>
          </section>
        )}

        {/* Grouped Read-Only Audit Log List */}
        {!loadError && groupedByDate.length > 0 && (
          <div className="space-y-5">
            {groupedByDate.map((group) => (
              <section key={group.dateYMD} className="space-y-2.5">
                <h2 className="px-1 text-xs sm:text-sm font-bold text-[#5B6B62] tabular-nums">
                  {group.label}
                </h2>

                <div className="space-y-2.5">
                  {group.items.map((entry) => {
                    const style = getTypeStyle(entry.type);
                    const timeLabel = formatTimestampDhakaDateTime(entry.at, lang);
                    const hasDiff = Boolean(entry.before || entry.after);

                    return (
                      <article
                        key={entry.id}
                        className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 space-y-2.5"
                      >
                        <div className="flex items-start gap-3">
                          <span
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${style.iconBg}`}
                          >
                            {style.icon}
                          </span>

                          <div className="min-w-0 flex-1 space-y-1.5">
                            {/* Top Row: Actor + Role + Type Badge */}
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-bold text-[#14201A] break-words">
                                {entry.actorName}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  entry.actorRole === 'manager'
                                    ? 'bg-[#FFF7ED] text-[#C2410C]'
                                    : 'bg-[#F1F5F2] text-[#5B6B62]'
                                }`}
                              >
                                {entry.actorRole === 'manager' ? t('role.manager') : t('role.member')}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${style.badgeClass}`}
                              >
                                {getAuditTypeLabel(entry.type, lang)}
                              </span>
                            </div>

                            {/* Human-readable action text */}
                            <p className="text-sm text-[#14201A] font-medium leading-relaxed break-words">
                              {localizeAuditText(entry.text, lang)}
                            </p>

                            {/* Before -> After Diff Row */}
                            {hasDiff && (
                              <div className="pt-0.5 flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                                {entry.before && (
                                  <span className="rounded-lg bg-[#FEF2F2] text-[#B91C1C] border border-[#DC2626]/15 px-2.5 py-1 font-medium break-words">
                                    {localizeAuditText(entry.before, lang)}
                                  </span>
                                )}
                                {entry.before && entry.after && (
                                  <ArrowRight className="w-3.5 h-3.5 text-[#5B6B62] shrink-0" />
                                )}
                                {entry.after && (
                                  <span className="rounded-lg bg-[#EAF4EE] text-[#0B5D3B] border border-[#0B5D3B]/15 px-2.5 py-1 font-semibold break-words">
                                    {localizeAuditText(entry.after, lang)}
                                  </span>
                                )}
                              </div>
                            )}

                            {/* Footer Metadata: Timestamp + MonthKey */}
                            <div className="pt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-[#5B6B62] tabular-nums">
                              {timeLabel && <span>{timeLabel}</span>}
                              {entry.monthKey && (
                                <>
                                  {timeLabel && <span className="text-[#CBD5CF]">·</span>}
                                  <span>{bi('মাস:', 'Month:')} {entry.monthKey}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}

            {hasMore && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                  className="w-full min-h-[48px] rounded-xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/40 hover:bg-[#EAF4EE]/40 text-sm font-bold text-[#0B5D3B] transition-colors cursor-pointer"
                >
                  {bi(
                    `আরও দেখুন (${filteredEntries.length - visibleCount}টি বাকি)`,
                    `Show more (${filteredEntries.length - visibleCount} more)`
                  )}
                </button>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
