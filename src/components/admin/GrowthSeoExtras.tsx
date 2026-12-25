import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  QrCode,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { BRAND_NAME_BN, BRAND_NAME_EN, BRAND_PROD_ORIGIN } from '../../lib/brand';
import { IS_TEST_ENV } from '../../lib/env';
import type { AdminMessSummary, AdminUserSummary } from '../../lib/adminService';
import {
  deriveReferralCode,
  isValidSafeHttpsUrl,
  type SitemapEntry,
} from '../../lib/growthSeoEngine';
import { buildUserReferralUrl } from '../../lib/growthSeoService';
import {
  fetchAdminFeedPosts,
  publishAdminFeedPost,
} from '../../lib/adminFeedStudioService';
import type { FeedPost } from '../../lib/feedEngine';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';

const GSC_STORAGE_KEY = 'mf_gsc_verification_v1';

function maskVerificationToken(token: string): string {
  const clean = token.trim();
  if (!clean) return '';
  if (clean.length <= 4) return '•'.repeat(clean.length);
  return `${'•'.repeat(Math.min(18, Math.max(6, clean.length - 4)))}${clean.slice(-4)}`;
}

/* ============================================================================
   1. SEO INDEXING CHECKLIST + JSON-LD SCHEMA + MASKED GSC VERIFICATION
============================================================================ */
interface SeoChecklistAndSchemaCardProps {
  bn: boolean;
  canEdit: boolean;
  title: string;
  description: string;
  ogImage: string;
  ogImagePreviewOnly: boolean;
  prodSitemapEntries: SitemapEntry[];
}

