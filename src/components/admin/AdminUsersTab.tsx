import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import { AdminPageHeader } from './AdminPageHeader';
import { DangerConfirmModal } from './DangerConfirmModal';
import { AdminUser360Drawer } from './AdminUser360Drawer';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import {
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
  fetchAllAdminUsersAndMesses,
  setUserDeactivated,
  type AdminMessSummary,
  type AdminUserSummary,
} from '../../lib/adminService';
import { getSafeUiErrorMessage } from '../../lib/authErrors';

interface AdminUsersTabProps {
  actorUid: string;
  actorEmail: string;
  adminRole: PlatformAdminRole;
  initialSelectedUid?: string | null;
  onClearInitialSelection?: () => void;
  onOpenModeration?: () => void;
  onOpenSupport?: () => void;
}

const PAGE_SIZE = 20;

function formatMsDate(ms: number | null, lang: string = 'bn'): string {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'bn-BD', {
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
  onOpenModeration,
  onOpenSupport,
}) => {
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();
  const navigate = useNavigate();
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
  const [roleFilter, setRoleFilter] = useState<'all' | 'manager' | 'member'>(
    'all'
  );
  const [page, setPage] = useState(1);

  // User 360 drawer
  const [selectedUser, setSelectedUser] = useState<AdminUserSummary | null>(
    null
  );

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

  const openUserDetail = (u: AdminUserSummary) => {
    setSelectedUser(u);
  };

  useEffect(() => {
    if (!initialSelectedUid || loading || users.length === 0) return;
    const found = users.find((u) => u.uid === initialSelectedUid);
    if (found) {
      openUserDetail(found);
    }
    onClearInitialSelection?.();
  }, [initialSelectedUid, loading, users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      const status = classifyUserStatus(u);
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (roleFilter === 'manager' && u.currentMessRole !== 'manager') return false;
      if (roleFilter === 'member' && u.currentMessRole !== 'member') return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.currentMessName ?? '').toLowerCase().includes(q)
      );
    });
  }, [users, search, statusFilter, roleFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredUsers.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, roleFilter]);

  const executeToggle = async (reasonText: string) => {
    if (!selectedUser || !canAct || saving || selectedUser.uid === actorUid) return;
    const nextDeactivated = !selectedUser.deactivated;
    if (nextDeactivated && reasonText.trim().length < 3) {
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
        reason: reasonText.trim(),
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
        deactivatedReason: nextDeactivated ? reasonText.trim() : null,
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

  const handleConfirmToggle = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeToggle(reason);
  };

  const executeFeedBan = async (reasonText: string) => {
    if (!selectedUser || !canAct || banSaving || selectedUser.uid === actorUid) return;
    const nextBanned = !selectedUser.feedBanned;
    if (nextBanned && reasonText.trim().length < 3) {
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
        reason: reasonText.trim(),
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
        feedBanReason: nextBanned ? reasonText.trim() : null,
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

  const handleConfirmFeedBan = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeFeedBan(banReason);
  };

  const roleLabel = (role?: string | null) => {
    if (role === 'manager') return bn ? 'ম্যানেজার' : 'Manager';
    if (role === 'member') return bn ? 'সদস্য' : 'Member';
    return '';
  };

  const statusChips: Array<{ id: 'all' | UserLifecycleBucket; bn: string; en: string }> = [
    { id: 'all', bn: 'সব স্ট্যাটাস', en: 'All' },
    { id: 'active', bn: 'সক্রিয়', en: 'Active' },
    { id: 'inactive_30d', bn: 'নিষ্ক্রিয় 30d+', en: 'Inactive 30d+' },
    { id: 'banned', bn: 'ফিডে নিষিদ্ধ', en: 'Feed Banned' },
    { id: 'deactivated', bn: 'অ্যাকাউন্ট বন্ধ', en: 'Disabled' },
  ];

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title={bn ? 'ইউজার' : 'Users'}
        subtitle={
          bn
            ? `মোট ${filteredUsers.length} জন অ্যাপ ইউজার (সর্বমোট ${users.length} জন) · ইমেইল ও ফোন মাস্ক করা (অফলাইন সদস্য আলাদা)`
            : `${filteredUsers.length} shown (${users.length} registered app users) · emails & phones masked`
        }
        actions={
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#13201A] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <RefreshCw
              className={`w-4 h-4 text-[#0B5D3B] dark:text-[#6EE7B7] shrink-0 ${loading ? 'animate-spin' : ''}`}
            />
            <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
          </button>
        }
      />

      {/* Sticky Mobile Status Filter Chips */}
      <div className="sticky top-[calc(var(--env-bar-height)+3.5rem)] lg:static z-20 -mx-4 px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 py-2 lg:py-0 bg-[#F7F8F5]/95 dark:bg-[#0D1612]/95 lg:bg-transparent backdrop-blur-sm lg:backdrop-blur-none border-b border-[#E3E9E4] dark:border-[#24372E] lg:border-none">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {statusChips.map((chip) => {
            const active = statusFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setStatusFilter(chip.id)}
                className={`min-h-[38px] px-3 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                    : 'bg-white dark:bg-[#13201A] border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62] dark:text-[#98ABA0] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24]'
                }`}
              >
                {bn ? chip.bn : chip.en}
              </button>
            );
          })}
        </div>
      </div>

      {/* Search + Mess Role Filter */}
      <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-3.5 sm:p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#5B6B62] dark:text-[#98ABA0] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              bn
                ? 'নাম, মেস বা ইমেইল দিয়ে খুঁজুন...'
                : 'Search by name, mess, or email...'
            }
            className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE] placeholder:text-[#5B6B62] dark:placeholder:text-[#98ABA0] focus:outline-none focus:bg-white dark:focus:bg-[#13201A] focus:border-[#0B5D3B]"
          />
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {(
            [
              { id: 'all', bn: 'সব ভূমিকা', en: 'All roles' },
              { id: 'manager', bn: 'ম্যানেজার', en: 'Manager' },
              { id: 'member', bn: 'সদস্য', en: 'Member' },
            ] as const
          ).map((r) => {
            const active = roleFilter === r.id;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setRoleFilter(r.id)}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#063D27] border-[#063D27] text-white'
                    : 'bg-[#F7F8F5] dark:bg-[#0D1612] border-[#E3E9E4] dark:border-[#24372E] text-[#5B6B62] dark:text-[#98ABA0] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24]'
                }`}
              >
                {bn ? r.bn : r.en}
              </button>
            );
          })}
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="p-4 rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] flex items-center justify-between gap-3 animate-pulse"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="w-10 h-10 rounded-full bg-[#E3E9E4] dark:bg-[#24372E] shrink-0" />
                <div className="space-y-2 flex-1">
                  <div className="h-3.5 w-36 rounded bg-[#E3E9E4] dark:bg-[#24372E]" />
                  <div className="h-3 w-48 max-w-full rounded bg-[#F1F5F2] dark:bg-[#1C2D24]" />
                </div>
              </div>
              <div className="h-6 w-16 rounded-lg bg-[#EAF4EE] dark:bg-[#1C3A2C] shrink-0" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="rounded-2xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-5 flex items-center gap-2.5 text-sm font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : pageItems.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-10 text-center space-y-2.5">
          <Users className="w-9 h-9 text-[#5B6B62] dark:text-[#98ABA0] mx-auto" />
          <p className="text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE]">
            {bn ? 'কোনো ইউজার পাওয়া যায়নি।' : 'No users found.'}
          </p>
          {(statusFilter !== 'all' || roleFilter !== 'all' || search.trim()) && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setStatusFilter('all');
                setRoleFilter('all');
              }}
              className="min-h-[40px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold text-[#0B5D3B] dark:text-[#6EE7B7] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] whitespace-nowrap cursor-pointer"
            >
              {bn ? 'ফিল্টার রিসেট করুন' : 'Reset filters'}
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop Table with sticky header */}
          <div className="hidden lg:block rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft overflow-hidden">
            <div className="max-h-[66dvh] overflow-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-[#F7F8F5] dark:bg-[#0D1612] border-b border-[#E3E9E4] dark:border-[#24372E]">
                  <tr className="text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0]">
                    <th className="py-3.5 px-4">{bn ? 'নাম ও যোগাযোগ (মাস্ক)' : 'Name & Contact'}</th>
                    <th className="py-3.5 px-4">{bn ? 'বর্তমান মেস ও ভূমিকা' : 'Current Mess & Role'}</th>
                    <th className="py-3.5 px-4">{bn ? 'যোগদান' : 'Joined'}</th>
                    <th className="py-3.5 px-4">{bn ? 'শেষ সক্রিয়' : 'Last Active'}</th>
                    <th className="py-3.5 px-4">{bn ? 'স্ট্যাটাস' : 'Status'}</th>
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
                              <span className="rounded-md bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] px-2 py-0.5 text-[10px] font-bold">
                                {bn ? 'আপনি' : 'You'}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                            {maskEmailForDisplay(u.email)} ·{' '}
                            {maskPhoneForDisplay(u.phone, lang)}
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
                          {formatMsDate(u.createdAtMs, lang)}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                          {formatMsDate(u.lastActiveAtMs, lang)}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center rounded-md px-2.5 py-0.5 text-xs font-bold ${getUserStatusBadgeClass(status)}`}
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
          </div>

          {/* Mobile Compact Cards */}
          <div className="lg:hidden space-y-2.5">
            {pageItems.map((u) => {
              const status = classifyUserStatus(u);
              return (
                <button
                  key={u.uid}
                  type="button"
                  onClick={() => void openUserDetail(u)}
                  className="w-full rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 text-left space-y-2.5 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] flex items-center gap-1.5 min-w-0">
                        <span className="truncate">{u.name}</span>
                        {u.uid === actorUid && (
                          <span className="rounded-md bg-[#EAF4EE] dark:bg-[#1B2C24] text-[#0B5D3B] dark:text-[#6EE7B7] px-1.5 py-0.5 text-[10px] font-bold shrink-0">
                            {bn ? 'আপনি' : 'You'}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] truncate tabular-nums">
                        {maskEmailForDisplay(u.email)} ·{' '}
                        {maskPhoneForDisplay(u.phone, lang)}
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold shrink-0 ${getUserStatusBadgeClass(status)}`}
                    >
                      {getUserStatusLabel(status, lang)}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-2.5 text-xs tabular-nums">
                    <div className="col-span-2 min-w-0">
                      <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'বর্তমান মেস' : 'Current Mess'}
                      </div>
                      <div className="font-semibold text-[#0B5D3B] dark:text-[#6EE7B7] truncate">
                        {u.currentMessName
                          ? `${u.currentMessName} (${roleLabel(u.currentMessRole)})`
                          : '—'}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'যোগদান' : 'Joined'}
                      </div>
                      <div className="font-medium text-[#14201A] dark:text-[#ECF3EE]">
                        {formatMsDate(u.createdAtMs, lang)}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'শেষ সক্রিয়' : 'Last Active'}
                      </div>
                      <div className="font-medium text-[#14201A] dark:text-[#ECF3EE]">
                        {formatMsDate(u.lastActiveAtMs, lang)}
                      </div>
                    </div>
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
                  className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>{bn ? 'আগের' : 'Prev'}</span>
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] text-xs font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                >
                  <span>{bn ? 'পরের' : 'Next'}</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* User 360 Drawer */}
      {selectedUser && (
        <AdminUser360Drawer
          user={selectedUser}
          messesById={messesById}
          actorUid={actorUid}
          actorEmail={actorEmail}
          canAct={canAct}
          onClose={() => setSelectedUser(null)}
          onOpenModeration={() => {
            setSelectedUser(null);
            if (onOpenModeration) onOpenModeration();
            else navigate('/admin/to-let');
          }}
          onOpenSupport={() => {
            setSelectedUser(null);
            if (onOpenSupport) onOpenSupport();
            else navigate('/admin/support');
          }}
          onOpenViewAs={(messId, targetUid, targetName) => {
            const params = new URLSearchParams({
              uid: targetUid,
              name: targetName,
              from: 'users',
            });
            navigate(`/admin/view-as/${messId}/member?${params.toString()}`);
          }}
          onRequestToggleStatus={() => {
            setReason('');
            setModalError(null);
            setStatusModalOpen(true);
          }}
          onRequestToggleFeedBan={() => {
            setBanReason('');
            setBanError(null);
            setBanModalOpen(true);
          }}
        />
      )}

      {/* Confirm Disable (Type-to-confirm) / Enable Account Modal */}
      {statusModalOpen && selectedUser && !selectedUser.deactivated && (
        <DangerConfirmModal
          open
          title={bn ? 'অ্যাকাউন্ট নিষ্ক্রিয় করবেন?' : 'Disable this account?'}
          description={
            bn
              ? `${selectedUser.name} নিষ্ক্রিয় হলে অ্যাপ ব্যবহার করতে পারবেন না, তবে তাঁর কোনো ডেটা মুছে যাবে না। অডিট লগে সংরক্ষিত থাকবে।`
              : `${selectedUser.name} will lose access, with all records preserved and logged in the audit log.`
          }
          confirmWord="DISABLE"
          requireReason
          busy={saving}
          error={modalError}
          confirmLabel={bn ? 'নিষ্ক্রিয় করুন' : 'Disable Account'}
          onCancel={() => setStatusModalOpen(false)}
          onConfirm={(r) => executeToggle(r)}
        />
      )}

      {statusModalOpen && selectedUser && selectedUser.deactivated && (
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
              {bn ? 'অ্যাকাউন্ট পুনরায় সক্রিয় করবেন?' : 'Re-enable this account?'}
            </h3>
            <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0]">
              {bn
                ? `${selectedUser.name} আবার স্বাভাবিকভাবে অ্যাপ ব্যবহার করতে পারবেন।`
                : `${selectedUser.name} will regain normal access to the app.`}
            </p>
            {modalError && (
              <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
                {modalError}
              </div>
            )}
            <input
              type="text"
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={bn ? 'কারণ (ঐচ্ছিক)...' : 'Reason (optional)...'}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE]"
            />
            <div className="flex gap-2.5 pt-1">
              <button
                type="submit"
                disabled={saving}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bn ? 'নিশ্চিত করুন' : 'Confirm'}</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => setStatusModalOpen(false)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] whitespace-nowrap cursor-pointer"
              >
                {bn ? 'বাতিল' : 'Cancel'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Feed Ban (Type-to-confirm) / Unban Modal */}
      {banModalOpen && selectedUser && !selectedUser.feedBanned && (
        <DangerConfirmModal
          open
          title={bn ? 'ফিড থেকে নিষিদ্ধ করবেন?' : 'Ban user from feed?'}
          description={
            bn
              ? 'এতে শুধু ফিড পোস্ট/মন্তব্য বন্ধ হবে — তাঁর মেসের হিসাব স্বাভাবিক থাকবে। অডিট লগে সংরক্ষিত হবে।'
              : 'This only blocks feed posts and comments — mess hisab remains unaffected. Audited.'
          }
          confirmWord="BAN"
          tone="warning"
          requireReason
          busy={banSaving}
          error={banError}
          confirmLabel={bn ? 'নিষিদ্ধ করুন' : 'Ban from Feed'}
          onCancel={() => setBanModalOpen(false)}
          onConfirm={(r) => executeFeedBan(r)}
        />
      )}

      {banModalOpen && selectedUser && selectedUser.feedBanned && (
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
              {bn ? 'ফিড নিষেধাজ্ঞা প্রত্যাহার করবেন?' : 'Lift feed ban?'}
            </h3>
            <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0]">
              {bn
                ? `${selectedUser.name} পুনরায় ফিডে পোস্ট ও মন্তব্য করতে পারবেন।`
                : `${selectedUser.name} will be able to post and comment again.`}
            </p>
            {banError && (
              <div className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626] dark:text-[#FCA5A5]">
                {banError}
              </div>
            )}
            <input
              type="text"
              maxLength={300}
              value={banReason}
              onChange={(e) => setBanReason(e.target.value)}
              placeholder={bn ? 'কারণ (ঐচ্ছিক)...' : 'Reason (optional)...'}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE]"
            />
            <div className="flex gap-2.5 pt-1">
              <button
                type="submit"
                disabled={banSaving}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                {banSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bn ? 'নিশ্চিত করুন' : 'Confirm'}</span>
              </button>
              <button
                type="button"
                disabled={banSaving}
                onClick={() => setBanModalOpen(false)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] whitespace-nowrap cursor-pointer"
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
