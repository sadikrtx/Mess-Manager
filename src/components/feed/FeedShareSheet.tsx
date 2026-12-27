import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Repeat2,
  Share2,
  X,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import type { UnifiedFeedItem } from '../../lib/feedEngine';
import { getPostShareUrl, useEscapeKey, useModalBodyLock } from './modalUtils';

interface FeedShareSheetProps {
  item: UnifiedFeedItem;
  canShareToFeed: boolean;
  onRequireSignIn?: () => void;
  onClose: () => void;
  onShared: (item: UnifiedFeedItem) => Promise<void> | void;
  onShareToFeed: (item: UnifiedFeedItem, caption: string) => Promise<void>;
}

export const FeedShareSheet: React.FC<FeedShareSheetProps> = ({
  item,
  canShareToFeed,
  onRequireSignIn,
  onClose,
  onShared,
  onShareToFeed,
}) => {
  const { bi } = usePreferences();
  const [copied, setCopied] = useState(false);
  const [captionOpen, setCaptionOpen] = useState(false);
  const [caption, setCaption] = useState('');
  const [sharingToFeed, setSharingToFeed] = useState(false);
  const [shareError, setShareError] = useState('');
  const [sharedOnceForAction, setSharedOnceForAction] = useState<Record<string, boolean>>({});

  useModalBodyLock(true);
  useEscapeKey(true, onClose);

  const shareUrl = getPostShareUrl(item);

  const shareTitle =
    item.kind === 'tolet'
      ? `${item.tolet.messName} — ${item.tolet.area}`
      : item.post.title || item.post.authorName;

  const shareText =
    item.kind === 'tolet'
      ? `${item.tolet.messName} (${item.tolet.area}) · ৳${item.tolet.monthlyRent}`
      : `${shareTitle} — ${item.post.body.slice(0, 120)}`;

  const previewPhoto =
    item.kind === 'tolet'
      ? item.tolet.photos?.[0]
      : item.post.photos?.[0];

  const recordShareOnce = (channel: string) => {
    if (sharedOnceForAction[channel]) return;
    setSharedOnceForAction((prev) => ({ ...prev, [channel]: true }));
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
    recordShareOnce('copy');
    window.setTimeout(() => {
      setCopied(false);
    }, 1800);
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: shareTitle, text: shareText, url: shareUrl });
        recordShareOnce('native');
        onClose();
      } catch {
        // user cancelled share dialog
      }
    }
  };

  const handlePublishToFeed = async () => {
    if (!canShareToFeed) {
      onRequireSignIn?.();
      return;
    }
    if (sharingToFeed) return;
    setSharingToFeed(true);
    setShareError('');
    try {
      await onShareToFeed(item, caption.trim());
      onClose();
    } catch (err) {
      setShareError(
        err instanceof Error
          ? err.message
          : bi('ফিডে শেয়ার করা যায়নি।', 'Could not share to feed.')
      );
    } finally {
      setSharingToFeed(false);
    }
  };

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${shareUrl}`)}`;
  const facebookUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`;
  const twitterUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`;
  const telegramUrl = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`;
  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={bi('পোস্ট শেয়ার করুন', 'Share post')}
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-[#14201A]/60 backdrop-blur-[2px] p-0 sm:p-4 pt-[calc(var(--env-bar-height)+3.75rem)] sm:pt-[calc(var(--env-bar-height)+4.5rem)]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-sm max-h-[calc(100dvh-var(--env-bar-height)-4rem)] sm:max-h-[calc(100dvh-var(--env-bar-height)-5.5rem)] rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] shadow-2xl overflow-y-auto pb-safe sm:pb-0"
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
          {/* Original post compact preview */}
          <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#101814] border border-[#E3E9E4] dark:border-[#2A3830] p-2.5 flex items-center gap-2.5">
            {previewPhoto && (
              <img
                src={previewPhoto}
                alt=""
                className="w-12 h-12 rounded-lg object-cover shrink-0 bg-[#E3E9E4]"
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-[#14201A] dark:text-[#EDF3EF] line-clamp-1">
                {shareTitle}
              </p>
              <p className="text-[11px] text-[#5B6B62] dark:text-[#A7B8AE] line-clamp-2 mt-0.5">
                {shareText}
              </p>
            </div>
          </div>

          {/* Primary Action: Share to Feed */}
          {!captionOpen ? (
            <button
              type="button"
              onClick={() => {
                if (!canShareToFeed) {
                  onRequireSignIn?.();
                  return;
                }
                setCaptionOpen(true);
              }}
              className="w-full min-h-[46px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <span className="inline-flex items-center gap-2.5">
                <Repeat2 className="w-4 h-4" />
                <span>{bi('ফিডে শেয়ার করুন', 'Share to Feed')}</span>
              </span>
              <span className="text-[11px] font-semibold opacity-80">
                {bi('নতুন পোস্ট', 'New post')}
              </span>
            </button>
          ) : (
            <div className="rounded-xl border border-[#0B5D3B]/35 bg-[#F7F8F5] dark:bg-[#101814] p-3 space-y-2.5">
              <textarea
                rows={2}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                maxLength={400}
                placeholder={bi('কিছু লিখুন (ঐচ্ছিক)…', 'Say something about this (optional)…')}
                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#17211C] border border-[#E3E9E4] dark:border-[#2A3830] text-xs text-[#14201A] dark:text-[#EDF3EF] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B] resize-none"
              />
              {shareError && (
                <p className="text-[11px] font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
                  {shareError}
                </p>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCaptionOpen(false);
                    setShareError('');
                  }}
                  className="flex-1 min-h-[40px] rounded-lg bg-[#E3E9E4] dark:bg-[#223029] text-[#14201A] dark:text-[#EDF3EF] text-xs font-bold cursor-pointer"
                >
                  {bi('বাতিল', 'Cancel')}
                </button>
                <button
                  type="button"
                  disabled={sharingToFeed}
                  onClick={handlePublishToFeed}
                  className="flex-1 min-h-[40px] rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {sharingToFeed ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Repeat2 className="w-3.5 h-3.5" />
                  )}
                  <span>{bi('এখনই শেয়ার', 'Share now')}</span>
                </button>
              </div>
            </div>
          )}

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

          <div className="grid grid-cols-2 gap-2">
            <a
              href={facebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => recordShareOnce('facebook')}
              className="min-h-[44px] px-3 rounded-xl bg-[#EFF6FF] dark:bg-[#172538] hover:bg-[#DBEAFE] dark:hover:bg-[#1E314A] text-[#1D4ED8] dark:text-[#93C5FD] text-xs font-bold flex items-center justify-between gap-1.5 transition-colors"
            >
              <span>Facebook</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => recordShareOnce('whatsapp')}
              className="min-h-[44px] px-3 rounded-xl bg-[#EAF4EE] dark:bg-[#173025] hover:bg-[#D7ECE0] dark:hover:bg-[#1D3B2E] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold flex items-center justify-between gap-1.5 transition-colors"
            >
              <span>WhatsApp</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>

            <a
              href={twitterUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => recordShareOnce('x')}
              className="min-h-[44px] px-3 rounded-xl bg-[#F2F4F2] dark:bg-[#223029] hover:bg-[#E3E9E4] dark:hover:bg-[#2D3E35] text-[#14201A] dark:text-[#EDF3EF] text-xs font-bold flex items-center justify-between gap-1.5 transition-colors"
            >
              <span>X (Twitter)</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>

            <a
              href={telegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => recordShareOnce('telegram')}
              className="min-h-[44px] px-3 rounded-xl bg-[#F0F9FF] dark:bg-[#142938] hover:bg-[#E0F2FE] dark:hover:bg-[#1A3548] text-[#0369A1] dark:text-[#7DD3FC] text-xs font-bold flex items-center justify-between gap-1.5 transition-colors"
            >
              <span>Telegram</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>
          </div>

          {canNativeShare && (
            <button
              type="button"
              onClick={handleNativeShare}
              className="w-full min-h-[46px] px-4 rounded-xl bg-[#F2F4F2] dark:bg-[#223029] hover:bg-[#E3E9E4] dark:hover:bg-[#2D3E35] text-[#14201A] dark:text-[#EDF3EF] text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Share2 className="w-4 h-4" />
              <span>{bi('আরও অপশন…', 'More…')}</span>
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
