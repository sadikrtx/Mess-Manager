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
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  MessageCircle,
  RefreshCw,
  Share2,
  ShoppingBasket,
  User,
  Users,
  X,
} from 'lucide-react';
import { MonthComparisonCard } from '../components/MonthComparisonCard';
import { OfflineBanner } from '../components/OfflineBanner';
import {
  BazarReportPage,
  FullMonthReportPage,
  PersonalReportPage,
} from '../components/ReportDocument';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { SpreadsheetExportPanel } from '../components/SpreadsheetExportPanel';
import { bi } from '../lib/i18n';
import { usePreviousMonthHisab } from '../hooks/usePreviousMonthHisab';
import {
  formatDisplayDate,
  getMessMonthRange,
  getTodayDhakaYMD,
  isValidMonthKey,
  shiftMessMonth,
  type MessMonthRange,
} from '../lib/dateUtils';
import { computeHisab } from '../lib/hisabEngine';
import {
  getCachedHisabSnapshot,
  subscribeHisabMonthData,
  type HisabRawSnapshot,
} from '../lib/hisabService';
import {
  buildBazarReportData,
  buildFrozenHisabView,
  computeMonthComparison,
  formatBazarReportTextSummary,
  formatFullReportTextSummary,
  formatPersonalReportTextSummary,
  paginateBazarForPdf,
  paginateMembersForPdf,
  sanitizeReportFilename,
  type ReportType,
} from '../lib/reportEngine';
import {
  buildWhatsAppUrl,
  canWebSharePngFile,
  canWebShareText,
  captureElementToPngBlob,
  copyTextToClipboard,
  exportPagesToPdfBlob,
  triggerBlobDownload,
} from '../lib/reportExporter';

type ExportActionKind = 'png' | 'pdf' | 'whatsapp' | 'share';

const REPORT_BASE_WIDTH = 794;

