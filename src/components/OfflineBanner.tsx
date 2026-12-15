import React from 'react';
import { AlertCircle, CloudOff, Loader2, X } from 'lucide-react';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';

/**
 * Slim non-covering bar rendered directly under the app header when offline,
 * syncing pending entries, or displaying a sync rejection reason (e.g. deactivated mess).
 */
export const OfflineBanner: React.FC = () => {
  const { isOnline, pendingCount, syncing, lastSyncError, dismissSyncError } =
    useOfflineSync();
  const { t } = usePreferences();

  if (isOnline && !syncing && !lastSyncError) {
    return null;
  }

  return (
    <div className="w-full">
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="w-full bg-[#FFFBEB] border-b border-[#D97706]/30 text-[#92400E] px-4 py-2 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2"
        >
          <CloudOff className="w-4 h-4 shrink-0 text-[#D97706]" />
          <span className="truncate">{t('offline.banner')}</span>
          {pendingCount > 0 && (
            <span className="shrink-0 rounded-full bg-[#D97706]/15 px-2 py-0.5 text-[11px] font-bold tabular-nums">
              {t('offline.pendingBadge', { count: pendingCount })}
            </span>
          )}
        </div>
      )}

      {isOnline && syncing && (
        <div
          role="status"
          aria-live="polite"
          className="w-full bg-[#EAF4EE] border-b border-[#0B5D3B]/20 text-[#0B5D3B] px-4 py-1.5 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2"
        >
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>{t('offline.syncing')}</span>
        </div>
      )}

      {lastSyncError && (
        <div
          role="alert"
          className="w-full bg-[#FEF2F2] border-b border-[#DC2626]/25 text-[#DC2626] px-4 py-2 text-xs sm:text-sm font-semibold flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="truncate">{lastSyncError}</span>
          </div>
          <button
            type="button"
            onClick={dismissSyncError}
            aria-label={t('common.close')}
            className="p-1 rounded-lg hover:bg-black/5 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
