import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  BedDouble,
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldOff,
  Users,
  X,
} from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import type { PlatformAdminRole } from '../../lib/adminConfig';
import { canPerformManagerAdminAction } from '../../lib/adminEngine';
import {
  fetchAdminMessDetail,
  fetchAllAdminUsersAndMesses,
  setMessDeactivated,
  transferMessManager,
  type AdminMessDetail,
  type AdminMessSummary,
  type AdminUserSummary,
} from '../../lib/adminService';
import { formatTaka } from '../../lib/bazarEngine';
import { formatMealRate } from '../../lib/hisabEngine';
import { getSafeUiErrorMessage } from '../../lib/authErrors';

interface AdminMessesTabProps {
  actorUid: string;
  actorEmail: string;
  adminRole: PlatformAdminRole;
  initialSelectedMessId?: string | null;
  onClearInitialSelection?: () => void;
}

const PAGE_SIZE = 15;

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

export const AdminMessesTab: React.FC<AdminMessesTabProps> = ({
  actorUid,
  actorEmail,
  adminRole,
  initialSelectedMessId,
  onClearInitialSelection,
}) => {
  const { showToast } = useToast();
  const canAct = canPerformManagerAdminAction(adminRole);

  const [messes, setMesses] = useState<AdminMessSummary[]>([]);
  const [usersById, setUsersById] = useState<Map<string, AdminUserSummary>>(
    new Map()
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>(
    'all'
  );
  const [sortBy, setSortBy] = useState<'created' | 'members' | 'activity'>(
    'created'
  );
  const [page, setPage] = useState(1);

  // Detail modal state
  const [selectedMessId, setSelectedMessId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminMessDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Deactivate / Reactivate modal
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [statusReason, setStatusReason] = useState('');
  const [statusSaving, setStatusSaving] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Manager Transfer modal
  const [transferOpen, setTransferOpen] = useState(false);
  const [newManagerId, setNewManagerId] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [transferSaving, setTransferSaving] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);

  const loadMesses = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAllAdminUsersAndMesses();
      setMesses(res.messes);
      setUsersById(res.usersById);
    } catch (err) {
      console.error('Failed to load messes:', err);
      setError('মেস তালিকা লোড করা যায়নি।');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMesses();
  }, []);

  const openMessDetail = async (
    messObj: AdminMessSummary,
    userMap: Map<string, AdminUserSummary> = usersById
  ) => {
    setSelectedMessId(messObj.id);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const d = await fetchAdminMessDetail(messObj, userMap);
      setDetail(d);
    } catch (err) {
      console.error('Failed to load mess detail:', err);
      setDetailError('মেসের বিস্তারিত তথ্য লোড করা যায়নি।');
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    if (!initialSelectedMessId || loading || messes.length === 0) return;
    const found = messes.find((m) => m.id === initialSelectedMessId);
    if (found) {
      void openMessDetail(found, usersById);
    }
    onClearInitialSelection?.();
  }, [initialSelectedMessId, loading, messes]);

  const filteredMesses = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = messes.filter((m) => {
      if (statusFilter === 'active' && m.deactivated) return false;
      if (statusFilter === 'inactive' && !m.deactivated) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.area.toLowerCase().includes(q) ||
        m.managerName.toLowerCase().includes(q) ||
        m.managerEmail.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (sortBy === 'members') return b.memberCount - a.memberCount;
      if (sortBy === 'activity') {
        return (b.lastActivityAtMs ?? 0) - (a.lastActivityAtMs ?? 0);
      }
      return (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0);
    });
    return list;
  }, [messes, search, statusFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredMesses.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredMesses.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, sortBy]);

  const handleConfirmStatusToggle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !canAct || statusSaving) return;
    const targetDeactivate = !detail.mess.deactivated;
    if (targetDeactivate && statusReason.trim().length < 3) {
      setStatusError('নিষ্ক্রিয় করার কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।');
      return;
    }

    setStatusSaving(true);
    setStatusError(null);
    try {
      await setMessDeactivated({
        messId: detail.mess.id,
        messName: detail.mess.name,
        deactivated: targetDeactivate,
        reason: statusReason.trim(),
        actorEmail,
      });
      showToast(
        targetDeactivate
          ? 'মেসটি নিষ্ক্রিয় করা হয়েছে।'
          : 'মেসটি পুনরায় সক্রিয় করা হয়েছে।'
      );
      setStatusModalOpen(false);
      setStatusReason('');
      await loadMesses();
      const updatedMess: AdminMessSummary = {
        ...detail.mess,
        deactivated: targetDeactivate,
        deactivatedReason: targetDeactivate ? statusReason.trim() : null,
      };
      await openMessDetail(updatedMess);
    } catch (err) {
      setStatusError(
        getSafeUiErrorMessage(err, 'পরিবর্তন সংরক্ষণ করা যায়নি।')
      );
    } finally {
      setStatusSaving(false);
    }
  };

  const handleConfirmTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !canAct || transferSaving) return;
    const oldManager = detail.members.find(
      (m) => m.role === 'manager' && m.status === 'active'
    );
    const nextManager = detail.members.find((m) => m.id === newManagerId);
    if (!oldManager || !nextManager) {
      setTransferError('নতুন ম্যানেজার নির্বাচন করুন।');
      return;
    }
    if (transferReason.trim().length < 3) {
      setTransferError('ম্যানেজার বদলের কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।');
      return;
    }

    setTransferSaving(true);
    setTransferError(null);
    try {
      await transferMessManager({
        messId: detail.mess.id,
        messName: detail.mess.name,
        oldManager,
        newManager: nextManager,
        reason: transferReason.trim(),
        actorUid,
        actorEmail,
      });
      showToast(`ম্যানেজার বদল হয়েছে: ${nextManager.name}`);
      setTransferOpen(false);
      setNewManagerId('');
      setTransferReason('');
      await loadMesses();
      await openMessDetail(detail.mess);
    } catch (err) {
      setTransferError(
        getSafeUiErrorMessage(err, 'ম্যানেজার বদল করা যায়নি।')
      );
    } finally {
      setTransferSaving(false);
    }
  };

  const eligibleNewManagers = useMemo(() => {
    if (!detail) return [];
    return detail.members.filter(
      (m) =>
        m.status === 'active' &&
        !m.isOffline &&
        m.uid != null &&
        m.role !== 'manager'
    );
  }, [detail]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#14201A]">মেসসমূহ</h1>
          <p className="text-xs sm:text-sm text-[#5B6B62] tabular-nums mt-0.5">
            মোট {filteredMesses.length}টি মেস (সর্বমোট {messes.length}টি)
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadMesses()}
          className="min-h-[40px] px-3.5 rounded-xl bg-white hover:bg-[#EAF4EE] border border-[#E3E9E4] text-sm font-semibold text-[#14201A] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-4 h-4 text-[#0B5D3B]" />
          <span>রিফ্রেশ</span>
        </button>
      </div>

      {/* Search + Filters */}
      <div className="rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#5B6B62] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="মেসের নাম, এলাকা বা ম্যানেজার ইমেইল খুঁজুন..."
            className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:bg-white focus:border-[#0B5D3B]"
          />
        </div>

        <div className="flex flex-wrap sm:flex-nowrap gap-2">
          <select
            aria-label="স্ট্যাটাস ফিল্টার"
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

          <select
            aria-label="সাজানোর ধরন"
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as 'created' | 'members' | 'activity')
            }
            className="min-h-[44px] px-3 rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
          >
            <option value="created">নতুন তৈরি</option>
            <option value="members">সদস্য সংখ্যা</option>
            <option value="activity">শেষ কার্যক্রম</option>
          </select>
        </div>
      </div>

      {/* Loading / Error / Empty */}
      {loading ? (
        <div className="rounded-2xl bg-white border border-[#E3E9E4] p-10 flex items-center justify-center gap-2 text-sm text-[#5B6B62]">
          <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
          <span>মেস তালিকা লোড হচ্ছে...</span>
        </div>
      ) : error ? (
        <div className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/25 p-5 flex items-center gap-2.5 text-sm font-semibold text-[#DC2626]">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : pageItems.length === 0 ? (
        <div className="rounded-2xl bg-white border border-[#E3E9E4] p-10 text-center space-y-2">
          <Building2 className="w-8 h-8 text-[#5B6B62] mx-auto" />
          <p className="text-sm font-semibold text-[#14201A]">
            কোনো মেস পাওয়া যায়নি।
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden lg:block rounded-2xl bg-white border border-[#E3E9E4] shadow-soft overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F7F8F5] border-b border-[#E3E9E4] text-xs font-bold text-[#5B6B62]">
                  <th className="py-3 px-4">মেস ও এলাকা</th>
                  <th className="py-3 px-4">ম্যানেজার</th>
                  <th className="py-3 px-4">সদস্য</th>
                  <th className="py-3 px-4">তৈরির তারিখ</th>
                  <th className="py-3 px-4">শেষ কার্যক্রম</th>
                  <th className="py-3 px-4">স্ট্যাটাস</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E9E4] text-sm">
                {pageItems.map((m) => (
                  <tr
                    key={m.id}
                    onClick={() => void openMessDetail(m)}
                    className="hover:bg-[#F7F8F5] cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-[#14201A]">{m.name}</div>
                      <div className="text-xs text-[#5B6B62]">
                        {m.area || 'এলাকা উল্লেখ নেই'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-[#14201A]">
                        {m.managerName}
                      </div>
                      <div className="text-xs text-[#5B6B62]">
                        {m.managerEmail || '—'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-bold text-[#0B5D3B] tabular-nums">
                      {m.memberCount}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#5B6B62] tabular-nums">
                      {formatMsDate(m.createdAtMs)}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#5B6B62] tabular-nums">
                      {formatMsDate(m.lastActivityAtMs)}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          m.deactivated
                            ? 'bg-[#FEF2F2] text-[#DC2626]'
                            : m.closed
                              ? 'bg-[#F1F5F2] text-[#5B6B62]'
                              : 'bg-[#EAF4EE] text-[#0B5D3B]'
                        }`}
                      >
                        {m.deactivated ? 'নিষ্ক্রিয়' : m.closed ? 'বন্ধ' : 'সক্রিয়'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="lg:hidden space-y-2.5">
            {pageItems.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => void openMessDetail(m)}
                className="w-full rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-4 text-left space-y-2 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#14201A] truncate">
                      {m.name}
                    </div>
                    <div className="text-xs text-[#5B6B62] truncate">
                      {m.area || 'এলাকা উল্লেখ নেই'}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold shrink-0 ${
                      m.deactivated
                        ? 'bg-[#FEF2F2] text-[#DC2626]'
                        : m.closed
                          ? 'bg-[#F1F5F2] text-[#5B6B62]'
                          : 'bg-[#EAF4EE] text-[#0B5D3B]'
                    }`}
                  >
                    {m.deactivated ? 'নিষ্ক্রিয়' : m.closed ? 'বন্ধ' : 'সক্রিয়'}
                  </span>
                </div>
                <div className="text-xs text-[#5B6B62] truncate">
                  ম্যানেজার: {m.managerName}{' '}
                  {m.managerEmail ? `(${m.managerEmail})` : ''}
                </div>
                <div className="flex items-center justify-between text-xs text-[#5B6B62] pt-1 border-t border-[#E3E9E4] tabular-nums">
                  <span className="font-bold text-[#0B5D3B]">
                    {m.memberCount} সদস্য
                  </span>
                  <span>তৈরি: {formatMsDate(m.createdAtMs)}</span>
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

      {/* Read-only Mess Detail Modal */}
      {selectedMessId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="মেসের বিস্তারিত"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/50 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSelectedMessId(null);
              setDetail(null);
            }
          }}
        >
          <div className="w-full sm:max-w-2xl max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-[#14201A] truncate">
                  {detail?.mess.name ?? 'মেসের বিস্তারিত'}
                </h2>
                <p className="text-xs text-[#5B6B62]">
                  শুধু দেখার জন্য (হিসাব/মিল/বাজার এখান থেকে বদলানো যায় না)
                </p>
              </div>
              <button
                type="button"
                aria-label="বন্ধ করুন"
                onClick={() => {
                  setSelectedMessId(null);
                  setDetail(null);
                }}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {detailLoading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-sm text-[#5B6B62]">
                  <Loader2 className="w-6 h-6 animate-spin text-[#0B5D3B]" />
                  <span>মেসের তথ্য লোড হচ্ছে...</span>
                </div>
              ) : detailError || !detail ? (
                <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-4 text-sm text-[#DC2626]">
                  {detailError || 'তথ্য পাওয়া যায়নি।'}
                </div>
              ) : (
                <>
                  {/* Status Banner */}
                  {detail.mess.deactivated && (
                    <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/30 p-3.5 text-sm text-[#991B1B] space-y-1">
                      <div className="font-bold">এই মেসটি বর্তমানে নিষ্ক্রিয়</div>
                      {detail.mess.deactivatedReason && (
                        <div className="text-xs">
                          কারণ: {detail.mess.deactivatedReason}
                        </div>
                      )}
                    </div>
                  )}
                  {detail.mess.closed && !detail.mess.deactivated && (
                    <div className="rounded-xl bg-[#F1F5F2] border border-[#CBD5CF] p-3.5 text-sm text-[#374151] space-y-1">
                      <div className="font-bold">এই মেসটি বন্ধ (আর্কাইভ)</div>
                      <div className="text-xs">
                        সর্বশেষ সদস্য বিদায় নেওয়ায় মেসটি বন্ধ অবস্থায় সংরক্ষিত রয়েছে—কোনো হিসাব মুছে যায়নি।
                      </div>
                    </div>
                  )}

                  {/* Metadata & Manager */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 space-y-1.5">
                      <div className="text-xs font-bold text-[#5B6B62]">
                        মেস তথ্য
                      </div>
                      <div className="text-sm font-bold text-[#14201A]">
                        {detail.mess.name}
                      </div>
                      <div className="text-xs text-[#5B6B62]">
                        এলাকা: {detail.mess.area || '—'}
                      </div>
                      <div className="text-xs text-[#5B6B62] tabular-nums flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5" />
                        তৈরি: {formatMsDate(detail.mess.createdAtMs)} · শেষ কাজ:{' '}
                        {formatMsDate(detail.mess.lastActivityAtMs)}
                      </div>
                      <div className="text-xs text-[#5B6B62] tabular-nums flex items-center gap-1.5">
                        <BedDouble className="w-3.5 h-3.5" />
                        মোট রুম: {detail.roomsCount}টি
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-4 space-y-1.5">
                      <div className="text-xs font-bold text-[#5B6B62]">
                        ম্যানেজার
                      </div>
                      <div className="text-sm font-bold text-[#14201A]">
                        {detail.manager.name}
                      </div>
                      <div className="text-xs text-[#5B6B62] flex items-center gap-1.5 break-all">
                        <Mail className="w-3.5 h-3.5 shrink-0" />
                        <span>{detail.manager.email || '—'}</span>
                      </div>
                      <div className="text-xs text-[#5B6B62] flex items-center gap-1.5 tabular-nums">
                        <Phone className="w-3.5 h-3.5 shrink-0" />
                        <span>{detail.manager.mobile || 'মোবাইল নেই'}</span>
                      </div>
                    </div>
                  </div>

                  {/* Member Counts */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="rounded-xl bg-[#EAF4EE] p-3 text-center">
                      <div className="text-xs font-semibold text-[#0B5D3B]">
                        সক্রিয় সদস্য
                      </div>
                      <div className="text-xl font-bold text-[#0B5D3B] tabular-nums">
                        {detail.activeMemberCount}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] border border-[#E3E9E4] p-3 text-center">
                      <div className="text-xs font-semibold text-[#5B6B62]">
                        চলে যাওয়া
                      </div>
                      <div className="text-xl font-bold text-[#14201A] tabular-nums">
                        {detail.leftMemberCount}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#FFF7ED] p-3 text-center">
                      <div className="text-xs font-semibold text-[#C2410C]">
                        অফলাইন সদস্য
                      </div>
                      <div className="text-xl font-bold text-[#C2410C] tabular-nums">
                        {detail.offlineMemberCount}
                      </div>
                    </div>
                  </div>

                  {/* Current Month Summary (Read-Only) */}
                  <div className="rounded-xl bg-white border border-[#E3E9E4] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#14201A]">
                        চলতি মাসের সারসংক্ষেপ ({detail.currentMonthRangeLabel})
                      </h3>
                      <span className="text-[11px] font-semibold text-[#5B6B62] bg-[#F7F8F5] px-2 py-0.5 rounded-full">
                        শুধু দেখা যাবে
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2.5 tabular-nums">
                      <div className="rounded-xl bg-[#F7F8F5] p-3">
                        <div className="text-xs text-[#5B6B62]">মোট মিল</div>
                        <div className="text-base font-bold text-[#14201A]">
                          {detail.currentMonthHisab.totalMeals}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#F7F8F5] p-3">
                        <div className="text-xs text-[#5B6B62]">মোট বাজার</div>
                        <div className="text-base font-bold text-[#14201A]">
                          {formatTaka(detail.currentMonthHisab.totalBazar)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#EAF4EE] p-3">
                        <div className="text-xs text-[#0B5D3B]">মিল রেট</div>
                        <div className="text-base font-bold text-[#0B5D3B]">
                          {formatMealRate(detail.currentMonthHisab.mealRate)}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Closed Months List */}
                  <div className="rounded-xl bg-white border border-[#E3E9E4] p-4 space-y-2.5">
                    <h3 className="text-sm font-bold text-[#14201A] flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-[#0B5D3B]" />
                      <span>বন্ধ করা মাসসমূহ ({detail.closedMonths.length})</span>
                    </h3>
                    {detail.closedMonths.length === 0 ? (
                      <p className="text-xs text-[#5B6B62]">
                        এখনো কোনো মাস বন্ধ করা হয়নি।
                      </p>
                    ) : (
                      <div className="divide-y divide-[#E3E9E4]">
                        {detail.closedMonths.map((cm) => (
                          <div
                            key={cm.monthKey}
                            className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums"
                          >
                            <div>
                              <span className="font-bold text-[#14201A]">
                                {cm.monthKey}
                              </span>{' '}
                              <span className="text-[#5B6B62]">
                                (v{cm.version} · {formatMsDate(cm.closedAtMs)})
                              </span>
                            </div>
                            <div className="text-[#5B6B62]">
                              মিল: <strong className="text-[#14201A]">{cm.totalMeals}</strong> ·
                              বাজার: <strong className="text-[#14201A]">{formatTaka(cm.totalBazar)}</strong> ·
                              রেট: <strong className="text-[#0B5D3B]">{formatMealRate(cm.mealRate)}</strong>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Support Actions (Manager + Super Admin only) */}
                  {canAct && (
                    <div className="pt-2 border-t border-[#E3E9E4] flex flex-col sm:flex-row gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setStatusReason('');
                          setStatusError(null);
                          setStatusModalOpen(true);
                        }}
                        className={`flex-1 min-h-[44px] px-4 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                          detail.mess.deactivated
                            ? 'bg-[#0B5D3B] hover:bg-[#063D27] text-white'
                            : 'bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] border border-[#DC2626]/25'
                        }`}
                      >
                        {detail.mess.deactivated ? (
                          <>
                            <ShieldCheck className="w-4 h-4" />
                            <span>আবার সক্রিয় করুন</span>
                          </>
                        ) : (
                          <>
                            <ShieldOff className="w-4 h-4" />
                            <span>মেস নিষ্ক্রিয় করুন</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={eligibleNewManagers.length === 0}
                        onClick={() => {
                          setNewManagerId(eligibleNewManagers[0]?.id ?? '');
                          setTransferReason('');
                          setTransferError(null);
                          setTransferOpen(true);
                        }}
                        title={
                          eligibleNewManagers.length === 0
                            ? 'অন্য কোনো সক্রিয় অ্যাপ সদস্য নেই'
                            : 'সাপোর্ট হিসেবে ম্যানেজার বদল করুন'
                        }
                        className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#FFF7ED] hover:bg-[#FFEDD5] text-[#C2410C] border border-[#F97316]/30 text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-45 cursor-pointer"
                      >
                        <ArrowRightLeft className="w-4 h-4" />
                        <span>ম্যানেজার বদল</span>
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirm Deactivate / Reactivate Modal */}
      {statusModalOpen && detail && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#14201A]/55 p-4"
        >
          <form
            onSubmit={handleConfirmStatusToggle}
            className="w-full max-w-md rounded-2xl bg-white border border-[#E3E9E4] shadow-xl p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-[#14201A]">
              {detail.mess.deactivated
                ? 'মেসটি পুনরায় সক্রিয় করবেন?'
                : 'মেসটি নিষ্ক্রিয় করবেন?'}
            </h3>
            <p className="text-sm text-[#5B6B62]">
              {detail.mess.deactivated
                ? `“${detail.mess.name}” আবার স্বাভাবিকভাবে ব্যবহার করা যাবে।`
                : `“${detail.mess.name}” নিষ্ক্রিয় করলে সদস্যরা কোনো নতুন এন্ট্রি বা পরিবর্তন করতে পারবেন না, তবে কোনো ডেটা মুছে যাবে না।`}
            </p>

            {statusError && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626]">
                {statusError}
              </div>
            )}

            <div>
              <label
                htmlFor="mess-status-reason"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                কারণ {detail.mess.deactivated ? '(ঐচ্ছিক)' : '(বাধ্যতামূলক)'}
              </label>
              <input
                id="mess-status-reason"
                type="text"
                maxLength={300}
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder="কারণ লিখুন..."
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] text-sm focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="submit"
                disabled={statusSaving}
                className={`flex-1 min-h-[44px] px-4 rounded-xl text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 ${
                  detail.mess.deactivated
                    ? 'bg-[#0B5D3B] hover:bg-[#063D27]'
                    : 'bg-[#DC2626] hover:bg-[#B91C1C]'
                }`}
              >
                {statusSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>নিশ্চিত করুন</span>
              </button>
              <button
                type="button"
                disabled={statusSaving}
                onClick={() => setStatusModalOpen(false)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] text-sm font-semibold text-[#14201A] cursor-pointer"
              >
                বাতিল
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Support Manager Transfer Modal */}
      {transferOpen && detail && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#14201A]/55 p-4"
        >
          <form
            onSubmit={handleConfirmTransfer}
            className="w-full max-w-md rounded-2xl bg-white border border-[#E3E9E4] shadow-xl p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-[#14201A]">
              ম্যানেজার বদল (সাপোর্ট)
            </h3>
            <p className="text-xs sm:text-sm text-[#5B6B62] leading-relaxed">
              বর্তমান ম্যানেজার ({detail.manager.name}) সাধারণ সদস্য হয়ে যাবেন এবং নির্বাচিত সক্রিয় অ্যাপ সদস্য নতুন ম্যানেজার হবেন। এটি মেসের ইতিহাস এবং প্ল্যাটফর্ম অডিট লগ — উভয় জায়গাতেই সংরক্ষিত থাকবে।
            </p>

            {transferError && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626]">
                {transferError}
              </div>
            )}

            <div>
              <label
                htmlFor="new-manager-select"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                নতুন ম্যানেজার নির্বাচন করুন
              </label>
              <select
                id="new-manager-select"
                value={newManagerId}
                onChange={(e) => setNewManagerId(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
              >
                {eligibleNewManagers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} {m.mobile ? `(${m.mobile})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="transfer-reason-input"
                className="block text-sm font-semibold text-[#14201A] mb-1.5"
              >
                কারণ (বাধ্যতামূলক)
              </label>
              <input
                id="transfer-reason-input"
                type="text"
                maxLength={300}
                required
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                placeholder="যেমন: পূর্ববর্তী ম্যানেজারের ফোন হারিয়ে গেছে"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E3E9E4] text-sm focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="submit"
                disabled={transferSaving}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {transferSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>ম্যানেজার বদল করুন</span>
              </button>
              <button
                type="button"
                disabled={transferSaving}
                onClick={() => setTransferOpen(false)}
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
