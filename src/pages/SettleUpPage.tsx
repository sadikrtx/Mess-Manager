import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Navigate,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  HandCoins,
  Loader2,
  Lock,
  MessageCircle,
  Plus,
  ReceiptText,
  Save,
  Send,
  Share2,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { AppUpdateBanner } from '../components/AppUpdateBanner';
import { DeactivatedMessBanner } from '../components/DeactivatedMessBanner';
import { NotificationBell } from '../components/NotificationCentre';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { getSafeUiErrorMessage } from '../lib/authErrors';
import { formatTaka, parseTakaInput } from '../lib/bazarEngine';
import {
  formatDisplayDate,
  formatTimestampDhakaDateTime,
  getMessMonthRange,
  getTodayDhakaYMD,
  isValidMonthKey,
  shiftMessMonth,
  type MessMonthRange,
} from '../lib/dateUtils';
import { formatSignedTaka } from '../lib/financeEngine';
import {
  computeHisab,
  formatBalanceLabel,
} from '../lib/hisabEngine';
import {
  getCachedHisabSnapshot,
  subscribeHisabMonthData,
  type HisabRawSnapshot,
} from '../lib/hisabService';
import { buildFrozenHisabView, sanitizeReportFilename } from '../lib/reportEngine';
import {
  buildWhatsAppUrl,
  canWebSharePngFile,
  captureElementToPngBlob,
  copyTextToClipboard,
  triggerBlobDownload,
} from '../lib/reportExporter';
import {
  applySettlementsToHisab,
  canTriggerAutoDueReminder,
  checkSettlementOverpayment,
  computeSettleUpPlan,
  DEFAULT_DUE_REMINDER_SETTINGS,
  filterSettlementsForViewer,
  getSettlementMethodLabel,
  hasRecentDueReminderForMember,
  normalizeDueReminderSettings,
  renderDueReminderMessage,
  type DueReminderLog,
  type DueReminderSettings,
  type SettlementMethod,
  type SettlementRecord,
} from '../lib/settleUpEngine';
import {
  decideSettlementPayment,
  dispatchAutoDueRemindersOnce,
  recordSettlementPayment,
  saveDueReminderSettings,
  sendManualDueReminders,
  subscribeDueReminderLogs,
  subscribeMessSettlements,
} from '../lib/settleUpService';

type SettlePageTab = 'settle' | 'reminders';

