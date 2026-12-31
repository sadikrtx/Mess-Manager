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
import {
  addDaysYMD,
  getDhakaNowHHMM,
  getTodayDhakaYMD,
} from '../lib/dateUtils';
import { normalizeBazarSettings } from '../lib/bazarEngine';
import { evaluateBookingReminders } from '../lib/bazarBookingEngine';
import { fetchMessBookings } from '../lib/bazarBookingService';
import { fetchBazarForRange } from '../lib/bazarService';
import { dutyForDate } from '../lib/dutyEngine';
import { fetchDutyOverrides } from '../lib/dutyService';
import {
  dispatchScheduledBazarReminder,
  markAllNotificationsRead,
  markNotificationRead,
  notifyTomorrowDuty,
  shouldShowNotification,
  subscribeUserNotifications,
  type UserNotification,
} from '../lib/notificationService';
import { normalizeMealSettings } from '../lib/mealEngine';
import { shouldTriggerAutoDailySurvey } from '../lib/mealRequestEngine';
import {
  expireStaleMealRequests,
  fetchMealSurveyByDate,
  fetchPendingMealRequests,
  startMealSurvey,
} from '../lib/mealRequestService';
import { isDemoMode } from '../lib/demoState';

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
  const { user, profile } = useAuth();
  const { selectedMess, archivedMesses, members, monthsByKey } = useMess();
  const { settings } = usePreferences();

  const [rawNotifications, setRawNotifications] = useState<UserNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const dutyCheckDoneRef = useRef<Set<string>>(new Set());
  const bookingReminderDoneRef = useRef<Set<string>>(new Set());
  const mealExpireDoneRef = useRef<Set<string>>(new Set());
  const autoSurveyDoneRef = useRef<Set<string>>(new Set());

  const uid = user?.uid ?? null;

  useEffect(() => {
    if (!uid || isDemoMode()) {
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
        const [overrides, bookings] = await Promise.all([
          fetchDutyOverrides(selectedMess.id),
          fetchMessBookings(selectedMess.id).catch(() => []),
        ]);
        const hasTomorrowBooking = bookings.some(
          (b) => b.date === tomorrowYMD && b.status !== 'cancelled'
        );
        const dutyTypes: ('bazar' | 'cleaning')[] = ['bazar', 'cleaning'];
        for (const dutyType of dutyTypes) {
          if (dutyType === 'bazar' && hasTomorrowBooking) continue;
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

  // Scheduled in-app bazar booking reminders (runs on mount + every 60s when active)
  useEffect(() => {
    if (
      !uid ||
      !selectedMess ||
      selectedMess.deactivated ||
      selectedMess.myStatus !== 'active' ||
      members.length === 0 ||
      settings.notifications.bazar === false
    ) {
      return;
    }

    const bazarCfg = normalizeBazarSettings(selectedMess.bazarSettings);
    if (!bazarCfg.reminderEnabled) return;

    let cancelled = false;
    const isManager =
      selectedMess.myRole === 'manager' && selectedMess.myStatus === 'active';

    const runCheck = async () => {
      if (cancelled) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      const todayYMD = getTodayDhakaYMD();
      const nowHHMM = getDhakaNowHHMM();

      try {
        const [bookings, todayEntries] = await Promise.all([
          fetchMessBookings(selectedMess.id),
          fetchBazarForRange(selectedMess.id, todayYMD, todayYMD).catch(() => []),
        ]);
        if (cancelled) return;

        const candidates = evaluateBookingReminders({
          messId: selectedMess.id,
          messName: selectedMess.name,
          todayYMD,
          nowHHMM,
          reminderEnabled: bazarCfg.reminderEnabled,
          reminderTimes: bazarCfg.reminderTimes,
          bookings,
          bazarEntries: todayEntries,
          members,
          viewerUid: uid,
          isManager,
        });

        for (const cand of candidates) {
          const dedupKey = `${uid}_${cand.id}`;
          if (bookingReminderDoneRef.current.has(dedupKey)) continue;
          const storageKey = `mm_bkrem_${dedupKey}`;
          try {
            if (localStorage.getItem(storageKey) === '1') {
              bookingReminderDoneRef.current.add(dedupKey);
              continue;
            }
          } catch {
            // Ignore storage errors
          }

          bookingReminderDoneRef.current.add(dedupKey);
          await dispatchScheduledBazarReminder({
            id: cand.id,
            userId: cand.recipientUid,
            actorUid: uid,
            messId: selectedMess.id,
            titleKey: cand.titleKey,
            titleBn: cand.titleBn,
            bodyBn: cand.bodyBn,
            dateYMD: cand.dateYMD,
            bookingId: cand.bookingId,
          });
          try {
            localStorage.setItem(storageKey, '1');
          } catch {
            // Ignore storage errors
          }
        }
      } catch {
        // Non-critical scheduled reminder check
      }
    };

    void runCheck();
    const timer = window.setInterval(() => {
      void runCheck();
    }, 60_000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [
    uid,
    selectedMess?.id,
    selectedMess?.name,
    selectedMess?.deactivated,
    selectedMess?.myStatus,
    selectedMess?.myRole,
    selectedMess?.bazarSettings,
    members,
    settings.notifications.bazar,
  ]);

  // Daily check to expire stale pending meal requests (2+ days past target endDate)
  useEffect(() => {
    if (
      !uid ||
      !selectedMess ||
      selectedMess.deactivated ||
      selectedMess.myStatus !== 'active' ||
      (typeof navigator !== 'undefined' && !navigator.onLine)
    ) {
      return;
    }

    const mealCfg = normalizeMealSettings(selectedMess.mealSettings);
    if (!mealCfg.autoExpireRequests) return;

    const todayYMD = getTodayDhakaYMD();
    const checkKey = `${uid}_${selectedMess.id}_${todayYMD}`;
    if (mealExpireDoneRef.current.has(checkKey)) return;
    const storageKey = `mm_meal_expire_${checkKey}`;
    try {
      if (localStorage.getItem(storageKey) === '1') {
        mealExpireDoneRef.current.add(checkKey);
        return;
      }
    } catch {
      // Ignore storage error
    }

    mealExpireDoneRef.current.add(checkKey);
    void (async () => {
      try {
        const pending = await fetchPendingMealRequests(selectedMess.id);
        await expireStaleMealRequests({
          messId: selectedMess.id,
          requests: pending,
          autoExpireEnabled: mealCfg.autoExpireRequests,
          todayYMD,
          actorUid: uid,
        });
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
    selectedMess?.deactivated,
    selectedMess?.myStatus,
    selectedMess?.mealSettings,
  ]);

  // Scheduled daily auto-survey trigger (runs on mount + every 60s when surveyAutoEnabled is ON)
  useEffect(() => {
    if (
      !uid ||
      !selectedMess ||
      selectedMess.deactivated ||
      selectedMess.myStatus !== 'active' ||
      members.length === 0
    ) {
      return;
    }

    const mealCfg = normalizeMealSettings(selectedMess.mealSettings);
    if (!mealCfg.surveyAutoEnabled) return;

    let cancelled = false;
    const actorName = profile?.name || user?.displayName || 'সদস্য';

    const runCheck = async () => {
      if (cancelled) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      const todayYMD = getTodayDhakaYMD();
      const nowHHMM = getDhakaNowHHMM();
      const tomorrowYMD = addDaysYMD(todayYMD, 1);
      const dedupKey = `${selectedMess.id}_${tomorrowYMD}`;
      if (autoSurveyDoneRef.current.has(dedupKey)) return;

      const decision = shouldTriggerAutoDailySurvey({
        settings: mealCfg,
        todayYMD,
        nowHHMM,
        existingSurveys: [],
        monthStartDay: selectedMess.monthStartDay,
        monthsByKey,
      });
      if (!decision.shouldTrigger) return;

      const storageKey = `mm_autosurvey_${dedupKey}`;
      try {
        if (localStorage.getItem(storageKey) === '1') {
          autoSurveyDoneRef.current.add(dedupKey);
          return;
        }
      } catch {
        // Ignore storage error
      }

      try {
        const existing = await fetchMealSurveyByDate(
          selectedMess.id,
          decision.targetDateYMD
        );
        if (cancelled) return;
        if (!existing) {
          await startMealSurvey({
            messId: selectedMess.id,
            messName: selectedMess.name,
            dateYMD: decision.targetDateYMD,
            autoTriggered: true,
            actorUid: uid,
            actorName,
            members,
          });
        }
        autoSurveyDoneRef.current.add(dedupKey);
        try {
          localStorage.setItem(storageKey, '1');
        } catch {
          // Ignore storage error
        }
      } catch {
        // Non-critical scheduled survey trigger
      }
    };

    void runCheck();
    const timer = window.setInterval(() => {
      void runCheck();
    }, 60_000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [
    uid,
    user?.displayName,
    profile?.name,
    selectedMess?.id,
    selectedMess?.name,
    selectedMess?.deactivated,
    selectedMess?.myStatus,
    selectedMess?.monthStartDay,
    selectedMess?.mealSettings,
    members,
    monthsByKey,
  ]);

  const archivedMessIdSet = useMemo(
    () => new Set(archivedMesses.map((m) => m.id)),
    [archivedMesses]
  );

  const notifications = useMemo(() => {
    const nowMs = Date.now();
    const seenIds = new Set<string>();
    const seenKeys = new Set<string>();
    const result: UserNotification[] = [];

    for (const n of rawNotifications) {
      if (
        !shouldShowNotification(
          n,
          settings.notifications,
          settings.notificationDisabledAt,
          nowMs
        )
      ) {
        continue;
      }
      if (seenIds.has(n.id)) continue;

      const targetMessId = n.link.messId || n.messId || '';
      const isPastMess =
        Boolean(targetMessId) && archivedMessIdSet.has(targetMessId);
      // Prompt 51: keep past-mess settlement receipts only; drop noisy operational rows
      if (isPastMess && n.type !== 'settlement') {
        continue;
      }

      const minuteBucket = Math.floor(n.createdAtMs / 60_000);
      const semanticKey = `${n.type}|${targetMessId}|${n.link.route ?? ''}|${n.titleKey ?? n.title}|${n.body.trim()}|${minuteBucket}`;
      if (seenKeys.has(semanticKey)) continue;

      seenIds.add(n.id);
      seenKeys.add(semanticKey);
      result.push(n);
    }

    return result;
  }, [
    rawNotifications,
    archivedMessIdSet,
    settings.notifications,
    settings.notificationDisabledAt,
  ]);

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
