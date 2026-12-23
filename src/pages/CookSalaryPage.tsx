import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  Lock,
  Pencil,
  Phone,
  Plus,
  ReceiptText,
  RefreshCw,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  formatDisplayDate,
  getMessMonthRange,
  getMessMonthRangeFromKey,
  getTodayDhakaYMD,
  isValidYMD,
  shiftMessMonth,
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
  computeCookMonthSummary,
  computeCookSalarySplitShares,
  COOK_DEDUCTION_LABELS,
  COOK_PAYMENT_METHOD_LABELS,
  COOK_SPLIT_LABELS,
  COOK_WEEKDAYS,
  enumerateYMDRange,
  getFriendlyCookError,
  getWeekdayName,
  getYMDWeekday,
  validateCookProfileInput,
  type CookAttendanceRecord,
  type CookAttendanceStatus,
  type CookDeductionRule,
  type CookPaymentMethod,
  type CookPaymentRecord,
  type CookPrivateContact,
  type CookProfile,
  type CookSplitMode,
} from '../lib/cookEngine';
import {
  markCookAttendance,
  saveCookAdvancePayment,
  saveCookProfile,
  saveCookSalaryWithFixedCost,
  subscribeCookAttendance,
  subscribeCookPayments,
  subscribeCookPrivateContacts,
  subscribeCooks,
} from '../lib/cookService';

