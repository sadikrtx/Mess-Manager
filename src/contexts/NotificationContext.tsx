import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAuth } from './AuthContext';
import { useMess } from './MessContext';
import { usePreferences } from './PreferencesContext';
import { addDaysYMD, getTodayDhakaYMD } from '../lib/dateUtils';
import { dutyForDate } from '../lib/dutyEngine';
import { fetchDutyOverrides } from '../lib/dutyService';
import {
  markAllNotificationsRead,
  markNotificationRead,
  notifyTomorrowDuty,
  shouldShowNotification,
  subscribeUserNotifications,
  type UserNotification,
} from '../lib/notificationService';

interface NotificationContextValue {
  notifications: UserNotification[];
  unreadCount: number;
  loading: boolean;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const { selectedMess, members } = useMess();
  const { settings } = usePreferences();

  const [rawNotifications, setRawNotifications] = useState<UserNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const dutyCheckDoneRef = useRef<Set<string>>(new Set());

  const uid = user?.uid ?? null;

  useEffect(() => {
    if (!uid) {
      setRawNotifications([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const unsub = subscribeUserNotifications(uid, (items) => {
      setRawNotifications(items);
      setLoading(false);
    });
    return () => unsub();
  }, [uid]);

  // Daily check on app open for tomorrow's bazar/cleaning duty (respects user's duty toggle)
  useEffect(() => {
    if (
      !uid ||
      !selectedMess ||
      selectedMess.deactivated ||
      selectedMess.myStatus !== 'active' ||
      members.length === 0 ||
      settings.notifications.duty === false ||
      (typeof navigator !== 'undefined' && !navigator.onLine)
    ) {
      return;
    }

    const tomorrowYMD = addDaysYMD(getTodayDhakaYMD(), 1);
    const checkKey = `${uid}_${selectedMess.id}_${tomorrowYMD}`;
    if (dutyCheckDoneRef.current.has(checkKey)) return;

    const storageKey = `mm_duty_checked_${checkKey}`;
    try {
      if (localStorage.getItem(storageKey) === '1') {
        dutyCheckDoneRef.current.add(checkKey);
        return;
      }
    } catch {
      // Ignore storage error
    }

    dutyCheckDoneRef.current.add(checkKey);

    void (async () => {
      try {
        const todayYMD = getTodayDhakaYMD();
        const overrides = await fetchDutyOverrides(selectedMess.id);
        const dutyTypes: ('bazar' | 'cleaning')[] = ['bazar', 'cleaning'];
        for (const dutyType of dutyTypes) {
          const cfg = selectedMess.dutySettings[dutyType];
          if (!cfg.enabled) continue;
          const resolved = dutyForDate({
            type: dutyType,
            dateYMD: tomorrowYMD,
            dutySettings: selectedMess.dutySettings,
            members,
            overrides,
            todayYMD,
          });
          if (resolved.member?.uid === uid) {
            await notifyTomorrowDuty({
              messId: selectedMess.id,
              recipientUid: uid,
              actorUid: uid,
              dutyType,
              tomorrowYMD,
              messName: selectedMess.name,
              allowSelf: true,
            });
          }
        }
        try {
          localStorage.setItem(storageKey, '1');
        } catch {
          // Ignore storage error
        }
      } catch {
        // Non-critical daily check
      }
    })();
  }, [
    uid,
    selectedMess?.id,
    selectedMess?.name,
    selectedMess?.deactivated,
    selectedMess?.myStatus,
    selectedMess?.dutySettings,
    members,
    settings.notifications.duty,
  ]);

  const notifications = useMemo(() => {
    const nowMs = Date.now();
    return rawNotifications.filter((n) =>
      shouldShowNotification(
        n,
        settings.notifications,
        settings.notificationDisabledAt,
        nowMs
      )
    );
  }, [rawNotifications, settings.notifications, settings.notificationDisabledAt]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const markRead = useCallback(async (id: string) => {
    setRawNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
    await markNotificationRead(id);
  }, []);

  const markAllRead = useCallback(async () => {
    const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);
    if (unreadIds.length === 0) return;
    setRawNotifications((prev) =>
      prev.map((n) => (unreadIds.includes(n.id) ? { ...n, read: true } : n))
    );
    await markAllNotificationsRead(unreadIds);
  }, [notifications]);

  const value = useMemo<NotificationContextValue>(
    () => ({
      notifications,
      unreadCount,
      loading,
      markRead,
      markAllRead,
    }),
    [notifications, unreadCount, loading, markRead, markAllRead]
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
};

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used inside NotificationProvider');
  }
  return ctx;
}
