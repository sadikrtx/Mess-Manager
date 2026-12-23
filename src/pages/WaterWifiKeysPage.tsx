import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  BellRing,
  CheckCircle2,
  Copy,
  Droplets,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Power,
  ReceiptText,
  Wifi,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  formatDisplayDate,
  getMessMonthRange,
  getTodayDhakaYMD,
  isValidYMD,
} from '../lib/dateUtils';
import { formatTaka, roundTaka } from '../lib/bazarEngine';
import {
  buildRoomGroupsForMonth,
  computeMemberDaysInMonth,
  getPaidFromLabel,
  type FixedCostPaidFrom,
  type FixedCostRoomAmount,
  type FixedCostShare,
} from '../lib/financeEngine';
import {
  computeWifiSplitShares,
  DEFAULT_WATER_SETTINGS,
  getFriendlyOperationsError,
  getNextWaterScheduleTime,
  getWaterDutyMemberId,
  KEY_TYPE_LABELS,
  parseWaterTimes,
  WIFI_SPLIT_LABELS,
  type KeyHandoverRecord,
  type KeyStatus,
  type KeyType,
  type MessKeyRecord,
  type WaterMotorLog,
  type WaterSettings,
  type WifiBillRecord,
  type WifiCredentials,
  type WifiSplitMode,
} from '../lib/waterWifiKeyEngine';
import {
  cancelKeyHandover,
  confirmKeyHandover,
  createKeyHandover,
  logWaterMotorStatus,
  reportKeyLost,
  saveMessKey,
  saveWaterSettings,
  saveWifiBillWithFixedCost,
  saveWifiCredentials,
  sendWaterDutyReminderNotification,
  subscribeKeyHandovers,
  subscribeMessKeys,
  subscribeWaterLogs,
  subscribeWaterSettings,
  subscribeWifiBills,
  subscribeWifiCredentials,
} from '../lib/waterWifiKeyService';

type TabKey = 'water' | 'wifi' | 'keys';

function getDhakaHHMM(): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());
  } catch {
    return '08:00';
  }
}

