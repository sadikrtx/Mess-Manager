import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Droplets,
  Flame,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  ReceiptText,
  X,
  Zap,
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
import { uploadUtilityMeterPhoto } from '../lib/photoUpload';
import {
  computeUtilitySplitShares,
  detectAbnormalJump,
  formatUtilityNumber,
  getFriendlyUtilityError,
  getLatestReadingForType,
  getUtilityLabel,
  getUtilityUnitLabel,
  UTILITY_METER_TYPES,
  UTILITY_SPLIT_LABELS,
  UTILITY_TYPE_META,
  validateAndComputeMeterReading,
  type UtilityBillInputMode,
  type UtilityMeterReading,
  type UtilityMeterType,
  type UtilitySplitMode,
} from '../lib/utilityMeterEngine';
import {
  allocateUtilityMeterId,
  saveUtilityMeterReadingWithFixedCost,
  subscribeUtilityMeterReadings,
} from '../lib/utilityMeterService';

const TYPE_ICON: Record<UtilityMeterType, React.FC<{ className?: string }>> = {
  electricity: Zap,
  gas: Flame,
  water: Droplets,
};

const MeterHistoryChart: React.FC<{
  type: UtilityMeterType;
  readings: UtilityMeterReading[];
  lang: 'bn' | 'en';
}> = ({ type, readings, lang }) => {
  const ordered = useMemo(
    () =>
      readings
        .filter((r) => r.type === type)
        .sort((a, b) => a.date.localeCompare(b.date) || a.createdAtMs - b.createdAtMs)
        .slice(-10),
    [readings, type]
  );

  if (ordered.length === 0) {
    return (
      <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] border border-dashed border-[#D8E2DC] dark:border-[#2D4538] p-6 text-center text-xs text-[#5B6B62] dark:text-[#9BB0A3]">
        {lang === 'en'
          ? 'No history yet for this meter. Save your first reading to see usage trends.'
          : 'এই মিটারের এখনও কোনো ইতিহাস নেই। প্রথম রিডিং সংরক্ষণ করলে ব্যবহারের চার্ট দেখাবে।'}
      </div>
    );
  }

  const maxUnits = Math.max(1, ...ordered.map((r) => Math.max(0, r.unitsUsed)));
  const avgUnits =
    ordered.reduce((sum, r) => sum + Math.max(0, r.unitsUsed), 0) / ordered.length;
  const avgPct = Math.min(100, (avgUnits / maxUnits) * 100);
  const unitLabel = getUtilityUnitLabel(type, lang);
  const baseColor = UTILITY_TYPE_META[type].colorHex;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5B6B62] dark:text-[#9BB0A3]">
        <span>
          {lang === 'en' ? 'Recent usage' : 'সাম্প্রতিক ব্যবহার'} ({ordered.length})
        </span>
        <span className="font-semibold tabular-nums">
          {lang === 'en' ? 'Avg' : 'গড়'}: {formatUtilityNumber(avgUnits)} {unitLabel}
        </span>
      </div>

      <div className="relative h-44 pt-5 pb-7 px-2 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] border border-[#E3E9E4] dark:border-[#24382D]">
        {/* Average dashed line */}
        {ordered.length > 1 && avgUnits > 0 && (
          <div
            style={{ bottom: `calc(1.75rem + ${avgPct * 0.72}%)` }}
            className="absolute left-2 right-2 border-t border-dashed border-[#5B6B62]/45 pointer-events-none"
          />
        )}

        <div className="h-full flex items-end justify-around gap-1.5">
          {ordered.map((r) => {
            const pct = Math.max(6, (Math.max(0, r.unitsUsed) / maxUnits) * 100);
            const isSpike =
              ordered.length > 1 && avgUnits > 0 && r.unitsUsed >= avgUnits * 1.6;
            const shortDate = r.date.slice(5); // MM-DD
            return (
              <div
                key={r.id}
                className="flex-1 min-w-0 h-full flex flex-col items-center justify-end gap-1"
                title={`${r.date}: ${formatUtilityNumber(r.unitsUsed)} ${unitLabel} (৳${r.totalBill})`}
              >
                <span className="text-[10px] font-bold text-[#14201A] dark:text-[#F1F5F2] tabular-nums leading-none truncate max-w-full">
                  {formatUtilityNumber(r.unitsUsed)}
                </span>
                <div className="w-full max-w-[34px] flex-1 flex items-end">
                  <div
                    style={{
                      height: `${pct}%`,
                      backgroundColor: isSpike ? '#DC2626' : baseColor,
                    }}
                    className="w-full rounded-t-md transition-all"
                  />
                </div>
                <span className="text-[10px] font-medium text-[#5B6B62] dark:text-[#9BB0A3] tabular-nums leading-none">
                  {shortDate}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export const UtilityMetersPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { selectedMess, members, rooms, monthsByKey, messesLoading } = useMess();
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const messId = selectedMess?.id ?? '';
  const isActive = Boolean(
    selectedMess && selectedMess.myStatus === 'active' && !selectedMess.deactivated
  );
  const isActiveManager = Boolean(isActive && selectedMess?.myRole === 'manager');
  const canWrite = Boolean(isActiveManager || (isActive && selectedMess?.myIsHelper));
  const messQuery = '';

  const [readings, setReadings] = useState<UtilityMeterReading[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeType, setActiveType] = useState<UtilityMeterType>('electricity');
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);

  // Form state (never auto-saved)
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<UtilityMeterReading | null>(null);
  const [meterType, setMeterType] = useState<UtilityMeterType>('electricity');
  const [date, setDate] = useState(() => getTodayDhakaYMD());
  const [prevInput, setPrevInput] = useState('');
  const [currInput, setCurrInput] = useState('');
  const [inputMode, setInputMode] = useState<UtilityBillInputMode>('rate');
  const [rateInput, setRateInput] = useState('');
  const [totalInput, setTotalInput] = useState('');
  const [splitMode, setSplitMode] = useState<UtilitySplitMode>('equal');
  const [paidFrom, setPaidFrom] = useState<FixedCostPaidFrom>('fund');
  const [paidByMemberId, setPaidByMemberId] = useState<string>('');
  const [roomDraft, setRoomDraft] = useState<Record<string, string>>({});
  const [customDraft, setCustomDraft] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [existingPhotoUrl, setExistingPhotoUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedFilePreview, setSelectedFilePreview] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Draft confirmation modal state
  const [draftConfirmOpen, setDraftConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!messId || !selectedMess) {
      setReadings([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const unsub = subscribeUtilityMeterReadings(
      messId,
      (list) => {
        setReadings(list);
        setLoading(false);
      },
      () => setLoading(false)
    );
    return () => unsub();
  }, [messId, selectedMess]);

  useEffect(() => {
    return () => {
      if (selectedFilePreview && selectedFilePreview.startsWith('blob:')) {
        URL.revokeObjectURL(selectedFilePreview);
      }
    };
  }, [selectedFilePreview]);

  const membersById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) map.set(m.id, m.name);
    return map;
  }, [members]);

  const monthRange = useMemo(() => {
    const safeDate = isValidYMD(date) ? date : getTodayDhakaYMD();
    return getMessMonthRange(safeDate, selectedMess?.monthStartDay ?? 1);
  }, [date, selectedMess?.monthStartDay]);

  const isTargetMonthClosed = monthsByKey.get(monthRange.monthKey)?.status === 'closed';
  const isExistingMonthClosed = Boolean(
    editing && monthsByKey.get(editing.monthKey)?.status === 'closed'
  );

  const presentMembers = useMemo(
    () =>
      members.filter(
        (m) => computeMemberDaysInMonth(m, monthRange.startDate, monthRange.endDate) > 0
      ),
    [members, monthRange.startDate, monthRange.endDate]
  );

  const roomGroups = useMemo(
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

  const liveMath = useMemo(() => {
    if (prevInput.trim() === '' || currInput.trim() === '') return null;
    const rateVal = rateInput.trim() === '' ? NaN : Number(rateInput);
    const totalVal = totalInput.trim() === '' ? NaN : Number(totalInput);
    return validateAndComputeMeterReading({
      previousReading: Number(prevInput),
      currentReading: Number(currInput),
      inputMode,
      unitRate: rateVal,
      totalBill: totalVal,
      lang,
    });
  }, [prevInput, currInput, inputMode, rateInput, totalInput, lang]);

  const abnormalWarning = useMemo(() => {
    if (!liveMath?.ok) return null;
    const res = detectAbnormalJump({
      type: meterType,
      unitsUsed: liveMath.value.unitsUsed,
      history: readings,
      excludeId: editing?.id ?? null,
      lang,
    });
    return res.isAbnormal ? res : null;
  }, [liveMath, meterType, readings, editing?.id, lang]);

  const liveSplit = useMemo(() => {
    if (!liveMath?.ok) return null;
    const roomAmounts: FixedCostRoomAmount[] = roomGroups.map((g) => ({
      roomId: g.roomId,
      amount: Math.max(0, Number(roomDraft[g.roomId] ?? 0) || 0),
    }));
    const customShares: FixedCostShare[] = presentMembers.map((m) => ({
      memberId: m.id,
      daysPresent: computeMemberDaysInMonth(m, monthRange.startDate, monthRange.endDate),
      share: Math.max(0, Number(customDraft[m.id] ?? 0) || 0),
    }));
    return computeUtilitySplitShares({
      splitMode,
      totalBill: liveMath.value.totalBill,
      members,
      rooms,
      monthStart: monthRange.startDate,
      monthEnd: monthRange.endDate,
      roomAmounts,
      customShares,
      lang,
    });
  }, [
    liveMath,
    roomGroups,
    roomDraft,
    presentMembers,
    customDraft,
    splitMode,
    members,
    rooms,
    monthRange.startDate,
    monthRange.endDate,
    lang,
  ]);

  const openNewForm = (type: UtilityMeterType) => {
    const latest = getLatestReadingForType(readings, type);
    setEditing(null);
    setMeterType(type);
    setDate(getTodayDhakaYMD());
    setPrevInput(latest ? String(latest.currentReading) : '');
    setCurrInput('');
    setInputMode('rate');
    setRateInput(latest && latest.unitRate > 0 ? String(latest.unitRate) : '');
    setTotalInput('');
    setSplitMode('equal');
    setPaidFrom('fund');
    setPaidByMemberId(members.find((m) => m.status !== 'left')?.id ?? '');
    setRoomDraft({});
    setCustomDraft({});
    setNote('');
    setExistingPhotoUrl(null);
    setSelectedFile(null);
    if (selectedFilePreview?.startsWith('blob:')) URL.revokeObjectURL(selectedFilePreview);
    setSelectedFilePreview(null);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditForm = (item: UtilityMeterReading) => {
    setEditing(item);
    setMeterType(item.type);
    setDate(item.date);
    setPrevInput(String(item.previousReading));
    setCurrInput(String(item.currentReading));
    setInputMode(item.inputMode);
    setRateInput(item.unitRate > 0 ? String(item.unitRate) : '');
    setTotalInput(String(item.totalBill));
    setSplitMode(item.splitMode);
    setPaidFrom(item.paidFrom);
    setPaidByMemberId(item.paidByMemberId ?? members.find((m) => m.status !== 'left')?.id ?? '');
    setRoomDraft({});
    setCustomDraft({});
    setNote(item.note);
    setExistingPhotoUrl(item.photoUrl);
    setSelectedFile(null);
    if (selectedFilePreview?.startsWith('blob:')) URL.revokeObjectURL(selectedFilePreview);
    setSelectedFilePreview(null);
    setFormError(null);
    setFormOpen(true);
  };

  const handleSelectFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (selectedFilePreview?.startsWith('blob:')) URL.revokeObjectURL(selectedFilePreview);
    setSelectedFile(file);
    setSelectedFilePreview(URL.createObjectURL(file));
  };

  const handleReviewDraft = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!isValidYMD(date)) {
      setFormError(bi('সঠিক তারিখ নির্বাচন করুন।', 'Please pick a valid date.'));
      return;
    }
    if (isTargetMonthClosed || isExistingMonthClosed) {
      setFormError(
        bi(
          'এই মাসের হিসাব বন্ধ আছে, তাই মিটার বিল যোগ বা পরিবর্তন করা যাবে না।',
          'This month is closed, so meter bills cannot be saved or edited here.'
        )
      );
      return;
    }
    if (prevInput.trim() === '' || currInput.trim() === '') {
      setFormError(
        bi('আগের ও বর্তমান উভয় রিডিং লিখুন।', 'Enter both previous and current readings.')
      );
      return;
    }
    const mathCheck = validateAndComputeMeterReading({
      previousReading: Number(prevInput),
      currentReading: Number(currInput),
      inputMode,
      unitRate: Number(rateInput),
      totalBill: Number(totalInput),
      lang,
    });
    if (!mathCheck.ok) {
      setFormError(mathCheck.error);
      return;
    }
    if (paidFrom === 'member' && !paidByMemberId) {
      setFormError(
        bi('কোন সদস্য বিল পরিশোধ করেছেন তা নির্বাচন করুন।', 'Select the member who paid the bill.')
      );
      return;
    }
    if (!liveSplit || liveSplit.error) {
      setFormError(
        liveSplit?.error || bi('ভাগের হিসাব সঠিক নয়।', 'Split calculation is invalid.')
      );
      return;
    }

    const shareSum = roundTaka(
      liveSplit.shares.reduce((acc, s) => acc + s.share, 0)
    );
    if (shareSum !== mathCheck.value.totalBill) {
      setFormError(
        bi(
          `সদস্যদের ভাগের মোট (${formatTaka(shareSum)}) এবং বিল (${formatTaka(mathCheck.value.totalBill)}) মিলছে না।`,
          `Member shares sum (${formatTaka(shareSum)}) does not match total bill (${formatTaka(mathCheck.value.totalBill)}).`
        )
      );
      return;
    }

    setDraftConfirmOpen(true);
  };

  const handleConfirmSave = async () => {
    if (!user || !selectedMess || !canWrite || !liveMath?.ok || !liveSplit || liveSplit.error) {
      return;
    }
    setSaving(true);
    try {
      const meterId = editing ? editing.id : allocateUtilityMeterId(selectedMess.id);
      let finalPhotoUrl = existingPhotoUrl;

      if (selectedFile) {
        const up = await uploadUtilityMeterPhoto({
          messId: selectedMess.id,
          meterId,
          file: selectedFile,
          lang,
        });
        if (up.url) {
          finalPhotoUrl = up.url;
        } else if (up.error) {
          showToast(up.error, 'error');
        }
      }

      await saveUtilityMeterReadingWithFixedCost({
        messId: selectedMess.id,
        meterId,
        isEdit: Boolean(editing),
        existing: editing,
        actorUid: user.uid,
        actorName: profile?.name || user.displayName || bi('ম্যানেজার', 'Manager'),
        isManager: isActiveManager,
        type: meterType,
        date,
        monthKey: monthRange.monthKey,
        previousReading: liveMath.value.previousReading,
        currentReading: liveMath.value.currentReading,
        unitsUsed: liveMath.value.unitsUsed,
        unitRate: liveMath.value.unitRate,
        totalBill: liveMath.value.totalBill,
        inputMode: liveMath.value.inputMode,
        photoUrl: finalPhotoUrl,
        splitMode,
        fixedCostSplitRule: liveSplit.fixedCostSplitRule,
        shares: liveSplit.shares,
        roomAmounts: liveSplit.roomAmounts,
        paidFrom,
        paidByMemberId: paidFrom === 'member' ? paidByMemberId : null,
        note,
      });

      setDraftConfirmOpen(false);
      setFormOpen(false);
      setActiveType(meterType);
      showToast(
        editing
          ? bi('মিটার বিল ও ফিক্সড খরচ আপডেট হয়েছে (অডিট লগসহ)।', 'Meter bill & fixed cost updated with audit log.')
          : bi('মিটার বিল ফিক্সড খরচে একবারই যুক্ত হয়েছে!', 'Meter bill added once to Fixed Costs!')
      );
    } catch (err) {
      showToast(getFriendlyUtilityError(err, lang), 'error');
    } finally {
      setSaving(false);
    }
  };

  const filteredReadings = useMemo(
    () => readings.filter((r) => r.type === activeType),
    [readings, activeType]
  );

  if (messesLoading) {
    return (
      <div className="min-h-screen bg-[#F7F8F5] dark:bg-[#0D1611] flex items-center justify-center p-6">
        <Loader2 className="w-7 h-7 animate-spin text-[#0B5D3B]" />
      </div>
    );
  }

  if (!selectedMess) {
    return (
      <div className="min-h-screen bg-[#F7F8F5] dark:bg-[#0D1611] p-6 text-center space-y-3">
        <p className="text-sm font-semibold text-[#14201A] dark:text-[#F1F5F2]">
          {bi('প্রথমে একটি মেস নির্বাচন করুন।', 'Select a mess first.')}
        </p>
        <button
          type="button"
          onClick={() => navigate('/app/more')}
          className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] text-white text-sm font-bold cursor-pointer"
        >
          {bi('ফিরে যান', 'Back')}
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0D1611] pb-16">
      {/* Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:static z-20 bg-[#063D27] lg:bg-transparent text-white border-b lg:border-b-0 border-white/10">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 xl:px-8 py-3.5 lg:pt-4 lg:pb-0 flex items-center justify-between lg:justify-end gap-3">
          <div className="flex lg:hidden items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate(`/app/more${messQuery}`)}
              aria-label={bi('ফিরে যান', 'Go back')}
              className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold leading-tight truncate">
                {bi('মিটার বিল ভাগ', 'Utility Meter Bill Split')}
              </h1>
              <p className="text-xs text-white/80 truncate">{selectedMess.name}</p>
            </div>
          </div>

          {canWrite && (
            <button
              type="button"
              onClick={() => openNewForm(activeType)}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {bi('নতুন রিডিং', 'New reading')}
            </button>
          )}
        </div>
      </header>

      <main className="max-w-[1280px] mx-auto px-4 sm:px-6 xl:px-8 py-5 space-y-5">
        {/* Meter Type Tabs */}
        <section className="grid grid-cols-3 gap-2">
          {UTILITY_METER_TYPES.map((t) => {
            const Icon = TYPE_ICON[t];
            const selected = activeType === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => setActiveType(t)}
                className={`min-h-[48px] rounded-xl border text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  selected
                    ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                    : 'bg-white dark:bg-[#15221B] text-[#14201A] dark:text-[#F1F5F2] border-[#E3E9E4] dark:border-[#24382D] hover:bg-[#EAF4EE] dark:hover:bg-[#1D2E25]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{getUtilityLabel(t, lang)}</span>
              </button>
            );
          })}
        </section>

        {/* History Chart Card */}
        <section className="rounded-2xl bg-white dark:bg-[#15221B] border border-[#E3E9E4] dark:border-[#24382D] shadow-soft p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#14201A] dark:text-[#F1F5F2]">
              {getUtilityLabel(activeType, lang)} — {bi('ব্যবহারের ইতিহাস', 'Usage History')}
            </h2>
            <button
              type="button"
              onClick={() => navigate(`/app/fixed-costs${messQuery}`)}
              className="text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1 cursor-pointer"
            >
              <ReceiptText className="w-3.5 h-3.5" />
              {bi('ফিক্সড খরচ', 'Fixed Costs')}
            </button>
          </div>
          <MeterHistoryChart type={activeType} readings={readings} lang={lang} />
        </section>

        {/* Entry / Edit Form */}
        {canWrite && formOpen && (
          <section className="rounded-2xl bg-white dark:bg-[#15221B] border-2 border-[#0B5D3B]/35 shadow-soft overflow-hidden">
            <div className="px-5 py-3.5 bg-[#EAF4EE] dark:bg-[#1D2E25] border-b border-[#E3E9E4] dark:border-[#24382D] flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                {editing
                  ? bi('মিটার রিডিং সম্পাদনা', 'Edit Meter Reading')
                  : bi('নতুন মিটার রিডিং', 'New Meter Reading')}
              </h2>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-black/5 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              </button>
            </div>

            <form onSubmit={handleReviewDraft} className="p-5 space-y-4">
              {formError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF2F2] dark:bg-[#2E1616] border border-[#DC2626]/25 px-3.5 py-2.5 text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]"
                >
                  {formError}
                </div>
              )}

              {(isTargetMonthClosed || isExistingMonthClosed) && (
                <div className="rounded-xl bg-[#FFFBEB] dark:bg-[#3A2F12] border border-[#D97706]/30 px-3.5 py-2.5 text-xs font-semibold text-[#92400E] dark:text-[#FCD34D]">
                  {bi(
                    'নির্বাচিত মাসের হিসাব বন্ধ আছে — এই মাসে মিটার বিল সংরক্ষণ বা বদলানো যাবে না।',
                    'Selected month is closed — meter bills cannot be saved or edited.'
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#14201A] dark:text-[#F1F5F2] mb-1">
                    {bi('মিটারের ধরন', 'Meter Type')}
                  </label>
                  <select
                    value={meterType}
                    onChange={(e) => {
                      const next = e.target.value as UtilityMeterType;
                      setMeterType(next);
                      if (!editing) {
                        const latest = getLatestReadingForType(readings, next);
                        setPrevInput(latest ? String(latest.currentReading) : '');
                        setRateInput(latest && latest.unitRate > 0 ? String(latest.unitRate) : '');
                      }
                    }}
                    className="w-full min-h-[44px] rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] px-3 text-sm text-[#14201A] dark:text-[#F1F5F2]"
                  >
                    {UTILITY_METER_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {getUtilityLabel(t, lang)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#14201A] dark:text-[#F1F5F2] mb-1">
                    {bi('তারিখ', 'Date')}
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] px-3 text-sm text-[#14201A] dark:text-[#F1F5F2] tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#14201A] dark:text-[#F1F5F2] mb-1">
                    {bi('আগের রিডিং', 'Previous Reading')}
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={prevInput}
                    onChange={(e) => setPrevInput(e.target.value)}
                    placeholder="0"
                    className="w-full min-h-[44px] rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] px-3 text-sm text-[#14201A] dark:text-[#F1F5F2] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#14201A] dark:text-[#F1F5F2] mb-1">
                    {bi('বর্তমান রিডিং', 'Current Reading')}
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={currInput}
                    onChange={(e) => setCurrInput(e.target.value)}
                    placeholder="0"
                    className="w-full min-h-[44px] rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] px-3 text-sm text-[#14201A] dark:text-[#F1F5F2] tabular-nums"
                  />
                </div>
              </div>

              {/* Input mode toggle */}
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setInputMode('rate')}
                    className={`min-h-[40px] rounded-xl text-xs font-bold border cursor-pointer ${
                      inputMode === 'rate'
                        ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                        : 'bg-[#F7F8F5] dark:bg-[#0D1611] text-[#5B6B62] dark:text-[#9BB0A3] border-[#D8E2DC] dark:border-[#2D4538]'
                    }`}
                  >
                    {bi('প্রতি ইউনিট দর দিয়ে', 'By Unit Rate')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputMode('total')}
                    className={`min-h-[40px] rounded-xl text-xs font-bold border cursor-pointer ${
                      inputMode === 'total'
                        ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                        : 'bg-[#F7F8F5] dark:bg-[#0D1611] text-[#5B6B62] dark:text-[#9BB0A3] border-[#D8E2DC] dark:border-[#2D4538]'
                    }`}
                  >
                    {bi('মোট বিল দিয়ে', 'By Total Bill')}
                  </button>
                </div>

                {inputMode === 'rate' ? (
                  <div>
                    <label className="block text-xs font-bold text-[#14201A] dark:text-[#F1F5F2] mb-1">
                      {bi('প্রতি ইউনিট দর (৳)', 'Rate per Unit (৳)')}
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={rateInput}
                      onChange={(e) => setRateInput(e.target.value)}
                      placeholder="e.g. 8.5"
                      className="w-full min-h-[44px] rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] px-3 text-sm text-[#14201A] dark:text-[#F1F5F2] tabular-nums"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-bold text-[#14201A] dark:text-[#F1F5F2] mb-1">
                      {bi('মোট বিল (৳)', 'Total Bill (৳)')}
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      value={totalInput}
                      onChange={(e) => setTotalInput(e.target.value)}
                      placeholder="e.g. 1500"
                      className="w-full min-h-[44px] rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] px-3 text-sm text-[#14201A] dark:text-[#F1F5F2] tabular-nums"
                    />
                  </div>
                )}
              </div>

              {/* Live Calculation Summary */}
              {liveMath && !liveMath.ok && (
                <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#2E1616] px-3.5 py-2.5 text-xs font-bold text-[#DC2626] dark:text-[#FCA5A5]">
                  {liveMath.error}
                </div>
              )}

              {liveMath?.ok && (
                <div className="rounded-xl bg-[#EAF4EE] dark:bg-[#1D2E25] border border-[#0B5D3B]/20 px-4 py-3 grid grid-cols-3 gap-2 text-center">
                  <div>
                    <div className="text-[11px] font-medium text-[#5B6B62] dark:text-[#9BB0A3]">
                      {bi('ব্যবহৃত', 'Units')}
                    </div>
                    <div className="text-sm font-bold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                      {formatUtilityNumber(liveMath.value.unitsUsed)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-[#5B6B62] dark:text-[#9BB0A3]">
                      {bi('দর/ইউনিট', 'Rate')}
                    </div>
                    <div className="text-sm font-bold text-[#14201A] dark:text-[#F1F5F2] tabular-nums">
                      ৳{formatUtilityNumber(liveMath.value.unitRate)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-[#5B6B62] dark:text-[#9BB0A3]">
                      {bi('মোট বিল', 'Total Bill')}
                    </div>
                    <div className="text-sm font-bold text-[#F97316] tabular-nums">
                      {formatTaka(liveMath.value.totalBill)}
                    </div>
                  </div>
                </div>
              )}

              {abnormalWarning && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FFFBEB] dark:bg-[#3A2F12] border border-[#D97706]/40 px-3.5 py-2.5 flex items-start gap-2 text-xs font-semibold text-[#92400E] dark:text-[#FCD34D]"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{abnormalWarning.message}</span>
                </div>
              )}

              {/* Photo Proof Attachment */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-[#14201A] dark:text-[#F1F5F2]">
                  {bi('মিটারের ছবি (প্রমাণ)', 'Meter Photo Proof')}
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleSelectFile}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[42px] px-4 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-xs font-bold text-[#14201A] dark:text-[#F1F5F2] inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Camera className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                    {selectedFile || existingPhotoUrl
                      ? bi('ছবি বদলান', 'Change photo')
                      : bi('ছবি সংযুক্ত করুন', 'Attach photo')}
                  </button>
                  {(selectedFilePreview || existingPhotoUrl) && (
                    <img
                      src={selectedFilePreview || existingPhotoUrl || ''}
                      alt={bi('মিটার ছবি', 'Meter preview')}
                      className="w-12 h-12 rounded-lg object-cover border border-[#D8E2DC]"
                    />
                  )}
                </div>
              </div>

              {/* Paid From */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#14201A] dark:text-[#F1F5F2] mb-1">
                    {bi('বিল পরিশোধের উৎস', 'Paid From')}
                  </label>
                  <select
                    value={paidFrom}
                    onChange={(e) => setPaidFrom(e.target.value as FixedCostPaidFrom)}
                    className="w-full min-h-[44px] rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] px-3 text-sm text-[#14201A] dark:text-[#F1F5F2]"
                  >
                    <option value="fund">{getPaidFromLabel('fund', 'full', lang)}</option>
                    <option value="manager">{getPaidFromLabel('manager', 'full', lang)}</option>
                    <option value="member">{getPaidFromLabel('member', 'full', lang)}</option>
                  </select>
                </div>

                {paidFrom === 'member' && (
                  <div>
                    <label className="block text-xs font-bold text-[#14201A] dark:text-[#F1F5F2] mb-1">
                      {bi('পরিশোধকারী সদস্য', 'Paid by Member')}
                    </label>
                    <select
                      value={paidByMemberId}
                      onChange={(e) => setPaidByMemberId(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] px-3 text-sm text-[#14201A] dark:text-[#F1F5F2]"
                    >
                      {members
                        .filter((m) => m.status !== 'left')
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Split Mode */}
              <div className="space-y-2.5">
                <label className="block text-xs font-bold text-[#14201A] dark:text-[#F1F5F2]">
                  {bi('ভাগের নিয়ম', 'Split Mode')}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['equal', 'prorata', 'room', 'custom'] as UtilitySplitMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSplitMode(m)}
                      className={`p-2.5 rounded-xl border text-left cursor-pointer ${
                        splitMode === m
                          ? 'bg-[#EAF4EE] dark:bg-[#1D2E25] border-[#0B5D3B] text-[#0B5D3B] dark:text-[#6EE7B7]'
                          : 'bg-[#F7F8F5] dark:bg-[#0D1611] border-[#D8E2DC] dark:border-[#2D4538] text-[#14201A] dark:text-[#F1F5F2]'
                      }`}
                    >
                      <div className="text-xs font-bold">
                        {lang === 'en' ? UTILITY_SPLIT_LABELS[m].en : UTILITY_SPLIT_LABELS[m].bn}
                      </div>
                      <div className="text-[11px] opacity-80">
                        {lang === 'en' ? UTILITY_SPLIT_LABELS[m].descEn : UTILITY_SPLIT_LABELS[m].descBn}
                      </div>
                    </button>
                  ))}
                </div>

                {/* Room-wise inputs */}
                {splitMode === 'room' && (
                  <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] border border-[#E3E9E4] dark:border-[#24382D] p-3 space-y-2">
                    {roomGroups.map((g) => (
                      <div key={g.roomId} className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#14201A] dark:text-[#F1F5F2] truncate">
                          {g.label} ({g.occupants.length})
                        </span>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={roomDraft[g.roomId] ?? ''}
                          onChange={(e) =>
                            setRoomDraft((prev) => ({ ...prev, [g.roomId]: e.target.value }))
                          }
                          placeholder="0"
                          className="w-28 min-h-[38px] rounded-lg border border-[#D8E2DC] dark:border-[#2D4538] bg-white dark:bg-[#15221B] px-2.5 text-sm text-right tabular-nums text-[#14201A] dark:text-[#F1F5F2]"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {/* Custom exact-sum inputs */}
                {splitMode === 'custom' && (
                  <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] border border-[#E3E9E4] dark:border-[#24382D] p-3 space-y-2">
                    {presentMembers.map((m) => (
                      <div key={m.id} className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#14201A] dark:text-[#F1F5F2] truncate">
                          {m.name}
                        </span>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={customDraft[m.id] ?? ''}
                          onChange={(e) =>
                            setCustomDraft((prev) => ({ ...prev, [m.id]: e.target.value }))
                          }
                          placeholder="0"
                          className="w-28 min-h-[38px] rounded-lg border border-[#D8E2DC] dark:border-[#2D4538] bg-white dark:bg-[#15221B] px-2.5 text-sm text-right tabular-nums text-[#14201A] dark:text-[#F1F5F2]"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {liveSplit?.error && liveMath?.ok && (
                  <p className="text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
                    {liveSplit.error}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-[#14201A] dark:text-[#F1F5F2] mb-1">
                  {bi('নোট (ঐচ্ছিক)', 'Note (optional)')}
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={200}
                  placeholder={bi('যেমন: মার্চ মাসের মিটার বিল', 'e.g. Monthly meter reading')}
                  className="w-full min-h-[42px] rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] px-3 text-sm text-[#14201A] dark:text-[#F1F5F2]"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="min-h-[44px] px-4 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] text-sm font-semibold text-[#5B6B62] dark:text-[#9BB0A3] cursor-pointer"
                >
                  {bi('বাতিল', 'Cancel')}
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold cursor-pointer"
                >
                  {bi('ড্রাফট পর্যালোচনা করুন', 'Review Draft')}
                </button>
              </div>
            </form>
          </section>
        )}

        {/* History List */}
        <section className="rounded-2xl bg-white dark:bg-[#15221B] border border-[#E3E9E4] dark:border-[#24382D] shadow-soft overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E3E9E4] dark:border-[#24382D] flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#14201A] dark:text-[#F1F5F2]">
              {bi('সংরক্ষিত রিডিং', 'Saved Readings')}
            </h2>
            <span className="text-xs font-bold text-[#5B6B62] dark:text-[#9BB0A3] tabular-nums">
              {filteredReadings.length}
            </span>
          </div>

          {loading ? (
            <div className="p-5 space-y-3">
              <div className="h-16 rounded-xl bg-[#F1F5F2] dark:bg-[#1D2E25] animate-pulse" />
            </div>
          ) : filteredReadings.length === 0 ? (
            <div className="p-6 text-center space-y-1.5">
              <p className="text-sm font-semibold text-[#14201A] dark:text-[#F1F5F2]">
                {bi('কোনো মিটার রিডিং পাওয়া যায়নি', 'No meter readings saved yet')}
              </p>
              <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3]">
                {canWrite
                  ? bi(
                      'উপরের “নতুন রিডিং” বাটনে ক্লিক করে প্রথম বিল ভাগ করুন।',
                      'Tap "New reading" above to record and split your first bill.'
                    )
                  : bi(
                      'ম্যানেজার বা সহ-ম্যানেজার রিডিং যোগ করলে এখানে দেখাবে।',
                      'Readings saved by your manager or co-manager will appear here.'
                    )}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E3E9E4] dark:divide-[#24382D]">
              {filteredReadings.map((item) => {
                const isClosed = monthsByKey.get(item.monthKey)?.status === 'closed';
                return (
                  <div key={item.id} className="px-5 py-4 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#14201A] dark:text-[#F1F5F2] tabular-nums">
                            {formatDisplayDate(item.date, lang)}
                          </span>
                          <span className="rounded-md bg-[#EAF4EE] dark:bg-[#1D2E25] text-[#0B5D3B] dark:text-[#6EE7B7] px-2 py-0.5 text-[11px] font-bold">
                            {lang === 'en'
                              ? UTILITY_SPLIT_LABELS[item.splitMode].en
                              : UTILITY_SPLIT_LABELS[item.splitMode].bn}
                          </span>
                        </div>
                        <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A3] tabular-nums">
                          {formatUtilityNumber(item.previousReading)} → {formatUtilityNumber(item.currentReading)} (
                          {formatUtilityNumber(item.unitsUsed)} {getUtilityUnitLabel(item.type, lang)} @ ৳
                          {formatUtilityNumber(item.unitRate)})
                        </div>
                        {item.note && (
                          <div className="text-xs text-[#5B6B62] dark:text-[#9BB0A3]">{item.note}</div>
                        )}
                      </div>

                      <div className="text-right shrink-0 space-y-1">
                        <div className="text-base font-bold text-[#F97316] tabular-nums">
                          {formatTaka(item.totalBill)}
                        </div>
                        <div className="text-[11px] text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1 font-semibold">
                          <CheckCircle2 className="w-3 h-3" />
                          {bi('হিসাব-এ যুক্ত', 'In Hisab')}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {item.photoUrl && (
                        <button
                          type="button"
                          onClick={() => setPhotoPreviewUrl(item.photoUrl)}
                          className="min-h-[34px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24382D] text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <ImageIcon className="w-3.5 h-3.5" />
                          {bi('মিটার ছবি', 'View photo')}
                        </button>
                      )}
                      {canWrite && !isClosed && (
                        <button
                          type="button"
                          onClick={() => openEditForm(item)}
                          className="min-h-[34px] px-3 rounded-lg border border-[#E3E9E4] dark:border-[#24382D] text-xs font-semibold text-[#14201A] dark:text-[#F1F5F2] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          {bi('সম্পাদনা', 'Edit')}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Draft Confirmation Modal (NEVER auto-save) */}
      {draftConfirmOpen && liveMath?.ok && liveSplit && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#15221B] border border-[#E3E9E4] dark:border-[#24382D] shadow-xl"
          >
            <div className="px-5 py-4 bg-[#EAF4EE] dark:bg-[#1D2E25] border-b border-[#E3E9E4] dark:border-[#24382D] flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                {bi('ড্রাফট নিশ্চিত করুন', 'Confirm Draft Meter Bill')}
              </h3>
              <button
                type="button"
                disabled={saving}
                onClick={() => setDraftConfirmOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-black/5 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4 text-[#0B5D3B]" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1611] border border-[#E3E9E4] dark:border-[#24382D] p-3.5 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-[#5B6B62] dark:text-[#9BB0A3]">{bi('ধরন:', 'Type:')}</span>
                  <span className="font-bold text-[#14201A] dark:text-[#F1F5F2]">
                    {getUtilityLabel(meterType, lang)} ({formatDisplayDate(date, lang)})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5B6B62] dark:text-[#9BB0A3]">{bi('রিডিং:', 'Readings:')}</span>
                  <span className="font-bold text-[#14201A] dark:text-[#F1F5F2] tabular-nums">
                    {formatUtilityNumber(liveMath.value.previousReading)} → {formatUtilityNumber(liveMath.value.currentReading)} ({formatUtilityNumber(liveMath.value.unitsUsed)} {getUtilityUnitLabel(meterType, lang)})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5B6B62] dark:text-[#9BB0A3]">{bi('প্রতি ইউনিট দর:', 'Unit rate:')}</span>
                  <span className="font-bold text-[#14201A] dark:text-[#F1F5F2] tabular-nums">
                    ৳{formatUtilityNumber(liveMath.value.unitRate)}
                  </span>
                </div>
                <div className="flex justify-between pt-1 border-t border-[#E3E9E4] dark:border-[#24382D]">
                  <span className="font-bold text-[#14201A] dark:text-[#F1F5F2]">{bi('মোট বিল:', 'Total bill:')}</span>
                  <span className="font-bold text-[#F97316] text-sm tabular-nums">
                    {formatTaka(liveMath.value.totalBill)}
                  </span>
                </div>
              </div>

              {abnormalWarning && (
                <div className="rounded-xl bg-[#FFFBEB] dark:bg-[#3A2F12] border border-[#D97706]/40 px-3 py-2 text-xs font-semibold text-[#92400E] dark:text-[#FCD34D] flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{abnormalWarning.message}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="text-xs font-bold text-[#14201A] dark:text-[#F1F5F2]">
                  {bi('সদস্যদের ভাগ', 'Split Breakdown')} ({lang === 'en' ? UTILITY_SPLIT_LABELS[splitMode].en : UTILITY_SPLIT_LABELS[splitMode].bn})
                </div>
                <div className="max-h-40 overflow-y-auto divide-y divide-[#E3E9E4] dark:divide-[#24382D] rounded-xl border border-[#E3E9E4] dark:border-[#24382D]">
                  {liveSplit.shares.map((s) => (
                    <div key={s.memberId} className="px-3 py-2 flex items-center justify-between text-xs">
                      <span className="text-[#14201A] dark:text-[#F1F5F2] font-medium truncate">
                        {membersById.get(s.memberId) || bi('সদস্য', 'Member')}
                      </span>
                      <span className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                        {formatTaka(s.share)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <p className="text-[11px] font-medium text-[#5B6B62] dark:text-[#9BB0A3]">
                {bi(
                  'এটি ফিক্সড খরচ ও হিসাব-এ একবারই যুক্ত হবে (কোনো ডাবল কাউন্ট নেই) এবং অডিট লগ সংরক্ষিত থাকবে।',
                  'This will be added once to Fixed Costs and Hisab (no double counting) with an audit log entry.'
                )}
              </p>

              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setDraftConfirmOpen(false)}
                  className="min-h-[44px] px-4 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] text-sm font-semibold text-[#5B6B62] dark:text-[#9BB0A3] cursor-pointer"
                >
                  {bi('ফিরে দেখুন', 'Back to edit')}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleConfirmSave}
                  className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] disabled:opacity-60 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {bi('নিশ্চিত করে সংরক্ষণ করুন', 'Confirm & Save')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Photo Proof Lightbox */}
      {photoPreviewUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setPhotoPreviewUrl(null)}
        >
          <div className="relative max-w-lg w-full" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPhotoPreviewUrl(null)}
              className="absolute -top-10 right-0 text-white inline-flex items-center gap-1 text-sm font-bold cursor-pointer"
            >
              <X className="w-5 h-5" />
              {bi('বন্ধ করুন', 'Close')}
            </button>
            <img
              src={photoPreviewUrl}
              alt={bi('মিটার প্রমাণ ছবি', 'Meter proof photo')}
              className="w-full max-h-[80vh] object-contain rounded-2xl bg-black"
            />
          </div>
        </div>
      )}
    </div>
  );
};
