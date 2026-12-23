import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { waitForPendingWrites } from 'firebase/firestore';
import { useAuth } from './AuthContext';
import { useMess } from './MessContext';
import { usePreferences } from './PreferencesContext';
import { useToast } from './ToastContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { db } from '../lib/firebase';
import {
  flushOfflineOutbox,
  readLastSyncedAt,
  readOfflineOutbox,
  removeOutboxItem,
  subscribeClosedMonthFlags,
  upsertOutboxItem,
  writeLastSyncedAt,
  writeOfflineOutbox,
  type ClosedMonthFlag,
  type OfflineOutboxItem,
} from '../lib/offlineSyncEngine';

interface OfflineSyncContextValue {
  isOnline: boolean;
  outboxItems: OfflineOutboxItem[];
  pendingCount: number;
  failedCount: number;
  syncing: boolean;
  retryingItemId: string | null;
  lastSyncedAtMs: number | null;
  lastSyncError: string | null;
  closedMonthFlags: ClosedMonthFlag[];
  pendingFlagsCount: number;
  queueOpen: boolean;
  openQueue: () => void;
  closeQueue: () => void;
  enqueueOfflineWrite: (item: OfflineOutboxItem) => void;
  discardOfflineWrite: (itemId: string) => void;
  retryOfflineWrite: (itemId: string) => Promise<void>;
  recordServerSync: (ms?: number) => void;
  syncNow: () => Promise<void>;
  dismissSyncError: () => void;
}

const OfflineSyncContext = createContext<OfflineSyncContextValue | null>(null);

