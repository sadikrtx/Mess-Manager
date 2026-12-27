import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  X,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import { APP_VERSION } from '../../lib/adminConfig';
import { isSafeHttpsUrl, isValidSemver } from '../../lib/adminEngine';
import {
  fetchAppUpdateSettings,
  saveAppUpdateSettings,
  type AppUpdateSettingsDoc,
} from '../../lib/adminService';
import { getSafeUiErrorMessage } from '../../lib/authErrors';

interface AdminAppUpdateTabProps {
  actorEmail: string;
}

function formatMsDateTime(ms: number | null): string {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return '—';
  }
}

export const AdminAppUpdateTab: React.FC<AdminAppUpdateTabProps> = ({
  actorEmail,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();

  const [savedDoc, setSavedDoc] = useState<AppUpdateSettingsDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [latestVersion, setLatestVersion] = useState(APP_VERSION);
  const [message, setMessage] = useState('');
  const [forceUpdate, setForceUpdate] = useState(false);
  const [link, setLink] = useState('');

  const applyFromDoc = (doc: AppUpdateSettingsDoc | null) => {
    setLatestVersion(doc?.latestVersion ?? APP_VERSION);
    setMessage(doc?.message ?? '');
    setForceUpdate(doc?.forceUpdate ?? false);
    setLink(doc?.link ?? '');
    setError(null);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void fetchAppUpdateSettings('admin')
      .then((doc) => {
        if (cancelled) return;
        setSavedDoc(doc);
        applyFromDoc(doc);
      })
      .catch(() => {
        if (cancelled) return;
        // Silently initialize clean defaults on first load without a red error banner
        setSavedDoc(null);
        applyFromDoc(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const isDirty =
    latestVersion.trim() !== (savedDoc?.latestVersion ?? APP_VERSION) ||
    message.trim() !== (savedDoc?.message ?? '') ||
    forceUpdate !== (savedDoc?.forceUpdate ?? false) ||
    link.trim() !== (savedDoc?.link ?? '');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);

    if (!isValidSemver(latestVersion)) {
      setError(
        bn
          ? 'ভার্সন নম্বর সঠিক ফরম্যাটে দিন (যেমন: 1.0.0 বা 1.2.0)।'
          : 'Enter a valid semantic version (e.g., 1.0.0 or 1.2.0).'
      );
      return;
    }
    if (link.trim() && !isSafeHttpsUrl(link)) {
      setError(
        bn
          ? 'লিংক অবশ্যই https:// দিয়ে শুরু হতে হবে।'
          : 'Update link must start with https://.'
      );
      return;
    }

    setSaving(true);
    try {
      await saveAppUpdateSettings({
        latestVersion,
        message,
        forceUpdate,
        link,
        actorEmail,
      });
      const updated = await fetchAppUpdateSettings('admin').catch(() => ({
        latestVersion: latestVersion.trim(),
        message: message.trim(),
        forceUpdate,
        link: link.trim(),
        updatedByEmail: actorEmail,
        updatedAtMs: Date.now(),
      }));
      setSavedDoc(updated);
      applyFromDoc(updated);
      showToast(
        bn
          ? 'অ্যাপ আপডেট সেটিংস সংরক্ষিত হয়েছে ✓'
          : 'App update settings saved ✓'
      );
    } catch (err) {
      setError(
        getSafeUiErrorMessage(
          err,
          bn ? 'সেটিংস সংরক্ষণ করা যায়নি।' : 'Could not save settings.',
          lang
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    applyFromDoc(savedDoc);
  };

  const previewVersion = isValidSemver(latestVersion)
    ? latestVersion.trim()
    : APP_VERSION;
  const previewMessage =
    message.trim() ||
    (bn
      ? 'আরও দ্রুত ও ঝামেলাহীন হিসাবের জন্য এখনই নতুন ভার্সন আপডেট করুন।'
      : 'A newer version is ready with improvements and fixes.');
  const previewHasLink = Boolean(link.trim() && isSafeHttpsUrl(link));

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="h-28 rounded-3xl bg-gradient-to-br from-[#0B5D3B]/85 to-[#063D27] animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 h-96 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse" />
          <div className="lg:col-span-5 h-72 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Deep Green Version Comparison Hero */}
      <section className="rounded-3xl bg-gradient-to-br from-[#0B5D3B] via-[#094F32] to-[#063D27] text-white shadow-soft p-5 relative overflow-hidden">
        <div className="pointer-events-none absolute -right-10 -top-12 w-44 h-44 rounded-full bg-white/[0.06]" />
        <div className="pointer-events-none absolute right-24 -bottom-16 w-40 h-40 rounded-full bg-[#F97316]/[0.14]" />
        <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-white/15 border border-white/15 inline-flex items-center justify-center shrink-0 mt-0.5">
              <ArrowUpCircle className="w-5 h-5 text-[#FDBA74]" />
            </span>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight font-bangla">
                {bn ? 'অ্যাপ আপডেট' : 'App Update'}
              </h1>
              <p className="text-xs text-emerald-100/85 mt-0.5 font-bangla">
                {bn
                  ? 'ব্যবহারকারীর অ্যাপ ভার্সন পুরনো হলে আপডেট ব্যানার বা বাধ্যতামূলক মোডাল দেখান'
                  : 'Configure version-gated update banner or mandatory modal for older builds'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="rounded-2xl bg-black/20 border border-white/15 px-4 py-2 flex items-center gap-3 tabular-nums">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-emerald-100/75 font-bold">
                  {bn ? 'বর্তমান বিল্ড' : 'Installed'}
                </div>
                <div className="text-base font-extrabold">v{APP_VERSION}</div>
              </div>
              <span className="text-emerald-200/70 font-bold">→</span>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#FDBA74] font-bold">
                  {bn ? 'টার্গেট ভার্সন' : 'Target'}
                </div>
                <div className="text-base font-extrabold text-[#FDBA74]">v{previewVersion}</div>
              </div>
            </div>
            {forceUpdate && (
              <span className="px-3 py-1.5 rounded-xl bg-[#DC2626] text-white text-xs font-extrabold">
                {bn ? 'ফোর্স আপডেট চালু' : 'FORCE ON'}
              </span>
            )}
          </div>
        </div>
        {savedDoc?.updatedAtMs && (
          <div className="relative mt-3 pt-3 border-t border-white/15 text-[11px] text-emerald-100/80 tabular-nums">
            {bn ? 'সর্বশেষ পরিবর্তন:' : 'Last updated:'}{' '}
            {formatMsDateTime(savedDoc.updatedAtMs)} ({savedDoc.updatedByEmail})
          </div>
        )}
      </section>

      {/* Two-Column Layout: Form + Live Sticky Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <form
          onSubmit={handleSave}
          noValidate
          className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 sm:p-6 space-y-5"
        >
          {error && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-3.5 text-sm font-medium text-[#DC2626] dark:text-[#FCA5A5] flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="rounded-2xl bg-[#F7F8F5]/80 dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-4">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] font-bangla">
              <span className="w-6 h-6 rounded-lg bg-[#0B5D3B] text-white inline-flex items-center justify-center text-[11px]">
                {bn ? '১' : '1'}
              </span>
              <span>{bn ? 'ভার্সন নম্বর ও চেঞ্জলগ' : 'Version Number & Changelog'}</span>
            </div>

          <div>
            <label
              htmlFor="latest-version-input"
              className="block text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-1.5"
            >
              {bn ? 'সর্বশেষ ভার্সন নম্বর' : 'Latest Semantic Version'}
            </label>
            <input
              id="latest-version-input"
              type="text"
              required
              maxLength={32}
              value={latestVersion}
              onChange={(e) => setLatestVersion(e.target.value)}
              disabled={saving}
              placeholder="1.0.0"
              className="w-full min-h-[46px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-base font-semibold tabular-nums text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
            />
            <p className="mt-1 text-xs text-[#5B6B62] dark:text-[#98ABA0]">
              {bn
                ? `যেমন: 1.0.0, 1.1.0। বর্তমান ভার্সন (v${APP_VERSION}) এর চেয়ে বড় হলে ব্যবহারকারীরা আপডেট ব্যানার দেখবেন।`
                : `e.g., 1.0.0 or 1.1.0. Users running builds older than this version see the update prompt.`}
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
              <label
                htmlFor="update-message-input"
                className="block text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE]"
              >
                {bn ? 'চেঞ্জলগ / আপডেট বার্তা (Changelog)' : 'Changelog / Update Notes'}
              </label>
              <span className="text-[11px] text-[#5B6B62] tabular-nums">
                {message.length}/500
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {(bn
                ? [
                    '• বাগ ফিক্স ও স্থিতিশীলতা উন্নতি',
                    '• অ্যাপের গতি আরও দ্রুত করা হয়েছে',
                    '• নতুন ফিচার ও সহজ ডিজাইন যুক্ত',
                    '• নিরাপত্তা আপডেট সম্পন্ন',
                  ]
                : [
                    '• Bug fixes and stability improvements',
                    '• Faster load times and smoother UI',
                    '• New features added',
                    '• Security updates applied',
                  ]
              ).map((tpl) => (
                <button
                  key={tpl}
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    setMessage((prev) =>
                      prev.trim() ? `${prev.trim()}\n${tpl}`.slice(0, 500) : tpl
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] hover:border-[#0B5D3B]/40 text-[11px] font-semibold text-[#063D27] dark:text-[#A7F3D0] cursor-pointer"
                >
                  + {tpl.replace(/^•\s*/, '')}
                </button>
              ))}
            </div>
            <textarea
              id="update-message-input"
              rows={4}
              maxLength={500}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              disabled={saving}
              placeholder={
                bn
                  ? 'প্রতি লাইনে একটি পরিবর্তন লিখুন:\n• বাগ ফিক্স ও দ্রুত লোডিং\n• নতুন মিল ও হিসাব উন্নতি'
                  : 'List changes (one per line):\n• Bug fixes and faster loading\n• Improved meal tracking'
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B] resize-y"
            />
          </div>
          </div>

          <div className="rounded-2xl bg-[#F7F8F5]/80 dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-4">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] font-bangla">
              <span className="w-6 h-6 rounded-lg bg-[#F97316] text-white inline-flex items-center justify-center text-[11px]">
                {bn ? '২' : '2'}
              </span>
              <span>{bn ? 'আপডেট লিংক ও বাধ্যতামূলক নীতি' : 'Update Link & Force Policy'}</span>
            </div>

          <div>
            <label
              htmlFor="update-link-input"
              className="block text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-1.5"
            >
              {bn
                ? 'আপডেট লিংক (ঐচ্ছিক, https://)'
                : 'Update URL (optional, https://)'}
            </label>
            <input
              id="update-link-input"
              type="url"
              maxLength={2048}
              value={link}
              onChange={(e) => setLink(e.target.value)}
              disabled={saving}
              placeholder="https://example.com/update"
              className="w-full min-h-[46px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
            />
            <p className="mt-1 text-xs text-[#5B6B62] dark:text-[#98ABA0]">
              {bn
                ? 'খালি রাখলে “রিফ্রেশ” বোতাম দেখাবে; https:// লিংক দিলে সেই লিংকে যাওয়ার বোতাম দেখাবে।'
                : 'Leave empty to show a Refresh button; provide an https:// URL to open an external link.'}
            </p>
          </div>

          {/* Force Update Toggle */}
          <div className="rounded-xl bg-[#FFFBEB] dark:bg-[#2A200E] border border-[#D97706]/30 px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bn ? 'বাধ্যতামূলক আপডেট (Force Update)' : 'Force Update'}
              </div>
              <div className="text-xs text-[#92400E] dark:text-[#FCD34D] mt-0.5 leading-snug">
                {bn
                  ? 'চালু থাকলে পুরনো ভার্সনের ব্যবহারকারীরা ব্যানার বন্ধ করতে পারবেন না। জরুরি নিরাপত্তা আপডেট ছাড়া বন্ধ রাখুন।'
                  : 'Blocks dismissal for outdated versions. Keep off unless rolling out a critical security fix.'}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={forceUpdate}
              disabled={saving}
              onClick={() => setForceUpdate((prev) => !prev)}
              className={`relative w-12 h-7 rounded-full transition-colors shrink-0 cursor-pointer ${
                forceUpdate ? 'bg-[#DC2626]' : 'bg-[#CBD5CF] dark:bg-[#24372E]'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow-sm transition-transform ${
                  forceUpdate ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
          </div>

          <div className="sticky bottom-[calc(4.6rem+env(safe-area-inset-bottom))] lg:static z-20 -mx-2 px-2 py-2 lg:p-0 lg:m-0 bg-white/95 dark:bg-[#13201A]/95 lg:bg-transparent backdrop-blur-sm lg:backdrop-blur-none rounded-xl flex flex-col sm:flex-row gap-2.5">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[46px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Save className="w-4 h-4 shrink-0" />
              )}
              <span>{bn ? 'সংরক্ষণ করুন' : 'Save Settings'}</span>
            </button>

            <button
              type="button"
              disabled={saving || !isDirty}
              onClick={handleCancel}
              className="flex-1 min-h-[46px] px-5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] text-[#14201A] dark:text-[#ECF3EE] font-semibold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-45 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span>{bn ? 'বাতিল' : 'Reset'}</span>
            </button>
          </div>

          {!isDirty && savedDoc && (
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#0B5D3B] dark:text-[#6EE7B7]">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {bn ? 'সব পরিবর্তন সংরক্ষিত আছে' : 'All changes saved'}
              </span>
            </div>
          )}
        </form>

        {/* Live Banner Preview Column */}
        <aside className="lg:col-span-5 lg:sticky lg:top-[calc(var(--env-bar-height)+5rem)] rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bn ? 'লাইভ ব্যানার প্রিভিউ' : 'Live Prompt Preview'}
              </h2>
            </div>
            <span
              className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                forceUpdate
                  ? 'bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5]'
                  : 'bg-[#FFF7ED] dark:bg-[#2C1B10] text-[#C2410C] dark:text-[#FDBA74]'
              }`}
            >
              {forceUpdate
                ? bn
                  ? 'বাধ্যতামূলক মোডাল'
                  : 'Force Modal'
                : bn
                  ? 'ব্যানার স্ট্রিপ'
                  : 'Alert Strip'}
            </span>
          </div>

          {forceUpdate ? (
            <div className="rounded-2xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] p-4">
              <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-5 text-center space-y-3 shadow-sm">
                <div className="w-12 h-12 rounded-2xl bg-[#FFF7ED] dark:bg-[#2C1B10] text-[#F97316] flex items-center justify-center mx-auto">
                  <ArrowUpCircle className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                    {bn ? 'জরুরি অ্যাপ আপডেট প্রয়োজন' : 'App Update Required'}
                  </h3>
                  <p className="text-xs font-semibold text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                    {bn
                      ? `বর্তমান: v${APP_VERSION} → নতুন: v${previewVersion}`
                      : `Current: v${APP_VERSION} → Latest: v${previewVersion}`}
                  </p>
                </div>
                <p className="text-xs text-[#14201A] dark:text-[#ECF3EE] leading-relaxed whitespace-pre-line text-left bg-[#F7F8F5] dark:bg-[#0D1612] rounded-xl p-3">
                  {previewMessage}
                </p>
                <div className="w-full min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] text-white font-bold text-xs inline-flex items-center justify-center gap-2">
                  {previewHasLink ? (
                    <>
                      <span>{bn ? 'এখনই আপডেট করুন' : 'Update Now'}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>
                        {bn ? 'রিফ্রেশ করে আপডেট নিন' : 'Refresh to Update'}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-[#FFF7ED] dark:bg-[#2C1B10] border border-[#F97316]/35 px-4 py-3.5 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <ArrowUpCircle className="w-5 h-5 text-[#F97316] shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-1">
                  <div className="text-xs sm:text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
                    {bn
                      ? `নতুন ভার্সন v${previewVersion} এসেছে`
                      : `New version v${previewVersion} available`}
                  </div>
                  <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] leading-snug break-words whitespace-pre-line">
                    {previewMessage}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="min-h-[34px] px-2.5 rounded-lg bg-[#0B5D3B] text-white text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap">
                  {previewHasLink ? (
                    <>
                      <span>{bn ? 'আপডেট' : 'Update'}</span>
                      <ExternalLink className="w-3 h-3" />
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-3 h-3" />
                      <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
                    </>
                  )}
                </span>
                <span className="w-8 h-8 rounded-lg text-[#5B6B62] dark:text-[#98ABA0] flex items-center justify-center">
                  <X className="w-4 h-4" />
                </span>
              </div>
            </div>
          )}

          <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] leading-relaxed">
            {bn
              ? 'ব্যবহারকারী কেবল তখনই এই প্রম্পট দেখবেন যখন সর্বশেষ ভার্সন বর্তমান বিল্ড (v' +
                APP_VERSION +
                ') এর চেয়ে বড় হবে।'
              : `Users will only see this prompt when the latest version is greater than the installed build (v${APP_VERSION}).`}
          </p>
        </aside>
      </div>
    </div>
  );
};
