import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  CalendarOff,
  Check,
  Loader2,
  Moon,
  Plus,
  Trash2,
} from 'lucide-react';
import { PrayerTimesCard } from '../components/PrayerTimesCard';
import { useAuth } from '../contexts/AuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { formatDisplayDate, getTodayDhakaYMD } from '../lib/dateUtils';
import { ALLOWED_MEAL_WEIGHTS, type MealWeight } from '../lib/mealEngine';
import {
  DEFAULT_RAMADAN_SETTINGS,
  getBangladeshHolidaysForYear,
  getFriendlyCalendarError,
  type MessClosure,
  type RamadanSettings,
} from '../lib/prayerHolidayEngine';
import {
  createMessClosure,
  deleteMessClosure,
  saveRamadanSettings,
  subscribeMessClosures,
  subscribeRamadanSettings,
} from '../lib/prayerHolidayService';

const AVAILABLE_YEARS = [2025, 2026, 2027];

export const CalendarPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { selectedMess } = useMess();
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();

  const messId = selectedMess?.id ?? '';
  const isActiveMember = Boolean(
    selectedMess && selectedMess.myStatus === 'active' && !selectedMess.deactivated
  );
  const isActiveManager = Boolean(isActiveMember && selectedMess?.myRole === 'manager');
  const todayYMD = getTodayDhakaYMD();
  const currentYear = Number(todayYMD.slice(0, 4)) || 2026;
  const messQuery = messId ? `?mess=${messId}` : '';

  const [selectedYear, setSelectedYear] = useState<number>(
    AVAILABLE_YEARS.includes(currentYear) ? currentYear : 2026
  );
  const [holidayFilter, setHolidayFilter] = useState<'all' | 'govt' | 'islamic'>('all');

  const [closures, setClosures] = useState<MessClosure[]>([]);
  const [closuresLoading, setClosuresLoading] = useState(Boolean(messId));
  const [closureTitle, setClosureTitle] = useState('');
  const [closureStart, setClosureStart] = useState(todayYMD);
  const [closureEnd, setClosureEnd] = useState(todayYMD);
  const [skipBazarDuty, setSkipBazarDuty] = useState(true);
  const [sendNotice, setSendNotice] = useState(true);
  const [savingClosure, setSavingClosure] = useState(false);

  const [ramadan, setRamadan] = useState<RamadanSettings>({
    ...DEFAULT_RAMADAN_SETTINGS,
    weights: { ...DEFAULT_RAMADAN_SETTINGS.weights },
  });
  const [ramadanDraft, setRamadanDraft] = useState<RamadanSettings>({
    ...DEFAULT_RAMADAN_SETTINGS,
    weights: { ...DEFAULT_RAMADAN_SETTINGS.weights },
  });
  const [savingRamadan, setSavingRamadan] = useState(false);

  useEffect(() => {
    if (!messId || !isActiveMember) {
      setClosuresLoading(false);
      return;
    }
    setClosuresLoading(true);
    const unsubClosures = subscribeMessClosures({
      messId,
      onData: (list) => {
        setClosures(list);
        setClosuresLoading(false);
      },
      onError: () => setClosuresLoading(false),
    });
    const unsubRamadan = subscribeRamadanSettings({
      messId,
      onData: (s) => {
        setRamadan(s);
        setRamadanDraft(s);
      },
    });
    return () => {
      unsubClosures();
      unsubRamadan();
    };
  }, [messId, isActiveMember]);

  const holidayData = useMemo(
    () => getBangladeshHolidaysForYear(selectedYear),
    [selectedYear]
  );

  const filteredHolidays = useMemo(() => {
    if (holidayFilter === 'all') return holidayData.holidays;
    return holidayData.holidays.filter((h) => h.category === holidayFilter);
  }, [holidayData, holidayFilter]);

  const actorName = profile?.name || user?.displayName || bi('ম্যানেজার', 'Manager');

  const handleAddClosure = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!messId || !user || !isActiveManager || savingClosure) return;
    setSavingClosure(true);
    try {
      await createMessClosure({
        messId,
        actorUid: user.uid,
        actorName,
        title: closureTitle,
        startDate: closureStart,
        endDate: closureEnd,
        skipBazarDuty,
        sendNotice,
      });
      setClosureTitle('');
      showToast(
        sendNotice
          ? bi('মেস ছুটি সংরক্ষিত ও সবাইকে নোটিশ পাঠানো হয়েছে', 'Closure saved & notice sent')
          : bi('মেস ছুটি সংরক্ষিত হয়েছে', 'Closure saved'),
        'success'
      );
    } catch (err) {
      showToast(
        getFriendlyCalendarError(err, bi('মেস ছুটি সেভ করা যায়নি।', 'Could not save closure.')),
        'error'
      );
    } finally {
      setSavingClosure(false);
    }
  };

  const handleDeleteClosure = async (c: MessClosure) => {
    if (!messId || !user || !isActiveManager) return;
    try {
      await deleteMessClosure({
        messId,
        closureId: c.id,
        closureTitle: c.title,
        actorUid: user.uid,
        actorName,
      });
      showToast(bi('ছুটির তারিখ বাতিল হয়েছে', 'Closure removed'), 'success');
    } catch (err) {
      showToast(
        getFriendlyCalendarError(err, bi('বাতিল করা যায়নি।', 'Could not remove closure.')),
        'error'
      );
    }
  };

  const handleSaveRamadan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!messId || !user || !isActiveManager || savingRamadan) return;
    setSavingRamadan(true);
    try {
      await saveRamadanSettings({
        messId,
        actorUid: user.uid,
        actorName,
        currentMealSettings: selectedMess?.mealSettings,
        settings: ramadanDraft,
      });
      showToast(
        ramadanDraft.enabled
          ? bi('রমজান মোড ও মিল ওজন সেভ হয়েছে', 'Ramadan mode saved')
          : bi('রমজান মোড বন্ধ করা হয়েছে', 'Ramadan mode disabled'),
        'success'
      );
    } catch (err) {
      showToast(
        getFriendlyCalendarError(err, bi('রমজান সেটিংস সেভ করা যায়নি।', 'Could not save Ramadan settings.')),
        'error'
      );
    } finally {
      setSavingRamadan(false);
    }
  };

  const setDraftWeight = (slot: 'breakfast' | 'lunch' | 'dinner', value: MealWeight) => {
    setRamadanDraft((prev) => ({
      ...prev,
      weights: { ...prev.weights, [slot]: value },
    }));
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] pb-16">
      <header className="sticky top-[var(--env-bar-height)] lg:top-[calc(var(--env-bar-height)+64px)] z-30 h-16 bg-white border-b border-[#E3E9E4] px-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate(`/app/more${messQuery}`)}
          aria-label={bi('ফিরে যান', 'Go back')}
          className="w-10 h-10 rounded-xl bg-[#F7F8F5] hover:bg-[#EAF4EE] text-[#14201A] flex items-center justify-center cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-base font-bold text-[#14201A] truncate">
            {bi('নামাজ, ছুটি ও রমজান ক্যালেন্ডার', 'Prayer, Holiday & Ramadan Calendar')}
          </h1>
          <p className="text-[11px] text-[#5B6B62] truncate">
            {selectedMess?.name || bi('বাংলাদেশের ছুটির তালিকা ও নামাজের সময়', 'Bangladesh holidays & prayer times')}
          </p>
        </div>
      </header>

      <main className="max-w-[1280px] mx-auto p-4 space-y-5">
        {/* 1. Area-based honest Prayer Times */}
        <PrayerTimesCard messId={messId} messArea={selectedMess?.area} />

        {/* 2. Mess Holiday Closures & Meal-off Planning */}
        {messId && isActiveMember && (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[#E3E9E4] flex items-center gap-2">
              <CalendarOff className="w-4 h-4 text-[#F97316]" />
              <h2 className="text-sm font-bold text-[#14201A]">
                {bi('মেস ছুটি ও মিল বন্ধ পরিকল্পনা', 'Mess Closures & Meal-off Planning')}
              </h2>
            </div>

            <div className="p-4 space-y-4">
              <p className="text-xs text-[#5B6B62] leading-relaxed">
                {bi(
                  'ম্যানেজার মেস বন্ধের তারিখ নির্ধারণ করলে ওই দিনগুলোতে ডিফল্টভাবে মিল বন্ধ থাকবে। তবে প্রয়োজনে যেকোনো সদস্য মিল বোর্ডে গিয়ে নিজের মিল অন করতে পারবেন।',
                  'On manager-marked closure dates, meals default to OFF. Any member can still override their own meal ON from the Meal Board.'
                )}
              </p>

              {isActiveManager && (
                <form
                  onSubmit={(e) => void handleAddClosure(e)}
                  className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3.5 space-y-3"
                >
                  <div>
                    <label className="block text-xs font-bold text-[#14201A] mb-1">
                      {bi('ছুটির নাম', 'Closure title')}
                    </label>
                    <input
                      type="text"
                      value={closureTitle}
                      onChange={(e) => setClosureTitle(e.target.value)}
                      placeholder={bi('যেমন: ঈদুল ফিতরের ছুটি', 'e.g. Eid-ul-Fitr Holiday')}
                      maxLength={80}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/30"
                      required
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-bold text-[#14201A] mb-1">
                        {bi('শুরু', 'Start date')}
                      </label>
                      <input
                        type="date"
                        value={closureStart}
                        onChange={(e) => {
                          setClosureStart(e.target.value);
                          if (e.target.value > closureEnd) setClosureEnd(e.target.value);
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A]"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#14201A] mb-1">
                        {bi('শেষ', 'End date')}
                      </label>
                      <input
                        type="date"
                        value={closureEnd}
                        min={closureStart}
                        onChange={(e) => setClosureEnd(e.target.value)}
                        className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A]"
                        required
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-4 text-xs font-semibold text-[#14201A]">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={skipBazarDuty}
                        onChange={(e) => setSkipBazarDuty(e.target.checked)}
                        className="w-4 h-4 accent-[#0B5D3B]"
                      />
                      <span>{bi('বাজার/ডিউটি বাদ', 'Skip bazar/duty')}</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sendNotice}
                        onChange={(e) => setSendNotice(e.target.checked)}
                        className="w-4 h-4 accent-[#0B5D3B]"
                      />
                      <span>{bi('সবাইকে নোটিশ পাঠান', 'Notify all members')}</span>
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={savingClosure}
                    className="w-full min-h-[44px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {savingClosure ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                    <span>{bi('মেস বন্ধের তারিখ যোগ করুন', 'Add Mess Closure')}</span>
                  </button>
                </form>
              )}

              {closuresLoading ? (
                <div className="py-4 flex items-center justify-center text-xs text-[#5B6B62] gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0B5D3B]" />
                  <span>{bi('লোড হচ্ছে...', 'Loading...')}</span>
                </div>
              ) : closures.length === 0 ? (
                <p className="text-xs text-[#5B6B62] text-center py-3 bg-[#F7F8F5] rounded-xl border border-dashed border-[#E3E9E4]">
                  {bi('এখনো কোনো মেস বন্ধের তারিখ নির্ধারিত হয়নি।', 'No mess closures scheduled yet.')}
                </p>
              ) : (
                <ul className="space-y-2">
                  {closures.map((c) => (
                    <li
                      key={c.id}
                      className="rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3.5 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#14201A] truncate">{c.title}</p>
                        <p className="text-xs text-[#5B6B62]">
                          {c.startDate === c.endDate
                            ? formatDisplayDate(c.startDate)
                            : `${formatDisplayDate(c.startDate)} – ${formatDisplayDate(c.endDate)}`}
                          {c.skipBazarDuty ? bi(' · বাজার/ডিউটি বাদ', ' · Bazar/duty skipped') : ''}
                        </p>
                      </div>
                      {isActiveManager && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteClosure(c)}
                          aria-label={bi('বাতিল করুন', 'Remove closure')}
                          className="w-9 h-9 rounded-xl text-[#B91C1C] hover:bg-red-50 flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}

        {/* 3. Optional Ramadan Mode */}
        {messId && isActiveMember && (
          <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[#E3E9E4] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Moon className="w-4 h-4 text-[#0B5D3B]" />
                <h2 className="text-sm font-bold text-[#14201A]">
                  {bi('রমজান মোড (ঐচ্ছিক)', 'Ramadan Mode (Optional)')}
                </h2>
              </div>
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                  ramadan.enabled
                    ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                    : 'bg-[#F7F8F5] text-[#5B6B62]'
                }`}
              >
                {ramadan.enabled ? bi('চালু', 'Active') : bi('বন্ধ', 'Off')}
              </span>
            </div>

            <div className="p-4 space-y-3">
              <p className="text-xs text-[#5B6B62]">
                {bi(
                  'চালু করলে মিল বোর্ডে সকাল/দুপুর স্লটের নাম বদলে সেহরি/ইফতার দেখাবে এবং ম্যানেজার নির্ধারিত ওজন ব্যবহার হবে। হিসাবের সূত্র কোনো পরিবর্তন হয় না।',
                  'When enabled, meal slots rename to Sehri/Iftar with manager-set weights. The Hisab formula never changes.'
                )}
              </p>

              {isActiveManager ? (
                <form onSubmit={(e) => void handleSaveRamadan(e)} className="space-y-3">
                  <label className="flex items-center justify-between gap-3 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] px-3.5 py-3 cursor-pointer">
                    <span className="text-sm font-bold text-[#14201A]">
                      {bi('রমজান মোড চালু রাখুন', 'Enable Ramadan mode')}
                    </span>
                    <input
                      type="checkbox"
                      checked={ramadanDraft.enabled}
                      onChange={(e) =>
                        setRamadanDraft((p) => ({ ...p, enabled: e.target.checked }))
                      }
                      className="w-5 h-5 accent-[#0B5D3B]"
                    />
                  </label>

                  {ramadanDraft.enabled && (
                    <>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-bold text-[#14201A] mb-1">
                            {bi('শুরু (ঐচ্ছিক)', 'Start (optional)')}
                          </label>
                          <input
                            type="date"
                            value={ramadanDraft.startDate ?? ''}
                            onChange={(e) =>
                              setRamadanDraft((p) => ({
                                ...p,
                                startDate: e.target.value || null,
                              }))
                            }
                            className="w-full min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-[#14201A] mb-1">
                            {bi('শেষ (ঐচ্ছিক)', 'End (optional)')}
                          </label>
                          <input
                            type="date"
                            value={ramadanDraft.endDate ?? ''}
                            onChange={(e) =>
                              setRamadanDraft((p) => ({
                                ...p,
                                endDate: e.target.value || null,
                              }))
                            }
                            className="w-full min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-xs"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            ['breakfast', 'sehriLabelBn', bi('স্লট 1 (সেহরি)', 'Slot 1 (Sehri)')],
                            ['lunch', 'iftarLabelBn', bi('স্লট 2 (ইফতার)', 'Slot 2 (Iftar)')],
                            ['dinner', 'dinnerLabelBn', bi('স্লট 3 (রাত)', 'Slot 3 (Dinner)')],
                          ] as const
                        ).map(([slot, labelKey, heading]) => (
                          <div key={slot} className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-2.5 space-y-2">
                            <p className="text-[11px] font-bold text-[#5B6B62] truncate">{heading}</p>
                            <input
                              type="text"
                              value={ramadanDraft[labelKey]}
                              onChange={(e) =>
                                setRamadanDraft((p) => ({ ...p, [labelKey]: e.target.value }))
                              }
                              maxLength={24}
                              className="w-full min-h-[34px] px-2 rounded-lg bg-white border border-[#E3E9E4] text-xs font-semibold"
                            />
                            <select
                              value={ramadanDraft.weights[slot]}
                              onChange={(e) => setDraftWeight(slot, Number(e.target.value) as MealWeight)}
                              className="w-full min-h-[34px] px-2 rounded-lg bg-white border border-[#E3E9E4] text-xs font-bold text-[#0B5D3B]"
                            >
                              {ALLOWED_MEAL_WEIGHTS.map((w) => (
                                <option key={w} value={w}>
                                  {bi(`ওজন ${w}`, `Weight ${w}`)}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    </>
                  )}

                  <button
                    type="submit"
                    disabled={savingRamadan}
                    className="w-full min-h-[42px] rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {savingRamadan ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                    <span>{bi('রমজান সেটিংস সেভ করুন', 'Save Ramadan Settings')}</span>
                  </button>
                </form>
              ) : (
                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3 text-xs text-[#14201A]">
                  {ramadan.enabled ? (
                    <span>
                      {bi('বর্তমান স্লট:', 'Active slots:')}{' '}
                      <strong>
                        {ramadan.sehriLabelBn} ({ramadan.weights.breakfast}) · {ramadan.iftarLabelBn} ({ramadan.weights.lunch}) · {ramadan.dinnerLabelBn} ({ramadan.weights.dinner})
                      </strong>
                    </span>
                  ) : (
                    <span>{bi('রমজান মোড বর্তমানে বন্ধ আছে।', 'Ramadan mode is currently off.')}</span>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {/* 4. Bangladesh Government & Eid Holiday Calendar */}
        <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#E3E9E4] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-[#0B5D3B]" />
              <h2 className="text-sm font-bold text-[#14201A]">
                {bi('বাংলাদেশের সরকারি ও ঈদের ছুটি', 'Bangladesh Holidays & Eid Dates')}
              </h2>
            </div>
            <div className="flex items-center gap-1">
              {AVAILABLE_YEARS.map((y) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => setSelectedYear(y)}
                  className={`min-h-[30px] px-2.5 rounded-lg text-xs font-bold cursor-pointer ${
                    selectedYear === y
                      ? 'bg-[#0B5D3B] text-white'
                      : 'bg-[#F7F8F5] text-[#5B6B62] hover:bg-[#EAF4EE]'
                  }`}
                >
                  {y}
                </button>
              ))}
            </div>
          </div>

          <div className="p-4 space-y-3">
            <div className="flex items-center gap-1.5">
              {(
                [
                  ['all', bi('সব', 'All')],
                  ['govt', bi('সরকারি', 'Govt')],
                  ['islamic', bi('ইসলামিক ও ঈদ', 'Islamic & Eid')],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setHolidayFilter(key)}
                  className={`min-h-[32px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                    holidayFilter === key
                      ? 'bg-[#EAF4EE] text-[#0B5D3B] border border-[#0B5D3B]/30'
                      : 'bg-[#F7F8F5] text-[#5B6B62] border border-[#E3E9E4]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {holidayData.isPartialYear && (
              <div className="rounded-xl bg-[#FFF7ED] border border-[#F97316]/30 p-3 flex items-start gap-2 text-xs text-[#9A3412]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {bi(
                    'এই বছরের চাঁদ দেখার ওপর নির্ভরশীল তারিখ এখনো যাচাই করা হয়নি; শুধু নির্ধারিত জাতীয় ছুটি দেখানো হচ্ছে।',
                    'Moon-dependent dates for this year are not curated yet; only fixed national holidays are shown.'
                  )}
                </span>
              </div>
            )}

            <p className="text-[11px] text-[#5B6B62]">
              {bi(
                'চাঁদ দেখার ওপর নির্ভরশীল ঈদ ও ইসলামিক তারিখসমূহ "সম্ভাব্য" হিসেবে চিহ্নিত।',
                'Moon-dependent Eid and Islamic dates are clearly marked as Estimated.'
              )}
            </p>

            <ul className="divide-y divide-[#E3E9E4] rounded-xl border border-[#E3E9E4] overflow-hidden">
              {filteredHolidays.map((h) => {
                const isToday = h.date === todayYMD;
                const isPast = h.date < todayYMD;
                return (
                  <li
                    key={h.id}
                    className={`px-3.5 py-2.5 flex items-center justify-between gap-3 ${
                      isToday ? 'bg-[#EAF4EE]' : isPast ? 'bg-[#F7F8F5]/60 opacity-75' : 'bg-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#14201A] truncate">
                        {lang === 'en' ? h.titleEn : h.titleBn}
                      </p>
                      <p className="text-xs text-[#5B6B62] tabular-nums">
                        {formatDisplayDate(h.date)}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                        h.moonDependent
                          ? 'bg-[#FFF7ED] text-[#C2410C] border border-[#F97316]/30'
                          : 'bg-[#EAF4EE] text-[#0B5D3B]'
                      }`}
                    >
                      {h.moonDependent ? bi('সম্ভাব্য', 'Est.') : bi('নির্ধারিত', 'Fixed')}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      </main>
    </div>
  );
};