export const OfflineSyncProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const { selectedMess } = useMess();
  const { t, lang } = usePreferences();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();

  const [outboxItems, setOutboxItems] = useState<OfflineOutboxItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [retryingItemId, setRetryingItemId] = useState<string | null>(null);
  const [lastSyncedAtMs, setLastSyncedAtMs] = useState<number | null>(null);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [closedMonthFlags, setClosedMonthFlags] = useState<ClosedMonthFlag[]>([]);
  const [queueOpen, setQueueOpen] = useState(false);

  const wasOfflineRef = useRef(!isOnline);
  const syncingRef = useRef(false);

  const uid = user?.uid ?? null;

  // Hydrate outbox & last sync timestamp for current user
  useEffect(() => {
    if (!uid) {
      setOutboxItems([]);
      setLastSyncedAtMs(null);
      return;
    }
    setOutboxItems(readOfflineOutbox(uid));
    setLastSyncedAtMs(readLastSyncedAt(uid));
  }, [uid]);

  // Subscribe to closed-month flagged entries for selected mess
  useEffect(() => {
    if (!uid || !selectedMess?.id) {
      setClosedMonthFlags([]);
      return;
    }
    const unsub = subscribeClosedMonthFlags(selectedMess.id, (flags) => {
      setClosedMonthFlags(flags);
    });
    return () => unsub();
  }, [uid, selectedMess?.id]);

  const recordServerSync = useCallback(
    (ms?: number) => {
      if (!uid) return;
      const value = ms && Number.isFinite(ms) ? ms : Date.now();
      writeLastSyncedAt(uid, value);
      setLastSyncedAtMs((prev) => (prev && prev > value ? prev : value));
    },
    [uid]
  );

  const enqueueOfflineWrite = useCallback(
    (item: OfflineOutboxItem) => {
      if (!uid) return;
      setOutboxItems((prev) => {
        const next = upsertOutboxItem(prev, {
          ...item,
          attempts: item.attempts ?? 0,
          syncStatus: 'pending',
          lastError: null,
        });
        writeOfflineOutbox(uid, next);
        return next;
      });
    },
    [uid]
  );

  const discardOfflineWrite = useCallback(
    (itemId: string) => {
      if (!uid) return;
      setOutboxItems((prev) => {
        const next = removeOutboxItem(prev, itemId);
        writeOfflineOutbox(uid, next);
        return next;
      });
    },
    [uid]
  );

  const handleFlushResult = useCallback(
    (result: {
      syncedCount: number;
      flaggedCount: number;
      rejectedMessages: string[];
    }) => {
      if (result.rejectedMessages.length > 0) {
        setLastSyncError(result.rejectedMessages[0]);
      }
      if (uid && (result.syncedCount > 0 || result.flaggedCount > 0)) {
        const ts = readLastSyncedAt(uid) ?? Date.now();
        setLastSyncedAtMs(ts);
      }
      if (result.flaggedCount > 0) {
        showToast(
          lang === 'en'
            ? `${result.flaggedCount} closed-month entry flagged for manager review`
            : `${result.flaggedCount}টি বন্ধ মাসের এন্ট্রি ম্যানেজারের জন্য ফ্ল্যাগ করা হয়েছে`
        );
      } else if (result.syncedCount > 0) {
        showToast(t('offline.syncedToast'));
      }
    },
    [uid, lang, showToast, t]
  );

  const syncNow = useCallback(async () => {
    if (!uid || !isOnline || syncingRef.current) return;
    const current = readOfflineOutbox(uid);
    if (current.length === 0) return;

    syncingRef.current = true;
    setSyncing(true);
    try {
      const result = await flushOfflineOutbox(uid);
      setOutboxItems(readOfflineOutbox(uid));

      try {
        await waitForPendingWrites(db);
      } catch {
        // Ignore if network drops mid-wait
      }

      handleFlushResult(result);
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [uid, isOnline, handleFlushResult]);

  const retryOfflineWrite = useCallback(
    async (itemId: string) => {
      if (!uid || !isOnline || syncingRef.current) return;
      syncingRef.current = true;
      setRetryingItemId(itemId);
      setSyncing(true);
      try {
        const result = await flushOfflineOutbox(uid, itemId);
        setOutboxItems(readOfflineOutbox(uid));
        handleFlushResult(result);
      } finally {
        syncingRef.current = false;
        setRetryingItemId(null);
        setSyncing(false);
      }
    },
    [uid, isOnline, handleFlushResult]
  );

  // Auto-sync whenever network comes back OR on initial online mount with pending items
  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      return;
    }

    if (uid) {
      const pending = readOfflineOutbox(uid);
      if (pending.length > 0) {
        void syncNow();
      } else if (wasOfflineRef.current) {
        // Reconnected after being offline; wait for any Firestore-SDK queued writes too
        void waitForPendingWrites(db)
          .then(() => {
            recordServerSync();
            showToast(t('offline.syncedToast'));
          })
          .catch(() => {
            // Ignore transient error
          });
      }
    }
    wasOfflineRef.current = false;
  }, [isOnline, uid, syncNow, recordServerSync, showToast, t]);

  const pendingFlagsCount = useMemo(
    () => closedMonthFlags.filter((f) => f.status === 'pending').length,
    [closedMonthFlags]
  );

  const failedCount = useMemo(
    () => outboxItems.filter((item) => item.syncStatus === 'failed').length,
    [outboxItems]
  );

  const openQueue = useCallback(() => setQueueOpen(true), []);
  const closeQueue = useCallback(() => setQueueOpen(false), []);

  const value = useMemo<OfflineSyncContextValue>(
    () => ({
      isOnline,
      outboxItems,
      pendingCount: outboxItems.length,
      failedCount,
      syncing,
      retryingItemId,
      lastSyncedAtMs,
      lastSyncError,
      closedMonthFlags,
      pendingFlagsCount,
      queueOpen,
      openQueue,
      closeQueue,
      enqueueOfflineWrite,
      discardOfflineWrite,
      retryOfflineWrite,
      recordServerSync,
      syncNow,
      dismissSyncError: () => setLastSyncError(null),
    }),
    [
      isOnline,
      outboxItems,
      failedCount,
      syncing,
      retryingItemId,
      lastSyncedAtMs,
      lastSyncError,
      closedMonthFlags,
      pendingFlagsCount,
      queueOpen,
      openQueue,
      closeQueue,
      enqueueOfflineWrite,
      discardOfflineWrite,
      retryOfflineWrite,
      recordServerSync,
      syncNow,
    ]
  );

  return (
    <OfflineSyncContext.Provider value={value}>
      {children}
    </OfflineSyncContext.Provider>
  );
};

export function useOfflineSync(): OfflineSyncContextValue {
  const ctx = useContext(OfflineSyncContext);
  if (!ctx) {
    throw new Error('useOfflineSync must be used inside OfflineSyncProvider');
  }
  return ctx;
}
