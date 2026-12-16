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
  readOfflineOutbox,
  removeOutboxItem,
  subscribeClosedMonthFlags,
  upsertOutboxItem,
  writeOfflineOutbox,
  type ClosedMonthFlag,
  type OfflineOutboxItem,
} from '../lib/offlineSyncEngine';

interface OfflineSyncContextValue {
  isOnline: boolean;
  outboxItems: OfflineOutboxItem[];
  pendingCount: number;
  syncing: boolean;
  lastSyncError: string | null;
  closedMonthFlags: ClosedMonthFlag[];
  pendingFlagsCount: number;
  enqueueOfflineWrite: (item: OfflineOutboxItem) => void;
  discardOfflineWrite: (itemId: string) => void;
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
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [closedMonthFlags, setClosedMonthFlags] = useState<ClosedMonthFlag[]>([]);

  const wasOfflineRef = useRef(!isOnline);
  const syncingRef = useRef(false);

  const uid = user?.uid ?? null;

  // Hydrate outbox for current user
  useEffect(() => {
    if (!uid) {
      setOutboxItems([]);
      return;
    }
    setOutboxItems(readOfflineOutbox(uid));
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

  const enqueueOfflineWrite = useCallback(
    (item: OfflineOutboxItem) => {
      if (!uid) return;
      setOutboxItems((prev) => {
        const next = upsertOutboxItem(prev, item);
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

      if (result.rejectedMessages.length > 0) {
        setLastSyncError(result.rejectedMessages[0]);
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
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [uid, isOnline, lang, showToast, t]);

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
            showToast(t('offline.syncedToast'));
          })
          .catch(() => {
            // Ignore transient error
          });
      }
    }
    wasOfflineRef.current = false;
  }, [isOnline, uid, syncNow, showToast, t]);

  const pendingFlagsCount = useMemo(
    () => closedMonthFlags.filter((f) => f.status === 'pending').length,
    [closedMonthFlags]
  );

  const value = useMemo<OfflineSyncContextValue>(
    () => ({
      isOnline,
      outboxItems,
      pendingCount: outboxItems.length,
      syncing,
      lastSyncError,
      closedMonthFlags,
      pendingFlagsCount,
      enqueueOfflineWrite,
      discardOfflineWrite,
      syncNow,
      dismissSyncError: () => setLastSyncError(null),
    }),
    [
      isOnline,
      outboxItems,
      syncing,
      lastSyncError,
      closedMonthFlags,
      pendingFlagsCount,
      enqueueOfflineWrite,
      discardOfflineWrite,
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
