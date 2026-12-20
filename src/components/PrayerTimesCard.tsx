import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  BellOff,
  CalendarDays,
  ChevronRight,
  Clock,
  Loader2,
  MapPin,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { getDhakaNowHHMM, getTodayDhakaYMD } from '../lib/dateUtils';
import { formatTimeLocalized } from '../lib/i18n';
import {
  BANGLADESH_CITIES,
  fetchPrayerTimesForCity,
  getNextPrayer,
  inferCityFromMessArea,
  loadPrayerReminderPrefs,
  PRAYER_LABELS,
  savePrayerReminderPrefs,
  type PrayerName,
  type PrayerTimesSnapshot,
} from '../lib/prayerHolidayEngine';

interface PrayerTimesCardProps {
  messId?: string;
  messArea?: string;
  compact?: boolean;
}

const DISPLAY_PRAYERS: readonly PrayerName[] = [
  'Fajr',
  'Sunrise',
  'Dhuhr',
  'Asr',
  'Maghrib',
  'Isha',
];

export const PrayerTimesCard: React.FC<PrayerTimesCardProps> = ({
  messId,
  messArea,
  compact = false,
}) => {
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();

  const inferred = useMemo(() => inferCityFromMessArea(messArea), [messArea]);
  const [reminderPrefs, setReminderPrefs] = useState(() => loadPrayerReminderPrefs());
  const [selectedCityId, setSelectedCityId] = useState<string>(() =>
    inferred.matched ? inferred.city.id : loadPrayerReminderPrefs().cityId || inferred.city.id
  );
  const [snapshot, setSnapshot] = useState<PrayerTimesSnapshot | null>(null);
  const [errorMsg, setErrorMsg] = useState<{ bn: string; en: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowHHMM, setNowHHMM] = useState(() => getDhakaNowHHMM());
  const todayYMD = getTodayDhakaYMD();

  const selectedCity = useMemo(
    () => BANGLADESH_CITIES.find((c) => c.id === selectedCityId) ?? BANGLADESH_CITIES[0],
    [selectedCityId]
  );

  const loadTimes = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const result = await fetchPrayerTimesForCity(selectedCity, todayYMD);
    if (result.ok) {
      setSnapshot(result.data);
      setErrorMsg(null);
    } else {
      setSnapshot(null);
      setErrorMsg({ bn: result.errorBn, en: result.errorEn });
    }
    setLoading(false);
  }, [selectedCity, todayYMD]);

  useEffect(() => {
    void loadTimes();
  }, [loadTimes]);

  useEffect(() => {
    const id = window.setInterval(() => setNowHHMM(getDhakaNowHHMM()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const nextPrayer = useMemo(
    () => (snapshot ? getNextPrayer(snapshot.timings, nowHHMM) : null),
    [snapshot, nowHHMM]
  );

  const handleCityChange = (nextCityId: string) => {
    setSelectedCityId(nextCityId);
    const nextPrefs = { ...reminderPrefs, cityId: nextCityId };
    setReminderPrefs(nextPrefs);
    savePrayerReminderPrefs(nextPrefs);
  };

  const handleToggleReminder = async () => {
    const nextEnabled = !reminderPrefs.enabled;
    if (nextEnabled && typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') {
        try {
          await Notification.requestPermission();
        } catch {
          // Graceful fallback to in-app reminder preference
        }
      }
    }
    const nextPrefs = { ...reminderPrefs, enabled: nextEnabled, cityId: selectedCityId };
    setReminderPrefs(nextPrefs);
    savePrayerReminderPrefs(nextPrefs);
    showToast(
      nextEnabled
        ? bi('নামাজের রিমাইন্ডার চালু হয়েছে (এই ডিভাইসে)', 'Prayer reminder enabled (this device)')
        : bi('নামাজের রিমাইন্ডার বন্ধ হয়েছে', 'Prayer reminder turned off'),
      'success'
    );
  };

  const calendarLink = messId ? `/app/calendar?mess=${messId}` : '/app/calendar';

  return (
    <section
      aria-label={bi('নামাজের সময়', 'Prayer times')}
      className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden"
    >
      <div className="px-4 py-3.5 bg-[#063D27] text-white flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-sm font-bold">
            <Clock className="w-4 h-4 text-[#F97316] shrink-0" />
            <span>{bi('নামাজের সময়', 'Prayer Times')}</span>
          </div>
          <p className="text-[11px] text-white/80 mt-0.5 truncate flex items-center gap-1">
            <MapPin className="w-3 h-3 shrink-0" />
            <span>
              {lang === 'en' ? selectedCity.en : selectedCity.bn}
              {!inferred.matched && selectedCity.id === 'dhaka'
                ? bi(' (ডিফল্ট)', ' (default)')
                : ''}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleToggleReminder()}
            aria-pressed={reminderPrefs.enabled}
            aria-label={bi('নামাজের রিমাইন্ডার', 'Prayer reminder')}
            className={`min-h-[34px] px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
              reminderPrefs.enabled
                ? 'bg-[#F97316] text-white'
                : 'bg-white/15 text-white hover:bg-white/25'
            }`}
          >
            {reminderPrefs.enabled ? (
              <Bell className="w-3.5 h-3.5" />
            ) : (
              <BellOff className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">
              {reminderPrefs.enabled ? bi('রিমাইন্ডার চালু', 'On') : bi('রিমাইন্ডার', 'Remind')}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void loadTimes()}
            disabled={loading}
            aria-label={bi('রিফ্রেশ', 'Refresh')}
            className="w-[34px] h-[34px] rounded-xl bg-white/15 hover:bg-white/25 text-white inline-flex items-center justify-center cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="p-4 space-y-3">
        {!compact && (
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="prayer-city-select"
              className="text-xs font-bold text-[#5B6B62] shrink-0"
            >
              {bi('এলাকা/শহর:', 'City/Area:')}
            </label>
            <select
              id="prayer-city-select"
              value={selectedCityId}
              onChange={(e) => handleCityChange(e.target.value)}
              className="flex-1 max-w-[210px] min-h-[38px] px-3 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-xs font-semibold text-[#14201A] focus:outline-none focus:ring-2 focus:ring-[#0B5D3B]/30"
            >
              {BANGLADESH_CITIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {lang === 'en' ? c.en : c.bn}
                </option>
              ))}
            </select>
          </div>
        )}

        {loading ? (
          <div className="py-5 flex items-center justify-center gap-2 text-xs font-semibold text-[#5B6B62]">
            <Loader2 className="w-4 h-4 animate-spin text-[#0B5D3B]" />
            <span>{bi('সোর্স থেকে নামাজের সময় লোড হচ্ছে...', 'Loading live prayer times...')}</span>
          </div>
        ) : errorMsg || !snapshot ? (
          <div className="rounded-xl bg-[#FFF7ED] border border-[#F97316]/30 p-3.5 flex items-start gap-2.5">
            <WifiOff className="w-4 h-4 text-[#C2410C] shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="text-xs font-bold text-[#9A3412]">
                {lang === 'en'
                  ? errorMsg?.en ?? 'Prayer times are unavailable right now.'
                  : errorMsg?.bn ?? 'নামাজের সময় এখন পাওয়া যায়নি।'}
              </p>
              <p className="text-[11px] text-[#9A3412]/80">
                {bi(
                  'কোনো আনুমানিক বা ভুয়া সময় দেখানো হয়নি। ইন্টারনেট সংযোগ যাচাই করে আবার চেষ্টা করুন।',
                  'No estimated or fake times are shown. Please check your connection and retry.'
                )}
              </p>
              <button
                type="button"
                onClick={() => void loadTimes()}
                className="min-h-[32px] px-3 rounded-lg bg-[#F97316] text-white text-[11px] font-bold cursor-pointer"
              >
                {bi('আবার চেষ্টা করুন', 'Retry')}
              </button>
            </div>
          </div>
        ) : (
          <>
            {nextPrayer && (
              <div className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/15 px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#063D27]">
                  {nextPrayer.isTomorrow
                    ? bi('পরবর্তী (আগামীকাল):', 'Next (tomorrow):')
                    : bi('পরবর্তী নামাজ:', 'Next prayer:')}{' '}
                  <strong className="font-bold">
                    {lang === 'en'
                      ? PRAYER_LABELS[nextPrayer.name].en
                      : PRAYER_LABELS[nextPrayer.name].bn}
                  </strong>
                </span>
                <span className="text-sm font-bold text-[#0B5D3B] tabular-nums">
                  {formatTimeLocalized(nextPrayer.time, lang)}
                </span>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              {DISPLAY_PRAYERS.map((name) => {
                const isNext = nextPrayer && !nextPrayer.isTomorrow && nextPrayer.name === name;
                return (
                  <div
                    key={name}
                    className={`rounded-xl px-2.5 py-2 border text-center ${
                      isNext
                        ? 'bg-[#FFF7ED] border-[#F97316]/50'
                        : 'bg-[#F7F8F5] border-[#E3E9E4]'
                    }`}
                  >
                    <p
                      className={`text-[11px] font-bold ${
                        isNext ? 'text-[#C2410C]' : 'text-[#5B6B62]'
                      }`}
                    >
                      {lang === 'en' ? PRAYER_LABELS[name].en : PRAYER_LABELS[name].bn}
                    </p>
                    <p className="text-xs font-bold text-[#14201A] tabular-nums mt-0.5">
                      {formatTimeLocalized(snapshot.timings[name], lang)}
                    </p>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-[#E3E9E4] text-[11px] text-[#5B6B62]">
              <span>
                {bi('সূত্র:', 'Source:')} <strong className="font-semibold text-[#14201A]">{snapshot.source}</strong> · {snapshot.methodLabel}
              </span>
              {compact && (
                <Link
                  to={calendarLink}
                  className="inline-flex items-center gap-0.5 font-bold text-[#0B5D3B] hover:underline"
                >
                  <CalendarDays className="w-3 h-3" />
                  <span>{bi('ছুটি ও রমজান', 'Holidays & Ramadan')}</span>
                  <ChevronRight className="w-3 h-3" />
                </Link>
              )}
            </div>
          </>
        )}

        {compact && (errorMsg || !snapshot) && (
          <div className="pt-1 border-t border-[#E3E9E4] flex justify-end">
            <Link
              to={calendarLink}
              className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#0B5D3B] hover:underline"
            >
              <CalendarDays className="w-3 h-3" />
              <span>{bi('ছুটি ও রমজান ক্যালেন্ডার', 'Holiday & Ramadan Calendar')}</span>
              <ChevronRight className="w-3 h-3" />
            </Link>
          </div>
        )}
      </div>
    </section>
  );
};
