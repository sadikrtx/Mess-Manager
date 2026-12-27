import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowUpCircle,
  CheckCircle2,
  Globe,
  Languages,
  Loader2,
  Mail,
  MessageCircle,
  Save,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';
import { BrandLogoSlotCard } from './BrandLogoSlotCard';
import { DangerConfirmModal } from './DangerConfirmModal';
import type { AdminTabId } from './AdminLayout';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import type { PlatformAdminRole } from '../../lib/adminConfig';
import { BRAND_NAME_BN, BRAND_NAME_EN } from '../../lib/brand';
import { getSafeUiErrorMessage } from '../../lib/authErrors';
import type { SystemConfigDoc } from '../../lib/systemHealthEngine';
import {
  fetchSystemConfigAdmin,
  saveSystemConfigAdmin,
} from '../../lib/systemHealthService';

const SUPPORT_SETTINGS_STORAGE_KEY = 'mf_platform_settings_local_v1';

interface LocalPlatformSettings {
  appNameBn: string;
  appNameEn: string;
  supportWhatsapp: string;
  supportEmail: string;
  defaultLang: 'bn' | 'en';
}

const DEFAULT_LOCAL_SETTINGS: LocalPlatformSettings = {
  appNameBn: BRAND_NAME_BN,
  appNameEn: BRAND_NAME_EN,
  supportWhatsapp: '',
  supportEmail: '',
  defaultLang: 'bn',
};

