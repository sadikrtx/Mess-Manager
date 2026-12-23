import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Navigate,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  Calendar,
  Copy,
  Download,
  ExternalLink,
  Info,
  Loader2,
  Lock,
  MessageCircle,
  RefreshCw,
  Share2,
  User,
} from 'lucide-react';
import { AppUpdateBanner } from '../components/AppUpdateBanner';
import { DeactivatedMessBanner } from '../components/DeactivatedMessBanner';
import { NotificationBell } from '../components/NotificationCentre';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  buildPeriodStats,
  computeDetailedComparison,
  formatComparisonShareText,
  resolveComparisonPeriods,
  type ComparisonMode,
  type DetailedComparisonResult,
  type RawPeriodDataset,
} from '../lib/comparisonEngine';
import { fetchComparisonDataset } from '../lib/comparisonService';
import {
  formatDisplayDate,
  getMessMonthRange,
  getTodayDhakaYMD,
  isValidMonthKey,
  shiftMessMonth,
} from '../lib/dateUtils';
import { sanitizeReportFilename } from '../lib/reportEngine';
import {
  captureElementToPngBlob,
  triggerBlobDownload,
  canWebSharePngFile,
  canWebShareText,
  copyTextToClipboard,
  buildWhatsAppUrl,
} from '../lib/reportExporter';

