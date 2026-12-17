import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Loader2,
  MessageCircle,
  RotateCcw,
  Share2,
  X,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { formatTaka } from '../lib/bazarEngine';
import { formatDisplayDate, formatMonthYearLabel } from '../lib/dateUtils';
import {
  buildWhatsAppUrl,
  canWebSharePngFile,
  captureElementToPngBlob,
  copyTextToClipboard,
  exportPagesToPdfBlob,
  triggerBlobDownload,
} from '../lib/reportExporter';
import {
  canUndoExitSettlement,
  formatExitSettlementWhatsAppText,
  type ExitSettlementRecord,
} from '../lib/exitSettlementEngine';
import { signOffExitSettlement } from '../lib/exitSettlementService';

interface Props {
  settlement: ExitSettlementRecord;
  messName: string;
  isManager: boolean;
  isSelf: boolean;
  viewerUid: string;
  onClose: () => void;
  onRequestUndo?: () => void;
}

export const SettlementSlipModal: React.FC<Props> = ({
  settlement: s,
  messName,
  isManager,
  isSelf,
  viewerUid,
  onClose,
  onRequestUndo,
}) => {
  const { lang: language, bi } = usePreferences();
  const isEn = language === 'en';
  const { showToast } = useToast();

  const slipCaptureRef = useRef<HTMLDivElement | null>(null);
  const [exporting, setExporting] = useState<'png' | 'pdf' | 'share' | null>(null);
  const [signingOff, setSigningOff] = useState(false);

  const undoState = canUndoExitSettlement(s);
  const monthLabel = formatMonthYearLabel(s.monthKey, language);
  const waText = formatExitSettlementWhatsAppText({
    settlement: s,
    messName,
    lang: language,
  });
  const waUrl = buildWhatsAppUrl(waText);

  const fileSlug = `${messName.replace(/\s+/g, '_')}_${s.memberName.replace(/\s+/g, '_')}_${s.leaveDate}`;

  const handleDownloadPng = async () => {
    if (!slipCaptureRef.current) return;
    setExporting('png');
    try {
      const blob = await captureElementToPngBlob(slipCaptureRef.current, 2);
      triggerBlobDownload(blob, `${fileSlug}_exit_slip.png`);
      showToast(bi('স্লিপ PNG ডাউনলোড হয়েছে ✓', 'Slip PNG downloaded ✓'));
    } catch {
      showToast(bi('PNG তৈরি করা যায়নি', 'Could not generate PNG'));
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadPdf = async () => {
    if (!slipCaptureRef.current) return;
    setExporting('pdf');
    try {
      const blob = await exportPagesToPdfBlob([slipCaptureRef.current]);
      triggerBlobDownload(blob, `${fileSlug}_exit_slip.pdf`);
      showToast(bi('স্লিপ PDF ডাউনলোড হয়েছে ✓', 'Slip PDF downloaded ✓'));
    } catch {
      showToast(bi('PDF তৈরি করা যায়নি', 'Could not generate PDF'));
    } finally {
      setExporting(null);
    }
  };

  const handleSharePng = async () => {
    if (!slipCaptureRef.current) return;
    setExporting('share');
    try {
      const blob = await captureElementToPngBlob(slipCaptureRef.current, 2);
      const file = new File([blob], `${fileSlug}_exit_slip.png`, { type: 'image/png' });
      if (canWebSharePngFile() && navigator.share) {
        await navigator.share({
          title: `${messName} — ${s.memberName}`,
          text: waText,
          files: [file],
        });
      } else {
        await copyTextToClipboard(waText);
        showToast(bi('হিসাবের টেক্সট কপি হয়েছে ✓', 'Settlement text copied ✓'));
      }
    } catch {
      await copyTextToClipboard(waText);
      showToast(bi('হিসাবের টেক্সট কপি হয়েছে ✓', 'Settlement text copied ✓'));
    } finally {
      setExporting(null);
    }
  };

  const handleCopyText = async () => {
    const ok = await copyTextToClipboard(waText);
    showToast(
      ok
        ? bi('টেক্সট কপি হয়েছে ✓', 'Text copied ✓')
        : bi('কপি করা যায়নি', 'Could not copy')
    );
  };

  const handleMemberSignOff = async () => {
    setSigningOff(true);
    try {
      await signOffExitSettlement({
        messId: s.messId,
        settlementId: s.id,
        memberUid: viewerUid,
      });
      showToast(bi('হিসাব নিশ্চিত করা হয়েছে ✓', 'Settlement confirmed ✓'));
    } catch {
      showToast(bi('নিশ্চিত করা যায়নি', 'Could not confirm'));
    } finally {
      setSigningOff(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-lg rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#141A16] border border-[#E3E9E4] dark:border-[#243028] shadow-xl max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[#E3E9E4] dark:border-[#243028]">
          <div>
            <h3 className="text-base font-bold text-[#14201A] dark:text-white">
              {bi('মেস ছাড়ার হিসাব স্লিপ', 'Exit Settlement Slip')}
            </h3>
            <p className="text-xs text-[#5B6B62] dark:text-slate-400">
              {s.memberName} · {formatDisplayDate(s.leaveDate)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5B6B62] hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="p-4 overflow-y-auto space-y-3">
          {s.status === 'undone' && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-900 dark:text-amber-200">
              <div className="font-bold">
                {bi('এই প্রস্থান হিসাব বাতিল (Undone) করা হয়েছে', 'This exit settlement was undone')}
              </div>
              {s.undoneReason && (
                <div className="mt-1">
                  {bi('কারণ:', 'Reason:')} {s.undoneReason}
                </div>
              )}
            </div>
          )}

          {/* Slip breakdown card */}
          <div className="rounded-2xl border border-[#E3E9E4] dark:border-[#29362E] bg-[#F7F8F5] dark:bg-[#1B241E] p-3.5 space-y-2.5 text-xs">
            <div className="flex items-center justify-between border-b border-[#E3E9E4] dark:border-[#29362E] pb-2">
              <div>
                <div className="font-bold text-sm text-[#0B5D3B] dark:text-emerald-300">
                  {messName}
                </div>
                <div className="text-[11px] text-[#5B6B62] dark:text-slate-400">
                  {monthLabel} · {bi('উপস্থিতি', 'Present')} {s.daysPresent}/{s.monthTotalDays}{' '}
                  {bi('দিন', 'days')}
                </div>
              </div>
              <div className="text-right text-[11px] text-[#5B6B62] dark:text-slate-400">
                <div>{formatDisplayDate(s.joinDate)}</div>
                <div>→ {formatDisplayDate(s.leaveDate)}</div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-[#5B6B62] dark:text-slate-300">
                  {bi(
                    `মিল (${s.mealsUpToLeave} × ৳${s.mealRateUpToToday.toFixed(2)} আজ পর্যন্ত rate)`,
                    `Meals (${s.mealsUpToLeave} × ৳${s.mealRateUpToToday.toFixed(2)} today's rate)`
                  )}
                </span>
                <span className="font-semibold text-[#14201A] dark:text-white tabular-nums">
                  {formatTaka(s.mealCost)}
                </span>
              </div>

              <div className="flex justify-between gap-2">
                <span className="text-[#5B6B62] dark:text-slate-300">
                  {bi('ফিক্সড খরচ', 'Fixed cost share')}
                </span>
                <span className="font-semibold text-[#14201A] dark:text-white tabular-nums">
                  {formatTaka(s.fixedShare)}
                </span>
              </div>
              {s.fixedProRataNote && (
                <div className="text-[11px] text-[#5B6B62] dark:text-slate-400 pl-2">
                  • {s.fixedProRataNote}
                </div>
              )}

              <div className="flex justify-between gap-2">
                <span className="text-[#5B6B62] dark:text-slate-300">
                  {bi('জরিমানা', 'Fines')}
                </span>
                <span className="font-semibold text-[#14201A] dark:text-white tabular-nums">
                  {formatTaka(s.finesTotal)}
                </span>
              </div>

              <div className="border-t border-dashed border-[#D3DCD5] dark:border-[#2C3A31] my-1.5 pt-1.5 space-y-1">
                <div className="flex justify-between gap-2">
                  <span className="text-[#5B6B62] dark:text-slate-300">
                    {bi('মাসিক জমা', 'Deposits')}
                  </span>
                  <span className="font-semibold text-[#0B5D3B] dark:text-emerald-300 tabular-nums">
                    +{formatTaka(s.depositsTotal)}
                  </span>
                </div>
                {(s.ownBazarTotal > 0 || s.ownFixedPaidTotal > 0) && (
                  <div className="flex justify-between gap-2">
                    <span className="text-[#5B6B62] dark:text-slate-300">
                      {bi('নিজ পকেটে বাজার/ফিক্সড', 'Own pocket bazar/fixed')}
                    </span>
                    <span className="font-semibold text-[#0B5D3B] dark:text-emerald-300 tabular-nums">
                      +{formatTaka(s.ownBazarTotal + s.ownFixedPaidTotal)}
                    </span>
                  </div>
                )}
                {s.carryForward !== 0 && (
                  <div className="flex justify-between gap-2">
                    <span className="text-[#5B6B62] dark:text-slate-300">
                      {bi('পূর্বের মাসের জের', 'Carry-forward')}
                    </span>
                    <span className="font-semibold text-[#14201A] dark:text-white tabular-nums">
                      {s.carryForward >= 0 ? '+' : '-'}
                      {formatTaka(Math.abs(s.carryForward))}
                    </span>
                  </div>
                )}

                <div className="flex justify-between gap-2 pt-1 font-semibold">
                  <span className="text-[#14201A] dark:text-white">
                    {bi('মাসিক হিসাবের নিট', 'Monthly Hisab net')}
                  </span>
                  <span
                    className={`tabular-nums ${
                      s.monthlyNetBalance >= 0
                        ? 'text-[#0B5D3B] dark:text-emerald-300'
                        : 'text-[#F97316]'
                    }`}
                  >
                    {s.monthlyNetBalance >= 0 ? bi('পাবে', 'Gets') : bi('দিবে', 'Owes')}{' '}
                    {formatTaka(Math.abs(s.monthlyNetBalance))}
                  </span>
                </div>
              </div>

              <div className="border-t border-dashed border-[#D3DCD5] dark:border-[#2C3A31] pt-1.5 flex justify-between gap-2">
                <span className="text-[#5B6B62] dark:text-slate-300">
                  {bi('অগ্রিম জামানত ফেরত (হিসাবের বাইরে)', 'Advance refund (outside Hisab)')}
                </span>
                <span className="font-semibold text-[#0B5D3B] dark:text-emerald-300 tabular-nums">
                  +{formatTaka(s.advanceRefundDue)}
                </span>
              </div>
            </div>

            {/* Final single net line */}
            <div
              className={`rounded-xl p-3 flex items-center justify-between gap-2 ${
                s.finalNetAmount >= 0
                  ? 'bg-[#0B5D3B] text-white'
                  : 'bg-[#F97316] text-white'
              }`}
            >
              <span className="text-xs font-semibold">
                {s.finalNetAmount >= 0
                  ? bi('চূড়ান্ত নিট: ফেরত পাবে', 'Final net: Refund due')
                  : bi('চূড়ান্ত নিট: দিতে হবে', 'Final net: Member owes')}
              </span>
              <span className="text-lg font-bold tabular-nums">
                {formatTaka(Math.abs(s.finalNetAmount))}
              </span>
            </div>
          </div>

          {/* Member optional sign-off */}
          {s.status === 'confirmed' && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E3E9E4] dark:border-[#29362E] px-3 py-2 text-xs">
              {s.memberConfirmed ? (
                <div className="flex items-center gap-1.5 text-[#0B5D3B] dark:text-emerald-300 font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  {bi('সদস্য নিশ্চিত করেছেন', 'Confirmed by member')}
                </div>
              ) : isSelf ? (
                <button
                  type="button"
                  onClick={handleMemberSignOff}
                  disabled={signingOff}
                  className="min-h-[44px] w-full rounded-xl bg-[#0B5D3B]/10 hover:bg-[#0B5D3B]/20 text-[#0B5D3B] dark:text-emerald-300 font-semibold flex items-center justify-center gap-1.5"
                >
                  {signingOff ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  {bi('সদস্য নিশ্চিত করেছেন (ঐচ্ছিক)', 'Confirm settlement (optional)')}
                </button>
              ) : (
                <span className="text-[#5B6B62] dark:text-slate-400">
                  {bi('সদস্যের নিশ্চিতকরণ এখনও বাকি (ঐচ্ছিক)', 'Member acknowledgement pending (optional)')}
                </span>
              )}
            </div>
          )}

          {isManager && s.toLetDraftId && s.status === 'confirmed' && (
            <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-xs text-[#0B5D3B] dark:text-emerald-300">
              {bi(
                'খালি সিটের To-let খসড়া (Draft) তৈরি হয়েছে — এটি স্বয়ংক্রিয়ভাবে প্রকাশিত হয়নি।',
                'A draft To-let seat card was created (not auto-published).'
              )}
            </div>
          )}

          {/* Export & Share actions */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={exporting !== null}
              className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-white dark:bg-[#1B241E] text-xs font-semibold text-[#14201A] dark:text-white"
            >
              {exporting === 'png' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4 text-[#0B5D3B]" />
              )}
              {bi('PNG ডাউনলোড', 'Download PNG')}
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={exporting !== null}
              className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-white dark:bg-[#1B241E] text-xs font-semibold text-[#14201A] dark:text-white"
            >
              {exporting === 'pdf' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4 text-[#F97316]" />
              )}
              {bi('PDF ডাউনলোড', 'Download PDF')}
            </button>

            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-semibold"
            >
              <MessageCircle className="w-4 h-4" />
              {bi('WhatsApp-এ পাঠান', 'Send on WhatsApp')}
            </a>

            <button
              type="button"
              onClick={handleSharePng}
              disabled={exporting !== null}
              className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl border border-[#E3E9E4] dark:border-[#29362E] bg-white dark:bg-[#1B241E] text-xs font-semibold text-[#14201A] dark:text-white"
            >
              {exporting === 'share' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Share2 className="w-4 h-4 text-[#0B5D3B]" />
              )}
              {bi('শেয়ার', 'Share')}
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopyText}
            className="min-h-[44px] w-full flex items-center justify-center gap-1.5 rounded-xl border border-[#E3E9E4] dark:border-[#29362E] text-xs font-semibold text-[#5B6B62] dark:text-slate-300"
          >
            <Copy className="w-4 h-4" />
            {bi('স্লিপ টেক্সট কপি করুন', 'Copy slip text')}
          </button>

          {isManager && undoState.allowed && onRequestUndo && (
            <button
              type="button"
              onClick={onRequestUndo}
              className="min-h-[44px] w-full flex items-center justify-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 text-xs font-semibold text-amber-900 dark:text-amber-200"
            >
              <RotateCcw className="w-4 h-4" />
              {bi(
                `প্রস্থান বাতিল করুন (${undoState.daysLeft} দিন বাকি)`,
                `Undo exit (${undoState.daysLeft}d left)`
              )}
            </button>
          )}
        </div>
      </div>

      {/* Off-screen fixed-width capture template for crisp PNG & A4 PDF */}
      <div
        aria-hidden="true"
        style={{ position: 'fixed', left: '-99999px', top: 0, width: '680px' }}
      >
        <div
          ref={slipCaptureRef}
          style={{
            width: '680px',
            backgroundColor: '#FFFFFF',
            color: '#14201A',
            fontFamily: '"Hind Siliguri", "Inter", sans-serif',
            padding: '28px',
            borderRadius: '16px',
            border: '1px solid #E3E9E4',
          }}
        >
          <div
            style={{
              backgroundColor: '#0B5D3B',
              color: '#FFFFFF',
              padding: '18px 20px',
              borderRadius: '12px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <div>
              <div style={{ fontSize: '20px', fontWeight: 700 }}>{messName}</div>
              <div style={{ fontSize: '13px', opacity: 0.9 }}>
                {bi('সদস্য মেস ছাড়ার চূড়ান্ত হিসাব স্লিপ', 'Member Exit Settlement Slip')}
              </div>
            </div>
            <div style={{ textAlign: 'right', fontSize: '12px' }}>
              <div>{monthLabel}</div>
              <div>
                {formatDisplayDate(s.joinDate)} → {formatDisplayDate(s.leaveDate)}
              </div>
            </div>
          </div>

          <div
            style={{
              marginTop: '16px',
              padding: '14px 16px',
              backgroundColor: '#F7F8F5',
              borderRadius: '12px',
              border: '1px solid #E3E9E4',
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '14px',
            }}
          >
            <div>
              <strong>{bi('সদস্য:', 'Member:')}</strong> {s.memberName}
            </div>
            <div>
              <strong>{bi('উপস্থিতি:', 'Present:')}</strong> {s.daysPresent}/{s.monthTotalDays}{' '}
              {bi('দিন', 'days')}
            </div>
          </div>

          <table style={{ width: '100%', marginTop: '16px', borderCollapse: 'collapse', fontSize: '14px' }}>
            <tbody>
              <tr style={{ borderBottom: '1px solid #E3E9E4' }}>
                <td style={{ padding: '10px 4px', color: '#5B6B62' }}>
                  {bi(
                    `মিল (${s.mealsUpToLeave} × ৳${s.mealRateUpToToday.toFixed(2)} আজ পর্যন্ত রেট)`,
                    `Meals (${s.mealsUpToLeave} × ৳${s.mealRateUpToToday.toFixed(2)} today's rate)`
                  )}
                </td>
                <td style={{ padding: '10px 4px', textAlign: 'right', fontWeight: 600 }}>
                  {formatTaka(s.mealCost)}
                </td>
              </tr>
              <tr style={{ borderBottom: '1px solid #E3E9E4' }}>
                <td style={{ padding: '10px 4px', color: '#5B6B62' }}>
                  {bi('ফিক্সড খরচ', 'Fixed cost share')}
                </td>
                <td style={{ padding: '10px 4px', textAlign: 'right', fontWeight: 600 }}>
                  {formatTaka(s.fixedShare)}
                </td>
              </tr>
              <tr style={{ borderBottom: '1px solid #E3E9E4' }}>
                <td style={{ padding: '10px 4px', color: '#5B6B62' }}>
                  {bi('জরিমানা', 'Fines')}
                </td>
                <td style={{ padding: '10px 4px', textAlign: 'right', fontWeight: 600 }}>
                  {formatTaka(s.finesTotal)}
                </td>
              </tr>
              <tr style={{ borderBottom: '1px solid #E3E9E4' }}>
                <td style={{ padding: '10px 4px', color: '#5B6B62' }}>
                  {bi('মাসিক জমা + নিজ পকেট খরচ', 'Deposits + own pocket credit')}
                </td>
                <td style={{ padding: '10px 4px', textAlign: 'right', fontWeight: 600, color: '#0B5D3B' }}>
                  +{formatTaka(s.depositsTotal + s.ownBazarTotal + s.ownFixedPaidTotal)}
                </td>
              </tr>
              {s.carryForward !== 0 && (
                <tr style={{ borderBottom: '1px solid #E3E9E4' }}>
                  <td style={{ padding: '10px 4px', color: '#5B6B62' }}>
                    {bi('পূর্বের মাসের জের', 'Carry-forward')}
                  </td>
                  <td style={{ padding: '10px 4px', textAlign: 'right', fontWeight: 600 }}>
                    {s.carryForward >= 0 ? '+' : '-'}
                    {formatTaka(Math.abs(s.carryForward))}
                  </td>
                </tr>
              )}
              <tr style={{ borderBottom: '1px solid #E3E9E4' }}>
                <td style={{ padding: '10px 4px', fontWeight: 700 }}>
                  {bi('মাসিক হিসাব নিট', 'Monthly Hisab net')}
                </td>
                <td style={{ padding: '10px 4px', textAlign: 'right', fontWeight: 700 }}>
                  {s.monthlyNetBalance >= 0 ? bi('পাবে', 'Gets') : bi('দিবে', 'Owes')}{' '}
                  {formatTaka(Math.abs(s.monthlyNetBalance))}
                </td>
              </tr>
              <tr>
                <td style={{ padding: '10px 4px', color: '#5B6B62' }}>
                  {bi('অগ্রিম জামানত ফেরত (হিসাবের বাইরে)', 'Advance refund (outside Hisab)')}
                </td>
                <td style={{ padding: '10px 4px', textAlign: 'right', fontWeight: 600, color: '#0B5D3B' }}>
                  +{formatTaka(s.advanceRefundDue)}
                </td>
              </tr>
            </tbody>
          </table>

          <div
            style={{
              marginTop: '16px',
              padding: '16px 20px',
              borderRadius: '12px',
              backgroundColor: s.finalNetAmount >= 0 ? '#063D27' : '#F97316',
              color: '#FFFFFF',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '18px',
              fontWeight: 700,
            }}
          >
            <span>
              {s.finalNetAmount >= 0
                ? bi('চূড়ান্ত নিট: ফেরত পাবে', 'Final net: Refund due')
                : bi('চূড়ান্ত নিট: দিতে হবে', 'Final net: Member owes')}
            </span>
            <span>{formatTaka(Math.abs(s.finalNetAmount))}</span>
          </div>

          <div style={{ marginTop: '14px', fontSize: '12px', color: '#5B6B62', display: 'flex', justifyContent: 'space-between' }}>
            <span>
              {bi('ম্যানেজার:', 'Manager:')} {s.confirmedByName}
            </span>
            <span>
              {s.memberConfirmed
                ? bi('সদস্য নিশ্চিত করেছেন ✓', 'Member confirmed ✓')
                : bi('স্বয়ংক্রিয় হিসাব — Mess Manager', 'Generated by Mess Manager')}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
