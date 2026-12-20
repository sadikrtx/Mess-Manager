import React, { useEffect, useState } from 'react';
import { Bell, BellRing, CheckCircle2, Trash2, X } from 'lucide-react';
import type { AppLanguage } from '../lib/i18n';
import type { SeatAlertPref } from '../lib/feedEngine';
import {
  createSeatAlert,
  deleteSeatAlert,
  fetchMySeatAlerts,
} from '../lib/feedService';
import { TOLET_AREAS } from '../lib/toLetEngine';
import type { SeatMatchPref } from '../lib/seatMatchingEngine';
import { subscribeMySeatMatchPref } from '../lib/seatMatchingService';
import { SeatMatchPrefModal } from './feed/SeatMatchPrefModal';

interface SeatAlertSheetProps {
  uid: string;
  lang: AppLanguage;
  defaultArea?: string;
  defaultType?: 'all' | 'seat' | 'room';
  defaultMaxRent?: number | null;
  onClose: () => void;
}

export const SeatAlertSheet: React.FC<SeatAlertSheetProps> = ({
  uid,
  lang,
  defaultArea = '',
  defaultType = 'all',
  defaultMaxRent = null,
  onClose,
}) => {
  const bn = lang !== 'en';
  const [alerts, setAlerts] = useState<SeatAlertPref[]>([]);
  const [loading, setLoading] = useState(true);
  const [area, setArea] = useState(defaultArea || TOLET_AREAS[0] || 'চৌরাস্তা');
  const [type, setType] = useState<'all' | 'seat' | 'room'>(defaultType);
  const [maxRentInput, setMaxRentInput] = useState(
    defaultMaxRent && defaultMaxRent > 0 ? String(defaultMaxRent) : ''
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [matchPref, setMatchPref] = useState<SeatMatchPref | null>(null);
  const [showFullPref, setShowFullPref] = useState(false);

  useEffect(() => {
    const unsub = subscribeMySeatMatchPref(uid, setMatchPref);
    return () => unsub();
  }, [uid]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchMySeatAlerts(uid)
      .then((list) => {
        if (active) setAlerts(list);
      })
      .catch(() => {
        if (active) {
          setError(
            bn
              ? 'সংরক্ষিত অ্যালার্ট লোড করা যায়নি।'
              : 'Could not load saved alerts.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [uid, bn]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanArea = area.trim();
    if (cleanArea.length < 2) {
      setError(bn ? 'সঠিক এলাকার নাম লিখুন।' : 'Enter a valid area name.');
      return;
    }
    const parsedRent = maxRentInput.trim() ? Number(maxRentInput.trim()) : null;
    if (
      parsedRent !== null &&
      (!Number.isFinite(parsedRent) || parsedRent < 1 || parsedRent > 500_000)
    ) {
      setError(
        bn
          ? 'সর্বোচ্চ ভাড়া ১ থেকে ৫,০০,০০০ টাকার মধ্যে দিন।'
          : 'Max rent must be between 1 and 500,000.'
      );
      return;
    }

    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const id = await createSeatAlert({
        uid,
        area: cleanArea,
        type,
        maxRent: parsedRent,
      });
      setAlerts((prev) => [
        {
          id,
          area: cleanArea,
          type,
          maxRent: parsedRent ? Math.round(parsedRent) : null,
          active: true,
          createdAtMs: Date.now(),
        },
        ...prev,
      ]);
      setSuccess(
        bn
          ? 'সার্চ অ্যালার্ট সংরক্ষণ হয়েছে। এই এলাকায় নতুন পোস্ট এলে জানানো হবে।'
          : 'Search alert saved. You will be notified when matching seats open.'
      );
    } catch {
      setError(
        bn
          ? 'অ্যালার্ট সংরক্ষণ করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।'
          : 'Could not save alert. Check your connection and try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (alertId: string) => {
    setError(null);
    try {
      await deleteSeatAlert(uid, alertId);
      setAlerts((prev) => prev.filter((a) => a.id !== alertId));
    } catch {
      setError(bn ? 'অ্যালার্ট মুছে ফেলা যায়নি।' : 'Could not delete alert.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="seat-alert-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-[#E3E9E4] bg-[#F7F8F5] px-4 py-3">
          <div className="flex items-center gap-2">
            <BellRing className="h-5 w-5 text-[#F97316]" />
            <h2 id="seat-alert-title" className="text-base font-bold text-[#14201A]">
              {bn ? 'সার্চ ও নতুন পোস্ট অ্যালার্ট' : 'Saved Search & Seat Alerts'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={bn ? 'বন্ধ করুন' : 'Close'}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#5B6B62] hover:bg-[#EAF4EE] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-4">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#0B5D3B]/20 bg-[#EAF4EE]/70 px-3 py-2.5 text-xs">
            <div className="min-w-0 text-[#063D27]">
              <p className="font-bold">
                {bn ? 'উন্নত সিট ম্যাচিং পছন্দ' : 'Full Seat Matching Preferences'}
              </p>
              <p className="text-[11px] opacity-85">
                {bn
                  ? 'একাধিক এলাকা, সুবিধা, ওঠার তারিখ, নিরব সময় ও অপ্ট-আউট।'
                  : 'Multiple areas, facilities, move-in date, quiet hours & opt-out.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowFullPref(true)}
              className="shrink-0 rounded-lg bg-[#0B5D3B] px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
            >
              {matchPref
                ? bn
                  ? 'সম্পাদনা'
                  : 'Edit'
                : bn
                  ? 'সেট করুন'
                  : 'Set up'}
            </button>
          </div>

          <form onSubmit={handleSave} className="space-y-3">
            <p className="text-xs leading-relaxed text-[#5B6B62]">
              {bn
                ? 'এলাকা ও বাজেট বেছে রাখুন — আপনি চাইলেই কেবল এই অ্যালার্ট সংরক্ষিত হবে।'
                : 'Opt-in only: save your preferred area and budget to track new seat openings.'}
            </p>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#14201A]">
                {bn ? 'এলাকা' : 'Area'}
              </label>
              <input
                type="text"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                list="mm-alert-areas"
                maxLength={80}
                required
                placeholder={bn ? 'যেমন: গাজীপুর চৌরাস্তা' : 'e.g. Gazipur Chowrasta'}
                className="min-h-[44px] w-full rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm text-[#14201A] focus:border-[#0B5D3B] focus:outline-none"
              />
              <datalist id="mm-alert-areas">
                {TOLET_AREAS.map((item) => (
                  <option key={item} value={item} />
                ))}
              </datalist>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#14201A]">
                  {bn ? 'ধরন' : 'Type'}
                </label>
                <select
                  value={type}
                  onChange={(e) =>
                    setType(e.target.value as 'all' | 'seat' | 'room')
                  }
                  className="min-h-[44px] w-full rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm text-[#14201A] focus:border-[#0B5D3B] focus:outline-none"
                >
                  <option value="all">{bn ? 'সিট বা রুম' : 'Seat or Room'}</option>
                  <option value="seat">{bn ? 'সিট' : 'Seat'}</option>
                  <option value="room">{bn ? 'রুম' : 'Room'}</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#14201A]">
                  {bn ? 'সর্বোচ্চ ভাড়া (ঐচ্ছিক)' : 'Max rent (optional)'}
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={500000}
                  value={maxRentInput}
                  onChange={(e) => setMaxRentInput(e.target.value)}
                  placeholder="5000"
                  className="min-h-[44px] w-full rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm tabular-nums text-[#14201A] focus:border-[#0B5D3B] focus:outline-none"
                />
              </div>
            </div>

            {error && (
              <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {error}
              </p>
            )}
            {success && (
              <p className="flex items-center gap-1.5 rounded-xl bg-[#EAF4EE] px-3 py-2 text-xs font-medium text-[#0B5D3B]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{success}</span>
              </p>
            )}

            <button
              type="submit"
              disabled={saving}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#0B5D3B] px-4 text-sm font-bold text-white transition hover:bg-[#063D27] disabled:opacity-60 cursor-pointer"
            >
              <Bell className="h-4 w-4" />
              {saving
                ? bn
                  ? 'সংরক্ষণ হচ্ছে...'
                  : 'Saving...'
                : bn
                  ? 'অ্যালার্ট চালু করুন'
                  : 'Save Alert'}
            </button>
          </form>

          <div className="border-t border-[#E3E9E4] pt-4">
            <h3 className="mb-2.5 text-xs font-bold text-[#5B6B62]">
              {bn
                ? `আপনার সংরক্ষিত অ্যালার্ট (${alerts.length})`
                : `Your Saved Alerts (${alerts.length})`}
            </h3>
            {loading ? (
              <div className="space-y-2">
                <div className="h-12 animate-pulse rounded-xl bg-[#F7F8F5]" />
                <div className="h-12 animate-pulse rounded-xl bg-[#F7F8F5]" />
              </div>
            ) : alerts.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#5B6B62]">
                {bn
                  ? 'এখনো কোনো সার্চ অ্যালার্ট সংরক্ষণ করা হয়নি।'
                  : 'No saved alerts yet.'}
              </p>
            ) : (
              <ul className="space-y-2">
                {alerts.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#14201A]">
                        {item.area}
                      </p>
                      <p className="text-xs tabular-nums text-[#5B6B62]">
                        {item.type === 'room'
                          ? bn
                            ? 'রুম'
                            : 'Room'
                          : item.type === 'seat'
                            ? bn
                              ? 'সিট'
                              : 'Seat'
                            : bn
                              ? 'সিট বা রুম'
                              : 'Seat or Room'}
                        {item.maxRent
                          ? ` · ≤ ৳${item.maxRent.toLocaleString('en-US')}`
                          : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDelete(item.id)}
                      aria-label={bn ? 'অ্যালার্ট মুছুন' : 'Delete alert'}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#5B6B62] hover:bg-red-50 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      <SeatMatchPrefModal
        open={showFullPref}
        uid={uid}
        lang={lang}
        initialArea={area}
        pref={matchPref}
        legacyAlerts={alerts}
        onClose={() => setShowFullPref(false)}
        onLegacyChanged={() => {
          fetchMySeatAlerts(uid).then(setAlerts).catch(() => {});
        }}
      />
    </div>
  );
};