export const ComparisonPage: React.FC = () => {
  const { user, authReady } = useAuth();
  const { selectedMess, members, monthsByKey, planLeave, messesLoading } = useMess();
  const { lang, bi, t } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const todayYMD = getTodayDhakaYMD();
  const monthStartDay = selectedMess?.monthStartDay ?? 1;

  const currentRange = useMemo(
    () => getMessMonthRange(todayYMD, monthStartDay),
    [todayYMD, monthStartDay]
  );
  const prevRange = useMemo(
    () => shiftMessMonth(currentRange.startDate, monthStartDay, -1),
    [currentRange.startDate, monthStartDay]
  );

  // Build selectable mess-months list (last 18 months + any closed months)
  const monthOptions = useMemo(() => {
    const map = new Map<string, { monthKey: string; label: string; isClosed: boolean }>();
    for (let i = 0; i < 18; i++) {
      const r = shiftMessMonth(currentRange.startDate, monthStartDay, -i);
      const rec = monthsByKey.get(r.monthKey);
      map.set(r.monthKey, {
        monthKey: r.monthKey,
        label: r.label,
        isClosed: Boolean(rec && rec.status === 'closed' && rec.snapshot),
      });
    }
    for (const [k, rec] of monthsByKey.entries()) {
      if (isValidMonthKey(k) && !map.has(k)) {
        const anchor = `${k}-${String(monthStartDay).padStart(2, '0')}`;
        const r = getMessMonthRange(anchor, monthStartDay);
        map.set(k, {
          monthKey: k,
          label: r.label,
          isClosed: rec.status === 'closed' && Boolean(rec.snapshot),
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
  }, [currentRange.startDate, monthStartDay, monthsByKey]);

  const [mode, setMode] = useState<ComparisonMode>('curr_vs_prev');
  const [monthKeyA, setMonthKeyA] = useState<string>(() => {
    const paramM = searchParams.get('month');
    return paramM && isValidMonthKey(paramM) ? paramM : currentRange.monthKey;
  });
  const [monthKeyB, setMonthKeyB] = useState<string>(() => {
    const paramM = searchParams.get('month');
    if (paramM && isValidMonthKey(paramM)) {
      const anchor = `${paramM}-${String(monthStartDay).padStart(2, '0')}`;
      return shiftMessMonth(anchor, monthStartDay, -1).monthKey;
    }
    return prevRange.monthKey;
  });
  const [customStartA, setCustomStartA] = useState<string>(currentRange.startDate);
  const [customEndA, setCustomEndA] = useState<string>(
    todayYMD <= currentRange.endDate ? todayYMD : currentRange.endDate
  );

  // If URL had ?month= earlier than current month, default to two_months comparing it vs its previous month
  useEffect(() => {
    const paramM = searchParams.get('month');
    if (paramM && isValidMonthKey(paramM) && paramM !== currentRange.monthKey) {
      setMode('two_months');
      setMonthKeyA(paramM);
      const anchor = `${paramM}-${String(monthStartDay).padStart(2, '0')}`;
      setMonthKeyB(shiftMessMonth(anchor, monthStartDay, -1).monthKey);
    }
  }, [searchParams, currentRange.monthKey, monthStartDay]);

  const isActiveManager = Boolean(
    selectedMess &&
      selectedMess.myRole === 'manager' &&
      selectedMess.myStatus === 'active'
  );

  const myMember = useMemo(
    () => (user ? members.find((m) => m.uid === user.uid) ?? null : null),
    [members, user]
  );

  const [selectedMemberId, setSelectedMemberId] = useState<string>('');
  useEffect(() => {
    if (!isActiveManager) {
      setSelectedMemberId(myMember?.id ?? '');
      return;
    }
    setSelectedMemberId((prev) => {
      if (prev && members.some((m) => m.id === prev)) return prev;
      if (myMember) return myMember.id;
      return members[0]?.id ?? '';
    });
  }, [isActiveManager, myMember, members]);

  const targetMember = useMemo(() => {
    if (!isActiveManager) return myMember;
    return members.find((m) => m.id === selectedMemberId) ?? myMember;
  }, [isActiveManager, myMember, members, selectedMemberId]);

  const { specA, specB } = useMemo(
    () =>
      resolveComparisonPeriods({
        mode,
        todayYMD,
        monthStartDay,
        monthKeyA,
        monthKeyB,
        customStartA,
        customEndA,
        monthsByKey,
        lang,
      }),
    [
      mode,
      todayYMD,
      monthStartDay,
      monthKeyA,
      monthKeyB,
      customStartA,
      customEndA,
      monthsByKey,
      lang,
    ]
  );

  const [dataset, setDataset] = useState<RawPeriodDataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const loadDataset = useCallback(async () => {
    if (!selectedMess) return;
    setLoading(true);
    setLoadError(false);
    try {
      const res = await fetchComparisonDataset({
        messId: selectedMess.id,
        specA,
        specB,
        monthStartDay: selectedMess.monthStartDay,
        mealSettings: selectedMess.mealSettings,
        monthsByKey,
      });
      setDataset(res);
    } catch (err) {
      console.error('Comparison load failed:', err);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [selectedMess, specA, specB, monthsByKey]);

  useEffect(() => {
    void loadDataset();
  }, [loadDataset]);

  const comparison = useMemo<DetailedComparisonResult | null>(() => {
    if (!selectedMess || !dataset) return null;
    const statsA = buildPeriodStats({
      spec: specA,
      monthStartDay: selectedMess.monthStartDay,
      members,
      mealSettings: selectedMess.mealSettings,
      monthsByKey,
      dataset,
    });
    const statsB = buildPeriodStats({
      spec: specB,
      monthStartDay: selectedMess.monthStartDay,
      members,
      mealSettings: selectedMess.mealSettings,
      monthsByKey,
      dataset,
    });
    return computeDetailedComparison({
      mode,
      periodA: statsA,
      periodB: statsB,
      selectedMember: targetMember,
      lang,
    });
  }, [selectedMess, dataset, specA, specB, members, monthsByKey, mode, targetMember, lang, planLeave]);

  // Share / Export PNG Card
  const pngCardRef = useRef<HTMLDivElement | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [whatsappFallbackText, setWhatsappFallbackText] = useState<string | null>(null);

  const handleDownloadPng = async () => {
    if (!selectedMess || !comparison || !pngCardRef.current || exportBusy) return;
    setExportBusy(true);
    try {
      const blob = await captureElementToPngBlob(pngCardRef.current, 2);
      const name = sanitizeReportFilename({
        messName: selectedMess.name,
        monthKey: comparison.periodA.spec.monthKey ?? currentRange.monthKey,
        ext: 'png',
        suffix: 'comparison',
      });
      triggerBlobDownload(blob, name);
      showToast(bi('তুলনার ছবি ডাউনলোড হয়েছে ✓', 'Comparison PNG downloaded ✓'));
    } catch (err) {
      console.error('Comparison PNG failed:', err);
      showToast(bi('ছবি তৈরি করা যায়নি।', 'Could not generate image.'), 'error');
    } finally {
      setExportBusy(false);
    }
  };

  const handleShare = async () => {
    if (!selectedMess || !comparison || exportBusy) return;
    const shareText = formatComparisonShareText({
      messName: selectedMess.name,
      comparison,
      lang,
      includeMember: Boolean(comparison.memberComparison),
    });

    setExportBusy(true);
    try {
      if (pngCardRef.current && canWebSharePngFile()) {
        const blob = await captureElementToPngBlob(pngCardRef.current, 2);
        const file = new File(
          [blob],
          sanitizeReportFilename({
            messName: selectedMess.name,
            monthKey: comparison.periodA.spec.monthKey ?? currentRange.monthKey,
            ext: 'png',
            suffix: 'comparison',
          }),
          { type: 'image/png' }
        );
        try {
          await navigator.share({
            files: [file],
            title: bi(`${selectedMess.name} — হিসাবের তুলনা`, `${selectedMess.name} — Comparison`),
            text: shareText,
          });
          return;
        } catch (shareErr) {
          if (shareErr instanceof DOMException && shareErr.name === 'AbortError') {
            return;
          }
        }
      } else if (canWebShareText()) {
        try {
          await navigator.share({
            title: bi(`${selectedMess.name} — হিসাবের তুলনা`, `${selectedMess.name} — Comparison`),
            text: shareText,
          });
          return;
        } catch (shareErr) {
          if (shareErr instanceof DOMException && shareErr.name === 'AbortError') {
            return;
          }
        }
      }

      const ok = await copyTextToClipboard(shareText);
      if (ok) {
        showToast(bi('তুলনার সারাংশ কপি হয়েছে ✓', 'Summary copied ✓'));
      }
      setWhatsappFallbackText(shareText);
    } finally {
      setExportBusy(false);
    }
  };

  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-36 rounded-lg bg-[#EAF4EE] animate-pulse" />
        </header>
        <main className="max-w-[1280px] w-full mx-auto px-4 py-6 space-y-4">
          <div className="h-28 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
          <div className="h-64 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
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
  const backRoute =
    (location.state as { backTo?: string } | null)?.backTo ||
    `/app/hisab${messQuery}`;

  const sortedMembers = [...members].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const shareTextPreview = comparison
    ? formatComparisonShareText({
        messName: selectedMess.name,
        comparison,
        lang,
        includeMember: Boolean(comparison.memberComparison),
      })
    : '';

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col overflow-x-hidden">
      {/* Header (Mobile only — Desktop uses unified DesktopSidebarShell header) */}
      <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4]">
        <div className="max-w-[1280px] h-full mx-auto px-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate(backRoute)}
              aria-label={t('common.back')}
              className="w-11 h-11 -ml-2 rounded-xl hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-[#14201A] truncate">
                {bi('হিসাবের তুলনা', 'Hisab Comparison')}
              </h1>
              <p className="text-xs font-medium text-[#5B6B62] truncate">
                {selectedMess.name}
              </p>
            </div>
          </div>

          <span className="lg:hidden inline-flex">
            <NotificationBell />
          </span>
        </div>
      </header>

      <OfflineBanner />

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 xl:px-8 py-5 pb-14 space-y-5">
        <AppUpdateBanner />
        {selectedMess.deactivated === true && (
          <DeactivatedMessBanner reason={selectedMess.deactivatedReason} />
        )}

        {/* 1. Mode & Period Selector */}
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-3 gap-2" role="tablist">
            {(
              [
                {
                  id: 'curr_vs_prev' as const,
                  bn: 'চলতি vs আগের',
                  en: 'This vs Prev',
                },
                {
                  id: 'two_months' as const,
                  bn: 'দুই মাস',
                  en: 'Two Months',
                },
                {
                  id: 'custom_range' as const,
                  bn: 'কাস্টম তারিখ',
                  en: 'Custom Range',
                },
              ] as const
            ).map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setMode(tab.id);
                    setWhatsappFallbackText(null);
                  }}
                  className={`min-h-[46px] px-2.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-[#F7F8F5] text-[#5B6B62] hover:bg-[#EAF4EE] hover:text-[#14201A]'
                  }`}
                >
                  {bi(tab.bn, tab.en)}
                </button>
              );
            })}
          </div>

          {mode === 'two_months' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label
                  htmlFor="comp-month-a"
                  className="block text-xs font-bold text-[#5B6B62] mb-1.5"
                >
                  {bi('সময়কাল A (নতুন/প্রথম)', 'Period A (Primary)')}
                </label>
                <select
                  id="comp-month-a"
                  value={monthKeyA}
                  onChange={(e) => setMonthKeyA(e.target.value)}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                >
                  {monthOptions.map((opt) => (
                    <option key={opt.monthKey} value={opt.monthKey}>
                      {opt.label}
                      {opt.isClosed ? ` (${bi('বন্ধ', 'Closed')})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="comp-month-b"
                  className="block text-xs font-bold text-[#5B6B62] mb-1.5"
                >
                  {bi('সময়কাল B (তুলনীয়)', 'Period B (Compare against)')}
                </label>
                <select
                  id="comp-month-b"
                  value={monthKeyB}
                  onChange={(e) => setMonthKeyB(e.target.value)}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                >
                  {monthOptions.map((opt) => (
                    <option key={opt.monthKey} value={opt.monthKey}>
                      {opt.label}
                      {opt.isClosed ? ` (${bi('বন্ধ', 'Closed')})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {mode === 'custom_range' && (
            <div className="space-y-3 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="comp-start-a"
                    className="block text-xs font-bold text-[#5B6B62] mb-1.5"
                  >
                    {bi('শুরুর তারিখ', 'Start date')}
                  </label>
                  <input
                    id="comp-start-a"
                    type="date"
                    value={customStartA}
                    max={todayYMD}
                    onChange={(e) => setCustomStartA(e.target.value)}
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] tabular-nums focus:outline-none focus:border-[#0B5D3B]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="comp-end-a"
                    className="block text-xs font-bold text-[#5B6B62] mb-1.5"
                  >
                    {bi('শেষ তারিখ', 'End date')}
                  </label>
                  <input
                    id="comp-end-a"
                    type="date"
                    value={customEndA}
                    min={customStartA}
                    max={todayYMD}
                    onChange={(e) => setCustomEndA(e.target.value)}
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] tabular-nums focus:outline-none focus:border-[#0B5D3B]"
                  />
                </div>
              </div>
              <p className="text-xs font-medium text-[#5B6B62] flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#0B5D3B] shrink-0" />
                <span>
                  {bi(
                    `আগের সমান মেয়াদ (${specB.sublabel})-এর সাথে তুলনা করা হচ্ছে।`,
                    `Comparing against equal previous span (${specB.sublabel}).`
                  )}
                </span>
              </p>
            </div>
          )}

          {/* Period Badge Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E3E9E4] text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#EAF4EE] text-[#063D27] px-2.5 py-1 font-bold tabular-nums">
                <span className="w-2 h-2 rounded-full bg-[#0B5D3B]" />
                {specA.label}
                {specA.isClosed && <Lock className="w-3 h-3" />}
              </span>
              <span className="text-[#5B6B62] font-semibold">
                {bi('বনাম', 'vs')}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#F7F8F5] border border-[#E3E9E4] text-[#14201A] px-2.5 py-1 font-bold tabular-nums">
                <span className="w-2 h-2 rounded-full bg-[#CBD5CF]" />
                {specB.label}
                {specB.isClosed && <Lock className="w-3 h-3 text-[#5B6B62]" />}
              </span>
            </div>

            {specA.isPartial && (
              <span className="rounded-full bg-[#FFFBEB] text-[#92400E] border border-[#D97706]/30 px-2.5 py-0.5 text-[11px] font-bold">
                {specA.kind === 'month'
                  ? bi('চলতি মাস অসম্পূর্ণ', 'Current month incomplete')
                  : bi('চলমান সময়কাল', 'Ongoing span')}
              </span>
            )}
            {specB.isPartial && !specA.isPartial && (
              <span className="rounded-full bg-[#FFFBEB] text-[#92400E] border border-[#D97706]/30 px-2.5 py-0.5 text-[11px] font-bold">
                {specB.kind === 'month'
                  ? bi('চলতি মাস অসম্পূর্ণ', 'Current month incomplete')
                  : bi('চলমান সময়কাল', 'Ongoing span')}
              </span>
            )}
          </div>
        </section>

        {loadError && (
          <div
            role="alert"
            className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/25 p-4 flex items-center justify-between gap-3 text-sm font-semibold text-[#DC2626]"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <span>
                {bi(
                  'তুলনার ডেটা লোড করা যায়নি।',
                  'Could not load comparison data.'
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void loadDataset()}
              className="min-h-[40px] px-3 rounded-xl bg-white border border-[#DC2626]/30 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t('common.retry')}</span>
            </button>
          </div>
        )}

        {loading && !comparison ? (
          <div className="space-y-4 animate-pulse">
            <div className="h-56 rounded-2xl bg-white border border-[#E3E9E4]" />
            <div className="h-44 rounded-2xl bg-white border border-[#E3E9E4]" />
          </div>
        ) : comparison && comparison.bothEmpty ? (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-8 text-center space-y-2.5">
            <span className="w-12 h-12 rounded-2xl bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center mx-auto">
              <ArrowLeftRight className="w-6 h-6" />
            </span>
            <h2 className="text-base font-bold text-[#14201A]">
              {bi('এই সময়ে ডেটা নেই', 'No data in these periods')}
            </h2>
            <p className="text-xs sm:text-sm text-[#5B6B62] max-w-sm mx-auto">
              {bi(
                'মিল, বাজার, জমা বা ফিক্সড খরচ যোগ হলে এখানে তুলনা দেখা যাবে।',
                'Comparison will appear once meals, bazar, deposits, or fixed costs are recorded.'
              )}
            </p>
          </section>
        ) : comparison ? (
          <>
            {/* Empty warning if only one period has no data */}
            {(comparison.periodA.isEmpty || comparison.periodB.isEmpty) && (
              <div className="rounded-2xl bg-[#FFFBEB] border border-[#D97706]/30 px-4 py-3 flex items-start gap-2.5 text-xs sm:text-sm font-semibold text-[#92400E]">
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
                <span>
                  {comparison.periodA.isEmpty
                    ? bi(
                        `${comparison.periodA.spec.label}-এ এখনো কোনো ডেটা নেই।`,
                        `No data yet in ${comparison.periodA.spec.label}.`
                      )
                    : bi(
                        `${comparison.periodB.spec.label}-এ কোনো ডেটা নেই।`,
                        `No data in ${comparison.periodB.spec.label}.`
                      )}
                </span>
              </div>
            )}

            {/* 2. Mess Comparison Cards & Grouped Bar Visualization */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-[#14201A]">
                    {bi('মেসের তুলনামূলক হিসাব', 'Mess Metric Comparison')}
                  </h2>
                  <p className="text-xs font-medium text-[#5B6B62] tabular-nums">
                    {comparison.periodA.spec.sublabel} {bi('বনাম', 'vs')}{' '}
                    {comparison.periodB.spec.sublabel}
                  </p>
                </div>

                <div className="flex items-center gap-3 text-[11px] font-bold text-[#5B6B62]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#0B5D3B]" />
                    <span>{comparison.periodA.spec.label}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#CBD5CF]" />
                    <span>{comparison.periodB.spec.label}</span>
                  </span>
                </div>
              </div>

              <div className="space-y-4">
                {comparison.messMetrics.map((metric) => {
                  const toneColor =
                    metric.tone === 'bad'
                      ? 'text-[#DC2626] bg-[#FEF2F2] border-[#DC2626]/20'
                      : metric.tone === 'good'
                        ? 'text-[#0B5D3B] bg-[#EAF4EE] border-[#0B5D3B]/20'
                        : 'text-[#5B6B62] bg-[#F7F8F5] border-[#E3E9E4]';

                  return (
                    <div
                      key={metric.id}
                      className="rounded-xl border border-[#E3E9E4] bg-[#F7F8F5]/60 p-3.5 sm:p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm sm:text-base font-bold text-[#14201A]">
                          {lang === 'en' ? metric.labelEn : metric.labelBn}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold tabular-nums ${toneColor}`}
                        >
                          <span>
                            {lang === 'en' ? metric.diffTextEn : metric.diffTextBn}
                          </span>
                          {metric.pctText !== '—' && (
                            <span className="opacity-80">({metric.pctText})</span>
                          )}
                        </span>
                      </div>

                      <div className="space-y-2 text-xs sm:text-sm tabular-nums">
                        {/* Bar A */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#5B6B62] truncate">
                              {comparison.periodA.spec.label}
                            </span>
                            <span className="font-extrabold text-[#063D27]">
                              {metric.textA}
                            </span>
                          </div>
                          <div className="h-2.5 w-full rounded-full bg-[#E3E9E4]/70 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#0B5D3B] transition-all duration-300"
                              style={{ width: `${metric.barPctA}%` }}
                            />
                          </div>
                        </div>

                        {/* Bar B */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[#5B6B62] truncate">
                              {comparison.periodB.spec.label}
                            </span>
                            <span className="font-bold text-[#14201A]">
                              {metric.textB}
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-[#E3E9E4]/70 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#94A39B] transition-all duration-300"
                              style={{ width: `${metric.barPctB}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 3. Deterministic "হিসাব অনুযায়ী" Reason Hints */}
            {(lang === 'en' ? comparison.reasonHintsEn : comparison.reasonHintsBn)
              .length > 0 && (
              <section className="rounded-2xl bg-[#063D27] text-white p-5 shadow-soft space-y-2.5">
                <h2 className="text-sm sm:text-base font-bold flex items-center gap-2">
                  <Info className="w-4 h-4 text-[#F97316] shrink-0" />
                  <span>{bi('হিসাব অনুযায়ী কারণ', 'Based on Hisab')}</span>
                </h2>
                <ul className="space-y-1.5 text-xs sm:text-sm text-white/90 font-medium list-disc pl-5 tabular-nums">
                  {(lang === 'en'
                    ? comparison.reasonHintsEn
                    : comparison.reasonHintsBn
                  ).map((hint) => (
                    <li key={hint}>{hint}</li>
                  ))}
                </ul>
              </section>
            )}

            {/* 4. Member Comparison (Own only for member; switcher for active manager) */}
            {comparison.memberComparison && (
              <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center shrink-0">
                      <User className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-base font-bold text-[#14201A] truncate">
                        {isActiveManager
                          ? bi(
                              `সদস্য তুলনা: ${comparison.memberComparison.memberName}`,
                              `Member: ${comparison.memberComparison.memberName}`
                            )
                          : bi('আমার হিসাব তুলনা', 'My Hisab Comparison')}
                      </h2>
                      <p className="text-xs text-[#5B6B62]">
                        {bi(
                          'দুই সময়ের ব্যক্তিগত মিল, খরচ ও জমা',
                          'Personal meals, cost & deposits across periods'
                        )}
                      </p>
                    </div>
                  </div>

                  {isActiveManager && sortedMembers.length > 1 && (
                    <select
                      aria-label={bi('সদস্য বাছাই করুন', 'Select member')}
                      value={targetMember?.id ?? ''}
                      onChange={(e) => setSelectedMemberId(e.target.value)}
                      className="min-h-[44px] px-3 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                    >
                      {sortedMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                          {m.isOffline ? ` (${bi('অফলাইন', 'Offline')})` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {!comparison.memberComparison.hasDataInA &&
                !comparison.memberComparison.hasDataInB ? (
                  <p className="text-sm text-[#5B6B62] rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-4 py-3">
                    {bi(
                      'এই দুই সময়ে নির্বাচিত সদস্যের কোনো হিসাব নেই।',
                      'No Hisab entries for this member in these periods.'
                    )}
                  </p>
                ) : (
                  <div className="divide-y divide-[#E3E9E4] rounded-xl border border-[#E3E9E4] overflow-hidden">
                    {comparison.memberComparison.metrics.map((mm) => (
                      <div
                        key={mm.id}
                        className="px-4 py-3 flex items-center justify-between gap-3 bg-white text-xs sm:text-sm tabular-nums"
                      >
                        <span className="font-bold text-[#14201A]">
                          {lang === 'en' ? mm.labelEn : mm.labelBn}
                        </span>
                        <div className="flex flex-wrap items-center justify-end gap-x-2.5 gap-y-0.5 text-right">
                          <span className="font-extrabold text-[#0B5D3B]">
                            {mm.textA}
                          </span>
                          <span className="text-xs text-[#5B6B62]">
                            ({bi('আগে', 'Prev')}: {mm.textB})
                          </span>
                          <span className="rounded-md bg-[#F7F8F5] border border-[#E3E9E4] px-2 py-0.5 text-[11px] font-bold text-[#14201A]">
                            {lang === 'en' ? mm.diffTextEn : mm.diffTextBn}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* 5. Share & Export Actions */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  disabled={exportBusy}
                  onClick={() => void handleDownloadPng()}
                  className="min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {exportBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>{bi('ছবি ডাউনলোড (PNG)', 'Download PNG')}</span>
                </button>

                <button
                  type="button"
                  disabled={exportBusy}
                  onClick={() => void handleShare()}
                  className="min-h-[48px] px-4 rounded-xl border border-[#0B5D3B]/35 bg-[#EAF4EE] hover:bg-[#DCEEE3] text-[#063D27] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  <span>{bi('শেয়ার করুন', 'Share')}</span>
                </button>

                <a
                  href={buildWhatsAppUrl(shareTextPreview)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[48px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>WhatsApp</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              {whatsappFallbackText && (
                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3 space-y-2">
                  <pre className="text-xs font-medium text-[#14201A] whitespace-pre-wrap break-words font-sans">
                    {whatsappFallbackText}
                  </pre>
                  <button
                    type="button"
                    onClick={() =>
                      void copyTextToClipboard(whatsappFallbackText).then((ok: boolean) => {
                        if (ok) showToast(bi('কপি হয়েছে ✓', 'Copied ✓'));
                      })
                    }
                    className="min-h-[40px] px-3 rounded-lg bg-white border border-[#E3E9E4] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{bi('টেক্সট কপি করুন', 'Copy text')}</span>
                  </button>
                </div>
              )}
            </section>
          </>
        ) : null}
      </main>

      {/* Offscreen 794px light-mode PNG capture card */}
      {comparison && (
        <div
          aria-hidden="true"
          className="fixed -left-[9999px] top-0 pointer-events-none"
        >
          <div
            ref={pngCardRef}
            className="report-light-surface w-[794px] bg-white text-[#14201A] p-8 space-y-6 font-sans"
          >
            <div className="rounded-2xl bg-[#063D27] text-white p-6 flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-white/75 uppercase tracking-wide">
                  {bi('হিসাবের তুলনা রিপোর্ট', 'Comparison Summary')}
                </div>
                <h2 className="mt-1 text-2xl font-extrabold">
                  {selectedMess.name}
                </h2>
                <p className="mt-1 text-sm text-white/85 tabular-nums">
                  {comparison.periodA.spec.label} ({comparison.periodA.spec.sublabel})
                  {'  '}vs{'  '}
                  {comparison.periodB.spec.label} ({comparison.periodB.spec.sublabel})
                </p>
              </div>
              <div className="text-right text-xs text-white/80 tabular-nums">
                <div>{formatDisplayDate(todayYMD, lang)}</div>
                <div>Mess Manager</div>
              </div>
            </div>

            <div className="rounded-2xl border border-[#E3E9E4] overflow-hidden">
              <table className="w-full text-left border-collapse text-sm tabular-nums">
                <thead className="bg-[#F7F8F5] border-b border-[#E3E9E4] text-xs font-bold text-[#5B6B62]">
                  <tr>
                    <th className="py-3 px-4">{bi('বিবরণ', 'Metric')}</th>
                    <th className="py-3 px-4 text-right">
                      {comparison.periodA.spec.label}
                    </th>
                    <th className="py-3 px-4 text-right">
                      {comparison.periodB.spec.label}
                    </th>
                    <th className="py-3 px-4 text-right">
                      {bi('পরিবর্তন', 'Change')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E9E4]">
                  {comparison.messMetrics.map((m) => (
                    <tr key={m.id}>
                      <td className="py-3 px-4 font-bold text-[#14201A]">
                        {lang === 'en' ? m.labelEn : m.labelBn}
                      </td>
                      <td className="py-3 px-4 text-right font-extrabold text-[#063D27]">
                        {m.textA}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold text-[#5B6B62]">
                        {m.textB}
                      </td>
                      <td className="py-3 px-4 text-right font-bold text-[#14201A]">
                        {lang === 'en' ? m.diffTextEn : m.diffTextBn}
                        {m.pctText !== '—' ? ` (${m.pctText})` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {(lang === 'en' ? comparison.reasonHintsEn : comparison.reasonHintsBn)
              .length > 0 && (
              <div className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/20 p-4 space-y-1.5">
                <div className="text-xs font-bold text-[#063D27]">
                  {bi('হিসাব অনুযায়ী', 'Based on Hisab')}
                </div>
                {(lang === 'en'
                  ? comparison.reasonHintsEn
                  : comparison.reasonHintsBn
                ).map((hint) => (
                  <div key={hint} className="text-sm font-semibold text-[#14201A]">
                    • {hint}
                  </div>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-[#E3E9E4] flex items-center justify-between text-xs text-[#5B6B62]">
              <span>{selectedMess.name}</span>
              <span>Mess Manager · Verified Calculation</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