export const CookSalaryPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { selectedMess, members, rooms, monthsByKey } = useMess();
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();
  const en = lang === 'en';

  const messId = selectedMess?.id ?? '';
  const isActive = Boolean(
    selectedMess && selectedMess.myStatus === 'active' && !selectedMess.deactivated
  );
  const isActiveManager = Boolean(isActive && selectedMess?.myRole === 'manager');
  const startDay = selectedMess?.monthStartDay ?? 1;
  const messQuery = '';

  const [cooks, setCooks] = useState<CookProfile[]>([]);
  const [privateContacts, setPrivateContacts] = useState<Map<string, CookPrivateContact>>(
    () => new Map()
  );
  const [attendance, setAttendance] = useState<CookAttendanceRecord[]>([]);
  const [payments, setPayments] = useState<CookPaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCookId, setSelectedCookId] = useState<string>('');

  const todayYMD = getTodayDhakaYMD();
  const defaultMonthKey = useMemo(
    () => getMessMonthRange(todayYMD, startDay).monthKey,
    [todayYMD, startDay]
  );
  const [monthKey, setMonthKey] = useState<string>(defaultMonthKey);

  // Sync default monthKey when startDay loads
  useEffect(() => {
    setMonthKey(defaultMonthKey);
  }, [defaultMonthKey]);

  // Subscribe to member-readable collections
  useEffect(() => {
    if (!messId || !selectedMess) {
      setCooks([]);
      setAttendance([]);
      setPayments([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    let cooksLoaded = false;
    const done = () => {
      if (cooksLoaded) setLoading(false);
    };
    const u1 = subscribeCooks(
      messId,
      (list) => {
        setCooks(list);
        cooksLoaded = true;
        done();
      },
      () => {
        cooksLoaded = true;
        done();
      }
    );
    const u2 = subscribeCookAttendance(messId, setAttendance, () => {});
    const u3 = subscribeCookPayments(messId, setPayments, () => {});
    return () => {
      u1();
      u2();
      u3();
    };
  }, [messId, selectedMess]);

  // Manager-only private phone subscription (rules deny regular members)
  useEffect(() => {
    if (!messId || !isActiveManager) {
      setPrivateContacts(new Map());
      return;
    }
    const u = subscribeCookPrivateContacts(messId, setPrivateContacts, () => {
      setPrivateContacts(new Map());
    });
    return () => u();
  }, [messId, isActiveManager]);

  // Pick active cook by default
  useEffect(() => {
    if (cooks.length === 0) {
      setSelectedCookId('');
      return;
    }
    if (!selectedCookId || !cooks.some((c) => c.id === selectedCookId)) {
      const active = cooks.find((c) => c.status === 'active') ?? cooks[0];
      setSelectedCookId(active.id);
    }
  }, [cooks, selectedCookId]);

  const selectedCook = useMemo(
    () => cooks.find((c) => c.id === selectedCookId) ?? null,
    [cooks, selectedCookId]
  );
  const replacedCooks = useMemo(
    () => cooks.filter((c) => c.status === 'replaced'),
    [cooks]
  );
  const activeCook = useMemo(
    () => cooks.find((c) => c.status === 'active') ?? null,
    [cooks]
  );

  const monthRange = useMemo(
    () => getMessMonthRangeFromKey(monthKey, startDay),
    [monthKey, startDay]
  );
  const isMonthClosed = monthsByKey.get(monthRange.monthKey)?.status === 'closed';
  const datesInMonth = useMemo(
    () => enumerateYMDRange(monthRange.startDate, monthRange.endDate),
    [monthRange.startDate, monthRange.endDate]
  );

  const attMap = useMemo(() => {
    const map = new Map<string, CookAttendanceRecord>();
    if (!selectedCook) return map;
    for (const a of attendance) {
      if (a.cookId === selectedCook.id && a.monthKey === monthRange.monthKey) {
        map.set(a.date, a);
      }
    }
    return map;
  }, [attendance, selectedCook, monthRange.monthKey]);

  const summary = useMemo(() => {
    if (!selectedCook) return null;
    return computeCookMonthSummary({
      cook: selectedCook,
      monthKey: monthRange.monthKey,
      monthStart: monthRange.startDate,
      monthEnd: monthRange.endDate,
      attendance,
      payments,
      isMonthClosed,
    });
  }, [selectedCook, monthRange, attendance, payments, isMonthClosed]);

  const monthPayments = useMemo(() => {
    if (!selectedCook) return [];
    return payments.filter(
      (p) => p.cookId === selectedCook.id && p.monthKey === monthRange.monthKey
    );
  }, [payments, selectedCook, monthRange.monthKey]);

  const existingSalaryPayment = useMemo(
    () => monthPayments.find((p) => p.kind === 'salary') ?? null,
    [monthPayments]
  );

  const activePhone = useMemo(() => {
    if (!isActiveManager || !selectedCook) return '';
    return privateContacts.get(selectedCook.id)?.phone ?? '';
  }, [isActiveManager, selectedCook, privateContacts]);

  const membersById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) map.set(m.id, m.name);
    return map;
  }, [members]);

  // ===== Profile Add / Edit / Replace Modal =====
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileMode, setProfileMode] = useState<'add' | 'edit' | 'replace'>('add');
  const [pName, setPName] = useState('');
  const [pPhone, setPPhone] = useState('');
  const [pSalary, setPSalary] = useState('');
  const [pJoinDate, setPJoinDate] = useState(todayYMD);
  const [pOffDay, setPOffDay] = useState(5);
  const [pDeductionRule, setPDeductionRule] = useState<CookDeductionRule>('per_day_30');
  const [pFixedRate, setPFixedRate] = useState('');
  const [pNote, setPNote] = useState('');
  const [pError, setPError] = useState<string | null>(null);
  const [pSaving, setPSaving] = useState(false);

  const openProfileModal = (mode: 'add' | 'edit' | 'replace') => {
    setProfileMode(mode);
    setPError(null);
    if (mode === 'edit' && selectedCook) {
      setPName(selectedCook.name);
      setPPhone(privateContacts.get(selectedCook.id)?.phone ?? '');
      setPSalary(String(selectedCook.monthlySalary));
      setPJoinDate(selectedCook.joinDate || todayYMD);
      setPOffDay(selectedCook.weeklyOffDay);
      setPDeductionRule(selectedCook.deductionRule);
      setPFixedRate(selectedCook.fixedDailyRate > 0 ? String(selectedCook.fixedDailyRate) : '');
      setPNote(selectedCook.note);
    } else {
      setPName('');
      setPPhone('');
      setPSalary(selectedCook ? String(selectedCook.monthlySalary) : '');
      setPJoinDate(todayYMD);
      setPOffDay(5);
      setPDeductionRule('per_day_30');
      setPFixedRate('');
      setPNote('');
    }
    setProfileModalOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !messId) return;
    const salaryNum = Number(pSalary);
    const fixedNum = pDeductionRule === 'fixed_per_day' ? Number(pFixedRate || '0') : 0;
    const err = validateCookProfileInput({
      name: pName,
      phone: pPhone,
      monthlySalary: salaryNum,
      joinDate: pJoinDate,
      weeklyOffDay: pOffDay,
      deductionRule: pDeductionRule,
      fixedDailyRate: fixedNum,
      lang,
    });
    if (err) {
      setPError(err);
      return;
    }
    setPSaving(true);
    setPError(null);
    try {
      const savedId = await saveCookProfile({
        messId,
        cookId: profileMode === 'edit' && selectedCook ? selectedCook.id : null,
        replaceOldCookId:
          profileMode === 'replace' && activeCook ? activeCook.id : null,
        replaceLeftDate: pJoinDate,
        actorUid: user.uid,
        actorName: profile?.name ?? user.displayName ?? 'ম্যানেজার',
        monthKey: monthRange.monthKey,
        name: pName,
        phone: pPhone,
        monthlySalary: salaryNum,
        joinDate: pJoinDate,
        weeklyOffDay: pOffDay,
        deductionRule: pDeductionRule,
        fixedDailyRate: fixedNum,
        note: pNote,
      });
      setSelectedCookId(savedId);
      setProfileModalOpen(false);
      showToast(
        profileMode === 'replace'
          ? bi('বুয়া পরিবর্তন হয়েছে; আগের রেকর্ড সংরক্ষিত আছে।', 'Cook replaced; previous record preserved.')
          : bi('বুয়ার তথ্য সংরক্ষিত হয়েছে।', 'Cook profile saved.'),
        'success'
      );
    } catch (error) {
      setPError(getFriendlyCookError(error, lang));
    } finally {
      setPSaving(false);
    }
  };

  // ===== Attendance Quick Marking =====
  const [attDay, setAttDay] = useState<string | null>(null);
  const [attNote, setAttNote] = useState('');
  const [attSaving, setAttSaving] = useState(false);

  const openAttendancePicker = (ymd: string) => {
    if (!isActiveManager || isMonthClosed || !selectedCook) return;
    setAttDay(ymd);
    setAttNote(attMap.get(ymd)?.note ?? '');
  };

  const handleMarkAttendance = async (status: CookAttendanceStatus) => {
    if (!user || !messId || !selectedCook || !attDay || isMonthClosed) return;
    setAttSaving(true);
    try {
      await markCookAttendance({
        messId,
        cookId: selectedCook.id,
        date: attDay,
        monthKey: monthRange.monthKey,
        status,
        note: attNote,
        actorUid: user.uid,
      });
      setAttDay(null);
      showToast(bi('হাজিরা সংরক্ষিত হয়েছে।', 'Attendance saved.'), 'success');
    } catch (error) {
      showToast(getFriendlyCookError(error, lang), 'error');
    } finally {
      setAttSaving(false);
    }
  };

  // ===== Advance Modal =====
  const [advOpen, setAdvOpen] = useState(false);
  const [advEditing, setAdvEditing] = useState<CookPaymentRecord | null>(null);
  const [advDate, setAdvDate] = useState(todayYMD);
  const [advAmount, setAdvAmount] = useState('');
  const [advMethod, setAdvMethod] = useState<CookPaymentMethod>('cash');
  const [advPaidFrom, setAdvPaidFrom] = useState<FixedCostPaidFrom>('fund');
  const [advPaidByMemberId, setAdvPaidByMemberId] = useState('');
  const [advNote, setAdvNote] = useState('');
  const [advError, setAdvError] = useState<string | null>(null);
  const [advSaving, setAdvSaving] = useState(false);

  const openAdvanceModal = (editing?: CookPaymentRecord) => {
    setAdvError(null);
    if (editing) {
      setAdvEditing(editing);
      setAdvDate(editing.date);
      setAdvAmount(String(editing.amount));
      setAdvMethod(editing.method);
      setAdvPaidFrom(editing.paidFrom);
      setAdvPaidByMemberId(editing.paidByMemberId ?? '');
      setAdvNote(editing.note);
    } else {
      setAdvEditing(null);
      const safeDate =
        todayYMD >= monthRange.startDate && todayYMD <= monthRange.endDate
          ? todayYMD
          : monthRange.endDate;
      setAdvDate(safeDate);
      setAdvAmount('');
      setAdvMethod('cash');
      setAdvPaidFrom('fund');
      setAdvPaidByMemberId('');
      setAdvNote('');
    }
    setAdvOpen(true);
  };

  const handleSaveAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !messId || !selectedCook) return;
    const amt = roundTaka(Number(advAmount));
    if (!Number.isFinite(amt) || amt < 1 || amt > 1_000_000) {
      setAdvError(bi('সঠিক অগ্রিমের পরিমাণ দিন (কমপক্ষে ৳1)।', 'Enter a valid advance amount (at least ৳1).'));
      return;
    }
    if (!isValidYMD(advDate)) {
      setAdvError(bi('সঠিক তারিখ নির্বাচন করুন।', 'Select a valid date.'));
      return;
    }
    if (advPaidFrom === 'member' && !advPaidByMemberId) {
      setAdvError(bi('কোন সদস্য টাকা দিয়েছেন তা নির্বাচন করুন।', 'Select which member paid.'));
      return;
    }
    setAdvSaving(true);
    setAdvError(null);
    try {
      await saveCookAdvancePayment({
        messId,
        paymentId: advEditing?.id ?? null,
        cookId: selectedCook.id,
        cookName: selectedCook.name,
        date: advDate,
        monthKey: monthRange.monthKey,
        amount: amt,
        method: advMethod,
        paidFrom: advPaidFrom,
        paidByMemberId: advPaidFrom === 'member' ? advPaidByMemberId : null,
        note: advNote,
        actorUid: user.uid,
        actorName: profile?.name ?? user.displayName ?? 'ম্যানেজার',
      });
      setAdvOpen(false);
      showToast(bi('অগ্রিম সংরক্ষিত হয়েছে (বেতন থেকে বাদ যাবে)।', 'Advance saved (deducted from payable).'), 'success');
    } catch (error) {
      setAdvError(getFriendlyCookError(error, lang));
    } finally {
      setAdvSaving(false);
    }
  };

  // ===== Salary Payment + Fixed-Cost Split Modal (with Draft Confirm) =====
  const [salOpen, setSalOpen] = useState(false);
  const [salConfirmOpen, setSalConfirmOpen] = useState(false);
  const [salEditing, setSalEditing] = useState<CookPaymentRecord | null>(null);
  const [salDate, setSalDate] = useState(todayYMD);
  const [salAmount, setSalAmount] = useState('');
  const [salMethod, setSalMethod] = useState<CookPaymentMethod>('cash');
  const [salPaidFrom, setSalPaidFrom] = useState<FixedCostPaidFrom>('fund');
  const [salPaidByMemberId, setSalPaidByMemberId] = useState('');
  const [salSplitMode, setSalSplitMode] = useState<CookSplitMode>('equal');
  const [roomDraft, setRoomDraft] = useState<Record<string, string>>({});
  const [customDraft, setCustomDraft] = useState<Record<string, string>>({});
  const [salNote, setSalNote] = useState('');
  const [salError, setSalError] = useState<string | null>(null);
  const [salSaving, setSalSaving] = useState(false);

  const monthRoomGroups = useMemo(
    () =>
      buildRoomGroupsForMonth({
        members,
        rooms,
        monthStart: monthRange.startDate,
        monthEnd: monthRange.endDate,
        lang,
      }),
    [members, rooms, monthRange.startDate, monthRange.endDate, lang]
  );

  const eligibleMembers = useMemo(
    () =>
      members.filter(
        (m) => computeMemberDaysInMonth(m, monthRange.startDate, monthRange.endDate) > 0
      ),
    [members, monthRange.startDate, monthRange.endDate]
  );

  const openSalaryModal = (editing?: CookPaymentRecord) => {
    if (!summary) return;
    setSalError(null);
    setSalConfirmOpen(false);
    if (editing) {
      setSalEditing(editing);
      setSalDate(editing.date);
      setSalAmount(String(editing.amount));
      setSalMethod(editing.method);
      setSalPaidFrom(editing.paidFrom);
      setSalPaidByMemberId(editing.paidByMemberId ?? '');
      setSalSplitMode('equal');
      setSalNote(editing.note);
    } else {
      setSalEditing(null);
      const safeDate =
        todayYMD >= monthRange.startDate && todayYMD <= monthRange.endDate
          ? todayYMD
          : monthRange.endDate;
      setSalDate(safeDate);
      setSalAmount(String(Math.max(1, summary.netPayable)));
      setSalMethod('cash');
      setSalPaidFrom('fund');
      setSalPaidByMemberId('');
      setSalSplitMode('equal');
      setSalNote('');
    }
    setRoomDraft({});
    setCustomDraft({});
    setSalOpen(true);
  };

  const salAmountNum = roundTaka(Number(salAmount));
  const computedSplit = useMemo(() => {
    if (!Number.isFinite(salAmountNum) || salAmountNum < 1) {
      return { fixedCostSplitRule: 'custom' as const, shares: [] as FixedCostShare[], roomAmounts: null as FixedCostRoomAmount[] | null, error: null };
    }
    const roomAmounts: FixedCostRoomAmount[] = monthRoomGroups.map((g) => ({
      roomId: g.roomId,
      amount: roundTaka(Number(roomDraft[g.roomId] ?? 0)),
    }));
    const customShares: FixedCostShare[] = eligibleMembers.map((m) => ({
      memberId: m.id,
      daysPresent: computeMemberDaysInMonth(m, monthRange.startDate, monthRange.endDate),
      share: roundTaka(Number(customDraft[m.id] ?? 0)),
    }));
    return computeCookSalarySplitShares({
      splitMode: salSplitMode,
      amount: salAmountNum,
      members,
      rooms,
      monthStart: monthRange.startDate,
      monthEnd: monthRange.endDate,
      roomAmounts,
      customShares,
      lang,
    });
  }, [
    salSplitMode,
    salAmountNum,
    members,
    rooms,
    monthRange.startDate,
    monthRange.endDate,
    monthRoomGroups,
    roomDraft,
    eligibleMembers,
    customDraft,
    lang,
  ]);

  const handleOpenSalaryConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(salAmountNum) || salAmountNum < 1 || salAmountNum > 1_000_000) {
      setSalError(bi('সঠিক বেতনের পরিমাণ দিন (কমপক্ষে ৳1)।', 'Enter a valid salary amount (at least ৳1).'));
      return;
    }
    if (!isValidYMD(salDate)) {
      setSalError(bi('সঠিক তারিখ নির্বাচন করুন।', 'Select a valid date.'));
      return;
    }
    if (salPaidFrom === 'member' && !salPaidByMemberId) {
      setSalError(bi('কোন সদস্য টাকা দিয়েছেন তা নির্বাচন করুন।', 'Select which member paid.'));
      return;
    }
    if (computedSplit.error) {
      setSalError(computedSplit.error);
      return;
    }
    setSalError(null);
    setSalConfirmOpen(true);
  };

  const handleCommitSalary = async () => {
    if (!user || !messId || !selectedCook || isMonthClosed) return;
    setSalSaving(true);
    setSalError(null);
    try {
      await saveCookSalaryWithFixedCost({
        messId,
        paymentId: salEditing?.id ?? null,
        cookId: selectedCook.id,
        cookName: selectedCook.name,
        date: salDate,
        monthKey: monthRange.monthKey,
        amount: salAmountNum,
        method: salMethod,
        paidFrom: salPaidFrom,
        paidByMemberId: salPaidFrom === 'member' ? salPaidByMemberId : null,
        fixedCostSplitRule: computedSplit.fixedCostSplitRule,
        shares: computedSplit.shares,
        roomAmounts: computedSplit.roomAmounts,
        note: salNote,
        actorUid: user.uid,
        actorName: profile?.name ?? user.displayName ?? 'ম্যানেজার',
        existingAmount: salEditing?.amount ?? null,
      });
      setSalConfirmOpen(false);
      setSalOpen(false);
      showToast(
        bi('বেতন পরিশোধ ও হিসেবে একবারই ভাগ হয়েছে।', 'Salary saved and split once into Hisab.'),
        'success'
      );
    } catch (error) {
      setSalError(getFriendlyCookError(error, lang));
      setSalConfirmOpen(false);
    } finally {
      setSalSaving(false);
    }
  };

  const calendarLeadingBlanks = datesInMonth.length > 0 ? getYMDWeekday(datesInMonth[0]) : 0;

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0D1611] pb-24">
      {/* Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:static z-20 bg-[#0B5D3B] lg:bg-transparent dark:bg-[#063D27] lg:dark:bg-transparent text-white shadow-sm lg:shadow-none">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 xl:px-8 py-3.5 lg:pt-4 lg:pb-0 flex items-center justify-between lg:justify-end gap-3">
          <div className="flex lg:hidden items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate(`/app${messQuery}`)}
              className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              aria-label={bi('ফিরে যান', 'Back')}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-[17px] font-bold truncate leading-tight">
                {bi('বুয়ার বেতন ও হাজিরা', 'Cook Salary & Attendance')}
              </h1>
              <p className="text-[11px] text-white/80 truncate">
                {selectedMess?.name ?? bi('মেস', 'Mess')}
              </p>
            </div>
          </div>
          {isActiveManager && (
            <button
              type="button"
              onClick={() => openProfileModal(activeCook ? 'replace' : 'add')}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#F97316] hover:bg-[#EA650C] text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              {activeCook ? <RefreshCw className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              <span>{activeCook ? bi('পরিবর্তন', 'Replace') : bi('যোগ করুন', 'Add Cook')}</span>
            </button>
          )}
        </div>
      </header>

      <main className="max-w-[1280px] mx-auto px-4 sm:px-6 xl:px-8 py-4 space-y-4">
        {/* Month Switcher */}
        <div className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setMonthKey(shiftMessMonth(monthRange.startDate, startDay, -1).monthKey)}
            className="w-9 h-9 rounded-xl bg-[#F7F8F5] dark:bg-[#1B2C22] hover:bg-[#EAF4EE] text-[#14201A] dark:text-[#EAF4EE] flex items-center justify-center cursor-pointer"
            aria-label={bi('আগের মাস', 'Previous month')}
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="text-center">
            <div className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE] tabular-nums">
              {monthRange.label}
            </div>
            <div className="flex items-center justify-center gap-1.5 mt-0.5">
              {isMonthClosed ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">
                  <Lock className="w-3 h-3" />
                  {bi('মাস বন্ধ (চূড়ান্ত)', 'Month Closed (Final)')}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#F97316]">
                  <Clock className="w-3 h-3" />
                  {bi('আনুমানিক (মাস খোলা)', 'Estimated (Month Open)')}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMonthKey(shiftMessMonth(monthRange.startDate, startDay, 1).monthKey)}
            className="w-9 h-9 rounded-xl bg-[#F7F8F5] dark:bg-[#1B2C22] hover:bg-[#EAF4EE] text-[#14201A] dark:text-[#EAF4EE] flex items-center justify-center cursor-pointer"
            aria-label={bi('পরের মাস', 'Next month')}
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        {/* Loading / Empty State */}
        {loading ? (
          <div className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-10 text-center">
            <Loader2 className="w-6 h-6 animate-spin mx-auto text-[#0B5D3B]" />
          </div>
        ) : !selectedCook ? (
          <div className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-8 text-center space-y-3">
            <UserCheck className="w-10 h-10 mx-auto text-[#5B6B62]/60" />
            <h2 className="text-base font-bold text-[#14201A] dark:text-[#EAF4EE]">
              {bi('এখনও কোনো বুয়া যোগ করা হয়নি', 'No cook added yet')}
            </h2>
            <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3] max-w-sm mx-auto">
              {isActiveManager
                ? bi(
                    'বুয়ার নাম, মাসিক বেতন, সাপ্তাহিক ছুটি এবং অনুপস্থিতি কর্তনের নিয়ম যোগ করুন। ফোন নম্বর কেবল আপনি দেখতে পারবেন।',
                    'Add cook name, monthly salary, weekly off day, and absence deduction rule. The phone number is visible only to you.'
                  )
                : bi(
                    'ম্যানেজার বুয়ার তথ্য যোগ করলে এখানে হাজিরা ও বেতনের সারসংক্ষেপ দেখা যাবে।',
                    'Once the manager adds a cook, you can view attendance and salary summaries here.'
                  )}
            </p>
            {isActiveManager && (
              <button
                type="button"
                onClick={() => openProfileModal('add')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {bi('বুয়া যোগ করুন', 'Add Cook')}
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Cook Selector when replaced cooks exist */}
            {cooks.length > 1 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {cooks.map((c) => {
                  const selected = c.id === selectedCook.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedCookId(c.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                          : 'bg-white dark:bg-[#132019] text-[#14201A] dark:text-[#EAF4EE] border-[#E3E9E4] dark:border-[#24382D]'
                      }`}
                    >
                      {c.name}
                      {c.status === 'replaced' ? ` (${bi('পূর্বের', 'Past')})` : ''}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Profile Card */}
            <section className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-lg font-bold text-[#14201A] dark:text-[#EAF4EE] truncate">
                      {selectedCook.name}
                    </h2>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                        selectedCook.status === 'active'
                          ? 'bg-[#EAF4EE] text-[#0B5D3B] dark:bg-[#0B5D3B]/30 dark:text-[#6EE7B7]'
                          : 'bg-[#F3F4F6] text-[#5B6B62] dark:bg-[#24382D] dark:text-[#9BB0A3]'
                      }`}
                    >
                      {selectedCook.status === 'active'
                        ? bi('চলমান', 'Active')
                        : bi('পূর্বের বুয়া', 'Replaced')}
                    </span>
                  </div>
                  <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3] mt-0.5 tabular-nums">
                    {bi('যোগদান', 'Joined')}: {formatDisplayDate(selectedCook.joinDate, lang)}
                    {selectedCook.leftDate
                      ? ` · ${bi('বিদায়', 'Left')}: ${formatDisplayDate(selectedCook.leftDate, lang)}`
                      : ''}
                  </p>
                </div>
                {isActiveManager && (
                  <button
                    type="button"
                    onClick={() => openProfileModal('edit')}
                    className="px-2.5 py-1.5 rounded-xl bg-[#F7F8F5] dark:bg-[#1B2C22] hover:bg-[#EAF4EE] text-[#14201A] dark:text-[#EAF4EE] text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    {bi('এডিট', 'Edit')}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] p-2.5">
                  <div className="text-[#5B6B62] dark:text-[#9BB0A3]">{bi('মাসিক বেতন', 'Monthly Salary')}</div>
                  <div className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE] tabular-nums mt-0.5">
                    {formatTaka(selectedCook.monthlySalary)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] p-2.5">
                  <div className="text-[#5B6B62] dark:text-[#9BB0A3]">{bi('সাপ্তাহিক ছুটি', 'Weekly Off')}</div>
                  <div className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE] mt-0.5">
                    {getWeekdayName(selectedCook.weeklyOffDay, lang)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] p-2.5 col-span-2 sm:col-span-1">
                  <div className="text-[#5B6B62] dark:text-[#9BB0A3]">{bi('অনুপস্থিতি হার', 'Daily Deduction')}</div>
                  <div className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE] tabular-nums mt-0.5">
                    {summary && summary.dailyRate > 0
                      ? `${formatTaka(roundTaka(summary.dailyRate))}/${bi('দিন', 'day')}`
                      : bi('কাটা হবে না', 'None')}
                  </div>
                </div>
              </div>

              <div className="text-[11px] text-[#5B6B62] dark:text-[#9BB0A3] flex items-center justify-between gap-2 flex-wrap">
                <span>
                  {bi('নিয়ম', 'Rule')}: {COOK_DEDUCTION_LABELS[selectedCook.deductionRule][lang]}
                </span>
                {isActiveManager && (
                  activePhone ? (
                    <a
                      href={`tel:${activePhone.replace(/\s+/g, '')}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#EAF4EE] text-[#0B5D3B] dark:bg-[#0B5D3B]/30 dark:text-[#6EE7B7] font-bold tabular-nums"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      {activePhone} ({bi('শুধু ম্যানেজার', 'Manager only')})
                    </a>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[#5B6B62] dark:text-[#9BB0A3]">
                      <Lock className="w-3 h-3" />
                      {bi('ফোন নম্বর দেওয়া নেই (শুধু ম্যানেজার)', 'No phone added (manager only)')}
                    </span>
                  )
                )}
              </div>
              {selectedCook.note && (
                <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3] bg-[#F7F8F5] dark:bg-[#0D1611] rounded-xl px-3 py-2">
                  {selectedCook.note}
                </p>
              )}
            </section>

            {/* Payable Math Summary */}
            {summary && (
              <section className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE] flex items-center gap-1.5">
                    <Wallet className="w-4 h-4 text-[#0B5D3B]" />
                    {bi('মাসের বেতন হিসাব', 'Monthly Payable Summary')}
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                      summary.isEstimated
                        ? 'bg-[#FFF7ED] text-[#F97316]'
                        : 'bg-[#EAF4EE] text-[#0B5D3B]'
                    }`}
                  >
                    {summary.isEstimated ? bi('আনুমানিক', 'Estimated') : bi('চূড়ান্ত', 'Final')}
                  </span>
                </div>

                {/* Attendance counts */}
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-[#EAF4EE] dark:bg-[#0B5D3B]/25 p-2">
                    <div className="text-base font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                      {summary.presentDays}
                    </div>
                    <div className="text-[11px] font-semibold text-[#0B5D3B] dark:text-[#6EE7B7]">
                      {bi('উপস্থিত', 'Present')}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#FEE2E2] dark:bg-[#7F1D1D]/30 p-2">
                    <div className="text-base font-extrabold text-[#DC2626] dark:text-[#FCA5A5] tabular-nums">
                      {summary.absentDays}
                    </div>
                    <div className="text-[11px] font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
                      {bi('অনুপস্থিত', 'Absent')}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#FFF7ED] dark:bg-[#7C2D12]/30 p-2">
                    <div className="text-base font-extrabold text-[#F97316] dark:text-[#FDBA74] tabular-nums">
                      {summary.offDays}
                    </div>
                    <div className="text-[11px] font-semibold text-[#F97316] dark:text-[#FDBA74]">
                      {bi('ছুটি', 'Off')}
                    </div>
                  </div>
                </div>

                {/* Math breakdown */}
                <div className="space-y-1.5 text-xs pt-1 border-t border-[#E3E9E4] dark:border-[#24382D]">
                  <div className="flex justify-between">
                    <span className="text-[#5B6B62] dark:text-[#9BB0A3]">{bi('মূল মাসিক বেতন', 'Monthly salary')}</span>
                    <span className="font-bold tabular-nums text-[#14201A] dark:text-[#EAF4EE]">
                      {formatTaka(summary.monthlySalary)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5B6B62] dark:text-[#9BB0A3]">
                      {bi('অনুপস্থিতি কর্তন', 'Absence deduction')} ({summary.absentDays} × ৳{summary.dailyRate})
                    </span>
                    <span className="font-bold tabular-nums text-[#DC2626] dark:text-[#FCA5A5]">
                      −{formatTaka(summary.absenceDeduction)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5B6B62] dark:text-[#9BB0A3]">{bi('অগ্রিম বাদ (Advance)', 'Advance deducted')}</span>
                    <span className="font-bold tabular-nums text-[#F97316]">
                      −{formatTaka(summary.totalAdvance)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-dashed border-[#D8E2DC] dark:border-[#2D4538] text-sm">
                    <span className="font-bold text-[#14201A] dark:text-[#EAF4EE]">
                      {summary.netPayable < 0
                        ? bi('অগ্রিম বেশি নেওয়া', 'Over-advance')
                        : bi('মাস শেষে প্রদেয়', 'Month-end Payable')}
                      {summary.isEstimated ? ` (${bi('আনুমানিক', 'Est.')})` : ''}
                    </span>
                    <span
                      className={`font-extrabold tabular-nums ${
                        summary.netPayable < 0
                          ? 'text-[#DC2626]'
                          : 'text-[#0B5D3B] dark:text-[#6EE7B7]'
                      }`}
                    >
                      {formatTaka(Math.abs(summary.netPayable))}
                    </span>
                  </div>
                  {summary.totalSalaryPaid > 0 && (
                    <>
                      <div className="flex justify-between text-xs pt-1">
                        <span className="text-[#5B6B62] dark:text-[#9BB0A3]">{bi('পরিশোধিত বেতন', 'Salary paid')}</span>
                        <span className="font-bold tabular-nums text-[#0B5D3B] dark:text-[#6EE7B7]">
                          {formatTaka(summary.totalSalaryPaid)}
                        </span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-[#14201A] dark:text-[#EAF4EE]">{bi('বাকি আছে', 'Remaining due')}</span>
                        <span className="font-bold tabular-nums text-[#14201A] dark:text-[#EAF4EE]">
                          {formatTaka(Math.max(0, summary.remainingDue))}
                        </span>
                      </div>
                    </>
                  )}
                </div>

                {/* Manager Payment CTAs */}
                {isActiveManager && !isMonthClosed && (
                  <div className="grid grid-cols-2 gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => openAdvanceModal()}
                      className="py-2.5 px-3 rounded-xl bg-[#FFF7ED] hover:bg-[#FFEDD5] text-[#C2410C] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {bi('অগ্রিম দিন', 'Add Advance')}
                    </button>
                    <button
                      type="button"
                      onClick={() => openSalaryModal(existingSalaryPayment ?? undefined)}
                      className="py-2.5 px-3 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ReceiptText className="w-3.5 h-3.5" />
                      {existingSalaryPayment
                        ? bi('বেতন এডিট', 'Edit Salary')
                        : bi('বেতন পরিশোধ ও ভাগ', 'Pay & Split Salary')}
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* Attendance Calendar */}
            <section className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE] flex items-center gap-1.5">
                  <CalendarDays className="w-4 h-4 text-[#0B5D3B]" />
                  {bi('হাজিরা ক্যালেন্ডার', 'Attendance Calendar')}
                </h3>
                <span className="text-[11px] font-medium text-[#5B6B62] dark:text-[#9BB0A3]">
                  {isActiveManager && !isMonthClosed
                    ? bi('তারিখে ট্যাপ করে হাজিরা দিন', 'Tap a date to mark')
                    : bi('শুধু দেখার জন্য', 'View only')}
                </span>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-[#5B6B62] dark:text-[#9BB0A3]">
                {COOK_WEEKDAYS.map((w) => (
                  <div key={w.day} className="py-1">
                    {en ? w.shortEn : w.shortBn}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: calendarLeadingBlanks }).map((_, idx) => (
                  <div key={`b-${idx}`} />
                ))}
                {datesInMonth.map((ymd) => {
                  const rec = attMap.get(ymd);
                  const isWeeklyOff = getYMDWeekday(ymd) === selectedCook.weeklyOffDay;
                  const dayNum = Number(ymd.slice(8, 10));
                  let cls =
                    'bg-[#F7F8F5] dark:bg-[#0D1611] text-[#14201A] dark:text-[#EAF4EE] border-[#E3E9E4] dark:border-[#24382D]';
                  let label = isWeeklyOff ? bi('সাপ্তাহিক', 'Off') : '';
                  if (rec?.status === 'present') {
                    cls = 'bg-[#0B5D3B] text-white border-[#0B5D3B]';
                    label = bi('উপস্থিত', 'P');
                  } else if (rec?.status === 'absent') {
                    cls = 'bg-[#DC2626] text-white border-[#DC2626]';
                    label = bi('অনু', 'A');
                  } else if (rec?.status === 'off') {
                    cls = 'bg-[#F97316] text-white border-[#F97316]';
                    label = bi('ছুটি', 'Off');
                  } else if (isWeeklyOff) {
                    cls = 'bg-[#FFF7ED] dark:bg-[#7C2D12]/25 text-[#C2410C] dark:text-[#FDBA74] border-[#FED7AA] dark:border-[#7C2D12]';
                  }

                  const clickable = isActiveManager && !isMonthClosed;
                  return (
                    <button
                      key={ymd}
                      type="button"
                      disabled={!clickable}
                      onClick={() => openAttendancePicker(ymd)}
                      className={`h-12 rounded-xl border flex flex-col items-center justify-center leading-tight transition-transform ${cls} ${
                        clickable ? 'cursor-pointer active:scale-95' : 'cursor-default'
                      } ${ymd === todayYMD ? 'ring-2 ring-[#F97316]/60' : ''}`}
                    >
                      <span className="text-xs font-bold tabular-nums">{dayNum}</span>
                      {label && <span className="text-[9px] font-semibold opacity-90">{label}</span>}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-3 text-[11px] text-[#5B6B62] dark:text-[#9BB0A3] pt-1">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#0B5D3B]" /> {bi('উপস্থিত', 'Present')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626]" /> {bi('অনুপস্থিত', 'Absent')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#F97316]" /> {bi('ছুটি', 'Off')}
                </span>
              </div>
            </section>

            {/* Payments History */}
            <section className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-4 space-y-3">
              <h3 className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE]">
                {bi('এই মাসের লেনদেন (অগ্রিম ও বেতন)', 'Payments This Month')}
              </h3>
              {monthPayments.length === 0 ? (
                <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3] py-3 text-center">
                  {bi('এই মাসে কোনো অগ্রিম বা বেতন রেকর্ড নেই।', 'No advance or salary entries for this month.')}
                </p>
              ) : (
                <div className="space-y-2">
                  {monthPayments.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] border border-[#E3E9E4] dark:border-[#24382D] p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              p.kind === 'salary'
                                ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                                : 'bg-[#FFF7ED] text-[#C2410C]'
                            }`}
                          >
                            {p.kind === 'salary' ? bi('বেতন', 'Salary') : bi('অগ্রিম', 'Advance')}
                          </span>
                          <span className="text-sm font-extrabold text-[#14201A] dark:text-[#EAF4EE] tabular-nums">
                            {formatTaka(p.amount)}
                          </span>
                          <span className="text-[11px] text-[#5B6B62] dark:text-[#9BB0A3]">
                            {COOK_PAYMENT_METHOD_LABELS[p.method][lang]}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#5B6B62] dark:text-[#9BB0A3] mt-0.5">
                          {formatDisplayDate(p.date, lang)} · {getPaidFromLabel(p.paidFrom, 'short', lang)}
                          {p.kind === 'salary' && (
                            <span className="ml-1.5 inline-flex items-center gap-0.5 text-[#0B5D3B] dark:text-[#6EE7B7] font-semibold">
                              <CheckCircle2 className="w-3 h-3" />
                              {bi('হিসাবে একবারই যুক্ত', 'In Hisab once')}
                            </span>
                          )}
                        </div>
                        {p.note && (
                          <p className="text-[11px] text-[#5B6B62] dark:text-[#9BB0A3] mt-0.5">{p.note}</p>
                        )}
                      </div>
                      {isActiveManager && !isMonthClosed && (
                        <button
                          type="button"
                          onClick={() =>
                            p.kind === 'salary' ? openSalaryModal(p) : openAdvanceModal(p)
                          }
                          className="p-2 rounded-lg bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] text-[#14201A] dark:text-[#EAF4EE] cursor-pointer"
                          aria-label={bi('এডিট', 'Edit')}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Replaced Cooks Hint */}
            {replacedCooks.length > 0 && (
              <p className="text-[11px] text-center text-[#5B6B62] dark:text-[#9BB0A3]">
                {bi(
                  `পূর্বের ${replacedCooks.length} জন বুয়ার রেকর্ড সংরক্ষিত আছে — উপরের ট্যাব থেকে দেখতে পারবেন।`,
                  `${replacedCooks.length} previous cook record(s) preserved — switch tabs above to view.`
                )}
              </p>
            )}
          </>
        )}
      </main>

      {/* Attendance Status Modal */}
      {attDay && selectedCook && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#132019] p-4 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE]">
                {formatDisplayDate(attDay, lang)} — {selectedCook.name}
              </h3>
              <button
                type="button"
                onClick={() => setAttDay(null)}
                className="p-1 rounded-lg text-[#5B6B62] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={attNote}
              onChange={(e) => setAttNote(e.target.value)}
              maxLength={120}
              placeholder={bi('ঐচ্ছিক নোট (যেমন: দেরি / অসুস্থ)', 'Optional note (e.g., sick)')}
              className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-xs text-[#14201A] dark:text-[#EAF4EE]"
            />
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={attSaving}
                onClick={() => handleMarkAttendance('present')}
                className="py-2.5 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {bi('উপস্থিত', 'Present')}
              </button>
              <button
                type="button"
                disabled={attSaving}
                onClick={() => handleMarkAttendance('absent')}
                className="py-2.5 rounded-xl bg-[#DC2626] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {bi('অনুপস্থিত', 'Absent')}
              </button>
              <button
                type="button"
                disabled={attSaving}
                onClick={() => handleMarkAttendance('off')}
                className="py-2.5 rounded-xl bg-[#F97316] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {bi('ছুটি', 'Off')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Profile Add/Edit/Replace Modal */}
      {profileModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4">
          <form
            onSubmit={handleSaveProfile}
            className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#132019] p-5 space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#EAF4EE]">
                {profileMode === 'replace'
                  ? bi('নতুন বুয়া দিয়ে পরিবর্তন', 'Replace Cook')
                  : profileMode === 'edit'
                    ? bi('বুয়ার তথ্য এডিট', 'Edit Cook Profile')
                    : bi('নতুন বুয়া যোগ করুন', 'Add Cook')}
              </h3>
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                className="p-1 text-[#5B6B62] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {profileMode === 'replace' && activeCook && (
              <p className="text-xs text-[#C2410C] bg-[#FFF7ED] rounded-xl px-3 py-2">
                {bi(
                  `"${activeCook.name}"-এর আগের হাজিরা ও বেতনের রেকর্ড সংরক্ষিত থাকবে।`,
                  `Previous attendance and salary records for "${activeCook.name}" will be preserved.`
                )}
              </p>
            )}
            {pError && (
              <div className="text-xs text-[#DC2626] bg-[#FEE2E2] rounded-xl px-3 py-2 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {pError}
              </div>
            )}
            <label className="block space-y-1">
              <span className="text-xs font-bold text-[#14201A] dark:text-[#EAF4EE]">{bi('বুয়ার নাম', 'Cook Name')} *</span>
              <input
                type="text"
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                maxLength={80}
                required
                className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm text-[#14201A] dark:text-[#EAF4EE]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-[#14201A] dark:text-[#EAF4EE]">
                {bi('ফোন নম্বর (শুধু ম্যানেজার দেখবেন)', 'Phone (manager only)')}
              </span>
              <input
                type="tel"
                value={pPhone}
                onChange={(e) => setPPhone(e.target.value)}
                maxLength={24}
                placeholder="01XXXXXXXXX"
                className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm text-[#14201A] dark:text-[#EAF4EE] tabular-nums"
              />
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#14201A] dark:text-[#EAF4EE]">{bi('মাসিক বেতন (৳)', 'Monthly Salary (৳)')} *</span>
                <input
                  type="number"
                  min={1}
                  value={pSalary}
                  onChange={(e) => setPSalary(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm text-[#14201A] dark:text-[#EAF4EE] tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#14201A] dark:text-[#EAF4EE]">{bi('যোগদানের তারিখ', 'Join Date')} *</span>
                <input
                  type="date"
                  value={pJoinDate}
                  onChange={(e) => setPJoinDate(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm text-[#14201A] dark:text-[#EAF4EE]"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#14201A] dark:text-[#EAF4EE]">{bi('সাপ্তাহিক ছুটি', 'Weekly Off')}</span>
                <select
                  value={pOffDay}
                  onChange={(e) => setPOffDay(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm text-[#14201A] dark:text-[#EAF4EE]"
                >
                  {COOK_WEEKDAYS.map((w) => (
                    <option key={w.day} value={w.day}>
                      {en ? w.en : w.bn}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#14201A] dark:text-[#EAF4EE]">{bi('অনুপস্থিতি কর্তন', 'Deduction Rule')}</span>
                <select
                  value={pDeductionRule}
                  onChange={(e) => setPDeductionRule(e.target.value as CookDeductionRule)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm text-[#14201A] dark:text-[#EAF4EE]"
                >
                  {(Object.keys(COOK_DEDUCTION_LABELS) as CookDeductionRule[]).map((k) => (
                    <option key={k} value={k}>
                      {COOK_DEDUCTION_LABELS[k][lang]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {pDeductionRule === 'fixed_per_day' && (
              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#14201A] dark:text-[#EAF4EE]">{bi('দৈনিক কাটার পরিমাণ (৳)', 'Fixed Daily Deduction (৳)')}</span>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={pFixedRate}
                  onChange={(e) => setPFixedRate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm text-[#14201A] dark:text-[#EAF4EE] tabular-nums"
                />
              </label>
            )}
            <label className="block space-y-1">
              <span className="text-xs font-bold text-[#14201A] dark:text-[#EAF4EE]">{bi('নোট (ঐচ্ছিক)', 'Note (optional)')}</span>
              <input
                type="text"
                value={pNote}
                onChange={(e) => setPNote(e.target.value)}
                maxLength={200}
                className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm text-[#14201A] dark:text-[#EAF4EE]"
              />
            </label>
            <button
              type="submit"
              disabled={pSaving}
              className="w-full py-2.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {pSaving && <Loader2 className="w-4 h-4 animate-spin" />}
              {bi('সংরক্ষণ করুন', 'Save')}
            </button>
          </form>
        </div>
      )}

      {/* Advance Modal */}
      {advOpen && selectedCook && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4">
          <form
            onSubmit={handleSaveAdvance}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#132019] p-5 space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#EAF4EE]">
                {advEditing ? bi('অগ্রিম এডিট', 'Edit Advance') : bi('অগ্রিম যোগ করুন', 'Add Advance')}
              </h3>
              <button type="button" onClick={() => setAdvOpen(false)} className="p-1 text-[#5B6B62] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-[11px] text-[#5B6B62] dark:text-[#9BB0A3]">
              {bi(
                'অগ্রিম আলাদাভাবে ট্র্যাক করা হয় এবং মাস শেষে বেতন থেকে বাদ যায় (ডাবল কাউন্ট হয় না)।',
                'Advances are tracked separately and deducted from month-end payable (no double count).'
              )}
            </p>
            {advError && (
              <div className="text-xs text-[#DC2626] bg-[#FEE2E2] rounded-xl px-3 py-2">{advError}</div>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#14201A] dark:text-[#EAF4EE]">{bi('পরিমাণ (৳)', 'Amount (৳)')} *</span>
                <input
                  type="number"
                  min={1}
                  required
                  value={advAmount}
                  onChange={(e) => setAdvAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#14201A] dark:text-[#EAF4EE]">{bi('তারিখ', 'Date')} *</span>
                <input
                  type="date"
                  required
                  value={advDate}
                  onChange={(e) => setAdvDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#14201A] dark:text-[#EAF4EE]">{bi('মাধ্যম', 'Method')}</span>
                <select
                  value={advMethod}
                  onChange={(e) => setAdvMethod(e.target.value as CookPaymentMethod)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm"
                >
                  {(Object.keys(COOK_PAYMENT_METHOD_LABELS) as CookPaymentMethod[]).map((k) => (
                    <option key={k} value={k}>
                      {COOK_PAYMENT_METHOD_LABELS[k][lang]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#14201A] dark:text-[#EAF4EE]">{bi('কোন খাত থেকে', 'Paid From')}</span>
                <select
                  value={advPaidFrom}
                  onChange={(e) => setAdvPaidFrom(e.target.value as FixedCostPaidFrom)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm"
                >
                  <option value="fund">{bi('মেস ফান্ড', 'Mess Fund')}</option>
                  <option value="manager">{bi('ম্যানেজারের নিজের', 'Manager')}</option>
                  <option value="member">{bi('সদস্যের নিজের', 'Member')}</option>
                </select>
              </label>
            </div>
            {advPaidFrom === 'member' && (
              <select
                value={advPaidByMemberId}
                onChange={(e) => setAdvPaidByMemberId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm"
              >
                <option value="">{bi('সদস্য নির্বাচন করুন', 'Select member')}</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            )}
            <input
              type="text"
              value={advNote}
              onChange={(e) => setAdvNote(e.target.value)}
              maxLength={200}
              placeholder={bi('ঐচ্ছিক নোট', 'Optional note')}
              className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm"
            />
            <button
              type="submit"
              disabled={advSaving}
              className="w-full py-2.5 rounded-xl bg-[#F97316] hover:bg-[#EA650C] text-white text-sm font-bold cursor-pointer disabled:opacity-50"
            >
              {advSaving ? bi('সংরক্ষণ হচ্ছে...', 'Saving...') : bi('অগ্রিম সংরক্ষণ করুন', 'Save Advance')}
            </button>
          </form>
        </div>
      )}

      {/* Salary Payment + Fixed-Cost Split Modal */}
      {salOpen && selectedCook && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4">
          <form
            onSubmit={handleOpenSalaryConfirm}
            className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#132019] p-5 space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#14201A] dark:text-[#EAF4EE]">
                {salEditing
                  ? bi('বেতন ও হিসাব ভাগ এডিট', 'Edit Salary & Split')
                  : bi('বেতন পরিশোধ ও হিসাব ভাগ', 'Pay & Split Salary')}
              </h3>
              <button type="button" onClick={() => setSalOpen(false)} className="p-1 text-[#5B6B62] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            {salError && (
              <div className="text-xs text-[#DC2626] bg-[#FEE2E2] rounded-xl px-3 py-2">{salError}</div>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#14201A] dark:text-[#EAF4EE]">{bi('মোট বেতন (৳)', 'Salary Amount (৳)')} *</span>
                <input
                  type="number"
                  min={1}
                  required
                  value={salAmount}
                  onChange={(e) => setSalAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#14201A] dark:text-[#EAF4EE]">{bi('তারিখ', 'Date')} *</span>
                <input
                  type="date"
                  required
                  value={salDate}
                  onChange={(e) => setSalDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#14201A] dark:text-[#EAF4EE]">{bi('মাধ্যম', 'Method')}</span>
                <select
                  value={salMethod}
                  onChange={(e) => setSalMethod(e.target.value as CookPaymentMethod)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm"
                >
                  {(Object.keys(COOK_PAYMENT_METHOD_LABELS) as CookPaymentMethod[]).map((k) => (
                    <option key={k} value={k}>
                      {COOK_PAYMENT_METHOD_LABELS[k][lang]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#14201A] dark:text-[#EAF4EE]">{bi('কোন খাত থেকে', 'Paid From')}</span>
                <select
                  value={salPaidFrom}
                  onChange={(e) => setSalPaidFrom(e.target.value as FixedCostPaidFrom)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm"
                >
                  <option value="fund">{bi('মেস ফান্ড', 'Mess Fund')}</option>
                  <option value="manager">{bi('ম্যানেজারের নিজের', 'Manager')}</option>
                  <option value="member">{bi('সদস্যের নিজের', 'Member')}</option>
                </select>
              </label>
            </div>
            {salPaidFrom === 'member' && (
              <select
                value={salPaidByMemberId}
                onChange={(e) => setSalPaidByMemberId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm"
              >
                <option value="">{bi('সদস্য নির্বাচন করুন', 'Select member')}</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            )}
            <label className="block space-y-1">
              <span className="text-xs font-bold text-[#14201A] dark:text-[#EAF4EE]">{bi('ভাগ করার নিয়ম', 'Split Mode')}</span>
              <select
                value={salSplitMode}
                onChange={(e) => setSalSplitMode(e.target.value as CookSplitMode)}
                className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm"
              >
                {(Object.keys(COOK_SPLIT_LABELS) as CookSplitMode[]).map((k) => (
                  <option key={k} value={k}>
                    {COOK_SPLIT_LABELS[k][lang]}
                  </option>
                ))}
              </select>
            </label>
            {salSplitMode === 'room' && (
              <div className="space-y-1.5 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] p-3">
                {monthRoomGroups.map((g) => (
                  <div key={g.roomId} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-semibold">{g.label}</span>
                    <input
                      type="number"
                      min={0}
                      value={roomDraft[g.roomId] ?? ''}
                      onChange={(e) =>
                        setRoomDraft((prev) => ({ ...prev, [g.roomId]: e.target.value }))
                      }
                      className="w-24 px-2 py-1 rounded-lg border border-[#D8E2DC] dark:border-[#2D4538] bg-white dark:bg-[#132019] text-right tabular-nums"
                      placeholder="0"
                    />
                  </div>
                ))}
              </div>
            )}
            {salSplitMode === 'custom' && (
              <div className="space-y-1.5 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] p-3 max-h-40 overflow-y-auto">
                {eligibleMembers.map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-semibold">{m.name}</span>
                    <input
                      type="number"
                      min={0}
                      value={customDraft[m.id] ?? ''}
                      onChange={(e) =>
                        setCustomDraft((prev) => ({ ...prev, [m.id]: e.target.value }))
                      }
                      className="w-24 px-2 py-1 rounded-lg border border-[#D8E2DC] dark:border-[#2D4538] bg-white dark:bg-[#132019] text-right tabular-nums"
                      placeholder="0"
                    />
                  </div>
                ))}
              </div>
            )}
            <input
              type="text"
              value={salNote}
              onChange={(e) => setSalNote(e.target.value)}
              maxLength={200}
              placeholder={bi('ঐচ্ছিক নোট', 'Optional note')}
              className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold cursor-pointer"
            >
              {bi('খসড়া যাচাই করুন', 'Review Draft Split')}
            </button>
          </form>
        </div>
      )}

      {/* Draft Confirmation Modal */}
      {salConfirmOpen && selectedCook && (
        <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#132019] p-5 space-y-3 shadow-2xl">
            <h3 className="text-base font-bold text-[#14201A] dark:text-[#EAF4EE]">
              {bi('বেতন পরিশোধ নিশ্চিত করুন', 'Confirm Salary & Hisab Split')}
            </h3>
            <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3]">
              {selectedCook.name} · {formatTaka(salAmountNum)} · {COOK_PAYMENT_METHOD_LABELS[salMethod][lang]}
            </p>
            <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] p-3 max-h-48 overflow-y-auto space-y-1 text-xs">
              {computedSplit.shares.map((s) => (
                <div key={s.memberId} className="flex justify-between">
                  <span>{membersById.get(s.memberId) ?? s.memberId}</span>
                  <span className="font-bold tabular-nums">{formatTaka(s.share)}</span>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-[#0B5D3B] dark:text-[#6EE7B7] font-medium">
              {bi(
                'এটি ফিক্সড খরচে (বুয়ার বেতন) একবারই যোগ হবে — ডাবল কাউন্ট হবে না।',
                'Added once to Fixed Costs (Cook Salary) — never double counted.'
              )}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={salSaving}
                onClick={() => setSalConfirmOpen(false)}
                className="py-2.5 rounded-xl bg-[#F3F4F6] dark:bg-[#24382D] text-[#14201A] dark:text-[#EAF4EE] text-xs font-bold cursor-pointer"
              >
                {bi('ফিরে যান', 'Back')}
              </button>
              <button
                type="button"
                disabled={salSaving}
                onClick={handleCommitSalary}
                className="py-2.5 rounded-xl bg-[#0B5D3B] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {salSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {bi('নিশ্চিত ও সংরক্ষণ', 'Confirm & Save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
