import React, { useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUp,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  Loader2,
  Plus,
  RotateCcw,
  Settings,
  ShoppingBasket,
  Sparkles,
  UserMinus,
  UserX,
  X,
} from 'lucide-react';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  addDaysYMD,
  formatDisplayDate,
  formatShortDayMonth,
  getTodayDhakaYMD,
  isValidYMD,
} from '../lib/dateUtils';
import { formatDateHeaderLocalized, formatWeekdayLocalized } from '../lib/i18n';
import { notifyTomorrowDuty } from '../lib/notificationService';
import {
  buildDutyOverrideId,
  computeSkipOverride,
  computeUpcomingDutyDays,
  DUTY_TYPE_LABELS,
  getDutyTypeLabel,
  type DutyDayResolution,
  type DutyOverride,
  type DutySettings,
  type DutyType,
} from '../lib/dutyEngine';
import {
  markDutyDoneForDate,
  skipDutyForDate,
  subscribeDutyOverrides,
  swapDutyDays,
  updateMessDutySettings,
} from '../lib/dutyService';
import { isDateInClosure, type MessClosure } from '../lib/prayerHolidayEngine';
import { subscribeMessClosures } from '../lib/prayerHolidayService';

function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

export const DutyRosterPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const { selectedMess, members, messesLoading, patchLocalMess } = useMess();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();
  const isOnline = useOnlineStatus();
  const navigate = useNavigate();
  const location = useLocation();

  const [activeType, setActiveType] = useState<DutyType>('bazar');
  const [overrides, setOverrides] = useState<DutyOverride[]>([]);
  const [loadingOverrides, setLoadingOverrides] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [messClosures, setMessClosures] = useState<MessClosure[]>([]);

  // Action states
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [skipConfirmDay, setSkipConfirmDay] = useState<DutyDayResolution | null>(null);
  const [swapModalOpen, setSwapModalOpen] = useState(false);
  const [swapDateA, setSwapDateA] = useState<string>('');
  const [swapDateB, setSwapDateB] = useState<string>('');
  const [swapping, setSwapping] = useState(false);

  // Manager settings editor state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftEnabled, setDraftEnabled] = useState(true);
  const [draftParticipants, setDraftParticipants] = useState<string[]>([]);
  const [draftStartDate, setDraftStartDate] = useState('');
  const [draftStartIndex, setDraftStartIndex] = useState(0);
  const [savingSettings, setSavingSettings] = useState(false);

  const todayYMD = getTodayDhakaYMD();

  const isActiveManager = Boolean(
    selectedMess &&
      selectedMess.myRole === 'manager' &&
      selectedMess.myStatus === 'active'
  );
  const isLeftMember = Boolean(selectedMess && selectedMess.myStatus === 'left');

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  const membersById = useMemo(() => {
    const map = new Map<string, (typeof members)[number]>();
    for (const m of members) map.set(m.id, m);
    return map;
  }, [members]);

  const myMember = useMemo(
    () => (user ? members.find((m) => m.uid === user.uid || m.id === user.uid) ?? null : null),
    [members, user]
  );

  const isMyMemberId = (id: string | null | undefined) => {
    if (!id || !user) return false;
    if (id === user.uid) return true;
    if (myMember && (id === myMember.id || (myMember.previousMemberId && id === myMember.previousMemberId))) {
      return true;
    }
    return false;
  };

  // Subscribe to duty overrides (active members only; left members cannot read dutyOverrides)
  useEffect(() => {
    if (!selectedMess || !user || isLeftMember) {
      setOverrides([]);
      setLoadingOverrides(false);
      return;
    }

    setLoadingOverrides(true);
    setLoadError(false);

    const unsub = subscribeDutyOverrides(
      selectedMess.id,
      (list) => {
        setOverrides(list);
        setLoadingOverrides(false);
        setLoadError(false);
      },
      (err) => {
        console.error('Failed to subscribe duty overrides:', err);
        setLoadError(true);
        setLoadingOverrides(false);
      }
    );

    const unsubClosures = subscribeMessClosures({
      messId: selectedMess.id,
      onData: (list) => setMessClosures(list),
      onError: () => {},
    });

    return () => {
      unsub();
      unsubClosures();
    };
  }, [selectedMess?.id, user?.uid, isLeftMember]);

  // If member is viewing cleaning tab and manager disables cleaning, bounce back to bazar
  useEffect(() => {
    if (
      selectedMess &&
      !isActiveManager &&
      activeType === 'cleaning' &&
      !selectedMess.dutySettings.cleaning.enabled
    ) {
      setActiveType('bazar');
    }
  }, [selectedMess, isActiveManager, activeType]);

  // Sync draft editor whenever selectedMess or activeType changes
  useEffect(() => {
    if (!selectedMess) return;
    const cfg = selectedMess.dutySettings[activeType];
    setDraftEnabled(cfg.enabled);
    // Keep only still-active members in draft list for editing
    const activeSet = new Set(activeMembers.map((m) => m.id));
    setDraftParticipants(cfg.participantIds.filter((id) => activeSet.has(id)));
    setDraftStartDate(cfg.startDate || todayYMD);
    setDraftStartIndex(cfg.startIndex || 0);
  }, [selectedMess?.id, selectedMess?.dutySettings, activeType, activeMembers, todayYMD]);

  const overridesByKey = useMemo(() => {
    const map = new Map<string, DutyOverride>();
    for (const o of overrides) {
      map.set(buildDutyOverrideId(o.date, o.type), o);
    }
    return map;
  }, [overrides]);

  // Today + next 7 days (8 days total) computed via the SINGLE shared dutyForDate engine
  const upcomingDays = useMemo(() => {
    if (!selectedMess) return [];
    return computeUpcomingDutyDays({
      type: activeType,
      startYMD: todayYMD,
      count: 8,
      dutySettings: selectedMess.dutySettings,
      members,
      overrides,
      todayYMD,
    });
  }, [selectedMess, activeType, todayYMD, members, overrides]);

  const todayDuty = upcomingDays[0] ?? null;
  const nextSevenDays = upcomingDays.slice(1);

  const currentConfig = selectedMess?.dutySettings[activeType] ?? null;

  const activeRotationMembers = useMemo(() => {
    if (!currentConfig) return [];
    return currentConfig.participantIds
      .map((id) => membersById.get(id))
      .filter((m): m is NonNullable<typeof m> => Boolean(m && m.status === 'active'));
  }, [currentConfig, membersById]);

  const openSettingsEditor = () => {
    if (!selectedMess) return;
    const cfg = selectedMess.dutySettings[activeType];
    const activeSet = new Set(activeMembers.map((m) => m.id));
    setDraftEnabled(cfg.enabled);
    setDraftParticipants(cfg.participantIds.filter((id) => activeSet.has(id)));
    setDraftStartDate(cfg.startDate || todayYMD);
    setDraftStartIndex(cfg.startIndex || 0);
    setSettingsOpen(true);
  };

  const handleAddAllActive = () => {
    setDraftParticipants(activeMembers.map((m) => m.id));
    setDraftStartIndex(0);
  };

  const handleToggleParticipant = (memberId: string) => {
    setDraftParticipants((prev) => {
      if (prev.includes(memberId)) {
        const next = prev.filter((id) => id !== memberId);
        if (draftStartIndex >= next.length) {
          setDraftStartIndex(0);
        }
        return next;
      }
      return [...prev, memberId];
    });
  };

  const handleMoveParticipant = (index: number, direction: -1 | 1) => {
    setDraftParticipants((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleSaveSettings = async (resetToToday = false) => {
    if (!selectedMess || !user || savingSettings) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setSavingSettings(true);

    const cleanParticipantIds = Array.from(
      new Set(draftParticipants.filter((id) => typeof id === 'string' && id.trim().length > 0))
    ).slice(0, 100);
    const safeStartDate = resetToToday
      ? todayYMD
      : isValidYMD(draftStartDate)
        ? draftStartDate
        : todayYMD;
    const safeStartIndex =
      cleanParticipantIds.length > 0
        ? Math.min(cleanParticipantIds.length - 1, Math.max(0, Math.floor(draftStartIndex)))
        : 0;

    const sanitizeSibling = (cfg: DutySettings['bazar']) => {
      const ids = Array.from(
        new Set(cfg.participantIds.filter((id) => typeof id === 'string' && id.trim().length > 0))
      ).slice(0, 100);
      return {
        enabled: Boolean(cfg.enabled),
        participantIds: ids,
        startDate: isValidYMD(cfg.startDate) ? cfg.startDate : todayYMD,
        startIndex:
          ids.length > 0
            ? Math.min(ids.length - 1, Math.max(0, Math.floor(cfg.startIndex || 0)))
            : 0,
      };
    };

    const nextSettings: DutySettings = {
      bazar: sanitizeSibling(selectedMess.dutySettings.bazar),
      cleaning: sanitizeSibling(selectedMess.dutySettings.cleaning),
      [activeType]: {
        enabled: Boolean(draftEnabled),
        participantIds: cleanParticipantIds,
        startDate: safeStartDate,
        startIndex: resetToToday ? 0 : safeStartIndex,
      },
    };

    const dutyLabel = DUTY_TYPE_LABELS[activeType];
    const auditText = resetToToday
      ? `${dutyLabel} রোস্টার আজ থেকে রিসেট করেছেন`
      : `${dutyLabel} রোস্টার সেটিংস বদলেছেন (${draftEnabled ? 'চালু' : 'বন্ধ'}, ${cleanParticipantIds.length} জন)`;

    try {
      await updateMessDutySettings({
        messId: selectedMess.id,
        dutySettings: nextSettings,
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || 'ম্যানেজার',
        auditText,
      });
      patchLocalMess(selectedMess.id, { dutySettings: nextSettings });
      const tomorrowYMD = addDaysYMD(todayYMD, 1);
      const tomorrowResolution = computeUpcomingDutyDays({
        type: activeType,
        startYMD: tomorrowYMD,
        count: 1,
        dutySettings: nextSettings,
        members,
        overrides,
        todayYMD,
      })[0];
      if (tomorrowResolution?.member && !tomorrowResolution.member.isOffline && tomorrowResolution.member.uid) {
        void notifyTomorrowDuty({
          messId: selectedMess.id,
          recipientUid: tomorrowResolution.member.uid,
          actorUid: user.uid,
          dutyType: activeType,
          tomorrowYMD,
          messName: selectedMess.name,
        });
      }
      setSettingsOpen(false);
      showToast(resetToToday ? bi('রোস্টার রিসেট হয়েছে ✓', 'Roster reset ✓') : bi('রোস্টার সংরক্ষণ হয়েছে ✓', 'Roster saved ✓'));
    } catch (err) {
      console.error('Update duty settings failed:', err);
      const raw = err instanceof Error ? err.message : '';
      const isDenied = raw.toLowerCase().includes('permission');
      showToast(
        isDenied
          ? bi('রোস্টার সংরক্ষণের অনুমতি মেলেনি। পৃষ্ঠাটি রিফ্রেশ করে আবার চেষ্টা করুন।', 'Permission denied saving roster. Please refresh and try again.')
          : bi('রোস্টার সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।', 'Could not save roster.'),
        'error'
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleToggleDone = async (day: DutyDayResolution) => {
    if (!selectedMess || !user || !day.memberId || busyKey) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    const key = buildDutyOverrideId(day.date, day.type);
    setBusyKey(key);
    try {
      await markDutyDoneForDate({
        messId: selectedMess.id,
        resolution: day,
        existingOverride: overridesByKey.get(key) ?? null,
        done: !day.done,
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || 'সদস্য',
        actorRole: isActiveManager ? 'manager' : 'member',
      });
      showToast(!day.done ? bi('ডিউটি শেষ চিহ্নিত হয়েছে ✓', 'Duty marked done ✓') : bi('শেষ চিহ্ন সরানো হয়েছে', 'Done mark removed'));
    } catch (err) {
      console.error('Mark duty done failed:', err);
      showToast(bi('আপডেট করা যায়নি। আবার চেষ্টা করুন।', 'Could not update. Try again.'), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmSkip = async () => {
    if (!selectedMess || !user || !skipConfirmDay || busyKey) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    const key = buildDutyOverrideId(skipConfirmDay.date, skipConfirmDay.type);
    setBusyKey(key);
    try {
      const { nextMemberId } = await skipDutyForDate({
        messId: selectedMess.id,
        resolution: skipConfirmDay,
        existingOverride: overridesByKey.get(key) ?? null,
        membersById,
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || 'সদস্য',
        actorRole: isActiveManager ? 'manager' : 'member',
      });
      const tomorrowYMD = addDaysYMD(todayYMD, 1);
      if (skipConfirmDay.date === tomorrowYMD && nextMemberId) {
        const nextMem = membersById.get(nextMemberId);
        if (nextMem && !nextMem.isOffline && nextMem.uid) {
          void notifyTomorrowDuty({
            messId: selectedMess.id,
            recipientUid: nextMem.uid,
            actorUid: user.uid,
            dutyType: skipConfirmDay.type,
            tomorrowYMD,
            messName: selectedMess.name,
          });
        }
      }
      setSkipConfirmDay(null);
      if (nextMemberId) {
        const nextName = membersById.get(nextMemberId)?.name ?? bi('পরের সদস্য', 'next member');
        showToast(bi(`ডিউটি ${nextName}-এর কাছে গেছে ✓`, `Duty assigned to ${nextName} ✓`));
      } else {
        showToast(bi('আজ ডিউটির কেউ নেই', 'No one on duty for this day'));
      }
    } catch (err) {
      console.error('Skip duty failed:', err);
      showToast(bi('স্কিপ করা যায়নি। আবার চেষ্টা করুন।', 'Could not skip duty.'), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const openSwapModal = (preselectDate?: string) => {
    const swappable = upcomingDays.filter((d) => d.memberId !== null);
    if (swappable.length < 2) {
      showToast(bi('বদল করার জন্য কমপক্ষে দুটি নির্ধারিত দিন লাগবে।', 'At least two scheduled days are needed to swap.'), 'error');
      return;
    }
    const first =
      preselectDate && swappable.some((d) => d.date === preselectDate)
        ? preselectDate
        : swappable[0].date;
    const second =
      swappable.find((d) => d.date !== first)?.date ?? swappable[1].date;
    setSwapDateA(first);
    setSwapDateB(second);
    setSwapModalOpen(true);
  };

  const handleConfirmSwap = async () => {
    if (!selectedMess || !user || swapping) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    const dayA = upcomingDays.find((d) => d.date === swapDateA);
    const dayB = upcomingDays.find((d) => d.date === swapDateB);
    if (!dayA || !dayB || !dayA.memberId || !dayB.memberId || dayA.date === dayB.date) {
      showToast(bi('দুটি আলাদা নির্ধারিত দিন বেছে নিন।', 'Pick two different scheduled days.'), 'error');
      return;
    }

    setSwapping(true);
    try {
      await swapDutyDays({
        messId: selectedMess.id,
        type: activeType,
        dayA,
        dayB,
        overrideA: overridesByKey.get(buildDutyOverrideId(dayA.date, activeType)) ?? null,
        overrideB: overridesByKey.get(buildDutyOverrideId(dayB.date, activeType)) ?? null,
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || 'ম্যানেজার',
      });
      const tomorrowYMD = addDaysYMD(todayYMD, 1);
      const newTomorrowMemberId =
        dayA.date === tomorrowYMD
          ? dayB.memberId
          : dayB.date === tomorrowYMD
            ? dayA.memberId
            : null;
      if (newTomorrowMemberId) {
        const mem = membersById.get(newTomorrowMemberId);
        if (mem && !mem.isOffline && mem.uid) {
          void notifyTomorrowDuty({
            messId: selectedMess.id,
            recipientUid: mem.uid,
            actorUid: user.uid,
            dutyType: activeType,
            tomorrowYMD,
            messName: selectedMess.name,
          });
        }
      }
      setSwapModalOpen(false);
      showToast(bi('ডিউটি বদল হয়েছে ✓', 'Duty swapped ✓'));
    } catch (err) {
      console.error('Swap duty days failed:', err);
      showToast(bi('ডিউটি বদল করা যায়নি। আবার চেষ্টা করুন।', 'Could not swap duties.'), 'error');
    } finally {
      setSwapping(false);
    }
  };

  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-32 rounded-lg bg-[#EAF4EE] animate-pulse" />
        </header>
        <main className="max-w-[1280px] w-full mx-auto px-4 py-6 space-y-3">
          <div className="h-36 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
          <div className="h-48 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse" />
        </main>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!selectedMess) {
    return <Navigate to="/app" replace />;
  }

  const messQuery = '';

  // Hidden completely for left members
  if (isLeftMember) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
        <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4]">
          <div className="max-w-[1280px] h-full mx-auto px-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate(`/app${messQuery}`)}
              aria-label={t('common.back')}
              className="w-10 h-10 -ml-2 rounded-xl hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-lg font-bold text-[#14201A]">{bi('ডিউটি রোস্টার', 'Duty Roster')}</h1>
          </div>
        </header>
        <main className="max-w-[1280px] w-full mx-auto px-4 py-8">
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-8 text-center space-y-3">
            <span className="w-12 h-12 mx-auto rounded-2xl bg-[#F1F5F2] text-[#5B6B62] flex items-center justify-center">
              <ClipboardList className="w-6 h-6" />
            </span>
            <h2 className="text-base font-bold text-[#14201A]">
              {bi('ডিউটি রোস্টার দেখানো হচ্ছে না', 'Duty roster unavailable')}
            </h2>
            <p className="text-sm text-[#5B6B62] max-w-sm mx-auto">
              {bi('ছেড়ে যাওয়া সদস্যদের জন্য বর্তমান ডিউটি রোস্টার প্রযোজ্য নয়।', 'Current duty roster is not shown for left members.')}
            </p>
          </section>
        </main>
      </div>
    );
  }

  const showCleaningTab =
    isActiveManager || selectedMess.dutySettings.cleaning.enabled;
  const skipPreview = skipConfirmDay ? computeSkipOverride(skipConfirmDay) : null;
  const skipNextName = skipPreview?.nextMemberId
    ? (membersById.get(skipPreview.nextMemberId)?.name ?? bi('পরের সদস্য', 'next member'))
    : null;

  const isRosterConfigured = Boolean(todayDuty && todayDuty.configured);
  const isTodayMine = Boolean(todayDuty && isMyMemberId(todayDuty.memberId));

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col">
      {/* Sticky Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:static z-30 h-16 lg:h-auto bg-white lg:bg-transparent border-b lg:border-b-0 border-[#E3E9E4]">
        <div className="max-w-[1280px] h-full mx-auto px-4 sm:px-6 xl:px-8 lg:pt-4 flex items-center justify-between lg:justify-end gap-3">
          <div className="flex lg:hidden items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate(`/app${messQuery}`)}
              aria-label={t('common.back')}
              className="w-10 h-10 -ml-2 rounded-xl hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-[#14201A] leading-tight truncate">
                {bi('ডিউটি রোস্টার', 'Duty Roster')}
              </h1>
              <p className="text-xs font-medium text-[#5B6B62] truncate">
                {selectedMess.name}
              </p>
            </div>
          </div>

          {isActiveManager && (
            <button
              type="button"
              onClick={openSettingsEditor}
              disabled={!isOnline}
              title={!isOnline ? t('common.offlineDisabled') : undefined}
              className="min-h-[40px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B]/40 hover:bg-[#EAF4EE]/50 text-sm font-semibold text-[#14201A] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Settings className="w-4 h-4 text-[#0B5D3B]" />
              <span>{t('nav.settings')}</span>
            </button>
          )}
        </div>
      </header>

      <OfflineBanner />

      <main className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 xl:px-8 py-5 pb-12 space-y-5">
        {/* Duty Type Tabs */}
        {showCleaningTab && (
          <div
            role="tablist"
            aria-label={bi('ডিউটির ধরন', 'Duty type')}
            className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-white border border-[#E3E9E4]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeType === 'bazar'}
              onClick={() => setActiveType('bazar')}
              className={`min-h-[44px] rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                activeType === 'bazar'
                  ? 'bg-[#0B5D3B] text-white'
                  : 'text-[#5B6B62] hover:bg-[#F7F8F5] hover:text-[#14201A]'
              }`}
            >
              <ShoppingBasket className="w-4 h-4" />
              <span>{getDutyTypeLabel('bazar', lang)}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeType === 'cleaning'}
              onClick={() => setActiveType('cleaning')}
              className={`min-h-[44px] rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                activeType === 'cleaning'
                  ? 'bg-[#0B5D3B] text-white'
                  : 'text-[#5B6B62] hover:bg-[#F7F8F5] hover:text-[#14201A]'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>{getDutyTypeLabel('cleaning', lang)}</span>
              {!selectedMess.dutySettings.cleaning.enabled && (
                <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-1.5 py-0.5 text-[10px] font-semibold">
                  {bi('বন্ধ', 'Off')}
                </span>
              )}
            </button>
          </div>
        )}

        {loadingOverrides && (
          <div className="rounded-2xl bg-white border border-[#E3E9E4] p-8 flex flex-col items-center justify-center gap-3 text-[#5B6B62]">
            <Loader2 className="w-6 h-6 animate-spin text-[#0B5D3B]" />
            <p className="text-sm font-medium">{bi('ডিউটি রোস্টার লোড হচ্ছে...', 'Loading duty roster...')}</p>
          </div>
        )}

        {loadError && (
          <div
            role="alert"
            className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/25 p-5 flex items-start gap-2.5 text-[#DC2626]"
          >
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <p className="text-sm font-semibold">
              {bi('ডিউটি রোস্টার লোড করা যায়নি। আবার চেষ্টা করুন।', 'Could not load duty roster. Please try again.')}
            </p>
          </div>
        )}

        {/* Unconfigured / Disabled Empty State */}
        {!loadingOverrides && !loadError && !isRosterConfigured && (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-7 text-center space-y-3">
            <span className="w-12 h-12 mx-auto rounded-2xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center">
              {activeType === 'bazar' ? (
                <ShoppingBasket className="w-6 h-6" />
              ) : (
                <Sparkles className="w-6 h-6" />
              )}
            </span>
            <h2 className="text-base sm:text-lg font-bold text-[#14201A]">
              {!currentConfig?.enabled
                ? bi(`${getDutyTypeLabel(activeType, 'bn')} এখন বন্ধ আছে`, `${getDutyTypeLabel(activeType, 'en')} is turned off`)
                : bi(`${getDutyTypeLabel(activeType, 'bn')} রোস্টার এখনো সেট করা হয়নি`, `${getDutyTypeLabel(activeType, 'en')} roster not set yet`)}
            </h2>
            <p className="text-xs sm:text-sm text-[#5B6B62] max-w-sm mx-auto leading-relaxed">
              {isActiveManager
                ? bi('সদস্যদের তালিকা ও ক্রম ঠিক করে দিলে প্রতিদিন কার পালা তা সবাই হোমে দেখতে পাবে।', 'Set the member list and order so everyone can see daily duty on Home.')
                : bi('ম্যানেজার রোস্টার সেট করলে এখানে প্রতিদিনের ডিউটি দেখা যাবে।', 'Daily duties will appear here once the manager sets up the roster.')}
            </p>
            {isActiveManager && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={openSettingsEditor}
                  className="min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{bi('রোস্টার সেট করুন', 'Set up roster')}</span>
                </button>
              </div>
            )}
          </section>
        )}

        {/* Configured Roster View */}
        {!loadingOverrides && !loadError && isRosterConfigured && todayDuty && (
          <>
            {/* 1. Big Today Card */}
            <section
              className={`rounded-2xl bg-white shadow-soft p-5 sm:p-6 space-y-4 ${
                isTodayMine
                  ? 'border-2 border-[#0B5D3B]'
                  : 'border border-[#E3E9E4]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-[#0B5D3B] uppercase tracking-wide">
                    {activeType === 'bazar'
                      ? bi('আজকের বাজার ডিউটি', "Today's bazar duty")
                      : bi('আজকের পরিষ্কার ডিউটি', "Today's cleaning duty")}
                  </div>
                  <div className="text-sm font-semibold text-[#5B6B62] tabular-nums mt-0.5">
                    {formatDateHeaderLocalized(todayYMD, lang)}
                  </div>
                </div>

                {isTodayMine && (
                  <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-3 py-1 text-xs font-bold">
                    {bi('আমার ডিউটি', 'My duty')}
                  </span>
                )}
              </div>

              {todayDuty.beforeStart ? (
                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 text-sm text-[#5B6B62] font-medium">
                  {bi(
                    `রোস্টার শুরু হবে ${formatDisplayDate(currentConfig?.startDate)} থেকে।`,
                    `Roster starts on ${formatDisplayDate(currentConfig?.startDate)}.`
                  )}
                </div>
              ) : todayDuty.allSkipped ? (
                <div className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/30 p-4 flex items-center gap-3 text-[#92400E]">
                  <UserX className="w-5 h-5 shrink-0 text-[#D97706]" />
                  <div>
                    <div className="text-base font-bold">{bi('আজ ডিউটির কেউ নেই', 'No one on duty today')}</div>
                    <div className="text-xs text-[#92400E]/85 mt-0.5">
                      {bi('সবাই আজ স্কিপ করেছেন। আগামীকাল থেকে রোটেশন স্বাভাবিকভাবে চলবে।', 'Everyone skipped today. Rotation will resume normally tomorrow.')}
                    </div>
                  </div>
                </div>
              ) : todayDuty.member ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    {todayDuty.member.photoURL ? (
                      <img
                        src={todayDuty.member.photoURL}
                        alt={todayDuty.member.name}
                        className="w-14 h-14 rounded-2xl object-cover border border-[#E3E9E4] shrink-0"
                      />
                    ) : (
                      <span className="w-14 h-14 rounded-2xl bg-[#0B5D3B] text-white text-lg font-bold flex items-center justify-center shrink-0">
                        {getInitials(todayDuty.member.name)}
                      </span>
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xl font-bold text-[#14201A] truncate">
                          {todayDuty.member.name}
                        </span>
                        {todayDuty.member.isOffline && (
                          <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2 py-0.5 text-[11px] font-semibold">
                            {t('common.offline')}
                          </span>
                        )}
                      </div>
                      {todayDuty.note && (
                        <p className="text-xs text-[#5B6B62] mt-0.5 break-words">
                          {todayDuty.note}
                        </p>
                      )}
                    </div>
                  </div>

                  {todayDuty.done && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-3 py-1.5 text-xs font-bold shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                      {bi('শেষ ✓', 'Done ✓')}
                    </span>
                  )}
                </div>
              ) : null}

              {/* Action Buttons on Today Card */}
              {!todayDuty.beforeStart && !todayDuty.allSkipped && todayDuty.memberId && (
                <>
                  {(isActiveManager || isTodayMine) && (
                    <div className="pt-2 border-t border-[#E3E9E4] flex flex-wrap gap-2.5">
                      {(!todayDuty.done || isActiveManager) && (
                        <button
                          type="button"
                          disabled={
                            busyKey === buildDutyOverrideId(todayDuty.date, todayDuty.type)
                          }
                          onClick={() => void handleToggleDone(todayDuty)}
                          className={`flex-1 min-w-[140px] min-h-[48px] px-4 rounded-xl font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer ${
                            todayDuty.done
                              ? 'bg-[#F7F8F5] border border-[#E3E9E4] text-[#5B6B62] hover:bg-[#EAF4EE]/50'
                              : 'bg-[#0B5D3B] hover:bg-[#063D27] text-white'
                          }`}
                        >
                          {busyKey ===
                          buildDutyOverrideId(todayDuty.date, todayDuty.type) ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Check className="w-4 h-4" />
                          )}
                          <span>
                            {todayDuty.done
                              ? bi('শেষ চিহ্ন সরান', 'Unmark done')
                              : bi('ডিউটি শেষ ✓', 'Mark done ✓')}
                          </span>
                        </button>
                      )}

                      {!todayDuty.done && (
                        <button
                          type="button"
                          disabled={
                            busyKey === buildDutyOverrideId(todayDuty.date, todayDuty.type)
                          }
                          onClick={() => setSkipConfirmDay(todayDuty)}
                          className="flex-1 min-w-[130px] min-h-[48px] px-4 rounded-xl border border-[#D97706]/40 bg-[#FFFBEB] hover:bg-[#FEF3C7] text-[#92400E] font-bold text-sm inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
                        >
                          <UserMinus className="w-4 h-4" />
                          <span>{bi('আজ পারব না', 'Skip today')}</span>
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>

            {/* 2. Next 7 Days List */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#0B5D3B]" />
                  <h2 className="text-base font-bold text-[#14201A]">{bi('আগামী ৭ দিন', 'Next 7 days')}</h2>
                </div>
                {isActiveManager && (
                  <button
                    type="button"
                    onClick={() => openSwapModal()}
                    className="min-h-[36px] px-3 rounded-xl bg-[#EAF4EE] hover:bg-[#0B5D3B] text-[#0B5D3B] hover:text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>{bi('দুই দিন বদলান', 'Swap days')}</span>
                  </button>
                )}
              </div>

              <div className="divide-y divide-[#E3E9E4]">
                {nextSevenDays.map((day) => {
                  const isMine = isMyMemberId(day.memberId);
                  const closureForDay = isDateInClosure(day.date, messClosures);
                  const dutySkippedByClosure = Boolean(closureForDay?.skipBazarDuty);
                  const canSkip =
                    !dutySkippedByClosure &&
                    !day.done &&
                    !day.allSkipped &&
                    !day.beforeStart &&
                    Boolean(day.memberId) &&
                    (isActiveManager || isMine);

                  return (
                    <div
                      key={day.date}
                      className={`px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 ${
                        dutySkippedByClosure ? 'bg-[#FFF7ED]/70' : isMine ? 'bg-[#EAF4EE]/45' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-16 shrink-0">
                          <div className="text-xs sm:text-sm font-bold text-[#14201A] tabular-nums">
                            {formatShortDayMonth(day.date)}
                          </div>
                          <div className="text-[11px] font-medium text-[#5B6B62]">
                            {formatWeekdayLocalized(day.date, lang)}
                          </div>
                        </div>

                        {dutySkippedByClosure ? (
                          <span className="text-xs font-bold text-[#C2410C]">
                            {bi(
                              `মেস বন্ধ (${closureForDay?.title}) — ডিউটি বাদ`,
                              `Mess closed (${closureForDay?.title}) — skipped`
                            )}
                          </span>
                        ) : day.beforeStart ? (
                          <span className="text-xs text-[#5B6B62]">{bi('শুরু হয়নি', 'Not started')}</span>
                        ) : day.allSkipped ? (
                          <span className="text-xs font-semibold text-[#B45309]">
                            {bi('ডিউটির কেউ নেই', 'No one on duty')}
                          </span>
                        ) : day.member ? (
                          <div className="flex items-center gap-2.5 min-w-0">
                            {day.member.photoURL ? (
                              <img
                                src={day.member.photoURL}
                                alt={day.member.name}
                                className="w-9 h-9 rounded-full object-cover border border-[#E3E9E4] shrink-0"
                              />
                            ) : (
                              <span
                                className={`w-9 h-9 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${
                                  isMine
                                    ? 'bg-[#0B5D3B] text-white'
                                    : 'bg-[#F1F5F2] text-[#14201A]'
                                }`}
                              >
                                {getInitials(day.member.name)}
                              </span>
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-bold text-[#14201A] truncate">
                                  {day.member.name}
                                </span>
                                {isMine && (
                                  <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2 py-0.5 text-[10px] font-bold">
                                    {bi('আমার', 'Mine')}
                                  </span>
                                )}
                                {day.isSwapped && (
                                  <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] px-2 py-0.5 text-[10px] font-semibold">
                                    {bi('বদলানো', 'Swapped')}
                                  </span>
                                )}
                                {day.done && (
                                  <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2 py-0.5 text-[10px] font-bold">
                                    {bi('শেষ ✓', 'Done ✓')}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isActiveManager && day.memberId && (
                          <button
                            type="button"
                            onClick={() => openSwapModal(day.date)}
                            aria-label={bi('দিন বদলান', 'Swap day')}
                            title={bi('দিন বদলান', 'Swap day')}
                            className="w-9 h-9 rounded-xl border border-[#E3E9E4] hover:bg-[#EAF4EE] text-[#5B6B62] hover:text-[#0B5D3B] flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <ArrowLeftRight className="w-4 h-4" />
                          </button>
                        )}
                        {canSkip && (
                          <button
                            type="button"
                            onClick={() => setSkipConfirmDay(day)}
                            className="min-h-[36px] px-2.5 rounded-xl border border-[#D97706]/35 bg-[#FFFBEB] hover:bg-[#FEF3C7] text-[#92400E] text-xs font-bold transition-colors cursor-pointer"
                          >
                            {bi('পারব না', 'Skip')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 3. Full Rotation Order List */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[#14201A]">
                    {bi('রোটেশনের ক্রম (প্রতিদিন একজন)', 'Rotation order (1 per day)')}
                  </h2>
                  <p className="text-xs text-[#5B6B62] tabular-nums mt-0.5">
                    {bi(
                      `মোট ${activeRotationMembers.length} জন · শুরু: ${formatDisplayDate(currentConfig?.startDate)}`,
                      `Total ${activeRotationMembers.length} · Starts: ${formatDisplayDate(currentConfig?.startDate)}`
                    )}
                  </p>
                </div>
                {isActiveManager && (
                  <button
                    type="button"
                    onClick={openSettingsEditor}
                    className="text-xs font-bold text-[#0B5D3B] hover:underline cursor-pointer"
                  >
                    {bi('ক্রম বদলান', 'Edit order')}
                  </button>
                )}
              </div>

              <ol className="divide-y divide-[#E3E9E4]">
                {activeRotationMembers.map((m, idx) => {
                  const isToday = todayDuty.memberId === m.id;
                  return (
                    <li
                      key={m.id}
                      className="px-5 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-6 text-xs font-bold text-[#5B6B62] tabular-nums">
                          {idx + 1}.
                        </span>
                        {m.photoURL ? (
                          <img
                            src={m.photoURL}
                            alt={m.name}
                            className="w-8 h-8 rounded-full object-cover shrink-0"
                          />
                        ) : (
                          <span className="w-8 h-8 rounded-full bg-[#EAF4EE] text-[#0B5D3B] text-xs font-bold flex items-center justify-center shrink-0">
                            {getInitials(m.name)}
                          </span>
                        )}
                        <span className="text-sm font-semibold text-[#14201A] truncate">
                          {m.name}
                        </span>
                        {m.isOffline && (
                          <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2 py-0.5 text-[10px] font-semibold">
                            {t('common.offline')}
                          </span>
                        )}
                      </div>
                      {isToday && (
                        <span className="rounded-full bg-[#0B5D3B] text-white px-2.5 py-0.5 text-[11px] font-bold shrink-0">
                          {t('common.today')}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>
          </>
        )}
      </main>

      {/* Skip Confirmation Modal */}
      {skipConfirmDay && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="skip-duty-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyKey) setSkipConfirmDay(null);
          }}
        >
          <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-6 pb-8 sm:p-6 space-y-4">
            <h3 id="skip-duty-title" className="text-lg font-bold text-[#14201A]">
              {skipConfirmDay.date === todayYMD
                ? bi('আজকের ডিউটি স্কিপ করবেন?', "Skip today's duty?")
                : bi(
                    `${formatShortDayMonth(skipConfirmDay.date)}-এর ডিউটি স্কিপ করবেন?`,
                    `Skip duty for ${formatShortDayMonth(skipConfirmDay.date)}?`
                  )}
            </h3>
            <p className="text-sm text-[#5B6B62] leading-relaxed">
              {skipNextName ? (
                lang === 'en' ? (
                  <>
                    This day&apos;s duty will pass to{' '}
                    <strong className="text-[#14201A]">{skipNextName}</strong>, and the rotation will continue from the next person afterward.
                  </>
                ) : (
                  <>
                    এই দিনের ডিউটি{' '}
                    <strong className="text-[#14201A]">{skipNextName}</strong>-এর কাছে
                    যাবে এবং পরের দিন থেকে রোটেশন তাঁর পরের সদস্য থেকে চলবে।
                  </>
                )
              ) : lang === 'en' ? (
                <>
                  Everyone else has already skipped. Skipping now will mark this day as{' '}
                  <strong className="text-[#92400E]">“No one on duty”</strong>.
                </>
              ) : (
                <>
                  সবাই ইতিমধ্যে স্কিপ করেছেন। এটি স্কিপ করলে এই দিনে{' '}
                  <strong className="text-[#92400E]">“আজ ডিউটির কেউ নেই”</strong>{' '}
                  দেখাবে।
                </>
              )}
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() => void handleConfirmSkip()}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {busyKey && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bi('হ্যাঁ, স্কিপ করুন', 'Yes, skip')}</span>
              </button>
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() => setSkipConfirmDay(null)}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manager Swap Two Days Modal */}
      {swapModalOpen && isActiveManager && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="swap-duty-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !swapping) setSwapModalOpen(false);
          }}
        >
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E3E9E4]">
              <h3 id="swap-duty-title" className="text-lg font-bold text-[#14201A]">
                {bi('দুই দিনের ডিউটি বদলান', 'Swap two duty days')}
              </h3>
              <button
                type="button"
                disabled={swapping}
                onClick={() => setSwapModalOpen(false)}
                aria-label={t('common.close')}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="swap-day-a"
                  className="block text-sm font-semibold text-[#14201A] mb-1.5"
                >
                  {bi('প্রথম দিন', 'First day')}
                </label>
                <select
                  id="swap-day-a"
                  value={swapDateA}
                  onChange={(e) => setSwapDateA(e.target.value)}
                  disabled={swapping}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                >
                  {upcomingDays
                    .filter((d) => d.memberId !== null)
                    .map((d) => (
                      <option key={d.date} value={d.date}>
                        {formatShortDayMonth(d.date)} ({formatWeekdayLocalized(d.date, lang)}) —{' '}
                        {d.member?.name}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="swap-day-b"
                  className="block text-sm font-semibold text-[#14201A] mb-1.5"
                >
                  {bi('দ্বিতীয় দিন', 'Second day')}
                </label>
                <select
                  id="swap-day-b"
                  value={swapDateB}
                  onChange={(e) => setSwapDateB(e.target.value)}
                  disabled={swapping}
                  className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                >
                  {upcomingDays
                    .filter((d) => d.memberId !== null)
                    .map((d) => (
                      <option key={d.date} value={d.date}>
                        {formatShortDayMonth(d.date)} ({formatWeekdayLocalized(d.date, lang)}) —{' '}
                        {d.member?.name}
                      </option>
                    ))}
                </select>
              </div>

              <p className="text-xs text-[#5B6B62]">
                {bi('শুধু এই দুটি দিনের দায়িত্ব অদলবদল হবে; বাকি দিনের রোটেশন একই থাকবে।', 'Only these two days will be swapped; the rest of the rotation stays unchanged.')}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <button
                type="button"
                disabled={swapping || !swapDateA || !swapDateB || swapDateA === swapDateB}
                onClick={() => void handleConfirmSwap()}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {swapping && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bi('বদল নিশ্চিত করুন', 'Confirm swap')}</span>
              </button>
              <button
                type="button"
                disabled={swapping}
                onClick={() => setSwapModalOpen(false)}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manager Roster Settings Modal */}
      {settingsOpen && isActiveManager && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="duty-settings-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/45 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingSettings) setSettingsOpen(false);
          }}
        >
          <div className="w-full sm:max-w-lg max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-2 shrink-0">
              <h2 id="duty-settings-title" className="text-lg font-bold text-[#14201A]">
                {getDutyTypeLabel(activeType, lang)} {t('nav.settings')}
              </h2>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => setSettingsOpen(false)}
                aria-label={t('common.close')}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {/* Enable toggle */}
              <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-4 py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-[#14201A]">
                    {bi(`${getDutyTypeLabel(activeType, 'bn')} চালু রাখুন`, `Enable ${getDutyTypeLabel(activeType, 'en')}`)}
                  </div>
                  <div className="text-xs text-[#5B6B62]">
                    {bi('বন্ধ থাকলে সদস্যদের হোমে এই ডিউটি দেখাবে না', 'Hidden from member Home when turned off')}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draftEnabled}
                  disabled={savingSettings}
                  onClick={() => setDraftEnabled((prev) => !prev)}
                  className={`relative w-12 h-7 rounded-full transition-colors shrink-0 cursor-pointer ${
                    draftEnabled ? 'bg-[#0B5D3B]' : 'bg-[#CBD5CF]'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow-sm transition-transform ${
                      draftEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Participant Selection + Reorder */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#14201A]">
                    {bi(`রোটেশনের সদস্য ও ক্রম (${draftParticipants.length} জন)`, `Rotation members & order (${draftParticipants.length})`)}
                  </h3>
                  {draftParticipants.length < activeMembers.length && (
                    <button
                      type="button"
                      onClick={handleAddAllActive}
                      className="text-xs font-bold text-[#0B5D3B] hover:underline cursor-pointer"
                    >
                      {bi('সবাইকে যোগ করুন', 'Add all')}
                    </button>
                  )}
                </div>

                {/* Ordered selected list */}
                {draftParticipants.length > 0 ? (
                  <div className="rounded-xl border border-[#E3E9E4] divide-y divide-[#E3E9E4]">
                    {draftParticipants.map((id, idx) => {
                      const m = membersById.get(id);
                      if (!m) return null;
                      return (
                        <div
                          key={id}
                          className="px-3 py-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-5 text-xs font-bold text-[#5B6B62] tabular-nums">
                              {idx + 1}.
                            </span>
                            <span className="text-sm font-semibold text-[#14201A] truncate">
                              {m.name}
                            </span>
                            {m.isOffline && (
                              <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-1.5 py-0.5 text-[10px] font-semibold">
                                {t('common.offline')}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => handleMoveParticipant(idx, -1)}
                              aria-label={bi('উপরে নিন', 'Move up')}
                              className="w-8 h-8 rounded-lg border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === draftParticipants.length - 1}
                              onClick={() => handleMoveParticipant(idx, 1)}
                              aria-label={bi('নিচে নিন', 'Move down')}
                              className="w-8 h-8 rounded-lg border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleParticipant(id)}
                              aria-label={bi('সদস্য সরান', 'Remove member')}
                              className="w-8 h-8 rounded-lg hover:bg-[#FEF2F2] text-[#5B6B62] hover:text-[#DC2626] flex items-center justify-center cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-[#5B6B62] rounded-xl bg-[#F7F8F5] p-3">
                    {bi('নিচ থেকে সক্রিয় সদস্য (অফলাইন সদস্যসহ) বেছে নিন।', 'Select active members (including offline members) below.')}
                  </p>
                )}

                {/* Unselected active members to add */}
                {activeMembers.some((m) => !draftParticipants.includes(m.id)) && (
                  <div className="pt-1 space-y-1.5">
                    <div className="text-xs font-semibold text-[#5B6B62]">
                      {bi('যোগ করার মতো সক্রিয় সদস্য:', 'Active members to add:')}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {activeMembers
                        .filter((m) => !draftParticipants.includes(m.id))
                        .map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => handleToggleParticipant(m.id)}
                            className="min-h-[36px] px-3 rounded-xl bg-white border border-[#E3E9E4] hover:border-[#0B5D3B] hover:bg-[#EAF4EE]/60 text-xs font-semibold text-[#14201A] inline-flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5 text-[#0B5D3B]" />
                            <span>{m.name}</span>
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Start Date & Starting Member */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="duty-start-date"
                    className="block text-sm font-semibold text-[#14201A] mb-1.5"
                  >
                    {bi('শুরুর তারিখ', 'Start date')}
                  </label>
                  <input
                    id="duty-start-date"
                    type="date"
                    value={draftStartDate}
                    onChange={(e) => setDraftStartDate(e.target.value)}
                    disabled={savingSettings}
                    className="w-full min-h-[48px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] tabular-nums focus:outline-none focus:border-[#0B5D3B]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="duty-start-person"
                    className="block text-sm font-semibold text-[#14201A] mb-1.5"
                  >
                    {bi('শুরুর দিনে কার ডিউটি', 'First on duty')}
                  </label>
                  <select
                    id="duty-start-person"
                    value={
                      draftParticipants.length > 0
                        ? Math.min(draftStartIndex, draftParticipants.length - 1)
                        : 0
                    }
                    onChange={(e) => setDraftStartIndex(Number(e.target.value))}
                    disabled={savingSettings || draftParticipants.length === 0}
                    className="w-full min-h-[48px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B] disabled:opacity-50"
                  >
                    {draftParticipants.length === 0 ? (
                      <option value={0}>{bi('সদস্য যোগ করুন', 'Add members')}</option>
                    ) : (
                      draftParticipants.map((id, idx) => (
                        <option key={id} value={idx}>
                          {idx + 1}. {membersById.get(id)?.name ?? id}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              {/* Reset Rotation Shortcut */}
              {draftParticipants.length > 0 && (
                <div className="pt-1">
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() => void handleSaveSettings(true)}
                    className="w-full min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-xs sm:text-sm font-bold text-[#5B6B62] hover:text-[#14201A] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>
                      {bi(
                        `আজ (${formatShortDayMonth(todayYMD)}) থেকে ১ নম্বর সদস্য দিয়ে রিসেট করুন`,
                        `Reset from today (${formatShortDayMonth(todayYMD)}) with #1`
                      )}
                    </span>
                  </button>
                </div>
              )}
            </div>

            <div className="px-5 py-4 border-t border-[#E3E9E4] flex flex-col sm:flex-row gap-2.5 shrink-0">
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => void handleSaveSettings(false)}
                className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {savingSettings && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{t('common.save')}</span>
              </button>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => setSettingsOpen(false)}
                className="flex-1 min-h-[48px] px-5 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-base transition-colors cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
