import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Building2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldOff,
  Users,
  X,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import {
  isSuperAdminEmail,
  maskEmailForDisplay,
  maskPhoneForDisplay,
  type PlatformAdminRole,
} from '../../lib/adminConfig';
import { canPerformManagerAdminAction } from '../../lib/adminEngine';
import {
  classifyUserStatus,
  getUserStatusBadgeClass,
  getUserStatusLabel,
  type UserLifecycleBucket,
} from '../../lib/adminIntelligenceEngine';
import {
  adminSetFeedBanUser,
  fetchAdminUserMemberships,
  fetchAllAdminUsersAndMesses,
  setUserDeactivated,
  type AdminMessSummary,
  type AdminUserMembershipItem,
  type AdminUserSummary,
} from '../../lib/adminService';
import { getSafeUiErrorMessage } from '../../lib/authErrors';

interface AdminUsersTabProps {
  actorUid: string;
  actorEmail: string;
  adminRole: PlatformAdminRole;
  initialSelectedUid?: string | null;
  onClearInitialSelection?: () => void;
}

const PAGE_SIZE = 20;

function formatMsDate(ms: number | null): string {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(ms));
  } catch {
    return '—';
  }
}

export const AdminUsersTab: React.FC<AdminUsersTabProps> = ({
  actorUid,
  actorEmail,
  adminRole,
  initialSelectedUid,
  onClearInitialSelection,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();
  const canAct = canPerformManagerAdminAction(adminRole);

  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [messesById, setMessesById] = useState<Map<string, AdminMessSummary>>(
    new Map()
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | UserLifecycleBucket>(
    'all'
  );
  const [page, setPage] = useState(1);

  // User detail modal
  const [selectedUser, setSelectedUser] = useState<AdminUserSummary | null>(
    null
  );
  const [memberships, setMemberships] = useState<AdminUserMembershipItem[]>([]);
  const [membershipsLoading, setMembershipsLoading] = useState(false);

  // Account Disable / Enable modal
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Feed Ban / Unban modal
  const [banModalOpen, setBanModalOpen] = useState(false);
  const [banReason, setBanReason] = useState('');
  const [banSaving, setBanSaving] = useState(false);
  const [banError, setBanError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAllAdminUsersAndMesses();
      setUsers(res.users);
      const mMap = new Map<string, AdminMessSummary>();
      for (const m of res.messes) mMap.set(m.id, m);
      setMessesById(mMap);
    } catch (err) {
      console.error('Failed to load users:', err);
      setError(
        bn ? 'ইউজার তালিকা লোড করা যায়নি।' : 'Failed to load user list.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const openUserDetail = async (
    u: AdminUserSummary,
    mMap: Map<string, AdminMessSummary> = messesById
  ) => {
    setSelectedUser(u);
    setMemberships([]);
    setMembershipsLoading(true);
    try {
      const list = await fetchAdminUserMemberships(u.uid, mMap);
      setMemberships(list);
    } catch {
      setMemberships([]);
    } finally {
      setMembershipsLoading(false);
    }
  };

  useEffect(() => {
    if (!initialSelectedUid || loading || users.length === 0) return;
    const found = users.find((u) => u.uid === initialSelectedUid);
    if (found) {
      void openUserDetail(found, messesById);
    }
    onClearInitialSelection?.();
  }, [initialSelectedUid, loading, users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      const status = classifyUserStatus(u);
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.currentMessName ?? '').toLowerCase().includes(q)
      );
    });
  }, [users, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredUsers.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter]);

  const isTargetProtected = (u: AdminUserSummary): boolean =>
    u.uid === actorUid || isSuperAdminEmail(u.email);

  const handleConfirmToggle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser || !canAct || saving) return;
    const nextDeactivated = !selectedUser.deactivated;
    if (nextDeactivated && reason.trim().length < 3) {
      setModalError(
        bn
          ? 'নিষ্ক্রিয় করার কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।'
          : 'Please provide a reason (at least 3 characters).'
      );
      return;
    }

    setSaving(true);
    setModalError(null);
    try {
      await setUserDeactivated({
        targetUser: selectedUser,
        deactivated: nextDeactivated,
        reason: reason.trim(),
        actorUid,
        actorEmail,
      });
      showToast(
        nextDeactivated
          ? bn
            ? 'অ্যাকাউন্ট নিষ্ক্রিয় করা হয়েছে।'
            : 'Account disabled.'
          : bn
            ? 'অ্যাকাউন্ট পুনরায় সক্রিয় করা হয়েছে।'
            : 'Account re-enabled.'
      );
      setStatusModalOpen(false);
      setReason('');
      setSelectedUser({
        ...selectedUser,
        deactivated: nextDeactivated,
        deactivatedReason: nextDeactivated ? reason.trim() : null,
      });
      await loadData();
    } catch (err) {
      setModalError(
        getSafeUiErrorMessage(
          err,
          bn ? 'পরিবর্তন সংরক্ষণ করা যায়নি।' : 'Could not save changes.'
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmFeedBan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser || !canAct || banSaving) return;
    const nextBanned = !selectedUser.feedBanned;
    if (nextBanned && banReason.trim().length < 3) {
      setBanError(
        bn
          ? 'ফিডে নিষিদ্ধ করার কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।'
          : 'Please enter a reason (at least 3 characters).'
      );
      return;
    }
    setBanSaving(true);
    setBanError(null);
    try {
      await adminSetFeedBanUser({
        targetUid: selectedUser.uid,
        targetName: selectedUser.name,
        banned: nextBanned,
        reason: banReason.trim(),
        adminEmail: actorEmail,
        adminUid: actorUid,
      });
      showToast(
        nextBanned
          ? bn
            ? 'ব্যবহারকারীকে ফিড থেকে নিষিদ্ধ করা হয়েছে।'
            : 'User banned from feed.'
          : bn
            ? 'ফিড নিষেধাজ্ঞা প্রত্যাহার করা হয়েছে।'
            : 'Feed ban lifted.'
      );
      setBanModalOpen(false);
      setBanReason('');
      setSelectedUser({
        ...selectedUser,
        feedBanned: nextBanned,
        feedBanReason: nextBanned ? banReason.trim() : null,
      });
      await loadData();
    } catch (err) {
      setBanError(
        getSafeUiErrorMessage(
          err,
          bn ? 'ফিড স্ট্যাটাস পরিবর্তন করা যায়নি।' : 'Could not update feed ban.'
        )
      );
    } finally {
      setBanSaving(false);
    }
  };

  const roleLabel = (role?: string | null) => {
    if (role === 'manager') return bn ? 'ম্যানেজার' : 'Manager';
    if (role === 'member') return bn ? 'সদস্য' : 'Member';
    return '';
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#14201A] dark:text-[#ECF3EE]">
            {bn ? 'ইউজার' : 'Users'}
          </h1>
          <p className="text-xs sm:text-sm text-[#5B6B62] dark:text-[#98ABA0] tabular-nums mt-0.5">
            {bn
              ? `মোট ${filteredUsers.length} জন ইউজার (সর্বমোট ${users.length} জন) · ইমেইল ও ফোন মাস্ক করা`
              : `${filteredUsers.length} shown (${users.length} total) · emails & phones masked`}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          className="min-h-[40px] px-3.5 rounded-xl bg-white dark:bg-[#13201A] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-4 h-4 text-[#0B5D3B]" />
          <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
        </button>
      </div>

      {/* Search + Status Filter */}
      <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#5B6B62] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              bn
                ? 'নাম, মেস বা ইমেইল দিয়ে খুঁজুন...'
                : 'Search by name, mess, or email...'
            }
            className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:bg-white dark:focus:bg-[#13201A] focus:border-[#0B5D3B]"
          />
        </div>

        <select
          aria-label={bn ? 'ইউজার স্ট্যাটাস ফিল্টার' : 'Filter by status'}
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'all' | UserLifecycleBucket)
          }
          className="min-h-[44px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
        >
          <option value="all">{bn ? 'সব স্ট্যাটাস' : 'All statuses'}</option>
          <option value="active">{bn ? 'সক্রিয়' : 'Active'}</option>
          <option value="inactive_30d">
            {bn ? 'নিষ্ক্রিয় 30d+' : 'Inactive 30d+'}
          </option>
          <option value="banned">{bn ? 'ফিডে নিষিদ্ধ' : 'Feed Banned'}</option>
          <option value="deactivated">
            {bn ? 'অ্যাকাউন্ট বন্ধ' : 'Disabled'}
          </option>
        </select>
      </div>

      {/* Content */}
      {loading ? (
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-10 flex items-center justify-center gap-2 text-sm text-[#5B6B62]">
          <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
          <span>{bn ? 'ইউজার তালিকা লোড হচ্ছে...' : 'Loading users...'}</span>
        </div>
      ) : error ? (
        <div className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/25 p-5 flex items-center gap-2.5 text-sm font-semibold text-[#DC2626]">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : pageItems.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-10 text-center space-y-2">
          <Users className="w-8 h-8 text-[#5B6B62] mx-auto" />
          <p className="text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE]">
            {bn ? 'কোনো ইউজার পাওয়া যায়নি।' : 'No users found.'}
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden lg:block rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F7F8F5] dark:bg-[#0D1612] border-b border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0]">
                  <th className="py-3 px-4">{bn ? 'নাম ও যোগাযোগ (মাস্ক)' : 'Name & Contact'}</th>
                  <th className="py-3 px-4">{bn ? 'বর্তমান মেস ও ভূমিকা' : 'Current Mess & Role'}</th>
                  <th className="py-3 px-4">{bn ? 'যোগদান' : 'Joined'}</th>
                  <th className="py-3 px-4">{bn ? 'শেষ সক্রিয়' : 'Last Active'}</th>
                  <th className="py-3 px-4">{bn ? 'স্ট্যাটাস' : 'Status'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E9E4] dark:divide-[#24372E] text-sm">
                {pageItems.map((u) => {
                  const status = classifyUserStatus(u);
                  return (
                    <tr
                      key={u.uid}
                      onClick={() => void openUserDetail(u)}
                      className="hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] cursor-pointer transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-1.5">
                          <span>{u.name}</span>
                          {u.uid === actorUid && (
                            <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2 py-0.5 text-[10px] font-bold">
                              {bn ? 'আপনি' : 'You'}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                          {maskEmailForDisplay(u.email)} ·{' '}
                          {maskPhoneForDisplay(u.phone)}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#14201A] dark:text-[#ECF3EE]">
                        {u.currentMessName ? (
                          <div>
                            <div className="font-semibold truncate max-w-[180px]">
                              {u.currentMessName}
                            </div>
                            <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                              {roleLabel(u.currentMessRole)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[#5B6B62] dark:text-[#98ABA0]">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                        {formatMsDate(u.createdAtMs)}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                        {formatMsDate(u.lastActiveAtMs)}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${getUserStatusBadgeClass(status)}`}
                        >
                          {getUserStatusLabel(status, lang)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="lg:hidden space-y-2.5">
            {pageItems.map((u) => {
              const status = classifyUserStatus(u);
              return (
                <button
                  key={u.uid}
                  type="button"
                  onClick={() => void openUserDetail(u)}
                  className="w-full rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 text-left space-y-2 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                        {u.name}
                      </div>
                      <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] truncate tabular-nums">
                        {maskEmailForDisplay(u.email)} · {maskPhoneForDisplay(u.phone)}
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold shrink-0 ${getUserStatusBadgeClass(status)}`}
                    >
                      {getUserStatusLabel(status, lang)}
                    </span>
                  </div>
                  {u.currentMessName && (
                    <div className="text-xs font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] truncate">
                      {u.currentMessName} ({roleLabel(u.currentMessRole)})
                    </div>
                  )}
                  <div className="flex items-center justify-between text-xs text-[#5B6B62] dark:text-[#98ABA0] pt-1 border-t border-[#E3E9E4] dark:border-[#24372E] tabular-nums">
                    <span>
                      {bn ? 'যোগদান:' : 'Joined:'} {formatMsDate(u.createdAtMs)}
                    </span>
                    <span>
                      {bn ? 'শেষ সক্রিয়:' : 'Active:'} {formatMsDate(u.lastActiveAtMs)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                {bn
                  ? `পৃষ্ঠা ${safePage} / ${totalPages}`
                  : `Page ${safePage} / ${totalPages}`}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>{bn ? 'আগের' : 'Prev'}</span>
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <span>{bn ? 'পরের' : 'Next'}</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* User Detail Modal */}
      {selectedUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={bn ? 'ইউজারের বিস্তারিত' : 'User details'}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/50 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedUser(null);
          }}
        >
          <div className="w-full sm:max-w-lg max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E9E4] dark:border-[#24372E] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                  {selectedUser.name}
                </h2>
                <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0] truncate tabular-nums">
                  {maskEmailForDisplay(selectedUser.email)} ·{' '}
                  {maskPhoneForDisplay(selectedUser.phone)}
                </p>
              </div>
              <button
                type="button"
                aria-label={bn ? 'বন্ধ করুন' : 'Close'}
                onClick={() => setSelectedUser(null)}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] text-[#5B6B62] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] px-3 py-2 text-xs font-medium text-[#063D27] dark:text-[#A7F3D0] flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {bn
                    ? 'শুধু দেখার জন্য — পূর্ণ ইমেইল, ফোন, হিসাব ও চ্যাট অ্যাডমিনের কাছে গোপন থাকে।'
                    : 'Read-only metadata — full email, phone, hisab, and private chats remain hidden.'}
                </span>
              </div>

              {selectedUser.deactivated && (
                <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/30 p-3.5 text-sm text-[#991B1B] space-y-1">
                  <div className="font-bold">
                    {bn ? 'এই অ্যাকাউন্টটি নিষ্ক্রিয়' : 'Account is disabled'}
                  </div>
                  {selectedUser.deactivatedReason && (
                    <div className="text-xs">
                      {bn ? 'কারণ:' : 'Reason:'} {selectedUser.deactivatedReason}
                    </div>
                  )}
                </div>
              )}

              {selectedUser.feedBanned && (
                <div className="rounded-xl bg-[#FFF7ED] border border-[#F97316]/35 p-3.5 text-sm text-[#9A3412] space-y-1">
                  <div className="font-bold">
                    {bn
                      ? 'এই ইউজার ফিড থেকে নিষিদ্ধ'
                      : 'User is banned from the feed'}
                  </div>
                  {selectedUser.feedBanReason && (
                    <div className="text-xs">
                      {bn ? 'কারণ:' : 'Reason:'} {selectedUser.feedBanReason}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-3 gap-2.5 text-xs tabular-nums">
                <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                  <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn ? 'যোগদান' : 'Joined'}
                  </div>
                  <div className="font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                    {formatMsDate(selectedUser.createdAtMs)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                  <div className="text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn ? 'শেষ সক্রিয়' : 'Last Active'}
                  </div>
                  <div className="font-bold text-[#14201A] dark:text-[#ECF3EE] mt-0.5">
                    {formatMsDate(selectedUser.lastActiveAtMs)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] p-3">
                  <div className="text-[#0B5D3B] dark:text-[#A7F3D0]">
                    {bn ? 'থাকা মেস' : 'Messes Lived'}
                  </div>
                  <div className="font-bold text-[#0B5D3B] dark:text-[#ECF3EE] mt-0.5 text-base">
                    {membershipsLoading ? '…' : memberships.length}
                  </div>
                </div>
              </div>

              {/* Joined Messes */}
              <div className="rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-2.5">
                <h3 className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-[#0B5D3B]" />
                  <span>
                    {bn
                      ? `যুক্ত মেসসমূহ (${memberships.length})`
                      : `Messes Lived (${memberships.length})`}
                  </span>
                </h3>

                {membershipsLoading ? (
                  <div className="py-4 flex items-center gap-2 text-xs text-[#5B6B62]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#0B5D3B]" />
                    <span>{bn ? 'লোড হচ্ছে...' : 'Loading...'}</span>
                  </div>
                ) : memberships.length === 0 ? (
                  <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                    {bn ? 'এখনো কোনো মেসে যুক্ত হননি।' : 'No mess history yet.'}
                  </p>
                ) : (
                  <div className="divide-y divide-[#E3E9E4] dark:divide-[#24372E]">
                    {memberships.map((item) => (
                      <div
                        key={item.messId}
                        className="py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                            {item.messName}
                          </div>
                          <div className="text-[#5B6B62] dark:text-[#98ABA0] truncate">
                            {item.messArea || (bn ? 'এলাকা নেই' : 'No area')} ·{' '}
                            {formatMsDate(item.joinedAtMs)}
                          </div>
                        </div>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold shrink-0 ${
                            item.role === 'manager'
                              ? 'bg-[#EAF4EE] text-[#0B5D3B]'
                              : 'bg-[#F1F5F2] text-[#5B6B62]'
                          }`}
                        >
                          {roleLabel(item.role)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Moderator / Super Admin Actions */}
              {canAct && (
                <div className="pt-2 border-t border-[#E3E9E4] dark:border-[#24372E] space-y-2.5">
                  {isTargetProtected(selectedUser) ? (
                    <p className="text-xs font-medium text-[#5B6B62] dark:text-[#98ABA0] bg-[#F7F8F5] dark:bg-[#0D1612] rounded-xl p-3">
                      {bn
                        ? 'নিজের অ্যাকাউন্ট অথবা সুপার অ্যাডমিন অ্যাকাউন্ট পরিবর্তন করা যায় না।'
                        : 'You cannot ban or disable yourself or a Super Admin account.'}
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setBanReason('');
                          setBanError(null);
                          setBanModalOpen(true);
                        }}
                        className={`min-h-[44px] px-4 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                          selectedUser.feedBanned
                            ? 'bg-[#EAF4EE] hover:bg-[#D5ECDE] text-[#0B5D3B]'
                            : 'bg-[#FFF7ED] hover:bg-[#FFEDD5] text-[#C2410C] border border-[#F97316]/35'
                        }`}
                      >
                        <Ban className="w-4 h-4" />
                        <span>
                          {selectedUser.feedBanned
                            ? bn
                              ? 'ফিড আনব্যান'
                              : 'Unban Feed'
                            : bn
                              ? 'ফিড ব্যান'
                              : 'Ban Feed'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setReason('');
                          setModalError(null);
                          setStatusModalOpen(true);
                        }}
                        className={`min-h-[44px] px-4 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                          selectedUser.deactivated
                            ? 'bg-[#0B5D3B] hover:bg-[#063D27] text-white'
                            : 'bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] border border-[#DC2626]/25'
                        }`}
                      >
                        {selectedUser.deactivated ? (
                          <>
                            <ShieldCheck className="w-4 h-4" />
                            <span>
                              {bn ? 'অ্যাকাউন্ট চালু' : 'Enable Account'}
                            </span>
                          </>
                        ) : (
                          <>
                            <ShieldOff className="w-4 h-4" />
                            <span>
                              {bn ? 'অ্যাকাউন্ট বন্ধ' : 'Disable Account'}
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirm Disable/Enable Account Modal */}
      {statusModalOpen && selectedUser && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#14201A]/55 p-4"
        >
          <form
            onSubmit={handleConfirmToggle}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {selectedUser.deactivated
                ? bn
                  ? 'অ্যাকাউন্ট পুনরায় সক্রিয় করবেন?'
                  : 'Re-enable this account?'
                : bn
                  ? 'অ্যাকাউন্ট নিষ্ক্রিয় করবেন?'
                  : 'Disable this account?'}
            </h3>
            <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0]">
              {selectedUser.deactivated
                ? bn
                  ? `${selectedUser.name} আবার স্বাভাবিকভাবে অ্যাপ ব্যবহার করতে পারবেন।`
                  : `${selectedUser.name} will regain normal access to the app.`
                : bn
                  ? `${selectedUser.name} নিষ্ক্রিয় হলে অ্যাপ ব্যবহার করতে পারবেন না, তবে তাঁর কোনো ডেটা মুছে যাবে না। অডিট লগে সংরক্ষিত থাকবে।`
                  : `${selectedUser.name} will lose access, with all records preserved and logged in the audit log.`}
            </p>

            {modalError && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626]">
                {modalError}
              </div>
            )}

            <div>
              <label
                htmlFor="user-status-reason"
                className="block text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-1.5"
              >
                {bn ? 'কারণ' : 'Reason'}{' '}
                {selectedUser.deactivated
                  ? bn
                    ? '(ঐচ্ছিক)'
                    : '(optional)'
                  : bn
                    ? '(বাধ্যতামূলক)'
                    : '(required)'}
              </label>
              <input
                id="user-status-reason"
                type="text"
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={bn ? 'কারণ লিখুন...' : 'Enter reason...'}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="submit"
                disabled={saving}
                className={`flex-1 min-h-[44px] px-4 rounded-xl text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 ${
                  selectedUser.deactivated
                    ? 'bg-[#0B5D3B] hover:bg-[#063D27]'
                    : 'bg-[#DC2626] hover:bg-[#B91C1C]'
                }`}
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bn ? 'নিশ্চিত করুন' : 'Confirm'}</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => setStatusModalOpen(false)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold cursor-pointer"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Feed Ban / Unban Modal */}
      {banModalOpen && selectedUser && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#14201A]/55 p-4"
        >
          <form
            onSubmit={handleConfirmFeedBan}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {selectedUser.feedBanned
                ? bn
                  ? 'ফিড নিষেধাজ্ঞা প্রত্যাহার করবেন?'
                  : 'Lift feed ban?'
                : bn
                  ? 'ফিড থেকে নিষিদ্ধ করবেন?'
                  : 'Ban user from feed?'}
            </h3>
            <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0]">
              {selectedUser.feedBanned
                ? bn
                  ? `${selectedUser.name} পুনরায় ফিডে পোস্ট ও মন্তব্য করতে পারবেন।`
                  : `${selectedUser.name} will be able to post and comment again.`
                : bn
                  ? 'এতে শুধু ফিড পোস্ট/মন্তব্য বন্ধ হবে — তাঁর মেসের হিসাব স্বাভাবিক থাকবে।'
                  : 'This only blocks feed posts and comments — mess hisab remains unaffected.'}
            </p>

            {banError && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626]">
                {banError}
              </div>
            )}

            <div>
              <label
                htmlFor="user-feed-ban-reason"
                className="block text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-1.5"
              >
                {bn ? 'কারণ' : 'Reason'}{' '}
                {selectedUser.feedBanned
                  ? bn
                    ? '(ঐচ্ছিক)'
                    : '(optional)'
                  : bn
                    ? '(বাধ্যতামূলক)'
                    : '(required)'}
              </label>
              <input
                id="user-feed-ban-reason"
                type="text"
                maxLength={300}
                value={banReason}
                onChange={(e) => setBanReason(e.target.value)}
                placeholder={bn ? 'কারণ লিখুন...' : 'Enter reason...'}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="submit"
                disabled={banSaving}
                className={`flex-1 min-h-[44px] px-4 rounded-xl text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 ${
                  selectedUser.feedBanned
                    ? 'bg-[#0B5D3B] hover:bg-[#063D27]'
                    : 'bg-[#F97316] hover:bg-[#EA580C]'
                }`}
              >
                {banSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bn ? 'নিশ্চিত করুন' : 'Confirm'}</span>
              </button>
              <button
                type="button"
                disabled={banSaving}
                onClick={() => setBanModalOpen(false)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold cursor-pointer"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
