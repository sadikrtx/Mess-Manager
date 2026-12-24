import React, { useEffect, useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { Download, FileText, Loader2, Printer, X } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { buildMessInviteUrl, sanitizePosterPhone } from '../lib/joinProEngine';

interface MessPosterModalProps {
  open: boolean;
  onClose: () => void;
  messName: string;
  area?: string;
  inviteCode: string;
  managerName?: string | null;
  vacantSeats?: number | null;
  defaultPhone?: string;
}

export const MessPosterModal: React.FC<MessPosterModalProps> = ({
  open,
  onClose,
  messName,
  area,
  inviteCode,
  managerName,
  vacantSeats,
  defaultPhone = '',
}) => {
  const { bi } = usePreferences();
  const { showToast } = useToast();
  const posterRef = useRef<HTMLDivElement | null>(null);

  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [includePhone, setIncludePhone] = useState(false); // OFF by default per Prompt 35
  const [phoneText, setPhoneText] = useState(defaultPhone);
  const [busy, setBusy] = useState<'png' | 'pdf' | null>(null);

  const inviteUrl = buildMessInviteUrl(inviteCode);

  useEffect(() => {
    if (!open || !inviteCode) return;
    let active = true;
    QRCode.toDataURL(inviteUrl, {
      width: 560,
      margin: 2,
      color: {
        dark: '#063D27',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'H',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [open, inviteCode, inviteUrl]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const cleanPhone = includePhone ? sanitizePosterPhone(phoneText) : '';
  const safeFileSlug = messName.replace(/[^\w\u0980-\u09FF-]+/g, '-').slice(0, 32) || 'mess';

  const capturePosterPng = async (): Promise<string> => {
    if (!posterRef.current) {
      throw new Error('Poster not ready');
    }
    return toPng(posterRef.current, {
      cacheBust: true,
      pixelRatio: 2.5,
      backgroundColor: '#F7F8F5',
    });
  };

  const handleDownloadPng = async () => {
    if (!qrDataUrl || busy) return;
    setBusy('png');
    try {
      const dataUrl = await capturePosterPng();
      const link = document.createElement('a');
      link.download = `${safeFileSlug}-qr-poster.png`;
      link.href = dataUrl;
      link.click();
      showToast(bi('পোস্টার PNG ডাউনলোড হয়েছে ✓', 'Poster PNG downloaded ✓'));
    } catch {
      showToast(bi('পোস্টার PNG তৈরি করা যায়নি।', 'Could not export PNG poster.'), 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadPdf = async () => {
    if (!qrDataUrl || busy) return;
    setBusy('pdf');
    try {
      const dataUrl = await capturePosterPng();
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
      });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 10;
      const maxW = pageW - margin * 2;
      const maxH = pageH - margin * 2;
      const props = pdf.getImageProperties(dataUrl);
      const ratio = Math.min(maxW / props.width, maxH / props.height);
      const imgW = props.width * ratio;
      const imgH = props.height * ratio;
      const x = (pageW - imgW) / 2;
      const y = (pageH - imgH) / 2;
      pdf.addImage(dataUrl, 'PNG', x, y, imgW, imgH);
      pdf.save(`${safeFileSlug}-qr-poster.pdf`);
      showToast(bi('পোস্টার PDF ডাউনলোড হয়েছে ✓', 'Poster PDF downloaded ✓'));
    } catch {
      showToast(bi('পোস্টার PDF তৈরি করা যায়নি।', 'Could not export PDF poster.'), 'error');
    } finally {
      setBusy(null);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5 overflow-y-auto print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-label={bi('প্রিন্টযোগ্য পোস্টার', 'Printable poster')}
    >
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-[#E3E9E4] dark:border-slate-800 shadow-2xl overflow-hidden my-auto print:border-0 print:shadow-none print:max-w-none">
        {/* Header (hidden when printing) */}
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-[#E3E9E4] dark:border-slate-800 print:hidden">
          <h3 className="text-base font-bold text-[#14201A] dark:text-slate-100">
            {bi('মেস QR পোস্টার', 'Mess QR Poster')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={bi('বন্ধ করুন', 'Close')}
            className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 max-h-[82vh] overflow-y-auto print:max-h-none print:p-0 print:overflow-visible">
          {/* Optional phone toggle — OFF by default */}
          <div className="rounded-xl bg-[#F7F8F5] dark:bg-slate-800/70 border border-[#E3E9E4] dark:border-slate-700 p-3 space-y-2.5 print:hidden">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#14201A] dark:text-slate-100">
                  {bi('পোস্টারে ফোন নম্বর দেখান', 'Show phone number on poster')}
                </div>
                <div className="text-xs text-[#5B6B62] dark:text-slate-400">
                  {bi(
                    'ডিফল্টভাবে গোপন থাকে; আপনি চালু করলেই দেখাবে।',
                    'Hidden by default; shown only if you toggle this on.'
                  )}
                </div>
              </div>
              <input
                type="checkbox"
                checked={includePhone}
                onChange={(e) => setIncludePhone(e.target.checked)}
                className="w-5 h-5 accent-[#0B5D3B] cursor-pointer shrink-0"
              />
            </label>

            {includePhone && (
              <input
                type="tel"
                value={phoneText}
                onChange={(e) => setPhoneText(e.target.value)}
                maxLength={24}
                placeholder={bi('যেমন: 017XXXXXXXX', 'e.g. 017XXXXXXXX')}
                className="w-full min-h-[44px] rounded-xl border border-[#E3E9E4] dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-semibold text-[#14201A] dark:text-slate-100 tabular-nums focus:outline-none focus:border-[#0B5D3B]"
              />
            )}
          </div>

          {/* Printable Poster Card */}
          <div
            ref={posterRef}
            className="mx-auto w-full rounded-2xl overflow-hidden border-2 border-[#0B5D3B] bg-[#F7F8F5] text-[#14201A] shadow-sm print:rounded-none print:border-[#0B5D3B]"
          >
            {/* Brand Top Banner */}
            <div className="bg-[#0B5D3B] px-5 pt-6 pb-5 text-center text-white relative">
              <div className="inline-block rounded-full bg-[#F97316] px-4 py-1 text-xs font-bold tracking-wide text-white mb-3">
                {bi('সিট খালি থাকলে স্ক্যান করুন', 'Scan to check vacant seats')}
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight break-words">
                {messName}
              </h2>
              {area && (
                <p className="mt-1.5 text-sm sm:text-base font-medium text-emerald-100">
                  {area}
                </p>
              )}
              {typeof vacantSeats === 'number' && vacantSeats > 0 && (
                <p className="mt-2 inline-block rounded-xl bg-[#063D27] px-3 py-1 text-xs font-bold text-emerald-100 tabular-nums">
                  {bi(`বর্তমানে ${vacantSeats}টি সিট খালি`, `${vacantSeats} seat(s) vacant`)}
                </p>
              )}
            </div>

            {/* Orange Accent Bar */}
            <div className="h-1.5 bg-[#F97316]" />

            {/* Big QR Section */}
            <div className="px-6 py-7 flex flex-col items-center text-center bg-[#F7F8F5]">
              <div className="rounded-2xl bg-white p-4 border-2 border-[#0B5D3B]/20 shadow-sm">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`QR ${messName}`}
                    className="w-56 h-56 sm:w-64 sm:h-64 block object-contain"
                  />
                ) : (
                  <div className="w-56 h-56 sm:w-64 sm:h-64 flex items-center justify-center">
                    <Loader2 className="w-8 h-8 animate-spin text-[#0B5D3B]" />
                  </div>
                )}
              </div>

              <div className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white border border-[#E3E9E4] px-4 py-2">
                <span className="text-xs font-semibold text-[#5B6B62]">
                  {bi('আমন্ত্রণ কোড:', 'Invite code:')}
                </span>
                <span className="text-lg font-extrabold tracking-[0.18em] text-[#063D27] tabular-nums">
                  {inviteCode}
                </span>
              </div>

              <p className="mt-3 text-xs font-semibold text-[#063D27] max-w-xs leading-relaxed">
                {bi(
                  'ফোনের ক্যামেরা দিয়ে QR স্ক্যান করুন অথবা অ্যাপে এই আমন্ত্রণ কোড লিখুন — ম্যানেজার অনুমোদন করলে যুক্ত হবেন।',
                  'Scan with your phone camera or enter this invite code in the app — you join after manager approval.'
                )}
              </p>

              {(managerName || cleanPhone) && (
                <div className="mt-4 pt-3 border-t border-[#E3E9E4] w-full flex flex-col items-center gap-0.5 text-xs text-[#5B6B62]">
                  {managerName && (
                    <span className="font-semibold text-[#14201A]">
                      {bi(`ম্যানেজার: ${managerName}`, `Manager: ${managerName}`)}
                    </span>
                  )}
                  {cleanPhone && (
                    <span className="font-bold text-[#0B5D3B] tabular-nums">
                      {bi(`ফোন: ${cleanPhone}`, `Phone: ${cleanPhone}`)}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="bg-[#063D27] px-5 py-2.5 text-center text-[11px] font-semibold text-emerald-100">
              মেস ফ্যামিলি (MessFamily) · {bi('সহজ ও স্বচ্ছ মেস হিসাব', 'Simple & transparent mess management')}
            </div>
          </div>

          {/* Export / Print Actions */}
          <div className="grid grid-cols-3 gap-2 print:hidden">
            <button
              type="button"
              disabled={!qrDataUrl || busy !== null}
              onClick={() => void handleDownloadPng()}
              className="min-h-[44px] px-2 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {busy === 'png' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>PNG</span>
            </button>
            <button
              type="button"
              disabled={!qrDataUrl || busy !== null}
              onClick={() => void handleDownloadPdf()}
              className="min-h-[44px] px-2 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {busy === 'pdf' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              <span>PDF</span>
            </button>
            <button
              type="button"
              disabled={!qrDataUrl}
              onClick={handlePrint}
              className="min-h-[44px] px-2 rounded-xl bg-white dark:bg-slate-800 border border-[#E3E9E4] dark:border-slate-700 hover:bg-[#F7F8F5] text-[#14201A] dark:text-slate-100 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Printer className="w-4 h-4 text-[#0B5D3B]" />
              <span>{bi('প্রিন্ট', 'Print')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
