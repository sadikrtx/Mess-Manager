import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Sheet,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import type { MessMonthRange } from '../lib/dateUtils';
import type { HisabComputationResult } from '../lib/hisabEngine';
import type { HisabRawSnapshot } from '../lib/hisabService';
import type { MessMember, MessWithRole } from '../lib/messService';
import {
  buildCsvBlob,
  buildSpreadsheetWorkbookData,
  buildXlsxBlob,
  type ExportLanguage,
  type ExportScope,
} from '../lib/spreadsheetExportEngine';
import { triggerBlobDownload } from '../lib/reportExporter';
import {
  exportWorkbookToNewGoogleSheet,
  SheetsNotConnectedError,
} from '../lib/googleSheetsClient';

interface SpreadsheetExportPanelProps {
  mess: MessWithRole;
  monthRange: MessMonthRange;
  isClosedMonth: boolean;
  hisab: HisabComputationResult;
  rawSnapshot: HisabRawSnapshot;
  members: ReadonlyArray<MessMember>;
  isActiveManager: boolean;
  ownMemberId: string | null;
  compact?: boolean;
}

type BusyKind = 'csv' | 'xlsx' | 'sheets' | null;

export const SpreadsheetExportPanel: React.FC<SpreadsheetExportPanelProps> = ({
  mess,
  monthRange,
  isClosedMonth,
  hisab,
  rawSnapshot,
  members,
  isActiveManager,
  ownMemberId,
  compact = false,
}) => {
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();

  const [headerLang, setHeaderLang] = useState<ExportLanguage>(lang);
  const [scope, setScope] = useState<ExportScope>(isActiveManager ? 'full' : 'own');
  const [busy, setBusy] = useState<BusyKind>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sheetResult, setSheetResult] = useState<{ url: string; title: string } | null>(null);

  // Security enforcement in UI layer: regular members are always locked to 'own'.
  const effectiveScope: ExportScope = isActiveManager ? scope : 'own';
  const canExportOwn = Boolean(ownMemberId);
  const exportDisabled = !isActiveManager && !canExportOwn;

  const workbookData = useMemo(() => {
    return buildSpreadsheetWorkbookData({
      messName: mess.name,
      monthRange,
      isClosedMonth,
      hisab,
      mealSettings: mess.mealSettings,
      members,
      mealEntriesByKey: rawSnapshot.mealEntriesByKey,
      bazarUpToMonth: rawSnapshot.bazarUpToMonth,
      depositsUpToMonth: rawSnapshot.depositsUpToMonth,
      fixedCostsUpToMonth: rawSnapshot.fixedCostsUpToMonth,
      lang: headerLang,
      scope: effectiveScope,
      ownMemberId,
    });
  }, [
    mess.name,
    mess.mealSettings,
    monthRange,
    isClosedMonth,
    hisab,
    members,
    rawSnapshot,
    headerLang,
    effectiveScope,
    ownMemberId,
  ]);

  const handleCsvExport = () => {
    if (busy || exportDisabled) return;
    setErrorMsg(null);
    setBusy('csv');
    try {
      const blob = buildCsvBlob(workbookData);
      triggerBlobDownload(blob, `${workbookData.filenameBase}.csv`);
      showToast(bi('CSV ফাইল ডাউনলোড হয়েছে ✓', 'CSV file downloaded ✓'));
    } catch {
      setErrorMsg(
        bi('CSV ফাইল তৈরি করা যায়নি। আবার চেষ্টা করুন।', 'Could not create CSV file. Please try again.')
      );
    } finally {
      setBusy(null);
    }
  };

  const handleXlsxExport = () => {
    if (busy || exportDisabled) return;
    setErrorMsg(null);
    setBusy('xlsx');
    try {
      const blob = buildXlsxBlob(workbookData);
      triggerBlobDownload(blob, `${workbookData.filenameBase}.xlsx`);
      showToast(bi('Excel (.xlsx) ডাউনলোড হয়েছে ✓', 'Excel (.xlsx) downloaded ✓'));
    } catch {
      setErrorMsg(
        bi('Excel ফাইল তৈরি করা যায়নি। আবার চেষ্টা করুন।', 'Could not create Excel file. Please try again.')
      );
    } finally {
      setBusy(null);
    }
  };

  const handleGoogleSheetsExport = async () => {
    if (busy || exportDisabled) return;
    setErrorMsg(null);
    setSheetResult(null);
    setBusy('sheets');
    try {
      const res = await exportWorkbookToNewGoogleSheet(workbookData);
      setSheetResult({ url: res.spreadsheetUrl, title: workbookData.title });
      showToast(bi('নতুন Google Sheet তৈরি হয়েছে ✓', 'New Google Sheet created ✓'));
    } catch (err) {
      if (err instanceof SheetsNotConnectedError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          err instanceof Error && err.message
            ? err.message
            : bi(
                'Google Sheets এ এক্সপোর্ট করা যায়নি। CSV বা Excel ডাউনলোড করুন।',
                'Could not export to Google Sheets. Try CSV or Excel download.'
              )
        );
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className={
        compact
          ? 'rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 space-y-3'
          : 'pt-3 border-t border-[#E3E9E4] space-y-3'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <FileSpreadsheet className="w-4 h-4 text-[#0B5D3B] shrink-0" />
          <h3 className="text-sm font-bold text-[#14201A]">
            {bi('CSV / Excel ও Google Sheets এক্সপোর্ট', 'CSV / Excel & Google Sheets export')}
          </h3>
        </div>

        <span className="text-[11px] font-semibold text-[#5B6B62]">
          {effectiveScope === 'own'
            ? bi('শুধু আপনার সারাংশ', 'Your summary only')
            : bi('পুরো মেস (ম্যানেজার)', 'Full mess (manager)')}
        </span>
      </div>

      {/* Controls: Header Language + Scope (manager only) */}
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label={bi('হেডার ভাষা', 'Header language')}
          className="inline-flex rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-0.5"
        >
          <button
            type="button"
            onClick={() => setHeaderLang('bn')}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              headerLang === 'bn'
                ? 'bg-[#0B5D3B] text-white'
                : 'text-[#5B6B62] hover:text-[#14201A]'
            }`}
          >
            {bi('বাংলা হেডার', 'Bangla headers')}
          </button>
          <button
            type="button"
            onClick={() => setHeaderLang('en')}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              headerLang === 'en'
                ? 'bg-[#0B5D3B] text-white'
                : 'text-[#5B6B62] hover:text-[#14201A]'
            }`}
          >
            {bi('English হেডার', 'English headers')}
          </button>
        </div>

        {isActiveManager && (
          <div
            role="group"
            aria-label={bi('এক্সপোর্ট পরিসর', 'Export scope')}
            className="inline-flex rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-0.5"
          >
            <button
              type="button"
              onClick={() => setScope('full')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                scope === 'full'
                  ? 'bg-[#063D27] text-white'
                  : 'text-[#5B6B62] hover:text-[#14201A]'
              }`}
            >
              {bi('পুরো মেস', 'Full mess')}
            </button>
            <button
              type="button"
              onClick={() => setScope('own')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                scope === 'own'
                  ? 'bg-[#063D27] text-white'
                  : 'text-[#5B6B62] hover:text-[#14201A]'
              }`}
            >
              {bi('আমার হিসাব', 'My summary')}
            </button>
          </div>
        )}
      </div>

      {/* Action Buttons */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          disabled={Boolean(busy) || exportDisabled}
          onClick={handleCsvExport}
          className="min-h-[46px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] hover:bg-[#EAF4EE] hover:border-[#0B5D3B]/40 text-[#14201A] font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
        >
          {busy === 'csv' ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#0B5D3B] shrink-0" />
          ) : (
            <FileSpreadsheet className="w-4 h-4 text-[#0B5D3B] shrink-0" />
          )}
          <span>{bi('CSV ডাউনলোড', 'Download CSV')}</span>
        </button>

        <button
          type="button"
          disabled={Boolean(busy) || exportDisabled}
          onClick={handleXlsxExport}
          className="min-h-[46px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
        >
          {busy === 'xlsx' ? (
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          ) : (
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
          )}
          <span>{bi('Excel (.xlsx)', 'Excel (.xlsx)')}</span>
        </button>

        <button
          type="button"
          disabled={Boolean(busy) || exportDisabled}
          onClick={() => void handleGoogleSheetsExport()}
          className="min-h-[46px] px-3.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
        >
          {busy === 'sheets' ? (
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          ) : (
            <Sheet className="w-4 h-4 shrink-0" />
          )}
          <span>{bi('Google Sheets এ এক্সপোর্ট', 'Export to Google Sheets')}</span>
        </button>
      </div>

      {/* Honest one-way sync disclosure */}
      <p className="text-[11px] font-medium text-[#5B6B62]">
        {bi(
          'শুধু একমুখী (one-way) এক্সপোর্ট — Google Sheet এ এডিট করলে অ্যাপের হিসাব বদলাবে না। দ্বিমুখী সিঙ্ক ডেটা সুরক্ষার কারণে বন্ধ রাখা হয়েছে।',
          'One-way export only — editing the Google Sheet never changes app Hisab. Two-way sync is intentionally disabled for data safety.'
        )}
      </p>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/30 px-3.5 py-2.5 text-xs font-medium text-[#92400E] flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
          <span>{errorMsg}</span>
        </div>
      )}

      {sheetResult && (
        <div className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/25 px-3.5 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#063D27] min-w-0">
            <CheckCircle2 className="w-4 h-4 text-[#0B5D3B] shrink-0" />
            <span className="truncate">{bi('Google Sheet তৈরি হয়েছে!', 'Google Sheet created!')}</span>
          </div>
          <a
            href={sheetResult.url}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[38px] px-3 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
          >
            <span>{bi('Sheet খুলুন', 'Open Sheet')}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      )}
    </div>
  );
};
