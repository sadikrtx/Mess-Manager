import React, { useEffect, useMemo } from 'react';
import {
  AlertCircle,
  Clock,
  CloudOff,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import {
  describeOutboxItem,
  formatOfflineSyncTime,
} from '../lib/offlineSyncEngine';

/**
 * Slim non-covering bar rendered directly under the app header when offline,
 * syncing pending entries, holding queued drafts, or displaying a sync error.
 * Includes a responsive Pending Sync Queue modal with FIFO list, per-item
 * status badges, Retry, and Discard controls.
 */
export const OfflineBanner: React.FC = () => {
  const {
    isOnline,
    outboxItems,
    pendingCount,
    failedCount,
    syncing,
    retryingItemId,
    lastSyncedAtMs,
    lastSyncError,
    queueOpen,
    openQueue,
    closeQueue,
    retryOfflineWrite,
    discardOfflineWrite,
    syncNow,
    dismissSyncError,
  } = useOfflineSync();
  const { lang, t, bi } = usePreferences();

  // Close queue modal with Escape key
  useEffect(() => {
    if (!queueOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeQueue();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [queueOpen, closeQueue]);

  const orderedItems = useMemo(
    () => [...outboxItems].sort((a, b) => a.createdAtMs - b.createdAtMs),
    [outboxItems]
  );

  const lastSyncText = useMemo(
    () => formatOfflineSyncTime(lastSyncedAtMs, lang),
    [lastSyncedAtMs, lang]
  );

  const shouldShowBar =
    !isOnline || syncing || pendingCount > 0 || Boolean(lastSyncError);

  if (!shouldShowBar && !queueOpen) {
    return null;
  }

  return (
    <>
      <div className="w-full">
        {!isOnline && (
          <div
            role="status"
            aria-live="polite"
            className="w-full bg-[#FFFBEB] dark:bg-[#3A280A] border-b border-[#D97706]/30 text-[#92400E] dark:text-[#FDE68A] px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <CloudOff className="w-4 h-4 shrink-0 text-[#D97706]" />
              <span className="truncate">{t('offline.banner')}</span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium opacity-85 tabular-nums whitespace-nowrap">
              <Clock className="w-3 h-3 shrink-0" />
              {t('offline.lastSynced', { time: lastSyncText })}
            </span>
            {pendingCount > 0 && (
              <button
                type="button"
                onClick={openQueue}
                className="shrink-0 rounded-full bg-[#D97706]/20 hover:bg-[#D97706]/30 px-2.5 py-0.5 text-[11px] font-bold tabular-nums whitespace-nowrap cursor-pointer transition-colors"
              >
                {t('offline.pendingBadge', { count: pendingCount })}
              </button>
            )}
          </div>
        )}

        {isOnline && syncing && (
          <div
            role="status"
            aria-live="polite"
            className="w-full bg-[#EAF4EE] dark:bg-[#102F21] border-b border-[#0B5D3B]/20 text-[#0B5D3B] dark:text-[#86EFAC] px-4 py-1.5 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2"
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{t('offline.syncing')}</span>
          </div>
        )}

        {isOnline && !syncing && pendingCount > 0 && (
          <div
            role="status"
            aria-live="polite"
            className="w-full bg-[#FFFBEB] dark:bg-[#3A280A] border-b border-[#D97706]/30 text-[#92400E] dark:text-[#FDE68A] px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold flex flex-wrap items-center justify-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-[#D97706]" />
            <span>
              {t('offline.onlinePendingBanner', { count: pendingCount })}
              {failedCount > 0 && (
                <span className="ml-1 text-[#DC2626] dark:text-[#FCA5A5]">
                  ({failedCount} {bi('ব্যর্থ', 'failed')})
                </span>
              )}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void syncNow()}
                className="min-h-[30px] px-2.5 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] text-white text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{t('offline.syncAllNow')}</span>
              </button>
              <button
                type="button"
                onClick={openQueue}
                className="min-h-[30px] px-2.5 rounded-lg bg-white/80 dark:bg-black/25 border border-[#D97706]/30 text-[#92400E] dark:text-[#FDE68A] text-[11px] font-bold whitespace-nowrap cursor-pointer hover:bg-white transition-colors"
              >
                {t('offline.viewQueue')}
              </button>
            </div>
          </div>
        )}

        {lastSyncError && (
          <div
            role="alert"
            className="w-full bg-[#FEF2F2] dark:bg-[#3B1212] border-b border-[#DC2626]/25 text-[#DC2626] dark:text-[#FCA5A5] px-4 py-2 text-xs sm:text-sm font-semibold flex items-center justify-between gap-2"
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

      {/* Expandable Pending Sync Queue Modal */}
      {queueOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('offline.queueTitle')}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
          onClick={closeQueue}
        >
          <div
            className="w-full sm:max-w-lg max-h-[82dvh] bg-white dark:bg-[#161F1A] border border-[#E3E9E4] dark:border-white/10 rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#E3E9E4] dark:border-white/10 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-[#14201A] dark:text-white flex items-center gap-2">
                  <span>{t('offline.queueTitle')}</span>
                  <span className="rounded-full bg-[#FFFBEB] dark:bg-[#3A280A] border border-[#D97706]/30 text-[#B45309] dark:text-[#FDE68A] px-2 py-0.5 text-[11px] font-bold tabular-nums">
                    {orderedItems.length}
                  </span>
                </h2>
                <p className="mt-0.5 text-xs text-[#5B6B62] dark:text-white/70 leading-relaxed">
                  {t('offline.queueSubtitle')}
                </p>
              </div>
              <button
                type="button"
                onClick={closeQueue}
                aria-label={t('common.close')}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-white/10 flex items-center justify-center text-[#5B6B62] dark:text-white/70 shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-4 sm:px-5 py-2 bg-[#F7F8F5] dark:bg-white/5 border-b border-[#E3E9E4] dark:border-white/10 flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#5B6B62] dark:text-white/70 tabular-nums">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                {t('offline.lastSynced', { time: lastSyncText })}
              </span>
              <span
                className={`font-bold whitespace-nowrap ${
                  isOnline ? 'text-[#0B5D3B] dark:text-[#86EFAC]' : 'text-[#B45309] dark:text-[#FDE68A]'
                }`}
              >
                {isOnline ? bi('অনলাইন', 'Online') : bi('অফলাইন', 'Offline')}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#E3E9E4] dark:divide-white/10">
              {orderedItems.length === 0 ? (
                <div className="px-5 py-10 text-center text-sm text-[#5B6B62] dark:text-white/70">
                  {bi(
                    'কোনো অপেক্ষমাণ অফলাইন এন্ট্রি নেই। সব সিঙ্ক হয়ে গেছে!',
                    'No pending offline items. Everything is synced!'
                  )}
                </div>
              ) : (
                orderedItems.map((item, idx) => {
                  const info = describeOutboxItem(item, lang);
                  const isFailed = item.syncStatus === 'failed';
                  const isBusy = retryingItemId === item.id;
                  return (
                    <div key={item.id} className="px-4 sm:px-5 py-3.5 flex flex-col gap-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-bold text-[#5B6B62] dark:text-white/60 tabular-nums">
                              #{idx + 1}
                            </span>
                            <span className="rounded-md bg-[#EAF4EE] dark:bg-[#102F21] text-[#0B5D3B] dark:text-[#86EFAC] px-2 py-0.5 text-[10px] font-bold">
                              {info.category}
                            </span>
                            <span
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                isFailed
                                  ? 'bg-[#FEF2F2] text-[#DC2626] dark:bg-[#3B1212] dark:text-[#FCA5A5]'
                                  : 'bg-[#FFFBEB] text-[#B45309] dark:bg-[#3A280A] dark:text-[#FDE68A]'
                              }`}
                            >
                              {isFailed
                                ? t('offline.statusFailed')
                                : t('offline.statusPending')}
                            </span>
                          </div>
                          <div className="mt-1 text-sm font-bold text-[#14201A] dark:text-white break-words">
                            {info.title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#5B6B62] dark:text-white/65 tabular-nums">
                            {info.meta} · {formatOfflineSyncTime(item.createdAtMs, lang)}
                          </div>
                          {isFailed && item.lastError && (
                            <div className="mt-1 text-[11px] font-semibold text-[#DC2626] dark:text-[#FCA5A5] break-words">
                              {item.lastError}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        {isOnline && (
                          <button
                            type="button"
                            disabled={syncing}
                            onClick={() => void retryOfflineWrite(item.id)}
                            className="min-h-[34px] px-3 rounded-lg bg-[#0B5D3B] hover:bg-[#063D27] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3.5 h-3.5" />
                            )}
                            <span>{t('offline.retry')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => discardOfflineWrite(item.id)}
                          className="min-h-[34px] px-3 rounded-lg border border-[#DC2626]/30 text-[#DC2626] hover:bg-[#FEF2F2] dark:hover:bg-[#3B1212] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t('offline.discard')}</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-4 sm:px-5 py-3 border-t border-[#E3E9E4] dark:border-white/10 bg-[#F7F8F5] dark:bg-white/5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={closeQueue}
                className="min-h-[40px] px-4 rounded-xl border border-[#E3E9E4] dark:border-white/15 bg-white dark:bg-[#161F1A] text-xs sm:text-sm font-bold text-[#14201A] dark:text-white cursor-pointer"
              >
                {t('common.close')}
              </button>
              {orderedItems.length > 0 && isOnline && (
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => void syncNow()}
                  className="min-h-[40px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                >
                  {syncing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                  <span>{t('offline.syncAllNow')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