export const WaterWifiKeysPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, profile } = useAuth();
  const { selectedMess, members, rooms, monthsByKey } = useMess();
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();
  const en = lang === 'en';

  const initialTab = searchParams.get('tab');
  const [tab, setTab] = useState<TabKey>(
    initialTab === 'wifi' || initialTab === 'keys' ? initialTab : 'water'
  );
  const switchTab = (next: TabKey) => {
    setTab(next);
    const sp = new URLSearchParams(searchParams);
    sp.set('tab', next);
    setSearchParams(sp, { replace: true });
  };

  const messId = selectedMess?.id ?? '';
  const isActiveMember = Boolean(
    selectedMess && selectedMess.myStatus === 'active' && !selectedMess.deactivated
  );
  const isActiveManager = Boolean(isActiveMember && selectedMess?.myRole === 'manager');
  const myMember = useMemo(
    () => members.find((m) => m.uid === user?.uid && m.status === 'active') ?? null,
    [members, user?.uid]
  );
  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );
  const membersById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) map.set(m.id, m.name);
    return map;
  }, [members]);
  const messQuery = '';
  const todayYMD = getTodayDhakaYMD();
  const startDay = selectedMess?.monthStartDay ?? 1;
  const currentMonthRange = useMemo(
    () => getMessMonthRange(todayYMD, startDay),
    [todayYMD, startDay]
  );
  const isCurrentMonthClosed = monthsByKey.get(currentMonthRange.monthKey)?.status === 'closed';

  // Data state
  const [waterSettings, setWaterSettings] = useState<WaterSettings>({
    ...DEFAULT_WATER_SETTINGS,
    messId,
  });
  const [waterLogs, setWaterLogs] = useState<WaterMotorLog[]>([]);
  const [wifiCreds, setWifiCreds] = useState<WifiCredentials | null>(null);
  const [wifiBills, setWifiBills] = useState<WifiBillRecord[]>([]);
  const [wifiDenied, setWifiDenied] = useState(false);
  const [keys, setKeys] = useState<MessKeyRecord[]>([]);
  const [handovers, setHandovers] = useState<KeyHandoverRecord[]>([]);
  const [keysDenied, setKeysDenied] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!messId || !selectedMess) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const u1 = subscribeWaterSettings(messId, (s) => {
      setWaterSettings(s);
      setLoading(false);
    }, () => setLoading(false));
    const u2 = subscribeWaterLogs(messId, setWaterLogs, () => {});
    return () => {
      u1();
      u2();
    };
  }, [messId, selectedMess]);

  // Active-member-only WiFi & Key subscriptions (rules deny left/outsider)
  useEffect(() => {
    if (!messId || !isActiveMember) {
      setWifiCreds(null);
      setWifiBills([]);
      setWifiDenied(true);
      setKeys([]);
      setHandovers([]);
      setKeysDenied(true);
      return;
    }
    setWifiDenied(false);
    setKeysDenied(false);
    const u1 = subscribeWifiCredentials(messId, setWifiCreds, () => setWifiDenied(true));
    const u2 = subscribeWifiBills(messId, setWifiBills, () => setWifiDenied(true));
    const u3 = subscribeMessKeys(messId, setKeys, () => setKeysDenied(true));
    const u4 = subscribeKeyHandovers(messId, setHandovers, () => setKeysDenied(true));
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [messId, isActiveMember]);

  // ===== WATER UI =====
  const dutyMemberId = useMemo(
    () => getWaterDutyMemberId(waterSettings, todayYMD),
    [waterSettings, todayYMD]
  );
  const dutyMember = useMemo(
    () => members.find((m) => m.id === dutyMemberId) ?? null,
    [members, dutyMemberId]
  );
  const isDutyToday = Boolean(myMember && dutyMemberId && myMember.id === dutyMemberId);
  const canToggleMotor = Boolean(isActiveManager || isDutyToday);
  const latestMotorLog = waterLogs[0] ?? null;
  const nextWaterTime = getNextWaterScheduleTime(waterSettings.times, getDhakaHHMM());

  const [motorBusy, setMotorBusy] = useState(false);
  const [remBusy, setRemBusy] = useState(false);
  const [waterModalOpen, setWaterModalOpen] = useState(false);
  const [wsTimesText, setWsTimesText] = useState('06:30, 13:00, 20:30');
  const [wsRotationIds, setWsRotationIds] = useState<string[]>([]);
  const [wsStartDate, setWsStartDate] = useState(todayYMD);
  const [wsReminder, setWsReminder] = useState(true);
  const [wsNote, setWsNote] = useState('');
  const [wsError, setWsError] = useState<string | null>(null);
  const [wsSaving, setWsSaving] = useState(false);

  const openWaterSettingsModal = () => {
    setWsTimesText(waterSettings.times.join(', '));
    setWsRotationIds(waterSettings.rotationMemberIds.filter((id) => activeMembers.some((m) => m.id === id)));
    setWsStartDate(waterSettings.rotationStartDate || todayYMD);
    setWsReminder(waterSettings.reminderEnabled);
    setWsNote(waterSettings.note);
    setWsError(null);
    setWaterModalOpen(true);
  };

  const handleSaveWaterSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !messId) return;
    const parsed = parseWaterTimes(wsTimesText);
    if (parsed.error) {
      setWsError(parsed.error);
      return;
    }
    setWsSaving(true);
    setWsError(null);
    try {
      await saveWaterSettings({
        messId,
        times: parsed.times,
        rotationMemberIds: wsRotationIds,
        rotationStartDate: wsStartDate,
        reminderEnabled: wsReminder,
        note: wsNote,
        actorUid: user.uid,
      });
      setWaterModalOpen(false);
      showToast(bi('পানির শিডিউল সংরক্ষিত হয়েছে।', 'Water schedule saved.'), 'success');
    } catch (err) {
      setWsError(getFriendlyOperationsError(err, lang));
    } finally {
      setWsSaving(false);
    }
  };

  const handleMotorToggle = async (status: 'on' | 'off') => {
    if (!user || !messId || !canToggleMotor) return;
    setMotorBusy(true);
    try {
      await logWaterMotorStatus({
        messId,
        date: todayYMD,
        status,
        actorUid: user.uid,
        actorMemberId: myMember?.id ?? user.uid,
        actorName: myMember?.name ?? profile?.name ?? user.displayName ?? 'সদস্য',
      });
      showToast(
        status === 'on'
          ? bi('মোটর চালু স্ট্যাটাস সংরক্ষিত হয়েছে।', 'Motor ON logged.')
          : bi('মোটর বন্ধ স্ট্যাটাস সংরক্ষিত হয়েছে।', 'Motor OFF logged.'),
        'success'
      );
    } catch (err) {
      showToast(getFriendlyOperationsError(err, lang), 'error');
    } finally {
      setMotorBusy(false);
    }
  };

  const handleSendWaterReminder = async () => {
    if (!user || !messId || !dutyMember?.uid || !selectedMess) return;
    setRemBusy(true);
    try {
      await sendWaterDutyReminderNotification({
        messId,
        messName: selectedMess.name,
        recipientUid: dutyMember.uid,
        actorUid: user.uid,
        date: todayYMD,
        timeText: nextWaterTime ?? waterSettings.times[0] ?? '06:30',
      });
      showToast(bi('ডিউটি সদস্যকে রিমাইন্ডার পাঠানো হয়েছে।', 'Reminder sent to duty member.'), 'success');
    } catch (err) {
      showToast(getFriendlyOperationsError(err, lang), 'error');
    } finally {
      setRemBusy(false);
    }
  };

  // ===== WIFI UI =====
  const [showPassword, setShowPassword] = useState(false);
  const [wifiModalOpen, setWifiModalOpen] = useState(false);
  const [wSsid, setWSsid] = useState('');
  const [wPass, setWPass] = useState('');
  const [wProv, setWProv] = useState('');
  const [wPkg, setWPkg] = useState('');
  const [wBill, setWBill] = useState('');
  const [wSaving, setWSaving] = useState(false);
  const [wError, setWError] = useState<string | null>(null);

  const openWifiEdit = () => {
    setWSsid(wifiCreds?.ssid ?? '');
    setWPass(wifiCreds?.password ?? '');
    setWProv(wifiCreds?.provider ?? '');
    setWPkg(wifiCreds?.packageInfo ?? '');
    setWBill(wifiCreds?.monthlyBill ? String(wifiCreds.monthlyBill) : '');
    setWError(null);
    setWifiModalOpen(true);
  };

  const handleSaveWifi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !messId) return;
    if (!wSsid.trim()) {
      setWError(bi('WiFi নেটওয়ার্কের নাম (SSID) দিন।', 'Enter WiFi network name (SSID).'));
      return;
    }
    setWSaving(true);
    setWError(null);
    try {
      await saveWifiCredentials({
        messId,
        ssid: wSsid,
        password: wPass,
        provider: wProv,
        packageInfo: wPkg,
        monthlyBill: Number(wBill || '0'),
        actorUid: user.uid,
      });
      setWifiModalOpen(false);
      showToast(bi('WiFi তথ্য সংরক্ষিত হয়েছে (শুধু সক্রিয় সদস্যদের জন্য)।', 'WiFi saved (active members only).'), 'success');
    } catch (err) {
      setWError(getFriendlyOperationsError(err, lang));
    } finally {
      setWSaving(false);
    }
  };

  const copyPassword = async () => {
    if (!wifiCreds?.password) return;
    try {
      await navigator.clipboard.writeText(wifiCreds.password);
      showToast(bi('পাসওয়ার্ড কপি হয়েছে।', 'Password copied.'), 'success');
    } catch {
      showToast(bi('কপি করা যায়নি।', 'Could not copy.'), 'error');
    }
  };

  // WiFi bill split modal
  const [wbOpen, setWbOpen] = useState(false);
  const [wbConfirmOpen, setWbConfirmOpen] = useState(false);
  const [wbEditing, setWbEditing] = useState<WifiBillRecord | null>(null);
  const [wbDate, setWbDate] = useState(todayYMD);
  const [wbAmount, setWbAmount] = useState('');
  const [wbPaidFrom, setWbPaidFrom] = useState<FixedCostPaidFrom>('fund');
  const [wbPaidBy, setWbPaidBy] = useState('');
  const [wbSplitMode, setWbSplitMode] = useState<WifiSplitMode>('equal');
  const [wbRoomDraft, setWbRoomDraft] = useState<Record<string, string>>({});
  const [wbCustomDraft, setWbCustomDraft] = useState<Record<string, string>>({});
  const [wbNote, setWbNote] = useState('');
  const [wbError, setWbError] = useState<string | null>(null);
  const [wbSaving, setWbSaving] = useState(false);

  const wbMonthRange = useMemo(
    () => getMessMonthRange(isValidYMD(wbDate) ? wbDate : todayYMD, startDay),
    [wbDate, todayYMD, startDay]
  );
  const wbRoomGroups = useMemo(
    () =>
      buildRoomGroupsForMonth({
        members,
        rooms,
        monthStart: wbMonthRange.startDate,
        monthEnd: wbMonthRange.endDate,
        lang,
      }),
    [members, rooms, wbMonthRange.startDate, wbMonthRange.endDate, lang]
  );
  const wbEligibleMembers = useMemo(
    () =>
      members.filter(
        (m) => computeMemberDaysInMonth(m, wbMonthRange.startDate, wbMonthRange.endDate) > 0
      ),
    [members, wbMonthRange.startDate, wbMonthRange.endDate]
  );
  const wbAmountNum = roundTaka(Number(wbAmount));
  const wbComputedSplit = useMemo(() => {
    if (!Number.isFinite(wbAmountNum) || wbAmountNum < 1) {
      return { fixedCostSplitRule: 'custom' as const, shares: [] as FixedCostShare[], roomAmounts: null as FixedCostRoomAmount[] | null, error: null };
    }
    return computeWifiSplitShares({
      splitMode: wbSplitMode,
      amount: wbAmountNum,
      members,
      rooms,
      monthStart: wbMonthRange.startDate,
      monthEnd: wbMonthRange.endDate,
      roomAmounts: wbRoomGroups.map((g) => ({ roomId: g.roomId, amount: roundTaka(Number(wbRoomDraft[g.roomId] ?? 0)) })),
      customShares: wbEligibleMembers.map((m) => ({
        memberId: m.id,
        daysPresent: computeMemberDaysInMonth(m, wbMonthRange.startDate, wbMonthRange.endDate),
        share: roundTaka(Number(wbCustomDraft[m.id] ?? 0)),
      })),
      lang,
    });
  }, [wbSplitMode, wbAmountNum, members, rooms, wbMonthRange, wbRoomGroups, wbRoomDraft, wbEligibleMembers, wbCustomDraft, lang]);

  const openWifiBillModal = (editing?: WifiBillRecord) => {
    setWbError(null);
    setWbConfirmOpen(false);
    if (editing) {
      setWbEditing(editing);
      setWbDate(editing.date);
      setWbAmount(String(editing.amount));
      setWbPaidFrom(editing.paidFrom);
      setWbPaidBy(editing.paidByMemberId ?? '');
      setWbSplitMode(editing.splitMode);
      setWbNote(editing.note);
    } else {
      setWbEditing(null);
      setWbDate(todayYMD);
      setWbAmount(wifiCreds?.monthlyBill ? String(wifiCreds.monthlyBill) : '');
      setWbPaidFrom('fund');
      setWbPaidBy('');
      setWbSplitMode('equal');
      setWbNote('');
    }
    setWbRoomDraft({});
    setWbCustomDraft({});
    setWbOpen(true);
  };

  const handleCommitWifiBill = async () => {
    if (!user || !messId) return;
    setWbSaving(true);
    try {
      await saveWifiBillWithFixedCost({
        messId,
        billId: wbEditing?.id ?? null,
        date: wbDate,
        monthKey: wbMonthRange.monthKey,
        amount: wbAmountNum,
        provider: wifiCreds?.provider,
        paidFrom: wbPaidFrom,
        paidByMemberId: wbPaidFrom === 'member' ? wbPaidBy : null,
        splitMode: wbSplitMode,
        fixedCostSplitRule: wbComputedSplit.fixedCostSplitRule,
        shares: wbComputedSplit.shares,
        roomAmounts: wbComputedSplit.roomAmounts,
        note: wbNote,
        actorUid: user.uid,
        actorName: profile?.name ?? user.displayName ?? 'ম্যানেজার',
        existingAmount: wbEditing?.amount ?? null,
      });
      setWbConfirmOpen(false);
      setWbOpen(false);
      showToast(bi('WiFi বিল হিসেবে একবারই ভাগ হয়েছে।', 'WiFi bill split once into Hisab.'), 'success');
    } catch (err) {
      setWbError(getFriendlyOperationsError(err, lang));
      setWbConfirmOpen(false);
    } finally {
      setWbSaving(false);
    }
  };

  // ===== KEYS UI =====
  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [kEditing, setKEditing] = useState<MessKeyRecord | null>(null);
  const [kLabel, setKLabel] = useState('');
  const [kType, setKType] = useState<KeyType>('main');
  const [kRoomId, setKRoomId] = useState('');
  const [kHolderId, setKHolderId] = useState('');
  const [kStatus, setKStatus] = useState<KeyStatus>('ok');
  const [kNote, setKNote] = useState('');
  const [kSaving, setKSaving] = useState(false);
  const [kError, setKError] = useState<string | null>(null);

  const openKeyModal = (item?: MessKeyRecord) => {
    setKError(null);
    if (item) {
      setKEditing(item);
      setKLabel(item.label);
      setKType(item.keyType);
      setKRoomId(item.roomId ?? '');
      setKHolderId(item.holderMemberId ?? '');
      setKStatus(item.status);
      setKNote(item.managerNote);
    } else {
      setKEditing(null);
      setKLabel('');
      setKType('main');
      setKRoomId('');
      setKHolderId('');
      setKStatus('ok');
      setKNote('');
    }
    setKeyModalOpen(true);
  };

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !messId) return;
    if (kLabel.trim().length < 2) {
      setKError(bi('চাবির নাম লিখুন (যেমন: মূল দরজা / রুম 1)।', 'Enter key label (e.g., Main Door).'));
      return;
    }
    setKSaving(true);
    setKError(null);
    try {
      const holder = activeMembers.find((m) => m.id === kHolderId) ?? null;
      await saveMessKey({
        messId,
        keyId: kEditing?.id ?? null,
        label: kLabel,
        keyType: kType,
        roomId: kType === 'room' ? kRoomId || null : null,
        holderMemberId: holder?.id ?? null,
        holderName: holder?.name ?? '',
        status: kStatus,
        managerNote: kNote,
        actorUid: user.uid,
      });
      setKeyModalOpen(false);
      showToast(bi('চাবির তথ্য সংরক্ষিত হয়েছে।', 'Key saved.'), 'success');
    } catch (err) {
      setKError(getFriendlyOperationsError(err, lang));
    } finally {
      setKSaving(false);
    }
  };

  const [hoKey, setHoKey] = useState<MessKeyRecord | null>(null);
  const [hoToMemberId, setHoToMemberId] = useState('');
  const [hoNote, setHoNote] = useState('');
  const [hoSaving, setHoSaving] = useState(false);

  const handleCreateHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !messId || !hoKey || !hoToMemberId) return;
    const toMem = activeMembers.find((m) => m.id === hoToMemberId);
    if (!toMem) return;
    setHoSaving(true);
    try {
      await createKeyHandover({
        messId,
        keyId: hoKey.id,
        keyLabel: hoKey.label,
        fromMemberId: hoKey.holderMemberId,
        fromName: hoKey.holderName || bi('ম্যানেজার', 'Manager'),
        toMemberId: toMem.id,
        toName: toMem.name,
        toUid: toMem.uid ?? null,
        note: hoNote,
        actorUid: user.uid,
      });
      setHoKey(null);
      setHoToMemberId('');
      setHoNote('');
      showToast(bi('হস্তান্তরের অনুরোধ পাঠানো হয়েছে — প্রাপক নিশ্চিত করবেন।', 'Handover requested — receiver confirms.'), 'success');
    } catch (err) {
      showToast(getFriendlyOperationsError(err, lang), 'error');
    } finally {
      setHoSaving(false);
    }
  };

  const handleReportLost = async (item: MessKeyRecord) => {
    if (!user || !messId) return;
    try {
      await reportKeyLost({ messId, keyId: item.id, actorUid: user.uid });
      showToast(bi('চাবি হারানোর রিপোর্ট জমা হয়েছে — ম্যানেজার নোট যোগ করবেন।', 'Lost key reported — manager can add a note.'), 'success');
    } catch (err) {
      showToast(getFriendlyOperationsError(err, lang), 'error');
    }
  };

  const handleConfirmHandover = async (h: KeyHandoverRecord) => {
    if (!user || !messId) return;
    try {
      await confirmKeyHandover({ messId, handover: h, actorUid: user.uid });
      showToast(bi('চাবি গ্রহণ নিশ্চিত হয়েছে।', 'Key handover confirmed.'), 'success');
    } catch (err) {
      showToast(getFriendlyOperationsError(err, lang), 'error');
    }
  };

  const handleCancelHandover = async (h: KeyHandoverRecord) => {
    if (!user || !messId) return;
    try {
      await cancelKeyHandover({ messId, handoverId: h.id, actorUid: user.uid });
      showToast(bi('হস্তান্তর বাতিল হয়েছে।', 'Handover cancelled.'), 'success');
    } catch (err) {
      showToast(getFriendlyOperationsError(err, lang), 'error');
    }
  };

  const pendingHandovers = handovers.filter((h) => h.status === 'pending');

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0D1611] pb-24">
      {/* Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:static z-20 bg-[#0B5D3B] lg:bg-transparent dark:bg-[#063D27] lg:dark:bg-transparent text-white shadow-sm lg:shadow-none">
        <div className="max-w-[1280px] mx-auto px-4 py-3.5 flex lg:hidden items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(`/app${messQuery}`)}
            className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label={bi('ফিরে যান', 'Back')}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-[17px] font-bold truncate leading-tight">
              {bi('পানি, WiFi ও চাবি রেজিস্টার', 'Water, WiFi & Keys')}
            </h1>
            <p className="text-[11px] text-white/80 truncate">{selectedMess?.name ?? ''}</p>
          </div>
        </div>
        {/* 3-tab strip */}
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 xl:px-8 pb-2.5 lg:pt-4 lg:pb-0 grid grid-cols-3 gap-2">
          {(
            [
              { id: 'water', icon: Droplets, label: bi('পানি/মোটর', 'Water') },
              { id: 'wifi', icon: Wifi, label: 'WiFi' },
              { id: 'keys', icon: KeyRound, label: bi('চাবি', 'Keys') },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => switchTab(t.id)}
                className={`min-h-[42px] py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-white lg:bg-[#0B5D3B] text-[#0B5D3B] lg:text-white shadow-xs'
                    : 'bg-white/15 lg:bg-white text-white lg:text-[#5B6B62] lg:border lg:border-[#E3E9E4] hover:bg-white/25 lg:hover:bg-[#EAF4EE]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                {t.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="max-w-[1280px] mx-auto px-4 py-4 space-y-4">
        {loading ? (
          <div className="rounded-2xl bg-white dark:bg-[#132019] p-10 text-center">
            <Loader2 className="w-6 h-6 animate-spin mx-auto text-[#0B5D3B]" />
          </div>
        ) : tab === 'water' ? (
          <>
            {/* Water Schedule Card */}
            <section className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE] flex items-center gap-1.5">
                    <Droplets className="w-4 h-4 text-[#0284C7]" />
                    {bi('মোটর ও ট্যাংক শিডিউল', 'Motor & Tank Schedule')}
                  </h2>
                  <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3] mt-0.5">
                    {bi('পরবর্তী সময়', 'Next time')}:{' '}
                    <span className="font-bold text-[#14201A] dark:text-[#EAF4EE] tabular-nums">
                      {nextWaterTime ?? '—'}
                    </span>
                  </p>
                </div>
                {isActiveManager && (
                  <button
                    type="button"
                    onClick={openWaterSettingsModal}
                    className="px-2.5 py-1.5 rounded-xl bg-[#F7F8F5] dark:bg-[#1B2C22] text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    {bi('শিডিউল', 'Edit')}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {waterSettings.times.map((tm) => (
                  <span
                    key={tm}
                    className="px-2.5 py-1 rounded-lg bg-[#E0F2FE] dark:bg-[#075985]/30 text-[#0369A1] dark:text-[#7DD3FC] text-xs font-bold tabular-nums"
                  >
                    {tm}
                  </span>
                ))}
              </div>

              <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] p-3 flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <div className="text-[11px] text-[#5B6B62] dark:text-[#9BB0A3]">
                    {bi('আজকের মোটর ডিউটি', "Today's Duty Member")}
                  </div>
                  <div className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE]">
                    {dutyMember ? dutyMember.name : bi('নির্ধারিত নয়', 'Not assigned')}
                    {isDutyToday && (
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-[#EAF4EE] text-[#0B5D3B] text-[10px] font-bold">
                        {bi('আপনার ডিউটি', 'Your turn')}
                      </span>
                    )}
                  </div>
                </div>
                {isActiveManager && dutyMember?.uid && waterSettings.reminderEnabled && (
                  <button
                    type="button"
                    disabled={remBusy}
                    onClick={handleSendWaterReminder}
                    className="px-3 py-1.5 rounded-xl bg-[#FFF7ED] text-[#C2410C] text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    {bi('রিমাইন্ডার পাঠান', 'Send Reminder')}
                  </button>
                )}
              </div>

              {/* Latest Status & Tap Controls */}
              <div className="space-y-2 pt-1 border-t border-[#E3E9E4] dark:border-[#24382D]">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#5B6B62] dark:text-[#9BB0A3]">
                    {bi('সর্বশেষ অবস্থা', 'Current Status')}
                  </span>
                  {latestMotorLog ? (
                    <span
                      className={`px-2 py-0.5 rounded-md font-bold ${
                        latestMotorLog.status === 'on'
                          ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                          : 'bg-[#F3F4F6] text-[#5B6B62]'
                      }`}
                    >
                      {latestMotorLog.status === 'on'
                        ? bi('মোটর চালু', 'Motor ON')
                        : bi('মোটর বন্ধ', 'Motor OFF')}{' '}
                      · {latestMotorLog.actorName}
                    </span>
                  ) : (
                    <span className="text-[#5B6B62]">{bi('কোনো লগ নেই', 'No logs yet')}</span>
                  )}
                </div>

                {canToggleMotor ? (
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={motorBusy}
                      onClick={() => handleMotorToggle('on')}
                      className="py-2.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Power className="w-4 h-4" />
                      {bi('মোটর চালু', 'Motor ON')}
                    </button>
                    <button
                      type="button"
                      disabled={motorBusy}
                      onClick={() => handleMotorToggle('off')}
                      className="py-2.5 rounded-xl bg-[#F97316] hover:bg-[#EA650C] text-white text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Power className="w-4 h-4" />
                      {bi('মোটর বন্ধ', 'Motor OFF')}
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] text-[#5B6B62] dark:text-[#9BB0A3] text-center">
                    {bi(
                      'আজকের ডিউটি সদস্য অথবা ম্যানেজার মোটর চালু/বন্ধ স্ট্যাটাস দিতে পারবেন।',
                      "Only today's duty member or the manager can toggle motor status."
                    )}
                  </p>
                )}
              </div>
              {waterSettings.note && (
                <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3]">{waterSettings.note}</p>
              )}
            </section>

            {/* Water Logs History */}
            <section className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE]">
                {bi('মোটর ইতিহাস', 'Motor History')}
              </h3>
              {waterLogs.length === 0 ? (
                <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3] py-3 text-center">
                  {bi('এখনও কোনো মোটর লগ নেই।', 'No motor logs yet.')}
                </p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {waterLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-bold text-[#14201A] dark:text-[#EAF4EE]">
                          {log.actorName}
                        </span>
                        <span className="text-[#5B6B62] dark:text-[#9BB0A3] ml-2">
                          {formatDisplayDate(log.date, lang)}
                        </span>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md font-bold ${
                          log.status === 'on'
                            ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                            : 'bg-[#FFF7ED] text-[#C2410C]'
                        }`}
                      >
                        {log.status === 'on' ? bi('চালু', 'ON') : bi('বন্ধ', 'OFF')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : tab === 'wifi' ? (
          wifiDenied || !isActiveMember ? (
            <div className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-8 text-center space-y-2">
              <Lock className="w-8 h-8 mx-auto text-[#DC2626]" />
              <h2 className="text-base font-bold text-[#14201A] dark:text-[#EAF4EE]">
                {bi('WiFi তথ্য সংরক্ষিত', 'WiFi Access Restricted')}
              </h2>
              <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3]">
                {bi(
                  'কেবল সক্রিয় মেস সদস্যরা WiFi নাম ও পাসওয়ার্ড দেখতে পারবেন। মেস ত্যাগ করলে অ্যাক্সেস সাথে সাথে বন্ধ হয়ে যায়।',
                  'Only active mess members can view WiFi credentials. Access is revoked immediately upon leaving.'
                )}
              </p>
            </div>
          ) : (
            <>
              <section className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE] flex items-center gap-1.5">
                      <Wifi className="w-4 h-4 text-[#0B5D3B]" />
                      {bi('মেস WiFi তথ্য', 'Mess WiFi Credentials')}
                    </h2>
                    <p className="text-[11px] text-[#5B6B62] dark:text-[#9BB0A3] mt-0.5 flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      {bi(
                        'শুধু সক্রিয় সদস্যদের জন্য · ফিড বা চ্যাট এক্সপোর্টে যায় না',
                        'Active members only · never in feed or exports'
                      )}
                    </p>
                  </div>
                  {isActiveManager && (
                    <button
                      type="button"
                      onClick={openWifiEdit}
                      className="px-2.5 py-1.5 rounded-xl bg-[#F7F8F5] dark:bg-[#1B2C22] text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      {wifiCreds ? bi('এডিট', 'Edit') : bi('যোগ করুন', 'Add')}
                    </button>
                  )}
                </div>

                {!wifiCreds ? (
                  <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3] py-4 text-center">
                    {bi('ম্যানেজার এখনও WiFi তথ্য যোগ করেননি।', 'No WiFi details configured yet.')}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] p-2.5">
                        <div className="text-[#5B6B62] dark:text-[#9BB0A3]">{bi('নেটওয়ার্ক (SSID)', 'Network (SSID)')}</div>
                        <div className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE] mt-0.5 break-all">
                          {wifiCreds.ssid}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] p-2.5">
                        <div className="text-[#5B6B62] dark:text-[#9BB0A3]">{bi('মাসিক বিল', 'Monthly Bill')}</div>
                        <div className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE] tabular-nums mt-0.5">
                          {wifiCreds.monthlyBill > 0 ? formatTaka(wifiCreds.monthlyBill) : '—'}
                        </div>
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#5B6B62] dark:text-[#9BB0A3]">{bi('পাসওয়ার্ড', 'Password')}</div>
                        <div className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE] font-mono break-all">
                          {showPassword ? wifiCreds.password || '—' : '••••••••'}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="p-2 rounded-lg bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] cursor-pointer"
                          aria-label={bi('দেখুন/লুকান', 'Toggle password')}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={copyPassword}
                          className="p-2 rounded-lg bg-[#0B5D3B] text-white cursor-pointer"
                          aria-label={bi('কপি', 'Copy')}
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    {(wifiCreds.provider || wifiCreds.packageInfo) && (
                      <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A3]">
                        {wifiCreds.provider}
                        {wifiCreds.provider && wifiCreds.packageInfo ? ' · ' : ''}
                        {wifiCreds.packageInfo}
                      </div>
                    )}
                  </div>
                )}

                {isActiveManager && !isCurrentMonthClosed && (
                  <button
                    type="button"
                    onClick={() => openWifiBillModal()}
                    className="w-full py-2.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ReceiptText className="w-4 h-4" />
                    {bi('WiFi বিল হিসেবে ভাগ করুন (একবারই)', 'Split WiFi Bill into Hisab (Once)')}
                  </button>
                )}
              </section>

              <section className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-4 space-y-2.5">
                <h3 className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE]">
                  {bi('WiFi বিল ইতিহাস', 'WiFi Bill History')}
                </h3>
                {wifiBills.length === 0 ? (
                  <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3] py-3 text-center">
                    {bi('এখনও কোনো WiFi বিল ভাগ করা হয়নি।', 'No WiFi bills split yet.')}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {wifiBills.map((b) => (
                      <div
                        key={b.id}
                        className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] p-3 flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="font-bold text-sm text-[#14201A] dark:text-[#EAF4EE] tabular-nums">
                            {formatTaka(b.amount)}{' '}
                            <span className="text-[11px] font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] ml-1 inline-flex items-center gap-0.5">
                              <CheckCircle2 className="w-3 h-3" />
                              {bi('হিসাবে একবারই', 'In Hisab once')}
                            </span>
                          </div>
                          <div className="text-[#5B6B62] dark:text-[#9BB0A3]">
                            {formatDisplayDate(b.date, lang)} · {getPaidFromLabel(b.paidFrom, 'short', lang)} · {WIFI_SPLIT_LABELS[b.splitMode][lang]}
                          </div>
                        </div>
                        {isActiveManager && monthsByKey.get(b.monthKey)?.status !== 'closed' && (
                          <button
                            type="button"
                            onClick={() => openWifiBillModal(b)}
                            className="p-2 rounded-lg bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )
        ) : keysDenied || !isActiveMember ? (
          <div className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-8 text-center space-y-2">
            <Lock className="w-8 h-8 mx-auto text-[#DC2626]" />
            <h2 className="text-base font-bold text-[#14201A] dark:text-[#EAF4EE]">
              {bi('চাবি রেজিস্টার সংরক্ষিত', 'Key Register Restricted')}
            </h2>
            <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3]">
              {bi(
                'কেবল সক্রিয় মেস সদস্যরা চাবি রেজিস্টার দেখতে পারবেন।',
                'Only active mess members can access the key register.'
              )}
            </p>
          </div>
        ) : (
          <>
            {/* Pending Key Handovers */}
            {pendingHandovers.length > 0 && (
              <section className="rounded-2xl bg-[#FFF7ED] dark:bg-[#7C2D12]/25 border border-[#FED7AA] dark:border-[#7C2D12] p-4 space-y-2.5">
                <h3 className="text-sm font-bold text-[#C2410C] dark:text-[#FDBA74]">
                  {bi('অপেক্ষমাণ চাবি হস্তান্তর', 'Pending Handovers')} ({pendingHandovers.length})
                </h3>
                {pendingHandovers.map((h) => {
                  const isReceiver = Boolean(
                    (myMember && h.toMemberId === myMember.id) || (h.toUid && h.toUid === user?.uid)
                  );
                  const canCancel = Boolean(isActiveManager || h.createdBy === user?.uid);
                  return (
                    <div
                      key={h.id}
                      className="rounded-xl bg-white dark:bg-[#132019] p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-bold text-[#14201A] dark:text-[#EAF4EE]">
                          {h.keyLabel}: {h.fromName} → {h.toName}
                        </div>
                        {h.note && <div className="text-[#5B6B62] dark:text-[#9BB0A3]">{h.note}</div>}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {(isReceiver || isActiveManager) && (
                          <button
                            type="button"
                            onClick={() => handleConfirmHandover(h)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#0B5D3B] text-white font-bold cursor-pointer"
                          >
                            {bi('গ্রহণ নিশ্চিত', 'Confirm')}
                          </button>
                        )}
                        {canCancel && (
                          <button
                            type="button"
                            onClick={() => handleCancelHandover(h)}
                            className="px-2 py-1.5 rounded-lg bg-[#F3F4F6] dark:bg-[#24382D] font-bold cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </section>
            )}

            {/* Key List */}
            <section className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE] flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-[#0B5D3B]" />
                  {bi('মেস ও রুমের চাবি তালিকা', 'Mess & Room Keys')}
                </h2>
                {isActiveManager && (
                  <button
                    type="button"
                    onClick={() => openKeyModal()}
                    className="px-2.5 py-1.5 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {bi('চাবি যোগ', 'Add Key')}
                  </button>
                )}
              </div>

              {keys.length === 0 ? (
                <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3] py-4 text-center">
                  {bi('এখনও কোনো চাবি নিবন্ধিত হয়নি।', 'No keys registered yet.')}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {keys.map((k) => {
                    const isHolder = Boolean(myMember && k.holderMemberId === myMember.id);
                    return (
                      <div
                        key={k.id}
                        className={`rounded-xl border p-3 space-y-2 ${
                          k.status === 'lost'
                            ? 'bg-[#FEF2F2] dark:bg-[#7F1D1D]/20 border-[#FECACA] dark:border-[#991B1B]'
                            : 'bg-[#F7F8F5] dark:bg-[#0D1611] border-[#E3E9E4] dark:border-[#24382D]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE]">
                                {k.label}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-white dark:bg-[#132019] text-[10px] font-bold text-[#5B6B62]">
                                {KEY_TYPE_LABELS[k.keyType][lang]}
                              </span>
                              {k.status === 'lost' && (
                                <span className="px-1.5 py-0.5 rounded bg-[#DC2626] text-white text-[10px] font-bold inline-flex items-center gap-0.5">
                                  <AlertTriangle className="w-3 h-3" />
                                  {bi('হারিয়েছে', 'Lost')}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A3] mt-0.5">
                              {bi('বর্তমানে যার কাছে', 'Held by')}:{' '}
                              <span className="font-bold text-[#14201A] dark:text-[#EAF4EE]">
                                {k.holderName || bi('ম্যানেজার/অনির্ধারিত', 'Unassigned')}
                              </span>
                            </div>
                            {k.managerNote && (
                              <p className="text-[11px] text-[#C2410C] mt-1">
                                {bi('ম্যানেজার নোট', 'Manager note')}: {k.managerNote}
                              </p>
                            )}
                          </div>
                          {isActiveManager && (
                            <button
                              type="button"
                              onClick={() => openKeyModal(k)}
                              className="p-2 rounded-lg bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {(isActiveManager || isHolder) && k.status !== 'lost' && (
                            <button
                              type="button"
                              onClick={() => {
                                setHoKey(k);
                                setHoToMemberId('');
                                setHoNote('');
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-[#EAF4EE] text-[#0B5D3B] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ArrowRightLeft className="w-3 h-3" />
                              {bi('হস্তান্তর', 'Handover')}
                            </button>
                          )}
                          {k.status !== 'lost' && (
                            <button
                              type="button"
                              onClick={() => handleReportLost(k)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#FEE2E2] text-[#DC2626] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <AlertTriangle className="w-3 h-3" />
                              {bi('হারিয়েছে রিপোর্ট', 'Report Lost')}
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
        )}
      </main>

      {/* Water Settings Modal */}
      {waterModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4">
          <form onSubmit={handleSaveWaterSettings} className="w-full max-w-md rounded-2xl bg-white dark:bg-[#132019] p-5 space-y-3 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{bi('পানির শিডিউল সেটিংস', 'Water Schedule Settings')}</h3>
              <button type="button" onClick={() => setWaterModalOpen(false)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            {wsError && <div className="text-xs text-[#DC2626] bg-[#FEE2E2] rounded-xl px-3 py-2">{wsError}</div>}
            <label className="block space-y-1">
              <span className="text-xs font-bold">{bi('মোটর চালানোর সময় (কমা দিয়ে)', 'Times (comma separated HH:MM)')}</span>
              <input value={wsTimesText} onChange={(e) => setWsTimesText(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm tabular-nums" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold">{bi('রোটেশন শুরুর তারিখ', 'Rotation Start Date')}</span>
              <input type="date" value={wsStartDate} onChange={(e) => setWsStartDate(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm" />
            </label>
            <div className="space-y-1">
              <span className="text-xs font-bold">{bi('ডিউটি রোটেশন সদস্যরা', 'Duty Rotation Members')}</span>
              <div className="flex flex-wrap gap-1.5">
                {activeMembers.map((m) => {
                  const sel = wsRotationIds.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        setWsRotationIds((prev) =>
                          prev.includes(m.id) ? prev.filter((x) => x !== m.id) : [...prev, m.id]
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                        sel ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]' : 'bg-[#F7F8F5] dark:bg-[#0D1611] border-[#D8E2DC]'
                      }`}
                    >
                      {m.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input type="checkbox" checked={wsReminder} onChange={(e) => setWsReminder(e.target.checked)} />
              {bi('ডিউটি রিমাইন্ডার সক্রিয় রাখুন', 'Enable duty reminders')}
            </label>
            <input value={wsNote} onChange={(e) => setWsNote(e.target.value)} maxLength={200} placeholder={bi('ঐচ্ছিক নোট', 'Optional note')} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm" />
            <button type="submit" disabled={wsSaving} className="w-full py-2.5 rounded-xl bg-[#0B5D3B] text-white text-sm font-bold cursor-pointer disabled:opacity-50">
              {bi('সংরক্ষণ করুন', 'Save')}
            </button>
          </form>
        </div>
      )}

      {/* WiFi Credentials Modal */}
      {wifiModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4">
          <form onSubmit={handleSaveWifi} className="w-full max-w-md rounded-2xl bg-white dark:bg-[#132019] p-5 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{bi('WiFi তথ্য সম্পাদনা', 'Edit WiFi Credentials')}</h3>
              <button type="button" onClick={() => setWifiModalOpen(false)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            {wError && <div className="text-xs text-[#DC2626] bg-[#FEE2E2] rounded-xl px-3 py-2">{wError}</div>}
            <input required value={wSsid} onChange={(e) => setWSsid(e.target.value)} maxLength={80} placeholder="WiFi Name (SSID) *" className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm" />
            <input value={wPass} onChange={(e) => setWPass(e.target.value)} maxLength={120} placeholder={bi('পাসওয়ার্ড', 'Password')} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm font-mono" />
            <div className="grid grid-cols-2 gap-2">
              <input value={wProv} onChange={(e) => setWProv(e.target.value)} maxLength={80} placeholder={bi('ISP / প্রোভাইডার', 'Provider')} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm" />
              <input type="number" min={0} value={wBill} onChange={(e) => setWBill(e.target.value)} placeholder={bi('মাসিক বিল (৳)', 'Monthly Bill')} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm tabular-nums" />
            </div>
            <input value={wPkg} onChange={(e) => setWPkg(e.target.value)} maxLength={120} placeholder={bi('প্যাকেজ (যেমন: 30 Mbps)', 'Package info')} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm" />
            <button type="submit" disabled={wSaving} className="w-full py-2.5 rounded-xl bg-[#0B5D3B] text-white text-sm font-bold cursor-pointer disabled:opacity-50">
              {bi('সংরক্ষণ করুন', 'Save')}
            </button>
          </form>
        </div>
      )}

      {/* WiFi Bill Split Modal */}
      {wbOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!Number.isFinite(wbAmountNum) || wbAmountNum < 1) {
                setWbError(bi('সঠিক বিলের পরিমাণ দিন।', 'Enter a valid bill amount.'));
                return;
              }
              if (wbPaidFrom === 'member' && !wbPaidBy) {
                setWbError(bi('কে টাকা দিয়েছেন তা নির্বাচন করুন।', 'Select who paid.'));
                return;
              }
              if (wbComputedSplit.error) {
                setWbError(wbComputedSplit.error);
                return;
              }
              setWbError(null);
              setWbConfirmOpen(true);
            }}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#132019] p-5 space-y-3 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{bi('WiFi বিল হিসাব ভাগ', 'Split WiFi Bill')}</h3>
              <button type="button" onClick={() => setWbOpen(false)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            {wbError && <div className="text-xs text-[#DC2626] bg-[#FEE2E2] rounded-xl px-3 py-2">{wbError}</div>}
            <div className="grid grid-cols-2 gap-2">
              <input type="number" min={1} required value={wbAmount} onChange={(e) => setWbAmount(e.target.value)} placeholder={bi('মোট বিল (৳)', 'Amount (৳)')} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm tabular-nums" />
              <input type="date" required value={wbDate} onChange={(e) => setWbDate(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select value={wbPaidFrom} onChange={(e) => setWbPaidFrom(e.target.value as FixedCostPaidFrom)} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm">
                <option value="fund">{getPaidFromLabel('fund', 'full', lang)}</option>
                <option value="manager">{getPaidFromLabel('manager', 'full', lang)}</option>
                <option value="member">{getPaidFromLabel('member', 'full', lang)}</option>
              </select>
              <select value={wbSplitMode} onChange={(e) => setWbSplitMode(e.target.value as WifiSplitMode)} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm">
                {(Object.keys(WIFI_SPLIT_LABELS) as WifiSplitMode[]).map((k) => (
                  <option key={k} value={k}>{WIFI_SPLIT_LABELS[k][lang]}</option>
                ))}
              </select>
            </div>
            {wbPaidFrom === 'member' && (
              <select value={wbPaidBy} onChange={(e) => setWbPaidBy(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm">
                <option value="">{bi('সদস্য নির্বাচন', 'Select member')}</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            )}
            {wbSplitMode === 'room' && (
              <div className="space-y-1.5 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] p-2.5 text-xs">
                {wbRoomGroups.map((g) => (
                  <div key={g.roomId} className="flex justify-between items-center gap-2">
                    <span className="truncate font-semibold">{g.label}</span>
                    <input type="number" min={0} value={wbRoomDraft[g.roomId] ?? ''} onChange={(e) => setWbRoomDraft((p) => ({ ...p, [g.roomId]: e.target.value }))} className="w-24 px-2 py-1 rounded-lg border bg-white dark:bg-[#132019] text-right tabular-nums" />
                  </div>
                ))}
              </div>
            )}
            {wbSplitMode === 'custom' && (
              <div className="space-y-1.5 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] p-2.5 text-xs max-h-40 overflow-y-auto">
                {wbEligibleMembers.map((m) => (
                  <div key={m.id} className="flex justify-between items-center gap-2">
                    <span className="truncate font-semibold">{m.name}</span>
                    <input type="number" min={0} value={wbCustomDraft[m.id] ?? ''} onChange={(e) => setWbCustomDraft((p) => ({ ...p, [m.id]: e.target.value }))} className="w-24 px-2 py-1 rounded-lg border bg-white dark:bg-[#132019] text-right tabular-nums" />
                  </div>
                ))}
              </div>
            )}
            <input value={wbNote} onChange={(e) => setWbNote(e.target.value)} maxLength={200} placeholder={bi('ঐচ্ছিক নোট', 'Optional note')} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm" />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-[#0B5D3B] text-white text-sm font-bold cursor-pointer">
              {bi('খসড়া যাচাই করুন', 'Review Draft Split')}
            </button>
          </form>
        </div>
      )}

      {/* WiFi Bill Draft Confirm Modal */}
      {wbConfirmOpen && (
        <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#132019] p-5 space-y-3 shadow-2xl">
            <h3 className="text-base font-bold">{bi('WiFi বিল নিশ্চিত করুন', 'Confirm WiFi Bill Split')}</h3>
            <p className="text-xs text-[#5B6B62] tabular-nums">{formatTaka(wbAmountNum)} · {wbMonthRange.label}</p>
            <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] p-3 max-h-48 overflow-y-auto space-y-1 text-xs">
              {wbComputedSplit.shares.map((s) => (
                <div key={s.memberId} className="flex justify-between">
                  <span>{membersById.get(s.memberId) ?? s.memberId}</span>
                  <span className="font-bold tabular-nums">{formatTaka(s.share)}</span>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setWbConfirmOpen(false)} className="py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#24382D] text-xs font-bold cursor-pointer">{bi('ফিরে যান', 'Back')}</button>
              <button type="button" disabled={wbSaving} onClick={handleCommitWifiBill} className="py-2.5 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold cursor-pointer disabled:opacity-50">{bi('নিশ্চিত ও সংরক্ষণ', 'Confirm')}</button>
            </div>
          </div>
        </div>
      )}

      {/* Key Add/Edit Modal */}
      {keyModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4">
          <form onSubmit={handleSaveKey} className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#132019] p-5 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{kEditing ? bi('চাবি এডিট', 'Edit Key') : bi('নতুন চাবি যোগ', 'Add Key')}</h3>
              <button type="button" onClick={() => setKeyModalOpen(false)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            {kError && <div className="text-xs text-[#DC2626] bg-[#FEE2E2] rounded-xl px-3 py-2">{kError}</div>}
            <input required value={kLabel} onChange={(e) => setKLabel(e.target.value)} maxLength={80} placeholder={bi('চাবির নাম (যেমন: মূল গেট)', 'Key label')} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <select value={kType} onChange={(e) => setKType(e.target.value as KeyType)} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm">
                {(Object.keys(KEY_TYPE_LABELS) as KeyType[]).map((t) => <option key={t} value={t}>{KEY_TYPE_LABELS[t][lang]}</option>)}
              </select>
              <select value={kStatus} onChange={(e) => setKStatus(e.target.value as KeyStatus)} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm">
                <option value="ok">{bi('সঠিক আছে', 'OK')}</option>
                <option value="lost">{bi('হারিয়েছে', 'Lost')}</option>
              </select>
            </div>
            {kType === 'room' && (
              <select value={kRoomId} onChange={(e) => setKRoomId(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm">
                <option value="">{bi('রুম নির্বাচন', 'Select room')}</option>
                {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            )}
            <select value={kHolderId} onChange={(e) => setKHolderId(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm">
              <option value="">{bi('যার কাছে আছে (সদস্য)', 'Current holder')}</option>
              {activeMembers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <input value={kNote} onChange={(e) => setKNote(e.target.value)} maxLength={200} placeholder={bi('ম্যানেজার নোট (হারানো বা অন্য তথ্য)', 'Manager note')} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm" />
            <button type="submit" disabled={kSaving} className="w-full py-2.5 rounded-xl bg-[#0B5D3B] text-white text-sm font-bold cursor-pointer disabled:opacity-50">{bi('সংরক্ষণ করুন', 'Save')}</button>
          </form>
        </div>
      )}

      {/* Handover Modal */}
      {hoKey && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4">
          <form onSubmit={handleCreateHandover} className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#132019] p-5 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{bi('চাবি হস্তান্তর', 'Handover Key')}: {hoKey.label}</h3>
              <button type="button" onClick={() => setHoKey(null)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <select required value={hoToMemberId} onChange={(e) => setHoToMemberId(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm">
              <option value="">{bi('কাকে দিচ্ছেন নির্বাচন করুন', 'Select receiver')}</option>
              {activeMembers.filter((m) => m.id !== hoKey.holderMemberId).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <input value={hoNote} onChange={(e) => setHoNote(e.target.value)} maxLength={160} placeholder={bi('ঐচ্ছিক নোট', 'Optional note')} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm" />
            <button type="submit" disabled={hoSaving} className="w-full py-2.5 rounded-xl bg-[#0B5D3B] text-white text-sm font-bold cursor-pointer disabled:opacity-50">{bi('হস্তান্তর অনুরোধ পাঠান', 'Request Handover')}</button>
          </form>
        </div>
      )}
    </div>
  );
};