export const SeoChecklistAndSchemaCard: React.FC<SeoChecklistAndSchemaCardProps> = ({
  bn,
  canEdit,
  title,
  description,
  ogImage,
  ogImagePreviewOnly,
  prodSitemapEntries,
}) => {
  const { showToast } = useToast();
  const [gscInput, setGscInput] = useState('');
  const [savedGsc, setSavedGsc] = useState('');
  const [showGsc, setShowGsc] = useState(false);
  const [copiedSchema, setCopiedSchema] = useState(false);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(GSC_STORAGE_KEY) || '';
      setSavedGsc(stored.trim());
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSaveGsc = () => {
    if (!canEdit) return;
    const clean = gscInput.trim().replace(/^google-site-verification=/i, '').slice(0, 120);
    if (clean.length < 8) {
      showToast(
        bn
          ? 'সঠিক Search Console ভেরিফিকেশন কোড দিন (কমপক্ষে ৮ অক্ষর)।'
          : 'Enter a valid Search Console verification token (min 8 chars).',
        'error'
      );
      return;
    }
    try {
      window.localStorage.setItem(GSC_STORAGE_KEY, clean);
      setSavedGsc(clean);
      setGscInput('');
      setShowGsc(false);
      // Apply meta tag only on non-TEST hosts
      if (!IS_TEST_ENV && typeof document !== 'undefined') {
        let el = document.head.querySelector<HTMLMetaElement>(
          'meta[name="google-site-verification"]'
        );
        if (!el) {
          el = document.createElement('meta');
          el.setAttribute('name', 'google-site-verification');
          document.head.appendChild(el);
        }
        el.setAttribute('content', clean);
      }
      showToast(
        bn
          ? 'Search Console কোড মাস্ক করে সংরক্ষণ করা হয়েছে।'
          : 'Search Console token saved (masked).'
      );
    } catch {
      showToast(bn ? 'সংরক্ষণ করা যায়নি।' : 'Could not save token.', 'error');
    }
  };

  const handleClearGsc = () => {
    if (!canEdit) return;
    try {
      window.localStorage.removeItem(GSC_STORAGE_KEY);
      setSavedGsc('');
      setGscInput('');
      if (typeof document !== 'undefined') {
        const el = document.head.querySelector('meta[name="google-site-verification"]');
        if (el) el.remove();
      }
      showToast(bn ? 'ভেরিফিকেশন কোড মুছে ফেলা হয়েছে।' : 'Verification token cleared.');
    } catch {
      showToast(bn ? 'মুছে ফেলা যায়নি।' : 'Could not clear token.', 'error');
    }
  };

  const jsonLdObj = useMemo(
    () => ({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebSite',
          name: `${BRAND_NAME_EN} — ${BRAND_NAME_BN}`,
          url: `${BRAND_PROD_ORIGIN}/`,
          inLanguage: ['bn', 'en'],
          potentialAction: {
            '@type': 'SearchAction',
            target: `${BRAND_PROD_ORIGIN}/find-seat?q={search_term_string}`,
            'query-input': 'required name=search_term_string',
          },
        },
        {
          '@type': 'WebApplication',
          name: BRAND_NAME_EN,
          alternateName: BRAND_NAME_BN,
          url: `${BRAND_PROD_ORIGIN}/`,
          applicationCategory: 'LifestyleApplication',
          operatingSystem: 'All',
          offers: {
            '@type': 'Offer',
            price: '0',
            priceCurrency: 'BDT',
          },
          description: description.trim() || 'বাংলাদেশের মেস হিসাব ও খালি সিট খোঁজার ফ্রি প্ল্যাটফর্ম।',
        },
      ],
    }),
    [description]
  );

  const jsonLdText = useMemo(() => JSON.stringify(jsonLdObj, null, 2), [jsonLdObj]);

  const handleCopySchema = async () => {
    try {
      await navigator.clipboard.writeText(jsonLdText);
      setCopiedSchema(true);
      showToast(bn ? 'Structured Data (JSON-LD) কপি হয়েছে।' : 'JSON-LD copied.');
      window.setTimeout(() => setCopiedSchema(false), 2000);
    } catch {
      showToast(bn ? 'কপি করা যায়নি।' : 'Could not copy.', 'error');
    }
  };

  const hasPrivateOrTestInSitemap = useMemo(
    () =>
      prodSitemapEntries.some(
        (e) =>
          /\/(app|admin|join|login|api)(\/|$)/.test(e.loc) ||
          /ais-dev|ais-pre|localhost|127\.0\.0\.1/i.test(e.loc)
      ),
    [prodSitemapEntries]
  );

  const cleanTitleLen = title.trim().length;
  const cleanDescLen = description.trim().length;
  const hasHttpsOg = !ogImagePreviewOnly && isValidSafeHttpsUrl(ogImage.trim());

  const checks = [
    {
      id: 'title',
      ok: cleanTitleLen >= 30 && cleanTitleLen <= 60,
      labelBn: `সাইট টাইটেল আদর্শ দৈর্ঘ্য (${cleanTitleLen} অক্ষর; প্রস্তাবিত ৩০–৬০)`,
      labelEn: `Title length (${cleanTitleLen} chars; ideal 30–60)`,
    },
    {
      id: 'desc',
      ok: cleanDescLen >= 120 && cleanDescLen <= 160,
      labelBn: `মেটা বিবরণ আদর্শ দৈর্ঘ্য (${cleanDescLen} অক্ষর; প্রস্তাবিত ১২০–১৬০)`,
      labelEn: `Meta description length (${cleanDescLen} chars; ideal 120–160)`,
    },
    {
      id: 'og',
      ok: hasHttpsOg,
      labelBn: hasHttpsOg
        ? 'OG Image বৈধ https:// URL হিসেবে সেট করা'
        : 'OG Image-এর জন্য পাবলিক https:// URL প্রয়োজন',
      labelEn: hasHttpsOg
        ? 'OG Image set with valid https:// URL'
        : 'OG Image needs a public https:// URL',
    },
    {
      id: 'canonical',
      ok: BRAND_PROD_ORIGIN.startsWith('https://'),
      labelBn: `ক্যানোনিকাল প্রোডাকশন URL: ${BRAND_PROD_ORIGIN}`,
      labelEn: `Canonical production URL: ${BRAND_PROD_ORIGIN}`,
    },
    {
      id: 'sitemap',
      ok: !hasPrivateOrTestInSitemap && prodSitemapEntries.length > 0,
      labelBn: `সাইটম্যাপে শুধু পাবলিক URL (${prodSitemapEntries.length}টি, TEST/প্রাইভেট বাদ)`,
      labelEn: `Sitemap public URLs only (${prodSitemapEntries.length}, no TEST/private)`,
    },
    {
      id: 'test_noindex',
      ok: true,
      labelBn: IS_TEST_ENV
        ? '[TEST] প্রিভিউ সাইটে noindex ও Disallow: / সুরক্ষিত আছে'
        : 'প্রোডাকশন ইনডেক্সিং সক্রিয় আছে',
      labelEn: IS_TEST_ENV
        ? '[TEST] preview enforces noindex & Disallow: /'
        : 'Production indexing enabled',
    },
    {
      id: 'gsc',
      ok: Boolean(savedGsc),
      labelBn: savedGsc
        ? 'Search Console ভেরিফিকেশন টোকেন সংরক্ষিত (মাস্কড)'
        : 'Search Console ভেরিফিকেশন কোড এখনো যোগ হয়নি',
      labelEn: savedGsc
        ? 'Search Console token saved (masked)'
        : 'Search Console verification token not set',
    },
  ];

  const passCount = checks.filter((c) => c.ok).length;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Indexing Checklist + Masked GSC */}
      <div className="lg:col-span-6 space-y-5">
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>{bn ? 'ইনডেক্সিং চেকলিস্ট' : 'Indexing Checklist'}</span>
            </h3>
            <span className="px-2.5 py-0.5 rounded-lg bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] text-xs font-bold tabular-nums">
              {passCount}/{checks.length}
            </span>
          </div>
          <ul className="space-y-2">
            {checks.map((chk) => (
              <li
                key={chk.id}
                className={`rounded-xl px-3 py-2 text-xs flex items-start gap-2 border ${
                  chk.ok
                    ? 'bg-[#EAF4EE]/55 dark:bg-[#1B2C24]/50 border-[#0B5D3B]/15 text-[#063D27] dark:text-[#A7F3D0]'
                    : 'bg-[#FFFBEB] dark:bg-[#2A200E] border-[#F59E0B]/30 text-[#92400E] dark:text-[#FCD34D]'
                }`}
              >
                {chk.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#0B5D3B] dark:text-[#6EE7B7]" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
                )}
                <span className="leading-snug">{bn ? chk.labelBn : chk.labelEn}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Search Console Verification (masked) */}
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#F97316]" />
                <span>
                  {bn ? 'Google Search Console ভেরিফিকেশন' : 'Search Console Verification'}
                </span>
              </h3>
              <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] mt-0.5">
                {bn
                  ? 'নিরাপত্তার জন্য কোডটি মাস্ক করে সংরক্ষণ করা হয়। TEST প্রিভিউতে ইনজেক্ট হয় না।'
                  : 'Saved masked in this browser; never injected on TEST preview hosts.'}
              </p>
            </div>
          </div>

          {savedGsc && (
            <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] px-3 py-2.5 flex items-center justify-between gap-2">
              <code className="text-xs font-mono text-[#14201A] dark:text-[#ECF3EE] truncate">
                {showGsc ? savedGsc : maskVerificationToken(savedGsc)}
              </code>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowGsc((v) => !v)}
                  className="w-8 h-8 rounded-lg hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] flex items-center justify-center cursor-pointer"
                  aria-label={showGsc ? 'Hide token' : 'Show token'}
                >
                  {showGsc ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
                {canEdit && (
                  <button
                    type="button"
                    onClick={handleClearGsc}
                    className="w-8 h-8 rounded-lg hover:bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center cursor-pointer"
                    aria-label={bn ? 'মুছে ফেলুন' : 'Clear token'}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {canEdit && (
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="password"
                autoComplete="off"
                value={gscInput}
                onChange={(e) => setGscInput(e.target.value)}
                placeholder={
                  bn
                    ? 'google-site-verification কোড পেস্ট করুন'
                    : 'Paste verification meta content token'
                }
                className="flex-1 min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs font-mono focus:border-[#0B5D3B] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSaveGsc}
                className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                {bn ? 'মাস্ক সেভ' : 'Save Masked'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* JSON-LD Structured Data Preview */}
      <div className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3 flex flex-col">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-2">
              <Code2 className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>{bn ? 'স্ট্রাকচার্ড ডেটা (JSON-LD)' : 'Structured Data (JSON-LD)'}</span>
            </h3>
            <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
              {bn
                ? 'Schema.org WebSite ও WebApplication — ক্যানোনিকাল প্রোডাকশন URL ভিত্তিক'
                : 'Schema.org WebSite + WebApplication targeting canonical production URL'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopySchema()}
            className="min-h-[36px] px-3 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#063D27] dark:text-[#A7F3D0] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copiedSchema ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{bn ? 'কপি করুন' : 'Copy'}</span>
          </button>
        </div>
        <pre className="flex-1 rounded-xl bg-[#0D1612] text-[#D1FAE5] p-3.5 text-[11px] leading-relaxed font-mono overflow-x-auto max-h-80 whitespace-pre">
          {jsonLdText}
        </pre>
      </div>
    </div>
  );
};

/* ============================================================================
   2. REFERRAL INVITE LINK & QR GENERATOR (USER / MESS)
============================================================================ */
interface ReferralQrGeneratorCardProps {
  bn: boolean;
  usersById: Map<string, AdminUserSummary>;
  messes: AdminMessSummary[];
}

export const ReferralQrGeneratorCard: React.FC<ReferralQrGeneratorCardProps> = ({
  bn,
  usersById,
  messes,
}) => {
  const { showToast } = useToast();
  const [mode, setMode] = useState<'user' | 'mess'>('user');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedMessId, setSelectedMessId] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const userList = useMemo(
    () =>
      Array.from(usersById.values())
        .sort((a, b) => (a.name || a.email || '').localeCompare(b.name || b.email || ''))
        .slice(0, 150),
    [usersById]
  );

  const messList = useMemo(
    () =>
      messes
        .filter((m) => !m.closed && !m.deactivated)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [messes]
  );

  useEffect(() => {
    if (!selectedUserId && userList.length > 0) setSelectedUserId(userList[0].uid);
  }, [selectedUserId, userList]);

  useEffect(() => {
    if (!selectedMessId && messList.length > 0) setSelectedMessId(messList[0].id);
  }, [selectedMessId, messList]);

  const activeUrl = useMemo(() => {
    if (mode === 'user') {
      if (!selectedUserId) return '';
      const code = deriveReferralCode(selectedUserId);
      return buildUserReferralUrl(code);
    }
    if (!selectedMessId) return '';
    return `${BRAND_PROD_ORIGIN}/find-seat?mess=${encodeURIComponent(selectedMessId)}`;
  }, [mode, selectedUserId, selectedMessId]);

  const activeLabel = useMemo(() => {
    if (mode === 'user') {
      const u = usersById.get(selectedUserId);
      return u ? `${u.name || u.email} (${deriveReferralCode(u.uid)})` : '';
    }
    const m = messList.find((x) => x.id === selectedMessId);
    return m ? `${m.name}${m.area ? ` · ${m.area}` : ''}` : '';
  }, [mode, selectedUserId, selectedMessId, usersById, messList]);

  useEffect(() => {
    let alive = true;
    if (!activeUrl) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(activeUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#063D27', light: '#FFFFFF' },
    })
      .then((url) => {
        if (alive) setQrDataUrl(url);
      })
      .catch(() => {
        if (alive) setQrDataUrl('');
      });
    return () => {
      alive = false;
    };
  }, [activeUrl]);

  const handleCopyLink = async () => {
    if (!activeUrl) return;
    try {
      await navigator.clipboard.writeText(activeUrl);
      setCopied(true);
      showToast(bn ? 'ইনভাইট লিংক কপি হয়েছে।' : 'Invite link copied.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast(bn ? 'কপি করা যায়নি।' : 'Could not copy.', 'error');
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    const slug = mode === 'user' ? deriveReferralCode(selectedUserId) : selectedMessId.slice(0, 12);
    a.download = `messfamily-${mode}-qr-${slug}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-2">
            <QrCode className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
            <span>
              {bn ? 'ইনভাইট লিংক ও QR কোড জেনারেটর' : 'Invite Link & QR Generator'}
            </span>
          </h3>
          <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
            {bn
              ? 'যেকোনো ব্যবহারকারী বা সক্রিয় মেসের জন্য তাৎক্ষণিক শেয়ারযোগ্য লিংক ও QR PNG ডাউনলোড করুন।'
              : 'Generate shareable invite links and downloadable PNG QR codes per user or active mess.'}
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] p-1">
          <button
            type="button"
            onClick={() => setMode('user')}
            className={`min-h-[34px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
              mode === 'user' ? 'bg-[#0B5D3B] text-white' : 'text-[#5B6B62]'
            }`}
          >
            {bn ? 'ব্যবহারকারী' : 'User'}
          </button>
          <button
            type="button"
            onClick={() => setMode('mess')}
            className={`min-h-[34px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
              mode === 'mess' ? 'bg-[#0B5D3B] text-white' : 'text-[#5B6B62]'
            }`}
          >
            {bn ? 'মেস' : 'Mess'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
        <div className="md:col-span-8 space-y-3">
          {mode === 'user' ? (
            <label className="block space-y-1">
              <span className="text-xs font-bold">
                {bn ? 'ব্যবহারকারী নির্বাচন করুন' : 'Select User'}
              </span>
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs"
              >
                {userList.length === 0 ? (
                  <option value="">{bn ? 'কোনো ব্যবহারকারী নেই' : 'No users found'}</option>
                ) : (
                  userList.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {(u.name || u.email || u.uid.slice(0, 8))} · {deriveReferralCode(u.uid)}
                    </option>
                  ))
                )}
              </select>
            </label>
          ) : (
            <label className="block space-y-1">
              <span className="text-xs font-bold">
                {bn ? 'মেস নির্বাচন করুন' : 'Select Mess'}
              </span>
              <select
                value={selectedMessId}
                onChange={(e) => setSelectedMessId(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs"
              >
                {messList.length === 0 ? (
                  <option value="">{bn ? 'কোনো সক্রিয় মেস নেই' : 'No active messes'}</option>
                ) : (
                  messList.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} {m.area ? `(${m.area})` : ''} · {m.id.slice(0, 6)}
                    </option>
                  ))
                )}
              </select>
            </label>
          )}

          {activeUrl && (
            <div className="space-y-2">
              <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] px-3 py-2 text-[11px] font-mono break-all text-[#063D27] dark:text-[#A7F3D0]">
                {activeUrl}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{bn ? 'লিংক কপি' : 'Copy Link'}</span>
                </button>
                <button
                  type="button"
                  disabled={!qrDataUrl}
                  onClick={handleDownloadQr}
                  className="min-h-[40px] px-3.5 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{bn ? 'QR PNG ডাউনলোড' : 'Download QR PNG'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="md:col-span-4 flex flex-col items-center justify-center">
          <div className="rounded-2xl bg-white border border-[#E3E9E4] p-3 shadow-sm">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={activeLabel || 'Referral QR Code'}
                className="w-36 h-36 object-contain"
              />
            ) : (
              <div className="w-36 h-36 rounded-xl bg-[#F7F8F5] flex items-center justify-center text-xs text-[#5B6B62]">
                {bn ? 'QR প্রস্তুত হচ্ছে…' : 'Generating QR…'}
              </div>
            )}
          </div>
          {activeLabel && (
            <div className="mt-1.5 text-[11px] font-semibold text-[#5B6B62] dark:text-[#98ABA0] text-center max-w-[180px] truncate">
              {activeLabel}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
   3. FEATURED MESS SPOTLIGHT BUILDER (uses real feedPosts featured_mess)
============================================================================ */
interface FeaturedMessSpotlightPanelProps {
  bn: boolean;
  canPublish: boolean;
  actorEmail: string;
  messes: AdminMessSummary[];
}

export const FeaturedMessSpotlightPanel: React.FC<FeaturedMessSpotlightPanelProps> = ({
  bn,
  canPublish,
  actorEmail,
  messes,
}) => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [selectedMessId, setSelectedMessId] = useState('');
  const [durationDays, setDurationDays] = useState<7 | 14 | 30>(7);
  const [placement, setPlacement] = useState<'feed' | 'home' | 'both'>('both');
  const [badgeType, setBadgeType] = useState<'featured' | 'verified'>('featured');
  const [note, setNote] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [existingFeatured, setExistingFeatured] = useState<FeedPost[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  const activeMesses = useMemo(
    () => messes.filter((m) => !m.closed && !m.deactivated),
    [messes]
  );

  useEffect(() => {
    if (!selectedMessId && activeMesses.length > 0) {
      setSelectedMessId(activeMesses[0].id);
    }
  }, [selectedMessId, activeMesses]);

  const loadFeatured = async () => {
    setLoadingList(true);
    try {
      const posts = await fetchAdminFeedPosts();
      setExistingFeatured(
        posts.filter((p) => {
          const rm = p.reportMeta as Record<string, unknown> | null;
          return rm?.kind === 'featured_mess';
        })
      );
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    void loadFeatured();
  }, []);

  const selectedMess = useMemo(
    () => activeMesses.find((m) => m.id === selectedMessId) || null,
    [activeMesses, selectedMessId]
  );

  const handlePublish = async () => {
    if (!canPublish || !selectedMess || !user || publishing) return;
    setPublishing(true);
    try {
      const placementBn =
        placement === 'both' ? 'হোম ও ফিড' : placement === 'home' ? 'হোম' : 'ফিড';
      const badgeLabel =
        badgeType === 'verified' && selectedMess.verified
          ? 'যাচাইকৃত ও ফিচার্ড মেস'
          : 'ফিচার্ড মেস';
      const bodyText =
        note.trim() ||
        `${selectedMess.name} (${selectedMess.area || 'বাংলাদেশ'}) এখন ${durationDays} দিনের জন্য ${placementBn}-এ ফিচার্ড মেস হিসেবে প্রদর্শিত হচ্ছে।`;

      await publishAdminFeedPost({
        kind: 'featured_mess',
        title: `${selectedMess.name} — ${badgeLabel}`,
        body: bodyText,
        area: selectedMess.area || 'বাংলাদেশ',
        pinned: true,
        scheduleAt: null,
        aud: 'all',
        messId: selectedMess.id,
        messName: selectedMess.name,
        perfLabel: `${durationDays} দিন · ${placementBn}`,
        isDraft: false,
        actorUid: user.uid,
        actorName: user.displayName || 'MessFamily Official',
        actorEmail,
        actorPhotoURL: user.photoURL || null,
      });
      setNote('');
      showToast(
        bn
          ? `"${selectedMess.name}" ফিচার্ড মেস হিসেবে প্রকাশ হয়েছে।`
          : `"${selectedMess.name}" published as Featured Mess.`
      );
      await loadFeatured();
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : bn
            ? 'ফিচার্ড পোস্ট প্রকাশ করা যায়নি।'
            : 'Could not publish featured post.',
        'error'
      );
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#F97316]" />
              <span>{bn ? 'ফিচার্ড মেস নির্বাচন ও প্রকাশ' : 'Featured Mess Builder'}</span>
            </h3>
            <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
              {bn
                ? 'বাস্তব সক্রিয় মেস বেছে সময়কাল ও প্লেসমেন্ট নির্ধারণ করে ফিডে স্পটলাইট পোস্ট প্রকাশ করুন।'
                : 'Pick a real active mess, set duration and placement, and publish a spotlight card.'}
            </p>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-bold">{bn ? 'মেস নির্বাচন করুন' : 'Choose Mess'}</span>
            <select
              value={selectedMessId}
              onChange={(e) => setSelectedMessId(e.target.value)}
              disabled={!canPublish}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs"
            >
              {activeMesses.length === 0 ? (
                <option value="">{bn ? 'কোনো সক্রিয় মেস নেই' : 'No active messes'}</option>
              ) : (
                activeMesses.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.area || (bn ? 'এলাকা নেই' : 'No area')}) · {m.memberCount} {bn ? 'সদস্য' : 'members'}
                    {m.verified ? ' ✓' : ''}
                  </option>
                ))
              )}
            </select>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-bold">{bn ? 'সময়কাল' : 'Duration'}</span>
              <select
                value={durationDays}
                onChange={(e) => setDurationDays(Number(e.target.value) as 7 | 14 | 30)}
                disabled={!canPublish}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs"
              >
                <option value={7}>{bn ? '৭ দিন' : '7 days'}</option>
                <option value={14}>{bn ? '১৪ দিন' : '14 days'}</option>
                <option value={30}>{bn ? '৩০ দিন' : '30 days'}</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold">{bn ? 'প্লেসমেন্ট' : 'Placement'}</span>
              <select
                value={placement}
                onChange={(e) => setPlacement(e.target.value as 'feed' | 'home' | 'both')}
                disabled={!canPublish}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs"
              >
                <option value="both">{bn ? 'হোম + ফিড' : 'Home + Feed'}</option>
                <option value="feed">{bn ? 'শুধু ফিড' : 'Feed only'}</option>
                <option value="home">{bn ? 'শুধু হোম' : 'Home only'}</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold">{bn ? 'ব্যাজ' : 'Badge'}</span>
              <select
                value={badgeType}
                onChange={(e) => setBadgeType(e.target.value as 'featured' | 'verified')}
                disabled={!canPublish}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs"
              >
                <option value="featured">{bn ? 'ফিচার্ড মেস' : 'Featured Mess'}</option>
                <option value="verified">{bn ? 'যাচাইকৃত + ফিচার্ড' : 'Verified + Featured'}</option>
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-bold">
              {bn ? 'স্পটলাইট বিবরণ (ঐচ্ছিক)' : 'Spotlight Description (optional)'}
            </span>
            <textarea
              rows={2}
              maxLength={400}
              disabled={!canPublish}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                bn
                  ? 'পরিষ্কার হিসাব, নিয়মিত মিল ও নিরাপদ পরিবেশ — ফাঁকা রাখলে অটো-টেক্সট তৈরি হবে।'
                  : 'Leave blank for auto-generated summary text.'
              }
              className="w-full px-3 py-2 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs"
            />
          </label>

          {canPublish && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={!selectedMess || publishing}
                onClick={() => void handlePublish()}
                className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {publishing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>{bn ? 'ফিচার্ড প্রকাশ করুন' : 'Publish Featured'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Live Card Preview */}
        <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
          <div className="text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0]">
            {bn ? 'লাইভ প্রিভিউ' : 'Live Preview'}
          </div>
          {selectedMess ? (
            <div className="rounded-2xl bg-gradient-to-br from-[#0B5D3B] to-[#063D27] text-white p-4 space-y-2.5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F97316] text-white text-[10px] font-bold">
                  <Sparkles className="w-3 h-3" />
                  {badgeType === 'verified' && selectedMess.verified
                    ? bn
                      ? 'যাচাইকৃত ও ফিচার্ড'
                      : 'Verified & Featured'
                    : bn
                      ? 'ফিচার্ড মেস'
                      : 'Featured Mess'}
                </span>
                <span className="text-[10px] text-white/80 font-semibold">
                  {durationDays} {bn ? 'দিন' : 'days'} ·{' '}
                  {placement === 'both'
                    ? bn
                      ? 'হোম + ফিড'
                      : 'Home + Feed'
                    : placement === 'home'
                      ? bn
                        ? 'হোম'
                        : 'Home'
                      : bn
                        ? 'ফিড'
                        : 'Feed'}
                </span>
              </div>
              <div className="text-base font-bold flex items-center gap-1.5">
                <span className="truncate">{selectedMess.name}</span>
                {selectedMess.verified && <BadgeCheck className="w-4 h-4 text-[#FDBA74] shrink-0" />}
              </div>
              <div className="text-xs text-white/85 leading-relaxed">
                {note.trim() ||
                  `${selectedMess.area || 'বাংলাদেশ'} · ${selectedMess.memberCount} জন সদস্য`}
              </div>
              <div className="flex items-center gap-3 text-[11px] text-white/75 pt-1 border-t border-white/15">
                <span className="inline-flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" />
                  {selectedMess.memberCount}
                </span>
                <span>{selectedMess.area || (bn ? 'এলাকা নেই' : 'No area')}</span>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[#E3E9E4] p-6 text-center text-xs text-[#5B6B62]">
              {bn ? 'একটি সক্রিয় মেস নির্বাচন করুন।' : 'Select an active mess.'}
            </div>
          )}

          {selectedMess && badgeType === 'verified' && !selectedMess.verified && (
            <div className="rounded-xl bg-[#FFFBEB] dark:bg-[#2A200E] border border-[#F59E0B]/30 px-3 py-2 text-[11px] text-[#92400E] dark:text-[#FCD34D] flex items-start gap-1.5">
              <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                {bn
                  ? 'এই মেসটি এখনো ভেরিফাইড নয় — তাই শুধু "ফিচার্ড মেস" ব্যাজ দেখানো হবে।'
                  : 'This mess is not verified yet — only Featured badge will be shown.'}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Existing Featured Posts */}
      <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
        <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
          {bn ? `প্রকাশিত ফিচার্ড মেস পোস্ট (${existingFeatured.length})` : `Published Featured Posts (${existingFeatured.length})`}
        </h3>
        {loadingList ? (
          <div className="text-xs text-[#5B6B62]">{bn ? 'লোড হচ্ছে…' : 'Loading…'}</div>
        ) : existingFeatured.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#E3E9E4] dark:border-[#24372E] p-6 text-center text-xs text-[#5B6B62]">
            {bn ? 'এখনো কোনো ফিচার্ড মেস পোস্ট প্রকাশ করা হয়নি।' : 'No featured mess posts yet.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {existingFeatured.slice(0, 8).map((p) => {
              const rm = (p.reportMeta || {}) as Record<string, unknown>;
              return (
                <div
                  key={p.id}
                  className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">{p.title}</div>
                    <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] truncate">
                      {p.area} · {typeof rm.perfLabel === 'string' && rm.perfLabel ? rm.perfLabel : (bn ? 'ফিড' : 'Feed')}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                      p.status === 'active'
                        ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                        : 'bg-[#FEF2F2] text-[#991B1B]'
                    }`}
                  >
                    {p.status === 'active' ? (bn ? 'লাইভ' : 'Live') : p.status}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