function readLocalSettings(): LocalPlatformSettings {
  try {
    const raw = window.localStorage.getItem(SUPPORT_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_LOCAL_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<LocalPlatformSettings>;
    return {
      appNameBn: typeof parsed.appNameBn === 'string' && parsed.appNameBn.trim() ? parsed.appNameBn.trim() : BRAND_NAME_BN,
      appNameEn: typeof parsed.appNameEn === 'string' && parsed.appNameEn.trim() ? parsed.appNameEn.trim() : BRAND_NAME_EN,
      supportWhatsapp: typeof parsed.supportWhatsapp === 'string' ? parsed.supportWhatsapp.trim() : '',
      supportEmail: typeof parsed.supportEmail === 'string' ? parsed.supportEmail.trim() : '',
      defaultLang: parsed.defaultLang === 'en' ? 'en' : 'bn',
    };
  } catch {
    return DEFAULT_LOCAL_SETTINGS;
  }
}

interface AdminSettingsPanelProps {
  actorEmail: string;
  adminRole: PlatformAdminRole;
  onNavigateTab: (tab: AdminTabId) => void;
  canManageStaff: boolean;
  canEditAppUpdate: boolean;
}

export const AdminSettingsPanel: React.FC<AdminSettingsPanelProps> = ({
  actorEmail,
  adminRole,
  onNavigateTab,
  canManageStaff,
  canEditAppUpdate,
}) => {
  const { lang, setLanguage } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();
  const isSuper = adminRole === 'super_admin';

  // Local branding & support settings
  const [localCfg, setLocalCfg] = useState<LocalPlatformSettings>(DEFAULT_LOCAL_SETTINGS);
  const [savingLocal, setSavingLocal] = useState(false);

  // Live Firestore maintenance mode banner
  const [sysConfig, setSysConfig] = useState<SystemConfigDoc | null>(null);
  const [maintDraftMsg, setMaintDraftMsg] = useState('');
  const [maintLoading, setMaintLoading] = useState(true);
  const [maintBusy, setMaintBusy] = useState(false);
  const [pendingMaintConfirm, setPendingMaintConfirm] = useState<boolean | null>(null);

  useEffect(() => {
    setLocalCfg(readLocalSettings());
  }, []);

  useEffect(() => {
    let active = true;
    setMaintLoading(true);
    void fetchSystemConfigAdmin()
      .then((cfg) => {
        if (!active) return;
        setSysConfig(cfg);
        setMaintDraftMsg(cfg.maintenanceMessage);
      })
      .catch(() => {
        // non-fatal
      })
      .finally(() => {
        if (active) setMaintLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSaveLocalSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuper || savingLocal) return;
    const cleanEmail = localCfg.supportEmail.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      showToast(
        bn ? 'সঠিক সাপোর্ট ইমেইল ঠিকানা লিখুন।' : 'Enter a valid support email address.',
        'error'
      );
      return;
    }
    const cleanWa = localCfg.supportWhatsapp.replace(/[^\d+]/g, '');
    if (cleanWa && cleanWa.replace(/\D/g, '').length < 10) {
      showToast(
        bn ? 'সঠিক WhatsApp নম্বর লিখুন (যেমন: 8801XXXXXXXXX)।' : 'Enter a valid WhatsApp number.',
        'error'
      );
      return;
    }
    setSavingLocal(true);
    try {
      const next: LocalPlatformSettings = {
        appNameBn: localCfg.appNameBn.trim() || BRAND_NAME_BN,
        appNameEn: localCfg.appNameEn.trim() || BRAND_NAME_EN,
        supportWhatsapp: cleanWa,
        supportEmail: cleanEmail,
        defaultLang: localCfg.defaultLang,
      };
      window.localStorage.setItem(SUPPORT_SETTINGS_STORAGE_KEY, JSON.stringify(next));
      setLocalCfg(next);
      if (next.defaultLang !== lang) {
        await setLanguage(next.defaultLang);
      }
      showToast(
        bn ? 'অ্যাপ ও সাপোর্ট সেটিংস সংরক্ষণ করা হয়েছে।' : 'App & support settings saved.',
        'success'
      );
    } catch {
      showToast(bn ? 'সংরক্ষণ করা যায়নি।' : 'Could not save settings.', 'error');
    } finally {
      setSavingLocal(false);
    }
  };

  const handleConfirmMaintenance = async (reason?: string) => {
    if (pendingMaintConfirm === null || !sysConfig || maintBusy) return;
    setMaintBusy(true);
    try {
      const saved = await saveSystemConfigAdmin({
        maintenanceMode: pendingMaintConfirm,
        maintenanceMessage: maintDraftMsg,
        flags: sysConfig.flags,
        actorEmail,
        reason: reason?.trim() || `Maintenance mode -> ${pendingMaintConfirm ? 'ON' : 'OFF'}`,
      });
      setSysConfig(saved);
      setMaintDraftMsg(saved.maintenanceMessage);
      setPendingMaintConfirm(null);
      showToast(
        pendingMaintConfirm
          ? bn
            ? 'মেইনটেন্যান্স ব্যানার চালু হয়েছে।'
            : 'Maintenance banner enabled.'
          : bn
            ? 'মেইনটেন্যান্স ব্যানার বন্ধ হয়েছে।'
            : 'Maintenance banner disabled.',
        'success'
      );
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'মেইনটেন্যান্স মোড আপডেট করা যায়নি।' : 'Could not update maintenance mode.'
        ),
        'error'
      );
    } finally {
      setMaintBusy(false);
    }
  };

  const quickLinks: Array<{
    tab: AdminTabId;
    title: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
    visible: boolean;
  }> = [
    {
      tab: 'feature-flags',
      title: bn ? 'ফিচার ফ্ল্যাগ' : 'Feature Flags',
      desc: bn ? 'ফিড, প্রোমো, ব্রডকাস্ট, নিবন্ধন চালু/বন্ধ' : 'Toggle feed, promo, broadcast, registration',
      icon: SlidersHorizontal,
      visible: true,
    },
    {
      tab: 'growth',
      title: bn ? 'SEO ও মেটা' : 'SEO & Meta',
      desc: bn ? 'টাইটেল, OG ছবি, সাইটম্যাপ ও চেকলিস্ট' : 'Title, OG image, sitemap & checklist',
      icon: Globe,
      visible: true,
    },
    {
      tab: 'staff',
      title: bn ? 'স্টাফ ও 2FA' : 'Staff, Roles & 2FA',
      desc: bn ? 'রোল, পারমিশন ম্যাট্রিক্স ও সেশন নিরাপত্তা' : 'Roles, permission matrix & 2FA policy',
      icon: ShieldCheck,
      visible: canManageStaff,
    },
    {
      tab: 'app-update',
      title: bn ? 'অ্যাপ আপডেট' : 'App Update',
      desc: bn ? 'ভার্সন, চেঞ্জলগ ও ফোর্স আপডেট' : 'Version, changelog & force update',
      icon: ArrowUpCircle,
      visible: canEditAppUpdate,
    },
    {
      tab: 'backup',
      title: bn ? 'ব্যাকআপ' : 'Backup & Restore',
      desc: bn ? 'মাস্কড JSON এক্সপোর্ট ও রিস্টোর প্রিভিউ' : 'Masked JSON export & restore preview',
      icon: Settings,
      visible: true,
    },
  ];

  const waDigits = localCfg.supportWhatsapp.replace(/\D/g, '');

  return (
    <div className="space-y-5">
      <section className="rounded-3xl bg-gradient-to-br from-[#0B5D3B] via-[#094F32] to-[#063D27] text-white shadow-soft p-5 relative overflow-hidden">
        <div className="pointer-events-none absolute -right-10 -top-12 w-44 h-44 rounded-full bg-white/[0.06]" />
        <div className="pointer-events-none absolute right-24 -bottom-16 w-40 h-40 rounded-full bg-[#F97316]/[0.14]" />
        <div className="relative flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-white/15 border border-white/15 inline-flex items-center justify-center shrink-0 mt-0.5">
              <Settings className="w-5 h-5 text-[#FDBA74]" />
            </span>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight font-bangla">
                {bn ? 'প্ল্যাটফর্ম সেটিংস' : 'Platform Settings'}
              </h1>
              <p className="text-xs text-emerald-100/85 mt-0.5 font-bangla">
                {bn
                  ? 'অ্যাপ নাম, লোগো, সাপোর্ট যোগাযোগ, মেইনটেন্যান্স ব্যানার ও ডিফল্ট ভাষা (বাংলা)'
                  : 'App name, logo upload, support WhatsApp/email, maintenance banner & default language'}
              </p>
            </div>
          </div>
          <span className="self-start sm:self-center px-3 py-1.5 rounded-xl bg-white/15 border border-white/15 text-xs font-bold text-emerald-100 shrink-0">
            {bn ? 'ডিফল্ট ভাষা: বাংলা' : 'Default: Bangla'}
          </span>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: App Identity, Support Contacts & Default Language */}
        <form
          onSubmit={(e) => void handleSaveLocalSettings(e)}
          className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-base font-extrabold text-[#14201A] dark:text-[#ECF3EE] font-bangla">
              {bn ? 'অ্যাপ পরিচয় ও সাপোর্ট যোগাযোগ' : 'App Identity & Support'}
            </h2>
            <span className="px-2.5 py-0.5 rounded-lg bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] text-[11px] font-bold">
              {bn ? 'লোকাল প্রিভিউ কনফিগ' : 'Local Preview Config'}
            </span>
          </div>

          <div className="rounded-2xl bg-[#F7F8F5]/80 dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] font-bangla">
              <span className="w-6 h-6 rounded-lg bg-[#0B5D3B] text-white inline-flex items-center justify-center text-[11px]">
                {bn ? '১' : '1'}
              </span>
              <span>{bn ? 'অ্যাপের নাম ও ব্র্যান্ডিং' : 'App Name & Branding'}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-bold">{bn ? 'অ্যাপের নাম (বাংলা)' : 'App Name (Bangla)'}</span>
              <input
                type="text"
                maxLength={60}
                disabled={!isSuper}
                value={localCfg.appNameBn}
                onChange={(e) => setLocalCfg((p) => ({ ...p, appNameBn: e.target.value }))}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] text-sm"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold">{bn ? 'অ্যাপের নাম (English)' : 'App Name (English)'}</span>
              <input
                type="text"
                maxLength={60}
                disabled={!isSuper}
                value={localCfg.appNameEn}
                onChange={(e) => setLocalCfg((p) => ({ ...p, appNameEn: e.target.value }))}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] text-sm"
              />
            </label>
          </div>
          </div>

          <div className="rounded-2xl bg-[#F7F8F5]/80 dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] font-bangla">
              <span className="w-6 h-6 rounded-lg bg-[#F97316] text-white inline-flex items-center justify-center text-[11px]">
                {bn ? '২' : '2'}
              </span>
              <span>{bn ? 'সাপোর্ট যোগাযোগ' : 'Support Contacts'}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-bold inline-flex items-center gap-1.5">
                <MessageCircle className="w-3.5 h-3.5 text-[#0B5D3B]" />
                <span>{bn ? 'সাপোর্ট WhatsApp নম্বর' : 'Support WhatsApp'}</span>
              </span>
              <input
                type="tel"
                disabled={!isSuper}
                placeholder="8801XXXXXXXXX"
                value={localCfg.supportWhatsapp}
                onChange={(e) => setLocalCfg((p) => ({ ...p, supportWhatsapp: e.target.value }))}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] text-sm font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold inline-flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-[#F97316]" />
                <span>{bn ? 'সাপোর্ট ইমেইল' : 'Support Email'}</span>
              </span>
              <input
                type="email"
                disabled={!isSuper}
                placeholder="support@messfamily.web.app"
                value={localCfg.supportEmail}
                onChange={(e) => setLocalCfg((p) => ({ ...p, supportEmail: e.target.value }))}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] text-sm"
              />
            </label>
          </div>
          </div>

          {/* Default Language Switch */}
          <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3.5 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5">
              <Languages className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
              <div>
                <div className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                  {bn ? 'ডিফল্ট ভাষা' : 'Default Language'}
                </div>
                <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                  {bn ? 'মেস ফ্যামিলিতে বাংলা ডিফল্ট ভাষা হিসেবে সুপারিশকৃত' : 'Bangla is the recommended default language'}
                </div>
              </div>
            </div>
            <div className="inline-flex rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] p-1">
              <button
                type="button"
                onClick={() => {
                  setLocalCfg((p) => ({ ...p, defaultLang: 'bn' }));
                  void setLanguage('bn');
                }}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                  localCfg.defaultLang === 'bn' ? 'bg-[#0B5D3B] text-white' : 'text-[#5B6B62]'
                }`}
              >
                বাংলা
              </button>
              <button
                type="button"
                onClick={() => {
                  setLocalCfg((p) => ({ ...p, defaultLang: 'en' }));
                  void setLanguage('en');
                }}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                  localCfg.defaultLang === 'en' ? 'bg-[#0B5D3B] text-white' : 'text-[#5B6B62]'
                }`}
              >
                English
              </button>
            </div>
          </div>

          {(waDigits.length >= 10 || localCfg.supportEmail.trim()) && (
            <div className="flex flex-wrap gap-2 text-xs">
              {waDigits.length >= 10 && (
                <a
                  href={`https://wa.me/${waDigits}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-[#EAF4EE] text-[#0B5D3B] font-semibold inline-flex items-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp টেস্ট</span>
                </a>
              )}
              {localCfg.supportEmail.trim() && (
                <a
                  href={`mailto:${localCfg.supportEmail.trim()}`}
                  className="px-3 py-1.5 rounded-lg bg-[#FFF7ED] text-[#C2410C] font-semibold inline-flex items-center gap-1.5"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{localCfg.supportEmail.trim()}</span>
                </a>
              )}
            </div>
          )}

          {isSuper && (
            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={savingLocal}
                className="min-h-[42px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {savingLocal ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>{bn ? 'সেটিংস সংরক্ষণ করুন' : 'Save Settings'}</span>
              </button>
            </div>
          )}
        </form>

        {/* Right: Brand Logo Slot + Live Maintenance Banner Control */}
        <div className="lg:col-span-5 space-y-5">
          <BrandLogoSlotCard bn={bn} canEdit={isSuper} />

          <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-[#F97316]" />
                  <span>{bn ? 'মেইনটেন্যান্স ব্যানার (লাইভ)' : 'Maintenance Banner (Live)'}</span>
                </h3>
                <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] mt-0.5">
                  {bn
                    ? 'চালু করলে সাধারণ ইউজারদের জন্য ব্যানার ও write-lock সক্রিয় হবে।'
                    : 'Displays a live banner and pauses non-admin writes immediately.'}
                </p>
              </div>
              {sysConfig && (
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                    sysConfig.maintenanceMode
                      ? 'bg-[#FFF7ED] text-[#C2410C]'
                      : 'bg-[#EAF4EE] text-[#0B5D3B]'
                  }`}
                >
                  {sysConfig.maintenanceMode ? 'ACTIVE' : 'OFF'}
                </span>
              )}
            </div>

            {maintLoading ? (
              <div className="h-20 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] animate-pulse" />
            ) : (
              <>
                <textarea
                  rows={2}
                  maxLength={300}
                  disabled={!isSuper}
                  value={maintDraftMsg}
                  onChange={(e) => setMaintDraftMsg(e.target.value)}
                  placeholder={
                    bn
                      ? 'যেমন: সার্ভার আপগ্রেড চলছে, ১৫ মিনিট পর চেষ্টা করুন।'
                      : 'e.g. Scheduled upgrade in progress — back soon.'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs"
                />
                {sysConfig && (
                  <button
                    type="button"
                    disabled={!isSuper || maintBusy}
                    onClick={() => setPendingMaintConfirm(!sysConfig.maintenanceMode)}
                    className={`w-full min-h-[42px] px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${
                      sysConfig.maintenanceMode
                        ? 'bg-[#0B5D3B] hover:bg-[#063D27] text-white'
                        : 'bg-[#F97316] hover:bg-[#EA580C] text-white'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {sysConfig.maintenanceMode
                        ? bn
                          ? 'মেইনটেন্যান্স বন্ধ করুন'
                          : 'Disable Maintenance'
                        : bn
                          ? 'মেইনটেন্যান্স চালু করুন'
                          : 'Enable Maintenance'}
                    </span>
                  </button>
                )}
              </>
            )}
          </section>
        </div>
      </div>

      {/* Quick Navigation Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {quickLinks
          .filter((item) => item.visible)
          .map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.tab}
                type="button"
                onClick={() => onNavigateTab(item.tab)}
                className="group text-left p-4 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] hover:border-[#0B5D3B] transition-all space-y-2 cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <div className="w-9 h-9 rounded-xl bg-[#0B5D3B]/10 text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center">
                    <Icon className="w-4 h-4" />
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#5B6B62] group-hover:text-[#F97316] transition-colors" />
                </div>
                <div>
                  <div className="text-xs font-bold text-[#14201A] dark:text-[#ECF3EE]">
                    {item.title}
                  </div>
                  <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] leading-snug mt-0.5">
                    {item.desc}
                  </div>
                </div>
              </button>
            );
          })}
      </div>

      <DangerConfirmModal
        open={pendingMaintConfirm !== null}
        title={
          pendingMaintConfirm
            ? bn
              ? 'মেইনটেন্যান্স মোড চালু করবেন?'
              : 'Enable Maintenance Mode?'
            : bn
              ? 'মেইনটেন্যান্স মোড বন্ধ করবেন?'
              : 'Disable Maintenance Mode?'
        }
        description={
          pendingMaintConfirm
            ? bn
              ? 'সব ইউজার পেজে সতর্কবার্তা ব্যানার দেখাবে এবং সাধারণ ইউজারদের লেখা (write) বন্ধ থাকবে। কাজটি অডিট লগে সংরক্ষিত হবে।'
              : 'Shows maintenance banner on all user pages and pauses non-admin writes. Audited.'
            : bn
              ? 'সাধারণ ইউজারদের জন্য অ্যাপ পুনরায় চালু হবে।'
              : 'Resumes normal access for all users.'
        }
        confirmWord={pendingMaintConfirm ? 'MAINTENANCE' : 'RESUME'}
        tone={pendingMaintConfirm ? 'warning' : 'danger'}
        requireReason
        busy={maintBusy}
        confirmLabel={bn ? 'নিশ্চিত করুন' : 'Confirm'}
        onCancel={() => setPendingMaintConfirm(null)}
        onConfirm={(reasonText) => handleConfirmMaintenance(reasonText)}
      />
    </div>
  );
};
