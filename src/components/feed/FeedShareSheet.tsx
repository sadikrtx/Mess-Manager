import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Share2, X } from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import type { UnifiedFeedItem } from '../../lib/feedEngine';

interface FeedShareSheetProps {
  item: UnifiedFeedItem;
  onClose: () => void;
  onShared: (item: UnifiedFeedItem) => Promise<void> | void;
}

export const FeedShareSheet: React.FC<FeedShareSheetProps> = ({
  item,
  onClose,
  onShared,
}) => {
  const { bi } = usePreferences();
  const [copied, setCopied] = useState(false);

  const shareUrl =
    item.kind === 'tolet'
      ? `${window.location.origin}/find-seat?post=${encodeURIComponent(item.tolet.id)}`
      : `${window.location.origin}/feed?post=${encodeURIComponent(item.post.id)}`;

  const shareTitle =
    item.kind === 'tolet'
      ? `${item.tolet.messName} — ${item.tolet.area}`
      : item.post.title || item.post.authorName;

  const shareText =
    item.kind === 'tolet'
      ? `${item.tolet.messName} (${item.tolet.area}) · ৳${item.tolet.monthlyRent}`
      : `${shareTitle} — ${item.post.body.slice(0, 120)}`;

  const recordShare = () => {
    void onShared(item);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = shareUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    recordShare();
    window.setTimeout(() => {
      setCopied(false);
    }, 1800);
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: shareTitle, text: shareText, url: shareUrl });
        recordShare();
        onClose();
      } catch {
        // user cancelled share dialog
      }
    }
  };

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${shareUrl}`)}`;
  const facebookUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`;
  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={bi('পোস্ট শেয়ার করুন', 'Share post')}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/55 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-2xl overflow-hidden pb-safe sm:pb-0"
      >
        <div className="px-4 py-3 border-b border-[#E3E9E4] dark:border-[#2A3830] flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-[#14201A] dark:text-[#EDF3EF]">
            {bi('শেয়ার করুন', 'Share')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={bi('বন্ধ করুন', 'Close')}
            className="w-10 h-10 rounded-full bg-[#F2F4F2] dark:bg-[#223029] hover:bg-[#E3E9E4] dark:hover:bg-[#2D3E35] flex items-center justify-center text-[#14201A] dark:text-[#EDF3EF] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-2.5">
          <p className="text-xs text-[#5B6B62] dark:text-[#A7B8AE] line-clamp-2 pb-1">
            {shareTitle}
          </p>

          <button
            type="button"
            onClick={handleCopy}
            className="w-full min-h-[46px] px-4 rounded-xl bg-[#F2F4F2] dark:bg-[#223029] hover:bg-[#E3E9E4] dark:hover:bg-[#2D3E35] text-[#14201A] dark:text-[#EDF3EF] text-sm font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors"
          >
            <span className="inline-flex items-center gap-2.5">
              {copied ? (
                <Check className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              ) : (
                <Copy className="w-4 h-4 text-[#5B6B62] dark:text-[#A7B8AE]" />
              )}
              <span>
                {copied
                  ? bi('লিংক কপি হয়েছে!', 'Link copied!')
                  : bi('লিংক কপি করুন', 'Copy link')}
              </span>
            </span>
          </button>

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={recordShare}
            className="w-full min-h-[46px] px-4 rounded-xl bg-[#EAF4EE] dark:bg-[#173025] hover:bg-[#D7ECE0] dark:hover:bg-[#1D3B2E] text-[#0B5D3B] dark:text-[#6EE7B7] text-sm font-bold flex items-center justify-between gap-2 transition-colors"
          >
            <span>WhatsApp</span>
            <ExternalLink className="w-4 h-4" />
          </a>

          <a
            href={facebookUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={recordShare}
            className="w-full min-h-[46px] px-4 rounded-xl bg-[#EFF6FF] dark:bg-[#172538] hover:bg-[#DBEAFE] dark:hover:bg-[#1E314A] text-[#1D4ED8] dark:text-[#93C5FD] text-sm font-bold flex items-center justify-between gap-2 transition-colors"
          >
            <span>Facebook</span>
            <ExternalLink className="w-4 h-4" />
          </a>

          {canNativeShare && (
            <button
              type="button"
              onClick={handleNativeShare}
              className="w-full min-h-[46px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Share2 className="w-4 h-4" />
              <span>{bi('আরও অপশন…', 'More options…')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
