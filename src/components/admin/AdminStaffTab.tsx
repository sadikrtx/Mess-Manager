import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Check,
  Copy,
  Download,
  FileClock,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { AdminAccountModal } from './AdminAccountModal';
import { DangerConfirmModal } from './DangerConfirmModal';
import {
  AdminSessionsAndLoginPanel,
  AdminTwoFactorSettingsPanel,
  PermissionMatrixPanel,
} from './AdminSecurityPanels';
import { useAdminAuth } from '../../contexts/AdminAuthContext';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import {
  getAdminRoleLabel,
  isGmailAddress,
  normalizeAdminEmail,
  type PlatformStaffRole,
} from '../../lib/adminConfig';
import {
  getPlatformAuditActionLabel,
  type PlatformAuditTargetType,
} from '../../lib/adminEngine';
import {
  assertCanModifyStaffRole,
  assertCanRemoveOrSuspendStaff,
} from '../../lib/adminSecurityEngine';
import { changePlatformStaffRole } from '../../lib/adminSecurityService';
import {
  addPlatformStaff,
  cancelSuperAdminTransfer,
  fetchPlatformAuditLogs,
  fetchPlatformStaff,
  fetchSuperAdminConfig,
  initiateSuperAdminTransfer,
  removePlatformStaff,
  togglePlatformStaffActive,
  type PlatformAuditItem,
  type PlatformStaffMember,
  type SuperAdminConfigState,
} from '../../lib/adminService';
import { getSafeUiErrorMessage, mapAdminAuthError } from '../../lib/authErrors';
import { buildAuditCsv } from '../../lib/systemHealthEngine';

interface AdminStaffTabProps {
  actorUid?: string | null;
  actorEmail: string;
}

type StaffSubTab = 'staff' | 'matrix' | '2fa' | 'sessions' | 'audit';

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

