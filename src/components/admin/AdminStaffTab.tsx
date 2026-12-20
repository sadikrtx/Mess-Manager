import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  FileClock,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import {
  getAdminRoleLabel,
  maskEmailForDisplay,
  SUPER_ADMIN_EMAILS,
  type PlatformStaffRole,
} from '../../lib/adminConfig';
import {
  PLATFORM_AUDIT_ACTION_LABELS,
  type PlatformAuditTargetType,
} from '../../lib/adminEngine';
import {
  addPlatformStaff,
  fetchPlatformAuditLogs,
  fetchPlatformStaff,
  removePlatformStaff,
  togglePlatformStaffActive,
  type PlatformAuditItem,
  type PlatformStaffMember,
} from '../../lib/adminService';
import { getSafeUiErrorMessage } from '../../lib/authErrors';

interface AdminStaffTabProps {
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

export const AdminStaffTab: React.FC<AdminStaffTabProps> = ({ actorEmail }) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();

  const [staff, setStaff] = useState<PlatformStaffMember[]>([]);
  const [staffLoading, setStaffLoading] = useState(true);
  const [staffError, setStaffError] = useState<string | null>(null);

  // Add staff form
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<PlatformStaffRole>('support');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Toggle / Remove state
  const [togglingEmail, setTogglingEmail] = useState<string | null>(null);
  const [removingStaff, setRemovingStaff] =
    useState<PlatformStaffMember | null>(null);
  const [removing, setRemoving] = useState(false);

  // Audit logs (lazy-loaded with limit increment)
  const [auditLogs, setAuditLogs] = useState<PlatformAuditItem[]>([]);
  const [auditLimit, setAuditLimit] = useState(50);
  const [auditLoading, setAuditLoading] = useState(true);
  const [auditFilter, setAuditFilter] = useState<
    'all' | PlatformAuditTargetType
  >('all');

