import React, { useEffect, useState } from 'react';
import { ArrowUpCircle, ExternalLink, RefreshCw, X } from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { APP_VERSION } from '../lib/adminConfig';
import { isAppUpdateAvailable, isSafeHttpsUrl } from '../lib/adminEngine';
import {
  fetchAppUpdateSettings,
  type AppUpdateSettingsDoc,
} from '../lib/adminService';

const UPDATE_BANNER_DISMISS_PREFIX = 'mm_update_dismissed_';

export const AppUpdateBanner: React.FC = () => {
  const { bi } = usePreferences();
  const [settings, setSettings] = useState<AppUpdateSettingsDoc | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetchAppUpdateSettings()
      .then((doc) => {
        if (cancelled || !doc) return;
        setSettings(doc);
        if (!doc.forceUpdate) {
          try {
            const key = `${UPDATE_BANNER_DISMISS_PREFIX}${doc.latestVersion}`;
            if (window.sessionStorage.getItem(key) === '1') {
              setDismissed(true);
            }
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {
        // silent if settings doc absent or offline
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!settings) return null;
  if (!isAppUpdateAvailable(APP_VERSION, settings.latestVersion)) return null;
  if (!settings.forceUpdate && dismissed) return null;

  const safeLink =
    settings.link && isSafeHttpsUrl(settings.link) ? settings.link.trim() : '';
  const displayMessage =
    settings.message.trim() ||
    bi(
      `নতুন ভার্সন (${settings.latestVersion}) এসেছে। আরও ভালো অভিজ্ঞতার জন্য আপডেট করুন।`,
      `A new version (${settings.latestVersion}) is available. Please update for the best experience.`
    );

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(
        `${UPDATE_BANNER_DISMISS_PREFIX}${settings.latestVersion}`,
        '1'
      );
    } catch {
      // ignore
    }
  };

  if (settings.forceUpdate) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="force-update-title"
        className="fixed inset-0 z-[70] bg-[#14201A]/65 backdrop-blur-[2px] flex items-center justify-center p-4"
      >
        <div className="w-full max-w-md rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 sm:p-7 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FFF7ED] text-[#F97316] flex items-center justify-center">
            <ArrowUpCircle className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h2
              id="force-update-title"
              className="text-lg font-bold text-[#14201A]"
            >
              {bi('অ্যাপ আপডেট প্রয়োজন', 'App update required')}
            </h2>
            <p className="text-xs font-semibold text-[#5B6B62] tabular-nums">
              {bi(
                `বর্তমান ভার্সন ${APP_VERSION} → নতুন ভার্সন ${settings.latestVersion}`,
                `Current version ${APP_VERSION} → New version ${settings.latestVersion}`
              )}
            </p>
          </div>
          <p className="text-sm text-[#14201A] leading-relaxed whitespace-pre-line break-words">
            {displayMessage}
          </p>
          <div className="pt-2 space-y-2.5">
            {safeLink ? (
              <a
                href={safeLink}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors"
              >
                <span>{bi('আপডেট করুন', 'Update')}</span>
                <ExternalLink className="w-4 h-4" />
              </a>
            ) : (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{bi('এখনই রিলোড করুন', 'Reload now')}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="mb-5 rounded-2xl bg-[#FFF7ED] border border-[#F97316]/35 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <ArrowUpCircle className="w-5 h-5 text-[#F97316] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <div className="text-sm font-bold text-[#14201A] tabular-nums">
            {bi(
              `নতুন আপডেট (v${settings.latestVersion})`,
              `New update (v${settings.latestVersion})`
            )}
          </div>
          <p className="text-xs sm:text-sm text-[#5B6B62] mt-0.5 break-words">
            {displayMessage}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
        {safeLink ? (
          <a
            href={safeLink}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[38px] px-3.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
          >
            <span>{bi('আপডেট', 'Update')}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        ) : (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[38px] px-3.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{bi('রিফ্রেশ', 'Refresh')}</span>
          </button>
        )}
        <button
          type="button"
          aria-label={bi('আপডেট ব্যানার বন্ধ করুন', 'Dismiss update banner')}
          onClick={handleDismiss}
          className="w-9 h-9 rounded-xl text-[#5B6B62] hover:bg-white/80 hover:text-[#14201A] flex items-center justify-center cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