export const AdminStaffTab: React.FC<AdminStaffTabProps> = ({
  actorUid,
  actorEmail,
}) => {
  const {
    hasGoogleProvider,
    hasPasswordProvider,
    reauthenticateAdminWithGoogle,
    reauthenticateAdminWithPassword,
  } = useAdminAuth();
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();

  const [subTab, setSubTab] = useState<StaffSubTab>('staff');
  const [accountModalOpen, setAccountModalOpen] = useState(false);

  // Super Admin config & verified transfer state
  const [supConfig, setSupConfig] = useState<SuperAdminConfigState | null>(null);
  const [transferTargetEmail, setTransferTargetEmail] = useState('');
  const [transferPassword, setTransferPassword] = useState('');
  const [transferPassUnlocked, setTransferPassUnlocked] = useState(false);
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [issuedCodeInfo, setIssuedCodeInfo] = useState<{
    code: string;
    targetEmail: string;
    expiresAtMs: number;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const [staff, setStaff] = useState<PlatformStaffMember[]>([]);
  const [staffLoading, setStaffLoading] = useState(true);
  const [staffError, setStaffError] = useState<string | null>(null);

  // Add staff form
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<PlatformStaffRole>('support');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Governed staff mutations (confirm + reason -> audit)
  const [pendingRoleChange, setPendingRoleChange] = useState<{
    member: PlatformStaffMember;
    nextRole: PlatformStaffRole;
  } | null>(null);
  const [pendingToggleMember, setPendingToggleMember] =
    useState<PlatformStaffMember | null>(null);
  const [removingStaff, setRemovingStaff] =
    useState<PlatformStaffMember | null>(null);
  const [mutationBusy, setMutationBusy] = useState(false);

  // Audit logs (lazy-loaded with limit increment)
  const [auditLogs, setAuditLogs] = useState<PlatformAuditItem[]>([]);
  const [auditLimit, setAuditLimit] = useState(50);
  const [auditLoading, setAuditLoading] = useState(true);
  const [auditFilter, setAuditFilter] = useState<
    'all' | PlatformAuditTargetType
  >('all');

  const loadSupConfig = async () => {
    const cfg = await fetchSuperAdminConfig();
    setSupConfig(cfg);
  };

  const loadStaff = async () => {
    setStaffLoading(true);
    setStaffError(null);
    try {
      const list = await fetchPlatformStaff();
      setStaff(list);
    } catch (err) {
      console.error('Failed to load staff:', err);
      setStaffError(
        bn ? 'স্টাফ তালিকা লোড করা যায়নি।' : 'Failed to load staff list.'
      );
    } finally {
      setStaffLoading(false);
    }
  };

  const loadAudit = async (count: number) => {
    setAuditLoading(true);
    try {
      const list = await fetchPlatformAuditLogs(count);
      setAuditLogs(list);
    } catch (err) {
      console.error('Failed to load platform audit logs:', err);
    } finally {
      setAuditLoading(false);
    }
  };

  useEffect(() => {
    void loadSupConfig();
    void loadStaff();
    void loadAudit(50);
  }, []);

  const activeSuperAdminEmail =
    supConfig?.activeEmail || normalizeAdminEmail(actorEmail);
  const activeSuperAdminCount = 1; // Exactly one active owner Super Admin email per platform config

  const handleInitiateTransfer = async (verifyMethod: 'google' | 'password') => {
    if (transferBusy) return;
    setTransferError(null);
    const targetClean = normalizeAdminEmail(transferTargetEmail);
    if (!isGmailAddress(targetClean)) {
      setTransferError(
        bn
          ? 'নতুন সুপার অ্যাডমিনের জন্য সঠিক Gmail (@gmail.com) ঠিকানা লিখুন।'
          : 'Enter a valid Gmail (@gmail.com) address for the new Super Admin.'
      );
      return;
    }
    if (targetClean === activeSuperAdminEmail) {
      setTransferError(
        bn
          ? 'বর্তমান এবং নতুন সুপার অ্যাডমিন ইমেইল আলাদা হতে হবে।'
          : 'Target Gmail must be different from the current Super Admin email.'
      );
      return;
    }
    if (verifyMethod === 'password' && !transferPassword) {
      setTransferError(
        bn
          ? 'যাচাইয়ের জন্য বর্তমান পাসওয়ার্ড লিখুন।'
          : 'Enter your current password to verify.'
      );
      return;
    }

    setTransferBusy(true);
    try {
      if (verifyMethod === 'google') {
        await reauthenticateAdminWithGoogle();
      } else {
        await reauthenticateAdminWithPassword(transferPassword);
      }

      const issued = await initiateSuperAdminTransfer({
        currentEmail: activeSuperAdminEmail,
        targetEmail: targetClean,
      });

      setIssuedCodeInfo({
        code: issued.verificationCode,
        targetEmail: issued.targetEmail,
        expiresAtMs: issued.expiresAtMs,
      });
      setTransferTargetEmail('');
      setTransferPassword('');
      setTransferPassUnlocked(false);
      showToast(
        bn ? 'ভেরিফিকেশন কোড তৈরি হয়েছে ✓' : 'Verification code generated ✓'
      );
      await Promise.all([loadSupConfig(), loadAudit(auditLimit)]);
    } catch (err) {
      const mapped = mapAdminAuthError(
        err,
        verifyMethod === 'google' ? 'google' : 'password',
        lang
      );
      const rawMsg =
        err instanceof Error && !('code' in err) ? err.message : '';
      setTransferError(rawMsg || mapped.message);
    } finally {
      setTransferBusy(false);
    }
  };

  const handleCancelTransfer = async () => {
    if (transferBusy) return;
    setTransferBusy(true);
    setTransferError(null);
    try {
      await cancelSuperAdminTransfer(activeSuperAdminEmail);
      setIssuedCodeInfo(null);
      showToast(
        bn ? 'হস্তান্তর অনুরোধ বাতিল করা হয়েছে।' : 'Transfer request cancelled.'
      );
      await Promise.all([loadSupConfig(), loadAudit(auditLimit)]);
    } catch (err) {
      setTransferError(
        getSafeUiErrorMessage(
          err,
          bn ? 'হস্তান্তর বাতিল করা যায়নি।' : 'Could not cancel transfer.',
          lang
        )
      );
    } finally {
      setTransferBusy(false);
    }
  };

  const handleCopyTransferCode = async () => {
    if (!issuedCodeInfo) return;
    try {
      await navigator.clipboard.writeText(issuedCodeInfo.code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adding) return;
    setAddError(null);
    setAdding(true);
    try {
      await addPlatformStaff({
        email: newEmail,
        role: newRole,
        actorEmail,
      });
      showToast(bn ? 'নতুন স্টাফ যোগ করা হয়েছে ✓' : 'Staff member added ✓');
      setNewEmail('');
      setNewRole('support');
      await Promise.all([loadStaff(), loadAudit(auditLimit)]);
    } catch (err) {
      setAddError(
        getSafeUiErrorMessage(
          err,
          bn ? 'স্টাফ যোগ করা যায়নি।' : 'Could not add staff member.',
          lang
        )
      );
    } finally {
      setAdding(false);
    }
  };

  const requestRoleChange = (
    member: PlatformStaffMember,
    nextRole: PlatformStaffRole
  ) => {
    if (nextRole === member.role) return;
    const guard = assertCanModifyStaffRole({
      actorEmail,
      targetEmail: member.email,
      targetCurrentRole: member.role,
      nextRole,
      activeSuperAdminCount,
      lang,
    });
    if (!guard.allowed) {
      showToast(guard.message || (bn ? 'অনুমতি নেই' : 'Not allowed'), 'error');
      return;
    }
    setPendingRoleChange({ member, nextRole });
  };

  const handleConfirmRoleChange = async (reason: string) => {
    if (!pendingRoleChange || mutationBusy) return;
    setMutationBusy(true);
    try {
      await changePlatformStaffRole({
        email: pendingRoleChange.member.email,
        newRole: pendingRoleChange.nextRole,
        actorEmail,
        reason,
      });
      showToast(
        bn
          ? 'স্টাফের রোল পরিবর্তন করা হয়েছে ✓'
          : 'Staff role updated ✓',
        'success'
      );
      setPendingRoleChange(null);
      await Promise.all([loadStaff(), loadAudit(auditLimit)]);
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'রোল পরিবর্তন করা যায়নি।' : 'Could not change role.',
          lang
        ),
        'error'
      );
    } finally {
      setMutationBusy(false);
    }
  };

  const requestToggleActive = (member: PlatformStaffMember) => {
    const guard = assertCanRemoveOrSuspendStaff({
      actorEmail,
      targetEmail: member.email,
      targetCurrentRole: member.role,
      activeSuperAdminCount,
      lang,
    });
    if (!guard.allowed) {
      showToast(guard.message || (bn ? 'অনুমতি নেই' : 'Not allowed'), 'error');
      return;
    }
    setPendingToggleMember(member);
  };

  const handleConfirmToggleActive = async (reason: string) => {
    if (!pendingToggleMember || mutationBusy) return;
    setMutationBusy(true);
    try {
      await togglePlatformStaffActive({
        email: pendingToggleMember.email,
        active: !pendingToggleMember.active,
        actorEmail,
        reason,
      });
      showToast(
        pendingToggleMember.active
          ? bn
            ? 'স্টাফ অ্যাক্সেস সাথে সাথে নিষ্ক্রিয় করা হয়েছে।'
            : 'Staff access suspended immediately.'
          : bn
            ? 'স্টাফ পুনরায় সক্রিয় করা হয়েছে।'
            : 'Staff member re-enabled.'
      );
      setPendingToggleMember(null);
      await Promise.all([loadStaff(), loadAudit(auditLimit)]);
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'স্ট্যাটাস পরিবর্তন করা যায়নি।' : 'Could not toggle staff status.',
          lang
        ),
        'error'
      );
    } finally {
      setMutationBusy(false);
    }
  };

  const requestRemoveStaff = (member: PlatformStaffMember) => {
    const guard = assertCanRemoveOrSuspendStaff({
      actorEmail,
      targetEmail: member.email,
      targetCurrentRole: member.role,
      activeSuperAdminCount,
      lang,
    });
    if (!guard.allowed) {
      showToast(guard.message || (bn ? 'অনুমতি নেই' : 'Not allowed'), 'error');
      return;
    }
    setRemovingStaff(member);
  };

  const handleConfirmRemove = async (reason: string) => {
    if (!removingStaff || mutationBusy) return;
    setMutationBusy(true);
    try {
      await removePlatformStaff({
        email: removingStaff.email,
        actorEmail,
        reason,
      });
      showToast(bn ? 'স্টাফ সরানো হয়েছে।' : 'Staff member removed.');
      setRemovingStaff(null);
      await Promise.all([loadStaff(), loadAudit(auditLimit)]);
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(
          err,
          bn ? 'স্টাফ সরানো যায়নি।' : 'Could not remove staff member.',
          lang
        ),
        'error'
      );
    } finally {
      setMutationBusy(false);
    }
  };

  const filteredAudit = useMemo(() => {
    if (auditFilter === 'all') return auditLogs;
    return auditLogs.filter((item) => item.targetType === auditFilter);
  }, [auditLogs, auditFilter]);

  const handleExportAuditCsv = () => {
    const csv = buildAuditCsv(filteredAudit);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `admin-audit-log-${Date.now()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const subTabs: Array<{
    id: StaffSubTab;
    labelBn: string;
    labelEn: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'staff', labelBn: 'স্টাফ ও রোল', labelEn: 'Staff & Roles', icon: Users },
    { id: 'matrix', labelBn: 'অনুমতি ম্যাট্রিক্স', labelEn: 'Permissions', icon: Lock },
    { id: '2fa', labelBn: '2FA ও নীতি', labelEn: '2FA & Policy', icon: KeyRound },
    { id: 'sessions', labelBn: 'সেশন ও লগইন', labelEn: 'Sessions', icon: Laptop },
    { id: 'audit', labelBn: 'অডিট লগ', labelEn: 'Audit Log', icon: FileClock },
  ];

  return (
    <div className="space-y-5">
      <section className="rounded-3xl bg-gradient-to-br from-[#0B5D3B] via-[#094F32] to-[#063D27] text-white shadow-soft p-5 relative overflow-hidden">
        <div className="pointer-events-none absolute -right-10 -top-12 w-44 h-44 rounded-full bg-white/[0.06]" />
        <div className="pointer-events-none absolute right-24 -bottom-16 w-40 h-40 rounded-full bg-[#F97316]/[0.14]" />
        <div className="relative flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-white/15 border border-white/15 inline-flex items-center justify-center shrink-0 mt-0.5">
              <ShieldCheck className="w-5 h-5 text-[#FDBA74]" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight font-bangla">
                  {bn ? 'স্টাফ, রোল ও নিরাপত্তা' : 'Staff, Roles & 2FA'}
                </h1>
                <span className="px-2.5 py-0.5 rounded-lg bg-[#F97316]/90 text-white text-[11px] font-bold">
                  {bn ? `স্টাফ: ${staff.length}` : `Staff: ${staff.length}`}
                </span>
              </div>
              <p className="text-xs text-emerald-100/85 mt-0.5 font-bangla">
                {bn
                  ? 'শুধুমাত্র সুপার অ্যাডমিনের জন্য · অনুমতি ম্যাট্রিক্স, 2FA, সেশন নিয়ন্ত্রণ ও অডিট লগ'
                  : 'Super Admin only · Permission matrix, 2FA, session control & audit log'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={staffLoading || auditLoading}
            onClick={() => {
              void loadSupConfig();
              void loadStaff();
              void loadAudit(auditLimit);
            }}
            className="min-h-[42px] px-4 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs sm:text-sm font-bold text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60 shrink-0"
          >
            <RefreshCw
              className={`w-4 h-4 shrink-0 ${staffLoading || auditLoading ? 'animate-spin' : ''}`}
            />
            <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
          </button>
        </div>
      </section>

      {/* Sticky Scrollable Sub-Tab Chips */}
      <div className="sticky top-[calc(var(--env-bar-height)+4rem)] z-20 -mx-4 px-4 sm:mx-0 sm:px-0 py-2 bg-[#F7F8F5]/95 dark:bg-[#0D1612]/95 backdrop-blur-sm">
        <div className="flex gap-2 overflow-x-auto pb-0.5 no-scrollbar">
          {subTabs.map(({ id, labelBn, labelEn, icon: Icon }) => {
            const active = subTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={`min-h-[40px] px-3.5 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#063D27] border-[#063D27] text-white shadow-sm'
                    : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] text-[#14201A] dark:text-[#ECF3EE] hover:border-[#0B5D3B]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{bn ? labelBn : labelEn}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: STAFF & ROLES + SUPER ADMIN TRANSFER */}
      {subTab === 'staff' && (
        <div className="space-y-5">
          {/* Super Admin Security + Verified Transfer Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <section className="lg:col-span-5 rounded-2xl bg-[#063D27] text-white p-5 flex flex-col justify-between gap-4 shadow-soft">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Lock className="w-4 h-4 text-[#FDBA74] shrink-0" />
                    <h2 className="text-base font-bold truncate">
                      {bn ? 'সুপার অ্যাডমিন ও সাইন-ইন' : 'Super Admin & Sign-In'}
                    </h2>
                  </div>
                  <span className="rounded-md bg-white/15 px-2.5 py-0.5 text-[11px] font-bold text-[#FDBA74] shrink-0">
                    Super Admin
                  </span>
                </div>

                <div className="rounded-xl bg-white/10 border border-white/15 p-3.5 space-y-1">
                  <div className="text-[11px] text-white/75 font-medium">
                    {bn ? 'সক্রিয় সুপার অ্যাডমিন Gmail' : 'Active Super Admin Gmail'}
                  </div>
                  <div className="text-sm font-bold break-all">
                    {activeSuperAdminEmail}
                  </div>
                  {supConfig?.previousEmail && (
                    <div className="text-[11px] text-white/75">
                      {bn ? 'পূর্বের অ্যাডমিন: ' : 'Previous: '}
                      {supConfig.previousEmail}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <span className="rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-xs font-semibold">
                    Google: {hasGoogleProvider ? (bn ? 'যুক্ত ✓' : 'Linked ✓') : (bn ? 'যুক্ত নয়' : 'Not linked')}
                  </span>
                  <span className="rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-xs font-semibold">
                    {bn ? 'পাসওয়ার্ড: ' : 'Password: '}
                    {hasPasswordProvider ? (bn ? 'সেট আছে ✓' : 'Set ✓') : (bn ? 'সেট নেই' : 'Not set')}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setAccountModalOpen(true)}
                className="w-full min-h-[44px] px-4 rounded-xl bg-white text-[#063D27] hover:bg-[#EAF4EE] text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <KeyRound className="w-4 h-4 shrink-0" />
                <span>
                  {bn ? 'পাসওয়ার্ড ও Google লিংক' : 'Manage Password & Google'}
                </span>
              </button>
            </section>

            {/* Verified Super Admin Transfer Card */}
            <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div>
                  <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-2">
                    <ArrowRightLeft className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0" />
                    <span>
                      {bn
                        ? 'অন্য Gmail-এ সুপার অ্যাডমিন হস্তান্তর'
                        : 'Transfer Super Admin to Another Gmail'}
                    </span>
                  </h2>
                  <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] mt-1 leading-relaxed">
                    {bn
                      ? 'শেষ সুপার অ্যাডমিনকে কখনো সরানো বা ডিমোট করা যাবে না — কেবল যাচাইকৃত কোডে অন্য Gmail-এ হস্তান্তর সম্ভব।'
                      : 'The last Super Admin cannot be removed or demoted — ownership can only move via verified code.'}
                  </p>
                </div>

                {transferError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5] flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{transferError}</span>
                  </div>
                )}

                {issuedCodeInfo && (
                  <div className="rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] border border-[#0B5D3B]/30 p-4 space-y-2.5">
                    <div className="text-xs font-bold text-[#063D27] dark:text-[#A7F3D0]">
                      {bn
                        ? `${issuedCodeInfo.targetEmail}-এর জন্য ভেরিফিকেশন কোড তৈরি হয়েছে (মেয়াদ ২৪ ঘণ্টা):`
                        : `Verification code generated for ${issuedCodeInfo.targetEmail} (valid 24h):`}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="px-4 py-2 rounded-xl bg-white dark:bg-[#0D1612] border border-[#0B5D3B]/25 text-xl font-extrabold tracking-[0.25em] text-[#063D27] dark:text-[#ECF3EE] tabular-nums select-all">
                        {issuedCodeInfo.code}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyTransferCode()}
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        {copiedCode ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                        <span>{copiedCode ? (bn ? 'কপি হয়েছে' : 'Copied') : (bn ? 'কোড কপি' : 'Copy code')}</span>
                      </button>
                    </div>
                  </div>
                )}

                {supConfig?.pendingTargetEmail &&
                supConfig.pendingExpiresAtMs &&
                supConfig.pendingExpiresAtMs > Date.now() ? (
                  <div className="rounded-xl bg-[#FFFBEB] dark:bg-[#2A200E] border border-[#D97706]/30 p-4 space-y-3">
                    <div className="text-xs sm:text-sm font-bold text-[#92400E] dark:text-[#FCD34D]">
                      {bn ? 'অপেক্ষমাণ হস্তান্তর অনুরোধ' : 'Pending Super Admin transfer'}
                    </div>
                    <div className="text-xs text-[#78350F] dark:text-[#FDE68A] space-y-1">
                      <div>
                        {bn ? 'নতুন Gmail: ' : 'Target Gmail: '}
                        <strong className="break-all">{supConfig.pendingTargetEmail}</strong>
                      </div>
                      <div className="tabular-nums">
                        {bn ? 'মেয়াদ শেষ: ' : 'Expires: '}
                        {formatMsDateTime(supConfig.pendingExpiresAtMs)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={transferBusy}
                      onClick={() => void handleCancelTransfer()}
                      className="min-h-[42px] px-4 rounded-xl border border-[#DC2626]/30 bg-white dark:bg-[#13201A] hover:bg-[#FEF2F2] text-[#DC2626] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                    >
                      {transferBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{bn ? 'অপেক্ষমাণ হস্তান্তর বাতিল করুন' : 'Cancel pending transfer'}</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <label htmlFor="super-transfer-email" className="block text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-1">
                        {bn ? 'নতুন সুপার অ্যাডমিন Gmail' : 'New Super Admin Gmail'}
                      </label>
                      <input
                        id="super-transfer-email"
                        type="email"
                        autoComplete="off"
                        data-lpignore="true"
                        value={transferTargetEmail}
                        onChange={(e) => setTransferTargetEmail(e.target.value)}
                        disabled={transferBusy}
                        placeholder="newowner@gmail.com"
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm focus:outline-none focus:border-[#0B5D3B]"
                      />
                    </div>
                    {hasPasswordProvider && (
                      <div>
                        <label htmlFor="super-transfer-pass" className="block text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-1">
                          {bn ? 'বর্তমান পাসওয়ার্ড (নিজে টাইপ করুন)' : 'Current password (type manually)'}
                        </label>
                        <input
                          id="super-transfer-pass"
                          type="password"
                          autoComplete="new-password"
                          data-lpignore="true"
                          data-1p-ignore="true"
                          readOnly={!transferPassUnlocked}
                          onFocus={() => setTransferPassUnlocked(true)}
                          onPointerDown={() => setTransferPassUnlocked(true)}
                          value={transferPassword}
                          onChange={(e) => setTransferPassword(e.target.value)}
                          disabled={transferBusy}
                          placeholder="••••••••"
                          className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm focus:outline-none focus:border-[#0B5D3B]"
                        />
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {hasGoogleProvider && (
                        <button
                          type="button"
                          disabled={transferBusy}
                          onClick={() => void handleInitiateTransfer('google')}
                          className="min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
                        >
                          {transferBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                          <span>{bn ? 'Google যাচাই করে কোড তৈরি' : 'Verify Google & Create Code'}</span>
                        </button>
                      )}
                      {hasPasswordProvider && (
                        <button
                          type="button"
                          disabled={transferBusy}
                          onClick={() => void handleInitiateTransfer('password')}
                          className="min-h-[44px] px-4 rounded-xl border border-[#0B5D3B] dark:border-[#6EE7B7] text-[#0B5D3B] dark:text-[#6EE7B7] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] text-xs sm:text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
                        >
                          {transferBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                          <span>{bn ? 'পাসওয়ার্ড যাচাই করে কোড তৈরি' : 'Verify Password & Create Code'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Add Staff + Staff List */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <section className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center justify-center shrink-0">
                  <UserCheck className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-base font-extrabold text-[#14201A] dark:text-[#ECF3EE] font-bangla">
                    {bn ? 'নতুন স্টাফ যোগ করুন' : 'Add Staff Member'}
                  </h2>
                  <p className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn ? 'ইমেইল দিয়ে রোল অ্যাসাইন করুন' : 'Assign a role by email'}
                  </p>
                </div>
              </div>

              <form onSubmit={handleAddStaff} noValidate className="space-y-3.5">
                {addError && (
                  <div role="alert" className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626] flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{addError}</span>
                  </div>
                )}

                <div>
                  <label htmlFor="staff-email-input" className="block text-sm font-semibold mb-1.5">
                    {bn ? 'স্টাফের ইমেইল' : 'Staff Email'}
                  </label>
                  <input
                    id="staff-email-input"
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    disabled={adding}
                    placeholder="staff@example.com"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm focus:outline-none focus:border-[#0B5D3B]"
                  />
                </div>

                <div>
                  <label htmlFor="staff-role-select" className="block text-sm font-semibold mb-1.5">
                    {bn ? 'ভূমিকা (রোল)' : 'Role'}
                  </label>
                  <select
                    id="staff-role-select"
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as PlatformStaffRole)}
                    disabled={adding}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold focus:outline-none focus:border-[#0B5D3B]"
                  >
                    <option value="support">
                      {bn
                        ? 'সাপোর্ট (Support) — শুধু দেখা যাবে (Read-only)'
                        : 'Support — read-only view, no writes'}
                    </option>
                    <option value="moderator">
                      {bn
                        ? 'মডারেটর (Moderator) — রিপোর্ট, ফিড ও সিট মডারেশন'
                        : 'Moderator — reports, feed & seat moderation only'}
                    </option>
                    <option value="admin">
                      {bn
                        ? 'অ্যাডমিন (Admin) — ইউজার/মেস/কনটেন্ট (রোল/সেটিংস নয়)'
                        : 'Admin — users, messes & content (no role/settings)'}
                    </option>
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={adding}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  {adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  <span>{bn ? 'স্টাফ যোগ করুন' : 'Add Staff'}</span>
                </button>
              </form>
            </section>

            {/* Staff List with inline Role Switch + Suspend + Remove */}
            <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] inline-flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-4 h-4" />
                  </span>
                  <h2 className="text-base font-extrabold text-[#14201A] dark:text-[#ECF3EE] font-bangla">
                    {bn
                      ? `অনুমোদিত স্টাফ (${staff.length})`
                      : `Authorized Staff (${staff.length})`}
                  </h2>
                </div>
              </div>

              {staffLoading ? (
                <div className="space-y-2.5">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="h-16 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] animate-pulse" />
                  ))}
                </div>
              ) : staffError ? (
                <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-4 text-sm text-[#DC2626]">
                  {staffError}
                </div>
              ) : staff.length === 0 ? (
                <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0] py-6">
                  {bn
                    ? 'এখনো কোনো অতিরিক্ত স্টাফ যোগ করা হয়নি।'
                    : 'No additional staff members have been added yet.'}
                </p>
              ) : (
                <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
                  {staff.map((m) => {
                    const isSelf =
                      normalizeAdminEmail(m.email) === normalizeAdminEmail(actorEmail);
                    return (
                      <div
                        key={m.email}
                        className="py-3.5 flex flex-col gap-3"
                      >
                        <div className="flex items-start gap-3">
                          <span
                            className={`w-9 h-9 rounded-xl inline-flex items-center justify-center text-xs font-extrabold uppercase shrink-0 ${
                              m.role === 'admin'
                                ? 'bg-[#0B5D3B] text-white'
                                : m.role === 'moderator'
                                  ? 'bg-[#FFF7ED] text-[#C2410C] border border-[#FED7AA]'
                                  : 'bg-[#EAF4EE] text-[#0B5D3B] border border-[#0B5D3B]/15'
                            }`}
                          >
                            {m.email.slice(0, 2)}
                          </span>
                          <div className="min-w-0 space-y-1 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] break-all">
                                {m.email}
                              </span>
                              <span
                                className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                                  m.role === 'admin'
                                    ? 'bg-[#0B5D3B]/10 text-[#0B5D3B] dark:text-[#6EE7B7]'
                                    : m.role === 'moderator'
                                      ? 'bg-[#FFF7ED] text-[#C2410C] dark:bg-[#2A1D12] dark:text-[#FDBA74]'
                                      : 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#063D27] dark:text-[#A7F3D0]'
                                }`}
                              >
                                {getAdminRoleLabel(m.role, lang)}
                              </span>
                              {!m.active && (
                                <span className="rounded-md bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626] px-2 py-0.5 text-[11px] font-bold">
                                  {bn ? 'স্থগিত' : 'Suspended'}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                              {bn ? 'যোগ করেছেন:' : 'Added by:'} {m.addedBy} · {formatMsDateTime(m.addedAtMs)} ·{' '}
                              {bn ? 'শেষ লগইন:' : 'Last login:'} {formatMsDateTime(m.lastLoginAtMs)}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={bn ? 'রোল পরিবর্তন করুন' : 'Change role'}
                            value={m.role}
                            disabled={isSelf || mutationBusy}
                            onChange={(e) =>
                              requestRoleChange(m, e.target.value as PlatformStaffRole)
                            }
                            className="min-h-[38px] px-2.5 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold disabled:opacity-50"
                          >
                            <option value="support">{getAdminRoleLabel('support', lang)}</option>
                            <option value="moderator">{getAdminRoleLabel('moderator', lang)}</option>
                            <option value="admin">{getAdminRoleLabel('admin', lang)}</option>
                          </select>

                          <button
                            type="button"
                            disabled={isSelf || mutationBusy}
                            onClick={() => requestToggleActive(m)}
                            className={`min-h-[38px] px-3 rounded-xl text-xs font-bold border whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                              m.active
                                ? 'bg-[#FFF7ED] dark:bg-[#2E1E12] border-[#F97316]/30 text-[#C2410C] dark:text-[#FDBA74]'
                                : 'bg-[#EAF4EE] dark:bg-[#1B2C24] border-[#0B5D3B]/30 text-[#0B5D3B] dark:text-[#6EE7B7]'
                            }`}
                          >
                            {m.active
                              ? bn ? 'স্থগিত করুন' : 'Suspend'
                              : bn ? 'পুনরায় সক্রিয়' : 'Reactivate'}
                          </button>

                          <button
                            type="button"
                            disabled={isSelf || mutationBusy}
                            onClick={() => requestRemoveStaff(m)}
                            className="min-h-[38px] px-3 rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] hover:bg-[#FEE2E2] text-[#DC2626] dark:text-[#FCA5A5] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{bn ? 'সরান' : 'Remove'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: PERMISSION MATRIX */}
      {subTab === 'matrix' && (
        <PermissionMatrixPanel
          actorEmail={actorEmail}
          isSuperAdmin
          onSaved={() => void loadAudit(auditLimit)}
        />
      )}

      {/* TAB 3: 2FA & POLICY */}
      {subTab === '2fa' && (
        <AdminTwoFactorSettingsPanel
          actorEmail={actorEmail}
          isSuperAdmin
          onUpdated={() => void loadAudit(auditLimit)}
        />
      )}

      {/* TAB 4: SESSIONS & LOGIN LOG */}
      {subTab === 'sessions' && (
        <AdminSessionsAndLoginPanel
          actorUid={actorUid}
          actorEmail={actorEmail}
          auditLogs={auditLogs}
          onUpdated={() => void loadAudit(auditLimit)}
        />
      )}

      {/* TAB 5: AUDIT LOG */}
      {subTab === 'audit' && (
        <section className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FileClock className="w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7]" />
              <h2 className="text-base font-bold text-[#14201A] dark:text-[#ECF3EE]">
                {bn ? 'প্ল্যাটফর্ম নিরাপত্তা ও অডিট লগ' : 'Platform Security & Audit Log'}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label={bn ? 'অডিট লগ ফিল্টার' : 'Filter audit log'}
                value={auditFilter}
                onChange={(e) =>
                  setAuditFilter(e.target.value as 'all' | PlatformAuditTargetType)
                }
                className="min-h-[40px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-xs sm:text-sm font-semibold focus:outline-none focus:border-[#0B5D3B]"
              >
                <option value="all">{bn ? 'সব ধরন' : 'All types'}</option>
                <option value="auth">{bn ? 'লগইন, 2FA ও সেশন' : 'Auth, 2FA & sessions'}</option>
                <option value="staff">{bn ? 'স্টাফ ও রোল' : 'Staff & roles'}</option>
                <option value="settings">{bn ? 'সেটিংস ও নীতি' : 'Settings & policies'}</option>
                <option value="mess">{bn ? 'মেস' : 'Mess'}</option>
                <option value="user">{bn ? 'ইউজার' : 'User'}</option>
                <option value="tolet">{bn ? 'সিট পোস্ট' : 'To-Let'}</option>
                <option value="feed">{bn ? 'ফিড মডারেশন' : 'Feed moderation'}</option>
                <option value="broadcast">{bn ? 'ঘোষণা' : 'Broadcast'}</option>
              </select>

              <button
                type="button"
                disabled={filteredAudit.length === 0}
                onClick={handleExportAuditCsv}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{bn ? 'CSV ডাউনলোড' : 'Export CSV'}</span>
              </button>
            </div>
          </div>

          {auditLoading ? (
            <div className="space-y-2.5">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-14 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] animate-pulse" />
              ))}
            </div>
          ) : filteredAudit.length === 0 ? (
            <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0] py-4">
              {bn ? 'কোনো অডিট লগ পাওয়া যায়নি।' : 'No audit log entries found.'}
            </p>
          ) : (
            <>
              <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
                {filteredAudit.map((entry) => {
                  const isDenied = entry.action === 'login_denied';
                  return (
                    <div
                      key={entry.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs sm:text-sm"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                              isDenied
                                ? 'bg-[#FEF2F2] dark:bg-[#3A1616] text-[#DC2626]'
                                : 'bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7]'
                            }`}
                          >
                            {getPlatformAuditActionLabel(entry.action, lang)}
                          </span>
                          <span className="font-semibold text-[#14201A] dark:text-[#ECF3EE] break-all">
                            {entry.actorEmail}
                          </span>
                        </div>
                        {entry.details && (
                          <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] break-words">
                            {entry.details}
                          </div>
                        )}
                        {entry.reason && (
                          <div className="text-xs text-[#92400E] dark:text-[#FCD34D] break-words">
                            {bn ? 'কারণ:' : 'Reason:'} {entry.reason}
                          </div>
                        )}
                      </div>
                      <div className="text-[11px] font-medium text-[#5B6B62] dark:text-[#98ABA0] shrink-0 tabular-nums">
                        {formatMsDateTime(entry.atMs)}
                      </div>
                    </div>
                  );
                })}
              </div>

              {auditLogs.length >= auditLimit && auditLimit < 300 && (
                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      const next = Math.min(300, auditLimit + 50);
                      setAuditLimit(next);
                      void loadAudit(next);
                    }}
                    className="min-h-[42px] px-4 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] hover:bg-[#EAF4EE] border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold whitespace-nowrap cursor-pointer"
                  >
                    {bn ? 'আরও লগ দেখুন' : 'Load More Logs'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Governed Role Change Confirm Modal */}
      <DangerConfirmModal
        open={Boolean(pendingRoleChange)}
        title={bn ? 'স্টাফের রোল পরিবর্তন করবেন?' : 'Change staff role?'}
        description={
          pendingRoleChange
            ? bn
              ? `${pendingRoleChange.member.email}-এর রোল "${getAdminRoleLabel(pendingRoleChange.member.role, lang)}" থেকে "${getAdminRoleLabel(pendingRoleChange.nextRole, lang)}" করা হবে।`
              : `Change ${pendingRoleChange.member.email} from "${getAdminRoleLabel(pendingRoleChange.member.role, lang)}" to "${getAdminRoleLabel(pendingRoleChange.nextRole, lang)}".`
            : ''
        }
        confirmWord="ROLE"
        tone="warning"
        requireReason
        busy={mutationBusy}
        onCancel={() => setPendingRoleChange(null)}
        onConfirm={(r) => handleConfirmRoleChange(r)}
      />

      {/* Governed Suspend / Reactivate Modal */}
      <DangerConfirmModal
        open={Boolean(pendingToggleMember)}
        title={
          pendingToggleMember?.active
            ? bn ? 'স্টাফ অ্যাক্সেস স্থগিত করবেন?' : 'Suspend staff access?'
            : bn ? 'স্টাফ পুনরায় সক্রিয় করবেন?' : 'Reactivate staff member?'
        }
        description={
          pendingToggleMember
            ? `${pendingToggleMember.email} — ${
                pendingToggleMember.active
                  ? bn
                    ? 'স্থগিত করলে সাথে সাথেই তাঁর সেশন বন্ধ হয়ে যাবে।'
                    : 'Suspending immediately revokes their active session.'
                  : bn
                    ? 'পুনরায় অ্যাডমিন প্যানেলে প্রবেশের অনুমতি পাবেন।'
                    : 'They will regain access to the Admin Portal.'
              }`
            : ''
        }
        confirmWord={pendingToggleMember?.active ? 'SUSPEND' : 'ACTIVATE'}
        tone={pendingToggleMember?.active ? 'warning' : 'danger'}
        requireReason
        busy={mutationBusy}
        onCancel={() => setPendingToggleMember(null)}
        onConfirm={(r) => handleConfirmToggleActive(r)}
      />

      {/* Governed Remove Staff Modal (type email + reason) */}
      <DangerConfirmModal
        open={Boolean(removingStaff)}
        title={bn ? 'স্টাফ সরিয়ে ফেলবেন?' : 'Remove this staff member?'}
        description={
          removingStaff
            ? `${removingStaff.email} — ${
                bn
                  ? 'সরিয়ে ফেললে সাথে সাথেই তাঁর সকল অ্যাডমিন অ্যাক্সেস বন্ধ হয়ে যাবে।'
                  : 'Removing them immediately revokes all Admin Portal access.'
              }`
            : ''
        }
        confirmWord="REMOVE"
        requireReason
        busy={mutationBusy}
        confirmLabel={bn ? 'সরিয়ে ফেলুন' : 'Remove Staff'}
        onCancel={() => setRemovingStaff(null)}
        onConfirm={(r) => handleConfirmRemove(r)}
      />

      <AdminAccountModal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
      />
    </div>
  );
};