  const loadStaff = async () => {
    setStaffLoading(true);
    setStaffError(null);
    try {
      const list = await fetchPlatformStaff();
      setStaff(list);
    } catch (err) {
      console.error('Failed to load staff:', err);
      setStaffError('স্টাফ তালিকা লোড করা যায়নি।');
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
    void loadStaff();
    void loadAudit(50);
  }, []);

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
      showToast('নতুন স্টাফ যোগ করা হয়েছে ✓');
      setNewEmail('');
      setNewRole('support');
      await Promise.all([loadStaff(), loadAudit(auditLimit)]);
    } catch (err) {
      setAddError(getSafeUiErrorMessage(err, 'স্টাফ যোগ করা যায়নি।'));
    } finally {
      setAdding(false);
    }
  };

  const handleToggleActive = async (member: PlatformStaffMember) => {
    if (togglingEmail) return;
    setTogglingEmail(member.email);
    try {
      await togglePlatformStaffActive({
        email: member.email,
        active: !member.active,
        actorEmail,
      });
      showToast(
        member.active
          ? 'স্টাফ অ্যাক্সেস সাথে সাথে নিষ্ক্রিয় করা হয়েছে।'
          : 'স্টাফ পুনরায় সক্রিয় করা হয়েছে।'
      );
      await Promise.all([loadStaff(), loadAudit(auditLimit)]);
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(err, 'স্ট্যাটাস পরিবর্তন করা যায়নি।'),
        'error'
      );
    } finally {
      setTogglingEmail(null);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removingStaff || removing) return;
    setRemoving(true);
    try {
      await removePlatformStaff({
        email: removingStaff.email,
        actorEmail,
      });
      showToast('স্টাফ সরানো হয়েছে।');
      setRemovingStaff(null);
      await Promise.all([loadStaff(), loadAudit(auditLimit)]);
    } catch (err) {
      showToast(
        getSafeUiErrorMessage(err, 'স্টাফ সরানো যায়নি।'),
        'error'
      );
    } finally {
      setRemoving(false);
    }
  };

  const filteredAudit = useMemo(() => {
    if (auditFilter === 'all') return auditLogs;
    return auditLogs.filter((item) => item.targetType === auditFilter);
  }, [auditLogs, auditFilter]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#14201A]">
            {bn ? 'স্টাফ ও নিরাপত্তা' : 'Staff & Audit Log'}
          </h1>
          <p className="text-xs sm:text-sm text-[#5B6B62] mt-0.5">
            {bn
              ? 'শুধুমাত্র সুপার অ্যাডমিনের জন্য · স্কোপড স্টাফ রোল ও প্ল্যাটফর্ম নিরাপত্তা লগ'
              : 'Super Admin only · Scoped staff roles and platform audit log'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            void loadStaff();
            void loadAudit(auditLimit);
          }}
          className="min-h-[40px] px-3.5 rounded-xl bg-white hover:bg-[#EAF4EE] border border-[#E3E9E4] text-sm font-semibold text-[#14201A] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-4 h-4 text-[#0B5D3B]" />
          <span>রিফ্রেশ</span>
        </button>
      </div>

      {/* Super Admin Config Card */}
      <section className="rounded-2xl bg-[#063D27] text-white p-5 space-y-3 shadow-soft">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-[#FDBA74]" />
          <h2 className="text-base font-bold">সুপার অ্যাডমিন (কোড কনফিগারেশন)</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          {SUPER_ADMIN_EMAILS.map((email) => (
            <span
              key={email}
              className="rounded-xl bg-white/10 border border-white/15 px-3 py-1.5 text-xs font-semibold tabular-nums"
            >
              {maskEmailForDisplay(email)}
            </span>
          ))}
        </div>
        <p className="text-xs text-white/80 leading-relaxed">
          নিরাপত্তার কারণে সুপার অ্যাডমিন ইমেইল ইউআই থেকে যোগ বা বাদ দেওয়া যায় না। পরিবর্তনের জন্য{' '}
          <code className="bg-white/15 px-1.5 py-0.5 rounded">
            src/lib/adminConfig.ts
          </code>{' '}
          এবং{' '}
          <code className="bg-white/15 px-1.5 py-0.5 rounded">
            firestore.rules
          </code>{' '}
          আপডেট করে ডিপ্লয় করতে হবে।
        </p>
      </section>

      {/* Staff Management: Add + List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Add Staff Form */}
        <section className="lg:col-span-4 rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[#0B5D3B]" />
            <h2 className="text-base font-bold text-[#14201A]">
              নতুন স্টাফ যোগ করুন
            </h2>
          </div>

          <form onSubmit={handleAddStaff} noValidate className="space-y-3.5">
            {addError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626] flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{addError}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="staff-email-input"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                স্টাফের ইমেইল
              </label>
              <input
                id="staff-email-input"
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                disabled={adding}
                placeholder="staff@example.com"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div>
              <label
                htmlFor="staff-role-select"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                ভূমিকা (রোল)
              </label>
              <select
                id="staff-role-select"
                value={newRole}
                onChange={(e) =>
                  setNewRole(e.target.value as PlatformStaffRole)
                }
                disabled={adding}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
              >
                <option value="support">
                  {bn
                    ? 'সাপোর্ট (Support) — শুধু ড্যাশবোর্ড, মেস, ইউজার ও সিস্টেম দেখবে'
                    : 'Support — read-only overview, messes, users & system'}
                </option>
                <option value="manager">
                  {bn
                    ? 'মডারেটর (Moderator) — মডারেশন, নিষ্ক্রিয়, বদল, ঘোষণা ও আপডেট'
                    : 'Moderator — moderation, disable/ban, transfer, broadcast & updates'}
                </option>
              </select>
            </div>

            <button
              type="submit"
              disabled={adding}
              className="w-full min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {adding ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              <span>স্টাফ যোগ করুন</span>
            </button>
          </form>
        </section>

        {/* Staff List */}
        <section className="lg:col-span-8 rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#14201A] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#0B5D3B]" />
              <span>অনুমোদিত স্টাফ ({staff.length})</span>
            </h2>
          </div>

          {staffLoading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-sm text-[#5B6B62]">
              <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
              <span>লোড হচ্ছে...</span>
            </div>
          ) : staffError ? (
            <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-4 text-sm text-[#DC2626]">
              {staffError}
            </div>
          ) : staff.length === 0 ? (
            <p className="text-sm text-[#5B6B62] py-4">
              এখনো কোনো অতিরিক্ত স্টাফ যোগ করা হয়নি।
            </p>
          ) : (
            <div className="divide-y divide-[#E3E9E4]">
              {staff.map((m) => (
                <div
                  key={m.email}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#14201A] break-all">
                        {m.email}
                      </span>
                      <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2.5 py-0.5 text-[11px] font-bold">
                        {getAdminRoleLabel(m.role, lang)}
                      </span>
                      {!m.active && (
                        <span className="rounded-full bg-[#FEF2F2] text-[#DC2626] px-2.5 py-0.5 text-[11px] font-bold">
                          নিষ্ক্রিয়
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#5B6B62] tabular-nums">
                      যোগ করেছেন: {m.addedBy} · {formatMsDateTime(m.addedAtMs)} ·
                      শেষ লগইন: {formatMsDateTime(m.lastLoginAtMs)}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={m.active}
                      disabled={togglingEmail === m.email}
                      onClick={() => void handleToggleActive(m)}
                      className={`min-h-[36px] px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                        m.active
                          ? 'bg-[#EAF4EE] border-[#0B5D3B]/30 text-[#0B5D3B]'
                          : 'bg-[#F7F8F5] border-[#E3E9E4] text-[#5B6B62]'
                      }`}
                    >
                      {m.active ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setRemovingStaff(m)}
                      aria-label="স্টাফ সরান"
                      title="স্টাফ সরান"
                      className="w-9 h-9 rounded-xl hover:bg-[#FEF2F2] text-[#5B6B62] hover:text-[#DC2626] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Platform Audit Log Viewer (Read-only, append-only) */}
      <section className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileClock className="w-4 h-4 text-[#0B5D3B]" />
            <h2 className="text-base font-bold text-[#14201A]">
              প্ল্যাটফর্ম নিরাপত্তা ও অডিট লগ
            </h2>
          </div>

          <select
            aria-label="অডিট লগ ফিল্টার"
            value={auditFilter}
            onChange={(e) =>
              setAuditFilter(
                e.target.value as 'all' | PlatformAuditTargetType
              )
            }
            className="min-h-[38px] px-3 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-xs sm:text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
          >
            <option value="all">{bn ? 'সব ধরন' : 'All types'}</option>
            <option value="auth">{bn ? 'লগইন ও প্রবেশ' : 'Auth & login'}</option>
            <option value="mess">{bn ? 'মেস' : 'Mess'}</option>
            <option value="user">{bn ? 'ইউজার' : 'User'}</option>
            <option value="tolet">{bn ? 'সিট পোস্ট' : 'To-Let'}</option>
            <option value="feed">{bn ? 'ফিড মডারেশন' : 'Feed moderation'}</option>
            <option value="broadcast">{bn ? 'ঘোষণা' : 'Broadcast'}</option>
            <option value="settings">{bn ? 'অ্যাপ আপডেট' : 'App update'}</option>
            <option value="staff">{bn ? 'স্টাফ' : 'Staff'}</option>
          </select>
        </div>

        {auditLoading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-sm text-[#5B6B62]">
            <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
            <span>অডিট লগ লোড হচ্ছে...</span>
          </div>
        ) : filteredAudit.length === 0 ? (
          <p className="text-sm text-[#5B6B62] py-4">কোনো লগ পাওয়া যায়নি।</p>
        ) : (
          <>
            <div className="divide-y divide-[#E3E9E4]">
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
                          className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            isDenied
                              ? 'bg-[#FEF2F2] text-[#DC2626]'
                              : 'bg-[#EAF4EE] text-[#0B5D3B]'
                          }`}
                        >
                          {PLATFORM_AUDIT_ACTION_LABELS[entry.action] ??
                            entry.action}
                        </span>
                        <span className="font-semibold text-[#14201A] break-all">
                          {entry.actorEmail}
                        </span>
                      </div>
                      {entry.details && (
                        <div className="text-xs text-[#5B6B62] break-words">
                          {entry.details}
                        </div>
                      )}
                      {entry.reason && (
                        <div className="text-xs text-[#92400E] break-words">
                          কারণ: {entry.reason}
                        </div>
                      )}
                    </div>

                    <div className="text-[11px] font-medium text-[#5B6B62] shrink-0 tabular-nums">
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
                  className="min-h-[40px] px-4 rounded-xl bg-[#F7F8F5] hover:bg-[#EAF4EE] border border-[#E3E9E4] text-xs font-bold text-[#14201A] cursor-pointer"
                >
                  আরও লগ দেখুন
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* Confirm Remove Staff Modal */}
      {removingStaff && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#14201A]/55 p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-[#E3E9E4] shadow-xl p-6 space-y-4">
            <h3 className="text-lg font-bold text-[#14201A]">
              স্টাফ সরিয়ে ফেলবেন?
            </h3>
            <p className="text-sm text-[#5B6B62] break-all">
              {removingStaff.email} — সরিয়ে ফেললে সাথে সাথেই তাঁর অ্যাডমিন অ্যাক্সেস বন্ধ হয়ে যাবে।
            </p>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                disabled={removing}
                onClick={() => void handleConfirmRemove()}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {removing && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>সরিয়ে ফেলুন</span>
              </button>
              <button
                type="button"
                disabled={removing}
                onClick={() => setRemovingStaff(null)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] text-sm font-semibold text-[#14201A] cursor-pointer"
              >
                বাতিল
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