export const SettleUpPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const { selectedMess, members, monthsByKey, planLeave, messesLoading, patchLocalMess } =
    useMess();
  const { isOnline } = useOfflineSync();
  const { lang, bi, t } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const todayYMD = getTodayDhakaYMD();
  const monthStartDay = selectedMess?.monthStartDay ?? 1;

  const currentMonthRange = useMemo(
    () => getMessMonthRange(todayYMD, monthStartDay),
    [todayYMD, monthStartDay]
  );

  const maxMonthRange = useMemo(() => {
    if (selectedMess?.myStatus === 'left' && selectedMess.myLeaveDate) {
      const leaveRange = getMessMonthRange(selectedMess.myLeaveDate, monthStartDay);
      if (leaveRange.monthKey < currentMonthRange.monthKey) {
        return leaveRange;
      }
    }
    return currentMonthRange;
  }, [selectedMess?.myStatus, selectedMess?.myLeaveDate, monthStartDay, currentMonthRange]);

  const resolveInitialRange = (): MessMonthRange => {
    const paramMonth = searchParams.get('month');
    if (paramMonth && isValidMonthKey(paramMonth)) {
      const anchor = `${paramMonth}-${String(monthStartDay).padStart(2, '0')}`;
      const candidate = getMessMonthRange(anchor, monthStartDay);
      if (candidate.monthKey <= maxMonthRange.monthKey) {
        return candidate;
      }
    }
    return maxMonthRange;
  };

  const [monthRange, setMonthRange] = useState<MessMonthRange>(resolveInitialRange);
  const [rawSnapshot, setRawSnapshot] = useState<HisabRawSnapshot | null>(() =>
    selectedMess
      ? getCachedHisabSnapshot(selectedMess.id, resolveInitialRange())
      : null
  );
  const [settlements, setSettlements] = useState<SettlementRecord[]>([]);
  const [reminderLogs, setReminderLogs] = useState<DueReminderLog[]>([]);
  const [activeTab, setActiveTab] = useState<SettlePageTab>(() =>
    searchParams.get('tab') === 'reminders' ? 'reminders' : 'settle'
  );

  // Sync month from ?month=
  useEffect(() => {
    if (!selectedMess) return;
    const paramMonth = searchParams.get('month');
    if (paramMonth && isValidMonthKey(paramMonth)) {
      const anchor = `${paramMonth}-${String(selectedMess.monthStartDay).padStart(2, '0')}`;
      const candidate = getMessMonthRange(anchor, selectedMess.monthStartDay);
      if (candidate.monthKey <= maxMonthRange.monthKey) {
        setMonthRange(candidate);
        return;
      }
    }
    setMonthRange(maxMonthRange);
  }, [selectedMess?.id, selectedMess?.monthStartDay, maxMonthRange, searchParams]);

  const isActiveManager = Boolean(
    selectedMess &&
      selectedMess.myRole === 'manager' &&
      selectedMess.myStatus === 'active'
  );

  useEffect(() => {
    if (!isActiveManager && activeTab === 'reminders') {
      setActiveTab('settle');
    }
  }, [isActiveManager, activeTab]);

  // Live Hisab subscription for selected month
  useEffect(() => {
    if (!selectedMess) return;
    setRawSnapshot(getCachedHisabSnapshot(selectedMess.id, monthRange));
    const unsub = subscribeHisabMonthData({
      messId: selectedMess.id,
      monthRange,
      mealSettings: selectedMess.mealSettings,
      onData: (snap) => setRawSnapshot(snap),
    });
    return () => unsub();
  }, [selectedMess?.id, selectedMess?.mealSettings, monthRange]);

  // Live Settlements subscription
  useEffect(() => {
    if (!selectedMess || !user) return;
    const unsub = subscribeMessSettlements({
      messId: selectedMess.id,
      isManager: isActiveManager,
      viewerUid: user.uid,
      onData: (list) => setSettlements(list),
    });
    return () => unsub();
  }, [selectedMess?.id, isActiveManager, user?.uid]);

  // Manager-only due reminder logs subscription
  useEffect(() => {
    if (!selectedMess || !isActiveManager) {
      setReminderLogs([]);
      return;
    }
    const unsub = subscribeDueReminderLogs({
      messId: selectedMess.id,
      isManager: true,
      onData: (list) => setReminderLogs(list),
    });
    return () => unsub();
  }, [selectedMess?.id, isActiveManager]);

  const myMember = useMemo(
    () => (user ? members.find((m) => m.uid === user.uid) ?? null : null),
    [members, user]
  );

  const monthRecord = monthsByKey.get(monthRange.monthKey) ?? null;
  const isClosedMonth = Boolean(
    monthRecord && monthRecord.status === 'closed' && monthRecord.snapshot
  );

  const hisab = useMemo(() => {
    if (!selectedMess) return null;
    if (isClosedMonth && monthRecord?.snapshot) {
      return buildFrozenHisabView(monthRecord.snapshot, members, monthRange).view;
    }
    if (!rawSnapshot) return null;
    return computeHisab({
      members,
      monthRange,
      mealSettings: selectedMess.mealSettings,
      mealEntriesByKey: rawSnapshot.mealEntriesByKey,
      bazarUpToMonth: rawSnapshot.bazarUpToMonth,
      depositsUpToMonth: rawSnapshot.depositsUpToMonth,
      fixedCostsUpToMonth: rawSnapshot.fixedCostsUpToMonth,
      depositRequests: rawSnapshot.depositRequests,
      monthsByKey,
      planLeave,
    });
  }, [
    selectedMess,
    isClosedMonth,
    monthRecord,
    members,
    monthRange,
    rawSnapshot,
    monthsByKey,
    planLeave,
  ]);

  const postSettlement = useMemo(() => {
    if (!hisab) return null;
    return applySettlementsToHisab({ hisab, settlements, members });
  }, [hisab, settlements, members]);

  const plan = useMemo(() => {
    if (!postSettlement) return null;
    return computeSettleUpPlan({
      rows: postSettlement.rows,
      effectiveFundBalance: postSettlement.effectiveFundBalance,
    });
  }, [postSettlement]);

  const visibleHistory = useMemo(() => {
    const monthItems = settlements.filter((s) => s.monthKey === monthRange.monthKey);
    return filterSettlementsForViewer({
      settlements: monthItems,
      isActiveManager,
      viewerMember: myMember,
    });
  }, [settlements, monthRange.monthKey, isActiveManager, myMember]);

  const myActionablePending = useMemo(() => {
    if (!user) return [];
    return visibleHistory.filter((s) => {
      if (s.status !== 'pending') return false;
      const isReceiver =
        s.toMemberId === user.uid || s.toMemberUid === user.uid;
      const managerForFundOrOffline =
        isActiveManager && (s.toMemberId === 'fund' || s.toIsOffline);
      return isReceiver || managerForFundOrOffline;
    });
  }, [visibleHistory, user, isActiveManager]);

  // Manager auto-due-reminder check (safe deterministic guard per day & weekly cap)
  const reminderSettings = useMemo(
    () => normalizeDueReminderSettings(selectedMess?.dueReminderSettings),
    [selectedMess?.dueReminderSettings]
  );

  const autoCheckDoneRef = useRef<string>('');
  useEffect(() => {
    if (
      !isActiveManager ||
      !selectedMess ||
      !user ||
      !postSettlement ||
      !reminderSettings.autoEnabled ||
      monthRange.endDate >= todayYMD
    ) {
      return;
    }
    const guardKey = `${selectedMess.id}::${monthRange.monthKey}::${todayYMD}`;
    if (autoCheckDoneRef.current === guardKey) return;

    const candidates = postSettlement.rows
      .filter((r) => r.remainingBalance < 0)
      .filter((r) =>
        canTriggerAutoDueReminder({
          settings: reminderSettings,
          monthEndDate: monthRange.endDate,
          todayYMD,
          member: r.member,
          remainingDueAmount: Math.abs(r.remainingBalance),
          logs: reminderLogs,
          monthKey: monthRange.monthKey,
        })
      )
      .map((r) => ({
        member: r.member,
        dueAmount: Math.abs(r.remainingBalance),
      }));

    autoCheckDoneRef.current = guardKey;
    if (candidates.length === 0) return;

    void dispatchAutoDueRemindersOnce({
      messId: selectedMess.id,
      messName: selectedMess.name,
      monthKey: monthRange.monthKey,
      monthLabel: monthRange.label,
      settings: reminderSettings,
      targets: candidates,
      actorUid: user.uid,
      actorName: profile?.name ?? user.displayName ?? 'ম্যানেজার',
      todayYMD,
    });
  }, [
    isActiveManager,
    selectedMess,
    user,
    profile?.name,
    postSettlement,
    reminderSettings,
    monthRange.monthKey,
    monthRange.endDate,
    monthRange.label,
    todayYMD,
    reminderLogs,
  ]);

  // Payment Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [payFromId, setPayFromId] = useState('');
  const [payToId, setPayToId] = useState('fund');
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payMethod, setPayMethod] = useState<SettlementMethod>('cash');
  const [payDate, setPayDate] = useState(todayYMD);
  const [payNote, setPayNote] = useState('');
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  // Confirm / Reject busy state
  const [decidingId, setDecidingId] = useState<string | null>(null);

  // Settlement Slip PNG export
  const slipRef = useRef<HTMLDivElement | null>(null);
  const [slipSettlement, setSlipSettlement] = useState<SettlementRecord | null>(
    null
  );
  const [slipBusy, setSlipBusy] = useState(false);

  // Reminder Editor Form State
  const [remSettingsDraft, setRemSettingsDraft] = useState<DueReminderSettings>(
    DEFAULT_DUE_REMINDER_SETTINGS
  );
  const [savingRemSettings, setSavingRemSettings] = useState(false);
  const [sendingReminderId, setSendingReminderId] = useState<string | null>(null);
  const [bulkSendingReminders, setBulkSendingReminders] = useState(false);

  useEffect(() => {
    setRemSettingsDraft(reminderSettings);
  }, [reminderSettings]);

  const openPaymentModal = (defaults?: {
    fromMemberId?: string;
    toTargetId?: string;
    amount?: number;
  }) => {
    const defaultFrom =
      defaults?.fromMemberId ??
      myMember?.id ??
      members.find((m) => m.status === 'active')?.id ??
      '';
    const defaultTo =
      defaults?.toTargetId ??
      (plan?.fundShortfall && plan.fundShortfall > 0
        ? 'fund'
        : members.find((m) => m.id !== defaultFrom && m.status === 'active')?.id ??
          'fund');
    setPayFromId(defaultFrom);
    setPayToId(defaultTo);
    setPayAmountInput(
      defaults?.amount && defaults.amount > 0 ? String(Math.round(defaults.amount)) : ''
    );
    setPayMethod('cash');
    setPayDate(todayYMD);
    setPayNote('');
    setPayError(null);
    setModalOpen(true);
  };

  const parsedPayAmount = useMemo(() => {
    const parsed = parseTakaInput(payAmountInput);
    return parsed.value ?? 0;
  }, [payAmountInput]);

  const overpaymentWarning = useMemo(() => {
    if (!postSettlement || parsedPayAmount <= 0 || !payFromId) return null;
    return checkSettlementOverpayment({
      amount: parsedPayAmount,
      fromMemberId: payFromId,
      toTargetId: payToId,
      postSettlement,
      lang,
    });
  }, [postSettlement, parsedPayAmount, payFromId, payToId, lang]);

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMess || !user || paySubmitting) return;
    if (!isOnline) {
      setPayError(t('common.offlineDisabled'));
      return;
    }

    const fromM = members.find((m) => m.id === payFromId);
    if (!fromM) {
      setPayError(bi('প্রদানকারী সদস্য বাছুন।', 'Select payer member.'));
      return;
    }
    const toM =
      payToId === 'fund' ? null : members.find((m) => m.id === payToId) ?? null;
    if (payToId !== 'fund' && !toM) {
      setPayError(bi('গ্রহণকারী বাছুন।', 'Select receiver.'));
      return;
    }
    if (parsedPayAmount < 1) {
      setPayError(bi('টাকার পরিমাণ দিন (কমপক্ষে ৳1)।', 'Enter an amount (at least ৳1).'));
      return;
    }

    setPaySubmitting(true);
    setPayError(null);
    try {
      const res = await recordSettlementPayment({
        messId: selectedMess.id,
        monthKey: monthRange.monthKey,
        monthLabel: monthRange.label,
        fromMember: fromM,
        toTargetId: payToId,
        toMember: toM,
        amount: parsedPayAmount,
        method: payMethod,
        date: payDate,
        note: payNote,
        actorUid: user.uid,
        actorName: profile?.name ?? user.displayName ?? 'সদস্য',
        isActiveManager,
        members,
      });
      setModalOpen(false);
      showToast(
        res.status === 'confirmed'
          ? bi('পরিশোধ নিশ্চিত হয়েছে ✓', 'Settlement recorded & confirmed ✓')
          : bi(
              'পরিশোধ জমা হয়েছে — গ্রহীতা নিশ্চিত করলে হিসাবে যুক্ত হবে',
              'Submitted — pending confirmation from receiver'
            )
      );
    } catch (err) {
      console.error('Submit settlement failed:', err);
      setPayError(
        getSafeUiErrorMessage(
          err,
          bi('পরিশোধ সংরক্ষণ করা যায়নি।', 'Could not save payment.'),
          lang
        )
      );
    } finally {
      setPaySubmitting(false);
    }
  };

  const handleDecide = async (
    item: SettlementRecord,
    decision: 'confirmed' | 'rejected'
  ) => {
    if (!selectedMess || !user || decidingId) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setDecidingId(item.id);
    try {
      await decideSettlementPayment({
        messId: selectedMess.id,
        monthLabel: monthRange.label,
        settlement: item,
        decision,
        actorUid: user.uid,
        actorName: profile?.name ?? user.displayName ?? 'সদস্য',
        isActiveManager,
      });
      showToast(
        decision === 'confirmed'
          ? bi('পরিশোধ নিশ্চিত হয়েছে ✓', 'Payment confirmed ✓')
          : bi('পরিশোধ বাতিল করা হয়েছে', 'Payment declined')
      );
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('সিদ্ধান্ত সংরক্ষণ করা যায়নি।', 'Could not update payment status.'),
          lang
        ),
        'error'
      );
    } finally {
      setDecidingId(null);
    }
  };

  const handleExportSlip = async (
    item: SettlementRecord,
    action: 'download' | 'share'
  ) => {
    if (!selectedMess || slipBusy) return;
    setSlipSettlement(item);
    setSlipBusy(true);
    try {
      // Wait 2 frames for offscreen slip DOM to mount with updated item
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      if (!slipRef.current) throw new Error('Slip ref missing');
      const blob = await captureElementToPngBlob(slipRef.current, 2);
      const filename = sanitizeReportFilename({
        messName: selectedMess.name,
        monthKey: item.monthKey,
        ext: 'png',
        suffix: `slip_${item.id.slice(0, 6)}`,
      });

      if (action === 'share' && canWebSharePngFile()) {
        const file = new File([blob], filename, { type: 'image/png' });
        await navigator.share({
          files: [file],
          title: bi('হিসাব মেটানোর স্লিপ', 'Settlement Slip'),
          text: `${item.fromMemberName} → ${
            item.toMemberId === 'fund' ? 'মেস ফান্ড' : item.toMemberName
          }: ${formatTaka(item.amount)}`,
        });
        return;
      }

      triggerBlobDownload(blob, filename);
      showToast(bi('স্লিপ ডাউনলোড হয়েছে ✓', 'Slip downloaded ✓'));
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        showToast(bi('স্লিপ তৈরি করা যায়নি।', 'Could not export slip.'), 'error');
      }
    } finally {
      setSlipBusy(false);
    }
  };

  const handleSaveReminderSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMess || !user || savingRemSettings) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setSavingRemSettings(true);
    try {
      const saved = await saveDueReminderSettings({
        messId: selectedMess.id,
        settings: remSettingsDraft,
        actorUid: user.uid,
        actorName: profile?.name ?? user.displayName ?? 'ম্যানেজার',
      });
      patchLocalMess(selectedMess.id, { dueReminderSettings: saved });
      showToast(bi('রিমাইন্ডার সেটিংস সংরক্ষিত হয়েছে ✓', 'Reminder settings saved ✓'));
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('সেটিংস সংরক্ষণ করা যায়নি।', 'Could not save settings.'),
          lang
        ),
        'error'
      );
    } finally {
      setSavingRemSettings(false);
    }
  };

  const debtors = useMemo(() => {
    if (!postSettlement) return [];
    return postSettlement.rows
      .filter((r) => r.remainingBalance < 0)
      .sort((a, b) => a.remainingBalance - b.remainingBalance);
  }, [postSettlement]);

  const handleSendSingleReminder = async (
    row: (typeof debtors)[number],
    channel: 'in_app' | 'whatsapp'
  ) => {
    if (!selectedMess || !user || sendingReminderId) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    const dueAmount = Math.abs(row.remainingBalance);
    const messageText = renderDueReminderMessage({
      template: remSettingsDraft.templateBn,
      memberName: row.member.name,
      messName: selectedMess.name,
      monthLabel: monthRange.label,
      dueAmount,
      paymentNumber: remSettingsDraft.paymentNumber,
      lang,
    });

    setSendingReminderId(row.memberId);
    try {
      await sendManualDueReminders({
        messId: selectedMess.id,
        monthKey: monthRange.monthKey,
        targets: [{ member: row.member, dueAmount, messageText }],
        channel,
        actorUid: user.uid,
        actorName: profile?.name ?? user.displayName ?? 'ম্যানেজার',
      });
      if (channel === 'whatsapp') {
        const a = document.createElement('a');
        a.href = buildWhatsAppUrl(messageText);
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } else {
        showToast(
          bi(
            `${row.member.name}-কে অ্যাপে রিমাইন্ডার পাঠানো হয়েছে ✓`,
            `Sent reminder to ${row.member.name} ✓`
          )
        );
      }
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('রিমাইন্ডার পাঠানো যায়নি।', 'Could not send reminder.'),
          lang
        ),
        'error'
      );
    } finally {
      setSendingReminderId(null);
    }
  };

  const handleSendAllReminders = async () => {
    if (!selectedMess || !user || bulkSendingReminders) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    const eligible = debtors.filter((r) => {
      if (r.member.isOffline || !r.member.uid) return false;
      if (r.member.dueReminderOptOut) return false;
      const cooldown = hasRecentDueReminderForMember({
        logs: reminderLogs,
        memberId: r.member.id,
        memberUid: r.member.uid,
        monthKey: monthRange.monthKey,
        capDays: remSettingsDraft.capDays,
      });
      return !cooldown.blocked;
    });

    if (eligible.length === 0) {
      showToast(
        bi(
          'এই মুহূর্তে রিমাইন্ডার পাঠানোর উপযুক্ত কেউ নেই (অপ্ট-আউট বা কুলডাউন সক্রিয়)।',
          'No eligible online debtors right now (opted out or recently reminded).'
        )
      );
      return;
    }

    setBulkSendingReminders(true);
    try {
      const count = await sendManualDueReminders({
        messId: selectedMess.id,
        monthKey: monthRange.monthKey,
        targets: eligible.map((r) => ({
          member: r.member,
          dueAmount: Math.abs(r.remainingBalance),
          messageText: renderDueReminderMessage({
            template: remSettingsDraft.templateBn,
            memberName: r.member.name,
            messName: selectedMess.name,
            monthLabel: monthRange.label,
            dueAmount: Math.abs(r.remainingBalance),
            paymentNumber: remSettingsDraft.paymentNumber,
            lang,
          }),
        })),
        channel: 'in_app',
        actorUid: user.uid,
        actorName: profile?.name ?? user.displayName ?? 'ম্যানেজার',
      });
      showToast(
        bi(`${count} জনকে রিমাইন্ডার পাঠানো হয়েছে ✓`, `Sent reminders to ${count} members ✓`)
      );
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bi('রিমাইন্ডার পাঠানো যায়নি।', 'Could not send reminders.'),
          lang
        ),
        'error'
      );
    } finally {
      setBulkSendingReminders(false);
    }
  };

  if (!authReady || messesLoading) {
    return (
      <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] flex flex-col">
        <header className="lg:hidden sticky top-[var(--env-bar-height)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center">
          <div className="h-6 w-36 rounded-lg bg-[#EAF4EE] animate-pulse" />
        </header>
        <main className="max-w-[1280px] w-full mx-auto px-4 py-6 space-y-4 animate-pulse">
          <div className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-5 space-y-2.5">
            <div className="h-4 w-36 rounded bg-[#E3E9E4] dark:bg-[#24372D]" />
            <div className="h-7 w-48 rounded-lg bg-[#EAF4EE] dark:bg-[#1C3A2C]" />
          </div>
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-4 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[#E3E9E4] dark:bg-[#24372D]" />
                <div className="space-y-1.5">
                  <div className="h-3.5 w-32 rounded bg-[#E3E9E4] dark:bg-[#24372D]" />
                  <div className="h-3 w-24 rounded bg-[#F1F5F2] dark:bg-[#1C2D24]" />
                </div>
              </div>
              <div className="h-5 w-16 rounded bg-[#EAF4EE] dark:bg-[#1C3A2C]" />
            </div>
          ))}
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
  const backRoute =
    (location.state as { backTo?: string } | null)?.backTo ||
    `/app/hisab?month=${encodeURIComponent(monthRange.monthKey)}`;
  const canGoNext = monthRange.monthKey < maxMonthRange.monthKey;

  const myPostRow =
    myMember && postSettlement
      ? postSettlement.byMemberId.get(myMember.id) ?? null
      : null;

  const slipPayerRow =
    slipSettlement && postSettlement
      ? postSettlement.byMemberId.get(slipSettlement.fromMemberId) ?? null
      : null;

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] text-[#14201A] flex flex-col overflow-x-hidden">
      {/* Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:static z-30 h-16 lg:h-auto bg-white lg:bg-transparent border-b lg:border-b-0 border-[#E3E9E4]">
        <div className="max-w-[1280px] h-full mx-auto px-4 sm:px-6 xl:px-8 lg:pt-4 flex items-center justify-between lg:justify-end gap-2">
          <div className="flex lg:hidden items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate(backRoute)}
              aria-label={t('common.back')}
              className="w-11 h-11 -ml-2 rounded-xl hover:bg-[#F7F8F5] text-[#14201A] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-[#14201A] truncate">
                {bi('হিসাব মেটানো', 'Settle-up')}
              </h1>
              <p className="text-xs font-medium text-[#5B6B62] truncate">
                {selectedMess.name}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                navigate(
                  `/app/compare?month=${encodeURIComponent(monthRange.monthKey)}`
                )
              }
              className="min-h-[40px] px-3 rounded-xl bg-white border border-[#E3E9E4] hover:bg-[#EAF4EE] text-xs font-bold text-[#0B5D3B] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{bi('তুলনা', 'Compare')}</span>
            </button>
            <span className="lg:hidden inline-flex">
              <NotificationBell />
            </span>
          </div>
        </div>
      </header>

      <OfflineBanner />

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 xl:px-8 py-5 pb-14 space-y-5">
        <AppUpdateBanner />
        {selectedMess.deactivated === true && (
          <DeactivatedMessBanner reason={selectedMess.deactivatedReason} />
        )}

        {/* 1. Month Navigator + Manager Sub-tabs */}
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() =>
                setMonthRange((prev) => shiftMessMonth(prev.startDate, monthStartDay, -1))
              }
              aria-label={bi('আগের মাস', 'Previous month')}
              className="w-11 h-11 rounded-xl hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <div className="flex flex-wrap items-center justify-center gap-2 min-w-0">
              <span className="text-base sm:text-lg font-bold text-[#14201A] tabular-nums truncate">
                {monthRange.label}
              </span>
              {isClosedMonth && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#14201A] text-white px-2.5 py-0.5 text-xs font-bold">
                  <Lock className="w-3 h-3" />
                  <span>{bi('বন্ধ', 'Closed')}</span>
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={!canGoNext}
              onClick={() => {
                if (!canGoNext) return;
                setMonthRange((prev) => shiftMessMonth(prev.startDate, monthStartDay, 1));
              }}
              aria-label={bi('পরের মাস', 'Next month')}
              className="w-11 h-11 rounded-xl hover:bg-[#F7F8F5] disabled:opacity-35 flex items-center justify-center shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          {isActiveManager && (
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E3E9E4]">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('settle');
                  const next = new URLSearchParams(searchParams);
                  next.set('tab', 'settle');
                  setSearchParams(next, { replace: true });
                }}
                className={`min-h-[44px] px-3 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  activeTab === 'settle'
                    ? 'bg-[#0B5D3B] text-white'
                    : 'bg-[#F7F8F5] text-[#5B6B62] hover:bg-[#EAF4EE]'
                }`}
              >
                <HandCoins className="w-4 h-4 shrink-0" />
                <span>{bi('হিসাব মেটানো', 'Settle-up')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('reminders');
                  const next = new URLSearchParams(searchParams);
                  next.set('tab', 'reminders');
                  setSearchParams(next, { replace: true });
                }}
                className={`min-h-[44px] px-3 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  activeTab === 'reminders'
                    ? 'bg-[#0B5D3B] text-white'
                    : 'bg-[#F7F8F5] text-[#5B6B62] hover:bg-[#EAF4EE]'
                }`}
              >
                <Bell className="w-4 h-4 shrink-0" />
                <span>{bi('বাকি রিমাইন্ডার', 'Due reminders')}</span>
                {debtors.length > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums ${
                      activeTab === 'reminders'
                        ? 'bg-white/20 text-white'
                        : 'bg-[#FEF2F2] text-[#DC2626]'
                    }`}
                  >
                    {debtors.length}
                  </span>
                )}
              </button>
            </div>
          )}
        </section>

        {!postSettlement || !plan ? (
          <div className="space-y-3 animate-pulse">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="rounded-2xl bg-white dark:bg-[#131F19] border border-[#E3E9E4] dark:border-[#24372D] p-4 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[#E3E9E4] dark:bg-[#24372D]" />
                  <div className="space-y-1.5">
                    <div className="h-3.5 w-36 rounded bg-[#E3E9E4] dark:bg-[#24372D]" />
                    <div className="h-3 w-24 rounded bg-[#F1F5F2] dark:bg-[#1C2D24]" />
                  </div>
                </div>
                <div className="h-5 w-16 rounded bg-[#EAF4EE] dark:bg-[#1C3A2C]" />
              </div>
            ))}
          </div>
        ) : activeTab === 'settle' ? (
          <>
            {/* 2. Pending Confirmations For Viewer */}
            {myActionablePending.length > 0 && (
              <section className="rounded-2xl bg-[#FFFBEB] border-2 border-[#D97706]/40 p-4 sm:p-5 space-y-3 shadow-soft">
                <div className="flex items-center gap-2 text-sm font-bold text-[#92400E]">
                  <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0" />
                  <span>
                    {bi(
                      `${myActionablePending.length}টি পরিশোধ আপনার নিশ্চিতকরণের অপেক্ষায়`,
                      `${myActionablePending.length} settlement payment(s) awaiting your confirmation`
                    )}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {myActionablePending.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl bg-white border border-[#E3E9E4] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-sm font-bold text-[#14201A] tabular-nums">
                          {item.fromMemberName} →{' '}
                          {item.toMemberId === 'fund'
                            ? bi('মেস ফান্ড', 'Mess Fund')
                            : item.toMemberName}{' '}
                          · <span className="text-[#0B5D3B]">{formatTaka(item.amount)}</span>
                        </div>
                        <div className="text-xs text-[#5B6B62] tabular-nums">
                          {getSettlementMethodLabel(item.method, lang)} ·{' '}
                          {formatDisplayDate(item.date, lang)}
                          {item.note ? ` · ${item.note}` : ''}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={decidingId === item.id || !isOnline}
                          onClick={() => void handleDecide(item, 'confirmed')}
                          className="min-h-[42px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          {decidingId === item.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          <span>{bi('নিশ্চিত করুন', 'Confirm')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={decidingId === item.id || !isOnline}
                          onClick={() => void handleDecide(item, 'rejected')}
                          className="min-h-[42px] px-3 rounded-xl border border-[#DC2626]/30 bg-white hover:bg-[#FEF2F2] text-[#DC2626] text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>{bi('বাতিল', 'Decline')}</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 3. Summary Cards */}
            <section className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-3.5">
                <div className="text-[11px] font-semibold text-[#5B6B62]">
                  {bi('এখনো পাবে', 'Remaining gets')}
                </div>
                <div className="mt-1 text-lg sm:text-xl font-extrabold text-[#0B5D3B] tabular-nums">
                  {formatTaka(postSettlement.remainingTotalPabe)}
                </div>
              </div>
              <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-3.5">
                <div className="text-[11px] font-semibold text-[#5B6B62]">
                  {bi('এখনো দিবে', 'Remaining owes')}
                </div>
                <div className="mt-1 text-lg sm:text-xl font-extrabold text-[#DC2626] tabular-nums">
                  {formatTaka(postSettlement.remainingTotalDibe)}
                </div>
              </div>
              <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-3.5">
                <div className="text-[11px] font-semibold text-[#5B6B62]">
                  {bi('মেস ফান্ড', 'Mess Fund')}
                </div>
                <div
                  className={`mt-1 text-lg sm:text-xl font-extrabold tabular-nums ${
                    postSettlement.effectiveFundBalance < 0
                      ? 'text-[#DC2626]'
                      : 'text-[#063D27]'
                  }`}
                >
                  {formatSignedTaka(postSettlement.effectiveFundBalance)}
                </div>
              </div>
              <div className="rounded-2xl bg-[#063D27] text-white shadow-soft p-3.5">
                <div className="text-[11px] font-semibold text-white/80">
                  {bi('মোট পরিশোধিত', 'Confirmed settled')}
                </div>
                <div className="mt-1 text-lg sm:text-xl font-extrabold tabular-nums">
                  {formatTaka(postSettlement.totalConfirmedSettled)}
                </div>
              </div>
            </section>

            {/* Personal Balance Strip for Regular Member */}
            {myPostRow && (
              <section className="rounded-2xl bg-white border-2 border-[#F97316]/45 shadow-soft p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-[#5B6B62]">
                    {bi('আমার বাকি / পাওনা (পরিশোধের পর)', 'My remaining balance')}
                  </div>
                  <div
                    className={`mt-0.5 text-xl font-extrabold tabular-nums ${
                      myPostRow.remainingBalance > 0
                        ? 'text-[#0B5D3B]'
                        : myPostRow.remainingBalance < 0
                          ? 'text-[#DC2626]'
                          : 'text-[#5B6B62]'
                    }`}
                  >
                    {formatBalanceLabel(
                      myPostRow.remainingBalance,
                      'হিসাব মিলেছে',
                      lang
                    )}
                  </div>
                  {myPostRow.confirmedPaidOut > 0 || myPostRow.confirmedReceivedIn > 0 ? (
                    <div className="text-xs text-[#5B6B62] tabular-nums mt-0.5">
                      {bi('মূল হিসাব', 'Original')}:{' '}
                      {formatBalanceLabel(myPostRow.originalBalance, 'মিলেছে', lang)}
                      {' · '}
                      {bi('নিশ্চিত পরিশোধ', 'Settled')}:{' '}
                      {formatTaka(
                        myPostRow.confirmedPaidOut + myPostRow.confirmedReceivedIn
                      )}
                    </div>
                  ) : null}
                </div>

                {myPostRow.remainingBalance < 0 && selectedMess.deactivated !== true && (
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() =>
                      openPaymentModal({
                        fromMemberId: myPostRow.memberId,
                        toTargetId:
                          plan.transfers.find((tr) => tr.fromMemberId === myPostRow.memberId)
                            ?.toTargetId ?? 'fund',
                        amount: Math.abs(myPostRow.remainingBalance),
                      })
                    }
                    className="min-h-[44px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <HandCoins className="w-4 h-4" />
                    <span>{bi('আমার বাকি দিন', 'Record payment')}</span>
                  </button>
                )}
              </section>
            )}

            {/* 4. Debt Simplification Plan */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </span>
                  <div>
                    <h2 className="text-base font-bold text-[#14201A]">
                      {bi('হিসাব মেটানোর সহজ পথ', 'Debt Simplification Plan')}
                    </h2>
                    <p className="text-xs font-medium text-[#5B6B62]">
                      {bi(
                        'সবচেয়ে কম লেনদেনে সব বাকি ও পাওনা মেটানোর তালিকা',
                        'Minimum transfers to settle all dues & fund shortfall'
                      )}
                    </p>
                  </div>
                </div>

                {selectedMess.deactivated !== true &&
                  (isActiveManager || myPostRow) && (
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={() => openPaymentModal()}
                      className="min-h-[44px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{bi('পরিশোধ লিখুন', 'Record payment')}</span>
                    </button>
                  )}
              </div>

              {plan.fundShortfall > 0 && (
                <div className="rounded-xl bg-[#FFF7ED] border border-[#F97316]/30 px-4 py-3 text-xs sm:text-sm font-semibold text-[#9A3412] flex items-start gap-2 tabular-nums">
                  <Wallet className="w-4 h-4 text-[#F97316] shrink-0 mt-0.5" />
                  <span>
                    {bi(
                      `মেস ফান্ডে ${formatTaka(plan.fundShortfall)} ঘাটতি থাকায় বাকি টাকা থেকে আগে ফান্ড পূরণ হবে, তারপর পাবে সদস্যদের পরিশোধ হবে।`,
                      `Because Mess Fund has a ${formatTaka(plan.fundShortfall)} shortfall, dues fill Mess Fund first before paying owed members.`
                    )}
                  </span>
                </div>
              )}

              {plan.transfers.length === 0 ? (
                <div className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/20 p-5 text-center space-y-1">
                  <CheckCircle2 className="w-8 h-8 text-[#0B5D3B] mx-auto" />
                  <div className="text-base font-bold text-[#063D27]">
                    {bi('সবার হিসাব মিলে গেছে ✓', 'All balances settled ✓')}
                  </div>
                  <p className="text-xs text-[#063D27]/80">
                    {bi(
                      'এই মাসে আর কোনো বাকি বা পাওনা লেনদেন বাকি নেই।',
                      'No remaining transfers needed for this month.'
                    )}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[#E3E9E4] rounded-xl border border-[#E3E9E4] overflow-hidden">
                  {plan.transfers.map((tr) => {
                    const involvesViewer =
                      Boolean(myMember) &&
                      (tr.fromMemberId === myMember?.id ||
                        tr.toTargetId === myMember?.id);
                    const canRecordThis =
                      selectedMess.deactivated !== true &&
                      isOnline &&
                      (isActiveManager || involvesViewer);

                    return (
                      <div
                        key={tr.id}
                        className={`p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          involvesViewer ? 'bg-[#FFF7ED]/35' : 'bg-white'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-bold text-sm text-[#14201A] truncate">
                            {tr.fromMemberName}
                          </span>
                          <ArrowRight className="w-4 h-4 text-[#F97316] shrink-0" />
                          <span
                            className={`font-bold text-sm truncate ${
                              tr.toIsFund ? 'text-[#0B5D3B]' : 'text-[#14201A]'
                            }`}
                          >
                            {lang === 'en' ? tr.toTargetNameEn : tr.toTargetNameBn}
                          </span>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                          <span className="text-base font-extrabold text-[#063D27] tabular-nums">
                            {formatTaka(tr.amount)}
                          </span>
                          {canRecordThis && (
                            <button
                              type="button"
                              onClick={() =>
                                openPaymentModal({
                                  fromMemberId: tr.fromMemberId,
                                  toTargetId: tr.toTargetId,
                                  amount: tr.amount,
                                })
                              }
                              className="min-h-[38px] px-3 rounded-lg bg-[#EAF4EE] hover:bg-[#0B5D3B] text-[#0B5D3B] hover:text-white text-xs font-bold transition-colors cursor-pointer"
                            >
                              {bi('পরিশোধ লিখুন', 'Pay now')}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {plan.transfers.length > 0 && (
                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#5B6B62] tabular-nums">
                  <span>
                    {bi('মোট', 'Total')}: {formatTaka(plan.totalPlanned)}
                    {plan.totalToFund > 0
                      ? ` (${bi('ফান্ডে', 'Fund')} ${formatTaka(plan.totalToFund)} + ${bi(
                          'সদস্যদের',
                          'Members'
                        )} ${formatTaka(plan.totalToMembers)})`
                      : ''}
                    {Math.abs(plan.poishaAdjustment) >= 0.01
                      ? ` · ${bi('পয়সা সমন্বয়', 'Poisha adj.')}: ${
                          plan.poishaAdjustment > 0 ? '+' : '−'
                        }${formatTaka(Math.abs(plan.poishaAdjustment))}`
                      : ''}
                  </span>
                  <span className="font-bold text-[#0B5D3B]">
                    {bi('হিসাব মিল (পার্থক্য)', 'Reconciliation diff')}:{' '}
                    {formatTaka(plan.reconciliationDifference)}
                  </span>
                </div>
              )}
            </section>

            {/* 5. Post-Settlement Member Status Breakdown */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E3E9E4] flex items-center justify-between">
                <h2 className="text-base font-bold text-[#14201A]">
                  {bi('পরিশোধের পর সদস্যদের অবস্থা', 'Remaining Balances')}
                </h2>
                <span className="text-xs font-semibold text-[#5B6B62] tabular-nums">
                  {postSettlement.rows.length} {bi('জন', 'members')}
                </span>
              </div>

              <div className="divide-y divide-[#E3E9E4]">
                {postSettlement.rows.map((row) => {
                  const settledAny =
                    row.confirmedPaidOut > 0 || row.confirmedReceivedIn > 0;
                  return (
                    <div
                      key={row.memberId}
                      className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm tabular-nums"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-[#14201A] truncate">
                          {row.member.name}
                        </div>
                        <div className="text-xs text-[#5B6B62]">
                          {bi('মূল হিসাব', 'Base')}:{' '}
                          {formatBalanceLabel(row.originalBalance, 'মিলেছে', lang)}
                          {settledAny &&
                            ` · ${bi('পরিশোধিত', 'Settled')}: ${formatTaka(
                              row.confirmedPaidOut + row.confirmedReceivedIn
                            )}`}
                          {row.pendingPaidOut + row.pendingReceivedIn > 0 &&
                            ` · ${bi('অপেক্ষমাণ', 'Pending')}: ${formatTaka(
                              row.pendingPaidOut + row.pendingReceivedIn
                            )}`}
                        </div>
                      </div>

                      <span
                        className={`rounded-full px-3 py-1 text-xs font-extrabold whitespace-nowrap shrink-0 ${
                          row.remainingStatus === 'pabe'
                            ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                            : row.remainingStatus === 'dibe'
                              ? 'bg-[#FEF2F2] text-[#DC2626]'
                              : 'bg-[#F1F5F2] text-[#5B6B62]'
                        }`}
                      >
                        {formatBalanceLabel(row.remainingBalance, 'মিলেছে', lang)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 6. Settlement Payment History + Shareable PNG Slip */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E3E9E4] flex items-center justify-between">
                <h2 className="text-base font-bold text-[#14201A]">
                  {bi('পরিশোধের ইতিহাস', 'Settlement History')}
                </h2>
                <span className="text-xs font-semibold text-[#5B6B62] tabular-nums">
                  {visibleHistory.length} {bi('টি', '')}
                </span>
              </div>

              {visibleHistory.length === 0 ? (
                <div className="p-6 text-center text-sm text-[#5B6B62]">
                  {bi(
                    'এই মাসে এখনো কোনো পরিশোধ এন্ট্রি করা হয়নি।',
                    'No settlement payments recorded for this month yet.'
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[#E3E9E4]">
                  {visibleHistory.map((item) => {
                    const statusBadge =
                      item.status === 'confirmed'
                        ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                        : item.status === 'rejected'
                          ? 'bg-[#FEF2F2] text-[#DC2626]'
                          : 'bg-[#FFFBEB] text-[#B45309]';
                    const statusLabel =
                      item.status === 'confirmed'
                        ? bi('নিশ্চিত', 'Confirmed')
                        : item.status === 'rejected'
                          ? bi('বাতিল', 'Declined')
                          : bi('অপেক্ষমাণ', 'Pending');

                    return (
                      <div
                        key={item.id}
                        className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[#14201A] tabular-nums">
                              {item.fromMemberName} →{' '}
                              {item.toMemberId === 'fund'
                                ? bi('মেস ফান্ড', 'Mess Fund')
                                : item.toMemberName}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${statusBadge}`}
                            >
                              {statusLabel}
                            </span>
                          </div>
                          <div className="text-xs text-[#5B6B62] tabular-nums">
                            {formatDisplayDate(item.date, lang)} ·{' '}
                            {getSettlementMethodLabel(item.method, lang)}
                            {item.confirmedByName
                              ? ` · ${bi('নিশ্চিতকারী', 'By')}: ${item.confirmedByName}`
                              : ''}
                            {item.note ? ` · ${item.note}` : ''}
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                          <span className="text-base font-extrabold text-[#14201A] tabular-nums">
                            {formatTaka(item.amount)}
                          </span>
                          <button
                            type="button"
                            disabled={slipBusy}
                            onClick={() => void handleExportSlip(item, 'download')}
                            className="min-h-[38px] px-3 rounded-lg border border-[#E3E9E4] hover:bg-[#F7F8F5] text-xs font-bold text-[#14201A] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ReceiptText className="w-3.5 h-3.5 text-[#0B5D3B]" />
                            <span>{bi('স্লিপ', 'Slip')}</span>
                          </button>
                          {canWebSharePngFile() && (
                            <button
                              type="button"
                              disabled={slipBusy}
                              aria-label={bi('স্লিপ শেয়ার করুন', 'Share slip')}
                              onClick={() => void handleExportSlip(item, 'share')}
                              className="w-9 h-9 rounded-lg border border-[#E3E9E4] hover:bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center cursor-pointer"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        ) : (
          /* MANAGER-ONLY DUE REMINDER TAB */
          <div className="space-y-5">
            {/* Debtors Action Card */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E3E9E4] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#14201A]">
                    {bi('যাদের বাকি আছে', 'Members with Due Balance')} ({debtors.length})
                  </h2>
                  <p className="text-xs font-medium text-[#5B6B62]">
                    {bi(
                      'অ্যাপ নোটিফিকেশন অথবা WhatsApp-এ সরাসরি বাকি রিমাইন্ডার পাঠান',
                      'Send in-app notification or share via WhatsApp'
                    )}
                  </p>
                </div>

                {debtors.length > 0 && selectedMess.deactivated !== true && (
                  <button
                    type="button"
                    disabled={bulkSendingReminders || !isOnline}
                    onClick={() => void handleSendAllReminders()}
                    className="min-h-[44px] px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-55 cursor-pointer"
                  >
                    {bulkSendingReminders ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    <span>{bi('সবাইকে অ্যাপে পাঠান', 'Remind all in-app')}</span>
                  </button>
                )}
              </div>

              {debtors.length === 0 ? (
                <div className="p-6 text-center text-sm font-semibold text-[#0B5D3B]">
                  {bi(
                    'এই মাসে কারো বাকি নেই ✓',
                    'No members currently owe a due balance ✓'
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[#E3E9E4]">
                  {debtors.map((row) => {
                    const dueAmt = Math.abs(row.remainingBalance);
                    const optedOut = row.member.dueReminderOptOut === true;
                    const cooldown = hasRecentDueReminderForMember({
                      logs: reminderLogs,
                      memberId: row.member.id,
                      memberUid: row.member.uid,
                      monthKey: monthRange.monthKey,
                      capDays: remSettingsDraft.capDays,
                    });
                    const previewText = renderDueReminderMessage({
                      template: remSettingsDraft.templateBn,
                      memberName: row.member.name,
                      messName: selectedMess.name,
                      monthLabel: monthRange.label,
                      dueAmount: dueAmt,
                      paymentNumber: remSettingsDraft.paymentNumber,
                      lang,
                    });

                    return (
                      <div key={row.memberId} className="p-4 sm:p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-base font-bold text-[#14201A]">
                                {row.member.name}
                              </span>
                              {row.member.isOffline && (
                                <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2 py-0.5 text-[11px] font-semibold">
                                  {bi('অফলাইন', 'Offline')}
                                </span>
                              )}
                              {optedOut && (
                                <span className="rounded-full bg-[#FEF2F2] text-[#DC2626] px-2 py-0.5 text-[11px] font-bold">
                                  {bi('রিমাইন্ডার বন্ধ করেছেন', 'Opted out')}
                                </span>
                              )}
                              {cooldown.blocked && (
                                <span className="rounded-full bg-[#FFFBEB] text-[#B45309] px-2 py-0.5 text-[11px] font-bold">
                                  {bi('সম্প্রতি পাঠানো হয়েছে', 'Sent recently')}
                                </span>
                              )}
                            </div>
                          </div>

                          <span className="text-base font-extrabold text-[#DC2626] tabular-nums">
                            {bi('বাকি', 'Due')} {formatTaka(dueAmt)}
                          </span>
                        </div>

                        <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3 py-2 text-xs text-[#5B6B62] leading-relaxed">
                          {previewText}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {!row.member.isOffline && row.member.uid && (
                            <button
                              type="button"
                              disabled={
                                optedOut ||
                                !isOnline ||
                                sendingReminderId === row.memberId
                              }
                              onClick={() =>
                                void handleSendSingleReminder(row, 'in_app')
                              }
                              className="min-h-[42px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
                            >
                              {sendingReminderId === row.memberId ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Bell className="w-3.5 h-3.5" />
                              )}
                              <span>{bi('অ্যাপে পাঠান', 'Send in-app')}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={
                              !isOnline || sendingReminderId === row.memberId
                            }
                            onClick={() =>
                              void handleSendSingleReminder(row, 'whatsapp')
                            }
                            className="min-h-[42px] px-3.5 rounded-xl bg-[#EAF4EE] hover:bg-[#DCEEE3] text-[#063D27] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              void copyTextToClipboard(previewText).then((ok) => {
                                if (ok) showToast(bi('বার্তা কপি হয়েছে ✓', 'Copied ✓'));
                              })
                            }
                            className="min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] bg-white hover:bg-[#F7F8F5] text-xs font-bold text-[#14201A] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5 text-[#5B6B62]" />
                            <span>{bi('কপি', 'Copy')}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Template & Auto-Reminder Settings Card */}
            <form
              onSubmit={handleSaveReminderSettings}
              className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4"
            >
              <div>
                <h2 className="text-base font-bold text-[#14201A]">
                  {bi('রিমাইন্ডার টেমপ্লেট ও অটো সেটিংস', 'Template & Auto-Reminder Settings')}
                </h2>
                <p className="text-xs text-[#5B6B62]">
                  {bi(
                    'অ্যাপ নোটিফিকেশন ও WhatsApp শেয়ার চালু আছে (সরাসরি SMS ভবিষ্যতে আসবে)।',
                    'Supports in-app notifications & WhatsApp share (direct SMS is not used).'
                  )}
                </p>
              </div>

              <div>
                <label
                  htmlFor="due-template-input"
                  className="block text-xs font-bold text-[#14201A] mb-1.5"
                >
                  {bi('মেসেজ টেমপ্লেট', 'Message template')}
                </label>
                <textarea
                  id="due-template-input"
                  rows={3}
                  maxLength={500}
                  value={remSettingsDraft.templateBn}
                  onChange={(e) =>
                    setRemSettingsDraft((prev) => ({
                      ...prev,
                      templateBn: e.target.value,
                    }))
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                />
                <div className="mt-1 text-[11px] text-[#5B6B62]">
                  {bi(
                    'ট্যাগ: {name}, {mess}, {month}, {amount}, {payment}',
                    'Placeholders: {name}, {mess}, {month}, {amount}, {payment}'
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="due-payment-number"
                  className="block text-xs font-bold text-[#14201A] mb-1.5"
                >
                  {bi(
                    'পেমেন্ট নম্বর (bKash/Nagad — ঐচ্ছিক, না দিলে বার্তায় যাবে না)',
                    'Payment number (optional — omitted when blank)'
                  )}
                </label>
                <input
                  id="due-payment-number"
                  type="text"
                  maxLength={30}
                  placeholder={bi('যেমন: 01XXXXXXXXX (ঐচ্ছিক)', 'e.g. 01XXXXXXXXX (optional)')}
                  value={remSettingsDraft.paymentNumber}
                  onChange={(e) =>
                    setRemSettingsDraft((prev) => ({
                      ...prev,
                      paymentNumber: e.target.value,
                    }))
                  }
                  className="w-full min-h-[46px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>

              <div className="pt-2 border-t border-[#E3E9E4] space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-[#14201A]">
                      {bi('মাস শেষে অটো রিমাইন্ডার', 'Auto reminder after month ends')}
                    </div>
                    <div className="text-xs text-[#5B6B62]">
                      {bi(
                        'সপ্তাহে সর্বোচ্চ ১ বার অটো নোটিফিকেশন পাঠায় (অপ্ট-আউট বাদে)',
                        'Sends at most once per cooldown period (respects member opt-out)'
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={remSettingsDraft.autoEnabled}
                    onClick={() =>
                      setRemSettingsDraft((prev) => ({
                        ...prev,
                        autoEnabled: !prev.autoEnabled,
                      }))
                    }
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      remSettingsDraft.autoEnabled ? 'bg-[#0B5D3B]' : 'bg-[#CBD5CF]'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        remSettingsDraft.autoEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="due-days-after"
                      className="block text-xs font-bold text-[#5B6B62] mb-1"
                    >
                      {bi('মাস শেষের কত দিন পর', 'Days after month end')}
                    </label>
                    <input
                      id="due-days-after"
                      type="number"
                      min={1}
                      max={15}
                      value={remSettingsDraft.daysAfterMonthEnd}
                      onChange={(e) =>
                        setRemSettingsDraft((prev) => ({
                          ...prev,
                          daysAfterMonthEnd: Math.max(
                            1,
                            Math.min(15, Number(e.target.value) || 3)
                          ),
                        }))
                      }
                      className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="due-cap-days"
                      className="block text-xs font-bold text-[#5B6B62] mb-1"
                    >
                      {bi('বিরতি (দিন — ডিফল্ট ৭)', 'Weekly cap (days)')}
                    </label>
                    <input
                      id="due-cap-days"
                      type="number"
                      min={1}
                      max={30}
                      value={remSettingsDraft.capDays}
                      onChange={(e) =>
                        setRemSettingsDraft((prev) => ({
                          ...prev,
                          capDays: Math.max(
                            1,
                            Math.min(30, Number(e.target.value) || 7)
                          ),
                        }))
                      }
                      className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm font-bold tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={savingRemSettings || !isOnline}
                className="w-full min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-55 cursor-pointer"
              >
                {savingRemSettings ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>{bi('সেটিংস সংরক্ষণ করুন', 'Save settings')}</span>
              </button>
            </form>

            {/* Reminder History Log */}
            <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E3E9E4] flex items-center justify-between">
                <h2 className="text-base font-bold text-[#14201A]">
                  {bi('পাঠানো রিমাইন্ডারের তালিকা', 'Sent Reminder Log')}
                </h2>
                <span className="text-xs font-semibold text-[#5B6B62] tabular-nums">
                  {reminderLogs.length}
                </span>
              </div>

              {reminderLogs.length === 0 ? (
                <div className="p-6 text-center text-sm text-[#5B6B62]">
                  {bi('এখনো কোনো রিমাইন্ডার পাঠানো হয়নি।', 'No reminders sent yet.')}
                </div>
              ) : (
                <div className="divide-y divide-[#E3E9E4]">
                  {reminderLogs.slice(0, 40).map((log) => (
                    <div key={log.id} className="px-5 py-3 space-y-1 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-sm text-[#14201A]">
                          {log.memberName} ·{' '}
                          <span className="text-[#DC2626] tabular-nums">
                            {formatTaka(log.dueAmount)}
                          </span>
                        </span>
                        <span className="rounded-full bg-[#F7F8F5] border border-[#E3E9E4] px-2 py-0.5 font-semibold text-[#5B6B62]">
                          {log.channel === 'whatsapp'
                            ? 'WhatsApp'
                            : log.channel === 'auto'
                              ? bi('অটো', 'Auto')
                              : bi('অ্যাপ', 'In-app')}
                        </span>
                      </div>
                      <p className="text-[#5B6B62] line-clamp-2">{log.messageText}</p>
                      {log.sentAt && (
                        <div className="text-[11px] text-[#5B6B62] tabular-nums">
                          {formatTimestampDhakaDateTime(log.sentAt, lang)} · {log.sentByName}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {/* Record Payment Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="settle-modal-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !paySubmitting) setModalOpen(false);
          }}
        >
          <form
            onSubmit={handleSubmitPayment}
            className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl shadow-xl border border-[#E3E9E4] max-h-[92dvh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between">
              <h2 id="settle-modal-title" className="text-lg font-bold text-[#14201A]">
                {bi('পরিশোধ লিখুন', 'Record Settlement Payment')}
              </h2>
              <button
                type="button"
                disabled={paySubmitting}
                onClick={() => setModalOpen(false)}
                className="w-10 h-10 rounded-xl hover:bg-[#F7F8F5] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {payError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-3 text-sm font-medium text-[#DC2626] flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{payError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="pay-from"
                    className="block text-xs font-bold text-[#5B6B62] mb-1"
                  >
                    {bi('কে দিচ্ছেন (প্রদানকারী)', 'Payer (From)')}
                  </label>
                  <select
                    id="pay-from"
                    value={payFromId}
                    disabled={!isActiveManager && myMember !== null && payToId !== myMember.id}
                    onChange={(e) => setPayFromId(e.target.value)}
                    className="w-full min-h-[48px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] disabled:bg-[#F7F8F5]"
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                        {m.isOffline ? ` (${bi('অফলাইন', 'Offline')})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="pay-to"
                    className="block text-xs font-bold text-[#5B6B62] mb-1"
                  >
                    {bi('কে পাচ্ছেন (গ্রহণকারী)', 'Receiver (To)')}
                  </label>
                  <select
                    id="pay-to"
                    value={payToId}
                    onChange={(e) => setPayToId(e.target.value)}
                    className="w-full min-h-[48px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A]"
                  >
                    <option value="fund">{bi('মেস ফান্ড', 'Mess Fund')}</option>
                    {members
                      .filter((m) => m.id !== payFromId)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                          {m.isOffline ? ` (${bi('অফলাইন', 'Offline')})` : ''}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="pay-amount"
                    className="block text-xs font-bold text-[#5B6B62] mb-1"
                  >
                    {bi('পরিমাণ (৳ — আংশিকও চলবে)', 'Amount (৳ — partial allowed)')}
                  </label>
                  <input
                    id="pay-amount"
                    type="number"
                    min={1}
                    max={500000}
                    required
                    value={payAmountInput}
                    onChange={(e) => setPayAmountInput(e.target.value)}
                    className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-base font-extrabold text-[#14201A] tabular-nums focus:outline-none focus:border-[#0B5D3B]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pay-method"
                    className="block text-xs font-bold text-[#5B6B62] mb-1"
                  >
                    {bi('মাধ্যম', 'Method')}
                  </label>
                  <select
                    id="pay-method"
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as SettlementMethod)}
                    className="w-full min-h-[48px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A]"
                  >
                    <option value="cash">{bi('নগদ', 'Cash')}</option>
                    <option value="bkash">bKash</option>
                    <option value="nagad">Nagad</option>
                    <option value="bank">{bi('ব্যাংক', 'Bank')}</option>
                    <option value="other">{bi('অন্যান্য', 'Other')}</option>
                  </select>
                </div>
              </div>

              {overpaymentWarning && (
                <div className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/35 px-3.5 py-2.5 text-xs font-bold text-[#92400E] flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                  <span>{overpaymentWarning}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="pay-date"
                    className="block text-xs font-bold text-[#5B6B62] mb-1"
                  >
                    {bi('তারিখ', 'Date')}
                  </label>
                  <input
                    id="pay-date"
                    type="date"
                    required
                    max={todayYMD}
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full min-h-[46px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] tabular-nums"
                  />
                </div>
                <div>
                  <label
                    htmlFor="pay-note"
                    className="block text-xs font-bold text-[#5B6B62] mb-1"
                  >
                    {bi('নোট (ঐচ্ছিক)', 'Note (optional)')}
                  </label>
                  <input
                    id="pay-note"
                    type="text"
                    maxLength={200}
                    placeholder={bi('যেমন: আংশিক পরিশোধ', 'e.g. Partial settlement')}
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                    className="w-full min-h-[46px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A]"
                  />
                </div>
              </div>
            </div>

            <div className="px-5 py-4 border-t border-[#E3E9E4] bg-white flex gap-2.5">
              <button
                type="submit"
                disabled={paySubmitting || !isOnline}
                className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-base inline-flex items-center justify-center gap-2 disabled:opacity-55 cursor-pointer"
              >
                {paySubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>{bi('সংরক্ষণ করুন', 'Save payment')}</span>
              </button>
              <button
                type="button"
                disabled={paySubmitting}
                onClick={() => setModalOpen(false)}
                className="min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] font-semibold text-sm cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Offscreen PNG Settlement Slip */}
      {slipSettlement && (
        <div
          aria-hidden="true"
          className="fixed -left-[9999px] top-0 pointer-events-none"
        >
          <div
            ref={slipRef}
            className="report-light-surface w-[600px] bg-white text-[#14201A] p-8 space-y-5 font-sans"
          >
            <div className="rounded-2xl bg-[#063D27] text-white p-5 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-white/75">
                  {bi('হিসাব মেটানোর স্লিপ', 'Settlement Slip')}
                </div>
                <div className="text-xl font-extrabold">{selectedMess.name}</div>
                <div className="text-xs text-white/80">{monthRange.label}</div>
              </div>
              <div className="text-right">
                <div className="text-2xl font-extrabold tabular-nums">
                  {formatTaka(slipSettlement.amount)}
                </div>
                <div className="text-xs text-white/85">
                  {slipSettlement.status === 'confirmed'
                    ? bi('নিশ্চিত হয়েছে ✓', 'Confirmed ✓')
                    : slipSettlement.status === 'rejected'
                      ? bi('বাতিল', 'Declined')
                      : bi('অপেক্ষমাণ', 'Pending')}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#E3E9E4] divide-y divide-[#E3E9E4] text-sm">
              <div className="px-4 py-3 flex justify-between">
                <span className="text-[#5B6B62]">{bi('প্রদানকারী', 'From')}</span>
                <span className="font-bold">{slipSettlement.fromMemberName}</span>
              </div>
              <div className="px-4 py-3 flex justify-between">
                <span className="text-[#5B6B62]">{bi('গ্রহণকারী', 'To')}</span>
                <span className="font-bold">
                  {slipSettlement.toMemberId === 'fund'
                    ? bi('মেস ফান্ড', 'Mess Fund')
                    : slipSettlement.toMemberName}
                </span>
              </div>
              <div className="px-4 py-3 flex justify-between">
                <span className="text-[#5B6B62]">{bi('মাধ্যম ও তারিখ', 'Method & Date')}</span>
                <span className="font-bold tabular-nums">
                  {getSettlementMethodLabel(slipSettlement.method, lang)} ·{' '}
                  {formatDisplayDate(slipSettlement.date, lang)}
                </span>
              </div>
              {slipPayerRow && (
                <div className="px-4 py-3 flex justify-between">
                  <span className="text-[#5B6B62]">
                    {bi('প্রদানকারীর বর্তমান অবস্থা', 'Payer remaining')}
                  </span>
                  <span className="font-extrabold text-[#0B5D3B] tabular-nums">
                    {formatBalanceLabel(
                      slipPayerRow.remainingBalance,
                      'হিসাব মিলেছে',
                      lang
                    )}
                  </span>
                </div>
              )}
              {slipSettlement.note && (
                <div className="px-4 py-3 flex justify-between gap-4">
                  <span className="text-[#5B6B62]">{bi('নোট', 'Note')}</span>
                  <span className="font-medium text-right">{slipSettlement.note}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between text-xs text-[#5B6B62] pt-1">
              <span>#{slipSettlement.id.slice(0, 8)}</span>
              <span>MessFamily</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