export const ReportPage: React.FC = () => {
  const { user, authReady } = useAuth();
  const { selectedMess, members, monthsByKey, planLeave, messesLoading } = useMess();
  const { showToast } = useToast();
  const { lang, t } = usePreferences();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const todayYMD = getTodayDhakaYMD();
  const generatedDateLabel = formatDisplayDate(todayYMD, lang);

  const maxMonthRange = useMemo<MessMonthRange>(() => {
    const startDay = selectedMess?.monthStartDay ?? 1;
    return getMessMonthRange(todayYMD, startDay);
  }, [todayYMD, selectedMess?.monthStartDay]);

  const [monthRange, setMonthRange] = useState<MessMonthRange>(maxMonthRange);
  const [reportType, setReportType] = useState<ReportType>(() => {
    const raw = searchParams.get('type');
    if (raw === 'personal' || raw === 'bazar') return raw;
    return 'full';
  });
  const [selectedPersonalMemberId, setSelectedPersonalMemberId] = useState<string>('');

  const [rawSnapshot, setRawSnapshot] = useState<HisabRawSnapshot | null>(null);
  const [loadError, setLoadError] = useState(false);

  // Export UI states (single lock prevents double-generation)
  const [busyAction, setBusyAction] = useState<ExportActionKind | null>(null);
  const [exportError, setExportError] = useState<{
    action: ExportActionKind;
    message: string;
  } | null>(null);
  const [whatsappFallbackText, setWhatsappFallbackText] = useState<string | null>(
    null
  );
  const [copiedSummary, setCopiedSummary] = useState(false);

  // Responsive preview scaling refs & measurements
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const previewInnerRef = useRef<HTMLDivElement | null>(null);
  const [previewScale, setPreviewScale] = useState(1);
  const [previewNaturalHeight, setPreviewNaturalHeight] = useState(860);

  // Offscreen unscaled capture refs (exact 794px width, never transformed)
  const pngCaptureRef = useRef<HTMLDivElement | null>(null);
  const pdfPageRefs = useRef<Array<HTMLDivElement | null>>([]);

  // Sync monthRange when mess or URL ?month changes
  useEffect(() => {
    if (!selectedMess) return;
    const paramMonth = searchParams.get('month');
    if (paramMonth && isValidMonthKey(paramMonth)) {
      const anchor = `${paramMonth}-${String(selectedMess.monthStartDay).padStart(2, '0')}`;
      const candidate = getMessMonthRange(anchor, selectedMess.monthStartDay);
      if (candidate.monthKey <= maxMonthRange.monthKey) {
        setMonthRange(candidate);
        return;
      }
    }
    setMonthRange(maxMonthRange);
  }, [selectedMess?.id, selectedMess?.monthStartDay, maxMonthRange, searchParams]);

  // Live Firestore subscription (exact same data stream as HisabTabView)
  useEffect(() => {
    if (!selectedMess) return;
    setLoadError(false);
    const cached = getCachedHisabSnapshot(selectedMess.id, monthRange);
    setRawSnapshot(cached);

    const unsubscribe = subscribeHisabMonthData({
      messId: selectedMess.id,
      monthRange,
      mealSettings: selectedMess.mealSettings,
      onData: (snap) => {
        setRawSnapshot(snap);
      },
      onError: () => {
        setLoadError(true);
      },
    });

    return () => {
      unsubscribe();
    };
  }, [selectedMess?.id, selectedMess?.mealSettings, monthRange]);

  const isActiveManager = Boolean(
    selectedMess &&
      selectedMess.myRole === 'manager' &&
      selectedMess.myStatus === 'active'
  );

  const myMember = useMemo(
    () => (user ? members.find((m) => m.uid === user.uid) ?? null : null),
    [members, user]
  );

  const monthRecord = monthsByKey.get(monthRange.monthKey) ?? null;
  const isClosedMonth = Boolean(
    monthRecord && monthRecord.status === 'closed' && monthRecord.snapshot
  );

  const liveHisab = useMemo(() => {
    if (!selectedMess || !rawSnapshot) return null;
    return computeHisab({
      members,
      monthRange,
      mealSettings: selectedMess.mealSettings,
      mealEntriesByKey: rawSnapshot.mealEntriesByKey,
      bazarUpToMonth: rawSnapshot.bazarUpToMonth,
      depositsUpToMonth: rawSnapshot.depositsUpToMonth,
      fixedCostsUpToMonth: rawSnapshot.fixedCostsUpToMonth,
      depositRequests: rawSnapshot.depositRequests,
      monthsByKey,
      planLeave,
    });
  }, [selectedMess, rawSnapshot, members, monthRange, monthsByKey, planLeave]);

  const frozenBundle = useMemo(() => {
    if (!isClosedMonth || !monthRecord?.snapshot) return null;
    return buildFrozenHisabView(monthRecord.snapshot, members, monthRange);
  }, [isClosedMonth, monthRecord, members, monthRange]);

  const hisab = frozenBundle ? frozenBundle.view : liveHisab;
  const settlementsByMemberId = frozenBundle?.settlementsByMemberId ?? null;

  // Enforce strict privacy for Personal Report:
  // Regular members ALWAYS view only themselves; active managers can pick any member.
  useEffect(() => {
    if (!hisab) return;
    if (!isActiveManager) {
      setSelectedPersonalMemberId(myMember?.id ?? '');
      return;
    }
    setSelectedPersonalMemberId((prev) => {
      if (prev && hisab.byMemberId.has(prev)) return prev;
      if (myMember && hisab.byMemberId.has(myMember.id)) return myMember.id;
      return hisab.members[0]?.memberId ?? '';
    });
  }, [hisab, isActiveManager, myMember]);

  const effectivePersonalMemberId = isActiveManager
    ? selectedPersonalMemberId
    : myMember?.id ?? '';

  const personalRow = useMemo(() => {
    if (!hisab || !effectivePersonalMemberId) return null;
    return hisab.byMemberId.get(effectivePersonalMemberId) ?? null;
  }, [hisab, effectivePersonalMemberId]);

  const bazarData = useMemo(() => {
    if (!rawSnapshot) return null;
    return buildBazarReportData(rawSnapshot.bazarUpToMonth, monthRange);
  }, [rawSnapshot, monthRange]);

  const memberNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      map.set(m.id, m.name);
      if (m.previousMemberId && !map.has(m.previousMemberId)) {
        map.set(m.previousMemberId, m.name);
      }
    }
    if (hisab) {
      for (const r of hisab.members) {
        if (!map.has(r.memberId)) map.set(r.memberId, r.member.name);
      }
    }
    return map;
  }, [members, hisab]);

  // Previous-month comparison (shared hook)
  const prevState = usePreviousMonthHisab({
    mess: selectedMess,
    monthRange,
    members,
    rawSnapshot,
    monthsByKey,
  });

  const comparison = useMemo(() => {
    if (!hisab) return null;
    return computeMonthComparison({
      currentHisab: hisab,
      previousHisab: prevState.prevHisab,
      prevMonthLabel: prevState.prevRange.label,
      prevIsClosed: prevState.prevIsClosed,
      myMemberId: myMember?.id ?? null,
      myPreviousMemberId: myMember?.previousMemberId ?? null,
      lang,
    });
  }, [
    hisab,
    prevState.prevHisab,
    prevState.prevRange.label,
    prevState.prevIsClosed,
    myMember?.id,
    myMember?.previousMemberId,
    lang,
  ]);

  // Paginated slices for multi-page A4 PDF export
  const fullPdfPages = useMemo(
    () => (hisab ? paginateMembersForPdf(hisab.members) : []),
    [hisab]
  );
  const bazarPdfPages = useMemo(
    () => (bazarData ? paginateBazarForPdf(bazarData.groups) : []),
    [bazarData]
  );

  // Measure preview container width + natural 794px report height for exact zero-scroll phone scaling
  useEffect(() => {
    const container = previewContainerRef.current;
    const inner = previewInnerRef.current;
    if (!container || !inner) return;

    const updateMetrics = () => {
      const availWidth = container.clientWidth;
      if (availWidth > 0) {
        setPreviewScale(Math.min(1, availWidth / REPORT_BASE_WIDTH));
      }
      const h = inner.scrollHeight;
      if (h > 0) {
        setPreviewNaturalHeight(h);
      }
    };

    updateMetrics();

    const ro = new ResizeObserver(updateMetrics);
    ro.observe(container);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [hisab, reportType, personalRow, bazarData, isClosedMonth]);

  // Build exact share summary text matching current report type
  const summaryText = useMemo(() => {
    if (!selectedMess || !hisab) return '';
    if (reportType === 'personal' && personalRow) {
      return formatPersonalReportTextSummary({
        messName: selectedMess.name,
        monthLabel: monthRange.label,
        row: personalRow,
        mealRate: hisab.mealRate,
        hasNoBazar: hisab.hasNoBazar,
        lang,
      });
    }
    if (reportType === 'bazar' && bazarData) {
      return formatBazarReportTextSummary({
        messName: selectedMess.name,
        monthLabel: monthRange.label,
        data: bazarData,
        lang,
      });
    }
    return formatFullReportTextSummary({
      messName: selectedMess.name,
      monthLabel: monthRange.label,
      hisab,
      lang,
    });
  }, [selectedMess, hisab, reportType, personalRow, bazarData, monthRange.label, lang]);

  const filenameSuffix = useMemo(() => {
    if (reportType === 'personal') return 'personal';
    if (reportType === 'bazar') return 'bazar';
    return undefined;
  }, [reportType]);

  const hasExportableContent = useMemo(() => {
    if (!hisab) return false;
    if (reportType === 'personal') return Boolean(personalRow);
    if (reportType === 'bazar') return Boolean(bazarData && bazarData.entryCount > 0);
    return !hisab.isEmptyMonth;
  }, [hisab, reportType, personalRow, bazarData]);

  const runExportAction = useCallback(
    async (action: ExportActionKind) => {
      if (!selectedMess || !hisab || busyAction) return;
      setBusyAction(action);
      setExportError(null);
      setWhatsappFallbackText(null);

      try {
        const pngName = sanitizeReportFilename({
          messName: selectedMess.name,
          monthKey: monthRange.monthKey,
          ext: 'png',
          suffix: filenameSuffix,
        });
        const pdfName = sanitizeReportFilename({
          messName: selectedMess.name,
          monthKey: monthRange.monthKey,
          ext: 'pdf',
          suffix: filenameSuffix,
        });

        if (action === 'png') {
          const el = pngCaptureRef.current;
          if (!el) throw new Error(bi(lang, 'রিপোর্ট লোড হয়নি।', 'Report is not ready.'));
          const blob = await captureElementToPngBlob(el, 2);
          triggerBlobDownload(blob, pngName);
          showToast(bi(lang, 'ছবি ডাউনলোড হয়েছে ✓', 'Image downloaded ✓'));
          return;
        }

        if (action === 'pdf') {
          const pageNodes = pdfPageRefs.current.filter(
            (n): n is HTMLDivElement => n !== null
          );
          const targets =
            pageNodes.length > 0
              ? pageNodes
              : pngCaptureRef.current
                ? [pngCaptureRef.current]
                : [];
          if (targets.length === 0) throw new Error(bi(lang, 'রিপোর্ট লোড হয়নি।', 'Report is not ready.'));
          const pdfBlob = await exportPagesToPdfBlob(targets);
          triggerBlobDownload(pdfBlob, pdfName);
          showToast(bi(lang, 'PDF ডাউনলোড হয়েছে ✓', 'PDF downloaded ✓'));
          return;
        }

        if (action === 'whatsapp') {
          const el = pngCaptureRef.current;
          if (!el) throw new Error(bi(lang, 'রিপোর্ট লোড হয়নি।', 'Report is not ready.'));
          const blob = await captureElementToPngBlob(el, 2);

          if (canWebSharePngFile()) {
            const file = new File([blob], pngName, { type: 'image/png' });
            try {
              await navigator.share({
                files: [file],
                title: bi(
                  lang,
                  `${selectedMess.name} — ${monthRange.label} হিসাব`,
                  `${selectedMess.name} — ${monthRange.label} Report`
                ),
                text: summaryText,
              });
              return;
            } catch (shareErr) {
              if (
                shareErr instanceof DOMException &&
                shareErr.name === 'AbortError'
              ) {
                return;
              }
              // Fall through to download + WhatsApp text handoff
            }
          }

          // Fallback for desktop / browsers without file share:
          // Download PNG + copy text + show deliberate WhatsApp open link (no auto-send, no window.open)
          triggerBlobDownload(blob, pngName);
          await copyTextToClipboard(summaryText);
          setWhatsappFallbackText(summaryText);
          showToast(
            bi(
              lang,
              'ছবি ডাউনলোড ও সারাংশ কপি হয়েছে ✓',
              'Image downloaded & summary copied ✓'
            )
          );
          return;
        }

        if (action === 'share') {
          const el = pngCaptureRef.current;
          if (el && canWebSharePngFile()) {
            const blob = await captureElementToPngBlob(el, 2);
            const file = new File([blob], pngName, { type: 'image/png' });
            try {
              await navigator.share({
                files: [file],
                title: bi(
                  lang,
                  `${selectedMess.name} — ${monthRange.label} হিসাব`,
                  `${selectedMess.name} — ${monthRange.label} Report`
                ),
                text: summaryText,
              });
              return;
            } catch (shareErr) {
              if (
                shareErr instanceof DOMException &&
                shareErr.name === 'AbortError'
              ) {
                return;
              }
            }
          } else if (canWebShareText()) {
            try {
              await navigator.share({
                title: bi(
                  lang,
                  `${selectedMess.name} — ${monthRange.label} হিসাব`,
                  `${selectedMess.name} — ${monthRange.label} Report`
                ),
                text: summaryText,
              });
              return;
            } catch (shareErr) {
              if (
                shareErr instanceof DOMException &&
                shareErr.name === 'AbortError'
              ) {
                return;
              }
            }
          }

          const copied = await copyTextToClipboard(summaryText);
          if (copied) {
            showToast(bi(lang, 'হিসাব কপি হয়েছে ✓', 'Summary copied ✓'));
          } else {
            setWhatsappFallbackText(summaryText);
            showToast(bi(lang, 'নিচে থেকে হিসাব কপি করুন', 'Copy the summary below'));
          }
        }
      } catch (err) {
        console.error(`Report export (${action}) failed:`, err);
        setExportError({
          action,
          message: bi(
            lang,
            'রিপোর্ট তৈরি করা যায়নি। আবার চেষ্টা করুন।',
            'Could not generate report. Please try again.'
          ),
        });
      } finally {
        setBusyAction(null);
      }
    },
    [selectedMess, hisab, busyAction, monthRange, filenameSuffix, summaryText, showToast, lang]
  );

  const handleCopyFallbackText = async () => {
    if (!whatsappFallbackText) return;
    const ok = await copyTextToClipboard(whatsappFallbackText);
    if (ok) {
      setCopiedSummary(true);
      showToast(bi(lang, 'হিসাব কপি হয়েছে ✓', 'Summary copied ✓'));
      setTimeout(() => setCopiedSummary(false), 2000);
    }
  };

  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="sticky top-[var(--env-bar-height)] lg:top-[calc(var(--env-bar-height)+64px)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-28 rounded-lg bg-[#EAF4EE] animate-pulse" />
        </header>
        <main className="max-w-[1280px] w-full mx-auto px-4 py-6 space-y-4">
          <div className="h-24 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
          <div className="h-72 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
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

  const canGoNext = monthRange.monthKey < maxMonthRange.monthKey;
  const isLoadingData = !isClosedMonth && (!rawSnapshot || !rawSnapshot.ready);
  const messQuery = `?mess=${encodeURIComponent(selectedMess.id)}&month=${encodeURIComponent(monthRange.monthKey)}`;

  const handleShiftMonth = (delta: number) => {
    if (delta > 0 && !canGoNext) return;
    setWhatsappFallbackText(null);
    setExportError(null);
    setMonthRange((prev) =>
      shiftMessMonth(prev.startDate, selectedMess.monthStartDay, delta)
    );
  };

  // Keep pdfPageRefs aligned with current page count
  pdfPageRefs.current = [];

  const scaledHeight = Math.max(220, Math.ceil(previewNaturalHeight * previewScale));

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col overflow-x-hidden">
      {/* Sticky Top Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:top-[calc(var(--env-bar-height)+64px)] z-30 h-16 bg-white border-b border-[#E3E9E4]">
        <div className="max-w-[1280px] h-full mx-auto px-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate(`/app/hisab${messQuery}`)}
              aria-label={t('common.back')}
              className="w-10 h-10 -ml-2 rounded-xl hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-[#14201A] leading-tight truncate">
                {t('more.report')}
              </h1>
              <p className="text-xs font-medium text-[#5B6B62] truncate">
                {selectedMess.name}
              </p>
            </div>
          </div>

          <span
            className={`shrink-0 inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
              isClosedMonth
                ? 'bg-[#063D27] text-white'
                : 'bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30'
            }`}
          >
            {isClosedMonth && <Lock className="w-3 h-3" />}
            <span>
              {isClosedMonth
                ? bi(lang, 'বন্ধ মাস', 'Closed month')
                : bi(lang, 'খোলা মাস', 'Open month')}
            </span>
          </span>
        </div>
      </header>
      <OfflineBanner />

      <main className="max-w-[1280px] w-full mx-auto px-4 py-5 pb-12 space-y-5">
        {/* 1. Month Switcher + Report Type Selector */}
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 space-y-3.5">
          {/* Month Picker */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => handleShiftMonth(-1)}
              aria-label={bi(lang, 'আগের মাস', 'Previous month')}
              className="w-11 h-11 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <div className="min-w-0 text-center">
              <div className="text-base sm:text-lg font-bold text-[#14201A] tabular-nums truncate">
                {monthRange.label}
              </div>
              <div className="text-xs font-medium text-[#5B6B62]">
                {isClosedMonth
                  ? bi(lang, 'বন্ধ হিসাবের স্থায়ী স্ন্যাপশট', 'Frozen closed-month snapshot')
                  : bi(lang, 'চলতি হিসাবের লাইভ রিপোর্ট', 'Live current-month report')}
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleShiftMonth(1)}
              disabled={!canGoNext}
              aria-label={bi(lang, 'পরের মাস', 'Next month')}
              className="w-11 h-11 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center shrink-0 transition-colors disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          {/* Report Type Tabs */}
          <div
            role="tablist"
            aria-label={bi(lang, 'রিপোর্টের ধরন', 'Report type')}
            className="grid grid-cols-3 gap-2 pt-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={reportType === 'full'}
              onClick={() => {
                setReportType('full');
                setWhatsappFallbackText(null);
                setExportError(null);
              }}
              className={`min-h-[48px] px-2.5 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                reportType === 'full'
                  ? 'bg-[#0B5D3B] text-white'
                  : 'bg-[#F7F8F5] text-[#5B6B62] hover:bg-[#EAF4EE] hover:text-[#14201A]'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" />
              <span className="truncate">{bi(lang, 'মাসের রিপোর্ট', 'Monthly report')}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={reportType === 'personal'}
              onClick={() => {
                setReportType('personal');
                setWhatsappFallbackText(null);
                setExportError(null);
              }}
              className={`min-h-[48px] px-2.5 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                reportType === 'personal'
                  ? 'bg-[#0B5D3B] text-white'
                  : 'bg-[#F7F8F5] text-[#5B6B62] hover:bg-[#EAF4EE] hover:text-[#14201A]'
              }`}
            >
              <User className="w-4 h-4 shrink-0" />
              <span className="truncate">{bi(lang, 'আমার রিপোর্ট', 'My report')}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={reportType === 'bazar'}
              onClick={() => {
                setReportType('bazar');
                setWhatsappFallbackText(null);
                setExportError(null);
              }}
              className={`min-h-[48px] px-2.5 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                reportType === 'bazar'
                  ? 'bg-[#0B5D3B] text-white'
                  : 'bg-[#F7F8F5] text-[#5B6B62] hover:bg-[#EAF4EE] hover:text-[#14201A]'
              }`}
            >
              <ShoppingBasket className="w-4 h-4 shrink-0" />
              <span className="truncate">{bi(lang, 'বাজার রিপোর্ট', 'Bazar report')}</span>
            </button>
          </div>

          {/* Manager Member Picker for Personal Report */}
          {reportType === 'personal' && isActiveManager && hisab && hisab.members.length > 0 && (
            <div className="pt-2 border-t border-[#E3E9E4] flex flex-col sm:flex-row sm:items-center gap-2">
              <label
                htmlFor="report-member-select"
                className="text-xs sm:text-sm font-bold text-[#14201A] shrink-0"
              >
                {bi(lang, 'সদস্য বেছে নিন:', 'Select member:')}
              </label>
              <select
                id="report-member-select"
                value={effectivePersonalMemberId}
                onChange={(e) => {
                  setSelectedPersonalMemberId(e.target.value);
                  setWhatsappFallbackText(null);
                }}
                className="flex-1 min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
              >
                {hisab.members.map((row) => (
                  <option key={row.memberId} value={row.memberId}>
                    {row.member.name}
                    {row.member.isOffline ? ` (${t('common.offline')})` : ''}
                    {row.member.status === 'left' ? ` (${t('common.left')})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
        </section>

        {/* Data Load Error */}
        {loadError && (
          <div
            role="alert"
            className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/25 p-4 flex items-start gap-2.5 text-sm font-semibold text-[#DC2626]"
          >
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <span>
              {bi(
                lang,
                'রিপোর্টের তথ্য লোড করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।',
                'Could not load report data. Please check your connection and try again.'
              )}
            </span>
          </div>
        )}

        {/* 2. Export & Share Action Row (Big 48px+ Tap Targets) */}
        {hisab && hasExportableContent && (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 space-y-3">
            {busyAction && (
              <div
                role="status"
                className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/20 px-4 py-2.5 flex items-center gap-2.5 text-sm font-bold text-[#0B5D3B]"
              >
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>{bi(lang, 'রিপোর্ট তৈরি হচ্ছে…', 'Generating report…')}</span>
              </div>
            )}

            {exportError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm text-[#DC2626]"
              >
                <div className="flex items-center gap-2 font-semibold">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{exportError.message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void runExportAction(exportError.action)}
                  className="min-h-[40px] px-3.5 rounded-lg bg-white border border-[#DC2626]/30 text-xs font-bold text-[#DC2626] inline-flex items-center gap-1.5 hover:bg-[#FEF2F2] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{t('common.retry')}</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {/* ছবি ডাউনলোড (PNG) */}
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void runExportAction('png')}
                className="min-h-[52px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-55 cursor-pointer"
              >
                {busyAction === 'png' ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <ImageIcon className="w-4 h-4 shrink-0" />
                )}
                <span>{bi(lang, 'ছবি ডাউনলোড', 'Download PNG')}</span>
              </button>

              {/* PDF ডাউনলোড */}
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void runExportAction('pdf')}
                className="min-h-[52px] px-3.5 rounded-xl bg-[#063D27] hover:bg-[#042A1B] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-55 cursor-pointer"
              >
                {busyAction === 'pdf' ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <FileDown className="w-4 h-4 shrink-0" />
                )}
                <span>{bi(lang, 'PDF ডাউনলোড', 'Download PDF')}</span>
              </button>

              {/* WhatsApp-এ পাঠান */}
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void runExportAction('whatsapp')}
                className="min-h-[52px] px-3.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-55 cursor-pointer"
              >
                {busyAction === 'whatsapp' ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <MessageCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{bi(lang, 'WhatsApp-এ পাঠান', 'Send on WhatsApp')}</span>
              </button>

              {/* শেয়ার করুন */}
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void runExportAction('share')}
                className="min-h-[52px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-55 cursor-pointer"
              >
                {busyAction === 'share' ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <Share2 className="w-4 h-4 shrink-0 text-[#0B5D3B]" />
                )}
                <span>{bi(lang, 'শেয়ার করুন', 'Share')}</span>
              </button>
            </div>

            {/* Deliberate WhatsApp Fallback Handoff Panel (desktop / browsers without Web Share files) */}
            {whatsappFallbackText && (
              <div className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/30 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#92400E] flex items-center gap-1.5">
                      <Download className="w-4 h-4 shrink-0" />
                      <span>
                        {bi(
                          lang,
                          'ছবি ডাউনলোড হয়েছে — এবার WhatsApp-এ পাঠান',
                          'Image downloaded — now send via WhatsApp'
                        )}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs font-medium text-[#B45309]">
                      {bi(
                        lang,
                        'নিচের বাটনে ট্যাপ করে WhatsApp খুলুন এবং চাইলে ডাউনলোড করা ছবিটি যোগ করে পাঠান।',
                        'Tap below to open WhatsApp and attach the downloaded image if desired.'
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setWhatsappFallbackText(null)}
                    aria-label={t('common.close')}
                    className="w-8 h-8 rounded-lg text-[#B45309] hover:bg-[#D97706]/15 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <pre className="rounded-xl bg-white border border-[#E3E9E4] p-3 text-xs font-medium text-[#14201A] whitespace-pre-wrap break-words font-sans leading-relaxed max-h-48 overflow-y-auto tabular-nums">
                  {whatsappFallbackText}
                </pre>

                <div className="flex flex-col sm:flex-row gap-2">
                  <a
                    href={buildWhatsAppUrl(whatsappFallbackText)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    <span>{bi(lang, 'WhatsApp খুলুন', 'Open WhatsApp')}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopyFallbackText()}
                    className="min-h-[48px] px-4 rounded-xl bg-white border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    {copiedSummary ? (
                      <Check className="w-4 h-4 text-[#0B5D3B]" />
                    ) : (
                      <Copy className="w-4 h-4 text-[#5B6B62]" />
                    )}
                    <span>
                      {copiedSummary
                        ? bi(lang, 'কপি হয়েছে', 'Copied')
                        : bi(lang, 'সারাংশ কপি করুন', 'Copy summary')}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {rawSnapshot && (
              <SpreadsheetExportPanel
                mess={selectedMess}
                monthRange={monthRange}
                isClosedMonth={isClosedMonth}
                hisab={hisab}
                rawSnapshot={rawSnapshot}
                members={members}
                isActiveManager={isActiveManager}
                ownMemberId={myMember?.id ?? null}
              />
            )}
          </section>
        )}

        {/* 3. Live Scaled Preview (exact export layout, zero horizontal scroll) */}
        <section className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-bold text-[#5B6B62] flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-[#0B5D3B]" />
              <span>{bi(lang, 'রিপোর্ট প্রিভিউ', 'Report preview')}</span>
            </h2>
            {reportType === 'full' && fullPdfPages.length > 1 && (
              <span className="text-xs font-semibold text-[#5B6B62] tabular-nums">
                {bi(lang, `PDF: ${fullPdfPages.length} পৃষ্ঠা`, `PDF: ${fullPdfPages.length} pages`)}
              </span>
            )}
            {reportType === 'bazar' && bazarPdfPages.length > 1 && (
              <span className="text-xs font-semibold text-[#5B6B62] tabular-nums">
                {bi(lang, `PDF: ${bazarPdfPages.length} পৃষ্ঠা`, `PDF: ${bazarPdfPages.length} pages`)}
              </span>
            )}
          </div>

          {isLoadingData && !hisab ? (
            <div className="rounded-2xl bg-white border border-[#E3E9E4] p-10 flex flex-col items-center justify-center gap-3 text-[#5B6B62]">
              <Loader2 className="w-6 h-6 animate-spin text-[#0B5D3B]" />
              <p className="text-sm font-medium">
                {bi(lang, 'হিসাব লোড হচ্ছে…', 'Loading Hisab…')}
              </p>
            </div>
          ) : !hisab || !hasExportableContent ? (
            <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-8 text-center space-y-2.5">
              <span className="w-12 h-12 mx-auto rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center">
                <FileText className="w-6 h-6" />
              </span>
              <h3 className="text-base font-bold text-[#14201A]">
                {reportType === 'bazar'
                  ? bi(lang, 'এই মাসে কোনো অনুমোদিত বাজার নেই।', 'No approved bazar entries this month.')
                  : reportType === 'personal'
                    ? bi(
                        lang,
                        'এই মাসে নির্বাচিত সদস্যের কোনো হিসাব নেই।',
                        'No Hisab data for the selected member this month.'
                      )
                    : bi(lang, 'এই মাসে কোনো হিসাব নেই।', 'No Hisab data for this month.')}
              </h3>
              <p className="text-xs sm:text-sm text-[#5B6B62] max-w-sm mx-auto">
                {bi(
                  lang,
                  'বাজার, জমা বা ফিক্সড খরচ যোগ হলে এখানে রিপোর্ট তৈরি ও শেয়ার করা যাবে।',
                  'Reports can be generated and shared once bazar, deposits, or fixed costs are added.'
                )}
              </p>
            </div>
          ) : (
            <div
              ref={previewContainerRef}
              className="w-full overflow-hidden rounded-2xl shadow-soft bg-white"
            >
              <div
                className="relative mx-auto"
                style={{
                  width: Math.round(REPORT_BASE_WIDTH * previewScale),
                  height: scaledHeight,
                }}
              >
                <div
                  ref={previewInnerRef}
                  className="origin-top-left"
                  style={{
                    width: REPORT_BASE_WIDTH,
                    transform: `scale(${previewScale})`,
                  }}
                >
                  {reportType === 'full' && (
                    <FullMonthReportPage
                      messName={selectedMess.name}
                      messArea={selectedMess.area}
                      monthRange={monthRange}
                      hisab={hisab}
                      isClosedMonth={isClosedMonth}
                      settlementsByMemberId={settlementsByMemberId}
                      generatedDateLabel={generatedDateLabel}
                      lang={lang}
                    />
                  )}

                  {reportType === 'personal' && personalRow && (
                    <PersonalReportPage
                      messName={selectedMess.name}
                      messArea={selectedMess.area}
                      monthRange={monthRange}
                      hisab={hisab}
                      row={personalRow}
                      isClosedMonth={isClosedMonth}
                      settlement={
                        settlementsByMemberId?.get(personalRow.memberId) ?? null
                      }
                      generatedDateLabel={generatedDateLabel}
                      lang={lang}
                    />
                  )}

                  {reportType === 'bazar' && bazarData && (
                    <BazarReportPage
                      messName={selectedMess.name}
                      messArea={selectedMess.area}
                      monthRange={monthRange}
                      isClosedMonth={isClosedMonth}
                      data={bazarData}
                      memberNameById={memberNameById}
                      generatedDateLabel={generatedDateLabel}
                      lang={lang}
                    />
                  )}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* 4. Previous-Month Comparison Card (hidden cleanly when previous month has no data) */}
        {comparison && (
          <MonthComparisonCard
            comparison={comparison}
            currentMonthLabel={monthRange.label}
            onOpenDetailed={() =>
              navigate(
                `/app/comparison?mess=${encodeURIComponent(
                  selectedMess.id
                )}&month=${encodeURIComponent(monthRange.monthKey)}`
              )
            }
          />
        )}
      </main>

      {/* Offscreen Unscaled 794px Capture Nodes (strictly hidden off-viewport; never scaled) */}
      {hisab && hasExportableContent && (
        <div
          aria-hidden="true"
          className="fixed left-[-99999px] top-0 pointer-events-none select-none"
        >
          {/* Single continuous node for crisp 2x PNG export */}
          <div ref={pngCaptureRef}>
            {reportType === 'full' && (
              <FullMonthReportPage
                messName={selectedMess.name}
                messArea={selectedMess.area}
                monthRange={monthRange}
                hisab={hisab}
                isClosedMonth={isClosedMonth}
                settlementsByMemberId={settlementsByMemberId}
                generatedDateLabel={generatedDateLabel}
                lang={lang}
              />
            )}
            {reportType === 'personal' && personalRow && (
              <PersonalReportPage
                messName={selectedMess.name}
                messArea={selectedMess.area}
                monthRange={monthRange}
                hisab={hisab}
                row={personalRow}
                isClosedMonth={isClosedMonth}
                settlement={
                  settlementsByMemberId?.get(personalRow.memberId) ?? null
                }
                generatedDateLabel={generatedDateLabel}
                lang={lang}
              />
            )}
            {reportType === 'bazar' && bazarData && (
              <BazarReportPage
                messName={selectedMess.name}
                messArea={selectedMess.area}
                monthRange={monthRange}
                isClosedMonth={isClosedMonth}
                data={bazarData}
                memberNameById={memberNameById}
                generatedDateLabel={generatedDateLabel}
                lang={lang}
              />
            )}
          </div>

          {/* Paginated A4 page nodes for multi-page PDF export with repeating headers */}
          {reportType === 'full' &&
            fullPdfPages.map((pageRows, idx) => (
              <div
                key={`pdf-full-${idx}`}
                ref={(el) => {
                  pdfPageRefs.current[idx] = el;
                }}
              >
                <FullMonthReportPage
                  messName={selectedMess.name}
                  messArea={selectedMess.area}
                  monthRange={monthRange}
                  hisab={hisab}
                  isClosedMonth={isClosedMonth}
                  settlementsByMemberId={settlementsByMemberId}
                  generatedDateLabel={generatedDateLabel}
                  membersSubset={pageRows}
                  isContinuationPage={idx > 0}
                  pageNumber={idx + 1}
                  totalPages={fullPdfPages.length}
                  lang={lang}
                />
              </div>
            ))}

          {reportType === 'personal' && personalRow && (
            <div
              ref={(el) => {
                pdfPageRefs.current[0] = el;
              }}
            >
              <PersonalReportPage
                messName={selectedMess.name}
                messArea={selectedMess.area}
                monthRange={monthRange}
                hisab={hisab}
                row={personalRow}
                isClosedMonth={isClosedMonth}
                settlement={
                  settlementsByMemberId?.get(personalRow.memberId) ?? null
                }
                generatedDateLabel={generatedDateLabel}
                lang={lang}
              />
            </div>
          )}

          {reportType === 'bazar' &&
            bazarData &&
            bazarPdfPages.map((pageRows, idx) => (
              <div
                key={`pdf-bazar-${idx}`}
                ref={(el) => {
                  pdfPageRefs.current[idx] = el;
                }}
              >
                <BazarReportPage
                  messName={selectedMess.name}
                  messArea={selectedMess.area}
                  monthRange={monthRange}
                  isClosedMonth={isClosedMonth}
                  data={bazarData}
                  memberNameById={memberNameById}
                  generatedDateLabel={generatedDateLabel}
                  rowsSubset={pageRows}
                  isContinuationPage={idx > 0}
                  pageNumber={idx + 1}
                  totalPages={bazarPdfPages.length}
                  lang={lang}
                />
              </div>
            ))}
        </div>
      )}
    </div>
  );
};
