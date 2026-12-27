import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  Monitor,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Tablet,
  Trash2,
} from 'lucide-react';
import { AdminTwoFactorSetupPanel } from './AdminTwoFactorGate';
import { DangerConfirmModal } from './DangerConfirmModal';
import { useAdminAuth } from '../../contexts/AdminAuthContext';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import {
  getAdminRoleLabel,
  normalizeAdminEmail,
  PLATFORM_ADMIN_ROLES,
  type PlatformAdminRole,
} from '../../lib/adminConfig';
import {
  getPlatformAuditActionLabel,
} from '../../lib/adminEngine';
import {
  ADMIN_PERMISSION_FEATURES,
  DEFAULT_PERMISSION_MATRIX,
  type AdminPermissionFeature,
  type PermissionMatrix,
} from '../../lib/adminSecurityEngine';
import {
  disableAdminTwoFactor,
  fetchAdminSessions,
  fetchPermissionMatrix,
  getLocalAdminSessionId,
  revokeAdminSessionDoc,
  revokeAllOtherAdminSessions,
  savePermissionMatrix,
  saveSecurityPolicy,
  subscribeAdminTwoFactorState,
  subscribeSecurityPolicy,
  type AdminSecurityPolicy,
  type AdminSessionDoc,
  type AdminTwoFactorState,
} from '../../lib/adminSecurityService';
import type { PlatformAuditItem } from '../../lib/adminService';
import { getSafeUiErrorMessage, mapAdminAuthError } from '../../lib/authErrors';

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

// ============================================================================
// 1. Permission Matrix Panel (Role × Feature Grid, Super Admin Editable)
// ============================================================================

