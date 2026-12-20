import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Download,
  Flag,
  HardDrive,
  Loader2,
  Lock,
  RefreshCw,
  Server,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { APP_ENV, IS_TEST_ENV } from '../../lib/env';
import {
  fetchAdminSystemInfo,
  type AdminSystemInfo,
} from '../../lib/adminService';

function formatBytes(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes)) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const AdminSystemTab: React.FC = () => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const [info, setInfo] = useState<AdminSystemInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const envLabel = IS_TEST_ENV
    ? bn
      ? 'TEST (প্রিভিউ)'
      : 'TEST (Preview)'
    : APP_ENV === 'production'
      ? 'PRODUCTION'
      : APP_ENV.toUpperCase();

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminSystemInfo(envLabel);
      setInfo(res);
    } catch {
      setError(
        bn
          ? 'সিস্টেম তথ্য লোড করা যায়নি।'
          : 'Could not load system diagnostics.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const naLabel = bn ? 'তথ্য নেই' : 'Unavailable';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#14201A]">
            {bn ? 'সিস্টেম' : 'System'}
          </h1>
          <p className="text-xs sm:text-sm text-[#5B6B62] mt-0.5">
            {bn
              ? 'অ্যাপ ভার্সন, সংযোগ, রিপোর্ট ও স্টোরেজ — শুধুমাত্র বাস্তব তথ্য দেখানো হয়'
              : 'App version, connectivity, reports, and storage — strictly real data only'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="min-h-[40px] px-3.5 rounded-xl bg-white hover:bg-[#EAF4EE] border border-[#E3E9E4] text-sm font-semibold text-[#14201A] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#0B5D3B]" />
          ) : (
            <RefreshCw className="w-4 h-4 text-[#0B5D3B]" />
          )}
          <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/25 p-4 text-sm font-semibold text-[#DC2626] flex items-center gap-2">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !info ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-28 rounded-2xl bg-white border border-[#E3E9E4] animate-pulse"
            />
          ))}
        </div>
      ) : info ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* App Version */}
            <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-[#5B6B62]">
                <span>{bn ? 'অ্যাপ ভার্সন' : 'App Version'}</span>
                <Server className="w-4 h-4 text-[#0B5D3B]" />
              </div>
              <div className="text-2xl font-bold text-[#14201A] tabular-nums">
                v{info.appVersion}
              </div>
              <div className="text-xs text-[#5B6B62]">{info.environment}</div>
            </div>

            {/* Firestore Connection */}
            <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-[#5B6B62]">
                <span>{bn ? 'Firestore সংযোগ' : 'Firestore Connection'}</span>
                <Database className="w-4 h-4 text-[#0B5D3B]" />
              </div>
              <div className="flex items-center gap-2 text-lg font-bold">
                {info.firestoreConnected ? (
                  <>
                    <CheckCircle2 className="w-5 h-5 text-[#0B5D3B]" />
                    <span className="text-[#0B5D3B]">
                      {bn ? 'সংযুক্ত' : 'Connected'}
                    </span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-5 h-5 text-[#DC2626]" />
                    <span className="text-[#DC2626]">
                      {bn ? 'বিচ্ছিন্ন' : 'Disconnected'}
                    </span>
                  </>
                )}
              </div>
              <div className="text-xs text-[#5B6B62]">
                {bn ? 'সার্ভার পিং যাচাইকৃত' : 'Verified via server read'}
              </div>
            </div>

            {/* PWA Installs (Honest Unavailable) */}
            <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-[#5B6B62]">
                <span>{bn ? 'PWA ইনস্টল' : 'PWA Installs'}</span>
                <Download className="w-4 h-4 text-[#F97316]" />
              </div>
              <div className="text-xl font-bold text-[#5B6B62]">{naLabel}</div>
              <div className="text-xs text-[#5B6B62]">
                {bn
                  ? 'ক্লায়েন্ট ইনস্টল কাউন্টার সংরক্ষিত হয় না (ভুয়া সংখ্যা দেখানো হয় না)'
                  : 'Install telemetry is not stored — no fake numbers shown'}
              </div>
            </div>

            {/* Error / Moderation Reports */}
            <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-[#5B6B62]">
                <span>
                  {bn ? 'খোলা রিপোর্ট / অভিযোগ' : 'Open Reports'}
                </span>
                <Flag className="w-4 h-4 text-[#DC2626]" />
              </div>
              <div className="text-2xl font-bold text-[#14201A] tabular-nums">
                {info.openReportsCount === null
                  ? naLabel
                  : info.openReportsCount.toLocaleString('en-US')}
              </div>
              <div className="text-xs text-[#5B6B62] tabular-nums">
                {info.totalReportsCount === null
                  ? naLabel
                  : bn
                    ? `মোট রিপোর্ট: ${info.totalReportsCount}`
                    : `Total reports: ${info.totalReportsCount}`}
              </div>
            </div>

            {/* Browser Storage Estimate */}
            <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-1.5 sm:col-span-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[#5B6B62]">
                <span>
                  {bn ? 'স্টোরেজ ব্যবহার (এই ডিভাইস)' : 'Local Storage Estimate'}
                </span>
                <HardDrive className="w-4 h-4 text-[#0B5D3B]" />
              </div>
              <div className="text-2xl font-bold text-[#14201A] tabular-nums">
                {formatBytes(info.storageUsedBytes) ?? naLabel}
                {formatBytes(info.storageQuotaBytes) && (
                  <span className="ml-2 text-sm font-medium text-[#5B6B62]">
                    / {formatBytes(info.storageQuotaBytes)}
                  </span>
                )}
              </div>
              <div className="text-xs text-[#5B6B62]">
                {bn
                  ? 'ক্লাউড ডাটাবেস স্টোরেজ কোটা এখানে API থেকে পাওয়া যায় না — Firebase কনসোলে দেখুন।'
                  : 'Cloud Firestore byte storage is not exposed client-side — check Firebase Console.'}
              </div>
            </div>
          </div>

          {/* Privacy Guarantee Card */}
          <section className="rounded-2xl bg-[#063D27] text-white p-5 space-y-3 shadow-soft">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#FDBA74]" />
              <h2 className="text-base font-bold">
                {bn ? 'অ্যাডমিন গোপনীয়তা সীমা (সক্রিয়)' : 'Admin Privacy Boundaries (Enforced)'}
              </h2>
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-white/90">
              {[
                bn ? 'সদস্যের হিসাব/মিল/বাজার পড়া বা বদলানো যায় না' : 'Cannot read or edit member hisab/meals/bazar',
                bn ? 'মেস চ্যাট ও ১:১ এনকোয়ারি চ্যাট পড়া যায় না' : 'Cannot read mess chat or 1:1 enquiry chat',
                bn ? 'ফোন নম্বর ও পূর্ণ ঠিকানা মাস্ক/গোপন রাখা হয়' : 'Phone numbers and exact addresses stay hidden',
                bn ? 'প্রতিটি অ্যাডমিন কাজ অডিট লগে সংরক্ষিত হয়' : 'Every admin action is recorded in audit log',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : null}
    </div>
  );
};
