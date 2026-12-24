import React, { useRef, useState } from 'react';
import { ImagePlus, RotateCcw, Check } from 'lucide-react';
import { BrandIcon } from '../BrandLogo';
import {
  getActiveBrandLogoUrl,
  isAllowedBrandLogoUrl,
  setCustomBrandLogoPreview,
} from '../../lib/brand';

interface BrandLogoSlotCardProps {
  bn: boolean;
  canEdit: boolean;
}

/**
 * Owner Brand Logo upload slot (no Firestore rules bloat).
 * Allows uploading PNG/SVG/WebP/JPG (<= 180KB) or entering an HTTPS URL for live preview,
 * and shows the VITE_BRAND_LOGO_URL path for permanent production deployment.
 */
export const BrandLogoSlotCard: React.FC<BrandLogoSlotCardProps> = ({ bn, canEdit }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [currentUrl, setCurrentUrl] = useState<string>(() => getActiveBrandLogoUrl());
  const [urlInput, setUrlInput] = useState<string>(() =>
    getActiveBrandLogoUrl().startsWith('data:') ? '' : getActiveBrandLogoUrl()
  );
  const [feedback, setFeedback] = useState<string | null>(null);

  const flash = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 3000);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      flash(bn ? 'শুধুমাত্র ইমেজ ফাইল (PNG/SVG/WebP/JPG) নির্বাচন করুন।' : 'Choose an image file.');
      return;
    }
    if (file.size > 180 * 1024) {
      flash(bn ? 'ফাইলের আকার ১৮০ KB-এর নিচে রাখুন।' : 'Keep logo file under 180 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!isAllowedBrandLogoUrl(result)) {
        flash(bn ? 'ইমেজটি লোড করা যায়নি।' : 'Could not load image.');
        return;
      }
      setCustomBrandLogoPreview(result);
      setCurrentUrl(result);
      setUrlInput('');
      flash(bn ? 'লোগো প্রিভিউ আপডেট হয়েছে ✓' : 'Logo preview updated ✓');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleApplyUrl = () => {
    const clean = urlInput.trim();
    if (!isAllowedBrandLogoUrl(clean)) {
      flash(bn ? 'বৈধ https:// বা / পাথ দিন।' : 'Enter a valid https:// or / path.');
      return;
    }
    setCustomBrandLogoPreview(clean);
    setCurrentUrl(clean);
    flash(bn ? 'লোগো URL প্রিভিউতে যুক্ত হয়েছে ✓' : 'Logo URL applied ✓');
  };

  const handleReset = () => {
    setCustomBrandLogoPreview('');
    setCurrentUrl('');
    setUrlInput('');
    flash(bn ? 'ডিফল্ট মেস ফ্যামিলি লোগোতে ফেরানো হয়েছে।' : 'Reset to default MessFamily mark.');
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
            {bn ? 'ব্র্যান্ড লোগো স্লট (মেস ফ্যামিলি)' : 'Brand Logo Slot (MessFamily)'}
          </div>
          <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] mt-0.5">
            {bn
              ? 'লোগো আপলোড করে প্রিভিউ দেখুন। স্থায়ী করতে GitHub Secrets-এ VITE_BRAND_LOGO_URL_MESSFAMILY সেট করুন।'
              : 'Upload a logo to preview. Set VITE_BRAND_LOGO_URL_MESSFAMILY in GitHub Secrets for permanent prod.'}
          </p>
        </div>
        <div className="shrink-0 p-1.5 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E]">
          <BrandIcon className="w-10 h-10" />
        </div>
      </div>

      {canEdit && (
        <div className="space-y-2.5">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/svg+xml,image/webp,image/jpeg"
            className="hidden"
            onChange={handleFileChange}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>{bn ? 'লোগো আপলোড করুন' : 'Upload Logo'}</span>
            </button>
            {currentUrl && (
              <button
                type="button"
                onClick={handleReset}
                className="min-h-[38px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-semibold text-[#5B6B62] dark:text-[#98ABA0] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#F7F8F5]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{bn ? 'ডিফল্ট' : 'Reset'}</span>
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://messfamily.web.app/logo.png"
              className="flex-1 min-w-0 min-h-[38px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs text-[#14201A] dark:text-[#ECF3EE] focus:border-[#0B5D3B] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleApplyUrl}
              className="min-h-[38px] px-3 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{bn ? 'বসান' : 'Apply'}</span>
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <p className="text-[11px] font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">{feedback}</p>
      )}
    </div>
  );
};
