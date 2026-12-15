import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldOff,
  Users,
  X,
} from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import {
  isSuperAdminEmail,
  type PlatformAdminRole,
} from '../../lib/adminConfig';
import { canPerformManagerAdminAction } from '../../lib/adminEngine';
import {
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
  const { showToast } = useToast();
  const canAct = canPerformManagerAdminAction(adminRole);

  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [messesById, setMessesById] = useState<Map<string, AdminMessSummary>>(
    new Map()
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>(
    'all'
  );
  const [page, setPage] = useState(1);

  // User detail modal
  const [selectedUser, setSelectedUser] = useState<AdminUserSummary | null>(
    null
  );
  const [memberships, setMemberships] = useState<AdminUserMembershipItem[]>([]);
  const [membershipsLoading, setMembershipsLoading] = useState(false);

  // Deactivate / Reactivate modal
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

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
      setError('ইউজার তালিকা লোড করা যায়নি।');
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
      if (statusFilter === 'active' && u.deactivated) return false;
      if (statusFilter === 'inactive' && !u.deactivated) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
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
      setModalError('নিষ্ক্রিয় করার কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।');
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
          ? 'অ্যাকাউন্ট নিষ্ক্রিয় করা হয়েছে।'
          : 'অ্যাকাউন্ট পুনরায় সক্রিয় করা হয়েছে।'
      );
      setStatusModalOpen(false);
      setReason('');
      const updated: AdminUserSummary = {
        ...selectedUser,
        deactivated: nextDeactivated,
        deactivatedReason: nextDeactivated ? reason.trim() : null,
      };
      setSelectedUser(updated);
      await loadData();
    } catch (err) {
      setModalError(
        getSafeUiErrorMessage(err, 'পরিবর্তন সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#14201A]">ইউজার</h1>
          <p className="text-xs sm:text-sm text-[#5B6B62] tabular-nums mt-0.5">
            মোট {filteredUsers.length} জন ইউজার (সর্বমোট {users.length} জন)
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          className="min-h-[40px] px-3.5 rounded-xl bg-white hover:bg-[#EAF4EE] border border-[#E3E9E4] text-sm font-semibold text-[#14201A] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-4 h-4 text-[#0B5D3B]" />
          <span>রিফ্রেশ</span>
        </button>
      </div>

      {/* Search + Status Filter */}
      <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#5B6B62] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="নাম বা ইমেইল দিয়ে খুঁজুন..."
            className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:bg-white focus:border-[#0B5D3B]"
          />
        </div>

        <select
          aria-label="ইউজার স্ট্যাটাস ফিল্টার"
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')
          }
          className="min-h-[44px] px-3 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
        >
          <option value="all">সব স্ট্যাটাস</option>
          <option value="active">সক্রিয়</option>
          <option value="inactive">নিষ্ক্রিয়</option>
        </select>
      </div>

      {/* Content */}
      {loading ? (
        <div className="rounded-2xl bg-white border border-[#E3E9E4] p-10 flex items-center justify-center gap-2 text-sm text-[#5B6B62]">
          <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
          <span>ইউজার তালিকা লোড হচ্ছে...</span>
        </div>
      ) : error ? (
        <div className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/25 p-5 flex items-center gap-2.5 text-sm font-semibold text-[#DC2626]">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : pageItems.length === 0 ? (
        <div className="rounded-2xl bg-white border border-[#E3E9E4] p-10 text-center space-y-2">
          <Users className="w-8 h-8 text-[#5B6B62] mx-auto" />
          <p className="text-sm font-semibold text-[#14201A]">
            কোনো ইউজার পাওয়া যায়নি।
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden lg:block rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F7F8F5] border-b border-[#E3E9E4] text-xs font-bold text-[#5B6B62]">
                  <th className="py-3 px-4">নাম ও ইমেইল</th>
                  <th className="py-3 px-4">যোগদানের তারিখ</th>
                  <th className="py-3 px-4">শেষ সক্রিয়</th>
                  <th className="py-3 px-4">স্ট্যাটাস</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E9E4] text-sm">
                {pageItems.map((u) => (
                  <tr
                    key={u.uid}
                    onClick={() => void openUserDetail(u)}
                    className="hover:bg-[#F7F8F5] cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-[#14201A] flex items-center gap-1.5">
                        <span>{u.name}</span>
                        {u.uid === actorUid && (
                          <span className="rounded-full bg-[#EAF4EE] text-[#0B5D3B] px-2 py-0.5 text-[10px] font-bold">
                            আপনি
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#5B6B62]">{u.email}</div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#5B6B62] tabular-nums">
                      {formatMsDate(u.createdAtMs)}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#5B6B62] tabular-nums">
                      {formatMsDate(u.lastActiveAtMs)}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          u.deactivated
                            ? 'bg-[#FEF2F2] text-[#DC2626]'
                            : 'bg-[#EAF4EE] text-[#0B5D3B]'
                        }`}
                      >
                        {u.deactivated ? 'নিষ্ক্রিয়' : 'সক্রিয়'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="lg:hidden space-y-2.5">
            {pageItems.map((u) => (
              <button
                key={u.uid}
                type="button"
                onClick={() => void openUserDetail(u)}
                className="w-full rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 text-left space-y-2 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#14201A] truncate">
                      {u.name}
                    </div>
                    <div className="text-xs text-[#5B6B62] truncate">
                      {u.email}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold shrink-0 ${
                      u.deactivated
                        ? 'bg-[#FEF2F2] text-[#DC2626]'
                        : 'bg-[#EAF4EE] text-[#0B5D3B]'
                    }`}
                  >
                    {u.deactivated ? 'নিষ্ক্রিয়' : 'সক্রিয়'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-[#5B6B62] pt-1 border-t border-[#E3E9E4] tabular-nums">
                  <span>যোগদান: {formatMsDate(u.createdAtMs)}</span>
                  <span>শেষ সক্রিয়: {formatMsDate(u.lastActiveAtMs)}</span>
                </div>
              </button>
            ))}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-[#5B6B62] tabular-nums">
                পৃষ্ঠা {safePage} / {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="min-h-[38px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>আগের</span>
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="min-h-[38px] px-3 rounded-xl bg-white border border-[#E3E9E4] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <span>পরের</span>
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
          aria-label="ইউজারের বিস্তারিত"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/50 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedUser(null);
          }}
        >
          <div className="w-full sm:max-w-lg max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-[#14201A] truncate">
                  {selectedUser.name}
                </h2>
                <p className="text-xs text-[#5B6B62] truncate">
                  {selectedUser.email}
                </p>
              </div>
              <button
                type="button"
                aria-label="বন্ধ করুন"
                onClick={() => setSelectedUser(null)}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {selectedUser.deactivated && (
                <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/30 p-3.5 text-sm text-[#991B1B] space-y-1">
                  <div className="font-bold">এই অ্যাকাউন্টটি নিষ্ক্রিয়</div>
                  {selectedUser.deactivatedReason && (
                    <div className="text-xs">
                      কারণ: {selectedUser.deactivatedReason}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3">
                  <div className="text-[#5B6B62]">যোগদানের তারিখ</div>
                  <div className="font-bold text-[#14201A] mt-0.5">
                    {formatMsDate(selectedUser.createdAtMs)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3">
                  <div className="text-[#5B6B62]">শেষ সক্রিয়</div>
                  <div className="font-bold text-[#14201A] mt-0.5">
                    {formatMsDate(selectedUser.lastActiveAtMs)}
                  </div>
                </div>
              </div>

              {/* Joined Messes */}
              <div className="rounded-xl bg-white border border-[#E3E9E4] p-4 space-y-2.5">
                <h3 className="text-sm font-bold text-[#14201A] flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-[#0B5D3B]" />
                  <span>যুক্ত মেসসমূহ ({memberships.length})</span>
                </h3>

                {membershipsLoading ? (
                  <div className="py-4 flex items-center gap-2 text-xs text-[#5B6B62]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#0B5D3B]" />
                    <span>লোড হচ্ছে...</span>
                  </div>
                ) : memberships.length === 0 ? (
                  <p className="text-xs text-[#5B6B62]">
                    এখনো কোনো মেসে যুক্ত হননি।
                  </p>
                ) : (
                  <div className="divide-y divide-[#E3E9E4]">
                    {memberships.map((item) => (
                      <div
                        key={item.messId}
                        className="py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-[#14201A] truncate">
                            {item.messName}
                          </div>
                          <div className="text-[#5B6B62] truncate">
                            {item.messArea || 'এলাকা নেই'} ·{' '}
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
                          {item.role === 'manager' ? 'ম্যানেজার' : 'সদস্য'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Deactivate / Reactivate Action */}
              {canAct && (
                <div className="pt-2 border-t border-[#E3E9E4]">
                  {isTargetProtected(selectedUser) ? (
                    <p className="text-xs font-medium text-[#5B6B62] bg-[#F7F8F5] rounded-xl p-3">
                      নিজের অ্যাকাউন্ট অথবা সুপার অ্যাডমিন অ্যাকাউন্ট নিষ্ক্রিয় করা যায় না।
                    </p>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setReason('');
                        setModalError(null);
                        setStatusModalOpen(true);
                      }}
                      className={`w-full min-h-[44px] px-4 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                        selectedUser.deactivated
                          ? 'bg-[#0B5D3B] hover:bg-[#063D27] text-white'
                          : 'bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] border border-[#DC2626]/25'
                      }`}
                    >
                      {selectedUser.deactivated ? (
                        <>
                          <ShieldCheck className="w-4 h-4" />
                          <span>অ্যাকাউন্ট সক্রিয় করুন</span>
                        </>
                      ) : (
                        <>
                          <ShieldOff className="w-4 h-4" />
                          <span>অ্যাকাউন্ট নিষ্ক্রিয় করুন</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirm Deactivate/Reactivate User Modal */}
      {statusModalOpen && selectedUser && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#14201A]/55 p-4"
        >
          <form
            onSubmit={handleConfirmToggle}
            className="w-full max-w-md rounded-2xl bg-white border border-[#E3E9E4] shadow-xl p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-[#14201A]">
              {selectedUser.deactivated
                ? 'অ্যাকাউন্ট পুনরায় সক্রিয় করবেন?'
                : 'অ্যাকাউন্ট নিষ্ক্রিয় করবেন?'}
            </h3>
            <p className="text-sm text-[#5B6B62]">
              {selectedUser.deactivated
                ? `${selectedUser.name} আবার স্বাভাবিকভাবে অ্যাপ ব্যবহার করতে পারবেন।`
                : `${selectedUser.name} নিষ্ক্রিয় হলে অ্যাপ ব্যবহার করতে পারবেন না, তবে তাঁর কোনো ডেটা মুছে যাবে না।`}
            </p>

            {modalError && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626]">
                {modalError}
              </div>
            )}

            <div>
              <label
                htmlFor="user-status-reason"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                কারণ {selectedUser.deactivated ? '(ঐচ্ছিক)' : '(বাধ্যতামূলক)'}
              </label>
              <input
                id="user-status-reason"
                type="text"
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="কারণ লিখুন..."
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] text-sm focus:outline-none focus:border-[#0B5D3B]"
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
                <span>নিশ্চিত করুন</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => setStatusModalOpen(false)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] text-sm font-semibold text-[#14201A] cursor-pointer"
              >
                বাতিল
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
