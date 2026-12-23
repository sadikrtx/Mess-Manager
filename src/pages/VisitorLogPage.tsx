import React, { useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Clock,
  Loader2,
  LogOut,
  Moon,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  UserCheck,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { OfflineBanner } from '../components/OfflineBanner';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { formatBazarDateGroupLabel } from '../lib/bazarEngine';
import {
  formatDisplayDate,
  getDhakaNowHHMM,
  getTodayDhakaYMD,
  isValidHHMM,
  isValidYMD,
} from '../lib/dateUtils';
import {
  MEAL_LABELS,
  normalizeMealSettings,
  resolveMemberDayMeal,
  type MealType,
} from '../lib/mealEngine';
import type { MessMember } from '../lib/messService';
import {
  defaultMealSlotForTime,
  formatHHMMDisplay,
  groupVisitorLogsByDate,
  isVisitorCurrentlyInside,
  matchesVisitorSearch,
  VISITOR_LOG_CONSTRAINTS,
  type VisitorLogEntry,
} from '../lib/visitorLogEngine';
import {
  addVisitorEntry,
  canDirectWriteVisitorGuestMeal,
  linkGuestMealFromVisitor,
  markVisitorOut,
  subscribeVisitorLogs,
  updateVisitorEntry,
} from '../lib/visitorLogService';

export const VisitorLogPage: React.FC = () => {
  const { user, profile, authReady } = useAuth();
  const { selectedMess, members, planLeave, messesLoading } = useMess();
  const { isOnline } = useOfflineSync();
  const { lang, bi, t } = usePreferences();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [entries, setEntries] = useState<VisitorLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Add / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<VisitorLogEntry | null>(
    null
  );
  const [guestNameInput, setGuestNameInput] = useState('');
  const [hostMemberId, setHostMemberId] = useState('');
  const [dateInput, setDateInput] = useState(getTodayDhakaYMD());
  const [inTimeInput, setInTimeInput] = useState(getDhakaNowHHMM());
  const [outTimeInput, setOutTimeInput] = useState('');
  const [overnightInput, setOvernightInput] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [savingForm, setSavingForm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Guest meal link confirm modal state
  const [mealConfirmEntry, setMealConfirmEntry] =
    useState<VisitorLogEntry | null>(null);
  const [mealDateInput, setMealDateInput] = useState(getTodayDhakaYMD());
  const [mealSlotInput, setMealSlotInput] = useState<MealType>('lunch');
  const [linkingMeal, setLinkingMeal] = useState(false);
  const [mealError, setMealError] = useState<string | null>(null);

  // Quick Mark-Out busy tracking
  const [markingOutId, setMarkingOutId] = useState<string | null>(null);

  const isActive = Boolean(
    selectedMess && selectedMess.myStatus === 'active' && !selectedMess.deactivated
  );
  const isActiveManager = Boolean(
    selectedMess &&
      selectedMess.myRole === 'manager' &&
      selectedMess.myStatus === 'active'
  );
  const isManagerOrHelper = Boolean(
    selectedMess &&
      selectedMess.myStatus === 'active' &&
      (selectedMess.myRole === 'manager' || Boolean(selectedMess.myIsHelper))
  );

  const myMember = useMemo<MessMember | null>(() => {
    if (!user) return null;
    return members.find((m) => m.uid === user.uid) ?? null;
  }, [members, user]);

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );

  const actorName =
    profile?.name || user?.displayName || myMember?.name || 'সদস্য';

  const mealSettings = useMemo(
    () => normalizeMealSettings(selectedMess?.mealSettings),
    [selectedMess?.mealSettings]
  );

  useEffect(() => {
    if (!selectedMess || !user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(false);
    const unsub = subscribeVisitorLogs(
      selectedMess.id,
      (list) => {
        setEntries(list);
        setLoading(false);
      },
      (err) => {
        console.error('Visitor logs subscribe failed:', err);
        setLoadError(true);
        setLoading(false);
      }
    );
    return () => unsub();
  }, [selectedMess?.id, user?.uid]);

  const todayYMD = getTodayDhakaYMD();

  const filteredEntries = useMemo(
    () => entries.filter((item) => matchesVisitorSearch(item, searchQuery)),
    [entries, searchQuery]
  );

  const currentInsideEntries = useMemo(
    () => filteredEntries.filter(isVisitorCurrentlyInside),
    [filteredEntries]
  );

  const historyDateGroups = useMemo(() => {
    const pastOrDone = filteredEntries.filter(
      (item) => !isVisitorCurrentlyInside(item)
    );
    return groupVisitorLogsByDate(pastOrDone);
  }, [filteredEntries]);

  if (authReady && !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  const canManageEntry = (entry: VisitorLogEntry): boolean => {
    if (!isActive || !user) return false;
    if (isManagerOrHelper) return true;
    return Boolean(entry.hostUid && entry.hostUid === user.uid);
  };

  const handleOpenAdd = () => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setEditingEntry(null);
    setGuestNameInput('');
    setHostMemberId(myMember?.id ?? activeMembers[0]?.id ?? '');
    setDateInput(getTodayDhakaYMD());
    setInTimeInput(getDhakaNowHHMM());
    setOutTimeInput('');
    setOvernightInput(false);
    setNoteInput('');
    setFormError(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (entry: VisitorLogEntry) => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setEditingEntry(entry);
    setGuestNameInput(entry.guestName);
    setHostMemberId(entry.hostMemberId);
    setDateInput(entry.date);
    setInTimeInput(entry.inTime);
    setOutTimeInput(entry.outTime ?? '');
    setOvernightInput(entry.overnight);
    setNoteInput(entry.note ?? '');
    setFormError(null);
    setFormOpen(true);
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMess || !user || !isActive || savingForm) return;
    if (!isOnline) {
      setFormError(t('common.offlineDisabled'));
      return;
    }
    setFormError(null);

    const cleanGuest = guestNameInput.trim();
    if (!cleanGuest) {
      setFormError(bi('অতিথির নাম লিখুন।', 'Enter guest name.'));
      return;
    }
    const hostMember = activeMembers.find((m) => m.id === hostMemberId) ?? null;
    if (!hostMember) {
      setFormError(bi('আমন্ত্রণকারী সদস্য নির্বাচন করুন।', 'Select host member.'));
      return;
    }
    if (!isValidYMD(dateInput)) {
      setFormError(bi('সঠিক তারিখ দিন।', 'Enter a valid date.'));
      return;
    }
    if (!isValidHHMM(inTimeInput)) {
      setFormError(bi('সঠিক প্রবেশের সময় দিন।', 'Enter a valid in-time.'));
      return;
    }
    if (outTimeInput.trim() && !isValidHHMM(outTimeInput.trim())) {
      setFormError(bi('সঠিক বিদায়ের সময় দিন।', 'Enter a valid out-time.'));
      return;
    }

    setSavingForm(true);
    try {
      const actorRole = isActiveManager ? 'manager' : 'member';
      if (editingEntry) {
        await updateVisitorEntry({
          messId: selectedMess.id,
          entry: editingEntry,
          guestName: cleanGuest,
          hostMember,
          date: dateInput,
          inTime: inTimeInput,
          outTime: outTimeInput.trim() || null,
          outDate: outTimeInput.trim() ? getTodayDhakaYMD() : null,
          overnight: overnightInput,
          note: noteInput.trim() || null,
          actorUid: user.uid,
          actorName,
          actorRole,
        });
        showToast(bi('অতিথির তথ্য আপডেট হয়েছে ✓', 'Visitor entry updated ✓'));
      } else {
        await addVisitorEntry({
          messId: selectedMess.id,
          guestName: cleanGuest,
          hostMember,
          date: dateInput,
          inTime: inTimeInput,
          outTime: outTimeInput.trim() || null,
          outDate: outTimeInput.trim() ? dateInput : null,
          overnight: overnightInput,
          note: noteInput.trim() || null,
          actorUid: user.uid,
          actorName,
          actorRole,
        });
        showToast(bi('অতিথি এন্ট্রি যোগ হয়েছে ✓', 'Visitor added ✓'));
      }
      setFormOpen(false);
    } catch (err) {
      console.error('Save visitor failed:', err);
      setFormError(
        bi('সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।', 'Could not save visitor entry.')
      );
    } finally {
      setSavingForm(false);
    }
  };

  const handleQuickMarkOut = async (entry: VisitorLogEntry) => {
    if (!selectedMess || !user || markingOutId) return;
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    setMarkingOutId(entry.id);
    try {
      await markVisitorOut({
        messId: selectedMess.id,
        entry,
        outTime: getDhakaNowHHMM(),
        outDate: getTodayDhakaYMD(),
        actorUid: user.uid,
        actorName,
        actorRole: isActiveManager ? 'manager' : 'member',
      });
      showToast(bi('অতিথি বিদায় চিহ্নিত হয়েছে ✓', 'Marked guest out ✓'));
    } catch (err) {
      console.error('Mark visitor out failed:', err);
      showToast(
        bi('আপডেট করা যায়নি। আবার চেষ্টা করুন।', 'Could not mark guest out.'),
        'error'
      );
    } finally {
      setMarkingOutId(null);
    }
  };

  const handleOpenMealConfirm = (entry: VisitorLogEntry) => {
    if (!isOnline) {
      showToast(t('common.offlineDisabled'), 'error');
      return;
    }
    if (entry.guestMealLinked) return;
    setMealConfirmEntry(entry);
    setMealDateInput(entry.date || getTodayDhakaYMD());
    setMealSlotInput(
      defaultMealSlotForTime(entry.inTime, mealSettings.breakfastEnabled)
    );
    setMealError(null);
  };

  const willUseMealRequestFallback = useMemo(() => {
    if (!selectedMess || !mealConfirmEntry) return false;
    return !canDirectWriteVisitorGuestMeal({
      mess: selectedMess,
      isManagerOrHelper,
      dateYMD: mealDateInput,
      meal: mealSlotInput,
    });
  }, [selectedMess, mealConfirmEntry, isManagerOrHelper, mealDateInput, mealSlotInput]);

  const handleConfirmGuestMealLink = async () => {
    if (!selectedMess || !mealConfirmEntry || !user || linkingMeal) return;
    if (!isOnline) {
      setMealError(t('common.offlineDisabled'));
      return;
    }
    setLinkingMeal(true);
    setMealError(null);
    try {
      const hostMember = members.find(
        (m) => m.id === mealConfirmEntry.hostMemberId
      );
      const baseline = hostMember
        ? resolveMemberDayMeal(
            hostMember,
            mealDateInput,
            undefined,
            mealSettings,
            planLeave
          )
        : undefined;

      const res = await linkGuestMealFromVisitor({
        mess: selectedMess,
        entry: mealConfirmEntry,
        dateYMD: mealDateInput,
        meal: mealSlotInput,
        isManagerOrHelper,
        defaultBaseline: baseline
          ? {
              breakfast: baseline.breakfast,
              lunch: baseline.lunch,
              dinner: baseline.dinner,
            }
          : undefined,
        members,
        actorUid: user.uid,
        actorName,
        actorRole: isActiveManager ? 'manager' : 'member',
      });

      if (res.mode === 'already_linked') {
        showToast(
          bi(
            'এই অতিথির মিল আগেই যুক্ত করা হয়েছে',
            'Guest meal already linked'
          )
        );
      } else if (res.mode === 'meal_request') {
        showToast(
          bi(
            'ম্যানেজারের অনুমোদনের জন্য অতিথি মিল অনুরোধ পাঠানো হয়েছে ✓',
            'Guest meal request sent for approval ✓'
          )
        );
      } else {
        showToast(
          bi(
            `${mealConfirmEntry.hostName}-এর হিসাবে +১ অতিথি মিল যোগ হয়েছে ✓`,
            `+1 guest meal added to ${mealConfirmEntry.hostName} ✓`
          )
        );
      }
      setMealConfirmEntry(null);
    } catch (err) {
      console.error('Link guest meal failed:', err);
      setMealError(
        bi(
          'অতিথি মিল যোগ করা যায়নি। মাস খোলা আছে কিনা দেখুন।',
          'Could not add guest meal. Check if month is open.'
        )
      );
    } finally {
      setLinkingMeal(false);
    }
  };

  const backHref = '/app/more';

  const renderVisitorCard = (entry: VisitorLogEntry) => {
    const inside = isVisitorCurrentlyInside(entry);
    const editable = canManageEntry(entry);
    const isMarkingOut = markingOutId === entry.id;

    return (
      <div
        key={entry.id}
        className="rounded-2xl bg-white border border-[#E3E9E4] p-4 shadow-soft space-y-3"
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-base font-extrabold text-[#14201A] truncate">
                {entry.guestName}
              </h3>
              {inside ? (
                <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-0.5 text-[11px] font-bold">
                  {bi('এখনো আছে', 'Still here')}
                </span>
              ) : (
                <span className="rounded-full bg-[#F1F5F2] text-[#5B6B62] px-2.5 py-0.5 text-[11px] font-semibold">
                  {bi('বের হয়েছেন', 'Checked out')}
                </span>
              )}
              {entry.overnight && (
                <span className="rounded-full bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30 px-2.5 py-0.5 text-[11px] font-bold inline-flex items-center gap-1">
                  <Moon className="w-3 h-3" />
                  <span>{bi('রাতে থাকবেন', 'Overnight')}</span>
                </span>
              )}
            </div>

            <div className="mt-1 text-xs font-medium text-[#5B6B62] flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>
                {bi('আমন্ত্রণকারী:', 'Host:')}{' '}
                <strong className="text-[#14201A]">{entry.hostName}</strong>
              </span>
              <span className="tabular-nums">
                ·{' '}
                {entry.date === todayYMD
                  ? bi('আজ', 'Today')
                  : formatDisplayDate(entry.date, lang)}{' '}
                · {bi('প্রবেশ:', 'In:')} {formatHHMMDisplay(entry.inTime, lang)}
              </span>
              {entry.outTime && (
                <span className="tabular-nums">
                  · {bi('বিদায়:', 'Out:')} {formatHHMMDisplay(entry.outTime, lang)}
                </span>
              )}
            </div>
          </div>

          {editable && (
            <button
              type="button"
              onClick={() => handleOpenEdit(entry)}
              aria-label={t('common.edit')}
              className="w-9 h-9 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Pencil className="w-4 h-4" />
            </button>
          )}
        </div>

        {entry.note && (
          <p className="text-xs text-[#5B6B62] bg-[#F7F8F5] rounded-xl px-3 py-2 border border-[#E3E9E4] break-words">
            {entry.note}
          </p>
        )}

        {(entry.guestMealLinked || editable) && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {entry.guestMealLinked ? (
              <span className="min-h-[36px] px-3 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] text-xs font-bold inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" />
                <span>
                  {entry.guestMealRequestId && !entry.guestMealEntryId
                    ? bi('অতিথি মিল অনুরোধ পাঠানো হয়েছে', 'Guest meal requested')
                    : bi(
                        `অতিথি মিল যুক্ত (${entry.guestMealType ? MEAL_LABELS[entry.guestMealType].full : ''})`,
                        `Guest meal added (${entry.guestMealType ?? ''})`
                      )}
                </span>
              </span>
            ) : (
              editable && (
                <button
                  type="button"
                  onClick={() => handleOpenMealConfirm(entry)}
                  className="min-h-[40px] px-3 rounded-xl bg-[#FFF7ED] hover:bg-[#FFEDD5] text-[#C2410C] border border-[#F97316]/30 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <UtensilsCrossed className="w-3.5 h-3.5" />
                  <span>{bi('অতিথি মিল যোগ করুন', 'Add guest meal')}</span>
                </button>
              )
            )}

            {inside && editable && (
              <button
                type="button"
                disabled={isMarkingOut || !isOnline}
                onClick={() => void handleQuickMarkOut(entry)}
                className="min-h-[40px] px-3 rounded-xl bg-white hover:bg-[#F7F8F5] text-[#14201A] border border-[#E3E9E4] text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {isMarkingOut ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LogOut className="w-3.5 h-3.5 text-[#0B5D3B]" />
                )}
                <span>{bi('বের হয়েছেন', 'Mark out')}</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F7F8F5] text-[#14201A] pb-10">
      {/* Header */}
      <header className="sticky top-[var(--env-bar-height)] lg:static z-30 bg-white lg:bg-transparent border-b lg:border-b-0 border-[#E3E9E4]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 xl:px-8 py-3 lg:pt-4 lg:pb-0 flex items-center justify-between lg:justify-end gap-2">
          <div className="flex lg:hidden items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate(backHref)}
              aria-label={t('common.back')}
              className="w-11 h-11 rounded-xl hover:bg-[#F7F8F5] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5 text-[#14201A]" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-[#14201A] truncate">
                {bi('অতিথি লগ', 'Visitor Log')}
              </h1>
              {selectedMess && (
                <p className="text-xs text-[#5B6B62] truncate">
                  {selectedMess.name}
                </p>
              )}
            </div>
          </div>

          {selectedMess && isActive && (
            <button
              type="button"
              onClick={handleOpenAdd}
              className="min-h-[44px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{bi('অতিথি যোগ', 'Add guest')}</span>
            </button>
          )}
        </div>
      </header>

      <main className="max-w-[1280px] mx-auto px-4 sm:px-6 xl:px-8 pt-4 space-y-5">
        <OfflineBanner />

        <div className="rounded-xl bg-[#EAF4EE]/70 border border-[#0B5D3B]/20 px-3.5 py-2.5 flex items-center gap-2 text-xs font-medium text-[#063D27]">
          <ShieldCheck className="w-4 h-4 text-[#0B5D3B] shrink-0" />
          <span>
            {bi(
              'শুধু এই মেসের সদস্যরা লগ দেখতে পারবেন। অতিথির ফোন নম্বর নেওয়া হয় না।',
              'Visible only to members of this mess. Guest phone numbers are never collected.'
            )}
          </span>
        </div>

        {messesLoading || loading ? (
          <div className="space-y-3" aria-busy="true">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-24 rounded-2xl bg-white border border-[#E3E9E4] p-4 animate-pulse"
              >
                <div className="h-4 w-32 bg-[#EAF4EE] rounded mb-3" />
                <div className="h-3 w-2/3 bg-[#F1F5F2] rounded" />
              </div>
            ))}
          </div>
        ) : !selectedMess ? (
          <div className="rounded-2xl bg-white border border-[#E3E9E4] p-6 text-center text-sm text-[#5B6B62]">
            {bi('কোনো মেস নির্বাচন করা হয়নি।', 'No mess selected.')}
          </div>
        ) : loadError ? (
          <div className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/20 p-5 text-center space-y-2">
            <AlertCircle className="w-6 h-6 text-[#DC2626] mx-auto" />
            <p className="text-sm font-semibold text-[#991B1B]">
              {bi('অতিথি লগ লোড করা যায়নি।', 'Could not load visitor log.')}
            </p>
          </div>
        ) : (
          <>
            {/* Search Box */}
            <div className="relative">
              <Search className="w-4 h-4 text-[#5B6B62] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={bi(
                  'অতিথি বা আমন্ত্রণকারীর নাম খুঁজুন...',
                  'Search by guest or host name...'
                )}
                className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white border border-[#E3E9E4] text-sm font-medium text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            {/* Today / Currently Inside Section */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-extrabold text-[#14201A] flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-[#0B5D3B]" />
                  <span>
                    {bi('এখনো মেসে আছেন', 'Currently in mess')}
                  </span>
                </h2>
                <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-0.5 text-xs font-bold tabular-nums">
                  {currentInsideEntries.length}
                </span>
              </div>

              {currentInsideEntries.length === 0 ? (
                <div className="rounded-2xl bg-white border border-[#E3E9E4] p-5 text-center text-xs sm:text-sm text-[#5B6B62] shadow-soft">
                  {bi(
                    'এই মুহূর্তে কোনো অতিথি মেসে নেই।',
                    'No guests currently checked in.'
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {currentInsideEntries.map(renderVisitorCard)}
                </div>
              )}
            </section>

            {/* History Section Grouped By Date */}
            <section className="space-y-3 pt-1">
              <h2 className="text-sm font-extrabold text-[#14201A] flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-[#5B6B62]" />
                <span>{bi('পূর্বের অতিথি ইতিহাস', 'Visitor history')}</span>
              </h2>

              {historyDateGroups.length === 0 ? (
                <div className="rounded-2xl bg-white border border-[#E3E9E4] p-6 text-center text-xs sm:text-sm text-[#5B6B62] shadow-soft">
                  {searchQuery.trim()
                    ? bi('খোঁজা নামে কোনো রেকর্ড মেলেনি।', 'No matching history found.')
                    : bi('এখনো কোনো অতিথি ইতিহাস নেই।', 'No past visitor entries yet.')}
                </div>
              ) : (
                <div className="space-y-4">
                  {historyDateGroups.map((group) => (
                    <div key={group.date} className="space-y-2">
                      <div className="text-xs font-bold text-[#5B6B62] px-1">
                        {formatBazarDateGroupLabel(group.date, todayYMD, lang)}
                      </div>
                      <div className="space-y-2.5">
                        {group.entries.map(renderVisitorCard)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Add / Edit Visitor Modal (NO phone field!) */}
      {formOpen && selectedMess && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingForm) setFormOpen(false);
          }}
        >
          <div className="w-full sm:max-w-lg max-h-[92dvh] bg-white rounded-t-2xl sm:rounded-2xl flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3 shrink-0">
              <h2 className="text-lg font-bold text-[#14201A]">
                {editingEntry
                  ? bi('অতিথির তথ্য বদলান', 'Edit visitor entry')
                  : bi('নতুন অতিথি যোগ করুন', 'Add visitor entry')}
              </h2>
              <button
                type="button"
                disabled={savingForm}
                onClick={() => setFormOpen(false)}
                aria-label={t('common.close')}
                className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveEntry}
              className="flex-1 overflow-y-auto px-5 py-5 space-y-4"
            >
              {formError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] font-medium flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                  {bi('অতিথির নাম *', 'Guest name *')}
                </label>
                <input
                  type="text"
                  required
                  maxLength={VISITOR_LOG_CONSTRAINTS.GUEST_NAME_MAX}
                  disabled={savingForm}
                  value={guestNameInput}
                  onChange={(e) => setGuestNameInput(e.target.value)}
                  placeholder={bi('যেমন: তানভীর আহমেদ', 'e.g. Tanvir Ahmed')}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                  {bi('আমন্ত্রণকারী সদস্য *', 'Host member *')}
                </label>
                <select
                  value={hostMemberId}
                  disabled={
                    savingForm ||
                    (!isManagerOrHelper && Boolean(myMember)) ||
                    Boolean(editingEntry && !isManagerOrHelper)
                  }
                  onChange={(e) => setHostMemberId(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] disabled:bg-[#F7F8F5]"
                >
                  {activeMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                    {bi('তারিখ *', 'Date *')}
                  </label>
                  <input
                    type="date"
                    required
                    disabled={savingForm}
                    value={dateInput}
                    onChange={(e) => setDateInput(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-xs font-bold text-[#14201A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                    {bi('প্রবেশ সময় *', 'In time *')}
                  </label>
                  <input
                    type="time"
                    required
                    disabled={savingForm}
                    value={inTimeInput}
                    onChange={(e) => setInTimeInput(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-xs font-bold text-[#14201A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                    {bi('বিদায় সময় (ঐচ্ছিক)', 'Out time (opt.)')}
                  </label>
                  <input
                    type="time"
                    disabled={savingForm}
                    value={outTimeInput}
                    onChange={(e) => setOutTimeInput(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-xs font-bold text-[#14201A]"
                  />
                </div>
              </div>

              <label className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3.5 py-3 flex items-center justify-between gap-3 cursor-pointer">
                <span className="flex items-center gap-2 text-sm font-bold text-[#14201A]">
                  <Moon className="w-4 h-4 text-[#F97316]" />
                  <span>{bi('রাতে থাকবেন?', 'Staying overnight?')}</span>
                </span>
                <input
                  type="checkbox"
                  checked={overnightInput}
                  disabled={savingForm}
                  onChange={(e) => setOvernightInput(e.target.checked)}
                  className="w-5 h-5 accent-[#0B5D3B]"
                />
              </label>

              <div>
                <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                  {bi('নোট (ঐচ্ছিক)', 'Note (optional)')}
                </label>
                <input
                  type="text"
                  maxLength={VISITOR_LOG_CONSTRAINTS.NOTE_MAX}
                  disabled={savingForm}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder={bi(
                    'যেমন: পারিবারিক কাজে এসেছেন',
                    'e.g. Visiting for family work'
                  )}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A]"
                />
              </div>

              <div className="flex gap-2.5 pt-2 pb-safe">
                <button
                  type="button"
                  disabled={savingForm}
                  onClick={() => setFormOpen(false)}
                  className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] bg-white text-[#14201A] font-semibold text-sm cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {savingForm && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{t('common.save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Guest Meal Link Modal */}
      {mealConfirmEntry && selectedMess && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !linkingMeal) {
              setMealConfirmEntry(null);
            }
          }}
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-[#14201A] truncate">
                  {bi('অতিথি মিল যোগ নিশ্চিত করুন', 'Confirm Guest Meal')}
                </h2>
                <p className="text-xs text-[#5B6B62] truncate">
                  {mealConfirmEntry.guestName} → {mealConfirmEntry.hostName}
                </p>
              </div>
              <button
                type="button"
                disabled={linkingMeal}
                onClick={() => setMealConfirmEntry(null)}
                aria-label={t('common.close')}
                className="w-10 h-10 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 py-5 space-y-4">
              {mealError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-xs text-[#DC2626] font-semibold flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{mealError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#5B6B62] mb-1">
                  {bi('মিলের তারিখ', 'Meal date')}
                </label>
                <input
                  type="date"
                  disabled={linkingMeal}
                  value={mealDateInput}
                  onChange={(e) => setMealDateInput(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-bold text-[#14201A]"
                />
              </div>

              <div>
                <div className="text-xs font-bold text-[#5B6B62] mb-1.5">
                  {bi('কোন বেলার মিল?', 'Which meal?')}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ...(mealSettings.breakfastEnabled
                        ? (['breakfast'] as MealType[])
                        : []),
                      'lunch',
                      'dinner',
                    ] as MealType[]
                  ).map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      disabled={linkingMeal}
                      onClick={() => setMealSlotInput(slot)}
                      className={`min-h-[44px] px-2.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                        mealSlotInput === slot
                          ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                          : 'bg-white text-[#14201A] border-[#E3E9E4]'
                      }`}
                    >
                      {lang === 'en'
                        ? slot === 'breakfast'
                          ? 'Breakfast'
                          : slot === 'lunch'
                            ? 'Lunch'
                            : 'Dinner'
                        : MEAL_LABELS[slot].full}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-[#EAF4EE]/60 border border-[#0B5D3B]/20 p-3 text-xs text-[#063D27] font-medium">
                {willUseMealRequestFallback
                  ? bi(
                      `কাট-অফ পার হয়ে গেছে — ${mealConfirmEntry.hostName}-এর নামে +১টি অতিথি মিলের অনুরোধ ম্যানেজারের কাছে পাঠানো হবে।`,
                      `Meal cutoff passed — a +1 guest meal request for ${mealConfirmEntry.hostName} will be sent for manager approval.`
                    )
                  : bi(
                      `${mealConfirmEntry.hostName}-এর ${formatDisplayDate(mealDateInput, lang)} ${MEAL_LABELS[mealSlotInput].full} মিলে +১টি অতিথি মিল (ওজন ${mealSettings.weights[mealSlotInput]}) একবারই যুক্ত হবে।`,
                      `Adds +1 guest meal (weight ${mealSettings.weights[mealSlotInput]}) to ${mealConfirmEntry.hostName} for ${formatDisplayDate(mealDateInput, lang)}.`
                    )}
              </div>

              <div className="flex gap-2.5 pt-1 pb-safe">
                <button
                  type="button"
                  disabled={linkingMeal}
                  onClick={() => setMealConfirmEntry(null)}
                  className="flex-1 min-h-[48px] px-4 rounded-xl border border-[#E3E9E4] bg-white text-[#14201A] font-semibold text-sm cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  disabled={linkingMeal || !isValidYMD(mealDateInput)}
                  onClick={() => void handleConfirmGuestMealLink()}
                  className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {linkingMeal ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Check className="w-4 h-4" />
                  )}
                  <span>{bi('মিল যোগ করুন', 'Confirm add')}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
