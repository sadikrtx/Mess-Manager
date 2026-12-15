import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Save,
} from 'lucide-react';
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
    void fetchAppUpdateSettings()
      .then((doc) => {
        if (cancelled) return;
        setSavedDoc(doc);
        applyFromDoc(doc);
      })
      .catch((err) => {
        console.error('Failed to load appUpdate settings:', err);
        if (!cancelled) setError('আপডেট সেটিংস লোড করা যায়নি।');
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
      setError('ভার্সন নম্বর সঠিক ফরম্যাটে দিন (যেমন: 1.0.0 বা 1.2.0)।');
      return;
    }
    if (link.trim() && !isSafeHttpsUrl(link)) {
      setError('লিংক অবশ্যই https:// দিয়ে শুরু হতে হবে।');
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
      const updated = await fetchAppUpdateSettings();
      setSavedDoc(updated);
      applyFromDoc(updated);
      showToast('অ্যাপ আপডেট সেটিংস সংরক্ষিত হয়েছে ✓');
    } catch (err) {
      setError(getSafeUiErrorMessage(err, 'সেটিংস সংরক্ষণ করা যায়নি।'));
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    applyFromDoc(savedDoc);
  };

  if (loading) {
    return (
      <div className="rounded-2xl bg-white border border-[#E3E9E4] p-10 flex items-center justify-center gap-2 text-sm text-[#5B6B62]">
        <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
        <span>আপডেট সেটিংস লোড হচ্ছে...</span>
      </div>
    );
  }

  return (
    <div className="max-w-2xl space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-[#14201A]">
          অ্যাপ আপডেট
        </h1>
        <p className="text-xs sm:text-sm text-[#5B6B62] mt-0.5">
          ব্যবহারকারীর অ্যাপ ভার্সন পুরনো হলে আপডেট ব্যানার দেখানোর সেটিংস
        </p>
      </div>

      {/* Current App Version Strip */}
      <div className="rounded-2xl bg-[#EAF4EE] border border-[#0B5D3B]/20 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ArrowUpCircle className="w-5 h-5 text-[#0B5D3B]" />
          <div>
            <div className="text-xs font-semibold text-[#0B5D3B]">
              বর্তমান বিল্ড ভার্সন (কোডে সেট করা)
            </div>
            <div className="text-base font-bold text-[#14201A] tabular-nums">
              v{APP_VERSION}
            </div>
          </div>
        </div>
        {savedDoc?.updatedAtMs && (
          <div className="text-xs text-[#5B6B62] tabular-nums">
            সর্বশেষ পরিবর্তন: {formatMsDateTime(savedDoc.updatedAtMs)} (
            {savedDoc.updatedByEmail})
          </div>
        )}
      </div>

      {/* Settings Form */}
      <form
        onSubmit={handleSave}
        noValidate
        className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 sm:p-6 space-y-5"
      >
        {error && (
          <div
            role="alert"
            className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-3.5 text-sm font-medium text-[#DC2626] flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label
            htmlFor="latest-version-input"
            className="block text-sm font-semibold text-[#14201A] mb-1.5"
          >
            সর্বশেষ ভার্সন নম্বর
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
            className="w-full min-h-[46px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-base font-semibold tabular-nums text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
          />
          <p className="mt-1 text-xs text-[#5B6B62]">
            যেমন: 1.0.0, 1.1.0। বর্তমান ভার্সন (v{APP_VERSION}) এর চেয়ে বড় হলে ব্যবহারকারীরা আপডেট ব্যানার দেখবেন।
          </p>
        </div>

        <div>
          <label
            htmlFor="update-message-input"
            className="block text-sm font-semibold text-[#14201A] mb-1.5"
          >
            আপডেট বার্তা (বাংলায়)
          </label>
          <textarea
            id="update-message-input"
            rows={3}
            maxLength={500}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            disabled={saving}
            placeholder="যেমন: নতুন ভার্সন এসেছে। আরও দ্রুত ও ঝামেলাহীন হিসাবের জন্য এখনই আপডেট করুন।"
            className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B] resize-y"
          />
        </div>

        <div>
          <label
            htmlFor="update-link-input"
            className="block text-sm font-semibold text-[#14201A] mb-1.5"
          >
            আপডেট লিংক (ঐচ্ছিক, https://)
          </label>
          <input
            id="update-link-input"
            type="url"
            maxLength={2048}
            value={link}
            onChange={(e) => setLink(e.target.value)}
            disabled={saving}
            placeholder="https://example.com/update"
            className="w-full min-h-[46px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
          />
          <p className="mt-1 text-xs text-[#5B6B62]">
            খালি রাখলে “রিফ্রেশ” বোতাম দেখাবে; https:// লিংক দিলে সেই লিংকে যাওয়ার বোতাম দেখাবে।
          </p>
        </div>

        {/* Force Update Toggle */}
        <div className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/30 px-4 py-3.5 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-bold text-[#14201A]">
              বাধ্যতামূলক আপডেট (Force Update)
            </div>
            <div className="text-xs text-[#92400E] mt-0.5">
              চালু থাকলে পুরনো ভার্সনের ব্যবহারকারীরা ব্যানার বন্ধ করতে পারবেন না। জরুরি নিরাপত্তা আপডেট ছাড়া বন্ধ রাখুন।
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={forceUpdate}
            disabled={saving}
            onClick={() => setForceUpdate((prev) => !prev)}
            className={`relative w-12 h-7 rounded-full transition-colors shrink-0 cursor-pointer ${
              forceUpdate ? 'bg-[#DC2626]' : 'bg-[#CBD5CF]'
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow-sm transition-transform ${
                forceUpdate ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
          <button
            type="submit"
            disabled={saving}
            className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>সংরক্ষণ করুন</span>
          </button>

          <button
            type="button"
            disabled={saving || !isDirty}
            onClick={handleCancel}
            className="flex-1 min-h-[48px] px-5 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-semibold text-sm sm:text-base inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-45 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>বাতিল</span>
          </button>
        </div>

        {!isDirty && savedDoc && (
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#0B5D3B]">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>সব পরিবর্তন সংরক্ষিত আছে</span>
          </div>
        )}
      </form>
    </div>
  );
};
