import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRightLeft,
  BedDouble,
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  DoorOpen,
  Download,
  Loader2,
  Lock,
  Mail,
  MessageSquareText,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldOff,
  X,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { useToast } from '../../contexts/ToastContext';
import {
  maskEmailForDisplay,
  type PlatformAdminRole,
} from '../../lib/adminConfig';
import { canPerformManagerAdminAction } from '../../lib/adminEngine';
import {
  buildMessesCsv,
  classifyMessStatus,
  getMessStatusBadgeClass,
  getMessStatusLabel,
  type MessLifecycleBucket,
} from '../../lib/adminIntelligenceEngine';
import {
  fetchAdminMessDetail,
  fetchAllAdminUsersAndMesses,
  setMessDeactivated,
  transferMessManager,
  type AdminMessDetail,
  type AdminMessSummary,
  type AdminUserSummary,
} from '../../lib/adminService';
import { getSafeUiErrorMessage } from '../../lib/authErrors';
import { getTodayDhakaYMD } from '../../lib/dateUtils';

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
  const { lang } = usePreferences();
  const bn = lang !== 'en';
  const { showToast } = useToast();
  const canAct = canPerformManagerAdminAction(adminRole);

  const [messes, setMesses] = useState<AdminMessSummary[]>([]);
  const [usersById, setUsersById] = useState<Map<string, AdminUserSummary>>(
    new Map()
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [areaFilter, setAreaFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | MessLifecycleBucket>(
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
      setError(bn ? 'মেস তালিকা লোড করা যায়নি।' : 'Failed to load messes.');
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
      setDetailError(
        bn
          ? 'মেসের বিস্তারিত তথ্য লোড করা যায়নি।'
          : 'Could not load mess metadata.'
      );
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

  const areaOptions = useMemo(() => {
    const set = new Set<string>();
    for (const m of messes) {
      const area = m.area.trim();
      if (area) set.add(area);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [messes]);

  const filteredMesses = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = messes.filter((m) => {
      const bucket = m.activityStatus ?? classifyMessStatus(m);
      if (statusFilter !== 'all' && bucket !== statusFilter) return false;
      if (areaFilter !== 'all' && m.area.trim() !== areaFilter) return false;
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
  }, [messes, search, areaFilter, statusFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredMesses.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredMesses.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  useEffect(() => {
    setPage(1);
  }, [search, areaFilter, statusFilter, sortBy]);

  const handleExportCsv = () => {
    if (filteredMesses.length === 0) {
      showToast(
        bn ? 'এক্সপোর্ট করার মতো কোনো মেস নেই।' : 'No messes to export.',
        'error'
      );
      return;
    }
    const csv = buildMessesCsv(
      filteredMesses.map((m) => {
        const bucket = m.activityStatus ?? classifyMessStatus(m);
        const flags = (m.healthFlags ?? [])
          .map((f) => (bn ? f.bn : f.en))
          .join('; ');
        return {
          name: m.name,
          area: m.area || '',
          managerName: m.managerName,
          managerEmailMasked: maskEmailForDisplay(m.managerEmail),
          memberCount: m.memberCount,
          createdDate: formatMsDate(m.createdAtMs),
          lastActivityDate: formatMsDate(m.lastActivityAtMs),
          statusLabel: getMessStatusLabel(bucket, lang),
          vacantSeats: m.vacantSeats ?? 0,
          healthFlags: flags,
        };
      })
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `messes-${getTodayDhakaYMD()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(
      bn
        ? `${filteredMesses.length}টি মেস CSV এক্সপোর্ট হয়েছে।`
        : `Exported ${filteredMesses.length} messes to CSV.`
    );
  };

  const handleConfirmStatusToggle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !canAct || statusSaving) return;
    const targetDeactivate = !detail.mess.deactivated;
    if (targetDeactivate && statusReason.trim().length < 3) {
      setStatusError(
        bn
          ? 'নিষ্ক্রিয় করার কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।'
          : 'Please provide a reason (at least 3 characters).'
      );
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
          ? bn
            ? 'মেসটি নিষ্ক্রিয় করা হয়েছে।'
            : 'Mess deactivated.'
          : bn
            ? 'মেসটি পুনরায় সক্রিয় করা হয়েছে।'
            : 'Mess reactivated.'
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
        getSafeUiErrorMessage(
          err,
          bn ? 'পরিবর্তন সংরক্ষণ করা যায়নি।' : 'Could not save changes.'
        )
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
      setTransferError(
        bn ? 'নতুন ম্যানেজার নির্বাচন করুন।' : 'Select a new manager.'
      );
      return;
    }
    if (transferReason.trim().length < 3) {
      setTransferError(
        bn
          ? 'ম্যানেজার বদলের কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।'
          : 'Enter a reason (at least 3 characters).'
      );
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
      showToast(
        bn
          ? `ম্যানেজার বদল হয়েছে: ${nextManager.name}`
          : `Manager transferred to ${nextManager.name}`
      );
      setTransferOpen(false);
      setNewManagerId('');
      setTransferReason('');
      await loadMesses();
      await openMessDetail(detail.mess);
    } catch (err) {
      setTransferError(
        getSafeUiErrorMessage(
          err,
          bn ? 'ম্যানেজার বদল করা যায়নি।' : 'Could not transfer manager.'
        )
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
          <h1 className="text-xl sm:text-2xl font-bold text-[#14201A] dark:text-[#ECF3EE]">
            {bn ? 'মেসসমূহ' : 'Messes'}
          </h1>
          <p className="text-xs sm:text-sm text-[#5B6B62] dark:text-[#98ABA0] tabular-nums mt-0.5">
            {bn
              ? `মোট ${filteredMesses.length}টি মেস (সর্বমোট ${messes.length}টি)`
              : `${filteredMesses.length} shown (${messes.length} total)`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={loading || filteredMesses.length === 0}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{bn ? 'CSV এক্সপোর্ট' : 'Export CSV'}</span>
          </button>

          <button
            type="button"
            onClick={() => void loadMesses()}
            className="min-h-[40px] px-3.5 rounded-xl bg-white dark:bg-[#13201A] hover:bg-[#EAF4EE] dark:hover:bg-[#1B2C24] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4 text-[#0B5D3B]" />
            <span>{bn ? 'রিফ্রেশ' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Search + Filters */}
      <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#5B6B62] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              bn
                ? 'মেসের নাম, এলাকা বা ম্যানেজার খুঁজুন...'
                : 'Search mess name, area, or manager...'
            }
            className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:bg-white dark:focus:bg-[#13201A] focus:border-[#0B5D3B]"
          />
        </div>

        <div className="flex flex-wrap sm:flex-nowrap gap-2">
          <select
            aria-label={bn ? 'এলাকা ফিল্টার' : 'Filter by area'}
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
            className="min-h-[44px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
          >
            <option value="all">{bn ? 'সব এলাকা' : 'All areas'}</option>
            {areaOptions.map((area) => (
              <option key={area} value={area}>
                {area}
              </option>
            ))}
          </select>

          <select
            aria-label={bn ? 'স্ট্যাটাস ফিল্টার' : 'Filter by lifecycle'}
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | MessLifecycleBucket)
            }
            className="min-h-[44px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
          >
            <option value="all">{bn ? 'সব স্ট্যাটাস' : 'All statuses'}</option>
            <option value="active">{getMessStatusLabel('active', lang)}</option>
            <option value="slow">{getMessStatusLabel('slow', lang)}</option>
            <option value="at_risk">{getMessStatusLabel('at_risk', lang)}</option>
            <option value="inactive_90">
              {getMessStatusLabel('inactive_90', lang)}
            </option>
            <option value="deactivated">
              {getMessStatusLabel('deactivated', lang)}
            </option>
          </select>

          <select
            aria-label={bn ? 'সাজানোর ধরন' : 'Sort messes'}
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as 'created' | 'members' | 'activity')
            }
            className="min-h-[44px] px-3 rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] focus:outline-none focus:border-[#0B5D3B]"
          >
            <option value="created">{bn ? 'নতুন তৈরি' : 'Newest'}</option>
            <option value="members">{bn ? 'সদস্য সংখ্যা' : 'Members'}</option>
            <option value="activity">
              {bn ? 'শেষ কার্যক্রম' : 'Last Activity'}
            </option>
          </select>
        </div>
      </div>

      {/* Loading / Error / Empty */}
      {loading ? (
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-10 flex items-center justify-center gap-2 text-sm text-[#5B6B62]">
          <Loader2 className="w-5 h-5 animate-spin text-[#0B5D3B]" />
          <span>{bn ? 'মেস তালিকা লোড হচ্ছে...' : 'Loading messes...'}</span>
        </div>
      ) : error ? (
        <div className="rounded-2xl bg-[#FEF2F2] border border-[#DC2626]/25 p-5 flex items-center gap-2.5 text-sm font-semibold text-[#DC2626]">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : pageItems.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] p-10 text-center space-y-2">
          <Building2 className="w-8 h-8 text-[#5B6B62] mx-auto" />
          <p className="text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE]">
            {bn ? 'কোনো মেস পাওয়া যায়নি।' : 'No messes found.'}
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden lg:block rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F7F8F5] dark:bg-[#0D1612] border-b border-[#E3E9E4] dark:border-[#24372E] text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0]">
                  <th className="py-3 px-4">{bn ? 'মেস ও এলাকা' : 'Mess & Area'}</th>
                  <th className="py-3 px-4">{bn ? 'ম্যানেজার (মাস্ক)' : 'Manager'}</th>
                  <th className="py-3 px-4">{bn ? 'সদস্য / খালি' : 'Members / Vacant'}</th>
                  <th className="py-3 px-4">{bn ? 'তৈরি / শেষ কাজ' : 'Created / Active'}</th>
                  <th className="py-3 px-4">{bn ? 'স্ট্যাটাস ও ফ্ল্যাগ' : 'Status & Flags'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E9E4] dark:divide-[#24372E] text-sm">
                {pageItems.map((m) => {
                  const bucket = m.activityStatus ?? classifyMessStatus(m);
                  const flags = m.healthFlags ?? [];
                  return (
                    <tr
                      key={m.id}
                      onClick={() => void openMessDetail(m)}
                      className="hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] cursor-pointer transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-[#14201A] dark:text-[#ECF3EE]">
                          {m.name}
                        </div>
                        <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                          {m.area || (bn ? 'এলাকা নেই' : 'No area')}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-[#14201A] dark:text-[#ECF3EE]">
                          {m.managerName}
                        </div>
                        <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                          {maskEmailForDisplay(m.managerEmail)}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 tabular-nums">
                        <div className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                          {m.memberCount} {bn ? 'সদস্য' : ''}
                        </div>
                        <div className="text-xs text-[#F97316] font-semibold">
                          {bn
                            ? `খালি: ${m.vacantSeats ?? 0}`
                            : `Vacant: ${m.vacantSeats ?? 0}`}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums">
                        <div>{formatMsDate(m.createdAtMs)}</div>
                        <div>{formatMsDate(m.lastActivityAtMs)}</div>
                      </td>
                      <td className="py-3.5 px-4 space-y-1">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${getMessStatusBadgeClass(bucket)}`}
                        >
                          {getMessStatusLabel(bucket, lang)}
                        </span>
                        {flags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {flags.map((f) => (
                              <span
                                key={f.id}
                                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                  f.severity === 'danger'
                                    ? 'bg-[#FEF2F2] text-[#DC2626]'
                                    : 'bg-[#FEF3C7] text-[#92400E]'
                                }`}
                              >
                                <AlertTriangle className="w-2.5 h-2.5" />
                                {bn ? f.bn : f.en}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="lg:hidden space-y-2.5">
            {pageItems.map((m) => {
              const bucket = m.activityStatus ?? classifyMessStatus(m);
              const flags = m.healthFlags ?? [];
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => void openMessDetail(m)}
                  className="w-full rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-soft p-4 text-left space-y-2 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                        {m.name}
                      </div>
                      <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] truncate">
                        {m.area || (bn ? 'এলাকা নেই' : 'No area')}
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold shrink-0 ${getMessStatusBadgeClass(bucket)}`}
                    >
                      {getMessStatusLabel(bucket, lang)}
                    </span>
                  </div>
                  <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] truncate tabular-nums">
                    {bn ? 'ম্যানেজার:' : 'Manager:'} {m.managerName} (
                    {maskEmailForDisplay(m.managerEmail)})
                  </div>
                  {flags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {flags.map((f) => (
                        <span
                          key={f.id}
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            f.severity === 'danger'
                              ? 'bg-[#FEF2F2] text-[#DC2626]'
                              : 'bg-[#FEF3C7] text-[#92400E]'
                          }`}
                        >
                          <AlertTriangle className="w-2.5 h-2.5" />
                          {bn ? f.bn : f.en}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center justify-between text-xs text-[#5B6B62] dark:text-[#98ABA0] pt-1 border-t border-[#E3E9E4] dark:border-[#24372E] tabular-nums">
                    <span className="font-bold text-[#0B5D3B] dark:text-[#6EE7B7]">
                      {m.memberCount} {bn ? 'সদস্য' : 'members'} ·{' '}
                      <span className="text-[#F97316]">
                        {bn
                          ? `খালি: ${m.vacantSeats ?? 0}`
                          : `Vacant: ${m.vacantSeats ?? 0}`}
                      </span>
                    </span>
                    <span>{formatMsDate(m.lastActivityAtMs)}</span>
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

      {/* Privacy-hardened Mess Metadata Detail Modal */}
      {selectedMessId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={bn ? 'মেসের বিস্তারিত' : 'Mess metadata'}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#14201A]/50 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSelectedMessId(null);
              setDetail(null);
            }
          }}
        >
          <div className="w-full sm:max-w-2xl max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E9E4] dark:border-[#24372E] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE] truncate">
                  {detail?.mess.name ?? (bn ? 'মেসের বিস্তারিত' : 'Mess Details')}
                </h2>
                <p className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                  {bn
                    ? 'মেটাডেটা ও সারাংশ (শুধু দেখার জন্য)'
                    : 'Metadata & aggregates only (read-only)'}
                </p>
              </div>
              <button
                type="button"
                aria-label={bn ? 'বন্ধ করুন' : 'Close'}
                onClick={() => {
                  setSelectedMessId(null);
                  setDetail(null);
                }}
                className="w-9 h-9 rounded-xl hover:bg-[#F7F8F5] dark:hover:bg-[#1B2C24] text-[#5B6B62] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {detailLoading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-sm text-[#5B6B62]">
                  <Loader2 className="w-6 h-6 animate-spin text-[#0B5D3B]" />
                  <span>
                    {bn ? 'মেসের তথ্য লোড হচ্ছে...' : 'Loading mess metadata...'}
                  </span>
                </div>
              ) : detailError || !detail ? (
                <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-4 text-sm text-[#DC2626]">
                  {detailError || (bn ? 'তথ্য পাওয়া যায়নি।' : 'Not available.')}
                </div>
              ) : (
                <>
                  {/* Privacy Guarantee Banner */}
                  <div className="rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] px-3.5 py-2.5 text-xs font-semibold text-[#063D27] dark:text-[#A7F3D0] flex items-center gap-2">
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>
                      {bn
                        ? 'হিসাব/মিল/বাজার/চ্যাট/ফোন অ্যাডমিনের জন্য গোপন রাখা হয়েছে।'
                        : 'Hisab, meals, bazar, private chats, and phone numbers are hidden from admins.'}
                    </span>
                  </div>

                  {/* Status Banners */}
                  {detail.mess.deactivated && (
                    <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/30 p-3.5 text-sm text-[#991B1B] space-y-1">
                      <div className="font-bold">
                        {bn
                          ? 'এই মেসটি বর্তমানে নিষ্ক্রিয়'
                          : 'This mess is deactivated'}
                      </div>
                      {detail.mess.deactivatedReason && (
                        <div className="text-xs">
                          {bn ? 'কারণ:' : 'Reason:'}{' '}
                          {detail.mess.deactivatedReason}
                        </div>
                      )}
                    </div>
                  )}

                  {detail.healthFlags.length > 0 && (
                    <div className="rounded-xl bg-[#FFFBEB] border border-[#D97706]/30 p-3.5 space-y-1.5">
                      <div className="text-xs font-bold text-[#92400E] flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4" />
                        <span>{bn ? 'হেলথ ফ্ল্যাগ' : 'Health Flags'}</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {detail.healthFlags.map((f) => (
                          <span
                            key={f.id}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              f.severity === 'danger'
                                ? 'bg-[#FEF2F2] text-[#DC2626]'
                                : 'bg-[#FEF3C7] text-[#92400E]'
                            }`}
                          >
                            {bn ? f.bn : f.en}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Metadata & Manager */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-1.5">
                      <div className="text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'মেস তথ্য' : 'Mess Metadata'}
                      </div>
                      <div className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                        {detail.mess.name}
                      </div>
                      <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'এলাকা:' : 'Area:'} {detail.mess.area || '—'}
                      </div>
                      <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5" />
                        {bn ? 'তৈরি:' : 'Created:'}{' '}
                        {formatMsDate(detail.mess.createdAtMs)} ·{' '}
                        {bn ? 'শেষ কাজ:' : 'Active:'}{' '}
                        {formatMsDate(detail.mess.lastActivityAtMs)}
                      </div>
                      <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] tabular-nums flex items-center gap-1.5">
                        <BedDouble className="w-3.5 h-3.5" />
                        {bn
                          ? `মোট রুম: ${detail.roomsCount}টি`
                          : `Rooms: ${detail.roomsCount}`}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-4 space-y-1.5">
                      <div className="text-xs font-bold text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'ম্যানেজার' : 'Manager'}
                      </div>
                      <div className="text-sm font-bold text-[#14201A] dark:text-[#ECF3EE]">
                        {detail.manager.name}
                      </div>
                      <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] flex items-center gap-1.5 tabular-nums">
                        <Mail className="w-3.5 h-3.5 shrink-0" />
                        <span>{maskEmailForDisplay(detail.manager.email)}</span>
                      </div>
                      <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn
                          ? 'ফোন নম্বর গোপনীয়তার কারণে দেখানো হয় না।'
                          : 'Phone number hidden for privacy.'}
                      </div>
                    </div>
                  </div>

                  {/* Member Counts */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="rounded-xl bg-[#EAF4EE] dark:bg-[#1B2C24] p-3 text-center">
                      <div className="text-xs font-semibold text-[#0B5D3B] dark:text-[#A7F3D0]">
                        {bn ? 'সক্রিয় সদস্য' : 'Active Members'}
                      </div>
                      <div className="text-xl font-bold text-[#0B5D3B] dark:text-[#ECF3EE] tabular-nums">
                        {detail.activeMemberCount}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3 text-center">
                      <div className="text-xs font-semibold text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'চলে যাওয়া' : 'Left'}
                      </div>
                      <div className="text-xl font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums">
                        {detail.leftMemberCount}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#FFF7ED] dark:bg-[#2A1D12] p-3 text-center">
                      <div className="text-xs font-semibold text-[#C2410C] dark:text-[#FDBA74]">
                        {bn ? 'অফলাইন' : 'Offline'}
                      </div>
                      <div className="text-xl font-bold text-[#C2410C] dark:text-[#FDBA74] tabular-nums">
                        {detail.offlineMemberCount}
                      </div>
                    </div>
                  </div>

                  {/* Published To-Let Aggregates */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                      <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] flex items-center gap-1">
                        <DoorOpen className="w-3.5 h-3.5 text-[#F97316]" />
                        <span>{bn ? 'খালি সিট' : 'Vacant Seats'}</span>
                      </div>
                      <div className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums mt-0.5">
                        {detail.vacantSeats}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                      <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0]">
                        {bn ? 'প্রকাশিত পোস্ট' : 'Published Posts'}
                      </div>
                      <div className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums mt-0.5">
                        {detail.publishedPostCount}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#F7F8F5] dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] p-3">
                      <div className="text-xs text-[#5B6B62] dark:text-[#98ABA0] flex items-center gap-1">
                        <MessageSquareText className="w-3.5 h-3.5 text-[#0B5D3B]" />
                        <span>{bn ? 'এনকোয়ারি' : 'Enquiries'}</span>
                      </div>
                      <div className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE] tabular-nums mt-0.5">
                        {detail.enquiriesAggregate === null
                          ? bn
                            ? 'তথ্য নেই'
                            : 'N/A'
                          : detail.enquiriesAggregate}
                      </div>
                    </div>
                  </div>

                  {/* Support Actions (Moderator + Super Admin only) */}
                  {canAct && (
                    <div className="pt-2 border-t border-[#E3E9E4] dark:border-[#24372E] flex flex-col sm:flex-row gap-2.5">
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
                            <span>
                              {bn ? 'আবার সক্রিয় করুন' : 'Reactivate Mess'}
                            </span>
                          </>
                        ) : (
                          <>
                            <ShieldOff className="w-4 h-4" />
                            <span>
                              {bn ? 'মেস নিষ্ক্রিয় করুন' : 'Deactivate Mess'}
                            </span>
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
                        className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#FFF7ED] hover:bg-[#FFEDD5] text-[#C2410C] border border-[#F97316]/30 text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-45 cursor-pointer"
                      >
                        <ArrowRightLeft className="w-4 h-4" />
                        <span>
                          {bn ? 'ম্যানেজার বদল' : 'Transfer Manager'}
                        </span>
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
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {detail.mess.deactivated
                ? bn
                  ? 'মেসটি পুনরায় সক্রিয় করবেন?'
                  : 'Reactivate this mess?'
                : bn
                  ? 'মেসটি নিষ্ক্রিয় করবেন?'
                  : 'Deactivate this mess?'}
            </h3>
            <p className="text-sm text-[#5B6B62] dark:text-[#98ABA0]">
              {detail.mess.deactivated
                ? bn
                  ? `“${detail.mess.name}” আবার স্বাভাবিকভাবে ব্যবহার করা যাবে।`
                  : `“${detail.mess.name}” will become active again.`
                : bn
                  ? `“${detail.mess.name}” নিষ্ক্রিয় করলে কোনো ডেটা মুছে যাবে না, শুধু নতুন এন্ট্রি বন্ধ থাকবে।`
                  : `“${detail.mess.name}” will pause new edits with all records preserved.`}
            </p>

            {statusError && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626]">
                {statusError}
              </div>
            )}

            <div>
              <label
                htmlFor="mess-status-reason"
                className="block text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-1.5"
              >
                {bn ? 'কারণ' : 'Reason'}{' '}
                {detail.mess.deactivated
                  ? bn
                    ? '(ঐচ্ছিক)'
                    : '(optional)'
                  : bn
                    ? '(বাধ্যতামূলক)'
                    : '(required)'}
              </label>
              <input
                id="mess-status-reason"
                type="text"
                maxLength={300}
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder={bn ? 'কারণ লিখুন...' : 'Enter reason...'}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm focus:outline-none focus:border-[#0B5D3B]"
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
                <span>{bn ? 'নিশ্চিত করুন' : 'Confirm'}</span>
              </button>
              <button
                type="button"
                disabled={statusSaving}
                onClick={() => setStatusModalOpen(false)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-[#E3E9E4] dark:border-[#24372E] text-sm font-semibold cursor-pointer"
              >
                {bn ? 'বাতিল' : 'Cancel'}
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
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#13201A] border border-[#E3E9E4] dark:border-[#24372E] shadow-xl p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-[#14201A] dark:text-[#ECF3EE]">
              {bn ? 'ম্যানেজার বদল (সাপোর্ট)' : 'Transfer Manager (Support)'}
            </h3>
            <p className="text-xs sm:text-sm text-[#5B6B62] dark:text-[#98ABA0] leading-relaxed">
              {bn
                ? `বর্তমান ম্যানেজার (${detail.manager.name}) সাধারণ সদস্য হয়ে যাবেন এবং নির্বাচিত সক্রিয় সদস্য নতুন ম্যানেজার হবেন। এটি অডিট লগে সংরক্ষিত থাকবে।`
                : `Current manager (${detail.manager.name}) will become a member and the selected active member will become manager. Logged in audit log.`}
            </p>

            {transferError && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/25 p-3 text-xs font-semibold text-[#DC2626]">
                {transferError}
              </div>
            )}

            <div>
              <label
                htmlFor="new-manager-select"
                className="block text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-1.5"
              >
                {bn ? 'নতুন ম্যানেজার নির্বাচন করুন' : 'Select new manager'}
              </label>
              <select
                id="new-manager-select"
                value={newManagerId}
                onChange={(e) => setNewManagerId(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm focus:outline-none focus:border-[#0B5D3B]"
              >
                {eligibleNewManagers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="transfer-reason-input"
                className="block text-sm font-semibold text-[#14201A] dark:text-[#ECF3EE] mb-1.5"
              >
                {bn ? 'কারণ (বাধ্যতামূলক)' : 'Reason (required)'}
              </label>
              <input
                id="transfer-reason-input"
                type="text"
                maxLength={300}
                required
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                placeholder={
                  bn
                    ? 'যেমন: পূর্ববর্তী ম্যানেজারের ফোন হারিয়ে গেছে'
                    : 'e.g., previous manager lost access'
                }
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#0D1612] border border-[#E3E9E4] dark:border-[#24372E] text-sm focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="submit"
                disabled={transferSaving}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {transferSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{bn ? 'ম্যানেজার বদল করুন' : 'Confirm Transfer'}</span>
              </button>
              <button
                type="button"
                disabled={transferSaving}
                onClick={() => setTransferOpen(false)}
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