export const PermissionMatrixPanel: React.FC<{
  actorEmail: string;
  isSuperAdmin: boolean;
  onSaved?: () => void;
}> = ({ actorEmail, isSuperAdmin, onSaved }) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();

  const [matrix, setMatrix] = useState<PermissionMatrix>(DEFAULT_PERMISSION_MATRIX);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [mobileRole, setMobileRole] = useState<PlatformAdminRole>('admin');

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetchPermissionMatrix()
      .then((m) => {
        if (active) {
          setMatrix(m);
          setDirty(false);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const toggleCell = (role: PlatformAdminRole, feature: AdminPermissionFeature) => {
    if (!isSuperAdmin || role === 'super_admin') return;
    // Security floor: never let non-super-admin edit staff or let Support do danger/settings writes
    if (feature === 'staff') return;
    if (role === 'support' && (feature === 'danger_actions' || feature === 'settings_edit')) return;

    setMatrix((prev) => ({
      ...prev,
      [role]: {
        ...prev[role],
        [feature]: !prev[role][feature],
      },
    }));
    setDirty(true);
  };

  const handleSave = async () => {
    if (!isSuperAdmin || saving) return;
    setSaving(true);
    try {
      await savePermissionMatrix({ matrix, actorEmail });
      setDirty(false);
      showToast(
        bn ? 'অনুমতি ম্যাট্রিক্স সংরক্ষিত হয়েছে ✓' : 'Permission matrix saved ✓',
        'success'
      );
      onSaved?.();
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'অনুমতি ম্যাট্রিক্স সংরক্ষণ করা যায়নি।' : 'Could not save permission matrix.',
          lang
        ),
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const isLockedCell = (role: PlatformAdminRole, feature: AdminPermissionFeature) => {
    if (role === 'super_admin') return true;
    if (feature === 'staff') return true;
    if (role === 'support' && (feature === 'danger_actions' || feature === 'settings_edit')) {
      return true;
    }
    return !isSuperAdmin;
  };

  return (
    <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center justify-center shrink-0 mt-0.5">
            <Lock className="w-4 h-4" />
          </span>
          <div>
            <h2 className="text-base font-extrabold text-[#14201A] dark:text-[#ECF3EE] font-bangla">
              {bn ? 'রোল × ফিচার অনুমতি ম্যাট্রিক্স' : 'Role × Feature Permission Matrix'}
            </h2>
            <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] mt-0.5">
              {bn
                ? 'সুপার অ্যাডমিন সর্বদা পূর্ণ অধিকার সংরক্ষণ করে। পরিবর্তন করলে সাথে সাথে মেনু ও ডিরেক্ট URL প্রবেশে কার্যকর হবে।'
                : 'Super Admin always retains full access. Changes apply immediately to navigation and direct URL access.'}
            </p>
          </div>
        </div>
        {isSuperAdmin && (
          <button
            type="button"
            disabled={!dirty || saving || loading}
            onClick={() => void handleSave()}
            className="min-h-[42px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-45"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{bn ? 'ম্যাট্রিক্স সংরক্ষণ করুন' : 'Save Matrix'}</span>
          </button>
        )}
      </div>

      {loading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-12 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {/* Mobile role switcher + card view */}
          <div className="md:hidden space-y-3">
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {PLATFORM_ADMIN_ROLES.map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => setMobileRole(role)}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer border ${
                    mobileRole === role
                      ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                      : 'bg-[#F7F8F5] dark:bg-[#0D1612] border-[#E3E9E4] dark:border-[#24372E] text-[#14201A] dark:text-[#ECF3EE]'
                  }`}
                >
                  {getAdminRoleLabel(role, lang)}
                </button>
              ))}
            </div>
            <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
              {ADMIN_PERMISSION_FEATURES.map((feat) => {
                const checked = Boolean(matrix[mobileRole]?.[feat.id]);
                const locked = isLockedCell(mobileRole, feat.id);
                return (
                  <div key={feat.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                        {bn ? feat.labelBn : feat.labelEn}
                      </div>
                      <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? feat.descBn : feat.descEn}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      disabled={locked}
                      onClick={() => toggleCell(mobileRole, feat.id)}
                      className={`min-h-[36px] min-w-[64px] px-3 rounded-xl text-xs font-bold border whitespace-nowrap ${
                        checked
                          ? 'bg-[#EAF4EE] dark:bg-[#1B2C24] border-[#0B5D3B]/35 text-[#0B5D3B] dark:text-[#6EE7B7]'
                          : 'bg-[#F7F8F5] dark:bg-[#0D1612] border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62] dark:text-[#98ABA0]'
                      } ${locked ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'}`}
                    >
                      {checked ? (bn ? 'চালু' : 'ON') : (bn ? 'বন্ধ' : 'OFF')}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Desktop wide table */}
          <div className="hidden md:block overflow-x-auto rounded-xl border border-[#E3E9E4] dark:border-[#24372E]">
            <table className="w-full text-sm">
              <thead className="bg-[#F7F8F5] dark:bg-[#0D1612] text-[#5B6B62] dark:text-[#98ABA0] sticky top-0">
                <tr>
                  <th className="text-left px-4 py-3 font-bold">
                    {bn ? 'ফিচার / অ্যাকশন' : 'Feature / Action'}
                  </th>
                  {PLATFORM_ADMIN_ROLES.map((role) => (
                    <th key={role} className="text-center px-3 py-3 font-bold whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-extrabold ${
                          role === 'super_admin'
                            ? 'bg-[#063D27] text-white'
                            : role === 'admin'
                              ? 'bg-[#0B5D3B]/15 text-[#0B5D3B] dark:text-[#6EE7B7]'
                              : role === 'moderator'
                                ? 'bg-[#FFF7ED] text-[#C2410C] dark:bg-[#2A1D12] dark:text-[#FDBA74]'
                                : 'bg-[#EAF4EE] text-[#063D27] dark:bg-[#1B2C24] dark:text-[#A7F3D0]'
                        }`}
                      >
                        {getAdminRoleLabel(role, lang)}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
                {ADMIN_PERMISSION_FEATURES.map((feat) => (
                  <tr key={feat.id} className="hover:bg-[#F7F8F5]/80 dark:hover:bg-white/[0.03] transition-colors">
                    <td className="px-4 py-3.5">
                      <div className="font-bold text-[#14201A] dark:text-[#ECF3EE] font-bangla">
                        {bn ? feat.labelBn : feat.labelEn}
                      </div>
                      <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? feat.descBn : feat.descEn}
                      </div>
                    </td>
                    {PLATFORM_ADMIN_ROLES.map((role) => {
                      const checked = Boolean(matrix[role]?.[feat.id]);
                      const locked = isLockedCell(role, feat.id);
                      return (
                        <td key={role} className="px-3 py-3 text-center">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={checked}
                            aria-label={`${getAdminRoleLabel(role, lang)} — ${bn ? feat.labelBn : feat.labelEn}`}
                            disabled={locked}
                            onClick={() => toggleCell(role, feat.id)}
                            className={`min-h-[34px] min-w-[74px] px-2.5 rounded-lg text-xs font-bold border transition-colors inline-flex items-center justify-center gap-1 ${
                              checked
                                ? 'bg-[#EAF4EE] dark:bg-[#1B2C24] border-[#0B5D3B]/35 text-[#0B5D3B] dark:text-[#6EE7B7]'
                                : 'bg-[#F7F8F5] dark:bg-[#0D1612] border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62] dark:text-[#98ABA0]'
                            } ${locked ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer hover:border-[#0B5D3B]'}`}
                          >
                            {checked ? (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            ) : locked ? (
                              <Lock className="w-3 h-3 shrink-0 opacity-70" />
                            ) : null}
                            <span>{checked ? (bn ? 'চালু' : 'ON') : (bn ? 'বন্ধ' : 'OFF')}</span>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
};

// ============================================================================
// 2. Two-Factor Authentication & Global Staff 2FA Policy Panel
// ============================================================================

export const AdminTwoFactorSettingsPanel: React.FC<{
  actorEmail: string;
  isSuperAdmin: boolean;
  onUpdated?: () => void;
}> = ({ actorEmail, isSuperAdmin, onUpdated }) => {
  const { hasPasswordProvider, hasGoogleProvider, reauthenticateAdminWithPassword, reauthenticateAdminWithGoogle } =
    useAdminAuth();
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();

  const [twoFA, setTwoFA] = useState<AdminTwoFactorState | null>(null);
  const [policy, setPolicy] = useState<AdminSecurityPolicy>({
    require2FAForAllStaff: false,
    updatedByEmail: null,
    updatedAtMs: null,
  });
  const [showSetup, setShowSetup] = useState(false);

  // Disable 2FA form state
  const [showDisable, setShowDisable] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [disableBusy, setDisableBusy] = useState(false);
  const [disableError, setDisableError] = useState<string | null>(null);

  // Require-2FA-for-all policy toggle confirm
  const [pendingPolicyNext, setPendingPolicyNext] = useState<boolean | null>(null);
  const [policyBusy, setPolicyBusy] = useState(false);

  useEffect(() => {
    const unsub2FA = subscribeAdminTwoFactorState(actorEmail, setTwoFA);
    const unsubPolicy = subscribeSecurityPolicy(setPolicy);
    return () => {
      unsub2FA();
      unsubPolicy();
    };
  }, [actorEmail]);

  const handleDisable2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (disableBusy) return;
    setDisableError(null);
    if (hasPasswordProvider && !disablePassword) {
      setDisableError(
        bn
          ? '2FA বন্ধ করতে আপনার বর্তমান পাসওয়ার্ড দিন।'
          : 'Enter your current password to disable 2FA.'
      );
      return;
    }
    if (!disableCode.trim()) {
      setDisableError(
        bn
          ? 'বর্তমান 2FA কোড অথবা একটি ব্যাকআপ কোড দিন।'
          : 'Enter a current 2FA code or backup code.'
      );
      return;
    }
    setDisableBusy(true);
    try {
      if (hasPasswordProvider) {
        await reauthenticateAdminWithPassword(disablePassword);
      } else if (hasGoogleProvider) {
        await reauthenticateAdminWithGoogle();
      }
      await disableAdminTwoFactor({
        email: actorEmail,
        currentCode: disableCode.trim(),
        actorEmail,
      });
      setShowDisable(false);
      setDisablePassword('');
      setDisableCode('');
      showToast(bn ? '2FA বন্ধ করা হয়েছে।' : '2FA disabled.', 'success');
      onUpdated?.();
    } catch (err) {
      const mapped = mapAdminAuthError(
        err,
        hasPasswordProvider ? 'password' : 'google',
        lang
      );
      const raw = err instanceof Error && !('code' in err) ? err.message : '';
      setDisableError(raw || mapped.message);
    } finally {
      setDisableBusy(false);
    }
  };

  const handleConfirmPolicy = async (reason: string) => {
    if (pendingPolicyNext === null || policyBusy) return;
    setPolicyBusy(true);
    try {
      await saveSecurityPolicy({
        require2FAForAllStaff: pendingPolicyNext,
        actorEmail,
        reason,
      });
      setPendingPolicyNext(null);
      showToast(
        pendingPolicyNext
          ? bn
            ? 'সকল স্টাফের জন্য 2FA বাধ্যতামূলক করা হয়েছে ✓'
            : '2FA is now required for all staff ✓'
          : bn
            ? '2FA বাধ্যতামূলক নীতি বন্ধ করা হয়েছে।'
            : 'Mandatory 2FA policy disabled.',
        'success'
      );
      onUpdated?.();
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'নীতি আপডেট করা যায়নি।' : 'Could not update policy.',
          lang
        ),
        'error'
      );
    } finally {
      setPolicyBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <span>{bn ? 'আপনার টু-ফ্যাক্টর অথেনটিকেশন (2FA)' : 'Your Two-Factor Authentication (2FA)'}</span>
            </h2>
            <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
              {bn
                ? 'অথেনটিকেটর অ্যাপ (Google Authenticator / Authy) ও ৮টি ওয়ান-টাইম ব্যাকআপ কোড (হ্যাশ আকারে সংরক্ষিত)।'
                : 'Authenticator app (Google Authenticator / Authy) plus 8 one-time backup codes (stored hashed).'}
            </p>
          </div>
          {twoFA && (
            <span
              className={`rounded-lg px-2.5 py-1 text-xs font-bold shrink-0 ${
                twoFA.enabled
                  ? 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]'
                  : 'bg-[#FFF7ED] dark:bg-[#2E1E12] text-[#C2410C] dark:text-[#FDBA74]'
              }`}
            >
              {twoFA.enabled ? (bn ? 'চালু আছে' : 'Enabled') : (bn ? 'বন্ধ' : 'Disabled')}
            </span>
          )}
        </div>

        {showSetup ? (
          <AdminTwoFactorSetupPanel
            email={actorEmail}
            onComplete={() => {
              setShowSetup(false);
              showToast(bn ? '2FA সফলভাবে চালু হয়েছে ✓' : '2FA enabled successfully ✓', 'success');
              onUpdated?.();
            }}
            onCancel={() => setShowSetup(false)}
          />
        ) : twoFA?.enabled ? (
          <div className="space-y-3">
            <div className="rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] border border-[#0B5D3B]/25 p-4 text-xs sm:text-sm space-y-1">
              <div className="flex items-center gap-2 font-bold text-[#063D27] dark:text-[#A7F3D0]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{bn ? 'আপনার অ্যাকাউন্ট 2FA দ্বারা সুরক্ষিত।' : 'Your account is protected with 2FA.'}</span>
              </div>
              <div className="text-[#14201A]/80 dark:text-[#98ABA0] tabular-nums">
                {bn
                  ? `অবশিষ্ট ব্যাকআপ কোড: ${twoFA.backupCodesRemaining}টি · চালু হয়েছে: ${formatMsDateTime(twoFA.enabledAtMs)}`
                  : `Remaining backup codes: ${twoFA.backupCodesRemaining} · Enabled: ${formatMsDateTime(twoFA.enabledAtMs)}`}
              </div>
            </div>

            {!showDisable ? (
              <button
                type="button"
                onClick={() => {
                  setShowDisable(true);
                  setDisableError(null);
                }}
                className="min-h-[42px] px-4 rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] hover:bg-[#FEE2E2] text-[#DC2626] dark:text-[#FCA5A5] text-xs sm:text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <ShieldOff className="w-4 h-4" />
                <span>{bn ? '2FA বন্ধ করুন' : 'Disable 2FA'}</span>
              </button>
            ) : (
              <form
                onSubmit={handleDisable2FA}
                className="rounded-xl bg-[#FEF2F2]/60 dark:bg-[#311618] border border-[#DC2626]/25 p-4 space-y-3"
              >
                <div className="text-xs font-bold text-[#991B1B] dark:text-[#FCA5A5]">
                  {bn
                    ? '2FA বন্ধ করতে বর্তমান পাসওয়ার্ড এবং বর্তমান 2FA / ব্যাকআপ কোড যাচাই আবশ্যক।'
                    : 'Password and a current 2FA or backup code are required to disable 2FA.'}
                </div>
                {disableError && (
                  <div className="rounded-lg bg-white dark:bg-[#0D1612] border border-[#DC2626]/30 p-2.5 text-xs font-semibold text-[#DC2626]">
                    {disableError}
                  </div>
                )}
                {hasPasswordProvider && (
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={disablePassword}
                    onChange={(e) => setDisablePassword(e.target.value)}
                    placeholder={bn ? 'বর্তমান পাসওয়ার্ড' : 'Current password'}
                    className="w-full min-h-[42px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm"
                  />
                )}
                <input
                  type="text"
                  value={disableCode}
                  onChange={(e) => setDisableCode(e.target.value.toUpperCase())}
                  placeholder={bn ? '৬ অঙ্কের কোড বা ব্যাকআপ কোড' : '6-digit code or backup code'}
                  className="w-full min-h-[42px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-mono"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={disableBusy}
                    className="flex-1 min-h-[42px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {disableBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{bn ? 'যাচাই করে বন্ধ করুন' : 'Verify & Disable'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={disableBusy}
                    onClick={() => setShowDisable(false)}
                    className="min-h-[42px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-white dark:bg-[#13201A] text-xs font-semibold cursor-pointer"
                  >
                    {bn ? 'বাতিল' : 'Cancel'}
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowSetup(true)}
            className="min-h-[44px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{bn ? 'এখনই 2FA চালু করুন' : 'Enable 2FA Now'}</span>
          </button>
        )}
      </section>

      <section className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-4">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="w-5 h-5 text-[#F97316] shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {bn ? 'সকল স্টাফের জন্য 2FA নীতি' : 'Global Staff 2FA Policy'}
            </h2>
            <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] mt-1 leading-relaxed">
              {bn
                ? 'চালু করলে যেসব স্টাফের 2FA চালু নেই, তারা ড্যাশবোর্ডে ঢোকার আগেই বাধ্যতামূলক সেটআপ স্ক্রিন দেখতে পাবেন।'
                : 'When enabled, staff without 2FA must complete mandatory setup before accessing the admin dashboard.'}
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {bn ? '2FA বাধ্যতামূলক' : 'Require 2FA'}
            </div>
            <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
              {policy.require2FAForAllStaff
                ? bn
                  ? 'সকল স্টাফের জন্য চালু'
                  : 'Enforced for all staff'
                : bn
                  ? 'ঐচ্ছিক (বর্তমানে বন্ধ)'
                  : 'Optional (currently OFF)'}
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={policy.require2FAForAllStaff}
            disabled={!isSuperAdmin || policyBusy}
            onClick={() => setPendingPolicyNext(!policy.require2FAForAllStaff)}
            className={`min-h-[40px] px-4 rounded-xl text-xs font-bold border whitespace-nowrap ${
              policy.require2FAForAllStaff
                ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62] dark:text-[#98ABA0]'
            } ${!isSuperAdmin ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
          >
            {policy.require2FAForAllStaff ? (bn ? 'চালু' : 'ON') : (bn ? 'বন্ধ' : 'OFF')}
          </button>
        </div>
      </section>

      <DangerConfirmModal
        open={pendingPolicyNext !== null}
        title={
          pendingPolicyNext
            ? bn
              ? 'সকল স্টাফের জন্য 2FA বাধ্যতামূলক করবেন?'
              : 'Require 2FA for all staff?'
            : bn
              ? '2FA বাধ্যতামূলক নীতি বন্ধ করবেন?'
              : 'Disable mandatory 2FA policy?'
        }
        description={
          pendingPolicyNext
            ? bn
              ? 'আপনার নিজের 2FA চালু না থাকলে আপনাকেও সাথে সাথে সেটআপ করতে হবে।'
              : 'If your own account does not have 2FA enabled, you will also be gated to set it up immediately.'
            : bn
              ? 'স্টাফদের জন্য 2FA ঐচ্ছিক হয়ে যাবে।'
              : '2FA will become optional for staff.'
        }
        confirmWord={pendingPolicyNext ? 'REQUIRE' : 'OPTIONAL'}
        tone="warning"
        requireReason
        busy={policyBusy}
        onCancel={() => setPendingPolicyNext(null)}
        onConfirm={(r) => handleConfirmPolicy(r)}
      />
    </div>
  );
};

// ============================================================================
// 3. Sessions & Login Log Panel (Device/Browser/Last Active/Honest IP + Live Revoke)
// ============================================================================

export const AdminSessionsAndLoginPanel: React.FC<{
  actorUid?: string | null;
  actorEmail: string;
  auditLogs: PlatformAuditItem[];
  onUpdated?: () => void;
}> = ({ actorUid, actorEmail, auditLogs, onUpdated }) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();

  const [sessions, setSessions] = useState<AdminSessionDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [bulkRevoking, setBulkRevoking] = useState(false);

  const currentSid = getLocalAdminSessionId(actorUid);

  const loadSessions = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchAdminSessions(50);
      setSessions(list);
    } catch (err) {
      setError(
        getSafeUiErrorMessage(
          err,
          bn ? 'সেশন তালিকা লোড করা যায়নি।' : 'Could not load sessions.',
          lang
        )
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSessions();
  }, []);

  const handleRevokeOne = async (s: AdminSessionDoc) => {
    if (revokingId) return;
    setRevokingId(s.sessionId);
    try {
      await revokeAdminSessionDoc({
        sessionId: s.sessionId,
        targetEmail: s.email,
        actorEmail,
      });
      showToast(
        bn
          ? 'সেশন বাতিল করা হয়েছে — ওই ডিভাইস স্বয়ংক্রিয়ভাবে লগআউট হবে।'
          : 'Session revoked — that device will be signed out automatically.',
        'success'
      );
      await loadSessions();
      onUpdated?.();
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'সেশন বাতিল করা যায়নি।' : 'Could not revoke session.',
          lang
        ),
        'error'
      );
    } finally {
      setRevokingId(null);
    }
  };

  const handleRevokeAllOthers = async () => {
    if (bulkRevoking) return;
    setBulkRevoking(true);
    try {
      const count = await revokeAllOtherAdminSessions({
        email: actorEmail,
        keepSessionId: currentSid,
        actorEmail,
      });
      showToast(
        count > 0
          ? bn
            ? `অন্যান্য ${count}টি সেশন বাতিল করা হয়েছে ✓`
            : `Revoked ${count} other session(s) ✓`
          : bn
            ? 'বাতিল করার মতো অন্য কোনো সক্রিয় সেশন নেই।'
            : 'No other active sessions to revoke.',
        'success'
      );
      await loadSessions();
      onUpdated?.();
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'সেশনগুলো বাতিল করা যায়নি।' : 'Could not revoke other sessions.',
          lang
        ),
        'error'
      );
    } finally {
      setBulkRevoking(false);
    }
  };

  const loginLogs = useMemo(
    () =>
      auditLogs.filter(
        (l) =>
          l.targetType === 'auth' &&
          (l.action === 'login_success' ||
            l.action === 'login_denied' ||
            l.action === 'logout' ||
            l.action === '2fa_backup_used')
      ),
    [auditLogs]
  );

  const DeviceIcon = (device: string) => {
    if (device === 'Mobile') return Smartphone;
    if (device === 'Tablet') return Tablet;
    if (device === 'Desktop') return Monitor;
    return Laptop;
  };

  const normalizedActor = normalizeAdminEmail(actorEmail);

  return (
    <div className="space-y-5">
      <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {bn ? 'সক্রিয় ও সাম্প্রতিক স্টাফ সেশন' : 'Active & Recent Staff Sessions'}
            </h2>
            <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
              {bn
                ? 'কোনো সেশন বাতিল করলে সেই ডিভাইস রিয়েল-টাইমে লগআউট হয়ে যাবে।'
                : 'Revoking a session immediately signs that device out in real time.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={bulkRevoking || loading}
              onClick={() => void handleRevokeAllOthers()}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] hover:bg-[#FEE2E2] text-[#DC2626] dark:text-[#FCA5A5] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {bulkRevoking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              <span>{bn ? 'অন্য সব সেশন বাতিল' : 'Revoke All Others'}</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadSessions()}
              className="min-h-[40px] px-3 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] bg-[#F7F8F5] dark:bg-[#0D1612] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="space-y-2.5">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-16 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] animate-pulse" />
            ))}
          </div>
        ) : sessions.length === 0 ? (
          <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0] py-4">
            {bn ? 'এখনো কোনো রেকর্ডকৃত সেশন নেই।' : 'No recorded sessions yet.'}
          </p>
        ) : (
          <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
            {sessions.map((s) => {
              const Icon = DeviceIcon(s.device);
              const isCurrent = Boolean(currentSid && s.sessionId === currentSid);
              return (
                <div
                  key={s.sessionId}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] text-[#0B5D3B] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5" />
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] break-all">
                          {s.browser} · {s.os} ({s.device})
                        </span>
                        {isCurrent && (
                          <span className="rounded-md bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] px-2 py-0.5 text-[11px] font-bold">
                            {bn ? 'বর্তমান ডিভাইস' : 'This device'}
                          </span>
                        )}
                        {s.revoked && (
                          <span className="rounded-md bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5] px-2 py-0.5 text-[11px] font-bold">
                            {bn ? 'বাতিলকৃত' : 'Revoked'}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                        {s.email === normalizedActor ? (bn ? 'আপনি' : 'You') : s.email} ({getAdminRoleLabel(s.role, lang)}) ·{' '}
                        {bn ? 'শেষ সক্রিয়:' : 'Last active:'} {formatMsDateTime(s.lastActiveAtMs)} ·{' '}
                        IP: {s.ipHint ?? (bn ? 'তথ্য নেই' : 'Not available')}
                      </div>
                    </div>
                  </div>
                  {!s.revoked && !isCurrent && (
                    <button
                      type="button"
                      disabled={revokingId === s.sessionId}
                      onClick={() => void handleRevokeOne(s)}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] hover:bg-[#FEE2E2] text-[#DC2626] dark:text-[#FCA5A5] text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {revokingId === s.sessionId ? (bn ? 'বাতিল হচ্ছে...' : 'Revoking...') : (bn ? 'বাতিল করুন' : 'Revoke')}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
        <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
          {bn ? 'লগইন লগ (সফল ও ব্যর্থ)' : 'Login Log (Success & Failed)'}
        </h2>
        {loginLogs.length === 0 ? (
          <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0] py-4">
            {bn ? 'কোনো লগইন লগ পাওয়া যায়নি।' : 'No login log entries yet.'}
          </p>
        ) : (
          <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
            {loginLogs.slice(0, 40).map((entry) => {
              const failed = entry.action === 'login_denied';
              return (
                <div
                  key={entry.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                          failed
                            ? 'bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626] dark:text-[#FCA5A5]'
                            : 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]'
                        }`}
                      >
                        {getPlatformAuditActionLabel(entry.action, lang)}
                      </span>
                      <span className="font-semibold text-[#14201A] dark:text-[#ECF3EE] break-all">
                        {entry.actorEmail}
                      </span>
                    </div>
                    <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                      {entry.details || entry.reason || '—'}
                    </div>
                  </div>
                  <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0] tabular-nums shrink-0">
                    {formatMsDateTime(entry.atMs)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
