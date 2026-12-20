import React, { useEffect, useState } from 'react';
import {
  BellOff,
  BellRing,
  CheckCircle2,
  Lock,
  Moon,
  Pause,
  Play,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { AppLanguage } from '../../lib/i18n';
import { FEED_POPULAR_AREAS, type SeatAlertPref } from '../../lib/feedEngine';
import { deleteSeatAlert } from '../../lib/feedService';
import {
  DEFAULT_SEAT_MATCH_PREF,
  getFriendlyMatchError,
  sanitizeAreas,
  SEAT_MATCH_CONSTRAINTS,
  validateSeatMatchPrefInput,
  type SeatMatchPref,
  type SeatMatchPrefInput,
  type SeatMatchPrefType,
} from '../../lib/seatMatchingEngine';
import {
  saveSeatMatchPref,
  setSeatMatchOptOut,
  setSeatMatchPaused,
} from '../../lib/seatMatchingService';
import {
  TOLET_AREAS,
  TOLET_FACILITIES,
  TOLET_PREFERRED_OPTIONS,
  type ToLetFacility,
  type ToLetPreferredType,
} from '../../lib/toLetEngine';

interface SeatMatchPrefModalProps {
  open: boolean;
  uid: string;
  lang: AppLanguage;
  initialArea?: string;
  pref: SeatMatchPref | null;
  legacyAlerts?: SeatAlertPref[];
  onClose: () => void;
  onSaved?: () => void;
  onLegacyChanged?: () => void;
}

export const SeatMatchPrefModal: React.FC<SeatMatchPrefModalProps> = ({
  open,
  uid,
  lang,
  initialArea = '',
  pref,
  legacyAlerts = [],
  onClose,
  onSaved,
  onLegacyChanged,
}) => {
  const bn = lang !== 'en';
  const [areas, setAreas] = useState<string[]>([]);
  const [customArea, setCustomArea] = useState('');
  const [budgetInput, setBudgetInput] = useState('');
  const [type, setType] = useState<SeatMatchPrefType>('all');
  const [preferredMemberType, setPreferredMemberType] =
    useState<ToLetPreferredType>('all');
  const [moveInDate, setMoveInDate] = useState('');
  const [facilities, setFacilities] = useState<ToLetFacility[]>([]);
  const [active, setActive] = useState(true);
  const [optedOut, setOptedOut] = useState(false);
  const [quietHoursEnabled, setQuietHoursEnabled] = useState(true);
  const [quietStartHour, setQuietStartHour] = useState<number>(
    SEAT_MATCH_CONSTRAINTS.DEFAULT_QUIET_START
  );
  const [quietEndHour, setQuietEndHour] = useState<number>(
    SEAT_MATCH_CONSTRAINTS.DEFAULT_QUIET_END
  );
  const [dailyCap, setDailyCap] = useState<number>(
    SEAT_MATCH_CONSTRAINTS.DEFAULT_DAILY_CAP
  );

  const [saving, setSaving] = useState(false);
  const [toggleBusy, setToggleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSuccess(null);
    if (pref) {
      setAreas([...pref.areas]);
      setBudgetInput(pref.budgetMax ? String(pref.budgetMax) : '');
      setType(pref.type);
      setPreferredMemberType(pref.preferredMemberType);
      setMoveInDate(pref.moveInDate ?? '');
      setFacilities([...pref.facilities]);
      setActive(pref.active);
      setOptedOut(pref.optedOut);
      setQuietHoursEnabled(pref.quietHoursEnabled);
      setQuietStartHour(pref.quietStartHour);
      setQuietEndHour(pref.quietEndHour);
      setDailyCap(pref.dailyCap);
    } else {
      const seedArea =
        initialArea && initialArea !== 'all' ? [initialArea.trim()] : [];
      setAreas(sanitizeAreas(seedArea));
      setBudgetInput('');
      setType(DEFAULT_SEAT_MATCH_PREF.type);
      setPreferredMemberType(DEFAULT_SEAT_MATCH_PREF.preferredMemberType);
      setMoveInDate('');
      setFacilities([]);
      setActive(true);
      setOptedOut(false);
      setQuietHoursEnabled(true);
      setQuietStartHour(SEAT_MATCH_CONSTRAINTS.DEFAULT_QUIET_START);
      setQuietEndHour(SEAT_MATCH_CONSTRAINTS.DEFAULT_QUIET_END);
      setDailyCap(SEAT_MATCH_CONSTRAINTS.DEFAULT_DAILY_CAP);
    }
  }, [open, pref, initialArea]);

  if (!open) return null;

  const toggleArea = (areaName: string) => {
    const clean = areaName.trim();
    if (!clean) return;
    setAreas((prev) => {
      const exists = prev.some((a) => a.toLowerCase() === clean.toLowerCase());
      if (exists) return prev.filter((a) => a.toLowerCase() !== clean.toLowerCase());
      if (prev.length >= SEAT_MATCH_CONSTRAINTS.MAX_AREAS) return prev;
      return [...prev, clean];
    });
  };

  const handleAddCustomArea = () => {
    const clean = customArea.trim().slice(0, SEAT_MATCH_CONSTRAINTS.AREA_MAX);
    if (clean.length < 2) {
      setError(bn ? 'সঠিক এলাকার নাম লিখুন।' : 'Enter a valid area name.');
      return;
    }
    setError(null);
    setAreas((prev) => sanitizeAreas([...prev, clean]));
    setCustomArea('');
  };

  const toggleFacility = (fac: ToLetFacility) => {
    setFacilities((prev) =>
      prev.includes(fac) ? prev.filter((f) => f !== fac) : [...prev, fac]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const parsedBudget = budgetInput.trim() ? Number(budgetInput.trim()) : null;
    const input: SeatMatchPrefInput = {
      areas: sanitizeAreas(areas),
      budgetMax: parsedBudget,
      type,
      preferredMemberType,
      moveInDate: moveInDate.trim() || null,
      facilities,
      active: optedOut ? false : active,
      optedOut,
      quietHoursEnabled,
      quietStartHour,
      quietEndHour,
      dailyCap,
    };

    const valErr = validateSeatMatchPrefInput(input, lang);
    if (valErr) {
      setError(valErr);
      setSuccess(null);
      return;
    }

    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await saveSeatMatchPref(uid, input);
      setSuccess(
        bn
          ? 'ম্যাচিং পছন্দ সংরক্ষিত হয়েছে। উপযুক্ত নতুন সিট এলে জানানো হবে।'
          : 'Matching preferences saved. You will be alerted for genuine matches.'
      );
      onSaved?.();
    } catch (err) {
      setError(getFriendlyMatchError(err, lang));
    } finally {
      setSaving(false);
    }
  };

  const handleQuickPauseToggle = async () => {
    if (!pref || toggleBusy) return;
    setToggleBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const nextPaused = pref.active && !pref.optedOut;
      await setSeatMatchPaused(uid, nextPaused);
      setActive(!nextPaused);
      setSuccess(
        nextPaused
          ? bn
            ? 'ম্যাচিং অ্যালার্ট সাময়িকভাবে বন্ধ করা হয়েছে।'
            : 'Matching alerts paused.'
          : bn
            ? 'ম্যাচিং অ্যালার্ট পুনরায় চালু করা হয়েছে।'
            : 'Matching alerts resumed.'
      );
      onSaved?.();
    } catch (err) {
      setError(getFriendlyMatchError(err, lang));
    } finally {
      setToggleBusy(false);
    }
  };

  const handleOneTapOptOut = async () => {
    if (!pref || toggleBusy) return;
    setToggleBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const nextOptOut = !pref.optedOut;
      await setSeatMatchOptOut(uid, nextOptOut);
      setOptedOut(nextOptOut);
      setActive(!nextOptOut);
      setSuccess(
        nextOptOut
          ? bn
            ? 'আপনি অ্যালার্ট থেকে অপ্ট-আউট করেছেন। কোনো নতুন অ্যালার্ট পাঠানো হবে না।'
            : 'You have opted out of seat matching alerts.'
          : bn
            ? 'অ্যালার্ট পুনরায় চালু করা হয়েছে।'
            : 'Seat matching alerts re-enabled.'
      );
      onSaved?.();
    } catch (err) {
      setError(getFriendlyMatchError(err, lang));
    } finally {
      setToggleBusy(false);
    }
  };

  const handleDeleteLegacy = async (alertId: string) => {
    try {
      await deleteSeatAlert(uid, alertId);
      onLegacyChanged?.();
    } catch (err) {
      setError(getFriendlyMatchError(err, lang));
    }
  };

  const areaPool = Array.from(new Set([...FEED_POPULAR_AREAS, ...TOLET_AREAS]));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="seat-match-pref-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-[#E3E9E4] bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E3E9E4] bg-[#F7F8F5] px-4 py-3.5 dark:border-slate-800 dark:bg-slate-950">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAF4EE] text-[#0B5D3B] dark:bg-emerald-950/60 dark:text-emerald-400">
              <Sparkles className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2
                id="seat-match-pref-title"
                className="truncate text-base font-extrabold text-[#14201A] dark:text-white"
              >
                {bn ? 'সিট ম্যাচিং ও অ্যালার্ট পছন্দ' : 'Seat Matching & Alert Preferences'}
              </h2>
              <p className="text-[11px] text-[#5B6B62] dark:text-slate-400">
                {bn
                  ? 'আপনার পছন্দ অনুযায়ী প্রকৃত খালি সিটের খবর'
                  : 'Real vacant seat matches tailored to your preferences'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={bn ? 'বন্ধ করুন' : 'Close'}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#5B6B62] hover:bg-[#EAF4EE] dark:text-slate-400 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Privacy Assurance */}
          <div className="flex items-start gap-2 rounded-xl border border-[#0B5D3B]/20 bg-[#EAF4EE]/70 px-3 py-2.5 text-xs text-[#063D27] dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#0B5D3B] dark:text-emerald-400" />
            <span>
              {bn
                ? 'সম্পূর্ণ গোপনীয়: আপনার নাম, পছন্দ ও বাজেট শুধু আপনিই দেখতে পারবেন। কোনো ম্যানেজার বা অন্য কেউ তা দেখতে পারবে না — ম্যানেজার শুধু মোট সংখ্যা দেখতে পাবেন।'
                : 'Strictly private: only you can view your preferences and budget. Managers only see an anonymous total match count.'}
            </span>
          </div>

          {/* Quick Pause / One-tap Opt-out when preference exists */}
          {pref && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950">
              <div className="text-xs font-bold text-[#14201A] dark:text-white">
                {pref.optedOut
                  ? bn
                    ? 'স্ট্যাটাস: অ্যালার্ট বন্ধ (অপ্ট-আউট)'
                    : 'Status: Opted out'
                  : pref.active
                    ? bn
                      ? 'স্ট্যাটাস: ম্যাচিং চালু আছে'
                      : 'Status: Matching active'
                    : bn
                      ? 'স্ট্যাটাস: সাময়িক বন্ধ (পজ)'
                      : 'Status: Paused'}
              </div>
              <div className="flex items-center gap-1.5">
                {!pref.optedOut && (
                  <button
                    type="button"
                    disabled={toggleBusy}
                    onClick={() => void handleQuickPauseToggle()}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E3E9E4] bg-white px-2.5 text-xs font-bold text-[#14201A] hover:bg-[#EAF4EE] dark:border-slate-700 dark:bg-slate-800 dark:text-white cursor-pointer disabled:opacity-50"
                  >
                    {pref.active ? (
                      <>
                        <Pause className="h-3.5 w-3.5 text-[#F97316]" />
                        <span>{bn ? 'পজ করুন' : 'Pause'}</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5 text-[#0B5D3B]" />
                        <span>{bn ? 'চালু করুন' : 'Resume'}</span>
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  disabled={toggleBusy}
                  onClick={() => void handleOneTapOptOut()}
                  className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-xs font-bold cursor-pointer disabled:opacity-50 ${
                    pref.optedOut
                      ? 'bg-[#0B5D3B] text-white'
                      : 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300'
                  }`}
                >
                  <BellOff className="h-3.5 w-3.5" />
                  <span>
                    {pref.optedOut
                      ? bn
                        ? 'আবার চালু করুন'
                        : 'Re-enable'
                      : bn
                        ? 'অপ্ট-আউট'
                        : 'Opt out'}
                  </span>
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-4">
            {/* Multi-Area Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-[#14201A] dark:text-white">
                  {bn ? 'পছন্দের এলাকা (সর্বোচ্চ 8টি) *' : 'Preferred areas (max 8) *'}
                </label>
                <span className="text-[11px] font-semibold tabular-nums text-[#5B6B62] dark:text-slate-400">
                  {areas.length}/{SEAT_MATCH_CONSTRAINTS.MAX_AREAS}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {areaPool.map((item) => {
                  const selected = areas.some(
                    (a) => a.toLowerCase() === item.toLowerCase()
                  );
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => toggleArea(item)}
                      className={`min-h-[34px] rounded-xl border px-2.5 text-xs font-bold transition cursor-pointer ${
                        selected
                          ? 'border-[#0B5D3B] bg-[#0B5D3B] text-white'
                          : 'border-[#E3E9E4] bg-[#F7F8F5] text-[#14201A] hover:bg-[#EAF4EE] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={customArea}
                  onChange={(e) => setCustomArea(e.target.value)}
                  maxLength={80}
                  placeholder={bn ? 'অন্য এলাকার নাম লিখুন...' : 'Add custom area...'}
                  className="min-h-[40px] flex-1 rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm text-[#14201A] focus:border-[#0B5D3B] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleAddCustomArea}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-[#EAF4EE] px-3 text-xs font-bold text-[#0B5D3B] dark:bg-emerald-950/60 dark:text-emerald-300 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>{bn ? 'যোগ' : 'Add'}</span>
                </button>
              </div>
            </div>

            {/* Budget & Type */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#14201A] dark:text-white">
                  {bn ? 'সর্বোচ্চ বাজেট (৳/মাস)' : 'Max budget (৳/mo)'}
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={SEAT_MATCH_CONSTRAINTS.MAX_BUDGET}
                  value={budgetInput}
                  onChange={(e) => setBudgetInput(e.target.value)}
                  placeholder="4500"
                  className="min-h-[42px] w-full rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm tabular-nums text-[#14201A] focus:border-[#0B5D3B] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#14201A] dark:text-white">
                  {bn ? 'সিট / রুম' : 'Seat / Room'}
                </label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as SeatMatchPrefType)}
                  className="min-h-[42px] w-full rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm text-[#14201A] focus:border-[#0B5D3B] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="all">{bn ? 'সিট বা রুম (সব)' : 'Seat or Room (All)'}</option>
                  <option value="seat">{bn ? 'শুধু সিট' : 'Seat only'}</option>
                  <option value="room">{bn ? 'শুধু রুম' : 'Room only'}</option>
                </select>
              </div>
            </div>

            {/* Member Type & Move-in Date */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#14201A] dark:text-white">
                  {bn ? 'পেশা / ধরন' : 'Resident type'}
                </label>
                <select
                  value={preferredMemberType}
                  onChange={(e) =>
                    setPreferredMemberType(e.target.value as ToLetPreferredType)
                  }
                  className="min-h-[42px] w-full rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm text-[#14201A] focus:border-[#0B5D3B] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {TOLET_PREFERRED_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {bn ? opt.bn : opt.en}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#14201A] dark:text-white">
                  {bn ? 'ওঠার তারিখ (ঐচ্ছিক)' : 'Move-in date (optional)'}
                </label>
                <input
                  type="date"
                  value={moveInDate}
                  onChange={(e) => setMoveInDate(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 text-sm tabular-nums text-[#14201A] focus:border-[#0B5D3B] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            {/* Facilities */}
            <div>
              <label className="mb-1.5 block text-xs font-bold text-[#14201A] dark:text-white">
                {bn ? 'প্রয়োজনীয় সুবিধা (ঐচ্ছিক)' : 'Needed facilities (optional)'}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {TOLET_FACILITIES.map((fac) => {
                  const selected = facilities.includes(fac.id);
                  return (
                    <button
                      key={fac.id}
                      type="button"
                      onClick={() => toggleFacility(fac.id)}
                      className={`min-h-[34px] rounded-xl border px-2.5 text-xs font-semibold transition cursor-pointer ${
                        selected
                          ? 'border-[#F97316] bg-[#FFF7ED] text-[#C2410C] dark:border-orange-700 dark:bg-orange-950/50 dark:text-orange-300'
                          : 'border-[#E3E9E4] bg-white text-[#5B6B62] hover:bg-[#F7F8F5] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {bn ? fac.bn : fac.en}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Alert Frequency Cap & Quiet Hours */}
            <div className="space-y-2.5 rounded-2xl border border-[#E3E9E4] bg-[#F7F8F5] p-3 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#14201A] dark:text-white">
                  {bn ? 'দৈনিক সর্বোচ্চ অ্যালার্ট' : 'Daily alert limit'}
                </span>
                <select
                  value={dailyCap}
                  onChange={(e) => setDailyCap(Number(e.target.value))}
                  className="min-h-[36px] rounded-lg border border-[#E3E9E4] bg-white px-2.5 text-xs font-bold tabular-nums text-[#14201A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {[1, 2, 3, 5, 10].map((n) => (
                    <option key={n} value={n}>
                      {bn ? `${n} টি/দিন` : `${n}/day`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-bold text-[#14201A] dark:text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={quietHoursEnabled}
                    onChange={(e) => setQuietHoursEnabled(e.target.checked)}
                    className="h-4 w-4 rounded accent-[#0B5D3B]"
                  />
                  <Moon className="h-3.5 w-3.5 text-[#0B5D3B] dark:text-emerald-400" />
                  <span>{bn ? 'নিরব সময় (রাত 22:00 – সকাল 07:00)' : 'Quiet hours (22:00 – 07:00)'}</span>
                </label>
              </div>

              {quietHoursEnabled && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <label className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#5B6B62] dark:bg-slate-900 dark:text-slate-300">
                    <span>{bn ? 'শুরু' : 'Start'}</span>
                    <select
                      value={quietStartHour}
                      onChange={(e) => setQuietStartHour(Number(e.target.value))}
                      className="bg-transparent font-bold tabular-nums text-[#14201A] dark:text-white"
                    >
                      {Array.from({ length: 24 }, (_, h) => (
                        <option key={h} value={h}>
                          {String(h).padStart(2, '0')}:00
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#5B6B62] dark:bg-slate-900 dark:text-slate-300">
                    <span>{bn ? 'শেষ' : 'End'}</span>
                    <select
                      value={quietEndHour}
                      onChange={(e) => setQuietEndHour(Number(e.target.value))}
                      className="bg-transparent font-bold tabular-nums text-[#14201A] dark:text-white"
                    >
                      {Array.from({ length: 24 }, (_, h) => (
                        <option key={h} value={h}>
                          {String(h).padStart(2, '0')}:00
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
              >
                {error}
              </div>
            )}
            {success && (
              <div className="flex items-center gap-1.5 rounded-xl bg-[#EAF4EE] px-3 py-2 text-xs font-medium text-[#0B5D3B] dark:bg-emerald-950/50 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{success}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#0B5D3B] px-4 text-sm font-bold text-white transition hover:bg-[#063D27] disabled:opacity-60 cursor-pointer"
            >
              <BellRing className="h-4 w-4" />
              {saving
                ? bn
                  ? 'সংরক্ষণ হচ্ছে...'
                  : 'Saving...'
                : bn
                  ? 'ম্যাচিং পছন্দ সেভ করুন'
                  : 'Save Matching Preference'}
            </button>
          </form>

          {/* Legacy quick alerts (preserved for backwards compat) */}
          {legacyAlerts.length > 0 && (
            <div className="border-t border-[#E3E9E4] pt-3 dark:border-slate-800">
              <p className="mb-2 text-[11px] font-bold text-[#5B6B62] dark:text-slate-400">
                {bn ? 'পূর্বের কুইক অ্যালার্টসমূহ' : 'Earlier quick alerts'}
              </p>
              <ul className="space-y-1.5">
                {legacyAlerts.map((a) => (
                  <li
                    key={a.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-bold text-[#14201A] dark:text-white">
                        {a.area}
                      </span>
                      <span className="text-[#5B6B62] dark:text-slate-400">
                        {a.maxRent ? ` · ≤ ৳${a.maxRent.toLocaleString('en-US')}` : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteLegacy(a.id)}
                      aria-label={bn ? 'অ্যালার্ট মুছুন' : 'Delete alert'}
                      className="rounded-lg p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
