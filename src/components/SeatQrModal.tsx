import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, Loader2, Printer, X } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { buildSeatQrUrl } from '../lib/joinProEngine';
import { formatToLetTypeLabel, type ToLetPost } from '../lib/toLetEngine';

interface SeatQrModalProps {
  post: ToLetPost | null;
  onClose: () => void;
}

export const SeatQrModal: React.FC<SeatQrModalProps> = ({ post, onClose }) => {
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const seatUrl = post ? buildSeatQrUrl(post.id) : '';

  useEffect(() => {
    if (!post || !seatUrl) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(seatUrl, {
      width: 480,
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
  }, [post, seatUrl]);

  if (!post) return null;

  const typeLabel = formatToLetTypeLabel(post.type, lang);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(seatUrl);
      showToast(bi('সিট QR লিংক কপি হয়েছে ✓', 'Seat QR link copied ✓'));
    } catch {
      showToast(bi('কপি করা যায়নি।', 'Could not copy link.'), 'error');
    }
  };

  const handleDownload = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.download = `seat-qr-${post.id.slice(0, 8)}.png`;
    link.href = qrDataUrl;
    link.click();
    showToast(bi('সিট QR ডাউনলোড হয়েছে ✓', 'Seat QR downloaded ✓'));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-label={bi('সিট QR কোড', 'Seat QR code')}
    >
      <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-[#E3E9E4] dark:border-slate-800 shadow-2xl overflow-hidden print:border-0 print:shadow-none">
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[#E3E9E4] dark:border-slate-800 print:hidden">
          <h3 className="text-base font-bold text-[#14201A] dark:text-slate-100">
            {bi('সিট-ভিত্তিক QR কোড', 'Seat-specific QR code')}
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

        <div className="p-5 flex flex-col items-center text-center">
          <span className="inline-block rounded-full bg-[#F97316] px-3 py-1 text-[11px] font-bold text-white mb-2">
            {bi('সিট খালি থাকলে স্ক্যান করুন', 'Scan to view this seat')}
          </span>
          <h4 className="text-lg font-extrabold text-[#14201A] dark:text-white break-words">
            {post.messName}
          </h4>
          <p className="text-xs font-medium text-[#5B6B62] dark:text-slate-400 mt-0.5 tabular-nums">
            {typeLabel} · {post.area} · ৳{post.monthlyRent.toLocaleString('en-US')}/{bi('মাস', 'mo')}
          </p>

          <div className="mt-4 rounded-2xl border-2 border-[#0B5D3B]/20 bg-white p-3.5 shadow-sm">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`Seat QR ${post.id}`}
                className="w-52 h-52 block object-contain"
              />
            ) : (
              <div className="w-52 h-52 flex items-center justify-center">
                <Loader2 className="w-7 h-7 animate-spin text-[#0B5D3B]" />
              </div>
            )}
          </div>

          <p className="mt-3 text-[11px] text-[#5B6B62] dark:text-slate-400 leading-relaxed">
            {bi(
              'স্ক্যান করলে এই নির্দিষ্ট সিট/রুমের বিবরণ খুলবে। সিট পূর্ণ বা বন্ধ হলে "সিটটি আর খালি নেই" বার্তা দেখাবে।',
              'Scanning opens this specific seat/room. If filled or closed, it shows "Seat no longer available".'
            )}
          </p>

          <div className="mt-4 w-full grid grid-cols-3 gap-2 print:hidden">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="min-h-[42px] px-2 rounded-xl border border-[#E3E9E4] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-[#14201A] dark:text-slate-100 inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-[#0B5D3B]" />
              <span>{bi('কপি', 'Copy')}</span>
            </button>
            <button
              type="button"
              disabled={!qrDataUrl}
              onClick={handleDownload}
              className="min-h-[42px] px-2 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PNG</span>
            </button>
            <button
              type="button"
              disabled={!qrDataUrl}
              onClick={() => window.print()}
              className="min-h-[42px] px-2 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{bi('প্রিন্ট', 'Print')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
